/**
 * question-val.ts — Validation Assessment question handler.
 *
 * Presents a classification form and boundary point placement for
 * validation data collection. No scoring, no answer reveal. State
 * is persisted to ValidationState (separate localStorage key).
 */

/** Full L3 vocabulary for the validation dropdown. */
const VALIDATION_L3_OPTIONS: string[] = [
    'Coral Reef', 'Coral Reef Bank', 'Coral Reef Flat',
    'High Intertidal Coral Reef', 'High Intertidal Sediment Reef',
    'Stromatolite Reef', 'Rocky Reef', 'Sandy Limestone Pavement',
    'Limestone Reef', 'Low Relief Rocky Reef', 'Paleo Coast Rocky Reef',
    'Intertidal Sediment', 'Sand Bank', 'Non-reef Bank',
    'Oceanic Lagoon Patch Coral Reef', 'Oceanic Lagoon Coral Reef',
    'Oceanic Rim Coral Reef', 'Oceanic Flow Coral Reef',
    'Oceanic Platform Coral Reef', 'Vegetated Cay', 'Unvegetated Cay',
    'Island', 'Mainland', 'Seagrass on Coral Reef',
    'Seagrass on Sediment', 'Oceanic vegetated sediments',
    'Oceanic Platform', 'Man Made', 'Unknown'
];

const QuestionVAL: QuestionHandler = (() => {
    let _bpp: ReturnType<typeof BPPInteraction.create> | null = null;
    let _indicatorLayer: ol.layer.Vector | null = null;
    let _extraIndicatorLayer: ol.layer.Vector | null = null;
    let _spawnPoints: any[] = [];
    let _savedPoints: [number, number][] | null = null;
    let _savedFields: {
        RB_Type_L3: string | null;
        FeatConf: string | null;
        TypeConf: string | null;
        Attachment: string | null;
        DepthCat: string | null;
        note: string | null;
    } | null = null;

    function renderControls(_ctx: QuestionContext): string {
        let html = '<div class="val-controls">';
        html += '<p class="val-instruction">Classify this feature and place the boundary points on the reef edge.</p>';

        // No reefs present checkbox
        html += '<div class="val-field val-no-reef-field">';
        html += '<label><input type="checkbox" id="val-no-reef"> No reefs present</label>';
        html += '</div>';

        // RB_Type_L3 dropdown
        html += '<div class="val-field val-classif-field">';
        html += '<label for="val-l3-select">Feature Type (L3)</label>';
        html += '<select id="val-l3-select"><option value="">— Select —</option>';
        for (const opt of VALIDATION_L3_OPTIONS) {
            html += `<option value="${opt}">${opt}</option>`;
        }
        html += '</select></div>';

        // FeatConf radio group
        html += '<div class="val-field val-classif-field">';
        html += '<label>Feature Confidence</label>';
        html += '<div class="val-radio-group" id="val-featconf">';
        for (const v of ['Very Low', 'Low', 'Medium', 'High']) {
            html += `<label><input type="radio" name="val-featconf" value="${v}"> ${v}</label>`;
        }
        html += '</div></div>';

        // TypeConf radio group
        html += '<div class="val-field val-classif-field">';
        html += '<label>Type Confidence</label>';
        html += '<div class="val-radio-group" id="val-typeconf">';
        for (const v of ['Very Low', 'Low', 'Medium', 'High']) {
            html += `<label><input type="radio" name="val-typeconf" value="${v}"> ${v}</label>`;
        }
        html += '</div></div>';

        // Attachment radio group
        html += '<div class="val-field val-classif-field">';
        html += '<label>Attachment</label>';
        html += '<div class="val-radio-group" id="val-attachment">';
        for (const v of ['Fringing', 'Isolated', 'Oceanic', 'Land']) {
            html += `<label><input type="radio" name="val-attachment" value="${v}"> ${v}</label>`;
        }
        html += '</div></div>';

        // DepthCat radio group
        html += '<div class="val-field val-classif-field">';
        html += '<label>Depth Category</label>';
        html += '<div class="val-radio-group" id="val-depthcat">';
        for (const v of ['Land', 'Surface', 'Intertidal', 'Very Shallow', 'Shallow', 'Deep']) {
            html += `<label><input type="radio" name="val-depthcat" value="${v}"> ${v}</label>`;
        }
        html += '</div></div>';

        // Note field
        html += '<div class="val-field">';
        html += '<label for="val-note">Note</label>';
        html += '<textarea id="val-note" class="val-note-input" rows="3" placeholder="Flag for review..."></textarea>';
        html += '</div>';

        html += '</div>';
        return html;
    }

    function wireInteractions(ctx: QuestionContext): void {
        if (!ctx.mapViewer || !ctx.block) return;
        const map = ctx.mapViewer.getMap();
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (!qRecord) return;
        const raId = qRecord.locationId;

        // Determine if locked (readonly)
        const valStore = ValidationState.load();
        const activeTab = ValidationState.getActiveTab(valStore);
        const readonly = activeTab.locked || ctx.isReview;

        // Identify target feature by ReefID match
        let targetFeature = ctx.answerFeatures[0];
        if (qRecord.reefId && ctx.answerFeatures.length > 1) {
            const match = ctx.answerFeatures.find(
                (f: any) => f.properties && f.properties.ReefID === qRecord.reefId
            );
            if (match) targetFeature = match;
        }

        // Load spawn points for the target feature's FeatIdx
        const targetFeatIdx = targetFeature?.properties?.FeatIdx ?? 0;
        _spawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, targetFeatIdx);
        if (_spawnPoints.length === 0 && targetFeatIdx !== 0) {
            _spawnPoints = TrainingData.getBoundaryPlacementPointsForRA(raId, 0);
        }

        // Get saved boundary points from ValidationState
        const batchNum = ctx.block.batch;
        const existingRecord = ValidationState.getFeatureRecord(activeTab, batchNum, ctx.questionIndex);
        const savedPoints = _savedPoints || (existingRecord?.boundaryPoints?.length ? existingRecord.boundaryPoints : null);

        if (_spawnPoints.length > 0) {
            _bpp = BPPInteraction.create({
                map,
                spawnPoints: _spawnPoints,
                savedPoints: savedPoints || null,
                readonly,
                disableLeash: true,
                onChanged: () => ctx.onAnswerChanged(),
            });
        }

        // Generate indicator points using seeded PRNG
        if (targetFeature && targetFeature.geometry) {
            const reefId = qRecord.locationId;
            const allPoints = GeoUtils.randomPointsInPolygon(targetFeature.geometry, 6, { seed: reefId });

            // Primary indicators (first 3)
            const primaryPoints = allPoints.slice(0, 3);
            const primarySource = new ol.source.Vector();
            for (const pt of primaryPoints) {
                primarySource.addFeature(new ol.Feature(new ol.geom.Point(pt)));
            }
            _indicatorLayer = new ol.layer.Vector({
                source: primarySource,
                style: new ol.style.Style({
                    image: new ol.style.Circle({
                        radius: 3,
                        fill: new ol.style.Fill({ color: '#000000' })
                    })
                })
            });
            map.addLayer(_indicatorLayer);

            // Extra indicators (next 3), hidden by default
            const extraPoints = allPoints.slice(3, 6);
            const extraSource = new ol.source.Vector();
            for (const pt of extraPoints) {
                extraSource.addFeature(new ol.Feature(new ol.geom.Point(pt)));
            }
            _extraIndicatorLayer = new ol.layer.Vector({
                source: extraSource,
                style: new ol.style.Style({
                    image: new ol.style.Circle({
                        radius: 3,
                        fill: new ol.style.Fill({ color: '#555555' })
                    })
                }),
                visible: false
            });
            map.addLayer(_extraIndicatorLayer);
        }

        // Wire extra points button
        const extraBtn = document.getElementById('val-extra-points-btn');
        if (extraBtn) {
            extraBtn.addEventListener('click', () => {
                if (_extraIndicatorLayer) {
                    const visible = !_extraIndicatorLayer.getVisible();
                    _extraIndicatorLayer.setVisible(visible);
                    extraBtn.textContent = visible ? 'Hide Extra Points' : 'Show Extra Points';
                }
            });
        }

        // Wire classification form change events
        const l3Select = document.getElementById('val-l3-select') as HTMLSelectElement | null;
        if (l3Select) {
            l3Select.addEventListener('change', () => ctx.onAnswerChanged());
        }

        const radioNames = ['val-featconf', 'val-typeconf', 'val-attachment', 'val-depthcat'];
        for (const name of radioNames) {
            const radios = document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`);
            radios.forEach(r => r.addEventListener('change', () => ctx.onAnswerChanged()));
        }

        // Wire no-reef checkbox
        const noReefCheckbox = document.getElementById('val-no-reef') as HTMLInputElement | null;
        if (noReefCheckbox) {
            noReefCheckbox.addEventListener('change', () => {
                applyNoReefState(noReefCheckbox.checked);
                ctx.onAnswerChanged();
            });
        }

        // Wire note field change
        const noteInput = document.getElementById('val-note') as HTMLTextAreaElement | null;
        if (noteInput) {
            noteInput.addEventListener('input', () => ctx.onAnswerChanged());
        }

        // Restore saved field values from ValidationState
        if (existingRecord) {
            restoreFieldsToDOM(existingRecord);
        } else if (_savedFields) {
            restoreFieldsToDOM(_savedFields);
        }

        // If readonly, disable all form controls
        if (readonly) {
            const controls = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
                '.val-controls select, .val-controls input, .val-controls textarea'
            );
            controls.forEach(c => c.disabled = true);
        }

        _savedPoints = null;
        _savedFields = null;
    }

    function restoreFieldsToDOM(record: {
        RB_Type_L3: string | null;
        FeatConf: string | null;
        TypeConf: string | null;
        Attachment: string | null;
        DepthCat: string | null;
        note?: string | null;
        noReef?: boolean;
    }): void {
        // Restore noReef checkbox state
        const noReefCheckbox = document.getElementById('val-no-reef') as HTMLInputElement | null;
        if (noReefCheckbox && record.noReef) {
            noReefCheckbox.checked = true;
            applyNoReefState(true);
        }

        const l3Select = document.getElementById('val-l3-select') as HTMLSelectElement | null;
        if (l3Select && record.RB_Type_L3) l3Select.value = record.RB_Type_L3;

        if (record.FeatConf) setRadioValue('val-featconf', record.FeatConf);
        if (record.TypeConf) setRadioValue('val-typeconf', record.TypeConf);
        if (record.Attachment) setRadioValue('val-attachment', record.Attachment);
        if (record.DepthCat) setRadioValue('val-depthcat', record.DepthCat);

        const noteInput = document.getElementById('val-note') as HTMLTextAreaElement | null;
        if (noteInput && record.note) noteInput.value = record.note;
    }

    /** Apply visual and interaction state when noReef checkbox changes. */
    function applyNoReefState(noReef: boolean): void {
        // Disable/enable classification fields
        const classifFields = document.querySelectorAll<HTMLElement>('.val-classif-field');
        classifFields.forEach(field => {
            field.style.opacity = noReef ? '0.4' : '1';
            const inputs = field.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select');
            inputs.forEach(input => input.disabled = noReef);
        });

        // Disable/enable boundary point dragging
        if (_bpp) {
            _bpp.setEnabled(!noReef);
        }
    }

    function setRadioValue(name: string, value: string): void {
        const radio = document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
        if (radio) radio.checked = true;
    }

    function getRadioValue(name: string): string | null {
        const checked = document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`);
        return checked ? checked.value : null;
    }

    function readFieldsFromDOM(): {
        RB_Type_L3: string | null;
        FeatConf: string | null;
        TypeConf: string | null;
        Attachment: string | null;
        DepthCat: string | null;
        note: string | null;
    } {
        const l3Select = document.getElementById('val-l3-select') as HTMLSelectElement | null;
        const noteInput = document.getElementById('val-note') as HTMLTextAreaElement | null;
        return {
            RB_Type_L3: l3Select?.value || null,
            FeatConf: getRadioValue('val-featconf'),
            TypeConf: getRadioValue('val-typeconf'),
            Attachment: getRadioValue('val-attachment'),
            DepthCat: getRadioValue('val-depthcat'),
            note: noteInput?.value || null,
        };
    }

    function saveAnswer(ctx: QuestionContext): AnswerResult {
        const points: [number, number][] = _bpp ? _bpp.getPoints() : [];
        const fields = readFieldsFromDOM();
        const noReefCheckbox = document.getElementById('val-no-reef') as HTMLInputElement | null;
        const noReef = noReefCheckbox?.checked || false;

        // Write to ValidationState
        const valStore = ValidationState.load();
        const activeTab = ValidationState.getActiveTab(valStore);
        const batchNum = ctx.block.batch;
        const qRecord = ctx.block.questions[ctx.questionIndex];

        const complete = checkComplete(points, fields, noReef);

        // Preserve accumulated timeSeconds from existing record
        const existingRec = ValidationState.getFeatureRecord(activeTab, batchNum, ctx.questionIndex);

        ValidationState.setFeatureRecord(activeTab, batchNum, ctx.questionIndex, {
            ReefID: qRecord.locationId,
            answered: complete,
            noReef,
            boundaryPoints: points,
            RB_Type_L3: fields.RB_Type_L3,
            FeatConf: fields.FeatConf,
            TypeConf: fields.TypeConf,
            Attachment: fields.Attachment,
            DepthCat: fields.DepthCat,
            note: fields.note,
            timeSeconds: existingRec ? existingRec.timeSeconds : 0,
            activePreset: existingRec ? existingRec.activePreset : null,
            perStyleVars: existingRec ? existingRec.perStyleVars : null,
            mapState: null,
        });
        ValidationState.save(valStore);

        return { userAnswer: { summary: true }, answered: complete };
    }

    function checkComplete(
        points: [number, number][],
        fields: { RB_Type_L3: string | null; FeatConf: string | null; TypeConf: string | null; Attachment: string | null; DepthCat: string | null },
        noReef?: boolean
    ): boolean {
        // If noReef is checked, the feature is complete regardless of other fields
        if (noReef) return true;
        // Need at least one boundary point moved AND all 5 fields filled
        const hasPoints = points.length > 0;
        const hasAllFields = !!(fields.RB_Type_L3 && fields.FeatConf &&
            fields.TypeConf && fields.Attachment && fields.DepthCat);
        return hasPoints && hasAllFields;
    }

    function isComplete(ctx: QuestionContext): boolean {
        const points: [number, number][] = _bpp ? _bpp.getPoints() : [];
        const fields = readFieldsFromDOM();
        const noReefCheckbox = document.getElementById('val-no-reef') as HTMLInputElement | null;
        const noReef = noReefCheckbox?.checked || false;
        return checkComplete(points, fields, noReef);
    }

    function score(_ctx: QuestionContext): number {
        return 0;
    }

    function scoreOffscreen(_qRecord: QuestionRecord, _answerFeatures: any[]): number {
        return 0;
    }

    function renderAnswerContent(_ctx: QuestionContext): string {
        return '';
    }

    function getOverlayDefaults(_isReview: boolean): OverlayConfig {
        return { reefs: false, labels: false, annotations: false };
    }

    function restoreAnswer(_ctx: QuestionContext, _userAnswer: any): void {
        // Validation restores from ValidationState in wireInteractions.
        // Nothing to stash here since the authoritative store is ValidationState.
    }

    function cleanup(map: any): void {
        if (_bpp) _bpp.cleanup();
        if (_indicatorLayer) map.removeLayer(_indicatorLayer);
        if (_extraIndicatorLayer) map.removeLayer(_extraIndicatorLayer);
        _bpp = null;
        _indicatorLayer = null;
        _extraIndicatorLayer = null;
        _spawnPoints = [];
        _savedPoints = null;
        _savedFields = null;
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

QuestionRegistry.register('VAL', QuestionVAL);
