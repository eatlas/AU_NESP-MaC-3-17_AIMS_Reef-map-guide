# Project Background: Reef Boundary Mapping Training Guide

This document summarises the background information needed to develop a training
and testing program for reef boundary digitisation. It distills the key details
from the project datasets, satellite imagery, classification scheme and mapping
methodology into a concise reference for planning sessions.

## 1. Project Context

### 1.1 The NESP MaC 3.17 Project

The National Environmental Science Program Marine and Coastal Hub project 3.17,
"Locating Unidentified Reef and Habitat Features in the Northern Australian
Seascape" (2023-2025), produced the first comprehensive and consistent mapping
of reef features across northern and western Australia. The project was led by
the Australian Institute of Marine Science (AIMS) and the University of
Queensland (UQ).

The study area extends from Houtman Abrolhos Islands in Western Australia, across
the Northern Territory, to western Cape York in Queensland. Offshore reefs at
Lord Howe Island, Norfolk Island, Christmas Island and Cocos (Keeling) Island
are also included. This coverage complements existing mapping of the Great
Barrier Reef, Torres Strait and Coral Sea Marine Park.

### 1.2 Primary Datasets

The project delivered three interconnected products:

1. **Marine-optimised satellite imagery**: Cloud-free Sentinel 2 composites
   (10 m resolution) optimised for viewing shallow marine habitats.
2. **Reef boundary mapping** (the North and West Australian Tropical Reef
   Features dataset): Over 10,000 manually digitised boundaries of coral reefs,
   rocky reefs and sand banks, classified using the Reef Boundary Type scheme.
3. **Shallow benthic habitat maps**: Detailed habitat classification for areas
   shallower than approximately 10 m, produced by UQ using machine learning.

The training guide concerns the second product: reef boundary mapping.

### 1.3 National-Scale Dataset: Australian Tropical Reef Features

**Citation:** Lawrey, E., & Bycroft, R. (2025). Australian Tropical Reef
Features - Boundaries of coral and rocky reefs (NESP MaC 3.17, AIMS)
(Version v0-1). eAtlas. https://doi.org/10.26274/4RRW-RR88

The training guide will draw reference features from the Australian Tropical
Reef Features dataset. This is a national-scale compilation that integrates four
regional reef boundary datasets into a single shapefile:

1. North and West Australian Tropical Reef Features (v0-4)
2. Great Barrier Reef Features (originally GBRMPA, 2008, with 990 manual edits)
3. Torres Strait Features (Lawrey and Stewart, 2016)
4. Coral Sea Features (Lawrey and Bycroft, 2025)

The combined dataset contains 21,832 mapped features covering the Indian Ocean,
Timor Sea, Gulf of Carpentaria, Torres Strait, Great Barrier Reef and Coral Sea.
It provides the first comprehensive mapping of tropical Australian reefs, from
intertidal rocky reefs through to offshore oceanic coral reefs. It includes
reefs shallower than approximately 30 m on the continental shelf and up to 60 m
depth in oceanic waters.

Using this national dataset rather than the NW-Features alone means the training
material can draw from a wider range of reef types, water conditions and
regional environments. This ensures the trainee is exposed to the full diversity
of features they may encounter, including GBR platform reefs, Torres Strait
fringing reefs, Coral Sea oceanic atolls and the varied reef types of northern
and western Australia.

**File:** `AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features.shp` (51 MB, 21,832
features)

#### Source Dataset Quality and Spatial Accuracy

The spatial accuracy and completeness varies between source regions. Features in
the Coral Sea, Torres Strait and North and West Australia were mapped at a
spatial scale of 1:250,000, with a 90th percentile boundary error of
approximately 100 m. Features in the GBR Marine Park are based on older mapping
and are less accurate, with typical 90th percentile boundary errors of
approximately 300 m. In some cases GBR boundary errors exceed 1 km.

The `Dataset` attribute records the source of each feature, allowing filtering
by region:

| Dataset value | Source |
|---|---|
| NW-Aus-Features_v0-4 | North and West Australian Features |
| GBR Features | GBRMPA GBR Features (2008) via Lawrey and Stewart (2016) |
| Aus-Trop-Reef-Features_v0-1 | New features added as part of GBR corrections |
| TS Features | Torres Strait Features (Lawrey and Stewart, 2016) |
| CS Features | Coral Sea Features (Lawrey and Bycroft, 2025) |

For the training guide, reference areas should preferentially be drawn from the
higher-accuracy regions (NW-Aus-Features, CS Features and TS Features). GBR
features can be included to expose the trainee to a broader range of reef types,
but the lower boundary accuracy should be noted in the training commentary.

#### GBR Corrections Applied

The GBR portion of the dataset received approximately 990 manual corrections
prior to integration. These included 93 classification corrections, 144 false
reef removals, boundary improvements to 255 reefs and the addition of 791
previously unmapped reefs. Classification corrections focused on separating
coral reefs from sand banks and rocky reefs, aligning with RB_Type_L2 and the
Natural Values Common Language. Despite these corrections, more than 90 percent
of existing GBR features would benefit from redrawing to achieve accuracy
comparable to the other regions.

#### Additional Attributes in the National Dataset

Beyond the core Reef Boundary Type attributes described in Section 3, the
national dataset includes several derived attributes. These are not directly
relevant to the digitisation training but provide context for understanding the
dataset structure.

**Sovereignty:** Each feature is assigned a primary country (`Sovereign1`) and,
where a feature straddles an EEZ boundary, a secondary country (`Sovereign2`)
with associated area percentages.

**Bathymetry statistics:** The 10th, 50th and 90th percentile depths (`DEM10p`,
`DEM50p`, `DEM90p`) are calculated from the Multi-resolution bathymetry
composite (Flukes, 2024) for features inside the EEZ, and from AusBathyTopo
250 m (Geoscience Australia, 2024) for features outside the EEZ.

**Cross-walk classifications:** Features are cross-walked to the Natural Values
Common Language (`NvclEco`, `NvclEcoCom`) and the Seamap Australia
Classification scheme (multiple `AS_`, `BC_`, `SO_`, `SC_` attributes). These
are derived automatically from RB_Type_L3, Attachment and DepthCat.

**ReefID:** A persistent identifier assigned to features from the Torres Strait,
GBR and Coral Sea source datasets. No IDs have been assigned yet for North and
West Australian features.

**OrigType:** Records the original classification from the source dataset prior
to normalisation to RB_Type_L3, providing traceability.

#### Version Status and Known Limitations

Version v0-1 is a draft release. A rough estimate of feature classification
accuracy is 80 to 95 percent. Known limitations include:

- DepthCat values are draft quality. For the NW-Aus-Features, DepthCat was
  evaluated for only 70 percent of features with no quality control applied.
- Sand banks and seagrass features are significantly under-represented. Hundreds
  of sand banks are likely missing. Seagrass mapping is incomplete and should
  not be relied upon.
- In the Pilbara, limestone reefs are difficult to distinguish from modern coral
  reefs. Classification accuracy in this region is estimated at approximately
  50 percent for this distinction.
- Coral reef flat mapping in the NW-Aus-Features is estimated at 50 to 80
  percent complete.
- Cay features were inadvertently removed from the Torres Strait and GBR
  portions during processing.
- Approximately 50 to 80 fringing coral reefs in the Kimberley are incorrectly
  assigned DepthCat of 'Shallow' when they should be 'Very Shallow'.

#### Reproducibility

The complete dataset can be regenerated from source by cloning the companion Git
repository and running scripts 01 through 06 sequentially. All manual
corrections are stored as external shapefiles, so no interactive editing is
required and the workflow is fully reproducible. The processing pipeline
automates downloading of inputs, application of manual overrides, attribute
normalisation, merging of regional layers, sovereignty assignment, depth
estimation and cross-walking.

### 1.4 Purpose of the Reef Boundary Mapping

The dataset identifies the outer boundary of marine features that are raised off
the sea floor, including coral reefs, rocky reefs and sand banks. The primary
goal is to indicate areas of likely high biological activity. Structurally
complex reef substrates support substantially higher species richness and biomass
than surrounding soft sediments. The dataset serves as a screening tool for:

- Marine park planning and zoning
- Environmental impact assessments
- Research planning and site selection
- Environmental accounting

The mapping does not subdivide reefs into internal habitat zones. It records the
whole-reef boundary at a nominal scale of approximately 1:100,000.

### 1.5 Why Manual Digitisation

Reef boundaries are digitised manually rather than by automated classification.
As depth increases, the signal from reef structures diminishes and noise from
water column scattering, turbidity and sun glint increases. Distinguishing deep
or faint reef features from background noise requires the mapper to incorporate
broad spatial context, knowledge of typical reef growth forms and experience with
the visual signatures of different reef types. Humans are better at extracting
information from noisy data by using this broader contextual knowledge. This is
why a well-trained mapper, working with optimised imagery, can map deeper and
more accurately than current automated methods for this task.

## 2. Satellite Imagery

Two primary Sentinel 2 composite image sets are used during digitisation. Both
were produced by combining multiple images from the Google Earth Engine to reduce
noise, remove clouds and minimise sun glint.

### 2.1 All-Tide Composite

**Citation:** Hammerton, M., & Lawrey, E. (2024). North Australia Sentinel 2
Satellite Composite Imagery - 15th percentile true colour (NESP MaC 3.17, AIMS)
(2nd Ed.). eAtlas. https://doi.org/10.26274/HD2Z-KM55

- **Resolution:** 10 m per pixel, 8-bit per channel GeoTIFF
- **Temporal range:** June 2015 to May 2024
- **Coverage:** 333 Sentinel 2 tiles across northern Australia and the GBR
- **Algorithm:** 15th percentile of up to 200 low-noise images per tile
- **Tidal state:** No tidal filtering; approximates mean sea level
- **Bands:** True colour (B2 blue, B3 green, B4 red)
- **Contrast:** Non-linear gamma correction (R:2.0, G:2.0, B:2.3) compresses
  12-bit source data into 8-bit output to preserve detail in dark marine features

**Use in mapping:** This is the primary imagery for identifying and digitising
reef features across the full depth range. It provides the clearest view of
subtidal features in areas with reasonable water clarity. Features visible in the
green channel are typically shallower than approximately 30 m. Features visible
in the red channel are typically shallower than approximately 5 m.

### 2.2 Low-Tide Composite

**Citation:** Hammerton, M., & Lawrey, E. (2024). Tropical Australia Sentinel 2
Satellite Composite Imagery - Low Tide (NESP MaC 3.17, AIMS) (1st Ed.). eAtlas.
https://doi.org/10.26274/2bfv-e921

- **Resolution:** 10 m per pixel, 8-bit per channel GeoTIFF
- **Temporal range:** January 2018 to December 2023
- **Coverage:** 200 Sentinel 2 tiles (coastal areas only)
- **Algorithm:** 30th percentile of the 10 lowest-tide images per orbit
- **Tidal state:** Filtered to below mean sea level using EOT20 tidal model
- **Two styles available:**
  - **TrueColour:** Bands B2, B3, B4. Same colour interpretation as all-tide.
  - **Shallow (near-infrared false colour):** Bands B5 (red edge), B8 (NIR),
    B12 (SWIR). Optimised for viewing the first 0 to 3 m of the water column.

**Shallow false colour depth interpretation:**
- White, brown, bright green, red, light blue: dry land
- Grey brown: damp intertidal sediment
- Turquoise: approximately 0.05 to 0.5 m water depth
- Blue: approximately 0.5 to 3 m water depth
- Black: deeper than 3 m

**Use in mapping:** The low-tide composite reveals shallow features in highly
turbid inshore areas that are obscured at higher tide levels. The infrared false
colour style provides an indication of the 3D structure of very shallow areas.
This is particularly important for identifying high-intertidal reefs in
macrotidal environments such as the Kimberley.

### 2.3 File Naming Convention

All imagery files follow the pattern:
`AU_AIMS_MARB-S2-comp_[tide]_[percentile]_[style]_[tileID]_[version]_[dates].tif`

Example: `AU_AIMS_MARB-S2-comp_p15_TrueColour_51KTV_v2_2015-2024.tif`

The Sentinel 2 tile ID (e.g. 51KTV) identifies the geographic location. An
interactive map of the tiling grid is available at:
https://maps.eatlas.org.au/index.html?intro=false&z=7&ll=146.90137,-19.07287&l0=ea_ref%3AWorld_ESA_Sentinel-2-tiling-grid_Poly

### 2.4 Supplementary Imagery Sources

In addition to the project composites, mappers may consult:

- **ArcGIS Online World Imagery** (Esri): High-resolution aerial and satellite
  basemap. Useful for confirming island and cay boundaries.
- **Google Satellite**: Alternative high-resolution basemap.
- **WA Aerial Imagery** (Landgate Locate Mosaic): Aerial imagery for Western
  Australian coastal areas.
- **Individual Sentinel 2 scenes** (via SentinelHub): Specific date scenes to
  check temporal consistency of features.

## 3. Reef Boundary Type Classification Scheme (v0-4)

The classification scheme uses a hybrid design. A primary attribute (RB_Type_L3)
captures the dominant geological origin and expected ecological character. Three
supplementary attributes (Attachment, DepthCat, confidence fields) record
additional properties without inflating the number of core classes.

### 3.1 RB_Type_L3: Core Feature Types

The Level 3 classification represents the most detailed type assigned to each
feature. The classification is determined from remote sensing evidence rather
than field observation. Physical form serves as a surrogate for biological
potential. The key types relevant to training are summarised below, grouped by
Level 2 category.

**Coral Reef types (RB_Type_L2 = Coral Reef):**

| RB_Type_L3 | Key characteristics |
|---|---|
| Coral Reef | Active accretion zone with exposed hard substrate. Reef slope, crest, outer flat. The high-biodiversity portion of a reef. |
| Coral Reef Flat | Sediment-covered carbonate platform associated with active reef. Low coral cover. Must be merged with Coral Reef for full geological boundary. |
| Coral Reef Bank | Deep (25-35 m), flat-topped, isolated. Largely sediment-covered drowned reef. Oval shape. |
| High Intertidal Coral Reef | Macrotidal reef grown within 1 m of MSL. Flat top with algal ridges. Kimberley examples: Montgomery Reef, Turtle Reef. |
| Oceanic Lagoon Patch Coral Reef | Small isolated reef in atoll lagoon. Round, steep slopes, grazing halos. |
| Oceanic Rim Coral Reef | Outer atoll edge reef. Exposed to oceanic waves. Often has cays. |
| Oceanic Flow Coral Reef | Atoll edge reef shaped by tidal currents through channels. Low profile with spurs and grooves. |
| Oceanic Platform Coral Reef | Filled atoll with no lagoon. Small, less than 4 km across. |
| Oceanic Lagoon Coral Reef | Atoll lagoon substantially covered in hard coral, not infilled with sediment. |

**Rocky Reef types (RB_Type_L2 = Rocky Reef):**

| RB_Type_L3 | Key characteristics |
|---|---|
| Rocky Reef | Terrestrial rock origin. Includes boulder fringes (rocks > 20% substrate, > 0.5 m). Often macroalgae-covered subtidally. |
| Limestone Reef | Ancient solidified coral reef, no longer accreting. Often low relief, macroalgae-covered. |
| Low Relief Rocky Reef | Flat sedimentary rock pavement. Low structural complexity. Appears as large plate-like features with little impact on surrounding sand. |
| Paleo Coast Rocky Reef | Submerged ancient shoreline. Long curved features parallel to current coast, multiple parallel ridges. Typically 15-30 m deep in Pilbara. |
| Sandy Limestone Pavement | Low-relief ancient carbonate platform with sandy veneer. Macroalgae on exposed areas, seagrass where sand accumulates. Representative: Barrow Island Shoals. |

**Other types:**

| RB_Type_L3 | Key characteristics |
|---|---|
| High Intertidal Sediment Reef | Dark, rounded, consolidated sediment bank in macrotidal turbid areas. Only in Kimberley. Distinguished from High Intertidal Coral Reef by lack of algal ridges. |
| Stromatolite Reef | Microbial reef. Mapping is approximate. |
| Sand Bank | Unconsolidated soft sediment piled into a bank by current. Must be > 2 m relief. |
| Non-reef Bank | Broad, low-relief seabed rise (20-50 m) without consolidated reef framework. Relict terrestrial landform. |

### 3.2 Classification Hierarchy

RB_Type_L2 groups the Level 3 types into: Coral Reef, Rocky Reef, Sediment Reef,
Microbial Reef, Sediment, Reef Island, Terrestrial Island, Other. RB_Type_L1
further groups these into: Reef (hard substrate), Sediment (soft substrate),
Land, Other. Levels 1 and 2 are derived automatically from Level 3.

### 3.3 Attachment Attribute

Records the spatial relationship of the feature to land.

| Value | Definition |
|---|---|
| Fringing | Attached to or associated with the near shore slope of an island or mainland. Part of the feature resides in the intertidal zone of the island, or is strongly connected to a fringing feature. A coral cay alone does not make a reef fringing. |
| Isolated | On the continental shelf, surrounded by deep water or sediment, not associated with an island or mainland. |
| Oceanic | Outside the continental shelf (beyond the 200 m contour). Includes reefs around raised atolls. |
| Land | Above the mean high-water mark. |

Where a reef is divided into multiple connected parts (for example, a rocky reef
base with a coral reef overlay), all parts receive the same Attachment value.

### 3.4 Depth Category (DepthCat)

Records the depth of the shallowest portion of the feature.

| DepthCat | Definition |
|---|---|
| Land | Above mean high-water mark |
| Surface | Floating (man-made structures only) |
| Intertidal | Above Lowest Astronomical Tide (LAT) |
| Very Shallow | Above -2.5 m LAT |
| Shallow | -2.5 m LAT to -30 m MSL |
| Deep | Below -30 m MSL |

**DepthCatSr** records the evidence source used to estimate depth:
- Sentinel 2 Red: visible in red band of low-tide composite (very shallow or shallower)
- Sentinel 2 Green: visible in green band of all-tide composite (shallow or shallower)
- Sentinel 2 Infrared: visible in NIR (B5) of low-tide composite (potentially intertidal)
- DEA Intertidal: Digital Earth Australia intertidal mapping confirms intertidal

### 3.5 Confidence Attributes

**FeatConf (Feature Confidence):** Likelihood the feature is real and not a
misinterpretation of noise or imagery artefact.

| Value | Probability threshold |
|---|---|
| Very Low | > 40% |
| Low | > 60% |
| Medium | > 85% |
| High | > 95% |

**TypeConf (Classification Type Confidence):** Probability that the RB_Type_L3
classification is correct. A feature may have high FeatConf but low TypeConf
when it is clearly visible but difficult to classify.

| Value | Probability range |
|---|---|
| Very Low | < 50% |
| Low | < 60% |
| Medium | 60-90% |
| High | 90-98% |

### 3.6 Edge Accuracy (EdgeAcc_m)

Estimated 80th percentile positional error between the mapped boundary and the
likely true edge, measured in metres. Assessed by the mapper based on visual
uncertainty at the most uncertain portion of the boundary. Typically increases
with feature size because larger perimeters create more opportunity for uncertain
segments. This is a rough guide, not a precise measurement.

### 3.7 Edge Source (EdgeSrc)

Records the primary imagery used to digitise or refine the boundary. Common
values: "S2 All Tide", "S2 Low Tide", "S2 Composite V1", "ArcOnline",
"Google Satellite", "WA Aerial Imagery", or specific Sentinel 2 scene dates.

## 4. Mapping Methodology

### 4.1 Digitisation Approach

All features were digitised manually in QGIS from the optimised satellite
composite imagery. The mapping was performed at a nominal scale of approximately
1:100,000 to 1:250,000, with a target spatial accuracy of 75 to 150 m for most
features. The mapper identifies reef structures in the imagery, draws a polygon
boundary around the outer extent of the feature, and assigns all classification
attributes.

### 4.2 Boundary Rules

The boundary of a reef feature corresponds to the outer extent of the
consolidated substrate, including a small sand buffer on the perimeter to capture
sandy areas utilised by reef-associated organisms. The buffer size is informed by
the typical size of grazing halos for the region, usually less than 20 m.

Exposed hard substrate areas (reef patches) are clustered by distance, including
sand between patches, to ensure mapped features correspond to the scale of whole
reefs. This avoids excessive fragmentation.

### 4.3 Coral Reef vs Coral Reef Flat Division

Coral reefs are divided into "Coral Reef" (active growth zone) and "Coral Reef
Flat" (sand-covered carbonate platform) only when there is a clear separation of
zones on the reef and the sand-covered area is significant (greater than 50% of
reef area, or wider than 400 m). This division is common for Kimberley fringing
reefs that have grown laterally, and for senile planar reefs where the inner
portion is infilled. Merging the two polygons yields the complete geological
reef boundary.

### 4.4 Coral Reef vs Rocky Reef Distinction

Coral reefs are distinguished from rocky reefs by evidence of sufficient modern
accretion from active coral and calcifying organism growth. Many rocky reefs have
coral colonies growing on them but lack sufficient density for carbonate matrix
accretion. Where a coral reef grows over part of a rocky reef, the two portions
are mapped as separate touching features.

In the Pilbara, modern coral reefs frequently grow on ancient limestone reefs.
Distinguishing limestone from coral reef in satellite imagery is error-prone;
accuracy in these areas is estimated at roughly 50%.

### 4.5 Regional Mapping Challenges

**Kimberley:** Macrotidal environment (tidal range up to 11 m). Fringing reefs
grow laterally, merging islands. High intertidal coral reefs and sediment reefs
are unique to this region. The low-tide infrared imagery is essential for
identifying intertidal features. Extensive reef flats are sand-covered.

**Pilbara:** Modern reefs overlie ancient limestone reefs more than 10 million
years old. Distinguishing coral from limestone reef is difficult. Paleo coast
rocky reefs form submerged parallel ridges at 15 to 30 m depth.

**Gulf of Carpentaria:** Highly turbid waters limit depth visibility. Many
reefs are previously uncharted. Scattered isolated reefs are difficult to
distinguish from turbidity plumes.

**North West Shelf:** Numerous deep coral reef banks at 25 to 35 m. Structural
similarity between shelf banks and nearby oceanic platforms, distinguished mainly
by surrounding water depth.

**Offshore islands:** Clear oceanic water allows deeper mapping (40 m or more).
Oceanic classification types apply. Atoll structures have distinct zonation.

### 4.6 Dataset Development Stages

The dataset was developed through five stages:

1. **v0-1 (dual maps):** Two independent mappings by Rachel Bycroft (detailed
   manual digitisation at 1:150k-250k) and Eric Lawrey (rapid semi-automated
   mask). Comparing these identified missed reefs and boundary error patterns.
2. **v0-2 (merge):** Unified the two mappings, incorporating missed reefs.
3. **v0-3 (review):** Systematic visual review of every feature for consistency.
   Over 1000 adjustments identified. Approximately 50% of priority 1 corrections
   applied. Rocky reef features trimmed. Kimberley reefs reclassified.
4. **v0-4 (merge bathymetry):** Additional reefs identified from bathymetry and
   marine charts. Only features confirmed in satellite imagery were added. Depth
   data from charts integrated for DepthCat classification.
5. **v1 (QAQC):** Final quality-controlled release.

## 5. Key Definitions for Training

### 5.1 What Constitutes a Coral Reef

The kernel of a coral reef is an area with exposed hard substrate formed by
modern accretion of hard coral and associated calcifying organisms. On the
continental shelf it rises above the surrounding sea floor with outward growth
due to accretion, typically producing rounded growth forms. Coral reefs are not
limited by depth, but by whether there is sufficient benthic light to support
some hard coral species. Drowned reefs (typically deeper than 25 m) where reef
growth has halted but significant coral colonies remain are included.

### 5.2 What Constitutes a Rocky Reef

A rocky reef is any intertidal or subtidal marine area with exposed rock not
covered in sand. These are generally terrestrial in origin but include limestone
deposits where there is no evidence of modern active coral accretion. Rocky reefs
are subdivided by structural complexity, relief, ancient coastline association
and limestone origin.

### 5.3 Fringing vs Isolated Reefs

Fringing reefs are attached to or associated with the near-shore slope of an
island or mainland. They typically have a tapered asymmetrical structure with an
outer reef slope that transitions to shallow sediment-dominated intertidal
habitat. Isolated reefs are free-standing, typically more symmetrical, with reef
slope around the full perimeter.

## 6. Imagery Interpretation Summary

The mapper must select appropriate imagery layers for each feature. The choice
depends on the feature depth, turbidity, and tidal exposure.

| Imagery layer | Best for | Limitations |
|---|---|---|
| All-tide true colour | General reef identification across full depth range | Inshore turbid areas obscure shallow features |
| Low-tide true colour | Shallow features in turbid inshore areas | Coastal coverage only; fewer input images may increase noise |
| Low-tide infrared false colour | Identifying intertidal and very shallow features; 3D structure | Maximum depth approximately 3 m; coastal coverage only |
| Individual Sentinel 2 bands (B2, B3, B4 separately) | Depth estimation; distinguishing deep from shallow features | Requires understanding of spectral depth penetration |
| High-resolution basemaps (Esri, Google) | Confirming island boundaries, cay extent, nearshore detail | Not composite imagery; may contain cloud, sun glint, poor tide state |

**Depth penetration by band (clear water):**
- B4 (red): approximately 5 m
- B3 (green): approximately 25 m
- B2 (blue): approximately 40 m
- B8 (NIR): less than 0.5 m (used for sun glint removal, not direct mapping)
- B5 (red edge): approximately 3 to 5 m
- B12 (SWIR): less than 0.05 m

In turbid waters these depths are substantially reduced.

## 7. Relevance to Training Guide Development

### 7.1 What the Trainee Must Learn

The training guide targets a contractor who has prior GIS and reef mapping
experience. It serves as a refresher to ensure consistent digitisation quality.
The trainee must demonstrate competence in:

1. Selecting appropriate satellite imagery layers for different regions and
   feature types
2. Identifying all reef features within a given area (detection)
3. Distinguishing coral reefs from rocky reefs from sand banks (L2 classification)
4. Assigning the correct detailed classification (RB_Type_L3)
5. Assigning Attachment, DepthCat and confidence attributes
6. Digitising accurate polygon boundaries at the correct spatial scale
7. Estimating edge accuracy (EdgeAcc_m)
8. Handling the Coral Reef / Coral Reef Flat division correctly
9. Recognising regional reef type variations (Kimberley high-intertidal,
   Pilbara limestone, paleo coast features)

### 7.2 Reference Data for Training

Training exercises will use existing mapped features from the national-scale
Australian Tropical Reef Features dataset (Section 1.3) as reference answers.
Drawing from this combined dataset ensures that training material covers the
full range of reef types, water conditions and regional environments across
tropical Australia. Reference areas will be selected for diversity of feature
types, regions and mapping challenges. Each reference area consists of a bounding
box containing one or more features, with associated commentary, recommended
imagery layers and answer polygons with full attributes. Reference areas should
preferentially use features from higher-accuracy source datasets (NW-Aus,
Coral Sea, Torres Strait), with GBR features included selectively where they
offer useful diversity in reef type.

### 7.3 Key Image Layer Combinations for Training Answers

Based on the available imagery, the following predefined display combinations
are relevant for training answer pages:

1. **All-tide true colour** (default RGB composite)
2. **Low-tide true colour** (default RGB composite)
3. **Low-tide infrared false colour** (Shallow style: B5, B8, B12)
4. **All-tide single band** (individual R, G, or B with local contrast stretch)
5. **High-resolution basemap** (Esri World Imagery or Google Satellite)

The training answers should identify which of these combinations best reveals
the features in each reference area, along with commentary explaining what to
look for in each layer.

### 7.4 Dataset and Imagery Access

The satellite composite imagery is available as GeoTIFF files from the eAtlas
NextCloud data distribution. The reef boundary dataset is available as a
shapefile. Both are loaded as layers in QGIS. WMS services are also available
for the satellite imagery, which can reduce local storage requirements.

**WMS endpoints:**
- All-tide: `nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_p15-trueColour_v2`
  at https://maps.eatlas.org.au/maps/wms
- Low-tide infrared: `nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-nearInfraredFalseColour`
  at https://maps.eatlas.org.au/maps/wms
- Low-tide true colour: `nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-trueColour`
  at https://maps.eatlas.org.au/maps/wms
