# Data Preprocessing Pipeline

Supplementary detail for the data pipeline. Where this document specifies
behaviour not covered in 02-design-reef-map-guide.md, the detail here takes
precedence. For the full pool allocation algorithm see
`14-design-pool-allocation.md`.

## Pipeline Scripts

| Script | Purpose | Run frequency |
|---|---|---|
| `01a-download-input-data.py` | Download reef features dataset | As needed |
| `02-oneoff-compute-spatial-weights.py` | Compute per-region feature counts and fixed weights | Once |
| `03-oneoff-allocate-reefids-to-batches.py` | Hash-partition features, apply spatial weights, allocate to batches | Once |
| `04-build-site.py` | Read fixed allocation, extract features from latest dataset, export JSON | On each reef dataset update |
| `05-fetch-layer-extents.py` | Fetch WMTS layer bounding boxes for tile request suppression | When layers change |

## Input Datasets

| Dataset | Path | CRS | Notes |
|---|---|---|---|
| Reef features | `data/{version}/in-3p/Aus-Trop-Reef-Features_v0-9/full-classes/*.shp` | EPSG:4283 (GDA94) | Reproject to EPSG:4326 on load |
| Coastline (simplified) | `data/{version}/in-3p/Coastline_50k_2024/Simp/*.shp` | EPSG:4326 | ~20 m accuracy |
| Stratification regions | `data/{version}/in/Strat-regions/Aus-Features-statification-regions.shp` | Check on load | 16 regions, attrs: RegionName, RegionID (0–15) |
| Spatial weights | `data/{version}/in/spatial-weights.json` | N/A | Output of script 02-oneoff |
| Batch allocations | `data/{version}/in/batch-allocations.gpkg` | EPSG:4326 | Output of script 03-oneoff |
| No-reef mask | `working/no-reef-mask.gpkg` | EPSG:4326 | Cached mask for no-reef location sampling |

All spatial operations use EPSG:4326. Reproject any dataset that is not already
in EPSG:4326 on load.

## scripts/02-oneoff-compute-spatial-weights.py

Run once to establish fixed regional weights for spatial stratification.

1. Load all reef features (full dataset including all `Dataset` values).
2. Spatial join: assign each feature to a region by centroid containment.
3. Count features per region.
4. Compute 25th percentile of per-region counts as target T.
5. Compute weight per region: `min(1.0, T / count)`.
6. Save to `data/{version}/in/spatial-weights.json`.

Output is committed to version control as fixed reference data.

## scripts/03-oneoff-allocate-reefids-to-batches.py

Run once to perform hash-based pool allocation. See
`14-design-pool-allocation.md` for the full algorithm. Key steps:

1. Hash each ReefID (SHA-256) to assign pool: test (10%), tutorial (40%),
   validation (50%).
2. Apply spatial weight filtering to retain a geographically balanced subset.
3. Compute padded bounding boxes (BOX_PAD_FACTOR = 1.6, random offset seeded
   from ReefID hash).
4. Progressive exclusion: test bounding boxes must not overlap validation
   features; tutorial must not overlap validation or test.
5. Assign question types using suitability rules.
6. Classify tutorial candidates into easy/mixed difficulty.
7. Generate no-reef SAR locations deterministically.
8. File candidates into fixed batches.
9. Generate BPP spawn points using the perimeter-walk algorithm.
10. Apply source dataset filtering (disable features not from preferred
    datasets in test/tutorial pools).
11. Assign RA_IDs.

### Source Filtering

Keep features where `Dataset` matches `NW-Aus-Features_*`,
`Aus-Trop-Reef-Features_*` or `CS-Features_*` (wildcard on version suffix).
Features from other datasets are marked `Enabled = 0` for test and tutorial
pools. Validation features remain enabled regardless of dataset.
### Primary Feature and Bounding Box

Each allocated reference area is anchored by a single **primary feature**
identified by ReefID. The bounding box is computed from the primary feature's
extent:

1. Compute the primary feature's bounding box.
2. Pad by 30% on each side (multiply width and height by 1.6).
3. Enforce a minimum dimension of 1000 m on each axis.
4. Offset the feature randomly within the box so its bounds centre falls at
   30–70% of the box width and 30–70% of the box height. The random offset
   is seeded from `hash(ReefID)` for determinism.

After computing the bounding box, count all reef features that intersect
it (geometry intersection, not centroid containment). This is the
NumFeatures for the location.

### Difficulty Auto-Assignment

Difficulty is a composite of confidence and feature count.

**Confidence score.** Convert FeatConf and TypeConf to numeric values
(Very high = 4, High = 3, Medium = 2, Low = 1, Very Low = 0). Take the mean
across all features that intersect the bounding box. High mean (>= 2.5) =
Easy confidence, medium mean (>= 1.5) = Medium confidence, otherwise Hard
confidence.

**Feature count constraint.** Easy locations must have 0–2 features, Medium
0–5, Hard 0–8. If the NumFeatures exceeds the limit implied by the confidence
level, bump the difficulty up.

The curator can override difficulty during curation.

### No-Reef Locations

No-reef bounding boxes are generated deterministically for SAR questions.
See `14-design-pool-allocation.md` Section 6.6 for the generation algorithm.

**Mask generation.** Simplify all eligible reef features and the coastline
(0.0005 deg, ~55 m) before dissolving. After dissolving the coastline, explode
to single parts and drop fragments smaller than ~10 000 m² (~8×10⁻⁷ sq deg)
to reduce vertex count. Buffer reefs and coastline separately by ~0.05 degrees
(~5 km), then union the two buffers. Subtract the (simplified) coastline
polygon to remove land. Clip to the union of the 16 stratification regions.
Simplify to 0.0003 degrees (~33 m). Cache the mask to disk for reuse.

**Sampling.** Rejection-sample a random point inside the mask. Generate a
random box size consistent with the reef-containing box size distribution.
Reject if any reef features intersect the box. Compute the fraction of the
box area that overlaps the coastline polygon. Reject if land fraction > 50%.
Accept otherwise.

No-reef locations are not distributed by round-robin; the sampled point
determines the region.

### RA_ID Scheme

IDs are globally unique: `RA-{pool_prefix}-{batch:02d}-{seq:03d}` where
`pool_prefix` is T (test), U (tutorial) or V (validation). Example:
RA-T-01-003 is the third reference area in test batch 1.

### GeoPackage Output

A single allocation GeoPackage (`data/{version}/in/batch-allocations.gpkg`)
contains the layers defined in `02-design-reef-map-guide.md` Section 5.1:
`reference_areas`, `annotation_points`, `boundary_placement_points`. The
annotation layer is created empty (the curator populates it during QAQC).
The boundary placement points layer is populated by the allocation script
for BPP and VAL reference areas.

## scripts/04-build-site.py

### Read Fixed Allocations

Read layers from `data/{version}/in/batch-allocations.gpkg`:
- `reference_areas` layer (filter to `Enabled = 1`).
- `boundary_placement_points` layer.
- `annotation_points` layer.

### Answer Feature Extraction

For each reference area, use its fixed bounding box polygon geometry to find
reef features from the latest dataset that intersect it (geometry intersection,
not centroid containment). Retain all original attributes. Add `RA_ID`. Assign
a sequential `FeatIdx` (0-based) within each RA, ordered by area descending
(largest feature first). The primary feature (matching ReefID) is always
FeatIdx 0.

For validation reference areas, include only the primary feature in the output
(intersecting features are excluded to reduce data size).

### Derived Fields

- **NumFeatures:** Count of answer features per RA (recomputed from current
  reef dataset, may differ from the allocation-time count if the reef dataset
  has been updated).
- **Effective width:** `2 * sqrt(Area_km2 * 1e6 / pi)` in metres, per feature.
- **RegionName:** Carried from the allocation GeoPackage.

### Boundary Placement Spawn Points

Boundary placement spawn points are generated by
`scripts/03-oneoff-allocate-reefids-to-batches.py` at allocation time. The
build script reads existing points from the `boundary_placement_points` layer
in the allocation GeoPackage, filters to enabled reference areas, and exports
them to `boundary-placement-points.json`. The curator can review and adjust
point positions or leash radii in QGIS before the site is built.

### L2 Eligibility Validation

After extracting answer features from the latest dataset version, verify that
each enabled L2 reference area still satisfies the L2 constraint: all answer
features must map to one of {Coral Reef, Rocky Reef, Sediment} via the L3→L2
lookup table. If a feature's L3 classification has changed such that it no
longer maps to a valid L2 category, emit a warning and set `Enabled = 0` for
that reference area in the exported batch JSON.

### Batch JSON Generation

Generate batch JSON files from the `reference_areas` layer:
- `docs/data/test-batches.json`
- `docs/data/tutorial-batches.json`
- `docs/data/validation-batches.json`

Grouped by Pool and Batch, ordered by QType (SAR, L2, L3, BPP, EAE) then by
sequence within each type group. Within each SAR group, enabled entries are
shuffled using a deterministic seed from the batch number so that no-reef
questions appear at unpredictable positions.

### Version File Generation

Read `version` field from `package.json` and write `docs/js/version.js`:
```js
const APP_VERSION = "1.0.0";
```

### JSON Output

All JSON files are written to `docs/data/`. GeoJSON format (EPSG:4326) for
files with geometry.

| File | Content |
|---|---|
| `reference-areas.json` | RA fields + bbox as [xmin, ymin, xmax, ymax] + Pool + ReefID |
| `answer-features.json` | Reef polygons with all attrs + RA_ID + FeatIdx |
| `annotation-points.json` | Direct export from GeoPackage layer |
| `boundary-placement-points.json` | Spawn points with RA_ID, FeatIdx, PointIdx, LeashRad_m |
| `test-batches.json` | Array of test batches with question assignments |
| `tutorial-batches.json` | Array of tutorial batches with question assignments |
| `validation-batches.json` | Array of validation batches |
| `geo-media-videos.json` | Tutorial videos (unchanged) |
| `layer-extents.json` | Per-layer WGS84 bounding boxes for tile request suppression |

## scripts/05-fetch-layer-extents.py

Run manually when WMTS layers are added or changed. Not part of the automated
build pipeline.

1. Fetch GetCapabilities XML from the eAtlas WMTS endpoint.
2. Parse `<ows:WGS84BoundingBox>` for each configured layer.
3. Write `docs/data/layer-extents.json` with structure:

```json
{
  "s2-alltide": [108.0, -28.5, 156.3, -9.2],
  "s2-lowtide": [108.0, -28.5, 156.3, -9.2],
  "s2-infrared": [108.0, -28.5, 156.3, -9.2]
}
```

Each value is a WGS84 bounding box [west, south, east, north]. The application
loads this file at startup and uses per-layer extents in the tile load function
to suppress requests outside coverage (see `07-technical-traps.md`).
