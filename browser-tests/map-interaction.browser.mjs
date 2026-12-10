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
  await page.locator(`#${id}`).click();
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
  assert.equal(await currentTool(page), "explore");
});

test("Pan, zoom and fit leave readings fixed; explicit move validates and commits only the active circle", async (t) => {
  const page = await open(t);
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
  await page.waitForFunction(() => document.getElementById("map").dataset.mapTool === "explore");
  const moved = await state(page);
  assert.deepEqual(moved.lensA, original.lensA);
  assert.notDeepEqual(moved.lensB, original.lensB);
  assert.equal(moved.lensB.radiusM, original.lensB.radiusM);
  assert.deepEqual(await camera(page), beforeMove);
  assert.equal(await focus(page), "mapNavigationToggle");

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

  await fit(page, "B");
  await clickTool(page, "mapMove");
  const marker = await page.locator("#map .leaflet-marker-draggable:has(.marker-b)").boundingBox();
  assert.ok(marker, "only the active centre is a draggable handle");
  assert.equal(await page.locator("#map .leaflet-marker-draggable:has(.marker-a)").count(), 0);
  const handle = { x: marker.x + marker.width / 2, y: marker.y + marker.height / 2 };
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x - 55, handle.y + 25, { steps: 8 });
  assert.deepEqual(await state(page), moved, "a provisional drag still reads the committed centre");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  assert.deepEqual(await state(page), moved, "an interrupted drag restores the centre");
  assert.equal(await currentTool(page), "move");
  await drag(page, handle.x, handle.y, -55, 25);
  const dragged = await state(page);
  assert.deepEqual(dragged.lensA, moved.lensA);
  assert.notDeepEqual(dragged.lensB, moved.lensB);
  assert.equal(await currentTool(page), "explore");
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
  assert.match(await page.locator("#mapMove").getAttribute("title"), /vertices/);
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
  assert.equal(await currentTool(page), "explore");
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
  assert.equal(await toggle(page).getAttribute("aria-label"), "Herramientas del mapa");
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
});

const capture = process.env.MAP_NAV_CAPTURE_DIR;
if (capture) test("capture desktop and phone before/after, with wall-clock timings", async (t) => {
  const baseline = await serve(path.resolve(process.env.MAP_NAV_BASELINE));
  await mkdir(capture, { recursive: true });
  const timings = {};
  for (const [phase, url] of [["before", baseline], ["after", base]]) {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 640, touch: true, lang: "es" }]) {
      const page = await open(t, { ...viewport, url });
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
