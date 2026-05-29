# Implementation Plan: Pool Allocation and Pipeline Refactor

Implementation plan for the pool allocation refactor described in
`14-design-pool-allocation.md`. This document is temporary and will be
removed once the refactor is complete.

## Prerequisites

- The reef features dataset v0-9 with `ReefID` field is available.
- Stratification regions shapefile exists at
  `data/v1-0/in/Strat-regions/`.
- Coastline shapefile exists at `data/v1-0/in-3p/Coastline_50k_2024/`.
- No-reef mask exists at `working/no-reef-mask.gpkg`.

## Overview

The refactor has four implementation stages:

1. **Pipeline scripts** (Python): Create the one-off allocation scripts
   and update the build script.
2. **Application data layer** (TypeScript): Update `data.ts` to load
   batch JSON files instead of pool JSON files; remove edge accuracy
   line loading.
3. **Application state** (TypeScript): Update `state.ts` for batch-keyed
   sessions; simplify the URL encoding.
4. **Application UI** (TypeScript/HTML): Replace the configure screen
   with batch listings; update the router, landing page, results and
   video pages.

Each stage is subdivided into implementation steps that each represent
a single coding task.

---

## Stage 1 — Pipeline Scripts

### 1.1 Create `scripts/02-oneoff-compute-spatial-weights.py`

New script. Computes fixed per-region weights for spatial stratification.

**Inputs:**
- Reef features shapefile (all features, not just preferred datasets).
- Stratification regions shapefile.

**Processing:**
1. Load all reef features (full dataset including all `Dataset` values).
2. Spatial join: assign each feature to a region by centroid containment.
3. Count features per region.
4. Compute 25th percentile of per-region counts as target T.
5. Compute weight per region: `min(1.0, T / count)`.

**Output:** `data/v1-0/in/spatial-weights.json`

```json
{
  "target": 400,
  "regions": [
    {"RegionID": 1, "RegionName": "Eastern GOC", "count": 2000, "weight": 0.20},
    {"RegionID": 2, "RegionName": "Kimberley", "count": 350, "weight": 1.00}
  ]
}
```

**Key considerations:**
- Use all features with a valid ReefID, not just the preferred-dataset
  subset. The spatial weights represent the full geographic distribution.
- This script is run once. The output is committed to version control as
  fixed reference data.

---

### 1.2 Create `scripts/03-oneoff-allocate-reefids-to-batches.py`

New script. Performs the full hash-based allocation. This is the largest
and most complex script.

**Inputs:**
- Reef features shapefile (all features).
- `data/v1-0/in/spatial-weights.json` (from step 1.1).
- Stratification regions shapefile.
- Coastline shapefile (for BPP spawn point generation).
- No-reef mask (`working/no-reef-mask.gpkg`).

**Processing (ordered):**

1. **Hash partitioning.** For each feature with a valid ReefID:
   - `h = SHA-256(ReefID)`, take first 8 bytes as uint64.
   - `p = h / 2^64` (normalise to [0, 1)).
   - Assign pool: `p < 0.10` → test; `0.10 <= p < 0.50` → tutorial;
     `p >= 0.50` → validation.

2. **Spatial weight filtering.** For each feature, determine its region
   (by centroid spatial join), look up the region weight. Rescale `p`
   within its pool band and retain if `p_rescaled < weight`. Features
   failing this test are marked as reserve (not allocated to any batch).

3. **Bounding box computation.** For each retained feature, compute the
   padded bounding box using the same algorithm as the existing
   `02-select-training-candidates.py`:
   - Use `BOX_PAD_FACTOR = 1.6`.
   - Apply random offset seeded from `hash(ReefID)` for determinism.
   - Store the bounding box as a polygon geometry.

4. **Progressive exclusion.** Allocate in order:
   validation → test → tutorial. A test candidate is excluded if its
   bounding box intersects any validation feature geometry. A tutorial
   candidate is excluded if its bounding box intersects any validation
   or test feature geometry.

5. **Question type assignment.** For test and tutorial pools, assign
   candidates to question-type candidate lists:
   - **SAR:** All reef candidates (NumFeatures 0-10 after extraction).
   - **L2:** Require NumFeatures <= 3 AND all intersecting features
     map to one of {Coral Reef, Rocky Reef, Sediment} via the L3→L2
     table (design doc 14, Section 12.2). Compute this by extracting
     intersecting features from the reef dataset using the bounding box
     and checking their RB_Type_L3 values.
   - **L3:** Any reef candidate.
   - **BPP:** Require EdgeAcc_m on the primary feature.
   - **EAE:** Require EdgeAcc_m on the primary feature.

   For validation pool, all features get QType = 'VAL'.

6. **Difficulty classification (tutorial only).** Apply the existing
   difficulty heuristic from document 02 Section 4.4 (confidence +
   feature count + combination status) to partition tutorial candidates
   into easy and mixed groups. Use the same `CONF_MAP` and thresholds
   as the existing `02-select-training-candidates.py`.

7. **No-reef location generation.** For each batch requiring SAR
   no-reef entries:
   - Seed: `hash(pool + batch_number)`.
   - Use the existing rejection-sampling algorithm from
     `02-select-training-candidates.py` (random point within no-reef
     mask, generate random box, reject if reef intersects, check land
     fraction).
   - Generate 4 per training batch (1 enabled, 3 disabled spares).

8. **Batch filing.** File candidates into fixed batches:
   - Test: 10 batches x 44 allocated (SAR: 8 reef + 4 no-reef;
     L2/L3/BPP/EAE: 8 each).
   - Tutorial easy: 10 batches x 44 allocated.
   - Tutorial mixed: 30 batches x 44 allocated.
   - Validation: 40 batches x 25 (no over-allocation).

   SAR reef-based allocation per batch: 8 (4 enabled, 4 disabled).
   SAR no-reef allocation per batch: 4 (1 enabled, 3 disabled).
   Total enabled SAR per batch: 5 (4 reef + 1 no-reef).

   Within each pool, candidates in each question-type list are sorted
   by their hash value (ascending) and assigned sequentially to batch
   slots. This ordering is deterministic: re-running the script with
   the same inputs produces identical batch composition. Geographic
   balance across batches is provided by the spatial weight filtering
   (step 2), not by the filing order.

   The script uses a fixed random seed derived from the pool name for
   any tie-breaking or shuffling operations, ensuring full
   reproducibility.

9. **BPP spawn point generation.** For each reference area allocated to
   BPP or VAL question type, generate 4 spawn points using the existing
   perimeter-walk algorithm with coastline rejection sampling. Reuse
   the constants and algorithm from `02-select-training-candidates.py`:
   `NUM_SPAWN_POINTS`, `SPAWN_START_FRAC_*`, `SPAWN_SPACING_FRAC`,
   offset ranges, angular jitter, coastline rejection.

10. **Source dataset filtering.** Mark features whose `Dataset` attribute
    does not match `NW-Aus-Features_*`, `Aus-Trop-Reef-Features_*` or
    `CS-Features_*` as `Enabled = 0` for test and tutorial pools.
    Validation features remain `Enabled = 1` regardless.

11. **RA_ID assignment.** Assign `RA-{pool_prefix}-{batch:02d}-{seq:03d}`
    where pool_prefix is T (test), U (tutorial), V (validation).

**Output:** `data/v1-0/in/batch-allocations.gpkg`

GeoPackage with three layers:
- `reference_areas` (polygon): RA_ID, ReefID, Pool, Batch, QType,
  Enabled, Difficulty, Commentary (empty string default).
- `boundary_placement_points` (point): RA_ID, FeatIdx (always 0),
  PointIdx (1-4), LeashRad_m.
- `annotation_points` (point): RA_ID, NoteID, NoteText. Created empty.

**Key considerations:**
- Port the bounding box, no-reef generation, and BPP spawn point
  algorithms directly from `02-select-training-candidates.py`. These
  are proven algorithms that produce correct results.
- The L3→L2 mapping table used for L2 eligibility filtering must match
  the table in design doc 14 Section 12.2 exactly.
- The script must be fully deterministic: same inputs always produce
  same output regardless of run environment.

---

### 1.3 Update `scripts/04-build-site.py`

Modify the existing build script to read from the new
`batch-allocations.gpkg` instead of per-batch GeoPackage directories.

**Changes:**

1. **Replace `load_curated_areas()`.** Instead of scanning
   `reference-areas-tutorial/` and `reference-areas-test/` directories,
   read layers from `data/v1-0/in/batch-allocations.gpkg`:
   - `reference_areas` layer (filter to `Enabled = 1`).
   - `boundary_placement_points` layer.
   - `annotation_points` layer.

2. **Remove edge accuracy line handling.** Remove all code related to
   `edge_accuracy_lines` layer loading and the
   `edge-accuracy-lines.json` output file. Remove `HasEdgeLines` from
   the output properties.

3. **Add `Pool` property to reference-areas.json output.** Include the
   `Pool` column (test, tutorial, validation) in the exported GeoJSON
   properties.

4. **Add `ReefID` property to reference-areas.json output.** Include
   the `ReefID` column for debugging and validation joins.

5. **Generate batch JSON files.** New function to export:
   - `docs/data/test-batches.json`
   - `docs/data/tutorial-batches.json`
   - `docs/data/validation-batches.json`

   Structure per design doc 14 Section 9.7:
   ```json
   [
     {
       "batchNumber": 1,
       "difficulty": "easy",
       "questions": [
         {"RA_ID": "RA-U-01-001", "questionType": "SAR", "ReefID": "R-123"}
       ]
     }
   ]
   ```

   Build from the `reference_areas` layer, filtered to `Enabled = 1`,
   grouped by Pool and Batch, ordered by QType (SAR, L2, L3, BPP, EAE)
   then by seq within each type group. Within each SAR group, shuffle
   enabled entries using a deterministic seed from the batch number so
   that no-reef questions appear at unpredictable positions.

6. **Remove pool JSON generation.** Remove `write_pool_json()` function
   and calls. Remove `tutorial-pool.json` and `test-pool.json` outputs.

7. **Handle validation reference areas.** For validation RAs, include
   only the primary feature in `answer-features.json` (intersecting
   features excluded to reduce data size). Identify primary feature by
   matching ReefID.

8. **Validate L2 eligibility at build time.** After extracting answer
   features from the latest dataset version, verify that each enabled
   L2 reference area still satisfies the L2 constraint: all answer
   features must map to one of {Coral Reef, Rocky Reef, Sediment} via
   the L3→L2 table. If a feature's L3 classification has changed such
   that it no longer maps to a valid L2 category, emit a warning and
   set `Enabled = 0` for that reference area in the exported batch
   JSON. This produces one fewer question in the affected batch until
   the curator enables a spare via QAQC.

9. **Remove `KeyConcept` from output.** Do not include `KeyConcept` in
   `reference-areas.json` properties. Remove the `KEY_CONCEPTS` list
   and CSV export.

10. **Generate `docs/js/version.js`.** Read `version` field from
   `package.json` and write:
   ```js
   const APP_VERSION = "1.0.0";
   ```

11. **Remove old pool directories reference.** Update file path
   constants to reference `batch-allocations.gpkg` instead of
   `REFERENCE_AREAS_TUTORIAL_DIR` and `REFERENCE_AREAS_TEST_DIR`.

**Files affected:** `scripts/04-build-site.py`

---

### 1.4 Update `scripts/config.py`

Add path constant for the allocation GeoPackage:

```python
BATCH_ALLOCATIONS_FILE = os.path.join(DATA_PATH, 'in', 'batch-allocations.gpkg')
```

---

## Stage 2 — Application Data Layer

### 2.1 Remove edge accuracy line loading from `data.ts`

**Current state:** `data.ts` fetches `edge-accuracy-lines.json` in the
`load()` function and provides `getEdgeAccuracyLinesForRA()`.

**Changes:**
- Remove `edgeAccuracyLines` from the `TrainingDataSet` interface.
- Remove the `fetchJson('edge-accuracy-lines.json')` call from `load()`.
- Remove the `getEdgeAccuracyLinesForRA()` function.
- Remove `HasEdgeLines` from the `ReferenceArea` interface.

**Verification:** `question-eae.ts` does not call
`getEdgeAccuracyLinesForRA()` (confirmed by code review — EAE operates
in simplified mode using only `EdgeAcc_m`). No other files reference
this function.

---

### 2.2 Add `Pool` and `ReefID` to `ReferenceArea` interface

Update the `ReferenceArea` interface in `data.ts`:

```typescript
interface ReferenceArea {
    RA_ID: string;
    Difficulty: string;
    Commentary: string;
    NumFeatures: number;
    RegionID: number | null;
    RegionName: string;
    IsNoReef: boolean;
    HasEdgeAcc: boolean;
    Pool: string;       // 'test', 'tutorial', 'validation'
    ReefID: string;     // Primary reef identifier
    bbox: [number, number, number, number];
}
```

**Also remove:**
- `KeyConcept` from the interface (unused; never operationalised).
- Remove the `KEY_CONCEPTS` list from `04-build-site.py`.
- Remove `keyConcept` from the `PoolEntry` interface (being deleted
  anyway in step 2.3).
- Remove `selectWithDiversity()` KeyConcept weighting logic (deleted
  with the configure screen in step 4.2).

---

### 2.3 Add batch loading to `data.ts`

Replace the pool loading mechanism with batch loading.

**Remove:**
- `PoolEntry` interface.
- `_pools` and `_poolLoading` caches.
- `loadPool()` function.

**Add:**

```typescript
interface BatchQuestion {
    RA_ID: string;
    questionType: string;
    ReefID: string;
}

interface Batch {
    batchNumber: number;
    difficulty: string;
    questions: BatchQuestion[];
}

const _batches: Record<string, Batch[]> = {};
const _batchLoading: Record<string, Promise<Batch[]> | undefined> = {};

function loadBatches(mode: 'tutorial' | 'test' | 'validate'): Promise<Batch[]> {
    const key = mode === 'validate' ? 'validation' : mode;
    if (_batches[key]) return Promise.resolve(_batches[key]);
    if (_batchLoading[key]) return _batchLoading[key]!;

    _batchLoading[key] = fetchJson(`${DATA_PATH}/${key}-batches.json`)
        .then((data: Batch[]) => {
            _batches[key] = data;
            return data;
        });
    return _batchLoading[key]!;
}
```

Export `loadBatches` from the module. Remove `loadPool` from the
return object and `isLocationAvailable()` (no longer needed since
batch composition is pre-validated by the pipeline).

---

### 2.4 Update video selection seed

Change `selectVideo()` to accept a numeric batch seed rather than a
question-list string hash. The function signature and algorithm remain
the same (hash a string to derive an index). The seed string changes
from the encoded question list to `{mode}-{batchNumber}`.

No API change needed — the function already accepts any string. The
call site in `app.ts` will pass a different seed string.

---

## Stage 3 — Application State

### 3.1 Simplify `BlockRecord` in `state.ts`

The `BlockRecord` interface currently stores `length` and `difficulty`
for URL reconstruction. With batch-based sessions, these are no longer
needed in the record (they are derived from the batch metadata).

**Updated interface:**

```typescript
interface BlockRecord {
    sessionKey: string;       // Format: "{mode}-{batch:02d}"
    mode: string;             // 'tutorial' | 'test'
    batch: number;            // Batch number (1-based)
    difficulty: string;       // From batch metadata ('easy' | 'mixed')
    currentIndex: number;
    completed: boolean;
    enhancementState: EnhancementStateRecord;
    questions: QuestionRecord[];
    lastAccessed: number;
}
```

Remove the `length` field (all batches are fixed at 25 enabled
questions). Retain `difficulty` for display purposes (read from batch
metadata on session creation).

---

### 3.2 Replace URL encoding with batch-based session keys

**Remove:**
- `encodeQuestionList()` function.
- `decodeQuestionList()` function.
- `migrateLegacySessions()` (or update to also clean the old
  question-list-keyed sessions).

**Add:**

```typescript
function sessionKey(mode: string, batch: number): string {
    return mode + '-' + String(batch).padStart(2, '0');
}
```

The session key is simply `tutorial-01`, `test-03`, etc. This replaces
the encoded question-list string as both the localStorage key and the
session identifier.

**Migration:** Add a one-time migration that detects old
question-list-keyed sessions (keys containing ':' or ';') and removes
them. These sessions are incompatible with the new batch structure and
cannot be migrated.

---

### 3.3 Update `QuestionRecord`

The `locationId` field stores the RA_ID. This remains unchanged.
The `questionType` field stores the type code. This remains unchanged.

No changes to `QuestionRecord` interface.

---

## Stage 4 — Application UI and Router

### 4.1 Update URL scheme in router (`app.ts`)

**New URL format:**

```
#/q/{mode}/{batch}/{index}
#/video/{mode}/{batch}/{section}
#/results/{mode}/{batch}
#/review/{mode}/{batch}/{index}
```

Where:
- `mode` is 'tutorial' or 'test' (validation is a separate feature,
  implemented later per doc 13).
- `batch` is the 1-based batch number.
- `index` is the 0-based question index within the batch.
- `section` is the type section index (for video pages between type
  groups in tutorial mode).

**Updated `handleRoute()`:**

```typescript
case 'q': {
    const mode = route.params[0];
    const batch = parseInt(route.params[1], 10);
    const index = parseInt(route.params[2], 10) || 0;
    renderQuestion(mode, batch, index);
    break;
}
case 'results': {
    const mode = route.params[0];
    const batch = parseInt(route.params[1], 10);
    renderResults(mode, batch);
    break;
}
case 'review': {
    const mode = route.params[0];
    const batch = parseInt(route.params[1], 10);
    const index = parseInt(route.params[2], 10) || 0;
    renderReview(mode, batch, index);
    break;
}
case 'video': {
    const mode = route.params[0];
    const batch = parseInt(route.params[1], 10);
    const section = route.params[2];
    renderVideo(mode, batch, section);
    break;
}
```

Remove the `configure` route entirely.

---

### 4.2 Remove configure screen

Delete the entire `renderConfigure()` function and the
`selectWithDiversity()` helper. These implement client-side random pool
selection which is replaced by pre-allocated batches.

---

### 4.3 Replace landing page with batch listings

**Update `src/index.html`:**

Replace the landing buttons section:

```html
<div class="landing-buttons">
    <a href="#/configure/tutorial" class="landing-btn">Tutorial...</a>
    <a href="#/configure/test" class="landing-btn">Test...</a>
</div>
```

With a batch listing container:

```html
<div class="batch-sections" id="batch-sections"></div>
```

**Update `renderLanding()` in `app.ts`:**

After restoring the static HTML, populate `#batch-sections` dynamically
by loading batch metadata:

1. Call `TrainingData.loadBatches('tutorial')` and
   `TrainingData.loadBatches('test')`.
2. Render three sections:
   - **Tutorial (Easy):** Batches 1-10 as numbered tiles with progress.
   - **Tutorial (Mixed):** Batches 11-40 as numbered tiles with progress.
   - **Test:** Batches 1-10 as numbered tiles with progress.
3. Each tile shows batch number, difficulty label, and a progress
   indicator (fraction of questions answered from localStorage).
4. Clicking a tile navigates to
   `#/q/{mode}/{batchNumber}/{firstUnanswered}`.

Remove the old `session-list-container` and `Previous Sessions` display.
Remove the `deleteSession` function and its reference from the `App`
return object. Batch progress is not deletable by users (batches are
predefined; a batch is either started or not).

---

### 4.4 Update `renderQuestion()` signature and internals

**Current signature:**
```typescript
function renderQuestion(mode, length, difficulty, questionList, index)
```

**New signature:**
```typescript
function renderQuestion(mode: string, batch: number, index: number)
```

**Internal changes:**

1. Compute session key: `AppState.sessionKey(mode, batch)`.
2. Load or create BlockRecord for the session key.
3. If the block does not exist, create it:
   - Load batch questions from `TrainingData.loadBatches(mode)`.
   - Find the batch with matching `batchNumber`.
   - Populate `block.questions` from the batch's question list.
4. Look up the current question's RA_ID and questionType from the
   block's questions array (replacing the `decodeQuestionList()` call).
5. Use `RA_ID` directly (no need to decode from a grouped string).

**Async loading approach:** The batch question list must be available
before `buildQuestionLayout()` is called (which reads `block.questions`
synchronously for progress dots). Therefore `renderQuestion()` becomes
async: it awaits `loadBatches()` and creates/populates the block
*before* calling `buildQuestionLayout()`. The function signature is:

```typescript
async function renderQuestion(mode: string, batch: number, index: number): Promise<void>
```

The `handleRoute()` caller does not await the return (fire-and-forget).
A minimal loading indicator (spinner or blank app div) is shown until
the batch metadata resolves. In practice `loadBatches()` is cached after
first call, so only the first navigation within a mode has a visible
delay.

**Finish button scoring loop:** The existing "Finish Test" and "Finish
Tutorial" button handlers iterate through `decoded[i]` to score
unanswered questions. After refactor, replace this with iteration over
`block.questions`, using `block.questions[i].locationId` as the RA_ID
and `block.questions[i].questionType` as the type.

**Session base path helper:**
```typescript
function sessionBasePath(mode: string, batch: number): string {
    return mode + '/' + batch;
}
```

All navigation calls use `#/q/${mode}/${batch}/${index}` format.

---

### 4.5 Update progress dots and `buildQuestionLayout()`

**Current:** `buildQuestionLayout()` calls
`AppState.decodeQuestionList(block.sessionKey)` to derive type
boundaries for dots, video markers and the per-section position
indicator.

**New:** `buildQuestionLayout()` derives type boundaries directly from
`block.questions[i].questionType`. Replace the `decodeQuestionList()`
call and all references to `decoded` within this function with
equivalent logic over the questions array:
- `currentSection` and `sectionBoundaryCount` iterate
  `block.questions[i].questionType`.
- `posInSection` counts questions of the current type.
- Video markers at type boundaries use the same logic (compare
  consecutive questionType values).

This change is safe because `block.questions` is guaranteed to be
populated before `buildQuestionLayout()` is called (per step 4.4
async approach).

---

### 4.6 Update video page

**Current URL:** `#/video/{mode}/{length}/{difficulty}/{question-list}/{section}`

**New URL:** `#/video/{mode}/{batch}/{section}`

**Changes to `renderVideo()`:**
- Remove `length`, `difficulty`, `questionList` parameters.
- Add `batch: number` parameter.
- Determine the next question index by scanning the block's questions
  array for the start of the type section after `sectionNum`.
- Video seed: `mode + '-' + batch + ':video:' + section` (replaces the
  question-list-based seed).
- Navigation: Continue button goes to
  `#/q/${mode}/${batch}/${nextQuestionIndex}`.

---

### 4.7 Update results and review pages

**Current URL:** `#/results/{mode}/{length}/{difficulty}/{question-list}`

**New URL:** `#/results/{mode}/{batch}`

**Changes to `renderResults()`:**
- Remove `length`, `difficulty`, `questionList` parameters.
- Add `batch: number` parameter.
- Session key is `AppState.sessionKey(mode, batch)`.
- Difficulty and batch number displayed in the hero section.
- Review link format: `#/review/${mode}/${batch}/0`.
- "New" button: navigate to landing page (no configure screen).
- Question list uses `block.questions` directly (RA_IDs and types are
  stored in the QuestionRecord).

**Changes to `renderReview()`:**
- Same parameter changes as `renderQuestion()`.

---

### 4.8 Update L2 options and L3→L2 mapping

**In `question-types.ts`:**

Update `L2_OPTIONS`:
```typescript
const L2_OPTIONS = ['Coral Reef', 'Rocky Reef', 'Sediment'];
```

**In `scoring.ts`:**

Replace the keyword heuristic `l3ToL2()` with a lookup table:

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

function l3ToL2(l3: string): string {
    if (!l3) return 'Other';
    return L3_TO_L2[l3] || 'Other';
}
```

**In `question-l2.ts`:**

The L2 handler already uses `L2_OPTIONS` for rendering radio buttons.
After updating `L2_OPTIONS`, the radio buttons will show the three new
options. No other changes needed to the handler.

**Scoring compatibility:** The `scoreL2()` function compares
`userAnswer` against `l3ToL2(expectedL3)`. Since `l3ToL2()` now returns
'Sediment' (not 'Sand Bank'), previously stored answers using 'Sand
Bank' will not match. This is acceptable since the refactor breaks
backward compatibility (design doc 14, Section 11.1).

---

### 4.9 Update `question-types.ts` help text

Update `QUESTION_TYPE_HELP['L2']` to reflect the new options:

```typescript
'L2': 'For each feature, select its broad type: Coral Reef, Rocky Reef ' +
    'or Sediment. Score is the percentage of features correctly classified.',
```

---

### 4.10 Add `version.js` script tag to `src/index.html`

Add before other scripts:
```html
<script src="js/version.js"></script>
```

Any code referencing the version should use a fallback for local
development (where `version.js` may not yet exist):
```typescript
const appVersion = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : 'dev';
```

---

### 4.11 Update `copySummary()` and `generateSummaryText()`

Update to use batch-based session structure:
- Replace `sessionBasePath(mode, length, difficulty, questionList)` with
  `sessionBasePath(mode, batch)`.
- Remove references to `block.length` (field no longer exists).
- Replace metadata line from
  `Mode: X | Length: Y | Difficulty: Z` to
  `Mode: X | Batch: N | Difficulty: Z`.
- Question location IDs come directly from `block.questions[i].locationId`.

---

## Stage 5 — Cleanup and Testing

### 5.1 Remove deprecated files from `docs/data/`

After the build script is updated, these files will no longer be
generated:
- `docs/data/edge-accuracy-lines.json`
- `docs/data/test-pool.json`
- `docs/data/tutorial-pool.json`

Remove them from the repository.

---

### 5.2 Update `.gitignore` or tracked files

Ensure the new output files are not gitignored:
- `docs/data/test-batches.json`
- `docs/data/tutorial-batches.json`
- `docs/data/validation-batches.json`
- `docs/js/version.js`

---

### 5.3 CSS updates for batch listing

Add styles to `src/css/style.css` for the batch listing on the landing
page:
- `.batch-sections` container layout.
- `.batch-section` with heading per mode/difficulty group.
- `.batch-grid` as a responsive grid of batch tiles.
- `.batch-tile` with number, difficulty badge, and progress indicator.
- `.batch-tile.completed` for fully answered batches.

---

### 5.4 End-to-end verification

1. Run `02-oneoff-compute-spatial-weights.py` and verify output.
2. Run `03-oneoff-allocate-reefids-to-batches.py` and verify:
   - GeoPackage layers are correctly structured.
   - Batch counts match design (10 test, 40 tutorial, 40 validation).
   - No duplicate RA_IDs.
   - Progressive exclusion working (no validation/test/tutorial
     bounding box overlaps where prohibited).
3. Run `04-build-site.py` and verify:
   - All JSON files are generated correctly.
   - `version.js` is created.
   - No `edge-accuracy-lines.json` or pool JSON files.
   - L2 eligibility validation warnings are reviewed.
   - SAR no-reef entries appear at shuffled positions in batch JSON.
4. Compile TypeScript (`npx tsc`) and verify no errors.
5. Open the application in a browser:
   - Landing page shows batch grids.
   - Clicking a tutorial batch starts a 25-question session.
   - Progress is saved and restored correctly.
   - Results page displays correctly.
   - Video pages work with batch-based seeds.
   - L2 questions show the three new options.
   - L3 scoring uses the lookup table correctly.

---

## Implementation Order and Dependencies

```mermaid
graph TD
    A[1.1 Spatial weights script] --> B[1.2 Allocation script]
    B --> C[1.3 Update build script]
    C --> D[1.4 Config update]
    D --> E[2.1 Remove edge lines from data.ts]
    E --> F[2.2 Update ReferenceArea interface]
    F --> G[2.3 Add batch loading]
    G --> H[3.1 Simplify BlockRecord]
    H --> I[3.2 Batch-based session keys]
    I --> J[4.1 Update router]
    J --> K[4.2 Remove configure screen]
    K --> L[4.3 Batch listing landing page]
    L --> M[4.4 Update renderQuestion]
    M --> N[4.5 Update progress dots]
    N --> O[4.6 Update video page]
    O --> P[4.7 Update results/review]
    P --> Q[4.8 L2 options and L3-to-L2]
    Q --> R[4.9-4.11 Help text, version, summary]
    R --> S[5.1-5.4 Cleanup and testing]
```

Pipeline stages (1.x) can be implemented and tested independently
before the TypeScript changes. Within the TypeScript refactor, stages
2-4 should be implemented sequentially because each stage depends on
the prior one compiling cleanly.

---

## Adjustments to `13-implementation-validation.md`

The following changes to the validation implementation plan are
anticipated based on design decisions made here:

1. **Stage 1.2 (BPP shared module extraction):** This extraction is
   NOT part of the pool allocation refactor. It remains in the
   validation implementation plan (doc 13). The pool allocation
   refactor does not modify `question-bpp.ts` internals.

2. **Stage 1.1 (version.js):** Moved into this refactor (step 4.10
   above). Remove from doc 13 Stage 1.1 to avoid duplication.

3. **Stage 1.5 (L3→L2 mapping constant):** The `L3_TO_L2` table is
   implemented as part of this refactor (step 4.8 above). Doc 13 can
   reference it as already existing. Remove from doc 13 Stage 1.5.

4. **Stage 2.1 (Router extension for validation):** The router in this
   refactor uses `#/q/{mode}/{batch}/{index}`. Doc 13 adds
   `mode === 'validate'` handling within this same URL pattern, which
   is compatible. No change needed.

5. **Stage 2.4 (Batch loader):** The `loadBatches()` function created
   in this refactor (step 2.3) already supports the 'validate' mode
   parameter. Doc 13 can use it directly without modification.

6. **Session key format:** Validation sessions in doc 13 use a
   different localStorage key (`reef-map-guide-validation`) managed by
   `ValidationState`, separate from the training `BlockRecord` system.
   This is unaffected by the pool allocation refactor.

---

## Risk Mitigation

**Risk: Large Python script complexity (step 1.2).**
Mitigation: Port algorithms directly from the existing
`02-select-training-candidates.py` rather than reimplementing from
scratch. The bounding box, no-reef, and BPP spawn algorithms are
proven. Structure the script with clear function separation matching
the processing steps above.

**Risk: Breaking existing sessions on deployment.**
Mitigation: Design doc 14 Section 11.1 accepts this. The migration
code in step 3.2 removes incompatible old sessions. Users lose
progress on deployment, which is acceptable given the small user base
and the fundamental change in session structure.

**Risk: Pipeline output too large for the web application.**
Mitigation: Monitor file sizes after running the build. If
`answer-features.json` exceeds 5 MB, implement the lazy-loading split
described in design doc 14 Section 13.5. Decision is deferred to
testing.

**Risk: L2 answer incompatibility after renaming 'Sand Bank' to
'Sediment'.**
Mitigation: Accepted. Old sessions are wiped by migration. No
backward compatibility needed.
