// Level 2B — network reach from a point, in a real browser. The network here is a
// SYNTHETIC grid served by route interception, for both the public files
// (data/network/reach/) and the local build. Proves: OFF fetches nothing; the public
// mode offers downloads and licences and disables the export; the click that picks the
// origin moves no Lens; card and dossier agree with the pure engine; abstentions
// show no figure; a tampered file is refused; the phone layout fits.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { prepareFacilities, prepareGraph, reachFrom, toUtm30, verifyReachDossier } from "../js/network-reach.js";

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

// A 100 m street grid, 1.2 km wide, around an official address inside San Isidro.
const CENTRE = { lon: -3.736444, lat: 40.39195 };
const [cx, cy] = toUtm30(CENTRE.lon, CENTRE.lat).map(Math.round);
const SIDE = 13;
const nodes = [];
const edges = [];
for (let j = 0; j < SIDE; j += 1) for (let i = 0; i < SIDE; i += 1) nodes.push(i * 10000, j * 10000);
for (let j = 0; j < SIDE; j += 1) {
  for (let i = 0; i < SIDE; i += 1) {
    if (i + 1 < SIDE) edges.push(j * SIDE + i, j * SIDE + i + 1);
    if (j + 1 < SIDE) edges.push(j * SIDE + i, (j + 1) * SIDE + i);
  }
}
const graphJson = { schema: "network-reach-graph/1", area_id: "BARRIO:113", crs: "EPSG:25830", unit: "cm", origin_m: [cx - 600, cy - 600], nodes, edges, osm: { state_date: "SYNTHETIC", archive_doi: null }, licence: "synthetic", attribution: "synthetic grid" };
const facilityJson = { schema: "network-reach-facilities/1", area_id: "BARRIO:113", source: { dataset: "synthetic" }, facilities: [
  { id: "a", title: "Cercana", x: cx + 100, y: cy + 5 },
  { id: "b", title: "En diagonal", x: cx + 200, y: cy + 200 },
] };
const bytes = (value) => Buffer.from(JSON.stringify(value));
const sha = (buffer) => createHash("sha256").update(buffer).digest("hex");
const graphBytes = bytes(graphJson);
const facilityBytes = bytes(facilityJson);
const manifest = { schema: "network-reach-manifest/1", publication_status: "LOCAL_ONLY", areas: [{ id: "BARRIO:113", name: "San Isidro (sintético)", max_reach_m: 1000,
  graph: { path: "data/network/local/reach/graph.json", sha256: sha(graphBytes) },
  facilities: { path: "data/network/local/reach/facilities.json", sha256: sha(facilityBytes) } }] };
const publicManifest = { schema: "network-reach-manifest/1", publication_status: "PUBLIC", export: "DISABLED", areas: [{ ...manifest.areas[0],
  graph: { path: "data/network/reach/network/graph.json", sha256: sha(graphBytes), licence: "ODbL-1.0" },
  facilities: { path: "data/network/reach/municipal/facilities.json", sha256: sha(facilityBytes), licence: "CC-BY-4.0" } }],
  documents: { network_licence: "data/network/reach/network/LICENSE.md", network_readme: "data/network/reach/network/README.md", municipal_readme: "data/network/reach/municipal/README.md", checksums: "data/network/reach/SHA256SUMS" } };
const geography = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "geography", "madrid_admin.geojson"), "utf8"));
const graph = prepareGraph(graphJson);
const context = { graph, facilities: prepareFacilities(graph, facilityJson), area: geography.features.find((f) => f.properties.geography_level === "barrio" && f.properties.official_id === "113"), fingerprints: { graph: sha(graphBytes), facilities: sha(facilityBytes) }, sources: facilityJson.source };

async function open(t, { flag = true, viewport = { width: 1366, height: 900 }, mode = "ok" } = {}) {
  const browserContext = await browser.newContext({ viewport, acceptDownloads: true, hasTouch: viewport.width < 600 });
  t.after(() => browserContext.close());
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(String(error.message)));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    requests.push(url.pathname);
    const isPublic = url.pathname.startsWith("/data/network/reach/");
    if (!isPublic && !url.pathname.startsWith("/data/network/local/reach/")) return route.continue();
    if (mode === "missing") return route.fulfill({ status: 404, body: "Not found" });
    const name = url.pathname.split("/").pop();
    const graphBody = mode === "tampered" ? bytes({ ...graphJson, nodes: [...nodes.slice(0, -1), 1] }) : graphBytes;
    const body = name === "manifest.json" ? bytes(isPublic ? publicManifest : manifest) : name === "graph.json" ? graphBody : facilityBytes;
    return route.fulfill({ contentType: "application/json", body });
  });
  await page.goto(`http://127.0.0.1:${port}/?lg=es${flag ? "&networkReach=1" : ""}`, { waitUntil: "load" });
  if (flag) await page.waitForFunction(() => Boolean(window.__NETWORK_REACH__));
  await page.waitForTimeout(400);
  const later = page.locator("[data-tutorial-later]");
  if (await later.count()) await later.click();
  await page.selectOption("#languageSelect", "es");
  return { page, errors, requests };
}
const snap = (page) => page.evaluate(() => window.__NETWORK_REACH__.snapshot());
async function turnOn(page) {
  await page.waitForFunction(() => Boolean(window.__NETWORK_REACH__));
  await page.evaluate(() => window.__NETWORK_REACH__.setOn(true));
  await page.waitForFunction(() => !["LOADING", null].includes(window.__NETWORK_REACH__.snapshot().status));
}
const sharedState = (page) => page.evaluate(() => new URLSearchParams(window.location.search).get("s"));
const setPoint = (page, lat, lon) => page.evaluate(([a, b]) => window.__NETWORK_REACH__.setPoint(a, b), [lat, lon]);

test("the network-origin picker and map tools hand off the next click without changing either reading", async (t) => {
  const { page, errors } = await open(t);
  await turnOn(page);
  await page.locator("#reachPick").click();
  assert.equal((await snap(page)).picking, "a");
  await page.locator("#mapNavigationToggle").click();
  await page.locator("#mapPan").click();
  assert.equal((await snap(page)).picking, null);
  assert.equal((await snap(page)).point, null);
  assert.equal(await page.locator("#map").getAttribute("data-map-tool"), "pan");
  await page.locator("#reachPick").click();
  assert.equal((await snap(page)).picking, "a");
  assert.equal(await page.locator("#map").getAttribute("data-map-tool"), "explore");
  assert.equal(await page.locator("#map").evaluate((node) => getComputedStyle(node).cursor), "crosshair");
  await page.locator("#reachPick").press("Escape");
  assert.equal((await snap(page)).picking, null);
  assert.equal((await snap(page)).point, null);
  assert.deepEqual(errors, []);
});

test("public release: nothing fetched until switched on; then public files, licences and downloads, no export", async (t) => {
  const { page, requests, errors } = await open(t, { flag: false });
  await page.waitForFunction(() => Boolean(window.__NETWORK_REACH__));
  assert.equal(await page.locator("#reachToggle").count(), 1);
  assert.equal(await page.locator("#reachPanel").isHidden(), true);
  assert.equal(requests.some((p) => /\/data\/network\/(reach|local)\//.test(p)), false, "nothing is fetched while OFF");
  await turnOn(page);
  const state = await snap(page);
  assert.equal(state.mode, "public");
  assert.equal(state.status, "READY");
  assert.equal(requests.some((p) => p.startsWith("/data/network/local/")), false, "the public mode never reads the local build");
  assert.ok(requests.includes("/data/network/reach/manifest.json"));
  await setPoint(page, CENTRE.lat, CENTRE.lon);
  await page.click("#reachPreset300");
  await page.click("#reachCompute");
  assert.deepEqual((await snap(page)).result.summary, reachFrom(context, CENTRE.lon, CENTRE.lat, 300).summary);
  assert.equal(await page.locator("#reachExport").count(), 0, "no per-point export on the public release");
  assert.equal(await page.locator('[data-export="disabled"]').count(), 1);
  assert.equal(await page.evaluate(() => window.__NETWORK_REACH__.exportDossier()), null);
  const links = await page.locator(".reach-links a").evaluateAll((as) => Object.fromEntries(as.map((a) => [a.dataset.link, a.getAttribute("href")])));
  assert.deepEqual(links, {
    graph: "data/network/reach/network/graph.json", licence: "data/network/reach/network/LICENSE.md", readme: "data/network/reach/network/README.md",
    facilities: "data/network/reach/municipal/facilities.json", municipalReadme: "data/network/reach/municipal/README.md", checksums: "data/network/reach/SHA256SUMS",
  });
  assert.match(await page.locator("#reachPanel").textContent(), /ODbL 1\.0[\s\S]*CC BY 4\.0[\s\S]*no una garantía jurídica/);
  assert.match(await page.locator("#map .leaflet-control-attribution").textContent(), /OpenStreetMap[\s\S]*ODbL/);
  assert.deepEqual(errors, []);
});

// The ODbL notice is never hidden, names OpenStreetMap exactly once and speaks the
// interface language; over a basemap that does not credit OSM it carries the full credit.
test("attribution: one OSM credit, in the interface language, full when the basemap does not credit OSM", async (t) => {
  const { page, errors } = await open(t, { flag: false });
  const credit = page.locator("#map .leaflet-control-attribution");
  const osmLinks = () => credit.locator('a[href^="https://www.openstreetmap.org/copyright"]').count();
  await turnOn(page);
  let text = await credit.textContent();
  assert.equal(text.match(/OpenStreetMap/g).length, 1, text);
  assert.match(text, /Red peatonal: ODbL/);
  assert.equal(await credit.locator('a[href*="opendatacommons.org/licenses/odbl"]').count(), 1, "the licence is linked");
  await page.selectOption("#languageSelect", "en");
  await page.waitForFunction(() => /Walking network/.test(document.querySelector("#map .leaflet-control-attribution").textContent));
  text = await credit.textContent();
  assert.doesNotMatch(text, /Red peatonal/, "no Spanish credit under an English interface");
  assert.equal(text.match(/OpenStreetMap/g).length, 1, text);
  // Satellite credits Esri only: the network then carries the whole OSM credit itself.
  // Its tiles are served blank here; an aborted tile would make the app fall back to OSM.
  const blank = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
  await page.route("https://server.arcgisonline.com/**", (route) => route.fulfill({ contentType: "image/png", body: blank }));
  await page.selectOption("#basemapSelect", "satellite");
  await page.waitForFunction(() => /Walking network: © OpenStreetMap \(ODbL\)/.test(document.querySelector("#map .leaflet-control-attribution").textContent));
  assert.equal(await osmLinks(), 1);
  await page.selectOption("#basemapSelect", "light");
  await page.waitForFunction(() => /Walking network: ODbL/.test(document.querySelector("#map .leaflet-control-attribution").textContent));
  assert.equal(await osmLinks(), 1);
  await page.evaluate(() => window.__NETWORK_REACH__.setOn(false));
  assert.doesNotMatch(await credit.textContent(), /Walking network|Red peatonal/, "switched off, the network credit goes");
  assert.deepEqual(errors, []);
});

test("phone attribution: readable and linked, clear of controls, the card and the origin", async (t) => {
  const hit = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    const { page, errors } = await open(t, { flag: false, viewport });
    await turnOn(page);
    await setPoint(page, CENTRE.lat, CENTRE.lon);
    await page.click("#reachPreset500");
    await page.click("#reachCompute");
    await page.waitForTimeout(1200);
    const credit = await page.locator("#map .leaflet-control-attribution").boundingBox();
    const size = JSON.stringify(viewport);
    assert.ok(credit.x >= 0 && credit.x + credit.width <= viewport.width, size);
    assert.ok(await page.locator("#map .leaflet-control-attribution a[href]").count() >= 2, size);
    assert.ok(Number.parseFloat(await page.locator("#map .leaflet-control-attribution").evaluate((n) => getComputedStyle(n).fontSize)) >= 12, size);
    for (const selector of ["header", ".leaflet-control-zoom", "#mobileLayersButton", "#spatialToolsToggle", "#reachPanel", ".reach-origin"]) {
      const other = await page.locator(selector).first().boundingBox();
      assert.ok(other, `${selector} on screen at ${size}`);
      assert.ok(!hit(credit, other), `attribution over ${selector} at ${size}: ${JSON.stringify({ credit, other })}`);
    }
    assert.deepEqual(errors, []);
  }
});

test("pick on the map, compute, read, export: card and dossier agree with the engine", async (t) => {
  const { page, errors } = await open(t);
  await turnOn(page);
  assert.equal((await snap(page)).status, "READY");
  assert.equal(await page.locator("#reachCompute").isDisabled(), true, "no point, nothing to compute");
  await page.waitForTimeout(1200);
  // The covered barrio is on screen as soon as the tool opens, not behind the card.
  const [area, card0, side0] = await Promise.all(["path.reach-area", "#reachPanel", "#analysisPanel"].map((s) => page.locator(s).boundingBox()));
  assert.ok(area.x >= card0.x + card0.width && area.x + area.width <= side0.x, JSON.stringify({ area, card0, side0 }));

  // Picking by click chooses the origin and moves no Lens.
  const before = await sharedState(page);
  await page.click("#reachPick");
  const mapBox = await page.locator("#map").boundingBox();
  await page.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
  await page.waitForTimeout(600);
  assert.equal((await snap(page)).picking, null, "picking now names the target origin, and the click cleared it");
  assert.ok((await snap(page)).point, "a point was chosen");
  assert.equal(await sharedState(page), before, "the Lens did not move");

  await setPoint(page, CENTRE.lat, CENTRE.lon);
  await page.click("#reachPreset300");
  await page.click("#reachCompute");
  const state = await snap(page);
  const expected = reachFrom(context, CENTRE.lon, CENTRE.lat, 300);
  assert.equal(state.result.status, "OK");
  assert.deepEqual(state.result.summary, expected.summary);
  assert.equal(state.result.pieces, expected.pieces.length);
  const shown = expected.facilities.filter((f) => f.class !== "OUTSIDE").length;
  assert.match(await page.locator(".reach-counts").textContent(), new RegExp(`En línea recta: ${expected.summary.facilities_by_straight_line} · por red: ${expected.summary.facilities_by_network}`));
  assert.equal(await page.locator(".reach-list li").count(), shown);
  assert.equal(await page.locator(".reach-facility").count(), shown);
  assert.equal(await page.locator("path.reach-circle").count(), 1);
  assert.match(await page.locator("#reachPanel").textContent(), /no un tiempo de viaje/);
  // The three things a reader must know sit next to the result, not behind a disclosure.
  const caveats = page.locator(".reach-caveats");
  assert.equal(await caveats.isVisible(), true);
  assert.match(await caveats.textContent(), /ignora calles y barreras[\s\S]*este punto exacto[\s\S]*no aceras ni cruces verificados/);
  // The framed result is actually visible: between the card and the analysis panel.
  await page.waitForTimeout(1200);
  const [circle, card, side] = await Promise.all(["path.reach-circle", "#reachPanel", "#analysisPanel"].map((s) => page.locator(s).boundingBox()));
  assert.ok(circle.x >= card.x + card.width && circle.x + circle.width <= side.x, JSON.stringify({ circle, card, side }));

  const download = page.waitForEvent("download");
  await page.click("#reachExport");
  assert.equal((await download).suggestedFilename(), "network-reach-113-300m.json");
  const dossier = await page.evaluate(() => window.__NETWORK_REACH_LAST_DOSSIER__);
  assert.equal(dossier.publication_status, "LOCAL_ONLY");
  assert.deepEqual(dossier.summary, expected.summary);
  assert.deepEqual(verifyReachDossier(dossier, context), { ok: true, problems: [] });
  assert.match(await page.locator(".net-ev-export-note").textContent(), /exportada y verificada/);

  // Changing the distance never leaves old figures on screen.
  await page.click("#reachPreset500");
  assert.equal((await snap(page)).result, null);
  assert.equal(await page.locator(".reach-counts, path.reach-circle").count(), 0);
  assert.deepEqual(errors, []);
});

test("abstains outside the barrio, and refuses a missing or tampered network", async (t) => {
  const { page } = await open(t);
  await turnOn(page);
  await setPoint(page, 40.4168, -3.7038);
  assert.equal(await page.locator('#reachPanel [data-reason="OUTSIDE_AREA"]').count(), 1);
  assert.equal(await page.locator("#reachCompute").isDisabled(), true);
  for (const [mode, reason] of [["missing", "NOT_BUILT"], ["tampered", "FINGERPRINT"]]) {
    const other = await open(t, { mode });
    await turnOn(other.page);
    assert.equal(await other.page.locator("#reachPanel [data-reason]").getAttribute("data-reason"), reason);
    assert.equal(await other.page.locator("#reachCompute").count(), 0);
  }
});

test("phone: no horizontal scroll, the card gives way while picking, controls are touch sized", async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 390, height: 844 } });
  await turnOn(page);
  const box = await page.locator("#reachPanel").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  for (const id of ["#reachPick", "#reachMinimise", "#reachClose"]) assert.ok((await page.locator(id).boundingBox()).height >= 44, id);
  await page.waitForTimeout(800);
  await page.click("#reachPick");
  assert.equal((await snap(page)).minimised, true, "the map is free to be tapped");
  await page.waitForTimeout(500);
  const card = await page.locator("#reachPanel").boundingBox();
  await page.mouse.click(195, Math.max(220, card.y - 80));
  await page.waitForFunction(() => Boolean(window.__NETWORK_REACH__.snapshot().point));
  assert.equal((await snap(page)).minimised, false);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
});
