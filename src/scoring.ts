/**
 * scoring.ts — Scoring engine for all five question types.
 *
 * Each scorer takes the user's answer and the reference data and returns
 * a score between 0 and 1.
 */

const Scoring = (() => {

    // ---------------------------------------------------------------
    // Spot All Reefs (SAR)
    // ---------------------------------------------------------------

    interface SARResult {
        score: number;
        truePositives: number;
        falsePositives: number;
        falseNegatives: number;
        details: {
            featureId: string | number;
            hits: number;
            credit: number;
        }[];
    }

    /**
     * Score a Spot All Reefs answer.
     * @param userPoints Array of [lon, lat] placed by the user
     * @param answerFeatures GeoJSON features for this reference area
     */
    function scoreSAR(
        userPoints: [number, number][],
        answerFeatures: any[]
    ): SARResult {
        const featureHits: Map<number, number> = new Map();
        const pointAssigned: boolean[] = new Array(userPoints.length).fill(false);

        // Count how many user points fall inside each feature polygon
        for (let pi = 0; pi < userPoints.length; pi++) {
            for (let fi = 0; fi < answerFeatures.length; fi++) {
                const geom = answerFeatures[fi].geometry;
                if (GeoUtils.pointInGeoJsonGeometry(userPoints[pi], geom)) {
                    featureHits.set(fi, (featureHits.get(fi) || 0) + 1);
                    pointAssigned[pi] = true;
                    break; // each point counted once
                }
            }
        }

        // Score per feature
        const details: SARResult['details'] = [];
        let tpSum = 0;
        let fn = 0;

        for (let fi = 0; fi < answerFeatures.length; fi++) {
            const hits = featureHits.get(fi) || 0;
            const featureId = answerFeatures[fi].properties?.FeatIdx ?? fi;
            let credit: number;
            if (hits === 0) {
                credit = 0;
                fn++;
            } else if (hits === 1) {
                credit = 1;
            } else {
                credit = 0.5; // over-marking penalty
            }
            tpSum += credit;
            details.push({ featureId, hits, credit });
        }

        // False positives: points not inside any polygon
        const fp = pointAssigned.filter(a => !a).length;

        const denominator = tpSum + fn + fp;
        const score = denominator > 0 ? tpSum / denominator : 1; // no features, no points = perfect

        return { score, truePositives: tpSum, falsePositives: fp, falseNegatives: fn, details };
    }

    // ---------------------------------------------------------------
    // Classify L2
    // ---------------------------------------------------------------

    /** L3 to L2 lookup table. */
    const L3_TO_L2: Record<string, string> = {
        'Coral Reef': 'Coral Reef',
        'Coral Reef Bank': 'Coral Reef',
        'Coral Reef Flat': 'Coral Reef',
        'High Intertidal Coral Reef': 'Coral Reef',
        'Oceanic Lagoon Patch Coral Reef': 'Coral Reef',
        'Oceanic Rim Coral Reef': 'Coral Reef',
        'Oceanic Flow Coral Reef': 'Coral Reef',
        'Oceanic Platform Coral Reef': 'Coral Reef',
        'Oceanic Lagoon Coral Reef': 'Coral Reef',
        'Seagrass on Coral Reef': 'Coral Reef',
        'Rocky Reef': 'Rocky Reef',
        'Limestone Reef': 'Rocky Reef',
        'Sandy Limestone Pavement': 'Rocky Reef',
        'Low Relief Rocky Reef': 'Rocky Reef',
        'Paleo Coast Rocky Reef': 'Rocky Reef',
        'Intertidal Sediment': 'Sediment',
        'Sand Bank': 'Sediment',
        'Non-reef Bank': 'Sediment',
        'Seagrass on Sediment': 'Sediment',
        'Oceanic vegetated sediments': 'Sediment',
        'Oceanic Platform': 'Sediment',
        'High Intertidal Sediment Reef': 'Sediment Reef',
        'Stromatolite Reef': 'Microbial Reef',
        'Vegetated Cay': 'Reef Island',
        'Unvegetated Cay': 'Reef Island',
        'Island': 'Terrestrial Island',
        'Mainland': 'Terrestrial Island',
        'Man Made': 'Other',
        'Unknown': 'Other'
    };

    /** Map RB_Type_L3 values to L2 categories. */
    function l3ToL2(l3: string): string {
        if (!l3) return 'Other';
        return L3_TO_L2[l3] || 'Other';
    }

    interface L2Result {
        score: number;
        perFeature: { featureIndex: number; correct: boolean; userAnswer: string; expected: string }[];
    }

    /**
     * Score a Classify L2 answer.
     * @param userAnswers Map of feature index to user's L2 selection
     * @param answerFeatures GeoJSON features for this reference area
     */
    function scoreL2(
        userAnswers: Record<number, string>,
        answerFeatures: any[]
    ): L2Result {
        const perFeature: L2Result['perFeature'] = [];
        let correct = 0;
        let total = 0;

        for (let i = 0; i < answerFeatures.length; i++) {
            const props = answerFeatures[i].properties || {};
            const expectedL3 = props.RB_Type_L3 || '';
            const expectedL2 = l3ToL2(expectedL3);
            const userAnswer = userAnswers[i] || '';
            const isCorrect = userAnswer === expectedL2;
            if (isCorrect) correct++;
            total++;
            perFeature.push({
                featureIndex: i,
                correct: isCorrect,
                userAnswer,
                expected: expectedL2,
            });
        }

        return { score: total > 0 ? correct / total : 0, perFeature };
    }

    // ---------------------------------------------------------------
    // Classify L3 + Confidence
    // ---------------------------------------------------------------

    const CONFIDENCE_LEVELS = ['Very Low', 'Low', 'Medium', 'High'];

    interface L3Result {
        score: number;
        perFeature: {
            featureIndex: number;
            typeScore: number;
            confScore: number;
            userType: string;
            expectedType: string;
            userConf: string;
            expectedConf: string;
        }[];
    }

    /**
     * Score a Classify L3 + Confidence answer.
     */
    function scoreL3(
        userAnswers: Record<number, { type: string; confidence: string }>,
        answerFeatures: any[]
    ): L3Result {
        const perFeature: L3Result['perFeature'] = [];
        let totalTypeScore = 0;
        let totalConfScore = 0;
        let count = 0;

        for (let i = 0; i < answerFeatures.length; i++) {
            const props = answerFeatures[i].properties || {};
            const expectedType = props.RB_Type_L3 || '';
            const expectedConf = props.TypeConf || 'Medium';
            const answer = userAnswers[i] || { type: '', confidence: '' };

            // Type scoring: L3 exact = 1, L2 match = 0.5, else = 0
            let typeScore = 0;
            if (answer.type === expectedType) {
                typeScore = 1;
            } else if (l3ToL2(answer.type) === l3ToL2(expectedType)) {
                typeScore = 0.5;
            }

            // Confidence scoring: exact = 1, off-by-one = 0.5, else = 0
            const userConfIdx = CONFIDENCE_LEVELS.indexOf(answer.confidence);
            const expectedConfIdx = CONFIDENCE_LEVELS.indexOf(expectedConf);
            let confScore = 0;
            if (userConfIdx >= 0 && expectedConfIdx >= 0) {
                const diff = Math.abs(userConfIdx - expectedConfIdx);
                if (diff === 0) confScore = 1;
                else if (diff === 1) confScore = 0.5;
            }

            totalTypeScore += typeScore;
            totalConfScore += confScore;
            count++;

            perFeature.push({
                featureIndex: i,
                typeScore,
                confScore,
                userType: answer.type,
                expectedType,
                userConf: answer.confidence,
                expectedConf,
            });
        }

        // Combined score: average of type and confidence scores
        const avgType = count > 0 ? totalTypeScore / count : 0;
        const avgConf = count > 0 ? totalConfScore / count : 0;
        const score = (avgType + avgConf) / 2;

        return { score, perFeature };
    }

    // ---------------------------------------------------------------
    // Boundary Point Placement (BPP)
    // ---------------------------------------------------------------

    interface BPPResult {
        score: number;
        perPoint: {
            pointIndex: number;
            distance: number;
            edgeAcc: number;
            pointScore: number;
            nearestPoint: [number, number];
        }[];
    }

    /**
     * Score a Boundary Point Placement answer.
     * @param userPoints Array of [lon, lat] for the 4 dragged points
     * @param answerFeature The GeoJSON feature (polygon) being targeted
     * @param edgeAcc_m The EdgeAcc_m value for scaling
     */
    function scoreBPP(
        userPoints: [number, number][],
        answerFeature: any,
        edgeAcc_m: number
    ): BPPResult {
        const geometry = answerFeature.geometry;
        const perPoint: BPPResult['perPoint'] = [];
        let totalScore = 0;

        for (let i = 0; i < userPoints.length; i++) {
            const nearest = GeoUtils.nearestPointOnPolygonBoundary(userPoints[i], geometry);
            const distance = nearest.distance;
            let pointScore = 0;
            if (distance < 0.5 * edgeAcc_m) {
                pointScore = 1;
            } else if (distance <= 2 * edgeAcc_m) {
                pointScore = 0.5;
            }
            totalScore += pointScore;
            perPoint.push({
                pointIndex: i,
                distance,
                edgeAcc: edgeAcc_m,
                pointScore,
                nearestPoint: nearest.point,
            });
        }

        const score = userPoints.length > 0 ? totalScore / userPoints.length : 0;
        return { score, perPoint };
    }

    // ---------------------------------------------------------------
    // Edge Accuracy Estimation (EAE)
    // ---------------------------------------------------------------

    interface EAEResult {
        score: number;
        userEstimate: number;
        referenceValue: number;
        ratio: number;
    }

    /**
     * Score an Edge Accuracy Estimation answer.
     * @param userEstimate User's estimate in metres
     * @param referenceValue Reference EdgeAcc_m value
     */
    function scoreEAE(userEstimate: number, referenceValue: number): EAEResult {
        if (referenceValue <= 0) {
            return { score: 0, userEstimate, referenceValue, ratio: Infinity };
        }
        const ratio = Math.abs(userEstimate - referenceValue) / referenceValue;
        let score = 0;
        if (ratio <= 0.5) score = 1;
        else if (ratio <= 1.0) score = 0.5;

        return { score, userEstimate, referenceValue, ratio };
    }

    return {
        scoreSAR,
        scoreL2,
        scoreL3,
        scoreBPP,
        scoreEAE,
        l3ToL2,
        CONFIDENCE_LEVELS,
    };
})();
