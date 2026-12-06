// The restored accommodation layer, in the real renderer (#290).
//
// Madrid Destino's catalogue is gone, and the `stay` layer is now the Comunidad
// de Madrid tourism register placed on official municipal callejero address
// points. These tests assert the CARTOGRAPHY, not a text: that every published
// establishment reaches the map, that the Lens counts what is actually drawn,
// that each marker's tooltip names the official address and which kind of
// address point carries it, that the accommodation filter separates the
// register's categories, and that an unavailable layer abstains instead of
// showing a sample or a zero.
//
// Stay markers are canvas circle markers, not DOM marker icons, so the map's own
// layer set is the only honest way to count them: `.leaflet-marker-icon` counts
// cluster glyphs and would read zero at the zooms where every point is drawn.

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

// One building the register puts several establishments in, and one that carries
// a single hotel: both are real records of the committed crosswalk.
const establishment = (id, name, lat, lon, over) => ({
  id: `stay-register-${id}`, type: "stay", name, stayKind: "hotel",
  accommodationType: "HOTEL", accommodationCategory: "3-HOTEL", accommodationSubcategory: "",
  registerId: id, address: "CALLE GRAN VÍA 44", addressPoint: "PORTAL",
  addressPointId: "11000001", addressMatch: "portal/name_as_published", lat, lon, ...over,
});

const FIXTURE = {
  generatedAt: "2026-12-06T22:00:00.000Z",
  sourceMode: "deployment-snapshot",
  layers: {
    stay: [
      establishment("HM-1", "CONTINENTAL", 40.41700, -3.70360),
      establishment("HM-2", "CHARLOTTE", 40.41700, -3.70360, { stayKind: "hostal", accommodationType: "HOSTAL", accommodationCategory: "1-HOSTAL" }),
      establishment("HM-3", "JOSEFINA", 40.41705, -3.70340, { stayKind: "guest", accommodationType: "PENSION", accommodationCategory: "2-PENSION" }),
      establishment("HM-4", "FACHADA", 40.41690, -3.70380, { address: "CALLE DE GOYA 3", addressPoint: "FRENTE FACHADA", addressMatch: "facade/name_as_published" }),
      // Far from Sol: inside the municipality, outside a 900 m Lens there.
      establishment("HM-5", "BARAJAS", 40.47948, -3.57644, { stayKind: "other", accommodationType: "HOSTERIAS", accommodationCategory: "1-HOSTERIAS" }),
    ],
  },
  status: {
    stay: {
      ok: true, count: 5, error: null,
      source: "Comunidad de Madrid tourism register + Official Madrid Callejero",
      composition: {
        candidates: 8, published: 5, unresolved: 3, match_rate: 0.625,
        coordinate_provenance: "OFFICIAL_CALLEJERO_ADDRESS_POINT",
      },
    },
  },
  sources: {},
};

async function open({ fixture = FIXTURE, zoom = 16, centre = SOL, radius = 900, language = "en" } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return route.abort();
    if (url.pathname.endsWith("/data/runtime_poi.json")) {
      return fixture
        ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) })
        : route.fulfill({ status: 404, body: "" });
    }
    return route.continue();
  });
  const query = `v=1&m=PLACE&a=${centre[0]},${centre[1]},${radius}&be=0&al=A&ly=museum.info.stay.bike.rail&sc=LENS&rd=citizen&lg=${language}&haloRegressionTest=1`;
  await page.goto(`${BASE}/?${query}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__HALO_REGRESSION__));
  for (const label of ["Not now", "Ahora no", "Close"]) {
    const button = page.getByRole("button", { name: label });
    if (await button.count()) { await button.first().click().catch(() => {}); break; }
  }
  await page.evaluate(([lat, lon, z]) => window.__HALO_REGRESSION__.setMapView(lat, lon, z), [...centre, zoom]);
  await page.waitForTimeout(1200);
  page.context_ = context;
  return page;
}
const close = (page) => page.context_.close();

// The map's own layer set: canvas markers never reach .leaflet-marker-icon.
const stayMarkers = (page) => page.evaluate(() =>
  Object.values(map._layers).filter((l) => l._p && l._p.type === "stay")
    .map((l) => ({ ...l._p, tooltip: String(l._tooltip?._content ?? "") })));
const text = async (page, selector) => (await page.locator(selector).count())
  ? (await page.locator(selector).first().innerText()).replace(/\s+/g, " ").trim() : null;

test("every published establishment reaches the map as its own marker", async () => {
  const page = await open();
  try {
    const markers = await stayMarkers(page);
    assert.equal(markers.length, FIXTURE.layers.stay.length);
    // Two establishments share one doorway: they are two markers, not one.
    const atGranVia = markers.filter((m) => m.lat === 40.41700 && m.lon === -3.70360);
    assert.equal(atGranVia.length, 2);
    assert.deepEqual(atGranVia.map((m) => m.name).sort(), ["CHARLOTTE", "CONTINENTAL"]);
  } finally { await close(page); }
});

test("the Lens counts the establishments that are actually drawn inside it", async () => {
  const page = await open();
  try {
    // Four of the five sit within 900 m of Sol; the Barajas one does not.
    assert.equal(await text(page, "#stayValue"), "4");
    const summary = await text(page, "#placeCircleStayValue");
    if (summary !== null) assert.equal(summary, "4");
  } finally { await close(page); }
});

test("a marker's tooltip names the official address and which address point carries it", async () => {
  const page = await open();
  try {
    const markers = await stayMarkers(page);
    const portal = markers.find((m) => m.name === "CONTINENTAL");
    assert.match(portal.tooltip, /<b>CONTINENTAL<\/b>/);
    assert.match(portal.tooltip, /3-HOTEL/);
    assert.match(portal.tooltip, /CALLE GRAN VÍA 44/);
    assert.match(portal.tooltip, /official address point of the building entrance/);

    // A facade point must never read as an entrance.
    const facade = markers.find((m) => m.name === "FACHADA");
    assert.match(facade.tooltip, /CALLE DE GOYA 3/);
    assert.match(facade.tooltip, /official address point of the building facade/);
    assert.doesNotMatch(facade.tooltip, /building entrance/);
  } finally { await close(page); }
});

test("ES: the address-point provenance is Spanish too", async () => {
  const page = await open({ language: "es" });
  try {
    const markers = await stayMarkers(page);
    assert.match(markers.find((m) => m.name === "CONTINENTAL").tooltip, /punto de dirección oficial del portal/);
    assert.match(markers.find((m) => m.name === "FACHADA").tooltip, /punto de dirección oficial de la fachada/);
  } finally { await close(page); }
});

test("the accommodation filter separates the register's categories without hiding the layer", async () => {
  const page = await open();
  try {
    const options = await page.evaluate(() =>
      [...document.querySelectorAll("#stayKindFilter option")].map((o) => `${o.value}:${o.textContent.trim()}`));
    // The option labels carry the register's own counts for this artefact.
    assert.ok(options.some((o) => /^hotel:.*·\s*2$/.test(o)), options.join(" | "));
    assert.ok(options.some((o) => /^hostal:.*·\s*1$/.test(o)), options.join(" | "));
    assert.ok(options.some((o) => /^guest:.*·\s*1$/.test(o)), options.join(" | "));
    assert.ok(options.some((o) => /^other:.*·\s*1$/.test(o)), options.join(" | "));

    await page.selectOption("#stayKindFilter", "hotel");
    await page.waitForTimeout(700);
    assert.equal((await stayMarkers(page)).length, 2, "two hotels: one at Gran Via, one facade record");
    assert.equal(await text(page, "#stayValue"), "2");

    await page.selectOption("#stayKindFilter", "hostal");
    await page.waitForTimeout(700);
    const hostales = await stayMarkers(page);
    assert.equal(hostales.length, 1);
    assert.equal(hostales[0].name, "CHARLOTTE");

    // Back to all: the layer returns whole, never stuck on the last filter.
    await page.selectOption("#stayKindFilter", "all");
    await page.waitForTimeout(700);
    assert.equal((await stayMarkers(page)).length, 5);
  } finally { await close(page); }
});

test("a declared-unavailable accommodation layer abstains: no sample, no zero", async () => {
  const unavailable = {
    ...FIXTURE,
    layers: { stay: [] },
    status: { stay: { ok: false, count: 0, error: "missing committed crosswalk", source: "Comunidad de Madrid tourism register + Official Madrid Callejero" } },
  };
  const page = await open({ fixture: unavailable });
  try {
    assert.equal((await stayMarkers(page)).length, 0);
    const value = await text(page, "#stayValue");
    assert.notEqual(value, "0", "an unavailable source is never a zero");
    assert.match(value, /N\/A|Unavailable|No data/i);
  } finally { await close(page); }
});

test("an unavailable accommodation layer does not take the other tourism layers down with it", async () => {
  const withMuseums = {
    ...FIXTURE,
    layers: { stay: [], museum: [{ id: "museum-1", type: "museum", name: "Prado", lat: 40.41379, lon: -3.69223 }] },
    status: {
      stay: { ok: false, count: 0, error: "gone", source: "Comunidad de Madrid tourism register + Official Madrid Callejero" },
      museum: { ok: true, count: 1, error: null },
    },
  };
  const page = await open({ fixture: withMuseums, radius: 2000 });
  try {
    const museums = await page.evaluate(() =>
      Object.values(map._layers).filter((l) => l._p && l._p.type === "museum").length);
    assert.equal(museums, 1, "the museum layer stays on the map");
    assert.equal((await stayMarkers(page)).length, 0);
  } finally { await close(page); }
});
