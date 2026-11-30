// Dynamic Network Compare core — two origins, one graph, one distance. PURE: no
// DOM, no Leaflet, no fetch, no clock. Runs in the browser and under node.
// docs/NETWORK_COMPARE_V1.md.
//
// It does not compute reach. Each origin goes through js/network-reach.js
// (reachFrom / computeReach, its Dijkstra, its snapping, its abstentions); this
// module only sets the two results side by side. Which part of each segment was
// reached is read from the engine's `pieces`, which carry the segment index; they
// are checked against the engine contract and total on every call: any
// disagreement abstains, it never reports figures.
//
// Nothing here says which origin is better. A longer reachable network is a
// description of the mapped network, not a measure of urban quality.

import {
  FACILITY_CLASS, MODEL_VERSION, SEARCH_LIMIT_M, STATUS, reachFrom,
} from "./network-reach.js";

export const COMPARE_VERSION = "network-compare-model-1";
export const RECORD_SCHEMA = "network-compare-record/1";
export const COMPARE_STATUS = Object.freeze({ OK: "OK", ABSTAIN: "ABSTAIN" });
export const ABSTAIN_REASON = Object.freeze({
  ORIGIN_A: "ORIGIN_A_NOT_EVALUABLE",
  ORIGIN_B: "ORIGIN_B_NOT_EVALUABLE",
  IDENTICAL_ORIGINS: "IDENTICAL_ORIGINS",
  DIFFERENT_DISTANCE: "DIFFERENT_DISTANCE",
  ENGINE_CONTRACT_MISMATCH: "ENGINE_CONTRACT_MISMATCH",
});
// Records must say what kind of data produced them; synthetic fixtures are never real.
export const DATA_KIND = Object.freeze({ REAL_LOCAL: "REAL_LOCAL", SYNTHETIC_TEST: "SYNTHETIC_TEST" });

function fail(message) { throw new Error(`network-compare: ${message}`); }
const mm = (v) => Math.round(v * 1000) / 1000;
const pct = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

// ---------------------------------------------------------------- reached intervals
// Per segment, the reached parameter intervals [lo, hi] (0..1 along a→b), read
// from the engine's own pieces: each piece carries the index of the segment it
// lies on (computeReach in network-reach.js). Nothing is recomputed here; the
// pieces are only checked to be what the engine contract says they are.
const ON_SEGMENT_M = 1e-6;
const ON_SEGMENT_T = 1e-9;

// Parameter of a point known to lie on segment e, along its longer axis.
function along(graph, e, px, py) {
  const { x, y, ea, eb } = graph;
  const dx = x[eb[e]] - x[ea[e]];
  const dy = y[eb[e]] - y[ea[e]];
  return Math.abs(dx) >= Math.abs(dy) ? (px - x[ea[e]]) / dx : (py - y[ea[e]]) / dy;
}

// Returns the per-segment intervals, or null when the pieces break the engine
// contract: no segment index, a piece off its segment or outside it, pieces of a
// segment out of order or overlapping, or a total that differs from the summary.
export function reachedIntervals(graph, result) {
  if (!result || result.status !== STATUS.OK || !result.summary || !result.distances || !result.snap || !Array.isArray(result.pieces)) return null;
  const { x, y, ea, eb, len } = graph;
  const byEdge = new Map();
  let reached = 0;
  let last = -1;
  for (const piece of result.pieces) {
    if (!Array.isArray(piece) || piece.length !== 5) return null;
    const [x1, y1, x2, y2, e] = piece;
    if (!Number.isInteger(e) || e < 0 || e >= graph.m || !len[e] || graph.component[ea[e]] !== graph.main) return null;
    if (e < last) return null;
    const t1 = along(graph, e, x1, y1);
    const t2 = along(graph, e, x2, y2);
    // Float noise only: x[a] + (x[b] - x[a]) * 1 need not be x[b] to the last bit.
    if (!(t1 >= -ON_SEGMENT_T && t2 <= 1 + ON_SEGMENT_T && t2 > t1)) return null;
    const lo = Math.max(0, t1);
    const hi = Math.min(1, t2);
    const a = ea[e];
    const b = eb[e];
    for (const [px, py, t] of [[x1, y1, t1], [x2, y2, t2]]) {
      if (Math.hypot(px - (x[a] + (x[b] - x[a]) * t), py - (y[a] + (y[b] - y[a]) * t)) > ON_SEGMENT_M) return null;
    }
    const list = byEdge.get(e);
    if (list) {
      if (lo <= list[list.length - 1][1]) return null;
      list.push([lo, hi]);
    } else byEdge.set(e, [[lo, hi]]);
    reached += (hi - lo) * len[e];
    last = e;
  }
  if (Math.round(reached) !== result.summary.reached_length_m) return null;
  return byEdge;
}

// Intersection of two sorted, disjoint interval lists.
function intersect(p, q) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < p.length && j < q.length) {
    const lo = Math.max(p[i][0], q[j][0]);
    const hi = Math.min(p[i][1], q[j][1]);
    if (hi > lo) out.push([lo, hi]);
    if (p[i][1] < q[j][1]) i += 1; else j += 1;
  }
  return out;
}
// p minus q (both sorted, disjoint).
function subtract(p, q) {
  const out = [];
  for (const [lo0, hi0] of p) {
    let lo = lo0;
    for (const [qlo, qhi] of q) {
      if (qhi <= lo || qlo >= hi0) continue;
      if (qlo > lo) out.push([lo, qlo]);
      lo = Math.max(lo, qhi);
      if (lo >= hi0) break;
    }
    if (lo < hi0) out.push([lo, hi0]);
  }
  return out;
}
const span = (list) => list.reduce((s, [lo, hi]) => s + (hi - lo), 0);

function piecesOf(graph, e, list) {
  const { x, y, ea, eb } = graph;
  const a = ea[e];
  const b = eb[e];
  return list.map(([lo, hi]) => [x[a] + (x[b] - x[a]) * lo, y[a] + (y[b] - y[a]) * lo, x[a] + (x[b] - x[a]) * hi, y[a] + (y[b] - y[a]) * hi]);
}

// Network distance from the origin of `from` to the snapped point of `to`,
// connectors at both ends included. Same formula the engine uses for facilities.
// null means "more than SEARCH_LIMIT_M": distances are only exact up to there.
function networkBetween(graph, from, to) {
  const { ea, eb, len } = graph;
  const dist = from.distances;
  const { edge, t, offset } = to.snap;
  let d = Math.min(dist[ea[edge]] + t * len[edge], dist[eb[edge]] + (1 - t) * len[edge]);
  if (edge === from.snap.edge) d = Math.min(d, from.snap.offset + Math.abs(t - from.snap.t) * len[edge]);
  d += offset;
  return d <= SEARCH_LIMIT_M ? d : null;
}

// ---------------------------------------------------------------- comparison
function abstain(reasons, query, a, b) {
  return {
    status: COMPARE_STATUS.ABSTAIN,
    reasons,
    query,
    origins: { a: { status: a ? a.status : null }, b: { status: b ? b.status : null } },
  };
}

function facilitySide(f) {
  return f ? { network_m: f.network_m, straight_m: f.straight_m, class: f.class } : null;
}

// Two engine results computed on the same graph and facilities. Use this when
// the results already exist (e.g. the view has A); compareReachFrom otherwise.
export function compareReachResults(graph, a, b, query = null) {
  const q = query || {
    a: a && a.query ? { lon: a.query.lon, lat: a.query.lat } : null,
    b: b && b.query ? { lon: b.query.lon, lat: b.query.lat } : null,
    max_m: a && a.summary ? a.summary.max_m : null,
  };
  const reasons = [];
  if (!a || a.status !== STATUS.OK) reasons.push(ABSTAIN_REASON.ORIGIN_A);
  if (!b || b.status !== STATUS.OK) reasons.push(ABSTAIN_REASON.ORIGIN_B);
  if (reasons.length) return abstain(reasons, q, a, b);
  if (a.summary.max_m !== b.summary.max_m) return abstain([ABSTAIN_REASON.DIFFERENT_DISTANCE], q, a, b);
  const [ax, ay] = a.point || [null, null];
  const [bx, by] = b.point || [null, null];
  if (a.point && b.point && ax === bx && ay === by) return abstain([ABSTAIN_REASON.IDENTICAL_ORIGINS], q, a, b);

  const ia = reachedIntervals(graph, a);
  const ib = reachedIntervals(graph, b);
  if (!ia || !ib) return abstain([ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH], q, a, b);

  // The graph is undirected: A→B and B→A must agree. If not, something upstream changed.
  const ab = networkBetween(graph, a, b);
  const ba = networkBetween(graph, b, a);
  if ((ab === null) !== (ba === null) || (ab !== null && Math.abs(ab - ba) > 1e-6)) {
    return abstain([ABSTAIN_REASON.ENGINE_CONTRACT_MISMATCH], q, a, b);
  }

  let shared = 0;
  let onlyA = 0;
  let onlyB = 0;
  const pieces = { shared: [], only_a: [], only_b: [] };
  const edges = new Set([...ia.keys(), ...ib.keys()]);
  for (const e of [...edges].sort((p, r) => p - r)) {
    const L = graph.len[e];
    const pa = ia.get(e) || [];
    const pb = ib.get(e) || [];
    const both = intersect(pa, pb);
    const justA = subtract(pa, both);
    const justB = subtract(pb, both);
    shared += span(both) * L;
    onlyA += span(justA) * L;
    onlyB += span(justB) * L;
    pieces.shared.push(...piecesOf(graph, e, both));
    pieces.only_a.push(...piecesOf(graph, e, justA));
    pieces.only_b.push(...piecesOf(graph, e, justB));
  }
  const reachedA = shared + onlyA;
  const reachedB = shared + onlyB;
  const union = shared + onlyA + onlyB;

  // Facilities: same list, same snapping on both sides (it depends only on the facility).
  const byIdA = new Map(a.facilities.map((f) => [f.id, f]));
  const byIdB = new Map(b.facilities.map((f) => [f.id, f]));
  if (byIdA.size !== a.facilities.length || byIdB.size !== b.facilities.length) fail("facility ids must be unique");
  const ids = [...new Set([...byIdA.keys(), ...byIdB.keys()])].sort((p, r) => String(p).localeCompare(String(r)));
  const groups = { shared: [], only_a: [], only_b: [], not_evaluable: [] };
  for (const id of ids) {
    const fa = byIdA.get(id);
    const fb = byIdB.get(id);
    const f = fa || fb;
    const inA = fa && fa.class === FACILITY_CLASS.IN_BOTH;
    const inB = fb && fb.class === FACILITY_CLASS.IN_BOTH;
    const row = { id, title: f.title, a: facilitySide(fa), b: facilitySide(fb) };
    if (!f.evaluable) {
      // No segment within 30 m: never "not reachable". Listed only when it lies
      // within the distance in a straight line from at least one origin.
      if ((fa && fa.class === FACILITY_CLASS.NOT_EVALUABLE) || (fb && fb.class === FACILITY_CLASS.NOT_EVALUABLE)) groups.not_evaluable.push(row);
    } else if (inA && inB) groups.shared.push(row);
    else if (inA) groups.only_a.push(row);
    else if (inB) groups.only_b.push(row);
  }

  const rA = Math.round(reachedA);
  const rB = Math.round(reachedB);
  return {
    status: COMPARE_STATUS.OK,
    query: q,
    origins: {
      a: { status: a.status, point: a.point || null, summary: a.summary },
      b: { status: b.status, point: b.point || null, summary: b.summary },
    },
    between: {
      straight_m: a.point && b.point ? mm(Math.hypot(ax - bx, ay - by)) : null,
      network_m: ab === null ? null : mm(ab),
      network_beyond_limit: ab === null,
      search_limit_m: SEARCH_LIMIT_M,
    },
    network: {
      reached_a_m: rA,
      reached_b_m: rB,
      shared_m: Math.round(shared),
      only_a_m: Math.round(onlyA),
      only_b_m: Math.round(onlyB),
      union_m: Math.round(union),
      shared_share_of_union_pct: pct(shared, union),
    },
    facilities: {
      shared: groups.shared,
      only_a: groups.only_a,
      only_b: groups.only_b,
      not_evaluable: groups.not_evaluable,
      counts: {
        by_network_a: groups.shared.length + groups.only_a.length,
        by_network_b: groups.shared.length + groups.only_b.length,
        shared: groups.shared.length,
        only_a: groups.only_a.length,
        only_b: groups.only_b.length,
        not_evaluable: groups.not_evaluable.length,
      },
    },
    differences: {
      // B minus A. Labels are arbitrary: swapping the origins flips the sign.
      reached_length_b_minus_a_m: rB - rA,
      // Relative to A; null when A reaches nothing (no basis). Not given for
      // facilities: with counts this small a percentage is not interpretable.
      reached_length_relative_to_a_pct: pct(reachedB - reachedA, reachedA),
      facilities_by_network_b_minus_a: groups.only_b.length - groups.only_a.length,
    },
    pieces,
  };
}

// The covered entry point: both origins through reachFrom, same context and distance.
export function compareReachFrom(context, origins, maxM) {
  const { a, b } = origins || {};
  if (!a || !b) fail("two origins required");
  const ra = reachFrom(context, a.lon, a.lat, maxM);
  const rb = reachFrom(context, b.lon, b.lat, maxM);
  const query = { a: { lon: ra.query.lon, lat: ra.query.lat }, b: { lon: rb.query.lon, lat: rb.query.lat }, max_m: maxM };
  if (ra.status === STATUS.OK && rb.status === STATUS.OK && query.a.lon === query.b.lon && query.a.lat === query.b.lat) {
    return abstain([ABSTAIN_REASON.IDENTICAL_ORIGINS], query, ra, rb);
  }
  return compareReachResults(context.graph, ra, rb, query);
}

// ---------------------------------------------------------------- record
export const COMPARE_LIMITS = Object.freeze([
  "Both origins use the same graph, method, facility category and distance; nothing else is compared.",
  "A longer reachable network or more reachable facilities is a description of the mapped network, not evidence of better urban quality or accessibility for people.",
  "Shared and exclusive lengths are lengths of mapped centrelines, not areas; no polygon is claimed.",
  "Relative differences use A as the basis and change if the origins are swapped; facility differences are absolute counts only.",
  "Every limit of Network Reach applies to each origin (modelled distance, OSM completeness not audited, representative facility coordinates).",
]);

export function buildCompareRecord({ comparison, graph, fingerprints, sources, dataKind, exportedAt, url = null, deploymentCommit = null }) {
  if (!comparison || comparison.status !== COMPARE_STATUS.OK) fail("only a computed comparison can be recorded");
  if (!Object.values(DATA_KIND).includes(dataKind)) fail("dataKind must be REAL_LOCAL or SYNTHETIC_TEST");
  if (typeof exportedAt !== "string" || !exportedAt) fail("exportedAt required");
  const slim = (rows) => rows.map(({ id, title, a, b }) => ({ id, title, a_network_m: a ? a.network_m : null, b_network_m: b ? b.network_m : null }));
  return JSON.parse(JSON.stringify({
    schema: RECORD_SCHEMA,
    compare_version: COMPARE_VERSION,
    reach_model_version: MODEL_VERSION,
    data_kind: dataKind,
    publication_status: "LOCAL_ONLY",
    exported_at: exportedAt,
    url,
    deployment_commit: deploymentCommit,
    area_id: graph.areaId,
    query: comparison.query,
    origins: { a: comparison.origins.a.summary, b: comparison.origins.b.summary },
    between: comparison.between,
    network: comparison.network,
    facilities: {
      shared: slim(comparison.facilities.shared),
      only_a: slim(comparison.facilities.only_a),
      only_b: slim(comparison.facilities.only_b),
      not_evaluable: comparison.facilities.not_evaluable.map(({ id, title }) => ({ id, title })),
      counts: comparison.facilities.counts,
    },
    differences: comparison.differences,
    data: {
      graph_sha256: fingerprints.graph,
      facilities_sha256: fingerprints.facilities,
      osm: graph.osm,
      municipal: sources,
    },
    limits: COMPARE_LIMITS,
    attribution: [graph.attribution, "Instalaciones deportivas (c) Ayuntamiento de Madrid, CC BY 4.0"],
  }));
}

// Re-derives the record from the same files: same fingerprints, same figures.
export function verifyCompareRecord(record, context) {
  if (!record || record.schema !== RECORD_SCHEMA) return { ok: false, problems: ["unsupported record schema"] };
  const problems = [];
  if (record.reach_model_version !== MODEL_VERSION) problems.push("reach model version differs");
  if (record.compare_version !== COMPARE_VERSION) problems.push("compare version differs");
  if (record.data.graph_sha256 !== context.fingerprints.graph) problems.push("graph fingerprint differs");
  if (record.data.facilities_sha256 !== context.fingerprints.facilities) problems.push("facilities fingerprint differs");
  if (!problems.length) {
    const comparison = compareReachFrom(context, { a: record.query.a, b: record.query.b }, record.query.max_m);
    if (comparison.status !== COMPARE_STATUS.OK) problems.push(`comparison now abstains: ${comparison.reasons.join(",")}`);
    else {
      const again = buildCompareRecord({
        comparison, graph: context.graph, fingerprints: context.fingerprints, sources: context.sources,
        dataKind: record.data_kind, exportedAt: record.exported_at,
      });
      for (const key of ["origins", "between", "network", "facilities", "differences"]) {
        if (JSON.stringify(again[key]) !== JSON.stringify(record[key])) problems.push(`${key} differs`);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}
