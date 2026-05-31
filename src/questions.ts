/**
 * questions.ts — Thin orchestrator that delegates to registered question
 * type handlers via QuestionRegistry.
 *
 * Public API consumed by app.ts:
 *   Questions.render(mapViewer, block, questionIndex, mode, answerFeatures, isReview)
 *   Questions.cleanup()
 *   Questions.showAnswer()
 *   Questions.getAnswer()
 *   Questions.finalise()
 *   Questions.scoreOffscreen(qRecord, qType, answerFeatures)
 *   Questions.answerRevealed
 */

const Questions = (() => {
    let _ctx: QuestionContext | null = null;
    let _handler: QuestionHandler | null = null;
    let _answerRevealed: boolean = false;
    let _helpVisible: boolean = false;

    function render(
        mapViewer: MapViewer,
        block: BlockRecord,
        questionIndex: number,
        mode: string,
        answerFeatures: any[],
        isReview: boolean
    ): void {
        cleanup();

        const qRecord = block.questions[questionIndex];
        if (!qRecord) return;

        _handler = QuestionRegistry.get(qRecord.questionType);
        if (!_handler) return;

        _ctx = {
            mapViewer, block, questionIndex, mode, answerFeatures, isReview,
            currentFeatureIndex: 0,
            onAnswerChanged: handleAnswerChanged,
        };
        _answerRevealed = isReview;
        _helpVisible = false;

        // Restore saved answer if resuming
        if (qRecord.answered && qRecord.userAnswer) {
            _handler.restoreAnswer(_ctx, qRecord.userAnswer);
        }

        renderBottomPanel(qRecord.questionType, isReview);
        configureOverlays(isReview);

        if (isReview || (qRecord.answered && mode === 'tutorial')) {
            showAnswer();
        }

        updateNextButtonState();
    }

    function handleAnswerChanged(): void {
        if (!_handler || !_ctx) return;
        const qRecord = _ctx.block.questions[_ctx.questionIndex];
        if (!qRecord) return;
        const result = _handler.saveAnswer(_ctx);
        qRecord.userAnswer = result.userAnswer;
        qRecord.answered = result.answered;
        updateNextButtonState();
        updateCurrentDot();
    }

    /** Update the current question's progress dot classes to reflect answered/noted state. */
    function updateCurrentDot(): void {
        if (!_ctx) return;
        const dot = document.querySelector(`.progress-dots .dot[data-index="${_ctx.questionIndex}"]`) as HTMLElement | null;
        if (!dot) return;

        // Update filled state
        const qRecord = _ctx.block.questions[_ctx.questionIndex];
        if (qRecord && qRecord.answered) {
            dot.classList.add('filled');
        } else {
            dot.classList.remove('filled');
        }

        // Update noted state (validation mode)
        if (_ctx.block.mode === 'validate') {
            const valStore = ValidationState.load();
            const valTab = ValidationState.getActiveTab(valStore);
            const rec = ValidationState.getFeatureRecord(valTab, _ctx.block.batch, _ctx.questionIndex);
            if (rec && rec.note) {
                dot.classList.add('noted');
            } else {
                dot.classList.remove('noted');
            }
        }
    }

    function cleanup(): void {
        if (_handler && _ctx) {
            _handler.cleanup(_ctx.mapViewer.getMap());
        }
        _handler = null;
        _ctx = null;
    }

    function configureOverlays(isReview: boolean): void {
        if (!_handler || !_ctx) return;
        const config = _handler.getOverlayDefaults(isReview);
        _ctx.mapViewer.setOverlayVisible('reefs', config.reefs);
        _ctx.mapViewer.setOverlayVisible('labels', config.labels);
        _ctx.mapViewer.setOverlayVisible('annotations', config.annotations);
        syncOverlayCheckboxes();
    }

    function syncOverlayCheckboxes(): void {
        if (!_ctx) return;
        const reefsCb = document.getElementById('toggle-reefs') as HTMLInputElement | null;
        const labelsCb = document.getElementById('toggle-labels') as HTMLInputElement | null;
        const notesCb = document.getElementById('toggle-notes') as HTMLInputElement | null;
        if (reefsCb) reefsCb.checked = _ctx.mapViewer.isOverlayVisible('reefs');
        if (labelsCb) labelsCb.checked = _ctx.mapViewer.isOverlayVisible('labels');
        if (notesCb) notesCb.checked = _ctx.mapViewer.isOverlayVisible('annotations');
    }

    // ---------------------------------------------------------------
    // Bottom panel rendering
    // ---------------------------------------------------------------

    function renderBottomPanel(qType: string, isReview: boolean): void {
        if (!_handler || !_ctx) return;
        const container = document.getElementById('question-content');
        if (!container) return;

        const typeName = QUESTION_TYPE_NAMES[qType] || qType;

        let html = '<div class="question-header">' +
            '<span class="type-label">' + typeName + '</span>' +
            '<span class="help-icon" id="q-help-toggle" title="Help">?</span>' +
            '</div>';

        html += '<div class="question-help" id="q-help-overlay" style="display:none">' +
            '<p>' + (QUESTION_TYPE_HELP[qType] || '') + '</p>' +
            '<button id="q-help-close">Close</button>' +
            '</div>';

        html += '<div class="question-controls" id="q-controls">';
        html += _handler.renderControls(_ctx);
        html += '</div>';

        container.innerHTML = html;

        wireHelpToggle();
        _handler.wireInteractions(_ctx);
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
            });
        }
    }

    // ---------------------------------------------------------------
    // Next button state
    // ---------------------------------------------------------------

    function updateNextButtonState(): void {
        if (!_handler || !_ctx) return;
        const nextBtn = document.getElementById('nav-next');
        const finishBtn = document.getElementById('nav-finish');
        const targetBtn = nextBtn || finishBtn;
        if (!targetBtn) return;
        if (_handler.isComplete(_ctx)) {
            targetBtn.classList.add('btn-primary');
            targetBtn.classList.remove('btn-finish-deemph');
        } else {
            targetBtn.classList.remove('btn-primary');
            if (targetBtn === finishBtn && nextBtn) {
                targetBtn.classList.add('btn-finish-deemph');
            }
        }
    }

    // ---------------------------------------------------------------
    // Show Answer
    // ---------------------------------------------------------------

    function showAnswer(): void {
        if (!_handler || !_ctx) return;
        _answerRevealed = true;

        const qRecord = _ctx.block.questions[_ctx.questionIndex];
        if (!qRecord) return;

        // Score if not yet scored
        if (qRecord.answered && qRecord.score === 0) {
            qRecord.score = _handler.score(_ctx);
        }

        // Show overlays
        _ctx.mapViewer.setOverlayVisible('reefs', true);
        _ctx.mapViewer.setOverlayVisible('labels', true);
        _ctx.mapViewer.setOverlayVisible('annotations', true);
        syncOverlayCheckboxes();

        // Handler-specific reveal logic (e.g. BPP snap lines)
        if (_handler.onAnswerReveal) {
            _handler.onAnswerReveal(_ctx);
        }

        // Show answer reveal panel
        const revealEl = document.getElementById('q-answer-reveal');
        if (!revealEl) return;

        const scorePercent = Math.round((qRecord.score || 0) * 100);
        let html = '<div class="answer-content">';
        html += '<div class="score-flash">' + scorePercent + '%</div>';
        html += _handler.renderAnswerContent(_ctx);

        // Commentary from reference area
        const ra = TrainingData.getReferenceArea(qRecord.locationId);
        if (ra && ra.Commentary) {
            html += '<div class="commentary"><strong>Commentary:</strong> ' + ra.Commentary + '</div>';
        }

        html += '</div>';
        revealEl.innerHTML = html;
        revealEl.style.display = '';

        const scoreEl = revealEl.querySelector('.score-flash');
        if (scoreEl) {
            scoreEl.classList.add('animate');
            setTimeout(() => scoreEl.classList.remove('animate'), 600);
        }
    }

    // ---------------------------------------------------------------
    // Public API
    // ---------------------------------------------------------------

    function getAnswer(): void {
        handleAnswerChanged();
    }

    function finalise(): number {
        getAnswer();
        if (!_handler || !_ctx) return 0;
        const qRecord = _ctx.block.questions[_ctx.questionIndex];
        if (!qRecord || !qRecord.answered) return 0;
        qRecord.score = _handler.score(_ctx);
        return qRecord.score;
    }

    function scoreOffscreen(qRecord: QuestionRecord, qType: string, answerFeatures: any[]): void {
        const handler = QuestionRegistry.get(qType);
        if (!handler || !qRecord.answered) return;
        qRecord.score = handler.scoreOffscreen(qRecord, answerFeatures);
    }

    return {
        render,
        cleanup,
        showAnswer,
        getAnswer,
        finalise,
        scoreOffscreen,
        get answerRevealed() { return _answerRevealed; },
    };
})();
