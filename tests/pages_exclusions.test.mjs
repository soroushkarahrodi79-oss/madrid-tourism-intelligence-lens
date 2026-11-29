import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applyExclusions, findPerRecordNetworkTables, readExclusions } from "../scripts/apply_pages_exclusions.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fixture(files, exclusions) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-excl-"));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "pages_exclusions.json"), JSON.stringify({ exclusions }));
  return dir;
}

test("removes listed files and refuses to deploy another per-record network table", () => {
  const dir = fixture({
    "a/listed.csv": "cod_ndp,network_nearest_m\n1,10\n",
    "b/other.csv": "cod_ndp;network_m\n1;10\n",
    "c/aggregate.csv": "barrio,gap\n113,465\n",
    "data/network/local/x.json": '{"portals":[{"network_m":1}]}',
  }, [{ path: "a/listed.csv", reason: "test" }]);
  const result = applyExclusions(dir);
  assert.deepEqual(result.removed, ["a/listed.csv"]);
  assert.equal(fs.existsSync(path.join(dir, "a/listed.csv")), false);
  assert.deepEqual(result.remaining.sort(), ["b/other.csv", "data/network/local/x.json"]);
});

test("a listed path that does not exist, or escapes the root, is an error (no silent no-op)", () => {
  assert.throws(() => applyExclusions(fixture({}, [{ path: "missing.csv", reason: "t" }])), /not found/);
  assert.throws(() => readExclusions(fixture({}, [{ path: "../x.csv", reason: "t" }])), /invalid exclusion path/);
  assert.throws(() => readExclusions(fixture({}, [{ path: "x.csv" }])), /without a reason/);
});

test("repository: only the #190 per-portal CSV is excluded, it stays in Git, and nothing else like it is served", () => {
  const { removed, remaining } = applyExclusions(ROOT, { dryRun: true });
  assert.deepEqual(removed, ["research/network_accessibility_pilot/results/origin_facility_distances.csv"]);
  assert.deepEqual(remaining, []);
  const tracked = execFileSync("git", ["ls-files", "--", removed[0]], { cwd: ROOT, encoding: "utf8" }).trim();
  assert.equal(tracked, removed[0], "Git history and HEAD keep the file; only the Pages artifact drops it");
  // The Lens app itself never reads it (only the standalone research viewer does).
  for (const file of ["index.html", ...fs.readdirSync(path.join(ROOT, "js")).map((f) => `js/${f}`)]) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), "utf8"), /origin_facility_distances/, file);
  }
  assert.ok(findPerRecordNetworkTables(ROOT).includes(removed[0]), "the scanner recognises the excluded file");
});
