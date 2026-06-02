/**
 * validation-metrics.ts — Summary metrics computation for validation batches.
 *
 * Computes boundary error (p50), L2 classification match, confidence
 * score, attachment match, and depth category score from completed
 * validation feature records.
 */

const ValidationMetrics = (() => {

    /** Ordinal scale for confidence levels. */
    const CONFIDENCE_ORDINAL: Record<string, number> = {
        'Very Low': 0,
        'Low': 1,
        'Medium': 2,
        'High': 3,
    };

    /** Ordinal scale for depth categories. */
    const DEPTH_ORDINAL: Record<string, number> = {
        'Deep': 0,
        'Shallow': 1,
        'Very Shallow': 2,
        'Intertidal': 3,
        'Surface': 4,
        'Land': 5,
    };

    interface BatchMetrics {
        boundaryP50: number | null;
        l2Match: number | null;
        confidenceMeanDiff: number | null;
        attachmentMatch: number | null;
        depthCatMeanDiff: number | null;
        falseReefCount: number;
    }

    /**
     * Compute summary metrics for a completed validation batch.
     * @param tab The active ValidationState tab
     * @param batchNum The batch number to compute metrics for
     * @param _unused Optional third argument (accepted for caller compatibility)
     */
    function computeBatchMetrics(tab: any, batchNum: number, _unused?: any): BatchMetrics {
        const records = tab.batches[batchNum];
        if (!records || records.length === 0) {
            return { boundaryP50: null, l2Match: null, confidenceMeanDiff: null, attachmentMatch: null, depthCatMeanDiff: null, falseReefCount: 0 };
        }

        const boundaryDistances: number[] = [];
        let l2Matches = 0;
        let l2Total = 0;
        const confDiffs: number[] = [];
        let attachMatches = 0;
        let attachTotal = 0;
        const depthDiffs: number[] = [];
        let falseReefCount = 0;

        for (const rec of records) {
            if (!rec.ReefID || !rec.answered) continue;

            // Count false reefs and exclude from other metrics
            if (rec.noReef) {
                falseReefCount++;
                continue;
            }

            // Get the mapped feature geometry and properties
            const answerFC = TrainingData.getAnswerFeaturesForRA(rec.ReefID);
            const features = answerFC.features || [];
            if (features.length === 0) continue;

            const mappedFeature = features[0]; // primary feature
            const mappedProps = mappedFeature.properties || {};

            // Boundary p50: distance from each placed point to nearest polygon edge
            if (rec.boundaryPoints && rec.boundaryPoints.length > 0 && mappedFeature.geometry) {
                for (const pt of rec.boundaryPoints) {
                    const result = GeoUtils.nearestPointOnPolygonBoundary(pt, mappedFeature.geometry);
                    boundaryDistances.push(result.distance);
                }
            }

            // L2 classification match
            const valL3 = rec.RB_Type_L3;
            const mappedL3 = mappedProps.RB_Type_L3;
            if (valL3 && mappedL3) {
                const valL2 = Scoring.l3ToL2(valL3);
                const mappedL2 = Scoring.l3ToL2(mappedL3);
                if (valL2 === mappedL2) l2Matches++;
                l2Total++;
            }

            // Confidence: absolute ordinal difference for FeatConf and TypeConf
            const valFeatConf = rec.FeatConf;
            const mappedFeatConf = mappedProps.FeatConf;
            if (valFeatConf && mappedFeatConf &&
                CONFIDENCE_ORDINAL[valFeatConf] !== undefined &&
                CONFIDENCE_ORDINAL[mappedFeatConf] !== undefined) {
                confDiffs.push(Math.abs(CONFIDENCE_ORDINAL[valFeatConf] - CONFIDENCE_ORDINAL[mappedFeatConf]));
            }
            const valTypeConf = rec.TypeConf;
            const mappedTypeConf = mappedProps.TypeConf;
            if (valTypeConf && mappedTypeConf &&
                CONFIDENCE_ORDINAL[valTypeConf] !== undefined &&
                CONFIDENCE_ORDINAL[mappedTypeConf] !== undefined) {
                confDiffs.push(Math.abs(CONFIDENCE_ORDINAL[valTypeConf] - CONFIDENCE_ORDINAL[mappedTypeConf]));
            }

            // Attachment match
            const valAttach = rec.Attachment;
            const mappedAttach = mappedProps.Attachment;
            if (valAttach && mappedAttach) {
                if (valAttach === mappedAttach) attachMatches++;
                attachTotal++;
            }

            // DepthCat: absolute ordinal difference
            const valDepth = rec.DepthCat;
            const mappedDepth = mappedProps.DepthCat;
            if (valDepth && mappedDepth &&
                DEPTH_ORDINAL[valDepth] !== undefined &&
                DEPTH_ORDINAL[mappedDepth] !== undefined) {
                depthDiffs.push(Math.abs(DEPTH_ORDINAL[valDepth] - DEPTH_ORDINAL[mappedDepth]));
            }
        }

        // Compute final metrics
        const boundaryP50 = boundaryDistances.length > 0 ? median(boundaryDistances) : null;
        const l2Match = l2Total > 0 ? l2Matches / l2Total : null;
        const confidenceMeanDiff = confDiffs.length > 0 ? mean(confDiffs) : null;
        const attachmentMatch = attachTotal > 0 ? attachMatches / attachTotal : null;
        const depthCatMeanDiff = depthDiffs.length > 0 ? mean(depthDiffs) : null;

        return { boundaryP50, l2Match, confidenceMeanDiff, attachmentMatch, depthCatMeanDiff, falseReefCount };
    }

    function median(arr: number[]): number {
        const sorted = arr.slice().sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function mean(arr: number[]): number {
        return arr.reduce((s, v) => s + v, 0) / arr.length;
    }

    return { computeBatchMetrics };
})();
