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

function runBuilder(mode) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "lens-transport-"));
  fs.mkdirSync(path.join(cwd, "data"));
  try {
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

test("B · an unreachable publisher is classified as an external transport failure", () => {
  for (const [mode, expected] of [
    ["connection_failed", "transport_connection_failed"],
    ["dns", "transport_enotfound"],
    ["timeout", "transport_timeout"],
    ["http_503", "transport_http_503"],
  ]) {
    const { out } = runBuilder(mode);
    assert.equal(out.status.bike.ok, false, mode);
    assert.equal(out.status.bike.degradation_reason, "external_transport_failure", mode);
    assert.equal(out.status.bike.degradation_class, expected, mode);
    assert.deepEqual(out.layers.bike, [], "an unreachable publisher publishes no records");
    assert.equal(out.status.bike.count, 0, "and no count: an outage is never a zero");
  }
});

test("C · a response the publisher DID serve is never a transport failure", () => {
  // 403 is an answer about access, not a failure to reach the host.
  const forbidden = runBuilder("http_403").out;
  assert.equal(forbidden.status.bike.ok, false);
  assert.match(forbidden.status.bike.error, /HTTP 403/);
  assert.equal(forbidden.status.bike.degradation_reason, undefined,
    "a 403 must keep blocking the deployment");

  // A 200 carrying something that is not the station CSV is refused by the
  // parser's own column contract, before any record is built.
  const corrupt = runBuilder("corrupt_csv").out;
  assert.equal(corrupt.status.bike.ok, false);
  assert.match(corrupt.status.bike.error, /BiciMAD CSV: unexpected header/);
  assert.equal(corrupt.status.bike.degradation_reason, undefined,
    "an unusable response must keep blocking the deployment");
  assert.deepEqual(corrupt.layers.bike, []);
});

test("the other layers are built in the same run, so one outage withholds only itself", () => {
  const { out } = runBuilder("connection_failed");
  assert.equal(out.status.rail.ok, true, "Metro and Cercanías are still built");
  assert.ok(out.layers.rail.length > 0);
  assert.ok(out.layers.rail.some((r) => r.mode === "metro"));
  assert.ok(out.layers.rail.some((r) => r.mode === "cercanias"));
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
  assert.match(authorised[0].external_transport_failure_rationale, /never as zero, never from older data/);
});
