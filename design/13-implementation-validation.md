# Implementation Plan: Validation Data Collection

Implementation plan for the validation feature described in
`12-design-validation.md`. Divided into stages that each represent one
implementation session.

## Prerequisites

The pool allocation and pipeline refactor (document 14,
`14-design-pool-allocation.md`) must be completed before Stage 1 begins.
That refactor delivers:

- Hash-based pool partitioning (test/tutorial/validation) via ReefID.
- Spatial stratification with fixed regional weights.
- Progressive bounding box exclusion.
- Pre-allocated batches for all three modes.
- Removal of edge accuracy line loading from `data.ts`.
- Replacement of the configure screen with fixed batch listings.
- Updated `04-build-site.py` that exports validation data as part of the
  unified output files (`validation-batches.json` with the same structure
  as test/tutorial batches; validation polygons and spawn points included
  in `answer-features.json` and `boundary-placement-points.json` keyed by
  RA_ID with Pool=validation on their reference areas).
- Updated application router and landing page for batch-based navigation
  using URL scheme `#/q/{mode}/{batch}/{index}`.

After the refactor is complete, the application displays numbered tutorial
and test batches. The validation feature adds the third mode.

---

## Stage 1 — Shared Modules and Infrastructure

### 1.1 Generate version.js

At the end of `04-build-site.py`, read the `version` field from
`package.json` and write `docs/js/version.js`:
```js
const APP_VERSION = "1.0.0";
```

Add a `<script src="js/version.js"></script>` tag to `src/index.html` before
other scripts. Add a fallback in the export code:
```typescript
const appVersion = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : 'dev';
```

### 1.2 Extract shared BPP interaction module (src/bpp-shared.ts)

Extract from `question-bpp.ts` into a new `src/bpp-shared.ts`:

```typescript
const BPPInteraction = (() => {
    interface BPPConfig {
        map: any;
        spawnPoints: any[];           // [{geometry:{coordinates}, properties:{LeashRad_m}}]
        savedPoints: [number,number][] | null;
        readonly: boolean;
        onChanged: () => void;
    }
    interface BPPState {
        pointFeatures: ol.Feature[];
        pointLayer: ol.layer.Vector;
        leashLayer: ol.layer.Vector;
        translate: any | null;
        cleanup(): void;
        getPoints(): [number,number][];
    }
    function create(config: BPPConfig): BPPState { ... }
    return { create };
})();
```

Move the following logic into this module:
- Point feature creation from spawn coords or saved positions.
- Point layer styling (red circles, white stroke).
- Leash layer (dashed red circles, hidden by default).
- Translate interaction with leash clamping (skipped when `readonly: true`).
- `translateend` callback → `config.onChanged()`.
- `cleanup()` to remove layers and interaction.
- `getPoints()` to read current positions.

When `config.readonly` is true:
- No Translate interaction is added.
- Points are displayed as static markers (non-draggable).
- `onChanged` is never called.

`question-bpp.ts` then calls `BPPInteraction.create(...)` instead of managing
layers directly. The hint-point layer and snap-line layer remain in
`question-bpp.ts` (not shared with validation).

### 1.3 Seeded PRNG for indicator points (src/geo-utils.ts)

Extend `GeoUtils.randomPointsInPolygon()` to accept an optional seed
via an options object (the existing third parameter is `maxAttempts`):

```typescript
interface RandomPointsOptions {
    maxAttempts?: number;  // default 1000
    seed?: string;         // if provided, use seeded PRNG
}

function randomPointsInPolygon(
    geometry: any,
    count: number,
    options?: RandomPointsOptions
): [number, number][] {
    const maxAttempts = options?.maxAttempts ?? 1000;
    const rng = options?.seed ? seededRandom(options.seed) : Math.random;
    // ... existing logic using rng instead of Math.random ...
}
```

The existing call sites pass only `(geometry, count)` and continue to work
unchanged. Validation passes `{ seed: ReefID }` for deterministic results.

Implement `seededRandom(seed: string)` as a simple hash-based PRNG (e.g.
xorshift32 seeded from a numeric hash of the string). This ensures
deterministic indicator point positions for a given ReefID in validation mode.

### 1.4 Script tag order

Add to `src/index.html` (before `question-bpp.js`):
```html
<script src="js/version.js"></script>
<script src="js/bpp-shared.js"></script>
```

Full script load order after all validation files are added:
```
version.js → geo-utils.js → state.js → data.js → map.js → enhancement.js →
scoring.js → question-types.js → bpp-shared.js → question-sar.js →
question-l2.js → question-l3.js → question-bpp.js → question-eae.js →
questions.js → validation-state.js → validation-metrics.js →
validation.js → app.js
```

### 1.5 Validation L3→L2 mapping constant

The validation metrics module uses the shared `L3_TO_L2` lookup table
defined in `scoring.ts` (see document 14, Section 12.2). This single table
covers the full 29-type L3 vocabulary and is used by both training/test
scoring and validation metrics.

The full L3 options list for the validation dropdown is defined in
`validation-metrics.ts` (or a shared constants location):

```typescript
const VALIDATION_L3_OPTIONS: string[] = [
    'Coral Reef', 'Coral Reef Bank', 'Coral Reef Flat',
    'High Intertidal Coral Reef', 'High Intertidal Sediment Reef',
    'Stromatolite Reef', 'Rocky Reef', 'Sandy Limestone Pavement',
    'Limestone Reef', 'Low Relief Rocky Reef', 'Paleo Coast Rocky Reef',
    'Intertidal Sediment', 'Sand Bank', 'Non-reef Bank',
    'Oceanic Lagoon Patch Coral Reef', 'Oceanic Lagoon Coral Reef',
    'Oceanic Rim Coral Reef', 'Oceanic Flow Coral Reef',
    'Oceanic Platform Coral Reef', 'Vegetated Cay', 'Unvegetated Cay',
    'Island', 'Mainland', 'Seagrass on Coral Reef',
    'Seagrass on Sediment', 'Oceanic vegetated sediments',
    'Oceanic Platform', 'Man Made', 'Unknown'
];
```

This is separate from the simplified training `RB_TYPE_L3_OPTIONS` (14
entries). The training L3 dropdown covers the types most commonly
encountered; the validation dropdown covers the full vocabulary.

---

## Stage 2 — Validation Landing Page and State

### 2.1 Router extension (app.ts)

The `validate` mode is handled within the existing `#/q/{mode}/{batch}/{index}`
URL scheme. In `handleRoute()`, when `mode === 'validate'`:

```typescript
case 'q': {
    const mode = route.params[0];
    const batch = parseInt(route.params[1], 10);
    const index = parseInt(route.params[2], 10) || 0;
    if (mode === 'validate') {
        if (isNaN(batch)) {
            renderValidationLanding();
        } else {
            renderValidationAssessment(batch, index);
        }
    } else {
        renderQuestion(mode, batch, index);
    }
    break;
}
```

The validation landing page is at `#/q/validate` (no batch parameter).
Assessment screens are at `#/q/validate/{batch}/{index}`.

### 2.2 Landing page button (index.html)

Add a "Validate" button to the landing page `.landing-buttons` section
alongside Tutorial and Test:
```html
<a href="#/q/validate" class="landing-btn">Validate<span class="btn-desc">Collect validation data</span></a>
```

### 2.3 Validation state module (src/validation-state.ts)

New module managing `localStorage` key `reef-map-guide-validation`:

```typescript
const ValidationState = (() => {
    interface ValTab {
        name: string;
        expertise: 'Expert' | 'Novice' | '';
        locked: boolean;
        closeable: boolean;
        batches: Record<number, ValFeatureRecord[]>;
    }
    interface ValFeatureRecord {
        ReefID: string;
        answered: boolean;
        boundaryPoints: [number,number][];
        RB_Type_L3: string | null;
        FeatConf: string | null;
        TypeConf: string | null;
        Attachment: string | null;
        DepthCat: string | null;
        mapState: any;
    }
    interface ValStore {
        activeTab: number;
        tabs: ValTab[];
    }

    function load(): ValStore { ... }
    function save(store: ValStore): void { ... }
    function ensureFirstTab(store: ValStore): void { ... }
    function getActiveTab(store: ValStore): ValTab { ... }
    function getFeatureRecord(tab: ValTab, batch: number, index: number): ValFeatureRecord { ... }
    function setFeatureRecord(tab: ValTab, batch: number, index: number, rec: ValFeatureRecord): void { ... }
    function exportGeoJSON(tab: ValTab, pool: any, features: any): any { ... }
    function importGeoJSON(geojson: any, store: ValStore): void { ... }
    return { load, save, ensureFirstTab, getActiveTab, ... };
})();
```

### 2.4 Validation batch loader (extension to data.ts)

Add to `TrainingData`:
```typescript
function loadBatches(mode: 'tutorial' | 'test' | 'validate'): Promise<any[]> { ... }
```

This fetches `{mode}-batches.json` (e.g. `validation-batches.json`). The
function uses the same pattern as `loadPool()` but returns the batch array
structure defined in document 14, Section 9.7. All three batch files share
the same format, enabling a single loading function.

Validation polygon geometries and spawn points are already included in the
unified `answer-features.json` and `boundary-placement-points.json` files
(filtered by the `Pool` property on their parent reference areas in
`reference-areas.json`). The existing `TrainingData.load()` call fetches
these files. For validation, the relevant reference areas are those with
`Pool === 'validation'`.

On entry to validation mode, `loadBatches('validate')` is called. The full
`answer-features.json` (which includes validation polygons) is loaded by
the standard `TrainingData.load()`. At approximately 3-4 MB for validation
polygons (exported at full resolution), this is acceptable for eager loading.
If file sizes prove problematic, lazy loading per mode is supported (see
document 14, Section 13.5).

### 2.5 Validation landing page render (src/validation.ts)

New function `renderValidationLanding()` that:
1. Replaces `#app` innerHTML with validation page HTML.
2. Renders introduction text, tab strip, metadata fields, batch table.
3. Wires tab click/close, lock toggle, name/expertise inputs, Download/Load
   buttons, and Resume/View action buttons.
4. On missing `validation-batches.json`: show warning banner, hide table.

The batch table is a `<table>` with one row per batch (1-40). Metric columns
are blank until a batch is complete. Completed rows get class `batch-complete`.

### 2.6 Download and Load handlers

- **Download**: Build GeoJSON via `ValidationState.exportGeoJSON()`, create a
  Blob, trigger `<a download>` click. Filename:
  `validation-{name}-{YYYY-MM-DD}.geojson`.
- **Load**: Hidden `<input type="file">` triggered by button. Parse JSON,
  validate structure, call `ValidationState.importGeoJSON()`, re-render tabs.

---

## Stage 3 — Assessment Screen

### 3.1 Assessment renderer (src/validation.ts)

New function `renderValidationAssessment(batchNumber, featureIndex)`:

1. Load validation data (pool, features, spawn points) if not cached.
2. Look up feature record from `ValidationState`.
3. Determine lock state from the active tab.
4. Render screen layout reusing the existing `.question-screen` HTML structure:
   - Top bar: home button, "Validation" label, batch number, "Feature N/25",
     progress dots.
   - Left panel: image style switcher, enhancement controls, "Extra points"
     button.
   - Centre: map with BPP interaction (via `BPPInteraction.create()`).
   - Right panel: classification form (see 3.3).
   - Bottom bar: Prev/Next buttons.
5. Initialise `MapViewer`, call `fitBounds()` with feature bbox.
6. Generate indicator points client-side using
   `GeoUtils.randomPointsInPolygon(geometry, 6, { seed: ReefID })`.
   Display first 3; hide remaining 3 until "Extra points" button is clicked.
7. Create BPP interaction with spawn points for this feature's RA_ID
   (looked up from `validation-batches.json` → `RA_ID` → spawn points in
   `boundary-placement-points.json`).
   Pass `readonly: tab.locked` to `BPPInteraction.create()`.
8. Wire navigation (Next/Prev update URL hash).

### 3.2 Overlay differences from training

- Reef outline overlay toggle is hidden (CSS `display:none` on the toggle).
- Feature outlines are never displayed.
- No answer reveal, no scoring feedback.

### 3.3 Right panel classification form

Static HTML form with:
1. Brief instruction text.
2. `<select>` for RB_Type_L3 (full vocabulary from `VALIDATION_L3_OPTIONS`).
3. Radio button groups for FeatConf, TypeConf, Attachment, DepthCat.

All fields fire a shared `onFieldChanged()` that saves to ValidationState.
Restore field values from the feature record on render.

When the tab is locked (read-only view mode): add `disabled` attribute to all
form controls and BPP interaction is in readonly mode.

### 3.4 Progress dots and navigation

25 dots per batch. Dot states:
- Filled (answered): feature record has `answered: true`.
- Ring (current): matches current featureIndex.
- Hollow (unassessed): not answered.

Clicking a dot navigates to `#/q/validate/{batch}/{index}`.

Next/Prev buttons wrap at boundaries (Next on feature 24 returns to landing).

### 3.5 State persistence

Save on: Next/Prev click, dot click, home button click, `beforeunload`.
Save writes: boundary point positions, classification field values, mapState
(center, zoom, active preset).

### 3.6 Bounding box display

The padded bounding box for each validation feature is available from the
`reference-areas.json` file (the `bbox` field on the reference area matching
the question's RA_ID). The map fits to this bbox on initial load for each
feature.

---

## Stage 4 — Metrics and Polish

### 4.1 Summary metrics computation

New module `src/validation-metrics.ts`:

```typescript
const ValidationMetrics = (() => {
    function computeBatchMetrics(tab, batchNumber, valFeatures): BatchMetrics { ... }
    return { computeBatchMetrics };
})();
```

Uses `GeoUtils.nearestPointOnPolygonBoundary()` (already exists) for boundary
error. Uses the shared `L3_TO_L2` mapping table and ordinal scales from
the design doc Section 9.

### 4.2 Batch table metric display

On the landing page, for each completed batch, compute and display:
- Boundary p50 (metres)
- L2 match (%)
- Confidence (mean ordinal diff)
- Attachment match (%)
- DepthCat (mean ordinal diff)

### 4.3 CSS additions

Add to `src/css/style.css`:
- `.validation-landing` — tab strip, metadata fields, batch table.
- `.batch-complete` — green background for completed rows.
- `.val-tab`, `.val-tab.active`, `.val-tab .close-btn` — tab styling.
- `.val-lock-icon` — lock/unlock toggle.
- `.indicator-point` — styling for indicator dots on map (distinct from BPP).

### 4.4 Indicator point layer styling

Primary indicators (1-3): solid black circles, radius 4px.
Extra indicators (4-6): solid dark grey circles, radius 4px, initially hidden.
"Extra points" button toggles visibility of the extra layer.

### 4.5 Testing checklist

- Navigate to `#/q/validate`, verify landing page renders.
- Enter name and expertise, verify batch table appears.
- Click Resume on batch 1, verify assessment screen loads.
- Drag boundary points, verify leash works.
- Lock a tab, verify points are non-draggable and fields disabled.
- Set all classification fields, verify Next enables.
- Complete 25 features, verify batch marked complete on landing.
- Download GeoJSON, verify structure matches design Section 10.
- Load a GeoJSON file, verify new tab appears.
- Verify indicator points are identical across browser sessions for the
  same feature (seeded PRNG determinism).

---

## Key Implementation Decisions

1. **No new HTML file.** Validation screens are rendered into the same
   `#app` div via the router, matching the existing SPA pattern.

2. **Separate localStorage key.** Validation data uses
   `reef-map-guide-validation`, completely independent of training sessions
   (`reef-map-guide-sessions`). No interference between modes.

3. **BPP refactor scope.** Only the drag-points-with-leash interaction is
   extracted. Hint points (random interior dots) and snap lines (answer
   reveal) stay in `question-bpp.ts`. The shared module has a minimal API.

4. **Validation features in unified data files.** Validation polygon
   geometries (primary feature only, no intersecting features) are
   included in the same `answer-features.json` and
   `boundary-placement-points.json` files as training/test data, keyed by
   RA_ID. The `reference-areas.json` file includes a `Pool` property to
   distinguish validation reference areas. The data files are fetched
   once by `TrainingData.load()` and cached, enabling client-side metric
   computation without separate data files.

5. **No server.** All data is static JSON. Export is client-side Blob
   download. Import is client-side FileReader.

6. **Read-only mode implemented.** Locked tabs pass `readonly: true` to
   `BPPInteraction` (skips Translate interaction) and disable all form
   controls.

7. **Script load order.** New files compile to `docs/js/` and are added to
   `index.html` in dependency order:
   `version.js` → `geo-utils.js` → ... → `question-types.js` →
   `bpp-shared.js` → `question-bpp.js` → ... → `validation-state.js` →
   `validation-metrics.js` → `validation.js` → `app.js`.

8. **Indicator points generated client-side.** The same
   `GeoUtils.randomPointsInPolygon()` function is used for training hint
   points and validation indicator points. Validation passes
   `{ seed: ReefID }` in the options for deterministic results. No
   pre-computation in the pipeline.

9. **Shared L3→L2 mapping.** Both training/test scoring and validation
   metrics use a single shared `L3_TO_L2` lookup table in `scoring.ts`
   covering the full 29-type vocabulary. The old keyword-based heuristic
   is replaced as part of the document 14 refactor (Section 12.2).

10. **Consistent batch format.** Validation batches use the same JSON
    structure as test and tutorial batches (`validation-batches.json`).
    The `questionType` is `"VAL"` for all validation entries. This
    enables shared batch-loading code in `data.ts`.

11. **Consistent URL scheme.** Validation uses `#/q/validate/{batch}/{index}`
    matching the pattern `#/q/{mode}/{batch}/{index}` used by test and
    tutorial modes.

12. **Prerequisite: document 14 refactor.** All pipeline and pool allocation
    work is completed as part of the pool allocation refactor before
    validation UI development begins. This document covers only the
    validation-specific TypeScript and CSS work.
