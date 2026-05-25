"""
04-build-site.py — Build the static website data from curated reference areas.

Reads all curated GeoPackage files from data/{version}/in/reference-areas/,
extracts answer features from the reef dataset, computes derived fields,
and outputs JSON data files for the web application.

Usage:
    python 04-build-site.py
"""

import glob
import json
import math
import os
import shutil
import warnings

import geopandas as gpd
import pandas as pd
from tqdm import tqdm

from config import DATA_PATH, IN_3P_PATH, AUS_FEATURES_VERSION, REPO_ROOT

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
REFERENCE_AREAS_TUTORIAL_DIR = f'{DATA_PATH}/in/reference-areas-tutorial'
REFERENCE_AREAS_TEST_DIR = f'{DATA_PATH}/in/reference-areas-test'
OUTPUT_DIR = os.path.join(REPO_ROOT, 'docs/data')
WORKING_DIR = os.path.join(REPO_ROOT, 'working')

# KeyConcepts vocabulary
KEY_CONCEPTS = [
    'coral-rocky-boundary', 'reef-flat-division', 'high-intertidal',
    'macrotidal', 'fringing', 'isolated', 'oceanic',
    'limestone-coral-ambiguity', 'paleo-coast', 'sand-bank',
    'turbid-water', 'deep-feature', 'drowned-reef', 'grazing-halo',
    'cay-present', 'multiple-types', 'low-relief', 'no-reef-present',
]


# ---------------------------------------------------------------------------
# Load curated data
# ---------------------------------------------------------------------------
def load_curated_areas_from_dir(directory, pool_tag=None):
    """Load curated GeoPackage files from a single directory. Returns
    (areas, annotations, edge_lines, bpp) DataFrames, plus a dict mapping
    RA_ID to source file."""
    pattern = os.path.join(directory, '*-areas.gpkg')
    files = sorted(glob.glob(pattern))
    if not files:
        print(f'  No curated area files found in {directory}')
        return gpd.GeoDataFrame(), gpd.GeoDataFrame(), gpd.GeoDataFrame(), gpd.GeoDataFrame(), {}

    all_areas = []
    all_annotations = []
    all_edge_lines = []
    all_bpp = []
    ra_source_files = {}

    for f in files:
        print(f'  Reading {os.path.basename(f)}')
        areas = gpd.read_file(f, layer='reference_areas')
        all_areas.append(areas)
        for _, row in areas.iterrows():
            ra_source_files[row['RA_ID']] = f

        for layer, target in [('annotation_points', all_annotations),
                              ('edge_accuracy_lines', all_edge_lines),
                              ('boundary_placement_points', all_bpp)]:
            try:
                lyr = gpd.read_file(f, layer=layer)
                if not lyr.empty:
                    target.append(lyr)
            except Exception:
                pass

    areas = pd.concat(all_areas, ignore_index=True) if all_areas else gpd.GeoDataFrame()
    annotations = pd.concat(all_annotations, ignore_index=True) if all_annotations else gpd.GeoDataFrame()
    edge_lines = pd.concat(all_edge_lines, ignore_index=True) if all_edge_lines else gpd.GeoDataFrame()
    bpp = pd.concat(all_bpp, ignore_index=True) if all_bpp else gpd.GeoDataFrame()

    # Filter to Enabled = True
    if 'Enabled' in areas.columns:
        areas = areas[areas['Enabled'].astype(bool)].reset_index(drop=True)

    # Tag with pool
    if pool_tag and not areas.empty:
        areas['Pool'] = pool_tag

    print(f'  {len(areas)} enabled reference areas from {directory}')
    return areas, annotations, edge_lines, bpp, ra_source_files


def load_curated_areas():
    """Load curated areas from both tutorial and test directories.
    Returns combined (areas, annotations, edge_lines, bpp) DataFrames,
    plus a dict mapping RA_ID to source file."""
    t_areas, t_ann, t_el, t_bpp, t_src = load_curated_areas_from_dir(
        REFERENCE_AREAS_TUTORIAL_DIR, pool_tag='tutorial')
    x_areas, x_ann, x_el, x_bpp, x_src = load_curated_areas_from_dir(
        REFERENCE_AREAS_TEST_DIR, pool_tag='test')

    all_frames = [df for df in [t_areas, x_areas] if not df.empty]
    areas = pd.concat(all_frames, ignore_index=True) if all_frames else gpd.GeoDataFrame()

    ann_frames = [df for df in [t_ann, x_ann] if not df.empty]
    annotations = pd.concat(ann_frames, ignore_index=True) if ann_frames else gpd.GeoDataFrame()

    el_frames = [df for df in [t_el, x_el] if not df.empty]
    edge_lines = pd.concat(el_frames, ignore_index=True) if el_frames else gpd.GeoDataFrame()

    bpp_frames = [df for df in [t_bpp, x_bpp] if not df.empty]
    bpp = pd.concat(bpp_frames, ignore_index=True) if bpp_frames else gpd.GeoDataFrame()

    ra_source_files = {**t_src, **x_src}

    if areas.empty:
        print('No enabled reference areas found in either directory.')
        return None, None, None, None, {}

    print(f'  {len(areas)} total enabled reference areas')
    return areas, annotations, edge_lines, bpp, ra_source_files


# ---------------------------------------------------------------------------
# Answer feature extraction
# ---------------------------------------------------------------------------
def extract_answer_features(areas, reefs):
    """Extract reef features whose centroids fall within each reference area
    bounding box. Returns a GeoDataFrame with RA_ID, FeatIdx and all original
    attributes."""
    all_features = []

    for _, area in tqdm(areas.iterrows(), total=len(areas),
                        desc='Extracting answer features'):
        ra_id = area['RA_ID']
        bbox = area.geometry

        possible_idx = reefs.sindex.query(bbox, predicate='intersects')
        if len(possible_idx) == 0:
            continue

        candidates = reefs.iloc[possible_idx].copy()
        # Use geometry intersection, not centroid containment. Centroid
        # containment misses features whose centroid falls outside the
        # (offset) bounding box even though the polygon overlaps it.
        inside = candidates[candidates.geometry.intersects(bbox)].copy()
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
# JSON output
# ---------------------------------------------------------------------------
def gdf_to_geojson_dict(gdf):
    """Convert a GeoDataFrame to a GeoJSON-compatible dict, handling NaN."""
    if gdf.empty:
        return {'type': 'FeatureCollection', 'features': []}
    raw = json.loads(gdf.to_json())
    return raw


def write_json_output(areas, answer_features, annotations, edge_lines, all_bpp):
    """Write all JSON data files to dist/data/."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    # reference-areas.json — GeoJSON FeatureCollection with bbox polygons
    ra_gdf = areas.copy()
    # Add bbox as a property (list) while keeping the polygon geometry
    ra_gdf['bbox'] = ra_gdf.geometry.apply(lambda g: list(g.bounds))
    # Precompute HasEdgeAcc: True if any answer feature within this
    # reference area has EdgeAcc_m populated. Used for EAE eligibility.
    # (Previously required curated edge_accuracy_lines; simplified to use
    # EdgeAcc_m from the reef mapping directly. The edge_accuracy_lines
    # infrastructure is retained for future detailed mode.)
    if not answer_features.empty and 'EdgeAcc_m' in answer_features.columns:
        ra_ids_with_edge_acc = set(
            answer_features.loc[
                answer_features['EdgeAcc_m'].notna(), 'RA_ID'
            ].unique()
        )
        ra_gdf['HasEdgeAcc'] = ra_gdf['RA_ID'].isin(ra_ids_with_edge_acc)
    else:
        ra_gdf['HasEdgeAcc'] = False
    # HasEdgeLines retained for future use when curated lines are available.
    if not edge_lines.empty and 'PrimaryFID' in edge_lines.columns:
        fids_with_lines = set(edge_lines['PrimaryFID'].dropna().astype(int))
        ra_gdf['HasEdgeLines'] = ra_gdf['PrimaryFID'].apply(
            lambda v: int(v) in fids_with_lines if pd.notna(v) else False)
    else:
        ra_gdf['HasEdgeLines'] = False
    # Select columns for JSON output. IsCombination and LandFrac are used
    # only during candidate generation and curation and are not needed by
    # the web application.
    ra_cols = ['RA_ID', 'Difficulty', 'Commentary', 'KeyConcept',
               'NumFeatures', 'RegionID', 'RegionName', 'IsNoReef',
               'HasEdgeAcc', 'HasEdgeLines', 'bbox', 'geometry']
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
    if 'HasEdgeLines' in ra_out.columns:
        ra_out['HasEdgeLines'] = ra_out['HasEdgeLines'].astype(bool)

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

    # edge-accuracy-lines.json
    geojson = gdf_to_geojson_dict(edge_lines)
    with open(os.path.join(OUTPUT_DIR, 'edge-accuracy-lines.json'), 'w') as f:
        json.dump(geojson, f)
    print(f'  edge-accuracy-lines.json: {len(geojson.get("features", []))} lines')

    # boundary-placement-points.json
    geojson = gdf_to_geojson_dict(all_bpp)
    with open(os.path.join(OUTPUT_DIR, 'boundary-placement-points.json'), 'w') as f:
        json.dump(geojson, f)
    print(f'  boundary-placement-points.json: {len(geojson.get("features", []))} points')


# ---------------------------------------------------------------------------
# Eligible types computation and pool JSON export
# ---------------------------------------------------------------------------
def compute_eligible_types(ra_id, areas, answer_features, edge_lines, bpp):
    """Compute which question types a location is eligible for."""
    area = areas[areas['RA_ID'] == ra_id].iloc[0]
    is_no_reef = bool(area.get('IsNoReef', False))
    num_features = int(area.get('NumFeatures', 0))

    eligible = []

    # SAR: NumFeatures 0 to 10 (includes no-reef)
    if 0 <= num_features <= 10:
        eligible.append('SAR')

    # L2: NumFeatures 1 to 3, not no-reef
    if not is_no_reef and 1 <= num_features <= 3:
        eligible.append('L2')

    # L3: NumFeatures >= 1, not no-reef
    if not is_no_reef and num_features >= 1:
        eligible.append('L3')

    # BPP: Any answer feature has EdgeAcc_m populated, not no-reef
    if not is_no_reef and not answer_features.empty:
        ra_features = answer_features[answer_features['RA_ID'] == ra_id]
        if 'EdgeAcc_m' in ra_features.columns:
            has_edge_acc = ra_features['EdgeAcc_m'].notna().any()
            if has_edge_acc:
                eligible.append('BPP')

    # EAE: any answer feature has EdgeAcc_m populated, not no-reef.
    # (Simplified mode: uses EdgeAcc_m from the reef mapping directly.
    # To restore the original mode requiring curated edge_accuracy_lines,
    # replace this block with a PrimaryFID match against edge_lines.)
    if not is_no_reef and not answer_features.empty:
        ra_features = answer_features[answer_features['RA_ID'] == ra_id]
        if 'EdgeAcc_m' in ra_features.columns:
            if ra_features['EdgeAcc_m'].notna().any():
                eligible.append('EAE')

    return eligible


def write_pool_json(areas, answer_features, edge_lines, bpp, pool_tag):
    """Write a pool JSON file for the given pool tag (tutorial or test)."""
    pool_areas = areas[areas['Pool'] == pool_tag] if 'Pool' in areas.columns else areas

    pool_entries = []
    if pool_areas.empty:
        # Write an empty array so the web app gets a 200 instead of 404.
        os.makedirs(OUTPUT_DIR, exist_ok=True)
        out_path = os.path.join(OUTPUT_DIR, f'{pool_tag}-pool.json')
        with open(out_path, 'w') as f:
            json.dump(pool_entries, f)
        print(f'  {pool_tag}-pool.json: 0 locations (empty pool)')
        return
    for _, area in pool_areas.iterrows():
        ra_id = area['RA_ID']
        eligible = compute_eligible_types(ra_id, areas, answer_features, edge_lines, bpp)
        entry = {
            'id': ra_id,
            'difficulty': area.get('Difficulty', 'Medium'),
            'keyConcept': area.get('KeyConcept', ''),
            'eligibleTypes': eligible,
        }
        pool_entries.append(entry)

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    out_path = os.path.join(OUTPUT_DIR, f'{pool_tag}-pool.json')
    with open(out_path, 'w') as f:
        json.dump(pool_entries, f, indent=2)
    print(f'  {pool_tag}-pool.json: {len(pool_entries)} locations')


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

    print('Loading curated reference areas...')
    areas, annotations, edge_lines, bpp, ra_source_files = \
        load_curated_areas()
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

    # Filter boundary placement points, annotations and edge lines to
    # enabled areas only. BPP are generated by 02-select-training-candidates.py
    # and only exported here (not generated).
    enabled_ra_ids = set(areas['RA_ID'])
    if not bpp.empty and 'RA_ID' in bpp.columns:
        bpp = bpp[bpp['RA_ID'].isin(enabled_ra_ids)]
    # Only export BPP for FeatIdx 0 (primary feature per RA).
    if not bpp.empty and 'FeatIdx' in bpp.columns:
        bpp = bpp[bpp['FeatIdx'] == 0]
    if not annotations.empty and 'RA_ID' in annotations.columns:
        annotations = annotations[annotations['RA_ID'].isin(enabled_ra_ids)]
    if not edge_lines.empty and 'PrimaryFID' in edge_lines.columns:
        enabled_primary_fids = set(
            areas['PrimaryFID'].dropna().astype(int))
        edge_lines = edge_lines[
            edge_lines['PrimaryFID'].isin(enabled_primary_fids)]
        # Resolve PrimaryFID → RA_ID so the web app can look up by RA_ID.
        fid_to_ra = dict(zip(
            areas['PrimaryFID'].dropna().astype(int),
            areas.loc[areas['PrimaryFID'].notna(), 'RA_ID']))
        edge_lines = edge_lines.copy()
        edge_lines['RA_ID'] = edge_lines['PrimaryFID'].map(fid_to_ra)

    print(f'  {len(bpp)} boundary placement points for enabled areas')

    # Write JSON output
    print('\nWriting JSON output...')
    write_json_output(areas, answer_features, annotations, edge_lines, bpp)

    # Write pool JSON files
    print('\nWriting pool JSON files...')
    write_pool_json(areas, answer_features, edge_lines, bpp, 'tutorial')
    write_pool_json(areas, answer_features, edge_lines, bpp, 'test')

    # Write KeyConcepts CSV
    os.makedirs(WORKING_DIR, exist_ok=True)
    csv_path = os.path.join(WORKING_DIR, 'key-concepts.csv')
    pd.DataFrame({'KeyConcept': KEY_CONCEPTS}).to_csv(csv_path, index=False)
    print(f'  KeyConcepts CSV: {csv_path}')

    # Export geo-media videos
    print('\nExporting geo-media videos...')
    export_geo_media_videos()

    # Copy media assets (e.g. hero banner) to docs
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

    # Copy .nojekyll from src/ to docs/
    nojekyll_src = os.path.join('src', '.nojekyll')
    nojekyll_dst = os.path.join(OUTPUT_DIR, '..', '.nojekyll')
    if os.path.isfile(nojekyll_src):
        shutil.copy2(nojekyll_src, nojekyll_dst)
        print(f'  Copied .nojekyll')

    print('\nBuild complete.')


if __name__ == '__main__':
    main()
