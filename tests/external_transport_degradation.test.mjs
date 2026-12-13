// #290 P0: the builder must say WHY a layer is missing, and must distinguish a
// failure to REACH the publisher from a failure of what it served. Only the
// first may ever degrade a deployment, and the classification is made here, at
// the only place that sees the error.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIKE_LKG = JSON.parse(fs.readFileSync(path.join(ROOT, "data/bicimad_last_known_good.json"), "utf8"));

function runBuilder(mode, { noLkg = false } = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "lens-transport-"));
  fs.mkdirSync(path.join(cwd, "data"));
  try {
    if (!noLkg) fs.copyFileSync(path.join(ROOT, "data/bicimad_last_known_good.json"), path.join(cwd, "data/bicimad_last_known_good.json"));
    const result = spawnSync(
      process.execPath,
      ["--import", pathToFileURL(path.join(ROOT, "tests/support/stub_transport_preload.mjs")).href, path.join(ROOT, "scripts/build_runtime_poi.mjs")],
      { cwd, env: { ...process.env, TRANSPORT_STUB: mode }, encoding: "utf8" },
    );
    assert.equal(result.status, 0, `builder must always finish: ${result.stderr}`);
    return { out: JSON.parse(fs.readFileSync(path.join(cwd, "data/runtime_poi.json"), "utf8")), stderr: result.stderr };
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

test("A · a reachable publisher is published, with no degradation record", () => {
  const { out } = runBuilder("ok");
  assert.equal(out.status.bike.ok, true);
  assert.equal(out.status.bike.count, 300);
  assert.equal(out.status.bike.degradation_reason, undefined);
  assert.equal(out.status.bike.degradation_class, undefined);
});

test("B · a publisher outage retains the verified dated station edition while rail builds independently", () => {
  for (const [mode, expected] of [
    ["connection_failed", "transport_connection_failed"],
    ["dns", "transport_enotfound"],
    ["timeout", "transport_timeout"],
    ["http_503", "transport_http_503"],
    ["http_429", "transport_http_429"],
  ]) {
    const { out } = runBuilder(mode);
    assert.equal(out.status.bike.ok, true, mode);
    assert.equal(out.status.bike.edition_state, "historical_lkg", mode);
    assert.equal(out.status.bike.count, BIKE_LKG.record_count, mode);
    assert.equal(out.status.bike.edition_metadata.retrieved_at, BIKE_LKG.retrieved_at, mode);
    assert.equal(out.status.bike.retrieval.source_errors[0].classification, expected, mode);
    assert.match(out.status.bike.fallback_reason, /historical station edition/);
    assert.equal(out.status.rail.ok, true, "BiciMAD failure never disables Metro or Cercanías");
  }
});

test("C · HTTP access failures may retain a dated LKG, while corrupt data still fails closed", () => {
  const forbidden = runBuilder("http_403").out;
  assert.equal(forbidden.status.bike.ok, true);
  assert.equal(forbidden.status.bike.edition_state, "historical_lkg");
  assert.equal(forbidden.status.bike.retrieval.source_errors[0].classification, "publisher_http_403");

  // A 200 carrying HTML is refused by the parser and must not silently use the LKG.
  const corrupt = runBuilder("corrupt_csv").out;
  assert.equal(corrupt.status.bike.ok, false);
  assert.match(corrupt.status.bike.error, /unexpected header/);
  assert.equal(corrupt.status.bike.degradation_reason, undefined, "an unusable response is an integrity failure, not an outage");
  assert.deepEqual(corrupt.layers.bike, []);
});

test("D · no admissible LKG publishes an explicit empty failure state, never zero mobility", () => {
  for (const mode of ["connection_failed", "http_403", "http_404", "http_503"]) {
    const { out } = runBuilder(mode, { noLkg: true });
    assert.equal(out.status.bike.ok, false, mode);
    assert.equal(out.status.bike.count, 0, mode);
    assert.deepEqual(out.layers.bike, [], mode);
    assert.equal(out.status.bike.degradation_reason, "official_source_unavailable", mode);
    assert.equal(out.status.rail.ok, true, mode);
  }
});

test("E · current EMT CSV schema and the catalogued GeoJSON route are parsed independently", () => {
  const csv = runBuilder("current_schema").out;
  assert.equal(csv.status.bike.ok, true);
  assert.equal(csv.status.bike.edition_state, "current_source");
  assert.equal(csv.status.bike.count, 300);
  assert.equal(csv.layers.bike[0].anchorCount, 24);
  assert.equal(csv.layers.bike[0].sourceState, "IN_SERVICE");
  const geojson = runBuilder("first_route_503").out;
  assert.equal(geojson.status.bike.ok, true);
  assert.equal(geojson.status.bike.retrieval.route, "emt_current_geojson");
  assert.equal(geojson.layers.bike.length, 300);
});

test("the other layers are built in the same run, so one outage withholds only itself", () => {
  const { out } = runBuilder("connection_failed");
  assert.equal(out.status.rail.ok, true, "Metro and Cercanías are still built");
  assert.ok(out.layers.rail.length > 0);
  assert.ok(out.layers.rail.some((r) => r.mode === "metro"));
  assert.ok(out.layers.rail.some((r) => r.mode === "cercanias"));
});

test("Metro and Cercanías publish independently when the other CRTM service is unreachable", () => {
  for (const [mode, failed, kept] of [
    ["metro_failure", "metro", "cercanias"],
    ["cercanias_failure", "cercanias", "metro"],
  ]) {
    const { out } = runBuilder(mode);
    assert.equal(out.status.rail.ok, true, mode);
    assert.equal(out.status.rail.partial, true, mode);
    assert.equal(out.status.rail.mode_status[failed].ok, false, mode);
    assert.equal(out.status.rail.mode_status[failed].degradation_class, "transport_etimedout", mode);
    assert.equal(out.status.rail.mode_status[kept].ok, true, mode);
    assert.ok(out.layers.rail.length >= 15, `${mode} retains the healthy network records`);
    assert.equal(out.layers.rail.some((station) => station.mode === failed), false, mode);
    assert.equal(out.layers.rail.some((station) => station.mode === kept), true, mode);
  }
});

test("the classification is a closed list in the builder, not a catch-all", () => {
  const builder = fs.readFileSync(new URL("../scripts/build_runtime_poi.mjs", import.meta.url), "utf8");
  // The empty response is raised as a plain Error precisely so it cannot be
  // classified as transport.
  assert.match(builder, /An empty response is NOT a transport failure/);
  assert.match(builder, /TRANSPORT_ERROR_CODES = new Set\(/);
  assert.match(builder, /TRANSIENT_HTTP_STATUS = new Set\(/);
  // tryLayer never labels an unrecognised error.
  assert.match(builder, /\.\.\.\(transportClass \? \{ degradationReason: "external_transport_failure", degradationClass: transportClass \} : \{\}\)/);

  const validator = fs.readFileSync(new URL("../scripts/validate_deployment.mjs", import.meta.url), "utf8");
  assert.match(validator, /TRANSPORT_DEGRADATION_CLASSES = new Set\(/);
  assert.match(validator, /TRANSPORT_DEGRADATION_CLASSES\.has\(layerStatus\.degradation_class\)/);
  assert.match(validator, /OFFICIAL_SOURCE_UNAVAILABLE_CLASSES = new Set\(/);
  assert.doesNotMatch(validator, /continue-on-error/);
});

test("the registry authorises the outage for BiciMAD alone, and keeps it blocking", () => {
  const registry = JSON.parse(fs.readFileSync(new URL("../data/source_registry.json", import.meta.url), "utf8"));
  const authorised = registry.sources.filter((s) => s.unavailable_under_external_transport_failure_is_allowed === true);
  assert.deepEqual(authorised.map((s) => s.id), ["bike"],
    "the allowance is granted source by source, and only BiciMAD has it");
  assert.equal(authorised[0].blocks_deployment, true, "the layer still blocks for every other failure");
  assert.equal(authorised[0].unavailable_is_allowed, undefined,
    "it is NOT the blanket allowance: only a classified transport failure degrades");
  assert.ok(authorised[0].integrity_guardrail.min_count >= 250, "its collapse guardrail is untouched");
  assert.match(authorised[0].external_transport_failure_rationale, /never as zero/);
  assert.match(authorised[0].external_transport_failure_rationale, /401\/403\/404 are publisher-access failures handled separately/);
  assert.match(authorised[0].external_transport_failure_rationale, /Empty responses.*still block deployment/);
  assert.equal(authorised[0].unavailable_under_official_source_failure_is_allowed, true);
  assert.match(authorised[0].official_source_failure_rationale, /only classified transport failures or publisher HTTP 401\/403\/404 may enter the official-source-unavailable fallback/);
  assert.match(authorised[0].official_source_failure_rationale, /HTTP 401\/403\/404 are not transport failures and do not qualify under the separate external-transport rule/);
});
