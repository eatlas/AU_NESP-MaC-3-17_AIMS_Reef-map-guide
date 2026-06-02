# This config is used to store information that needs to be shared across multiple scripts.
import os

# Version of this dataset.
VERSION = 'v1-0'

# ------------ Paths ------------
# Root of the repository, resolved from this file's location (scripts/ -> repo root).
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))

# Path to the data directory where the input and output data is stored. 
# This is used by scripts not QGIS.
DATA_PATH = os.path.join(REPO_ROOT, 'data', VERSION)

# Path to where to save downloaded third party data. To move the data out of the
# standard location use a symbolic link, or change this path. This variable
# is used by the scripts, but not QGIS.
IN_3P_PATH = os.path.join(DATA_PATH, 'in-3p')

# Batch allocations GeoPackage (output of 03-oneoff-allocate-reefids-to-batches.py).
BATCH_ALLOCATIONS_FILE = os.path.join(DATA_PATH, 'in', 'batch-allocations.gpkg')

# ------------ Data versions ------------
AUS_FEATURES_VERSION = 'v0-9'

# ------------ WMTS layers ------------
# Mapping from application layer keys to WMTS server layer names.
# Used by 05-fetch-layer-extents.py to look up bounding boxes.
WMTS_CAPABILITIES_URL = 'https://maps.eatlas.org.au/maps/gwc/service/wmts?request=GetCapabilities'
WMTS_LAYERS = {
    's2-alltide': 'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_p15-trueColour_v2',
    's2-lowtide': 'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-trueColour',
    's2-infrared': 'nesp-mac-3:AU_NESP-MaC-3-17_AIMS_S2-comp_low-tide_p30-nearInfraredFalseColour',
    'cs-s2-r1-deepfalse': 'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R1_DeepFalse',
    'cs-s2-r2-deepfalse': 'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R2_DeepFalse',
    'cs-s2-r1-truecolour': 'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R1_TrueColour',
    'cs-s2-r1-infrared': 'aims:CS_AIMS_Coral-Sea-Features_Img_S2_R1_Shallow'
}
