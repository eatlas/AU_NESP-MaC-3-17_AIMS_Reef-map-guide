"""
05-fetch-layer-extents.py — Fetch WMTS layer bounding boxes.

Fetches the GetCapabilities document from the configured WMTS server,
parses the WGS84BoundingBox for each layer listed in config.WMTS_LAYERS,
and writes docs/data/layer-extents.json.

Re-run manually when layers are added or changed. Not part of the
automated build pipeline.
"""

import json
import os
import sys
from xml.etree import ElementTree

import requests

from config import REPO_ROOT, WMTS_CAPABILITIES_URL, WMTS_LAYERS

OWS_NS = 'http://www.opengis.net/ows/1.1'
WMTS_NS = 'http://www.opengis.net/wmts/1.0'

OUTPUT_PATH = os.path.join(REPO_ROOT, 'docs', 'data', 'layer-extents.json')


def fetch_capabilities() -> ElementTree.Element:
    """Fetch and parse the WMTS GetCapabilities XML."""
    print(f'Fetching: {WMTS_CAPABILITIES_URL}')
    resp = requests.get(WMTS_CAPABILITIES_URL, timeout=60)
    resp.raise_for_status()
    return ElementTree.fromstring(resp.content)


def parse_layer_extents(root: ElementTree.Element) -> dict:
    """Extract WGS84BoundingBox for each configured layer."""
    # Build lookup: server layer name -> WGS84 bbox [west, south, east, north]
    layer_bboxes: dict[str, list[float]] = {}

    contents = root.find(f'{{{WMTS_NS}}}Contents')
    if contents is None:
        sys.exit('ERROR: No <Contents> element found in GetCapabilities response.')

    for layer_el in contents.findall(f'{{{WMTS_NS}}}Layer'):
        identifier_el = layer_el.find(f'{{{OWS_NS}}}Identifier')
        if identifier_el is None or identifier_el.text is None:
            continue
        layer_name = identifier_el.text.strip()

        bbox_el = layer_el.find(f'{{{OWS_NS}}}WGS84BoundingBox')
        if bbox_el is None:
            continue

        lower = bbox_el.find(f'{{{OWS_NS}}}LowerCorner')
        upper = bbox_el.find(f'{{{OWS_NS}}}UpperCorner')
        if lower is None or upper is None or lower.text is None or upper.text is None:
            continue

        west, south = [float(x) for x in lower.text.strip().split()]
        east, north = [float(x) for x in upper.text.strip().split()]
        layer_bboxes[layer_name] = [west, south, east, north]

    return layer_bboxes


def main():
    root = fetch_capabilities()
    server_bboxes = parse_layer_extents(root)

    result: dict[str, list[float]] = {}
    for app_key, server_name in WMTS_LAYERS.items():
        if server_name in server_bboxes:
            result[app_key] = server_bboxes[server_name]
            print(f'  {app_key}: {result[app_key]}')
        else:
            print(f'  WARNING: Layer "{server_name}" not found in GetCapabilities.')

    if not result:
        sys.exit('ERROR: No layer extents found. Check WMTS_LAYERS configuration.')

    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, 'w') as f:
        json.dump(result, f, indent=2)
    print(f'\nWrote {OUTPUT_PATH}')


if __name__ == '__main__':
    main()
