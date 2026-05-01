/**
 * state.ts — localStorage read/write for block records and question records.
 *
 * Manages session persistence: save on navigation and beforeunload.
 * Sessions are keyed by the encoded question-list string from the URL hash.
 */

interface QuestionRecord {
    questionIndex: number;
    locationId: string;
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
    length: string;
    difficulty: string;
    currentIndex: number;
    completed: boolean;
    enhancementState: EnhancementStateRecord;
    questions: QuestionRecord[];
    lastAccessed: number;
}

const AppState = (() => {
    const STORAGE_KEY = 'reef-map-guide-sessions';

    // Valid question type codes in canonical order.
    const TYPE_ORDER = ['SAR', 'L2', 'L3', 'BPP', 'EAE'];

    function loadAll(): Record<string, BlockRecord> {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch {
            return {};
        }
    }

    function saveAll(sessions: Record<string, BlockRecord>): void {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
        } catch {
            // Storage full or unavailable; silently ignore.
        }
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

    function createBlock(sessionKey: string, mode: string, length: string, difficulty: string): BlockRecord {
        const block: BlockRecord = {
            sessionKey,
            mode,
            length,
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

    function updateProgress(sessionKey: string, index: number): void {
        const block = getBlock(sessionKey);
        if (!block) return;
        block.currentIndex = index;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }

    function completeBlock(sessionKey: string): void {
        const block = getBlock(sessionKey);
        if (!block) return;
        block.completed = true;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }

    function saveEnhancementState(sessionKey: string, enhancementState: EnhancementStateRecord): void {
        const block = getBlock(sessionKey);
        if (!block) return;
        block.enhancementState = enhancementState;
        saveBlock(block);
    }

    function saveQuestion(sessionKey: string, questionIndex: number, questionData: QuestionRecord): void {
        const block = getBlock(sessionKey);
        if (!block) return;
        block.questions[questionIndex] = questionData;
        block.lastAccessed = Date.now();
        saveBlock(block);
    }

    /**
     * Encode a question list into the grouped-text URL format.
     * Strips the 'RA-' prefix from each ID, groups by type in canonical order
     * (SAR, L2, L3, BPP, EAE), joins IDs with ',' and type groups with ';'.
     * Empty type groups are omitted.
     */
    function encodeQuestionList(questions: {id: string, type: string}[]): string {
        const groups: Record<string, string[]> = {};
        for (const q of questions) {
            if (!groups[q.type]) groups[q.type] = [];
            const suffix = q.id.startsWith('RA-') ? q.id.substring(3) : q.id;
            groups[q.type].push(suffix);
        }
        const parts: string[] = [];
        for (const type of TYPE_ORDER) {
            if (groups[type] && groups[type].length > 0) {
                parts.push(type + ':' + groups[type].join(','));
            }
        }
        return parts.join(';');
    }

    /**
     * Decode a grouped-text question list string into an ordered array of
     * {id, type} pairs. Restores the 'RA-' prefix on each ID.
     */
    function decodeQuestionList(encoded: string): {id: string, type: string}[] {
        const result: {id: string, type: string}[] = [];
        if (!encoded) return result;
        // URL-decode in case the fragment was percent-encoded
        const decoded = decodeURIComponent(encoded);
        const typeGroups = decoded.split(';');
        for (const group of typeGroups) {
            const colonIdx = group.indexOf(':');
            if (colonIdx < 0) continue;
            const type = group.substring(0, colonIdx);
            if (TYPE_ORDER.indexOf(type) < 0) continue;
            const ids = group.substring(colonIdx + 1).split(',');
            for (const suffix of ids) {
                const trimmed = suffix.trim();
                if (trimmed) {
                    result.push({ id: 'RA-' + trimmed, type });
                }
            }
        }
        return result;
    }

    /**
     * Migrate legacy sessions. Detect old seed-keyed entries (short
     * alphanumeric keys like 'TSE-A8K2MN') and remove them.
     */
    function migrateLegacySessions(): void {
        const sessions = loadAll();
        const legacyPattern = /^[A-Z]{3}-[A-Z0-9]{4,8}$/;
        let changed = false;
        for (const key in sessions) {
            if (Object.prototype.hasOwnProperty.call(sessions, key) && legacyPattern.test(key)) {
                delete sessions[key];
                changed = true;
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
        createBlock,
        updateProgress,
        completeBlock,
        saveEnhancementState,
        saveQuestion,
        encodeQuestionList,
        decodeQuestionList
    };
})();
