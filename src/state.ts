/**
 * state.ts — localStorage read/write for block records and question records.
 *
 * Manages session persistence: save on navigation and beforeunload.
 * Sessions are keyed by batch-based session keys (e.g. "tutorial-01").
 */

interface QuestionRecord {
    questionIndex: number;
    locationId: string;
    reefId: string;
    questionType: string;
    userAnswer: any;
    score: number;
    answered: boolean;
    mapState?: {
        center?: [number, number];
        zoom?: number;
        activePreset?: string;
    };
}

interface EnhancementStateRecord {
    activePreset?: string;
    perStyleVars?: Record<string, Record<string, number>>;
}

interface BlockRecord {
    sessionKey: string;
    mode: string;
    batch: number;
    difficulty: string;
    currentIndex: number;
    completed: boolean;
    enhancementState: EnhancementStateRecord;
    questions: QuestionRecord[];
    lastAccessed: number;
}

const AppState = (() => {
    const STORAGE_KEY = 'reef-map-guide-sessions';
    const CURRENT_VERSION = 1;

    // Valid question type codes in canonical order.
    const TYPE_ORDER = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];

    interface SessionStore {
        version: number;
        sessions: Record<string, BlockRecord>;
    }

    function loadStore(): SessionStore {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return { version: CURRENT_VERSION, sessions: {} };
            const parsed = JSON.parse(raw);
            // Detect legacy format: flat Record<string, BlockRecord> without version field
            if (parsed && typeof parsed === 'object' && !('version' in parsed)) {
                // Legacy: the entire object is the sessions map
                return { version: CURRENT_VERSION, sessions: parsed as Record<string, BlockRecord> };
            }
            const store = parsed as SessionStore;
            migrate(store);
            return store;
        } catch {
            return { version: CURRENT_VERSION, sessions: {} };
        }
    }

    function saveStore(store: SessionStore): void {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        } catch {
            // Storage full or unavailable; silently ignore.
        }
    }

    /** Migrate session store from older versions. */
    function migrate(store: SessionStore): void {
        if (!store.version) {
            store.version = CURRENT_VERSION;
        }
        // Future migrations: if (store.version < 2) { ... store.version = 2; }
    }

    function loadAll(): Record<string, BlockRecord> {
        return loadStore().sessions;
    }

    function saveAll(sessions: Record<string, BlockRecord>): void {
        saveStore({ version: CURRENT_VERSION, sessions });
    }

    function getBlock(sessionKey: string): BlockRecord | null {
        const sessions = loadAll();
        return sessions[sessionKey] || null;
    }

    function saveBlock(block: BlockRecord): void {
        const sessions = loadAll();
        sessions[block.sessionKey] = block;
        saveAll(sessions);
    }

    function deleteBlock(sessionKey: string): void {
        const sessions = loadAll();
        delete sessions[sessionKey];
        saveAll(sessions);
    }

    function listBlocks(): BlockRecord[] {
        const sessions = loadAll();
        const list: BlockRecord[] = [];
        for (const key in sessions) {
            if (Object.prototype.hasOwnProperty.call(sessions, key)) {
                list.push(sessions[key]);
            }
        }
        list.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
        return list;
    }

    /** Generate a session key from mode and batch number. */
    function sessionKey(mode: string, batch: number): string {
        return mode + '-' + String(batch).padStart(2, '0');
    }

    function createBlock(key: string, mode: string, batch: number, difficulty: string): BlockRecord {
        const block: BlockRecord = {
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

    function updateProgress(key: string, index: number): void {
        const block = getBlock(key);
        if (!block) return;
        block.currentIndex = index;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }

    function completeBlock(key: string): void {
        const block = getBlock(key);
        if (!block) return;
        block.completed = true;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }

    function saveEnhancementState(key: string, enhancementState: EnhancementStateRecord): void {
        const block = getBlock(key);
        if (!block) return;
        block.enhancementState = enhancementState;
        saveBlock(block);
    }

    function saveQuestion(key: string, questionIndex: number, questionData: QuestionRecord): void {
        const block = getBlock(key);
        if (!block) return;
        block.questions[questionIndex] = questionData;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }

    /**
     * Migrate legacy sessions. Detect old question-list-keyed sessions
     * (keys containing ':' or ';') and old seed-keyed entries, and remove them.
     */
    function migrateLegacySessions(): void {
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
        if (changed) saveAll(sessions);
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
