import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { createGeographyIndex } from "../js/geography.js";

const require = createRequire(import.meta.url);
const { build, areaProfile } = require("../js/spatial-comparison.js");
const { createCircleGeometry, createPolygonGeometry, geometryAreaKm2, geometryContainsPoint } = require("../js/lens.js");
const { buildComparisonBridgeModel, buildDecisionInsightModel } = require("../js/radial-halo.js");
const { buildSessionFile, parseSessionFile, sameSessionSpatialComparison } = require("../js/evidence-url.js");

const ring = (w, s, e, n) => [
  { lon: w, lat: s }, { lon: e, lat: s }, { lon: e, lat: n }, { lon: w, lat: n },
];
const polygon = (w, s, e, n) => createPolygonGeometry(ring(w, s, e, n));
const A = polygon(-3.73, 40.41, -3.70, 40.42);
const B = polygon(-3.72, 40.41, -3.68, 40.43);
const pair = (a, b, sourceState = "published") => ({ A: { value: a, sourceState }, B: { value: b, sourceState } });
const area = (areaKm2, coverage = "covered") => ({ kind: "POLYGON", areaKm2, coverage });
const comparison = (input = {}) => build({
  geometries: { A, B }, areas: { A: area(2), B: area(5) },
  counts: { tourism: pair(20, 30) }, pedestrian: { enabled: false, sourceState: "published" },
  utci: { enabled: false, period: "15:00" }, filters: { stayKind: "all" }, ...input,
});

test("20 records / 2 km² vs 30 / 5 km² yields 10 vs 6 and −4 per km²", () => {
  const { rows, equalAreas, overlap } = comparison();
  const poi = rows.tourism;
  assert.equal(equalAreas, false);
  assert.equal(overlap, "contact-or-overlap");
  assert.deepEqual([poi.sides.A.density, poi.sides.B.density, poi.densityDelta, poi.delta, poi.rawDelta], [10, 6, -4, -4, null]);
  assert.equal(poi.rawReason, "different-areas");
  const model = buildComparisonBridgeModel({ metricId: "tourism", spatialRow: poi });
  const insight = buildDecisionInsightModel({ metricModels: { tourism: model } });
  assert.equal(insight.items[0].deltaValue, -4);
  assert.deepEqual([model.a.rawValue, model.b.rawValue, model.a.densityValue, model.b.densityValue], [20, 30, 10, 6]);
  const reversed = comparison({ geometries: { A: B, B: A }, areas: { A: area(5), B: area(2) }, counts: { tourism: pair(30, 20) } });
  assert.equal(reversed.rows.tourism.delta, 4);
});

test("rounded equality does not admit a raw difference; a valid zero participates in both differences", () => {
  const inputs = { areas: { A: area(2), B: area(2.00001) }, counts: { tourism: pair(0, 3) } };
  const different = comparison(inputs).rows.tourism;
  assert.equal(different.sides.A.status, "zero");
  assert.equal(different.rawDelta, null);
  assert.equal(different.delta, 3 / 2.00001);
  const equal = comparison({ ...inputs, areas: { A: area(2), B: area(2.0000005) } }).rows.tourism;
  assert.equal(equal.rawDelta, 3);
  assert.equal(comparison({ counts: { tourism: pair(0, 0) } }).rows.tourism.delta, 0);
});

test("each withheld family retains its own reason and eligible observations", () => {
  const results = comparison({ areas: { A: area(2), B: area(5, "partial-coverage") }, counts: {
    tourism: pair(20, 30), museum: pair(3, 5, "snapshot"), stays: pair(0, 0, "unavailable"),
    mobility: { A: { value: 18, sourceState: "published", extraction: { state: "WITHIN_EXTRACTION_BOUNDS" } },
      B: { value: null, sourceState: "published", extraction: { state: "PARTIAL_EXTRACTION_BOUNDS" } } },
  } }).rows;
  assert.equal(results.tourism.sides.B.value, 30);
  assert.equal(results.tourism.sides.B.density, null);
  assert.equal(results.tourism.reason, "partial-coverage");
  assert.equal(results.museum.reason, "partial-source");
  assert.equal(results.stays.reason, "unavailable");
  assert.equal(results.stays.sides.B.value, null);
  assert.equal(results.mobility.reason, "extraction-bounds");
  assert.equal(results.mobility.sides.A.value, 18);
  assert.equal(results.mobility.sides.B.value, null);
  assert.equal(comparison({ counts: { mobility: pair(20, 30) } }).rows.mobility.densityDelta, null);
  assert.equal(comparison({ counts: { mobility: pair(20, 30) } }).rows.mobility.reason, "different-areas");
});

test("missing spatial support is not manufactured into a zero or a full-area rate", () => {
  const outside = comparison({ areas: { A: area(2), B: area(5, "outside-coverage") }, counts: { tourism: pair(0, 0) } }).rows.tourism;
  assert.equal(outside.sides.A.value, 0);
  assert.equal(outside.sides.B.value, null);
  assert.equal(outside.sides.B.status, "outside-coverage");
  const invalid = comparison({ areas: { A: area(null, "invalid-geometry"), B: area(5) } }).rows.tourism;
  assert.equal(invalid.sides.A.value, null);
  assert.equal(invalid.reason, "invalid-geometry");
  const small = comparison({ areas: { A: area(1e-8), B: area(5) } }).rows.tourism;
  assert.equal(small.sides.A.value, 20);
  assert.equal(small.reason, "small-area");
});

test("native sampled metrics keep OFF, no sample, valid zero and dates distinct", () => {
  const station = { evidence: "OBSERVED", meanObserved: 0, stationCount: 2, observationCount: 20, dateMin: "2024-01-01", dateMax: "2024-01-31" };
  const temperature = { evidence: "MODEL-DERIVED", mean: 28.5, count: 2 };
  const read = comparison({
    pedestrian: { A: station, B: { ...station, meanObserved: 20 }, enabled: true, sourceState: "published", period: "2024" },
    utci: { A: temperature, B: { ...temperature, mean: 30, count: 3 }, enabled: true, period: "18:00" },
  });
  assert.deepEqual([read.rows.pedestrian.delta, read.rows.pedestrian.sides.A.value, read.rows.utci.delta], [20, 0, 1.5]);
  assert.equal(read.rows.pedestrian.sides.B.samples, 2);
  assert.equal(read.rows.utci.sides.B.samples, 3);
  assert.equal(read.rows.utci.period, "18:00");
  const unequal = comparison({
    pedestrian: { A: station, B: { ...station, dateMin: "2024-01-02" }, enabled: true, sourceState: "published", period: "2024" },
    utci: { A: temperature, B: { evidence: "NONE" }, enabled: true, period: "15:00" },
  });
  assert.equal(unequal.rows.pedestrian.reason, "different-periods");
  assert.equal(unequal.rows.pedestrian.sides.B.value, 0);
  assert.equal(unequal.rows.utci.sides.B.status, "no-sample");
  assert.equal(comparison().rows.utci.sides.A.status, "off");
});

test("strict municipal containment detects holes, touches, and crossings in mixed comparisons", () => {
  const municipality = createGeographyIndex({ features: [{
    type: "Feature", properties: { geography_level: "municipality", official_id: "28079" },
    geometry: { type: "Polygon", coordinates: [
      [[-3.8, 40.3], [-3.6, 40.3], [-3.6, 40.6], [-3.8, 40.6], [-3.8, 40.3]],
      [[-3.75, 40.45], [-3.74, 40.45], [-3.74, 40.46], [-3.75, 40.46], [-3.75, 40.45]],
    ] },
  }] });
  assert.equal(areaProfile(A, municipality).coverage, "covered");
  assert.equal(areaProfile(polygon(-3.76, 40.44, -3.73, 40.47), municipality).coverage, "partial-coverage", "hole entirely inside");
  assert.equal(areaProfile(polygon(-3.82, 40.48, -3.80, 40.49), municipality).coverage, "partial-coverage", "contact only");
  assert.equal(areaProfile(polygon(-3.82, 40.48, -3.81, 40.49), municipality).coverage, "outside-coverage");
  const circle = createCircleGeometry({ lon: -3.801, lat: 40.44 }, 900);
  assert.equal(areaProfile(circle, municipality).coverage, "partial-coverage", "outside centre, boundary inside circle");
  assert.equal(areaProfile(A, null).coverage, "coverage-unavailable");
  const mixed = comparison({ geometries: { A, B: circle } });
  assert.equal(mixed.overlap, "disjoint");
  const nested = comparison({ geometries: { A, B: polygon(-3.72, 40.412, -3.71, 40.418) } });
  assert.equal(nested.overlap, "contact-or-overlap");
  const coincident = comparison({ geometries: { A, B: createPolygonGeometry([...A.ring].reverse()) } });
  assert.equal(coincident.overlap, "coincident");
});

test("validation rejects non-simple rings and the rectangle area agrees with its independent closed form", () => {
  const corners = ring(-3.73, 40.41, -3.70, 40.42);
  assert.equal(createPolygonGeometry([corners[0], corners[2], corners[1], corners[3]]), null);
  assert.equal(createPolygonGeometry([corners[0], corners[1], corners[0], corners[3]]), null);
  assert.equal(createPolygonGeometry([{ lat: 40, lon: -3 }, { lat: 40, lon: -4 }, { lat: 40, lon: -5 }]), null);
  assert.equal(createPolygonGeometry([{ lat: null, lon: -3 }, corners[1], corners[2]]), null);
  const rad = Math.PI / 180;
  const expected = 6371 ** 2 * (0.03 * rad) * (Math.sin(40.42 * rad) - Math.sin(40.41 * rad));
  assert.ok(Math.abs(geometryAreaKm2(A) - expected) < 1e-9);
  assert.equal(geometryContainsPoint(A, { lon: -3.73, lat: 40.415 }), true);
  assert.equal(geometryContainsPoint(A, { lon: -3.70, lat: 40.415 }), false);
});

test("legacy session and optional spatial transcript have independent identity checks", () => {
  const centre = { lat: 40.42, lon: -3.70 };
  const circle = createCircleGeometry(centre, 900);
  const lens = { ...centre, radiusM: 900 };
  const state = { mode: "COMPARE", lensBEnabled: true, lensA: lens, lensB: lens, metric: { id: "tourism", locked: true } };
  const args = { state, geometries: { A, B: circle } };
  const options = { createPolygon: createPolygonGeometry };
  const legacy = parseSessionFile(JSON.stringify(buildSessionFile(args)), options);
  assert.equal(legacy.ok, true);
  assert.equal(legacy.spatialComparison, null);
  const spatialComparison = comparison();
  const file = buildSessionFile({ ...args, spatialComparison });
  const result = parseSessionFile(JSON.stringify(file), options);
  assert.equal(result.ok, true);
  assert.deepEqual(result.state.metric, state.metric);
  assert.equal(sameSessionSpatialComparison(result.spatialComparison, spatialComparison), true);
  assert.equal(sameSessionSpatialComparison(result.spatialComparison, { ...spatialComparison, methodology: "changed" }), false);
  file.spatial_comparison.reading.rows.tourism.delta = 99;
  assert.equal(parseSessionFile(JSON.stringify(file), options).ok, false);
});
