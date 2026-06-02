# Reef Boundary Mapping Training Guide

A web-based training and testing application for reef boundary mapping. Trainees
learn to identify, classify and delineate tropical reef features using satellite
imagery with interactive contrast enhancement.

**Live site:** (configure GitHub Pages to deploy from `docs/` on the `main` branch)

## Overview

The Reef Boundary Mapping Training Guide is a web-based application that
provides structured training and self-assessed testing for GIS operators who
digitise tropical reef boundaries from satellite imagery. The application was
developed as part of the NESP MaC 3.17 project, which produced over 10,000
manually digitised reef boundaries across northern and western Australia. This 
training guide helps to document the reef mapping approach and classification
scheme to help with consistancy of its application to new areas. 

The target audience is experienced GIS operators with prior reef mapping
knowledge. The programme is not intended to train someone from scratch, but
rather to refresh and standardise digitisation practice across contributors.
The same material also serves as worked-example documentation of how the
mapping was performed, providing a detailed record of the digitisation
standards applied to the Australian Tropical Reef Features dataset.

The application operates as a static single-page website with no server
back-end, database or user authentication. It loads Sentinel-2 satellite
imagery composites from the eAtlas WMTS tile service and applies real-time
per-pixel contrast enhancement (black point, white point, gamma and channel
selection) directly in the browser using WebGL. This allows trainees to
manipulate imagery in the same way they would in QGIS during production
mapping. Eight predefined image styles cover true colour, low-tide, infrared
false colour and single-band enhancement modes.

The training content is organised around five question types. Spot All Reefs
tests the trainee's ability to detect reef features in satellite imagery,
including locations with no reefs present. Classify L2 Type asks the trainee
to distinguish coral reefs, rocky reefs and sand banks. Classify L3 Type
requires identification of detailed feature types and assignment of
classification confidence ratings. Boundary Point Placement tests spatial
accuracy by having the trainee drag points to where they judge the reef
boundary to be, scored against the digitised polygon with scaling for boundary
uncertainty. Edge Accuracy Estimation tests the trainee's ability to estimate
boundary uncertainty in metres using a ruler measurement tool.

The application supports three modes. In Tutorial mode, trainees work through
examples at their own pace using a Show Answer button that reveals correct
answers, reference overlays and curator commentary. In Test mode, trainees
answer questions and receive scores calculated entirely in the browser.
Results include per-question and per-type score breakdowns that can be copied
as a markdown summary for record-keeping. In Validation mode, expert operators
independently re-assess reef boundary positions and classification attributes
for a stratified random sample of mapped features, producing a repeat-
digitisation uncertainty estimate for the reef features dataset.

All training content is generated from curated geospatial data. A one-time
allocation script assigns every reef feature to a fixed pool (test, tutorial
or validation) using a deterministic hash of the feature's permanent
identifier. Batch composition is stored in a single GeoPackage that serves as
both the authoritative allocation and the QAQC review layer. A build script
reads this allocation GeoPackage, extracts features from the current reef
dataset, and outputs the complete static website as JSON data files. This
pipeline ensures that quality improvements to the underlying reef mapping are
picked up automatically on each rebuild without changing batch composition.
See `14-design-pool-allocation.md` for the full allocation algorithm.

## Repository Structure

```
docs/               Deployable website (GitHub Pages serves from here)
design/             Design and planning documents (numbered by creation order)
scripts/            Python data processing pipeline
src/                TypeScript source code
pre-dev/            Pre-development prototypes (technical risk reduction)
data/               Input geospatial data (not committed; see Data Pipeline)
working/            Intermediate processing outputs (not committed)
deprecated/         Archived reference material
```

## Design Documents

Read in this order to understand the project:

1. [Background and project context](design/01-background-project.md)
2. [Design: Reef Map Guide](design/02-design-reef-map-guide.md) — primary
   specification covering goals, data pipeline, question types, scoring and
   technology choices.
3. [Design: UI and Interactions](design/03-design-ui.md) — user interface
   layout, navigation flow, state management.
4. [Design: Data Pipeline](design/06-design-data-pipeline.md) — detailed data
   preprocessing specifications.
5. [Technical Traps](design/07-technical-traps.md) — Record of 
   technical quirks, traps and lessons discovered during development.
6. [Implementation Overview](design/11-implementation.md) — Code architecture
   and module structure.
7. [Design: Validation](design/12-design-validation.md) — Validation data
   collection feature specification.
8. [Design: Pool Allocation](design/14-design-pool-allocation.md) — Hash-based
   pool allocation and deterministic batch structure.


## Data Pipeline

The pipeline converts curated geospatial data into JSON files consumed by the
web application. All scripts are run from the repository root.

```
scripts/01a-download-input-data.py     Download reef features and coastline
                                       → data/v1-0/in-3p/

scripts/02-oneoff-compute-spatial-weights.py   One-time: compute per-region
                                               spatial weights
                                               → data/v1-0/in/spatial-weights.json

scripts/03-oneoff-allocate-reefids-to-batches.py   One-time: hash-partition
                                                   features into pools and batches
                                                   → data/v1-0/in/batch-allocations.gpkg

    --- QAQC in QGIS (edit Enabled, Commentary, point positions) ---

scripts/04-build-site.py               Build website data from allocation GeoPackage
                                       → docs/data/
```

Scripts 02 and 03 are run once to produce fixed reference data. The allocation
GeoPackage is then curated in QGIS (enable/disable features, add commentary,
adjust boundary placement points). Script 04 reads the curated GeoPackage and
the current reef dataset to produce the deployable site. See
`14-design-pool-allocation.md` for the full algorithm.

### Running Scripts

```bash
# Set up the conda environment
conda env create -f scripts/environment.yml
conda activate rmg

# Download input data (requires data_downloader package from conda env)
python scripts/01a-download-input-data.py

# One-time: compute spatial weights and allocate to batches
python scripts/02-oneoff-compute-spatial-weights.py
python scripts/03-oneoff-allocate-reefids-to-batches.py

# After QAQC in QGIS, build the website data
python scripts/04-build-site.py
```

Scripts use relative paths from the repo root (`data/`, `working/`, `docs/data/`).
Shared path configuration is in `scripts/config.py`.

## Building the Web Application

TypeScript source in `src/` compiles to `docs/js/`.

```bash
npm install          # Install TypeScript (dev dependency only)
npx tsc              # Compile src/*.ts → docs/js/*.js
npx tsc --watch      # Recompile on change during development
```

To preview locally, serve the `docs/` directory:

```bash
python -m http.server 8080 --directory docs
```

## Deployment

The site is deployed via GitHub Pages from the `docs/` folder on the `main`
branch. No GitHub Actions or separate deployment branch is required.

Setup: Repository Settings → Pages → Source: Deploy from branch → `main` → `/docs`

## Pre-development Prototypes

Technical risks were resolved through prototypes before the main build:

- `pre-dev/01-pre-dev-interactive-map/` — WMTS image enhancement, boundary
  point placement and ruler interactions. Lessons are documented in
  design/02-design-reef-map-guide.md Sections 12 and 13.
- `pre-dev/01-pre-dev-ui/` — ASCII wireframe UI iterations, condensed into
  design/03-design-ui.md.

## Technology

- **Map library:** OpenLayers 10 (loaded from CDN)
- **Language:** TypeScript, compiled with no bundler
- **Data processing:** Python with geopandas, shapely
- **Deployment:** Static files served by GitHub Pages

## AI-Assisted Development Disclosure

This application was developed using VSCode with GitHub Copilot with AI assistance 
using Claude Opus 4.6 (High) throughout. The purpose of this disclosure is to 
provide transparency about the development process and indicate the level of human 
quality control applied.

### Workflow

1. **Design phase.** The primary design document (02-design-reef-map-guide.md)
   was developed through multiple rounds: an initial problem description
   followed by question-and-answer iterations. All generated design and
   implementation documents were reviewed and iterated on by the developer.

2. **Pre-development prototypes.** Prototypes were built to resolve technical
   risks before the main implementation. Errors and assumptions identified
   during prototyping were fed back into the design documents.

3. **Phased implementation.** Development proceeded in phases to surface errors
   in application requirements and code early. Each phase produced a testable
   deliverable that was reviewed against the design.

4. **Bug propagation.** Bugs discovered during code development were traced to
   their root cause. Where the underlying issue was in the design or
   implementation plan, those documents were updated to remain in sync with
   the code.

5. **Concise documentation.** All design and requirements documents were
   prompted to be concise, facilitating complete human review of each
   generated artefact.

### Quality Control

The developer reviewed all AI-generated output (design documents, code,
configuration). More attention was placed on the design documents than code
files. The structure of the code was reviewed, but not to the level of understanding
each line of code. Quality was achieved through extensive testing of the generated
products from the scripts. These were reviewed in QGIS to verify they aligned with
the design expectations. The AI did not commit directly; all changes were reviewed
before acceptance. The iterative workflow (design → prototype → implement →
fix → back-propagate) ensured that errors were caught at multiple stages
rather than accumulating silently.
