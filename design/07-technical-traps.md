# Phase 1 Implementation Notes and Lessons

Compact record of technical quirks, traps and lessons discovered during
development. Reference this when rebuilding or modifying the application.

## WebGL Tile Enhancement

**Alpha channel must be passed through.** The `ol.layer.WebGLTile` color
expression must use `['band', 4]` for the alpha component, not a hardcoded `1`.
PNG tiles from the WMTS service encode no-data areas as transparent (alpha = 0)
but with differing RGB values: All Tide uses (255,255,255,0), Low Tide and
Infrared use (0,0,0,0). Hardcoding alpha to 1 forces these pixels opaque,
producing white or black backgrounds respectively. The fix is to preserve the
source alpha so transparency renders correctly against the map background.

**Band values are normalised 0–1.** WebGL tile bands return values in the range
0 to 1, not 0 to 255. Multiply by 255 before comparing against slider values
that use the 0–255 range. This was documented in the prototype but easy to
overlook.

## Tile Format

**Use PNG, not JPEG.** JPEG compression artefacts become visible and distracting
when black/white point enhancement is applied aggressively. The WMTS service
supports both formats; always request `image/png`.

## Enhancement State

**Per-style independent storage.** Each image style must store its own
enhancement settings independently. The naive approach of a single global set
of vars causes confusing behaviour when switching styles: the user's adjustments
to one style bleed into another. Save vars keyed by preset name and
restore on switch.

## WMTS Tile Requests

**Layer extent required.** The eAtlas WMTS server returns HTTP 400 for tile
requests outside the imagery coverage area. Because these error responses lack
CORS headers, the browser logs CORS errors for every out-of-bounds tile when
`crossOrigin: 'anonymous'` is set (required for WebGL textures). Setting
`extent` on the layer alone does not reliably prevent tile loading. The fix is a
custom `tileLoadFunction` that computes the tile's geographic extent from its
coordinates and skips loading (returns without setting `src`) if the tile does
not intersect the imagery extent (`[105, -32, 165, -7]`). This eliminates all
out-of-bounds requests. Note: browser tile caching can mask whether a code
change is effective; always hard-reload when testing this.

## Phase 2: Data Preprocessing Pipeline

### Coastline dissolve and buffer performance

The simplified coastline (~30 000 features) is extremely slow to buffer after
dissolving (~5 min). The main bottleneck is vertex count, not polygon count.
Simplification alone does not help enough. The effective fix is to explode the
dissolved MultiPolygon to single parts and drop fragments below a minimum area
threshold (~10 000 m²) before buffering. This reduces the part count from
~30 000 to ~3 800 and brings the buffer operation down to ~10 seconds. The
simplification tolerance can then stay small (0.0005 deg, ~55 m) to preserve
coastline accuracy.

### Geographic CRS warnings

Geopandas warns on every `.centroid` and `.area` call with EPSG:4326 data.
These operations are used for approximate spatial tests (centroid-in-region
joins, land-fraction ratios) where degree-based results at tropical latitudes
are adequate. Suppress the warning once at module level rather than wrapping
individual calls.

### Feature counting must use intersection, not centroid-in-box

The original design specified counting features whose centroids fall inside the
bounding box. This under-counts because the bounding box is offset from the
primary feature's bounds centre (not its geometric centroid), so even the
primary feature can be missed. Features overlapping the box edge are also
excluded. Switching to geometry intersection gives counts that match what the
user sees in QGIS.

### No-reef boxes must be checked against the reef dataset

The no-reef sampling mask ensures the centre point is near reefs and coastline,
but the random box size can extend over mapped reefs. The mask alone is not
sufficient. Each candidate box must be checked for reef intersection and
rejected if any features overlap.

### Derived JSON files must be GeoJSON

All output JSON files from `04-build-site.py` use GeoJSON FeatureCollection
format, including `reference-areas.json` (which carries bounding box polygon
geometries). Plain JSON arrays cannot be loaded into QGIS for visual
verification. The web application extracts properties from the GeoJSON features
rather than consuming a flat array.

## Phase 1: OpenLayers Style Expressions

**Use `color` not `array` for colour output.** The WebGL style expression must
use `['color', R, G, B, alpha]` (R, G, B in 0–255, alpha in 0–1). The
`['array', ...]` operator is not intended for colour output and produces
incorrect rendering.

**The power operator is `^`.** Style expressions use `['^', base, exponent]`
for exponentiation. The name `pow` is not recognised and produces a runtime
error. Math operators use symbolic names (`^`, `*`, `/`, `+`, `-`).

**`getInteriorPoint()` only exists on Polygon.** For MultiPolygon features, use
`ol.extent.getCenter(geom.getExtent())` for label placement. Calling
`getInteriorPoint()` on a MultiPolygon throws a TypeError.

**WMTS tile grid configuration.** The eAtlas GetCapabilities document is ~33 MB
and must not be fetched at runtime. Hardcode: origin `[-180, 90]`, tile size
256, resolutions from `0.703125 / 2^z` for levels 0–21, matrix IDs
`EPSG:4326:z`.

## Phase 1: Boundary Point Placement Interaction

**`Polygon.getClosestPoint()` interpolates along edges.** It returns the true
nearest point on the polygon boundary, not just the closest vertex. For
MultiPolygon, iterate each component polygon and return the overall closest.

**`ol.interaction.Translate` canvas warning.** Translate triggers a benign
console warning about `willReadFrequently` from OpenLayers internal
hit-detection. It does not affect functionality and cannot be fixed without
patching OpenLayers. Ignore it.
