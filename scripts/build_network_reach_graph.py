"""Level 2B: build the LOCAL-ONLY reach graph for one barrio.

Reads the area cache of the Network Evidence builder (same OSM extract, same
municipal bytes) and writes, under the git-ignored data/network/local/reach/:

  barrio-<code>-graph.json       OSM only: nodes and segments (ODbL 1.0)
  barrio-<code>-facilities.json  municipal IDB access points only (CC BY 4.0)
  manifest.json                  their SHA-256 fingerprints

The two sources are never merged into one file; snapping happens in the browser.
The filter, graph construction and segment order are run_pilot's baseline, so the
browser's distances can be checked against the offline measure. Nothing here is
published: docs/NETWORK_REACH_V1.md, "Licencias".

Usage:
    py -3.14 scripts/build_network_reach_graph.py --cache <area cache dir>
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parents[1]
PILOT_DIR = REPO / "research" / "network_accessibility_pilot"
OUT_DIR = REPO / "data" / "network" / "local" / "reach"

AREA = "113"
OSM_DATE = "2026-11-16T17:20:19Z"
ARCHIVE_DOI = "10.5281/zenodo.24288645"
PILOT_EXTRACT_SHA256 = "74416526312589d95fc5857c9469850545ec0649abbb197c49faca548d085edf"
# A point inside the barrio with a reach up to MAX_REACH_M cannot leave the
# network buffer (1,600 m) nor miss a facility of the catchment (1,000 m).
MAX_REACH_M = 1000


def canonical(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def write(path: pathlib.Path, value) -> dict:
    data = canonical(value)
    path.write_bytes(data)
    return {"path": f"data/network/local/reach/{path.name}", "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", required=True, help="Network Evidence area cache (data/network/local/cache/area-113)")
    args = parser.parse_args(argv)
    cache = pathlib.Path(args.cache).resolve()
    os.environ["PILOT_CACHE"] = str(cache)
    sys.path.insert(0, str(PILOT_DIR))
    import pilot_common  # noqa: PLC0415
    import run_pilot  # noqa: PLC0415

    run_pilot.STUDY_BARRIO_ID = AREA
    s2 = run_pilot.stage_s2()
    bbox = s2["_internal"]["bbox_wgs84"]
    osm = run_pilot.fetch_osm(bbox)  # cache hit only
    sha = osm["provenance"]["sha256"]
    if sha != PILOT_EXTRACT_SHA256:
        raise SystemExit("OSM extract SHA-256 differs from the archived extract (Zenodo)")

    built = run_pilot.build_graph(osm["body"], run_pilot.VARIANTS[0])
    graph, segments = built["graph"], built["segments"]

    # Compact form: centimetre offsets from a whole-metre origin. Segment order is
    # the builder's own (the snapping tie-break depends on it).
    x0 = int(min(x for x, _ in graph.pos.values()))
    y0 = int(min(y for _, y in graph.pos.values()))
    index: dict = {}
    nodes: list[int] = []
    edges: list[int] = []
    for a, b in segments:
        for key in (a, b):
            if key not in index:
                index[key] = len(index)
                x, y = graph.pos[key]
                nodes.extend((round((x - x0) * 100), round((y - y0) * 100)))
        edges.extend((index[a], index[b]))

    # The official barrio polygon must sit far enough inside the queried rectangle.
    sw = pilot_common.to_metric(bbox["west"], bbox["south"])
    ne = pilot_common.to_metric(bbox["east"], bbox["north"])
    inner = s2["_internal"]["study_geom"].bounds
    margin = min(inner[0] - sw[0], inner[1] - sw[1], ne[0] - inner[2], ne[1] - inner[3])
    if margin < MAX_REACH_M + 100:
        raise SystemExit(f"barrio-to-extract margin {margin:.0f} m does not cover {MAX_REACH_M} m")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    graph_entry = write(OUT_DIR / f"barrio-{AREA}-graph.json", {
        "schema": "network-reach-graph/1",
        "area_id": f"BARRIO:{AREA}",
        "crs": "EPSG:25830",
        "unit": "cm",
        "origin_m": [x0, y0],
        "nodes": nodes,
        "edges": edges,
        "osm": {
            "state_date": OSM_DATE,
            "extract_sha256": sha,
            "archive_doi": ARCHIVE_DOI,
            "filter_rule": "research/network_accessibility_pilot/run_pilot.py, variant 'baseline'",
        },
        "licence": "ODbL-1.0",
        "attribution": "Walking network (c) OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright",
    })

    municipal = json.loads((cache / "facilities_200215.provenance.json").read_text(encoding="utf-8"))
    facility_entry = write(OUT_DIR / f"barrio-{AREA}-facilities.json", {
        "schema": "network-reach-facilities/1",
        "area_id": f"BARRIO:{AREA}",
        "category": "IDB_200215",
        "crs": "EPSG:25830",
        "facilities": [
            {"id": a["access_point_id"], "title": a["title"], "x": round(a["x"], 2), "y": round(a["y"], 2)}
            for a in sorted(s2["_internal"]["access_points"], key=lambda a: a["access_point_id"])
        ],
        "source": {"dataset": "200215-0-instalaciones-deportivas", "sha256": municipal.get("sha256"), "retrieved_at": municipal.get("retrieved_at")},
        "licence": "CC-BY-4.0",
        "attribution": "Instalaciones deportivas (c) Ayuntamiento de Madrid, CC BY 4.0",
    })

    (OUT_DIR / "manifest.json").write_bytes(canonical({
        "schema": "network-reach-manifest/1",
        "publication_status": "LOCAL_ONLY",
        "publication_blocker": "Distribution of the OSM-derived graph awaits the owner's licence decision (docs/NETWORK_REACH_V1.md).",
        "areas": [{
            "id": f"BARRIO:{AREA}", "name": "San Isidro", "max_reach_m": MAX_REACH_M,
            "graph": graph_entry, "facilities": facility_entry,
        }],
    }))

    print(json.dumps({
        "nodes": len(index), "segments": len(segments), "graph_bytes": graph_entry["bytes"],
        "facilities_bytes": facility_entry["bytes"], "facilities": len(s2["_internal"]["access_points"]),
        "total_length_km": built["stats"]["graph_total_length_km"], "min_margin_barrio_to_extract_m": round(margin, 1),
        "graph_sha256": graph_entry["sha256"],
    }, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
