import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { fixture, origin, point } from "../tests/fixtures/urban-what-if-fixture.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const site = "madrid-tourism-intelligence-lens";
const betaFiles = ["baseline.json", "copy.js", "index.html", "model.js", "workspace.css", "workspace.js"];
const mime = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".geojson": "application/geo+json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2",
};
let temporary, server, browser, off, on;

function preparePages(checkoutEnv, mode, enabled) {
  const checkout = path.join(temporary, mode, site);
  mkdirSync(checkout, { recursive: true });
  execFileSync("git", ["checkout-index", "--all", `--prefix=${checkout}${path.sep}`], { cwd: root, env: checkoutEnv });
  const flag = path.join(checkout, "js/urban-what-if-release.js");
  const source = readFileSync(flag, "utf8");
  const declaration = /export const URBAN_WHAT_IF_BETA_ENABLED = (?:true|false);/;
  assert.match(source, declaration);
  writeFileSync(flag, source.replace(declaration, `export const URBAN_WHAT_IF_BETA_ENABLED = ${enabled};`));
  execFileSync(process.execPath, ["scripts/apply_pages_exclusions.mjs"], { cwd: checkout });
  for (const excluded of ["research/urban_what_if", "research/network_accessibility_pilot/results/origin_facility_distances.csv", "audit"]) {
    assert.ok(!existsSync(path.join(checkout, excluded)), excluded);
  }
  const beta = path.join(checkout, "urban-what-if");
  if (enabled) assert.deepEqual(readdirSync(beta).sort(), betaFiles);
  else assert.ok(!existsSync(beta));
}

test.before(async () => {
  temporary = mkdtempSync(path.join(realpathSync(tmpdir()), "lens-what-if-pages-"));
  // Pages builds from a full checkout. Source archives apply release exclusions.
  const checkoutEnv = { ...process.env, GIT_INDEX_FILE: path.join(temporary, "head.index") };
  execFileSync("git", ["read-tree", "HEAD"], { cwd: root, env: checkoutEnv });
  preparePages(checkoutEnv, "off", false);
  preparePages(checkoutEnv, "on", true);
  server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    if (!/^\/(off|on)\/madrid-tourism-intelligence-lens\//.test(url.pathname)) return response.writeHead(404).end();
    const resource = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    const file = path.resolve(temporary, "." + resource);
    try {
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const host = `http://127.0.0.1:${server.address().port}`;
  off = `${host}/off/${site}/`;
  on = `${host}/on/${site}/`;
  browser = await chromium.launch();
});

test.after(async () => {
  try {
    await browser?.close();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  }
});

const graphPath = "data/network/reach/network/barrio-113-graph.json";
const facilitiesPath = "data/network/reach/municipal/barrio-113-facilities.json";

async function open(t, base, { viewport, far, damage, session = false, synthetic = true } = {}) {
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
    const body = synthetic ? documents.get(path) : undefined;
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
    for (const excluded of ["research/urban_what_if/p3/local.html", "audit/case.json", "research/network_accessibility_pilot/results/origin_facility_distances.csv"]) {
      assert.equal((await page.request.get(new URL(excluded, base).href)).status(), 404, excluded);
    }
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

test("the published inputs load and are verified before any scenario is entered", async (t) => {
  const { page, requests, errors } = await open(t, on, { synthetic: false });
  await page.locator("#interventionPanel").waitFor();
  for (const role of ["origin", "destination"]) {
    assert.equal(await page.locator(`#${role}Engine`).getAttribute("data-state"), "NOT_SET");
  }
  assert.deepEqual(await cells(page, "nearest"), ["—", "—", "—"]);
  assert.deepEqual(requests.filter((name) => name.startsWith("data/")).sort(), [
    "data/geography/madrid_admin.geojson", "data/network/reach/manifest.json", facilitiesPath, graphPath,
  ].sort());
  assert.deepEqual(errors, []);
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
