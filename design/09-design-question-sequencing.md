# Design: URL-Based Question Sequencing and Tutorial/Test Pool Separation

This document specifies the question sequencing strategy for the reef boundary
mapping training guide, replacing the seed-based approach used during Phase 1
and 2 development. The changes described here are implemented in Phase 3.

## 1. Motivation

The current approach generates a random session from a `seed` string that
encodes mode, length, difficulty and a random component. The question list is
drawn from the pool at session start and stored in `localStorage`. This has
several problems.

**No stable question identity.** If the pool changes (a location is disabled,
a new location is added), re-using an existing seed may produce a different
question set. A session URL shared with a colleague is not guaranteed to produce
the same questions if the pool has been updated.

**No pool separation.** Tutorial and Test locations are currently drawn from
the same pool. There is no mechanism to ensure that a location used as a Test
question is not also shown as a Tutorial example, or vice versa.

**Seed is opaque.** The seed encodes nothing about which questions were
selected. Two users with the same seed get the same experience, but neither
can see what locations are included without completing the session.

## 2. Proposed Approach

The question list is baked into the URL hash at session creation time. The URL
encodes the complete ordered sequence of (location ID, question type) pairs.
Sharing the URL guarantees an identical question sequence regardless of any
subsequent pool changes. If a specific location is later disabled, users
navigating to the old URL see a warning but continue with the remaining
questions.

Session state in `localStorage` is keyed by the encoded URL fragment. Two
different encoded lists produce two independent sessions, even if they happen
to contain the same questions in a different order.

## 3. URL Hash Format

### 3.1 Question Type Codes

| Code | Question Type |
|------|---------------|
| SAR | Spot All Reefs |
| L2 | Classify L2 Type |
| L3 | Classify L3 Type and Confidence |
| BPP | Boundary Point Placement |
| EAE | Edge Accuracy Estimation |

### 3.2 Question List Encoding

Locations are grouped by question type and encoded as a plain-text string.
Each type group takes the form `{TYPE}:{id-suffix},...` where multiple
locations within a type are separated by `,`. Type groups are separated by
`;`. The `RA-` prefix is stripped from all location IDs; it is restored by
the decoder by prepending `RA-` to each suffix.

All characters used (alphanumeric, `-`, `:`, `,`, `;`) are valid unencoded in
a URL hash fragment, so no base64 or percent-encoding is needed. Type groups
that have no eligible locations are omitted; the decoder must handle any
subset of the five types being present.

Example 5-question list (one location per type):
```
SAR:01-003;L2:01-015;L3:02-007;BPP:01-008;EAE:02-012
```

Example 20-question Short session (4 locations per type):
```
SAR:01-003,01-015,01-020,01-025;L2:02-007,02-015,02-020,02-025;L3:01-008,02-012,01-014,02-003;BPP:01-009,01-017,02-013,02-019;EAE:01-010,01-018,02-014,02-020
```

### 3.3 URL Structure

```
#/q/{mode}/{length}/{difficulty}/{question-list}/{index}
```

- `mode`: `tutorial` or `test`
- `length`: `short` or `long`
- `difficulty`: `easy`, `medium`, `hard` or `mixed`
- `question-list`: the grouped-text question sequence (Section 3.2)
- `index`: current question index (0-based), changes on each navigation step

Example:
```
#/q/tutorial/short/easy/SAR:01-003,01-015,01-020,01-025;L2:02-007,02-015,02-020,02-025;L3:01-008,02-012,01-014,02-003;BPP:01-009,01-017,02-013,02-019;EAE:01-010,01-018,02-014,02-020/0
```

All segments are human-readable. A 20-question Short session produces a URL
question-list segment of roughly 155 characters, compared with ~667 characters
for the equivalent base64url-encoded JSON.

### 3.4 localStorage Key

Sessions are keyed by the raw question-list segment only (e.g.
`SAR:01-003,01-015;L2:02-007,...`), to ensure that the same question list is
always treated as the same session regardless of whether mode/length/difficulty
metadata differs between two shares of the same URL. In practice this situation
cannot arise because the question list determines the session.

If a browser or link-shortener percent-encodes any characters in the URL
fragment, the key must be URL-decoded before being used as a `localStorage`
lookup.

## 4. Tutorial and Test Pool Separation

### 4.1 Input Directory Structure

Curated batches are stored in separate directories:

```
data/{version}/in/
  reference-areas-tutorial/    # batches designated for tutorial use
    01-areas.gpkg
    02-areas.gpkg
    ...
  reference-areas-test/        # batches designated for test use
    01-areas.gpkg
    02-areas.gpkg
    ...
```

The file format, layer structure and curation workflow are identical between
the two directories. The only difference is which sessions may draw from each
pool.

### 4.2 Candidate Generation

`scripts/02-select-training-candidates.py` gains a `--pool {tutorial|test}`
argument. This changes the working output directory:

- `--pool tutorial` → `working/candidates-tutorial/{NN}-areas.gpkg`
- `--pool test` → `working/candidates-test/{NN}-areas.gpkg`

After curation in QGIS, completed batches are copied to the appropriate input
directory. The build script determines pool membership by which directory a
batch was placed in.

### 4.3 Build Script Pool Export

`scripts/04-build-site.py` reads from both input directories and produces two
pool metadata files:

- `docs/data/tutorial-pool.json`
- `docs/data/test-pool.json`

Each JSON file is an array of location descriptors:

```json
[
  {
    "id": "RA-01-003",
    "difficulty": "medium",
    "keyConcept": "fringing",
    "eligibleTypes": ["SAR", "L2", "L3"]
  },
  ...
]
```

`eligibleTypes` is computed by applying the filtering rules from
`02-design-reef-map-guide.md` Section 7.1:

| Type | Eligible when |
|------|---------------|
| SAR | NumFeatures 0 to 10 (includes no-reef) |
| L2 | NumFeatures 1 to 3, not no-reef |
| L3 | NumFeatures ≥ 1, not no-reef |
| BPP | Any answer feature has EdgeAcc_m populated, not no-reef |
| EAE | edge_accuracy_lines present for this RA's PrimaryFID, not no-reef |

## 5. Building a New Session (Browser-Side)

When the user clicks Start on the Configure screen:

1. Fetch the appropriate pool JSON (`tutorial-pool.json` or `test-pool.json`).
2. Filter locations to the requested difficulty. For Mixed, include all.
3. For each question type, collect eligible locations (those whose
   `eligibleTypes` includes the type and whose difficulty matches).
4. Select the required number of locations per type (4 for Short, 8 for Long)
   using weighted random sampling that applies KeyConcept diversity: locations
   whose KeyConcept appears frequently in the current selection are
   down-weighted. This is the same diversity principle as described in
   `02-design-reef-map-guide.md` Section 7.1.
5. Assemble the question list in type order (SAR → L2 → L3 → BPP → EAE).
6. Encode as grouped text: strip the `RA-` prefix from each ID, group by type,
   join locations within each type with `,`, join type groups with `;`.
   Omit any type group that has zero locations.
7. Navigate to `#/q/{mode}/{length}/{difficulty}/{question-list}/0`.
8. If a session keyed by the same encoded list already exists in `localStorage`,
   prompt: resume existing session, or start fresh (resetting answers only,
   not the question list).

If the pool does not contain enough eligible locations for a given type and
difficulty, fill remaining slots from a relaxed difficulty filter (include
adjacent difficulties). Log a console warning.

## 6. Handling Missing or Unavailable Locations

When a URL is decoded:

1. Load all five data JSON files (`reference-areas.json`, `answer-features.json`,
   etc.).
2. For each `(id, type)` pair in the decoded question list, check:
   - The `id` exists as a key in `reference-areas.json`.
   - The location has the data required for `type` (e.g. BPP requires at least
     one spawn point in `boundary-placement-points.json`).
3. Collect the set of unavailable questions.
4. If any are unavailable, display a one-time dismissible warning banner at the
   top of the first question screen:
   > "N question(s) in this session reference locations that are no longer
   > available and will be skipped."
5. Navigation skips unavailable questions without changing the URL or index
   sequence. The progress dots for skipped questions are shown as a distinct
   state (e.g. greyed out with an X).
6. Scoring and the results summary exclude skipped questions from the
   denominator.

## 7. Required Code Changes

### 7.1 `scripts/04-build-site.py`

- Add `--pool` logic (or infer from directory names).
- Read from `reference-areas-tutorial/` and `reference-areas-test/`
  separately.
- Compute `eligibleTypes` for each location.
- Write `tutorial-pool.json` and `test-pool.json`.

### 7.2 `src/state.ts`

- Remove `generateSeed()`. Replace with `encodeQuestionList(questions[])` that
  strips the `RA-` prefix from each ID, groups locations by type, and joins
  them into the grouped-text format (e.g. `SAR:01-003,01-015;L2:02-007`).
- Add `decodeQuestionList(encoded: string)` that splits on `;` and `,`,
  restores the `RA-` prefix, and validates that type codes are known.
- Change `BlockRecord` session key from `seed` to the URL-decoded
  question-list segment.
- `BlockRecord.questions` is pre-populated at session creation with the full
  ordered list (no longer built incrementally during the session).
- `QuestionRecord` gets a `mapState` field that is saved on every navigation
  and answer submission.

### 7.3 `src/app.ts`

- `renderConfigure()`: on Start, fetch pool JSON, draw question list, encode
  and navigate. The seed-based session concept is removed.
- `renderQuestion()`: decode the URL fragment to get `(id, type)` for the
  current index. Check availability. Load location data for that specific
  (id, type). Render the appropriate question type component.
- `renderVideo()`: the Continue button must map the current section number
  to the question index of the first question in the next section, not pass
  the section string as a raw index.
- Hash routing: the `{index}` segment in `#/q/.../N` changes on Prev/Next
  navigation; the encoded list segment never changes after session creation.

### 7.4 `src/data.ts`

- Add `loadPool(mode: 'tutorial' | 'test')` that fetches and caches the
  appropriate pool JSON.
- Add `isLocationAvailable(id, type)` that checks whether a location and
  question type combination is serviceable from the loaded data files.

## 8. Phase Restructuring

These changes are implemented entirely within Phase 3 of the revised
implementation plan. The URL-hash approach replaces the seed-based session
management before any question type implementation begins, so that session
management does not need to be refactored mid-phase.

The four-phase structure is:

| Phase | Scope |
|-------|-------|
| 1 | Core map viewer and application shell (complete) |
| 2 | Data preprocessing pipeline (complete) |
| 3 | All question types + URL-hash sequencing + session management |
| 4 | Video pages + final build pipeline + polish |
