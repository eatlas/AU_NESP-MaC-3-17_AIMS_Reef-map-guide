# Design: Validation Enhancements

This document specifies enhancements to the validation data collection feature.
These additions extend the design in 12-design-validation.md. After
implementation the content will be merged into the parent documents.

## 1. Notes Field

### 1.1 Purpose

A free-text note field allows the validator to flag features for secondary
review. This supports a workflow where uncertain features are marked during
a first pass and revisited later.

### 1.2 UI Placement

The note field is a text input placed in the right panel below the
classification controls (after DepthCat). It is present only in validation
mode.

### 1.3 Navigation Indication

Features with a non-empty note are indicated in the progress dots with an
orange fill colour (distinct from the standard filled-dot colour for answered
features). This allows the validator to visually scan for flagged features
without scrolling the batch.

### 1.4 Landing Page Column

The validation batch table includes an additional column "Notes" showing the
count of features with non-empty notes (e.g. "3"). The column is blank when
the count is zero.

### 1.5 Persistence and Export

The note is stored in localStorage as a string property on the feature record
(same level as RB_Type_L3, FeatConf, etc.). On GeoJSON export, the note
appears as a flat property `note` (string or null) on the feature-assessment
record. On import, notes are restored like any other attribute.

## 2. Layer Extent Bounds

### 2.1 Problem

Requesting WMTS tiles outside a layer's spatial coverage triggers CORS errors
in the browser console (the server returns no CORS headers for out-of-bounds
requests). This is confusing when a validator pans beyond the imagery extent.

### 2.2 Solution

Each WMTS layer is assigned a spatial extent. OpenLayers suppresses tile
requests outside the extent, eliminating the CORS errors. No user-facing
message is required; the tiles simply do not load (blank area is sufficient
indication).

### 2.3 Extent Source

A Python utility script (`scripts/05-fetch-layer-extents.py`) fetches the
GetCapabilities document from the WMTS server, parses the bounding box for
each configured layer, and writes the results to
`docs/data/layer-extents.json`. This file is committed to the repository and
loaded by the application at startup.

The script is re-run manually when layers are added or changed. It is not
part of the automated build pipeline.

### 2.4 JSON Structure

```json
{
  "s2-alltide": [108.0, -28.5, 156.3, -9.2],
  "s2-lowtide": [108.0, -28.5, 156.3, -9.2],
  "s2-infrared": [108.0, -28.5, 156.3, -9.2]
}
```

Each value is a WGS84 bounding box [west, south, east, north]. The
application applies this extent to the WMTS source, replacing the current
hard-coded `IMAGERY_EXTENT` constant.

## 3. BPP Spawn Point Offset Variance

### 3.1 Problem

The current offset algorithm draws from a uniform range (100-200 m for small
features, 200-400 m for large features). This places spawn points at a
roughly consistent distance from the boundary, reducing the challenge
variation.

### 3.2 Solution

Expand the offset range to include positions closer to the boundary. For
small features the range becomes [30, 200] m. For large features the range
becomes [60, 400] m. The lower bound reduction allows some spawn points to
fall near or on the mapped boundary.

### 3.3 Leash Radius Increase

The leash radius is increased by 30% to accommodate the wider GBR reef
boundaries:

```
LeashRad_m = 1.30 × max(0.40 × spacing, 1.05 × max_offset)
```

## 4. Interaction Time Tracking

### 4.1 Mechanism

Each validation feature records cumulative active interaction time in seconds.
A per-question timer starts when the feature is displayed and accumulates
while the user interacts. After 3 minutes of no interaction (no mouse, key,
or touch events on the document), the timer pauses. Any subsequent interaction
resumes it. Navigating away from the feature (Next/Prev/dot click) stops the
timer for that feature.

Returning to a previously visited feature resumes accumulation from its stored
value.

### 4.2 Timeout Duration

The inactivity timeout is 3 minutes. This is deliberately long to avoid
false pauses when the validator consults external imagery (e.g. Google Earth)
in another window.

### 4.3 Storage

The accumulated time is stored per feature as an integer `timeSeconds` in
localStorage (same level as other feature attributes). On export, it appears
as a flat property `timeSeconds` on the feature-assessment record.

### 4.4 Landing Page

The batch table includes an additional column "Time" showing the sum of
`timeSeconds` across all features in the batch, formatted as minutes
(e.g. "42 min").

## 5. Action Button Label

The validation batch table Action column displays "Start" for batches with
zero progress and "Resume" for batches with partial progress. Complete
batches show "Resume" (unlocked) or "View" (locked) as before.

## 6. Bounding Box Fill

The reference area bounding box rectangle has a fully transparent fill
(stroke only). This eliminates visual interference over the assessment area.

## 7. Hide Overlays Toggle

### 7.1 Control

A toggle button labelled "Hide Overlays" is placed in the left panel above
the individual overlay checkboxes. When active, all vector overlays are hidden
(bounding box, reef outlines, labels, annotation points, indicator points,
leash circles, BPP markers). Only the satellite imagery raster remains visible.

### 7.2 Behaviour

The toggle remembers the prior visibility state of each layer. Deactivating
the toggle restores all layers to their previous state. The toggle state is
not persisted across navigation (resets to off on each question load).

## 8. Overlay Controls in Validation

The "Labels" and "Notes" checkboxes in the Overlays section of the left panel
are hidden during validation mode. These controls are not relevant because
validation assesses a single feature without contextual labels or annotation.

## 9. Marker Dot Size Reduction

All fixed indicator point markers and draggable BPP markers are reduced in
radius by 30% (from 7 px to 5 px). Leash circle stroke width is unchanged.

## 10. Band Isolation in Per-Channel Mode

The single-band radio buttons (Off / R / G / B) are enabled in per-channel
enhancement mode. This allows the user to view one channel at a time in
greyscale while adjusting that channel's black and white points, then return
to the full colour composite. The radio buttons were previously disabled in
per-channel mode.

## 11. Image Style Settings in Export

### 11.1 Storage Format

Each image style preset stores its enhancement parameters as a JSON string
property on the feature-assessment record. The property name is the preset
key with suffix `_style` (e.g. `s2_alltide_style`, `s2_lowtide_local_style`).
Only presets that have been modified from their defaults are included.

### 11.2 JSON Content

The JSON string encodes the StyleVars object for that preset:

```json
"{\"blackR\":10,\"blackG\":40,\"blackB\":50,\"whiteR\":150,\"whiteG\":150,\"whiteB\":150,\"gamma\":1.3,\"singleBand\":0}"
```

### 11.3 Active Preset

An additional flat property `activePreset` (string) records which image style
was last active when the feature was assessed.

### 11.4 Import Behaviour

On import, recognised preset keys have their style variables restored.
Unrecognised keys (from future or removed layers) are silently ignored. If no
style properties are present, defaults apply.

### 11.5 localStorage Alignment

The per-feature localStorage record already stores `mapState`. This is
extended to include the full `perStyleVars` dictionary (matching the existing
`EnhancementStateRecord` structure). The GeoJSON export flattens this into the
per-preset JSON string properties described above.

## 12. Feature Assessment Geometry and IDs

### 12.1 Geometry

The feature-assessment GeoJSON record uses a Point geometry at the centroid of
the primary feature polygon (computed client-side from the polygon in
answer-features.json). This replaces the previous placeholder at [0, 0].

### 12.2 IDs

The feature-assessment record includes both:

- `ReefID`: The persistent identifier from the reef features dataset.
- `RA_ID`: The reference area identifier used by the application to look up
  polygons, spawn points, and batch membership.
