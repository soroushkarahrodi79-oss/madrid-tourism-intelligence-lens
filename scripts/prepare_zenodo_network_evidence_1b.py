"""Prepare (do NOT publish) the Zenodo deposit of the Network Evidence 1B OSM extracts.

Reads the git-ignored per-area caches and artifacts built by
scripts/build_network_evidence.py, verifies every extract against the SHA-256
recorded in its artifact (provenance chain), checks that each file holds only
OpenStreetMap elements, and writes a local package:

  data/network/local/zenodo-1b/
    *.json.gz                deterministic gzip (mtime 0) of each extract
    SHA256SUMS               SHA-256 of the uncompressed AND compressed files
    README.md                content, state date, attic queries, licence, attribution
    zenodo_metadata.json     draft deposit metadata (licence ODbL-1.0, creators left blank)

Usage: python scripts/prepare_zenodo_network_evidence_1b.py --source <dir with data/network/local>
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parents[1]
OSM_DATE = "2026-11-16T17:20:19Z"
NEW_HIGHWAY_AREAS = ("174", "052", "115", "045")  # 113's highway extract is already on Zenodo (10.5281/zenodo.24288645)
BARRIER_AREAS = ("113", "174", "052", "115", "045")
NAMES = {"113": "San Isidro", "174": "Los Rosales", "052": "Prosperidad", "115": "Puerta Bonita", "045": "Lista"}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def only_osm_elements(body: dict) -> bool:
    """Pure: an Overpass answer holding nothing but OSM nodes/ways/relations."""
    keys = set(body) - {"version", "generator", "osm3s", "elements"}
    return not keys and all(e.get("type") in ("node", "way", "relation") for e in body.get("elements", []))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=pathlib.Path, default=REPO, help="checkout whose data/network/local holds the 1B build")
    args = parser.parse_args(argv)
    local = args.source / "data" / "network" / "local"
    out = REPO / "data" / "network" / "local" / "zenodo-1b"
    out.mkdir(parents=True, exist_ok=True)
    files, sums = [], []
    plan = [(c, "osm_highway_extract", "extract_sha256", "attic_query") for c in NEW_HIGHWAY_AREAS]
    plan += [(c, "osm_barriers_area", "barrier_extract_sha256", "barrier_extract_query") for c in BARRIER_AREAS]
    for code, key, sha_field, query_field in plan:
        raw = (local / "cache" / f"area-{code}" / f"{key}.json").read_bytes()
        artifact = json.loads((local / f"barrio-{code}-idb.json").read_text(encoding="utf-8"))
        recorded = artifact["network"][sha_field]
        if sha256(raw) != recorded:
            raise SystemExit(f"{code}/{key}: SHA-256 differs from the artifact record")
        body = json.loads(raw.decode("utf-8"))
        if not only_osm_elements(body):
            raise SystemExit(f"{code}/{key}: holds something other than OSM elements")
        if "ODbL" not in (body.get("osm3s") or {}).get("copyright", ""):
            raise SystemExit(f"{code}/{key}: Overpass copyright notice missing")
        name = f"barrio-{code}-{key}-{OSM_DATE[:10]}.json"
        gz = gzip.compress(raw, compresslevel=9, mtime=0)
        (out / f"{name}.gz").write_bytes(gz)
        files.append({"file": f"{name}.gz", "area": f"BARRIO:{code} {NAMES[code]}", "content": key,
                      "elements": len(body["elements"]), "bytes_uncompressed": len(raw), "bytes_gz": len(gz),
                      "sha256_uncompressed": sha256(raw), "sha256_gz": sha256(gz), "overpass_query": artifact["network"][query_field]})
        sums += [f"{sha256(raw)}  {name}", f"{sha256(gz)}  {name}.gz"]
    (out / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8", newline="\n")
    lines = [
        "# Madrid Urban Evidence Lens — Network Evidence 1B: OpenStreetMap extracts",
        "",
        f"OpenStreetMap data as of **{OSM_DATE}**, retrieved with Overpass *attic* queries (`[date:\"{OSM_DATE}\"]`).",
        "An attic query at the same date reproduced the archived San Isidro extract (10.5281/zenodo.24288645) element for element (87,364).",
        "",
        "**Licence:** Open Database License (ODbL) 1.0 — https://opendatacommons.org/licenses/odbl/1-0/ (individual contents: DbCL 1.0).",
        "**Attribution:** © OpenStreetMap contributors — https://www.openstreetmap.org/copyright",
        "",
        "Contains OpenStreetMap data only: no municipal records, no per-portal results.",
        "Built and verified by `scripts/prepare_zenodo_network_evidence_1b.py`; used by `scripts/build_network_evidence.py`.",
        "",
        "| File | Area | Content | Elements | SHA-256 (uncompressed) |",
        "|---|---|---|---:|---|",
    ] + [f"| `{f['file']}` | {f['area']} | {f['content']} | {f['elements']} | `{f['sha256_uncompressed']}` |" for f in files] + [
        "", "## Queries (Overpass API, POST `data=`)", "",
    ] + [f"- `{f['file']}`: `{f['overpass_query']}`" for f in files]
    (out / "README.md").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    metadata = {
        "upload_type": "dataset",
        "title": f"Madrid Urban Evidence Lens — Network Evidence 1B: OpenStreetMap extracts at {OSM_DATE}",
        "creators": [{"name": "<depositor — fill in>", "affiliation": None}],
        "description": "OpenStreetMap way[highway] extracts (4 contrast barrios) and barrier-feature extracts (5 barrios) "
                       f"at OSM state {OSM_DATE}, retrieved with Overpass attic queries, used by the Network Evidence 1B "
                       "proximity-gap analysis. OpenStreetMap data only. © OpenStreetMap contributors, ODbL 1.0.",
        "license": "ODbL-1.0",
        "access_right": "open",
        "version": "1.0.0",
        "keywords": ["OpenStreetMap", "Madrid", "pedestrian network", "Overpass attic", "ODbL"],
        "related_identifiers": [
            {"identifier": "10.5281/zenodo.24288645", "relation": "isSupplementTo", "scheme": "doi"},
            {"identifier": "https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens", "relation": "isSupplementTo", "scheme": "url"},
        ],
        "files": files,
        "status": "PREPARED_NOT_PUBLISHED",
    }
    (out / "zenodo_metadata.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    total_gz = sum(f["bytes_gz"] for f in files)
    print(f"{len(files)} files, {total_gz/1e6:.2f} MB gz, all SHA-256 match their artifact records; package at {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
