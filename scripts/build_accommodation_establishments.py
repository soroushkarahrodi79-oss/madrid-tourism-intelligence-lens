"""Build the committed register-to-callejero accommodation crosswalk (#290).

    REGIONAL TOURISM REGISTER -> CLOSED STREET-TYPE TABLE -> OFFICIAL CALLEJERO
    ADDRESS POINT -> POSTCODE CORROBORATION -> COMMITTED, FINGERPRINTED ARTEFACT

Madrid Destino's accommodation feed (``datos.madrid.es`` 300032) is gone: every
one of its seven language resources now answers a redirect to
``www.madridcitytourism.com`` with the portal's HTML homepage and not one
latitude node, while the catalogue entry still advertises it as daily. The
``stay`` layer therefore has no published point source left, and this builder
replaces it with one assembled from two live official sources:

* the **Comunidad de Madrid tourism-accommodation register** (CC BY), which is
  authoritative about WHICH establishments are registered but publishes an
  address and no coordinate, and
* the **Official Madrid Callejero** (``datos.madrid.es`` 213605, CC BY), which
  is authoritative about WHERE a municipal address is.

So every coordinate this artefact carries is an official municipal address
point. None is estimated, interpolated, averaged from a street, taken from a
third-party geocoder or derived from a district or barrio centroid. An
establishment whose address cannot be resolved that way is recorded with its
exact residual state and no geometry, and stays off the map.

Residential universes are excluded BEFORE matching, not filtered afterwards:

* ``VIVIENDAS DE USO TU`` (viviendas de uso turistico) - a different universe
  and a different unit, which the municipality publishes itself with official
  point geometry in dataset 300694. Mixing the two would sum granted municipal
  licences with regional register entries.
* ``CASA HUESPEDES`` - rooms let inside a private dwelling. Publishing those
  addresses as map points would publish private homes.

Matching runs in declared tiers so that the cost of every relaxation is visible
in the artefact's own metadata and the strictest tier can be read on its own:

  T1  ``portal/name_as_published`` - the register's street type is mapped to the
      callejero's ``VIA_CLASE`` through a closed, hand-written table (an
      abbreviation that is not in the table is never guessed); the key is
      ``(VIA_CLASE, VIA_PAR + VIA_NOMBRE, NUMERO)`` normalised; candidates are
      ``TIPO_NDP == "PORTAL"``, the street entrance of a building, which is what
      an establishment's address denotes; the key must select exactly one
      official address point; and its ``COD_POSTAL`` must equal the postcode the
      register states.
  T2  ``portal/name_without_particle`` - the two publishers disagree about
      particles ("de la Chinchilla" against the official "DE CHINCHILLA", "de
      Carretas" against "DE LAS CARRETAS"). The name proper is the same name, so
      a particle-free key is tried, and accepted only when it is unique across
      the whole municipality.
  T3  ``facade/...`` - the same two key forms against ``TIPO_NDP == "FRENTE
      FACHADA"`` when no portal carries the address: an official municipal
      address point on the building's facade. Parcels, garages and gardens are
      never used.
  T4  ``.../clustered`` - several official points carry the address, agree on the
      postcode and lie within 30 m of each other: the first is taken and the
      spread is recorded. Beyond 30 m the record is rejected, never averaged.

A register record that states no postcode is recorded unresolved, never
admitted: its key may well be unique, but the second signal that would
corroborate it is absent, and a tourist-accommodation point in the wrong street
is worse than a missing one.

Run (needs network; the result is committed and reviewed in a pull request):

    python3 scripts/build_accommodation_establishments.py
    python3 scripts/build_accommodation_establishments.py --cache DIR   # reuse downloads

The deployment builder never runs this script. It reads the committed artefact
offline (``scripts/fill_stays_from_official_register.py``), so a deploy neither
downloads 34 MB of callejero nor depends on either portal being up, and the data
can only change through a reviewable diff.
"""

from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import json
import pathlib
import re
import sys
import unicodedata
import urllib.request
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "accommodation" / "madrid_registered_establishments.json"
META = ROOT / "data" / "accommodation" / "madrid_registered_establishments.meta.json"

CONTRACT_VERSION = "1.0.0"

REGISTER_DATASET = "https://datos.comunidad.madrid/dataset/alojamientos_turisticos"
REGISTER_CSV = (
    "https://datos.comunidad.madrid/dataset/ef437c50-5b26-4843-92c3-d8eef5507fac/"
    "resource/260e80ac-2062-41f6-9f96-4902675b1078/download/alojamientos_turisticos.csv"
)
CALLEJERO_DATASET_ID = "213605-0-callejero-oficial-madrid"
CALLEJERO_DATASET = f"https://datos.madrid.es/dataset/{CALLEJERO_DATASET_ID}"
CALLEJERO_API = f"https://datos.madrid.es/api/3/action/package_show?id={CALLEJERO_DATASET_ID}"
CALLEJERO_RESOURCE = "213605-4-callejero-oficial-madrid-csv"

# The register abbreviates the street type; the callejero spells it out. This
# table is closed on purpose: an abbreviation that is not here is reported as
# unresolved rather than guessed.
VIA_CLASE = {
    "CALLE": "CALLE", "PLAZA": "PLAZA", "AVDA": "AVENIDA", "PASEO": "PASEO",
    "CRA": "CARRERA", "CSTAN": "COSTANILLA", "TRVA": "TRAVESIA", "RONDA": "RONDA",
    "CUSTA": "CUESTA", "CTRA": "CARRETERA", "GTA": "GLORIETA", "PSAJE": "PASAJE",
    "CMNO": "CAMINO", "CLLON": "CALLEJON", "AVIA": "AUTOVIA", "BULEV": "BULEVAR",
}

# Spanish articles and prepositions the two publishers write differently.
PARTICLE_WORDS = {"DE", "DEL", "LA", "LAS", "LO", "LOS", "EL", "Y"}

# Two official address points for one address are the same doorway split in the
# municipal register. Beyond this they are different places, and the record is
# rejected rather than averaged.
SPREAD_TOLERANCE_M = 30.0

# Excluded before matching. Keys are the register's own (20-character,
# space-padded, then stripped) alojamiento_tipo values.
RESIDENTIAL_UNIVERSES = {
    "VIVIENDAS DE USO TU": "Licensed tourist dwellings (VUT): a different universe and a "
    "different unit, published by the municipality itself with official point geometry in "
    "dataset 300694. Never summed with register entries.",
    "CASA HUESPEDES": "Rooms let inside a private dwelling: publishing these addresses as "
    "map points would publish private homes.",
}

# The register's taxonomy mapped onto the layer's existing accommodation filter.
# The register's own value is kept on every record, so nothing is lost: this only
# decides which filter option a record answers to.
STAY_KIND = {
    "HOTEL": "hotel",
    "HOTEL-APART.": "apartment",
    "APART-TURISTICO": "apartment",
    "HOSTAL": "hostal",
    "PENSION": "guest",
    "HOSTERIAS": "other",
    "CAMPING": "camping",
}

UNRESOLVED_STATES = (
    "STREET_TYPE_NOT_IN_CLOSED_TABLE",
    "NO_PLAIN_STREET_NUMBER",
    "REGISTER_STATES_NO_POSTCODE",
    "NO_OFFICIAL_ADDRESS_POINT",
    "POSTCODE_DISAGREES",
    "OFFICIAL_POINTS_MORE_THAN_30_M_APART",
    "OFFICIAL_POINT_CARRIES_NO_COORDINATE",
)


def norm(value: str) -> str:
    text = unicodedata.normalize("NFD", value or "").encode("ascii", "ignore").decode("ascii")
    for ch in "-.,'":
        text = text.replace(ch, " ")
    return " ".join(text.upper().split())


def dms_to_decimal(value: str) -> float | None:
    """The callejero prints latitude/longitude as e.g. ``40 26'15.32'' N``."""
    match = re.match(r"^\s*(\d+)\D+(\d+)\D+([\d.]+)\D*\s*([NSEW])\s*$", value or "")
    if not match:
        return None
    degrees, minutes, seconds, hemisphere = match.groups()
    decimal = int(degrees) + int(minutes) / 60 + float(seconds) / 3600
    return -decimal if hemisphere in {"S", "W"} else decimal


def utm(row: dict[str, str]) -> tuple[float, float] | None:
    try:
        return (
            float(row["UTMX_ETRS"].replace(",", ".")),
            float(row["UTMY_ETRS"].replace(",", ".")),
        )
    except (KeyError, ValueError):
        return None


def metres_apart(a: dict[str, str], b: dict[str, str]) -> float | None:
    pa, pb = utm(a), utm(b)
    if pa is None or pb is None:
        return None
    return ((pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2) ** 0.5


def download(url: str, cache: pathlib.Path | None, name: str) -> tuple[bytes, dict[str, str]]:
    if cache:
        cache.mkdir(parents=True, exist_ok=True)
        path = cache / name
        if path.exists():
            return path.read_bytes(), {"from_cache": "true"}
    with urllib.request.urlopen(url, timeout=600) as response:
        payload = response.read()
        headers = {
            "http_last_modified": response.headers.get("Last-Modified") or "",
            "http_etag": response.headers.get("ETag") or "",
            "http_content_length": response.headers.get("Content-Length") or "",
        }
    if cache:
        (cache / name).write_bytes(payload)
    return payload, headers


def rows_from_csv(payload: bytes, encoding: str) -> list[dict[str, str]]:
    return list(csv.DictReader(payload.decode(encoding).splitlines(), delimiter=";"))


def index_callejero(rows: list[dict[str, str]]):
    """Index the current municipal address points, by kind, under two key forms."""
    index: dict[str, dict[tuple[str, str, str], dict[str, dict[str, str]]]] = {
        "PORTAL": collections.defaultdict(dict),
        "FRENTE FACHADA": collections.defaultdict(dict),
    }
    counted: collections.Counter = collections.Counter()
    for row in rows:
        kind = row["TIPO_NDP"]
        if kind not in index:
            continue
        counted[kind] += 1
        clase = norm(row["VIA_CLASE"])
        numero = norm(row["NUMERO"])
        name = norm(row["VIA_NOMBRE_ACENTOS"] or row["VIA_NOMBRE"])
        particle = norm(row["VIA_PAR"])
        index[kind][(clase, f"{particle} {name}".strip(), numero)][row["COD_NDP"]] = row
        if particle:
            index[kind][(clase, name, numero)][row["COD_NDP"]] = row
    return index, counted


def resolve(row: dict[str, str], index) -> dict[str, object]:
    """Resolve one register record. Returns a record that always states its state."""
    base = {
        "signatura": row["signatura"],
        "alojamiento_tipo": row["alojamiento_tipo"].strip(),
        "categoria": row["categoria"].strip(),
        "denominacion": row["denominacion"].strip(),
        "register_address": " ".join(
            part for part in (row["via_tipo"], row["via_nombre"], row["numero"]) if part
        ).strip(),
        "cdpostal": row["cdpostal"].strip() or None,
    }
    unresolved = {**base, "state": None, "lat": None, "lon": None, "cod_ndp": None}

    clase = VIA_CLASE.get(norm(row["via_tipo"]))
    if clase is None:
        return {**unresolved, "state": "STREET_TYPE_NOT_IN_CLOSED_TABLE"}
    numero = norm(row["numero"])
    if not numero.isdigit():
        return {**unresolved, "state": "NO_PLAIN_STREET_NUMBER"}
    if not norm(row["cdpostal"]):
        return {**unresolved, "state": "REGISTER_STATES_NO_POSTCODE"}

    full = norm(row["via_nombre"])
    bare = " ".join(word for word in full.split() if word not in PARTICLE_WORDS)
    tier = None
    found: list[dict[str, str]] = []
    for kind, label in (("PORTAL", "portal"), ("FRENTE FACHADA", "facade")):
        for key_name, key_label in ((full, "name_as_published"), (bare, "name_without_particle")):
            if not key_name:
                continue
            hits = index[kind].get((clase, key_name, numero))
            if not hits:
                continue
            found = list(hits.values())
            tier = f"{label}/{key_label}"
            break
        if tier:
            break
    if tier is None:
        return {**unresolved, "state": "NO_OFFICIAL_ADDRESS_POINT"}

    agree = [p for p in found if norm(p["COD_POSTAL"]) == norm(row["cdpostal"])]
    if not agree:
        return {**unresolved, "state": "POSTCODE_DISAGREES"}

    spread = 0.0
    if len(agree) > 1:
        distances = [metres_apart(agree[0], other) for other in agree[1:]]
        if any(d is None for d in distances):
            return {**unresolved, "state": "OFFICIAL_POINT_CARRIES_NO_COORDINATE"}
        spread = max(distances)
        if spread > SPREAD_TOLERANCE_M:
            return {**unresolved, "state": "OFFICIAL_POINTS_MORE_THAN_30_M_APART"}
        tier = f"{tier}/clustered"

    point = agree[0]
    lat = dms_to_decimal(point["LATITUD"])
    lon = dms_to_decimal(point["LONGITUD"])
    if lat is None or lon is None:
        return {**unresolved, "state": "OFFICIAL_POINT_CARRIES_NO_COORDINATE"}

    return {
        **base,
        "state": "RESOLVED",
        "stay_kind": STAY_KIND.get(base["alojamiento_tipo"], "other"),
        "official_address": f"{clase} {point['VIA_PAR']} {point['VIA_NOMBRE_ACENTOS'] or point['VIA_NOMBRE']} {point['NUMERO']}".replace("  ", " ").strip(),
        "cod_ndp": point["COD_NDP"],
        "tipo_ndp": point["TIPO_NDP"],
        "district_code": point["DISTRITO"],
        "barrio_code": point["BARRIO"],
        "match_tier": tier,
        "match_spread_m": round(spread, 1),
        "coordinate_crs": "EPSG:4326",
        "coordinate_provenance": "OFFICIAL_CALLEJERO_ADDRESS_POINT",
        "lat": round(lat, 6),
        "lon": round(lon, 6),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=pathlib.Path, default=None,
                        help="directory to hold the two official downloads between runs")
    args = parser.parse_args()

    retrieved_at = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")

    register_bytes, register_headers = download(REGISTER_CSV, args.cache, "alojamientos_turisticos.csv")
    with urllib.request.urlopen(CALLEJERO_API, timeout=120) as response:
        catalogue = json.load(response)
    resource = next(r for r in catalogue["result"]["resources"] if r["name"] == CALLEJERO_RESOURCE)
    callejero_bytes, callejero_headers = download(resource["url"], args.cache, "direccionesvigentes.csv")

    register = rows_from_csv(register_bytes.lstrip(b"\xef\xbb\xbf"), "utf-8")
    callejero = rows_from_csv(callejero_bytes, "iso-8859-15")
    index, indexed = index_callejero(callejero)

    in_madrid = [r for r in register if r["localidad"] == "Madrid"]
    universes = collections.Counter(r["alojamiento_tipo"].strip() for r in in_madrid)
    candidates = [r for r in in_madrid if r["alojamiento_tipo"].strip() not in RESIDENTIAL_UNIVERSES]

    resolved_records: list[dict[str, object]] = []
    unresolved: list[dict[str, object]] = []
    for row in candidates:
        record = resolve(row, index)
        (resolved_records if record["state"] == "RESOLVED" else unresolved).append(record)

    resolved_records.sort(key=lambda r: str(r["signatura"]))
    unresolved.sort(key=lambda r: (str(r["state"]), str(r["signatura"])))

    by_kind = collections.Counter(str(r["stay_kind"]) for r in resolved_records)
    by_type = collections.Counter(str(r["alojamiento_tipo"]) for r in resolved_records)
    by_tier = collections.Counter(str(r["match_tier"]) for r in resolved_records)
    by_state = collections.Counter(str(r["state"]) for r in unresolved)

    artefact = {
        "contract_version": CONTRACT_VERSION,
        "counts": {
            "register_rows": len(register),
            "register_rows_in_madrid": len(in_madrid),
            "candidates": len(candidates),
            "resolved": len(resolved_records),
            "unresolved": len(unresolved),
            "match_rate": round(len(resolved_records) / len(candidates), 6) if candidates else None,
            "resolved_by_register_type": dict(by_type.most_common()),
            "resolved_by_stay_kind": dict(by_kind.most_common()),
            "resolved_by_match_tier": dict(by_tier.most_common()),
            "unresolved_by_state": dict(by_state.most_common()),
        },
        "records": resolved_records,
        "unresolved": unresolved,
    }

    meta = {
        "contract_version": CONTRACT_VERSION,
        "artifact": OUTPUT.name,
        "generated_at": retrieved_at,
        "builder": "scripts/build_accommodation_establishments.py",
        "gate": "#290 core map layers restoration: the stay layer's point source",
        "what_this_is": "Registered non-residential tourist-accommodation establishments in "
        "the municipality of Madrid, each placed on an official municipal callejero address "
        "point. One record per register entry: resolved records carry an official coordinate, "
        "unresolved ones survive with their exact residual state and no geometry. No "
        "third-party geocoder, no coordinate estimation, no street or barrio centroid and no "
        "number interpolation is used anywhere.",
        "what_this_is_not": "NOT accommodation capacity, beds, places or rooms: a 300-room "
        "hotel and a 4-room pension each count as one establishment. NOT occupancy, price or "
        "demand. NOT the complete accommodation stock of Madrid: viviendas de uso turistico "
        "and casas de huespedes are excluded by design, and "
        f"{len(unresolved)} of {len(candidates)} remaining establishments could not be placed "
        "on an official address point and are absent from the map. NOT evidence that an "
        "establishment is open on any given day: the register carries no operating status. "
        "NOT a municipal register: the authority is the Comunidad de Madrid, selected to the "
        "municipality by the register's own localidad field.",
        "identity": {
            "register_record_id": "signatura",
            "street_type_table": "closed, hand-written; an abbreviation outside it is unresolved, never guessed",
            "key": "(VIA_CLASE, VIA_PAR + VIA_NOMBRE, NUMERO), normalised to ASCII upper case",
            "address_point_kinds_used": ["PORTAL", "FRENTE FACHADA"],
            "address_point_kinds_refused": ["PARCELA", "GARAJE", "JARDIN/PARQUE"],
            "corroboration": "the official address point's COD_POSTAL must equal the register's cdpostal",
            "no_postcode_policy": "unresolved (REGISTER_STATES_NO_POSTCODE), never admitted uncorroborated",
            "multi_match_policy": f"accepted only when the points agree on the postcode and lie within {SPREAD_TOLERANCE_M} m of each other; the first is taken and the spread recorded, never averaged",
            "tiers": sorted(by_tier),
            "unresolved_states": list(UNRESOLVED_STATES),
        },
        "excluded_before_matching": {
            key: {"records_in_madrid": universes.get(key, 0), "reason": reason}
            for key, reason in RESIDENTIAL_UNIVERSES.items()
        },
        "register_universes_in_madrid": dict(universes.most_common()),
        "sources": {
            "accommodation_register": {
                "dataset": REGISTER_DATASET,
                "download_url": REGISTER_CSV,
                "authority": "Comunidad de Madrid - D.G. de Turismo y Hosteleria",
                "licence": "Creative Commons Attribution",
                "format": "CSV",
                "encoding": "UTF-8 with BOM",
                "delimiter": ";",
                "reference_date": None,
                "published_at": None,
                "retrieved_at": retrieved_at,
                "source_state": "NOT_DECLARED_BY_PUBLISHER",
                "observed_resource_state": {
                    **register_headers,
                    "bytes": len(register_bytes),
                    "sha256": hashlib.sha256(register_bytes).hexdigest(),
                    "rows": len(register),
                },
            },
            "callejero": {
                "dataset": CALLEJERO_DATASET,
                "resource_id": CALLEJERO_RESOURCE,
                "download_url": resource["url"],
                "authority": "Ayuntamiento de Madrid - Callejero Oficial",
                "licence": "Creative Commons Attribution 4.0 International (CC BY 4.0)",
                "format": "CSV",
                "encoding": "ISO-8859-15",
                "delimiter": ";",
                "retrieved_at": retrieved_at,
                "observed_resource_state": {
                    **callejero_headers,
                    "bytes": len(callejero_bytes),
                    "sha256": hashlib.sha256(callejero_bytes).hexdigest(),
                    "rows": len(callejero),
                    "address_points_indexed": dict(indexed),
                },
            },
        },
        "counts": artefact["counts"],
    }

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(artefact, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    META.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"[accommodation] candidates={len(candidates)} resolved={len(resolved_records)} "
          f"({artefact['counts']['match_rate']:.4f}) unresolved={len(unresolved)}")
    for tier, count in by_tier.most_common():
        print(f"[accommodation]   tier {tier}: {count}")
    for state, count in by_state.most_common():
        print(f"[accommodation]   unresolved {state}: {count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
