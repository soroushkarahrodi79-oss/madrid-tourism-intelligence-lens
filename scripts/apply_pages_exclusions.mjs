// Pages artifact exclusions (Network Evidence Level 1 closure).
//
// Removes from the GitHub Pages artifact — and ONLY from it, after the build
// identity is recorded — the entries listed in scripts/pages_exclusions.json, then
// scans everything that would be uploaded for per-record tables of
// OpenStreetMap-derived network distances and fails the deploy if one remains.
//
// This is NOT an unpublication: the files stay in Git and the repository is
// public. It stops the Pages site from serving data whose ODbL classification is
// unresolved (docs/NETWORK_EVIDENCE_V1.md §13.5, §14).
//
//   node scripts/apply_pages_exclusions.mjs            # remove + verify (CI deploy step)
//   node scripts/apply_pages_exclusions.mjs --dry-run  # report only
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { URBAN_WHAT_IF_BETA_ENABLED } from "../js/urban-what-if-release.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set([".git", "node_modules", ".github"]);
// Header columns that mark a per-record table of network distances.
const PER_RECORD_CSV_COLUMNS = ["network_nearest_m", "network_m"];

export function readExclusions(root = ROOT) {
  const list = JSON.parse(fs.readFileSync(path.join(root, "scripts", "pages_exclusions.json"), "utf8"));
  for (const entry of list.exclusions) {
    if (typeof entry.path !== "string" || !entry.path || path.isAbsolute(entry.path) || entry.path.split(/[\\/]/).includes("..")) {
      throw new Error(`invalid exclusion path: ${JSON.stringify(entry.path)}`);
    }
    if (!entry.reason) throw new Error(`exclusion without a reason: ${entry.path}`);
    if (entry.kind !== undefined && entry.kind !== "directory") throw new Error(`invalid exclusion kind: ${entry.path}`);
    if (entry.when !== undefined && entry.when !== "urban-what-if-beta-disabled") throw new Error(`invalid exclusion condition: ${entry.path}`);
  }
  return list.exclusions;
}

function* walk(dir, root) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.isDirectory()) {
      if (!SKIP_DIRS.has(item.name)) yield* walk(path.join(dir, item.name), root);
    } else {
      yield path.relative(root, path.join(dir, item.name)).split(path.sep).join("/");
    }
  }
}

// Files that would still be served and look like per-record network-distance tables.
export function findPerRecordNetworkTables(root = ROOT) {
  const hits = [];
  for (const rel of walk(root, root)) {
    const full = path.join(root, rel);
    if (rel.endsWith(".csv")) {
      const head = fs.readFileSync(full, "utf8").split(/\r?\n/, 1)[0].split(/[;,]/).map((c) => c.trim());
      if (PER_RECORD_CSV_COLUMNS.some((c) => head.includes(c))) hits.push(rel);
    } else if (rel.endsWith(".json") && rel.startsWith("data/network/")) {
      const text = fs.readFileSync(full, "utf8");
      if (/"portals"\s*:\s*\[/.test(text) && /"network_m"\s*:/.test(text)) hits.push(rel);
    }
  }
  return hits;
}

export function applyExclusions(root = ROOT, { dryRun = false } = {}) {
  const removed = [];
  for (const entry of readExclusions(root)) {
    if (entry.when === "urban-what-if-beta-disabled" && URBAN_WHAT_IF_BETA_ENABLED) {
      const { hashes, engine_sha256 } = JSON.parse(fs.readFileSync(path.join(root, "urban-what-if/baseline.json"), "utf8"));
      const resources = { ...hashes, "/js/network-reach.js": engine_sha256 };
      for (const [resource, expected] of Object.entries(resources)) {
        const actual = createHash("sha256").update(fs.readFileSync(path.join(root, resource))).digest("hex");
        if (actual !== expected) throw new Error(`Urban What-If beta baseline fingerprint mismatch: ${resource}`);
      }
      continue;
    }
    const full = path.join(root, entry.path);
    // A listed file must exist: a typo would otherwise exclude nothing silently.
    if (!fs.existsSync(full)) throw new Error(`listed exclusion not found: ${entry.path}`);
    const directory = entry.kind === "directory";
    const stat = fs.lstatSync(full);
    if (directory ? !stat.isDirectory() : !stat.isFile()) throw new Error(`unexpected exclusion type: ${entry.path}`);
    if (!dryRun) {
      fs.rmSync(full, { recursive: directory });
      if (fs.existsSync(full)) throw new Error(`could not remove ${entry.path}`);
    }
    removed.push(entry.path);
  }
  const remaining = findPerRecordNetworkTables(root)
    .filter((rel) => !(dryRun && removed.some((entry) => rel === entry || rel.startsWith(`${entry}/`))));
  return { removed, remaining };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dryRun = process.argv.includes("--dry-run");
  const { removed, remaining } = applyExclusions(ROOT, { dryRun });
  console.log(`${dryRun ? "would remove" : "removed"} from the Pages artifact: ${removed.join(", ") || "(none)"}`);
  if (remaining.length) {
    console.error(`per-record network-distance tables would still be served: ${remaining.join(", ")}`);
    process.exit(1);
  }
  console.log("no per-record network-distance table remains in the artifact");
}
