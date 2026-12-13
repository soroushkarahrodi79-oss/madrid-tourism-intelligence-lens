#!/usr/bin/env node
// Explicit, reviewable promotion of already-built official editions. Run the
// three Pages builders first; this command never fetches or deploys anything.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { canonicalJson, readArtifacts, validateDeployment } from "./validate_deployment.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const digest = (value) => sha(JSON.stringify(value));
const iso = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value)) && /Z$/.test(value);
const officialBike = "https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11";
const officialPedestrian = "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function preparePromotion({ artifacts, registry, existing, provenance, buildStepOutcome = "success", validator = validateDeployment }) {
  const gate = validator({
    artifacts, registry, generatedAt: new Date().toISOString(),
    commit: provenance.commit, workflowRun: provenance.workflowRun, buildStepOutcome,
  });
  assert(gate.ok && gate.errors.length === 0, `deployment gate refused promotion: ${gate.errors.join("; ")}`);
  const runtime = artifacts["runtime_poi.json"];
  const pedestrian = artifacts["pedestrian_activity.json"];
  const bike = runtime?.status?.bike;
  const bikeRecords = runtime?.layers?.bike;
  assert(bike?.ok === true && bike.edition_state === "current_source" && Array.isArray(bikeRecords), "BiciMAD did not complete an official current-source retrieval");
  const b = bike.edition_metadata;
  const r = bike.retrieval;
  const bikeFloor = registry.sources.find((source) => source.id === "bike")?.integrity_guardrail?.min_count;
  assert(Number.isInteger(bikeFloor) && bikeRecords.length >= bikeFloor, "BiciMAD is below its source floor");
  assert(b?.dataset_url === officialBike && b?.resource_url === r?.source_url && iso(b?.retrieved_at)
    && /^[a-f0-9]{64}$/.test(b?.source_content_sha256 || "") && b.source_content_sha256 === r?.source_content_sha256,
  "BiciMAD official source, retrieval date or original-byte hash is missing");
  assert(r.stationCount === bikeRecords.length && r.sourceRows >= r.stationCount
    && Array.isArray(r.excluded) && !r.excluded.some((row) => row.reason === "invalid_coordinates")
    && r.duplicateBaseRows === 0, "BiciMAD source parse report is incomplete or contains duplicate base rows");

  const oldBike = existing.bike;
  assert(oldBike?.record_count === oldBike.records?.length && digest(oldBike.records) === oldBike.records_sha256,
    "existing BiciMAD LKG has a broken count or normalized hash");
  const bikeHash = digest(bikeRecords);
  const bikeChanged = bikeHash !== oldBike.records_sha256;
  const build = {
    commit: provenance.commit,
    candidate_build_commit: provenance.candidateBuildCommit ?? provenance.commit,
    workflow_run: provenance.workflowRun ?? null,
    local_build: provenance.workflowRun == null,
    runtime_poi_sha256: provenance.runtimeSha256,
    pedestrian_artifact_sha256: provenance.pedestrianSha256,
    manifest_sha256: provenance.manifestSha256 ?? sha(json(gate.manifest)),
    validation: "scripts/validate_deployment.mjs: pass, zero errors",
  };
  const nextBike = bikeChanged ? {
    contract_version: "1.0.0", source_id: "bike",
    authority: "Empresa Municipal de Transportes de Madrid (EMT Madrid)",
    dataset_url: officialBike,
    official_catalog_url: "https://datos.madrid.es/dataset/208327-0-transporte-bicicletas-bicimad",
    resource_url_at_capture: b.resource_url,
    reference_date: null, published_at: null, retrieved_at: b.retrieved_at,
    license: b.license, license_url: b.license_url,
    coverage: oldBike.coverage, record_count: bikeRecords.length,
    records_sha256: bikeHash, source_content_sha256: b.source_content_sha256,
    source_content_hash_note: "SHA-256 of exact official response bytes retained by the builder as a digest; raw bytes are not committed.",
    contract_note: "Official station inventory, not live bike availability. The publisher declares no station-network edition date.",
    recovered_from: { ...build, artifact_sha256: provenance.runtimeSha256 },
    records: bikeRecords,
    capture_report: {
      source_rows: r.sourceRows, station_count: r.stationCount,
      duplicate_base_rows: r.duplicateBaseRows, excluded: r.excluded,
      unavailable_at_retrieval: r.unavailableAtRetrieval ?? 0,
      virtual_stations: r.virtualStations ?? 0,
      publisher_reported_anchors: r.publisherReportedAnchors,
      attribute_granularity_note: "Per-station values are preserved only where supplied by the official response; null means unknown.",
    },
  } : null;

  assert(pedestrian?.available === true && ["historical", "current"].includes(pedestrian.editionState)
    && pedestrian.activityState === "available"
    && ["csv_download_fallback", "ckan_datastore_search"].includes(pedestrian.source?.retrievalRoute),
  "pedestrian build used fallback or has no complete official observations");
  const p = pedestrian.source;
  const oldPedestrian = existing.pedestrian;
  const oldP = oldPedestrian.source;
  assert(oldPedestrian.stationCount === oldPedestrian.stations?.length
    && oldPedestrian.counterLocationCount === oldPedestrian.counterLocations?.length
    && sha(canonicalJson(oldPedestrian.stations)) === oldP.editionSha256
    && sha(canonicalJson(oldPedestrian.counterLocations)) === oldP.locationsSha256,
  "existing pedestrian LKG has a broken count or normalized hash");
  const pedestrianFloor = registry.sources.find((source) => source.id === "pedestrian")?.integrity_guardrail?.min_count;
  assert(p.datasetUrl === officialPedestrian && p.resourceId === oldP.resourceId && iso(p.retrievedAt)
    && p.license === oldP.license && p.licenseUrl === oldP.licenseUrl,
  "pedestrian source identity, retrieval date or licence changed");
  assert(p.retrievalRoute !== "csv_download_fallback" || /^[a-f0-9]{64}$/.test(p.sourceContentSha256 || ""),
    "pedestrian CSV original-byte hash is missing");
  assert(pedestrian.stationCount >= pedestrianFloor && pedestrian.stationCount >= oldPedestrian.stationCount
    && pedestrian.observationCount >= oldPedestrian.observationCount
    && pedestrian.acceptedRows === pedestrian.observationCount && pedestrian.rejectedRows === 0
    && pedestrian.dateMin <= oldPedestrian.dateMin && pedestrian.dateMax >= oldPedestrian.dateMax,
  "pedestrian edition is partial, malformed, below the LKG volume, or has regressed period coverage");
  assert(/^[a-f0-9]{64}$/.test(p.editionSha256 || "") && /^[a-f0-9]{64}$/.test(p.locationsSha256 || ""),
    "pedestrian normalized edition hashes are missing");
  const pedestrianChanged = p.editionSha256 !== oldP.editionSha256 || p.locationsSha256 !== oldP.locationsSha256;
  const nextPedestrian = pedestrianChanged ? {
    ...pedestrian,
    generatedAt: p.retrievedAt,
    editionState: "historical_lkg",
    activityState: "historical_lkg",
    source: {
      ...p, publicationState: "historical_lkg",
      sourceContentSha256: p.retrievalRoute === "csv_download_fallback" ? p.sourceContentSha256 : null,
      sourceHashSemantics: p.retrievalRoute === "csv_download_fallback" ? "SHA-256 of exact official CSV response bytes" : "CKAN response bytes unavailable; normalized station and location hashes retained",
      recoveredFrom: {
        workflowRun: build.workflow_run, commit: build.commit,
        artifactSha256: provenance.pedestrianSha256,
        manifestSha256: build.manifest_sha256,
        runtimePoiSha256: build.runtime_poi_sha256,
      },
      fallbackReason: "Validated official historical observation edition retained for future source outages; its observed period is independent of retrieval time.",
    },
  } : null;
  return {
    files: { ...(nextBike ? { "bicimad_last_known_good.json": nextBike } : {}),
      ...(nextPedestrian ? { "pedestrian_activity_last_known_good.json": nextPedestrian } : {}) },
    report: {
      gate: "pass", errors: gate.errors.length, warnings: gate.warnings,
      bike: { result: bikeChanged ? "promote" : "unchanged edition", previous_count: oldBike.record_count, count: bikeRecords.length,
        previous_sha256: oldBike.records_sha256, normalized_sha256: bikeHash, original_bytes_sha256: b.source_content_sha256,
        retrieved_at: b.retrieved_at, publisher_edition: null },
      pedestrian: { result: pedestrianChanged ? "promote" : "unchanged edition", previous_count: oldPedestrian.observationCount,
        count: pedestrian.observationCount, previous_sha256: oldP.editionSha256, normalized_sha256: p.editionSha256,
        original_bytes_sha256: p.retrievalRoute === "csv_download_fallback" ? p.sourceContentSha256 : null,
        retrieved_at: p.retrievedAt, publisher_edition: null,
        observed_period: [pedestrian.dateMin, pedestrian.dateMax] },
      build,
    },
  };
}

function main() {
  const dataDir = path.resolve("data");
  const artifacts = readArtifacts(dataDir);
  const registry = JSON.parse(fs.readFileSync(path.join(dataDir, "source_registry.json"), "utf8"));
  const existing = {
    bike: JSON.parse(fs.readFileSync(path.join(dataDir, "bicimad_last_known_good.json"), "utf8")),
    pedestrian: JSON.parse(fs.readFileSync(path.join(dataDir, "pedestrian_activity_last_known_good.json"), "utf8")),
  };
  const provenance = {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    candidateBuildCommit: process.env.LKG_CANDIDATE_BUILD_COMMIT || null,
    workflowRun: process.env.GITHUB_RUN_ID || null,
    runtimeSha256: sha(fs.readFileSync(path.join(dataDir, "runtime_poi.json"))),
    pedestrianSha256: sha(fs.readFileSync(path.join(dataDir, "pedestrian_activity.json"))),
    manifestSha256: sha(fs.readFileSync(path.join(dataDir, "deployment_manifest.json"))),
  };
  const result = promote({ artifacts, registry, existing, provenance, dataDir,
    buildStepOutcome: process.env.DEPLOYMENT_BUILD_OUTCOME || "success" });
  console.log(json(result.report));
}

export function promote({ dataDir, ...inputs }) {
  const result = preparePromotion(inputs);
  writePromotion(dataDir, result);
  return result;
}

export function writePromotion(dataDir, result, io = fs) {
  const pending = Object.entries(result.files).map(([name, value], index) => {
    const target = path.join(dataDir, name);
    const suffix = `${process.pid}-${index}`;
    return { target, value, temporary: `${target}.next-${suffix}`, backup: `${target}.previous-${suffix}` };
  });
  const replaced = [];
  let rollbackFailed = false;
  try {
    // Nothing changes until every new file and every backup is safely staged.
    for (const item of pending) {
      io.writeFileSync(item.temporary, json(item.value));
      io.copyFileSync(item.target, item.backup);
    }
    for (const item of pending) {
      io.renameSync(item.temporary, item.target);
      replaced.push(item);
    }
  } catch (error) {
    try {
      // Rename needs no new file space, so rollback also works after ENOSPC.
      for (const item of replaced.reverse()) io.renameSync(item.backup, item.target);
    } catch (rollbackError) {
      rollbackFailed = true;
      throw new Error(`promotion failed: ${error.message}; rollback failed: ${rollbackError.message}`);
    }
    throw error;
  } finally {
    for (const item of pending) {
      if (io.existsSync(item.temporary)) io.unlinkSync(item.temporary);
      if (!rollbackFailed && io.existsSync(item.backup)) io.unlinkSync(item.backup);
    }
  }
}

if (process.argv[1] && path.basename(process.argv[1]) === "promote_mobility_lkg.mjs") {
  try { main(); } catch (error) { console.error(`[promote-mobility-lkg] ${error.message}`); process.exitCode = 1; }
}
