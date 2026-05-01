# Sequence Redesign: Seed to URL-Encoded Question Lists

Temporary document tracking all changes required to migrate from the seed-based
session model to the URL-encoded question list model defined in
09-design-question-sequencing.md. Deprecate this file once the migration is
complete.

## 1. Summary of the Change

The old approach generates a random seed string (e.g. `TSE-A8K2MN`) that
encodes mode, length, difficulty and a random component. The seed determines
which locations are drawn from the pool at session start. Any change to the
pool (new locations added, a location disabled) causes the same seed to produce
a different question set.

The new approach bakes the complete ordered list of (location ID, question
type) pairs into the URL hash at session creation time. The URL is
self-contained: sharing it guarantees an identical question sequence regardless
of subsequent pool changes. Tutorial and test locations are drawn from
physically separate input directories, preventing cross-contamination.

## 2. Design Document Updates

### 2.1 03-design-ui.md

The following sections reference the seed concept and must be updated.

**Section 3 (Configuration Options).** The Seed row in the configuration table
must be removed. The configure screen no longer offers a seed input field.
Session identity is determined by the encoded question list, not by a seed.

Old:
```
| Seed | Optional. If blank one is generated. Encodes mode + length +
difficulty + random. Sharing the seed gives identical questions. |
```

New: Remove row entirely. Add a note that session identity is encoded in the
URL (see 09-design-question-sequencing.md).

**Section 5.2 (Configure Screen).** Remove "Optional text field for Seed"
from the description. The configure screen has radio buttons for Length and
Difficulty and a Start button only.

**Section 5.8 (Results Summary).** Replace "seed" with "session URL" in the
block metadata display. The results summary should not display a seed string.

**Section 6.1 (localStorage Structure).** The block record is currently
described as "keyed by seed". Change to "keyed by the encoded question-list
segment of the URL". Update the bullet list:

Old:
```
- seed, mode, length, difficulty
```

New:
```
- sessionKey (encoded question-list string), mode, length, difficulty
```

**Section 6.3 (Video selection, Section 5.10).** Currently says "deterministic
from block seed". Update to say deterministic from the encoded question list
(e.g. hash the list string to derive a selection index).

**Section 7 (URL Scheme).** The route table uses `{seed}` as a URL parameter.
Replace with the new URL structure from 09-design-question-sequencing.md.

Old:
```
| #/q/{seed}/{index}           | Question screen |
| #/video/{seed}/{section}     | Video page      |
| #/results/{seed}             | Results summary |
| #/review/{seed}/{index}      | Review mode     |
```

New:
```
| #/q/{mode}/{length}/{difficulty}/{question-list}/{index}       | Question screen |
| #/video/{mode}/{length}/{difficulty}/{question-list}/{section} | Video page      |
| #/results/{mode}/{length}/{difficulty}/{question-list}         | Results summary |
| #/review/{mode}/{length}/{difficulty}/{question-list}/{index}  | Review mode     |
```

### 2.2 05-implementation-plan.md

**Phase 1 deliverable 3 (src/app.ts).** The hash-based router lists
`#/q/{seed}/{index}`, `#/results/{seed}`, `#/review/{seed}/{index}`,
`#/video/{seed}/{section}`. Replace with the new URL structure. Remove
"Configure screen (length, difficulty, seed)" and replace with "Configure
screen (length, difficulty)".

**Phase 3 deliverables.** The Phase 3 section already references
09-design-question-sequencing.md for the URL-hash approach. Verify that
no residual seed-based language remains. The deliverable for src/state.ts
(item 7) should explicitly state that `generateSeed()` and `parseSeed()` are
removed.

### 2.3 02-design-reef-map-guide.md

**Section 4.4 (Manual Curation).** Currently describes a single
`reference-areas/` directory. Update to describe the two-directory structure
for tutorial/test pool separation:

Old:
```
data/{version}/in/reference-areas/{NN}-areas.gpkg
```

New:
```
data/{version}/in/reference-areas-tutorial/{NN}-areas.gpkg
data/{version}/in/reference-areas-test/{NN}-areas.gpkg
```

**Section 4.5 (Site Generation).** Update `scripts/04-build-site.py` description
to mention reading from both tutorial and test directories, computing
`eligibleTypes` per location, and exporting `tutorial-pool.json` and
`test-pool.json`. Reference 09-design-question-sequencing.md Section 4 for
detail.

### 2.4 06-design-phase-2.md

**Section on batch structure.** The "Deterministic seed" description applies to
the candidate generation script, not to the web session seed. No change needed;
this is a Python random seed for reproducibility, unrelated to the web session
concept.

No changes required.

## 3. Data Directory Changes

### 3.1 Input Directory Restructure

The current layout has a single directory for curated batches:
```
data/v1-0/in/reference-areas/
    batch-01-areas.gpkg
```

The new layout splits this into two directories:
```
data/v1-0/in/reference-areas-tutorial/
    01-areas.gpkg
    02-areas.gpkg
data/v1-0/in/reference-areas-test/
    01-areas.gpkg
    02-areas.gpkg
```

Action: Move existing `batch-01-areas.gpkg` to
`reference-areas-tutorial/01-areas.gpkg` (or split across tutorial and test as
appropriate). The batch numbering prefix `batch-` is dropped; the directory
provides the pool context.

### 3.2 Working Directory

The candidate output directory also splits:
```
working/candidates-tutorial/{NN}-areas.gpkg
working/candidates-test/{NN}-areas.gpkg
```

The current `working/candidates/` directory contains batch-01. Decide which pool
it belongs to and move accordingly.

### 3.3 New Output Files

`scripts/04-build-site.py` must produce two new pool metadata files:
```
docs/data/tutorial-pool.json
docs/data/test-pool.json
```

Each is a JSON array of location descriptors with fields: `id`, `difficulty`,
`keyConcept`, `eligibleTypes`. The eligibility rules are defined in
09-design-question-sequencing.md Section 4.3.

## 4. Python Script Changes

### 4.1 scripts/02-select-training-candidates.py

Add a `--pool {tutorial|test}` CLI argument. This determines the working output
directory:
- `--pool tutorial` writes to `working/candidates-tutorial/`
- `--pool test` writes to `working/candidates-test/`

Default to `tutorial` if not specified.

The pool argument does not change the sampling logic; it only changes the
output path.

### 4.2 scripts/04-build-site.py

**Input directories.** Replace the single `REFERENCE_AREAS_DIR` constant with
two paths:
```python
REFERENCE_AREAS_TUTORIAL_DIR = f'{DATA_PATH}/in/reference-areas-tutorial'
REFERENCE_AREAS_TEST_DIR = f'{DATA_PATH}/in/reference-areas-test'
```

Read from both directories. Tag each loaded reference area with its pool
(`tutorial` or `test`) based on which directory it came from.

**Eligible types computation.** For each enabled reference area, compute which
question types the location is eligible for:

| Type | Eligible when |
|------|---------------|
| SAR  | NumFeatures 0 to 10 (includes no-reef) |
| L2   | NumFeatures 1 to 3, not no-reef |
| L3   | NumFeatures >= 1, not no-reef |
| BPP  | Any answer feature has EdgeAcc_m populated, not no-reef |
| EAE  | edge_accuracy_lines present for this RA's PrimaryFID, not no-reef |

**Pool JSON export.** Write `tutorial-pool.json` and `test-pool.json` to
`docs/data/`. Each entry:
```json
{
    "id": "RA-01-003",
    "difficulty": "medium",
    "keyConcept": "fringing",
    "eligibleTypes": ["SAR", "L2", "L3"]
}
```

**Existing JSON outputs.** The five existing JSON files
(`reference-areas.json`, `answer-features.json`, `annotation-points.json`,
`edge-accuracy-lines.json`, `boundary-placement-points.json`) continue to
contain data from both pools combined. The web application uses the pool JSON
only for session creation; once a session is created, question data is loaded
from the combined files by RA_ID.

## 5. TypeScript Source Changes

### 5.1 src/state.ts

**Remove functions:**
- `generateSeed()` — no longer needed; session identity comes from the encoded
  question list.
- `parseSeed()` — mode, length and difficulty are now explicit URL segments,
  not encoded in a seed string.

**Change BlockRecord interface:**

Old:
```typescript
interface BlockRecord {
    seed: string;
    mode: string;
    ...
}
```

New:
```typescript
interface BlockRecord {
    sessionKey: string;  // encoded question-list string
    mode: string;
    length: string;
    difficulty: string;
    currentIndex: number;
    completed: boolean;
    enhancementState: EnhancementStateRecord;
    questions: QuestionRecord[];
    lastAccessed: number;
}
```

**Change all functions that accept `seed: string`** to accept
`sessionKey: string` instead. This includes: `getBlock()`, `saveBlock()`,
`deleteBlock()`, `createBlock()`, `updateProgress()`, `completeBlock()`,
`saveEnhancementState()`, `saveQuestion()`.

In `saveBlock()`, `loadAll()` and related functions, the sessions map is keyed
by `sessionKey` instead of `seed`.

**Add functions:**
- `encodeQuestionList(questions: {id: string, type: string}[]): string` —
  Strips the `RA-` prefix from each ID, groups by type, joins with `,` and
  `;`. Type order: SAR, L2, L3, BPP, EAE. Omits empty type groups.
- `decodeQuestionList(encoded: string): {id: string, type: string}[]` —
  Splits on `;` and `,`, restores the `RA-` prefix, validates type codes.
  Returns the flat ordered list.

**QuestionRecord.** The `mapState` field already exists in the interface.
Ensure `locationId` and `questionType` are populated from the decoded
question list at session creation time, not incrementally.

### 5.2 src/data.ts

**Add `loadPool()`.** Fetches and caches `tutorial-pool.json` or
`test-pool.json`:

```typescript
interface PoolEntry {
    id: string;
    difficulty: string;
    keyConcept: string;
    eligibleTypes: string[];
}

function loadPool(mode: 'tutorial' | 'test'): Promise<PoolEntry[]>
```

**Add `isLocationAvailable()`.** Checks whether a location ID exists in the
loaded reference areas data and whether the required data for the question
type is present (e.g. BPP requires spawn points in
`boundary-placement-points.json`).

```typescript
function isLocationAvailable(id: string, type: string): boolean
```

### 5.3 src/app.ts

**Router.** The route parsing must handle the new multi-segment URL structure.
The old `#/q/{seed}/{index}` becomes
`#/q/{mode}/{length}/{difficulty}/{question-list}/{index}`.

The route handler must:
1. Split the hash on `/`.
2. For `q` routes, extract mode (param 0), length (param 1), difficulty
   (param 2), question-list (param 3) and index (param 4).
3. For `results` routes, extract mode, length, difficulty, question-list.
4. For `review` routes, extract mode, length, difficulty, question-list, index.
5. For `video` routes, extract mode, length, difficulty, question-list,
   section.

Since the question-list segment contains `:`, `,` and `;` characters (but no
`/`), it can be treated as a single path segment.

**renderConfigure().** Remove the seed input field. On Start:
1. Fetch the pool JSON for the selected mode (tutorial or test).
2. Filter locations by difficulty (or include all for Mixed).
3. For each question type, collect eligible locations.
4. Select the required count per type (4 for Short, 8 for Long) using
   KeyConcept diversity weighting.
5. Encode the question list.
6. Navigate to `#/q/{mode}/{length}/{difficulty}/{encoded-list}/0`.
7. If a session with the same encoded list already exists in localStorage,
   prompt: resume or start fresh.

**renderQuestion().** The function signature changes from
`renderQuestion(seed, index)` to accepting the decoded route parameters.
It must:
1. Decode the question list from the URL.
2. Look up the (id, type) pair at the given index.
3. Load data for that specific location and render the appropriate question
   type controls.
4. Use `sessionKey` (the encoded question-list string) for all localStorage
   operations instead of `seed`.

**renderLanding().** Session list items must display mode, length and
difficulty from the BlockRecord. The Resume and Review buttons must construct
URLs using the new format. The seed display (`<small>${s.seed}</small>`) is
removed.

**renderResults().** Replace `Seed: ${block.seed}` with session metadata
(mode, length, difficulty). Use `sessionKey` for localStorage lookups.

**renderVideo().** The Continue button must navigate using the new URL format.
The `section` parameter maps to the first question index of the next section,
not a raw section string passed as an index.

**saveCurrentState().** Replace `seed` parameter with `sessionKey`.

**deleteSession().** Replace `seed` parameter with `sessionKey`.

**Navigation buttons (Prev/Next/Finish).** All `navigate()` calls must
construct URLs in the new format. The question-list segment is constant within
a session; only the index changes.

### 5.4 docs/index.html

No changes required. The HTML entry point loads the same script files.

## 6. Handling Missing Locations

When a URL is decoded and a location referenced in the question list no longer
exists in the loaded data (e.g. it was disabled after the URL was created):

1. Display a one-time dismissible warning banner.
2. Navigation skips unavailable questions without changing the URL index
   sequence.
3. Progress dots for skipped questions show a distinct state (greyed out
   with an X).
4. Scoring and results exclude skipped questions from the denominator.

This logic is new and does not exist in the current codebase. It is
implemented as part of Phase 3 question rendering.

## 7. Migration of Existing Sessions

Existing sessions in localStorage are keyed by seed strings. After the
migration, the application will not recognise these keys. 

On first load after migration, detect any
localStorage entries with the old format (short alphanumeric keys like
`TSE-A8K2MN`) and delete them silently. The application is in early
development with no external users, so data loss is not a concern.

Implement by adding a one-time migration check in `AppState` that
runs on load.

## 8. Change Summary Table

| File | Change |
|------|--------|
| `design/03-design-ui.md` | Remove seed from config options, configure screen, results display, localStorage key, URL scheme |
| `design/05-implementation-plan.md` | Update Phase 1 router routes; update Phase 3 state.ts deliverable |
| `design/02-design-reef-map-guide.md` | Update Section 4.4 directory paths; update Section 4.5 build script description |
| `data/v1-0/in/` | Create `reference-areas-tutorial/` and `reference-areas-test/`; move existing batch |
| `scripts/02-select-training-candidates.py` | Add `--pool` argument; change output directory |
| `scripts/04-build-site.py` | Read two input dirs; compute eligibleTypes; export pool JSONs |
| `src/state.ts` | Remove `generateSeed()`, `parseSeed()`; rename `seed` to `sessionKey`; add `encodeQuestionList()`, `decodeQuestionList()` |
| `src/data.ts` | Add `loadPool()`, `isLocationAvailable()` |
| `src/app.ts` | New URL format in router; remove seed input from configure; pool-based session creation; update all navigation URLs |

## 9. Implementation Order

1. Update design documents (03, 05, 02) to remove seed references and
   document the new approach.
2. Restructure data directories (create tutorial/test split).
3. Update `scripts/02-select-training-candidates.py` (add --pool argument).
4. Update `scripts/04-build-site.py` (two input dirs, eligibleTypes, pool
   JSON export).
5. Rewrite `src/state.ts` (remove seed functions, add encode/decode, rename
   BlockRecord key).
6. Add pool loading to `src/data.ts`.
7. Rewrite `src/app.ts` router, configure screen and navigation to use the
   new URL format.
8. Add missing-location handling.
9. Clean up old localStorage entries (migration check).
