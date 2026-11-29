import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import {
  buildNetworkDossier, compareAreas, describePortal, portalsInClass, summarize, validateArtifact, verifyNetworkDossier,
} from "../js/network-evidence.js";
import { canonicalBytes, makeSyntheticArtifact, syntheticManifest } from "./fixtures/network-evidence-fixture.mjs";

const clone = (value) => JSON.parse(JSON.stringify(value));

test("synthetic: counts partition the origins and keep not-evaluable apart", () => {
  const artifact = validateArtifact(makeSyntheticArtifact());
  const s = summarize(artifact, 500);
  assert.equal(s.origins_total, 7);
  assert.equal(s.origins_evaluable, 5);
  assert.equal(s.origins_not_evaluable, 2);
  assert.deepEqual([s.in_both, s.gap, s.outside], [2, 2, 1]);
  assert.equal(s.within_by_straight_line, 4);
  assert.equal(s.gap_share_of_straight_line_inside_pct, 50);
  assert.equal(s.gap_share_of_evaluable_pct, 40);
  assert.deepEqual([s.robust.GAP, s.sensitive.GAP], [1, 1]);
  // A not-evaluable origin with a short straight line is NOT counted as inside or outside.
  assert.equal(s.in_both + s.gap + s.outside + s.origins_not_evaluable, s.origins_total);
});

test("synthetic: a straight-line-inside origin with no network distance never becomes a gap", () => {
  const artifact = makeSyntheticArtifact();
  const s6 = describePortal(artifact, "S6", 500);
  assert.equal(s6.class, "NOT_EVALUABLE");
  assert.equal(s6.network, null);
  assert.equal(s6.straight_line.distance_m, 120);
  assert.ok(!portalsInClass(artifact, 500, "GAP").some((p) => p.id === "S6"));
});

test("sensitivity is explained by the modelling decision that flips it", () => {
  const s4 = describePortal(makeSyntheticArtifact(), "S4", 500);
  assert.equal(s4.robustness, "SENSITIVE");
  assert.deepEqual(s4.sensitivity, [{ variant: "permissive_access", decision: "ACCESS_RESTRICTIONS", class: "IN_BOTH" }]);
});

test("validation fails closed on inconsistent artifacts", () => {
  const cases = {
    "unmeasured origin with a class": (a) => { a.portals[5].classes["500"] = "GAP"; },
    "stored summary differs": (a) => { a.summary_by_threshold["500"].gap = 3; },
    "ledger does not add up": (a) => { a.ledger.origins_measured = 6; },
    "network shorter than straight line": (a) => { a.portals[0].network_m = 50; },
    "duplicate portal": (a) => { a.portals[1].id = "S1"; },
    "unknown facility": (a) => { a.portals[0].euclid_facility = "F9"; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const artifact = clone(makeSyntheticArtifact());
    mutate(artifact);
    assert.throws(() => validateArtifact(artifact), TypeError, name);
  }
});

test("dossier repeats the interface's numbers and verifies against the artifact", () => {
  const artifact = makeSyntheticArtifact();
  const bytes = canonicalBytes(artifact);
  const manifest = syntheticManifest(bytes);
  const sha = manifest.areas[0].artifact_sha256;
  const dossier = buildNetworkDossier({ artifact, manifestEntry: manifest.areas[0], artifactSha256: sha, thresholdM: 500,
    selectedPortalId: "S3", exportedAt: "2026-11-29T00:00:00Z" });
  assert.equal(dossier.result.gap, summarize(artifact, 500).gap);
  assert.equal(dossier.selected_portal.class, "GAP");
  assert.equal(dossier.verification.commit, null);
  assert.ok(Object.isFrozen(dossier.result));
  assert.ok(dossier.municipal_indicator_note.what_does_not);
  assert.deepEqual(verifyNetworkDossier(dossier, artifact, sha), { ok: true, problems: [] });

  const tampered = clone(dossier);
  tampered.result.gap = 99;
  assert.equal(verifyNetworkDossier(tampered, artifact, sha).ok, false);
  assert.equal(verifyNetworkDossier(dossier, artifact, "0".repeat(64)).ok, false);
  assert.throws(() => buildNetworkDossier({ artifact, manifestEntry: manifest.areas[0], artifactSha256: "f".repeat(64), thresholdM: 500, exportedAt: "x" }));

  const at300 = buildNetworkDossier({ artifact, manifestEntry: manifest.areas[0], artifactSha256: sha, thresholdM: 300, exportedAt: "x" });
  assert.match(at300.municipal_indicator_note.note, /not a municipal standard/);
});

test("committed manifest is identities only and points at a git-ignored path", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../data/network/manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.schema, "network-evidence-manifest/1");
  for (const area of manifest.areas) {
    assert.equal(area.publication_status, "LOCAL_ONLY");
    assert.match(area.artifact_path, /^data\/network\/local\//);
  }
  assert.doesNotMatch(JSON.stringify(manifest), /"portals"|network_m|euclid_m/);
});

test("staging gate is fail-closed: public-host predicate AND explicit flag; module loads only inside it", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  // The predicate is proven false for public hosts (incl. *.github.io) in tests/ac_p0_12_runner.test.mjs.
  assert.match(app, /const NETWORK_EVIDENCE_ENABLED = isLoopbackOrPrivateLanHost\(window\.location\.hostname\) && new URLSearchParams\(window\.location\.search\)\.get\("networkEvidence"\) === "1";/);
  const imports = [...app.matchAll(/network-evidence-view\.js/g)];
  assert.equal(imports.length, 1, "one dynamic import of the view");
  assert.match(app, /if \(NETWORK_EVIDENCE_ENABLED\) \{\s*import\(moduleUrl\("network-evidence-view\.js"/);
  assert.match(app, /function networkEvidenceKeepFlag\(url\) \{\s*if \(!NETWORK_EVIDENCE_ENABLED\) return url;/);
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /network-evidence/, "nothing in the static page");
});

// Real data: runs only where the local, unpublished artifact has been built.
const realPath = new URL("../data/network/local/barrio-113-idb.json", import.meta.url);
test("real San Isidro artifact reproduces the published pilot and its fingerprint", { skip: !fs.existsSync(realPath) && "local artifact not built here" }, () => {
  const bytes = fs.readFileSync(realPath);
  const manifest = JSON.parse(fs.readFileSync(new URL("../data/network/manifest.json", import.meta.url), "utf8"));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), manifest.areas[0].artifact_sha256);
  const artifact = validateArtifact(JSON.parse(bytes.toString("utf8")));
  assert.equal(artifact.kind, "REAL_DATA_LOCAL_ONLY");
  const expected = { 300: [1737, 1123, 614], 500: [2374, 1909, 465], 800: [2636, 2510, 126] };
  for (const [t, [inside, both, gap]] of Object.entries(expected)) {
    const s = summarize(artifact, Number(t));
    assert.deepEqual([s.within_by_straight_line, s.in_both, s.gap, s.origins_evaluable, s.origins_total], [inside, both, gap, 2636, 2651]);
  }
  assert.deepEqual(artifact.ledger, { origins_measured: 2636, origins_not_snapped: 9, origins_snapped: 2642, origins_total: 2651, origins_unreachable: 6 });
  assert.equal(artifact.fitness.strict_pedestrian.measured_pct_of_total, 23.84);
  assert.equal(artifact.fitness.strict_pedestrian.ledger.origins_snapped, 897);
});

test("territorial comparison abstains for a different OSM state or an unfit network, never ranks", () => {
  const base = makeSyntheticArtifact();
  const other = clone(makeSyntheticArtifact());
  other.area = { ...other.area, id: "BARRIO:174", code: "174", name: "Otro (fixture)" };
  const later = clone(makeSyntheticArtifact());
  later.area = { ...later.area, id: "BARRIO:052", code: "052" };
  later.network.osm_state_date = "2026-11-29T00:00:00Z";
  later.network.timestamp_osm_base = "2026-11-29T00:00:00Z";
  const unfit = clone(makeSyntheticArtifact());
  unfit.area = { ...unfit.area, id: "BARRIO:115", code: "115" };
  unfit.fitness.verdict = "NOT_FIT";
  const rows = compareAreas([base, other, later, unfit], 500);
  assert.deepEqual(rows.map((r) => r.comparable), [true, true, false, false]);
  assert.deepEqual(rows[2].reasons, ["OSM_STATE_DIFFERS"]);
  assert.deepEqual(rows[3].reasons, ["NETWORK_NOT_FIT"]);
  const s = summarize(base, 500);
  assert.equal(rows[0].gap, s.gap);
  assert.equal(rows[0].sensitive_share_of_gap_pct, 50);
  assert.equal(rows[0].not_evaluable_pct, Math.round((10000 * s.origins_not_evaluable) / s.origins_total) / 100);
  assert.ok(!("rank" in rows[0]));
});

const localManifestPath = new URL("../data/network/manifest.json", import.meta.url);
test("every locally built area validates and matches its manifest fingerprint", { skip: !fs.existsSync(new URL("../data/network/local/barrio-174-idb.json", import.meta.url)) && "Fase 1B artifacts not built here" }, () => {
  const manifest = JSON.parse(fs.readFileSync(localManifestPath, "utf8"));
  assert.deepEqual(manifest.areas.map((a) => a.id), ["BARRIO:113", "BARRIO:174", "BARRIO:052", "BARRIO:115", "BARRIO:045"]);
  const artifacts = manifest.areas.map((area) => {
    const bytes = fs.readFileSync(new URL(`../${area.artifact_path}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), area.artifact_sha256, area.id);
    return validateArtifact(JSON.parse(bytes.toString("utf8")));
  });
  const rows = compareAreas(artifacts, 500);
  for (const row of rows) assert.equal(row.origins_total, row.origins_evaluable + row.origins_not_evaluable, row.area.id);
});
