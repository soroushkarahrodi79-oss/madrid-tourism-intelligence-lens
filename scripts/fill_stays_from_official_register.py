"""Publish the `stay` layer into the deployment artefact, offline (#290).

Madrid Destino's accommodation feed (`datos.madrid.es` 300032) is gone: all seven
of its language resources redirect to `www.madridcitytourism.com` and serve the
portal's HTML homepage with no coordinate in it, so there is nothing left to
fetch at deploy time. The layer's point source is now the committed, reviewed
crosswalk `data/accommodation/madrid_registered_establishments.json`, built by
`scripts/build_accommodation_establishments.py` from the Comunidad de Madrid
tourism register and the Official Madrid Callejero.

This step therefore makes NO network request. It reads the committed artefact,
publishes its resolved records as the `stay` layer, and copies the crosswalk's
own counts into `status.stay.composition` so the published artefact states its
coverage limit in its own bytes: how many registered establishments were
candidates, how many were placed on an official address point, and how many were
not and are therefore absent from the map.

Run after `scripts/build_runtime_poi.mjs`:

    python3 scripts/fill_stays_from_official_register.py
"""

from __future__ import annotations

import json
import re
import pathlib
import sys
from collections import Counter

ROOT = pathlib.Path(__file__).resolve().parents[1]
CROSSWALK = ROOT / "data" / "accommodation" / "madrid_registered_establishments.json"
CROSSWALK_META = ROOT / "data" / "accommodation" / "madrid_registered_establishments.meta.json"
OUTPUT_PATH = ROOT / "data" / "runtime_poi.json"

# What the registry's authoritative-builder guard looks for in status.stay.source:
# the two official authorities this layer is assembled from, and nothing else.
SOURCE = "Comunidad de Madrid tourism register + Official Madrid Callejero"
DATASETS = (
    "https://datos.comunidad.madrid/dataset/alojamientos_turisticos"
    " + https://datos.madrid.es/dataset/213605-0-callejero-oficial-madrid"
)


def point_from(record: dict) -> dict:
    return {
        "id": f"stay-register-{record['signatura']}",
        "type": "stay",
        "name": record["denominacion"] or record["alojamiento_tipo"],
        "stayKind": record["stay_kind"],
        # The register's own taxonomy, kept verbatim: the filter's stayKind is a
        # mapping onto the UI's vocabulary, this is what the publisher said.
        "accommodationType": record["alojamiento_tipo"],
        "accommodationCategory": record["categoria"],
        "accommodationSubcategory": "",
        "registerId": record["signatura"],
        "address": record["official_address"],
        # Which official address point carries this coordinate, and how it was
        # reached. Shown in the popup: the reader can tell a building entrance
        # from a facade point, and a direct match from a relaxed one.
        "addressPoint": record["tipo_ndp"],
        "addressPointId": record["cod_ndp"],
        "addressMatch": record["match_tier"],
        "lat": record["lat"],
        "lon": record["lon"],
    }


def main() -> int:
    payload = json.loads(OUTPUT_PATH.read_text(encoding="utf-8")) if OUTPUT_PATH.exists() else {}
    layers = payload.setdefault("layers", {})
    status = payload.setdefault("status", {})
    payload.setdefault("sources", {})["stays"] = DATASETS

    if not CROSSWALK.exists():
        layers["stay"] = []
        status["stay"] = {
            "ok": False,
            "count": 0,
            "error": f"missing committed crosswalk {CROSSWALK.relative_to(ROOT)}",
            "source": SOURCE,
        }
        OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[runtime-poi] stay: UNAVAILABLE, {status['stay']['error']}")
        return 0

    crosswalk = json.loads(CROSSWALK.read_text(encoding="utf-8"))
    meta = json.loads(CROSSWALK_META.read_text(encoding="utf-8")) if CROSSWALK_META.exists() else {}
    records = [r for r in crosswalk.get("records", []) if r.get("state") == "RESOLVED"]
    points = [point_from(r) for r in records]
    counts = crosswalk.get("counts", {})
    sources_meta = meta.get("sources") or {}
    register = sources_meta.get("accommodation_register") or {}
    callejero = sources_meta.get("callejero") or {}
    # The callejero resource is published one dated file at a time
    # (direccionesvigentes_YYYYMMDD.csv); that date is the edition, and it is
    # read from the URL the crosswalk actually downloaded, never assumed.
    edition_match = re.search(r"direccionesvigentes_(\d{4})(\d{2})(\d{2})", callejero.get("download_url") or "")
    callejero_edition = "-".join(edition_match.groups()) if edition_match else None

    layers["stay"] = points
    status["stay"] = {
        "ok": bool(points),
        "count": len(points),
        "error": None if points else "the committed crosswalk resolved no establishment",
        "source": SOURCE,
        # The layer's own coverage statement, carried in the artefact so the
        # browser never has to infer it: a count inside a Lens is a count of
        # REGISTERED establishments PLACED on an official address point, and
        # these numbers say how far that is from the register itself.
        "composition": {
            "crosswalk_contract_version": crosswalk.get("contract_version"),
            "crosswalk_generated_at": meta.get("generated_at"),
            # The dates of the SOURCES, kept apart from the crosswalk build date
            # and from the deployment date. The register declares no edition
            # date of its own, so what is published is the date it was retrieved
            # and the fact that the publisher declared none; the callejero
            # edition is the dated resource the Ayuntamiento published.
            "register_retrieved_at": register.get("retrieved_at"),
            "register_edition_state": register.get("source_state"),
            "callejero_edition": callejero_edition,
            "callejero_retrieved_at": callejero.get("retrieved_at"),
            "register_rows_in_madrid": counts.get("register_rows_in_madrid"),
            "excluded_universes": {
                key: value.get("records_in_madrid")
                for key, value in (meta.get("excluded_before_matching") or {}).items()
            },
            "candidates": counts.get("candidates"),
            "published": len(points),
            "unresolved": counts.get("unresolved"),
            "match_rate": counts.get("match_rate"),
            "by_match_tier": counts.get("resolved_by_match_tier"),
            "unresolved_by_state": counts.get("unresolved_by_state"),
            "coordinate_provenance": "OFFICIAL_CALLEJERO_ADDRESS_POINT",
            "note": "Registered non-residential tourist-accommodation establishments placed on "
            "an official municipal callejero address point. One record per establishment, never "
            "beds, rooms or places. Viviendas de uso turistico and casas de huespedes are "
            "excluded by design, and the unresolved establishments are absent from the map: the "
            "layer is a known, quantified subset of the register, not the accommodation stock "
            "of Madrid.",
        },
    }

    OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    kinds = ", ".join(f"{k}={v}" for k, v in sorted(Counter(p["stayKind"] for p in points).items()))
    print(f"[runtime-poi] stay: {len(points)} establishments from {SOURCE}")
    print(f"[runtime-poi] stay classification: {kinds}")
    print(f"[runtime-poi] stay coverage: {counts.get('resolved')}/{counts.get('candidates')} "
          f"candidates placed on an official address point ({counts.get('match_rate')})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
