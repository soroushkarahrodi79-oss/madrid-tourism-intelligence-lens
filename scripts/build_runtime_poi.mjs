import fs from "node:fs/promises";
import extraction from "../js/extraction-bounds.js";
import lensData from "../js/data.js";
import { reconcileCrtmService, buildRetrievalRecord } from "./crtm_reconciliation.mjs";

const SOURCES = {
  museums: "https://datos.madrid.es/dataset/201132-0-museos/resource/201132-2-museos-json/download/201132-2-museos-json.json",
  info: "https://datos.madrid.es/dataset/201105-0-informacion-turismo/resource/201105-0-informacion-turismo-json/download/201105-0-informacion-turismo-json.json",
  bikes: "https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11/resource/2370a416-4167-4009-98d1-af66de5d709d/download/estacionesbicimad.csv",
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

if (!Number.isInteger(infoFloor) || !infoScope) {
  throw new Error("info integrity guardrail or scope is missing from data/source_registry.json");
}

function cleanText(v) {
  return String(v || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function parseMadridOpenData(data, type) {
  const arr = data["@graph"] || data.graph || [];
  return arr
    .map((r, i) => {
      const loc = r.location || {};
      const lat = Number(loc.latitude ?? r.latitude);
      const lon = Number(loc.longitude ?? r.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      return {
        id: `${type}-published-${r.id || i}`,
        type,
        name: cleanText(r.title || r.name || r.organization?.["organization-name"] || type),
        lat,
        lon,
      };
    })
    .filter(Boolean);
}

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

async function fetchJson(url, timeoutMs = 15000, read = "json") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: read === "json" ? "application/json" : "text/csv",
        "user-agent": "madrid-tourism-intelligence-lens/1.0 (+https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens)",
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return await response[read]();
  } finally {
    clearTimeout(timer);
  }
}

async function tryLayer(name, loader) {
  try {
    const points = await loader();
    if (!points.length) throw new Error("empty response");
    return { name, points, ok: true, error: null };
  } catch (error) {
    console.warn(`[runtime-poi] ${name} unavailable: ${error.message}`);
    return { name, points: [], ok: false, error: error.message };
  }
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
const INFO_CATALOGUES = [
  { id: "201105", url: SOURCES.info, dataset: "https://datos.madrid.es/dataset/201105-0-informacion-turismo" },
  { id: "206577", url: SOURCES.offices, dataset: "https://datos.madrid.es/dataset/206577-0-oficinas-turismo" },
];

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

  const points = parseMadridOpenData(data, "info");
  if (points.length !== rawRecords.length) throw new Error(`${where} parsed ${points.length} of ${rawRecords.length} rows`);
  const ids = new Set(points.map((point) => point.id));
  if (ids.size !== points.length) throw new Error(`${where} contains duplicate ids`);
  const outside = points.find((point) => point.lat < infoScope.lat_min || point.lat > infoScope.lat_max
    || point.lon < infoScope.lon_min || point.lon > infoScope.lon_max);
  if (outside) throw new Error(`${where} contains an out-of-scope point (${outside.id})`);
  if (!points.length) throw new Error(`${where} contains no records`);

  // The operator the catalogue itself names. Carried per record so a Comunidad de
  // Madrid office is never read as a municipal one; never inferred from the name.
  return points.map((point, index) => ({
    ...point,
    catalogue: catalogue.id,
    operator: cleanText(rawRecords[index]?.organization?.["organization-name"] || "") || null,
  }));
}

async function tryInfoLayer() {
  try {
    const responses = await Promise.all(INFO_CATALOGUES.map((catalogue) => fetchJson(catalogue.url)));
    const perCatalogue = INFO_CATALOGUES.map((catalogue, index) => validatedInfoCatalogue(catalogue, responses[index]));

    // Deduplicated union, keyed on the point id, which carries the catalogue
    // record id. First catalogue wins, so a record published by both keeps the
    // municipal 201105 attribution it already had.
    const byId = new Map();
    for (const points of perCatalogue) {
      for (const point of points) if (!byId.has(point.id)) byId.set(point.id, point);
    }
    const points = [...byId.values()];
    const counts = Object.fromEntries(INFO_CATALOGUES.map((catalogue, index) => [catalogue.id, perCatalogue[index].length]));
    const composition = {
      catalogues: counts,
      union: points.length,
      duplicates_removed: perCatalogue.reduce((total, list) => total + list.length, 0) - points.length,
      note: "Deduplicated union of the municipal tourist-information catalogues 201105 and 206577, keyed on the catalogue record id. Each record carries its catalogue and the operator that catalogue names; the layer is not municipal-only.",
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
    return { name: "info", points: [], ok: false, error: error.message };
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
function describeRailComposition(points) {
  const modes = {};
  for (const mode of ["metro", "cercanias"]) {
    const ofMode = points.filter((point) => point.mode === mode);
    const ids = ofMode.map((point) => point.id);
    modes[mode] = {
      queried: ofMode.length,
      inside_municipality: ofMode.filter((point) => insideMunicipality(point.lat, point.lon)).length,
      duplicate_ids: ids.length - new Set(ids).size,
      unnamed: ofMode.filter((point) => !point.name || /^(metro|cercanias) station$/.test(point.name)).length,
    };
  }
  return {
    municipality_official_id: municipalGeometry.officialId,
    municipality_source: "data/geography/madrid_admin.geojson",
    per_mode: modes,
    note: "Descriptive composition of the stations the extraction rectangle returned. `inside_municipality` is evidence about the layer, never a filter applied to it: the published set is everything the rectangle returned, so a Lens near the municipal boundary cannot read a fabricated zero.",
  };
}

const results = await Promise.all([
  tryLayer("museum", () => fetchJson(SOURCES.museums).then((d) => parseMadridOpenData(d, "museum"))),
  tryInfoLayer(),
  tryLayer("bike", async () => {
    const parsed = lensData.parseBiciMadCsv(await fetchJson(SOURCES.bikes, 15000, "text"), "published");
    bikeRetrieval = parsed.report;
    // The loader assigns provenance, as for the other published layers.
    return parsed.points.map(({ provenance, ...point }) => point);
  }),
  tryLayer("rail", async () => {
    // allSettled so the evidence of BOTH services is recorded even when one fails.
    const settled = await Promise.allSettled([
      reconciledCrtmResponse(SOURCES.metroStations, "metro").then((d) => parseCrtmStations(d, "metro")),
      reconciledCrtmResponse(SOURCES.cercaniasStations, "cercanias").then((d) => parseCrtmStations(d, "cercanias")),
    ]);
    const rejected = settled.find((r) => r.status === "rejected");
    if (rejected) throw rejected.reason;
    const points = settled.flatMap((r) => r.value);
    railComposition = describeRailComposition(points);
    return points;
  }),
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
        ...(Number.isInteger(r.observedCount) ? { observed_count: r.observedCount } : {}),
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

await fs.writeFile("data/runtime_poi.json", JSON.stringify(output, null, 2) + "\n");

for (const r of results) {
  console.log(`[runtime-poi] ${r.name}: ${r.ok ? r.points.length + " points" : "unavailable"}`);
}
