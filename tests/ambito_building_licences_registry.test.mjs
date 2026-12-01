// AMBITO_BUILDING_LICENCES: the Evidence Registry shape over the committed Gate A1
// co-location artifact (#184). Design: SK Lab #27 (P2.0) and Lens #267.
//
// Defends: parity with the artifact for every entry; a zero only for a PUBLISHED
// ámbito of the artifact's own edition with a complete artifact; never a zero for
// an unknown or unpublished code or an incompatible edition; the 10 m figure stays
// a proximity flag; no individual licence record, rate, rank or total is returned;
// the artifact and its builder are untouched. Runs against the committed artifacts,
// no network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import { createRequire } from "node:module";
import { createPlanningIndex, AMBITO_STATE, AVAILABILITY } from "../js/planning-ambito.js";

const require = createRequire(import.meta.url);
const R = require("../js/evidence-registry.js");

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const REGISTRY = read("data/source_registry.json");
const GEOMETRY = read("data/planning/madrid_ambitos.geojson");
const STATE = read("data/planning/madrid_ambito_state.json");
const ARTIFACT = read("data/planning/madrid_ambito_building_licences.json");
const planningIndex = createPlanningIndex({ geometry: GEOMETRY, state: STATE });
const DEPS = { registry: REGISTRY, planningIndex, planningModule: { AMBITO_STATE, AVAILABILITY }, ambitoBuildingLicences: ARTIFACT };
const reg = R.createEvidenceRegistry(DEPS);
const SHAPE = "AMBITO_BUILDING_LICENCES";
const q = (params, r = reg) => r.query(SHAPE, params);

const EDITION = ARTIFACT.edition_identity;
const codes = GEOMETRY.features.map((f) => f.properties.ambito_code);
const isPublished = (code) => STATE.ambitos[code]?.development_state?.availability === AVAILABILITY.PUBLISHED;
const withEntry = new Set(Object.keys(ARTIFACT.ambitos).map((k) => k.slice(EDITION.length + 1)));
const PUBLISHED = codes.filter(isPublished);
const PUBLISHED_ZERO = PUBLISHED.filter((c) => !withEntry.has(c));
const NOT_PUBLISHED = codes.filter((c) => !isPublished(c));
const NEAR = [...withEntry].find((c) => ARTIFACT.ambitos[`${EDITION}:${c}`].within_10m_of_boundary > 0);

test("the shape is registered and the vocabularies are unchanged", () => {
  assert.ok(R.REGISTERED_SHAPES.includes(SHAPE));
  assert.ok(R.DERIVATIONS.includes("IN_AMBITO_COUNT"));
  assert.equal(R.ABSTENTION_REASONS.length, 8);
  assert.equal(R.PROHIBITIONS.length, 8);
});

test("parity: every artifact entry is returned exactly, as COUNTED evidence", () => {
  assert.ok(withEntry.size > 0);
  let sum = 0;
  let near = 0;
  for (const code of withEntry) {
    const out = q({ code });
    assert.ok(R.isEvidence(out), code);
    const entry = ARTIFACT.ambitos[`${EDITION}:${code}`];
    assert.equal(out.value.outcome, "COUNTED");
    assert.equal(out.value.building_licences, entry.building_licences);
    assert.equal(out.value.within_10m_of_boundary, entry.within_10m_of_boundary);
    assert.ok(out.value.within_10m_of_boundary <= out.value.building_licences);
    sum += out.value.building_licences;
    near += out.value.within_10m_of_boundary;
  }
  assert.equal(sum, ARTIFACT.groups.inside_published_ambito);
  assert.equal(near, ARTIFACT.groups.inside_published_ambito_within_10m_of_boundary);
});

test("zero: a PUBLISHED ámbito with no entry is a real zero, with its caveats attached", () => {
  assert.ok(PUBLISHED_ZERO.length > 0);
  for (const code of PUBLISHED_ZERO) {
    const out = q({ code });
    assert.ok(R.isEvidence(out), code);
    assert.equal(out.value.outcome, "ZERO_MATCHES");
    assert.equal(out.value.building_licences, 0);
    assert.equal(out.value.within_10m_of_boundary, 0);
    assert.equal(out.value.unresolved_geolocation_municipal, ARTIFACT.groups.unresolved_geolocation);
  }
});

test("a known ámbito without a PUBLISHED state abstains, never zero", () => {
  assert.ok(NOT_PUBLISHED.length > 0);
  for (const code of NOT_PUBLISHED) {
    const out = q({ code });
    assert.ok(R.isAbstention(out), code);
    assert.equal(out.reason, "NO_EVIDENCE_FOR_SCOPE");
  }
});

test("unknown, missing and malformed codes are refused, never zero", () => {
  assert.equal(q({ code: "XXX.99.99" }).reason, "OUTSIDE_SOURCE_UNIVERSE");
  assert.equal(q({ code: PUBLISHED[0].toLowerCase() }).reason, "OUTSIDE_SOURCE_UNIVERSE", "codes are exact, never normalised");
  assert.equal(q({}).reason, "AMBIGUOUS_SCOPE");
  assert.equal(q({ code: "  " }).reason, "AMBIGUOUS_SCOPE");
  assert.equal(q({ code: 42 }).reason, "AMBIGUOUS_SCOPE");
});

test("edition: another requested edition, or an artifact for another edition, abstains OUTSIDE_TEMPORAL_COVERAGE", () => {
  const code = PUBLISHED_ZERO[0];
  assert.ok(R.isEvidence(q({ code, edition: EDITION })));
  assert.equal(q({ code, edition: "S1:2025-07:000000000000" }).reason, "OUTSIDE_TEMPORAL_COVERAGE");
  const stale = R.createEvidenceRegistry({ ...DEPS, ambitoBuildingLicences: { ...ARTIFACT, edition_identity: "S1:2025-07:000000000000" } });
  const out = q({ code }, stale);
  assert.equal(out.reason, "OUTSIDE_TEMPORAL_COVERAGE", "a zero is never inferred from another edition");
});

test("integrity: an incomplete or foreign artifact abstains instead of producing zeros", () => {
  const code = PUBLISHED_ZERO[0];
  const firstKey = Object.keys(ARTIFACT.ambitos)[0];
  const { [firstKey]: _dropped, ...rest } = ARTIFACT.ambitos;
  const incomplete = R.createEvidenceRegistry({ ...DEPS, ambitoBuildingLicences: { ...ARTIFACT, ambitos: rest } });
  assert.equal(q({ code }, incomplete).reason, "NO_EVIDENCE_FOR_SCOPE");
  const otherFamily = R.createEvidenceRegistry({ ...DEPS, ambitoBuildingLicences: { ...ARTIFACT, family: "ACTIVITY_LICENCE_FAMILY" } });
  assert.equal(q({ code }, otherFamily).reason, "NO_EVIDENCE_FOR_SCOPE");
  const absent = R.createEvidenceRegistry({ ...DEPS, ambitoBuildingLicences: undefined });
  assert.equal(q({ code }, absent).reason, "NO_EVIDENCE_FOR_SCOPE");
});

test("boundary: the 10 m figure is carried as a proximity flag, never as an error bound", () => {
  assert.ok(NEAR, "at least one ámbito has a licence within 10 m of its boundary");
  const out = q({ code: NEAR });
  assert.ok(out.value.within_10m_of_boundary > 0);
  assert.equal(out.value.proximity_flag.metres, 10);
  assert.match(out.value.proximity_flag.semantics, /NOT a positional error bound/);
});

test("provenance: named derivation, registered sources, re-derivable inputs, verbatim ceilings", () => {
  const out = q({ code: NEAR });
  assert.equal(out.derivation, "IN_AMBITO_COUNT");
  assert.equal(out.scope, "PLANNING_AMBITO");
  assert.equal(out.sourceId, "urban_licences");
  assert.equal(out.value.interpretation_ceiling, ARTIFACT.interpretation_ceiling);
  assert.equal(out.value.edition_identity, EDITION);
  assert.deepEqual(out.applied.artifacts.map((a) => a.sourceId), ["urban_licences", "planning_ambito_geometry", "planning_ambito_state"]);
  assert.equal(out.applied.derivedArtifact, "planning/madrid_ambito_building_licences.json");
  assert.equal(out.applied.key, `${EDITION}:${NEAR}`);
  assert.equal(out.applied.derivation, out.derivation);
});

test("no individual record, rate, rank or total leaves the shape", () => {
  const allowed = [
    "ambito_code", "outcome", "building_licences", "within_10m_of_boundary", "family", "edition_identity",
    "edition_reference_date", "licence_period", "proximity_flag", "unresolved_geolocation_municipal", "interpretation_ceiling",
  ];
  for (const code of [NEAR, PUBLISHED_ZERO[0]]) {
    const out = q({ code });
    assert.deepEqual(Object.keys(out.value).sort(), [...allowed].sort());
  }
  assert.equal(q({ code: NEAR, wantsRanking: true }).prohibition, "RANKING_OR_RECOMMENDATION");
  assert.equal(q({ code: NEAR, wantsDwellingCount: true }).prohibition, "DWELLING_COUNT");
});

test("the artifact is still a deterministic rebuild of its committed inputs", () => {
  const result = spawnSync(process.execPath, ["scripts/build_ambito_building_licences.mjs", "--check"], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
});
