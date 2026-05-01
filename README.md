# Reef Boundary Mapping Training Guide

A web-based training and testing application for reef boundary mapping. Trainees
learn to identify, classify and delineate tropical reef features using satellite
imagery with interactive contrast enhancement.

**Live site:** (configure GitHub Pages to deploy from `docs/` on the `main` branch)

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
4. [Design: Tier 3 Extensions](design/04-design-extensions-tier3.md) —
   aspirational features (practical exam with shapefile editing).
5. [Implementation Plan](design/05-implementation-plan.md) — phased build plan
   with deliverables per phase.
6. [Phase 2 Requirements](design/06-design-phase-2.md) — detailed data
   preprocessing specifications.
7. [Implementation Notes](design/07-implementation-notes.md) — technical
   lessons discovered during development.

## Data Pipeline

The pipeline converts curated geospatial data into JSON files consumed by the
web application. All scripts are run from the repository root.

```
scripts/01a-download-input-data.py     Download reef features and coastline
                                       → data/v1-0/in-3p/

scripts/02-select-training-candidates.py   Generate candidate locations
                                           → working/candidates/

    --- Manual curation in QGIS ---
    Copy completed batches to: data/v1-0/in/reference-areas/

scripts/04-build-site.py               Build website data from curated areas
                                       → docs/data/
```

The gap at script 03 corresponds to the manual curation step in QGIS.

### Running Scripts

```bash
# Set up the conda environment
conda env create -f scripts/environment.yml
conda activate reef-map-guide

# Download input data (requires data_downloader package from conda env)
python scripts/01a-download-input-data.py

# Generate candidate locations (batch 1)
python scripts/02-select-training-candidates.py --batches 1

# After curation in QGIS, build the website data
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
