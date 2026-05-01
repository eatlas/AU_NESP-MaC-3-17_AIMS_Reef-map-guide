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
        const app = document.getElementById('app')!;
        const sessions = AppState.listBlocks();

        let sessionHtml = '';
        if (sessions.length > 0) {
            sessionHtml = '<div class="session-list"><h2>Previous Sessions</h2>';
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
                const actionBtn = s.completed
                    ? `<button onclick="App.navigate('#/results/${base}')">Review</button>`
                    : `<button onclick="App.navigate('#/q/${base}/${s.currentIndex}')">Resume</button>`;

                sessionHtml +=
                    '<div class="session-item">' +
                    `<div class="meta"><strong>${s.mode}</strong> ${s.length} ${s.difficulty}${scoreStr}</div>` +
                    `<div class="progress-bar"><div class="progress-bar-fill" style="width:${pct}%"></div></div>` +
                    actionBtn +
                    `<button class="delete" onclick="App.deleteSession('${s.sessionKey}')">Del</button>` +
                    '</div>';
            }
            sessionHtml += '</div>';
        }

        app.innerHTML =
            '<div class="landing">' +
            '<h1>Reef Boundary Mapping Training Guide</h1>' +
            '<p class="tagline">Training and testing for reef boundary digitisation</p>' +
            '<div class="landing-buttons">' +
            `<button onclick="App.navigate('#/configure/tutorial')">Tutorial</button>` +
            `<button onclick="App.navigate('#/configure/test')">Test</button>` +
            '</div>' +
            sessionHtml +
            '</div>';
    }

    // === CONFIGURE SCREEN ===

    function renderConfigure(mode: string): void {
        const app = document.getElementById('app')!;
        app.innerHTML =
            '<div class="configure">' +
            '<h2>Configure ' + mode.charAt(0).toUpperCase() + mode.slice(1) + '</h2>' +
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
            `<button class="btn-secondary" onclick="App.navigate('#/')">← Back to Home</button>` +
            '</div>' +
            '</div>';

        document.getElementById('cfg-start')!.addEventListener('click', () => {
            const lengthEl = document.querySelector<HTMLInputElement>('input[name="cfg-length"]:checked');
            const diffEl = document.querySelector<HTMLInputElement>('input[name="cfg-difficulty"]:checked');
            const length = lengthEl ? lengthEl.value : 'short';
            const difficulty = diffEl ? diffEl.value : 'easy';

            const poolMode = (mode === 'tutorial' || mode === 'test') ? mode as 'tutorial' | 'test' : 'tutorial' as const;

            TrainingData.loadPool(poolMode).then((pool) => {
                // Filter by difficulty (Mixed includes all)
                const filtered = difficulty === 'mixed'
                    ? pool
                    : pool.filter(e => e.difficulty.toLowerCase() === difficulty);

                const perType = length === 'short' ? 4 : 8;
                const typeOrder = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
                const questions: {id: string, type: string}[] = [];

                for (const type of typeOrder) {
                    const eligible = filtered.filter(e => e.eligibleTypes.indexOf(type) >= 0);
                    const selected = selectWithDiversity(eligible, perType);
                    for (const entry of selected) {
                        questions.push({ id: entry.id, type });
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

    function renderQuestion(mode: string, length: string, difficulty: string, questionList: string, index: number): void {
        const sessionKey = questionList;
        const block = AppState.getBlock(sessionKey);
        if (!block) {
            navigate('#/');
            return;
        }

        AppState.updateProgress(sessionKey, index);

        const app = document.getElementById('app')!;
        app.innerHTML = buildQuestionLayout(block, index);

        const base = sessionBasePath(mode, length, difficulty, questionList);

        // Initialise map
        const mapEl = document.getElementById('map')!;
        mapViewer = new MapViewer(mapEl);

        // Apply saved enhancement state
        if (block.enhancementState && block.enhancementState.perStyleVars) {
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
            saveCurrentState(sessionKey, index);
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

        // Load training data and apply to map based on decoded question list
        TrainingData.load().then(() => {
            const decoded = AppState.decodeQuestionList(questionList);
            const totalQuestions = decoded.length;
            if (index < totalQuestions) {
                const q = decoded[index];
                const ra = TrainingData.getReferenceArea(q.id);
                if (ra) {
                    const features = TrainingData.getAnswerFeaturesForRA(ra.RA_ID);
                    const annotations = TrainingData.getAnnotationsForRA(ra.RA_ID);

                    mapViewer!.setBbox(ra.bbox);
                    mapViewer!.setReefFeatures(features);
                    mapViewer!.setAnnotationPoints(annotations);
                    mapViewer!.fitBounds(ra.bbox, { padding: [20, 20, 20, 20] });

                    // Update position label
                    const posEl = document.querySelector('.position');
                    if (posEl) posEl.textContent = `Q ${index + 1} of ${totalQuestions}`;

                    // Update type label with region
                    const typeEl = document.querySelector('.question-type');
                    if (typeEl) typeEl.textContent = ra.RegionName || '\u2014';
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
                saveCurrentState(sessionKey, index);
                if (index > 0) navigate('#/q/' + base + '/' + (index - 1));
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                saveCurrentState(sessionKey, index);
                navigate('#/q/' + base + '/' + (index + 1));
            });
        }

        // Wire finish button (test mode)
        const finishBtn = document.getElementById('nav-finish');
        if (finishBtn) {
            finishBtn.addEventListener('click', () => {
                saveCurrentState(sessionKey, index);
                AppState.completeBlock(sessionKey);
                navigate('#/results/' + base);
            });
        }
    }

    function buildQuestionLayout(block: BlockRecord, index: number): string {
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

        // Progress dots
        const totalQ = block.questions ? block.questions.length : 0;
        let dotsHtml = '';
        for (let d = 0; d < Math.max(totalQ, index + 1); d++) {
            let dotClass = 'dot';
            if (d === index) dotClass += ' current';
            else if (block.questions && block.questions[d] && block.questions[d].answered) dotClass += ' filled';
            dotsHtml += `<span class="${dotClass}"></span>`;
        }

        // Mode label
        const modeLabel = block.mode.charAt(0).toUpperCase() + block.mode.slice(1) +
            ' \u00B7 ' + block.difficulty;

        // Bottom panel content (placeholder for Phase 3)
        const bottomContent = '<div class="controls"><span style="color:#888">Question controls will appear here (Phase 3)</span></div>';
        let navHtml = '<div class="nav-buttons">';
        if (index > 0) navHtml += '<button id="nav-prev">Prev</button>';
        navHtml += '<button id="nav-next">Next</button>';
        if (block.mode === 'test') navHtml += '<button id="nav-finish" class="btn-finish">Finish Test</button>';
        navHtml += '</div>';

        return '<div class="question-screen">' +
            // Top bar
            '<div class="top-bar">' +
            '<button class="home-btn" id="nav-home" title="Back to home">\u2302</button>' +
            `<span class="mode-label">${modeLabel}</span>` +
            '<span class="question-type">\u2014</span>' +
            `<span class="position">Q ${index + 1}</span>` +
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
            // Map
            '<div class="map-container">' +
            '<div class="map-area">' +
            '<div id="map"></div>' +
            '<button class="reset-view-btn" id="reset-view-btn">Reset View</button>' +
            '</div>' +
            // Bottom panel
            '<div class="bottom-panel">' +
            '<div class="question-header">' +
            '<span class="type-label">\u2014</span>' +
            '<span class="help-icon">?</span>' +
            '</div>' +
            bottomContent +
            navHtml +
            '</div>' +
            '</div>' +
            '</div>' +
            '</div>';
    }

    function saveCurrentState(sessionKey: string, _index: number): void {
        if (!mapViewer) return;
        const mapState = mapViewer.getMapState();
        AppState.saveEnhancementState(sessionKey, {
            activePreset: mapState.activePreset,
            perStyleVars: mapState.perStyleVars as unknown as Record<string, Record<string, number>>
        });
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

        const app = document.getElementById('app')!;
        app.innerHTML =
            '<div class="landing">' +
            '<h1>Results</h1>' +
            `<p><strong>${block.mode}</strong> \u00B7 ${block.length} \u00B7 ${block.difficulty}</p>` +
            `<p style="font-size:1.4rem; margin:16px 0"><strong>${pct}%</strong> (${answered}/${total} answered)</p>` +
            '<p style="color:#888; margin-bottom:24px">Detailed per-type scoring will be available in Phase 3.</p>' +
            '<div class="landing-buttons">' +
            `<button onclick="App.navigate('#/review/${base}/0')">Review All</button>` +
            `<button onclick="App.navigate('#/')">Home</button>` +
            '</div>' +
            '</div>';
    }

    // === REVIEW SCREEN ===

    function renderReview(mode: string, length: string, difficulty: string, questionList: string, index: number): void {
        renderQuestion(mode, length, difficulty, questionList, index);
    }

    // === VIDEO PAGE ===

    function renderVideo(mode: string, length: string, difficulty: string, questionList: string, section: string): void {
        const base = sessionBasePath(mode, length, difficulty, questionList);
        const app = document.getElementById('app')!;
        app.innerHTML =
            '<div class="landing">' +
            '<h1>Video</h1>' +
            '<p style="color:#888">Video pages will be implemented in Phase 4.</p>' +
            '<div class="landing-buttons">' +
            `<button onclick="App.navigate('#/q/${base}/${section}')">Continue</button>` +
            '</div>' +
            '</div>';
    }

    // === PUBLIC API ===

    function deleteSession(sessionKey: string): void {
        if (confirm('Delete this session? This cannot be undone.')) {
            AppState.deleteBlock(sessionKey);
            renderLanding();
        }
    }

    // === INIT ===

    function init(): void {
        window.addEventListener('hashchange', handleRoute);
        handleRoute();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        navigate,
        deleteSession
    };
})();
