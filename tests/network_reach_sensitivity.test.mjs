// Snap sensitivity (T04, docs/NETWORK_REACH_V1.md §5): the same reach recomputed as
// if the origin were attached to each candidate segment within the snap radius, so a
// result can be reported as a band instead of a single number. The engine itself is
// not touched: the first candidate IS snap()'s choice, so the band always contains
// the published figure. Synthetic graphs with hand-checked answers, plus a
// deterministic sample of the pilot's real portals where the files are present.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  computeReach, prepareFacilities, prepareGraph, reachBand, snap, snapCandidates, snapSensitivity,
  SENSITIVITY_REPORT_THRESHOLD_M, SENSITIVITY_TOLERANCE_M, SNAP_RADIUS_M, STATUS,
} from "../js/network-reach.js";

const bytes = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url));

const X0 = 440000;
const Y0 = 4470000;

// Two parallel streets 20 m apart, joined only at their far end:
//   A: (0,0)-(100,0)   B: (0,20)-(100,20)   link: (100,0)-(100,20)
// A point at (0,10) is 10 m from both streets, so the choice of street is a tie,
// but the walking distance from one to the other is 220 m.
const parallel = (far = 100) => prepareGraph({
  schema: "network-reach-graph/1", crs: "EPSG:25830", unit: "cm", area_id: "BARRIO:T", origin_m: [X0, Y0],
  nodes: [0, 0, far * 100, 0, 0, 2000, far * 100, 2000],
  edges: [0, 1, 2, 3, 1, 3],
  osm: { state_date: "2026-01-01T00:00:00Z" }, attribution: "synthetic",
});

const facilitiesFor = (graph) => prepareFacilities(graph, {
  schema: "network-reach-facilities/1", area_id: "BARRIO:T",
  facilities: [
    { id: "onA", title: "On street A", x: X0, y: Y0 },
    { id: "far", title: "Off network", x: X0 + 50, y: Y0 + 200 },
  ],
});

test("candidates: the first one is exactly the engine's snap, ties by segment index", () => {
  const graph = parallel();
  const all = snapCandidates(graph, X0, Y0 + 10);
  assert.equal(all.length, 2, "both streets are within 30 m");
  assert.deepEqual(all.map((c) => c.edge), [0, 1]);
  assert.deepEqual(all[0], snap(graph, X0, Y0 + 10));
  assert.deepEqual(all.map((c) => Math.round(c.offset)), [10, 10]);
  // Outside the radius nothing is a candidate, exactly as snap() decides.
  assert.deepEqual(snapCandidates(graph, X0 + 50, Y0 - 30).map((c) => c.edge), [0], "30 m is inclusive");
  assert.deepEqual(snapCandidates(graph, X0 + 50, Y0 - 30.01).map((c) => c.edge), []);
});

test("the band contains the published figure and measures the cost of the other attachment", () => {
  const graph = parallel();
  const facilities = facilitiesFor(graph);
  const band = snapSensitivity(graph, facilities, X0, Y0 + 10, 500);
  assert.equal(band.status, STATUS.OK);
  assert.equal(band.candidates, 2);
  assert.deepEqual(band.offset_m, { engine: 10, max: 10 });
  // Street A: 10 m connector + 0 m. Street B: 10 + 100 + 20 + 100 = 230 m.
  assert.deepEqual(band.nearest_facility, { value_m: 10, min_m: 10, max_m: 230, band_m: 220 });
  // The engine's own result is the first candidate, never something new.
  const engine = computeReach(graph, facilities, X0, Y0 + 10, 500);
  const reachable = engine.facilities.filter((f) => f.network_m !== null).map((f) => f.network_m);
  assert.equal(band.nearest_facility.value_m, Math.min(...reachable));
  assert.equal(band.facilities_by_network.value, reachable.filter((d) => d <= 500).length);
  // A facility with no segment within 30 m stays unmeasured in every candidate.
  assert.deepEqual(band.facilities.find((f) => f.id === "far"), { id: "far", value_m: null, min_m: null, max_m: null });
});

test("a tolerance keeps only the attachments that are nearly as close as the engine's", () => {
  const graph = parallel();
  const facilities = facilitiesFor(graph);
  // 9 m from street A, 11 m from street B.
  const wide = snapSensitivity(graph, facilities, X0, Y0 + 9, 500);
  assert.equal(wide.candidates, 2);
  assert.equal(wide.nearest_facility.band_m, 222, "9 m by street A, 11 + 220 m by street B");
  const tight = snapSensitivity(graph, facilities, X0, Y0 + 9, 500, { toleranceM: 1 });
  assert.equal(tight.candidates, 1, "street B is 2 m further away than street A");
  assert.deepEqual(tight.nearest_facility, { value_m: 9, min_m: 9, max_m: 9, band_m: 0 });
  assert.equal(snapSensitivity(graph, facilities, X0, Y0 + 9, 500, { toleranceM: 5 }).candidates, 2);
  // A narrower radius is the same question asked of a stricter engine.
  assert.equal(snapSensitivity(graph, facilities, X0, Y0 + 9, 500, { radius: 10 }).candidates, 1);
  assert.equal(SNAP_RADIUS_M, 30);
});

test("the count of facilities within the distance can itself move", () => {
  const graph = parallel();
  const facilities = facilitiesFor(graph);
  // 100 m: reachable from street A (10 m), not from street B (230 m).
  const band = snapSensitivity(graph, facilities, X0, Y0 + 10, 100);
  assert.deepEqual(band.facilities_by_network, { value: 1, min: 0, max: 1 });
  assert.equal(band.nearest_facility.max_m, 230, "beyond the distance, still a measured value");
});

test("unknown beyond the search limit: a band with no upper end, never a made-up number", () => {
  const graph = parallel(900); // the detour becomes 900 + 20 + 900 = 1820 m > 1500 m
  const facilities = facilitiesFor(graph);
  const band = snapSensitivity(graph, facilities, X0, Y0 + 10, 500);
  assert.equal(band.candidates, 2);
  assert.deepEqual(band.nearest_facility, { value_m: 10, min_m: 10, max_m: null, band_m: null });
});

test("abstains exactly where the engine abstains", () => {
  const graph = prepareGraph({
    schema: "network-reach-graph/1", crs: "EPSG:25830", unit: "cm", area_id: "BARRIO:T", origin_m: [X0, Y0],
    nodes: [0, 0, 10000, 0, 10000, 10000, 30000, 0, 34000, 0],
    edges: [0, 1, 1, 2, 3, 4],
    osm: { state_date: "2026-01-01T00:00:00Z" }, attribution: "synthetic",
  });
  const facilities = facilitiesFor(graph);
  for (const [dx, dy] of [[200, 200], [320, 0], [50, 0]]) {
    assert.equal(
      snapSensitivity(graph, facilities, X0 + dx, Y0 + dy, 500).status,
      computeReach(graph, facilities, X0 + dx, Y0 + dy, 500).status,
      `${dx},${dy}`,
    );
  }
  assert.equal(snapSensitivity(graph, facilities, X0 + 200, Y0 + 200, 500).status, STATUS.NOT_SNAPPED);
  assert.equal(snapSensitivity(graph, facilities, X0 + 320, Y0, 500).status, STATUS.DISCONNECTED);
});

test("the decided reading: nearly tied attachments, reported only above the threshold", () => {
  // Owner decision 2026-11-30: 5 m of band, measured with a 1 m tolerance.
  assert.equal(SENSITIVITY_TOLERANCE_M, 1);
  assert.equal(SENSITIVITY_REPORT_THRESHOLD_M, 5);
  const graph = parallel();
  const facilities = facilitiesFor(graph);
  // A tie: both streets 10 m away, 220 m apart on foot. Worth saying.
  const tie = reachBand(graph, facilities, X0, Y0 + 10, 500);
  assert.equal(tie.report, true);
  assert.deepEqual(tie.nearest_facility, { value_m: 10, min_m: 10, max_m: 230, band_m: 220 });
  assert.deepEqual([tie.tolerance_m, tie.threshold_m, tie.candidates, tie.snap_offset_m], [1, 5, 2, 10]);
  // 9 m from A, 11 m from B: not a tie, so a single attachment and nothing to say.
  const clear = reachBand(graph, facilities, X0, Y0 + 9, 500);
  assert.equal(clear.report, false);
  assert.deepEqual(clear.nearest_facility, { value_m: 9, min_m: 9, max_m: 9, band_m: 0 });
  // An end beyond the search limit is always reported, never guessed.
  const open = reachBand(parallel(900), facilitiesFor(parallel(900)), X0, Y0 + 10, 500);
  assert.equal(open.report, true);
  assert.equal(open.nearest_facility.max_m, null);
  // The threshold itself is not a report: strictly greater.
  assert.equal(reachBand(graph, facilities, X0, Y0 + 10, 500, { thresholdM: 220 }).report, false);
  assert.equal(reachBand(graph, facilities, X0, Y0 + 10, 500, { thresholdM: 219.9 }).report, true);
  // It abstains like the engine.
  assert.equal(reachBand(graph, facilities, X0 + 500, Y0 + 500, 500).status, STATUS.NOT_SNAPPED);
});

// ---------------------------------------------------------------- real data (published files)
const realManifest = ["data/network/local/reach/manifest.json", "data/network/reach/manifest.json"]
  .find((rel) => fs.existsSync(new URL(`../${rel}`, import.meta.url)));

test("real portals: the band always contains the published figure and nothing else changes", { skip: realManifest ? false : "no reach build or release present" }, (t) => {
  const entry = JSON.parse(bytes(realManifest)).areas[0];
  const graph = prepareGraph(JSON.parse(bytes(entry.graph.path)));
  const points = prepareFacilities(graph, JSON.parse(bytes(entry.facilities.path)));
  const [head, ...rows] = bytes("research/network_accessibility_pilot/results/origin_facility_distances.csv").toString("utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  // A deterministic sample: every 13th portal of the committed table (204 of 2 651).
  const sample = rows.filter((_, i) => i % 13 === 0);
  let banded = 0;
  let widest = 0;
  for (const row of sample) {
    const cells = row.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((cell) => cell.replace(/,$/, ""));
    const portal = Object.fromEntries(cols.map((name, i) => [name, cells[i]]));
    const x = Number(portal.x_25830);
    const y = Number(portal.y_25830);
    const engine = computeReach(graph, points, x, y, 500);
    const band = snapSensitivity(graph, points, x, y, 500);
    assert.equal(band.status, engine.status, portal.cod_ndp);
    if (engine.status !== STATUS.OK) continue;
    const reachable = engine.facilities.filter((f) => f.network_m !== null).map((f) => f.network_m);
    const nearest = reachable.length ? Math.min(...reachable) : null;
    assert.equal(band.nearest_facility.value_m, nearest, `${portal.cod_ndp}: the engine's figure is the first candidate`);
    assert.equal(band.facilities_by_network.value, reachable.filter((d) => d <= 500).length, portal.cod_ndp);
    if (nearest !== null) {
      assert.ok(band.nearest_facility.min_m <= nearest + 1e-9, portal.cod_ndp);
      assert.ok(band.nearest_facility.max_m === null || band.nearest_facility.max_m >= nearest - 1e-9, portal.cod_ndp);
    }
    assert.ok(band.candidates >= 1 && band.offset_m.max <= SNAP_RADIUS_M + 1e-9, portal.cod_ndp);
    // A tolerance can only narrow the band, never widen it.
    const tight = snapSensitivity(graph, points, x, y, 500, { toleranceM: 1 });
    assert.ok(tight.candidates <= band.candidates, portal.cod_ndp);
    if (tight.nearest_facility.band_m !== null && band.nearest_facility.band_m !== null) {
      assert.ok(tight.nearest_facility.band_m <= band.nearest_facility.band_m + 1e-9, portal.cod_ndp);
    }
    if (band.nearest_facility.band_m) banded += 1;
    widest = Math.max(widest, band.nearest_facility.band_m || 0);
  }
  t.diagnostic(`sample ${sample.length} portals · with a band > 0 m: ${banded} · widest band ${widest.toFixed(1)} m`);
  assert.equal(sample.length, 204);
});
