"use strict";
/**
 * question-eae.ts — Edge Accuracy Estimation question handler.
 */
const QuestionEAE = (() => {
    let _rulerLayer = null;
    let _rulerSource = null;
    let _clickPoints = [];
    let _clickHandler = null;
    let _moveHandler = null;
    let _measuredDistance = null;
    function renderControls(ctx) {
        const total = ctx.answerFeatures.length;
        if (total === 0)
            return '<p>No features at this location.</p>';
        const disabled = ctx.isReview ? ' disabled' : '';
        let html = '<div class="eae-toolbar">' +
            `<button id="eae-ruler-btn" class="btn-small"${disabled}>Ruler Tool</button>` +
            `<span id="eae-ruler-distance"></span>` +
            '</div>';
        html += '<div class="feature-cards">';
        for (let i = 0; i < total; i++) {
            const activeClass = i === ctx.currentFeatureIndex ? ' active' : '';
            html += `<div class="feature-card${activeClass}" data-feat-idx="${i}">`;
            html += `<div class="feature-card-header">Feature ${i + 1}</div>`;
            html += '<div class="eae-card-controls">';
            html += `<label>Edge accuracy (m): <input type="number" id="eae-estimate-${i}" min="0" step="10" class="eae-input"${disabled}></label>`;
            html += '</div>';
            html += '</div>';
        }
        html += '</div>';
        return html;
    }
    function wireInteractions(ctx) {
        QuestionHelpers.wireFeatureCardClicks(ctx);
        QuestionHelpers.highlightFeature(ctx);
        // Restore saved answers
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (qRecord && qRecord.userAnswer) {
            const answers = qRecord.userAnswer;
            for (let i = 0; i < ctx.answerFeatures.length; i++) {
                const entry = answers[i];
                const est = document.getElementById(`eae-estimate-${i}`);
                if (est && entry && entry.estimate != null) {
                    est.value = String(entry.estimate);
                }
            }
            const lastEntry = answers[0];
            if (lastEntry && lastEntry.rulerDistance != null) {
                _measuredDistance = lastEntry.rulerDistance;
                const distEl = document.getElementById('eae-ruler-distance');
                if (distEl)
                    distEl.textContent = Math.round(_measuredDistance) + ' m';
            }
        }
        if (ctx.isReview)
            return;
        // Ruler layer
        _rulerSource = new ol.source.Vector();
        _rulerLayer = new ol.layer.Vector({
            source: _rulerSource,
            style: new ol.style.Style({
                stroke: new ol.style.Stroke({ color: '#ff0000', width: 2 }),
                image: new ol.style.Circle({
                    radius: 4,
                    fill: new ol.style.Fill({ color: '#ff0000' })
                })
            })
        });
        ctx.mapViewer.getMap().addLayer(_rulerLayer);
        const rulerBtn = document.getElementById('eae-ruler-btn');
        if (rulerBtn) {
            rulerBtn.addEventListener('click', () => {
                activateRuler(ctx);
            });
        }
        // Wire change events on estimate inputs
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const estInput = document.getElementById(`eae-estimate-${i}`);
            if (estInput) {
                estInput.addEventListener('change', () => ctx.onAnswerChanged());
            }
        }
    }
    function activateRuler(ctx) {
        if (!ctx.mapViewer)
            return;
        _clickPoints = [];
        _rulerSource.clear();
        _measuredDistance = null;
        const distEl = document.getElementById('eae-ruler-distance');
        if (distEl)
            distEl.textContent = 'Click two points on the map...';
        const map = ctx.mapViewer.getMap();
        if (_clickHandler)
            map.un('click', _clickHandler);
        if (_moveHandler)
            map.un('pointermove', _moveHandler);
        _clickHandler = (evt) => {
            const coord = evt.coordinate;
            _clickPoints.push(coord);
            _rulerSource.addFeature(new ol.Feature(new ol.geom.Point(coord)));
            if (_clickPoints.length === 2) {
                const dist = GeoUtils.haversineDistance(_clickPoints[0], _clickPoints[1]);
                _measuredDistance = dist;
                if (distEl)
                    distEl.textContent = Math.round(dist) + ' m';
                const lineCoords = [_clickPoints[0], _clickPoints[1]];
                const lineGeom = new ol.geom.LineString(lineCoords);
                _rulerSource.addFeature(new ol.Feature(lineGeom));
                map.un('click', _clickHandler);
                if (_moveHandler)
                    map.un('pointermove', _moveHandler);
                _clickHandler = null;
                _moveHandler = null;
                ctx.onAnswerChanged();
            }
        };
        map.on('click', _clickHandler);
        let rubberBandFeature = null;
        _moveHandler = (evt) => {
            if (_clickPoints.length === 1) {
                const coord = evt.coordinate;
                if (rubberBandFeature) {
                    _rulerSource.removeFeature(rubberBandFeature);
                }
                const lineGeom = new ol.geom.LineString([_clickPoints[0], coord]);
                rubberBandFeature = new ol.Feature(lineGeom);
                _rulerSource.addFeature(rubberBandFeature);
                const tempDist = GeoUtils.haversineDistance(_clickPoints[0], coord);
                if (distEl)
                    distEl.textContent = Math.round(tempDist) + ' m (click to finish)';
            }
        };
        map.on('pointermove', _moveHandler);
    }
    function saveAnswer(ctx) {
        const answers = {};
        let anyAnswered = false;
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const estInput = document.getElementById(`eae-estimate-${i}`);
            const estimate = estInput ? parseFloat(estInput.value) : NaN;
            answers[i] = {
                estimate: !isNaN(estimate) ? estimate : null,
                rulerDistance: _measuredDistance,
            };
            if (!isNaN(estimate))
                anyAnswered = true;
        }
        return { userAnswer: answers, answered: anyAnswered };
    }
    function isComplete(ctx) {
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const estInput = document.getElementById(`eae-estimate-${i}`);
            const val = estInput ? parseFloat(estInput.value) : NaN;
            if (isNaN(val))
                return false;
        }
        return ctx.answerFeatures.length > 0;
    }
    function score(ctx) {
        var _a, _b;
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const eaeAnswers = qRecord.userAnswer || {};
        let eaeTotal = 0;
        let eaeCount = 0;
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const feat = ctx.answerFeatures[i];
            const refValue = ((_a = feat === null || feat === void 0 ? void 0 : feat.properties) === null || _a === void 0 ? void 0 : _a.EdgeAcc_m) || 50;
            const entry = eaeAnswers[i];
            const estimate = (_b = entry === null || entry === void 0 ? void 0 : entry.estimate) !== null && _b !== void 0 ? _b : 0;
            const result = Scoring.scoreEAE(estimate, refValue);
            eaeTotal += result.score;
            eaeCount++;
        }
        return eaeCount > 0 ? eaeTotal / eaeCount : 0;
    }
    function scoreOffscreen(qRecord, answerFeatures) {
        var _a, _b;
        const eaeAnswers = qRecord.userAnswer || {};
        let eaeTotal = 0;
        let eaeCount = 0;
        for (let i = 0; i < answerFeatures.length; i++) {
            const feat = answerFeatures[i];
            const refValue = ((_a = feat === null || feat === void 0 ? void 0 : feat.properties) === null || _a === void 0 ? void 0 : _a.EdgeAcc_m) || 50;
            const entry = eaeAnswers[i];
            const estimate = (_b = entry === null || entry === void 0 ? void 0 : entry.estimate) !== null && _b !== void 0 ? _b : 0;
            const result = Scoring.scoreEAE(estimate, refValue);
            eaeTotal += result.score;
            eaeCount++;
        }
        return eaeCount > 0 ? eaeTotal / eaeCount : 0;
    }
    function renderAnswerContent(ctx) {
        var _a;
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const eaeAnswers = qRecord.userAnswer || {};
        let html = '';
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const feat = ctx.answerFeatures[i];
            const refValue = ((_a = feat === null || feat === void 0 ? void 0 : feat.properties) === null || _a === void 0 ? void 0 : _a.EdgeAcc_m) || 50;
            const entry = eaeAnswers[i];
            const userEst = entry === null || entry === void 0 ? void 0 : entry.estimate;
            const result = Scoring.scoreEAE(userEst !== null && userEst !== void 0 ? userEst : 0, refValue);
            const mark = result.score >= 1 ? '\u2714' : result.score >= 0.5 ? '~' : '\u2718';
            html += `<p>${mark} Feature ${i + 1}: ` +
                `${userEst !== null && userEst !== void 0 ? userEst : '\u2014'} m (reference: ${refValue} m)</p>`;
        }
        return html;
    }
    function getOverlayDefaults(isReview) {
        if (isReview)
            return { reefs: true, labels: true, annotations: true };
        return { reefs: true, labels: true, annotations: false };
    }
    function restoreAnswer(_ctx, _userAnswer) {
        // EAE restoration is handled in wireInteractions
    }
    function cleanup(map) {
        if (_rulerLayer)
            map.removeLayer(_rulerLayer);
        if (_clickHandler)
            map.un('click', _clickHandler);
        if (_moveHandler)
            map.un('pointermove', _moveHandler);
        _rulerLayer = null;
        _rulerSource = null;
        _clickPoints = [];
        _clickHandler = null;
        _moveHandler = null;
        _measuredDistance = null;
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
QuestionRegistry.register('EAE', QuestionEAE);
//# sourceMappingURL=question-eae.js.map