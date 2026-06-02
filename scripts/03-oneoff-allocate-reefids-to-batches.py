"""
03-oneoff-allocate-reefids-to-batches.py — Hash-based allocation of reef
features to training, test, and validation batches.

Assigns each reef feature to a pool (test, tutorial, validation) via
deterministic SHA-256 hashing, applies spatial weight filtering, computes
bounding boxes, assigns question types, classifies difficulty, generates
no-reef locations, files candidates into batches, and generates BPP spawn
points.

This script is run once. The output GeoPackage is committed and used by
the build script.

Usage:
    python 03-oneoff-allocate-reefids-to-batches.py
"""

import hashlib
import math
import os
import struct
import warnings

import fiona
import geopandas as gpd
import numpy as np
from pyproj import Geod
from shapely.geometry import Point, box
from shapely.geometry.polygon import orient as orient_polygon
from shapely.ops import unary_union
from tqdm import tqdm

from config import (
    DATA_PATH, IN_3P_PATH, AUS_FEATURES_VERSION, REPO_ROOT,
    BATCH_ALLOCATIONS_FILE,
)

warnings.filterwarnings(
    'ignore', message='.*Geometry is in a geographic CRS.*')

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
M_PER_DEG_LAT = 111_320
GEOD = Geod(ellps='WGS84')

# Pool thresholds (normalised hash in [0,1))
TEST_THRESHOLD = 0.10
TUTORIAL_THRESHOLD = 0.50
# p < 0.10 → test; 0.10 <= p < 0.50 → tutorial; p >= 0.50 → validation

# Bounding box
BOX_PAD_FACTOR = 1.6
MIN_BOX_DIMENSION_M = 1000
BOX_OFFSET_MIN = 0.30
BOX_OFFSET_MAX = 0.70

# No-reef
MAX_NOREEF_ATTEMPTS = 500
LAND_OVERLAP_LIMIT = 0.50

# Boundary placement spawn points
NUM_SPAWN_POINTS = 4
SPAWN_START_FRAC_MIN = 0.05
SPAWN_START_FRAC_MAX = 0.20
SPAWN_SPACING_FRAC = 1 / NUM_SPAWN_POINTS
SMALL_FEATURE_WIDTH_M = 200
SMALL_OFFSET_RANGE_M = (30, 200)
LARGE_OFFSET_RANGE_M = (60, 400)
ANGULAR_JITTER_DEG = 30
COAST_REJECTION_RETRIES = 2

# Confidence value → numeric mapping
CONF_MAP = {
    'Very high': 4, 'High': 3, 'Medium': 2,
    'Low': 1, 'Very Low': 0, 'LowHigh': 1,
}

# Batch dimensions
TEST_BATCHES = 10
TUTORIAL_EASY_BATCHES = 10
TUTORIAL_MIXED_BATCHES = 30
VALIDATION_BATCHES = 40

QUESTIONS_PER_TRAINING_BATCH = 44  # SAR:12, L2:8, L3:8, BPP:8, EAE:8
QUESTIONS_PER_VALIDATION_BATCH = 25

# Per training batch: SAR has 8 reef (4 enabled + 4 disabled) + 4 no-reef (1 enabled + 3 disabled)
SAR_REEF_PER_BATCH = 8
SAR_REEF_ENABLED = 4
SAR_NOREEF_PER_BATCH = 4
SAR_NOREEF_ENABLED = 1
L2_PER_BATCH = 8
L3_PER_BATCH = 8
BPP_PER_BATCH = 8
EAE_PER_BATCH = 8
ENABLED_PER_QTYPE = 5  # First 5 of each type enabled, rest are disabled spares

# L2-eligible L2 categories
L2_ELIGIBLE_CATEGORIES = {'Coral Reef', 'Rocky Reef', 'Sediment'}

# L3 → L2 mapping table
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

# Source dataset eligibility pattern
ELIGIBLE_DATASET_PREFIXES = ('NW-Aus-Features_', 'Aus-Trop-Reef-Features_', 'CS Features')

# File paths
REEF_FILE = (
    f'{IN_3P_PATH}/Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}/full-classes/'
    f'AU_NESP-MaC-3-17_AIMS_Aus-Trop-Reef-Features_{AUS_FEATURES_VERSION}.shp'
)
STRAT_FILE = f'{DATA_PATH}/in/Strat-regions/Aus-Features-statification-regions.shp'
COASTLINE_FILE = (
    f'{IN_3P_PATH}/Coastline_50k_2024/Simp/'
    'AU_NESP-MaC-3-17_AIMS_Aus-Coastline-50k_2024_V1-1_simp.shp'
)
SPATIAL_WEIGHTS_FILE = os.path.join(DATA_PATH, 'in', 'spatial-weights.json')
MASK_FILE = os.path.join(REPO_ROOT, 'working/no-reef-mask.gpkg')


# ---------------------------------------------------------------------------
# Hash utilities
# ---------------------------------------------------------------------------
def reef_id_hash(reef_id: str) -> float:
    """SHA-256 hash of ReefID normalised to [0, 1)."""
    h = hashlib.sha256(reef_id.encode('utf-8')).digest()
    val = struct.unpack('>Q', h[:8])[0]
    return val / (2**64)


def reef_id_rng(reef_id: str) -> np.random.Generator:
    """Deterministic RNG seeded from ReefID hash."""
    h = hashlib.sha256(reef_id.encode('utf-8')).digest()
    seed = struct.unpack('>Q', h[:8])[0] % (2**32)
    return np.random.default_rng(seed)


# ---------------------------------------------------------------------------
# Data loading
# ---------------------------------------------------------------------------
def load_datasets():
    """Load all input datasets."""
    import json

    print('Loading reef features...')
    reefs = gpd.read_file(REEF_FILE)
    if reefs.crs and reefs.crs.to_epsg() != 4326:
        reefs = reefs.to_crs('EPSG:4326')
    # Filter to valid ReefID
    reefs = reefs[reefs['ReefID'].notna() & (reefs['ReefID'] != '')].copy()
    reefs = reefs.reset_index(drop=True)
    print(f'  {len(reefs)} features with valid ReefID')
    # Exclude Oceanic Platform features (Coral Sea atoll platforms that
    # underlie coral reefs as cutouts — not suitable as question features)
    n_before = len(reefs)
    reefs = reefs[reefs['RB_Type_L3'] != 'Oceanic Platform'].copy()
    reefs = reefs.reset_index(drop=True)
    print(f'  {n_before - len(reefs)} Oceanic Platform features removed, {len(reefs)} remaining')

    print('Loading stratification regions...')
    regions = gpd.read_file(STRAT_FILE)
    if regions.crs and regions.crs.to_epsg() != 4326:
        regions = regions.to_crs('EPSG:4326')
    print(f'  {len(regions)} regions')

    print('Loading coastline...')
    coastline = gpd.read_file(COASTLINE_FILE)
    if coastline.crs and coastline.crs.to_epsg() != 4326:
        coastline = coastline.to_crs('EPSG:4326')
    print(f'  {len(coastline)} coastline features')

    print('Loading spatial weights...')
    with open(SPATIAL_WEIGHTS_FILE) as f:
        spatial_weights = json.load(f)
    weight_by_region = {
        r['RegionID']: r['weight'] for r in spatial_weights['regions']
    }
    print(f'  {len(weight_by_region)} regions, target={spatial_weights["target"]}')

    print('Loading no-reef mask...')
    mask_gdf = gpd.read_file(MASK_FILE)
    mask_geom = mask_gdf.geometry.union_all()
    print('  Loaded')

    return reefs, regions, coastline, weight_by_region, mask_geom


# ---------------------------------------------------------------------------
# Region assignment
# ---------------------------------------------------------------------------
def assign_regions(features, regions):
    """Assign each feature to a region by centroid spatial join."""
    centroids = features.copy()
    centroids['geometry'] = centroids.geometry.centroid
    joined = gpd.sjoin(
        centroids,
        regions[['RegionID', 'RegionName', 'geometry']],
        how='left', predicate='within')
    features = features.copy()
    features['RegionID'] = joined['RegionID'].values
    features['RegionName'] = joined['RegionName'].values
    n_unassigned = features['RegionID'].isna().sum()
    if n_unassigned > 0:
        print(f'  Warning: {n_unassigned} features not in any region (dropped)')
        features = features.dropna(subset=['RegionID']).reset_index(drop=True)
    features['RegionID'] = features['RegionID'].astype(int)
    return features


# ---------------------------------------------------------------------------
# Step 1: Hash partitioning
# ---------------------------------------------------------------------------
def partition_by_hash(reefs):
    """Assign each feature to a pool based on SHA-256 hash of ReefID."""
    hashes = reefs['ReefID'].apply(reef_id_hash)
    pools = []
    for h in hashes:
        if h < TEST_THRESHOLD:
            pools.append('test')
        elif h < TUTORIAL_THRESHOLD:
            pools.append('tutorial')
        else:
            pools.append('validation')
    reefs = reefs.copy()
    reefs['_hash'] = hashes
    reefs['Pool'] = pools
    print(f'  Hash partitioning: test={sum(1 for p in pools if p=="test")}, '
          f'tutorial={sum(1 for p in pools if p=="tutorial")}, '
          f'validation={sum(1 for p in pools if p=="validation")}')
    return reefs


# ---------------------------------------------------------------------------
# Step 2: Spatial weight filtering
# ---------------------------------------------------------------------------
def apply_spatial_weights(reefs, weight_by_region):
    """Filter features by spatial weight within their pool band."""
    retained = []
    for _, row in reefs.iterrows():
        region_id = int(row['RegionID'])
        weight = weight_by_region.get(region_id, 1.0)
        h = row['_hash']
        pool = row['Pool']

        # Rescale hash within pool band
        if pool == 'test':
            p_rescaled = h / TEST_THRESHOLD
        elif pool == 'tutorial':
            p_rescaled = (h - TEST_THRESHOLD) / (TUTORIAL_THRESHOLD - TEST_THRESHOLD)
        else:
            p_rescaled = (h - TUTORIAL_THRESHOLD) / (1.0 - TUTORIAL_THRESHOLD)

        retained.append(p_rescaled < weight)

    reefs = reefs.copy()
    reefs['_retained'] = retained
    n_retained = sum(retained)
    print(f'  Spatial weight filtering: {n_retained} retained of {len(reefs)}')
    return reefs


# ---------------------------------------------------------------------------
# Step 3: Bounding box computation
# ---------------------------------------------------------------------------
def m_to_deg_lon(m, lat_deg):
    return m / (M_PER_DEG_LAT * math.cos(math.radians(lat_deg)))


def m_to_deg_lat(m):
    return m / M_PER_DEG_LAT


def compute_bounding_box(feature_geom, rng):
    """Compute padded, randomly-offset bounding box."""
    fxmin, fymin, fxmax, fymax = feature_geom.bounds
    fcx = (fxmin + fxmax) / 2
    fcy = (fymin + fymax) / 2

    fw = fxmax - fxmin
    fh = fymax - fymin

    bw = fw * BOX_PAD_FACTOR
    bh = fh * BOX_PAD_FACTOR

    min_w = m_to_deg_lon(MIN_BOX_DIMENSION_M, fcy)
    min_h = m_to_deg_lat(MIN_BOX_DIMENSION_M)
    bw = max(bw, min_w)
    bh = max(bh, min_h)

    px = rng.uniform(BOX_OFFSET_MIN, BOX_OFFSET_MAX)
    py = rng.uniform(BOX_OFFSET_MIN, BOX_OFFSET_MAX)

    xmin = fcx - px * bw
    ymin = fcy - py * bh
    xmax = xmin + bw
    ymax = ymin + bh

    return box(xmin, ymin, xmax, ymax)


# ---------------------------------------------------------------------------
# Step 4: Progressive exclusion (not implemented inline — see main)
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Step 5: Question type assignment
# ---------------------------------------------------------------------------
def count_features_in_bbox(bbox_geom, all_features):
    """Count features intersecting the bounding box."""
    possible_idx = all_features.sindex.query(bbox_geom, predicate='intersects')
    if len(possible_idx) == 0:
        return 0
    candidates = all_features.iloc[possible_idx]
    return int(candidates.geometry.intersects(bbox_geom).sum())


def get_l3_types_in_bbox(bbox_geom, all_features):
    """Get set of L3 types for features intersecting bbox."""
    possible_idx = all_features.sindex.query(bbox_geom, predicate='intersects')
    if len(possible_idx) == 0:
        return set()
    candidates = all_features.iloc[possible_idx]
    inside = candidates[candidates.geometry.intersects(bbox_geom)]
    return set(inside['RB_Type_L3'].dropna().unique())


def is_l2_eligible(l3_types):
    """Check if all L3 types map to L2-eligible categories."""
    if not l3_types:
        return False
    for l3 in l3_types:
        l2 = L3_TO_L2.get(l3, 'Other')
        if l2 not in L2_ELIGIBLE_CATEGORIES:
            return False
    return True


def has_edge_accuracy(row):
    """Check if the feature has EdgeAcc_m data."""
    val = row.get('EdgeAcc_m')
    if val is None:
        return False
    if isinstance(val, float) and math.isnan(val):
        return False
    return True


# ---------------------------------------------------------------------------
# Step 6: Difficulty classification
# ---------------------------------------------------------------------------
def compute_difficulty(bbox_geom, all_features, num_features):
    """Auto-assign difficulty from confidence scores and feature count."""
    if num_features == 0:
        return 'Easy'

    possible_idx = all_features.sindex.query(bbox_geom, predicate='intersects')
    if len(possible_idx) == 0:
        return 'Easy'

    candidates = all_features.iloc[possible_idx]
    inside = candidates[candidates.geometry.intersects(bbox_geom)]

    conf_values = []
    for _, feat in inside.iterrows():
        for col in ('FeatConf', 'TypeConf'):
            v = CONF_MAP.get(str(feat.get(col, '')), None)
            if v is not None:
                conf_values.append(v)

    mean_conf = np.mean(conf_values) if conf_values else 0

    if mean_conf >= 2.5:
        difficulty = 'Easy'
    elif mean_conf >= 1.5:
        difficulty = 'Medium'
    else:
        difficulty = 'Hard'

    if difficulty == 'Easy' and num_features > 2:
        difficulty = 'Medium'
    if difficulty == 'Medium' and num_features > 5:
        difficulty = 'Hard'

    return difficulty


# ---------------------------------------------------------------------------
# Step 7: No-reef generation
# ---------------------------------------------------------------------------
def compute_land_fraction(bbox_geom, coastline):
    """Fraction of bounding box overlapping land."""
    possible_idx = coastline.sindex.query(bbox_geom, predicate='intersects')
    if len(possible_idx) == 0:
        return 0.0
    land_in_box = coastline.iloc[possible_idx].geometry.intersection(bbox_geom)
    land_area = land_in_box.area.sum()
    box_area = bbox_geom.area
    return land_area / box_area if box_area > 0 else 0.0


def sample_noreef_point(mask_geom, rng, max_attempts=500):
    """Rejection-sample a random point inside the no-reef mask."""
    minx, miny, maxx, maxy = mask_geom.bounds
    for _ in range(max_attempts):
        x = float(rng.uniform(minx, maxx))
        y = float(rng.uniform(miny, maxy))
        pt = Point(x, y)
        if mask_geom.contains(pt):
            return pt
    return None


def generate_noreef_bbox(mask_geom, coastline, all_features, reef_box_sizes,
                         rng):
    """Generate a single no-reef bounding box."""
    for _ in range(MAX_NOREEF_ATTEMPTS):
        pt = sample_noreef_point(mask_geom, rng)
        if pt is None:
            continue

        if reef_box_sizes:
            idx = int(rng.integers(0, len(reef_box_sizes)))
            bw, bh = reef_box_sizes[idx]
        else:
            bw = float(rng.uniform(0.005, 0.05))
            bh = float(rng.uniform(0.005, 0.05))

        xmin = pt.x - bw / 2
        ymin = pt.y - bh / 2
        xmax = pt.x + bw / 2
        ymax = pt.y + bh / 2
        bbox_geom = box(xmin, ymin, xmax, ymax)

        num_features = count_features_in_bbox(bbox_geom, all_features)
        if num_features > 0:
            continue

        land_frac = compute_land_fraction(bbox_geom, coastline)
        if land_frac > LAND_OVERLAP_LIMIT:
            continue

        return bbox_geom

    return None


# ---------------------------------------------------------------------------
# Step 9: BPP spawn points
# ---------------------------------------------------------------------------
def _ring_cumulative_distances(coords):
    """Cumulative geodesic distances along a ring."""
    cum = [0.0]
    for i in range(len(coords) - 1):
        lon1, lat1 = coords[i]
        lon2, lat2 = coords[i + 1]
        _, _, dist = GEOD.inv(lon1, lat1, lon2, lat2)
        cum.append(cum[-1] + dist)
    return cum


def _interpolate_ring(coords, cum_dists, target_dist):
    """Interpolate position and tangent bearing at target_dist along a ring."""
    perimeter = cum_dists[-1]
    if perimeter < 1.0:
        return None
    target_dist = target_dist % perimeter

    for i in range(len(cum_dists) - 1):
        if cum_dists[i + 1] >= target_dist - 1e-9:
            seg_start = cum_dists[i]
            seg_len = cum_dists[i + 1] - seg_start
            lon1, lat1 = coords[i]
            lon2, lat2 = coords[i + 1]

            if seg_len < 0.01:
                return lon1, lat1, 0.0

            az12, _, _ = GEOD.inv(lon1, lat1, lon2, lat2)
            d = target_dist - seg_start
            lon, lat, _ = GEOD.fwd(lon1, lat1, az12, d)
            return float(lon), float(lat), float(az12)

    return None


def _point_on_land(point, coastline):
    """Return True if point falls inside any coastline polygon."""
    hits = coastline.sindex.query(point, predicate='intersects')
    if len(hits) == 0:
        return False
    for idx in hits:
        if coastline.iloc[idx].geometry.contains(point):
            return True
    return False


def generate_spawn_points(feature_geom, ra_id, rng, coastline, bbox_geom):
    """Generate BPP spawn points using the perimeter-walk algorithm."""
    if feature_geom.geom_type == 'MultiPolygon':
        poly = max(feature_geom.geoms, key=lambda p: p.area)
    elif feature_geom.geom_type == 'Polygon':
        poly = feature_geom
    else:
        return []

    poly = orient_polygon(poly, sign=1.0)
    coords = list(poly.exterior.coords)
    cum_dists = _ring_cumulative_distances(coords)
    perimeter = cum_dists[-1]
    if perimeter < 10.0:
        return []

    area, _ = GEOD.geometry_area_perimeter(poly)
    area_m2 = abs(area)
    eff_width_m = 2 * math.sqrt(area_m2 / math.pi)

    if eff_width_m < SMALL_FEATURE_WIDTH_M:
        offset_min, offset_max = SMALL_OFFSET_RANGE_M
    else:
        offset_min, offset_max = LARGE_OFFSET_RANGE_M

    start_dist = float(
        rng.uniform(SPAWN_START_FRAC_MIN, SPAWN_START_FRAC_MAX)) * perimeter
    spacing = SPAWN_SPACING_FRAC * perimeter

    points = []
    max_offset_used = 0.0

    for pt_idx in range(NUM_SPAWN_POINTS):
        target_dist = start_dist + pt_idx * spacing
        result = _interpolate_ring(coords, cum_dists, target_dist)
        if result is None:
            continue

        bnd_lon, bnd_lat, tangent_az = result
        outward_az = tangent_az + 90.0

        spawn_pt = None
        for _retry in range(COAST_REJECTION_RETRIES + 1):
            offset_dist = float(rng.uniform(offset_min, offset_max))
            jitter = float(rng.uniform(-ANGULAR_JITTER_DEG, ANGULAR_JITTER_DEG))
            az = outward_az + jitter
            slon, slat, _ = GEOD.fwd(bnd_lon, bnd_lat, az, offset_dist)
            spawn_pt = Point(float(slon), float(slat))
            max_offset_used = max(max_offset_used, offset_dist)
            if (bbox_geom.contains(spawn_pt)
                    and not _point_on_land(spawn_pt, coastline)):
                break

        points.append({
            'RA_ID': ra_id,
            'FeatIdx': 0,
            'PointIdx': pt_idx + 1,
            'LeashRad_m': 0.0,
            'geometry': spawn_pt,
        })

    leash_rad = 1.30 * max(0.40 * perimeter / NUM_SPAWN_POINTS,
                           1.05 * max_offset_used)
    for p in points:
        p['LeashRad_m'] = round(leash_rad, 1)

    return points


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
def write_output(reference_areas, spawn_points):
    """Write GeoPackage with reference_areas, boundary_placement_points,
    and annotation_points layers."""
    output_path = BATCH_ALLOCATIONS_FILE
    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    print(f'\nWriting {output_path}')

    # reference_areas layer
    ra_gdf = gpd.GeoDataFrame(reference_areas, crs='EPSG:4326')
    ra_gdf.to_file(output_path, layer='reference_areas', driver='GPKG')
    print(f'  reference_areas: {len(ra_gdf)} rows')

    # boundary_placement_points layer
    if spawn_points:
        bp_gdf = gpd.GeoDataFrame(spawn_points, crs='EPSG:4326')
        bp_gdf.to_file(output_path, layer='boundary_placement_points',
                       driver='GPKG')
        print(f'  boundary_placement_points: {len(bp_gdf)} rows')
    else:
        with fiona.open(output_path, 'w', driver='GPKG',
                        layer='boundary_placement_points',
                        schema={
                            'geometry': 'Point',
                            'properties': {
                                'RA_ID': 'str',
                                'FeatIdx': 'int',
                                'PointIdx': 'int',
                                'LeashRad_m': 'float',
                            }
                        }, crs='EPSG:4326'):
            pass

    # annotation_points layer (empty)
    with fiona.open(output_path, 'w', driver='GPKG',
                    layer='annotation_points',
                    schema={
                        'geometry': 'Point',
                        'properties': {
                            'RA_ID': 'str',
                            'NoteID': 'int',
                            'NoteText': 'str',
                        }
                    }, crs='EPSG:4326'):
        pass
    print('  annotation_points: 0 rows (empty)')


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    reefs, regions, coastline, weight_by_region, mask_geom = load_datasets()

    # Assign regions
    print('\nAssigning regions...')
    reefs = assign_regions(reefs, regions)

    # Step 1: Hash partitioning
    print('\nStep 1: Hash partitioning...')
    reefs = partition_by_hash(reefs)

    # Step 2: Spatial weight filtering
    print('\nStep 2: Spatial weight filtering...')
    reefs = apply_spatial_weights(reefs, weight_by_region)

    # Work with retained features only for allocation
    retained = reefs[reefs['_retained']].copy().reset_index(drop=True)
    print(f'\n  Working with {len(retained)} retained features')

    # Step 3: Compute bounding boxes
    print('\nStep 3: Computing bounding boxes...')
    bboxes = []
    for idx, row in tqdm(retained.iterrows(), total=len(retained),
                         desc='Bounding boxes'):
        rng = reef_id_rng(row['ReefID'])
        bbox = compute_bounding_box(row.geometry, rng)
        bboxes.append(bbox)
    retained['_bbox'] = bboxes

    # Step 4: Progressive exclusion
    print('\nStep 4: Progressive exclusion...')
    # Process in order: validation, test, tutorial
    val_mask = retained['Pool'] == 'validation'
    test_mask = retained['Pool'] == 'test'
    tut_mask = retained['Pool'] == 'tutorial'

    # Initialise column as boolean False to avoid mixed-type inversion errors
    retained['_excluded'] = False

    # Validation features are never excluded

    # Test: exclude if bbox intersects any validation feature geometry
    val_geoms = retained.loc[val_mask, 'geometry']
    if len(val_geoms) > 0:
        val_sindex = gpd.GeoDataFrame(
            geometry=val_geoms.values, crs='EPSG:4326').sindex
        test_excluded = []
        for idx in retained[test_mask].index:
            bbox = retained.loc[idx, '_bbox']
            hits = val_sindex.query(bbox, predicate='intersects')
            test_excluded.append(len(hits) > 0)
        retained.loc[test_mask, '_excluded'] = test_excluded
    else:
        retained.loc[test_mask, '_excluded'] = False

    # Tutorial: exclude if bbox intersects any validation or test feature
    val_test_geoms = retained.loc[
        (val_mask | test_mask) & ~retained['_excluded'], 'geometry']
    if len(val_test_geoms) > 0:
        vt_sindex = gpd.GeoDataFrame(
            geometry=val_test_geoms.values, crs='EPSG:4326').sindex
        tut_excluded = []
        for idx in retained[tut_mask].index:
            bbox = retained.loc[idx, '_bbox']
            hits = vt_sindex.query(bbox, predicate='intersects')
            tut_excluded.append(len(hits) > 0)
        retained.loc[tut_mask, '_excluded'] = tut_excluded
    else:
        retained.loc[tut_mask, '_excluded'] = False

    n_excluded = retained['_excluded'].sum()
    print(f'  Excluded {int(n_excluded)} features by progressive exclusion')

    # Filter to non-excluded
    allocated = retained[~retained['_excluded']].copy().reset_index(drop=True)

    # Step 5: Question type assignment
    print('\nStep 5: Question type assignment...')
    qtypes = []
    l2_eligible_flags = []
    num_features_list = []
    for idx, row in tqdm(allocated.iterrows(), total=len(allocated),
                         desc='Question types'):
        bbox = row['_bbox']
        pool = row['Pool']
        num_feat = count_features_in_bbox(bbox, reefs)
        num_features_list.append(num_feat)

        if pool == 'validation':
            qtypes.append(['VAL'])
            l2_eligible_flags.append(False)
            continue

        candidates = []
        # SAR: all reef candidates
        candidates.append('SAR')
        # L2: NumFeatures <= 3 and all L3 types map to eligible L2
        l3_types = get_l3_types_in_bbox(bbox, reefs)
        l2_ok = num_feat <= 3 and is_l2_eligible(l3_types)
        l2_eligible_flags.append(l2_ok)
        if l2_ok:
            candidates.append('L2')
        # L3: any reef candidate
        candidates.append('L3')
        # BPP/EAE: require EdgeAcc_m
        if has_edge_accuracy(row):
            candidates.append('BPP')
            candidates.append('EAE')
        qtypes.append(candidates)

    allocated['_qtypes'] = qtypes
    allocated['_num_features'] = num_features_list

    # Step 6: Difficulty classification (tutorial only)
    print('\nStep 6: Difficulty classification...')
    difficulties = []
    for idx, row in allocated.iterrows():
        if row['Pool'] != 'tutorial':
            difficulties.append('Mixed')
            continue
        difficulty = compute_difficulty(row['_bbox'], reefs, row['_num_features'])
        difficulties.append(difficulty)
    allocated['_difficulty'] = difficulties

    # Step 8: Batch filing
    print('\nStep 8: Batch filing...')

    # Filter to eligible datasets before filing into batch slots.
    # Features from non-eligible datasets are excluded entirely from
    # training/test batches so they don't occupy enabled slots.
    # Build a set of eligible ReefIDs using vectorized string matching.
    print('  Filtering to eligible datasets...')
    eligible_reef_ids = set(
        reefs.loc[
            reefs['Dataset'].str.match(
                r'^(NW-Aus-Features_|Aus-Trop-Reef-Features_|CS Features)',
                na=False),
            'ReefID'
        ].unique()
    )

    # Validation keeps all features; test/tutorial keep only eligible datasets
    eligible_mask = (allocated['Pool'] == 'validation') | \
                    allocated['ReefID'].isin(eligible_reef_ids)
    n_ineligible = (~eligible_mask).sum()
    print(f'    {n_ineligible} features from non-eligible datasets excluded from batch filing')
    filing_df = allocated[eligible_mask].copy()

    # Sort by hash for deterministic ordering
    filing_df = filing_df.sort_values('_hash').reset_index(drop=True)

    # Separate pools
    val_df = filing_df[filing_df['Pool'] == 'validation'].copy()
    test_df = filing_df[filing_df['Pool'] == 'test'].copy()
    tut_df = filing_df[filing_df['Pool'] == 'tutorial'].copy()

    # Tutorial: separate easy vs mixed
    tut_easy = tut_df[tut_df['_difficulty'] == 'Easy'].copy()
    tut_mixed = tut_df[tut_df['_difficulty'] != 'Easy'].copy()

    # Build candidate lists per question type
    def build_qtype_lists(df, qtypes_col='_qtypes'):
        lists = {'SAR': [], 'L2': [], 'L3': [], 'BPP': [], 'EAE': []}
        for idx, row in df.iterrows():
            for qt in row[qtypes_col]:
                if qt in lists:
                    lists[qt].append(idx)
        return lists

    test_lists = build_qtype_lists(test_df)
    tut_easy_lists = build_qtype_lists(tut_easy)
    tut_mixed_lists = build_qtype_lists(tut_mixed)

    # Diagnostic: report candidate supply per pool subset
    def _report_supply(label, lists, num_batches):
        per_batch = SAR_REEF_PER_BATCH + L2_PER_BATCH + L3_PER_BATCH + BPP_PER_BATCH + EAE_PER_BATCH
        # Unique features available (union of all lists)
        all_ids = set()
        for qt, ids in lists.items():
            all_ids.update(ids)
        unique_total = len(all_ids)
        needed = num_batches * per_batch
        max_batches = unique_total // per_batch if per_batch > 0 else 0
        print(f'    {label}: {unique_total} unique features, '
              f'need {needed} for {num_batches} batches '
              f'(max fillable: {max_batches})')
        print(f'      Per type: SAR={len(lists.get("SAR",[]))}, '
              f'L2={len(lists.get("L2",[]))}, L3={len(lists.get("L3",[]))}, '
              f'BPP={len(lists.get("BPP",[]))}, EAE={len(lists.get("EAE",[]))}')
        return max_batches

    print('  Candidate supply:')
    test_max = _report_supply('Test', test_lists, TEST_BATCHES)
    easy_max = _report_supply('Tutorial Easy', tut_easy_lists, TUTORIAL_EASY_BATCHES)
    mixed_max = _report_supply('Tutorial Mixed', tut_mixed_lists, TUTORIAL_MIXED_BATCHES)

    # Cap batch counts to available supply
    test_actual = min(TEST_BATCHES, test_max)
    easy_actual = min(TUTORIAL_EASY_BATCHES, easy_max)
    mixed_actual = min(TUTORIAL_MIXED_BATCHES, mixed_max)
    if test_actual < TEST_BATCHES:
        print(f'  WARNING: Test capped to {test_actual} batches (requested {TEST_BATCHES})')
    if easy_actual < TUTORIAL_EASY_BATCHES:
        print(f'  WARNING: Tutorial Easy capped to {easy_actual} batches (requested {TUTORIAL_EASY_BATCHES})')
    if mixed_actual < TUTORIAL_MIXED_BATCHES:
        print(f'  WARNING: Tutorial Mixed capped to {mixed_actual} batches (requested {TUTORIAL_MIXED_BATCHES})')

    # Collect all reference area records and spawn points
    all_ra_records = []
    all_spawn_points = []
    reef_box_sizes = []  # For no-reef generation

    # Collect box sizes from allocated features for no-reef sizing
    for idx, row in allocated.iterrows():
        bbox = row['_bbox']
        bxmin, bymin, bxmax, bymax = bbox.bounds
        reef_box_sizes.append((bxmax - bxmin, bymax - bymin))

    def file_batches(pool_df, qtype_lists, num_batches, pool_prefix,
                     difficulty_label, include_noreef=True, start_batch=1):
        """File candidates into batches for a given pool subset.

        Filing order is most-constrained first: L2 → BPP → EAE → L3 → SAR.
        This ensures scarce L2-eligible features are not consumed by less
        constrained types.
        """
        used_indices = set()

        for batch_num in range(start_batch, start_batch + num_batches):
            seq = 0

            # File constrained types first: L2, BPP, EAE, L3
            for qtype, per_batch in [('L2', L2_PER_BATCH), ('BPP', BPP_PER_BATCH),
                                      ('EAE', EAE_PER_BATCH), ('L3', L3_PER_BATCH)]:
                qt_list = qtype_lists.get(qtype, [])
                qt_allocated = 0
                for candidate_idx in qt_list:
                    if candidate_idx in used_indices:
                        continue
                    if qt_allocated >= per_batch:
                        break
                    used_indices.add(candidate_idx)
                    qt_allocated += 1
                    seq += 1
                    row = pool_df.loc[candidate_idx] if candidate_idx in pool_df.index else filing_df.loc[candidate_idx]
                    enabled = qt_allocated <= ENABLED_PER_QTYPE
                    ra_id = f'RA-{pool_prefix}-{batch_num:02d}-{seq:03d}'
                    all_ra_records.append({
                        'RA_ID': ra_id,
                        'ReefID': row['ReefID'],
                        'Pool': row['Pool'],
                        'Batch': batch_num,
                        'QType': qtype,
                        'Enabled': 1 if enabled else 0,
                        'Difficulty': difficulty_label,
                        'Commentary': '',
                        'geometry': row['_bbox'],
                    })

                    # Generate BPP spawn points for BPP/EAE types
                    if qtype in ('BPP', 'EAE'):
                        rng = reef_id_rng(row['ReefID'])
                        pts = generate_spawn_points(
                            row.geometry, ra_id, rng, coastline, row['_bbox'])
                        all_spawn_points.extend(pts)

            # SAR reef candidates (filed last — least constrained)
            sar_list = qtype_lists.get('SAR', [])
            sar_allocated = 0
            for candidate_idx in sar_list:
                if candidate_idx in used_indices:
                    continue
                if sar_allocated >= SAR_REEF_PER_BATCH:
                    break
                used_indices.add(candidate_idx)
                sar_allocated += 1
                seq += 1
                row = pool_df.loc[candidate_idx] if candidate_idx in pool_df.index else filing_df.loc[candidate_idx]
                enabled = sar_allocated <= 4  # First 4 enabled
                ra_id = f'RA-{pool_prefix}-{batch_num:02d}-{seq:03d}'
                all_ra_records.append({
                    'RA_ID': ra_id,
                    'ReefID': row['ReefID'],
                    'Pool': row['Pool'],
                    'Batch': batch_num,
                    'QType': 'SAR',
                    'Enabled': 1 if enabled else 0,
                    'Difficulty': difficulty_label,
                    'Commentary': '',
                    'geometry': row['_bbox'],
                })

            # SAR no-reef candidates
            if include_noreef:
                noreef_seed_str = f'{pool_prefix}-{batch_num}-noreef'
                noreef_seed = int(hashlib.sha256(
                    noreef_seed_str.encode()).hexdigest()[:8], 16)
                noreef_rng = np.random.default_rng(noreef_seed)
                for nr_idx in range(SAR_NOREEF_PER_BATCH):
                    bbox = generate_noreef_bbox(
                        mask_geom, coastline, reefs, reef_box_sizes, noreef_rng)
                    if bbox is None:
                        continue
                    seq += 1
                    enabled = nr_idx == 0  # Only first enabled
                    ra_id = f'RA-{pool_prefix}-{batch_num:02d}-{seq:03d}'
                    all_ra_records.append({
                        'RA_ID': ra_id,
                        'ReefID': '',
                        'Pool': pool_df.iloc[0]['Pool'] if len(pool_df) > 0 else 'tutorial',
                        'Batch': batch_num,
                        'QType': 'SAR',
                        'Enabled': 1 if enabled else 0,
                        'Difficulty': difficulty_label,
                        'Commentary': '',
                        'geometry': bbox,
                    })

    # File test batches
    print('  Filing test batches...')
    file_batches(test_df, test_lists, test_actual, 'T', 'Mixed')

    # File tutorial easy batches
    print('  Filing tutorial easy batches...')
    file_batches(tut_easy, tut_easy_lists, easy_actual, 'U', 'Easy')

    # File tutorial mixed batches
    print('  Filing tutorial mixed batches...')
    file_batches(tut_mixed, tut_mixed_lists, mixed_actual, 'U', 'Mixed',
                 start_batch=TUTORIAL_EASY_BATCHES + 1)

    # File validation batches (no question type splitting, no no-reef)
    print('  Filing validation batches...')
    val_seq_global = 0
    for batch_num in range(1, VALIDATION_BATCHES + 1):
        for i in range(QUESTIONS_PER_VALIDATION_BATCH):
            if val_seq_global >= len(val_df):
                break
            row = val_df.iloc[val_seq_global]
            val_seq_global += 1
            ra_id = f'RA-V-{batch_num:02d}-{i+1:03d}'
            all_ra_records.append({
                'RA_ID': ra_id,
                'ReefID': row['ReefID'],
                'Pool': 'validation',
                'Batch': batch_num,
                'QType': 'VAL',
                'Enabled': 1,
                'Difficulty': '',
                'Commentary': '',
                'geometry': row['_bbox'],
            })
            # BPP spawn points for validation
            rng = reef_id_rng(row['ReefID'])
            pts = generate_spawn_points(
                row.geometry, ra_id, rng, coastline, row['_bbox'])
            all_spawn_points.extend(pts)

    # Step 10: Source dataset filtering is now applied before batch filing
    # (eligible-dataset check above), so no post-hoc disabling is needed.

    # Summary
    n_enabled = sum(1 for r in all_ra_records if r['Enabled'] == 1)
    print(f'\nTotal reference areas: {len(all_ra_records)}')
    print(f'  Enabled: {n_enabled}')
    print(f'  Spawn points: {len(all_spawn_points)}')

    # Write output
    write_output(all_ra_records, all_spawn_points)
    print('\nDone.')


if __name__ == '__main__':
    main()
