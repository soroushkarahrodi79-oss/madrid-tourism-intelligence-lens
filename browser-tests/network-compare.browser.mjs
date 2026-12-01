// Level 2C — A/B compare and the snap band in the real browser (T10,
// docs/NETWORK_COMPARE_V1.md §6.3, docs/NETWORK_REACH_V1.md §5). The networks here are
// SYNTHETIC, served by route interception for both the public files and the local build.
// Proves: compare is opt-in; every figure on screen is the pure core's; the three states
// are drawn and the legend carries colour AND stroke pattern; the legend does not rank;
// the comparison record is never exported, local included; abstentions show no figure;
// the band is reported only when the core says so and never becomes a shape; the phone
// layout fits. No real data and no network access.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { compareReachFrom } from "../js/network-compare.js";
import { fromUtm30, prepareFacilities, prepareGraph, reachBand, reachFrom, toUtm30 } from "../js/network-reach.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { ".css": "text/css", ".geojson": "application/geo+json", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const target = path.resolve(ROOT, pathname === "/" ? "index.html" : pathname.slice(1));
  if (!target.startsWith(`${ROOT}${path.sep}`)) return response.writeHead(403).end();
  fs.readFile(target, (error, content) => (error
    ? response.writeHead(404).end()
    : response.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream" }).end(content)));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const browser = await chromium.launch({ headless: true });
test.after(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
});

// ---------------------------------------------------------------- fixtures
// An official address inside San Isidro, so the covered-area guard is satisfied.
const CENTRE = { lon: -3.736444, lat: 40.39195 };
const [cx, cy] = toUtm30(CENTRE.lon, CENTRE.lat).map(Math.round);
const lonlat = (x, y) => { const [lon, lat] = fromUtm30(x, y); return { lon, lat }; };

// 1) A 100 m street grid, 1.2 km wide: two points on it reach overlapping networks.
const SIDE = 13;
const gridNodes = [];
const gridEdges = [];
for (let j = 0; j < SIDE; j += 1) for (let i = 0; i < SIDE; i += 1) gridNodes.push(i * 10000, j * 10000);
for (let j = 0; j < SIDE; j += 1) {
  for (let i = 0; i < SIDE; i += 1) {
    if (i + 1 < SIDE) gridEdges.push(j * SIDE + i, j * SIDE + i + 1);
    if (j + 1 < SIDE) gridEdges.push(j * SIDE + i, (j + 1) * SIDE + i);
  }
}
const GRID = {
  graph: { schema: "network-reach-graph/1", area_id: "BARRIO:113", crs: "EPSG:25830", unit: "cm", origin_m: [cx - 600, cy - 600], nodes: gridNodes, edges: gridEdges, osm: { state_date: "SYNTHETIC", archive_doi: null }, licence: "synthetic", attribution: "synthetic grid" },
  facilities: { schema: "network-reach-facilities/1", area_id: "BARRIO:113", source: { dataset: "synthetic" }, facilities: [
    { id: "a", title: "Junto a A", x: cx + 5, y: cy + 5 },
    { id: "b", title: "Junto a B", x: cx + 305, y: cy + 5 },
    { id: "mid", title: "En medio", x: cx + 150, y: cy + 5 },
    { id: "off", title: "Lejos de la red", x: cx + 150, y: cy + 150 },
  ] },
};
// 2) Two parallel streets 20 m apart joined only at their far end (the T04 fixture):
// a point midway is 10 m from both, but 220 m away on foot. That is a band worth saying.
const PARALLEL = {
  graph: { schema: "network-reach-graph/1", area_id: "BARRIO:113", crs: "EPSG:25830", unit: "cm", origin_m: [cx, cy], nodes: [0, 0, 10000, 0, 0, 2000, 10000, 2000], edges: [0, 1, 2, 3, 1, 3], osm: { state_date: "SYNTHETIC", archive_doi: null }, licence: "synthetic", attribution: "synthetic parallel" },
  facilities: { schema: "network-reach-facilities/1", area_id: "BARRIO:113", source: { dataset: "synthetic" }, facilities: [
    { id: "onA", title: "En la calle A", x: cx, y: cy },
  ] },
};

const bytes = (value) => Buffer.from(JSON.stringify(value));
const sha = (buffer) => createHash("sha256").update(buffer).digest("hex");
const geography = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "geography", "madrid_admin.geojson"), "utf8"));
const area = geography.features.find((f) => f.properties.geography_level === "barrio" && f.properties.official_id === "113");

function fixture(kind) {
  const source = kind === "parallel" ? PARALLEL : GRID;
  const graphBytes = bytes(source.graph);
  const facilityBytes = bytes(source.facilities);
  const graph = prepareGraph(source.graph);
  const base = { id: "BARRIO:113", name: "San Isidro (sintético)", max_reach_m: 1000 };
  return {
    graphBytes,
    facilityBytes,
    // The same context the view builds, so Node and the browser compute from one input.
    context: { graph, facilities: prepareFacilities(graph, source.facilities), area, fingerprints: { graph: sha(graphBytes), facilities: sha(facilityBytes) }, sources: source.facilities.source },
    local: { schema: "network-reach-manifest/1", publication_status: "LOCAL_ONLY", areas: [{ ...base,
      graph: { path: "data/network/local/reach/graph.json", sha256: sha(graphBytes) },
      facilities: { path: "data/network/local/reach/facilities.json", sha256: sha(facilityBytes) } }] },
    public: { schema: "network-reach-manifest/1", publication_status: "PUBLIC", export: "DISABLED", areas: [{ ...base,
      graph: { path: "data/network/reach/network/graph.json", sha256: sha(graphBytes), licence: "ODbL-1.0" },
      facilities: { path: "data/network/reach/municipal/facilities.json", sha256: sha(facilityBytes), licence: "CC-BY-4.0" } }],
      documents: { network_licence: "data/network/reach/network/LICENSE.md", network_readme: "data/network/reach/network/README.md", municipal_readme: "data/network/reach/municipal/README.md", checksums: "data/network/reach/SHA256SUMS" } },
  };
}

// ---------------------------------------------------------------- harness
async function open(t, { viewport = { width: 1366, height: 900 }, kind = "grid", local = false, lang = "es" } = {}) {
  const data = fixture(kind);
  const browserContext = await browser.newContext({ viewport, acceptDownloads: true, hasTouch: viewport.width < 600 });
  t.after(() => browserContext.close());
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error.message)));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    const isPublic = url.pathname.startsWith("/data/network/reach/");
    if (!isPublic && !url.pathname.startsWith("/data/network/local/reach/")) return route.continue();
    const name = url.pathname.split("/").pop();
    const body = name === "manifest.json" ? bytes(isPublic ? data.public : data.local) : name === "graph.json" ? data.graphBytes : data.facilityBytes;
    return route.fulfill({ contentType: "application/json", body });
  });
  // ?networkReach=1 on a loopback host is the local mode; without it, the public one.
  await page.goto(`http://127.0.0.1:${port}/?lg=${lang}${local ? "&networkReach=1" : ""}`, { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__NETWORK_REACH__));
  await page.waitForTimeout(400);
  const later = page.locator("[data-tutorial-later]");
  if (await later.count()) await later.click();
  await page.selectOption("#languageSelect", lang);
  await page.evaluate(() => window.__NETWORK_REACH__.setOn(true));
  await page.waitForFunction(() => !["LOADING", null].includes(window.__NETWORK_REACH__.snapshot().status));
  return { page, errors, data };
}
const snap = (page) => page.evaluate(() => window.__NETWORK_REACH__.snapshot());
const setPoint = (page, which, { lat, lon }) => page.evaluate(([w, a, b]) => window.__NETWORK_REACH__[w === "b" ? "setPointB" : "setPoint"](a, b), [which, lat, lon]);
const text = (page) => page.locator("#reachPanel").textContent();

const A = lonlat(cx, cy + 5);
const B = lonlat(cx + 300, cy + 5);

// ---------------------------------------------------------------- tests
test("compare is opt-in: nothing of it until it is asked for, and B is needed before comparing", async (t) => {
  const { page, errors } = await open(t);
  assert.equal((await snap(page)).compare, false);
  assert.equal(await page.locator("#reachCompareToggle").count(), 1, "the switch is offered");
  assert.equal(await page.locator("#reachPickB").count(), 0, "no second-point controls while it is off");
  assert.equal(await page.locator("#reachCompareRun").count(), 0);
  await setPoint(page, "a", A);
  await page.click("#reachPreset300");
  await page.click("#reachCompute");
  assert.deepEqual((await snap(page)).result.summary, reachFrom(fixture("grid").context, A.lon, A.lat, 300).summary);
  await page.click("#reachCompareToggle");
  assert.equal((await snap(page)).compare, true);
  assert.equal(await page.locator("#reachCompareRun").isDisabled(), true, "no comparison without B");
  await setPoint(page, "b", B);
  assert.equal(await page.locator("#reachCompareRun").isDisabled(), false);
  // Choosing B drops the single-origin result: a figure belongs to one exact pair.
  assert.equal((await snap(page)).result, null);
  // Switching compare off removes B and leaves the card as it was.
  await page.click("#reachCompareToggle");
  const off = await snap(page);
  assert.equal(off.compare, false);
  assert.equal(off.pointB, null);
  assert.equal(await page.locator('[data-compare="ok"]').count(), 0);
  assert.deepEqual(errors, []);
});

test("every comparison figure is the pure core's, and the three states are both drawn and labelled", async (t) => {
  const { page, errors, data } = await open(t);
  await setPoint(page, "a", A);
  await setPoint(page, "b", B);
  await page.click("#reachPreset300");
  await page.click("#reachCompareToggle");
  await page.click("#reachCompareRun");
  const state = await snap(page);
  const core = compareReachFrom(data.context, { a: A, b: B }, 300);
  assert.equal(core.status, "OK");
  assert.equal(state.comparison.status, "OK");
  assert.deepEqual(state.comparison.network, core.network);
  assert.deepEqual(state.comparison.between, core.between);
  assert.deepEqual(state.comparison.differences, core.differences);
  assert.deepEqual(state.comparison.facility_counts, core.facilities.counts);
  assert.deepEqual(state.comparison.pieces, { shared: core.pieces.shared.length, only_a: core.pieces.only_a.length, only_b: core.pieces.only_b.length });
  for (const key of ["shared", "only_a", "only_b"]) assert.ok(core.pieces[key].length > 0, `${key} has geometry in this fixture`);
  // The screen shows the core's own numbers, not a re-derived figure.
  const shown = await page.locator('[data-row="shared"] .reach-compare-value').textContent();
  assert.equal(shown, `${(core.network.shared_m / 1000).toLocaleString("es-ES", { maximumFractionDigits: 2 })} km`);
  assert.equal(await page.locator('[data-row="union"]').count(), 1);
  assert.equal(await page.locator('[data-row="diff_relative"]').count(), 1);
  // Colour never carries the meaning alone: each swatch has its own stroke, and the two
  // exclusive states also differ by dash pattern, for anyone who cannot tell the hues.
  await page.click('[data-part="compare-legend"] summary');
  const swatches = await page.locator('[data-part="compare-legend"] .net-ev-glyph line').evaluateAll((lines) => lines.map((l) => ({ stroke: l.getAttribute("stroke"), dash: l.getAttribute("stroke-dasharray") })));
  assert.equal(swatches.length, 3);
  assert.equal(new Set(swatches.map((s) => s.stroke)).size, 3, "three distinct strokes");
  assert.equal(swatches.filter((s) => s.dash).length, 2, "the exclusive states carry a pattern too");
  assert.deepEqual(errors, []);
});

test("the comparison never ranks the origins, and its record is not exported in either mode", async (t) => {
  for (const local of [false, true]) {
    const { page, errors } = await open(t, { local });
    await setPoint(page, "a", A);
    await setPoint(page, "b", B);
    await page.click("#reachCompareToggle");
    await page.click("#reachCompareRun");
    const body = await text(page);
    assert.match(body, /No dice cuál es mejor/, `intro states what it does not say (local=${local})`);
    assert.match(body, /La leyenda no ordena los puntos/, `the legend does not rank (local=${local})`);
    assert.match(body, /no hay índice compuesto|No hay índice compuesto/i, `no composite index (local=${local})`);
    assert.doesNotMatch(body, /mejor punto|peor punto|más accesible|ranking|puntuación/i, `no verdict wording (local=${local})`);
    assert.equal(await page.locator(".reach-compare-export-off").count(), 1, `the comparison export is declared off (local=${local})`);
    assert.equal(await page.locator('.reach-compare-export-off[data-export="disabled"]').count(), 1);
    assert.match(body, /pregunta 4b/, `it says why (local=${local})`);
    // There is no button and no global to pull the record out of, local included.
    assert.equal(await page.evaluate(() => Object.keys(window).some((k) => /COMPARE_RECORD/i.test(k))), false);
    assert.deepEqual(errors, []);
  }
});

test("abstentions: the reason is shown with the engine's own words, and no figure is", async (t) => {
  const { page, errors } = await open(t);
  await setPoint(page, "a", A);
  await setPoint(page, "b", A);
  await page.click("#reachCompareToggle");
  await page.click("#reachCompareRun");
  let state = await snap(page);
  assert.equal(state.comparison.status, "ABSTAIN");
  assert.deepEqual(state.comparison.reasons, ["IDENTICAL_ORIGINS"]);
  assert.equal(await page.locator('[data-reason="IDENTICAL_ORIGINS"]').count(), 1);
  assert.equal(await page.locator(".reach-compare-value").count(), 0, "an abstention shows no number");
  // A B inside the barrio but with no segment within 30 m: the engine's reason reaches
  // the card, and it is not read as "no access".
  const far = lonlat(cx + 150, cy + 150);
  await setPoint(page, "b", far);
  await page.click("#reachCompareRun");
  state = await snap(page);
  assert.deepEqual(state.comparison.reasons, ["ORIGIN_B_NOT_EVALUABLE"]);
  const shown = await page.locator('[data-reason="ORIGIN_B_NOT_EVALUABLE"]').textContent();
  assert.match(shown, /no es evaluable/);
  assert.match(shown, /No significa que no haya acceso/, "the engine's own wording is carried over");
  assert.equal(await page.locator(".reach-compare-value").count(), 0);
  assert.deepEqual(errors, []);
});

test("the snap band is reported only when the core says so, and never becomes a shape", async (t) => {
  const { page, errors, data } = await open(t, { kind: "parallel" });
  // 10 m from both streets: a tie, 220 m apart on foot.
  const tie = lonlat(cx, cy + 10);
  await setPoint(page, "a", tie);
  await page.click("#reachPreset500");
  await page.click("#reachCompute");
  const state = await snap(page);
  // The reference uses the very point the view uses: reachFrom rounds the query to 7
  // decimals before projecting, and at a 10 m tie a centimetre decides which street
  // wins. That is the instability this notice exists for, so the test must not hide it.
  const engine = reachFrom(data.context, tie.lon, tie.lat, 500);
  const core = reachBand(data.context.graph, data.context.facilities, engine.point[0], engine.point[1], 500);
  assert.equal(core.report, true);
  assert.ok(core.nearest_facility.band_m > 200, "the two streets are 220 m apart on foot");
  assert.deepEqual(state.band.nearest_facility, core.nearest_facility);
  assert.deepEqual([state.band.tolerance_m, state.band.threshold_m], [1, 5]);
  assert.equal(await page.locator('[data-band="report"]').count(), 1);
  const notice = await page.locator('[data-band="report"]').textContent();
  assert.match(notice, /Sensibilidad del enganche/);
  assert.match(notice, /no es una zona alcanzable/, "it says the band is not an area");
  // The headline figure is still the engine's: the band is a notice, not a new number.
  assert.deepEqual(state.result.summary, engine.summary);
  assert.ok(Number.isFinite(state.timings.band_ms), "its cost is measured, not assumed");
  // 9 m from one street and 11 m from the other: no tie, so nothing to say.
  await setPoint(page, "a", lonlat(cx, cy + 9));
  await page.click("#reachCompute");
  assert.equal((await snap(page)).band.report, false);
  assert.equal(await page.locator('[data-band="report"]').count(), 0, "below the threshold the card stays quiet");
  assert.deepEqual(errors, []);
});

test("both languages, and the phone layout fits", async (t) => {
  const { page: english, errors: englishErrors } = await open(t, { lang: "en" });
  await setPoint(english, "a", A);
  await setPoint(english, "b", B);
  await english.click("#reachCompareToggle");
  await english.click("#reachCompareRun");
  const body = await english.locator("#reachPanel").textContent();
  assert.match(body, /Compare two points \(A and B\)/);
  assert.match(body, /Reachable from both/);
  assert.match(body, /does not rank the points/);
  assert.doesNotMatch(body, /Alcanzable por los dos|No dice cuál/, "no Spanish under an English interface");
  assert.deepEqual(englishErrors, []);

  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    const { page, errors } = await open(t, { viewport });
    await setPoint(page, "a", A);
    await setPoint(page, "b", B);
    await page.click("#reachCompareToggle");
    await page.click("#reachCompareRun");
    await page.waitForTimeout(600);
    const size = JSON.stringify(viewport);
    const overflow = await page.evaluate(() => {
      const panel = document.querySelector("#reachPanel");
      return { right: panel.getBoundingClientRect().right, width: panel.scrollWidth - panel.clientWidth };
    });
    assert.ok(overflow.right <= viewport.width + 1, `the card stays on screen ${size}`);
    assert.ok(overflow.width <= 1, `no sideways scroll inside the card ${size}`);
    assert.equal(await page.locator('[data-compare="ok"]').count(), 1, size);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `no page-wide sideways scroll ${size}`);
    assert.deepEqual(errors, []);
  }
});
