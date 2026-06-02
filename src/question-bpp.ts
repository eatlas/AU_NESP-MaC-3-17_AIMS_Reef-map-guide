/**
 * question-bpp.ts — Boundary Point Placement question handler.
 */

const QuestionBPP: QuestionHandler = (() => {
    let _bpp: ReturnType<typeof BPPInteraction.create> | null = null;
    let _hintLayer: ol.layer.Vector | null = null;
    let _hintSource: ol.source.Vector | null = null;
    let _snapLayer: ol.layer.Vector | null = null;
    let _snapSource: ol.source.Vector | null = null;
    let _spawnPoints: any[] = [];
    let _targetFeature: any | null = null;
    let _savedPoints: [number, number][] | null = null;
    let _hadPriorAnswer: boolean = false;
    let _userInteracted: boolean = false;

    function renderControls(_ctx: QuestionContext): string {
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

    function wireInteractions(ctx: QuestionContext): void {
        setupPoints(ctx);
    }

    function setupPoints(ctx: QuestionContext): void {
        if (!ctx.mapViewer || !ctx.block) return;
        const map = ctx.mapViewer.getMap();
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (!qRecord) return;
        const raId = qRecord.locationId;

        // Determine target feature first, then fetch spawn points for its FeatIdx
        _targetFeature = findTargetFeature(ctx);
        const targetFeatIdx = _targetFeature?.properties?.FeatIdx ?? 0;
        _spawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, targetFeatIdx);
        // Fallback: if no spawn points for target FeatIdx, try FeatIdx 0
        if (_spawnPoints.length === 0 && targetFeatIdx !== 0) {
            _spawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, 0);
        }

        if (_spawnPoints.length === 0) {
            const statusEl = document.getElementById('bpp-status');
            if (statusEl) statusEl.textContent = 'No spawn points available for this feature.';
            return;
        }

        // Use saved positions from restoreAnswer or from qRecord
        const savedPoints = _savedPoints || (qRecord.userAnswer?.points as [number, number][] | undefined);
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
            if (difficulty === 'easy') hintCount = 6;
            else if (difficulty === 'hard') hintCount = 2;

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

    function findTargetFeature(ctx: QuestionContext): any {
        if (ctx.answerFeatures.length === 0) return null;
        if (ctx.answerFeatures.length === 1) return ctx.answerFeatures[0];

        // Prefer matching by ReefID from the question record
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (qRecord && qRecord.reefId) {
            const match = ctx.answerFeatures.find(
                (f: any) => f.properties && f.properties.ReefID === qRecord.reefId
            );
            if (match) return match;
        }

        // Fallback: use spawn point centroid proximity
        if (_spawnPoints.length === 0) return ctx.answerFeatures[0];

        let sumLon = 0, sumLat = 0;
        for (const sp of _spawnPoints) {
            sumLon += sp.geometry.coordinates[0];
            sumLat += sp.geometry.coordinates[1];
        }
        const centroid: [number, number] = [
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

    function showSnapLines(ctx: QuestionContext): void {
        if (!ctx.mapViewer) return;
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (!qRecord || !qRecord.userAnswer?.points) return;

        if (!_targetFeature) return;

        const userPoints = qRecord.userAnswer.points as [number, number][];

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
            style: (feature: ol.Feature) => {
                const geom = feature.getGeometry();
                if (!geom) return new ol.style.Style();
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

    function saveAnswer(_ctx: QuestionContext): AnswerResult {
        const points: [number, number][] = _bpp ? _bpp.getPoints() : [];
        // Only mark answered if the user moved a point, or there was a prior saved answer
        const answered = points.length > 0 && (_hadPriorAnswer || _userInteracted);
        return { userAnswer: { points }, answered };
    }

    function isComplete(_ctx: QuestionContext): boolean {
        return true; // Points are always placed (pre-spawned)
    }

    function score(ctx: QuestionContext): number {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const bppTarget = _targetFeature || ctx.answerFeatures[0];
        if (bppTarget) {
            const edgeAcc = bppTarget.properties?.EdgeAcc_m || 50;
            const result = Scoring.scoreBPP(
                qRecord.userAnswer?.points || [],
                bppTarget,
                edgeAcc
            );
            return result.score;
        }
        return 0;
    }

    function scoreOffscreen(qRecord: QuestionRecord, answerFeatures: any[]): number {
        let target = answerFeatures[0];
        // Match by ReefID when multiple features exist
        if (qRecord.reefId && answerFeatures.length > 1) {
            const match = answerFeatures.find(
                (f: any) => f.properties && f.properties.ReefID === qRecord.reefId
            );
            if (match) target = match;
        }
        if (target) {
            const edgeAcc = target.properties?.EdgeAcc_m || 50;
            const result = Scoring.scoreBPP(qRecord.userAnswer?.points || [], target, edgeAcc);
            return result.score;
        }
        return 0;
    }

    function renderAnswerContent(ctx: QuestionContext): string {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const bppTarget = _targetFeature || ctx.answerFeatures[0];
        if (!bppTarget) return '';
        const edgeAcc = bppTarget.properties?.EdgeAcc_m || 50;
        const result = Scoring.scoreBPP(
            qRecord.userAnswer?.points || [],
            bppTarget,
            edgeAcc
        );
        let html = '';
        for (const pp of result.perPoint) {
            html += `<p>Point ${pp.pointIndex + 1}: ` +
                `${Math.round(pp.distance)} m (EdgeAcc: ${pp.edgeAcc} m) \u2192 ${pp.pointScore}</p>`;
        }
        return html;
    }

    function getOverlayDefaults(isReview: boolean): OverlayConfig {
        if (isReview) return { reefs: true, labels: true, annotations: true };
        return { reefs: false, labels: false, annotations: false };
    }

    function restoreAnswer(_ctx: QuestionContext, userAnswer: any): void {
        // Stash saved points for later use by wireInteractions/setupPoints
        _savedPoints = userAnswer?.points || null;
    }

    function onAnswerReveal(ctx: QuestionContext): void {
        showSnapLines(ctx);
    }

    function cleanup(map: any): void {
        if (_bpp) _bpp.cleanup();
        if (_hintLayer) map.removeLayer(_hintLayer);
        if (_snapLayer) map.removeLayer(_snapLayer);
        _bpp = null;
        _hintLayer = null; _hintSource = null;
        _snapLayer = null; _snapSource = null;
        _spawnPoints = [];
        _targetFeature = null; _savedPoints = null;
        _hadPriorAnswer = false; _userInteracted = false;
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
