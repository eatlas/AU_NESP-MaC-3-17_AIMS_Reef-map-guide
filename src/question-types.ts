/**
 * question-types.ts — Interface, registry, constants and shared helpers
 * for the question handler architecture.
 */

/** Known RB_Type_L3 values for the classification dropdown. */
const RB_TYPE_L3_OPTIONS = [
    'Coral Reef',
    'Coral Reef Flat',
    'Coral Reef Bank',
    'High Intertidal Coral Reef',
    'Rocky Reef',
    'Low Relief Rocky Reef',
    'Limestone Reef',
    'Paleo Coast Rocky Reef',
    'Sand Bank',
    'High Intertidal Sediment Reef',
    'Oceanic Rim Coral Reef',
    'Oceanic Platform Coral Reef',
    'Oceanic Lagoon Patch Coral Reef',
    'Other',
];

/** L2 type options for the Classify L2 radio buttons. */
const L2_OPTIONS = ['Coral Reef', 'Rocky Reef', 'Sediment'];

/** Question type display names. */
const QUESTION_TYPE_NAMES: Record<string, string> = {
    'SAR': 'Spot All Reefs',
    'L2': 'Classify L2 Type',
    'L3': 'Classify L3 + Confidence',
    'BPP': 'Boundary Point Placement',
    'EAE': 'Edge Accuracy Estimation',
    'VAL': 'Validation Assessment',
};

/** Question type help text. */
const QUESTION_TYPE_HELP: Record<string, string> = {
    'SAR': 'Click on the map to place a marker on each reef feature you can identify. ' +
        'Points inside a reef polygon score 1 (or 0.5 if multiple points hit the same reef). ' +
        'Points outside any reef are false positives. Missed reefs are false negatives.',
    'L2': 'For each feature, select its broad type: Coral Reef, Rocky Reef ' +
        'or Sediment. Score is the percentage of features correctly classified.',
    'L3': 'For each feature, select the detailed type (RB_Type_L3) and the confidence in the type classification ' +
        'for the evidence available from the satellite imagery. This is not the confidence that the feature exists, ' +
        'but rather the confidence in the accuracy of the type classification assuming the feature exists. ' +
        'Exact L3 match = 1, correct L2 but wrong L3 = 0.5. ' +
        'Type Confidence: exact = 1, off by one level = 0.5. ' +
        '<a href="https://nextcloud.eatlas.org.au/public.php/dav/files/ZbxtYci3A6WYnHc/v1-1/Reef-Boundary-Classification-v0-4.docx" ' +
        'target="_blank" rel="noopener noreferrer">Download classification scheme</a>.',
    'BPP': 'Drag the four boundary points to where you believe the true reef edge is. ' +
        'Distance to the actual boundary is scored relative to EdgeAcc_m: ' +
        '< 0.5x = 1, 0.5–2x = 0.5, > 2x = 0.',
    'EAE': 'Estimate the accuracy of the digitised edge. Use the ruler to measure the inner and outer ' +
        'plausible edge of the feature at the location where the edge has the greatest uncertainty. ' +
        'The digitised edge should be within the inner and outer plausible edge. If not, the edge accuracy is ' +
        'the distance from the worst digitisation edge and the best estimate for the true edge of the feature. ' +
        'Within 50% of reference = 1, within 100% = 0.5.',
    'VAL': 'Adjust the image styles to see the feature as clearly as possible. ' +
        'The black dots help to indicate which feature is being assessed. ' +
        'If it is not clear, use the \u2018Show Extra Points\u2019 button to better understand the existing reef extent. ' +
        'Drag the four red dots to align with the best estimate of the feature boundary. ' +
        'Use any and all additional suitable image sources (Google Earth, Queensland Globe) to improve the classification assessment. ' +
        'Record notes about features to come back to. Reefs with notes will show up in the navigation to make it easy to find them again.',
};

/**
 * Context object passed to every handler method. Bundles the shared
 * dependencies so handlers do not need module-level mutable state for
 * these values. The orchestrator creates a fresh context on each
 * Questions.render() call.
 */
interface QuestionContext {
    /** The active map viewer instance for adding/removing layers. */
    mapViewer: MapViewer;
    /** The current session block containing all question records. */
    block: BlockRecord;
    /** Index into block.questions for the current question. */
    questionIndex: number;
    /** Session mode: 'tutorial' or 'test'. */
    mode: string;
    /** GeoJSON features (reef polygons) for this reference area. */
    answerFeatures: any[];
    /** True when viewing a previously submitted answer (review mode). */
    isReview: boolean;
    /** Index of the currently highlighted feature card (mutable). */
    currentFeatureIndex: number;
    /**
     * Callback to the orchestrator. Handlers must call this whenever
     * user input changes (marker placed, radio selected, point dragged).
     * The orchestrator will call saveAnswer(), write to the QuestionRecord
     * and update the Next button state.
     */
    onAnswerChanged: () => void;
}

/**
 * Overlay visibility configuration returned by getOverlayDefaults().
 * Controls which vector layers are shown when a question first renders.
 */
interface OverlayConfig {
    /** Reef outline polygons. Hidden for SAR/BPP to avoid revealing answers. */
    reefs: boolean;
    /** Feature label text at centroids. */
    labels: boolean;
    /** Annotation point markers with commentary. */
    annotations: boolean;
}

/**
 * Result of saveAnswer(). The orchestrator writes these fields into the
 * QuestionRecord. Handlers must not write to the QuestionRecord directly.
 */
interface AnswerResult {
    /** Serialisable answer data (structure varies by question type). */
    userAnswer: any;
    /** True if the user has provided a meaningful answer. */
    answered: boolean;
}

/**
 * Every question type must implement this interface. Handlers are
 * stateless with respect to the QuestionRecord (they read/write via
 * AnswerResult and the orchestrator) but may hold their own mutable
 * state for map layers, interaction objects and intermediate UI values.
 *
 * Lifecycle: restoreAnswer → renderControls → wireInteractions →
 * (user interaction with onAnswerChanged callbacks) → saveAnswer →
 * cleanup. See design/11-implementation.md Section 7.4 for details.
 */
interface QuestionHandler {
    /** Return HTML string for the question-specific controls panel. */
    renderControls(ctx: QuestionContext): string;

    /**
     * Wire DOM event listeners and create map layers/interactions.
     * Called immediately after renderControls() output is inserted into
     * the DOM. Must apply any state set by restoreAnswer().
     */
    wireInteractions(ctx: QuestionContext): void;

    /**
     * Read the current answer state from handler-private state and/or
     * the DOM. Must be idempotent (safe to call multiple times).
     */
    saveAnswer(ctx: QuestionContext): AnswerResult;

    /**
     * Return true if all required fields are filled. Used by the
     * orchestrator to style the Next/Finish button as primary.
     */
    isComplete(ctx: QuestionContext): boolean;

    /**
     * Score the current question using live handler state and map layers.
     * Returns a normalised score between 0 and 1. Called by the
     * orchestrator on Show Answer and Finalise.
     */
    score(ctx: QuestionContext): number;

    /**
     * Score from saved data without rendering. Used for batch scoring
     * on Finish when the question was never displayed or has already
     * been cleaned up. Must not access DOM or map state.
     */
    scoreOffscreen(qRecord: QuestionRecord, answerFeatures: any[]): number;

    /** Return HTML string for the answer reveal panel content. */
    renderAnswerContent(ctx: QuestionContext): string;

    /**
     * Return default overlay visibility for this question type.
     * SAR and BPP hide overlays to avoid revealing the answer;
     * L2, L3 and EAE show outlines to aid classification.
     */
    getOverlayDefaults(isReview: boolean): OverlayConfig;

    /**
     * Restore a previously saved userAnswer into handler-private state.
     * Called before wireInteractions() when resuming a session.
     * Must not access the DOM (it has not been rendered yet).
     */
    restoreAnswer(ctx: QuestionContext, userAnswer: any): void;

    /**
     * Remove all map layers, interactions and event handlers added by
     * this handler. Must reset all handler-private state to initial
     * values so no stale state leaks between consecutive questions
     * of the same type.
     */
    cleanup(map: any): void;

    /**
     * Optional. Called when the answer is revealed (Show Answer or
     * review mode). Use for visual feedback that requires the answer
     * to be known (e.g. BPP snap lines from user points to the
     * nearest boundary).
     */
    onAnswerReveal?(ctx: QuestionContext): void;
}

/**
 * Registry for question type handlers.
 */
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

/**
 * Shared helpers used by multiple question handlers.
 */
const QuestionHelpers = (() => {
    function wireFeatureCardClicks(ctx: QuestionContext): void {
        const cards = document.querySelectorAll<HTMLElement>('.feature-card');
        cards.forEach((card) => {
            card.addEventListener('click', (e) => {
                const target = e.target as HTMLElement;
                if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'LABEL') return;
                const idx = parseInt(card.getAttribute('data-feat-idx') || '0', 10);
                ctx.currentFeatureIndex = idx;
                updateActiveCard(ctx);
                highlightFeature(ctx);
            });
        });
    }

    function updateActiveCard(ctx: QuestionContext): void {
        const cards = document.querySelectorAll<HTMLElement>('.feature-card');
        cards.forEach((card) => {
            const idx = parseInt(card.getAttribute('data-feat-idx') || '-1', 10);
            card.classList.toggle('active', idx === ctx.currentFeatureIndex);
        });
    }

    function highlightFeature(ctx: QuestionContext): void {
        if (!ctx.mapViewer || ctx.answerFeatures.length === 0) return;
        const feat = ctx.answerFeatures[ctx.currentFeatureIndex];
        if (!feat || !feat.geometry) return;

        const statusEl = document.getElementById('bpp-status');
        if (statusEl && feat.properties) {
            const typeName = feat.properties.RB_Type_L3 || '';
            statusEl.textContent = typeName ? `Feature type: ${typeName}` : '';
        }
    }

    function createCirclePolygon(center: [number, number], radiusM: number, segments: number): ol.geom.Polygon {
        const coords: [number, number][] = [];
        const degPerM = 1 / 111320;
        for (let i = 0; i <= segments; i++) {
            const angle = (2 * Math.PI * i) / segments;
            const dx = Math.sin(angle) * radiusM * degPerM;
            const dy = Math.cos(angle) * radiusM * degPerM / Math.cos(center[1] * Math.PI / 180);
            coords.push([center[0] + dx, center[1] + dy]);
        }
        return new ol.geom.Polygon([coords]);
    }

    return {
        wireFeatureCardClicks,
        updateActiveCard,
        highlightFeature,
        createCirclePolygon,
    };
})();
