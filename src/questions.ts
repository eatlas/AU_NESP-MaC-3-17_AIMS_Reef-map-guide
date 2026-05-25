/**
 * questions.ts — Question framework and all five question type renderers.
 *
 * Renders question-specific controls into the bottom panel, handles
 * multi-feature navigation, answer submission, scoring and answer reveal.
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
const L2_OPTIONS = ['Coral Reef', 'Rocky Reef', 'Sand Bank', 'Other'];

/** Question type display names. */
const QUESTION_TYPE_NAMES: Record<string, string> = {
    'SAR': 'Spot All Reefs',
    'L2': 'Classify L2 Type',
    'L3': 'Classify L3 + Confidence',
    'BPP': 'Boundary Point Placement',
    'EAE': 'Edge Accuracy Estimation',
};

/** Question type help text. */
const QUESTION_TYPE_HELP: Record<string, string> = {
    'SAR': 'Click on the map to place a marker on each reef feature you can identify. ' +
        'Points inside a reef polygon score 1 (or 0.5 if multiple points hit the same reef). ' +
        'Points outside any reef are false positives. Missed reefs are false negatives.',
    'L2': 'For each feature, select its broad type: Coral Reef, Rocky Reef, Sand Bank or Other. ' +
        'Score is the percentage of features correctly classified.',
    'L3': 'For each feature, select the detailed type (RB_Type_L3) and the most appropriate confidence ' +
        'level for the evidence available from the satellite imagery. ' +
        'Exact L3 match = 1, correct L2 but wrong L3 = 0.5. ' +
        'Confidence: exact = 1, off by one level = 0.5.',
    'BPP': 'Drag the four boundary points to where you believe the true reef edge is. ' +
        'Distance to the actual boundary is scored relative to EdgeAcc_m: ' +
        '< 0.5x = 1, 0.5–2x = 0.5, > 2x = 0.',
    'EAE': 'Estimate the accuracy of the digitised edge. Use the ruler to measure the inner and outer ' +
        'plausible edge of the feature at the location where the edge has the greatest uncertainty. ' +
        'The digitised edge should be within the inner and outer plausible edge. If not, the edge accuracy is ' +
        'the distance from the worst digitisation edge and the best estimate for the true edge of the feature. ' +
        'Within 50% of reference = 1, within 100% = 0.5.',
};

const Questions = (() => {
    // Current question state
    let _mapViewer: MapViewer | null = null;
    let _block: BlockRecord | null = null;
    let _questionIndex: number = 0;
    let _mode: string = '';
    let _answerFeatures: any[] = [];
    let _currentFeatureIndex: number = 0;
    let _answerRevealed: boolean = false;
    let _helpDismissed: boolean = false;
    let _helpVisible: boolean = false;

    // SAR state
    let _sarMarkers: [number, number][] = [];
    let _sarNoReefs: boolean = false;
    let _sarMarkerLayer: ol.layer.Vector | null = null;
    let _sarMarkerSource: ol.source.Vector | null = null;
    let _sarClickHandler: ((evt: any) => void) | null = null;

    // BPP state
    let _bppPointFeatures: ol.Feature[] = [];
    let _bppPointLayer: ol.layer.Vector | null = null;
    let _bppPointSource: ol.source.Vector | null = null;
    let _bppHintLayer: ol.layer.Vector | null = null;
    let _bppHintSource: ol.source.Vector | null = null;
    let _bppLeashLayer: ol.layer.Vector | null = null;
    let _bppLeashSource: ol.source.Vector | null = null;
    let _bppSnapLayer: ol.layer.Vector | null = null;
    let _bppSnapSource: ol.source.Vector | null = null;
    let _bppTranslate: any | null = null;
    let _bppSpawnPoints: any[] = [];
    let _bppTargetFeature: any | null = null;

    // EAE state
    let _eaeRulerLayer: ol.layer.Vector | null = null;
    let _eaeRulerSource: ol.source.Vector | null = null;
    let _eaeClickPoints: [number, number][] = [];
    let _eaeClickHandler: ((evt: any) => void) | null = null;
    let _eaeMoveHandler: ((evt: any) => void) | null = null;
    let _eaeMeasuredDistance: number | null = null;

    /**
     * Initialise and render a question.
     */
    function render(
        mapViewer: MapViewer,
        block: BlockRecord,
        questionIndex: number,
        mode: string,
        answerFeatures: any[],
        isReview: boolean
    ): void {
        cleanup();
        _mapViewer = mapViewer;
        _block = block;
        _questionIndex = questionIndex;
        _mode = mode;
        _answerFeatures = answerFeatures;
        _currentFeatureIndex = 0;
        _answerRevealed = isReview;
        _helpVisible = false;

        const qRecord = block.questions[questionIndex];
        if (!qRecord) return;
        const qType = qRecord.questionType;

        // Restore user answer if resuming
        if (qRecord.answered && qRecord.userAnswer) {
            restoreUserAnswer(qType, qRecord.userAnswer);
        }

        renderBottomPanel(qType, isReview);
        configureOverlayDefaults(qType, isReview);

        if (isReview || (qRecord.answered && _mode === 'tutorial')) {
            showAnswer();
        }

        updateNextButtonState();
    }

    /** Clean up any question-specific map layers and interactions. */
    function cleanup(): void {
        if (_sarMarkerLayer && _mapViewer) {
            _mapViewer.getMap().removeLayer(_sarMarkerLayer);
        }
        _sarMarkerLayer = null;
        _sarMarkerSource = null;
        _sarMarkers = [];
        _sarNoReefs = false;
        if (_sarClickHandler && _mapViewer) {
            _mapViewer.getMap().un('click', _sarClickHandler);
        }
        _sarClickHandler = null;

        if (_bppPointLayer && _mapViewer) _mapViewer.getMap().removeLayer(_bppPointLayer);
        if (_bppHintLayer && _mapViewer) _mapViewer.getMap().removeLayer(_bppHintLayer);
        if (_bppLeashLayer && _mapViewer) _mapViewer.getMap().removeLayer(_bppLeashLayer);
        if (_bppSnapLayer && _mapViewer) _mapViewer.getMap().removeLayer(_bppSnapLayer);
        if (_bppTranslate && _mapViewer) _mapViewer.getMap().removeInteraction(_bppTranslate);
        _bppPointLayer = null; _bppPointSource = null; _bppPointFeatures = [];
        _bppHintLayer = null; _bppHintSource = null;
        _bppLeashLayer = null; _bppLeashSource = null;
        _bppSnapLayer = null; _bppSnapSource = null;
        _bppTranslate = null; _bppSpawnPoints = [];
        _bppTargetFeature = null;

        if (_eaeRulerLayer && _mapViewer) _mapViewer.getMap().removeLayer(_eaeRulerLayer);
        if (_eaeClickHandler && _mapViewer) _mapViewer.getMap().un('click', _eaeClickHandler);
        if (_eaeMoveHandler && _mapViewer) _mapViewer.getMap().un('pointermove', _eaeMoveHandler);
        _eaeRulerLayer = null; _eaeRulerSource = null;
        _eaeClickPoints = []; _eaeClickHandler = null; _eaeMoveHandler = null;
        _eaeMeasuredDistance = null;

        _mapViewer = null;
        _block = null;
    }

    /** Configure default overlay visibility based on question type. */
    function configureOverlayDefaults(qType: string, isReview: boolean): void {
        if (!_mapViewer) return;
        if (isReview) {
            _mapViewer.setOverlayVisible('reefs', true);
            _mapViewer.setOverlayVisible('labels', true);
            _mapViewer.setOverlayVisible('annotations', true);
            syncOverlayCheckboxes();
            return;
        }
        switch (qType) {
            case 'SAR':
                // Overlays hidden for detection
                _mapViewer.setOverlayVisible('reefs', false);
                _mapViewer.setOverlayVisible('labels', false);
                _mapViewer.setOverlayVisible('annotations', false);
                break;
            case 'L2':
            case 'L3':
            case 'EAE':
                // Outlines and labels shown for classification/estimation
                _mapViewer.setOverlayVisible('reefs', true);
                _mapViewer.setOverlayVisible('labels', true);
                _mapViewer.setOverlayVisible('annotations', false);
                break;
            case 'BPP':
                // Outlines hidden for boundary placement (would reveal the answer)
                _mapViewer.setOverlayVisible('reefs', false);
                _mapViewer.setOverlayVisible('labels', false);
                _mapViewer.setOverlayVisible('annotations', false);
                break;
        }
        syncOverlayCheckboxes();
    }

    function syncOverlayCheckboxes(): void {
        if (!_mapViewer) return;
        const reefsCb = document.getElementById('toggle-reefs') as HTMLInputElement | null;
        const labelsCb = document.getElementById('toggle-labels') as HTMLInputElement | null;
        const notesCb = document.getElementById('toggle-notes') as HTMLInputElement | null;
        if (reefsCb) reefsCb.checked = _mapViewer.isOverlayVisible('reefs');
        if (labelsCb) labelsCb.checked = _mapViewer.isOverlayVisible('labels');
        if (notesCb) notesCb.checked = _mapViewer.isOverlayVisible('annotations');
    }

    function restoreUserAnswer(qType: string, userAnswer: any): void {
        switch (qType) {
            case 'SAR':
                _sarMarkers = userAnswer.points || [];
                _sarNoReefs = userAnswer.noReefs || false;
                break;
            case 'BPP':
                // BPP points restored after spawn points are loaded
                break;
        }
    }

    // ---------------------------------------------------------------
    // Bottom panel rendering
    // ---------------------------------------------------------------

    function renderBottomPanel(qType: string, isReview: boolean): void {
        const container = document.getElementById('question-content');
        if (!container) return;

        const typeName = QUESTION_TYPE_NAMES[qType] || qType;

        let html = '<div class="question-header">' +
            `<span class="type-label">${typeName}</span>` +
            `<span class="help-icon" id="q-help-toggle" title="Help">?</span>` +
            '</div>';

        // Help overlay (hidden by default)
        html += `<div class="question-help" id="q-help-overlay" style="display:none">` +
            `<p>${QUESTION_TYPE_HELP[qType] || ''}</p>` +
            `<button id="q-help-close">Close</button>` +
            `</div>`;

        // Question-specific controls
        html += '<div class="question-controls" id="q-controls">';
        html += renderQuestionControls(qType, isReview);
        html += '</div>';

        container.innerHTML = html;

        wireHelpToggle();
        wireQuestionInteractions(qType, isReview);
    }

    function wireHelpToggle(): void {
        const toggle = document.getElementById('q-help-toggle');
        const overlay = document.getElementById('q-help-overlay');
        const close = document.getElementById('q-help-close');
        if (toggle && overlay) {
            toggle.addEventListener('click', () => {
                _helpVisible = !_helpVisible;
                overlay.style.display = _helpVisible ? '' : 'none';
            });
        }
        if (close && overlay) {
            close.addEventListener('click', () => {
                _helpVisible = false;
                overlay.style.display = 'none';
                _helpDismissed = true;
            });
        }
    }

    function renderQuestionControls(qType: string, isReview: boolean): string {
        switch (qType) {
            case 'SAR': return renderSARControls(isReview);
            case 'L2': return renderL2Controls(isReview);
            case 'L3': return renderL3Controls(isReview);
            case 'BPP': return renderBPPControls(isReview);
            case 'EAE': return renderEAEControls(isReview);
            default: return '<p>Unknown question type</p>';
        }
    }

    // ---------------------------------------------------------------
    // SAR — Spot All Reefs
    // ---------------------------------------------------------------

    function renderSARControls(isReview: boolean): string {
        const markerCount = _sarMarkers.length;
        let html = '<div class="sar-controls">' +
            '<p>Click on the map to mark each reef you can identify.</p>' +
            '<div class="sar-actions">' +
            `<span class="marker-count" id="sar-marker-count">Markers: ${markerCount}</span>`;
        if (!isReview) {
            html += ' <button id="sar-clear-all" class="btn-small">Clear All</button>';
        }
        html += '</div>';
        if (!isReview) {
            const checked = _sarNoReefs ? ' checked' : '';
            html += `<div class="sar-no-reef"><label><input type="checkbox" id="sar-no-reefs"${checked}> No reefs present</label></div>`;
        }
        html += '</div>';
        return html;
    }

    function wireQuestionInteractions(qType: string, isReview: boolean): void {
        switch (qType) {
            case 'SAR': wireSAR(isReview); break;
            case 'L2': wireL2(isReview); break;
            case 'L3': wireL3(isReview); break;
            case 'BPP': wireBPP(isReview); break;
            case 'EAE': wireEAE(isReview); break;
        }
    }

    function wireSAR(isReview: boolean): void {
        if (!_mapViewer) return;
        const map = _mapViewer.getMap();

        _sarMarkerSource = new ol.source.Vector();
        _sarMarkerLayer = new ol.layer.Vector({
            source: _sarMarkerSource,
            style: new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 8,
                    fill: new ol.style.Fill({ color: 'rgba(0, 153, 255, 0.8)' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                })
            })
        });
        map.addLayer(_sarMarkerLayer);

        // Restore existing markers
        for (const pt of _sarMarkers) {
            const f = new ol.Feature(new ol.geom.Point(pt));
            _sarMarkerSource.addFeature(f);
        }

        if (!isReview) {
            // Click to add markers
            _sarClickHandler = (evt: any) => {
                const coord = evt.coordinate as [number, number];
                _sarMarkers.push(coord);
                _sarMarkerSource!.addFeature(new ol.Feature(new ol.geom.Point(coord)));
                // Uncheck no-reefs if user places a marker
                if (_sarNoReefs) {
                    _sarNoReefs = false;
                    const cb = document.getElementById('sar-no-reefs') as HTMLInputElement | null;
                    if (cb) cb.checked = false;
                }
                updateSARCount();
                saveAnswer();
            };
            map.on('click', _sarClickHandler);

            // Clear all button
            const clearBtn = document.getElementById('sar-clear-all');
            if (clearBtn) {
                clearBtn.addEventListener('click', () => {
                    _sarMarkers = [];
                    _sarMarkerSource!.clear();
                    updateSARCount();
                    saveAnswer();
                });
            }

            // No reefs checkbox
            const noReefsCb = document.getElementById('sar-no-reefs') as HTMLInputElement | null;
            if (noReefsCb) {
                noReefsCb.addEventListener('change', () => {
                    _sarNoReefs = noReefsCb.checked;
                    if (_sarNoReefs) {
                        // Clear markers when declaring no reefs
                        _sarMarkers = [];
                        _sarMarkerSource!.clear();
                        updateSARCount();
                    }
                    saveAnswer();
                });
            }
        }
    }

    function updateSARCount(): void {
        const el = document.getElementById('sar-marker-count');
        if (el) el.textContent = 'Markers: ' + _sarMarkers.length;
    }

    // ---------------------------------------------------------------
    // L2 — Classify L2 Type
    // ---------------------------------------------------------------

    function renderL2Controls(isReview: boolean): string {
        const total = _answerFeatures.length;
        if (total === 0) return '<p>No features at this location.</p>';

        let html = '<div class="feature-cards">';
        for (let i = 0; i < total; i++) {
            const feat = _answerFeatures[i];
            const typeName = feat?.properties?.RB_Type_L2 || '';
            const activeClass = i === _currentFeatureIndex ? ' active' : '';
            html += `<div class="feature-card${activeClass}" data-feat-idx="${i}">`;
            html += `<div class="feature-card-header">Feature ${i + 1}</div>`;
            html += `<div class="l2-radios">`;
            for (const opt of L2_OPTIONS) {
                const disabled = isReview ? ' disabled' : '';
                html += `<label><input type="radio" name="l2-type-${i}" value="${opt}"${disabled}> ${opt}</label>`;
            }
            html += '</div>';
            html += '</div>';
        }
        html += '</div>';
        return html;
    }

    function wireL2(isReview: boolean): void {
        // Wire feature card clicks for highlighting
        wireFeatureCardClicks();

        if (!isReview) {
            // Wire all radio groups
            for (let i = 0; i < _answerFeatures.length; i++) {
                const radios = document.querySelectorAll<HTMLInputElement>(`input[name="l2-type-${i}"]`);
                radios.forEach(radio => {
                    radio.addEventListener('change', () => {
                        saveAnswer();
                    });
                });
            }
        }

        // Restore saved answers for all features
        restoreL2Selection();
        highlightCurrentFeature();
    }

    function restoreL2Selection(): void {
        if (!_block) return;
        const qRecord = _block.questions[_questionIndex];
        if (!qRecord || !qRecord.userAnswer) return;
        const answers = qRecord.userAnswer as Record<number, string>;
        for (let i = 0; i < _answerFeatures.length; i++) {
            const current = answers[i];
            if (current) {
                const radio = document.querySelector<HTMLInputElement>(
                    `input[name="l2-type-${i}"][value="${current}"]`);
                if (radio) radio.checked = true;
            }
        }
    }

    // ---------------------------------------------------------------
    // L3 — Classify L3 + Confidence
    // ---------------------------------------------------------------

    function renderL3Controls(isReview: boolean): string {
        const total = _answerFeatures.length;
        if (total === 0) return '<p>No features at this location.</p>';

        const disabled = isReview ? ' disabled' : '';

        let html = '<div class="feature-cards">';
        for (let i = 0; i < total; i++) {
            const activeClass = i === _currentFeatureIndex ? ' active' : '';
            html += `<div class="feature-card${activeClass}" data-feat-idx="${i}">`;
            html += `<div class="feature-card-header">Feature ${i + 1}</div>`;
            html += '<div class="l3-controls">';

            // Type dropdown
            html += `<label>Type: <select id="l3-type-${i}"${disabled}>`;
            html += '<option value="">— Select —</option>';
            for (const opt of RB_TYPE_L3_OPTIONS) {
                html += `<option value="${opt}">${opt}</option>`;
            }
            html += '</select></label>';

            // Confidence radios
            html += `<div class="conf-radios"><span>Conf:</span>`;
            for (const level of Scoring.CONFIDENCE_LEVELS) {
                html += `<label><input type="radio" name="l3-conf-${i}" value="${level}"${disabled}> ${level}</label>`;
            }
            html += '</div>';

            html += '</div>'; // l3-controls
            html += '</div>'; // feature-card
        }
        html += '</div>';
        return html;
    }

    function wireL3(isReview: boolean): void {
        wireFeatureCardClicks();

        if (!isReview) {
            for (let i = 0; i < _answerFeatures.length; i++) {
                const select = document.getElementById(`l3-type-${i}`) as HTMLSelectElement | null;
                if (select) {
                    select.addEventListener('change', () => saveAnswer());
                }
                const radios = document.querySelectorAll<HTMLInputElement>(`input[name="l3-conf-${i}"]`);
                radios.forEach(radio => {
                    radio.addEventListener('change', () => saveAnswer());
                });
            }
        }

        restoreL3Selection();
        highlightCurrentFeature();
    }

    function restoreL3Selection(): void {
        if (!_block) return;
        const qRecord = _block.questions[_questionIndex];
        if (!qRecord || !qRecord.userAnswer) return;
        const answers = qRecord.userAnswer as Record<number, { type: string; confidence: string }>;
        for (let i = 0; i < _answerFeatures.length; i++) {
            const current = answers[i];
            const select = document.getElementById(`l3-type-${i}`) as HTMLSelectElement | null;
            if (current && select) {
                select.value = current.type || '';
            }
            const radios = document.querySelectorAll<HTMLInputElement>(`input[name="l3-conf-${i}"]`);
            radios.forEach(r => {
                r.checked = current ? r.value === current.confidence : false;
            });
        }
    }

    // ---------------------------------------------------------------
    // BPP — Boundary Point Placement
    // ---------------------------------------------------------------

    function renderBPPControls(isReview: boolean): string {
        let html = '<div class="bpp-controls">' +
            '<p>Drag the four boundary points to the closest edge of the ideal mapping of this reef. ' +
            'You will be assessed on the distance between your point and the closest edge of the mapped reef.</p> ' +
            '<p>The small black dots are randomly placed in the feature boundary to be mapped. ' +
            'Each drag point has a leash to encourage distributing them around the perimeter.</p>' +
            '<p>There are always <b>four</b> draggable points to place. Sometimes they will be off screen.</p>'
            '<span id="bpp-status"></span>' +
            '</div>';
        return html;
    }

    function wireBPP(isReview: boolean): void {
        setupBPPPoints(isReview);
    }

    function setupBPPPoints(isReview: boolean): void {
        if (!_mapViewer || !_block) return;
        const map = _mapViewer.getMap();
        const qRecord = _block.questions[_questionIndex];
        if (!qRecord) return;
        const raId = qRecord.locationId;

        // Load boundary placement points for the primary feature (FeatIdx 0)
        _bppSpawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, 0);

        if (_bppSpawnPoints.length === 0) {
            const statusEl = document.getElementById('bpp-status');
            if (statusEl) statusEl.textContent = 'No spawn points available for this feature.';
            return;
        }

        // Find the answer feature that matches the boundary placement points
        _bppTargetFeature = findBPPTargetFeature();

        // Create point features (draggable)
        _bppPointSource = new ol.source.Vector();
        _bppPointFeatures = [];

        // Check for saved positions
        const savedPoints = qRecord.userAnswer?.points as [number, number][] | undefined;

        for (let i = 0; i < _bppSpawnPoints.length; i++) {
            const sp = _bppSpawnPoints[i];
            const coords = savedPoints && savedPoints[i]
                ? savedPoints[i]
                : sp.geometry.coordinates as [number, number];
            const feat = new ol.Feature(new ol.geom.Point(coords));
            feat.set('_bppIdx', i);
            _bppPointFeatures.push(feat);
            _bppPointSource.addFeature(feat);
        }

        _bppPointLayer = new ol.layer.Vector({
            source: _bppPointSource,
            style: new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 7,
                    fill: new ol.style.Fill({ color: 'rgba(255, 0, 0, 0.8)' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                })
            })
        });
        map.addLayer(_bppPointLayer);

        // Interior hint points — placed on the same feature the boundary points target
        const targetFeature = _bppTargetFeature;
        if (targetFeature) {
            const difficulty = _block!.difficulty || 'medium';
            let hintCount = 4;
            if (difficulty === 'easy') hintCount = 6;
            else if (difficulty === 'hard') hintCount = 2;

            const hintPts = GeoUtils.randomPointsInPolygon(targetFeature.geometry, hintCount);
            _bppHintSource = new ol.source.Vector();
            for (const pt of hintPts) {
                _bppHintSource.addFeature(new ol.Feature(new ol.geom.Point(pt)));
            }
            _bppHintLayer = new ol.layer.Vector({
                source: _bppHintSource,
                style: new ol.style.Style({
                    image: new ol.style.Circle({
                        radius: 3,
                        fill: new ol.style.Fill({ color: '#000' })
                    })
                })
            });
            map.addLayer(_bppHintLayer);
        }

        // Leash circle layer
        _bppLeashSource = new ol.source.Vector();
        _bppLeashLayer = new ol.layer.Vector({
            source: _bppLeashSource,
            style: new ol.style.Style({
                stroke: new ol.style.Stroke({ color: 'rgba(255, 0, 0, 0.4)', width: 1, lineDash: [4, 4] })
            }),
            visible: false
        });
        map.addLayer(_bppLeashLayer);

        if (!isReview) {
            // Make points draggable with Translate interaction.
            // Use layers (not features collection) so only the hit-detected
            // point under the cursor is translated, not all four at once.
            _bppTranslate = new ol.interaction.Translate({
                layers: [_bppPointLayer!]
            });
            _bppTranslate.on('translating', (evt: any) => {
                const feat = evt.features.getArray()[0];
                if (!feat) return;
                const idx = feat.get('_bppIdx');
                const sp = _bppSpawnPoints[idx];
                if (!sp) return;
                const leashRad = sp.properties.LeashRad_m || 500;
                const origin = sp.geometry.coordinates as [number, number];
                const currentCoord = (feat.getGeometry() as ol.geom.Point).getCoordinates() as [number, number];
                const dist = GeoUtils.haversineDistance(origin, currentCoord);

                // Show leash circle
                _bppLeashSource!.clear();
                const circle = createCirclePolygon(origin, leashRad, 64);
                _bppLeashSource!.addFeature(new ol.Feature(circle));
                _bppLeashLayer!.setVisible(true);

                // Clamp to leash radius
                if (dist > leashRad) {
                    const bearing = Math.atan2(currentCoord[0] - origin[0], currentCoord[1] - origin[1]);
                    const maxDeg = leashRad / 111320;
                    const clampedLon = origin[0] + Math.sin(bearing) * maxDeg;
                    const clampedLat = origin[1] + Math.cos(bearing) * maxDeg;
                    (feat.getGeometry() as ol.geom.Point).setCoordinates([clampedLon, clampedLat]);
                }
            });
            _bppTranslate.on('translateend', () => {
                _bppLeashLayer!.setVisible(false);
                _bppLeashSource!.clear();
                saveAnswer();
            });
            map.addInteraction(_bppTranslate);
        }
    }

    /**
     * Find the answer feature that the boundary placement spawn points
     * belong to. The spawn points are generated around the primary feature
     * but _answerFeatures may not be in the same order as FeatIdx.
     */
    function findBPPTargetFeature(): any {
        if (_bppSpawnPoints.length === 0 || _answerFeatures.length === 0) return _answerFeatures[0];
        if (_answerFeatures.length === 1) return _answerFeatures[0];

        // Compute centroid of spawn points
        let sumLon = 0, sumLat = 0;
        for (const sp of _bppSpawnPoints) {
            sumLon += sp.geometry.coordinates[0];
            sumLat += sp.geometry.coordinates[1];
        }
        const centroid: [number, number] = [
            sumLon / _bppSpawnPoints.length,
            sumLat / _bppSpawnPoints.length
        ];

        // Find answer feature whose polygon contains the centroid
        for (const feat of _answerFeatures) {
            if (GeoUtils.pointInGeoJsonGeometry(centroid, feat.geometry)) {
                return feat;
            }
        }

        // Fallback: closest feature boundary to the centroid
        let bestFeat = _answerFeatures[0];
        let bestDist = Infinity;
        for (const feat of _answerFeatures) {
            const nearest = GeoUtils.nearestPointOnPolygonBoundary(centroid, feat.geometry);
            if (nearest.distance < bestDist) {
                bestDist = nearest.distance;
                bestFeat = feat;
            }
        }
        return bestFeat;
    }

    /**
     * Draw snap lines from user-placed boundary points to the nearest
     * point on the target feature boundary. Called on answer reveal.
     */
    function showBPPSnapLines(): void {
        if (!_mapViewer || !_block) return;
        const qRecord = _block.questions[_questionIndex];
        if (!qRecord || !qRecord.userAnswer?.points) return;

        const targetFeature = _bppTargetFeature;
        if (!targetFeature) return;

        const userPoints = qRecord.userAnswer.points as [number, number][];

        _bppSnapSource = new ol.source.Vector();
        for (let i = 0; i < userPoints.length; i++) {
            const nearest = GeoUtils.nearestPointOnPolygonBoundary(userPoints[i], targetFeature.geometry);

            // Snap line
            const lineFeature = new ol.Feature(new ol.geom.LineString([userPoints[i], nearest.point]));
            lineFeature.set('_snapDist', Math.round(nearest.distance));
            _bppSnapSource.addFeature(lineFeature);

            // Small marker at the nearest boundary point
            _bppSnapSource.addFeature(new ol.Feature(new ol.geom.Point(nearest.point)));
        }

        _bppSnapLayer = new ol.layer.Vector({
            source: _bppSnapSource,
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
        _mapViewer.getMap().addLayer(_bppSnapLayer);
    }

    /** Create a circular polygon approximation in EPSG:4326. */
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

    // ---------------------------------------------------------------
    // EAE — Edge Accuracy Estimation
    // ---------------------------------------------------------------

    function renderEAEControls(isReview: boolean): string {
        const total = _answerFeatures.length;
        if (total === 0) return '<p>No features at this location.</p>';

        const disabled = isReview ? ' disabled' : '';

        let html = '<div class="eae-toolbar">' +
            `<button id="eae-ruler-btn" class="btn-small"${disabled}>Ruler Tool</button>` +
            `<span id="eae-ruler-distance"></span>` +
            '</div>';

        html += '<div class="feature-cards">';
        for (let i = 0; i < total; i++) {
            const activeClass = i === _currentFeatureIndex ? ' active' : '';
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

    function wireEAE(isReview: boolean): void {
        wireFeatureCardClicks();
        highlightCurrentFeature();

        // Restore saved answers for all features
        if (_block) {
            const qRecord = _block.questions[_questionIndex];
            if (qRecord && qRecord.userAnswer) {
                const answers = qRecord.userAnswer as Record<number, { estimate: number | null; rulerDistance: number | null }>;
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const entry = answers[i];
                    const est = document.getElementById(`eae-estimate-${i}`) as HTMLInputElement | null;
                    if (est && entry && entry.estimate != null) {
                        est.value = String(entry.estimate);
                    }
                }
                // Restore last ruler distance from any feature that has one
                const lastEntry = answers[0];
                if (lastEntry && lastEntry.rulerDistance != null) {
                    _eaeMeasuredDistance = lastEntry.rulerDistance;
                    const distEl = document.getElementById('eae-ruler-distance');
                    if (distEl) distEl.textContent = Math.round(_eaeMeasuredDistance!) + ' m';
                }
            }
        }

        if (isReview) return;

        // Ruler layer
        _eaeRulerSource = new ol.source.Vector();
        _eaeRulerLayer = new ol.layer.Vector({
            source: _eaeRulerSource,
            style: new ol.style.Style({
                stroke: new ol.style.Stroke({ color: '#ff0000', width: 2 }),
                image: new ol.style.Circle({
                    radius: 4,
                    fill: new ol.style.Fill({ color: '#ff0000' })
                })
            })
        });
        _mapViewer!.getMap().addLayer(_eaeRulerLayer);

        const rulerBtn = document.getElementById('eae-ruler-btn');
        if (rulerBtn) {
            rulerBtn.addEventListener('click', () => {
                activateRuler();
            });
        }

        // Wire change events on all per-feature estimate inputs
        for (let i = 0; i < _answerFeatures.length; i++) {
            const estInput = document.getElementById(`eae-estimate-${i}`) as HTMLInputElement | null;
            if (estInput) {
                estInput.addEventListener('change', () => saveAnswer());
            }
        }
    }

    function activateRuler(): void {
        if (!_mapViewer) return;
        _eaeClickPoints = [];
        _eaeRulerSource!.clear();
        _eaeMeasuredDistance = null;
        const distEl = document.getElementById('eae-ruler-distance');
        if (distEl) distEl.textContent = 'Click two points on the map...';

        const map = _mapViewer.getMap();

        // Remove previous handlers
        if (_eaeClickHandler) map.un('click', _eaeClickHandler);
        if (_eaeMoveHandler) map.un('pointermove', _eaeMoveHandler);

        _eaeClickHandler = (evt: any) => {
            const coord = evt.coordinate as [number, number];
            _eaeClickPoints.push(coord);
            _eaeRulerSource!.addFeature(new ol.Feature(new ol.geom.Point(coord)));

            if (_eaeClickPoints.length === 2) {
                const dist = GeoUtils.haversineDistance(_eaeClickPoints[0], _eaeClickPoints[1]);
                _eaeMeasuredDistance = dist;
                if (distEl) distEl.textContent = Math.round(dist) + ' m';

                // Draw line
                const lineCoords = [_eaeClickPoints[0], _eaeClickPoints[1]];
                const lineGeom = new ol.geom.LineString(lineCoords);
                _eaeRulerSource!.addFeature(new ol.Feature(lineGeom));

                // Remove handlers
                map.un('click', _eaeClickHandler!);
                if (_eaeMoveHandler) map.un('pointermove', _eaeMoveHandler);
                _eaeClickHandler = null;
                _eaeMoveHandler = null;

                saveAnswer();
            }
        };
        map.on('click', _eaeClickHandler);

        // Rubber-band line while moving
        let rubberBandFeature: ol.Feature | null = null;
        _eaeMoveHandler = (evt: any) => {
            if (_eaeClickPoints.length === 1) {
                const coord = evt.coordinate as [number, number];
                if (rubberBandFeature) {
                    _eaeRulerSource!.removeFeature(rubberBandFeature);
                }
                const lineGeom = new ol.geom.LineString([_eaeClickPoints[0], coord]);
                rubberBandFeature = new ol.Feature(lineGeom);
                _eaeRulerSource!.addFeature(rubberBandFeature);

                const tempDist = GeoUtils.haversineDistance(_eaeClickPoints[0], coord);
                if (distEl) distEl.textContent = Math.round(tempDist) + ' m (click to finish)';
            }
        };
        map.on('pointermove', _eaeMoveHandler);
    }

    // ---------------------------------------------------------------
    // Feature navigation (shared by BPP, EAE) and card clicks (L2, L3)
    // ---------------------------------------------------------------

    /** Wire click-to-highlight on feature cards (L2/L3 all-at-once UI). */
    function wireFeatureCardClicks(): void {
        const cards = document.querySelectorAll<HTMLElement>('.feature-card');
        cards.forEach((card) => {
            card.addEventListener('click', (e) => {
                // Don't steal clicks from inputs
                const target = e.target as HTMLElement;
                if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'LABEL') return;
                const idx = parseInt(card.getAttribute('data-feat-idx') || '0', 10);
                _currentFeatureIndex = idx;
                onFeatureChanged();
            });
        });
    }

    function wireFeatureNav(): void {
        const prevBtn = document.getElementById('feat-prev');
        const nextBtn = document.getElementById('feat-next');

        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                if (_currentFeatureIndex > 0) {
                    saveCurrentFeatureAnswer();
                    _currentFeatureIndex--;
                    onFeatureChanged();
                }
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                if (_currentFeatureIndex < _answerFeatures.length - 1) {
                    saveCurrentFeatureAnswer();
                    _currentFeatureIndex++;
                    onFeatureChanged();
                }
            });
        }

        highlightCurrentFeature();
    }

    function onFeatureChanged(): void {
        const posEl = document.getElementById('feat-position');
        if (posEl) posEl.textContent = `Feature ${_currentFeatureIndex + 1} of ${_answerFeatures.length}`;

        // Update active card highlight
        const cards = document.querySelectorAll<HTMLElement>('.feature-card');
        cards.forEach((card) => {
            const idx = parseInt(card.getAttribute('data-feat-idx') || '-1', 10);
            card.classList.toggle('active', idx === _currentFeatureIndex);
        });

        highlightCurrentFeature();
    }

    function highlightCurrentFeature(): void {
        // Highlight the current feature visually by fitting map to its extent
        if (!_mapViewer || _answerFeatures.length === 0) return;
        const feat = _answerFeatures[_currentFeatureIndex];
        if (!feat || !feat.geometry) return;

        // Update the BPP status label with feature type
        const statusEl = document.getElementById('bpp-status');
        if (statusEl && feat.properties) {
            const typeName = feat.properties.RB_Type_L3 || '';
            statusEl.textContent = typeName ? `Feature type: ${typeName}` : '';
        }
    }

    function saveCurrentFeatureAnswer(): void {
        // With all-features-at-once UI, this is now a no-op.
        // All per-feature answers are read directly in saveAnswer.
    }

    // ---------------------------------------------------------------
    // Answer saving
    // ---------------------------------------------------------------

    function saveAnswer(): void {
        if (!_block) return;
        const qRecord = _block.questions[_questionIndex];
        if (!qRecord) return;
        const qType = qRecord.questionType;

        switch (qType) {
            case 'SAR':
                qRecord.userAnswer = { points: _sarMarkers.slice(), noReefs: _sarNoReefs };
                qRecord.answered = _sarMarkers.length > 0 || _sarNoReefs;
                break;
            case 'L2': {
                const answers: Record<number, string> = {};
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const selected = document.querySelector<HTMLInputElement>(`input[name="l2-type-${i}"]:checked`);
                    if (selected) {
                        answers[i] = selected.value;
                    }
                }
                qRecord.userAnswer = answers;
                let anyAnsweredL2 = false;
                for (let i = 0; i < _answerFeatures.length; i++) {
                    if (answers[i]) { anyAnsweredL2 = true; break; }
                }
                qRecord.answered = anyAnsweredL2;
                break;
            }
            case 'L3': {
                const answers: Record<number, { type: string; confidence: string }> = {};
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const typeSelect = document.getElementById(`l3-type-${i}`) as HTMLSelectElement | null;
                    const confRadio = document.querySelector<HTMLInputElement>(`input[name="l3-conf-${i}"]:checked`);
                    answers[i] = {
                        type: typeSelect ? typeSelect.value : '',
                        confidence: confRadio ? confRadio.value : '',
                    };
                }
                qRecord.userAnswer = answers;
                let anyAnsweredL3 = false;
                for (let i = 0; i < _answerFeatures.length; i++) {
                    if (answers[i] && (answers[i].type || answers[i].confidence)) {
                        anyAnsweredL3 = true; break;
                    }
                }
                qRecord.answered = anyAnsweredL3;
                break;
            }
            case 'BPP': {
                const points: [number, number][] = _bppPointFeatures.map(f => {
                    return (f.getGeometry() as ol.geom.Point).getCoordinates() as [number, number];
                });
                qRecord.userAnswer = { points };
                qRecord.answered = points.length > 0;
                break;
            }
            case 'EAE': {
                const answers: Record<number, { estimate: number | null; rulerDistance: number | null }> = {};
                let anyAnsweredEAE = false;
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const estInput = document.getElementById(`eae-estimate-${i}`) as HTMLInputElement | null;
                    const estimate = estInput ? parseFloat(estInput.value) : NaN;
                    answers[i] = {
                        estimate: !isNaN(estimate) ? estimate : null,
                        rulerDistance: _eaeMeasuredDistance,
                    };
                    if (!isNaN(estimate)) anyAnsweredEAE = true;
                }
                qRecord.userAnswer = answers;
                qRecord.answered = anyAnsweredEAE;
                break;
            }
        }
        updateNextButtonState();
    }

    /**
     * Check whether all required fields for the current question are filled.
     */
    function isQuestionFullyComplete(): boolean {
        if (!_block) return false;
        const qRecord = _block.questions[_questionIndex];
        if (!qRecord) return false;
        const qType = qRecord.questionType;

        switch (qType) {
            case 'SAR':
                return _sarMarkers.length > 0 || _sarNoReefs;
            case 'L2':
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const selected = document.querySelector<HTMLInputElement>(`input[name="l2-type-${i}"]:checked`);
                    if (!selected) return false;
                }
                return _answerFeatures.length > 0;
            case 'L3':
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const typeSelect = document.getElementById(`l3-type-${i}`) as HTMLSelectElement | null;
                    const confRadio = document.querySelector<HTMLInputElement>(`input[name="l3-conf-${i}"]:checked`);
                    if (!typeSelect || !typeSelect.value || !confRadio) return false;
                }
                return _answerFeatures.length > 0;
            case 'BPP':
                return true; // Points are always placed (pre-spawned)
            case 'EAE': {
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const estInput = document.getElementById(`eae-estimate-${i}`) as HTMLInputElement | null;
                    const val = estInput ? parseFloat(estInput.value) : NaN;
                    if (isNaN(val)) return false;
                }
                return _answerFeatures.length > 0;
            }
            default:
                return false;
        }
    }

    /**
     * Update the Next button styling based on whether the question is fully complete.
     * On the last question (no Next button), targets the Finish button instead.
     */
    function updateNextButtonState(): void {
        const nextBtn = document.getElementById('nav-next');
        const finishBtn = document.getElementById('nav-finish');
        const targetBtn = nextBtn || finishBtn;
        if (!targetBtn) return;
        if (isQuestionFullyComplete()) {
            targetBtn.classList.add('btn-primary');
            targetBtn.classList.remove('btn-finish-deemph');
        } else {
            targetBtn.classList.remove('btn-primary');
            if (targetBtn === finishBtn && nextBtn) {
                targetBtn.classList.add('btn-finish-deemph');
            }
        }
    }

    /**
     * Score the current question and store the result.
     * Called on navigation or Show Answer.
     */
    function scoreCurrentQuestion(): number {
        if (!_block) return 0;
        const qRecord = _block.questions[_questionIndex];
        if (!qRecord || !qRecord.answered) return 0;
        const qType = qRecord.questionType;

        let score = 0;
        switch (qType) {
            case 'SAR': {
                const result = Scoring.scoreSAR(
                    qRecord.userAnswer?.points || [],
                    _answerFeatures
                );
                score = result.score;
                break;
            }
            case 'L2': {
                const result = Scoring.scoreL2(
                    qRecord.userAnswer as Record<number, string>,
                    _answerFeatures
                );
                score = result.score;
                break;
            }
            case 'L3': {
                const result = Scoring.scoreL3(
                    qRecord.userAnswer as Record<number, { type: string; confidence: string }>,
                    _answerFeatures
                );
                score = result.score;
                break;
            }
            case 'BPP': {
                const bppTarget = _bppTargetFeature || _answerFeatures[0];
                if (bppTarget) {
                    const edgeAcc = bppTarget.properties?.EdgeAcc_m || 50;
                    const result = Scoring.scoreBPP(
                        qRecord.userAnswer?.points || [],
                        bppTarget,
                        edgeAcc
                    );
                    score = result.score;
                }
                break;
            }
            case 'EAE': {
                const eaeAnswers = qRecord.userAnswer as Record<number, { estimate: number | null; rulerDistance: number | null }> || {};
                let eaeTotal = 0;
                let eaeCount = 0;
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const feat = _answerFeatures[i];
                    const refValue = feat?.properties?.EdgeAcc_m || 50;
                    const entry = eaeAnswers[i];
                    const estimate = entry?.estimate ?? 0;
                    const result = Scoring.scoreEAE(estimate, refValue);
                    eaeTotal += result.score;
                    eaeCount++;
                }
                score = eaeCount > 0 ? eaeTotal / eaeCount : 0;
                break;
            }
        }

        qRecord.score = score;
        return score;
    }

    // ---------------------------------------------------------------
    // Show Answer (tutorial mode)
    // ---------------------------------------------------------------

    function showAnswer(): void {
        if (!_block || !_mapViewer) return;
        _answerRevealed = true;

        const qRecord = _block.questions[_questionIndex];
        if (!qRecord) return;

        // Score if not yet scored
        if (qRecord.answered && qRecord.score === 0) {
            scoreCurrentQuestion();
        }

        // Show overlays
        _mapViewer.setOverlayVisible('reefs', true);
        _mapViewer.setOverlayVisible('labels', true);
        _mapViewer.setOverlayVisible('annotations', true);
        syncOverlayCheckboxes();

        // Draw snap lines for BPP questions
        if (qRecord.questionType === 'BPP') {
            showBPPSnapLines();
        }

        // Show answer reveal panel
        const revealEl = document.getElementById('q-answer-reveal');
        if (!revealEl) return;

        let html = '<div class="answer-content">';
        html += renderAnswerContent(qRecord);
        html += '</div>';
        revealEl.innerHTML = html;
        revealEl.style.display = '';

        // Score flash animation
        const scoreEl = revealEl.querySelector('.score-flash');
        if (scoreEl) {
            scoreEl.classList.add('animate');
            setTimeout(() => scoreEl.classList.remove('animate'), 600);
        }
    }

    function renderAnswerContent(qRecord: QuestionRecord): string {
        const qType = qRecord.questionType;
        let html = '';

        const scorePercent = Math.round((qRecord.score || 0) * 100);
        html += `<div class="score-flash">${scorePercent}%</div>`;

        switch (qType) {
            case 'SAR': {
                const result = Scoring.scoreSAR(
                    qRecord.userAnswer?.points || [],
                    _answerFeatures
                );
                html += `<p>Features: ${_answerFeatures.length} | ` +
                    `Correct: ${result.truePositives} | ` +
                    `Missed: ${result.falseNegatives} | ` +
                    `False: ${result.falsePositives}</p>`;
                break;
            }
            case 'L2': {
                const result = Scoring.scoreL2(
                    qRecord.userAnswer as Record<number, string> || {},
                    _answerFeatures
                );
                for (const pf of result.perFeature) {
                    const mark = pf.correct ? '\u2714' : '\u2718';
                    html += `<p>${mark} Feature ${pf.featureIndex + 1}: ` +
                        `${pf.userAnswer || '—'} (expected: ${pf.expected})</p>`;
                }
                break;
            }
            case 'L3': {
                const result = Scoring.scoreL3(
                    qRecord.userAnswer as Record<number, { type: string; confidence: string }> || {},
                    _answerFeatures
                );
                for (const pf of result.perFeature) {
                    html += `<p>Feature ${pf.featureIndex + 1}: ` +
                        `Type: ${pf.userType || '—'} → ${pf.expectedType} (${pf.typeScore}) | ` +
                        `Conf: ${pf.userConf || '—'} → ${pf.expectedConf} (${pf.confScore})</p>`;
                }
                break;
            }
            case 'BPP': {
                const bppTarget = _bppTargetFeature || _answerFeatures[0];
                if (bppTarget) {
                    const edgeAcc = bppTarget.properties?.EdgeAcc_m || 50;
                    const result = Scoring.scoreBPP(
                        qRecord.userAnswer?.points || [],
                        bppTarget,
                        edgeAcc
                    );
                    for (const pp of result.perPoint) {
                        html += `<p>Point ${pp.pointIndex + 1}: ` +
                            `${Math.round(pp.distance)} m (EdgeAcc: ${pp.edgeAcc} m) \u2192 ${pp.pointScore}</p>`;
                    }
                }
                break;
            }
            case 'EAE': {
                const eaeAnswers = qRecord.userAnswer as Record<number, { estimate: number | null; rulerDistance: number | null }> || {};
                for (let i = 0; i < _answerFeatures.length; i++) {
                    const feat = _answerFeatures[i];
                    const refValue = feat?.properties?.EdgeAcc_m || 50;
                    const entry = eaeAnswers[i];
                    const userEst = entry?.estimate;
                    const result = Scoring.scoreEAE(userEst ?? 0, refValue);
                    const mark = result.score >= 1 ? '\u2714' : result.score >= 0.5 ? '~' : '\u2718';
                    html += `<p>${mark} Feature ${i + 1}: ` +
                        `${userEst ?? '—'} m (reference: ${refValue} m)</p>`;
                }
                break;
            }
        }

        // Commentary from reference area
        const ra = TrainingData.getReferenceArea(qRecord.locationId);
        if (ra && ra.Commentary) {
            html += `<div class="commentary"><strong>Commentary:</strong> ${ra.Commentary}</div>`;
        }

        return html;
    }

    // ---------------------------------------------------------------
    // Public API
    // ---------------------------------------------------------------

    /** Get the current question's answer data before navigation. */
    function getAnswer(): void {
        saveCurrentFeatureAnswer();
        saveAnswer();
    }

    /** Score and return the current question record. */
    function finalise(): number {
        getAnswer();
        return scoreCurrentQuestion();
    }

    return {
        render,
        cleanup,
        showAnswer,
        getAnswer,
        finalise,
        scoreCurrentQuestion,
        get answerRevealed() { return _answerRevealed; },
    };
})();
