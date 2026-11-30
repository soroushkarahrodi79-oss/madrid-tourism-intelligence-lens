// Network Evidence commands (Level 2A): closed grammar -> version-3 command ->
// planner. Entity resolution runs against the REAL official indices; the evaluated
// barrios, thresholds and figures come from the committed published summary.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

import { createGeographyIndex } from "../js/geography.js";
import { createGeoSearchIndex, searchGeoEntities } from "../js/geo-search.js";
import { createPlanningIndex } from "../js/planning-ambito.js";
import { compareAggregates, readNetworkEvidence, THRESHOLDS_M, verifyNetworkReading } from "../js/network-evidence.js";

const require = createRequire(import.meta.url);
const S = require("../js/spatial-command.js");
const N = require("../js/nl-command.js");

const bytes = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const read = (name) => JSON.parse(bytes(name).toString("utf8"));
const index = createGeoSearchIndex({
  geography: createGeographyIndex(read("data/geography/madrid_admin.geojson")),
  planning: createPlanningIndex({ geometry: read("data/planning/madrid_ambitos.geojson"), state: read("data/planning/madrid_ambito_state.json") }),
});
const parse = (text) => N.parseNaturalCommand(text, { search: (q, l) => searchGeoEntities(index, q, l) });

const summary = read("data/network/summary_1b.json");
const sha = createHash("sha256").update(bytes("data/network/summary_1b.json")).digest("hex");
const context = (over = {}) => ({
  networkEvidence: {
    status: "OK", on: false, areaId: null, thresholdM: 500, thresholds: [...THRESHOLDS_M],
    areas: summary.areas.map((a) => ({ id: a.area.id, name: a.area.name })), ...over,
  },
});
const LISTA = "BARRIO:045";
const ISIDRO = "BARRIO:113";
const ROSALES = "BARRIO:174";
const PROSPERIDAD = "BARRIO:052";
const show = (topic, extra = {}) => ({ version: 3, action: "show_network_evidence", topic, ...extra });

const ACCEPTED = [
  ["Abre Network Evidence", show("summary")],
  ["Abre la evidencia de red", show("summary")],
  ["Open network evidence", show("summary")],
  ["Analiza Lista a 500 metros", show("summary", { area: LISTA, thresholdM: 500 })],
  ["Analiza Lista a quinientos metros", show("summary", { area: LISTA, thresholdM: 500 })],
  ["Analiza el barrio de Lista a 0,5 km", show("summary", { area: LISTA, thresholdM: 500 })],
  ["Analyze Lista at 800 m", show("summary", { area: LISTA, thresholdM: 800 })],
  ["Muéstrame la brecha de Prosperidad", show("gap", { area: PROSPERIDAD })],
  ["¿Cuál es la brecha de proximidad en San Isidro a 300 metros?", show("gap", { area: ISIDRO, thresholdM: 300 })],
  ["Muéstrame la brecha de instalaciones deportivas básicas en Lista", show("gap", { area: LISTA })],
  ["Show the gap for Lista", show("gap", { area: LISTA })],
  ["Muéstrame los resultados sensibles de Lista", show("robustness", { area: LISTA })],
  ["Resultados robustos y sensibles en Los Rosales a 800 metros", show("robustness", { area: ROSALES, thresholdM: 800 })],
  ["Muestra los no evaluables en Puerta Bonita", show("not_evaluable", { area: "BARRIO:115" })],
  ["Muéstrame las limitaciones de Lista", show("method", { area: LISTA })],
  ["Muestra la metodología", show("method")],
  ["Compara San Isidro y Los Rosales a 800 metros", { version: 3, action: "compare_network_evidence", a: ISIDRO, b: ROSALES, thresholdM: 800 }],
  ["Compara la brecha de Lista y Prosperidad", { version: 3, action: "compare_network_evidence", a: LISTA, b: PROSPERIDAD }],
  ["Compare San Isidro and Los Rosales at 800 m", { version: 3, action: "compare_network_evidence", a: ISIDRO, b: ROSALES, thresholdM: 800 }],
  ["Exporta la evidencia", { version: 3, action: "export_network_evidence" }],
  ["Exporta el dossier de Lista a 300 metros", { version: 3, action: "export_network_evidence", area: LISTA, thresholdM: 300 }],
  ["Export the evidence", { version: 3, action: "export_network_evidence" }],
];

test("accepted sentences become exactly the declared version-3 command", () => {
  for (const [text, expected] of ACCEPTED) {
    const result = parse(text);
    assert.equal(result.status, "ready", `${text}: ${result.reason}`);
    assert.deepEqual(result.command, expected, text);
  }
});

test("parser refusals: units, category, repeated thresholds, unknown names, one name twice", () => {
  const cases = [
    ["Analiza Lista a 500", "MISSING_UNIT"],
    ["Analiza Lista a 500 metros y 800 metros", "CONTRADICTORY_PARAMETERS"],
    ["Muéstrame la brecha de parques en Lista", "NETWORK_CATEGORY_NOT_SUPPORTED"],
    ["Analiza Lavapiés", "UNKNOWN_ENTITY"],
    ["Compara Lista y Lista a 500 metros", "CONTRADICTORY_PARAMETERS"],
    ["Exporta la brecha ahora mismo", "UNSUPPORTED_INSTRUCTION"],
  ];
  for (const [text, reason] of cases) assert.equal(parse(text).reason, reason, text);
});

test("a name shared by a district and an ámbito is a choice, and neither is a barrio", () => {
  const result = parse("Analiza Carabanchel");
  assert.equal(result.status, "needs_choice");
  const district = N.chooseNaturalCommandCandidate(result, "location", "DISTRICT:11");
  assert.equal(S.prepareSpatialCommand(district.command, context()).error.code, "NETWORK_AREA_NOT_A_BARRIO");
});

test("the planner abstains outside what the published summary covers", () => {
  const refuse = (text, code, ctx = context()) => {
    const result = parse(text);
    assert.equal(result.status, "ready", `${text}: ${result.reason}`);
    const prepared = S.prepareSpatialCommand(result.command, ctx);
    assert.equal(prepared.ok, false, text);
    assert.equal(prepared.error.code, code, text);
  };
  refuse("Analiza Sol", "NETWORK_AREA_NOT_EVALUATED");
  refuse("Analiza el distrito de Villaverde", "NETWORK_AREA_NOT_A_BARRIO");
  refuse("Compara Lista y Sol a 500 metros", "NETWORK_AREA_NOT_EVALUATED");
  refuse("Analiza Lista a 1000 metros", "NETWORK_THRESHOLD_NOT_SUPPORTED");
  refuse("Muéstrame la brecha", "NETWORK_AREA_REQUIRED");
  refuse("Exporta la evidencia", "NETWORK_AREA_REQUIRED");
  refuse("Analiza Lista", "NETWORK_EVIDENCE_NOT_READY", context({ status: "NOT_READY" }));
  refuse("Analiza Lista", "NETWORK_EVIDENCE_UNAVAILABLE", context({ status: "UNAVAILABLE" }));
});

test("unnamed barrio and threshold come from the panel on screen", () => {
  const ctx = context({ on: true, areaId: LISTA, thresholdM: 800 });
  const plan = S.prepareSpatialCommand(parse("Muéstrame la brecha").command, ctx).plan;
  assert.deepEqual({ ...plan.target, areaIds: [...plan.target.areaIds] }, { areaId: LISTA, areaIds: [LISTA], thresholdM: 800, topic: "gap" });
  assert.equal(plan.resolved.areas[0].name, "Lista");
});

test("versions 1 and 2 keep their meaning; Lens sentences are not captured", () => {
  const v = (text) => parse(text).command;
  assert.equal(v("Ve a Barajas").version, 1);
  assert.equal(v("Compara dos círculos de 800 metros en San Isidro y Los Rosales").action, "compare_locations");
  assert.equal(v("Muestra la capa de museos").action, "set_layer");
  assert.equal(parse("Compara San Isidro y Los Rosales").reason, "COMPARE_KIND_UNSPECIFIED");
  assert.equal(S.validateSpatialCommand({ ...show("summary"), version: 1 }).error.code, "UNSUPPORTED_VERSION");
  assert.equal(S.validateSpatialCommand(show("ranking")).error.code, "INVALID_TOPIC");
  assert.equal(S.validateSpatialCommand(show("gap", { area: "Lista" })).error.code, "INVALID_AREA_ID");
});

test("the reading is the model's own rows, versioned, warned and verifiable", () => {
  const reading = readNetworkEvidence({ summary, summarySha256: sha, areaIds: [LISTA], thresholdM: 500 });
  assert.deepEqual(reading.rows, [compareAggregates(summary.areas, 500).find((r) => r.area.id === LISTA)]);
  assert.equal(reading.category, "IDB_200215");
  assert.equal(reading.data_version.summary_sha256, sha);
  assert.ok(reading.warnings.includes("SEPARATE_PAVEMENTS"));
  assert.ok(reading.warnings.includes("PORTALS_NOT_RESIDENTS_IDB_COORDINATE"));
  assert.ok(reading.dois.every((doi) => ["10.5281/zenodo.24288645", "10.5281/zenodo.24664797"].includes(doi)));
  assert.deepEqual(verifyNetworkReading(reading, summary, sha), { ok: true, problems: [] });
  const tampered = JSON.parse(JSON.stringify(reading));
  tampered.rows[0].gap += 1;
  assert.equal(verifyNetworkReading(tampered, summary, sha).ok, false);

  const pair = readNetworkEvidence({ summary, summarySha256: sha, areaIds: [ISIDRO, ROSALES], thresholdM: 800 });
  assert.ok(pair.warnings.includes("NOT_A_RANKING") && pair.warnings.includes("SENSITIVITY_THRESHOLD"));
  assert.deepEqual([...pair.dois].sort(), ["10.5281/zenodo.24288645", "10.5281/zenodo.24664797"]);
});
