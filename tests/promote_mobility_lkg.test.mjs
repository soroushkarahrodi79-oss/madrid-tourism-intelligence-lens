import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { preparePromotion, promote, writePromotion } from "../scripts/promote_mobility_lkg.mjs";

const root = new URL("../data/", import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, root), "utf8"));
const hash = (value) => createHash("sha256").update(value).digest("hex");
const same = (value) => structuredClone(value);
const acceptedGate = () => ({ ok: true, errors: [], warnings: [], manifest: { build_state: "pass" } });
const rejectedGate = (message) => () => ({ ok: false, errors: [message], warnings: [], manifest: { build_state: "fail" } });

function fixture() {
  const bike = read("bicimad_last_known_good.json");
  const pedestrian = read("pedestrian_activity_last_known_good.json");
  const records = same(bike.records);
  records[0].name += " official revision";
  const activity = same(pedestrian);
  activity.stations[0].name += " official revision";
  activity.editionState = "historical";
  activity.activityState = "available";
  activity.source.publicationState = "historical";
  activity.source.retrievalRoute = "csv_download_fallback";
  activity.source.retrievedAt = "2026-12-13T18:00:00Z";
  activity.source.sourceContentSha256 = "a".repeat(64);
  activity.source.editionSha256 = "b".repeat(64);
  activity.source.locationsSha256 = pedestrian.source.locationsSha256;
  activity.rejectedRows = 0;
  const retrieval = {
    source_url: bike.resource_url_at_capture,
    source_content_sha256: "c".repeat(64),
    sourceRows: records.length + 1, stationCount: records.length,
    excluded: [{ row: 457, number: "508-old", reason: "inactive" }],
    duplicateBaseRows: 0, unavailableAtRetrieval: 13, virtualStations: 1,
    publisherReportedAnchors: 12000,
  };
  return {
    existing: { bike, pedestrian },
    artifacts: {
      "runtime_poi.json": { layers: { bike: records }, status: { bike: {
        ok: true, edition_state: "current_source", retrieval,
        edition_metadata: {
          dataset_url: bike.dataset_url, resource_url: retrieval.source_url,
          retrieved_at: "2026-12-13T18:00:00Z", source_content_sha256: retrieval.source_content_sha256,
          license: bike.license, license_url: bike.license_url,
        },
      } } },
      "pedestrian_activity.json": activity,
    },
    registry: { sources: [{ id: "bike", integrity_guardrail: { min_count: 250 } },
      { id: "pedestrian", integrity_guardrail: { min_count: 8 } }] },
    provenance: { commit: "aff5a2fd", workflowRun: "test-run", runtimeSha256: "d".repeat(64), pedestrianSha256: "e".repeat(64) },
    validator: acceptedGate,
  };
}

test("a complete official edition advances both LKG files with provenance and a reviewable diff", () => {
  const input = fixture();
  const result = preparePromotion(input);
  assert.deepEqual(Object.keys(result.files).sort(), ["bicimad_last_known_good.json", "pedestrian_activity_last_known_good.json"]);
  assert.equal(result.files["bicimad_last_known_good.json"].records_sha256, hash(JSON.stringify(input.artifacts["runtime_poi.json"].layers.bike)));
  assert.equal(result.files["bicimad_last_known_good.json"].capture_report.excluded[0].number, "508-old");
  assert.equal(result.files["pedestrian_activity_last_known_good.json"].dateMax, "2024-06-30");
  assert.equal(result.files["pedestrian_activity_last_known_good.json"].source.retrievedAt, "2026-12-13T18:00:00Z");
  assert.equal(result.report.pedestrian.publisher_edition, null);
  assert.equal(result.report.pedestrian.original_bytes_sha256, "a".repeat(64));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lkg-promotion-"));
  try {
    for (const file of ["bicimad_last_known_good.json", "pedestrian_activity_last_known_good.json"]) {
      fs.copyFileSync(new URL(file, root), path.join(dir, file));
    }
    writePromotion(dir, result);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "bicimad_last_known_good.json"))).record_count, input.existing.bike.record_count);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("identical normalized editions do not promote a fresh retrieval clock", () => {
  const input = fixture();
  const records = same(input.existing.bike.records);
  input.artifacts["runtime_poi.json"].layers.bike = records;
  input.artifacts["runtime_poi.json"].status.bike.retrieval.stationCount = records.length;
  const activity = input.artifacts["pedestrian_activity.json"];
  activity.stations = same(input.existing.pedestrian.stations);
  activity.source.editionSha256 = input.existing.pedestrian.source.editionSha256;
  const result = preparePromotion(input);
  assert.deepEqual(result.files, {});
  assert.equal(result.report.bike.result, "unchanged edition");
  assert.equal(result.report.pedestrian.result, "unchanged edition");
});

test("a failed second replacement rolls the first LKG back byte for byte", () => {
  const result = preparePromotion(fixture());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lkg-write-failure-"));
  const names = ["bicimad_last_known_good.json", "pedestrian_activity_last_known_good.json"];
  const before = names.map((file) => fs.readFileSync(new URL(file, root)));
  names.forEach((file, i) => fs.writeFileSync(path.join(dir, file), before[i]));
  const io = { ...fs, renameSync(source, target) {
    if (source.includes(".next-") && target.endsWith("pedestrian_activity_last_known_good.json")) {
      throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    }
    return fs.renameSync(source, target);
  } };
  try {
    assert.throws(() => writePromotion(dir, result, io), /disk full/);
    names.forEach((file, i) => assert.deepEqual(fs.readFileSync(path.join(dir, file)), before[i]));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("HTTP refusal, outage, empty, malformed, truncated, duplicates and guardrail failure leave both LKG byte-identical", () => {
  const cases = {
    http: (x) => { x.artifacts["runtime_poi.json"].status.bike = { ok: false, source_errors: [{ classification: "publisher_http_403" }] }; },
    outage: (x) => { x.artifacts["runtime_poi.json"].status.bike.edition_state = "historical_lkg"; },
    empty: (x) => { x.artifacts["runtime_poi.json"].layers.bike = []; },
    malformed: (x) => { x.artifacts["runtime_poi.json"].status.bike.retrieval = null; },
    truncated: (x) => { x.artifacts["pedestrian_activity.json"].observationCount -= 1; },
    duplicate: (x) => { x.validator = rejectedGate("duplicate station id"); },
    duplicate_bases: (x) => { x.artifacts["runtime_poi.json"].status.bike.retrieval.duplicateBaseRows = 1; },
    guardrail: (x) => { x.artifacts["runtime_poi.json"].layers.bike = x.artifacts["runtime_poi.json"].layers.bike.slice(0, 249); },
    rejected_rows: (x) => { x.artifacts["pedestrian_activity.json"].rejectedRows = 1; },
    failed_build: (x) => { x.buildStepOutcome = "failure"; x.validator = ({ buildStepOutcome }) => rejectedGate(buildStepOutcome)(); },
  };
  for (const [name, change] of Object.entries(cases)) {
    const input = fixture();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lkg-rejected-"));
    const names = ["bicimad_last_known_good.json", "pedestrian_activity_last_known_good.json"];
    const before = names.map((file) => fs.readFileSync(new URL(file, root)));
    names.forEach((file, i) => fs.writeFileSync(path.join(dir, file), before[i]));
    change(input);
    try {
      assert.throws(() => promote({ ...input, dataDir: dir }), undefined, name);
      names.forEach((file, i) => assert.deepEqual(fs.readFileSync(path.join(dir, file)), before[i], name));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});
