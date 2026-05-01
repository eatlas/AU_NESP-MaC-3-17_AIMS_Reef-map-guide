"""
Extract a spatial subset of the Australian Tropical Reef Features shapefile
and convert it to GeoJSON for the OpenLayers prototype.

The subset covers a bounding box in the Kimberley region of Western Australia,
chosen for its diversity of reef types and coverage by all three WMTS imagery
layers. Features are reprojected from EPSG:4283 (GDA94) to EPSG:4326 (WGS84),
simplified to reduce file size and trimmed to a minimal attribute set.

Input:  data/v1-0/in-3p/Aus-Trop-Reef-Features_v0-1/
            AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_v0-1.shp
Output: 01-pre-dev-interactive-map/data/reef-features-subset.geojson
"""

import geopandas as gpd
from shapely.geometry import box
from pathlib import Path
import sys

# Add parent directory to path for config import
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from config import IN_3P_PATH, AUS_FEATURES_VERSION

# --- Configuration ---

# Bounding box: Kimberley region, WA (xmin, ymin, xmax, ymax)
# Covers the Buccaneer Archipelago and surrounding reefs.
BBOX = (123.3, -16.2, 124.0, -15.3)

# Attributes to retain in the output GeoJSON
KEEP_ATTRS = [
    'RB_Type_L3', 'RB_Type_L2', 'Attachment', 'DepthCat',
    'FeatConf', 'TypeConf', 'EdgeAcc_m', 'Dataset', 'Area_km2'
]

# Geometry simplification tolerance in degrees (approx 10 m)
SIMPLIFY_TOLERANCE = 0.0001

# --- Paths ---

input_shp = (
    Path(IN_3P_PATH)
    / f'Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}'
    / f'AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}.shp'
)
output_dir = Path(__file__).resolve().parent / 'data'
output_file = output_dir / 'reef-features-subset.geojson'

# --- Processing ---

print(f'Reading shapefile: {input_shp}')
gdf = gpd.read_file(input_shp, bbox=BBOX)
print(f'Features within bounding box: {len(gdf)}')

if len(gdf) == 0:
    print('No features found in bounding box. Check coordinates.')
    sys.exit(1)

# Reproject from GDA94 (EPSG:4283) to WGS84 (EPSG:4326)
gdf = gdf.to_crs(epsg=4326)

# Retain only the required attributes
gdf = gdf[KEEP_ATTRS + ['geometry']]

# Simplify geometry to reduce file size
gdf['geometry'] = gdf['geometry'].simplify(SIMPLIFY_TOLERANCE, preserve_topology=True)

# Write output
output_dir.mkdir(parents=True, exist_ok=True)
gdf.to_file(output_file, driver='GeoJSON')

size_kb = output_file.stat().st_size / 1024
print(f'Written {len(gdf)} features to {output_file}')
print(f'File size: {size_kb:.0f} KB')
