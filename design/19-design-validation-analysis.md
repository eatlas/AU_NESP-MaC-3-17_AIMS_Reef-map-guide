# Design: Validation Analysis

This document specifies the offline analysis of validation data collected
through the reef map guide web application. The analysis compares validator
assessments against the Australian Tropical Reef Features dataset to quantify
boundary positional error and classification accuracy.

## 1. Configuration

### 1.1 Validation Dataset Version

A new config attribute `AUS_FEATURES_VALIDATION_VERSION` specifies the version
of the reef features dataset used for validation comparison. This is independent
of `AUS_FEATURES_VERSION` (used for training question allocation). Initially
both are `'v0-9'` but they diverge as new dataset versions are released.

### 1.2 Download

`01a-download-input-data.py` downloads the validation version of the reef
features dataset using the same URL pattern and extraction logic as the existing
download. The output folder is
`in-3p/Aus-Trop-Reef-Features_{AUS_FEATURES_VALIDATION_VERSION}`.

### 1.3 Reference Dataset Path

The reference shapefile is located at:
```
data/{VERSION}/in-3p/Aus-Trop-Reef-Features_{AUS_FEATURES_VALIDATION_VERSION}/full-classes/AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_{AUS_FEATURES_VALIDATION_VERSION}.shp
```

Required attributes from the reference dataset: `ReefID`, `RB_Type_L2`,
`RB_Type_L3`, `FeatConf`, `TypeConf`, `Attachment`, `DepthCat`.

### 1.4 Stratification Regions

The file `data/{VERSION}/in/Strat-regions/Aus-Features-stratification-regions.shp`
provides regional groupings via the `ValRegion` attribute. Values: North West
Australia, Torres Strait, Coral Sea, Inshore GBR, Outer GBR.

Features are assigned to regions by centroid intersection.

## 2. Input Data

### 2.1 Validation GeoJSON Files

Location: `data/{VERSION}/in/validation/`

Filename pattern: `validation-{Name}-{yyyy}-{mm}-{dd}.geojson`

Each file is a GeoJSON FeatureCollection with top-level metadata:
- `validator`: display name
- `expertise`: "Expert" or "Novice"
- `exportDate`: ISO timestamp
- `appVersion`: application version string

### 2.2 Record Types

Each file contains interleaved records of two types distinguished by `obsType`:

**feature-assessment**: Point geometry at feature centroid. Properties include
`batchNumber`, `featureIndex`, `RA_ID`, `ReefID`, `complete`, `noReef`,
`RB_Type_L3`, `FeatConf`, `TypeConf`, `Attachment`, `DepthCat`, `note`,
`timeSeconds`.

**boundary-point**: Point geometry at the validator's placed position. Properties
include `batchNumber`, `featureIndex`, `ReefID` (note: currently contains RA_ID
due to export bug), `pointIndex` (1-4).

### 2.3 Data Joining

Boundary points are joined to their parent feature-assessment via
`(batchNumber, featureIndex)`. The assessment's `ReefID` is used for the
spatial join to the reference dataset. This avoids reliance on the boundary-point
`ReefID` field which currently contains the RA_ID value.

Only records with `complete: true` are included in analysis. Features with
`noReef: true` are excluded from all metrics except the false reef count.

## 3. Output Structure

```
val-analysis/
└── atrf-v0-9/
    ├── combined/
    │   ├── validation-summary.md
    │   └── plots/
    ├── Eric-Lawrey/
    │   ├── validation-report.md
    │   └── plots/
    └── {other validators}/
        ├── validation-report.md
        └── plots/
```

The `val-analysis/` folder is at the repository root. It is excluded from
version control via `.gitignore` until results are ready for publication.
The subfolder is named `atrf-{AUS_FEATURES_VALIDATION_VERSION}` so that
analyses against different versions of the Australian Tropical Reef Features
dataset coexist without overlap.

Reports are Markdown with relative image links (renderable on GitHub and in
VS Code). Plots are PNG.

## 4. Boundary Error Analysis

### 4.1 Distance Metric

For each boundary point, compute the geodesic distance from the validator's
placed position to the nearest point on the exterior ring of the reference
polygon (matched by ReefID). This produces up to 4 measurements per feature.

### 4.2 Summary Statistics

Report p90 and p95 of all boundary distances. Per-person reports include all
the person's data. The combined report uses expert data only.

### 4.3 Cumulative Distribution Plot

**Individual report**: single CDF line showing boundary error distribution for
that validator.

**Combined report**: two CDF plots:
1. Regional comparison: one line per ValRegion (5 lines), experts only.
2. Expert vs Novice comparison: one line per expertise group.

X-axis: distance in metres. Y-axis: cumulative proportion (0 to 1).

## 5. Classification Analysis

### 5.1 L2 Classification

Derive RB_Type_L2 from both the validator's RB_Type_L3 and the reference
RB_Type_L3 using the mapping defined in design document 12, Section 9.2.

Report:
- Confusion matrix (rows = validator, columns = reference)
- Overall accuracy (% agreement)
- Per-class F1 and macro-average F1

### 5.2 L3 Classification

Report:
- Confusion matrix (rows = validator, columns = reference)
- Overall accuracy (% agreement)
- Per-class F1 and macro-average F1

### 5.3 Confidence-Grouped Classification Accuracy

Group features by the reference dataset's TypeConf:
- Confident: High + Medium
- Uncertain: Low + Very Low

Report L2 accuracy and L3 accuracy separately for each group. This answers:
"When the mapper was confident, how often is the classification correct?"

## 6. Confidence Alignment

### 6.1 Ordinal Scale

Map confidence levels to ordinal values: Very Low = 0, Low = 1, Medium = 2,
High = 3.

### 6.2 Metrics

For FeatConf and TypeConf separately:
- Mean absolute ordinal difference between validator and reference
- Confusion matrix (rows = validator, columns = reference)

## 7. Attachment

- Confusion matrix (rows = validator, columns = reference)
- Overall accuracy (% agreement)
- Per-class F1 and macro-average F1

## 8. Depth Category

### 8.1 Ordinal Scale

Map depth categories: Land = 5, Surface = 4, Intertidal = 3, Very Shallow = 2,
Shallow = 1, Deep = 0.

### 8.2 Metrics

- Confusion matrix (rows = validator, columns = reference)
- Mean absolute ordinal difference

## 9. False Reefs

Report the percentage of assessed features marked `noReef: true` out of the
total number of completed features. This estimates the false positive rate in
the original mapping.

## 10. Regional Breakdown (Combined Report Only)

For each ValRegion, report (experts only):
- Sample count (number of features assessed)
- Boundary p90
- L2 accuracy
- L3 accuracy
- False reef %

Presented as a summary table. The regional boundary CDF plot (Section 4.3)
provides the spatial distribution of boundary errors.

## 11. Inter-Expert Comparison (Combined Report Only)

Computed on the intersection of batches completed by all experts. Metrics:
- L2 agreement percentage (between experts, not against reference)
- Boundary p90 difference (each expert's p90 compared)
- Confidence correlation (Spearman rank correlation of TypeConf ordinal values)

## 12. Expert vs Novice Comparison (Combined Report Only)

A dedicated section comparing aggregate expert metrics against aggregate novice
metrics:
- Boundary CDF plot (2 lines)
- L2 accuracy comparison
- L3 accuracy comparison
- p90 boundary error comparison

## 13. Combined Report Summary Statistics

The combined report concludes with a table of key statistics suitable for
publication or dataset metadata:

| Metric | Value |
|--------|-------|
| Boundary positional error p90 (m) | |
| Boundary positional error p95 (m) | |
| L2 classification accuracy (%) | |
| L2 macro-F1 | |
| L3 classification accuracy (%) | |
| L3 macro-F1 | |
| L2 accuracy when confident (%) | |
| L2 accuracy when uncertain (%) | |
| L3 accuracy when confident (%) | |
| L3 accuracy when uncertain (%) | |
| Mean FeatConf ordinal error | |
| Mean TypeConf ordinal error | |
| Attachment accuracy (%) | |
| Mean DepthCat ordinal error | |
| False reef rate (%) | |
| Total features assessed | |
| Number of expert validators | |

These statistics are derived from expert assessments only.

## 14. Script

`scripts/06-analyse-validation.py` performs the full analysis pipeline:
1. Reads all validation GeoJSON files from the input folder.
2. Loads the reference shapefile and stratification regions.
3. Joins validation data to reference features by ReefID.
4. Assigns each feature to a ValRegion by centroid intersection.
5. Computes all metrics per validator and writes individual reports.
6. Aggregates expert data and writes the combined report.
7. Generates all plots as PNG files in the respective `plots/` subfolders.

Dependencies: geopandas, shapely, matplotlib, scikit-learn (for confusion
matrix and F1), numpy, pandas.
