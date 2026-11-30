"""Level 2B: build the LOCAL-ONLY reach graph for one barrio.

The graph is built from ONE input, the archived OpenStreetMap extract
(Zenodo 10.5281/zenodo.24288645). No municipal record enters it:

  barrio-113-graph.json       OSM only: nodes and segments (ODbL 1.0)

With --cache (the Network Evidence area cache) the municipal facility file and the
manifest the app reads are written too:

  barrio-113-facilities.json  municipal IDB access points only (CC BY 4.0)
  manifest.json               SHA-256 of both

Both land under the git-ignored data/network/local/reach/. The filter, graph
construction and segment order are run_pilot's baseline, so the browser's distances
can be checked against the offline measure. Nothing here is published:
docs/NETWORK_REACH_V1.md, "Licencias".

Usage:
    py -3.14 scripts/build_network_reach_graph.py --extract <osm_highway_extract.json>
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
GEOGRAPHY = REPO / "data" / "geography" / "madrid_admin.geojson"

AREA = "113"
GRAPH_VERSION = "1.0.0"
OSM_DATE = "2026-11-16T17:20:19Z"
ARCHIVE_DOI = "10.5281/zenodo.24288645"
ARCHIVE_QUERY = '[out:json][timeout:900][date:"2026-11-16T17:20:19Z"];way(40.373931,-3.759517,40.420115,-3.696278)["highway"];(._;>;);out body qt;'
EXTRACT_SHA256 = "74416526312589d95fc5857c9469850545ec0649abbb197c49faca548d085edf"
EXTRACT_BBOX = (40.373931, -3.759517, 40.420115, -3.696278)  # south, west, north, east
ODBL_URI = "https://opendatacommons.org/licenses/odbl/1-0/"
DBCL_URI = "https://opendatacommons.org/licenses/dbcl/1-0/"
ATTRIBUTION = "Walking network (c) OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright"
FILTER_RULE = "research/network_accessibility_pilot/run_pilot.py, variant 'baseline'"
# A point inside the barrio with a reach up to MAX_REACH_M cannot leave the
# network buffer (1,600 m) nor miss a facility of the catchment (1,000 m).
MAX_REACH_M = 1000


def canonical(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def write(path: pathlib.Path, value) -> dict:
    data = canonical(value)
    path.write_bytes(data)
    return {"path": f"data/network/local/reach/{path.name}", "sha256": sha256(data), "bytes": len(data)}


def pilot_modules():
    sys.path.insert(0, str(PILOT_DIR))
    import pilot_common  # noqa: PLC0415
    import run_pilot  # noqa: PLC0415

    return run_pilot, pilot_common


def barrio_margin_m(pilot_common) -> float:
    """Smallest distance from the official barrio to the edge of the queried rectangle."""
    features = json.loads(GEOGRAPHY.read_text(encoding="utf-8"))["features"]
    barrio = next(f for f in features if f["properties"]["geography_level"] == "barrio" and f["properties"]["official_id"] == AREA)
    geometry = barrio["geometry"]
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    points = [pilot_common.to_metric(lon, lat) for rings in polygons for lon, lat, *_ in rings[0]]
    south, west, north, east = EXTRACT_BBOX
    sw = pilot_common.to_metric(west, south)
    ne = pilot_common.to_metric(east, north)
    return min(min(p[0] for p in points) - sw[0], min(p[1] for p in points) - sw[1],
               ne[0] - max(p[0] for p in points), ne[1] - max(p[1] for p in points))


def graph_document(extract: pathlib.Path) -> tuple[dict, dict]:
    """The OSM-only graph and its statistics. Refuses any other extract."""
    raw = extract.read_bytes()
    if sha256(raw) != EXTRACT_SHA256:
        raise SystemExit("OSM extract SHA-256 differs from the archived extract (Zenodo)")
    run_pilot, pilot_common = pilot_modules()
    margin = barrio_margin_m(pilot_common)
    if margin < MAX_REACH_M + 100:
        raise SystemExit(f"barrio-to-extract margin {margin:.0f} m does not cover {MAX_REACH_M} m")
    built = run_pilot.build_graph(json.loads(raw.decode("utf-8")), run_pilot.VARIANTS[0])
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

    document = {
        "schema": "network-reach-graph/1",
        "title": "Walking graph of San Isidro (Madrid) and its surroundings, derived from OpenStreetMap",
        "version": GRAPH_VERSION,
        "area_id": f"BARRIO:{AREA}",
        "crs": "EPSG:25830",
        "unit": "cm",
        "origin_m": [x0, y0],
        "nodes": nodes,
        "edges": edges,
        "osm": {
            "state_date": OSM_DATE,
            "extract_sha256": EXTRACT_SHA256,
            "archive_doi": ARCHIVE_DOI,
            "attic_query": ARCHIVE_QUERY,
            "filter_rule": FILTER_RULE,
        },
        "licence": "ODbL-1.0",
        "licence_uri": ODBL_URI,
        "contents_licence_uri": DBCL_URI,
        "attribution": ATTRIBUTION,
    }
    stats = {"nodes": len(index), "segments": len(segments), "total_length_km": built["stats"]["graph_total_length_km"],
             "min_margin_barrio_to_extract_m": round(margin, 1), "ways_retained": built["stats"]["ways_retained"]}
    return document, stats


def facilities_document(cache: pathlib.Path) -> dict:
    """Municipal IDB access points only (CC BY 4.0), from the area cache."""
    os.environ["PILOT_CACHE"] = str(cache)
    run_pilot, _ = pilot_modules()
    run_pilot.STUDY_BARRIO_ID = AREA
    s2 = run_pilot.stage_s2()
    source = json.loads((cache / "facilities_200215.provenance.json").read_text(encoding="utf-8"))
    return {
        "schema": "network-reach-facilities/1",
        "area_id": f"BARRIO:{AREA}",
        "category": "IDB_200215",
        "crs": "EPSG:25830",
        "facilities": [
            {"id": a["access_point_id"], "title": a["title"], "x": round(a["x"], 2), "y": round(a["y"], 2)}
            for a in sorted(s2["_internal"]["access_points"], key=lambda a: a["access_point_id"])
        ],
        "source": {"dataset": "200215-0-instalaciones-deportivas", "sha256": source.get("sha256"), "retrieved_at": source.get("first_retrieved_at") or source.get("retrieved_at")},
        "licence": "CC-BY-4.0",
        "attribution": "Instalaciones deportivas (c) Ayuntamiento de Madrid, CC BY 4.0",
        "changes": "Records within 1,000 m of the barrio; identical coordinates merged into one access point; reprojected to EPSG:25830 and rounded to 1 cm; only id, title and coordinates kept.",
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extract", help="the archived OSM extract (decompressed); default: <cache>/osm_highway_extract.json")
    parser.add_argument("--cache", help="Network Evidence area cache (data/network/local/cache/area-113)")
    parser.add_argument("--out", default=str(OUT_DIR))
    args = parser.parse_args(argv)
    if not args.extract and not args.cache:
        parser.error("give --extract (graph only) or --cache (graph, facilities and manifest)")
    cache = pathlib.Path(args.cache).resolve() if args.cache else None
    out = pathlib.Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)

    document, stats = graph_document(pathlib.Path(args.extract).resolve() if args.extract else cache / "osm_highway_extract.json")
    graph_entry = write(out / f"barrio-{AREA}-graph.json", document)
    summary = {**stats, "graph_bytes": graph_entry["bytes"], "graph_sha256": graph_entry["sha256"]}

    if cache:
        facilities = facilities_document(cache)
        facility_entry = write(out / f"barrio-{AREA}-facilities.json", facilities)
        (out / "manifest.json").write_bytes(canonical({
            "schema": "network-reach-manifest/1",
            "publication_status": "LOCAL_ONLY",
            "publication_blocker": "Distribution of the OSM-derived graph awaits the owner's licence decision (docs/NETWORK_REACH_V1.md).",
            "areas": [{"id": f"BARRIO:{AREA}", "name": "San Isidro", "max_reach_m": MAX_REACH_M, "graph": graph_entry, "facilities": facility_entry}],
        }))
        summary.update({"facilities": len(facilities["facilities"]), "facilities_sha256": facility_entry["sha256"]})

    print(json.dumps(summary, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
