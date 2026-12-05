// Offline municipal station candidate. The production extraction remains unchanged.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createGeographyIndex } from "../js/geography.js";
import extraction from "../js/extraction-bounds.js";

const [directory, retrievedAt] = process.argv.slice(2);
assert.ok(directory && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(retrievedAt || ""),
  "Usage: node scripts/audit_municipal_crtm.mjs <download-directory> <retrieval-UTC>");
const geographyBytes = await readFile(new URL("../data/geography/madrid_admin.geojson", import.meta.url));
const geography = createGeographyIndex(JSON.parse(geographyBytes));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const portal = "https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services";
const contains = ([lon, lat]) => geography.municipalityContains(lon, lat);
const { west, south, east, north } = extraction.RAIL_EXTRACTION_BOUNDS;
const inOldEnvelope = ([lon, lat]) => west <= lon && lon <= east && south <= lat && lat <= north;

async function audit(mode, layer, modeCode) {
  const files = [`${layer}.geojson`, `${layer}-count.json`, `${layer}-ids.json`];
  const bytes = await Promise.all(files.map((file) => readFile(join(directory, file))));
  const [geojson, count, ids] = bytes.map((value) => JSON.parse(value));
  assert.equal(geojson.type, "FeatureCollection", mode);
  assert.notEqual(geojson.exceededTransferLimit, true, mode);
  const objectIds = new Set(ids.objectIds);
  assert.equal(ids.objectIds.length, objectIds.size, mode);
  assert.equal(count.count, objectIds.size, mode);
  assert.equal(geojson.features.length, objectIds.size, mode);
  const stationIds = new Set();
  const records = [];
  let previousEnvelope = 0;
  let administrativeDisagreements = 0;
  const sourceEditions = new Set();
  for (const { geometry, properties: row } of geojson.features) {
    assert.ok(objectIds.delete(row.OBJECTID), `${mode}: missing or repeated OBJECTID`);
    assert.equal(row.MODO, modeCode, `${mode}: unexpected mode`);
    assert.ok(row.IDESTACION && !stationIds.has(row.IDESTACION), `${mode}: missing or repeated station ID`);
    stationIds.add(row.IDESTACION);
    assert.ok(/^\d{8}$/.test(row.FECHAACTUAL), `${mode}: invalid publisher date`);
    sourceEditions.add(row.FECHAACTUAL);
    const xy = geometry?.coordinates;
    assert.ok(geometry?.type === "Point" && xy?.length === 2 && xy.every(Number.isFinite)
      && Math.abs(xy[0]) <= 180 && Math.abs(xy[1]) <= 90, `${mode}: invalid point`);
    const inside = contains(xy);
    if (inside !== (row.CODIGOMUNICIPIO === "079")) administrativeDisagreements += 1;
    if (!inside) continue;
    if (inOldEnvelope(xy)) previousEnvelope += 1;
    records.push({ id: row.IDESTACION, name: row.DENOMINACION, lines: row.LINEAS, lon: xy[0], lat: xy[1],
      interchange: row.CODIGOINTERCAMBIADOR || null, publisherDate: row.FECHAACTUAL });
  }
  assert.equal(objectIds.size, 0, mode);
  assert.equal(administrativeDisagreements, 0, `${mode}: municipal code disagrees with official geometry`);
  assert.ok(records.length > 0, `${mode}: empty municipal candidate`);
  records.sort((a, b) => a.id.localeCompare(b.id, "en"));
  return {
    mode,
    endpoint: `${portal}/${layer}/FeatureServer/0/query`,
    files: Object.fromEntries(files.map((file, index) => [file, hash(bytes[index])])),
    rawCount: count.count,
    municipalCount: records.length,
    outsideCount: count.count - records.length,
    previousEnvelope,
    sourceEditions: [...sourceEditions].sort(),
    records,
  };
}

const metro = await audit("metro", "M4_Red", 4);
const cercanias = await audit("cercanias", "M5_Red", 5);
const metroInterchanges = new Set(metro.records.map((station) => station.interchange).filter(Boolean));
const sharedInterchanges = new Set(cercanias.records.map((station) => station.interchange)
  .filter((id) => metroInterchanges.has(id)));
console.log(JSON.stringify({
  status: "REVIEW_CANDIDATE",
  source: "Powered by CRTM · processed station records",
  licence: "https://www.crtm.es/licencia-de-uso",
  retrievedAt,
  geographySha256: hash(geographyBytes),
  unit: "Station-layer records by mode. Shared interchange IDs do not identify a unique cross-mode site.",
  coverage: "Municipal boundary filter. Source completeness, current service and cross-mode equivalence are unverified.",
  sharedInterchangeIds: sharedInterchanges.size,
  modes: [metro, cercanias],
}, null, 2));
