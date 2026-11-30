// Network Evidence commands (Level 2A) — real-browser contract.
//
// The grammar and planner are covered by tests/nl_command_network.test.mjs. THIS
// suite settles what only the running application can: that Execute moves the panel
// to what was asked, that every figure in the answer equals the committed published
// summary and the panel's own, that refusals change nothing, that receipts and the
// exported dossier verify, and that voice takes the same path.
// The speech engine is a FAKE: no microphone and no audio are exercised.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { compareAggregates, verifyAggregateDossier, verifyNetworkReading } from "../js/network-evidence.js";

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

const summaryBytes = fs.readFileSync(path.join(ROOT, "data", "network", "summary_1b.json"));
const summary = JSON.parse(summaryBytes.toString("utf8"));
const summarySha = createHash("sha256").update(summaryBytes).digest("hex");
const row = (id, t) => compareAggregates(summary.areas, t).find((r) => r.area.id === id);

const FAKE_SPEECH = () => {
  const rec = { instances: [] };
  window.__rec = rec;
  window.SpeechRecognition = class {
    constructor() { rec.instances.push(this); }
    start() {}
    stop() {}
    abort() {}
    static available() { return Promise.resolve("available"); }
    static install() { return Promise.resolve(true); }
  };
};

async function openApp(t, { viewport = { width: 1366, height: 900 }, tamper = false } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  t.after(() => context.close());
  await context.addInitScript(FAKE_SPEECH);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(String(error.message)));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    requests.push(url.pathname);
    if (tamper && url.pathname.endsWith("/summary_1b.json")) return route.fulfill({ contentType: "application/json", body: summaryBytes.toString("utf8").replace('"gap": 465', '"gap": 466') });
    return route.continue();
  });
  await page.goto(`http://127.0.0.1:${port}/?lg=es`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__NETWORK_EVIDENCE__));
  await page.selectOption("#languageSelect", "es");
  // The first-visit invitation would cover the phone layout; the person dismisses it.
  const later = page.locator("[data-tutorial-later]");
  if (await later.count()) await later.click();
  if (viewport.width > 850) await page.click("#nlCommandToggle");
  else { await page.click("#geoSearchToggle"); await page.click("#nlCommandFromFinder"); }
  await page.waitForSelector("#nlCommandPanel:not([hidden])");
  return { page, errors, requests };
}

const panelState = (page) => page.evaluate(() => window.__NETWORK_EVIDENCE__.snapshot());
const state = (page) => page.getAttribute("#nlCommandPanel", "data-state");
async function interpret(page, text) {
  await page.fill("#nlCommandInput", text);
  await page.press("#nlCommandInput", "Enter");
  await page.waitForFunction(() => !["idle", "running"].includes(document.getElementById("nlCommandPanel").dataset.state));
}
async function execute(page) {
  await page.click("#nlCommandExecute");
  await page.waitForFunction(() => !["preview", "running"].includes(document.getElementById("nlCommandPanel").dataset.state));
}
async function ask(page, text) {
  await interpret(page, text);
  assert.equal(await state(page), "preview", `${text}: ${await page.textContent("#nlCommandStatus")}`);
  await execute(page);
  assert.equal(await state(page), "applied", `${text}: ${await page.textContent("#nlCommandStatus")}`);
}
const answerText = (page) => page.textContent(".nl-command-answer");
const receipt = async (page) => JSON.parse(await page.textContent(".nl-command-receipt-json"));
const reading = async (page) => (await receipt(page)).evidence.reading;
const es = (n) => Number(n).toLocaleString("es-ES", { maximumFractionDigits: 1 });

test("preview changes nothing; Execute opens the panel and answers with the published figures", async (t) => {
  const { page, errors, requests } = await openApp(t);
  assert.equal(requests.some((url) => /data\/network\//.test(url)), false, "nothing fetched until asked");
  await interpret(page, "Analiza Lista a 500 metros");
  assert.equal(await state(page), "preview");
  assert.equal((await panelState(page)).on, false, "a preview does not open the panel");
  assert.match(await page.textContent("#nlCommandOutput"), /Lista \(045\)[\s\S]*500 m[\s\S]*Instalaciones deportivas básicas/);
  await execute(page);
  assert.equal(await state(page), "applied");

  const now = await panelState(page);
  assert.deepEqual([now.on, now.areaId, now.threshold, now.status], [true, "BARRIO:045", 500, "AGGREGATE"]);
  const expected = row("BARRIO:045", 500);
  const text = await answerText(page);
  assert.ok(text.includes(`${expected.gap} de ${expected.within_by_straight_line} portales dentro en línea recta (${es(expected.gap_share_of_straight_line_inside_pct)} %)`), text);
  assert.match(text, /no residentes/);
  assert.match(text, /no en su entrada real/, "IDB destination limit");
  assert.match(text, /Aceras mapeadas como vías propias/, "Lista warning");
  assert.equal(Number(await page.locator('.net-ev-row[data-class="GAP"] .net-ev-row-count').textContent()), expected.gap, "answer and panel agree");

  const executed = await receipt(page);
  assert.deepEqual([executed.operation, executed.status], ["show_network_evidence", "applied"]);
  assert.deepEqual(executed.command, { version: 3, action: "show_network_evidence", topic: "summary", area: "BARRIO:045", thresholdM: 500 });
  const record = executed.evidence.reading;
  assert.deepEqual(record.rows, [expected]);
  assert.equal(record.data_version.summary_sha256, summarySha);
  assert.deepEqual(verifyNetworkReading(record, summary, summarySha), { ok: true, problems: [] });
  assert.deepEqual(await page.locator(".nl-command-answer a").evaluateAll((links) => links.map((a) => a.getAttribute("href"))), record.dois.map((doi) => `https://doi.org/${doi}`));
  assert.equal(requests.some((url) => /data\/network\/local\//.test(url)), false, "no per-portal data");
  assert.deepEqual(errors, []);
});

test("topics, comparison and minimised panel: the answer follows the same model", async (t) => {
  const { page, errors } = await openApp(t);
  await ask(page, "Muéstrame la brecha de Prosperidad");
  assert.deepEqual((await reading(page)).rows, [row("BARRIO:052", 500)]);

  await page.click("#netEvMinimise");
  await ask(page, "Muéstrame las limitaciones de Lista");
  assert.equal((await panelState(page)).minimised, false, "the effect is made visible");
  assert.equal(await page.locator('.net-ev-details[data-part="method"]').getAttribute("open"), "");
  assert.match(await answerText(page), /Los indicios de barrera no se publican/);
  assert.doesNotMatch(await answerText(page), /portales dentro en línea recta/);

  await ask(page, "Muestra los no evaluables en Puerta Bonita a 300 metros");
  assert.ok((await answerText(page)).includes(`No evaluables (sin conexión válida a la red): ${row("BARRIO:115", 300).origins_not_evaluable}`));

  await ask(page, "Compara San Isidro y Los Rosales a 800 metros");
  const now = await panelState(page);
  assert.deepEqual([now.areaId, now.threshold, now.comparison.length], ["BARRIO:113", 800, 5]);
  assert.equal(await page.locator(".net-ev-compare").isVisible(), true);
  assert.deepEqual((await reading(page)).rows, [row("BARRIO:113", 800), row("BARRIO:174", 800)]);
  assert.match(await answerText(page), /no es un ranking/);
  assert.deepEqual(errors, []);
});

test("abstentions change nothing: not evaluated, district, threshold, ambiguity, missing barrio", async (t) => {
  const { page, errors } = await openApp(t);
  await ask(page, "Analiza Lista a 500 metros");
  const before = await panelState(page);
  const cases = [
    ["Analiza Sol", /«Sol» no se ha evaluado[\s\S]*San Isidro, Los Rosales, Prosperidad, Puerta Bonita, Lista/],
    ["Analiza el distrito de Villaverde", /nunca un distrito entero/],
    ["Analiza Lista a 1000 metros", /300, 500, 800/],
    ["Muéstrame la brecha de parques en Lista", /solo cubre instalaciones deportivas básicas/],
  ];
  for (const [text, message] of cases) {
    await interpret(page, text);
    assert.equal(await state(page), "rejected", text);
    assert.match(await page.textContent("#nlCommandStatus"), message, text);
    assert.equal(await page.locator("#nlCommandExecute").isVisible(), false, text);
  }
  await interpret(page, "Analiza Carabanchel");
  assert.equal(await state(page), "choice", "an ambiguous name is never picked");
  assert.deepEqual(await panelState(page), before);

  await page.click("#netEvClose");
  await interpret(page, "Muéstrame la brecha");
  assert.match(await page.textContent("#nlCommandStatus"), /Indica el barrio/);
  assert.equal((await panelState(page)).on, false);
  assert.deepEqual(errors, []);
});

test("export: the existing aggregate dossier is downloaded and verifies", async (t) => {
  const { page, errors } = await openApp(t);
  await interpret(page, "Exporta la evidencia");
  assert.match(await page.textContent("#nlCommandStatus"), /Indica el barrio/);
  await ask(page, "Analiza San Isidro a 300 metros");
  const download = page.waitForEvent("download");
  await ask(page, "Exporta la evidencia");
  assert.equal((await download).suggestedFilename(), "network-evidence-aggregate-113-300m.json");
  assert.match(await answerText(page), /Dossier descargado y verificado: network-evidence-aggregate-113-300m\.json/);
  const dossier = await page.evaluate(() => window.__NETWORK_EVIDENCE_LAST_DOSSIER__);
  assert.deepEqual(verifyAggregateDossier(dossier, summary, summarySha), { ok: true, problems: [] });
  assert.deepEqual(errors, []);
});

test("a summary that fails its fingerprint: the command abstains and nothing is claimed", async (t) => {
  const { page } = await openApp(t, { tamper: true });
  await interpret(page, "Analiza San Isidro");
  assert.equal(await state(page), "rejected");
  assert.match(await page.textContent("#nlCommandStatus"), /no está disponible/);
  assert.equal((await panelState(page)).on, false);
});

test("voice (fake engine): a spoken sentence takes the typed path and still needs Execute", async (t) => {
  const { page, errors } = await openApp(t);
  await page.click("#nlCommandMic");
  await page.waitForFunction(() => window.__rec.instances.length === 1);
  await page.evaluate(() => {
    const r = window.__rec.instances[0];
    r.onaudiostart();
    r.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: "analiza prosperidad a quinientos metros" }], { isFinal: true })] });
    r.onend();
  });
  await page.waitForFunction(() => document.getElementById("nlCommandPanel").dataset.state === "preview");
  assert.equal((await panelState(page)).on, false, "speech alone executes nothing");
  await execute(page);
  assert.deepEqual((await reading(page)).rows, [row("BARRIO:052", 500)]);
  assert.deepEqual(errors, []);
});

test("phone: the command and its answer fit without horizontal scroll", async (t) => {
  const { page, errors } = await openApp(t, { viewport: { width: 390, height: 844 } });
  await ask(page, "Analiza Lista a 800 metros");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  const box = await page.locator("#nlCommandPanel").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  assert.equal(await page.evaluate(() => { const p = document.getElementById("nlCommandPanel"); return p.scrollWidth <= p.clientWidth; }), true);
  assert.deepEqual(errors, []);
});
