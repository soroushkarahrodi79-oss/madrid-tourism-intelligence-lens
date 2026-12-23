import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { ".css": "text/css", ".geojson": "application/geo+json", ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const target = path.resolve(ROOT, pathname === "/" ? "index.html" : pathname.slice(1));
  if (!target.startsWith(`${ROOT}${path.sep}`) && target !== path.join(ROOT, "index.html")) return response.writeHead(403).end();
  fs.readFile(target, (error, content) => error ? response.writeHead(404).end() : response.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream" }).end(content));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const browser = await chromium.launch({ headless: true });

async function pageFor(viewport = { width: 1280, height: 900 }, unavailable = false, colorScheme = "light") {
  const context = await browser.newContext({ viewport, colorScheme });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (unavailable && url.pathname.endsWith("/data/planning/madrid_ambitos.geojson")) return route.fulfill({ status: 503, body: "unavailable" });
    return url.hostname === "127.0.0.1" ? route.continue() : route.abort();
  });
  await page.goto(`http://127.0.0.1:${port}/?haloRegressionTest=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#planningExplorer")?.dataset.state !== "loading");
  return { page, context };
}
async function snapshot(page) { return page.evaluate(() => window.__HALO_REGRESSION__.planningExplorerSnapshot()); }

test.after(async () => { await browser.close(); await new Promise((resolve) => server.close(resolve)); });

test("explorer searches exact codes, rejects unknown codes, and highlights only after selection", async (t) => {
  const { page, context } = await pageFor(); t.after(() => context.close());
  const query = page.locator("#planningExplorerQuery");
  await query.fill("APR.02.09");
  await page.waitForFunction(() => document.querySelectorAll("#planningExplorerResults button").length === 1);
  assert.deepEqual((await snapshot(page)).results, ["APR.02.09"]);
  assert.equal((await snapshot(page)).selectedLayer, false);
  await page.locator("#planningExplorerResults button").click();
  const selected = await snapshot(page);
  assert.equal(selected.selectedCode, "APR.02.09");
  assert.equal(selected.selectedLayer, true);
  assert.equal(selected.cameraMoves, 0);
  const inspection = await page.evaluate(() => ({
    code: document.querySelector("#planningExplorerCode").textContent,
    phases: document.querySelectorAll("#planningExplorerPhaseRows li").length,
    buildability: document.querySelectorAll("#planningExplorerBuildRows .planning-uses li").length,
    inspectedState: document.querySelector("#planningExplorerStateAbsent").hidden,
    inspectedBuild: document.querySelector("#planningExplorerBuildAbsent").hidden,
  }));
  assert.equal(inspection.code, "APR.02.09");
  assert.equal(inspection.phases, 4);
  assert.ok(inspection.buildability >= 4);
  assert.equal(inspection.inspectedState, true);
  assert.equal(inspection.inspectedBuild, true);
  await page.locator("#planningExplorerEvidenceToggle").click();
  assert.match(await page.locator("#evidenceDrawerFilter").textContent(), /Dataset-level provenance.*Inspected official ámbito: APR\.02\.09/);
  await page.locator("#evidenceDrawerClose").click();
  await query.fill("NOT.A.REAL.CODE");
  assert.match(await page.locator("#planningExplorerStatus").textContent(), /No official planning ámbito/i);
});

test("changing an inspected ámbito replaces fields without stale values", async (t) => {
  const { page, context } = await pageFor(); t.after(() => context.close());
  const select = async (code) => {
    await page.locator("#planningExplorerQuery").fill(code);
    await page.locator("#planningExplorerResults button").click();
    return page.evaluate(() => ({ code: document.querySelector("#planningExplorerCode").textContent, phases: [...document.querySelectorAll("#planningExplorerPhaseRows li")].map((row) => row.textContent), build: document.querySelector("#planningExplorerBuildRows").textContent }));
  };
  const first = await select("APR.02.09");
  const alternative = await page.evaluate(() => [...document.querySelectorAll("#planningExplorerResults button")].map((node) => node.dataset.code)[0]);
  assert.equal(alternative, "APR.02.09");
  const second = await select("APE.01.01");
  assert.equal(second.code, "APE.01.01");
  assert.notDeepEqual(second.phases, first.phases);
  assert.notEqual(second.build, first.build);
});

test("selected inspector preserves canonical phase distinctions and separate published buildability rows", async (t) => {
  const { page, context } = await pageFor(); t.after(() => context.close());
  const select = async (code) => {
    await page.locator("#planningExplorerQuery").fill(code);
    await page.locator("#planningExplorerResults button").click();
  };
  await select("APR.02.09");
  assert.equal(await page.locator("#planningExplorerPhaseRows .planning-phase-mark").first().textContent(), "?");
  assert.match(await page.locator("#planningExplorerPhaseRows .sr-only").first().textContent(), /Unresolved meaning/);
  assert.match(await page.locator("#planningExplorerPhaseRows .planning-phase-note").first().textContent(), /distinct state; its precise meaning is not defined/i);
  assert.match(await page.locator("#planningExplorerPhaseRows").textContent(), /No Necesita/);

  await select("APE.01.01");
  assert.equal(await page.locator("#planningExplorerPhaseRows .planning-phase-mark").first().textContent(), "§");
  assert.match(await page.locator("#planningExplorerPhaseRows .sr-only").first().textContent(), /Plan-of-origin marker/);
  assert.match(await page.locator("#planningExplorerPhaseRows .planning-phase-note").first().textContent(), /not a development state/i);
  assert.match(await page.locator("#planningExplorerPhaseRows").textContent(), /PGOUM-97/);

  await select("AOE.00.11-RP");
  assert.match(await page.locator("#planningExplorerPhaseRows .planning-phase-note").textContent(), /Observed in the published data; not listed/i);
  assert.match(await page.locator("#planningExplorerPhaseRows").textContent(), /En Ejecución/);

  await select("APR.21.02");
  assert.match(await page.locator("#planningExplorerBuildRows .planning-block-note").textContent(), /more than one row.*never added together/i);
  assert.ok(await page.locator("#planningExplorerBuildRows .planning-build-row").count() > 1);
});

test("only the explicit Show on map action changes camera; Lens and COMPARE stay untouched", async (t) => {
  const { page, context } = await pageFor(); t.after(() => context.close());
  const before = await page.evaluate(() => ({ view: window.__HALO_REGRESSION__.mapView(), centres: window.__HALO_REGRESSION__.lensCenters(), explorer: window.__HALO_REGRESSION__.planningExplorerSnapshot() }));
  await page.locator("#planningExplorerQuery").fill("APR.02.09");
  await page.locator("#planningExplorerResults button").click();
  const afterSelect = await page.evaluate(() => ({ view: window.__HALO_REGRESSION__.mapView(), centres: window.__HALO_REGRESSION__.lensCenters(), explorer: window.__HALO_REGRESSION__.planningExplorerSnapshot(), mode: document.querySelector("#analysisPanel").dataset.mode }));
  assert.deepEqual(afterSelect.view, before.view);
  assert.deepEqual(afterSelect.centres, before.centres);
  assert.equal(afterSelect.explorer.cameraMoves, 0);
  assert.equal(afterSelect.mode, "PLACE");
  await page.locator("#planningExplorerMap").click();
  const afterMap = await page.evaluate(() => ({ view: window.__HALO_REGRESSION__.mapView(), centres: window.__HALO_REGRESSION__.lensCenters(), explorer: window.__HALO_REGRESSION__.planningExplorerSnapshot() }));
  assert.notDeepEqual(afterMap.view, before.view);
  assert.deepEqual(afterMap.centres, before.centres);
  assert.equal(afterMap.explorer.cameraMoves, 1);
  await page.locator("#modeCompareButton").click();
  assert.equal((await snapshot(page)).selectedLayer, false, "PLACE selection never becomes a COMPARE polygon");
});

test("keyboard, Spanish copy, mobile control size, reset and unavailable state are explicit", async (t) => {
  const { page, context } = await pageFor({ width: 375, height: 812 }); t.after(() => context.close());
  const query = page.locator("#planningExplorerQuery");
  await query.fill("APR.02.09");
  await query.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.code), "APR.02.09");
  await page.keyboard.press("Enter");
  assert.equal((await snapshot(page)).selectedCode, "APR.02.09");
  const mobile = await page.evaluate(() => ({
    map: document.querySelector("#planningExplorerMap").getBoundingClientRect().height,
    evidence: document.querySelector("#planningExplorerEvidenceToggle").getBoundingClientRect().height,
    summary: document.querySelector("#planningExplorerEvidence summary").getBoundingClientRect().height,
    close: document.querySelector("#planningExplorerClose").getBoundingClientRect().height,
    query: document.querySelector("#planningExplorerQuery").getBoundingClientRect().height,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  assert.ok(mobile.map >= 44);
  assert.ok(mobile.evidence >= 44);
  assert.ok(mobile.summary >= 44);
  assert.ok(mobile.close >= 44);
  assert.ok(mobile.query >= 44);
  assert.equal(mobile.overflow, false);
  await page.locator("#languageSelect").selectOption("es");
  assert.equal(await page.locator("#planningExplorerMap").textContent(), "Ver en mapa");
  await page.locator("#planningExplorerClose").click();
  assert.equal((await snapshot(page)).selectedLayer, false);
  const absent = await pageFor({ width: 800, height: 700 }, true); t.after(() => absent.context.close());
  assert.equal((await snapshot(absent.page)).state, "unavailable");
  assert.match(await absent.page.locator("#planningExplorerStatus").textContent(), /unavailable/i);
});

test("native result buttons retain focus through Lens refresh and language change", async (t) => {
  const { page, context } = await pageFor(); t.after(() => context.close());
  const query = page.locator("#planningExplorerQuery");
  await query.fill("APR.02.09");
  await query.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "BUTTON");
  await page.evaluate(() => window.__HALO_REGRESSION__.moveLensToLatLng("A", 40.40255, -3.71371));
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.code), "APR.02.09");
  await page.locator("#languageSelect").selectOption("es");
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.code), "APR.02.09");
  const semantics = await page.locator("#planningExplorerResults").evaluate((node) => ({ role: node.getAttribute("role"), buttonRole: node.querySelector("button")?.getAttribute("role") }));
  assert.equal(semantics.role, null);
  assert.equal(semantics.buttonRole, null);
  await page.keyboard.press("Enter");
  assert.equal((await snapshot(page)).selectedCode, "APR.02.09");
});

test("explorer uses appearance tokens in Light, Dark and System without changing the map", async (t) => {
  const { page, context } = await pageFor({ width: 1280, height: 900 }, false, "dark"); t.after(() => context.close());
  await page.locator("#planningExplorerQuery").fill("APR.02.09");
  await page.locator("#planningExplorerResults button").click();
  const sample = async () => page.evaluate(() => {
    const node = document.querySelector("#planningExplorer");
    const map = window.__HALO_REGRESSION__.mapView();
    return { appearance: document.documentElement.dataset.appearance, color: getComputedStyle(node).color, background: getComputedStyle(node).backgroundColor, map };
  });
  const lightBefore = await sample();
  await page.locator("#appearanceSelect").selectOption("light");
  const light = await sample();
  await page.locator("#appearanceSelect").selectOption("dark");
  const dark = await sample();
  await page.locator("#appearanceSelect").selectOption("system");
  const system = await sample();
  assert.equal(light.appearance, "light");
  assert.equal(dark.appearance, "dark");
  assert.equal(system.appearance, "dark");
  assert.notEqual(light.color, dark.color);
  assert.notEqual(light.background, dark.background);
  assert.deepEqual(light.map, lightBefore.map);
  assert.deepEqual(dark.map, lightBefore.map);
  assert.deepEqual(system.map, lightBefore.map);
  await page.locator("#languageSelect").selectOption("es");
  assert.match(await page.locator("#planningExplorerEdition").textContent(), /Edición del estado de desarrollo: 1 ene\. 2026.*Edición de edificabilidad disponible: 1 ene\. 2026/);
});

test("the inspected ámbito opens the historical orthophoto comparison on its frame and returns to the same card", async (t) => {
  const reference = await pageFor(); t.after(() => reference.context.close());
  await reference.page.locator("#planningExplorerQuery").fill("APR.02.09");
  await reference.page.locator("#planningExplorerResults button").click();
  await reference.page.locator("#planningExplorerMap").click();
  const framed = await reference.page.evaluate(() => window.__HALO_REGRESSION__.mapView());

  const { page, context } = await pageFor(); t.after(() => context.close());
  await page.locator("#planningExplorerQuery").fill("APR.02.09");
  await page.locator("#planningExplorerResults button").click();
  const centres = await page.evaluate(() => window.__HALO_REGRESSION__.lensCenters());
  await page.locator("#planningExplorerHistory").click();
  const inside = await page.evaluate(() => ({
    active: document.body.classList.contains("hist-compare-mode"),
    toggle: document.querySelector("#histToggle").checked,
    view: window.__HALO_REGRESSION__.mapView(),
    note: document.querySelector("#histNote").textContent,
    centres: window.__HALO_REGRESSION__.lensCenters(),
  }));
  assert.equal(inside.active, true);
  assert.equal(inside.toggle, true);
  assert.deepEqual(inside.view, framed, "the comparison opens on the same frame as Show on map");
  assert.deepEqual(inside.centres, centres, "no Lens moves");
  assert.match(inside.note, /APR\.02\.09/);
  assert.match(inside.note, /administrative/i);
  assert.match(inside.note, /not drawn/i);
  assert.match(inside.note, /not verified/i);

  await page.locator("#histMenuBtn").click();
  await page.locator("#histExit").click();
  const after = await page.evaluate(() => ({
    active: document.body.classList.contains("hist-compare-mode"),
    view: window.__HALO_REGRESSION__.mapView(),
    explorer: window.__HALO_REGRESSION__.planningExplorerSnapshot(),
    focus: document.activeElement?.id,
  }));
  assert.equal(after.active, false);
  assert.deepEqual(after.view, framed, "leaving returns to the framed ámbito");
  assert.equal(after.explorer.selectedCode, "APR.02.09");
  assert.equal(after.explorer.selectedLayer, true);
  assert.equal(after.explorer.cardHidden, false);
  assert.equal(after.focus, "planningExplorerHistory");

  await page.locator("#languageSelect").selectOption("es");
  assert.equal(await page.locator("#planningExplorerHistory").textContent(), "Comparar ortofotos históricas");
});

test("the historical-orthophoto note states its three limits in English and Spanish and follows the language with the comparison open", async (t) => {
  const { page, context } = await pageFor(); t.after(() => context.close());
  await page.locator("#planningExplorerQuery").fill("APR.02.09");
  await page.locator("#planningExplorerResults button").click();
  await page.locator("#planningExplorerHistory").click();
  const note = page.locator("#histNote");
  assert.match(await note.textContent(), /^Opened on the frame of planning ámbito APR\.02\.09\./);
  await page.locator("#languageSelect").selectOption("es");
  const spanish = await note.textContent();
  assert.match(spanish, /^Abierta en el encuadre del ámbito urbanístico APR\.02\.09\./);
  assert.match(spanish, /ámbito administrativo de la edición publicada actual/);
  assert.match(spanish, /no se dibuja sobre las imágenes/);
  assert.match(spanish, /solo un registro visual/);
  assert.match(spanish, /ningún cambio físico entre fechas está verificado/);
  assert.doesNotMatch(spanish, /administrative|not drawn|not verified/);
  await page.locator("#languageSelect").selectOption("en");
  assert.match(await note.textContent(), /^Opened on the frame of planning ámbito APR\.02\.09\./);
});

test("an ámbito outside the comparison coverage answers on its own card and moves nothing", async (t) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (!url.pathname.endsWith("/data/planning/madrid_ambitos.geojson")) return route.continue();
    // Same real file with ONE ámbito (APR.02.09) translated ~5 degrees west, outside the Comunidad de Madrid frame.
    const response = await route.fetch();
    const collection = JSON.parse(await response.text());
    const shift = (coordinates) => Array.isArray(coordinates[0]) ? coordinates.map(shift) : [coordinates[0] - 5, ...coordinates.slice(1)];
    for (const feature of collection.features) {
      if (JSON.stringify(feature.properties).includes("APR.02.09")) feature.geometry.coordinates = shift(feature.geometry.coordinates);
    }
    return route.fulfill({ response, body: JSON.stringify(collection) });
  });
  await page.goto(`http://127.0.0.1:${port}/?haloRegressionTest=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#planningExplorer")?.dataset.state !== "loading");
  await page.locator("#planningExplorerQuery").fill("APR.02.09");
  await page.locator("#planningExplorerResults button").click();
  assert.equal(await page.locator("#planningExplorerHistoryNote").isHidden(), true, "no answer before the action is used");
  const centres = await page.evaluate(() => window.__HALO_REGRESSION__.lensCenters());
  await page.locator("#planningExplorerHistory").click();
  const answer = page.locator("#planningExplorerHistoryNote");
  await answer.waitFor({ state: "visible" });
  assert.equal(await answer.getAttribute("role"), "status");
  const entryNote = page.locator("#histEntryNote");
  const noFalseClaim = async () => {
    for (const text of [await answer.textContent(), await entryNote.textContent()]) assert.doesNotMatch(text, /was not moved|no se ha movido el mapa/i);
  };
  assert.match(await answer.textContent(), /The map now shows ámbito APR\.02\.09/);
  assert.match(await answer.textContent(), /outside the Comunidad de Madrid frame/);
  assert.match(await answer.textContent(), /comparison was not opened/);
  assert.equal((await entryNote.textContent()).trim(), "", "the layers panel keeps no stale sentence");
  await noFalseClaim();
  const state = await page.evaluate(() => ({
    active: document.body.classList.contains("hist-compare-mode"),
    toggle: document.querySelector("#histToggle").checked,
    centres: window.__HALO_REGRESSION__.lensCenters(),
    explorer: window.__HALO_REGRESSION__.planningExplorerSnapshot(),
  }));
  assert.equal(state.active, false);
  assert.equal(state.toggle, false);
  assert.deepEqual(state.centres, centres, "no Lens moves");
  assert.equal(state.explorer.selectedCode, "APR.02.09");
  assert.equal(state.explorer.cardHidden, false);
  await page.locator("#languageSelect").selectOption("es");
  assert.match(await answer.textContent(), /El mapa muestra ahora el ámbito APR\.02\.09/);
  assert.match(await answer.textContent(), /fuera del marco de la Comunidad de Madrid/);
  assert.match(await answer.textContent(), /no se ha abierto la comparación/i);
  await noFalseClaim();
});

for (const [label, viewport] of [["desktop 1280x860", { width: 1280, height: 860 }], ["mobile 390x844", { width: 390, height: 844 }]]) {
  test(`first visit, with the guided-tour invitation present, the ámbito history button stays reachable and the two do not interfere (${label})`, async (t) => {
    // The invitation is deliberately suppressed under ?haloRegressionTest=1, so this case loads the plain URL
    // and drives everything through the visible controls.
    const context = await browser.newContext({ viewport }); t.after(() => context.close());
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.goto(`http://127.0.0.1:${port}/?lang=en`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("#planningExplorer")?.dataset.state === "ready");
    await page.locator("#tutorialInvite").waitFor();
    await page.locator("#planningExplorerQuery").fill("APR.02.09");
    await page.locator("#planningExplorerResults button").click();
    const button = page.locator("#planningExplorerHistory");
    // The invitation is a fixed, dismissible overlay over the bottom of the panel (it can sit over a control that the minimal
    // scroll leaves low); the reader scrolls the panel, so bring the button to the top of the panel's visible area.
    await button.evaluate((element) => element.scrollIntoView({ block: "start" }));
    const hit = await button.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { reachable: top === element || element.contains(top), covered: top?.closest?.(".tutorial-invite") ? "tutorial-invite" : null, height: box.height };
    });
    assert.equal(hit.covered, null, "the tour invitation does not cover the button");
    assert.equal(hit.reachable, true, "the button receives the pointer");
    assert.ok(hit.height >= 36, `touch target height ${hit.height}`);
    await button.click();
    assert.equal(await page.evaluate(() => document.body.classList.contains("hist-compare-mode")), true);
    assert.equal(await page.locator("#tutorialInvite").isHidden(), true, "the invitation steps aside in historical mode");
    await page.locator("#histMenuBtn").click();
    await page.locator("#histExit").click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "planningExplorerHistory");
    assert.equal(await page.locator("#tutorialGuide").count(), 0, "no tour was started by the comparison");
    const stored = await page.evaluate(() => localStorage.getItem("madrid-lens-tutorial-v1"));
    assert.equal(stored, null, "the first-visit state was not consumed by the comparison");
  });
}

test("historical mode keeps swallowing map clicks and Move mode does not reroute them to a Lens", async (t) => {
  const { page, context } = await pageFor(); t.after(() => context.close());
  await page.locator("#planningExplorerQuery").fill("APR.02.09");
  await page.locator("#planningExplorerResults button").click();
  await page.locator("#planningExplorerHistory").click();
  const before = await page.evaluate(() => ({ centres: window.__HALO_REGRESSION__.lensCenters(), view: window.__HALO_REGRESSION__.mapView(), card: window.__HALO_REGRESSION__.planningExplorerSnapshot().selectedCode }));
  const box = await page.locator("#map").boundingBox();
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.6);
  const after = await page.evaluate(() => ({ centres: window.__HALO_REGRESSION__.lensCenters(), view: window.__HALO_REGRESSION__.mapView(), card: window.__HALO_REGRESSION__.planningExplorerSnapshot().selectedCode }));
  assert.deepEqual(after, before, "map clicks in the comparison move no Lens, no view and no selection");
});
