# Implementation Overview

This document describes the current implementation of the Reef Boundary
Mapping Training Guide web application. It is intended as a navigation aid
for anyone returning to the codebase after time away. It replaces
`05-implementation-plan.md` (now deprecated) and supersedes the "Required
Code Changes" sections in other design documents that described planned work
which has since been completed.

For requirements and design rationale, see:

- `01-background-project.md` — Project context and objectives.
- `02-design-reef-map-guide.md` — Functional specification.
- `03-design-ui.md` — UI layout and interaction design.
- `06-design-phase-2.md` — Data preprocessing pipeline design.
- `09-design-question-sequencing.md` — URL-hash sequencing rationale.
- `10-question-code-refactor.md` — Question handler architecture rationale.


## 1. Technology Stack

| Component | Technology |
|-----------|------------|
| Language | TypeScript (strict mode, ES2017 target) |
| Module system | None (global script concatenation via `<script>` tags) |
| Bundler | None (`npx tsc` compiles to `docs/js/`) |
| Map library | OpenLayers 10 (CDN, global `ol` namespace) |
| Hosting | Static files in `docs/` served via GitHub Pages |
| Data pipeline | Python 3 (conda environment, see `scripts/environment.yml`) |
| Persistence | `localStorage` (browser-only, no server) |


## 2. Directory Structure

```
src/                  TypeScript source (compiled to docs/js/)
  index.html          Entry point HTML (source of truth; copied to docs/)
  css/style.css       Stylesheet (source of truth; copied to docs/css/)
  ol.d.ts             OpenLayers type declarations (subset)
  app.ts              Application shell and router
  state.ts            Session persistence and URL encoding
  data.ts             JSON data loading and lookup
  map.ts              MapViewer class (WMTS + WebGL + overlays)
  enhancement.ts      Image enhancement slider controls
  scoring.ts          Scoring algorithms for all question types
  geo-utils.ts        Geospatial utility functions
  question-types.ts   Handler interface, registry, shared helpers
  question-sar.ts     Spot All Reefs handler
  question-l2.ts      Classify L2 handler
  question-l3.ts      Classify L3 + Confidence handler
  question-bpp.ts     Boundary Point Placement handler
  question-eae.ts     Edge Accuracy Estimation handler
  questions.ts        Thin orchestrator delegating to handlers

docs/                 Build output (GitHub Pages root)
  index.html          Copied from src/index.html
  css/style.css       Copied from src/css/style.css
  js/                 TypeScript compilation output
  data/               Generated JSON data files
  media/              Static assets (hero images)

scripts/              Python data pipeline
  config.py           Shared paths and constants
  02-select-training-candidates.py   Candidate location generation
  04-build-site.py                   JSON export and site assembly

data/v1-0/            Curated input data
  in/reference-areas-tutorial/       Tutorial pool GeoPackages
  in/reference-areas-test/           Test pool GeoPackages
  in/Strat-regions/                  Geographic stratification polygons
  in-3p/                             Third-party source datasets
  media/                             Hero images and static media

design/               Design documents (requirements and rationale)
working/              Intermediate outputs from scripts (not committed)
deprecated/           Superseded documents and scripts
```


## 3. Build Process

The complete site build is:

```bash
conda activate rmg
python scripts/04-build-site.py      # generates docs/data/*.json, copies assets
npx tsc                               # compiles src/*.ts to docs/js/
```

TypeScript output lands directly in `docs/js/` via the `outDir` setting in
`tsconfig.json`. The build script copies `src/index.html` to `docs/index.html`
and `src/css/style.css` to `docs/css/style.css`. The `docs/` directory is
entirely regenerable.


## 4. Script Load Order

All modules communicate through globals on `window`. Load order matters and is
defined in `src/index.html`:

```
ol.js (CDN)          OpenLayers library
geo-utils.js         GeoUtils module (no dependencies)
state.js             AppState module (no dependencies)
data.js              TrainingData module (no dependencies)
map.js               MapViewer class (depends on GeoUtils)
enhancement.js       EnhancementControls class (depends on MapViewer)
scoring.js           Scoring module (depends on GeoUtils)
question-types.js    QuestionRegistry, QuestionHelpers, interfaces, constants
question-sar.js      Registers SAR handler with QuestionRegistry
question-l2.js       Registers L2 handler with QuestionRegistry
question-l3.js       Registers L3 handler with QuestionRegistry
question-bpp.js      Registers BPP handler with QuestionRegistry
question-eae.js      Registers EAE handler with QuestionRegistry
questions.js         Questions orchestrator (depends on QuestionRegistry)
app.js               App module (depends on all above)
```


## 5. Module Dependency Graph

```mermaid
graph TD
    App --> Questions
    App --> TrainingData
    App --> AppState
    App --> MapViewer
    App --> EnhancementControls
    App --> Scoring

    Questions --> QuestionRegistry
    Questions --> TrainingData
    Questions --> QuestionHelpers
    Questions --> QUESTION_TYPE_NAMES["Constants"]

    QuestionRegistry --> QuestionSAR
    QuestionRegistry --> QuestionL2
    QuestionRegistry --> QuestionL3
    QuestionRegistry --> QuestionBPP
    QuestionRegistry --> QuestionEAE

    QuestionSAR --> Scoring
    QuestionL2 --> Scoring
    QuestionL3 --> Scoring
    QuestionBPP --> Scoring
    QuestionBPP --> GeoUtils
    QuestionBPP --> TrainingData
    QuestionBPP --> QuestionHelpers
    QuestionEAE --> Scoring
    QuestionEAE --> GeoUtils
    QuestionEAE --> QuestionHelpers

    Scoring --> GeoUtils
    MapViewer --> GeoUtils
    EnhancementControls --> MapViewer
```


## 6. Application Architecture

### 6.1 Router

`App` uses a hash-based router. URL format:

```
#/                                                    Landing page
#/configure/{mode}                                    Session setup
#/q/{mode}/{length}/{difficulty}/{question-list}/{i}  Question screen
#/results/{mode}/{length}/{difficulty}/{question-list} Results summary
#/review/{...}/{i}                                    Review mode
#/video/{...}/{section}                               Video interstitial
```

The `question-list` segment encodes the full ordered sequence of questions as
`TYPE:id,id,...;TYPE:id,...` (see `09-design-question-sequencing.md` Section 3
for the full format specification).

### 6.2 Session Lifecycle

1. User selects mode (tutorial/test), length and difficulty on the Configure
   screen.
2. `App` fetches the pool JSON, selects locations with KeyConcept diversity
   weighting, encodes the question list into the URL hash, and navigates.
3. Each question is rendered by `Questions.render()` which delegates to the
   appropriate handler via `QuestionRegistry`.
4. On Prev/Next navigation, `App` calls `Questions.getAnswer()` to persist
   the current answer, saves state to `localStorage`, then navigates to the
   new index.
5. On Finish (test mode) or Finish Tutorial, all unanswered questions are
   batch-scored via `Questions.scoreOffscreen()`.
6. Results screen reads the completed `BlockRecord` from `localStorage`.

### 6.3 State Persistence

`AppState` (in `state.ts`) manages `localStorage` under a single key
(`reef-map-guide-sessions`). The stored object maps session keys to
`BlockRecord` objects. Each `BlockRecord` contains:

- Session metadata (mode, length, difficulty, completion status).
- Enhancement state (active preset, per-style slider values).
- Array of `QuestionRecord` objects (one per question in the session).

Each `QuestionRecord` stores the question type, location ID, user answer
(type-specific structure), score, answered flag, and a `mapState` snapshot
(centre, zoom, active style) saved on every navigation for review mode
restoration.


## 7. Question Handler Architecture

The question system uses a registry pattern. Each question type is a
self-contained handler implementing the `QuestionHandler` interface.

### 7.1 Key Types

Defined in `question-types.ts`:

- `QuestionContext` — Passed to every handler method. Contains mapViewer,
  block, question index, mode, answer features, review flag,
  currentFeatureIndex, and an `onAnswerChanged` callback.
- `QuestionHandler` — Interface with methods: `renderControls`,
  `wireInteractions`, `saveAnswer`, `isComplete`, `score`, `scoreOffscreen`,
  `renderAnswerContent`, `getOverlayDefaults`, `restoreAnswer`, `cleanup`,
  and optional `onAnswerReveal`.
- `OverlayConfig` — Which overlays to show by default for a question type.
- `AnswerResult` — Return type of `saveAnswer` (userAnswer + answered flag).

### 7.2 Registry

`QuestionRegistry` stores handlers keyed by type code (SAR, L2, L3, BPP, EAE).
Each handler file calls `QuestionRegistry.register(code, handler)` at load
time. The orchestrator looks up handlers via `QuestionRegistry.get(typeCode)`.

### 7.3 Orchestrator

`Questions` (in `questions.ts`) is a thin orchestrator with public API:

| Method | Purpose |
|--------|---------|
| `render()` | Set up a question: restore state, render panel, wire interactions |
| `cleanup()` | Remove map layers and interactions from the current handler |
| `showAnswer()` | Score, reveal overlays, call `onAnswerReveal`, render feedback |
| `getAnswer()` | Trigger `saveAnswer` on the current handler |
| `finalise()` | Get answer and score; return the score |
| `scoreOffscreen()` | Score from saved data without rendering (batch finish) |
| `answerRevealed` | Getter for whether the answer panel is showing |

The orchestrator owns: the bottom panel chrome (type header, help toggle),
overlay checkbox sync, Next button state, answer panel rendering (score flash,
commentary), and the `onAnswerChanged` callback that writes results to the
`QuestionRecord`.

### 7.4 Handler Lifecycle

1. `restoreAnswer()` — Stashes saved data into handler-private state.
2. `renderControls()` — Returns HTML for the question-specific UI.
3. `wireInteractions()` — Creates map layers, registers event handlers, applies
   restored state.
4. User interaction — Handler updates its state, calls `ctx.onAnswerChanged()`.
5. `saveAnswer()` — Reads handler state and returns a serialisable answer.
6. `cleanup()` — Removes all layers/interactions, resets state to initial.

### 7.5 Adding a New Question Type

1. Create `src/question-{code}.ts` implementing `QuestionHandler`.
2. Call `QuestionRegistry.register('{CODE}', handler)` at the end of the file.
3. Add the `<script>` tag to `src/index.html` before `questions.js`.
4. Add entries to `QUESTION_TYPE_NAMES` and `QUESTION_TYPE_HELP` in
   `question-types.ts`.
5. Add eligibility logic in `scripts/04-build-site.py` and `src/data.ts`.
6. Add a scoring function in `src/scoring.ts`.

No changes to `questions.ts`, `app.ts` or any existing handler file.


## 8. Map Viewer

`MapViewer` (in `map.ts`) manages:

- A single `ol.layer.WebGLTile` for satellite imagery with source switching
  between WMTS layers (all-tide, low-tide, infrared and derived presets).
- WebGL style expressions applying per-pixel enhancement (black/white point,
  gamma, single-band selection) via style variables.
- Eight predefined presets stored as named parameter sets.
- Per-style independent enhancement state (switching presets preserves each
  style's slider positions).
- Vector overlay layers: reef outlines, feature labels, annotation points.
- Bounding box rectangle overlay.
- Custom `tileLoadFunction` that skips tiles outside imagery extent to avoid
  CORS errors from the WMTS server.

`EnhancementControls` reads and writes the map's style variables through
the `MapViewer` API and renders slider/toggle UI.


## 9. Scoring

`Scoring` (in `scoring.ts`) implements five pure-computation functions:

| Function | Algorithm |
|----------|-----------|
| `scoreSAR` | Point-in-polygon matching; TP, FP, FN with over-marking penalty |
| `scoreL2` | Percentage of features with correct L2 classification |
| `scoreL3` | Partial credit: exact L3 = 1, correct L2 only = 0.5; confidence exact = 1, off-by-one = 0.5 |
| `scoreBPP` | Distance to nearest boundary point; bands scaled by EdgeAcc_m |
| `scoreEAE` | Ratio of user estimate to reference EdgeAcc_m; within 50% = 1, 100% = 0.5 |

Scoring functions are called by handlers (for live scoring) and by the
orchestrator's `scoreOffscreen` path (for batch scoring on Finish).


## 10. Data Pipeline

### 10.1 Candidate Generation (`02-select-training-candidates.py`)

Selects candidate reference areas from the reef features dataset using
stratified sampling (geographic region, reef type, size, difficulty). Outputs
GeoPackage files for curation in QGIS. Supports `--pool tutorial` and
`--pool test` for separate pools.

### 10.2 Site Build (`04-build-site.py`)

Reads curated GeoPackage batches from both tutorial and test input directories.
Exports:

| Output file | Content |
|-------------|---------|
| `reference-areas.json` | Location metadata (bbox, difficulty, key concept) |
| `answer-features.json` | Reef polygons with attributes per location |
| `annotation-points.json` | Map annotation markers |
| `boundary-placement-points.json` | Spawn points for BPP questions |
| `edge-accuracy-lines.json` | Reference lines for EAE questions |
| `tutorial-pool.json` | Tutorial location descriptors with eligible types |
| `test-pool.json` | Test location descriptors with eligible types |
| `geo-media-videos.json` | Video metadata for interstitial pages |

Also copies `src/index.html`, `src/css/style.css` and media assets to `docs/`.


## 11. Data Loading at Runtime

`TrainingData` (in `data.ts`) fetches and caches JSON data on demand:

- `load()` — Fetches reference areas, answer features, annotations, boundary
  placement points, edge accuracy lines. Called once on first question render.
- `loadPool(mode)` — Fetches the tutorial or test pool JSON. Called on the
  Configure screen.
- `loadVideos()` — Fetches geo-media videos. Called on first video page.

Lookup functions (`getReferenceArea`, `getAnswerFeaturesForRA`, etc.) return
data by RA_ID, enabling each question to load only the data it needs.


## 12. Deprecated Documents

The following design documents are superseded by this implementation overview:

- `05-implementation-plan.md` — Replaced entirely by this document.
- `09-design-question-sequencing.md` Section 7 ("Required Code Changes") —
  All changes described there have been implemented. The rationale sections
  (1 through 6) of that document remain valid references.
- `10-question-code-refactor.md` — The refactor has been completed. The
  document remains as a record of the design rationale but the canonical
  reference for the current architecture is Section 7 of this document.
