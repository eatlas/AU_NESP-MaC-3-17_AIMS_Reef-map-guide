"use strict";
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
const QUESTION_TYPE_NAMES = {
    'SAR': 'Spot All Reefs',
    'L2': 'Classify L2 Type',
    'L3': 'Classify L3 + Confidence',
    'BPP': 'Boundary Point Placement',
    'EAE': 'Edge Accuracy Estimation',
    'VAL': 'Validation Assessment',
};
/** Question type help text. */
const QUESTION_TYPE_HELP = {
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
 * Registry for question type handlers.
 */
const QuestionRegistry = (() => {
    const _handlers = {};
    function register(typeCode, handler) {
        _handlers[typeCode] = handler;
    }
    function get(typeCode) {
        return _handlers[typeCode] || null;
    }
    return { register, get };
})();
/**
 * Shared helpers used by multiple question handlers.
 */
const QuestionHelpers = (() => {
    function wireFeatureCardClicks(ctx) {
        const cards = document.querySelectorAll('.feature-card');
        cards.forEach((card) => {
            card.addEventListener('click', (e) => {
                const target = e.target;
                if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'LABEL')
                    return;
                const idx = parseInt(card.getAttribute('data-feat-idx') || '0', 10);
                ctx.currentFeatureIndex = idx;
                updateActiveCard(ctx);
                highlightFeature(ctx);
            });
        });
    }
    function updateActiveCard(ctx) {
        const cards = document.querySelectorAll('.feature-card');
        cards.forEach((card) => {
            const idx = parseInt(card.getAttribute('data-feat-idx') || '-1', 10);
            card.classList.toggle('active', idx === ctx.currentFeatureIndex);
        });
    }
    function highlightFeature(ctx) {
        if (!ctx.mapViewer || ctx.answerFeatures.length === 0)
            return;
        const feat = ctx.answerFeatures[ctx.currentFeatureIndex];
        if (!feat || !feat.geometry)
            return;
        const statusEl = document.getElementById('bpp-status');
        if (statusEl && feat.properties) {
            const typeName = feat.properties.RB_Type_L3 || '';
            statusEl.textContent = typeName ? `Feature type: ${typeName}` : '';
        }
    }
    function createCirclePolygon(center, radiusM, segments) {
        const coords = [];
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
//# sourceMappingURL=question-types.js.map