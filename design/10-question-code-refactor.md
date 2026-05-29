# Design: Question Code Refactor

Temporary document. Delete after implementation is complete.

This document specifies the refactor of `src/questions.ts` from a single 1387
line monolithic module into a registry-based architecture with one file per
question type. The goal is to make adding new question types (such as the
planned Validation mode) straightforward: create one file, implement the
handler contract, register it.

## 1. Current State

`src/questions.ts` is a revealing module (`const Questions = (() => {...})()`)
containing all five question types interleaved via switch statements. Seven
internal functions dispatch on question type:

- `configureOverlayDefaults(qType, isReview)`
- `restoreUserAnswer(qType, userAnswer)`
- `renderQuestionControls(qType, isReview)`
- `wireQuestionInteractions(qType, isReview)`
- `saveAnswer()` (switch on `qType`)
- `isQuestionFullyComplete()` (switch on `qType`)
- `scoreCurrentQuestion()` (switch on `qType`)
- `renderAnswerContent(qRecord)` (switch on `qType`)
- `cleanup()` (sequential per-type teardown)

Each question type also maintains module-level state variables (e.g.
`_sarMarkers`, `_bppPointFeatures`, `_eaeRulerLayer`).

The public API consumed by `app.ts` is:

```typescript
Questions.render(mapViewer, block, questionIndex, mode, answerFeatures, isReview): void
Questions.cleanup(): void
Questions.showAnswer(): void
Questions.getAnswer(): void
Questions.finalise(): number
Questions.answerRevealed: boolean  // getter
```

## 2. Target Architecture

### 2.1 File Structure

```
src/
  question-types.ts          # Interface, registry, constants, shared helpers
  question-sar.ts            # Spot All Reefs handler
  question-l2.ts             # Classify L2 handler
  question-l3.ts             # Classify L3 + Confidence handler
  question-bpp.ts            # Boundary Point Placement handler
  question-eae.ts            # Edge Accuracy Estimation handler
  questions.ts               # Thin orchestrator (~150 lines)
```

### 2.2 Load Order (index.html)

```html
<script src="js/question-types.js"></script>
<script src="js/question-sar.js"></script>
<script src="js/question-l2.js"></script>
<script src="js/question-l3.js"></script>
<script src="js/question-bpp.js"></script>
<script src="js/question-eae.js"></script>
<script src="js/questions.js"></script>
<script src="js/app.js"></script>
```

`question-types.ts` must load before any handler file. `questions.ts` must
load after all handler files. The ordering among handler files does not matter.

### 2.3 No Bundler Constraint

The project uses `"module": "none"` in `tsconfig.json` and loads each compiled
JS file via a `<script>` tag. All modules communicate through globals. This
constraint is preserved. Each new file follows the existing revealing module
pattern.

## 3. Handler Interface

Defined in `question-types.ts`:

```typescript
/**
 * Context object passed to every handler method. Bundles the shared
 * dependencies so handlers do not need module-level mutable state for
 * these values.
 */
interface QuestionContext {
    mapViewer: MapViewer;
    block: BlockRecord;
    questionIndex: number;
    mode: string;               // 'tutorial' | 'test'
    answerFeatures: any[];      // GeoJSON features for this reference area
    isReview: boolean;
}

/**
 * Overlay visibility configuration returned by getOverlayDefaults().
 */
interface OverlayConfig {
    reefs: boolean;
    labels: boolean;
    annotations: boolean;
}

/**
 * Result of saveAnswer(). The orchestrator writes these fields into the
 * QuestionRecord.
 */
interface AnswerResult {
    userAnswer: any;
    answered: boolean;
}

/**
 * Every question type must implement this interface.
 */
interface QuestionHandler {
    /** Return HTML string for the right-panel question controls. */
    renderControls(ctx: QuestionContext): string;

    /** Wire DOM event listeners and set up map layers/interactions. */
    wireInteractions(ctx: QuestionContext): void;

    /** Read the current answer state from the DOM/map. */
    saveAnswer(ctx: QuestionContext): AnswerResult;

    /** Check whether all required fields are filled (enables Next styling). */
    isComplete(ctx: QuestionContext): boolean;

    /** Score the question. Returns a number between 0 and 1. */
    score(ctx: QuestionContext): number;

    /** Return HTML string for the answer reveal panel content. */
    renderAnswerContent(ctx: QuestionContext): string;

    /** Return default overlay visibility for this question type. */
    getOverlayDefaults(isReview: boolean): OverlayConfig;

    /** Restore a previously saved userAnswer into the handler's state. */
    restoreAnswer(ctx: QuestionContext, userAnswer: any): void;

    /** Remove all map layers and interactions added by this handler. */
    cleanup(map: any): void;
}
```

## 4. Registry

Defined in `question-types.ts`:

```typescript
const QuestionRegistry = (() => {
    const _handlers: Record<string, QuestionHandler> = {};

    function register(typeCode: string, handler: QuestionHandler): void {
        _handlers[typeCode] = handler;
    }

    function get(typeCode: string): QuestionHandler | null {
        return _handlers[typeCode] || null;
    }

    return { register, get };
})();
```

Each handler file calls `QuestionRegistry.register('SAR', { ... })` at module
load time.

## 5. Shared Helpers (in `question-types.ts`)

Move the following out of `questions.ts` into `question-types.ts` as the
`QuestionHelpers` module:

```typescript
const QuestionHelpers = (() => {
    /** Wire click-to-highlight on `.feature-card` elements. */
    function wireFeatureCardClicks(
        onSelect: (index: number) => void
    ): void { ... }

    /** Update active card CSS class based on current feature index. */
    function updateActiveCard(currentIndex: number): void { ... }

    /** Highlight the current feature on the map (fit extent, update labels). */
    function highlightFeature(
        mapViewer: MapViewer,
        answerFeatures: any[],
        index: number
    ): void { ... }

    /** Create a circular polygon approximation in EPSG:4326. */
    function createCirclePolygon(
        center: [number, number],
        radiusM: number,
        segments: number
    ): ol.geom.Polygon { ... }

    return {
        wireFeatureCardClicks,
        updateActiveCard,
        highlightFeature,
        createCirclePolygon,
    };
})();
```

## 6. Orchestrator (`questions.ts`)

The `Questions` module becomes a thin orchestrator. Its public API remains
unchanged so `app.ts` requires no modifications.

```typescript
const Questions = (() => {
    let _ctx: QuestionContext | null = null;
    let _handler: QuestionHandler | null = null;
    let _answerRevealed: boolean = false;
    let _helpVisible: boolean = false;

    function render(
        mapViewer: MapViewer,
        block: BlockRecord,
        questionIndex: number,
        mode: string,
        answerFeatures: any[],
        isReview: boolean
    ): void {
        cleanup();

        const qRecord = block.questions[questionIndex];
        if (!qRecord) return;

        _handler = QuestionRegistry.get(qRecord.questionType);
        if (!_handler) return;

        _ctx = { mapViewer, block, questionIndex, mode, answerFeatures, isReview };
        _answerRevealed = isReview;
        _helpVisible = false;

        // Restore saved answer if resuming
        if (qRecord.answered && qRecord.userAnswer) {
            _handler.restoreAnswer(_ctx, qRecord.userAnswer);
        }

        renderBottomPanel(qRecord.questionType, isReview);
        configureOverlays(isReview);

        if (isReview || (qRecord.answered && mode === 'tutorial')) {
            showAnswer();
        }

        updateNextButtonState();
    }

    function cleanup(): void {
        if (_handler && _ctx) {
            _handler.cleanup(_ctx.mapViewer.getMap());
        }
        _handler = null;
        _ctx = null;
    }

    function configureOverlays(isReview: boolean): void {
        if (!_handler || !_ctx) return;
        const config = _handler.getOverlayDefaults(isReview);
        _ctx.mapViewer.setOverlayVisible('reefs', config.reefs);
        _ctx.mapViewer.setOverlayVisible('labels', config.labels);
        _ctx.mapViewer.setOverlayVisible('annotations', config.annotations);
        syncOverlayCheckboxes(_ctx.mapViewer);
    }

    function showAnswer(): void { /* unchanged logic, delegates to _handler */ }
    function getAnswer(): void { /* calls _handler.saveAnswer, writes to qRecord */ }
    function finalise(): number { /* calls getAnswer then _handler.score */ }

    // ... help toggle, overlay checkbox sync, Next button state update
    // These remain in the orchestrator as they are framework concerns.

    return {
        render,
        cleanup,
        showAnswer,
        getAnswer,
        finalise,
        get answerRevealed() { return _answerRevealed; },
    };
})();
```

## 7. Constants

Move into `question-types.ts`:

```typescript
/** Known RB_Type_L3 values for the classification dropdown. */
const RB_TYPE_L3_OPTIONS = [ ... ];

/** L2 type options for the Classify L2 radio buttons. */
const L2_OPTIONS = ['Coral Reef', 'Rocky Reef', 'Sand Bank', 'Other'];

/** Question type display names. */
const QUESTION_TYPE_NAMES: Record<string, string> = { ... };

/** Question type help text. */
const QUESTION_TYPE_HELP: Record<string, string> = { ... };
```

These are consumed by both the orchestrator (for the header/help panel) and
by individual handlers (L2 and L3 use the option lists).

## 8. Handler Implementation Pattern

Each handler file follows this pattern (SAR shown as example):

```typescript
// question-sar.ts

const QuestionSAR: QuestionHandler = (() => {
    // Handler-private state
    let _markers: [number, number][] = [];
    let _noReefs: boolean = false;
    let _markerLayer: ol.layer.Vector | null = null;
    let _markerSource: ol.source.Vector | null = null;
    let _clickHandler: ((evt: any) => void) | null = null;
    // Callback to notify orchestrator that the answer changed
    let _onAnswerChanged: (() => void) | null = null;

    function renderControls(ctx: QuestionContext): string { ... }
    function wireInteractions(ctx: QuestionContext): void { ... }
    function saveAnswer(ctx: QuestionContext): AnswerResult { ... }
    function isComplete(ctx: QuestionContext): boolean { ... }
    function score(ctx: QuestionContext): number { ... }
    function renderAnswerContent(ctx: QuestionContext): string { ... }
    function getOverlayDefaults(isReview: boolean): OverlayConfig { ... }
    function restoreAnswer(ctx: QuestionContext, userAnswer: any): void { ... }
    function cleanup(map: any): void { ... }

    return {
        renderControls,
        wireInteractions,
        saveAnswer,
        isComplete,
        score,
        renderAnswerContent,
        getOverlayDefaults,
        restoreAnswer,
        cleanup,
    };
})();

QuestionRegistry.register('SAR', QuestionSAR);
```

### 8.1 Answer Change Notification

Handlers need to trigger the orchestrator's `updateNextButtonState()` when the
user changes their answer (clicks a radio button, places a marker, drags a
point). Two approaches:

**Option chosen: callback via context.** Add an `onAnswerChanged` callback to
the `QuestionContext`:

```typescript
interface QuestionContext {
    // ... existing fields ...
    onAnswerChanged: () => void;
}
```

The orchestrator sets this to a function that calls `saveAnswer` on the handler,
writes the result to the `QuestionRecord`, and calls `updateNextButtonState()`.
Handlers call `ctx.onAnswerChanged()` whenever user input changes.

This keeps handlers decoupled from the orchestrator's internals.

## 9. Scoring Integration

The existing `Scoring` module (`src/scoring.ts`) remains unchanged. Handlers
call into `Scoring.scoreSAR(...)`, `Scoring.scoreL2(...)` etc. directly within
their `score()` method. This preserves the separation between scoring logic
(pure computation) and question rendering (DOM/map interactions).

The handler's `score()` method is responsible for extracting the user answer
from its own state and calling the appropriate `Scoring` function:

```typescript
// Inside QuestionSAR
function score(ctx: QuestionContext): number {
    const result = Scoring.scoreSAR(_markers, ctx.answerFeatures);
    return result.score;
}
```

## 10. Per-Handler State Lifecycle

Each handler maintains its own mutable state variables (layers, sources,
interaction objects, user input state). The lifecycle is:

1. `restoreAnswer()` — called if resuming; sets handler state from saved data.
2. `wireInteractions()` — creates map layers, registers event handlers. May
   read state set by `restoreAnswer()`.
3. During the question: user actions update handler state and call
   `ctx.onAnswerChanged()`.
4. `saveAnswer()` — reads handler state and returns the serialisable answer.
5. `cleanup()` — removes all map layers and interactions, resets state to
   initial values.

Important: `cleanup()` must reset ALL handler state variables to their initial
values (null/empty). This ensures no stale state leaks between questions when
the same handler type is used for consecutive questions.

## 11. Changes to `app.ts`

None. The `Questions` module's public API is preserved exactly:

```typescript
Questions.render(mapViewer, block, index, mode, answerFeatures, isReview)
Questions.cleanup()
Questions.showAnswer()
Questions.getAnswer()
Questions.finalise()
Questions.answerRevealed
```

## 12. Changes to `index.html`

Replace:
```html
<script src="js/questions.js"></script>
```

With:
```html
<script src="js/question-types.js"></script>
<script src="js/question-sar.js"></script>
<script src="js/question-l2.js"></script>
<script src="js/question-l3.js"></script>
<script src="js/question-bpp.js"></script>
<script src="js/question-eae.js"></script>
<script src="js/questions.js"></script>
```

## 13. Migration Strategy

The refactor is mechanical and can be done in one pass:

1. Create `src/question-types.ts` with the interface, registry, constants and
   shared helpers.
2. Create each `src/question-*.ts` handler file by extracting the relevant
   functions from the current `questions.ts`.
3. Rewrite `src/questions.ts` as the thin orchestrator.
4. Update `src/index.html` script tags.
5. Compile with `npx tsc` and verify no errors.
6. Test in browser (the application behaviour must be identical).

No changes to `app.ts`, `state.ts`, `data.ts`, `scoring.ts`, `map.ts`,
`enhancement.ts` or `geo-utils.ts`.

## 14. Detailed Handler Extraction Map

This section maps the current code in `questions.ts` to the target files.

### 14.1 `question-types.ts`

| Source | Target |
|--------|--------|
| `RB_TYPE_L3_OPTIONS` constant | `RB_TYPE_L3_OPTIONS` |
| `L2_OPTIONS` constant | `L2_OPTIONS` |
| `QUESTION_TYPE_NAMES` constant | `QUESTION_TYPE_NAMES` |
| `QUESTION_TYPE_HELP` constant | `QUESTION_TYPE_HELP` |
| `wireFeatureCardClicks()` | `QuestionHelpers.wireFeatureCardClicks()` |
| `onFeatureChanged()` | `QuestionHelpers.updateActiveCard()` |
| `highlightCurrentFeature()` | `QuestionHelpers.highlightFeature()` |
| `createCirclePolygon()` | `QuestionHelpers.createCirclePolygon()` |
| Interface definitions | `QuestionHandler`, `QuestionContext`, etc. |
| Registry | `QuestionRegistry` |

### 14.2 `question-sar.ts`

| Source | Target |
|--------|--------|
| `_sarMarkers`, `_sarNoReefs`, `_sarMarkerLayer`, `_sarMarkerSource`, `_sarClickHandler` | Handler-private state |
| `renderSARControls()` | `renderControls()` |
| `wireSAR()` | `wireInteractions()` |
| `updateSARCount()` | Private helper |
| SAR case in `saveAnswer()` | `saveAnswer()` |
| SAR case in `isQuestionFullyComplete()` | `isComplete()` |
| SAR case in `scoreCurrentQuestion()` | `score()` |
| SAR case in `renderAnswerContent()` | `renderAnswerContent()` |
| SAR case in `configureOverlayDefaults()` | `getOverlayDefaults()` |
| SAR case in `restoreUserAnswer()` | `restoreAnswer()` |
| SAR cleanup in `cleanup()` | `cleanup()` |

### 14.3 `question-l2.ts`

| Source | Target |
|--------|--------|
| `renderL2Controls()` | `renderControls()` |
| `wireL2()` | `wireInteractions()` |
| `restoreL2Selection()` | Private helper called from `wireInteractions` |
| L2 case in `saveAnswer()` | `saveAnswer()` |
| L2 case in `isQuestionFullyComplete()` | `isComplete()` |
| L2 case in `scoreCurrentQuestion()` | `score()` |
| L2 case in `renderAnswerContent()` | `renderAnswerContent()` |
| L2 case in `configureOverlayDefaults()` | `getOverlayDefaults()` |

L2 has no map layers to clean up, so `cleanup()` is a no-op (resets no state).
L2 has no state to restore via `restoreAnswer()` — the DOM restoration is
handled in `wireInteractions()` by reading the saved answer from the block.

### 14.4 `question-l3.ts`

Same pattern as L2. Uses `RB_TYPE_L3_OPTIONS` and `Scoring.CONFIDENCE_LEVELS`
from shared constants.

### 14.5 `question-bpp.ts`

| Source | Target |
|--------|--------|
| All `_bpp*` state variables | Handler-private state |
| `renderBPPControls()` | `renderControls()` |
| `wireBPP()` + `setupBPPPoints()` | `wireInteractions()` |
| `findBPPTargetFeature()` | Private helper |
| `showBPPSnapLines()` | Called from `renderAnswerContent()` or as side effect of answer reveal |
| BPP case in `saveAnswer()` | `saveAnswer()` |
| BPP case in `isQuestionFullyComplete()` | `isComplete()` |
| BPP case in `scoreCurrentQuestion()` | `score()` |
| BPP case in `renderAnswerContent()` | `renderAnswerContent()` |
| BPP case in `configureOverlayDefaults()` | `getOverlayDefaults()` |
| BPP cleanup in `cleanup()` | `cleanup()` |
| `createCirclePolygon()` | Moved to `QuestionHelpers` |

BPP's `showBPPSnapLines()` draws map layers as a side effect of answer reveal.
This requires the handler to know when the answer is being shown. Add an
optional method to the interface:

```typescript
interface QuestionHandler {
    // ... existing methods ...
    /** Called when the answer is revealed. Draw any visual feedback layers. */
    onAnswerReveal?(ctx: QuestionContext): void;
}
```

The orchestrator calls `_handler.onAnswerReveal?.(ctx)` inside `showAnswer()`.

### 14.6 `question-eae.ts`

| Source | Target |
|--------|--------|
| All `_eae*` state variables | Handler-private state |
| `renderEAEControls()` | `renderControls()` |
| `wireEAE()` | `wireInteractions()` |
| `activateRuler()` | Private helper |
| EAE case in `saveAnswer()` | `saveAnswer()` |
| EAE case in `isQuestionFullyComplete()` | `isComplete()` |
| EAE case in `scoreCurrentQuestion()` | `score()` |
| EAE case in `renderAnswerContent()` | `renderAnswerContent()` |
| EAE case in `configureOverlayDefaults()` | `getOverlayDefaults()` |
| EAE cleanup in `cleanup()` | `cleanup()` |

## 15. Orchestrator Retained Responsibilities

The `questions.ts` orchestrator keeps:

- The `render()` entry point that looks up the handler and dispatches.
- `renderBottomPanel()` which generates the type header, help icon and
  wrapping `<div class="question-controls">`, then inserts the handler's
  `renderControls()` output.
- `wireHelpToggle()` — the help panel is framework chrome, not type-specific.
- `syncOverlayCheckboxes()` — reads overlay state and syncs checkbox DOM.
- `updateNextButtonState()` — calls `_handler.isComplete()` and styles the
  button.
- `showAnswer()` — triggers scoring, reveals overlays, calls
  `_handler.onAnswerReveal?.()`, renders the answer panel using
  `_handler.renderAnswerContent()`, shows commentary.
- `getAnswer()` / `finalise()` — delegates to handler's `saveAnswer()` and
  `score()`, writes results to `QuestionRecord`.

## 16. Expected File Sizes (Approximate)

| File | Lines |
|------|-------|
| `question-types.ts` | 120 |
| `question-sar.ts` | 120 |
| `question-l2.ts` | 100 |
| `question-l3.ts` | 120 |
| `question-bpp.ts` | 280 |
| `question-eae.ts` | 180 |
| `questions.ts` (orchestrator) | 180 |
| **Total** | **~1100** |

The total is slightly less than the current 1387 because duplicated switch
scaffolding is eliminated.

## 17. Future Extensibility

Adding a new question type (e.g. Validation) requires:

1. Create `src/question-val.ts` implementing `QuestionHandler`.
2. Call `QuestionRegistry.register('VAL', QuestionVAL)` at the end.
3. Add the script tag to `index.html` (before `questions.js`).
4. Add the type code to `QUESTION_TYPE_NAMES` and `QUESTION_TYPE_HELP` in
   `question-types.ts`.
5. Add eligibility logic in the build script and `data.ts`.

No changes to `questions.ts`, `app.ts` or any existing handler file.

## 18. Verification

After the refactor:

1. `npx tsc` compiles with no errors.
2. The application loads and the landing page renders.
3. Starting a tutorial session shows questions with correct controls.
4. All five question types render, accept input and score correctly.
5. Answer reveal displays correct feedback with visual overlays.
6. Navigation (Prev/Next) preserves answers across questions.
7. Resuming a session restores previously entered answers.
8. Review mode shows submitted answers alongside correct answers.
