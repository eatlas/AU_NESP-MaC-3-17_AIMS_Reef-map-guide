# This config is used to store information that needs to be shared across multiple scripts.

# Version of this dataset.
VERSION = 'v1-0'

# ------------ Paths ------------
# Path to the data directory where the input and output data is stored. 
# This is used by scripts not QGIS.
DATA_PATH = f'data/{VERSION}'

# Path to where to save downloaded third party data. To move the data out of the
# standard location use a symbolic link, or change this path. This variable
# is used by the scripts, but not QGIS.
IN_3P_PATH = f'{DATA_PATH}/in-3p'

# ------------ Data versions ------------
AUS_FEATURES_VERSION = 'v0-1'
