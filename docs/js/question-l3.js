"use strict";
/**
 * question-l3.ts — Classify L3 + Confidence question handler.
 */
const QuestionL3 = (() => {
    function renderControls(ctx) {
        const total = ctx.answerFeatures.length;
        if (total === 0)
            return '<p>No features at this location.</p>';
        const disabled = ctx.isReview ? ' disabled' : '';
        let html = '<div class="feature-cards">';
        for (let i = 0; i < total; i++) {
            const activeClass = i === ctx.currentFeatureIndex ? ' active' : '';
            html += `<div class="feature-card${activeClass}" data-feat-idx="${i}">`;
            html += `<div class="feature-card-header">Feature ${i + 1}</div>`;
            html += '<div class="l3-controls">';
            html += `<label>Type: <select id="l3-type-${i}"${disabled}>`;
            html += '<option value="">— Select —</option>';
            for (const opt of RB_TYPE_L3_OPTIONS) {
                html += `<option value="${opt}">${opt}</option>`;
            }
            html += '</select></label>';
            html += `<div class="conf-radios"><span>Type Confidence:</span>`;
            for (const level of Scoring.CONFIDENCE_LEVELS) {
                html += `<label><input type="radio" name="l3-conf-${i}" value="${level}"${disabled}> ${level}</label>`;
            }
            html += '</div>';
            html += '</div>';
            html += '</div>';
        }
        html += '</div>';
        return html;
    }
    function wireInteractions(ctx) {
        QuestionHelpers.wireFeatureCardClicks(ctx);
        if (!ctx.isReview) {
            for (let i = 0; i < ctx.answerFeatures.length; i++) {
                const select = document.getElementById(`l3-type-${i}`);
                if (select) {
                    select.addEventListener('change', () => ctx.onAnswerChanged());
                }
                const radios = document.querySelectorAll(`input[name="l3-conf-${i}"]`);
                radios.forEach(radio => {
                    radio.addEventListener('change', () => ctx.onAnswerChanged());
                });
            }
        }
        restoreSelection(ctx);
        QuestionHelpers.highlightFeature(ctx);
    }
    function restoreSelection(ctx) {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (!qRecord || !qRecord.userAnswer)
            return;
        const answers = qRecord.userAnswer;
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const current = answers[i];
            const select = document.getElementById(`l3-type-${i}`);
            if (current && select) {
                select.value = current.type || '';
            }
            const radios = document.querySelectorAll(`input[name="l3-conf-${i}"]`);
            radios.forEach(r => {
                r.checked = current ? r.value === current.confidence : false;
            });
        }
    }
    function saveAnswer(ctx) {
        const answers = {};
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const typeSelect = document.getElementById(`l3-type-${i}`);
            const confRadio = document.querySelector(`input[name="l3-conf-${i}"]:checked`);
            answers[i] = {
                type: typeSelect ? typeSelect.value : '',
                confidence: confRadio ? confRadio.value : '',
            };
        }
        let anyAnswered = false;
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            if (answers[i] && (answers[i].type || answers[i].confidence)) {
                anyAnswered = true;
                break;
            }
        }
        return { userAnswer: answers, answered: anyAnswered };
    }
    function isComplete(ctx) {
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const typeSelect = document.getElementById(`l3-type-${i}`);
            const confRadio = document.querySelector(`input[name="l3-conf-${i}"]:checked`);
            if (!typeSelect || !typeSelect.value || !confRadio)
                return false;
        }
        return ctx.answerFeatures.length > 0;
    }
    function score(ctx) {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const result = Scoring.scoreL3(qRecord.userAnswer, ctx.answerFeatures);
        return result.score;
    }
    function scoreOffscreen(qRecord, answerFeatures) {
        const result = Scoring.scoreL3(qRecord.userAnswer || {}, answerFeatures);
        return result.score;
    }
    function renderAnswerContent(ctx) {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const result = Scoring.scoreL3(qRecord.userAnswer || {}, ctx.answerFeatures);
        let html = '';
        for (const pf of result.perFeature) {
            html += `<p>Feature ${pf.featureIndex + 1}: ` +
                `Type: ${pf.userType || '\u2014'} \u2192 ${pf.expectedType} (${pf.typeScore}) | ` +
                `Type Confidence: ${pf.userConf || '\u2014'} \u2192 ${pf.expectedConf} (${pf.confScore})</p>`;
        }
        return html;
    }
    function getOverlayDefaults(isReview) {
        if (isReview)
            return { reefs: true, labels: true, annotations: true };
        return { reefs: true, labels: true, annotations: false };
    }
    function restoreAnswer(_ctx, _userAnswer) {
        // L3 restoration is handled in wireInteractions via restoreSelection
    }
    function cleanup(_map) {
        // L3 has no map layers to clean up
    }
    return {
        renderControls,
        wireInteractions,
        saveAnswer,
        isComplete,
        score,
        scoreOffscreen,
        renderAnswerContent,
        getOverlayDefaults,
        restoreAnswer,
        cleanup,
    };
})();
QuestionRegistry.register('L3', QuestionL3);
//# sourceMappingURL=question-l3.js.map