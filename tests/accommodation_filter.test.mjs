import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { filterPoiPointsByStayKind } from "../js/accommodation.js";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");

test("accommodation filter preserves non-stay layers and filters only stays", () => {
  const points = [
    { id: "m1", type: "museum" },
    { id: "h1", type: "stay", stayKind: "hotel" },
    { id: "a1", type: "stay", stayKind: "apartment" },
    { id: "b1", type: "bike" },
  ];
  const filtered = filterPoiPointsByStayKind(points, "hotel");
  assert.deepEqual(filtered.map((p) => p.id), ["m1", "h1", "b1"]);
});

test("all accommodation leaves the source point array unchanged", () => {
  const points = [{ type: "stay", stayKind: "hotel" }, { type: "stay" }];
  assert.equal(filterPoiPointsByStayKind(points, "all"), points);
});

test("UI exposes bounded source-derived accommodation families", () => {
  for (const kind of ["hotel", "hostal", "apartment", "hostel", "guest", "residence", "camping", "other"]) {
    assert.match(html, new RegExp(`data-kind="${kind}"`));
  }
});

test("lens statistics and stay rendering use the same active accommodation filter", () => {
  // The accommodation filter is applied to the whole population first; the
  // rail-network filter then narrows the same set. Neither reaches into the
  // other's layer, and both the map and the statistics read the result.
  assert.match(app, /filterPoiPointsByRailMode\(filterPoiPointsByStayKind\(poiPoints, stayKindFilter\), railModeFilter\)/);
  // The statistics read the SAME filtered point set the map renders. The call
  // now names an analysis geometry rather than a centre and a radius (#187
  // Phase 3: circle or custom polygon), and `activeAnalysisGeometry` returns the
  // circular geometry unchanged in every case but an active polygon in PLACE.
  assert.match(app, /const geometry = activeAnalysisGeometry\(which\);\n  const points = poiStatsInGeometry\(visiblePoiPoints\(\), geometry\)/);
  assert.match(app, /function mapPoiPoints\(\) \{\n  return filterPoiPointsByStayKind\(poiPoints, stayKindFilter\)/);
  assert.match(app, /const points = mapPoiPoints\(\)\.filter\(\(p\) => p\.type === type\)/);
});

test("filter disables unavailable types instead of fabricating classifications", () => {
  assert.match(app, /option\.disabled = count === 0/);
  assert.match(app, /stayFilter\.disabled = stayKinds\.size === 0/);
});

test("accommodation filter helper and current app are cache-busted", () => {
  assert.match(html, /js\/accommodation\.js\?v=[\w.-]+/);
  assert.match(html, /js\/app\.js\?v=[\w.-]+/);
});

// #290 review point 4: the fallback ORDER. The live accommodation route reads
// the same committed official crosswalk the artefact is built from, so it is
// the same universe and must not be suppressed as if it were a sample; a
// packaged sample must never stand in for the register (and there is none).
test("the spatial comparison admits the official register from either route, and no sample from any", () => {
  assert.match(app, /layerStatus\.stays === "published" \|\| layerStatus\.stays === "live"/);
  assert.doesNotMatch(app, /accommodation fallbacks originate in OSM/);
  const snapshot = JSON.parse(fs.readFileSync(new URL("../data/snapshot_poi.json", import.meta.url), "utf8"));
  assert.equal(snapshot.stay, undefined, "the packaged fallback carries no accommodation sample at all");
});
