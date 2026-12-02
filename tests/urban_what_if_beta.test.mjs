import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { prepareFacilities, prepareGraph, reachFrom } from "../js/network-reach.js";
import { createWorkspaceModel, HORIZON, THRESHOLDS } from "../urban-what-if/model.js";
import { fixture, origin, point } from "./fixtures/urban-what-if-fixture.mjs";

const digest = (url) => createHash("sha256").update(readFileSync(url)).digest("hex");

test("the release descriptor pins the same separate published files and engine as the accepted baseline", () => {
  const root = new URL("../", import.meta.url);
  const descriptor = JSON.parse(readFileSync(new URL("urban-what-if/baseline.json", root)));
  assert.equal(descriptor.data_kind, "PUBLIC_BETA");
  assert.equal(descriptor.scope, "BARRIO:113");
  assert.equal(descriptor.certified_horizon_m, HORIZON);
  assert.equal(Object.keys(descriptor.hashes).length, 4);
  for (const [resource, expected] of Object.entries(descriptor.hashes)) {
    assert.equal(digest(new URL(resource.slice(1), root)), expected, resource);
  }
  assert.equal(digest(new URL("js/network-reach.js", root)), descriptor.engine_sha256);
});

test("synthetic A and B have exact parity with the Reach engine", () => {
  const data = fixture();
  const model = createWorkspaceModel(data);
  const result = model.evaluate(origin, point(190, 10));
  const graph = prepareGraph(data.graphDocument);
  const facilities = prepareFacilities(graph, data.facilityDocument);
  const { x, y, hit } = result.destination;
  for (const [name, destinations] of [
    ["A", facilities], ["B", [...facilities, { id: "synthetic-patch", x, y, hit }]],
  ]) {
    const reach = reachFrom({ graph, area: data.area, facilities: destinations }, origin.lon, origin.lat, HORIZON);
    assert.equal(reach.status, "OK");
    const distances = reach.facilities.map(({ network_m }) => network_m).filter((value) => value !== null && value <= HORIZON);
    assert.equal(result[name].nearest, Math.min(...distances));
    assert.deepEqual(result[name].counts, THRESHOLDS.map((m) => distances.filter((distance) => distance <= m).length));
  }
});

test("exact inclusive thresholds and an unchanged fixed reference network", () => {
  const data = fixture();
  const saved = structuredClone(data);
  const model = createWorkspaceModel(data);
  const bounds = [400000, 4400000, 450000, 4500000];
  const network = model.backdrop(bounds);
  const result = model.evaluate(origin, point(190, 10));
  assert.equal(result.status, "OK");
  assert.equal(result.A.nearest, 300);
  assert.equal(result.B.nearest, 200);
  assert.deepEqual(result.A.counts, [1, 2, 3]);
  assert.deepEqual(result.B.counts, [2, 3, 4]);
  assert.deepEqual(result.differences, { saving: 100, counts: [1, 1, 1] });
  assert.deepEqual(model.backdrop(bounds), network);
  assert.deepEqual(data, saved);
});

test("origin and destination failures never turn into zero metrics", () => {
  const model = createWorkspaceModel(fixture());
  const away = point(250, 220);
  const originFailure = model.evaluate(away, point(190, 10));
  assert.equal(originFailure.origin.status, "NOT_SNAPPED");
  assert.equal(originFailure.A, undefined);
  for (const [location, reason] of [[away, "NOT_SNAPPED"], [point(65, 120), "DISCONNECTED"], [point(250, 600), "OUTSIDE_AREA"]]) {
    const result = model.evaluate(origin, location);
    assert.equal(result.status, "DESTINATION_UNAVAILABLE");
    assert.equal(result.destination.status, reason);
    assert.equal(result.A.nearest, 300);
    assert.equal(result.B, undefined);
    assert.equal(result.differences, undefined);
  }
});

test("duplicate, a distant valid patch and withdrawal leave A and B equal", () => {
  const model = createWorkspaceModel(fixture());
  const duplicate = model.evaluate(origin, point(295, 5));
  assert.equal(duplicate.destination.status, "DUPLICATE_ACCESS_POINT");
  assert.deepEqual(duplicate.A, duplicate.B);
  const distant = model.evaluate(origin, point(950, 10));
  assert.equal(distant.destination.status, "OK");
  assert.deepEqual(distant.differences, { saving: 0, counts: [0, 0, 0] });
  const retained = model.evaluate(origin, null);
  assert.deepEqual(retained.A, retained.B);
  assert.deepEqual(retained.A, duplicate.A);
  assert.deepEqual(retained.differences, { saving: 0, counts: [0, 0, 0] });
});

test("a censored minimum, an indeterminate saving and valid zero opportunities are distinct", () => {
  const model = createWorkspaceModel(fixture({ far: true }));
  const result = model.evaluate(origin, point(190, 10));
  assert.equal(result.A.nearestStatus, "CENSORED");
  assert.equal(result.A.nearest, null);
  assert.deepEqual(result.A.counts, [0, 0, 0]);
  assert.equal(result.B.nearest, 200);
  assert.equal(result.differences.saving, null);
  assert.deepEqual(result.differences.counts, [1, 1, 1]);
});
