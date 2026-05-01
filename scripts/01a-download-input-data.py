"""
This script downloads the input data for the project. This includes the Australian coastline as a landmask, 
the reef boundaries datasets for the GBR and Torres Strait, as well as for the Coral Sea and the North and
West Australia. It also downloads bathymetry datasets to create a national bathymetry virtual dataset to
estimate the depth of the reef features.

There is one additional dataset that is not downloaded by this script: the ESRI Country shapefile. This
must be manually downloaded because it is available for direct download. See README.md for details.
"""
from data_downloader import DataDownloader
import os
from config import IN_3P_PATH, AUS_FEATURES_VERSION


# Create download directories if they don't exist
download_path = IN_3P_PATH
os.makedirs(download_path, exist_ok=True)

# Initialize the DataDownloader
downloader = DataDownloader(download_path=download_path)

# --------------------------------------------------------
# Lawrey, E., & Bycroft, R. (2025). Australian Tropical Reef Features - Boundaries of coral and 
# rocky reefs (NESP MaC 3.17, AIMS) (Version v0-1) [Data set]. eAtlas. https://doi.org/10.26274/4RRW-RR88
# Used for selecting viable locations for training questions.
aus_version = AUS_FEATURES_VERSION
download_url = f'https://nextcloud.eatlas.org.au/s/dQeoxzja6tCYSko/download?path=%2F{aus_version}%2Fout'
# The downloaded zip file contains /out/AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_v0-1.*
downloader.download_and_unzip(download_url, f'Aus-Trop-Reef-Features_{aus_version}', flatten_directory=True)

# --------------------------------------------------------
# Lawrey, E., & Bycroft, R. (2024). Northern Australian Reef Mapping through Georeferenced Media - 
# Virtual Fieldwork Toolkit (NESP MaC 3.17, AIMS) (Version 1) [Data set]. eAtlas.
# https://doi.org/10.26274/9WR4-Q222
# This dataset contains polygons of in-situ locations with associated videos.
# This is used to show users the videos alongside a satellite image of the location.
download_url = 'https://nextcloud.eatlas.org.au/public.php/dav/files/tXH8xBoQKq3eMzy/?accept=zip'
downloader.download_and_unzip(download_url, 'Geo-media', flatten_directory=True)


# --------------------------------------------------------
# Australian Coastline 50K 2024 (NESP MaC 3.17, AIMS)
# https://eatlas.org.au/geonetwork/srv/eng/catalog.search#/metadata/c5438e91-20bf-4253-a006-9e9600981c5f
# Hammerton, M., & Lawrey, E. (2024). Australian Coastline 50K 2024 (NESP MaC 3.17, AIMS) (2nd Ed.) [Data set]. eAtlas. https://doi.org/10.26274/qfy8-hj59
# This is used for determining locations that don't overlap land or reefs.
direct_download_url = 'https://nextcloud.eatlas.org.au/public.php/dav/files/DcGmpS3F5KZjgAG/V1-1/Simp/?accept=zip'
downloader.download_and_unzip(direct_download_url, 'Coastline_50k_2024', subfolder_name='Simp', flatten_directory=True)