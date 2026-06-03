/**
 * validation-state.ts — Validation data persistence.
 *
 * Manages localStorage key "reef-map-guide-validation" containing
 * multi-tab validation data with per-batch feature records.
 */

const ValidationState = (() => {
    const STORAGE_KEY = 'reef-map-guide-validation';

    interface ValFeatureRecord {
        ReefID: string;
        answered: boolean;
        noReef: boolean;
        boundaryPoints: [number, number][];
        RB_Type_L3: string | null;
        FeatConf: string | null;
        TypeConf: string | null;
        Attachment: string | null;
        DepthCat: string | null;
        note: string | null;
        timeSeconds: number;
        activePreset: string | null;
        perStyleVars: Record<string, Record<string, number>> | null;
        mapState: any;
    }

    interface ValTab {
        name: string;
        expertise: 'Expert' | 'Novice' | '';
        locked: boolean;
        closeable: boolean;
        batches: Record<number, ValFeatureRecord[]>;
    }

    interface ValStore {
        version: number;
        activeTab: number;
        tabs: ValTab[];
    }

    const CURRENT_VERSION = 1;

    function load(): ValStore {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw) as ValStore;
                migrate(parsed);
                ensureFirstTab(parsed);
                return parsed;
            }
        } catch {
            // Corrupted data; reset
        }
        const fresh: ValStore = { version: CURRENT_VERSION, activeTab: 0, tabs: [] };
        ensureFirstTab(fresh);
        return fresh;
    }

    /** Migrate localStorage data from older versions. */
    function migrate(store: ValStore): void {
        if (!store.version) {
            // Version 0 (pre-versioning): no structural changes needed.
            store.version = CURRENT_VERSION;
        }
        // Future migrations go here as: if (store.version < 2) { ... store.version = 2; }
    }

    function save(store: ValStore): void {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        } catch {
            // Storage full or unavailable
        }
    }

    function ensureFirstTab(store: ValStore): void {
        if (store.tabs.length === 0) {
            store.tabs.push({
                name: '',
                expertise: '',
                locked: false,
                closeable: false,
                batches: {},
            });
            store.activeTab = 0;
        }
    }

    function getActiveTab(store: ValStore): ValTab {
        if (store.activeTab < 0 || store.activeTab >= store.tabs.length) {
            store.activeTab = 0;
        }
        return store.tabs[store.activeTab];
    }

    function getFeatureRecord(tab: ValTab, batch: number, index: number): ValFeatureRecord | null {
        const batchRecords = tab.batches[batch];
        if (!batchRecords || index < 0 || index >= batchRecords.length) return null;
        return batchRecords[index];
    }

    function setFeatureRecord(tab: ValTab, batch: number, index: number, rec: ValFeatureRecord): void {
        if (!tab.batches[batch]) {
            tab.batches[batch] = [];
        }
        // Ensure array is large enough
        while (tab.batches[batch].length <= index) {
            tab.batches[batch].push({
                ReefID: '',
                answered: false,
                noReef: false,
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
        tab.batches[batch][index] = rec;
    }

    function getBatchProgress(tab: ValTab, batch: number): { answered: number; total: number } {
        const records = tab.batches[batch];
        if (!records) return { answered: 0, total: 0 };
        let answered = 0;
        for (const r of records) {
            if (r.answered) answered++;
        }
        return { answered, total: records.length };
    }

    function isBatchComplete(tab: ValTab, batch: number, expectedTotal: number): boolean {
        const records = tab.batches[batch];
        if (!records || records.length < expectedTotal) return false;
        for (let i = 0; i < expectedTotal; i++) {
            if (!records[i] || !records[i].answered) return false;
        }
        return true;
    }

    /** Export per-preset style vars as flat JSON string properties (only non-default presets). */
    function exportStyleVars(perStyleVars: Record<string, Record<string, number>>, props: any): void {
        for (const key of Object.keys(perStyleVars)) {
            const vars = perStyleVars[key];
            // Check if this preset differs from defaults
            const defaults = (typeof MapViewer !== 'undefined' && MapViewer.PRESETS[key])
                ? MapViewer.PRESETS[key].vars as unknown as Record<string, number>
                : null;
            if (defaults) {
                let modified = false;
                for (const v of Object.keys(vars)) {
                    if (vars[v] !== (defaults as any)[v]) { modified = true; break; }
                }
                if (!modified) continue;
            }
            // Property name: hyphens to underscores, add _style suffix
            const propKey = key.replace(/-/g, '_') + '_style';
            props[propKey] = JSON.stringify(vars);
        }
    }

    /** Import per-preset style vars from flat GeoJSON properties. */
    function importStyleVars(props: any): Record<string, Record<string, number>> | null {
        let result: Record<string, Record<string, number>> | null = null;
        for (const key of Object.keys(props)) {
            if (!key.endsWith('_style')) continue;
            // Skip non-string values (shouldn't happen but be safe)
            if (typeof props[key] !== 'string') continue;
            try {
                const vars = JSON.parse(props[key]);
                if (typeof vars !== 'object' || vars === null) continue;
                // Map property name back to preset key: remove _style suffix, underscores to hyphens
                const presetKey = key.slice(0, -6).replace(/_/g, '-');
                if (!result) result = {};
                result[presetKey] = vars;
            } catch {
                // Ignore unparseable style properties
            }
        }
        return result;
    }

    function exportGeoJSON(tab: ValTab): any {
        const features: any[] = [];

        for (const batchKey of Object.keys(tab.batches)) {
            const batchNumber = parseInt(batchKey, 10);
            const records = tab.batches[batchNumber];
            if (!records) continue;

            for (let i = 0; i < records.length; i++) {
                const rec = records[i];
                if (!rec.ReefID) continue;

                // Compute centroid from answer features (rec.ReefID stores RA_ID)
                let coordinates: [number, number] = [0, 0];
                if (typeof TrainingData !== 'undefined' && TrainingData.isLoaded()) {
                    const answerFC = TrainingData.getAnswerFeaturesForRA(rec.ReefID);
                    const primaryFeature = answerFC.features && answerFC.features[0];
                    if (primaryFeature && primaryFeature.geometry) {
                        const centroid = GeoUtils.polygonCentroid(primaryFeature.geometry);
                        if (centroid) coordinates = centroid;
                    }
                }

                // Look up actual ReefID from answer features (distinct from RA_ID)
                let actualReefID: string | null = null;
                if (typeof TrainingData !== 'undefined' && TrainingData.isLoaded()) {
                    const answerFC = TrainingData.getAnswerFeaturesForRA(rec.ReefID);
                    const primaryFeature = answerFC.features && answerFC.features[0];
                    if (primaryFeature && primaryFeature.properties && primaryFeature.properties.ReefID) {
                        actualReefID = primaryFeature.properties.ReefID;
                    }
                }

                const props: any = {
                    obsType: 'feature-assessment',
                    batchNumber,
                    featureIndex: i,
                    RA_ID: rec.ReefID,
                    ReefID: actualReefID || rec.ReefID,
                    complete: rec.answered,
                    noReef: rec.noReef || false,
                    RB_Type_L3: rec.RB_Type_L3,
                    FeatConf: rec.FeatConf,
                    TypeConf: rec.TypeConf,
                    Attachment: rec.Attachment,
                    DepthCat: rec.DepthCat,
                    note: rec.note,
                    timeSeconds: rec.timeSeconds,
                    activePreset: rec.activePreset || null,
                };

                // Export per-preset style vars (only presets modified from defaults)
                if (rec.perStyleVars) {
                    exportStyleVars(rec.perStyleVars, props);
                }

                features.push({
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates },
                    properties: props,
                });

                // Boundary point records
                for (let p = 0; p < rec.boundaryPoints.length; p++) {
                    features.push({
                        type: 'Feature',
                        geometry: { type: 'Point', coordinates: rec.boundaryPoints[p] },
                        properties: {
                            obsType: 'boundary-point',
                            batchNumber,
                            featureIndex: i,
                            RA_ID: rec.ReefID,
                            ReefID: actualReefID || rec.ReefID,
                            pointIndex: p + 1,
                        },
                    });
                }
            }
        }

        const appVersion = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : 'dev';
        return {
            type: 'FeatureCollection',
            metadata: {
                validator: tab.name,
                expertise: tab.expertise,
                exportDate: new Date().toISOString(),
                appVersion,
            },
            features,
        };
    }

    function importGeoJSON(geojson: any, store: ValStore): { tabIndex: number; replaced: boolean } {
        const metadata = geojson.metadata || {};
        const importName = metadata.validator || 'Imported';
        const importExpertise = metadata.expertise || '';

        // Check if a tab with this name already exists
        let existingIdx = -1;
        for (let i = 0; i < store.tabs.length; i++) {
            if (store.tabs[i].name === importName) {
                existingIdx = i;
                break;
            }
        }

        // Build batches from features
        const batches: Record<number, ValFeatureRecord[]> = {};
        const features = geojson.features || [];

        // First pass: create assessment records
        for (const f of features) {
            const props = f.properties || {};
            if (props.obsType !== 'feature-assessment') continue;
            const bn = props.batchNumber;
            const fi = props.featureIndex;
            if (bn == null || fi == null) continue;

            if (!batches[bn]) batches[bn] = [];
            while (batches[bn].length <= fi) {
                batches[bn].push({
                    ReefID: '',
                    answered: false,
                    noReef: false,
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
            batches[bn][fi] = {
                ReefID: props.RA_ID || props.ReefID || '',
                answered: props.complete || false,
                noReef: props.noReef || false,
                boundaryPoints: [],
                RB_Type_L3: props.RB_Type_L3 || null,
                FeatConf: props.FeatConf || null,
                TypeConf: props.TypeConf || null,
                Attachment: props.Attachment || null,
                DepthCat: props.DepthCat || null,
                note: props.note || null,
                timeSeconds: props.timeSeconds || 0,
                activePreset: props.activePreset || null,
                perStyleVars: importStyleVars(props),
                mapState: null,
            };
        }

        // Second pass: attach boundary points
        // Match by RA_ID when available (robust to batch reallocation),
        // fall back to batchNumber + featureIndex for older exports.
        for (const f of features) {
            const props = f.properties || {};
            if (props.obsType !== 'boundary-point') continue;
            const bn = props.batchNumber;
            const fi = props.featureIndex;
            if (bn == null) continue;

            // Try to match by RA_ID first
            const bpRA = props.RA_ID || props.ReefID || '';
            let target: ValFeatureRecord | null = null;
            if (bpRA && batches[bn]) {
                for (const rec of batches[bn]) {
                    if (rec.ReefID === bpRA) { target = rec; break; }
                }
            }
            // Fall back to positional match
            if (!target && fi != null && batches[bn] && batches[bn][fi]) {
                target = batches[bn][fi];
            }
            if (!target) continue;

            const coords = f.geometry?.coordinates;
            if (coords && coords.length === 2) {
                target.boundaryPoints.push(coords as [number, number]);
            }
        }

        const newTab: ValTab = {
            name: importName,
            expertise: importExpertise as 'Expert' | 'Novice' | '',
            locked: true,
            closeable: true,
            batches,
        };

        let replaced = false;
        let tabIndex: number;

        if (existingIdx >= 0) {
            store.tabs[existingIdx] = newTab;
            tabIndex = existingIdx;
            replaced = true;
        } else {
            store.tabs.push(newTab);
            tabIndex = store.tabs.length - 1;
        }

        return { tabIndex, replaced };
    }

    function removeTab(store: ValStore, index: number): void {
        if (index < 0 || index >= store.tabs.length) return;
        if (!store.tabs[index].closeable) return;
        store.tabs.splice(index, 1);
        if (store.activeTab >= store.tabs.length) {
            store.activeTab = Math.max(0, store.tabs.length - 1);
        }
        ensureFirstTab(store);
    }

    return {
        load,
        save,
        ensureFirstTab,
        getActiveTab,
        getFeatureRecord,
        setFeatureRecord,
        getBatchProgress,
        isBatchComplete,
        exportGeoJSON,
        importGeoJSON,
        removeTab,
    };
})();
