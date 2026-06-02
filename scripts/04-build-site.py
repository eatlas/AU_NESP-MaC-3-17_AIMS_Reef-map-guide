"""
04-build-site.py — Build the static website data from batch allocations.

Reads the batch-allocations.gpkg produced by 03-oneoff-allocate-reefids-to-batches.py,
extracts answer features from the reef dataset, computes derived fields,
and outputs JSON data files for the web application.

Usage:
    python 04-build-site.py
"""

import json
import hashlib
import math
import os
import random
import shutil
import warnings

import geopandas as gpd
import pandas as pd
from tqdm import tqdm

from config import (DATA_PATH, IN_3P_PATH, AUS_FEATURES_VERSION, REPO_ROOT,
                    BATCH_ALLOCATIONS_FILE)

# Suppress geopandas warnings about geographic CRS for .centroid and .area.
warnings.filterwarnings(
    'ignore', message='.*Geometry is in a geographic CRS.*')
# Suppress pyogrio winding order warnings from the reef shapefile.
warnings.filterwarnings(
    'ignore', message='.*invalid winding order.*')

# ---------------------------------------------------------------------------
# File paths
# ---------------------------------------------------------------------------
REEF_FILE = (
    f'{IN_3P_PATH}/Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}/full-classes/'
    f'AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}.shp'
)
GEO_MEDIA_FILE = (
    f'{IN_3P_PATH}/Geo-media/'
    f'AU_AIMS_NESP-3-17_Reef-map-geo-media.shp'
)
STRAT_REGIONS_FILE = os.path.join(
    DATA_PATH, 'in/Strat-regions/Aus-Features-statification-regions.shp')
OUTPUT_DIR = os.path.join(REPO_ROOT, 'docs/data')
JS_OUTPUT_DIR = os.path.join(REPO_ROOT, 'docs/js')

# L3 to L2 mapping table (must match scoring.ts L3_TO_L2)
L3_TO_L2 = {
    'Coral Reef': 'Coral Reef',
    'Coral Reef Bank': 'Coral Reef',
    'Coral Reef Flat': 'Coral Reef',
    'High Intertidal Coral Reef': 'Coral Reef',
    'Oceanic Lagoon Patch Coral Reef': 'Coral Reef',
    'Oceanic Rim Coral Reef': 'Coral Reef',
    'Oceanic Flow Coral Reef': 'Coral Reef',
    'Oceanic Platform Coral Reef': 'Coral Reef',
    'Oceanic Lagoon Coral Reef': 'Coral Reef',
    'Seagrass on Coral Reef': 'Coral Reef',
    'Rocky Reef': 'Rocky Reef',
    'Limestone Reef': 'Rocky Reef',
    'Sandy Limestone Pavement': 'Rocky Reef',
    'Low Relief Rocky Reef': 'Rocky Reef',
    'Paleo Coast Rocky Reef': 'Rocky Reef',
    'Intertidal Sediment': 'Sediment',
    'Sand Bank': 'Sediment',
    'Non-reef Bank': 'Sediment',
    'Seagrass on Sediment': 'Sediment',
    'Oceanic vegetated sediments': 'Sediment',
    'Oceanic Platform': 'Sediment',
    'High Intertidal Sediment Reef': 'Sediment Reef',
    'Stromatolite Reef': 'Microbial Reef',
    'Vegetated Cay': 'Reef Island',
    'Unvegetated Cay': 'Reef Island',
    'Island': 'Terrestrial Island',
    'Mainland': 'Terrestrial Island',
    'Man Made': 'Other',
    'Unknown': 'Other',
}

# Valid L2 categories for L2 question eligibility
VALID_L2_CATEGORIES = {'Coral Reef', 'Rocky Reef', 'Sediment'}


# ---------------------------------------------------------------------------
# Load batch allocations
# ---------------------------------------------------------------------------
def load_batch_allocations():
    """Load the batch-allocations.gpkg layers. Returns (areas, bpp, annotations)."""
    if not os.path.exists(BATCH_ALLOCATIONS_FILE):
        print(f'ERROR: Batch allocations file not found: {BATCH_ALLOCATIONS_FILE}')
        print('  Run 03-oneoff-allocate-reefids-to-batches.py first.')
        return None, None, None

    print(f'  Reading {os.path.basename(BATCH_ALLOCATIONS_FILE)}')
    areas = gpd.read_file(BATCH_ALLOCATIONS_FILE, layer='reference_areas')

    try:
        bpp = gpd.read_file(BATCH_ALLOCATIONS_FILE, layer='boundary_placement_points')
    except Exception:
        bpp = gpd.GeoDataFrame()

    try:
        annotations = gpd.read_file(BATCH_ALLOCATIONS_FILE, layer='annotation_points')
    except Exception:
        annotations = gpd.GeoDataFrame()

    # Filter to Enabled = 1
    if 'Enabled' in areas.columns:
        areas = areas[areas['Enabled'].astype(bool)].reset_index(drop=True)

    print(f'  {len(areas)} enabled reference areas')
    return areas, bpp, annotations


# ---------------------------------------------------------------------------
# Answer feature extraction
# ---------------------------------------------------------------------------
def extract_answer_features(areas, reefs):
    """Extract reef features whose geometries intersect each reference area
    bounding box. Returns a GeoDataFrame with RA_ID, FeatIdx and all original
    attributes.

    For validation reference areas (Pool='validation'), only the primary
    feature (matching ReefID) is included to reduce data size.
    """
    all_features = []

    for _, area in tqdm(areas.iterrows(), total=len(areas),
                        desc='Extracting answer features'):
        ra_id = area['RA_ID']
        bbox = area.geometry
        pool = area.get('Pool', '')
        primary_reef_id = area.get('ReefID', '')

        possible_idx = reefs.sindex.query(bbox, predicate='intersects')
        if len(possible_idx) == 0:
            continue

        candidates = reefs.iloc[possible_idx].copy()
        inside = candidates[candidates.geometry.intersects(bbox)].copy()
        if inside.empty:
            continue

        # For validation RAs, keep only the primary feature
        if pool == 'validation' and primary_reef_id:
            inside = inside[inside['ReefID'] == primary_reef_id].copy()
            if inside.empty:
                continue

        # Sort by area descending (largest first)
        inside['_area'] = inside.geometry.area
        inside = inside.sort_values('_area', ascending=False).reset_index(drop=True)
        inside['RA_ID'] = ra_id
        inside['FeatIdx'] = range(len(inside))

        # Effective width
        if 'Area_km2' in inside.columns:
            inside['EffWidth_m'] = inside['Area_km2'].apply(
                lambda a: 2 * math.sqrt(max(a, 0) * 1e6 / math.pi)
                if pd.notna(a) else None)

        inside = inside.drop(columns=['_area'])
        all_features.append(inside)

    if all_features:
        return gpd.GeoDataFrame(
            pd.concat(all_features, ignore_index=True), crs='EPSG:4326')
    return gpd.GeoDataFrame()


# ---------------------------------------------------------------------------
# L2 eligibility validation
# ---------------------------------------------------------------------------
def validate_l2_eligibility(areas, answer_features):
    """Check that L2-assigned reference areas still satisfy the L2 constraint.
    Returns a set of RA_IDs that fail validation."""
    failed = set()
    l2_areas = areas[areas['QType'] == 'L2'] if 'QType' in areas.columns else pd.DataFrame()

    for _, area in l2_areas.iterrows():
        ra_id = area['RA_ID']
        if answer_features.empty:
            failed.add(ra_id)
            continue
        ra_features = answer_features[answer_features['RA_ID'] == ra_id]
        if ra_features.empty:
            failed.add(ra_id)
            continue
        for _, feat in ra_features.iterrows():
            l3 = feat.get('RB_Type_L3', '')
            l2 = L3_TO_L2.get(l3, 'Other')
            if l2 not in VALID_L2_CATEGORIES:
                failed.add(ra_id)
                break

    return failed


# ---------------------------------------------------------------------------
# JSON output
# ---------------------------------------------------------------------------
def gdf_to_geojson_dict(gdf, precision=7):
    """Convert a GeoDataFrame to a GeoJSON-compatible dict, handling NaN.

    Coordinates are rounded to *precision* decimal places (7 ≈ 1 cm).
    """
    if gdf.empty:
        return {'type': 'FeatureCollection', 'features': []}
    raw = json.loads(gdf.to_json())
    if precision is not None:
        for feat in raw.get('features', []):
            geom = feat.get('geometry')
            if geom:
                geom['coordinates'] = _round_coords(
                    geom['coordinates'], precision)
    return raw


def _round_coords(coords, precision):
    """Recursively round coordinate arrays to *precision* decimal places."""
    if isinstance(coords, (int, float)):
        return round(coords, precision)
    return [_round_coords(c, precision) for c in coords]


def write_json_output(areas, answer_features, annotations, all_bpp):
    """Write all JSON data files to docs/data/."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    # reference-areas.json — GeoJSON FeatureCollection with bbox polygons
    ra_gdf = areas.copy()
    ra_gdf['bbox'] = ra_gdf.geometry.apply(lambda g: list(g.bounds))

    # Derive IsNoReef from empty ReefID
    ra_gdf['IsNoReef'] = ra_gdf['ReefID'].apply(
        lambda v: not v or (pd.isna(v) if not isinstance(v, str) else False))

    # Derive RegionName/RegionID by spatial join to stratification regions
    if os.path.exists(STRAT_REGIONS_FILE):
        regions = gpd.read_file(STRAT_REGIONS_FILE)
        if regions.crs and regions.crs.to_epsg() != 4326:
            regions = regions.to_crs('EPSG:4326')
        centroids = ra_gdf.copy()
        centroids['geometry'] = centroids.geometry.centroid
        joined = gpd.sjoin(
            centroids[['RA_ID', 'geometry']],
            regions[['RegionID', 'RegionName', 'geometry']],
            how='left', predicate='within')
        joined = joined.drop_duplicates(subset=['RA_ID'], keep='first')
        ra_gdf = ra_gdf.merge(
            joined[['RA_ID', 'RegionID', 'RegionName']],
            on='RA_ID', how='left')
    else:
        ra_gdf['RegionID'] = None
        ra_gdf['RegionName'] = ''

    # HasEdgeAcc: True if any answer feature within this RA has EdgeAcc_m
    if not answer_features.empty and 'EdgeAcc_m' in answer_features.columns:
        ra_ids_with_edge_acc = set(
            answer_features.loc[
                answer_features['EdgeAcc_m'].notna(), 'RA_ID'
            ].unique()
        )
        ra_gdf['HasEdgeAcc'] = ra_gdf['RA_ID'].isin(ra_ids_with_edge_acc)
    else:
        ra_gdf['HasEdgeAcc'] = False

    # Select columns for JSON output
    ra_cols = ['RA_ID', 'Difficulty', 'Commentary', 'NumFeatures',
               'RegionID', 'RegionName', 'IsNoReef', 'HasEdgeAcc',
               'Pool', 'ReefID', 'bbox', 'geometry']
    ra_out = ra_gdf[[c for c in ra_cols if c in ra_gdf.columns]].copy()

    # Clean types for JSON serialisation
    if 'NumFeatures' in ra_out.columns:
        ra_out['NumFeatures'] = ra_out['NumFeatures'].fillna(0).astype(int)
    if 'RegionID' in ra_out.columns:
        ra_out['RegionID'] = ra_out['RegionID'].apply(
            lambda v: int(v) if pd.notna(v) else None)
    if 'IsNoReef' in ra_out.columns:
        ra_out['IsNoReef'] = ra_out['IsNoReef'].astype(bool)
    if 'HasEdgeAcc' in ra_out.columns:
        ra_out['HasEdgeAcc'] = ra_out['HasEdgeAcc'].astype(bool)

    geojson = gdf_to_geojson_dict(ra_out)
    with open(os.path.join(OUTPUT_DIR, 'reference-areas.json'), 'w') as f:
        json.dump(geojson, f, indent=2)
    print(f'  reference-areas.json: {len(geojson.get("features", []))} areas')

    # answer-features.json — GeoJSON FeatureCollection
    geojson = gdf_to_geojson_dict(answer_features)
    with open(os.path.join(OUTPUT_DIR, 'answer-features.json'), 'w') as f:
        json.dump(geojson, f)
    n_feat = len(geojson.get('features', []))
    print(f'  answer-features.json: {n_feat} features')

    # annotation-points.json
    geojson = gdf_to_geojson_dict(annotations)
    with open(os.path.join(OUTPUT_DIR, 'annotation-points.json'), 'w') as f:
        json.dump(geojson, f)
    print(f'  annotation-points.json: {len(geojson.get("features", []))} points')

    # boundary-placement-points.json
    geojson = gdf_to_geojson_dict(all_bpp)
    with open(os.path.join(OUTPUT_DIR, 'boundary-placement-points.json'), 'w') as f:
        json.dump(geojson, f)
    print(f'  boundary-placement-points.json: {len(geojson.get("features", []))} points')


# ---------------------------------------------------------------------------
# Batch JSON export
# ---------------------------------------------------------------------------
def write_batch_json(areas, l2_failed_ids):
    """Generate batch JSON files for each pool (test, tutorial, validation)."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    pool_file_map = {
        'test': 'test-batches.json',
        'tutorial': 'tutorial-batches.json',
        'validation': 'validation-batches.json',
    }

    for pool_name, filename in pool_file_map.items():
        pool_areas = areas[areas['Pool'] == pool_name] if 'Pool' in areas.columns else pd.DataFrame()
        if pool_areas.empty:
            with open(os.path.join(OUTPUT_DIR, filename), 'w') as f:
                json.dump([], f)
            print(f'  {filename}: 0 batches (empty pool)')
            continue

        # Disable L2 RAs that failed validation
        if l2_failed_ids:
            mask = pool_areas['RA_ID'].isin(l2_failed_ids)
            if mask.any():
                print(f'  WARNING: Disabling {mask.sum()} L2 RAs in {pool_name} pool '
                      f'that no longer satisfy L2 eligibility.')
                pool_areas = pool_areas[~mask].reset_index(drop=True)

        # Group by Batch
        batches = []
        for batch_num, group in pool_areas.groupby('Batch'):
            # Determine difficulty from first row
            difficulty = group.iloc[0].get('Difficulty', 'mixed')

            # Build question list ordered by QType then seq
            type_order = ['SAR', 'L2', 'L3', 'BPP', 'EAE', 'VAL']
            questions = []
            for qtype in type_order:
                type_group = group[group['QType'] == qtype] if 'QType' in group.columns else pd.DataFrame()
                type_questions = []
                for _, row in type_group.iterrows():
                    type_questions.append({
                        'RA_ID': row['RA_ID'],
                        'questionType': row['QType'],
                        'ReefID': row.get('ReefID', ''),
                    })

                # Shuffle SAR question order deterministically per pool+batch
                # so no-reef locations do not always appear in the same position.
                if qtype == 'SAR' and type_questions:
                    seed_str = f'{pool_name}-{int(batch_num)}-SAR'
                    seed_val = int(hashlib.sha256(seed_str.encode('utf-8')).hexdigest()[:16], 16)
                    rng = random.Random(seed_val)
                    rng.shuffle(type_questions)

                questions.extend(type_questions)

            batches.append({
                'batchNumber': int(batch_num),
                'difficulty': difficulty,
                'questions': questions,
            })

        # Sort batches by number
        batches.sort(key=lambda b: b['batchNumber'])

        out_path = os.path.join(OUTPUT_DIR, filename)
        with open(out_path, 'w') as f:
            json.dump(batches, f, indent=2)
        total_q = sum(len(b['questions']) for b in batches)
        print(f'  {filename}: {len(batches)} batches, {total_q} questions')


# ---------------------------------------------------------------------------
# Version JS generation
# ---------------------------------------------------------------------------
def write_version_js():
    """Read version from package.json and write docs/js/version.js."""
    package_path = os.path.join(REPO_ROOT, 'package.json')
    version = 'dev'
    if os.path.exists(package_path):
        with open(package_path) as f:
            pkg = json.load(f)
            version = pkg.get('version', 'dev')

    os.makedirs(JS_OUTPUT_DIR, exist_ok=True)
    out_path = os.path.join(JS_OUTPUT_DIR, 'version.js')
    with open(out_path, 'w') as f:
        f.write(f'const APP_VERSION = "{version}";\n')
    print(f'  version.js: {version}')


# ---------------------------------------------------------------------------
# Geo-media video export
# ---------------------------------------------------------------------------
def export_geo_media_videos():
    """Export geo-media videos filtered to HabitatRef=1, MediaType=Video."""
    if not os.path.exists(GEO_MEDIA_FILE):
        print(f'  Geo-media file not found: {GEO_MEDIA_FILE}')
        print('  Skipping video export. Run 01a-download-input-data.py first.')
        return

    gm = gpd.read_file(GEO_MEDIA_FILE)
    if gm.crs and gm.crs.to_epsg() != 4326:
        gm = gm.to_crs('EPSG:4326')

    # Filter to habitat reference videos
    filtered = gm.copy()
    if 'HabitatMap' in filtered.columns:
        filtered = filtered[filtered['HabitatMap'] == 1]
    if 'MediaType' in filtered.columns:
        filtered = filtered[filtered['MediaType'] == 'Video']

    if filtered.empty:
        print('  No matching geo-media videos found.')
        return

    # Select relevant columns
    keep_cols = ['RegionName', 'URL', 'Notes', 'Highlight', 'Author', 'geometry']
    keep_cols = [c for c in keep_cols if c in filtered.columns]
    filtered = filtered[keep_cols].copy()

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    geojson = gdf_to_geojson_dict(filtered)
    out_path = os.path.join(OUTPUT_DIR, 'geo-media-videos.json')
    with open(out_path, 'w') as f:
        json.dump(geojson, f, indent=2)
    print(f'  geo-media-videos.json: {len(geojson.get("features", []))} videos')


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    print('Loading reef dataset...')
    reefs = gpd.read_file(REEF_FILE)
    if reefs.crs.to_epsg() != 4326:
        print(f'  Reprojecting from {reefs.crs} to EPSG:4326')
        reefs = reefs.to_crs('EPSG:4326')
    # Exclude Oceanic Platform features (Coral Sea atoll platforms that
    # underlie coral reefs as cutouts — not suitable as question features)
    n_before = len(reefs)
    reefs = reefs[reefs['RB_Type_L3'] != 'Oceanic Platform'].copy()
    reefs = reefs.reset_index(drop=True)
    print(f'  {n_before - len(reefs)} Oceanic Platform features removed, {len(reefs)} remaining')

    print('Loading batch allocations...')
    areas, bpp, annotations = load_batch_allocations()
    if areas is None or areas.empty:
        print('No enabled reference areas found. Exiting.')
        return

    # Extract answer features
    print('\nExtracting answer features...')
    answer_features = extract_answer_features(areas, reefs)
    print(f'  {len(answer_features)} answer features extracted')

    # Recompute NumFeatures from current reef data
    for idx, area in areas.iterrows():
        ra_id = area['RA_ID']
        n = len(answer_features[answer_features['RA_ID'] == ra_id]) \
            if not answer_features.empty else 0
        areas.at[idx, 'NumFeatures'] = n

    # Filter BPP to enabled areas, FeatIdx 0 only
    enabled_ra_ids = set(areas['RA_ID'])
    if not bpp.empty and 'RA_ID' in bpp.columns:
        bpp = bpp[bpp['RA_ID'].isin(enabled_ra_ids)]
    if not bpp.empty and 'FeatIdx' in bpp.columns:
        bpp = bpp[bpp['FeatIdx'] == 0]
    if not annotations.empty and 'RA_ID' in annotations.columns:
        annotations = annotations[annotations['RA_ID'].isin(enabled_ra_ids)]

    print(f'  {len(bpp)} boundary placement points for enabled areas')

    # Validate L2 eligibility
    print('\nValidating L2 eligibility...')
    l2_failed = validate_l2_eligibility(areas, answer_features)
    if l2_failed:
        print(f'  WARNING: {len(l2_failed)} L2 reference areas failed eligibility check:')
        for ra_id in sorted(l2_failed):
            print(f'    {ra_id}')

    # Write JSON output
    print('\nWriting JSON output...')
    write_json_output(areas, answer_features, annotations, bpp)

    # Write batch JSON files
    print('\nWriting batch JSON files...')
    write_batch_json(areas, l2_failed)

    # Write version.js
    print('\nWriting version.js...')
    write_version_js()

    # Export geo-media videos
    print('\nExporting geo-media videos...')
    export_geo_media_videos()

    # Copy media assets to docs
    media_src_dir = os.path.join(DATA_PATH, 'media')
    media_dst_dir = os.path.join(OUTPUT_DIR, '..', 'media')
    if os.path.isdir(media_src_dir):
        os.makedirs(media_dst_dir, exist_ok=True)
        for fname in os.listdir(media_src_dir):
            src = os.path.join(media_src_dir, fname)
            dst = os.path.join(media_dst_dir, fname)
            if os.path.isfile(src):
                shutil.copy2(src, dst)
                print(f'  Copied media: {fname}')
    else:
        print(f'  No media directory found at {media_src_dir}')

    # Copy index.html from src/ to docs/
    index_src = os.path.join('src', 'index.html')
    index_dst = os.path.join(OUTPUT_DIR, '..', 'index.html')
    if os.path.isfile(index_src):
        shutil.copy2(index_src, index_dst)
        print(f'  Copied {index_src} -> {index_dst}')
    else:
        print(f'  Warning: {index_src} not found')

    # Copy CSS from src/css/ to docs/css/
    css_src_dir = os.path.join('src', 'css')
    css_dst_dir = os.path.join(OUTPUT_DIR, '..', 'css')
    if os.path.isdir(css_src_dir):
        os.makedirs(css_dst_dir, exist_ok=True)
        for fname in os.listdir(css_src_dir):
            src = os.path.join(css_src_dir, fname)
            dst = os.path.join(css_dst_dir, fname)
            if os.path.isfile(src):
                shutil.copy2(src, dst)
                print(f'  Copied css: {fname}')

    print('\nBuild complete.')


if __name__ == '__main__':
    main()
