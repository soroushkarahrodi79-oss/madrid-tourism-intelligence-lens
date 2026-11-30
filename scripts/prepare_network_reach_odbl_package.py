"""Prepare the ODbL distribution package of the Network Reach graph.

Reads the local build (data/network/local/reach/, scripts/build_network_reach_graph.py),
verifies it against its manifest, checks that the network file holds nothing but
the OSM-derived graph, and writes a local, git-ignored package:

  data/network/local/odbl-reach-<version>/
    README.md                         two separate databases; publication status
    SHA256SUMS
    network/    graph .json and deterministic .json.gz, LICENSE.md, README.md, metadata.json   (ODbL 1.0)
    municipal/  facilities .json, README.md                                                    (CC BY 4.0)

With --publish (owner decision of 2026-11-30, option A, docs/NETWORK_REACH_V1.md §7)
the same two databases are written to the TRACKED data/network/reach/ (without the
.gz copy) together with the public manifest the application reads. Nothing is
uploaded or deposited anywhere else.

Usage: py -3.14 scripts/prepare_network_reach_odbl_package.py [--publish]
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parents[1]
BUILD = REPO / "data" / "network" / "local" / "reach"
# The ONLY keys the network file may hold: a municipal record cannot ride along.
GRAPH_KEYS = frozenset({
    "schema", "title", "version", "area_id", "crs", "unit", "origin_m", "nodes", "edges", "osm",
    "licence", "licence_uri", "contents_licence_uri", "attribution",
})
OSM_KEYS = frozenset({"state_date", "extract_sha256", "archive_doi", "attic_query", "filter_rule"})
# Environments in which a rebuild from the Zenodo extract was checked byte-identical.
TOOLS = ("Python 3.14.5, pyproj 3.7.2 (PROJ 9.5.1), shapely 2.1.2 (2026-11-30); "
         "Python 3.9.6, pyproj 3.6.1 (PROJ 9.3.0), shapely 2.0.7 (2026-11-30)")
PUBLIC_DIR = REPO / "data" / "network" / "reach"
PUBLIC_PREFIX = "data/network/reach"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def check_network_only(graph: dict) -> None:
    """Pure: raise unless the document is exactly the OSM-derived graph."""
    extra = (set(graph) - GRAPH_KEYS) | (set(graph.get("osm", {})) - OSM_KEYS)
    if extra:
        raise ValueError(f"network file carries unexpected fields: {sorted(extra)}")
    if graph.get("schema") != "network-reach-graph/1" or graph.get("licence") != "ODbL-1.0":
        raise ValueError("not an ODbL network-reach graph")
    for key in ("nodes", "edges", "origin_m"):
        if not all(type(value) is int for value in graph[key]):
            raise ValueError(f"{key} must hold integers only")


def network_readme(graph: dict, entry: dict) -> str:
    osm = graph["osm"]
    return f"""# {graph['title']}

Version {graph['version']} - historical state of OpenStreetMap: **{osm['state_date']}**.
Not a current map.

## Licence and attribution

This database is made available under the **Open Database License (ODbL) 1.0**:
{graph['licence_uri']}
Rights in individual contents: Database Contents License 1.0, {graph['contents_licence_uri']}

> {graph['attribution']}

It is a Derivative Database of OpenStreetMap. If you publicly use an adapted version,
you must offer it under ODbL 1.0, keep it open and keep these notices.

## What it holds

`barrio-113-graph.json` ({entry['bytes']} bytes, SHA-256 `{entry['sha256']}`)

- `nodes`: x, y pairs, integer centimetres from `origin_m`, CRS EPSG:25830;
- `edges`: pairs of node indices; one per straight segment of a retained way;
- no OpenStreetMap ids, names, tags or users; no municipal or personal data.

## Source and how it was built

1. Source extract: Zenodo https://doi.org/{osm['archive_doi']}, file `osm_highway_extract.json.gz`,
   SHA-256 of the decompressed file `{osm['extract_sha256']}`.
2. Overpass query that produced the extract:
   `{osm['attic_query']}`
3. Filter ({osm['filter_rule']}): street centrelines and pedestrian ways; motorway and trunk
   classes, indoor ways and `access`/`foot` = `no`/`private` excluded (an explicit foot grant
   overrides `access`). Segments are not simplified and no connection is invented.
4. Rebuild (byte-identical with the versions below):
   `py -3.14 scripts/build_network_reach_graph.py --extract osm_highway_extract.json`
   Code (MIT): https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens
   Tool versions: {TOOLS}. A different PROJ version may move a coordinate by a centimetre
   and so change the checksum without changing the network materially.

## Quality limits

Street centrelines, not a sidewalk inventory; crossings, gates, slopes, step-free access and
opening times are not modelled or verified. OpenStreetMap completeness was not audited and no
field check was made.
"""


def municipal_readme(facilities: dict, digest: str) -> str:
    source = facilities["source"]
    return f"""# Basic sports facilities near San Isidro (access points)

**Separate database. Not part of the ODbL network file.**

Source: Ayuntamiento de Madrid, dataset {source['dataset']} (datos.madrid.es),
retrieved {source.get('retrieved_at') or 'date not recorded'}, source SHA-256 `{source.get('sha256')}`.
Licence: Creative Commons Attribution 4.0, https://creativecommons.org/licenses/by/4.0/

> {facilities['attribution']}

Changes made: {facilities['changes']}

`barrio-113-facilities.json`, SHA-256 `{digest}`, {len(facilities['facilities'])} access points.
Coordinates are the published representative points, not verified entrances.
"""


LICENSE_NOTICE = """# Licence of this database

(c) OpenStreetMap contributors.

This database, a Derivative Database of OpenStreetMap, is made available under the
Open Database License: https://opendatacommons.org/licenses/odbl/1-0/
Any rights in individual contents of the database are licensed under the Database
Contents License: https://opendatacommons.org/licenses/dbcl/1-0/

OpenStreetMap copyright and licence: https://www.openstreetmap.org/copyright
"""

ROOT_README = """# Network Reach - distribution package

Two independent databases that are never merged into one file:

| Folder | Content | Licence |
|---|---|---|
| `network/` | walking graph derived only from OpenStreetMap | ODbL 1.0 |
| `municipal/` | sports facility access points from Madrid open data | CC BY 4.0 |

The application joins them in the user's browser at run time. Verify with `sha256sum -c SHA256SUMS`.
Keeping the two files apart is a design choice, not a legal guarantee: no legal review
has certified this reading of the licences (docs/NETWORK_REACH_V1.md, section 7).
"""


def public_manifest(build: dict, files: dict) -> dict:
    """Pure: the manifest the application reads on a public host (paths into data/network/reach/)."""
    area = build["areas"][0]

    def entry(name: str) -> dict:
        data = files[name]
        return {"path": f"{PUBLIC_PREFIX}/{name}", "sha256": sha256(data), "bytes": len(data)}

    return {
        "schema": "network-reach-manifest/1",
        "publication_status": "PUBLIC",
        "export": "DISABLED",
        "export_reason": "The legal status of a per-point dossier joining municipal records with OSM-derived distances is unresolved (docs/OSMF_LWG_CONSULTATION_DRAFT.md, question 4b).",
        "areas": [{
            "id": area["id"], "name": area["name"], "max_reach_m": area["max_reach_m"],
            "graph": {**entry("network/barrio-113-graph.json"), "licence": "ODbL-1.0"},
            "facilities": {**entry("municipal/barrio-113-facilities.json"), "licence": "CC-BY-4.0"},
        }],
        "documents": {
            "package": f"{PUBLIC_PREFIX}/README.md",
            "network_licence": f"{PUBLIC_PREFIX}/network/LICENSE.md",
            "network_readme": f"{PUBLIC_PREFIX}/network/README.md",
            "municipal_readme": f"{PUBLIC_PREFIX}/municipal/README.md",
            "checksums": f"{PUBLIC_PREFIX}/SHA256SUMS",
        },
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=pathlib.Path, default=BUILD)
    parser.add_argument("--publish", action="store_true", help="write to the tracked data/network/reach/ with the public manifest")
    args = parser.parse_args(argv)
    manifest = json.loads((args.build / "manifest.json").read_text(encoding="utf-8"))
    area = manifest["areas"][0]
    raw = {}
    for kind in ("graph", "facilities"):
        data = (args.build / pathlib.Path(area[kind]["path"]).name).read_bytes()
        if sha256(data) != area[kind]["sha256"]:
            raise SystemExit(f"{kind}: SHA-256 differs from the build manifest")
        raw[kind] = data
    graph = json.loads(raw["graph"])
    check_network_only(graph)
    facilities = json.loads(raw["facilities"])

    out = PUBLIC_DIR if args.publish else REPO / "data" / "network" / "local" / f"odbl-reach-{graph['version']}"
    metadata = {
        "title": graph["title"], "version": graph["version"], "publication_status": "PUBLIC" if args.publish else "PREPARED_NOT_PUBLISHED",
        "licence": "ODbL-1.0", "contents_licence": "DbCL-1.0", "attribution": graph["attribution"],
        "osm": graph["osm"], "crs": graph["crs"], "nodes": len(graph["nodes"]) // 2, "segments": len(graph["edges"]) // 2,
        "file": "barrio-113-graph.json", "bytes": len(raw["graph"]), "sha256": sha256(raw["graph"]), "built_with": TOOLS,
    }

    def text(value: str) -> bytes:
        return value.encode("utf-8")

    files = {
        "README.md": text(ROOT_README),
        "network/barrio-113-graph.json": raw["graph"],
        "network/LICENSE.md": text(LICENSE_NOTICE),
        "network/README.md": text(network_readme(graph, area["graph"])),
        "network/metadata.json": text(json.dumps(metadata, ensure_ascii=False, indent=2, sort_keys=True) + "\n"),
        "municipal/barrio-113-facilities.json": raw["facilities"],
        "municipal/README.md": text(municipal_readme(facilities, sha256(raw["facilities"]))),
    }
    if not args.publish:
        files["network/barrio-113-graph.json.gz"] = gzip.compress(raw["graph"], compresslevel=9, mtime=0)
    for name, data in files.items():
        target = out / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    (out / "SHA256SUMS").write_bytes(text("".join(f"{sha256(data)}  {name}\n" for name, data in sorted(files.items()))))
    if args.publish:
        (out / "manifest.json").write_bytes(text(json.dumps(public_manifest(manifest, files), ensure_ascii=False, indent=2, sort_keys=True) + "\n"))
    for name, data in sorted(files.items()):
        print(f"{len(data):>9}  {name}")
    print(f"package: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
