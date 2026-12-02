import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { fixture, origin, point } from "./fixtures/urban-what-if-fixture.mjs";

const off = process.env.LENS_WHAT_IF_PAGES_OFF;
const on = process.env.LENS_WHAT_IF_PAGES_ON;
assert.ok(off && on, "Serve two temporary Pages trees and set LENS_WHAT_IF_PAGES_OFF and LENS_WHAT_IF_PAGES_ON");
const browser = await chromium.launch();
test.after(() => browser.close());

const graphPath = "data/network/reach/network/barrio-113-graph.json";
const facilitiesPath = "data/network/reach/municipal/barrio-113-facilities.json";

async function open(t, base, { viewport, far, damage, session = false } = {}) {
  const page = await browser.newPage({ viewport, hasTouch: viewport?.width < 600 });
  t.after(() => page.close());
  const data = fixture({ far });
  const documents = new Map();
  const supply = (path, value) => {
    const body = JSON.stringify(value);
    documents.set(path, body);
    return { path, sha256: createHash("sha256").update(body).digest("hex") };
  };
  const graph = { ...supply(graphPath, data.graphDocument), licence: "ODbL-1.0" };
  const facilities = { ...supply(facilitiesPath, data.facilityDocument), licence: "CC-BY-4.0" };
  const geography = supply("data/geography/madrid_admin.geojson", { type: "FeatureCollection", features: [data.area] });
  const manifest = supply("data/network/reach/manifest.json", { publication_status: "PUBLIC", export: "DISABLED", areas: [{
    id: data.baseline.scope, name: "San Isidro (sintético)", max_reach_m: 1000, graph, facilities,
  }] });
  supply("urban-what-if/baseline.json", { ...data.baseline, data_kind: "PUBLIC_BETA",
    hashes: Object.fromEntries([manifest, graph, facilities, geography].map(({ path, sha256 }) => ["/" + path, sha256])),
  });
  const requests = [];
  const errors = [];
  const prefix = new URL(base).pathname;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin || !url.pathname.startsWith(prefix)) return route.abort();
    const path = url.pathname.slice(prefix.length);
    requests.push(path);
    if (path === graphPath && damage === "missing") return route.fulfill({ status: 404 });
    if (path === graphPath && damage === "tampered") return route.fulfill({ contentType: "application/json", body: "{}" });
    const body = documents.get(path);
    return body ? route.fulfill({ contentType: "application/json", body }) : route.continue();
  });
  await page.goto(new URL(session ? "?lg=es" : "urban-what-if/", base).href);
  return { page, requests, errors };
}

async function place(page, role, coordinates) {
  const form = page.locator("#" + role + "Coordinates");
  const summary = form.locator("..").locator("summary");
  await summary.press("Enter");
  await form.locator("[name=lon]").fill(coordinates.lon.toFixed(7));
  await form.locator("[name=lat]").fill(coordinates.lat.toFixed(7));
  await form.locator("[name=lat]").press("Enter");
  await summary.press("Enter");
}

const cells = (page, metric) => page.locator(`[data-metric="${metric}"] td`).allTextContents();

async function capture(page, name) {
  const directory = process.env.LENS_WHAT_IF_CAPTURE_DIR;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement.blur(); });
  await page.screenshot({ path: path.join(directory, name + ".png"), fullPage: true });
}

test("a disabled Pages build omits the beta route and a contextual entry opens it only when enabled", async (t) => {
  for (const [base, enabled] of [[off, false], [on, true]]) {
    const { page, requests } = await open(t, base, { session: true });
    assert.equal((await page.request.get(new URL("urban-what-if/", base).href)).status(), enabled ? 200 : 404);
    await page.waitForFunction(() => Boolean(window.__NETWORK_REACH__));
    assert.ok(!requests.some((path) => path.startsWith("urban-what-if/")));
    await page.evaluate(() => window.__NETWORK_REACH__.setOn(true));
    await page.locator("#reachCompareToggle").waitFor();
    const link = page.locator("#reachUrbanWhatIf");
    assert.equal(await link.count(), Number(enabled));
    if (enabled) {
      await link.click();
      await page.locator("#interventionPanel").waitFor();
      assert.equal(await page.locator("#reachCompareToggle").count(), 0);
      assert.equal(new URL(page.url()).pathname, new URL("urban-what-if/", base).pathname);
    }
  }
});

test("beta displays explicit failures and never shows results after a failed verification", async (t) => {
  for (const damage of ["missing", "tampered"]) {
    const { page, errors } = await open(t, on, { damage });
    await page.getByText(/No se pudo verificar/).waitFor();
    assert.ok(await page.getByRole("link", { name: "Volver a Lens" }).filter({ visible: true }).isVisible());
    assert.ok(!(await page.locator("#interventionPanel").isVisible()));
    assert.equal(await page.locator("#metrics td").count(), 0);
    assert.deepEqual(errors, []);
  }
});

test("desktop scenario keeps geometry and warnings distinct, invalidates figures and restores A", async (t) => {
  const { page, requests, errors } = await open(t, on, { viewport: { width: 1440, height: 900 } });
  await page.locator("#interventionPanel").waitFor();
  await place(page, "origin", origin);
  await place(page, "destination", point(190, 10));
  assert.deepEqual(await cells(page, "nearest"), ["300 m", "200 m", "+100 m"]);
  assert.deepEqual(await cells(page, 300), ["1", "2", "+1"]);
  assert.ok(await page.getByText("Equipamiento municipal existente", { exact: true }).isVisible());
  assert.ok(await page.locator(".leaflet-marker-pane .lab-symbol.hypothetical").isVisible());
  assert.equal(await page.locator(".lab-connector-line[stroke-dasharray]").count(), 2);
  assert.match(await page.locator(".lab-model-note").innerText(), /no población residente.*no predicen efectos causales/);
  assert.match(await page.locator(".lab-access-status").innerText(), /Acceso físico sin verificar/);
  await capture(page, "beta-escritorio");
  await page.locator("#inspectDestination").press("Enter");
  assert.match(await page.locator(".lab-connector-label").innerText(), /Conector geométrico.*Sin verificar/);
  const form = page.locator("#destinationCoordinates");
  await form.locator("..").locator("summary").press("Enter");
  await form.locator("[name=lat]").fill("invalid");
  await form.locator("[name=lat]").press("Enter");
  assert.match(await page.locator("#inputStatus").innerText(), /coordenadas|latitud/);
  assert.equal(await page.locator("#destinationEngine").getAttribute("data-state"), "INVALID_POINT");
  assert.deepEqual(await cells(page, "nearest"), ["300 m", "—", "—"]);
  await form.locator("..").locator("summary").press("Enter");
  await place(page, "destination", point(250, 220));
  assert.deepEqual(await cells(page, "nearest"), ["300 m", "—", "—"]);
  await place(page, "origin", point(250, 220));
  assert.deepEqual(await cells(page, 300), ["—", "—", "—"]);
  await place(page, "origin", origin);
  await page.locator("#removeIntervention").press("Enter");
  assert.deepEqual(await cells(page, "nearest"), ["300 m", "300 m", "0 m"]);
  assert.equal(await page.locator(".leaflet-marker-pane .lab-symbol.hypothetical").count(), 0);
  assert.equal(await page.locator("#evidenceLimits :is(form,img,[download])").count(), 0);
  assert.ok(!requests.some((path) => /audit|local-baseline|\/research\//.test(path)));
  assert.deepEqual(errors, []);
});

test("mobile shows censored distance and valid zero, and attribution stays clear of controls", async (t) => {
  const { page, errors } = await open(t, on, { viewport: { width: 390, height: 844 }, far: true });
  await page.locator("#interventionPanel").waitFor();
  await page.locator("#switchLanguage").click();
  await place(page, "origin", origin);
  await place(page, "destination", point(190, 10));
  assert.equal(await page.locator("#interventionTitle").innerText(), "Test an intervention");
  assert.deepEqual(await cells(page, "nearest"), [">800 m", "200 m", "—"]);
  assert.deepEqual(await cells(page, 300), ["0", "1", "+1"]);
  assert.ok(await page.getByRole("link", { name: /OpenStreetMap/ }).isVisible());
  await page.locator("#mapKey summary").click();
  assert.ok(await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const attribution = box(".leaflet-control-attribution");
    const legend = box("#mapKey");
    const map = box("#labMap");
    const originLabel = box(".leaflet-tooltip-pane .origin-label");
    const destinationLabel = box(".leaflet-tooltip-pane .hypothetical-label");
    const fits = (label) => label.left >= map.left && label.right <= map.right;
    return document.documentElement.scrollWidth <= innerWidth && attribution.bottom <= legend.top
      && fits(originLabel) && fits(destinationLabel) && originLabel.bottom <= destinationLabel.top;
  }));
  await capture(page, "beta-movil");
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
});
