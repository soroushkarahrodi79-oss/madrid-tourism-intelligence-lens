"""Network Evidence Fase 1B — pre-registered selection of contrast barrios.

The rule below was committed BEFORE any network distance was computed for a new
barrio (see docs/NETWORK_EVIDENCE_V1.md §11). Its inputs are territorial only:
official geography, official address portals, the IDB register and the length of
mapped at-grade fragmenting infrastructure. No input is a distance to a facility,
a network measure or a ratio, so the rule cannot have been fitted to an outcome.

RULE (fixed):
  Universe   the 131 current official barrios.
  Eligible   E1 edge: the barrio buffered by 1,000 m lies inside the municipality
                (the IDB register and callejero stop at the municipal boundary);
             E2 data: >= 500 official portals and >= 5 IDB access points within
                1,000 m of the barrio;
             E3 not 113 San Isidro (already measured; kept as the reference).
  B          fragmentation: km of at-grade (no tunnel/bridge/covered tag) OSM
             railway (rail, light_rail, narrow_gauge), highway (motorway, trunk
             and their links) and waterway (river, canal) inside the barrio, per km².
  F          IDB access points (distinct published coordinates) within the barrio
             + 1,000 m, per km² of that buffer.
  M          official portals per km² of the barrio (morphology/density proxy).
  Cells      B_high: B >= 75th percentile of eligible B;  B_low: B == 0.
             F_high: F >= median eligible F;  F_low: F < median.
  Choice     in each of the 4 cells, the barrio whose log(M) is closest to the
             median log(M) of all eligible barrios (holds density roughly
             constant so cells differ mainly in B and F); ties -> lower code.
             An empty cell yields no barrio (fewer than four, reported).
  Vintage    OSM state 2026-11-16T17:20:19Z (the archived San Isidro extract's
             timestamp_osm_base), via an Overpass attic query.

Writes data/network/area_selection_1b.json (decision + the selected barrios'
inputs) and keeps the full per-barrio table in the git-ignored local folder.

Usage: PILOT_CACHE=<pilot cache> python scripts/select_network_evidence_areas.py
"""

from __future__ import annotations

import collections
import csv
import io
import json
import math
import os
import pathlib
import statistics
import sys

REPO = pathlib.Path(__file__).resolve().parents[1]
PILOT_CACHE = pathlib.Path(os.environ.get("PILOT_CACHE", REPO / "research" / "network_accessibility_pilot" / "cache"))
LOCAL = REPO / "data" / "network" / "local"
OUT = REPO / "data" / "network" / "area_selection_1b.json"
OSM_DATE = "2026-11-16T17:20:19Z"
MUNI_BBOX = (40.30, -3.90, 40.65, -3.50)  # south, west, north, east
EDGE_BUFFER_M = 1000.0
MIN_PORTALS = 500
MIN_ACCESS_POINTS = 5
REFERENCE = "113"

BARRIER_QUERY = (
    f'[out:json][timeout:900][date:"{OSM_DATE}"];'
    "({bbox_way_rail}{bbox_way_road}{bbox_way_water});(._;>;);out body qt;"
)


def barrier_query(bbox) -> str:
    b = "({:.4f},{:.4f},{:.4f},{:.4f})".format(*bbox)
    return BARRIER_QUERY.format(
        bbox_way_rail=f'way["railway"~"^(rail|light_rail|narrow_gauge)$"]{b};',
        bbox_way_road=f'way["highway"~"^(motorway|motorway_link|trunk|trunk_link)$"]{b};',
        bbox_way_water=f'way["waterway"~"^(river|canal)$"]{b};',
    )


def at_grade(tags: dict) -> bool:
    return all((tags.get(k) or "no").strip() == "no" for k in ("tunnel", "bridge", "covered"))


def percentile(values, q):
    s = sorted(values)
    k = (len(s) - 1) * q
    lo, hi = math.floor(k), math.ceil(k)
    return s[lo] if lo == hi else s[lo] + (s[hi] - s[lo]) * (k - lo)


def choose(cells: dict, median_log_m: float) -> dict:
    """Pure: the pre-registered within-cell choice (closest log(M) to the median; ties by code)."""
    chosen = {}
    for cell, members in cells.items():
        if members:
            chosen[cell] = min(members, key=lambda b: (abs(math.log(b["M"]) - median_log_m), b["code"]))
    return chosen


def main() -> int:
    sys.path.insert(0, str(REPO / "research" / "network_accessibility_pilot"))
    os.environ["PILOT_CACHE"] = str(LOCAL / "cache")
    import pilot_common  # noqa: PLC0415
    import pyproj  # noqa: PLC0415
    from shapely.geometry import LineString, Point, shape  # noqa: PLC0415
    from shapely.ops import transform  # noqa: PLC0415

    fwd = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:25830", always_xy=True).transform
    geo = json.loads((REPO / "data" / "geography" / "madrid_admin.geojson").read_text(encoding="utf-8"))
    muni = transform(fwd, shape(next(f for f in geo["features"] if f["properties"]["geography_level"] == "municipality")["geometry"]))
    barrios = [(f["properties"], transform(fwd, shape(f["geometry"]))) for f in geo["features"] if f["properties"]["geography_level"] == "barrio"]

    hit = pilot_common.retrieve(pilot_common.OVERPASS_URL if hasattr(pilot_common, "OVERPASS_URL") else "https://overpass-api.de/api/interpreter",
                                "osm_barriers_madrid_20261116", method="POST", data={"data": barrier_query(MUNI_BBOX)}, suffix=".json")
    osm = json.loads(hit["path"].read_text(encoding="utf-8"))
    base = (osm.get("osm3s") or {}).get("timestamp_osm_base")
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in osm["elements"] if e["type"] == "node"}
    lines = []
    for e in osm["elements"]:
        if e["type"] == "way" and at_grade(e.get("tags") or {}):
            pts = [fwd(*nodes[n]) for n in e.get("nodes", []) if n in nodes]
            if len(pts) >= 2:
                lines.append(LineString(pts))

    rows = json.loads((PILOT_CACHE / "facilities_200215.json").read_text(encoding="utf-8"))["@graph"]
    access = {}
    for r in rows:
        loc = r.get("location") or {}
        if loc.get("latitude") is not None:
            key = (round(float(loc["longitude"]), 7), round(float(loc["latitude"]), 7))
            access.setdefault(key, Point(*fwd(*key)))
    portals = collections.Counter()
    text = (PILOT_CACHE / "callejero_direccionesvigentes.csv").read_bytes().decode("cp1252")
    for r in csv.DictReader(io.StringIO(text), delimiter=";"):
        if r["TIPO_NDP"].strip().upper() == "PORTAL" and r["UTMX_ETRS"].strip():
            portals[(int(r["DISTRITO"]), int(r["BARRIO"]))] += 1

    table = []
    for props, poly in barrios:
        code = props["official_id"]
        km2 = poly.area / 1e6
        buf = poly.buffer(EDGE_BUFFER_M)
        n_portals = portals[(int(code[:2]), int(code[2:]))]
        n_access = sum(1 for p in access.values() if buf.contains(p))
        barrier_km = sum(line.intersection(poly).length for line in lines) / 1000.0
        table.append({
            "code": code, "name": props["official_name"], "district": props["parent_name"], "area_km2": round(km2, 4),
            "portals": n_portals, "access_points_1km": n_access,
            "B": round(barrier_km / km2, 4), "F": round(n_access / (buf.area / 1e6), 4), "M": round(n_portals / km2, 2),
            "E1_edge_inside_municipality": bool(muni.buffer(1.0).contains(buf)),
            "E2_data": n_portals >= MIN_PORTALS and n_access >= MIN_ACCESS_POINTS,
            "E3_not_reference": code != REFERENCE,
        })
    eligible = [b for b in table if b["E1_edge_inside_municipality"] and b["E2_data"] and b["E3_not_reference"]]
    b75 = percentile([b["B"] for b in eligible], 0.75)
    f50 = statistics.median(b["F"] for b in eligible)
    m_log = statistics.median(math.log(b["M"]) for b in eligible)
    cells = {"B_high_F_high": [], "B_high_F_low": [], "B_low_F_high": [], "B_low_F_low": []}
    for b in eligible:
        bcls = "B_high" if b["B"] >= b75 and b["B"] > 0 else ("B_low" if b["B"] == 0 else None)
        if bcls:
            cells[f"{bcls}_{'F_high' if b['F'] >= f50 else 'F_low'}"].append(b)
    chosen = choose(cells, m_log)
    reference = next(b for b in table if b["code"] == REFERENCE)

    LOCAL.mkdir(parents=True, exist_ok=True)
    (LOCAL / "area_selection_table_1b.json").write_text(json.dumps(table, ensure_ascii=False, indent=1), encoding="utf-8")
    decision = {
        "schema": "network-evidence-area-selection/1",
        "rule": __doc__.split("RULE (fixed):", 1)[1].split("Writes data/", 1)[0].strip(),
        "osm_barrier_extract": {"query_date": OSM_DATE, "timestamp_osm_base": base, "sha256": hit["provenance"]["sha256"], "licence": "ODbL 1.0 (kept local)"},
        "counts": {"barrios": len(table), "eligible": len(eligible),
                   "failing_E1_edge": sum(1 for b in table if not b["E1_edge_inside_municipality"]),
                   "failing_E2_data": sum(1 for b in table if not b["E2_data"])},
        "cut_points": {"B_p75": round(b75, 4), "F_median": round(f50, 4), "M_median": round(math.exp(m_log), 2)},
        "cell_sizes": {k: len(v) for k, v in cells.items()},
        "selected": {cell: {k: b[k] for k in ("code", "name", "district", "B", "F", "M", "portals", "access_points_1km")} for cell, b in chosen.items()},
        "reference": {k: reference[k] for k in ("code", "name", "district", "B", "F", "M", "portals", "access_points_1km")},
        "representativeness": "Four contrast barrios chosen by rule; not a sample of Madrid. No result generalises to the city.",
    }
    OUT.write_text(json.dumps(decision, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: decision[k] for k in ("counts", "cut_points", "cell_sizes", "selected", "reference")}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
