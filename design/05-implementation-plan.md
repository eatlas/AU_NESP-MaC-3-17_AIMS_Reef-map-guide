# Implementation Plan

This plan breaks the web application into five phases. Each phase produces a
testable deliverable. Shared components (map viewer, enhancement controls,
overlays) are built once in Phase 1 and reused by all question types. Phase 2
builds the data preprocessing pipeline so that question implementations in
later phases are developed and tested against real reef data.

## Phase 1: Core Map Viewer and Shell - Complete

Build the reusable map viewer module and application shell. This phase produces
a working single-page application that loads WMTS imagery, applies real-time
enhancement and displays vector overlays. No question logic yet.

**Deliverables:**

1. `src/map.ts` — Reusable map viewer component (`MapViewer` class):
   - Single `ol.layer.WebGLTile` with `setSource()` switching between three
     WMTS layers (all-tide, low-tide, infrared).
   - Hardcoded EPSG:4326 tile grid (origin, resolutions, matrix IDs).
   - WebGL style expression applying black/white point, gamma, single-band
     selection via style variables. `updateStyleVariables()` for live update.
   - Eight predefined image styles (presets stored as named parameter sets).
   - Vector overlay layers: reef outlines, feature labels, annotation points.
   - Overlay toggle API (show/hide each layer independently).
   - `fitBounds(bbox)` and `resetView()` methods.
   - Bounding box rectangle overlay.

2. `src/enhancement.ts` — Enhancement controls (`EnhancementControls` class):
   - Black point, white point, gamma sliders.
   - Single-band toggle (R/G/B greyscale).
   - Reset to defaults button.
   - Reads/writes style variables on the map module.

3. `src/app.ts` — Application shell:
   - Hash-based router (`#/`, `#/q/{mode}/{length}/{difficulty}/{question-list}/{index}`,
     `#/results/{mode}/{length}/{difficulty}/{question-list}`,
     `#/review/{mode}/{length}/{difficulty}/{question-list}/{index}`,
     `#/configure/{mode}`,
     `#/video/{mode}/{length}/{difficulty}/{question-list}/{section}`).
   - Landing page (session list from localStorage, Tutorial/Test buttons).
   - Configure screen (length, difficulty).
   - Three-zone layout: left panel (style radio list, overlay toggles,
     enhancement controls), centre column (map + bottom bar), right panel
     (question controls placeholder).
   - Left panel collapse toggle.
   - Progress dots in top bar.

4. `src/css/style.css` — Layout and component styles. Source of truth;
   copied to `docs/css/style.css` by the build script.

5. `src/index.html` — Single HTML entry point loading OpenLayers from CDN.
   Contains the full landing page as static HTML (hero banner, introductory
   text, navigation buttons) with `<meta>` description and Open Graph tags
   for search engine and link preview visibility. JavaScript enhances the
   static page by injecting dynamic content (session history list) into a
   placeholder container rather than replacing it. Source of truth; copied
   to `docs/index.html` by the build script.

6. `src/state.ts` — localStorage read/write for block records and question
   records. Save on navigation and beforeunload.

7. `src/ol.d.ts` — Type declarations for the OpenLayers 10 global `ol`
   namespace (subset used by this application).

8. `tsconfig.json` — TypeScript configuration. Compiles `src/*.ts` to `docs/js/`
   with no bundler (`npx tsc`).

**Test:** Open the app, select a style, adjust sliders, toggle overlays, verify
imagery renders and enhancement updates without tile re-fetch. Navigate between
hash routes.

---

## Phase 2: Data Preprocessing Pipeline - COMPLETE

Build the Python scripts that select candidate locations, support manual
curation in QGIS and generate the JSON data files consumed by the web
application. This phase produces the same data format used in production,
eliminating the need for a separate dev-test generator.

**Deliverables:**

1. `scripts/02-select-training-candidates.py` — Candidate generation:
   - Source filtering by Dataset attribute (NW-Aus-Features_* and
     Aus-Trop-Reef-Features_* only).
   - Geographic stratification: round-robin across 15 stratification regions.
   - Stratified sampling across RB_Type_L3 (square-root-normalised class
     distribution), Attachment, size bins and difficulty.
   - Combination feature detection (touching features of different types).
   - No-reef location generation (rejection sampling with coastline and reef
     buffer mask; land overlap ≤ 50%).
   - Batch output (50 candidates per batch) to
     `working/candidates-{pool}/{NN}-areas.gpkg`.
   - Deterministic seeds per batch for reproducibility.

2. `scripts/04-build-site.py` — Data build:
   - Reads all `data/{version}/in/reference-areas/*.gpkg` (Enabled=True
     locations only).
   - Spatial join against stratification regions for RegionName.
   - Extracts answer features by bounding box intersection with the reef
     dataset. All original attributes retained, RA_ID added.
   - Computes derived fields: NumFeatures, effective width.
   - Exports boundary placement spawn points from the curated GeoPackage
     (generated by `scripts/02-select-training-candidates.py`; not
     regenerated here). Filters to FeatIdx 0 and enabled areas only.
   - Outputs GeoJSON data files: `reference-areas.json`, `answer-features.json`,
     `annotation-points.json`, `edge-accuracy-lines.json`,
     `boundary-placement-points.json`.
   - Generates KeyConcepts CSV for QGIS value map.
   - Does not yet handle website packaging, video export, question
     sequencing or tutorial/test pool separation (deferred to Phase 3).

3. First curated batch:
   - Run `scripts/02-select-training-candidates.py` to produce batch 01.
   - Manually curate 10 to 15 locations in QGIS covering the range needed
     for question development:
     - 2 to 3 no-reef bounding boxes.
     - 2 to 3 single-feature locations (coral reef, rocky reef, sand bank).
     - 2 to 3 multi-feature locations (2 to 5 features per box).
     - 1 to 2 locations with EdgeAcc_m populated for boundary placement and
       edge accuracy questions.
     - 1 to 2 combination locations (adjacent features of different types).
   - Copy curated batch to `data/{version}/in/reference-areas/01-areas.gpkg`.
   - Run `scripts/04-build-site.py` to produce JSON output.

4. Wire data into the application:
   - `src/app.ts` loads JSON from a configurable data path.
   - During development the path points to the build output directory.

**Test:** Run both scripts end-to-end. Load the generated JSON in the web
application. Confirm the map navigates to each bounding box, overlays render
reef polygons, feature labels appear at centroids and annotation points display.
Verify in QGIS that selected locations show suitable reef features at
reasonable zoom levels.

---

## Phase 3: All Question Types, Question Sequencing and Session Management - COMPLETE

Build the complete question-answering experience: all five question types,
URL-hash-based question sequencing, session persistence and results review.
This phase combines the question type work from the original Phases 3 and 4
and the question sequencing work from the original Phase 5. Video pages are
deferred to Phase 4. See `09-design-question-sequencing.md` for the detailed
specification of the URL-hash sequencing approach and tutorial/test pool
separation.

**Deliverables:**

1. `scripts/04-build-site.py` extensions:
   - Reads from separate tutorial and test input directories:
     `data/{version}/in/reference-areas-tutorial/` and
     `data/{version}/in/reference-areas-test/`.
   - Computes eligible question types for each location using the filtering
     rules in `02-design-reef-map-guide.md` Section 7.1.
   - Exports pool metadata to `docs/data/tutorial-pool.json` and
     `docs/data/test-pool.json`. Each entry lists the RA_ID, Difficulty,
     KeyConcept and the list of eligible question types for that location.

2. `src/questions.ts` — Question framework:
   - Decodes the question sequence from the URL hash (see
     `09-design-question-sequencing.md` for URL format).
   - Renders question-specific controls into the right panel.
   - Feature cards (all-at-once display for L2/L3; click card to highlight
     on map). Multi-feature navigation arrows retained for EAE only.
   - **Per-question mapState save.** On navigation and answer submission,
     saves centre coordinates, zoom level and active style to
     `QuestionRecord.mapState`. Required for review mode to restore the map
     to the state it was in at submission time. (Note: `QuestionRecord.mapState`
     exists in `state.ts` but is not yet populated — this is the phase where
     it must be wired up.)
   - Show Answer button (tutorial mode).
   - Finish Test button (test mode).
   - Question type help overlay.

3. `src/scoring.ts` — Scoring engine:
   - Spot All Reefs: TP, FP, FN with over-marking penalty.
   - Classify L2: percentage correct.
   - Classify L3 + Confidence: partial credit for L2 match; conf exact/off-by-one.
   - Boundary Point Placement: distance bands scaled by EdgeAcc_m.
   - Edge Accuracy Estimation: within 50% = 1, within 100% = 0.5, beyond = 0.

4. `src/geo-utils.ts` — Shared geospatial utilities:
   - Point-in-polygon (ray casting).
   - Haversine distance.
   - Nearest point on polyline (segment projection).

5. All five question types (each as a self-contained renderer and scorer):
   - **Spot All Reefs.** Click-to-place markers (deletable, not draggable).
     Reef boundary and label overlays hidden by default; revealed on answer.
   - **Classify L2.** All features as stacked cards, four radio buttons each.
   - **Classify L3 + Confidence.** All features as stacked cards, dropdown
     + radio buttons each.
   - **Boundary Point Placement.** Loads spawn points from
     `boundary-placement-points.json`. Four draggable points
     (`ol.interaction.Translate` with leash clamping). Interior hint points
     (rejection-sampled in browser; Easy = 6, Medium = 4, Hard = 2). Leash
     circle (dashed stroke, visible during drag only). Feature classification
     label in status panel. Single-band toggle must be disabled when a
     per-channel (Local contrast) preset is active (see `known-bugs.md`).
   - **Edge Accuracy Estimation.** Ruler tool (click-click geodesic
     measurement with rubber-band line). Numeric input field.

6. `src/app.ts` — Session creation:
   - On Start, draw questions from the tutorial or test pool for the chosen
     length and difficulty using KeyConcept diversity enforcement.
   - Encode the question list in the URL hash (see
     `09-design-question-sequencing.md`).
   - Navigate to the encoded URL.

7. `src/state.ts` — URL-based session persistence:
   - Session key is derived from the encoded question list URL fragment.
   - `generateSeed()` and `parseSeed()` are removed.
   - `encodeQuestionList()` and `decodeQuestionList()` handle the URL-hash
     encoding of question sequences.
   - `QuestionRecord` stores per-question `mapState` (centre, zoom, style).

8. Results summary screen:
   - Per-type score breakdown. Scrollable question list.
   - Copy Summary (markdown). Review All link.

9. Review mode:
   - Restores per-question `mapState` (centre, zoom, active style) from the
     saved snapshot. Shows submitted answer, correct answer, commentary.

**Test:** Complete a Short and Long session in both Tutorial and Test modes for
each difficulty level. Verify all five question types render, score and reveal
answers correctly. Verify session resume, review mode and map state restoration.

---

## Phase 4: Video Pages, Final Build Pipeline and Polish

Add video pages, complete the build pipeline and apply final UI polish.

**Deliverables:**

1. `scripts/04-build-site.py` extensions:
   - Copies all static assets from `src/` to `docs/`: `index.html`,
     `css/style.css`, `.nojekyll`.
   - Copies media assets (hero banner images) from `data/{version}/media/`
     to `docs/media/`.
   - Exports geo-media videos to GeoJSON (HabitatRef=1, MediaType=Video).
   - Together with TypeScript compilation (`npx tsc` outputs to `docs/js/`)
     and JSON data generation, the `docs/` directory is entirely a build
     output that can be deleted and fully regenerated.

2. Video page (`#/video/{mode}/{length}/{difficulty}/{question-list}/{section}`):
   - Split layout: map (left) and YouTube iframe (right).
   - Three-ratio divider (25/75, 50/50, 75/25) with arrow buttons.
   - Location polygon highlight on map.
   - Bottom strip: title, description, category, attribution, Continue button.
   - Continue advances to the first question of the next section (not a raw
     section index — requires mapping section number to question index).
   - Video selected deterministically from the geo-media dataset filtered to
     HabitatRef=1, MediaType=Video.

3. Final polish:
   - Gamification: progress dots grouped by section, score flash animation,
     per-type Perfect badge on results.
   - Session history on landing page (progress bars, delete with confirm).
   - Enhancement state persistence across questions and snapshot on navigate.

**Test:** Run the full pipeline from multiple curated batches. Open the
generated site, complete a short Tutorial (including video pages) and a short
Test. Verify question diversity, video pages, scoring and session persistence
end-to-end.
