// Dynamic Network Compare core. Every graph, facility and figure in this file is
// a SYNTHETIC TEST FIXTURE with a hand-derived answer, except the last section,
// which runs on the published San Isidro graph (data/network/reach/) and checks
// invariants only: it asserts no figure about Madrid.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { performance } from "node:perf_hooks";
import test from "node:test";

import {
  computeReach, fromUtm30, prepareFacilities, prepareGraph, reachFrom, REACH_MAX_M, REACH_MIN_M, REACH_STEP_M, STATUS,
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

test("abstains when the engine output is not consistent (altered result or older engine)", () => {
  const a = at(50, 0, 150);
  const b = at(250, 0, 150);
  const mismatch = (pieces) => assert.deepEqual(compareReachResults(graph, { ...a, pieces }, b).reasons, [ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH]);
  const first = (change) => a.pieces.map((p, i) => (i ? p : change([...p])));
  mismatch(first((p) => { p[0] += 1; return p; })); // coordinate moved off its stated interval
  mismatch(first((p) => { p[4] = 2; return p; })); // labelled with another segment
  mismatch(first((p) => { p[4] = graph.m; return p; })); // segment index out of range
  mismatch(first((p) => { p[6] = 1.2; return p; })); // interval beyond the segment
  mismatch(first((p) => { [p[5], p[6]] = [p[6], p[5]]; return p; })); // reversed interval
  mismatch(a.pieces.map((p) => p.slice(0, 4))); // older engine: no segment label
  mismatch([...a.pieces, a.pieces[0]]); // same interval twice
  mismatch(a.pieces.slice(1)); // a piece missing: total no longer adds up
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
  assert.doesNotMatch(src, /function\s+(dijkstra|push|pop|snap|prepareGraph)\b/);
  const code = src.replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /\b(document|window|fetch|Date\.now|L\.\w)/, "pure module");
  // Nor a second cut of partly reached segments: the intervals come from the engine's pieces.
  assert.doesNotMatch(code, /\bbudget\b|maxM\s*-\s*dist|function\s+rebuild\b/, "no duplicated segment cut");
});

// ---------------------------------------------------------------- published San Isidro graph
// The released files (data/network/reach/, verified against the manifest and SHA256SUMS),
// the official barrio boundary and the pilot's committed portal coordinates as origins.
// Pairs and distances are drawn by a fixed seed, so every run checks the same 200 pairs,
// all through the public entry point compareReachFrom (and again with A and B swapped).
// Only invariants and the engine contract are asserted; the figures are not a result.
const REAL = {
  manifest: "data/network/reach/manifest.json",
  sums: "data/network/reach/SHA256SUMS",
  geography: "data/geography/madrid_admin.geojson",
  portals: "research/network_accessibility_pilot/results/origin_facility_distances.csv",
};
const REAL_PAIRS = 200;
const realBytes = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url));

test(`published San Isidro graph: ${REAL_PAIRS} deterministic origin pairs keep the engine contract and the invariants`, (t) => {
  const manifest = JSON.parse(realBytes(REAL.manifest));
  const entry = manifest.areas[0];
  const sums = new Map(realBytes(REAL.sums).toString("utf8").trim().split(/\r?\n/).map((line) => line.split(/\s+/)).map(([d, name]) => [`data/network/reach/${name}`, d]));
  const loaded = {};
  for (const part of ["graph", "facilities"]) {
    const raw = realBytes(entry[part].path);
    const digest = createHash("sha256").update(raw).digest("hex");
    assert.equal(digest, entry[part].sha256, `${part}: manifest fingerprint`);
    assert.equal(digest, sums.get(entry[part].path), `${part}: SHA256SUMS`);
    loaded[part] = JSON.parse(raw);
  }
  const realGraph = prepareGraph(loaded.graph);
  const area = JSON.parse(realBytes(REAL.geography)).features
    .find((f) => f.properties.geography_level === "barrio" && `BARRIO:${f.properties.official_id}` === entry.id);
  assert.ok(area, "official barrio geometry");
  const ctx = {
    graph: realGraph, facilities: prepareFacilities(realGraph, loaded.facilities), area,
    fingerprints: { graph: entry.graph.sha256, facilities: entry.facilities.sha256 }, sources: loaded.facilities.source,
  };

  const [head, ...rows] = realBytes(REAL.portals).toString("utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  const portals = rows.map((row) => {
    const cells = row.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((cell) => cell.replace(/,$/, ""));
    const p = Object.fromEntries(cols.map((name, i) => [name, cells[i]]));
    const [lon, lat] = fromUtm30(Number(p.x_25830), Number(p.y_25830));
    return { lon, lat };
  });
  assert.equal(portals.length, 2651);

  let seed = 20261130;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const steps = (REACH_MAX_M - REACH_MIN_M) / REACH_STEP_M + 1;
  const reasons = {};
  const entryMs = [];
  let ok = 0;
  let crossChecked = 0;
  for (let k = 0; k < REAL_PAIRS; k += 1) {
    const pa = portals[Math.floor(rnd() * portals.length)];
    let pb = portals[Math.floor(rnd() * portals.length)];
    if (pb === pa) pb = portals[(portals.indexOf(pa) + 1) % portals.length];
    const maxM = REACH_MIN_M + REACH_STEP_M * Math.floor(rnd() * steps);
    // Every pair goes through the public entry point, as a view would call it.
    const t0 = performance.now();
    const ab = compareReachFrom(ctx, { a: pa, b: pb }, maxM);
    entryMs.push(performance.now() - t0);
    if (ab.status !== COMPARE_STATUS.OK) {
      for (const r of ab.reasons) reasons[r] = (reasons[r] || 0) + 1;
      assert.ok(!ab.reasons.includes(ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH), `pair ${k}: engine contract mismatch`);
      assert.equal(ab.network, undefined, "no figures when abstaining");
      continue;
    }
    ok += 1;
    const n = ab.network;
    const sa = ab.origins.a.summary;
    const sb = ab.origins.b.summary;
    assert.equal(n.reached_a_m, sa.reached_length_m, "A is the engine's total");
    assert.equal(n.reached_b_m, sb.reached_length_m, "B is the engine's total");
    // Each figure is rounded on its own, so sums may differ by 1 m of rounding.
    assert.ok(Math.abs(n.shared_m + n.only_a_m - n.reached_a_m) <= 1, `pair ${k}: shared + only A = A`);
    assert.ok(Math.abs(n.shared_m + n.only_b_m - n.reached_b_m) <= 1, `pair ${k}: shared + only B = B`);
    assert.ok(Math.abs(n.shared_m + n.only_a_m + n.only_b_m - n.union_m) <= 1, `pair ${k}: union`);
    assert.ok(n.shared_m <= Math.min(n.reached_a_m, n.reached_b_m) + 1);
    const ba = compareReachFrom(ctx, { a: pb, b: pa }, maxM);
    assert.equal(ba.status, COMPARE_STATUS.OK);
    assert.deepEqual([ba.network.shared_m, ba.network.only_a_m, ba.network.only_b_m, ba.network.union_m], [n.shared_m, n.only_b_m, n.only_a_m, n.union_m], `pair ${k}: symmetry`);
    assert.deepEqual(ba.between, ab.between, `pair ${k}: A→B = B→A`);
    assert.equal(ba.differences.reached_length_b_minus_a_m, -ab.differences.reached_length_b_minus_a_m);
    assert.ok(ab.between.network_m === null || ab.between.network_m + 1e-6 >= ab.between.straight_m, `pair ${k}: network >= straight line`);
    const c = ab.facilities.counts;
    assert.equal(c.by_network_a, sa.facilities_by_network);
    assert.equal(c.by_network_b, sb.facilities_by_network);
    assert.deepEqual([ba.facilities.counts.only_a, ba.facilities.counts.only_b], [c.only_b, c.only_a]);
    // On the first pairs, the engine results themselves: consistent pieces, same comparison.
    if (crossChecked < 10) {
      const ra = reachFrom(ctx, pa.lon, pa.lat, maxM);
      const rb = reachFrom(ctx, pb.lon, pb.lat, maxM);
      assert.ok(reachedIntervals(realGraph, ra) && reachedIntervals(realGraph, rb), `pair ${k}: intervals`);
      const direct = compareReachResults(realGraph, ra, rb);
      assert.deepEqual(direct.network, n);
      assert.deepEqual(direct.facilities.counts, c);
      crossChecked += 1;
    }
  }
  const stat = (list) => {
    const s = [...list].sort((p, q) => p - q);
    const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
    return `median ${at(0.5).toFixed(1)} ms · p95 ${at(0.95).toFixed(1)} ms · max ${s[s.length - 1].toFixed(1)} ms`;
  };
  t.diagnostic(`pairs ${REAL_PAIRS} via compareReachFrom · compared ${ok} · abstentions ${JSON.stringify(reasons)} · engine results cross-checked ${crossChecked}`);
  t.diagnostic(`Node ${process.version}, this machine only: compareReachFrom (two reaches + comparison) ${stat(entryMs)}`);
  assert.equal(reasons[ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH], undefined);
  // Only origins that the engine itself does not evaluate may abstain (portals with no segment within 30 m).
  assert.deepEqual(Object.keys(reasons).filter((r) => r !== ABSTAIN_REASON.ORIGIN_A && r !== ABSTAIN_REASON.ORIGIN_B), []);
  assert.ok(ok >= REAL_PAIRS * 0.9, `only ${ok} of ${REAL_PAIRS} pairs compared`);
  assert.equal(crossChecked, 10);
});
