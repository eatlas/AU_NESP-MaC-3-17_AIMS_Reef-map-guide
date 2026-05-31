/**
 * geo-utils.ts — Shared geospatial utilities.
 *
 * Point-in-polygon, haversine distance, nearest point on polyline.
 * All coordinates are [longitude, latitude] in EPSG:4326.
 */

const GeoUtils = (() => {
    const DEG_TO_RAD = Math.PI / 180;
    const EARTH_RADIUS_M = 6371000;

    /**
     * Haversine distance between two points in metres.
     * @param a [lon, lat]
     * @param b [lon, lat]
     */
    function haversineDistance(a: [number, number], b: [number, number]): number {
        const lat1 = a[1] * DEG_TO_RAD;
        const lat2 = b[1] * DEG_TO_RAD;
        const dLat = (b[1] - a[1]) * DEG_TO_RAD;
        const dLon = (b[0] - a[0]) * DEG_TO_RAD;
        const sinHalfDLat = Math.sin(dLat / 2);
        const sinHalfDLon = Math.sin(dLon / 2);
        const h = sinHalfDLat * sinHalfDLat +
            Math.cos(lat1) * Math.cos(lat2) * sinHalfDLon * sinHalfDLon;
        return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
    }

    /**
     * Point-in-polygon test using the ray casting algorithm.
     * @param point [lon, lat]
     * @param ring Array of [lon, lat] forming a closed ring
     */
    function pointInPolygon(point: [number, number], ring: [number, number][]): boolean {
        const x = point[0];
        const y = point[1];
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i][0], yi = ring[i][1];
            const xj = ring[j][0], yj = ring[j][1];
            if (((yi > y) !== (yj > y)) &&
                (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
                inside = !inside;
            }
        }
        return inside;
    }

    /**
     * Test if a point is inside a GeoJSON polygon (handles exterior ring only).
     * For MultiPolygon, tests each polygon.
     */
    function pointInGeoJsonGeometry(point: [number, number], geometry: any): boolean {
        if (!geometry) return false;
        if (geometry.type === 'Polygon') {
            return pointInPolygon(point, geometry.coordinates[0]);
        }
        if (geometry.type === 'MultiPolygon') {
            for (const poly of geometry.coordinates) {
                if (pointInPolygon(point, poly[0])) return true;
            }
        }
        return false;
    }

    /**
     * Find the nearest point on a line segment to a given point.
     * All coordinates in [lon, lat]. Returns the projected point and the
     * approximate distance in metres (using haversine from the original point
     * to the projection).
     */
    function nearestPointOnSegment(
        point: [number, number],
        segStart: [number, number],
        segEnd: [number, number]
    ): { point: [number, number]; distance: number } {
        const dx = segEnd[0] - segStart[0];
        const dy = segEnd[1] - segStart[1];
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) {
            return { point: segStart, distance: haversineDistance(point, segStart) };
        }
        let t = ((point[0] - segStart[0]) * dx + (point[1] - segStart[1]) * dy) / lenSq;
        t = Math.max(0, Math.min(1, t));
        const proj: [number, number] = [segStart[0] + t * dx, segStart[1] + t * dy];
        return { point: proj, distance: haversineDistance(point, proj) };
    }

    /**
     * Find the nearest point on a polyline (array of coordinate pairs) to
     * a given point. Returns the closest projected point and its distance.
     */
    function nearestPointOnPolyline(
        point: [number, number],
        coords: [number, number][]
    ): { point: [number, number]; distance: number } {
        let best: { point: [number, number]; distance: number } = {
            point: coords[0],
            distance: haversineDistance(point, coords[0])
        };
        for (let i = 0; i < coords.length - 1; i++) {
            const candidate = nearestPointOnSegment(point, coords[i], coords[i + 1]);
            if (candidate.distance < best.distance) {
                best = candidate;
            }
        }
        return best;
    }

    /**
     * Find the nearest point on a GeoJSON polygon boundary to a given point.
     * For Polygon, tests the exterior ring. For MultiPolygon, tests all rings.
     */
    function nearestPointOnPolygonBoundary(
        point: [number, number],
        geometry: any
    ): { point: [number, number]; distance: number } {
        let best: { point: [number, number]; distance: number } | null = null;
        const rings: [number, number][][] = [];

        if (geometry.type === 'Polygon') {
            rings.push(geometry.coordinates[0]);
        } else if (geometry.type === 'MultiPolygon') {
            for (const poly of geometry.coordinates) {
                rings.push(poly[0]);
            }
        }

        for (const ring of rings) {
            const candidate = nearestPointOnPolyline(point, ring);
            if (!best || candidate.distance < best.distance) {
                best = candidate;
            }
        }

        return best || { point: point, distance: 0 };
    }

    /**
     * Simple seeded PRNG (xorshift32) from a string seed.
     * Returns a function that produces values in [0, 1).
     */
    function seededRandom(seed: string): () => number {
        // Hash the string into a 32-bit integer
        let h = 0;
        for (let i = 0; i < seed.length; i++) {
            h = ((h << 5) - h + seed.charCodeAt(i)) | 0;
        }
        // Ensure non-zero state
        let state = h === 0 ? 1 : h;
        return function () {
            state ^= state << 13;
            state ^= state >>> 17;
            state ^= state << 5;
            return (state >>> 0) / 4294967296;
        };
    }

    /**
     * Options for randomPointsInPolygon.
     */
    interface RandomPointsOptions {
        maxAttempts?: number;  // default 1000
        seed?: string;        // if provided, use seeded PRNG
    }

    /**
     * Generate random points inside a polygon via rejection sampling.
     * @param geometry GeoJSON geometry (Polygon or MultiPolygon)
     * @param count Number of points to generate
     * @param optionsOrMaxAttempts Options object or legacy maxAttempts number
     */
    function randomPointsInPolygon(
        geometry: any,
        count: number,
        optionsOrMaxAttempts?: number | RandomPointsOptions
    ): [number, number][] {
        let maxAttempts = 1000;
        let rng: () => number = Math.random;

        if (typeof optionsOrMaxAttempts === 'number') {
            maxAttempts = optionsOrMaxAttempts;
        } else if (optionsOrMaxAttempts) {
            maxAttempts = optionsOrMaxAttempts.maxAttempts ?? 1000;
            if (optionsOrMaxAttempts.seed) {
                rng = seededRandom(optionsOrMaxAttempts.seed);
            }
        }

        const bbox = geometryBbox(geometry);
        const points: [number, number][] = [];
        let attempts = 0;
        while (points.length < count && attempts < maxAttempts) {
            const lon = bbox[0] + rng() * (bbox[2] - bbox[0]);
            const lat = bbox[1] + rng() * (bbox[3] - bbox[1]);
            const pt: [number, number] = [lon, lat];
            if (pointInGeoJsonGeometry(pt, geometry)) {
                points.push(pt);
            }
            attempts++;
        }
        return points;
    }

    /**
     * Compute bounding box of a GeoJSON geometry.
     * Returns [minLon, minLat, maxLon, maxLat].
     */
    function geometryBbox(geometry: any): [number, number, number, number] {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        function visit(coords: any): void {
            if (typeof coords[0] === 'number') {
                if (coords[0] < minX) minX = coords[0];
                if (coords[0] > maxX) maxX = coords[0];
                if (coords[1] < minY) minY = coords[1];
                if (coords[1] > maxY) maxY = coords[1];
            } else {
                for (const c of coords) visit(c);
            }
        }
        visit(geometry.coordinates);
        return [minX, minY, maxX, maxY];
    }

    /**
     * Compute the centroid of a polygon ring using the signed-area formula.
     * Returns [lon, lat]. If the ring is degenerate, returns the mean of vertices.
     */
    function ringCentroid(ring: [number, number][]): [number, number] {
        const n = ring.length;
        if (n < 3) {
            // Degenerate: return mean
            let sx = 0, sy = 0;
            for (const p of ring) { sx += p[0]; sy += p[1]; }
            return [sx / n, sy / n];
        }
        let area = 0, cx = 0, cy = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = ring[i][0], yi = ring[i][1];
            const xj = ring[j][0], yj = ring[j][1];
            const cross = xi * yj - xj * yi;
            area += cross;
            cx += (xi + xj) * cross;
            cy += (yi + yj) * cross;
        }
        if (Math.abs(area) < 1e-12) {
            // Near-zero area: fall back to mean
            let sx = 0, sy = 0;
            for (const p of ring) { sx += p[0]; sy += p[1]; }
            return [sx / n, sy / n];
        }
        area *= 0.5;
        cx /= (6 * area);
        cy /= (6 * area);
        return [cx, cy];
    }

    /**
     * Compute the centroid of a GeoJSON Polygon or MultiPolygon geometry.
     * For MultiPolygon, returns the area-weighted centroid across all parts.
     * Returns [lon, lat] or null if geometry is invalid.
     */
    function polygonCentroid(geometry: any): [number, number] | null {
        if (!geometry || !geometry.coordinates) return null;
        if (geometry.type === 'Polygon') {
            const ring = geometry.coordinates[0];
            if (!ring || ring.length < 3) return null;
            return ringCentroid(ring);
        }
        if (geometry.type === 'MultiPolygon') {
            let totalArea = 0, wx = 0, wy = 0;
            for (const poly of geometry.coordinates) {
                const ring = poly[0];
                if (!ring || ring.length < 3) continue;
                // Compute signed area for weighting
                let area = 0;
                for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                    area += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
                }
                area = Math.abs(area) * 0.5;
                const c = ringCentroid(ring);
                wx += c[0] * area;
                wy += c[1] * area;
                totalArea += area;
            }
            if (totalArea < 1e-12) return null;
            return [wx / totalArea, wy / totalArea];
        }
        return null;
    }

    return {
        haversineDistance,
        pointInPolygon,
        pointInGeoJsonGeometry,
        nearestPointOnSegment,
        nearestPointOnPolyline,
        nearestPointOnPolygonBoundary,
        randomPointsInPolygon,
        geometryBbox,
        polygonCentroid,
    };
})();
