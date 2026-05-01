# Implementation Plan: OpenLayers WMTS Contrast Enhancement Prototype

This document resolves all major technical decisions for implementing the
prototype described in design.md. The coding agent should read design.md for
the full specification (purpose, data, success criteria, risks) and this
document for how to implement it.

The prototype is a single HTML file (`prototype.html`) with embedded CSS and
JavaScript. No build tools, no npm, no frameworks. It loads OpenLayers from a
CDN and displays WMTS satellite imagery with client-side contrast enhancement
and a GeoJSON polygon overlay.

## 1. Implementation Steps (Ordered)

Build the prototype incrementally. Each step produces a testable result. Do not
move to the next step until the current step works.

1. Create `prototype.html` with the HTML skeleton, CSS and OpenLayers loaded
   from CDN. Display an empty map in EPSG:4326 centred on the Kimberley region.
2. Add one WMTS source (s2-alltide) with a hardcoded tile grid. Verify tiles
   load and display.
3. Test CORS: add `crossOrigin: 'anonymous'` to the source and verify that a
   `WebGLTile` layer can render the tiles with a pass-through style. If CORS
   fails, switch to the canvas fallback (Section 6).
4. Implement the full enhancement colour expression with style variables. Verify
   that changing variables via `updateStyleVariables()` changes the displayed
   image immediately.
5. Add all three WMTS sources and implement layer switching by swapping the
   source on the single WebGLTile layer.
6. Add the sidebar UI: style radio buttons, enhancement sliders, overlay
   toggles.
7. Wire the style presets: clicking a radio button sets the source and slider
   positions.
8. Wire the sliders: moving a slider calls `updateStyleVariables()` on the
   active layer.
9. Add the GeoJSON vector overlay layer with toggle.
10. Add the feature labels overlay with toggle.
11. Add the Reset View button.
12. Test all eight preset styles and verify visual enhancement.

## 2. OpenLayers from CDN

Use OpenLayers 10.x from jsdelivr. No npm, no ES modules, no build step.

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ol@10/ol.css">
<script src="https://cdn.jsdelivr.net/npm/ol@10/dist/ol.js"></script>
```

All OpenLayers classes are accessed via the `ol` global namespace:

| Import path (ES module) | CDN global |
|---|---|
| `ol/Map` | `ol.Map` |
| `ol/View` | `ol.View` |
| `ol/layer/WebGLTile` | `ol.layer.WebGLTile` |
| `ol/layer/Vector` | `ol.layer.Vector` |
| `ol/source/WMTS` | `ol.source.WMTS` |
| `ol/source/Vector` | `ol.source.Vector` |
| `ol/tilegrid/WMTS` | `ol.tilegrid.WMTS` |
| `ol/format/GeoJSON` | `ol.format.GeoJSON` |
| `ol/style/Style` | `ol.style.Style` |
| `ol/style/Stroke` | `ol.style.Stroke` |
| `ol/style/Text` | `ol.style.Text` |
| `ol/style/Fill` | `ol.style.Fill` |
| `ol/proj` | `ol.proj` |

If `ol.layer.WebGLTile` is undefined in the CDN build, check whether it is
exposed under a different name (e.g., `ol.layer.WebGLTile` might need the full
build). If it is unavailable, switch to the canvas fallback approach in
Section 6.

## 3. Map and View Configuration

Projection: **EPSG:4326**. This matches the WMTS tile matrix set and the
GeoJSON data. No reprojection is needed for either tiles or vectors.

```js
var view = new ol.View({
    projection: 'EPSG:4326',
    center: [123.65, -15.75],
    zoom: 10,
    minZoom: 3,
    maxZoom: 18
});
```

## 4. WMTS Source Configuration

Do NOT fetch or parse the WMTS GetCapabilities document (it is 33 MB).
Configure each source manually with a hardcoded tile grid.

### 4.1 Tile Grid (EPSG:4326)

The eAtlas GeoServer uses the standard OGC EPSG:4326 tile matrix set:

- **Origin:** `[-180, 90]` (top-left corner in lon/lat)
- **Tile size:** 256 x 256 pixels
- **Levels:** 0 through 21
- **Resolution at level 0:** 0.703125 degrees/pixel (= 180 / 256)
- **Resolution at level n:** 0.703125 / 2^n
- **Matrix ID at level n:** `'EPSG:4326:' + n`

Generate the resolutions and matrix IDs arrays programmatically:

```js
var resolutions = [];
var matrixIds = [];
for (var z = 0; z < 22; z++) {
    resolutions.push(0.703125 / Math.pow(2, z));
    matrixIds.push('EPSG:4326:' + z);
}

var tileGrid = new ol.tilegrid.WMTS({
    origin: [-180, 90],
    resolutions: resolutions,
    matrixIds: matrixIds,
    tileSize: 256
});
```

### 4.2 Three WMTS Sources

Create three source objects, one per base layer. All share the same tile grid.
The `crossOrigin` option is required for WebGL to read tile pixel data.

```js
var wmtsSources = {
    's2-alltide': createWmtsSource(
        'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_p15-trueColour_v2'),
    's2-lowtide': createWmtsSource(
        'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-trueColour'),
    's2-infrared': createWmtsSource(
        'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-nearInfraredFalseColour')
};

function createWmtsSource(layerName) {
    return new ol.source.WMTS({
        url: 'https://maps.eatlas.org.au/maps/gwc/service/wmts',
        layer: layerName,
        matrixSet: 'EPSG:4326',
        format: 'image/jpeg',
        projection: 'EPSG:4326',
        tileGrid: tileGrid,
        style: 'raster',
        crossOrigin: 'anonymous'
    });
}
```

**Verified tile URL.** The KVP URL pattern for a tile at level 10, row 601,
col 1727 (Kimberley region) is:
```
https://maps.eatlas.org.au/maps/gwc/service/wmts?SERVICE=WMTS&REQUEST=GetTile
&VERSION=1.0.0&LAYER=nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_p15-trueColour_v2
&STYLE=raster&TILEMATRIXSET=EPSG:4326&TILEMATRIX=EPSG:4326:10
&TILEROW=601&TILECOL=1727&FORMAT=image/jpeg
```

The REST equivalent also works:
```
https://maps.eatlas.org.au/maps/gwc/service/wmts/rest/
nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_p15-trueColour_v2/
raster/EPSG:4326/EPSG:4326:10/601/1727?format=image/jpeg
```

OpenLayers uses KVP encoding by default for `ol/source/WMTS`, which is fine.

## 5. Image Enhancement: WebGLTile Layer (Primary Approach)

Use `ol.layer.WebGLTile` with a style expression that implements the
enhancement formula entirely on the GPU. This is the preferred approach because:
- No manual tile cache needed
- GPU-accelerated (fast even with many tiles)
- Parameter changes are instant via `updateStyleVariables()`
- No need to intercept tile loading or manage offscreen canvases

### 5.1 Style Variables

The style uses six per-channel variables for black and white points, one gamma
variable and a single-band selector. The JavaScript always uses per-channel
variables internally; synchronised mode is implemented by setting all three
channels to the same value.

```js
var defaultVariables = {
    blackR: 0, blackG: 0, blackB: 0,
    whiteR: 255, whiteG: 255, whiteB: 255,
    gamma: 1.0,
    singleBand: 0   // 0 = off (RGB), 1 = R, 2 = G, 3 = B
};
```

### 5.2 Colour Expression

The enhancement formula from the design:
```
output = 255 * pow(clamp((input - black) / (white - black), 0, 1), 1 / gamma)
```

Band values from JPEG tiles are in the range 0 to 255. The colour expression
output must also be 0 to 255.

Build the expression with a helper function to avoid repetition. Each output
channel (R, G, B) uses the same structure:

```js
function buildChannelExpr(bandNum, blackVar, whiteVar) {
    // Select input band: in single-band mode, override with the selected band
    var input = ['case',
        ['==', ['var', 'singleBand'], 1], ['band', 1],
        ['==', ['var', 'singleBand'], 2], ['band', 2],
        ['==', ['var', 'singleBand'], 3], ['band', 3],
        ['band', bandNum]
    ];
    return [
        '*', 255,
        ['pow',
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

var colorExpr = [
    'array',
    buildChannelExpr(1, 'blackR', 'whiteR'),   // R output
    buildChannelExpr(2, 'blackG', 'whiteG'),    // G output
    buildChannelExpr(3, 'blackB', 'whiteB'),    // B output
    255                                          // A output (fully opaque)
];
```

### 5.3 Layer Creation

Create a single WebGLTile layer. The source is swapped when the base layer
changes.

```js
var enhancedLayer = new ol.layer.WebGLTile({
    source: wmtsSources['s2-alltide'],
    style: {
        variables: defaultVariables,
        color: colorExpr
    }
});
```

### 5.4 Updating Parameters

When a slider changes or a preset is selected:

```js
enhancedLayer.updateStyleVariables({
    blackR: newBlackR,
    blackG: newBlackG,
    blackB: newBlackB,
    whiteR: newWhiteR,
    whiteG: newWhiteG,
    whiteB: newWhiteB,
    gamma: newGamma,
    singleBand: newSingleBand
});
```

This triggers an immediate re-render without re-fetching tiles.

### 5.5 Switching Base Layer

When the user selects a different preset that uses a different base layer:

```js
enhancedLayer.setSource(wmtsSources[newBaseLayerKey]);
enhancedLayer.updateStyleVariables(newPresetVariables);
```

There may be a brief blank flash while the new source tiles load. This is
acceptable for the prototype.

### 5.6 Single-Band Greyscale Mode

When single-band mode is active (singleBand = 1, 2 or 3), the expression
routes the selected band to all three output channels. To get correct
black/white point behaviour, the JavaScript sets all six black/white variables
to the same values:

```js
// Example: switch to R greyscale with black=15, white=120
enhancedLayer.updateStyleVariables({
    singleBand: 1,
    blackR: 15, blackG: 15, blackB: 15,
    whiteR: 120, whiteG: 120, whiteB: 120,
    gamma: 1.0
});
```

When switching back to RGB mode, restore the per-channel values from the
current preset.

## 6. Fallback: Canvas-Based Tile Processing

Use this approach only if `ol.layer.WebGLTile` is unavailable or CORS prevents
WebGL from reading tile textures. The design doc describes this approach in
Section 4.2.

### 6.1 Overview

Use `ol.layer.Tile` (standard tile layer) with a custom `tileLoadFunction` on
the WMTS source. Each tile is intercepted on load, drawn to an offscreen
canvas, raw pixels cached, enhanced pixels written back to the tile image as a
data URL.

### 6.2 Cache Structure

```js
// key: 'z/x/y', value: { raw: ImageData, img: HTMLImageElement }
var tilePixelCache = new Map();
```

### 6.3 Custom Tile Load Function

```js
function enhancedTileLoadFunction(imageTile, src) {
    var key = imageTile.getTileCoord().join('/');
    var tileImg = imageTile.getImage();

    var loader = new Image();
    loader.crossOrigin = 'anonymous';
    loader.onload = function () {
        var w = loader.width, h = loader.height;
        var raw = document.createElement('canvas');
        raw.width = w; raw.height = h;
        var rawCtx = raw.getContext('2d');
        rawCtx.drawImage(loader, 0, 0);
        var rawData = rawCtx.getImageData(0, 0, w, h);

        tilePixelCache.set(key, { raw: rawData, img: tileImg });

        var out = applyEnhancement(rawData, currentParams);
        var outCanvas = document.createElement('canvas');
        outCanvas.width = w; outCanvas.height = h;
        var outCtx = outCanvas.getContext('2d');
        outCtx.putImageData(out, 0, 0);
        tileImg.src = outCanvas.toDataURL();
    };
    loader.onerror = function () {
        imageTile.setState(3); // ol.TileState.ERROR
    };
    loader.src = src;
}
```

### 6.4 Reprocessing on Parameter Change

```js
function reprocessAllTiles() {
    tilePixelCache.forEach(function (entry) {
        var w = entry.raw.width, h = entry.raw.height;
        var out = applyEnhancement(entry.raw, currentParams);
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').putImageData(out, 0, 0);
        entry.img.src = c.toDataURL();
    });
    map.render();
}
```

### 6.5 Enhancement Function (CPU)

```js
function applyEnhancement(rawImageData, params) {
    var src = rawImageData.data;
    var out = new ImageData(rawImageData.width, rawImageData.height);
    var dst = out.data;
    var invGamma = 1.0 / params.gamma;

    for (var i = 0; i < src.length; i += 4) {
        var r = src[i], g = src[i + 1], b = src[i + 2];

        if (params.singleBand > 0) {
            var val = params.singleBand === 1 ? r :
                      params.singleBand === 2 ? g : b;
            var enhanced = 255 * Math.pow(
                Math.min(1, Math.max(0,
                    (val - params.blackR) / (params.whiteR - params.blackR)
                )), invGamma);
            dst[i] = dst[i + 1] = dst[i + 2] = enhanced;
        } else {
            dst[i]     = 255 * Math.pow(Math.min(1, Math.max(0,
                (r - params.blackR) / (params.whiteR - params.blackR))), invGamma);
            dst[i + 1] = 255 * Math.pow(Math.min(1, Math.max(0,
                (g - params.blackG) / (params.whiteG - params.blackG))), invGamma);
            dst[i + 2] = 255 * Math.pow(Math.min(1, Math.max(0,
                (b - params.blackB) / (params.whiteB - params.blackB))), invGamma);
        }
        dst[i + 3] = 255;
    }
    return out;
}
```

### 6.6 Debouncing

If slider dragging causes lag with the canvas approach, debounce reprocessing
to 50 ms. Apply on the trailing edge so the final slider position is always
rendered.

### 6.7 Cache Eviction

For the prototype, no cache eviction is needed. The Kimberley subset area at
typical zoom levels loads approximately 20 to 40 tiles. At 256 x 256 x 4
bytes per tile, this is approximately 20 to 40 MB of cached pixel data, which
is acceptable for a prototype.

## 7. CORS

The WMTS source must serve tiles with `Access-Control-Allow-Origin` headers for
both the WebGLTile and canvas approaches to work. Without CORS, the browser
will block pixel access.

### 7.1 Testing CORS

As the first step after creating the basic map, open the browser console and
check for CORS errors. The error will appear as:

> Access to image at 'https://maps.eatlas.org.au/...' from origin
> 'http://localhost:8080' has been blocked by CORS policy.

If tiles display but the console shows no CORS errors, CORS is working.

### 7.2 Proxy Fallback

If CORS is blocked, create a minimal Python proxy script (`proxy.py`) that
runs alongside the HTTP server:

```python
from http.server import HTTPServer, SimpleHTTPRequestHandler
import urllib.request

class ProxyHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/wmts-proxy/'):
            url = 'https://maps.eatlas.org.au/maps/gwc/service/wmts' + \
                  self.path[len('/wmts-proxy'):]
            req = urllib.request.Request(url)
            with urllib.request.urlopen(req) as resp:
                self.send_response(200)
                self.send_header('Content-Type',
                                 resp.headers.get('Content-Type', 'image/jpeg'))
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(resp.read())
        else:
            super().do_GET()

HTTPServer(('', 8080), ProxyHandler).serve_forever()
```

Then change the WMTS source URL to `'/wmts-proxy'` and remove `crossOrigin`.
This is a development-only workaround.

## 8. Style Presets

The eight presets from the design, expressed as variable objects. The `baseLayer`
field identifies which WMTS source to use. The `mode` field determines the
slider UI layout.

```js
var PRESETS = {
    's2-alltide': {
        label: 'S2 All Tide', baseLayer: 's2-alltide', mode: 'sync',
        vars: { blackR:0, blackG:0, blackB:0, whiteR:255, whiteG:255, whiteB:255,
                gamma:1.0, singleBand:0 }
    },
    's2-lowtide': {
        label: 'S2 Low Tide', baseLayer: 's2-lowtide', mode: 'sync',
        vars: { blackR:0, blackG:0, blackB:0, whiteR:255, whiteG:255, whiteB:255,
                gamma:1.0, singleBand:0 }
    },
    's2-infrared': {
        label: 'S2 Infrared', baseLayer: 's2-infrared', mode: 'sync',
        vars: { blackR:0, blackG:0, blackB:0, whiteR:255, whiteG:255, whiteB:255,
                gamma:1.0, singleBand:0 }
    },
    's2-lowtide-red': {
        label: 'S2 Low Tide Red', baseLayer: 's2-lowtide', mode: 'sync',
        vars: { blackR:1, blackG:1, blackB:1, whiteR:120, whiteG:120, whiteB:120,
                gamma:1.0, singleBand:1 }
    },
    's2-alltide-red': {
        label: 'S2 All Tide Red', baseLayer: 's2-alltide', mode: 'sync',
        vars: { blackR:15, blackG:15, blackB:15, whiteR:120, whiteG:120, whiteB:120,
                gamma:1.0, singleBand:1 }
    },
    's2-alltide-green': {
        label: 'S2 All Tide Green', baseLayer: 's2-alltide', mode: 'sync',
        vars: { blackR:15, blackG:15, blackB:15, whiteR:120, whiteG:120, whiteB:120,
                gamma:1.0, singleBand:2 }
    },
    's2-alltide-local': {
        label: 'S2 All Tide Local', baseLayer: 's2-alltide', mode: 'per-channel',
        vars: { blackR:10, blackG:40, blackB:50, whiteR:150, whiteG:150, whiteB:150,
                gamma:1.3, singleBand:0 }
    },
    's2-lowtide-local': {
        label: 'S2 Low Tide Local', baseLayer: 's2-lowtide', mode: 'per-channel',
        vars: { blackR:10, blackG:40, blackB:50, whiteR:170, whiteG:170, whiteB:170,
                gamma:1.3, singleBand:0 }
    }
};
```

## 9. Application State

Maintain a simple state object. No framework, no reactive system. Update the
DOM and the map layer directly when state changes.

```js
var state = {
    activePreset: 's2-alltide',       // key into PRESETS
    currentVars: { ... },             // copy of the active variables
    sliderMode: 'sync',              // 'sync' or 'per-channel'
    reefOverlayVisible: false,
    labelsVisible: false
};
```

### 9.1 State Transitions

**Preset change** (radio button click):
1. Copy the preset's `vars` into `state.currentVars`.
2. Set `state.sliderMode` from the preset's `mode`.
3. If the base layer changed, call `enhancedLayer.setSource(...)`.
4. Call `enhancedLayer.updateStyleVariables(state.currentVars)`.
5. Update all slider positions and the slider panel layout.

**Slider change** (input event on a range input):
1. Read the slider value.
2. Update `state.currentVars` (if sync mode, update all three channels).
3. Call `enhancedLayer.updateStyleVariables(state.currentVars)`.

**Single-band radio change:**
1. Set `state.currentVars.singleBand` to 0, 1, 2 or 3.
2. If switching to single-band mode, set all black/white variables to the
   same value (use the R channel values as the base).
3. If switching back to RGB, restore per-channel values from the active
   preset defaults.
4. Call `enhancedLayer.updateStyleVariables(state.currentVars)`.

**Slider mode toggle** (sync / per-channel):
1. If switching sync → per-channel: populate R, G, B sliders with the current
   sync value.
2. If switching per-channel → sync: set the sync slider to the current R value.
3. Show/hide the appropriate slider elements.
4. No `updateStyleVariables` call needed (values don't change, only UI layout).

## 10. HTML Structure

```html
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>WMTS Enhancement Prototype</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ol@10/ol.css">
    <style>/* See Section 11 */</style>
</head>
<body>
    <div id="app">
        <div id="sidebar">
            <button id="reset-view" type="button">Reset View</button>

            <fieldset id="style-selector">
                <legend>Image Style</legend>
                <!-- One radio per preset, generated by JS -->
            </fieldset>

            <fieldset id="enhancement-controls">
                <legend>Enhancement</legend>

                <div id="controls-sync">
                    <label>Black <input type="range" id="black-sync"
                        min="0" max="255" value="0">
                        <span id="black-sync-val">0</span></label>
                    <label>White <input type="range" id="white-sync"
                        min="0" max="255" value="255">
                        <span id="white-sync-val">255</span></label>
                </div>

                <div id="controls-perchannel" style="display:none">
                    <label>Black R <input type="range" id="black-r"
                        min="0" max="255" value="0">
                        <span id="black-r-val">0</span></label>
                    <label>Black G <input type="range" id="black-g"
                        min="0" max="255" value="0">
                        <span id="black-g-val">0</span></label>
                    <label>Black B <input type="range" id="black-b"
                        min="0" max="255" value="0">
                        <span id="black-b-val">0</span></label>
                    <label>White R <input type="range" id="white-r"
                        min="0" max="255" value="255">
                        <span id="white-r-val">255</span></label>
                    <label>White G <input type="range" id="white-g"
                        min="0" max="255" value="255">
                        <span id="white-g-val">255</span></label>
                    <label>White B <input type="range" id="white-b"
                        min="0" max="255" value="255">
                        <span id="white-b-val">255</span></label>
                </div>

                <label>Gamma <input type="range" id="gamma"
                    min="0.5" max="3.0" step="0.1" value="1.0">
                    <span id="gamma-val">1.0</span></label>

                <fieldset id="single-band">
                    <legend>Single Band</legend>
                    <label><input type="radio" name="singleband"
                        value="0" checked> Off</label>
                    <label><input type="radio" name="singleband"
                        value="1"> R</label>
                    <label><input type="radio" name="singleband"
                        value="2"> G</label>
                    <label><input type="radio" name="singleband"
                        value="3"> B</label>
                </fieldset>

                <button id="reset-defaults" type="button">
                    Reset to Default</button>
            </fieldset>

            <fieldset id="overlay-controls">
                <legend>Overlays</legend>
                <label><input type="checkbox" id="toggle-reefs">
                    Reef boundaries</label>
                <label><input type="checkbox" id="toggle-labels">
                    Feature labels</label>
            </fieldset>
        </div>

        <div id="map"></div>
    </div>

    <script src="https://cdn.jsdelivr.net/npm/ol@10/dist/ol.js"></script>
    <script>/* See Section 12 */</script>
</body>
</html>
```

Generate the style selector radio buttons in JavaScript from the `PRESETS`
object rather than hardcoding them in HTML. This keeps the preset definitions
in one place.

## 11. CSS Layout

Sidebar on the left, map fills the remaining space. Use flexbox, no media
queries needed for this prototype.

```css
* { box-sizing: border-box; margin: 0; padding: 0; }

body, html { height: 100%; font-family: system-ui, sans-serif; font-size: 14px; }

#app {
    display: flex;
    height: 100%;
}

#sidebar {
    width: 260px;
    min-width: 260px;
    padding: 12px;
    overflow-y: auto;
    background: #f5f5f5;
    border-right: 1px solid #ccc;
}

#map {
    flex: 1;
    height: 100%;
}

fieldset {
    border: 1px solid #ccc;
    border-radius: 4px;
    padding: 8px;
    margin-bottom: 12px;
}

legend {
    font-weight: bold;
    padding: 0 4px;
}

label {
    display: block;
    margin: 4px 0;
    cursor: pointer;
}

input[type="range"] {
    width: 120px;
    vertical-align: middle;
}

#reset-view {
    width: 100%;
    padding: 6px;
    margin-bottom: 12px;
    cursor: pointer;
}

#single-band label {
    display: inline-block;
    margin-right: 8px;
}
```

## 12. JavaScript Structure

All code in a single `<script>` block, organised into clearly separated
sections with comment banners. No classes, no modules, just functions and a
state object.

Suggested section order:

```
// === CONFIGURATION ===
// PRESETS object, tile grid parameters, initial view

// === WMTS SOURCES ===
// createWmtsSource(), wmtsSources object

// === ENHANCEMENT EXPRESSION ===
// buildChannelExpr(), colorExpr

// === MAP SETUP ===
// Create layers, map, view

// === STATE ===
// state object, applyPreset(), updateSliders()

// === UI: PRESET RADIO BUTTONS ===
// Generate radio buttons from PRESETS, wire change events

// === UI: ENHANCEMENT SLIDERS ===
// Wire slider input events, sync/per-channel toggle

// === UI: SINGLE BAND ===
// Wire single-band radio change events

// === UI: OVERLAYS ===
// Wire checkbox toggle events

// === UI: RESET VIEW ===
// Wire reset button click

// === GEOJSON OVERLAY ===
// Load and style reef features, create vector layer

// === INITIALISATION ===
// Set initial preset, render map
```

## 13. GeoJSON Overlay

### 13.1 Vector Source

Load the reef features GeoJSON relative to the HTML file:

```js
var reefSource = new ol.source.Vector({
    url: 'data/reef-features-subset.geojson',
    format: new ol.format.GeoJSON()
});
```

No projection transformation is needed because the GeoJSON is in CRS84
(equivalent to EPSG:4326) and the map view is EPSG:4326.

### 13.2 Reef Boundary Style

Thin semi-transparent outlines with no fill, as specified in the design:

```js
var reefStyle = new ol.style.Style({
    stroke: new ol.style.Stroke({
        color: 'rgba(255, 102, 0, 0.7)',   // #FF6600 at 70% opacity
        width: 2
    })
});
```

### 13.3 Feature Label Style

Show `RB_Type_L2` at each polygon centroid. Use a style function to read the
attribute:

```js
function labelStyleFunction(feature) {
    return new ol.style.Style({
        geometry: function(feature) {
            return feature.getGeometry().getInteriorPoint();
        },
        text: new ol.style.Text({
            text: feature.get('RB_Type_L2'),
            font: '11px system-ui',
            fill: new ol.style.Fill({ color: '#FF6600' }),
            stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
            offsetY: -12
        })
    });
}
```

### 13.4 Two Vector Layers

Create two separate layers (boundaries and labels) for independent toggling.
Both use the same source.

```js
var reefLayer = new ol.layer.Vector({
    source: reefSource,
    style: reefStyle,
    visible: false
});

var labelLayer = new ol.layer.Vector({
    source: reefSource,
    style: labelStyleFunction,
    visible: false
});
```

### 13.5 Toggle Wiring

```js
document.getElementById('toggle-reefs').addEventListener('change', function () {
    reefLayer.setVisible(this.checked);
});
document.getElementById('toggle-labels').addEventListener('change', function () {
    labelLayer.setVisible(this.checked);
});
```

## 14. Reset View

```js
var INITIAL_CENTER = [123.65, -15.75];
var INITIAL_ZOOM = 10;

document.getElementById('reset-view').addEventListener('click', function () {
    view.animate({
        center: INITIAL_CENTER,
        zoom: INITIAL_ZOOM,
        duration: 300
    });
});
```

## 15. Serving the Prototype

The prototype must be served over HTTP. From the project root:

```bash
cd 01-pre-dev-interactive-map
python -m http.server 8080
```

Open `http://localhost:8080/prototype.html`.

If CORS fails and the proxy is needed, run `python proxy.py` instead (see
Section 7.2). The proxy serves static files AND proxies WMTS requests.

## 16. File Inventory

After implementation, the folder should contain:

```
01-pre-dev-interactive-map/
    design.md                              (existing, do not modify)
    implementation-plan.md                 (this document, do not modify)
    01-convert-reef-features-to-geojson.py (existing, do not modify)
    prototype.html                         (the deliverable)
    data/
        reef-features-subset.geojson       (existing, do not modify)
```

Only `prototype.html` needs to be created. If the CORS proxy is needed, also
create `proxy.py`.

## 17. Testing Checklist

After implementation, verify each success criterion from the design:

1. **Tiles load.** All three base layers display satellite imagery at zoom 10
   in the Kimberley region. Check the browser network tab for 200 responses.
2. **Enhancement works.** Move the black point slider to 50 and verify the
   image darkens (shadows become black). Move the white point to 150 and verify
   highlights brighten. Adjust gamma and verify midtone shift.
3. **Single band.** Select R single band on the S2 All Tide layer. Verify the
   display is greyscale showing the red channel.
4. **Preset switching.** Click each of the eight style radio buttons. Verify the
   base layer changes (different imagery) and enhancement parameters update
   (sliders move to preset positions).
5. **Responsiveness.** Drag a slider continuously. Verify visual update within
   200 ms (WebGLTile approach should be under 16 ms).
6. **GeoJSON overlay.** Toggle reef boundaries on. Verify orange outlines
   appear over the reef features, aligned with the satellite imagery. No
   visible offset.
7. **Overlay toggle.** Toggle reef boundaries off. Verify outlines disappear.
   Toggle labels on/off independently.
8. **Reset view.** Pan and zoom away from the initial view. Click Reset View.
   Verify the map animates back to the Kimberley region at zoom 10.
