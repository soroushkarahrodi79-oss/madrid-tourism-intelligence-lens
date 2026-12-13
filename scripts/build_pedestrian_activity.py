#!/usr/bin/env python3
"""Build a bounded deployment snapshot of Madrid permanent pedestrian counters.

Source: Madrid Open Data dataset 300321, 2024 permanent pedestrian resource.
The source reports pedestrian counts at fixed stations by date and hour.
The builder reads the official CKAN DataStore API first and retains the direct
CSV download as a fallback. It aggregates raw rows to station-level summaries
so the static app never needs to ship or fetch the large source in the browser.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import os
import re
import sys
import tempfile
import unicodedata
import urllib.request
import urllib.parse
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

SOURCE_URL = (
    "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas/"
    "resource/300321-0-aforos-peatones-bicicletas-csv/download/"
    "300321-0-aforos-peatones-bicicletas-csv.csv"
)
DATASET_URL = "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas"
OUTPUT_PATH = Path("data/pedestrian_activity.json")
SOURCE_YEAR = 2024
RESOURCE_ID = "300321-0-aforos-peatones-bicicletas-csv"
DATASTORE_URL = "https://datos.madrid.es/api/3/action/datastore_search"
DATASTORE_PAGE_SIZE = 5000

LAT_MIN, LAT_MAX = 40.385, 40.455
LON_MIN, LON_MAX = -3.745, -3.645


def normalize_header(value: str | None) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.strip().casefold()
    return re.sub(r"[^a-z0-9]+", "_", text).strip("_")


def parse_number(value: str | None) -> float | None:
    if value is None:
        return None
    text = str(value).strip().replace(" ", "")
    if not text:
        return None
    # Counts may use a decimal comma in exported CSV variants.
    if text.count(",") == 1 and text.count(".") == 0:
        text = text.replace(",", ".")
    try:
        number = float(text)
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def parse_coordinate(value: str | None) -> float | None:
    """Parse Madrid's coordinate strings without inventing locations.

    The 2024 pedestrian resource currently serialises coordinates such as
    "40.417.386" and "-3.707.141". Those are the documented WGS84 values
    40.417386 / -3.707141 with digit-group separators inserted after the
    decimal point. Normal decimal-dot/comma forms are also accepted.
    """
    if value is None:
        return None
    text = str(value).strip().replace(" ", "").replace(",", ".")
    if not text:
        return None

    sign = ""
    if text[0] in "+-":
        sign, text = text[0], text[1:]

    parts = text.split(".")
    if len(parts) > 2 and all(part.isdigit() for part in parts):
        text = parts[0] + "." + "".join(parts[1:])

    try:
        number = float(sign + text)
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def parse_date(value: str | None) -> datetime | None:
    text = str(value or "").strip()
    if not text:
        return None
    # Production records may include the hour in the fecha field.
    date_text = text.split()[0]
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(date_text, fmt)
        except ValueError:
            pass
    return None


def decode_csv(payload: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return payload.decode(encoding)
        except UnicodeDecodeError:
            continue
    return payload.decode("latin-1", errors="replace")


def row_value(row: dict[str, str], *aliases: str) -> str:
    for alias in aliases:
        key = normalize_header(alias)
        if key in row and str(row[key] or "").strip():
            return str(row[key]).strip()
    return ""


def normalized_rows(text: str):
    sample = text[:8192]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=";,\t,")
    except csv.Error:
        dialect = csv.excel
        dialect.delimiter = ";"

    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    for raw in reader:
        yield {normalize_header(k): (v or "").strip() for k, v in raw.items() if k is not None}


def parse_pedestrian_rows(rows) -> dict:
    groups: dict[tuple[str, float, float], dict] = {}
    locations: dict[str, dict] = {}
    accepted_rows = 0
    rejected_rows = 0
    observed_keys: set[tuple[str, str, str]] = set()

    for row in rows:
        lat = parse_coordinate(row_value(row, "latitude", "latitud"))
        lon = parse_coordinate(row_value(row, "longitude", "longitud"))
        if lat is None or lon is None:
            rejected_rows += 1
            continue
        if not (LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX):
            continue

        station_id = row_value(row, "identificador", "device_id") or f"{lat:.6f},{lon:.6f}"
        address = row_value(row, "direccion", "nombre_vial")
        district = row_value(row, "distrito")
        location = {
            "id": f"pedestrian-counter-{station_id}",
            "type": "pedestrian_counter",
            "name": address or f"Pedestrian counter {station_id}",
            "stationId": station_id,
            "district": district,
            "address": address,
            "lat": round(lat, 7),
            "lon": round(lon, 7),
        }
        previous = locations.get(station_id)
        if previous and (previous["lat"] != location["lat"] or previous["lon"] != location["lon"]):
            raise ValueError(f"counter {station_id} has conflicting published coordinates")
        if not previous:
            locations[station_id] = location

        pedestrians = parse_number(row_value(row, "peatones", "bicicletas/peatones", "bicicletas_peatones"))
        if pedestrians is None or pedestrians < 0:
            rejected_rows += 1
            continue
        key = (station_id, round(lat, 6), round(lon, 6))
        date_obj = parse_date(row_value(row, "fecha"))
        date_iso = date_obj.date().isoformat() if date_obj else ""
        hour = row_value(row, "hora") or " ".join(row_value(row, "fecha").split()[1:])
        if date_iso and hour:
            observed_key = (station_id, date_iso, hour)
            if observed_key in observed_keys:
                raise ValueError(f"duplicate pedestrian observation for {station_id} on {date_iso} at {hour}")
            observed_keys.add(observed_key)

        if key not in groups:
            groups[key] = {
                "id": f"pedestrian-{station_id}",
                "type": "pedestrian",
                "name": address or f"Pedestrian counter {station_id}",
                "stationId": station_id,
                "district": district,
                "address": address,
                "lat": lat,
                "lon": lon,
                "sumPedestrians": 0.0,
                "observationCount": 0,
                "dateMin": date_iso,
                "dateMax": date_iso,
            }

        g = groups[key]
        g["sumPedestrians"] += pedestrians
        g["observationCount"] += 1
        if date_iso:
            if not g["dateMin"] or date_iso < g["dateMin"]:
                g["dateMin"] = date_iso
            if not g["dateMax"] or date_iso > g["dateMax"]:
                g["dateMax"] = date_iso
        if not g["address"] and address:
            g["address"] = address
            g["name"] = address
        if not g["district"] and district:
            g["district"] = district
        accepted_rows += 1

    stations = []
    total_sum = 0.0
    total_obs = 0
    for g in groups.values():
        obs = g["observationCount"]
        if not obs:
            continue
        mean_observed = g["sumPedestrians"] / obs
        total_sum += g["sumPedestrians"]
        total_obs += obs
        stations.append(
            {
                "id": g["id"],
                "type": "pedestrian",
                "name": g["name"],
                "stationId": g["stationId"],
                "district": g["district"],
                "address": g["address"],
                "lat": round(g["lat"], 7),
                "lon": round(g["lon"], 7),
                "meanObserved": round(mean_observed, 1),
                "observationCount": obs,
                "dateMin": g["dateMin"],
                "dateMax": g["dateMax"],
            }
        )

    stations.sort(key=lambda x: (x["name"].casefold(), x["stationId"]))
    dates = [d for s in stations for d in (s["dateMin"], s["dateMax"]) if d]

    return {
        "stations": stations,
        "counterLocations": sorted(locations.values(), key=lambda x: (x["name"].casefold(), x["stationId"])),
        "stationCount": len(stations),
        "counterLocationCount": len(locations),
        "observationCount": total_obs,
        "meanObserved": round(total_sum / total_obs, 1) if total_obs else None,
        "dateMin": min(dates) if dates else None,
        "dateMax": max(dates) if dates else None,
        "acceptedRows": accepted_rows,
        "rejectedRows": rejected_rows,
    }


def parse_pedestrian_csv(text: str) -> dict:
    return parse_pedestrian_rows(normalized_rows(text))


def datastore_rows(timeout: int = 60):
    offset = 0
    total = None

    while True:
        query = urllib.parse.urlencode(
            {
                "resource_id": RESOURCE_ID,
                "limit": DATASTORE_PAGE_SIZE,
                "offset": offset,
            }
        )
        payload = fetch_bytes(
            f"{DATASTORE_URL}?{query}",
            timeout=timeout,
            accept="application/json",
        )
        decoded = json.loads(payload.decode("utf-8"))
        if not decoded.get("success"):
            raise RuntimeError("Madrid CKAN DataStore returned success=false")

        result = decoded.get("result") or {}
        records = result.get("records") or []
        if total is None:
            total_value = result.get("total")
            if not isinstance(total_value, int) or total_value < 0:
                raise ValueError("Madrid CKAN DataStore did not declare a valid total row count")
            total = total_value

        if not records and offset < total:
            raise ValueError(f"Madrid CKAN DataStore ended at {offset} of {total} declared rows")

        for raw in records:
            yield {
                normalize_header(k): ("" if v is None else str(v).strip())
                for k, v in raw.items()
                if k is not None
            }

        offset += len(records)
        if offset >= total:
            break


def fetch_bytes(url: str, timeout: int = 60, accept: str = "text/csv,text/plain,*/*") -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "Accept": accept,
            "User-Agent": (
                "madrid-tourism-intelligence-lens/1.0 "
                "(+https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens)"
            ),
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read()


# WHY THIS EXISTS. "Unavailable" had a single public explanation ("a local
# checkout carries no counter evidence"), which is true in a checkout and FALSE
# on the deployed site, where the build did run and the portal refused the
# request. The artifact already carried the error text; what was missing was a
# machine-readable reason the interface can translate without parsing prose.
REASON_NOT_BUILT = "not_built_in_checkout"
REASON_SOURCE_REJECTED = "source_request_rejected"
REASON_SOURCE_FAILED = "source_request_failed"


def classify_unavailable_reason(detail: str) -> str:
    """Name the cause of an unavailable snapshot built by a real deployment.

    A 403 is the portal refusing the request, which is a different public fact
    from any other retrieval failure (timeout, empty parse, changed resource).
    Anything that is not recognisably a refusal stays in the generic bucket; the
    builder never guesses a cause it cannot read in the error.
    """
    text = str(detail or "").casefold()
    if "403" in text or "forbidden" in text:
        return REASON_SOURCE_REJECTED
    return REASON_SOURCE_FAILED


def unavailable_payload(error: str, retrieval_errors: list[str] | None = None) -> dict:
    return {
        "available": False,
        "generatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "source": {
            "dataset": "Madrid Open Data — Aforos de peatones y bicicletas",
            "datasetUrl": DATASET_URL,
            "resourceUrl": SOURCE_URL,
            "resourceId": RESOURCE_ID,
            "dataApiUrl": DATASTORE_URL,
            "retrievalRoute": None,
            "retrievalErrors": list(retrieval_errors or []),
            "year": SOURCE_YEAR,
            "publicationState": "unavailable",
            "retrievedAt": None,
            "sourceContentSha256": None,
            "license": "Creative Commons Attribution 4.0 International (CC BY 4.0)",
            "licenseUrl": "https://creativecommons.org/licenses/by/4.0/legalcode.es",
        },
        "scope": {
            "latMin": LAT_MIN,
            "latMax": LAT_MAX,
            "lonMin": LON_MIN,
            "lonMax": LON_MAX,
        },
        "recordSemantics": "Published permanent pedestrian-counter observations by date and hour; not tourism-specific.",
        "stations": [],
        "counterLocations": [],
        "stationCount": 0,
        "counterLocationCount": 0,
        "locationsAvailable": False,
        "activityState": "unavailable",
        "observationCount": 0,
        "dateMin": None,
        "dateMax": None,
        "error": error,
        "unavailableReason": classify_unavailable_reason(error),
    }


def canonical_sha256(value) -> str:
    # Match the browser/deployment validator's JSON.stringify number semantics:
    # JSON.parse turns a serialized 886.0 into the JS number 886, and
    # JSON.stringify emits "886". Python otherwise preserves the trailing .0,
    # producing an artifact digest that the deployment gate cannot reproduce.
    def javascript_json_numbers(item):
        if isinstance(item, float) and math.isfinite(item) and item.is_integer():
            return int(item)
        if isinstance(item, list):
            return [javascript_json_numbers(child) for child in item]
        if isinstance(item, dict):
            return {key: javascript_json_numbers(child) for key, child in item.items()}
        return item

    encoded = json.dumps(
        javascript_json_numbers(value),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def verified_last_known_good() -> dict:
    edition = json.loads(Path("data/pedestrian_activity_last_known_good.json").read_text(encoding="utf-8"))
    source = edition.get("source") or {}
    stations = edition.get("stations")
    locations = edition.get("counterLocations")
    if source.get("resourceId") != RESOURCE_ID or source.get("license") != "Creative Commons Attribution 4.0 International (CC BY 4.0)":
        raise ValueError("pedestrian last-known-good edition has no matching official resource and reuse terms")
    if not isinstance(stations, list) or not stations or edition.get("stationCount") != len(stations):
        raise ValueError("pedestrian last-known-good observation count is invalid")
    if not isinstance(locations, list) or not locations or edition.get("counterLocationCount") != len(locations):
        raise ValueError("pedestrian last-known-good counter-location count is invalid")
    if edition.get("observationCount", 0) <= 0 or edition.get("dateMin") > edition.get("dateMax"):
        raise ValueError("pedestrian last-known-good period or observation count is invalid")
    if not source.get("retrievedAt") or not source.get("recoveredFrom", {}).get("artifactSha256"):
        raise ValueError("pedestrian last-known-good edition has no dated deployment capture")
    if canonical_sha256(stations) != source.get("editionSha256"):
        raise ValueError("pedestrian last-known-good observation SHA-256 does not match")
    if canonical_sha256(locations) != source.get("locationsSha256"):
        raise ValueError("pedestrian last-known-good location SHA-256 does not match")
    station_ids = set()
    for point in stations:
        if (not point.get("stationId") or point["stationId"] in station_ids
                or not math.isfinite(float(point.get("lat", math.nan)))
                or not math.isfinite(float(point.get("lon", math.nan)))
                or not LAT_MIN <= float(point["lat"]) <= LAT_MAX
                or not LON_MIN <= float(point["lon"]) <= LON_MAX
                or int(point.get("observationCount", 0)) <= 0):
            raise ValueError("pedestrian last-known-good observations contain invalid ids, coordinates or counts")
        station_ids.add(point["stationId"])
    location_ids = set()
    for point in locations:
        if (not point.get("stationId") or point["stationId"] in location_ids
                or not math.isfinite(float(point.get("lat", math.nan)))
                or not math.isfinite(float(point.get("lon", math.nan)))
                or not LAT_MIN <= float(point["lat"]) <= LAT_MAX
                or not LON_MIN <= float(point["lon"]) <= LON_MAX):
            raise ValueError("pedestrian last-known-good locations contain invalid ids or coordinates")
        location_ids.add(point["stationId"])
    return edition


def write_atomic(payload: dict) -> None:
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=OUTPUT_PATH.parent, delete=False) as handle:
        temporary = Path(handle.name)
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, OUTPUT_PATH)


def historical_lkg_payload(detail: str, retrieval_errors: list[str]) -> dict:
    edition = verified_last_known_good()
    errors = list(retrieval_errors)
    if detail and detail not in errors:
        errors.append(detail)
    output = {
        **edition,
        "generatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "editionState": "historical_lkg",
    }
    output["source"] = {
        **edition["source"],
        "retrievalRoute": None,
        "retrievalErrors": errors,
        "publicationState": "historical_lkg",
        "fallbackReason": "Current official retrieval failed or returned no admissible observations; this verified historical observation edition is retained.",
    }
    output["error"] = None
    output["activityState"] = "historical_lkg"
    return output


def main() -> int:
    retrieval_route = None
    retrieval_errors: list[str] = []
    retrieved_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    source_content_sha256 = None
    try:
        try:
            parsed = parse_pedestrian_rows(datastore_rows())
            if not parsed["stations"]:
                raise ValueError("CKAN DataStore returned no valid pedestrian observations")
            retrieval_route = "ckan_datastore_search"
            # CKAN rows are a normalized API edition. The raw page bytes are not
            # retained by datastore_rows, so this digest names the exact
            # normalized observation and location records emitted below.
        except Exception as api_exc:
            retrieval_errors.append(f"CKAN DataStore: {api_exc}")
            payload = fetch_bytes(SOURCE_URL)
            source_content_sha256 = hashlib.sha256(payload).hexdigest()
            parsed = parse_pedestrian_csv(decode_csv(payload))
            retrieval_route = "csv_download_fallback"
        activity_available = bool(parsed["stations"])
        if not activity_available:
            empty_detail = f"{retrieval_route} returned no valid pedestrian observations"
            retrieval_errors.append(empty_detail)
            try:
                output = historical_lkg_payload(empty_detail, retrieval_errors)
                print(
                    f"[pedestrian-activity] current source returned no admissible observations; verified historical edition retained: {empty_detail}",
                    file=sys.stderr,
                )
            except Exception as lkg_exc:
                # Preserve the existing locations-only state when the source
                # supplied valid counter coordinates but no LKG is admissible.
                retrieval_errors.append(f"Last-known-good rejected: {lkg_exc}")
                output = None
        else:
            output = None
        if output is None:
            generated_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
            period_end = parsed.get("dateMax")
            edition_state = "historical" if period_end and period_end < datetime.now(timezone.utc).date().isoformat() else "current"
            content_sha = source_content_sha256 or canonical_sha256({"stations": parsed["stations"], "counterLocations": parsed["counterLocations"]})
            output = {
                "available": activity_available,
                "activityAvailable": activity_available,
                "generatedAt": generated_at,
                "editionState": edition_state,
                "source": {
                    "dataset": "Madrid Open Data — Aforos de peatones y bicicletas",
                    "datasetUrl": DATASET_URL,
                    "resourceUrl": SOURCE_URL,
                    "resourceId": RESOURCE_ID,
                    "dataApiUrl": DATASTORE_URL,
                    "retrievalRoute": retrieval_route,
                    # KEPT EVEN ON SUCCESS. When the CSV fallback saves the build,
                    # the API's refusal used to leave no trace anywhere: only the
                    # word "route" changed in the log, so a recurring 403 was
                    # documented at half strength.
                    "retrievalErrors": list(retrieval_errors),
                    "year": SOURCE_YEAR,
                    "publicationState": edition_state,
                    "retrievedAt": retrieved_at,
                    "sourceContentSha256": content_sha,
                    "sourceHashSemantics": "raw resource bytes for CSV route; normalized official records for CKAN route",
                    "editionSha256": canonical_sha256(parsed["stations"]),
                    "locationsSha256": canonical_sha256(parsed["counterLocations"]),
                    "license": "Creative Commons Attribution 4.0 International (CC BY 4.0)",
                    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/legalcode.es",
                },
                "scope": {
                    "latMin": LAT_MIN,
                    "latMax": LAT_MAX,
                    "lonMin": LON_MIN,
                    "lonMax": LON_MAX,
                },
                "recordSemantics": "Published permanent pedestrian-counter observations by date and hour; not tourism-specific.",
                "locationSemantics": "Official counter coordinates deduplicated from the same municipal resource; a location does not imply observations in every period.",
                "latestPublishedQuarterMayBeProvisional": True,
                "locationsAvailable": bool(parsed["counterLocations"]),
                "activityState": "available" if activity_available else "no_observations_in_source",
                **parsed,
                "error": None,
            }
    except Exception as exc:
        detail = "; ".join(retrieval_errors + [str(exc)]) if retrieval_errors else str(exc)
        try:
            output = historical_lkg_payload(detail, retrieval_errors)
            print(f"[pedestrian-activity] current source failed; verified historical edition retained: {detail}", file=sys.stderr)
        except Exception as lkg_exc:
            print(f"[pedestrian-activity] unavailable: {detail}; {lkg_exc}", file=sys.stderr)
            output = unavailable_payload(f"{detail}; last-known-good rejected: {lkg_exc}", retrieval_errors)

    write_atomic(output)
    # ALWAYS, not only in the failure branch: a route that failed is a fact about
    # the portal whether or not another route rescued this run.
    for failure in retrieval_errors:
        print(f"[pedestrian-activity] retrieval-route failed: {failure}", file=sys.stderr)
    print(
        "[pedestrian-activity] "
        f"available={output['available']} locations={output.get('counterLocationCount', 0)} stations={output['stationCount']} observations={output['observationCount']} "
        f"route={output.get('source', {}).get('retrievalRoute') or 'none'}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
