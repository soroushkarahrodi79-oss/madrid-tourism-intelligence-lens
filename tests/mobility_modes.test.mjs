// Metro and Cercanías are represented independently (#290).
//
// They are two networks, two operators and two CRTM feature services. The
// published rail layer carries both, and the interface must be able to show and
// count one without the other — without ever merging them into a single figure,
// inventing a network for a station that declares none, or dropping such a
// station from the combined view.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { RAIL_MODES, filterPoiPointsByRailMode, countRailModes } = require(path.join(ROOT, "js/mobility-modes.js"));
const app = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

const station = (id, mode) => ({ id, type: "rail", mode, name: id, lat: 40.4, lon: -3.7 });
const POINTS = [
  station("m1", "metro"), station("m2", "metro"), station("c1", "cercanias"),
  { id: "undeclared", type: "rail", name: "no mode", lat: 40.4, lon: -3.7 },
  { id: "s1", type: "stay", name: "hotel", lat: 40.4, lon: -3.7 },
];

test("the two networks are the only modes, and neither is a default", () => {
  assert.deepEqual(RAIL_MODES, ["metro", "cercanias"]);
});

test("one network can be represented without the other", () => {
  assert.deepEqual(filterPoiPointsByRailMode(POINTS, "metro").map((p) => p.id), ["m1", "m2", "s1"]);
  assert.deepEqual(filterPoiPointsByRailMode(POINTS, "cercanias").map((p) => p.id), ["c1", "s1"]);
});

test("the combined view is every rail point, including one that declares no network", () => {
  assert.deepEqual(filterPoiPointsByRailMode(POINTS, "all"), POINTS);
  assert.deepEqual(filterPoiPointsByRailMode(POINTS), POINTS);
});

test("narrowing the rail layer never touches another layer's points", () => {
  for (const mode of ["all", "metro", "cercanias"]) {
    assert.ok(filterPoiPointsByRailMode(POINTS, mode).some((p) => p.type === "stay"), mode);
  }
});

test("a station that declares no network is counted under neither, never guessed", () => {
  const counts = countRailModes(POINTS);
  assert.equal(counts.get("metro"), 2);
  assert.equal(counts.get("cercanias"), 1);
  assert.equal(counts.size, 2);
  // The undeclared station is in the layer but in no network's count.
  assert.equal(counts.get("metro") + counts.get("cercanias"), 3);
  assert.equal(POINTS.filter((p) => p.type === "rail").length, 4);
});

test("an absent network is offered with its zero, never silently hidden", () => {
  const metroOnly = countRailModes([station("m1", "metro")]);
  assert.equal(metroOnly.get("cercanias"), 0);
  // And the control itself stands down rather than offering a choice of one.
  assert.match(app, /railFilter\.disabled = railModesPresent < 2/);
  assert.match(app, /option\.disabled = count === 0/);
});

test("the control exists, is cache-busted, and offers both networks and their union", () => {
  assert.match(html, /js\/mobility-modes\.js\?v=[\w.-]+/);
  const select = html.match(/<select id="railModeFilter"[\s\S]*?<\/select>/)[0];
  assert.match(select, /value="all"[^>]*selected/);
  assert.match(select, /data-mode="metro"/);
  assert.match(select, /data-mode="cercanias"/);
  assert.equal((select.match(/<option/g) || []).length, 3);
});

test("changing the represented network is an evidence-configuration change", () => {
  // It must invalidate a captured sensitivity baseline, exactly as the
  // accommodation category does: the evidence universe changed, not the geography.
  assert.match(app, /`railMode:\$\{railModeFilter\}`/);
  // And the Lens centres and radii are untouched by it.
  const setter = app.match(/function setRailModeFilter\([\s\S]*?\n\}/)[0];
  assert.doesNotMatch(setter, /setLatLng|setRadius|setView|radii/);
});

test("the sparse rail layer is cleared before it is redrawn", () => {
  // Without this a second render would draw every station twice, and the map
  // would show a network that looks denser than the source.
  assert.match(app, /groups\.rail\.clearLayers\(\);/);
});
