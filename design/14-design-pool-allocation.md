# Design: Pool Allocation and Pipeline Refactor

This document specifies the refactoring of the data pipeline and application
to use deterministic, hash-based pool allocation for reef features. This
refactor is a prerequisite for the validation feature (document 12) and
replaces the previous client-side random pool selection with fully
pre-allocated, numbered batches.

## 1. Purpose

### 1.1 Problem

The existing pipeline selects reef features for training and testing using
positional indexing (FeatIdx within a GeoPackage) and spatial containment.
When the underlying reef dataset is updated (features added, removed or
modified), the positional indices shift and the composition of test and
tutorial sets changes unpredictably. This makes results non-reproducible
across dataset versions.

### 1.2 Solution

Allocate every reef feature to a fixed pool (test, tutorial or validation)
using a deterministic hash of the feature's permanent identifier (ReefID).
This ensures that:

- Insertions or deletions of features in the reef dataset do not change the
  pool assignment of any other feature.
- The same ReefID always maps to the same pool regardless of processing order.
- Test, tutorial and validation sets are mutually exclusive by construction.

Question-type assignment and batching are then performed once against a fixed
reef mapping version and stored in the allocation GeoPackage. These question
allocations are curator-managed fixed reference data, not re-derived each time
the reef dataset is updated.

### 1.3 Scope of Change

This refactor modifies:

- The data pipeline scripts (02-select-training-candidates.py or its
  replacement).
- The build script (04-build-site.py) to export pre-allocated batches.
- The application (app.ts, state.ts, question-types.ts) to remove the
  configure screen, remove edge accuracy line display from EAE questions,
  and display fixed numbered batches instead of randomly generated sessions.
- The `KeyConcept` field is removed from reference areas, pool data and
  the diversity-weighted selection logic. It was never used operationally
  and is superseded by deterministic batch allocation.

### 1.4 What Does Not Change

The following concepts and data structures are retained:

- **Reference Areas.** Every question (training, test, and validation) still
  operates on a reference area: a padded bounding box computed from the
  primary reef polygon, containing the primary feature and any intersecting
  features. The RA_ID scheme is retained.
- **Multi-feature questions.** SAR questions display all features in the
  reference area. L2 classifies up to 3 features. L3, BPP, and EAE target
  the primary feature. This behaviour is unchanged.
- **Question interaction and scoring.** All five question handlers (SAR, L2,
  L3, BPP, EAE) continue to work with the same interaction pattern. Changes
  to edge-line handling and L3->L2 mapping are explicitly defined in
  Sections 7 and 12.
- **Tutorial videos.** Video pages inserted between question type sections
  are retained.
- **Client-side data structures.** `reference-areas.json`,
  `answer-features.json`, `boundary-placement-points.json`, and
  `annotation-points.json` retain their current format and keying by RA_ID.
  The build script regenerates these files from the new allocation data.
- **Difficulty grading mechanism.** Easy tutorial batches are selected using
  the existing confidence + feature count + combination heuristic from
  document 02 Section 4.4.

## 2. Hash-Based Pool Partitioning

### 2.1 Algorithm

For each reef feature with identifier `ReefID`:

1. Compute `h = SHA-256(ReefID)`.
2. Take the first 8 bytes of the hash as an unsigned 64-bit integer.
3. Normalise to [0, 1): `p = h / 2^64`.
4. Assign pool by threshold:
   - `p < 0.10` → test pool
   - `0.10 <= p < 0.50` → tutorial pool
   - `0.50 <= p` → validation pool

### 2.2 Partition Constants

```python
# CRITICAL: These thresholds must never change after initial allocation.
# Changing them invalidates all previously generated batches and breaks
# reproducibility of test/tutorial/validation assignments.
POOL_THRESHOLD_TEST = 0.10       # 10% of features
POOL_THRESHOLD_TUTORIAL = 0.50   # 40% of features (0.10 to 0.50)
# Remaining 50% → validation
```

### 2.3 Stability Properties

- Adding a new reef feature to the dataset: the new feature receives its own
  pool assignment; no existing assignments change.
- Removing a reef feature: the removed feature disappears from its pool; no
  other assignments change.
- Renaming or re-attributing a feature (without changing ReefID): pool
  assignment is unchanged.
- Only changing a feature's ReefID (which should never happen) would alter
  its pool assignment.

## 3. Spatial Stratification

### 3.1 Objective

Ensure approximately equal geographic representation across stratification
regions. Without stratification, regions with high feature density (e.g.
Great Barrier Reef) would dominate the allocated pools.

### 3.2 Fixed Regional Weights

A one-time analysis computes the number of reef features per stratification
region. These counts are stored as fixed constants (or in a supplementary
data file) and are never updated when the dataset changes. This ensures that
the stratification weights remain stable across dataset versions.

The target number of features per region is set to the 25th percentile of
the per-region feature counts. Regions with fewer features than this target
retain all their features (weight = 1.0). Regions with more features are
down-sampled to the target count.

For a region with `N` features and target `T`:
- If `N <= T`: weight = 1.0 (retain all)
- If `N > T`: weight = T / N

### 3.3 Application of Weights

Within each pool band, the hash value `p` is rescaled to [0, 1) within the
band:

```
For tutorial pool (band 0.10 to 0.50):
  p_rescaled = (p - 0.10) / (0.50 - 0.10)
```

A feature is retained in the final allocated set if:
```
p_rescaled < region_weight
```

Features that fail this test remain in the logical pool (test/tutorial/
validation) but are not allocated to any batch. They are "reserve" features
that could be activated if the pipeline is re-run with adjusted parameters.

### 3.4 No Type Stratification

Type stratification (by RB_Type_L2) is not applied. The rationale:

- Not all regions contain all reef types (e.g. offshore regions lack rocky
  reefs). Stratification by type would create impossible targets in some
  regions.
- The hash-based allocation already produces a representative sample since
  the hash is uniformly distributed across all features regardless of type.
- Formal type stratification would complicate the algorithm and reduce
  stability without meaningful benefit given the large pool sizes.

## 4. Progressive Exclusion by Bounding Box Overlap

### 4.1 Problem

Training and test questions use a bounding box that captures surrounding
features for context (particularly for SAR questions). A bounding box centred
on a test feature might overlap a validation feature, creating a data leakage
risk: a validator who previously saw a feature in a test question has been
exposed to the context around it.

### 4.2 Exclusion Order

Features are allocated in this order:

1. **Validation features** are allocated first. No exclusion is needed
   because validation does not display surrounding feature context.
2. **Test features** are allocated second. A test feature is excluded if its
   computed bounding box overlaps any allocated validation feature.
3. **Tutorial features** are allocated third. A tutorial feature is excluded
   if its computed bounding box overlaps any allocated validation or test
   feature.

Invariant: no allocated test/tutorial reference area may overlap any
allocated validation reference area.

### 4.3 Exclusion Mechanics

For each candidate feature in the test pool:

1. Compute the padded bounding box (using the same BOX_PAD_FACTOR and offset
   algorithm as the existing pipeline).
2. Query the spatial index for all reef features whose geometry intersects
   the bounding box.
3. If any intersecting feature has been allocated to the validation set,
   exclude this candidate.

Repeat for tutorial candidates, checking against both validation and test
allocations.

### 4.4 Expected Exclusion Rate

With 1000 validation features allocated from ~10,000 eligible features (after
spatial stratification), and typical bounding boxes capturing 1-5 features,
the exclusion rate for test candidates is expected to be 5-20%. The
over-allocation mechanism (Section 5) compensates for this.

## 5. Over-Allocation and Fixed Batch Composition

### 5.1 Rationale

After pool allocation and exclusion, question candidates are assigned to
question types first, then filed into numbered batches. Manual review (QAQC)
may subsequently disable individual features within test or tutorial batches.
To support this, each question type block is over-allocated with disabled
spares.

### 5.2 Mechanism

Each test or tutorial batch stores 44 allocated reference areas arranged as
5 question-type groups:

- SAR: 12 allocated — 8 reef-based (4 enabled, 4 disabled) + 4 no-reef
  (1 enabled, 3 disabled). See Section 6.6 for no-reef details.
- L2: 8 allocated (5 enabled by default, 3 disabled spares)
- L3: 8 allocated (5 enabled by default, 3 disabled spares)
- BPP: 8 allocated (5 enabled by default, 3 disabled spares)
- EAE: 8 allocated (5 enabled by default, 3 disabled spares)

This gives 25 enabled questions (5 per type, where SAR = 4 reef + 1
no-reef) plus 19 disabled spares per batch.

Validation batches are allocated exactly 25 features with no over-allocation.
Validation features cannot be disabled.

### 5.3 Batch Assignment

Within each pool (after exclusion), candidates are first assigned to
question-type candidate lists using suitability rules. Candidates are then
ordered (deterministically) within each question-type list and filed into
batches by type-group blocks. This ensures each training batch starts with a
balanced type composition before QAQC edits.

### 5.4 Fixed Allocation GeoPackage

Batch assignment is performed once and the resulting allocations become
fixed reference data. The output of the one-off allocation script is a
GeoPackage (`batch-allocations.gpkg`) retaining the same multi-layer
pattern used by the existing per-batch curation GeoPackages. The polygon
geometry in the `reference_areas` layer is the padded bounding box
computed from the primary reef (using the same BOX_PAD_FACTOR and random
offset algorithm as the existing pipeline). This bounding box is baked in
at allocation time and never recomputed, ensuring that the set of
intersecting features remains stable even if reef boundaries are later
modified.

**Layer: reference_areas** (polygon, bounding box geometry)

| Attribute | Type | Example | Description |
|-----------|------|---------|-------------|
| RA_ID | String | RA-T-01-003 | Reference area identifier (globally unique) |
| ReefID | String | R-9235-123 | Primary reef permanent identifier |
| Pool | String | test | Pool assignment (test, tutorial, validation) |
| Batch | Integer | 1 | Batch number within the pool |
| QType | String | SAR | Question type (SAR, L2, L3, BPP, EAE, VAL) |
| Enabled | Integer | 1 | 1 = active, 0 = disabled by QAQC |
| Difficulty | String | easy | Difficulty level (auto-assigned, curator-overridable) |
| Commentary | String | | Feedback text shown on answer reveal (test/tutorial only) |

**Layer: boundary_placement_points** (point)

| Attribute | Type | Description |
|-----------|------|-------------|
| RA_ID | String | Foreign key to reference area |
| FeatIdx | Integer | Index of the answer feature within the RA (always 0) |
| PointIdx | Integer | Point index (1 to 4) within the feature |
| LeashRad_m | Float | Drag leash radius in metres |

**Layer: annotation_points** (point)

| Attribute | Type | Description |
|-----------|------|-------------|
| RA_ID | String | Foreign key to reference area |
| NoteID | Integer | Sequential number within the RA |
| NoteText | String | Annotation text |

The `annotation_points` layer is created empty by the allocation script.
The curator populates it during QAQC for test and tutorial features.

The RA_ID scheme is `RA-{pool_prefix}-{batch:02d}-{seq:03d}` where
`pool_prefix` is T (test), U (tutorial) or V (validation). Example:
RA-T-01-003 is the third reference area in test batch 1.

This single GeoPackage serves as both the authoritative allocation and
the QAQC review layer. It can be opened directly in QGIS for visual
inspection. The `Enabled`, `Difficulty`, and `Commentary` attributes on
the `reference_areas` layer can be edited in-place. Boundary placement
point positions and leash radii can also be reviewed and adjusted by the
curator in QGIS before the site is built.

When a new version of the reef features dataset is released (boundaries
tweaked, classifications corrected, features added or removed), the fixed
allocation GeoPackage is not updated. The build script
(`04-build-site.py`) reads the GeoPackage and extracts the corresponding
features from the latest dataset version using the fixed bounding box
geometry. If a ReefID in the GeoPackage no longer exists in the dataset
(feature was deleted), it is skipped with a warning. New features added
to the dataset are not allocated to any batch but may appear as
intersecting features within existing reference areas.

This ensures that batch composition is fully reproducible regardless of
dataset version changes. The only event that requires re-running the
allocation script is a deliberate decision to regenerate all batches
(e.g. if the pool percentages or spatial weights change).

## 6. Final Batch Structure

### 6.1 Test Batches

- 10 batches × 44 allocated = 440 allocated reference areas
- Per batch: SAR 12 (8 reef + 4 no-reef), L2/L3/BPP/EAE 8 each
- Default enabled total per batch: 25 questions
- No difficulty grading (mixed difficulty within each batch)

### 6.2 Tutorial Batches

- 10 easy batches × 44 allocated = 440 allocated reference areas
- 30 mixed-difficulty batches × 44 allocated = 1320 allocated reference areas
- Total: 40 tutorial batches, 1760 allocated reference areas
- Per batch: SAR 12 (8 reef + 4 no-reef), L2/L3/BPP/EAE 8 each
- Easy batches are selected using the existing difficulty heuristic from
  document 02 Section 4.4 (confidence + feature count + combination status)

### 6.3 Validation Batches

- 40 batches × 25 = 1000 features allocated
- No over-allocation, no disabling
- No difficulty grading

### 6.4 Supply Capping

The batch counts in Sections 6.1 and 6.2 are targets. The allocation script
caps each pool to the number of complete batches that the available supply
of eligible features can fill. Partial batches are never produced. The
effective supply depends on spatial weight filtering, progressive exclusion
and dataset eligibility filtering, so the actual number of batches may be
lower than the target. The script prints a warning whenever a pool is capped
below its target count.

### 6.5 Question Type Distribution

Five question types are used: SAR, L2, L3, BPP, EAE.

For 25 questions per batch:
- 5 SAR (Spot All Reefs)
- 5 L2 (Classify L2 Type)
- 5 L3 (Classify L3 + Confidence)
- 5 BPP (Boundary Point Placement)
- 5 EAE (Edge Accuracy Estimation)

Equal distribution across all types. The distribution is a constant in the
pipeline script.

For training/test batches, L2/L3/BPP/EAE type groups are over-allocated
to 8 entries (5 enabled, 3 disabled). SAR is over-allocated to 12 entries
(8 reef + 4 no-reef; 4 reef enabled + 1 no-reef enabled by default).

### 6.6 Question-to-Feature Assignment

Each question in a batch targets a specific primary feature identified by
ReefID. From that primary feature, a reference area (padded bounding box)
is computed, and all reef features intersecting the reference area are
available to the question handler. Interaction and baseline eligibility by
question type remain as defined in document 02 (Sections 6 and 7.1), with
only the refactor-specific deltas in this document (Sections 7 and 12).

The one-off allocation script assigns candidates to question-type pools first,
then files them into batch type-groups. This is intentionally performed once
against a fixed reef dataset version; after allocation, batch composition is
maintained by the fixed GeoPackage and curator QAQC, not by re-running a
change-invariant assignment algorithm.

Spare handling is explicit: each type group contains 3 disabled-by-default
spares. During QAQC, the curator can enable/disable any entries and may change
QType if needed. The build script follows the final `Enabled` and `QType`
state in the GeoPackage.

### 6.7 No-Reef Locations for SAR

SAR questions include no-reef locations (1 of every 5 enabled SAR
questions). No-reef locations are not drawn from the ReefID pool. Instead,
they are generated deterministically by the allocation script using a
seeded random number generator:

- Per training batch, allocate 4 no-reef SAR reference areas:
  - 1 enabled by default (used in the default 25-question set)
  - 3 disabled by default (backup no-reef spares for QAQC swap-in)
- Additionally, allocate 8 reef-based SAR reference areas:
  - 4 enabled by default
  - 4 disabled by default (backup reef spares)
- Total SAR allocation per batch: 12 (8 reef + 4 no-reef).
- These no-reef entries are stored in the same GeoPackage and handled by
  the same `Enabled`/`QType` workflow as other allocated entries.

- Seed: `hash(pool + batch_number)` ensuring identical no-reef locations
  regardless of when the script is run.
- Generation follows the existing algorithm from document 06: rejection-
  sample a random point within the 5 km reef mask, generate a random box
  size, reject if reef features intersect, check land fraction (reject if
  > 50%).

No-reef reference areas are stored in the allocation GeoPackage alongside
reef-based reference areas. They have a blank ReefID and QType = SAR.
Their RA_ID follows the same scheme as other allocations.

### 6.7 SAR Question Ordering Within a Batch

When the build script exports the batch JSON, the 5 enabled SAR questions
(4 reef + 1 no-reef) are interleaved using a deterministic shuffle seeded
from the batch number. This prevents the no-reef question from always
appearing in a predictable position (e.g. always last). The user encounters
no-reef locations at a random but reproducible position within the SAR
section.

## 7. Removal of Edge Accuracy Lines

### 7.1 Rationale

The EAE question type previously displayed a visual hint showing the
manually drawn line from which `EdgeAcc_m` was estimated. This
`edge_accuracy_lines` layer required manual drawing in QGIS for each
feature. Creating this data for 1000+ features is not feasible.

The EAE question type itself remains. It functions using only the
`EdgeAcc_m` attribute on the feature (which is present in the source
dataset for all features). The visual hint line is removed; the question
is answered by estimating edge accuracy from the imagery alone.

### 7.2 Implementation

- Remove `edge-accuracy-lines.json` from `docs/data/`.
- Remove edge accuracy line loading from `data.ts` (the
  `getEdgeAccuracyLinesForRA()` function and the fetch in `load()`).
- Update `04-build-site.py` to not export edge accuracy lines.
- The EAE question handler does not currently display edge accuracy lines
  (it operates in simplified mode using only `EdgeAcc_m`). No changes are
  needed to `question-eae.ts`.
- The EAE question handler, scoring, help text and registry entry remain
  unchanged. Scoring continues to use the `EdgeAcc_m` property from the
  answer feature.

## 8. Changes to the Application UI

### 8.1 Removal of Configure Screen

The current configure screen allows users to choose mode (tutorial/test),
length (short/long), and difficulty (easy/medium/hard/mixed). This is
replaced by a fixed listing of available batches.

### 8.2 New Landing Page Layout

The landing page displays:

1. Introduction text (unchanged).
2. Three sections: Tutorial, Test, Validate.
3. Each section shows a grid or list of numbered batches with progress
   indicators.

Tutorial section shows:
- "Easy" subsection: Batches 1-10
- "Mixed" subsection: Batches 11-40

Test section shows:
- Batches 1-10

Validate button navigates to the validation landing page (document 12).

### 8.3 Batch Navigation

Clicking a batch navigates directly to the first unanswered question (or
the first question if all are answered). The URL scheme becomes:

```
#/q/{mode}/{batch}/{index}
#/video/{mode}/{batch}/{section}
```

Where:
- `mode` is 'tutorial', 'test' or 'validate' (all modes use the same
  URL pattern for consistency)
- `batch` is the batch number (1-based)
- `index` is the question index within the batch (0-based)
- `section` is the question type section index (for tutorial video pages)

Questions within a batch are ordered by type in the fixed sequence:
SAR → L2 → L3 → BPP → EAE. Tutorial batches insert a video page between
each type section, using the same mechanism as the current implementation.

### 8.4 Session State

The localStorage key `reef-map-guide-sessions` stores progress per batch:

```json
{
  "tutorial-01": { "currentIndex": 5, "questions": [...] },
  "test-03": { "currentIndex": 12, "questions": [...] }
}
```

The session key is derived from mode + batch number rather than an encoded
question list.

### 8.5 Tutorial Feedback

Tutorials retain the commentary and video feedback system. Commentary text
is stored in the `Commentary` attribute of the allocation GeoPackage
(`batch-allocations.gpkg`). This field can be populated by editing the
`reference_areas` layer in QGIS for any test or tutorial reference area.
Commentary is blank by default and is left blank for validation features.

When the answer is revealed for a tutorial question, the Commentary text
(if present) is displayed in the answer reveal panel. This is unchanged
from the current behaviour except that the source is the allocation
GeoPackage rather than per-batch GeoPackages.

Tutorial video selection uses the batch number as a seed for deterministic
selection from the geo-media dataset. This replaces the previous approach
of hashing the encoded question-list string.

### 8.6 Results and Review Behaviour

From a user perspective, test and tutorial results/review behaviour remains
unchanged. After finishing a batch, users can access the same style of
results summary and question-by-question review as the current application.
Route internals may change to reflect batch-based sessions.

## 9. Data Pipeline

### 9.1 Script Structure

The refactored pipeline consists of:

| Script | Purpose |
|--------|---------|
| `01a-download-input-data.py` | Download source data (unchanged) |
| `02-oneoff-compute-spatial-weights.py` | One-time: compute per-region feature counts and save fixed weights |
| `03-oneoff-allocate-reefids-to-batches.py` | One-time: hash-partition features, apply spatial weights/exclusions, allocate by question type and difficulty, then file into fixed batches with enabled/disabled spares. |
| `04-build-site.py` | Repeatable: read fixed ReefID lists, extract features from latest dataset, export JSON for the web application |

Scripts `02-oneoff` and `03-oneoff` replace the existing
`02-select-training-candidates.py`. They are run once to produce fixed
reference data. Script `04-build-site.py` is run whenever the reef dataset
is updated to regenerate the website data using the latest boundaries and
attributes.

### 9.2 Script 02-oneoff: Compute Spatial Weights

Run once to establish fixed regional weights:

1. Load all reef features and stratification regions.
2. Spatial join: assign each feature to a region by centroid.
3. Count features per region.
4. Compute 25th percentile of counts → target T.
5. Compute weight per region: `min(1.0, T / count)`.
6. Save weights to a JSON file that becomes a fixed input.

Output: `data/v1-0/in/spatial-weights.json`

```json
{
  "target": 400,
  "regions": [
    {"RegionID": 1, "RegionName": "Eastern GOC", "count": 2000, "weight": 0.20},
    {"RegionID": 2, "RegionName": "Kimberley", "count": 350, "weight": 1.00}
  ]
}
```

### 9.3 Script 03-oneoff: Allocate ReefIDs to Batches

Input: reef features shapefile, spatial weights, stratification regions,
coastline, no-reef mask.

Processing:
1. For each feature: compute hash of ReefID → pool assignment.
2. For each feature: apply spatial weight → retained or reserve.
3. For retained validation features: no exclusion needed. Compute bounding
  box (padded, with random offset baked in using hash-derived seed) and
  retain as validation candidates for later batch filing.
4. For retained test features: compute bounding boxes and apply overlap
   exclusions against allocated validation features.
5. For retained tutorial features: compute bounding boxes and apply overlap
   exclusions against allocated validation and test features.
6. Build question-type candidate pools (test/tutorial) using suitability
   rules, including:
   - SAR: include reef and generated no-reef candidates.
   - L2: require NumFeatures ≤ 3 and all intersecting answer features map to
     one of {Coral Reef, Rocky Reef, Sediment} via the shared L3→L2 table.
   - L3: any reef candidate.
   - BPP/EAE: require EdgeAcc_m on the primary feature.
7. For tutorial candidates, partition into easy and mixed using the existing
   full difficulty heuristic from document 02 Section 4.4.
8. Generate no-reef locations for SAR slots (deterministic seed:
  `hash(pool + batch_number)`) following the rules in Section 6.6.
9. File candidates into fixed batches by question type first, then sequence
   within each type group (single batch-filing step for all pools), as
   specified in Sections 6.1 to 6.4.
10. Generate BPP spawn points for the primary feature at each reference
   area using the perimeter-walk algorithm with coastline rejection
   sampling (same algorithm as the existing
   `02-select-training-candidates.py`). This is done at allocation time
   so spawn points can be reviewed and adjusted by the curator in QGIS.
11. Apply source dataset filtering: mark features whose `Dataset` attribute
   does not match `NW-Aus-Features_*`, `Aus-Trop-Reef-Features_*` or
   `CS-Features_*` as `Enabled = 0` by default for test and tutorial
   pools. Validation features are never disabled. This ensures only
   quality-controlled features are active in training batches while
   retaining allocations for future re-enabling when source data improves.
12. Assign RA_IDs to all reference areas using the scheme
    `RA-{pool_prefix}-{batch:02d}-{seq:03d}`.

Output: `data/v1-0/in/batch-allocations.gpkg`

This is the fixed reference GeoPackage with layers `reference_areas`,
`boundary_placement_points` and `annotation_points` as specified in
Section 5.4.

This GeoPackage serves as both the authoritative allocation and the QAQC
review layer. It can be opened directly in QGIS for visual inspection.
The `reference_areas` layer attributes (`Enabled`, `Difficulty`,
`Commentary`) and `boundary_placement_points` positions can be edited
in-place.

### 9.4 QAQC Workflow

After running script 03-oneoff:
1. Open `data/v1-0/in/batch-allocations.gpkg` in QGIS alongside satellite
   imagery.
2. Inspect test and tutorial features for suitability (symbolise by Pool
   and Batch for easy navigation).
3. Toggle Edit mode on the `reference_areas` layer:
   - Set `Enabled = 0` for unsuitable features.
  - Set `Enabled = 1` for suitable spare features (default-disabled entries).
  - For SAR no-reef questions, switch between the default no-reef entry and
    one of the 3 disabled no-reef spares where needed.
  - Optionally reassign `QType` for replacements if required.
   - Override `Difficulty` where the auto-assignment is wrong.
   - Add `Commentary` text for tutorial features (shown on answer reveal).
4. Optionally edit the `boundary_placement_points` layer to adjust spawn
   point positions or leash radii.
5. Optionally add annotation points to the `annotation_points` layer.
6. Save edits and run `04-build-site.py` to export the final batch data.

Validation features cannot be disabled. Only test and tutorial features
support the `Enabled` flag. Commentary is left blank for validation.

### 9.5 Build Script (04-build-site.py)

The build script reads the fixed `batch-allocations.gpkg` and extracts
feature data from the latest reef features dataset. It does not perform
any allocation logic — it only translates the pre-allocated reference areas
into the JSON formats consumed by the web application.

For each reference area in the allocation GeoPackage, the build script:
1. Uses the polygon geometry from the `reference_areas` layer as the fixed
   bounding box (no recomputation).
2. Finds all reef features from the latest dataset that intersect the
   bounding box. Assigns sequential FeatIdx (0-based, ordered by area
   descending). The primary feature (matching ReefID) is identified.
   For validation reference areas, only the primary feature is included
   (intersecting features are excluded to reduce data size).
3. Reads BPP spawn points from the `boundary_placement_points` layer,
   filtered to enabled reference areas with FeatIdx 0. The build script
   does not generate spawn points; they are pre-computed by the
   allocation script and can be adjusted by the curator.
4. Reads annotation points from the `annotation_points` layer.
5. Exports reference area metadata, answer features, spawn points, and
   annotations in the same JSON format as the current build script.
6. Skips any reference area whose ReefID is not found in the current
   dataset version (with a warning). No-reef reference areas (blank
   ReefID) are always included.
7. Reads the `Commentary` attribute from the GeoPackage and includes it
   in `reference-areas.json` for tutorial/test features.

When exporting batch JSON (`test-batches.json`, `tutorial-batches.json`),
the build script includes only rows where `Enabled = 1`, preserving the
curated `QType` and sequence within each batch. This allows QAQC to promote
disabled spares or demote defaults without regenerating allocations.

Note on spawn points vs hint points:
- **BPP spawn points** are the starting positions for the 4 draggable
  boundary markers. They are generated by the allocation script using
  the perimeter-walk algorithm (which requires coastline data for
  seaward-biased placement) and stored in the GeoPackage for curator
  review. These are exported as JSON by the build script.
- **Hint/indicator points** are random dots inside the polygon that
  indicate feature location. These are generated client-side in the
  browser using `GeoUtils.randomPointsInPolygon()`. They are NOT
  pre-computed by the pipeline.

### 9.6 Build Script Outputs

| Output file | Content |
|-------------|---------|
| `docs/data/test-batches.json` | Array of test batches with question assignments |
| `docs/data/tutorial-batches.json` | Array of tutorial batches with question assignments |
| `docs/data/validation-batches.json` | Array of validation batches (same structure as test/tutorial) |
| `docs/data/answer-features.json` | GeoJSON of all answer feature polygons (test + tutorial + validation) |
| `docs/data/boundary-placement-points.json` | BPP spawn points (test + tutorial + validation) |
| `docs/data/annotation-points.json` | Annotation points (test + tutorial, may be empty) |
| `docs/data/reference-areas.json` | Reference area metadata (test + tutorial + validation) |
| `docs/data/geo-media-videos.json` | Tutorial videos (unchanged) |

`reference-areas.json` retains its current GeoJSON structure. Each feature
has the same properties as before (RA_ID, Difficulty, Commentary,
NumFeatures, RegionName, IsNoReef, HasEdgeAcc, bbox) plus a new `ReefID`
property identifying the primary reef (for debugging and validation joins).
The `Pool` property (test, tutorial, validation) is added to enable
filtering by mode. The `HasEdgeLines` and `KeyConcept` properties are
removed (edge accuracy lines are no longer supported; KeyConcept was never
used operationally).

`answer-features.json` retains its current structure: reef polygons with
RA_ID and FeatIdx properties linking each polygon to its reference area.

`boundary-placement-points.json` retains its current structure: points
keyed by RA_ID and FeatIdx.

Removed outputs (compared to current):
- `docs/data/edge-accuracy-lines.json` (edge lines removed)
- `docs/data/test-pool.json` (replaced by test-batches.json)
- `docs/data/tutorial-pool.json` (replaced by tutorial-batches.json)

### 9.7 Batch JSON Structure

The batch JSON files (`test-batches.json`, `tutorial-batches.json`,
`validation-batches.json`) replace the old pool JSON files. They define
which questions appear in each batch and in what order. All three files
share the same structure for consistency, enabling shared loading code in
the application. The application uses these to build sessions rather than
performing client-side random selection.

```json
[
  {
    "batchNumber": 1,
    "difficulty": "easy",
    "questions": [
      {
        "RA_ID": "RA-T-01-001",
        "questionType": "SAR",
        "ReefID": "R-9235-123"
      },
      {
        "RA_ID": "RA-T-01-002",
        "questionType": "BPP",
        "ReefID": "R-8442-007"
      }
    ]
  }
]
```

For validation batches, all questions have `"questionType": "VAL"` and
`"difficulty"` is omitted (or null). The `RA_ID` is the reference area
identifier used to look up spatial data from `reference-areas.json`,
`answer-features.json`, and `boundary-placement-points.json`. The `ReefID`
identifies the primary reef within that reference area.

For test and tutorial batches, questions are listed in type-group order:
all SAR questions first, then L2, L3, BPP, EAE. After QAQC, a batch may
contain fewer than 5 enabled questions for a type if suitable replacements
are not enabled.

## 10. Implementation Plan

### 10.1 Phase 1: Spatial Weights Script

Create `scripts/02-oneoff-compute-spatial-weights.py`:
- Load reef features and stratification regions.
- Compute per-region counts and 25th percentile target.
- Output `data/v1-0/in/spatial-weights.json`.

### 10.2 Phase 2: Batch Allocation Script

Create `scripts/03-oneoff-allocate-reefids-to-batches.py`:
- Implement hash-based pool partitioning.
- Implement spatial weight filtering.
- Implement progressive bounding box exclusion.
- Compute padded bounding boxes (reference areas) with baked-in random
  offsets (seeded from ReefID hash for determinism).
- Build question-type candidate pools before batching.
- Implement L2 eligibility filtering using shared L3→L2 mapping and
  NumFeatures ≤ 3 constraint.
- Implement batch assignment with type-block over-allocation:
  L2/L3/BPP/EAE: 8 per type (5 enabled + 3 disabled); SAR: 12 (8 reef
  + 4 no-reef). Validation: 25 per batch (no over-allocation).
- Implement easy/mixed tutorial split using full existing difficulty
  heuristic (document 02 Section 4.4).
- Implement question type assignment (validation uses QType = VAL).
- Generate no-reef locations for SAR (seeded by pool + batch number).
- Generate BPP spawn points for each reference area using perimeter-walk
  algorithm with coastline rejection sampling.
- Apply source dataset filtering: mark features not in
  `NW-Aus-Features_*`, `Aus-Trop-Reef-Features_*` or `CS-Features_*` as
  Enabled = 0 for test/tutorial. Validation features remain enabled.
- Assign RA_IDs to all reference areas.
- Output `data/v1-0/in/batch-allocations.gpkg` (GeoPackage with layers:
  `reference_areas`, `boundary_placement_points`, `annotation_points`).

### 10.3 Phase 3: Build Script Update

Modify `scripts/04-build-site.py`:
- Read fixed `batch-allocations.gpkg` (reference areas, BPP points,
  annotation points layers).
- For each reference area: find intersecting reef features from latest
  dataset using the fixed bounding box geometry. For validation RAs,
  include only the primary feature.
- Export JSON outputs and batch files as specified in Sections 9.6 and 9.7.
- Remove edge accuracy line export.
- Remove tutorial-pool.json and test-pool.json generation.
- Generate `docs/js/version.js` from `package.json` version field.

### 10.4 Phase 4: Application Refactor

Modify TypeScript source:
- Remove edge accuracy line loading from `data.ts` (the fetch and lookup
  function; `question-eae.ts` does not currently display them). Remove
  `HasEdgeLines` from the `ReferenceArea` interface.
- Replace configure screen with batch listing on the landing page.
- Update router (app.ts) for new URL scheme (`#/q/{mode}/{batch}/{index}`,
  `#/video/{mode}/{batch}/{section}`) where mode includes 'validate'.
- Update state.ts for batch-keyed sessions (key = `{mode}-{batch:02d}`).
- Update data.ts to load batch JSON files and build sessions from them
  (remove client-side random selection, remove pool loading).
- Replace the keyword-based `Scoring.l3ToL2()` with a shared lookup table
  covering the full 29-type L3 vocabulary (see Section 12.2).
- Update `L2_OPTIONS` from `['Coral Reef', 'Rocky Reef', 'Sand Bank', 'Other']`
  to `['Coral Reef', 'Rocky Reef', 'Sediment']`. (Only these types are retained after filtering)
- Update landing page HTML to show batch grids.
- Update tutorial video selection to use batch number as seed rather than
  a hash of the question-list string.

### 10.5 Phase 5: QAQC and Data Generation

- Run 02-oneoff to compute spatial weights (once).
- Run 03-oneoff to generate fixed ReefID batch allocations (once).
- Perform QAQC: open batch-allocations.gpkg in QGIS, set Enabled = 0 for
  unsuitable test/tutorial features, review BPP spawn points, add
  annotation points and commentary.
- Run 04 to build the site data from latest dataset + fixed allocations.
- Verify application loads and displays batches correctly.

## 11. Compatibility Notes

### 11.1 No Backward Compatibility

This refactor replaces the existing pool and session system entirely. Old
question-list-based sessions are not supported after migration.

### 11.2 Dataset Version

The reef features dataset version remains v0-9 (as specified in
`config.py`). The ReefID field is available from v0-9 onwards.

### 11.3 Relationship to Validation Feature

This refactor is a prerequisite for the validation feature (documents 12
and 13). The validation feature adds the validation landing page, assessment
screen, tab management, metrics and GeoJSON export. Those features are
implemented after this refactor is complete.

## 12. Shared L3-to-L2 Classification Mapping

### 12.1 Rationale

The current `Scoring.l3ToL2()` function uses a keyword heuristic ('coral',
'rocky', 'sand'+'bank') that covers only a subset of L3 types. The
refactored allocation draws features from the full reef dataset, which
includes 29 L3 types (e.g. Oceanic Platform, Paleo Coast Rocky Reef). The
keyword heuristic misclassifies several of these.

### 12.2 Implementation

Replace the keyword heuristic with a single shared lookup table used by
both training/test scoring and validation metrics:

```typescript
const L3_TO_L2: Record<string, string> = {
    'Coral Reef': 'Coral Reef',
    'Coral Reef Bank': 'Coral Reef',
    'Coral Reef Flat': 'Coral Reef',
    'High Intertidal Coral Reef': 'Coral Reef',
    'Oceanic Lagoon Patch Coral Reef': 'Coral Reef',
    'Oceanic Rim Coral Reef': 'Coral Reef',
    'Oceanic Flow Coral Reef': 'Coral Reef',
    'Oceanic Platform Coral Reef': 'Coral Reef',
    'Oceanic Lagoon Coral Reef': 'Coral Reef',
    'Seagrass on Coral Reef': 'Coral Reef',
    'Rocky Reef': 'Rocky Reef',
    'Limestone Reef': 'Rocky Reef',
    'Sandy Limestone Pavement': 'Rocky Reef',
    'Low Relief Rocky Reef': 'Rocky Reef',
    'Paleo Coast Rocky Reef': 'Rocky Reef',
    'Intertidal Sediment': 'Sediment',
    'Sand Bank': 'Sediment',
    'Non-reef Bank': 'Sediment',
    'Seagrass on Sediment': 'Sediment',
    'Oceanic vegetated sediments': 'Sediment',
    'Oceanic Platform': 'Sediment',
    'High Intertidal Sediment Reef': 'Sediment Reef',
    'Stromatolite Reef': 'Microbial Reef',
    'Vegetated Cay': 'Reef Island',
    'Unvegetated Cay': 'Reef Island',
    'Island': 'Terrestrial Island',
    'Mainland': 'Terrestrial Island',
    'Man Made': 'Other',
    'Unknown': 'Other'
};
```

This table is defined once in `scoring.ts` and referenced by both the L2
question scoring and the validation metrics module. The existing
`Scoring.l3ToL2()` function is updated to use this table with a fallback
to 'Other' for unrecognised values.

### 12.3 L2 Question UI Options

The L2 question radio buttons are updated from
`['Coral Reef', 'Rocky Reef', 'Sand Bank', 'Other']` to
`['Coral Reef', 'Rocky Reef', 'Sediment']`.

### 12.4 L2 Question Eligibility Filtering

L2 questions are restricted to reference areas where ALL answer features
map to one of the three core L2 categories: Coral Reef, Rocky Reef, or
Sediment. Reference areas containing any feature that maps to a rarer L2
category (Sediment Reef, Microbial Reef, Reef Island, Terrestrial Island,
Other) are excluded from L2 question eligibility. This ensures the
trainee only encounters questions where the correct answer is one of the
presented radio button options.

L2 questions also require `NumFeatures <= 3`, preserving the current
interaction design where L2 classification is limited to small multi-feature
sets.

This filtering is applied during question type assignment in the
allocation script (step 6 of Section 9.3). L3 questions do not have this
restriction because the L3 dropdown includes the full vocabulary.

## 13. Source Dataset Filtering

### 13.1 Rationale

The existing pipeline filters source features by the `Dataset` attribute,
retaining only `NW-Aus-Features_*` and `Aus-Trop-Reef-Features_*`. These
datasets represent recently mapped, quality-controlled features suitable
for training. The hash-based allocation operates on all features with a
valid ReefID, which includes features from older, lower-quality datasets
(original GBR, original Torres Strait).

### 13.2 Approach

Rather than excluding non-preferred features from the allocation entirely
(which would reduce the pool in the GBR region below usable levels), the
allocation script includes all features but marks those from non-preferred
datasets as `Enabled = 0` by default for test and tutorial pools. This
preserves the allocation stability (a feature's batch assignment never
changes) while keeping only quality-controlled features active.

### 13.3 Preferred Datasets

Features are considered high-quality for training if their `Dataset`
attribute matches any of:

- `NW-Aus-Features_*` — Recently mapped north-west Australia features.
- `Aus-Trop-Reef-Features_*` — Quality-controlled re-mapped features
  (includes upgraded GBR and Torres Strait features).
- `CS-Features_*` — Coral Sea features (previously excluded due to
  missing imagery; a WMTS service for this region will be added).

Features not matching any of these patterns are disabled by default. If
the GBR mapping is improved in future and features receive the
`Aus-Trop-Reef-Features_*` label, they can be re-enabled in the
GeoPackage to enlarge the active pool.

### 13.4 Validation Pool

Validation features are never disabled regardless of their source dataset.
The validation assessment measures digitisation uncertainty across the
entire reef features dataset including all regions and quality levels.

### 13.5 Lazy Loading by Mode

The `answer-features.json` file may be large due to full-resolution
validation polygons and the broader geographic scope. To mitigate this,
the build script may split outputs by mode:

- `docs/data/answer-features-tutorial.json`
- `docs/data/answer-features-test.json`
- `docs/data/answer-features-validation.json`

The application loads only the file(s) relevant to the current mode. If
file sizes remain acceptable (under 5 MB per file) after prototyping, a
single unified file is preferred for simplicity. The decision is deferred
to implementation based on measured file sizes.
