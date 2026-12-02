import {
  covers, fromUtm30, prepareFacilities, prepareGraph, reachFrom, snap, toUtm30,
} from "../js/network-reach.js";

export const THRESHOLDS = Object.freeze([300, 500, 800]);
export const HORIZON = THRESHOLDS.at(-1);
const rounded = (n, precision) => Math.round(n * precision) / precision || 0;
const metres = (n) => rounded(n, 1000);
const coordKey = (x, y) => [x, y].join(",");
export function canonicalPoint(point) {
  if (!Number.isFinite(point?.lon) || Math.abs(point.lon) > 180
    || !Number.isFinite(point?.lat) || Math.abs(point.lat) >= 90) return null;
  return { lon: rounded(point.lon, 1e7), lat: rounded(point.lat, 1e7) };
}

function summarise(facilities) {
  const within = facilities.map((f) => f.network_m).filter((d) => d !== null && d <= HORIZON);
  return {
    nearest: within.length ? Math.min(...within) : null,
    nearestStatus: within.length ? "EXACT" : "CENSORED",
    counts: THRESHOLDS.map((threshold) => within.filter((d) => d <= threshold).length),
  };
}

// The P2 adapter's coverage, component, deduplication and 800 m censorship
// rules. This browser entry point reads distances from the same Reach engine.
export function createWorkspaceModel({ baseline, graphDocument, facilityDocument, area }) {
  if (!["PUBLIC_BETA", "SYNTHETIC_TEST"].includes(baseline.data_kind) || baseline.scope !== "BARRIO:113"
    || baseline.certified_horizon_m !== HORIZON || typeof baseline.id !== "string" || !baseline.id
    || graphDocument.area_id !== baseline.scope || facilityDocument.area_id !== baseline.scope
    || facilityDocument.crs !== "EPSG:25830" || facilityDocument.category !== "IDB_200215"
    || area?.properties?.official_id !== "113" || !area.geometry) {
    throw new Error("Incompatible baseline");
  }
  const graph = prepareGraph(graphDocument);
  const scope = { geometry: structuredClone(area.geometry) };
  const facilities = prepareFacilities(graph, facilityDocument);
  const observed = facilities.map(({ id, title, x, y }) => {
    const [lon, lat] = fromUtm30(x, y);
    return Object.freeze({ id, title, lon, lat });
  });
  const pointKeys = new Set(facilities.map(({ x, y }) => coordKey(x, y)));
  if (pointKeys.size !== facilities.length || new Set(facilities.map((f) => f.id)).size !== facilities.length) {
    throw new Error("Duplicate observed points in baseline");
  }
  const context = { graph, area: scope, facilities };
  const hasEligible = facilities.some((f) => f.hit);

  function locate(point, role) {
    if (!point) return { status: "NOT_SET", point: null };
    const position = canonicalPoint(point);
    if (!position) return { status: "INVALID_POINT", point: null };
    if (!covers(scope.geometry, position.lon, position.lat)) return { status: "OUTSIDE_AREA", point: position };
    const destination = role === "destination";
    const metric = toUtm30(position.lon, position.lat);
    const [x, y] = destination ? metric.map((v) => rounded(v, 100)) : metric;
    const duplicate = destination && pointKeys.has(coordKey(x, y));
    const hit = snap(graph, x, y);
    const status = duplicate ? "DUPLICATE_ACCESS_POINT" : !hit ? "NOT_SNAPPED"
      : graph.component[graph.ea[hit.edge]] === graph.main ? "OK" : "DISCONNECTED";
    const [lon, lat] = hit ? fromUtm30(hit.x, hit.y) : [];
    const snapPoint = canonicalPoint({ lon, lat });
    return { point: position, status, x, y, hit, snapPoint };
  }

  function evaluate(originPoint, destinationPoint) {
    const origin = locate(originPoint, "origin");
    const destination = locate(destinationPoint, "destination");
    const geometry = { origin, destination };
    if (origin.status !== "OK") return { ...geometry, status: "ORIGIN_UNAVAILABLE" };
    if (!hasEligible) return { ...geometry, status: "BASELINE_UNAVAILABLE" };

    const a = reachFrom(context, origin.point.lon, origin.point.lat, HORIZON);
    if (a.status !== "OK") return { ...geometry, status: "ORIGIN_UNAVAILABLE" };
    const A = summarise(a.facilities);
    let b = a;
    if (destination.status === "OK") {
      const { x, y, hit } = destination;
      const patch = { id: "hypothetical:add-facility", x, y, hit };
      b = reachFrom({ ...context, facilities: [...facilities, patch] }, origin.point.lon, origin.point.lat, HORIZON);
      if (b.status !== "OK") return { ...geometry, status: "DESTINATION_UNAVAILABLE", A };
    } else if (!["NOT_SET", "DUPLICATE_ACCESS_POINT"].includes(destination.status)) {
      return { ...geometry, status: "DESTINATION_UNAVAILABLE", A };
    }
    const B = summarise(b.facilities);
    const differences = {
      saving: A.nearest !== null && B.nearest !== null ? metres(A.nearest - B.nearest) : null,
      counts: A.counts.map((n, i) => B.counts[i] - n),
    };
    return { ...geometry, status: "OK", A, B, differences };
  }

  // A single, stable context layer for both states. This clips the displayed
  // basemap to a bounding box, never the network supplied to the engine.
  function backdrop(bounds) {
    const [minX, minY, maxX, maxY] = bounds;
    const nodes = new Map();
    const latlon = (index) => {
      if (!nodes.has(index)) nodes.set(index, fromUtm30(graph.x[index], graph.y[index]).reverse());
      return nodes.get(index);
    };
    const lines = [];
    for (let i = 0; i < graph.m; i += 1) {
      const a = graph.ea[i];
      const b = graph.eb[i];
      if (Math.max(graph.x[a], graph.x[b]) < minX || Math.min(graph.x[a], graph.x[b]) > maxX
        || Math.max(graph.y[a], graph.y[b]) < minY || Math.min(graph.y[a], graph.y[b]) > maxY) continue;
      lines.push([latlon(a), latlon(b)]);
    }
    return lines;
  }

  return Object.freeze({ evaluate, observed: Object.freeze(observed), backdrop });
}
