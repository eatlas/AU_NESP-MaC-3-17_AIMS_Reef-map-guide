"use strict";
/**
 * app.ts — Application shell with hash-based router.
 *
 * Manages navigation between landing page, question screen, results
 * and review. Wires together the map viewer, enhancement controls and
 * state management.
 *
 * URL format: #/q/{mode}/{batch}/{index}
 */
const App = (() => {
    let mapViewer = null;
    let enhancementControls = null;
    let currentRoute = null;
    let _activeSessionKey = null;
    let _activeQuestionIndex = -1;
    let _staticLandingHtml = '';
    // === URL HELPERS ===
    /** Build the URL base path for a session (without trailing index). */
    function sessionBasePath(mode, batch) {
        return mode + '/' + batch;
    }
    // === ROUTER ===
    function getRoute() {
        const hash = window.location.hash || '#/';
        const parts = hash.substring(2).split('/');
        return { path: parts[0] || '', params: parts.slice(1) };
    }
    function navigate(hash) {
        window.location.hash = hash;
    }
    function handleRoute() {
        const route = getRoute();
        currentRoute = route;
        // Clear active question tracking when leaving question screens
        if (route.path !== 'q' && route.path !== 'review') {
            _activeSessionKey = null;
            _activeQuestionIndex = -1;
        }
        switch (route.path) {
            case '':
                renderLanding();
                break;
            case 'pool': {
                // #/pool/{mode}
                const mode = route.params[0] || 'tutorial';
                if (mode === 'validate') {
                    renderValidationLanding();
                }
                else {
                    renderPool(mode);
                }
                break;
            }
            case 'q': {
                // #/q/{mode}/{batch}/{index}
                const mode = route.params[0];
                const batch = parseInt(route.params[1], 10);
                const index = parseInt(route.params[2], 10) || 0;
                renderQuestion(mode, batch, index);
                break;
            }
            case 'results': {
                // #/results/{mode}/{batch}
                const mode = route.params[0];
                const batch = parseInt(route.params[1], 10);
                renderResults(mode, batch);
                break;
            }
            case 'review': {
                // #/review/{mode}/{batch}/{index}
                const mode = route.params[0];
                const batch = parseInt(route.params[1], 10);
                const index = parseInt(route.params[2], 10) || 0;
                renderReview(mode, batch, index);
                break;
            }
            case 'video': {
                // #/video/{mode}/{batch}/{section}
                const mode = route.params[0];
                const batch = parseInt(route.params[1], 10);
                const section = route.params[2];
                renderVideo(mode, batch, section);
                break;
            }
            default:
                renderLanding();
        }
    }
    // === LANDING PAGE ===
    function renderLanding() {
        // Restore the static landing page HTML if we navigated away.
        const app = document.getElementById('app');
        if (!app.querySelector('.landing')) {
            app.innerHTML = _staticLandingHtml;
        }
        // Populate the batch sections container with pool navigation buttons.
        const container = document.getElementById('batch-sections');
        if (!container)
            return;
        let html = '<div class="landing-buttons">';
        html += '<button class="landing-btn" data-pool="tutorial">Tutorial</button>';
        html += '<button class="landing-btn" data-pool="test">Test</button>';
        html += '<button class="landing-btn" data-pool="validate">Validate</button>';
        html += '</div>';
        container.innerHTML = html;
        container.querySelectorAll('.landing-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const pool = btn.dataset.pool;
                navigate('#/pool/' + pool);
            });
        });
    }
    // === POOL PAGE ===
    const POOL_INTRO = {
        tutorial: '<p>Work through tutorial exercises at your own pace. Each question has a ' +
            '<strong>Show Answer</strong> button that reveals the correct answer, reference overlays ' +
            'and curator commentary. Use these to build familiarity with reef types, boundary ' +
            'placement standards and the satellite imagery before attempting a test.</p>',
        test: '<p>Test your consistency against curated reference sites. Questions are scored ' +
            'automatically in the browser. At the end of each batch you receive a score breakdown ' +
            'by question type that can be copied as a summary for record-keeping.</p>',
        validation: '<p>Validation exercises are used to measure inter-operator agreement on reef ' +
            'boundary mapping. Each batch presents a set of locations to digitise. Your responses ' +
            'are compared against the reference mapping to quantify consistency across the team. ' +
            'Complete each batch in a single sitting where possible.</p>',
    };
    function renderPool(mode) {
        const app = document.getElementById('app');
        const title = mode === 'tutorial' ? 'Tutorial' : mode === 'test' ? 'Test' : 'Validation';
        app.innerHTML = '<div class="pool-page">' +
            '<div class="pool-header">' +
            '<button class="back-btn" id="pool-back">&larr; Back</button>' +
            '<h1>' + title + '</h1>' +
            '</div>' +
            '<div class="pool-intro">' + (POOL_INTRO[mode] || '') + '</div>' +
            '<div class="batch-sections" id="pool-batches"><p class="loading">Loading batches...</p></div>' +
            '</div>';
        document.getElementById('pool-back').addEventListener('click', () => {
            navigate('#/');
        });
        const container = document.getElementById('pool-batches');
        TrainingData.loadBatches(mode).then(batches => {
            if (batches.length === 0) {
                container.innerHTML = '<p>No batches available.</p>';
                return;
            }
            const sessions = AppState.listBlocks();
            const sessionMap = {};
            for (const s of sessions) {
                sessionMap[s.sessionKey] = s;
            }
            let html = '';
            // Group by difficulty (case-insensitive)
            const easyBatches = batches.filter(b => b.difficulty.toLowerCase() === 'easy');
            const mixedBatches = batches.filter(b => b.difficulty.toLowerCase() !== 'easy');
            if (easyBatches.length > 0 && mixedBatches.length > 0) {
                html += renderBatchSection('Easy', mode, easyBatches, sessionMap);
                html += renderBatchSection('Mixed', mode, mixedBatches, sessionMap);
            }
            else {
                html += renderBatchSection('', mode, batches, sessionMap);
            }
            container.innerHTML = html;
            // Wire tile clicks
            container.querySelectorAll('.batch-tile').forEach(tile => {
                tile.addEventListener('click', () => {
                    const tileMode = tile.dataset.mode;
                    const batch = parseInt(tile.dataset.batch, 10);
                    const key = AppState.sessionKey(tileMode, batch);
                    const block = sessionMap[key];
                    let resumeIndex = 0;
                    if (block && block.questions) {
                        for (let i = 0; i < block.questions.length; i++) {
                            if (!block.questions[i] || !block.questions[i].answered) {
                                resumeIndex = i;
                                break;
                            }
                            if (i === block.questions.length - 1)
                                resumeIndex = i;
                        }
                    }
                    navigate('#/q/' + tileMode + '/' + batch + '/' + resumeIndex);
                });
            });
        }).catch(() => {
            container.innerHTML = '<p>Could not load batch data.</p>';
        });
    }
    function renderBatchSection(title, mode, batches, sessionMap) {
        let html = '<div class="batch-section">';
        if (title)
            html += '<h3>' + title + '</h3>';
        html += '<div class="batch-grid">';
        for (const b of batches) {
            const key = AppState.sessionKey(mode, b.batchNumber);
            const block = sessionMap[key];
            const total = b.questions.length;
            let answered = 0;
            if (block && block.questions) {
                // Only count answers for questions still in the current batch
                const batchRAIDs = new Set(b.questions.map(q => q.RA_ID));
                for (let i = 0; i < block.questions.length; i++) {
                    if (block.questions[i] && block.questions[i].answered &&
                        batchRAIDs.has(block.questions[i].locationId)) {
                        answered++;
                    }
                }
            }
            const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
            const completedClass = block && block.completed ? ' completed' : '';
            const startedClass = answered > 0 && !(block === null || block === void 0 ? void 0 : block.completed) ? ' started' : '';
            html += `<div class="batch-tile${completedClass}${startedClass}" data-mode="${mode}" data-batch="${b.batchNumber}">`;
            html += `<span class="batch-number">${b.batchNumber}</span>`;
            html += `<span class="batch-difficulty">${b.difficulty}</span>`;
            html += `<div class="batch-progress"><div class="batch-progress-fill" style="width:${pct}%"></div></div>`;
            html += `<span class="batch-fraction">${answered}/${total}</span>`;
            html += '</div>';
        }
        html += '</div></div>';
        return html;
    }
    // === QUESTION SCREEN ===
    /** Get the section index (0-based) for a given question index.
     *  Returns which type-section the question belongs to. */
    function getSectionIndex(questions, questionIndex) {
        var _a;
        let sectionIdx = 0;
        let prevType = ((_a = questions[0]) === null || _a === void 0 ? void 0 : _a.questionType) || '';
        for (let i = 1; i <= questionIndex; i++) {
            if (questions[i].questionType !== prevType) {
                sectionIdx++;
                prevType = questions[i].questionType;
            }
        }
        return sectionIdx;
    }
    function renderQuestion(mode, batch, index) {
        renderQuestionInternal(mode, batch, index, false);
    }
    function renderQuestionInternal(mode, batch, index, isReview) {
        const key = AppState.sessionKey(mode, batch);
        let block = AppState.getBlock(key);
        const app = document.getElementById('app');
        app.innerHTML = '<div class="loading">Loading...</div>';
        const batchMode = (mode === 'test') ? 'test' : (mode === 'validate') ? 'validate' : 'tutorial';
        TrainingData.loadBatches(batchMode).then(batches => {
            const batchData = batches.find(b => b.batchNumber === batch);
            if (!batchData) {
                navigate('#/');
                return;
            }
            if (!block || block.questions.length === 0) {
                // Fresh block — create from batch data
                if (!block) {
                    block = AppState.createBlock(key, mode, batch, batchData.difficulty);
                }
                block.questions = batchData.questions.map((q, i) => ({
                    questionIndex: i,
                    locationId: q.RA_ID,
                    reefId: q.ReefID || '',
                    questionType: q.questionType,
                    userAnswer: null,
                    score: 0,
                    answered: false,
                }));
            }
            else {
                // Existing block — reconcile against current batch data
                reconcileBlock(block, batchData);
            }
            syncValidationAnswered(block);
            AppState.saveBlock(block);
            // Clamp index if it exceeds the reconciled question count
            if (index >= block.questions.length) {
                index = Math.max(0, block.questions.length - 1);
            }
            renderQuestionWithBlock(mode, batch, index, isReview, block);
        }).catch(() => {
            navigate('#/');
        });
    }
    /** Reconcile a stored block against the current batch JSON.
     *  Removes questions no longer in the batch and adds new ones. */
    function reconcileBlock(block, batchData) {
        const batchQuestions = batchData.questions;
        const batchRAIDs = new Set(batchQuestions.map(q => q.RA_ID));
        const existingByRA = new Map();
        for (const q of block.questions) {
            existingByRA.set(q.locationId, q);
        }
        // Identify removed questions
        const removedCount = block.questions.filter(q => !batchRAIDs.has(q.locationId)).length;
        if (removedCount > 0) {
            console.warn(`[Reef Map Guide] Reconciliation: ${removedCount} question(s) removed from batch ${block.batch} (reference areas disabled or changed).`);
        }
        // Build reconciled question list from batch data order
        const reconciled = [];
        let addedCount = 0;
        for (let i = 0; i < batchQuestions.length; i++) {
            const bq = batchQuestions[i];
            const existing = existingByRA.get(bq.RA_ID);
            if (existing) {
                // Preserve existing answer state, update index and reefId
                reconciled.push(Object.assign(Object.assign({}, existing), { questionIndex: i, reefId: bq.ReefID || existing.reefId || '', questionType: bq.questionType }));
            }
            else {
                // New question
                addedCount++;
                reconciled.push({
                    questionIndex: i,
                    locationId: bq.RA_ID,
                    reefId: bq.ReefID || '',
                    questionType: bq.questionType,
                    userAnswer: null,
                    score: 0,
                    answered: false,
                });
            }
        }
        if (addedCount > 0) {
            console.warn(`[Reef Map Guide] Reconciliation: ${addedCount} new question(s) added to batch ${block.batch}.`);
        }
        block.questions = reconciled;
        // Reconcile ValidationState if this is a validation batch
        if (block.mode === 'validate') {
            reconcileValidationState(block, batchQuestions);
        }
    }
    /** Reconcile the ValidationState positional array to match the new batch question order. */
    function reconcileValidationState(block, batchQuestions) {
        const valStore = ValidationState.load();
        const valTab = ValidationState.getActiveTab(valStore);
        const oldRecords = valTab.batches[block.batch];
        if (!oldRecords || oldRecords.length === 0)
            return;
        // Build lookup from ReefID to old record
        const oldByReefID = new Map();
        for (const rec of oldRecords) {
            if (rec.ReefID) {
                oldByReefID.set(rec.ReefID, rec);
            }
        }
        // Build new array in batch question order
        const newRecords = [];
        for (let i = 0; i < batchQuestions.length; i++) {
            const bq = batchQuestions[i];
            // Match by RA_ID (used as ReefID in ValidationState)
            const existing = oldByReefID.get(bq.RA_ID);
            if (existing) {
                newRecords.push(existing);
            }
            else {
                // Empty record for new question
                newRecords.push({
                    ReefID: bq.RA_ID,
                    answered: false,
                    boundaryPoints: [],
                    RB_Type_L3: null,
                    FeatConf: null,
                    TypeConf: null,
                    Attachment: null,
                    DepthCat: null,
                    note: null,
                    timeSeconds: 0,
                    activePreset: null,
                    perStyleVars: null,
                    mapState: null,
                });
            }
        }
        if (oldRecords.length !== newRecords.length || oldRecords.some((r, i) => r.ReefID !== newRecords[i].ReefID)) {
            console.warn(`[Reef Map Guide] Reconciliation: ValidationState for batch ${block.batch} realigned (${oldRecords.length} → ${newRecords.length} records).`);
            valTab.batches[block.batch] = newRecords;
            ValidationState.save(valStore);
        }
    }
    /** Sync answered state from ValidationState into block questions (validate mode only). */
    function syncValidationAnswered(block) {
        if (block.mode !== 'validate')
            return;
        const valStore = ValidationState.load();
        const valTab = ValidationState.getActiveTab(valStore);
        const batchRecords = valTab.batches[block.batch];
        if (!batchRecords)
            return;
        let changed = false;
        for (let i = 0; i < block.questions.length && i < batchRecords.length; i++) {
            const valAnswered = batchRecords[i].answered;
            if (block.questions[i].answered !== valAnswered) {
                block.questions[i].answered = valAnswered;
                changed = true;
            }
        }
        if (changed) {
            AppState.saveBlock(block);
        }
    }
    function renderQuestionWithBlock(mode, batch, index, isReview, block) {
        var _a;
        const sessionKey = block.sessionKey;
        const totalQuestions = block.questions.length;
        _activeSessionKey = sessionKey;
        _activeQuestionIndex = index;
        AppState.updateProgress(sessionKey, index);
        if (index >= totalQuestions) {
            navigate('#/results/' + sessionBasePath(mode, batch));
            return;
        }
        const app = document.getElementById('app');
        app.innerHTML = buildQuestionLayout(block, index, isReview);
        const base = sessionBasePath(mode, batch);
        // Initialise map
        const mapEl = document.getElementById('map');
        mapViewer = new MapViewer(mapEl);
        // Restore per-question mapState if available
        const qRecord = block.questions[index];
        if (qRecord && qRecord.mapState) {
            // Restore full perStyleVars from block-level state first, then apply preset
            if (block.enhancementState && block.enhancementState.perStyleVars) {
                mapViewer.setMapState({
                    activePreset: qRecord.mapState.activePreset || block.enhancementState.activePreset,
                    perStyleVars: block.enhancementState.perStyleVars
                });
            }
            else if (qRecord.mapState.activePreset) {
                mapViewer.applyPreset(qRecord.mapState.activePreset);
            }
            if (qRecord.mapState.center) {
                mapViewer.getMap().getView().setCenter(qRecord.mapState.center);
            }
            if (qRecord.mapState.zoom) {
                mapViewer.getMap().getView().setZoom(qRecord.mapState.zoom);
            }
        }
        else if (block.enhancementState && block.enhancementState.perStyleVars) {
            mapViewer.setMapState({
                activePreset: block.enhancementState.activePreset,
                perStyleVars: block.enhancementState.perStyleVars
            });
        }
        else if (block.enhancementState && block.enhancementState.activePreset) {
            mapViewer.applyPreset(block.enhancementState.activePreset);
        }
        // In validation mode, restore per-feature style settings if stored
        if (mode === 'validate') {
            const valStore = ValidationState.load();
            const valTab = ValidationState.getActiveTab(valStore);
            const valRec = ValidationState.getFeatureRecord(valTab, batch, index);
            if (valRec && valRec.perStyleVars) {
                mapViewer.setMapState({
                    activePreset: valRec.activePreset || undefined,
                    perStyleVars: valRec.perStyleVars
                });
            }
            else if (valRec && valRec.activePreset) {
                mapViewer.applyPreset(valRec.activePreset);
            }
        }
        // Sync image style radio button to match the actual map preset
        const actualPreset = mapViewer.getActivePreset();
        const styleRadios = document.querySelectorAll('input[name="img-style"]');
        styleRadios.forEach((radio) => {
            radio.checked = (radio.value === actualPreset);
        });
        // Initialise enhancement controls
        const enhContainer = document.getElementById('enhancement-container');
        enhancementControls = new EnhancementControls(enhContainer, mapViewer);
        // Wire style radio buttons
        styleRadios.forEach((radio) => {
            radio.addEventListener('change', function () {
                mapViewer.applyPreset(this.value);
                enhancementControls.syncFromMap();
            });
        });
        // Wire overlay toggles
        document.getElementById('toggle-reefs').addEventListener('change', function () {
            mapViewer.setOverlayVisible('reefs', this.checked);
        });
        const toggleLabels = document.getElementById('toggle-labels');
        if (toggleLabels) {
            toggleLabels.addEventListener('change', function () {
                mapViewer.setOverlayVisible('labels', this.checked);
            });
        }
        const toggleNotes = document.getElementById('toggle-notes');
        if (toggleNotes) {
            toggleNotes.addEventListener('change', function () {
                mapViewer.setOverlayVisible('annotations', this.checked);
            });
        }
        // Wire hide overlays toggle
        let overlaysSaved = null;
        const hideOverlaysBtn = document.getElementById('hide-overlays-btn');
        hideOverlaysBtn.addEventListener('click', () => {
            if (overlaysSaved === null) {
                overlaysSaved = mapViewer.hideAllOverlays();
                hideOverlaysBtn.textContent = 'Show Overlays';
                hideOverlaysBtn.classList.add('active');
            }
            else {
                mapViewer.restoreOverlays(overlaysSaved);
                overlaysSaved = null;
                hideOverlaysBtn.textContent = 'Hide Overlays';
                hideOverlaysBtn.classList.remove('active');
            }
        });
        // Wire home button
        document.getElementById('nav-home').addEventListener('click', () => {
            saveCurrentState(sessionKey, index, block);
            navigate('#/');
        });
        // Wire pool back button
        document.getElementById('nav-pool-back').addEventListener('click', () => {
            saveCurrentState(sessionKey, index, block);
            navigate('#/pool/' + mode);
        });
        // Wire collapse toggle
        document.getElementById('panel-collapse-toggle').addEventListener('click', function () {
            const panel = document.querySelector('.left-panel');
            panel.classList.toggle('collapsed');
            this.textContent = panel.classList.contains('collapsed') ? '\u25B6' : '\u25C0';
            setTimeout(() => { mapViewer.updateSize(); }, 250);
        });
        // Wire reset view button
        document.getElementById('reset-view-btn').addEventListener('click', () => {
            mapViewer.resetView();
        });
        // Wire clickable progress dots
        const dotsContainer = document.querySelector('.progress-dots');
        if (dotsContainer) {
            dotsContainer.addEventListener('click', (e) => {
                const target = e.target;
                if (target.classList.contains('dot') && target.dataset.index !== undefined) {
                    const targetIndex = parseInt(target.dataset.index, 10);
                    if (targetIndex !== index) {
                        saveCurrentState(sessionKey, index, block);
                        if (isReview) {
                            navigate('#/review/' + base + '/' + targetIndex);
                        }
                        else {
                            navigate('#/q/' + base + '/' + targetIndex);
                        }
                    }
                }
                if (target.classList.contains('dot-video-marker') && target.dataset.section !== undefined) {
                    const sectionIdx = target.dataset.section;
                    saveCurrentState(sessionKey, index, block);
                    navigate('#/video/' + base + '/' + sectionIdx);
                }
            });
        }
        // Load training data and apply to map
        TrainingData.load().then(() => {
            if (index < totalQuestions) {
                const q = block.questions[index];
                const ra = TrainingData.getReferenceArea(q.locationId);
                if (ra) {
                    const features = TrainingData.getAnswerFeaturesForRA(ra.RA_ID);
                    const annotations = TrainingData.getAnnotationsForRA(ra.RA_ID);
                    mapViewer.setBbox(ra.bbox);
                    mapViewer.setReefFeatures(features);
                    mapViewer.setAnnotationPoints(annotations);
                    // Only fit bounds if not restoring a saved mapState
                    if (!(qRecord && qRecord.mapState && qRecord.mapState.center)) {
                        mapViewer.fitBounds(ra.bbox, { padding: [20, 20, 20, 20] });
                    }
                    // Update position label
                    const posEl = document.querySelector('.position');
                    if (posEl)
                        posEl.textContent = `Q ${index + 1} of ${totalQuestions}`;
                    // Update type label
                    const typeNameMap = {
                        'SAR': 'Spot All Reefs',
                        'L2': 'Classify L2',
                        'L3': 'Classify L3 + Conf',
                        'BPP': 'Boundary Placement',
                        'EAE': 'Edge Accuracy',
                        'VAL': 'Validation Assessment',
                    };
                    const typeEl = document.querySelector('.question-type');
                    if (typeEl) {
                        const typeName = typeNameMap[q.questionType] || q.questionType;
                        const region = ra.RegionName || '';
                        typeEl.textContent = typeName + (region ? ' \u2014 ' + region : '');
                    }
                    // Render question controls via Questions module
                    const answerFeatures = features.features || [];
                    Questions.render(mapViewer, block, index, mode, answerFeatures, isReview);
                    // Display reference area and reef IDs
                    const metaEl = document.getElementById('question-meta');
                    if (metaEl) {
                        metaEl.innerHTML =
                            `<span class="question-meta-ids">RA: ${escapeHtml(q.locationId)} | Reef: ${escapeHtml(q.reefId || ra.RA_ID)}</span>` +
                                `<button id="reset-question-btn" class="btn-small btn-reset-question" title="Reset this question to unanswered state">Reset Question</button>`;
                        document.getElementById('reset-question-btn').addEventListener('click', () => {
                            resetQuestion(block, index, mode, batch, sessionKey, isReview);
                        });
                    }
                    // Start interaction timer for validation mode
                    if (mode === 'validate') {
                        ValidationTimer.start(block.batch, index);
                    }
                }
            }
        }).catch(err => {
            console.warn('Training data not available:', err.message);
        });
        // Wire navigation buttons
        const prevBtn = document.getElementById('nav-prev');
        const nextBtn = document.getElementById('nav-next');
        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                saveCurrentState(sessionKey, index, block);
                if (isReview) {
                    if (index > 0)
                        navigate('#/review/' + base + '/' + (index - 1));
                }
                else {
                    if (index > 0)
                        navigate('#/q/' + base + '/' + (index - 1));
                }
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                saveCurrentState(sessionKey, index, block);
                if (isReview) {
                    if (index < totalQuestions - 1) {
                        navigate('#/review/' + base + '/' + (index + 1));
                    }
                    else {
                        navigate('#/results/' + base);
                    }
                }
                else {
                    if (index < totalQuestions - 1) {
                        // In tutorial mode, insert video page at section boundaries
                        if (mode === 'tutorial' && block.questions[index + 1] &&
                            block.questions[index].questionType !== block.questions[index + 1].questionType) {
                            const sectionIdx = getSectionIndex(block.questions, index);
                            navigate('#/video/' + base + '/' + sectionIdx);
                        }
                        else {
                            navigate('#/q/' + base + '/' + (index + 1));
                        }
                    }
                }
            });
        }
        // Wire show answer button (tutorial mode)
        const showAnswerBtn = document.getElementById('nav-show-answer');
        if (showAnswerBtn) {
            showAnswerBtn.addEventListener('click', () => {
                Questions.finalise();
                Questions.showAnswer();
                saveCurrentState(sessionKey, index, block);
                showAnswerBtn.style.display = 'none';
                const nextBtn = document.getElementById('nav-next');
                const finishBtn = document.getElementById('nav-finish-tutorial');
                if (nextBtn)
                    nextBtn.style.display = '';
                if (finishBtn)
                    finishBtn.style.display = '';
            });
            if ((_a = block.questions[index]) === null || _a === void 0 ? void 0 : _a.answered) {
                showAnswerBtn.style.display = 'none';
                const nextBtn = document.getElementById('nav-next');
                const finishBtn = document.getElementById('nav-finish-tutorial');
                if (nextBtn)
                    nextBtn.style.display = '';
                if (finishBtn)
                    finishBtn.style.display = '';
            }
        }
        // Wire finish button (test mode)
        const finishBtn = document.getElementById('nav-finish');
        if (finishBtn) {
            finishBtn.addEventListener('click', () => {
                const answered = block.questions.filter(q => q.answered).length;
                const total = block.questions.length;
                if (answered < total) {
                    if (!confirm(`You have answered ${answered} of ${total} questions. Finish anyway?`)) {
                        return;
                    }
                }
                saveCurrentState(sessionKey, index, block);
                for (let i = 0; i < block.questions.length; i++) {
                    if (block.questions[i].answered && block.questions[i].score === 0) {
                        const raData = TrainingData.getReferenceArea(block.questions[i].locationId);
                        if (raData) {
                            const af = TrainingData.getAnswerFeaturesForRA(raData.RA_ID);
                            Questions.scoreOffscreen(block.questions[i], block.questions[i].questionType, af.features || []);
                        }
                    }
                }
                AppState.completeBlock(sessionKey);
                AppState.saveBlock(block);
                navigate('#/results/' + base);
            });
        }
        // Wire finish tutorial button
        const finishTutorialBtn = document.getElementById('nav-finish-tutorial');
        if (finishTutorialBtn) {
            finishTutorialBtn.addEventListener('click', () => {
                saveCurrentState(sessionKey, index, block);
                for (let i = 0; i < block.questions.length; i++) {
                    if (block.questions[i].answered && block.questions[i].score === 0) {
                        const raData = TrainingData.getReferenceArea(block.questions[i].locationId);
                        if (raData) {
                            const af = TrainingData.getAnswerFeaturesForRA(raData.RA_ID);
                            Questions.scoreOffscreen(block.questions[i], block.questions[i].questionType, af.features || []);
                        }
                    }
                }
                AppState.completeBlock(sessionKey);
                AppState.saveBlock(block);
                navigate('#/results/' + base);
            });
        }
        // Wire finish validate button
        const finishValidateBtn = document.getElementById('nav-finish-validate');
        if (finishValidateBtn) {
            finishValidateBtn.addEventListener('click', () => {
                const answered = block.questions.filter(q => q.answered).length;
                const total = block.questions.length;
                if (answered < total) {
                    if (!confirm(`You have answered ${answered} of ${total} features. Finish anyway?`)) {
                        return;
                    }
                }
                saveCurrentState(sessionKey, index, block);
                AppState.completeBlock(sessionKey);
                AppState.saveBlock(block);
                navigate('#/results/' + base);
            });
        }
        // Wire results button (review mode)
        const resultsBtn = document.getElementById('nav-results');
        if (resultsBtn) {
            resultsBtn.addEventListener('click', () => {
                navigate('#/results/' + base);
            });
        }
    }
    function buildQuestionLayout(block, index, isReview) {
        var _a, _b;
        // Build style radio list from known presets
        const presetData = [
            { key: 's2-alltide', label: 'S2 All Tide' },
            { key: 's2-lowtide', label: 'S2 Low Tide' },
            { key: 's2-infrared', label: 'S2 Infrared' },
            { key: 's2-lowtide-red', label: 'S2 Low Tide Red' },
            { key: 's2-alltide-red', label: 'S2 All Tide Red' },
            { key: 's2-alltide-green', label: 'S2 All Tide Green' },
            { key: 's2-alltide-local', label: 'S2 All Tide Local' },
            { key: 's2-lowtide-local', label: 'S2 Low Tide Local' },
            { key: 'cs-s2-r1-deepfalse', label: 'Coral Sea DeepFalse R1' },
            { key: 'cs-s2-r2-deepfalse', label: 'Coral Sea DeepFalse R2' },
            { key: 'cs-s2-r1-truecolour', label: 'Coral Sea TrueColour R1' },
            { key: 'cs-s2-r1-infrared', label: 'Coral Sea Infrared R1' }
        ];
        const activePreset = (block.enhancementState && block.enhancementState.activePreset) || 's2-alltide';
        let styleListHtml = '';
        for (const p of presetData) {
            const checked = p.key === activePreset ? ' checked' : '';
            styleListHtml += `<label><input type="radio" name="img-style" value="${p.key}"${checked}> ${p.label}</label>`;
        }
        // Progress dots grouped by section
        const totalQ = block.questions ? block.questions.length : 0;
        let dotsHtml = '';
        let currentSection = '';
        let sectionBoundaryCount = 0;
        // For validation mode, load note state for dot colouring
        let valNotes = {};
        if (block.mode === 'validate') {
            const valStore = ValidationState.load();
            const valTab = ValidationState.getActiveTab(valStore);
            const batchRecords = valTab.batches[block.batch];
            if (batchRecords) {
                for (let i = 0; i < batchRecords.length; i++) {
                    if (batchRecords[i].note)
                        valNotes[i] = true;
                }
            }
        }
        for (let d = 0; d < Math.max(totalQ, index + 1); d++) {
            const qType = ((_a = block.questions[d]) === null || _a === void 0 ? void 0 : _a.questionType) || '';
            if (qType !== currentSection && d > 0) {
                if (block.mode === 'tutorial') {
                    dotsHtml += `<span class="dot-video-marker" data-section="${sectionBoundaryCount}" title="Video page">&#9654;</span>`;
                }
                else {
                    dotsHtml += '<span class="dot-separator"></span>';
                }
                sectionBoundaryCount++;
            }
            currentSection = qType;
            let dotClass = 'dot';
            if (d === index)
                dotClass += ' current';
            else if (block.questions && block.questions[d] && block.questions[d].answered)
                dotClass += ' filled';
            if (valNotes[d])
                dotClass += ' noted';
            dotsHtml += `<span class="${dotClass}" data-index="${d}"></span>`;
        }
        // Determine per-section position
        let sectionStart = 0;
        let sectionCount = 0;
        const currentType = ((_b = block.questions[index]) === null || _b === void 0 ? void 0 : _b.questionType) || '';
        for (let d = 0; d < block.questions.length; d++) {
            if (block.questions[d].questionType === currentType) {
                sectionCount++;
                if (d < index)
                    sectionStart++;
            }
        }
        const posInSection = sectionStart + 1;
        // Mode label
        let modeLabel;
        if (block.mode === 'validate') {
            modeLabel = 'Validate \u00B7 Batch ' + block.batch;
        }
        else {
            modeLabel = block.mode.charAt(0).toUpperCase() + block.mode.slice(1) +
                ' \u00B7 ' + block.difficulty;
        }
        // Bottom panel: question controls rendered by Questions module, nav buttons built here
        let navHtml = '<div class="nav-buttons">';
        if (isReview) {
            if (index > 0)
                navHtml += '<button id="nav-prev">Prev</button>';
            if (index < totalQ - 1)
                navHtml += '<button id="nav-next">Next</button>';
            navHtml += '<button id="nav-results" class="btn-primary">Results</button>';
        }
        else {
            if (index > 0)
                navHtml += '<button id="nav-prev">Prev</button>';
            if (block.mode === 'tutorial') {
                navHtml += '<button id="nav-show-answer" class="btn-primary btn-show-answer">Show Answer</button>';
                if (index < totalQ - 1) {
                    navHtml += '<button id="nav-next" class="btn-primary" style="display:none;margin-left:auto">Next Question</button>';
                }
                else {
                    navHtml += '<button id="nav-finish-tutorial" class="btn-primary" style="display:none;margin-left:auto">Finish</button>';
                }
            }
            else if (block.mode === 'validate') {
                const answeredCount = block.questions.filter(q => q.answered).length;
                if (index < totalQ - 1) {
                    navHtml += '<button id="nav-next">Next</button>';
                    navHtml += '<button id="nav-finish-validate" class="btn-finish-deemph">Finish Batch</button>';
                    navHtml += `<span class="answered-count">${answeredCount}/${totalQ} answered</span>`;
                }
                else {
                    navHtml += '<button id="nav-finish-validate" class="btn-primary">Finish Batch</button>';
                    navHtml += `<span class="answered-count">${answeredCount}/${totalQ} answered</span>`;
                }
            }
            else {
                if (block.mode === 'test') {
                    const answeredCount = block.questions.filter(q => q.answered).length;
                    if (index < totalQ - 1) {
                        navHtml += '<button id="nav-finish" class="btn-finish-deemph">Finish Test</button>';
                        navHtml += `<span class="answered-count">${answeredCount}/${totalQ} answered</span>`;
                        navHtml += '<button id="nav-next">Next</button>';
                    }
                    else {
                        navHtml += `<span class="answered-count">${answeredCount}/${totalQ} answered</span>`;
                        navHtml += '<button id="nav-finish">Finish Test</button>';
                    }
                }
                else {
                    if (index < totalQ - 1)
                        navHtml += '<button id="nav-next">Next</button>';
                }
            }
        }
        navHtml += '</div>';
        const modeClass = block.mode === 'validate' ? ' mode-validate' : '';
        // Pool back button label
        const poolLabel = block.mode === 'validate' ? 'Validation'
            : block.mode === 'test' ? 'Test' : 'Tutorial';
        return '<div class="question-screen' + modeClass + '">' +
            // Top bar
            '<div class="top-bar">' +
            '<button class="home-btn" id="nav-home" title="Back to home">\u2302</button>' +
            `<button class="pool-back-btn" id="nav-pool-back" title="Back to ${poolLabel}">\u2190 ${poolLabel}</button>` +
            `<span class="mode-label">${modeLabel}</span>` +
            '<span class="question-type">\u2014</span>' +
            `<span class="position">Q ${posInSection}/${sectionCount}</span>` +
            `<div class="progress-dots">${dotsHtml}</div>` +
            '</div>' +
            // Main area
            '<div class="main-area">' +
            // Left panel
            '<div class="left-panel">' +
            '<button class="collapse-toggle" id="panel-collapse-toggle">\u25C0</button>' +
            '<div class="panel-content">' +
            '<div class="panel-section-title">Image Style</div>' +
            `<div class="style-list">${styleListHtml}</div>` +
            '<div class="panel-section-title" style="margin-top:10px">Overlays</div>' +
            '<button class="btn-small hide-overlays-btn" id="hide-overlays-btn">Hide Overlays</button>' +
            '<div class="overlay-toggles">' +
            '<label><input type="checkbox" id="toggle-reefs"> Outlines</label>' +
            (block.mode !== 'validate' ? '<label><input type="checkbox" id="toggle-labels"> Labels</label>' : '') +
            (block.mode !== 'validate' ? '<label><input type="checkbox" id="toggle-notes"> Notes</label>' : '') +
            '</div>' +
            (block.mode === 'validate' ? '<button class="btn-small" id="val-extra-points-btn" style="margin-top:8px">Show Extra Points</button>' : '') +
            '<div class="panel-section-title" style="margin-top:10px">Enhancement</div>' +
            '<div id="enhancement-container"></div>' +
            '</div>' +
            '</div>' +
            // Centre column: map + bottom panel
            '<div class="center-column">' +
            '<div class="map-area">' +
            '<div id="map"></div>' +
            '<button class="reset-view-btn" id="reset-view-btn">Reset View</button>' +
            '</div>' +
            // Bottom panel — answer reveal / commentary + nav buttons
            '<div class="bottom-panel">' +
            '<div class="answer-reveal" id="q-answer-reveal" style="display:none"></div>' +
            navHtml +
            '</div>' +
            '</div>' +
            // Right panel — question controls
            '<div class="right-panel">' +
            '<div id="question-content"></div>' +
            `<div class="question-meta" id="question-meta"></div>` +
            '</div>' +
            '</div>' +
            '</div>';
    }
    /** Reset a single question to its unanswered state and re-render the question screen. */
    function resetQuestion(block, index, mode, batch, sessionKey, isReview) {
        if (!confirm('Reset this question? This will clear your answer and cannot be undone.'))
            return;
        const q = block.questions[index];
        if (q) {
            q.userAnswer = null;
            q.score = 0;
            q.answered = false;
            q.mapState = undefined;
        }
        if (mode === 'validate') {
            const valStore = ValidationState.load();
            const valTab = ValidationState.getActiveTab(valStore);
            const rec = ValidationState.getFeatureRecord(valTab, batch, index);
            if (rec) {
                rec.answered = false;
                rec.boundaryPoints = [];
                rec.RB_Type_L3 = null;
                rec.FeatConf = null;
                rec.TypeConf = null;
                rec.Attachment = null;
                rec.DepthCat = null;
                rec.note = null;
                rec.timeSeconds = 0;
                rec.activePreset = null;
                rec.perStyleVars = null;
                ValidationState.setFeatureRecord(valTab, batch, index, rec);
            }
            ValidationState.save(valStore);
        }
        block.completed = false;
        AppState.saveBlock(block);
        // Call renderQuestionInternal directly — navigate() would not trigger a re-render
        // if the hash is already pointing at this question.
        renderQuestionInternal(mode, batch, index, isReview);
    }
    function saveCurrentState(sessionKey, index, block) {
        // Stop validation timer before saving (persists accumulated time)
        ValidationTimer.stop();
        // Save question answer via Questions module (updates in-memory block)
        Questions.finalise();
        if (!mapViewer)
            return;
        const mapState = mapViewer.getMapState();
        // Use the in-memory block if provided, otherwise fall back to loading from localStorage.
        // Loading fresh from localStorage would discard in-memory answer changes made by finalise().
        const targetBlock = block || AppState.getBlock(sessionKey);
        if (targetBlock) {
            targetBlock.enhancementState = {
                activePreset: mapState.activePreset,
                perStyleVars: mapState.perStyleVars
            };
            if (targetBlock.questions[index]) {
                targetBlock.questions[index].mapState = {
                    center: mapState.center,
                    zoom: mapState.zoom,
                    activePreset: mapState.activePreset,
                };
            }
            targetBlock.lastAccessed = Date.now();
            AppState.saveBlock(targetBlock);
        }
        // Flush ValidationState for validate mode (persist style settings per feature)
        if (targetBlock && targetBlock.mode === 'validate') {
            const valStore = ValidationState.load();
            const valTab = ValidationState.getActiveTab(valStore);
            const rec = ValidationState.getFeatureRecord(valTab, targetBlock.batch, index);
            if (rec) {
                rec.activePreset = mapState.activePreset;
                rec.perStyleVars = mapState.perStyleVars;
                ValidationState.setFeatureRecord(valTab, targetBlock.batch, index, rec);
            }
            ValidationState.save(valStore);
        }
    }
    // === RESULTS SCREEN ===
    function renderResults(mode, batch) {
        const sessionKey = AppState.sessionKey(mode, batch);
        const block = AppState.getBlock(sessionKey);
        if (!block) {
            navigate('#/');
            return;
        }
        if (mode === 'validate') {
            renderValidationResults(block, batch);
            return;
        }
        const base = sessionBasePath(mode, batch);
        const total = block.questions ? block.questions.length : 0;
        let answered = 0;
        let totalScore = 0;
        for (let i = 0; i < total; i++) {
            if (block.questions[i] && block.questions[i].answered) {
                answered++;
                totalScore += (block.questions[i].score || 0);
            }
        }
        const pct = total > 0 ? Math.round((totalScore / total) * 100) : 0;
        // Per-type breakdown
        const typeOrder = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
        const typeNames = {
            'SAR': 'Spot All Reefs', 'L2': 'Classify L2', 'L3': 'Classify L3 + Conf',
            'BPP': 'Boundary Placement', 'EAE': 'Edge Accuracy'
        };
        let typeBreakdownHtml = '';
        for (const t of typeOrder) {
            const qs = block.questions.filter(q => q.questionType === t);
            if (qs.length === 0)
                continue;
            const qAnswered = qs.filter(q => q.answered);
            const qScore = qAnswered.reduce((sum, q) => sum + (q.score || 0), 0);
            const typePct = qAnswered.length > 0 ? Math.round((qScore / qs.length) * 100) : 0;
            const isPerfect = qAnswered.length === qs.length && qScore === qs.length;
            typeBreakdownHtml +=
                '<div class="type-score-row">' +
                    `<span class="type-name">${typeNames[t] || t}</span>` +
                    `<span class="type-result">${qAnswered.length}/${qs.length} \u00B7 ${typePct}%` +
                    (isPerfect ? ' <span class="badge-perfect">Perfect</span>' : '') +
                    '</span>' +
                    `<div class="progress-bar"><div class="progress-bar-fill" style="width:${typePct}%"></div></div>` +
                    '</div>';
        }
        // Question list
        let questionListHtml = '<div class="results-question-list">';
        for (let i = 0; i < total; i++) {
            const q = block.questions[i];
            if (!q)
                continue;
            const scoreStr = q.answered ? Math.round((q.score || 0) * 100) + '%' : '\u2014';
            const statusClass = !q.answered ? 'unanswered' :
                (q.score || 0) >= 0.99 ? 'pass' : (q.score || 0) >= 0.4 ? 'partial' : 'fail';
            const locId = q.locationId;
            questionListHtml +=
                `<div class="results-q-item ${statusClass}" onclick="App.navigate('#/review/${base}/${i}')">` +
                    `<span class="q-idx">${i + 1}</span>` +
                    `<span class="q-type">${q.questionType}</span>` +
                    `<span class="q-loc">${locId}</span>` +
                    `<span class="q-score">${scoreStr}</span>` +
                    '</div>';
        }
        questionListHtml += '</div>';
        // Celebration message based on score
        let celebrationHtml = '';
        if (pct >= 90) {
            celebrationHtml = '<div class="celebration"><span class="celebration-icon">&#127942;</span> Outstanding work!</div>';
        }
        else if (pct >= 70) {
            celebrationHtml = '<div class="celebration"><span class="celebration-icon">&#11088;</span> Great job!</div>';
        }
        else if (pct >= 50) {
            celebrationHtml = '<div class="celebration"><span class="celebration-icon">&#128170;</span> Good effort! Keep practising.</div>';
        }
        else {
            celebrationHtml = '<div class="celebration"><span class="celebration-icon">&#128218;</span> Keep learning! Review your answers below.</div>';
        }
        const modeTitle = block.mode.charAt(0).toUpperCase() + block.mode.slice(1);
        const app = document.getElementById('app');
        app.innerHTML =
            '<div class="configure-hero">' +
                '<div class="configure-hero-content">' +
                `<h2>${modeTitle} Complete</h2>` +
                `<p>${modeTitle} \u00B7 Batch ${block.batch} \u00B7 ${block.difficulty}</p>` +
                '</div>' +
                '</div>' +
                '<div class="results-page">' +
                celebrationHtml +
                `<div class="results-overall"><span class="results-pct">${pct}%</span> <span class="results-fraction">(${answered}/${total} answered)</span></div>` +
                '<div class="results-overall-bar"><div class="progress-bar"><div class="progress-bar-fill" style="width:' + pct + '%"></div></div></div>' +
                '<h2>Per-Type Breakdown</h2>' +
                typeBreakdownHtml +
                '<h2>Questions</h2>' +
                questionListHtml +
                '<div class="results-actions">' +
                `<button class="btn-primary" onclick="App.navigate('#/review/${base}/0')">Review All</button>` +
                `<button onclick="App.navigate('#/')">Home</button>` +
                `<button onclick="App.copySummary('${sessionKey}')">Copy Summary</button>` +
                '</div>' +
                '</div>';
    }
    function renderValidationResults(block, batch) {
        const total = block.questions ? block.questions.length : 0;
        let answered = 0;
        for (let i = 0; i < total; i++) {
            if (block.questions[i] && block.questions[i].answered)
                answered++;
        }
        const app = document.getElementById('app');
        app.innerHTML =
            '<div class="configure-hero">' +
                '<div class="configure-hero-content">' +
                '<h2>Batch Complete</h2>' +
                `<p>Validate \u00B7 Batch ${batch}</p>` +
                '</div>' +
                '</div>' +
                '<div class="results-page validation-results">' +
                `<p class="val-results-summary">${answered} of ${total} features assessed.</p>` +
                '<div class="val-results-metrics" id="val-results-metrics"></div>' +
                '<div class="results-actions">' +
                `<button class="btn-primary" onclick="App.navigate('#/pool/validate')">Back to Batches</button>` +
                '</div>' +
                '</div>';
        // Compute and display metrics if ValidationMetrics is available
        if (typeof ValidationMetrics !== 'undefined') {
            const valStore = ValidationState.load();
            const activeTab = ValidationState.getActiveTab(valStore);
            const metrics = ValidationMetrics.computeBatchMetrics(activeTab, batch);
            const metricsEl = document.getElementById('val-results-metrics');
            if (metricsEl && metrics) {
                let html = '<table class="val-metrics-table">';
                html += '<tr><th>Metric</th><th>Value</th></tr>';
                if (metrics.boundaryP50 != null) {
                    html += `<tr><td>Boundary p50</td><td>${Math.round(metrics.boundaryP50)} m</td></tr>`;
                }
                if (metrics.l2Match != null) {
                    html += `<tr><td>L2 Match</td><td>${Math.round(metrics.l2Match * 100)}%</td></tr>`;
                }
                if (metrics.confidenceMeanDiff != null) {
                    html += `<tr><td>Confidence (mean diff)</td><td>${metrics.confidenceMeanDiff.toFixed(2)}</td></tr>`;
                }
                if (metrics.attachmentMatch != null) {
                    html += `<tr><td>Attachment Match</td><td>${Math.round(metrics.attachmentMatch * 100)}%</td></tr>`;
                }
                if (metrics.depthCatMeanDiff != null) {
                    html += `<tr><td>Depth Category (mean diff)</td><td>${metrics.depthCatMeanDiff.toFixed(2)}</td></tr>`;
                }
                html += '</table>';
                metricsEl.innerHTML = html;
            }
        }
    }
    // === REVIEW SCREEN ===
    function renderReview(mode, batch, index) {
        renderQuestionInternal(mode, batch, index, true);
    }
    // === VIDEO PAGE ===
    function renderVideo(mode, batch, section) {
        const base = sessionBasePath(mode, batch);
        const key = AppState.sessionKey(mode, batch);
        const block = AppState.getBlock(key);
        const sectionNum = parseInt(section, 10) || 0;
        if (!block || block.questions.length === 0) {
            navigate('#/');
            return;
        }
        // Determine the question index for the first question of the next section.
        const typeOrder = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
        let nextQuestionIndex = block.questions.length; // default: end
        let sectionsSeen = 0;
        let prevType = '';
        for (let i = 0; i < block.questions.length; i++) {
            if (block.questions[i].questionType !== prevType) {
                if (sectionsSeen === sectionNum + 1) {
                    nextQuestionIndex = i;
                    break;
                }
                sectionsSeen++;
                prevType = block.questions[i].questionType;
            }
        }
        // Select a video deterministically from batch + section
        const videoSeed = mode + '-' + batch + ':video:' + section;
        const app = document.getElementById('app');
        // Load videos and render
        TrainingData.loadVideos().then(() => {
            var _a, _b, _c, _d, _e, _f;
            const video = TrainingData.selectVideo(videoSeed);
            const regionName = ((_a = video === null || video === void 0 ? void 0 : video.properties) === null || _a === void 0 ? void 0 : _a.RegionName) || 'Video';
            const notes = ((_b = video === null || video === void 0 ? void 0 : video.properties) === null || _b === void 0 ? void 0 : _b.Notes) || '';
            const highlight = ((_c = video === null || video === void 0 ? void 0 : video.properties) === null || _c === void 0 ? void 0 : _c.Highlight) || '';
            const author = ((_d = video === null || video === void 0 ? void 0 : video.properties) === null || _d === void 0 ? void 0 : _d.Author) || '';
            let videoUrl = ((_e = video === null || video === void 0 ? void 0 : video.properties) === null || _e === void 0 ? void 0 : _e.URL) || '';
            // Convert YouTube URL to embed format
            const embedUrl = youtubeToEmbed(videoUrl);
            // Build the video page layout
            const sectionName = typeOrder[sectionNum] || '';
            const sectionLabel = QUESTION_TYPE_NAMES[sectionName] || sectionName;
            const nextSectionName = typeOrder[sectionNum + 1] || '';
            const nextSectionLabel = QUESTION_TYPE_NAMES[nextSectionName] || 'Results';
            // Build progress dots for the top bar
            let dotsHtml = '';
            let dotSection = '';
            let videoSectionCount = 0;
            for (let d = 0; d < block.questions.length; d++) {
                const qType = ((_f = block.questions[d]) === null || _f === void 0 ? void 0 : _f.questionType) || '';
                if (qType !== dotSection && d > 0) {
                    if (mode === 'tutorial') {
                        const activeVideoClass = videoSectionCount === sectionNum ? ' active' : '';
                        dotsHtml += `<span class="dot-video-marker${activeVideoClass}" data-section="${videoSectionCount}" title="Video page">&#9654;</span>`;
                    }
                    else {
                        dotsHtml += '<span class="dot-separator"></span>';
                    }
                    videoSectionCount++;
                }
                dotSection = qType;
                let dotClass = 'dot';
                if (block.questions[d] && block.questions[d].answered)
                    dotClass += ' filled';
                dotsHtml += `<span class="${dotClass}" data-index="${d}"></span>`;
            }
            // Mode label for top bar
            const modeLabel = mode.charAt(0).toUpperCase() + mode.slice(1) +
                ' \u00B7 ' + block.difficulty;
            // Build style radio list for the map
            const presetData = [
                { key: 's2-alltide', label: 'S2 All Tide' },
                { key: 's2-lowtide', label: 'S2 Low Tide' },
                { key: 's2-infrared', label: 'S2 Infrared' },
                { key: 's2-lowtide-red', label: 'S2 Low Tide Red' },
                { key: 's2-alltide-red', label: 'S2 All Tide Red' },
                { key: 's2-alltide-green', label: 'S2 All Tide Green' },
                { key: 's2-alltide-local', label: 'S2 All Tide Local' },
                { key: 's2-lowtide-local', label: 'S2 Low Tide Local' }
            ];
            let styleListHtml = '';
            for (const p of presetData) {
                const checked = p.key === 's2-alltide' ? ' checked' : '';
                styleListHtml += `<label><input type="radio" name="img-style" value="${p.key}"${checked}> ${p.label}</label>`;
            }
            app.innerHTML =
                '<div class="video-page">' +
                    // Top bar
                    '<div class="top-bar">' +
                    '<button class="home-btn" id="nav-home" title="Back to home">\u2302</button>' +
                    `<span class="mode-label">${modeLabel}</span>` +
                    `<span class="question-type">Video \u2014 after ${escapeHtml(sectionLabel)}</span>` +
                    `<div class="progress-dots">${dotsHtml}</div>` +
                    '</div>' +
                    // Body: left panel + content
                    '<div class="video-body">' +
                    // Left panel (collapsed by default)
                    '<div class="left-panel collapsed">' +
                    '<button class="collapse-toggle" id="panel-collapse-toggle">\u25B6</button>' +
                    '<div class="panel-content">' +
                    '<div class="panel-section-title">Image Style</div>' +
                    `<div class="style-list">${styleListHtml}</div>` +
                    '<div class="panel-section-title" style="margin-top:10px">Enhancement</div>' +
                    '<div id="enhancement-container"></div>' +
                    '</div>' +
                    '</div>' +
                    // Content area: map + video split
                    '<div class="video-content">' +
                    '<div class="video-split" id="video-split">' +
                    '<div class="video-map-pane" id="video-map-pane">' +
                    '<div id="map"></div>' +
                    '</div>' +
                    '<div class="video-divider" id="video-divider">' +
                    '<button class="divider-btn" id="divider-left" title="More map">\u25C0</button>' +
                    '<button class="divider-btn" id="divider-right" title="More video">\u25B6</button>' +
                    '</div>' +
                    '<div class="video-iframe-pane" id="video-iframe-pane">' +
                    '<div class="video-instruction-banner">' +
                    '<div class="video-instruction-header">' +
                    '<span class="video-instruction-title">Satellite vs In-Situ Comparison</span>' +
                    '<span class="help-icon" id="video-help-toggle" title="Help">?</span>' +
                    '</div>' +
                    '<p class="video-instruction-text">Compare the satellite imagery on the left with the in-water video to learn how reef features appear from above.</p>' +
                    '<div class="video-instruction-detail" id="video-help-detail" style="display:none">' +
                    '<p>The video starts at the relevant timecode for this location. Only a short portion is relevant. ' +
                    'Continue to the next section once the scene changes to a different area.</p>' +
                    '<button id="video-help-close">Close</button>' +
                    '</div>' +
                    '</div>' +
                    (embedUrl
                        ? `<iframe id="video-iframe" src="${embedUrl}" frameborder="0" allowfullscreen allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"></iframe>`
                        : '<p class="video-unavailable">No video available for this section.</p>') +
                    '</div>' +
                    '</div>' +
                    // Bottom strip
                    '<div class="video-bottom-strip">' +
                    '<div class="video-info">' +
                    `<span class="video-region">${escapeHtml(regionName)}</span>` +
                    (highlight ? ` <span class="video-highlight">${escapeHtml(highlight)}</span>` : '') +
                    (notes ? `<p class="video-notes">${escapeHtml(notes)}</p>` : '') +
                    (author ? `<p class="video-author">Credit: ${escapeHtml(author)}</p>` : '') +
                    '</div>' +
                    '<div class="video-nav">' +
                    `<span class="video-section-label">After: ${escapeHtml(sectionLabel)} \u2192 Next: ${escapeHtml(nextSectionLabel)}</span>` +
                    `<button class="btn-primary" id="video-continue">Continue</button>` +
                    '</div>' +
                    '</div>' + // video-bottom-strip
                    '</div>' + // video-content
                    '</div>' + // video-body
                    '</div>'; // video-page
            // Initialise map
            const mapEl = document.getElementById('map');
            mapViewer = new MapViewer(mapEl);
            // Show video location polygon on the map if available
            if (video && video.geometry) {
                const videoGeoJson = {
                    type: 'FeatureCollection',
                    features: [video]
                };
                mapViewer.setReefFeatures(videoGeoJson);
                mapViewer.setOverlayVisible('reefs', true);
                // Fit to video polygon extent
                const coords = video.geometry.coordinates;
                if (coords && coords[0]) {
                    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                    for (const ring of coords[0]) {
                        if (ring[0] < minX)
                            minX = ring[0];
                        if (ring[1] < minY)
                            minY = ring[1];
                        if (ring[0] > maxX)
                            maxX = ring[0];
                        if (ring[1] > maxY)
                            maxY = ring[1];
                    }
                    mapViewer.fitBounds([minX, minY, maxX, maxY], { padding: [40, 40, 40, 40] });
                }
            }
            // Enhancement controls
            const enhContainer = document.getElementById('enhancement-container');
            if (enhContainer) {
                enhancementControls = new EnhancementControls(enhContainer, mapViewer);
            }
            // Wire style radios
            document.querySelectorAll('input[name="img-style"]').forEach((radio) => {
                radio.addEventListener('change', function () {
                    mapViewer.applyPreset(this.value);
                    if (enhancementControls)
                        enhancementControls.syncFromMap();
                });
            });
            // Wire video help toggle
            const videoHelpToggle = document.getElementById('video-help-toggle');
            const videoHelpDetail = document.getElementById('video-help-detail');
            const videoHelpClose = document.getElementById('video-help-close');
            if (videoHelpToggle && videoHelpDetail) {
                videoHelpToggle.addEventListener('click', () => {
                    const visible = videoHelpDetail.style.display !== 'none';
                    videoHelpDetail.style.display = visible ? 'none' : '';
                });
            }
            if (videoHelpClose && videoHelpDetail) {
                videoHelpClose.addEventListener('click', () => {
                    videoHelpDetail.style.display = 'none';
                });
            }
            // Wire home button
            document.getElementById('nav-home').addEventListener('click', () => {
                navigate('#/');
            });
            // Wire clickable progress dots on video page
            const dotsContainer = document.querySelector('.progress-dots');
            if (dotsContainer) {
                dotsContainer.addEventListener('click', (e) => {
                    const target = e.target;
                    if (target.classList.contains('dot') && target.dataset.index !== undefined) {
                        const targetIndex = parseInt(target.dataset.index, 10);
                        navigate('#/q/' + base + '/' + targetIndex);
                    }
                    if (target.classList.contains('dot-video-marker') && target.dataset.section !== undefined) {
                        const targetSection = target.dataset.section;
                        if (targetSection !== section) {
                            navigate('#/video/' + base + '/' + targetSection);
                        }
                    }
                });
            }
            // Wire collapse toggle
            document.getElementById('panel-collapse-toggle').addEventListener('click', function () {
                const panel = document.querySelector('.left-panel');
                panel.classList.toggle('collapsed');
                this.textContent = panel.classList.contains('collapsed') ? '\u25B6' : '\u25C0';
                setTimeout(() => { mapViewer.updateSize(); }, 250);
            });
            // Wire divider buttons for split ratio (25/75 -> 50/50 -> 75/25)
            let splitRatio = 0; // 0=25/75, 1=50/50, 2=75/25
            const mapPane = document.getElementById('video-map-pane');
            const iframePane = document.getElementById('video-iframe-pane');
            function applySplitRatio() {
                const ratios = ['1', '1', '3'];
                const iframeRatios = ['3', '1', '1'];
                mapPane.style.flex = ratios[splitRatio];
                iframePane.style.flex = iframeRatios[splitRatio];
                setTimeout(() => { mapViewer.updateSize(); }, 250);
            }
            applySplitRatio();
            document.getElementById('divider-left').addEventListener('click', () => {
                if (splitRatio > 0) {
                    splitRatio--;
                    applySplitRatio();
                }
            });
            document.getElementById('divider-right').addEventListener('click', () => {
                if (splitRatio < 2) {
                    splitRatio++;
                    applySplitRatio();
                }
            });
            // Wire continue button
            document.getElementById('video-continue').addEventListener('click', () => {
                if (nextQuestionIndex >= block.questions.length) {
                    // No more questions, go to results
                    navigate('#/results/' + base);
                }
                else {
                    navigate('#/q/' + base + '/' + nextQuestionIndex);
                }
            });
        });
    }
    /** Convert a YouTube URL to an embeddable iframe URL. */
    function youtubeToEmbed(url) {
        if (!url)
            return '';
        // Handle youtu.be/ID and youtube.com/watch?v=ID formats
        let videoId = '';
        let timeParam = '';
        try {
            if (url.indexOf('youtu.be/') >= 0) {
                const parts = url.split('youtu.be/')[1];
                const qIdx = parts.indexOf('?');
                videoId = qIdx >= 0 ? parts.substring(0, qIdx) : parts;
                if (qIdx >= 0) {
                    const params = parts.substring(qIdx + 1);
                    // Match t= anywhere in the query string (may follow si= param)
                    const tMatch = params.match(/(?:^|&)t=(\d+)/);
                    if (tMatch)
                        timeParam = '?start=' + tMatch[1];
                }
            }
            else if (url.indexOf('youtube.com') >= 0) {
                const vMatch = url.match(/[?&]v=([^&]+)/);
                if (vMatch)
                    videoId = vMatch[1];
                const tMatch = url.match(/[?&]t=(\d+)/);
                if (tMatch)
                    timeParam = '?start=' + tMatch[1];
            }
        }
        catch (_a) {
            return '';
        }
        if (!videoId)
            return '';
        return 'https://www.youtube.com/embed/' + videoId + timeParam;
    }
    /** Escape HTML special characters. */
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.appendChild(document.createTextNode(text));
        return div.innerHTML;
    }
    // === PUBLIC API ===
    function copySummary(sessionKey) {
        const text = generateSummaryText(sessionKey);
        if (!text)
            return;
        navigator.clipboard.writeText(text).then(() => {
            alert('Summary copied to clipboard.');
        }).catch(() => {
            prompt('Copy this text:', text);
        });
    }
    /**
     * Generate a detailed markdown summary of session results.
     */
    function generateSummaryText(sessionKey) {
        const block = AppState.getBlock(sessionKey);
        if (!block)
            return '';
        const SITE_BASE = 'https://open-aims.github.io/AU_NESP-MaC-3-17_AIMS_Reef-map-guide/';
        const typeOrder = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
        const typeNames = {
            'SAR': 'Spot All Reefs', 'L2': 'Classify L2', 'L3': 'Classify L3 + Confidence',
            'BPP': 'Boundary Placement', 'EAE': 'Edge Accuracy'
        };
        const total = block.questions ? block.questions.length : 0;
        let answered = 0;
        let totalScore = 0;
        for (let i = 0; i < total; i++) {
            if (block.questions[i] && block.questions[i].answered) {
                answered++;
                totalScore += (block.questions[i].score || 0);
            }
        }
        const pct = total > 0 ? Math.round((totalScore / total) * 100) : 0;
        const modeTitle = block.mode.charAt(0).toUpperCase() + block.mode.slice(1);
        const diffTitle = block.difficulty.charAt(0).toUpperCase() + block.difficulty.slice(1);
        const appVersion = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : 'dev';
        const now = new Date();
        const dateStr = now.getDate() + ' ' +
            ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][now.getMonth()] + ' ' +
            now.getFullYear();
        const lines = [];
        lines.push('# Reef Map Guide Results');
        lines.push('');
        lines.push(`**Mode:** ${modeTitle} | **Batch:** ${block.batch} | **Difficulty:** ${diffTitle}`);
        lines.push(`**Date:** ${dateStr} | **Version:** ${appVersion}`);
        lines.push(`**Overall Score:** ${pct}% (${answered}/${total} questions answered)`);
        lines.push('');
        // Per-type sections with individual question rows
        for (const t of typeOrder) {
            const indices = [];
            for (let i = 0; i < total; i++) {
                if (block.questions[i] && block.questions[i].questionType === t) {
                    indices.push(i);
                }
            }
            if (indices.length === 0)
                continue;
            const qs = indices.map(i => block.questions[i]);
            const qAnswered = qs.filter(q => q.answered);
            const qScore = qAnswered.reduce((sum, q) => sum + (q.score || 0), 0);
            const typePct = qAnswered.length > 0 ? Math.round((qScore / qs.length) * 100) : 0;
            lines.push(`## ${typeNames[t] || t}: ${typePct}% (${qAnswered.length}/${qs.length})`);
            lines.push('');
            lines.push('| # | Location | Score | Detail |');
            lines.push('|---|----------|-------|--------|');
            for (const idx of indices) {
                const q = block.questions[idx];
                const locId = q.locationId;
                const scoreStr = q.answered ? Math.round((q.score || 0) * 100) + '%' : '\u2014';
                const detail = formatQuestionDetail(q);
                lines.push(`| ${idx + 1} | ${locId} | ${scoreStr} | ${detail} |`);
            }
            lines.push('');
        }
        // Review link
        const base = sessionBasePath(block.mode, block.batch);
        lines.push('## Review');
        lines.push('');
        lines.push(`[Review this session](${SITE_BASE}#/results/${base})`);
        lines.push('');
        lines.push('*Note: Review link requires the session to be present in your browser\'s local storage.*');
        return lines.join('\n');
    }
    /**
     * Format a one-line detail string for a question result.
     */
    function formatQuestionDetail(q) {
        var _a, _b;
        if (!q.answered)
            return 'Not answered';
        const answer = q.userAnswer;
        switch (q.questionType) {
            case 'SAR': {
                if (answer && answer.noReefs)
                    return 'Marked: no reefs';
                const nPoints = ((_a = answer === null || answer === void 0 ? void 0 : answer.points) === null || _a === void 0 ? void 0 : _a.length) || 0;
                return `Marked ${nPoints} point${nPoints !== 1 ? 's' : ''}`;
            }
            case 'L2': {
                if (!answer)
                    return '';
                const entries = [];
                for (const key of Object.keys(answer)) {
                    if (answer[key])
                        entries.push(answer[key]);
                }
                return entries.join(', ') || '';
            }
            case 'L3': {
                if (!answer)
                    return '';
                const entries = [];
                for (const key of Object.keys(answer)) {
                    const a = answer[key];
                    if (a && (a.type || a.confidence)) {
                        const parts = [];
                        if (a.type)
                            parts.push(a.type);
                        if (a.confidence)
                            parts.push(a.confidence);
                        entries.push(parts.join(' / '));
                    }
                }
                return entries.join('; ') || '';
            }
            case 'BPP': {
                const nPoints = ((_b = answer === null || answer === void 0 ? void 0 : answer.points) === null || _b === void 0 ? void 0 : _b.length) || 0;
                return `${nPoints} point${nPoints !== 1 ? 's' : ''} placed`;
            }
            case 'EAE': {
                const est = answer === null || answer === void 0 ? void 0 : answer.estimate;
                if (est != null && !isNaN(est))
                    return `Estimate: ${est} m`;
                return '';
            }
            default:
                return '';
        }
    }
    // === INIT ===
    function init() {
        // Load per-layer extents for WMTS bounds checking
        MapViewer.loadLayerExtents();
        // Cache the static landing page HTML so it can be restored
        // after navigating away. The source of truth is src/index.html.
        const app = document.getElementById('app');
        _staticLandingHtml = app.innerHTML;
        window.addEventListener('hashchange', handleRoute);
        // Save current question state on browser close/refresh
        window.addEventListener('beforeunload', () => {
            if (_activeSessionKey && _activeQuestionIndex >= 0) {
                saveCurrentState(_activeSessionKey, _activeQuestionIndex);
            }
        });
        handleRoute();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    }
    else {
        init();
    }
    return {
        navigate,
        copySummary
    };
})();
//# sourceMappingURL=app.js.map