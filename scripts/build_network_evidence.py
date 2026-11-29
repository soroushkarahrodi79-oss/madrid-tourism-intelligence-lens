"""Network Evidence Level 1 builder — proximity gap (Fase 1A, San Isidro, IDB).

WHAT THIS IS. An offline builder that turns the committed Network
Accessibility pilot (research/network_accessibility_pilot/, #190) into one
per-area artifact the Lens app can read: for every official address portal of
the area, the straight-line and modelled-network distance to the nearest
municipal basic sports facility (IDB, register 200215), a class at 300 / 500 /
800 m, the stability of that class across the pilot's valid network variants,
and the barrier hints that the OSM attributes in the extract can support.

It REUSES the pilot. Extraction rules, snapping, the multi-source Dijkstra and
the seven variants are the pilot's own code (`run_pilot.measure`), run over the
pilot's own cached bytes. Nothing is re-derived here; this file adds the
per-portal classification, the robustness rule, the denominator ledger, the
barrier hints and the artifact contract.

WHAT IT IS NOT. Not a router, not a walkability or accessibility score, not a
travel time, not the municipal indicator I.Gn.2.1.2 (see docs/NETWORK_EVIDENCE_V1.md).

PUBLICATION. The per-portal artifact joins official CC BY 4.0 records with
values computed over an ODbL-licensed OSM graph. Its ODbL classification
(Produced Work vs Derivative Database / Collective Database) is unresolved, so
it is written to the git-ignored `data/network/local/` and is NOT published.
Only the manifest (identities, fingerprints, publication status — no OSM-derived
values) is committed.

Usage (regenerate; needs pyproj 3.7.2 + shapely 2.1.2, see requirements-build.txt):

    PILOT_CACHE=<pilot cache dir> python scripts/build_network_evidence.py
    python scripts/build_network_evidence.py --verify   # rebuild and compare SHA-256

The pure functions below are standard-library only and are unit-tested in
tests/test_network_evidence_builder.py without any third-party package.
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
LOCAL_DIR = REPO / "data" / "network" / "local"
MANIFEST_PATH = REPO / "data" / "network" / "manifest.json"

SCHEMA = "network-evidence/1"
CATEGORY_ID = "IDB_200215"
# Fase 1B: the reference barrio + the four contrast barrios chosen by the
# pre-registered rule (data/network/area_selection_1b.json).
AREAS = ("113", "174", "052", "115", "045")
REFERENCE_AREA = "113"
# One OSM state for every area: the archived San Isidro extract's base time,
# re-queried with Overpass attic queries (checked element-for-element on 113).
OSM_DATE = "2026-11-16T17:20:19Z"
PILOT_EXTRACT_SHA256 = "74416526312589d95fc5857c9469850545ec0649abbb197c49faca548d085edf"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
# Municipal source files reused byte-for-byte for every area (same editions).
MUNICIPAL_CACHE_FILES = (
    "callejero_direccionesvigentes.csv", "callejero_direccionesvigentes.provenance.json",
    "ckan_213605-0-callejero-oficial-madrid.json", "ckan_213605-0-callejero-oficial-madrid.provenance.json",
    "ckan_200215-0-instalaciones-deportivas.json", "ckan_200215-0-instalaciones-deportivas.provenance.json",
    "facilities_200215.json", "facilities_200215.provenance.json",
)


def area_id(code: str) -> str:
    return f"BARRIO:{code}"


def artifact_name(code: str) -> str:
    return f"barrio-{code}-idb.json"


def artifact_rel(code: str) -> str:
    return f"data/network/local/{artifact_name(code)}"


def highway_query(bbox: dict) -> str:
    """The pilot's extract query, pinned to OSM_DATE (attic)."""
    return (f'[out:json][timeout:900][date:"{OSM_DATE}"];'
            f'way({bbox["south"]:.6f},{bbox["west"]:.6f},{bbox["north"]:.6f},{bbox["east"]:.6f})["highway"];'
            "(._;>;);out body qt;")


def barrier_query(bbox: dict) -> str:
    """Fragmenting features for barrier hints, same bbox and OSM_DATE."""
    b = f'({bbox["south"]:.6f},{bbox["west"]:.6f},{bbox["north"]:.6f},{bbox["east"]:.6f})'
    return (f'[out:json][timeout:900][date:"{OSM_DATE}"];('
            f'way["railway"~"^(rail|light_rail|narrow_gauge)$"]{b};'
            f'way["highway"~"^(motorway|motorway_link|trunk|trunk_link)$"]{b};'
            f'way["waterway"~"^(river|canal)$"]{b};'
            f'way["barrier"~"^(fence|wall|retaining_wall)$"]{b};'
            ");(._;>;);out body qt;")

THRESHOLDS_M = (300, 500, 800)

# Classes. A class is only ever assigned to a MEASURED origin; every other
# origin is NOT_EVALUABLE, never "outside".
IN_BOTH = "IN_BOTH"            # within the threshold by straight line AND by network
GAP = "GAP"                    # within by straight line, NOT within by network
OUTSIDE = "OUTSIDE"            # not within by straight line (hence not by network)
NOT_EVALUABLE = "NOT_EVALUABLE"  # no network distance (not snapped / unreachable)
CLASSES = (IN_BOTH, GAP, OUTSIDE, NOT_EVALUABLE)

ROBUST = "ROBUST"
SENSITIVE = "SENSITIVE"

# Pilot acceptance criteria applied PER VARIANT to decide which variants are a
# valid measurement (RESULTS.md §2, §3.5). Fixed before this builder ran.
A1_MIN_SNAPPED_PCT = 95.0
A3_MAX_UNMEASURED_PCT = 5.0

# Robustness is assessed against ONE fixed set of variants in every area, so
# "robust" and "sensitive" mean the same thing across barrios. Fase 1B found that
# strict_pedestrian (and snap_15m) are valid in some barrios only (e.g. 045 Lista,
# where pavements are mapped separately); letting the set vary by area made
# sensitivity incomparable. Their per-area validity is reported as fitness.
ROBUSTNESS_VARIANTS = ("no_steps", "permissive_access", "snap_50m", "facility_buffer_500m")

# Highway classes the pilot excludes from the walking network outright; an
# at-grade crossing of one by the straight segment is a barrier HINT.
EXCLUDED_ROAD_CLASSES = frozenset({"motorway", "motorway_link", "trunk", "trunk_link"})
HINT_EXCLUDED_ROAD = "CROSSES_EXCLUDED_ROAD_AT_GRADE"
HINT_RAILWAY = "CROSSES_RAILWAY_AT_GRADE"
HINT_WATERWAY = "CROSSES_WATERWAY"
HINT_FENCE_WALL = "CROSSES_FENCE_OR_WALL"
RAIL_CLASSES = frozenset({"rail", "light_rail", "narrow_gauge"})


# --------------------------------------------------------------------------
# Pure, standard-library logic (unit-tested)
# --------------------------------------------------------------------------


def classify(state: str, euclid_m: float | None, network_m: float | None, threshold_m: float) -> str:
    """Class of one origin at one threshold. Inclusive (<=), as in the pilot."""
    if state != "MEASURED" or network_m is None or euclid_m is None:
        return NOT_EVALUABLE
    if euclid_m > threshold_m:
        return OUTSIDE
    return IN_BOTH if network_m <= threshold_m else GAP


def robustness(baseline_class: str, variant_classes: dict[str, str]) -> str:
    """ROBUST when every valid variant reproduces the baseline class.

    A variant in which the origin is not measured cannot confirm the class, so
    it makes the result SENSITIVE rather than being ignored. Stability across
    model variants is NOT empirical accuracy.
    """
    if baseline_class == NOT_EVALUABLE:
        return NOT_EVALUABLE
    return ROBUST if all(c == baseline_class for c in variant_classes.values()) else SENSITIVE


def variant_is_valid(ledger: dict) -> tuple[bool, str]:
    """A variant is a valid measurement when it meets the pilot's A1 and A3."""
    total = ledger["origins_total"]
    snapped_pct = 100.0 * (total - ledger["origins_not_snapped"]) / total
    unmeasured_pct = 100.0 * (total - ledger["origins_measured"]) / total
    if snapped_pct < A1_MIN_SNAPPED_PCT:
        return False, f"A1 fails: {snapped_pct:.2f}% snapped < {A1_MIN_SNAPPED_PCT}%"
    if unmeasured_pct >= A3_MAX_UNMEASURED_PCT:
        return False, f"A3 fails: {unmeasured_pct:.2f}% unmeasured >= {A3_MAX_UNMEASURED_PCT}%"
    return True, "meets A1 and A3"


def origin_ledger(rows: list[dict]) -> dict:
    """Every origin population of one run, with the identities that bind them.

    total = not_snapped + snapped;  snapped = unreachable + measured.
    'unreachable' means snapped but with no path to any seeded facility on the
    graph's largest component (the pilot's rule), i.e. disconnected or no path.
    """
    total = len(rows)
    not_snapped = sum(1 for r in rows if r["state"] == "NOT_SNAPPED")
    unreachable = sum(1 for r in rows if r["state"] == "UNREACHABLE")
    measured = sum(1 for r in rows if r["state"] == "MEASURED")
    ledger = {
        "origins_total": total,
        "origins_not_snapped": not_snapped,
        "origins_snapped": total - not_snapped,
        "origins_unreachable": unreachable,
        "origins_measured": measured,
    }
    check_ledger(ledger)
    return ledger


def check_ledger(ledger: dict) -> None:
    """Fail closed on any denominator that does not add up."""
    t, ns, s = ledger["origins_total"], ledger["origins_not_snapped"], ledger["origins_snapped"]
    u, m = ledger["origins_unreachable"], ledger["origins_measured"]
    if min(t, ns, s, u, m) < 0:
        raise ValueError(f"negative population in ledger: {ledger}")
    if ns + s != t:
        raise ValueError(f"ledger: not_snapped + snapped != total: {ledger}")
    if u + m != s:
        raise ValueError(f"ledger: unreachable + measured != snapped: {ledger}")


def pct(numerator: int, denominator: int) -> float | None:
    return round(100.0 * numerator / denominator, 2) if denominator else None


def threshold_summary(portals: list[dict], threshold: int) -> dict:
    """Counts at one threshold, every share carrying its denominator."""
    key = str(threshold)
    counts = {c: 0 for c in CLASSES}
    robust = {c: 0 for c in (IN_BOTH, GAP, OUTSIDE)}
    sensitive = {c: 0 for c in (IN_BOTH, GAP, OUTSIDE)}
    for p in portals:
        cls = p["classes"][key]
        counts[cls] += 1
        if cls != NOT_EVALUABLE:
            (robust if p["robustness"][key] == ROBUST else sensitive)[cls] += 1
    total = len(portals)
    measured = total - counts[NOT_EVALUABLE]
    euclid_inside = counts[IN_BOTH] + counts[GAP]
    if counts[IN_BOTH] + counts[GAP] + counts[OUTSIDE] != measured:
        raise ValueError("threshold summary: classes do not partition the measured origins")
    return {
        "threshold_m": threshold,
        "origins_total": total,
        "origins_evaluable": measured,
        "origins_not_evaluable": counts[NOT_EVALUABLE],
        "within_by_straight_line": euclid_inside,
        "within_by_network": counts[IN_BOTH],
        "in_both": counts[IN_BOTH],
        "gap": counts[GAP],
        "outside": counts[OUTSIDE],
        "gap_share_of_straight_line_inside_pct": pct(counts[GAP], euclid_inside),
        "gap_share_of_evaluable_pct": pct(counts[GAP], measured),
        "robust": robust,
        "sensitive": sensitive,
        "denominators": {
            "gap_share_of_straight_line_inside_pct": "evaluable origins within the threshold by straight line",
            "gap_share_of_evaluable_pct": "evaluable (MEASURED) origins",
        },
    }


def _orient(ax, ay, bx, by, cx, cy) -> float:
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)


def segments_intersect(p1, p2, q1, q2) -> bool:
    """Closed-segment intersection in a planar metric CRS (touching counts)."""
    d1 = _orient(*q1, *q2, *p1)
    d2 = _orient(*q1, *q2, *p2)
    d3 = _orient(*p1, *p2, *q1)
    d4 = _orient(*p1, *p2, *q2)
    if ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)) and d1 and d2 and d3 and d4:
        return True

    def on_segment(a, b, c) -> bool:
        return min(a[0], b[0]) <= c[0] <= max(a[0], b[0]) and min(a[1], b[1]) <= c[1] <= max(a[1], b[1])

    if d1 == 0 and on_segment(q1, q2, p1):
        return True
    if d2 == 0 and on_segment(q1, q2, p2):
        return True
    if d3 == 0 and on_segment(p1, p2, q1):
        return True
    if d4 == 0 and on_segment(p1, p2, q2):
        return True
    return False


def barrier_hints(origin_xy, facility_xy, barrier_lines: list[dict]) -> list[dict]:
    """Barrier features the straight segment crosses, from the extract's attributes only.

    Each barrier line is {"kind", "highway", "label", "coords": [(x, y), ...],
    "bbox": (minx, miny, maxx, maxy)}. A hint is evidence that the straight
    line crosses a mapped feature the walking network does not traverse; it is
    NOT evidence that this feature caused the detour.
    """
    minx, maxx = sorted((origin_xy[0], facility_xy[0]))
    miny, maxy = sorted((origin_xy[1], facility_xy[1]))
    found: dict[tuple, dict] = {}
    for line in barrier_lines:
        bx0, by0, bx1, by1 = line["bbox"]
        if bx1 < minx or bx0 > maxx or by1 < miny or by0 > maxy:
            continue
        coords = line["coords"]
        for a, b in zip(coords, coords[1:]):
            if segments_intersect(origin_xy, facility_xy, a, b):
                key = (line["kind"], line["highway"], line["label"])
                found[key] = {"kind": line["kind"], "highway": line["highway"], "label": line["label"]}
                break
    return [found[k] for k in sorted(found, key=lambda k: (k[0], k[1] or "", k[2] or ""))]


def is_barrier_way(tags: dict) -> str | None:
    """Kind of geometric barrier hint a way supports, or None. At-grade only.

    Only motorway/trunk classes qualify. Ways excluded by access/foot tags do
    NOT: in this extract the dominant case is a carriageway tagged foot=no with
    sidewalk=both and its pavements mapped as separate footways (e.g. Calle del
    Tercio), which is a tagging convention, not a physical barrier. Whether
    access restrictions matter for an origin is answered instead by the
    permissive_access variant (see `dissent`), which is computed evidence.
    """
    tunnel = (tags.get("tunnel") or "no").strip()
    bridge = (tags.get("bridge") or "no").strip()
    covered = (tags.get("covered") or "no").strip()
    at_grade = tunnel == "no" and bridge == "no" and covered == "no"
    if at_grade and (tags.get("highway") or "").strip() in EXCLUDED_ROAD_CLASSES:
        return HINT_EXCLUDED_ROAD
    if at_grade and (tags.get("railway") or "").strip() in RAIL_CLASSES:
        return HINT_RAILWAY
    # A culverted stream is tagged tunnel=culvert: not crossed at the surface.
    if tunnel == "no" and (tags.get("waterway") or "").strip() in ("river", "canal"):
        return HINT_WATERWAY
    if (tags.get("barrier") or "").strip() in ("fence", "wall", "retaining_wall"):
        return HINT_FENCE_WALL
    return None


def canonical_bytes(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# --------------------------------------------------------------------------
# Build (needs the pilot's third-party stack: pyproj, shapely)
# --------------------------------------------------------------------------


def _pilot():
    sys.path.insert(0, str(PILOT_DIR))
    import pilot_common  # noqa: PLC0415
    import run_pilot  # noqa: PLC0415

    return run_pilot, pilot_common


def _file_sha(path: pathlib.Path) -> str:
    return sha256_hex(path.read_bytes())


def prepare_area_cache(code: str, pilot_cache: pathlib.Path) -> pathlib.Path:
    """One git-ignored cache per area holding the SAME municipal bytes as the pilot.

    The reference area also gets the pilot's archived OSM extract; the others get
    an attic extract retrieved into the same key the pilot's fetch_osm reads.
    Nothing is ever written into the pilot's own cache.
    """
    import shutil  # noqa: PLC0415

    cache = LOCAL_DIR / "cache" / f"area-{code}"
    cache.mkdir(parents=True, exist_ok=True)
    names = list(MUNICIPAL_CACHE_FILES)
    if code == REFERENCE_AREA:
        names += ["osm_highway_extract.json", "osm_highway_extract.provenance.json"]
    for name in names:
        if not (cache / name).exists():
            shutil.copyfile(pilot_cache / name, cache / name)
    return cache


def idb_grouping_sensitivity(portal_rows: list[dict], access_points: list[dict]) -> dict:
    """Straight-line class changes if access points sharing a base name were one installation.

    Identical coordinates are already one access point, which cannot change a
    nearest distance. Grouping by base name (title without a numeral/letter
    suffix) moves the representative point; this counts what that would change.
    A unique id is NOT proof that two installations are physically separate.
    """
    import importlib.util  # noqa: PLC0415

    spec = importlib.util.spec_from_file_location("audit_idb_source", REPO / "scripts" / "audit_idb_source.py")
    audit = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(audit)
    reps = {}
    for a in sorted(access_points, key=lambda a: a["access_point_id"]):
        reps.setdefault(audit.base_name(a["title"]), a)
    shared = len(access_points) - len(reps)
    changes = {str(t): 0 for t in THRESHOLDS_M}
    for row in portal_rows:
        x, y = row["x_25830"], row["y_25830"]
        d_all = min(((a["x"] - x) ** 2 + (a["y"] - y) ** 2) ** 0.5 for a in access_points)
        d_rep = min(((a["x"] - x) ** 2 + (a["y"] - y) ** 2) ** 0.5 for a in reps.values())
        for t in THRESHOLDS_M:
            if (d_all <= t) != (d_rep <= t):
                changes[str(t)] += 1
    return {"access_points": len(access_points), "installations_by_base_name": len(reps),
            "access_points_sharing_a_base_name_with_another": shared,
            "straight_line_class_changes_if_grouped": changes,
            "denominator": "all origins of the area"}


def retrieve_with_retry(pilot_common, key: str, query: str, attempts: int = 5, wait_s: float = 30.0) -> dict:
    """Overpass answers 429/5xx under load; retry politely. A cache hit returns at once."""
    import time  # noqa: PLC0415

    for attempt in range(1, attempts + 1):
        try:
            return pilot_common.retrieve(OVERPASS_URL, key, method="POST", data={"data": query}, suffix=".json")
        except RuntimeError as error:
            if attempt == attempts or not any(code in str(error) for code in ("HTTP 429", "HTTP 502", "HTTP 503", "HTTP 504")):
                raise
            print(f"Overpass busy ({error}); retry {attempt}/{attempts - 1} in {wait_s:.0f} s", flush=True)
            time.sleep(wait_s * attempt)
    raise RuntimeError("unreachable")


def build(code: str, pilot_cache: pathlib.Path) -> tuple[dict, dict]:
    run_pilot, pilot_common = _pilot()
    import pyproj  # noqa: PLC0415
    import shapely  # noqa: PLC0415

    cache = prepare_area_cache(code, pilot_cache)
    os.environ["PILOT_CACHE"] = str(cache)
    run_pilot.STUDY_BARRIO_ID = code
    s2 = run_pilot.stage_s2()
    bbox = s2["_internal"]["bbox_wgs84"]
    if code != REFERENCE_AREA:
        retrieve_with_retry(pilot_common, "osm_highway_extract", highway_query(bbox))
    osm = run_pilot.fetch_osm(bbox)  # cache hit: the attic (or archived) extract above
    if code == REFERENCE_AREA and osm["provenance"]["sha256"] != PILOT_EXTRACT_SHA256:
        raise RuntimeError("OSM extract SHA-256 differs from the pilot's archived extract (Zenodo 10.5281/zenodo.24288645)")
    barrier_hit = retrieve_with_retry(pilot_common, "osm_barriers_area", barrier_query(bbox))
    barrier_osm = json.loads(barrier_hit["path"].read_text(encoding="utf-8"))

    runs = {}
    for variant in run_pilot.VARIANTS:
        print(f"measuring variant {variant['id']}", flush=True)
        runs[variant["id"]] = run_pilot.measure(osm, s2, variant)

    ledgers = {vid: origin_ledger(run["rows"]) for vid, run in runs.items()}
    variants = []
    valid_ids = []
    for variant in run_pilot.VARIANTS:
        vid = variant["id"]
        ok, why = variant_is_valid(ledgers[vid])
        variants.append({"id": vid, "decision": variant["decision"], "valid": ok, "validity_reason": why, "ledger": ledgers[vid]})
        if ok and vid in ROBUSTNESS_VARIANTS:
            valid_ids.append(vid)
    missing = [vid for vid in ROBUSTNESS_VARIANTS if vid not in valid_ids]
    if missing:
        # Robustness must mean the same thing in every area; an area where a
        # common variant is not a valid measurement cannot report it comparably.
        raise RuntimeError(f"area {code}: common robustness variants not valid here: {missing}")
    baseline_valid, baseline_reason = variant_is_valid(ledgers["baseline"])

    rows_by_variant = {vid: {r["cod_ndp"]: r for r in run["rows"]} for vid, run in runs.items()}
    baseline_rows = runs["baseline"]["rows"]

    # Barrier lines from the area's barrier extract (same bbox, same OSM date).
    to_metric = pilot_common.to_metric
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in barrier_osm["elements"] if e["type"] == "node"}
    barrier_lines = []
    for e in barrier_osm["elements"]:
        if e["type"] != "way":
            continue
        tags = e.get("tags") or {}
        kind = is_barrier_way(tags)
        if not kind:
            continue
        coords = [to_metric(*nodes[n]) for n in e.get("nodes", []) if n in nodes]
        if len(coords) < 2:
            continue
        xs, ys = [c[0] for c in coords], [c[1] for c in coords]
        label = (tags.get("ref") or tags.get("name") or "").strip() or None
        feature = tags.get("highway") or tags.get("railway") or tags.get("waterway") or tags.get("barrier")
        barrier_lines.append({"kind": kind, "highway": feature, "label": label,
                              "coords": coords, "bbox": (min(xs), min(ys), max(xs), max(ys))})

    access_points = {a["access_point_id"]: a for a in s2["_internal"]["access_points"]}
    inverse = run_pilot._inverse_transform()

    portals = []
    for row in baseline_rows:
        cod = row["cod_ndp"]
        lon, lat = inverse(row["x_25830"], row["y_25830"])
        classes, robust, dissent = {}, {}, {}
        for t in THRESHOLDS_M:
            key = str(t)
            base_cls = classify(row["state"], row["euclid_nearest_m"], row.get("network_nearest_m"), t)
            per_variant = {}
            for vid in valid_ids:
                vr = rows_by_variant[vid][cod]
                per_variant[vid] = classify(vr["state"], vr["euclid_nearest_m"], vr.get("network_nearest_m"), t)
            classes[key] = base_cls
            robust[key] = robustness(base_cls, per_variant)
            if base_cls != NOT_EVALUABLE:
                dissent[key] = [{"variant": vid, "class": c} for vid, c in per_variant.items() if c != base_cls]
        hints = []
        if row["state"] == "MEASURED":
            fac = access_points[row["euclid_nearest_facility"]]
            hints = barrier_hints((row["x_25830"], row["y_25830"]), (fac["x"], fac["y"]), barrier_lines)
        portals.append({
            "id": cod,
            "address": row["address"],
            "lon": round(lon, 6),
            "lat": round(lat, 6),
            "state": row["state"],
            "snap_offset_m": row.get("snap_offset_m"),
            "euclid_m": row["euclid_nearest_m"],
            "euclid_facility": row["euclid_nearest_facility"],
            "network_m": row.get("network_nearest_m"),
            "network_facility": row.get("network_nearest_facility"),
            "classes": classes,
            "robustness": robust,
            "dissent": dissent,
            "barrier_hints": hints,
        })

    summaries = {str(t): threshold_summary(portals, t) for t in THRESHOLDS_M}

    # Hard stop for the reference area: the baseline must reproduce the published pilot exactly.
    if code == REFERENCE_AREA:
        report = json.loads((PILOT_DIR / "results" / "pilot_report.json").read_text(encoding="utf-8"))
        published = report["s4_all_variants"]["baseline"]
        for t in THRESHOLDS_M:
            pub = published["threshold_sensitivity"][f"{t}m"]
            mine = summaries[str(t)]
            if (pub["within_by_euclid"], pub["within_by_euclid_and_network"], pub["euclid_says_within_network_says_not"]) != (
                mine["within_by_straight_line"], mine["in_both"], mine["gap"]):
                raise RuntimeError(f"does not reproduce the published pilot at {t} m: {pub} vs {mine}")
        if ledgers["baseline"]["origins_measured"] != published["origins_measured"]:
            raise RuntimeError("measured-origin count differs from the published pilot")
    grouping = idb_grouping_sensitivity(baseline_rows, s2["_internal"]["access_points"])

    strict = ledgers["strict_pedestrian"]
    base = runs["baseline"]["summary"]
    fitness = {
        "rule": "Pilot acceptance criteria A1 (>=95% of origins snap within 30 m) and A3 (<5% unmeasured), plus graph connectivity and the strict-pedestrian diagnostic.",
        "A1_snapped_pct": pct(ledgers["baseline"]["origins_snapped"], ledgers["baseline"]["origins_total"]),
        "A2_geometric_invariant_violations": sum(r["summary"]["geometric_invariant_violations"] for r in runs.values()),
        "A3_unmeasured_pct": pct(ledgers["baseline"]["origins_total"] - ledgers["baseline"]["origins_measured"], ledgers["baseline"]["origins_total"]),
        "graph_components": base["connectivity"]["components"],
        "largest_component_share_pct": base["connectivity"]["largest_component_share_pct"],
        "graph_total_length_km": base["network"]["graph_total_length_km"],
        "strict_pedestrian": {
            "meaning": "Share of origins measurable when only ways tagged as pedestrian space are kept. It describes how much of the walk OSM maps as separate pedestrian geometry here; it is NOT sidewalk coverage.",
            "ledger": strict,
            "measured_pct_of_total": pct(strict["origins_measured"], strict["origins_total"]),
            "graph_total_length_km": runs["strict_pedestrian"]["summary"]["network"]["graph_total_length_km"],
        },
        "verdict": "FIT_WITH_CAVEATS",
        "verdict_meaning": (f"Baseline {baseline_reason}; the strict-pedestrian graph measures "
                            f"{pct(strict['origins_measured'], strict['origins_total'])}% of origins, so distances run largely on "
                            "street centrelines rather than separately mapped pavements."),
    }
    if not (fitness["A1_snapped_pct"] >= A1_MIN_SNAPPED_PCT and fitness["A3_unmeasured_pct"] < A3_MAX_UNMEASURED_PCT
            and fitness["A2_geometric_invariant_violations"] == 0):
        fitness["verdict"] = "NOT_FIT"

    facilities = []
    for a in s2["_internal"]["access_points"]:
        facilities.append({
            "id": a["access_point_id"],
            "title": a["title"],
            "subtypes": a["subtypes"],
            "record_ids": a["collapsed_record_ids"],
            "lon": a["lon"],
            "lat": a["lat"],
            "inside_area": a["inside_study_barrio"],
        })

    fac_prov = json.loads((pilot_common.cache_dir() / "facilities_200215.provenance.json").read_text(encoding="utf-8"))
    cal_prov = s2["origins"]["retrieval_provenance"]
    builder_inputs = {p: _file_sha(REPO / p) for p in (
        "scripts/build_network_evidence.py",
        "research/network_accessibility_pilot/run_pilot.py",
        "research/network_accessibility_pilot/pilot_common.py",
    )}

    artifact = {
        "schema": SCHEMA,
        "kind": "REAL_DATA_LOCAL_ONLY",
        "area": {"id": area_id(code), "type": "BARRIO", "code": code, "name": s2["study_area"]["official_name"],
                 "district": s2["study_area"]["district"], "area_km2": s2["study_area"]["area_km2"],
                 "role": "reference (pilot)" if code == REFERENCE_AREA else "contrast (pre-registered rule, data/network/area_selection_1b.json)",
                 "boundary_source": "data/geography/madrid_admin.geojson (official, committed)",
                 "origins_outside_official_polygon": s2["origins"]["outside_official_polygon"]},
        "idb_grouping_sensitivity": grouping,
        "category": {
            "id": CATEGORY_ID,
            "label_es": "Instalaciones deportivas básicas municipales (IDB)",
            "label_en": "Municipal basic sports facilities (IDB)",
            "official_definition_es": "Instalaciones deportivas de propiedad municipal, normalmente de uso libre y para la práctica de un deporte (p. ej. una pista de fútbol o baloncesto). Distintas de los centros deportivos municipales (polideportivos, conjunto 200186).",
            "register": "https://datos.madrid.es/dataset/200215-0-instalaciones-deportivas",
            "resource": fac_prov["url"],
            "resource_last_modified": fac_prov.get("http_last_modified"),
            "retrieved_at": fac_prov["first_retrieved_at"],
            "sha256": fac_prov["sha256"],
            "licence": "CC BY 4.0",
            "record_semantics": "One register row per named installation record (606 unique ids, titles and detail pages; data/network/idb_source_review.json). Rows with an identical published coordinate are collapsed to one access point; a unique id does not prove physical separation.",
            "geometry_semantics": "Published representative coordinate (address-derived geocoding), NOT a verified entrance. Distances end at this coordinate.",
            "catchment": "access points within 1,000 m of the area boundary (edge effect control)",
            "records_in_catchment": s2["facilities"]["records_in_catchment"],
            "access_points": len(facilities),
            "access_points_inside_area": sum(1 for f in facilities if f["inside_area"]),
        },
        "origins": {
            "source": "Callejero oficial de Madrid (213605), current address points",
            "rule": s2["origins"]["rule"],
            "resource": cal_prov.get("url"),
            "retrieved_at": cal_prov.get("first_retrieved_at"),
            "sha256": cal_prov.get("sha256"),
            "licence": "CC BY 4.0",
            "unit": "address portal (COD_NDP), not residents",
        },
        "network": {
            "source": "OpenStreetMap via Overpass (way[highway] in the area bbox + 1,600 m)",
            "osm_state_date": OSM_DATE,
            "timestamp_osm_base": OSM_DATE,
            "retrieval": "archived pilot extract" if code == REFERENCE_AREA else "Overpass attic query pinned to osm_state_date",
            "attic_query": highway_query(bbox),
            "extract_sha256": osm["provenance"]["sha256"],
            "barrier_extract_query": barrier_query(bbox),
            "barrier_extract_sha256": barrier_hit["provenance"]["sha256"],
            "archive_doi": "10.5281/zenodo.24288645" if code == REFERENCE_AREA else None,
            "reproduction_note": "An attic query at osm_state_date reproduced the archived 113 extract element-for-element (87,364 elements). Overpass reports the server's current time as timestamp_osm_base on attic answers, so the state date is the query date.",
            "licence": "ODbL 1.0",
            "filter_rule": "research/network_accessibility_pilot/run_pilot.py BASELINE_HIGHWAY / EXCLUDED_HIGHWAY / access rules",
            "snap_radius_m": 30.0,
            "graph": "undirected, street centrelines + mapped pedestrian ways, segment length in EPSG:25830",
        },
        "method": {
            "crs": "EPSG:25830 (ETRS89 / UTM 30N), metres",
            "straight_line": "Planar distance in EPSG:25830 from the portal's published coordinate to the nearest seeded facility access point (published coordinate). Same facility set as the network measure.",
            "network": "Shortest path on the modelled OSM walking graph (multi-source Dijkstra) plus the modelled straight snap connectors at both ends. Not travel time.",
            "thresholds_m": list(THRESHOLDS_M),
            "threshold_rule": "inclusive (distance <= threshold); values rounded to the millimetre before classification",
            "gap_rule": "evaluable origin within the threshold by straight line but not by network",
            "not_evaluable_rule": "origin not snapped within 30 m, or snapped with no path to a facility on the largest component; it is never classed as outside or as lacking access",
            "robustness_rule": "ROBUST when every variant of the fixed common set (no_steps, permissive_access, snap_50m, facility_buffer_500m; each must meet A1 and A3 in the area) gives the baseline class; a variant in which the origin is not measured makes it SENSITIVE. Stability across model variants is not empirical accuracy.",
            "representation": "SEPARATE_PAVEMENTS" if next(v for v in variants if v["id"] == "strict_pedestrian")["valid"] else "CENTRELINE_DOMINANT",
            "representation_rule": "SEPARATE_PAVEMENTS when the strict-pedestrian graph alone meets A1 and A3 in the area (pavements mapped as their own ways); otherwise CENTRELINE_DOMINANT. Gap counts across the two use the same filter but rest on different mapped geometry.",
            "barrier_hint_rule": "Hypotheses, never causes. (1) Geometric HINT: the straight segment to the straight-line-nearest facility crosses, from the area's barrier extract, an at-grade (no tunnel/bridge/covered tag) railway (rail, light_rail, narrow_gauge) or motorway/trunk-class road, a non-culverted river/canal, or a mapped fence/wall. Ways excluded only by access/foot tags are NOT used (negative reference: Calle del Tercio, foot=no + sidewalk=both with separately mapped pavements). (2) Computed: the class changes in the permissive_access or no_steps variant, read from `dissent`. A hint becomes DOCUMENTED only when the feature is also seen in the PNOA review; INDEPENDENT VALIDATION needs field observation (none in 1B).",
            "subset_property": "Network distance to the network-nearest facility is never below the straight-line distance to the straight-line-nearest facility, so 'within by network but not by straight line' is impossible by construction.",
        },
        "variants": variants,
        "robustness_variants": valid_ids,
        "ledger": ledgers["baseline"],
        "summary_by_threshold": summaries,
        "fitness": fitness,
        "municipal_indicator_note": {
            "indicator": "I.Gn.2.1.2 (Plan de Acción Local de la Agenda Urbana de Madrid, aprobado 2022-09-08)",
            "what_matches": "The 500 m value equals the indicator's threshold for 'equipamientos deportivos de uso público'.",
            "what_does_not": "The indicator counts RESIDENTS (Padrón) within a GIS buffer around public-use sports facilities of any type; this result counts address PORTALS, uses IDB only, and adds a network measure. It does not reproduce or audit the indicator (audit: HOLD).",
            "audit": "research/network_accessibility_pilot/MUNICIPAL_INDICATOR_AUDIT.md",
            "other_thresholds": "300 m and 800 m are sensitivity thresholds of the pilot, not municipal standards.",
        },
        "validation_status": {
            "computational_correctness": "TESTED: closed-form shortest paths, snapping and invariants (26 pilot tests) + builder unit tests.",
            "topological_validation": "PARTIAL: connectivity and snapping criteria A1-A3 met; no field check of links.",
            "methodological_adequacy": "MODIFY: five barrios (one reference, four pre-registered contrasts), one category, centreline network.",
            "data_quality": "OSM fitness per area below; IDB register reviewed (data/network/idb_source_review.json); facility coordinates are not verified entrances.",
            "territorial_claims": "Bounded to this barrio and this category; the five barrios are contrasts, not a sample of Madrid.",
            "publication_readiness": "BLOCKED: per-portal artifact kept local pending ODbL classification.",
        },
        "epistemic_status": {
            "portal_and_facility_coordinates": "OBSERVED (published)",
            "straight_line_distance": "DERIVED",
            "network_distance": "MODELLED",
            "robustness": "MODELLED (variant comparison)",
            "barrier_hint": "HYPOTHESIS",
            "actual_walking_behaviour": "NOT_VERIFIABLE here",
        },
        "licensing": {
            "publication_status": "LOCAL_ONLY",
            "reason": "Per-portal values computed over an ODbL graph joined to CC BY 4.0 records: Produced Work vs Derivative/Collective Database is not settled by the OSMF guidelines (they do not address per-record derived measurements; the Trivial Transformations exemption requires no other data source). Kept out of the repository and the deployment.",
            "attribution": [
                "© OpenStreetMap contributors (ODbL 1.0) — https://www.openstreetmap.org/copyright",
                "Ayuntamiento de Madrid — Portal de datos abiertos, callejero 213605 y IDB 200215 (CC BY 4.0)",
            ],
        },
        "builder": {"path": "scripts/build_network_evidence.py", "input_code_sha256": builder_inputs,
                    "python": sys.version.split()[0], "pyproj": pyproj.__version__, "shapely": shapely.__version__},
        "facilities": facilities,
        "portals": portals,
    }

    data = canonical_bytes(artifact)
    entry = {
        "id": area_id(code),
        "name": artifact["area"]["name"],
        "district": artifact["area"]["district"],
        "role": "reference" if code == REFERENCE_AREA else "contrast",
        "category": CATEGORY_ID,
        "thresholds_m": list(THRESHOLDS_M),
        "artifact_path": artifact_rel(code),
        "artifact_sha256": sha256_hex(data),
        "artifact_bytes": len(data),
        "publication_status": "LOCAL_ONLY",
        "publication_blocker": "ODbL classification of per-portal derived values unresolved (docs/NETWORK_EVIDENCE_V1.md, Licencias).",
        "rebuild": f"PILOT_CACHE=<pilot cache> python scripts/build_network_evidence.py --area {code}",
        "osm_state_date": OSM_DATE,
        "osm_archive_doi": artifact["network"]["archive_doi"],
    }
    return artifact, entry


def write_manifest(entries: list[dict]) -> None:
    current = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else {"areas": []}
    by_id = {a["id"]: a for a in current.get("areas", [])}
    for entry in entries:
        previous = by_id.get(entry["id"], {})
        for key in ("osm_archive_doi", "barrier_archive_doi"):
            if key in previous:
                entry[key] = previous[key]
        by_id[entry["id"]] = entry
    order = [area_id(c) for c in AREAS]
    manifest = {
        "schema": "network-evidence-manifest/1",
        "note": "Identities and publication status only. Contains no OSM-derived values.",
        "osm_state_date": OSM_DATE,
        "areas": [by_id[i] for i in order if i in by_id],
    }
    MANIFEST_PATH.write_bytes(json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8") + b"\n")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--area", action="append", choices=AREAS, help="barrio code (repeatable); default: all five")
    parser.add_argument("--verify", action="store_true", help="rebuild and compare with the manifest SHA-256")
    args = parser.parse_args(argv)
    pilot_cache = pathlib.Path(os.environ.get("PILOT_CACHE", PILOT_DIR / "cache"))
    codes = args.area or list(AREAS)
    entries, ok = [], True
    for code in codes:
        artifact, entry = build(code, pilot_cache)
        data = canonical_bytes(artifact)
        digest = entry["artifact_sha256"]
        local = LOCAL_DIR / artifact_name(code)
        if args.verify:
            committed = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
            expected = next(a for a in committed["areas"] if a["id"] == area_id(code))["artifact_sha256"]
            local_digest = sha256_hex(local.read_bytes()) if local.exists() else None
            print(f"{code}: rebuilt {digest} manifest {expected} local {local_digest}")
            ok = ok and digest == expected == local_digest
            continue
        local.write_bytes(data)
        entries.append(entry)
        s = artifact["summary_by_threshold"]["500"]
        print(f"{code} {artifact['area']['name']}: {len(data)} B, sha256 {digest[:12]}; fitness {artifact['fitness']['verdict']}; "
              f"500 m evaluable {s['origins_evaluable']}/{s['origins_total']}, straight-inside {s['within_by_straight_line']}, "
              f"gap {s['gap']} (robust {s['robust']['GAP']}, sensitive {s['sensitive']['GAP']})", flush=True)
    if not args.verify:
        write_manifest(entries)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
