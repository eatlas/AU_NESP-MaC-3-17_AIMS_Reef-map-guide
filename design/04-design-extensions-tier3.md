# Design Extensions: Practical Digitisation Exam (Tier 3)

This document captures the design for a practical digitisation exam that was
originally part of the core training guide specification (design-options_v4.md,
formerly Section 6.7, 7.4, 9.4). The feature has been deferred from the initial
implementation to reduce scope and complexity. It is retained here as a future
extension.

The Tier 3 exam requires client-side shapefile parsing and automated polygon
scoring in JavaScript. These are the most complex remaining technical
components and would benefit from a prototype before implementation. The core
training system (Tiers 1 and 2) does not depend on any Tier 3 functionality.

## 1. Full Digitisation Exam

The trainee digitises reef boundaries in QGIS using WMTS satellite imagery,
producing a shapefile. They then upload the zipped shapefile to the web
application, which parses and scores it in the browser using JavaScript. No
Python or other tools are required on the trainee's machine beyond QGIS and a
web browser.

### 1.1 QGIS Package

The build script generates a downloadable QGIS data pack containing:

A `.qgz` project file with WMTS connections to all three imagery layers, layer
styles with contrast enhancements preconfigured, and attribute forms with
dropdowns and constraints for the classification schema. An empty shapefile
with the correct attribute schema for digitisation is included, along with
bounding box polygons identifying the 25 exam areas.

Imagery is loaded from the WMTS service. No local imagery is shipped.

### 1.2 Scoring

The trainee uploads a zipped shapefile to the web application. JavaScript
parses the shapefile client-side, extracting polygon geometries and a fixed set
of string and numeric attributes from the .shp and .dbf files. The uploaded
features are scored against the reference features using the following metrics.

Detection rate: matched by IoU threshold or centroid containment. Boundary
distance: mean Hausdorff distance between matched polygon pairs.
Classification accuracy: RB_Type_L3 match rate. Attribute accuracy: Attachment,
DepthCat and confidence field match rates.

### 1.3 Exam Structure

25 bounding box locations at mixed difficulty. These are drawn from the curated
reference area pool but kept separate from the web-based question assignments
used in Tiers 1 and 2. The practical exam locations contribute to the total
pool requirement (see design-options_v4.md, Section 7.5).

## 2. Shapefile Parsing

A lightweight JavaScript shapefile parser is required for the exam upload. Only
polygon geometries and a fixed set of string and numeric attributes from the
.shp and .dbf files need to be supported. Shapefile was chosen over GeoPackage
because shapefile parsing is straightforward binary format parsing, while
GeoPackage requires SQLite in the browser.

Multi-part polygon geometries must be handled correctly. Coordinate precision
should be preserved from the source file without rounding. Performance with
large vertex counts (potentially thousands of vertices across 25 exam areas)
should be verified during prototyping.

## 3. Technical Risks

Client-side shapefile parsing and polygon scoring have not been prototyped. The
following risks should be resolved before implementation.

**Shapefile binary parsing.** The .shp and .dbf formats are well documented but
parsing them correctly in JavaScript without a library requires careful handling
of byte order, record headers, null shapes and multi-part geometries.

**Polygon scoring performance.** Computing IoU or Hausdorff distance between
trainee polygons and reference polygons entirely in JavaScript may be slow for
complex geometries. The scoring algorithm and its performance characteristics
should be validated with representative data.

**Coordinate precision.** Trainee polygons digitised in QGIS may use a
different CRS or coordinate precision than the reference features. The scoring
pipeline must handle reprojection and precision differences gracefully.

## 4. Dependency Policy

Consistent with the core application, the shapefile parser and polygon scoring
algorithms should be implemented as custom code rather than relying on external
libraries. This avoids supply chain risk and keeps the application
self-contained.
