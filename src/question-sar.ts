/**
 * question-sar.ts — Spot All Reefs question handler.
 */

const QuestionSAR: QuestionHandler = (() => {
    let _markers: [number, number][] = [];
    let _noReefs: boolean = false;
    let _markerLayer: ol.layer.Vector | null = null;
    let _markerSource: ol.source.Vector | null = null;
    let _clickHandler: ((evt: any) => void) | null = null;

    function renderControls(ctx: QuestionContext): string {
        const markerCount = _markers.length;
        let html = '<div class="sar-controls">' +
            '<p>Click on the map to mark each reef you can identify.</p>' +
            '<div class="sar-actions">' +
            `<span class="marker-count" id="sar-marker-count">Markers: ${markerCount}</span>`;
        if (!ctx.isReview) {
            html += ' <button id="sar-clear-all" class="btn-small">Clear All</button>';
        }
        html += '</div>';
        if (!ctx.isReview) {
            const checked = _noReefs ? ' checked' : '';
            html += `<div class="sar-no-reef"><label><input type="checkbox" id="sar-no-reefs"${checked}> No reefs present</label></div>`;
        }
        html += '</div>';
        return html;
    }

    function wireInteractions(ctx: QuestionContext): void {
        if (!ctx.mapViewer) return;
        const map = ctx.mapViewer.getMap();

        _markerSource = new ol.source.Vector();
        _markerLayer = new ol.layer.Vector({
            source: _markerSource,
            style: new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 8,
                    fill: new ol.style.Fill({ color: 'rgba(0, 153, 255, 0.8)' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                })
            })
        });
        map.addLayer(_markerLayer);

        // Restore existing markers
        for (const pt of _markers) {
            const f = new ol.Feature(new ol.geom.Point(pt));
            _markerSource.addFeature(f);
        }

        if (!ctx.isReview) {
            _clickHandler = (evt: any) => {
                const coord = evt.coordinate as [number, number];
                _markers.push(coord);
                _markerSource!.addFeature(new ol.Feature(new ol.geom.Point(coord)));
                if (_noReefs) {
                    _noReefs = false;
                    const cb = document.getElementById('sar-no-reefs') as HTMLInputElement | null;
                    if (cb) cb.checked = false;
                }
                updateCount();
                ctx.onAnswerChanged();
            };
            map.on('click', _clickHandler);

            const clearBtn = document.getElementById('sar-clear-all');
            if (clearBtn) {
                clearBtn.addEventListener('click', () => {
                    _markers = [];
                    _markerSource!.clear();
                    updateCount();
                    ctx.onAnswerChanged();
                });
            }

            const noReefsCb = document.getElementById('sar-no-reefs') as HTMLInputElement | null;
            if (noReefsCb) {
                noReefsCb.addEventListener('change', () => {
                    _noReefs = noReefsCb.checked;
                    if (_noReefs) {
                        _markers = [];
                        _markerSource!.clear();
                        updateCount();
                    }
                    ctx.onAnswerChanged();
                });
            }
        }
    }

    function updateCount(): void {
        const el = document.getElementById('sar-marker-count');
        if (el) el.textContent = 'Markers: ' + _markers.length;
    }

    function saveAnswer(_ctx: QuestionContext): AnswerResult {
        return {
            userAnswer: { points: _markers.slice(), noReefs: _noReefs },
            answered: _markers.length > 0 || _noReefs,
        };
    }

    function isComplete(_ctx: QuestionContext): boolean {
        return _markers.length > 0 || _noReefs;
    }

    function score(ctx: QuestionContext): number {
        const result = Scoring.scoreSAR(_markers, ctx.answerFeatures);
        return result.score;
    }

    function scoreOffscreen(qRecord: QuestionRecord, answerFeatures: any[]): number {
        const result = Scoring.scoreSAR(qRecord.userAnswer?.points || [], answerFeatures);
        return result.score;
    }

    function renderAnswerContent(ctx: QuestionContext): string {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const result = Scoring.scoreSAR(
            qRecord.userAnswer?.points || [],
            ctx.answerFeatures
        );
        return `<p>Features: ${ctx.answerFeatures.length} | ` +
            `Correct: ${result.truePositives} | ` +
            `Missed: ${result.falseNegatives} | ` +
            `False: ${result.falsePositives}</p>`;
    }

    function getOverlayDefaults(isReview: boolean): OverlayConfig {
        if (isReview) return { reefs: true, labels: true, annotations: true };
        return { reefs: false, labels: false, annotations: false };
    }

    function restoreAnswer(_ctx: QuestionContext, userAnswer: any): void {
        _markers = userAnswer.points || [];
        _noReefs = userAnswer.noReefs || false;
    }

    function cleanup(map: any): void {
        if (_markerLayer) map.removeLayer(_markerLayer);
        if (_clickHandler) map.un('click', _clickHandler);
        _markerLayer = null;
        _markerSource = null;
        _markers = [];
        _noReefs = false;
        _clickHandler = null;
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

QuestionRegistry.register('SAR', QuestionSAR);
