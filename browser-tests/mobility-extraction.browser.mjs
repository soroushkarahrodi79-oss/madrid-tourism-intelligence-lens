import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// F-01 browser regression — geographic extraction boundary safety for the
// combined Mobility metric (BiciMAD + Metro/Cercanías).
//
// These tests drive the PRODUCTION data path: data/runtime_poi.json is served as
// a deterministic deployment artefact (it is a gitignored deploy output, so a
// clean checkout has none), the app loads it through loadAllLayers(), and every
// assertion reads what the production renderers actually printed — the PLACE
// card, the circle summary, the comparison table, the Bridge, Decision Insight,
// the halo glyphs and the evidence export. No test injects comparison values.
//
// Rail is queried only inside the rectangle of extraction contract 2.0.0, which
// covers the whole municipality (#290). A Lens circle that is not wholly inside
// it must show Mobility as WITHHELD (never a number, never 0), distinct from
// "No data" (source unavailable) and from a genuine zero. The test centres below
// are derived from the rectangle itself, so the guard keeps being exercised when
// the rectangle changes again.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {
  ".css": "text/css; charset=utf-8", ".geojson": "application/geo+json; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml",
};

const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  const target = path.resolve(ROOT, relative);
  if (!target.startsWith(`${ROOT}${path.sep}`) && target !== path.join(ROOT, "index.html")) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  fs.readFile(target, (error, content) => {
    if (error) { response.writeHead(404).end("Not found"); return; }
    response.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream" });
    response.end(content);
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_EXECUTABLE_PATH || undefined });
test.after(async () => { await browser.close(); server.close(); });

const extraction = JSON.parse(fs.readFileSync(path.join(ROOT, "data/source_registry.json"), "utf8"))
  .sources.find((source) => source.id === "rail").extraction_bounds;
const RECORD = {
  contract_version: extraction.contract_version, kind: extraction.kind, crs: extraction.crs,
  bounds: { west: extraction.west, south: extraction.south, east: extraction.east, north: extraction.north },
  origin: extraction.origin, is_coverage_evidence: false, completeness: "NOT_VERIFIED",
};

const B = { west: extraction.west, south: extraction.south, east: extraction.east, north: extraction.north };

const SOL = [40.4169, -3.7035];
const RETIRO = [40.4149, -3.69];
// Well beyond the municipal rectangle, east of its eastern edge: Alcala de
// Henares and Torrejon, both served by CRTM but never queried by this build.
const OUTSIDE = [40.4820, -3.3650];
const OUTSIDE_B = [40.4550, -3.4700];
// Just inside the northern edge: a 900 m circle reaches past it (PARTIAL).
const NORTH_EDGE = [B.north - 0.0045, -3.69];
// Well inside the northern edge, with its own cluster of 5 mobility records: a
// 900 m circle there is WITHIN and counts 5. It sits ~5 km from NORTH_EDGE so
// that, in Compare, the two 900 m perimeters leave the Halo more than the 40 px
// it needs between an A slot and a B slot; any closer and every glyph is
// collision-suppressed off the map.
const NORTH_INSIDE = [B.north - 0.0500, -3.69];
// Between the cluster and the edge: a 5 km circle here holds those records AND
// crosses the edge, so a truncated sum is available to be published and must not be.
const NORTH_PARTIAL = [B.north - 0.0300, -3.69];
const QUIET_CENTRE = [40.4375, -3.7225]; // inside the rectangle, no mobility record nearby

const bike = (id, lat, lon) => ({ id: `bike-${id}`, name: `BiciMAD ${id}`, lat, lon });
const rail = (id, lat, lon, mode = "metro") => ({ id: `rail-${id}`, name: `Estación ${id}`, mode, lines: "1", lat, lon });

// Sol 900 m: 2 bikes + 3 rail = 5 (all inside the rectangle). A bike 4.2 km west
// of Sol lies inside r = 5 km; one bike sits beside the OUTSIDE Lens, and two
// records sit beside NORTH_PARTIAL so its 5 km circle has a sum to withhold.
const FIXTURE = {
  generatedAt: "2026-10-23T09:00:00.000Z",
  sourceMode: "deployment-snapshot",
  layers: {
    bike: [bike("sol1", 40.4171, -3.7032), bike("sol2", 40.4166, -3.7040), bike("west", 40.4169, -3.7535), bike("outside", 40.4822, -3.3648), bike("north1", B.north - 0.0502, -3.6903), bike("north2", B.north - 0.0497, -3.6896)],
    rail: [rail("sol1", 40.4168, -3.7038), rail("sol2", 40.4173, -3.7029), rail("sol3", 40.4164, -3.7044, "cercanias"),
      rail("north1", B.north - 0.0498, -3.6904), rail("north2", B.north - 0.0503, -3.6893), rail("north3", B.north - 0.0505, -3.6907, "cercanias")],
  },
  status: {
    bike: { ok: true, count: 6, error: null },
    rail: { ok: true, count: 6, error: null, extraction: RECORD },
  },
  sources: {},
};

async function openPage({ fixture = FIXTURE, viewport = { width: 1366, height: 1024 }, url = `${BASE}/?haloRegressionTest=1`, blockGeography = false } = {}) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") return route.abort();
    // The canonical municipal geography is what areaProfile reads. Serving it as
    // unreachable is the only way to reach the "coverage-unavailable" state.
    if (blockGeography && u.pathname.endsWith("/data/geography/madrid_admin.geojson")) {
      return route.fulfill({ status: 503, body: "" });
    }
    if (u.pathname.endsWith("/data/runtime_poi.json")) {
      return fixture
        ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) })
        : route.fulfill({ status: 404, body: "" });
    }
    return route.continue();
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__HALO_REGRESSION__));
  // Wait for the LAYER LOAD to finish, not for text to appear. The card paints
  // once before loadAllLayers() resolves, and that first paint legitimately
  // reads Mobility as withheld (the rail extraction record is not in place yet)
  // and museums as unavailable (not loaded yet). Waiting on mobilityFoot's text
  // returned during that window whenever a layer fetch was slow — on CI, since
  // the accommodation layer began reading the committed official register
  // (#290) — so the scenario asserted the loading state instead of the
  // contract. This waits on the load itself, so the guards are unchanged and
  // every assertion below reads a fully loaded app.
  await page.waitForFunction(() => window.__HALO_REGRESSION__.layersLoaded() === true);
  await page.waitForFunction(() => document.getElementById("mobilityFoot")?.textContent.trim().length > 0 && document.getElementById("mobilityFoot").textContent.trim() !== "—");
  page.context_ = context;
  return page;
}
const close = (page) => page.context_.close();

async function place(page, which, [lat, lon], radiusM) {
  await page.evaluate(({ which, lat, lon, radiusM }) => {
    const api = window.__HALO_REGRESSION__;
    api.setRadius(which, radiusM);
    api.moveLensToLatLng(which, lat, lon);
  }, { which, lat, lon, radiusM });
}
const text = (page, selector) => page.locator(selector).first().evaluate((node) => node.textContent.trim());
async function card(page) {
  return page.evaluate(() => ({
    value: document.getElementById("mobilityValue").textContent.trim(),
    abstain: document.getElementById("mobilityValue").classList.contains("abstain"),
    foot: document.getElementById("mobilityFoot").textContent.trim(),
    title: document.getElementById("mobilityValue").title,
    summaryValue: document.getElementById("placeCircleMobilityValue").textContent.trim(),
    summaryState: document.getElementById("placeCircleMobilityState").textContent.trim(),
  }));
}
// The default view frames central Madrid. Contract 2.0.0's rectangle reaches the
// municipal boundary, so a Lens at its northern edge is ~25 km from Sol and the
// two halo glyphs cannot share one view at a usable zoom. The eligible/ineligible
// pair is therefore built from the northern cluster instead, framed by NORTH_VIEW.
const NORTH_VIEW = [(NORTH_INSIDE[0] + NORTH_EDGE[0]) / 2, -3.69, 13];
// The halo glyphs only mount while the default Lens pair is in view, so compare
// is always opened on the default central view; `then` re-frames the map
// afterwards for the pairs that live at the edge of the municipal rectangle.
async function openCompare(page, then = null) {
  await page.evaluate(() => window.__HALO_REGRESSION__.setMapView(40.437, -3.696, 14));
  await page.locator("#lensBButton").click();
  await page.locator("#compareDetail > summary").click();
  await page.waitForFunction(() => document.querySelectorAll(".comparison-halo-icon").length > 0);
  if (then) await page.evaluate(([lat, lon, zoom]) => window.__HALO_REGRESSION__.setMapView(lat, lon, zoom), then);
}
async function compareRow(page) {
  return page.evaluate(() => ({
    a: document.getElementById("cmpMobilityA").textContent.trim(),
    b: document.getElementById("cmpMobilityB").textContent.trim(),
    relation: document.getElementById("cmpMobility").textContent.trim(),
    haloA: window.__HALO_REGRESSION__.haloValueText("A", "mobility"),
    haloB: window.__HALO_REGRESSION__.haloValueText("B", "mobility"),
    bridge: window.__HALO_REGRESSION__.bridgeModel("mobility"),
    insight: window.__HALO_REGRESSION__.decisionInsight().items.find((item) => item.metricId === "mobility"),
    summary: document.getElementById("comparisonHaloSummary").textContent,
  }));
}

// ---------------------------------------------------------------------- PLACE

test("Sol at 900 m: the combined count is shown, with the completeness limitation disclosed", async () => {
  const page = await openPage();
  try {
    await place(page, "A", SOL, 900);
    const c = await card(page);
    assert.equal(c.value, "5");
    assert.equal(c.abstain, false);
    assert.match(c.foot, /Metro\/Cercanías: queried area/);
    assert.match(c.title, /fits inside it, but completeness of the source within it is not verified/);
    assert.equal(c.summaryValue, "5");
  } finally { await close(page); }
});

test("a 5 km circle crossing the northern edge: the truncated count is withheld, not displayed", async () => {
  const page = await openPage();
  try {
    for (const centre of [NORTH_PARTIAL, [B.north - 0.0320, -3.6860]]) {
      await place(page, "A", centre, 5000);
      const c = await card(page);
      assert.equal(c.value, "Withheld");
      assert.equal(c.abstain, true);
      assert.match(c.foot, /Lens extends beyond the Metro\/Cercanías extraction area/);
      assert.match(c.title, /so missing stations would read as zero/);
      assert.equal(c.summaryValue, "Withheld", "the circle summary reads the same card");
      assert.doesNotMatch(c.value + c.summaryValue, /^\d+$/);
    }
  } finally { await close(page); }
});

test("a centre beyond the rectangle at 500 m, 900 m and 2 km: withheld at every radius, never the one bike a truncated sum would show", async () => {
  const page = await openPage();
  try {
    for (const radius of [500, 900, 2000]) {
      await place(page, "A", OUTSIDE, radius);
      const c = await card(page);
      assert.equal(c.value, "Withheld", `r=${radius}`);
      assert.notEqual(c.value, "1");
      assert.notEqual(c.value, "0");
      assert.match(c.foot, /extraction area/);
    }
    // The individual record is still a real nearby feature: nothing is hidden.
    await place(page, "A", OUTSIDE, 500);
    assert.match(await text(page, "#nearestList"), /BiciMAD outside/);
  } finally { await close(page); }
});

test("Place recovers official category readings without turning them into totals, shares or exports", async () => {
  const fixture = structuredClone(FIXTURE);
  fixture.layers.museum = [{ id: "museum-1", lat: 40.4171, lon: -3.7031, name: "Municipal museum" }];
  fixture.layers.info = [];
  fixture.status.museum = { ok: true, count: 1 };
  fixture.status.info = { ok: false, count: 0 };
  const page = await openPage({ fixture });
  try {
    await place(page, "A", SOL, 900);
    assert.equal(await text(page, "#tourismValue"), "Partial coverage");
    assert.match(await text(page, "#tourismComponent"), /Museums · 1 catalogue record · 2026-10-23/);
    assert.equal(await text(page, "#tourismComponent"), await text(page, "#placeCircleTourismComponent"));
    assert.equal(await text(page, "#pctInfo"), "N/A");
    await page.waitForFunction(() => /Madrid|Barajas/.test(document.querySelector("#areaContext").textContent));
    // Beyond the rectangle is also beyond the municipality, so the museum zero is
    // not a certified zero and no tourism component is published - while the
    // mobility component still names the station record that IS there.
    await place(page, "A", OUTSIDE, 500);
    assert.equal(await text(page, "#tourismComponent"), "");
    assert.equal(await text(page, "#mobilityValue"), "Withheld");
    assert.match(await text(page, "#mobilityComponent"), /BiciMAD · 1 station record/);
    assert.equal(await text(page, "#pctBike"), "—");
    const values = await page.evaluate(() => window.__HALO_REGRESSION__.k11Projection().values);
    assert.deepEqual(values.filter((value) => ["tourism", "mobility"].includes(value.id))
      .map(({ id, value, state }) => [id, value, state]), [["tourism", null, "UNAVAILABLE"], ["mobility", null, "WITHHELD"]]);
    await page.locator("#languageSelect").selectOption("es");
    assert.match(await text(page, "#mobilityComponent"), /BiciMAD · 1 registro de estación/);
    await place(page, "A", [40.3, -3.2], 500);
    assert.doesNotMatch(await text(page, "#tourismComponent"), /0 fichas/);
    assert.equal(await text(page, "#mobilityComponent"), "");
  } finally { await close(page); }
});

function museumFixture() {
  const fixture = structuredClone(FIXTURE);
  fixture.layers.museum = [{ id: "museum-1", lat: 40.4171, lon: -3.7031, name: "Municipal museum" }];
  fixture.layers.info = [];
  fixture.status.museum = { ok: true, count: 1 };
  fixture.status.info = { ok: false, count: 0 };
  return fixture;
}

// An uncertified museum zero is never published: outside municipal coverage a
// zero could be an artefact of the geometry. What the card must not do is
// explain it with "source unavailable", the wording the withdrawn stay feed
// uses, while the museum register is published and usable. The reason has to
// come from the coverage state that SpatialComparison.areaProfile returns, so
// the card never claims a municipal limit the geometry has not been shown to
// cross. These are the four states reachable through the real controls.

// VILLAVERDE_EDGE sits 1097 m from the nearest vertex of the canonical municipal
// boundary (data/geography/madrid_admin.geojson), so 900 m is covered and 2 km
// genuinely crosses it. The museum in the fixture is at Sol, far outside both.
const VILLAVERDE_EDGE = [40.3430, -3.7110];
const FAR_OUTSIDE = [40.3, -3.2];

test("covered geometry: an observed museum zero is still published as partial coverage", async () => {
  const page = await openPage({ fixture: museumFixture() });
  try {
    await place(page, "A", VILLAVERDE_EDGE, 900);
    assert.equal(await text(page, "#tourismValue"), "Partial coverage");
    assert.match(await text(page, "#tourismComponent"), /Museums · 0 catalogue records/,
      "the valid-zero guard is unchanged: inside municipal coverage a zero is evidence");
    assert.equal(await text(page, "#tourismFoot"), "Tourist information source unavailable");
  } finally { await close(page); }
});

test("crossing the municipal boundary: the reason names the crossing, not an unavailable source", async () => {
  const page = await openPage({ fixture: museumFixture() });
  try {
    await place(page, "A", VILLAVERDE_EDGE, 2000);
    assert.equal(await text(page, "#tourismComponent"), "", "no uncertified zero is published");
    assert.equal(await text(page, "#tourismFoot"), "Museum register available · Lens crosses the municipal boundary");
    // A reason that reaches the reader as a raw dictionary key is a silent
    // failure: shellT falls back to the key and throws nothing. Verified by
    // serving the previous js/shell-copy.js against this build, which printed
    // "coverage.municipalBoundaryCrossed" with no page error; the ?v= tags of
    // js/app.js and js/shell-copy.js are bumped together so that pairing cannot
    // reach a reader from a fresh index.html.
    assert.doesNotMatch(await text(page, "#tourismFoot"), /^coverage\./, "no unresolved dictionary key is shown");
    assert.equal(await text(page, "#tourismValue"), "No data", "the abstention itself is unchanged");
    const values = await page.evaluate(() => window.__HALO_REGRESSION__.k11Projection().values);
    assert.deepEqual(values.filter((value) => value.id === "tourism").map(({ value, state }) => [value, state]),
      [[null, "UNAVAILABLE"]], "the exported contract is not changed by the wording");
    await page.locator("#languageSelect").selectOption("es");
    assert.equal(await text(page, "#tourismFoot"), "Registro de museos disponible · la Lente cruza el límite municipal");
  } finally { await close(page); }
});

test("wholly outside municipal coverage: the reason says outside, never that it crosses", async () => {
  const page = await openPage({ fixture: museumFixture() });
  try {
    await place(page, "A", FAR_OUTSIDE, 500);
    assert.equal(await text(page, "#tourismComponent"), "");
    assert.equal(await text(page, "#tourismFoot"), "Museum register available · Lens lies outside municipal coverage");
    assert.doesNotMatch(await text(page, "#tourismFoot"), /crosses/, "a geometry outside the city crosses nothing");
    await page.locator("#languageSelect").selectOption("es");
    assert.equal(await text(page, "#tourismFoot"), "Registro de museos disponible · la Lente queda fuera de la cobertura municipal");
  } finally { await close(page); }
});

test("municipal coverage unreadable: the reason says it could not be verified, and claims no limit", async () => {
  const page = await openPage({ fixture: museumFixture(), blockGeography: true });
  try {
    // With no canonical geography, nothing may be asserted about where the
    // geometry lies — including a geometry that would otherwise be covered.
    await place(page, "A", VILLAVERDE_EDGE, 900);
    assert.equal(await text(page, "#tourismComponent"), "");
    assert.equal(await text(page, "#tourismFoot"), "Museum register available · municipal coverage could not be verified");
    for (const forbidden of [/crosses/, /outside municipal/, /^source unavailable$/]) {
      assert.doesNotMatch(await text(page, "#tourismFoot"), forbidden);
    }
    await page.locator("#languageSelect").selectOption("es");
    assert.equal(await text(page, "#tourismFoot"), "Registro de museos disponible · no se ha podido verificar la cobertura municipal");
  } finally { await close(page); }
});

test("when the museum register itself is unavailable the card still says the source is unavailable", async () => {
  const fixture = structuredClone(FIXTURE);
  fixture.layers.museum = [];
  fixture.layers.info = [];
  fixture.status.museum = { ok: false, count: 0 };
  fixture.status.info = { ok: false, count: 0 };
  const page = await openPage({ fixture });
  try {
    for (const [centre, radius] of [[SOL, 900], [VILLAVERDE_EDGE, 2000], [FAR_OUTSIDE, 500]]) {
      await place(page, "A", centre, radius);
      assert.equal(await text(page, "#tourismValue"), "No data");
      assert.equal(await text(page, "#tourismFoot"), "source unavailable",
        "a real source failure keeps its own reason at every coverage state");
      assert.equal(await text(page, "#tourismComponent"), "");
    }
  } finally { await close(page); }
});

// Every reason key this module can render must exist in both dictionaries.
// shellT falls back to the raw key, so a missing one would print
// "coverage.outsideMunicipal" to the reader instead of a sentence — the exact
// failure a stale cached script paired with a fresh dictionary would cause.
test("every coverage reason key resolves in both dictionaries", async () => {
  const page = await openPage({ fixture: museumFixture() });
  try {
    const keys = ["coverage.municipalBoundaryCrossed", "coverage.outsideMunicipal",
      "coverage.municipalUnverifiable", "coverage.infoMissing", "coverage.partial"];
    for (const language of ["en", "es"]) {
      // SHELL_DICTIONARIES is a top-level const of a classic script: a global
      // binding, not a property of window, so it is read by identifier.
      const resolved = await page.evaluate(({ keys, language }) => {
        if (typeof SHELL_DICTIONARIES === "undefined") return keys.map(() => null);
        return keys.map((key) => SHELL_DICTIONARIES[language]?.[key] ?? null);
      }, { keys, language });
      assert.deepEqual(resolved.map((value) => typeof value), keys.map(() => "string"),
        `every key resolves in ${language}: ${JSON.stringify(resolved)}`);
      assert.ok(resolved.every((value) => value && !value.startsWith("coverage.")));
    }
  } finally { await close(page); }
});

test("a genuine observed zero inside the queried area is a zero, not Withheld and not No data", async () => {
  const page = await openPage();
  try {
    await place(page, "A", QUIET_CENTRE, 300);
    const c = await card(page);
    assert.equal(c.value, "0");
    assert.equal(c.abstain, false);
  } finally { await close(page); }
});

test("source unavailability is independent: an unreadable rail layer is No data wherever the Lens is", async () => {
  const unreadable = { ...FIXTURE, layers: { bike: FIXTURE.layers.bike }, status: { bike: FIXTURE.status.bike } };
  const page = await openPage({ fixture: unreadable }).catch(() => null);
  // Without a rail layer the live fallback is blocked (offline), so the layer is unavailable.
  assert.ok(page, "page opened");
  try {
    for (const centre of [SOL, OUTSIDE]) {
      await place(page, "A", centre, 900);
      const c = await card(page);
      assert.equal(c.value, "No data", "availability outranks geography");
      assert.match(c.foot, /some mobility sources unavailable/);
    }
  } finally { await close(page); }
});

test("an artefact that does not state its extraction rectangle fails closed, even inside the area", async () => {
  const old = { ...FIXTURE, status: { ...FIXTURE.status, rail: { ok: true, count: 3, error: null } } };
  const page = await openPage({ fixture: old });
  try {
    await place(page, "A", SOL, 900);
    const c = await card(page);
    assert.equal(c.value, "Withheld");
    assert.match(c.foot, /could not be verified/);
  } finally { await close(page); }
});

test("a rectangle recorded with different bounds is not trusted (build/browser drift fails closed)", async () => {
  const drifted = { ...FIXTURE, status: { ...FIXTURE.status, rail: { ...FIXTURE.status.rail, extraction: { ...RECORD, bounds: { ...RECORD.bounds, east: -3.6 } } } } };
  const page = await openPage({ fixture: drifted });
  try {
    await place(page, "A", SOL, 900);
    assert.equal((await card(page)).value, "Withheld");
  } finally { await close(page); }
});

test("the category mix leaves a withheld Mobility out and says so", async () => {
  const page = await openPage();
  try {
    await place(page, "A", OUTSIDE, 900);
    const mix = await page.evaluate(() => ({ pct: document.getElementById("pctBike").textContent.trim(), label: document.getElementById("mixLabel").textContent }));
    assert.equal(mix.pct, "—");
    assert.match(mix.label, /Mobility withheld/);
    await place(page, "A", SOL, 900);
    assert.match(await text(page, "#pctBike"), /^\d+%$/);
  } finally { await close(page); }
});

// -------------------------------------------------------------------- COMPARE

test("equal radii, A eligible and B ineligible: A keeps its qualified value, B and the comparison are withheld on every surface", async () => {
  const page = await openPage();
  try {
    // The halo glyphs are Leaflet marker icons: they are laid out when a Lens
    // moves, not when the map is panned, so the view must be framed on the
    // northern cluster BEFORE the two Lenses are placed there.
    await openCompare(page, NORTH_VIEW);
    await place(page, "A", NORTH_INSIDE, 900);
    await place(page, "B", NORTH_EDGE, 900);
    const row = await compareRow(page);
    assert.match(row.a, /^5 nodes/);
    assert.match(row.b, /^Withheld/);
    assert.match(row.relation, /^Withheld · Lens extends beyond the Metro\/Cercanías extraction area$/);
    assert.equal(row.haloA, "5");
    assert.equal(row.haloB, "—");
    assert.equal(row.bridge.a.evidence, "VALID");
    assert.equal(row.bridge.a.rawValue, 5);
    assert.equal(row.bridge.b.evidence, "WITHHELD_EXTRACTION");
    assert.equal(row.bridge.b.rawValue, null);
    assert.equal(row.bridge.relationship.comparable, false);
    assert.equal(row.bridge.relationship.deltaValue, null);
    assert.equal(row.bridge.relationship.withheldReasonCode, "extraction-bounds");
    assert.equal(row.insight.state, "withheld");
    assert.match(row.insight.relationship, /Lens extends beyond the Metro\/Cercanías extraction area/);
    assert.match(row.summary, /Lens B mobility withheld/);
    assert.doesNotMatch(row.summary, /Lens A mobility withheld/);
    const ariaB = await page.locator(".halo-glyph.halo-b.halo-slot-south").getAttribute("aria-label");
    assert.match(ariaB, /Mobility nodes: withheld, the Lens extends beyond the geographic extraction area/);
    assert.equal(await page.locator(".halo-glyph.halo-b.halo-slot-south").getAttribute("data-visual-state"), "withheld");
  } finally { await close(page); }
});

test("unequal radii: the geographic reason outranks the window-size reason", async () => {
  const page = await openPage();
  try {
    await openCompare(page);
    await place(page, "A", SOL, 900);
    await place(page, "B", OUTSIDE, 1800);
    const row = await compareRow(page);
    assert.equal(row.bridge.relationship.withheldReasonCode, "extraction-bounds");
    assert.match(row.relation, /extraction area/);
    assert.doesNotMatch(row.relation, /window sizes/);
    // Eligible on both sides but different windows keeps the existing reason.
    await place(page, "B", RETIRO, 1800);
    const eligible = await compareRow(page);
    assert.equal(eligible.bridge.relationship.withheldReasonCode, "different-window-sizes");
    assert.match(eligible.a, /^5 nodes/);
    assert.match(eligible.b, /nodes/);
  } finally { await close(page); }
});

test("both Lenses ineligible: both sides withheld, nothing numeric, nothing 'unavailable'", async () => {
  const page = await openPage();
  try {
    await openCompare(page);
    await place(page, "A", OUTSIDE, 900);
    await place(page, "B", OUTSIDE_B, 900);
    const row = await compareRow(page);
    assert.match(row.a, /^Withheld/);
    assert.match(row.b, /^Withheld/);
    assert.equal(row.haloA, "—");
    assert.equal(row.haloB, "—");
    assert.equal(row.bridge.a.evidence, "WITHHELD_EXTRACTION");
    assert.equal(row.bridge.b.evidence, "WITHHELD_EXTRACTION");
    assert.equal(row.insight.state, "withheld");
    assert.doesNotMatch(row.a + row.b, /Unavailable|N\/A/);
    assert.match(row.summary, /Lens A mobility withheld/);
    assert.match(row.summary, /Lens B mobility withheld/);
  } finally { await close(page); }
});

test("both Lenses eligible: the ordinary comparison, with the limitation disclosed", async () => {
  const page = await openPage();
  try {
    await openCompare(page);
    await place(page, "A", SOL, 900);
    await place(page, "B", RETIRO, 900);
    const row = await compareRow(page);
    assert.match(row.a, /^5 nodes/);
    assert.equal(row.bridge.relationship.comparable, true);
    assert.equal(typeof row.bridge.relationship.deltaValue, "number");
    assert.match(row.summary, /limited to the queried area and its completeness is not verified/);
    assert.match(await page.locator("#cmpMobilityA").getAttribute("title"), /completeness of the source within it is not verified/);
  } finally { await close(page); }
});

test("moving a Lens across the boundary changes state without ever showing a partial sum", async () => {
  const page = await openPage();
  try {
    const seen = [];
    for (const offset of [-0.040, -0.020, -0.006, -0.001, 0.010]) {
      await place(page, "A", [B.north + offset, -3.695], 900);
      seen.push((await card(page)).value);
    }
    // The first two fit inside; the third reaches the northern edge; the last two are past it.
    assert.deepEqual(seen.map((value) => (/^\d+$/.test(value) ? "number" : value)), ["number", "number", "Withheld", "Withheld", "Withheld"]);
  } finally { await close(page); }
});

// ------------------------------------------------------------- ES / EN, mobile

test("ES: the withheld copy and the disclosure are Spanish, on the card and in the comparison", async () => {
  const page = await openPage();
  try {
    await page.locator("#languageSelect").selectOption("es");
    await openCompare(page, NORTH_VIEW);
    await place(page, "A", NORTH_INSIDE, 900);
    await place(page, "B", NORTH_EDGE, 900);
    await page.evaluate(() => window.__HALO_REGRESSION__.setActive("A"));
    const c = await card(page);
    assert.match(c.foot, /Metro\/Cercanías: área consultada/);
    assert.match(c.title, /no se ha verificado la completitud/);
    const row = await compareRow(page);
    assert.match(row.b, /^Retenido/);
    assert.match(row.relation, /^Retenido · la Lente excede el área de extracción de Metro\/Cercanías$/);
    await place(page, "A", NORTH_PARTIAL, 5000);
    const withheld = await card(page);
    assert.equal(withheld.value, "Retenido");
    assert.match(withheld.foot, /La Lente excede el área de extracción de Metro\/Cercanías/);
    const ariaB = await page.locator(".halo-glyph.halo-b.halo-slot-south").getAttribute("aria-label");
    assert.match(ariaB, /retenido: la Lente excede el área de extracción geográfica/);
  } finally { await close(page); }
});

test("mobile 390x844: the withheld state fits, in both languages, with no horizontal overflow", async () => {
  const page = await openPage({ viewport: { width: 390, height: 844 } });
  try {
    for (const language of ["en", "es"]) {
      await page.locator("#languageSelect").selectOption(language);
      await place(page, "A", OUTSIDE, 900);
      const fit = await page.evaluate(() => {
        const foot = document.getElementById("mobilityFoot");
        const value = document.getElementById("mobilityValue");
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          footClipped: foot.scrollWidth > foot.clientWidth + 1,
          valueClipped: value.scrollWidth > value.clientWidth + 1,
          footText: foot.textContent.trim(),
        };
      });
      assert.equal(fit.overflowX, false, language);
      assert.equal(fit.footClipped, false, `${language}: ${fit.footText}`);
      assert.equal(fit.valueClipped, false, language);
    }
  } finally { await close(page); }
});

// ----------------------------------------------------- evidence export / URL

async function bundleOf(page) {
  await page.waitForFunction(() => Boolean(window.__HALO_REGRESSION__.k11Bundle()));
  const bundle = await page.evaluate(() => window.__HALO_REGRESSION__.k11Bundle());
  const file = (prefix) => JSON.parse(bundle.files.find((entry) => entry.name.startsWith(prefix)).text);
  return {
    reading: file("reading-"),
    sources: file("sources-"),
    readme: bundle.files.find((entry) => entry.name.startsWith("README-")).text,
  };
}
const mobilityValue = (reading) => reading.values.find((value) => value.id === "mobility");

test("export, PLACE inside the area: a valid count that carries the boundary and says completeness is not verified", async () => {
  const page = await openPage();
  try {
    await place(page, "A", SOL, 900);
    const { reading, sources, readme } = await bundleOf(page);
    const value = mobilityValue(reading);
    assert.equal(value.state, "VALID");
    assert.equal(value.value, 5);
    assert.equal(value.extraction_eligibility.state, "WITHIN_EXTRACTION_BOUNDS");
    assert.equal(value.extraction_eligibility.withheld, false);
    assert.equal(value.extraction_eligibility.is_coverage_evidence, false);
    assert.equal(value.extraction_eligibility.completeness, "NOT_VERIFIED");
    assert.equal(value.extraction_eligibility.bounds, undefined, "no unqualified top-level bounds");
    const expected = value.extraction_eligibility.expected_contract;
    assert.deepEqual(expected.bounds, RECORD.bounds);
    assert.equal(expected.is_coverage_evidence, false);
    assert.match(expected.origin, /MUNICIPAL_ENVELOPE/);
    const actual = value.extraction_eligibility.artifact_extraction;
    assert.equal(actual.status, "RECORDED_MATCHES_CONTRACT");
    assert.deepEqual(actual.recorded.bounds, RECORD.bounds);
    assert.deepEqual(actual.mismatched_fields, []);
    assert.match(actual.note, /not independently checked/);
    assert.match(value.extraction_eligibility.limitation, /completeness of the source is not verified/);
    const rail = sources.sources.find((source) => source.id === "rail");
    assert.equal(rail.extraction_bounds.is_coverage_evidence, false);
    assert.match(rail.interpretation_ceiling, /extraction rectangle/);
    assert.match(readme, /expected extraction boundary .*: W -3\.889, S 40\.312, E -3\.518, N 40\.644/);
  } finally { await close(page); }
});

test("export: a contradictory artefact record is reported as its ACTUAL metadata, never as the expected contract", async () => {
  const other = { west: -3.8, south: 40.3, east: -3.6, north: 40.5 };
  const contradictory = { ...FIXTURE, status: { ...FIXTURE.status, rail: { ...FIXTURE.status.rail, extraction: { ...RECORD, bounds: other, completeness: "VERIFIED" } } } };
  const page = await openPage({ fixture: contradictory });
  try {
    await place(page, "A", SOL, 900);
    const { reading } = await bundleOf(page);
    const value = mobilityValue(reading);
    assert.equal(value.state, "WITHHELD");
    assert.equal(value.value, null);
    assert.equal(value.extraction_eligibility.state, "EXTRACTION_BOUNDS_UNKNOWN");
    assert.deepEqual(value.extraction_eligibility.expected_contract.bounds, RECORD.bounds);
    const actual = value.extraction_eligibility.artifact_extraction;
    assert.equal(actual.status, "RECORDED_CONTRADICTS_CONTRACT");
    assert.deepEqual(actual.recorded.bounds, other);
    assert.equal(actual.recorded.completeness, "VERIFIED");
    assert.deepEqual(actual.mismatched_fields.sort(), ["bounds", "completeness"]);
  } finally { await close(page); }
});

test("export: an artefact that records no extraction metadata is UNVERIFIED and shows no recorded bounds", async () => {
  const missing = { ...FIXTURE, status: { ...FIXTURE.status, rail: { ok: true, count: 3, error: null } } };
  const page = await openPage({ fixture: missing });
  try {
    await place(page, "A", SOL, 900);
    const { reading } = await bundleOf(page);
    const value = mobilityValue(reading);
    assert.equal(value.state, "WITHHELD");
    assert.equal(value.extraction_eligibility.state, "EXTRACTION_BOUNDS_UNKNOWN");
    const actual = value.extraction_eligibility.artifact_extraction;
    assert.equal(actual.status, "UNVERIFIED_NOT_RECORDED");
    assert.equal(actual.recorded, null);
    assert.match(actual.note, /does not record its extraction boundary/);
    assert.equal(value.extraction_eligibility.completeness, "NOT_VERIFIED");
  } finally { await close(page); }
});

test("export, PLACE beyond the area: WITHHELD with a reason, no value, no zero, boundary attached", async () => {
  const page = await openPage();
  try {
    await place(page, "A", OUTSIDE, 900);
    const { reading, readme } = await bundleOf(page);
    const value = mobilityValue(reading);
    assert.equal(value.state, "WITHHELD");
    assert.equal(value.value, null);
    assert.equal(value.display, null);
    assert.equal(value.withheld_reason, "geographic extraction bounds");
    assert.equal(value.extraction_eligibility.state, "OUTSIDE_EXTRACTION_BOUNDS");
    assert.equal(value.extraction_eligibility.withheld, true);
    assert.match(readme, /Mobility nodes \[LENS_CIRCLE\]: WITHHELD \(geographic extraction bounds\)/);
    assert.doesNotMatch(JSON.stringify(value), /"value":\s*(0|1)\b/);
  } finally { await close(page); }
});

test("export, COMPARE: A's value, B withheld, both eligibility states attached", async () => {
  const page = await openPage();
  try {
    await openCompare(page);
    await place(page, "A", SOL, 900);
    await place(page, "B", OUTSIDE, 900);
    await page.evaluate(() => window.__HALO_REGRESSION__.enterMode("COMPARE"));
    const { reading } = await bundleOf(page);
    const value = mobilityValue(reading);
    assert.equal(value.state, "WITHHELD");
    assert.equal(value.a_value, 5);
    assert.equal(value.b_value, null);
    assert.equal(value.delta, null);
    assert.equal(value.extraction_eligibility.a_state, "WITHIN_EXTRACTION_BOUNDS");
    assert.equal(value.extraction_eligibility.b_state, "OUTSIDE_EXTRACTION_BOUNDS");
    assert.match(value.withheld_reason, /geographic extraction bounds/);
  } finally { await close(page); }
});

test("the share URL stores no geographic status and restores the same withheld reading deterministically", async () => {
  const page = await openPage();
  let shareUrl;
  try {
    await place(page, "A", OUTSIDE, 900);
    shareUrl = await page.evaluate(() => window.__HALO_REGRESSION__.k11Url());
    assert.doesNotMatch(shareUrl, /extraction|withheld|WITHIN|OUTSIDE|PARTIAL/i);
  } finally { await close(page); }
  const restoreUrl = new URL(shareUrl);
  restoreUrl.searchParams.set("haloRegressionTest", "1");
  const restored = await openPage({ url: restoreUrl.toString() });
  try {
    await restored.waitForFunction(() => window.__HALO_REGRESSION__.k11Restored() === true);
    assert.equal((await card(restored)).value, "Withheld");
  } finally { await close(restored); }
});

// -------------------------------- #290 P0: an external BiciMAD outage ---------
//
// A publication that survives an EMT outage must not buy that continuity with a
// fabricated reading. With the bike layer declared unavailable by a transport
// failure, the app must show an explicit unavailable state (never a zero and
// never older data presented as current), the combined mobility aggregate that
// needs BiciMAD must be withheld, and Metro and Cercanías must stay readable as
// independent networks.
const OUTAGE_FIXTURE = {
  ...FIXTURE,
  layers: { ...FIXTURE.layers, bike: [] },
  status: {
    bike: {
      ok: false, count: 0, error: "fetch failed",
      degradation_reason: "external_transport_failure",
      degradation_class: "transport_connection_failed",
    },
    rail: FIXTURE.status.rail,
  },
};

test("a declared BiciMAD outage shows an explicit unavailable state, never a zero", async () => {
  const page = await openPage({ fixture: OUTAGE_FIXTURE });
  await place(page, "A", SOL, 900);
  const reading = await card(page);
  // "No data" is the SOURCE state in this app's vocabulary, distinct from
  // "Withheld" (a geographic truncation) and from a genuine observed zero.
  assert.equal(reading.value, "No data", "an unreachable publisher is not a zero and not a truncation");
  assert.equal(reading.abstain, true);
  assert.equal(await page.evaluate(() => window.__visiblePoints().filter((p) => p.type === "bike").length), 0,
    "no bike record is invented, and no older sample is substituted");
  await close(page);
});

test("a declared BiciMAD outage leaves Metro and Cercanías readable as independent networks", async () => {
  const page = await openPage({ fixture: OUTAGE_FIXTURE });
  await place(page, "A", SOL, 900);

  const filter = page.locator("#railModeFilter");
  assert.equal(await filter.isVisible(), true, "the rail filter does not disappear with the bike layer");
  assert.equal(await filter.isDisabled(), false);
  const options = await page.evaluate(() =>
    [...document.querySelectorAll("#railModeFilter option")].map((o) => `${o.value}:${o.textContent.trim()}`));
  assert.ok(options.some((o) => /^metro:.*4$/.test(o)), options.join(" | "));
  assert.ok(options.some((o) => /^cercanias:.*2$/.test(o)), options.join(" | "));

  const railCount = () => page.evaluate(() => window.__visiblePoints().filter((p) => p.type === "rail").length);
  for (const [mode, expected] of [["metro", 4], ["cercanias", 2], ["all", 6]]) {
    await filter.selectOption(mode);
    await page.waitForFunction((n) => window.__visiblePoints().filter((p) => p.type === "rail").length === n, expected);
    assert.equal(await railCount(), expected, `${mode} is still readable on its own during the outage`);
  }
  await close(page);
});
