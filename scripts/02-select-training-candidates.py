"""
02-select-training-candidates.py — Generate stratified candidate locations for
reef boundary mapping training.

Selects reef features through stratified sampling across geographic regions and
reef types. Generates padded, offset bounding boxes. Includes no-reef locations
(~15% of each batch). Outputs GeoPackage files with layers for manual curation
in QGIS.

Usage:
    python 02-select-training-candidates.py --batches 1-3
    python 02-select-training-candidates.py --batches 1
    python 02-select-training-candidates.py --batches 1,3,5
    python 02-select-training-candidates.py --batches 1-3 --seed 42
    python 02-select-training-candidates.py --batches 1-3 --pool test
"""

import argparse
import math
import os
import warnings

import fiona
import geopandas as gpd
import numpy as np
import pandas as pd
from pyproj import Geod
from shapely.geometry import Point, box, MultiPolygon
from shapely.geometry.polygon import orient as orient_polygon
from shapely.ops import unary_union
from tqdm import tqdm

from config import DATA_PATH, IN_3P_PATH, AUS_FEATURES_VERSION, REPO_ROOT

# Suppress geopandas warnings about geographic CRS for .centroid and .area.
# All uses in this script are approximate (centroid-in-box tests, area ratios)
# where degree-based results at tropical latitudes are adequate.
warnings.filterwarnings(
    'ignore', message='.*Geometry is in a geographic CRS.*')

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# Approximate metres per degree of latitude (WGS 84 mean).
M_PER_DEG_LAT = 111_320

# --- Batch generation ---
# Number of candidate locations per batch.
CANDIDATES_PER_BATCH = 200
# Fraction of each batch allocated to no-reef locations (dimensionless).
NO_REEF_FRACTION = 0.15
# Default base random seed for deterministic batch generation.
DEFAULT_SEED = 42

# --- Bounding box ---
# Minimum bounding-box dimension for a candidate location (metres).
MIN_BOX_DIMENSION_M = 1000
# Bounding-box padding factor applied to the primary feature extent.
# 1.6 = feature extent + 30 % padding on each side.
BOX_PAD_FACTOR = 1.6
# Offset range for positioning the primary feature within the bounding box
# (dimensionless, 0–1).  The feature bounds centre is placed at a random
# fraction between these limits along each axis.  Tighter range keeps
# features more central and reduces the chance of reefs clipping the edge.
BOX_OFFSET_MIN = 0.30
BOX_OFFSET_MAX = 0.70

# --- No-reef mask ---
# Buffer distance around reefs and coastline for the no-reef sampling
# mask (degrees).  0.05 deg ≈ 5.6 km at the equator.
MASK_BUFFER_DEG = 0.05
# Final simplification tolerance for the no-reef mask polygon (degrees).
# 0.0003 deg ≈ 33 m.
MASK_SIMPLIFY_DEG = 0.0003
# Light simplification applied to reef and coastline geometries before
# dissolving (degrees).  Reduces vertex count for the union operation.
# 0.0005 deg ≈ 55 m — keeps coastline shape accurate.
MASK_PRE_DISSOLVE_SIMP_DEG = 0.0005
# Simplification applied to the dissolved coastline before the buffer
# and land-removal steps (degrees).  Can equal MASK_PRE_DISSOLVE_SIMP_DEG
# because the main performance gain comes from fragment removal.
MASK_COAST_BUFFER_SIMP_DEG = 0.0005
# Minimum area for a coastline polygon part to be retained before
# buffering (square degrees).  Dropping small fragments is the primary
# performance optimisation for the coastline buffer.
# At ~15°S: 1 sq deg ≈ 1.2×10¹⁰ m².  8×10⁻⁷ sq deg ≈ 10 000 m² ≈ 100×100 m.
MASK_COAST_MIN_AREA_DEG2 = 8e-7

# --- No-reef sampling ---
# Maximum rejection-sampling attempts for a single no-reef location.
MAX_NOREEF_ATTEMPTS = 500
# Maximum fraction of a no-reef bounding box that may overlap land
# (dimensionless, 0–1).
LAND_OVERLAP_LIMIT = 0.50

# --- Boundary placement spawn points ---
# Geodesic calculator for WGS 84.
GEOD = Geod(ellps='WGS84')
# Number of spawn points per primary feature.
NUM_SPAWN_POINTS = 4
# Random start offset range as a fraction of the geodesic perimeter.
SPAWN_START_FRAC_MIN = 0.05
SPAWN_START_FRAC_MAX = 0.20
# Spacing between successive spawn points as a fraction of the perimeter.
SPAWN_SPACING_FRAC = 1/NUM_SPAWN_POINTS
# Effective-width threshold separating small and large offset ranges (m).
SMALL_FEATURE_WIDTH_M = 200
# Outward offset distance range for small features (m).
SMALL_OFFSET_RANGE_M = (100, 200)
# Outward offset distance range for large features (m).
LARGE_OFFSET_RANGE_M = (200, 400)
# Angular jitter applied to the outward normal (+/- degrees).
ANGULAR_JITTER_DEG = 30
# Maximum coastline-rejection retries per spawn point.
COAST_REJECTION_RETRIES = 2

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
CANDIDATES_DIR = os.path.join(REPO_ROOT, 'working/candidates')  # default; overridden by --pool
MASK_FILE = os.path.join(REPO_ROOT, 'working/no-reef-mask.gpkg')

# Confidence value → numeric mapping
CONF_MAP = {
    'Very high': 4, 'High': 3, 'Medium': 2,
    'Low': 1, 'Very Low': 0, 'LowHigh': 1,
}


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def parse_args():
    p = argparse.ArgumentParser(
        description='Generate training candidate locations in batches.')
    p.add_argument(
        '--batches', required=True,
        help='Batch numbers: range "1-3", single "1", or list "1,3,5"')
    p.add_argument(
        '--seed', type=int, default=DEFAULT_SEED,
        help='Base random seed (default: 42)')
    p.add_argument(
        '--pool', choices=['tutorial', 'test'], default='tutorial',
        help='Target pool: tutorial or test (default: tutorial)')
    return p.parse_args()


def parse_batch_range(s):
    """Parse a batch specification string into a sorted list of ints."""
    batches = []
    for part in s.split(','):
        part = part.strip()
        if '-' in part:
            a, b = part.split('-', 1)
            batches.extend(range(int(a), int(b) + 1))
        else:
            batches.append(int(part))
    return sorted(set(batches))


# ---------------------------------------------------------------------------
# Data loading
# ---------------------------------------------------------------------------
def load_datasets():
    """Load and reproject all input datasets to EPSG:4326."""
    print('Loading reef features...')
    reefs = gpd.read_file(REEF_FILE)
    if reefs.crs.to_epsg() != 4326:
        print(f'  Reprojecting from {reefs.crs} to EPSG:4326')
        reefs = reefs.to_crs('EPSG:4326')

    # Source filtering
    mask = reefs['Dataset'].str.match(
        r'^(NW-Aus-Features_|Aus-Trop-Reef-Features_)')
    eligible = reefs[mask].copy().reset_index(drop=True)
    print(f'  {len(eligible)} eligible features (of {len(reefs)} total)')

    print('Loading stratification regions...')
    regions = gpd.read_file(STRAT_FILE)
    if regions.crs.to_epsg() != 4326:
        regions = regions.to_crs('EPSG:4326')
    print(f'  {len(regions)} regions')

    print('Loading coastline...')
    coastline = gpd.read_file(COASTLINE_FILE)
    if coastline.crs.to_epsg() != 4326:
        coastline = coastline.to_crs('EPSG:4326')
    print(f'  {len(coastline)} coastline features')

    return eligible, regions, coastline


# ---------------------------------------------------------------------------
# Region assignment
# ---------------------------------------------------------------------------
def assign_regions(features, regions):
    """Assign each feature to a stratification region by centroid spatial join."""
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
# Stratification helpers
# ---------------------------------------------------------------------------
def compute_l3_weights(features):
    """Square-root-normalised sampling weights by RB_Type_L3."""
    counts = features['RB_Type_L3'].value_counts()
    fracs = counts / counts.sum()
    sqrt_fracs = np.sqrt(fracs)
    weights = sqrt_fracs / sqrt_fracs.sum()
    return weights.to_dict()


def compute_combination_flags(features):
    """Flag features that touch/intersect a feature of a different L2 type."""
    print('Computing combination feature flags...')
    joined = gpd.sjoin(
        features[['RB_Type_L2', 'geometry']],
        features[['RB_Type_L2', 'geometry']],
        how='inner', predicate='intersects')
    # Remove self-matches
    joined = joined[joined.index != joined['index_right']]
    # Keep only pairs with different L2 types
    joined = joined[joined['RB_Type_L2_left'] != joined['RB_Type_L2_right']]
    combo_idx = set(joined.index.unique())
    flags = features.index.isin(combo_idx)
    print(f'  {flags.sum()} combination features detected')
    return flags


# ---------------------------------------------------------------------------
# Bounding box computation
# ---------------------------------------------------------------------------
def m_to_deg_lon(m, lat_deg):
    return m / (M_PER_DEG_LAT * math.cos(math.radians(lat_deg)))


def m_to_deg_lat(m):
    return m / M_PER_DEG_LAT


def compute_bounding_box(feature_geom, rng):
    """Compute a padded, randomly-offset bounding box for a primary feature."""
    fxmin, fymin, fxmax, fymax = feature_geom.bounds
    fcx = (fxmin + fxmax) / 2
    fcy = (fymin + fymax) / 2

    fw = fxmax - fxmin
    fh = fymax - fymin

    # Pad (total factor 1.6)
    bw = fw * BOX_PAD_FACTOR
    bh = fh * BOX_PAD_FACTOR

    # Enforce minimum dimension
    min_w = m_to_deg_lon(MIN_BOX_DIMENSION_M, fcy)
    min_h = m_to_deg_lat(MIN_BOX_DIMENSION_M)
    bw = max(bw, min_w)
    bh = max(bh, min_h)

    # Offset: feature bounds centre sits at BOX_OFFSET_MIN–BOX_OFFSET_MAX
    # of the box width/height.
    px = rng.uniform(BOX_OFFSET_MIN, BOX_OFFSET_MAX)
    py = rng.uniform(BOX_OFFSET_MIN, BOX_OFFSET_MAX)

    xmin = fcx - px * bw
    ymin = fcy - py * bh
    xmax = xmin + bw
    ymax = ymin + bh

    return box(xmin, ymin, xmax, ymax), [xmin, ymin, xmax, ymax]


# ---------------------------------------------------------------------------
# Feature count and difficulty
# ---------------------------------------------------------------------------
def count_features_in_bbox(bbox_geom, features):
    """Count features that intersect the bounding box."""
    possible_idx = features.sindex.query(bbox_geom, predicate='intersects')
    if len(possible_idx) == 0:
        return 0
    candidates = features.iloc[possible_idx]
    return int(candidates.geometry.intersects(bbox_geom).sum())


def compute_difficulty(bbox_geom, features, num_features):
    """Auto-assign difficulty from confidence scores and feature count."""
    if num_features == 0:
        return 'Easy'

    possible_idx = features.sindex.query(bbox_geom, predicate='intersects')
    if len(possible_idx) == 0:
        return 'Easy'

    candidates = features.iloc[possible_idx]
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

    # Bump for high feature counts
    if difficulty == 'Easy' and num_features > 2:
        difficulty = 'Medium'
    if difficulty == 'Medium' and num_features > 5:
        difficulty = 'Hard'

    return difficulty


# ---------------------------------------------------------------------------
# Land fraction
# ---------------------------------------------------------------------------
def compute_land_fraction(bbox_geom, coastline):
    """Fraction of bounding box area that overlaps land.

    Uses degree-squared areas which is adequate for a ratio at tropical
    latitudes.
    """
    possible_idx = coastline.sindex.query(bbox_geom, predicate='intersects')
    if len(possible_idx) == 0:
        return 0.0
    land_in_box = coastline.iloc[possible_idx].geometry.intersection(bbox_geom)
    land_area = land_in_box.area.sum()
    box_area = bbox_geom.area
    return land_area / box_area if box_area > 0 else 0.0


# ---------------------------------------------------------------------------
# Boundary placement spawn points (perimeter-walk algorithm)
# ---------------------------------------------------------------------------
def _ring_cumulative_distances(coords):
    """Cumulative geodesic distances along a ring's (lon, lat) coordinates."""
    cum = [0.0]
    for i in range(len(coords) - 1):
        lon1, lat1 = coords[i]
        lon2, lat2 = coords[i + 1]
        _, _, dist = GEOD.inv(lon1, lat1, lon2, lat2)
        cum.append(cum[-1] + dist)
    return cum


def _interpolate_ring(coords, cum_dists, target_dist):
    """Interpolate position and tangent bearing at *target_dist* along a ring.

    Returns (lon, lat, bearing_deg) or None if the ring is degenerate.
    """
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
    """Return True if *point* falls inside any coastline polygon."""
    hits = coastline.sindex.query(point, predicate='intersects')
    if len(hits) == 0:
        return False
    for idx in hits:
        if coastline.iloc[idx].geometry.contains(point):
            return True
    return False


def generate_spawn_points(feature_geom, ra_id, rng, coastline, bbox_geom):
    """Generate boundary placement spawn points for a primary feature.

    Uses the perimeter-walk algorithm (design Section 13.1):
    1. Extract exterior ring of the largest polygon.
    2. Compute geodesic perimeter length.
    3. Random start offset at 5-20 % of perimeter.
    4. Sample 4 positions at 25 % spacing.
    5. Offset outward along the boundary normal by a random distance
       (100-200 m for features < 200 m effective width, 200-400 m for
       larger), with +/- 30 deg angular jitter.
    6. Rejection sampling: resample if the point falls on land or outside
       the reference area bounding box. Up to 2 retries per point.

    Returns a list of dicts with RA_ID, FeatIdx, PointIdx, LeashRad_m,
    geometry (Point).
    """
    if feature_geom.geom_type == 'MultiPolygon':
        poly = max(feature_geom.geoms, key=lambda p: p.area)
    elif feature_geom.geom_type == 'Polygon':
        poly = feature_geom
    else:
        return []

    poly = orient_polygon(poly, sign=1.0)  # CCW exterior
    coords = list(poly.exterior.coords)
    cum_dists = _ring_cumulative_distances(coords)
    perimeter = cum_dists[-1]
    if perimeter < 10.0:
        return []

    # Effective width determines offset range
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
        outward_az = tangent_az + 90.0  # CCW exterior: outward is +90 deg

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

    # Leash radius: max(40 % of perimeter / 4, 1.05 * max offset distance)
    leash_rad = max(0.40 * perimeter / NUM_SPAWN_POINTS,
                    1.05 * max_offset_used)
    for p in points:
        p['LeashRad_m'] = round(leash_rad, 1)

    return points


# ---------------------------------------------------------------------------
# No-reef mask and sampling
# ---------------------------------------------------------------------------
def get_or_create_noreef_mask(eligible, coastline, regions):
    """Create (or load cached) no-reef sampling mask."""
    if os.path.exists(MASK_FILE):
        print(f'Loading cached no-reef mask from {MASK_FILE}')
        return gpd.read_file(MASK_FILE)

    print('Creating no-reef sampling mask (this may take a few minutes)...')

    print('  Simplifying and dissolving reef features...')
    reef_union = eligible.geometry.simplify(
        MASK_PRE_DISSOLVE_SIMP_DEG).union_all()

    print('  Simplifying and dissolving coastline...')
    coast_union = coastline.geometry.simplify(
        MASK_PRE_DISSOLVE_SIMP_DEG).union_all()

    # Explode to single parts and drop tiny fragments (small islands,
    # slivers).  This dramatically reduces vertex count before buffering.
    print('  Removing small coastline fragments...')
    if coast_union.geom_type == 'MultiPolygon':
        parts = list(coast_union.geoms)
    else:
        parts = [coast_union]
    large_parts = [p for p in parts if p.area >= MASK_COAST_MIN_AREA_DEG2]
    print(f'    Kept {len(large_parts)} of {len(parts)} parts '
          f'(threshold {MASK_COAST_MIN_AREA_DEG2} sq deg)')
    coast_union = unary_union(large_parts)

    print('  Clipping to stratification regions...')
    regions_union = regions.geometry.union_all()

    # Save the simplified/dissolved coastline for review.
    coast_review_file = os.path.join(
        os.path.dirname(MASK_FILE), 'coastline-simplified-review.gpkg')
    gpd.GeoDataFrame(geometry=[coast_union], crs='EPSG:4326').to_file(
        coast_review_file, driver='GPKG')
    print(f'  Saved simplified coastline for review: {coast_review_file}')

    # Buffer reefs and coastline separately, then union the buffers.
    print('  Buffering reef features by ~5 km...')
    reef_buffered = reef_union.simplify(MASK_SIMPLIFY_DEG).buffer(MASK_BUFFER_DEG)

    print('  Buffering coastline by ~5 km...')
    coast_buffered = coast_union.simplify(
        MASK_COAST_BUFFER_SIMP_DEG).buffer(MASK_BUFFER_DEG)

    print('  Combining buffered geometries...')
    mask_geom = reef_buffered.union(coast_buffered)

    print('  Removing land...')
    mask_geom = mask_geom.difference(
        coast_union.simplify(MASK_COAST_BUFFER_SIMP_DEG))

    print('  Clipping to regions...')
    mask_geom = mask_geom.intersection(regions_union)
    mask_geom = mask_geom.simplify(MASK_SIMPLIFY_DEG)

    mask_gdf = gpd.GeoDataFrame(geometry=[mask_geom], crs='EPSG:4326')
    os.makedirs(os.path.dirname(MASK_FILE), exist_ok=True)
    mask_gdf.to_file(MASK_FILE, driver='GPKG')
    print(f'  Saved mask to {MASK_FILE}')
    return mask_gdf


def sample_noreef_point(mask_geom, rng, max_attempts=500):
    """Rejection-sample a random point inside the mask."""
    minx, miny, maxx, maxy = mask_geom.bounds
    for _ in range(max_attempts):
        x = float(rng.uniform(minx, maxx))
        y = float(rng.uniform(miny, maxy))
        pt = Point(x, y)
        if mask_geom.contains(pt):
            return pt
    return None


def generate_noreef_candidate(mask_geom, coastline, eligible, reef_box_sizes,
                              rng, regions):
    """Generate a single no-reef bounding box with land and reef checks."""
    for _ in range(MAX_NOREEF_ATTEMPTS):
        pt = sample_noreef_point(mask_geom, rng)
        if pt is None:
            continue

        # Random box size from reef box distribution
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

        # Reject if box contains any reef features
        num_features = count_features_in_bbox(bbox_geom, eligible)
        if num_features > 0:
            continue

        land_frac = compute_land_fraction(bbox_geom, coastline)
        if land_frac > LAND_OVERLAP_LIMIT:
            continue

        # Determine region by point containment
        region_id = None
        region_name = None
        for _, reg in regions.iterrows():
            if reg.geometry.contains(pt):
                region_id = int(reg['RegionID'])
                region_name = reg['RegionName']
                break

        return {
            'bbox_geom': bbox_geom,
            'bbox_coords': [xmin, ymin, xmax, ymax],
            'land_frac': land_frac,
            'region_id': region_id,
            'region_name': region_name,
        }

    print('  Warning: failed to generate no-reef location after max attempts')
    return None


# ---------------------------------------------------------------------------
# Weighted feature sampling
# ---------------------------------------------------------------------------
def sample_feature_weighted(region_features, l3_weights, rng, used_fids):
    """Sample a feature from a region using sqrt-normalised L3 weights."""
    available = region_features[~region_features.index.isin(used_fids)]
    if available.empty:
        available = region_features   # allow reuse when pool exhausted

    weights = available['RB_Type_L3'].map(l3_weights).fillna(0.001).values
    total = weights.sum()
    if total <= 0:
        weights = np.ones(len(available))
    weights = weights / weights.sum()

    idx = rng.choice(available.index, p=weights)
    return available.loc[idx], idx


# ---------------------------------------------------------------------------
# GeoPackage output
# ---------------------------------------------------------------------------
def write_batch_gpkg(candidates, batch_num, output_path, spawn_points=None):
    """Write a batch of candidates to a GeoPackage with all required layers."""
    print(f'  Writing {output_path}')

    # --- reference_areas layer ---
    records = []
    for c in candidates:
        records.append({
            'RA_ID': c['ra_id'],
            'Enabled': False,
            'Difficulty': c['difficulty'],
            'Commentary': '',
            'KeyConcept': '',
            'NumFeatures': c['num_features'],
            'PrimaryFID': c.get('primary_fid'),
            'RegionID': c['region_id'],
            'RegionName': c['region_name'],
            'IsNoReef': c['is_noreef'],
            'IsCombination': c.get('is_combination', False),
            'LandFrac': c.get('land_frac', 0.0),
            'geometry': c['bbox_geom'],
        })

    ra_gdf = gpd.GeoDataFrame(records, crs='EPSG:4326')
    ra_gdf.to_file(output_path, layer='reference_areas', driver='GPKG')

    # --- Empty layers (fiona for correct schema on empty data) ---
    crs_4326 = 'EPSG:4326'

    with fiona.open(output_path, 'w', driver='GPKG',
                    layer='annotation_points',
                    schema={
                        'geometry': 'Point',
                        'properties': {
                            'RA_ID': 'str',
                            'NoteID': 'int',
                            'NoteText': 'str',
                        }
                    }, crs=crs_4326):
        pass

    with fiona.open(output_path, 'w', driver='GPKG',
                    layer='edge_accuracy_lines',
                    schema={
                        'geometry': 'LineString',
                        'properties': {
                            'PrimaryFID': 'int',
                            'EdgeAcc_m': 'float',
                            'EAComment': 'str',
                        }
                    }, crs=crs_4326):
        pass

    if spawn_points:
        bp_gdf = gpd.GeoDataFrame(spawn_points, crs='EPSG:4326')
        bp_gdf.to_file(output_path, layer='boundary_placement_points',
                       driver='GPKG')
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
                        }, crs=crs_4326):
            pass


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    global CANDIDATES_DIR
    args = parse_args()
    batch_nums = parse_batch_range(args.batches)
    base_seed = args.seed

    # Set output directory based on pool argument
    CANDIDATES_DIR = os.path.join(REPO_ROOT, f'working/candidates-{args.pool}')

    eligible, regions, coastline = load_datasets()
    eligible = assign_regions(eligible, regions)

    # Precompute
    l3_weights = compute_l3_weights(eligible)
    combination_flags = compute_combination_flags(eligible)
    eligible['IsCombination'] = combination_flags

    # Group features by region
    region_ids = sorted(eligible['RegionID'].unique())
    features_by_region = {
        rid: eligible[eligible['RegionID'] == rid]
        for rid in region_ids
    }
    for rid in region_ids:
        print(f'  Region {rid}: {len(features_by_region[rid])} features')

    # No-reef mask
    mask_gdf = get_or_create_noreef_mask(eligible, coastline, regions)
    mask_geom = mask_gdf.geometry.union_all()

    # Track used features across batches within this run
    used_fids = set()

    for batch_num in batch_nums:
        print(f'\n=== Batch {batch_num:02d} ===')
        rng = np.random.default_rng(base_seed + batch_num)

        n_noreef = round(CANDIDATES_PER_BATCH * NO_REEF_FRACTION)
        n_reef = CANDIDATES_PER_BATCH - n_noreef

        candidates = []
        reef_box_sizes = []
        all_spawn_points = []

        # Reef candidates — round-robin across regions
        for i in tqdm(range(n_reef), desc='Reef candidates'):
            region_id = region_ids[i % len(region_ids)]
            region_feats = features_by_region[region_id]

            feat, fid = sample_feature_weighted(
                region_feats, l3_weights, rng, used_fids)
            used_fids.add(fid)

            bbox_geom, bbox_coords = compute_bounding_box(
                feat.geometry, rng)
            num_features = count_features_in_bbox(bbox_geom, eligible)
            difficulty = compute_difficulty(bbox_geom, eligible, num_features)
            land_frac = compute_land_fraction(bbox_geom, coastline)

            bw = bbox_coords[2] - bbox_coords[0]
            bh = bbox_coords[3] - bbox_coords[1]
            reef_box_sizes.append((bw, bh))

            seq = i + 1
            candidates.append({
                'ra_id': f'RA-{batch_num:02d}-{seq:03d}',
                'bbox_geom': bbox_geom,
                'bbox_coords': bbox_coords,
                'num_features': int(num_features),
                'difficulty': difficulty,
                'region_id': int(feat['RegionID']),
                'region_name': feat['RegionName'],
                'is_noreef': False,
                'is_combination': bool(feat.get('IsCombination', False)),
                'primary_fid': int(fid),
                'land_frac': float(land_frac),
            })

            spawn_pts = generate_spawn_points(
                feat.geometry, candidates[-1]['ra_id'], rng, coastline,
                bbox_geom)
            all_spawn_points.extend(spawn_pts)

        # No-reef candidates — keep attempting until the target count is
        # reached so the batch always contains the expected number of
        # no-reef locations and RA_IDs have no gaps.
        noreef_count = 0
        max_noreef_attempts = n_noreef * 20
        difficulties = ['Easy', 'Medium', 'Hard']
        with tqdm(total=n_noreef, desc='No-reef candidates') as pbar:
            for _attempt in range(max_noreef_attempts):
                if noreef_count >= n_noreef:
                    break
                result = generate_noreef_candidate(
                    mask_geom, coastline, eligible, reef_box_sizes, rng, regions)
                if result is None:
                    continue

                seq = n_reef + noreef_count + 1
                difficulty = difficulties[int(rng.integers(0, 3))]

                candidates.append({
                    'ra_id': f'RA-{batch_num:02d}-{seq:03d}',
                    'bbox_geom': result['bbox_geom'],
                    'bbox_coords': result['bbox_coords'],
                    'num_features': 0,
                    'difficulty': difficulty,
                    'region_id': result['region_id'],
                    'region_name': result['region_name'],
                    'is_noreef': True,
                    'is_combination': False,
                    'primary_fid': None,
                    'land_frac': result['land_frac'],
                })
                noreef_count += 1
                pbar.update(1)
        if noreef_count < n_noreef:
            print(f'  Warning: only generated {noreef_count} of {n_noreef} '
                  f'no-reef candidates after {max_noreef_attempts} attempts')

        # Write GeoPackage
        os.makedirs(CANDIDATES_DIR, exist_ok=True)
        output_path = os.path.join(
            CANDIDATES_DIR, f'{batch_num:02d}-areas.gpkg')
        write_batch_gpkg(candidates, batch_num, output_path, all_spawn_points)
        print(f'  Wrote {len(candidates)} candidates '
              f'({len(all_spawn_points)} spawn points)')

    print('\nDone.')


if __name__ == '__main__':
    main()
