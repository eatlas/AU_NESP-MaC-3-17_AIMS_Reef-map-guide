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
