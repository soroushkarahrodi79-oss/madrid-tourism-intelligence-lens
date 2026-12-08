import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { SHELL_DICTIONARIES } from "../js/shell-copy.js";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const workflow = fs.readFileSync(new URL("../.github/workflows/deploy-pages.yml", import.meta.url), "utf8");
const builder = fs.readFileSync(new URL("../scripts/build_pedestrian_activity.py", import.meta.url), "utf8");
const copy = fs.readFileSync(new URL("../js/shell-copy.js", import.meta.url), "utf8");

test("observed pedestrian activity is opt-in and separate from operational POIs", () => {
  assert.match(html, /data-i18n="aside\.observed">Observed activity<\/span>/);
  assert.match(html, /Pedestrian counters/);
  assert.match(html, /data-layer="pedestrian" type="checkbox"[^>]*aria-checked="false"/);
  assert.doesNotMatch(html, /data-layer="pedestrian"[^>]*type="checkbox"\s+checked(?:\s|>)/);
  assert.match(app, /pedestrian: L\.layerGroup\(\),/);
  // Separate state arrays are the contract; their adjacency in the file is not.
  assert.match(app, /let poiPoints = \[\];/);
  assert.match(app, /let pedestrianStations = \[\];/);
  // The statistics read the SAME filtered point set the map renders. The call
  // now names an analysis geometry rather than a centre and a radius (#187
  // Phase 3: circle or custom polygon), and `activeAnalysisGeometry` returns the
  // circular geometry unchanged in every case but an active polygon in PLACE.
  assert.match(app, /const geometry = activeAnalysisGeometry\(which\);\n  const points = poiStatsInGeometry\(visiblePoiPoints\(\), geometry\)/);
  assert.match(app, /return pedestrianStatsInGeometry\(pedestrianStations, activeAnalysisGeometry\(which\)\)/);
  assert.match(app, /pedestrianCounterLocations = Array\.isArray\(pedestrianData\?\.counterLocations\)/);
});

test("pedestrian KPI lives in PLACE Detail (K4) and communicates observed evidence", () => {
  assert.match(html, /id="pedestrianCard" class="activity-card" hidden/);
  assert.match(html, /Pedestrian flow <span class="badge observed">observed<\/span>/);
  assert.ok(html.indexOf('id="placeDetail"') < html.indexOf('id="pedestrianCard"'), "the pedestrian reading sits inside the PLACE Detail disclosure");
  assert.ok(html.indexOf('id="areaProfile"') < html.indexOf('id="pedestrianCard"'), "the place lead precedes the optional pedestrian reading");
  assert.match(html, /Counts are observed pedestrians, not tourists/);
  assert.match(app, /if \(card\) card\.hidden = !on;/);
  assert.match(app, /renderPedestrianMetric\(pedestrianStatsFor\(active\)\);/);
  assert.match(app, /shellT\("pedestrian\.noSensorEvidence"\)/);
  assert.match(app, /shellT\(p\.stationCount === 1 \? "pedestrian\.unitOne" : "pedestrian\.unit"\)/);
  // The footer names the geometry the count was taken over: a radius for the
  // circular Lens, the polygon's own area for a custom polygon (#187 Phase 3).
  assert.match(app, /shellTemplate\("pedestrian\.geometryCircle", \{ extent: formatLensRadius\(radiusFor\(active\)\) \}\)/);
  assert.match(app, /shellTemplate\("pedestrian\.geometryPolygon"/);
  assert.match(app, /pedestrianStatus === "unavailable"/);
});

test("Lens A/B comparison includes pedestrian activity (panel-only) when evidence exists in both lenses", () => {
  assert.match(html, /<th scope="row">Pedestrian · panel only<\/th><td id="cmpPedestrianA">—<\/td><td id="cmpPedestrianB">—<\/td><td id="cmpPedestrian">—<\/td>/);
  // V3: pedestrian is a panel-only analytical comparison (not a halo bar), built
  // directly from activityState rather than routed through the halo metrics.
  assert.match(app, /const pedestrianState = activityState\(\{[\s\S]*enabled: pedestrianOn/);
  assert.match(app, /setComparisonRow\("cmpPedestrian", pedestrianState/);
  assert.match(app, /pa\.stationCount[\s\S]*pa\.observationCount/);
});

test("deployment builds a bounded pedestrian snapshot from Madrid Open Data", () => {
  assert.match(workflow, /python3 scripts\/build_pedestrian_activity\.py/);
  assert.match(builder, /DATASTORE_URL = "https:\/\/datos\.madrid\.es\/api\/3\/action\/datastore_search"/);
  assert.match(builder, /RESOURCE_ID = "300321-0-aforos-peatones-bicicletas-csv"/);
  assert.match(builder, /retrieval_route = "ckan_datastore_search"/);
  assert.match(builder, /csv_download_fallback/);
  assert.match(builder, /LAT_MIN, LAT_MAX = 40\.385, 40\.455/);
  assert.match(builder, /LON_MIN, LON_MAX = -3\.745, -3\.645/);
  assert.match(builder, /not tourism-specific/);
});

test("current pedestrian snapshot and app/lens scripts are cache-busted", () => {
  assert.match(app, /data\/pedestrian_activity\.json\?v=[\w.-]+/);
  assert.match(html, /js\/lens\.js\?v=[\w.-]+/);
  assert.match(html, /js\/app\.js\?v=[\w.-]+/);
});


test("pedestrian snapshot bypasses stale browser cache after deployments", () => {
  assert.match(app, /fetch\("data\/pedestrian_activity\.json\?v=[\w.-]+", \{ cache: "no-store" \}\)/);
});

// #187: the activation path's failure mode. A checkout ships the committed
// `available: false` stub, so "unavailable" is a state the UI must be able to
// SAY — not one it may express only as a disabled control and a mouse tooltip.
test("the unavailable state is stated, focusable and refused rather than silently disabled", () => {
  // The control carries an accessible description pointing at visible text.
  assert.match(html, /data-layer="pedestrian"[^>]*aria-describedby="pedestrianLayerState"/);
  assert.match(html, /<p id="pedestrianLayerState" class="layer-state" role="status" hidden><\/p>/);
  assert.match(html, /<div class="layer activity-layer" data-layer-row="pedestrian">/);
  // aria-disabled keeps the control in the tab order; `disabled` does not, and
  // that is precisely what hid the reason from keyboard and screen-reader users.
  assert.match(app, /toggle\.setAttribute\("aria-disabled", String\(unavailable\)\)/);
  assert.match(app, /toggle\.disabled = false;/);
  assert.doesNotMatch(app, /pedestrianToggle\.disabled = pedestrianStatus === "unavailable"/);
  // A focusable control still receives change events, so activation is refused
  // in the handler rather than left to the browser.
  assert.match(app, /if \(x\.getAttribute\("aria-disabled"\) === "true"\) \{/);
  // The reason is translated, never English-only.
  assert.match(copy, /"layer\.pedestrianUnavailable": "Unavailable in this build/);
  assert.match(copy, /"layer\.pedestrianUnavailable": "No disponible en esta compilación/);
  // A language switch re-renders it.
  assert.match(app, /renderBikeLayerAvailability\(\);\n  renderPedestrianLayerAvailability\(\);\n  refreshMobilityPopupCopy\(\);/);
  assert.match(app, /renderPedestrianLayerAvailability\(\);[\s\S]*document\.getElementById\("hospitalityLanguageLabel"\)/);
});

// #187: the control used to be wired only after the required-artifact Promise.all
// and the heavy loadAllLayers await, so any upstream failure left it in its
// markup state — enabled, with zero stations, able to switch on an empty layer.
test("pedestrian availability is resolved independently of the POI pipeline", () => {
  const pedestrianAwait = app.indexOf("const pedestrianData = await pedestrianRequest;");
  const availabilityRender = app.indexOf("renderPedestrianLayerAvailability();\n\n  const [snapshotPOI");
  const loadAllLayers = app.indexOf("await loadAllLayers(snapshotPOI, runtimePOI)");
  assert.ok(pedestrianAwait > 0, "the pedestrian artifact is awaited on its own");
  assert.ok(availabilityRender > pedestrianAwait, "the control is settled right after its own data arrives");
  assert.ok(availabilityRender < loadAllLayers, "and before the POI pipeline is awaited");
  // A required artifact that 404s must name itself instead of surfacing an opaque
  // JSON parse error from r.json() on an error page.
  assert.match(app, /throw new Error\(`boot: required artifact \$\{url\} responded \$\{r\.status\}`\)/);
  assert.match(app, /required\("data\/snapshot_poi\.json"\)/);
  assert.match(app, /required\("data\/hati_assets\.json"\)/);
});

// THE DEFECT THIS FIXES. "Unavailable" had one public explanation — "a local
// checkout carries no counter evidence" — and the deployed site showed it after
// the municipal portal refused the request (HTTP 403) during a build that did
// run. The sentence was therefore false exactly where it was read, in a tool
// whose value is evidence traceability. These tests pin BOTH sentences so the
// two causes can never collapse back into one.
test("the unavailable reason distinguishes a local checkout from a rejected deployment request", () => {
  // The selector is a pure function inside the monolithic classic script, so it
  // is lifted out by name rather than imported.
  const from = app.indexOf("function pedestrianUnavailableCopyKey");
  const to = app.indexOf("function pedestrianUnavailableReason");
  assert.ok(from > 0 && to > from, "the reason selector is a named function in js/app.js");
  const copyKeyFor = new Function(`${app.slice(from, to)}; return pedestrianUnavailableCopyKey;`)();

  assert.equal(
    copyKeyFor({ unavailableReason: "not_built_in_checkout" }),
    "layer.pedestrianUnavailable"
  );
  assert.equal(
    copyKeyFor({ unavailableReason: "source_request_rejected" }),
    "layer.pedestrianUnavailableSourceRejected"
  );
  assert.equal(
    copyKeyFor({ unavailableReason: "source_request_failed" }),
    "layer.pedestrianUnavailableSourceFailed"
  );
  // An artifact written before the field existed still states its cause in
  // prose; reading it is better than claiming the cause is unknown.
  assert.equal(
    copyKeyFor({ error: "CKAN DataStore: HTTP Error 403: Forbidden; HTTP Error 403: Forbidden" }),
    "layer.pedestrianUnavailableSourceRejected"
  );
  assert.equal(
    copyKeyFor({ error: "Deployment snapshot not built in this checkout." }),
    "layer.pedestrianUnavailable"
  );
  assert.equal(copyKeyFor({ error: "source produced zero valid pedestrian stations" }), "layer.pedestrianUnavailableSourceFailed");
  // Nothing stated, nothing invented.
  assert.equal(copyKeyFor({}), "layer.pedestrianUnavailableUnknown");
  assert.equal(copyKeyFor({ error: "   " }), "layer.pedestrianUnavailableUnknown");

  // Every reason is rendered through the selector, never through a fixed key.
  assert.match(app, /toggle\.title = statusText;/);
  assert.match(app, /state\.textContent = statusText;/);
  assert.match(app, /const statusText = pedestrianStatus === "historical"/);
  assert.match(app, /layer === "pedestrian" \? pedestrianUnavailableReason\(\) : ""/);
  assert.doesNotMatch(app, /shellT\("layer\.pedestrianUnavailable"\)/);
});

test("both unavailable sentences exist in both interface languages and neither claims the other's cause", () => {
  const keys = [
    "layer.pedestrianUnavailable",
    "layer.pedestrianUnavailableSourceRejected",
    "layer.pedestrianUnavailableSourceFailed",
    "layer.pedestrianUnavailableUnknown",
  ];
  for (const language of ["en", "es"]) {
    for (const key of keys) {
      const text = SHELL_DICTIONARIES[language][key];
      assert.ok(typeof text === "string" && text.trim(), `${language} is missing ${key}`);
    }
  }
  // The deployment sentences must not blame a local copy, and the checkout
  // sentence must not blame the portal.
  for (const language of ["en", "es"]) {
    const rejected = SHELL_DICTIONARIES[language]["layer.pedestrianUnavailableSourceRejected"];
    const failed = SHELL_DICTIONARIES[language]["layer.pedestrianUnavailableSourceFailed"];
    assert.doesNotMatch(rejected, /checkout|copia local/i);
    assert.doesNotMatch(failed, /checkout|copia local/i);
    assert.match(SHELL_DICTIONARIES[language]["layer.pedestrianUnavailable"], /checkout|copia local/i);
    // The refusal is named as what it is, with its status code.
    assert.match(rejected, /403/);
  }
});

// The API route's refusal used to be invisible whenever the CSV fallback
// rescued the build: only the word "route" changed in the log, so a recurring
// 403 was documented at half strength.
test("a failed retrieval route is recorded and reported even when the fallback succeeds", () => {
  assert.match(builder, /"retrievalErrors": list\(retrieval_errors\)/);
  assert.match(builder, /retrieval-route failed/);
  assert.match(builder, /REASON_SOURCE_REJECTED = "source_request_rejected"/);
  assert.match(builder, /REASON_NOT_BUILT = "not_built_in_checkout"/);
  // A person sees a notice next to a green run, not only a line in a log.
  assert.match(workflow, /node scripts\/report_deployment_warnings\.mjs/);
  const reporter = fs.readFileSync(new URL("../scripts/report_deployment_warnings.mjs", import.meta.url), "utf8");
  assert.match(reporter, /GITHUB_STEP_SUMMARY/);
  assert.match(reporter, /source\?\.retrievalErrors/);
  // Reporting must never become a second opinion on what may ship.
  assert.match(reporter, /process\.exit\(0\)/);
});

// The committed stub is the one artifact a checkout reads, so it must name the
// checkout as its cause rather than leave the interface to guess.
test("the committed pedestrian stub names its own reason", () => {
  const stub = JSON.parse(fs.readFileSync(new URL("../data/pedestrian_activity.json", import.meta.url), "utf8"));
  assert.equal(stub.available, false);
  assert.equal(stub.unavailableReason, "not_built_in_checkout");
  assert.equal(stub.stations.length, 0);
  assert.equal(stub.stationCount, 0);
  assert.equal(stub.observationCount, 0);
});
