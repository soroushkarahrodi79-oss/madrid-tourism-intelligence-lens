import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browser = await (process.env.MAP_NAV_BROWSER === "webkit" ? webkit : chromium).launch();
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };

async function serve(root) {
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const file = path.resolve(root, pathname === "/" ? "index.html" : "." + pathname);
    if (!file.startsWith(root + path.sep)) return response.writeHead(404).end();
    const stream = createReadStream(file);
    stream.on("error", () => response.writeHead(404).end());
    stream.on("open", () => { response.setHeader("Content-Type", mime[path.extname(file)] || "application/octet-stream"); stream.pipe(response); });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  after(() => server.close());
  return `http://127.0.0.1:${server.address().port}/`;
}

const base = await serve(ROOT);
after(() => browser.close());

async function open(t, { width = 1440, height = 900, touch = false, lang = "en", url = base } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  t.after(() => context.close());
  await context.addInitScript(() => localStorage.setItem("madrid-lens-appearance", "light"));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(10_000);
  await page.route("**/*", (route) => {
    const hostname = new URL(route.request().url()).hostname;
    const basemap = ["basemaps.cartocdn.com", "tile.openstreetmap.org"].includes(hostname);
    if (hostname === "127.0.0.1" || (process.env.MAP_NAV_REAL_TILES && basemap)) return route.continue();
    return route.abort();
  });
  await page.goto(`${url}?haloRegressionTest=1&lang=${lang}`, { waitUntil: "domcontentloaded" });
  await settled(page);
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

const settled = (page) => page.waitForFunction(() => window.__visiblePoints?.().length && shell.registry
  && !/Locating|Localizando/.test(document.getElementById("areaHeadline").textContent));
const camera = (page) => page.evaluate(() => window.__HALO_REGRESSION__.mapView());
const state = (page) => page.evaluate(() => {
  const { activeLens, lensA, lensB, geometryA, geometryB, scope, mode, layers } = k11CurrentState();
  return { activeLens, lensA, lensB, geometryA, geometryB, scope, mode, layers };
});
const exportEvidence = (page) => page.evaluate(() => {
  const { values, evidence, geometry } = k11BuildProjection();
  return { values, evidence, geometry };
});
const toggle = (page) => page.locator("#mapNavigationToggle");
const nav = (page) => page.locator("#mapNavigation");
const geom = (page) => page.locator("#spatialToolsToggle");
const lens = (page, side) => page.locator(`[data-geometry-lens="${side}"]`);
const currentTool = (page) => page.locator("#map").getAttribute("data-map-tool");
const visibility = async (control, visible) => assert.equal(await control.isVisible(), visible);
const clickTool = async (page, id) => {
  if (await nav(page).isHidden()) await toggle(page).click();
  const control = page.locator(`#${id}`);
  if (id === "mapMove") await control.press("Enter");
  else await control.click();
};
const fit = async (page, side) => {
  if (await nav(page).isHidden()) await toggle(page).click();
  await nav(page).locator(`[data-map-fit="${side}"]`).click();
};
const focus = (page) => page.evaluate(() => document.activeElement.id);
const moveCamera = (page, lat, lon, zoom) => page.evaluate((v) => window.__HALO_REGRESSION__.setMapView(...v), [lat, lon, zoom]);
const point = (page) => page.evaluate(() => window.__HALO_REGRESSION__.mapClickablePoint());
const drag = async (page, x, y, dx, dy) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
};
const ring = (latShift = 0) => [
  { lat: 40.409 + latShift, lon: -3.706 }, { lat: 40.409 + latShift, lon: -3.683 },
  { lat: 40.422 + latShift, lon: -3.682 }, { lat: 40.423 + latShift, lon: -3.707 },
].map(({ lat, lon }) => ({ lat: Number(lat.toFixed(5)), lon }));
async function draw(page, vertices) {
  await page.locator("#geometryModePolygon").click();
  await page.locator("#polygonDrawButton").click();
  await page.evaluate((points) => points.forEach(window.__addVertex), vertices);
  await page.locator("#polygonFinishButton").click();
}

test("A/B geometry selector preserves both confirmed workspaces, camera, drafts and share contract", async (t) => {
  const page = await open(t);
  await geom(page).click();
  await visibility(lens(page, "B"), false);
  assert.equal((await state(page)).mode, "PLACE");
  await page.locator("#modeCompareButton").click();
  const start = await camera(page);

  await page.locator("#radiusSlider").fill("1300");
  const pair = await exportEvidence(page);
  for (const side of ["A", "B", "A"]) {
    await lens(page, side).click();
    assert.equal(await lens(page, side).getAttribute("aria-pressed"), "true");
    assert.equal(await lens(page, side).evaluate((b) => b === document.activeElement), true);
    assert.equal(await page.locator(`#lens${side}Button`).getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#radiusSlider").inputValue(), side === "B" ? "1300" : "900");
    assert.equal((await state(page)).activeLens, side);
    assert.deepEqual(await exportEvidence(page), pair);
  }

  await draw(page, ring());
  assert.equal(await page.locator("#geometryModePolygon").getAttribute("aria-pressed"), "true");
  await lens(page, "B").click();
  assert.equal(await page.locator("#geometryModeCircle").getAttribute("aria-pressed"), "true");
  await draw(page, ring(0.007));
  await lens(page, "A").click();
  const polygons = await state(page);
  assert.deepEqual(polygons.geometryA.ring, ring());
  assert.deepEqual(polygons.geometryB.ring, ring(0.007));

  await page.locator("#polygonRedrawButton").click();
  await page.locator("#polygonAddVertexButton").click();
  await lens(page, "B").click();
  await page.locator("#polygonEditButton").click();
  await page.locator("#polygonEditAddButton").click();
  await lens(page, "A").click();
  assert.equal(await page.locator("#polygonUndoButton").isEnabled(), true);
  await page.locator("#geometryModeCircle").click();
  await page.locator("#geometryModePolygon").click();
  assert.equal(await page.locator("#polygonUndoButton").isEnabled(), true);
  await lens(page, "B").click();
  assert.equal(await page.locator("#polygonVertexCount").textContent(), "5");

  await page.locator("#modeCityButton").click();
  await visibility(geom(page), false);
  await page.locator("#modeCompareButton").click();
  await geom(page).click();
  assert.equal(await page.locator("#polygonVertexCount").textContent(), "5");
  await page.locator("#polygonEditCancelButton").click();
  await lens(page, "A").click();
  assert.equal(await page.locator("#polygonUndoButton").isEnabled(), true);
  await page.locator("#polygonCancelButton").click();
  assert.deepEqual(await state(page), polygons);
  assert.deepEqual(await camera(page), start);

  // The other mixed order, then reopen the real address with A active and B a polygon.
  await page.locator("#geometryModeCircle").click();
  const mixed = await state(page);
  assert.equal(mixed.geometryA, undefined);
  assert.deepEqual(mixed.geometryB, polygons.geometryB);
  const url = await page.evaluate(() => buildShareUrl(location.href, k11CurrentState()));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => k11.restored && k11CurrentState().geometryB?.ring.length === 4);
  assert.deepEqual(await state(page), mixed);
  assert.equal(await currentTool(page), "move");
});

test("Pan, zoom and fit leave readings fixed; explicit move validates and commits only the active circle", async (t) => {
  const page = await open(t);
  await clickTool(page, "mapExplore");
  await page.locator("#modeCompareButton").click();
  const original = await state(page);
  const evidence = await exportEvidence(page);
  const originalCamera = await camera(page);
  let p = await point(page);
  await page.mouse.click(p.x, p.y);
  assert.deepEqual(await state(page), original, "Explore is read-only on the background");

  await clickTool(page, "mapPan");
  assert.equal(await currentTool(page), "pan");
  assert.equal(await page.locator("#mapPan").getAttribute("aria-pressed"), "true");
  p = await point(page);
  await drag(page, p.x, p.y, 90, 45);
  await page.waitForFunction(() => !document.querySelector("body.leaflet-dragging"));
  assert.notDeepEqual(await camera(page), originalCamera);
  await page.locator("#map .leaflet-control-zoom-in").click();
  for (const side of ["A", "B", "both", "initial"]) {
    await fit(page, side);
    if (side === "both") assert.equal(await page.evaluate(() => ["A", "B"].every((key) => {
      const bounds = lenses[key].circle.getBounds();
      const a = map.latLngToContainerPoint(bounds.getNorthWest());
      const b = map.latLngToContainerPoint(bounds.getSouthEast());
      return a.x >= document.querySelector("#layerRail").getBoundingClientRect().right
        && b.x <= document.querySelector("#analysisPanel").getBoundingClientRect().left
        && a.y >= document.querySelector("header").getBoundingClientRect().bottom
        && b.y <= map.getSize().y;
    })), true);
    assert.equal(await focus(page), "mapNavigationToggle");
    assert.deepEqual(await state(page), original);
    assert.deepEqual(await exportEvidence(page), evidence);
  }

  await clickTool(page, "mapMove");
  assert.equal(await currentTool(page), "move");
  await moveCamera(page, 41.1, -3.69, 14);
  await page.locator("#mapMoveHere").click();
  assert.match(await page.locator("#mapToolStatus").textContent(), /inside the Madrid/);
  assert.deepEqual(await state(page), original);
  await page.locator("#mapMoveHere").press("Escape");
  assert.equal(await focus(page), "mapNavigationToggle");
  assert.equal(await currentTool(page), "explore");

  await clickTool(page, "mapMove");
  await toggle(page).click();
  await visibility(nav(page), false);
  p = await point(page);
  await page.mouse.click(p.x, p.y);
  await visibility(nav(page), true);
  assert.match(await page.locator("#mapToolStatus").textContent(), /inside the Madrid/);
  assert.deepEqual(await state(page), original);
  await page.locator("#mapMoveHere").press("Escape");

  await moveCamera(page, 40.416, -3.685, 15);
  await clickTool(page, "mapMove");
  p = await point(page);
  await page.evaluate(() => { window.__panSettled = new Promise((resolve) => map.once("moveend", () => resolve(true))); });
  await drag(page, p.x, p.y, -40, 35);
  await page.evaluate(() => window.__panSettled);
  assert.deepEqual(await state(page), original, "map drag while armed never places a lens");
  const beforeMove = await camera(page);
  await page.locator("#mapMoveHere").press("Enter");
  assert.equal(await currentTool(page), "move");
  const moved = await state(page);
  assert.deepEqual(moved.lensA, original.lensA);
  assert.notDeepEqual(moved.lensB, original.lensB);
  assert.equal(moved.lensB.radiusM, original.lensB.radiusM);
  assert.deepEqual(await camera(page), beforeMove);
  assert.equal(await focus(page), "mapMoveHere");

  await page.locator("#map").focus();
  const beforeKeyboard = await camera(page);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(({ lon }) => map.getCenter().lng > lon, beforeKeyboard);
  const zoom = (await camera(page)).zoom;
  const scrollPoint = await point(page);
  await page.mouse.move(scrollPoint.x, scrollPoint.y);
  await page.mouse.wheel(0, -120);
  await page.waitForFunction((previous) => map.getZoom() > previous, zoom);
  assert.deepEqual(await state(page), moved, "keyboard pan and trackpad-style wheel leave analytical state fixed");
});

const centreHandle = (page, side) => page.locator(
  `#map .lens-centre-handle:has(.marker-${side.toLowerCase()})`,
);
async function startCentreDrag(page, side, dx, dy) {
  const box = await centreHandle(page, side).boundingBox();
  assert.ok(box);
  // Start outside the visible 18 px dot but inside the circular hit area.
  const x = box.x + box.width / 2 + 11;
  const y = box.y + box.height / 2;
  assert.equal(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".lens-centre-hit")), { x, y }), true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
}

const rendered = (page, side) => page.evaluate((side) => {
  const { marker, circle } = lenses[side];
  const location = ({ lat, lng }) => ({ lat, lon: lng });
  return { marker: location(marker.getLatLng()), circle: location(circle.getLatLng()), radius: circle.getRadius() };
}, side);

test("Move is active immediately in Place, carries across A/B, and keeps map pan and zoom available", async (t) => {
  const page = await open(t);
  assert.equal(await currentTool(page), "move");
  await visibility(nav(page), false);
  assert.equal(await toggle(page).getAttribute("data-map-tool"), "move");
  assert.match(await toggle(page).getAttribute("aria-label"), /Map tools.*Move active lens/);
  assert.equal(await page.locator("#mapMove").getAttribute("aria-pressed"), "true");
  assert.match(await page.locator("#mapToolStatus").textContent(), /Click the map.*drag.*background.*wheel/);

  await page.evaluate(() => {
    const original = refresh;
    refresh = (...args) => { window.__lensRefreshes++; return original(...args); };
  });
  const before = await state(page);
  const firstPoint = { x: 703, y: 545 };
  const expectedAt = (point) => page.evaluate(({ x, y }) => {
    const { lat, lng } = map.containerPointToLatLng([x, y]);
    return { lat, lon: lng };
  }, point);
  const expectedA = await expectedAt(firstPoint);
  const beforeCamera = await camera(page);
  await page.mouse.click(firstPoint.x, firstPoint.y);
  const placedA = await state(page);
  assert.deepEqual(placedA.lensA, { ...expectedA, radiusM: before.lensA.radiusM });
  assert.deepEqual(placedA.lensB, before.lensB);
  assert.deepEqual(await camera(page), beforeCamera);
  assert.equal(await currentTool(page), "move");
  await visibility(nav(page), false);

  const beforeDrag = await rendered(page, "A");
  await page.evaluate(() => { window.__lensRefreshes = 0; });
  await startCentreDrag(page, "A", 52, 31);
  const preview = await rendered(page, "A");
  assert.deepEqual(preview.circle, preview.marker, "the whole active circle follows the pointer before release");
  assert.notDeepEqual(preview.circle, beforeDrag.circle);
  assert.deepEqual(await state(page), placedA, "preview does not change committed analysis state");
  assert.equal(await page.evaluate(() => window.__lensRefreshes), 0);
  await page.mouse.up();
  const committedA = await state(page);
  assert.deepEqual(committedA.lensA, { ...preview.circle, radiusM: preview.radius });
  assert.deepEqual(committedA.lensB, placedA.lensB);
  assert.equal(await page.evaluate(() => window.__lensRefreshes), 1, "analysis refreshes once on release");
  assert.equal(await currentTool(page), "move");

  await page.locator("#modeCompareButton").click();
  assert.equal(await currentTool(page), "move", "Move remains selected on entry to Compare");
  await page.locator("#lensAButton").click();
  assert.equal((await state(page)).activeLens, "A");
  assert.equal(await currentTool(page), "move");
  await page.locator("#lensBButton").click();
  assert.equal((await state(page)).activeLens, "B");
  assert.equal(await currentTool(page), "move", "switching A/B does not disarm Move");
  assert.equal(await centreHandle(page, "A").evaluate((el) => el.classList.contains("leaflet-marker-draggable")), false);
  assert.equal(await centreHandle(page, "B").evaluate((el) => el.classList.contains("leaflet-marker-draggable")), true);

  const beforeB = await state(page);
  const secondPoint = { x: 743, y: 573 };
  const expectedB = await expectedAt(secondPoint);
  await page.mouse.click(secondPoint.x, secondPoint.y);
  const placedB = await state(page);
  assert.deepEqual(placedB.lensA, beforeB.lensA);
  assert.deepEqual(placedB.lensB, { ...expectedB, radiusM: beforeB.lensB.radiusM });
  assert.equal(await currentTool(page), "move");

  const beforePanState = await state(page);
  const beforePanCamera = await camera(page);
  const background = await point(page);
  await page.evaluate(() => { window.__panSettled = new Promise((resolve) => map.once("moveend", () => resolve(true))); });
  await drag(page, background.x, background.y, -54, 38);
  await page.evaluate(() => window.__panSettled);
  assert.notDeepEqual(await camera(page), beforePanCamera, "dragging the background pans the map");
  assert.deepEqual(await state(page), beforePanState, "background pan leaves both lenses unchanged");
  const zoom = (await camera(page)).zoom;
  const zoomPoint = await point(page);
  await page.mouse.move(zoomPoint.x, zoomPoint.y);
  await page.mouse.wheel(0, -120);
  await page.waitForFunction((previous) => map.getZoom() > previous, zoom);
  assert.deepEqual(await state(page), beforePanState, "wheel zoom leaves both lenses unchanged");
  assert.equal(await currentTool(page), "move");
});

test("requested Move survives a polygon lens and becomes effective again on the circular lens", async (t) => {
  const page = await open(t);
  assert.equal(await currentTool(page), "move");
  await page.locator("#modeCompareButton").click();
  await page.locator("#lensBButton").click();
  await geom(page).click();
  await draw(page, ring());
  assert.deepEqual((await state(page)).geometryB.ring, ring());
  assert.equal(await currentTool(page), "explore", "polygon capability makes Explore the effective fallback");

  await page.locator("#polygonRedrawButton").click();
  await page.evaluate(() => window.__addVertex({ lat: 40.41, lon: -3.70 }));
  assert.equal(await currentTool(page), "sketch", "an active polygon draft takes precedence over requested Move");
  await page.locator("#map").press("Escape");
  assert.equal(await page.locator("#spatialToolbar").isVisible(), false, "Escape cancels the draft and closes Draw / edit");
  assert.deepEqual((await state(page)).geometryB.ring, ring(), "Escape preserves B's committed polygon");

  await page.locator("#lensAButton").click();
  assert.equal(await currentTool(page), "move", "the unmodified Move request becomes effective on circle A again");
  await clickTool(page, "mapExplore");
  await page.locator("#lensBButton").click();
  assert.equal(await currentTool(page), "explore");
  await page.locator("#lensAButton").click();
  assert.equal(await currentTool(page), "explore", "explicit Explore survives the unsupported polygon context");

  await clickTool(page, "mapPan");
  await page.locator("#lensBButton").click();
  assert.equal(await currentTool(page), "pan");
  await page.locator("#lensAButton").click();
  assert.equal(await currentTool(page), "pan", "explicit Pan survives the unsupported polygon context");
});

test("explicit Explore and Pan choices survive mode and filter updates", async (t) => {
  const page = await open(t);
  await clickTool(page, "mapExplore");
  assert.equal(await currentTool(page), "explore");
  await page.locator("#modeCompareButton").click();
  assert.equal(await currentTool(page), "explore");
  await page.selectOption("#stayKindFilter", "hotel");
  assert.equal(await currentTool(page), "explore", "filter updates do not reactivate Move");

  await clickTool(page, "mapPan");
  assert.equal(await currentTool(page), "pan");
  await page.selectOption("#stayKindFilter", "all");
  assert.equal(await currentTool(page), "pan", "filter updates preserve the selected navigation tool");
  await page.locator("#modeCityButton").click();
  assert.equal(await currentTool(page), "pan", "City keeps the user's available Pan choice");
  await page.locator("#modePlaceButton").click();
  assert.equal(await currentTool(page), "pan", "returning to Place does not override an explicit choice with Move");
});

test("Explore drags the full active circle with a frozen reading until release, independently for A and B", async (t) => {
  const page = await open(t);
  await clickTool(page, "mapExplore");
  await page.evaluate(() => {
    const original = refresh;
    refresh = (...args) => { window.__lensRefreshes++; return original(...args); };
  });
  for (const [side, other] of [["A", "B"], ["B", "A"]]) {
    if (side === "B") await page.locator("#modeCompareButton").click();
    await page.waitForFunction((side) =>
      parseEvidenceState(location.search, { snapshotId: K11_SNAPSHOT_ID }).state?.activeLens === side, side);
    assert.equal(await currentTool(page), "explore");
    assert.ok((await centreHandle(page, side).boundingBox()).width >= 32);
    assert.equal(await page.locator("#map .lens-centre-handle.leaflet-marker-draggable").count(), 1);
    const before = await state(page);
    const beforeCamera = await camera(page);
    const beforeCircle = await rendered(page, side);
    const beforeEvidence = await exportEvidence(page);
    const beforeUrl = page.url();
    await page.evaluate(() => { window.__lensRefreshes = 0; });

    await startCentreDrag(page, side, 68, 34);
    const preview = await rendered(page, side);
    assert.deepEqual(preview.circle, preview.marker);
    assert.notDeepEqual(preview.circle, beforeCircle.circle);
    assert.equal(preview.radius, beforeCircle.radius);
    assert.deepEqual(await state(page), before);
    assert.deepEqual(await exportEvidence(page), beforeEvidence);
    assert.deepEqual(await camera(page), beforeCamera);
    assert.equal(page.url(), beforeUrl);
    assert.equal(await page.evaluate(() => window.__lensRefreshes), 0);
    await page.mouse.up();
    const committed = await state(page);
    assert.deepEqual(committed["lens" + side], { ...preview.circle, radiusM: preview.radius });
    assert.deepEqual(committed["lens" + other], before["lens" + other]);
    assert.deepEqual(await camera(page), beforeCamera);
    assert.equal(await page.evaluate(() => window.__lensRefreshes), 1);
    await page.waitForFunction((previous) => location.href !== previous, beforeUrl);
  }
  await clickTool(page, "mapMove");
  await page.locator("#lensAButton").click();
  assert.equal(await currentTool(page), "move");
  assert.equal(await centreHandle(page, "A").evaluate((el) => el.classList.contains("leaflet-marker-draggable")), true);
  assert.equal(await centreHandle(page, "B").evaluate((el) => el.classList.contains("leaflet-marker-draggable")), false);
});

test("Move places the active circle at map clicks over features and after a drag", async (t) => {
  const page = await open(t);
  await page.locator("#modeCompareButton").click();
  await page.locator("#lensAButton").click();
  await toggle(page).click();
  await page.locator("#mapMove").click();
  await visibility(nav(page), false);
  assert.equal(await currentTool(page), "move");

  const firstPoint = { x: 703, y: 545 };
  const expectedAt = (point) => page.evaluate(({ x, y }) => {
    const { lat, lng } = map.containerPointToLatLng([x, y]);
    return { lat, lon: lng };
  }, point);
  await page.evaluate(({ x, y }) => {
    // Leaflet normally consumes this hit on the layer. Move owns the click.
    L.marker(map.containerPointToLatLng([x, y]), {
      pane: "lensCentrePane", bubblingMouseEvents: false,
      icon: L.divIcon({ className: "move-test-feature", html: "•", iconSize: [24, 24] }),
    }).on("click", () => { window.__moveTestFeatureClicks++; }).addTo(map);
    window.__moveTestFeatureClicks = 0;
  }, firstPoint);
  assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches(".move-test-feature"), firstPoint), true);
  const original = await state(page);
  const expectedA = await expectedAt(firstPoint);
  await page.mouse.click(firstPoint.x, firstPoint.y);
  assert.deepEqual((await state(page)).lensA, { ...expectedA, radiusM: original.lensA.radiusM });
  assert.deepEqual((await state(page)).lensB, original.lensB);
  assert.equal(await page.evaluate(() => window.__moveTestFeatureClicks), 0);

  await page.locator("#lensBButton").click();
  await startCentreDrag(page, "B", 48, 41);
  await page.mouse.up();
  const afterDrag = await state(page);
  const secondPoint = { x: 743, y: 573 };
  const expectedB = await expectedAt(secondPoint);
  // A real pointer gesture can carry detail > 1 in a rapid series.
  await page.mouse.move(secondPoint.x, secondPoint.y);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  assert.deepEqual((await state(page)).lensA, afterDrag.lensA);
  assert.deepEqual((await state(page)).lensB, { ...expectedB, radiusM: original.lensB.radiusM });
  assert.equal(await currentTool(page), "move");

  const placed = await state(page);
  await page.locator("#map .leaflet-control-zoom-in").click();
  assert.deepEqual(await state(page), placed, "Leaflet controls still act on the camera");
});

test("Move folds an overlapping pointer panel, stays armed and cancels previews without disturbing Pan", async (t) => {
  const page = await open(t);
  await toggle(page).click();
  await page.evaluate(() => {
    const rect = document.getElementById("mapNavigation").getBoundingClientRect();
    const point = map.latLngToContainerPoint(lenses.A.marker.getLatLng());
    map.panBy([point.x - rect.left - 25, point.y - rect.top - 25], { animate: false });
  });
  const pointOverControl = await centreHandle(page, "A").evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return !!document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest("#mapNavigation");
  });
  assert.equal(pointOverControl, true, "the baseline popover intercepts the centre");
  await page.locator("#mapMove").click();
  await visibility(nav(page), false);
  assert.equal(await currentTool(page), "move");
  assert.equal(await focus(page), "mapNavigationToggle");
  await startCentreDrag(page, "A", 76, 80);
  const firstPreview = await rendered(page, "A");
  await page.mouse.up();
  const first = await state(page);
  assert.deepEqual(first.lensA, { ...firstPreview.circle, radiusM: firstPreview.radius });
  assert.equal(await currentTool(page), "move");
  // A click synthesized on the map by the drag gesture may arrive after
  // Leaflet's marker dragend. It cannot be a second placement.
  await page.evaluate(() => map.getContainer().dispatchEvent(new MouseEvent("click", {
    detail: 1, bubbles: true, clientX: 765, clientY: 430,
  })));
  assert.deepEqual(await state(page), first);
  await startCentreDrag(page, "A", 60, 75);
  await page.mouse.up();
  const second = await state(page);
  assert.notDeepEqual(second.lensA, first.lensA);
  assert.equal(await currentTool(page), "move");

  const beforeCancel = await rendered(page, "A");
  for (const interruption of ["blur", "pointercancel"]) {
    await startCentreDrag(page, "A", -35, 40);
    assert.deepEqual((await rendered(page, "A")).marker, (await rendered(page, "A")).circle);
    assert.notDeepEqual(await rendered(page, "A"), beforeCancel);
    await page.evaluate((name) => {
      if (name === "blur") window.dispatchEvent(new Event(name));
      else map.getContainer().dispatchEvent(new PointerEvent(name, { bubbles: true }));
    }, interruption);
    await page.mouse.up();
    assert.equal(await currentTool(page), "move");
    assert.deepEqual(await rendered(page, "A"), beforeCancel);
    assert.deepEqual(await state(page), second);
  }
  await startCentreDrag(page, "A", -35, 40);
  assert.notDeepEqual(await rendered(page, "A"), beforeCancel);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await currentTool(page), "explore");
  assert.deepEqual(await rendered(page, "A"), beforeCancel);
  assert.deepEqual(await state(page), second);

  await clickTool(page, "mapPan");
  await toggle(page).click();
  const beforePan = await camera(page);
  const box = await centreHandle(page, "A").boundingBox();
  await drag(page, box.x + box.width / 2, box.y + box.height / 2, 60, 45);
  assert.notDeepEqual(await camera(page), beforePan);
  assert.deepEqual(await state(page), second);
  assert.equal(await centreHandle(page, "A").evaluate((el) => el.classList.contains("leaflet-marker-draggable")), false);
});

test("touch drags the circle and a second contact cancels placement before pinch zoom", {
  skip: process.env.MAP_NAV_BROWSER === "webkit" && "CDP trusted touch events are Chromium-only",
}, async (t) => {
  const page = await open(t, { width: 390, height: 844, touch: true, lang: "es" });
  const cdp = await page.context().newCDPSession(page);
  const gesture = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const box = await centreHandle(page, "A").boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44);
  const touch = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
  await gesture("touchStart", [touch]);
  await gesture("touchMove", [{ ...touch, x: touch.x - 42, y: touch.y - 35 }]);
  const preview = await rendered(page, "A");
  assert.deepEqual(preview.circle, preview.marker);
  assert.notEqual((await state(page)).lensA.lat, preview.circle.lat);
  await gesture("touchEnd", []);
  const moved = await state(page);
  assert.deepEqual(moved.lensA, { ...preview.circle, radiusM: preview.radius });

  const movedBox = await centreHandle(page, "A").boundingBox();
  const original = { x: movedBox.x + movedBox.width / 2, y: movedBox.y + movedBox.height / 2, id: 1 };
  const zoom = (await camera(page)).zoom;
  await gesture("touchStart", [original]);
  const first = { ...original, x: original.x - 10 };
  await gesture("touchMove", [first]);
  const second = { x: first.x + 82, y: first.y - 45, id: 2 };
  await gesture("touchStart", [first, second]);
  await gesture("touchMove", [{ ...first, x: first.x - 43 }, { ...second, x: second.x + 43 }]);
  await gesture("touchEnd", []);
  await page.waitForFunction((previous) => map.getZoom() > previous, zoom);
  assert.deepEqual(await rendered(page, "A"), preview);
  assert.deepEqual(await state(page), moved);
});

test("switching tools suspends sketches and Escape is scoped; City, Ámbito and historical capabilities", async (t) => {
  const page = await open(t);
  await geom(page).click();
  await page.locator("#geometryModePolygon").click();
  await page.locator("#polygonDrawButton").click();
  await page.locator("#polygonAddVertexButton").click();
  await clickTool(page, "mapPan");
  assert.equal(await currentTool(page), "pan");
  await clickTool(page, "mapSketch");
  assert.equal(await page.locator("#polygonUndoButton").isEnabled(), true);
  assert.equal(await currentTool(page), "sketch");
  await page.locator("#polygonAddVertexButton").press("Escape");
  assert.equal(await focus(page), "spatialToolsToggle");
  await geom(page).click();
  await visibility(page.locator("#polygonDrawButton"), true);

  await toggle(page).click();
  assert.equal(await page.locator("#mapMove").getAttribute("aria-disabled"), "true");
  assert.match(await page.locator("#mapToolStatus").textContent(), /vertices/);
  assert.equal(await page.locator("#mapMove").getAttribute("aria-describedby"), "mapToolStatus");
  assert.equal(await nav(page).locator('[data-map-fit="initial"]').getAttribute("title"), null);
  await page.locator("#modeCityButton").click();
  await toggle(page).click();
  await visibility(page.locator("#mapMove"), false);
  await visibility(page.locator("#mapSketch"), false);
  await visibility(nav(page).locator('[data-map-fit="A"]'), false);
  await fit(page, "initial");

  await page.locator("#modeCompareButton").click();
  await page.locator("#compareScopeAmbito").click();
  await toggle(page).click();
  await visibility(geom(page), false);
  await visibility(page.locator("#mapMove"), false);
  assert.match(await nav(page).locator('[data-map-fit="A"]').getAttribute("aria-label"), /planning area/);
  assert.equal(await nav(page).locator('[data-map-fit="A"]').isDisabled(), true);
  await toggle(page).press("Escape");
  await page.locator("#compareScopeLens").click();

  await clickTool(page, "mapMove");
  await page.evaluate(() => document.getElementById("histToggle").click());
  await visibility(toggle(page), false);
  await visibility(geom(page), false);
  const before = await state(page);
  const start = await camera(page);
  const p = await point(page);
  await drag(page, p.x, p.y, 60, 35);
  assert.deepEqual(await state(page), before);
  assert.notDeepEqual(await camera(page), start);
  await page.evaluate(() => document.getElementById("histExit").click());
  await visibility(toggle(page), true);
  assert.equal(await currentTool(page), "move");
  assert.deepEqual(await state(page), before);
});

test("touch at 320px and Spanish labels keep navigation, lens selection and attribution reachable", async (t) => {
  const page = await open(t, { width: 320, height: 640, touch: true, lang: "es" });
  await page.locator("#modeCompareButton").tap();
  const closedToggle = await toggle(page).boundingBox();
  const closedPanel = await page.locator("#analysisPanel").boundingBox();
  assert.ok(closedToggle.y + closedToggle.height <= closedPanel.y, "the entire 44px launcher clears the docked panel");
  await geom(page).tap();
  assert.equal(await lens(page, "A").textContent(), "Lente A");
  await lens(page, "A").tap();
  assert.equal((await state(page)).activeLens, "A");
  const geometryBox = await page.locator("#spatialToolbar").boundingBox();
  const radiusBox = await page.locator("#radiusSlider").boundingBox();
  assert.ok(radiusBox.y + radiusBox.height <= geometryBox.y + geometryBox.height, "the radius fits below the two segments");
  assert.ok(await page.locator("#spatialToolbar").evaluate((el) => el.scrollHeight - el.clientHeight <= 1));
  await toggle(page).tap();
  assert.equal(await toggle(page).getAttribute("aria-label"), "Herramientas del mapa · Mover lente activa");
  assert.equal(await page.locator("#mapPan").textContent(), "Desplazar");
  const boxes = await page.evaluate(() => {
    const box = (el) => {
      const { x, y, right, bottom, height } = el.getBoundingClientRect();
      return { x, y, right, bottom, height };
    };
    return {
      nav: box(document.getElementById("mapNavigation")),
      toggle: box(document.getElementById("mapNavigationToggle")),
      zoom: box(document.querySelector("#map .leaflet-control-zoom")),
      credits: box(document.querySelector("#map .leaflet-control-attribution")),
      panel: box(document.getElementById("analysisPanel")),
      tool: box(document.getElementById("mapPan")),
    };
  });
  assert.ok(boxes.nav.x >= 0 && boxes.nav.right <= 320);
  assert.ok(boxes.toggle.height >= 44 && boxes.tool.height >= 44);
  for (const key of ["toggle", "zoom", "credits", "panel"]) {
    const a = boxes.nav;
    const b = boxes[key];
    assert.ok(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y, JSON.stringify(boxes));
  }
  await page.locator("#mapPan").tap();
  assert.equal(await currentTool(page), "pan");
  const before = await state(page);
  await nav(page).locator('[data-map-fit="both"]').tap();
  assert.deepEqual(await state(page), before);

  await toggle(page).tap();
  await page.locator("#mapMove").tap();
  await visibility(nav(page), false);
  const target = await point(page);
  assert.ok(target, "a touchable point is available on the map");
  await page.touchscreen.tap(target.x, target.y);
  const placed = await state(page);
  assert.notDeepEqual(placed.lensA, before.lensA);
  assert.deepEqual(placed.lensB, before.lensB);
  assert.equal(placed.lensA.radiusM, before.lensA.radiusM);
  assert.equal(await currentTool(page), "move");
});

const capture = process.env.MAP_NAV_CAPTURE_DIR;
if (capture) test("capture desktop and phone before/after, with wall-clock timings", async (t) => {
  const baseline = await serve(path.resolve(process.env.MAP_NAV_BASELINE));
  await mkdir(capture, { recursive: true });
  const timings = {};
  for (const [phase, url] of [["before", baseline], ["after", base]]) {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 640, touch: true, lang: "es" }]) {
      const page = await open(t, { ...viewport, url });
      await page.screenshot({ path: path.join(capture, `${phase}-${viewport.width}-default.jpg`), type: "jpeg", quality: 87, animations: "disabled" });
      await page.locator("#modeCompareButton").click();
      await geom(page).click();
      if (process.env.MAP_NAV_REAL_TILES) {
        await page.locator("#map .leaflet-tile-loaded").first().waitFor({ state: "visible", timeout: 8000 });
      }
      await page.screenshot({ path: path.join(capture, `${phase}-${viewport.width}-geometry.jpg`), type: "jpeg", quality: 87, animations: "disabled" });
      if (phase === "after") {
        await toggle(page).click();
        await page.screenshot({ path: path.join(capture, `${phase}-${viewport.width}-navigation.jpg`), type: "jpeg", quality: 87, animations: "disabled" });
      }
      if (viewport.touch) {
        await page.context().close();
        continue;
      }
      if (phase === "after") await geom(page).click();
      timings[phase] = await page.evaluate(() => {
        const sample = (run) => {
          run();
          return Array.from({ length: 16 }, () => {
            const start = performance.now();
            run();
            return Math.round((performance.now() - start) * 100) / 100;
          });
        };
        return {
          selectPairMs: sample(() => {
            for (const side of ["A", "B"]) (document.querySelector(`[data-geometry-lens="${side}"]`) ?? document.getElementById(`lens${side}Button`)).click();
          }),
          zoomPairMs: sample(() => {
            map.setZoom(15, { animate: false });
            map.setZoom(14, { animate: false });
          }),
        };
      });
      await page.context().close();
    }
  }
  await writeFile(path.join(capture, "timings.json"), JSON.stringify(timings, null, 2) + "\n");
});
