# Phase 2 Requirements: Data Preprocessing Pipeline

Supplementary detail for Phase 2 of 05-implementation-plan.md. Where this
document specifies behaviour not covered in 02-design-reef-map-guide.md, the
detail here takes precedence.

## Input Datasets

| Dataset | Path | CRS | Notes |
|---|---|---|---|
| Reef features | `data/{version}/in-3p/Aus-Trop-Reef-Features_v0-1/*.shp` | EPSG:4283 (GDA94) | Reproject to EPSG:4326 on load |
| Coastline (simplified) | `data/{version}/in-3p/Coastline_50k_2024/Simp/*.shp` | EPSG:4326 | ~20 m accuracy |
| Stratification regions | `data/{version}/in/Strat-regions/Aus-Features-statification-regions.shp` | Check on load | 16 regions, attrs: RegionName, RegionID (0–15) |

All spatial operations use EPSG:4326. Reproject any dataset that is not already
in EPSG:4326 on load.

## scripts/02-select-training-candidates.py

### Source Filtering

Keep features where `Dataset` matches `NW-Aus-Features_*` or
`Aus-Trop-Reef-Features_*` (wildcard on version suffix). Reject all others.

### Geographic Stratification

Assign each feature to one of the 16 stratification regions by centroid
spatial join. Sampling uses round-robin across regions: pick one feature from
region 0, then region 1, ... region 15, then repeat. This ensures geographic
spread regardless of how many features each region contains.

### RB_Type_L3 Class Distribution

Compute the fraction of each RB_Type_L3 class in the eligible feature pool.
Apply a square-root transform to the fractions, then renormalise so they sum
to 1. This compresses the distribution: abundant classes are down-weighted and
rare classes are up-weighted. Each batch draws from this adjusted distribution.

Example: if Coral Reef is 60% and Rocky Reef is 10% of the pool, the raw
fractions are 0.60 and 0.10. After square root: 0.775 and 0.316. After
renormalisation the sampling probabilities are closer together.

### Primary Feature and Bounding Box

Each candidate location is anchored by a single **primary feature** selected
by the stratification sampling. The bounding box is computed from the primary
feature's extent:

1. Compute the primary feature's bounding box.
2. Pad by 30% on each side (multiply width and height by 1.6).
3. Enforce a minimum dimension of 1000 m on each axis.
4. Offset the feature randomly within the box so its bounds centre falls at
   30–70% of the box width and 30–70% of the box height. This avoids the
   feature always being centred without pushing it so far off-centre that
   it clips the edge of the viewport.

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
level, bump the difficulty up. For example, a location with all-High confidence
features but 4 features in the box becomes Medium, not Easy.

The curator can override difficulty during curation.

### Combination Features

A feature is a **combination candidate** if it touches (shares a boundary
point with, using `touches` or `intersects` predicates) at least one other
feature of a different RB_Type_L2 class. No buffer distance is used; only
geometrically touching features count.

### No-Reef Locations

Approximately 15% of candidates per batch are no-reef bounding boxes.

**Mask generation.** Simplify all eligible reef features and the coastline
(0.0005 deg, ~55 m) before dissolving. After dissolving the coastline, explode
to single parts and drop fragments smaller than ~10 000 m² (~8×10⁻⁷ sq deg)
to reduce vertex count. Buffer reefs and coastline separately by ~0.05 degrees
(~5 km), then union the two buffers. Subtract the (simplified) coastline
polygon to remove land. Clip to the union of the 16 stratification regions.
Simplify to 0.0003 degrees (~33 m). Cache the mask to disk for reuse across
batches.

**Sampling.** Rejection-sample a random point inside the mask. Generate a
random box size consistent with the reef-containing box size distribution.
Reject if any reef features intersect the box. Compute the fraction of the
box area that overlaps the coastline polygon. Reject if land fraction > 50%.
Accept otherwise. Assign a random difficulty.

No-reef locations are not distributed by round-robin; the sampled point
determines the region.

### Batch Structure

50 candidates per batch. Deterministic seed = `base_seed + batch_number`.

### RA_ID Scheme

IDs are globally unique across batches: `RA-{batch:02d}-{seq:03d}`. Batch 01
produces RA-01-001 through RA-01-050. Batch 02 produces RA-02-001 through
RA-02-050. This avoids collisions when the build script combines batches.

### GeoPackage Output

Each batch GeoPackage contains the layers defined in 02-design-reef-map-guide.md
Section 5.1: `reference_areas`, `annotation_points`, `edge_accuracy_lines`,
`boundary_placement_points`. The annotation and edge accuracy layers are
created empty (the curator populates them later). The boundary placement
points layer is populated by `scripts/02-select-training-candidates.py` for the
primary feature at each candidate location.

The `reference_areas` layer includes additional auto-populated attributes
beyond those in the design:

| Attribute | Type | Description |
|---|---|---|
| NumFeatures | Integer | Count of reef features intersecting the bounding box |
| PrimaryFID | Integer | FID of the primary feature in the reef dataset |
| RegionID | Integer | Stratification region |
| RegionName | String | Region name |
| IsNoReef | Boolean | True for no-reef locations |
| IsCombination | Boolean | True if primary feature touches a different L2 type |
| LandFrac | Float | Fraction of bounding box area overlapping land |

`Enabled` defaults to False. `Difficulty` is auto-assigned. `Commentary` and
`KeyConcept` default to empty.

## scripts/04-build-site.py

### Read Curated Batches

Read all `data/{version}/in/reference-areas/*-areas.gpkg`. Filter to
Enabled = True. Combine into a single pool.

### Answer Feature Extraction

For each reference area, find reef features that intersect its bounding box
(geometry intersection, not centroid containment).
Retain all original attributes. Add `RA_ID`. Assign a sequential `FeatIdx`
(0-based) within each RA, ordered by area descending (largest feature first).

### Derived Fields

- **NumFeatures:** Count of answer features per RA (recomputed from current
  reef dataset, may differ from the candidate-time count if the reef dataset
  has been updated).
- **Effective width:** `2 * sqrt(Area_km2 * 1e6 / pi)` in metres, per feature.
- **RegionName:** Carried from the curated GeoPackage (already assigned during
  candidate generation).

### Boundary Placement Spawn Points

Boundary placement spawn points are generated by
`scripts/02-select-training-candidates.py` at candidate creation time (for the primary
feature only, FeatIdx 0). The build script does not generate spawn points.
It reads existing points from the `boundary_placement_points` layer in each
curated GeoPackage, filters to FeatIdx 0 and enabled reference areas, and
exports them to `boundary-placement-points.json`. This ensures the curator
can review and adjust point positions or leash radii in QGIS before the site
is built.

### JSON Output

All JSON files are written to `docs/data/`. GeoJSON format (EPSG:4326) for
files with geometry.

| File | Content |
|---|---|
| `reference-areas.json` | RA fields + bbox as [xmin, ymin, xmax, ymax] |
| `answer-features.json` | Reef polygons with all attrs + RA_ID + FeatIdx |
| `annotation-points.json` | Direct export from GeoPackage layer |
| `edge-accuracy-lines.json` | Direct export from GeoPackage layer |
| `boundary-placement-points.json` | Spawn points with RA_ID, FeatIdx, PointIdx, LeashRad_m |

### KeyConcepts CSV

Write the controlled vocabulary list to
`working/key-concepts.csv` for import into QGIS.
