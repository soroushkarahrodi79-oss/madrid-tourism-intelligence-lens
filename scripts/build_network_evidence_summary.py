"""Network Evidence Fase 1B — aggregate, publishable summary of the local per-area artifacts.

Reads every area listed in data/network/manifest.json from its LOCAL artifact,
verifies its SHA-256 against the manifest and writes data/network/summary_1b.json:
per area and threshold the counts and shares (with denominators), robustness,
not-evaluable share, network fitness and IDB grouping sensitivity. It contains no
coordinate, no portal id, no OSM id and no per-record value: statistics only.

Licence reading (docs/NETWORK_EVIDENCE_V1.md §9): a Produced Work under the OSMF
guideline (a statistic is not intended for extracting the original data), with
attribution. The OSM extracts for all five areas are archived in two Zenodo
datasets; exact attic queries and the open-source builder remain available.

Usage: python scripts/build_network_evidence_summary.py
"""

from __future__ import annotations

import hashlib
import json
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parents[1]
MANIFEST = REPO / "data" / "network" / "manifest.json"
OUT = REPO / "data" / "network" / "summary_1b.json"
FIELDS = ("origins_total", "origins_evaluable", "origins_not_evaluable", "within_by_straight_line", "within_by_network",
          "in_both", "gap", "outside", "gap_share_of_straight_line_inside_pct", "gap_share_of_evaluable_pct", "robust", "sensitive")


def summarise_artifact(artifact: dict, sha: str, entry: dict) -> dict:
    """Pure: the aggregate view of one artifact. No per-record content."""
    fitness = artifact["fitness"]
    return {
        "area": {k: artifact["area"].get(k) for k in ("id", "code", "name", "district", "role", "area_km2")},
        "artifact_sha256": sha,
        "category": artifact["category"]["id"],
        "representation": artifact["method"].get("representation"),
        "access_points": len(artifact["facilities"]),
        "osm_state_date": artifact["network"].get("osm_state_date") or artifact["network"]["timestamp_osm_base"],
        "osm_reproduction": {"attic_query": artifact["network"].get("attic_query"),
                             "archive_doi": entry.get("osm_archive_doi") or artifact["network"].get("archive_doi"),
                             "barrier_archive_doi": entry.get("barrier_archive_doi")},
        "ledger": artifact["ledger"],
        "fitness": {k: fitness.get(k) for k in ("verdict", "A1_snapped_pct", "A2_geometric_invariant_violations", "A3_unmeasured_pct",
                                                "graph_components", "largest_component_share_pct")}
        | {"strict_pedestrian_measured_pct": fitness["strict_pedestrian"]["measured_pct_of_total"]},
        "robustness_variants": artifact["robustness_variants"],
        "idb_grouping_sensitivity": artifact.get("idb_grouping_sensitivity"),
        "by_threshold": {t: {k: s[k] for k in FIELDS} | {"denominators": s.get("denominators", {})}
                         for t, s in artifact["summary_by_threshold"].items()},
    }


def main() -> int:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    areas = []
    for entry in manifest["areas"]:
        data = (REPO / entry["artifact_path"]).read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        if sha != entry["artifact_sha256"]:
            raise SystemExit(f"{entry['id']}: local artifact differs from the manifest")
        areas.append(summarise_artifact(json.loads(data.decode("utf-8")), sha, entry))
    summary = {
        "schema": "network-evidence-summary/1",
        "publication_status": "AGGREGATE_PUBLISHABLE",
        "content": "Aggregate statistics per area and threshold. No coordinates, portal ids, OSM ids or per-record values.",
        "osm_state_date": manifest.get("osm_state_date"),
        "attribution": [
            "© OpenStreetMap contributors (ODbL 1.0) — https://www.openstreetmap.org/copyright",
            "Ayuntamiento de Madrid — Portal de datos abiertos, callejero 213605 y IDB 200215 (CC BY 4.0)",
        ],
        "odbl_4_6": "OSM highway extract for 113: 10.5281/zenodo.24288645; highway extracts for 174, 052, 115 and 045 and barrier extracts for all five areas: 10.5281/zenodo.24664797. Exact attic queries and fixed OSM state date are recorded per area; builder: scripts/build_network_evidence.py.",
        "representativeness": "Five barrios: one reference and four contrasts chosen by a pre-registered rule. Not a sample of Madrid.",
        "areas": areas,
    }
    OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    # The public card checks the summary against this fingerprint before showing a number.
    manifest["summary"] = {"path": "data/network/summary_1b.json", "sha256": hashlib.sha256(OUT.read_bytes()).hexdigest(),
                           "publication_status": "AGGREGATE_PUBLISHABLE"}
    MANIFEST.write_bytes((json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    for a in areas:
        s = a["by_threshold"]["500"]
        print(a["area"]["code"], a["area"]["name"], a["fitness"]["verdict"], f"500 m gap {s['gap']}/{s['within_by_straight_line']}",
              f"({s['gap_share_of_straight_line_inside_pct']}%) sens {s['sensitive']['GAP']} NE {s['origins_not_evaluable']}/{s['origins_total']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
