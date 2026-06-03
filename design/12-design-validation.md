# Design: Validation Data Collection

This document specifies the validation data collection feature of the reef
boundary mapping training guide web application. The validation mode allows
operators to independently re-assess reef feature boundaries and classifications,
producing a dataset that quantifies the positional and attribute uncertainty of
the Australian Tropical Reef Features dataset.

## 1. Purpose

### 1.1 Objective

The validation feature produces a repeat-digitisation uncertainty estimate for
the reef features dataset. Validators independently assess reef boundary
positions and classification attributes for a stratified random sample of
mapped features. The difference between the validation assessments and the
published mapping represents the magnitude of likely boundary and attribute
error.

### 1.2 What This Is Not

This is not gold-standard validation. Any systematic biases in the satellite
imagery or shared by both original mappers and validators will propagate into
both the mapping and the validation data. The result is better described as an
estimate of the variation that would be observed if repeat digitisation were
performed.

### 1.3 Known Limitations

The validators (Eric Lawrey, Rachel Bycroft) are the same people who produced
the original mapping. They will remember regional patterns (e.g. that an area
contains mostly coral reefs or mostly rocky reefs). The assessment is therefore
not fully independent. This is an accepted limitation.

Validators will spend more time per location than during the original
digitisation, so boundary accuracy from validation may be slightly better than
the original mapping accuracy. This means the validation error estimate is
conservative (the true mapping error is likely equal to or greater than the
measured validation error).

### 1.4 Validators

Two expert validators perform the primary assessment. Both digitised the
original dataset and have extensive experience with reef identification in
satellite imagery. Additional novice validators may participate to provide a
human baseline comparison. Each validator's data is stored and exported
independently, allowing person-to-person variation analysis.

## 2. Validation Workflow

### 2.1 Per-Feature Assessment

Each validation observation targets a single reef feature. The validator:

1. Views satellite imagery at the feature location. The existing mapped boundary
   is not displayed. The target feature is indicated by 3 random points within
   the polygon (expandable to 6 on request).
2. If no reef is present at the indicated location, checks the "No reefs
   present" checkbox and optionally adds a note (see Section 6.7).
3. Otherwise, drags 4 boundary points to the perceived true reef edge (same
   mechanism as the Boundary Point Placement training question).
4. Assigns classification attributes: RB_Type_L3, FeatConf, TypeConf,
   Attachment and DepthCat.

All tasks are completed on a single screen before advancing to the next feature.

### 2.2 Batch Structure

Features are grouped into batches of 25. Each batch corresponds to one work
session. Batches are numbered and deterministic: batch N contains the same 25
features for every validator. Up to 40 batches (1000 features) are pre-generated
by the data pipeline.

Validators may start batches in any order and resume incomplete batches across
browser sessions. A batch is complete when all 25 features have been assessed.
Partial progress is preserved.

### 2.3 Revision

Validators may return to any previously assessed feature within a batch and
revise their boundary points or classification. The goal is the most accurate
data possible, not a test of the person. No history of revisions is maintained.

## 3. Blinding

The existing mapped reef boundary polygon is never displayed during validation.
This ensures the validator's boundary placement is independent of the original
digitisation.

The feature outlines overlay toggle that is available in training and test modes
is disabled (hidden) during validation mode. The only visual indication of the
target feature is the set of indicator points.

The "Labels" and "Notes" overlay checkboxes in the left panel are also hidden
during validation mode. These controls are not relevant because validation
assesses a single feature without contextual labels or annotation.

## 4. Feature Indication

### 4.1 Indicator Points

Each validation feature is shown to the validator using 3 random points
positioned inside the polygon. These points indicate the approximate location
and extent of the feature without revealing the boundary shape.

An "Extra points" button in the left panel (alongside the overlay toggles)
reveals 3 additional points (6 total) for situations where the initial 3 are
insufficient to disambiguate adjacent features in complex environments.

### 4.2 Client-Side Generation

Indicator points are generated in the browser using the same
`GeoUtils.randomPointsInPolygon()` function used for training BPP hint points.
This provides a single mechanism for all modes (training, test, validation).

For validation, the random number generator is seeded with a deterministic hash
of the feature's ReefID. This ensures that all validators see identical
indicator point positions for the same feature, without requiring pre-computed
data from the Python pipeline.

The seeded PRNG is used only for validation mode. Training and test hint points
continue to use the unseeded `Math.random()` (their positions do not need to be
reproducible across sessions).

### 4.3 Bounding Box

A bounding box rectangle is drawn on the map using the same padding and
randomised positioning code as the training and test questions. The bounding box
is computed from the primary polygon geometry (identical algorithm to how
training questions frame a selected feature). This assists with re-orientation
after zooming.

## 5. Boundary Point Placement

### 5.1 Mechanism

The boundary point placement uses the same mechanism as the BPP training
question type. Four draggable point markers are placed on the map at
pre-generated spawn positions.

In validation mode the leash constraint is disabled. Points may be dragged
to any location on the map. This accommodates the larger mapping errors that
can occur in the GBR where the standard leash radius is too small. During
drag, a small circle (approximately 15 m radius) is drawn at the original
spawn position as a visual reference to help the validator recall which
boundary region each point was assigned to. The constraint is only disabled
for validation; training and test BPP questions retain the standard leash.

### 5.2 Spawn Point Generation

Spawn points are generated by the Python pipeline using the perimeter-walk
algorithm (identical to the training BPP spawn point generation described in
02-design-reef-map-guide.md Section 4.2). The algorithm:

1. Walks the exterior ring of the polygon.
2. Samples 4 positions at equal 25% spacing along the perimeter.
3. Offsets each position outward along the boundary normal by a random distance
   scaled to reef size.
4. Applies coastline rejection sampling to favour seaward placement.

The leash radius for each point is the larger of 40% of the inter-point spacing
or 1.05 times the maximum spawn offset distance.

### 5.3 Code Sharing with BPP

The boundary point placement interaction (draggable markers, leash circles, snap
lines, distance computation) is shared between the validation assessment and the
BPP training question. The existing BPP handler code is refactored to extract
the shared map interaction logic into a reusable component.

## 6. Classification Assessment

### 6.1 Attributes

The validator assigns five attributes per feature:

| Attribute | Control | Allowed values |
|-----------|---------|----------------|
| RB_Type_L3 | Dropdown | Full controlled vocabulary (see Section 6.2) |
| FeatConf | Radio buttons | Very Low, Low, Medium, High |
| TypeConf | Radio buttons | Very Low, Low, Medium, High |
| Attachment | Radio buttons | Fringing, Isolated, Oceanic, Land |
| DepthCat | Radio buttons | Land, Surface, Intertidal, Very Shallow, Shallow, Deep |

### 6.2 RB_Type_L3 Controlled Vocabulary

The dropdown presents the full list of Level 3 types in the following order:

Coral Reef, Coral Reef Bank, Coral Reef Flat, High Intertidal Coral Reef,
High Intertidal Sediment Reef, Stromatolite Reef, Rocky Reef,
Sandy Limestone Pavement, Limestone Reef, Low Relief Rocky Reef,
Paleo Coast Rocky Reef, Intertidal Sediment, Sand Bank, Non-reef Bank,
Oceanic Lagoon Patch Coral Reef, Oceanic Lagoon Coral Reef,
Oceanic Rim Coral Reef, Oceanic Flow Coral Reef, Oceanic Platform Coral Reef,
Vegetated Cay, Unvegetated Cay, Island, Mainland,
Seagrass on Coral Reef, Seagrass on Sediment, Oceanic vegetated sediments,
Oceanic Platform, Man Made, Unknown.

RB_Type_L2 is derived automatically from RB_Type_L3 (not separately assigned).

### 6.3 UI Layout

The screen layout matches the training question screen: left panel for image
style switching, enhancement controls and the "Extra points" button; centre map
with boundary point markers; right panel for classification fields.

The right panel is scrollable and contains, in order from top:

1. A brief combined instruction (one or two sentences reminding the validator
   to drag boundary points and assign classifications). A help icon (?) next
   to the question type label expands an inline help panel with guidance:
   adjust image styles for clarity, use the black indicator dots and Extra
   Points button to identify the target feature, drag the four red boundary
   dots to the best estimate of the feature edge, use external imagery sources
   (Google Earth, Queensland Globe) to improve assessment, and record notes on
   uncertain features for later revisit. Validators are assumed to be familiar
   with the tool from training.
2. "No reefs present" checkbox (see Section 6.7).
3. RB_Type_L3 dropdown (single control, full vocabulary).
4. FeatConf radio buttons (single row: Very Low, Low, Medium, High).
5. TypeConf radio buttons (single row: Very Low, Low, Medium, High).
6. Attachment radio buttons (single row: Fringing, Isolated, Oceanic, Land).
7. DepthCat radio buttons (single row: Land, Surface, Intertidal, Very Shallow,
   Shallow, Deep).
8. Note text input (free-text, for flagging features for secondary review).

Radio buttons are preferred over dropdowns for FeatConf, TypeConf, Attachment
and DepthCat because they require one click rather than two. All fields should
be visible without scrolling on a standard desktop monitor, but the panel
scrolls gracefully on smaller screens.

### 6.4 Notes Field

A free-text note field below DepthCat allows the validator to flag features for
secondary review. Features with a non-empty note are indicated in the progress
dots with an orange fill colour (distinct from the standard filled-dot colour
for answered features). This supports a workflow where uncertain features are
marked during a first pass and revisited later. The note is stored and exported
as a string property `note` on the feature record.

### 6.7 No Reefs Present

A checkbox labelled "No reefs present" is positioned above the RB_Type_L3
dropdown. It is unchecked by default. This allows the validator to record that
no reef exists at the indicated location, identifying false positives in the
original mapping.

**When checked:**

- Classification fields (RB_Type_L3, FeatConf, TypeConf, Attachment, DepthCat)
  are visually greyed out and disabled.
- Boundary point markers are greyed out and non-draggable.
- The Notes field remains active and editable.
- The feature is marked as complete without requiring any other fields.

**When unchecked:**

- All classification fields and boundary points return to their normal
  interactive state.
- Previously entered values and boundary point positions are retained. Toggling
  the checkbox does not clear user input.
- Normal completeness rules apply.

Boundary points are retained in localStorage and in the GeoJSON export
regardless of the checkbox state. This ensures positions survive
backup/restore cycles. Post-processing scripts ignore boundary point records
for features where `noReef` is true.

### 6.8 Interaction Time Tracking

Each validation feature records cumulative active interaction time in seconds.
A per-question timer starts when the feature is displayed and accumulates while
the user interacts. After 3 minutes of no mouse, key, or touch events on the
document, the timer pauses. Any subsequent interaction resumes it. Navigating
away (Next/Prev/dot click) stops the timer for that feature.

Returning to a previously visited feature resumes accumulation from its stored
value. The 3-minute inactivity timeout is deliberately long to avoid false
pauses when the validator consults external imagery (e.g. Google Earth) in
another window.

The accumulated time is stored per feature as an integer `timeSeconds` in
localStorage and exported as a flat property on the feature-assessment record.

### 6.9 Image Style Persistence

When the validator navigates away from a feature, the current enhancement state
(active preset and per-style variables) is saved to the feature record. On
returning to that feature, the saved enhancement settings are restored. This
allows each feature to retain its own tuned imagery view across revisits.

## 7. Assessment Interface Navigation

### 7.1 Within a Batch

Navigation within a batch follows the same pattern as the test question loop:

- Sequential Next/Prev buttons in the bottom bar.
- Progress dots in the top bar showing completion state for all 25 features.
- Dots are clickable for random-access navigation.
- Filled dots indicate assessed features; ring indicates current; hollow
  indicates unassessed. Orange fill indicates features with a non-empty note.
- The validator may skip features and return to them later.

### 7.2 Completion

When all 25 features in a batch are assessed, the batch is marked complete.
The application then opens a validation batch results page showing completion
summary and key metrics for that batch. Returning to the validation landing
page shows the same summary metrics inline in the batch list.

### 7.3 Top Bar

The top bar displays: home button, "Validation" mode label, batch number,
position within batch (e.g. "Feature 12/25"), and progress dots.

## 8. Validation Landing Page

### 8.1 Access

A "Validate" button on the application home page (alongside Tutorial and Test)
navigates to the validation pool page at `#/pool/validate`. This page extends
the standard batch-tile pool page with additional controls for validator
metadata, tabs and data export/import.

### 8.2 Page Layout

The page has three vertical zones:

1. Introduction text (always visible, above the tab strip).
2. Tab strip with action buttons (Download, Load).
3. Tab content area (metadata fields and batch table for the active tab).

### 8.3 Introduction

The introduction text briefly explains the validation purpose: to produce an
assessment of the uncertainty of repeat digitisation of the reef features
dataset. The text explains that the validator will independently place boundary
points and assign classification attributes for a random sample of features
without seeing the existing mapped boundaries.

### 8.4 Tab Strip

Each tab represents one validation collection. Tabs are structurally uniform.

- **First tab.** Created automatically on first visit. Cannot be closed.
  Labelled "Unnamed" until the user enters a name, then labelled with the
  name. This tab is unlocked (editable) by default and selected on page load.
- **Loaded tabs.** Created by loading a GeoJSON file. Labelled with the
  validator name from the file metadata. Each has a close button (×) that
  removes the tab and its data from localStorage (no confirmation needed — the
  source file is retained by the user). Loaded tabs are locked (read-only) by
  default.

Each tab displays a lock icon that serves as an edit toggle. Clicking the icon
switches between locked (read-only) and unlocked (editable). Any tab can be
unlocked. The lock state is visual and immediate; no confirmation is required.

Action buttons to the right of the tab strip:

- **Download** exports the active tab's complete dataset as a single GeoJSON
  file. The filename includes the validator name and export date.
- **Load** accepts a GeoJSON file and creates or replaces a tab (see
  Section 8.7).

### 8.5 Tab Content

The active tab's content area contains two sections:

**Metadata fields** (top of content area):

| Field | Control | Purpose |
|-------|---------|---------|
| Name | Text input | Identifies the validator; also sets the tab label |
| Expertise | Radio buttons: Expert, Novice | Stratifies results in post-processing |

Both fields are editable only when the tab is unlocked. Changing the name
field updates the tab label immediately. Metadata persists in localStorage as
part of the tab's data.

**Batch table** (below metadata):

| Column | Content |
|--------|---------|
| Batch | Batch number (1 to 40) |
| Progress | Fraction complete (e.g. 15/25) with progress bar |
| Action | Resume button (or View if locked) |
| Notes | Count of features with non-empty notes (blank if zero) |
| Time | Sum of interaction time across features, formatted as minutes |
| False Reefs | Count of features marked as no-reef (blank if zero) |
| Boundary p50 | 50th percentile boundary error in metres (blank if incomplete) |
| L2 match | L2 classification agreement percentage |
| Confidence | Combined FeatConf + TypeConf average ordinal difference |
| Attachment | Attachment agreement percentage |
| DepthCat | DepthCat average ordinal difference |

Completed batches have a green background. Batches with no progress have a
neutral background.

When the tab is unlocked, the Action column shows "Start" for batches with
zero progress and "Resume" for batches with partial or complete progress.
When the tab is locked, the Action column shows a View button that opens the
batch in non-editable review mode.

### 8.6 Lock/Unlock Behaviour

- The first tab starts unlocked. All loaded tabs start locked.
- Locking a tab disables the name and expertise fields, replaces Resume
  buttons with View buttons, and prevents modification of assessment data
  when navigating into a batch.
- Unlocking a tab enables full editing: metadata fields become editable,
  Resume buttons appear, and assessment data can be modified.
- Lock state persists in localStorage.
- Viewing a locked batch opens the assessment screen in read-only mode:
  boundary points are displayed as static (non-draggable) markers,
  classification fields are disabled. The mapped polygon boundaries remain
  hidden (blinding is preserved even in review). If implementing read-only
  mode proves disproportionately complex, the lock feature may be deferred
  and all tabs treated as editable.

### 8.7 Load Behaviour

When a GeoJSON file is loaded:

- If the file's validator name matches the name of an existing tab, the file
  replaces that tab's data. A confirmation prompt is shown: "Replace existing
  data for '{name}'?"
- If the file's validator name does not match any existing tab, a new locked
  tab is created with that name.

### 8.8 Empty State (First Visit)

On first visit (no name entered, no data):

- Introduction text is visible.
- Tab strip shows one tab labelled "Unnamed" (selected, unlocked).
- Tab content shows the name field (empty, with placeholder "Enter your name
  to begin") and expertise radio (no selection).
- The batch table is hidden. A prompt is shown: "Enter your name above to
  begin validating."
- Download is dimmed (no data to export).
- Load is active (allows loading another person's data before starting).

Once the user enters a name and selects an expertise level, the batch table
appears showing all 40 batches at 0/25 progress. The tab label updates to
the entered name.

## 9. Summary Metrics

### 9.1 Boundary Error (p50)

The 50th percentile of boundary positional error across all assessed features
in the batch. For each of the 4 boundary points per feature, the geodesic
distance from the placed point to the nearest point on the mapped polygon edge
is computed. The 50th percentile of all distances in the batch (up to 100
measurements for a full batch) is reported.

This metric is intentionally the 50th percentile rather than the 90th. The 50th
percentile produces a smaller, more encouraging number. The 90th percentile is
the key scientific metric but is reserved for formal post-processing analysis
to avoid discouraging validators mid-session.

### 9.2 L2 Classification Match

Percentage of features where the validator's RB_Type_L2 (derived from their
assigned RB_Type_L3) matches the mapped feature's RB_Type_L2. This is a coarse
metric that should show high agreement, providing positive reinforcement.

The application derives RB_Type_L2 from RB_Type_L3 using the following mapping:

| RB_Type_L3 | RB_Type_L2 |
|------------|------------|
| Coral Reef | Coral Reef |
| Coral Reef Bank | Coral Reef |
| Coral Reef Flat | Coral Reef |
| High Intertidal Coral Reef | Coral Reef |
| Oceanic Lagoon Patch Coral Reef | Coral Reef |
| Oceanic Rim Coral Reef | Coral Reef |
| Oceanic Flow Coral Reef | Coral Reef |
| Oceanic Platform Coral Reef | Coral Reef |
| Oceanic Lagoon Coral Reef | Coral Reef |
| Seagrass on Coral Reef | Coral Reef |
| Rocky Reef | Rocky Reef |
| Limestone Reef | Rocky Reef |
| Sandy Limestone Pavement | Rocky Reef |
| Low Relief Rocky Reef | Rocky Reef |
| Paleo Coast Rocky Reef | Rocky Reef |
| Intertidal Sediment | Sediment |
| Sand Bank | Sediment |
| Non-reef Bank | Sediment |
| Seagrass on Sediment | Sediment |
| Oceanic vegetated sediments | Sediment |
| Oceanic Platform | Sediment |
| High Intertidal Sediment Reef | Sediment Reef |
| Stromatolite Reef | Microbial Reef |
| Vegetated Cay | Reef Island |
| Unvegetated Cay | Reef Island |
| Island | Terrestrial Island |
| Mainland | Terrestrial Island |
| Man Made | Other |
| Unknown | Other |

### 9.3 Confidence Score

Combined FeatConf and TypeConf average ordinal difference. Each confidence
level is mapped to an ordinal scale:

| Level | Value |
|-------|-------|
| High | 3 |
| Medium | 2 |
| Low | 1 |
| Very Low | 0 |

For each feature, the absolute difference between the validator's ordinal value
and the mapped feature's ordinal value is computed for both FeatConf and
TypeConf. The batch metric is the mean of all absolute differences (2 per
feature, up to 50 values for a full batch).

### 9.4 Attachment Match

Percentage of features where the validator's Attachment value matches the
mapped feature's Attachment value.

### 9.5 DepthCat Score

Average ordinal difference for DepthCat. Each depth category is mapped to an
ordinal scale:

| Category | Value |
|----------|-------|
| Land | 5 |
| Surface | 4 |
| Intertidal | 3 |
| Very Shallow | 2 |
| Shallow | 1 |
| Deep | 0 |

The absolute difference between the validator's ordinal value and the mapped
feature's ordinal value is computed per feature. The batch metric is the mean
absolute difference.

### 9.6 False Reefs

The count of features within a batch where the validator checked "No reefs
present". This metric identifies potential false positives in the original
mapping. Features marked as no-reef are excluded from all other summary
metric calculations (boundary p50, L2 match, confidence, attachment, depth
category). If all assessed features in a batch are marked as no-reef, the
other metric columns display as blank.

### 9.7 In-Browser Computation

All summary metrics are computed client-side. This requires the mapped polygon
geometries and attributes for all validation features to be loaded in the
browser. The data pipeline exports validation polygons as part of the unified
`answer-features.json` file (up to 1000 primary feature polygons with
Pool=validation; intersecting features are excluded to reduce data size).
Polygons are exported at full resolution (no simplification) because
simplification would introduce boundary errors that corrupt the distance
metric. The validation subset is approximately 2.9 MB; the unified file
across all modes is approximately 16 MB total.

## 10. Data Export Format

### 10.1 Structure

The export is a single GeoJSON FeatureCollection (EPSG:4326) containing all
assessed features across all batches for one validator.

### 10.2 Top-Level Metadata

The `appVersion` field is read from `package.json` at build time.
`scripts/04-build-site.py` writes a generated file (e.g.
`docs/js/version.js`) containing a single constant that the application
references at export time.

```json
{
  "type": "FeatureCollection",
  "metadata": {
    "validator": "Eric Lawrey",
    "expertise": "Expert",
    "exportDate": "2026-05-26T10:30:00Z",
    "appVersion": "1.0.0"
  },
  "features": [...]
}
```

### 10.3 Feature Assessment Records

Each assessed feature produces one GeoJSON Feature with Point geometry at the
feature centroid (computed client-side from the polygon in
`answer-features.json`):

```json
{
  "type": "Feature",
  "geometry": {"type": "Point", "coordinates": [118.500, -17.200]},
  "properties": {
    "obsType": "feature-assessment",
    "batchNumber": 3,
    "featureIndex": 12,
    "ReefID": "NW-0042",
    "RA_ID": "RA-V-03-013",
    "complete": true,
    "noReef": false,
    "RB_Type_L3": "Coral Reef",
    "FeatConf": "High",
    "TypeConf": "Medium",
    "Attachment": "Fringing",
    "DepthCat": "Very Shallow",
    "note": null,
    "timeSeconds": 87,
    "activePreset": "s2-alltide-local",
    "s2_alltide_local_style": "{\"blackR\":10,\"blackG\":40,...}"
  }
}
```

| Property | Type | Description |
|----------|------|-------------|
| obsType | string | Always "feature-assessment" |
| batchNumber | integer | Batch number (1 to 40) |
| featureIndex | integer | Position within batch (0 to 24) |
| ReefID | string | Persistent identifier from the reef features dataset |
| RA_ID | string | Reference area identifier for batch/feature lookup |
| complete | boolean | Whether all fields are filled and boundary points placed, or noReef is true |
| noReef | boolean | True if the validator determined no reef exists at this location |
| RB_Type_L3 | string or null | Validator's classification (may be null or residual when noReef is true) |
| FeatConf | string or null | Feature confidence level |
| TypeConf | string or null | Type confidence level |
| Attachment | string or null | Attachment classification |
| DepthCat | string or null | Depth category |
| note | string or null | Free-text note for flagging features |
| timeSeconds | integer | Cumulative active interaction time in seconds |
| activePreset | string or null | Last active image style preset key |
| {key}_style | string or null | Per-preset JSON of modified style variables (only if non-default) |

### 10.4 Boundary Point Records

Each boundary point produces one GeoJSON Feature with Point geometry at the
validator's placed position:

```json
{
  "type": "Feature",
  "geometry": {"type": "Point", "coordinates": [118.501, -17.199]},
  "properties": {
    "obsType": "boundary-point",
    "batchNumber": 3,
    "featureIndex": 12,
    "RA_ID": "RA-V-03-013",
    "ReefID": "NW-0042",
    "pointIndex": 1
  }
}
```

| Property | Type | Description |
|----------|------|-------------|
| obsType | string | Always "boundary-point" |
| batchNumber | integer | Batch number (1 to 40) |
| featureIndex | integer | Position within batch (0 to 24) |
| RA_ID | string | Reference area identifier (same as parent assessment) |
| ReefID | string | Persistent reef identifier from the reef features dataset |
| pointIndex | integer | Boundary point index (1 to 4) |

### 10.5 Partial Data

Incomplete batches are included in the export. Features where the validator has
started but not finished are marked with `"complete": false`. Boundary points
are exported at their current positions even if the assessment is incomplete.
Post-processing scripts filter on the `complete` flag.

### 10.6 Matching to Source Dataset

The `ReefID` field is the join key for matching validation observations to the
source reef features dataset. This allows the export to remain independent of
any specific dataset version. When the reef features dataset is updated (e.g.
boundaries improved), the same validation observations can be re-assessed
against the new version by joining on ReefID.

No reference attribute values are included in the export. Post-processing
scripts join against the reef features dataset to compute agreement statistics.

## 11. Data Pipeline

### 11.1 Pool Allocation

Validation features are allocated by the unified pool allocation pipeline
described in document 14 (Design: Pool Allocation and Pipeline Refactor).
Features are assigned to the validation pool via deterministic hashing of
ReefID (50% of all features). Spatial stratification ensures approximately
equal geographic representation. No type stratification is applied.

Validation features are allocated first in the progressive exclusion process.
Unlike test and tutorial features, validation features do not require bounding
box overlap exclusion because the validation assessment examines individual
features without displaying surrounding context.

### 11.2 Source Filtering

Validation candidates are drawn from the entire reef features dataset including
GBR, Torres Strait and Coral Sea features. All features with a valid ReefID
that hash into the validation pool band are eligible. No manual review or
disabling of individual features is supported for validation.

### 11.3 Batch Assignment

Within the spatially-stratified validation pool, features are ordered by their
hash value and assigned to batches of 25 sequentially. Batch 1 receives
features 1 to 25, batch 2 receives 26 to 50, and so on. Up to 40 batches
(1000 features) are generated. The allocation is deterministic from the
ReefID hash alone.

### 11.4 No-Reef Exclusion

The validation set contains only mapped reef features drawn from the reef
features dataset. No-reef locations are excluded because the validation
assessment (boundary placement and classification) does not apply to
locations without reef features.

### 11.5 Build Script Export

`scripts/04-build-site.py` reads the validation allocation and exports
validation data as part of the unified output files:

| Output file | Content |
|-------------|---------|
| `docs/data/validation-batches.json` | Batch structure (same format as test/tutorial batches) |
| `docs/data/reference-areas.json` | Includes validation reference areas (Pool=validation) |
| `docs/data/answer-features.json` | Includes validation polygon geometries (keyed by RA_ID, primary feature only) |
| `docs/data/boundary-placement-points.json` | Includes validation spawn points (keyed by RA_ID) |

Validation reference areas, polygon geometries, and spawn points are
included in the same unified data files as training and test data (see
document 14, Section 9.6). They are distinguished by the `Pool` property
on the reference area. Separate `validation-features.json` and
`validation-spawn-points.json` files are not needed.

For validation reference areas, only the primary feature polygon (the
feature matching ReefID) is included in `answer-features.json`.
Intersecting features are excluded to reduce data size, since the
validation assessment targets only the primary feature.

Indicator points are not pre-computed. They are generated client-side from
the polygon geometries (see Section 4.2).

Validation polygons are exported at full resolution (no simplification)
because simplification would introduce boundary errors that corrupt the
distance metric. The validation primary-feature-only subset is
approximately 2.9 MB. The unified `answer-features.json` across all modes
is approximately 16 MB total, which is acceptable for eager loading.

### 11.6 validation-batches.json Structure

Validation batches use the same JSON structure as test and tutorial
batches (see document 14, Section 9.7) for consistency and code sharing:

```json
[
  {
    "batchNumber": 1,
    "difficulty": null,
    "questions": [
      {
        "RA_ID": "RA-V-01-001",
        "questionType": "VAL",
        "ReefID": "NW-0042"
      },
      {
        "RA_ID": "RA-V-01-002",
        "questionType": "VAL",
        "ReefID": "NW-0043"
      }
    ]
  }
]
```

Each validation "question" has `questionType: "VAL"`. The `RA_ID` is used
to look up the primary feature polygon, spawn points, and reference area
metadata from the shared data files. The `ReefID` is included for export
and indicator point seeding.

### 11.7 Missing Data Handling

If `validation-batches.json` is absent or contains zero batches (e.g. the
pipeline has not been run), the validation landing page displays a warning
banner: "Validation data not available. Run the data pipeline to generate
validation batches." The batch table is hidden. This is an edge case
during initial development only.

## 12. localStorage Structure

### 12.1 Keying

Validation data is stored under a dedicated localStorage key
(`reef-map-guide-validation`). The stored object contains an ordered array of
tab records:

```json
{
  "version": 1,
  "activeTab": 0,
  "tabs": [
    {
      "name": "Eric Lawrey",
      "expertise": "Expert",
      "locked": false,
      "closeable": false,
      "batches": { ... }
    },
    {
      "name": "Rachel Bycroft",
      "expertise": "Expert",
      "locked": true,
      "closeable": true,
      "batches": { ... }
    }
  ]
}
```

The `version` field is an integer that tracks the localStorage schema version.
On load, a migration function upgrades older data structures to the current
version. This allows future schema changes without losing existing data.

The first tab (`tabs[0]`) is created on first visit and cannot be closed
(`closeable: false`). Subsequent tabs are created by loading files and can be
closed. The `locked` flag determines editability. The `activeTab` index records
which tab was last selected.

### 12.2 Per-Batch State

Each batch stores an array of 25 feature records:

```json
{
  "batchNumber": 1,
  "features": [
    {
      "ReefID": "NW-0042",
      "answered": true,
      "noReef": false,
      "boundaryPoints": [[lon, lat], [lon, lat], [lon, lat], [lon, lat]],
      "RB_Type_L3": "Coral Reef",
      "FeatConf": "High",
      "TypeConf": "Medium",
      "Attachment": "Fringing",
      "DepthCat": "Very Shallow",
      "note": null,
      "timeSeconds": 87,
      "mapState": { "center": [lon, lat], "zoom": 14, "style": "S2 All Tide" },
      "activePreset": "s2-alltide-local",
      "perStyleVars": { "s2-alltide-local": { "blackR": 10, "..." : "..." } }
    }
  ]
}
```

### 12.3 Save Triggers

State is persisted to localStorage on: Next/Prev navigation, returning to the
batch list, and the beforeunload event.

## 13. URL Scheme

| Route | Screen |
|-------|--------|
| `#/pool/validate` | Validation landing/pool page |
| `#/q/validate/{batch}/{index}` | Assessment screen (batch number, feature index) |

The validation mode uses the same URL patterns as test and tutorial:
`#/pool/{mode}` for the batch listing page and `#/q/{mode}/{batch}/{index}`
for the question/assessment screen.

The URL does not encode the validator name. The active validator is determined
from the currently selected tab in localStorage (`activeTab` index). When
navigating into a batch, edits target the tab that was selected on the
validation landing page.

## 14. Satellite Imagery for Coral Sea

### 14.1 Planned Extension

The Coral Sea region requires separate WMTS layers that are not yet configured.
The application design accommodates Coral Sea features in the validation pool.
When the WMTS layers become available they will be added to the map layer list
as additional imagery options.

### 14.2 Interim Behaviour

Validation features from the Coral Sea can be allocated to batches before the
imagery is available. If a validator navigates to such a feature, the map
displays whichever layers are configured. The all-tide composite provides
partial coverage of the Coral Sea periphery. Features in areas with no imagery
coverage will show blank tiles. This is acceptable during the interim period.

## 15. Post-Processing (Phase 2)

Post-processing of validation results to produce publication-quality analysis
is performed by Python scripts in a subsequent phase. This includes:

- Cumulative distribution plots of boundary positional error (x-axis: error in
  metres, y-axis: cumulative probability) with the 90th percentile marked.
- Multi-validator overlay plots comparing expert distributions against novice
  baseline.
- Confusion matrices for RB_Type_L2 and RB_Type_L3 classification.
- Per-region and per-type breakdown of boundary error.
- Statistical comparison between validators.

The web application does not produce these analyses. Its role is limited to data
collection, basic per-batch summary metrics (Section 9) and GeoJSON export.

## 16. Implementation Dependencies

### 16.1 Pool Allocation Refactor (Document 14)

The unified pool allocation pipeline (document 14) must be completed before
the validation feature is implemented. This refactor establishes the
hash-based pool partitioning, spatial stratification, progressive exclusion
and batch assignment that the validation feature depends on.

### 16.2 BPP Code Refactoring

The boundary point placement interaction logic (draggable markers, leash
enforcement, snap-to-boundary distance computation) is currently implemented
within `question-bpp.ts`. This code must be refactored into a shared module
that both the BPP training question and the validation assessment can use.

### 16.3 ReefID Integration

The reef features dataset attribute `ReefID` must be carried through the data
pipeline and included in all feature exports. The `ReefID` attribute is present
in the source dataset from version v0-9 onwards
(`AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_v0-9.shp`). The pipeline
already references v0-9 via `config.py` `AUS_FEATURES_VERSION`.

### 16.4 Validation Feature Polygons

The build script must export polygon geometries for all validation features
as part of the unified `answer-features.json` file (keyed by RA_ID, with
Pool=validation on the parent reference area). This enables boundary error
computation client-side and indicator point generation in the browser.

### 16.5 Seeded PRNG for Indicator Points

The `GeoUtils.randomPointsInPolygon()` function must be extended to accept an
optional seed parameter. When seeded (validation mode), it produces
deterministic point positions. When unseeded (training/test mode), it uses
`Math.random()` as before.

### 16.6 Coral Sea WMTS Layers

New WMTS layer entries must be added to the map configuration when the Coral
Sea imagery service is established. This is a minor extension to the existing
layer list in map.ts.
