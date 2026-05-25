/**
 * app.ts — Application shell with hash-based router.
 *
 * Manages navigation between landing page, configure screen,
 * question screen, results and review. Wires together the map viewer,
 * enhancement controls and state management.
 *
 * URL format: #/q/{mode}/{length}/{difficulty}/{question-list}/{index}
 */

const App = (() => {
    let mapViewer: MapViewer | null = null;
    let enhancementControls: EnhancementControls | null = null;
    let currentRoute: { path: string; params: string[] } | null = null;
    let _activeSessionKey: string | null = null;
    let _activeQuestionIndex: number = -1;
    let _staticLandingHtml: string = '';

    // === URL HELPERS ===

    /** Build the URL base path for a session (without trailing index). */
    function sessionBasePath(mode: string, length: string, difficulty: string, questionList: string): string {
        return mode + '/' + length + '/' + difficulty + '/' + questionList;
    }

    // === ROUTER ===

    function getRoute(): { path: string; params: string[] } {
        const hash = window.location.hash || '#/';
        const parts = hash.substring(2).split('/');
        return { path: parts[0] || '', params: parts.slice(1) };
    }

    function navigate(hash: string): void {
        window.location.hash = hash;
    }

    function handleRoute(): void {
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
            case 'configure':
                renderConfigure(route.params[0] || 'tutorial');
                break;
            case 'q': {
                // #/q/{mode}/{length}/{difficulty}/{question-list}/{index}
                const mode = route.params[0];
                const length = route.params[1];
                const difficulty = route.params[2];
                const questionList = route.params[3];
                const index = parseInt(route.params[4], 10) || 0;
                renderQuestion(mode, length, difficulty, questionList, index);
                break;
            }
            case 'results': {
                // #/results/{mode}/{length}/{difficulty}/{question-list}
                const mode = route.params[0];
                const length = route.params[1];
                const difficulty = route.params[2];
                const questionList = route.params[3];
                renderResults(mode, length, difficulty, questionList);
                break;
            }
            case 'review': {
                // #/review/{mode}/{length}/{difficulty}/{question-list}/{index}
                const mode = route.params[0];
                const length = route.params[1];
                const difficulty = route.params[2];
                const questionList = route.params[3];
                const index = parseInt(route.params[4], 10) || 0;
                renderReview(mode, length, difficulty, questionList, index);
                break;
            }
            case 'video': {
                // #/video/{mode}/{length}/{difficulty}/{question-list}/{section}
                const mode = route.params[0];
                const length = route.params[1];
                const difficulty = route.params[2];
                const questionList = route.params[3];
                const section = route.params[4];
                renderVideo(mode, length, difficulty, questionList, section);
                break;
            }
            default:
                renderLanding();
        }
    }

    // === LANDING PAGE ===

    function renderLanding(): void {
        // Restore the static landing page HTML if we navigated away.
        const app = document.getElementById('app')!;
        if (!app.querySelector('.landing')) {
            // Another route replaced app contents; restore from the
            // original static HTML cached at startup.
            app.innerHTML = _staticLandingHtml;
        }

        // Populate the session list container (dynamic content only).
        const container = document.getElementById('session-list-container');
        if (!container) return;

        const sessions = AppState.listBlocks();
        if (sessions.length === 0) {
            container.innerHTML = '';
            return;
        }

        let html = '<div class="session-list"><h2>Previous Sessions</h2>';
        for (const s of sessions) {
            const total = s.questions ? s.questions.length : 0;
            let answered = 0;
            let totalScore = 0;
            for (let j = 0; j < total; j++) {
                if (s.questions[j] && s.questions[j].answered) {
                    answered++;
                    totalScore += (s.questions[j].score || 0);
                }
            }
            const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
            const scoreStr = s.completed && total > 0
                ? ' &middot; ' + Math.round((totalScore / total) * 100) + '%'
                : '';
            const base = sessionBasePath(s.mode, s.length, s.difficulty, s.sessionKey);
            // Resume targets the first unanswered question
            let resumeIndex = 0;
            if (s.questions) {
                for (let ri = 0; ri < s.questions.length; ri++) {
                    if (!s.questions[ri] || !s.questions[ri].answered) {
                        resumeIndex = ri;
                        break;
                    }
                    if (ri === s.questions.length - 1) {
                        resumeIndex = ri; // all answered, go to last
                    }
                }
            }
            const actionBtn = s.completed
                ? `<button onclick="App.navigate('#/results/${base}')">Results</button>`
                : `<button onclick="App.navigate('#/q/${base}/${resumeIndex}')">Resume</button>` +
                  `<button onclick="App.navigate('#/results/${base}')">Results</button>`;

            html +=
                '<div class="session-item">' +
                `<div class="meta"><strong>${s.mode}</strong> ${s.length} ${s.difficulty}${scoreStr}</div>` +
                `<div class="progress-bar"><div class="progress-bar-fill" style="width:${pct}%"></div></div>` +
                actionBtn +
                `<button class="delete" onclick="App.deleteSession('${s.sessionKey}')">Del</button>` +
                '</div>';
        }
        html += '</div>';
        container.innerHTML = html;
    }

    // === CONFIGURE SCREEN ===

    function renderConfigure(mode: string): void {
        const app = document.getElementById('app')!;
        const modeTitle = mode.charAt(0).toUpperCase() + mode.slice(1);

        const description = mode === 'test'
            ? 'Test your ability to detect and classify reef features from satellite imagery. ' +
              'Your answers are scored against reference sites from the Australian Tropical Reef Features dataset. ' +
              'No feedback is provided until the end.'
            : 'Practice identifying and classifying reef boundaries with guided feedback after each question. ' +
              'Tutorial exercises cover reef detection, classification at Level 2 and Level 3, ' +
              'boundary placement and edge accuracy estimation.';

        app.innerHTML =
            '<div class="configure">' +
            '<div class="configure-hero">' +
            '<div class="configure-hero-content">' +
            '<h2>' + modeTitle + '</h2>' +
            '<p>' + description + '</p>' +
            '</div>' +
            '</div>' +
            '<div class="configure-body">' +
            '<fieldset><legend>Length</legend>' +
            '<label><input type="radio" name="cfg-length" value="short" checked> Short (20 questions)</label>' +
            '<label><input type="radio" name="cfg-length" value="long"> Long (40 questions)</label>' +
            '</fieldset>' +
            '<fieldset><legend>Difficulty</legend>' +
            '<label><input type="radio" name="cfg-difficulty" value="easy" checked> Easy</label>' +
            '<label><input type="radio" name="cfg-difficulty" value="medium"> Medium</label>' +
            '<label><input type="radio" name="cfg-difficulty" value="hard"> Hard</label>' +
            '<label><input type="radio" name="cfg-difficulty" value="mixed"> Mixed</label>' +
            '</fieldset>' +
            '<div class="actions">' +
            '<button class="btn-primary" id="cfg-start">Start</button>' +
            `<button class="btn-secondary" onclick="App.navigate('#/')">\u2190 Back to Home</button>` +
            '</div>' +
            '</div>' +
            '</div>';

        document.getElementById('cfg-start')!.addEventListener('click', () => {
            const lengthEl = document.querySelector<HTMLInputElement>('input[name="cfg-length"]:checked');
            const diffEl = document.querySelector<HTMLInputElement>('input[name="cfg-difficulty"]:checked');
            const length = lengthEl ? lengthEl.value : 'short';
            const difficulty = diffEl ? diffEl.value : 'easy';

            const poolMode = (mode === 'tutorial' || mode === 'test') ? mode as 'tutorial' | 'test' : 'tutorial' as const;

            TrainingData.loadPool(poolMode).then((pool) => {
                if (pool.length === 0) {
                    alert('The ' + poolMode + ' question pool is empty. No curated locations are available for this mode. Add enabled reference areas to the ' + poolMode + ' input directory and rebuild.');
                    return;
                }

                // Filter by difficulty (Mixed includes all)
                const filtered = difficulty === 'mixed'
                    ? pool
                    : pool.filter(e => e.difficulty.toLowerCase() === difficulty);

                if (filtered.length === 0) {
                    alert('No locations match difficulty "' + difficulty + '" in the ' + poolMode + ' pool. Try "Mixed" or a different difficulty.');
                    return;
                }

                const perType = length === 'short' ? 4 : 8;
                const typeOrder = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
                const questions: {id: string, type: string}[] = [];
                const usedIds = new Set<string>();

                for (const type of typeOrder) {
                    const eligible = filtered.filter(e =>
                        e.eligibleTypes.indexOf(type) >= 0 && !usedIds.has(e.id)
                    );
                    const selected = selectWithDiversity(eligible, perType);
                    for (const entry of selected) {
                        questions.push({ id: entry.id, type });
                        usedIds.add(entry.id);
                    }
                }

                const encoded = AppState.encodeQuestionList(questions);

                // Check for existing session
                const existing = AppState.getBlock(encoded);
                if (!existing) {
                    const block = AppState.createBlock(encoded, mode, length, difficulty);
                    // Pre-populate questions array
                    const decoded = AppState.decodeQuestionList(encoded);
                    block.questions = decoded.map((q, i) => ({
                        questionIndex: i,
                        locationId: q.id,
                        questionType: q.type,
                        userAnswer: null,
                        score: 0,
                        answered: false,
                    }));
                    AppState.saveBlock(block);
                }

                navigate('#/q/' + sessionBasePath(mode, length, difficulty, encoded) + '/0');
            }).catch(err => {
                console.warn('Failed to load pool:', err.message);
                alert('Could not load question pool. Ensure the data files are available.');
            });
        });
    }

    /** Select up to `count` entries from `eligible` with KeyConcept diversity weighting. */
    function selectWithDiversity(eligible: PoolEntry[], count: number): PoolEntry[] {
        if (eligible.length <= count) return eligible.slice();
        const selected: PoolEntry[] = [];
        const remaining = eligible.slice();
        const conceptCounts: Record<string, number> = {};

        while (selected.length < count && remaining.length > 0) {
            // Weight inversely by concept frequency in current selection
            const weights = remaining.map(e => {
                const c = conceptCounts[e.keyConcept] || 0;
                return 1 / (1 + c);
            });
            const totalWeight = weights.reduce((a, b) => a + b, 0);
            let r = Math.random() * totalWeight;
            let idx = 0;
            for (let i = 0; i < weights.length; i++) {
                r -= weights[i];
                if (r <= 0) { idx = i; break; }
            }
            const picked = remaining.splice(idx, 1)[0];
            selected.push(picked);
            conceptCounts[picked.keyConcept] = (conceptCounts[picked.keyConcept] || 0) + 1;
        }
        return selected;
    }

    // === QUESTION SCREEN ===

    /** Get the section index (0-based) for a given question index.
     *  Returns which type-section the question belongs to. */
    function getSectionIndex(decoded: { id: string; type: string }[], questionIndex: number): number {
        let sectionIdx = 0;
        let prevType = decoded[0]?.type || '';
        for (let i = 1; i <= questionIndex; i++) {
            if (decoded[i].type !== prevType) {
                sectionIdx++;
                prevType = decoded[i].type;
            }
        }
        return sectionIdx;
    }

    function renderQuestion(mode: string, length: string, difficulty: string, questionList: string, index: number): void {
        renderQuestionInternal(mode, length, difficulty, questionList, index, false);
    }

    function renderQuestionInternal(mode: string, length: string, difficulty: string, questionList: string, index: number, isReview: boolean): void {
        const sessionKey = questionList;
        const block = AppState.getBlock(sessionKey);
        if (!block) {
            navigate('#/');
            return;
        }

        _activeSessionKey = sessionKey;
        _activeQuestionIndex = index;

        AppState.updateProgress(sessionKey, index);

        const decoded = AppState.decodeQuestionList(questionList);
        const totalQuestions = decoded.length;
        if (index >= totalQuestions) {
            navigate('#/results/' + sessionBasePath(mode, length, difficulty, questionList));
            return;
        }

        const app = document.getElementById('app')!;
        app.innerHTML = buildQuestionLayout(block, index, isReview);

        const base = sessionBasePath(mode, length, difficulty, questionList);

        // Initialise map
        const mapEl = document.getElementById('map')!;
        mapViewer = new MapViewer(mapEl);

        // Restore per-question mapState if available (for both review and regular navigation)
        const qRecord = block.questions[index];
        if (qRecord && qRecord.mapState) {
            if (qRecord.mapState.activePreset) {
                mapViewer.applyPreset(qRecord.mapState.activePreset);
            }
            if (qRecord.mapState.center) {
                mapViewer.getMap().getView().setCenter(qRecord.mapState.center);
            }
            if (qRecord.mapState.zoom) {
                mapViewer.getMap().getView().setZoom(qRecord.mapState.zoom);
            }
        } else if (block.enhancementState && block.enhancementState.perStyleVars) {
            mapViewer.setMapState({
                activePreset: block.enhancementState.activePreset,
                perStyleVars: block.enhancementState.perStyleVars as unknown as Record<string, StyleVars>
            });
        } else if (block.enhancementState && block.enhancementState.activePreset) {
            mapViewer.applyPreset(block.enhancementState.activePreset);
        }

        // Initialise enhancement controls
        const enhContainer = document.getElementById('enhancement-container')!;
        enhancementControls = new EnhancementControls(enhContainer, mapViewer);

        // Wire style radio buttons
        const styleRadios = document.querySelectorAll<HTMLInputElement>('input[name="img-style"]');
        styleRadios.forEach((radio) => {
            radio.addEventListener('change', function () {
                mapViewer!.applyPreset(this.value);
                enhancementControls!.syncFromMap();
            });
        });

        // Wire overlay toggles
        document.getElementById('toggle-reefs')!.addEventListener('change', function () {
            mapViewer!.setOverlayVisible('reefs', (this as HTMLInputElement).checked);
        });
        document.getElementById('toggle-labels')!.addEventListener('change', function () {
            mapViewer!.setOverlayVisible('labels', (this as HTMLInputElement).checked);
        });
        document.getElementById('toggle-notes')!.addEventListener('change', function () {
            mapViewer!.setOverlayVisible('annotations', (this as HTMLInputElement).checked);
        });

        // Wire home button
        document.getElementById('nav-home')!.addEventListener('click', () => {
            saveCurrentState(sessionKey, index, block);
            navigate('#/');
        });

        // Wire collapse toggle
        document.getElementById('panel-collapse-toggle')!.addEventListener('click', function () {
            const panel = document.querySelector('.left-panel')!;
            panel.classList.toggle('collapsed');
            this.textContent = panel.classList.contains('collapsed') ? '\u25B6' : '\u25C0';
            setTimeout(() => { mapViewer!.updateSize(); }, 250);
        });

        // Wire reset view button
        document.getElementById('reset-view-btn')!.addEventListener('click', () => {
            mapViewer!.resetView();
        });

        // Wire clickable progress dots
        const dotsContainer = document.querySelector('.progress-dots');
        if (dotsContainer) {
            dotsContainer.addEventListener('click', (e) => {
                const target = e.target as HTMLElement;
                // Handle dot click (navigate to question)
                if (target.classList.contains('dot') && target.dataset.index !== undefined) {
                    const targetIndex = parseInt(target.dataset.index, 10);
                    if (targetIndex !== index) {
                        saveCurrentState(sessionKey, index, block);
                        if (isReview) {
                            navigate('#/review/' + base + '/' + targetIndex);
                        } else {
                            navigate('#/q/' + base + '/' + targetIndex);
                        }
                    }
                }
                // Handle video marker click (navigate to video page)
                if (target.classList.contains('dot-video-marker') && target.dataset.section !== undefined) {
                    const sectionIdx = target.dataset.section;
                    saveCurrentState(sessionKey, index, block);
                    navigate('#/video/' + base + '/' + sectionIdx);
                }
            });
        }

        // Load training data and apply to map based on decoded question list
        TrainingData.load().then(() => {
            if (index < totalQuestions) {
                const q = decoded[index];
                const ra = TrainingData.getReferenceArea(q.id);
                if (ra) {
                    const features = TrainingData.getAnswerFeaturesForRA(ra.RA_ID);
                    const annotations = TrainingData.getAnnotationsForRA(ra.RA_ID);

                    mapViewer!.setBbox(ra.bbox);
                    mapViewer!.setReefFeatures(features);
                    mapViewer!.setAnnotationPoints(annotations);

                    // Only fit bounds if not restoring a saved mapState
                    if (!(qRecord && qRecord.mapState && qRecord.mapState.center)) {
                        mapViewer!.fitBounds(ra.bbox, { padding: [20, 20, 20, 20] });
                    }

                    // Update position label
                    const posEl = document.querySelector('.position');
                    if (posEl) posEl.textContent = `Q ${index + 1} of ${totalQuestions}`;

                    // Update type label
                    const typeNameMap: Record<string, string> = {
                        'SAR': 'Spot All Reefs',
                        'L2': 'Classify L2',
                        'L3': 'Classify L3 + Conf',
                        'BPP': 'Boundary Placement',
                        'EAE': 'Edge Accuracy',
                    };
                    const typeEl = document.querySelector('.question-type');
                    if (typeEl) {
                        const typeName = typeNameMap[q.type] || q.type;
                        const region = ra.RegionName || '';
                        typeEl.textContent = typeName + (region ? ' \u2014 ' + region : '');
                    }

                    // Render question controls via Questions module
                    const answerFeatures = features.features || [];
                    Questions.render(mapViewer!, block, index, mode, answerFeatures, isReview);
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
                    if (index > 0) navigate('#/review/' + base + '/' + (index - 1));
                } else {
                    if (index > 0) navigate('#/q/' + base + '/' + (index - 1));
                }
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                saveCurrentState(sessionKey, index, block);
                if (isReview) {
                    if (index < totalQuestions - 1) {
                        navigate('#/review/' + base + '/' + (index + 1));
                    } else {
                        navigate('#/results/' + base);
                    }
                } else {
                    if (index < totalQuestions - 1) {
                        // In tutorial mode, insert video page at section boundaries
                        if (mode === 'tutorial' && decoded[index + 1] && decoded[index].type !== decoded[index + 1].type) {
                            const sectionIdx = getSectionIndex(decoded, index);
                            navigate('#/video/' + base + '/' + sectionIdx);
                        } else {
                            navigate('#/q/' + base + '/' + (index + 1));
                        }
                    }
                }
            });
        }

        // Wire show answer button (tutorial mode)
        const showAnswerBtn = document.getElementById('nav-show-answer') as HTMLElement | null;
        if (showAnswerBtn) {
            showAnswerBtn.addEventListener('click', () => {
                Questions.finalise();
                Questions.showAnswer();
                saveCurrentState(sessionKey, index, block);
                // Swap Show Answer for Next / Finish
                showAnswerBtn.style.display = 'none';
                const nextBtn = document.getElementById('nav-next') as HTMLElement | null;
                const finishBtn = document.getElementById('nav-finish-tutorial') as HTMLElement | null;
                if (nextBtn) nextBtn.style.display = '';
                if (finishBtn) finishBtn.style.display = '';
            });
            // If the question was already answered (e.g. navigating back), show Next immediately
            if (block.questions[index]?.answered) {
                showAnswerBtn.style.display = 'none';
                const nextBtn = document.getElementById('nav-next') as HTMLElement | null;
                const finishBtn = document.getElementById('nav-finish-tutorial') as HTMLElement | null;
                if (nextBtn) nextBtn.style.display = '';
                if (finishBtn) finishBtn.style.display = '';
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
                // Score all questions
                saveCurrentState(sessionKey, index, block);
                for (let i = 0; i < block.questions.length; i++) {
                    if (block.questions[i].answered && block.questions[i].score === 0) {
                        // Need to score — load answer features and score
                        const qi = decoded[i];
                        const raData = TrainingData.getReferenceArea(qi.id);
                        if (raData) {
                            const af = TrainingData.getAnswerFeaturesForRA(raData.RA_ID);
                            scoreQuestionOffscreen(block.questions[i], qi.type, af.features || []);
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
                // Score any unanswered questions
                for (let i = 0; i < block.questions.length; i++) {
                    if (block.questions[i].answered && block.questions[i].score === 0) {
                        const qi = decoded[i];
                        const raData = TrainingData.getReferenceArea(qi.id);
                        if (raData) {
                            const af = TrainingData.getAnswerFeaturesForRA(raData.RA_ID);
                            scoreQuestionOffscreen(block.questions[i], qi.type, af.features || []);
                        }
                    }
                }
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

    /** Score a question record without rendering it (for batch scoring on finish). */
    function scoreQuestionOffscreen(qRecord: QuestionRecord, qType: string, answerFeatures: any[]): void {
        if (!qRecord.answered) return;
        switch (qType) {
            case 'SAR': {
                const result = Scoring.scoreSAR(qRecord.userAnswer?.points || [], answerFeatures);
                qRecord.score = result.score;
                break;
            }
            case 'L2': {
                const result = Scoring.scoreL2(qRecord.userAnswer as Record<number, string> || {}, answerFeatures);
                qRecord.score = result.score;
                break;
            }
            case 'L3': {
                const result = Scoring.scoreL3(
                    qRecord.userAnswer as Record<number, { type: string; confidence: string }> || {},
                    answerFeatures
                );
                qRecord.score = result.score;
                break;
            }
            case 'BPP': {
                const target = answerFeatures[0];
                if (target) {
                    const edgeAcc = target.properties?.EdgeAcc_m || 50;
                    const result = Scoring.scoreBPP(qRecord.userAnswer?.points || [], target, edgeAcc);
                    qRecord.score = result.score;
                }
                break;
            }
            case 'EAE': {
                const target = answerFeatures[0];
                if (target) {
                    const refValue = target.properties?.EdgeAcc_m || 50;
                    const result = Scoring.scoreEAE(qRecord.userAnswer?.estimate || 0, refValue);
                    qRecord.score = result.score;
                }
                break;
            }
        }
    }

    function buildQuestionLayout(block: BlockRecord, index: number, isReview: boolean): string {
        // Build style radio list from known presets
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

        const activePreset = (block.enhancementState && block.enhancementState.activePreset) || 's2-alltide';
        let styleListHtml = '';
        for (const p of presetData) {
            const checked = p.key === activePreset ? ' checked' : '';
            styleListHtml += `<label><input type="radio" name="img-style" value="${p.key}"${checked}> ${p.label}</label>`;
        }

        // Progress dots grouped by section
        const totalQ = block.questions ? block.questions.length : 0;
        const decoded = AppState.decodeQuestionList(block.sessionKey);
        let dotsHtml = '';
        let currentSection = '';
        let sectionBoundaryCount = 0;
        for (let d = 0; d < Math.max(totalQ, index + 1); d++) {
            const qType = decoded[d]?.type || '';
            if (qType !== currentSection && d > 0) {
                if (block.mode === 'tutorial') {
                    dotsHtml += `<span class="dot-video-marker" data-section="${sectionBoundaryCount}" title="Video page">&#9654;</span>`;
                } else {
                    dotsHtml += '<span class="dot-separator"></span>';
                }
                sectionBoundaryCount++;
            }
            currentSection = qType;
            let dotClass = 'dot';
            if (d === index) dotClass += ' current';
            else if (block.questions && block.questions[d] && block.questions[d].answered) dotClass += ' filled';
            dotsHtml += `<span class="${dotClass}" data-index="${d}"></span>`;
        }

        // Determine per-section position
        let sectionStart = 0;
        let sectionCount = 0;
        const currentType = decoded[index]?.type || '';
        for (let d = 0; d < decoded.length; d++) {
            if (decoded[d].type === currentType) {
                sectionCount++;
                if (d < index) sectionStart++;
            }
        }
        const posInSection = sectionStart + 1;

        // Mode label
        const modeLabel = block.mode.charAt(0).toUpperCase() + block.mode.slice(1) +
            ' \u00B7 ' + block.difficulty;

        // Bottom panel: question controls rendered by Questions module, nav buttons built here
        let navHtml = '<div class="nav-buttons">';
        if (isReview) {
            if (index > 0) navHtml += '<button id="nav-prev">Prev</button>';
            if (index < totalQ - 1) navHtml += '<button id="nav-next">Next</button>';
            navHtml += '<button id="nav-results" class="btn-primary">Results</button>';
        } else {
            if (index > 0) navHtml += '<button id="nav-prev">Prev</button>';
            if (block.mode === 'tutorial') {
                navHtml += '<button id="nav-show-answer" class="btn-primary btn-show-answer">Show Answer</button>';
                if (index < totalQ - 1) {
                    navHtml += '<button id="nav-next" class="btn-primary" style="display:none;margin-left:auto">Next Question</button>';
                } else {
                    navHtml += '<button id="nav-finish-tutorial" class="btn-primary" style="display:none;margin-left:auto">Finish</button>';
                }
            } else {
                if (block.mode === 'test') {
                    const answeredCount = block.questions.filter(q => q.answered).length;
                    if (index < totalQ - 1) {
                        navHtml += '<button id="nav-finish" class="btn-finish-deemph">Finish Test</button>';
                        navHtml += `<span class="answered-count">${answeredCount}/${totalQ} answered</span>`;
                        navHtml += '<button id="nav-next">Next</button>';
                    } else {
                        navHtml += `<span class="answered-count">${answeredCount}/${totalQ} answered</span>`;
                        navHtml += '<button id="nav-finish">Finish Test</button>';
                    }
                } else {
                    if (index < totalQ - 1) navHtml += '<button id="nav-next">Next</button>';
                }
            }
        }
        navHtml += '</div>';

        return '<div class="question-screen">' +
            // Top bar
            '<div class="top-bar">' +
            '<button class="home-btn" id="nav-home" title="Back to home">\u2302</button>' +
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
            '<div class="overlay-toggles">' +
            '<label><input type="checkbox" id="toggle-reefs"> Outlines</label>' +
            '<label><input type="checkbox" id="toggle-labels"> Labels</label>' +
            '<label><input type="checkbox" id="toggle-notes"> Notes</label>' +
            '</div>' +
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
            '</div>' +
            '</div>' +
            '</div>';
    }

    function saveCurrentState(sessionKey: string, index: number, block?: BlockRecord): void {
        // Save question answer via Questions module (updates in-memory block)
        Questions.finalise();

        if (!mapViewer) return;
        const mapState = mapViewer.getMapState();

        // Use the in-memory block if provided, otherwise fall back to loading from localStorage.
        // Loading fresh from localStorage would discard in-memory answer changes made by finalise().
        const targetBlock = block || AppState.getBlock(sessionKey);
        if (targetBlock) {
            targetBlock.enhancementState = {
                activePreset: mapState.activePreset,
                perStyleVars: mapState.perStyleVars as unknown as Record<string, Record<string, number>>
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
    }

    // === RESULTS SCREEN ===

    function renderResults(mode: string, length: string, difficulty: string, questionList: string): void {
        const sessionKey = questionList;
        const block = AppState.getBlock(sessionKey);
        if (!block) {
            navigate('#/');
            return;
        }

        const base = sessionBasePath(mode, length, difficulty, questionList);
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
        const typeNames: Record<string, string> = {
            'SAR': 'Spot All Reefs', 'L2': 'Classify L2', 'L3': 'Classify L3 + Conf',
            'BPP': 'Boundary Placement', 'EAE': 'Edge Accuracy'
        };
        let typeBreakdownHtml = '';
        for (const t of typeOrder) {
            const qs = block.questions.filter(q => q.questionType === t);
            if (qs.length === 0) continue;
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
        const decoded = AppState.decodeQuestionList(questionList);
        let questionListHtml = '<div class="results-question-list">';
        for (let i = 0; i < total; i++) {
            const q = block.questions[i];
            if (!q) continue;
            const scoreStr = q.answered ? Math.round((q.score || 0) * 100) + '%' : '\u2014';
            const statusClass = !q.answered ? 'unanswered' :
                (q.score || 0) >= 0.99 ? 'pass' : (q.score || 0) >= 0.4 ? 'partial' : 'fail';
            const locId = decoded[i]?.id || q.locationId;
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
        } else if (pct >= 70) {
            celebrationHtml = '<div class="celebration"><span class="celebration-icon">&#11088;</span> Great job!</div>';
        } else if (pct >= 50) {
            celebrationHtml = '<div class="celebration"><span class="celebration-icon">&#128170;</span> Good effort! Keep practising.</div>';
        } else {
            celebrationHtml = '<div class="celebration"><span class="celebration-icon">&#128218;</span> Keep learning! Review your answers below.</div>';
        }

        const modeTitle = block.mode.charAt(0).toUpperCase() + block.mode.slice(1);

        const app = document.getElementById('app')!;
        app.innerHTML =
            '<div class="configure-hero">' +
            '<div class="configure-hero-content">' +
            `<h2>${modeTitle} Complete</h2>` +
            `<p>${modeTitle} \u00B7 ${block.length} \u00B7 ${block.difficulty}</p>` +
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
            `<button onclick="App.navigate('#/configure/${block.mode}')">New ${modeTitle}</button>` +
            `<button onclick="App.copySummary('${sessionKey}')">Copy Summary</button>` +
            `<button onclick="App.navigate('#/')">Home</button>` +
            '</div>' +
            '</div>';
    }

    // === REVIEW SCREEN ===

    function renderReview(mode: string, length: string, difficulty: string, questionList: string, index: number): void {
        renderQuestionInternal(mode, length, difficulty, questionList, index, true);
    }

    // === VIDEO PAGE ===

    function renderVideo(mode: string, length: string, difficulty: string, questionList: string, section: string): void {
        const base = sessionBasePath(mode, length, difficulty, questionList);
        const decoded = AppState.decodeQuestionList(questionList);
        const sectionNum = parseInt(section, 10) || 0;

        // Determine the question index for the first question of the next section.
        // Sections are the type groups in order: SAR=0, L2=1, L3=2, BPP=3, EAE=4.
        // Video N appears after section N, so Continue goes to the start of section N+1.
        const typeOrder = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
        let nextQuestionIndex = decoded.length; // default: end
        let sectionsSeen = 0;
        let prevType = '';
        for (let i = 0; i < decoded.length; i++) {
            if (decoded[i].type !== prevType) {
                if (sectionsSeen === sectionNum + 1) {
                    nextQuestionIndex = i;
                    break;
                }
                sectionsSeen++;
                prevType = decoded[i].type;
            }
        }

        // Select a video deterministically from the question list + section
        const videoSeed = questionList + ':video:' + section;

        const app = document.getElementById('app')!;

        // Load videos and render
        TrainingData.loadVideos().then(() => {
            const video = TrainingData.selectVideo(videoSeed);

            const regionName = video?.properties?.RegionName || 'Video';
            const notes = video?.properties?.Notes || '';
            const highlight = video?.properties?.Highlight || '';
            const author = video?.properties?.Author || '';
            let videoUrl = video?.properties?.URL || '';

            // Convert YouTube URL to embed format
            const embedUrl = youtubeToEmbed(videoUrl);

            // Build the video page layout
            const sectionName = typeOrder[sectionNum] || '';
            const sectionLabel = QUESTION_TYPE_NAMES[sectionName] || sectionName;
            const nextSectionName = typeOrder[sectionNum + 1] || '';
            const nextSectionLabel = QUESTION_TYPE_NAMES[nextSectionName] || 'Results';

            // Build progress dots for the top bar
            const block = AppState.getBlock(questionList);
            let dotsHtml = '';
            let dotSection = '';
            let videoSectionCount = 0;
            for (let d = 0; d < decoded.length; d++) {
                const qType = decoded[d]?.type || '';
                if (qType !== dotSection && d > 0) {
                    if (mode === 'tutorial') {
                        const activeVideoClass = videoSectionCount === sectionNum ? ' active' : '';
                        dotsHtml += `<span class="dot-video-marker${activeVideoClass}" data-section="${videoSectionCount}" title="Video page">&#9654;</span>`;
                    } else {
                        dotsHtml += '<span class="dot-separator"></span>';
                    }
                    videoSectionCount++;
                }
                dotSection = qType;
                let dotClass = 'dot';
                if (block && block.questions && block.questions[d] && block.questions[d].answered) dotClass += ' filled';
                dotsHtml += `<span class="${dotClass}" data-index="${d}"></span>`;
            }

            // Mode label for top bar
            const modeLabel = mode.charAt(0).toUpperCase() + mode.slice(1) +
                ' \u00B7 ' + difficulty;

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
                '</div>' +  // video-bottom-strip
                '</div>' +  // video-content
                '</div>' +  // video-body
                '</div>';   // video-page

            // Initialise map
            const mapEl = document.getElementById('map')!;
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
                        if (ring[0] < minX) minX = ring[0];
                        if (ring[1] < minY) minY = ring[1];
                        if (ring[0] > maxX) maxX = ring[0];
                        if (ring[1] > maxY) maxY = ring[1];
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
            document.querySelectorAll<HTMLInputElement>('input[name="img-style"]').forEach((radio) => {
                radio.addEventListener('change', function () {
                    mapViewer!.applyPreset(this.value);
                    if (enhancementControls) enhancementControls.syncFromMap();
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
            document.getElementById('nav-home')!.addEventListener('click', () => {
                navigate('#/');
            });

            // Wire clickable progress dots on video page
            const dotsContainer = document.querySelector('.progress-dots');
            if (dotsContainer) {
                dotsContainer.addEventListener('click', (e) => {
                    const target = e.target as HTMLElement;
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
            document.getElementById('panel-collapse-toggle')!.addEventListener('click', function () {
                const panel = document.querySelector('.left-panel')!;
                panel.classList.toggle('collapsed');
                this.textContent = panel.classList.contains('collapsed') ? '\u25B6' : '\u25C0';
                setTimeout(() => { mapViewer!.updateSize(); }, 250);
            });

            // Wire divider buttons for split ratio (25/75 -> 50/50 -> 75/25)
            let splitRatio = 0; // 0=25/75, 1=50/50, 2=75/25
            const mapPane = document.getElementById('video-map-pane')!;
            const iframePane = document.getElementById('video-iframe-pane')!;

            function applySplitRatio(): void {
                const ratios = ['1', '1', '3'];
                const iframeRatios = ['3', '1', '1'];
                mapPane.style.flex = ratios[splitRatio];
                iframePane.style.flex = iframeRatios[splitRatio];
                setTimeout(() => { mapViewer!.updateSize(); }, 250);
            }
            applySplitRatio();

            document.getElementById('divider-left')!.addEventListener('click', () => {
                if (splitRatio > 0) { splitRatio--; applySplitRatio(); }
            });
            document.getElementById('divider-right')!.addEventListener('click', () => {
                if (splitRatio < 2) { splitRatio++; applySplitRatio(); }
            });

            // Wire continue button
            document.getElementById('video-continue')!.addEventListener('click', () => {
                if (nextQuestionIndex >= decoded.length) {
                    // No more questions, go to results
                    navigate('#/results/' + base);
                } else {
                    navigate('#/q/' + base + '/' + nextQuestionIndex);
                }
            });
        });
    }

    /** Convert a YouTube URL to an embeddable iframe URL. */
    function youtubeToEmbed(url: string): string {
        if (!url) return '';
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
                    if (tMatch) timeParam = '?start=' + tMatch[1];
                }
            } else if (url.indexOf('youtube.com') >= 0) {
                const vMatch = url.match(/[?&]v=([^&]+)/);
                if (vMatch) videoId = vMatch[1];
                const tMatch = url.match(/[?&]t=(\d+)/);
                if (tMatch) timeParam = '?start=' + tMatch[1];
            }
        } catch {
            return '';
        }
        if (!videoId) return '';
        return 'https://www.youtube.com/embed/' + videoId + timeParam;
    }

    /** Escape HTML special characters. */
    function escapeHtml(text: string): string {
        const div = document.createElement('div');
        div.appendChild(document.createTextNode(text));
        return div.innerHTML;
    }

    // === PUBLIC API ===

    function deleteSession(sessionKey: string): void {
        if (confirm('Delete this session? This cannot be undone.')) {
            AppState.deleteBlock(sessionKey);
            renderLanding();
        }
    }

    function copySummary(sessionKey: string): void {
        const text = generateSummaryText(sessionKey);
        if (!text) return;
        navigator.clipboard.writeText(text).then(() => {
            alert('Summary copied to clipboard.');
        }).catch(() => {
            prompt('Copy this text:', text);
        });
    }

    /**
     * Generate a detailed markdown summary of session results.
     */
    function generateSummaryText(sessionKey: string): string {
        const block = AppState.getBlock(sessionKey);
        if (!block) return '';

        const SITE_BASE = 'https://open-aims.github.io/AU_NESP-MaC-3-17_AIMS_Reef-map-guide/';
        const typeOrder = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
        const typeNames: Record<string, string> = {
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
        const lengthTitle = block.length.charAt(0).toUpperCase() + block.length.slice(1);
        const diffTitle = block.difficulty.charAt(0).toUpperCase() + block.difficulty.slice(1);

        const now = new Date();
        const dateStr = now.getDate() + ' ' +
            ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][now.getMonth()] + ' ' +
            now.getFullYear();

        const lines: string[] = [];
        lines.push('# Reef Map Guide Results');
        lines.push('');
        lines.push(`**Mode:** ${modeTitle} | **Length:** ${lengthTitle} | **Difficulty:** ${diffTitle}`);
        lines.push(`**Date:** ${dateStr}`);
        lines.push(`**Overall Score:** ${pct}% (${answered}/${total} questions answered)`);
        lines.push('');

        // Per-type sections with individual question rows
        const decoded = AppState.decodeQuestionList(sessionKey);

        for (const t of typeOrder) {
            const indices: number[] = [];
            for (let i = 0; i < total; i++) {
                if (block.questions[i] && block.questions[i].questionType === t) {
                    indices.push(i);
                }
            }
            if (indices.length === 0) continue;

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
                const locId = decoded[idx]?.id || q.locationId;
                const scoreStr = q.answered ? Math.round((q.score || 0) * 100) + '%' : '\u2014';
                const detail = formatQuestionDetail(q);
                lines.push(`| ${idx + 1} | ${locId} | ${scoreStr} | ${detail} |`);
            }
            lines.push('');
        }

        // Review link
        const base = sessionBasePath(block.mode, block.length, block.difficulty, sessionKey);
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
    function formatQuestionDetail(q: QuestionRecord): string {
        if (!q.answered) return 'Not answered';
        const answer = q.userAnswer;

        switch (q.questionType) {
            case 'SAR': {
                if (answer && answer.noReefs) return 'Marked: no reefs';
                const nPoints = answer?.points?.length || 0;
                return `Marked ${nPoints} point${nPoints !== 1 ? 's' : ''}`;
            }
            case 'L2': {
                if (!answer) return '';
                const entries: string[] = [];
                for (const key of Object.keys(answer)) {
                    if (answer[key]) entries.push(answer[key]);
                }
                return entries.join(', ') || '';
            }
            case 'L3': {
                if (!answer) return '';
                const entries: string[] = [];
                for (const key of Object.keys(answer)) {
                    const a = answer[key];
                    if (a && (a.type || a.confidence)) {
                        const parts: string[] = [];
                        if (a.type) parts.push(a.type);
                        if (a.confidence) parts.push(a.confidence);
                        entries.push(parts.join(' / '));
                    }
                }
                return entries.join('; ') || '';
            }
            case 'BPP': {
                const nPoints = answer?.points?.length || 0;
                return `${nPoints} point${nPoints !== 1 ? 's' : ''} placed`;
            }
            case 'EAE': {
                const est = answer?.estimate;
                if (est != null && !isNaN(est)) return `Estimate: ${est} m`;
                return '';
            }
            default:
                return '';
        }
    }

    // === INIT ===

    function init(): void {
        // Cache the static landing page HTML so it can be restored
        // after navigating away. The source of truth is src/index.html.
        const app = document.getElementById('app')!;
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
    } else {
        init();
    }

    return {
        navigate,
        deleteSession,
        copySummary
    };
})();
