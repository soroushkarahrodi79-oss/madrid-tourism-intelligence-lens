import assert from "node:assert/strict";
import test from "node:test";
import { fromUtm30, prepareFacilities, prepareGraph, reachFrom } from "../../js/network-reach.js";
import { createAccessibilityLab } from "./accessibility-intervention.mjs";

// Invented straight segments and access points. The geographic origin projects
// within 0.4 mm of the segment endpoint, yielding the integers below at engine precision.
const origin = { lon: -3.730904, lat: 40.389096 };
const x0 = 437965.54;
const y0 = 4471200.92;
const thresholds_m = [300, 500, 800];
const world = (dx, dy) => fromUtm30(x0 + dx, y0 + dy);
const point = (dx, dy) => {
  const [lon, lat] = world(dx, dy);
  return { lon, lat };
};
const add = (dx, dy) => ({ type: "ADD_FACILITY", point: point(dx, dy) });
const destination = (id, dx, dy) => ({ id, title: id, x: x0 + dx, y: y0 + dy });
const counts = (state) => state.opportunities.map((row) => row.reachable_points);
const deltas = (result) => result.differences.opportunities.map((row) => row.change_points);

function fixture() {
  const identity = { data_kind: "SYNTHETIC_TEST", area_id: "SYNTHETIC:113", crs: "EPSG:25830" };
  return {
    graphData: {
      ...identity, schema: "network-reach-graph/1", unit: "cm", origin_m: [x0, y0],
      nodes: [0, 0, 100000, 0, 10000, 0, 5000, 12000, 10000, 12000],
      edges: [0, 2, 2, 1, 3, 4],
    },
    facilityData: {
      ...identity, schema: "network-reach-facilities/1", category: "IDB_200215",
      facilities: [
        destination("one", 295, 5), destination("two", 495, 5), destination("three", 795, 5),
        destination("off-network", 50, 80), destination("other-component", 75, 120),
      ],
    },
    geometry: {
      type: "Polygon",
      coordinates: [[world(-200, -300), world(1200, -300), world(1200, 300), world(-200, 300), world(-200, -300)]],
    },
    certifiedHorizonM: 800, dataVersion: "straight-line-fixture/1",
  };
}

test("A and B use one origin and Network Reach, with both connectors and inclusive thresholds", () => {
  const data = fixture();
  const lab = createAccessibilityLab(data);
  const scenario = lab.createScenario({ origin, thresholds_m, operation: add(190, 10) });
  const result = lab.evaluate(scenario);
  assert.equal(result.status, "OK");
  assert.equal(result.operation_status, "APPLIED");
  assert.equal(result.baseline.id, scenario.baseline_id);
  assert.equal(result.publication_status, "RESEARCH_ONLY");
  assert.equal(result.A.nearest.distance_m, 300);
  assert.equal(result.B.nearest.distance_m, 200);
  assert.equal(result.differences.distance_saved_m, 100);
  assert.deepEqual(counts(result.A), [1, 2, 3]);
  assert.deepEqual(counts(result.B), [2, 3, 4]);
  assert.deepEqual(deltas(result), [1, 1, 1]);
  assert.equal(result.diagnostics.observed_inventory_points, 5);
  assert.equal(result.diagnostics.observed_not_evaluable_points, 2);
  assert.equal(result.diagnostics.hypothetical_snap_offset_m, 10);
  const graph = prepareGraph(data.graphData);
  const facilities = prepareFacilities(graph, data.facilityData);
  thresholds_m.forEach((threshold, i) => {
    const direct = reachFrom({ graph, facilities, area: { geometry: data.geometry } }, origin.lon, origin.lat, threshold);
    assert.equal(result.A.opportunities[i].reachable_points, direct.summary.facilities_by_network);
  });
  const oneBelow = lab.evaluate(lab.createScenario({ origin, thresholds_m: [250, 450, 750] }));
  assert.deepEqual(counts(oneBelow.A), [0, 1, 2]);
  const offSegment = lab.evaluate(lab.createScenario({ origin: point(0, 10), thresholds_m }));
  assert.ok(Math.abs(offSegment.A.nearest.distance_m - 310) < 0.01);
  assert.deepEqual(counts(offSegment.A), [0, 1, 2]);
});

test("an empty or withdrawn operation restores A and preserves input and scenario isolation", () => {
  const data = fixture();
  const original = structuredClone(data);
  const lab = createAccessibilityLab(data);
  const empty = lab.createScenario({ origin, thresholds_m });
  const operation = add(190, 10);
  const active = lab.createScenario({ origin, thresholds_m, operation });
  const another = lab.createScenario({ origin, thresholds_m, operation: add(700, 10) });
  const result = lab.evaluate(active);
  assert.deepEqual(lab.evaluate(JSON.parse(JSON.stringify(active))), result);
  assert.notDeepEqual(lab.evaluate(another).B, result.B);
  assert.deepEqual(data, original);
  assert.deepEqual(lab.evaluate(lab.createScenario({ origin: active.origin, thresholds_m: active.thresholds_m, operation: null })), lab.evaluate(empty));
  assert.deepEqual(lab.evaluate(empty).A, lab.evaluate(empty).B);
  assert.deepEqual(deltas(lab.evaluate(empty)), [0, 0, 0]);
  operation.point.lon = 0;
  data.facilityData.facilities.length = 0;
  data.geometry.coordinates.length = 0;
  data.graphData.edges.length = 0;
  result.B.nearest.distance_m = 0;
  assert.equal(lab.evaluate(active).B.nearest.distance_m, 200);
  assert.notEqual(active.thresholds_m, another.thresholds_m);
  assert.equal(Object.isFrozen(active.operation.point), true);
});

test("only identical canonical coordinates deduplicate, even if two points snap to the same segment location", () => {
  const lab = createAccessibilityLab(fixture());
  const duplicate = lab.evaluate(lab.createScenario({ origin, thresholds_m, operation: add(295, 5) }));
  assert.equal(duplicate.operation_status, "DUPLICATE_ACCESS_POINT");
  assert.deepEqual(duplicate.A, duplicate.B);
  assert.deepEqual(deltas(duplicate), [0, 0, 0]);
  const distinct = lab.evaluate(lab.createScenario({ origin, thresholds_m, operation: add(295, 15) }));
  assert.equal(distinct.operation_status, "APPLIED");
  assert.deepEqual(deltas(distinct), [0, 1, 1]);
});

test("censored nearest distance is distinct from a measured zero opportunities or an abstention", () => {
  const data = fixture();
  data.facilityData.facilities = [destination("beyond-inventory-horizon", 850, 5)];
  const lab = createAccessibilityLab(data);
  const result = lab.evaluate(lab.createScenario({ origin, thresholds_m, operation: add(190, 10) }));
  assert.equal(result.status, "OK");
  assert.deepEqual(result.A.nearest, { status: "BEYOND_CERTIFIED_HORIZON", distance_m: null });
  assert.deepEqual(counts(result.A), [0, 0, 0]);
  assert.equal(result.B.nearest.distance_m, 200);
  assert.equal(result.differences.distance_saved_m, null);
  data.facilityData.facilities = [destination("unknown", 50, 80)];
  const emptyLab = createAccessibilityLab(data);
  const abstained = emptyLab.evaluate(emptyLab.createScenario({ origin, thresholds_m, operation: add(190, 10) }));
  assert.equal(abstained.reason, "NO_EVALUABLE_BASELINE_DESTINATIONS");
  assert.equal(Object.hasOwn(abstained, "differences"), false);
});

test("origins and interventions outside coverage, off network or disconnected abstain without metrics", () => {
  const lab = createAccessibilityLab(fixture());
  for (const [location, reason, engine] of [
    [point(250, 600), "OUTSIDE_AREA", undefined],
    [point(250, 200), "NOT_SNAPPED", "NOT_SNAPPED"],
    [point(65, 120), "DISCONNECTED", "DISCONNECTED"],
  ]) {
    const a = lab.evaluate(lab.createScenario({ origin: location, thresholds_m }));
    assert.equal(a.reason, "ORIGIN_NOT_EVALUABLE");
    assert.equal(a.engine_status, reason);
    const b = lab.evaluate(lab.createScenario({ origin, thresholds_m, operation: { type: "ADD_FACILITY", point: location } }));
    assert.equal(b.reason, engine ? "INTERVENTION_NOT_EVALUABLE" : "INTERVENTION_OUTSIDE_AREA");
    assert.equal(b.engine_status, engine);
    for (const result of [a, b]) {
      assert.equal(result.status, "ABSTAIN");
      assert.equal(Object.hasOwn(result, "A"), false);
      assert.equal(Object.hasOwn(result, "B"), false);
      assert.equal(Object.hasOwn(result, "differences"), false);
    }
  }
});

test("rejects mismatched baselines, malformed patches, and unsupported numerical inputs", () => {
  const lab = createAccessibilityLab(fixture());
  const scenario = lab.createScenario({ origin, thresholds_m: [800, 300, 500] });
  assert.deepEqual(scenario.thresholds_m, thresholds_m);
  const changed = fixture();
  changed.facilityData.facilities.pop();
  const other = createAccessibilityLab(changed);
  assert.equal(other.evaluate(scenario).reason, "BASELINE_MISMATCH");
  assert.throws(() => other.createScenario(scenario), /INVALID_SCENARIO/);
  assert.throws(() => createAccessibilityLab({ ...changed, certifiedHorizonM: -100 }), TypeError);
  assert.throws(() => createAccessibilityLab({ ...changed, graphData: { ...changed.graphData, area_id: "BARRIO:113" } }), TypeError);
  for (const thresholds of [[], [0], [-300], [NaN], [Infinity], [250.5], [900], [1500], [300, 300], [300, , 500]]) {
    assert.equal(lab.evaluate({ ...scenario, thresholds_m: thresholds }).reason, "INVALID_THRESHOLDS");
    assert.throws(() => lab.createScenario({ origin, thresholds_m: thresholds }), /INVALID_THRESHOLDS/);
  }
  for (const coordinates of [{ lon: NaN, lat: 40 }, { lon: -181, lat: 40 }, { lon: -3, lat: Infinity }, { lon: -3, lat: 91 }, { lon: "-3", lat: 40 }]) {
    assert.equal(lab.evaluate({ ...scenario, origin: coordinates }).reason, "INVALID_SCENARIO");
    assert.equal(lab.evaluate({ ...scenario, operation: { type: "ADD_FACILITY", point: coordinates } }).reason, "INVALID_OPERATION");
  }
  assert.equal(lab.evaluate({ ...scenario, schema: "urban-what-if-scenario/2" }).reason, "INVALID_SCENARIO");
  assert.equal(lab.evaluate({ ...scenario, operation: { ...add(190, 10), type: "ADD_EDGE" } }).reason, "INVALID_OPERATION");
  assert.equal(lab.evaluate({ ...scenario, operation: { ...add(190, 10), category: "other" } }).reason, "INVALID_OPERATION");
});

test("a valid addition cannot worsen the minimum or reduce opportunities, and may change neither", () => {
  const lab = createAccessibilityLab(fixture());
  for (const dx of [0, 65, 110, 190, 350, 770, 950]) {
    const result = lab.evaluate(lab.createScenario({ origin, thresholds_m, operation: add(dx, 10) }));
    assert.equal(result.status, "OK");
    assert.ok(result.B.nearest.distance_m <= result.A.nearest.distance_m);
    assert.ok(deltas(result).every((delta) => delta === 0 || delta === 1));
    if (dx === 950) assert.deepEqual(result.A, result.B);
  }
});
