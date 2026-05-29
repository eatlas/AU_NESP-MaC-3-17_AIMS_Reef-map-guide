"""
02-oneoff-compute-spatial-weights.py — Compute fixed per-region spatial weights.

Calculates the number of reef features per stratification region and derives
weights for balanced sampling across regions. Weights are based on the 25th
percentile of per-region counts as a target.

This script is run once. The output is committed to version control as fixed
reference data.

Usage:
    python 02-oneoff-compute-spatial-weights.py
"""

import json
import os
import warnings

import geopandas as gpd
import numpy as np

from config import DATA_PATH, IN_3P_PATH, AUS_FEATURES_VERSION

# Suppress geopandas warnings about geographic CRS for .centroid.
warnings.filterwarnings(
    'ignore', message='.*Geometry is in a geographic CRS.*')

# ---------------------------------------------------------------------------
# File paths
# ---------------------------------------------------------------------------
REEF_FILE = (
    f'{IN_3P_PATH}/Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}/full-classes/'
    f'AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}.shp'
)
STRAT_REGIONS_DIR = os.path.join(DATA_PATH, 'in', 'Strat-regions')
OUTPUT_FILE = os.path.join(DATA_PATH, 'in', 'spatial-weights.json')


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    # Load reef features (all features, not just preferred datasets)
    print('Loading reef features...')
    reefs = gpd.read_file(REEF_FILE)
    if reefs.crs and reefs.crs.to_epsg() != 4326:
        reefs = reefs.to_crs('EPSG:4326')

    # Filter to features with valid ReefID
    if 'ReefID' not in reefs.columns:
        print('ERROR: ReefID column not found in reef dataset.')
        return
    reefs = reefs[reefs['ReefID'].notna() & (reefs['ReefID'] != '')].copy()
    print(f'  {len(reefs)} features with valid ReefID')

    # Load stratification regions
    print('Loading stratification regions...')
    region_files = [f for f in os.listdir(STRAT_REGIONS_DIR)
                    if f.endswith('.shp') or f.endswith('.gpkg')]
    if not region_files:
        print(f'ERROR: No region shapefiles found in {STRAT_REGIONS_DIR}')
        return

    region_file = os.path.join(STRAT_REGIONS_DIR, region_files[0])
    regions = gpd.read_file(region_file)
    if regions.crs and regions.crs.to_epsg() != 4326:
        regions = regions.to_crs('EPSG:4326')
    print(f'  {len(regions)} regions loaded from {region_files[0]}')

    # Identify region ID and name columns
    region_id_col = None
    region_name_col = None
    for col in regions.columns:
        if col.lower() in ('regionid', 'region_id', 'id'):
            region_id_col = col
        if col.lower() in ('regionname', 'region_name', 'name'):
            region_name_col = col
    if region_id_col is None:
        region_id_col = regions.columns[0]
    if region_name_col is None:
        region_name_col = region_id_col

    # Spatial join: assign each feature to a region by centroid containment
    print('Performing spatial join (centroid in region)...')
    reef_centroids = reefs.copy()
    reef_centroids['geometry'] = reef_centroids.geometry.centroid
    joined = gpd.sjoin(reef_centroids, regions[[region_id_col, region_name_col, 'geometry']],
                       how='left', predicate='within')

    # Count features per region
    counts = joined.groupby(region_id_col).size().reset_index(name='count')
    counts = counts.merge(
        regions[[region_id_col, region_name_col]].drop_duplicates(),
        on=region_id_col, how='left'
    )

    # Compute target T as 25th percentile of per-region counts
    target = int(np.percentile(counts['count'].values, 25))
    print(f'  Target T (25th percentile): {target}')

    # Compute weight per region
    region_records = []
    for _, row in counts.iterrows():
        count = int(row['count'])
        weight = min(1.0, target / count) if count > 0 else 1.0
        region_records.append({
            'RegionID': int(row[region_id_col]),
            'RegionName': str(row[region_name_col]),
            'count': count,
            'weight': round(weight, 4),
        })

    # Sort by RegionID
    region_records.sort(key=lambda r: r['RegionID'])

    output = {
        'target': target,
        'regions': region_records,
    }

    # Write output
    os.makedirs(os.path.dirname(OUTPUT_FILE), exist_ok=True)
    with open(OUTPUT_FILE, 'w') as f:
        json.dump(output, f, indent=2)
    print(f'\nOutput written to: {OUTPUT_FILE}')
    print(f'  {len(region_records)} regions, target = {target}')
    for r in region_records:
        print(f'    {r["RegionName"]}: count={r["count"]}, weight={r["weight"]}')


if __name__ == '__main__':
    main()
