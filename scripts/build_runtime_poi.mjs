import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import extraction from "../js/extraction-bounds.js";
import lensData from "../js/data.js";
import { reconcileCrtmService, buildRetrievalRecord } from "./crtm_reconciliation.mjs";

const SOURCES = {
  museums: "https://datos.madrid.es/dataset/201132-0-museos/resource/201132-2-museos-json/download/201132-2-museos-json.json",
  info: "https://datos.madrid.es/dataset/201105-0-informacion-turismo/resource/201105-0-informacion-turismo-json/download/201105-0-informacion-turismo-json.json",
  // The official catalog now exposes revised resource ids (catalog metadata
  // modified 2026-07-17). EMT remains the publisher behind the municipal links.
  bikes: "https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11/resource/bd458215-6265-4941-ab2f-e2bdd849b6c6/download/bikestationbicimad_csv.csv",
  bikesGeoJson: "https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11/resource/105ce5df-793f-4e0a-a88e-5d3b3f024a5d/download/bikestationbicimad_geojson.json",
  bikesCatalogCsv: "https://datos.madrid.es/dataset/208327-0-transporte-bicicletas-bicimad/resource/208327-2-transporte-bicicletas-bicimad/download/208327-2-transporte-bicicletas-bicimad.csv",
  bikesLegacy: "https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11/resource/2370a416-4167-4009-98d1-af66de5d709d/download/estacionesbicimad.csv",
  metroStations: "https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/M4_Red/FeatureServer/0/query",
  cercaniasStations: "https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/M5_Red/FeatureServer/0/query",
  offices: "https://datos.madrid.es/dataset/206577-0-oficinas-turismo/resource/206577-0-oficinas-turismo-json/download/206577-0-oficinas-turismo.json",
  parks: "https://datos.madrid.es/dataset/200761-0-parques-jardines/resource/200761-5-parques-jardines-json/download/200761-5-parques-jardines-json.json",
};

// The rail query rectangle is defined ONCE, in js/extraction-bounds.js, and shared
// with the browser fallback in js/data.js and with the Lens eligibility test. It
// is an extraction query boundary, not evidence of complete source coverage.
// Contract 2.0.0 (#290): the municipal envelope, checked below against the
// official municipal polygon before a single request is sent.
const MUNICIPAL_ENVELOPE = extraction.envelopeParam(extraction.RAIL_EXTRACTION_BOUNDS);

// The official municipal polygon of Madrid (INE 28079), read from the canonical
// administrative artefact. Used for TWO distinct jobs that must not be confused:
//   1. a build-time assertion that the queried rectangle really does contain the
//      whole municipality (otherwise the rectangle silently under-queries);
//   2. a DESCRIPTIVE breakdown of how many returned stations fall inside the
//      municipality. That breakdown is evidence recorded in the manifest. It is
//      NEVER used to filter the published layer: filtering to the municipality
//      would make the published set smaller than the queried rectangle, and a
//      Lens just outside the boundary would then read a fabricated zero.
const municipalGeometry = await (async () => {
  // Read relative to this module, not to the working directory: it is a
  // committed repository input, unlike data/runtime_poi.json, which is the
  // build's output and stays cwd-relative.
  const admin = JSON.parse(await fs.readFile(new URL("../data/geography/madrid_admin.geojson", import.meta.url), "utf8"));
  const feature = (admin.features || []).find((f) => f.properties?.geography_level === "municipality");
  if (!feature) throw new Error("madrid_admin.geojson has no municipality feature");
  const g = feature.geometry;
  const polygons = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates];
  return { officialId: feature.properties.official_id, polygons };
})();

// Ray casting against every ring of every polygon part. A point on a hole is
// counted out by the same parity rule, which is what GeoJSON holes mean.
function insideMunicipality(lat, lon) {
  for (const polygon of municipalGeometry.polygons) {
    let crossings = 0;
    for (const ring of polygon) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[i + 1];
        if ((y1 > lat) !== (y2 > lat) && lon < x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1)) crossings += 1;
      }
    }
    if (crossings % 2 === 1) return true;
  }
  return false;
}

// Fail the build rather than query a rectangle that no longer contains the
// municipality: an under-sized rectangle produces absences that look like
// observations. Checked against the real vertices, not a stored bbox.
(function assertEnvelopeContainsMunicipality() {
  const b = extraction.RAIL_EXTRACTION_BOUNDS;
  for (const polygon of municipalGeometry.polygons) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < b.west || lon > b.east || lat < b.south || lat > b.north) {
          throw new Error(`rail extraction rectangle does not contain the municipality (vertex ${lat},${lon})`);
        }
      }
    }
  }
})();
const sourceRegistry = JSON.parse(await fs.readFile(new URL("../data/source_registry.json", import.meta.url), "utf8"));
const infoSource = sourceRegistry.sources.find((source) => source.id === "info");
const infoFloor = infoSource?.integrity_guardrail?.min_count;
const infoScope = sourceRegistry.spatial_scopes?.[infoSource?.expected_spatial_scope];
const bikeSource = sourceRegistry.sources.find((source) => source.id === "bike");
const bikeFloor = bikeSource?.integrity_guardrail?.min_count;
const railSource = sourceRegistry.sources.find((source) => source.id === "rail");
const railModeFloors = Object.fromEntries(Object.entries(railSource?.required_modes?.modes || {}).map(([mode, rule]) => [mode, rule.min_count]));

if (!Number.isInteger(infoFloor) || !infoScope || !Number.isInteger(bikeFloor)
  || !Number.isInteger(railModeFloors.metro) || !Number.isInteger(railModeFloors.cercanias)) {
  throw new Error("info, BiciMAD or rail integrity guardrail/scope is missing from data/source_registry.json");
}

function cleanText(v) {
  return String(v || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

// Parsing and identity come from js/data.js, the one implementation the browser
// fallback also uses. Two copies of this would be two chances for the published
// artefact and the fallback to disagree about which records exist, which is
// exactly the kind of drift a reader could never see.
const parseMadridOpenData = (data, type, scope = null) =>
  lensData.parseMadridOpenData(data, type, "published", scope).map(({ provenance, ...point }) => point);

function inCentralMadrid(point) {
  return (
    point.lat >= 40.385 &&
    point.lat <= 40.455 &&
    point.lon >= -3.745 &&
    point.lon <= -3.645
  );
}

function parseCrtmStations(data, mode) {
  return (data.features || [])
    .map((f, i) => {
      const c = f.geometry?.coordinates || [];
      const p = f.properties || {};
      const lon = Number(c[0]);
      const lat = Number(c[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const stationId = p.IDESTACION || p.CODIGOESTACION || p.OBJECTID || i;
      return {
        id: `rail-published-${mode}-${stationId}`,
        type: "rail",
        mode,
        name: cleanText(p.DENOMINACION || p.DENOMINACIONABREVIADA || `${mode} station`),
        lines: cleanText(p.LINEAS || ""),
        lat,
        lon,
      };
    })
    .filter(Boolean);
}

function crtmStationQuery(url) {
  const params = new URLSearchParams({
    where: "1=1",
    outFields: "IDESTACION,CODIGOESTACION,DENOMINACION,DENOMINACIONABREVIADA,LINEAS",
    returnGeometry: "true",
    geometry: MUNICIPAL_ENVELOPE,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outSR: "4326",
    f: "geojson",
  });
  return `${url}?${params.toString()}`;
}

// A failure to REACH the publisher, as opposed to a failure of what it served.
// The distinction is made here, at the only place that knows it, and is carried
// on the error itself; nothing downstream infers it from a message string.
//
// Transport (the publisher could not be reached, and a later build may well
// reach it): the request timed out, the connection failed or was reset, the name
// did not resolve, or the server answered with a transient unavailability
// status. Everything else - a 401/403/404, an empty response, a malformed CSV,
// an invalid coordinate, a count under a floor - is NOT transport. Those say
// something about the data, and they must keep blocking.
const TRANSIENT_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 507, 508, 509, 598, 599]);
const TRANSPORT_ERROR_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH",
  "ENETUNREACH", "ENETDOWN", "EPIPE", "EPROTO", "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET",
]);

class TransportFailure extends Error {
  constructor(message, transportClass) {
    super(message);
    this.name = "TransportFailure";
    this.transportClass = transportClass;
  }
}

class PublisherAccessFailure extends Error {
  constructor(message, status) {
    super(message);
    this.name = "PublisherAccessFailure";
    this.status = status;
  }
}

// The class of a thrown error, or null when it is not a transport failure. Only
// errors this function recognises can degrade a deployment, so a new failure
// mode is non-transport until it is named here deliberately.
function transportClassOf(error) {
  if (error instanceof TransportFailure) return error.transportClass;
  if (error?.name === "AbortError" || error?.name === "TimeoutError") return "transport_timeout";
  for (const node of [error, error?.cause, error?.cause?.cause]) {
    if (node instanceof TransportFailure) return node.transportClass;
    const code = node?.code;
    if (typeof code === "string" && TRANSPORT_ERROR_CODES.has(code)) return `transport_${code.toLowerCase()}`;
  }
  // Node's fetch reports an unreachable host as TypeError("fetch failed") and
  // keeps the reason in `cause`. When the cause carries no recognised code the
  // request still never reached an HTTP response, which is a transport failure.
  if (error instanceof TypeError && /fetch failed|network|socket/i.test(error.message ?? "")) {
    return "transport_connection_failed";
  }
  return null;
}

function publisherAccessClassOf(error) {
  for (const node of [error, error?.cause, error?.cause?.cause]) {
    if (node instanceof PublisherAccessFailure) return `publisher_http_${node.status}`;
  }
  return null;
}

async function fetchJson(url, timeoutMs = 15000, read = "json") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: read === "json" ? "application/json" : read === "bytes" ? "text/csv, application/geo+json, application/json" : "text/csv",
        "user-agent": "madrid-tourism-intelligence-lens/1.0 (+https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens)",
      },
    });
    if (!response.ok) {
      const message = `HTTP ${response.status} for ${url}`;
      if ([401, 403, 404].includes(response.status)) throw new PublisherAccessFailure(message, response.status);
      throw TRANSIENT_HTTP_STATUS.has(response.status)
        ? new TransportFailure(message, `transport_http_${response.status}`)
        : new Error(message);
    }
    if (read === "bytes") return Buffer.from(await response.arrayBuffer());
    return await response[read]();
  } finally {
    clearTimeout(timer);
  }
}

async function tryLayer(name, loader) {
  try {
    const points = await loader();
    // An empty response is NOT a transport failure: the publisher answered, and
    // what it answered is unusable.
    if (!points.length) throw new Error("empty response");
    return { name, points, ok: true, error: null };
  } catch (error) {
    const transportClass = transportClassOf(error);
    console.warn(`[runtime-poi] ${name} unavailable: ${error.message}${transportClass ? ` [${transportClass}]` : ""}`);
    return {
      name, points: [], ok: false, error: error.message,
      ...(transportClass ? { degradationReason: "external_transport_failure", degradationClass: transportClass } : {}),
    };
  }
}

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function verifiedBikeLastKnownGood(edition) {
  if (!edition || edition.contract_version !== "1.0.0" || edition.source_id !== "bike") {
    throw new Error("BiciMAD last-known-good edition has the wrong source or contract");
  }
  if (!Array.isArray(edition.records) || edition.records.length !== edition.record_count
    || edition.record_count < bikeFloor) {
    throw new Error("BiciMAD last-known-good edition has an invalid record count");
  }
  if (sha256(JSON.stringify(edition.records)) !== edition.records_sha256) {
    throw new Error("BiciMAD last-known-good records SHA-256 does not match");
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(edition.retrieved_at || "")
    || edition.license !== "Creative Commons Attribution 4.0 International (CC BY 4.0)"
    || !String(edition.license_url || "").includes("creativecommons.org/licenses/by/4.0")) {
    throw new Error("BiciMAD last-known-good edition is missing retrieval or reuse provenance");
  }
  const ids = new Set();
  for (const point of edition.records) {
    if (!point || point.type !== "bike" || !String(point.id || "").startsWith("bike-")
      || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)
      || !(point.lat > 40.2 && point.lat < 40.7 && point.lon > -4 && point.lon < -3.4)
      || ids.has(point.id)) {
      throw new Error("BiciMAD last-known-good edition has a duplicate id or invalid station geometry");
    }
    ids.add(point.id);
  }
  if ((!edition.recovered_from?.workflow_run && edition.recovered_from?.local_build !== true)
    || !edition.recovered_from?.artifact_sha256
    || !String(edition.dataset_url || "").startsWith("https://datos.emtmadrid.es/")) {
    throw new Error("BiciMAD last-known-good edition has no auditable capture or official source");
  }
  if (edition.capture_report?.station_count !== edition.record_count
    || !Number.isInteger(edition.capture_report?.unavailable_at_retrieval)
    || !Number.isInteger(edition.capture_report?.virtual_stations)
    || !String(edition.capture_report?.attribute_granularity_note || "").trim()) {
    throw new Error("BiciMAD last-known-good edition has no complete station-level attribute limitation note");
  }
  return edition;
}

async function tryBicimadLayer() {
  const candidates = [
    { url: SOURCES.bikes, format: "csv", route: "emt_current_csv" },
    { url: SOURCES.bikesGeoJson, format: "geojson", route: "emt_current_geojson" },
    { url: SOURCES.bikesCatalogCsv, format: "csv", route: "madrid_catalog_csv" },
    { url: SOURCES.bikesLegacy, format: "csv", route: "emt_legacy_csv" },
  ];
  const failures = [];

  for (const candidate of candidates) {
    try {
      const bytes = await fetchJson(candidate.url, 15000, "bytes");
      const text = bytes.toString("utf8");
      const parsed = candidate.format === "geojson"
        ? lensData.parseBiciMadGeoJson(JSON.parse(text), "published")
        : lensData.parseBiciMadCsv(text, "published");
      if (parsed.points.length < bikeFloor) {
        throw new Error(`BiciMAD ${candidate.route}: ${parsed.points.length} station(s), below the source guardrail of ${bikeFloor}`);
      }
      bikeRetrieval = {
        ...parsed.report,
        route: candidate.route,
        source_url: candidate.url,
        source_content_sha256: sha256(bytes),
        retrieved_at: new Date().toISOString(),
      };
      return {
        name: "bike", points: parsed.points.map(({ provenance, ...point }) => point), ok: true, error: null,
        editionState: "current_source", retrieval: bikeRetrieval,
        editionMetadata: {
          source_id: "bike", dataset_url: "https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11",
          resource_url: candidate.url, retrieved_at: bikeRetrieval.retrieved_at,
          reference_date: null, published_at: null,
          source_content_sha256: bikeRetrieval.source_content_sha256,
          record_count: parsed.points.length, license: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
          license_url: "https://creativecommons.org/licenses/by/4.0/legalcode.es",
        },
      };
    } catch (error) {
      const transportClass = transportClassOf(error);
      const classification = error instanceof PublisherAccessFailure
        ? `publisher_http_${error.status}`
        : transportClass || "source_or_integrity_failure";
      failures.push({ route: candidate.route, url: candidate.url, message: error.message, classification });
    }
  }

  const allowedUnavailableClasses = new Set(["publisher_http_401", "publisher_http_403", "publisher_http_404"]);
  const mayRetainLastKnownGood = failures.length > 0 && failures.every((failure) =>
    failure.classification.startsWith("transport_") || allowedUnavailableClasses.has(failure.classification));
  if (!mayRetainLastKnownGood) {
    return {
      name: "bike", points: [], ok: false,
      error: `No current BiciMAD route passed source validation (${failures.map((f) => `${f.route}: ${f.message}`).join("; ")})`,
      sourceErrors: failures,
    };
  }

  let edition;
  try {
    edition = verifiedBikeLastKnownGood(JSON.parse(await fs.readFile("data/bicimad_last_known_good.json", "utf8")));
  } catch (error) {
    return {
      name: "bike", points: [], ok: false,
      error: `No current BiciMAD edition passed source validation (${failures.map((f) => `${f.route}: ${f.message}`).join("; ")}); ${error.message}`,
      degradationReason: "official_source_unavailable",
      degradationClass: failures[0].classification,
      sourceErrors: failures,
    };
  }

  const fallbackReason = "All official routes returned a temporary transport failure or HTTP 401/403/404; the verified historical station edition is retained.";
  bikeRetrieval = { ...edition.recovered_from, record_count: edition.record_count, records_sha256: edition.records_sha256, source_errors: failures };
  const { records: _records, ...editionMetadata } = edition;
  return {
    name: "bike", points: edition.records, ok: true, error: null,
    editionState: "historical_lkg", editionMetadata,
    sourceErrors: failures, fallbackReason,
    retrieval: bikeRetrieval,
  };
}

// Tourist information is published by the municipal catalogue in TWO independent
// datasets, and #290 requires them to be reconciled rather than swapped:
//
//   201105  "Puntos de informacion turistica" - the municipal information points.
//   206577  "Oficinas de turismo en Madrid" - the broader set of tourist offices
//           and information points in the city, INCLUDING ones run by other
//           administrations (Comunidad de Madrid, Madrid Film Office, TIVE).
//
// On 2026-12-06, 201105 had collapsed to a single record (the Barajas T4 point),
// below its structural floor of four, so the layer withheld itself and the map
// lost tourist information entirely. 206577 published 16 records, all with
// coordinates, and CONTAINS that single 201105 record under the same catalogue
// id (178759).
//
// The published layer is therefore the DEDUPLICATED UNION of the two, keyed on
// the catalogue id that parseMadridOpenData already embeds in each point id. This
// is a declared widening of the layer's universe, not a silent substitution:
// every record carries the catalogue it came from and the operator the catalogue
// names, the registry states both datasets, and the layer is no longer described
// as municipal-only. The floor is applied to the union, which is the universe the
// layer now claims.
const INFO_CATALOGUES = lensData.MADRID_INFO_CATALOGUES.map((catalogue) => ({
  ...catalogue,
  url: SOURCES[catalogue.urlKey],
}));

// Every structural check the single-catalogue loader applied, now applied to each
// catalogue separately, so one broken catalogue still fails the layer closed
// instead of being quietly dropped from the union.
function validatedInfoCatalogue(catalogue, data) {
  const where = `official info JSON (${catalogue.id})`;
  if (!Array.isArray(data?.["@graph"])) throw new Error(`${where} is missing its @graph array`);
  const rawRecords = data["@graph"];
  const malformed = rawRecords.find((record) => {
    const location = record?.location ?? {};
    return !record || !String(record.id ?? "").trim()
      || !String(record.title ?? record.name ?? record.organization?.["organization-name"] ?? "").trim()
      || !Number.isFinite(Number(location.latitude ?? record.latitude))
      || !Number.isFinite(Number(location.longitude ?? record.longitude));
  });
  if (malformed) throw new Error(`${where} contains a row without an id, name or finite coordinates`);

  const points = parseMadridOpenData(data, "info", catalogue.id);
  if (points.length !== rawRecords.length) throw new Error(`${where} parsed ${points.length} of ${rawRecords.length} rows`);
  const ids = new Set(points.map((point) => point.id));
  if (ids.size !== points.length) throw new Error(`${where} contains duplicate ids`);
  const outside = points.find((point) => point.lat < infoScope.lat_min || point.lat > infoScope.lat_max
    || point.lon < infoScope.lon_min || point.lon > infoScope.lon_max);
  if (outside) throw new Error(`${where} contains an out-of-scope point (${outside.id})`);
  if (!points.length) throw new Error(`${where} contains no records`);

  // The operator the catalogue names travels with the record out of the shared
  // parser, so the fallback carries exactly the same attribution.
  return points.map((point) => ({ ...point, catalogue: catalogue.id }));
}

async function tryInfoLayer() {
  try {
    const responses = await Promise.all(INFO_CATALOGUES.map((catalogue) => fetchJson(catalogue.url)));
    const perCatalogue = INFO_CATALOGUES.map((catalogue, index) => validatedInfoCatalogue(catalogue, responses[index]));

    // Deduplicated union, keyed on the OFFICIAL catalogue record id, through the
    // same helper the browser fallback uses. First catalogue wins, so a record
    // published by both keeps the municipal 201105 attribution it already had.
    const points = lensData.unionInfoCatalogues(perCatalogue);
    const counts = Object.fromEntries(INFO_CATALOGUES.map((catalogue, index) => [catalogue.id, perCatalogue[index].length]));
    const composition = {
      catalogues: counts,
      union: points.length,
      duplicates_removed: perCatalogue.reduce((total, list) => total + list.length, 0) - points.length,
      note: "Deduplicated union of the municipal tourist-information catalogues 201105 and 206577, keyed on the official catalogue record id each publisher gives. Each record carries its catalogue and the operator that catalogue names; the layer is not municipal-only.",
    };

    if (points.length < infoFloor) {
      return {
        name: "info",
        points: [],
        ok: false,
        error: `official catalogue coverage below structural floor: ${points.length} valid record(s) across ${INFO_CATALOGUES.length} catalogue(s), minimum ${infoFloor}; withheld as unavailable`,
        degradationReason: "below_integrity_floor",
        observedCount: points.length,
        composition,
      };
    }
    return { name: "info", points, ok: true, error: null, composition };
  } catch (error) {
    // Classified like every other layer, so the manifest states WHY the layer is
    // missing. Whether that failure may degrade a deployment is the registry's
    // decision, not this builder's.
    const transportClass = transportClassOf(error);
    return {
      name: "info", points: [], ok: false, error: error.message,
      ...(transportClass ? { degradationReason: "external_transport_failure", degradationClass: transportClass } : {}),
    };
  }
}

// F-02: every CRTM response is published only after it has been reconciled with an
// independent count, OBJECTID list and OBJECTID enumeration for the SAME query (the
// URL built by crtmStationQuery above is the single source of the predicate). A
// failure rejects the rail layer, which the deployment-integrity gate refuses to
// publish. The per-service evidence is kept for status.rail.retrieval.
const railRetrievalEvidence = {};
async function reconciledCrtmResponse(url, mode) {
  try {
    const { geojson, evidence } = await reconcileCrtmService({ mode, queryUrl: crtmStationQuery(url), fetchJson });
    railRetrievalEvidence[mode] = evidence;
    return geojson;
  } catch (error) {
    if (error.evidence) railRetrievalEvidence[mode] = error.evidence;
    throw error;
  }
}

let bikeRetrieval = null;
let railComposition = null;

// DESCRIPTIVE evidence about the rail stations the query returned, recorded in
// the manifest so the composition of the layer can be audited without opening
// it. Nothing here filters the layer.
//
//   per_mode          how many stations each service contributed, so Metro and
//                     Cercanias can be read (and toggled) separately.
//   inside_municipality  how many of them fall inside the official municipal
//                     polygon. This is the number the #290 CRTM candidate
//                     audit reports (242 Metro / 39 Cercanias); reproducing it
//                     from a DIFFERENT extraction rectangle corroborates the
//                     candidate, it does not define the layer.
//   duplicate_ids     identity check: CRTM IDESTACION must be unique per mode.
function describeRailComposition(points, modeStatus = {}) {
  const modes = {};
  for (const mode of ["metro", "cercanias"]) {
    const ofMode = points.filter((point) => point.mode === mode);
    const ids = ofMode.map((point) => point.id);
    const available = modeStatus[mode]?.ok !== false;
    modes[mode] = {
      state: available ? "available" : "unavailable",
      queried: available ? ofMode.length : null,
      inside_municipality: available ? ofMode.filter((point) => insideMunicipality(point.lat, point.lon)).length : null,
      duplicate_ids: available ? ids.length - new Set(ids).size : null,
      unnamed: available ? ofMode.filter((point) => !point.name || /^(metro|cercanias) station$/.test(point.name)).length : null,
    };
  }
  return {
    municipality_official_id: municipalGeometry.officialId,
    municipality_source: "data/geography/madrid_admin.geojson",
    per_mode: modes,
    note: "Descriptive composition of the stations the extraction rectangle returned. `inside_municipality` is evidence about the layer, never a filter applied to it: the published set is everything the rectangle returned, so a Lens near the municipal boundary cannot read a fabricated zero.",
  };
}

async function tryRailLayer() {
  const outcomes = await Promise.all(["metro", "cercanias"].map(async (mode) => {
    const url = mode === "metro" ? SOURCES.metroStations : SOURCES.cercaniasStations;
    try {
      const geojson = await reconciledCrtmResponse(url, mode);
      const points = parseCrtmStations(geojson, mode);
      if (points.length < railModeFloors[mode]) {
        throw new Error(`${mode}: ${points.length} station(s), below the source guardrail of ${railModeFloors[mode]}`);
      }
      return { mode, ok: true, points, count: points.length, error: null };
    } catch (error) {
      const accessClass = publisherAccessClassOf(error);
      const transportClass = transportClassOf(error);
      const classification = accessClass || transportClass || "source_or_integrity_failure";
      return {
        mode, ok: false, points: [], count: 0, error: error.message, classification,
        ...(accessClass || transportClass ? { degradation_reason: "official_source_unavailable", degradation_class: classification } : {}),
      };
    }
  }));

  const failures = outcomes.filter((outcome) => !outcome.ok);
  const integrityFailures = failures.filter((outcome) => outcome.classification === "source_or_integrity_failure");
  const modeStatus = Object.fromEntries(outcomes.map((outcome) => [outcome.mode, {
    ok: outcome.ok,
    count: outcome.count,
    ...(outcome.error ? { error: outcome.error, classification: outcome.classification } : {}),
    ...(outcome.degradation_reason ? { degradation_reason: outcome.degradation_reason, degradation_class: outcome.degradation_class } : {}),
  }]));
  const points = outcomes.flatMap((outcome) => outcome.points);
  const sourceErrors = failures.map(({ mode, error, classification }) => ({ mode, message: error, classification }));

  if (integrityFailures.length) {
    return {
      name: "rail", points: [], ok: false, error: sourceErrors.map((failure) => `${failure.mode}: ${failure.message}`).join("; "),
      modeStatus, sourceErrors,
    };
  }
  if (failures.length && railSource.unavailable_under_official_source_failure_is_allowed !== true) {
    return { name: "rail", points: [], ok: false, error: "rail mode failure is not authorized by the source registry", modeStatus, sourceErrors };
  }
  if (!points.length) {
    return {
      name: "rail", points: [], ok: false,
      error: sourceErrors.map((failure) => `${failure.mode}: ${failure.message}`).join("; "),
      degradationReason: "official_source_unavailable", degradationClass: sourceErrors[0]?.classification,
      modeStatus, sourceErrors,
    };
  }

  railComposition = describeRailComposition(points, modeStatus);
  return {
    name: "rail", points, ok: true, error: failures.length ? sourceErrors.map((failure) => `${failure.mode}: ${failure.message}`).join("; ") : null,
    ...(failures.length ? { partial: true, modeStatus, sourceErrors } : { modeStatus }),
  };
}

const results = await Promise.all([
  tryLayer("museum", () => fetchJson(SOURCES.museums).then((d) => parseMadridOpenData(d, "museum"))),
  tryInfoLayer(),
  tryBicimadLayer(),
  tryRailLayer(),
  tryLayer("park", () =>
    fetchJson(SOURCES.parks)
      .then((d) => parseMadridOpenData(d, "park"))
      .then((points) => points.filter(inCentralMadrid))
  ),
]);

const output = {
  generatedAt: new Date().toISOString(),
  sourceMode: "deployment-snapshot",
  layers: Object.fromEntries(results.map((r) => [r.name, r.points])),
  status: Object.fromEntries(
    results.map((r) => [
      r.name,
      {
        ok: r.ok,
        count: r.points.length,
        error: r.error,
        ...(r.degradationReason ? { degradation_reason: r.degradationReason } : {}),
        ...(r.degradationClass ? { degradation_class: r.degradationClass } : {}),
        ...(Number.isInteger(r.observedCount) ? { observed_count: r.observedCount } : {}),
        ...(r.editionState ? { edition_state: r.editionState } : {}),
        ...(r.editionMetadata ? { edition_metadata: r.editionMetadata } : {}),
        ...(r.sourceErrors?.length ? { source_errors: r.sourceErrors } : {}),
        ...(r.fallbackReason ? { fallback_reason: r.fallbackReason } : {}),
        ...(r.partial ? { partial: true } : {}),
        ...(r.modeStatus ? { mode_status: r.modeStatus } : {}),
        // The rectangle the rail query used, recorded so the browser can verify
        // it interprets the same contract (and fail closed when it does not).
        ...(r.name === "rail" ? { extraction: extraction.RAIL_EXTRACTION_RECORD, retrieval: buildRetrievalRecord(railRetrievalEvidence), ...(railComposition ? { composition: railComposition } : {}) } : {}),
        ...(r.name === "bike" && bikeRetrieval ? { retrieval: bikeRetrieval } : {}),
        ...(r.name === "info" && r.composition ? { composition: r.composition } : {}),
      },
    ])
  ),
  sources: SOURCES,
};

const outputTemp = `data/runtime_poi.json.tmp-${process.pid}`;
await fs.writeFile(outputTemp, JSON.stringify(output, null, 2) + "\n");
await fs.rename(outputTemp, "data/runtime_poi.json");

for (const r of results) {
  console.log(`[runtime-poi] ${r.name}: ${r.ok ? r.points.length + " points" : "unavailable"}`);
}
