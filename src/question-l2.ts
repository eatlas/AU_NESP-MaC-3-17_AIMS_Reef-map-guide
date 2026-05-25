/**
 * question-l2.ts — Classify L2 Type question handler.
 */

const QuestionL2: QuestionHandler = (() => {

    function renderControls(ctx: QuestionContext): string {
        const total = ctx.answerFeatures.length;
        if (total === 0) return '<p>No features at this location.</p>';

        let html = '<div class="feature-cards">';
        for (let i = 0; i < total; i++) {
            const activeClass = i === ctx.currentFeatureIndex ? ' active' : '';
            html += `<div class="feature-card${activeClass}" data-feat-idx="${i}">`;
            html += `<div class="feature-card-header">Feature ${i + 1}</div>`;
            html += `<div class="l2-radios">`;
            for (const opt of L2_OPTIONS) {
                const disabled = ctx.isReview ? ' disabled' : '';
                html += `<label><input type="radio" name="l2-type-${i}" value="${opt}"${disabled}> ${opt}</label>`;
            }
            html += '</div>';
            html += '</div>';
        }
        html += '</div>';
        return html;
    }

    function wireInteractions(ctx: QuestionContext): void {
        QuestionHelpers.wireFeatureCardClicks(ctx);

        if (!ctx.isReview) {
            for (let i = 0; i < ctx.answerFeatures.length; i++) {
                const radios = document.querySelectorAll<HTMLInputElement>(`input[name="l2-type-${i}"]`);
                radios.forEach(radio => {
                    radio.addEventListener('change', () => {
                        ctx.onAnswerChanged();
                    });
                });
            }
        }

        restoreSelection(ctx);
        QuestionHelpers.highlightFeature(ctx);
    }

    function restoreSelection(ctx: QuestionContext): void {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        if (!qRecord || !qRecord.userAnswer) return;
        const answers = qRecord.userAnswer as Record<number, string>;
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const current = answers[i];
            if (current) {
                const radio = document.querySelector<HTMLInputElement>(
                    `input[name="l2-type-${i}"][value="${current}"]`);
                if (radio) radio.checked = true;
            }
        }
    }

    function saveAnswer(ctx: QuestionContext): AnswerResult {
        const answers: Record<number, string> = {};
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const selected = document.querySelector<HTMLInputElement>(`input[name="l2-type-${i}"]:checked`);
            if (selected) {
                answers[i] = selected.value;
            }
        }
        let anyAnswered = false;
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            if (answers[i]) { anyAnswered = true; break; }
        }
        return { userAnswer: answers, answered: anyAnswered };
    }

    function isComplete(ctx: QuestionContext): boolean {
        for (let i = 0; i < ctx.answerFeatures.length; i++) {
            const selected = document.querySelector<HTMLInputElement>(`input[name="l2-type-${i}"]:checked`);
            if (!selected) return false;
        }
        return ctx.answerFeatures.length > 0;
    }

    function score(ctx: QuestionContext): number {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const result = Scoring.scoreL2(
            qRecord.userAnswer as Record<number, string>,
            ctx.answerFeatures
        );
        return result.score;
    }

    function scoreOffscreen(qRecord: QuestionRecord, answerFeatures: any[]): number {
        const result = Scoring.scoreL2(qRecord.userAnswer as Record<number, string> || {}, answerFeatures);
        return result.score;
    }

    function renderAnswerContent(ctx: QuestionContext): string {
        const qRecord = ctx.block.questions[ctx.questionIndex];
        const result = Scoring.scoreL2(
            qRecord.userAnswer as Record<number, string> || {},
            ctx.answerFeatures
        );
        let html = '';
        for (const pf of result.perFeature) {
            const mark = pf.correct ? '\u2714' : '\u2718';
            html += `<p>${mark} Feature ${pf.featureIndex + 1}: ` +
                `${pf.userAnswer || '\u2014'} (expected: ${pf.expected})</p>`;
        }
        return html;
    }

    function getOverlayDefaults(isReview: boolean): OverlayConfig {
        if (isReview) return { reefs: true, labels: true, annotations: true };
        return { reefs: true, labels: true, annotations: false };
    }

    function restoreAnswer(_ctx: QuestionContext, _userAnswer: any): void {
        // L2 restoration is handled in wireInteractions via restoreSelection
    }

    function cleanup(_map: any): void {
        // L2 has no map layers to clean up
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

QuestionRegistry.register('L2', QuestionL2);
