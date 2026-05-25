/**
 * question-bpp.ts — Boundary Point Placement question handler.
 */

const QuestionBPP: QuestionHandler = (() => {
    let _pointFeatures: ol.Feature[] = [];
    let _pointLayer: ol.layer.Vector | null = null;
    let _pointSource: ol.source.Vector | null = null;
    let _hintLayer: ol.layer.Vector | null = null;
    let _hintSource: ol.source.Vector | null = null;
    let _leashLayer: ol.layer.Vector | null = null;
    let _leashSource: ol.source.Vector | null = null;
    let _snapLayer: ol.layer.Vector | null = null;
    let _snapSource: ol.source.Vector | null = null;
    let _translate: any | null = null;
    let _spawnPoints: any[] = [];
    let _targetFeature: any | null = null;
    let _savedPoints: [number, number][] | null = null;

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

        _spawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, 0);

        if (_spawnPoints.length === 0) {
            const statusEl = document.getElementById('bpp-status');
            if (statusEl) statusEl.textContent = 'No spawn points available for this feature.';
            return;
        }

        _targetFeature = findTargetFeature(ctx);

        _pointSource = new ol.source.Vector();
        _pointFeatures = [];

        // Use saved positions from restoreAnswer or from qRecord
        const savedPoints = _savedPoints || (qRecord.userAnswer?.points as [number, number][] | undefined);

        for (let i = 0; i < _spawnPoints.length; i++) {
            const sp = _spawnPoints[i];
            const coords = savedPoints && savedPoints[i]
                ? savedPoints[i]
                : sp.geometry.coordinates as [number, number];
            const feat = new ol.Feature(new ol.geom.Point(coords));
            feat.set('_bppIdx', i);
            _pointFeatures.push(feat);
            _pointSource.addFeature(feat);
        }

        _pointLayer = new ol.layer.Vector({
            source: _pointSource,
            style: new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 7,
                    fill: new ol.style.Fill({ color: 'rgba(255, 0, 0, 0.8)' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                })
            })
        });
        map.addLayer(_pointLayer);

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
                        radius: 3,
                        fill: new ol.style.Fill({ color: '#000' })
                    })
                })
            });
            map.addLayer(_hintLayer);
        }

        // Leash circle layer
        _leashSource = new ol.source.Vector();
        _leashLayer = new ol.layer.Vector({
            source: _leashSource,
            style: new ol.style.Style({
                stroke: new ol.style.Stroke({ color: 'rgba(255, 0, 0, 0.4)', width: 1, lineDash: [4, 4] })
            }),
            visible: false
        });
        map.addLayer(_leashLayer);

        if (!ctx.isReview) {
            _translate = new ol.interaction.Translate({
                layers: [_pointLayer!]
            });
            _translate.on('translating', (evt: any) => {
                const feat = evt.features.getArray()[0];
                if (!feat) return;
                const idx = feat.get('_bppIdx');
                const sp = _spawnPoints[idx];
                if (!sp) return;
                const leashRad = sp.properties.LeashRad_m || 500;
                const origin = sp.geometry.coordinates as [number, number];
                const currentCoord = (feat.getGeometry() as ol.geom.Point).getCoordinates() as [number, number];
                const dist = GeoUtils.haversineDistance(origin, currentCoord);

                _leashSource!.clear();
                const circle = QuestionHelpers.createCirclePolygon(origin, leashRad, 64);
                _leashSource!.addFeature(new ol.Feature(circle));
                _leashLayer!.setVisible(true);

                if (dist > leashRad) {
                    const bearing = Math.atan2(currentCoord[0] - origin[0], currentCoord[1] - origin[1]);
                    const maxDeg = leashRad / 111320;
                    const clampedLon = origin[0] + Math.sin(bearing) * maxDeg;
                    const clampedLat = origin[1] + Math.cos(bearing) * maxDeg;
                    (feat.getGeometry() as ol.geom.Point).setCoordinates([clampedLon, clampedLat]);
                }
            });
            _translate.on('translateend', () => {
                _leashLayer!.setVisible(false);
                _leashSource!.clear();
                ctx.onAnswerChanged();
            });
            map.addInteraction(_translate);
        }

        _savedPoints = null;
    }

    function findTargetFeature(ctx: QuestionContext): any {
        if (_spawnPoints.length === 0 || ctx.answerFeatures.length === 0) return ctx.answerFeatures[0];
        if (ctx.answerFeatures.length === 1) return ctx.answerFeatures[0];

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
        const points: [number, number][] = _pointFeatures.map(f => {
            return (f.getGeometry() as ol.geom.Point).getCoordinates() as [number, number];
        });
        return { userAnswer: { points }, answered: points.length > 0 };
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
        const target = answerFeatures[0];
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
        if (_pointLayer) map.removeLayer(_pointLayer);
        if (_hintLayer) map.removeLayer(_hintLayer);
        if (_leashLayer) map.removeLayer(_leashLayer);
        if (_snapLayer) map.removeLayer(_snapLayer);
        if (_translate) map.removeInteraction(_translate);
        _pointLayer = null; _pointSource = null; _pointFeatures = [];
        _hintLayer = null; _hintSource = null;
        _leashLayer = null; _leashSource = null;
        _snapLayer = null; _snapSource = null;
        _translate = null; _spawnPoints = [];
        _targetFeature = null; _savedPoints = null;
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
