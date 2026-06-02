"use strict";
/**
 * bpp-shared.ts — Shared boundary point placement interaction.
 *
 * Provides draggable point markers with leash constraints. Used by both
 * the BPP training question handler and the validation assessment handler.
 */
const BPPInteraction = (() => {
    function create(config) {
        const { map, spawnPoints, savedPoints, readonly, disableLeash, onChanged } = config;
        const pointSource = new ol.source.Vector();
        const pointFeatures = [];
        for (let i = 0; i < spawnPoints.length; i++) {
            const sp = spawnPoints[i];
            const coords = savedPoints && savedPoints[i]
                ? savedPoints[i]
                : sp.geometry.coordinates;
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
        let translate = null;
        if (!readonly) {
            translate = new ol.interaction.Translate({
                layers: [pointLayer]
            });
            translate.on('translating', (evt) => {
                const feat = evt.features.getArray()[0];
                if (!feat)
                    return;
                const idx = feat.get('_bppIdx');
                const sp = spawnPoints[idx];
                if (!sp)
                    return;
                const leashRad = sp.properties.LeashRad_m || 500;
                const origin = sp.geometry.coordinates;
                const currentCoord = feat.getGeometry().getCoordinates();
                const dist = GeoUtils.haversineDistance(origin, currentCoord);
                leashSource.clear();
                if (disableLeash) {
                    // Show a small origin marker (15m radius) as visual reference only
                    const marker = QuestionHelpers.createCirclePolygon(origin, 15, 32);
                    leashSource.addFeature(new ol.Feature(marker));
                }
                else {
                    const circle = QuestionHelpers.createCirclePolygon(origin, leashRad, 64);
                    leashSource.addFeature(new ol.Feature(circle));
                }
                leashLayer.setVisible(true);
                if (!disableLeash && dist > leashRad) {
                    const bearing = Math.atan2(currentCoord[0] - origin[0], currentCoord[1] - origin[1]);
                    const maxDeg = leashRad / 111320;
                    const clampedLon = origin[0] + Math.sin(bearing) * maxDeg;
                    const clampedLat = origin[1] + Math.cos(bearing) * maxDeg;
                    feat.getGeometry().setCoordinates([clampedLon, clampedLat]);
                }
            });
            translate.on('translateend', () => {
                leashLayer.setVisible(false);
                leashSource.clear();
                onChanged();
            });
            map.addInteraction(translate);
        }
        function cleanup() {
            map.removeLayer(pointLayer);
            map.removeLayer(leashLayer);
            if (translate)
                map.removeInteraction(translate);
        }
        function getPoints() {
            return pointFeatures.map(f => f.getGeometry().getCoordinates());
        }
        function setEnabled(enabled) {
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
//# sourceMappingURL=bpp-shared.js.map