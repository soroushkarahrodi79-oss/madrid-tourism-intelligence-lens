import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const builder = fs.readFileSync(new URL("../scripts/build_runtime_poi.mjs", import.meta.url), "utf8");

test("Metro and Cercanias are one explicit operational rail layer", () => {
  assert.match(html, /Metro & Cercanías/);
  assert.match(html, /data-layer="rail" type="checkbox" checked/);
  assert.match(app, /rail: L\.layerGroup\(\)\.addTo\(map\)/);
});

test("mobility metric combines BiciMAD and rail without changing the raw layers", () => {
  assert.match(app, /value: s\.mobility/);
  assert.match(app, /combinedStatus\(layerStatus, \["bikes", "rail"\]\)/);
  assert.match(app, /BiciMAD \+ rail stations in lens/);
});

test("deployment snapshot uses official CRTM M4 and M5 station services", () => {
  assert.match(builder, /M4_Red\/FeatureServer\/0\/query/);
  assert.match(builder, /M5_Red\/FeatureServer\/0\/query/);
  assert.match(builder, /parseCrtmStations\(geojson, mode\)/);
  assert.match(builder, /Promise\.all\(\["metro", "cercanias"\]/);
  assert.match(builder, /railModeFloors\[mode\]/);
});

test("rail snapshot is spatially bounded to the municipality, by one shared extraction contract", () => {
  // The rectangle is defined once (js/extraction-bounds.js); the builder derives its
  // query parameter from it and holds no second literal that could drift.
  assert.match(builder, /import extraction from "\.\.\/js\/extraction-bounds\.js"/);
  assert.match(builder, /MUNICIPAL_ENVELOPE = extraction\.envelopeParam\(extraction\.RAIL_EXTRACTION_BOUNDS\)/);
  assert.doesNotMatch(builder, /-3\.889,40\.312,-3\.518,40\.644/);
});

test("rail tooltips preserve mode and line metadata", () => {
  assert.match(app, /p\.mode === "cercanias" \? "rail\.popup\.cercanias" : "rail\.popup\.metro"/);
  assert.match(app, /const lines = p\.lines \?/);
});
