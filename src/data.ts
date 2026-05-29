/**
 * data.ts — Training data loader.
 *
 * Fetches and caches the JSON data files produced by 04-build-site.py.
 * Provides lookup functions for reference areas, answer features and
 * supporting layers.
 */

interface ReferenceArea {
    RA_ID: string;
    Difficulty: string;
    Commentary: string;
    NumFeatures: number;
    RegionID: number | null;
    RegionName: string;
    IsNoReef: boolean;
    HasEdgeAcc: boolean;
    Pool: string;
    ReefID: string;
    bbox: [number, number, number, number];
}

interface BatchQuestion {
    RA_ID: string;
    questionType: string;
    ReefID: string;
}

interface Batch {
    batchNumber: number;
    difficulty: string;
    questions: BatchQuestion[];
}

interface TrainingDataSet {
    referenceAreas: ReferenceArea[];
    answerFeatures: any;
    annotationPoints: any;
    boundaryPlacementPoints: any;
}

const TrainingData = (() => {
    // Configurable data path — relative to the docs/ root where index.html lives.
    const DATA_PATH = 'data';

    let _data: TrainingDataSet | null = null;
    let _loading: Promise<TrainingDataSet> | null = null;
    const _batches: Record<string, Batch[]> = {};
    const _batchLoading: Record<string, Promise<Batch[]> | undefined> = {};
    let _videos: any | null = null;
    let _videosLoading: Promise<any> | null = null;

    async function fetchJson(url: string): Promise<any> {
        const resp = await fetch(url);
        if (!resp.ok) {
            throw new Error(`Failed to load ${url}: ${resp.status}`);
        }
        return resp.json();
    }

    /** Load all data files (cached after first call). */
    function load(): Promise<TrainingDataSet> {
        if (_data) return Promise.resolve(_data);
        if (_loading) return _loading;

        _loading = (async () => {
            const [ra, af, ap, bpp] = await Promise.all([
                fetchJson(`${DATA_PATH}/reference-areas.json`),
                fetchJson(`${DATA_PATH}/answer-features.json`),
                fetchJson(`${DATA_PATH}/annotation-points.json`),
                fetchJson(`${DATA_PATH}/boundary-placement-points.json`),
            ]);
            _data = {
                referenceAreas: (ra as any).features.map((f: any) => ({
                    ...f.properties,
                    bbox: f.properties.bbox ?? [
                        f.geometry.coordinates[0][0][0],
                        f.geometry.coordinates[0][0][1],
                        f.geometry.coordinates[0][2][0],
                        f.geometry.coordinates[0][2][1],
                    ],
                })) as ReferenceArea[],
                answerFeatures: af,
                annotationPoints: ap,
                boundaryPlacementPoints: bpp,
            };
            return _data;
        })();

        return _loading;
    }

    /** Check whether data has been loaded. */
    function isLoaded(): boolean {
        return _data !== null;
    }

    /** Get all reference areas (must call load() first). */
    function getReferenceAreas(): ReferenceArea[] {
        return _data ? _data.referenceAreas : [];
    }

    /** Look up a single reference area by RA_ID. */
    function getReferenceArea(raId: string): ReferenceArea | undefined {
        return _data?.referenceAreas.find(ra => ra.RA_ID === raId);
    }

    /** Get answer features for a given RA_ID as a GeoJSON FeatureCollection. */
    function getAnswerFeaturesForRA(raId: string): any {
        if (!_data) return { type: 'FeatureCollection', features: [] };
        const features = _data.answerFeatures.features.filter(
            (f: any) => f.properties && f.properties.RA_ID === raId);
        return { type: 'FeatureCollection', features };
    }

    /** Get annotation points for a given RA_ID. */
    function getAnnotationsForRA(raId: string): any {
        if (!_data) return { type: 'FeatureCollection', features: [] };
        const features = _data.annotationPoints.features.filter(
            (f: any) => f.properties && f.properties.RA_ID === raId);
        return { type: 'FeatureCollection', features };
    }

    /** Load and cache batch JSON files for a given mode. */
    function loadBatches(mode: 'tutorial' | 'test' | 'validate'): Promise<Batch[]> {
        const key = mode === 'validate' ? 'validation' : mode;
        if (_batches[key]) return Promise.resolve(_batches[key]);
        if (_batchLoading[key]) return _batchLoading[key]!;

        _batchLoading[key] = fetchJson(`${DATA_PATH}/${key}-batches.json`)
            .then((data: Batch[]) => {
                _batches[key] = data;
                return data;
            });
        return _batchLoading[key]!;
    }

    /** Get boundary placement points for a given RA_ID and optional feature index. */
    function getBoundaryPlacementPointsForRA(raId: string, featIdx?: number): any[] {
        if (!_data) return [];
        const features = _data.boundaryPlacementPoints?.features || [];
        return features.filter((f: any) =>
            f.properties && f.properties.RA_ID === raId &&
            (featIdx === undefined || f.properties.FeatIdx === featIdx)
        );
    }

    /** Load and cache geo-media videos. */
    function loadVideos(): Promise<any> {
        if (_videos) return Promise.resolve(_videos);
        if (_videosLoading) return _videosLoading;

        _videosLoading = fetchJson(`${DATA_PATH}/geo-media-videos.json`)
            .then((data: any) => {
                _videos = data;
                return data;
            })
            .catch(() => {
                // Videos are optional; return empty collection on failure
                _videos = { type: 'FeatureCollection', features: [] };
                return _videos;
            });
        return _videosLoading;
    }

    /** Get all loaded video features. */
    function getVideos(): any[] {
        if (!_videos) return [];
        return _videos.features || [];
    }

    /**
     * Select a video deterministically based on a seed string.
     * Hashes the string to derive an index into the video list.
     */
    function selectVideo(seed: string): any | null {
        const videos = getVideos();
        if (videos.length === 0) return null;
        let hash = 0;
        for (let i = 0; i < seed.length; i++) {
            hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
        }
        const idx = Math.abs(hash) % videos.length;
        return videos[idx];
    }

    return {
        DATA_PATH,
        load,
        isLoaded,
        getReferenceAreas,
        getReferenceArea,
        getAnswerFeaturesForRA,
        getAnnotationsForRA,
        getBoundaryPlacementPointsForRA,
        loadBatches,
        loadVideos,
        getVideos,
        selectVideo,
    };
})();
