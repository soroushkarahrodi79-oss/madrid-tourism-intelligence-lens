import { createHash } from "node:crypto";
import {
  covers, LIMITS, MODEL_VERSION, prepareFacilities, prepareGraph, reachFrom,
  REACH_MAX_M, REACH_MIN_M, REACH_STEP_M, SEARCH_LIMIT_M, SNAP_RADIUS_M,
  snap, STATUS, toUtm30,
} from "../../js/network-reach.js";

const SCENARIO_SCHEMA = "urban-what-if-scenario/1";
const RESULT_SCHEMA = "urban-what-if-evaluation/1";
const DATA_KIND = "SYNTHETIC_TEST";
const AREA_ID = "SYNTHETIC:113";
const CATEGORY = "IDB_200215";
const HYPOTHETICAL_ID = "hypothetical:1";
const ASSUMPTIONS = Object.freeze([
  "A and B use one origin, one network, the same observed points and identical routing rules.",
  "The addition models a representative access point with an assumed straight snap connector.",
]);
const LIMITATIONS = Object.freeze([
  ...LIMITS,
  "The destination inventory and coverage assurance are synthetic in this prototype.",
  "Opportunity counts cover evaluable access points only and say nothing about capacity, quality or use.",
  "The model difference establishes neither project feasibility nor a causal or future outcome.",
]);

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const round = (n, scale) => (Math.round(n * scale) || 0) / scale;
const pointKey = (x, y) => `${round(x, 100)},${round(y, 100)}`;
const isThreshold = (n) => Number.isInteger(n) && n >= REACH_MIN_M && n <= REACH_MAX_M && n % REACH_STEP_M === 0;
const exactFields = (value, fields) => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every((key) => Object.hasOwn(value, key));
const validPosition = (lon, lat) => Number.isFinite(lon) && Math.abs(lon) <= 180
  && Number.isFinite(lat) && Math.abs(lat) < 90;
const validPoint = (value) => exactFields(value, ["lon", "lat"]) && validPosition(value.lon, value.lat);
const canonicalPoint = ({ lon, lat }) => Object.freeze({ lon: round(lon, 1e7), lat: round(lat, 1e7) });

function validGeometry(geometry) {
  if (!Array.isArray(geometry?.coordinates)) return false;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return ["Polygon", "MultiPolygon"].includes(geometry.type) && polygons.length > 0
    && polygons.every((rings) => Array.isArray(rings) && rings.length > 0
      && rings.every((ring) => Array.isArray(ring) && ring.length >= 4
        && ring.every((p) => Array.isArray(p) && p.length === 2 && validPosition(...p))
        && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]));
}

function summarise(result, horizon, thresholds) {
  const distances = result.facilities
    .map((facility) => facility.network_m)
    .filter((distance) => distance !== null && distance <= horizon);
  return {
    nearest: distances.length
      ? { status: "EXACT", distance_m: Math.min(...distances) }
      : { status: "BEYOND_CERTIFIED_HORIZON", distance_m: null },
    opportunities: thresholds.map((threshold_m) => ({
      threshold_m, reachable_points: distances.filter((distance) => distance <= threshold_m).length,
    })),
  };
}

// P1 accepts only controlled synthetic fixtures. A future adapter must attest
// real source identity and coverage before reusing this evaluation contract.
export function createAccessibilityLab({ graphData, facilityData, geometry, certifiedHorizonM, dataVersion }) {
  if (graphData?.data_kind !== DATA_KIND || facilityData?.data_kind !== DATA_KIND
    || graphData.area_id !== AREA_ID || facilityData.area_id !== AREA_ID
    || facilityData.category !== CATEGORY || facilityData.crs !== "EPSG:25830" || !validGeometry(geometry)
    || !isThreshold(certifiedHorizonM) || typeof dataVersion !== "string" || !dataVersion.trim()) {
    throw new TypeError("Invalid synthetic baseline metadata");
  }
  const ids = new Set();
  const observedPoints = new Set();
  if (!Array.isArray(facilityData.facilities)) throw new TypeError("Missing synthetic destination inventory");
  for (const { id, x, y } of facilityData.facilities) {
    const key = pointKey(x, y);
    if (typeof id !== "string" || !id.trim() || id.startsWith("hypothetical:") || ids.has(id)
      || !Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0
      || x !== round(x, 100) || y !== round(y, 100) || observedPoints.has(key)) {
      throw new TypeError("Invalid or duplicate synthetic access point");
    }
    ids.add(id);
    observedPoints.add(key);
  }
  const scope = Object.freeze({ area_id: AREA_ID, category: CATEGORY, pilot_area_id: "BARRIO:113" });
  const fingerprints = Object.freeze({
    graph: digest(graphData), facilities: digest(facilityData), boundary: digest(geometry),
  });
  const baseline = Object.freeze({
    id: `sha256:${digest([DATA_KIND, scope, dataVersion, MODEL_VERSION, certifiedHorizonM, fingerprints])}`,
    scope, data_version: dataVersion, fingerprints,
  });
  const graph = prepareGraph(graphData);
  const facilities = prepareFacilities(graph, facilityData);
  const area = { geometry: structuredClone(geometry) };
  const observedEligible = facilities.filter((facility) => facility.hit).length;
  const evidence = Object.freeze({
    schema: RESULT_SCHEMA, evidence_type: "HYPOTHETICAL_MODEL_COMPARISON",
    data_kind: DATA_KIND, publication_status: "RESEARCH_ONLY", model_version: MODEL_VERSION,
    baseline, scope, units: Object.freeze({ distance: "m", opportunity: "access_point" }),
    parameters: Object.freeze({
      snap_radius_m: SNAP_RADIUS_M, engine_search_limit_m: SEARCH_LIMIT_M, certified_horizon_m: certifiedHorizonM,
    }),
    assumptions: ASSUMPTIONS, limitations: LIMITATIONS,
  });

  function invalidReason(scenario) {
    if (!exactFields(scenario, ["schema", "baseline_id", "origin", "thresholds_m", "operation"])
      || scenario.schema !== SCENARIO_SCHEMA || !validPoint(scenario.origin)) return "INVALID_SCENARIO";
    if (scenario.baseline_id !== baseline.id) return "BASELINE_MISMATCH";
    if (!Array.isArray(scenario.thresholds_m) || !scenario.thresholds_m.length
      || ![...scenario.thresholds_m].every((n) => isThreshold(n) && n <= certifiedHorizonM)
      || new Set(scenario.thresholds_m).size !== scenario.thresholds_m.length) return "INVALID_THRESHOLDS";
    const op = scenario.operation;
    if (op !== null && (!exactFields(op, ["type", "point"]) || op.type !== "ADD_FACILITY" || !validPoint(op.point))) {
      return "INVALID_OPERATION";
    }
    return null;
  }

  function canonical(scenario) {
    return Object.freeze({
      schema: SCENARIO_SCHEMA, baseline_id: baseline.id, origin: canonicalPoint(scenario.origin),
      thresholds_m: Object.freeze([...scenario.thresholds_m].sort((a, b) => a - b)),
      operation: scenario.operation && Object.freeze({
        type: "ADD_FACILITY", point: canonicalPoint(scenario.operation.point),
      }),
    });
  }

  function createScenario(config) {
    if (!exactFields(config, ["origin", "thresholds_m"]) && !exactFields(config, ["origin", "thresholds_m", "operation"])) {
      throw new TypeError("INVALID_SCENARIO");
    }
    const { origin, thresholds_m, operation = null } = config;
    const scenario = { schema: SCENARIO_SCHEMA, baseline_id: baseline.id, origin, thresholds_m, operation };
    const reason = invalidReason(scenario);
    if (reason) throw new TypeError(reason);
    return canonical(scenario);
  }

  function evaluate(input) {
    const abstain = (reason, details = {}) => ({ ...evidence, status: "ABSTAIN", reason, ...details });
    const invalid = invalidReason(input);
    if (invalid) return abstain(invalid);
    const scenario = canonical(input);
    const { lon, lat } = scenario.origin;
    const thresholds = scenario.thresholds_m;
    const maxM = thresholds.at(-1);
    const a = reachFrom({ graph, facilities, area }, lon, lat, maxM);
    if (a.status !== STATUS.OK) return abstain("ORIGIN_NOT_EVALUABLE", { scenario, engine_status: a.status });
    if (!observedEligible) return abstain("NO_EVALUABLE_BASELINE_DESTINATIONS", { scenario });

    let b = a;
    let operation_status = "NONE";
    let hypotheticalSnapOffsetM = null;
    if (scenario.operation) {
      const { lon: addLon, lat: addLat } = scenario.operation.point;
      if (!covers(area.geometry, addLon, addLat)) return abstain("INTERVENTION_OUTSIDE_AREA", { scenario });
      const [x, y] = toUtm30(addLon, addLat).map((value) => round(value, 100));
      if (observedPoints.has(pointKey(x, y))) {
        operation_status = "DUPLICATE_ACCESS_POINT";
      } else {
        const hit = snap(graph, x, y);
        if (!hit || graph.component[graph.ea[hit.edge]] !== graph.main) {
          return abstain("INTERVENTION_NOT_EVALUABLE", {
            scenario, engine_status: hit ? STATUS.DISCONNECTED : STATUS.NOT_SNAPPED,
          });
        }
        b = reachFrom({ graph, facilities: [...facilities, { id: HYPOTHETICAL_ID, x, y, hit }], area }, lon, lat, maxM);
        if (b.status !== STATUS.OK) return abstain("ENGINE_CONTRACT_MISMATCH", { scenario, engine_status: b.status });
        operation_status = "APPLIED";
        hypotheticalSnapOffsetM = round(hit.offset, 1000);
      }
    }
    const A = summarise(a, certifiedHorizonM, thresholds);
    const B = summarise(b, certifiedHorizonM, thresholds);
    const aDistance = A.nearest.distance_m;
    const bDistance = B.nearest.distance_m;
    return {
      ...evidence, status: "OK", scenario, operation_status,
      diagnostics: {
        observed_inventory_points: facilities.length, observed_evaluable_points: observedEligible,
        observed_not_evaluable_points: facilities.length - observedEligible,
        origin_snap_offset_m: a.summary.snap_offset_m, hypothetical_snap_offset_m: hypotheticalSnapOffsetM,
      },
      A, B,
      differences: {
        distance_saved_m: aDistance !== null && bDistance !== null ? round(aDistance - bDistance, 1000) : null,
        opportunities: A.opportunities.map(({ threshold_m, reachable_points }, index) => ({
          threshold_m, change_points: B.opportunities[index].reachable_points - reachable_points,
        })),
      },
    };
  }

  return Object.freeze({ baseline, createScenario, evaluate });
}
