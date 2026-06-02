"use strict";
/**
 * state.ts — localStorage read/write for block records and question records.
 *
 * Manages session persistence: save on navigation and beforeunload.
 * Sessions are keyed by batch-based session keys (e.g. "tutorial-01").
 */
const AppState = (() => {
    const STORAGE_KEY = 'reef-map-guide-sessions';
    // Valid question type codes in canonical order.
    const TYPE_ORDER = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];
    function loadAll() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        }
        catch (_a) {
            return {};
        }
    }
    function saveAll(sessions) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
        }
        catch (_a) {
            // Storage full or unavailable; silently ignore.
        }
    }
    function getBlock(sessionKey) {
        const sessions = loadAll();
        return sessions[sessionKey] || null;
    }
    function saveBlock(block) {
        const sessions = loadAll();
        sessions[block.sessionKey] = block;
        saveAll(sessions);
    }
    function deleteBlock(sessionKey) {
        const sessions = loadAll();
        delete sessions[sessionKey];
        saveAll(sessions);
    }
    function listBlocks() {
        const sessions = loadAll();
        const list = [];
        for (const key in sessions) {
            if (Object.prototype.hasOwnProperty.call(sessions, key)) {
                list.push(sessions[key]);
            }
        }
        list.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
        return list;
    }
    /** Generate a session key from mode and batch number. */
    function sessionKey(mode, batch) {
        return mode + '-' + String(batch).padStart(2, '0');
    }
    function createBlock(key, mode, batch, difficulty) {
        const block = {
            sessionKey: key,
            mode,
            batch,
            difficulty,
            currentIndex: 0,
            completed: false,
            enhancementState: {},
            questions: [],
            lastAccessed: Date.now()
        };
        saveBlock(block);
        return block;
    }
    function updateProgress(key, index) {
        const block = getBlock(key);
        if (!block)
            return;
        block.currentIndex = index;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }
    function completeBlock(key) {
        const block = getBlock(key);
        if (!block)
            return;
        block.completed = true;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }
    function saveEnhancementState(key, enhancementState) {
        const block = getBlock(key);
        if (!block)
            return;
        block.enhancementState = enhancementState;
        saveBlock(block);
    }
    function saveQuestion(key, questionIndex, questionData) {
        const block = getBlock(key);
        if (!block)
            return;
        block.questions[questionIndex] = questionData;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }
    /**
     * Migrate legacy sessions. Detect old question-list-keyed sessions
     * (keys containing ':' or ';') and old seed-keyed entries, and remove them.
     */
    function migrateLegacySessions() {
        const sessions = loadAll();
        const legacyPattern = /^[A-Z]{3}-[A-Z0-9]{4,8}$/;
        let changed = false;
        for (const key in sessions) {
            if (Object.prototype.hasOwnProperty.call(sessions, key)) {
                if (legacyPattern.test(key) || key.indexOf(':') >= 0 || key.indexOf(';') >= 0) {
                    delete sessions[key];
                    changed = true;
                }
            }
        }
        if (changed)
            saveAll(sessions);
    }
    // Run migration on load
    migrateLegacySessions();
    // Save on beforeunload (safety net)
    window.addEventListener('beforeunload', () => {
        // State is already saved by navigation handlers; placeholder for future flush logic.
    });
    return {
        getBlock,
        saveBlock,
        deleteBlock,
        listBlocks,
        sessionKey,
        createBlock,
        updateProgress,
        completeBlock,
        saveEnhancementState,
        saveQuestion,
    };
})();
//# sourceMappingURL=state.js.map