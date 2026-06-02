/**
 * bpp-shared.ts — Shared boundary point placement interaction.
 *
 * Provides draggable point markers with leash constraints. Used by both
 * the BPP training question handler and the validation assessment handler.
 */

const BPPInteraction = (() => {
    interface BPPConfig {
        map: any;
        spawnPoints: any[];           // [{geometry:{coordinates}, properties:{LeashRad_m}}]
        savedPoints: [number, number][] | null;
        readonly: boolean;
        /** When true, leash is not enforced; only a small origin marker is shown. */
        disableLeash?: boolean;
        onChanged: () => void;
    }

    interface BPPState {
        pointFeatures: ol.Feature[];
        pointLayer: ol.layer.Vector;
        leashLayer: ol.layer.Vector;
        translate: any | null;
        cleanup(): void;
        getPoints(): [number, number][];
        setEnabled(enabled: boolean): void;
    }

    function create(config: BPPConfig): BPPState {
        const { map, spawnPoints, savedPoints, readonly, disableLeash, onChanged } = config;

        const pointSource = new ol.source.Vector();
        const pointFeatures: ol.Feature[] = [];

        for (let i = 0; i < spawnPoints.length; i++) {
            const sp = spawnPoints[i];
            const coords = savedPoints && savedPoints[i]
                ? savedPoints[i]
                : sp.geometry.coordinates as [number, number];
            const feat = new ol.Feature(new ol.geom.Point(coords));
            feat.set('_bppIdx', i);
            pointFeatures.push(feat);
            pointSource.addFeature(feat);
        }

        const pointLayer = new ol.layer.Vector({
            source: pointSource,
            style: new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 5,
                    fill: new ol.style.Fill({ color: 'rgba(255, 0, 0, 0.8)' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                })
            })
        });
        map.addLayer(pointLayer);

        const leashSource = new ol.source.Vector();
        const leashLayer = new ol.layer.Vector({
            source: leashSource,
            style: new ol.style.Style({
                stroke: new ol.style.Stroke({ color: 'rgba(255, 0, 0, 0.4)', width: 1, lineDash: [4, 4] })
            }),
            visible: false
        });
        map.addLayer(leashLayer);

        let translate: any | null = null;

        if (!readonly) {
            translate = new ol.interaction.Translate({
                layers: [pointLayer]
            });
            translate.on('translating', (evt: any) => {
                const feat = evt.features.getArray()[0];
                if (!feat) return;
                const idx = feat.get('_bppIdx');
                const sp = spawnPoints[idx];
                if (!sp) return;
                const leashRad = sp.properties.LeashRad_m || 500;
                const origin = sp.geometry.coordinates as [number, number];
                const currentCoord = (feat.getGeometry() as ol.geom.Point).getCoordinates() as [number, number];
                const dist = GeoUtils.haversineDistance(origin, currentCoord);

                leashSource.clear();

                if (disableLeash) {
                    // Show a small origin marker (15m radius) as visual reference only
                    const marker = QuestionHelpers.createCirclePolygon(origin, 15, 32);
                    leashSource.addFeature(new ol.Feature(marker));
                } else {
                    const circle = QuestionHelpers.createCirclePolygon(origin, leashRad, 64);
                    leashSource.addFeature(new ol.Feature(circle));
                }
                leashLayer.setVisible(true);

                if (!disableLeash && dist > leashRad) {
                    const bearing = Math.atan2(currentCoord[0] - origin[0], currentCoord[1] - origin[1]);
                    const maxDeg = leashRad / 111320;
                    const clampedLon = origin[0] + Math.sin(bearing) * maxDeg;
                    const clampedLat = origin[1] + Math.cos(bearing) * maxDeg;
                    (feat.getGeometry() as ol.geom.Point).setCoordinates([clampedLon, clampedLat]);
                }
            });
            translate.on('translateend', () => {
                leashLayer.setVisible(false);
                leashSource.clear();
                onChanged();
            });
            map.addInteraction(translate);
        }

        function cleanup(): void {
            map.removeLayer(pointLayer);
            map.removeLayer(leashLayer);
            if (translate) map.removeInteraction(translate);
        }

        function getPoints(): [number, number][] {
            return pointFeatures.map(f =>
                (f.getGeometry() as ol.geom.Point).getCoordinates() as [number, number]
            );
        }

        function setEnabled(enabled: boolean): void {
            if (translate) {
                translate.setActive(enabled);
            }
            // Grey out points when disabled by setting style on each feature
            const style = new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 5,
                    fill: new ol.style.Fill({ color: enabled ? 'rgba(255, 0, 0, 0.8)' : 'rgba(150, 150, 150, 0.4)' }),
                    stroke: new ol.style.Stroke({ color: enabled ? '#fff' : '#aaa', width: 2 })
                })
            });
            for (const feat of pointFeatures) {
                feat.setStyle(style);
            }
        }

        return {
            pointFeatures,
            pointLayer,
            leashLayer,
            translate,
            cleanup,
            getPoints,
            setEnabled,
        };
    }

    return { create };
})();
