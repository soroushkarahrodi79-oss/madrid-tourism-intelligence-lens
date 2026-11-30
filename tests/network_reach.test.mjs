// Level 2B engine: synthetic graphs with known answers, the projection against
// pyproj, and (only where the local build exists) the full-population comparison
// with the offline Network Evidence distances.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";

import {
  buildReachDossier, computeReach, covers, FACILITY_CLASS, fromUtm30, prepareFacilities,
  prepareGraph, reachFrom, snap, STATUS, toUtm30, verifyReachDossier,
} from "../js/network-reach.js";

const X0 = 440000;
const Y0 = 4470000;
// An L-shaped street plus an island:  (0,0)-(100,0)-(100,100)  and  (300,0)-(340,0)
const graphJson = {
  schema: "network-reach-graph/1", crs: "EPSG:25830", unit: "cm", area_id: "BARRIO:T", origin_m: [X0, Y0],
  nodes: [0, 0, 10000, 0, 10000, 10000, 30000, 0, 34000, 0],
  edges: [0, 1, 1, 2, 3, 4],
  osm: { state_date: "2026-01-01T00:00:00Z" }, attribution: "synthetic",
};
const facilityJson = {
  schema: "network-reach-facilities/1", area_id: "BARRIO:T",
  facilities: [
    { id: "near", title: "Near", x: X0 + 60, y: Y0 + 5 },
    { id: "corner", title: "Behind the corner", x: X0 + 90, y: Y0 + 90 },
    { id: "off", title: "Off network", x: X0 + 20, y: Y0 + 60 },
  ],
};
const graph = prepareGraph(graphJson);
const facilities = prepareFacilities(graph, facilityJson);

test("projection matches pyproj (EPSG:25830) to the millimetre and round-trips", () => {
  // Values from pyproj 3.7.2, EPSG:4326 -> EPSG:25830.
  for (const [lon, lat, x, y] of [
    [-3.7038, 40.4168, 440290.458, 4474257.382],
    [-3.7364, 40.39195, 437501.709, 4471521.583],
    [-3.0, 40.0, 500000.0, 4427757.219],
    [-3.752, 40.3815, 436167.859, 4470372.785],
  ]) {
    const [px, py] = toUtm30(lon, lat);
    assert.ok(Math.hypot(px - x, py - y) < 0.002, `${lon},${lat}: ${px},${py}`);
    const [lon2, lat2] = fromUtm30(px, py);
    assert.ok(Math.abs(lon2 - lon) < 1e-8 && Math.abs(lat2 - lat) < 1e-8);
  }
});

test("known distances: partial segments are cut where the distance ends", () => {
  const result = computeReach(graph, facilities, X0, Y0 + 10, 150); // 10 m connector
  assert.equal(result.status, STATUS.OK);
  assert.equal(result.summary.snap_offset_m, 10);
  // 140 m of budget: the whole 100 m street and 40 m up the second one.
  assert.equal(result.summary.reached_length_m, 140);
  assert.deepEqual(result.pieces.map((p) => p.map((v, i) => Math.round(v - (i % 2 ? Y0 : X0)))), [[0, 0, 100, 0], [100, 0, 100, 40]]);
  const near = result.facilities.find((f) => f.id === "near");
  assert.equal(near.network_m, 75); // 10 + 60 + 5
  assert.equal(near.class, FACILITY_CLASS.IN_BOTH);
  const corner = result.facilities.find((f) => f.id === "corner");
  assert.equal(corner.network_m, 210); // 10 + 100 + 90 + 10
  assert.equal(corner.class, FACILITY_CLASS.GAP, "within 150 m in a straight line, not by network");
  const off = result.facilities.find((f) => f.id === "off");
  assert.equal(off.evaluable, false);
  assert.equal(off.class, FACILITY_CLASS.NOT_EVALUABLE, "no segment within 30 m is not 'no access'");
});

test("the origin segment is reached from the point itself, both ways", () => {
  const result = computeReach(graph, facilities, X0 + 50, Y0, 100);
  // The whole first street (50 m each way) and 50 m up the second.
  assert.equal(result.summary.reached_length_m, 150);
});

test("abstains: no segment within 30 m, and a disconnected component", () => {
  assert.equal(computeReach(graph, facilities, X0 + 200, Y0 + 200, 500).status, STATUS.NOT_SNAPPED);
  assert.equal(computeReach(graph, facilities, X0 + 320, Y0, 500).status, STATUS.DISCONNECTED);
  assert.equal(snap(graph, X0 + 50, Y0 + 30).edge, 0, "30 m is inclusive");
  assert.equal(snap(graph, X0 + 50, Y0 + 30.01), null);
});

const square = (() => {
  const [w, s] = fromUtm30(X0 - 50, Y0 - 50);
  const [e, n] = fromUtm30(X0 + 400, Y0 + 150);
  return { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
})();
const context = { graph, facilities, area: { geometry: square }, fingerprints: { graph: "g", facilities: "f" }, sources: { dataset: "synthetic" } };

test("coverage: outside the area or the range there is no figure", () => {
  const [lon, lat] = fromUtm30(X0 + 50, Y0);
  assert.equal(covers(square, lon, lat), true);
  assert.equal(reachFrom(context, lon, lat, 500).status, STATUS.OK);
  assert.equal(reachFrom(context, lon + 0.1, lat, 500).status, STATUS.OUTSIDE_AREA);
  for (const bad of [50, 1050, 525, 500.5, "500"]) assert.equal(reachFrom(context, lon, lat, bad).status, STATUS.OUT_OF_RANGE, String(bad));
});

test("the dossier re-derives to the same figures and rejects a changed one", () => {
  const [lon, lat] = fromUtm30(X0 + 5, Y0 + 8);
  const result = reachFrom(context, lon, lat, 200);
  const dossier = buildReachDossier({ result, graph, fingerprints: context.fingerprints, sources: context.sources, exportedAt: "2026-11-30T00:00:00Z" });
  assert.equal(dossier.publication_status, "LOCAL_ONLY");
  assert.equal(dossier.pieces, undefined, "no network geometry leaves in the dossier");
  assert.deepEqual(verifyReachDossier(dossier, context), { ok: true, problems: [] });
  const changed = JSON.parse(JSON.stringify(dossier));
  changed.summary.reached_length_m += 1;
  assert.equal(verifyReachDossier(changed, context).ok, false);
  assert.equal(verifyReachDossier(dossier, { ...context, fingerprints: { graph: "x", facilities: "f" } }).ok, false);
});

// ---------------------------------------------------------------- publication guard
// Pages deploys the checkout: nothing derived from the walking graph may be tracked.
test("no reach graph, package or local network file is tracked by Git (and so none can be deployed)", () => {
  const git = (...args) => execFileSync("git", args, { cwd: new URL("..", import.meta.url), encoding: "utf8", maxBuffer: 1 << 28 });
  const tracked = git("ls-files", "-z").split("\0").filter(Boolean);
  assert.deepEqual(tracked.filter((name) => name.startsWith("data/network/local/") || /(^|\/)barrio-\d+-(graph|facilities)\.json(\.gz)?$/.test(name)), []);
  // By content too, wherever it might be copied: a graph file declares its schema.
  const candidates = git("grep", "-l", "-z", '"schema":"network-reach-graph/1"').split("\0").filter(Boolean);
  assert.deepEqual(candidates.filter((name) => /\.json$/.test(name)), []);
});

// ---------------------------------------------------------------- real data (local only)
const bytes = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url));
const built = fs.existsSync(new URL("../data/network/local/reach/manifest.json", import.meta.url));

test("every portal of San Isidro: state and nearest-facility distance equal the offline measure", { skip: built ? false : "local reach build not present" }, (t) => {
  const entry = JSON.parse(bytes("data/network/local/reach/manifest.json")).areas[0];
  assert.equal(createHash("sha256").update(bytes(entry.graph.path)).digest("hex"), entry.graph.sha256);
  const real = prepareGraph(JSON.parse(bytes(entry.graph.path)));
  const points = prepareFacilities(real, JSON.parse(bytes(entry.facilities.path)));
  // The pilot's committed per-portal table: exact EPSG:25830 coordinates (cm).
  // Rounded lon/lat would be wrong here: 10 cm can change the segment snapped to.
  const [head, ...rows] = bytes("research/network_accessibility_pilot/results/origin_facility_distances.csv").toString("utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  let compared = 0;
  let worst = 0;
  const mismatches = [];
  for (const row of rows) {
    const cells = row.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((cell) => cell.replace(/,$/, ""));
    const portal = Object.fromEntries(cols.map((name, i) => [name, cells[i]]));
    const result = computeReach(real, points, Number(portal.x_25830), Number(portal.y_25830), 1000);
    const distances = result.status === STATUS.OK ? result.facilities.filter((f) => f.network_m !== null).map((f) => f.network_m) : [];
    const mine = result.status === STATUS.NOT_SNAPPED ? "NOT_SNAPPED" : distances.length ? "MEASURED" : "UNREACHABLE";
    if (mine !== portal.state) { mismatches.push(portal.cod_ndp); continue; }
    if (mine === "MEASURED") { compared += 1; worst = Math.max(worst, Math.abs(Math.min(...distances) - Number(portal.network_nearest_m))); }
  }
  t.diagnostic(`portals ${rows.length} · distances compared ${compared} · state mismatches ${mismatches.length} · worst difference ${worst.toFixed(3)} m`);
  assert.equal(rows.length, 2651);
  assert.deepEqual(mismatches, []);
  assert.ok(worst <= 0.05, `worst difference ${worst}`);
});
