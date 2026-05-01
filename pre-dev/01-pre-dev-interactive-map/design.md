# Design: OpenLayers WMTS Contrast Enhancement Prototype

This document specifies a prototype web application that demonstrates two
capabilities central to the reef boundary mapping training guide: client-side
contrast enhancement of WMTS satellite imagery tiles and vector polygon overlay
of reef boundary features. The prototype resolves the primary technical risk
identified in the main design document (design-options_v4.md, Section 11,
Open Question 1).

## 1. Purpose

The main training application requires real-time adjustment of satellite imagery
brightness, contrast and channel selection without re-fetching tiles from the
server. This prototype confirms that the approach is feasible in OpenLayers and
establishes the implementation pattern for the production application.

The prototype also confirms that GeoJSON polygon overlays render correctly over
the enhanced WMTS tiles and that coordinate reference system alignment between
the WMTS service (EPSG:4326) and the reef features dataset (EPSG:4283, GDA94)
is handled without visible misalignment.

## 2. Scope

The prototype is a single HTML page with embedded JavaScript. It demonstrates:

1. Loading three WMTS layers from the eAtlas tile service.
2. Applying per-pixel canvas enhancement (black point, white point, gamma,
   single-band selection) to WMTS tiles without re-fetching.
3. Switching between predefined image styles via a radio button list.
4. Adjusting enhancement parameters via sliders with immediate visual feedback.
5. Overlaying reef boundary polygons from a GeoJSON file with a toggle control.
6. Basic map interaction: zoom, pan, reset view.

The prototype does not implement question types, scoring, training content or
local storage. It is a technical proof of concept only.

## 3. Data

### 3.1 WMTS Layers

Three base layers are loaded from the eAtlas WMTS endpoint:

**Endpoint:** `https://maps.eatlas.org.au/maps/gwc/service/wmts`

| Key | WMTS layer name | Description |
|---|---|---|
| s2-alltide | `nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_p15-trueColour_v2` | All-tide true colour composite |
| s2-lowtide | `nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-trueColour` | Low-tide true colour composite |
| s2-infrared | `nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-nearInfraredFalseColour` | Low-tide near-infrared false colour |

Tile matrix set: `EPSG:4326`. Format: `image/jpeg`.

### 3.2 Reef Features GeoJSON

The Australian Tropical Reef Features shapefile (21,832 features, EPSG:4283)
is converted to a GeoJSON subset for use in the prototype. The full dataset
is too large for efficient browser loading. A subset is extracted using the
script `01-pre-dev-interactive-map/01-convert-reef-features-to-geojson.py`.

**Subset strategy.** The script extracts features within a bounding box covering
the Buccaneer Archipelago in the Kimberley region of Western Australia (123.3 to
124.0 E, -16.2 to -15.3 S). This region was chosen because it contains a
diversity of feature types (coral reef, rocky reef, coral reef flat, high
intertidal coral reef, sand bank, sediment reef) and is covered by all three
WMTS layers including the low-tide composites. The bounding box contains 362
features (887 KB GeoJSON), sufficient for testing overlay performance without
excessive file size.

Features are reprojected from EPSG:4283 (GDA94) to EPSG:4326 (WGS84) during
conversion. In practice the coordinate difference is sub-metre and irrelevant
at the mapping scale, but explicit reprojection avoids any CRS mismatch
warnings in OpenLayers.

Only attributes relevant to the prototype overlay are retained: `RB_Type_L3`,
`RB_Type_L2`, `Attachment`, `DepthCat`, `FeatConf`, `TypeConf`, `EdgeAcc_m`,
`Dataset`, `Area_km2`. Geometry is simplified to a tolerance of 0.0001 degrees
(approximately 10 m) to reduce file size while preserving boundary shape at the
prototype's display scale.

**Output:** `01-pre-dev-interactive-map/data/reef-features-subset.geojson`

### 3.3 Initial Map View

The map opens centred on the Kimberley subset region:
- Centre: [123.65, -15.75] (longitude, latitude)
- Zoom level: approximately 10 (showing the full subset bounding box)

A "Reset View" button returns to this extent.

## 4. Image Enhancement

### 4.1 Enhancement Formula

The per-pixel enhancement follows the formula from the main design document:

```
output = 255 * pow(clamp((input - black) / (white - black), 0, 1), 1/gamma)
```

Where `black` and `white` are the black and white point values (0 to 255),
`gamma` is the gamma exponent (0.5 to 3.0) and `clamp` restricts the result
to the range [0, 1].

In single-band mode, the selected channel value (R, G or B) is written to all
three output channels, producing a greyscale image.

### 4.2 Tile Interception Approach

OpenLayers WMTS source is configured with a custom `tileLoadFunction`. When a
tile loads, the image data is drawn to an offscreen canvas and the raw pixel
data is stored in a cache (keyed by tile coordinate). The enhancement formula
is applied and the result is written back to the tile's image element via a
data URL or canvas transfer.

When the user changes enhancement parameters, all cached raw tiles are
reprocessed and the visible tiles are replaced without re-fetching from the
WMTS server.

**Implementation steps:**

1. Create an `ol/source/WMTS` source with a custom `tileLoadFunction`.
2. In the load function, fetch the tile image, draw it to an offscreen canvas,
   read pixel data with `getImageData()`, store the raw `ImageData` in a
   `Map` keyed by tile coordinate string.
3. Apply the enhancement formula to the raw data, write the result to a second
   offscreen canvas, convert to a data URL and assign it to the tile image
   `src`.
4. On parameter change, iterate over all cached raw tiles, reapply the formula
   with new parameters and update the tile images.

**Alternative approach (if performance is insufficient):** Use
`ol/source/XYZ` with a `tileUrlFunction` pointing to the WMTS tile URL pattern,
and the same `tileLoadFunction` interception. This avoids any WMTS-specific
tile loading behaviour that might interfere with the custom function.

**Performance considerations.** Reprocessing all visible tiles on each slider
change involves iterating pixel data for perhaps 20 to 40 tiles. Each tile is
256 x 256 pixels (262,144 pixels, approximately 1 MB of RGBA data). Processing
40 tiles requires iterating approximately 40 MB of pixel data. This should
complete in under 100 ms on a modern machine. If slider dragging causes
lag, the reprocessing can be debounced (apply on slider release rather than
on every input event).

### 4.3 Predefined Image Styles

The prototype includes all eight styles from the main design document:

| Style | Base layer | Channels | Black pt | White pt | Gamma |
|---|---|---|---|---|---|
| S2 All Tide | s2-alltide | RGB | 0 | 255 | 1.0 |
| S2 Low Tide | s2-lowtide | RGB | 0 | 255 | 1.0 |
| S2 Infrared | s2-infrared | RGB | 0 | 255 | 1.0 |
| S2 Low Tide Red | s2-lowtide | R greyscale | 1 | 120 | 1.0 |
| S2 All Tide Red | s2-alltide | R greyscale | 15 | 120 | 1.0 |
| S2 All Tide Green | s2-alltide | G greyscale | 15 | 120 | 1.0 |
| S2 All Tide Local | s2-alltide | RGB per-ch | R:10 G:40 B:50 | R:150 G:150 B:150 | 1.3 |
| S2 Low Tide Local | s2-lowtide | RGB per-ch | R:10 G:40 B:50 | R:170 G:170 B:170 | 1.3 |

Selecting a style updates the active WMTS layer and resets the enhancement
parameters to the style's presets. The user can then adjust parameters from
that starting point.

## 5. User Interface Layout

The prototype uses a simple layout with no build tools or frameworks.

```
+---------------------------------------------+
| [Reset View]                                 |
| +----------+  +---------------------------+  |
| | Layers   |  |                           |  |
| | (radio)  |  |        Map Canvas         |  |
| |          |  |                           |  |
| +----------+  |                           |  |
| | Controls |  |                           |  |
| | (sliders)|  |                           |  |
| |          |  +---------------------------+  |
| +----------+                                 |
| | Overlays |                                 |
| | (toggles)|                                 |
| +----------+                                 |
+---------------------------------------------+
```

### 5.1 Left Panel: Layer Selector

A radio button list of the eight image styles. Clicking a style:
1. Switches the visible WMTS source to the style's base layer.
2. Applies the style's default enhancement parameters.
3. Updates the slider positions in the controls panel.

### 5.2 Left Panel: Enhancement Controls

Below the layer selector, a collapsible section with:

- **Black point slider** (0 to 255, integer). For per-channel styles, three
  sliders labelled R, G, B. For synchronised styles, one slider.
- **White point slider** (0 to 255, integer). Same synchronised/per-channel
  logic.
- **Gamma slider** (0.5 to 3.0, step 0.1).
- **Single band toggle.** Three radio buttons: R, G, B, or "Off" (full RGB).
  When a single band is selected, only that channel's data is used and the
  output is greyscale.
- **Reset to Default button.** Returns sliders to the current style's preset
  values.

Slider changes trigger tile reprocessing. Debounce to 50 ms if needed.

### 5.3 Left Panel: Overlay Toggles

- **Reef boundaries** checkbox. Default off. When on, renders the GeoJSON
  polygons as thin semi-transparent outlines (2 px stroke, no fill, colour
  #FF6600 at 70% opacity).
- **Feature labels** checkbox. Default off. When on, renders the `RB_Type_L2`
  value at each polygon centroid as a small text label.

### 5.4 Map Canvas

Fills the remaining space. Standard OpenLayers zoom and pan controls. A
"Reset View" button in the top corner returns to the initial extent.

## 6. Technology

### 6.1 Dependencies

- **OpenLayers** (v10.x): loaded from CDN (`https://cdn.jsdelivr.net/npm/ol@10/dist/ol.js`
  and corresponding CSS). No npm build step.
- No other external JavaScript dependencies.

### 6.2 File Structure

```
01-pre-dev-interactive-map/
  design.md                                  (this document)
  01-convert-reef-features-to-geojson.py     (data preparation script)
  prototype.html                             (single-file prototype)
  data/
    reef-features-subset.geojson             (generated by script)
```

The prototype is a single HTML file with embedded CSS and JavaScript. This
keeps the proof of concept self-contained and easy to open in a browser.

### 6.3 Serving

The prototype must be served over HTTP (not opened as a local file) because
WMTS tile requests and canvas cross-origin restrictions require it. A simple
local server suffices:

```bash
cd 01-pre-dev-interactive-map
python -m http.server 8080
```

Then open `http://localhost:8080/prototype.html`.

## 7. Success Criteria

The prototype is successful if it demonstrates:

1. WMTS tiles load and display correctly for all three base layers.
2. Enhancement parameters (black point, white point, gamma) visually modify
   the displayed tiles in real time without re-fetching from the server.
3. Single-band mode displays a greyscale image from the selected channel.
4. Switching between predefined styles changes both the base layer and the
   enhancement parameters.
5. Slider adjustment is responsive (less than 200 ms visual update).
6. GeoJSON polygon overlay renders correctly aligned with the satellite
   imagery.
7. Overlay toggle shows and hides polygons without affecting tile rendering.

## 8. Risks and Fallbacks

**CORS on WMTS tiles.** The eAtlas WMTS service must serve tiles with
appropriate CORS headers for canvas pixel access (`getImageData()`). If CORS
is not permitted, the offscreen canvas will be tainted and pixel access will
fail. Fallback: use a local proxy during development, or request CORS headers
from the eAtlas service administrator.

**Tile load function compatibility.** The custom `tileLoadFunction` must work
with the OpenLayers WMTS source without interfering with tile caching or grid
calculations. If the WMTS source presents difficulties, the fallback is to use
an `ol/source/XYZ` source with manually constructed WMTS tile URLs.

**Performance on large tile sets.** If reprocessing tiles on slider drag is
too slow, debounce to apply only on slider release. This is an acceptable
degradation for the prototype.

## 9. Decisions Deferred to Production

- Per-tile offscreen caching strategy (LRU eviction, memory limits).
- Integration with the question navigation and training content system.
- Multiple simultaneous vector overlay layers (annotations, edge accuracy
  lines).
- Mobile and touch interaction support.
- Styling of polygon overlays by feature type (colour-coded by RB_Type_L2).
