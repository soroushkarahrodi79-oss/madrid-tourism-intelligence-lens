import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// K10 ámbito comparison (#72) browser contract.
//
// Semantic DOM assertions against the REAL render path and the REAL committed
// artifacts, driven through the gated __HALO_REGRESSION__ seam. The contracts it
// defends in the browser:
//
//   * COMPARE has two scopes. The Lens-circle surfaces and the ámbito block never
//     show at once, so an ámbito comparison can never be mistaken for a Lens one.
//     Switching to the ámbito scope leaves the circle Bridge/table intact and
//     restores them on switching back.
//   * Two ámbitos are selectable as A and B by exact official code AND by clicking
//     an official polygon on the map; the two official geometries are drawn.
//   * Categorical phases render two verbatim states and SAME/DIFFERENT with NO
//     arrow, sign, numeric delta or direction colour.
//   * Quantities render a B − A m² difference only when comparable (a real
//     published 0 participates) and a withheld reason inline otherwise.
//   * Radius sensitivity states its non-applicability; edition sensitivity renders
//     per metric with the shared transition vocabulary.
//   * ES and EN both work; official values stay verbatim in both.
//   * No request reaches an official planning service during ámbito interaction.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {
  ".css": "text/css; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

// A point inside an official ámbito (verified against the committed geometry).
const INSIDE = { lat: 40.40255, lon: -3.71371, code: "APR.02.09" };
// Two single-row ámbitos, both publishing a real 0 for collective residential,
// and one with no published surface (verified against the committed artifact).
const CODE_A = "AOE.00.03";
const CODE_B = "AOE.00.06";

const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  const target = path.resolve(ROOT, relative);
  if (!target.startsWith(`${ROOT}${path.sep}`) && target !== path.join(ROOT, "index.html")) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  fs.readFile(target, (error, content) => {
    if (error) {
      response.writeHead(404).end("Not found");
      return;
    }
    response.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream" });
    response.end(content);
  });
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const browser = await chromium.launch({ headless: true });

const OFFICIAL_PLANNING_HOST = /(?:sigma|geoportal)\.madrid\.es/i;

async function newPage(viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const offOrigin = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (OFFICIAL_PLANNING_HOST.test(url.hostname)) offOrigin.push(url.href);
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return route.abort();
    return route.continue();
  });
  await page.goto(`http://127.0.0.1:${port}/?haloRegressionTest=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__HALO_REGRESSION__));
  await page.waitForFunction(() => {
    const section = document.getElementById("planningAmbito");
    return section && section.dataset.state && section.dataset.state !== "loading";
  });
  // The suite clicks official map polygons in both scopes. Preserve that
  // inspection path as an explicit user choice under the new Move default.
  await page.locator("#mapNavigationToggle").click();
  await page.locator("#mapExplore").click();
  await page.locator("#mapNavigationToggle").click();
  await page.evaluate(() => window.__HALO_REGRESSION__.enterMode("COMPARE"));
  page.context_ = context;
  page.offOrigin_ = offOrigin;
  return page;
}
const closePage = (page) => page.context_.close();
const ambito = (page) => page.evaluate(() => window.__HALO_REGRESSION__.ambitoState());

async function selectPair(page, a, b) {
  await page.evaluate(() => window.__HALO_REGRESSION__.ambitoSetScope("AMBITO"));
  await page.evaluate((code) => window.__HALO_REGRESSION__.ambitoSelect("A", code), a);
  await page.evaluate((code) => window.__HALO_REGRESSION__.ambitoSelect("B", code), b);
  await page.waitForFunction(() => window.__HALO_REGRESSION__.ambitoState().bodyHidden === false);
  return ambito(page);
}

// --------------------------------------------------------------- scope separation

test("AC 1 the two comparison scopes never show at once; LENS keeps the circle surfaces", async () => {
  const page = await newPage();
  try {
    const lens = await ambito(page);
    assert.equal(lens.scope ?? "LENS", lens.scope === "AMBITO" ? "AMBITO" : "LENS");
    assert.equal(lens.blockHidden, true, "ámbito block hidden in LENS scope");
    assert.equal(lens.circleBridgePresent, true);
    assert.equal(lens.circleTablePresent, true);

    await page.evaluate(() => window.__HALO_REGRESSION__.ambitoSetScope("AMBITO"));
    const amb = await ambito(page);
    assert.equal(amb.scope, "AMBITO");
    assert.equal(amb.blockHidden, false, "ámbito block shown in ámbito scope");
    // the circle surfaces remain in the DOM (CSS-gated, not deleted) and come back
    await page.evaluate(() => window.__HALO_REGRESSION__.ambitoSetScope("LENS"));
    const back = await ambito(page);
    assert.equal(back.scope, "LENS");
    assert.equal(back.blockHidden, true);
    assert.equal(back.polygonCount, 0, "no ámbito polygons linger after leaving the scope");
  } finally {
    await closePage(page);
  }
});

// ------------------------------------------------------------- selection by code

test("AC 2 two ámbitos selected by exact code render both identities and draw both official polygons", async () => {
  const page = await newPage();
  try {
    const state = await selectPair(page, CODE_A, CODE_B);
    assert.equal(state.a.code, CODE_A);
    assert.equal(state.b.code, CODE_B);
    assert.ok(state.a.denom && state.a.denom.length > 0, "A denomination visible");
    assert.ok(state.b.denom && state.b.denom.length > 0, "B denomination visible");
    assert.ok(state.a.date && /\d{4}/.test(state.a.date), "A edition date visible");
    assert.ok(state.b.date && /\d{4}/.test(state.b.date), "B edition date visible");
    assert.equal(state.polygonCount, 2, "both official polygons drawn");
  } finally {
    await closePage(page);
  }
});

// ------------------------------------------------------------ selection by map

test("AC 3 clicking an official polygon selects an ámbito; the Lens is not moved", async () => {
  const page = await newPage();
  try {
    await page.evaluate(() => window.__HALO_REGRESSION__.ambitoSetScope("AMBITO"));
    const consumed = await page.evaluate(([lat, lon]) => window.__HALO_REGRESSION__.ambitoClickAt(lat, lon), [INSIDE.lat, INSIDE.lon]);
    assert.equal(consumed, true, "the click is consumed as an ámbito selection");
    const selectedA = await page.evaluate(() => document.getElementById("ambitoSelectA").value);
    assert.equal(selectedA, INSIDE.code, "the clicked ámbito became selection A");
    // In the Lens scope this click is not an official-area selection.
    await page.evaluate(() => window.__HALO_REGRESSION__.ambitoSetScope("LENS"));
    const notConsumed = await page.evaluate(([lat, lon]) => window.__HALO_REGRESSION__.ambitoClickAt(lat, lon), [INSIDE.lat, INSIDE.lon]);
    assert.equal(notConsumed, false, "ámbito-select never intercepts a click in the Lens scope");
  } finally {
    await closePage(page);
  }
});

// -------------------------------------------------------- categorical: no delta

test("AC 4 categorical phases show two verbatim states and SAME/DIFFERENT, never a numeric delta", async () => {
  const page = await newPage();
  try {
    const state = await selectPair(page, CODE_A, CODE_B);
    const phases = state.categorical;
    assert.equal(phases.length, 4, "four phase rows");
    for (const phase of phases) {
      assert.ok(["SAME", "DIFFERENT", "INDETERMINATE"].includes(phase.relation), `${phase.metric} relation`);
      assert.ok(/A .+ · B .+/.test(phase.values), `${phase.metric} shows both verbatim states`);
      // no arrow, sign or numeric delta anywhere in a categorical row
      assert.doesNotMatch(phase.relationText, /[+\-→↑↓]|\d/);
    }
    // AOE.00.03 vs AOE.00.06 are all "Sin Iniciar" → every phase SAME.
    assert.ok(phases.every((p) => p.relation === "SAME"));
    // The phase metrics never appear in the QUANTITY (delta) table.
    assert.deepEqual(state.quantity.filter((q) => q.metric.startsWith("phase_")), []);
  } finally {
    await closePage(page);
  }
});

// --------------------------------------------------- quantity: B−A and withheld

test("AC 5 quantities show B − A in m² when comparable (a published 0 participates) and a withheld reason otherwise", async () => {
  const page = await newPage();
  try {
    const state = await selectPair(page, CODE_A, CODE_B);
    const byId = Object.fromEntries(state.quantity.map((q) => [q.metric, q]));
    const collective = byId.buildability_residential_collective;
    assert.equal(collective.a, "0");
    assert.equal(collective.b, "0");
    assert.equal(collective.delta, "0"); // a genuine comparable zero, not "withheld"
    assert.equal(collective.withheld, false);
    // AOE.00.03 publishes no surface; AOE.00.06 does → the surface delta is withheld.
    const surface = byId.ambito_surface;
    assert.equal(surface.withheld, true);
    assert.match(surface.delta, /[Ww]ithheld/);
  } finally {
    await closePage(page);
  }
});

test("AC 6 a DIFFERENT phase and a withheld quantity render for an unlike pair", async () => {
  const page = await newPage();
  try {
    const state = await selectPair(page, INSIDE.code, CODE_A);
    assert.ok(state.categorical.some((p) => p.relation === "DIFFERENT"), "at least one phase differs");
    // multiple-row / not-published pairs withhold rather than fabricate a number
    assert.ok(state.quantity.every((q) => q.withheld || /^[+\-]?[\d.,]+$/.test(q.delta)), "every quantity is a number or a stated withholding");
  } finally {
    await closePage(page);
  }
});

// --------------------------------------------------------- sensitivity surfaces

test("AC 7 radius sensitivity states non-applicability; edition sensitivity renders per metric", async () => {
  const page = await newPage();
  try {
    const state = await selectPair(page, CODE_A, CODE_B);
    assert.match(state.radiusNote, /does not apply/i);
    assert.equal(state.edition.length, 9, "one edition-sensitivity item per canonical metric");
    const codes = new Set([
      "UNCHANGED_COMPARABLE", "DIRECTION_CHANGED", "BASIS_CHANGED", "BECAME_WITHHELD", "BECAME_COMPARABLE",
      "WITHHELD_UNCHANGED", "WITHHELD_REASON_CHANGED", "RELATION_UNCHANGED", "RELATION_CHANGED",
      "RELATION_INDETERMINATE", "WITHHELD_NON_CONTINUOUS",
    ]);
    for (const item of state.edition) assert.ok(codes.has(item.transition), `${item.metric} → ${item.transition}`);
  } finally {
    await closePage(page);
  }
});

// ------------------------------------------------------------------ localization

test("AC 8 ES and EN both render; official values stay verbatim", async () => {
  const page = await newPage();
  try {
    const en = await selectPair(page, CODE_A, CODE_B);
    assert.match(en.radiusNote, /does not apply/i);
    assert.equal(en.guard, "Observed comparison only · no ordering or recommendation");

    await page.evaluate(() => {
      const select = document.getElementById("languageSelect");
      select.value = "es";
      select.dispatchEvent(new Event("change"));
    });
    const es = await ambito(page);
    assert.match(es.radiusNote, /no aplica/i);
    assert.match(es.guard, /Comparación observada/);
    // official phase values are verbatim in both languages
    assert.match(es.categorical[0].values, /Sin Iniciar/);
    assert.equal(es.a.code, CODE_A, "the official code is never localized");
  } finally {
    await closePage(page);
  }
});

// ----------------------------------------------------------------- responsive

test("AC 9 the ámbito block is usable at mobile width (identities stack, block visible)", async () => {
  const page = await newPage({ width: 375, height: 812 });
  try {
    const state = await selectPair(page, CODE_A, CODE_B);
    assert.equal(state.blockHidden, false);
    const stacked = await page.evaluate(() => {
      const grid = document.querySelector(".ambito-identities");
      return getComputedStyle(grid).gridTemplateColumns;
    });
    // a single column at mobile width (one track) rather than two side-by-side
    assert.equal(stacked.split(" ").length, 1, `identities stack at 375px (got ${stacked})`);
    const noOverflow = await page.evaluate(() => {
      const el = document.getElementById("ambitoCompare");
      return el.scrollWidth <= el.clientWidth + 1;
    });
    assert.ok(noOverflow, "no horizontal overflow of the ámbito block at mobile width");
  } finally {
    await closePage(page);
  }
});

// ------------------------------------------------------------ network discipline

test("AC 10 ámbito interaction contacts no official planning service", async () => {
  const page = await newPage();
  try {
    await selectPair(page, CODE_A, CODE_B);
    await page.evaluate(([lat, lon]) => window.__HALO_REGRESSION__.ambitoClickAt(lat, lon), [INSIDE.lat, INSIDE.lon]);
    assert.deepEqual(page.offOrigin_, [], "no request to the sigma or geoportal planning services");
  } finally {
    await closePage(page);
  }
});

// ------------------------------------------------ F3: real Leaflet interactions

async function clickMapAt(page, lat, lon) {
  const point = await page.evaluate(([la, lo]) => window.__HALO_REGRESSION__.containerPointOf(la, lo), [lat, lon]);
  await page.mouse.click(point.x, point.y);
}

// Guards against an accidental overlay (panel, control, modal) sitting over the
// pixel we are about to click: the element at that pixel must belong to the open
// Leaflet map and not to a control. If a panel covered it, `closest(".leaflet-
// container")` would be null and the assertion would fail before the click.
async function assertClickLandsOnOpenMap(page, lat, lon) {
  const onMap = await page.evaluate(([la, lo]) => {
    const point = window.__HALO_REGRESSION__.containerPointOf(la, lo);
    const el = document.elementFromPoint(point.x, point.y);
    return Boolean(el && el.closest(".leaflet-container") && !el.closest(".leaflet-control,.leaflet-popup"));
  }, [lat, lon]);
  assert.ok(onMap, "the click pixel lands on the open map, with no overlay intercepting it");
}

// A second real official polygon, distinct from INSIDE (APR.02.09): interior
// point verified against the committed geometry via the real containment index.
const INSIDE_B = { lat: 40.40341, lon: -3.71264, code: "API.02.11" };

test("AC 11 real controls + real map clicks: scope switch, ámbito select, no Lens move, return to circles", async () => {
  const page = await newPage();
  try {
    // center the map on an ámbito so the pixel click lands inside it
    await page.evaluate(([lat, lon]) => window.__HALO_REGRESSION__.setMapView(lat, lon, 15), [INSIDE.lat, INSIDE.lon]);
    // REAL click on the real scope-switch button
    await page.click("#compareScopeAmbito");
    assert.equal((await ambito(page)).scope, "AMBITO");
    const before = await page.evaluate(() => window.__HALO_REGRESSION__.lensLatLng("A"));
    // REAL mouse click on the rendered map selects ámbito A
    await clickMapAt(page, INSIDE.lat, INSIDE.lon);
    await page.waitForFunction((code) => document.getElementById("ambitoSelectA").value === code, INSIDE.code);
    const after = await page.evaluate(() => window.__HALO_REGRESSION__.lensLatLng("A"));
    assert.deepEqual(after, before, "the Lens marker did not move on an ámbito-select click");

    // REAL click on the scope-switch button back to Lens circles
    await page.click("#compareScopeLens");
    const lens = await ambito(page);
    assert.equal(lens.scope, "LENS");
    assert.equal(lens.blockHidden, true);
    assert.equal(lens.polygonCount, 0, "polygons cleaned up");
    assert.equal(lens.circleBridgePresent, true);

    // A background click explores. Explicit Move uses the same point to place B.
    const bgBefore = await page.evaluate(() => ({ A: window.__HALO_REGRESSION__.lensLatLng("A"), B: window.__HALO_REGRESSION__.lensLatLng("B") }));
    // a pixel guaranteed on the open map (clear of the panel, controls, markers)
    const pt = await page.evaluate(() => window.__HALO_REGRESSION__.mapClickablePoint());
    assert.ok(pt, "an on-map pixel was found");
    await page.mouse.click(pt.x, pt.y);
    const centres = () => page.evaluate(() => ({ A: window.__HALO_REGRESSION__.lensLatLng("A"), B: window.__HALO_REGRESSION__.lensLatLng("B") }));
    assert.deepEqual(await centres(), bgBefore);
    await page.locator("#mapNavigationToggle").click();
    await page.locator("#mapMove").click();
    await page.mouse.click(pt.x, pt.y);
    const bgAfter = await centres();
    assert.deepEqual(bgAfter.A, bgBefore.A);
    assert.notDeepEqual(bgAfter.B, bgBefore.B, "explicit placement moves the active circle only");
  } finally {
    await closePage(page);
  }
});

test("AC 11b two real map clicks assign A then a distinct B on a tablet viewport, with no overlay and no Lens move", async () => {
  const page = await newPage({ width: 834, height: 1112 });
  try {
    // enter the ámbito scope through the REAL scope-switch control
    await page.click("#compareScopeAmbito");
    assert.equal((await ambito(page)).scope, "AMBITO");

    const lensBefore = await page.evaluate(() => ({
      A: window.__HALO_REGRESSION__.lensLatLng("A"),
      B: window.__HALO_REGRESSION__.lensLatLng("B"),
    }));

    // ---- first REAL mouse click selects official ámbito A ----
    await page.evaluate(([lat, lon]) => window.__HALO_REGRESSION__.setMapView(lat, lon, 15), [INSIDE.lat, INSIDE.lon]);
    await assertClickLandsOnOpenMap(page, INSIDE.lat, INSIDE.lon);
    await clickMapAt(page, INSIDE.lat, INSIDE.lon);
    await page.waitForFunction((code) => document.getElementById("ambitoSelectA").value === code, INSIDE.code);
    // only A so far; B is still empty
    assert.equal(await page.evaluate(() => document.getElementById("ambitoSelectB").value), "");

    // ---- second REAL mouse click selects a DIFFERENT official ámbito B ----
    await page.evaluate(([lat, lon]) => window.__HALO_REGRESSION__.setMapView(lat, lon, 15), [INSIDE_B.lat, INSIDE_B.lon]);
    await assertClickLandsOnOpenMap(page, INSIDE_B.lat, INSIDE_B.lon);
    await clickMapAt(page, INSIDE_B.lat, INSIDE_B.lon);
    await page.waitForFunction((code) => document.getElementById("ambitoSelectB").value === code, INSIDE_B.code);
    // both slots are filled; wait for the async comparison render to settle so the
    // identity panels, polygons and readings reflect the final A/B pair.
    await page.waitForFunction(() => window.__HALO_REGRESSION__.ambitoState().bodyHidden === false);

    const state = await ambito(page);
    // both exact official codes are displayed, and they are genuinely distinct
    assert.equal(state.a.code, INSIDE.code, "first click selected official ámbito A");
    assert.equal(state.b.code, INSIDE_B.code, "second click selected official ámbito B");
    assert.notEqual(state.a.code, state.b.code, "A and B are two different official ámbitos");
    assert.equal(await page.evaluate(() => document.getElementById("ambitoSelectA").value), INSIDE.code);
    assert.equal(await page.evaluate(() => document.getElementById("ambitoSelectB").value), INSIDE_B.code);

    // both official geometries are rendered: A solid, B dashed
    assert.equal(state.polygonCount, 2, "both official polygons drawn");
    assert.equal(state.polygonStyles.length, 2);
    assert.equal(state.polygonStyles[0].dashArray, null, "ámbito A is drawn solid");
    assert.ok(state.polygonStyles[1].dashArray, "ámbito B is drawn dashed");

    // the active Lens markers did not move during ámbito selection
    const lensAfter = await page.evaluate(() => ({
      A: window.__HALO_REGRESSION__.lensLatLng("A"),
      B: window.__HALO_REGRESSION__.lensLatLng("B"),
    }));
    assert.deepEqual(lensAfter, lensBefore, "neither Lens marker moved while selecting ámbitos by map click");

    // the resulting comparison renders official values, source dates and valid states
    assert.equal(state.bodyHidden, false, "the comparison body renders for a resolved A/B pair");
    assert.ok(state.a.date && /\d{4}/.test(state.a.date), "A edition date visible");
    assert.ok(state.b.date && /\d{4}/.test(state.b.date), "B edition date visible");
    assert.equal(state.categorical.length, 4, "four categorical phase readings");
    for (const phase of state.categorical) {
      assert.ok(["SAME", "DIFFERENT", "INDETERMINATE"].includes(phase.relation), `${phase.metric} relation`);
    }
    for (const q of state.quantity) {
      assert.ok(q.withheld || /^[+\-]?[\d.,]+$/.test(q.delta), `${q.metric} is a number or a stated withholding`);
    }

    // returning to the Lens scope preserves the circle comparison and cleans up
    await page.click("#compareScopeLens");
    const lens = await ambito(page);
    assert.equal(lens.scope, "LENS");
    assert.equal(lens.blockHidden, true);
    assert.equal(lens.polygonCount, 0, "ámbito polygons cleaned up on return to circles");
    assert.equal(lens.circleBridgePresent, true, "circle comparison Bridge preserved");
    assert.equal(lens.circleTablePresent, true, "circle comparison table preserved");
  } finally {
    await closePage(page);
  }
});

// ----------------------------------------- F4: Bridge + Decision Insight surfaces

test("AC 12 the ámbito Bridge and Decision Insight read the one authoritative model", async () => {
  const page = await newPage();
  try {
    await selectPair(page, "APE.02.12", "APE.02.20");
    const state = await ambito(page);
    // Decision Insight renders all nine canonical metrics, in fixed order
    assert.equal(state.insight.length, 9);
    assert.deepEqual(state.insight.map((i) => i.metric), [
      "phase_planeamiento", "phase_gestion", "phase_urbanizacion_proyecto", "phase_urbanizacion_obras",
      "buildability_residential_collective", "buildability_residential_single_family", "buildability_tertiary",
      "buildability_industrial", "ambito_surface",
    ]);
    assert.match(state.insightGuard, /no ordering or recommendation/i);

    // the Bridge is empty until a metric is focused
    assert.equal(state.bridge.readingHidden, true);
    // REAL click on a quantity metric's focus button locks the Bridge reading
    await page.click('#ambitoQtyRows tr[data-metric="buildability_residential_collective"] .ambito-metric-focus');
    const focused = await ambito(page);
    assert.equal(focused.bridge.readingHidden, false);
    assert.match(focused.bridge.metric, /collective/i);
    assert.match(focused.bridge.rel, /B − A/);
    assert.match(focused.bridge.rel, /\+2[,.\s]?105/); // the SAME delta as the table/insight
    assert.equal(focused.bridge.lockHidden, false, "a clicked metric is locked");

    // a categorical focus shows a relation and no numeric delta
    await page.click('#ambitoCatItems li[data-metric="phase_planeamiento"] .ambito-metric-focus');
    const cat = await ambito(page);
    assert.doesNotMatch(cat.bridge.rel, /\d|B − A/);
  } finally {
    await closePage(page);
  }
});

// -------------------------------------------- F5: within-metric m² visual

test("AC 13 within-metric bars normalise to each metric's own max; the larger side is full", async () => {
  const page = await newPage();
  try {
    await selectPair(page, "APE.02.12", "APE.02.20");
    const state = await ambito(page);
    const collective = state.quantity.find((q) => q.metric === "buildability_residential_collective");
    assert.equal(collective.bars.length, 2, "two within-metric bars (A, B)");
    // B (8775) > A (6670): B is full width, A is proportional and strictly less
    const [aw, bw] = collective.bars.map((w) => parseFloat(w));
    assert.equal(bw, 100, "the larger side fills its own within-metric reference");
    assert.ok(aw > 0 && aw < 100, `the smaller side is proportional (got ${aw}%)`);
    // categorical phases never get bars (they are not in the quantity table)
    assert.equal(state.quantity.some((q) => q.metric.startsWith("phase_")), false);
    // each metric has its own independent max (no shared scale)
    assert.ok(state.quantity.every((q) => q.withheld || q.metricMax !== null));
  } finally {
    await closePage(page);
  }
});

// ---------------------------------------- F6: source-family dates + reasons

test("AC 14 both S1 and S2 reference dates and withhold/continuity reasons are visible", async () => {
  const page = await newPage();
  try {
    const state = await selectPair(page, "AOE.00.03", "AOE.00.06");
    // identity shows BOTH source-family dates
    assert.match(state.a.date, /phases .*\d{4}.* buildability .*\d{4}/i);
    assert.match(state.qtyDates, /\d{4}/);
    // the withheld surface names its reason inline
    const surface = state.quantity.find((q) => q.metric === "ambito_surface");
    assert.equal(surface.withheld, true);
    assert.ok(surface.delta && surface.delta.length > 0);
    // edition-sensitivity items carry per-family baseline→scenario dates
    assert.ok(state.edition.length === 9);
    assert.match(state.edition[0].text, /2025.*→.*2026/);
  } finally {
    await closePage(page);
  }
});

// -------------------------- within-metric bar-scale disclosure (ES/EN, visible)

test("AC 15 the within-metric bar-scale disclosure is visible and localized in EN and ES", async () => {
  const page = await newPage();
  try {
    await selectPair(page, "APE.02.12", "APE.02.20");

    // the note is actually rendered (not display:none / hidden / zero-box), sits
    // in the ámbito block, and is wired to the "Within-metric" column for a11y.
    const visible = await page.evaluate(() => {
      const el = document.getElementById("ambitoScaleNote");
      if (!el) return false;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const linked = document.getElementById("ambitoQtyScaleCol")?.getAttribute("aria-describedby") === "ambitoScaleNote";
      return Boolean(
        el.offsetParent !== null && style.display !== "none" && style.visibility !== "hidden" &&
        box.height > 0 && box.width > 0 && linked && el.closest("#ambitoCompare"),
      );
    });
    assert.ok(visible, "the bar-scale note renders visibly and is linked to the scale column");

    const en = await ambito(page);
    // EN copy carries every required caveat
    assert.match(en.scaleNote, /larger published value of that same metric/i);
    assert.match(en.scaleNote, /its own reference/i);
    assert.match(en.scaleNote, /not a percentage of planning completion/i);
    assert.match(en.scaleNote, /not a target/i);
    assert.match(en.scaleNote, /not a Madrid-wide benchmark/i);
    assert.match(en.scaleNote, /cannot be compared between different metrics/i);
    assert.match(en.scaleNote, /published 0 is a real value/i);
    assert.match(en.scaleNote, /not the same as unavailable or withheld/i);

    // switch to Spanish through the real control; the copy localizes, stays visible
    await page.evaluate(() => {
      const select = document.getElementById("languageSelect");
      select.value = "es";
      select.dispatchEvent(new Event("change"));
    });
    const es = await ambito(page);
    assert.notEqual(es.scaleNote, en.scaleNote, "the note is localized, not left in English");
    assert.match(es.scaleNote, /mayor valor publicado de esa misma métrica/i);
    assert.match(es.scaleNote, /su propia referencia/i);
    assert.match(es.scaleNote, /no es un porcentaje de ejecución del planeamiento/i);
    assert.match(es.scaleNote, /ni un objetivo/i);
    assert.match(es.scaleNote, /ni una referencia para todo Madrid/i);
    assert.match(es.scaleNote, /no pueden compararse entre métricas distintas/i);
    assert.match(es.scaleNote, /Un 0 publicado es un valor real/i);
    assert.match(es.scaleNote, /no equivale a evidencia no disponible o retenida/i);
    const stillVisible = await page.evaluate(() => {
      const el = document.getElementById("ambitoScaleNote");
      return Boolean(el && el.offsetParent !== null && el.getBoundingClientRect().height > 0);
    });
    assert.ok(stillVisible, "the note stays visible after switching language");
  } finally {
    await closePage(page);
  }
});

test.after(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
});
