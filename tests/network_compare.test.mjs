// Dynamic Network Compare core. Every graph, facility and figure in this file is
// a SYNTHETIC TEST FIXTURE with a hand-derived answer, except the last test, which
// runs on the published San Isidro release and checks only invariants.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";

import {
  computeReach, fromUtm30, prepareFacilities, prepareGraph, reachFrom, STATUS,
} from "../js/network-reach.js";
import {
  ABSTAIN_REASON, buildCompareRecord, COMPARE_STATUS, compareReachFrom, compareReachResults,
  DATA_KIND, reachedIntervals, verifyCompareRecord,
} from "../js/network-compare.js";

const X0 = 440000;
const Y0 = 4470000;
// SYNTHETIC: a 300 m street with a 100 m branch at x=100, plus a 40 m island.
//   n4 (100,100)
//    |
//   n0 (0,0) — n1 (100,0) — n2 (200,0) — n3 (300,0)        n5 (500,0) — n6 (540,0)
// edges: 0: n0-n1, 1: n1-n2, 2: n2-n3, 3: n1-n4, 4: n5-n6
const graphJson = {
  schema: "network-reach-graph/1", crs: "EPSG:25830", unit: "cm", area_id: "BARRIO:SYNTHETIC", origin_m: [X0, Y0],
  nodes: [0, 0, 10000, 0, 20000, 0, 30000, 0, 10000, 10000, 50000, 0, 54000, 0],
  edges: [0, 1, 1, 2, 2, 3, 1, 4, 5, 6],
  osm: { state_date: "SYNTHETIC" }, attribution: "SYNTHETIC TEST FIXTURE",
};
const facilityJson = {
  schema: "network-reach-facilities/1", area_id: "BARRIO:SYNTHETIC",
  facilities: [
    { id: "f1-only-a", title: "SYNTHETIC on the branch", x: X0 + 100, y: Y0 + 50 },
    { id: "f2-only-b", title: "SYNTHETIC near n2", x: X0 + 200, y: Y0 + 10 },
    { id: "f3-shared", title: "SYNTHETIC mid street", x: X0 + 150, y: Y0 + 5 },
    { id: "f4-off-network", title: "SYNTHETIC 50 m from any segment", x: X0 + 150, y: Y0 + 80 },
    { id: "f5-far", title: "SYNTHETIC far away", x: X0 + 600, y: Y0 },
  ],
};
const graph = prepareGraph(graphJson);
const facilities = prepareFacilities(graph, facilityJson);
const at = (dx, dy, maxM) => ({ ...computeReach(graph, facilities, X0 + dx, Y0 + dy, maxM), point: [X0 + dx, Y0 + dy] });
const local = (p) => p.map((v, i) => Math.round(v - (i % 2 ? Y0 : X0)));

test("known answer: shared and exclusive network, facilities and distances between origins", () => {
  // A at (50,0), B at (250,0), 150 m. Derivation in docs/NETWORK_COMPARE_V1.md §5.
  const c = compareReachResults(graph, at(50, 0, 150), at(250, 0, 150));
  assert.equal(c.status, COMPARE_STATUS.OK);
  assert.deepEqual(c.network, {
    reached_a_m: 300, reached_b_m: 200, shared_m: 100, only_a_m: 200, only_b_m: 100, union_m: 400,
    shared_share_of_union_pct: 25,
  });
  assert.deepEqual(c.pieces.shared.map(local), [[100, 0, 200, 0]]);
  assert.deepEqual(c.pieces.only_a.map(local), [[0, 0, 100, 0], [100, 0, 100, 100]]);
  assert.deepEqual(c.pieces.only_b.map(local), [[200, 0, 300, 0]]);
  assert.deepEqual(c.between, { straight_m: 200, network_m: 200, network_beyond_limit: false, search_limit_m: 1500 });
  const ids = (rows) => rows.map((r) => r.id);
  assert.deepEqual(ids(c.facilities.shared), ["f3-shared"]);
  assert.deepEqual(ids(c.facilities.only_a), ["f1-only-a"]);
  assert.deepEqual(ids(c.facilities.only_b), ["f2-only-b"]);
  assert.deepEqual(ids(c.facilities.not_evaluable), ["f4-off-network"], "no segment within 30 m is not 'not reachable'");
  assert.equal(c.facilities.shared[0].a.network_m, 105);
  assert.equal(c.facilities.shared[0].b.network_m, 105);
  assert.equal(c.facilities.only_a[0].b.network_m, 200);
  assert.deepEqual(c.facilities.counts, { by_network_a: 2, by_network_b: 2, shared: 1, only_a: 1, only_b: 1, not_evaluable: 1 });
  assert.deepEqual(c.differences, {
    reached_length_b_minus_a_m: -100, reached_length_relative_to_a_pct: -33.3, facilities_by_network_b_minus_a: 0,
  });
});

test("the comparison reuses the engine: per-origin summaries are the engine's own", () => {
  const a = at(50, 0, 150);
  const b = at(250, 0, 150);
  const c = compareReachResults(graph, a, b);
  assert.deepEqual(c.origins.a.summary, a.summary);
  assert.deepEqual(c.origins.b.summary, b.summary);
  assert.equal(c.network.reached_a_m, a.summary.reached_length_m);
  assert.equal(c.network.reached_b_m, b.summary.reached_length_m);
});

test("swapping the origins swaps the exclusive parts and nothing else", () => {
  const ab = compareReachResults(graph, at(50, 0, 150), at(250, 0, 150));
  const ba = compareReachResults(graph, at(250, 0, 150), at(50, 0, 150));
  assert.equal(ba.network.shared_m, ab.network.shared_m);
  assert.equal(ba.network.only_a_m, ab.network.only_b_m);
  assert.equal(ba.network.only_b_m, ab.network.only_a_m);
  assert.deepEqual(ba.between, ab.between);
  assert.equal(ba.differences.reached_length_b_minus_a_m, -ab.differences.reached_length_b_minus_a_m);
  assert.equal(ba.differences.reached_length_relative_to_a_pct, 50, "the relative figure depends on which origin is A");
});

test("a partly reached segment is split at the exact metre on each side", () => {
  // A at (0,10): 10 m connector. B at (300,0). 100 m: A reaches 90 m of edge 0; B reaches 100 m of edge 2.
  const c = compareReachResults(graph, at(0, 10, 100), at(300, 0, 100));
  assert.equal(c.network.shared_m, 0);
  assert.equal(c.network.only_a_m, 90);
  assert.equal(c.network.only_b_m, 100);
  assert.equal(c.network.shared_share_of_union_pct, 0);
  // Overlap inside one segment: A from (60,0), B from (140,0), 100 m.
  const d = compareReachResults(graph, at(60, 0, 100), at(140, 0, 100));
  // A: edge0 [0,100], edge1 [100,160], branch 60. B: edge0 [40,100], edge1 [100,200], edge2 40, branch 60.
  assert.equal(d.network.shared_m, 60 + 60 + 60);
  assert.equal(d.network.only_a_m, 40);
  assert.equal(d.network.only_b_m, 40 + 40);
  assert.deepEqual(d.pieces.shared.map(local), [[40, 0, 100, 0], [100, 0, 160, 0], [100, 0, 100, 60]]);
});

test("abstains with no figures when either origin is not evaluable", () => {
  const ok = at(50, 0, 150);
  const cases = [
    [at(520, 0, 150), ok, [ABSTAIN_REASON.ORIGIN_A]], // island: DISCONNECTED
    [ok, at(250, 200, 150), [ABSTAIN_REASON.ORIGIN_B]], // nothing within 30 m: NOT_SNAPPED
    [at(520, 0, 150), at(250, 200, 150), [ABSTAIN_REASON.ORIGIN_A, ABSTAIN_REASON.ORIGIN_B]],
    [ok, at(250, 0, 200), [ABSTAIN_REASON.DIFFERENT_DISTANCE]],
    [ok, at(50, 0, 150), [ABSTAIN_REASON.IDENTICAL_ORIGINS]],
  ];
  for (const [a, b, reasons] of cases) {
    const c = compareReachResults(graph, a, b);
    assert.equal(c.status, COMPARE_STATUS.ABSTAIN);
    assert.deepEqual(c.reasons, reasons);
    for (const key of ["network", "facilities", "differences", "between", "pieces"]) assert.equal(c[key], undefined, key);
  }
  const c = compareReachResults(graph, at(520, 0, 150), ok);
  assert.equal(c.origins.a.status, STATUS.DISCONNECTED);
  assert.equal(c.origins.b.status, STATUS.OK);
});

test("abstains when the engine output cannot be reproduced (altered or changed engine)", () => {
  const a = at(50, 0, 150);
  const b = at(250, 0, 150);
  const alter = (f) => ({ ...a, pieces: a.pieces.map((p, i) => (i ? p : f(p))) });
  for (const [label, altered] of [
    ["moved along its segment", alter((p) => [p[0] + 1, p[1], p[2], p[3], p[4]])],
    ["moved off its segment", alter((p) => [p[0], p[1] + 0.01, p[2], p[3], p[4]])],
    ["no segment index", alter((p) => p.slice(0, 4))],
    ["wrong segment index", alter((p) => [p[0], p[1], p[2], p[3], 2])],
    ["missing segment", alter((p) => [p[0], p[1], p[2], p[3], 99])],
    ["reversed", alter((p) => [p[2], p[3], p[0], p[1], p[4]])],
    ["duplicated piece", { ...a, pieces: [a.pieces[0], ...a.pieces] }],
  ]) {
    assert.deepEqual(compareReachResults(graph, altered, b).reasons, [ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH], label);
  }
  const total = { ...a, summary: { ...a.summary, reached_length_m: a.summary.reached_length_m + 1 } };
  assert.deepEqual(compareReachResults(graph, total, b).reasons, [ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH]);
  assert.equal(reachedIntervals(graph, { status: STATUS.NOT_SNAPPED }), null);
});

test("beyond the search limit the distance between origins is 'more than', not a number", () => {
  // SYNTHETIC long line: 2,000 m street, origins at both ends.
  const g = prepareGraph({ ...graphJson, nodes: [0, 0, 100000, 0, 200000, 0], edges: [0, 1, 1, 2] });
  const f = prepareFacilities(g, { ...facilityJson, facilities: [] });
  const r = (dx) => ({ ...computeReach(g, f, X0 + dx, Y0, 500), point: [X0 + dx, Y0] });
  const c = compareReachResults(g, r(0), r(2000));
  assert.equal(c.between.network_m, null);
  assert.equal(c.between.network_beyond_limit, true);
  assert.equal(c.between.straight_m, 2000);
  assert.equal(c.network.shared_m, 0);
  assert.equal(c.differences.reached_length_relative_to_a_pct, 0);
});

test("invariants hold on a synthetic grid for many origin pairs", () => {
  // SYNTHETIC 6x6 grid, 80 m blocks, one diagonal; deterministic pseudo-random origins.
  const nodes = [];
  const edges = [];
  const id = (i, j) => i * 6 + j;
  for (let i = 0; i < 6; i += 1) for (let j = 0; j < 6; j += 1) nodes.push(i * 8000, j * 8000);
  for (let i = 0; i < 6; i += 1) {
    for (let j = 0; j < 6; j += 1) {
      if (i < 5) edges.push(id(i, j), id(i + 1, j));
      if (j < 5) edges.push(id(i, j), id(i, j + 1));
    }
  }
  edges.push(id(0, 0), id(5, 5));
  const g = prepareGraph({ ...graphJson, nodes, edges });
  const fac = prepareFacilities(g, { ...facilityJson, facilities: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ id: `s${k}`, title: `SYNTHETIC ${k}`, x: X0 + 55 * k + 13, y: Y0 + 47 * k + 7 })) });
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let checked = 0;
  for (let k = 0; k < 40; k += 1) {
    const maxM = 100 + 50 * Math.floor(rnd() * 19);
    const pa = [X0 + rnd() * 400, Y0 + Math.round(rnd() * 5) * 80 + (rnd() - 0.5) * 20];
    const pb = [X0 + Math.round(rnd() * 5) * 80 + (rnd() - 0.5) * 20, Y0 + rnd() * 400];
    const a = { ...computeReach(g, fac, pa[0], pa[1], maxM), point: pa };
    const b = { ...computeReach(g, fac, pb[0], pb[1], maxM), point: pb };
    const ab = compareReachResults(g, a, b);
    const ba = compareReachResults(g, b, a);
    assert.equal(ab.status, COMPARE_STATUS.OK);
    const n = ab.network;
    assert.ok(Math.abs(n.shared_m + n.only_a_m - n.reached_a_m) <= 1, "shared + only A = A");
    assert.ok(Math.abs(n.shared_m + n.only_b_m - n.reached_b_m) <= 1, "shared + only B = B");
    assert.ok(n.shared_m <= Math.min(n.reached_a_m, n.reached_b_m));
    assert.equal(ba.network.shared_m, n.shared_m);
    assert.equal(ba.between.network_m, ab.between.network_m);
    assert.ok(ab.between.network_m === null || ab.between.network_m + 1e-6 >= ab.between.straight_m, "network >= straight line");
    const c = ab.facilities.counts;
    assert.equal(c.by_network_a, a.summary.facilities_by_network);
    assert.equal(c.by_network_b, b.summary.facilities_by_network);
    checked += 1;
  }
  assert.equal(checked, 40);
});

// ---------------------------------------------------------------- covered entry point and record
const square = (() => {
  const [w, s] = fromUtm30(X0 - 50, Y0 - 50);
  const [e, n] = fromUtm30(X0 + 600, Y0 + 150);
  return { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
})();
const context = {
  graph, facilities, area: { geometry: square },
  fingerprints: { graph: "SYNTHETIC-g", facilities: "SYNTHETIC-f" }, sources: { dataset: "SYNTHETIC TEST FIXTURE" },
};
const lonlat = (dx, dy) => { const [lon, lat] = fromUtm30(X0 + dx, Y0 + dy); return { lon, lat }; };

test("covered entry point: same graph, same distance, abstentions from the area and range", () => {
  const c = compareReachFrom(context, { a: lonlat(50, 0), b: lonlat(250, 0) }, 150);
  assert.equal(c.status, COMPARE_STATUS.OK);
  assert.ok(Math.abs(c.network.shared_m - 100) <= 1); // lon/lat rounding moves the points by < 1 cm
  assert.equal(c.query.max_m, 150);
  const out = compareReachFrom(context, { a: lonlat(50, 0), b: { lon: lonlat(50, 0).lon + 0.1, lat: lonlat(50, 0).lat } }, 150);
  assert.deepEqual(out.reasons, [ABSTAIN_REASON.ORIGIN_B]);
  assert.equal(out.origins.b.status, STATUS.OUTSIDE_AREA);
  assert.deepEqual(compareReachFrom(context, { a: lonlat(50, 0), b: lonlat(250, 0) }, 125).reasons, [ABSTAIN_REASON.ORIGIN_A, ABSTAIN_REASON.ORIGIN_B]);
  assert.deepEqual(compareReachFrom(context, { a: lonlat(50, 0), b: lonlat(50, 0) }, 150).reasons, [ABSTAIN_REASON.IDENTICAL_ORIGINS]);
});

test("the record says what data it came from, re-derives, and rejects a changed one", () => {
  const comparison = compareReachFrom(context, { a: lonlat(50, 0), b: lonlat(250, 0) }, 150);
  assert.throws(() => buildCompareRecord({ comparison, graph, fingerprints: context.fingerprints, sources: context.sources, exportedAt: "2026-11-30T00:00:00Z" }), /dataKind/);
  const record = buildCompareRecord({
    comparison, graph, fingerprints: context.fingerprints, sources: context.sources,
    dataKind: DATA_KIND.SYNTHETIC_TEST, exportedAt: "2026-11-30T00:00:00Z",
  });
  assert.equal(record.data_kind, "SYNTHETIC_TEST");
  assert.equal(record.publication_status, "LOCAL_ONLY");
  assert.equal(record.pieces, undefined, "no network geometry leaves in the record");
  assert.ok(record.limits.some((l) => /not evidence of better urban quality/.test(l)));
  assert.deepEqual(verifyCompareRecord(record, context), { ok: true, problems: [] });
  const changed = JSON.parse(JSON.stringify(record));
  changed.network.shared_m += 1;
  assert.deepEqual(verifyCompareRecord(changed, context).problems, ["network differs"]);
  assert.equal(verifyCompareRecord(record, { ...context, fingerprints: { graph: "x", facilities: "SYNTHETIC-f" } }).ok, false);
  const versioned = { ...record, reach_model_version: "network-reach-model-0" };
  assert.ok(verifyCompareRecord(versioned, context).problems.includes("reach model version differs"));
});

test("no second shortest-path engine: the module delegates reach to network-reach.js", () => {
  const src = fs.readFileSync(new URL("../js/network-compare.js", import.meta.url), "utf8");
  assert.match(src, /from "\.\/network-reach\.js"/);
  assert.doesNotMatch(src, /function\s+(dijkstra|push|pop|snap|prepareGraph|rebuild)\b/);
  assert.doesNotMatch(src, /maxM\s*-\s*dist\[|budget\s*\/\s*L/, "no second copy of the engine's segment cutting");
  const code = src.replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /\b(document|window|fetch|Date\.now|L\.\w)/, "pure module");
});

// ---------------------------------------------------------------- real data: the published graph
// docs/NETWORK_COMPARE_V1.md §6.1. The public San Isidro release (ODbL graph, CC BY
// facilities, official barrio outline) and real origins: the portals of the pilot's
// committed per-portal table. N pairs and distances are drawn by a fixed seed, so
// every run compares exactly the same pairs. No figure here is a finding about
// Madrid: the test only checks that Compare holds its contract on real data.
const REAL_PAIRS = 200;
const PUBLIC_MANIFEST = "data/network/reach/manifest.json";
const realBytes = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url));

test(`real graph: ${REAL_PAIRS} deterministic origin pairs in San Isidro compare without contract mismatch`, { skip: !fs.existsSync(new URL(`../${PUBLIC_MANIFEST}`, import.meta.url)) && "no published release in this checkout" }, (t) => {
  const manifest = JSON.parse(realBytes(PUBLIC_MANIFEST));
  const entry = manifest.areas[0];
  for (const part of [entry.graph, entry.facilities]) {
    assert.equal(createHash("sha256").update(realBytes(part.path)).digest("hex"), part.sha256, part.path);
  }
  const sums = new Map(realBytes("data/network/reach/SHA256SUMS").toString("utf8").trim().split(/\r?\n/).map((line) => line.split(/\s+/).reverse()));
  assert.equal(sums.get(entry.graph.path.replace("data/network/reach/", "")), entry.graph.sha256, "graph fingerprint in SHA256SUMS");
  const realGraph = prepareGraph(JSON.parse(realBytes(entry.graph.path)));
  const realFacilities = prepareFacilities(realGraph, JSON.parse(realBytes(entry.facilities.path)));
  const geography = JSON.parse(realBytes("data/geography/madrid_admin.geojson"));
  const area = geography.features.find((f) => f.properties.geography_level === "barrio" && `BARRIO:${f.properties.official_id}` === entry.id);
  assert.ok(area, "official barrio outline");
  const ctx = { graph: realGraph, facilities: realFacilities, area };

  const [head, ...rows] = realBytes("research/network_accessibility_pilot/results/origin_facility_distances.csv").toString("utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  const ix = cols.indexOf("x_25830");
  const iy = cols.indexOf("y_25830");
  const portals = rows.map((row) => row.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((cell) => cell.replace(/,$/, "")))
    .map((cells) => { const [lon, lat] = fromUtm30(Number(cells[ix]), Number(cells[iy])); return { lon, lat }; });
  assert.equal(portals.length, 2651);

  let seed = 20261130;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const timings = [];
  const skipped = { ORIGIN_NOT_EVALUABLE: 0, IDENTICAL_ORIGINS: 0 };
  let compared = 0;
  let draws = 0;
  while (compared < REAL_PAIRS) {
    draws += 1;
    assert.ok(draws <= 4 * REAL_PAIRS, "too many abstaining draws");
    const oa = portals[Math.floor(rnd() * portals.length)];
    const ob = portals[Math.floor(rnd() * portals.length)];
    const maxM = 100 + 50 * Math.floor(rnd() * 19);
    const started = performance.now();
    const ab = compareReachFrom(ctx, { a: oa, b: ob }, maxM);
    const elapsed = performance.now() - started;
    if (ab.status !== COMPARE_STATUS.OK) {
      // Only the documented abstentions of an origin are acceptable; never a mismatch.
      assert.ok(!ab.reasons.includes(ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH), `mismatch at draw ${draws}`);
      if (ab.reasons.includes(ABSTAIN_REASON.IDENTICAL_ORIGINS)) skipped.IDENTICAL_ORIGINS += 1;
      else {
        assert.ok(ab.reasons.every((r) => r === ABSTAIN_REASON.ORIGIN_A || r === ABSTAIN_REASON.ORIGIN_B), ab.reasons.join(","));
        skipped.ORIGIN_NOT_EVALUABLE += 1;
      }
      continue;
    }
    timings.push(elapsed);
    compared += 1;
    const ra = reachFrom(ctx, oa.lon, oa.lat, maxM);
    const rb = reachFrom(ctx, ob.lon, ob.lat, maxM);
    const where = `pair ${compared} (${maxM} m)`;

    // The engine's pieces carry their segment index.
    for (const r of [ra, rb]) assert.ok(r.pieces.every((p) => p.length === 5 && Number.isInteger(p[4]) && p[4] >= 0 && p[4] < realGraph.m), where);
    // Same inputs, same answer, through either entry point.
    assert.deepEqual(compareReachResults(realGraph, ra, rb, ab.query), ab, where);

    const n = ab.network;
    assert.equal(n.reached_a_m, ra.summary.reached_length_m, where);
    assert.equal(n.reached_b_m, rb.summary.reached_length_m, where);
    assert.ok(Math.abs(n.shared_m + n.only_a_m - n.reached_a_m) <= 1, `${where}: shared + only A = A`);
    assert.ok(Math.abs(n.shared_m + n.only_b_m - n.reached_b_m) <= 1, `${where}: shared + only B = B`);
    assert.ok(Math.abs(n.shared_m + n.only_a_m + n.only_b_m - n.union_m) <= 1, `${where}: union`);
    assert.ok(n.shared_m <= Math.min(n.reached_a_m, n.reached_b_m), where);

    // Symmetry: swapping the origins swaps the exclusive parts and nothing else.
    const ba = compareReachResults(realGraph, rb, ra);
    assert.equal(ba.status, COMPARE_STATUS.OK, where);
    assert.equal(ba.network.shared_m, n.shared_m, where);
    assert.equal(ba.network.only_a_m, n.only_b_m, where);
    assert.equal(ba.network.only_b_m, n.only_a_m, where);
    assert.equal(ba.network.union_m, n.union_m, where);
    assert.deepEqual(ba.between, ab.between, where);
    assert.equal(ba.differences.reached_length_b_minus_a_m, -ab.differences.reached_length_b_minus_a_m, where);
    assert.equal(ba.facilities.counts.shared, ab.facilities.counts.shared, where);
    assert.equal(ba.facilities.counts.only_a, ab.facilities.counts.only_b, where);

    // Network distance is never shorter than the straight line.
    const { straight_m: straight, network_m: network } = ab.between;
    assert.ok(network === null || network + 1e-6 >= straight, `${where}: network ${network} < straight ${straight}`);
    for (const f of [...ra.facilities, ...rb.facilities]) {
      assert.ok(f.network_m === null || f.network_m + 1e-3 >= f.straight_m, `${where}: facility ${f.id}`);
    }
    assert.equal(ab.facilities.counts.by_network_a, ra.summary.facilities_by_network, where);
    assert.equal(ab.facilities.counts.by_network_b, rb.summary.facilities_by_network, where);
  }
  timings.sort((p, q) => p - q);
  const q = (f) => timings[Math.min(timings.length - 1, Math.floor(f * timings.length))].toFixed(1);
  t.diagnostic(`pairs ${compared} · draws ${draws} · abstained (origin not evaluable ${skipped.ORIGIN_NOT_EVALUABLE}, identical ${skipped.IDENTICAL_ORIGINS}) · contract mismatches 0`);
  t.diagnostic(`compareReachFrom in Node ${process.version} on this machine: median ${q(0.5)} ms · p95 ${q(0.95)} ms · max ${q(1)} ms (two reaches + comparison; not a figure for other devices)`);
});
