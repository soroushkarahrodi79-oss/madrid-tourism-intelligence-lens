// Contract tests for the scheduled source refresh (T05).
//
// Two things are pinned here, and they are the two that would quietly break a
// monitoring pipeline nobody is watching:
//
//   1. The orchestrator's rules. It may only touch retrieved_at; it must treat
//      a rebuild that differs solely in its retrieval clock as no change; and
//      it must report, never rewrite, a pinned guardrail the new snapshot
//      contradicts.
//   2. The workflow's safety properties. No push to main, no merge, no
//      deployment, a draft pull request, a cron that stays inert until the
//      owner enables it, and a run that goes red when a check failed.
//
// The workflow is read as text on purpose: these are the exact strings whose
// accidental deletion would turn a reviewed refresh into an unreviewed one.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  REFRESHABLE,
  stripClocks,
  stripDerivedArtifactFingerprint,
  observeHotelDemandReferenceDate,
  replaceRetrievedAt,
} from "../scripts/refresh_sources.mjs";

const workflow = fs.readFileSync(new URL("../.github/workflows/refresh-sources.yml", import.meta.url), "utf8");
const orchestrator = fs.readFileSync(new URL("../scripts/refresh_sources.mjs", import.meta.url), "utf8");
const registry = JSON.parse(fs.readFileSync(new URL("../data/source_registry.json", import.meta.url), "utf8"));

test("only the three admitted sources are refreshable, and each is in the registry", () => {
  assert.deepEqual(
    REFRESHABLE.map((entry) => entry.id).sort(),
    ["hotel_demand", "urban_licences", "vut_licences"]
  );
  for (const entry of REFRESHABLE) {
    const source = registry.sources.find((candidate) => candidate.id === entry.id);
    assert.ok(source, `${entry.id} must exist in the registry`);
    // A source rebuilt at deploy time has nothing to refresh on a schedule,
    // and one without a builder cannot be refreshed at all.
    assert.equal(source.rebuilt_at_deploy, false, `${entry.id} must be a committed snapshot`);
    assert.match(source.builder, /^scripts\/build_.*\.py$/);
    assert.ok(source.artifact && source.meta_artifact, `${entry.id} must declare both artifact paths`);
    // Each admitted source states why automating it is safe (no credential, no
    // scraping), which is the T05 admission rule written down.
    assert.ok(entry.why.length > 40, `${entry.id} must document why it is automatable`);
  }
});

test("a rebuild that differs only in its retrieval clock is not a change", () => {
  const before = { contract_version: "1.0.0", generated_at: "2026-10-06T21:18:08Z", counts: { licences: 1025 } };
  const after = { contract_version: "1.0.0", generated_at: "2026-11-25T06:11:02Z", counts: { licences: 1025 } };
  assert.equal(JSON.stringify(stripClocks(before)), JSON.stringify(stripClocks(after)));

  const changed = { contract_version: "1.0.0", generated_at: "2026-11-25T06:11:02Z", counts: { licences: 1031 } };
  assert.notEqual(JSON.stringify(stripClocks(before)), JSON.stringify(stripClocks(changed)));
});

test("clock stripping reaches nested objects and arrays, not just the top level", () => {
  const stripped = stripClocks({
    source: { retrieved_at: "2026-09-30T14:04:49Z", authority: "INE" },
    editions: [{ generated_at: "2026-09-30T14:04:49Z", rows: 12 }],
  });
  assert.deepEqual(stripped, { source: { authority: "INE" }, editions: [{ rows: 12 }] });
});

test("urban licence refresh ignores only its clock-derived sidecar fingerprint", () => {
  const before = {
    fingerprint: { algorithm: "sha256", scope: "canonical JSON of the artifact object", value: "old" },
    coverage: { resolved_rows: 11581 },
  };
  const after = {
    fingerprint: { algorithm: "sha256", scope: "canonical JSON of the artifact object", value: "new" },
    coverage: { resolved_rows: 11581 },
  };
  assert.equal(REFRESHABLE.find((entry) => entry.id === "urban_licences").ignoreDerivedArtifactFingerprint, true);
  assert.deepEqual(stripDerivedArtifactFingerprint(before), stripDerivedArtifactFingerprint(after));
  assert.ok(orchestrator.includes("ignoreDerivedArtifactFingerprint"));
  const changed = { ...after, coverage: { resolved_rows: 11580 } };
  assert.notDeepEqual(stripDerivedArtifactFingerprint(changed), stripDerivedArtifactFingerprint(before));
});

test("the latest hotel-demand month is read from the observations, never inferred", () => {
  const artifact = {
    observations: [{ period: "2026-06" }, { period: "2026-08" }, { period: "2026-07" }],
  };
  assert.equal(observeHotelDemandReferenceDate(artifact), "2026-08");
  assert.equal(observeHotelDemandReferenceDate({}), null);
});

test("the orchestrator writes retrieved_at and nothing else in the registry", () => {
  // The registry is edited as TEXT, never re-serialised: re-serialising would
  // rewrite -3.0 as -3, expand the inline arrays and bury a one-line refresh in
  // a thousand-line diff.
  assert.ok(!orchestrator.includes("JSON.stringify(registry"), "the registry must not be re-serialised");
  const targeted = orchestrator.match(/"retrieved_at": \$\{JSON\.stringify\(value\)\}/g) ?? [];
  assert.equal(targeted.length, 1, "exactly one field is written back");
  // And its value is copied from the artifact's sidecar, not from this clock.
  assert.ok(!/new Date\(\)\.toISOString\(\)/.test(orchestrator));

  const before = fs.readFileSync(new URL("../data/source_registry.json", import.meta.url), "utf8");
  const after = replaceRetrievedAt(before, "hotel_demand", "2026-11-25T06:11:02Z");
  assert.ok(after, "the hotel_demand clock must be locatable");
  const changedLines = after
    .split("\n")
    .map((line, index) => [line, before.split("\n")[index]])
    .filter(([now, then]) => now !== then);
  assert.equal(changedLines.length, 1, "a refresh is a one-line diff per source");
  assert.match(changedLines[0][0], /"retrieved_at": "2026-11-25T06:11:02Z"/);
  // The edit is scoped to that source: the other two clocks are untouched.
  const parsed = JSON.parse(after);
  const clock = (id) => parsed.sources.find((entry) => entry.id === id).retrieved_at;
  assert.equal(clock("hotel_demand"), "2026-11-25T06:11:02Z");
  assert.equal(clock("vut_licences"), JSON.parse(before).sources.find((e) => e.id === "vut_licences").retrieved_at);
  // An id that is not there, or an ambiguous window, returns null rather than
  // guessing which line to rewrite.
  assert.equal(replaceRetrievedAt(before, "no_such_source", "2026-11-25T06:11:02Z"), null);
});

test("the orchestrator never pushes, commits, merges or deploys", () => {
  for (const forbidden of ["git push", "git commit", "git merge", "gh pr merge", "gh api", "spawnSync(\"git\""]) {
    assert.ok(!orchestrator.includes(forbidden), `the orchestrator must not contain "${forbidden}"`);
  }
  // The only two child processes it starts: a registered Python builder and the
  // deployment validator. Anything else would be a second ingestion path.
  const spawned = orchestrator.match(/spawnSync\([^,]+/g) ?? [];
  assert.deepEqual(spawned, ["spawnSync(python", "spawnSync(process.execPath"]);
});

test("the workflow opens a draft pull request against main and never pushes to main", () => {
  assert.match(workflow, /-F draft=true/);
  assert.match(workflow, /-f base=main/);
  assert.match(workflow, /git checkout -b "\$BRANCH"/);
  assert.match(workflow, /git push -u origin "\$BRANCH"/);
  // No merge, no auto-merge, no deployment from this workflow.
  for (const forbidden of ["gh pr merge", "auto_merge", "deploy-pages", "actions/deploy-pages"]) {
    assert.ok(!workflow.includes(forbidden), `the refresh workflow must not contain "${forbidden}"`);
  }
});

test("the schedule stays inert until the owner sets the repository variable", () => {
  assert.match(workflow, /- cron: "10 6 25 \* \*"/);
  assert.match(workflow, /vars\.REFRESH_SOURCES_ENABLED == 'true'/);
  assert.match(workflow, /github\.event_name != 'schedule'/);
  assert.match(workflow, /GITHUB_EVENT_NAME" = "schedule"/);
  assert.match(workflow, /--only hotel_demand,vut_licences/);
  assert.match(workflow, /elif \[ -n "\$\{\{ inputs\.sources \}\}" \]/,
    "manual dispatch keeps the caller-selected source list, including urban_licences");
  // A fork must not act as this repository.
  assert.match(workflow, /github\.repository == 'soroushkarahrodi79-oss\/madrid-tourism-intelligence-lens'/);
});

test("the workflow validates with the deployment gate and goes red when a check failed", () => {
  assert.match(workflow, /refresh_sources\.mjs/);
  assert.ok(/node --test/.test(workflow), "the Node suites must run, since a token-opened PR triggers no workflow");
  assert.ok(/unittest discover/.test(workflow), "the Python suites must run for the same reason");
  // continue-on-error keeps the report and the pull request, so the final step
  // is what makes the run's verdict honest.
  assert.match(workflow, /Fail the run when any check failed/);
  assert.match(workflow, /test "\$\{\{ steps\.refresh\.outcome \}\}" = "success"/);
});

test("the refresh prebuilds exactly what the Pages deploy prebuilds", () => {
  // The deployment gate validates the whole deployment, the deploy-time
  // sources included, so the refresh must stage the same snapshots the deploy
  // does. Pinned against the deploy workflow itself so the two cannot drift.
  const deploy = fs.readFileSync(new URL("../.github/workflows/deploy-pages.yml", import.meta.url), "utf8");
  const commands = (text) =>
    (text.match(/(?:node|python3) scripts\/(?:build_runtime_poi\.mjs|fill_stays_from_official_register\.py|build_pedestrian_activity\.py)/g) ??
      []);
  assert.deepEqual(commands(workflow), commands(deploy));
  assert.equal(commands(workflow).length, 3);
});

test("prebuild-only pedestrian output is restored before committed-artifact tests", () => {
  const restore = workflow.indexOf("name: Restore prebuild-only pedestrian snapshot before tests");
  const suites = workflow.indexOf("name: Node data and deployment suites");
  assert.ok(restore >= 0 && restore < suites);
  assert.match(workflow.slice(restore, suites), /git restore -- data\/pedestrian_activity\.json/);
});

test("only the paths the orchestrator listed are committed", () => {
  // A blanket `git add -- data` would commit the deploy-time snapshots the
  // prebuild above overwrites, including the committed no-evidence stub.
  assert.ok(!workflow.includes("git add -- data"), "the refresh must not add all of data/");
  assert.match(workflow, /--changed-paths-out refresh-paths\.txt/);
  assert.match(workflow, /xargs -a refresh-paths\.txt git add --/);
  assert.ok(
    orchestrator.includes("pedestrian_activity.json"),
    "the orchestrator must document why the path list exists"
  );
});

test("the refresh runs at most once at a time and is never cancelled mid-build", () => {
  assert.match(workflow, /group: refresh-sources/);
  assert.match(workflow, /cancel-in-progress: false/);
});

test("the pull-request body carries the project's attribution line and the publication warning", () => {
  assert.match(workflow, /claude-projects-attribution/);
  assert.ok(workflow.includes("despliega a GitHub Pages"), "the body must say that merging publishes");
});

test("a failing run prints the report to the log, not only to a file", () => {
  // Regression from the first real run (2026-11-30): the workflow passed
  // --report, the report went to the run summary alone, and the run log said
  // only "builder exited 1". The reason a source failed must be readable from
  // the log of the run that failed.
  assert.match(orchestrator, /if \(failed\) console\.error\(`\\n\$\{report\}`\);/);
});
