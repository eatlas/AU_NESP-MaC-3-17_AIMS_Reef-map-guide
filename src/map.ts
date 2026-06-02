/**
 * map.ts — Reusable map viewer component.
 *
 * Provides WMTS imagery with WebGL-based per-pixel enhancement,
 * source switching, vector overlays and view management.
 */

interface StyleVars {
    blackR: number;
    blackG: number;
    blackB: number;
    whiteR: number;
    whiteG: number;
    whiteB: number;
    gamma: number;
    singleBand: number;
}

interface PresetDef {
    label: string;
    baseLayer: string;
    mode: 'sync' | 'per-channel';
    vars: StyleVars;
}

interface MapState {
    center: [number, number];
    zoom: number;
    activePreset: string;
    vars: StyleVars;
    perStyleVars: Record<string, StyleVars>;
}

class MapViewer {
    private _activePreset: string;
    private _currentVars: StyleVars;
    private _perStyleVars: Record<string, StyleVars>;
    private _enhancedLayer: ol.layer.WebGLTile;
    private _reefSource: ol.source.Vector;
    private _annotationSource: ol.source.Vector;
    private _bboxSource: ol.source.Vector;
    private _reefLayer: ol.layer.Vector;
    private _labelLayer: ol.layer.Vector;
    private _annotationLayer: ol.layer.Vector;
    private _bboxLayer: ol.layer.Vector;
    private _view: ol.View;
    private _map: ol.Map;
    private _currentBbox: number[] | null;

    // === STATIC MEMBERS ===

    private static resolutions: number[] = (() => {
        const r: number[] = [];
        for (let z = 0; z < 22; z++) {
            r.push(0.703125 / Math.pow(2, z));
        }
        return r;
    })();

    private static matrixIds: string[] = (() => {
        const m: string[] = [];
        for (let z = 0; z < 22; z++) {
            m.push('EPSG:4326:' + z);
        }
        return m;
    })();

    private static tileGrid = new ol.tilegrid.WMTS({
        origin: [-180, 90],
        resolutions: MapViewer.resolutions,
        matrixIds: MapViewer.matrixIds,
        tileSize: 256
    });

    private static IMAGERY_EXTENT: [number, number, number, number] = [105, -32, 165, -7];

    /** Per-layer extents loaded from layer-extents.json. Falls back to IMAGERY_EXTENT. */
    private static _layerExtents: Record<string, [number, number, number, number]> = {};

    private static createWmtsSource(layerName: string, appKey: string): ol.source.WMTS {
        const resolutions = MapViewer.resolutions;
        return new ol.source.WMTS({
            url: 'https://maps.eatlas.org.au/maps/gwc/service/wmts',
            layer: layerName,
            matrixSet: 'EPSG:4326',
            format: 'image/png',
            projection: 'EPSG:4326',
            tileGrid: MapViewer.tileGrid,
            style: 'raster',
            crossOrigin: 'anonymous',
            tileLoadFunction: (imageTile: ol.ImageTile, src: string) => {
                const imgExtent = MapViewer._layerExtents[appKey] || MapViewer.IMAGERY_EXTENT;
                const tileCoord = imageTile.getTileCoord();
                const z = tileCoord[0];
                const x = tileCoord[1];
                const y = tileCoord[2];
                const tileRes = resolutions[z];
                const tileSize = 256;
                const tileExtentMinX = -180 + x * tileSize * tileRes;
                const tileExtentMaxX = tileExtentMinX + tileSize * tileRes;
                const tileExtentMaxY = 90 - y * tileSize * tileRes;
                const tileExtentMinY = tileExtentMaxY - tileSize * tileRes;
                if (tileExtentMaxX < imgExtent[0] ||
                    tileExtentMinX > imgExtent[2] ||
                    tileExtentMaxY < imgExtent[1] ||
                    tileExtentMinY > imgExtent[3]) {
                    return;
                }
                imageTile.getImage().src = src;
            }
        });
    }

    private static wmtsSources: Record<string, ol.source.WMTS> = {
        's2-alltide': MapViewer.createWmtsSource(
            'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_p15-trueColour_v2', 's2-alltide'),
        's2-lowtide': MapViewer.createWmtsSource(
            'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-trueColour', 's2-lowtide'),
        's2-infrared': MapViewer.createWmtsSource(
            'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-nearInfraredFalseColour', 's2-infrared'),
        'cs-s2-r1-deepfalse': MapViewer.createWmtsSource(
            'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R1_DeepFalse', 'cs-s2-r1-deepfalse'),
        'cs-s2-r2-deepfalse': MapViewer.createWmtsSource(
            'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R2_DeepFalse', 'cs-s2-r2-deepfalse'),
        'cs-s2-r1-truecolour': MapViewer.createWmtsSource(
            'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R1_TrueColour', 'cs-s2-r1-truecolour'),
        'cs-s2-r1-infrared': MapViewer.createWmtsSource(
            'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R1_Shallow', 'cs-s2-r1-infrared')
    };

    // === IMAGE STYLE PRESETS ===

    static PRESETS: Record<string, PresetDef> = {
        's2-alltide': {
            label: 'S2 All Tide', baseLayer: 's2-alltide', mode: 'sync',
            vars: { blackR: 0, blackG: 0, blackB: 0, whiteR: 255, whiteG: 255, whiteB: 255, gamma: 1.0, singleBand: 0 }
        },
        's2-lowtide': {
            label: 'S2 Low Tide', baseLayer: 's2-lowtide', mode: 'sync',
            vars: { blackR: 0, blackG: 0, blackB: 0, whiteR: 255, whiteG: 255, whiteB: 255, gamma: 1.0, singleBand: 0 }
        },
        's2-infrared': {
            label: 'S2 Infrared', baseLayer: 's2-infrared', mode: 'sync',
            vars: { blackR: 0, blackG: 0, blackB: 0, whiteR: 255, whiteG: 255, whiteB: 255, gamma: 1.0, singleBand: 0 }
        },
        's2-lowtide-red': {
            label: 'S2 Low Tide Red', baseLayer: 's2-lowtide', mode: 'sync',
            vars: { blackR: 1, blackG: 1, blackB: 1, whiteR: 120, whiteG: 120, whiteB: 120, gamma: 1.0, singleBand: 1 }
        },
        's2-alltide-red': {
            label: 'S2 All Tide Red', baseLayer: 's2-alltide', mode: 'sync',
            vars: { blackR: 15, blackG: 15, blackB: 15, whiteR: 120, whiteG: 120, whiteB: 120, gamma: 1.0, singleBand: 1 }
        },
        's2-alltide-green': {
            label: 'S2 All Tide Green', baseLayer: 's2-alltide', mode: 'sync',
            vars: { blackR: 15, blackG: 15, blackB: 15, whiteR: 120, whiteG: 120, whiteB: 120, gamma: 1.0, singleBand: 2 }
        },
        's2-alltide-local': {
            label: 'S2 All Tide Local', baseLayer: 's2-alltide', mode: 'per-channel',
            vars: { blackR: 10, blackG: 40, blackB: 50, whiteR: 150, whiteG: 150, whiteB: 150, gamma: 1.3, singleBand: 0 }
        },
        's2-lowtide-local': {
            label: 'S2 Low Tide Local', baseLayer: 's2-lowtide', mode: 'per-channel',
            vars: { blackR: 10, blackG: 40, blackB: 50, whiteR: 170, whiteG: 170, whiteB: 170, gamma: 1.3, singleBand: 0 }
        },
        'cs-s2-r1-deepfalse': {
            label: 'Coral Sea DeepFalse R1', baseLayer: 'cs-s2-r1-deepfalse', mode: 'sync',
            vars: { blackR: 0, blackG: 0, blackB: 0, whiteR: 255, whiteG: 255, whiteB: 255, gamma: 1.0, singleBand: 0 }
        },
        'cs-s2-r2-deepfalse': {
            label: 'Coral Sea DeepFalse R2', baseLayer: 'cs-s2-r2-deepfalse', mode: 'sync',
            vars: { blackR: 0, blackG: 0, blackB: 0, whiteR: 255, whiteG: 255, whiteB: 255, gamma: 1.0, singleBand: 0 }
        },
        'cs-s2-r1-truecolour': {
            label: 'Coral Sea TrueColour R1', baseLayer: 'cs-s2-r1-truecolour', mode: 'sync',
            vars: { blackR: 0, blackG: 0, blackB: 0, whiteR: 255, whiteG: 255, whiteB: 255, gamma: 1.0, singleBand: 0 }
        },
        'cs-s2-r1-infrared': {
            label: 'Coral Sea Infrared R1', baseLayer: 'cs-s2-r1-infrared', mode: 'sync',
            vars: { blackR: 0, blackG: 0, blackB: 0, whiteR: 255, whiteG: 255, whiteB: 255, gamma: 1.0, singleBand: 0 }
        }

    };

    /** Load per-layer extents from the data file. Call once at app startup. */
    static loadLayerExtents(): void {
        fetch('data/layer-extents.json')
            .then(resp => { if (resp.ok) return resp.json(); throw new Error('not found'); })
            .then((data: Record<string, [number, number, number, number]>) => {
                MapViewer._layerExtents = data;
            })
            .catch(() => {
                // File missing or unparseable; fall back to IMAGERY_EXTENT
            });
    }

    /** Get the extent for a given base layer key, falling back to IMAGERY_EXTENT. */
    private static getLayerExtent(baseLayer: string): [number, number, number, number] {
        return MapViewer._layerExtents[baseLayer] || MapViewer.IMAGERY_EXTENT;
    }

    // === WEBGL STYLE EXPRESSION ===

    /** Enhance a single band with its black/white point and gamma. */
    private static enhanceBand(bandNum: number, blackVar: string, whiteVar: string): any[] {
        const input = ['*', 255, ['band', bandNum]];
        return [
            '*', 255,
            ['^',
                ['clamp',
                    ['/',
                        ['-', input, ['var', blackVar]],
                        ['-', ['var', whiteVar], ['var', blackVar]]
                    ],
                    0, 1
                ],
                ['/', 1, ['var', 'gamma']]
            ]
        ];
    }

    /**
     * Build the output expression for one colour channel.
     * When singleBand == 0: output the enhanced value for that channel's own band.
     * When singleBand == 1/2/3: output the enhanced value for the selected band
     * (using that band's own black/white points) on all three channels (greyscale).
     */
    private static buildChannelExpr(bandNum: number, blackVar: string, whiteVar: string): any[] {
        return ['case',
            ['==', ['var', 'singleBand'], 1], MapViewer.enhanceBand(1, 'blackR', 'whiteR'),
            ['==', ['var', 'singleBand'], 2], MapViewer.enhanceBand(2, 'blackG', 'whiteG'),
            ['==', ['var', 'singleBand'], 3], MapViewer.enhanceBand(3, 'blackB', 'whiteB'),
            MapViewer.enhanceBand(bandNum, blackVar, whiteVar)
        ];
    }

    private static colorExpr = [
        'color',
        MapViewer.buildChannelExpr(1, 'blackR', 'whiteR'),
        MapViewer.buildChannelExpr(2, 'blackG', 'whiteG'),
        MapViewer.buildChannelExpr(3, 'blackB', 'whiteB'),
        ['band', 4]
    ];

    // === OVERLAY STYLES ===

    private static reefOutlineStyle = new ol.style.Style({
        stroke: new ol.style.Stroke({ color: 'rgba(255, 102, 0, 0.7)', width: 2 })
    });

    private static labelStyleFn(feature: ol.Feature): ol.style.Style {
        return new ol.style.Style({
            geometry: (feat: ol.Feature) => {
                const geom = feat.getGeometry();
                if (geom && geom.getType() === 'Polygon') {
                    return (geom as ol.geom.Polygon).getInteriorPoint();
                }
                return new ol.geom.Point(
                    ol.extent.getCenter(geom!.getExtent()) as [number, number]
                );
            },
            text: new ol.style.Text({
                text: String(feature.get('_label') || feature.getId() || ''),
                font: 'bold 12px system-ui',
                fill: new ol.style.Fill({ color: '#FF6600' }),
                stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
                offsetY: -12
            })
        });
    }

    private static annotationStyleFn(feature: ol.Feature): ol.style.Style {
        const s = new ol.style.Style({
            image: new ol.style.Circle({
                radius: 6,
                fill: new ol.style.Fill({ color: '#e63946' }),
                stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
            }),
            text: new ol.style.Text({
                font: 'bold 11px system-ui',
                fill: new ol.style.Fill({ color: '#e63946' }),
                stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
                offsetY: -16
            })
        });
        s.getText().setText(String(feature.get('NoteID') || ''));
        return s;
    }

    private static bboxStyle = new ol.style.Style({
        stroke: new ol.style.Stroke({ color: 'rgba(0, 102, 204, 0.8)', width: 2, lineDash: [6, 4] })
    });

    // === CONSTRUCTOR ===

    constructor(targetElement: HTMLElement) {
        this._activePreset = 's2-alltide';
        this._currentVars = { ...MapViewer.PRESETS['s2-alltide'].vars };

        this._perStyleVars = {};
        for (const key in MapViewer.PRESETS) {
            if (Object.prototype.hasOwnProperty.call(MapViewer.PRESETS, key)) {
                this._perStyleVars[key] = { ...MapViewer.PRESETS[key].vars };
            }
        }

        this._enhancedLayer = new ol.layer.WebGLTile({
            source: MapViewer.wmtsSources['s2-alltide'],
            extent: MapViewer.getLayerExtent('s2-alltide'),
            style: {
                variables: { ...this._currentVars } as unknown as Record<string, number>,
                color: MapViewer.colorExpr
            }
        });

        this._reefSource = new ol.source.Vector();
        this._annotationSource = new ol.source.Vector();
        this._bboxSource = new ol.source.Vector();

        this._reefLayer = new ol.layer.Vector({
            source: this._reefSource,
            style: MapViewer.reefOutlineStyle,
            visible: false
        });
        this._labelLayer = new ol.layer.Vector({
            source: this._reefSource,
            style: MapViewer.labelStyleFn,
            visible: false
        });
        this._annotationLayer = new ol.layer.Vector({
            source: this._annotationSource,
            style: MapViewer.annotationStyleFn,
            visible: false
        });
        this._bboxLayer = new ol.layer.Vector({
            source: this._bboxSource,
            style: MapViewer.bboxStyle
        });

        this._view = new ol.View({
            projection: 'EPSG:4326',
            center: [130, -15],
            zoom: 5,
            minZoom: 3,
            maxZoom: 18
        });

        this._map = new ol.Map({
            target: targetElement,
            layers: [
                this._enhancedLayer,
                this._bboxLayer,
                this._reefLayer,
                this._labelLayer,
                this._annotationLayer
            ],
            view: this._view
        });

        this._currentBbox = null;
    }

    // === PUBLIC API ===

    getPresets(): Record<string, PresetDef> {
        return MapViewer.PRESETS;
    }

    getActivePreset(): string {
        return this._activePreset;
    }

    getCurrentVars(): StyleVars {
        return { ...this._currentVars };
    }

    applyPreset(presetKey: string, resetVars?: boolean): void {
        const preset = MapViewer.PRESETS[presetKey];
        if (!preset) return;

        // Save current vars to the style we're leaving
        this._perStyleVars[this._activePreset] = { ...this._currentVars };

        this._activePreset = presetKey;
        if (resetVars) {
            this._perStyleVars[presetKey] = { ...preset.vars };
        }

        // Restore the target style's stored vars
        this._currentVars = { ...this._perStyleVars[presetKey] };
        this._enhancedLayer.setSource(MapViewer.wmtsSources[preset.baseLayer]);
        this._enhancedLayer.setExtent(MapViewer.getLayerExtent(preset.baseLayer));
        this._enhancedLayer.updateStyleVariables(this._currentVars as unknown as Record<string, number>);
    }

    updateStyleVariables(vars: Partial<StyleVars>): void {
        Object.assign(this._currentVars, vars);
        this._perStyleVars[this._activePreset] = { ...this._currentVars };
        this._enhancedLayer.updateStyleVariables(this._currentVars as unknown as Record<string, number>);
    }

    setOverlayVisible(layerName: string, visible: boolean): void {
        switch (layerName) {
            case 'reefs': this._reefLayer.setVisible(visible); break;
            case 'labels': this._labelLayer.setVisible(visible); break;
            case 'annotations': this._annotationLayer.setVisible(visible); break;
        }
    }

    isOverlayVisible(layerName: string): boolean {
        switch (layerName) {
            case 'reefs': return this._reefLayer.getVisible();
            case 'labels': return this._labelLayer.getVisible();
            case 'annotations': return this._annotationLayer.getVisible();
            default: return false;
        }
    }

    setReefFeatures(geojson: object | null): void {
        this._reefSource.clear();
        if (geojson) {
            const features = new ol.format.GeoJSON().readFeatures(geojson);
            // Assign sequential labels matching the feature card numbering (1-based)
            for (let i = 0; i < features.length; i++) {
                features[i].set('_label', String(i + 1));
            }
            this._reefSource.addFeatures(features);
        }
    }

    setAnnotationPoints(geojson: object | null): void {
        this._annotationSource.clear();
        if (geojson) {
            const features = new ol.format.GeoJSON().readFeatures(geojson);
            this._annotationSource.addFeatures(features);
        }
    }

    setBbox(bbox: number[] | null): void {
        this._bboxSource.clear();
        this._currentBbox = bbox;
        if (bbox) {
            const polygon = ol.geom.Polygon.fromExtent(bbox);
            this._bboxSource.addFeature(new ol.Feature(polygon));
        }
    }

    fitBounds(bbox: number[], options?: { padding?: number[]; duration?: number }): void {
        this._view.fit(bbox, { padding: [20, 20, 20, 20], duration: 300, ...options });
    }

    resetView(): void {
        if (this._currentBbox) {
            this.fitBounds(this._currentBbox);
        }
    }

    getMapState(): MapState {
        return {
            center: this._view.getCenter(),
            zoom: this._view.getZoom(),
            activePreset: this._activePreset,
            vars: { ...this._currentVars },
            perStyleVars: JSON.parse(JSON.stringify(this._perStyleVars))
        };
    }

    setMapState(state: Partial<MapState>): void {
        if (state.center) this._view.setCenter(state.center);
        if (state.zoom) this._view.setZoom(state.zoom);
        // Apply preset first so it doesn't overwrite restored perStyleVars
        if (state.activePreset) this.applyPreset(state.activePreset);
        if (state.perStyleVars) {
            // Merge into existing defaults rather than replacing, so presets
            // not present in the imported state retain their default values.
            for (const key of Object.keys(state.perStyleVars)) {
                if (Object.prototype.hasOwnProperty.call(this._perStyleVars, key)) {
                    this._perStyleVars[key] = { ...state.perStyleVars[key] };
                }
            }
            // Re-apply the active preset's vars from the restored perStyleVars
            if (this._perStyleVars[this._activePreset]) {
                this._currentVars = { ...this._perStyleVars[this._activePreset] };
                this._enhancedLayer.updateStyleVariables(this._currentVars as unknown as Record<string, number>);
            }
        }
        if (state.vars) this.updateStyleVariables(state.vars);
    }

    updateSize(): void {
        this._map.updateSize();
    }

    /** Hide all vector overlays (everything except the raster imagery layer).
     *  Returns a snapshot of prior visibility states for restoration. */
    hideAllOverlays(): Record<number, boolean> {
        const layers = this._map.getLayers().getArray();
        const saved: Record<number, boolean> = {};
        for (let i = 1; i < layers.length; i++) {
            saved[i] = layers[i].getVisible();
            layers[i].setVisible(false);
        }
        return saved;
    }

    /** Restore overlay visibility from a snapshot produced by hideAllOverlays(). */
    restoreOverlays(saved: Record<number, boolean>): void {
        const layers = this._map.getLayers().getArray();
        for (const key of Object.keys(saved)) {
            const i = Number(key);
            if (i < layers.length) {
                layers[i].setVisible(saved[i]);
            }
        }
    }

    getMap(): ol.Map {
        return this._map;
    }
}
