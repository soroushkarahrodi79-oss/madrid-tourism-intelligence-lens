import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { aggregateFromArtifact, compareAggregates, gapShareClass, summarize, verifyAggregateDossier, verifyNetworkDossier } from "../js/network-evidence.js";
import { createHash } from "node:crypto";
import { canonicalBytes, makeSecondSyntheticArtifact, makeSyntheticArtifact, syntheticManifest, syntheticManifestFor } from "../tests/fixtures/network-evidence-fixture.mjs";

// Network Evidence Level 1 (Fase 1A) — staging-gated browser contract.
// Every figure on screen here comes from a SYNTHETIC FIXTURE served by route
// interception (the real per-portal artifact is local-only and never in CI); the
// app labels it as a fixture. Proves: OFF adds nothing and fetches nothing; ON
// renders the counts the pure model computes, keeps not-evaluable apart,
// explains sensitivity, abstains on a missing or tampered artifact, exports a
// dossier that re-derives to the same numbers, and fits a phone viewport.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { ".css": "text/css; charset=utf-8", ".geojson": "application/geo+json; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml" };

const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  const target = path.resolve(ROOT, relative);
  if (!target.startsWith(`${ROOT}${path.sep}`)) { response.writeHead(403).end("Forbidden"); return; }
  fs.readFile(target, (error, content) => {
    if (error) { response.writeHead(404).end("Not found"); return; }
    response.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream" });
    response.end(content);
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const browser = await chromium.launch({ headless: true });

const artifact = makeSyntheticArtifact();
const bytes = canonicalBytes(artifact);
const manifest = syntheticManifest(bytes);

async function open({ flag = true, viewport = { width: 1366, height: 900 }, artifactMode = "ok" } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  // Never let a locally built real artifact leak into the test: always the fixture.
  await page.route("**/data/network/manifest.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(manifest) }));
  // No aggregate summary here, so a missing artifact must abstain (the committed summary is never read).
  await page.route("**/data/network/summary_1b.json", (route) => route.fulfill({ status: 404, body: "Not found" }));
  await page.route("**/data/network/local/**", (route) => {
    if (artifactMode === "missing") return route.fulfill({ status: 404, body: "Not found" });
    const body = artifactMode === "tampered" ? Buffer.from(bytes.toString("utf8").replace('"gap":2', '"gap":3')) : bytes;
    return route.fulfill({ contentType: "application/json", body });
  });
  await page.goto(`http://127.0.0.1:${port}/?v=1&m=PLACE&lg=es${flag ? "&networkEvidence=1" : ""}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(document.querySelector("#map.leaflet-container .leaflet-map-pane")));
  if (flag) await page.waitForFunction(() => Boolean(window.__NETWORK_EVIDENCE__));
  page.requests_ = requests;
  page.context_ = context;
  return page;
}
const close = (page) => page.context_.close();
const turnOn = async (page) => {
  await page.evaluate(() => window.__NETWORK_EVIDENCE__.setOn(true));
  await page.waitForFunction(() => !["LOADING", null].includes(window.__NETWORK_EVIDENCE__.snapshot().status));
};
const count = (page, cls) => page.locator(`.net-ev-row[data-class="${cls}"] .net-ev-row-count`).textContent();

test("public activation: the rail loads without a query flag and requests no per-portal artifact", async () => {
  const page = await openPublic();
  assert.equal(await page.locator("#netEvToggle").count(), 1);
  assert.equal((await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot())).mode, "public");
  assert.equal(page.requests_.some((url) => /data\/network\/local\//.test(url)), false);
  await close(page);
});

test("ON: the rail switch opens the card; counts equal the pure model and not-evaluable stays apart", async () => {
  const page = await open();
  assert.equal(await page.locator("#netEvToggle").count(), 1);
  await page.locator(".net-ev-rail .switch").click();
  await page.waitForFunction(() => window.__NETWORK_EVIDENCE__.snapshot().status === "READY");
  assert.match(await page.locator(".net-ev-fixture").textContent(), /FIXTURE SINTÉTICO/);
  const expected = summarize(artifact, 500);
  assert.equal(Number(await count(page, "IN_BOTH")), expected.in_both);
  assert.equal(Number(await count(page, "GAP")), expected.gap);
  assert.equal(Number(await count(page, "OUTSIDE")), expected.outside);
  assert.equal(Number(await count(page, "NOT_EVALUABLE")), expected.origins_not_evaluable);
  assert.match(await page.locator(".net-ev-denominator").textContent(), /5 portales evaluables de 7/);
  assert.match(await page.locator(".net-ev-threshold-note").textContent(), /I\.Gn\.2\.1\.2[\s\S]*no es ese indicador/);
  assert.match(await page.locator(".net-ev-robust").textContent(), /robusta entre variantes: 1 · sensible: 1/);

  // Map, card and model agree class by class at every threshold.
  for (const t of [500, 300, 800]) {
    await page.locator(`label[for="netEvT${t}"]`).click();
    const s = summarize(artifact, t);
    const drawn = await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().drawnByClass);
    assert.deepEqual(drawn, { IN_BOTH: s.in_both, GAP: s.gap, OUTSIDE: s.outside, NOT_EVALUABLE: s.origins_not_evaluable }, `map at ${t} m`);
    for (const cls of ["IN_BOTH", "GAP", "OUTSIDE", "NOT_EVALUABLE"]) assert.equal(Number(await count(page, cls)), drawn[cls], `card ${cls} at ${t} m`);
    for (const p of artifact.portals) {
      await page.evaluate((id) => window.__NETWORK_EVIDENCE__.select(id), p.id);
      assert.equal(await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().inspectorClass), p.classes[String(t)], `inspector ${p.id} at ${t} m`);
    }
  }
  await page.locator('label[for="netEvT300"]').click();
  const at300 = summarize(artifact, 300);
  assert.equal(Number(await count(page, "GAP")), at300.gap);
  assert.match(await page.locator(".net-ev-threshold-note").textContent(), /no un estándar municipal/);
  assert.equal(await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().layerCount), artifact.portals.length + artifact.facilities.length);
  await close(page);
});

test("a sensitive gap is explained by the variant that flips it; a not-evaluable portal is never called outside", async () => {
  const page = await open();
  await turnOn(page);
  await page.locator('.net-ev-details[data-part="gaps"] summary').click();
  await page.locator('.net-ev-gapbtn[data-portal="S4"]').click();
  const inspector = await page.locator(".net-ev-inspector").textContent();
  assert.match(inspector, /Brecha · sensible/);
  assert.match(inspector, /ignoran las restricciones de acceso/);
  assert.match(inspector, /hipótesis comprobable/);
  await page.evaluate(() => window.__NETWORK_EVIDENCE__.select("S6"));
  const s6 = await page.locator(".net-ev-inspector").textContent();
  assert.match(s6, /No evaluable/);
  assert.match(s6, /Sin tramo de red a ≤30 m/);
  assert.doesNotMatch(s6, /Fuera|Brecha/);
  await close(page);
});

test("export: the dossier re-derives to the card's numbers from the same artifact", async () => {
  const page = await open();
  await turnOn(page);
  await page.evaluate(() => window.__NETWORK_EVIDENCE__.select("S3"));
  const download = page.waitForEvent("download");
  await page.locator(".net-ev-export").click();
  assert.match((await download).suggestedFilename(), /^network-evidence-113-idb_200215-500m\.json$/);
  const dossier = await page.evaluate(() => window.__NETWORK_EVIDENCE_LAST_DOSSIER__);
  assert.equal(dossier.result.gap, Number(await count(page, "GAP")));
  assert.equal(dossier.selected_portal.id, "S3");
  assert.equal(dossier.licensing.publication_status, "LOCAL_ONLY");
  assert.deepEqual(verifyNetworkDossier(dossier, artifact, manifest.areas[0].artifact_sha256), { ok: true, problems: [] });
  await close(page);
});

test("the staging flag survives K11's address-bar rewrite and a reload", async () => {
  const page = await open();
  await page.waitForFunction(() => k11.restored);
  const before = await page.evaluate(() => window.location.search);
  await page.locator("#radiusSlider").evaluate((slider) => {
    slider.value = slider.value === slider.max ? slider.min : slider.max;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForFunction((previous) => window.location.search !== previous && /[?&]s=/.test(window.location.search), before);
  assert.match(await page.evaluate(() => window.location.search), /networkEvidence=1/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__NETWORK_EVIDENCE__));
  assert.match(await page.evaluate(() => window.location.search), /networkEvidence=1/);
  await close(page);
});

test("abstains with no figures when the artifact is missing or its fingerprint differs", async () => {
  for (const [mode, reason] of [["missing", "NOT_BUILT"], ["tampered", "FINGERPRINT"]]) {
    const page = await open({ artifactMode: mode });
    await turnOn(page);
    assert.equal(await page.locator(".net-ev-abstain").getAttribute("data-reason"), reason);
    assert.equal(await page.locator(".net-ev-rows").count(), 0);
    assert.equal(await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().layerCount), 0);
    await close(page);
  }
});

test("phone viewport: the card stays inside the screen and its controls are reachable", async () => {
  const page = await open({ viewport: { width: 390, height: 844 } });
  await turnOn(page);
  const box = await page.locator("#netEvPanel").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, `panel within width: ${JSON.stringify(box)}`);
  assert.ok(box.height <= 844 * 0.6, "panel leaves the map visible");
  await page.locator('label[for="netEvT800"]').click();
  assert.equal(await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().threshold), 800);
  await page.locator(".net-ev-close").click();
  assert.equal(await page.locator("#netEvPanel").isHidden(), true);
  assert.equal(await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().layerCount), 0);
  await close(page);
});

// --- Fase 1B: several areas, territorial comparison, aggregate (public-candidate) mode ---
const second = makeSecondSyntheticArtifact();
const secondBytes = canonicalBytes(second);
const multiManifest = syntheticManifestFor([{ artifact, bytes }, { artifact: second, bytes: secondBytes }]);
const summary = { schema: "network-evidence-summary/1", publication_status: "AGGREGATE_PUBLISHABLE",
  areas: [aggregateFromArtifact(artifact), aggregateFromArtifact(second)] };

async function openMulti({ perPortal = true, viewport = { width: 1366, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.route("**/data/network/manifest.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(multiManifest) }));
  await page.route("**/data/network/summary_1b.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(summary) }));
  await page.route("**/data/network/local/**", (route) => {
    if (!perPortal) return route.fulfill({ status: 404, body: "Not found" });
    const body = route.request().url().includes("barrio-174") ? secondBytes : bytes;
    return route.fulfill({ contentType: "application/json", body });
  });
  await page.goto(`http://127.0.0.1:${port}/?v=1&m=PLACE&lg=es&networkEvidence=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__NETWORK_EVIDENCE__));
  page.context_ = context;
  return page;
}

test("several areas: the selector switches area, and the comparison repeats each area's own counts", async () => {
  const page = await openMulti();
  await turnOn(page);
  assert.equal(await page.locator(".net-ev-areas input").count(), 2);
  await page.locator('label[for="netEvABARRIO174"]').click();
  await page.waitForFunction(() => window.__NETWORK_EVIDENCE__.snapshot().areaId === "BARRIO:174" && window.__NETWORK_EVIDENCE__.snapshot().status === "READY");
  assert.match(await page.locator(".net-ev-scope").textContent(), /Los Rosales \(fixture\)/);
  await page.locator('.net-ev-details[data-part="compare"] summary').click();
  await page.waitForFunction(() => (window.__NETWORK_EVIDENCE__.snapshot().comparison || []).length === 2);
  const rows = await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().comparison);
  assert.deepEqual(rows.map((r) => [r.area.code, r.comparable, r.gap]), [["113", true, summarize(artifact, 500).gap], ["174", true, summarize(second, 500).gap]]);
  assert.equal(await page.locator('.net-ev-compare tr[data-area="174"]').count(), 1);
  assert.match(await page.locator(".net-ev-compare caption").textContent(), /500 m/);
  await close(page);
});

test("aggregate mode: without per-portal artifacts the card shows the published aggregates and draws no points", async () => {
  const page = await openMulti({ perPortal: false });
  await turnOn(page);
  const snap = await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot());
  assert.equal(snap.status, "AGGREGATE");
  assert.equal(snap.layerCount, 0);
  assert.match(await page.locator(".net-ev-aggregate-note").textContent(), /sin detalle por portal/);
  const s = summarize(artifact, 500);
  assert.equal(Number(await count(page, "GAP")), s.gap);
  assert.equal(Number(await count(page, "NOT_EVALUABLE")), s.origins_not_evaluable);
  // No per-portal surface in aggregate mode; the export is the aggregate dossier.
  assert.equal(await page.locator(".net-ev-inspector, .net-ev-gaplist").count(), 0);
  assert.equal(await page.locator(".net-ev-export").count(), 1);
  await page.locator('label[for="netEvT800"]').click();
  assert.equal(Number(await count(page, "GAP")), summarize(artifact, 800).gap);
  await page.locator('.net-ev-details[data-part="compare"] summary').click();
  await page.waitForFunction(() => (window.__NETWORK_EVIDENCE__.snapshot().comparison || []).length === 2);
  await close(page);
});

// --- Fase 1C: public, aggregate-only release with no query flag ---
// Uses the REAL committed summary and the official barrio geometry (both publishable).
const publicSummaryBytes = fs.readFileSync(path.join(ROOT, "data", "network", "summary_1b.json"));
const publicSummary = JSON.parse(publicSummaryBytes.toString("utf8"));
const publicSha = createHash("sha256").update(publicSummaryBytes).digest("hex");

async function openPublic({ viewport = { width: 1366, height: 900 }, tamper = false } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  if (tamper) {
    await page.route("**/data/network/summary_1b.json", (route) => route.fulfill({ contentType: "application/json", body: publicSummaryBytes.toString("utf8").replace('"gap": 465', '"gap": 466') }));
  }
  await page.goto(`http://127.0.0.1:${port}/?v=1&m=PLACE&lg=es`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__NETWORK_EVIDENCE__));
  page.requests_ = requests;
  page.context_ = context;
  return page;
}

test("public release: official barrios, thematic classes, not-evaluated barrios, no per-portal request", async () => {
  const page = await openPublic();
  assert.match(await page.locator(".net-ev-rail-note").textContent(), /5 barrios de contraste/);
  await page.locator(".net-ev-rail .switch").click();
  await page.waitForFunction(() => window.__NETWORK_EVIDENCE__.snapshot().status === "AGGREGATE" && window.__NETWORK_EVIDENCE__.snapshot().drawnAreas);
  const snap = await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot());
  assert.equal(snap.mode, "public");
  assert.equal(snap.layerCount, 0, "no portal points");
  assert.equal(snap.drawnAreas.studied, 5);
  assert.equal(snap.drawnAreas.not_evaluated, 126);
  assert.deepEqual(Object.keys(snap.drawnAreas.classes).sort(), publicSummary.areas.map((a) => a.area.id).sort());
  assert.match(await page.locator(".net-ev-aggregate-note").textContent(), /no residentes|no es un porcentaje/);
  for (const threshold of [300, 500, 800]) {
    await page.locator(`label[for="netEvT${threshold}"]`).click();
    for (const area of publicSummary.areas) {
      await page.evaluate((id) => window.__NETWORK_EVIDENCE__.selectArea(id), area.area.id);
      await page.waitForFunction((id) => {
        const state = window.__NETWORK_EVIDENCE__.snapshot();
        return state.areaId === id && state.status === "AGGREGATE";
      }, area.area.id);
      const state = await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot());
      const expected = area.by_threshold[String(threshold)];
      assert.equal(state.threshold, threshold);
      assert.equal(Number(await count(page, "GAP")), expected.gap);
      assert.equal(Number(await count(page, "NOT_EVALUABLE")), expected.origins_not_evaluable);
      assert.equal(state.drawnAreas.classes[area.area.id], gapShareClass(expected.gap_share_of_straight_line_inside_pct));
    }
  }
  await page.locator('label[for="netEvT500"]').click();
  await page.evaluate(() => window.__NETWORK_EVIDENCE__.selectArea("BARRIO:113"));
  await page.waitForFunction(() => {
    const state = window.__NETWORK_EVIDENCE__.snapshot();
    return state.areaId === "BARRIO:113" && state.status === "AGGREGATE";
  });
  const s = publicSummary.areas[0].by_threshold["500"];
  assert.equal(Number(await count(page, "GAP")), s.gap);
  assert.equal(Number(await count(page, "NOT_EVALUABLE")), s.origins_not_evaluable);
  assert.deepEqual(await page.locator('.net-ev-details[data-part="method"] a[href^="https://doi.org/"]').evaluateAll((links) => links.map((link) => link.getAttribute("href"))), [
    "https://doi.org/10.5281/zenodo.24288645",
    "https://doi.org/10.5281/zenodo.24664797",
  ]);
  await page.locator('label[for="netEvABARRIO045"]').click();
  await page.waitForFunction(() => window.__NETWORK_EVIDENCE__.snapshot().areaId === "BARRIO:045");
  assert.equal(await page.locator(".net-ev-repr-note").count() > 0, true, "Lista representation warning");
  await page.locator('label[for="netEvT800"]').click();
  assert.equal(Number(await count(page, "GAP")), publicSummary.areas.find((a) => a.area.code === "045").by_threshold["800"].gap);
  assert.equal(page.requests_.filter((url) => /data\/network\/local/.test(url)).length, 0, "the public release never requests per-portal data");
  await close(page);
});

test("public release: comparison equals the model and the aggregate dossier verifies", async () => {
  const page = await openPublic();
  await turnOn(page);
  await page.evaluate(() => window.__NETWORK_EVIDENCE__.openComparison());
  await page.waitForFunction(() => (window.__NETWORK_EVIDENCE__.snapshot().comparison || []).length === 5);
  assert.deepEqual(await page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot().comparison), compareAggregates(publicSummary.areas, 500));
  const download = page.waitForEvent("download");
  await page.locator(".net-ev-export").click();
  assert.match((await download).suggestedFilename(), /^network-evidence-aggregate-113-500m\.json$/);
  const dossier = await page.evaluate(() => window.__NETWORK_EVIDENCE_LAST_DOSSIER__);
  assert.deepEqual(verifyAggregateDossier(dossier, publicSummary, publicSha), { ok: true, problems: [] });
  assert.equal(dossier.reproduction.archive_doi, "10.5281/zenodo.24288645");
  assert.equal(dossier.reproduction.barrier_archive_doi, "10.5281/zenodo.24664797");
  await close(page);
});

test("public release: a summary that does not match its manifest fingerprint is never shown", async () => {
  const page = await openPublic({ tamper: true });
  await turnOn(page);
  assert.equal(await page.locator(".net-ev-abstain").getAttribute("data-reason"), "FINGERPRINT");
  assert.equal(await page.locator(".net-ev-rows").count(), 0);
  await close(page);
});

test("public release on a phone: the selected barrio is framed above the card", async () => {
  const page = await openPublic({ viewport: { width: 390, height: 844 } });
  await page.locator("#mobileLayersButton").click();
  const researchGroup = page.locator('details[data-rail-group="research"]');
  if (await researchGroup.getAttribute("open") === null) await researchGroup.locator("summary").click();
  await page.locator(".net-ev-rail .switch").click();
  await page.waitForFunction(() => window.__NETWORK_EVIDENCE__.snapshot().status === "AGGREGATE");
  await page.evaluate(() => window.__NETWORK_EVIDENCE__.selectArea("BARRIO:174"));
  await page.waitForFunction(() => window.__NETWORK_EVIDENCE__.snapshot().areaId === "BARRIO:174" && window.__NETWORK_EVIDENCE__.snapshot().drawnAreas);
  const box = await page.locator("#netEvPanel").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390);
  await close(page);
});

// --- Workspace controls: move, minimise, restore. Presentation only. ---
const panelBox = (page) => page.locator("#netEvPanel").boundingBox();
const snapshot = (page) => page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot());
const mapCentre = (page) => page.locator("#map .leaflet-map-pane").evaluate((node) => node.style.transform);
const inside = (box, viewport) => box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height;
async function dragHead(page, dx, dy, target = ".net-ev-head-text") {
  const grip = await page.locator(`#netEvPanel ${target}`).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + dx, grip.y + grip.height / 2 + dy, { steps: 6 });
  await page.mouse.up();
}

test("panel desktop: drag by the header stays on screen and never pans the map; reset restores", async () => {
  const viewport = { width: 1366, height: 900 };
  const page = await openPublic({ viewport });
  await turnOn(page);
  await page.waitForTimeout(600); // let the framing animation settle
  const origin = await panelBox(page);
  assert.equal(await page.locator("#netEvResetPos").isHidden(), true, "nothing to reset yet");
  const mapCredit = await page.locator("#map > .leaflet-control-container .leaflet-control-attribution").boundingBox();
  assert.ok(origin.y + origin.height <= mapCredit.y, "default placement leaves the map credit readable");
  const centre = await mapCentre(page);
  await dragHead(page, 420, -120);
  const moved = await panelBox(page);
  assert.ok(moved.x > origin.x + 300, `panel moved: ${JSON.stringify([origin, moved])}`);
  assert.equal(await mapCentre(page), centre, "dragging the panel must not move the map");

  // Far outside the window: clamped inside it and below the header.
  await dragHead(page, 5000, -5000);
  const clamped = await panelBox(page);
  const header = await page.locator(".map-header").boundingBox();
  assert.ok(inside(clamped, viewport), `inside viewport: ${JSON.stringify(clamped)}`);
  assert.ok(clamped.y >= header.y + header.height, "below the page header");

  // A drag that starts on a control is not a drag.
  await dragHead(page, -300, 0, "#netEvMinimise");
  assert.equal((await panelBox(page)).x, clamped.x);

  await page.locator("#netEvResetPos").click();
  const back = await panelBox(page);
  assert.ok(Math.abs(back.x - origin.x) <= 1 && Math.abs(back.y + back.height - (origin.y + origin.height)) <= 1, `restored: ${JSON.stringify([origin, back])}`);
  assert.equal((await snapshot(page)).position, null);
  await close(page);
});

test("panel desktop: minimise keeps area, threshold, comparison and map layer; restore brings them back", async () => {
  const page = await openPublic();
  await turnOn(page);
  await page.locator('label[for="netEvABARRIO045"]').click();
  await page.waitForFunction(() => window.__NETWORK_EVIDENCE__.snapshot().areaId === "BARRIO:045" && window.__NETWORK_EVIDENCE__.snapshot().status === "AGGREGATE");
  await page.locator('label[for="netEvT800"]').click();
  await page.locator('.net-ev-details[data-part="compare"] summary').click();
  await page.waitForFunction(() => (window.__NETWORK_EVIDENCE__.snapshot().comparison || []).length === 5);
  const before = await snapshot(page);
  const fullHeight = (await panelBox(page)).height;

  await page.locator("#netEvMinimise").click();
  const minimised = await snapshot(page);
  assert.equal(minimised.minimised, true);
  assert.equal(minimised.on, true);
  assert.deepEqual([minimised.areaId, minimised.threshold, minimised.comparison, minimised.drawnAreas],
    [before.areaId, before.threshold, before.comparison, before.drawnAreas]);
  assert.ok((await panelBox(page)).height < 70 && fullHeight > 300);
  assert.equal(await page.locator(".net-ev-rows").isHidden(), true);
  assert.match(await page.locator(".net-ev-summary").textContent(), /Lista · 800 m/);
  assert.equal(await page.locator("#netEvMinimise").getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator("#netEvMinimise").getAttribute("aria-label"), "Restaurar panel");
  assert.ok(await page.locator("path.net-ev-barrio").count() > 0, "thematic layer still on the map");

  await page.keyboard.press("Enter"); // focus stayed on the toggle: restore by keyboard
  assert.equal((await snapshot(page)).minimised, false);
  assert.equal(await page.locator('.net-ev-details[data-part="compare"] table').isVisible(), true);
  assert.equal(await page.locator("#netEvT800").isChecked(), true);

  // Closing is still different from minimising: it removes the layer.
  await page.locator("#netEvClose").click();
  assert.equal(await page.locator("#netEvPanel").isHidden(), true);
  assert.equal(await page.locator("path.net-ev-barrio").count(), 0);
  await close(page);
});

test("panel desktop: keyboard moves it, rerender keeps focus, resize keeps it reachable, session keeps it", async () => {
  const page = await openPublic();
  await turnOn(page);
  const origin = await panelBox(page);
  await page.locator("#netEvMove").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowUp");
  const moved = await panelBox(page);
  assert.equal(Math.round(moved.x - origin.x), 128);
  // At least one step up; more if the clamp also lifts it clear of the map attribution.
  assert.ok(origin.y - moved.y >= 15, `moved up: ${origin.y - moved.y}`);
  const credit = await page.locator("#map > .leaflet-control-container .leaflet-control-attribution").boundingBox();
  assert.ok(moved.y + moved.height <= credit.y || moved.x >= credit.x + credit.width || moved.x + moved.width <= credit.x, "attribution stays readable");

  await page.locator("#netEvT500").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal((await snapshot(page)).threshold, 800);
  assert.equal(await page.evaluate(() => document.activeElement.id), "netEvT800", "rerender keeps keyboard focus");

  // Content growing near the bottom: the card is pulled back inside, not cut off.
  await dragHead(page, 2000, 2000);
  await page.locator('.net-ev-details[data-part="method"] summary').click();
  await page.waitForTimeout(200);
  assert.ok(inside(await panelBox(page), { width: 1366, height: 900 }));
  const preferred = (await snapshot(page)).position;

  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForTimeout(200);
  assert.ok(inside(await panelBox(page), { width: 900, height: 600 }), JSON.stringify(await panelBox(page)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const phone = await panelBox(page);
  assert.ok(inside(phone, { width: 390, height: 844 }) && phone.x < 20, `phone layout drops the desktop position: ${JSON.stringify(phone)}`);
  assert.equal(await page.locator("#netEvMove").isHidden(), true);
  assert.equal(await page.locator("#netEvResetPos").isHidden(), true);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.waitForTimeout(200);
  assert.deepEqual((await snapshot(page)).position, preferred, "preference survives the narrow layout");

  await page.locator("#netEvMinimise").click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__NETWORK_EVIDENCE__));
  await turnOn(page);
  const restored = await snapshot(page);
  assert.equal(restored.minimised, true);
  assert.deepEqual(restored.position, preferred);
  assert.ok(inside(await panelBox(page), { width: 1366, height: 900 }));
  await close(page);
});

test("panel phone: minimise frees the map with no horizontal scroll, overlap or lost state; no free drag", async () => {
  const viewport = { width: 390, height: 844 };
  const page = await openPublic({ viewport });
  await turnOn(page);
  await page.locator('label[for="netEvT300"]').click();
  await page.waitForTimeout(500);
  const expanded = await panelBox(page);
  await dragHead(page, 60, -200);
  assert.deepEqual(await panelBox(page), expanded, "no free drag on a phone");
  for (const id of ["#netEvMinimise", "#netEvClose"]) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, `${id} touch target`);
  }
  await page.locator("#netEvMinimise").click();
  const bar = await panelBox(page);
  assert.ok(inside(bar, viewport) && bar.height < 80, JSON.stringify(bar));
  assert.equal((await snapshot(page)).threshold, 300);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const selector of ["#mobileLayersButton", ".leaflet-control-zoom", "#map > .leaflet-control-container .leaflet-control-attribution", "#analysisPanel"]) {
    const other = await page.locator(selector).first().boundingBox().catch(() => null);
    if (other) assert.equal(overlaps(bar, other), false, `no overlap with ${selector}: ${JSON.stringify([bar, other])}`);
  }
  await page.locator("#netEvMinimise").click();
  assert.equal((await snapshot(page)).minimised, false);
  await close(page);
});

test.after(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
});
