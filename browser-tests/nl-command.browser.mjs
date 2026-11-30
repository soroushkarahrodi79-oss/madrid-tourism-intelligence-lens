// Typed map command (Gate 2) — real-browser regressions.
//
// The parser, resolver and preview model are covered by tests/nl_command.test.mjs
// and the command core by tests/spatial_command.test.mjs + spatial-command.browser.mjs.
// THIS suite settles what only the running application can:
//   * the visible panel: open / close, focus, Enter, Escape, labels, live regions;
//   * that a typed instruction, interpreted and executed through the panel, leaves
//     the application in the SAME state, with the SAME per-Lens readings, as the
//     equivalent structured command executed on a SEPARATE page (which
//     spatial-command.browser.mjs in turn proves equal to the manual controls);
//   * that every refusal, ambiguity and stale interpretation changes NOTHING;
//   * Spanish, and the phone layout.
//
// Expected states are produced on a separate page by the Gate 1 seam, so no
// expectation is derived from the panel under test.

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { ".css": "text/css", ".geojson": "application/geo+json", ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };

const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const target = path.resolve(ROOT, pathname === "/" ? "index.html" : pathname.slice(1));
  if (!target.startsWith(`${ROOT}${path.sep}`) && target !== path.join(ROOT, "index.html")) return response.writeHead(403).end();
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

const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function openApp(t, { viewport = { width: 1280, height: 900 }, language } = {}) {
  const context = await browser.newContext({ viewport });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error.message)));
  await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort()));
  await page.goto(`http://127.0.0.1:${port}/?haloRegressionTest=1`, { waitUntil: "networkidle" });
  await page.evaluate(() => window.__GEO_SEARCH_TEST__.whenModuleReady());
  await page.waitForFunction(() => {
    const status = window.__GEO_SEARCH_TEST__.snapshot().universeStatus;
    return status.administrative === "ready" && status.ambito === "ready";
  });
  if (language) { await page.selectOption("#languageSelect", language); await frames(page); }
  await frames(page);
  return { page, errors };
}

// Everything an equivalence claim is judged on (the Gate 1 suite's own list).
async function world(page) {
  await frames(page);
  return page.evaluate(() => ({
    k11State: window.__HALO_REGRESSION__.k11State(),
    readings: window.__SPATIAL_COMMAND_TEST__.readings(),
    view: window.__HALO_REGRESSION__.mapView(),
    state: window.__SPATIAL_COMMAND_TEST__.state(),
    slider: document.getElementById("radiusSlider").value,
    radiusText: document.getElementById("radiusText").textContent,
  }));
}

const run = (page, command) => page.evaluate((c) => window.__SPATIAL_COMMAND_TEST__.execute(c), command);
const D = (code) => ({ type: "official_area", id: `DISTRICT:${code}` });

async function openPanel(page) {
  await page.click("#nlCommandToggle");
  await page.waitForSelector("#nlCommandPanel:not([hidden])");
}
async function interpret(page, text) {
  await page.fill("#nlCommandInput", text);
  await page.press("#nlCommandInput", "Enter");
  await frames(page);
}
const statusText = (page) => page.textContent("#nlCommandStatus");
const outputText = (page) => page.textContent("#nlCommandOutput");
const openCategory = (page, category) => page.evaluate((c) => { document.querySelector(`#nlCommandExampleList details[data-category=${c}]`).open = true; }, category);
const executeVisible = async (page) => (await page.locator("#nlCommandExecute").isVisible()) && !(await page.locator("#nlCommandExecute").isDisabled());

// ---------------------------------------------------------------- panel & a11y

test("the panel is discoverable, labelled, keyboard-operable and closed by default", async (t) => {
  const { page, errors } = await openApp(t);
  assert.equal(await page.locator("#nlCommandPanel").isHidden(), true);
  const toggle = await page.evaluate(() => {
    const b = document.getElementById("nlCommandToggle");
    const box = b.getBoundingClientRect();
    return { label: b.getAttribute("aria-label"), expanded: b.getAttribute("aria-expanded"), controls: b.getAttribute("aria-controls"), w: box.width, h: box.height, text: b.textContent.trim() };
  });
  assert.equal(toggle.label, "Open the map command panel");
  assert.equal(toggle.expanded, "false");
  assert.equal(toggle.controls, "nlCommandPanel");
  assert.ok(toggle.h >= 44 && toggle.w >= 44, `toggle target ${toggle.w}x${toggle.h}`);

  await page.focus("#nlCommandToggle");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#nlCommandPanel:not([hidden])");
  const open = await page.evaluate(() => {
    const panel = document.getElementById("nlCommandPanel");
    const input = document.getElementById("nlCommandInput");
    return {
      expanded: document.getElementById("nlCommandToggle").getAttribute("aria-expanded"),
      focusIsInput: document.activeElement === input,
      role: panel.getAttribute("role"),
      labelledBy: document.getElementById(panel.getAttribute("aria-labelledby")).textContent.trim(),
      inputLabel: document.querySelector('label[for="nlCommandInput"]').textContent.trim(),
      statusRole: document.getElementById("nlCommandStatus").getAttribute("role"),
      outputLive: document.getElementById("nlCommandOutput").getAttribute("aria-live"),
      scope: panel.querySelector(".nl-command-scope").textContent,
      examples: [...document.querySelectorAll("#nlCommandExampleList button")].map((b) => b.textContent),
      // Gate 3 authorizes exactly one microphone control (the push-to-talk Speak button and its label).
      mic: [...document.querySelectorAll("#nlCommandPanel [id*=mic i], #nlCommandPanel [class*=mic i], #nlCommandPanel [aria-label*=micr i]")].map((el) => el.id).sort(),
    };
  });
  assert.equal(open.expanded, "true");
  assert.equal(open.focusIsInput, true, "opening moves focus to the labelled field");
  assert.equal(open.role, "dialog");
  assert.equal(open.labelledBy, "Map command");
  assert.match(open.inputLabel, /short instruction/);
  assert.equal(open.statusRole, "status");
  assert.equal(open.outputLive, "polite");
  assert.match(open.scope, /not an assistant/);
  assert.equal(open.examples.length, 13);
  assert.deepEqual(open.mic, ["nlCommandMic", "nlCommandMicLabel"], "the only microphone surface is the Gate 3 push-to-talk control");

  // Escape closes, returns focus to the opener, and leaves the map as it was.
  const before = await world(page);
  await page.keyboard.press("Escape");
  await page.waitForSelector("#nlCommandPanel", { state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement.id), "nlCommandToggle");
  assert.equal(await page.getAttribute("#nlCommandToggle", "aria-expanded"), "false");
  assert.deepEqual(await world(page), before);
  assert.deepEqual(errors, []);
});

test("Enter interprets but never executes; Execute alone applies a validated interpretation", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  const before = await world(page);
  await interpret(page, "Compara dos círculos de 500 metros en Barajas y Hortaleza.");
  assert.match(await statusText(page), /nothing has changed yet/);
  assert.match(await outputText(page), /circle of 500 m/);
  assert.match(await outputText(page), /not administrative boundaries/);
  assert.match(await outputText(page), /NOT the complete official area/, "the circle-not-area warning is in the preview");
  assert.equal(await executeVisible(page), true);
  assert.deepEqual(await world(page), before, "Enter alone changed nothing");
  await page.press("#nlCommandInput", "Enter"); // a second Enter re-interprets, still nothing applied
  assert.deepEqual(await world(page), before);

  await page.click("#nlCommandExecute");
  await frames(page);
  assert.match(await statusText(page), /^Executed:/);
  assert.match(await outputText(page), /NOT the complete official area/, "the scope warning outlives execution");
  assert.equal(await page.locator("#nlCommandExecute").isVisible(), false, "the action row is gone after execution");

  // Equivalence with the structured command on a SEPARATE page.
  const reference = await openApp(t);
  const receipt = await run(reference.page, { version: 1, action: "compare_locations", a: { location: D("21"), radiusM: 500 }, b: { location: D("16"), radiusM: 500 } });
  assert.equal(receipt.status, "applied");
  assert.deepEqual(await world(page), await world(reference.page));
  assert.deepEqual(errors, []);
});

// -------------------------------------------------- equivalence for each family

const FAMILIES = [
  { name: "navigate_to_location", text: "Ve a Barajas.", command: { version: 1, action: "navigate_to_location", location: D("21") }, setup: null },
  { name: "set_lens_location", text: "Set Lens A to Hortaleza.", command: { version: 1, action: "set_lens_location", lens: "A", location: D("16") }, setup: null },
  {
    name: "set_lens_radius",
    text: "Cambia el radio de Lens B a 800 metros.",
    command: { version: 1, action: "set_lens_radius", lens: "B", radiusM: 800 },
    setup: { version: 1, action: "compare_locations", a: { location: D("21") }, b: { location: D("05") } },
  },
  { name: "compare_locations (individual radii)", text: "Compara un círculo de 500 metros en Barajas con otro de 1 km en Chamartín.", command: { version: 1, action: "compare_locations", a: { location: D("21"), radiusM: 500 }, b: { location: D("05"), radiusM: 1000 } }, setup: null },
];

for (const family of FAMILIES) {
  test(`typed ${family.name} equals the structured command's resulting state and readings`, async (t) => {
    const { page, errors } = await openApp(t);
    if (family.setup) assert.equal((await run(page, family.setup)).status, "applied");
    await openPanel(page);
    await interpret(page, family.text);
    assert.equal(await executeVisible(page), true, family.text);
    await page.click("#nlCommandExecute");
    await frames(page);
    assert.match(await statusText(page), /^Executed:/);
    const reference = await openApp(t);
    if (family.setup) assert.equal((await run(reference.page, family.setup)).status, "applied");
    assert.equal((await run(reference.page, family.command)).status, "applied");
    assert.deepEqual(await world(page), await world(reference.page));
    assert.deepEqual(errors, []);
  });
}

// -------------------------------------------------- refusals change nothing

test("unsupported, unknown, invalid and contradictory instructions are refused without any state change", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  const before = await world(page);
  const cases = [
    ["¿Cuántos hoteles hay en Barajas?", /not supported/],
    ["Ve a Lavapiés", /not an official district/],
    ["Go to Malasaña", /Informal names are never translated/],
    ["Cambia el radio de Lens A a 125 metros", /not allowed.*Nothing was rounded/],
    ["Cambia el radio de Lens A a 1.500 m", /ambiguous/],
    ["Cambia el radio de Lens A a 800", /needs a unit/],
    ["Cambia el radio de Lens A", /radius is missing/],
    ["Cambia el radio a 800 metros", /which Lens/],
    ["Cambia el radio de Lens A a 500 m y 800 m", /contradicts itself/],
    ["Compara los distritos de Barajas y Hortaleza", /Only two circular Lens windows/],
    ["Cambia el radio de Lens B a 800 metros", /Lens B is not enabled/], // PLACE mode, B disabled
    ["Coloca Lens A en Madrid", /whole municipality/],
    ["", /Type an instruction first/],
  ];
  for (const [text, expected] of cases) {
    await interpret(page, text);
    assert.match(await statusText(page), expected, text);
    assert.equal(await executeVisible(page), false, `no Execute offered for: ${text}`);
    assert.equal(await page.getAttribute("#nlCommandPanel", "data-state"), "rejected", text);
  }
  assert.equal(cases.length, 13);
  assert.deepEqual(await world(page), before, "no refusal moved the map or a Lens");
  assert.deepEqual(errors, []);
});

test("an ambiguous official name needs an explicit choice; Enter cannot bypass it", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  const before = await world(page);
  await interpret(page, "Ve a Carabanchel");
  assert.match(await statusText(page), /More than one official place/);
  const options = await page.$$eval("#nlCommandOutput .nl-command-choices button", (buttons) => buttons.map((b) => ({ id: b.dataset.id, aria: b.getAttribute("aria-label"), text: b.textContent })));
  assert.deepEqual(options.map((o) => o.id).sort(), ["AMBITO:UZI.0.10", "DISTRICT:11"]);
  for (const option of options) {
    assert.match(option.aria, /^Use (Official district|Planning ámbito) /, "each choice names its geographic type");
    assert.match(option.text, /Official district|Planning ámbito/);
  }
  assert.equal(await executeVisible(page), false, "no Execute before a choice");
  await page.press("#nlCommandInput", "Enter");
  assert.equal(await executeVisible(page), false, "Enter re-interprets; it does not pick the first candidate");
  assert.deepEqual(await world(page), before);

  await page.click('#nlCommandOutput button[data-id="DISTRICT:11"]');
  await frames(page);
  assert.equal(await executeVisible(page), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), "nlCommandExecute", "focus moves to Execute after the choice");
  assert.deepEqual(await world(page), before, "choosing does not execute");
  await page.keyboard.press("Enter");
  await frames(page);
  const reference = await openApp(t);
  assert.equal((await run(reference.page, { version: 1, action: "navigate_to_location", location: D("11") })).status, "applied");
  assert.deepEqual(await world(page), await world(reference.page));
  assert.deepEqual(errors, []);
});

test("'Compara Barajas y Hortaleza' asks what is compared and executes nothing until the circle reading is adopted", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  const before = await world(page);
  await interpret(page, "Compara Barajas y Hortaleza");
  assert.match(await statusText(page), /does not say what is compared/);
  assert.match(await statusText(page), /cannot compare whole districts or barrios/);
  assert.equal(await executeVisible(page), false);
  assert.equal(await page.getAttribute("#nlCommandPanel", "data-state"), "clarify");
  await page.click("#nlCommandAdopt");
  await frames(page);
  assert.equal(await executeVisible(page), true);
  assert.match(await outputText(page), /Compare two Lens circles \(not administrative boundaries\)/);
  assert.deepEqual(await world(page), before, "adopting a reading does not execute it");
  await page.click("#nlCommandExecute");
  await frames(page);
  const reference = await openApp(t);
  await run(reference.page, { version: 1, action: "compare_locations", a: { location: D("21") }, b: { location: D("16") } });
  assert.deepEqual(await world(page), await world(reference.page));
  assert.deepEqual(errors, []);
});

test("a preview that no longer describes the map is not executed: renewed confirmation is required", async (t) => {
  const { page, errors } = await openApp(t);
  assert.equal((await run(page, { version: 1, action: "compare_locations", a: { location: D("21") }, b: { location: D("05") } })).status, "applied");
  await openPanel(page);
  await interpret(page, "Cambia el radio de Lens A a 750 metros");
  assert.equal(await executeVisible(page), true);
  // The map changes behind the preview (here: the same radius is set elsewhere).
  assert.equal((await run(page, { version: 1, action: "set_lens_radius", lens: "A", radiusM: 750 })).status, "applied");
  const changed = await world(page);
  await page.click("#nlCommandExecute");
  await frames(page);
  assert.match(await statusText(page), /map changed after this interpretation was shown/);
  assert.equal(await page.getAttribute("#nlCommandPanel", "data-state"), "stale");
  assert.deepEqual(await world(page), changed, "the stale confirmation executed nothing");
  assert.equal(await executeVisible(page), true, "the updated interpretation can be confirmed again");
  assert.match(await outputText(page), /already in this state/);
  await page.click("#nlCommandExecute");
  await frames(page);
  assert.match(await statusText(page), /^No change/);
  assert.deepEqual(errors, []);
});

test("editing the text discards the interpretation; closing discards it too", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  await interpret(page, "Ve a Barajas");
  assert.equal(await executeVisible(page), true);
  await page.fill("#nlCommandInput", "Ve a Hortaleza");
  assert.equal(await executeVisible(page), false, "the stale interpretation of other text cannot be executed");
  await interpret(page, "Ve a Barajas");
  await page.click("#nlCommandClose");
  await openPanel(page);
  assert.equal(await executeVisible(page), false, "a reopened panel holds no interpretation");
  assert.equal(await page.getAttribute("#nlCommandPanel", "data-state"), "idle");
  assert.deepEqual(errors, []);
});

test("the supported examples fill the field and interpret in English and Spanish", async (t) => {
  for (const language of ["en", "es"]) {
    const { page, errors } = await openApp(t, { language });
    await openPanel(page);
    const labels = await page.$$eval("#nlCommandExampleList button", (b) => b.map((x) => x.textContent));
    assert.equal(labels.length, 13);
    // Open the disclosure and use each example the way a person would.
    await page.evaluate(() => { document.getElementById("nlCommandExamples").open = true; });
    const ops = await page.$$eval("#nlCommandExampleList [data-op]", (items) => items.map((li) => ({ op: li.dataset.op, category: li.closest("details").dataset.category })));
    for (let i = 0; i < ops.length; i += 1) {
      await openCategory(page, ops[i].category);
      await page.click(`#nlCommandExampleList [data-op=${ops[i].op}] button`);
      assert.equal(await page.inputValue("#nlCommandInput"), labels[i]);
      await page.press("#nlCommandInput", "Enter");
      await frames(page);
      // A Network Evidence query first reads the published aggregate.
      await page.waitForFunction(() => document.getElementById("nlCommandPanel").dataset.state !== "running");
      const state = await page.getAttribute("#nlCommandPanel", "data-state");
      // Example 3 sets Lens B's radius, which needs Lens B (PLACE mode): refused by the core, not misread.
      assert.equal(state, ops[i].op === "set_lens_radius" ? "rejected" : "preview", `${language} ${ops[i].op}: ${labels[i]}`);
    }
    assert.deepEqual(errors, []);
  }
});

test("the interface and the preview follow the page language (Spanish)", async (t) => {
  const { page, errors } = await openApp(t, { language: "es" });
  assert.equal(await page.getAttribute("#nlCommandToggle", "aria-label"), "Abrir el panel de comandos del mapa");
  await openPanel(page);
  assert.equal((await page.textContent("#nlCommandTitle")).trim(), "Comando de mapa");
  await interpret(page, "Compara dos círculos de 500 metros en Barajas y Hortaleza");
  assert.match(await statusText(page), /todavía no ha cambiado nada/);
  assert.match(await outputText(page), /Lente A: círculo de 500 m/);
  assert.match(await outputText(page), /NO es el área oficial completa/);
  await interpret(page, "Ve a Narnia");
  assert.match(await statusText(page), /no es un distrito, barrio/);
  // The language can change while an interpretation is shown: it re-renders, never re-executes.
  await interpret(page, "Ve a Barajas");
  await page.selectOption("#languageSelect", "en");
  await frames(page);
  assert.match(await outputText(page), /Frame the map on Official district Barajas/);
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------- phone layout

test("on a phone the command entry is reached through the place finder, and panel and targets stay inside the viewport", async (t) => {
  const { page, errors } = await openApp(t, { viewport: { width: 375, height: 812 } });
  const geometry = () => page.evaluate(() => {
    const rect = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
    return { finder: rect("geoSearchToggle"), scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, innerH: window.innerHeight };
  });
  // The header has no room for another control here (the existing header tests pin its
  // layout), so the header button does not exist at this width and the finder holds the entry.
  assert.equal(await page.locator("#nlCommandToggle").isVisible(), false, "no sixth control is squeezed into the phone header");
  const closed = await geometry();
  assert.ok(closed.scrollW <= closed.innerW, "no horizontal page scroll");
  await page.click("#geoSearchToggle");
  await page.waitForSelector("#nlCommandFromFinder", { state: "visible" });
  const entry = await page.evaluate(() => { const b = document.getElementById("nlCommandFromFinder"); const r = b.getBoundingClientRect(); return { h: r.height, w: r.width, text: b.textContent.trim(), right: r.right, left: r.left }; });
  assert.equal(entry.text, "Type a map command");
  assert.ok(entry.h >= 44 && entry.left >= 0 && entry.right <= 375, `entry ${JSON.stringify(entry)}`);
  await page.click("#nlCommandFromFinder");
  await page.waitForSelector("#nlCommandPanel:not([hidden])");
  assert.equal(await page.evaluate(() => document.activeElement.id), "nlCommandInput");
  assert.equal(await page.evaluate(() => document.getElementById("geoSearchPanel").dataset.open), "false", "the finder closed");
  await interpret(page, "Compara dos círculos de 500 metros en Barajas y Hortaleza");
  const open = await page.evaluate(() => {
    const panel = document.getElementById("nlCommandPanel").getBoundingClientRect();
    const targets = ["nlCommandInput", "nlCommandInterpret", "nlCommandExecute", "nlCommandCancel", "nlCommandClose"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, h: r.height, w: r.width }; });
    return { panel: { x: panel.x, right: panel.right, bottom: panel.bottom }, targets, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, innerH: window.innerHeight };
  });
  assert.ok(open.panel.x >= 0 && open.panel.right <= open.innerW, `panel ${open.panel.x}..${open.panel.right} within ${open.innerW}`);
  assert.ok(open.panel.bottom <= open.innerH, "the panel fits the viewport height (it scrolls internally)");
  assert.ok(open.scrollW <= open.innerW, "no horizontal page scroll with the panel open");
  for (const target of open.targets) assert.ok(target.h >= 44 && target.w >= 44, `${target.id} is ${target.w}x${target.h}`);
  await page.click("#nlCommandExecute");
  await frames(page);
  assert.match(await statusText(page), /^Executed:/);
  assert.deepEqual(errors, []);
});

test("the header command button exists only on a wide header; narrower widths use the finder entry", async (t) => {
  const { page, errors } = await openApp(t);
  const at = async (width) => {
    await page.setViewportSize({ width, height: 800 });
    await frames(page);
    return page.evaluate(() => ({
      header: getComputedStyle(document.getElementById("nlCommandToggle")).display,
      entry: getComputedStyle(document.getElementById("nlCommandFromFinder")).display,
      inline: document.getElementById("geoSearchPanel").dataset.presentation,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
  };
  const wide = await at(1440);
  assert.equal(wide.inline, "inline");
  assert.equal(wide.header, "flex", "wide header: the labelled button is shown");
  assert.equal(wide.entry, "none", "wide header: the finder entry is not duplicated");
  for (const width of [390, 768, 1000]) {
    const narrow = await at(width);
    assert.equal(narrow.header, "none", `${width}px: the header gains no control`);
    assert.equal(narrow.entry, "flex", `${width}px: the finder entry is the way in`);
    assert.ok(narrow.overflow <= 1, `${width}px: no horizontal overflow`);
  }
  assert.deepEqual(errors, []);
});

test("opening the place finder closes the command panel and vice versa; neither moves the map", async (t) => {
  const { page, errors } = await openApp(t);
  const before = await world(page);
  await openPanel(page);
  // Wide headers expose the finder's field inline (its activator is hidden there).
  await page.click("#geoSearchQuery");
  await frames(page);
  assert.equal(await page.locator("#nlCommandPanel").isHidden(), true, "the finder replaces the command panel");
  await page.click("#nlCommandToggle");
  await frames(page);
  assert.equal(await page.locator("#nlCommandPanel").isVisible(), true);
  assert.equal(await page.evaluate(() => document.getElementById("geoSearchPanel").dataset.open), "false", "the finder closed");
  assert.deepEqual(await world(page), before);
  assert.deepEqual(errors, []);
});

test("on a phone, closing the panel (Escape or Close) returns focus to a control that is actually visible", async (t) => {
  const { page, errors } = await openApp(t, { viewport: { width: 375, height: 812 } });
  for (const how of ["Escape", "Close"]) {
    await page.click("#geoSearchToggle");
    await page.click("#nlCommandFromFinder");
    await page.waitForSelector("#nlCommandPanel:not([hidden])");
    if (how === "Escape") await page.keyboard.press("Escape");
    else await page.click("#nlCommandClose");
    await page.waitForSelector("#nlCommandPanel", { state: "hidden" });
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      return { id: el.id, visible: el.getClientRects().length > 0, isBody: el === document.body };
    });
    assert.equal(focus.isBody, false, `${how}: focus is not lost to <body>`);
    assert.equal(focus.visible, true, `${how}: focus is on a visible control (${focus.id})`);
    assert.equal(focus.id, "geoSearchToggle", `${how}: the visible opener of the path (the finder activator)`);
  }
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------- Command 2.0 Gate 1 (Command Center UX)

// What the Spatial Command Core itself answers, through the gated seam, for commands that would
// leave everything where it is. The catalog must show exactly this, never its own rule set.
const coreAvailability = (page) => page.evaluate(() => {
  const seam = window.__SPATIAL_COMMAND_TEST__;
  const s = seam.state();
  const code = (c) => { const r = seam.prepare({ version: 1, ...c }); return r.ok ? "OK" : r.error.code; };
  const at = (l) => ({ type: "coordinates", lat: l.lat, lon: l.lon });
  // The live state reports no Lens B while it is off. Any in-bounds point serves the probe there:
  // the core's state refusals (LENS_B_NOT_ENABLED, ...) are decided before a location is resolved.
  const lens = { A: s.lensA, B: s.lensB || s.lensA };
  const merge = (a, b) => (a === b ? (a === "OK" ? "ok" : "blocked") : "partial");
  return {
    navigate_to_location: code({ action: "navigate_to_location", location: at(lens.A) }) === "OK" ? "ok" : "blocked",
    set_lens_location: merge(...["A", "B"].map((w) => code({ action: "set_lens_location", lens: w, location: at(lens[w]) }))),
    set_lens_radius: merge(...["A", "B"].map((w) => code({ action: "set_lens_radius", lens: w, radiusM: lens[w].radiusM }))),
    compare_locations: code({ action: "compare_locations", a: { location: at(lens.A) }, b: { location: at(lens.B) } }) === "OK" ? "ok" : "blocked",
  };
});
const catalog = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#nlCommandExampleList [data-op]")].map((li) => [li.dataset.op, {
  name: li.querySelector(".nl-command-op-name").textContent,
  manual: li.querySelector(".nl-command-op-manual").textContent,
  avail: li.querySelector(".nl-command-op-avail").dataset.avail,
  availText: li.querySelector(".nl-command-op-avail").textContent,
  buttons: li.querySelectorAll("button").length,
}])));

test("Command Center: the catalog lists only implemented operations in compact categories, with their manual equivalents and the core's own availability", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  assert.equal(await page.evaluate(() => document.getElementById("nlCommandExamples").open), true, "on a wide, tall screen the catalog starts expanded");
  const before = await world(page);
  let rows = await catalog(page);
  assert.deepEqual(Object.keys(rows), ["navigate_to_location", "navigate_coordinates", "set_lens_location", "set_lens_radius", "compare_locations", "select_lens", "set_lens_b", "set_mode", "set_layer", "set_basemap", "show_network_evidence", "compare_network_evidence", "export_network_evidence"]);
  assert.deepEqual(await page.$$eval("#nlCommandExampleList details", (d) => d.map((x) => [x.dataset.category, x.open])), [["navigation", true], ["lenses", false], ["modes", false], ["layers", false], ["basemaps", false], ["evidence", false]]);
  // The unavailable layer is named from the rail; this checkout ships no pedestrian snapshot.
  assert.match(rows.set_layer.availText, /Cannot be shown now: .*Pedestrian counters/);
  for (const row of Object.values(rows)) assert.equal(row.buttons, 1, "one example per operation, and nothing else operable");
  assert.match(rows.navigate_to_location.manual, /View on map/);
  assert.match(rows.set_lens_location.manual, /Analyze with Lens/);
  assert.match(rows.set_lens_radius.manual, /100–5000 m in steps of 50 m/);
  assert.match(rows.compare_locations.manual, /two circles, not boundaries/);
  // PLACE mode: Lens B is off, so the core refuses Lens B commands. The catalog says so per Lens.
  const expectedPlace = await coreAvailability(page);
  assert.equal(expectedPlace.set_lens_radius, "partial");
  const gate1 = (r) => Object.fromEntries(Object.keys(expectedPlace).map((k) => [k, r[k].avail]));
  assert.deepEqual(gate1(rows), expectedPlace);
  assert.match(rows.set_lens_radius.availText, /Lens A: available · Lens B: off until a comparison enables it/);
  // An example fills the field; nothing is interpreted or executed, nothing on the map moves.
  await openCategory(page, "lenses");
  await page.click("#nlCommandExampleList [data-op=compare_locations] button");
  assert.equal(await page.inputValue("#nlCommandInput"), "Compare 500-meter circles in Barajas and Hortaleza");
  assert.equal(await page.getAttribute("#nlCommandPanel", "data-state"), "idle");
  assert.equal(await executeVisible(page), false);
  assert.deepEqual(await world(page), before, "an example changes nothing");
  // After a comparison the core accepts Lens B commands, and the catalog follows.
  await interpret(page, "Compare 500-meter circles in Barajas and Hortaleza");
  await page.click("#nlCommandExecute");
  await frames(page);
  rows = await catalog(page);
  const expectedCompare = await coreAvailability(page);
  assert.equal(expectedCompare.set_lens_radius, "ok");
  assert.deepEqual(Object.fromEntries(Object.keys(expectedCompare).map((k) => [k, rows[k].avail])), expectedCompare);
  assert.deepEqual(errors, []);
});

test("Command Center: the interpretation names the official entity, its code, the geometry and the radius, all from the plan", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  const spec = () => page.evaluate(() => [...document.querySelectorAll("#nlCommandOutput .nl-command-spec dt")].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]));
  await interpret(page, "Go to Barajas");
  assert.deepEqual(await spec(), [["Operation", "Go to an official area"], ["Official area", "Official district · Barajas 21"], ["Geometry", "Camera framing — no analysis"]]);
  await interpret(page, "Compare 500-meter circles in Barajas and Hortaleza");
  assert.deepEqual(await spec(), [
    ["Operation", "Compare two Lenses"],
    ["Geometry", "Lens circle — not an administrative boundary"],
    ["Lens A", "Official district · Barajas 21 · radius 500 m"],
    ["Lens B", "Official district · Hortaleza 16 · radius 500 m"],
  ]);
  assert.match(await outputText(page), /NOT the complete official area/, "the scope warning is still stated");
  assert.match(await outputText(page), /Workspace effects/);
  await interpret(page, "Set Lens A radius to 750 m");
  assert.deepEqual(await spec(), [["Operation", "Lens radius"], ["Geometry", "Lens circle — not an administrative boundary"], ["Lens A", "radius 750 m · centre unchanged"]]);
  assert.deepEqual(errors, []);
});

test("Command Center: a refusal shows its code and one next step; neither changes the map", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  await page.evaluate(() => { document.getElementById("nlCommandExamples").open = false; });
  const before = await world(page);
  await interpret(page, "Make me a coffee");
  assert.match(await outputText(page), /Refusal code: UNSUPPORTED_INSTRUCTION/);
  assert.equal((await page.textContent("#nlCommandRemedy")).trim(), "Show supported commands");
  await page.click("#nlCommandRemedy");
  assert.equal(await page.evaluate(() => document.getElementById("nlCommandExamples").open), true);
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains("nl-command-example")), true, "focus moves to the first example");
  assert.equal(await page.inputValue("#nlCommandInput"), "Make me a coffee", "the field is kept for editing");
  await interpret(page, "Go to Narnia");
  assert.match(await outputText(page), /UNKNOWN_ENTITY/);
  assert.equal((await page.textContent("#nlCommandRemedy")).trim(), "Find the official name");
  await page.click("#nlCommandRemedy");
  await frames(page);
  assert.equal(await page.locator("#nlCommandPanel").isHidden(), true, "the place finder replaces the panel");
  assert.equal(await page.evaluate(() => document.getElementById("geoSearchPanel").dataset.open), "true");
  assert.equal(await page.evaluate(() => document.activeElement.id), "geoSearchQuery");
  assert.deepEqual(await world(page), before, "no remedy changed the map");
  assert.deepEqual(errors, []);
});

test("Command Center: 1440x900, 390x844 and 360x640 keep the panel inside the viewport, the reading and Execute reachable, and no page overflow", async (t) => {
  for (const [width, height] of [[1440, 900], [390, 844], [360, 640]]) {
    const { page, errors } = await openApp(t, { viewport: { width, height }, language: "es" });
    const phone = width < 1021;
    if (phone) { await page.click("#geoSearchToggle"); await page.click("#nlCommandFromFinder"); }
    else await page.click("#nlCommandToggle");
    await page.waitForSelector("#nlCommandPanel:not([hidden])");
    assert.equal(await page.evaluate(() => document.getElementById("nlCommandExamples").open), !phone, `${width}: catalog expanded only where there is room`);
    assert.match(await page.textContent("#nlCommandKeys"), /Intro interpretar.*Esc cerrar/);
    await interpret(page, "Compara dos círculos de 500 metros en Barajas y Hortaleza");
    const g = await page.evaluate(() => {
      const r = (el) => el.getBoundingClientRect();
      const panel = r(document.getElementById("nlCommandPanel"));
      const exec = r(document.getElementById("nlCommandExecute"));
      const status = r(document.getElementById("nlCommandStatus"));
      return { panel: { left: panel.left, right: panel.right, top: panel.top, bottom: panel.bottom }, exec: { top: exec.top, bottom: exec.bottom, h: exec.height }, status: { top: status.top }, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, innerH: window.innerHeight };
    });
    assert.ok(g.scrollW <= g.innerW, `${width}: no horizontal page overflow (${g.scrollW} > ${g.innerW})`);
    assert.ok(g.panel.left >= 0 && g.panel.right <= g.innerW && g.panel.bottom <= g.innerH, `${width}: panel inside the viewport ${JSON.stringify(g.panel)}`);
    assert.ok(g.status.top >= g.panel.top, `${width}: the status line is visible in the panel`);
    if (height >= 800) assert.ok(g.exec.bottom <= g.panel.bottom && g.exec.top >= g.panel.top, `${width}: Execute is in view without scrolling ${JSON.stringify(g)}`);
    assert.ok(g.exec.h >= 44, `${width}: Execute is a 44 px target`);
    await page.click("#nlCommandExecute");
    await frames(page);
    assert.match(await statusText(page), /^Ejecutado:/);
    assert.deepEqual(errors, []);
  }
});

// ------------------------------------------------ Command 2.0 Gate 2: cartographic controls

// Everything a cartographic command may touch, beyond the Lens world above.
async function cartoWorld(page) {
  return {
    ...(await world(page)),
    ...(await page.evaluate(() => ({
      mode: document.getElementById("analysisPanel").dataset.mode,
      layers: [...document.querySelectorAll("input[data-layer]")].map((el) => [el.dataset.layer, el.checked]),
      basemap: [document.getElementById("basemapSelect").value, document.getElementById("basemapSelect").dataset.effectiveProvider],
      lensButtons: [document.getElementById("lensAButton").textContent, document.getElementById("lensBButton").textContent],
      badges: [...document.querySelectorAll(".rail-group-badge")].map((b) => b.textContent),
    }))),
  };
}

async function execute(page, text) {
  await interpret(page, text);
  assert.equal(await executeVisible(page), true, `${text}: ${await statusText(page)} ${await outputText(page)}`);
  await page.click("#nlCommandExecute");
  await frames(page);
  assert.match(await statusText(page), /^(Executed:|No change)/, text);
}

// The manual equivalent, driven on a SEPARATE page through the real controls.
const click = (id) => (page) => page.evaluate((i) => document.getElementById(i).click(), id);
const toggleLayer = (id) => (page) => page.evaluate((i) => document.querySelector(`input[data-layer=${i}]`).click(), id);
const basemap = (value) => (page) => page.selectOption("#basemapSelect", value, { force: true });

test("each cartographic command equals the manual control, step by step", async (t) => {
  const typed = await openApp(t);
  const manual = await openApp(t);
  await openPanel(typed.page);
  const steps = [
    ["Activa el modo comparación", click("modeCompareButton")],
    ["Selecciona la lente A", click("lensAButton")],
    ["Select Lens B", click("lensBButton")],
    ["Cambia al modo ciudad", click("modeCityButton")],
    ["Vuelve al modo lugar", click("modePlaceButton")],
    ["Activa la lente B", click("lensBButton")],
    ["Desactiva la lente B", click("modePlaceButton")],
    ["Oculta la capa de museos", toggleLayer("museum")],
    ["Oculta la capa de BiciMAD", toggleLayer("bike")],
    ["Activa la capa de museos", toggleLayer("museum")],
    ["Hide metro stations", toggleLayer("rail")],
    ["Activa la capa HATI", toggleLayer("heat")],
    ["Cambia a mapa satélite", basemap("satellite")],
    ["Cambia al mapa base de calles", basemap("light")],
  ];
  for (const [text, byHand] of steps) {
    await execute(typed.page, text);
    await byHand(manual.page);
    assert.deepEqual(await cartoWorld(typed.page), await cartoWorld(manual.page), text);
  }
  assert.deepEqual(typed.errors, []);
  assert.deepEqual(manual.errors, []);
});

test("the preview states object, current, proposed, availability and limits, and changes nothing", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  const before = await cartoWorld(page);
  const spec = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#nlCommandOutput .nl-command-spec dt")].map((dt) => [dt.textContent, dt.nextElementSibling.textContent])));
  await interpret(page, "Cambia al modo ciudad");
  const mode = await spec();
  assert.deepEqual(Object.keys(mode), ["Operation", "Object", "Current", "Proposed", "Availability", "Limits"]);
  assert.match(mode.Current, /^Place · Lens B off · active: Lens A$/);
  assert.match(mode.Proposed, /^City · Lens B off/);
  await interpret(page, "Show metro stations");
  assert.match(await statusText(page), /nothing has changed yet/);
  assert.match(await outputText(page), /Metro and Cercanías are one layer/);
  await interpret(page, "Go to coordinates 40.4168, -3.7038");
  assert.equal((await spec()).Proposed, "latitude 40.4168, longitude -3.7038");
  await interpret(page, "Switch to the satellite base map");
  assert.equal((await spec()).Proposed, "Satellite + labels · Esri");
  assert.deepEqual(await cartoWorld(page), before, "previews changed nothing");
  assert.deepEqual(errors, []);
});

test("typed coordinates equal the structured command; refusals change nothing", async (t) => {
  const typed = await openApp(t);
  const reference = await openApp(t);
  await openPanel(typed.page);
  const location = { type: "coordinates", lat: 40.4168, lon: -3.7038 };
  await execute(typed.page, "Sitúa la lente A en 40.4168, -3.7038");
  assert.equal((await run(reference.page, { version: 1, action: "set_lens_location", lens: "A", location })).status, "applied");
  await execute(typed.page, "Ve a las coordenadas 40.4200, -3.7000");
  assert.equal((await run(reference.page, { version: 1, action: "navigate_to_location", location: { type: "coordinates", lat: 40.42, lon: -3.7 } })).status, "applied");
  assert.deepEqual(await cartoWorld(typed.page), await cartoWorld(reference.page));

  const before = await cartoWorld(typed.page);
  for (const [text, code] of [
    ["ve a -3.7038, 40.4168", "COORDINATES_ORDER"],
    ["ve a 40,4168, -3,7038", "AMBIGUOUS_COORDINATES"],
    ["activa la capa de farmacias", "UNKNOWN_LAYER"],
    ["activa los contadores peatonales", "LAYER_UNAVAILABLE"],
    ["cambia al mapa base topográfico", "UNKNOWN_BASEMAP"],
    ["selecciona la lente B", "LENS_B_NOT_ENABLED"],
    ["deshaz el último comando", "UNDO_NOT_AVAILABLE"],
  ]) {
    await interpret(typed.page, text);
    assert.match(await outputText(typed.page), new RegExp(code), `${text}: ${await outputText(typed.page)}`);
    assert.equal(await executeVisible(typed.page), false, text);
  }
  assert.deepEqual(await cartoWorld(typed.page), before);
  assert.deepEqual(typed.errors, []);
});

test("a map changed after the preview is not executed until reconfirmed", async (t) => {
  const { page, errors } = await openApp(t);
  await openPanel(page);
  await interpret(page, "Oculta la capa de museos");
  await toggleLayer("museum")(page); // by hand, after the preview
  const changed = await cartoWorld(page);
  await page.click("#nlCommandExecute");
  await frames(page);
  assert.equal(await page.getAttribute("#nlCommandPanel", "data-state"), "stale");
  assert.deepEqual(await cartoWorld(page), changed, "nothing executed");
  assert.deepEqual(errors, []);
});

test("confirmed polygons survive mode changes; an open draft refuses them", async (t) => {
  const { page, errors } = await openApp(t);
  const ring = [{ lat: 40.416, lon: -3.706 }, { lat: 40.416, lon: -3.698 }, { lat: 40.410, lon: -3.698 }, { lat: 40.410, lon: -3.706 }];
  await page.evaluate((vertices) => {
    document.getElementById("geometryModePolygon").click();
    document.getElementById("polygonDrawButton").click();
    for (const vertex of vertices) window.__addVertex(vertex);
    document.getElementById("polygonFinishButton").click();
  }, ring);
  const shape = () => page.evaluate(() => window.__ringFor("A"));
  const confirmed = await shape();
  assert.equal(confirmed.length, 4);
  await openPanel(page);
  for (const text of ["Activa el modo comparación", "Selecciona la lente A", "Cambia al modo ciudad", "Vuelve al modo lugar"]) {
    await execute(page, text);
    assert.deepEqual(await shape(), confirmed, text);
  }
  await page.evaluate(() => {
    document.getElementById("polygonDeleteButton").click();
    document.getElementById("polygonDrawButton").click();
    window.__addVertex({ lat: 40.41, lon: -3.70 });
  });
  const drafting = await cartoWorld(page);
  for (const text of ["Cambia al modo ciudad", "Activa la lente B", "Selecciona la lente A"]) {
    await interpret(page, text);
    assert.match(await outputText(page), /GEOMETRY_EDIT_IN_PROGRESS/, text);
  }
  assert.deepEqual(await cartoWorld(page), drafting);
  assert.deepEqual(errors, []);
});

test("cartographic previews fit 1440x900, 390x844 and 360x640", async (t) => {
  for (const [width, height] of [[1440, 900], [390, 844], [360, 640]]) {
    const { page, errors } = await openApp(t, { viewport: { width, height }, language: "es" });
    if (width < 1021) { await page.click("#geoSearchToggle"); await page.click("#nlCommandFromFinder"); }
    else await page.click("#nlCommandToggle");
    await page.waitForSelector("#nlCommandPanel:not([hidden])");
    const shot = async (name) => { if (process.env.CARTO_SHOTS) await page.screenshot({ path: path.join(process.env.CARTO_SHOTS, `${name}-${width}x${height}.png`) }); };
    await page.evaluate(() => { document.getElementById("nlCommandExamples").open = true; });
    await page.evaluate(() => document.getElementById("nlCommandExamples").scrollIntoView({ block: "start" }));
    await shot("catalog");
    await interpret(page, "Cambia al modo ciudad");
    await shot("preview");
    const g = await page.evaluate(() => {
      const panel = document.getElementById("nlCommandPanel").getBoundingClientRect();
      return { left: panel.left, right: panel.right, bottom: panel.bottom, w: window.innerWidth, h: window.innerHeight, scrollW: document.documentElement.scrollWidth, exec: document.getElementById("nlCommandExecute").getBoundingClientRect().height };
    });
    assert.ok(g.scrollW <= g.w && g.left >= 0 && g.right <= g.w && g.bottom <= g.h, `${width}: ${JSON.stringify(g)}`);
    assert.ok(g.exec >= 44);
    for (const summary of await page.$$("#nlCommandExampleList summary")) assert.ok((await summary.boundingBox())?.height >= 44, `${width}: category targets`);
    await page.click("#nlCommandExecute");
    await frames(page);
    assert.match(await statusText(page), /^Ejecutado:/);
    assert.deepEqual(errors, []);
  }
});
