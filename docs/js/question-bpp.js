"use strict";
/**
 * question-bpp.ts — Boundary Point Placement question handler.
 */
const QuestionBPP = (() => {
    let _bpp = null;
    let _hintLayer = null;
    let _hintSource = null;
    let _snapLayer = null;
    let _snapSource = null;
    let _spawnPoints = [];
    let _targetFeature = null;
    let _savedPoints = null;
    let _hadPriorAnswer = false;
    let _userInteracted = false;
    function renderControls(_ctx) {
        let html = '<div class="bpp-controls">' +
            '<p>Drag the four boundary points to the closest edge of the ideal mapping of this reef. ' +
            'You will be assessed on the distance between your point and the closest edge of the mapped reef.</p> ' +
            '<p>The small black dots are randomly placed in the feature boundary to be mapped. ' +
            'Each drag point has a leash to encourage distributing them around the perimeter.</p>' +
            '<p>There are always <b>four</b> draggable points to place. Sometimes they will be off screen.</p>' +
            '<span id="bpp-status"></span>' +
            '</div>';
        return html;
    }
    function wireInteractions(ctx) {
        setupPoints(ctx);
    }
    function setupPoints(ctx) {
        var _a, _b, _c;
        if (!ctx.mapViewer || !ctx.block)
            return;
        const map = ctx.mapViewer.getMap();
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (!qRecord)
            return;
        const raId = qRecord.locationId;
        // Determine target feature first, then fetch spawn points for its FeatIdx
        _targetFeature = findTargetFeature(ctx);
        const targetFeatIdx = (_b = (_a = _targetFeature === null || _targetFeature === void 0 ? void 0 : _targetFeature.properties) === null || _a === void 0 ? void 0 : _a.FeatIdx) !== null && _b !== void 0 ? _b : 0;
        _spawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, targetFeatIdx);
        // Fallback: if no spawn points for target FeatIdx, try FeatIdx 0
        if (_spawnPoints.length === 0 && targetFeatIdx !== 0) {
            _spawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, 0);
        }
        if (_spawnPoints.length === 0) {
            const statusEl = document.getElementById('bpp-status');
            if (statusEl)
                statusEl.textContent = 'No spawn points available for this feature.';
            return;
        }
        // Use saved positions from restoreAnswer or from qRecord
        const savedPoints = _savedPoints || ((_c = qRecord.userAnswer) === null || _c === void 0 ? void 0 : _c.points);
        _hadPriorAnswer = !!(savedPoints && savedPoints.length > 0);
        _userInteracted = false;
        _bpp = BPPInteraction.create({
            map,
            spawnPoints: _spawnPoints,
            savedPoints: savedPoints || null,
            readonly: ctx.isReview,
            onChanged: () => { _userInteracted = true; ctx.onAnswerChanged(); },
        });
        // Interior hint points
        if (_targetFeature) {
            const difficulty = ctx.block.difficulty || 'medium';
            let hintCount = 4;
            if (difficulty === 'easy')
                hintCount = 6;
            else if (difficulty === 'hard')
                hintCount = 2;
            const hintPts = GeoUtils.randomPointsInPolygon(_targetFeature.geometry, hintCount);
            _hintSource = new ol.source.Vector();
            for (const pt of hintPts) {
                _hintSource.addFeature(new ol.Feature(new ol.geom.Point(pt)));
            }
            _hintLayer = new ol.layer.Vector({
                source: _hintSource,
                style: new ol.style.Style({
                    image: new ol.style.Circle({
                        radius: 2,
                        fill: new ol.style.Fill({ color: '#000' })
                    })
                })
            });
            map.addLayer(_hintLayer);
        }
        _savedPoints = null;
    }
    function findTargetFeature(ctx) {
        if (ctx.answerFeatures.length === 0)
            return null;
        if (ctx.answerFeatures.length === 1)
            return ctx.answerFeatures[0];
        // Prefer matching by ReefID from the question record
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (qRecord && qRecord.reefId) {
            const match = ctx.answerFeatures.find((f) => f.properties && f.properties.ReefID === qRecord.reefId);
            if (match)
                return match;
        }
        // Fallback: use spawn point centroid proximity
        if (_spawnPoints.length === 0)
            return ctx.answerFeatures[0];
        let sumLon = 0, sumLat = 0;
        for (const sp of _spawnPoints) {
            sumLon += sp.geometry.coordinates[0];
            sumLat += sp.geometry.coordinates[1];
        }
        const centroid = [
            sumLon / _spawnPoints.length,
            sumLat / _spawnPoints.length
        ];
        for (const feat of ctx.answerFeatures) {
            if (GeoUtils.pointInGeoJsonGeometry(centroid, feat.geometry)) {
                return feat;
            }
        }
        let bestFeat = ctx.answerFeatures[0];
        let bestDist = Infinity;
        for (const feat of ctx.answerFeatures) {
            const nearest = GeoUtils.nearestPointOnPolygonBoundary(centroid, feat.geometry);
            if (nearest.distance < bestDist) {
                bestDist = nearest.distance;
                bestFeat = feat;
            }
        }
        return bestFeat;
    }
    function showSnapLines(ctx) {
        var _a;
        if (!ctx.mapViewer)
            return;
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (!qRecord || !((_a = qRecord.userAnswer) === null || _a === void 0 ? void 0 : _a.points))
            return;
        if (!_targetFeature)
            return;
        const userPoints = qRecord.userAnswer.points;
        _snapSource = new ol.source.Vector();
        for (let i = 0; i < userPoints.length; i++) {
            const nearest = GeoUtils.nearestPointOnPolygonBoundary(userPoints[i], _targetFeature.geometry);
            const lineFeature = new ol.Feature(new ol.geom.LineString([userPoints[i], nearest.point]));
            lineFeature.set('_snapDist', Math.round(nearest.distance));
            _snapSource.addFeature(lineFeature);
            _snapSource.addFeature(new ol.Feature(new ol.geom.Point(nearest.point)));
        }
        _snapLayer = new ol.layer.Vector({
            source: _snapSource,
            style: (feature) => {
                const geom = feature.getGeometry();
                if (!geom)
                    return new ol.style.Style();
                if (geom.getType() === 'LineString') {
                    const dist = feature.get('_snapDist');
                    return new ol.style.Style({
                        stroke: new ol.style.Stroke({ color: '#ff6600', width: 2, lineDash: [6, 4] }),
                        text: new ol.style.Text({
                            text: dist != null ? dist + ' m' : '',
                            font: 'bold 12px sans-serif',
                            fill: new ol.style.Fill({ color: '#ff6600' }),
                            stroke: new ol.style.Stroke({ color: '#ffffff', width: 3 }),
                        })
                    });
                }
                return new ol.style.Style({
                    image: new ol.style.Circle({
                        radius: 5,
                        fill: new ol.style.Fill({ color: '#ff6600' }),
                        stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                    })
                });
            }
        });
        ctx.mapViewer.getMap().addLayer(_snapLayer);
    }
    function saveAnswer(_ctx) {
        const points = _bpp ? _bpp.getPoints() : [];
        // Only mark answered if the user moved a point, or there was a prior saved answer
        const answered = points.length > 0 && (_hadPriorAnswer || _userInteracted);
        return { userAnswer: { points }, answered };
    }
    function isComplete(_ctx) {
        return true; // Points are always placed (pre-spawned)
    }
    function score(ctx) {
        var _a, _b;
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const bppTarget = _targetFeature || ctx.answerFeatures[0];
        if (bppTarget) {
            const edgeAcc = ((_a = bppTarget.properties) === null || _a === void 0 ? void 0 : _a.EdgeAcc_m) || 50;
            const result = Scoring.scoreBPP(((_b = qRecord.userAnswer) === null || _b === void 0 ? void 0 : _b.points) || [], bppTarget, edgeAcc);
            return result.score;
        }
        return 0;
    }
    function scoreOffscreen(qRecord, answerFeatures) {
        var _a, _b;
        let target = answerFeatures[0];
        // Match by ReefID when multiple features exist
        if (qRecord.reefId && answerFeatures.length > 1) {
            const match = answerFeatures.find((f) => f.properties && f.properties.ReefID === qRecord.reefId);
            if (match)
                target = match;
        }
        if (target) {
            const edgeAcc = ((_a = target.properties) === null || _a === void 0 ? void 0 : _a.EdgeAcc_m) || 50;
            const result = Scoring.scoreBPP(((_b = qRecord.userAnswer) === null || _b === void 0 ? void 0 : _b.points) || [], target, edgeAcc);
            return result.score;
        }
        return 0;
    }
    function renderAnswerContent(ctx) {
        var _a, _b;
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const bppTarget = _targetFeature || ctx.answerFeatures[0];
        if (!bppTarget)
            return '';
        const edgeAcc = ((_a = bppTarget.properties) === null || _a === void 0 ? void 0 : _a.EdgeAcc_m) || 50;
        const result = Scoring.scoreBPP(((_b = qRecord.userAnswer) === null || _b === void 0 ? void 0 : _b.points) || [], bppTarget, edgeAcc);
        let html = '';
        for (const pp of result.perPoint) {
            html += `<p>Point ${pp.pointIndex + 1}: ` +
                `${Math.round(pp.distance)} m (EdgeAcc: ${pp.edgeAcc} m) \u2192 ${pp.pointScore}</p>`;
        }
        return html;
    }
    function getOverlayDefaults(isReview) {
        if (isReview)
            return { reefs: true, labels: true, annotations: true };
        return { reefs: false, labels: false, annotations: false };
    }
    function restoreAnswer(_ctx, userAnswer) {
        // Stash saved points for later use by wireInteractions/setupPoints
        _savedPoints = (userAnswer === null || userAnswer === void 0 ? void 0 : userAnswer.points) || null;
    }
    function onAnswerReveal(ctx) {
        showSnapLines(ctx);
    }
    function cleanup(map) {
        if (_bpp)
            _bpp.cleanup();
        if (_hintLayer)
            map.removeLayer(_hintLayer);
        if (_snapLayer)
            map.removeLayer(_snapLayer);
        _bpp = null;
        _hintLayer = null;
        _hintSource = null;
        _snapLayer = null;
        _snapSource = null;
        _spawnPoints = [];
        _targetFeature = null;
        _savedPoints = null;
        _hadPriorAnswer = false;
        _userInteracted = false;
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
        onAnswerReveal,
    };
})();
QuestionRegistry.register('BPP', QuestionBPP);
//# sourceMappingURL=question-bpp.js.map