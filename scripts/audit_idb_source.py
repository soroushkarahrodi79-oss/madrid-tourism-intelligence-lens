"""Network Evidence Fase 1B — formal review of the IDB register (datos.madrid.es 200215).

Reads the archived edition the pilot retrieved (resource JSON, Last-Modified
2026-11-15, SHA-256 92c0366b…) plus the archived callejero edition, and writes
data/network/idb_source_review.json. Municipal CC BY 4.0 data only: no OSM.

Questions answered (each with its denominator):
  identity     are ids, titles and detail pages unique per row?
  grouping     how many rows share a coordinate, an address, or a base name
               (title without a trailing numeral/letter suffix)?
  geometry     coordinates present, inside the municipality, and how many sit
               exactly on an official address portal (address-derived geocoding)?
  coverage     rows per district; declared district vs the polygon that contains it
  sensitivity  does collapsing rows to installations change a nearest-facility
               straight-line class at 300/500/800 m? (San Isidro portals)

Usage: PILOT_CACHE=<pilot cache> python scripts/audit_idb_source.py
"""

from __future__ import annotations

import collections
import csv
import io
import json
import math
import os
import pathlib
import re
import sys
import unicodedata

REPO = pathlib.Path(__file__).resolve().parents[1]
CACHE = pathlib.Path(os.environ.get("PILOT_CACHE", REPO / "research" / "network_accessibility_pilot" / "cache"))
OUT = REPO / "data" / "network" / "idb_source_review.json"
THRESHOLDS = (300, 500, 800)


def fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", text).strip().upper()


SUFFIX = re.compile(r"(?:[\s\-]+(?:[IVX]+|\d+|[A-Z]))+$")


def base_name(title: str) -> str:
    """'... Alameda de Osuna II' -> '... ALAMEDA DE OSUNA' (trailing numeral/letter removed)."""
    return SUFFIX.sub("", fold(title)).strip()


def main() -> int:
    from shapely.geometry import Point, shape  # noqa: PLC0415
    from shapely.ops import transform  # noqa: PLC0415
    import pyproj  # noqa: PLC0415

    fwd = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:25830", always_xy=True).transform
    prov = json.loads((CACHE / "facilities_200215.provenance.json").read_text(encoding="utf-8"))
    ckan = json.loads((CACHE / "ckan_200215-0-instalaciones-deportivas.json").read_text(encoding="utf-8"))
    ckan = ckan.get("result", ckan)
    rows = json.loads((CACHE / "facilities_200215.json").read_text(encoding="utf-8"))["@graph"]
    geo = json.loads((REPO / "data" / "geography" / "madrid_admin.geojson").read_text(encoding="utf-8"))
    feats = geo["features"]
    muni = transform(fwd, shape(next(f for f in feats if f["properties"]["geography_level"] == "municipality")["geometry"]))
    districts = [(f["properties"], transform(fwd, shape(f["geometry"]))) for f in feats if f["properties"]["geography_level"] == "district"]
    barrios = [(f["properties"], transform(fwd, shape(f["geometry"]))) for f in feats if f["properties"]["geography_level"] == "barrio"]

    # Official portals (address points) for the geocoding check and San Isidro sensitivity.
    text = (CACHE / "callejero_direccionesvigentes.csv").read_bytes().decode("cp1252")
    portal_grid: dict[tuple, list] = collections.defaultdict(list)
    san_isidro = []
    for r in csv.DictReader(io.StringIO(text), delimiter=";"):
        xs, ys = r["UTMX_ETRS"].strip(), r["UTMY_ETRS"].strip()
        if not xs or not ys or r["TIPO_NDP"].strip().upper() != "PORTAL":
            continue
        x, y = float(xs.replace(",", ".")), float(ys.replace(",", "."))
        portal_grid[(int(x // 5), int(y // 5))].append((x, y))
        if r["DISTRITO"].strip() == "11" and r["BARRIO"].strip() == "3":
            san_isidro.append((x, y))

    def nearest_portal_m(x, y):
        best = math.inf
        gx, gy = int(x // 5), int(y // 5)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for px, py in portal_grid.get((gx + dx, gy + dy), ()):
                    best = min(best, math.hypot(px - x, py - y))
        return best

    recs, no_coord = [], []
    for r in rows:
        loc = r.get("location") or {}
        if loc.get("latitude") is None or loc.get("longitude") is None:
            no_coord.append(r["id"])
            continue
        lon, lat = float(loc["longitude"]), float(loc["latitude"])
        x, y = fwd(lon, lat)
        decl = ((r.get("address") or {}).get("district") or {}).get("@id", "").rsplit("/", 1)[-1]
        recs.append({"id": r["id"], "title": r["title"], "base": base_name(r["title"]),
                     "type": (r.get("@type") or "").rsplit("/", 1)[-1],
                     "addr": fold((r.get("address") or {}).get("street-address", "")),
                     "coord": (round(lon, 7), round(lat, 7)), "x": x, "y": y, "declared_district": fold(decl)})

    inside = sum(1 for r in recs if muni.contains(Point(r["x"], r["y"])))
    for r in recs:
        p = Point(r["x"], r["y"])
        r["district"] = next((fold(pp["official_name"]) for pp, g in districts if g.contains(p)), None)
        r["portal_m"] = nearest_portal_m(r["x"], r["y"])

    def group_sizes(key):
        c = collections.Counter(key(r) for r in recs)
        return {"groups": len(c), "rows_in_shared_groups": sum(v for v in c.values() if v > 1),
                "largest_group": max(c.values()), "size_histogram": dict(sorted(collections.Counter(c.values()).items()))}

    by_base = collections.defaultdict(list)
    for r in recs:
        by_base[r["base"]].append(r)
    spread = []
    for members in by_base.values():
        if len(members) > 1:
            spread.append(max(math.hypot(a["x"] - b["x"], a["y"] - b["y"]) for a in members for b in members))
    spread.sort()

    def norm_dist(s):
        return fold(s).replace(" ", "").replace("-", "")
    # The district @id ends in ".../Distrito/" (no name) when the publisher left it blank.
    declared_missing = [r for r in recs if r["declared_district"] in ("", "DISTRITO")]
    mismatch = [r for r in recs if r["district"] and r not in declared_missing
                and norm_dist(r["declared_district"]) != norm_dist(r["district"])]

    # Sensitivity: San Isidro portals, straight-line nearest within the 1 km catchment set.
    si_barrio = next(g for pp, g in barrios if pp["official_id"] == "113")
    catch = si_barrio.buffer(1000)
    rows_c = [r for r in recs if catch.contains(Point(r["x"], r["y"]))]
    access = {}
    for r in rows_c:
        access.setdefault(r["coord"], r)
    inst = {}
    for r in sorted(rows_c, key=lambda r: r["id"]):
        inst.setdefault(r["base"], r)

    def nearest(points, x, y):
        return min(math.hypot(p["x"] - x, p["y"] - y) for p in points)
    changes = {str(t): {"rows_vs_access_points": 0, "installation_representative_vs_access_points": 0} for t in THRESHOLDS}
    for x, y in san_isidro:
        d_rows = nearest(rows_c, x, y)
        d_acc = nearest(access.values(), x, y)
        d_inst = nearest(inst.values(), x, y)
        for t in THRESHOLDS:
            if (d_rows <= t) != (d_acc <= t):
                changes[str(t)]["rows_vs_access_points"] += 1
            if (d_inst <= t) != (d_acc <= t):
                changes[str(t)]["installation_representative_vs_access_points"] += 1

    review = {
        "schema": "network-evidence-idb-review/1",
        "source": {
            "dataset": "https://datos.madrid.es/dataset/200215-0-instalaciones-deportivas",
            "title": ckan.get("title"),
            "licence": ckan.get("license_title"),
            "metadata_modified": ckan.get("metadata_modified"),
            "declared_update_frequency": ckan.get("frequency"),
            "resource": prov["url"],
            "resource_last_modified": prov.get("http_last_modified"),
            "retrieved_at": prov["first_retrieved_at"],
            "sha256": prov["sha256"],
            "catalogue_statement": "about 475 basic installations, usually free use, one sport each (e.g. a football or basketball court); distinct from the ~70 municipal sports centres (dataset 200186)",
        },
        "identity": {
            "rows": len(rows), "unique_ids": len({r["id"] for r in rows}),
            "unique_titles": len({r["title"] for r in rows}),
            "unique_detail_pages": len({r.get("relation") for r in rows}),
            "type_distribution": dict(collections.Counter((r.get("@type") or "").rsplit("/", 1)[-1] for r in rows).most_common()),
        },
        "grouping": {
            "by_identical_coordinate": group_sizes(lambda r: r["coord"]),
            "by_street_address": group_sizes(lambda r: r["addr"]),
            "by_base_name": group_sizes(lambda r: r["base"]),
            "base_name_rule": "title folded to ASCII upper case with a trailing roman/arabic numeral or single-letter suffix removed",
            "spread_m_within_shared_base_names": {"groups": len(spread), "median": round(spread[len(spread) // 2], 1) if spread else None,
                                                  "max": round(spread[-1], 1) if spread else None},
        },
        "geometry": {
            "rows_without_coordinates": len(no_coord),
            "rows_inside_municipality": inside, "rows_with_coordinates": len(recs),
            "rows_within_1m_of_an_official_portal": sum(1 for r in recs if r["portal_m"] <= 1.0),
            "rows_within_5m_of_an_official_portal": sum(1 for r in recs if r["portal_m"] <= 5.0),
            "meaning": "A coordinate that coincides with an address portal is address-derived geocoding: it is a representative point, not a surveyed entrance. No access or entrance geometry is published.",
        },
        "coverage": {
            "rows_by_polygon_district": dict(collections.Counter(r["district"] for r in recs).most_common()),
            "declared_district_missing": len(declared_missing),
            "declared_vs_polygon_district_mismatches": len(mismatch),
            "mismatch_examples": [{"id": r["id"], "declared": r["declared_district"], "polygon": r["district"]} for r in mismatch[:5]],
        },
        "sensitivity_san_isidro": {
            "portals": len(san_isidro),
            "catchment_rows": len(rows_c), "catchment_access_points": len(access), "catchment_installations_by_base_name": len(inst),
            "straight_line_class_changes": changes,
            "reading": "Collapsing identical coordinates cannot change a nearest distance (same point). Collapsing rows to one point per base name moves the representative point and can change classes; the count above measures how much.",
        },
    }
    OUT.write_text(json.dumps(review, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: review[k] for k in ("identity", "grouping", "geometry")}, ensure_ascii=False)[:2500])
    print(json.dumps(review["coverage"]["declared_vs_polygon_district_mismatches"]), json.dumps(review["sensitivity_san_isidro"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
