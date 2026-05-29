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
scoring.js → question-types.js → bpp-shared.js → validation-state.js →
question-sar.js → question-l2.js → question-l3.js → question-bpp.js →
question-eae.js → question-val.js → questions.js →
validation-metrics.js → validation.js → app.js
```

Note: `validation-state.js` must load before `question-val.js` because
the VAL handler reads and writes ValidationState. `validation.js`
(landing page renderer) must load before `app.js` which calls it from
the router.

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

### 2.1 Router and dispatch (app.ts)

Validation uses the same URL patterns as test and tutorial but the pool
page is handled by a dedicated renderer:

- **Pool/landing page:** `#/pool/validate` — dispatched to
  `renderValidationLanding()` (defined in `src/validation.ts`, see
  Section 2.5) instead of the shared `renderPool()`. The validation
  landing page has tabs, metadata fields, a batch table with metric
  columns, and download/load controls that have no equivalent in the
  tutorial/test pool pages. The router dispatches like this:

  ```typescript
  case 'pool': {
      const mode = route.params[0] || 'tutorial';
      if (mode === 'validate') {
          renderValidationLanding();
      } else {
          renderPool(mode);
      }
      break;
  }
  ```

- **Assessment screen:** `#/q/validate/{batch}/{index}` — handled by the
  existing `renderQuestion()` → `renderQuestionInternal()` flow.
- **Batch results:** `#/results/validate/{batch}` — navigated to
  automatically when the user clicks "Finish Batch" on the last
  question. Displays summary metrics for the completed batch, then
  a button returns to the validation landing page. See Section 3.7.

The `VAL` question type is registered via `QuestionRegistry.register()`
in a new `src/question-val.ts` file, implementing the standard
`QuestionHandler` interface. This means:

- The existing `buildQuestionLayout()`, map initialisation, enhancement
  controls wiring, overlay toggle wiring, and navigation button wiring
  in `app.ts` are all reused without duplication.
- The VAL handler's `renderControls()` returns the classification form
  HTML (right panel).
- The VAL handler's `wireInteractions()` sets up boundary point markers
  (via `BPPInteraction.create()`) and indicator points.
- The VAL handler's `getOverlayDefaults()` returns `{ reefs: false,
  labels: false, annotations: false }` to enforce blinding.

The `QUESTION_TYPE_NAMES` map in `question-types.ts` is extended:
```typescript
'VAL': 'Validation Assessment',
```

The `QuestionContext.mode` comment in `question-types.ts` is updated
from `'tutorial' or 'test'` to `'tutorial', 'test' or 'validate'`.

The existing `renderQuestionInternal()` already calls
`TrainingData.loadBatches(mode)` which maps `'validate'` to the
`validation-batches.json` file. No special-case loading is needed.

### 2.2 Landing page button (app.ts)

Add a "Validate" button in `renderLanding()` alongside the existing
Tutorial and Test buttons. The button navigates to `#/pool/validate`:

```typescript
html += '<button class="landing-btn" data-pool="validate">Validate</button>';
```

The router dispatches `#/pool/validate` to `renderValidationLanding()`
(see Section 2.1).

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

### 2.4 Validation batch loader (already implemented in data.ts)

`TrainingData.loadBatches()` already supports the `'validate'` mode,
mapping it to `validation-batches.json`. No changes needed.

Validation polygon geometries (primary feature only) and spawn points are
included in the unified `answer-features.json` and
`boundary-placement-points.json` files. The `reference-areas.json` file
includes `Pool`, `RegionName`, `RegionID` and `IsNoReef` properties on
each reference area. The existing `TrainingData.load()` call fetches
these files and caches them.

The unified `answer-features.json` is approximately 16 MB total (test
2.6 MB, tutorial 9.9 MB, validation 2.9 MB). This is acceptable for
eager loading as a single file. If future growth requires splitting,
the build script can export per-mode files with minimal application
changes (the `load()` function would conditionally fetch by mode).

### 2.5 Validation landing page render (src/validation.ts)

New file `src/validation.ts` containing `renderValidationLanding()`.
This is the sole renderer for the `#/pool/validate` route. It does
not share code with `renderPool()` because the validation landing page
has a fundamentally different layout (tabs, metadata fields, batch
table with metric columns, download/load buttons) that has no
equivalent in the tutorial/test pool pages.

The function:
1. Replaces `#app` innerHTML with validation page HTML.
2. Renders introduction text (same content as `POOL_INTRO.validation`),
   tab strip, metadata fields, batch table.
3. Wires tab click/close, lock toggle, name/expertise inputs,
   Download/Load buttons, and Resume/View action buttons.
4. Reads batch progress from `ValidationState` (not `AppState`).
5. On missing `validation-batches.json`: show warning banner, hide table.

The batch table is a `<table>` with one row per batch (1-40). Metric columns
are blank until a batch is complete. Completed rows get class `batch-complete`.

### 2.6 Download and Load handlers

- **Download**: Build GeoJSON via `ValidationState.exportGeoJSON()`, create a
  Blob, trigger `<a download>` click. Filename:
  `validation-{name}-{YYYY-MM-DD}.geojson`.
- **Load**: Hidden `<input type="file">` triggered by button. Parse JSON,
  validate structure, call `ValidationState.importGeoJSON()`, re-render tabs.

---

## Stage 3 — VAL Question Handler

### 3.1 Question handler (src/question-val.ts)

New file `src/question-val.ts` implementing `QuestionHandler` and
registered as `QuestionRegistry.register('VAL', QuestionVAL)`.

The VAL handler reuses the standard question screen infrastructure
provided by `app.ts` (map, enhancement controls, overlays, navigation).
It differs from training handlers in these ways:

- **No scoring.** `score()` returns 0 (unused). `scoreOffscreen()` returns 0.
- **No answer reveal.** `renderAnswerContent()` returns empty string.
  `onAnswerReveal()` is not implemented.
- **Blinding.** `getOverlayDefaults()` returns all-false (reef outlines
  hidden). The reef outline toggle in the left panel is hidden via CSS
  when mode is `'validate'`.
- **Right panel** contains the classification form (not a training prompt).
- **Map interactions** combine BPP boundary points with indicator points.
- **State** is persisted to `ValidationState` (separate localStorage key)
  rather than to `AppState` block records.

Handler methods:

```typescript
const QuestionVAL: QuestionHandler = (() => {
    // Private state for boundary points and indicator layers
    let _bpp: BPPState | null = null;
    let _indicatorLayer: ol.layer.Vector | null = null;
    let _extraIndicatorLayer: ol.layer.Vector | null = null;

    function renderControls(ctx: QuestionContext): string {
        // Returns classification form HTML: RB_Type_L3 dropdown,
        // FeatConf/TypeConf/Attachment/DepthCat radio groups,
        // and brief instruction text.
    }

    function wireInteractions(ctx: QuestionContext): void {
        // 1. Look up spawn points for this RA_ID from TrainingData.
        // 2. Create BPP interaction via BPPInteraction.create({
        //      map, spawnPoints, savedPoints, readonly, onChanged
        //    }).
        // 3. Generate indicator points via GeoUtils.randomPointsInPolygon(
        //      geometry, 6, { seed: ReefID }).
        //    Display first 3; hide extra 3 until button clicked.
        // 4. Wire "Extra points" button to toggle extra layer.
        // 5. Wire classification form change events → onAnswerChanged.
        // 6. Restore saved values from ValidationState.
    }

    function saveAnswer(ctx: QuestionContext): AnswerResult {
        // Read boundary point positions + classification fields.
        // Write to ValidationState (separate from AppState).
        // Return { userAnswer, answered: isComplete() }.
    }

    function isComplete(ctx: QuestionContext): boolean {
        // True when all 4 boundary points moved AND all 5 fields filled.
    }

    function getOverlayDefaults(isReview: boolean): OverlayConfig {
        return { reefs: false, labels: false, annotations: false };
    }

    // score, scoreOffscreen, renderAnswerContent → no-op/empty
    // restoreAnswer → load from ValidationState
    // cleanup → remove BPP, indicator layers
})();
```

### 3.2 Overlay differences from training

- `getOverlayDefaults()` hides all overlays.
- The reef outline toggle checkbox in the left panel is hidden when
  `mode === 'validate'` (add a CSS class `.mode-validate` to the
  question screen container and use `.mode-validate .overlay-toggles
  label:first-child { display: none }`).
- No answer reveal panel is shown (the bottom panel `#q-answer-reveal`
  remains hidden).

### 3.3 Right panel classification form

The `renderControls()` method returns HTML for:
1. Brief instruction text.
2. `<select>` for RB_Type_L3 (full vocabulary from `VALIDATION_L3_OPTIONS`).
3. Radio button groups for FeatConf, TypeConf, Attachment, DepthCat.

All fields fire `ctx.onAnswerChanged()` which triggers `saveAnswer()`.
Values are restored from `ValidationState` in `restoreAnswer()`.

When the tab is locked (read-only view mode): add `disabled` attribute to all
form controls and BPP interaction is in readonly mode. The lock state is read
from `ValidationState.getActiveTab().locked` during `wireInteractions()`.

### 3.4 State persistence (dual-write strategy)

Validation reuses the existing question screen infrastructure, which
operates on an `AppState` `BlockRecord`. To avoid duplicating the
navigation, progress-dot and mapState logic, validation uses a
**dual-write** approach:

- **AppState block** (key `validate-{batch:02d}`): created by
  `renderQuestionInternal()` as for test/tutorial. Stores
  `currentIndex`, per-question `mapState`, `enhancementState`, and
  the `answered` flag on each `QuestionRecord`. The progress dots,
  Next/Prev navigation and `saveCurrentState()` all operate on this
  block without modification.

- **ValidationState** (key `reef-map-guide-validation`): the VAL
  handler's `saveAnswer()` additionally persists boundary point
  positions and classification field values to the active tab's
  feature record in `ValidationState`. This is the authoritative
  store for validation data — it supports multi-tab, export/import
  and metric computation.

The VAL handler's `saveAnswer()` method:
1. Reads boundary point positions from `BPPInteraction.getPoints()`.
2. Reads classification field values from the DOM.
3. Writes the full record to `ValidationState` via
   `ValidationState.setFeatureRecord(tab, batch, index, record)`.
4. Returns `{ userAnswer: { summary: true }, answered: isComplete() }`
   to the orchestrator, which stores it in the AppState block's
   `QuestionRecord`. The `userAnswer` field contains a minimal
   placeholder (the full data lives in ValidationState).

The primary feature polygon is obtained from `ctx.answerFeatures[0]`.
Validation reference areas always contain exactly one answer feature
(the primary feature, as the build script excludes intersecting
features for validation RAs).

`restoreAnswer()` reads from `ValidationState` to restore boundary
points and classification fields into handler-private state before
`wireInteractions()` applies them.

Additionally, `saveCurrentState()` in `app.ts` is extended: when
`mode === 'validate'`, it calls `ValidationState.save()` after the
standard AppState save to ensure both stores are flushed on
navigation and `beforeunload`.

### 3.5 Progress dots and navigation

25 dots per batch. Dot states follow the standard pattern:
- Filled (answered): feature has all fields + boundary points placed.
- Ring (current): matches current featureIndex.
- Hollow (unassessed): not yet complete.

Clicking a dot navigates to `#/q/validate/{batch}/{index}`.

Next/Prev buttons use the standard navigation. The dot separator
between question-type sections is not shown for validation (all 25
questions are the same VAL type, so there is only one section).

### 3.6 Mode-specific behaviour in app.ts

The `renderQuestionInternal()` and `buildQuestionLayout()` functions
need several mode-aware changes for `mode === 'validate'`:

**Top bar mode label:** Display `"Validate · Batch {N}"` instead of
`"{Mode} · {difficulty}"`. Validation batches have no difficulty.

**Navigation buttons:** The validate nav-button set is:

| Position | Buttons |
|----------|------------------------------------------------------|
| First Q | Next, Finish Batch (deemphasised) |
| Middle | Prev, Next, Finish Batch (deemphasised) |
| Last Q | Prev, Finish Batch (primary) |

The "Finish Batch" button is always visible (like test mode's
"Finish Test") and shows the answered count (e.g. "18/25 answered").
Clicking it triggers the batch completion flow (Section 3.7).

There is no "Show Answer" button (validation has no answer reveal).

**Bounding box:** Loaded from `reference-areas.json` via the `bbox`
field on the reference area matching the question's RA_ID. The map
fits to this bbox on initial load, same as other question types.

### 3.7 Batch completion and results

When the user clicks "Finish Batch":

1. `saveCurrentState()` is called to flush both AppState and
   ValidationState.
2. `ValidationMetrics.computeBatchMetrics()` runs against the
   current tab's feature records for this batch.
3. The batch is marked complete in the AppState block
   (`block.completed = true`).
4. Navigation goes to `#/results/validate/{batch}`.

The results screen for validation is a simplified version of the
test results screen. It shows:

- Batch number and feature count ("25 features assessed").
- The summary metrics table from design doc Section 9 (boundary
  p50, L2 match, confidence, attachment, depth category).
- A "Back to Batches" button navigating to `#/pool/validate`.

No per-question score breakdown is shown (there are no scores).
No review link per question is shown from results; validators
can re-enter any batch from the landing page to revise answers.

The `renderResults()` function in `app.ts` needs a mode check:
when `mode === 'validate'`, render the validation results layout
instead of the test/tutorial score breakdown. Metric computation
reuses `ValidationMetrics.computeBatchMetrics()`.

The same metrics are also displayed in the batch table on the
validation landing page (Section 4.2) for completed batches.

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

- Navigate to `#/pool/validate`, verify landing page renders with
  introduction, tab strip, metadata fields and batch table.
- Enter name and expertise, verify batch table appears.
- Click Resume on batch 1, verify assessment screen loads via standard
  question flow.
- Verify top bar shows "Validate · Batch 1" (not difficulty).
- Drag boundary points, verify leash works.
- Lock a tab, verify points are non-draggable and fields disabled.
- Set all classification fields, verify progress dot fills.
- Verify Finish Batch button is visible and shows answered count.
- Complete 25 features, click Finish Batch, verify results screen
  shows summary metrics (boundary p50, L2 match, etc.).
- Click "Back to Batches" on results, verify landing page shows
  batch marked complete with metrics in the table row.
- Download GeoJSON, verify structure matches design Section 10.
- Load a GeoJSON file, verify new tab appears.
- Verify indicator points are identical across browser sessions for the
  same feature (seeded PRNG determinism).
- Verify reef outline toggle is hidden in validation mode.
- Verify no answer reveal panel appears.
- Re-enter a completed batch from the landing page, verify answers
  are restored and can be revised.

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
   computation without separate data files. The unified file is
   approximately 16 MB total (acceptable for eager loading).

5. **No server.** All data is static JSON. Export is client-side Blob
   download. Import is client-side FileReader.

6. **Read-only mode implemented.** Locked tabs pass `readonly: true` to
   `BPPInteraction` (skips Translate interaction) and disable all form
   controls.

7. **Script load order.** New files compile to `docs/js/` and are added to
   `index.html` in dependency order:
   `version.js` → `geo-utils.js` → ... → `question-types.js` →
   `bpp-shared.js` → `validation-state.js` → `question-sar.js` →
   ... → `question-val.js` → `questions.js` →
   `validation-metrics.js` → `validation.js` → `app.js`.
   `validation-state.js` must precede `question-val.js` because the
   VAL handler reads/writes ValidationState.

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

11. **Dedicated validation landing page.** The `#/pool/validate`
    route dispatches to `renderValidationLanding()` in
    `src/validation.ts` rather than the shared `renderPool()` used
    by tutorial and test. The validation landing page has tabs,
    metadata fields, a batch table with metric columns, and
    download/load controls that have no equivalent in the generic
    pool page. Assessment screens at `#/q/validate/{batch}/{index}`
    reuse the standard question screen infrastructure via
    `QuestionRegistry` and `Questions.render()`.

12. **Prerequisite: document 14 refactor.** All pipeline and pool allocation
    work is completed as part of the pool allocation refactor before
    validation UI development begins. This document covers only the
    validation-specific TypeScript and CSS work.

13. **Build script fixes completed.** The build script now correctly
    outputs `questionType: "VAL"` for validation batches (not "SAR"),
    filters validation answer features to primary-only, derives
    RegionName/RegionID/IsNoReef for reference areas, and removes
    deprecated output files (edge-accuracy-lines.json, test-pool.json,
    tutorial-pool.json).

14. **Dual-write state strategy.** Validation sessions create an
    AppState block for navigation tracking (currentIndex, mapState,
    answered flags, progress dots) and simultaneously persist
    boundary points and classification data to ValidationState. This
    avoids duplicating the question screen infrastructure while
    keeping validation data in its own store for tab management,
    export/import and metric computation.

15. **Batch completion triggers metrics.** When the user clicks
    "Finish Batch", summary metrics are computed via
    `ValidationMetrics.computeBatchMetrics()` and displayed on a
    simplified results screen. The same metrics appear in the
    validation landing page batch table for completed batches.
