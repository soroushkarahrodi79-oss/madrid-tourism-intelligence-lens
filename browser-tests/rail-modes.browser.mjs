// Metro and Cercanías are represented independently, in the real renderer (#290).
//
// The published rail layer carries both networks. These tests assert the
// CARTOGRAPHY: that choosing one network leaves only its stations on the map,
// that the Lens counts what is drawn, that the combined view keeps a station
// that declares no network, and that narrowing the rail layer does not touch
// the accommodation layer standing beside it.

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {
  ".css": "text/css; charset=utf-8", ".geojson": "application/geo+json; charset=utf-8",
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml",
};
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const target = path.resolve(ROOT, pathname === "/" ? "index.html" : pathname.slice(1));
  if (!target.startsWith(`${ROOT}${path.sep}`) && target !== path.join(ROOT, "index.html")) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  fs.readFile(target, (error, content) => {
    if (error) return void response.writeHead(404).end("Not found");
    response.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream" });
    response.end(content);
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
test.after(async () => { await browser.close(); server.close(); });

const SOL = [40.41694, -3.70353];
const near = (i) => ({ lat: SOL[0] + i * 0.0004, lon: SOL[1] + i * 0.0004 });

const rail = (id, mode, i) => ({
  id: `rail-published-${mode ?? "none"}-${id}`, type: "rail", mode, name: id,
  lines: "1", provenance: "published", ...near(i),
});

const FIXTURE = {
  generatedAt: "2026-12-06T22:00:00.000Z",
  sourceMode: "deployment-snapshot",
  layers: {
    rail: [
      rail("SOL", "metro", 0), rail("OPERA", "metro", 1), rail("BANCO", "metro", 2),
      rail("ATOCHA", "cercanias", 3), rail("RECOLETOS", "cercanias", 4),
      // A station the source publishes without a network: in the layer, in no network.
      rail("UNDECLARED", undefined, 5),
    ],
    // The Mobility metric is BiciMAD + rail, and it abstains unless BOTH
    // sources are available, so the layer needs a bike source to be readable
    // at all. The bike count is constant across every reading below: whatever
    // moves is the rail network the map represents.
    bike: [{ id: "bike-published-1", type: "bike", name: "BiciMAD 1", provenance: "published", ...near(6) }],
    stay: [{
      id: "stay-register-HM-1", type: "stay", name: "CONTINENTAL", stayKind: "hotel",
      accommodationType: "HOTEL", accommodationCategory: "3-HOTEL", registerId: "HM-1",
      address: "CALLE GRAN VÍA 44", addressPoint: "PORTAL", ...near(1),
    }],
  },
  status: {
    rail: {
      ok: true, count: 6, error: null, source: "CRTM Metro de Madrid + Cercanías Renfe",
      // The frozen municipal query rectangle: without it the Mobility metric
      // withholds every reading, because it cannot tell whether this Lens sits
      // inside the area the stations were queried from.
      extraction: {
        contract_version: "2.0.0", kind: "QUERY_ENVELOPE", crs: "EPSG:4326",
        bounds: { west: -3.889, south: 40.312, east: -3.518, north: 40.644 },
        origin: "MUNICIPAL_ENVELOPE: the esriGeometryEnvelope parameter sent to the CRTM M4_Red and M5_Red feature services by scripts/build_runtime_poi.mjs (and by the browser fallback in js/data.js). It is the outward-rounded bounding box of the official municipal polygon of Madrid (INE 28079, data/geography/madrid_admin.geojson). Defined once, in js/extraction-bounds.js.",
        is_coverage_evidence: false, completeness: "NOT_VERIFIED",
      },
    },
    bike: { ok: true, count: 1, error: null },
    stay: { ok: true, count: 1, error: null, source: "Comunidad de Madrid tourism register + Official Madrid Callejero" },
  },
  sources: {},
};

async function open({ extra = "", fixture = FIXTURE } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return route.abort();
    if (url.pathname.endsWith("/data/runtime_poi.json")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) });
    }
    return route.continue();
  });
  const query = `v=1&m=PLACE&a=${SOL[0]},${SOL[1]},900&be=0&al=A&ly=museum.info.stay.bike.rail${extra}&sc=LENS&rd=citizen&lg=en&haloRegressionTest=1`;
  await page.goto(`${BASE}/?${query}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__HALO_REGRESSION__));
  for (const label of ["Not now", "Close"]) {
    const button = page.getByRole("button", { name: label });
    if (await button.count()) { await button.first().click().catch(() => {}); break; }
  }
  await page.evaluate(([lat, lon]) => window.__HALO_REGRESSION__.setMapView(lat, lon, 16), SOL);
  await page.waitForTimeout(1000);
  page.context_ = context;
  return page;
}
const close = (page) => page.context_.close();

const drawn = (page, type) => page.evaluate((t) =>
  Object.values(map._layers).filter((l) => l._p && l._p.type === t).map((l) => l._p.name ?? null), type);
const representedRailCounts = (page) => page.evaluate(() => {
  const rail = window.__visiblePoints().filter((point) => point.type === "rail");
  return {
    total: rail.length,
    metro: rail.filter((point) => point.mode === "metro").length,
    cercanias: rail.filter((point) => point.mode === "cercanias").length,
  };
});
const text = async (page, selector) => (await page.locator(selector).count())
  ? (await page.locator(selector).first().innerText()).replace(/\s+/g, " ").trim() : null;
const choose = async (page, value) => {
  await page.selectOption("#railModeFilter", value);
  await page.waitForTimeout(700);
};

test("each network carries its own count on the control, read from the published layer", async () => {
  const page = await open();
  try {
    const options = await page.evaluate(() =>
      [...document.querySelectorAll("#railModeFilter option")].map((o) => `${o.value}:${o.textContent.trim()}`));
    assert.ok(options.some((o) => /^metro:.*·\s*3$/.test(o)), options.join(" | "));
    assert.ok(options.some((o) => /^cercanias:.*·\s*2$/.test(o)), options.join(" | "));
    assert.equal(await page.locator("#railModeFilter").isDisabled(), false);
  } finally { await close(page); }
});

test("the analytical Metro filter counts Metro while map visibility stays independent", async () => {
  const page = await open();
  try {
    await choose(page, "metro");
    assert.deepEqual((await drawn(page, "rail")).sort(), ["ATOCHA", "BANCO", "OPERA", "RECOLETOS", "SOL", "UNDECLARED"]);
    assert.deepEqual(await representedRailCounts(page), { total: 3, metro: 3, cercanias: 0 });
    // Mobility is rail + BiciMAD, and the single bike station never moves.
    assert.equal(await text(page, "#mobilityValue"), "4");
  } finally { await close(page); }
});

test("the analytical Cercanías filter counts Cercanías without changing map visibility", async () => {
  const page = await open();
  try {
    await choose(page, "cercanias");
    assert.equal((await drawn(page, "rail")).length, 6);
    assert.deepEqual(await representedRailCounts(page), { total: 2, metro: 0, cercanias: 2 });
    assert.equal(await text(page, "#mobilityValue"), "3");
  } finally { await close(page); }
});

test("the two map controls hide their own networks without narrowing the analytical reading", async () => {
  const page = await open();
  try {
    const metro = page.locator('[data-rail-mode-visible="metro"]');
    const cercanias = page.locator('[data-rail-mode-visible="cercanias"]');
    assert.match(await text(page, "#railMetroMapCount"), /3/);
    assert.match(await text(page, "#railCercaniasMapCount"), /2/);
    await metro.uncheck();
    assert.deepEqual((await drawn(page, "rail")).sort(), ["ATOCHA", "RECOLETOS", "UNDECLARED"]);
    assert.equal(await text(page, "#mobilityValue"), "7", "hiding a map layer does not alter the count scope");
    await cercanias.uncheck();
    assert.deepEqual(await drawn(page, "rail"), ["UNDECLARED"]);
    assert.equal(await text(page, "#mobilityValue"), "7");
    await metro.check();
    assert.deepEqual((await drawn(page, "rail")).sort(), ["BANCO", "OPERA", "SOL", "UNDECLARED"]);
  } finally { await close(page); }
});

test("an unavailable rail source is labelled unavailable, never as zero stations", async () => {
  const unavailable = {
    ...FIXTURE,
    layers: { ...FIXTURE.layers, rail: [] },
    status: { ...FIXTURE.status, rail: { ok: false, count: 0, error: "CRTM transport failure" } },
  };
  const page = await open({ fixture: unavailable });
  try {
    for (const [mode, countId] of [["metro", "#railMetroMapCount"], ["cercanias", "#railCercaniasMapCount"]]) {
      assert.equal(await text(page, countId), "Unavailable");
      const input = page.locator(`[data-rail-mode-visible="${mode}"]`);
      assert.equal(await input.isDisabled(), true);
      assert.equal(await input.isChecked(), false);
    }
  } finally { await close(page); }
});

test("the combined view returns whole, and keeps the station that declares no network", async () => {
  const page = await open();
  try {
    assert.equal((await drawn(page, "rail")).length, 6);
    await choose(page, "metro");
    await choose(page, "all");
    const names = await drawn(page, "rail");
    assert.equal(names.length, 6, "never stuck on the last network, and never drawn twice");
    assert.ok(names.includes("UNDECLARED"), "a station with no declared network is still in the layer");
    assert.equal(await text(page, "#mobilityValue"), "7");
  } finally { await close(page); }
});

test("narrowing the rail layer does not touch the accommodation layer beside it", async () => {
  const page = await open();
  try {
    await choose(page, "cercanias");
    assert.deepEqual(await drawn(page, "stay"), ["CONTINENTAL"]);
    assert.equal(await text(page, "#stayValue"), "1");
  } finally { await close(page); }
});

test("a station outside the analytical network filter is out of the reading but remains on the map", async () => {
  const page = await open();
  try {
    await choose(page, "metro");
    // The map-layer toggles control painting; this select controls analysis.
    // 3 Metro + 1 BiciMAD, with 2 Cercanías excluded from the reading.
    assert.equal((await drawn(page, "rail")).length, 6);
    assert.equal((await representedRailCounts(page)).total, 3);
    assert.equal(await text(page, "#mobilityValue"), "4");
  } finally { await close(page); }
});

// --- the shared link carries the rail network (#290) --------------------------
//
// A figure read over Cercanías alone is not the figure read over both networks.
// A link that cannot say which network it was taken over hands the reader a
// different universe under the same address.

const railModeOf = (page) => page.evaluate(() => window.__HALO_REGRESSION__.railModeFilterValue());
const noticeOf = async (page) => (await page.locator("#k11RestoreNotice").isVisible())
  ? (await page.locator("#k11RestoreMessage").innerText()).replace(/\s+/g, " ").trim() : null;

test("a shared link restores the analytical rail network it names while leaving map visibility intact", async () => {
  const page = await open({ extra: "&rm=cercanias" });
  try {
    assert.equal(await railModeOf(page), "cercanias");
    assert.equal(await page.locator("#railModeFilter").inputValue(), "cercanias");
    assert.equal((await drawn(page, "rail")).length, 6);
    assert.deepEqual(await representedRailCounts(page), { total: 2, metro: 0, cercanias: 2 });
    assert.equal(await text(page, "#mobilityValue"), "3");
    assert.equal(await noticeOf(page), null, "an exact restore states no degradation");
  } finally { await close(page); }
});

test("an older link, written before the control existed, restores over both networks", async () => {
  const page = await open();
  try {
    assert.equal(await railModeOf(page), "all");
    assert.equal((await drawn(page, "rail")).length, 6);
    assert.equal(await noticeOf(page), null);
  } finally { await close(page); }
});

test("a link naming a network this deployment does not publish states the degradation", async () => {
  // This deployment publishes Metro and Cercanías; the link names a tram.
  const page = await open({ extra: "&rm=tranvia" });
  try {
    // Never silently widened to the combined view AS IF it were the shared reading.
    assert.equal(await railModeOf(page), "all");
    const notice = await noticeOf(page);
    assert.ok(notice, "the reader must be told the reading is not the one that was shared");
    assert.match(notice, /rail network this deployment does not publish/);
  } finally { await close(page); }
});

test("a link naming a network with no station in this deployment is a stated partial too", async () => {
  // Metro only: Cercanías is published but empty, so its option is disabled.
  const metroOnly = {
    ...FIXTURE,
    layers: { ...FIXTURE.layers, rail: FIXTURE.layers.rail.filter((r) => r.mode !== "cercanias") },
    status: { ...FIXTURE.status, rail: { ...FIXTURE.status.rail, count: 4 } },
  };
  const page = await open({ extra: "&rm=cercanias", fixture: metroOnly });
  try {
    assert.equal(await railModeOf(page), "all");
    const notice = await noticeOf(page);
    assert.ok(notice, "an empty network is not the network the link named");
    assert.match(notice, /rail network this deployment does not publish/);
  } finally { await close(page); }
});

test("choosing a network puts it in the address bar, and leaving it takes it out", async () => {
  const page = await open();
  try {
    await choose(page, "metro");
    assert.match(page.url(), /(^|[?&])rm=metro([&#]|$)/);
    await choose(page, "all");
    assert.doesNotMatch(page.url(), /(^|[?&])rm=/, "the combined view is the default, not a narrowing");
  } finally { await close(page); }
});

test("an exported reading can be reproduced over the same rail network", async () => {
  // The bundle's own state_url is how a reader reproduces the universe a figure
  // was computed over. Without the network in it, the link reopens a wider one.
  const page = await open();
  try {
    await choose(page, "metro");
    const stateUrl = await page.evaluate(() =>
      typeof k11BuildProjection === "function" ? k11BuildProjection()?.state_url ?? null : null);
    assert.ok(stateUrl, "the export projection must be available for a PLACE reading");
    assert.match(stateUrl, /(^|[?&])rm=metro([&#]|$)/);
  } finally { await close(page); }
});
