# Implementation Plan: Validation Enhancements

Phased implementation of features specified in 15-design-val-enhance.md.
Each phase groups related changes that can be tested together. Phases are
ordered by dependency (earlier phases do not depend on later ones).

## Phase 1: Visual and UI Fixes (No State Changes)

Quick fixes that require no data model changes. Low risk.

### 1A. Bounding box fill transparent (Design §6)

**File:** `src/map.ts`
- In the `_bboxLayer` style definition, set fill to `'rgba(0, 0, 0, 0)'` or
  remove fill entirely (stroke only).

### 1B. Marker dot size reduction (Design §9)

**File:** `src/bpp-shared.ts`
- Reduce marker circle radius from 7 to 5 px.
- Reduce any other radius references for draggable markers proportionally.

### 1C. Hide Labels/Notes in validation (Design §8)

**File:** `src/app.ts`
- In the left panel rendering logic, conditionally hide `#toggle-labels` and
  `#toggle-notes` checkboxes when `mode === 'validate'`.

### 1D. Action button label: Start vs Resume (Design §5)

**File:** `src/validation.ts`
- In `buildBatchTable()`, check if any feature in the batch has
  `answered === true`. If none, label the button "Start" instead of "Resume".

### 1E. Band isolation in per-channel mode (Design §10)

**File:** `src/enhancement.ts`
- Remove the logic that disables the singleBand radio buttons when mode is
  `per-channel`. The radios should remain enabled in all modes.

---

## Phase 2: Hide Overlays Toggle (Design §7)

### 2A. Toggle button

**File:** `src/app.ts`
- Add a "Hide Overlays" button in the left panel above the overlay checkboxes.
- On click: record current visibility of all vector layers, set all to
  invisible. Toggle button text to "Show Overlays".
- On second click: restore each layer to its recorded visibility state.
  Toggle text back.

**File:** `src/map.ts`
- Expose methods: `getAllLayerVisibility(): Record<string, boolean>` and
  `setAllLayerVisibility(state: Record<string, boolean>)`.
- Add `hideAllOverlays()` and `restoreOverlays(saved)` convenience methods
  that also hide/show the BPP interaction layers (leash circles, snap lines,
  draggable markers, indicator points).

**File:** `src/css/style.css`
- Style the toggle button distinctly (e.g. outline style when inactive,
  filled when active).

---

## Phase 3: Notes Field (Design §1)

### 3A. Data model

**File:** `src/validation-state.ts`
- Add `note: string | null` to `ValFeatureRecord` interface.
- Initialise to `null` in feature record creation.

### 3B. UI control

**File:** `src/validation.ts` (or wherever the right panel is rendered)
- Add a text input below DepthCat radio buttons.
- Bind value to the feature record `note` field.
- Save on change (same trigger as other fields).

### 3C. Dot navigation colour

**File:** `src/app.ts`
- In the dot generation loop for validation mode, add class `.dot-noted`
  when the feature has a non-empty note.

**File:** `src/css/style.css`
- `.dot-noted` background colour: orange (`#f59e0b` or similar).
- Precedence: `.dot-noted` overrides `.dot.filled` but not `.dot.current`.

### 3D. Landing page column

**File:** `src/validation.ts`
- In `buildBatchTable()`, add a "Notes" column.
- Count features where `note` is non-empty. Display count or blank if zero.

### 3E. Export/Import

**File:** `src/validation-state.ts`
- In `exportGeoJSON()`: add `note` property to feature-assessment records.
- In `importGeoJSON()`: read `note` from feature properties and populate
  the feature record.

---

## Phase 4: Interaction Time Tracking (Design §4)

### 4A. Timer logic

**File:** `src/validation.ts` (new section or small helper)
- On entering a validation question screen: read stored `timeSeconds` for the
  feature, start an interval (1 s tick) that increments a counter.
- Register document-level mouse/key/touch listeners that reset a 3-minute
  inactivity countdown. When countdown expires, pause the interval.
- On navigating away (Next/Prev/dot/back): stop the interval, write
  accumulated seconds to the feature record, persist to localStorage.

### 4B. Data model

**File:** `src/validation-state.ts`
- Add `timeSeconds: number` to `ValFeatureRecord` (default 0).

### 4C. Landing page column

**File:** `src/validation.ts`
- In `buildBatchTable()`, add a "Time" column.
- Sum `timeSeconds` for all features in the batch. Format as minutes
  (e.g. "12 min"). Blank if zero.

### 4D. Export/Import

**File:** `src/validation-state.ts`
- Export: add `timeSeconds` to feature-assessment properties.
- Import: read `timeSeconds` from properties (default 0 if absent).

---

## Phase 5: Image Style Persistence (Design §11)

### 5A. localStorage extension

**File:** `src/validation-state.ts`
- Extend `ValFeatureRecord` with:
  - `activePreset: string | null`
  - `perStyleVars: Record<string, Record<string, number>> | null`
- On navigating away from a feature, save the current enhancement state
  (active preset + per-style vars from MapViewer).

### 5B. State restoration

**File:** `src/validation.ts`
- On entering a validation question: if the feature has stored
  `perStyleVars`, apply them via `mapViewer.applyPreset()` and
  `mapViewer.setStyleVars()`.

### 5C. GeoJSON export

**File:** `src/validation-state.ts`
- For each feature-assessment: compare each preset's vars against
  `MapViewer.PRESETS[key].vars` defaults. If different, serialise as JSON
  string property `{key}_style` (replacing hyphens with underscores in key).
- Add flat property `activePreset`.

### 5D. GeoJSON import

**File:** `src/validation-state.ts`
- On import: scan properties for keys matching `*_style` pattern. Parse
  JSON, map back to preset key (underscores to hyphens). Populate
  `perStyleVars`. Ignore unrecognised keys.
- Read `activePreset` property.

---

## Phase 6: Feature Assessment Geometry and IDs (Design §12)

### 6A. Centroid geometry

**File:** `src/validation-state.ts`
- In `exportGeoJSON()`: for feature-assessment records, compute centroid of
  the primary polygon from `answer-features.json` (looked up by RA_ID).
  Use this as the Point geometry instead of [0, 0].
- Requires access to the loaded answer features. Pass the feature data
  reference to the export function, or look it up via a shared data accessor.

### 6B. RA_ID property

**File:** `src/validation-state.ts`
- Add `RA_ID` to the feature-assessment export properties. Source from the
  batch question record (already available in `validation-batches.json`).
- On import: read `RA_ID` and use it for state restoration (batch/feature
  lookup).

---

## Phase 7: Layer Extent Bounds (Design §2)

### 7A. Python utility script

**File:** `scripts/05-fetch-layer-extents.py` (new)
- Fetch GetCapabilities XML from `https://maps.eatlas.org.au/maps/gwc/service/wmts?request=GetCapabilities`.
- Parse `<ows:WGS84BoundingBox>` for each layer matching the configured
  layer names in `config.py`.
- Write `docs/data/layer-extents.json` with structure per Design §2.4.

### 7B. Application integration

**File:** `src/map.ts`
- At startup, fetch `data/layer-extents.json`.
- Replace the hard-coded `IMAGERY_EXTENT` with per-layer extents.
- Apply the extent to the WMTS source `tileGrid` options or to the
  `tileLoadFunction` bounds check (whichever is simpler — the existing
  `tileLoadFunction` already performs bounds checking against
  `IMAGERY_EXTENT`, so updating that constant per layer is sufficient).
- When switching layers, update the extent used by the tile load function.

---

## Phase 8: BPP Spawn Point Variance and Leash (Design §3)

### 8A. Offset range

**File:** `scripts/config.py`
- Change `SMALL_OFFSET_RANGE_M` from `(100, 200)` to `(30, 200)`.
- Change `LARGE_OFFSET_RANGE_M` from `(200, 400)` to `(60, 400)`.

### 8B. Leash radius multiplier

**File:** `scripts/02-select-training-candidates.py` (and
`scripts/03-oneoff-allocate-reefids-to-batches.py` if it has its own copy)
- Multiply the final `LeashRad_m` by 1.30.

### 8C. Regenerate data

After modifying the Python scripts, re-run the pipeline:
```
python scripts/02-select-training-candidates.py
python scripts/03-oneoff-allocate-reefids-to-batches.py
python scripts/04-build-site.py
```

This regenerates `docs/data/boundary-placement-points.json` with updated
spawn positions and leash radii. Existing validation progress in localStorage
will be invalidated for features whose spawn points have moved.

---

## Phase Order Rationale

1-4 are independent and can be implemented in any order. Phase 5 depends on
Phase 4 only in that both extend the same data model (minor merge). Phase 6
is independent. Phase 7 adds a new script and a runtime data file. Phase 8
modifies the Python pipeline and requires data regeneration (do last to
avoid re-running during development of other phases).

---

## Testing Notes

- Phase 1: Visual inspection. No state migration needed.
- Phase 3: Test export → import round-trip preserves notes.
- Phase 4: Verify timer accumulates during active use, pauses after 3 min
  idle, resumes on interaction, stops on navigation.
- Phase 5: Export a feature with modified styles, import into fresh session,
  verify styles restore. Verify QGIS can open the GeoJSON without errors.
- Phase 6: Verify centroid is correct by loading export in QGIS and
  comparing to reef locations.
- Phase 7: Run the utility script, verify JSON output matches GetCapabilities
  bounding boxes. Pan outside coverage and confirm no console errors.
- Phase 8: Inspect regenerated spawn points. Verify some points are closer
  to the boundary than before. Verify leash circles are visibly larger.
