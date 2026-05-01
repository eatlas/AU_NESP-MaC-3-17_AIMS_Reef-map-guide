# Implementation Plan: Boundary Point Placement and Ruler Prototype

This document specifies the implementation of `prototype-interactions.html`, a
second prototype testing the draggable point placement interaction (design
Section 6.5) and the ruler tool (design Section 6.6). It builds on the same
WMTS map and GeoJSON data as the first prototype but does not replicate the
image enhancement controls.

## 1. Purpose and Success Criteria

Test two interactions that combine multiple OpenLayers features in ways that
may surface unexpected issues.

**Boundary point placement.** Select a reef polygon (via click or random
selection). Four draggable points spawn along the perimeter, offset outward.
The user drags each point to the perceived reef boundary without seeing the
polygon outline. A "Check" button computes nearest point on boundary, draws
snap lines and displays distances. A "Clear" button resets for a new feature.

Success if: (a) `getClosestPoint()` returns interpolated positions along
polygon edges (not just vertices), (b) snap lines and distances render
correctly, (c) drag interaction does not conflict with map pan, (d) leash
constraint prevents clustering points on the easy side.

**Ruler tool.** Click two points on the map to measure geodesic distance. A
rubber-band line follows the mouse after the first click. The distance is
displayed on the line. A third click starts a new measurement.

Success if: `ol.sphere.getDistance()` returns accurate results at the 5 m
scale, and the live rubber-band line updates smoothly.

## 2. File Structure

```
01-pre-dev-interactive-map/
    prototype-interactions.html     (new, the deliverable)
    prototype.html                  (existing, unchanged)
    data/
        reef-features-subset.geojson (existing, unchanged)
```

Single HTML file, same CDN pattern as the first prototype. No build tools.

## 3. Map Setup

Reuse the WMTS tile grid and source configuration from `prototype.html`.
Include only two image styles: S2 All Tide (default) and S2 Low Tide Local
(for enhanced visibility). Use `WebGLTile` with `updateStyleVariables`. No
per-channel sliders, no single-band mode, no gamma slider.

Load the reef features GeoJSON into a vector source. The reef boundary layer
is visible by default for browsing but is hidden automatically when a feature
is selected for point placement (simulating the test experience).

Projection: EPSG:4326. Initial centre and zoom: [123.65, -15.75], zoom 10.

## 4. UI Layout

```
+-------------------------------------------------------+
| [Reset View]  Mode: (*) Boundary Points  ( ) Ruler    |
| +----------+ +--------------------------------------+ |
| | Layers   | |                                      | |
| | (2 radio)| |            Map Canvas                | |
| +----------+ |                                      | |
| | Buttons  | |                                      | |
| | Status   | |                                      | |
| +----------+ +--------------------------------------+ |
+-------------------------------------------------------+
```

**Mode toggle.** Two radio buttons switch between Boundary Points mode and
Ruler mode. Switching modes clears any active interaction state.

**Status panel.** Displays RB_Type_L3 classification, instructions and results.

**Sidebar buttons (Boundary Points mode):** "Random Reef" (picks a random
feature, zooms to it, hides boundaries), "Check Distances" (disabled until
points exist), "Clear" (resets and restores boundary visibility).

## 5. Boundary Point Placement

### 5.1 Feature Selection

Two selection methods:

**Click selection.** `map.forEachFeatureAtPixel()` on the reef layer. Requires
clicking the boundary stroke (acceptable). Ignores clicks on the points layer.

**Random selection.** "Random Reef" button picks a random feature from the
loaded GeoJSON, zooms to it with 80% padding around the extent, and sets up
the points. This simulates the production test flow where the user cannot see
boundaries before placing points.

On selection: hide reef boundaries and the overlay toggle, display the
RB_Type_L3 classification in the status panel, add interior hint points
(Section 5.5), spawn draggable points.

### 5.2 Point Spawning: Perimeter Walk

Walk the exterior ring (for MultiPolygon, use the polygon with the largest
perimeter). Sample 4 positions at equal 25% spacing with a random start offset
(5 to 20% of perimeter). At each sample, offset outward along the boundary
normal by a random distance with +/- 30 degrees angular randomisation.

Offset distance scales with reef size (estimated as sqrt of bounding box area
converted to metres):
- Effective width < 200 m: offset 100 to 200 m (0.001 to 0.002 degrees)
- Effective width >= 200 m: offset 200 to 400 m (0.002 to 0.004 degrees)

Each point feature stores `spawnCoord` and `leashRadius` as properties.

### 5.3 Drag Radius Leash

Each point is constrained to a circular zone around its spawn position. The
leash radius is the larger of 40% of (perimeter / 4) or 1.05x the maximum
spawn offset. This prevents users clustering points on the high-confidence
coastline side.

Implementation: `ol.interaction.Translate` with a `translating` event listener
that clamps coordinates to the radius. On `translatestart`, draw a stroke-only
dashed circle (no fill, to avoid obscuring low-contrast imagery). On
`translateend`, hide the circle.

### 5.4 Check Distances

On "Check Distances" click:

1. Reveal reef boundaries and highlight the selected polygon.
2. For each point, call `geometry.getClosestPoint(coord)` (interpolates along
   edges). For MultiPolygon, check each component and take the closest.
3. Compute geodesic distance with `ol.sphere.getDistance()`, round to 5 m.
4. Draw dashed snap lines with distance labels. Place a red dot at each snap
   point on the boundary.
5. Display per-point distances and mean in the status panel.

### 5.5 Interior Hint Points

Four small black dots placed randomly inside the polygon via rejection sampling
within the bounding box (up to 200 attempts). These indicate which reef is
being mapped without revealing the boundary. Cleared on "Clear".

### 5.6 Clear

Remove all points, snap lines, hint points and highlight. Restore reef boundary
visibility. Reset status panel. Disable "Check" button.

## 6. Ruler Tool

### 6.1 State Machine

Three states: `idle`, `first-placed`, `complete`.

- **idle:** Click places first point. Transition to `first-placed`.
- **first-placed:** `pointermove` draws rubber-band line. Click places second
  point, computes distance, displays result. Transition to `complete`.
- **complete:** Click clears measurement and places new first point. Transition
  to `first-placed`.

### 6.2 Implementation

Dedicated `rulerSource` and layer. Style: gold line and endpoint circles.
Distance label at line midpoint. `ol.sphere.getDistance()` for geodesic
distance, rounded to 5 m. Displayed in status panel and as text on the line.

### 6.3 Map Click Conflict

Guard click handlers with mode check. Switching modes clears previous state.

## 7. Layers Stack (bottom to top)

1. `enhancedLayer` (WebGLTile, WMTS satellite imagery)
2. `reefLayer` (Vector, reef boundary outlines)
3. `highlightLayer` (Vector, selected polygon highlight, cyan 3 px)
4. `hintLayer` (Vector, 4 interior black dots)
5. `resultsLayer` (Vector, snap lines with distance labels)
6. `leashLayer` (Vector, drag radius circle, stroke-only, visible during drag)
7. `pointsLayer` (Vector, numbered draggable points)
8. `rulerLayer` (Vector, ruler line and endpoints)

## 8. Confirmed API Behaviour

| API | Result |
|---|---|
| `Polygon.getClosestPoint(coord)` | Interpolates along edges, not vertex-only |
| `ol.sphere.getDistance(c1, c2)` | Accurate at 50-400 m scale, suitable for 5 m rounding |
| `ol.interaction.Translate` | Moves whole features, no pan conflict |
| `map.forEachFeatureAtPixel()` | Requires clicking boundary stroke for polygons |
| `pointermove` + rubber-band | Smooth, no perceptible lag |
| `geom.intersectsCoordinate()` | Reliable for rejection sampling interior points |

## 9. Known Limitations

**Coastline proximity.** For fringing reefs, points spawned on the landward
perimeter produce poor questions. Production preprocessing should exclude spawn
positions within a coastline buffer.

**Translate canvas warning.** `ol.interaction.Translate` triggers a benign
`willReadFrequently` console warning from OL hit-detection internals. No
functional impact.

**Click target.** `forEachFeatureAtPixel` requires clicking the polygon stroke,
not the interior. Acceptable for the prototype; production uses pre-assigned
features so this is not a user-facing issue.
