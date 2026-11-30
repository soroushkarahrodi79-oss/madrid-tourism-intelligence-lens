// Level 2B — network reach from a point. PURE: no DOM, no Leaflet, no fetch, no
// clock. Runs in the browser and under node. docs/NETWORK_REACH_V1.md.
//
// Same rules as the offline measure behind Network Evidence: the
// unsimplified walking graph in EPSG:25830, projection snapping onto the nearest
// segment within 30 m, snap connectors counted as walking distance at both ends,
// main connected component only, inclusive thresholds on millimetre values.
// It is a modelled distance over OpenStreetMap, never a travel time or a route.

export const MODEL_VERSION = "network-reach-model-1";
export const DOSSIER_SCHEMA = "network-reach-dossier/1";
export const SNAP_RADIUS_M = 30;
export const REACH_MIN_M = 100;
export const REACH_MAX_M = 1000;
export const REACH_STEP_M = 50;
// Distances are exact up to here for an origin inside the barrio: the extract
// reaches at least 1,598 m beyond it. Longer ones are reported as "more than".
export const SEARCH_LIMIT_M = 1500;
const CELL_M = 100;

export const STATUS = Object.freeze({
  OK: "OK", OUT_OF_RANGE: "OUT_OF_RANGE", OUTSIDE_AREA: "OUTSIDE_AREA",
  NOT_SNAPPED: "NOT_SNAPPED", DISCONNECTED: "DISCONNECTED",
});
export const FACILITY_CLASS = Object.freeze({ IN_BOTH: "IN_BOTH", GAP: "GAP", OUTSIDE: "OUTSIDE", NOT_EVALUABLE: "NOT_EVALUABLE" });

function fail(message) { throw new Error(`network-reach: ${message}`); }
const mm = (v) => Math.round(v * 1000) / 1000;

// ---------------------------------------------------------------- UTM 30N (GRS80), Krueger series
const A = 6378137;
const F = 1 / 298.257222101;
const K0 = 0.9996;
const LON0 = -3 * Math.PI / 180;
const FE = 500000;
const N = F / (2 - F);
const RECT = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const ALPHA = [N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3, (13 / 48) * N ** 2 - (3 / 5) * N ** 3, (61 / 240) * N ** 3];
const BETA = [N / 2 - (2 / 3) * N ** 2 + (37 / 96) * N ** 3, (1 / 48) * N ** 2 + (1 / 15) * N ** 3, (17 / 480) * N ** 3];
const DELTA = [2 * N - (2 / 3) * N ** 2 - 2 * N ** 3, (7 / 3) * N ** 2 - (8 / 5) * N ** 3, (56 / 15) * N ** 3];
const E2N = (2 * Math.sqrt(N)) / (1 + N);

export function toUtm30(lon, lat) {
  const phi = lat * Math.PI / 180;
  const dl = lon * Math.PI / 180 - LON0;
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - E2N * Math.atanh(E2N * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(dl));
  const eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
  let e = eta;
  let n = xi;
  ALPHA.forEach((a, i) => {
    const j = 2 * (i + 1);
    e += a * Math.cos(j * xi) * Math.sinh(j * eta);
    n += a * Math.sin(j * xi) * Math.cosh(j * eta);
  });
  return [FE + K0 * RECT * e, K0 * RECT * n];
}

export function fromUtm30(x, y) {
  const xi = y / (K0 * RECT);
  const eta = (x - FE) / (K0 * RECT);
  let xp = xi;
  let ep = eta;
  BETA.forEach((b, i) => {
    const j = 2 * (i + 1);
    xp -= b * Math.sin(j * xi) * Math.cosh(j * eta);
    ep -= b * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
  let phi = chi;
  DELTA.forEach((d, i) => { phi += d * Math.sin(2 * (i + 1) * chi); });
  const lon = LON0 + Math.atan2(Math.sinh(ep), Math.cos(xp));
  return [lon * 180 / Math.PI, phi * 180 / Math.PI];
}

// ---------------------------------------------------------------- coverage
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// GeoJSON Polygon or MultiPolygon, holes respected.
export function covers(geometry, lon, lat) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((rings) => inRing(lon, lat, rings[0]) && !rings.slice(1).some((hole) => inRing(lon, lat, hole)));
}

// ---------------------------------------------------------------- graph
export function prepareGraph(json) {
  if (!json || json.schema !== "network-reach-graph/1" || json.crs !== "EPSG:25830" || json.unit !== "cm") fail("unsupported graph schema");
  const n = json.nodes.length / 2;
  const m = json.edges.length / 2;
  if (!Number.isInteger(n) || !Number.isInteger(m) || !n || !m) fail("malformed graph");
  const [x0, y0] = json.origin_m;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i += 1) { x[i] = x0 + json.nodes[2 * i] / 100; y[i] = y0 + json.nodes[2 * i + 1] / 100; }
  const ea = new Int32Array(m);
  const eb = new Int32Array(m);
  const len = new Float64Array(m);
  const degree = new Int32Array(n + 1);
  for (let e = 0; e < m; e += 1) {
    const a = json.edges[2 * e];
    const b = json.edges[2 * e + 1];
    if (!(a >= 0 && a < n && b >= 0 && b < n)) fail("edge refers to a missing node");
    ea[e] = a; eb[e] = b; len[e] = Math.hypot(x[a] - x[b], y[a] - y[b]);
    degree[a] += 1; degree[b] += 1;
  }
  const start = new Int32Array(n + 1);
  for (let i = 0; i < n; i += 1) start[i + 1] = start[i] + degree[i];
  const fill = start.slice(0, n);
  const adj = new Int32Array(2 * m);
  for (let e = 0; e < m; e += 1) { adj[fill[ea[e]]++] = e; adj[fill[eb[e]]++] = e; }
  const component = new Int32Array(n).fill(-1);
  let main = 0;
  let mainSize = 0;
  const stack = [];
  for (let s = 0, c = 0; s < n; s += 1) {
    if (component[s] >= 0) continue;
    let size = 0;
    component[s] = c;
    stack.push(s);
    while (stack.length) {
      const u = stack.pop();
      size += 1;
      for (let k = start[u]; k < start[u + 1]; k += 1) {
        const e = adj[k];
        const v = ea[e] === u ? eb[e] : ea[e];
        if (component[v] < 0) { component[v] = c; stack.push(v); }
      }
    }
    if (size > mainSize) { mainSize = size; main = c; }
    c += 1;
  }
  const grid = new Map();
  for (let e = 0; e < m; e += 1) {
    const i0 = Math.floor(Math.min(x[ea[e]], x[eb[e]]) / CELL_M);
    const i1 = Math.floor(Math.max(x[ea[e]], x[eb[e]]) / CELL_M);
    const j0 = Math.floor(Math.min(y[ea[e]], y[eb[e]]) / CELL_M);
    const j1 = Math.floor(Math.max(y[ea[e]], y[eb[e]]) / CELL_M);
    for (let i = i0; i <= i1; i += 1) {
      for (let j = j0; j <= j1; j += 1) {
        const key = `${i},${j}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(e);
      }
    }
  }
  return { n, m, x, y, ea, eb, len, start, adj, component, main, mainSize, grid, osm: json.osm, areaId: json.area_id, attribution: json.attribution };
}

// Nearest segment within the radius; ties go to the lowest segment index.
export function snap(graph, px, py, radius = SNAP_RADIUS_M) {
  const { x, y, ea, eb, grid } = graph;
  const reach = Math.ceil(radius / CELL_M);
  const ci = Math.floor(px / CELL_M);
  const cj = Math.floor(py / CELL_M);
  let best = null;
  for (let i = ci - reach; i <= ci + reach; i += 1) {
    for (let j = cj - reach; j <= cj + reach; j += 1) {
      for (const e of grid.get(`${i},${j}`) || []) {
        const ax = x[ea[e]];
        const ay = y[ea[e]];
        const dx = x[eb[e]] - ax;
        const dy = y[eb[e]] - ay;
        const d2 = dx * dx + dy * dy;
        const t = d2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / d2)) : 0;
        const sx = ax + t * dx;
        const sy = ay + t * dy;
        const offset = Math.hypot(sx - px, sy - py);
        if (offset > radius) continue;
        if (!best || offset < best.offset || (offset === best.offset && e < best.edge)) best = { edge: e, t, x: sx, y: sy, offset };
      }
    }
  }
  return best;
}

export function prepareFacilities(graph, json) {
  if (!json || json.schema !== "network-reach-facilities/1" || json.area_id !== graph.areaId) fail("facilities do not match the graph");
  return json.facilities.map((f) => {
    const hit = snap(graph, f.x, f.y);
    return { id: f.id, title: f.title, x: f.x, y: f.y, hit: hit && graph.component[graph.ea[hit.edge]] === graph.main ? hit : null };
  });
}

// Binary heap of [distance, node].
function push(heap, d, node) {
  let i = heap.push([d, node]) - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p][0] <= heap[i][0]) break;
    [heap[p], heap[i]] = [heap[i], heap[p]];
    i = p;
  }
}
function pop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    for (let i = 0; ;) {
      let s = i;
      for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[s][0]) s = c;
      if (s === i) break;
      [heap[s], heap[i]] = [heap[i], heap[s]];
      i = s;
    }
  }
  return top;
}

// Distance from the clicked point to every node, connector included, up to limit.
function dijkstra(graph, hit, limit) {
  const { ea, eb, len, start, adj } = graph;
  const dist = new Float64Array(graph.n).fill(Infinity);
  const heap = [];
  const relax = (node, d) => { if (d <= limit && d < dist[node]) { dist[node] = d; push(heap, d, node); } };
  relax(ea[hit.edge], hit.offset + hit.t * len[hit.edge]);
  relax(eb[hit.edge], hit.offset + (1 - hit.t) * len[hit.edge]);
  while (heap.length) {
    const [d, u] = pop(heap);
    if (d > dist[u]) continue;
    for (let k = start[u]; k < start[u + 1]; k += 1) {
      const e = adj[k];
      relax(ea[e] === u ? eb[e] : ea[e], d + len[e]);
    }
  }
  return dist;
}

// Parameter interval [lo, hi] of a segment that lies inside a circle, or null.
function insideCircle(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const a = dx * dx + dy * dy;
  if (!a) return null;
  const fx = ax - cx;
  const fy = ay - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return null;
  const root = Math.sqrt(disc);
  const lo = Math.max(0, (-b - root) / (2 * a));
  const hi = Math.min(1, (-b + root) / (2 * a));
  return hi > lo ? [lo, hi] : null;
}

// Reach from a metric point. `pieces` are the reachable parts of segments, as
// [x1, y1, x2, y2, edge, lo, hi]: the cut in EPSG:25830, then the graph segment
// it lies on and the reached interval along that segment (0..1 from ea to eb).
// A partly reachable segment is cut where the budget ends. The last three values
// only label the cut (network-compare.js intersects two origins with them); they
// change no distance. No polygon is built: nothing is claimed about the land between.
export function computeReach(graph, facilities, px, py, maxM) {
  const hit = snap(graph, px, py);
  if (!hit) return { status: STATUS.NOT_SNAPPED };
  if (graph.component[graph.ea[hit.edge]] !== graph.main) return { status: STATUS.DISCONNECTED, snap: hit };
  const { x, y, ea, eb, len } = graph;
  const dist = dijkstra(graph, hit, SEARCH_LIMIT_M);
  const budget = maxM - hit.offset;
  const pieces = [];
  let reached = 0;
  let inCircle = 0;
  for (let e = 0; e < graph.m; e += 1) {
    const a = ea[e];
    const b = eb[e];
    const L = len[e];
    if (!L || graph.component[a] !== graph.main) continue;
    const circle = insideCircle(x[a], y[a], x[b], y[b], px, py, maxM);
    if (circle) inCircle += (circle[1] - circle[0]) * L;
    const spans = [];
    if (maxM - dist[a] > 0) spans.push([0, Math.min(1, (maxM - dist[a]) / L)]);
    if (maxM - dist[b] > 0) spans.push([Math.max(0, 1 - (maxM - dist[b]) / L), 1]);
    if (e === hit.edge && budget > 0) spans.push([Math.max(0, hit.t - budget / L), Math.min(1, hit.t + budget / L)]);
    if (!spans.length) continue;
    spans.sort((p, q) => p[0] - q[0]);
    let [lo, hi] = spans[0];
    const emit = () => {
      reached += (hi - lo) * L;
      pieces.push([x[a] + (x[b] - x[a]) * lo, y[a] + (y[b] - y[a]) * lo, x[a] + (x[b] - x[a]) * hi, y[a] + (y[b] - y[a]) * hi, e, lo, hi]);
    };
    for (const [from, to] of spans.slice(1)) {
      if (from <= hi) hi = Math.max(hi, to);
      else { emit(); lo = from; hi = to; }
    }
    emit();
  }
  const listed = facilities.map((f) => {
    const straight = mm(Math.hypot(f.x - px, f.y - py));
    let network = null;
    if (f.hit) {
      const { edge, t, offset } = f.hit;
      let d = Math.min(dist[ea[edge]] + t * len[edge], dist[eb[edge]] + (1 - t) * len[edge]);
      if (edge === hit.edge) d = Math.min(d, hit.offset + Math.abs(t - hit.t) * len[edge]);
      d += offset;
      if (d <= SEARCH_LIMIT_M) network = mm(d);
    }
    let cls = FACILITY_CLASS.OUTSIDE;
    if (network !== null && network <= maxM) cls = FACILITY_CLASS.IN_BOTH;
    else if (straight <= maxM) cls = f.hit ? FACILITY_CLASS.GAP : FACILITY_CLASS.NOT_EVALUABLE;
    return { id: f.id, title: f.title, x: f.x, y: f.y, straight_m: straight, network_m: network, evaluable: Boolean(f.hit), class: cls };
  }).sort((p, q) => p.straight_m - q.straight_m || String(p.id).localeCompare(String(q.id)));
  const count = (cls) => listed.filter((f) => f.class === cls).length;
  return {
    status: STATUS.OK,
    snap: hit,
    pieces,
    distances: dist,
    facilities: listed,
    summary: {
      max_m: maxM,
      snap_offset_m: mm(hit.offset),
      reached_length_m: Math.round(reached),
      network_length_in_circle_m: Math.round(inCircle),
      reached_share_of_circle_pct: inCircle ? Math.round((reached / inCircle) * 1000) / 10 : null,
      facilities_by_straight_line: listed.filter((f) => f.straight_m <= maxM).length,
      facilities_by_network: count(FACILITY_CLASS.IN_BOTH),
      facilities_gap: count(FACILITY_CLASS.GAP),
      facilities_not_evaluable: count(FACILITY_CLASS.NOT_EVALUABLE),
    },
  };
}

// Owner decision 2026-11-30 (T04, docs/NETWORK_REACH_V1.md §5): the band shown to a
// reader is measured over the attachments that are nearly tied with the engine's
// (within 1 m of it), and is only worth reporting above 5 m. Measured on the 2 651
// portals of the pilot: a band over 5 m in 2.2 % of them; the full 30 m radius would
// flag 76.5 %, which is a pessimistic bound, not the uncertainty of the figure.
export const SENSITIVITY_TOLERANCE_M = 1;
export const SENSITIVITY_REPORT_THRESHOLD_M = 5;

// ---------------------------------------------------------------- snap sensitivity
// Every segment of the main component within the snap radius, as the hit that
// snap() would return if that segment were the nearest one. Sorted by offset, then
// segment index, so the first one is exactly snap()'s choice.
export function snapCandidates(graph, px, py, radius = SNAP_RADIUS_M) {
  const { x, y, ea, eb, grid } = graph;
  const reach = Math.ceil(radius / CELL_M);
  const ci = Math.floor(px / CELL_M);
  const cj = Math.floor(py / CELL_M);
  const seen = new Set();
  const out = [];
  for (let i = ci - reach; i <= ci + reach; i += 1) {
    for (let j = cj - reach; j <= cj + reach; j += 1) {
      for (const e of grid.get(`${i},${j}`) || []) {
        if (seen.has(e)) continue;
        seen.add(e);
        const ax = x[ea[e]];
        const ay = y[ea[e]];
        const dx = x[eb[e]] - ax;
        const dy = y[eb[e]] - ay;
        const d2 = dx * dx + dy * dy;
        const t = d2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / d2)) : 0;
        const sx = ax + t * dx;
        const sy = ay + t * dy;
        const offset = Math.hypot(sx - px, sy - py);
        if (offset <= radius) out.push({ edge: e, t, x: sx, y: sy, offset });
      }
    }
  }
  return out.sort((p, q) => p.offset - q.offset || p.edge - q.edge);
}

// Network distance from an origin hit to every facility, with the same formula as
// computeReach (connector at both ends; same-segment shortcut). null = beyond
// SEARCH_LIMIT_M or facility not evaluable.
function facilityDistances(graph, facilities, hit) {
  const { ea, eb, len } = graph;
  const dist = dijkstra(graph, hit, SEARCH_LIMIT_M);
  return facilities.map((f) => {
    if (!f.hit) return null;
    const { edge, t, offset } = f.hit;
    let d = Math.min(dist[ea[edge]] + t * len[edge], dist[eb[edge]] + (1 - t) * len[edge]);
    if (edge === hit.edge) d = Math.min(d, hit.offset + Math.abs(t - hit.t) * len[edge]);
    d += offset;
    return d <= SEARCH_LIMIT_M ? mm(d) : null;
  });
}

const range = (values) => {
  const known = values.filter((v) => v !== null);
  return {
    min_m: known.length ? Math.min(...known) : null,
    // null when some candidate leaves the value beyond SEARCH_LIMIT_M ("more than").
    max_m: known.length === values.length ? Math.max(...values) : null,
  };
};

// Snap sensitivity of a reach result (docs/NETWORK_REACH_V1.md §5). The engine
// attaches the origin to the nearest segment only; here the same distances are
// recomputed as if the origin were attached to each other segment of the main
// component within the snap radius (optionally only those whose offset is within
// `toleranceM` of the nearest). Returns the engine's value and the [min, max]
// across candidates. It never changes computeReach: the first candidate IS the
// engine's snap, so `value` equals what computeReach reports. Abstains exactly
// where the engine abstains; facility snaps are held fixed.
export function snapSensitivity(graph, facilities, px, py, maxM, { radius = SNAP_RADIUS_M, toleranceM = Infinity } = {}) {
  const hit = snap(graph, px, py, radius);
  if (!hit) return { status: STATUS.NOT_SNAPPED };
  if (graph.component[graph.ea[hit.edge]] !== graph.main) return { status: STATUS.DISCONNECTED };
  const all = snapCandidates(graph, px, py, radius);
  const main = all.filter((c) => graph.component[graph.ea[c.edge]] === graph.main);
  const used = main.filter((c) => c.offset <= hit.offset + toleranceM);
  const perCandidate = used.map((c) => facilityDistances(graph, facilities, c));
  const nearestOf = (row) => { const known = row.filter((d) => d !== null); return known.length ? Math.min(...known) : null; };
  const countOf = (row) => row.filter((d) => d !== null && d <= maxM).length;
  const nearest = perCandidate.map(nearestOf);
  const counts = perCandidate.map(countOf);
  const nearestRange = range(nearest);
  return {
    status: STATUS.OK,
    max_m: maxM,
    candidates: used.length,
    candidates_disconnected: all.length - main.length,
    offset_m: { engine: mm(hit.offset), max: mm(Math.max(...used.map((c) => c.offset))) },
    nearest_facility: {
      value_m: nearest[0],
      ...nearestRange,
      band_m: nearestRange.min_m !== null && nearestRange.max_m !== null ? mm(nearestRange.max_m - nearestRange.min_m) : null,
    },
    facilities_by_network: { value: counts[0], min: Math.min(...counts), max: Math.max(...counts) },
    facilities: facilities.map((f, i) => ({ id: f.id, value_m: perCandidate[0][i], ...range(perCandidate.map((row) => row[i])) })),
  };
}

// The covered entry point: abstains outside the barrio or the distance range.
// Coordinates are rounded to 7 decimals first, so an exported query reproduces.
export function reachFrom({ graph, facilities, area }, lon, lat, maxM) {
  const query = { lon: Math.round(lon * 1e7) / 1e7, lat: Math.round(lat * 1e7) / 1e7, max_m: maxM };
  if (!(Number.isInteger(maxM) && maxM >= REACH_MIN_M && maxM <= REACH_MAX_M && maxM % REACH_STEP_M === 0)) return { status: STATUS.OUT_OF_RANGE, query };
  if (!covers(area.geometry, query.lon, query.lat)) return { status: STATUS.OUTSIDE_AREA, query };
  const [px, py] = toUtm30(query.lon, query.lat);
  return { ...computeReach(graph, facilities, px, py, maxM), query, point: [px, py] };
}

// ---------------------------------------------------------------- evidence
const METHOD = Object.freeze([
  "Undirected OSM walking graph (street centrelines and pedestrian ways), segment lengths in EPSG:25830.",
  "The point and each facility are projected onto the nearest segment within 30 m; both straight connectors count as walking distance.",
  "Single-source shortest paths (Dijkstra); a segment partly within the distance is cut where the distance ends.",
  "Straight line: planar distance from the selected point to each facility's published coordinate.",
]);
export const LIMITS = Object.freeze([
  "Modelled network distance, not a travel time, a verified route or an observed walk.",
  "Facility locations are published representative coordinates, not verified entrances.",
  "OpenStreetMap completeness is not audited; slopes, comfort, opening hours and step-free access are not modelled.",
  "Reachable segments are lines on the mapped network; no reachable area or polygon is claimed.",
  "Only basic sports facilities (IDB 200215); nothing is said about people or population.",
]);

export function buildReachDossier({ result, graph, fingerprints, sources, exportedAt, url = null, deploymentCommit = null }) {
  if (!result || result.status !== STATUS.OK) fail("only a computed reach can be exported");
  if (typeof exportedAt !== "string" || !exportedAt) fail("exportedAt required");
  return JSON.parse(JSON.stringify({
    schema: DOSSIER_SCHEMA,
    model_version: MODEL_VERSION,
    publication_status: "LOCAL_ONLY",
    exported_at: exportedAt,
    url,
    deployment_commit: deploymentCommit,
    area_id: graph.areaId,
    query: result.query,
    summary: result.summary,
    reached_pieces: result.pieces.length,
    facilities: result.facilities.filter((f) => f.class !== FACILITY_CLASS.OUTSIDE)
      .map(({ id, title, straight_m, network_m, class: cls }) => ({ id, title, straight_m, network_m, class: cls })),
    data: {
      graph_sha256: fingerprints.graph,
      facilities_sha256: fingerprints.facilities,
      osm: graph.osm,
      municipal: sources,
    },
    method: METHOD,
    limits: LIMITS,
    attribution: [graph.attribution, "Instalaciones deportivas (c) Ayuntamiento de Madrid, CC BY 4.0"],
  }));
}

// Re-derives the dossier from the same files: same fingerprints, same figures.
export function verifyReachDossier(dossier, context) {
  if (!dossier || dossier.schema !== DOSSIER_SCHEMA) return { ok: false, problems: ["unsupported dossier schema"] };
  const problems = [];
  if (dossier.data.graph_sha256 !== context.fingerprints.graph) problems.push("graph fingerprint differs");
  if (dossier.data.facilities_sha256 !== context.fingerprints.facilities) problems.push("facilities fingerprint differs");
  if (!problems.length) {
    const result = reachFrom(context, dossier.query.lon, dossier.query.lat, dossier.query.max_m);
    if (result.status !== STATUS.OK) problems.push(`query now abstains: ${result.status}`);
    else {
      const again = buildReachDossier({ result, graph: context.graph, fingerprints: context.fingerprints, sources: context.sources, exportedAt: dossier.exported_at });
      for (const key of ["summary", "reached_pieces", "facilities"]) {
        if (JSON.stringify(again[key]) !== JSON.stringify(dossier[key])) problems.push(`${key} differs`);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

// The decided reading for a reader (T04): the band over nearly-tied attachments, and
// whether it is wide enough to be worth saying. No DOM and no wording here; the view
// decides how to word it. `band_m: null` means an end beyond SEARCH_LIMIT_M ("more
// than 1500 m"), which is always worth reporting.
export function reachBand(graph, facilities, px, py, maxM, { toleranceM = SENSITIVITY_TOLERANCE_M, thresholdM = SENSITIVITY_REPORT_THRESHOLD_M } = {}) {
  const sensitivity = snapSensitivity(graph, facilities, px, py, maxM, { toleranceM });
  if (sensitivity.status !== STATUS.OK) return { status: sensitivity.status };
  const { value_m, min_m, max_m, band_m } = sensitivity.nearest_facility;
  const unknownEnd = min_m !== null && max_m === null;
  return {
    status: STATUS.OK,
    tolerance_m: toleranceM,
    threshold_m: thresholdM,
    candidates: sensitivity.candidates,
    snap_offset_m: sensitivity.offset_m.engine,
    nearest_facility: { value_m, min_m, max_m, band_m },
    facilities_by_network: sensitivity.facilities_by_network,
    report: unknownEnd || (band_m !== null && band_m > thresholdM),
  };
}
