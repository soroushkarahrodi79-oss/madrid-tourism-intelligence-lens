// App wiring: Leaflet map, lens markers, UI event handlers. Pure stats logic
// lives in lens.js / evidence.js; this file only renders their output.

const LAYER_COLOR = {
  museum: "#9d72ff",
  info: "#c79cff",
  stay: "#3da8ff",
  bike: "#54e2b5",
  rail: "#ffd166",
  pedestrian: "#ff7aa2",
  park: "#70dea4",
  licence: "#c0794f",
};
const LAYER_LABEL = {
  museum: "Museums",
  info: "Tourist info",
  stay: "Hotels & stays",
  bike: "BiciMAD",
  rail: "Metro & Cercanías",
  pedestrian: "Observed pedestrian activity",
  park: "Principal parks",
};
const DENSE_LAYER_TYPES = new Set(["stay", "bike"]);

// Left-rail legend dots take their silhouette from the same table as the map
// markers (js/marker-shapes.js), so the two cannot drift (#152).
Object.keys(OPERATIONAL_MARKER_SHAPES).forEach((type) => {
  const dot = document.querySelector(`.layer-left > .dot-${type}`);
  if (!dot) return;
  dot.classList.add("dot-shaped");
  dot.style.clipPath = markerShapeClipPath(type);
  dot.dataset.markerShape = OPERATIONAL_MARKER_SHAPES[type].name;
});

// Dynamic import resolves against this script, so the administrative-context
// modules load identically however the page is served. They are ES modules
// (shared with `node --test`), while the rest of the app is classic scripts.
const MODULE_BASE = (document.currentScript && document.currentScript.src) || window.location.href;
const AREA_ASSET_VERSION = "20261029-m3-dossier-v1";
// Resources changed after AREA_ASSET_VERSION was cut are versioned independently of it
// (AREA_ASSET_VERSION is also the K11 snapshot id and must not move): the app script,
// the stylesheet, the origin context module, the Area Profile module, the shell
// scripts (scope-rail, shell-copy, legacy-copy) and the source registry all carry ONE
// release version, so a browser can never combine a new app.js with an old registry,
// dictionary or Area Profile module. tests/domestic_origin_dynamics_ui.test.mjs pins
// that they stay equal.
const ORIGIN_CONTEXT_MODULE_VERSION = "20261211-default-lens-move-v1";
const AREA_PROFILE_MODULE_VERSION = "20261211-default-lens-move-v1";
const REGISTRY_ASSET_VERSION = "20261211-default-lens-move-v1";
const moduleUrl = (name, version = AREA_ASSET_VERSION) => new URL(`${name}?v=${version}`, MODULE_BASE).href;

// K11 (#73): the evidence-snapshot identity carried in a shared link, so a reader
// is warned when the committed artifacts behind the workspace have moved since the
// link was made. The full restore runs later, in stages (see the K11 block at the
// end of this file); this only reads the language up front so the i18n layer
// initialises in the right language with no restore flash.
const K11_SNAPSHOT_ID = AREA_ASSET_VERSION;
// Capture the ORIGINAL shared query ONCE, before any replaceState commit can
// rewrite the address bar to the canonical form. Every restore phase parses this
// frozen string, never the live window.location.search — otherwise phase 1's own
// commit (and the boot loads after it) would erase the ámbito/baseline dimensions
// before phase 2 reads them.
const K11_ORIGINAL_SEARCH = (() => { try { return window.location.search; } catch (error) { return ""; } })();
// Discover can hand a visitor to the workspace with a language-only URL.
// This is NOT a versioned shared reading: do not try to restore evidence
// dimensions, and never let a plain lang= parameter override K11's v= state.
// Set both the document and its control before shell/i18n initialization so
// the first rendered interface uses the intended language without a flash.
if (!/[?&]v=/.test(K11_ORIGINAL_SEARCH)) {
  try {
    const entryLanguage = new URLSearchParams(K11_ORIGINAL_SEARCH).get("lang");
    if (entryLanguage === "es" || entryLanguage === "en") {
      document.documentElement.lang = entryLanguage;
      document.getElementById("languageSelect").value = entryLanguage;
    }
  } catch (error) {
    // Malformed language-only navigation keeps the default document language.
  }
}
// K11 (#73) runtime state — declared HERE, before the map and the renderers, so
// the per-surface export captures in those renderers can write to it during the
// very first render without a temporal-dead-zone error. Its user functions live
// in the K11 block at the end of the file (hoisted function declarations).
const k11 = { suppress: false, scheduled: false, refused: false, restored: false, geometryIssues: [] };
let k11CopyInitialized = false;
let k11InitialRestore = null;
try {
  if (typeof parseEvidenceState === "function" && /[?&]v=/.test(K11_ORIGINAL_SEARCH)) {
    k11InitialRestore = parseEvidenceState(K11_ORIGINAL_SEARCH, { snapshotId: K11_SNAPSHOT_ID });
    const initialLanguage = k11InitialRestore && k11InitialRestore.state && k11InitialRestore.state.language;
    if (initialLanguage) {
      document.documentElement.setAttribute("lang", initialLanguage);
      // The document and native selector are both initialised before the first
      // shell render; a versioned K11 link has precedence over plain lang=.
      const select = document.getElementById("languageSelect");
      if (select) select.value = initialLanguage;
    }
  }
} catch (error) {
  k11InitialRestore = null;
}

const INITIAL_MAP_VIEW = { centre: [40.415, -3.692], zoom: 14 };
const map = L.map("map", { zoomControl: true, preferCanvas: true }).setView(INITIAL_MAP_VIEW.centre, INITIAL_MAP_VIEW.zoom);
// Keep the legally required OSM/tile-provider credits visible; remove only
// Leaflet’s optional promotional prefix so attribution fits narrow screens.
map.attributionControl.setPrefix(false);

// Administrative reference geometry sits UNDER the POI markers: it is context
// for reading the map, never a data layer competing with the evidence on it.
map.createPane("adminPane");
map.getPane("adminPane").style.zIndex = "350";
map.getPane("adminPane").style.pointerEvents = "none";

// The thematic administrative fill sits above reference outlines but below the
// active-area and Lens panes. It is the only interactive polygon surface.
map.createPane("hospitalityPane");
map.getPane("hospitalityPane").style.zIndex = "365";

// The containing planning ámbito (K6, #68) has its own pane above the
// administrative reference lattice and below the thematic administrative fill,
// so the ámbito and the barrio stay visibly different geometries. Its hue is the
// reserved neutral planning family — never a Lens identity colour — and it never
// encodes a phase, an order or a judgement.
map.createPane("planningPane");
map.getPane("planningPane").style.zIndex = "360";
map.getPane("planningPane").style.pointerEvents = "none";
const PLANNING_STROKE = "#aeb8c4"; // --planning-neutral

// An explicitly selected explorer geometry is visually distinct from the
// dashed containing ámbito and the Lens circle. Only one polygon is drawn.
map.createPane("planningExplorerPane");
map.getPane("planningExplorerPane").style.zIndex = "457";
map.getPane("planningExplorerPane").style.pointerEvents = "none";

// Granted urban licences (K9, #71) render on their own canvas pane, above the
// administrative fill and below the active-area and Lens panes, so the licence
// points stay visibly separate from the Lens A/B identities and the ámbito
// polygon. Their hue is a reserved administrative neutral — never a Lens colour
// and never a phase/order/judgement encoding. The pane keeps pointer events so a
// point can be clicked for its granted-only popup.
map.createPane("licencePane");
// Above the default overlay pane (z 400, where the preferCanvas POI markers
// render) so the licence points receive clicks for their granted-only popup —
// a lower pane's canvas would sit under the POI canvas, which would swallow the
// click. Still below the active-area, Lens and halo panes.
map.getPane("licencePane").style.zIndex = "410";
const LICENCE_STROKE = "#c0794f"; // --licence-neutral
// The licence points are 3.5px canvas circles; their geometric clickable area
// (radius + weight/2 ≈ 4px) is far below any usable target, so a reader has to
// pixel-hunt to open a record's granted-only popup and usually hits empty map,
// which moves the Lens instead. Leaflet's _clickTolerance adds the renderer's
// `tolerance` on top of the geometry, so this extends the clickable area to
// ≈10px radius (≈20px diameter) WITHOUT enlarging the drawn point or changing
// identity/provenance. A direct or near hit opens the popup (Leaflet stops that
// click); a click beyond the tolerance still falls through to the map and moves
// the active Lens, so background click-to-move is preserved.
//
// But the help is GATED BY ZOOM. At city-overview zoom the ~11k points are a
// dense cloud (measured: in the densest central area even the bare 4px target
// already captures the majority of clicks), so a wide tolerance there would
// swallow the clicks used to pan/reposition the Lens and could open a
// neighbouring record instead of the one aimed at. Individual inspection only
// happens zoomed in, where points are sparse. So the tolerance applies at the
// default zoom and closer, and drops to 0 when zoomed further out — restoring
// baseline navigation at overview while keeping selection easy where it is used.
const LICENCE_CLICK_TOLERANCE = 6;
const LICENCE_TOLERANCE_MIN_ZOOM = 14; // the map's initial zoom; closer keeps the tolerance, further out drops it to 0
const licenceToleranceForZoom = (zoom) => (zoom >= LICENCE_TOLERANCE_MIN_ZOOM ? LICENCE_CLICK_TOLERANCE : 0);

// The area containing a lens centre is the one administrative shape that has to
// stay readable, so it sits just below the lens itself — visible over the POIs,
// still subordinate to the circle.
map.createPane("adminActivePane");
map.getPane("adminActivePane").style.zIndex = "455";
map.getPane("adminActivePane").style.pointerEvents = "none";
map.getPane("adminActivePane").classList.add("admin-active-pane");

// Keep lens boundaries above vector POIs but below draggable lens handles and cluster markers.
map.createPane("lensPane");
map.getPane("lensPane").style.zIndex = "460";
map.getPane("lensPane").style.pointerEvents = "none";
map.createPane("haloPane");
map.getPane("haloPane").style.zIndex = "470";
map.getPane("haloPane").style.pointerEvents = "none";

const cartoBasemapKey = window.RUNTIME_CONFIG?.CARTO_BASEMAP_KEY || "";
let activeBasemap = null;
let activeBasemapName = "light";
// PNOA reference imagery (opt-in). Never an input to any count, indicator or URL.
let pnoaLayer = null;
let lensStyleController = null;
let adminStyleController = null;
let hospitalityStyleController = null;
let polygonStyleController = null;

// [K12-R1 TEST-ONLY — issue #97] Bounded Leaflet pan optimizations, gated to a
// loopback/private-LAN host AND an explicit ?k12opt= flag, so they are ABSENT in
// normal use and on the public deployment. Each flag is A/B-measured on Intel UHD
// 620 by research/ac_p0_12/auto_compare.mjs BEFORE any becomes a production default.
// It changes no scientific geometry, data visibility, accessibility or evidence
// semantics — only tile fetch/placement timing and tile pixel resolution.
const k12PanOpts = (() => {
  try {
    if (!isLoopbackOrPrivateLanHost(window.location.hostname)) return new Set();
    const q = new URLSearchParams(window.location.search).get("k12opt") || "";
    return new Set(q.split(",").map((s) => s.trim()).filter(Boolean));
  } catch (e) { return new Set(); }
})();
// `idle`: defer raster tile fetch/placement until the pan/zoom settles (Leaflet
// updateWhenIdle/updateWhenZooming) — fewer mid-pan tile DOM ops, no visual loss
// once settled.
function k12TileOptions(opts) {
  const o = { ...opts };
  if (k12PanOpts.has("idle")) { o.updateWhenIdle = true; o.updateWhenZooming = false; }
  return o;
}
// `noretina`: request 1× instead of 2× CARTO tiles at HiDPI — ~¼ the basemap pixels
// to composite (explicit visual-quality trade-off; only affects keyed CARTO tiles).
function k12CartoRetina() { return k12PanOpts.has("noretina") ? "" : "{r}"; }

function createOsmBasemap() {
  return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", k12TileOptions({
    maxZoom: 19,
    // Fallback only: a desaturated class keeps data layers readable over OSM's colours.
    className: "tiles-osm-soft",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }));
}

let cartoKeyWarned = false;
function createCartoBasemap(style) {
  if (!cartoBasemapKey) {
    if (!cartoKeyWarned) {
      cartoKeyWarned = true;
      console.warn("[basemap] CARTO_BASEMAP_KEY is not configured; serving OpenStreetMap tiles instead of CARTO.");
    }
    return createOsmBasemap();
  }
  const url =
    `https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}${k12CartoRetina()}.png` +
    `?key=${encodeURIComponent(cartoBasemapKey)}`;
  return L.tileLayer(url, k12TileOptions({
    maxZoom: 20,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
  }));
}

function createSatelliteBasemap() {
  const imagery = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    k12TileOptions({
      maxZoom: 19,
      zIndex: 200,
      attribution:
        'Tiles &copy; Esri — Sources: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    })
  );

  const transportation = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
    k12TileOptions({
      maxZoom: 19,
      zIndex: 300,
    })
  );

  const labels = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
    k12TileOptions({
      maxZoom: 19,
      zIndex: 310,
    })
  );

  const hybrid = L.layerGroup([imagery, transportation, labels]);

  // Only a failure of the imagery base should trigger the global OSM fallback.
  // Reference overlays can fail independently without blanking the imagery.
  imagery.on("tileerror", (event) => hybrid.fire("tileerror", event));

  return hybrid;
}

// The selector names the provider actually serving tiles. [requested, OSM-fallback]
// labels; the effective provider is also exposed as data-effective-provider
// (carto | esri | osm) and, for OSM, data-fallback-reason (missing-key | tile-error).
const BASEMAP_LABELS = {
  light: ["Light · CARTO Positron", "Light · OpenStreetMap standard (CARTO unavailable)"],
  satellite: ["Satellite + labels · Esri", "Satellite · OpenStreetMap (Esri unavailable)"],
  dark: ["Dark · CARTO Dark Matter", "Dark unavailable · OpenStreetMap standard (light)"],
};
function reportEffectiveBasemap(provider, reason, fallbackNames) {
  const select = document.getElementById("basemapSelect");
  select.dataset.effectiveProvider = provider;
  if (reason) select.dataset.fallbackReason = reason;
  else delete select.dataset.fallbackReason;
  for (const [value, [own, osm]] of Object.entries(BASEMAP_LABELS)) {
    const text = fallbackNames.includes(value) ? osm : own;
    const option = select.querySelector(`option[value="${value}"]`);
    if (option && option.textContent !== text) option.textContent = text;
  }
}

function setBasemap(name) {
  const requested = ["light", "satellite", "dark"].includes(name) ? name : "light";
  if (activeBasemap && map.hasLayer(activeBasemap)) map.removeLayer(activeBasemap);

  const next =
    requested === "satellite"
      ? createSatelliteBasemap()
      : requested === "dark"
        ? createCartoBasemap("dark_all")
        : createCartoBasemap("light_all");

  activeBasemap = next;
  activeBasemapName = requested;
  // Without a key the CARTO options are OSM whichever basemap is selected.
  const keyless = !cartoBasemapKey;
  const provider = requested === "satellite" ? "esri" : keyless ? "osm" : "carto";
  reportEffectiveBasemap(provider, provider === "osm" ? "missing-key" : null, keyless ? ["light", "dark"] : []);
  if (lensStyleController) lensStyleController(requested);
  if (adminStyleController) adminStyleController(requested);
  if (hospitalityStyleController) hospitalityStyleController(requested);
  if (polygonStyleController) polygonStyleController();

  let fellBack = false;
  next.on("tileerror", () => {
    if (provider === "osm" || fellBack || activeBasemap !== next) return;
    fellBack = true;
    if (map.hasLayer(next)) map.removeLayer(next);
    activeBasemap = createOsmBasemap().addTo(map);
    reportEffectiveBasemap("osm", "tile-error", [requested]);
  });

  next.addTo(map);
}

setBasemap("light");

// ---- PNOA aerial imagery: OPT-IN reference overlay, not data ----------------
// Official national-mapping-institute WMS (https://www.ign.es/wms-inspire/pnoa-ma, layer
// OI.OrthoimageCoverage, EPSG:3857, CC BY 4.0 scne.es, CORS *). It is drawn in
// its own pane above the basemap and below every data layer, is opaque, and is
// never read by a count, indicator, Lens result, export or the canonical URL.
// Catastro WMS is deliberately NOT offered: its terms prohibit tiled requests.
// Over imagery the data layers use the satellite palette, as for the Esri basemap.
map.createPane("pnoaPane");
map.getPane("pnoaPane").style.zIndex = "250";
map.getPane("pnoaPane").style.pointerEvents = "none";
let pnoaState = "off"; // off | loading | on | partial | error
// True only while at least one PNOA tile is actually on screen. The satellite
// palette follows this, not the layer's existence: if every tile fails the
// basemap is what the reader sees, so the data layers must match it.
let pnoaShowing = false;

function stylePaletteName(name) {
  return pnoaLayer && pnoaShowing ? "satellite" : name;
}

function renderPnoaStatus() {
  const status = document.getElementById("pnoaStatus");
  if (!status) return;
  status.dataset.state = pnoaState;
  status.textContent = shellT(`pnoa.${pnoaState}`);
}

function setPnoaState(state) {
  pnoaState = state;
  renderPnoaStatus();
}

function applyDataStyles() {
  if (lensStyleController) lensStyleController(activeBasemapName);
  if (adminStyleController) adminStyleController(activeBasemapName);
  if (hospitalityStyleController) hospitalityStyleController(activeBasemapName);
  if (polygonStyleController) polygonStyleController();
}

function setPnoa(enabled) {
  if (pnoaLayer) { map.removeLayer(pnoaLayer); pnoaLayer = null; }
  pnoaShowing = false;
  if (!enabled) { setPnoaState("off"); applyDataStyles(); return; }
  const layer = L.tileLayer.wms("https://www.ign.es/wms-inspire/pnoa-ma", {
    layers: "OI.OrthoimageCoverage",
    format: "image/jpeg",
    version: "1.3.0",
    pane: "pnoaPane",
    maxZoom: 19,
    attribution:
      'PNOA cedido por &copy; <a href="https://www.ign.es">Instituto Geogr&aacute;fico Nacional de Espa&ntilde;a</a> &middot; <a href="https://www.scne.es">CC BY 4.0 scne.es</a>',
  });
  let failed = 0;
  // "loading" keeps the current palette so pan/zoom does not flicker it.
  layer.on("loading", () => { failed = 0; setPnoaState("loading"); });
  layer.on("tileerror", () => { failed += 1; });
  layer.on("load", () => {
    if (pnoaLayer !== layer) return;
    // Tiles on screen, not tiles fetched this cycle: after a pan the earlier ones still show.
    const shown = layer.getContainer().querySelectorAll("img.leaflet-tile-loaded").length;
    const showing = shown > 0;
    setPnoaState(failed === 0 && showing ? "on" : !showing ? "error" : "partial");
    if (showing !== pnoaShowing) { pnoaShowing = showing; applyDataStyles(); }
  });
  pnoaLayer = layer.addTo(map);
  setPnoaState("loading");
}

document.getElementById("pnoaToggle").onchange = (e) => setPnoa(e.target.checked);

// ---- Historical orthophoto comparison: OPT-IN, reference only ----------------
// Two official orthoimages from the national mapping institute's historical WMS, chosen
// independently for each side from the verified coverages in js/historical-url.js
// (HIST_COVERAGES: 1956-57 to 2023; 2006 left and 2023 right by default), revealed by one
// divider over this same Leaflet map. It is a visual aid, not
// evidence: no count, indicator, export or canonical URL reads it, and it is not
// a Lens A/B comparison. While active, every contemporary pane is hidden by CSS
// (nothing is removed or recomputed, so selections survive) and the PNOA
// overlay above is paused; leaving restores both and the previous map view.
const HIST_WMS = "https://www.ign.es/wms/pnoa-historico";
const HIST_PILOT = { centre: [40.3925, -3.699], zoom: 17 }; // Madrid Río / Matadero
// A date change waits this long before requesting tiles, so stepping quickly through dates
// requests only the date the reader stops on (the previous side's tiles are dropped at once).
const HIST_SWAP_DELAY = 180;
let histDrag = null; // active divider drag, if any
// `pair` is the reader's choice and outlives one comparison session (never persisted).
const histCompare = { active: false, fraction: 0.5, layers: {}, state: { left: "idle", right: "idle" }, saved: null, returnView: null, pair: { ...HIST_DEFAULT_PAIR }, swapTimers: {}, entryFocus: null, entryProblem: null };
// Gate 3 playback (see "load-aware temporal playback" below). `side` moves through the dates,
// the other side is the fixed reference. Never persisted and never part of a link.
const HIST_PLAY_DWELLS = [1000, 2000, 4000, 8000];
const histPlay = { playing: false, side: "right", dwell: 2000, includeCity: false, phase: "stopped", target: null, staged: null, timer: null, dwellAt: 0, remaining: 0, waitAt: 0, waitTimer: null, halted: null };
const histCov = (side) => histCoverage(histCompare.pair[side]);
const histOther = (side) => (side === "left" ? "right" : "left");
function histResText(cov) {
  return `${cov.res_m.toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;
}
// Copy that names the pair: {a} = left label, {b} = right label (each token used once).
function histT(key, extra = {}) {
  return shellTemplate(key, { a: histCov("left").label, b: histCov("right").label, ...extra });
}
map.createPane("histLeftPane");
map.createPane("histRightPane");
for (const [name, z] of [["histLeftPane", "255"], ["histRightPane", "256"]]) {
  map.getPane(name).style.zIndex = z;
  map.getPane(name).style.pointerEvents = "none";
}

function renderHistStatus() {
  const status = document.getElementById("histStatus");
  if (!status) return;
  const { left, right } = histCompare.state;
  const states = [left, right];
  let aggregate = "on";
  if (!histCompare.active) aggregate = "off";
  else if (states.some((v) => v === "idle" || v === "loading")) aggregate = "loading";
  else if (states.includes("error") || states.includes("nocover")) aggregate = "error";
  else if (states.includes("partial") || states.includes("edge")) aggregate = "partial";
  status.dataset.state = aggregate;
  if (aggregate === "error" || aggregate === "partial") {
    status.textContent = ["left", "right"]
      .filter((side) => HIST_PROBLEM_STATES.includes(histCompare.state[side]))
      .map((side) => histT(`hist.${side}.${histCompare.state[side]}`))
      .join(" ");
  } else {
    status.textContent = histT(`hist.${aggregate}`);
  }
  // A year with no imagery here is stated, and the guided example is offered; nothing is faked.
  if (aggregate === "error") status.textContent += ` ${shellT("hist.coverage.try")}`;
  // The switch's own hint states the effective state, never a stale "Off".
  const hint = document.getElementById("histHint");
  // A coverage gap (blank tiles) is not a load failure: it gets its own hint, without a retry.
  const coverageOnly = (aggregate === "error" && !states.includes("error")) || (aggregate === "partial" && !states.includes("partial"));
  const hintKey = aggregate === "off" ? "hist.hint" : coverageOnly ? `hist.hint.${aggregate === "error" ? "nocover" : "edge"}` : `hist.hint.${aggregate}`;
  if (hint) hint.textContent = histT(hintKey);
  // Per-year indicators: one row in the bar, one tag beside each year label.
  for (const side of ["left", "right"]) {
    const state = histCompare.active ? histCompare.state[side] : "idle";
    const key = state === "ok" ? "ok" : state === "idle" ? "loading" : state;
    const label = shellT(`hist.year.${key}`);
    const row = document.querySelector(`.hist-years li[data-side="${side}"]`);
    if (row) {
      row.dataset.state = state;
      const name = row.querySelector(".hist-year-name");
      name.textContent = histCov(side).label;
      name.setAttribute("aria-label", shellTemplate(`hist.pick.open.${side}`, { x: histCov(side).label }));
      row.querySelector(".hist-year-state").textContent = label;
      // Retrying cannot create imagery outside a coverage, so it is offered for load failures only.
      row.querySelector(".hist-retry").hidden = !(state === "error" || state === "partial");
    }
    const tag = document.querySelector(`#histDivider .hist-side[data-side="${side}"]`);
    if (tag) {
      tag.dataset.state = state;
      tag.querySelector("b").textContent = histCov(side).label;
      tag.querySelector("small").textContent = state === "ok" || state === "idle" ? "" : label;
    }
  }
  renderHistChip();
}

// The handle sits at mid-height unless another control (attribution, comparison bar,
// zoom) would cover it there; then it moves to the nearest free height so it can
// always be reached. Not recomputed mid-drag, so it never slides under a finger.
function positionHistGrip() {
  const divider = document.getElementById("histDivider");
  if (!divider || !histCompare.active || histDrag) return;
  const box = map.getContainer().getBoundingClientRect();
  const x = box.left + box.width * histCompare.fraction;
  const blockers = [map.getContainer().querySelector(".leaflet-control-attribution"), map.getContainer().querySelector(".leaflet-control-zoom"), document.getElementById("histCompareBar")]
    .filter(Boolean).map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height);
  const free = (y) => !blockers.some((r) => x + 24 > r.left && x - 24 < r.right && y + 78 > r.top && y - 26 < r.bottom);
  const at = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].find((f) => free(box.top + box.height * f)) ?? 0.5;
  divider.style.setProperty("--hist-grip-y", `${at * 100}%`);
}

function setHistFraction(fraction) {
  histCompare.fraction = Math.min(1, Math.max(0, fraction));
  renderHistSlider();
  updateHistClip();
}

function renderHistSlider() {
  const divider = document.getElementById("histDivider");
  const pct = Math.round(histCompare.fraction * 100);
  if (divider) {
    divider.style.left = `${pct}%`;
    divider.setAttribute("aria-valuenow", String(pct));
    divider.setAttribute("aria-label", histT("hist.sliderLabel"));
    divider.setAttribute("aria-valuetext", histT("hist.sliderValue", { left: pct, right: 100 - pct }));
    // A label only shows while its side of the map is wide enough to hold it.
    const width = map.getSize().x;
    divider.dataset.leftHidden = String(width * histCompare.fraction < 84);
    divider.dataset.rightHidden = String(width * (1 - histCompare.fraction) < 84);
    positionHistGrip();
  }
  for (const button of document.querySelectorAll("[data-hist-fraction]")) {
    button.setAttribute("aria-pressed", String(Math.abs(Number(button.dataset.histFraction) - histCompare.fraction) < 0.005));
    const side = { 1: "left", 0: "right" }[button.dataset.histFraction];
    if (side) {
      button.textContent = histCov(side).label;
      button.setAttribute("aria-label", histT(side === "left" ? "hist.presetLeft" : "hist.presetRight"));
    }
  }
  renderHistChip();
}

// Each pane is clipped in layer-pixel space, so the two images stay on the
// same map and share one pan/zoom; only the visible half of each differs.
function updateHistClip() {
  if (!histCompare.active) return;
  const size = map.getSize();
  const nw = map.containerPointToLayerPoint([0, 0]);
  const x = nw.x + size.x * histCompare.fraction;
  const poly = (x0, x1) => `polygon(${x0}px ${nw.y}px, ${x1}px ${nw.y}px, ${x1}px ${nw.y + size.y}px, ${x0}px ${nw.y + size.y}px)`;
  map.getPane("histLeftPane").style.clipPath = poly(nw.x, x);
  map.getPane("histRightPane").style.clipPath = poly(x, nw.x + size.x);
}

// Keep the bar clear of the Leaflet attribution when that control sits at the
// bottom (desktop); on phones it is at the top and nothing needs to move.
function positionHistBar() {
  const bar = document.getElementById("histCompareBar");
  const attribution = map.getContainer().querySelector(".leaflet-control-attribution");
  if (!bar || !attribution) return;
  const r = attribution.getBoundingClientRect();
  const attributionAtBottom = r.top > window.innerHeight / 2;
  bar.style.setProperty("--hist-bar-lift", attributionAtBottom ? `${Math.ceil(window.innerHeight - r.top)}px` : "0px");
  // With the attribution at the top (phones) the sheet is capped so it never covers it.
  if (attributionAtBottom || !r.height) bar.style.removeProperty("--hist-bar-cap");
  else bar.style.setProperty("--hist-bar-cap", `${Math.max(180, Math.floor(window.innerHeight - r.bottom - 24))}px`);
  positionHistGrip();
}

// ---- #219 Floating controller: PRESENTATION ONLY ----------------------------------
// Where the controller sits, whether it is expanded, minimised or hidden, and whether
// its menu or info panel are open never read or write histCompare (divider, layers,
// share state), and nothing here reaches a link, session or export. Only the
// expanded/minimised choice and a desktop position are remembered; "hidden" is never
// persisted, so reopening the comparison always shows the controller.
const HIST_UI_KEY = "lens.histController.v1";
const HIST_UI_MARGIN = 8;
const histUi = { mode: "expanded", shown: "expanded", pos: null, drag: null };
// The dates panel opens from either year label in the header; histUi.datesSide records
// which one, so Escape returns focus there.
const HIST_PANELS = { menu: { panel: "histMenu", button: "histMenuBtn" }, info: { panel: "histInfo", button: "histInfoBtn" }, dates: { panel: "histDates" }, play: { panel: "histPlay", button: "histPlayBtn" } };
const histPanelButtons = (key) => (key === "dates" ? [...document.querySelectorAll("[data-hist-dates]")] : [document.getElementById(HIST_PANELS[key].button)]);
const histBarEl = () => document.getElementById("histCompareBar");
const histDesktop = () => window.matchMedia("(min-width: 851px)").matches;

function histUiLoad() {
  histUi.mode = histUi.shown = "expanded";
  histUi.pos = null;
  try {
    const saved = JSON.parse(localStorage.getItem(HIST_UI_KEY) || "null");
    if (saved?.mode === "collapsed") histUi.mode = histUi.shown = "collapsed";
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) histUi.pos = { x: saved.x, y: saved.y };
  } catch (_) {
    // Presentation preferences are optional; the default placement applies.
  }
}

function histUiSave() {
  try {
    localStorage.setItem(HIST_UI_KEY, JSON.stringify({ mode: histUi.shown, ...(histUi.pos || {}) }));
  } catch (_) {
    // Storage can be unavailable in privacy-restricted contexts.
  }
}

// Keep the whole card inside the viewport, below the page header.
function histClampPos(pos, bar) {
  const header = document.querySelector(".map-header");
  const top = Math.max(HIST_UI_MARGIN, header ? Math.ceil(header.getBoundingClientRect().bottom) + HIST_UI_MARGIN : 0);
  const maxX = Math.max(HIST_UI_MARGIN, window.innerWidth - bar.offsetWidth - HIST_UI_MARGIN);
  const x = Math.round(Math.min(maxX, Math.max(HIST_UI_MARGIN, pos.x)));
  let maxY = Math.max(top, window.innerHeight - bar.offsetHeight - HIST_UI_MARGIN);
  // The required map attribution stays readable: the card may sit beside it, never over it.
  const attribution = map.getContainer().querySelector(".leaflet-control-attribution")?.getBoundingClientRect();
  if (attribution?.height && attribution.top > window.innerHeight / 2 && x < attribution.right && x + bar.offsetWidth > attribution.left) {
    maxY = Math.max(top, Math.min(maxY, Math.floor(attribution.top - bar.offsetHeight - HIST_UI_MARGIN)));
  }
  return { x, y: Math.round(Math.min(maxY, Math.max(top, pos.y))) };
}

function renderHistChip() {
  const chip = document.getElementById("histChip");
  const status = document.getElementById("histStatus");
  if (!chip || !status) return;
  const pct = Math.round(histCompare.fraction * 100);
  const aggregate = status.dataset.state;
  chip.textContent = histPlay.playing ? `▶ ${histCov(histPlay.side).label}`
    : aggregate === "loading" ? shellT("hist.year.loading")
    : aggregate === "error" || aggregate === "partial" ? shellT(`hist.year.${aggregate}`)
    : pct >= 100 ? histT("hist.presetLeft")
    : pct <= 0 ? histT("hist.presetRight")
    : `${histCov("left").label} ${pct}/${100 - pct} ${histCov("right").label}`;
}

function histUiApply() {
  const bar = histBarEl();
  if (!bar) return;
  const expanded = histUi.mode === "expanded";
  bar.dataset.mode = histUi.mode;
  const collapse = document.getElementById("histCollapse");
  collapse.setAttribute("aria-expanded", String(expanded));
  collapse.title = shellT(expanded ? "hist.ctl.minimise" : "hist.ctl.expand");
  for (const el of bar.querySelectorAll("[data-hist-tip]")) el.title = shellT(el.dataset.histTip);
  bar.querySelector(".hist-handle").title = shellT("hist.ctl.drag");
  if (!histCompare.active) return;
  // A remembered position is only honoured with the desktop layout; it is clamped for display
  // but kept as the preference, so it comes back if the window grows again.
  if (histDesktop() && histUi.pos) {
    bar.style.left = `${histUi.pos.x}px`;
    bar.style.top = `${histUi.pos.y}px`;
    bar.dataset.placed = "true";
    const fit = histClampPos(histUi.pos, bar);
    bar.style.left = `${fit.x}px`;
    bar.style.top = `${fit.y}px`;
  } else {
    bar.style.removeProperty("left");
    bar.style.removeProperty("top");
    delete bar.dataset.placed;
  }
}

function histUiReflow() {
  histUiApply();
  positionHistBar();
}

// One panel (menu or info) is open at a time, so the card stays small.
function histUiPanel(name, open) {
  for (const [key, ids] of Object.entries(HIST_PANELS)) {
    const show = key === name && open;
    // A page served from an older cached index.html has no dates panel; skip what is absent.
    const panel = document.getElementById(ids.panel);
    if (!panel) continue;
    panel.hidden = !show;
    for (const button of histPanelButtons(key)) button.setAttribute("aria-expanded", String(show));
  }
  // Playback runs only while its controls are on screen, so it can always be stopped at once:
  // closing the playback panel (another panel, minimise, hide, exit) pauses it.
  if (histPlay.playing && document.getElementById("histPlay")?.hidden !== false) histPlayStop();
  histUiReflow();
}

function setHistMode(mode) {
  histUi.mode = mode;
  if (mode !== "hidden") {
    histUi.shown = mode;
    histUiSave();
  }
  histUiPanel(null, false);
  document.getElementById(mode === "hidden" ? "histShow" : "histCollapse").focus({ preventScroll: true });
}

function histUiEnter() {
  histUiLoad();
  histUiPanel(null, false);
}

function histUiLeave() {
  histUi.drag = null;
  const bar = histBarEl();
  delete bar.dataset.dragging;
  histUiPanel(null, false);
}
window.addEventListener("resize", () => { if (histCompare.active) histUiApply(); });

// Outside a coverage's footprint the historical WMS still answers 200 with a solid white JPEG,
// so "the tiles loaded" does not mean "there is imagery here". Each received tile is shrunk
// to 8x8 and read back (the service sends CORS *, hence crossOrigin): a tile whose every
// cell is white or fully transparent is BLANK. A side is "nocover" when every tile on it is
// blank and "edge" when some are. Neither is ever read as "no change". A tile that cannot be
// read is never called blank.
const HIST_PROBLEM_STATES = ["error", "partial", "nocover", "edge"];
const histProbe = document.createElement("canvas");
histProbe.width = 8;
histProbe.height = 8;
function histTileBlank(img) {
  try {
    const ctx = histProbe.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, 8, 8);
    ctx.drawImage(img, 0, 0, 8, 8);
    const d = ctx.getImageData(0, 0, 8, 8).data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] !== 0 && (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250)) return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

// The attribution names the product actually on screen; it changes with each date.
function histAttribution(cov) {
  const when = cov.when === "annual" ? "mosaico anual" : `vuelo ${cov.from}&ndash;${cov.to}`;
  return `${escapeHtml(cov.product)} (${when}) cedido por &copy; <a href="https://www.ign.es">Instituto Geogr&aacute;fico Nacional de Espa&ntilde;a</a> &middot; <a href="https://www.scne.es">CC BY 4.0 scne.es</a>`;
}

// `staged` (Gate 3 playback only): the next date is requested invisibly (opacity 0, no
// attribution) in the same pane and is named nowhere until it has fully loaded; only then
// does histPlayCommit make it that side's image, label and attribution in one step.
function histSideLayer(side, id = histCompare.pair[side], { staged = false } = {}) {
  const cfg = histCoverage(id);
  const layer = L.tileLayer.wms(HIST_WMS, {
    layers: cfg.layer,
    format: "image/jpeg",
    version: "1.3.0",
    pane: side === "left" ? "histLeftPane" : "histRightPane",
    maxZoom: 19,
    crossOrigin: "anonymous",
    opacity: staged ? 0 : 1,
    attribution: staged ? "" : histAttribution(cfg),
  });
  layer.histId = id;
  layer.histFailed = 0;
  layer.histReady = false;
  layer.on("loading", () => {
    layer.histFailed = 0;
    layer.histReady = false;
    if (histCompare.layers[side] !== layer) { histPlaySync(); return; }
    histCompare.state[side] = "loading";
    renderHistStatus();
    histPlaySync();
  });
  layer.on("tileerror", () => { layer.histFailed += 1; });
  layer.on("tileload", (e) => { e.tile.dataset.histBlank = histTileBlank(e.tile) ? "1" : "0"; });
  layer.on("load", () => {
    const tiles = [...layer.getContainer().querySelectorAll("img.leaflet-tile-loaded")];
    const shown = tiles.length;
    const blank = tiles.filter((img) => img.dataset.histBlank === "1").length;
    layer.histState = shown === 0 ? "error" : layer.histFailed ? "partial" : blank === shown ? "nocover" : blank ? "edge" : "ok";
    layer.histReady = true;
    if (histCompare.layers[side] !== layer) { histPlaySync(); return; }
    histCompare.state[side] = layer.histState;
    renderHistStatus();
    positionHistBar();
    histPlaySync();
  });
  return layer;
}

// Everything that could move a Lens, a selection, a radius, a mode, a geometry or a
// layer is made inert while comparing (not hidden, not rewritten), so the
// contemporary readings that stay on screen cannot be changed under imagery from
// another year. Map display, language, appearance and the tour stay usable.
const HIST_INERT_SELECTORS = ["#geoSearchPanel", "#geoSearchToggle", "#spatialToolsToggle", "#spatialToolbar", "#analysisPanel", "#reachPanel", "#netEvPanel", '.rail-group:not([data-rail-group="map"])'];
function setHistInert(on) {
  if (on) {
    histCompare.inerted = [...document.querySelectorAll(HIST_INERT_SELECTORS.join(","))].filter((el) => !el.inert);
    for (const el of histCompare.inerted) el.inert = true;
  } else {
    for (const el of histCompare.inerted || []) el.inert = false;
    histCompare.inerted = [];
  }
}

function setHistCompare(enabled, opts = {}) {
  if (enabled === histCompare.active) return;
  const pnoaToggle = document.getElementById("pnoaToggle");
  const bar = document.getElementById("histCompareBar");
  const toggle = document.getElementById("histToggle");
  if (enabled) {
    histCompare.saved = { pnoa: pnoaToggle.checked, centre: map.getCenter(), zoom: map.getZoom() };
    const entryView = histCompare.saved;
    histCompare.active = true;
    window.__NETWORK_REACH__?.cancelPicking();
    resetMapTool({ keepRequested: true });
    renderSpatialToolbar();
    // Mutually exclusive with the current-PNOA overlay: paused, restored on exit.
    setPnoa(false);
    pnoaToggle.checked = false;
    pnoaToggle.disabled = true;
    setPnoaState("paused");
    map.getContainer().classList.add("hist-compare-active");
    document.body.classList.add("hist-compare-mode");
    setHistInert(true);
    histCompare.state = { left: "loading", right: "loading" };
    histCompare.fraction = opts.fraction ?? 0.5;
    if (opts.pair) histCompare.pair = { ...opts.pair };
    renderHistPair();
    histCompare.returnView = null;
    for (const side of ["left", "right"]) histCompare.layers[side] = histSideLayer(side).addTo(map);
    map.on("move zoom resize", updateHistClip);
    map.on("resize", renderHistSlider);
    window.addEventListener("resize", positionHistBar);
    map.on("moveend", renderHistShare);
    // The view you are looking at is kept; only the guided example (or a restored link) moves the map.
    histNote("");
    if (opts.example) {
      histCompare.returnView = { centre: entryView.centre, zoom: entryView.zoom };
      map.setView(HIST_PILOT.centre, HIST_PILOT.zoom, { animate: false });
    } else if (opts.view) {
      map.setView(opts.view.centre, opts.view.zoom, { animate: false });
    } else if (map.getZoom() > HIST_URL_ZOOM.max) {
      map.setZoom(HIST_URL_ZOOM.max, { animate: false });
      histNote(shellT("hist.zoomClamped"));
    }
    histUiEnter();
    bar.hidden = false;
    document.getElementById("histDivider").hidden = false;
    renderHistSlider();
    updateHistClip();
    histUiReflow();
  } else {
    // Closing the comparison ends playback first, so no staged request or timer outlives it.
    histPlayStop();
    histPlay.phase = "stopped";
    window.removeEventListener("resize", positionHistBar);
    map.off("moveend", renderHistShare);
    histCompare.returnView = null;
    histCompare.entryFocus = null;
    histNote("");
    histManifestNote("");
    histCompare.active = false;
    for (const side of ["left", "right"]) clearTimeout(histCompare.swapTimers[side]);
    map.off("move zoom resize", updateHistClip);
    map.off("resize", renderHistSlider);
    for (const side of ["left", "right"]) {
      if (histCompare.layers[side]) map.removeLayer(histCompare.layers[side]);
      map.getPane(side === "left" ? "histLeftPane" : "histRightPane").style.clipPath = "";
    }
    histCompare.layers = {};
    histCompare.state = { left: "idle", right: "idle" };
    map.getContainer().classList.remove("hist-compare-active");
    document.body.classList.remove("hist-compare-mode");
    setHistInert(false);
    histUiLeave();
    bar.hidden = true;
    document.getElementById("histDivider").hidden = true;
    const saved = histCompare.saved;
    histCompare.saved = null;
    pnoaToggle.disabled = false;
    pnoaToggle.checked = saved.pnoa;
    if (saved.pnoa) setPnoa(true); else setPnoaState("off");
    // Gate 2: leaving always returns to the Lens view you came from, wherever the comparison
    // was. When it ended outside the Lens analysis envelope (LENS_SPATIAL_BOUNDS), say so, so
    // the jump back is expected and nobody reads Lens results as following the regional view.
    const left = map.getCenter();
    const B = LENS_SPATIAL_BOUNDS;
    const leftOutsideLens = !(left.lat >= B.minLat && left.lat <= B.maxLat && left.lng >= B.minLon && left.lng <= B.maxLon);
    histEntryNote(leftOutsideLens ? shellT("hist.exit.regional") : "");
    map.setView(saved.centre, saved.zoom, { animate: false });
  }
  toggle.checked = histCompare.active;
  renderSpatialToolbar();
  renderHistStatus();
  renderHistActions();
}

// ---- UX-06 (#199): compare here, guided example, return, share ---------------
function histNote(text) {
  const el = document.getElementById("histNote");
  if (el) { el.textContent = text || ""; el.dataset.kind = ""; delete el.dataset.ambito; }
}
function histEntryNote(text) {
  const el = document.getElementById("histEntryNote");
  if (el) el.textContent = text || "";
}
function histViewState() {
  const c = map.getCenter();
  return { lat: c.lat, lon: c.lng, zoom: Math.round(map.getZoom()), fraction: histCompare.fraction, pair: joinHistoricalPair(histCompare.pair.left, histCompare.pair.right) };
}
// The one validator: a view must survive the same serialise -> parse round trip a shared link does.
function histViewProblem(state) {
  const result = parseHistoricalState(serializeHistoricalState(state));
  return result.ok ? null : result.issues[0].dimension;
}
function renderHistActions() {
  const back = document.getElementById("histBack");
  if (back) back.disabled = !histCompare.returnView;
  renderHistShare();
}
// The link is only offered for a view that would restore exactly; the reason is stated.
function renderHistShare() {
  const button = document.getElementById("histCopy");
  const note = document.getElementById("histNote");
  if (!button) return;
  const problem = histCompare.active ? histViewProblem(histViewState()) : null;
  button.disabled = Boolean(problem);
  if (!note) return;
  if (problem) {
    note.textContent = shellT(`hist.share.invalid.${problem === "zoom" ? "zoom" : "centre"}`);
    note.dataset.kind = "invalid";
    delete note.dataset.ambito;
  } else if (note.dataset.kind === "invalid") {
    note.textContent = "";
    note.dataset.kind = "";
  }
}
// "Compare here": keep the chosen place. If it is outside what the comparison covers, say why
// BEFORE anything moves, and leave the example as an explicit choice.
function histCompareHere() {
  const view = histViewState();
  const problem = histViewProblem({ ...view, zoom: Math.min(view.zoom, HIST_URL_ZOOM.max) });
  if (problem) {
    document.getElementById("histToggle").checked = false;
    histEntryNote(shellT(problem === "zoom" ? "hist.limit.zoom" : "hist.limit.centre"));
    histCompare.entryProblem = problem === "zoom" ? "zoom" : "centre";
    return false;
  }
  histEntryNote("");
  histCompare.entryProblem = null;
  setHistCompare(true);
  return true;
}
function histShowExample() {
  histEntryNote("");
  if (!histCompare.active) { setHistCompare(true, { example: true }); return; }
  const c = map.getCenter();
  const atExample = Math.abs(c.lat - HIST_PILOT.centre[0]) < 1e-4 && Math.abs(c.lng - HIST_PILOT.centre[1]) < 1e-4 && map.getZoom() === HIST_PILOT.zoom;
  if (!atExample) {
    // Remember where you were once; jumping again from the example never overwrites it.
    if (!histCompare.returnView) histCompare.returnView = { centre: c, zoom: map.getZoom() };
    map.setView(HIST_PILOT.centre, HIST_PILOT.zoom, { animate: false });
  }
  renderHistActions();
}
// Gate 2: frame the whole Comunidad de Madrid (the link's frame, HIST_URL_BOUNDS) in one step,
// remembering the view once so "Back to my view" returns to it, exactly like the example.
// Only the map moves: no Lens, layer or reading follows, and analytical panes stay hidden.
function histShowRegion() {
  if (!histCompare.active) return;
  const b = HIST_URL_BOUNDS;
  if (!histCompare.returnView) histCompare.returnView = { centre: map.getCenter(), zoom: map.getZoom() };
  map.fitBounds([[b.minLat, b.minLon], [b.maxLat, b.maxLon]], { animate: false });
  renderHistActions();
}
function histBackToMyView() {
  const view = histCompare.returnView;
  if (!histCompare.active || !view) return;
  histCompare.returnView = null;
  map.setView(view.centre, view.zoom, { animate: false });
  renderHistActions();
}
async function histCopyLink() {
  const state = histViewState();
  if (histViewProblem(state)) { renderHistShare(); return false; }
  const url = buildHistoricalUrl(window.location.href, state); // the address bar is never rewritten
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); ok = true; }
  } catch (error) { ok = false; }
  if (!ok) ok = k11ExecCopyFallback(url);
  histNote(ok ? histT("hist.share.copied") : `${shellT("hist.share.failed")} ${url}`);
  // The fallback copy briefly focuses a temporary field; keep keyboard focus on the menu button.
  if (document.activeElement === document.body && histCompare.active) document.getElementById("histMenuBtn").focus({ preventScroll: true });
  return ok;
}
// A link with historical keys restores the view only when every key is valid; otherwise the
// reader sees the normal map plus a stated reason (never a silently different view).
function histApplyRestore() {
  const result = parseHistoricalState(K11_ORIGINAL_SEARCH);
  if (!result.present) return;
  if (!result.ok) {
    k11.histIssues = result.issues;
    k11RenderNotice(k11InitialRestore || { ok: true, issues: [], snapshot: null });
    return;
  }
  const v = result.state;
  setHistCompare(true, { view: { centre: [v.lat, v.lon], zoom: v.zoom }, fraction: v.fraction, pair: splitHistoricalPair(v.pair) });
}

// ---- Urban Time Machine: independent date per side ---------------------------
// Each side picks any verified coverage (never the one the other side shows). Changing a
// date drops that side's tiles at once, so a label never sits over an image from another
// date, and requests the new date after a short pause; the view, the divider and the
// other side are untouched. Only the dates in HIST_COVERAGES exist here: no year is
// interpolated and nothing is offered that Gate 0 did not see return imagery in Madrid.
function setHistSide(side, id) {
  // A date the reader chooses by hand always wins: playback stops first (and drops its staged frame).
  histPlayStop();
  if (["halted", "ended"].includes(histPlay.phase)) histPlay.phase = "paused";
  if (!histCoverage(id) || id === histCompare.pair[histOther(side)] || id === histCompare.pair[side]) {
    renderHistPair();
    return false;
  }
  histCompare.pair[side] = id;
  if (histCompare.active) {
    if (histCompare.layers[side]) map.removeLayer(histCompare.layers[side]);
    histCompare.layers[side] = null;
    histCompare.state[side] = "loading";
    clearTimeout(histCompare.swapTimers[side]);
    histCompare.swapTimers[side] = setTimeout(() => {
      if (!histCompare.active || histCompare.layers[side]) return;
      histCompare.layers[side] = histSideLayer(side).addTo(map);
    }, HIST_SWAP_DELAY);
  }
  renderHistPair();
  renderHistShare();
  return true;
}

// The next verified date in chronological order (dir -1 earlier, +1 later), skipping the
// other side's date; null at either end.
function histStepTarget(side, dir) {
  const order = HIST_COVERAGES.map((c) => c.id);
  const here = order.indexOf(histCompare.pair[side]);
  const other = histCompare.pair[histOther(side)];
  const candidates = order.filter((id, i) => id !== other && (dir < 0 ? i < here : i > here));
  return (dir < 0 ? candidates[candidates.length - 1] : candidates[0]) ?? null;
}

const HIST_TL = { from: 1950, to: 2026 };
// A visual axis of the verified dates only (intervals drawn as their full span). It is
// aria-hidden: the two selects and the step buttons are the accessible controls.
function renderHistTimeline() {
  const box = document.getElementById("histTimeline");
  if (!box) return;
  const span = HIST_TL.to - HIST_TL.from;
  if (!box.childElementCount) {
    // Greedy rows so overlapping coverages (e.g. OLISTAT and SIGPAC) never hide each other.
    const rowEnds = [];
    for (const cov of HIST_COVERAGES) {
      let row = rowEnds.findIndex((end) => end < cov.from);
      if (row < 0) { row = rowEnds.length; rowEnds.push(0); }
      rowEnds[row] = cov.to;
      const mark = document.createElement("span");
      mark.className = "hist-tl-mark";
      mark.dataset.id = cov.id;
      mark.dataset.row = String(row);
      mark.style.left = `${((cov.from - HIST_TL.from) / span) * 100}%`;
      mark.style.width = `${((cov.to - cov.from + 1) / span) * 100}%`;
      box.append(mark);
    }
    for (const year of [1960, 1980, 2000, 2020]) {
      const tick = document.createElement("span");
      tick.className = "hist-tl-year";
      tick.style.left = `${((year - HIST_TL.from) / span) * 100}%`;
      tick.textContent = String(year);
      box.append(tick);
    }
  }
  for (const mark of box.querySelectorAll(".hist-tl-mark")) {
    mark.dataset.side = mark.dataset.id === histCompare.pair.left ? "left" : mark.dataset.id === histCompare.pair.right ? "right" : "";
  }
}

// Plain statements of what differs between the two images besides time.
function histPairNotes() {
  const notes = [];
  const a = histCov("left");
  const b = histCov("right");
  if (a.res_m !== b.res_m) notes.push(shellTemplate("hist.pair.res", { ra: histResText(a), rb: histResText(b) }));
  for (const cov of [a, b]) {
    if (cov.when === "interval") notes.push(shellTemplate("hist.pair.interval", { x: cov.label, from: cov.from, to: cov.to }));
    if (cov.extent === "city") notes.push(shellTemplate("hist.pair.city", { x: cov.label }));
    if (cov.resConflict) notes.push(shellTemplate("hist.pair.resConflict", { x: cov.label, r: histResText(cov) }));
  }
  return notes;
}

// Provenance of exactly the two images on screen (product, date semantics, resolution,
// extent, service layer, licence), from the catalogue, never from the tiles.
function renderHistProvenance() {
  const list = document.getElementById("histProvList");
  if (!list) return;
  list.replaceChildren();
  for (const side of ["left", "right"]) {
    const cov = histCov(side);
    const head = document.createElement("dt");
    head.textContent = `${shellT(`hist.pick.${side}`)}: ${cov.label}`;
    const rows = [
      ["hist.prov.product", cov.product],
      ["hist.prov.date", cov.when === "annual" ? shellTemplate("hist.prov.annual", { y: cov.from }) : shellTemplate("hist.prov.interval", { from: cov.from, to: cov.to })],
      ["hist.prov.res", `${histResText(cov)}${cov.resConflict ? ` ${shellT("hist.prov.resUncertain")}` : ""}`],
      ["hist.prov.extent", shellT(cov.extent === "city" ? "hist.prov.extentCity" : "hist.prov.extentRegion")],
      ["hist.prov.service", `Instituto Geográfico Nacional · WMS pnoa-historico · ${cov.layer}`],
      ["hist.prov.licence", shellT("hist.prov.licenceText")],
    ];
    const body = document.createElement("dd");
    for (const [key, value] of rows) {
      const line = document.createElement("span");
      const name = document.createElement("b");
      name.textContent = `${shellT(key)}: `;
      line.append(name, document.createTextNode(value));
      body.append(line);
    }
    list.append(head, body);
  }
}

// Everything that names the pair follows the current choice (and the current language).
function renderHistPair() {
  for (const side of ["left", "right"]) {
    const select = document.getElementById(side === "left" ? "histPickLeft" : "histPickRight");
    if (!select) continue;
    if (!select.options.length) {
      for (const cov of HIST_COVERAGES) select.add(new Option("", cov.id));
    }
    for (const option of select.options) {
      const cov = histCoverage(option.value);
      option.textContent = `${cov.label} · ${cov.product} · ${histResText(cov)}`;
      option.disabled = option.value === histCompare.pair[histOther(side)];
    }
    select.value = histCompare.pair[side];
    for (const button of document.querySelectorAll(`[data-hist-step][data-side="${side}"]`)) {
      const dir = Number(button.dataset.histStep);
      button.disabled = !histStepTarget(side, dir);
      button.setAttribute("aria-label", shellT(`hist.step.${side}.${dir < 0 ? "earlier" : "later"}`));
      button.title = button.getAttribute("aria-label");
    }
  }
  const note = document.getElementById("histPairNote");
  if (note) note.textContent = histPairNotes().join(" ");
  const keys = document.getElementById("histKeys");
  if (keys) keys.textContent = histT("hist.keys");
  const notice = document.getElementById("histNotice");
  if (notice) {
    const a = histCov("left");
    const b = histCov("right");
    notice.textContent = histT("hist.notice", {
      kind: shellT(a.when === "annual" && b.when === "annual" && !a.extent && !b.extent ? "hist.kind.annual" : "hist.kind.mixed"),
      res: a.res_m === b.res_m ? shellTemplate("hist.res.same", { r: histResText(a) }) : shellTemplate("hist.res.diff", { ra: histResText(a), rb: histResText(b) }),
    });
  }
  renderHistTimeline();
  renderHistProvenance();
  renderHistStatus();
  renderHistSlider();
  renderHistPlay();
}

for (const side of ["left", "right"]) {
  document.getElementById(side === "left" ? "histPickLeft" : "histPickRight")?.addEventListener("change", (e) => setHistSide(side, e.target.value));
}
for (const button of document.querySelectorAll("[data-hist-step]")) {
  button.addEventListener("click", () => {
    const side = button.dataset.side;
    const target = histStepTarget(side, Number(button.dataset.histStep));
    if (target) setHistSide(side, target);
    // A step button that just became disabled at the end of the range must not drop focus.
    if (button.disabled) document.getElementById(side === "left" ? "histPickLeft" : "histPickRight").focus({ preventScroll: true });
  });
}

// ---- Gate 3: load-aware temporal playback --------------------------------------
// One side steps through the verified dates (histSeries, js/historical-url.js) while the other
// stays fixed as the reference. It is a sequence of discrete official observations: no frame
// is interpolated, morphed or faded into the next, and no date is ever shown over another
// date's image. The loop is driven by tile-load events, not by a clock:
//   1. a frame's display time (histPlay.dwell) runs ONLY while both sides show fully
//      available imagery (histFrameAction "show"); while either side loads it is suspended,
//      however long the service takes, and resumes with the time that was left;
//   2. during that display time the next date (one, for this viewport only) is requested
//      invisibly in the same pane; when the time is up the label still names the visible
//      image until the next one has fully loaded, and then image, label, attribution and
//      provenance change together (histPlayCommit);
//   3. tiles that fail (histFrameAction "halt") stop playback on that frame, saying so;
//      a date with no imagery here is shown and named as missing imagery, never as no change.
// A manual date choice, closing the playback panel, minimising, hiding or leaving the
// comparison, and a hidden browser tab all stop playback and drop the staged request.
function histPlaySeq() {
  return histPlaySequence(histSeries({ includeCity: histPlay.includeCity }), histCompare.pair[histOther(histPlay.side)]);
}
function histPlayTarget() {
  return histPlay.target ?? histPlayNextId(histPlaySeq(), histCompare.pair[histPlay.side]);
}
function histPlayPrevId(seq, id) {
  const order = HIST_COVERAGES.map((c) => c.id);
  const here = order.indexOf(id);
  return [...seq].reverse().find((x) => order.indexOf(x) < here) ?? null;
}

function histPlayCancelStaged() {
  if (histPlay.staged) map.removeLayer(histPlay.staged); // removing a tile layer aborts its pending requests
  histPlay.staged = null;
}
function histPlayClearTimers() {
  clearTimeout(histPlay.timer);
  clearTimeout(histPlay.waitTimer);
  histPlay.timer = histPlay.waitTimer = null;
}
// Pause (or halt) at once: no timer, no staged request survives; the visible frame stays as it is.
function histPlayStop(phase = "paused", halted = null) {
  const wasRunning = histPlay.playing || histPlay.staged;
  histPlay.playing = false;
  histPlayClearTimers();
  histPlayCancelStaged();
  histPlay.target = null;
  histPlay.remaining = 0;
  histPlay.waitAt = 0;
  if (wasRunning || phase === "halted") {
    histPlay.phase = phase;
    histPlay.halted = halted;
  }
  renderHistPlay();
}
function histPlayStart() {
  if (!histCompare.active || histPlay.playing) return;
  const seq = histPlaySeq();
  if (!seq.length) return;
  const side = histPlay.side;
  histPlay.playing = true;
  histPlay.halted = null;
  histPlay.remaining = histPlay.dwell;
  if (!histPlayNextId(seq, histCompare.pair[side])) {
    // At the last date: start again from the first (shown once it has loaded).
    histPlay.target = seq[0];
    histPlay.phase = "advancing";
  } else if (histFrameAction(histCompare.state[side]) === "halt") {
    // The frame on screen did not load fully: Play continues with the next date.
    histPlay.phase = "advancing";
  } else {
    histPlay.phase = "waiting";
  }
  histPlaySync();
}
function histPlayStaged() {
  const next = histPlayTarget();
  if (!next) { histPlayCancelStaged(); return; }
  if (histPlay.staged?.histId === next) return;
  histPlayCancelStaged();
  // Assigned BEFORE addTo: Leaflet fires "loading" synchronously while adding, which re-enters
  // histPlaySync; it must already see this layer, or it would stage another one (and so on).
  histPlay.staged = histSideLayer(histPlay.side, next, { staged: true });
  histPlay.staged.addTo(map);
}
function histPlayWaitTick() {
  if (!histPlay.waitAt) histPlay.waitAt = Date.now();
  if (histPlay.waitTimer) return;
  const tick = () => {
    histPlay.waitTimer = null;
    if (!histPlay.playing || !["waiting", "advancing"].includes(histPlay.phase)) return;
    renderHistPlayWait();
    histPlay.waitTimer = setTimeout(tick, 1000);
  };
  histPlay.waitTimer = setTimeout(tick, 1000);
}
function histPlayDwellDone() {
  histPlay.timer = null;
  histPlay.remaining = 0;
  if (!histPlayTarget()) {
    histPlayStop("ended");
    return;
  }
  histPlay.phase = "advancing";
  histPlay.waitAt = 0;
  histPlaySync();
}
// The staged frame becomes the side's image, label, attribution and provenance together.
function histPlayCommit() {
  const side = histPlay.side;
  const layer = histPlay.staged;
  histPlay.staged = null;
  histPlay.target = null;
  const old = histCompare.layers[side];
  clearTimeout(histCompare.swapTimers[side]);
  histCompare.pair[side] = layer.histId;
  histCompare.layers[side] = layer;
  if (old) map.removeLayer(old);
  layer.setOpacity(1);
  layer.options.attribution = histAttribution(histCoverage(layer.histId));
  map.attributionControl?.addAttribution(layer.options.attribution);
  histCompare.state[side] = layer.histState;
  histPlay.remaining = histPlay.dwell;
  histPlay.phase = "waiting";
  histPlay.waitAt = 0;
  renderHistPair();
  renderHistShare();
  positionHistBar();
  histPlaySync();
}
// The one reconciler, called on every tile-load state change and every playback action.
function histPlaySync() {
  if (!histPlay.playing) return;
  const side = histPlay.side;
  if (histPlay.phase === "advancing") {
    histPlayStaged();
    if (histPlay.staged?.histReady) { histPlayCommit(); return; }
    if (!histPlay.staged) { histPlayStop("ended"); return; }
    histPlayWaitTick();
    renderHistPlay();
    return;
  }
  const actions = [histFrameAction(histCompare.state[side]), histFrameAction(histCompare.state[histOther(side)])];
  if (!histCompare.layers[side]) actions[0] = "wait";
  if (actions.includes("halt")) {
    histPlayStop("halted", actions[0] === "halt" ? side : histOther(side));
    return;
  }
  if (actions.includes("wait")) {
    if (histPlay.timer) {
      clearTimeout(histPlay.timer);
      histPlay.timer = null;
      histPlay.remaining = Math.max(0, histPlay.remaining - (Date.now() - histPlay.dwellAt));
    }
    histPlay.phase = "waiting";
    histPlayWaitTick();
  } else {
    if (!histPlay.timer) {
      histPlay.dwellAt = Date.now();
      histPlay.timer = setTimeout(histPlayDwellDone, histPlay.remaining || histPlay.dwell);
    }
    histPlay.phase = "showing";
    histPlay.waitAt = 0;
    histPlayStaged(); // bounded preload: only the next date, only this viewport
  }
  renderHistPlay();
}

function renderHistPlayWait() {
  const el = document.getElementById("histPlayWait");
  if (!el) return;
  const waiting = histPlay.playing && ["waiting", "advancing"].includes(histPlay.phase) && histPlay.waitAt;
  el.textContent = waiting ? `${Math.floor((Date.now() - histPlay.waitAt) / 1000)} s` : "";
}
function renderHistPlay() {
  const box = document.getElementById("histPlay");
  if (!box) return; // an index.html cached from before Gate 3 has no playback panel
  const side = histPlay.side;
  const other = histOther(side);
  const seq = histPlaySeq();
  const curId = histCompare.pair[side];
  const cov = histCoverage(curId);
  const pos = seq.indexOf(curId);
  box.dataset.phase = histPlay.phase;
  const toggle = document.getElementById("histPlayToggle");
  toggle.dataset.playing = String(histPlay.playing);
  toggle.setAttribute("aria-label", shellT(histPlay.playing ? "hist.play.pause" : "hist.play.play"));
  toggle.title = toggle.getAttribute("aria-label");
  toggle.disabled = !histCompare.active || !seq.length;
  for (const [id, key, off] of [["histPlayRestart", "hist.play.restart", !seq.length], ["histPlayPrev", "hist.play.prev", !histPlayPrevId(seq, curId)], ["histPlayNext", "hist.play.next", !histPlayNextId(seq, curId)]]) {
    const b = document.getElementById(id);
    b.disabled = !histCompare.active || off;
    b.setAttribute("aria-label", shellTemplate(key, { side: shellT(`hist.play.sideName.${side}`) }));
    b.title = b.getAttribute("aria-label");
  }
  const range = document.getElementById("histPlayRange");
  range.max = String(Math.max(0, seq.length - 1));
  // A date outside the series (a 10 cm date picked by hand) sits at the nearest earlier series date.
  const order = HIST_COVERAGES.map((c) => c.id);
  const at = pos >= 0 ? pos : Math.max(0, seq.filter((id) => order.indexOf(id) < order.indexOf(curId)).length - 1);
  range.value = String(at);
  range.disabled = !histCompare.active;
  range.setAttribute("aria-valuetext", `${cov.label} · ${cov.product}`);
  document.getElementById("histPlayFirst").textContent = seq.length ? histCoverage(seq[0]).label : "";
  document.getElementById("histPlayLast").textContent = seq.length ? histCoverage(seq[seq.length - 1]).label : "";
  document.getElementById("histPlayLabel").textContent = cov.label;
  document.getElementById("histPlayMeta").textContent = [
    histResText(cov),
    shellT(cov.when === "annual" ? "hist.play.kind.annual" : "hist.play.kind.interval"),
    pos >= 0 ? shellTemplate("hist.play.pos", { i: pos + 1, n: seq.length }) : shellT("hist.play.offSeries"),
  ].join(" · ");
  for (const b of box.querySelectorAll("[data-hist-play-side]")) b.setAttribute("aria-pressed", String(b.dataset.histPlaySide === side));
  for (const b of box.querySelectorAll("[data-hist-play-dwell]")) b.setAttribute("aria-pressed", String(Number(b.dataset.histPlayDwell) === histPlay.dwell));
  document.getElementById("histPlayCity").checked = histPlay.includeCity;
  const ref = histCov(other).label;
  const next = histPlayTarget();
  const nextLabel = next ? histCoverage(next).label : "";
  const vars = { x: cov.label, ref, next: nextLabel, side: shellT(`hist.play.sideName.${side}`), n: seq.length, s: histPlay.dwell / 1000 };
  let text = shellTemplate(`hist.play.status.${histPlay.phase}`, vars);
  if (histPlay.phase === "halted") text = shellTemplate("hist.play.status.halted", { ...vars, y: histCov(histPlay.halted || side).label });
  const state = histCompare.state[side];
  if (histPlay.phase !== "stopped" && (state === "nocover" || state === "edge")) text += ` ${shellTemplate(`hist.play.cover.${state}`, vars)}`;
  const status = document.getElementById("histPlayStatus");
  if (status.textContent !== text) status.textContent = text;
  document.getElementById("histPlayCityNote").hidden = !histPlay.includeCity;
  renderHistPlayWait();
  renderHistChip();
}

// Wiring. Every element is optional: a page served from an index.html cached before Gate 3
// (GitHub Pages max-age 600 s) has no playback panel and must still run.
document.getElementById("histPlayToggle")?.addEventListener("click", () => { if (histPlay.playing) histPlayStop(); else histPlayStart(); });
document.getElementById("histPlayRestart")?.addEventListener("click", () => {
  const seq = histPlaySeq();
  if (!seq.length) return;
  if (histPlay.playing) {
    // Keep playing from the first date; the current image stays labelled until that one has loaded.
    histPlayCancelStaged();
    clearTimeout(histPlay.timer);
    histPlay.timer = null;
    histPlay.target = seq[0];
    histPlay.phase = "advancing";
    histPlay.waitAt = 0;
    histPlaySync();
  } else {
    histPlay.phase = "stopped";
    setHistSide(histPlay.side, seq[0]);
  }
});
for (const [id, dir] of [["histPlayPrev", -1], ["histPlayNext", 1]]) {
  document.getElementById(id)?.addEventListener("click", () => {
    const seq = histPlaySeq();
    const cur = histCompare.pair[histPlay.side];
    const target = dir < 0 ? histPlayPrevId(seq, cur) : histPlayNextId(seq, cur);
    if (target) setHistSide(histPlay.side, target);
  });
}
document.getElementById("histPlayRange")?.addEventListener("input", (e) => {
  const id = histPlaySeq()[Number(e.target.value)];
  if (id) setHistSide(histPlay.side, id);
});
for (const button of document.querySelectorAll("[data-hist-play-side]")) {
  button.addEventListener("click", () => {
    histPlayStop();
    histPlay.side = button.dataset.histPlaySide;
    renderHistPlay();
  });
}
for (const button of document.querySelectorAll("[data-hist-play-dwell]")) {
  // Applies from the next frame on; the frame on screen keeps the time it was given.
  button.addEventListener("click", () => { histPlay.dwell = Number(button.dataset.histPlayDwell); renderHistPlay(); });
}
document.getElementById("histPlayCity")?.addEventListener("change", (e) => {
  histPlay.includeCity = e.target.checked;
  if (histPlay.playing && histPlay.staged && histPlay.staged.histId !== histPlayTarget()) histPlayCancelStaged();
  histPlaySync();
  renderHistPlay();
});
// ---- Gate 4A: temporal manifest (js/temporal-manifest.js) -------------------------------
// READ-ONLY export of the comparator's current configuration: it never touches the map, the
// pair, playback or any Lens state. Everything is read in one synchronous pass at the click,
// so a frame that commits while the build identity is being fetched cannot mix into it.
function histManifestInput() {
  const centre = map.getCenter();
  const size = map.getSize();
  return {
    generatedAt: new Date().toISOString(),
    wmsUrl: HIST_WMS,
    centre: { lat: centre.lat, lon: centre.lng },
    zoom: map.getZoom(),
    size: { width: size.x, height: size.y },
    dividerFraction: histCompare.fraction,
    pair: { ...histCompare.pair },
    varyingSide: histPlay.side,
    includeCity: histPlay.includeCity,
    dwellMs: histPlay.dwell,
    observed: {
      sides: { ...histCompare.state },
      playbackPhase: histPlay.phase,
      pending: histPlay.staged ? { coverage_id: histPlay.staged.histId, loaded: histPlay.staged.histReady } : null,
    },
  };
}
// Only the Pages deploy writes build-identity.json; elsewhere the commit is unknown (null).
async function histDeploymentCommit() {
  try {
    const response = await fetch("build-identity.json", { cache: "no-store" });
    const commit = response.ok ? (await response.json()).commit : null;
    return /^[0-9a-f]{40}$/.test(commit) ? commit : null;
  } catch (_) {
    return null;
  }
}
function histManifestNote(key) {
  const note = document.getElementById("histManifestNote");
  if (note) note.textContent = key ? shellT(key) : "";
}
async function histDownloadManifest() {
  if (!histCompare.active) return;
  histManifestNote("");
  try {
    const input = histManifestInput();
    input.generator = { asset_version: REGISTRY_ASSET_VERSION, deployment_commit: await histDeploymentCommit() };
    const manifest = buildTemporalManifest(input);
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(manifest, null, 2)}\n`], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = temporalManifestFileName(manifest);
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    histManifestNote("hist.manifest.done");
  } catch (error) {
    console.error(error);
    histManifestNote("hist.manifest.failed");
  }
}
document.getElementById("histManifest")?.addEventListener("click", () => histDownloadManifest());
document.getElementById("histPlayBtn")?.addEventListener("click", () => {
  const open = document.getElementById("histPlay").hidden;
  histUiPanel("play", open);
  if (open) document.getElementById("histPlayToggle").focus({ preventScroll: true });
});
// Navigating away (another tab, a minimised window) pauses playback; nothing runs unseen.
document.addEventListener("visibilitychange", () => { if (document.hidden && histPlay.playing) histPlayStop(); });

// Contemporary layers are hidden, so a map click would silently move a Lens, place a
// polygon vertex or select an ámbito under imagery that describes none of them.
// Swallow it before Leaflet sees it; map controls (zoom, attribution) still work.
map.getContainer().addEventListener("click", (e) => {
  if (histCompare.active && !e.target.closest(".leaflet-control")) e.stopPropagation();
}, true);
function focusHistoricalControls() {
  if (!document.activeElement?.matches("#histToggle,#histExampleAside")) return;
  setMobileRailOpen(false);
  const target = document.querySelector("[data-hist-dates=left]");
  (target.getClientRects().length ? target : document.getElementById("histCollapse")).focus({ preventScroll: true });
}
document.getElementById("histToggle").onchange = (event) => {
  if (event.target.checked) {
    if (histCompareHere()) focusHistoricalControls();
  } else setHistCompare(false);
};
document.getElementById("histExampleAside").onclick = () => {
  histShowExample();
  focusHistoricalControls();
};
document.getElementById("histExample").onclick = () => histShowExample();
// Absent from an index.html cached from before Gate 2 (Pages max-age 600 s): skip it, never throw.
const histRegionBtn = document.getElementById("histRegion");
if (histRegionBtn) histRegionBtn.onclick = () => histShowRegion();
document.getElementById("histBack").onclick = () => histBackToMyView();
document.getElementById("histCopy").onclick = () => histCopyLink();
// Return focus to the entry switch or to a visible control that opens its rail.
const histExitComparison = () => {
  const opener = histCompare.entryFocus && document.getElementById(histCompare.entryFocus);
  setHistCompare(false);
  const target = [opener, ...["#histToggle", "#mobileLayersButton", "#railToggle", "[data-rail-group=map] > summary"]
    .map((selector) => document.querySelector(selector))]
    .find((element) => element?.getClientRects().length);
  target?.focus({ preventScroll: true });
};
document.getElementById("histExit").onclick = histExitComparison;
document.getElementById("histExitHidden").onclick = histExitComparison;
// #219 controller wiring: minimise/expand, hide/show, info, menu, drag. None of it changes the comparison.
document.getElementById("histCollapse").onclick = () => setHistMode(histUi.mode === "expanded" ? "collapsed" : "expanded");
document.getElementById("histHide").onclick = () => setHistMode("hidden");
document.getElementById("histShow").onclick = () => setHistMode(histUi.shown);
document.getElementById("histInfoBtn").onclick = () => histUiPanel("info", document.getElementById("histInfo").hidden);
// A year label opens (or closes) the dates panel with that side's date picker focused.
for (const button of document.querySelectorAll("[data-hist-dates]")) {
  button.addEventListener("click", () => {
    const side = button.dataset.histDates;
    const open = document.getElementById("histDates").hidden || histUi.datesSide !== side;
    histUi.datesSide = side;
    histUiPanel("dates", open);
    if (open) document.getElementById(side === "left" ? "histPickLeft" : "histPickRight").focus({ preventScroll: true });
  });
}
document.getElementById("histMenuBtn").onclick = () => {
  const open = document.getElementById("histMenu").hidden;
  histUiPanel("menu", open);
  if (open) document.querySelector("#histMenu button:not(:disabled)").focus({ preventScroll: true });
};
document.getElementById("histMenu").addEventListener("click", (e) => {
  const item = e.target.closest("button");
  if (!item || item.id === "histExit") return;
  histUiPanel(null, false);
  document.getElementById("histMenuBtn").focus({ preventScroll: true });
});
document.getElementById("histResetPos").onclick = () => { histUi.pos = null; histUiSave(); histUiReflow(); };
histBarEl().addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  for (const [key, ids] of Object.entries(HIST_PANELS)) {
    if (document.getElementById(ids.panel)?.hidden !== false) continue;
    e.preventDefault();
    e.stopPropagation();
    histUiPanel(null, false);
    const opener = key === "dates" ? document.querySelector(`[data-hist-dates="${histUi.datesSide || "left"}"]`) : document.getElementById(ids.button);
    opener.focus({ preventScroll: true });
    return;
  }
});
document.addEventListener("pointerdown", (e) => {
  if (histCompare.active && !document.getElementById("histMenu").hidden && !histBarEl().contains(e.target)) histUiPanel(null, false);
}, true);
// Desktop only: drag the card by its header. The card lives outside the Leaflet container, and the
// pointer is captured, so the map never pans; every end path (up, cancel, lost capture) releases it.
const histHeadEl = document.getElementById("histHead");
histHeadEl.addEventListener("pointerdown", (e) => {
  if (!histCompare.active || !histDesktop() || (e.pointerType === "mouse" && e.button !== 0) || e.target.closest("button")) return;
  const rect = histBarEl().getBoundingClientRect();
  histUi.drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top, from: histUi.pos };
  histHeadEl.setPointerCapture(e.pointerId);
  histBarEl().dataset.dragging = "true";
  e.preventDefault();
});
histHeadEl.addEventListener("pointermove", (e) => {
  const drag = histUi.drag;
  if (!drag || e.pointerId !== drag.id) return;
  histUi.pos = histClampPos({ x: e.clientX - drag.dx, y: e.clientY - drag.dy }, histBarEl());
  histUiApply();
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  histHeadEl.addEventListener(type, (e) => {
    const drag = histUi.drag;
    if (!drag || e.pointerId !== drag.id) return;
    histUi.drag = null;
    delete histBarEl().dataset.dragging;
    if (e.type === "pointercancel") histUi.pos = drag.from; else histUiSave();
    histUiReflow();
  });
}
// The divider is the control: drag it on the map (mouse, touch, pen) or focus it
// and use the keyboard. It never reaches the map's own pan/zoom/draw handlers.
const histDividerEl = document.getElementById("histDivider");
L.DomEvent.disableClickPropagation(histDividerEl);
L.DomEvent.on(histDividerEl, "touchstart", L.DomEvent.stopPropagation);
function histFractionAt(clientX) {
  const rect = map.getContainer().getBoundingClientRect();
  return (clientX - rect.left - histDrag.grab) / rect.width;
}
histDividerEl.addEventListener("pointerdown", (e) => {
  if (!histCompare.active || (e.pointerType === "mouse" && e.button !== 0)) return;
  const rect = map.getContainer().getBoundingClientRect();
  histDrag = { id: e.pointerId, grab: e.clientX - rect.left - rect.width * histCompare.fraction };
  histDividerEl.setPointerCapture(e.pointerId);
  histDividerEl.dataset.dragging = "true";
  histDividerEl.focus({ preventScroll: true });
  e.preventDefault();
});
histDividerEl.addEventListener("pointermove", (e) => {
  if (histDrag && e.pointerId === histDrag.id) setHistFraction(histFractionAt(e.clientX));
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  histDividerEl.addEventListener(type, (e) => {
    if (!histDrag || e.pointerId !== histDrag.id) return;
    histDrag = null;
    delete histDividerEl.dataset.dragging;
    positionHistGrip();
  });
}
histDividerEl.addEventListener("keydown", (e) => {
  const step = e.shiftKey ? 0.1 : 0.01;
  const next = { ArrowLeft: histCompare.fraction - step, ArrowDown: histCompare.fraction - step, ArrowRight: histCompare.fraction + step, ArrowUp: histCompare.fraction + step, PageDown: histCompare.fraction - 0.1, PageUp: histCompare.fraction + 0.1, Home: 0, End: 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  setHistFraction(next);
});
for (const button of document.querySelectorAll("[data-hist-fraction]")) {
  button.addEventListener("click", () => setHistFraction(Number(button.dataset.histFraction)));
}
// Retry re-requests only that year's tiles; the other side and the view are untouched.
for (const button of document.querySelectorAll("[data-hist-retry]")) {
  button.addEventListener("click", () => {
    const side = button.dataset.histRetry;
    const layer = histCompare.layers[side];
    if (!histCompare.active || !layer) return;
    histCompare.state[side] = "loading";
    renderHistStatus();
    layer.redraw();
  });
}

const groups = {
  museum: L.layerGroup().addTo(map),
  info: L.layerGroup().addTo(map),
  stay: L.layerGroup().addTo(map),
  bike: L.layerGroup().addTo(map),
  rail: L.layerGroup().addTo(map),
  // Observed pedestrian activity is opt-in and analytically separate from POI counts.
  pedestrian: L.layerGroup(),
  // Context layer is opt-in and intentionally excluded from lens analytics.
  park: L.layerGroup(),
  // Research evidence is opt-in: populate HATI but keep it off the map until requested.
  heat: L.layerGroup(),
  // Granted urban licences are opt-in and administratively separate: off the map
  // until requested, never counted into the POI metrics.
  licences: L.layerGroup(),
};

// [K12-R1 TEST-ONLY — issue #97 / review 5571780753] `thin`: while the user is
// actively DRAGGING the map (not zoom, not a programmatic camera move, not a marker
// drag), hide only the POI CLUSTER ICONS so the ~195 DOM cluster markers are not
// re-laid-out/painted during the gesture, then restore them the instant the drag
// ends. The basemap, admin lattice and the Lens stay visible, so spatial orientation
// is preserved; the clusters fade back in on release. A FOCUSED cluster is never
// hidden (keyboard/screen-reader safety), and the simplification is removed on EVERY
// termination path (dragend, inertia/moveend, zoom, blur, tab-hide, pointer/touch
// cancel) so the map is never left in the k12-panning state. No evidence is ever
// permanently removed. Gated/test-only until A/B-measured and UX-approved; never a
// production default here.
if (k12PanOpts.has("thin")) {
  try {
    const st = document.createElement("style");
    st.textContent =
      ".k12-panning .poi-cluster-icon:not(:focus){display:none!important}" +
      ".k12-reappear .poi-cluster-icon{animation:k12ClusterFade .18s ease-out}" +
      "@keyframes k12ClusterFade{from{opacity:0}to{opacity:1}}" +
      "@media (prefers-reduced-motion:reduce){.k12-reappear .poi-cluster-icon{animation:none}}";
    document.head.appendChild(st);
    const container = () => map.getContainer();
    let reappearTimer = null;
    const thinOn = () => container().classList.add("k12-panning");
    const thinOff = () => {
      const c = container();
      if (!c.classList.contains("k12-panning")) return;
      c.classList.remove("k12-panning");
      c.classList.add("k12-reappear"); // smooth fade-in (post-drag; no perf cost during pan)
      clearTimeout(reappearTimer);
      reappearTimer = setTimeout(() => c.classList.remove("k12-reappear"), 240);
    };
    map.on("dragstart", thinOn); // user map drag only
    map.on("dragend", thinOff);
    map.on("moveend", thinOff); // inertia end / any settle
    map.on("zoomstart", thinOff); // a drag that becomes a zoom
    window.addEventListener("blur", thinOff); // window/app blur mid-drag
    document.addEventListener("visibilitychange", thinOff); // tab hidden mid-drag
    container().addEventListener("pointercancel", thinOff, true);
    container().addEventListener("touchcancel", thinOff, true);
    // Expose a read-only state probe for the acceptance tests (gated flag only).
    window.__K12_THIN__ = { active: () => container().classList.contains("k12-panning") };
  } catch (e) {}
}

let poiPoints = [];
let deploymentPoiRecordsReady = false;
let loadedPoiSourceStatus = {};
let loadedPoiVersion = null;
let loadedPoiLiveRetrievedAt = null;
// What a live read of the committed accommodation crosswalk states about itself.
// Reproducible by construction: see js/data.js.
let loadedStayRegisterVersion = null;
let hatiSourceVersion = null;
let lastShapeComparison = null;
let spatialGeographyReady = null;
// Custom polygon analysis geometry (#187 Phase 3). DECLARED HERE, with the other
// module state, not beside the polygon controller far below. `let` bindings are
// in their temporal dead zone until the declaration RUNS, and the hoisted
// functions that read them — activeAnalysisGeometry, polygonIsActiveGeometry —
// are called during start-up by the halo, the scope rail and the statistics.
// Declared late, those early calls threw a ReferenceError and silently took out
// the halo render.
let geometryMode = ANALYSIS_GEOMETRY.CIRCLE;
let polygonVertices = [];       // the committed ring, as {lat, lon}
let polygonDraft = [];          // vertices accumulated while drawing
let polygonDrawing = false;
let polygonEditing = false;
let polygonEditDraft = [];
let polygonEditSelected = null;
let spatialToolsOpen = false;
let mapNavigationOpen = false;
let requestedMapTool = "move";
let mapMoveError = false;
let lensDrag = null;
let vertexDrag = null;
let suppressMapClick = false;
let polygonGeometry = null;     // frozen createPolygonGeometry() result, or null
let polygonDraftLayers = [];
// Each lens owns its committed shape and any unfinished work. The scalar values
// above are the active lens's editing workspace; switching lenses stores and
// restores that workspace without changing the other lens.
const polygonLensState = {
  A: { mode: ANALYSIS_GEOMETRY.CIRCLE, vertices: [], geometry: null, draft: [], drawing: false, editing: false, editDraft: [], selected: null },
  B: { mode: ANALYSIS_GEOMETRY.CIRCLE, vertices: [], geometry: null, draft: [], drawing: false, editing: false, editDraft: [], selected: null },
};
function savePolygonLens(which) {
  polygonLensState[which] = { mode: geometryMode, vertices: polygonVertices, geometry: polygonGeometry,
    draft: polygonDraft, drawing: polygonDrawing, editing: polygonEditing,
    editDraft: polygonEditDraft, selected: polygonEditSelected };
}
function loadPolygonLens(which) {
  const state = polygonLensState[which];
  geometryMode = state.mode; polygonVertices = state.vertices; polygonGeometry = state.geometry;
  polygonDraft = state.draft; polygonDrawing = state.drawing; polygonEditing = state.editing;
  polygonEditDraft = state.editDraft; polygonEditSelected = state.selected;
}
function polygonStateFor(which) {
  if (which === active) savePolygonLens(which);
  return polygonLensState[which];
}
const polygonPane = map.createPane("lensPolygonPane");
polygonPane.style.zIndex = "475";
const polygonLayerGroup = L.layerGroup().addTo(map);
const mapContextPanes = ["overlayPane", "hospitalityPane", "licencePane", "markerPane", "haloPane", "tooltipPane", "popupPane"]
  .map((name) => map.getPane(name));
const lensCentrePane = map.createPane("lensCentrePane");
lensCentrePane.style.zIndex = "601";

let pedestrianStations = [];
let pedestrianCounterLocations = [];
let pedestrianStatus = "unavailable";
let pedestrianMeta = {};
let parkPoints = [];
let parkStatus = "unavailable";
let hatiAssets = [];
let hatiStudyArea = null;
let hatiStudyDate = null;
let layerStatus = {};
let runtimeLayerMetadata = {};
// The rectangle the loaded rail layer says it was extracted with (null when the
// loaded layer states none). It is verified against the extraction contract in
// js/extraction-bounds.js before any Lens circle is judged against it.
let railExtractionRecord = null;
// What the loaded accommodation layer states about its own composition: the
// editions of the register and the callejero it was built from, and how far the
// published subset is from the register. Null when the loaded layer states
// nothing, and then nothing is claimed.
let stayComposition = null;
let stayKindFilter = "all";
// Which rail network the map represents and the Lens counts: "all", "metro"
// or "cercanias". It narrows the SAME published rail layer; it never merges
// the two networks into one figure and never adds a station to either.
let railModeFilter = "all";
const railModeMapVisible = { metro: true, cercanias: true };
const radii = createLensRadii();
let active = "A";
let bEnabled = false;
// K4 shell state (modes, rail, drawer). Declared here, populated by the K4 block
// below, so refresh() can call renderScopeRail() without a temporal-dead-zone hazard.
const shell = {
  modes: null,
  i18n: null,
  registry: null,
  registryFailed: false,
  signature: "",
  reading: "citizen",
  drawerFilter: null,
  drawerOpener: null,
  modeScrollPositions: { PLACE: 0, COMPARE: 0, CITY: 0 },
};
// M2 question explorer state (see the M2 block near the end of this file). Declared
// here because refresh() can reach questionExplorerNotify() before that block runs.
const questionExplorer = { module: null, view: null, request: null, registry: null, parts: null, dossierRequest: null, dossierUrls: [], lastDossier: null };
let lensBHasBeenInitialized = false;
let timestep = "15:00";

const defaults = { A: [40.4149, -3.69], B: [40.4224, -3.7037] };

function markerIcon(cls) {
  const size = matchMedia("(pointer:coarse)").matches ? 44 : 32;
  return L.divIcon({
    className: "lens-centre-handle",
    html: `<div class="lens-centre-hit"><div class="marker-center marker-${cls}"></div></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const lenses = {
  A: {
    marker: L.marker(defaults.A, { pane: "lensCentrePane", icon: markerIcon("a"), zIndexOffset: 1000, alt: "Lens A" }).addTo(map),
    circle: L.circle(defaults.A, {
      radius: radii.A,
      pane: "lensPane",
      className: "lens-boundary lens-boundary-a",
      color: "#123b5f",
      weight: 3,
      opacity: 1,
      fillColor: "#3da8ff",
      fillOpacity: 0.1,
      dashArray: "10 8",
    }).addTo(map),
  },
  B: {
    marker: L.marker(defaults.B, { pane: "lensCentrePane", icon: markerIcon("b"), zIndexOffset: 1000, alt: "Lens B" }),
    circle: L.circle(defaults.B, {
      radius: radii.B,
      pane: "lensPane",
      className: "lens-boundary lens-boundary-b",
      color: "#00768f",
      weight: 3,
      opacity: 1,
      fillColor: "#43d7ff",
      fillOpacity: 0.09,
      dashArray: "10 8",
    }),
  },
};

// Eight reusable Leaflet SVG markers form the screen-space halo. Each marker is
// anchored at its radial bar origin and recomputed from the live map projection.
const HALO_INNER_GAP_PX = HALO_RADIAL_GEOMETRY.RADIAL_GAP;
const HALO_FULL_TRACK_PX = HALO_RADIAL_GEOMETRY.MAX_BAR_LENGTH;
const HALO_COMPACT_TRACK_PX = HALO_FULL_TRACK_PX;
const HALO_SVG_CENTER = Object.freeze({ x: 110, y: 70 });
const HALO_ICON_SIZE = Object.freeze([220, 140]);
const HALO_MIN_SLOT_SEPARATION_PX = 40;
const comparisonHalos = { A: {}, B: {} };
let haloEnabled = true;
let lastHaloComparison = null;
let haloVisibilityReason = "";
let focusedHaloMetric = null;
let selectedHaloMetric = null;
// Authoritative comparison state objects the Comparison Bridge reads, captured
// by renderCompare() so the Bridge, the table and the halo all interpret one
// metric identically. mobility uses the panel pair-state (which withholds under
// unequal windows), never the halo's density state.
let lastBridgeStates = null;
let lastBridgeContext = null;
// Query-gated browser-regression ONLY: deterministic authoritative comparison
// evidence. Stays null in production (the gated __HALO_REGRESSION__ seam is the
// only writer), so renderCompare() uses live stats exactly as before. When set,
// renderCompare() feeds these {value, sourceState} pairs (and optional aoiState)
// into the SAME production builders and renderers, so tests can exercise the
// unequal-window Mobility contract without depending on the deploy-only
// data/runtime_poi.json artifact. It never adds a parallel render path.
let comparisonEvidenceOverride = null;

// Deterministic reference DENSITIES for the perimeter bars, computed from the
// loaded dataset (not the live Lens radius) so a bar's scale semantics never
// change merely because the geography changes. The reference population is the
// SAME population the raw counts are drawn from — visiblePoiPoints() — so when an
// accommodation category filter narrows the represented stays, its reference
// density is recomputed from the same filtered population. Cached per filter key;
// tests and the regression seam may inject their own references instead.
const haloReferenceByFilter = new Map();
let haloUtciBand = null;
function getHaloReferences() {
  const key = stayKindFilter || "all";
  if (!haloReferenceByFilter.has(key)) {
    haloReferenceByFilter.set(key, computeHaloReferenceScales(visiblePoiPoints()));
  }
  return haloReferenceByFilter.get(key);
}
function getHaloUtciBand() {
  if (!haloUtciBand) haloUtciBand = deriveHaloUtciBand(hatiAssets);
  return haloUtciBand;
}

function haloIcon(which, metric) {
  const html = `<svg class="halo-glyph halo-${which.toLowerCase()} halo-slot-${metric.slot}" viewBox="0 0 220 140" width="220" height="140" data-metric="${metric.id}" role="button" tabindex="0" aria-pressed="false" aria-label="Lens ${which}, ${metric.label}; focus to compare this metric" style="--halo-thickness:${HALO_RADIAL_GEOMETRY.BAR_THICKNESS}px">
    <line class="halo-track"/>
    <line class="halo-fill"/>
    <circle class="halo-zero" r="3.2"/>
    <g class="halo-abstain" style="display:none"><line class="halo-state-track"/><text class="halo-state-mark"></text></g>
    <circle class="halo-qualified-mark" r="2"/>
    <text class="halo-value"></text>
    <text class="halo-label"></text>
  </svg>`;
  return L.divIcon({ className: "comparison-halo-icon", html, iconSize: HALO_ICON_SIZE, iconAnchor: [HALO_SVG_CENTER.x, HALO_SVG_CENTER.y] });
}

for (const which of ["A", "B"]) {
  for (const metric of HALO_METRICS) {
    const marker = L.marker(lenses[which].marker.getLatLng(), {
      pane: "haloPane", interactive: true, keyboard: false, bubblingMouseEvents: false,
      title: `Lens ${which}, ${metric.label}`, icon: haloIcon(which, metric), zIndexOffset: 0,
    });
    marker._haloMetric = metric.id;
    marker._haloLens = which;
    marker.on("add", () => {
      cacheHaloNodes(marker);
      bindHaloMetricFocus(marker);
      if (lastHaloComparison) updateHaloGlyph(marker, lastHaloComparison.metrics[marker._haloMetric]);
    });
    marker.on("mouseover", () => setHaloMetricFocus(metric.id, which));
    marker.on("mouseout", () => setHaloMetricFocus(null, which));
    marker.on("click", () => setHaloMetricFocus(metric.id, which, true));
    marker.on("remove", () => setHaloMetricFocus(null, which));
    comparisonHalos[which][metric.id] = marker;
  }
}

function cacheHaloNodes(marker) {
  const root = marker.getElement?.();
  if (!root) return;
  marker._haloNodes = {
    svg: root.querySelector(".halo-glyph"),
    track: root.querySelector(".halo-track"),
    fill: root.querySelector(".halo-fill"),
    zero: root.querySelector(".halo-zero"),
    abstain: root.querySelector(".halo-abstain"),
    stateTrack: root.querySelector(".halo-state-track"),
    state: root.querySelector(".halo-state-mark"),
    qualifier: root.querySelector(".halo-qualified-mark"),
    value: root.querySelector(".halo-value"),
    label: root.querySelector(".halo-label"),
  };
}

function bindHaloMetricFocus(marker) {
  const svg = marker._haloNodes?.svg;
  if (!svg || svg._haloFocusBound) return;
  svg._haloFocusBound = true;
  svg.addEventListener("focus", () => setHaloMetricFocus(marker._haloMetric, marker._haloLens));
  svg.addEventListener("blur", () => setHaloMetricFocus(null, marker._haloLens));
  svg.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setHaloMetricFocus(marker._haloMetric, marker._haloLens, true);
    }
    if (event.key === "Escape") {
      selectedHaloMetric = null;
      setHaloMetricFocus(null, marker._haloLens);
    }
  });
}

function setHaloMetricFocus(metricId, sourceLens, selected = false) {
  if (metricId && lastBridgeContext?.spatial && !shapeMetricFocusable(lastBridgeContext.spatial.rows[metricId])) return;
  if (selected && metricId) selectedHaloMetric = selectedHaloMetric === metricId ? null : metricId;
  focusedHaloMetric = metricId || selectedHaloMetric || null;
  for (const which of ["A", "B"]) for (const marker of Object.values(comparisonHalos[which])) {
    const svg = marker._haloNodes?.svg;
    if (!svg) continue;
    const focused = focusedHaloMetric && marker._haloMetric === focusedHaloMetric;
    svg.classList.toggle("halo-metric-focused", Boolean(focused));
    svg.classList.toggle("halo-metric-deemphasized", Boolean(focusedHaloMetric && !focused));
    svg.setAttribute("aria-pressed", selectedHaloMetric === marker._haloMetric ? "true" : "false");
  }
  document.querySelectorAll(".comparetable tr[data-halo-metric]").forEach((row) => {
    const focused = Boolean(focusedHaloMetric && row.dataset.haloMetric === focusedHaloMetric);
    row.classList.toggle("halo-metric-row-focused", focused);
    if (focused) row.setAttribute("aria-current", "true"); else row.removeAttribute("aria-current");
    const button = row.querySelector(".cmp-metric-focus");
    if (button) button.setAttribute("aria-pressed", selectedHaloMetric === row.dataset.haloMetric ? "true" : "false");
  });
  document.querySelectorAll(".cb-picker-button[data-bridge-metric]").forEach((button) => {
    button.setAttribute("aria-pressed", selectedHaloMetric === button.dataset.bridgeMetric ? "true" : "false");
  });
  renderComparisonBridge();
  applyDecisionInsightFocus();
  applySpatialSensitivityFocus();
  window.dispatchEvent(new CustomEvent("halo:metricfocus", { detail: { metricId: focusedHaloMetric, lens: sourceLens || null, selected: Boolean(focusedHaloMetric && selectedHaloMetric === focusedHaloMetric) } }));
}

// --- Comparison Bridge -----------------------------------------------------
//
// The Bridge is the FOCUSED reading of one metric inside the Lens A ↔ Lens B
// panel: Lens A value, Lens B value, and the single observed B − A (or an
// explicit withheld reason). It reads buildComparisonBridgeModel() over the same
// authoritative state objects the table renders, so the two never disagree. It
// carries no score, rank or winner/loser language; a positive delta is only
// arithmetic direction.
//
// Localization is dictionary-backed through the shared createI18n mechanism, but
// the Bridge follows the DOCUMENT language so it stays coherent with the English
// comparison panel it lives in. The Spanish dictionary exists (and is exercised
// by the unit tests), ready if the document language ever changes.
const BRIDGE_DICTIONARIES = Object.freeze({
  en: Object.freeze({
    empty: "Focus a halo metric to compare Lens A and Lens B",
    lensA: "Lens A", lensB: "Lens B",
    observedDelta: "Observed B−A", difference: "Difference",
    comparable: "Comparable", withheld: "Withheld", locked: "Locked",
    na: "N/A", off: "OFF",
    pickerAria: "Metric to compare",
    "picker.tourism": "Tourism", "picker.stays": "Stays",
    "picker.mobility": "Mobility", "picker.utci": "UTCI",
    "metric.tourism": "Tourism POIs", "metric.stays": "Hotels & stays",
    "metric.mobility": "Mobility nodes", "metric.utci": "Mean UTCI",
    "unit.tourism": "POIs", "unit.stays": "stays", "unit.mobility": "nodes",
    "unit.density": "records/km²",
    "basis.raw-counts": "raw represented counts",
    "basis.density": "represented-record density",
    "basis.celsius": "model-derived Celsius",
    "reason.different-window-sizes": "different window sizes",
    "reason.extraction-bounds": "Lens extends beyond the Metro/Cercanías extraction area",
    "reason.aoi-crosses": "circle crosses Madrid AOI",
    "reason.aoi-outside": "circle outside Madrid AOI",
    "reason.aoi-unavailable": "AOI unavailable",
    "reason.source-incompatible": "source states incompatible",
    "reason.layer-off": "layer off",
    "reason.no-evidence": "evidence unavailable",
    "reason.timesteps-differ": "different timesteps",
    // --- Decision Insight V1 ---
    // The Insight shares this dictionary with the Bridge on purpose: a withheld
    // reason, a metric name and a unit resolve through the SAME key on both
    // surfaces, so their wording can never drift apart.
    "insight.title": "Decision Insight",
    "insight.status.available": "Observed contrasts",
    "insight.status.limited": "Limited comparable evidence",
    "insight.status.unavailable": "No comparable evidence",
    "insight.subtitle": "descriptive evidence only",
    "insight.guard.descriptive-only": "Observed comparison only · no ordering or recommendation",
    "insight.bMinusA": "B − A",
    "insight.qualifier.model-derived": "model-derived",
    "insight.unit.count.tourism": "records",
    "insight.unit.count.stays": "catalogue records",
    "insight.unit.count.mobility": "nodes",
    "insight.unit.density.tourism": "records/km²",
    "insight.unit.density.stays": "catalogue records/km²",
    // --- Spatial Window Sensitivity V1 ---
    // Shares this dictionary with the Bridge and the Insight on purpose: a
    // metric name, a unit and a withheld reason resolve through the SAME key on
    // every surface, so the baseline reading, the scenario reading and the
    // focused Bridge can never word the same state differently.
    //
    // The copy deliberately avoids forecast vocabulary. A scenario is an
    // ALTERNATIVE ANALYTICAL WINDOW, never a predicted, expected, projected or
    // future Madrid, and a transition is an observed sensitivity of the reading,
    // never an impact, effect or cause.
    "ss.title": "Spatial sensitivity",
    "ss.subtitle": "alternative analytical window",
    "ss.empty": "No baseline captured. Capture the current comparison, then change a Lens radius to see whether the reading holds.",
    "ss.capture": "Capture current comparison",
    "ss.recapture": "Capture current as new baseline",
    "ss.reset": "Reset baseline",
    "ss.baseline": "Baseline window",
    "ss.scenario": "Scenario window",
    "ss.readingBaseline": "Baseline",
    "ss.readingScenario": "Scenario",
    "ss.windowUnchanged": "Scenario window matches the baseline window",
    "ss.notice.center-changed": "Baseline invalidated · Lens location changed",
    "ss.notice.evidence-changed": "Baseline invalidated · evidence configuration changed",
    // "Stable under this window change" is deliberately NOT "robust": the
    // project defines no statistical robustness test, so the wording claims only
    // what was observed between these two selected windows.
    "ss.status.STABLE": "Stable under this window change",
    "ss.status.MIXED": "Sensitive to window choice",
    "ss.status.LIMITED": "Insufficient comparable evidence",
    "ss.status.EVIDENCE_CHANGED": "Evidence configuration changed",
    "ss.transition.UNCHANGED_COMPARABLE": "Relationship unchanged",
    "ss.transition.DIRECTION_CHANGED": "B − A direction changed",
    "ss.transition.BASIS_CHANGED": "Basis changed",
    "ss.transition.BECAME_WITHHELD": "Comparison became withheld",
    "ss.transition.BECAME_COMPARABLE": "Comparison became available",
    "ss.transition.WITHHELD_UNCHANGED": "Comparison withheld in both windows",
    "ss.transition.WITHHELD_REASON_CHANGED": "Withheld reason changed",
    "ss.transition.EVIDENCE_CHANGED": "Evidence configuration changed",
    "ss.changedBy": "Observed comparison changed by",
    "ss.noNumericChange": "numeric change withheld · different comparison bases",
    "ss.guard.window-sensitivity-only": "Alternative analytical window · not a forecast and not a causal effect",
    "ss.a11y.captured": "Baseline window captured.",
    "ss.a11y.reset": "Baseline removed. No baseline captured.",
  }),
  es: Object.freeze({
    empty: "Enfoca una métrica del halo para comparar la Lente A y la Lente B",
    lensA: "Lente A", lensB: "Lente B",
    observedDelta: "B−A observado", difference: "Diferencia",
    comparable: "Comparable", withheld: "Retenido", locked: "Fijado",
    na: "N/D", off: "APAG.",
    pickerAria: "Métrica que comparar",
    "picker.tourism": "Turismo", "picker.stays": "Estancias",
    "picker.mobility": "Movilidad", "picker.utci": "UTCI",
    "metric.tourism": "POI turísticos", "metric.stays": "Hoteles y alojamientos",
    "metric.mobility": "Nodos de movilidad", "metric.utci": "UTCI media",
    "unit.tourism": "POI", "unit.stays": "aloj.", "unit.mobility": "nodos",
    "unit.density": "registros/km²",
    "basis.raw-counts": "recuentos representados brutos",
    "basis.density": "densidad de registros representados",
    "basis.celsius": "grados Celsius derivados del modelo",
    "reason.different-window-sizes": "tamaños de ventana distintos",
    "reason.extraction-bounds": "la Lente excede el área de extracción de Metro/Cercanías",
    "reason.aoi-crosses": "el círculo cruza el AOI de Madrid",
    "reason.aoi-outside": "círculo fuera del AOI de Madrid",
    "reason.aoi-unavailable": "AOI no disponible",
    "reason.source-incompatible": "estados de fuente incompatibles",
    "reason.layer-off": "capa desactivada",
    "reason.no-evidence": "evidencia no disponible",
    "reason.timesteps-differ": "pasos de tiempo distintos",
    // --- Decision Insight V1 ---
    "insight.title": "Lectura de decisión",
    "insight.status.available": "Contrastes observados",
    "insight.status.limited": "Evidencia comparable limitada",
    "insight.status.unavailable": "Sin evidencia comparable",
    "insight.subtitle": "solo evidencia descriptiva",
    "insight.guard.descriptive-only": "Comparación observada · sin ordenación ni recomendación",
    "insight.bMinusA": "B − A",
    "insight.qualifier.model-derived": "derivado del modelo",
    "insight.unit.count.tourism": "registros",
    "insight.unit.count.stays": "registros de catálogo",
    "insight.unit.count.mobility": "nodos",
    "insight.unit.density.tourism": "registros/km²",
    "insight.unit.density.stays": "registros de catálogo/km²",
    // --- Spatial Window Sensitivity V1 ---
    "ss.title": "Sensibilidad espacial",
    "ss.subtitle": "ventana analítica alternativa",
    "ss.empty": "Sin línea base capturada. Captura la comparación actual y después cambia el radio de una lente para ver si la lectura se mantiene.",
    "ss.capture": "Capturar la comparación actual",
    "ss.recapture": "Capturar la actual como nueva línea base",
    "ss.reset": "Restablecer la línea base",
    "ss.baseline": "Ventana de línea base",
    "ss.scenario": "Ventana de escenario",
    "ss.readingBaseline": "Línea base",
    "ss.readingScenario": "Escenario",
    "ss.windowUnchanged": "La ventana del escenario coincide con la de la línea base",
    "ss.notice.center-changed": "Línea base invalidada · la ubicación de la lente cambió",
    "ss.notice.evidence-changed": "Línea base invalidada · la configuración de evidencia cambió",
    "ss.status.STABLE": "Estable ante este cambio de ventana",
    "ss.status.MIXED": "Sensible a la elección de ventana",
    "ss.status.LIMITED": "Evidencia comparable insuficiente",
    "ss.status.EVIDENCE_CHANGED": "La configuración de evidencia cambió",
    "ss.transition.UNCHANGED_COMPARABLE": "Relación sin cambios",
    "ss.transition.DIRECTION_CHANGED": "El signo de B − A cambió",
    "ss.transition.BASIS_CHANGED": "La base de comparación cambió",
    "ss.transition.BECAME_WITHHELD": "La comparación pasó a retenida",
    "ss.transition.BECAME_COMPARABLE": "La comparación pasó a disponible",
    "ss.transition.WITHHELD_UNCHANGED": "Comparación retenida en ambas ventanas",
    "ss.transition.WITHHELD_REASON_CHANGED": "El motivo de retención cambió",
    "ss.transition.EVIDENCE_CHANGED": "La configuración de evidencia cambió",
    "ss.changedBy": "La comparación observada cambió en",
    "ss.noNumericChange": "cambio numérico retenido · bases de comparación distintas",
    "ss.guard.window-sensitivity-only": "Ventana analítica alternativa · no es una previsión ni un efecto causal",
    "ss.a11y.captured": "Ventana de línea base capturada.",
    "ss.a11y.reset": "Línea base eliminada. Sin línea base capturada.",
  }),
});
let bridgeI18n = null;
function bridgeDocLanguage() {
  return String(document.documentElement.lang || "en").toLowerCase().split("-")[0];
}
function bridgeT(key) {
  if (bridgeI18n) return bridgeI18n.t(key);
  const lang = bridgeDocLanguage();
  const dict = BRIDGE_DICTIONARIES[lang] || BRIDGE_DICTIONARIES.en;
  return dict[key] ?? BRIDGE_DICTIONARIES.en[key] ?? key;
}
import(moduleUrl("i18n.js")).then((module) => {
  bridgeI18n = module.createI18n(BRIDGE_DICTIONARIES, bridgeDocLanguage());
  renderComparisonBridge();
  renderDecisionInsight();
  renderSpatialSensitivity();
}).catch(() => { /* fallback translator keeps the Bridge working */ });

function bridgeDeltaText(relationship) {
  const value = relationship.deltaValue;
  const sign = value > 0 ? "+" : "";
  if (relationship.deltaKind === "temperature") return `${sign}${value.toFixed(1)}°C`;
  if (relationship.deltaKind === "density") return `${sign}${value.toFixed(1)} ${bridgeT("unit.density")}`;
  return `${sign}${value}`;
}
function bridgeSideValueText(side) {
  if (side.evidence === "OFF") return bridgeT("off");
  if (side.evidence === "N_A") return bridgeT("na");
  if (side.evidence === "WITHHELD_EXTRACTION") return bridgeT("withheld");
  return side.valueText;
}
// The single authoritative "Withheld · <reason>" text, from a withheldReasonCode.
// Both the Comparison Bridge qualifier and the table relationship cell use this,
// so one metric state yields one reason wherever it is shown.
function bridgeWithheldText(withheldReasonCode) {
  return `${bridgeT("withheld")} · ${bridgeT(`reason.${withheldReasonCode}`)}`;
}
function bridgeSideSubText(model, side) {
  if (model.kind === "temperature") return "";
  if (side.evidence !== "VALID" && side.evidence !== "ZERO") return "";
  const unit = bridgeT(`unit.${model.metricId}`);
  if (side.densityValue != null) return `${unit} · ${side.densityValue.toFixed(1)} ${bridgeT("unit.density")}`;
  return unit;
}
function bridgeRadiusText(side) {
  return side.radiusM != null ? `r ${formatLensRadius(side.radiusM)}` : "";
}
function shapeMetricFocusable(row) {
  return row && (row.sides.A.value != null || row.sides.B.value != null);
}

function renderComparisonBridge() {
  const host = document.getElementById("comparisonBridge");
  if (!host) return;
  const empty = document.getElementById("comparisonBridgeEmpty");
  const block = document.getElementById("comparisonBridgeMetric");
  const a11y = document.getElementById("comparisonBridgeA11y");
  const metricId = focusedHaloMetric;
  const spatial = lastBridgeContext?.spatial;
  const spatialRow = spatial?.rows[metricId];
  const picker = document.getElementById("comparisonBridgePicker");
  if (picker) picker.setAttribute("aria-label", bridgeT("pickerAria"));
  document.querySelectorAll(".cb-picker-button[data-bridge-metric]").forEach((button) => {
    button.textContent = bridgeT(`picker.${button.dataset.bridgeMetric}`);
    button.disabled = Boolean(spatial && !shapeMetricFocusable(spatial.rows[button.dataset.bridgeMetric]));
    button.setAttribute("aria-pressed", selectedHaloMetric === button.dataset.bridgeMetric ? "true" : "false");
  });
  const state = metricId && lastBridgeStates ? lastBridgeStates[metricId] : null;
  const model = spatialRow ? buildComparisonBridgeModel({ metricId, spatialRow })
    : state && lastBridgeContext
      ? buildComparisonBridgeModel({ metricId, state, radiusMode: lastBridgeContext.radiusMode, radii: lastBridgeContext.radii })
      : null;
  if (!model) {
    empty.textContent = spatial ? shapeText("focusPrompt") : bridgeT("empty");
    empty.hidden = false;
    block.hidden = true;
    host.removeAttribute("data-locked");
    if (a11y) a11y.textContent = "";
    return;
  }
  empty.hidden = true;
  block.hidden = false;
  const locked = selectedHaloMetric === metricId;
  host.setAttribute("data-locked", locked ? "true" : "false");
  const lockEl = document.getElementById("cbLock");
  lockEl.textContent = bridgeT("locked");
  lockEl.hidden = !locked;
  document.getElementById("cbMetricName").textContent = bridgeT(`metric.${metricId}`);
  document.getElementById("cbLensALabel").textContent = bridgeT("lensA");
  document.getElementById("cbLensBLabel").textContent = bridgeT("lensB");
  for (const [which, side] of [["A", model.a], ["B", model.b]]) {
    const details = spatialRow ? shapeSideText(spatialRow, which).split("\n") : null;
    document.getElementById(`cbValue${which}`).textContent = details ? details[0] : bridgeSideValueText(side);
    document.getElementById(`cbSub${which}`).textContent = details ? details.slice(1).join(" · ") : bridgeSideSubText(model, side);
    document.getElementById(`cbRadius${which}`).textContent = spatialRow
      ? shapeAreaLabel(which, spatial.areas[which]) : bridgeRadiusText(side);
  }
  const relLabel = document.getElementById("cbRelLabel");
  const relValue = document.getElementById("cbRelValue");
  const qualifier = document.getElementById("cbQualifier");
  const rel = model.relationship;
  let relValueText;
  let qualifierText;
  if (rel.comparable) {
    relLabel.textContent = bridgeT("observedDelta");
    relValueText = spatialRow ? shapeDeltaText(spatialRow) : bridgeDeltaText(rel);
    relValue.textContent = relValueText;
    host.setAttribute("data-relationship", "comparable");
    qualifierText = `${bridgeT("comparable")} · ${bridgeT(`basis.${rel.basisCode}`)}`;
  } else {
    relLabel.textContent = bridgeT("difference");
    relValueText = bridgeT("withheld");
    relValue.textContent = relValueText;
    host.setAttribute("data-relationship", "withheld");
    qualifierText = spatialRow ? shapeText(rel.withheldReasonCode) : bridgeWithheldText(rel.withheldReasonCode);
  }
  qualifier.textContent = qualifierText;
  if (a11y) {
    const sideSentence = (label, side, model2, which) => {
      if (spatialRow) return `${shapeAreaLabel(which, spatial.areas[which])}, ${shapeSideText(spatialRow, which).replaceAll("\n", ", ")}`;
      const value = bridgeSideValueText(side);
      const sub = bridgeSideSubText(model2, side);
      const radius = bridgeRadiusText(side);
      return `${label} ${value}${sub ? `, ${sub}` : ""}${radius ? `, ${radius}` : ""}`;
    };
    a11y.textContent = `${bridgeT(`metric.${metricId}`)}${locked ? ` (${bridgeT("locked")})` : ""}. `
      + `${sideSentence(bridgeT("lensA"), model.a, model, "A")}. `
      + `${sideSentence(bridgeT("lensB"), model.b, model, "B")}. `
      + `${rel.comparable ? bridgeT("observedDelta") : bridgeT("difference")} ${relValueText}. ${qualifierText}.`;
  }
}

// P2: the Bridge is now directly operable on touch and keyboard without asking
// readers to discover a small halo mark or open the full comparison table first.
// The controls only route into the existing focus/lock function; every value and
// comparability decision still comes from the authoritative Bridge model.
for (const button of document.querySelectorAll(".cb-picker-button[data-bridge-metric]")) {
  const metricId = button.dataset.bridgeMetric;
  button.addEventListener("mouseenter", () => setHaloMetricFocus(metricId, null));
  button.addEventListener("mouseleave", () => setHaloMetricFocus(null, null));
  button.addEventListener("focus", () => setHaloMetricFocus(metricId, null));
  button.addEventListener("blur", () => setHaloMetricFocus(null, null));
  button.addEventListener("click", () => setHaloMetricFocus(metricId, null, true));
  button.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    selectedHaloMetric = null;
    setHaloMetricFocus(null, null);
  });
}

// --- Decision Insight ------------------------------------------------------
//
// Decision Insight is the deterministic SYNTHESIS of the canonical comparison
// set: four short analytical clauses answering "what are the main observed
// contrasts between these two windows?" without the reader reconciling four
// table rows, two radii and the evidence limitations themselves.
//
// It renders buildDecisionInsightModel() over the SAME authoritative Bridge
// models the focused Bridge reads, so Halo, Bridge, Insight and table always
// agree. NO analytical branching and NO arithmetic live in this view layer:
// these functions turn model codes into localized text and nothing else.
//
// There is NO runtime LLM, generative service or network call anywhere in this
// path — every line is a dictionary template filled from an evidence state, so
// each rendered sentence is traceable to exactly one authoritative state.
//
// The copy is deliberately neutral: a signed B − A is arithmetic direction only.
// No ranking, no winner, no score, no composite, no causal claim.

// The numeric difference, with the unit the metric's own basis requires. Count
// basis prints the metric's records/nodes; density basis prints the represented
// per-km² unit the panel authorizes; UTCI prints Celsius.
function decisionInsightDeltaText(item) {
  const value = item.deltaValue;
  const sign = value > 0 ? "+" : "";
  if (item.deltaKind === "temperature") return `${sign}${value.toFixed(1)}°C`;
  if (item.deltaKind === "density") return `${sign}${value.toFixed(1)} ${bridgeT(`insight.unit.density.${item.metricId}`)}`;
  return `${sign}${value} ${bridgeT(`insight.unit.count.${item.metricId}`)}`;
}

// One relationship clause per metric. The WITHHELD clause reuses the Bridge's
// single authoritative bridgeWithheldText(), so a withheld Insight line and the
// focused Bridge qualifier are literally the same string. OFF, N/A and WITHHELD
// stay semantically distinct and none of them is ever rendered as a zero.
function decisionInsightRelationshipText(item) {
  if (item.state === "comparable") {
    const qualifier = item.evidenceQualifier ? ` · ${bridgeT(`insight.qualifier.${item.evidenceQualifier}`)}` : "";
    return `${bridgeT("insight.bMinusA")} ${decisionInsightDeltaText(item)}${qualifier}`;
  }
  if (item.state === "off") return bridgeT("off");
  if (item.state === "unavailable") return `${bridgeT("na")} · ${bridgeT(`reason.${item.withheldReasonCode}`)}`;
  return bridgeWithheldText(item.withheldReasonCode);
}

// The four canonical Bridge models for the current comparison state. The Insight
// consumes Bridge-level semantics; it never re-derives comparison rules.
function buildBridgeMetricModels() {
  const spatial = lastBridgeContext?.spatial;
  if (spatial) return Object.fromEntries(BRIDGE_METRIC_IDS.map((metricId) =>
    [metricId, buildComparisonBridgeModel({ metricId, spatialRow: spatial.rows[metricId] })]));
  if (!lastBridgeStates || !lastBridgeContext) return null;
  const models = {};
  for (const metricId of BRIDGE_METRIC_IDS) {
    models[metricId] = buildComparisonBridgeModel({
      metricId, state: lastBridgeStates[metricId],
      radiusMode: lastBridgeContext.radiusMode, radii: lastBridgeContext.radii,
    });
  }
  return models;
}

// Metric focus gives the matching item SUBTLE emphasis. Nothing is ever hidden
// and the other items stay fully readable: the Insight is not a second metric
// selector. It is informational, so it adds no tab stop, no interactive control
// and no aria-live chatter on pointer hover — the Bridge already owns the
// focused-metric announcement.
function applyDecisionInsightFocus() {
  const list = document.getElementById("decisionInsightItems");
  if (!list) return;
  list.dataset.hasFocus = focusedHaloMetric ? "true" : "false";
  for (const item of list.querySelectorAll(".di-item")) {
    const focused = Boolean(focusedHaloMetric && item.dataset.metricId === focusedHaloMetric);
    item.dataset.focused = focused ? "true" : "false";
    if (focused) item.setAttribute("aria-current", "true"); else item.removeAttribute("aria-current");
  }
}

function renderDecisionInsight() {
  const host = document.getElementById("decisionInsight");
  if (!host) return;
  const model = buildDecisionInsightModel({
    metricModels: buildBridgeMetricModels(),
    radiusMode: lastBridgeContext?.radiusMode,
    radii: lastBridgeContext?.radii,
  });
  if (!model) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  // Informational status only: it describes what comparative evidence exists,
  // never how "good" a lens is, and carries no number.
  host.dataset.status = model.status;
  document.getElementById("decisionInsightHeading").textContent = bridgeT("insight.title");
  document.getElementById("decisionInsightStatus").textContent = `${bridgeT(`insight.status.${model.status}`)} · ${bridgeT("insight.subtitle")}`;
  // Keyed by the model's own guardCode, so the safeguard copy is traceable to
  // the model rather than hardcoded in the view.
  document.getElementById("decisionInsightGuard").textContent = bridgeT(`insight.guard.${model.guardCode}`);
  const list = document.getElementById("decisionInsightItems");
  list.textContent = "";
  // model.items is already in FIXED canonical order and is never sorted by
  // magnitude; this loop must not reorder it.
  for (const item of model.items) {
    const row = document.createElement("li");
    row.className = "di-item";
    row.dataset.metricId = item.metricId;
    row.dataset.state = item.state;
    // Arithmetic direction, exposed for traceability only. It is deliberately
    // NOT colour-coded: a sign is not success or failure.
    row.dataset.direction = item.direction || "none";
    const name = document.createElement("span");
    name.className = "di-metric";
    // Same dictionary key the Bridge and the table use for this metric.
    name.textContent = bridgeT(`metric.${item.metricId}`);
    const relationship = document.createElement("span");
    relationship.className = "di-rel";
    const spatialRow = lastBridgeContext?.spatial?.rows[item.metricId];
    relationship.textContent = spatialRow ? shapeDeltaText(spatialRow) : decisionInsightRelationshipText(item);
    if (item.metricId === "tourism" && spatialRow?.basis === "density" && spatialRow.delta !== 0) {
      const { A, B } = spatialRow.sides;
      const count = A.value === B.value ? null : B.value > A.value ? "B" : "A";
      const density = spatialRow.delta > 0 ? "B" : "A";
      if (count && count !== density) {
        relationship.textContent = shellTemplate("compare.shape.moreCountHigherDensity", { count, density });
      }
    }
    row.append(name, relationship);
    list.append(row);
  }
  applyDecisionInsightFocus();
}

// --- Spatial Window Sensitivity --------------------------------------------
//
// A SENSITIVITY CHECK ON THE METHOD, not another view of the values.
//
// The user freezes the current configuration as the BASELINE window; the live
// configuration then becomes the SCENARIO window as they change Lens radii.
// This section reports how the EXISTING authoritative reading responded — stayed
// the same, changed B − A direction, changed comparison basis, became withheld
// or became available — for each canonical metric.
//
// Changing a radius changes which geography, and therefore which records, each
// Lens includes. It does NOT change Madrid. So nothing here is predicted,
// expected, projected or future, and no transition is an impact, an effect or a
// cause: a different reading under a different radius means the interpretation
// is SENSITIVE TO THE CHOSEN SPATIAL WINDOW. See
// docs/SPATIAL_WINDOW_SENSITIVITY_V1.md.
//
// V1 SCOPE IS RADII ONLY. A Lens CENTRE move is a different place, and an
// evidence-configuration change (HATI timestep, accommodation filter, source
// availability) is a different evidence universe; neither is radius
// sensitivity, so both INVALIDATE the baseline rather than being silently
// folded into it.
//
// The scenario side is rendered from the SAME authoritative Bridge models the
// Decision Insight reads, so it can never become an independent fifth
// interpretation of the current state. The baseline side is a frozen historical
// snapshot of structured MODEL state — never scraped DOM text.

// The captured baseline: an immutable structural snapshot, or null. Session/UI
// state only — there is deliberately no backend, no account and no storage
// infrastructure, so a page reload starts again with no baseline.
let spatialBaseline = null;
// Why a captured baseline was dropped ("center-changed" / "evidence-changed"),
// shown once until the user captures again. Null when there is nothing to say.
let spatialBaselineNotice = null;

// A fingerprint of the EVIDENCE CONTRACT behind the four canonical metrics. It
// changes when the evidence universe changes — not when a radius does — so the
// scenario layer can tell a spatial-window change apart from an
// evidence-configuration change. Lens radii and centres are deliberately ABSENT:
// the radius is the scenario, and the centre has its own invalidation rule.
function spatialEvidenceKey() {
  return [
    isHatiVisible() ? `hati:${timestep}` : "hati:off",
    `stay:${stayKindFilter}`,
    `railMode:${railModeFilter}`,
    `tourismSource:${combinedStatus(layerStatus, ["museums", "info"])}`,
    `staySource:${combinedStatus(layerStatus, ["stays"])}`,
    `mobilitySource:${combinedStatus(layerStatus, ["bikes", "rail"])}`,
    // The extraction contract the Mobility eligibility is judged against; the
    // circle itself (centre/radius) is the scenario, never part of this key.
    `mobilityExtraction:${LensExtractionBounds.CONTRACT_VERSION}:${LensExtractionBounds.recordMatchesContract(railExtractionRecord) ? "known" : "unknown"}`,
    // The gated regression seam substitutes the comparison evidence universe,
    // so switching it on or off is an evidence-configuration change too.
    `override:${comparisonEvidenceOverride ? "on" : "off"}`,
  ].join("|");
}

function spatialCurrentCenters() {
  return { A: centerOf("A"), B: centerOf("B") };
}

// Drop the baseline because it no longer describes the same analysis. This is
// not an error: it is the honest alternative to comparing two different places
// (or two different evidence universes) as if only the radius had changed.
function invalidateSpatialBaseline(reasonCode) {
  if (!spatialBaseline) return false;
  spatialBaseline = null;
  spatialBaselineNotice = reasonCode;
  return true;
}

// Guard run on every comparison render, BEFORE the model is built. V1 policy is
// INVALIDATE (not "mark incompatible") for both conditions, because a baseline
// that survived either change could be misread as pure radius sensitivity.
function enforceSpatialBaselineValidity() {
  if (!spatialBaseline) return;
  if (spatialBaselineCenterChanged(spatialBaseline.centers, spatialCurrentCenters())) {
    invalidateSpatialBaseline("center-changed");
    return;
  }
  if (spatialBaseline.evidenceKey !== spatialEvidenceKey()) invalidateSpatialBaseline("evidence-changed");
}

function spatialRadiiText(radii) {
  return radii
    ? `${bridgeT("lensA")} · ${formatLensRadius(radii.A)}  |  ${bridgeT("lensB")} · ${formatLensRadius(radii.B)}`
    : "";
}

// One side's reading, worded EXACTLY as the Bridge and the Insight word it: a
// comparable side reuses the Insight's own relationship clause, and a
// non-comparable side reuses the Bridge's single authoritative withheld text.
// OFF, N/A and WITHHELD therefore stay distinct here too, and none is ever
// rendered as a zero.
function spatialSideReadingText(side) {
  if (side.state === "comparable") return decisionInsightRelationshipText(side);
  if (side.state === "off") return bridgeT("off");
  if (side.state === "unavailable") return `${bridgeT("na")} · ${bridgeT(`reason.${side.withheldReasonCode}`)}`;
  return bridgeWithheldText(side.withheldReasonCode);
}

// The signed change in the OBSERVED comparison between the two windows, with the
// unit the shared basis requires. Only rendered where the model authorized it,
// and worded as an observation ("changed by"), never as an effect or a cause.
function spatialDeltaChangeText(item) {
  const value = item.deltaChange;
  const sign = value > 0 ? "+" : "";
  if (item.deltaChangeKind === "temperature") return `${sign}${value.toFixed(1)}°C`;
  if (item.deltaChangeKind === "density") return `${sign}${value.toFixed(1)} ${bridgeT(`insight.unit.density.${item.metricId}`)}`;
  return `${sign}${value} ${bridgeT(`insight.unit.count.${item.metricId}`)}`;
}

// The supporting line under a transition. BASIS_CHANGED names the two bases so
// the abstention is explainable ("raw represented counts → represented-record
// density") and explicitly says the numeric change is withheld; a compatible
// transition reports the observed change with correct units. Everything else
// adds nothing, because the transition label already said it.
function spatialTransitionDetailText(item) {
  if (item.transitionCode === "BASIS_CHANGED") {
    return `${bridgeT(`basis.${item.baseline.basisCode}`)} → ${bridgeT(`basis.${item.scenario.basisCode}`)} · ${bridgeT("ss.noNumericChange")}`;
  }
  // A zero change needs no sentence: the transition label already says the
  // relationship is unchanged, and the two readings are printed side by side,
  // so "changed by 0" would only add noise.
  if (item.deltaChange == null || item.deltaChange === 0) return "";
  const qualifier = item.scenario.evidenceQualifier ? ` · ${bridgeT(`insight.qualifier.${item.scenario.evidenceQualifier}`)}` : "";
  return `${bridgeT("ss.changedBy")} ${spatialDeltaChangeText(item)}${qualifier}`;
}

// Metric focus gives the matching item SUBTLE emphasis, reusing the existing
// shared focus state. Nothing is hidden and no item becomes interactive: this
// section is informational, not a second metric selector.
function applySpatialSensitivityFocus() {
  const list = document.getElementById("spatialSensitivityItems");
  if (!list) return;
  list.dataset.hasFocus = focusedHaloMetric ? "true" : "false";
  for (const item of list.querySelectorAll(".ss-item")) {
    const focused = Boolean(focusedHaloMetric && item.dataset.metricId === focusedHaloMetric);
    item.dataset.focused = focused ? "true" : "false";
    if (focused) item.setAttribute("aria-current", "true"); else item.removeAttribute("aria-current");
  }
}

// Announcements are DISCRETE ONLY. Capture, reset and invalidation are single
// user actions and are announced; the per-metric values stay visually live but
// are never announced, so dragging a radius slider cannot flood assistive
// technology with a stream of partial readings.
function announceSpatialSensitivity(message) {
  const region = document.getElementById("spatialSensitivityA11y");
  if (region) region.textContent = message;
}

function spatialSensitivityRow(item) {
  const row = document.createElement("li");
  row.className = "ss-item";
  row.dataset.metricId = item.metricId;
  row.dataset.transition = item.transitionCode;
  // Exposed as data for traceability only, and never styled: a sign is not
  // success or failure, and a transition is not good or bad news.
  row.dataset.baselineDirection = item.baseline.direction || "none";
  row.dataset.scenarioDirection = item.scenario.direction || "none";
  const name = document.createElement("span");
  name.className = "ss-metric";
  // The same dictionary key the halo, the Bridge, the Insight and the table use.
  name.textContent = bridgeT(`metric.${item.metricId}`);
  row.append(name);
  // BASELINE then SCENARIO, in that fixed reading order at every width.
  for (const [labelKey, side] of [["ss.readingBaseline", item.baseline], ["ss.readingScenario", item.scenario]]) {
    const reading = document.createElement("span");
    reading.className = "ss-reading";
    reading.dataset.side = labelKey === "ss.readingBaseline" ? "baseline" : "scenario";
    reading.dataset.comparable = side.comparable ? "true" : "false";
    const label = document.createElement("span");
    label.className = "ss-reading-label";
    label.textContent = bridgeT(labelKey);
    const value = document.createElement("span");
    value.className = "ss-reading-value";
    value.textContent = spatialSideReadingText(side);
    reading.append(label, value);
    row.append(reading);
  }
  const transition = document.createElement("span");
  transition.className = "ss-transition";
  transition.textContent = bridgeT(`ss.transition.${item.transitionCode}`);
  const detailText = spatialTransitionDetailText(item);
  if (detailText) {
    const detail = document.createElement("span");
    detail.className = "ss-transition-detail";
    detail.textContent = detailText;
    transition.append(detail);
  }
  row.append(transition);
  return row;
}

// The authoritative sensitivity model for the current state, or null when there
// is no baseline. The SCENARIO side is built from buildBridgeMetricModels() —
// the very models Decision Insight and the focused Bridge consume.
function buildSpatialSensitivityState() {
  if (!spatialBaseline) return null;
  const scenarioMetricModels = buildBridgeMetricModels();
  if (!scenarioMetricModels) return null;
  return buildSpatialSensitivityModel({
    baseline: spatialBaseline,
    scenarioMetricModels,
    scenarioRadii: lastBridgeContext?.radii || null,
    scenarioEvidenceKey: spatialEvidenceKey(),
  });
}

function renderSpatialSensitivity() {
  const host = document.getElementById("spatialSensitivity");
  if (!host) return;
  // K11 (#73): reset here; set to the frozen model below when a baseline exists.
  if (typeof k11 !== "undefined") k11.compareSensitivity = null;
  // The section is a COMPARISON of two window configurations, so it exists only
  // in compare mode: with one lens there is no A ↔ B reading to be sensitive.
  if (!bEnabled || !lastBridgeContext || polygonIsActiveGeometry("A") || polygonIsActiveGeometry("B")) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  document.getElementById("spatialSensitivityHeading").textContent = bridgeT("ss.title");
  document.getElementById("spatialSensitivityGuard").textContent = bridgeT(`ss.guard.${SPATIAL_SENSITIVITY_GUARD_CODE}`);
  const notice = document.getElementById("spatialSensitivityNotice");
  notice.textContent = spatialBaselineNotice ? bridgeT(`ss.notice.${spatialBaselineNotice}`) : "";
  notice.hidden = !spatialBaselineNotice;
  const empty = document.getElementById("spatialSensitivityEmpty");
  const windows = document.getElementById("spatialSensitivityWindows");
  const list = document.getElementById("spatialSensitivityItems");
  const capture = document.getElementById("spatialSensitivityCapture");
  const reset = document.getElementById("spatialSensitivityReset");
  const status = document.getElementById("spatialSensitivityStatus");
  const model = buildSpatialSensitivityState();
  list.textContent = "";
  if (!model) {
    host.dataset.status = "no-baseline";
    status.textContent = bridgeT("ss.subtitle");
    empty.textContent = bridgeT("ss.empty");
    empty.hidden = false;
    windows.hidden = true;
    // Cleared, not just hidden: a dropped baseline must leave no stale radii
    // behind that a later render could resurrect.
    document.getElementById("ssBaselineRadii").textContent = "";
    document.getElementById("ssScenarioRadii").textContent = "";
    capture.textContent = bridgeT("ss.capture");
    reset.hidden = true;
    applySpatialSensitivityFocus();
    return;
  }
  host.dataset.status = model.status;
  // K11 (#73): capture the frozen spatial-sensitivity model for the COMPARE export.
  if (typeof k11 !== "undefined") k11.compareSensitivity = model;
  empty.hidden = true;
  windows.hidden = false;
  // Categorical summary only — never a robustness percentage, confidence value,
  // stability score or sensitivity index.
  status.textContent = `${bridgeT(`ss.status.${model.status}`)} · ${bridgeT("ss.subtitle")}`;
  document.getElementById("ssBaselineLabel").textContent = bridgeT("ss.baseline");
  document.getElementById("ssScenarioLabel").textContent = bridgeT("ss.scenario");
  document.getElementById("ssBaselineRadii").textContent = spatialRadiiText(model.baseline.radii);
  document.getElementById("ssScenarioRadii").textContent = model.windowUnchanged
    ? `${spatialRadiiText(model.scenario.radii)} · ${bridgeT("ss.windowUnchanged")}`
    : spatialRadiiText(model.scenario.radii);
  // model.items is already in FIXED canonical order and is never sorted by
  // magnitude, change size, importance or availability; this loop must not
  // reorder it. There is no "top sensitivity".
  for (const item of model.items) list.append(spatialSensitivityRow(item));
  // Replacing the baseline must be EXPLICIT, never automatic after a radius
  // change: a silently moving baseline would destroy the whole comparison.
  capture.textContent = bridgeT("ss.recapture");
  reset.hidden = false;
  reset.textContent = bridgeT("ss.reset");
  applySpatialSensitivityFocus();
}

function captureSpatialBaseline() {
  const metricModels = buildBridgeMetricModels();
  if (!metricModels || !lastBridgeContext || !bEnabled) return;
  spatialBaseline = captureSpatialSensitivityBaseline({
    metricModels,
    radii: lastBridgeContext.radii,
    centers: spatialCurrentCenters(),
    radiusMode: lastBridgeContext.radiusMode,
    evidenceKey: spatialEvidenceKey(),
  });
  // A fresh capture answers whatever invalidated the previous baseline.
  spatialBaselineNotice = null;
  renderSpatialSensitivity();
  announceSpatialSensitivity(`${bridgeT("ss.a11y.captured")} ${spatialRadiiText(spatialBaseline.radii)}.`);
}

// Deterministic reset: it removes the stored baseline AND NOTHING ELSE. The
// lenses, the current radii, the active lens, the layers, the Comparison Bridge
// and Decision Insight are all left exactly as they are.
function resetSpatialBaseline() {
  spatialBaseline = null;
  spatialBaselineNotice = null;
  renderSpatialSensitivity();
  announceSpatialSensitivity(bridgeT("ss.a11y.reset"));
}

function setHaloLine(line, start, end) {
  line.setAttribute("x1", String(start[0])); line.setAttribute("y1", String(start[1]));
  line.setAttribute("x2", String(end[0])); line.setAttribute("y2", String(end[1]));
}

// Panel → halo: each canonical table row carries an accessible focus control.
// Hover / keyboard focus previews the metric; click (Enter / Space) locks or
// unlocks it; Escape clears the lock. Pedestrian has no halo mark and no control.
function bindComparisonMetricControls() {
  for (const button of document.querySelectorAll(".cmp-metric-focus")) {
    const metricId = button.closest("tr[data-halo-metric]")?.dataset.haloMetric;
    if (!metricId || button._bridgeBound) continue;
    button._bridgeBound = true;
    button.addEventListener("mouseenter", () => setHaloMetricFocus(metricId, null));
    button.addEventListener("mouseleave", () => setHaloMetricFocus(null, null));
    button.addEventListener("focus", () => setHaloMetricFocus(metricId, null));
    button.addEventListener("blur", () => setHaloMetricFocus(null, null));
    button.addEventListener("click", () => setHaloMetricFocus(metricId, null, true));
    button.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        selectedHaloMetric = null;
        setHaloMetricFocus(null, null);
      }
    });
  }
}
bindComparisonMetricControls();

// Two explicit controls, both real buttons: capturing and replacing the
// baseline is always a deliberate act, and resetting removes only the stored
// baseline. Nothing here is pointer-only and nothing adds a tab stop beyond
// these two.
function bindSpatialSensitivityControls() {
  const capture = document.getElementById("spatialSensitivityCapture");
  const reset = document.getElementById("spatialSensitivityReset");
  if (capture) capture.addEventListener("click", captureSpatialBaseline);
  if (reset) reset.addEventListener("click", resetSpatialBaseline);
}
bindSpatialSensitivityControls();

function updateHaloGlyph(marker, state, layout = "full") {
  const nodes = marker._haloNodes;
  if (!nodes) cacheHaloNodes(marker);
  const cached = marker._haloNodes;
  if (!cached) return;
  const which = marker._haloLens;
  const metric = HALO_METRICS.find((candidate) => candidate.id === marker._haloMetric);
  const spec = buildHaloGlyphSpec(metric, state, which, layout);
  const trackLength = layout === "compact" ? HALO_COMPACT_TRACK_PX : HALO_FULL_TRACK_PX;
  // These are local SVG coordinates whose origin is already P0. Apply the
  // geographic radial gap once in haloPositionsFor(), never again in the glyph.
  const trackGeometry = getHaloBarGeometry({ center: HALO_SVG_CENTER, renderedRadius: 0, angle: spec.angle, magnitude: 1, maxLength: trackLength, radialGap: 0 });
  const fillGeometry = getHaloBarGeometry({ center: HALO_SVG_CENTER, renderedRadius: 0, angle: spec.angle, magnitude: spec.magnitude ?? 0, maxLength: trackLength, radialGap: 0 });
  const origin = [HALO_SVG_CENTER.x, HALO_SVG_CENTER.y];
  const outer = [trackGeometry.endpoint.x, trackGeometry.endpoint.y];
  const midpoint = [(origin[0] + outer[0]) / 2, (origin[1] + outer[1]) / 2];
  const isBar = spec.type === "bar";
  const isZero = spec.type === "zero";
  const isAbstain = spec.type === "abstain";
  cached.svg.classList.toggle("halo-compact", layout === "compact");
  cached.svg.classList.toggle("halo-active", which === active);
  cached.svg.classList.toggle("halo-inactive", which !== active);
  cached.svg.classList.toggle("halo-metric-focused", Boolean(focusedHaloMetric && focusedHaloMetric === metric.id));
  cached.svg.classList.toggle("halo-metric-deemphasized", Boolean(focusedHaloMetric && focusedHaloMetric !== metric.id));
  cached.svg.setAttribute("data-visual-state", spec.visualState);
  cached.svg.setAttribute("data-saturated", spec.saturated ? "true" : "false");
  const haloValueWords = spec.visualState === "withheld" ? "withheld, the Lens extends beyond the geographic extraction area" : (spec.value || spec.visualState);
  cached.svg.setAttribute("aria-label", `Lens ${which}, ${metric.label}: ${haloValueWords}. Radial bar length represents this metric against its own Madrid reference; compare this metric across lenses only.`);

  // The raw value (or N/A / OFF) is the primary mark and is always printed, so
  // the map alone answers "how much"; it stays visible in compact layout too.
  cached.value.textContent = spec.value || "";
  cached.value.setAttribute("class", `halo-value halo-value-${spec.visualState}`);
  // Text stays on a fixed rail beyond the full-length track. Only the fill
  // endpoint follows magnitude; zero and abstention labels use the same rail.
  const valueAnchor = getHaloLabelGeometry({ endpoint: trackGeometry.endpoint, angle: spec.angle, gap: HALO_RADIAL_GEOMETRY.LABEL_GAP });
  cached.value.setAttribute("x", String(valueAnchor.x));
  cached.value.setAttribute("y", String(valueAnchor.y));
  cached.value.setAttribute("text-anchor", valueAnchor.textAnchor);
  cached.value.style.display = spec.value ? "" : "none";

  // The short metric caption (lens letter + identity) rides one line out; it is
  // a full-layout convenience and is dropped in compact layout.
  const labelAnchor = getHaloLabelGeometry({ endpoint: { x: valueAnchor.x, y: valueAnchor.y }, angle: spec.angle, gap: HALO_RADIAL_GEOMETRY.CAPTION_GAP });
  cached.label.textContent = `${which}·${spec.label}`;
  cached.label.setAttribute("x", String(labelAnchor.x));
  cached.label.setAttribute("y", String(labelAnchor.y));
  cached.label.setAttribute("text-anchor", labelAnchor.textAnchor);
  cached.label.style.display = layout === "compact" ? "none" : "";

  setHaloLine(cached.track, origin, outer);
  setHaloLine(cached.stateTrack, origin, outer);
  cached.zero.setAttribute("cx", String(origin[0])); cached.zero.setAttribute("cy", String(origin[1]));
  cached.qualifier.setAttribute("cx", String(outer[0])); cached.qualifier.setAttribute("cy", String(outer[1]));
  cached.track.style.display = isBar ? "" : "none";
  cached.fill.style.display = isBar ? "" : "none";
  cached.zero.style.display = isZero ? "" : "none";
  cached.abstain.style.display = isAbstain ? "" : "none";
  cached.qualifier.style.display = spec.qualified && isBar ? "" : "none";
  if (isBar) setHaloLine(cached.fill, origin, [fillGeometry.endpoint.x, fillGeometry.endpoint.y]);
  else setHaloLine(cached.fill, origin, origin);
  if (isAbstain) {
    cached.state.textContent = spec.visualState === "no-evidence" ? "○" : spec.visualState === "off" ? "·" : spec.visualState === "unavailable" ? "∕" : spec.visualState === "withheld" ? "–" : "×";
    cached.state.setAttribute("x", String(midpoint[0])); cached.state.setAttribute("y", String(midpoint[1] + 4));
    cached.state.setAttribute("text-anchor", "middle");
    cached.abstain.setAttribute("class", `halo-abstain halo-state-${spec.visualState}`);
  }
}

function haloPositionsFor(which) {
  const { lat, lon } = centerOf(which);
  const centerLatLng = L.latLng(lat, lon);
  const center = map.latLngToContainerPoint(centerLatLng);
  const projectedCenter = map.project(centerLatLng);
  const onePixelEast = map.unproject(projectedCenter.add([1, 0]));
  const metresPerPixel = map.distance(centerLatLng, onePixelEast);
  const radiusPx = metresPerPixel > 0 ? radiusFor(which) / metresPerPixel : 0;
  const positions = {};
  const geometries = {};
  for (const metric of HALO_METRICS) {
    const geometry = getHaloBarGeometry({ center, renderedRadius: radiusPx, angle: getMetricSlotAngle(metric.id), magnitude: 0 });
    geometries[metric.id] = geometry;
    positions[metric.id] = map.containerPointToLatLng([geometry.origin.x, geometry.origin.y]);
    comparisonHalos[which][metric.id].setLatLng(positions[metric.id]);
  }
  return { center, radiusPx, positions, geometries };
}

function haloGlyphIntersects(element, point, footprint) {
  if (!element || element.hidden) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const mapRect = map.getContainer().getBoundingClientRect();
  const x = mapRect.left + point.x;
  const y = mapRect.top + point.y;
  return x + footprint.maxX > rect.left && x + footprint.minX < rect.right && y + footprint.maxY > rect.top && y + footprint.minY < rect.bottom;
}

function updateHaloLayout() {
  const note = document.getElementById("haloVisibilityNote");
  // The halo renders Lens A whenever evidence exists, with or without Lens B.
  // Lens B is drawn only when Compare mode is active; both lenses keep their own
  // perimeter bars so neither disappears when the active lens is switched.
  const whichList = bEnabled ? ["A", "B"] : ["A"];
  const removeAll = () => { for (const which of ["A", "B"]) for (const marker of Object.values(comparisonHalos[which])) map.removeLayer(marker); };
  if (typeof polygonIsActiveGeometry === "function" && (polygonIsActiveGeometry("A") || (bEnabled && polygonIsActiveGeometry("B")))) {
    removeAll();
    if (note) note.textContent = shellT("compare.shape.noHalo");
    return;
  }
  if (!lastHaloComparison) {
    removeAll();
    if (note) note.textContent = "";
    return;
  }
  if (!haloEnabled) {
    removeAll();
    if (note) note.textContent = bEnabled ? "Map halo off; the full comparison remains in this panel." : "Map halo off.";
    return;
  }
  // The halo's bars are laid out on the LENS CIRCLE's screen radius. With a
  // custom polygon as the active geometry there is no such radius, and leaving
  // the bars in place would draw circle-shaped marks around polygon-derived
  // figures. The mark is withdrawn and the reason is stated.
  // Lens B markers never linger on the map in single-lens mode.
  if (!bEnabled) for (const marker of Object.values(comparisonHalos.B)) map.removeLayer(marker);
  const sides = {};
  const layouts = {};
  const blocked = {};
  for (const which of whichList) {
    sides[which] = haloPositionsFor(which);
    layouts[which] = haloLayoutForRadius(sides[which].radiusPx);
    blocked[which] = new Map();
  }
  for (const which of whichList) {
    if (layouts[which] === "hidden") {
      for (const metric of HALO_METRICS) blocked[which].set(metric.id, "below the 30 px compact Halo threshold");
      continue;
    }
    for (const metric of HALO_METRICS) {
      const point = map.latLngToContainerPoint(sides[which].positions[metric.id]);
      const footprint = haloSlotFootprint(metric.slot, layouts[which]);
      for (const element of [document.querySelector(".panel"), document.querySelector(".left")]) {
        if (haloGlyphIntersects(element, point, footprint)) blocked[which].set(metric.id, "overlapped by a map control panel");
      }
    }
  }
  if (bEnabled && layouts.A !== "hidden" && layouts.B !== "hidden") {
    for (const metricA of HALO_METRICS) {
      for (const metricB of HALO_METRICS) {
        const aPoint = map.latLngToContainerPoint(sides.A.positions[metricA.id]);
        const bPoint = map.latLngToContainerPoint(sides.B.positions[metricB.id]);
        const aFootprint = haloSlotFootprint(metricA.slot, layouts.A);
        const bFootprint = haloSlotFootprint(metricB.slot, layouts.B);
        if (aPoint.distanceTo(bPoint) < HALO_MIN_SLOT_SEPARATION_PX || haloFootprintsOverlap(aPoint, aFootprint, bPoint, bFootprint)) {
          blocked.A.set(metricA.id, "ambiguous Lens A/B slot overlap");
          blocked.B.set(metricB.id, "ambiguous Lens A/B slot overlap");
        }
      }
    }
  }
  const mapSize = map.getSize();
  for (const which of whichList) {
    if (layouts[which] === "hidden") continue;
    for (const metric of HALO_METRICS) {
      const point = map.latLngToContainerPoint(sides[which].positions[metric.id]);
      const footprint = haloSlotFootprint(metric.slot, layouts[which]);
      if (point.x + footprint.minX < 0 || point.y + footprint.minY < 0 || point.x + footprint.maxX > mapSize.x || point.y + footprint.maxY > mapSize.y) {
        blocked[which].set(metric.id, "at the map edge");
      }
    }
  }
  for (const which of whichList) {
    const visibility = resolveHaloSlotVisibility({ layout: layouts[which], blockedSlots: [...blocked[which].keys()] });
    for (const metric of HALO_METRICS) {
      const marker = comparisonHalos[which][metric.id];
      updateHaloGlyph(marker, lastHaloComparison.metrics[metric.id], layouts[which]);
      if (!visibility[metric.id].visible) map.removeLayer(marker);
      else if (!map.hasLayer(marker)) marker.addTo(map);
    }
  }
  haloVisibilityReason = whichList.flatMap((which) => [...blocked[which].entries()].map(([metric, reason]) => `${which} ${metric}: ${reason}`)).join("; ");
  if (note) {
    const compactCue = whichList.filter((which) => layouts[which] === "compact").map((which) => `Lens ${which} compact bars`).join("; ");
    const tail = bEnabled ? "the full comparison stays in this panel" : "detail stays in this panel";
    note.textContent = haloVisibilityReason
      ? `Some map Halo slots are hidden (${haloVisibilityReason}); ${tail}.`
      : `${compactCue ? `${compactCue}. ` : ""}Map Halo shown. Bar length is each lens's value against a fixed Madrid reference for that metric; lengths compare within a metric only.`;
  }
}

// Single-lens halo: the four perimeter bars render for Lens A alone (Compare
// off). Bars are raw-value magnitudes against the fixed Madrid reference, so the
// same scale is used whether or not Lens B is present.
function updateHalo() {
  const a = statsFor("A");
  const hatiOn = isHatiVisible();
  const ha = hatiOn ? heatStatsFor("A") : null;
  const absentSide = { value: null, sourceState: "unavailable" };
  lastHaloComparison = buildHaloComparison({
    radiusMode: "EQUAL_RADIUS",
    radii: { ...radii },
    aoiState: "not-required",
    references: getHaloReferences(),
    utciBand: getHaloUtciBand(),
    tourism: { a: { value: a.tourism, sourceState: combinedStatus(layerStatus, ["museums", "info"]) }, b: absentSide },
    stays: { a: { value: a.stay, sourceState: combinedStatus(layerStatus, ["stays"]) }, b: absentSide },
    mobility: { a: mobilitySide(a, combinedStatus(layerStatus, ["bikes", "rail"])), b: absentSide },
    utci: { enabled: hatiOn, timestepA: timestep, timestepB: timestep, a: ha, b: null },
  });
  document.getElementById("comparisonHaloSummary").textContent = accessibleComparisonSummary(lastHaloComparison);
  updateHaloLayout();
}

// True only for a loopback, RFC1918 private-LAN, link-local, or mDNS (.local)
// host — i.e. a developer machine or a device on the same private network, never
// a routable public host such as the GitHub Pages deployment. Pure and
// host-string-only. An identical, unit-tested copy lives in
// research/ac_p0_12/runner_core.mjs (isLoopbackOrPrivateLanHost); keep them in
// sync — the node test tests that copy, this classic script cannot be imported.
function isLoopbackOrPrivateLanHost(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h === "::1") return true; // IPv6 loopback
  if (h.startsWith("fe80:")) return true; // IPv6 link-local
  if (/\.local$/.test(h)) return true; // mDNS / Bonjour
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const o = v4.slice(1).map(Number);
    if (o.some((n) => n > 255)) return false;
    if (o[0] === 127) return true; // 127.0.0.0/8 loopback
    if (o[0] === 10) return true; // 10.0.0.0/8
    if (o[0] === 192 && o[1] === 168) return true; // 192.168.0.0/16
    if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true; // 172.16.0.0/12
    if (o[0] === 169 && o[1] === 254) return true; // 169.254.0.0/16 link-local
    return false;
  }
  return false;
}

// Browser regression tests exercise the production Leaflet renderer with
// deterministic evidence and map geometry. The seam is opt-in by query string
// and is absent during normal use.
const haloRegressionRequested = new URLSearchParams(window.location.search).get("haloRegressionTest") === "1";
// The seam is reachable only from the developer's own machine. Loopback covers a
// laptop running the harness against itself; the private-LAN / mDNS / link-local
// cases additionally let a physically-attached iPad or iPhone — which reaches the
// laptop by its LAN IP, never "localhost" — drive the real app for the AC-P0-12
// device-validation runner (research/ac_p0_12/). The public GitHub Pages host is a
// routable domain, never a loopback or RFC1918 address, so it never matches; and
// the explicit ?haloRegressionTest=1 opt-in is still required on top of this, so
// the seam remains absent in all normal use regardless of host.
const haloRegressionLocal = isLoopbackOrPrivateLanHost(window.location.hostname);

// P0-a STAGING GATE (#95, owner-reviewed non-production integration route,
// PR #96 comments 6273771576 / 6274388935). OFF by default EVERYWHERE, including
// the public GitHub Pages deployment: with this flag false, every P0-a-added
// surface below (the promoted #planningMembership block, its scope-rail claim,
// the identity guard/coalescing scan it schedules, and the dragstart/dragend/
// slider-change hooks that drive it) is unreachable — no new computation runs,
// no new listener is installed, and the markup stays hidden — so the USER-VISIBLE
// Detail/rail behaviour is the same as pre-P0-a production (the implementation
// bytes necessarily differ; see docs/UX_I1_P0A_MEMBERSHIP.md §4a for exactly what
// this equivalence does and does not claim). The planning Detail list, its own
// scope-rail claim and its own membership query are untouched by this flag
// either way (they predate P0-a). ON requires BOTH a
// loopback/private-LAN host (same fail-closed predicate as K12's ?k12opt=) AND
// the explicit ?p0aStaging=1 query flag, so a public host can never activate it
// by query string alone — this is a staging-only gate, not a production default;
// activating P0-a for real users remains a separate, explicit owner decision.
const P0A_ENABLED = isLoopbackOrPrivateLanHost(window.location.hostname) && new URLSearchParams(window.location.search).get("p0aStaging") === "1";

// NETWORK EVIDENCE STAGING GATE (Fase 1A, docs/NETWORK_EVIDENCE_V1.md).
// Per-portal staging needs the loopback/private-LAN predicate AND
// ?networkEvidence=1, so no public host can enter that mode. The per-portal
// artifact is kept out of the repository and deployment (git-ignored
// data/network/local/), which is what keeps it unpublished.
//
// PUBLIC ACTIVATION (Fase 1C). The public release is aggregate-only: published
// per-barrio statistics on the official barrio geometry, never per-portal data.
// The owner authorised the aggregate-only public activation on 2026-11-30.
// The local per-portal staging path remains restricted to private hosts.
const NETWORK_EVIDENCE_PUBLIC_ACTIVATED = true;
const NETWORK_EVIDENCE_QUERY = new URLSearchParams(window.location.search).get("networkEvidence");
// Local staging only: "1" = per-portal staging (local artifacts); "public" =
// preview of exactly what the public release shows (aggregates only).
const NETWORK_EVIDENCE_STAGING = isLoopbackOrPrivateLanHost(window.location.hostname) && (NETWORK_EVIDENCE_QUERY === "1" || NETWORK_EVIDENCE_QUERY === "public");
const NETWORK_EVIDENCE_ENABLED = NETWORK_EVIDENCE_PUBLIC_ACTIVATED || NETWORK_EVIDENCE_STAGING;
const NETWORK_EVIDENCE_MODE = NETWORK_EVIDENCE_STAGING && NETWORK_EVIDENCE_QUERY === "1" ? "local" : "public";
const NETWORK_EVIDENCE_MODULE_VERSION = "20261130-reach-v2";
// Keep the staging flag in the ADDRESS BAR across K11's canonical rewrites so a
// reload stays in the same staging session. Only for local staging (never on a
// public host); the copied share link never carries it.
function networkEvidenceKeepFlag(url) {
  if (!NETWORK_EVIDENCE_STAGING) return url;
  const next = new URL(url);
  next.searchParams.set("networkEvidence", NETWORK_EVIDENCE_QUERY);
  return next.href;
}
// NETWORK REACH (Level 2B, docs/NETWORK_REACH_V1.md §7).
// PUBLIC ACTIVATION: owner decision of 2026-11-30 (option A). The OSM-derived graph is
// published as its own ODbL 1.0 database and the facilities as their own CC BY 4.0
// file, both under data/network/reach/; the per-point dossier export stays DISABLED
// on the public release (its legal status is unresolved).
// Local staging (loopback / private-LAN host AND ?networkReach=1) reads the
// git-ignored local build instead and keeps the LOCAL_ONLY export.
const NETWORK_REACH_PUBLIC_ACTIVATED = true;
const NETWORK_REACH_STAGING = isLoopbackOrPrivateLanHost(window.location.hostname) && new URLSearchParams(window.location.search).get("networkReach") === "1";
const NETWORK_REACH_ENABLED = NETWORK_REACH_PUBLIC_ACTIVATED || NETWORK_REACH_STAGING;
function networkReachKeepFlag(url) {
  if (!NETWORK_REACH_STAGING) return url;
  const next = new URL(url);
  next.searchParams.set("networkReach", "1");
  return next.href;
}
if (NETWORK_REACH_ENABLED) {
  import(moduleUrl("network-reach-view.js", "20261211-lens-click-v1")).then((module) => {
    window.__NETWORK_REACH__ = module.mountNetworkReach({
      map, L, clampPosition: histClampPos, isDesktop: histDesktop, getDeploymentCommit: histDeploymentCommit,
      mode: NETWORK_REACH_STAGING ? "local" : "public", offerUrbanWhatIf: true,
      onActivate: () => window.__NETWORK_EVIDENCE__?.setOn(false),
      onPickStart() {
        if (histCompare.active) return false;
        resetMapTool();
        setSpatialToolsOpen(false);
        return true;
      },
    });
  }).catch((error) => console.error("network reach failed to load", error));
}
// The view's command surface (Level 2A), once mounted; Spatial Command reads and drives
// the panel only through it.
let networkEvidenceCommand = null;
let networkEvidenceFailed = false;
if (NETWORK_EVIDENCE_ENABLED) {
  import(moduleUrl("network-evidence-view.js", NETWORK_EVIDENCE_MODULE_VERSION)).then((module) => {
    window.__NETWORK_EVIDENCE__ = module.mountNetworkEvidence({ map, L, getDeploymentCommit: histDeploymentCommit, mode: NETWORK_EVIDENCE_MODE, clampPosition: histClampPos, isDesktop: histDesktop });
    networkEvidenceCommand = window.__NETWORK_EVIDENCE__.command;
  }).catch((error) => { networkEvidenceFailed = true; console.error("network evidence failed to load", error); });
}
const networkEvidenceContext = () => (networkEvidenceCommand ? networkEvidenceCommand.context()
  : { status: NETWORK_EVIDENCE_ENABLED && !networkEvidenceFailed ? "NOT_READY" : "UNAVAILABLE", on: false, areaId: null, thresholdM: null, thresholds: [], areas: [] });

if (haloRegressionRequested && haloRegressionLocal) {
  window.__HALO_REGRESSION__ = Object.freeze({
    fixture: Object.freeze({
      radiusMode: "EQUAL_RADIUS",
      radii: Object.freeze({ A: 900, B: 900 }),
      aoiState: "eligible",
      references: Object.freeze({ tourism: 8, stays: 8, mobility: 8 }),
      utciBand: Object.freeze({ min: 30, max: 46 }),
      tourism: Object.freeze({ a: Object.freeze({ value: 5, sourceState: "live" }), b: Object.freeze({ value: 10, sourceState: "live" }) }),
      stays: Object.freeze({ a: Object.freeze({ value: 2, sourceState: "live" }), b: Object.freeze({ value: 4, sourceState: "live" }) }),
      mobility: Object.freeze({ a: Object.freeze({ value: 3, sourceState: "live" }), b: Object.freeze({ value: 6, sourceState: "live" }) }),
      utci: Object.freeze({ enabled: false }),
    }),
    setComparison(input) {
      lastHaloComparison = buildHaloComparison(input);
      document.getElementById("comparisonHaloSummary").textContent = accessibleComparisonSummary(lastHaloComparison);
      updateHaloLayout();
      return lastHaloComparison;
    },
    setRadius(which, radiusM) {
      radii[which] = Number(radiusM);
      lenses[which].circle.setRadius(radii[which]);
      updateHaloLayout();
    },
    setCenterAtPoint(which, x, y) {
      const latlng = map.containerPointToLatLng([x, y]);
      lenses[which].marker.setLatLng(latlng);
      lenses[which].circle.setLatLng(latlng);
      updateHaloLayout();
    },
    // Move a lens AND recompute from real data (exercises the production path,
    // not an injected fixture) so value-update assertions are meaningful.
    moveLens(which, x, y) {
      const latlng = map.containerPointToLatLng([x, y]);
      lenses[which].marker.setLatLng(latlng);
      lenses[which].circle.setLatLng(latlng);
      refresh();
    },
    recompute() {
      refresh();
    },
    // K9 granted-urban-licence helpers. They drive and read the real layer
    // against the committed artifact (no injected fixture), so the browser
    // contract exercises the production load / state / count / map paths.
    async enableLicences() {
      setLayerVisible("licences", true);
      for (let i = 0; i < 400 && (licenceState === "idle" || licenceState === "loading"); i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      refresh();
      return licenceState;
    },
    disableLicences() {
      setLayerVisible("licences", false);
    },
    setLicenceWindow(from, to) {
      const fromEl = document.getElementById("licFrom");
      const toEl = document.getElementById("licTo");
      if (fromEl) fromEl.value = from == null ? "" : from;
      if (toEl) toEl.value = to == null ? "" : to;
      applyLicenceWindowFromInputs();
    },
    licenceSnapshot() {
      const section = document.getElementById("urbanLicences");
      return {
        state: section.dataset.licenceState,
        window: licenceWindow ? { from: licenceWindow.from, to: licenceWindow.to } : null,
        perFamily: licenceModel.index && isLicencesVisible() ? licenceView().perFamily : null,
        mapMarkers: groups.licences.getLayers().length,
        extent: licenceModel.index ? { min: licenceModel.index.dateExtent.min, max: licenceModel.index.dateExtent.max } : null,
        records: licenceModel.index ? licenceModel.index.records.length : 0,
      };
    },
    // The rendered popup HTML for one committed record, so a browser contract can
    // prove per-record provenance (current vs historical-only, address-text
    // disagreement) is inspectable without having to click a canvas point.
    licencePopup(id) {
      const record = licenceModel.index && licenceModel.index.records.find((r) => r.id === id);
      return record ? licencePopupHtml(record) : null;
    },
    // Hospitality seams (K11 #73 micro-gate): drive the metric + barrio controls
    // deterministically so a browser contract can prove the selection round-trips
    // without a brittle canvas click. They go through the real handlers.
    async enableHospitality() {
      setHospitalityVisible(true);
      for (let i = 0; i < 400 && hospitalityState === "loading"; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return hospitalityState;
    },
    setHospitalityMetric(id) {
      const select = document.getElementById("hospitalityMetricSelect");
      if (select) { select.value = id; if (typeof select.onchange === "function") select.onchange({ target: select }); }
      return hospitalityMetric;
    },
    selectHospitalityBarrio(officialId) {
      hospitalitySelectedBarrio = officialId == null ? null : String(officialId);
      if (typeof applyHospitalityStyles === "function") applyHospitalityStyles();
      renderHospitalityContext();
      k11ScheduleUrlCommit();
      return hospitalitySelectedBarrio;
    },
    hospitalitySnapshot() {
      let sampleBarrio = null;
      try {
        if (hospitalityModel.index && hospitalityModel.index.barrio) {
          sampleBarrio = [...hospitalityModel.index.barrio.keys()][0] || null;
        }
      } catch (error) { sampleBarrio = null; }
      return {
        state: hospitalityState,
        visible: hospitalityVisible,
        metric: hospitalityMetric,
        barrio: hospitalitySelectedBarrio,
        areaName: document.getElementById("hospitalityAreaName")?.textContent?.trim() || null,
        value: document.getElementById("hospitalityValue")?.textContent?.trim() || null,
        unit: document.getElementById("hospitalityUnit")?.textContent?.trim() || null,
        sampleBarrio,
      };
    },
    // Cartographic-HOLD seam: the fill actually applied to every barrio polygon.
    hospitalityFillSnapshot() {
      const fills = [];
      if (hospitalityLayer) {
        hospitalityLayer.eachLayer((layer) => {
          fills.push({
            id: String(layer.feature?.properties?.official_id),
            fillOpacity: layer.options.fillOpacity,
            fillColor: layer.options.fillColor,
          });
        });
      }
      const scale = document.getElementById("hospitalityScale");
      return {
        fills,
        scaleHidden: scale ? scale.hidden : null,
        scaleMin: scale ? scale.dataset.min ?? null : null,
        scaleMax: scale ? scale.dataset.max ?? null : null,
        holdNoticeHidden: document.getElementById("hospitalityFillHold")?.hidden ?? null,
      };
    },
    setZoom(zoom) {
      map.setZoom(Number(zoom), { animate: false });
    },
    setActive(which) {
      activateLens(which);
    },
    focusMetric(metricId, which = "A", selected = false) {
      setHaloMetricFocus(metricId, which, selected);
    },
    // Inject deterministic authoritative comparison evidence and re-run the REAL
    // renderCompare() path (builders, table, Bridge, halo). Pass null to clear.
    // Lets browser tests exercise evidence-dependent contracts (notably the
    // unequal-window Mobility rule) without the deploy-only runtime POI artifact.
    setComparisonOverride(override) {
      comparisonEvidenceOverride = override;
      renderCompare();
    },
    // Read-only view of the shared halo focus state, so Bridge regressions can
    // assert the panel ↔ halo synchronization without depending on whether a
    // given halo marker is currently on the map (it may be collision-suppressed
    // under a panel). setHaloMetricFocus toggles the class on every cached glyph,
    // so this count reflects the logical focus regardless of DOM attachment.
    focusState() {
      return { focused: focusedHaloMetric, selected: selectedHaloMetric };
    },
    // Read-only view of the rendered Decision Insight, so four-surface
    // coherence regressions can compare it against the Bridge, the halo and the
    // table without scraping layout. It reports what the DOM actually prints.
    decisionInsight() {
      const host = document.getElementById("decisionInsight");
      return {
        hidden: host.hasAttribute("hidden"),
        status: host.dataset.status || null,
        heading: document.getElementById("decisionInsightHeading").textContent.trim(),
        statusText: document.getElementById("decisionInsightStatus").textContent.trim(),
        guard: document.getElementById("decisionInsightGuard").textContent.trim(),
        items: [...document.querySelectorAll("#decisionInsightItems .di-item")].map((row) => ({
          metricId: row.dataset.metricId,
          state: row.dataset.state,
          direction: row.dataset.direction,
          focused: row.dataset.focused,
          ariaCurrent: row.getAttribute("aria-current"),
          metric: row.querySelector(".di-metric").textContent.trim(),
          relationship: row.querySelector(".di-rel").textContent.trim(),
        })),
      };
    },
    // The authoritative Insight MODEL for the current comparison state, so a
    // regression can assert the rendered text never drifts from the model and
    // that the model never drifts from the Bridge.
    decisionInsightModel() {
      return buildDecisionInsightModel({
        metricModels: buildBridgeMetricModels(),
        radiusMode: lastBridgeContext?.radiusMode,
        radii: lastBridgeContext?.radii,
      });
    },
    bridgeModel(metricId) {
      const models = buildBridgeMetricModels();
      return models ? models[metricId] : null;
    },
    // --- Spatial Window Sensitivity seam ---
    // Drives the REAL capture/reset controls and reports what the DOM actually
    // prints, so five-surface coherence regressions can compare the rendered
    // scenario side against the halo, the Bridge, the Insight and the table.
    captureSpatialBaseline() {
      document.getElementById("spatialSensitivityCapture").click();
    },
    resetSpatialBaseline() {
      document.getElementById("spatialSensitivityReset").click();
    },
    spatialSensitivity() {
      const host = document.getElementById("spatialSensitivity");
      const notice = document.getElementById("spatialSensitivityNotice");
      const reset = document.getElementById("spatialSensitivityReset");
      return {
        hidden: host.hasAttribute("hidden"),
        status: host.dataset.status || null,
        heading: document.getElementById("spatialSensitivityHeading").textContent.trim(),
        statusText: document.getElementById("spatialSensitivityStatus").textContent.trim(),
        guard: document.getElementById("spatialSensitivityGuard").textContent.trim(),
        emptyHidden: document.getElementById("spatialSensitivityEmpty").hasAttribute("hidden"),
        emptyText: document.getElementById("spatialSensitivityEmpty").textContent.trim(),
        noticeHidden: notice.hasAttribute("hidden"),
        noticeText: notice.textContent.trim(),
        windowsHidden: document.getElementById("spatialSensitivityWindows").hasAttribute("hidden"),
        baselineLabel: document.getElementById("ssBaselineLabel").textContent.trim(),
        baselineRadii: document.getElementById("ssBaselineRadii").textContent.trim(),
        scenarioLabel: document.getElementById("ssScenarioLabel").textContent.trim(),
        scenarioRadii: document.getElementById("ssScenarioRadii").textContent.trim(),
        captureLabel: document.getElementById("spatialSensitivityCapture").textContent.trim(),
        resetHidden: reset.hasAttribute("hidden"),
        resetLabel: reset.textContent.trim(),
        announcement: document.getElementById("spatialSensitivityA11y").textContent.trim(),
        items: [...document.querySelectorAll("#spatialSensitivityItems .ss-item")].map((row) => ({
          metricId: row.dataset.metricId,
          transition: row.dataset.transition,
          baselineDirection: row.dataset.baselineDirection,
          scenarioDirection: row.dataset.scenarioDirection,
          focused: row.dataset.focused,
          ariaCurrent: row.getAttribute("aria-current"),
          metric: row.querySelector(".ss-metric").textContent.trim(),
          baseline: row.querySelector('.ss-reading[data-side="baseline"] .ss-reading-value').textContent.trim(),
          baselineComparable: row.querySelector('.ss-reading[data-side="baseline"]').dataset.comparable,
          scenario: row.querySelector('.ss-reading[data-side="scenario"] .ss-reading-value').textContent.trim(),
          scenarioComparable: row.querySelector('.ss-reading[data-side="scenario"]').dataset.comparable,
          // The transition LABEL alone, read from its own text node, so a test
          // never conflates the conclusion with its supporting detail line.
          transitionText: row.querySelector(".ss-transition").firstChild.textContent.trim(),
          detail: row.querySelector(".ss-transition-detail")?.textContent.trim() || null,
        })),
      };
    },
    // The authoritative sensitivity MODEL for the current state, so a regression
    // can assert the rendered text never drifts from the model and that the
    // scenario side never drifts from the Bridge/Insight it is derived from.
    spatialSensitivityModel() {
      return buildSpatialSensitivityState();
    },
    spatialBaselineSnapshot() {
      return spatialBaseline;
    },
    // Drive the REAL accommodation-category transition. This exists because the
    // <select> is legitimately DISABLED whenever the packaged fallback carries
    // no accommodation type metadata — true of a clean CI checkout — so a test
    // that clicked the control would assert the deployment's data shape rather
    // than the invalidation contract. It calls the same setStayKindFilter()
    // production helper the real onchange handler calls, so the evidence-key
    // change, the layer rebuild and the re-render are the production ones; only
    // the disabled control is bypassed, never the state transition.
    setStayKindFilterForTest(kind) {
      setStayKindFilter(kind);
    },
    stayKindFilterValue() {
      return stayKindFilter;
    },
    setRailModeFilterForTest(mode) {
      setRailModeFilter(mode);
    },
    railModeFilterValue() {
      return railModeFilter;
    },
    // Whether loadAllLayers() has resolved and the operational layers, their
    // statuses and the rail extraction record are in place. A browser scenario
    // that reads a metric before this is true reads a PRE-LOAD state — Mobility
    // withheld because the extraction record is still unverified, a museum zero
    // that is only "not loaded yet" — and would be asserting the loading state
    // instead of the contract. Read-only; it drives nothing.
    layersLoaded() {
      return deploymentPoiRecordsReady;
    },
    // Both Lens centres, so an invalidation regression can prove the live
    // analytical geography was left untouched.
    lensCenters() {
      return { A: centerOf("A"), B: centerOf("B") };
    },
    // Read-only map centre + zoom. The AC-P0-12 device runner uses it to ATTRIBUTE
    // a frame-time sample to a genuine map pan (the Leaflet map centre actually
    // moved) rather than to any pointer event, and to scope pan-frame measurement
    // to the real pan interval. It only reads Leaflet state; it moves nothing and
    // runs no model, so it is safe to carry into a clean-`main` baseline worktree
    // as pure test instrumentation (it is not P0-a membership functionality).
    mapView() {
      const c = map.getCenter();
      return { lat: c.lat, lon: c.lng, zoom: map.getZoom() };
    },
    // Move a Lens to a GEOGRAPHIC coordinate and recompute from real data. The
    // pixel-based moveLens() above depends on the current map view, which is the
    // wrong seam for a planning regression: an ámbito is a fixed place on the
    // ground, so the test has to be able to name it in degrees.
    moveLensToLatLng(which, lat, lon) {
      const latlng = L.latLng(Number(lat), Number(lon));
      lenses[which].marker.setLatLng(latlng);
      lenses[which].circle.setLatLng(latlng);
      refresh();
    },
    // Read-only view of the rendered planning-ámbito surface and of the model
    // behind it, so a regression can prove the DOM never drifts from the
    // evidence — and that the four published fields stay four, verbatim.
    planning() {
      const section = document.getElementById("planningAmbito");
      const phases = [...document.querySelectorAll("#planningPhases > li")].map((item) => ({
        kind: item.dataset.kind || null,
        field: item.querySelector(".planning-phase-field").textContent.trim(),
        value: item.querySelector(".planning-phase-value").textContent.trim(),
        note: item.querySelector(".planning-phase-note")?.textContent.trim() || null,
        borderStyle: getComputedStyle(item).borderLeftStyle,
      }));
      const uses = [...document.querySelectorAll("#planningBuildRows .planning-uses > li")].map((item) => ({
        valueState: item.dataset.valueState,
        label: item.querySelector(".planning-use-label").textContent.trim(),
        value: item.querySelector(".planning-use-value").textContent.trim(),
        unit: item.querySelector(".planning-use-unit")?.textContent.trim() || null,
      }));
      const containing = planningModel.index
        ? planningModel.index.ambitoContaining(centerOf(active).lon, centerOf(active).lat)
        : null;
      return {
        state: section.dataset.state || null,
        hidden: section.hasAttribute("hidden"),
        identityHidden: document.getElementById("planningIdentity").hasAttribute("hidden"),
        denomination: document.getElementById("planningDenomination").textContent.trim(),
        code: document.getElementById("planningCode").textContent.trim(),
        kindLabel: document.querySelector("#planningIdentity .planning-kind").textContent.trim(),
        distinction: document.querySelector("#planningIdentity .planning-distinction").textContent.trim(),
        edition: document.getElementById("planningEdition").textContent.trim(),
        outsideHidden: document.getElementById("planningOutside").hasAttribute("hidden"),
        outsideText: document.getElementById("planningOutside").textContent.trim(),
        phasesHidden: document.getElementById("planningPhasesBlock").hasAttribute("hidden"),
        phases,
        attributes: [...document.querySelectorAll("#planningAttributes dt")].map((dt, i) => ({
          label: dt.textContent.trim(),
          value: document.querySelectorAll("#planningAttributes dd")[i].textContent.trim(),
        })),
        buildHidden: document.getElementById("planningBuildBlock").hasAttribute("hidden"),
        buildScope: document.querySelector("#planningBuildBlock .planning-scope-note")?.textContent.trim() || null,
        uses,
        stateAbsent: document.getElementById("planningStateAbsent").hasAttribute("hidden")
          ? null
          : document.getElementById("planningStateAbsent").textContent.trim(),
        buildAbsent: document.getElementById("planningBuildAbsent").hasAttribute("hidden")
          ? null
          : document.getElementById("planningBuildAbsent").textContent.trim(),
        ceiling: document.querySelector("#planningAmbito .planning-ceiling").textContent.trim(),
        change: {
          visible: !document.getElementById("planningChange").hasAttribute("hidden"),
          dates: {
            previous: document.getElementById("planningChangePreviousDate").textContent.trim(),
            current: document.getElementById("planningChangeCurrentDate").textContent.trim(),
          },
          outcomes: [...document.querySelectorAll("#planningChangeOutcomes .planning-change-outcome")].map((item) => ({
            family: item.dataset.family,
            outcome: item.dataset.outcome,
            text: item.textContent.trim(),
          })),
          buildabilityState: planningModel.changeComparison?.buildability?.state || null,
          buildabilityText: document.getElementById("planningBuildComparison").textContent.trim(),
          citizenReading: planningModel.changeComparison
            ? planningModel.changeModule.projectAmbitoChangeReading(planningModel.changeComparison, "citizen")
            : null,
        },
        touched: [...document.querySelectorAll("#planningTouchedList > li")].map((item) => item.textContent.trim()),
        touchedCardHidden: document.getElementById("planningTouchedCard").hasAttribute("hidden"),
        // The promoted PLACE membership block (P0-a): its honest state, its count
        // line, its identity-only chips and the route to the full list.
        membership: (() => {
          const block = document.getElementById("planningMembership");
          const seeAll = document.getElementById("planningMembershipSeeAll");
          return {
            hidden: block.hidden,
            state: block.dataset.state || null,
            busy: block.getAttribute("aria-busy"),
            countText: document.getElementById("planningMembershipCount").textContent.trim(),
            chips: [...document.querySelectorAll("#planningMembershipChips > li")].map((li) => ({
              code: li.querySelector(".planning-touched-code")?.textContent.trim() || null,
              name: li.querySelector(".planning-membership-chip-name")?.textContent.trim() || null,
              containsCentre: Boolean(li.querySelector(".planning-touched-centre")),
              text: li.textContent.trim(),
            })),
            seeAllHidden: seeAll.hidden,
            seeAllText: seeAll.textContent.trim(),
          };
        })(),
        // The MODEL, so the test can assert the DOM against it rather than
        // against a hand-written expectation.
        model: containing
          ? {
              containing,
              developmentState: planningModel.index.developmentState(containing.ambitoCode),
              availableBuildability: planningModel.index.availableBuildability(containing.ambitoCode),
              membership: planningModel.index.ambitosIntersecting(
                centerOf(active).lon,
                centerOf(active).lat,
                radiusFor(active)
              ),
            }
          : null,
        mapLayerCode: planningLayer ? planningLayer.code : null,
        mapPane: planningLayer ? planningLayer.layer.options.pane : null,
      };
    },
    planningExplorerSnapshot() {
      const card = document.getElementById("planningExplorerCard");
      return {
        state: document.getElementById("planningExplorer")?.dataset.state || null,
        selectedCode: planningExplorer.selectedCode,
        selectedLayer: Boolean(planningExplorerLayer),
        cameraMoves: planningExplorer.cameraMoves,
        cardHidden: card?.hasAttribute("hidden") ?? true,
        results: [...document.querySelectorAll("#planningExplorerResults button")].map((button) => button.dataset.code),
      };
    },
    openPlaceDetailForTest() {
      const detail = document.getElementById("placeDetail");
      if (detail) detail.open = true;
      renderPlanningTouched();
      renderScopeRail();
    },
    // Drive the IDENTICAL coalescing path the real `dragstart`/`dragend` and the
    // slider `input`/`change` handlers take, so a regression can assert the honest
    // pending state during motion and the exact settle on release without having
    // to synthesise a flaky pointer drag. `begin` marks the Lens as moving (the
    // next refresh shows "updating"); `end` clears it and settles via refresh().
    beginPlanningMembershipInteraction,
    endPlanningMembershipInteraction,
    // The exact canonical membership the model returns right now, for the
    // freshness assertions (it is the same `ambitosIntersecting` the surface reads).
    planningMembershipNow() {
      if (planningState !== "ready" || !planningModel.index) return null;
      const centre = centerOf(active);
      return planningModel.index.ambitosIntersecting(centre.lon, centre.lat, radiusFor(active));
    },
    // A SIDE-EFFECT-FREE canonical membership query at an arbitrary point and
    // radius — it does not move the Lens or render. A boundary-crossing
    // regression uses it to search for a point just outside an ámbito whose
    // touched CODE SET is identical to a point just inside it, so the test can
    // then drive the real render at both and prove the centre mark is not stale.
    planningMembershipAt(lat, lon, radiusM) {
      if (planningState !== "ready" || !planningModel.index) return null;
      return planningModel.index.ambitosIntersecting(Number(lon), Number(lat), Number(radiusM));
    },
    // Drive the SHARED Bridge/Insight translator so both languages can be
    // asserted against the real render path. Test seam only: production keeps
    // following the document language, which this seam deliberately does NOT
    // touch — the document language is owned by the page, and the separate
    // hospitality context selector stays scoped to its own panel.
    setComparisonLanguage(language) {
      if (bridgeI18n) bridgeI18n.setLanguage(language);
      renderComparisonBridge();
      renderDecisionInsight();
      renderSpatialSensitivity();
    },
    // --- K10 ámbito comparison seam (test-only; drives the real render path) ---
    enterMode(mode) {
      shell.modes.setMode(mode);
    },
    ambitoSetScope(scope) {
      setCompareScope(scope);
    },
    ambitoSelect(slot, code) {
      const key = slot.toLowerCase();
      ambitoCompare[key] = isKnownAmbitoCode(code) ? code : null;
      const input = document.getElementById(slot === "A" || key === "a" ? "ambitoSelectA" : "ambitoSelectB");
      if (input) input.value = code || "";
      renderAmbitoCompare();
    },
    ambitoClickAt(lat, lon) {
      return handleAmbitoCompareMapClick({ lat, lng: lon });
    },
    ambitoFocus(metricId, lock = false) {
      ambitoFocusMetric(metricId, { lock });
    },
    // Page-pixel coordinate of a lat/lon on the rendered map, for real mouse
    // clicks in an end-to-end test (container point + the map's page offset).
    containerPointOf(lat, lon) {
      const point = map.latLngToContainerPoint([lat, lon]);
      const rect = map.getContainer().getBoundingClientRect();
      return { x: rect.left + point.x, y: rect.top + point.y };
    },
    lensLatLng(which) {
      const ll = lenses[which].marker.getLatLng();
      return { lat: ll.lat, lng: ll.lng };
    },
    setMapView(lat, lon, zoom) {
      map.setView([lat, lon], zoom, { animate: false, duration: 0 });
    },
    // A page pixel guaranteed to land on the open map tile layer (not the panel,
    // a control, a marker or a tooltip), biased to the left so it clears the
    // right-hand analysis panel. For real background-click tests.
    mapClickablePoint() {
      const rect = map.getContainer().getBoundingClientRect();
      const candidates = [[0.25, 0.55], [0.2, 0.4], [0.3, 0.62], [0.15, 0.5], [0.35, 0.45]];
      for (const [fx, fy] of candidates) {
        const x = Math.round(rect.left + rect.width * fx);
        const y = Math.round(rect.top + rect.height * fy);
        const el = document.elementFromPoint(x, y);
        if (el && el.closest(".leaflet-container") && !el.closest(".leaflet-marker-icon,.leaflet-tooltip,.leaflet-control,.leaflet-popup")) {
          return { x, y };
        }
      }
      return null;
    },
    ambitoState() {
      const compareLine = document.getElementById("compareLine");
      const read = (id) => (document.getElementById(id) ? document.getElementById(id).textContent.trim() : null);
      const hidden = (id) => (document.getElementById(id) ? document.getElementById(id).hasAttribute("hidden") : null);
      const idOf = (prefix) => ({
        code: read(`ambitoId${prefix}Code`),
        denom: read(`ambitoId${prefix}Denom`),
        date: read(`ambitoId${prefix}Date`),
      });
      return {
        scope: compareLine ? compareLine.dataset.compareScope : null,
        blockHidden: hidden("ambitoCompare"),
        bodyHidden: hidden("ambitoCompareBody"),
        refusalHidden: hidden("ambitoCompareRefusal"),
        refusalText: read("ambitoCompareRefusal"),
        radiusNote: read("ambitoRadiusNote"),
        scaleNote: read("ambitoScaleNote"),
        guard: read("ambitoCompareGuard"),
        a: idOf("A"),
        b: idOf("B"),
        categorical: [...document.querySelectorAll("#ambitoCatItems > li")].map((li) => ({
          metric: li.dataset.metric,
          relation: li.querySelector(".ambito-rel")?.dataset.relation || null,
          relationText: li.querySelector(".ambito-rel")?.textContent.trim() || null,
          values: li.querySelector(".ambito-cat-values")?.textContent.trim() || null,
        })),
        quantity: [...document.querySelectorAll("#ambitoQtyRows > tr")].map((tr) => {
          const cells = tr.querySelectorAll("td");
          const bars = [...tr.querySelectorAll(".ambito-bar-fill")].map((f) => f.style.width || null);
          return {
            metric: tr.dataset.metric,
            a: cells[0]?.textContent.trim() || null,
            b: cells[1]?.textContent.trim() || null,
            delta: cells[2]?.textContent.trim() || null,
            withheld: cells[2]?.classList.contains("ambito-withheld") || false,
            bars,
            metricMax: tr.querySelector(".ambito-bars")?.dataset.metricMax || null,
          };
        }),
        qtyDates: read("ambitoQtyDates"),
        insight: [...document.querySelectorAll("#ambitoInsightItems > li")].map((li) => ({
          metric: li.dataset.metric,
          state: li.dataset.state,
          reading: li.querySelector(".aii-reading")?.textContent.trim() || null,
        })),
        insightGuard: read("ambitoInsightGuard"),
        bridge: {
          emptyHidden: hidden("ambitoBridgeEmpty"),
          readingHidden: hidden("ambitoBridgeReading"),
          metric: read("ambitoBridgeMetric"),
          lockHidden: hidden("ambitoBridgeLock"),
          a: read("ambitoBridgeA"),
          b: read("ambitoBridgeB"),
          rel: read("ambitoBridgeRel"),
        },
        edition: [...document.querySelectorAll("#ambitoEditionItems > li")].map((li) => ({
          metric: li.dataset.metric,
          transition: li.dataset.transition,
          text: li.querySelector(".aei-transition")?.textContent.trim() || null,
        })),
        editionNote: hidden("ambitoEditionNote") ? null : read("ambitoEditionNote"),
        polygonCount: ambitoCompare.polygons ? ambitoCompare.polygons.filter((l) => l.getBounds).length : 0,
        // Per-slot official-polygon stroke style, A first then B, as drawn by
        // renderAmbitoComparePolygons: A solid (dashArray null), B dashed.
        polygonStyles: ambitoCompare.polygons
          ? ambitoCompare.polygons
              .filter((l) => l.getBounds)
              .map((group) => {
                const child = typeof group.getLayers === "function" ? group.getLayers()[0] : null;
                return { dashArray: (child && child.options ? child.options.dashArray : null) || null };
              })
          : [],
        circleBridgePresent: Boolean(document.getElementById("comparisonBridge")),
        circleTablePresent: Boolean(document.querySelector(".comparetable")),
      };
    },
    haloFocusedCount() {
      let count = 0;
      for (const which of ["A", "B"]) for (const marker of Object.values(comparisonHalos[which])) {
        if (marker._haloNodes?.svg?.classList.contains("halo-metric-focused")) count += 1;
      }
      return count;
    },
    // The raw value text a halo glyph is currently printing, read from the cached
    // node so Bridge/halo/table coherence can be checked even when the glyph is
    // collision-suppressed off the map.
    haloValueText(which, metricId) {
      const marker = comparisonHalos[which]?.[metricId];
      const text = marker?._haloNodes?.value?.textContent;
      return text == null ? null : text.trim();
    },
    geometry(which, metric) {
      const projected = haloPositionsFor(which);
      const anchor = map.latLngToContainerPoint(projected.positions[metric]);
      const radial = projected.geometries[metric];
      return {
        center: { x: projected.center.x, y: projected.center.y },
        anchor: { x: anchor.x, y: anchor.y },
        radiusPx: projected.radiusPx,
        angle: radial.angle,
        unit: radial.unit,
        origin: radial.origin,
      };
    },
    mapCenter() {
      const center = map.getCenter();
      return { lat: center.lat, lng: center.lng };
    },
    // IA 22 (#66) readiness seam: renderScopeRail() branches on exactly
    // `Boolean(shell.registry)` — null until data/source_registry.json resolves,
    // after which it renders the real freshness/entries model instead of the
    // interim "loading" placeholder. This mirrors that condition directly, so a
    // geometry assertion can wait for the rail's terminal render without parsing
    // rendered text (which cannot tell the loading placeholder apart from a
    // legitimate "not published" value sharing the same "Reference · " prefix).
    registryReady() { return Boolean(shell.registry); },
    // K11 (#73) seam: read the live reading as the URL contract sees it, build the
    // canonical share URL, invoke the real copy path, and read the restore notice.
    k11State() { return k11CurrentState(); },
    k11Restored() { return Boolean(k11.restored); },
    k11Url() { return buildShareUrl(window.location.href, k11CurrentState()); },
    async k11Share() { return k11CopyShareLink(); },
    k11NoticeState() {
      const notice = document.getElementById("k11RestoreNotice");
      return {
        hidden: !notice || notice.hidden,
        title: document.getElementById("k11RestoreTitle")?.textContent || "",
        message: document.getElementById("k11RestoreMessage")?.textContent || "",
      };
    },
    k11Projection() { return k11BuildProjection(); },
    k11ExpectedSurfaces() {
      const mode = shell.modes ? shell.modes.currentMode() : "PLACE";
      return typeof surfaceKeysFor === "function" ? surfaceKeysFor(mode, currentFlags()) : [];
    },
    k11Bundle() {
      const projection = k11BuildProjection();
      return projection ? buildEvidenceBundle(projection, shell.registry, { now: new Date() }) : null;
    },
    k11Export() { return k11ExportEvidence(); },
  });
}

const LENS_BASEMAP_STYLES = {
  light: {
    A: { color: "#123b5f", fillColor: "#3da8ff", fillOpacity: 0.10 },
    B: { color: "#00768f", fillColor: "#43d7ff", fillOpacity: 0.09 },
  },
  satellite: {
    A: { color: "#ffffff", fillColor: "#35a7ff", fillOpacity: 0.13 },
    B: { color: "#64f0ff", fillColor: "#43d7ff", fillOpacity: 0.12 },
  },
  dark: {
    A: { color: "#ffffff", fillColor: "#3da8ff", fillOpacity: 0.11 },
    B: { color: "#64f0ff", fillColor: "#43d7ff", fillOpacity: 0.10 },
  },
};

function applyLensBasemapStyle(name = activeBasemapName) {
  const palette = LENS_BASEMAP_STYLES[stylePaletteName(name)] || LENS_BASEMAP_STYLES.light;
  for (const which of ["A", "B"]) {
    const isActive = which === active;
    // V3 hierarchy: the boundary organizes the bars but must not dominate them,
    // so the circumference is quieter than V2 (thinner, softer, finer dash). It
    // stays heavier than the administrative reference area yet far lighter than
    // the 9 px perimeter data bars, which are the dominant marks.
    lenses[which].circle.setStyle({
      ...palette[which],
      weight: isActive ? 2.6 : 1.9,
      opacity: isActive ? 0.7 : 0.5,
      dashArray: isActive ? "3 6" : "2 7",
    });
  }
}

lensStyleController = applyLensBasemapStyle;
applyLensBasemapStyle(activeBasemapName);

function tooltipFor(p) {
  if (p.type === "heat") {
    const badge = Number.isFinite(p.utci)
      ? `${p.utci.toFixed(1)}°C · ${p.utciCategory}`
      : "no data at this time";
    return `<b>${p.name}</b><br>HATI · ${HATI_STUDY_DATE} · model-derived<br>${badge}`;
  }
  const src =
    p.provenance === "historical"
      ? "historical official edition"
      : p.provenance === "live"
      ? "live source"
      : p.provenance === "published"
        ? "deployment snapshot"
        : "snapshot sample (not exhaustive)";
  if (p.type === "bike") {
    const number = p.stationNumber || String(p.id || "").match(/-(\d+[A-Z]?)$/)?.[1] || "—";
    const anchors = Number.isFinite(p.anchorCount) ? `<br>${shellTemplate(p.anchorCount === 1 ? "mobility.anchorOne" : "mobility.anchors", { n: p.anchorCount })}` : "";
    const virtual = p.isVirtual === true ? shellT("mobility.virtual") : p.isVirtual === false ? shellT("mobility.physical") : shellT("mobility.virtualUnknown");
    const state = p.sourceState ? `<br>${shellTemplate("mobility.publisherState", { state: escapeHtml(p.sourceState) })}` : "";
    const noAvailable = p.publisherNoAvailable === true ? shellT("mobility.availabilityFlagged") : p.publisherNoAvailable === false ? shellT("mobility.availabilityNotFlagged") : shellT("mobility.availabilityUnknown");
    const retrieved = p.sourceRetrievedAt ? String(p.sourceRetrievedAt).slice(0, 10) : "date not recorded";
    const edition = p.sourceEditionState === "historical_lkg"
      ? shellTemplate("mobility.historicalPopup", { date: retrieved })
      : shellTemplate("mobility.snapshotPopup", { date: retrieved });
    const source = p.sourceUrl ? `<br><a href="${escapeHtml(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">${shellT("mobility.officialSource")}</a>` : "";
    return `<b>${escapeHtml(p.name)}</b><br>${shellTemplate("mobility.stationNumber", { number: escapeHtml(number) })}${anchors}<br>${virtual}${state}<br>${noAvailable}<br>${edition}${source}`;
  }
  if (p.type === "pedestrian") {
    const source = p.sourceUrl ? `<br><a href="${escapeHtml(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">${shellT("mobility.officialSource")}</a>` : "";
    const from = p.dateMin || "—";
    const to = p.dateMax || "—";
    const lines = Number(p.observationCount) > 0
      ? `<br>${shellTemplate("pedestrian.popupObservations", { n: Number(p.observationCount).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB"), from, to })}<br>${shellTemplate("pedestrian.meanObserved", { value: Number(p.meanObserved).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB") })}`
      : `<br>${shellT("pedestrian.popupNoObservations")}`;
    const edition = p.sourceEditionState === "historical" || p.sourceEditionState === "historical_lkg"
      ? `<br>${shellTemplate("pedestrian.popupHistorical", { from, to, retrieved: String(p.sourceRetrievedAt || "—").slice(0, 10) })}`
      : "";
    const retrieved = p.sourceRetrievedAt ? `<br>${shellTemplate("pedestrian.popupRetrieved", { date: String(p.sourceRetrievedAt).slice(0, 10) })}` : "";
    return `<b>${escapeHtml(p.name)}</b>${lines}${edition}${retrieved}${source}`;
  }
  if (p.type === "rail") {
    const mode = shellT(p.mode === "cercanias" ? "rail.popup.cercanias" : "rail.popup.metro");
    const lines = p.lines ? ` · ${p.lines}` : "";
    const retrieved = p.sourceRetrievedAt
      ? `<br>${shellTemplate("rail.popupRetrieved", { date: String(p.sourceRetrievedAt).slice(0, 10) })}`
      : "";
    const source = p.sourceUrl
      ? `<br><a href="${escapeHtml(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">${shellT("mobility.officialSource")}</a>`
      : `<br><a href="https://datos.crtm.es/" target="_blank" rel="noopener noreferrer">CRTM</a>`;
    return `<b>${escapeHtml(p.name)}</b><br>${mode}${lines}<br>${src}${retrieved}${source}`;
  }
  // Accommodation is the regional tourism register placed on official municipal
  // address points (#290). The popup names the register's own category, the
  // official address the coordinate comes from, and which kind of address point
  // that is, so a building entrance is never read as a surveyed position and a
  // facade point is never read as an entrance.
  if (p.type === "stay") {
    const accommodationFamily = p.accommodationCategory || p.accommodationType || "Accommodation";
    const subcategory = p.accommodationSubcategory ? ` · ${p.accommodationSubcategory}` : "";
    const address = p.address ? `<br>${p.address}` : "";
    const pointKind = p.addressPoint === "FRENTE FACHADA" ? shellT("stay.point.facade")
      : p.addressPoint === "PORTAL" ? shellT("stay.point.portal")
      : "";
    const point = pointKind ? `<br><span class="muted">${pointKind}</span>` : "";
    return `<b>${p.name}</b><br>${accommodationFamily}${subcategory}${address}${point}<br>${LAYER_LABEL[p.type]} · ${src}`;
  }
  // Tourist information is the deduplicated union of two municipal catalogues
  // (#290), and some of its offices are run by other administrations. The record
  // therefore names the catalogue it came from and the operator that catalogue
  // declares, so no office is read as municipal unless its catalogue says so.
  if (p.type === "info") {
    const catalogue = p.catalogue ? `Madrid Open Data ${p.catalogue}` : LAYER_LABEL[p.type];
    const operator = p.operator && p.operator !== p.name ? `<br>${p.operator}` : "";
    return `<b>${p.name}</b>${operator}<br>${catalogue} · ${src}`;
  }
  if (p.type === "pedestrian") {
    const mean = Number.isFinite(Number(p.meanObserved)) ? Math.round(Number(p.meanObserved)).toLocaleString("en-GB") : "—";
    const dates = p.dateMin && p.dateMax ? `${p.dateMin} → ${p.dateMax}` : "2024 published period";
    return `<b>${p.name}</b><br>Mean observed: ${mean} pedestrians / published hourly record<br>${Number(p.observationCount || 0).toLocaleString("en-GB")} records · ${dates}<br>Madrid permanent counter · not tourism-specific`;
  }
  if (p.type === "park") {
    return `<b>${p.name}</b><br>Principal municipal park / garden<br>Madrid Open Data · context only`;
  }
  return `<b>${p.name}</b><br>${LAYER_LABEL[p.type] || p.type} · ${src}`;
}

// Opaque dark rim (app's Light --text token) so the unchanged category fill is
// detectable on Positron, Dark Matter and imagery (#150, Candidate C).
const MARKER_OUTLINE = "#16222f";
const MARKER_OUTLINE_WEIGHT = 1.5;

function addMarker(p) {
  let color = LAYER_COLOR[p.type];
  if (p.type === "rail" && p.mode === "cercanias") color = "#90c7ff";
  let r = p.type === "bike" ? 2.8 : 4.2;
  if (p.type === "heat") {
    color = utciCategoryColor(p.utci);
    r = 5.3;
  }
  // Operational layers add a non-colour silhouette (#152); heat stays a circle.
  const m = createOperationalMarker([p.lat, p.lon], {
    radius: r,
    color: MARKER_OUTLINE,
    fillColor: color,
    weight: MARKER_OUTLINE_WEIGHT,
    opacity: 1,
    fillOpacity: 0.78,
  }, p.type);
  m._p = p;
  m.bindTooltip(tooltipFor(p), { direction: "top", offset: [0, -4] });
  if (p.type === "bike" || p.type === "rail") m.bindPopup(tooltipFor(p));
  m.addTo(groups[p.type]);
  return m;
}

function addPedestrianActivityMarker(p) {
  const color = LAYER_COLOR.pedestrian;
  const m = L.circleMarker([p.lat, p.lon], {
    radius: 4.4,
    color,
    fillColor: color,
    weight: 1.2,
    opacity: 0.92,
    fillOpacity: 0.42,
  });
  // _p is used only for lens-focused visual shading; these records never enter poiPoints.
  m._p = p;
  m.bindTooltip(tooltipFor(p), { direction: "top", offset: [0, -4] });
  m.bindPopup(tooltipFor(p));
  m.addTo(groups.pedestrian);
  return m;
}

function refreshMobilityPopupCopy() {
  for (const group of [groups.bike, groups.pedestrian]) {
    group.eachLayer((marker) => {
      if (!marker._p || marker._cluster) return;
      marker.setTooltipContent(tooltipFor(marker._p));
      if (marker.getPopup()) marker.setPopupContent(tooltipFor(marker._p));
    });
  }
}

function renderPedestrianActivity() {
  groups.pedestrian.clearLayers();
  const observations = new Map(pedestrianStations.map((station) => [station.stationId, station]));
  const locations = pedestrianCounterLocations.length ? pedestrianCounterLocations : pedestrianStations;
  const source = pedestrianMeta?.source || {};
  locations.forEach((location) => {
    const observed = observations.get(location.stationId) || {};
    const editionState = pedestrianMeta?.editionState || source.publicationState || "current";
    addPedestrianActivityMarker({
      ...location,
      ...observed,
      type: "pedestrian",
      provenance: editionState === "historical" || editionState === "historical_lkg" ? "historical" : "published",
      sourceEditionState: editionState,
      sourceRetrievedAt: source.retrievedAt || null,
      sourceUrl: source.resourceUrl || source.datasetUrl || null,
    });
  });
}

function addParkContextMarker(p) {
  const color = LAYER_COLOR.park;
  const m = L.circleMarker([p.lat, p.lon], {
    radius: 3.6,
    color,
    fillColor: color,
    weight: 1,
    opacity: 0.8,
    fillOpacity: 0.22,
  });
  m._context = p;
  m.bindTooltip(tooltipFor(p), { direction: "top", offset: [0, -4] });
  m.addTo(groups.park);
  return m;
}

function renderParkContext() {
  groups.park.clearLayers();
  parkPoints.forEach(addParkContextMarker);
}

// Cluster copy follows the K4 shell dictionary (EN source, ES translation) and is
// rebuilt in place on a language switch (refreshClusterCopy) so an open map keeps
// its markers and focus. The accommodation sub-filter label is a legacy-catalogue
// phrase (data-label on the <option>), so it goes through the same ES catalogue.
function clusterCategoryLabel(type) {
  if (type === "stay" && stayKindFilter !== "all") {
    const label = stayFilterLabel();
    return shellLanguage() === "es" ? localizeCopyEs(label) : label;
  }
  return shellT(`layer.${type}`);
}
function clusterCopy(type, count) {
  const label = clusterCategoryLabel(type);
  return {
    title: `${count} ${label}`,
    note: shellT("map.clusterNote"),
    name: shellTemplate("map.clusterName", { count, label }),
  };
}
function refreshClusterCopy() {
  DENSE_LAYER_TYPES.forEach((type) => groups[type].eachLayer((m) => {
    if (!m._cluster) return;
    const copy = clusterCopy(type, m._cluster.count);
    m.setTooltipContent(`<b>${copy.title}</b><br>${copy.note}`);
    m.getElement()?.setAttribute("aria-label", copy.name);
  }));
}

function addClusterMarker(type, cluster) {
  const count = cluster.count;
  const size = count >= 100 ? 46 : count >= 30 ? 42 : 38;
  const m = L.marker([cluster.lat, cluster.lon], {
    bubblingMouseEvents: false,
    keyboard: true,
    icon: L.divIcon({
      className: "poi-cluster-icon",
      html: `<div class="poi-cluster cluster-${type}"><span>${count}</span></div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    }),
  });
  m._cluster = cluster;
  m._p = { type, lat: cluster.lat, lon: cluster.lon };
  const copy = clusterCopy(type, count);
  m.bindTooltip(`<b>${copy.title}</b><br>${copy.note}`, { direction: "top", offset: [0, -8] });
  // The divIcon has no text alternative of its own; name it for assistive tech
  // (category + count + the zoom action the click/Enter performs).
  m.on("add", () => m.getElement()?.setAttribute("aria-label", clusterCopy(type, count).name));
  const zoomToCluster = () => {
    const nextZoom = Math.min(16, Math.max(map.getZoom() + 1, 15));
    map.setView([cluster.lat, cluster.lon], nextZoom, { animate: true });
  };
  m.on("click", zoomToCluster);
  // Leaflet 1.9 maps Enter to click only for popups, so a focused cluster
  // (keyboard: true) would otherwise be a dead tab stop.
  m.on("keypress", (e) => {
    const key = e.originalEvent;
    if (key.key !== "Enter" && key.key !== " ") return;
    key.preventDefault();
    zoomToCluster();
  });
  m.addTo(groups[type]);
  return m;
}

function visiblePoiPoints() {
  return filterPoiPointsByRailMode(filterPoiPointsByStayKind(poiPoints, stayKindFilter), railModeFilter);
}

function mapPoiPoints() {
  return filterPoiPointsByStayKind(poiPoints, stayKindFilter)
    .filter((point) => point.type !== "rail" || railModeMapVisible[point.mode] !== false);
}

function renderRailNetworkMapControls(points = poiPoints) {
  const counts = countRailModes(points);
  for (const mode of ["metro", "cercanias"]) {
    const input = document.querySelector(`[data-rail-mode-visible="${mode}"]`);
    const count = counts.get(mode) || 0;
    const declared = runtimeLayerMetadata?.rail?.mode_status?.[mode];
    const sourceUnavailable = declared?.ok === false || layerStatus.rail === "unavailable";
    const noStations = !sourceUnavailable && count === 0;
    const unavailable = sourceUnavailable || noStations;
    const countNode = document.getElementById(mode === "metro" ? "railMetroMapCount" : "railCercaniasMapCount");
    if (countNode) countNode.textContent = sourceUnavailable
      ? shellT("rail.map.unavailable")
      : noStations
        ? shellT("rail.map.noStations")
        : shellTemplate("rail.map.count", { n: count.toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB") });
    if (input) {
      input.disabled = unavailable;
      input.checked = !unavailable && railModeMapVisible[mode] !== false;
      input.title = sourceUnavailable ? shellTemplate("mobility.componentUnavailable", { name: shellT(`rail.map.${mode}`) })
        : noStations ? shellT("rail.map.noStations") : shellTemplate("rail.map.count", { n: count });
    }
  }
}

function stayFilterLabel() {
  const select = document.getElementById("stayKindFilter");
  return select?.selectedOptions?.[0]?.dataset?.label || "All accommodation";
}

function rebuildDenseLayer(type) {
  const group = groups[type];
  group.clearLayers();
  const points = mapPoiPoints().filter((p) => p.type === type);
  const zoom = map.getZoom();

  if (!shouldClusterDenseLayer(zoom)) {
    points.forEach(addMarker);
    return;
  }

  clusterPointsByPixelGrid(points, zoom).forEach((cluster) => {
    if (cluster.count === 1) addMarker(cluster.points[0]);
    else addClusterMarker(type, cluster);
  });
}

// Keyboard focus lifecycle (#149 N1). Every zoomend rebuilds the clusters, which destroys the focused marker and would
// drop focus to <body>. When a cluster has KEYBOARD focus (:focus-visible) the rebuild hands focus to the nearest
// surviving cluster (same category first, within CLUSTER_FOCUS_RADIUS_PX of where the old one was), otherwise to the
// map container (e.g. z16, where clustering is off). A cluster focused by a pointer is not :focus-visible, so mouse
// behaviour is unchanged; focus is never left on a detached node.
const CLUSTER_FOCUS_RADIUS_PX = 120;
function captureKeyboardClusterFocus() {
  const active = document.activeElement;
  if (!active || !active.classList || !active.classList.contains("poi-cluster-icon") || !active.matches(":focus-visible")) return null;
  let origin = null;
  DENSE_LAYER_TYPES.forEach((type) => groups[type].eachLayer((m) => {
    if (m._cluster && m.getElement() === active) origin = { type, latlng: L.latLng(m._cluster.lat, m._cluster.lon) };
  }));
  return origin;
}
function restoreKeyboardClusterFocus(origin) {
  if (!origin) return;
  const from = map.latLngToContainerPoint(origin.latlng);
  const candidates = [];
  DENSE_LAYER_TYPES.forEach((type) => groups[type].eachLayer((m) => {
    const el = m._cluster && m.getElement();
    if (!el) return;
    const distance = from.distanceTo(map.latLngToContainerPoint(m.getLatLng()));
    if (distance <= CLUSTER_FOCUS_RADIUS_PX) candidates.push({ el, distance, otherType: type !== origin.type });
  }));
  candidates.sort((a, b) => Number(a.otherType) - Number(b.otherType) || a.distance - b.distance);
  const target = candidates.length ? candidates[0].el : map.getContainer();
  target.focus({ preventScroll: true });
}

function rebuildDenseLayers() {
  const keyboardFocus = captureKeyboardClusterFocus();
  DENSE_LAYER_TYPES.forEach(rebuildDenseLayer);
  shadeMarkersOutsideActiveLens();
  restoreKeyboardClusterFocus(keyboardFocus);
}

function renderPoiLayers() {
  groups.museum.clearLayers();
  groups.info.clearLayers();
  // Rail is a sparse layer re-rendered whenever the represented network
  // changes, so it must be cleared here too: otherwise a second render would
  // draw the stations a second time on top of the first.
  groups.rail.clearLayers();
  mapPoiPoints()
    .filter((p) => !DENSE_LAYER_TYPES.has(p.type))
    .forEach(addMarker);
  rebuildDenseLayers();
}

function drawHatiStudyArea() {
  if (!hatiStudyArea?.bounds) return;
  const { lat_min, lat_max, lon_min, lon_max } = hatiStudyArea.bounds;
  const area = L.rectangle(
    [
      [lat_min, lon_min],
      [lat_max, lon_max],
    ],
    {
      color: "#ffb04a",
      weight: 1.4,
      opacity: 0.72,
      fillColor: "#ffb04a",
      fillOpacity: 0.025,
      dashArray: "7 7",
      interactive: true,
    }
  );
  area.bindTooltip(
    "<b>HATI pilot study area</b><br>Prado–Retiro–Atocha · ≈3.5 km²<br>Boundary only — thermal evidence exists only at sampled points.",
    { sticky: true, direction: "top" }
  );
  area.addTo(groups.heat);
}

function rebuildHeatLayer() {
  groups.heat.clearLayers();
  drawHatiStudyArea();
  hatiAssets.forEach((a) => addMarker(hatiPointFor(a, timestep)));
  refresh();
}

function isHatiVisible() {
  return map.hasLayer(groups.heat);
}

function syncHatiUi(on) {
  const details = document.getElementById("hatiEvidenceDetails");
  const timeSelect = document.getElementById("timeSelect");
  const toggle = document.querySelector('[data-layer="heat"]');

  if (details) details.hidden = !on;
  if (timeSelect) {
    timeSelect.disabled = !on;
    timeSelect.title = on ? "HATI model time" : "Enable HATI research evidence to change model time";
  }
  if (toggle) {
    toggle.checked = on;
    toggle.setAttribute("aria-checked", String(on));
  }
}

function isPedestrianVisible() {
  return map.hasLayer(groups.pedestrian);
}

// WHY THIS EXISTS. The pedestrian snapshot is built by CI
// (.github/workflows/deploy-pages.yml), so data/pedestrian_activity.json in a
// checkout is the committed `available: false` stub. Before this, the only trace
// of that was `toggle.disabled = true` plus a `title` tooltip — invisible on
// touch, and unreachable by keyboard because a disabled input is not focusable.
// The control therefore looked identical to a working one and silently refused to
// activate. It now stays focusable (`aria-disabled`), the row carries a visual
// state, and the reason is rendered as text that `aria-describedby` points at.
// WHY THIS EXISTS. There is more than one reason the counter layer can be
// missing, and they are not interchangeable in public. In a checkout the
// snapshot was never built; on the deployed site the build DID run and the
// municipal portal refused the request (HTTP 403, recorded in the artifact).
// Showing the checkout sentence on the live site states a cause that is
// verifiably false, in a tool whose whole value is evidence traceability.
// The artifact names its own reason in `unavailableReason`; an artifact that
// names none (or that could not be read at all) gets a message that says the
// cause is unknown rather than inventing one.
function pedestrianUnavailableCopyKey(meta = pedestrianMeta) {
  switch (meta?.unavailableReason) {
    case "not_built_in_checkout":
      return "layer.pedestrianUnavailable";
    case "source_request_rejected":
      return "layer.pedestrianUnavailableSourceRejected";
    case "source_request_failed":
      return "layer.pedestrianUnavailableSourceFailed";
    default:
      break;
  }
  // FALLBACK FOR AN ARTIFACT OLDER THAN THIS FIELD. The deployed snapshot is
  // rebuilt on every push, but the one already being served was written before
  // `unavailableReason` existed and states its cause only in prose. Read that
  // prose rather than fall back to "unknown" on a cause the artifact does name.
  const error = typeof meta?.error === "string" ? meta.error : "";
  if (!error.trim()) return "layer.pedestrianUnavailableUnknown";
  if (/checkout/i.test(error)) return "layer.pedestrianUnavailable";
  if (/\b403\b|forbidden/i.test(error)) return "layer.pedestrianUnavailableSourceRejected";
  return "layer.pedestrianUnavailableSourceFailed";
}

function pedestrianUnavailableReason() {
  return shellT(pedestrianUnavailableCopyKey());
}

function renderPedestrianLayerAvailability() {
  const toggle = document.querySelector('[data-layer="pedestrian"]');
  const row = document.querySelector('[data-layer-row="pedestrian"]');
  const state = document.getElementById("pedestrianLayerState");
  const unavailable = pedestrianStatus === "unavailable";
  const source = pedestrianMeta?.source || {};
  const date = source.retrievedAt ? String(source.retrievedAt).slice(0, 10) : "—";
  const period = { from: pedestrianMeta?.dateMin || "—", to: pedestrianMeta?.dateMax || "—", retrieved: date };
  const statusText = pedestrianStatus === "historical"
    ? shellTemplate("pedestrian.historicalState", period)
    : pedestrianStatus === "locations_only"
      ? shellTemplate("pedestrian.locationOnlyState", { n: pedestrianCounterLocations.length })
      : unavailable
        ? pedestrianUnavailableReason()
        : shellT("layer.pedestrianAvailable");
  if (toggle) {
    // Deliberately NOT `disabled`: that removes the control from the tab order,
    // which is exactly what hid the reason from keyboard users.
    toggle.disabled = false;
    toggle.setAttribute("aria-disabled", String(unavailable));
    toggle.title = statusText;
  }
  if (row) row.dataset.state = unavailable ? "unavailable" : pedestrianStatus === "published" ? "available" : pedestrianStatus;
  if (state) {
    state.textContent = statusText;
    state.hidden = pedestrianStatus === "published";
  }
}

function renderBikeLayerAvailability() {
  const toggle = document.querySelector('[data-layer="bike"]');
  const row = document.querySelector('[data-layer-row="bike"]');
  const state = document.getElementById("bikeLayerState");
  const metadata = runtimeLayerMetadata?.bike || {};
  const unavailable = layerStatus.bikes === "unavailable";
  const historical = layerStatus.bikes === "historical";
  if (toggle) {
    toggle.setAttribute("aria-disabled", String(unavailable));
    toggle.title = unavailable
      ? shellT("layer.bikeUnavailable")
      : historical
        ? shellTemplate("layer.bikeHistoricalState", {
          date: String(metadata.edition_metadata?.retrieved_at || "—").slice(0, 10),
          count: Number(metadata.count || 0).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB"),
          virtual: metadata.edition_metadata?.capture_report?.virtual_stations ?? "—",
          unavailable: metadata.edition_metadata?.capture_report?.unavailable_at_retrieval ?? "—",
        })
        : shellT("mobility.snapshotPopup", { date: String(metadata.edition_metadata?.retrieved_at || "—").slice(0, 10) });
    if (unavailable) {
      toggle.checked = false;
      toggle.setAttribute("aria-checked", "false");
      setLayerVisible("bike", false);
    }
  }
  if (row) row.dataset.state = unavailable ? "unavailable" : historical ? "historical" : "available";
  if (state) {
    state.textContent = unavailable
      ? shellT("layer.bikeUnavailable")
      : historical
        ? shellTemplate("layer.bikeHistoricalState", {
          date: String(metadata.edition_metadata?.retrieved_at || "—").slice(0, 10),
          count: Number(metadata.count || 0).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB"),
          virtual: metadata.edition_metadata?.capture_report?.virtual_stations ?? "—",
          unavailable: metadata.edition_metadata?.capture_report?.unavailable_at_retrieval ?? "—",
        })
        : "";
    state.hidden = !unavailable && !historical;
  }
}

function syncPedestrianUi(on) {
  const card = document.getElementById("pedestrianCard");
  const toggle = document.querySelector('[data-layer="pedestrian"]');
  if (card) card.hidden = !on;
  if (toggle) {
    toggle.checked = on;
    toggle.setAttribute("aria-checked", String(on));
  }
  // The pedestrian reading lives in PLACE Detail: switching its layer on opens it.
  if (on) openPlaceDetail();
}

function setLayerVisible(name, on) {
  if (name === "hospitality") {
    setHospitalityVisible(on);
    renderRailGroupBadges();
    return;
  }
  if (on) {
    if (!map.hasLayer(groups[name])) map.addLayer(groups[name]);
  } else if (map.hasLayer(groups[name])) {
    map.removeLayer(groups[name]);
  }

  if (name === "heat") {
    syncHatiUi(on);
    refresh();
  }
  if (name === "pedestrian") {
    syncPedestrianUi(on);
    refresh();
  }
  if (name === "licences") {
    syncLicencesUi(on);
    refresh();
  }
  renderRailGroupBadges();
}

function centerOf(which) {
  const c = lensDrag?.which === which ? lensDrag.origin : lenses[which].marker.getLatLng();
  return { lat: c.lat, lon: c.lng };
}

function radiusFor(which) { return radii[which]; }
function setLensRadius(which, value) { setLensRadiusState(radii, which, value); return radii[which]; }

function windowRelationship() {
  const distance = haversineMeters(centerOf("A"), centerOf("B"));
  const smaller = Math.min(radii.A, radii.B); const larger = Math.max(radii.A, radii.B);
  if (distance + smaller <= larger) return "Nested windows · records may be shared";
  if (distance < radii.A + radii.B) return "Overlapping windows · observations are not independent";
  return "";
}

// Geographic extraction eligibility of one Lens circle for the combined Mobility
// metric: derived from the Lens centre, its radius and the versioned extraction
// contract only, so it is deterministic and never needs to be persisted in a URL.
function mobilityEligibilityFor(which) {
  const geometry = activeAnalysisGeometry(which);
  if (geometry && geometry.kind === ANALYSIS_GEOMETRY.POLYGON) {
    // Eligibility asks a DIFFERENT question from membership: "does the rail
    // extraction actually cover the area being read?". For a polygon it is
    // answered over the CIRCUMSCRIBING circle, which contains the polygon, so the
    // test can only withhold Mobility more often than the polygon strictly
    // requires — never claim coverage the extraction does not have. This is the
    // one place an enclosing circle is used, and it is used in the safe
    // direction; it is never substituted for membership.
    const reference = geometryReferencePoint(geometry);
    const radiusM = Math.max(...geometry.ring.map((vertex) => haversineMeters(reference, vertex)));
    return LensExtractionBounds.railEligibility(reference, radiusM, railExtractionRecord);
  }
  return LensExtractionBounds.railEligibility(centerOf(which), radiusFor(which), railExtractionRecord);
}

// The ONE place per-Lens statistics are produced. A circle that is not wholly
// inside the rail extraction rectangle comes back WITHOUT a Mobility total (and
// without the bike/rail components it is made of), so no renderer downstream can
// display, compare, export or re-derive the truncated sum. Records and map
// markers are untouched.
function statsFor(which, includePlaceComponents = false) {
  const geometry = activeAnalysisGeometry(which);
  const points = poiStatsInGeometry(visiblePoiPoints(), geometry);
  const stats = LensExtractionBounds.applyMobilitySafety(points, mobilityEligibilityFor(which));
  // The comparison and export inputs keep their existing coverage gates. Place
  // can describe the independently counted BiciMAD and rail components without
  // recovering the suppressed combined sum.
  const railInside = poiPoints.filter((point) => point.type === "rail" && geometryContainsPoint(geometry, point));
  return includePlaceComponents ? {
    ...stats,
    observedBikeRecords: points.bike,
    observedMetroRecords: railInside.filter((point) => point.mode === "metro").length,
    observedCercaniasRecords: railInside.filter((point) => point.mode === "cercanias").length,
  } : stats;
}

// One side of the Mobility count metric, as the halo/compare builders consume it.
// `extraction` is the geographic evidence state; `sourceState` stays the layer's
// availability/provenance state — the two are never merged.
function mobilitySide(stats, sourceState) {
  return { value: stats.mobility, sourceState, extraction: { state: stats.mobilityEvidence.extractionState } };
}

function heatStatsFor(which) {
  const geometry = activeAnalysisGeometry(which);
  return hatiStatsInGeometry(
    hatiAssets, timestep, geometry, geometryContainsPoint, haversineMeters, geometryReferencePoint(geometry),
  );
}

function pedestrianStatsFor(which) {
  return pedestrianStatsInGeometry(pedestrianStations, activeAnalysisGeometry(which));
}

const STATUS_LABEL = {
  live: "LIVE",
  published: "DEPLOYMENT SNAPSHOT",
  historical: "HISTORICAL EDITION",
  partial: "PARTIAL NETWORKS",
  snapshot: "SNAPSHOT SAMPLE",
  unavailable: "UNAVAILABLE",
  locations_only: "LOCATIONS ONLY",
};

function renderLayerSourceNote() {
  // Source status is operational metadata, not one new warning per layer.
  // Group equal states without erasing partial/unavailable distinctions; keep
  // the three interpretation ceilings one explicit disclosure away.
  const container = document.getElementById("layerSourceNote");
  const wasOpen = container.querySelector(".layer-source-disclosure")?.open ?? false;
  const labels = {
    museums: "Museums",
    info: "Tourist info",
    bikes: "BiciMAD",
    rail: "Metro & Cercanías",
    stays: "Hotels & stays",
  };
  const entries = Object.entries(layerStatus).filter(([key]) => Object.hasOwn(labels, key));
  const groups = new Map();
  for (const [name, status] of entries) {
    if (!groups.has(status)) groups.set(status, []);
    groups.get(status).push(labels[name]);
  }
  const statuses = entries.map(([, status]) => status);
  const all = (state) => statuses.length > 0 && statuses.every((status) => status === state);
  const preview = all("published") ? `${entries.length} layers · deployment snapshot`
    : all("live") ? `${entries.length} layers · live`
    : statuses.includes("unavailable") ? `${entries.length} layers · some unavailable`
    : statuses.includes("partial") ? `${entries.length} layers · partial network evidence`
    : statuses.includes("historical") ? `${entries.length} layers · historical evidence`
    : statuses.includes("snapshot") ? `${entries.length} layers · partial sample`
    : `${entries.length} layers · mixed status`;

  const details = document.createElement("details");
  details.className = "layer-source-disclosure";
  details.open = wasOpen;
  const summary = document.createElement("summary");
  const heading = document.createElement("span");
  heading.className = "layer-source-heading";
  heading.textContent = "Sources & limits";
  const previewText = document.createElement("small");
  previewText.className = "layer-source-preview";
  previewText.textContent = preview;
  summary.append(heading, previewText);
  details.append(summary);

  const body = document.createElement("div");
  body.className = "layer-source-body";
  for (const status of ["published", "historical", "partial", "snapshot", "live", "unavailable"]) {
    const names = groups.get(status);
    if (!names?.length) continue;
    const group = document.createElement("section");
    group.className = "layer-source-group";
    group.dataset.status = status;
    const badge = document.createElement("strong");
    badge.className = "layer-source-status";
    badge.textContent = STATUS_LABEL[status];
    const namesList = document.createElement("ul");
    namesList.className = "layer-source-names";
    for (const name of names) {
      const item = document.createElement("li");
      item.textContent = name;
      namesList.append(item);
    }
    group.append(badge, namesList);
    const note = status === "published"
      ? "Deployment snapshots are generated from the public sources during the latest site deploy."
      : status === "historical"
        ? shellT("layer.sourceHistorical")
      : status === "partial"
        ? shellT("layer.railPartial")
      : status === "snapshot"
        ? "Curated fallback counts are a partial sample, not a complete inventory."
        : null;
    if (note) {
      const explanation = document.createElement("p");
      explanation.textContent = note;
      group.append(explanation);
    }
    body.append(group);
  }

  function addContextStatus(label, status, warning) {
    const block = document.createElement("section");
    block.className = "layer-source-context";
    const title = document.createElement("span");
    title.className = "layer-source-context-label";
    title.textContent = label;
    const badge = document.createElement("strong");
    badge.className = "layer-source-status";
    badge.dataset.status = status;
    badge.textContent = STATUS_LABEL[status] ?? STATUS_LABEL.unavailable;
    const description = document.createElement("p");
    description.textContent = warning;
    block.append(title, badge, description);
    body.append(block);
  }
  addContextStatus("Observed pedestrian activity", pedestrianStatus,
    "Pedestrian counters are observed activity evidence, not tourist counts, and are excluded from POI/category-mix metrics.");
  addContextStatus("Principal parks (context)", parkStatus,
    "Park context is excluded from lens counts, category mix, nearest features and A/B comparisons.");
  const groupingNote = document.createElement("p");
  groupingNote.className = "layer-source-render-note";
  groupingNote.textContent = "Hotels & stays and BiciMAD are visually grouped below zoom 16; lens counts still use every record.";
  body.append(groupingNote);
  details.append(body);
  container.replaceChildren(details);
}

function renderDeploymentPoiCount() {
  const note = document.getElementById("deploymentPoiCount");
  if (!note) return;
  if (!deploymentPoiRecordsReady) {
    note.textContent = shellT("drawer.operationalPoiRecordsLoading");
    return;
  }
  const count = poiPoints.length.toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB");
  note.textContent = shellT("drawer.operationalPoiRecords").replace("{count}", count);
}

function outsideHatiPilot(geometry) {
  const bounds = hatiStudyArea?.bounds;
  if (!bounds || !geometry) return false;
  const rectangle = { south: bounds.lat_min, north: bounds.lat_max, west: bounds.lon_min, east: bounds.lon_max };
  if (geometry.kind === ANALYSIS_GEOMETRY.CIRCLE) {
    return LensExtractionBounds.eligibility(geometry.center, geometry.radiusM, rectangle).state === LensExtractionBounds.STATE.OUTSIDE;
  }
  // An enclosing box can prove disjointness. An overlap is inconclusive, so
  // the card then reports only that the geometry has no admissible samples.
  const { ring } = geometry;
  return ring.every((p) => p.lat < rectangle.south) || ring.every((p) => p.lat > rectangle.north)
    || ring.every((p) => p.lon < rectangle.west) || ring.every((p) => p.lon > rectangle.east);
}

function renderHeatMetric(h, geometry) {
  const hv = document.getElementById("heatValue");
  const hf = document.getElementById("heatFoot");
  hv.style.color = "";

  if (!isHatiVisible()) {
    hv.textContent = "Off";
    hv.className = "metric-value abstain";
    hf.textContent = "enable HATI research evidence";
    return h;
  }

  if (h.evidence === "NONE") {
    hv.textContent = "No evidence";
    hv.className = "metric-value abstain";
    hf.textContent = shellT(outsideHatiPilot(geometry) ? "coverage.hatiOutside" : "coverage.hatiNoSamples");
  } else {
    hv.textContent = h.mean.toFixed(1) + "°C";
    hv.className = "metric-value";
    hv.style.color = utciCategoryColor(h.mean);
    const samples = shellTemplate(h.count === 1 ? "coverage.hatiSample" : "coverage.hatiSamples", { n: h.count });
    hf.textContent = [samples, hatiStudyDate, timestep].filter(Boolean).join(" · ");
  }
  // K11 (#73): return the drawn projection so refresh() captures the SAME object
  // it rendered — the stats are computed once, never recomputed for the export.
  return h;
}

function renderPedestrianMetric(p) {
  const card = document.getElementById("pedestrianCard");
  const value = document.getElementById("pedestrianValue");
  const foot = document.getElementById("pedestrianFoot");
  if (!card || !value || !foot || !isPedestrianVisible()) return p;

  if (pedestrianStatus === "unavailable") {
    value.textContent = shellT("pedestrian.noData");
    value.className = "activity-card-value abstain";
    foot.textContent = pedestrianUnavailableReason();
    return p;
  }

  if (p.evidence === "NONE") {
    value.textContent = pedestrianStatus === "locations_only"
      ? shellT("pedestrian.noData")
      : shellT("pedestrian.noSensorEvidence");
    value.className = "activity-card-value abstain";
    const geometry = activeAnalysisGeometry(active);
    const locationsHere = pedestrianCounterLocations.filter((point) => geometryContainsPoint(geometry, point)).length;
    foot.textContent = pedestrianStatus === "locations_only"
      ? shellTemplate("pedestrian.locationOnlyState", { n: pedestrianCounterLocations.length })
      : locationsHere
        ? shellTemplate("pedestrian.locationNoObservationsHere", { n: locationsHere })
      : shellT("pedestrian.noCounterHere");
    if (pedestrianStatus === "historical" && pedestrianMeta?.dateMin && pedestrianMeta?.dateMax) {
      foot.textContent += ` · ${shellTemplate("pedestrian.period", { from: pedestrianMeta.dateMin, to: pedestrianMeta.dateMax })}`;
    }
    return p;
  }

  value.textContent = `${Math.round(p.meanObserved).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB")} ${shellT(p.stationCount === 1 ? "pedestrian.unitOne" : "pedestrian.unit")}`;
  value.className = "activity-card-value";
  // The footer names the geometry the count was actually taken over. Saying
  // "900 m radius" over a polygon-derived count would attach a radius to a
  // figure that has none.
  const geometry = activeAnalysisGeometry(active);
  const extent = geometry.kind === ANALYSIS_GEOMETRY.POLYGON
    ? shellTemplate("pedestrian.geometryPolygon", { area: formatAreaKm2(polygonAreaKm2(geometry.ring)) })
    : shellTemplate("pedestrian.geometryCircle", { extent: formatLensRadius(radiusFor(active)) });
  const parts = [
    shellTemplate("pedestrian.countersHere", { n: p.stationCount.toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB") }),
    extent,
  ];
  if (pedestrianMeta?.dateMin && pedestrianMeta?.dateMax) {
    parts.push(shellTemplate("pedestrian.period", { from: pedestrianMeta.dateMin, to: pedestrianMeta.dateMax }));
  }
  if (pedestrianStatus === "historical" && pedestrianMeta?.source?.retrievedAt) {
    parts.push(shellTemplate("pedestrian.popupRetrieved", { date: String(pedestrianMeta.source.retrievedAt).slice(0, 10) }));
  }
  foot.textContent = parts.join(" · ");
  // K11 (#73): return the drawn projection so refresh() reuses it for the export
  // capture rather than recomputing pedestrianStatsFor(active) a second time.
  return p;
}

function renderMix(s) {
  const mobilityStatus = combinedStatus(layerStatus, ["bikes", "rail"]);
  const counts = { Museum: s.museum, Stay: s.stay, Bike: s.mobility, Info: s.info };
  const statuses = {
    Museum: layerStatus.museums,
    Stay: layerStatus.stays,
    // "withheld" (geographic extraction) is not "unavailable" (source): the mix
    // names it separately and leaves the category out of the denominator.
    Bike: mobilityStatus !== "unavailable" && s.mobilityEvidence.withheld ? "withheld" : mobilityStatus,
    Info: layerStatus.info,
  };
  const mix = categoryMixState(counts, statuses);
  const { rows, label } = mix;
  Object.entries(rows).forEach(([k, row]) => {
    const bar = document.getElementById("bar" + k);
    const pctEl = document.getElementById("pct" + k);
    if (row.na) {
      bar.style.width = "0%";
      pctEl.textContent = row.withheld ? "—" : "N/A";
    } else {
      bar.style.width = row.pct + "%";
      pctEl.textContent = row.pct + "%";
    }
  });
  document.getElementById("mixLabel").textContent = label;
  // K11 (#73): return the frozen mix projection so refresh() can hand the SAME
  // object to the PLACE capture instead of computing categoryMixState twice.
  return mix;
}

function renderNearest(s) {
  document.getElementById("nearestList").innerHTML = s.nearest.length
    ? s.nearest
        .map(
          (p) =>
            `<li><i class="dot dot-${p.type} dot-inline"></i>${p.name}<em>${Math.round(p.d)} m</em></li>`
        )
        .join("")
    : "<li>No mapped points in lens.</li>";
}

function comparisonCell(value, metricId, stateCode) {
  if (value != null) {
    if (metricId === "utci") return `${value.toFixed(1)}°C`;
    if (metricId === "pedestrian") return `${value.toFixed(1)} observed pedestrians/hour`;
    return String(value);
  }
  return ({ OFF: "Off", UNAVAILABLE: "Unavailable", NO_EVIDENCE: "No evidence", INCOMPATIBLE: "Withheld" })[stateCode] || "—";
}

function comparisonDeltaCell(state, metricId) {
  if (!state.comparable) return state.id === "off" ? "Off" : state.id === "unavailable" ? "Unavailable" : "Withheld";
  if (metricId === "utci") return `${state.delta > 0 ? "+" : ""}${state.delta.toFixed(1)}°C`;
  if (metricId === "pedestrian") {
    const base = `${state.delta > 0 ? "+" : ""}${state.delta.toFixed(1)} observed pedestrians/hour`;
    return state.id === "valid-partial" ? `${base} · sample` : state.id === "valid-deployment" ? `${base} · deploy` : base;
  }
  const base = state.delta > 0 ? `+${state.delta}` : String(state.delta);
  return state.id === "valid-partial" ? `${base} · sample` : state.id === "valid-deployment" ? `${base} · deploy` : base;
}

function setComparisonRow(prefix, state, metricId) {
  const aCell = document.getElementById(`${prefix}A`);
  const bCell = document.getElementById(`${prefix}B`);
  aCell.textContent = comparisonCell(state.aValue, metricId, state.stateA);
  bCell.textContent = comparisonCell(state.bValue, metricId, state.stateB);
  aCell.title = [state.aCoverage, state.qualifierA, state.qualifier].filter(Boolean).join(". ");
  bCell.title = [state.bCoverage, state.qualifierB, state.qualifier].filter(Boolean).join(". ");
  document.getElementById(prefix).textContent = comparisonDeltaCell(state, metricId);
}

const SHAPE_METRIC_ROWS = Object.freeze({
  tourism: "cmpPoi", museum: "cmpMuseum", info: "cmpInfo", stays: "cmpStay",
  mobility: "cmpMobility", pedestrian: "cmpPedestrian", utci: "cmpHeat",
});
const shapeText = (key) => shellT(`compare.shape.${key}`);
const shapeFormatters = new Map();
function shapeNumber(value, { signed = false, decimals = 0 } = {}) {
  const language = shellLanguage();
  const key = `${language}:${decimals}:${signed}`;
  if (!shapeFormatters.has(key)) shapeFormatters.set(key, new Intl.NumberFormat(language, {
    maximumFractionDigits: decimals, signDisplay: signed ? "exceptZero" : "auto",
  }));
  return shapeFormatters.get(key).format(value);
}

function shapeUnit(unit, compact) {
  if (unit === "°C") return unit;
  const shortened = { density: "shortDensity", records: "shortRecords" };
  return shapeText(`unit.${compact ? shortened[unit] ?? unit : unit}`);
}

function shapeLayout(enabled) {
  const panel = document.getElementById("compareLine");
  const kind = enabled ? "shapes" : "circles";
  if (panel.dataset.geometryComparison === kind) return;
  panel.dataset.geometryComparison = kind;
  const header = document.getElementById("compareMetricHeader");
  header.dataset.i18n = enabled ? "compare.shape.indicator" : "compare.circle.metricHeader";
  header.textContent = shellT(header.dataset.i18n);
  const table = document.getElementById("compareTableWrap");
  document.getElementById(enabled ? "compareShapeTableSlot" : "compareCircleTableSlot").append(table);
  if (!enabled) table.querySelectorAll("td[aria-label]").forEach((cell) => cell.removeAttribute("aria-label"));
}

function shapeSideText(row, side, compact = false) {
  const value = row.sides[side];
  if (value.value == null) return shapeText(value.status);
  const decimal = row.id === "utci" || row.id === "pedestrian";
  const lines = [`${shapeNumber(value.value, { decimals: decimal ? 1 : 0 })} ${shapeUnit(row.unit, compact)}`];
  if (value.density != null) lines.push(`${shapeNumber(value.density, { decimals: 2 })} ${shapeUnit("density", compact)}`);
  if (value.samples != null) lines.push(`${value.samples} ${shapeText(row.id === "utci" ? "samples" : "stations")}`);
  if (["partial-source", "outside-coverage", "partial-coverage", "coverage-unavailable"].includes(value.status)) {
    lines.push(shapeText(value.status));
  }
  return lines.join("\n");
}

function shapeDeltaText(row, compact = false) {
  if (row.delta == null) return shapeText(row.reason);
  const unit = row.basis === "density" ? "density" : row.unit;
  const value = `${shapeNumber(row.delta, { signed: true, decimals: row.basis === "count" ? 0 : 2 })} ${shapeUnit(unit, compact)}`;
  return row.basis === "density" && row.rawDelta != null
    ? `${value}\n${shapeNumber(row.rawDelta, { signed: true })} ${shapeUnit(row.unit, compact)}`
    : value;
}

const shapeScope = (kind) => kind === ANALYSIS_GEOMETRY.POLYGON ? "LENS_POLYGON" : "LENS_CIRCLE";
const shapeAreaText = (area) => `${shapeNumber(area.areaKm2, { decimals: area.areaKm2 < 0.01 ? 8 : 2 })} km²`;

function shapeAreaLabel(side, area) {
  const type = shellT(area.kind === ANALYSIS_GEOMETRY.POLYGON ? "toolbar.polygon" : "toolbar.circle");
  return `${side} · ${type} · ${shapeAreaText(area)}`;
}

function shapeSource(id, row) {
  const sources = loadedPoiSourceStatus;
  const state = ({ museum: sources.museums, info: sources.info, bike: sources.bikes, rail: sources.rail })[id]
    ?? row.sides.A.sourceState ?? row.sides.A.status;
  const resolvedId = state === "snapshot" ? "snapshot_fallback" : id;
  const provenance = k11SourceProvenance(resolvedId);
  const publisher = shell.registry?.sources.find((source) => source.id === id);
  // A live read of the committed accommodation crosswalk is NOT a third-party
  // retrieval: the file ships with this deployment and does not change between
  // two page loads. It is identified by its own contract version, and it claims
  // no retrieval date, because this page's clock is not when the project
  // retrieved the register. Stamping the clock here made two readings of the
  // same immutable file compare as different source versions, so a saved session
  // could not be reproduced (#290).
  const liveStayRegister = state === "live" && id === "stay";
  const version = id === "hati" ? hatiSourceVersion : id === "pedestrian" ? pedestrianMeta.generatedAt ?? null
    : state === "published" || (state === "unavailable" && id === "stay") ? loadedPoiVersion
    : state === "snapshot" ? provenance.freshness?.retrieved_at ?? null
    : state === "live" ? (liveStayRegister ? loadedStayRegisterVersion : loadedPoiLiveRetrievedAt) : null;
  const retrieved = id === "pedestrian" || (id !== "hati" && !liveStayRegister && ["published", "live"].includes(state));
  return { ...provenance, state, version, component: id,
    dataset_url: publisher?.dataset_url ?? null, license: publisher?.license ?? null,
    reuse_terms: publisher?.reuse_terms ?? null,
    fallback_excluded: id === "stay" && ["snapshot", "live"].includes(sources.stays),
    ...(retrieved ? { freshness: { ...provenance.freshness, retrieved_at: version } } : {}),
  };
}

function renderShapeEvidence(model) {
  const evidence = document.getElementById("cmpEvidence");
  const summary = document.createElement("p");
  summary.textContent = shapeText("evidence");
  const children = [summary];
  const append = (text) => {
    const p = document.createElement("p");
    p.textContent = text;
    children.push(p);
  };
  append(`A · ${shapeText(model.areas.A.coverage)} | B · ${shapeText(model.areas.B.coverage)}`);
  if (!model.equalAreas) append(shapeText("rawWithheld"));
  append(shapeText("limit.licences"));
  for (const [id, row] of Object.entries(model.rows)) {
    const sources = row.sourceIds.map((sourceId) => shapeSource(sourceId, row));
    const descriptions = sources.map((source) =>
      [source.display_name || source.id, source.freshness?.reference_date ?? source.freshness?.retrieved_at, shapeText(source.state)]
        .filter(Boolean).join(" · "));
    const context = id === "stays" ? `${shapeText("filter")} ${model.filters.stayKind === "all" ? shapeText("all") : model.filters.stayKind}`
      // Mobility is rail + BiciMAD, so a reader has to be told which rail
      // network the figure was read over, exactly as for accommodation.
      : id === "mobility" && model.filters.railMode && model.filters.railMode !== "all"
        ? `${shapeText("filter")} ${model.filters.railMode}`
      : id === "utci" ? row.period : "";
    const periods = id === "pedestrian" ? ["A", "B"].map((side) => {
      const reading = row.sides[side];
      return reading.dateMin && reading.dateMax
        ? `${side} · ${reading.dateMin} → ${reading.dateMax} · ${reading.observations} ${shapeText("observations")}` : "";
    }).filter(Boolean).join(" | ") : "";
    if (id === "info" || id === "museum") continue; // the POI line names both sources
    append([`${shapeText(`metric.${id}`)} · ${descriptions.join(" | ")}`, context, periods,
      row.reason ? shapeText(row.reason) : null,
      sources.some((source) => source.fallback_excluded) ? shapeText("catalogueOnly") : null,
      shapeText(`limit.${id}`)].filter(Boolean).join(". "));
  }
  evidence.replaceChildren(...children);
}

function renderShapeCompare(cached) {
  const geometries = { A: activeAnalysisGeometry("A"), B: activeAnalysisGeometry("B") };
  const areas = { A: SpatialComparison.areaProfile(geometries.A, geographyIndex), B: SpatialComparison.areaProfile(geometries.B, geographyIndex) };
  const stats = { A: active === "A" && cached ? cached.stats : statsFor("A"), B: active === "B" && cached ? cached.stats : statsFor("B") };
  const museum = layerStatus.museums ?? "unavailable";
  const info = layerStatus.info ?? "unavailable";
  const tourism = combinedStatus({ museum, info }, ["museum", "info"]);
  // Accommodation is eligible from the official register only. Since #290 the
  // live route reads the SAME committed register-to-callejero crosswalk the
  // deployment artefact is built from, so it is the same universe and is
  // eligible; a packaged sample never is (and accommodation now has none).
  const stays = layerStatus.stays === "published" || layerStatus.stays === "live"
    ? layerStatus.stays
    : "unavailable";
  const mobility = combinedStatus({ bike: layerStatus.bikes ?? "unavailable", rail: layerStatus.rail ?? "unavailable" }, ["bike", "rail"]);
  const pair = (key, sourceState) => ({
    A: { value: stats.A[key], sourceState }, B: { value: stats.B[key], sourceState },
  });
  const samples = (enabled, cachedValue, read) => ({
    enabled, A: enabled ? (active === "A" && cachedValue ? cachedValue : read("A")) : null,
    B: enabled ? (active === "B" && cachedValue ? cachedValue : read("B")) : null,
  });
  const model = SpatialComparison.build({
    geometries, areas,
    counts: {
      tourism: pair("tourism", tourism), museum: pair("museum", museum), info: pair("info", info),
      stays: pair("stay", stays),
      mobility: { A: mobilitySide(stats.A, mobility), B: mobilitySide(stats.B, mobility) },
    },
    pedestrian: { ...samples(isPedestrianVisible(), cached?.pedestrian, pedestrianStatsFor), sourceState: pedestrianStatus,
      period: pedestrianMeta?.source?.year == null ? null : String(pedestrianMeta.source.year) },
    utci: { ...samples(isHatiVisible(), cached?.heat, heatStatsFor), period: timestep },
    filters: { stayKind: stayKindFilter, railMode: railModeFilter },
  });
  lastShapeComparison = model;
  shapeLayout(true);
  for (const [id, prefix] of Object.entries(SHAPE_METRIC_ROWS)) {
    const row = model.rows[id];
    for (const side of ["A", "B"]) {
      const cell = document.getElementById(`${prefix}${side}`);
      cell.textContent = shapeSideText(row, side, true);
      cell.setAttribute("aria-label", shapeSideText(row, side));
      cell.title = "";
    }
    const delta = document.getElementById(prefix);
    delta.textContent = shapeDeltaText(row, true);
    delta.setAttribute("aria-label", shapeDeltaText(row));
    delta.dataset.state = row.delta == null ? "withheld" : "valid";
  }
  const labels = ["A", "B"].map((side) => shapeAreaLabel(side, areas[side]));
  const readout = document.getElementById("comparisonRadiusReadout");
  readout.textContent = labels.join(" | ");
  readout.setAttribute("aria-label", shapeText("areas"));
  document.getElementById("comparisonModeCue").textContent = shapeText(model.overlap);
  document.getElementById("compareTableWrap").setAttribute("aria-label", shapeText("table"));
  document.getElementById("compareEvidenceHeading").textContent = shapeText("evidenceTitle");
  document.querySelector(".comparetable").setAttribute("aria-label", shapeText("table"));
  document.getElementById("cmpPedestrianA").previousElementSibling.textContent = shapeText("metric.pedestrian");
  document.querySelector(".compare-lens-head small").textContent = shapeText(geometries.A.kind === geometries.B.kind ? "polygons" : "mixed");
  document.querySelectorAll(".cmp-metric-focus").forEach((button) => {
    button.disabled = !shapeMetricFocusable(model.rows[button.closest("tr").dataset.haloMetric]);
  });
  if (document.getElementById("compareDetail").open) renderShapeEvidence(model);
  lastHaloComparison = null;
  lastBridgeStates = null;
  lastBridgeContext = { spatial: model };
  if (selectedHaloMetric && !shapeMetricFocusable(model.rows[selectedHaloMetric])) selectedHaloMetric = null;
  if (focusedHaloMetric && !shapeMetricFocusable(model.rows[focusedHaloMetric])) setHaloMetricFocus(selectedHaloMetric, null);
  renderComparisonBridge();
  renderDecisionInsight();
  if (typeof k11 !== "undefined") k11.compareSensitivity = null;
  renderSpatialSensitivity();
  document.getElementById("comparisonHaloSummary").textContent = `${labels.join(". ")}. ${shapeText(model.overlap)}`;
  updateHaloLayout();
}

document.getElementById("compareDetail").addEventListener("toggle", (event) => {
  if (event.currentTarget.open && lastShapeComparison) renderShapeEvidence(lastShapeComparison);
});

function renderCompare(cached) {
  if (!bEnabled) {
    lastShapeComparison = null;
    // Single-lens: the halo still renders Lens A's four perimeter bars.
    // Spatial Sensitivity compares two A ↔ B window configurations, so turning
    // Lens B off removes the comparison the baseline described: the baseline is
    // dropped rather than kept against a reading that no longer exists.
    invalidateSpatialBaseline("evidence-changed");
    renderSpatialSensitivity();
    updateHalo();
    return;
  }
  if (polygonIsActiveGeometry("A") || polygonIsActiveGeometry("B")) {
    renderShapeCompare(cached);
    return;
  }
  lastShapeComparison = null;
  shapeLayout(false);
  document.getElementById("compareEvidenceHeading").textContent = shellT("sec.detail");
  document.getElementById("compareTableWrap").setAttribute("aria-label", shapeText("tableRegion"));
  document.querySelector(".compare-lens-head small").textContent = shellT("sec.circleOnly");
  document.querySelector(".comparetable").setAttribute("aria-label", shellT("compare.shape.circleTable"));
  document.getElementById("cmpPedestrianA").previousElementSibling.textContent = shapeText("pedestrianPanelOnly");
  document.getElementById("comparisonRadiusReadout").setAttribute("aria-label", shellT("compare.shape.radii"));
  document.getElementById("comparisonBridge").hidden = false;
  document.getElementById("decisionInsight").hidden = false;
  document.querySelectorAll(".cmp-metric-focus").forEach((button) => { button.disabled = false; });
  const a = statsFor("A");
  const b = statsFor("B");
  const hatiOn = isHatiVisible();
  const pedestrianOn = isPedestrianVisible();
  const ha = hatiOn ? heatStatsFor("A") : null;
  const hb = hatiOn ? heatStatsFor("B") : null;
  const pa = pedestrianOn ? pedestrianStatsFor("A") : null;
  const pb = pedestrianOn ? pedestrianStatsFor("B") : null;
  const radiusMode = radiusComparisonMode(radii.A, radii.B);
  const aoiA = geographyIndex?.municipalityContainsCircle?.(centerOf("A").lon, centerOf("A").lat, radii.A);
  const aoiB = geographyIndex?.municipalityContainsCircle?.(centerOf("B").lon, centerOf("B").lat, radii.B);
  // Count-metric evidence inputs. In production these are the live stats; the
  // gated regression override (never set in production) may substitute
  // deterministic {value, sourceState} pairs so tests run the real builders
  // below against fixed evidence.
  const ov = comparisonEvidenceOverride;
  const tourismStatus = combinedStatus(layerStatus, ["museums", "info"]);
  const stayStatus = combinedStatus(layerStatus, ["stays"]);
  const liveMobilityStatus = combinedStatus(layerStatus, ["bikes", "rail"]);
  const tourismInput = ov?.tourism || { a: { value: a.tourism, sourceState: tourismStatus }, b: { value: b.tourism, sourceState: tourismStatus } };
  const stayInput = ov?.stays || { a: { value: a.stay, sourceState: stayStatus }, b: { value: b.stay, sourceState: stayStatus } };
  const mobilityInput = ov?.mobility || { a: mobilitySide(a, liveMobilityStatus), b: mobilitySide(b, liveMobilityStatus) };
  const aoiState = ov?.aoiState ?? (radiusMode === "EQUAL_RADIUS" ? "not-required" : !aoiA || !aoiB || aoiA.state === "unavailable" || aoiB.state === "unavailable" ? "unavailable" : aoiA.eligible && aoiB.eligible ? "eligible" : aoiA.state === "outside" || aoiB.state === "outside" ? "outside" : "crosses");
  const comparison = buildHaloComparison({
    radiusMode, radii: { ...radii }, aoiState,
    references: getHaloReferences(), utciBand: getHaloUtciBand(),
    tourism: tourismInput,
    stays: stayInput,
    mobility: mobilityInput,
    // Same deterministic-override pattern as the three count metrics above: the
    // gated regression seam may substitute fixed UTCI evidence so tests exercise
    // the real utciState()/Bridge/Insight builders without depending on which
    // HATI samples happen to fall inside a lens. Null in production.
    utci: ov?.utci || { enabled: hatiOn, timestepA: timestep, timestepB: timestep, a: ha, b: hb },
  });
  // Pedestrian activity is a panel-only analytical comparison (not a halo bar).
  const pedestrianState = activityState({
    enabled: pedestrianOn, sourceState: pedestrianStatus,
    a: pa, b: pb, periodKey: pedestrianMeta?.source?.year != null ? String(pedestrianMeta.source.year) : null,
  });
  setComparisonRow("cmpPoi", comparison.metrics.tourism, "tourism");
  setComparisonRow("cmpStay", comparison.metrics.stays, "stays");
  for (const [prefix, state, name] of [["cmpPoi", comparison.metrics.tourism, "represented records"], ["cmpStay", comparison.metrics.stays, "represented catalogue records"]]) {
    const formatSide = (side) => {
      const raw = side === "A" ? state.aRawValue : state.bRawValue;
      if (raw == null) return "Unavailable";
      const rate = state.aoiEligible ? (side === "A" ? state.aValue : state.bValue) : null;
      const rawUnit = prefix === "cmpStay" ? "catalogue records" : "records";
      return `${raw} ${rawUnit}${rate == null ? "" : `\n${rate.toFixed(1)} ${name}/km²`}\nr ${formatLensRadius(radiusFor(side))}`;
    };
    document.getElementById(`${prefix}A`).textContent = formatSide("A");
    document.getElementById(`${prefix}B`).textContent = formatSide("B");
    const delta = document.getElementById(prefix);
    if (radiusMode === "UNEQUAL_RADIUS" && !state.comparable) delta.textContent = state.qualifier === "circle crosses Madrid AOI" ? "Withheld · circle crosses Madrid AOI" : state.qualifier === "circle outside Madrid AOI" ? "Withheld · circle outside Madrid AOI" : state.qualifier === "Madrid AOI unavailable" ? "Withheld · AOI unavailable" : "Withheld · source states incompatible";
    else if (radiusMode === "UNEQUAL_RADIUS") delta.textContent = `${state.delta > 0 ? "+" : ""}${state.delta.toFixed(1)} ${name}/km²`;
    else delta.textContent = comparisonDeltaCell(state, prefix === "cmpPoi" ? "tourism" : "stays");
  }
  const mobilityStatus = mobilityInput.a.sourceState;
  const mobilityState = buildCountPairState(mobilityInput.a, mobilityInput.b, radiusMode);
  setComparisonRow("cmpMobility", mobilityState, "mobility");
  for (const side of ["A", "B"]) {
    const value = side === "A" ? mobilityState.aValue : mobilityState.bValue;
    const withheld = side === "A" ? mobilityState.aWithheld : mobilityState.bWithheld;
    document.getElementById(`cmpMobility${side}`).textContent = withheld ? `Withheld\nr ${formatLensRadius(radiusFor(side))}` : value == null ? "Unavailable" : `${value} nodes\nr ${formatLensRadius(radiusFor(side))}`;
  }
  // The Mobility relationship cell derives its withheld reason from the SAME
  // authoritative model the Comparison Bridge uses, so the two never disagree:
  // valid + unequal → "different window sizes"; unavailable/incompatible +
  // unequal → the evidence reason (which takes precedence over the window
  // mismatch, since no valid pair exists). Equal radii keep the existing numeric
  // / honest-unavailable cell.
  const mobilityView = buildComparisonBridgeModel({ metricId: "mobility", state: mobilityState, radiusMode, radii: { ...radii } });
  document.getElementById("cmpMobility").textContent = radiusMode === "UNEQUAL_RADIUS" || mobilityState.id === "extraction-withheld"
    ? bridgeWithheldText(mobilityView.relationship.withheldReasonCode)
    : comparisonDeltaCell(mobilityState, "mobility");
  setComparisonRow("cmpPedestrian", pedestrianState, "pedestrian");
  setComparisonRow("cmpHeat", comparison.metrics.utci, "utci");
  const mobilityA = document.getElementById("cmpMobilityA");
  const mobilityB = document.getElementById("cmpMobilityB");
  if (mobilityStatus !== "unavailable") {
    mobilityA.title = mobilityStatus === "snapshot" ? "Snapshot sample; not exhaustive" : mobilityStatus === "published" ? "Deployment snapshot" : "Live source";
    mobilityB.title = mobilityA.title;
  }
  // Geographic extraction disclosure: why a side is withheld, or what a shown
  // value does and does not establish. Stays separate from the source title above.
  for (const [side, cell, evidence] of [["A", mobilityA, a.mobilityEvidence], ["B", mobilityB, b.mobilityEvidence]]) {
    if (ov?.mobility || mobilityStatus === "unavailable") continue;
    cell.title = [cell.title, mobilityExtractionNote(evidence)].filter(Boolean).join(". ");
  }
  const pedestrianEvidence = pedestrianStatus === "unavailable"
    ? "Pedestrian source unavailable"
    : pedestrianOn
      ? `Pedestrian observations · A ${pa.stationCount} counters / ${pa.observationCount} observations · r ${formatLensRadius(radii.A)}${pa.dateMin && pa.dateMax ? ` (${pa.dateMin}–${pa.dateMax})` : ""}; B ${pb.stationCount} counters / ${pb.observationCount} observations · r ${formatLensRadius(radii.B)}${pb.dateMin && pb.dateMax ? ` (${pb.dateMin}–${pb.dateMax})` : ""}; observed pedestrians, not tourists.`
      : "Pedestrian layer off.";
  const radiusCue = document.getElementById("comparisonModeCue");
  const relationship = windowRelationship();
  const normalizedEligible = comparison.metrics.tourism.comparable && comparison.metrics.stays.comparable;
  const cue = radiusMode === "EQUAL_RADIUS" ? "Equal windows · raw represented counts" : normalizedEligible ? "Different windows · POI/stay comparator: represented records/km²" : "Different windows · POI/stay normalized comparison withheld";
  document.getElementById("comparisonRadiusReadout").textContent = `Lens A · ${formatLensRadius(radii.A)} | Lens B · ${formatLensRadius(radii.B)}`;
  const cueReason = radiusMode !== "UNEQUAL_RADIUS" ? "" : aoiState === "unavailable" ? "AOI unavailable" : aoiState === "outside" ? "circle outside Madrid AOI" : aoiState === "crosses" ? "circle crosses Madrid AOI" : !normalizedEligible ? "source evidence incompatible or unavailable" : "";
  radiusCue.textContent = [cue, cueReason, relationship].filter(Boolean).join(" · ");
  const radiusLine = `Lens A ${formatLensRadius(radii.A)}; Lens B ${formatLensRadius(radii.B)}.`;
  const hatiCoverage = hatiOn
    ? `HATI ${timestep} · 21 Aug 2023 · A ${ha.count} samples (r ${formatLensRadius(radii.A)}) / B ${hb.count} samples (r ${formatLensRadius(radii.B)})${ha.count !== hb.count ? "; sample counts differ, summarizing different sampled assets/windows" : ""}`
    : "HATI off";
  document.getElementById("cmpEvidence").textContent = `${radiusLine} ${hatiCoverage}. ${pedestrianEvidence}`;
  lastHaloComparison = comparison;
  // Capture the authoritative per-metric states for the Comparison Bridge. The
  // halo bar for mobility shows per-side density, but the panel (and therefore
  // the Bridge) withholds the mobility DELTA under unequal windows, so the
  // Bridge reads mobilityState — the same object the mobility table row uses.
  lastBridgeStates = { tourism: comparison.metrics.tourism, stays: comparison.metrics.stays, mobility: mobilityState, utci: comparison.metrics.utci };
  lastBridgeContext = { radiusMode, radii: { ...radii } };
  renderComparisonBridge();
  renderDecisionInsight();
  // Validity is enforced BEFORE the sensitivity model is built, so a baseline
  // whose lens centre or evidence configuration has changed is dropped rather
  // than compared as if only the radius had changed.
  enforceSpatialBaselineValidity();
  renderSpatialSensitivity();
  // Accessible Mobility relationship: same authoritative view-model as the Bridge and table.
  const mobilityRel = mobilityView.relationship;
  const mobilityAccessibleSentence = mobilityRel.comparable ? "" : `Mobility comparison ${bridgeT("withheld").toLowerCase()} · ${bridgeT(`reason.${mobilityRel.withheldReasonCode}`)}.`;
  const pointSummary = radiusMode === "EQUAL_RADIUS"
    ? `Tourism POIs raw counts ${a.tourism} and ${b.tourism}; stays raw counts ${a.stay} and ${b.stay}.`
    : `Tourism POIs raw counts ${a.tourism} and ${b.tourism}; stays raw counts ${a.stay} and ${b.stay}. ${comparison.metrics.tourism.comparable ? `Tourism rates ${comparison.metrics.tourism.aValue.toFixed(1)} and ${comparison.metrics.tourism.bValue.toFixed(1)} represented records per km²; delta ${comparison.metrics.tourism.delta.toFixed(1)}.` : comparison.metrics.tourism.qualifier}. ${comparison.metrics.stays.comparable ? `Stay rates ${comparison.metrics.stays.aValue.toFixed(1)} and ${comparison.metrics.stays.bValue.toFixed(1)} represented catalogue records per km²; delta ${comparison.metrics.stays.delta.toFixed(1)}.` : comparison.metrics.stays.qualifier} ${mobilityAccessibleSentence}`;
  const nestedSummary = relationship ? `${relationship}.` : "Windows are disjoint.";
  document.getElementById("comparisonHaloSummary").textContent = `${accessibleComparisonSummary(comparison)} ${pointSummary} ${nestedSummary}`;
  updateHaloLayout();
}

map.on("zoomend resize", updateHaloLayout);
document.getElementById("haloToggle").addEventListener("change", (event) => {
  haloEnabled = event.target.checked;
  event.target.setAttribute("aria-checked", String(haloEnabled));
  updateHaloLayout();
});

// ---------------------------------------------------------------- area profile
//
// THE LENS CIRCLE AND THE ADMINISTRATIVE AREA ARE DIFFERENT ANALYTICAL OBJECTS.
//
// Everything below reports WHERE a lens centre is in Madrid's official
// administrative geography, and what the canonical Padron says about the whole
// barrio that contains it. No population is ever distributed into the circle,
// weighted by overlap, or combined with a lens count. The pure model lives in
// js/area-profile.js; this section only loads the artifacts, renders the model
// and draws the administrative reference geometry on the map.

const areaModel = { profile: null, geography: null }; // loaded ES modules
// The model's state vocabularies, bound once the module loads, so this file
// never re-spells a state string the model owns.
let AREA_STATE = null;
let RESIDENTS_STATE = null;
let AREA_COMPARISON = null;
let VUT_STATE = null;
let RATIO_STATE = null;
let PARO_STATE = null;
let PARO_REASON = null;
let geographyIndex = null;
let populationIndex = null;
let vutIndex = null;
let unemploymentIndex = null;
let geographyMeta = null;
let populationMeta = null;
let vutMeta = null;
let unemploymentMeta = null;
// A fourth independent runtime state: the registered-unemployment rate is a VALUE
// attached to an already-resolved barrio, so losing it costs that block only.
let paroState = "loading"; // loading | ready | unavailable
// Three independent runtime states, because the three artifacts fail
// independently in a browser. The canonical geography is the DEPENDENCY for
// resolving a place: without it there is no barrio, no district, no highlight
// and no boundary layer. The population and the licensed-VUT numerator are only
// VALUES attached to a barrio that has already been resolved, so losing either
// must cost its own figure and nothing else. (This is runtime degradation only.
// All three artifacts remain blocks_deployment: true — a build carrying a
// broken committed artifact is still withheld rather than published in a
// degraded state.)
let geographyState = "loading"; // loading | ready | unavailable
let populationState = "loading"; // loading | ready | unavailable
// The licensed-VUT numerator is a third independent runtime state. Like the
// population it is a VALUE attached to a barrio already resolved, so losing it
// costs the licensed-VUT block and nothing else: the place and the resident
// figure both stand. Losing the POPULATION costs the ratio but not the raw
// licensed counts, which is why these are three states and not two.
let vutState = "loading"; // loading | ready | unavailable
let boundaryMode = "off";
const areaProfiles = { A: null, B: null };
const areaHint = { A: null, B: null };
const boundaryLayers = { district: null, barrio: null };
const activeAreaLayers = { A: null, B: null };
let lastAreaRenderKey = null;

// Administrative geometry gets its own visual grammar, kept deliberately
// different from the lens: solid reference outlines and a barely-there fill,
// against the lens's dashed analytical circle, in neutral slate rather than the
// lens's blue — analytical geometry is coloured, reference geometry is not.
// Each basemap gets a stroke that survives it, because losing contrast on
// satellite and light is exactly the failure the lens had to be fixed for; on
// imagery legibility wins and the stroke goes white, where circle and outline
// still read as two different objects.
const ADMIN_BASEMAP_STYLES = {
  light: { stroke: "#2c3a48", fill: "#4a6076", lattice: "#3a4a5a", latticeOpacity: 0.6 },
  satellite: { stroke: "#ffffff", fill: "#ffffff", lattice: "#ffffff", latticeOpacity: 0.58 },
  dark: { stroke: "#ccd6df", fill: "#9fb3c4", lattice: "#9aa9b6", latticeOpacity: 0.6 },
};

function adminPalette(name = activeBasemapName) {
  return ADMIN_BASEMAP_STYLES[stylePaletteName(name)] || ADMIN_BASEMAP_STYLES.light;
}

function activeAreaStyle(which, forceActive = false) {
  const palette = adminPalette();
  const isActive = forceActive || which === active;
  return {
    color: palette.stroke,
    // Lens A keeps a solid administrative outline and Lens B a fine dotted one,
    // so the two areas stay distinguishable without relying on colour alone.
    dashArray: which === "A" ? null : "2 4",
    weight: isActive ? 2.3 : 1.7,
    opacity: isActive ? 0.95 : 0.66,
    fillColor: palette.fill,
    fillOpacity: isActive ? 0.075 : 0.045,
    lineJoin: "round",
  };
}

function latticeStyle() {
  const palette = adminPalette();
  return {
    color: palette.lattice,
    weight: boundaryMode === "district" ? 1.5 : 1.1,
    opacity: palette.latticeOpacity,
    fill: false,
  };
}

function applyAdminBasemapStyle() {
  for (const which of ["A", "B"]) {
    const entry = activeAreaLayers[which];
    if (entry) entry.layer.setStyle(activeAreaStyle(which, entry.forceActive));
  }
  for (const level of ["district", "barrio"]) {
    if (boundaryLayers[level]) boundaryLayers[level].setStyle(latticeStyle());
  }
}

adminStyleController = applyAdminBasemapStyle;

// One canvas renderer per administrative pane, created once. Rebuilding Leaflet
// layers on every lens move is what would make dragging expensive, so the
// layers below are created once and only re-fed when the containing area
// actually changes.
let latticeRenderer = null;
let activeAreaRenderer = null;

function boundaryLayerFor(level) {
  if (boundaryLayers[level]) return boundaryLayers[level];
  if (!geographyIndex) return null;
  if (!latticeRenderer) latticeRenderer = L.canvas({ pane: "adminPane", padding: 0.3 });
  boundaryLayers[level] = L.geoJSON(
    { type: "FeatureCollection", features: geographyIndex.featuresByLevel(level) },
    { pane: "adminPane", renderer: latticeRenderer, interactive: false, style: latticeStyle }
  );
  return boundaryLayers[level];
}

function setBoundaryMode(mode) {
  boundaryMode = ["off", "district", "barrio"].includes(mode) ? mode : "off";
  for (const level of ["district", "barrio"]) {
    const wanted = boundaryMode === level;
    const layer = wanted ? boundaryLayerFor(level) : boundaryLayers[level];
    if (!layer) continue;
    if (wanted && !map.hasLayer(layer)) {
      layer.setStyle(latticeStyle());
      map.addLayer(layer);
    } else if (!wanted && map.hasLayer(layer)) {
      map.removeLayer(layer);
    }
  }
}

function clearActiveAreaLayer(which) {
  const entry = activeAreaLayers[which];
  if (!entry) return;
  map.removeLayer(entry.layer);
  if (entry.label) map.removeLayer(entry.label);
  activeAreaLayers[which] = null;
}

// Redraws a lens's containing barrio only when that barrio actually changed.
// Dragging inside one barrio touches no Leaflet layer at all.
function renderActiveAreaFor(which, profile, { tag = which, forceActive = false } = {}) {
  const shouldShow =
    profile &&
    profile.state === AREA_STATE.RESOLVED &&
    (which === "A" || bEnabled) &&
    geographyIndex;
  const existing = activeAreaLayers[which];

  if (!shouldShow) {
    clearActiveAreaLayer(which);
    return;
  }
  if (existing && existing.barrioId === profile.barrioId && existing.tag === tag) {
    existing.forceActive = forceActive;
    existing.layer.setStyle(activeAreaStyle(which, forceActive));
    return;
  }

  clearActiveAreaLayer(which);
  const feature = geographyIndex.featureById("barrio", profile.barrioId);
  if (!feature) return;

  if (!activeAreaRenderer) activeAreaRenderer = L.canvas({ pane: "adminActivePane", padding: 0.3 });
  const layer = L.geoJSON(feature, {
    pane: "adminActivePane",
    renderer: activeAreaRenderer,
    interactive: false,
    style: () => activeAreaStyle(which, forceActive),
  }).addTo(map);

  // One label per highlighted area, never a sheet of 131 barrio names.
  const label = L.tooltip({
    permanent: true,
    direction: "center",
    className: `area-label area-label-${which.toLowerCase()}`,
    interactive: false,
    opacity: 1,
  })
    .setLatLng(layer.getBounds().getCenter())
    .setContent(`<b>${tag}</b>${profile.headline}`)
    .addTo(map);

  activeAreaLayers[which] = { layer, label, barrioId: profile.barrioId, tag, forceActive };
}

function areaProfileFor(which) {
  const { profile: model } = areaModel;
  if (!model) return null;
  // Only the geography gates the place. A resolved barrio with no population
  // record is an ordinary, already-modelled state: the place stands, and the
  // residents value abstains.
  if (geographyState !== "ready") {
    return model.buildAreaProfile({
      lens: which,
      located: null,
      populationIndex,
      vutIndex,
      state: geographyState === "unavailable" ? AREA_STATE.UNAVAILABLE : AREA_STATE.LOADING,
    });
  }
  const centre = centerOf(which);
  const located = geographyIndex.resolve(centre.lon, centre.lat, areaHint[which]);
  areaHint[which] = located.barrio ? located.barrio.official_id : null;
  return model.buildAreaProfile({ lens: which, located, populationIndex, vutIndex, unemploymentIndex });
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value == null ? "" : value;
}

function renderAreaProfile(profile) {
  const section = document.getElementById("areaProfile");
  if (!section || !profile) return;

  section.dataset.state = profile.state;
  section.dataset.residents = profile.residents.state;
  setText("areaHeadline", profile.headline);
  setText("areaContext", profile.context);
  setText("areaCodes", profile.codes);
  document.querySelector(".area-identity").hidden = !profile.context && !profile.codes;
  setText(
    "areaScopeHint",
    profile.state === AREA_STATE.RESOLVED
      ? "official barrio"
      : profile.state === AREA_STATE.DISTRICT_ONLY
        ? "official district"
        : ""
  );

  const value = document.getElementById("areaResidentsValue");
  const residents = profile.residents;
  if (residents.state === RESIDENTS_STATE.AVAILABLE) {
    value.textContent = residents.display;
    value.className = "area-value";
  } else {
    // Never a zero: an area with no published figure is not an empty area.
    value.textContent = residents.state === RESIDENTS_STATE.UNAVAILABLE ? "Unavailable" : "—";
    value.className = "area-value abstain";
  }

  const period = profile.period && profile.period.label;
  setText("areaPeriod", residents.state === RESIDENTS_STATE.AVAILABLE && period ? `Reference ${period}` : "");
  setText("areaScopeNote", profile.note || profile.scopeCaveat);
  renderVutContext(profile);
  renderUnemploymentContext(profile);
}

// The registered-unemployment block: ONE contextual socioeconomic figure for the
// SAME whole barrio, kept visually subordinate to the place identity and the
// resident figure. Neutral at every value: no colour scale, band, rank,
// percentile or comparison. The publisher's rate is transcribed, never derived,
// and says nothing about tourism. A missing value is stated in words, never 0%.
function renderUnemploymentContext(profile) {
  const host = document.getElementById("areaParo");
  // PARO_STATE is bound when the area module loads; a language switch can precede it.
  if (!host || !profile || !PARO_STATE) return;
  const paro = profile.paro;
  const language = shellLanguage();

  // No whole barrio, no barrio statistic (outside Madrid, no barrio contains the
  // point, geography unreadable): absent, emptied rather than merely hidden so a
  // previous barrio's figure cannot linger inside the polite live region.
  if (!paro || paro.state === PARO_STATE.NOT_APPLICABLE) {
    host.hidden = true;
    host.dataset.state = PARO_STATE.NOT_APPLICABLE;
    setText("areaParoValue", "—");
    setText("areaParoState", "");
    setText("areaParoNote", "");
    return;
  }
  host.hidden = false;
  host.dataset.state = paro.state;
  host.dataset.reason = paro.reason || "";

  const value = document.getElementById("areaParoValue");
  const available = paro.state === PARO_STATE.AVAILABLE;
  value.textContent = available ? paro.rate.display[language] : shellT("area.paro.unavailable");
  value.className = available ? "area-vut-value" : "area-vut-value abstain";
  setText("areaParoUnit", available ? shellT("area.paro.unit") : "");

  if (available) {
    setText("areaParoState", shellTemplate("area.paro.state", { period: paro.period.label[language] }));
    setText("areaParoNote", shellT("area.paro.note"));
  } else {
    setText("areaParoState", unemploymentUnavailableLine(paro));
    setText("areaParoNote", shellT("area.paro.note"));
  }
}

function unemploymentUnavailableLine(paro) {
  if (paro.reason === PARO_REASON.ARTIFACT_UNAVAILABLE) {
    return shellT(paroState === "loading" ? "area.paro.loading" : "area.paro.sourceUnavailable");
  }
  if (paro.reason === PARO_REASON.MISSING_IN_SOURCE) return shellT("area.paro.missing");
  return shellT("area.paro.notPublished");
}

// The licensed-VUT block: a SECOND administrative figure for the SAME whole
// barrio, kept visually subordinate to the place identity and to the resident
// figure above it.
//
// Deliberately neutral at every value. There is no colour scale, no class
// break, no band, no rank, no percentile and no warning affordance: a barrio
// with many licensed units is not styled as a problem, because this figure
// describes documented administrative supply and nothing else. The two periods
// are never merged — the resident figure keeps its Padron reference date above,
// and this block states its own source-file state, which is not a reference
// date and does not pretend to be one.
function renderVutContext(profile) {
  const host = document.getElementById("areaVut");
  if (!host) return;
  const vut = profile.vut;
  const labels = areaModel.profile;

  // No whole barrio, no barrio statistic. Outside Madrid, a point inside no
  // barrio, and an unreadable geography all land here: the block is absent
  // rather than showing an empty figure, and nothing falls back to a district
  // total or a neighbouring barrio.
  if (!vut || vut.state === VUT_STATE.NOT_APPLICABLE) {
    host.hidden = true;
    host.dataset.state = VUT_STATE ? VUT_STATE.NOT_APPLICABLE : "not_applicable";
    host.dataset.ratio = "not_applicable";
    // Emptied, not merely hidden. A figure for the previous barrio left behind
    // in the document is a wrong number waiting for a stylesheet change to
    // reveal it, and this block sits inside the polite live region.
    setText("areaVutValue", "—");
    setText("areaVutUnit", "");
    document.getElementById("areaVutSecondary").innerHTML = "";
    setText("areaVutState", "");
    return;
  }
  host.hidden = false;
  host.dataset.state = vut.state;
  host.dataset.ratio = vut.ratio.state;

  const value = document.getElementById("areaVutValue");
  const available = vut.state === VUT_STATE.AVAILABLE;
  // Never a zero standing in for a failure: a zero here is only ever the
  // artifact's own published zero for this barrio.
  value.textContent = available ? vut.units.display : "Unavailable";
  value.className = available ? "area-vut-value" : "area-vut-value abstain";
  setText("areaVutUnit", available ? labels.countedNoun("units", vut.units.value) : "");

  // Licence COUNT is supporting evidence, never the headline: one licence in
  // this source covers up to 48 dwelling units, so the two figures are shown
  // with their own names and never substituted for one another.
  const secondary = document.getElementById("areaVutSecondary");
  if (!available) {
    secondary.innerHTML = "";
  } else {
    const parts = [`${vut.licences.display} ${labels.countedNoun("licences", vut.licences.value)}`];
    if (vut.ratio.state === RATIO_STATE.AVAILABLE) {
      // The screen-reader text names the quantity the ratio counts, which the
      // compact visual figure leaves to the line above it.
      parts.push(
        `${vut.ratio.display}<span class="sr-only"> ${labels.VUT_UNITS_LABEL}</span> ${labels.RATIO_LABEL}`
      );
    } else if (vut.ratio.state === RATIO_STATE.NO_DENOMINATOR) {
      parts.push("ratio unavailable without a resident figure");
    }
    secondary.innerHTML = parts.join(" · ");
  }

  setText("areaVutState", vutStateLine(vut, available, labels));
}

// The one line under the figure. It carries the word that keeps this indicator
// honest at every viewport, including the narrow ones where the full source
// disclosure is collapsed away: GRANTED. The file state is named as a file
// state, and the scope as the whole official barrio.
function vutStateLine(vut, available, labels) {
  if (!available) {
    if (vutState === "loading") return "Reading the licensed-VUT source.";
    if (vutState === "unavailable") return "Licensed-VUT source unavailable in this session.";
    return "Not covered by the committed licensed-VUT source.";
  }
  const fileState = vut.sourceState && vut.sourceState.fileStateCompact;
  return [
    labels.VUT_STATE_PREFIX,
    fileState ? `source file state ${fileState}` : null,
    "whole official barrio",
  ]
    .filter(Boolean)
    .join(" · ");
}

// The other lens's administrative area, as one compact line inside the profile
// rather than a second full card. Two lens centres in ONE barrio share ONE set
// of administrative-area statistics, and that is said in words: showing the
// same figures twice would imply two independent observations. Two centres in
// DIFFERENT barrios get two descriptive values side by side — no delta, no
// winner, no ranking and no percentage advantage between two places.
function renderOtherLensArea(a, b) {
  const host = document.getElementById("areaOther");
  if (!host) return;
  const other = active === "A" ? "B" : "A";
  const otherProfile = other === "A" ? a : b;
  // With no administrative context at all, the headline above already says so;
  // repeating it for the other lens would add a line and no information.
  const unresolvable = [AREA_STATE.UNAVAILABLE, AREA_STATE.LOADING];
  if (!bEnabled || !a || !b || !otherProfile || unresolvable.includes(otherProfile.state)) {
    host.innerHTML = "";
    return;
  }

  const comparison = areaModel.profile.compareAreaProfiles(a, b);
  const tag = `<span class="area-other-lens area-other-lens-${other.toLowerCase()}">Lens ${other}</span>`;

  if (comparison.state === AREA_COMPARISON.SAME_BARRIO) {
    host.innerHTML =
      `${tag}<span class="area-other-body">is in the same barrio — A · B share the same ` +
      `administrative-area statistics, not two observations.</span>`;
    return;
  }

  const residents =
    otherProfile.residents.state === RESIDENTS_STATE.AVAILABLE
      ? ` · ${otherProfile.residents.display} residents`
      : otherProfile.residents.state === RESIDENTS_STATE.NOT_APPLICABLE
        ? "" // no official area to carry a residential figure at all
        : " · residents unavailable";
  // The other barrio's licensed-VUT figure, as a plain descriptive value. It is
  // deliberately the unit count and not the licence count, and it is never set
  // against this lens's figure as a difference or a comparison verdict.
  const otherVut = otherProfile.vut;
  const vut =
    otherVut && otherVut.state === VUT_STATE.AVAILABLE
      ? ` · ${otherVut.units.display} ${areaModel.profile.countedNoun("units", otherVut.units.value)}`
      : otherVut && otherVut.state === VUT_STATE.UNAVAILABLE
        ? " · licensed VUT unavailable"
        : "";
  const context = otherProfile.context ? ` · ${otherProfile.districtName}` : "";
  host.innerHTML =
    `${tag}<span class="area-other-body"><b>${otherProfile.headline}</b>${context}${residents}${vut}</span>`;
}

// Progressive disclosure for both administrative figures. The two are shown as
// two NAMED GROUPS rather than one list, because the whole point is that the
// numerator and the denominator are different sources with different universes
// and different temporal semantics: one publishes a real reference date, the
// other publishes none at all. Collapsing them into a single block of lines is
// exactly the conflation the group headings prevent.
function renderAreaSourceDetails() {
  const host = document.getElementById("areaSourceDetails");
  const model = areaModel.profile;
  if (!host || !model) return;

  const groups = [
    {
      title: "Registered residents",
      lines: model.buildProvenanceLines({
        populationMeta,
        geographyMeta,
        period: populationIndex ? populationIndex.period : null,
      }),
    },
    {
      title: "Licensed VUT units",
      lines: model.buildVutProvenanceLines({
        vutMeta,
        sourceState: vutIndex ? vutIndex.sourceState : null,
      }),
    },
    {
      title: shellT("area.paro.title"),
      lines: unemploymentIndex
        ? model.buildUnemploymentProvenanceLines({
            meta: unemploymentMeta,
            period: unemploymentIndex.period,
          })
        : [],
    },
  ].filter((group) => group.lines.length > 0);

  host.innerHTML = groups
    .map(
      (group) =>
        `<div class="area-source-group"><h2 class="area-source-group-title">${group.title}</h2>` +
        group.lines.map((line) => `<span data-provenance-line>${line}</span>`).join("") +
        `</div>`
    )
    .join("");
  // The affordance only appears once there is provenance behind it, so it can
  // never open onto an empty box while the artifacts are still loading, or when
  // the sidecar metadata itself could not be read.
  document.getElementById("areaSourceToggle").hidden = groups.length === 0;
}

function updateAreaContext() {
  if (!areaModel.profile) return;
  areaProfiles.A = areaProfileFor("A");
  areaProfiles.B = bEnabled ? areaProfileFor("B") : null;

  const shown = areaProfiles[active] || areaProfiles.A;
  // K11 (#73): capture the active barrio's frozen profile (residents + VUT) for
  // the PLACE export transcript.
  if (typeof k11 !== "undefined") k11.placeArea = shown || null;
  const key = [
    active,
    bEnabled ? "b" : "a",
    shown && shown.key,
    areaProfiles.B && areaProfiles.B.key,
    activeBasemapName,
  ].join("|");

  // One barrio containing both lens centres is ONE administrative shape: it is
  // outlined and labelled once, for both, rather than drawn twice.
  const sharedArea = Boolean(
    areaProfiles.A &&
      areaProfiles.B &&
      areaProfiles.A.state === AREA_STATE.RESOLVED &&
      areaProfiles.A.barrioId === areaProfiles.B.barrioId
  );
  renderActiveAreaFor("A", areaProfiles.A, sharedArea ? { tag: "A·B", forceActive: true } : {});
  renderActiveAreaFor("B", sharedArea ? null : areaProfiles.B);

  // Dragging within one barrio changes nothing here, so the panel is not
  // rewritten on every pointer move.
  if (key === lastAreaRenderKey) return;
  lastAreaRenderKey = key;
  renderAreaProfile(shown);
  renderOtherLensArea(areaProfiles.A, areaProfiles.B);
  // The rail names the resolved barrio and knows whether the VUT figure is shown.
  renderScopeRail();
}

function disableBoundaryControl() {
  const select = document.getElementById("boundarySelect");
  if (!select) return;
  select.disabled = true;
  select.title = "Administrative geography unavailable in this deployment";
}

// ============================ PLANNING ÁMBITO EVIDENCE (K6, #68) =============
//
// The official planning ámbito containing the active Lens centre, and what ONE
// dated official edition publishes about that WHOLE ámbito. The model and every
// rule live in js/planning-ambito.js; this section only loads the two committed
// artifacts, renders what the model returns, and draws the containing polygon.
//
// It never computes a quantity, never combines a planning figure with a Lens or
// barrio figure, and never asks the model for a share of an ámbito.

const planningModel = { module: null, explorerModule: null, index: null, changeModule: null, changePair: null, changeComparison: null, buildingLicences: null };
let planningState = "loading";
let planningHint = null;
let lastPlanningRenderKey = null;
let planningLayer = null;
let planningRenderer = null;
let planningExplorerRenderer = null;
let planningExplorerLayer = null;
const planningExplorer = { query: "", results: [], selectedCode: null, cameraMoves: 0 };
let planningReturnView = null;
// LENS_INTERSECT_AMBITO membership (UX-I1/P0-a, #95). Promoting the circle–ámbito
// scan into the always-visible PLACE planning section means it would otherwise run
// on every continuous `drag`/`oninput` event. Two guards keep that honest and cheap:
//   * an IDENTITY GUARD caches the last scan keyed on centre+radius, so a re-render
//     at an unchanged geometry (language switch, mode re-render, re-activation) reuses
//     the result and never re-scans; and
//   * COALESCING defers the scan while the Lens is actively moving — the surface shows
//     an explicit "updating" pending state, never a stale set — and settles to the
//     exact canonical membership on dragend, radius commit, map click and URL restore.
// `ambitosIntersecting` remains the ONLY membership computation; these are scheduling
// concerns and add no second geometry algorithm and no apportionment.
let planningMembershipCache = { key: null, result: null };
let planningMembershipInteracting = false;

async function loadPlanningContext() {
  let module;
  try {
    module = await import(moduleUrl("planning-ambito.js"));
  } catch (error) {
    planningState = "unavailable";
    console.warn("planning-ámbito module unavailable", error);
    renderPlanningContext();
    return;
  }
  planningModel.module = module;
  try {
    planningModel.explorerModule = await import(moduleUrl("planning-explorer.js"));
  } catch (error) {
    planningModel.explorerModule = null;
    console.warn("planning-ámbito explorer unavailable", error);
  }
  try {
    planningModel.changeModule = await import(moduleUrl("ambito-change.js"));
  } catch (error) {
    planningModel.changeModule = null;
    console.warn("planning-ámbito edition comparison unavailable", error);
  }

  // Settled, not all-or-nothing, and both artifacts are fetched ONCE: moving a
  // Lens performs an in-memory bounding-box scan and never a fetch. No official
  // planning service is contacted from the browser at any point.
  const [geometry, state, buildingLicences] = await Promise.allSettled([
    fetchAreaJson("data/planning/madrid_ambitos.geojson"),
    fetchAreaJson("data/planning/madrid_ambito_state.json"),
    fetchAreaJson("data/planning/madrid_ambito_building_licences.json"),
  ]);
  planningModel.buildingLicences = settledValue(buildingLicences);
  const index = module.createPlanningIndex({
    geometry: settledValue(geometry),
    state: settledValue(state),
  });
  const stateArtifact = settledValue(state);
  planningModel.changePair = stateArtifact?.change_detection || null;
  if (!index) {
    planningState = "unavailable";
    console.warn("planning ámbito geometry unavailable", geometry.reason || "no ámbito features");
  } else {
    planningModel.index = index;
    planningState = "ready";
    if (state.status !== "fulfilled") {
      // The geometry resolves the place; the edition supplies the published
      // state. An absent edition leaves the identity standing and the states
      // explicitly not published, rather than losing the ámbito as well.
      console.warn("planning ámbito published state unavailable", state.reason);
    }
  }
  renderPlanningContext();
  renderPlanningExplorer();
  renderScopeRail();
  // The unified search universe gained (or definitively lost) the planning
  // ámbitos; rebuild the index and restate the coverage.
  renderGeoSearch();
  // A user may have opened the ámbito-comparison scope before the planning
  // artifacts finished loading; now that they are ready, populate and render.
  if (typeof refreshAmbitoCompareData === "function") refreshAmbitoCompareData();
}

function planningContaining() {
  if (planningState !== "ready" || !planningModel.index) return null;
  const centre = centerOf(active);
  const result = planningModel.index.ambitoContaining(centre.lon, centre.lat, planningHint);
  planningHint = result.ambitoCode;
  return result;
}

// "2026-01-01" -> "1 Jan 2026" / "1 ene. 2026". Localised through the shell
// dictionary so the planning surface follows the document language like the
// rest of K6's product-authored copy. Official VALUES are never localised.
function planningDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ""));
  if (match) return `${Number(match[3])} ${shellT(`month.${Number(match[2])}`)} ${match[1]}`;
  const month = /^(\d{4})-(\d{2})$/.exec(String(isoDate || ""));
  if (month) return `${shellT(`month.${Number(month[2])}`)} ${month[1]}`;
  return null;
}

// Displayed figures are rounded; each published value is carried in full in the
// artifact and reachable through Evidence & limits. Buildability keeps two
// decimal places because the publisher states some figures to that precision;
// an ámbito surface is land area and reads in whole square metres. Neither rule
// invents precision and neither turns a missing value into a number.
function planningFigure(value, maximumFractionDigits) {
  if (!Number.isFinite(value)) return null;
  return value.toLocaleString("en-GB", { maximumFractionDigits });
}

function planningObservedDifference(value) {
  if (!Number.isFinite(value)) return null;
  const magnitude = Math.abs(value);
  if (magnitude === 0 || magnitude >= 0.005) return planningFigure(value, 2);
  // Keep a small but published non-zero difference from rounding to “0.00”.
  const fractionDigits = Math.min(15, Math.max(2, Math.ceil(-Math.log10(magnitude)) + 1));
  return planningFigure(value, fractionDigits);
}

function planningExplorerEditions() {
  return planningModel.explorerModule.planningEvidenceEditions(planningModel.index).map(({ family, referenceDate }) => [
    family === "developmentState" ? "planning.explorer.developmentEdition" : "planning.explorer.buildabilityEdition",
    planningDate(referenceDate),
  ]);
}

function appendPlanningPhaseRow(list, phase) {
  const { VALUE_STATE, PHASE_KIND, PHASE_VOCABULARY } = planningModel.module;
  const item = document.createElement("li");
  item.dataset.kind = phase.kind || "";
  const field = document.createElement("span");
  field.className = "planning-phase-field";
  field.textContent = shellT(`planning.phase.${phase.key}`);
  const value = document.createElement("span");
  value.className = "planning-phase-value";
  if (phase.kind === PHASE_KIND.UNRESOLVED_MEANING || phase.kind === PHASE_KIND.PLAN_ORIGIN_MARKER) {
    const mark = document.createElement("span");
    mark.className = "planning-phase-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = phase.kind === PHASE_KIND.UNRESOLVED_MEANING ? "?" : "§";
    const label = document.createElement("span");
    label.className = "sr-only";
    label.textContent = `${shellT(phase.kind === PHASE_KIND.UNRESOLVED_MEANING ? "planning.glyph.unresolved" : "planning.glyph.marker")}: `;
    value.append(label, mark);
  }
  const verbatim = document.createElement("span");
  verbatim.dataset.verbatim = "";
  verbatim.textContent = phase.state === VALUE_STATE.PUBLISHED ? phase.sourceValue : "";
  if (phase.state !== VALUE_STATE.PUBLISHED) {
    verbatim.removeAttribute("data-verbatim");
    verbatim.textContent = shellT("planning.notPublished");
  }
  value.append(verbatim);
  item.append(field, value);
  const notes = [];
  if (phase.kind === PHASE_KIND.UNRESOLVED_MEANING) notes.push(shellT("planning.note.unresolved"));
  if (phase.kind === PHASE_KIND.PLAN_ORIGIN_MARKER) notes.push(shellT("planning.note.marker"));
  if (phase.vocabulary === PHASE_VOCABULARY.SOURCE_OBSERVED_NOT_DOCUMENTED) notes.push(shellT("planning.note.undocumented"));
  if (notes.length) {
    const note = document.createElement("p");
    note.className = "planning-phase-note";
    note.textContent = notes.join(" ");
    item.append(note);
  }
  list.append(item);
}

function renderPlanningExplorerEvidence(inspection) {
  const phases = document.getElementById("planningExplorerPhases"), phaseRows = document.getElementById("planningExplorerPhaseRows"), stateAbsent = document.getElementById("planningExplorerStateAbsent"), build = document.getElementById("planningExplorerBuild"), buildRows = document.getElementById("planningExplorerBuildRows"), buildAbsent = document.getElementById("planningExplorerBuildAbsent");
  if (!phases || !phaseRows || !stateAbsent || !build || !buildRows || !buildAbsent) return;
  phaseRows.replaceChildren(); buildRows.replaceChildren(); phases.hidden = true; stateAbsent.hidden = true; build.hidden = true; buildAbsent.hidden = true;
  const { AVAILABILITY } = planningModel.module;
  if (inspection.developmentState?.availability === AVAILABILITY.PUBLISHED) {
    phases.hidden = false;
    for (const phase of inspection.developmentState.phases) appendPlanningPhaseRow(phaseRows, phase);
  } else { stateAbsent.hidden = false; stateAbsent.textContent = `${shellT("planning.stateNotPublished")} ${shellT("planning.absenceNote")}`; }
  if (inspection.availableBuildability?.availability === AVAILABILITY.PUBLISHED) {
    build.hidden = false;
    if (inspection.availableBuildability.publication === planningModel.module.BUILDABILITY_PUBLICATION.MULTIPLE_PUBLISHED_ROWS_NOT_COMBINED) {
      const note = document.createElement("p");
      note.className = "planning-block-note";
      note.textContent = shellT("planning.multipleRows");
      buildRows.append(note);
    }
    for (const row of inspection.availableBuildability.rows) {
      const wrap = document.createElement("div"), list = document.createElement("ul"); wrap.className = "planning-build-row"; list.className = "planning-uses";
      if (row.situacion) { const p = document.createElement("p"); p.className = "planning-situacion"; p.textContent = `${shellT("planning.situacionLabel")}: ${row.situacion}`; p.dataset.verbatim = ""; wrap.append(p); }
      for (const useClass of row.useClasses) {
        const item = document.createElement("li"), label = document.createElement("span"), value = document.createElement("span"); item.dataset.valueState = useClass.state;
        label.className = "planning-use-label"; label.textContent = shellT(`planning.use.${useClass.key}`);
        value.className = "planning-use-value"; value.textContent = useClass.state === planningModel.module.VALUE_STATE.PUBLISHED ? `${planningFigure(useClass.value, 2)} ${useClass.unit}` : shellT("planning.notPublished");
        item.append(label, value); list.append(item);
      }
      wrap.append(list); buildRows.append(wrap);
    }
  } else { buildAbsent.hidden = false; buildAbsent.textContent = `${shellT("planning.buildNotPublished")} ${shellT("planning.absenceNote")}`; }
}

function clearPlanningExplorer() {
  planningReturnView = null;
  document.getElementById("planningReturnToLens").hidden = true;
  document.getElementById("planningExplorerClose").hidden = false;
  planningExplorer.query = "";
  planningExplorer.results = [];
  planningExplorer.selectedCode = null;
  const query = document.getElementById("planningExplorerQuery");
  if (query) query.value = "";
  renderPlanningExplorerPolygon();
  renderPlanningExplorer();
}

function selectPlanningExplorerAmbito(code) {
  if (planningState !== "ready" || !planningModel.index || !planningModel.index.featureFor(code)) return false;
  planningExplorer.selectedCode = code;
  renderPlanningExplorerPolygon();
  renderPlanningExplorer();
  return true;
}

function renderPlanningExplorer() {
  const host = document.getElementById("planningExplorer");
  const input = document.getElementById("planningExplorerQuery");
  const status = document.getElementById("planningExplorerStatus");
  const results = document.getElementById("planningExplorerResults");
  const card = document.getElementById("planningExplorerCard");
  if (!host || !input || !status || !results || !card) return;
  const historyAnswer = document.getElementById("planningExplorerHistoryNote");
  if (historyAnswer && historyAnswer.dataset.code !== planningExplorer.selectedCode) { historyAnswer.hidden = true; historyAnswer.textContent = ""; delete historyAnswer.dataset.problem; }
  document.getElementById("planningReturnToLens").hidden = !planningReturnView;
  document.getElementById("planningExplorerClose").hidden = Boolean(planningReturnView);
  // Refreshes happen after Lens movement and language changes. If a result was
  // focused, restore that exact native button after its text is rebuilt; focus
  // never falls back to the document merely because labels changed.
  const focusedCode = document.activeElement?.matches?.("#planningExplorerResults button")
    ? document.activeElement.dataset.code
    : null;
  const ready = planningState === "ready" && planningModel.index && planningModel.explorerModule;
  host.dataset.state = ready ? "ready" : planningState;
  input.disabled = !ready;
  results.replaceChildren();
  card.hidden = true;
  if (!ready) {
    status.textContent = planningState === "loading" ? shellT("planning.explorer.loading") : shellT("planning.explorer.unavailable");
    return;
  }
  const search = planningModel.explorerModule.searchPlanningAmbitos(planningModel.index, planningExplorer.query);
  planningExplorer.results = search.results;
  status.textContent = search.state === "empty" ? shellT("planning.explorer.empty")
    : search.state === "not_found" ? shellT("planning.explorer.notFound") : "";
  for (const entry of search.results) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "planning-explorer-result";
    button.dataset.code = entry.code;
    button.setAttribute("aria-label", shellT("planning.explorer.result").replace("{code}", entry.code));
    const code = document.createElement("code");
    code.textContent = entry.code;
    const denomination = document.createElement("span");
    denomination.textContent = entry.denomination || entry.code;
    button.append(code, denomination);
    button.addEventListener("click", () => selectPlanningExplorerAmbito(entry.code));
    item.append(button);
    results.append(item);
  }
  if (focusedCode) {
    const replacement = [...results.querySelectorAll("button")].find((button) => button.dataset.code === focusedCode);
    if (replacement) replacement.focus({ preventScroll: true });
  }
  const inspection = planningExplorer.selectedCode && planningModel.explorerModule.planningInspection(planningModel.index, planningExplorer.selectedCode);
  if (!inspection) return;
  card.hidden = false;
  setText("planningExplorerCode", inspection.code);
  setText("planningExplorerDenomination", inspection.denomination || "");
  setText("planningExplorerScope", shellT("planning.explorer.scope"));
  const editions = inspection.editions.map(({ family, referenceDate }) => [family === "developmentState" ? "planning.explorer.developmentEdition" : "planning.explorer.buildabilityEdition", planningDate(referenceDate)]);
  setText("planningExplorerEdition", editions.length
    ? editions.map(([key, date]) => shellT(key).replace("{date}", date)).join(" · ")
    : shellT("planning.explorer.editionUnavailable"));
  renderPlanningExplorerEvidence(inspection);
}

function renderPlanningExplorerPolygon() {
  if (planningExplorerLayer) {
    map.removeLayer(planningExplorerLayer);
    planningExplorerLayer = null;
  }
  if (!planningExplorer.selectedCode || !planningModel.index) return;
  const feature = planningModel.index.featureFor(planningExplorer.selectedCode);
  if (!feature) return;
  if (!planningExplorerRenderer) planningExplorerRenderer = L.canvas({ pane: "planningExplorerPane", padding: 0.3 });
  // A light casing and dark inner stroke keep the selected official perimeter
  // legible on both light and dark basemaps, apart from the dashed Lens circle.
  const layerOptions = { pane: "planningExplorerPane", renderer: planningExplorerRenderer, interactive: false };
  planningExplorerLayer = L.featureGroup([
    L.geoJSON(feature, { ...layerOptions, style: () => ({ color: "#f8fafc", weight: 7, opacity: 1, fill: false }) }),
    L.geoJSON(feature, { ...layerOptions, style: () => ({ color: "#243c53", weight: 3, opacity: 1, fill: true, fillColor: PLANNING_STROKE, fillOpacity: 0.18 }) }),
  ]).addTo(map);
}

function showPlanningExplorerOnMap({ avoidPanel = false } = {}) {
  if (!planningExplorerLayer) return false;
  const panel = document.getElementById("analysisPanel");
  const mobile = avoidPanel && window.matchMedia("(max-width: 850px)").matches;
  const mobilePadding = mobile ? Math.ceil(panel.getBoundingClientRect().height) + 20 : 32;
  const mapTop = document.getElementById("map").getBoundingClientRect().top;
  const attributionBottom = document.querySelector(".leaflet-control-attribution")?.getBoundingClientRect().bottom || 0;
  const topPadding = mobile ? Math.ceil(Math.max(attributionBottom, document.querySelector("header").getBoundingClientRect().bottom) - mapTop) + 16 : 32;
  map.fitBounds(planningExplorerLayer.getBounds(), {
    paddingTopLeft: [32, topPadding], paddingBottomRight: [32, mobilePadding], maxZoom: 15, animate: false,
  });
  planningExplorer.cameraMoves += 1;
  return true;
}

function navigateToTouchedAmbito(code) {
  const status = document.getElementById("planningTouchedStatus");
  const entry = planningModel.index?.entries.find((item) => item.code === code);
  if (planningState !== "ready" || !planningModel.index || !planningModel.explorerModule) {
    status.textContent = shellT("planning.touchedLoadError");
    status.hidden = false;
    return;
  }
  if (!entry) {
    status.textContent = shellT("planning.touchedUnresolved");
    status.hidden = false;
    return;
  }
  if (!planningModel.index.featureFor(code)) {
    status.textContent = shellT("planning.touchedNoGeometry").replace("{code}", code);
    status.hidden = false;
    return;
  }
  status.hidden = true;
  const panel = document.getElementById("analysisPanel");
  if (!planningReturnView) {
    planningReturnView = {
      center: map.getCenter(), zoom: map.getZoom(), panelScrollTop: panel.scrollTop,
      listScrollTop: document.getElementById("planningTouchedList").scrollTop,
      query: planningExplorer.query, selectedCode: planningExplorer.selectedCode,
      detailOpen: document.getElementById("placeDetail").open, sourceCode: code,
    };
  }
  if (!selectPlanningExplorerAmbito(code)) return;
  showPlanningExplorerOnMap({ avoidPanel: true });
  for (const button of document.querySelectorAll("#planningTouchedList button[data-code]")) {
    button.setAttribute("aria-pressed", String(button.dataset.code === code));
  }
  const card = document.getElementById("planningExplorerCard");
  panel.scrollTop += card.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8;
  document.getElementById("planningReturnToLens").focus({ preventScroll: true });
}

function returnToTouchedLens() {
  if (!planningReturnView) return;
  const previous = planningReturnView;
  planningReturnView = null;
  planningExplorer.query = previous.query;
  planningExplorer.selectedCode = previous.selectedCode;
  document.getElementById("planningExplorerQuery").value = previous.query;
  document.getElementById("placeDetail").open = previous.detailOpen;
  renderPlanningExplorerPolygon();
  renderPlanningExplorer();
  map.setView(previous.center, previous.zoom, { animate: false });
  for (const button of document.querySelectorAll("#planningTouchedList button[data-code]")) button.setAttribute("aria-pressed", "false");
  document.querySelector(`#planningTouchedList button[data-code="${CSS.escape(previous.sourceCode)}"]`)?.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    document.getElementById("planningTouchedList").scrollTop = previous.listScrollTop;
    document.getElementById("analysisPanel").scrollTop = previous.panelScrollTop;
  });
}

function renderPlanningContext() {
  const section = document.getElementById("planningAmbito");
  if (!section) return;
  const containing = planningContaining();
  const key = [
    planningState,
    active,
    containing && containing.state,
    containing && containing.ambitoCode,
    document.documentElement.lang,
  ].join("|");

  renderPlanningPolygon(containing);
  renderPlanningExplorer();
  // Membership (LENS_INTERSECT_AMBITO) depends on the Lens position and radius,
  // not on which ámbito contains the centre, so both the promoted PLACE block
  // and the Detail full list are refreshed on every render — each guarded so the
  // 724-polygon scan runs at most once per changed geometry and never on a moving
  // Lens (see the membership block above).
  renderPlanningMembership();
  renderPlanningTouched();
  if (key === lastPlanningRenderKey) return;
  lastPlanningRenderKey = key;

  section.hidden = false;
  section.dataset.state = planningState === "ready" ? (containing ? containing.state : "unavailable") : planningState;

  const identity = document.getElementById("planningIdentity");
  const outside = document.getElementById("planningOutside");
  const phasesBlock = document.getElementById("planningPhasesBlock");
  const stateAbsent = document.getElementById("planningStateAbsent");
  const attributes = document.getElementById("planningAttributes");
  const buildBlock = document.getElementById("planningBuildBlock");
  const buildAbsent = document.getElementById("planningBuildAbsent");
  const citizen = document.getElementById("planningCitizen");
  const toggle = document.getElementById("planningSourceToggle");

  const resolved = containing && containing.state === planningModel.module.AMBITO_STATE.RESOLVED;
  identity.hidden = !resolved;
  phasesBlock.hidden = true;
  buildBlock.hidden = true;
  attributes.hidden = true;
  stateAbsent.hidden = true;
  buildAbsent.hidden = true;
  // Cleared, not merely hidden: a stale count left in the DOM is a count
  // attached to the wrong place, even unseen (same rule as the identity below).
  document.getElementById("planningLicences").hidden = true;
  document.getElementById("planningLicencesFacts").replaceChildren();
  document.getElementById("planningLicencesNote").textContent = "";
  citizen.hidden = !resolved;
  toggle.hidden = false;

  if (!resolved) {
    // An explicit state in words, and the three absences stay three different
    // facts: still loading, unavailable in this deployment, and genuinely
    // outside every production ámbito. Never a blank, never a zero, never the
    // nearest ámbito.
    outside.hidden = false;
    if (planningState === "loading") outside.textContent = shellT("planning.loading");
    else if (planningState !== "ready" || !containing) outside.textContent = shellT("planning.unavailable");
    else outside.textContent = shellT("planning.outside");
    // The identity is cleared, not merely hidden: a stale official code left in
    // the DOM is a code attached to the wrong place, even unseen.
    setText("planningDenomination", "");
    setText("planningCode", "");
    setText("planningEdition", "");
    document.getElementById("planningPhases").replaceChildren();
    document.getElementById("planningBuildRows").replaceChildren();
    document.getElementById("planningAttributes").replaceChildren();
    renderPlanningChange(null);
    if (typeof k11 !== "undefined") k11.placePlanningModel = null;
    return;
  }
  outside.hidden = true;

  setText("planningDenomination", containing.denomination);
  setText("planningCode", containing.ambitoCode);

  const state = planningModel.index.developmentState(containing.ambitoCode);
  const buildability = planningModel.index.availableBuildability(containing.ambitoCode);
  const { AVAILABILITY, VALUE_STATE } = planningModel.module;

  // K11 (#73): capture the containing ámbito's planning figures for the PLACE
  // export by REUSING the authoritative comparison model on a single-ámbito
  // self-input — the published single-sided values (with correct S1/S2 family)
  // are read from each metric's `.a` side. No K6 internals are re-read here.
  if (typeof k11 !== "undefined") {
    try {
      const input = { scope: "PLANNING_AMBITO", ambitoCode: containing.ambitoCode, denomination: containing.denomination, developmentState: state, availableBuildability: buildability };
      k11.placePlanningModel = typeof buildAmbitoComparisonModel === "function" ? buildAmbitoComparisonModel(input, input) : null;
    } catch (error) {
      k11.placePlanningModel = null;
    }
  }

  // The edition reference date, next to the evidence it dates.
  const editionDate = planningDate(state.edition && state.edition.referenceDate);
  setText(
    "planningEdition",
    editionDate ? `${shellT("planning.editionLabel")} ${editionDate} · ${shellT("planning.editionSuffix")}` : ""
  );

  // ---- four independent published fields -----------------------------------
  if (state.availability === AVAILABILITY.PUBLISHED) {
    phasesBlock.hidden = false;
    const list = document.getElementById("planningPhases");
    list.replaceChildren();
    for (const phase of state.phases) appendPlanningPhaseRow(list, phase);

    // Characteristic use, published surface and the edition's district.
    attributes.replaceChildren();
    const addAttribute = (labelKey, text, verbatim) => {
      if (!text) return;
      const dt = document.createElement("dt");
      dt.textContent = shellT(labelKey);
      const dd = document.createElement("dd");
      if (verbatim) dd.dataset.verbatim = "";
      dd.textContent = text;
      attributes.append(dt, dd);
    };
    addAttribute("planning.useLabel", state.characteristicUse, true);
    const surface =
      state.surface && state.surface.state === VALUE_STATE.PUBLISHED
        ? planningFigure(state.surface.value, 0)
        : null;
    addAttribute("planning.surfaceLabel", surface ? `${surface} ${state.surface.unit}` : null, false);
    addAttribute(
      "planning.districtLabel",
      state.district && state.district.name ? `${state.district.name} (${state.district.code})` : null,
      true
    );
    attributes.hidden = attributes.childElementCount === 0;
  } else {
    stateAbsent.hidden = false;
    stateAbsent.textContent = `${shellT("planning.stateNotPublished")} ${shellT("planning.absenceNote")}`;
  }

  // ---- available buildability ----------------------------------------------
  if (buildability.availability === AVAILABILITY.PUBLISHED) {
    buildBlock.hidden = false;
    const rows = document.getElementById("planningBuildRows");
    rows.replaceChildren();
    if (buildability.publication === planningModel.module.BUILDABILITY_PUBLICATION.MULTIPLE_PUBLISHED_ROWS_NOT_COMBINED) {
      const note = document.createElement("p");
      note.className = "planning-block-note";
      note.textContent = shellT("planning.multipleRows");
      rows.append(note);
    }
    for (const row of buildability.rows) {
      const wrap = document.createElement("div");
      wrap.className = "planning-build-row";
      if (row.situacion) {
        const situacion = document.createElement("p");
        situacion.className = "planning-situacion";
        const label = document.createElement("span");
        label.textContent = `${shellT("planning.situacionLabel")}: `;
        const verbatim = document.createElement("span");
        verbatim.dataset.verbatim = "";
        verbatim.textContent = row.situacion;
        situacion.append(label, verbatim);
        wrap.append(situacion);
      }
      const list = document.createElement("ul");
      list.className = "planning-uses";
      for (const useClass of row.useClasses) {
        const item = document.createElement("li");
        item.dataset.valueState = useClass.state;
        const label = document.createElement("span");
        label.className = "planning-use-label";
        label.textContent = shellT(`planning.use.${useClass.key}`);
        const figure = document.createElement("span");
        figure.className = "planning-use-figure";
        const value = document.createElement("span");
        value.className = "planning-use-value";
        if (useClass.state === VALUE_STATE.PUBLISHED) {
          // The value and its unit are rendered together, always. There is no
          // code path here that emits a bare number.
          value.textContent = planningFigure(useClass.value, 2);
          const unit = document.createElement("span");
          unit.className = "planning-use-unit";
          unit.dataset.verbatim = "";
          unit.textContent = useClass.unit;
          figure.append(value, unit);
        } else {
          // Not published. A distinct state, in words, and never a 0.
          value.textContent = shellT("planning.notPublished");
          figure.append(value);
        }
        item.append(label, figure);
        list.append(item);
      }
      wrap.append(list);
      rows.append(wrap);
    }
  } else {
    buildAbsent.hidden = false;
    buildAbsent.textContent = `${shellT("planning.buildNotPublished")} ${shellT("planning.absenceNote")}`;
  }
  renderPlanningLicences(containing.ambitoCode, state);
  renderPlanningChange(containing.ambitoCode);
}

// Gate A1: granted BUILDING licences whose official address point lies inside this
// ámbito. Shown only for an ámbito whose development state is PUBLISHED in the
// edition the artifact was built against; the lookup key is `{edition}:{code}`.
// Administrative co-location only — never works executed, never a rate, rank or
// total, and the edition state is not read as the state at any grant date. The
// 10 m figure is a proximity flag, not an error bound.
function renderPlanningLicences(code, state) {
  const block = document.getElementById("planningLicences");
  const facts = document.getElementById("planningLicencesFacts");
  const note = document.getElementById("planningLicencesNote");
  facts.replaceChildren();
  note.textContent = "";
  note.hidden = false;
  block.hidden = true;
  if (!state || state.availability !== planningModel.module.AVAILABILITY.PUBLISHED) return;
  block.hidden = false;
  const artifact = planningModel.buildingLicences;
  const edition = planningModel.index.editions.developmentState;
  if (!artifact) {
    note.textContent = shellT("planning.licences.unavailable");
    return;
  }
  if (!edition || artifact.edition_identity !== edition.snapshotIdentity) {
    note.textContent = shellT("planning.licences.mismatch");
    return;
  }
  const entry = artifact.ambitos[`${artifact.edition_identity}:${code}`];
  const addFact = (labelKey, text) => {
    const dt = document.createElement("dt");
    dt.textContent = shellT(labelKey);
    const dd = document.createElement("dd");
    dd.textContent = text;
    facts.append(dt, dd);
  };
  const period = artifact.licence_period;
  const from = planningDate(period.min);
  const to = planningDate(period.max);
  if (entry) {
    addFact("planning.licences.count", planningFigure(entry.building_licences, 0));
    addFact("planning.licences.near", planningFigure(entry.within_10m_of_boundary, 0));
  } else {
    note.textContent = shellT("planning.licences.none");
  }
  if (from && to) addFact("planning.licences.period", `${from} – ${to}`);
  const editionDate = planningDate(artifact.edition_reference_date);
  addFact("planning.licences.edition", `${artifact.edition_identity}${editionDate ? ` · ${editionDate}` : ""}`);
  addFact("planning.licences.source", shellT("planning.licences.sourceText"));
}

function planningChangeLabel(outcome) {
  const keys = {
    NO_CHANGE: "planning.change.noChange",
    STATE_TRANSITION: "planning.change.state",
    NEW_AMBITO: "planning.change.new",
    ABSENT_FROM_EDITION: "planning.change.absent",
    MODIFIED_BY_INSTRUMENT: "planning.change.instrument",
    CAUSE_UNRESOLVED: "planning.change.unresolved",
    NON_COMPARABLE: "planning.change.nonComparable",
  };
  return shellT(keys[outcome] || "planning.change.nonComparable");
}

function planningChangeUiState(outcome) {
  return ({
    NO_CHANGE: "NO_CHANGE",
    STATE_TRANSITION: "PUBLISHED_STATE_CHANGED",
    NEW_AMBITO: "NEW_IN_EDITION",
    ABSENT_FROM_EDITION: "ABSENT_FROM_EDITION",
    MODIFIED_BY_INSTRUMENT: "MODIFIED_BY_PLANNING_INSTRUMENT",
    CAUSE_UNRESOLVED: "CAUSE_UNRESOLVED",
    NON_COMPARABLE: "NON_COMPARABLE",
  })[outcome] || "NON_COMPARABLE";
}

const PLANNING_CHANGE_MODEL_COPY = Object.freeze([
  ["Both named edition records are required.", "planning.change.reason.pairRecords"],
  ["The editions do not identify the same source family.", "planning.change.reason.familyMismatch"],
  ["Both source-stated reference dates are required.", "planning.change.reason.datesMissing"],
  ["The named editions must have distinct, ordered reference dates.", "planning.change.reason.datesOrder"],
  ["Both edition identities and full fingerprints are required.", "planning.change.reason.identityMissing"],
  ["The same edition cannot be supplied twice.", "planning.change.reason.sameEdition"],
  ["The editions belong to different or unspecified schema eras.", "planning.change.reason.eraMismatch"],
  ["Both edition record sets are required.", "planning.change.reason.recordsMissing"],
  ["Duplicate situation labels prevent a defensible one-to-one row correspondence.", "planning.change.reason.duplicateSituations"],
  ["A published row has no usable SITUACION DEL ÁMBITO identity.", "planning.change.reason.rowSituationMissing"],
  ["One or more published rows have no counterpart in the other edition.", "planning.change.reason.rowUnmatched"],
  ["A dated, applicable planning instrument event is documented for a compared field.", "planning.change.reason.instrumentDocumented"],
  ["An exact edition-scoped ámbito code is required.", "planning.change.reason.scopedCodeRequired"],
  ["Neither named edition publishes a record for this exact code.", "planning.change.reason.noRecordsForCode"],
  ["The exact code is present in the later named edition and absent from the earlier named edition.", "planning.change.reason.codeAppearsLater"],
  ["The exact code is present in the earlier named edition and absent from the later named edition.", "planning.change.reason.codeAbsentLater"],
  ["A phase record does not carry the four required published fields.", "planning.change.reason.phaseFieldsMissing"],
  ["A published row set is malformed and cannot be classified.", "planning.change.reason.rowSetMalformed"],
  ["The source family has no K7 classifier contract.", "planning.change.reason.noClassifierContract"],
  ["One or more published S1 phase values differ between the editions.", "planning.change.reason.phaseValuesDiffer"],
  ["The sole published S2 situation value differs between the editions.", "planning.change.reason.situationDiffers"],
  ["One or more published S2 rows has no defensible counterpart; the editions do not establish a planning event.", "planning.change.reason.s2Counterpart"],
  ["A substantive published note differs and the editions do not establish why.", "planning.change.reason.noteCauseUnknown"],
  ["No substantive difference was detected in the fields with a defensible comparison.", "planning.change.reason.noSubstantiveDifference"],
  ["An exact edition-scoped code is required.", "planning.change.reason.codeRequired"],
  ["Absent from the earlier edition and present in the later edition.", "planning.change.reason.laterOnly"],
  ["Present in the earlier edition and absent from the later edition.", "planning.change.reason.earlierOnly"],
  ["Duplicate situation labels prevent a defensible numeric row match.", "planning.change.reason.numericDuplicate"],
  ["A row lacks a usable published situation identity.", "planning.change.reason.numericSituationMissing"],
  ["One or more rows has no one-to-one counterpart; numeric comparison is withheld for those rows.", "planning.change.reason.numericUnmatched"],
  ["The edition pair is not comparable.", "planning.change.reason.pairNotComparable"],
  ["Both named editions must publish S2 rows for this exact code.", "planning.change.reason.buildabilityRowsMissing"],
  ["Both editions must publish numeric values for the same documented use class; blank is not zero.", "planning.change.reason.numericValuesRequired"],
  ["This published row has no defensible counterpart in the other edition.", "planning.change.reason.unmatchedRow"],
  ["At least one numeric comparison is withheld.", "planning.change.reason.someNumericWithheld"],
  ["Comparison may not be like-for-like across this planning instrument modification.", "planning.change.caveat"],
]);

function localizePlanningChangeModelCopy(value) {
  let text = String(value);
  text = text.replace(/Withheld across ([^;]+); the published values may not be like-for-like\./g, (_all, reference) =>
    shellT("planning.change.reason.instrumentNumeric").replace("{reference}", reference));
  for (const [english, key] of PLANNING_CHANGE_MODEL_COPY) text = text.replaceAll(english, shellT(key));
  return text;
}

function localizePlanningChangeAnalyst(value, key = null) {
  if (Array.isArray(value)) return value.map((entry) => localizePlanningChangeAnalyst(entry, key === "reasons" ? "reason" : key));
  if (value && typeof value === "object") {
    if (["absenceReason", "sourceVerbatim", "sourceEvidence", "situationVerbatim", "verbatimPhaseValues"].includes(key) || key?.endsWith("Verbatim")) return value;
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [
      childKey,
      localizePlanningChangeAnalyst(child, key === "reasons" ? "reason" : childKey),
    ]));
  }
  if (typeof value !== "string") return value;
  if (key === "matchingBasis") return shellT("planning.change.matchingBasis");
  if (key === "basis" && value === "Exact code plus a unique, stable SITUACION DEL ÁMBITO value within each edition.") {
    return shellT("planning.change.matchingBasis");
  }
  if (key === "reason" || key === "modificationCaveat") return localizePlanningChangeModelCopy(value);
  return value;
}

function planningChangeText(parent, className, text, verbatim = false) {
  const node = document.createElement("p");
  if (className) node.className = className;
  if (verbatim) node.dataset.verbatim = "";
  node.textContent = verbatim ? text : localizePlanningChangeModelCopy(text);
  parent.append(node);
  return node;
}

function renderPlanningChange(exactCode) {
  const section = document.getElementById("planningChange");
  if (!section) return;
  const pair = planningModel.changePair;
  const module = planningModel.changeModule;
  if (!exactCode || !pair || !module || !pair.previous || !pair.current) {
    section.hidden = true;
    planningModel.changeComparison = null;
    if (typeof k11 !== "undefined") k11.placeChange = null;
    document.getElementById("planningChangeOutcomes").replaceChildren();
    document.getElementById("planningBuildComparison").replaceChildren();
    document.getElementById("planningChangeAnalystBody").replaceChildren();
    return;
  }
  const previous = { reference_date: pair.previous.reference_date, families: pair.previous.families };
  const current = { reference_date: pair.current.reference_date, families: pair.current.families };
  const comparison = module.buildAmbitoComparison({ previous, current, exactCode });
  const citizen = module.projectAmbitoChangeReading(comparison, "citizen");
  const analyst = module.projectAmbitoChangeReading(comparison, "analyst");
  planningModel.changeComparison = comparison;
  // K11 (#73): capture the SAME frozen K7 edition-change comparison the panel
  // renders, for the PLACE export (edition-change classifications + the
  // defensible buildability differences, each with its withholding reason). No
  // recomputation — the comparison object computed just above is reused.
  if (typeof k11 !== "undefined") {
    k11.placeChange = Object.freeze({
      exactCode,
      comparabilityVerdict: comparison.comparabilityVerdict,
      dates: comparison.dates,
      state: comparison.state,
      buildability: comparison.buildability,
    });
  }
  section.hidden = false;
  section.dataset.state = comparison.comparabilityVerdict;
  const previousDate = planningDate(comparison.dates.previous);
  const currentDate = planningDate(comparison.dates.current);
  setText("planningChangePreviousDate", previousDate || shellT("date.notPublished"));
  setText("planningChangeCurrentDate", currentDate || shellT("date.notPublished"));

  const outcomes = document.getElementById("planningChangeOutcomes");
  outcomes.replaceChildren();
  for (const [family, result] of Object.entries(comparison.state)) {
    const card = document.createElement("article");
    card.className = "planning-change-outcome";
    card.dataset.family = family;
    card.dataset.outcome = result.outcome;
    card.dataset.state = planningChangeUiState(result.outcome);
    const heading = document.createElement("h3");
    heading.textContent = `${family} · ${shellT(`planning.change.outcome.${family.toLowerCase()}`)}`;
    card.append(heading);
    const label = document.createElement("p");
    label.className = "planning-change-label";
    const datePair = `${previousDate || "—"} · ${currentDate || "—"}`;
    if (result.outcome === "NO_CHANGE") {
      label.textContent = planningChangeLabel(result.outcome)
        .replace("{previous}", previousDate || "—")
        .replace("{current}", currentDate || "—");
    } else {
      label.textContent = `${planningChangeLabel(result.outcome)} · ${datePair}`;
    }
    card.append(label);
    if (result.outcome === "STATE_TRANSITION") {
      const differences = result.evidence?.phaseDifferences || result.evidence?.situationDifferences || [];
      for (const difference of differences) {
        const row = document.createElement("div");
        row.className = "planning-change-values";
        const title = document.createElement("span");
        title.textContent = ["planeamiento", "gestion", "urbanizacion_proyecto", "urbanizacion_obras"].includes(difference.field)
          ? shellT(`planning.phase.${difference.field}`)
          : shellT("planning.change.situation");
        const before = document.createElement("span");
        before.dataset.verbatim = "";
        before.textContent = difference.previous ?? "";
        const after = document.createElement("span");
        after.dataset.verbatim = "";
        after.textContent = difference.current ?? "";
        const beforeLabel = document.createElement("small");
        beforeLabel.textContent = shellT("planning.change.previousValue");
        const afterLabel = document.createElement("small");
        afterLabel.textContent = shellT("planning.change.currentValue");
        row.append(title, beforeLabel, before, afterLabel, after);
        card.append(row);
      }
    } else if (result.outcome === "NEW_AMBITO" || result.outcome === "ABSENT_FROM_EDITION") {
      const memberDate = result.outcome === "NEW_AMBITO" ? currentDate : previousDate;
      planningChangeText(card, "planning-change-detail", `${result.outcome === "NEW_AMBITO" ? shellT("planning.change.current") : shellT("planning.change.previous")}: ${memberDate || "—"}`);
      if (result.evidence?.absenceReason) {
        planningChangeText(card, "planning-change-detail", String(result.evidence.absenceReason), true);
      } else if (result.outcome === "ABSENT_FROM_EDITION") {
        planningChangeText(card, "planning-change-detail", shellT("planning.change.absenceCauseUnknown"));
      }
    } else if (result.outcome === "MODIFIED_BY_INSTRUMENT") {
      planningChangeText(card, "planning-change-detail", `${shellT("planning.change.instrumentRef")}: ${result.instrument?.reference || ""}`);
      planningChangeText(card, "planning-change-caveat", result.modificationCaveat || shellT("planning.change.caveat"));
    } else if (result.outcome === "CAUSE_UNRESOLVED") {
      planningChangeText(card, "planning-change-detail", result.reason || shellT("planning.change.reasonUnknown"));
      for (const difference of result.evidence?.observations?.substantiveDifferences || []) {
        const row = document.createElement("div");
        row.className = "planning-change-values";
        const title = document.createElement("span");
        title.textContent = shellT("planning.change.reason");
        const beforeLabel = document.createElement("small");
        beforeLabel.textContent = `${shellT("planning.change.previousValue")} · ${previousDate || "—"}`;
        const before = document.createElement("span");
        before.dataset.verbatim = "";
        before.textContent = difference.previous ?? "";
        const afterLabel = document.createElement("small");
        afterLabel.textContent = `${shellT("planning.change.currentValue")} · ${currentDate || "—"}`;
        const after = document.createElement("span");
        after.dataset.verbatim = "";
        after.textContent = difference.current ?? "";
        row.append(title, beforeLabel, before, afterLabel, after);
        card.append(row);
      }
      const correspondence = result.evidence?.rowCorrespondence;
      if (correspondence) {
        if (correspondence.reason) planningChangeText(card, "planning-change-detail", correspondence.reason);
        planningChangeText(card, "planning-change-detail", `${shellT("planning.change.rowBasis")}: ${shellT("planning.change.matchingBasis")}`);
        for (const side of ["previous", "current"]) {
          for (const row of result.evidence?.situations?.[`unmatched${side === "previous" ? "Previous" : "Current"}`] || []) {
            const rowDate = side === "previous" ? previousDate : currentDate;
            planningChangeText(card, "planning-change-detail", `${rowDate} · ${row.situation ?? shellT("planning.notPublished")}`, true);
          }
        }
      }
    } else if (result.outcome === "NON_COMPARABLE") {
      planningChangeText(card, "planning-change-detail", result.reason || comparison.reason || shellT("planning.change.reasonUnknown"));
    }
    outcomes.append(card);
  }

  const build = document.getElementById("planningBuildComparison");
  build.replaceChildren();
  const numeric = comparison.buildability;
  build.dataset.state = numeric.state === "WITHHELD" ? "WITHHELD_BUILDABILITY_DIFFERENCE" : numeric.state;
  const numericHeading = document.createElement("h3");
  numericHeading.textContent = shellT("planning.change.numericTitle");
  build.append(numericHeading);
  const numericLabel = document.createElement("p");
  numericLabel.className = "planning-change-label";
  if (numeric.state === "NO_CHANGE") {
    numericLabel.textContent = shellT("planning.change.numericNoChange")
      .replace("{previous}", previousDate || "—")
      .replace("{current}", currentDate || "—");
  } else if (numeric.state === "OBSERVED_PUBLISHED_DIFFERENCE") {
    numericLabel.textContent = `${shellT("planning.change.observed")} · ${previousDate || "—"} · ${currentDate || "—"}`;
  } else {
    numericLabel.textContent = `${shellT("planning.change.withheld")} · ${previousDate || "—"} · ${currentDate || "—"}`;
  }
  build.append(numericLabel);
  if (numeric.reason) planningChangeText(build, "planning-change-detail", numeric.reason);
  for (const row of numeric.differences || []) {
    const wrap = document.createElement("article");
    wrap.className = "planning-change-numeric-row";
    if (row.situationVerbatim) {
      const situation = document.createElement("p");
      situation.className = "planning-situacion";
      const label = document.createElement("span");
      label.textContent = `${shellT("planning.change.situation")}: `;
      const value = document.createElement("span");
      value.dataset.verbatim = "";
      value.textContent = row.situationVerbatim.previous ?? row.situationVerbatim.current ?? "";
      situation.append(label, value);
      wrap.append(situation);
    }
    if (row.reason) planningChangeText(wrap, "planning-change-detail", row.reason);
    for (const cell of row.useClasses || []) {
      const detail = document.createElement("div");
      detail.className = "planning-change-cell";
      detail.dataset.state = cell.state;
      const title = document.createElement("strong");
      title.textContent = shellT(`planning.use.${cell.useClass}`);
      detail.append(title);
      if (cell.state === "WITHHELD") {
        planningChangeText(detail, "planning-change-detail", shellT("planning.change.withheld"));
        if (cell.reason) planningChangeText(detail, "planning-change-detail", cell.reason);
      } else {
        const values = document.createElement("div");
        values.className = "planning-change-numeric-values";
        const old = document.createElement("span");
        old.textContent = cell.previous?.value == null ? shellT("planning.notPublished") : `${planningFigure(cell.previous.value, 2)} ${cell.previous.unit}`;
        const currentValue = document.createElement("span");
        currentValue.textContent = cell.current?.value == null ? shellT("planning.notPublished") : `${planningFigure(cell.current.value, 2)} ${cell.current.unit}`;
        const oldSide = document.createElement("div");
        const oldLabel = document.createElement("small");
        oldLabel.textContent = `${shellT("planning.change.previousValue")} · ${previousDate || "—"}`;
        oldSide.append(oldLabel, old);
        const currentSide = document.createElement("div");
        const currentLabel = document.createElement("small");
        currentLabel.textContent = `${shellT("planning.change.currentValue")} · ${currentDate || "—"}`;
        currentSide.append(currentLabel, currentValue);
        values.append(oldSide, currentSide);
        detail.append(values);
        const stateLabel = document.createElement("p");
        stateLabel.className = "planning-change-detail";
        stateLabel.textContent = cell.state === "OBSERVED_PUBLISHED_DIFFERENCE"
          ? `${shellT("planning.change.observed")}: ${planningObservedDifference(cell.observedDifference)} m² edificable`
          : planningChangeLabel("NO_CHANGE").replace("{previous}", previousDate || "—").replace("{current}", currentDate || "—");
        detail.append(stateLabel);
      }
      wrap.append(detail);
    }
    build.append(wrap);
  }

  const analystBody = document.getElementById("planningChangeAnalystBody");
  analystBody.replaceChildren();
  const provenanceLabel = document.createElement("h3");
  provenanceLabel.textContent = shellT("planning.change.provenance");
  analystBody.append(provenanceLabel);
  const provenanceList = document.createElement("ul");
  provenanceList.className = "planning-change-provenance";
  for (const [side, labelKey, editionSet] of [
    ["previous", "planning.change.previousEdition", comparison.editions.previous],
    ["current", "planning.change.currentEdition", comparison.editions.current],
  ]) {
    const item = document.createElement("li");
    item.className = "planning-change-provenance-edition";
    const title = document.createElement("strong");
    title.textContent = `${shellT(labelKey)} · ${planningDate(comparison.dates[side]) || "—"}`;
    item.append(title);
    for (const family of ["S1", "S2"]) {
      const edition = editionSet[family];
      const record = document.createElement("p");
      record.textContent = `${family} · ${edition?.resource_id || "—"} · ${edition?.sha256 || "—"} · ${edition?.schema_era || "—"}`;
      item.append(record);
    }
    provenanceList.append(item);
  }
  analystBody.append(provenanceList);
  const details = document.createElement("pre");
  details.className = "planning-change-analyst-data";
  details.textContent = JSON.stringify(localizePlanningChangeAnalyst(analyst), null, 2);
  analystBody.append(details);
  // `citizen` is a projection of this exact comparison. The DOM uses its dates
  // and values above; retain the projection on the section for the browser seam.
  section.dataset.citizenReading = JSON.stringify(citizen);
}

// The ONE canonical membership computation, shared by the promoted PLACE block
// and the Detail full list. IDENTITY GUARD: the 724-polygon scan runs only when
// the active Lens centre or radius changed since the last evaluation; a re-render
// at the same geometry (a language switch, a mode re-render, a re-activation)
// reuses the cached frozen result and never re-scans. It is `ambitosIntersecting`
// and nothing else — no parallel geometry, no apportionment.
function evaluatePlanningMembership() {
  if (planningState !== "ready" || !planningModel.index) return null;
  const centre = centerOf(active);
  const radiusM = radiusFor(active);
  const key = `${active}|${centre.lon}|${centre.lat}|${radiusM}`;
  if (planningMembershipCache.key === key && planningMembershipCache.result) {
    return planningMembershipCache.result;
  }
  const result = planningModel.index.ambitosIntersecting(centre.lon, centre.lat, radiusM);
  planningMembershipCache = { key, result };
  return result;
}

// The Lens is actively moving: defer the membership scan and show an honest
// pending state, so a set that no longer matches the centre/radius is never
// displayed as current. refresh() renders the pending state; the matching
// end-call below settles to the exact canonical membership.
function beginPlanningMembershipInteraction() {
  planningMembershipInteracting = true;
}
function endPlanningMembershipInteraction() {
  if (!planningMembershipInteracting) return;
  planningMembershipInteracting = false;
  refresh();
}

// MEMBERSHIP, promoted into the always-visible PLACE planning section (P0-a).
// A count line, up to three identity-only chips and a route to the complete list
// in Detail. It carries NO quantity, share or proportion of any ámbito.
function renderPlanningMembership() {
  const block = document.getElementById("planningMembership");
  if (!block) return;
  const countLine = document.getElementById("planningMembershipCount");
  const chipList = document.getElementById("planningMembershipChips");
  const seeAll = document.getElementById("planningMembershipSeeAll");
  if (!P0A_ENABLED) {
    // STAGING GATE OFF: the promoted block never renders and never scans — the
    // 724-polygon evaluatePlanningMembership() is not called from here, so this
    // path costs nothing beyond these few DOM writes, matching pre-P0-a main.
    block.hidden = true;
    block.dataset.state = "";
    block.dataset.signature = "";
    block.removeAttribute("aria-busy");
    countLine.textContent = "";
    chipList.replaceChildren();
    seeAll.hidden = true;
    return;
  }
  const ready = planningState === "ready" && planningModel.index;
  block.hidden = !ready;
  if (!ready) {
    block.dataset.state = planningState === "loading" ? "loading" : "unavailable";
    block.dataset.signature = "";
    countLine.textContent = "";
    chipList.replaceChildren();
    seeAll.hidden = true;
    return;
  }
  if (planningMembershipInteracting) {
    // Honest pending state — never a stale count beside a moved Lens (AC-P0-12).
    block.dataset.state = "updating";
    block.dataset.signature = "";
    block.setAttribute("aria-busy", "true");
    countLine.textContent = shellT("planning.touchedUpdating");
    chipList.replaceChildren();
    seeAll.hidden = true;
    return;
  }
  block.removeAttribute("aria-busy");
  const membership = evaluatePlanningMembership();
  const count = membership ? membership.count : 0;
  // The signature encodes each touched ámbito's code AND its containsCentre bit,
  // so a Lens that crosses a polygon boundary while still intersecting the same
  // codes (its membership set unchanged but a containment flipped) forces a
  // re-render. Code-only signatures would early-return and leave a stale
  // "contains the Lens centre" mark contradicting the containment answer.
  const signature = `${membership ? membership.touched.map((entry) => `${entry.ambitoCode}:${entry.containsCentre ? 1 : 0}`).join(",") : ""}|${document.documentElement.lang}`;
  if (block.dataset.signature === signature) return;
  block.dataset.signature = signature;
  block.dataset.state = count === 0 ? "none" : "present";
  chipList.replaceChildren();
  seeAll.hidden = true;
  if (count === 0) {
    // The zero case reuses the existing, unchanged copy.
    countLine.textContent = shellT("planning.touchedNone");
    return;
  }
  countLine.textContent =
    count === 1
      ? shellT("planning.touchedCountOne")
      : shellT("planning.touchedCount").replace("{n}", String(count));
  // Up to three chips, each identity ONLY: official code + denomination (and the
  // containment mark when the circle centre also sits inside that ámbito). No
  // number is attached to any chip.
  for (const entry of membership.touched.slice(0, 3)) {
    chipList.append(planningMembershipChip(entry));
  }
  // The complete list — with its containment marks and the no-apportionment note
  // — stays in the existing Detail card. "See all {n}" opens and scrolls to it;
  // it is bounded disclosure/navigation only (no camera move, no Lens change).
  if (count > 3) {
    seeAll.hidden = false;
    seeAll.textContent = shellT("planning.touchedSeeAll").replace("{n}", String(count));
  }
}

function planningMembershipChip(entry) {
  const item = document.createElement("li");
  item.className = "planning-membership-chip";
  const code = document.createElement("span");
  code.className = "planning-touched-code";
  code.dataset.verbatim = "";
  code.textContent = entry.ambitoCode;
  const name = document.createElement("span");
  name.className = "planning-membership-chip-name";
  name.dataset.verbatim = "";
  name.textContent = entry.denomination || "";
  item.append(code, name);
  if (entry.containsCentre) {
    const centreMark = document.createElement("span");
    centreMark.className = "planning-touched-centre";
    centreMark.textContent = shellT("planning.touchedCentre");
    item.append(centreMark);
  }
  return item;
}

// LENS_INTERSECT_AMBITO — the Detail full list. It remains the complete list the
// promoted block's "See all" routes to, computed from the SAME shared evaluation
// (so no second scan), only while the Detail disclosure is open. MEMBERSHIP only:
// which ámbitos the circle touches, with no quantity attached.
function renderPlanningTouched() {
  const list = document.getElementById("planningTouchedList");
  const card = document.getElementById("planningTouchedCard");
  if (!list || !card) return;
  const detail = document.getElementById("placeDetail");
  const open = Boolean(detail && detail.open);
  card.hidden = !open;
  if (!open || planningState !== "ready" || !planningModel.index) {
    list.replaceChildren();
    list.dataset.signature = "";
    return;
  }
  if (planningMembershipInteracting) {
    // Mirror the promoted block's honest pending state while the Lens moves.
    list.dataset.signature = "";
    list.replaceChildren();
    const item = document.createElement("li");
    item.textContent = shellT("planning.touchedUpdating");
    list.append(item);
    return;
  }
  const membership = evaluatePlanningMembership();
  // Encode containsCentre per entry (see renderPlanningMembership): a boundary
  // crossing with an unchanged code set must still refresh the centre marks.
  const signature = `${membership.touched.map((entry) => `${entry.ambitoCode}:${entry.containsCentre ? 1 : 0}`).join(",")}|${document.documentElement.lang}`;
  if (list.dataset.signature === signature) return;
  list.dataset.signature = signature;
  list.replaceChildren();
  document.getElementById("planningTouchedStatus").hidden = true;
  if (membership.count === 0) {
    const item = document.createElement("li");
    item.textContent = shellT("planning.touchedNone");
    list.append(item);
    return;
  }
  for (const entry of membership.touched) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "planning-touched-choice";
    button.dataset.code = entry.ambitoCode;
    button.setAttribute("aria-label", shellT("planning.touchedOpen").replace("{code}", entry.ambitoCode).replace("{name}", entry.denomination || ""));
    const code = document.createElement("span");
    code.className = "planning-touched-code";
    code.dataset.verbatim = "";
    code.textContent = entry.ambitoCode;
    const name = document.createElement("span");
    name.dataset.verbatim = "";
    name.textContent = entry.denomination || "";
    button.append(code, name);
    if (entry.containsCentre) {
      const centreMark = document.createElement("span");
      centreMark.className = "planning-touched-centre";
      centreMark.textContent = shellT("planning.touchedCentre");
      button.append(centreMark);
    }
    button.setAttribute("aria-pressed", String(planningExplorer.selectedCode === entry.ambitoCode && Boolean(planningReturnView)));
    button.addEventListener("click", () => navigateToTouchedAmbito(entry.ambitoCode));
    item.append(button);
    list.append(item);
  }
}

// The containing ámbito on the map, on its own pane, in its own reserved
// neutral family. The stroke never encodes a phase and never reuses a Lens hue,
// and the layer is rebuilt only when the containing ámbito actually changes.
// Only the containing ámbito is drawn: 724 polygons at once would be wallpaper,
// not orientation.
function renderPlanningPolygon(containing) {
  const resolved =
    containing &&
    planningModel.module &&
    containing.state === planningModel.module.AMBITO_STATE.RESOLVED &&
    planningModel.index;
  if (!resolved) {
    if (planningLayer) {
      map.removeLayer(planningLayer.layer);
      if (planningLayer.label) map.removeLayer(planningLayer.label);
      planningLayer = null;
    }
    return;
  }
  if (planningLayer && planningLayer.code === containing.ambitoCode) return;
  if (planningLayer) {
    map.removeLayer(planningLayer.layer);
    if (planningLayer.label) map.removeLayer(planningLayer.label);
    planningLayer = null;
  }
  const feature = planningModel.index.featureFor(containing.ambitoCode);
  if (!feature) return;
  if (!planningRenderer) planningRenderer = L.canvas({ pane: "planningPane", padding: 0.3 });
  const layer = L.geoJSON(feature, {
    pane: "planningPane",
    renderer: planningRenderer,
    interactive: false,
    style: () => ({
      color: PLANNING_STROKE,
      weight: 2,
      opacity: 0.95,
      dashArray: "7 4",
      fill: true,
      fillColor: PLANNING_STROKE,
      fillOpacity: 0.07,
    }),
  }).addTo(map);
  const label = L.tooltip({
    permanent: true,
    direction: "center",
    className: "planning-ambito-label",
    interactive: false,
    opacity: 1,
  })
    .setLatLng(layer.getBounds().getCenter())
    .setContent(`${containing.ambitoCode}`)
    .addTo(map);
  planningLayer = { layer, label, code: containing.ambitoCode };
}

// ========================================================================= K9
// Granted urban licences (#71). An opt-in ADDRESS_POINT administrative register.
// The pure model and the committed, fingerprinted artifact live in
// js/urban-licences.js; this block loads the artifact once, renders the
// per-family figures / grant-date window / resolved coverage / inline ceiling,
// and draws the resolved points on their own neutral canvas pane. It computes NO
// cross-family total, NO density surface, NO barrio apportionment and NO approval
// rate, and it never calls an official service: it reads the committed file only.
//
// The expensive point layer is rebuilt only when the grant-date window or the
// document language changes — never on a Lens drag. Moving the Lens re-runs only
// the cheap in-memory per-family count, so enabling the layer does not regress
// interaction-to-paint on a drag.
const licenceModel = { module: null, index: null };
let licenceState = "idle"; // idle | loading | ready | unavailable
let licenceWindow = null; // { from, to } applied grant-date window (already clamped)
let licenceRenderer = null;
let lastLicenceLayerKey = null;

function licenceInterpolate(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
  );
}

function licenceNumber(value) {
  if (!Number.isFinite(value)) return "—";
  return Number(value).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB");
}

async function loadLicenceContext() {
  if (licenceState === "loading" || licenceState === "ready") return;
  licenceState = "loading";
  let module;
  try {
    module = await import(moduleUrl("urban-licences.js"));
  } catch (error) {
    licenceState = "unavailable";
    console.warn("urban-licences module unavailable", error);
    renderUrbanLicences();
    return;
  }
  licenceModel.module = module;

  let artifact = null;
  try {
    artifact = await fetchAreaJson("data/planning/madrid_urban_licences.json");
  } catch (error) {
    console.warn("urban-licences artifact unavailable", error);
  }
  const index = module.createLicenceIndex(artifact);
  if (!index) {
    licenceState = "unavailable";
  } else {
    licenceModel.index = index;
    licenceState = "ready";
    // Deterministic default window (trailing twelve months ending at the latest
    // grant date), clamped to the real extent — never "all time".
    const def = index.defaultWindow();
    licenceWindow = def.valid ? { from: def.from, to: def.to } : null;
    initLicenceWindowInputs();
  }
  renderUrbanLicences();
  renderScopeRail();
  // K11 (#73): once the register is ready, apply a shared grant-date window (if the
  // restore link carried one). Guarded + one-shot, so a manual enable is unaffected.
  if (typeof k11ApplyLicenceWindowRestore === "function") k11ApplyLicenceWindowRestore();
}

function isLicencesVisible() {
  return map.hasLayer(groups.licences);
}

function syncLicencesUi(on) {
  const toggle = document.querySelector('[data-layer="licences"]');
  if (toggle) {
    toggle.checked = on;
    toggle.setAttribute("aria-checked", String(on));
  }
  const section = document.getElementById("urbanLicences");
  if (section) section.hidden = !on;
  // Lazy load: the artifact is fetched only the first time the layer is enabled,
  // so it never delays the first map paint.
  if (on && licenceState === "idle") loadLicenceContext();
}

function initLicenceWindowInputs() {
  if (!licenceModel.index) return;
  const extent = licenceModel.index.dateExtent;
  const fromEl = document.getElementById("licFrom");
  const toEl = document.getElementById("licTo");
  if (!fromEl || !toEl) return;
  // The inputs carry the extent as min/max so the control itself cannot offer a
  // date outside the register; the model's clampWindow is the authority behind it.
  for (const input of [fromEl, toEl]) {
    input.min = extent.min;
    input.max = extent.max;
  }
  if (licenceWindow) {
    fromEl.value = licenceWindow.from;
    toEl.value = licenceWindow.to;
  }
}

function applyLicenceWindowFromInputs() {
  if (!licenceModel.index) return;
  const fromEl = document.getElementById("licFrom");
  const toEl = document.getElementById("licTo");
  // A blank input falls back to the extent bound; the model clamps before / after
  // / reversed / same-day. The clamped values are reflected back to the inputs so
  // the control can never display an out-of-range window.
  const clamped = licenceModel.index.clampWindow(fromEl.value || null, toEl.value || null);
  licenceWindow = clamped.valid ? { from: clamped.from, to: clamped.to } : null;
  if (licenceWindow) {
    fromEl.value = licenceWindow.from;
    toEl.value = licenceWindow.to;
  }
  renderUrbanLicences();
  renderScopeRail();
  // K11 (#73): the grant-date window shapes the displayed evidence, so a change
  // updates the canonical URL (replaceState, coalesced to one write per frame).
  if (typeof k11ScheduleUrlCommit === "function") k11ScheduleUrlCommit();
}

function licenceView() {
  if (!licenceModel.index) return null;
  // The register's own view contract is a lens CIRCLE (js/urban-licences.js takes
  // {lat, lon, radiusM}). With a custom polygon active there is no radius to give
  // it, and passing the Lens circle's would produce a circle-derived reading
  // presented as the polygon's. Abstain instead; the section is marked.
  if (typeof polygonIsActiveGeometry === "function" && polygonIsActiveGeometry()) return null;
  const centre = centerOf(active);
  return licenceModel.index.view(
    { lat: centre.lat, lon: centre.lon, radiusM: radiusFor(active) },
    { enabled: isLicencesVisible(), families: null, window: licenceWindow }
  );
}

function renderLicenceResidual(residualTaxonomy) {
  const list = document.getElementById("licResidualList");
  if (!list) return;
  list.textContent = "";
  // Every residual class except the resolved count, with its own label. These are
  // withheld rows reported as coverage/residual evidence, never dropped.
  const classes = Object.keys(residualTaxonomy)
    .filter((key) => key !== "RESOLVED")
    .sort();
  for (const key of classes) {
    const li = document.createElement("li");
    const label = shellT(`lic.residual.${key}`);
    li.textContent = `${label === `lic.residual.${key}` ? key : label}: ${licenceNumber(residualTaxonomy[key])}`;
    list.appendChild(li);
  }
}

function renderUrbanLicences() {
  // Every change to the applied grant-date window ends here (an input edit, a
  // shared-link restore), so a question answered for the old window learns of it.
  questionExplorerNotify();
  const section = document.getElementById("urbanLicences");
  if (!section) return;
  // K11 (#73, no-recomputation invariant): the in-lens per-family licence view is
  // computed ONCE below and captured from that same object. Reset to null here;
  // every early return (OFF, loading, unavailable) correctly leaves it null.
  if (typeof k11 !== "undefined") k11.placeLicences = null;
  const STATE = (licenceModel.module && licenceModel.module.LICENCE_LAYER_STATE) || {
    OFF: "OFF",
    UNAVAILABLE: "UNAVAILABLE",
    NO_MATCHES: "NO_MATCHES",
    AVAILABLE: "AVAILABLE",
  };
  const unavailableEl = document.getElementById("licUnavailable");
  const noMatchesEl = document.getElementById("licNoMatches");
  const bodyEl = document.getElementById("licBody");

  // OFF: the layer is disabled. The section is hidden and the state is OFF — an
  // explicit state, never confused with an observed zero or with unavailable.
  if (!isLicencesVisible()) {
    section.hidden = true;
    section.dataset.licenceState = STATE.OFF;
    syncLicenceMapLayer();
    return;
  }
  section.hidden = false;

  // Still loading the committed artifact: show nothing that could be read as a
  // zero or as unavailable. A not-yet-loaded index is NOT the UNAVAILABLE state —
  // that distinction is checked only once the load has settled.
  if (licenceState === "idle" || licenceState === "loading") {
    section.dataset.licenceState = STATE.OFF;
    if (unavailableEl) unavailableEl.hidden = true;
    if (noMatchesEl) noMatchesEl.hidden = true;
    if (bodyEl) bodyEl.hidden = true;
    return;
  }

  // UNAVAILABLE: the load settled but the committed artifact is missing or unusable.
  if (licenceState === "unavailable" || !licenceModel.index) {
    section.dataset.licenceState = STATE.UNAVAILABLE;
    if (unavailableEl) unavailableEl.hidden = false;
    if (noMatchesEl) noMatchesEl.hidden = true;
    if (bodyEl) bodyEl.hidden = true;
    syncLicenceMapLayer();
    return;
  }

  const view = licenceView();
  // K11 (#73): the single frozen view the panel renders is the one the export
  // transcribes — the per-family counts are a LENS_CIRCLE aggregate (see below).
  if (typeof k11 !== "undefined") k11.placeLicences = view;
  section.dataset.licenceState = view.state;
  if (unavailableEl) unavailableEl.hidden = true;

  // Grant-date window — always stated as explicit dates, never "recent".
  const win = view.window || licenceWindow;
  const appliedEl = document.getElementById("licWindowApplied");
  if (appliedEl && win) {
    appliedEl.textContent = licenceInterpolate(shellT("lic.windowApplied"), {
      from: planningDate(win.from),
      to: planningDate(win.to),
    });
  }
  const extent = licenceModel.index.dateExtent;
  const extentEl = document.getElementById("licWindowExtent");
  if (extentEl) {
    extentEl.textContent = licenceInterpolate(shellT("lic.windowExtent"), {
      min: planningDate(extent.min),
      max: planningDate(extent.max),
    });
  }
  const clampedEl = document.getElementById("licWindowClamped");
  if (clampedEl) clampedEl.hidden = !(view.window && view.window.clamped);

  // Per-family counts — three figures, never one total.
  setText("licCountBuilding", licenceNumber(view.perFamily.BUILDING_URBANISTIC_LICENCE_FAMILY));
  setText("licCountActivity", licenceNumber(view.perFamily.ACTIVITY_LICENCE_FAMILY));
  setText("licCountTemporary", licenceNumber(view.perFamily.TEMPORARY_ACTIVITY_FAMILY));

  // Resolved coverage — the match rate and resolved count, stated with the figures.
  const cov = view.coverage || {};
  const rate = Number.isFinite(cov.row_match_rate) ? (cov.row_match_rate * 100).toFixed(2) : "—";
  setText(
    "licCoverage",
    licenceInterpolate(shellT("lic.coverage"), {
      rate,
      resolved: licenceNumber(cov.resolved_rows),
      total: licenceNumber(cov.total_rows),
    })
  );

  // Unmatched / withheld — reported with its residual classes, never dropped.
  setText("licUnmatched", licenceInterpolate(shellT("lic.unmatched"), { unresolved: licenceNumber(cov.unresolved_rows) }));
  renderLicenceResidual(cov.residual_taxonomy || {});

  // NO_MATCHES (an observed zero for the resolved register) vs AVAILABLE.
  if (noMatchesEl) noMatchesEl.hidden = view.state !== STATE.NO_MATCHES;
  if (bodyEl) bodyEl.hidden = false;

  syncLicenceMapLayer();
}

// The map point layer. Rebuilt only when the window / language / availability
// changes — NOT on a Lens drag, so ~k points never re-render while dragging.
function syncLicenceMapLayer() {
  if (!licenceRenderer) licenceRenderer = L.canvas({ pane: "licencePane", padding: 0.5, tolerance: licenceToleranceForZoom(map.getZoom()) });
  const on = isLicencesVisible();
  if (!on || licenceState !== "ready" || !licenceModel.index) {
    if (lastLicenceLayerKey !== null) {
      groups.licences.clearLayers();
      lastLicenceLayerKey = null;
    }
    return;
  }
  const key = `${licenceWindow ? `${licenceWindow.from}..${licenceWindow.to}` : "all"}|${shellLanguage()}`;
  if (key === lastLicenceLayerKey) return;
  lastLicenceLayerKey = key;
  groups.licences.clearLayers();

  const from = licenceWindow && licenceWindow.from;
  const to = licenceWindow && licenceWindow.to;
  for (const record of licenceModel.index.records) {
    if (!Number.isFinite(record.lat) || !Number.isFinite(record.lon)) continue;
    if (from && to && !(record.grant_date >= from && record.grant_date <= to)) continue;
    const marker = L.circleMarker([record.lat, record.lon], {
      pane: "licencePane",
      renderer: licenceRenderer,
      radius: 3.5,
      color: LICENCE_STROKE,
      weight: 1,
      opacity: 0.9,
      fillColor: LICENCE_STROKE,
      fillOpacity: 0.55,
    });
    marker.bindPopup(() => licencePopupHtml(record));
    marker.addTo(groups.licences);
  }
}

function licencePopupHtml(record) {
  const familyKey = {
    BUILDING_URBANISTIC_LICENCE_FAMILY: "lic.family.building",
    ACTIVITY_LICENCE_FAMILY: "lic.family.activity",
    TEMPORARY_ACTIVITY_FAMILY: "lic.family.temporary",
  }[record.family];
  const family = familyKey ? shellT(familyKey) : record.family;
  const granted = `${shellT("lic.popup.grantedOn")} ${planningDate(record.grant_date)}`;
  const notBuilt = shellT("lic.popup.notBuilt");
  // Official value (tipo) is carried verbatim; our labels localise around it.
  const tipo = record.tipo ? `<br><small>${escapeHtml(record.tipo)}</small>` : "";
  // Per-record provenance, kept distinct: current official callejero vs a
  // historical-only recovery (polygon-derived barrio). The address-text
  // disagreement flag is surfaced so an analyst can inspect it per record.
  const historical =
    record.resolution_provenance === "HISTORICAL_CALLEJERO" ||
    record.crosswalk_state === "NDP_FOUND_HISTORICAL_ONLY" ||
    record.barrio_provenance === "POLYGON_DERIVED_FROM_OFFICIAL_HISTORICAL_COORDINATE";
  const provenance = `<br><small>${escapeHtml(shellT(historical ? "lic.popup.historical" : "lic.popup.current"))}</small>`;
  const disagreement =
    record.address_text_agrees === false ? `<br><small>${escapeHtml(shellT("lic.popup.disagreement"))}</small>` : "";
  return `<b>${escapeHtml(family)}</b><br>${escapeHtml(granted)}${tipo}${provenance}${disagreement}<br><em>${escapeHtml(notBuilt)}</em>`;
}

function fetchAreaJson(url, version = AREA_ASSET_VERSION) {
  return fetch(`${url}?v=${version}`).then((response) => {
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
  });
}

const settledValue = (result) => (result.status === "fulfilled" ? result.value : null);

async function loadAreaContext() {
  let profileModule;
  let geographyModule;
  try {
    [profileModule, geographyModule] = await Promise.all([
      import(moduleUrl("area-profile.js", AREA_PROFILE_MODULE_VERSION)),
      import(moduleUrl("geography.js", AREA_PROFILE_MODULE_VERSION)),
    ]);
  } catch (error) {
    // Without the modules nothing administrative can be modelled at all. The
    // Lens itself is untouched and keeps working.
    geographyState = "unavailable";
    populationState = "unavailable";
    vutState = "unavailable";
    paroState = "unavailable";
    disableBoundaryControl();
    console.warn("area context modules unavailable", error);
    return;
  }

  areaModel.profile = profileModule;
  areaModel.geography = geographyModule;
  ({ AREA_STATE, RESIDENTS_STATE, AREA_COMPARISON, VUT_STATE, RATIO_STATE, PARO_STATE, PARO_REASON } = profileModule);
  updateAreaContext();

  // Settled, not all-or-nothing. A failure of the population request must not
  // cost the place: the geography is the dependency for resolving a barrio,
  // while the population is a value attached to a barrio already resolved.
  // Both are awaited together so the profile never flashes "unavailable" at a
  // request that is merely still in flight.
  // All five committed artifacts are fetched ONCE, here, and the indices built
  // from them are reused for the rest of the session: moving a Lens performs a
  // code lookup against an in-memory Map and never a fetch, and no
  // administrative aggregate is ever recomputed in the browser.
  const [geojson, population, vut, geoMeta, popMeta, vutMetaResult, paro, paroMetaResult] = await Promise.allSettled([
    fetchAreaJson("data/geography/madrid_admin.geojson"),
    fetchAreaJson("data/population/madrid_population.json"),
    fetchAreaJson("data/accommodation/madrid_vut_licences.json"),
    fetchAreaJson("data/geography/madrid_admin.meta.json"),
    fetchAreaJson("data/population/madrid_population.meta.json"),
    fetchAreaJson("data/accommodation/madrid_vut_licences.meta.json"),
    fetchAreaJson("data/socioeconomic/madrid_registered_unemployment.json"),
    fetchAreaJson("data/socioeconomic/madrid_registered_unemployment.meta.json"),
  ]);

  // A payload that parses but carries no administrative division is not a
  // usable geography: resolving against it would report every coordinate as
  // outside Madrid, which is worse than saying the geography is unavailable.
  const index = geojson.status === "fulfilled" ? geographyModule.createGeographyIndex(geojson.value) : null;
  const hasDivision = Boolean(index && index.counts.barrio && index.counts.district && index.counts.municipality);
  if (hasDivision) {
    geographyIndex = index;
    geographyState = "ready";
  } else {
    geographyState = "unavailable";
    disableBoundaryControl();
    console.warn(
      "administrative geography unavailable",
      geojson.reason || "the artifact carries no administrative division"
    );
  }

  // createPopulationIndex returns null for an unusable artifact, so an absent
  // denominator stays absent: it never becomes an empty index reporting zero.
  populationIndex = profileModule.createPopulationIndex(settledValue(population));
  populationState = populationIndex ? "ready" : "unavailable";
  if (populationState === "unavailable") {
    console.warn("residential population unavailable", population.reason);
  }

  // createVutIndex returns null for an unusable artifact, so a failed request or
  // a malformed commit leaves the licensed-VUT block explicitly unavailable. It
  // never becomes an empty index reporting zero licensed units everywhere,
  // which would be a confident wrong answer rather than a visible absence.
  vutIndex = profileModule.createVutIndex(settledValue(vut));
  vutState = vutIndex ? "ready" : "unavailable";
  if (vutState === "unavailable") {
    console.warn("licensed VUT context unavailable", vut.reason);
  }

  // createUnemploymentIndex returns null for an unusable artifact, so a failed
  // request or malformed commit leaves the block explicitly unavailable and never
  // a 0% rate for every barrio.
  unemploymentIndex = profileModule.createUnemploymentIndex(settledValue(paro));
  paroState = unemploymentIndex ? "ready" : "unavailable";
  if (paroState === "unavailable") {
    console.warn("registered unemployment context unavailable", paro.reason);
  }

  geographyMeta = settledValue(geoMeta);
  populationMeta = settledValue(popMeta);
  vutMeta = settledValue(vutMetaResult);
  unemploymentMeta = settledValue(paroMetaResult);

  if (geographyState === "ready") {
    renderAreaSourceDetails();
    setBoundaryMode(document.getElementById("boundarySelect").value);
  }

  lastAreaRenderKey = null;
  updateAreaContext();
  renderPlaceComponents(statsFor(active, true), activeAnalysisGeometry(active));
  renderCircleSummary();
  renderCompare(); // AOI readiness can change comparison eligibility.
  renderScopeRail();
  // Same for the official administrative universe.
  renderGeoSearch();
}

// ------------------------------------------------ Hospitality & Commercial
// One administrative barrio selector (value-driven fill suspended — see
// the hospitality fill-hold doc), one selected metric and one compact context
// card. This surface never receives a Lens coordinate or radius and never
// participates in A/B calculations; only canonical official IDs reach it.
const hospitalityModel = { module: null, i18n: null, index: null };
let hospitalityState = "loading"; // loading | ready | unavailable
let hospitalityVisible = false;
let hospitalityLayer = null;
let hospitalityRenderer = null;
let hospitalityMetric = "core_hospitality_premises_count";
let hospitalitySelectedBarrio = null;

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

function hospitalityT(key) {
  return hospitalityModel.i18n ? hospitalityModel.i18n.t(key) : key;
}

function hospitalityRecord() {
  if (!hospitalityModel.index) return null;
  if (hospitalitySelectedBarrio) {
    return hospitalityModel.index.barrio.get(hospitalitySelectedBarrio) || null;
  }
  return hospitalityModel.index.municipality.get("28079") || null;
}

function hospitalityPalette(name = activeBasemapName) {
  return {
    light: { stroke: "#4e3761", selected: "#15101a", opacity: 0.34 },
    satellite: { stroke: "#ffffff", selected: "#ffffff", opacity: 0.43 },
    dark: { stroke: "#ead8f5", selected: "#ffffff", opacity: 0.38 },
  }[stylePaletteName(name)] || { stroke: "#4e3761", selected: "#15101a", opacity: 0.34 };
}

const HOSPITALITY_CLASS_COLORS = ["#efe0f7", "#d9b5ec", "#bd86dc", "#9a55c2", "#6e2c98"];

function hospitalityFillBreaks() {
  const { module, index } = hospitalityModel;
  return module && index ? module.quantileCuts(index, hospitalityMetric) : null;
}

function hospitalityMetricOptionLabel(id) {
  const badge = hospitalityModel.module?.hasValueFill(id) ? "mapBadge" : "panelOnlyBadge";
  return `${hospitalityT(id)} · ${hospitalityT(badge)}`;
}

function hospitalityFeatureStyle(feature) {
  const module = hospitalityModel.module;
  const row = hospitalityModel.index?.barrio.get(String(feature?.properties?.official_id));
  const value = row?.indicators?.[hospitalityMetric];
  // Cartographic HOLD, lifted per indicator: fillClass is null unless the metric
  // is in FILL_INDICATOR_IDS, so no other value can reach a polygon fill.
  const cls = module?.fillClass(hospitalityMetric, value, hospitalityFillBreaks());
  const filled = cls != null;
  const smallBase = filled && module.isSmallBase(row);
  const palette = hospitalityPalette();
  const selected = String(feature?.properties?.official_id) === hospitalitySelectedBarrio;
  return {
    color: selected ? palette.selected : palette.stroke,
    weight: selected ? 2.6 : 0.8,
    opacity: selected ? 1 : 0.72,
    dashArray: smallBase && !selected ? "3 3" : null,
    fillColor: filled ? HOSPITALITY_CLASS_COLORS[cls] : "#8794a2",
    fillOpacity: filled ? Math.min(0.75, palette.opacity + 0.22) : 0,
    lineJoin: "round",
    className: selected ? "hospitality-barrio-selected" : "",
  };
}

function hospitalityTooltip(feature) {
  const module = hospitalityModel.module;
  const id = String(feature?.properties?.official_id || "");
  const row = hospitalityModel.index?.barrio.get(id);
  if (!row || !module) return hospitalityT("unavailable");
  const value = module.formatMetricValue(
    hospitalityMetric,
    row.indicators[hospitalityMetric],
    hospitalityModel.i18n.language
  );
  const unit = hospitalityT(module.metricUnitKey(hospitalityMetric));
  const base = module.hasValueFill(hospitalityMetric) && module.isSmallBase(row)
    ? `${escapeHtml(hospitalityT("smallBaseTooltip").replace("{n}", module.populatedTaxonomyBase(row)))}<br>`
    : "";
  return (
    `<b>${escapeHtml(row.official_name)}</b><br>` +
    base +
    `${escapeHtml(hospitalityT(hospitalityMetric))}<br>` +
    `<strong>${escapeHtml(value)}</strong> ${escapeHtml(unit)}<br>` +
    `${escapeHtml(hospitalityT("premisesReference"))} · ${escapeHtml(hospitalityT("hoverHint"))}`
  );
}

function rebuildHospitalityLayer() {
  if (hospitalityLayer && map.hasLayer(hospitalityLayer)) map.removeLayer(hospitalityLayer);
  hospitalityLayer = null;
  if (!hospitalityVisible || hospitalityState !== "ready" || !geographyIndex) return;
  if (!hospitalityRenderer) hospitalityRenderer = L.canvas({ pane: "hospitalityPane", padding: 0.3 });
  hospitalityLayer = L.geoJSON(
    { type: "FeatureCollection", features: geographyIndex.featuresByLevel("barrio") },
    {
      pane: "hospitalityPane",
      renderer: hospitalityRenderer,
      style: hospitalityFeatureStyle,
      onEachFeature(feature, layer) {
        layer.bindTooltip(() => hospitalityTooltip(feature), { sticky: true, direction: "top" });
        layer.on({
          mouseover() {
            layer.setStyle({ weight: 2, opacity: 1 });
          },
          mouseout() {
            layer.setStyle(hospitalityFeatureStyle(feature));
          },
          click(event) {
            L.DomEvent.stopPropagation(event);
            hospitalitySelectedBarrio = String(feature.properties.official_id);
            applyHospitalityStyles();
            renderHospitalityContext();
            k11ScheduleUrlCommit(); // ensure the selected barrio reaches the URL even without a lens move
          },
        });
      },
    }
  ).addTo(map);
}

function applyHospitalityStyles() {
  if (hospitalityLayer) hospitalityLayer.setStyle(hospitalityFeatureStyle);
  renderHospitalityScale();
}

hospitalityStyleController = applyHospitalityStyles;

function renderHospitalityScale() {
  const scale = document.getElementById("hospitalityScale");
  if (!scale || !hospitalityModel.index || !hospitalityModel.module) return;
  // Legend only for fill-enabled indicators: real class breaks, units and caveats.
  const breaks = hospitalityFillBreaks();
  scale.hidden = !breaks;
  if (!breaks) {
    scale.replaceChildren();
    delete scale.dataset.min;
    delete scale.dataset.max;
    scale.removeAttribute("aria-label");
    return;
  }
  const language = hospitalityModel.i18n.language;
  const fmt = (v) => hospitalityModel.module.formatMetricValue(hospitalityMetric, v, language);
  const domain = hospitalityModel.module.metricDomain(hospitalityModel.index, hospitalityMetric);
  const bounds = [domain.min, ...breaks, domain.max];
  const title = document.createElement("div");
  title.className = "hospitality-legend-title";
  title.textContent = hospitalityT("legendTitle");
  const list = document.createElement("ul");
  list.className = "hospitality-legend-list";
  HOSPITALITY_CLASS_COLORS.forEach((color, k) => {
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "hospitality-legend-swatch";
    swatch.style.background = color;
    item.append(swatch, `${fmt(bounds[k])} – ${k < HOSPITALITY_CLASS_COLORS.length - 1 ? "<" : ""}${fmt(bounds[k + 1])}`);
    list.append(item);
  });
  const note = document.createElement("p");
  note.className = "hospitality-legend-note";
  note.textContent = `${hospitalityT("smallBase")} — ${hospitalityT("smallBaseNote")}. ${hospitalityT("legendNote")}`;
  scale.replaceChildren(title, list, note);
  scale.dataset.min = hospitalityModel.module.formatMetricValue(hospitalityMetric, domain?.min, language) || "—";
  scale.dataset.max = hospitalityModel.module.formatMetricValue(hospitalityMetric, domain?.max, language) || "—";
  scale.setAttribute(
    "aria-label",
    `${hospitalityT(hospitalityMetric)}: ${scale.dataset.min} – ${scale.dataset.max}`
  );
}

function applyHospitalityCopy() {
  const module = hospitalityModel.module;
  if (!module || !hospitalityModel.i18n) return;
  setText("hospitalityLayerName", hospitalityT("layerName"));
  setText("hospitalityMetricLabel", hospitalityT("metricLabel"));
  setText("hospitalityContextHeading", hospitalityT("contextHeading"));
  setText("hospitalityContextScope", hospitalityT("contextScope"));
  setText("hospitalityAreaLabel", hospitalityT("area"));
  setText("hospitalitySelectedMetricLabel", hospitalityT("metricLabel"));
  setText("hospitalityReferenceLabel", hospitalityT("reference"));
  setText("hospitalitySourceLabel", hospitalityT("source"));
  setText("hospitalityPopulationLabel", hospitalityT("population"));
  setText("hospitalitySelectorHint", hospitalityT("selectorHint"));
  setText("hospitalityFillHold", hospitalityT("fillHold"));
  const fillHold = document.getElementById("hospitalityFillHold");
  if (fillHold) fillHold.hidden = module.hasValueFill(hospitalityMetric);
  setText("hospitalityMethodologyLink", hospitalityT("methodologyLink"));
  const toggle = document.getElementById("hospitalityToggle");
  toggle.setAttribute("aria-label", hospitalityT("layerToggle"));
  const select = document.getElementById("hospitalityMetricSelect");
  for (const option of select.options) option.textContent = hospitalityMetricOptionLabel(option.value);
  setText("hospitalityMetricSelectValue", hospitalityMetricOptionLabel(hospitalityMetric));
  renderHospitalityScale();
  rebuildHospitalityLayer();
  renderHospitalityContext();
}

function renderHospitalityContext() {
  const host = document.getElementById("hospitalityContext");
  if (!host) return;
  // K11 (#73): reset here; set below when a value renders.
  if (typeof k11 !== "undefined") k11.placeHospitality = null;
  host.hidden = !hospitalityVisible;
  if (!hospitalityVisible) return;

  const module = hospitalityModel.module;
  const state = document.getElementById("hospitalityState");
  if (hospitalityState !== "ready" || !module || !hospitalityModel.index) {
    setText("hospitalityAreaName", hospitalityT("municipality"));
    setText("hospitalitySelectedMetric", hospitalityT(hospitalityMetric));
    setText("hospitalityValue", "—");
    setText("hospitalityUnit", "");
    setText("hospitalityInterpretation", "");
    setText("hospitalityReference", "");
    setText("hospitalitySource", "");
    state.textContent = hospitalityT("unavailable");
    return;
  }

  const record = hospitalityRecord();
  const value = record?.indicators?.[hospitalityMetric];
  const conditional = hospitalityMetric === module.CONDITIONAL_INDICATOR_ID;
  const conditionalMetadata = hospitalityModel.index.artifact.metadata.conditional_indicator;
  const conditionalReady =
    !conditional ||
    (conditionalMetadata?.premises_period === "Sep 2026" &&
      conditionalMetadata?.population_date === "2026-01-01" &&
      conditionalMetadata?.denominator_type &&
      conditionalMetadata?.interpretation_ceiling);

  setText(
    "hospitalityAreaName",
    hospitalitySelectedBarrio ? record?.official_name : hospitalityT("municipality")
  );
  setText("hospitalitySelectedMetric", hospitalityT(hospitalityMetric));
  setText(
    "hospitalityValue",
    conditionalReady
      ? module.formatMetricValue(hospitalityMetric, value, hospitalityModel.i18n.language)
      : "—"
  );
  const hospitalityUnitText = conditionalReady ? hospitalityT(module.metricUnitKey(hospitalityMetric)) : "";
  const hospitalityDisplay = conditionalReady && Number.isFinite(value)
    ? module.formatMetricValue(hospitalityMetric, value, hospitalityModel.i18n.language)
    : null;
  setText("hospitalityUnit", hospitalityUnitText);
  // K11 (#73): capture the selected hospitality indicator exactly as displayed —
  // its value, its formatted display string and its actual unit (not null), and
  // the scope the selection implies (barrio when one is picked, else municipality).
  if (typeof k11 !== "undefined") {
    k11.placeHospitality = {
      metric: hospitalityMetric,
      value: conditionalReady && Number.isFinite(value) ? value : null,
      display: hospitalityDisplay,
      unit: hospitalityUnitText || null,
      scope: hospitalitySelectedBarrio ? "OFFICIAL_BARRIO" : "MUNICIPALITY",
    };
  }
  setText("hospitalityReference", hospitalityT("premisesReference"));
  setText("hospitalitySource", hospitalityT("sourceLabel"));
  setText("hospitalityInterpretation", hospitalityT(module.interpretationKey(hospitalityMetric)));
  const populationRow = document.getElementById("hospitalityPopulationRow");
  const dualDate = document.getElementById("hospitalityDualDate");
  populationRow.hidden = !conditional;
  dualDate.hidden = !conditional;
  setText("hospitalityPopulation", conditional ? hospitalityT("populationReference") : "");
  setText("hospitalityDualDate", conditional ? hospitalityT("dualDate") : "");
  state.textContent = conditionalReady
    ? hospitalitySelectedBarrio
      ? ""
      : hospitalityT("municipalityHint")
    : hospitalityT("unavailable");
  document.getElementById("hospitalityClearSelection").hidden = !hospitalitySelectedBarrio;
}

function syncHospitalityUi(on) {
  hospitalityVisible = Boolean(on);
  const toggle = document.getElementById("hospitalityToggle");
  const controls = document.getElementById("hospitalityControls");
  toggle.checked = hospitalityVisible;
  toggle.setAttribute("aria-checked", String(hospitalityVisible));
  controls.hidden = !hospitalityVisible;
  rebuildHospitalityLayer();
  renderHospitalityContext();
  if (hospitalityVisible) openPlaceDetail();
  renderScopeRail();
}

function setHospitalityVisible(on) {
  syncHospitalityUi(on);
}

async function loadHospitalityContext() {
  try {
    const [module, i18nModule, artifact] = await Promise.all([
      import(moduleUrl("hospitality-context.js")),
      import(moduleUrl("i18n.js")),
      fetchAreaJson("data/hospitality-commercial-context.json"),
    ]);
    hospitalityModel.module = module;
    hospitalityModel.i18n = i18nModule.createI18n(
      module.HOSPITALITY_DICTIONARIES,
      document.getElementById("languageSelect").value
    );
    hospitalityMetric = module.DEFAULT_INDICATOR_ID;
    hospitalityModel.index = module.createHospitalityIndex(artifact);
    hospitalityState = hospitalityModel.index && geographyState === "ready" ? "ready" : "unavailable";

    const select = document.getElementById("hospitalityMetricSelect");
    select.replaceChildren(
      ...module.APPROVED_INDICATOR_IDS.map((id) => {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = hospitalityMetricOptionLabel(id);
        option.selected = id === hospitalityMetric;
        return option;
      })
    );
    select.disabled = hospitalityState !== "ready";
    applyHospitalityCopy();
    renderHospitalityScale();
    if (hospitalityState !== "ready") {
      console.warn("hospitality context unavailable: artifact or canonical geography failed validation");
    }
    // K11 (#73): once hospitality is ready, restore a shared metric/barrio (if the
    // restore link carried one). Guarded + one-shot; a manual enable is unaffected.
    if (typeof k11ApplyHospitalityRestore === "function") k11ApplyHospitalityRestore();
  } catch (error) {
    hospitalityState = "unavailable";
    document.getElementById("hospitalityMetricSelect").disabled = true;
    console.warn("hospitality context unavailable", error);
    renderHospitalityContext();
  }
}

// ---------------------------------------------------------------------------
// DESTINATION CONTEXT
//
// The citywide surface, and the only part of this panel that is NOT about the
// Lens. It renders ONCE, from loadDestinationContext, and is never called from
// refresh(), from updateAreaContext(), or from any lens/marker/radius handler.
// That is the whole mechanism by which dragging a Lens cannot change these
// numbers: there is no code path from a lens event to this renderer, and the
// pure model in js/destination-context.js has no parameter that could carry a
// position even if one were added by mistake.
//
// It also fails ON ITS OWN. Its module, artifact and sidecar are loaded in a
// separate function from the area context, with their own state variable, so a
// Destination Context failure costs the Destination Context block and nothing
// else: the Area Profile, the resident figure, licensed VUT, the Lens metrics
// and HATI all stand.
const destinationModel = { module: null, index: null, meta: null };
let destinationState = "loading"; // loading | ready | unavailable
const originModel = { module: null, index: null, i18n: null, dynamics: null, dynamicsI18n: null };
let originMonth = null;
// The origin map joins the highest published origins to separately sourced municipality
// reference points (declared in the source registry). It is a separate, optional layer:
// if its module or points fail to load, the chart, table and
// dynamics above are unaffected and the map simply stays hidden.
const originMap = { module: null, i18n: null, pointIndex: null, leaflet: null, layer: null, bounds: null, limit: 10 };

function renderDestinationContext() {
  const section = document.getElementById("destinationContext");
  const module = destinationModel.module;
  if (!section || !module) return;

  const model = module.buildDestinationContext({
    index: destinationModel.index,
    state:
      destinationState === "ready"
        ? module.DESTINATION_STATE.AVAILABLE
        : destinationState === "loading"
          ? module.DESTINATION_STATE.LOADING
          : module.DESTINATION_STATE.UNAVAILABLE,
  });

  section.hidden = false;
  section.dataset.state = model.state;

  const available = model.state === module.DESTINATION_STATE.AVAILABLE;
  // K11 (#73): capture the destination-context metric values exactly as the card
  // renders them, for the CITY export transcript (read only when mode is CITY).
  if (typeof k11 !== "undefined") {
    k11.cityDestination = available
      ? Object.freeze({ metrics: model.metrics, period: model.period, hotelCaveat: model.hotelCaveat })
      : null;
  }
  // The card shows the short name and keeps "whole municipality" beside it in
  // the section head; the accessible name carries the qualified form, and the
  // full source geography (the publisher's own term plus the code) is stated in
  // the source disclosure. Nothing is hidden, and the card stays uncluttered.
  const place = document.getElementById("destinationPlace");
  setText("destinationPlace", model.geography.municipalityName);
  if (place) {
    if (available && model.geography.label) place.setAttribute("aria-label", model.geography.label);
    else place.removeAttribute("aria-label");
  }
  setText("destinationScopeHint", available ? "whole municipality" : "");
  setText("destinationPeriod", available ? model.period.label : "—");

  const provisional = document.getElementById("destinationProvisional");
  if (provisional) provisional.hidden = !(available && model.period.provisional);

  const metricsHost = document.getElementById("destinationMetrics");
  if (metricsHost) {
    metricsHost.innerHTML = available
      ? model.metrics.map((metric) => destinationMetricMarkup(module, metric)).join("")
      : "";
  }

  const composition = document.getElementById("destinationComposition");
  if (composition) {
    composition.innerHTML = available ? destinationCompositionMarkup(module, model.composition) : "";
  }

  setText("destinationState", destinationStateLine(module, model, available));
  setText("destinationCeiling", model.hotelCaveat);
  renderDestinationSourceDetails(model);
}

// One metric card: the figure, the exact count under it, the comparison, and a
// sparkline. The comparison sentence comes from the model rather than being
// composed here, so the wording cannot drift from the state that produced it.
function destinationMetricMarkup(module, metric) {
  const value = metric.value === null
    ? `<div class="destination-metric-value abstain">Unavailable</div>`
    : `<div class="destination-metric-value">${metric.display}</div>` +
      `<div class="destination-metric-exact">${metric.exactDisplay} ${metric.unit}</div>`;

  return (
    `<div class="destination-metric" data-metric="${metric.key}">` +
    `<div class="destination-metric-head">${metric.label}</div>` +
    value +
    `<div class="destination-metric-change">${module.comparisonSentence(metric.comparison)}</div>` +
    destinationSparkline(module, metric) +
    `</div>`
  );
}

// A deliberately small inline SVG rather than a charting dependency: this is one
// polyline in a vanilla app. It draws only PUBLISHED points and breaks the line
// where the source published nothing, so the two months the publisher withheld
// in 2020 are a visible gap rather than a straight line asserting demand that
// was never measured. Neutral stroke, no fill, no axis, no colour semantics.
function destinationSparkline(module, metric) {
  const trend = metric.trend;
  if (!trend || trend.points.length < 2) return "";
  const values = trend.points.map((p) => p.value).filter((v) => Number.isFinite(v));
  if (values.length < 2) return "";

  const width = 100;
  const height = 26;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = trend.points.length > 1 ? width / (trend.points.length - 1) : 0;

  // Each contiguous run of published points becomes its own path.
  const runs = [];
  let current = [];
  trend.points.forEach((point, i) => {
    if (!Number.isFinite(point.value)) {
      if (current.length) runs.push(current);
      current = [];
      return;
    }
    const x = i * step;
    const y = height - 2 - ((point.value - min) / span) * (height - 4);
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  if (current.length) runs.push(current);

  const paths = runs
    .filter((run) => run.length > 1)
    .map((run) => `<polyline class="destination-spark-line" points="${run.join(" ")}"/>`)
    .join("");
  const lastRun = runs[runs.length - 1];
  const lastPoint = lastRun && lastRun.length ? lastRun[lastRun.length - 1].split(",") : null;
  const dot = lastPoint
    ? `<circle class="destination-spark-dot" cx="${lastPoint[0]}" cy="${lastPoint[1]}" r="1.7"/>`
    : "";

  // The graphic is meaningless to a screen reader without this, so the shape is
  // described in words rather than left as decoration.
  const summary = module.trendSummary(trend, metric.label);
  return (
    `<svg class="destination-spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" ` +
    `role="img" aria-label="${summary}">${paths}${dot}</svg>`
  );
}

function destinationCompositionMarkup(module, composition) {
  if (!composition || composition.state !== module.COMPARISON_STATE.AVAILABLE) return "";
  // The source's own words. "Residents in Spain" is a place of residence, not a
  // nationality and not a "domestic tourist", and the label never says otherwise.
  return (
    `<div>Travellers by residence · ` +
    `Residents in Spain ${composition.spain.shareDisplay} · ` +
    `Residents abroad ${composition.abroad.shareDisplay}</div>` +
    `<div class="destination-compbar" role="img" aria-label="Of travellers in this month, ` +
    `${composition.spain.shareDisplay} were residents in Spain (${composition.spain.display}) and ` +
    `${composition.abroad.shareDisplay} were residents abroad (${composition.abroad.display}).">` +
    `<i class="spain" style="width:${composition.spain.share}%"></i>` +
    `<i class="abroad" style="width:${composition.abroad.share}%"></i>` +
    `</div>`
  );
}

function destinationStateLine(module, model, available) {
  if (!available) {
    if (destinationState === "loading") return "Reading the hotel-demand series.";
    return "Destination context unavailable in this session.";
  }
  return [model.scopeCaveat, model.provisionalCaveat].filter(Boolean).join(" ");
}

function renderDestinationSourceDetails(model) {
  const host = document.getElementById("destinationSourceDetails");
  const toggle = document.getElementById("destinationSourceToggle");
  const module = destinationModel.module;
  if (!host || !toggle || !module) return;

  const lines = destinationModel.meta
    ? module.buildDestinationProvenanceLines({ meta: destinationModel.meta, model })
    : [];
  host.innerHTML = lines.map((line) => `<span data-provenance-line>${line}</span>`).join("");
  toggle.hidden = lines.length === 0;
}

async function loadDestinationContext() {
  let module;
  try {
    module = await import(moduleUrl("destination-context.js"));
  } catch (error) {
    destinationState = "unavailable";
    console.warn("destination context module unavailable", error);
    return;
  }
  destinationModel.module = module;
  renderDestinationContext();

  const [series, meta] = await Promise.allSettled([
    fetchAreaJson("data/destination/madrid_hotel_demand.json"),
    fetchAreaJson("data/destination/madrid_hotel_demand.meta.json"),
  ]);

  // createDestinationIndex returns null for an unusable artifact, so a failed
  // request or a malformed commit leaves the block explicitly unavailable. It
  // never becomes an empty index reporting zero travellers, which would be a
  // confident wrong answer rather than a visible absence.
  destinationModel.index = module.createDestinationIndex(settledValue(series));
  destinationState = destinationModel.index ? "ready" : "unavailable";
  if (destinationState === "unavailable") {
    console.warn("destination context unavailable", series.reason);
  }
  destinationModel.meta = settledValue(meta);
  renderDestinationContext();
}

// Domestic origins are a sibling statistical operation inside Destination
// Context. This loader is deliberately separate from Lens and area context;
// changing a position, radius, barrio or compare mode cannot call it.
function originT(key) { return originModel.i18n?.t(key) || key; }
function dynamicsT(key, values = {}) { return (originModel.dynamicsI18n?.t(key) || key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? ""); }
function dynamicsCount(value) { return Number.isInteger(value) ? value.toLocaleString(document.documentElement.lang || "en-GB") : "—"; }
function dynamicsIdentity(row) { return `${escapeHtml(row.origin_municipality_name)} <span class="muted">${row.origin_municipality_code}</span>`; }
function dynamicsChange(row) {
  if (!Number.isFinite(row.absoluteChange) || !Number.isFinite(row.percentChange)) return "—";
  const count = `${row.absoluteChange > 0 ? "+" : ""}${dynamicsCount(row.absoluteChange)}`;
  const percent = `${row.percentChange > 0 ? "+" : ""}${row.percentChange.toFixed(1)}%`;
  return `${count} · ${percent}`;
}
function dynamicsStateLine(module, model) {
  if (model.state === module.DYNAMICS_STATE.UNAVAILABLE) return dynamicsT("unavailable");
  if (model.state === module.DYNAMICS_STATE.MONTH_UNAVAILABLE) return dynamicsT("monthUnavailable");
  if (model.state === module.DYNAMICS_STATE.NO_ADJACENT_PRIOR_MONTH) return dynamicsT("noPrior");
  if (model.state === module.DYNAMICS_STATE.CURRENT_MONTH_EMPTY) return dynamicsT("emptyCurrent");
  if (model.state === module.DYNAMICS_STATE.NO_SHARED_ORIGINS) return dynamicsT("noShared");
  return "";
}
function renderDomesticOriginDynamics() {
  const module = originModel.dynamics;
  if (!module || !originModel.dynamicsI18n) return;
  const model = module.compareDomesticOriginMonths(originModel.index, originMonth);
  const ready = Boolean(model.summary);
  // K11 (#73): capture the SAME frozen month-over-month model the panel renders —
  // the summary counts AND the displayed shared-origin rows (previous/current
  // tourist counts with the model's own absolute and percent change). One
  // computation (line above), reused; the export never recompares the months.
  if (typeof k11 !== "undefined") {
    k11.cityDynamics = ready ? {
      summary: model.summary,
      shared: model.shared,
      newlyPresent: model.newlyPresent,
      noLongerPresent: model.noLongerPresent,
      currentMonth: model.currentMonth,
      previousMonth: model.previousMonth,
    } : null;
  }
  setText("domesticOriginDynamicsHeading", dynamicsT("heading"));
  setText("domesticOriginDynamicsRelationship", model.currentMonth && model.previousMonth ? dynamicsT("relationship", { current: model.currentMonth, previous: model.previousMonth }) : "");
  const summary = document.getElementById("domesticOriginDynamicsSummary");
  if (summary) summary.innerHTML = ready ? [
    ["currentPublished", model.summary.currentPublishedOrigins], ["previousPublished", model.summary.previousPublishedOrigins], ["shared", model.summary.sharedOrigins], ["newlyPresent", model.summary.newlyPresentOrigins], ["noLongerPresent", model.summary.noLongerPresentOrigins],
  ].map(([label, value]) => `<div><span>${dynamicsT(label)}</span><b>${dynamicsCount(value)}</b></div>`).join("") : "";
  setText("domesticOriginDynamicsSharedHeading", dynamicsT("sharedHeading"));
  setText("domesticOriginDynamicsOrigin", dynamicsT("origin")); setText("domesticOriginDynamicsPrevious", dynamicsT("previous")); setText("domesticOriginDynamicsCurrent", dynamicsT("current")); setText("domesticOriginDynamicsChange", dynamicsT("observedChange"));
  const sharedRows = document.getElementById("domesticOriginDynamicsSharedRows");
  if (sharedRows) sharedRows.innerHTML = model.shared.map((row) => `<tr><td>${dynamicsIdentity(row)}</td><td>${dynamicsCount(row.previousCount)}</td><td>${dynamicsCount(row.currentCount)}</td><td>${dynamicsChange(row)}</td></tr>`).join("");
  const shared = document.getElementById("domesticOriginDynamicsShared"); if (shared) shared.hidden = !ready || model.shared.length === 0;
  setText("domesticOriginDynamicsNewlyPresent", `${dynamicsT("newlyPresent")} (${dynamicsCount(model.newlyPresent.length)})`);
  setText("domesticOriginDynamicsNoLongerPresent", `${dynamicsT("noLongerPresent")} (${dynamicsCount(model.noLongerPresent.length)})`);
  setText("domesticOriginDynamicsNewlyOrigin", dynamicsT("origin")); setText("domesticOriginDynamicsNoLongerOrigin", dynamicsT("origin")); setText("domesticOriginDynamicsCurrentPublished", dynamicsT("currentPublishedCount")); setText("domesticOriginDynamicsPreviousPublished", dynamicsT("previousPublishedCount"));
  const newlyRows = document.getElementById("domesticOriginDynamicsNewlyRows"); if (newlyRows) newlyRows.innerHTML = model.newlyPresent.map((row) => `<tr><td>${dynamicsIdentity(row)}</td><td>${dynamicsCount(row.currentCount)}</td></tr>`).join("");
  const noLongerRows = document.getElementById("domesticOriginDynamicsNoLongerRows"); if (noLongerRows) noLongerRows.innerHTML = model.noLongerPresent.map((row) => `<tr><td>${dynamicsIdentity(row)}</td><td>${dynamicsCount(row.previousCount)}</td></tr>`).join("");
  const transitions = document.getElementById("domesticOriginDynamicsTransitions"); if (transitions) transitions.hidden = !ready;
  setText("domesticOriginDynamicsState", dynamicsStateLine(module, model)); setText("domesticOriginDynamicsDisclosure", dynamicsT("disclosure"));
}
function renderDomesticOriginChart(top) {
  const figure = document.getElementById("domesticOriginsChart"), list = document.getElementById("domesticOriginsBars");
  if (!figure || !list) return;
  figure.hidden = top.bars.length === 0;
  list.innerHTML = top.bars.map((bar) => `<li data-origin="${bar.code}" data-count="${bar.count}"><span class="dob-name">${escapeHtml(bar.name)} <span class="muted">${bar.code}</span></span><b class="dob-value">${bar.countDisplay}</b><span class="dob-track" aria-hidden="true"><i style="width:${bar.widthPercent}%"></i></span></li>`).join("");
  if (!top.bars.length) { for (const id of ["domesticOriginsChartTitle", "domesticOriginsChartCount", "domesticOriginsChartScale"]) setText(id, ""); return; }
  const fill = (key) => originT(key).replace(/\{(\w+)\}/g, (_, name) => ({ month: top.month, shown: top.shown.toLocaleString("en-GB"), total: top.total.toLocaleString("en-GB") })[name] ?? "");
  setText("domesticOriginsChartTitle", fill("chartTitle")); setText("domesticOriginsChartCount", fill("chartCount")); setText("domesticOriginsChartScale", fill("chartScale"));
}
function mapT(key, values = {}) { return (originMap.i18n?.t(key) || key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? ""); }
function ensureOriginLeaflet() {
  const canvas = document.getElementById("domesticOriginsMapCanvas");
  if (!canvas || typeof L === "undefined") return null;
  if (!originMap.leaflet) {
    // Wheel zoom stays off so scrolling the panel never gets captured by the map.
    const leaflet = L.map(canvas, { zoomControl: true, preferCanvas: true, scrollWheelZoom: false }).setView([40.2, -3.7], 5);
    leaflet.attributionControl.setPrefix(false);
    createOsmBasemap().addTo(leaflet);
    originMap.layer = L.layerGroup().addTo(leaflet);
    // The panel may be hidden (another mode) when this renders; fit again once it has a size.
    if (typeof ResizeObserver === "function") new ResizeObserver(() => { leaflet.invalidateSize(); if (originMap.bounds) leaflet.fitBounds(originMap.bounds, { padding: [28, 28], maxZoom: 7 }); }).observe(canvas);
    originMap.leaflet = leaflet;
  }
  return originMap.leaflet;
}
function renderDomesticOriginMap(model) {
  const figure = document.getElementById("domesticOriginsMap");
  if (!figure) return;
  const mapModule = originMap.module;
  const mapModel = mapModule ? mapModule.buildDomesticOriginMapModel({ model, pointIndex: originMap.pointIndex, limit: originMap.limit }) : null;
  const ready = Boolean(mapModel) && mapModel.state === mapModule.MAP_STATE.AVAILABLE;
  figure.hidden = !ready;
  if (!ready) { originMap.bounds = null; originMap.layer?.clearLayers(); return; }
  setText("domesticOriginsMapTitle", mapT("mapTitle", { month: mapModel.month }));
  setText("domesticOriginsMapCount", mapT("mapCount", { placed: mapModel.points.length.toLocaleString("en-GB"), shown: mapModel.shown.toLocaleString("en-GB") }));
  setText("domesticOriginsMapScale", mapT("mapScale"));
  const credit = document.getElementById("domesticOriginsMapAttribution");
  if (credit) {
    const creditLink = (href, text) => { const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = text; return a; };
    credit.replaceChildren(`${mapT("attribution")} `, creditLink(mapModule.MAP_CREDIT_URLS.site, mapT("attributionSite")), " · ", creditLink(mapModule.MAP_CREDIT_URLS.record, mapT("attributionRecord", { edition: mapModel.edition })));
  }
  setText("domesticOriginsMapLimitLabel", mapT("limitLabel"));
  const select = document.getElementById("domesticOriginsMapLimit");
  if (select) { select.innerHTML = mapModule.MAP_LIMITS.map((n) => `<option value="${n}">${mapT("limitOption", { n })}</option>`).join(""); select.value = String(originMap.limit); }
  const unplaced = document.getElementById("domesticOriginsMapUnplaced");
  if (unplaced) { unplaced.hidden = mapModel.unplaced.length === 0; unplaced.textContent = mapModel.unplaced.length ? mapT("unplaced", { list: mapModel.unplaced.map((u) => `${u.name} (${u.code})`).join(", ") }) : ""; }
  document.getElementById("domesticOriginsMapCanvas")?.setAttribute("aria-label", mapT("mapAria", { shown: mapModel.shown, month: mapModel.month }));
  const leaflet = ensureOriginLeaflet();
  if (!leaflet) return;
  originMap.layer.clearLayers();
  // Largest first so smaller circles are drawn on top and stay hoverable.
  for (const p of mapModel.points) {
    L.circleMarker([p.lat, p.lon], { radius: p.radiusPx, weight: 1.5, color: "#0b3d5c", fillColor: "#2f8fd1", fillOpacity: 0.55 })
      .bindTooltip(`${p.position}. ${p.name} (${p.code}) — ${p.countDisplay}`).addTo(originMap.layer);
  }
  const d = mapModel.destination;
  L.circleMarker([d.lat, d.lon], { radius: 5, weight: 2, color: "#111111", fillColor: "#ffffff", fillOpacity: 1 }).bindTooltip(mapT("destination")).addTo(originMap.layer);
  originMap.bounds = L.latLngBounds([...mapModel.points.map((p) => [p.lat, p.lon]), [d.lat, d.lon]]);
  leaflet.invalidateSize();
  leaflet.fitBounds(originMap.bounds, { padding: [28, 28], maxZoom: 7 });
}
function renderDomesticOrigins() {
  const host = document.getElementById("domesticOrigins");
  if (!host || !originModel.module || !originModel.i18n) return;
  const module = originModel.module;
  const model = module.buildDomesticOriginContext({ index: originModel.index, month: originMonth });
  // K11 (#73): capture the domestic-origin rows exactly as rendered, for the CITY
  // export transcript (read only when mode is CITY).
  if (typeof k11 !== "undefined") {
    k11.cityOrigins = model.state === module.ORIGIN_STATE.AVAILABLE
      ? Object.freeze({ month: model.month, origins: model.origins, scopeCaveat: module.ORIGIN_SCOPE_CAVEAT })
      : null;
  }
  host.hidden = false;
  setText("domesticOriginsHeading", originT("heading")); setText("domesticOriginsOfficial", originT("official"));
  setText("domesticOriginsMonthLabel", originT("month")); setText("domesticOriginsScope", originT("municipality")); setText("domesticOriginsUniverse", originT("universe"));
  setText("domesticOriginsOrigin", originT("origin")); setText("domesticOriginsTourists", originT("tourists"));
  const select = document.getElementById("domesticOriginsMonth");
  if (select) { select.innerHTML = (model.availableMonths || []).slice().reverse().map((month) => `<option value="${month}">${month}</option>`).join(""); select.value = model.month || ""; select.disabled = model.state === module.ORIGIN_STATE.UNAVAILABLE; }
  renderDomesticOriginChart(module.buildDomesticOriginRanking(model));
  renderDomesticOriginMap(model);
  const rows = document.getElementById("domesticOriginsRows");
  if (rows) rows.innerHTML = model.origins.map((row) => `<tr><td>${escapeHtml(row.origin_municipality_name)} <span class="muted">${row.origin_municipality_code}</span></td><td>${row.countDisplay}</td></tr>`).join("");
  setText("domesticOriginsState", model.state === module.ORIGIN_STATE.UNAVAILABLE ? originT("unavailable") : model.state === module.ORIGIN_STATE.MONTH_UNAVAILABLE ? originT("periodUnavailable") : module.ORIGIN_SCOPE_CAVEAT);
  setText("domesticOriginsCaveat", originT("caveat"));
  renderDomesticOriginDynamics();
}
async function loadDomesticOrigins() {
  try {
    const [module, dynamicsModule, i18nModule, artifact, mapModule, pointsArtifact] = await Promise.all([import(moduleUrl("domestic-origin-context.js", ORIGIN_CONTEXT_MODULE_VERSION)), import(moduleUrl("domestic-origin-dynamics.js")), import(moduleUrl("i18n.js")), fetchAreaJson("data/destination/madrid_domestic_origins.json"), import(moduleUrl("domestic-origin-map.js")).catch(() => null), fetchAreaJson("data/geography/spain_municipality_points.json").catch(() => null)]);
    originMap.module = mapModule; originMap.pointIndex = mapModule && pointsArtifact ? mapModule.createMunicipalityPointIndex(pointsArtifact) : null; originMap.i18n = mapModule ? i18nModule.createI18n(mapModule.MAP_DICTIONARIES, document.getElementById("languageSelect").value) : null;
    originModel.module = module; originModel.dynamics = dynamicsModule; originModel.i18n = i18nModule.createI18n(module.ORIGIN_DICTIONARIES, document.getElementById("languageSelect").value); originModel.dynamicsI18n = i18nModule.createI18n(dynamicsModule.DYNAMICS_DICTIONARIES, document.getElementById("languageSelect").value); originModel.index = module.createDomesticOriginIndex(artifact); originMonth = originModel.index?.latest || null; renderDomesticOrigins();
  } catch (error) { console.warn("domestic origin context unavailable", error); if (originModel.module) renderDomesticOrigins(); }
}

function shadeMarkersOutsideActiveLens() {
  // Inside/outside is the SAME exact predicate the statistics use, so what the
  // map shows solid can never disagree with what the panel counted.
  //
  // HOT PATH. This runs over every marker in every group on every refresh, and
  // refresh() runs continuously during a lens drag. The circular case is
  // specialised to exactly the comparison it used before — a haversine against a
  // captured centre and radius — so the common path costs no more than it did;
  // the polygon case goes through the shared predicate.
  const geometry = activeAnalysisGeometry(active);
  const isCircle = geometry.kind === ANALYSIS_GEOMETRY.CIRCLE;
  const centre = isCircle ? geometry.center : null;
  const radiusM = isCircle ? geometry.radiusM : 0;
  const contains = isCircle
    ? (point) => haversineMeters(centre, point) <= radiusM
    : (point) => geometryContainsPoint(geometry, point);
  Object.values(groups).forEach((g) =>
    g.eachLayer((m) => {
      if (!m._p) return;
      const inside = contains(m._p);

      if (m._cluster && typeof m.setOpacity === "function") {
        // Outside/inside remains a structural distinction (dashed/solid), not
        // a low-contrast fade or a colour-only state. The reduced opacity stays
        // high enough for the cluster count to meet AA against the map chrome.
        m.setOpacity(inside ? 1 : 0.72);
        m.getElement()?.classList.toggle("outside-lens", !inside);
        return;
      }

      if (typeof m.setStyle !== "function") return;
      const base = m._p.type === "bike" ? 0.72 : 0.86;
      m.setStyle({ opacity: inside ? 1 : 0.2, fillOpacity: inside ? base : 0.1, weight: inside ? MARKER_OUTLINE_WEIGHT : 0.7 });
    })
  );
}

// Renders one of the count metrics (tourism POIs, stays, mobility), honoring
// the "unavailable" and "snapshot" states so a partial or missing layer is
// never presented as if it were a complete, verified count.
function renderCountMetric({ valueId, footId, value, status, liveFoot, publishedFoot, snapshotFoot, unavailableFoot, withheldFoot = null, note = "" }) {
  const v = document.getElementById(valueId);
  const f = document.getElementById(footId);
  v.title = note;
  f.title = note;
  if (status === "unavailable") {
    // A geographic query boundary cannot withhold data that the source did not
    // provide. Keep source availability ahead of the independent geography test.
    v.textContent = "No data";
    v.className = "metric-value abstain";
    f.textContent = unavailableFoot;
  } else if (withheldFoot) {
    // Geographically withheld: the source IS available, but this Lens extends
    // beyond the area it was extracted for. Not "No data", and never a number.
    v.textContent = "Withheld";
    v.className = "metric-value abstain";
    f.textContent = withheldFoot;
  } else {
    v.textContent = value;
    v.className = "metric-value";
    f.textContent =
      status === "snapshot" ? snapshotFoot : status === "published" ? publishedFoot : liveFoot;
  }
}

// Short, plain explanation shown on the Mobility card when the combined count is
// withheld, and the disclosure for a count that is shown. ES strings live in
// js/legacy-copy.js; the comparison panel and Bridge use the "reason" dictionaries.
function mobilityWithheldFoot(extractionState) {
  return shellT(extractionState === LensExtractionBounds.STATE.UNKNOWN
    ? "mobility.extractionUnknown"
    : "mobility.extractionOutside");
}
// The accommodation card's own coverage statement, built from what the loaded
// artefact states and never from the deployment date. Two dates are involved and
// they are not the same thing: the callejero edition the addresses come from,
// and the day the register was retrieved — the register's publisher declares no
// edition date of its own, so that is as far as the date evidence goes.
function stayCompositionFoot() {
  const c = stayComposition;
  if (!c || !Number.isFinite(c.published) || !Number.isFinite(c.candidates)) return null;
  const retrieved = planningDate(String(c.register_retrieved_at || "").slice(0, 10));
  const subset = `${licenceNumber(c.published)} of ${licenceNumber(c.candidates)} registered establishments`;
  return retrieved ? `${subset} · register retrieved ${retrieved}` : subset;
}
function stayCompositionNote() {
  const c = stayComposition;
  if (!c || !Number.isFinite(c.published) || !Number.isFinite(c.candidates)) return "";
  const unresolved = Number.isFinite(c.unresolved) ? c.unresolved : c.candidates - c.published;
  const edition = planningDate(c.callejero_edition);
  const retrieved = planningDate(String(c.register_retrieved_at || "").slice(0, 10));
  // Two catalogued sentences, not a concatenation: the copy catalogue matches a
  // title as one whole string, so each variant is a phrase of its own.
  const subset = `${licenceNumber(c.published)} of ${licenceNumber(c.candidates)} registered establishments could be placed on an official address point; ${licenceNumber(unresolved)} could not and are absent from the map. A zero in this card is a zero of the subset drawn here, not demonstrated absence of accommodation in the territory.`;
  if (!edition || !retrieved) return subset;
  return `${subset} Addresses come from the official callejero edition of ${edition}; the register was retrieved on ${retrieved} and its publisher declares no edition date. Neither is the date this deployment was published.`;
}
function mobilityExtractionNote(evidence) {
  if (!evidence) return "";
  return evidence.withheld
    ? "The combined Mobility count is withheld because Metro and Cercanías stations were queried only inside a rectangle covering the municipality of Madrid and this Lens reaches outside it, so missing stations would read as zero."
    : "Metro and Cercanías stations were queried only inside a rectangle covering the municipality of Madrid. This Lens fits inside it, but completeness of the source within it is not verified.";
}

// The reason an uncertified museum zero is not published, taken from the
// coverage state itself and never inferred from "the layer is published".
// SpatialComparison.areaProfile answers with exactly five states; each one here
// says only what that state establishes:
//   covered            the zero is certified; this function never reaches here
//   partial-coverage   the geometry crosses the municipal boundary
//   outside-coverage   the geometry lies wholly outside municipal coverage
//   coverage-unavailable  the municipal boundary could not be read at all, so
//                      nothing may be claimed about where the geometry lies
//   invalid-geometry   the geometry has no usable area; claiming anything about
//                      municipal coverage would be unfounded, so the card keeps
//                      the reason it already had (null here)
const MUSEUM_COVERAGE_REASON = Object.freeze({
  "partial-coverage": "coverage.municipalBoundaryCrossed",
  "outside-coverage": "coverage.outsideMunicipal",
  "coverage-unavailable": "coverage.municipalUnverifiable",
  "invalid-geometry": null,
});

function renderPlaceComponents(stats, geometry) {
  const areaCoverage = SpatialComparison.areaProfile(geometry, geographyIndex).coverage;
  const canShow = (count, status) => Number.isInteger(count)
    && status === "published"
    && (count > 0 || areaCoverage === "covered");
  const tourismPartial = deploymentPoiRecordsReady && layerStatus.info === "unavailable";
  const mobilityPartial = stats.mobilityEvidence.withheld
    || ["unavailable", "historical"].includes(layerStatus.bikes)
    || ["unavailable", "historical", "partial"].includes(layerStatus.rail);
  const date = typeof loadedPoiVersion === "string" ? loadedPoiVersion.match(/^\d{4}-\d{2}-\d{2}/)?.[0] : null;
  const describe = (key, n) => [shellTemplate(n === 1 ? `${key}One` : key, { n }), date].filter(Boolean).join(" · ");
  const tourism = document.getElementById("tourismComponent");
  const mobility = document.getElementById("mobilityComponent");
  // An observed museum zero is only certified when the geometry lies inside
  // municipal coverage; elsewhere a zero could be an artefact of the geometry,
  // so no number is published. That stays. What must not happen is borrowing
  // the "source unavailable" wording for it: the museum register IS published
  // and usable, and that wording is what the withdrawn stay feed says. The
  // reason comes from the coverage state, so the card never asserts a municipal
  // limit the geometry has not been shown to cross. The abstention itself, the
  // valid-zero guard, an admissible positive count and the exported
  // UNAVAILABLE state are all unchanged.
  const museumPublished = tourismPartial
    && Number.isInteger(stats.museum)
    && layerStatus.museums === "published";
  const museumAvailable = museumPublished && canShow(stats.museum, layerStatus.museums);
  tourism.textContent = museumAvailable ? describe("coverage.museum", stats.museum) : "";
  if (museumAvailable) {
    document.getElementById("tourismValue").textContent = shellT("coverage.partial");
    document.getElementById("tourismFoot").textContent = shellT("coverage.infoMissing");
  } else if (museumPublished) {
    const reason = MUSEUM_COVERAGE_REASON[areaCoverage];
    if (reason) document.getElementById("tourismFoot").textContent = shellT(reason);
  }
  const mobilityParts = [];
  const componentCanShow = (count, status) => Number.isInteger(count)
    && ["published", "historical", "live"].includes(status)
    && (count > 0 || areaCoverage === "covered");
  if (["published", "historical", "live"].includes(layerStatus.bikes)) {
    if (componentCanShow(stats.observedBikeRecords, layerStatus.bikes)) {
      mobilityParts.push(shellTemplate("mobility.componentBike", {
        n: stats.observedBikeRecords.toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB"),
      }));
      if (layerStatus.bikes === "historical") {
        mobilityParts.push(shellTemplate("mobility.componentHistoricalDate", {
          date: String(runtimeLayerMetadata?.bike?.edition_metadata?.retrieved_at || "—").slice(0, 10),
        }));
      }
    }
  } else {
    mobilityParts.push(shellTemplate("mobility.componentUnavailable", { name: shellT("layer.bike") }));
  }
  const modeStatus = runtimeLayerMetadata?.rail?.mode_status || {};
  for (const [mode, count, label, key] of [
    ["metro", stats.observedMetroRecords, shellT("rail.map.metro"), "mobility.componentMetro"],
    ["cercanias", stats.observedCercaniasRecords, shellT("rail.map.cercanias"), "mobility.componentCercanias"],
  ]) {
    const available = Object.hasOwn(modeStatus, mode)
      ? modeStatus[mode]?.ok === true
      : ["published", "historical", "live"].includes(layerStatus.rail);
    if (!available) {
      mobilityParts.push(shellTemplate("mobility.componentUnavailable", { name: label }));
    } else if (stats.mobilityEvidence.withheld && areaCoverage === "covered") {
      mobilityParts.push(shellT("mobility.componentWithheld"));
    } else if (componentCanShow(count, "published")) {
      mobilityParts.push(shellTemplate(key, { n: count.toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB") }));
    }
  }
  mobility.textContent = mobilityPartial && mobilityParts.length
    ? `${mobilityParts.join(" · ")} · ${shellT("mobility.componentsNote")}`
    : "";
  tourism.hidden = !tourism.textContent;
  mobility.hidden = !mobility.textContent;
  document.getElementById("nearestCoverage").hidden = !tourismPartial && !mobilityPartial && layerStatus.stays !== "unavailable";
  for (const [component, id] of [[tourism, "placeCircleTourismComponent"], [mobility, "placeCircleMobilityComponent"]]) {
    const compact = document.getElementById(id);
    compact.textContent = component.textContent;
    compact.title = component.textContent;
    compact.hidden = component.hidden;
  }
}

function renderPlaceIndicators(s, geometry, heat) {
  renderCountMetric({
    valueId: "tourismValue",
    footId: "tourismFoot",
    value: s.tourism,
    status: combinedStatus(layerStatus, ["museums", "info"]),
    liveFoot: "within lens",
    publishedFoot: "deployment snapshot",
    snapshotFoot: "sample count, not exhaustive",
    unavailableFoot: "source unavailable",
  });
  renderCountMetric({
    valueId: "stayValue",
    footId: "stayFoot",
    value: s.stay,
    status: combinedStatus(layerStatus, ["stays"]),
    liveFoot: `${stayFilterLabel()} · within lens`,
    publishedFoot: stayCompositionFoot()
      ? `${stayFilterLabel()} · ${stayCompositionFoot()}`
      : `${stayFilterLabel()} · deployment snapshot`,
    snapshotFoot: `${stayFilterLabel()} · sample, not exhaustive`,
    unavailableFoot: shellT("coverage.stayUnavailable"),
    note: stayCompositionNote(),
  });
  renderCountMetric({
    valueId: "mobilityValue",
    footId: "mobilityFoot",
    value: s.mobility,
    status: combinedStatus(layerStatus, ["bikes", "rail"]),
    liveFoot: "BiciMAD + rail stations in lens · Metro/Cercanías: queried area",
    publishedFoot: "BiciMAD + CRTM deployment snapshot · Metro/Cercanías: queried area",
    snapshotFoot: "partial mobility sample, not exhaustive",
    unavailableFoot: "some mobility sources unavailable",
    withheldFoot: [
      s.mobilityEvidence.withheld ? mobilityWithheldFoot(s.mobilityEvidence.extractionState) : null,
      ["unavailable", "historical", "partial"].some((status) => [layerStatus.bikes, layerStatus.rail].includes(status))
        ? shellT("mobility.partialTotal") : null,
    ].filter(Boolean).join(" · ") || null,
    note: mobilityExtractionNote(s.mobilityEvidence),
  });
  renderHeatMetric(heat, geometry);
  renderPlaceComponents(s, geometry);
  renderCircleSummary();
}

function refresh({ activeLensOnly = false } = {}) {
  if (!activeLensOnly) {
    for (const which of ["A", "B"]) {
      const { marker, circle } = lenses[which];
      circle.setRadius(radiusFor(which)).setLatLng(marker.getLatLng());
    }
  }
  const s = statsFor(active, true);
  // Compute once and reuse the exact projections for display and export.
  const heat = heatStatsFor(active);
  renderPlaceIndicators(s, activeAnalysisGeometry(active), heat);
  const pedestrian = renderPedestrianMetric(pedestrianStatsFor(active));
  const mix = renderMix(s);
  renderNearest(s);
  if (activeLensOnly) updateHaloLayout();
  else renderCompare({ stats: s, heat, pedestrian });
  updateAreaContext();
  renderPlanningContext();
  renderUrbanLicences();
  shadeMarkersOutsideActiveLens();
  renderScopeRail();
  // K11 (#73): capture the active-lens PLACE metric values exactly as rendered.
  // The frozen projections computed just above are reused — not a second
  // computation — so the capture is a transcript. Read only in PLACE mode.
  if (typeof k11 !== "undefined") k11CapturePlaceReading(s, { heat, pedestrian, mix });
  k11ScheduleUrlCommit();
}

function activateLens(which, { activeLensOnly = false } = {}) {
  if (which !== active) {
    resetMapTool({ keepRequested: true, keepNavigation: true });
    savePolygonLens(active);
    loadPolygonLens(which);
  }
  active = which;
  radiusSlider.value = radiusFor(which);
  renderRadiusLabels();
  applyLensBasemapStyle(activeBasemapName);
  for (const side of ["A", "B"]) {
    const button = document.getElementById("lens" + side + "Button");
    button.classList.toggle("active", side === which);
    if (side === "A" || bEnabled) button.setAttribute("aria-pressed", String(side === which));
    else button.removeAttribute("aria-pressed");
  }
  document.getElementById("lensBButton").textContent = bEnabled
    ? which === "B"
      ? "Lens B · active"
      : "Lens B"
    : "+ Enable Lens B";
  document.getElementById("lensAButton").textContent = which === "A" ? "Lens A · active" : "Lens A";
  renderPolygonOnMap();
  syncLensCircleVisibility();
  renderSpatialToolbar();
  renderPolygonScope();
  refresh({ activeLensOnly });
}

function selectLens(which) {
  if (which !== active && (which === "A" || bEnabled)) {
    // The projected active reading changes, while the paired comparison already
    // represents these same geometries, radii, sources and filters.
    activateLens(which, { activeLensOnly: true });
  }
}

function enableLensB() {
  if (!bEnabled) {
    if (!lensBHasBeenInitialized) { initializeLensBRadius(radii); lensBHasBeenInitialized = true; }
    lenses.B.circle.setRadius(radiusFor("B"));
    bEnabled = true;
    lenses.B.marker.addTo(map);
    lenses.B.circle.addTo(map);
    document.getElementById("compareLine").classList.add("show");
    activateLens("B");
  } else {
    activateLens("B");
  }
}

function disableLensB() {
  if (bEnabled) {
    cancelLensDrag();
    map.removeLayer(lenses.B.marker);
    map.removeLayer(lenses.B.circle);
    bEnabled = false;
    document.getElementById("compareLine").classList.remove("show");
    // Leaving compare mode clears any locked/previewed metric so the Bridge
    // returns to its neutral state and does not resurface a stale selection.
    selectedHaloMetric = null;
    setHaloMetricFocus(null, null);
    activateLens("A");
    document.getElementById("lensBButton").textContent = "+ Enable Lens B";
  }
}

for (const which of ["A", "B"]) {
  const { marker, circle } = lenses[which];
  marker.on("dragstart", () => {
    lensDrag = { which, origin: marker.getLatLng() };
    map.getContainer().focus({ preventScroll: true });
  });
  marker.on("drag", ({ latlng }) => {
    // Leaflet moves the marker first. Follow it with the rendered circle while
    // centerOf() keeps readings, URL and export on the committed coordinates.
    if (lensDrag?.which === which) circle.setLatLng(latlng);
  });
  marker.on("dragend", () => {
    if (lensDrag?.which !== which) return;
    const { origin } = lensDrag;
    lensDrag = null;
    suppressMapClick = true;
    if (!placeActiveLens(marker.getLatLng(), origin)) {
      marker.setLatLng(origin);
      circle.setLatLng(origin);
    }
  });
}

map.on("click", (event) => {
  if (histCompare.active) return;
  const tool = currentMapTool();
  if (tool === "explore") handleAmbitoCompareMapClick(event.latlng);
  if (tool === "sketch" && polygonDrawing && (event.originalEvent?.detail ?? 0) <= 1) {
    addPolygonVertex({ lat: event.latlng.lat, lon: event.latlng.lng });
  }
});
map.on("zoomend", rebuildDenseLayers);
// Keep the licence click tolerance gated to the current zoom. Leaflet reads
// `renderer.options.tolerance` at click time, so updating it here is enough — the
// ~11k points are not re-drawn.
map.on("zoomend", () => {
  if (licenceRenderer) licenceRenderer.options.tolerance = licenceToleranceForZoom(map.getZoom());
});

document.getElementById("lensAButton").onclick = () => selectLens("A");
// Lens B is enabled THROUGH the COMPARE mode, which owns enableLensB/disableLensB.
document.getElementById("lensBButton").onclick = () => (bEnabled ? selectLens("B") : shell.modes.setMode("COMPARE"));
// The HATI layer control (not the navigation) enables the layer and frames the pilot.
document.getElementById("hatiFrameButton").onclick = () => {
  if (histCompare.active) return; // comparison mode: no layer switch, no Lens move
  setLayerVisible("heat", true);
  const bounds = hatiStudyArea?.bounds
    ? [
        [hatiStudyArea.bounds.lat_min, hatiStudyArea.bounds.lon_min],
        [hatiStudyArea.bounds.lat_max, hatiStudyArea.bounds.lon_max],
      ]
    : [
        [40.404, -3.696],
        [40.421, -3.6775],
      ];
  map.fitBounds(bounds, { padding: [60, 60] });
  activateLens("A");
  lenses.A.marker.setLatLng([40.4149, -3.687]);
  refresh();
};

// PLACE quick-jump (narrow screens). Scrolls the panel's internal scroll to the
// canonical compact Lens-circle projection or the Detail disclosure, so the core local evidence
// is reachable in one tap instead of several screens of scrolling. Pure
// navigation: it never changes a value, a mode, a layer or the reading order.
const placeJump = document.getElementById("placeJump");
if (placeJump) {
  placeJump.addEventListener("click", (event) => {
    const chip = event.target.closest(".place-jump-chip");
    if (!chip) return;
    const target =
      chip.dataset.jump === "detail"
        ? document.getElementById("placeDetail")
        : document.getElementById("placeCircleSummary");
    const panel = document.getElementById("analysisPanel");
    if (!target || !panel) return;
    const top =
      target.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 8;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
  });
}
// "See all {n}" opens the existing Detail full list and scrolls to it. Bounded
// disclosure/navigation only: it moves no camera, rebinds no Lens and changes no
// mode or reading (AC-P0-2a is NOT MET by P0-a — a chip cannot safely open the
// containment-keyed whole-ámbito surface — so the route to the complete reading
// is the unchanged Detail card, not an improvised finder).
const planningMembershipSeeAll = document.getElementById("planningMembershipSeeAll");
if (P0A_ENABLED && planningMembershipSeeAll) {
  planningMembershipSeeAll.addEventListener("click", () => {
    const detail = document.getElementById("placeDetail");
    if (detail) detail.open = true;
    renderPlanningTouched();
    renderScopeRail();
    const card = document.getElementById("planningTouchedCard");
    const panel = document.getElementById("analysisPanel");
    if (!card || !panel || card.hidden) return;
    const top = card.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 8;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
  });
}
const planningExplorerQuery = document.getElementById("planningExplorerQuery");
const planningExplorerClose = document.getElementById("planningExplorerClose");
const planningExplorerMap = document.getElementById("planningExplorerMap");
const planningExplorerEvidenceToggle = document.getElementById("planningExplorerEvidenceToggle");
if (planningExplorerQuery) {
  planningExplorerQuery.addEventListener("input", (event) => {
    planningExplorer.query = event.target.value;
    renderPlanningExplorer();
  });
  planningExplorerQuery.addEventListener("keydown", (event) => {
    const buttons = [...document.querySelectorAll("#planningExplorerResults button")];
    if (event.key === "ArrowDown" && buttons.length) { event.preventDefault(); buttons[0].focus(); }
    if (event.key === "Escape") { event.preventDefault(); clearPlanningExplorer(); planningExplorerQuery.focus(); }
  });
}
document.getElementById("planningExplorerResults")?.addEventListener("keydown", (event) => {
  const buttons = [...document.querySelectorAll("#planningExplorerResults button")];
  const current = buttons.indexOf(document.activeElement);
  if (event.key === "ArrowDown" && current >= 0 && buttons[current + 1]) { event.preventDefault(); buttons[current + 1].focus(); }
  if (event.key === "ArrowUp") { event.preventDefault(); if (current > 0) buttons[current - 1].focus(); else planningExplorerQuery?.focus(); }
  if (event.key === "Escape") { event.preventDefault(); clearPlanningExplorer(); planningExplorerQuery?.focus(); }
});
if (planningExplorerClose) planningExplorerClose.addEventListener("click", () => {
  if (planningReturnView) returnToTouchedLens();
  else clearPlanningExplorer();
});
document.getElementById("planningReturnToLens")?.addEventListener("click", returnToTouchedLens);
if (planningExplorerMap) planningExplorerMap.addEventListener("click", () => showPlanningExplorerOnMap());
// The ámbito frame is administrative (current edition); the orthophotos are a visual record.
// The perimeter stays hidden under the imagery, as every contemporary pane does, and the note says so.
document.getElementById("planningExplorerHistory")?.addEventListener("click", () => {
  const code = planningExplorer.selectedCode;
  const answer = document.getElementById("planningExplorerHistoryNote");
  if (!code || histCompare.active || !showPlanningExplorerOnMap()) return;
  if (!histCompareHere()) {
    // The layers panel may be closed or off screen: answer here, on the card that was clicked.
    if (answer) { answer.dataset.code = code; answer.dataset.problem = histCompare.entryProblem; answer.hidden = false; }
    // The panel's own sentence says the map was not moved, which is false on this route.
    histEntryNote("");
    renderPlanningHistoryNotes();
    return;
  }
  if (answer) { answer.hidden = true; answer.textContent = ""; delete answer.dataset.problem; }
  histCompare.entryFocus = "planningExplorerHistory";
  histNote(shellT("hist.ambitoFrame").replace("{code}", code));
  document.getElementById("histNote").dataset.ambito = code;
});
// Both notes are product copy built from the shell dictionary, so they follow the document language.
function renderPlanningHistoryNotes() {
  const answer = document.getElementById("planningExplorerHistoryNote");
  if (answer && !answer.hidden && answer.dataset.problem) answer.textContent = shellT(answer.dataset.problem === "zoom" ? "planning.explorer.historyTooWide" : "planning.explorer.historyOutside").replace("{code}", answer.dataset.code);
  const note = document.getElementById("histNote");
  if (note?.dataset.ambito && histCompare.active && note.dataset.kind !== "invalid") note.textContent = shellT("hist.ambitoFrame").replace("{code}", note.dataset.ambito);
}
if (planningExplorerEvidenceToggle) planningExplorerEvidenceToggle.addEventListener("click", () => {
  if (planningExplorer.selectedCode) openEvidenceDrawer({ opener: planningExplorerEvidenceToggle, scope: "PLANNING_AMBITO", ambitoCode: planningExplorer.selectedCode });
});

function renderRadiusLabels() {
  const text = formatLensRadius(radiusFor(active));
  document.getElementById("radiusText").textContent = text;
  const lensName = `Lens ${active}`;
  document.getElementById("radiusControlLabel").textContent = `${lensName} radius`;
  radiusSlider.setAttribute("aria-label", `${lensName} radius`);
  // The lens section states its own geometry, so "within the lens" can never be
  // read as the administrative area above it.
  const polygonActive = typeof polygonIsActiveGeometry === "function" && polygonIsActiveGeometry();
  document.getElementById("lensScopeHint").textContent = polygonActive ? shellT("toolbar.polygon") : `${text} circle`;
  // The compact band's own heading and chip are CIRCLE claims. With a polygon as
  // the active geometry they would state a radius the reading does not have, so
  // they say what the geometry actually is. One place, on the refresh path, so a
  // later render cannot put the circle wording back.
  const summaryRadius = document.getElementById("placeCircleSummaryRadius");
  if (summaryRadius) {
    summaryRadius.querySelector("use")?.setAttribute("href", polygonActive ? "#gis-lens-polygon" : "#gis-lens-circle");
    const summaryText = summaryRadius.querySelector("span") || summaryRadius;
    summaryText.textContent = polygonActive
      ? formatAreaKm2(polygonAreaKm2(polygonGeometry.ring))
      : shellTemplate("place.circleSummaryRadius", { n: text });
  }
  const summaryHead = document.querySelector('#placeCircleSummary [data-i18n="place.circleSummary"]');
  if (summaryHead) summaryHead.textContent = shellT(polygonActive ? "place.polygonSummary" : "place.circleSummary");
  const summarySection = document.getElementById("placeCircleSummary");
  if (summarySection) {
    summarySection.setAttribute("aria-label", shellT(polygonActive ? "place.polygonSummaryAria" : "place.circleSummaryAria"));
  }
}
const radiusSlider = document.getElementById("radiusSlider");
radiusSlider.min = LENS_RADIUS.minM;
radiusSlider.max = LENS_RADIUS.maxM;
radiusSlider.step = LENS_RADIUS.stepM;
radiusSlider.value = radiusFor(active);
radiusSlider.setAttribute("aria-label", "Lens A radius");
renderRadiusLabels();

radiusSlider.oninput = (e) => {
  // A slider drag fires `input` continuously and `change` once on release, so
  // membership defers while sliding and settles on commit (the same coalescing
  // as a marker drag). Keyboard adjustment fires both, so it settles at once.
  // STAGING GATE: the begin-interaction call is skipped entirely when
  // P0A_ENABLED is false, matching pre-P0-a main's oninput exactly.
  if (P0A_ENABLED) beginPlanningMembershipInteraction();
  setLensRadius(active, e.target.value);
  e.target.value = radiusFor(active);
  renderRadiusLabels();
  refresh();
};
if (P0A_ENABLED) radiusSlider.onchange = endPlanningMembershipInteraction;
document.getElementById("basemapSelect").onchange = (e) => setBasemap(e.target.value);
document.getElementById("boundarySelect").onchange = (e) => setBoundaryMode(e.target.value);
// Appearance is presentation-only and intentionally has no path into basemap,
// map camera, evidence state or URL restoration.
window.MadridAppearance?.init();
// Reading size likewise only sets a root presentation multiplier.
window.MadridTextSize?.init();
// ONE document language at a time (docs/INFORMATION_ARCHITECTURE_V2.md §Language):
// this control sets the document language and every dictionary-backed surface
// follows it — shell, Bridge/Insight/Sensitivity, hospitality and domestic origins.
document.getElementById("languageSelect").onchange = (event) => {
  const language = event.target.value;
  document.documentElement.setAttribute("lang", language);
  shell.i18n?.setLanguage(language);
  bridgeI18n?.setLanguage(language);
  hospitalityModel.i18n?.setLanguage(language);
  applyHospitalityCopy();
  originModel.i18n?.setLanguage(language);
  originModel.dynamicsI18n?.setLanguage(language);
  originMap.i18n?.setLanguage(language);
  renderDomesticOrigins();
  renderComparisonBridge();
  renderDecisionInsight();
  renderSpatialSensitivity();
  renderAmbitoCompare();
  // The planning surface builds its product-authored copy from the shell
  // dictionary at render time, so a language switch re-renders it. Official
  // values inside it sit under data-verbatim and are never touched.
  lastPlanningRenderKey = null;
  renderPlanningContext();
  // The licence surface likewise builds its product-authored copy (coverage,
  // window, residual classes) at render time; force a layer rebuild so the map
  // popups also pick up the new language.
  lastLicenceLayerKey = null;
  renderUrbanLicences();
  restoreCopy();
  applyShellCopy();
  renderPlanningHistoryNotes();
  // The unemployment block builds its copy and number format at render time.
  renderUnemploymentContext(areaProfiles[active] || areaProfiles.A);
  renderAreaSourceDetails();
  renderModeUi();
  if (bEnabled && (polygonIsActiveGeometry("A") || polygonIsActiveGeometry("B"))) renderShapeCompare();
  // The search surface builds its product-authored copy at render time; the
  // official codes and denominations inside it are never translated.
  renderGeoSearch();
  if (document.getElementById("evidenceDrawer").open) renderDrawerBody();
  renderPlaceIndicators(statsFor(active, true), activeAnalysisGeometry(active), heatStatsFor(active));
  applyCopyLanguage();
  refreshClusterCopy();
  k11ApplyCopy();
  k11ScheduleUrlCommit();
};
document.getElementById("domesticOriginsMonth").onchange = (event) => { originMonth = event.target.value; renderDomesticOrigins(); k11ScheduleUrlCommit(); };
// How many origins the map shows is a local view choice, not shared evidence state: it is not part of the K11 URL or export.
document.getElementById("domesticOriginsMapLimit").onchange = (event) => { originMap.limit = Number(event.target.value); renderDomesticOrigins(); };
document.getElementById("hospitalityMetricSelect").onchange = (event) => {
  if (!hospitalityModel.module?.APPROVED_INDICATOR_IDS.includes(event.target.value)) return;
  hospitalityMetric = event.target.value;
  hospitalitySelectedBarrio = hospitalitySelectedBarrio || null;
  setText("hospitalityMetricSelectValue", hospitalityMetricOptionLabel(hospitalityMetric));
  const fillHold = document.getElementById("hospitalityFillHold");
  if (fillHold) fillHold.hidden = hospitalityModel.module.hasValueFill(hospitalityMetric);
  applyHospitalityStyles();
  renderHospitalityContext();
  k11ScheduleUrlCommit();
};
document.getElementById("hospitalityClearSelection").onclick = () => {
  hospitalitySelectedBarrio = null;
  applyHospitalityStyles();
  renderHospitalityContext();
  k11ScheduleUrlCommit();
};
// The per-section "Source & interpretation" toggles are openers for the ONE
// evidence drawer, which holds the generated provenance lines at every breakpoint.
const areaSourceToggle = document.getElementById("areaSourceToggle");
areaSourceToggle.onclick = () => openEvidenceDrawer({ opener: areaSourceToggle, focusSection: "drawerAreaNotes" });
const planningSourceToggle = document.getElementById("planningSourceToggle");
planningSourceToggle.onclick = () => openEvidenceDrawer({ opener: planningSourceToggle, scope: "PLANNING_AMBITO" });
const licSourceToggle = document.getElementById("licSourceToggle");
if (licSourceToggle) licSourceToggle.onclick = () => openEvidenceDrawer({ opener: licSourceToggle, scope: "ADDRESS_POINT" });
const destinationSourceToggle = document.getElementById("destinationSourceToggle");
destinationSourceToggle.onclick = () => openEvidenceDrawer({ opener: destinationSourceToggle, focusSection: "drawerDestinationNotes" });
// THE accommodation-category state transition. Changing the category changes
// which stay records every downstream count is drawn from, so it is an EVIDENCE
// CONFIGURATION change: it feeds spatialEvidenceKey() and therefore invalidates
// a captured Spatial Sensitivity baseline (see docs/SPATIAL_WINDOW_SENSITIVITY_V1.md).
//
// It lives in one named helper so the real <select> handler and the gated
// regression seam drive the IDENTICAL transition. The seam must never be able to
// reach a shortcut the UI does not take, or a passing test would prove nothing
// about production.
//
// This helper deliberately does NOT touch the select's own disabled state: when
// the packaged fallback carries no accommodation type metadata, production
// correctly disables the control, and that availability rule stays untouched.
function setStayKindFilter(nextKind) {
  stayKindFilter = nextKind;
  rebuildDenseLayer("stay");
  refresh();
}
document.getElementById("stayKindFilter").onchange = (e) => {
  setStayKindFilter(e.target.value);
};

// The represented rail network. Like the accommodation category, this is an
// evidence-CONFIGURATION change, not a geography change: it feeds
// spatialEvidenceKey() and therefore invalidates a captured Spatial Sensitivity
// baseline. One named helper so the <select> handler and the gated regression
// seam drive the identical transition.
function setRailModeFilter(nextMode) {
  railModeFilter = nextMode;
  renderPoiLayers();
  refresh();
}
document.getElementById("railModeFilter").onchange = (e) => {
  setRailModeFilter(e.target.value);
};
document.querySelectorAll("[data-rail-mode-visible]").forEach((input) => {
  input.addEventListener("change", () => {
    railModeMapVisible[input.dataset.railModeVisible] = input.checked;
    renderPoiLayers();
  });
});
document.getElementById("timeSelect").onchange = (e) => {
  timestep = e.target.value;
  rebuildHeatLayer();
};
document.getElementById("resetButton").onclick = () => {
  lenses[active].marker.setLatLng(defaults[active]);
  map.panTo(defaults[active]);
  refresh();
};
document.querySelectorAll("[data-layer]").forEach((x) => (x.onchange = () => {
  // An `aria-disabled` control is focusable on purpose (so its reason can be
  // read), which means the browser will still flip `checked`. Refuse the
  // activation here rather than switching on a layer that has no evidence.
  if (x.getAttribute("aria-disabled") === "true") {
    x.checked = false;
    x.setAttribute("aria-checked", "false");
    return;
  }
  setLayerVisible(x.dataset.layer, x.checked);
  renderRailGroupBadges();
}));
// =================== CUSTOM POLYGON ANALYSIS GEOMETRY ======================
//
// A second analysis geometry beside the circular Lens. ONE is active at a time:
// the circle is the default and keeps its behaviour exactly, and a committed
// polygon replaces it as the geometry the point-level readings are computed over.
//
// WHY NO DRAWING LIBRARY. Leaflet-Geoman Free was evaluated and rejected. The
// parts that matter scientifically — exact point-in-polygon membership, spherical
// area, great-circle perimeter — are this repository's own pure, tested model in
// js/lens.js, kept in parity with js/geography.js by test. Geoman supplies none
// of them. What it would supply is a vertex-dragging UI, which is the small part,
// in exchange for a new third-party runtime dependency (the repository currently
// has none at runtime and vendors Leaflet itself), its own stylesheet to
// reconcile with the Light/Dark/System tokens, and its own keyboard and
// screen-reader behaviour to audit. No demonstrable maintenance or reliability
// advantage; a real increase in surface. Drawing is done below on the Leaflet
// primitives the app already uses.
//
// Polygon membership is available to both lenses. Radial halo and sensitivity
// remain circle-only and are explicitly withheld for mixed/shape comparisons.
const POLYGON_PANE_STYLE = Object.freeze({ pane: "lensPolygonPane", opacity: 1, interactive: false });
const POLYGON_DRAFT_DASH = "6 5";
// Committed A/B outlines need a stroke that survives the basemap they sit on: the
// near-white/pale-cyan pair is right on dark and imagery but is ~1:1 against the
// light OSM/CARTO tiles, where the official-area outline then outweighs the
// reader's own polygon. Dash (B) and the A/B label keep carrying identity.
const POLYGON_BASEMAP_COLORS = Object.freeze({
  light: Object.freeze({ A: "#123b5f", B: "#00768f" }),
  dark: Object.freeze({ A: "#f7fbff", B: "#43d7ff" }),
  satellite: Object.freeze({ A: "#f7fbff", B: "#43d7ff" }),
});
function polygonColorFor(which) {
  return (POLYGON_BASEMAP_COLORS[stylePaletteName(activeBasemapName)] || POLYGON_BASEMAP_COLORS.light)[which];
}

// The single resolver every point-level statistic goes through. Each side uses
// its own confirmed geometry in PLACE and COMPARE.
function activeAnalysisGeometry(which) {
  const state = polygonStateFor(which);
  if (state.mode === ANALYSIS_GEOMETRY.POLYGON && state.geometry) return state.geometry;
  return createCircleGeometry(centerOf(which), radiusFor(which));
}

function polygonIsActiveGeometry(which = active) {
  const state = polygonStateFor(which);
  return state.mode === ANALYSIS_GEOMETRY.POLYGON && Boolean(state.geometry);
}

function formatAreaKm2(areaKm2) {
  if (!Number.isFinite(areaKm2)) return "—";
  if (areaKm2 < 0.01) return `${Math.round(areaKm2 * 1e6).toLocaleString("en-GB")} m²`;
  return `${Number(areaKm2.toFixed(areaKm2 < 1 ? 3 : 2))} km²`;
}

function formatDistanceM(metres) {
  if (!Number.isFinite(metres)) return "—";
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${Number((metres / 1000).toFixed(2))} km`;
}

// ------------------------------------------------------------- map rendering

function latLngsOf(vertices) {
  return vertices.map((vertex) => [vertex.lat, vertex.lon]);
}

// Contrasting casing guards the existing A/B hue on both bright and dark imagery.
function polygonPathColors(which, casing) {
  const palette = stylePaletteName(activeBasemapName);
  const color = casing ? (palette === "light" ? "#f7fbff" : "#132e44") : polygonColorFor(which);
  return { color, fillColor: color };
}

function addPolygonPaths(vertices, which, { draft = false } = {}) {
  const weight = draft || which === active ? 3 : 2;
  const dashArray = draft ? POLYGON_DRAFT_DASH : which === "B" ? "8 5" : null;
  const style = { ...POLYGON_PANE_STYLE, dashArray };
  const roles = draft ? "draft" : which.toLowerCase();
  const coordinates = latLngsOf(vertices);
  const casing = L.polygon(coordinates, { ...style, ...polygonPathColors(which, true),
    weight: weight + 3, fill: false, className: `lens-polygon-${roles}-casing`, lensSide: which });
  const outline = L.polygon(coordinates, { ...style, ...polygonPathColors(which, false),
    weight, fillOpacity: draft ? 0.05 : 0.08, className: `lens-polygon lens-polygon-${roles}`, lensSide: which });
  polygonLayerGroup.addLayer(casing).addLayer(outline);
  return [casing, outline];
}

// Vertex handles change only the edit draft. Readings remain on the committed ring.
function addVertexHandle(index) {
  const { lat, lon } = polygonEditDraft[index];
  const title = shellTemplate("mapTools.vertex", { index: index + 1 });
  const size = matchMedia("(pointer:coarse)").matches ? 44 : 24;
  const origin = L.latLng(lat, lon);
  const handle = L.marker(origin, {
    pane: "lensPolygonPane", draggable: true, autoPanOnFocus: false, title, alt: title,
    icon: L.divIcon({ className: "polygon-vertex", iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
  });
  const select = () => {
    polygonEditSelected = index;
    for (const element of polygonPane.querySelectorAll(".polygon-vertex[aria-pressed=true]")) {
      element.setAttribute("aria-pressed", "false");
    }
    handle.getElement().setAttribute("aria-pressed", "true");
    renderSpatialToolbar();
  };
  handle.on("click", select);
  handle.on("dragstart", () => {
    vertexDrag = { handle, origin: handle.getLatLng() };
    select();
  });
  handle.on("drag", () => {
    const preview = latLngsOf(polygonEditDraft);
    preview[index] = handle.getLatLng();
    for (const layer of polygonDraftLayers) layer.setLatLngs(preview);
  });
  handle.on("dragend", () => {
    if (vertexDrag?.handle !== handle) return;
    vertexDrag = null;
    const position = handle.getLatLng();
    polygonEditDraft[index] = { lat: position.lat, lon: position.lng };
    renderSpatialToolbar();
  });
  polygonLayerGroup.addLayer(handle);
  const icon = handle.getElement();
  icon.setAttribute("role", "button");
  icon.setAttribute("aria-label", title);
  icon.setAttribute("aria-pressed", String(polygonEditSelected === index));
  icon.addEventListener("keydown", (event) => {
    if (event.key !== " ") return;
    event.preventDefault();
    select();
  });
  icon.style.setProperty("--vertex-color", polygonColorFor(active));
}

function cancelVertexDrag() {
  if (!vertexDrag) return;
  const { handle, origin } = vertexDrag;
  vertexDrag = null;
  suppressMapClick = true;
  handle.dragging.disable();
  handle.setLatLng(origin);
  if (map.hasLayer(handle)) handle.dragging.enable();
  for (const layer of polygonDraftLayers) layer.setLatLngs(latLngsOf(polygonEditDraft));
}

function renderPolygonOnMap() {
  cancelVertexDrag();
  polygonLayerGroup.clearLayers();
  polygonDraftLayers = [];
  // Both committed outlines stay visible in Compare; a draft never replaces
  // either reading until Finish or Apply.
  const sides = bEnabled ? (active === "A" ? ["B", "A"] : ["A", "B"]) : ["A"];
  for (const which of sides) {
    const state = polygonStateFor(which);
    if (state.mode !== ANALYSIS_GEOMETRY.POLYGON || !state.geometry) continue;
    addPolygonPaths(state.vertices, which);
    const point = geometryReferencePoint(state.geometry);
    polygonLayerGroup.addLayer(L.marker([point.lat, point.lon], { pane: "lensPolygonPane", interactive: false, keyboard: false,
      zIndexOffset: which === active ? 500 : 0,
      icon: L.divIcon({ className: `lens-polygon-label lens-polygon-label-${which.toLowerCase()}`, html: which, iconSize: [24, 24], iconAnchor: [12, 12] }) }));
  }
  if (polygonEditing && polygonSketchActive()) {
    polygonDraftLayers = addPolygonPaths(polygonEditDraft, active, { draft: true });
    polygonEditDraft.forEach((_, index) => addVertexHandle(index));
    return;
  }
  if (polygonDrawing && polygonSketchActive()) {
    if (polygonDraft.length >= 2) addPolygonPaths(polygonDraft, active, { draft: true });
    polygonDraft.forEach((vertex) => polygonLayerGroup.addLayer(
      L.circleMarker([vertex.lat, vertex.lon], { pane: "lensPolygonPane", radius: 5, weight: 2, color: "#f7fbff", fillColor: polygonColorFor(active), fillOpacity: 1, interactive: false }),
    ));
    return;
  }
}

// Basemap or imagery change: restyle the committed outlines in place (no geometry,
// no re-render, so an open draft or edit session is untouched).
polygonStyleController = () => {
  polygonLayerGroup.eachLayer((layer) => {
    const { lensSide, className } = layer.options;
    if (lensSide) layer.setStyle(polygonPathColors(lensSide, className.endsWith("-casing")));
  });
};

// A confirmed polygon replaces only its own Lens circle on the map.
function syncLensCircleVisibility() {
  for (const which of ["A", "B"]) {
    const circle = lenses[which].circle;
    const shouldShow = (which === "A" || bEnabled) && !polygonIsActiveGeometry(which);
    if (!shouldShow && map.hasLayer(circle)) map.removeLayer(circle);
    if (shouldShow && !map.hasLayer(circle)) map.addLayer(circle);
  }
}

// ------------------------------------------------------------ drawing actions

function polygonToolbarState() {
  const polygonMode = geometryMode === ANALYSIS_GEOMETRY.POLYGON;
  return { polygonMode, drawing: polygonDrawing, editing: polygonEditing, hasPolygon: Boolean(polygonGeometry) };
}

function mapCapabilities() {
  const mode = shell.modes?.currentMode() ?? "PLACE";
  return mapInteractionCapabilities({
    mode, historical: histCompare.active, scope: mode === "COMPARE" ? ambitoCompare.scope : "LENS",
    lensBEnabled: bEnabled, polygon: geometryMode === ANALYSIS_GEOMETRY.POLYGON,
  });
}

function polygonSketchActive() {
  return spatialToolsOpen && geometryMode === ANALYSIS_GEOMETRY.POLYGON
    && (polygonDrawing || polygonEditing) && mapCapabilities().lens;
}

function currentMapTool() {
  return resolveMapTool({ requested: requestedMapTool, sketch: polygonSketchActive(), capabilities: mapCapabilities() });
}

function cancelLensDrag() {
  if (!lensDrag) return;
  const { which, origin } = lensDrag;
  lensDrag = null;
  suppressMapClick = true;
  const { marker, circle } = lenses[which];
  marker.dragging.disable();
  marker.setLatLng(origin);
  circle.setLatLng(origin);
}

function resetMapTool({ keepPan = false, keepNavigation = false, keepRequested = false } = {}) {
  cancelVertexDrag();
  cancelLensDrag();
  if (!keepRequested && (!keepPan || requestedMapTool !== "pan")) requestedMapTool = "explore";
  if (!keepNavigation) mapNavigationOpen = false;
  mapMoveError = false;
}

function canDragActiveLens(tool, capabilities) {
  return capabilities.move && (tool === "explore" || tool === "move");
}

function placeActiveLens(point, origin = lenses[active].marker.getLatLng()) {
  if (!canDragActiveLens(currentMapTool(), mapCapabilities())) return false;
  if (!inBounds(point.lat, point.lng)) {
    if (spatialToolsOpen) setSpatialToolsOpen(false);
    mapNavigationOpen = true;
    mapMoveError = true;
    renderMapNavigation();
    return false;
  }
  if (!origin.equals(point, 0)) {
    lenses[active].marker.setLatLng(point);
    refresh();
  }
  if (mapMoveError) {
    mapMoveError = false;
    renderMapNavigation();
  }
  return true;
}

function renderMapNavigation() {
  const capabilities = mapCapabilities();
  const tool = currentMapTool();
  const container = map.getContainer();
  container.dataset.mapTool = tool;
  const isolate = tool !== "explore";
  for (const pane of mapContextPanes) {
    if (pane.inert !== isolate) pane.inert = isolate;
  }
  lensCentrePane.inert = tool === "pan" || tool === "sketch";
  const doubleClickZoom = tool !== "sketch" && tool !== "move";
  if (map.doubleClickZoom.enabled() !== doubleClickZoom) {
    if (doubleClickZoom) map.doubleClickZoom.enable();
    else map.doubleClickZoom.disable();
  }
  for (const which of ["A", "B"]) {
    const marker = lenses[which].marker;
    if (!map.hasLayer(marker)) continue;
    const draggable = which === active && canDragActiveLens(tool, capabilities);
    if (marker.dragging.enabled() !== draggable) {
      if (draggable) marker.dragging.enable();
      else marker.dragging.disable();
    }
    marker.getElement().tabIndex = -1;
    marker.getElement().setAttribute("aria-label", shellT("mapTools.lens" + which));
  }

  const nav = document.getElementById("mapNavigation");
  nav.hidden = !mapNavigationOpen || histCompare.active;
  const toggle = document.getElementById("mapNavigationToggle");
  toggle.hidden = histCompare.active;
  toggle.dataset.mapTool = tool;
  toggle.setAttribute("aria-expanded", String(!nav.hidden));
  toggle.setAttribute("aria-label", shellT("mapTools.title") + " · " + shellT("mapTools." + tool));
  toggle.setAttribute("aria-describedby", "mapToolStatus");
  for (const button of nav.querySelectorAll("[data-map-tool]")) {
    const id = button.dataset.mapTool;
    button.setAttribute("aria-pressed", String(tool === id));
    button.hidden = (id === "move" || id === "sketch") && !capabilities.lens;
    if (id === "move") {
      button.setAttribute("aria-disabled", String(!capabilities.move));
      button.setAttribute("aria-describedby", "mapToolStatus");
    }
  }
  const official = isMapAmbitoComparison();
  for (const button of nav.querySelectorAll("[data-map-fit]")) {
    const target = button.dataset.mapFit;
    const available = official || (target === "A" ? capabilities.lens : capabilities.compare);
    button.hidden = target !== "initial" && !available;
    const disabled = target !== "initial" && official && !ambitoFrame(target);
    button.toggleAttribute("disabled", disabled);
    const label = shellT(target === "initial" ? "mapTools.initial"
      : "mapTools." + (official ? "fitAmbito" : "fit") + (target === "both" ? "Both" : target));
    button.setAttribute("aria-label", label);
  }
  document.getElementById("mapMoveHere").hidden = tool !== "move";
  const status = document.getElementById("mapToolStatus");
  const lens = shellT("mapTools.lens" + active);
  const hint = mapMoveError ? shellT("mapTools.moveInvalid")
    : tool === "move" ? shellTemplate("mapTools.moveHint", { lens })
    : capabilities.lens && !capabilities.move ? shellT("mapTools.movePolygon")
    : tool === "explore" && capabilities.move ? shellTemplate("mapTools.dragHint", { lens })
    : tool === "sketch" ? "" : shellT("mapTools." + tool + "Hint");
  if (status.textContent !== hint) status.textContent = hint;
  toggle.title = `${shellT("mapTools.title")} · ${shellT("mapTools." + tool)}${hint ? ` · ${hint}` : ""}`;
}

function renderSpatialToolbar() {
  const state = polygonToolbarState();
  const capabilities = mapCapabilities();
  if (!capabilities.lens && !histCompare.active) spatialToolsOpen = false;
  const toolbar = document.getElementById("spatialToolbar");
  const focused = toolbar.contains(document.activeElement) ? document.activeElement : null;
  toolbar.hidden = !spatialToolsOpen || !capabilities.lens;
  // Free the phone's map while sketching; the reading panel keeps its state.
  document.body.classList.toggle("polygon-drawing-active", polygonSketchActive());
  const toggle = document.getElementById("spatialToolsToggle");
  toggle.hidden = !capabilities.lens;
  toggle.setAttribute("aria-expanded", String(!toolbar.hidden));
  toggle.title = shellT("toolbar.open");
  document.getElementById("geometryLensGroup").hidden = !capabilities.compare;
  for (const button of toolbar.querySelectorAll("[data-geometry-lens]")) {
    const selected = button.dataset.geometryLens === active;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("active", selected);
  }
  renderMapNavigation();
  const show = (id, visible) => { const el = document.getElementById(id); if (el) el.hidden = !visible; };

  for (const button of document.querySelectorAll("[data-geometry-mode]")) {
    button.setAttribute("aria-pressed", String(button.dataset.geometryMode === geometryMode));
  }
  show("spatialRadiusField", !state.polygonMode);
  show("polygonTools", state.polygonMode);

  const note = document.getElementById("geometryModeNote");
  if (note) {
    note.textContent = `${shellT("toolbar.geometry")} · ${active}`;
    note.hidden = false;
  }

  show("polygonDrawButton", !state.drawing && !state.editing && !state.hasPolygon);
  show("polygonRedrawButton", !state.drawing && !state.editing && state.hasPolygon);
  show("polygonEditButton", !state.drawing && !state.editing && state.hasPolygon);
  show("polygonEditAddButton", state.editing);
  show("polygonEditDeleteButton", state.editing);
  show("polygonEditMoveButton", state.editing && polygonEditSelected !== null);
  document.getElementById("polygonEditDeleteButton").disabled = polygonEditSelected === null || polygonEditDraft.length <= POLYGON_MIN_VERTICES;
  show("polygonEditApplyButton", state.editing);
  document.getElementById("polygonEditApplyButton").disabled = polygonEditDraft.length < POLYGON_MIN_VERTICES;
  show("polygonEditCancelButton", state.editing);
  show("polygonUndoButton", state.drawing);
  document.getElementById("polygonUndoButton").disabled = polygonDraft.length === 0;
  show("polygonDraftNotice", state.drawing && state.hasPolygon);
  show("polygonAddVertexButton", state.drawing);
  show("polygonFinishButton", state.drawing);
  show("polygonCancelButton", state.drawing);
  show("polygonDeleteButton", !state.drawing && !state.editing && state.hasPolygon);

  const finish = document.getElementById("polygonFinishButton");
  if (finish) {
    const ready = polygonDraft.length >= POLYGON_MIN_VERTICES;
    finish.setAttribute("aria-disabled", String(!ready));
  }

  const status = document.getElementById("polygonStatus");
  if (status) {
    if (!state.polygonMode) status.textContent = "";
    else if (state.drawing) {
      status.textContent = polygonDraft.length < POLYGON_MIN_VERTICES
        ? `${shellT("polygon.hintDrawing")} ${shellT("polygon.hintNeedsVertices")}`
        : shellT("polygon.hintDrawing");
    } else if (state.editing) status.textContent = shellT("polygon.hintEditing");
    else if (state.hasPolygon) status.textContent = shellT("polygon.hintReady");
    else status.textContent = shellT("polygon.hintIdle");
  }

  const measure = document.getElementById("polygonMeasure");
  const vertices = state.drawing ? polygonDraft : state.editing ? polygonEditDraft : polygonVertices;
  const ring = normalizePolygonRing(vertices);
  if (measure) {
    measure.hidden = !state.polygonMode || !ring;
    if (ring) {
      document.getElementById("polygonVertexCount").textContent = String(ring.length);
      document.getElementById("polygonArea").textContent = formatAreaKm2(polygonAreaKm2(ring));
      document.getElementById("polygonPerimeter").textContent = formatDistanceM(polygonPerimeterM(ring));
    }
  }
  if (spatialToolsOpen && focused?.hidden) {
    const next = state.drawing ? "polygonAddVertexButton"
      : state.editing ? "polygonEditAddButton"
      : state.hasPolygon ? "polygonEditButton" : "polygonDrawButton";
    document.getElementById(next).focus();
  }
}

// Every section whose evidence is published per official area or per radius is
// marked as unavailable while a polygon is active. It is MARKED, never
// recomputed: clipping a barrio total to an arbitrary shape would require
// assuming the quantity is spread evenly inside the barrio, and this product does
// not make that assumption. data-geometry on <html> is what the stylesheet uses
// to show the marks, so a new section cannot silently escape them.
// TWO DIFFERENT SITUATIONS, kept apart because conflating them would itself be a
// misstatement. A section that would otherwise compute from the Lens CIRCLE
// produces a circle-derived reading dressed as the polygon's; it abstains. A
// section published per official area is still saying something TRUE — it simply
// is not clipped to the polygon — so it keeps its reading and says exactly that.
const POLYGON_CIRCLE_DERIVED_SECTIONS = Object.freeze(["urbanLicences", "spatialSensitivity"]);
const POLYGON_UNCLIPPED_SECTIONS = Object.freeze(["areaProfile", "planningAmbito", "hospitalityContext"]);
const POLYGON_MARKED_SECTIONS = Object.freeze([
  ...POLYGON_CIRCLE_DERIVED_SECTIONS.map((id) => [id, "polygon.withheldSection"]),
  ...POLYGON_UNCLIPPED_SECTIONS.map((id) => [id, "polygon.unclippedSection"]),
]);

// Called on every mode render and every copy application. WRITE ONLY ON CHANGE:
// assigning to <html>'s dataset invalidates style for the whole document, and
// doing that unconditionally forces a style recalculation on renders that
// changed nothing.
let polygonScopeSignature = null;
function renderPolygonScope() {
  const active_ = polygonIsActiveGeometry();
  const signature = `${active}|${active_}|${k11PolygonReading()}|${active_ && polygonGeometry ? polygonGeometry.ring.length : 0}|${shellLanguage()}|${active_ && polygonGeometry ? polygonAreaKm2(polygonGeometry.ring) : 0}`;
  if (signature === polygonScopeSignature) return;
  polygonScopeSignature = signature;
  document.documentElement.dataset.analysisGeometry = active_ ? ANALYSIS_GEOMETRY.POLYGON : ANALYSIS_GEOMETRY.CIRCLE;
  const notice = document.getElementById("polygonScopeNotice");
  if (notice) notice.hidden = !active_;
  const shareLede = document.getElementById("drawerShareLede");
  if (shareLede && k11CopyInitialized) shareLede.textContent = k11PolygonReading() ? shellT("polygon.share") : k11T("share.lede");
  const geometryLine = document.getElementById("polygonScopeGeometry");
  if (geometryLine) {
    const ring = polygonGeometry ? polygonGeometry.ring : null;
    geometryLine.textContent = ring
      ? `${ring.length} ${shellT("toolbar.vertices").toLowerCase()} · ${formatAreaKm2(polygonAreaKm2(ring))} · ${formatDistanceM(polygonPerimeterM(ring))}`
      : "";
  }
  for (const [id, copyKey] of POLYGON_MARKED_SECTIONS) {
    const section = document.getElementById(id);
    if (!section) continue;
    if (active_) section.dataset.geometryUnsupported = copyKey === "polygon.withheldSection" ? "withheld" : "unclipped";
    else delete section.dataset.geometryUnsupported;
    let mark = section.querySelector(":scope > .geometry-unsupported");
    if (active_ && !mark) {
      mark = document.createElement("p");
      mark.className = "geometry-unsupported";
      mark.setAttribute("role", "status");
      section.prepend(mark);
    }
    if (mark) {
      mark.textContent = shellT(copyKey);
      mark.hidden = !active_;
    }
  }
}

function applyGeometryState() {
  renderPolygonOnMap();
  // The compact band's heading and chip are written by renderRadiusLabels, which
  // refresh() does not call. Without this, committing a polygon left the band
  // still saying "In this Lens circle · 900 m radius".
  renderRadiusLabels();
  syncLensCircleVisibility();
  renderSpatialToolbar();
  renderPolygonScope();
  refresh();
}

function commitPolygon(vertices) {
  const geometry = createPolygonGeometry(vertices);
  if (!geometry) return false;
  polygonVertices = geometry.ring.map((vertex) => ({ ...vertex }));
  polygonGeometry = geometry;
  polygonDraft = [];
  polygonDrawing = false;
  applyGeometryState();
  return true;
}

function startPolygonDrawing() {
  polygonDrawing = true;
  polygonDraft = [];
  renderPolygonOnMap();
  renderSpatialToolbar();
}

function startPolygonEditing() {
  if (!polygonGeometry || polygonDrawing) return;
  polygonEditing = true;
  polygonEditDraft = polygonVertices.map((vertex) => ({ ...vertex }));
  polygonEditSelected = null;
  renderPolygonOnMap();
  renderSpatialToolbar();
}

function cancelPolygonEditing() {
  if (!polygonEditing) return;
  polygonEditing = false;
  polygonEditDraft = [];
  polygonEditSelected = null;
  renderPolygonOnMap();
  renderSpatialToolbar();
}

function applyPolygonEditing() {
  if (!polygonEditing) return;
  polygonEditing = false;
  if (!commitPolygon(polygonEditDraft)) {
    polygonEditing = true;
    document.getElementById("polygonStatus").textContent = shellT("polygon.invalid");
    return;
  }
  polygonEditDraft = [];
  polygonEditSelected = null;
}

function undoPolygonVertex() {
  if (!polygonDrawing || !polygonDraft.length) return;
  polygonDraft = polygonDraft.slice(0, -1);
  renderPolygonOnMap();
  renderSpatialToolbar();
}

function addPolygonVertex(vertex) {
  if (!polygonDrawing || !vertex || !Number.isFinite(vertex.lat) || !Number.isFinite(vertex.lon)) return;
  if (polygonDraft.length >= POLYGON_MAX_VERTICES) {
    document.getElementById("polygonStatus").textContent = shellT("polygon.vertexLimit");
    return;
  }
  polygonDraft = [...polygonDraft, { lat: vertex.lat, lon: vertex.lon }];
  renderPolygonOnMap();
  renderSpatialToolbar();
}

function finishPolygonDrawing() {
  if (!polygonDrawing) return false;
  if (commitPolygon(polygonDraft)) return true;
  if (polygonDraft.length >= POLYGON_MIN_VERTICES) document.getElementById("polygonStatus").textContent = shellT("polygon.invalid");
  return false;
}

function cancelPolygonDrawing() {
  if (!polygonDrawing) return;
  polygonDrawing = false;
  polygonDraft = [];
  renderPolygonOnMap();
  renderSpatialToolbar();
}

function deletePolygon() {
  polygonDrawing = false;
  polygonDraft = [];
  polygonVertices = [];
  polygonGeometry = null;
  polygonEditing = false;
  polygonEditDraft = [];
  setGeometryMode(ANALYSIS_GEOMETRY.CIRCLE);
}

function setGeometryMode(nextMode) {
  if (nextMode !== ANALYSIS_GEOMETRY.CIRCLE && nextMode !== ANALYSIS_GEOMETRY.POLYGON) return;
  if (geometryMode === nextMode) return;
  geometryMode = nextMode;
  applyGeometryState();
}

for (const button of document.querySelectorAll("[data-geometry-mode]")) {
  button.addEventListener("click", () => setGeometryMode(button.dataset.geometryMode));
}
for (const button of document.querySelectorAll("[data-geometry-lens]")) {
  button.addEventListener("click", () => {
    const which = button.dataset.geometryLens;
    if (!mapCapabilities().compare) return;
    selectLens(which);
    button.focus({ preventScroll: true });
  });
}
function setSpatialToolsOpen(open) {
  resetMapTool({ keepRequested: true });
  spatialToolsOpen = open;
  if (open) {
    window.__NETWORK_REACH__?.cancelPicking();
  }
  renderPolygonOnMap();
  renderSpatialToolbar();
  if (open) document.querySelector('[data-geometry-mode][aria-pressed="true"]').focus();
}

document.getElementById("spatialToolsToggle").addEventListener("click", () => setSpatialToolsOpen(!spatialToolsOpen));
document.getElementById("mapNavigationToggle").addEventListener("click", () => {
  const open = !mapNavigationOpen;
  if (spatialToolsOpen) setSpatialToolsOpen(false);
  mapNavigationOpen = open;
  renderMapNavigation();
  if (open) document.querySelector("#mapNavigation [data-map-tool][aria-pressed=true]")?.focus();
});
for (const button of document.querySelectorAll("[data-map-tool]")) {
  button.addEventListener("click", (event) => {
    if (button.hidden || button.getAttribute("aria-disabled") === "true") return;
    const tool = button.dataset.mapTool;
    window.__NETWORK_REACH__?.cancelPicking();
    if (tool === "sketch") {
      setSpatialToolsOpen(true);
      if (polygonIsActiveGeometry() && !polygonSketchActive()) startPolygonEditing();
      return;
    }
    resetMapTool({ keepNavigation: true });
    requestedMapTool = tool;
    // Leave the map clear for a pointer placement. Keyboard activation keeps
    // the controls open so "Move to map centre" is next in the tab order.
    const pointerPlacement = tool === "move" && event.detail > 0;
    if (pointerPlacement) mapNavigationOpen = false;
    renderMapNavigation();
    if (pointerPlacement) document.getElementById("mapNavigationToggle").focus({ preventScroll: true });
  });
}
document.getElementById("mapMoveHere").addEventListener("click", () => {
  if (currentMapTool() === "move") placeActiveLens(map.getCenter());
});
for (const button of document.querySelectorAll("[data-map-fit]")) {
  button.addEventListener("click", () => {
    if (button.hidden) return;
    cancelLensDrag();
    mapNavigationOpen = false;
    renderMapNavigation();
    fitMapView(button.dataset.mapFit);
    document.getElementById("mapNavigationToggle").focus({ preventScroll: true });
  });
}

function isMapAmbitoComparison() {
  return shell.modes?.currentMode() === "COMPARE" && ambitoCompare.scope === "AMBITO";
}

function ambitoFrame(target) {
  const outlines = (ambitoCompare.polygons ?? []).filter(({ options }) =>
    options.ambitoSide && (target === "both" || target === options.ambitoSide));
  if (outlines.length !== (target === "both" ? 2 : 1)) return null;
  const bounds = L.latLngBounds([]);
  for (const outline of outlines) bounds.extend(outline.getBounds());
  return bounds;
}

function fitMapView(target) {
  const size = map.getSize();
  const frame = map.getContainer().getBoundingClientRect();
  const visibleBox = (selector) => {
    const element = document.querySelector(selector);
    return element?.getClientRects().length ? element.getBoundingClientRect() : null;
  };
  const header = visibleBox("header");
  const rail = visibleBox("#layerRail");
  const panel = visibleBox("#analysisPanel");
  const docked = panel && panel.width > size.x * 0.6;
  const zoom = visibleBox("#map .leaflet-control-zoom");
  let left = rail ? rail.right - frame.left : 0;
  let right = panel && !docked ? frame.right - panel.left : 0;
  let top = header ? header.bottom - frame.top : 0;
  if (size.x <= 850) {
    const attribution = visibleBox("#map .leaflet-control-attribution");
    top = Math.max(top, attribution ? attribution.bottom - frame.top : 0);
    if (zoom) right = Math.max(right, frame.right - zoom.left);
  } else if (zoom) {
    left = Math.max(left, zoom.right - frame.left);
  }
  const bottom = docked ? frame.bottom - panel.top : 0;
  const margin = 16;
  const horizontal = Math.min(1, Math.max(0, size.x - 96) / (left + right + 2 * margin));
  const vertical = Math.min(1, Math.max(0, size.y - 96) / (top + bottom + 2 * margin));
  const options = {
    paddingTopLeft: [(left + margin) * horizontal, (top + margin) * vertical],
    paddingBottomRight: [(right + margin) * horizontal, (bottom + margin) * vertical],
    maxZoom: target === "initial" ? INITIAL_MAP_VIEW.zoom : 17,
    animate: false,
  };
  if (target === "initial") {
    const { centre, zoom } = INITIAL_MAP_VIEW;
    const point = map.project(centre, zoom);
    const half = L.point(160, 120);
    map.fitBounds([map.unproject(point.subtract(half), zoom), map.unproject(point.add(half), zoom)], options);
    return;
  }
  if (isMapAmbitoComparison()) {
    const extent = ambitoFrame(target);
    if (extent) map.fitBounds(extent, options);
    return;
  }
  const bounds = L.latLngBounds([]);
  for (const side of target === "both" ? ["A", "B"] : [target]) {
    const geometry = activeAnalysisGeometry(side);
    bounds.extend(geometry.kind === ANALYSIS_GEOMETRY.POLYGON
      ? L.latLngBounds(latLngsOf(geometry.ring))
      : lenses[side].circle.getBounds());
  }
  map.fitBounds(bounds, options);
}

document.getElementById("polygonDrawButton")?.addEventListener("click", startPolygonDrawing);
document.getElementById("polygonRedrawButton").addEventListener("click", startPolygonDrawing);
document.getElementById("polygonEditButton").addEventListener("click", startPolygonEditing);
document.getElementById("polygonEditAddButton").addEventListener("click", () => {
  if (!polygonEditing) return;
  const centre = map.getCenter();
  if (polygonEditDraft.length >= POLYGON_MAX_VERTICES) {
    document.getElementById("polygonStatus").textContent = shellT("polygon.vertexLimit");
    return;
  }
  polygonEditDraft.push({ lat: centre.lat, lon: centre.lng });
  polygonEditSelected = polygonEditDraft.length - 1;
  renderPolygonOnMap();
  renderSpatialToolbar();
});
document.getElementById("polygonEditDeleteButton").addEventListener("click", () => {
  if (!polygonEditing || polygonEditSelected === null || polygonEditDraft.length <= POLYGON_MIN_VERTICES) return;
  polygonEditDraft.splice(polygonEditSelected, 1);
  polygonEditSelected = null;
  renderPolygonOnMap();
  renderSpatialToolbar();
});
document.getElementById("polygonEditMoveButton").addEventListener("click", () => {
  if (!polygonSketchActive() || !polygonEditing || polygonEditSelected === null) return;
  const centre = map.getCenter();
  polygonEditDraft[polygonEditSelected] = { lat: centre.lat, lon: centre.lng };
  renderPolygonOnMap();
  renderSpatialToolbar();
});
document.getElementById("polygonEditApplyButton").addEventListener("click", applyPolygonEditing);
document.getElementById("polygonEditCancelButton").addEventListener("click", cancelPolygonEditing);
document.getElementById("polygonUndoButton").addEventListener("click", undoPolygonVertex);
document.getElementById("polygonAddVertexButton")?.addEventListener("click", () => {
  // The keyboard route: Leaflet pans and zooms the focused map with the arrow
  // keys and +/-, and this drops a vertex at the map centre. Clicking the map is
  // the pointer shortcut for the same action, never the only way in.
  const centre = map.getCenter();
  addPolygonVertex({ lat: centre.lat, lon: centre.lng });
});
document.getElementById("polygonFinishButton")?.addEventListener("click", () => finishPolygonDrawing());
document.getElementById("polygonCancelButton")?.addEventListener("click", cancelPolygonDrawing);
document.getElementById("polygonDeleteButton")?.addEventListener("click", deletePolygon);

// Test seams, exposed only under the same regression flag the halo tests already
// use, so a browser test can build an EXACT ring and read back the exact point
// set a recomputation can be checked against. Never part of the product surface.
if (haloRegressionRequested && haloRegressionLocal) {
  window.__addVertex = (vertex) => addPolygonVertex(vertex);
  window.__ring = () => (polygonGeometry ? polygonGeometry.ring.map((v) => ({ ...v })) : null);
  window.__ringFor = (which) => polygonStateFor(which).geometry?.ring.map((v) => ({ ...v })) || null;
  window.__geometryKindFor = (which) => activeAnalysisGeometry(which).kind;
  window.__geometryFor = (which) => activeAnalysisGeometry(which);
  window.__polygonOutlines = () => polygonLayerGroup.getLayers()
    .filter((layer) => /^lens-polygon lens-polygon-[ab]$/.test(layer.options.className || ""))
    .map((layer) => ({ className: layer.options.className, dashArray: layer.options.dashArray, color: layer.options.color }));
  window.__visiblePoints = () => visiblePoiPoints().map((p) => ({ type: p.type, mode: p.mode, lat: p.lat, lon: p.lon }));
  window.__mapPoints = () => mapPoiPoints().map((p) => ({ type: p.type, mode: p.mode, lat: p.lat, lon: p.lon }));
  window.__openMobilityPopup = (type, id) => {
    if (!["bike", "rail", "pedestrian"].includes(type)) return false;
    const marker = groups[type]?.getLayers().find((layer) => layer._p?.id === id);
    if (!marker?.getPopup()) return false;
    const content = marker.getPopup().getContent();
    map.closePopup();
    map.openPopup(marker.getPopup(), marker.getLatLng());
    return typeof content === "string" ? content : String(content ?? "");
  };
  window.__mobilityMarkerIds = (type) => ["bike", "rail", "pedestrian"].includes(type)
    ? (groups[type]?.getLayers() || []).map((layer) => ({ id: layer._p?.id || null, cluster: Boolean(layer._cluster), attached: Boolean(layer._map), popup: Boolean(layer.getPopup?.()) }))
    : [];
  window.__geometryKind = () => activeAnalysisGeometry(active).kind;
  // Direct commit seam for exact-geometry regression checks.
  window.__commitRing = (ring) => commitPolygon(ring);
  window.__licenceViewIsNull = () => licenceView() === null;
  window.__latLngToPoint = (lat, lon) => {
    const point = map.latLngToContainerPoint([lat, lon]);
    const rect = map.getContainer().getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  };
  window.__panMapBy = (dLat, dLon) => {
    const centre = map.getCenter();
    map.setView([centre.lat + dLat, centre.lng + dLon], map.getZoom(), { animate: false });
  };
}

function mapToolKeydown(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "Enter" && event.target === map.getContainer() && polygonSketchActive() && polygonDrawing) {
    if (finishPolygonDrawing()) event.preventDefault();
    return;
  }
  if (event.key !== "Escape") return;
  if (window.__NETWORK_REACH__?.cancelPicking()) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (spatialToolsOpen) {
    if (polygonSketchActive()) {
      cancelPolygonDrawing();
      cancelPolygonEditing();
    }
    setSpatialToolsOpen(false);
    document.getElementById("spatialToolsToggle").focus();
  } else if (lensDrag || mapNavigationOpen || currentMapTool() === "move") {
    const focusToggle = mapNavigationOpen || currentMapTool() === "move";
    resetMapTool({ keepPan: true });
    renderMapNavigation();
    if (focusToggle) document.getElementById("mapNavigationToggle").focus();
  } else return;
  event.preventDefault();
  event.stopPropagation();
}
for (const id of ["map", "spatialToolbar", "spatialToolsToggle", "mapNavigation", "mapNavigationToggle"]) {
  document.getElementById(id).addEventListener("keydown", mapToolKeydown);
}
// Leaflet suppresses clicks on the dragged marker. Some browsers target the
// map on release instead, so consume that click until a new pointer gesture.
const mapSurface = map.getContainer();
mapSurface.addEventListener("pointerdown", (event) => {
  suppressMapClick = false;
  if (event.pointerType !== "touch" || event.isPrimary) return;
  // Release the marker's native drag before Leaflet starts a two-finger zoom.
  // This includes a first contact that has not crossed the drag threshold.
  const dragging = lenses[active].marker.dragging;
  if (!dragging?.enabled()) return;
  if (lensDrag) cancelLensDrag();
  else dragging.disable();
  suppressMapClick = true;
  renderMapNavigation();
}, true);
map.on("dragstart boxzoomstart", () => {
  if (requestedMapTool === "move") suppressMapClick = true;
});
mapSurface.addEventListener("click", (event) => {
  const placing = currentMapTool() === "move" && event.button === 0 && !event.target.closest(".leaflet-control");
  if (!placing && (!suppressMapClick || event.detail === 0)) return;
  // Move owns the click before Leaflet can dispatch to a layer or apply
  // its drag filtering. The next pointerdown starts an independent placement.
  event.preventDefault();
  event.stopImmediatePropagation();
  if (placing && !suppressMapClick) placeActiveLens(map.mouseEventToLatLng(event));
}, true);

function cancelMapPointerOperation() {
  if (lensDrag) {
    cancelLensDrag();
    renderMapNavigation();
  }
  cancelVertexDrag();
}
window.addEventListener("blur", cancelMapPointerOperation);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancelMapPointerOperation();
});
for (const name of ["pointercancel", "touchcancel"]) map.getContainer().addEventListener(name, cancelMapPointerOperation, true);

syncHatiUi(false);
syncPedestrianUi(false);
syncHospitalityUi(false);
syncLicencesUi(false);
// The grant-date window inputs re-clamp through the model and re-render; the
// register's extent is bound as the inputs' min/max once the artifact loads.
for (const id of ["licFrom", "licTo"]) {
  const input = document.getElementById(id);
  if (input) input.addEventListener("change", applyLicenceWindowFromInputs);
}

// ===========================================================================
// INFORMATION ARCHITECTURE V2 (K4, #66): modes, scope & freshness rail, evidence
// drawer. The pure models live in js/modes.js, js/scope-rail.js and
// js/evidence-scope.js; this block only renders them and wires events. Nothing
// here computes an analytical value, and no mode button touches the camera, a
// dataset or a layer — a mode change only changes mode (plus the existing Lens B
// enable/disable path that COMPARE owns). See docs/INFORMATION_ARCHITECTURE_V2.md.
// ===========================================================================
function shellLanguage() {
  return String(document.documentElement.lang || "en").toLowerCase().split("-")[0] === "es" ? "es" : "en";
}

// P1 responsive rail: the five layer groups report the actual checked state of
// their ten existing switches. The map-display group reports its two settings,
// never a dataset count. Collapsing a group only changes disclosure state.
function shellTemplate(key, replacements = {}) {
  let value = shellT(key);
  for (const [token, replacement] of Object.entries(replacements)) {
    value = value.replace(`{${token}}`, String(replacement));
  }
  return value;
}

function renderRailGroupBadges() {
  for (const group of document.querySelectorAll(".rail-group")) {
    const badge = group.querySelector(".rail-group-badge");
    if (!badge) continue;
    if (badge.dataset.railSettings) {
      const count = Number(badge.dataset.railSettings);
      badge.textContent = shellTemplate("aside.groupBadgeSettings", { n: count });
      badge.removeAttribute("aria-label");
      continue;
    }
    const toggles = [...group.querySelectorAll("input[data-layer]")];
    const on = toggles.filter((toggle) => toggle.checked).length;
    const total = toggles.length;
    badge.textContent = shellTemplate("aside.groupBadge", { n: on, m: total });
    badge.setAttribute("aria-label", shellTemplate("aside.groupAria", { n: on, m: total }));
  }
}

// Map controls hang from the institutional header's real bottom edge, which
// changes with wrapping, font metrics, safe-area insets and orientation.
const headerEl = document.querySelector("header");
function syncHeaderBottom() {
  document.documentElement.style.setProperty("--header-bottom", `${Math.ceil(headerEl.getBoundingClientRect().bottom)}px`);
  syncMapCreditBottom();
}
// The legal credit's height depends on the active basemap (OSM alone, OSM + CARTO,
// Esri imagery) and its position follows the header, so the compact finder, which
// must start beneath it, reads where it really ends rather than a guessed offset.
const mapCreditEl = map.attributionControl.getContainer();
function syncMapCreditBottom() {
  if (!mapCreditEl) return;
  const rect = mapCreditEl.getBoundingClientRect();
  const root = document.documentElement.style;
  if (rect.height > 0) root.setProperty("--map-credit-bottom", `${Math.ceil(rect.bottom)}px`);
  else root.removeProperty("--map-credit-bottom");
}
syncHeaderBottom();
if (typeof ResizeObserver === "function") {
  new ResizeObserver(syncHeaderBottom).observe(headerEl);
  if (mapCreditEl) new ResizeObserver(syncMapCreditBottom).observe(mapCreditEl);
}
window.addEventListener("resize", syncHeaderBottom);
window.addEventListener("orientationchange", syncHeaderBottom);

// The whole layer rail is opt-in on phones, without hiding its ten toggles or
// changing their values. Tablets keep P1's six-group visible accordion.
const mobileRailMedia = window.matchMedia("(max-width: 560px)");
const mobileRailButton = document.getElementById("mobileLayersButton");
const mobileRail = document.getElementById("layerRail");
function setMobileRailOpen(requestedOpen, restoreFocus = false) {
  const visible = mobileRailMedia.matches && Boolean(requestedOpen);
  mobileRail.hidden = mobileRailMedia.matches && !visible;
  mobileRailButton.setAttribute("aria-expanded", String(visible));
  mobileRailButton.setAttribute("aria-label", shellT(visible ? "aside.closeLayers" : "aside.openLayers"));
  syncEdgeToggleLabels();
  if (restoreFocus && mobileRailMedia.matches) mobileRailButton.focus({ preventScroll: true });
}
setMobileRailOpen(false);
mobileRailButton.addEventListener("click", () => setMobileRailOpen(mobileRail.hidden));
if (typeof mobileRailMedia.addEventListener === "function") {
  mobileRailMedia.addEventListener("change", () => setMobileRailOpen(false));
} else mobileRailMedia.addListener(() => setMobileRailOpen(false));
// Capture the first outside click. If it lands on the map, consume that click:
// dismissing the rail must never also select a new Lens centre.
document.addEventListener("click", (event) => {
  if (!mobileRailMedia.matches || mobileRail.hidden ||
      mobileRail.contains(event.target) || mobileRailButton.contains(event.target) || event.target.closest("#panelToggle")) return;
  const onMap = Boolean(event.target.closest("#map"));
  setMobileRailOpen(false);
  if (onMap) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && mobileRailMedia.matches && !mobileRail.hidden &&
      (mobileRail.contains(document.activeElement) || document.activeElement === mobileRailButton)) {
    // Do not intercept Escape from an open Evidence & limits dialog.
    if (!document.getElementById("evidenceDrawer").open) {
      event.preventDefault();
      setMobileRailOpen(false, true);
    }
  }
});

const narrowRailMedia = window.matchMedia("(max-width: 850px)");
function configureRailGroups(event = narrowRailMedia) {
  const narrow = event.matches;
  for (const group of document.querySelectorAll(".rail-group")) {
    const summary = group.querySelector(":scope > summary");
    if (narrow) {
      group.setAttribute("name", "rail");
      group.open = false;
      if (summary) summary.tabIndex = 0;
    } else {
      group.removeAttribute("name");
      group.open = true;
      if (summary) summary.tabIndex = -1;
    }
  }
}
configureRailGroups();
if (typeof narrowRailMedia.addEventListener === "function") narrowRailMedia.addEventListener("change", configureRailGroups);
else narrowRailMedia.addListener(configureRailGroups);
for (const summary of document.querySelectorAll(".rail-group > summary")) {
  summary.addEventListener("click", (event) => {
    if (!narrowRailMedia.matches) event.preventDefault();
  });
}

for (const link of document.querySelectorAll(".skip-link")) {
  link.addEventListener("click", (event) => {
    const target = document.querySelector(link.getAttribute("href"));
    if (!target) return;
    event.preventDefault();
    if (target === mobileRail && mobileRailMedia.matches) setMobileRailOpen(true);
    if (target.id === "analysisPanel") {
      if (mobileRailMedia.matches) setMobileRailOpen(false);
      if (document.body.classList.contains("panel-collapsed")) setEdgePanelOpen("panel", true);
    }
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  });
}

// The compact band is a projection of the canonical four PLACE readings. It
// copies both the displayed value and its state/provenance line after those
// canonical nodes render, so zero, unavailable, OFF and abstention never merge.
function renderCircleSummary() {
  const readings = [
    ["tourismValue", "tourismFoot", "placeCircleTourismValue", "placeCircleTourismState"],
    ["stayValue", "stayFoot", "placeCircleStayValue", "placeCircleStayState"],
    ["mobilityValue", "mobilityFoot", "placeCircleMobilityValue", "placeCircleMobilityState"],
    ["heatValue", "heatFoot", "placeCircleHeatValue", "placeCircleHeatState"],
  ];
  for (const [sourceValueId, sourceStateId, targetValueId, targetStateId] of readings) {
    const sourceValue = document.getElementById(sourceValueId);
    const sourceState = document.getElementById(sourceStateId);
    const targetValue = document.getElementById(targetValueId);
    const targetState = document.getElementById(targetStateId);
    if (!sourceValue || !sourceState || !targetValue || !targetState) continue;
    targetValue.textContent = sourceValue.textContent;
    targetValue.classList.toggle("abstain", sourceValue.classList.contains("abstain"));
    targetState.textContent = sourceState.textContent;
    targetState.title = sourceState.textContent;
  }
}
function shellT(key) {
  if (shell.i18n) return shell.i18n.t(key);
  const dictionary = SHELL_DICTIONARIES[shellLanguage()] || SHELL_DICTIONARIES.en;
  return dictionary[key] ?? SHELL_DICTIONARIES.en[key] ?? key;
}
import(moduleUrl("i18n.js")).then((module) => {
  shell.i18n = module.createI18n(SHELL_DICTIONARIES, shellLanguage());
  applyShellCopy();
  renderModeUi();
}).catch(() => { /* the direct dictionary lookup in shellT keeps the shell working */ });

// Static labels that tests pin as literal <span> text are bound by selector so the
// markup keeps its English source text; everything else carries data-i18n.
const SHELL_BINDINGS = [
  ["#areaProfile .section-head > span", "sec.area"],
  ["#modePlace > .section-head > span", "sec.withinLens"],
  ["#compareLine > .section-head > span", "sec.compare"],
  ["#compareLine > .section-head > small", "sec.circleOnly"],
  [".brand-sub", "brand.sub"],
];
function applyShellCopy() {
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = shellT(el.dataset.i18n);
  renderPnoaStatus();
  renderHistPair();
  histUiApply();
  const grip = document.getElementById("panelResizeHandle");
  if (grip) grip.title = shellT("a11y.resizePanelHint");
  if (document.getElementById("railToggle") && typeof syncEdgeToggleLabels === "function") syncEdgeToggleLabels();
  // Trusted, static dictionary HTML only (never source data or user input).
  for (const el of document.querySelectorAll("[data-i18n-html]")) el.innerHTML = shellT(el.dataset.i18nHtml);
  for (const el of document.querySelectorAll("[data-i18n-attr]")) {
    const [attribute, key] = el.dataset.i18nAttr.split(":");
    el.setAttribute(attribute, shellT(key));
  }
  for (const [selector, key] of SHELL_BINDINGS) {
    const el = document.querySelector(selector);
    if (el) el.textContent = shellT(key);
  }
  for (const button of document.querySelectorAll(".evidence-link")) {
    button.setAttribute("aria-label", `${shellT("rail.open")} ${shellT(button.dataset.evidenceName)}`);
  }
  renderRailGroupBadges();
  renderDeploymentPoiCount();
  setMobileRailOpen(!mobileRail.hidden);
  renderRadiusLabels();
  renderCircleSummary();
  renderRailNetworkMapControls();
  renderBikeLayerAvailability();
  renderPedestrianLayerAvailability();
  refreshMobilityPopupCopy();
  if (typeof renderLayerSourceNote === "function") renderLayerSourceNote();
  if (typeof renderSpatialToolbar === "function") renderSpatialToolbar();
  if (typeof renderPolygonScope === "function") renderPolygonScope();
  document.getElementById("hospitalityLanguageLabel").textContent = "Idioma / Language";
  document.dispatchEvent(new Event("nl-command:refresh"));
}

// ------------------------------------------------------------------- modes
const MODE_SECTIONS = { PLACE: "modePlace", COMPARE: "compareLine", CITY: "modeCity" };
const MODE_BUTTONS = { PLACE: "modePlaceButton", COMPARE: "modeCompareButton", CITY: "modeCityButton" };

function openPlaceDetail() {
  const detail = document.getElementById("placeDetail");
  if (detail) detail.open = true;
}

const placeDetailDisclosure = document.getElementById("placeDetail");
if (placeDetailDisclosure) {
  placeDetailDisclosure.addEventListener("toggle", () => {
    renderPlanningTouched();
    renderScopeRail();
  });
}

function currentFlags() {
  // STAGING GATE OFF: reproduce pre-P0-a main's own rail claim for this scope —
  // LENS_INTERSECT_AMBITO was only on screen while the Detail disclosure was open
  // (the membership query ran inside the closed #placeDetail, not in an
  // always-visible block). ON: P0-a (#95) promoted the reading out of Detail into
  // the always-visible planning section, so the rail names the scope as soon as
  // the surface renders, independent of Detail being open.
  const placeDetail = P0A_ENABLED ? null : document.getElementById("placeDetail");
  return {
    vut: !document.getElementById("areaVut").hidden,
    paro: !document.getElementById("areaParo").hidden,
    hospitality: hospitalityVisible,
    hati: isHatiVisible(),
    pedestrian: isPedestrianVisible(),
    // The ADDRESS_POINT licence surface is on screen only while its opt-in layer
    // is enabled, so the rail never claims a scope whose surface is not rendered.
    licences: isLicencesVisible(),
    planningMembership: P0A_ENABLED
      ? planningState === "ready"
      : planningState === "ready" && Boolean(placeDetail && placeDetail.open),
  };
}

function renderModeUi() {
  if (!shell.modes) return;
  const mode = shell.modes.currentMode();
  // Explorer selection belongs only to PLACE. Clearing it on mode exit keeps a
  // discovery highlight from becoming a third polygon in COMPARE.
  if (mode !== "PLACE" && planningExplorer.selectedCode) clearPlanningExplorer();
  const panel = document.getElementById("analysisPanel");
  panel.dataset.mode = mode;
  for (const name of MODES) {
    document.getElementById(MODE_SECTIONS[name]).hidden = name !== mode;
    const button = document.getElementById(MODE_BUTTONS[name]);
    button.setAttribute("aria-pressed", String(name === mode));
    if (name === mode) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
  document.getElementById("modeQuestion").textContent = shellT(`mode.q.${mode.toLowerCase()}`);
  for (const el of document.querySelectorAll("[data-controls-for]")) {
    el.hidden = !el.dataset.controlsFor.split(" ").includes(mode);
  }
  const origins = document.getElementById("domesticOrigins");
  document.getElementById("cityControls").hidden = mode !== "CITY" || !origins || origins.hidden;
  for (const el of document.querySelectorAll("[data-drawer-mode]")) {
    el.hidden = !el.dataset.drawerMode.split(" ").includes(mode);
  }
  // The Administrative-area block is the PLACE lead; in COMPARE it stays reachable
  // as the first thing in Detail, so each lens's barrio remains legible.
  const area = document.getElementById("areaProfile");
  const placeSection = document.getElementById("modePlace");
  const compareHost = document.getElementById("compareAreaHost");
  if (mode === "COMPARE") compareHost.appendChild(area);
  else if (area.parentElement !== placeSection) {
    // P1 compact projection remains the PLACE first reading after mode switches.
    // Never reinsert the whole-barrio lead ahead of the Lens-circle band.
    const band = document.getElementById("placeCircleSummary");
    placeSection.insertBefore(area, band ? band.nextSibling : placeSection.firstElementChild);
  }
  // Mode navigation leaves both confirmed geometries and both drafts intact.
  if (typeof renderSpatialToolbar === "function") renderSpatialToolbar();
  renderPolygonOnMap();
  if (typeof syncLensCircleVisibility === "function") syncLensCircleVisibility();
  if (typeof renderPolygonScope === "function") renderPolygonScope();
  shell.signature = "";
  renderScopeRail();
}

// A mode change performs only the plan's Lens B path; the app supplies it so the
// pure controller never reaches into Leaflet.
shell.modes = createModeController({
  lensBEnabled: () => bEnabled,
  apply(plan) {
    if (plan.enableLensB) enableLensB();
    if (plan.disableLensB) disableLensB();
  },
});
shell.modes.subscribe((mode, plan) => {
  const panel = document.getElementById("analysisPanel");
  if (plan.changed) resetMapTool({ keepRequested: true });
  if (plan.changed) shell.modeScrollPositions[plan.from] = panel.scrollTop;
  renderModeUi();
  if (plan.changed) {
    panel.scrollTop = shell.modeScrollPositions[mode] || 0;
    document.getElementById("modeAnnouncer").textContent =
      `${shellT("mode.announce")}: ${shellT(`mode.${mode.toLowerCase()}`)}. ${shellT(`mode.q.${mode.toLowerCase()}`)}`;
  }
});
for (const button of document.querySelectorAll(".mode-btn")) {
  button.onclick = () => shell.modes.setMode(button.dataset.mode);
}

// -------------------------------------------------------------------- rail
const spatialRegistryReady = fetchAreaJson("data/source_registry.json", REGISTRY_ASSET_VERSION)
  .then((registry) => {
    shell.registry = registry;
    shell.signature = "";
    renderScopeRail();
    if (lastShapeComparison && document.getElementById("compareDetail").open) renderShapeEvidence(lastShapeComparison);
    if (document.getElementById("evidenceDrawer").open) renderDrawerBody();
  })
  .catch((error) => { shell.registryFailed = true; console.warn("source registry unavailable", error); shell.signature = ""; renderScopeRail(); });

function railInstances(mode) {
  const lensLabel = (which) => `${which} · ${formatLensRadius(radiusFor(which))}`;
  const shown = areaProfiles[active] || areaProfiles.A;
  const resolved = shown && AREA_STATE && shown.state === AREA_STATE.RESOLVED;
  return {
    LENS_CIRCLE: mode === "COMPARE" ? [lensLabel("A"), lensLabel("B")] : [lensLabel(active)],
    // Stated as what it is — vertices and area — never as a radius the polygon
    // does not have.
    LENS_POLYGON: polygonGeometry
      ? [`${polygonGeometry.ring.length} · ${formatAreaKm2(polygonAreaKm2(polygonGeometry.ring))}`]
      : [],
    OFFICIAL_BARRIO: [resolved ? shown.headline : shellT("rail.locating")],
    MUNICIPALITY: ["Madrid"],
    // The rail states the real planning scope: the exact official code when an
    // ambito contains the centre, and the explicit absence when none does.
    PLANNING_AMBITO: [planningRailInstance()],
    LENS_INTERSECT_AMBITO: [lensLabel(active)],
  };
}

// What the rail prints for PLANNING_AMBITO: the exact official code when an
// ambito contains the active Lens centre, and an explicit absence otherwise.
// Never a blank and never a barrio name standing in for an ambito.
function planningRailInstance() {
  if (planningState === "loading") return shellT("rail.locating");
  if (planningState !== "ready" || !planningModel.module) return shellT("rail.unavailable");
  const containing = planningModel.index
    ? planningModel.index.ambitoContaining(centerOf(active).lon, centerOf(active).lat, planningHint)
    : null;
  if (containing && containing.state === planningModel.module.AMBITO_STATE.RESOLVED) return containing.ambitoCode;
  return shellT("planning.touchedNone");
}

function freshnessLine(model) {
  if (!model) return `${shellT("rail.reference")} · ${shellT(shell.registryFailed ? "rail.unavailable" : "date.loading")}`;
  const { referenceDate, sourceStates } = model.freshness;
  const date = referenceDate === null ? shellT("rail.notPublished") : referenceDate;
  const states = sourceStates.map((state) => shellT(`state.${state}`)).join(" / ");
  return `${shellT("rail.reference")} · ${date} · ${shellT("rail.state")} · ${states}`;
}

// Keep the scope model and its consumers independent of the icon presentation.
const scopeIconNames = {
  LENS_CIRCLE: "lens-circle",
  LENS_POLYGON: "lens-polygon",
  PLANNING_AMBITO: "planning",
};
function renderScopeGlyph(scopes) {
  const glyph = document.createElement("span");
  glyph.className = "scope-glyph";
  glyph.setAttribute("aria-hidden", "true");
  for (const scope of scopes) {
    const name = scopeIconNames[scope];
    if (!name) {
      glyph.append(SCOPE_GLYPHS[scope]);
      continue;
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "gis-icon");
    svg.setAttribute("focusable", "false");
    const use = document.createElementNS(svg.namespaceURI, "use");
    use.setAttribute("href", `#gis-${name}`);
    svg.append(use);
    glyph.append(svg);
  }
  return glyph;
}

function renderScopeRail() {
  questionExplorerNotify();
  if (!shell.modes) return;
  const mode = shell.modes.currentMode();
  const flags = currentFlags();
  const instances = railInstances(mode);
  // While a polygon is the active geometry the PLACE metrics are NOT circle-scoped,
  // so the rail must not say "Lens circle · A · 900 m" over polygon-derived
  // figures. The override is validated against the closed scope enum inside
  // railModel; it can relabel a scope, never invent one.
  const scopeOverrides = polygonIsActiveGeometry() ? { LENS_CIRCLE: "LENS_POLYGON" } : {};
  const model = shell.registry
    ? railModel({ mode, flags, registry: shell.registry, instances, scopeOverrides })
    : null;
  const entries = model
    ? model.entries
    : [...new Set(surfaceKeysFor(mode, flags).map((key) => scopeOverrides[SURFACES[key].scope] ?? SURFACES[key].scope))]
        .map((scope) => ({ scope, glyph: SCOPE_GLYPHS[scope], instances: instances[scope] || [], surfaces: [] }));
  // A section the reader has been told is unavailable must not also carry a scope
  // claim in the rail. The rail declares the scope of DISPLAYED values, and while
  // a polygon is active the barrio, planning-ámbito and ámbito-membership
  // readings are marked unavailable rather than recomputed, so their entries go
  // with them. Suppressing a claim states less; it never states anything false.
  const suppressed = polygonIsActiveGeometry()
    ? new Set(["OFFICIAL_BARRIO", "PLANNING_AMBITO", "LENS_INTERSECT_AMBITO"])
    : new Set();
  const spatial = k11ActiveSpatialComparison();
  const visibleEntries = spatial ? ["A", "B"].map((side) => {
    const area = spatial.areas[side];
    const scope = shapeScope(area.kind);
    return { scope, glyph: SCOPE_GLYPHS[scope], instances: [`${side} · ${shapeAreaText(area)}`] };
  }) : entries.filter((entry) => !suppressed.has(entry.scope));
  const line = freshnessLine(model);
  const signature = JSON.stringify([shellLanguage(), mode, visibleEntries.map((e) => [e.scope, e.instances]), line]);
  if (signature === shell.signature) return;
  shell.signature = signature;

  const list = document.getElementById("scopeRailList");
  list.dataset.mode = mode;
  // Data arrives asynchronously and re-renders the rail; keep keyboard focus on the
  // same entry so a reader tabbing through the rail is never dropped onto <body>.
  const focused = document.activeElement && list.contains(document.activeElement)
    ? [document.activeElement.dataset.scope, [...list.querySelectorAll("button")].indexOf(document.activeElement)]
    : null;
  list.textContent = "";
  for (const entry of visibleEntries) {
    const labels = entry.instances.length ? entry.instances : [null];
    for (const instance of labels) {
      const item = document.createElement("li");
      item.dataset.scope = entry.scope;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "scope-rail-item";
      button.dataset.scope = entry.scope;
      button.setAttribute("aria-haspopup", "dialog");
      const name = shellT(`scope.${entry.scope}`);
      button.setAttribute("aria-label", `${shellT("rail.open")} ${name}${instance ? ` ${instance}` : ""}`);
      const glyph = renderScopeGlyph([entry.scope]);
      const label = document.createElement("span");
      label.className = "scope-name";
      label.textContent = name;
      button.append(glyph, label);
      if (instance) {
        const detail = document.createElement("span");
        detail.className = "scope-instance";
        detail.textContent = instance;
        button.append(detail);
      }
      button.onclick = () => openEvidenceDrawer({ opener: button, scope: entry.scope });
      item.append(button);
      list.append(item);
    }
  }
  if (focused) {
    const buttons = [...list.querySelectorAll("button")];
    (buttons.find((node, index) => node.dataset.scope === focused[0] && index === focused[1]) || buttons.find((node) => node.dataset.scope === focused[0]))?.focus();
  }
  const freshness = document.getElementById("scopeRailFreshness");
  freshness.textContent = line;
  freshness.title = shellT("rail.oldest");
  freshness.onclick = () => openEvidenceDrawer({ opener: freshness });
}

// ------------------------------------------------------------------ drawer
function drawerDateText(field, value) {
  if (value !== null && value !== undefined) return String(value);
  return shellT(field === "retrieved_at" ? "date.notRecorded" : "date.notPublished");
}

// `verbatim` marks registry/publisher text: never translated, and annotated with
// its real language ("en" for English registry prose) so assistive tech reads it right.
function drawerRow(list, label, value, verbatim = null) {
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  if (value instanceof Node) dd.append(value);
  else dd.textContent = value;
  if (verbatim !== null) {
    dd.dataset.verbatim = "";
    if (verbatim) dd.lang = verbatim;
  }
  list.append(dt, dd);
}

function renderDrawerBody() {
  const body = document.getElementById("evidenceDrawerBody");
  const filter = shell.drawerFilter || {};
  body.textContent = "";
  const filterLine = document.getElementById("evidenceDrawerFilter");
  filterLine.textContent = filter.scope
    ? `${shellT("drawer.filter.scope")}: ${shellT(`scope.${filter.scope}`)}`
    : shellT("drawer.filter.all");
  if (filter.ambitoCode) filterLine.textContent += ` · ${shellT("planning.explorer.datasetProvenance")} · ${shellT("planning.explorer.inspected")}: ${filter.ambitoCode}`;
  if (!shell.registry) {
    const note = document.createElement("p");
    note.textContent = shellT(shell.registryFailed ? "rail.unavailable" : "date.loading");
    body.append(note);
    return;
  }
  const mode = shell.modes.currentMode();
  let surfaces = surfaceKeysFor(mode, currentFlags());
  if (filter.prefix) surfaces = surfaces.filter((key) => key.startsWith(filter.prefix));
  const spatial = k11ActiveSpatialComparison();
  const spatialScopes = spatial ? [...new Set(Object.values(spatial.areas).map((area) => shapeScope(area.kind)))] : [];
  const records = !spatial || !filter.scope || spatialScopes.includes(filter.scope)
    ? buildEvidenceRecords({ surfaces, registry: shell.registry, scope: spatial ? null : filter.scope || null }) : [];
  if (records.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = shellT("drawer.empty");
    body.append(empty);
    return;
  }
  const analyst = shell.reading === "analyst";
  for (const frozen of records) {
    const record = projectReading(frozen, shell.reading);
    const scopes = spatial ? spatialScopes.filter((scope) => !filter.scope || scope === filter.scope) : [record.scope];
    const row = spatial?.rows[record.surface.split(".").at(-1)];
    const card = document.createElement("section");
    card.className = "drawer-record";
    card.dataset.surface = record.surface;
    card.dataset.scope = scopes.join(" ");
    const heading = document.createElement("h3");
    const glyph = renderScopeGlyph(scopes);
    heading.append(glyph, document.createTextNode(shellT(`surface.${record.surface}`)));
    card.append(heading);
    const facts = document.createElement("dl");
    facts.className = "drawer-fields";
    drawerRow(facts, shellT("f.scope"), scopes.map((scope) => shellT(`scope.${scope}`)).join(" / "));
    const definition = spatial ? scopes.map((scope) => shell.registry.spatial_scopes?.analytical_scopes?.[scope]?.definition).join(" ")
      : record.scopeDefinition;
    if (analyst && definition) drawerRow(facts, shellT("f.scopeDefinition"), definition, "en");
    const unit = row ? shapeUnit(row.unit, false) : shellT(record.unit);
    drawerRow(facts, shellT("f.unit"), row?.basis === "density" ? `${unit} · ${shapeText("unit.density")}` : unit);
    drawerRow(facts, shellT("f.derivation"), spatial ? shapeText("evidence") : shellT(record.derivation));
    card.append(facts);
    for (const source of record.sources) {
      const block = document.createElement("div");
      block.className = "drawer-source";
      block.dataset.source = source.id;
      const title = document.createElement("h4");
      title.textContent = source.displayName; // our label: localised; the authority beside it is verbatim
      block.append(title);
      const fields = document.createElement("dl");
      fields.className = "drawer-fields";
      drawerRow(fields, shellT("f.authority"), source.authority || shellT("date.notPublished"), source.authority ? "" : null);
      drawerRow(fields, shellT("f.reference"), drawerDateText("reference_date", source.freshness.reference_date));
      drawerRow(fields, shellT("f.published"), drawerDateText("published_at", source.freshness.published_at));
      const spatialSource = row ? shapeSource(source.id, row) : null;
      drawerRow(fields, shellT("f.retrieved"), drawerDateText("retrieved_at", spatialSource?.freshness?.retrieved_at ?? source.freshness.retrieved_at));
      drawerRow(fields, shellT("f.frequency"), shellT(`freq.${source.freshness.update_frequency}`));
      drawerRow(fields, shellT("f.state"), shellT(`state.${source.freshness.source_state}`));
      if (analyst) {
        if (source.freshness.observed_cadence) drawerRow(fields, shellT("f.cadence"), source.freshness.observed_cadence);
        const route = [source.datasetUrl, source.artifact, source.builder].filter(Boolean).join(" · ");
        if (route) drawerRow(fields, shellT("f.route"), route, "");
        if (source.periodSemantics) drawerRow(fields, shellT("f.period"), source.periodSemantics, "en");
        if (source.freshnessEvidence) drawerRow(fields, shellT("f.freshnessEvidence"), source.freshnessEvidence, "en");
      }
      block.append(fields);
      if (source.changeDetectionProvenance) {
        const provenance = source.changeDetectionProvenance;
        const provenanceSection = document.createElement("section");
        provenanceSection.className = "drawer-change-provenance";
        const provenanceHeading = document.createElement("h5");
        provenanceHeading.textContent = shellT("planning.change.provenance");
        provenanceSection.append(provenanceHeading);
        for (const [side, sideKey] of [["previous", "planning.change.previousEdition"], ["current", "planning.change.currentEdition"]]) {
          const sideBlock = document.createElement("div");
          sideBlock.className = "drawer-change-edition";
          const sideHeading = document.createElement("h6");
          const sideDate = provenance.editions?.[side]?.S1?.reference_date;
          sideHeading.textContent = `${shellT(sideKey)} · ${planningDate(sideDate) || "—"}`;
          sideBlock.append(sideHeading);
          const editions = provenance.editions?.[side] || {};
          for (const family of ["S1", "S2"]) {
            const edition = editions[family];
            if (!edition) continue;
            const editionTitle = document.createElement("p");
            editionTitle.textContent = `${family} · ${edition.resource_id || "—"}`;
            const editionFacts = document.createElement("dl");
            editionFacts.className = "drawer-fields";
            drawerRow(editionFacts, shellT("planning.change.fingerprint"), edition.sha256 || "—", "en");
            drawerRow(editionFacts, shellT("planning.change.schemaEra"), edition.schema_era || "—", "en");
            drawerRow(editionFacts, shellT("planning.change.source"), edition.resource_url || "—", "en");
            drawerRow(editionFacts, shellT("planning.change.retrieved"), edition.retrieved_at || "—", "en");
            sideBlock.append(editionTitle, editionFacts);
          }
          provenanceSection.append(sideBlock);
        }
        const absenceReference = provenance.absence_reason_reference;
        if (absenceReference) {
          const annexBlock = document.createElement("div");
          annexBlock.className = "drawer-change-edition";
          const annexHeading = document.createElement("h6");
          annexHeading.textContent = shellT("planning.change.absenceReasonSource");
          annexBlock.append(annexHeading);
          const annexFacts = document.createElement("dl");
          annexFacts.className = "drawer-fields";
          drawerRow(annexFacts, shellT("planning.change.source"), `${absenceReference.resource_id || "—"} · ${absenceReference.resource_url || "—"}`, "en");
          drawerRow(annexFacts, shellT("planning.change.absenceReasonSource"), absenceReference.title || "—", "es");
          annexBlock.append(annexFacts);
          provenanceSection.append(annexBlock);
        }
        block.append(provenanceSection);
      }
      // The ceiling is registry text carried VERBATIM, in both readings and in both
      // document languages: only our label around it is localised.
      const ceiling = document.createElement("p");
      ceiling.className = "drawer-ceiling";
      const label = document.createElement("b");
      label.textContent = shellT("f.ceiling");
      const ceilingText = document.createElement("span");
      ceilingText.lang = "en";
      ceilingText.dataset.verbatim = "";
      ceilingText.textContent = source.interpretationCeiling;
      ceiling.append(label, ceilingText);
      block.append(ceiling);
      card.append(block);
    }
    body.append(card);
  }
}

function openEvidenceDrawer({ opener = document.activeElement, scope = null, prefix = null, focusSection = null, ambitoCode = null } = {}) {
  const dialog = document.getElementById("evidenceDrawer");
  shell.drawerFilter = { scope, prefix, ambitoCode };
  shell.drawerOpener = opener;
  // The opener is remembered by IDENTITY as well as by node. An artifact that
  // finishes loading while the drawer is open re-renders the rail and detaches
  // the exact button that opened it (K6's planning artifacts are the first ones
  // large enough to land mid-interaction). Without a key, focus on close falls
  // wherever the engine happens to leave it — in practice, inside the dialog
  // that just closed.
  shell.drawerOpenerKey = opener
    ? {
        id: opener.id || null,
        scope: (opener.dataset && opener.dataset.scope) || null,
        prefix: (opener.dataset && opener.dataset.evidencePrefix) || null,
      }
    : null;
  renderDrawerBody();
  for (const button of dialog.querySelectorAll(".reading-btn")) {
    button.setAttribute("aria-pressed", String(button.dataset.reading === shell.reading));
  }
  if (!dialog.open) dialog.showModal();
  if (focusSection) document.getElementById(focusSection).scrollIntoView({ block: "start" });
  else dialog.scrollTop = 0;
}

const evidenceDrawer = document.getElementById("evidenceDrawer");
document.getElementById("evidenceDrawerClose").onclick = () => evidenceDrawer.close();
// Backdrop click closes; Escape is native <dialog> behaviour.
evidenceDrawer.addEventListener("click", (event) => { if (event.target === evidenceDrawer) evidenceDrawer.close(); });
// Focus returns to the opener — or, if a re-render replaced it, to the nearest
// equivalent control — so keyboard users never land on <body>.
// The nearest LIVE equivalent of a re-rendered opener: the same element by id,
// else the rail control for the same analytical scope, else the per-value
// evidence control for the same surface prefix, else the rail's freshness
// control. A keyboard reader is never dropped onto <body> or left inside the
// dialog that just closed.
function resolveDrawerOpener(key) {
  if (key) {
    if (key.id) {
      const byId = document.getElementById(key.id);
      if (byId) return byId;
    }
    if (key.scope) {
      const byScope = document.querySelector(`#scopeRailList .scope-rail-item[data-scope="${key.scope}"]`);
      if (byScope) return byScope;
    }
    if (key.prefix) {
      const byPrefix = document.querySelector(`.evidence-link[data-evidence-prefix="${key.prefix}"]`);
      if (byPrefix) return byPrefix;
    }
  }
  return document.getElementById("scopeRailFreshness");
}

evidenceDrawer.addEventListener("close", () => {
  let target = shell.drawerOpener;
  if (!target || !document.contains(target)) target = resolveDrawerOpener(shell.drawerOpenerKey);
  shell.drawerOpener = null;
  shell.drawerOpenerKey = null;
  if (!target || typeof target.focus !== "function") return;
  target.focus();
  // Again after the engine's own modal focus restoration, which can run after
  // this event: when its remembered target has been detached it leaves focus
  // inside the closed dialog, and the synchronous call above would be undone.
  requestAnimationFrame(() => {
    if (document.contains(target)) target.focus();
  });
});
// The ONE reading preference (citizen | analyst), shared by the evidence drawer
// and the question answer card.
function setShellReading(reading) {
  shell.reading = reading;
  for (const other of evidenceDrawer.querySelectorAll(".reading-btn")) {
    other.setAttribute("aria-pressed", String(other.dataset.reading === reading));
  }
  renderDrawerBody();
  k11ScheduleUrlCommit();
}
for (const button of evidenceDrawer.querySelectorAll(".reading-btn")) {
  button.onclick = () => {
    setShellReading(button.dataset.reading);
    questionExplorerNotify();
  };
}
for (const button of document.querySelectorAll(".evidence-route")) {
  button.onclick = () => openEvidenceDrawer({ opener: button });
}
for (const button of document.querySelectorAll(".evidence-link")) {
  button.onclick = () => openEvidenceDrawer({ opener: button, prefix: button.dataset.evidencePrefix });
}

// ---------------------------------------------------- product-authored copy
// Surfaces that predate the shared i18n layer build their English inside pure,
// tested models. js/legacy-copy.js maps each PRODUCT-AUTHORED phrase to Spanish;
// this applier is the single place that mapping meets the DOM, for visible text
// AND accessibility copy (aria-label, title, ...). English is the source text:
// every translated node remembers it, so switching back restores it exactly.
// Official / publisher values live under [data-verbatim] and are never touched.
const COPY_ATTRIBUTES = ["aria-label", "aria-description", "title", "placeholder", "alt"];
const copyState = { observer: null };

function copyRejects(el) {
  return el.closest("script,style,[data-verbatim]") !== null;
}
function localizeTextNode(node) {
  const parent = node.parentElement;
  // Map internals (cluster counts, POI names, halo numerals) are data, not UI copy.
  if (!parent || copyRejects(parent)) return;
  if (parent.closest(".leaflet-pane") && !parent.closest(".leaflet-tooltip,.leaflet-popup")) return;
  const current = node.nodeValue;
  if (node.__es !== undefined && current === node.__es) return;
  const translated = localizeCopyEs(current);
  if (translated !== current) { node.__en = current; node.__es = translated; node.nodeValue = translated; }
  else { delete node.__en; delete node.__es; }
  // A provenance line our catalogue left alone is publisher / registry wording: it
  // keeps its own language, and says so. (Sentences we author are translated.)
  if (parent.hasAttribute("data-provenance-line")) {
    if (translated === current && /[A-Za-z]{4}/.test(current)) parent.setAttribute("lang", "en");
    else parent.removeAttribute("lang");
  }
}
function localizeAttribute(el, name) {
  if (!el.hasAttribute(name) || copyRejects(el)) return;
  const current = el.getAttribute(name);
  const store = (el.__attr ||= {});
  if (store[name] && current === store[name].es) return;
  const translated = localizeCopyEs(current);
  if (translated !== current) { store[name] = { en: current, es: translated }; el.setAttribute(name, translated); }
  else delete store[name];
}
function localizeTree(root) {
  if (root.nodeType === 3) { localizeTextNode(root); return; }
  if (root.nodeType !== 1 || copyRejects(root)) return;
  for (const name of COPY_ATTRIBUTES) localizeAttribute(root, name);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.nodeType === 1 && copyRejects(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3) localizeTextNode(node);
    else for (const name of COPY_ATTRIBUTES) localizeAttribute(node, name);
  }
}
function restoreCopy() {
  for (const line of document.querySelectorAll("[data-provenance-line][lang]")) line.removeAttribute("lang");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3 && node.__en !== undefined) {
      if (node.nodeValue === node.__es) node.nodeValue = node.__en;
      delete node.__en; delete node.__es;
    } else if (node.nodeType === 1 && node.__attr) {
      for (const [name, pair] of Object.entries(node.__attr)) {
        if (node.getAttribute(name) === pair.es) node.setAttribute(name, pair.en);
      }
      delete node.__attr;
    }
  }
}
function applyCopyLanguage() {
  copyState.observer?.disconnect();
  copyState.observer = null;
  if (shellLanguage() !== "es") { restoreCopy(); return; }
  localizeTree(document.body);
  copyState.observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") record.addedNodes.forEach(localizeTree);
      else if (record.type === "characterData") localizeTextNode(record.target);
      else if (record.type === "attributes") localizeAttribute(record.target, record.attributeName);
    }
  });
  copyState.observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: COPY_ATTRIBUTES });
}

applyShellCopy();
renderModeUi();
applyCopyLanguage();

const PANEL_SIZE_STORAGE_KEY = "madrid-tourism-intelligence-lens:analysis-panel-size:v1";
const analysisPanel = document.querySelector(".panel");
const panelResizeHandle = document.getElementById("panelResizeHandle");

// Desktop edge tabs: each side panel can be hidden to read the whole map. The
// panels use display:none while hidden, so every geometry check that already
// skips a zero-width panel keeps working; scroll position is restored on show.
const railToggle = document.getElementById("railToggle");
const panelToggle = document.getElementById("panelToggle");
function positionEdgeToggles() {
  const collapsed = document.body.classList.contains("panel-collapsed");
  if (window.innerWidth <= 850) {
    panelToggle.style.removeProperty("right");
    return;
  }
  const right = collapsed ? 0 : Math.max(0, Math.round(document.documentElement.clientWidth - analysisPanel.getBoundingClientRect().left));
  panelToggle.style.right = `${right}px`;
}
function syncEdgeToggleLabels() {
  const railToggle = document.getElementById("railToggle"), panelToggle = document.getElementById("panelToggle");
  const railOpen = !document.body.classList.contains("rail-collapsed");
  const panelOpen = !document.body.classList.contains("panel-collapsed") && !(mobileRailMedia.matches && !mobileRail.hidden);
  railToggle.setAttribute("aria-expanded", String(railOpen));
  railToggle.setAttribute("aria-label", shellT(railOpen ? "edge.hideLayers" : "edge.showLayers"));
  railToggle.title = railToggle.getAttribute("aria-label");
  panelToggle.setAttribute("aria-expanded", String(panelOpen));
  panelToggle.setAttribute("aria-label", shellT(panelOpen ? "edge.hideAnalysis" : "edge.showAnalysis"));
  panelToggle.title = panelToggle.getAttribute("aria-label");
  if (window.innerWidth > 850) panelToggle.setAttribute("aria-keyshortcuts", "]");
  else panelToggle.removeAttribute("aria-keyshortcuts");
}
function setEdgePanelOpen(which, open) {
  const isRail = which === "rail";
  const node = isRail ? document.getElementById("layerRail") : analysisPanel;
  const className = isRail ? "rail-collapsed" : "panel-collapsed";
  const wasCollapsed = document.body.classList.contains(className);
  if (!open) {
    node.dataset.edgeScrollTop = String(node.scrollTop);
    if (node.contains(document.activeElement)) (isRail ? railToggle : panelToggle).focus({ preventScroll: true });
  }
  document.body.classList.toggle(className, !open);
  if (open && wasCollapsed) node.scrollTop = Number(node.dataset.edgeScrollTop) || 0;
  syncEdgeToggleLabels();
  positionPanelResizeHandle();
}
railToggle.addEventListener("click", () => setEdgePanelOpen("rail", document.body.classList.contains("rail-collapsed")));
panelToggle.addEventListener("click", () => {
  const opening = panelToggle.getAttribute("aria-expanded") === "false";
  if (mobileRailMedia.matches) setMobileRailOpen(false);
  setEdgePanelOpen("panel", opening);
});
document.addEventListener("keydown", (event) => {
  if ((event.key !== "[" && event.key !== "]") || event.ctrlKey || event.metaKey || event.altKey || window.innerWidth <= 850) return;
  const target = event.target;
  if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
  event.preventDefault();
  if (event.key === "[") setEdgePanelOpen("rail", document.body.classList.contains("rail-collapsed"));
  else setEdgePanelOpen("panel", document.body.classList.contains("panel-collapsed"));
});

// The analysis panel remains the scroll container (including sticky headings and
// per-mode scroll state). Position its separate grip at the *visible* corner.
function positionPanelResizeHandle() {
  positionEdgeToggles();
  if (window.innerWidth <= 850) {
    panelResizeHandle.classList.remove("is-positioned");
    return;
  }
  if (document.body.classList.contains("panel-collapsed")) {
    panelResizeHandle.classList.remove("is-positioned");
    return;
  }
  const rect = analysisPanel.getBoundingClientRect();
  panelResizeHandle.style.left = `${Math.round(rect.left - 14)}px`;
  panelResizeHandle.style.top = `${Math.round(rect.bottom - 36)}px`;
  panelResizeHandle.classList.add("is-positioned");
}

function panelResizeLimits() {
  const compact = window.innerWidth <= 1100;
  const minWidth = compact ? 340 : 390;
  const reservedLeft = compact ? 250 : 276;
  const maxWidth = Math.max(minWidth, Math.min(680, window.innerWidth - reservedLeft));
  const minHeight = 360;
  const top = analysisPanel.getBoundingClientRect().top;
  const maxHeight = Math.max(minHeight, window.innerHeight - top - 18);
  return { minWidth, maxWidth, minHeight, maxHeight };
}

function clampPanelSize(width, height) {
  const limits = panelResizeLimits();
  return {
    width: Math.min(limits.maxWidth, Math.max(limits.minWidth, width)),
    height: Math.min(limits.maxHeight, Math.max(limits.minHeight, height)),
  };
}

function applyPanelSize(width, height, persist = false) {
  if (window.innerWidth <= 850) {
    analysisPanel.style.removeProperty("--analysis-panel-width");
    analysisPanel.style.removeProperty("--analysis-panel-height");
    return;
  }
  const next = clampPanelSize(width, height);
  analysisPanel.style.setProperty("--analysis-panel-width", `${Math.round(next.width)}px`);
  analysisPanel.style.setProperty("--analysis-panel-height", `${Math.round(next.height)}px`);
  positionPanelResizeHandle();
  if (persist) {
    try {
      localStorage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(next));
    } catch (_) {
      // Storage can be unavailable in privacy-restricted browser contexts.
    }
  }
}

function restorePanelSize() {
  if (window.innerWidth <= 850) return;
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_SIZE_STORAGE_KEY) || "null");
    if (Number.isFinite(saved?.width) && Number.isFinite(saved?.height)) {
      applyPanelSize(saved.width, saved.height, false);
    }
  } catch (_) {
    // Keep the CSS default size when stored state is unavailable or invalid.
  }
}

function resetPanelSize() {
  analysisPanel.style.removeProperty("--analysis-panel-width");
  analysisPanel.style.removeProperty("--analysis-panel-height");
  positionPanelResizeHandle();
  try {
    localStorage.removeItem(PANEL_SIZE_STORAGE_KEY);
  } catch (_) {
    // The CSS default remains the reset state even without storage access.
  }
}

let panelResizeState = null;
panelResizeHandle.addEventListener("pointerdown", (event) => {
  if (window.innerWidth <= 850) return;
  event.preventDefault();
  const rect = analysisPanel.getBoundingClientRect();
  panelResizeState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    width: rect.width,
    height: rect.height,
  };
  panelResizeHandle.setPointerCapture(event.pointerId);
  analysisPanel.classList.add("panel-resizing");
});

panelResizeHandle.addEventListener("pointermove", (event) => {
  if (!panelResizeState || event.pointerId !== panelResizeState.pointerId) return;
  const width = panelResizeState.width + (panelResizeState.startX - event.clientX);
  const height = panelResizeState.height + (event.clientY - panelResizeState.startY);
  applyPanelSize(width, height, false);
});

function finishPanelResize(event) {
  if (!panelResizeState || event.pointerId !== panelResizeState.pointerId) return;
  const rect = analysisPanel.getBoundingClientRect();
  panelResizeState = null;
  analysisPanel.classList.remove("panel-resizing");
  applyPanelSize(rect.width, rect.height, true);
}

panelResizeHandle.addEventListener("pointerup", finishPanelResize);
panelResizeHandle.addEventListener("pointercancel", finishPanelResize);
panelResizeHandle.addEventListener("dblclick", resetPanelSize);
panelResizeHandle.addEventListener("keydown", (event) => {
  if (window.innerWidth <= 850) return;
  const step = event.shiftKey ? 48 : 24;
  const rect = analysisPanel.getBoundingClientRect();
  let width = rect.width;
  let height = rect.height;
  if (event.key === "ArrowLeft") width += step;
  else if (event.key === "ArrowRight") width -= step;
  else if (event.key === "ArrowDown") height += step;
  else if (event.key === "ArrowUp") height -= step;
  else if (event.key === "Home") {
    resetPanelSize();
    return;
  } else {
    return;
  }
  event.preventDefault();
  applyPanelSize(width, height, true);
});

window.addEventListener("resize", () => {
  syncEdgeToggleLabels();
  if (window.innerWidth <= 850) {
    analysisPanel.style.removeProperty("--analysis-panel-width");
    analysisPanel.style.removeProperty("--analysis-panel-height");
    positionPanelResizeHandle();
    return;
  }
  const rect = analysisPanel.getBoundingClientRect();
  applyPanelSize(rect.width, rect.height, false);
  positionPanelResizeHandle();
});
// Also follow CSS/layout-driven panel size changes (e.g. viewport safe areas).
if (typeof ResizeObserver !== "undefined") {
  const panelResizeObserver = new ResizeObserver(positionPanelResizeHandle);
  panelResizeObserver.observe(analysisPanel);
}
restorePanelSize();
syncEdgeToggleLabels();
positionPanelResizeHandle();

async function boot() {
  // A required artifact that 404s used to reach `r.json()` and reject with an
  // opaque parse error, taking the whole of boot() down with it. Name the failure
  // instead, so a mis-served path is diagnosable rather than silent.
  const required = (url) =>
    fetch(url).then((r) => {
      if (!r.ok) throw new Error(`boot: required artifact ${url} responded ${r.status}`);
      return r.json();
    });
  // INDEPENDENT OF THE POI PIPELINE, DELIBERATELY. This artifact is started here
  // but awaited on its own below, outside the Promise.all of the required ones.
  // Pedestrian evidence has no dependency on snapshot_poi / HATI, so a failure in
  // those must not decide whether the pedestrian layer is offered — and a
  // rejection inside a shared Promise.all would skip the wiring entirely.
  const pedestrianRequest = fetch("data/pedestrian_activity.json?v=20260928-21", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { available: false, stations: [] }))
    .catch(() => ({ available: false, stations: [] }));

  // EVERY REQUEST IS IN FLIGHT BEFORE ANYTHING IS AWAITED. Awaiting the
  // pedestrian artifact before even issuing these would serialise two network
  // round trips and push the first POI render later for every visitor — the
  // decoupling above is about failure independence, not about ordering the
  // network.
  const requiredRequests = Promise.all([
    required("data/snapshot_poi.json"),
    fetch("data/runtime_poi.json?v=20260928-18")
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})),
    required("data/hati_assets.json"),
    required("data/hati_provenance.json?v=20260928-11"),
  ]);

  // ORDERING IS LOAD-BEARING. The pedestrian control is settled BEFORE the
  // required artifacts and the heavy `loadAllLayers` await below. Previously this
  // block sat after both, so any throw upstream left the toggle in its markup
  // state — enabled, with zero stations — and a user could switch on an empty
  // layer with nothing reported.
  const pedestrianData = await pedestrianRequest;
  pedestrianMeta = pedestrianData || {};
  pedestrianStations = Array.isArray(pedestrianData?.stations)
    ? pedestrianData.stations.map((p) => ({ ...p, type: "pedestrian", provenance: "published" }))
    : [];
  pedestrianCounterLocations = Array.isArray(pedestrianData?.counterLocations)
    ? pedestrianData.counterLocations.map((p) => ({ ...p, type: "pedestrian" }))
    : [];
  const pedestrianEditionState = pedestrianData?.editionState || pedestrianData?.source?.publicationState;
  pedestrianStatus = pedestrianStations.length
    ? (pedestrianEditionState === "historical" || pedestrianEditionState === "historical_lkg" ? "historical" : "published")
    : pedestrianCounterLocations.length ? "locations_only" : "unavailable";
  renderPedestrianActivity();
  renderPedestrianLayerAvailability();

  const [snapshotPOI, runtimePOI, hatiAssetsData, hatiProvenance] = await requiredRequests;

  hatiAssets = hatiAssetsData;
  hatiSourceVersion = hatiProvenance.source_commit_sha ?? null;
  hatiStudyArea = hatiProvenance.study_area || null;
  hatiStudyDate = hatiProvenance.study_date || null;
  drawHatiStudyArea();
  hatiAssets.forEach((a) => addMarker(hatiPointFor(a, timestep)));

  const { points, layerStatus: status, extraction, composition, sourceVersions } = await loadAllLayers(snapshotPOI, runtimePOI);
  poiPoints = points;
  layerStatus = status;
  runtimeLayerMetadata = runtimePOI?.status || {};
  loadedPoiSourceStatus = status;
  loadedPoiVersion = runtimePOI.generatedAt ?? null;
  loadedPoiLiveRetrievedAt = new Date().toISOString();
  railExtractionRecord = extraction?.rail ?? null;
  stayComposition = composition?.stay ?? null;
  loadedStayRegisterVersion = sourceVersions?.stay ?? null;
  deploymentPoiRecordsReady = true;
  renderDeploymentPoiCount();
  renderRailNetworkMapControls(points);
  renderBikeLayerAvailability();

  parkPoints = (runtimePOI?.layers?.park || []).map((p) => ({
    ...p,
    type: "park",
    provenance: "published",
  }));
  parkStatus = parkPoints.length ? "published" : "unavailable";
  renderParkContext();

  const parkToggle = document.querySelector('[data-layer="park"]');
  if (parkToggle) {
    parkToggle.disabled = parkStatus === "unavailable";
    parkToggle.title =
      parkStatus === "unavailable"
        ? "Principal parks context unavailable in this deployment"
        : "Show principal municipal parks and gardens as context";
  }

  const stayFilter = document.getElementById("stayKindFilter");
  const stayKinds = new Map();
  points
    .filter((p) => p.type === "stay" && p.stayKind)
    .forEach((p) => stayKinds.set(p.stayKind, (stayKinds.get(p.stayKind) || 0) + 1));
  stayFilter.querySelectorAll("option[data-kind]").forEach((option) => {
    const count = stayKinds.get(option.dataset.kind) || 0;
    option.disabled = count === 0;
    option.textContent = `${option.dataset.label} · ${count}`;
  });
  stayFilter.disabled = stayKinds.size === 0;
  stayFilter.title = stayKinds.size
    ? "Filter the official accommodation layer by its register category"
    : "Accommodation type metadata unavailable in the current fallback";

  // Each rail network carries its own count, read from the published layer
  // itself. A network with no station in this deployment is offered as a
  // disabled option with its zero, never hidden: an absent network is a fact
  // about the published layer, and hiding it would make it unreadable.
  const railFilter = document.getElementById("railModeFilter");
  const railModes = countRailModes(points);
  railFilter.querySelectorAll("option[data-mode]").forEach((option) => {
    const count = railModes.get(option.dataset.mode) || 0;
    option.disabled = count === 0;
    option.textContent = `${option.dataset.label} · ${count}`;
  });
  const railModesPresent = [...railModes.values()].filter(Boolean).length;
  railFilter.disabled = railModesPresent < 2;
  railFilter.title = railModesPresent >= 2
    ? "Represent Metro and Cercanías together or one network on its own"
    : "Only one rail network is present in this deployment";

  renderPoiLayers();

  renderLayerSourceNote();
  refresh();

  // K11 (#73): the operational layers and the Lens surfaces are on screen, so the
  // interface dimensions of a shared reading can be restored now. The ámbito and
  // baseline dimensions wait for the planning index (phase 2, below).
  k11ApplyRestorePhase1();
  histApplyRestore();

  // Administrative context loads after the operational layers are on screen:
  // the canonical geography is ~2.5 MB and must never delay the first paint of
  // the map. It is parsed and indexed exactly once, then reused.
  spatialGeographyReady = loadAreaContext();
  spatialGeographyReady.finally(loadHospitalityContext);
  // The planning artifacts load on their own track, for the same reason: the
  // ambito evidence and the administrative registers are different publishers
  // with different universes, and one must never cost the other.
  // K11: the ámbito/baseline dimensions of a shared reading restore once the
  // planning index is ready (or has failed), so an ámbito code is never rejected
  // merely because its official geometry has not finished loading yet.
  loadPlanningContext().finally(() => k11ApplyRestorePhase2());
  // Started separately and never awaited together with the area context: the two
  // surfaces describe different things, from different publishers, and must fail
  // independently of each other.
  loadDestinationContext();
  // K11: the domestic-origin source month restores once its own artifact has
  // loaded (or failed) — independently of the planning track — so a shared CITY
  // month is validated against the real published set, never silently defaulted.
  loadDomesticOrigins().finally(() => k11ApplyOriginMonthRestore());
}

boot();

// ===================================================================== K10 ====
// Ámbito comparison in COMPARE (#72). A SECOND comparison scope that reads the
// one authoritative state from js/ambito-comparison.js (classic-script globals)
// and the committed K6/K7 evidence via the ESM adapter. It never touches the
// Lens-circle surfaces, handlers, dragging, halo or licence popups: the circle
// surfaces and this block are gated by `#compareLine[data-compare-scope]` and
// never both show, so an ámbito comparison can never be mistaken for a Lens one.
const ambitoCompare = {
  scope: "LENS",
  a: null,
  b: null,
  pending: "A",
  adapter: null,
  prevArtifact: null,
  polygons: null,
  populated: false,
};

function ambitoT(key) {
  if (typeof AMBITO_COMPARISON_DICTIONARIES === "undefined") return key;
  const dict = AMBITO_COMPARISON_DICTIONARIES[shellLanguage()] || AMBITO_COMPARISON_DICTIONARIES.en;
  return dict[key] ?? AMBITO_COMPARISON_DICTIONARIES.en[key] ?? key;
}
function ambitoNum(value) {
  return Number(value).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB");
}
function ambitoSideText(side) {
  if (side.state === "PUBLISHED") return ambitoNum(side.value);
  const es = shellLanguage() === "es";
  if (side.state === "MULTIPLE_ROWS_NOT_COMBINED") return es ? "varias filas" : "multiple rows";
  if (side.state === "NOT_PUBLISHED_IN_EDITION") return es ? "no en la edición" : "not in edition";
  return es ? "no publicado" : "not published";
}

function ambitoCodeList() {
  if (planningState !== "ready" || !planningModel.index) return [];
  return planningModel.index.entries.map((entry) => entry.code);
}

// Is this an EXACT official code of the committed universe? Selection accepts
// only an exact code; anything else is treated as no selection (never coerced to
// a near match — the -RP discipline forbids normalisation).
function isKnownAmbitoCode(code) {
  if (!code) return false;
  if (!ambitoCompare.codeSet) ambitoCompare.codeSet = new Set(ambitoCodeList());
  return ambitoCompare.codeSet.has(code);
}

function populateAmbitoSelects() {
  if (ambitoCompare.populated) return;
  const codes = ambitoCodeList();
  if (codes.length === 0) return;
  ambitoCompare.codeSet = new Set(codes);
  const datalist = document.getElementById("ambitoCodeDatalist");
  if (!datalist) return;
  datalist.replaceChildren();
  for (const code of codes) {
    const opt = document.createElement("option");
    opt.value = code;
    datalist.append(opt);
  }
  ambitoCompare.populated = true;
}

function setCompareScope(scope) {
  if (ambitoCompare.scope !== scope) resetMapTool({ keepRequested: true });
  ambitoCompare.scope = scope;
  renderSpatialToolbar();
  renderPolygonOnMap();
  const line = document.getElementById("compareLine");
  if (line) line.dataset.compareScope = scope;
  const lensBtn = document.getElementById("compareScopeLens");
  const ambBtn = document.getElementById("compareScopeAmbito");
  if (lensBtn) lensBtn.setAttribute("aria-pressed", String(scope === "LENS"));
  if (ambBtn) ambBtn.setAttribute("aria-pressed", String(scope === "AMBITO"));
  const block = document.getElementById("ambitoCompare");
  if (block) block.hidden = scope !== "AMBITO";
  if (scope === "AMBITO") {
    populateAmbitoSelects();
    // Switching INTO ámbito scope invalidates any lingering Lens-circle baseline, so a
    // captured circle baseline can never silently survive a scope switch.
    if (typeof resetSpatialBaseline === "function") resetSpatialBaseline();
    renderAmbitoCompare();
  } else {
    clearAmbitoComparePolygons();
  }
  renderScopeRail();
  k11ScheduleUrlCommit();
}

function handleAmbitoCompareMapClick(latlng) {
  if (!shell.modes || shell.modes.currentMode() !== "COMPARE") return false;
  if (ambitoCompare.scope !== "AMBITO") return false;
  if (planningState !== "ready" || !planningModel.index || !planningModel.module) return false;
  const res = planningModel.index.ambitoContaining(latlng.lng, latlng.lat);
  const hint = document.getElementById("ambitoPickHint");
  if (!res || res.state !== planningModel.module.AMBITO_STATE.RESOLVED) {
    if (hint) hint.textContent = shellLanguage() === "es"
      ? "Ese punto no está dentro de ningún ámbito oficial."
      : "That point is not inside any official ámbito.";
    return true; // consumed: the Lens is NOT moved in ámbito-select mode
  }
  const slot = ambitoCompare.pending;
  if (slot === "A") ambitoCompare.a = res.ambitoCode;
  else ambitoCompare.b = res.ambitoCode;
  const sel = document.getElementById(slot === "A" ? "ambitoSelectA" : "ambitoSelectB");
  if (sel) sel.value = res.ambitoCode;
  ambitoCompare.pending = slot === "A" ? "B" : "A";
  renderAmbitoCompare();
  return true;
}

async function ensureAmbitoAdapter() {
  if (ambitoCompare.adapter) return ambitoCompare.adapter;
  try {
    ambitoCompare.adapter = await import(moduleUrl("ambito-comparison-adapter.js"));
    if (planningModel.changePair) {
      ambitoCompare.prevArtifact = ambitoCompare.adapter.reconstructPreviousStateArtifact({
        change_detection: planningModel.changePair,
      });
    }
  } catch (error) {
    console.warn("ámbito comparison adapter unavailable", error);
    ambitoCompare.adapter = null;
  }
  return ambitoCompare.adapter;
}

function clearAmbitoComparePolygons() {
  if (ambitoCompare.polygons) {
    for (const layer of ambitoCompare.polygons) map.removeLayer(layer);
    ambitoCompare.polygons = null;
  }
}

function renderAmbitoComparePolygons() {
  clearAmbitoComparePolygons();
  if (ambitoCompare.scope !== "AMBITO" || planningState !== "ready" || !planningModel.index) return;
  const layers = [];
  const draw = (code, which) => {
    const feature = planningModel.index.featureFor(code);
    if (!feature) return;
    const isB = which === "B";
    const layer = L.geoJSON(feature, {
      pane: "planningPane",
      interactive: false,
      ambitoSide: which,
      style: () => ({
        color: isB ? "#43d7ff" : "#9ccdff",
        weight: 3,
        opacity: 0.95,
        dashArray: isB ? "7 5" : null,
        fill: true,
        fillColor: isB ? "#43d7ff" : "#3da8ff",
        fillOpacity: 0.1,
      }),
    }).addTo(map);
    layers.push(layer);
    const label = L.tooltip({ permanent: true, direction: "center", className: "planning-ambito-label", interactive: false, opacity: 1 })
      .setLatLng(layer.getBounds().getCenter())
      .setContent(`${which} · ${code}`)
      .addTo(map);
    layers.push(label);
  };
  if (ambitoCompare.a) draw(ambitoCompare.a, "A");
  if (ambitoCompare.b) draw(ambitoCompare.b, "B");
  ambitoCompare.polygons = layers;
  if (mapNavigationOpen) renderMapNavigation();
}

// The reference date of one metric side from ITS OWN source family — S1
// development-state for phase/surface, S2 available-buildability for buildability.
function ambitoSideDate(side, familyKey) {
  const date = side && side.edition && side.edition[familyKey] ? side.edition[familyKey].referenceDate : null;
  return date ? planningDate(date) : shellT("date.notPublished");
}

// A focusable metric control, reused by the categorical list and the quantity
// table so the Bridge reading can focus/lock any of the nine canonical metrics.
function ambitoMetricButton(metricId) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ambito-metric-focus";
  button.dataset.ambitoMetric = metricId;
  button.setAttribute("aria-pressed", String(ambitoCompare.lockedMetric === metricId));
  button.textContent = ambitoT(`metric.${metricId}`);
  return button;
}

function renderAmbitoModel(model) {
  ambitoCompare.lastModel = model;
  const body = document.getElementById("ambitoCompareBody");
  const refusalEl = document.getElementById("ambitoCompareRefusal");
  if (!body || !refusalEl) return;
  // Cross-scope refusal: an ámbito and a Lens circle are different scopes.
  if (model.comparable === false) {
    refusalEl.hidden = false;
    refusalEl.textContent = ambitoT(`refusal.${model.refusal ? model.refusal.reasonCode : "cross-scope"}`);
    body.hidden = true;
    return;
  }
  refusalEl.hidden = true;
  body.hidden = false;

  // Identity: both source-family reference dates (S1 phases/surface, S2 build).
  const setId = (codeId, denomId, dateId, side) => {
    setText(codeId, side.ambitoCode || "—");
    setText(denomId, side.denomination || "");
    const s1 = ambitoSideDate(side, "developmentState");
    const s2 = ambitoSideDate(side, "availableBuildability");
    const es = shellLanguage() === "es";
    setText(dateId, es ? `fases ${s1} · edificabilidad ${s2}` : `phases ${s1} · buildability ${s2}`);
  };
  setId("ambitoIdACode", "ambitoIdADenom", "ambitoIdADate", model.a);
  setId("ambitoIdBCode", "ambitoIdBDenom", "ambitoIdBDate", model.b);

  const rows = ambitoComparisonRows(model);

  // Categorical phases: two verbatim states + SAME/DIFFERENT, no arrow/sign/delta.
  const catList = document.getElementById("ambitoCatItems");
  catList.replaceChildren();
  for (const metric of rows.filter((m) => m.kind === METRIC_KIND.CATEGORICAL)) {
    const li = document.createElement("li");
    li.className = "ambito-cat-item";
    li.dataset.metric = metric.id;
    const field = document.createElement("span");
    field.className = "ambito-cat-field";
    field.append(ambitoMetricButton(metric.id));
    const values = document.createElement("span");
    values.className = "ambito-cat-values";
    const aVal = document.createElement("b");
    aVal.dataset.verbatim = "";
    aVal.textContent = metric.a.sourceValue ?? "—";
    const bVal = document.createElement("b");
    bVal.dataset.verbatim = "";
    bVal.textContent = metric.b.sourceValue ?? "—";
    values.append(document.createTextNode("A "), aVal, document.createTextNode(" · B "), bVal);
    if (metric.relation === "INDETERMINATE" && metric.indeterminateReasonCode) {
      const reason = document.createElement("small");
      reason.className = "ambito-reason";
      reason.textContent = ambitoT(`withheld.${metric.indeterminateReasonCode}`);
      values.append(document.createTextNode(" · "), reason);
    }
    const rel = document.createElement("span");
    rel.className = "ambito-rel";
    rel.dataset.relation = metric.relation;
    rel.textContent = ambitoT(`relation.${metric.relation}`);
    li.append(field, rel, values);
    catList.append(li);
  }

  // Quantities: B − A in m² only when comparable; otherwise the withheld reason.
  // Each comparable row also shows a WITHIN-METRIC visual (two bars normalised to
  // that metric's own max). Each metric has its own reference: bars are never
  // shared across metrics, and categorical phases get no bar.
  const qtyRows = document.getElementById("ambitoQtyRows");
  qtyRows.replaceChildren();
  for (const metric of rows.filter((m) => m.kind === METRIC_KIND.QUANTITY)) {
    const tr = document.createElement("tr");
    tr.dataset.metric = metric.id;
    const name = document.createElement("th");
    name.scope = "row";
    name.append(ambitoMetricButton(metric.id));
    const aTd = document.createElement("td");
    aTd.textContent = ambitoSideText(metric.a);
    const bTd = document.createElement("td");
    bTd.textContent = ambitoSideText(metric.b);
    const dTd = document.createElement("td");
    const scaleTd = document.createElement("td");
    scaleTd.className = "ambito-scale-cell";
    if (metric.comparable) {
      const sign = metric.deltaValue > 0 ? "+" : "";
      dTd.textContent = `${sign}${ambitoNum(metric.deltaValue)}`;
      scaleTd.append(ambitoWithinMetricBars(metric));
    } else {
      dTd.className = "ambito-withheld";
      dTd.textContent = ambitoT(`withheld.${metric.withheldReasonCode}`);
      scaleTd.textContent = "—";
    }
    tr.append(name, aTd, bTd, dTd, scaleTd);
    qtyRows.append(tr);
  }
  setText("ambitoQtyDates", (shellLanguage() === "es" ? "Edición de edificabilidad: " : "Buildability edition: ") +
    ambitoSideDate(model.a, "availableBuildability"));

  // Decision Insight: descriptive per-metric contrasts, fixed canonical order.
  const insightItems = typeof ambitoDecisionInsightItems === "function" ? ambitoDecisionInsightItems(model) : [];
  const insightList = document.getElementById("ambitoInsightItems");
  if (insightList) {
    insightList.replaceChildren();
    for (const item of insightItems) {
      const li = document.createElement("li");
      li.className = "ambito-insight-item";
      li.dataset.metric = item.metricId;
      li.dataset.state = item.state;
      const name = document.createElement("span");
      name.className = "aii-metric";
      name.textContent = ambitoT(`metric.${item.metricId}`);
      const reading = document.createElement("span");
      reading.className = "aii-reading";
      reading.textContent = ambitoInsightReadingText(item);
      li.append(name, reading);
      insightList.append(li);
    }
  }
  setText("ambitoInsightGuard", ambitoT("guard.descriptive-only"));

  const guard = document.getElementById("ambitoCompareGuard");
  if (guard) guard.textContent = ambitoT("guard.descriptive-only");
  const radiusNote = document.getElementById("ambitoRadiusNote");
  if (radiusNote) radiusNote.textContent = ambitoT("radius.non_applicable");

  renderAmbitoBridge();
}

// Two within-metric bars (A, B) normalised to the metric's OWN max. No shared
// scale across metrics, none with any count metric (there are none in ámbito
// scope), and categorical phases never reach here. Dynamic widths are set on the
// element (not in the static HTML), as the sole permitted dynamic presentation.
function ambitoWithinMetricBars(metric) {
  const wrap = document.createElement("span");
  wrap.className = "ambito-bars";
  const aVal = Number(metric.a.value) || 0;
  const bVal = Number(metric.b.value) || 0;
  const max = Math.max(Math.abs(aVal), Math.abs(bVal));
  const pct = (v) => (max > 0 ? (Math.abs(v) / max) * 100 : 0);
  for (const [which, value] of [["a", aVal], ["b", bVal]]) {
    const track = document.createElement("span");
    track.className = `ambito-bar-track ac-${which}`;
    const fill = document.createElement("span");
    fill.className = "ambito-bar-fill";
    fill.style.width = `${pct(value)}%`;
    track.append(fill);
    wrap.append(track);
  }
  wrap.dataset.metricMax = String(max);
  return wrap;
}

function ambitoInsightReadingText(item) {
  if (item.kind === METRIC_KIND.CATEGORICAL) {
    const base = ambitoT(`relation.${item.relation}`);
    return item.reasonCode ? `${base} · ${ambitoT(`withheld.${item.reasonCode}`)}` : base;
  }
  if (item.state === "comparable") {
    const sign = item.deltaValue > 0 ? "+" : "";
    return `B − A ${sign}${ambitoNum(item.deltaValue)} ${item.unit}`;
  }
  return ambitoT(`withheld.${item.withheldReasonCode}`);
}

// The Comparison Bridge (ámbito scope): the focused reading of ONE metric, read
// from ambitoBridgeReading — the same authoritative state, never recomputed.
function renderAmbitoBridge() {
  const empty = document.getElementById("ambitoBridgeEmpty");
  const reading = document.getElementById("ambitoBridgeReading");
  const a11y = document.getElementById("ambitoBridgeA11y");
  if (!empty || !reading) return;
  const model = ambitoCompare.lastModel;
  const metricId = ambitoCompare.lockedMetric || ambitoCompare.focusedMetric;
  const locked = Boolean(ambitoCompare.lockedMetric);
  if (!model || model.comparable === false || !metricId || typeof ambitoBridgeReading !== "function") {
    empty.hidden = false;
    reading.hidden = true;
    for (const btn of document.querySelectorAll(".ambito-metric-focus")) btn.setAttribute("aria-pressed", "false");
    return;
  }
  const b = ambitoBridgeReading(model, metricId);
  if (!b.available) {
    empty.hidden = false;
    reading.hidden = true;
    return;
  }
  empty.hidden = true;
  reading.hidden = false;
  setText("ambitoBridgeMetric", ambitoT(`metric.${metricId}`));
  const lockEl = document.getElementById("ambitoBridgeLock");
  if (lockEl) lockEl.hidden = !locked;
  const sideText = (side) =>
    b.kind === METRIC_KIND.CATEGORICAL ? (side.value.sourceValue ?? "—") : ambitoSideText(side.value);
  setText("ambitoBridgeA", `A ${sideText(b.a)}`);
  setText("ambitoBridgeB", `B ${sideText(b.b)}`);
  const rel = document.getElementById("ambitoBridgeRel");
  const qual = document.getElementById("ambitoBridgeQualifier");
  if (b.kind === METRIC_KIND.CATEGORICAL) {
    if (rel) { rel.dataset.relation = b.relation; rel.textContent = ambitoT(`relation.${b.relation}`); }
    if (qual) qual.textContent = b.withheldReasonCode ? ambitoT(`withheld.${b.withheldReasonCode}`) : "";
  } else if (b.comparable) {
    const sign = b.deltaValue > 0 ? "+" : "";
    if (rel) { rel.dataset.relation = ""; rel.textContent = `B − A ${sign}${ambitoNum(b.deltaValue)} ${b.unit}`; }
    if (qual) qual.textContent = "";
  } else {
    if (rel) { rel.dataset.relation = ""; rel.textContent = ambitoT(`withheld.${b.withheldReasonCode}`); }
    if (qual) qual.textContent = "";
  }
  for (const btn of document.querySelectorAll(".ambito-metric-focus")) {
    btn.setAttribute("aria-pressed", String(locked && btn.dataset.ambitoMetric === metricId));
  }
  if (a11y) a11y.textContent = `${ambitoT(`metric.${metricId}`)}: ${document.getElementById("ambitoBridgeRel").textContent}`;
}

function renderAmbitoEdition(model, adapter) {
  const items = document.getElementById("ambitoEditionItems");
  const note = document.getElementById("ambitoEditionNote");
  if (!items) return;
  items.replaceChildren();
  if (note) note.hidden = true;
  const changeModule = planningModel.changeModule;
  if (!changeModule || !ambitoCompare.prevArtifact || typeof buildAmbitoEditionSensitivity !== "function") {
    if (note) { note.hidden = false; note.textContent = shellLanguage() === "es" ? "Sin edición anterior disponible." : "No previous edition available."; }
    return;
  }
  const prevA = adapter.buildPreviousAmbitoInput(ambitoCompare.a, ambitoCompare.prevArtifact);
  const prevB = adapter.buildPreviousAmbitoInput(ambitoCompare.b, ambitoCompare.prevArtifact);
  const prevModel = buildAmbitoComparisonModel(prevA, prevB);
  const stateArtifact = { change_detection: planningModel.changePair };
  const continuity = {
    a: editionContinuityFromOutcome(adapter.governingContinuityOutcome(adapter.editionOutcomes(ambitoCompare.a, stateArtifact, changeModule))),
    b: editionContinuityFromOutcome(adapter.governingContinuityOutcome(adapter.editionOutcomes(ambitoCompare.b, stateArtifact, changeModule))),
  };
  const sens = buildAmbitoEditionSensitivity(model, prevModel, continuity);
  if (!sens.applicable) {
    if (note) {
      note.hidden = false;
      const reason = sens.reasonCode === "IDENTITY_MISMATCH"
        ? (shellLanguage() === "es" ? "Identidad del ámbito no coincide entre ediciones." : "Ámbito identity does not match across editions.")
        : (shellLanguage() === "es" ? "Sensibilidad de edición no disponible." : "Edition sensitivity unavailable.");
      note.textContent = reason;
    }
    return;
  }
  for (const item of sens.items) {
    const li = document.createElement("li");
    li.className = "ambito-edition-item";
    li.dataset.metric = item.metricId;
    li.dataset.transition = item.code;
    const name = document.createElement("span");
    name.className = "aei-metric";
    name.textContent = ambitoT(`metric.${item.metricId}`);
    const trans = document.createElement("span");
    trans.className = "aei-transition";
    // the metric's own-family baseline→scenario reference dates, then the transition
    const baseline = item.baselineReferenceDate ? item.baselineReferenceDate.a : null;
    const scenario = item.scenarioReferenceDate ? item.scenarioReferenceDate.a : null;
    const dates = baseline && scenario ? `${planningDate(baseline)} → ${planningDate(scenario)} · ` : "";
    const reason = item.nonContinuousReason ? ` · ${ambitoT(`continuity.${item.nonContinuousReason}`)}` : "";
    trans.textContent = `${dates}${ambitoT(`transition.${item.code}`)}${reason}`;
    li.append(name, trans);
    items.append(li);
  }
}

// Focus / lock wiring for the ámbito Bridge. Hover or keyboard focus PREVIEWS a
// metric; click/Enter/Space LOCKS it; Escape clears. Mirrors the circle Bridge's
// focus architecture, on real <button> tab stops.
function ambitoFocusMetric(metricId, { lock = false } = {}) {
  if (lock) {
    ambitoCompare.lockedMetric = ambitoCompare.lockedMetric === metricId ? null : metricId;
  } else {
    ambitoCompare.focusedMetric = metricId;
  }
  renderAmbitoBridge();
}
function ambitoClearFocus() {
  ambitoCompare.focusedMetric = null;
  renderAmbitoBridge();
}

function renderAmbitoCompare() {
  if (ambitoCompare.scope !== "AMBITO") return;
  const body = document.getElementById("ambitoCompareBody");
  const refusalEl = document.getElementById("ambitoCompareRefusal");
  const radiusNote = document.getElementById("ambitoRadiusNote");
  if (radiusNote) radiusNote.textContent = ambitoT("radius.non_applicable");
  if (typeof buildAmbitoComparisonModel !== "function") return;
  if (!ambitoCompare.a || !ambitoCompare.b || planningState !== "ready" || !planningModel.index) {
    if (body) body.hidden = true;
    if (refusalEl) refusalEl.hidden = true;
    clearAmbitoComparePolygons();
    ambitoCompare.model = null; // K11: nothing comparable to transcribe
    return;
  }
  ensureAmbitoAdapter().then((adapter) => {
    if (!adapter || ambitoCompare.scope !== "AMBITO") return;
    const a = adapter.buildCurrentAmbitoInput(ambitoCompare.a, planningModel.index);
    const b = adapter.buildCurrentAmbitoInput(ambitoCompare.b, planningModel.index);
    const model = buildAmbitoComparisonModel(a, b);
    // K11: cache the authoritative frozen model so the export transcribes it
    // instead of rebuilding a second one.
    ambitoCompare.model = model;
    renderAmbitoModel(model);
    renderAmbitoComparePolygons();
    if (model.comparable !== false) renderAmbitoEdition(model, adapter);
  });
}

// Called after the planning artifacts finish loading, so a user who opened the
// ámbito scope before the data arrived gets the populated selects and a render.
function refreshAmbitoCompareData() {
  if (ambitoCompare.scope !== "AMBITO") return;
  populateAmbitoSelects();
  renderAmbitoCompare();
}

{
  const line = document.getElementById("compareLine");
  if (line && !line.dataset.compareScope) line.dataset.compareScope = "LENS";
  const lensBtn = document.getElementById("compareScopeLens");
  const ambBtn = document.getElementById("compareScopeAmbito");
  if (lensBtn) lensBtn.onclick = () => setCompareScope("LENS");
  if (ambBtn) ambBtn.onclick = () => setCompareScope("AMBITO");
  const selA = document.getElementById("ambitoSelectA");
  const selB = document.getElementById("ambitoSelectB");
  const onPick = (slot) => (event) => {
    const code = event.target.value.trim();
    ambitoCompare[slot] = isKnownAmbitoCode(code) ? code : null;
    renderAmbitoCompare();
    k11ScheduleUrlCommit();
  };
  if (selA) { selA.onchange = onPick("a"); selA.oninput = onPick("a"); }
  if (selB) { selB.onchange = onPick("b"); selB.oninput = onPick("b"); }

  // Bridge focus/lock, delegated on the ámbito body: hover/keyboard focus previews
  // a metric, click/Enter/Space locks it, Escape clears. Real <button> tab stops.
  const ambitoBody = document.getElementById("ambitoCompareBody");
  if (ambitoBody) {
    const metricOf = (event) => event.target.closest(".ambito-metric-focus")?.dataset.ambitoMetric || null;
    ambitoBody.addEventListener("pointerover", (event) => {
      const metric = metricOf(event);
      if (metric) ambitoFocusMetric(metric);
    });
    ambitoBody.addEventListener("focusin", (event) => {
      const metric = metricOf(event);
      if (metric) ambitoFocusMetric(metric);
    });
    ambitoBody.addEventListener("pointerout", (event) => {
      if (metricOf(event)) ambitoClearFocus();
    });
    ambitoBody.addEventListener("focusout", (event) => {
      if (metricOf(event)) ambitoClearFocus();
    });
    ambitoBody.addEventListener("click", (event) => {
      const metric = metricOf(event);
      if (metric) ambitoFocusMetric(metric, { lock: true });
    });
    ambitoBody.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && (ambitoCompare.lockedMetric || ambitoCompare.focusedMetric)) {
        ambitoCompare.lockedMetric = null;
        ambitoCompare.focusedMetric = null;
        renderAmbitoBridge();
      }
    });
  }

  // Leaving COMPARE clears the two official polygons so they never linger on the
  // map in PLACE or CITY. The Lens-circle surfaces are untouched.
  shell.modes.subscribe((mode) => {
    if (mode !== "COMPARE") clearAmbitoComparePolygons();
    else if (ambitoCompare.scope === "AMBITO") renderAmbitoComparePolygons();
  });
}

// ===================================================================== K11 ====
// Shareable evidence state & documented export (#73). This block is the ONLY
// bridge between the live application state and the pure, versioned URL contract
// in js/evidence-url.js. It reads the current reading into the contract's shape,
// commits a canonical URL with history.replaceState (never pushState, so Lens
// drags and ordinary interaction never pollute the back button), restores a
// shared reading in stages that respect the real initialisation order, and copies
// a share link with honest success/failure feedback. The export itself lives in
// js/evidence-export.js and is wired at the end of this block.

// Local copy, following the bridge/ámbito pattern (a surface-scoped dictionary
// rather than widening the shared shell dictionary and its tests).
const K11_COPY = Object.freeze({
  en: Object.freeze({
    "share.title": "Share & export this reading",
    "share.lede": "Copy a link that reproduces this exact reading, or export its evidence, geometry, sources and limits for QGIS, GeoLibre or a spreadsheet.",
    "share.copyBtn": "Copy shareable link",
    "share.exportBtn": "Export evidence",
    "notice.dismiss": "Dismiss notice",
    "share.copied": "Link copied — it reproduces this exact reading.",
    "share.copyFailed": "Could not copy automatically. Copy this link:",
    "export.ready": "Evidence exported. If your browser blocked a download, use the links below:",
    "export.empty": "Nothing to export yet — configure a reading first.",
    "export.failed": "Export could not be prepared.",
    "restore.histTitle": "Historical view not restored",
    "restore.histLede": "The historical orthophoto view in this link was not restored, so you are seeing the normal map:",
    "reason.HIST_VERSION_UNSUPPORTED": "an unsupported historical-view format",
    "reason.HIST_MISSING": "a required part of the historical view is missing",
    "reason.HIST_INVALID_CENTRE": "a centre outside the Comunidad de Madrid frame or not a valid coordinate",
    "reason.HIST_INVALID_ZOOM": "a zoom outside 9 to 19",
    "reason.HIST_UNKNOWN_PAIR": "a date pair that is not two different verified orthophoto dates",
    "reason.HIST_INVALID_DIVIDER": "a divider position outside 0 to 100%",
    "restore.partialTitle": "Partial restore",
    "restore.refusedTitle": "Link not restored",
    "restore.snapshotTitle": "Different deployment build",
    "restore.partialLede": "Some of this shared reading could not be restored:",
    "restore.refusedLede": "This link uses an unsupported format and was not restored, so you are seeing the default reading rather than a different one.",
    "restore.snapshotLede": "The interface was restored, but this link was made on a different deployment build, which may have republished different values — a number may no longer match the original.",
    "restore.baselineEvidence": "the sensitivity baseline (the evidence universe changed, so it cannot be reproduced exactly)",
    "reason.INVALID_RADIUS": "a Lens radius out of range",
    "reason.RADIUS_NOT_ON_STEP": "a Lens radius off the 50 m step (it would have been rounded)",
    "reason.INVALID_COORDINATES": "a Lens centre outside Madrid",
    "reason.UNKNOWN_AMBITO": "an unknown planning ámbito code",
    "reason.UNKNOWN_LAYER": "an unknown map layer",
    "reason.UNKNOWN_METRIC": "an unsupported metric",
    "reason.INVALID_MODE": "an unknown mode",
    "reason.INVALID_SCOPE": "an unknown comparison scope",
    "reason.INVALID_BASELINE": "an invalid sensitivity baseline",
    "reason.INVALID_TIMESTEP": "an invalid heat time",
    "reason.INVALID_STAY_KIND": "an unknown accommodation filter",
    "reason.INVALID_RAIL_MODE": "a rail network this deployment does not publish",
    "reason.INVALID_ORIGIN_MONTH": "a domestic-origin month not in the published set",
    "reason.ORIGIN_UNAVAILABLE": "the domestic-origin source month (its data is unavailable in this deployment)",
    "reason.INVALID_LICENCE_WINDOW": "a licence grant-date window outside the register (it would have been clamped to a different window)",
    "reason.UNKNOWN_HOSPITALITY_METRIC": "an unknown hospitality indicator",
    "reason.UNKNOWN_HOSPITALITY_BARRIO": "a hospitality barrio not in the published set",
    "reason.INVALID_READING": "an unknown reading preference",
    "reason.INVALID_LANGUAGE": "an unknown language",
    "reason.INVALID_ACTIVE_LENS": "an unknown active Lens",
    "reason.MALFORMED": "a malformed value",
    "reason.INVALID_GEOMETRY": "a polygon that is not a valid ring in Madrid (that Lens stays a circle)",
    "reason.GEOMETRY_NOT_IN_LINK": "the polygon(s) of this reading: the link was made without them because they were too large to encode, so the Lenses show circles",
    "reason.SESSION_TOO_LARGE": "the file is larger than the session limit",
    "reason.SESSION_NOT_JSON": "the file is not valid JSON",
    "reason.SESSION_SCHEMA": "the file is not a Lens session",
    "reason.SESSION_VERSION": "the session file version is not supported",
    "reason.SESSION_STRUCTURE": "the session file is incomplete or inconsistent",
    "reason.GEOMETRY_FINGERPRINT": "the geometries do not match the readings they were saved with",
    "share.sessionBtn": "Save session",
    "share.restoreBtn": "Restore session",
    "session.saved": "Session saved with both geometries (A and B), the active Lens and the readings computed from them. If your browser blocked the download, use this link:",
    "session.modeUnavailable": "A session covers Lens readings. Switch to Place, or Compare · Lens, to save one.",
    "session.failed": "The session could not be saved.",
    "session.notExportable": "No file was created: this session would not be accepted by the importer. Reason:",
    "reason.READINGS_CHECKSUM": "the saved readings were changed after the file was written",
    "session.refused": "Session not restored; your current workspace is unchanged. Reason:",
    "session.restored": "Session restored: both geometries are identical to the file (verified by fingerprint).",
    "session.spatialDiffers": "The current comparison differs from the saved evidence, source versions or method.",
    "session.same": "The readings recomputed now equal those saved with the file.",
    "session.differ": "The readings recomputed now differ from those saved with the file (data or availability changed since it was saved):",
    "session.noReadings": "The file carries no saved readings to compare.",
    "session.incomparable": "Saved readings could not be compared.",
  }),
  es: Object.freeze({
    "share.title": "Compartir y exportar esta lectura",
    "share.lede": "Copie un enlace que reproduzca esta lectura exacta, o exporte su evidencia, geometría, fuentes y límites para QGIS, GeoLibre o una hoja de cálculo.",
    "share.copyBtn": "Copiar enlace",
    "share.exportBtn": "Exportar evidencia",
    "notice.dismiss": "Descartar aviso",
    "share.copied": "Enlace copiado: reproduce esta lectura exacta.",
    "share.copyFailed": "No se pudo copiar automáticamente. Copie este enlace:",
    "export.ready": "Evidencia exportada. Si su navegador bloqueó alguna descarga, use los enlaces siguientes:",
    "export.empty": "Aún no hay nada que exportar: configure primero una lectura.",
    "export.failed": "No se pudo preparar la exportación.",
    "restore.histTitle": "Vista histórica no restaurada",
    "restore.histLede": "La vista de ortofotos históricas de este enlace no se restauró, así que ves el mapa normal:",
    "reason.HIST_VERSION_UNSUPPORTED": "un formato de vista histórica no admitido",
    "reason.HIST_MISSING": "falta una parte necesaria de la vista histórica",
    "reason.HIST_INVALID_CENTRE": "un centro fuera del marco de la Comunidad de Madrid o una coordenada no válida",
    "reason.HIST_INVALID_ZOOM": "un zoom fuera de 9 a 19",
    "reason.HIST_UNKNOWN_PAIR": "una pareja de fechas que no son dos fechas de ortofoto verificadas y distintas",
    "reason.HIST_INVALID_DIVIDER": "una posición del divisor fuera de 0 a 100 %",
    "restore.partialTitle": "Restauración parcial",
    "restore.refusedTitle": "Enlace no restaurado",
    "restore.snapshotTitle": "Compilación de despliegue distinta",
    "restore.partialLede": "Parte de esta lectura compartida no se pudo restaurar:",
    "restore.refusedLede": "Este enlace usa un formato no admitido y no se restauró, por lo que ve la lectura por defecto y no otra distinta.",
    "restore.snapshotLede": "Se restauró la interfaz, pero este enlace se creó en una compilación de despliegue distinta, que puede haber republicado valores diferentes: algún número podría no coincidir con el original.",
    "restore.baselineEvidence": "la línea base de sensibilidad (cambió el universo de evidencia, por lo que no puede reproducirse exactamente)",
    "reason.INVALID_RADIUS": "un radio de Lente fuera de rango",
    "reason.RADIUS_NOT_ON_STEP": "un radio de Lente fuera del paso de 50 m (se habría redondeado)",
    "reason.INVALID_COORDINATES": "un centro de Lente fuera de Madrid",
    "reason.UNKNOWN_AMBITO": "un código de ámbito de planeamiento desconocido",
    "reason.UNKNOWN_LAYER": "una capa de mapa desconocida",
    "reason.UNKNOWN_METRIC": "una métrica no admitida",
    "reason.INVALID_MODE": "un modo desconocido",
    "reason.INVALID_SCOPE": "un ámbito de comparación desconocido",
    "reason.INVALID_BASELINE": "una línea base de sensibilidad no válida",
    "reason.INVALID_TIMESTEP": "una hora de calor no válida",
    "reason.INVALID_STAY_KIND": "un filtro de alojamiento desconocido",
    "reason.INVALID_RAIL_MODE": "una red ferroviaria que este despliegue no publica",
    "reason.INVALID_ORIGIN_MONTH": "un mes de origen nacional que no está en el conjunto publicado",
    "reason.ORIGIN_UNAVAILABLE": "el mes de origen nacional (sus datos no están disponibles en este despliegue)",
    "reason.INVALID_LICENCE_WINDOW": "una ventana de fechas de licencia fuera del registro (se habría ajustado a una ventana distinta)",
    "reason.UNKNOWN_HOSPITALITY_METRIC": "un indicador de hostelería desconocido",
    "reason.UNKNOWN_HOSPITALITY_BARRIO": "un barrio de hostelería que no está en el conjunto publicado",
    "reason.INVALID_READING": "una preferencia de lectura desconocida",
    "reason.INVALID_LANGUAGE": "un idioma desconocido",
    "reason.INVALID_ACTIVE_LENS": "una Lente activa desconocida",
    "reason.MALFORMED": "un valor con formato incorrecto",
    "reason.INVALID_GEOMETRY": "un polígono que no es un anillo válido en Madrid (esa Lente sigue siendo un círculo)",
    "reason.GEOMETRY_NOT_IN_LINK": "el polígono o polígonos de esta lectura: el enlace se hizo sin ellos por ser demasiado grandes para codificarse, por lo que las Lentes muestran círculos",
    "reason.SESSION_TOO_LARGE": "el archivo supera el límite de sesión",
    "reason.SESSION_NOT_JSON": "el archivo no es JSON válido",
    "reason.SESSION_SCHEMA": "el archivo no es una sesión de la Lente",
    "reason.SESSION_VERSION": "la versión del archivo de sesión no es compatible",
    "reason.SESSION_STRUCTURE": "el archivo de sesión está incompleto o es incoherente",
    "reason.GEOMETRY_FINGERPRINT": "las geometrías no coinciden con las lecturas con las que se guardaron",
    "share.sessionBtn": "Guardar sesión",
    "share.restoreBtn": "Restaurar sesión",
    "session.saved": "Sesión guardada con ambas geometrías (A y B), la Lente activa y las lecturas calculadas con ellas. Si su navegador bloqueó la descarga, use este enlace:",
    "session.modeUnavailable": "Una sesión cubre lecturas de Lente. Cambie a Lugar, o a Comparar · Lente, para guardarla.",
    "session.failed": "No se pudo guardar la sesión.",
    "session.notExportable": "No se creó ningún archivo: el importador no aceptaría esta sesión. Motivo:",
    "reason.READINGS_CHECKSUM": "las lecturas guardadas se modificaron después de escribir el archivo",
    "session.refused": "Sesión no restaurada; su espacio de trabajo actual no ha cambiado. Motivo:",
    "session.restored": "Sesión restaurada: ambas geometrías son idénticas a las del archivo (verificado por huella).",
    "session.spatialDiffers": "La comparación actual difiere de la evidencia, las versiones de fuente o el método guardados.",
    "session.same": "Las lecturas recalculadas ahora coinciden con las guardadas en el archivo.",
    "session.differ": "Las lecturas recalculadas ahora difieren de las guardadas en el archivo (los datos o su disponibilidad cambiaron desde que se guardó):",
    "session.noReadings": "El archivo no incluye lecturas guardadas con las que comparar.",
    "session.incomparable": "No se pudieron comparar las lecturas guardadas.",
  }),
});
function k11T(key) {
  const dict = K11_COPY[shellLanguage()] || K11_COPY.en;
  return dict[key] ?? K11_COPY.en[key] ?? key;
}

// Localise the K11 controls (ES/EN) the same way the surface dictionaries do:
// one applier, called on init and on every language switch. Visible text and the
// dismiss accessible name both follow the document language.
function k11ApplyCopy() {
  const set = (id, key, attr) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (attr) el.setAttribute(attr, k11T(key));
    else el.textContent = k11T(key);
  };
  set("drawerShareTitle", "share.title");
  set("drawerShareLede", "share.lede");
  set("k11ShareBtn", "share.copyBtn");
  set("k11ExportBtn", "share.exportBtn");
  set("k11SessionBtn", "share.sessionBtn");
  set("k11RestoreBtn", "share.restoreBtn");
  set("k11RestoreDismiss", "notice.dismiss", "aria-label");
}

// (k11 state object is declared early, near K11_ORIGINAL_SEARCH, so renderer
//  captures can reference it during the first render without a TDZ error.)

// Read the live reading into the pure contract's shape. This is the single source
// of truth for both the shared URL and (later) the export's state.url, so the two
// can never disagree.
function k11CurrentState() {
  const scope = (typeof ambitoCompare !== "undefined" && ambitoCompare.scope) || "LENS";
  let metric = null;
  if (scope === "AMBITO" && typeof ambitoCompare !== "undefined") {
    const id = ambitoCompare.lockedMetric || ambitoCompare.focusedMetric;
    if (id) metric = { id, locked: Boolean(ambitoCompare.lockedMetric) };
  } else {
    const id = selectedHaloMetric || focusedHaloMetric;
    if (id) metric = { id, locked: Boolean(selectedHaloMetric) };
  }
  const layers = [];
  for (const el of document.querySelectorAll("[data-layer]")) if (el.checked) layers.push(el.dataset.layer);
  const cA = centerOf("A");
  const cB = centerOf("B");
  const state = {
    snapshotId: K11_SNAPSHOT_ID,
    mode: shell.modes ? shell.modes.currentMode() : "PLACE",
    lensA: { lat: cA.lat, lon: cA.lon, radiusM: radii.A },
    lensB: { lat: cB.lat, lon: cB.lon, radiusM: radii.B },
    lensBEnabled: bEnabled,
    activeLens: active,
    layers,
    scope,
    reading: shell.reading,
    language: shellLanguage(),
  };
  // #197: each Lens's confirmed polygon (a draft or an edit in progress is not a
  // reading and never travels). Absence means the Lens is a circle.
  const confirmedPolygon = (which) => {
    const geometry = polygonIsActiveGeometry(which) ? polygonStateFor(which).geometry : null;
    return geometry ? { kind: "POLYGON", ring: geometry.ring.map((v) => ({ lat: v.lat, lon: v.lon })) } : null;
  };
  const polygonOfA = confirmedPolygon("A");
  const polygonOfB = confirmedPolygon("B");
  if (polygonOfA) state.geometryA = polygonOfA;
  if (polygonOfB) state.geometryB = polygonOfB;
  if (isHatiVisible()) state.timestep = timestep;
  if (stayKindFilter && stayKindFilter !== "all") state.stayKind = stayKindFilter;
  if (railModeFilter && railModeFilter !== "all") state.railMode = railModeFilter;
  if (typeof originMonth !== "undefined" && originMonth) state.originMonth = originMonth;
  // Licence grant-date window — carried only while the licences layer is on, since
  // the window only shapes evidence when the layer is shown. Both bounds or none.
  if (typeof isLicencesVisible === "function" && isLicencesVisible() && licenceWindow && licenceWindow.from && licenceWindow.to) {
    state.licenceWindow = { from: licenceWindow.from, to: licenceWindow.to };
  }
  // Hospitality metric + selected barrio — carried only while the hospitality
  // layer is on (its visibility itself travels in the layers list).
  if (typeof hospitalityVisible !== "undefined" && hospitalityVisible) {
    if (hospitalityMetric) state.hospitalityMetric = hospitalityMetric;
    if (hospitalitySelectedBarrio) state.hospitalityBarrio = hospitalitySelectedBarrio;
  }
  if (scope === "AMBITO" && typeof ambitoCompare !== "undefined") {
    if (ambitoCompare.a) state.ambitoA = ambitoCompare.a;
    if (ambitoCompare.b) state.ambitoB = ambitoCompare.b;
  }
  if (metric) state.metric = metric;
  if (typeof spatialBaseline !== "undefined" && spatialBaseline && spatialBaseline.radii) {
    state.baseline = {
      radiusA: spatialBaseline.radii.A,
      radiusB: spatialBaseline.radii.B,
      radiusMode: spatialBaseline.radiusMode,
      evidenceKey: spatialBaseline.evidenceKey,
    };
  }
  return state;
}

// Commit the canonical URL with replaceState. Coalesced to one write per frame so
// a drag (which calls refresh() continuously) never writes the address bar more
// than once a frame — and never with pushState, so the back button is untouched.
function k11ScheduleUrlCommit() {
  if (k11.suppress || k11.scheduled) return;
  k11.scheduled = true;
  const run = () => { k11.scheduled = false; k11CommitUrlState(); };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else setTimeout(run, 0);
}
function k11CommitUrlState() {
  if (k11.suppress) return;
  try {
    const url = networkReachKeepFlag(networkEvidenceKeepFlag(buildShareUrl(window.location.href, k11CurrentState())));
    // An unchanged URL is not written. Chromium treats every replaceState as a
    // same-document navigation, and one landing while a Back traversal is still
    // pending cancels it — so a redundant write after load (e.g. on a refreshed
    // canonical URL) could swallow the user's Back press.
    if (url === window.location.href) return;
    window.history.replaceState(window.history.state, "", url);
  } catch (error) {
    /* a blocked history write is non-fatal: the Share button reads live state */
  }
}

// ----------------------------------------------------------------- clipboard
function k11ExecCopyFallback(text) {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand && document.execCommand("copy");
    area.remove();
    return Boolean(ok);
  } catch (error) {
    return false;
  }
}
async function k11CopyShareLink() {
  const linkState = k11CurrentState();
  // #197 policy: a polygon too large for the link is never silently dropped. The
  // link is not offered; the session file is the reproducible alternative.
  if (!polygonLinkStatus(linkState).encodable) {
    const status = document.getElementById("k11ShareStatus");
    if (status) { status.dataset.tone = "error"; status.textContent = shellT("compare.shape.linkTooLarge"); }
    return false;
  }
  const url = buildShareUrl(window.location.href, linkState);
  try { window.history.replaceState(window.history.state, "", networkReachKeepFlag(networkEvidenceKeepFlag(url))); } catch (error) { /* non-fatal */ }
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); ok = true; }
  } catch (error) { ok = false; }
  if (!ok) ok = k11ExecCopyFallback(url);
  const status = document.getElementById("k11ShareStatus");
  if (status) {
    status.dataset.tone = ok ? "ok" : "error";
    // On failure the URL is shown in full so the copy never silently fails.
    const polygonReading = k11PolygonReading();
    const base = ok ? (polygonReading ? shellT("compare.shape.linkPartial") : k11T("share.copied")) : `${k11T("share.copyFailed")} ${url}`;
    status.textContent = polygonReading && ok ? `${base} ${shellT("polygon.share")}` : base;
  }
  return ok;
}

// ------------------------------------------------------------------- restore
function k11HasSharedState() {
  return /[?&]v=/.test(K11_ORIGINAL_SEARCH);
}

function k11ApplyLensRestore(which, lens) {
  if (!lens) return;
  try {
    lenses[which].marker.setLatLng([lens.lat, lens.lon]);
    lenses[which].circle.setLatLng([lens.lat, lens.lon]);
    setLensRadius(which, lens.radiusM); // the app's standard clamp+step applies to all radii
    lenses[which].circle.setRadius(radiusFor(which));
    if (which === active && typeof radiusSlider !== "undefined") {
      radiusSlider.value = radiusFor(which);
      renderRadiusLabels();
    }
  } catch (error) { /* a single lens failure never aborts the whole restore */ }
}

function k11ApplyLayersRestore(layers) {
  const wanted = new Set(layers);
  for (const el of document.querySelectorAll("[data-layer]")) {
    if (el.disabled) continue; // a layer unavailable in this deployment is left off
    const on = wanted.has(el.dataset.layer);
    if (el.checked !== on) {
      el.checked = on;
      setLayerVisible(el.dataset.layer, on);
    }
  }
}

// Apply a validated reading (from a link or a session file) through the app's own
// controllers. Callers hold k11.suppress so the address bar is written once.
function k11ApplyState(s) {
  // Phase-0 may already set <html lang> while a native selector or shell
  // remains stale. Check BOTH values before deciding whether to synchronize.
  if (s.language) {
    const sel = document.getElementById("languageSelect");
    if (sel && (sel.value !== s.language || shellLanguage() !== s.language)) {
      sel.value = s.language;
      if (typeof sel.onchange === "function") sel.onchange({ target: sel });
    }
  }
  if (s.mode && shell.modes) shell.modes.setMode(s.mode);
  if (s.lensBEnabled === true && !bEnabled) enableLensB();
  else if (s.lensBEnabled === false && bEnabled) disableLensB();
  k11ApplyLensRestore("A", s.lensA);
  k11ApplyLensRestore("B", s.lensB);
  if (s.activeLens && s.activeLens !== active) activateLens(s.activeLens);
  if (Array.isArray(s.layers)) k11ApplyLayersRestore(s.layers);
  if (s.timestep) {
    const sel = document.getElementById("timeSelect");
    if (sel) { sel.value = s.timestep; if (typeof sel.onchange === "function") sel.onchange({ target: sel }); }
  }
  if (s.stayKind) {
    const sel = document.getElementById("stayKindFilter");
    if (sel && !sel.disabled) { sel.value = s.stayKind; if (typeof sel.onchange === "function") sel.onchange({ target: sel }); }
  }
  // A shared link names the rail network its figure was computed over. If this
  // deployment does not publish that network — the option is absent, disabled
  // (no station) or the whole control stood down — the reading is NOT the one
  // that was shared, so it is reported as a PARTIAL restore and the layer stays
  // on the combined view. Silently widening it back to both networks would hand
  // the reader a different universe under the same link.
  if (s.railMode) {
    const sel = document.getElementById("railModeFilter");
    const option = sel ? [...sel.options].find((o) => o.value === s.railMode) : null;
    if (sel && !sel.disabled && option && !option.disabled) {
      sel.value = s.railMode;
      if (typeof sel.onchange === "function") sel.onchange({ target: sel });
    } else if (s.railMode !== "all") {
      k11.railModeIssue = { dimension: "railMode", code: "INVALID_RAIL_MODE", raw: s.railMode };
    }
  }
  if (s.reading) {
    shell.reading = s.reading;
    if (document.getElementById("evidenceDrawer").open) renderDrawerBody();
  }
  k11ApplyGeometryRestore(s);
  refresh();
  if (s.sessionGeometry || (s.scope !== "AMBITO" && s.metric)) {
    const id = s.metric?.id ?? null;
    const available = !lastBridgeContext?.spatial || shapeMetricFocusable(lastBridgeContext.spatial.rows[id]);
    selectedHaloMetric = available && s.metric?.locked ? id : null;
    setHaloMetricFocus(available ? id : null, null);
  }
}

// #197: install each Lens's polygon (or reset it to a circle) from a validated
// reading. Both sides are replaced together, so an import never leaves A from the
// file and B from the previous workspace. Drafts and edits in progress are dropped
// only here, after validation has already succeeded.
function k11ApplyGeometryRestore(s) {
  if (!s.geometryA && !s.geometryB && !s.sessionGeometry) return;
  for (const which of ["A", "B"]) {
    const field = which === "A" ? "geometryA" : "geometryB";
    const geometry = s[field] ? createPolygonGeometry(s[field].ring) : null;
    if (s[field] && !geometry) k11.geometryIssues.push({ dimension: field, code: "INVALID_GEOMETRY" });
    polygonLensState[which] = {
      mode: geometry ? ANALYSIS_GEOMETRY.POLYGON : ANALYSIS_GEOMETRY.CIRCLE,
      vertices: geometry ? geometry.ring.map((v) => ({ ...v })) : [],
      geometry, draft: [], drawing: false, editing: false, editDraft: [], selected: null,
    };
  }
  loadPolygonLens(active);
  applyGeometryState();
}

// Phase 1: interface dimensions that depend only on the map + operational layers.
function k11ApplyRestorePhase1() {
  if (!k11HasSharedState()) return;
  const result = k11InitialRestore || parseEvidenceState(K11_ORIGINAL_SEARCH, { snapshotId: K11_SNAPSHOT_ID });
  k11InitialRestore = result;
  if (!result.ok) { k11.refused = true; k11RenderNotice(result); return; }
  k11.suppress = true;
  try {
    k11ApplyState(result.state || {});
  } catch (error) {
    console.warn("K11 phase-1 restore incomplete", error);
  } finally {
    k11.suppress = false;
  }
}

// Phase 2: the ámbito comparison and the sensitivity baseline — they need the
// planning index (ámbito codes, geometry) and, for the baseline, the bridge
// models. Runs once planning has loaded OR failed, so an ámbito code is never
// rejected merely because its geometry was still loading.
function k11ApplyRestorePhase2() {
  if (!k11HasSharedState() || k11.refused) { k11.restored = true; return; }
  const options = { snapshotId: K11_SNAPSHOT_ID };
  try {
    const codes = typeof ambitoCodeList === "function" ? ambitoCodeList() : [];
    if (codes.length) options.knownAmbitoCodes = codes;
  } catch (error) { /* planning unavailable: ámbito codes stay unvalidated */ }
  const result = parseEvidenceState(K11_ORIGINAL_SEARCH, options);
  k11InitialRestore = result; // the authoritative result, with ámbito validation
  const s = (result.ok && result.state) || {};
  const finish = () => {
    k11.suppress = false;
    k11ApplyBaselineRestore(s, result);
    k11.restored = true;
    k11RenderNotice(result);
  };
  if (result.ok && s.scope === "AMBITO" && typeof setCompareScope === "function") {
    k11.suppress = true;
    const apply = () => {
      try {
        setCompareScope("AMBITO");
        if (s.ambitoA) { ambitoCompare.a = s.ambitoA; const sa = document.getElementById("ambitoSelectA"); if (sa) sa.value = s.ambitoA; }
        if (s.ambitoB) { ambitoCompare.b = s.ambitoB; const sb = document.getElementById("ambitoSelectB"); if (sb) sb.value = s.ambitoB; }
        if (s.metric) { ambitoCompare.lockedMetric = s.metric.locked ? s.metric.id : null; ambitoCompare.focusedMetric = s.metric.id; }
        renderAmbitoCompare();
        renderAmbitoComparePolygons();
      } catch (error) {
        console.warn("K11 phase-2 ámbito restore incomplete", error);
      } finally {
        finish();
      }
    };
    (typeof ensureAmbitoAdapter === "function" ? ensureAmbitoAdapter() : Promise.resolve()).then(apply, apply);
    return;
  }
  finish();
}

// The sensitivity baseline is reproduced by re-running the app's OWN capture at
// the baseline radii, then restoring the scenario (current) radii — never by
// fabricating a frozen interpretation. If the evidence universe has changed since
// the link was made (evidenceKey mismatch), the baseline cannot be reproduced
// exactly and is reported rather than faked.
function k11ApplyBaselineRestore(state, result) {
  const baseline = state && state.baseline;
  if (!baseline) return;
  if (!bEnabled || typeof captureSpatialBaseline !== "function" || typeof spatialEvidenceKey !== "function") return;
  try {
    const currentKey = spatialEvidenceKey();
    if (baseline.evidenceKey != null && baseline.evidenceKey !== currentKey) {
      k11.baselineUnreproducible = true;
      return;
    }
    const scenarioA = radii.A;
    const scenarioB = radii.B;
    k11.suppress = true;
    setLensRadius("A", baseline.radiusA);
    setLensRadius("B", baseline.radiusB);
    lenses.A.circle.setRadius(radiusFor("A"));
    lenses.B.circle.setRadius(radiusFor("B"));
    refresh();
    captureSpatialBaseline();
    setLensRadius("A", scenarioA);
    setLensRadius("B", scenarioB);
    lenses.A.circle.setRadius(radiusFor("A"));
    lenses.B.circle.setRadius(radiusFor("B"));
    if (typeof radiusSlider !== "undefined") radiusSlider.value = radiusFor(active);
    refresh();
  } catch (error) {
    console.warn("K11 baseline restore incomplete", error);
    k11.baselineUnreproducible = true;
  } finally {
    k11.suppress = false;
    k11CommitUrlState();
  }
}

// Restore the shared domestic-origin source month once its artifact has loaded.
// The month is validated against the real published set: an unknown month, a
// malformed one, or an unavailable artifact is a stated partial restore, never a
// silent fall-back to the latest month.
function k11ApplyOriginMonthRestore() {
  if (!k11HasSharedState() || k11.refused) return;
  if (!/[?&]om=/.test(K11_ORIGINAL_SEARCH)) return; // link carried no month
  const months = originModel && originModel.index && Array.isArray(originModel.index.months) ? originModel.index.months : null;
  const options = { snapshotId: K11_SNAPSHOT_ID };
  if (months) options.knownOriginMonths = months;
  const result = parseEvidenceState(K11_ORIGINAL_SEARCH, options);
  const month = result.state && result.state.originMonth;
  if (month && months && months.includes(month)) {
    k11.suppress = true;
    try {
      const select = document.getElementById("domesticOriginsMonth");
      originMonth = month;
      if (select) select.value = month;
      if (typeof renderDomesticOrigins === "function") renderDomesticOrigins();
    } catch (error) {
      console.warn("K11 origin-month restore incomplete", error);
    } finally {
      k11.suppress = false;
      k11CommitUrlState();
    }
    return;
  }
  // The month was in the link but could not be applied — unknown, malformed, or
  // the domestic-origin artifact is unavailable in this deployment.
  const issue = (result.issues || []).find((i) => i.dimension === "originMonth");
  k11.originMonthIssue = issue || { dimension: "originMonth", code: months ? "INVALID_ORIGIN_MONTH" : "ORIGIN_UNAVAILABLE" };
  k11RenderNotice(k11InitialRestore || result);
}

// Restore the shared licence grant-date window once the licences artifact has
// loaded. The window is validated against the real register extent: a window
// outside the extent, reversed, or that the model would clamp to a DIFFERENT
// window is a stated PARTIAL restore, never a silent substitution. Runs once.
function k11ApplyLicenceWindowRestore() {
  if (!k11HasSharedState() || k11.refused || k11.licenceWindowRestored) return;
  if (!/[?&]lw=/.test(K11_ORIGINAL_SEARCH)) return; // link carried no window
  if (!licenceModel.index) return; // artifact not ready yet; a later call will apply it
  k11.licenceWindowRestored = true;
  const extent = licenceModel.index.dateExtent;
  const result = parseEvidenceState(K11_ORIGINAL_SEARCH, {
    snapshotId: K11_SNAPSHOT_ID,
    knownLicenceExtent: extent ? { min: extent.min, max: extent.max } : undefined,
  });
  const requested = result.state && result.state.licenceWindow;
  if (requested && requested.from && requested.to) {
    const clamped = licenceModel.index.clampWindow(requested.from, requested.to);
    // The model clamped the shared window to a different one: the restored reading
    // is NOT the one that was shared, so report PARTIAL rather than apply silently.
    if (!clamped.valid || clamped.from !== requested.from || clamped.to !== requested.to) {
      k11.licenceWindowIssue = { dimension: "licenceWindow", code: "INVALID_LICENCE_WINDOW" };
    } else {
      k11.suppress = true;
      try {
        licenceWindow = { from: clamped.from, to: clamped.to };
        const fromEl = document.getElementById("licFrom");
        const toEl = document.getElementById("licTo");
        if (fromEl) fromEl.value = licenceWindow.from;
        if (toEl) toEl.value = licenceWindow.to;
        renderUrbanLicences();
      } catch (error) {
        console.warn("K11 licence-window restore incomplete", error);
      } finally {
        k11.suppress = false;
        k11CommitUrlState();
      }
    }
  } else {
    // Present in the link but malformed or out of extent (the pure parser rejected it).
    const issue = (result.issues || []).find((i) => i.dimension === "licenceWindow");
    if (issue) k11.licenceWindowIssue = issue;
  }
  if (k11.licenceWindowIssue) k11RenderNotice(k11InitialRestore || result);
}

// Restore the shared hospitality metric and selected official barrio once the
// hospitality artifact has loaded. The metric is validated against the approved
// indicator ids and the barrio against the loaded barrio index; an unknown metric
// or barrio is a stated PARTIAL restore, never silently dropped. Runs once.
function k11ApplyHospitalityRestore() {
  if (!k11HasSharedState() || k11.refused || k11.hospitalityRestored) return;
  if (!/[?&](hm|hb)=/.test(K11_ORIGINAL_SEARCH)) return; // link carried neither
  if (!hospitalityModel.module || hospitalityState !== "ready") return; // not ready yet
  k11.hospitalityRestored = true;
  const metrics = hospitalityModel.module.APPROVED_INDICATOR_IDS || null;
  let barrios = null;
  try {
    if (hospitalityModel.index && hospitalityModel.index.barrio && typeof hospitalityModel.index.barrio.keys === "function") {
      barrios = new Set(hospitalityModel.index.barrio.keys());
    }
  } catch (error) { barrios = null; }
  const result = parseEvidenceState(K11_ORIGINAL_SEARCH, {
    snapshotId: K11_SNAPSHOT_ID,
    knownHospitalityMetrics: metrics || undefined,
    knownHospitalityBarrios: barrios || undefined,
  });
  const s = (result.ok && result.state) || {};
  k11.suppress = true;
  try {
    if (s.hospitalityMetric && (!metrics || metrics.includes(s.hospitalityMetric))) {
      hospitalityMetric = s.hospitalityMetric;
      const select = document.getElementById("hospitalityMetricSelect");
      if (select) select.value = hospitalityMetric;
      setText("hospitalityMetricSelectValue", hospitalityMetricOptionLabel(hospitalityMetric));
      const fillHold = document.getElementById("hospitalityFillHold");
      if (fillHold && hospitalityModel.module) fillHold.hidden = hospitalityModel.module.hasValueFill(hospitalityMetric);
    }
    if (s.hospitalityBarrio && (!barrios || barrios.has(s.hospitalityBarrio))) {
      hospitalitySelectedBarrio = s.hospitalityBarrio;
    }
    if (typeof applyHospitalityStyles === "function") applyHospitalityStyles();
    renderHospitalityContext();
  } catch (error) {
    console.warn("K11 hospitality restore incomplete", error);
  } finally {
    k11.suppress = false;
    k11CommitUrlState();
  }
  // Surface any dimension the link carried but the live vocabulary rejected.
  const metricIssue = (result.issues || []).find((i) => i.dimension === "hospitalityMetric");
  const barrioIssue = (result.issues || []).find((i) => i.dimension === "hospitalityBarrio");
  if (metricIssue) k11.hospitalityMetricIssue = metricIssue;
  if (barrioIssue) k11.hospitalityBarrioIssue = barrioIssue;
  if (metricIssue || barrioIssue) k11RenderNotice(k11InitialRestore || result);
}

// ------------------------------------------------------------------- notice
function k11RenderNotice(result) {
  const notice = document.getElementById("k11RestoreNotice");
  const title = document.getElementById("k11RestoreTitle");
  const message = document.getElementById("k11RestoreMessage");
  if (!notice || !title || !message) return;

  const snapshotMismatch = result.snapshot && result.snapshot.status === "MISMATCH";
  const interfaceIssues = (result.issues || []).filter((i) => i.code !== "SNAPSHOT_MISMATCH");
  if (k11.baselineUnreproducible) interfaceIssues.push({ dimension: "baseline", code: "BASELINE_EVIDENCE" });
  // Late-resolved, async restore issues (origin month) are merged in so the one
  // notice reflects everything that could not be restored.
  if (k11.originMonthIssue && !interfaceIssues.some((i) => i.dimension === "originMonth")) interfaceIssues.push(k11.originMonthIssue);
  if (k11.licenceWindowIssue && !interfaceIssues.some((i) => i.dimension === "licenceWindow")) interfaceIssues.push(k11.licenceWindowIssue);
  if (k11.railModeIssue && !interfaceIssues.some((i) => i.dimension === "railMode")) interfaceIssues.push(k11.railModeIssue);
  if (k11.hospitalityMetricIssue && !interfaceIssues.some((i) => i.dimension === "hospitalityMetric")) interfaceIssues.push(k11.hospitalityMetricIssue);
  if (k11.hospitalityBarrioIssue && !interfaceIssues.some((i) => i.dimension === "hospitalityBarrio")) interfaceIssues.push(k11.hospitalityBarrioIssue);
  for (const issue of k11.geometryIssues) if (!interfaceIssues.some((i) => i.dimension === issue.dimension)) interfaceIssues.push(issue);
  const histIssues = k11.histIssues || [];

  let show = false;
  if (!result.ok) {
    title.textContent = k11T("restore.refusedTitle");
    message.textContent = k11T("restore.refusedLede");
    show = true;
  } else if (interfaceIssues.length) {
    title.textContent = k11T("restore.partialTitle");
    const parts = interfaceIssues.map((issue) =>
      issue.code === "BASELINE_EVIDENCE" ? k11T("restore.baselineEvidence") : k11T(`reason.${issue.code}`)
    );
    message.textContent = `${k11T("restore.partialLede")} ${parts.join("; ")}.`;
    show = true;
  } else if (snapshotMismatch) {
    title.textContent = k11T("restore.snapshotTitle");
    message.textContent = k11T("restore.snapshotLede");
    show = true;
  }
  // The historical view is a separate visual state: its failure is stated alongside, never merged into evidence.
  if (histIssues.length) {
    const histMessage = `${k11T("restore.histLede")} ${histIssues.map((issue) => k11T(`reason.${issue.code}`)).join("; ")}.`;
    if (show) message.textContent = `${message.textContent} ${histMessage}`;
    else { title.textContent = k11T("restore.histTitle"); message.textContent = histMessage; show = true; }
  }
  notice.hidden = !show;
}

// ------------------------------------------------------------------- export
// The export is a TRANSCRIPT of the rendered reading. Every value it carries is
// read from the frozen model that drew the screen (lastHaloComparison for the
// Lens comparison, ambitoCompare.model for the ámbito comparison, the frozen
// evidence records for provenance). js/evidence-export.js serialises the bundle;
// nothing here recomputes an analytical value.

function k11Fmt(value) {
  if (value == null) return "—";
  return Number(value).toLocaleString(shellLanguage() === "es" ? "es-ES" : "en-GB");
}
function k11FmtDelta(value) {
  if (value == null) return "—";
  const rounded = Number.isInteger(value) ? value : Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${k11Fmt(rounded)}`;
}

// A Lens circle as a GeoJSON Polygon ring in EPSG:4326 — a GENERATED analytical
// window, explicitly not an official boundary.
function k11CirclePolygon(lat, lon, radiusM, steps = 64) {
  const R = 6378137;
  const latRad = (lat * Math.PI) / 180;
  const ring = [];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = (i / steps) * 2 * Math.PI;
    const dLat = (radiusM * Math.cos(bearing)) / R;
    const dLon = (radiusM * Math.sin(bearing)) / (R * Math.cos(latRad));
    ring.push([
      Number((lon + (dLon * 180) / Math.PI).toFixed(6)),
      Number((lat + (dLat * 180) / Math.PI).toFixed(6)),
    ]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

const K11_LENS_METRIC_META = Object.freeze({
  tourism: { label: "Tourism POIs", unit: "POIs", sources: ["museum", "info"] },
  stays: { label: "Hotels & stays", unit: "stays", sources: ["stay"] },
  mobility: { label: "Mobility nodes", unit: "nodes", sources: ["bike", "rail"] },
  utci: { label: "Mean UTCI", unit: "°C", sources: ["hati"] },
});
const K11_AMBITO_SOURCE_IDS = Object.freeze(["planning_ambito_state", "planning_ambito_geometry"]);

// Per-value provenance (Finding 2): resolve a source id to the five freshness
// fields and the verbatim ceiling, straight from the committed registry — never
// fabricated. Attached to every exported value so each is independently
// interpretable without cross-referencing the surface list.
function k11SourceProvenance(id) {
  const source = (shell.registry && Array.isArray(shell.registry.sources) ? shell.registry.sources : []).find((candidate) => candidate.id === id);
  if (!source) return { id, missing_from_registry: true };
  return {
    id,
    display_name: source.display_name || id,
    authority: source.authority || null,
    freshness: {
      reference_date: source.reference_date ?? null,
      published_at: source.published_at ?? null,
      retrieved_at: source.retrieved_at ?? null,
      update_frequency: source.update_frequency ?? null,
      source_state: source.source_state ?? null,
    },
    interpretation_ceiling: source.interpretation_ceiling || null,
  };
}
function k11WithProvenance(value) {
  return { ...value, provenance: (value.source_ids || []).map(k11SourceProvenance) };
}

// The derived geographic-extraction eligibility that travels with every exported
// combined Mobility reading. Three things are kept apart and never merged:
//   expected_contract   the rectangle the APPLICATION expects (its own contract);
//   artifact_extraction what the LOADED artefact actually states about its
//                       extraction (builder-declared, null when it states nothing),
//                       with a status saying whether it matches, contradicts or
//                       could not be verified;
//   completeness        always NOT_VERIFIED: neither the contract nor a matching
//                       record proves the source returned every station.
// The expected rectangle is never presented as verified extraction evidence.
function k11ArtifactExtractionNote(status) {
  const S = LensExtractionBounds.ARTIFACT_EXTRACTION_STATUS;
  if (status === S.RECORDED_MATCHES) return "Declared by the artefact builder and equal to the expected contract; not independently checked against the CRTM service.";
  if (status === S.RECORDED_CONTRADICTS) return "The loaded artefact records an extraction boundary that contradicts the expected contract; no extraction evidence is claimed and Mobility is withheld.";
  if (status === S.NOT_RECORDED) return "The loaded artefact does not record its extraction boundary; it is unverified, no extraction evidence is claimed and Mobility is withheld.";
  if (status === S.LIVE_QUERY) return "Live fallback: the rectangle is the query this build itself sent; no artefact recorded it and it is not independently verified.";
  return "No deployment artefact for the rail layer is loaded; the extraction boundary is unverified and Mobility is withheld.";
}

function k11MobilityExtractionBlock(states) {
  const contract = LensExtractionBounds.RAIL_EXTRACTION_RECORD;
  const artifact = LensExtractionBounds.describeArtifactExtraction(railExtractionRecord, layerStatus.rail);
  return {
    ...states,
    contract_version: contract.contract_version,
    boundary_tolerance_m: LensExtractionBounds.BOUNDARY_TOLERANCE_M,
    expected_contract: {
      bounds: { ...contract.bounds },
      crs: contract.crs,
      kind: contract.kind,
      origin: contract.origin,
      is_coverage_evidence: false,
      completeness: contract.completeness,
    },
    artifact_extraction: {
      status: artifact.status,
      recorded: artifact.recorded,
      mismatched_fields: [...artifact.mismatchedFields],
      note: k11ArtifactExtractionNote(artifact.status),
    },
    is_coverage_evidence: false,
    completeness: contract.completeness,
    limitation: "Metro and Cercanías stations were queried only inside the expected rectangle. A Lens circle not wholly inside it has its combined Mobility count withheld; inside it, completeness of the source is not verified.",
  };
}

function k11LensValue(id, metric) {
  const meta = K11_LENS_METRIC_META[id] || { label: id, unit: null, sources: [] };
  const comparable = metric.comparable === true;
  const everythingNull = metric.aValue == null && metric.bValue == null && metric.aRawValue == null && metric.bRawValue == null;
  const geoWithheld = Boolean(metric.aWithheld || metric.bWithheld);
  const state = comparable ? "VALID" : geoWithheld ? "WITHHELD" : everythingNull ? "UNAVAILABLE" : "WITHHELD";
  return k11WithProvenance({
    id, label: meta.label, scope: "LENS_CIRCLE", unit: meta.unit, source_family: null,
    a_value: metric.aValue ?? null, b_value: metric.bValue ?? null, delta: metric.delta ?? null,
    display: comparable ? `A ${k11Fmt(metric.aValue)} · B ${k11Fmt(metric.bValue)} · Δ ${k11FmtDelta(metric.delta)}` : null,
    state,
    comparison_basis: comparable ? (metric.qualifier && /km²/.test(metric.qualifier) ? "REPRESENTED_DENSITY" : "RAW_COUNT") : null,
    withheld_reason: comparable ? undefined : metric.qualifier || null,
    source_ids: meta.sources,
    ...(id === "mobility" && (metric.aExtraction !== undefined || metric.bExtraction !== undefined)
      ? { extraction_eligibility: k11MobilityExtractionBlock({ a_state: metric.aExtraction ?? null, b_state: metric.bExtraction ?? null }) }
      : {}),
  });
}

// The planning source FAMILY behind a metric: surface and the phase states are S1
// development-state evidence; the buildability use-classes are S2 available-
// buildability. Kept explicit so an exported planning value names its family.
function k11PlanningFamily(metricId) {
  return metricId === "ambito_surface" || String(metricId).startsWith("phase_")
    ? "S1_DEVELOPMENT_STATE"
    : "S2_AVAILABLE_BUILDABILITY";
}

function k11AmbitoValue(metric) {
  const label = typeof ambitoT === "function" ? ambitoT(`metric.${metric.id}`) : metric.id;
  const family = k11PlanningFamily(metric.id);
  if (metric.kind === "CATEGORICAL") {
    const published = metric.a.state === "PUBLISHED" && metric.b.state === "PUBLISHED";
    return k11WithProvenance({
      id: metric.id, label, scope: "PLANNING_AMBITO", unit: null, kind: "CATEGORICAL", source_family: family,
      a_state: metric.a.sourceValue ?? null, b_state: metric.b.sourceValue ?? null, relation: metric.relation,
      display: `${metric.a.sourceValue ?? "—"} / ${metric.b.sourceValue ?? "—"} · ${metric.relation}`,
      state: published ? "VALID" : "INDETERMINATE", comparison_basis: metric.basis, source_ids: K11_AMBITO_SOURCE_IDS,
    });
  }
  const comparable = metric.comparable !== false;
  return k11WithProvenance({
    id: metric.id, label, scope: "PLANNING_AMBITO", unit: metric.unit, kind: "QUANTITY", source_family: family,
    a_value: metric.a.value ?? null, b_value: metric.b.value ?? null,
    delta: comparable ? metric.deltaValue ?? null : null,
    display: comparable ? `B − A ${k11Fmt(metric.deltaValue)} ${metric.unit}` : null,
    state: comparable ? "VALID" : "WITHHELD",
    withheld_reason: comparable ? undefined : metric.withheldReasonCode || null,
    comparison_basis: metric.basis, source_ids: K11_AMBITO_SOURCE_IDS,
  });
}

// Capture the active-lens PLACE metric values exactly as refresh() rendered them.
// The stat functions are pure and read the same frozen layers the renderers used,
// so this is a transcript of the rendered reading, not a second computation.
function k11CapturePlaceReading(stats, frozen) {
  // No-recomputation invariant (#73): refresh() computes heat, pedestrian and the
  // category-mix projection once and passes them here. This capture performs NO
  // stat computation of its own — it transcribes the frozen objects the renderers
  // just drew from.
  const bundle = frozen || {};
  const heat = bundle.heat ?? null;
  const pedestrian = bundle.pedestrian ?? null;
  k11.placeReading = Object.freeze({
    which: active,
    tourism: { value: stats.tourism, status: combinedStatus(layerStatus, ["museums", "info"]) },
    stay: { value: stats.stay, status: combinedStatus(layerStatus, ["stays"]) },
    mobility: { value: stats.mobility, status: combinedStatus(layerStatus, ["bikes", "rail"]), extraction: stats.mobilityEvidence },
    utci: { visible: isHatiVisible(), evidence: heat ? heat.evidence : "NONE", mean: heat && heat.evidence !== "NONE" ? heat.mean : null, count: heat ? heat.count : null, timestep },
    pedestrian: { visible: isPedestrianVisible(), status: pedestrianStatus, evidence: pedestrian ? pedestrian.evidence : "NONE", mean: pedestrian && pedestrian.evidence !== "NONE" ? pedestrian.meanObserved : null, stationCount: pedestrian ? pedestrian.stationCount : null },
  });
  // The category-mix projection (the SAME object renderMix() drew) and the nearest
  // features, for the PLACE export transcript.
  k11.placeMix = bundle.mix || null;
  k11.placeNearest = Array.isArray(stats.nearest) ? stats.nearest : null;
}

// PLACE single-lens metric values, from the frozen reading captured in refresh().
function k11PlaceValues(reading) {
  if (!reading) return [];
  const values = [];
  const countState = (status) => (status === "unavailable" ? "UNAVAILABLE" : "VALID");
  // Sources are declared LAST in each descriptor so no two-string array literal is
  // immediately followed by a comma (that shape is reserved for legacy-copy key maps).
  const simple = [
    { id: "tourism", label: "Tourism POIs", unit: "POIs", cell: reading.tourism, sources: ["museum", "info"] },
    { id: "stays", label: "Hotels & stays", unit: "stays", cell: reading.stay, sources: ["stay"] },
    { id: "mobility", label: "Mobility nodes", unit: "nodes", cell: reading.mobility, sources: ["bike", "rail"] },
  ];
  for (const descriptor of simple) {
    const { id, label, unit, cell, sources } = descriptor;
    // A geographically withheld Mobility reading is WITHHELD (source available,
    // Lens beyond the extraction area) — distinct from UNAVAILABLE and from a 0.
    const geoWithheld = id === "mobility" && Boolean(cell.extraction && cell.extraction.withheld) && countState(cell.status) === "VALID";
    const state = geoWithheld ? "WITHHELD" : countState(cell.status);
    values.push(k11WithProvenance({
      id, label, scope: "LENS_CIRCLE", unit, source_family: null,
      value: state === "VALID" ? cell.value ?? null : null,
      display: state === "VALID" ? k11Fmt(cell.value) : null,
      state, source_ids: sources,
      ...(geoWithheld ? { withheld_reason: "geographic extraction bounds" } : {}),
      ...(id === "mobility" && cell.extraction
        ? { extraction_eligibility: k11MobilityExtractionBlock({ state: cell.extraction.extractionState, withheld: cell.extraction.withheld }) }
        : {}),
    }));
  }
  if (reading.utci && reading.utci.visible) {
    const u = reading.utci;
    const state = u.evidence === "NONE" ? "NO_EVIDENCE" : "VALID";
    values.push(k11WithProvenance({
      id: "utci", label: "Mean UTCI", scope: "LENS_CIRCLE", unit: "°C", source_family: null,
      value: state === "VALID" ? u.mean : null,
      display: state === "VALID" ? `${u.mean.toFixed(1)}°C` : null,
      state, timestep: u.timestep, source_ids: ["hati"],
    }));
  }
  if (reading.pedestrian && reading.pedestrian.visible) {
    const p = reading.pedestrian;
    const state = p.status === "unavailable" ? "UNAVAILABLE" : p.evidence === "NONE" ? "NO_EVIDENCE" : "VALID";
    values.push(k11WithProvenance({
      id: "pedestrian", label: "Observed pedestrian activity", scope: "LENS_CIRCLE", unit: "passages/hour", source_family: null,
      value: state === "VALID" ? Math.round(p.mean) : null,
      display: state === "VALID" ? `${Math.round(p.mean).toLocaleString("en-GB")}` : null,
      state, source_ids: ["pedestrian"],
    }));
  }
  // Residents + licensed-VUT (OFFICIAL_BARRIO), from the frozen area profile.
  const area = k11.placeArea;
  if (area && area.residents) {
    const r = area.residents;
    const available = r.state === "available" || r.state === "AVAILABLE";
    values.push(k11WithProvenance({
      id: "residents", label: "Registered residents", scope: "OFFICIAL_BARRIO", unit: "residents", source_family: null,
      value: available && Number.isFinite(r.value) ? r.value : null, display: available ? (r.display ?? null) : null,
      state: available ? "VALID" : "UNAVAILABLE", source_ids: "population geography".split(" "),
    }));
  }
  // Registered unemployment rate (OFFICIAL_BARRIO), displayed in the Area Profile,
  // so it is transcribed here. Emitted whenever the block is shown (available OR
  // unavailable for a resolved barrio) with its withholding reason, never as a 0.
  if (area && area.paro && area.paro.state !== "not_applicable") {
    const paro = area.paro;
    const paroAvailable = paro.state === "available";
    values.push(k11WithProvenance({
      id: "registered_unemployment_rate", label: "Registered unemployment rate (tasa absoluta de paro registrado)",
      scope: "OFFICIAL_BARRIO", unit: "percent", source_family: null,
      value: paroAvailable && Number.isFinite(paro.rate.value) ? paro.rate.value : null,
      display: paroAvailable ? (paro.rate.display?.en ?? null) : null,
      state: paroAvailable ? "VALID" : "UNAVAILABLE",
      withheld_reason: paroAvailable ? undefined : (paro.reason || null),
      source_ids: "registered_unemployment_rate geography".split(" "),
    }));
  }
  if (area && area.vut && area.vut.units) {
    const vut = area.vut;
    const vutAvailable = vut.state === "available" || vut.state === "AVAILABLE";
    values.push(k11WithProvenance({
      id: "vut_units", label: "Licensed holiday-let units", scope: "OFFICIAL_BARRIO", unit: "units", source_family: null,
      value: vutAvailable && Number.isFinite(vut.units.value) ? vut.units.value : null,
      display: vutAvailable ? (vut.units.display ?? null) : null,
      state: vutAvailable ? "VALID" : "UNAVAILABLE", source_ids: ["vut_licences"],
    }));
    // The licence COUNT is a second, named figure (one licence may cover many
    // units) — displayed alongside the units, so transcribed alongside them.
    if (vut.licences) {
      values.push(k11WithProvenance({
        id: "vut_licences", label: "Granted activity licences (VUT)", scope: "OFFICIAL_BARRIO", unit: "licences", source_family: null,
        value: vutAvailable && Number.isFinite(vut.licences.value) ? vut.licences.value : null,
        display: vutAvailable ? (vut.licences.display ?? null) : null,
        state: vutAvailable ? "VALID" : "UNAVAILABLE", source_ids: ["vut_licences"],
      }));
    }
    // The licensed-units-per-1,000-residents ratio, exactly as displayed. It
    // abstains for two materially different reasons the interface keeps distinct:
    // NO_DENOMINATOR (no resident figure) and NO_NUMERATOR — never a zero.
    if (vut.ratio) {
      const ratioAvailable = vut.ratio.state === "available" || vut.ratio.state === "AVAILABLE";
      values.push(k11WithProvenance({
        id: "vut_ratio", label: "Licensed VUT units per 1,000 residents", scope: "OFFICIAL_BARRIO",
        unit: "units per 1,000 residents", source_family: null,
        value: ratioAvailable && Number.isFinite(vut.ratio.value) ? vut.ratio.value : null,
        display: ratioAvailable ? (vut.ratio.display ?? null) : null,
        state: ratioAvailable ? "VALID" : "UNAVAILABLE",
        withheld_reason: ratioAvailable ? undefined : (vut.ratio.state || null),
        source_ids: "vut_licences population".split(" "),
      }));
    }
  }
  // Containing-ámbito planning figures (PLANNING_AMBITO), read single-sided from
  // the authoritative comparison model's `.a` side (S1/S2 named per metric).
  const planning = k11.placePlanningModel;
  if (planning && Array.isArray(planning.metrics)) {
    for (const metric of planning.metrics) {
      const side = metric.a || {};
      const family = k11PlanningFamily(metric.id);
      if (metric.kind === "CATEGORICAL") {
        const published = side.state === "PUBLISHED";
        values.push(k11WithProvenance({
          id: `place_${metric.id}`, label: typeof ambitoT === "function" ? ambitoT(`metric.${metric.id}`) : metric.id,
          scope: "PLANNING_AMBITO", unit: null, kind: "CATEGORICAL", source_family: family,
          value: side.sourceValue ?? null, display: side.sourceValue ?? null,
          state: published ? "VALID" : "NOT_PUBLISHED", source_ids: K11_AMBITO_SOURCE_IDS,
        }));
      } else {
        const published = side.state === "PUBLISHED";
        values.push(k11WithProvenance({
          id: `place_${metric.id}`, label: typeof ambitoT === "function" ? ambitoT(`metric.${metric.id}`) : metric.id,
          scope: "PLANNING_AMBITO", unit: metric.unit, kind: "QUANTITY", source_family: family,
          value: published && Number.isFinite(side.value) ? side.value : null,
          display: published && Number.isFinite(side.value) ? `${k11Fmt(side.value)} ${metric.unit}` : null,
          state: published ? "VALID" : (side.state || "NOT_PUBLISHED"), source_ids: K11_AMBITO_SOURCE_IDS,
        }));
      }
    }
  }
  // PLACE K7 (#73): the edition-change reading shown under the ámbito — the
  // per-family change classification and the defensible buildability
  // differences, each carrying its own withholding reason. Emitted only when the
  // change panel is actually shown (k11.placeChange non-null). Transcribed from
  // the frozen comparison; no numeric interpretation is invented here.
  const change = k11.placeChange;
  if (change) {
    const changeSources = typeof K11_AMBITO_SOURCE_IDS !== "undefined" ? K11_AMBITO_SOURCE_IDS : [];
    // The comparability verdict (a published classification, never a number).
    values.push(k11WithProvenance({
      id: "change_comparability", label: "Edition comparability", scope: "PLANNING_AMBITO", unit: null,
      kind: "CATEGORICAL", source_family: "S1_DEVELOPMENT_STATE",
      value: change.comparabilityVerdict ?? null, display: change.comparabilityVerdict ?? null,
      state: "VALID", compared_from: change.dates && change.dates.previous ? change.dates.previous : null,
      compared_to: change.dates && change.dates.current ? change.dates.current : null, source_ids: changeSources,
    }));
    // Per-family edition-change classification (NO_CHANGE, STATE_TRANSITION,
    // NEW_AMBITO, ABSENT_FROM_EDITION, MODIFIED_BY_INSTRUMENT, CAUSE_UNRESOLVED,
    // NON_COMPARABLE). An unresolved/non-comparable/absent outcome carries the
    // model's own reason as the withheld reason rather than a fabricated verdict.
    // The comparison keys families as "S1" (development state) and "S2"
    // (available buildability); map each to its export source-family vocabulary.
    const changeFamily = (family) => (family === "S1" ? "S1_DEVELOPMENT_STATE" : family === "S2" ? "S2_AVAILABLE_BUILDABILITY" : null);
    if (change.state && typeof change.state === "object") {
      for (const [family, result] of Object.entries(change.state)) {
        if (!result) continue;
        const withheld = ["CAUSE_UNRESOLVED", "NON_COMPARABLE", "ABSENT_FROM_EDITION"].includes(result.outcome);
        values.push(k11WithProvenance({
          id: `change_${String(family).toLowerCase()}`, label: `Edition change · ${family}`, scope: "PLANNING_AMBITO",
          unit: null, kind: "CATEGORICAL", source_family: changeFamily(family),
          value: result.outcome ?? null, display: result.outcome ?? null,
          state: result.outcome ? "VALID" : "INDETERMINATE",
          withheld_reason: withheld ? (result.reason || result.evidence?.absenceReason || null) : undefined,
          compared_from: change.dates && change.dates.previous ? change.dates.previous : null,
          compared_to: change.dates && change.dates.current ? change.dates.current : null, source_ids: changeSources,
        }));
      }
    }
    // Buildability (S2) numeric differences — the published previous/current
    // values per use-class, exactly as the panel shows them. Withheld cells carry
    // their reason and no numbers (blank is never read as zero).
    const build = change.buildability;
    if (build) {
      values.push(k11WithProvenance({
        id: "change_buildability_state", label: "Buildability difference", scope: "PLANNING_AMBITO", unit: null,
        kind: "CATEGORICAL", source_family: "S2_AVAILABLE_BUILDABILITY",
        value: build.state ?? null, display: build.state ?? null, state: "VALID",
        withheld_reason: build.state === "WITHHELD" ? (build.reason || null) : undefined, source_ids: changeSources,
      }));
      (build.differences || []).forEach((row, rowIndex) => {
        for (const cell of row.useClasses || []) {
          const withheldCell = cell.state === "WITHHELD";
          const unit = (cell.current && cell.current.unit) || (cell.previous && cell.previous.unit) || null;
          values.push(k11WithProvenance({
            id: `change_build_${rowIndex}_${cell.useClass}`, label: `Buildability change · ${cell.useClass}`,
            scope: "PLANNING_AMBITO", unit, kind: "QUANTITY", source_family: "S2_AVAILABLE_BUILDABILITY",
            a_value: !withheldCell && cell.previous && Number.isFinite(cell.previous.value) ? cell.previous.value : null,
            b_value: !withheldCell && cell.current && Number.isFinite(cell.current.value) ? cell.current.value : null,
            // The model's own published difference (newCell − oldCell); never a
            // figure computed here. Absent for withheld cells (blank ≠ zero).
            delta: !withheldCell && Number.isFinite(cell.observedDifference) ? cell.observedDifference : null,
            display: withheldCell ? null : `${cell.previous?.value ?? "—"} → ${cell.current?.value ?? "—"}${unit ? ` ${unit}` : ""}`,
            state: withheldCell ? "WITHHELD" : (cell.state === "NO_CHANGE" ? "NO_CHANGE" : "VALID"),
            withheld_reason: withheldCell ? (cell.reason || row.reason || null) : undefined,
            compared_from: change.dates && change.dates.previous ? change.dates.previous : null,
            compared_to: change.dates && change.dates.current ? change.dates.current : null, source_ids: changeSources,
          }));
        }
      });
    }
  }
  // Category mix shares (LENS_CIRCLE), from the frozen categoryMixState.
  if (k11.placeMix && k11.placeMix.rows) {
    const mixSources = { Museum: ["museum"], Info: ["info"], Stay: ["stay"], Bike: ["bike", "rail"] };
    for (const [key, row] of Object.entries(k11.placeMix.rows)) {
      values.push(k11WithProvenance({
        id: `mix_${key.toLowerCase()}`, label: `Category mix · ${key}`, scope: "LENS_CIRCLE", unit: "%", source_family: null,
        value: row.na ? null : (row.pct ?? null), display: row.na ? null : `${row.pct}%`,
        state: row.na ? "UNAVAILABLE" : "VALID", source_ids: mixSources[key] || [],
      }));
    }
  }
  // Nearest features (LENS_CIRCLE), distances in metres, from the frozen stats.
  if (Array.isArray(k11.placeNearest)) {
    k11.placeNearest.slice(0, 5).forEach((feature, index) => {
      const metres = Number.isFinite(feature.d) ? Math.round(feature.d) : null;
      values.push(k11WithProvenance({
        id: `nearest_${index + 1}`, label: `Nearest · ${feature.name || feature.type || index + 1}`, scope: "LENS_CIRCLE", unit: "m", source_family: null,
        value: metres, display: metres == null ? null : `${metres} m`, feature_type: feature.type || null,
        state: metres == null ? "UNAVAILABLE" : "VALID", source_ids: ["museum", "info", "stay", "bike", "rail"],
      }));
    });
  }
  // Granted licences per family — a COUNT of address-point records falling inside
  // the active Lens radius. The aggregate's analytical scope is therefore
  // LENS_CIRCLE (a spatial aggregate over the generated window), NOT ADDRESS_POINT:
  // ADDRESS_POINT is the geometry of each underlying record, which stays the
  // source/record identity (urban_licences + the callejero crosswalk), not the
  // scope of the summed figure. The distinction is asserted in the export tests.
  if (k11.placeLicences && k11.placeLicences.perFamily) {
    for (const [family, count] of Object.entries(k11.placeLicences.perFamily)) {
      values.push(k11WithProvenance({
        id: `licences_${family}`, label: `Granted licences · ${family}`, scope: "LENS_CIRCLE",
        aggregate_of: "ADDRESS_POINT", unit: "records", source_family: null,
        value: Number.isFinite(count) ? count : null, display: Number.isFinite(count) ? String(count) : null,
        state: Number.isFinite(count) ? "VALID" : "UNAVAILABLE", source_ids: ["urban_licences", "callejero_ndp_crosswalk"],
      }));
    }
  }
  // Hospitality / commercial context (its scope follows the selection).
  if (k11.placeHospitality) {
    const h = k11.placeHospitality;
    values.push(k11WithProvenance({
      id: `hospitality_${h.metric}`, label: `Hospitality · ${h.metric}`, scope: h.scope || "OFFICIAL_BARRIO",
      unit: h.unit || null, source_family: null,
      value: Number.isFinite(h.value) ? h.value : null,
      display: Number.isFinite(h.value) ? (h.display ?? String(h.value)) : null,
      state: Number.isFinite(h.value) ? "VALID" : "UNAVAILABLE", source_ids: ["hospitality_commercial_context"],
    }));
  }
  return values;
}

// CITY municipality values, from the frozen destination and domestic-origin
// models captured when those surfaces rendered.
function k11CityValues() {
  const values = [];
  const destination = k11.cityDestination;
  if (destination && Array.isArray(destination.metrics)) {
    for (const metric of destination.metrics) {
      values.push(k11WithProvenance({
        id: metric.key, label: metric.label, scope: "MUNICIPALITY", unit: metric.unit || null, source_family: null,
        value: metric.value ?? null, display: metric.value == null ? null : (metric.display ?? null),
        state: metric.value == null ? "UNAVAILABLE" : "VALID", source_ids: ["hotel_demand"],
      }));
    }
  }
  const origins = k11.cityOrigins;
  if (origins && Array.isArray(origins.origins)) {
    for (const row of origins.origins) {
      // The canonical published figure is source_reported_tourists (an integer
      // the publisher suppresses at or below 30, so every surviving row is a real
      // published count). Never read a non-existent `count` field. The source
      // month is carried so the figure is not detached from its period.
      const value = Number.isInteger(row.source_reported_tourists) ? row.source_reported_tourists : null;
      values.push(k11WithProvenance({
        id: `origin_${row.origin_municipality_code}`, label: row.origin_municipality_name, scope: "MUNICIPALITY",
        unit: "tourists", source_family: null, source_month: origins.month,
        value, display: row.countDisplay ?? null,
        state: value == null ? "UNAVAILABLE" : "VALID", source_ids: ["domestic_origin_context"],
      }));
    }
  }
  // Month-over-month dynamics summary counts (MUNICIPALITY), from the frozen model.
  const dynamics = k11.cityDynamics;
  if (dynamics && dynamics.summary) {
    const summary = dynamics.summary;
    const fields = [
      ["current_published_origins", "Published origins (current month)", summary.currentPublishedOrigins],
      ["previous_published_origins", "Published origins (previous month)", summary.previousPublishedOrigins],
      ["shared_origins", "Shared origins", summary.sharedOrigins],
      ["newly_present_origins", "Newly present origins", summary.newlyPresentOrigins],
      ["no_longer_present_origins", "No longer present origins", summary.noLongerPresentOrigins],
    ];
    for (const [id, label, count] of fields) {
      values.push(k11WithProvenance({
        id: `dynamics_${id}`, label, scope: "MUNICIPALITY", unit: "origins", source_family: null,
        value: Number.isFinite(count) ? count : null, display: Number.isFinite(count) ? String(count) : null,
        state: Number.isFinite(count) ? "VALID" : "UNAVAILABLE",
        source_month: dynamics.currentMonth || null, compared_month: dynamics.previousMonth || null,
        source_ids: ["domestic_origin_context"],
      }));
    }
    // Per shared-origin row, exactly as the shared-origins table displays it: the
    // previous-month and current-month published tourist counts, and the model's
    // own absolute and percent change. The publisher suppresses counts at or
    // below its threshold, so a row whose change the model could not state (a
    // non-finite absolute/percent) is WITHHELD with no fabricated number — never
    // a zero. Each figure names the month it belongs to.
    if (Array.isArray(dynamics.shared)) {
      for (const row of dynamics.shared) {
        const prev = Number.isInteger(row.previousCount) ? row.previousCount : null;
        const curr = Number.isInteger(row.currentCount) ? row.currentCount : null;
        const changeStated = Number.isFinite(row.absoluteChange) && Number.isFinite(row.percentChange);
        values.push(k11WithProvenance({
          // A distinct prefix from the `dynamics_shared_origins` SUMMARY count, so
          // a per-row filter never catches the summary field.
          id: `dynamics_sharedrow_${row.origin_municipality_code}`, label: `Shared origin · ${row.origin_municipality_name}`,
          scope: "MUNICIPALITY", unit: "tourists", source_family: null,
          previous_value: prev, current_value: curr,
          absolute_change: changeStated ? row.absoluteChange : null,
          percent_change: changeStated ? row.percentChange : null,
          display: changeStated ? `${row.previousCount} → ${row.currentCount} · ${row.absoluteChange > 0 ? "+" : ""}${row.absoluteChange} · ${row.percentChange > 0 ? "+" : ""}${row.percentChange.toFixed(1)}%` : null,
          state: changeStated ? "VALID" : "WITHHELD",
          withheld_reason: changeStated ? undefined : "SUPPRESSED_OR_INCOMPARABLE_PUBLISHED_COUNT",
          source_month: dynamics.currentMonth || null, compared_month: dynamics.previousMonth || null,
          source_ids: ["domestic_origin_context"],
        }));
      }
    }
    // Newly-present origins: published in the current month's set, absent from the
    // previous month's. Transcribe the single published current-month count and
    // the model's own classification. The previous side is genuinely absent from
    // the published set — recorded as null, NEVER a fabricated zero, and the real
    // arrival of visitors is NOT inferred from published-set membership.
    if (Array.isArray(dynamics.newlyPresent)) {
      for (const row of dynamics.newlyPresent) {
        const curr = Number.isInteger(row.currentCount) ? row.currentCount : null;
        values.push(k11WithProvenance({
          id: `dynamics_newrow_${row.origin_municipality_code}`, label: `Newly present origin · ${row.origin_municipality_name}`,
          scope: "MUNICIPALITY", unit: "tourists", classification: "NEWLY_PRESENT_IN_PUBLISHED_SET",
          previous_value: null, current_value: curr, value: curr,
          display: curr == null ? null : dynamicsCount(curr),
          state: curr == null ? "UNAVAILABLE" : "VALID",
          count_month: dynamics.currentMonth || null,
          source_month: dynamics.currentMonth || null, compared_month: dynamics.previousMonth || null,
          source_ids: ["domestic_origin_context"],
        }));
      }
    }
    // No-longer-present origins: published in the previous month's set, absent from
    // the current month's. Transcribe the single published previous-month count; the
    // current side is genuinely absent (null, never zero), and the real departure of
    // visitors is NOT inferred from published-set membership.
    if (Array.isArray(dynamics.noLongerPresent)) {
      for (const row of dynamics.noLongerPresent) {
        const prev = Number.isInteger(row.previousCount) ? row.previousCount : null;
        values.push(k11WithProvenance({
          id: `dynamics_gonerow_${row.origin_municipality_code}`, label: `No longer present origin · ${row.origin_municipality_name}`,
          scope: "MUNICIPALITY", unit: "tourists", classification: "NO_LONGER_PRESENT_IN_PUBLISHED_SET",
          previous_value: prev, current_value: null, value: prev,
          display: prev == null ? null : dynamicsCount(prev),
          state: prev == null ? "UNAVAILABLE" : "VALID",
          count_month: dynamics.previousMonth || null,
          source_month: dynamics.currentMonth || null, compared_month: dynamics.previousMonth || null,
          source_ids: ["domestic_origin_context"],
        }));
      }
    }
  }
  return values;
}

// COMPARE spatial-sensitivity items (LENS_CIRCLE), from the frozen sensitivity
// model. These are interpretive window-sensitivity readings: the observed change
// is carried where the model authorised a numeric one, otherwise the item keeps
// its transition label and a withheld/interpretive state — never a fabricated 0.
function k11SensitivityUnit(item) {
  // The same unit rule spatialDeltaChangeText() renders the delta with — read
  // from the frozen item, never recomputed. Temperature is °C; density and count
  // name the metric's own unit from the shared i18n dictionary.
  if (item.deltaChangeKind === "temperature") return "°C";
  if (item.deltaChangeKind === "density") return bridgeT(`insight.unit.density.${item.metricId}`);
  return bridgeT(`insight.unit.count.${item.metricId}`);
}
function k11SensitivityValues() {
  const model = k11.compareSensitivity;
  if (!model || !Array.isArray(model.items)) return [];
  const metricSources = { tourism: "museum info".split(" "), stays: ["stay"], mobility: "bike rail".split(" "), utci: ["hati"] };
  return model.items.map((item) => {
    const numeric = Number.isFinite(item.deltaChange);
    return k11WithProvenance({
      // The delta carries its actual unit when the model authorised a numeric
      // change; an interpretive (withheld) item carries no unit because it has no
      // number — only the transition label.
      id: `sensitivity_${item.metricId}`, label: `Window sensitivity · ${item.metricId}`, scope: "LENS_CIRCLE",
      unit: numeric ? k11SensitivityUnit(item) : null, source_family: null,
      transition: item.transitionCode || null,
      value: numeric ? item.deltaChange : null,
      display: numeric ? spatialDeltaChangeText(item) : (item.transitionCode || null),
      state: numeric ? "VALID" : "INTERPRETIVE", comparison_basis: "WINDOW_SENSITIVITY",
      source_ids: metricSources[item.metricId] || [],
      // A Mobility sensitivity reading depends on the Lens windows, so it states the
      // extraction eligibility of the CURRENT (scenario) windows it was read from.
      ...(item.metricId === "mobility" && typeof lastHaloComparison !== "undefined" && lastHaloComparison?.metrics?.mobility
        ? { extraction_eligibility: k11MobilityExtractionBlock({ a_state: lastHaloComparison.metrics.mobility.aExtraction ?? null, b_state: lastHaloComparison.metrics.mobility.bExtraction ?? null, window: "CURRENT_SCENARIO" }) }
        : {}),
    });
  });
}

function k11ActiveBarrioFeature() {
  try {
    if (geographyIndex && areaModel && areaModel.profile && areaModel.profile.barrioId) {
      return geographyIndex.featureById("barrio", areaModel.profile.barrioId);
    }
  } catch (error) { /* best effort */ }
  return null;
}

// Geometry is gated by the VISIBLE reading (Finding 3): only the geometries that
// belong to the reading on screen are exported.
//   PLACE  → the active Lens circle(s) + the containing barrio outline.
//   COMPARE/LENS → both Lens circles.
//   COMPARE/AMBITO → the two official ámbito polygons (not the Lens circles).
//   CITY → no Lens geometry; the reading is municipality-wide.
function k11LensCircleFeature(which) {
  const centre = centerOf(which);
  return {
    scope: "LENS_CIRCLE", role: which === "B" ? "lensB" : "lensA", identity: which,
    geometry_kind: "generated_analytical_window",
    feature: { type: "Feature", properties: { radius_m: radii[which] }, geometry: k11CirclePolygon(centre.lat, centre.lon, radii[which]) },
  };
}
function k11BuildGeometry(mode, scope) {
  const geometry = [];
  try {
    if (mode === "COMPARE" && scope === "AMBITO") {
      if (planningState === "ready" && planningModel.index) {
        for (const [code, role] of [[ambitoCompare.a, "ambitoA"], [ambitoCompare.b, "ambitoB"]]) {
          if (!code) continue;
          const feature = planningModel.index.featureFor(code);
          if (feature) geometry.push({ scope: "PLANNING_AMBITO", role, identity: code, geometry_kind: "official_boundary", feature });
        }
      }
      return geometry;
    }
    if (mode === "CITY") return geometry; // municipality-wide: no Lens geometry
    // PLACE and COMPARE/LENS: the Lens circle(s).
    geometry.push(k11LensCircleFeature("A"));
    if (bEnabled) geometry.push(k11LensCircleFeature("B"));
    if (mode === "PLACE") {
      const barrio = k11ActiveBarrioFeature();
      if (barrio) geometry.push({ scope: "OFFICIAL_BARRIO", role: "barrio", identity: (barrio.properties && (barrio.properties.NOMBRE || barrio.properties.nombre)) || barrio.id || "barrio", geometry_kind: "official_boundary", feature: barrio });
    }
  } catch (error) { console.warn("K11 geometry assembly incomplete", error); }
  return geometry;
}

// Build the projection for the CURRENTLY VISIBLE reading (Finding 3). The values
// are chosen by the live mode, never by a retained comparison scope: a stale K10
// selection left in memory while PLACE or CITY is on screen is never exported.
function k11BuildProjection() {
  if (!shell.registry) return null;
  const mode = shell.modes ? shell.modes.currentMode() : "PLACE";
  const scope = mode === "COMPARE" ? ((typeof ambitoCompare !== "undefined" && ambitoCompare.scope) || "LENS") : null;

  let evidence = [];
  try {
    const surfaces = surfaceKeysFor(mode, currentFlags());
    const records = buildEvidenceRecords({ surfaces, registry: shell.registry });
    evidence = records.map((record) => ({
      surface: record.surface, scope: record.scope, unit: record.unit, derivation: record.derivation,
      sources: record.sources.map((source) => ({
        id: source.id, display_name: source.displayName, authority: source.authority,
        dataset_url: source.datasetUrl, artifact: source.artifact, builder: source.builder,
        freshness: source.freshness, interpretation_ceiling: source.interpretationCeiling,
      })),
    }));
  } catch (error) { console.warn("K11 provenance assembly incomplete", error); }

  let values = [];
  if (mode === "COMPARE" && scope === "AMBITO") {
    const model = ambitoCompare.model;
    if (model && Array.isArray(model.metrics)) values = model.metrics.map(k11AmbitoValue);
    values = values.concat(k11SensitivityValues());
  } else if (mode === "COMPARE" && scope === "LENS") {
    if (bEnabled && typeof lastHaloComparison !== "undefined" && lastHaloComparison && lastHaloComparison.metrics) {
      for (const id of lastHaloComparison.order) {
        const metric = lastHaloComparison.metrics[id];
        if (metric) values.push(k11LensValue(id, metric));
      }
    }
    values = values.concat(k11SensitivityValues());
  } else if (mode === "PLACE") {
    values = k11PlaceValues(k11.placeReading);
  } else if (mode === "CITY") {
    values = k11CityValues();
  }

  return {
    meta: {
      mode, comparison_scope: scope, reading: shell.reading, language: shellLanguage(),
      generated_at: new Date().toISOString(),
      // The deployment build this reading was exported from — a cache-busting
      // asset version, NOT a cryptographic fingerprint of the data. The
      // authoritative per-artifact identities (editions, sha256) travel in
      // sources.json; this id only distinguishes deployment builds.
      snapshot_id: K11_SNAPSHOT_ID, app_version: AREA_ASSET_VERSION,
      registry_contract_version: (shell.registry && shell.registry.contract_version) || null,
    },
    state_url: buildShareUrl(window.location.href, k11CurrentState()),
    values,
    evidence,
    geometry: k11BuildGeometry(mode, scope),
  };
}

function k11PolygonReading() {
  const mode = shell.modes ? shell.modes.currentMode() : "PLACE";
  return mode === "PLACE" ? polygonIsActiveGeometry()
    : mode === "COMPARE" && ambitoCompare.scope === "LENS" && (polygonIsActiveGeometry("A") || polygonIsActiveGeometry("B"));
}

// Deliver the five files via standards-only browser APIs (Blob + <a download>),
// no zip dependency. Browsers may block several automatic downloads, so a
// clickable fallback link for every file is always rendered — delivery status is
// never advertised as complete when it may have been blocked.
function k11DeliverFiles(bundle) {
  const status = document.getElementById("k11ShareStatus");
  const created = [];
  for (const file of bundle.files) {
    const url = URL.createObjectURL(new Blob([file.text], { type: file.mime }));
    created.push({ url, name: file.name });
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = file.name; anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }
  if (status) {
    status.dataset.tone = "ok";
    status.textContent = `${k11T("export.ready")} `;
    for (const { url, name } of created) {
      const link = document.createElement("a");
      link.href = url; link.download = name; link.textContent = name; link.className = "k11-export-link";
      status.append(link, document.createTextNode("  "));
    }
  }
  // Keep the object URLs alive long enough for the fallback links, then release.
  setTimeout(() => { for (const { url } of created) URL.revokeObjectURL(url); }, 120000);
}

function k11ExportEvidence() {
  const status = document.getElementById("k11ShareStatus");
  if (k11PolygonReading()) {
    if (status) { status.dataset.tone = "error"; status.textContent = shellT("compare.shape.exportPending"); }
    return;
  }
  try {
    const projection = k11BuildProjection();
    if (!projection || (projection.values.length === 0 && projection.evidence.length === 0)) {
      if (status) { status.dataset.tone = "error"; status.textContent = k11T("export.empty"); }
      return;
    }
    const bundle = buildEvidenceBundle(projection, shell.registry, { now: new Date() });
    k11DeliverFiles(bundle);
  } catch (error) {
    console.warn("K11 export failed", error);
    if (status) { status.dataset.tone = "error"; status.textContent = k11T("export.failed"); }
  }
}


// ------------------------------------------------------------ session file (#197)
// Save / restore a Lens reading, including each side's own geometry, as a local
// JSON file (no backend). The pure contract lives in js/evidence-url.js; this is
// only the adapter that reads the live workspace and applies a validated file.
const K11_SESSION_LIMITATIONS = Object.freeze([
  "Point-level counts use each confirmed geometry (circle or polygon). Official-area totals (population, licences, planning ámbitos) are not allocated to custom polygons.",
  "Saved readings are limited to: tourism, stays and mobility point counts, observed pedestrian activity (mean and counters) and heat (mean and samples), each only while its layer is on. This file is NOT a capture of every figure on screen.",
  "Explicitly excluded readings: category mix, nearest features and distances, density figures, the halo bars and decision guidance, and every official-area total (population, licences, hospitality, planning). They are recomputed from the restored geometry, not stored.",
  "Radial halo and radius sensitivity are circle-only and are not part of a session.",
  "Geometries are stored at full precision in exact vertex order; shared links round polygon vertices to about 0.1 m.",
  "Not included: planning-ámbito comparison, sensitivity baseline, licence grant-date window, hospitality selection and domestic-origin month.",
  "Saved readings are what the deployment identified by snapshot_id computed; recomputing after a restore can differ if source data or its availability changed.",
]);

function k11SessionReadings() {
  const shape = k11ActiveSpatialComparison();
  if (shape) {
    return Object.fromEntries(["A", "B"].map((side) => {
      const reading = (id, unit, field = "value") => {
        const value = shape.rows[id].sides[side];
        return { value: value[field] ?? null, status: value.status, unit };
      };
      return [side, {
        tourism: reading("tourism", "records inside the geometry"),
        stays: reading("stays", "catalogue listings inside the geometry"),
        mobility: reading("mobility", "nodes inside the geometry"),
        pedestrian: reading("pedestrian", "observed passages/hour (mean over counters inside)"),
        pedestrianCounters: reading("pedestrian", "counters inside the geometry", "samples"),
        heat: reading("utci", "°C (mean of samples inside)"),
        heatSamples: reading("utci", "samples inside the geometry", "samples"),
      }];
    }));
  }
  const rows = [["tourism", "tourism", ["museums", "info"]], ["stays", "stay", ["stays"]], ["mobility", "mobility", ["bikes", "rail"]]];
  const out = { A: {}, B: {} };
  for (const which of bEnabled ? ["A", "B"] : ["A"]) {
    const stats = statsFor(which);
    for (const [id, key, layers] of rows) {
      const status = combinedStatus(layerStatus, layers);
      const value = stats[key];
      out[which][id] = { value: status === "unavailable" || !Number.isFinite(value) ? null : value, status, unit: "records inside the geometry" };
    }
    // Observed pedestrian activity and heat are visible for both geometries when
    // their layers are on. "off" and "no sample" stay distinct from a zero.
    const ped = isPedestrianVisible() ? pedestrianStatsFor(which) : null;
    const pedStatus = !ped ? "off" : pedestrianStatus === "unavailable" ? "unavailable" : ped.evidence === "NONE" ? "no-sample" : pedestrianStatus;
    const pedHasValue = pedStatus !== "off" && pedStatus !== "unavailable" && pedStatus !== "no-sample";
    out[which].pedestrian = { value: pedHasValue && Number.isFinite(ped.meanObserved) ? ped.meanObserved : null, status: pedStatus, unit: "observed passages/hour (mean over counters inside)" };
    out[which].pedestrianCounters = { value: pedHasValue && Number.isFinite(ped.stationCount) ? ped.stationCount : null, status: pedStatus, unit: "counters inside the geometry" };
    const heat = isHatiVisible() ? heatStatsFor(which) : null;
    const heatStatus = !heat ? "off" : heat.evidence === "NONE" ? "no-sample" : "sampled";
    out[which].heat = { value: heat && heatStatus === "sampled" && Number.isFinite(heat.mean) ? heat.mean : null, status: heatStatus, unit: "°C (mean of samples inside)" };
    out[which].heatSamples = { value: heat && heatStatus === "sampled" && Number.isFinite(heat.count) ? heat.count : null, status: heatStatus, unit: "samples inside the geometry" };
  }
  return out;
}

function k11SessionGeometry(which) {
  const g = activeAnalysisGeometry(which);
  if (g.kind === ANALYSIS_GEOMETRY.POLYGON) {
    return { kind: "POLYGON", ring: g.ring.map((v) => ({ lat: v.lat, lon: v.lon })), areaKm2: polygonAreaKm2(g.ring), perimeterM: polygonPerimeterM(g.ring) };
  }
  return { kind: "CIRCLE", center: { lat: g.center.lat, lon: g.center.lon }, radiusM: g.radiusM, areaKm2: geometryAreaKm2(g) };
}

function k11SessionStatus(tone, text) {
  const status = document.getElementById("k11ShareStatus");
  if (status) { status.dataset.tone = tone; status.textContent = text; }
  return status;
}

function k11ActiveSpatialComparison() {
  return shell.modes?.currentMode() === "COMPARE" && ambitoCompare.scope === "LENS" && bEnabled
    ? lastShapeComparison : null;
}

function k11SpatialTranscript(model) {
  if (!model) return null;
  const rows = Object.fromEntries(Object.entries(model.rows).map(([id, row]) => [id, {
    ...row,
    densityUnit: row.densityDelta == null ? null : "records/km²",
    sources: row.sourceIds.map((sourceId) => shapeSource(sourceId, row)),
  }]));
  return { ...model, rows, areaUnit: "km²",
    coverageSource: { ...k11SourceProvenance("geography"),
      version: geographyMeta?.source_version?.datasets?.district?.published_version ?? null,
      license: geographyMeta?.source?.license ?? null, attribution: geographyMeta?.source?.attribution ?? null },
    registryVersion: shell.registry?.contract_version ?? null,
  };
}

const K11_SPATIAL_SESSION_LIMITATIONS = Object.freeze([
  "The session captures the spatial comparison reading shown in Compare, with source states, units and abstentions. It is not a capture of every figure in the workspace.",
  "Densities are represented records per full square kilometre, subject to municipal containment and source eligibility. A and B may share records. Aggregates belonging to official areas retain their original support.",
  "Geometries are serialized at full precision. A share link rounds polygon vertices and can change membership near a boundary.",
  "Restoration rebuilds the interface and checks the current evidence against this transcript. A different dataset edition or methodology may change the reading.",
]);

async function k11SaveSession() {
  const mode = shell.modes ? shell.modes.currentMode() : "PLACE";
  const lensScope = mode === "PLACE" || (mode === "COMPARE" && ambitoCompare.scope === "LENS");
  if (!lensScope) { k11SessionStatus("error", k11T("session.modeUnavailable")); return; }
  try {
    if (k11ActiveSpatialComparison()) await Promise.all([spatialGeographyReady, spatialRegistryReady]);
    const shape = k11ActiveSpatialComparison();
    const spatialComparison = k11SpatialTranscript(shape);
    const state = k11CurrentState();
    const geometries = { A: k11SessionGeometry("A"), B: k11SessionGeometry("B") };
    const readings = k11SessionReadings();
    let evidence = [];
    if (spatialComparison) {
      evidence = Object.values(spatialComparison.rows).map((row) => ({
        surface: row.id, unit: row.unit, sources: row.sources,
        scopes: Object.fromEntries(["A", "B"].map((side) =>
          [side, shapeScope(geometries[side].kind)])),
      }));
    } else {
      try { evidence = (k11BuildProjection() || { evidence: [] }).evidence; }
      catch (error) { /* provenance is best-effort; the file still names its snapshot */ }
    }
    const file = buildSessionFile({
      state, geometries, readings, evidence, spatialComparison,
      limitations: spatialComparison ? K11_SPATIAL_SESSION_LIMITATIONS : K11_SESSION_LIMITATIONS,
      meta: { generatedAt: new Date().toISOString(), snapshotId: K11_SNAPSHOT_ID,
        appVersion: spatialComparison ? AREA_PROFILE_MODULE_VERSION : AREA_ASSET_VERSION,
        deploymentCommit: spatialComparison ? await histDeploymentCommit() : null },

    });
    const stamp = file.generated_at.slice(0, 10);
    const text = JSON.stringify(file, null, 2);
    // Never hand out a file the importer would refuse (size, vertex count, ring
    // validity): run it through the very same parser first.
    const own = parseSessionFile(text, { snapshotId: K11_SNAPSHOT_ID, createPolygon: createPolygonGeometry });
    if (!own.ok) {
      const reasons = own.issues.map((i) => k11T(`reason.${i.code}`)).join("; ");
      k11SessionStatus("error", `${k11T("session.notExportable")} ${reasons}.`);
      return;
    }
    const status = k11SessionStatus("ok", `${k11T("session.saved")} `);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const name = `lens-session-${stamp}.json`;
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = name; anchor.rel = "noopener";
    document.body.append(anchor); anchor.click(); anchor.remove();
    if (status) {
      const link = document.createElement("a");
      link.href = url; link.download = name; link.textContent = name; link.className = "k11-export-link";
      status.append(link);
    }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (error) {
    console.warn("K11 session save failed", error);
    k11SessionStatus("error", k11T("session.failed"));
  }
}

function k11RefuseSession(result) {
  const reasons = result.issues.map((i) => k11T(`reason.${i.code}`)).join("; ");
  k11SessionStatus("error", `${k11T("session.refused")} ${reasons}.`);
}

async function k11RestoreSessionFile(file) {
  if (!file) return;
  // Refuse before reading a file that cannot be a session: the limit is applied
  // to the file itself, not only to its text.
  if (file.size > SESSION_LIMITS.maxChars * 4) { k11RefuseSession({ issues: [{ code: "SESSION_TOO_LARGE" }] }); return; }
  let text;
  try { text = await file.text(); } catch (error) { k11RefuseSession({ issues: [{ code: "SESSION_NOT_JSON" }] }); return; }
  const optionsOf = (id) => { const el = document.getElementById(id); return el ? [...el.options].map((o) => o.value) : undefined; };
  const result = parseSessionFile(text, {
    snapshotId: K11_SNAPSHOT_ID,
    createPolygon: createPolygonGeometry,
    knownTimesteps: optionsOf("timeSelect"),
    knownStayKinds: optionsOf("stayKindFilter"),
    knownRailModes: optionsOf("railModeFilter"),
  });
  // Validation is complete before anything is touched: a refused file leaves the
  // previous workspace exactly as it was.
  if (!result.ok) { k11RefuseSession(result); return; }
  if (result.spatialComparison) await Promise.all([spatialGeographyReady, spatialRegistryReady]);
  k11.suppress = true;
  try {
    if (typeof setCompareScope === "function" && result.state.mode === "COMPARE") setCompareScope("LENS");
    k11ApplyState({ ...result.state, sessionGeometry: true });
  } catch (error) {
    console.warn("K11 session apply failed", error);
    k11SessionStatus("error", k11T("session.failed"));
    return;
  } finally {
    k11.suppress = false;
  }
  k11CommitUrlState();
  k11RenderNotice(result);
  const comparison = compareSessionReadings(result.readings, k11SessionReadings());
  const spatialMatches = result.spatialComparison
    ? sameSessionSpatialComparison(result.spatialComparison, k11SpatialTranscript(k11ActiveSpatialComparison())) : true;
  const detail = !spatialMatches ? k11T("session.spatialDiffers")
    : !result.readings ? k11T("session.noReadings")
    : !comparison.comparable ? k11T("session.incomparable")
    : comparison.equivalent ? k11T("session.same")
    : `${k11T("session.differ")} ${comparison.differences.map((d) => `${d.side} ${d.metric}: ${d.stored ? (d.stored.value ?? d.stored.status) : "—"} → ${d.current ? (d.current.value ?? d.current.status) : "—"}`).join("; ")}.`;
  k11SessionStatus(!spatialMatches || (comparison.comparable && !comparison.equivalent) ? "error" : "ok", `${k11T("session.restored")} ${detail}`);
}

// --------------------------------------------------------------- UI wiring
(() => {
  k11ApplyCopy();
  k11CopyInitialized = true;
  polygonScopeSignature = null;
  renderPolygonScope();
  const shareBtn = document.getElementById("k11ShareBtn");
  if (shareBtn) shareBtn.addEventListener("click", () => { k11CopyShareLink(); });
  const dismiss = document.getElementById("k11RestoreDismiss");
  if (dismiss) dismiss.addEventListener("click", () => {
    const notice = document.getElementById("k11RestoreNotice");
    if (notice) notice.hidden = true;
  });
  const sessionBtn = document.getElementById("k11SessionBtn");
  if (sessionBtn) sessionBtn.addEventListener("click", k11SaveSession);
  const restoreBtn = document.getElementById("k11RestoreBtn");
  const restoreInput = document.getElementById("k11RestoreInput");
  if (restoreBtn && restoreInput) {
    restoreBtn.addEventListener("click", () => restoreInput.click());
    restoreInput.addEventListener("change", () => {
      const file = restoreInput.files && restoreInput.files[0];
      restoreInput.value = ""; // the same file can be chosen again after a refusal
      k11RestoreSessionFile(file);
    });
  }
  const exportBtn = document.getElementById("k11ExportBtn");
  if (exportBtn) exportBtn.addEventListener("click", () => {
    if (typeof k11ExportEvidence === "function") k11ExportEvidence();
  });
})();

// ===================================================================== M1
// Unified geographic search — the application adapter.
//
// The search MODEL lives in js/geo-search.js and is pure. This block is the only
// place that may touch Leaflet, the Lens or the camera, and it does so ONLY from
// an explicit user action on one of the two buttons below the selected result.
//
// Invariants this adapter upholds, each covered by a test:
//   * typing never moves a Lens, never moves the camera, never changes a radius,
//     never changes the mode and never toggles a layer;
//   * selecting a result draws an official outline and does nothing else;
//   * "View on map" frames the official geometry and moves no Lens;
//   * "Analyze with Lens" moves the ACTIVE Lens to a VERIFIED interior point of
//     the official geometry and takes the identical code path a map click takes
//     (marker.setLatLng + refresh), so radii stay independent, the active Lens
//     identity is respected and no evidence is recomputed by a different rule;
//   * no whole-area figure is ever attributed to the Lens circle: the surface
//     states the distinction in words every time the action is used.
//
// The index is built over indices the application already holds. No artifact is
// fetched for search and no geometry is parsed a second time.

map.createPane("geoSearchPane");
map.getPane("geoSearchPane").style.zIndex = "458";
map.getPane("geoSearchPane").style.pointerEvents = "none";

const geoSearch = {
  module: null,
  index: null,
  signature: null,
  indexBuildMs: null,
  query: "",
  results: [],
  selectedId: null,
  open: false,
  cameraMoves: 0,
  lensMoves: 0,
  lastAction: null,
  // The ONE source of truth for whether the result surface is shown, in both
  // presentations. It changes only through a reader action (activating the
  // field or activator, "/", the tour's explicit reveal) or a dismissal. A
  // layout decision or a module finishing its load never sets it.
  surfaceOpen: false,
  focusPending: false,
  // True while the application itself returns focus after a dismissal, so that
  // the focus event it causes is not mistaken for a reader reopening the surface.
  restoringFocus: false,
};
let geoSearchRenderer = null;
let geoSearchLayer = null;

// The finder starts CLOSED, so its resolver is not needed to render the page.
// The module is therefore kept OFF the critical path: it is fetched when the
// browser goes idle, or immediately on the first open if the reader gets there
// first, whichever happens sooner. The promise is memoised, so the two paths can
// race without ever issuing a second request.
//
// This is a loading decision only. Nothing about what search does, what it
// claims, or which universes it covers depends on when the module arrives: until
// it is here the surface reports its honest "loading" state, exactly as it does
// while the official artifacts are still in flight.
let geoSearchModuleRequest = null;

function loadGeoSearchModule() {
  if (geoSearchModuleRequest) return geoSearchModuleRequest;
  geoSearchModuleRequest = import(moduleUrl("geo-search.js"))
    .then((module) => {
      geoSearch.module = module;
      renderGeoSearch();
      return module;
    })
    .catch((error) => {
      geoSearch.module = null;
      console.warn("unified geographic search unavailable", error);
      renderGeoSearch();
      return null;
    });
  return geoSearchModuleRequest;
}

// Prefetch, so the common case is an already-loaded resolver by the time anyone
// reaches for it — but strictly AFTER the page has finished loading.
//
// Idle alone is not enough: the main thread can report idle while the official
// geography and planning artifacts are still in flight, and a measurement showed
// the fetch starting 10 ms BEFORE the load event ended. Waiting for `load` and
// only then asking for idle makes "not on the initial critical path" a property
// of the code rather than a hope about scheduler timing. The timeout bounds a
// browser that never reports idle; the setTimeout fallback covers engines
// without requestIdleCallback (Safari before 16.4).
function prefetchGeoSearchModule() {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => loadGeoSearchModule(), { timeout: 5000 });
  else setTimeout(loadGeoSearchModule, 1500);
}
// A task boundary is intentional.  `load` listeners run before the navigation
// timing entry records loadEventEnd, and WebKit can otherwise begin the import
// while that event is still being completed.
function scheduleGeoSearchPrefetch() { setTimeout(prefetchGeoSearchModule, 0); }
if (document.readyState === "complete") scheduleGeoSearchPrefetch();
else window.addEventListener("load", scheduleGeoSearchPrefetch, { once: true });

// Rebuild only when the set of AVAILABLE universes actually changes, so a render
// triggered by a Lens move or a language switch never re-walks the entity lists.
function ensureGeoSearchIndex() {
  if (!geoSearch.module) return null;
  const administrative = geographyState === "ready" && Boolean(geographyIndex);
  const ambito = planningState === "ready" && Boolean(planningModel.index);
  const signature = administrative + "|" + ambito;
  if (signature === geoSearch.signature) return geoSearch.index;
  geoSearch.signature = signature;
  if (!administrative && !ambito) {
    geoSearch.index = null;
    geoSearch.indexBuildMs = null;
    return null;
  }
  const started = performance.now();
  geoSearch.index = geoSearch.module.createGeoSearchIndex({
    geography: administrative ? geographyIndex : null,
    planning: ambito ? planningModel.index : null,
  });
  geoSearch.indexBuildMs = performance.now() - started;
  return geoSearch.index;
}

// The official GeoJSON feature behind an entry, taken from the SAME index the
// analytical surfaces read. Returns null when the universe that owns the entity
// is not loaded, so a stale selection can never resolve to the wrong geometry.
function geoSearchFeatureFor(entryId) {
  if (!entryId) return null;
  const separator = entryId.indexOf(":");
  if (separator < 0) return null;
  const type = entryId.slice(0, separator);
  const code = entryId.slice(separator + 1);
  if (type === "AMBITO") {
    return planningState === "ready" && planningModel.index ? planningModel.index.featureFor(code) : null;
  }
  const level = type === "MUNICIPALITY" ? "municipality" : type === "DISTRICT" ? "district" : type === "BARRIO" ? "barrio" : null;
  if (!level) return null;
  return geographyState === "ready" && geographyIndex ? geographyIndex.featureById(level, code) : null;
}

function geoSearchSelectedEntry() {
  if (!geoSearch.selectedId || !geoSearch.index) return null;
  return geoSearch.index.byId(geoSearch.selectedId);
}

// The ámbito's district, where — and only where — the development-state edition
// publishes one. It is the EDITION'S attribution, not a geometric containment,
// and is labelled as such. An ámbito with no published attribution says so.
function geoSearchAmbitoDistrict(code) {
  if (planningState !== "ready" || !planningModel.index) return null;
  const state = planningModel.index.developmentState(code);
  return state && state.district && state.district.name ? state.district : null;
}

const GEO_SEARCH_STYLE = Object.freeze({
  MUNICIPALITY: { color: "#8ea4bb", weight: 2, fillOpacity: 0.04 },
  DISTRICT: { color: "#5bb8d6", weight: 3, fillOpacity: 0.08 },
  BARRIO: { color: "#51e0b5", weight: 3, fillOpacity: 0.1 },
  AMBITO: { color: PLANNING_STROKE, weight: 3, fillOpacity: 0.14 },
});

// A selection highlight ONLY. It is drawn in its own pane below the Lens pane, is
// non-interactive, and replaces no administrative or planning layer: the boundary
// layers keep their own identity, styling and click behaviour untouched.
function renderGeoSearchHighlight() {
  if (geoSearchLayer) {
    map.removeLayer(geoSearchLayer);
    geoSearchLayer = null;
  }
  const entry = geoSearchSelectedEntry();
  if (!entry) return;
  const feature = geoSearchFeatureFor(entry.id);
  if (!feature) return;
  if (!geoSearchRenderer) geoSearchRenderer = L.canvas({ pane: "geoSearchPane", padding: 0.3 });
  const style = GEO_SEARCH_STYLE[entry.type] || GEO_SEARCH_STYLE.BARRIO;
  geoSearchLayer = L.geoJSON(feature, {
    pane: "geoSearchPane",
    renderer: geoSearchRenderer,
    interactive: false,
    style: () => ({ color: style.color, weight: style.weight, opacity: 1, fill: true, fillColor: style.color, fillOpacity: style.fillOpacity }),
  }).addTo(map);
}

// Placement is MEASURED, never assumed. The finder must not cover the analysis
// panel's mode navigation, and the panel is resizable by the reader, so a static
// breakpoint cannot decide this. When the live map corridor between the Layers
// rail and the analysis panel is wide enough, the finder sits IN that corridor
// and both the rail and the panel stay fully operable. When it is not — a phone,
// a tablet where the panel spans the width, or a desktop panel the reader has
// widened — the finder is an explicit transient overlay, dismissed with Escape or
// the close control.
const GEO_SEARCH_MIN_CORRIDOR_PX = 300;
const GEO_SEARCH_MIN_HEADER_INPUT_PX = 260;

function geoSearchCanInline() {
  const header = document.querySelector("header");
  const brand = header && header.querySelector(".brand");
  const tools = header && header.querySelector(".header-tools");
  // At tablet and below the analysis panel is a bottom sheet. Keep the finder
  // in its compact overlay there: an inline expanded question list would share
  // that sheet's hit area instead of offering a clear close/Escape dismissal.
  if (!header || !brand || !tools || window.matchMedia("(max-width:850px)").matches) return false;
  // `scrollWidth` is the intrinsic content width even after flexbox has shrunk a
  // child. Deliberately do not read the search panel: its own inline width must
  // not participate in the decision that decides whether it is inline.
  const gap = Number.parseFloat(getComputedStyle(header).columnGap) || 12;
  const available = header.clientWidth - brand.scrollWidth - tools.scrollWidth - 2 * gap;
  return available >= GEO_SEARCH_MIN_HEADER_INPUT_PX;
}

// Reflects `geoSearch.surfaceOpen` onto the DOM. Inline, the field is always
// present and only the surface toggles (CSS keys off data-open). Compact, the
// whole panel is the surface. Placement is an overlay concern: an inline field
// must never inherit the overlay's corridor offsets.
function applyGeoSearchOpenState() {
  const panel = document.getElementById("geoSearchPanel");
  const toggle = document.getElementById("geoSearchToggle");
  const questions = document.getElementById("geoSearchQuestions");
  if (!panel || !toggle) return;
  const inline = panel.dataset.presentation === "inline";
  const open = geoSearch.surfaceOpen;
  panel.dataset.open = open ? "true" : "false";
  panel.hidden = inline ? false : !open;
  toggle.setAttribute("aria-expanded", !inline && open ? "true" : "false");
  if (!open && questions) questions.open = false;
  if (inline) {
    delete panel.dataset.placement;
    document.documentElement.style.removeProperty("--geo-search-left");
    document.documentElement.style.removeProperty("--geo-search-width");
    applyInlineGeoSearchSurfaceGeometry();
  } else {
    document.documentElement.style.removeProperty("--geo-search-inline-surface-width");
    if (open) applyGeoSearchPlacement();
  }
}

function syncGeoSearchPresentation({ focus = false } = {}) {
  const panel = document.getElementById("geoSearchPanel");
  const toggle = document.getElementById("geoSearchToggle");
  if (!panel || !toggle) return;
  const wasInline = panel.dataset.presentation === "inline";
  const inline = geoSearchCanInline();
  // A change of presentation ends the interaction. The surface geometry that
  // was open belonged to the other layout, and carrying it across a resize is
  // what let stale placement survive; the reader reopens it explicitly.
  const hadFocus = wasInline !== inline && geoSearch.surfaceOpen && panel.contains(document.activeElement);
  if (wasInline !== inline) { geoSearch.surfaceOpen = false; geoSearch.focusPending = false; }
  panel.dataset.presentation = inline ? "inline" : "overlay";
  applyGeoSearchOpenState();
  if (inline) {
    renderGeoSearch();
    if (focus) focusGeoSearchQuery();
  }
  if (hadFocus) restoreGeoSearchFocus(inline ? document.getElementById("geoSearchQuery") : toggle);
}

// Returns focus after a dismissal without that focus counting as the reader
// activating the field again.
function restoreGeoSearchFocus(node) {
  if (!node) return;
  geoSearch.restoringFocus = true;
  try { node.focus(); } finally { geoSearch.restoringFocus = false; }
}

// The inline surface hangs from the field and is anchored in CSS (to the
// header-tall search cell), so nothing about its vertical position is measured.
// Only its WIDTH is: it must stop before the analysis panel, whose width the
// reader can resize. The value exists only while the surface is open, so it can
// never describe a previous viewport for a surface that is not on screen.
function applyInlineGeoSearchSurfaceGeometry() {
  const panel = document.getElementById("geoSearchPanel");
  const root = document.documentElement;
  if (!panel || panel.dataset.presentation !== "inline" || !geoSearch.surfaceOpen) {
    root.style.removeProperty("--geo-search-inline-surface-width");
    return;
  }
  const analysis = document.getElementById("analysisPanel");
  const panelRect = panel.getBoundingClientRect();
  const analysisRect = analysis && analysis.offsetWidth ? analysis.getBoundingClientRect() : null;
  const width = analysisRect ? Math.floor(analysisRect.left - panelRect.left - 12) : panelRect.width;
  root.style.setProperty("--geo-search-inline-surface-width", `${Math.max(0, width)}px`);
}

function focusGeoSearchQuery() {
  const focus = () => {
    const input = document.getElementById("geoSearchQuery");
    // The resolver and official universes can still be loading when the compact
    // overlay first appears. Disabled controls cannot receive focus in WebKit;
    // retain the request until renderGeoSearch enables the real field.
    if (!input || input.disabled) return;
    geoSearch.focusPending = false;
    // WebKit needs layout for a just-unhidden overlay before it accepts focus.
    void input.offsetHeight;
    input.focus();
  };
  focus();
  // Safari/WebKit can ignore focus while the just-unhidden overlay has not
  // completed layout.  Retrying in the next frame preserves keyboard opening.
  requestAnimationFrame(focus);
}

function applyGeoSearchPlacement() {
  const panel = document.getElementById("geoSearchPanel");
  // Corridor placement belongs to the overlay presentation only.
  if (!panel || panel.hidden || panel.dataset.presentation !== "overlay") return;
  const analysis = document.getElementById("analysisPanel");
  const rail = document.getElementById("layerRail");
  const root = document.documentElement;
  const analysisRect = analysis && analysis.offsetWidth ? analysis.getBoundingClientRect() : null;
  const railRect = rail && !rail.hidden && rail.offsetWidth ? rail.getBoundingClientRect() : null;
  // The zoom control sits at the corridor's left edge; the finder starts to its
  // right so that opening it never covers a map control.
  const zoom = document.querySelector(".leaflet-control-zoom");
  const zoomRect = zoom && zoom.offsetWidth ? zoom.getBoundingClientRect() : null;
  const clearOfRail = railRect ? Math.round(railRect.right + 12) : 18;
  const left = zoomRect && zoomRect.right + 12 > clearOfRail && zoomRect.left < clearOfRail + 60 ? Math.round(zoomRect.right + 12) : clearOfRail;
  const available = analysisRect ? Math.round(analysisRect.left - left - 12) : 0;
  if (railRect && analysisRect && available >= GEO_SEARCH_MIN_CORRIDOR_PX) {
    root.style.setProperty("--geo-search-left", left + "px");
    root.style.setProperty("--geo-search-width", Math.min(420, available) + "px");
    panel.dataset.placement = "corridor";
    return;
  }
  root.style.removeProperty("--geo-search-left");
  root.style.removeProperty("--geo-search-width");
  panel.dataset.placement = "overlay";
}

// The single entry for opening or closing the surface on a reader's behalf.
// `focus:false` is for activations that already carry focus (the field itself).
function setGeoSearchOpen(open, { focus = true } = {}) {
  // The finder and the command panel share the same overlay corner; opening one closes the other.
  if (open) document.dispatchEvent(new Event("nl-command:close"));
  const panel = document.getElementById("geoSearchPanel");
  if (!panel || !document.getElementById("geoSearchToggle")) return;
  const inline = geoSearchCanInline();
  const opening = Boolean(open) && !geoSearch.surfaceOpen;
  panel.dataset.presentation = inline ? "inline" : "overlay";
  geoSearch.surfaceOpen = Boolean(open);
  geoSearch.focusPending = Boolean(open) && focus;
  applyGeoSearchOpenState();
  if (!open) return;
  // Opening is the deadline for the resolver. If the idle prefetch has not run
  // yet this issues the request now and the surface shows its loading state
  // until it resolves; if it has, this is a no-op on the memoised promise.
  loadGeoSearchModule();
  loadQuestionExplorer();
  // The compact overlay has no other room, so it presents the explorer open.
  // The inline surface offers it as a collapsed entry the reader expands.
  const questions = document.getElementById("geoSearchQuestions");
  if (!inline && opening && questions) questions.open = true;
  renderGeoSearch();
  if (focus) focusGeoSearchQuery();
}

// Closing clears the QUERY and the SELECTION, including the map highlight, so a
// dismissed search leaves no outline on the map that nothing on screen explains.
function clearGeoSearch() {
  geoSearch.query = "";
  geoSearch.results = [];
  geoSearch.selectedId = null;
  geoSearch.lastAction = null;
  const input = document.getElementById("geoSearchQuery");
  if (input) input.value = "";
  renderGeoSearchHighlight();
  renderGeoSearch();
}

function selectGeoSearchResult(entryId) {
  if (!geoSearch.index || !geoSearch.index.byId(entryId)) return false;
  if (!geoSearchFeatureFor(entryId)) return false;
  geoSearch.selectedId = entryId;
  geoSearch.lastAction = null;
  renderGeoSearchHighlight();
  renderGeoSearch();
  return true;
}

function geoSearchInteriorPoint(entry) {
  if (!entry || !geoSearch.module) return null;
  const feature = geoSearchFeatureFor(entry.id);
  if (!feature || !feature.geometry) return null;
  return geoSearch.module.interiorPointOf(feature.geometry);
}

// An explicit camera action, and nothing else: no Lens, no radius, no layer, no
// mode. fitBounds matches the existing explorer's camera semantics exactly.
function showGeoSearchOnMap() {
  if (!geoSearchLayer) return false;
  map.fitBounds(geoSearchLayer.getBounds(), { padding: [32, 32], maxZoom: 15, animate: false });
  geoSearch.cameraMoves += 1;
  geoSearch.lastAction = "VIEW_MAP";
  renderGeoSearch();
  return true;
}

// An explicit Lens action. It moves the ACTIVE Lens only, to a point containment
// has CONFIRMED lies inside the official geometry, and leaves radius A, radius B,
// the active-Lens identity, the mode and every layer exactly as they were.
function analyzeGeoSearchWithLens() {
  if (histCompare.active) return false; // comparison mode: no Lens moves
  const entry = geoSearchSelectedEntry();
  if (!entry || entry.type === "MUNICIPALITY") return false;
  const point = geoSearchInteriorPoint(entry);
  if (!point) return false;
  const latlng = L.latLng(point.lat, point.lon);
  lenses[active].marker.setLatLng(latlng);
  lenses[active].circle.setLatLng(latlng);
  refresh();
  geoSearch.lensMoves += 1;
  geoSearch.lastAction = "ANALYZE";
  renderGeoSearch();
  return true;
}

// ------------------------------------------------ spatial command adapter (Gate 1)
// Executes a structured command from js/spatial-command.js through the SAME Lens
// controls a person uses by hand (docs/SPATIAL_COMMAND_V1.md). It is not an input
// surface: nothing here reads text, audio or a model, and no product UI calls it.
// It is reachable only through the gated test seam below.
//
//   * Prepare first, mutate after. The pure contract validates the command and
//     builds the complete target from a READ-ONLY snapshot; nothing changes unless
//     every field and every side resolved.
//   * Execute with the app's own primitives — marker/circle placement, the
//     standard radius rule, the mode controller, activateLens() and refresh() —
//     the same path as a map click, the radius slider, "Analyze with Lens" and
//     "View on map". No reading is computed here; refresh() recomputes them all.
//   * Verify, and roll back. The resulting Lens state is read back and compared
//     with the target; an exception or a mismatch restores the snapshot taken
//     before execution, so a command never leaves a half-applied map.
//   * Leave everything else alone: layers, language, basemap, metric focus,
//     polygons, drafts, ámbito selection and the geographic-search surface.

// The official geometry + verified interior point behind an area id, from the
// SAME indices the analytical surfaces and the geographic search read.
const spatialCommandResolveArea = (id) => {
  if (!geoSearch.module) return { status: "NOT_READY" };
  const type = id.slice(0, id.indexOf(":"));
  const universeReady = type === "AMBITO"
    ? planningState === "ready" && Boolean(planningModel.index)
    : geographyState === "ready" && Boolean(geographyIndex);
  if (!universeReady) return { status: "NOT_READY" };
  const index = ensureGeoSearchIndex();
  const entry = index ? index.byId(id) : null;
  const feature = entry ? geoSearchFeatureFor(id) : null;
  if (!entry || !feature || !feature.geometry) return { status: "NOT_FOUND" };
  const box = L.geoJSON(feature).getBounds();
  return {
    status: "OK",
    type: entry.type,
    name: entry.name,
    point: entry.type === "MUNICIPALITY" ? null : geoSearch.module.interiorPointOf(feature.geometry),
    bounds: { south: box.getSouth(), west: box.getWest(), north: box.getNorth(), east: box.getEast() },
  };
};

// Read-only. The active Lens's polygon workspace lives in the scalar mirrors, the
// other Lens's in polygonLensState, so both are read without savePolygonLens().
const spatialCommandLensGeometry = (which) => {
  const live = which === active;
  const mode = live ? geometryMode : polygonLensState[which].mode;
  const geometry = live ? polygonGeometry : polygonLensState[which].geometry;
  const editing = live ? polygonDrawing || polygonEditing : polygonLensState[which].drawing || polygonLensState[which].editing;
  return { geometry: mode === ANALYSIS_GEOMETRY.POLYGON && geometry ? "POLYGON" : "CIRCLE", editing: Boolean(editing) };
};

const spatialCommandContext = () => {
  const lens = (which) => {
    const c = centerOf(which);
    return { lat: c.lat, lon: c.lon, radiusM: radiusFor(which), ...spatialCommandLensGeometry(which) };
  };
  const view = map.getCenter();
  return {
    mode: shell.modes ? shell.modes.currentMode() : "PLACE",
    compareScope: ambitoCompare.scope || "LENS",
    lensBEnabled: bEnabled,
    lensBInitialized: lensBHasBeenInitialized,
    activeLens: active,
    historicalComparisonActive: Boolean(histCompare.active),
    lenses: { A: lens("A"), B: lens("B") },
    camera: { lat: view.lat, lon: view.lng, zoom: map.getZoom() },
    zoomRange: { min: map.getMinZoom(), max: map.getMaxZoom() },
    resolveArea: spatialCommandResolveArea,
    layers: spatialCommandLayers(),
    basemap: { requested: activeBasemapName, keyless: !cartoBasemapKey, pnoa: Boolean(pnoaLayer) },
    baselineCaptured: Boolean(spatialBaseline),
    metricFocus: Boolean(selectedHaloMetric),
    planningExplorerSelected: Boolean(planningExplorer.selectedCode),
    drawnShapes: ["A", "B"].some((w) => spatialCommandLensGeometry(w).geometry === "POLYGON"),
    networkEvidence: networkEvidenceContext(),
  };
};

// Version 2: the layer catalog is the rail's own toggles. A layer is "available" when
// its evidence is present; being hidden and being unloaded are different facts.
const SPATIAL_COMMAND_POI_SOURCES = Object.freeze({ museum: "museums", info: "info", stay: "stays", bike: "bikes", rail: "rail" });
const spatialCommandLayerToggle = (id) => document.querySelector(`input[data-layer="${id}"]`);
const spatialCommandLayerAvailability = (id, toggle) => {
  const records = (ok) => (!deploymentPoiRecordsReady ? "NOT_READY" : ok ? "OK" : "UNAVAILABLE");
  if (Object.prototype.hasOwnProperty.call(SPATIAL_COMMAND_POI_SOURCES, id)) return records(layerStatus[SPATIAL_COMMAND_POI_SOURCES[id]] !== "unavailable");
  if (id === "park") return records(parkStatus !== "unavailable");
  if (id === "heat") return records(hatiAssets.length > 0);
  if (id === "hospitality") return hospitalityState === "ready" ? "OK" : hospitalityState === "loading" ? "NOT_READY" : "UNAVAILABLE";
  if (id === "licences") return licenceState === "unavailable" ? "UNAVAILABLE" : "OK";
  return toggle.disabled || toggle.getAttribute("aria-disabled") === "true" ? "UNAVAILABLE" : "OK";
};
const spatialCommandLayers = () => Object.fromEntries(SPATIAL_COMMAND_LAYERS.flatMap((id) => {
  const toggle = spatialCommandLayerToggle(id);
  return toggle ? [[id, { visible: toggle.checked, availability: spatialCommandLayerAvailability(id, toggle), loadsOnShow: id === "licences" && licenceState === "idle" }]] : [];
}));

// The resulting Lens and camera state, read back from the application. Positions,
// radii and identities only — never a reading.
const spatialCommandLiveState = () => {
  const lens = (which) => {
    const c = centerOf(which);
    return { lat: c.lat, lon: c.lon, radiusM: radiusFor(which), geometry: spatialCommandLensGeometry(which).geometry };
  };
  const view = map.getCenter();
  return {
    mode: shell.modes ? shell.modes.currentMode() : "PLACE",
    activeLens: active,
    lensBEnabled: bEnabled,
    lensA: lens("A"),
    lensB: bEnabled ? lens("B") : null,
    camera: { lat: view.lat, lon: view.lng, zoom: map.getZoom() },
  };
};

const spatialCommandPlaceLens = (which, lat, lon, radiusM) => {
  const latlng = L.latLng(lat, lon);
  lenses[which].marker.setLatLng(latlng);
  lenses[which].circle.setLatLng(latlng);
  setLensRadius(which, radiusM); // the app's standard rule; validated values pass unchanged
  lenses[which].circle.setRadius(radiusFor(which));
};

const spatialCommandApplyLens = (target) => {
  if (shell.modes.currentMode() !== target.mode) shell.modes.setMode(target.mode);
  for (const which of ["A", "B"]) {
    const t = target.lenses[which];
    spatialCommandPlaceLens(which, t.lat, t.lon, t.radiusM);
  }
  // Syncs the slider, labels and polygon workspace, then runs refresh() once more
  // with every Lens already in place.
  activateLens(target.activeLens);
};

const spatialCommandApplyCamera = (camera) => {
  if (camera.fit) {
    const f = camera.fit;
    map.fitBounds(L.latLngBounds([f.south, f.west], [f.north, f.east]), { padding: [camera.paddingPx, camera.paddingPx], maxZoom: camera.maxZoom, animate: false });
  } else {
    map.setView([camera.view.lat, camera.view.lon], camera.view.zoom, { animate: false });
  }
};

// Version 2 uses the manual controls themselves: the mode controller and Lens buttons'
// functions, the rail toggle's own click, and the base-map select's own change.
const spatialCommandApplyMode = (target) => {
  if (shell.modes.currentMode() !== target.mode) shell.modes.setMode(target.mode);
  if (bEnabled !== target.lensBEnabled) {
    if (target.lensBEnabled) enableLensB();
    else disableLensB();
  }
  if (active !== target.activeLens) activateLens(target.activeLens);
};
// An exception inside a control's own event handler does not reach the caller of click()
// or dispatchEvent(): the browser only reports it. Listen for that report, so a failed
// handler is never mistaken for an applied command.
const spatialCommandViaControl = (act) => {
  let fault = null;
  const onError = (event) => { fault = event.error || new Error(event.message); };
  window.addEventListener("error", onError);
  try { act(); } finally { window.removeEventListener("error", onError); }
  if (fault) throw fault;
};
// The switch and what is actually drawn are read separately.
const spatialCommandLayerOnMap = (id) => (id === "hospitality" ? hospitalityVisible : map.hasLayer(groups[id]));
const spatialCommandLayerIs = (id, visible) => spatialCommandLayerToggle(id).checked === visible && spatialCommandLayerOnMap(id) === visible;
const spatialCommandSetLayer = (id, visible) => spatialCommandViaControl(() => {
  const toggle = spatialCommandLayerToggle(id);
  if (toggle.checked !== visible) toggle.click();
  else if (spatialCommandLayerOnMap(id) !== visible) toggle.onchange();
});
const spatialCommandBasemapState = () => {
  const select = document.getElementById("basemapSelect");
  return {
    selected: select.value,
    applied: activeBasemapName,
    onMap: Boolean(activeBasemap) && map.hasLayer(activeBasemap),
    provider: select.dataset.effectiveProvider || null,
    fallbackReason: select.dataset.fallbackReason || null,
  };
};
const spatialCommandBasemapIs = (name) => {
  const state = spatialCommandBasemapState();
  return state.selected === name && state.applied === name && state.onMap;
};
const spatialCommandSetBasemap = (name) => spatialCommandViaControl(() => {
  const select = document.getElementById("basemapSelect");
  select.value = name;
  select.dispatchEvent(new Event("change", { bubbles: true }));
});

// Version-1 receipts keep their shape. A version-2 receipt also reads back the object the
// command names and the workspace facts a command can disturb. Booleans and ids only.
const spatialCommandReceiptState = (input) => {
  const live = spatialCommandLiveState();
  const validated = validateSpatialCommand(input);
  if (!validated.ok || validated.command.version !== SPATIAL_COMMAND_CARTO_VERSION) return live;
  const command = validated.command;
  const state = {
    ...live,
    workspace: { sensitivityBaseline: Boolean(spatialBaseline), explorerSelection: planningExplorer.selectedCode, metricFocus: selectedHaloMetric },
  };
  if (command.action === "set_layer") {
    const toggle = spatialCommandLayerToggle(command.layer);
    state.layer = { id: command.layer, switchedOn: toggle.checked, onMap: spatialCommandLayerOnMap(command.layer), availability: spatialCommandLayerAvailability(command.layer, toggle) };
  }
  if (command.action === "set_basemap") state.basemap = spatialCommandBasemapState();
  return state;
};

const spatialCommandSnapshot = () => ({
  mode: shell.modes.currentMode(),
  active,
  bEnabled,
  bInitialized: lensBHasBeenInitialized,
  lenses: {
    A: { ...centerOf("A"), radiusM: radiusFor("A") },
    B: { ...centerOf("B"), radiusM: radiusFor("B") },
  },
  view: { center: map.getCenter(), zoom: map.getZoom() },
  // A captured Spatial Sensitivity baseline is an immutable snapshot that the app
  // drops on any centre change, so a failed command that moved a centre would
  // otherwise lose it for good. Kept by reference; restored with the centres.
  baseline: spatialBaseline,
  baselineNotice: spatialBaselineNotice,
  // Leaving Compare clears the locked metric, and leaving Place the explorer selection
  // (with its query and return view). Some layers open the Place Detail disclosure.
  metric: selectedHaloMetric,
  explorer: { query: planningExplorer.query, selectedCode: planningExplorer.selectedCode, returnView: planningReturnView },
  detailOpen: Boolean(document.getElementById("placeDetail")?.open),
  // The cached A/B reading behind the Bridge and Insight. With Lens B off no render
  // rewrites it, so a command that enabled Lens B would leave one behind.
  comparison: { states: lastBridgeStates, context: lastBridgeContext },
  basemap: spatialCommandBasemapState(),
});

// The dimensions where the live state differs from `target` (empty when equal).
const spatialCommandMismatch = (target) => {
  const differences = [];
  if (shell.modes.currentMode() !== target.mode) differences.push("mode");
  if (active !== target.activeLens) differences.push("activeLens");
  if (bEnabled !== target.lensBEnabled) differences.push("lensBEnabled");
  for (const which of ["A", "B"]) {
    const c = centerOf(which);
    const t = target.lenses[which];
    if (c.lat !== t.lat || c.lon !== t.lon) differences.push(`lens${which}.centre`);
    if (radiusFor(which) !== t.radiusM) differences.push(`lens${which}.radiusM`);
  }
  return differences;
};

// Puts back what a command can disturb besides the object it names.
const spatialCommandRestoreWorkspace = (snapshot) => {
  const explorer = snapshot.explorer;
  if (explorer.selectedCode && planningExplorer.selectedCode !== explorer.selectedCode) {
    planningExplorer.query = explorer.query;
    planningExplorer.selectedCode = explorer.selectedCode;
    planningReturnView = explorer.returnView;
    document.getElementById("planningExplorerQuery").value = explorer.query;
    renderPlanningExplorerPolygon();
    renderPlanningExplorer();
  }
  if (selectedHaloMetric !== snapshot.metric) {
    selectedHaloMetric = snapshot.metric;
    setHaloMetricFocus(snapshot.metric, null, false);
  }
  const detail = document.getElementById("placeDetail");
  if (detail && detail.open !== snapshot.detailOpen) detail.open = snapshot.detailOpen;
};

// True only if every one of those is as it was before the command.
const spatialCommandWorkspaceRestored = (snapshot) => spatialBaseline === snapshot.baseline
  && spatialBaselineNotice === snapshot.baselineNotice
  && selectedHaloMetric === snapshot.metric
  && planningExplorer.selectedCode === snapshot.explorer.selectedCode
  && (!snapshot.explorer.selectedCode || (planningExplorer.query === snapshot.explorer.query && planningReturnView === snapshot.explorer.returnView))
  && Boolean(document.getElementById("placeDetail")?.open) === snapshot.detailOpen
  && lensBHasBeenInitialized === snapshot.bInitialized;

const spatialCommandRestore = (snapshot, kind, plan) => {
  if (kind === "camera") {
    map.setView(snapshot.view.center, snapshot.view.zoom, { animate: false });
    return true;
  }
  if (kind === "layer") {
    spatialCommandSetLayer(plan.before.layer, plan.before.visible);
    // HATI changes the evidence contract, which drops a captured baseline.
    spatialBaseline = snapshot.baseline;
    spatialBaselineNotice = snapshot.baselineNotice;
    spatialCommandRestoreWorkspace(snapshot);
    refresh();
    return spatialCommandLayerIs(plan.before.layer, plan.before.visible) && spatialCommandWorkspaceRestored(snapshot);
  }
  if (kind === "basemap") {
    spatialCommandSetBasemap(snapshot.basemap.applied);
    // A previous tile-error fallback cannot be re-created on demand: then this is false.
    const now = spatialCommandBasemapState();
    return spatialCommandBasemapIs(snapshot.basemap.applied) && now.provider === snapshot.basemap.provider
      && now.fallbackReason === snapshot.basemap.fallbackReason && spatialCommandWorkspaceRestored(snapshot);
  }
  if (shell.modes.currentMode() !== snapshot.mode) shell.modes.setMode(snapshot.mode);
  if (bEnabled !== snapshot.bEnabled) {
    if (snapshot.bEnabled) enableLensB();
    else disableLensB();
  }
  lensBHasBeenInitialized = snapshot.bInitialized;
  for (const which of ["A", "B"]) {
    const s = snapshot.lenses[which];
    spatialCommandPlaceLens(which, s.lat, s.lon, s.radiusM);
  }
  // After the centres are back (so the validity guard sees the original places)
  // and before the final refresh renders the baseline panel.
  spatialBaseline = snapshot.baseline;
  spatialBaselineNotice = snapshot.baselineNotice;
  activateLens(snapshot.active);
  if (!snapshot.bEnabled) {
    lastBridgeStates = snapshot.comparison.states;
    lastBridgeContext = snapshot.comparison.context;
  }
  spatialCommandRestoreWorkspace(snapshot);
  return (snapshot.bEnabled || (lastBridgeStates === snapshot.comparison.states && lastBridgeContext === snapshot.comparison.context))
    && spatialCommandMismatch({ mode: snapshot.mode, activeLens: snapshot.active, lensBEnabled: snapshot.bEnabled, lenses: snapshot.lenses }).length === 0
    && spatialCommandWorkspaceRestored(snapshot);
};

// prepare(input) -> the pure contract's result. Reads only.
const prepareSpatialCommandNow = (input) => prepareSpatialCommand(input, spatialCommandContext());

// Version 3 is asynchronous (the panel fetches the published aggregate). "Applied" is
// only claimed after the panel is read back showing what was asked, with the reading
// taken from the same model it renders; an export must also verify.
const executeNetworkCommand = async (input, prepared) => {
  const api = networkEvidenceCommand;
  const plan = prepared.plan;
  const target = plan.target;
  const previous = api.snapshot();
  const panelState = () => {
    const now = api.snapshot();
    return { panel: { open: now.on, areaId: now.areaId, thresholdM: now.threshold } };
  };
  let fault = null;
  let evidence;
  try {
    await api.apply(target);
    const now = api.snapshot();
    const differences = [];
    if (!now.on || now.minimised || now.status !== "AGGREGATE") differences.push("panel");
    if (now.areaId !== target.areaId) differences.push("area");
    if (now.threshold !== target.thresholdM) differences.push("thresholdM");
    if (target.areaIds.length > 1 && !(now.compareOpen && target.areaIds.every((id) => (now.comparison || []).some((r) => r.area.id === id)))) differences.push("comparison");
    if (differences.length) fault = { code: SPATIAL_COMMAND_ERROR.EXECUTION_STATE_MISMATCH, field: null, detail: { differences } };
    else {
      evidence = { topic: target.topic, reading: api.read(target) };
      if (target.topic === "export") {
        evidence.dossier = await api.exportDossier();
        if (!evidence.dossier?.verified) fault = { code: SPATIAL_COMMAND_ERROR.EXECUTION_FAILED, field: null, detail: { message: "dossier" } };
      }
    }
  } catch (error) {
    fault = { code: SPATIAL_COMMAND_ERROR.EXECUTION_FAILED, field: null, detail: { message: String((error && error.message) || error) } };
  }
  if (!fault) return buildSpatialCommandReceipt({ input, prepared, status: SPATIAL_COMMAND_STATUS.APPLIED, state: panelState(), evidence: Object.freeze(evidence) });
  let rolledBack = false;
  try { rolledBack = await api.restore(previous); } catch (error) { rolledBack = false; }
  return buildSpatialCommandReceipt({ input, prepared, status: SPATIAL_COMMAND_STATUS.FAILED, error: fault, state: panelState(), rolledBack });
};

// execute(input) -> receipt (a Promise of one for version 3). Always re-prepares against
// the CURRENT state, so a plan can never be applied to a map that has changed since it
// was made.
const executeSpatialCommand = (input) => {
  const prepared = prepareSpatialCommandNow(input);
  if (!prepared.ok) {
    return buildSpatialCommandReceipt({ input, prepared, status: SPATIAL_COMMAND_STATUS.REJECTED, state: spatialCommandReceiptState(input) });
  }
  const plan = prepared.plan;
  if (plan.kind === "evidence") return executeNetworkCommand(input, prepared);
  if (!plan.changed) {
    return buildSpatialCommandReceipt({ input, prepared, status: SPATIAL_COMMAND_STATUS.NO_CHANGE, state: spatialCommandReceiptState(input) });
  }
  const snapshot = spatialCommandSnapshot();
  let fault = null;
  try {
    if (plan.kind === "camera") spatialCommandApplyCamera(plan.target.camera);
    else {
      let differences = [];
      if (plan.kind === "layer") {
        spatialCommandSetLayer(plan.target.layer, plan.target.visible);
        if (!spatialCommandLayerIs(plan.target.layer, plan.target.visible)) differences = ["layer"];
      } else if (plan.kind === "basemap") {
        spatialCommandSetBasemap(plan.target.basemap);
        if (!spatialCommandBasemapIs(plan.target.basemap)) differences = ["basemap"];
      } else {
        if (plan.kind === "mode") spatialCommandApplyMode(plan.target);
        else spatialCommandApplyLens(plan.target);
        differences = spatialCommandMismatch(plan.target);
      }
      if (differences.length) fault = { code: SPATIAL_COMMAND_ERROR.EXECUTION_STATE_MISMATCH, field: null, detail: { differences } };
    }
  } catch (error) {
    fault = { code: SPATIAL_COMMAND_ERROR.EXECUTION_FAILED, field: null, detail: { message: String((error && error.message) || error) } };
  }
  if (!fault) {
    return buildSpatialCommandReceipt({ input, prepared, status: SPATIAL_COMMAND_STATUS.APPLIED, state: spatialCommandReceiptState(input) });
  }
  let rolledBack = false;
  try { rolledBack = spatialCommandRestore(snapshot, plan.kind, plan); } catch (error) { rolledBack = false; }
  return buildSpatialCommandReceipt({ input, prepared, status: SPATIAL_COMMAND_STATUS.FAILED, error: fault, state: spatialCommandReceiptState(input), rolledBack });
};

// Test seam only — the same double gate as every other seam in this file
// (?haloRegressionTest=1 AND a loopback / private-LAN host). Not a product API.
if (haloRegressionRequested && haloRegressionLocal) {
  window.__SPATIAL_COMMAND_TEST__ = Object.freeze({
    prepare: (input) => prepareSpatialCommandNow(input),
    execute: (input) => executeSpatialCommand(input),
    state: () => spatialCommandLiveState(),
    // The app's OWN per-Lens readings (the session-export reader), so a test can
    // compare command and manual results on evidence, not on the receipt.
    readings: () => k11SessionReadings(),
  });
}

// ------------------------------------------------ typed map command (Gate 2)
// A visible, bounded input over the Gate 1 adapter above (docs/NATURAL_LANGUAGE_COMMAND_V1.md).
//
//   text -> parseNaturalCommand (js/nl-command.js, pure, fixed grammar)
//        -> official entity resolution through the SAME geographic search index
//        -> structured command v1 -> prepareSpatialCommandNow (read-only plan)
//        -> interpretation preview -> explicit Execute -> executeSpatialCommand.
//
// This is NOT an assistant: no model, no network, no remote audio processing, no generated
// prose about evidence. Every sentence shown is a localized template filled from
// the plan the Spatial Command Core itself produced. Nothing is exposed on
// `window`; the only caller of the adapter from the product is this block, and
// only from the Execute button after the person has seen the interpretation.
// Rejected, ambiguous or stale interpretations never reach the adapter. All text
// is written with textContent, so no typed input can reach an HTML sink.
//
// The whole block is one closure: no function or variable of it becomes a property of
// `window` (a classic script's top-level declarations would). The two existing call
// sites reach it only through the DOM events `nl-command:refresh` and `nl-command:close`.
(() => {
let nlCommand = null;

function nlCommandSearch(query, limit) {
  const none = { state: "unavailable", query, results: [], coverage: { administrative: false, ambito: false }, total: 0 };
  if (!geoSearch.module) return none;
  const index = ensureGeoSearchIndex();
  return index ? geoSearch.module.searchGeoEntities(index, query, limit) : none;
}

function nlCommandNode(id) { return document.getElementById(id); }

function nlCommandEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function nlCommandLens(which) { return shellTemplate("cmd.lensName", { lens: which }); }

function nlCommandAreaArgs(area) {
  const code = area.id.slice(area.id.indexOf(":") + 1);
  return { type: shellT("search.type." + area.type), name: area.name || code, code };
}

// Localized sentences for a plan description (js/nl-command.js describeNaturalCommandPlan).
function nlCommandLayerName(id) {
  const toggle = spatialCommandLayerToggle(id);
  const label = toggle && toggle.closest(".layer").querySelector(".layer-left");
  return label ? label.textContent.trim() : id;
}
function nlCommandBasemapName(name) {
  const option = document.querySelector(`#basemapSelect option[value="${name}"]`);
  return option ? option.textContent : name;
}
// Object, current and proposed state of a version-2 plan, all read from the plan.
function nlCommandCarto(description) {
  const { action, before, target, command } = description;
  const onOff = (value, key) => shellT(`cmd.state.${key}.${value ? "on" : "off"}`);
  const workspace = (s) => [shellT("mode." + s.mode.toLowerCase()), shellTemplate("cmd.state.lensB", { state: onOff(s.lensBEnabled, "lens") }), shellTemplate("cmd.state.active", { lens: nlCommandLens(s.activeLens) })].join(" · ");
  if (action === "set_layer") return { object: nlCommandLayerName(command.layer), current: onOff(before.visible, "layer"), proposed: onOff(target.visible, "layer") };
  if (action === "set_basemap") return { object: shellT("aside.basemap"), current: nlCommandBasemapName(before.basemap), proposed: nlCommandBasemapName(target.basemap) };
  const object = action === "set_mode" ? shellT("cmd.object.mode") : action === "set_lens_b" ? nlCommandLens("B") : shellT("cmd.object.activeLens");
  return { object, current: workspace(before), proposed: workspace(target) };
}
function nlCommandPointText(point) { return shellTemplate("cmd.spec.point", { lat: point.lat, lon: point.lon }); }

// Network Evidence (version 3): barrio, threshold, topic and category, all from the plan.
function nlCommandBarrios(areas) { return areas.map((a) => `${a.name} (${a.id.slice(a.id.indexOf(":") + 1)})`).join(" · "); }

// The reading, in the card's own sentences, and the receipt it can be checked against.
function nlCommandEvidenceAnswer(executed) {
  const { evidence } = executed;
  const wrap = nlCommandEl("div", "nl-command-answer");
  const said = networkEvidenceCommand.answer(evidence.reading, evidence.topic);
  for (const block of said.blocks) {
    wrap.append(nlCommandEl("p", "nl-command-effects-title", block.heading));
    for (const line of block.lines) wrap.append(nlCommandEl("p", "nl-command-effect", line));
  }
  for (const warning of said.warnings) wrap.append(nlCommandEl("p", "nl-command-warning", warning));
  if (evidence.dossier) wrap.append(nlCommandEl("p", "nl-command-effect", shellTemplate("cmd.net.exported", { file: evidence.dossier.file })));
  if (said.more.length) {
    const more = nlCommandEl("details", "nl-command-evidence-more");
    more.append(nlCommandEl("summary", "", shellT("cmd.net.moreLimits")));
    const list = nlCommandEl("ul", "nl-command-notes");
    for (const warning of said.more) list.append(nlCommandEl("li", "", warning));
    more.append(list);
    wrap.append(more);
  }
  const receipt = nlCommandEl("details", "nl-command-evidence-receipt");
  receipt.append(nlCommandEl("summary", "", shellT("cmd.net.receipt")));
  for (const doi of evidence.reading.dois) {
    const link = nlCommandEl("a", "", `https://doi.org/${doi}`);
    link.href = `https://doi.org/${doi}`;
    const row = nlCommandEl("p", "nl-command-effect");
    row.append(link);
    receipt.append(row);
  }
  // What was executed, how it ended, and the record it returned.
  const record = { operation: executed.action, status: executed.status, command: executed.command, evidence };
  receipt.append(nlCommandEl("pre", "nl-command-receipt-json", JSON.stringify(record, null, 1)), nlCommandEl("p", "nl-command-effect", said.attribution));
  wrap.append(receipt);
  return wrap;
}

function nlCommandLines(description) {
  if (description.kind === "carto") return [];
  if (description.kind === "evidence") return [shellT(description.target.topic === "export" ? "cmd.preview.evidenceExport" : "cmd.preview.evidence")];
  if (description.point && description.action === "navigate_to_location") return [shellTemplate("cmd.preview.navigatePoint", description.point)];
  if (description.point) return [shellTemplate("cmd.preview.setLensPoint", { lens: nlCommandLens(description.rows[0].lens), radius: description.rows[0].radiusM, ...description.point })];
  if (description.action === "navigate_to_location") return [shellTemplate("cmd.preview.navigate", nlCommandAreaArgs(description.location))];
  if (description.action === "set_lens_location") {
    const row = description.rows[0];
    return [shellTemplate("cmd.preview.setLens", { lens: nlCommandLens(row.lens), radius: row.radiusM, ...nlCommandAreaArgs(row.area) })];
  }
  if (description.action === "set_lens_radius") {
    const row = description.rows[0];
    return [shellTemplate("cmd.preview.setRadius", { lens: nlCommandLens(row.lens), radius: row.radiusM })];
  }
  return [shellT("cmd.preview.compare"), ...description.rows.map((row) => shellTemplate("cmd.preview.compareRow", { lens: nlCommandLens(row.lens), radius: row.radiusM, ...nlCommandAreaArgs(row.area) }))];
}

function nlCommandSummary(description) {
  if (description.kind === "evidence") return `Network Evidence · ${nlCommandBarrios(description.areas)} · ${description.target.thresholdM} m · ${shellT("cmd.net.topic." + description.target.topic)}`;
  if (description.kind === "carto") {
    const { object, proposed } = nlCommandCarto(description);
    return `${object} → ${proposed}`;
  }
  if (description.point && description.action === "navigate_to_location") return shellTemplate("cmd.summary.navigate", { name: nlCommandPointText(description.point) });
  if (description.point) return shellTemplate("cmd.summary.setLens", { lens: nlCommandLens(description.rows[0].lens), name: nlCommandPointText(description.point) });
  if (description.action === "navigate_to_location") return shellTemplate("cmd.summary.navigate", { name: nlCommandAreaArgs(description.location).name });
  if (description.action === "set_lens_location") return shellTemplate("cmd.summary.setLens", { lens: nlCommandLens(description.rows[0].lens), name: nlCommandAreaArgs(description.rows[0].area).name });
  if (description.action === "set_lens_radius") return shellTemplate("cmd.summary.setRadius", { lens: nlCommandLens(description.rows[0].lens), radius: description.rows[0].radiusM });
  return shellTemplate("cmd.summary.compare", { a: nlCommandLens("A"), b: nlCommandLens("B") });
}

// Message for a refusal: a parser reason, or an error code of the Spatial Command Core.
function nlCommandErrorText(code, extra = {}) {
  const key = "cmd.err." + code;
  const known = shellT(key) !== key;
  // The evaluated barrios and thresholds in a refusal come from the data, never restated.
  for (const list of ["evaluated", "supported"]) if (Array.isArray(extra.detail?.[list])) extra = { ...extra, [list]: extra.detail[list].join(", ") };
  // The layer list in a refusal is read from the rail, never restated.
  if (code === "UNKNOWN_LAYER") extra = { ...extra, layers: SPATIAL_COMMAND_LAYERS.map(nlCommandLayerName).join(", ") };
  const params = { min: LENS_RADIUS.minM, max: LENS_RADIUS.maxM, step: LENS_RADIUS.stepM, code, ...extra };
  if (code === "INPUT_TOO_LONG") params.max = NL_COMMAND_LIMITS.maxInputLength;
  return shellTemplate(known ? key : "cmd.err.OTHER", params);
}

// ---- Command 2.0 Gate 1: catalog, availability, structured interpretation, remedies.
// No second grammar and no second rule set: the catalog lists the actions of the Spatial
// Command Core, grouped, and availability is the core's OWN precondition check.
// [operation, example number]. Coordinates are a second form of navigation, not an action.
const NL_COMMAND_CATALOG = [
  ["navigation", [["navigate_to_location", 1], ["navigate_coordinates", 5]]],
  ["lenses", [["set_lens_location", 2], ["set_lens_radius", 3], ["compare_locations", 4], ["select_lens", 6], ["set_lens_b", 7]]],
  ["modes", [["set_mode", 8]]],
  ["layers", [["set_layer", 9]]],
  ["basemaps", [["set_basemap", 10]]],
  // Last, so the older categories and the "show supported commands" remedy are unchanged.
  ...(NETWORK_EVIDENCE_ENABLED ? [["evidence", [["show_network_evidence", 11], ["compare_network_evidence", 12], ["export_network_evidence", 13]]]] : []),
];
// Refusals that describe the current map state. Any other probe outcome is not shown,
// so the catalog never states an availability it did not verify.
const NL_COMMAND_STATE_CODES = new Set(["MODE_NOT_SUPPORTED", "LENS_B_NOT_ENABLED", "COMPARE_SCOPE_AMBITO", "HISTORICAL_COMPARISON_ACTIVE", "GEOMETRY_NOT_CIRCLE", "GEOMETRY_EDIT_IN_PROGRESS"]);

// A read-only preparation of a command that would leave everything where it is (current
// centres, radii, camera). It is never executed. "OK" | a state code | null (not verified).
function nlCommandProbe(command) {
  let prepared;
  try { prepared = prepareSpatialCommandNow({ version: SPATIAL_COMMAND_VERSION, ...command }); } catch (error) { return null; }
  if (prepared.ok) return "OK";
  return prepared.error && NL_COMMAND_STATE_CODES.has(prepared.error.code) ? prepared.error.code : null;
}

function nlCommandAvailability() {
  let ctx;
  try { ctx = spatialCommandContext(); } catch (error) { return {}; }
  const at = (w) => ({ type: "coordinates", lat: ctx.lenses[w].lat, lon: ctx.lenses[w].lon });
  const perLens = (make) => ({ A: nlCommandProbe(make("A")), B: nlCommandProbe(make("B")) });
  const here = { all: nlCommandProbe({ action: "navigate_to_location", location: at("A") }) };
  const v2 = (command) => nlCommandProbe({ version: SPATIAL_COMMAND_CARTO_VERSION, ...command });
  const layerProbe = v2({ action: "set_layer", layer: "museum", visible: ctx.layers.museum.visible });
  const missing = Object.entries(ctx.layers).filter(([, l]) => !l.visible && l.availability !== "OK").map(([id]) => nlCommandLayerName(id));
  return {
    navigate_coordinates: here,
    select_lens: { A: v2({ action: "select_lens", lens: "A" }), B: v2({ action: "select_lens", lens: "B" }) },
    set_lens_b: { all: v2({ action: "set_lens_b", enabled: ctx.lensBEnabled }) },
    set_mode: { all: v2({ action: "set_mode", mode: ctx.mode }) },
    set_layer: layerProbe === "OK" && missing.length ? { missing } : { all: layerProbe },
    set_basemap: { all: v2({ action: "set_basemap", basemap: ctx.basemap.requested }) },
    navigate_to_location: here,
    set_lens_location: perLens((w) => ({ action: "set_lens_location", lens: w, location: at(w) })),
    set_lens_radius: perLens((w) => ({ action: "set_lens_radius", lens: w, radiusM: ctx.lenses[w].radiusM })),
    compare_locations: { all: nlCommandProbe({ action: "compare_locations", a: { location: at("A") }, b: { location: at("B") } }) },
  };
}

// -> { text, state: "ok" | "blocked" | "partial" | "unknown" }
function nlCommandAvailabilityText(avail) {
  const word = (code) => (code === "OK" ? shellT("cmd.avail.okShort") : shellT("cmd.avail." + code));
  const whole = (code) => (code === "OK" ? { text: shellT("cmd.avail.ok"), state: "ok" } : { text: shellTemplate("cmd.avail.blocked", { reason: word(code) }), state: "blocked" });
  if (!avail) return { text: "", state: "unknown" };
  if (avail.missing) return { text: shellTemplate("cmd.avail.layersMissing", { layers: avail.missing.join(", ") }), state: "partial" };
  if ("all" in avail) return avail.all ? whole(avail.all) : { text: "", state: "unknown" };
  if (!avail.A || !avail.B) return { text: "", state: "unknown" };
  if (avail.A === avail.B) return whole(avail.A);
  return {
    text: ["A", "B"].map((w) => `${nlCommandLens(w)}: ${word(avail[w])}`).join(" · "),
    state: "partial",
  };
}

// Updates the availability line of each catalog entry in place (focus is never moved).
function nlCommandUpdateAvailability() {
  const list = nlCommandNode("nlCommandExampleList");
  const panel = nlCommandNode("nlCommandPanel");
  if (!list || !panel || panel.hidden) return;
  const avail = nlCommandAvailability();
  for (const item of list.querySelectorAll("[data-op]")) {
    const node = item.querySelector(".nl-command-op-avail");
    const { text, state } = nlCommandAvailabilityText(avail[item.dataset.op]);
    if (node.textContent !== text) node.textContent = text;
    node.dataset.avail = state;
  }
}

// The catalog: one entry per implemented operation, its manual equivalent, its availability
// and one example that FILLS the field (never executes). Rebuilt only on init and on a
// language change, so ordinary renders never destroy a focused example button.
function nlCommandRenderCatalog() {
  const list = nlCommandNode("nlCommandExampleList");
  const input = nlCommandNode("nlCommandInput");
  if (list && input) {
    // A language change rebuilds the list; the category the person had open stays open.
    const openGroup = list.querySelector("details[open]")?.dataset.category || "navigation";
    list.replaceChildren();
    for (const [category, operations] of NL_COMMAND_CATALOG) {
      const group = nlCommandEl("details", "nl-command-category");
      group.dataset.category = category;
      group.name = "nlCommandCategory"; // exclusive: the catalog never becomes one long list
      group.open = category === openGroup;
      group.append(nlCommandEl("summary", "", shellT("cmd.category." + category)));
      const items = nlCommandEl("ul", "nl-command-category-list");
      for (const [op, n] of operations) {
        const item = nlCommandEl("li", "nl-command-op");
        item.dataset.op = op;
        const head = nlCommandEl("p", "nl-command-op-head");
        const name = nlCommandEl("span", "nl-command-op-name", shellT("cmd.op." + op));
        name.id = "nlCommandOpName" + n;
        const avail = nlCommandEl("span", "nl-command-op-avail");
        avail.id = "nlCommandOpAvail" + n;
        head.append(name, avail);
        const manual = nlCommandEl("p", "nl-command-op-manual", shellTemplate("cmd.manual." + op, { min: LENS_RADIUS.minM, max: LENS_RADIUS.maxM, step: LENS_RADIUS.stepM }));
        const example = shellT("cmd.example." + n);
        const button = nlCommandEl("button", "nl-command-example", example);
        button.type = "button";
        button.setAttribute("aria-describedby", `${name.id} ${avail.id}`);
        button.addEventListener("click", () => {
          input.value = example;
          nlCommandReset();
          input.focus();
        });
        item.append(head, manual, button);
        items.append(item);
      }
      group.append(items);
      list.append(group);
    }
  }
  const keys = nlCommandNode("nlCommandKeys");
  if (keys) {
    keys.replaceChildren();
    const legend = [[shellT("cmd.keys.enterKey"), "cmd.keys.enter"], ["Esc", "cmd.keys.esc"]];
    // V is shown only where push-to-talk can actually start.
    if (nlCommand.voice) legend.push(["V", "cmd.keys.v"]);
    for (const [key, label] of legend) {
      const part = nlCommandEl("span");
      part.append(nlCommandEl("kbd", "", key), " " + shellT(label));
      keys.append(part);
    }
  }
  nlCommandUpdateAvailability();
}

// Structured reading of a plan: operation, geometry and, per Lens or target, the official
// entity (type, name, code) and the radius. Every value comes from the PLAN.
function nlCommandSpec(description) {
  const dl = nlCommandEl("dl", "nl-command-spec");
  const row = (term, parts) => {
    const dd = nlCommandEl("dd");
    for (const part of parts) dd.append(part);
    dl.append(nlCommandEl("dt", "", term), dd);
  };
  const area = (a, tail) => {
    const args = nlCommandAreaArgs(a);
    return [`${args.type} · ${args.name} `, nlCommandEl("code", "", args.code), ...(tail ? [" · " + tail] : [])];
  };
  row(shellT("cmd.spec.operation"), [shellT("cmd.op." + description.action)]);
  if (description.kind === "evidence") {
    row(shellT("cmd.spec.object"), [nlCommandBarrios(description.areas)]);
    row(shellT("cmd.net.threshold"), [`${description.target.thresholdM} m`]);
    row(shellT("cmd.net.query"), [shellT("cmd.net.topic." + description.target.topic)]);
    row(shellT("cmd.net.category"), [shellT("cmd.net.categoryIdb")]);
    row(shellT("cmd.spec.limits"), [shellT("cmd.limits.evidence")]);
    return dl;
  }
  if (description.kind === "carto") {
    const { object, current, proposed } = nlCommandCarto(description);
    row(shellT("cmd.spec.object"), [object]);
    row(shellT("cmd.spec.current"), [current]);
    row(shellT("cmd.spec.proposed"), [proposed]);
    row(shellT("cmd.spec.availability"), [shellT("cmd.avail.ok")]);
    row(shellT("cmd.spec.limits"), [shellT("cmd.limits.carto")]);
    return dl;
  }
  if (description.point) {
    const lens = description.rows ? description.rows[0] : null;
    row(shellT("cmd.spec.object"), [lens ? nlCommandLens(lens.lens) : shellT("cmd.object.camera")]);
    if (description.current) row(shellT("cmd.spec.current"), [nlCommandPointText(description.current)]);
    row(shellT("cmd.spec.proposed"), [nlCommandPointText(description.point) + (lens ? " · " + shellTemplate("cmd.spec.radius", { radius: lens.radiusM }) : "")]);
    row(shellT("cmd.spec.geometry"), [shellT(lens ? "cmd.geom.circle" : "cmd.geom.camera")]);
    row(shellT("cmd.spec.availability"), [shellT("cmd.avail.ok")]);
    row(shellT("cmd.spec.limits"), [shellT("cmd.limits.point")]);
    return dl;
  }
  if (description.action === "navigate_to_location") {
    row(shellT("cmd.spec.target"), area(description.location));
    row(shellT("cmd.spec.geometry"), [shellT("cmd.geom.camera")]);
    return dl;
  }
  row(shellT("cmd.spec.geometry"), [shellT("cmd.geom.circle")]);
  for (const r of description.rows) {
    const radius = shellTemplate("cmd.spec.radius", { radius: r.radiusM });
    row(nlCommandLens(r.lens), r.area ? area(r.area, radius) : [`${radius} · ${shellT("cmd.spec.centreKept")}`]);
  }
  return dl;
}

// The one next step offered for a refusal; nothing here executes or changes the map.
function nlCommandRemedy(code) {
  if (code === "GEOGRAPHY_NOT_READY" || code === "GEOGRAPHY_CHANGED" || code === "LAYER_NOT_READY" || code === "NETWORK_EVIDENCE_NOT_READY") return "retry";
  if (code === "UNKNOWN_ENTITY") return "openFinder";
  return "showCatalog";
}

function nlCommandRunRemedy(remedy) {
  const input = nlCommandNode("nlCommandInput");
  if (remedy === "retry") {
    nlCommandInterpret();
    input.focus();
  } else if (remedy === "openFinder") {
    // The existing place finder; opening it closes this panel (shared corner).
    setGeoSearchOpen(true);
  } else {
    const examples = nlCommandNode("nlCommandExamples");
    examples.open = true;
    examples.querySelector(".nl-command-category").open = true;
    const first = examples.querySelector(".nl-command-example");
    if (first) first.focus();
  }
}

function nlCommandSetView(view) {
  nlCommand.view = view;
  nlCommandRender();
}

function nlCommandPrepareView(result) {
  const prepared = prepareSpatialCommandNow(result.command);
  if (!prepared.ok) {
    nlCommand.fingerprint = null;
    const layer = result.command.layer;
    // A refused layer is named, with the rail's own reason where it states one.
    const reason = layer === "pedestrian" ? pedestrianUnavailableReason() : "";
    // A refused barrio is named as the official index names it.
    const named = result.draft?.places?.map((place) => place.candidates.find((c) => c.id === prepared.error.detail?.id)).find(Boolean);
    return { type: "error", code: prepared.error.code, phrase: layer ? nlCommandLayerName(layer) : named?.name || "", reason, detail: prepared.error.detail };
  }
  nlCommand.fingerprint = naturalCommandFingerprint(prepared);
  const description = describeNaturalCommandPlan(prepared.plan);
  if (description.point) {
    const live = spatialCommandLiveState();
    const which = description.rows ? description.rows[0].lens : null;
    const centre = which ? (which === "A" ? live.lensA : live.lensB) : live.camera;
    if (centre) description.current = { lat: Number(centre.lat.toFixed(6)), lon: Number(centre.lon.toFixed(6)) };
  }
  return { type: "preview", description };
}

function nlCommandApply(result, { focusExecute = false } = {}) {
  nlCommand.result = result;
  nlCommand.focusExecute = focusExecute;
  // A network query needs the published aggregate before it can be previewed. Anything
  // typed or cancelled meanwhile replaces this view, and the late answer is dropped.
  if (result.status === NL_COMMAND_STATUS.READY && result.command.version === 3 && networkEvidenceCommand && networkEvidenceContext().status === "NOT_READY") {
    const waiting = { type: "running" };
    nlCommandSetView(waiting);
    networkEvidenceCommand.ensureData().then(() => { if (nlCommand.view === waiting) nlCommandApply(result, { focusExecute }); });
    return;
  }
  if (result.status === NL_COMMAND_STATUS.READY) nlCommandSetView(nlCommandPrepareView(result));
  else if (result.status === NL_COMMAND_STATUS.NEEDS_CHOICE) nlCommandSetView({ type: "choice" });
  else if (result.status === NL_COMMAND_STATUS.NEEDS_CLARIFICATION) {
    const prepared = prepareSpatialCommandNow(result.proposal);
    nlCommandSetView({ type: "clarify", description: prepared.ok ? describeNaturalCommandPlan(prepared.plan) : null, code: prepared.ok ? null : prepared.error.code });
  } else {
    nlCommandSetView({ type: "error", code: result.reason, phrase: result.phrase || "", suggestions: result.suggestions || [] });
  }
}

function nlCommandInterpret() {
  const input = nlCommandNode("nlCommandInput");
  loadGeoSearchModule(); // a no-op once loaded; a first interpretation may still find it loading
  nlCommandApply(parseNaturalCommand(input.value, { search: nlCommandSearch }));
}

function nlCommandChoose(role, id) {
  nlCommandApply(chooseNaturalCommandCandidate(nlCommand.result, role, id), { focusExecute: true });
}

function nlCommandAdopt() {
  nlCommandApply(adoptNaturalCommandProposal(nlCommand.result), { focusExecute: true });
}

function nlCommandReset() {
  nlCommand.result = null;
  nlCommand.fingerprint = null;
  nlCommandSetView({ type: "idle" });
}

function nlCommandExecute() {
  const result = nlCommand.result;
  if (!result || result.status !== NL_COMMAND_STATUS.READY) return;
  // Revalidate the COMPLETE command against the state NOW. The interpretation the
  // person confirmed is executed only if it still means the same thing.
  // The geography is part of what was confirmed: a universe that loaded since the preview
  // could make a name ambiguous that was unique when it was shown.
  if (!revalidateNaturalCommandResult(result, nlCommandSearch)) {
    nlCommand.result = null;
    nlCommand.fingerprint = null;
    nlCommandSetView({ type: "error", code: "GEOGRAPHY_CHANGED" });
    return;
  }
  const view = nlCommandPrepareView(result);
  if (view.type === "error") { nlCommandSetView(view); return; }
  if (nlCommand.shownFingerprint !== nlCommand.fingerprint) { nlCommandSetView({ ...view, stale: true }); return; }
  const outcome = executeSpatialCommand(result.command);
  if (typeof outcome.then !== "function") { nlCommandFinish(outcome, view.description); return; }
  nlCommand.result = null; // one Execute per interpretation, also while it runs
  const waiting = { type: "running" };
  nlCommandSetView(waiting);
  outcome.then((receipt) => { if (nlCommand.view === waiting) nlCommandFinish(receipt, view.description); });
}

function nlCommandFinish(receipt, description) {
  if (receipt.status === SPATIAL_COMMAND_STATUS.APPLIED || receipt.status === SPATIAL_COMMAND_STATUS.NO_CHANGE) {
    nlCommand.result = null;
    nlCommandSetView({ type: "done", status: receipt.status, description, notes: receipt.notes || [], executed: receipt.evidence ? receipt : null });
  } else if (receipt.status === SPATIAL_COMMAND_STATUS.REJECTED) {
    nlCommandSetView({ type: "error", code: receipt.error.code, detail: receipt.error.detail });
  } else {
    nlCommandSetView({ type: "failed", code: receipt.error ? receipt.error.code : "EXECUTION_FAILED", rolledBack: receipt.rolledBack === true });
  }
}

function nlCommandChoiceButton(candidate, role) {
  const item = nlCommandEl("li");
  const button = nlCommandEl("button", "geo-search-result");
  button.type = "button";
  button.dataset.id = candidate.id;
  button.dataset.role = role;
  button.dataset.type = candidate.type;
  const name = candidate.name || candidate.code;
  button.setAttribute("aria-label", shellTemplate("cmd.choice.aria", { type: shellT("search.type." + candidate.type), name, code: candidate.code }));
  const head = nlCommandEl("span", "geo-search-result-head");
  head.append(nlCommandEl("span", "geo-search-result-type", shellT("search.type." + candidate.type)), nlCommandEl("code", "geo-search-result-code", candidate.code));
  button.append(head, nlCommandEl("span", "geo-search-result-name", name));
  if (candidate.parentName) button.append(nlCommandEl("span", "geo-search-result-parent", shellTemplate("cmd.choice.parent", { parent: candidate.parentName })));
  item.append(button);
  return item;
}

// Rebuilds the status line, the interpretation block and the action row from
// `nlCommand.view`, so a language change re-renders the same state in the new language.
function nlCommandRender() {
  if (!nlCommand) return;
  const panel = nlCommandNode("nlCommandPanel");
  const output = nlCommandNode("nlCommandOutput");
  const actions = nlCommandNode("nlCommandActions");
  const executeButton = nlCommandNode("nlCommandExecute");
  const status = nlCommandNode("nlCommandStatus");
  if (!panel || !output || !actions || !executeButton || !status) return;
  const view = nlCommand.view || { type: "idle" };
  output.replaceChildren();
  let statusText = "";
  let state = view.type;
  let canExecute = false;
  let showActions = false;

  if (view.type === "error") {
    statusText = nlCommandErrorText(view.code, { phrase: view.phrase || "", detail: view.detail }) + (view.reason ? " " + view.reason : "");
    state = "rejected";
    if (view.suggestions && view.suggestions.length) {
      output.append(nlCommandEl("p", "nl-command-warning", shellT("cmd.suggestions")));
      const list = nlCommandEl("ul", "nl-command-choices");
      for (const s of view.suggestions) list.append(nlCommandEl("li", "nl-command-warning", `${shellT("search.type." + s.type)} · ${s.name || s.code} (${s.code})`));
      output.append(list);
    }
    // The refusal code, verbatim, and the one next step that fits it.
    const code = nlCommandEl("p", "nl-command-code-line", shellT("cmd.spec.code") + ": ");
    code.append(nlCommandEl("code", "", view.code));
    output.append(code);
    const remedy = nlCommandRemedy(view.code);
    const remedyButton = nlCommandEl("button", "geo-search-action nl-command-remedy", shellT("cmd.action." + remedy));
    remedyButton.type = "button";
    remedyButton.id = "nlCommandRemedy";
    remedyButton.dataset.remedy = remedy;
    output.append(remedyButton);
  } else if (view.type === "choice" && nlCommand.result) {
    statusText = shellT("cmd.choice.title");
    state = "choice";
    for (const slot of nlCommand.result.slots) {
      output.append(nlCommandEl("p", "nl-command-warning", `“${slot.phrase}”`));
      const list = nlCommandEl("ul", "nl-command-choices");
      for (const candidate of slot.candidates) list.append(nlCommandChoiceButton(candidate, slot.role));
      output.append(list);
    }
  } else if (view.type === "clarify") {
    statusText = shellT("cmd.clarify.compare");
    state = "clarify";
    if (view.description) {
      const block = nlCommandEl("div", "nl-command-interp");
      block.append(nlCommandSpec(view.description));
      for (const line of nlCommandLines(view.description)) block.append(nlCommandEl("p", "nl-command-effect", line));
      output.append(block);
      const adopt = nlCommandEl("button", "geo-search-action geo-search-action-primary", shellT("cmd.clarify.adopt"));
      adopt.type = "button";
      adopt.id = "nlCommandAdopt";
      adopt.style.marginTop = "var(--s-2)";
      output.append(adopt);
    } else {
      statusText = nlCommandErrorText(view.code);
    }
  } else if (view.type === "preview") {
    state = view.stale ? "stale" : "preview";
    statusText = view.stale ? shellT("cmd.stale") : shellT("cmd.previewTitle");
    nlCommand.shownFingerprint = nlCommand.fingerprint;
    // The status line already says "nothing has changed yet"; the block carries the reading.
    const block = nlCommandEl("div", "nl-command-interp");
    block.append(nlCommandSpec(view.description));
    for (const line of nlCommandLines(view.description)) block.append(nlCommandEl("p", "nl-command-effect", line));
    output.append(block);
    // The scientific scope warning stays a prominent box; workspace side effects are a compact list.
    const known = (note) => shellT("cmd.note." + note) !== "cmd.note." + note;
    if (view.description.notes.includes("LENS_CIRCLE_NOT_AREA")) output.append(nlCommandEl("p", "nl-command-warning nl-command-scope-warning", shellT("cmd.note.LENS_CIRCLE_NOT_AREA")));
    const effects = view.description.notes.filter((note) => note !== "LENS_CIRCLE_NOT_AREA" && known(note));
    if (effects.length) {
      const wrap = nlCommandEl("div", "nl-command-effects");
      wrap.append(nlCommandEl("p", "nl-command-effects-title", shellT("cmd.spec.effects")));
      const list = nlCommandEl("ul", "nl-command-notes");
      const carto = view.description.kind === "carto";
      for (const note of effects) list.append(nlCommandEl("li", "", shellT("cmd.note." + (carto && note === "MODE_CHANGED" ? "MODE_CHANGED_ANY" : note))));
      wrap.append(list);
      output.append(wrap);
    }
    if (!view.description.changed) output.append(nlCommandEl("p", "nl-command-warning", shellT("cmd.noChange")));
    canExecute = true;
    showActions = true;
  } else if (view.type === "done") {
    state = view.status === SPATIAL_COMMAND_STATUS.NO_CHANGE ? "no_change" : "applied";
    statusText = view.status === SPATIAL_COMMAND_STATUS.NO_CHANGE ? shellT("cmd.result.no_change") : shellTemplate("cmd.result.applied", { summary: nlCommandSummary(view.description) });
    // The scope warning outlives execution: the circles are not the areas.
    if (view.notes.includes("LENS_CIRCLE_NOT_AREA")) output.append(nlCommandEl("p", "nl-command-warning", shellT("cmd.note.LENS_CIRCLE_NOT_AREA")));
    if (view.executed) output.append(nlCommandEvidenceAnswer(view.executed));
  } else if (view.type === "running") {
    statusText = shellT("cmd.running");
  } else if (view.type === "failed") {
    state = "failed";
    statusText = shellTemplate("cmd.result.failed", { code: view.code }) + " " + shellT(view.rolledBack ? "cmd.result.restored" : "cmd.result.notRestored");
  }

  panel.dataset.state = state;
  status.textContent = statusText;
  output.hidden = !output.childElementCount;
  actions.hidden = !showActions;
  executeButton.disabled = !canExecute;
  const adopt = nlCommandNode("nlCommandAdopt");
  if (adopt) adopt.addEventListener("click", nlCommandAdopt);
  for (const button of output.querySelectorAll(".nl-command-choices button")) {
    button.addEventListener("click", () => nlCommandChoose(button.dataset.role, button.dataset.id));
  }
  const remedyButton = nlCommandNode("nlCommandRemedy");
  if (remedyButton) remedyButton.addEventListener("click", () => nlCommandRunRemedy(remedyButton.dataset.remedy));
  // An execution (or any state change) can change what is available next.
  nlCommandUpdateAvailability();
  // On short screens a result can start below the fold: bring its status line to the top of
  // the panel (the panel scrolls, the page does not). Focus is not moved.
  if (state !== "idle" && !panel.hidden) {
    const last = showActions ? actions : !output.hidden ? output : status;
    const box = panel.getBoundingClientRect();
    if (last.getBoundingClientRect().bottom > box.bottom) panel.scrollTop += status.getBoundingClientRect().top - box.top - 8;
  }
  if (nlCommand.focusExecute && canExecute) { nlCommand.focusExecute = false; executeButton.focus(); }
}

function nlCommandSetOpen(open, { restoreFocus = true } = {}) {
  const panel = nlCommandNode("nlCommandPanel");
  const toggle = nlCommandNode("nlCommandToggle");
  if (!panel || !toggle || !nlCommand) return;
  if (Boolean(open) === !panel.hidden) return;
  if (open) {
    if (geoSearch.surfaceOpen) dismissGeoSearch();
    loadGeoSearchModule();
  } else {
    // A closed panel holds no interpretation, so nothing stale can be executed,
    // and no microphone session survives it.
    if (nlCommand.voice) nlCommand.voice.cancel();
    nlCommandReset();
  }
  panel.hidden = !open;
  toggle.setAttribute("aria-expanded", String(Boolean(open)));
  if (open) {
    // The catalog is how the supported commands are discovered: shown expanded the first
    // time on a screen with room for it; afterwards it keeps whatever the person chose.
    const examples = nlCommandNode("nlCommandExamples");
    if (!nlCommand.catalogShown && examples) {
      nlCommand.catalogShown = true;
      if (window.matchMedia && window.matchMedia("(min-width: 681px) and (min-height: 760px)").matches) examples.open = true;
    }
    nlCommandUpdateAvailability();
  }
  if (open) nlCommandNode("nlCommandInput").focus();
  else if (restoreFocus) {
    // Return focus to the opener that is actually on screen: on phones and narrow headers the
    // header button does not exist (display:none) and the path started at the finder activator.
    const shown = (node) => node && node.getClientRects().length > 0;
    const finder = nlCommandNode("geoSearchToggle");
    const target = shown(toggle) ? toggle : shown(finder) ? finder : null;
    if (target) target.focus();
  }
}

function nlCommandInit() {
  if (!nlCommandNode("nlCommandPanel") || !nlCommandNode("nlCommandToggle")) return;
  nlCommand = { view: { type: "idle" }, result: null, fingerprint: null, shownFingerprint: null, focusExecute: false };
  const input = nlCommandNode("nlCommandInput");
  nlCommandNode("nlCommandToggle").addEventListener("click", () => nlCommandSetOpen(nlCommandNode("nlCommandPanel").hidden));
  nlCommandNode("nlCommandClose").addEventListener("click", () => nlCommandSetOpen(false));
  // Where the header has no room, the same entry lives inside the place finder.
  const finderEntry = nlCommandNode("nlCommandFromFinder");
  if (finderEntry) finderEntry.addEventListener("click", () => nlCommandSetOpen(true));
  nlCommandNode("nlCommandCancel").addEventListener("click", () => { input.value = ""; nlCommandReset(); input.focus(); });
  nlCommandNode("nlCommandExecute").addEventListener("click", nlCommandExecute);
  // Enter submits the FORM: it interprets, and can never execute. Execution is the
  // Execute button alone, which exists only while a validated interpretation is shown.
  nlCommandNode("nlCommandForm").addEventListener("submit", (event) => { event.preventDefault(); nlCommandInterpret(); });
  // Editing the text discards the interpretation, so what is executed is always
  // what was interpreted from the text currently in the field.
  input.addEventListener("input", () => { if (nlCommand.view.type !== "idle") nlCommandReset(); });
  nlCommandNode("nlCommandPanel").addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    // While a microphone session is active, Escape cancels only that session.
    if (nlCommand.voice && nlCommand.voice.state !== "idle") nlCommand.voice.cancel();
    else nlCommandSetOpen(false);
  });
  nlVoiceInit();
  nlCommandRenderCatalog();
  // The map can change while the panel is open (a click, a mode switch): availability is
  // re-read whenever the person returns to the panel. It is a pure read of the core.
  nlCommandNode("nlCommandPanel").addEventListener("focusin", nlCommandUpdateAvailability);
  nlCommandNode("nlCommandPanel").addEventListener("pointerenter", nlCommandUpdateAvailability);
  nlCommandRender();
}

// ---- Gate 3: push-to-talk voice input (js/voice-input.js, docs/VOICE_COMMAND_V1.md).
// Speech becomes TEXT in the Gate 2 field and goes through the same nlCommandInterpret()
// as typing. Nothing here parses, resolves or executes; execution stays the Execute button.
function nlVoiceLang() { return shellLanguage() === "es" ? "es-ES" : "en-US"; }

function nlVoiceInit() {
  const mic = nlCommandNode("nlCommandMic");
  const VI = window.VoiceInput;
  if (!mic) return;
  const provider = VI ? VI.createSpeechProvider(window) : { supported: false };
  const status = nlCommandNode("nlCommandVoiceStatus");
  const installRow = nlCommandNode("nlCommandVoiceInstallRow");
  const input = nlCommandNode("nlCommandInput");
  let last = { key: "", args: {} };
  const say = (key, args = {}) => { last = { key, args }; status.textContent = key ? shellTemplate(key, { lang: nlVoiceLang(), ...args }) : ""; };

  const supported = Boolean(VI) && provider.supported;
  // Command 2.0 Gate 1: a persistent, visible voice state bound to the real controller
  // state ("idle" makes no claim that recognition will succeed; that is checked on start).
  const chip = nlCommandNode("nlCommandVoiceState");
  let chipState = supported ? "idle" : "off";
  const showChip = () => {
    if (!chip) return;
    chip.dataset.state = chipState;
    chip.textContent = shellT("cmd.voice.state." + chipState);
  };
  showChip();
  if (!supported) {
    mic.disabled = true;
    mic.setAttribute("aria-disabled", "true");
    say("cmd.voice.err.UNSUPPORTED");
  }

  const ptt = supported ? VI.createPushToTalk({
    provider,
    getLang: nlVoiceLang,
    onChange(detail) {
      const active = detail.state !== "idle";
      mic.dataset.state = detail.state;
      chipState = detail.state;
      showChip();
      mic.setAttribute("aria-pressed", String(detail.state === "listening" || detail.state === "finalizing"));
      nlCommandNode("nlCommandMicLabel").textContent = shellT(active ? "cmd.voice.stop" : "cmd.voice.speak");
      installRow.hidden = true;
      if (detail.state === "checking") say("cmd.voice.checking");
      else if (detail.state === "requesting") say("cmd.voice.requesting");
      else if (detail.state === "listening") say("cmd.voice.listening");
      else if (detail.state === "finalizing") say("cmd.voice.finalizing");
      else if (detail.transcript) {
        // The transcript replaces the field, then takes exactly the typed path.
        // A transcript longer than the Gate 2 limit is refused whole: cutting it could drop
        // an instruction or restriction. The field and the current interpretation stay as they were.
        if (detail.transcript.length > NL_COMMAND_LIMITS.maxInputLength) { say("cmd.err.INPUT_TOO_LONG", { max: NL_COMMAND_LIMITS.maxInputLength }); return; }
        input.value = detail.transcript;
        nlCommandReset();
        say("cmd.voice.heard", { text: input.value });
        nlCommandInterpret();
        input.focus();
      } else if (detail.cancelled) say("cmd.voice.cancelled");
      else if (detail.code) {
        say("cmd.voice.err." + detail.code);
        installRow.hidden = detail.code !== "PACK_MISSING";
      }
    },
  }) : null;
  nlCommand.voice = ptt;

  function start() {
    if (!ptt || ptt.state !== "idle") return false;
    // Text typed by hand and never interpreted is not silently overwritten.
    if (input.value.trim() && nlCommand.view.type === "idle") { say("cmd.voice.busyField"); return false; }
    ptt.begin();
    return true;
  }
  // Typing while the microphone is open ends the session: a late transcript must never overwrite it.
  input.addEventListener("input", () => { if (ptt && ptt.state !== "idle") ptt.cancel(); });
  mic.addEventListener("click", () => { if (ptt && ptt.state !== "idle") ptt.release(); else start(); });
  nlCommandNode("nlCommandVoiceInstall").addEventListener("click", async () => {
    say("cmd.voice.installing");
    const ok = await provider.install(nlVoiceLang());
    installRow.hidden = ok;
    say(ok ? "cmd.voice.installed" : "cmd.voice.installFailed");
  });

  // Push-to-talk key. Only while the command panel is open, never inside a text field,
  // never during IME composition, never with a modifier, and key-repeat is swallowed.
  let held = false;
  const isV = (event) => event.code === "KeyV" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  document.addEventListener("keydown", (event) => {
    if (!ptt || !isV(event) || event.isComposing) return;
    const node = event.target;
    if (node instanceof HTMLElement && node.closest("input,textarea,select,[contenteditable]")) return;
    const panel = nlCommandNode("nlCommandPanel");
    if (panel.hidden) {
      // From the bare map the key may open the command panel itself; never from a
      // control, a dialog, the place finder, or while a polygon is drawn or edited.
      const onMap = node === document.body || node === document.documentElement || (node instanceof HTMLElement && node.closest("#map") && !node.closest("button,a,summary,[role=button]"));
      if (!onMap || event.repeat || document.querySelector("dialog[open]") || geoSearch.surfaceOpen || polygonDrawing || polygonEditing) return;
      event.preventDefault();
      nlCommandSetOpen(true);
      // Focus the mic button, not the field: key-repeat of the held V must not type into it.
      mic.focus();
      held = start();
      return;
    }
    event.preventDefault();
    if (event.repeat || held) return;
    held = start();
  });
  document.addEventListener("keyup", (event) => {
    if (!held || event.code !== "KeyV") return;
    held = false;
    event.preventDefault();
    if (ptt) ptt.release();
  });
  // Losing the page (focus, tab, window) ends the session without a result.
  const lose = () => { held = false; if (ptt) ptt.cancel(); };
  window.addEventListener("blur", lose);
  document.addEventListener("visibilitychange", () => { if (document.hidden) lose(); });
  // A language change mid-recognition would mis-transcribe; cancel and relabel.
  document.addEventListener("nl-command:refresh", () => {
    if (ptt && ptt.state !== "idle") ptt.cancel();
    if (last.key) say(last.key, last.args);
    showChip();
  });
}
document.addEventListener("nl-command:refresh", () => { nlCommandRenderCatalog(); nlCommandRender(); });
document.addEventListener("nl-command:close", () => nlCommandSetOpen(false, { restoreFocus: false }));
nlCommandInit();
})();

function geoSearchResultRow(result) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "geo-search-result";
  button.dataset.id = result.id;
  button.dataset.type = result.type;
  button.dataset.match = result.match;
  if (result.ambiguous) button.dataset.ambiguous = "true";
  button.setAttribute("aria-label", shellTemplate("search.resultAria", { name: result.name || result.code }));
  if (geoSearch.selectedId === result.id) button.setAttribute("aria-current", "true");

  const head = document.createElement("span");
  head.className = "geo-search-result-head";
  const type = document.createElement("span");
  type.className = "geo-search-result-type";
  type.textContent = shellT("search.type." + result.type);
  const code = document.createElement("code");
  code.className = "geo-search-result-code";
  // Official identifier, verbatim, as TEXT. The query is never interpolated into
  // markup anywhere in this block, so no input can reach an HTML sink.
  code.textContent = result.code;
  head.append(type, code);
  if (result.ambiguous) {
    const badge = document.createElement("span");
    badge.className = "geo-search-result-badge";
    badge.textContent = shellT("search.ambiguousBadge");
    head.append(badge);
  }

  const name = document.createElement("span");
  name.className = "geo-search-result-name";
  name.textContent = result.name || result.code;

  button.append(head, name);
  if (result.parentName) {
    const parent = document.createElement("span");
    parent.className = "geo-search-result-parent";
    parent.textContent = result.type === "DISTRICT"
      ? shellTemplate("search.parentMunicipality", { name: result.parentName })
      : shellTemplate("search.parentDistrict", { name: result.parentName });
    button.append(parent);
  }
  button.addEventListener("click", () => selectGeoSearchResult(result.id));
  item.append(button);
  return item;
}

function renderGeoSearchCard() {
  const card = document.getElementById("geoSearchCard");
  if (!card) return;
  const entry = geoSearchSelectedEntry();
  const feature = entry ? geoSearchFeatureFor(entry.id) : null;
  if (!entry || !feature) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  setText("geoSearchCardType", shellT("search.type." + entry.type));
  setText("geoSearchCardCode", entry.code);
  setText("geoSearchCardName", entry.name || entry.code);

  // Parent area, ONLY where the authoritative source states one. An ámbito's
  // district comes from the development-state edition and is labelled as that
  // edition's attribution; it is never inferred from geometry here.
  let parentLine = shellT("search.parentNone");
  if (entry.type === "AMBITO") {
    const district = geoSearchAmbitoDistrict(entry.code);
    parentLine = district ? shellTemplate("search.parentEdition", { name: district.name }) : shellT("search.parentEditionAbsent");
  } else if (entry.type === "BARRIO" && entry.parentName) {
    parentLine = shellTemplate("search.parentDistrict", { name: entry.parentName });
  } else if (entry.type === "DISTRICT" && entry.parentName) {
    parentLine = shellTemplate("search.parentMunicipality", { name: entry.parentName });
  }
  setText("geoSearchCardParent", parentLine);
  setText("geoSearchCardScope", shellT("search.scope." + entry.type));

  const ambiguousNote = Boolean(entry.name) && geoSearch.index.ambiguousName(geoSearch.module.foldText(entry.name));
  const analyze = document.getElementById("geoSearchAnalyze");
  const note = document.getElementById("geoSearchAnalyzeNote");
  if (!analyze || !note) return;

  // The action is OFFERED only when it can be performed honestly. Both refusals
  // are explained in place, so a withheld capability reads as a stated limit
  // rather than as a broken button.
  let withheld = null;
  if (entry.type === "MUNICIPALITY") withheld = shellT("search.analyzeWithheldMunicipality");
  else if (!geoSearchInteriorPoint(entry)) withheld = shellT("search.analyzeWithheldInterior");
  analyze.disabled = Boolean(withheld);
  analyze.hidden = Boolean(withheld);

  const lines = [];
  if (withheld) lines.push(withheld);
  if (geoSearch.lastAction === "ANALYZE") lines.push(shellTemplate("search.analyzeNote", { which: active }));
  if (geoSearch.lastAction === "VIEW_MAP") lines.push(shellT("search.viewMapNote"));
  if (ambiguousNote) lines.push(shellT("search.ambiguousNote"));
  note.textContent = lines.join(" ");
  note.hidden = lines.length === 0;
}

function renderGeoSearch() {
  questionExplorerNotify();
  const host = document.getElementById("geoSearchPanel");
  const input = document.getElementById("geoSearchQuery");
  const status = document.getElementById("geoSearchStatus");
  const results = document.getElementById("geoSearchResults");
  const coverage = document.getElementById("geoSearchCoverage");
  if (!host || !input || !status || !results || !coverage) return;

  // A result button that currently holds focus must keep it across a re-render
  // caused by a Lens move or a language change.
  const active_result = document.activeElement;
  const focusedId = active_result && active_result.matches && active_result.matches("#geoSearchResults button")
    ? active_result.dataset.id
    : null;

  const index = ensureGeoSearchIndex();
  const loading = !geoSearch.module || geographyState === "loading" || planningState === "loading";
  const state = index ? "ready" : loading ? "loading" : "unavailable";
  host.dataset.state = state;
  host.dataset.hasQuery = geoSearch.query.trim() ? "true" : "false";
  // Only "unavailable" disables the field. While the resolver is still loading the
  // field stays operable: a click or keystroke opens the surface, which reports the
  // loading state, and the typed query is kept and answered as soon as it is ready.
  // A disabled field would drop that first interaction without any feedback.
  input.disabled = state === "unavailable";
  input.setAttribute("aria-busy", state === "loading" ? "true" : "false");
  if (state !== "unavailable" && geoSearch.focusPending) focusGeoSearchQuery();
  results.replaceChildren();

  if (state !== "ready") {
    status.textContent = state === "loading" ? shellT("search.loading") : shellT("search.unavailable");
    coverage.textContent = "";
    document.getElementById("geoSearchCard").hidden = true;
    return;
  }

  const reading = geoSearch.module.searchGeoEntities(index, geoSearch.query);
  geoSearch.results = reading.results;
  status.textContent =
    reading.state === "empty" ? shellT("search.empty")
      : reading.state === "not_found" ? shellT("search.notFound")
        : reading.total === 1 ? shellT("search.foundOne")
          : shellTemplate("search.found", { total: reading.total });
  for (const result of reading.results) results.append(geoSearchResultRow(result));

  // Coverage is stated on every render, so a "no match" is always readable
  // together with WHICH universes the answer was computed over. An absent
  // universe is named as absent and never silently narrows the claim.
  const lines = [];
  if (reading.truncated) lines.push(shellTemplate("search.truncated", { shown: reading.results.length, total: reading.total }));
  lines.push(shellTemplate("search.coverageUniverse", {
    districts: index.counts.DISTRICT,
    barrios: index.counts.BARRIO,
    ambitos: index.counts.AMBITO,
  }));
  // A universe that has not ARRIVED YET is reported as still loading, never as
  // an absent source: "we have not looked yet" and "the source failed" are
  // different statements and a reader must be able to tell them apart before
  // concluding anything from a query that found nothing.
  if (!reading.coverage.ambito) {
    lines.push(shellT(planningState === "loading" ? "search.coverageAmbitoLoading" : "search.coverageAmbitoAbsent"));
  }
  if (!reading.coverage.administrative) {
    lines.push(shellT(geographyState === "loading" ? "search.coverageAdminLoading" : "search.coverageAdminAbsent"));
  }
  lines.push(shellT("search.addressDeferred"));
  coverage.textContent = lines.join(" ");

  // A selection whose universe disappeared is dropped rather than left pointing
  // at geometry that is no longer loaded.
  if (geoSearch.selectedId && !geoSearchFeatureFor(geoSearch.selectedId)) {
    geoSearch.selectedId = null;
    renderGeoSearchHighlight();
  }
  renderGeoSearchCard();
  applyGeoSearchPlacement();

  if (focusedId) {
    const replacement = [...results.querySelectorAll("button")].find((button) => button.dataset.id === focusedId);
    if (replacement) replacement.focus({ preventScroll: true });
  }
}

const geoSearchToggle = document.getElementById("geoSearchToggle");
const geoSearchQuery = document.getElementById("geoSearchQuery");
const geoSearchClose = document.getElementById("geoSearchClose");
const geoSearchViewMap = document.getElementById("geoSearchViewMap");
const geoSearchAnalyze = document.getElementById("geoSearchAnalyze");

// Explicit dismissal (Escape, the close control). Keyboard dismissal from the
// finder field/results also clears the query, selection and outline; the close
// control and Question Explorer Escape retain a still-current answer and its
// selected-place context. Neither moves a Lens or changes mode, radius or layers.
function dismissGeoSearch({ clearSearch = false } = {}) {
  geoSearch.focusPending = false;
  if (clearSearch) clearGeoSearch();
  const inline = geoSearchCanInline();
  geoSearch.surfaceOpen = false;
  applyGeoSearchOpenState();
  restoreGeoSearchFocus(inline ? geoSearchQuery : geoSearchToggle);
}

// Dismissal by moving to something else (an outside click or Tab). The typed
// query stays in the field so reopening regenerates the same results, but the
// SELECTION and its map outline are cleared: once the surface that explained
// that geometry is gone, nothing on screen would. Nothing here prevents the
// event that caused it, so the click or focus still reaches its own target.
function dismissGeoSearchOutside() {
  if (!geoSearch.surfaceOpen) return;
  geoSearch.focusPending = false;
  geoSearch.selectedId = null;
  geoSearch.lastAction = null;
  geoSearch.surfaceOpen = false;
  renderGeoSearchHighlight();
  applyGeoSearchOpenState();
  renderGeoSearch();
}

// Controls that legitimately live outside the panel while it is open: the tour
// that is revealing it and the evidence dialog its answers open.
const GEO_SEARCH_INSIDE_SELECTOR = "#geoSearchPanel,#geoSearchToggle,#tutorialGuide,#tutorialInvite,dialog";
document.addEventListener("pointerdown", (event) => {
  if (!geoSearch.surfaceOpen || !(event.target instanceof Element)) return;
  if (event.target.closest(GEO_SEARCH_INSIDE_SELECTOR)) return;
  dismissGeoSearchOutside();
}, true);
document.getElementById("geoSearchPanel")?.addEventListener("focusout", (event) => {
  // A null relatedTarget is a re-render or a window blur, never a destination.
  if (!geoSearch.surfaceOpen || !(event.relatedTarget instanceof Element)) return;
  if (event.relatedTarget.closest(GEO_SEARCH_INSIDE_SELECTOR)) return;
  dismissGeoSearchOutside();
});

if (geoSearchToggle) {
  geoSearchToggle.addEventListener("click", () => {
    if (geoSearch.surfaceOpen) {
      dismissGeoSearch();
    } else {
      setGeoSearchOpen(true);
    }
  });
}
if (geoSearchQuery) {
  // Activating the field IS the request to search, so it opens the surface.
  // Focus the application restores after a dismissal is not an activation.
  const openFromField = () => { if (!geoSearch.restoringFocus && !geoSearch.surfaceOpen) setGeoSearchOpen(true, { focus: false }); };
  geoSearchQuery.addEventListener("focus", openFromField);
  geoSearchQuery.addEventListener("click", openFromField);
  geoSearchQuery.addEventListener("input", (event) => {
    geoSearch.query = event.target.value;
    // Typing changes the RESULT LIST only. The selection, the highlight, the
    // Lenses, the camera, the radii, the mode and the layers are untouched.
    openFromField();
    loadGeoSearchModule();
    renderGeoSearch();
  });
  geoSearchQuery.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && !geoSearch.surfaceOpen) { event.preventDefault(); setGeoSearchOpen(true, { focus: false }); return; }
    const buttons = [...document.querySelectorAll("#geoSearchResults button")];
    if (event.key === "ArrowDown" && buttons.length) { event.preventDefault(); buttons[0].focus(); }
    if (event.key === "Escape") { event.preventDefault(); dismissGeoSearch({ clearSearch: true }); }
  });
}
const geoSearchResultsList = document.getElementById("geoSearchResults");
if (geoSearchResultsList) {
  geoSearchResultsList.addEventListener("keydown", (event) => {
    const buttons = [...document.querySelectorAll("#geoSearchResults button")];
    const current = buttons.indexOf(document.activeElement);
    if (event.key === "ArrowDown" && current >= 0 && buttons[current + 1]) { event.preventDefault(); buttons[current + 1].focus(); }
    if (event.key === "ArrowUp") { event.preventDefault(); if (current > 0) buttons[current - 1].focus(); else if (geoSearchQuery) geoSearchQuery.focus(); }
    if (event.key === "Escape") { event.preventDefault(); dismissGeoSearch({ clearSearch: true }); }
  });
}
if (geoSearchClose) geoSearchClose.addEventListener("click", () => dismissGeoSearch());
// Escape dismisses the finder from the question explorer too, exactly as it does
// from the field and the result list, so no control inside the panel is a trap.
const questionExplorerNode = document.getElementById("questionExplorer");
if (questionExplorerNode) {
  questionExplorerNode.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); dismissGeoSearch(); }
  });
}
window.addEventListener("resize", () => syncGeoSearchPresentation());
if (typeof ResizeObserver === "function") {
  const analysisPanelNode = document.getElementById("analysisPanel");
  const headerNode = document.querySelector("header");
  const remeasure = new ResizeObserver(() => { applyGeoSearchPlacement(); applyInlineGeoSearchSurfaceGeometry(); });
  if (analysisPanelNode) remeasure.observe(analysisPanelNode);
  if (headerNode) remeasure.observe(headerNode);
}
if (geoSearchViewMap) geoSearchViewMap.addEventListener("click", showGeoSearchOnMap);
if (geoSearchAnalyze) geoSearchAnalyze.addEventListener("click", analyzeGeoSearchWithLens);

// "/" opens the finder, the convention for a search field on a reading surface.
// It is ignored whenever the reader is typing into any field or editing content,
// so it can never swallow a character, and it adds no modifier combination that
// a browser or the existing application already owns.
document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
  const node = event.target;
  if (node instanceof HTMLElement && (node.isContentEditable || node.closest("input,textarea,select,[contenteditable]"))) return;
  event.preventDefault();
  setGeoSearchOpen(true);
});

syncGeoSearchPresentation();

// ===================================================================== M2
// Urban evidence questions — the application adapter.
//
// The question model (js/question-explorer.js), its view
// (js/question-explorer-view.js) and every word they author are deferred modules,
// fetched after `load` or on the first open of the finder. This block only (a)
// builds an Evidence Registry from the models the application ALREADY holds, (b)
// states the live analytical context, and (c) tells the view when that context
// may have changed. It computes nothing and renders nothing.
function loadQuestionExplorer() {
  if (questionExplorer.request) return questionExplorer.request;
  questionExplorer.request = Promise.all([import(moduleUrl("question-explorer.js")), import(moduleUrl("question-explorer-view.js"))])
    .then(([model, viewModule]) => {
      questionExplorer.module = model;
      questionExplorer.view = viewModule.mountQuestionExplorer({
        host: document.getElementById("questionExplorer"),
        model,
        bridge: {
          getContext: questionContext,
          getRegistry: questionRegistry,
          registryFailed: () => shell.registryFailed,
          ensure: questionEnsure,
          language: shellLanguage,
          reading: () => shell.reading,
          setReading: setShellReading,
          openDrawer: ({ opener, scope, ambitoCode }) => openEvidenceDrawer({ opener, scope, ambitoCode }),
          createDossier: createQuestionDossier,
        },
      });
      document.getElementById("questionExplorer").hidden = false;
      document.getElementById("geoSearchQuestions").hidden = false;
      const panel = document.getElementById("geoSearchPanel");
      if (panel) panel.dataset.questionExplorer = "ready";
      syncGeoSearchPresentation();
      renderGeoSearch();
      return questionExplorer.view;
    })
    .catch((error) => {
      console.warn("question explorer unavailable", error);
      return null;
    });
  return questionExplorer.request;
}

function questionExplorerNotify() {
  if (questionExplorer.view) questionExplorer.view.notify();
}

// The analytical context, stated explicitly and read only from validated state:
// the ACTIVE Lens, the finder selection and the licence window the application
// has already clamped. No phrase such as "recently" is ever turned into a window.
function questionContext() {
  const centre = centerOf(active);
  const entry = geoSearchSelectedEntry();
  const editions = planningState === "loading" ? "loading"
    : planningState !== "ready" || !planningModel.changeModule || !planningModel.changePair ? "unavailable"
      : ambitoCompare.adapter ? "ready" : "idle";
  return {
    lens: { which: active, lon: centre.lon, lat: centre.lat, radiusM: radiusFor(active) },
    selection: entry ? { type: entry.type, code: entry.code, name: entry.name, typeLabel: shellT("search.type." + entry.type) } : null,
    licenceWindow: licenceWindow ? { from: licenceWindow.from, to: licenceWindow.to } : null,
    readiness: { planning: planningState, licences: licenceState, editions },
  };
}

// The registry is built from the models already loaded, and rebuilt only when one
// of them is replaced. A model that is not loaded is passed as absent, so its
// shape abstains by itself rather than being special-cased here.
function questionRegistry() {
  if (!shell.registry || typeof createEvidenceRegistry !== "function") return null;
  const pair = planningModel.changePair;
  const parts = [shell.registry, planningModel.index, planningModel.module, licenceModel.index, planningModel.changeModule, pair, ambitoCompare.adapter];
  if (questionExplorer.parts && parts.every((part, i) => part === questionExplorer.parts[i])) return questionExplorer.registry;
  const changeModule = planningModel.changeModule;
  const adapter = ambitoCompare.adapter;
  const edition = (side) => ({ reference_date: side.reference_date, families: side.families });
  questionExplorer.registry = createEvidenceRegistry({
    registry: shell.registry,
    planningIndex: planningModel.index || null,
    planningModule: planningModel.module ? { AMBITO_STATE: planningModel.module.AMBITO_STATE, AVAILABILITY: planningModel.module.AVAILABILITY } : null,
    licenceIndex: licenceModel.index || null,
    ambitoEditionDiff: changeModule && pair && pair.previous && pair.current
      ? (code) => changeModule.buildAmbitoComparison({ previous: edition(pair.previous), current: edition(pair.current), exactCode: code })
      : null,
    ambitoEditionCodeKnown: adapter && pair ? (code) => adapter.ambitoEditionContainsCode(code, { change_detection: pair }) : null,
  });
  questionExplorer.parts = parts;
  return questionExplorer.registry;
}

// Asking may need an artifact the page has not fetched yet (the licence register
// is loaded lazily, the edition adapter on first use). The load is only STARTED
// here; its completion re-enters through renderScopeRail, which notifies the view.
function questionEnsure(questionId) {
  if (questionId === "LICENCES_IN_LENS" && licenceState === "idle") loadLicenceContext();
  if (questionId === "AMBITO_EDITION_DIFF" && !ambitoCompare.adapter && planningModel.changePair) {
    ensureAmbitoAdapter().then(questionExplorerNotify);
  }
}

// Dossier V2 (AMBITO_PHASES only). The deployed site has no git identity of its
// own: the Pages deploy writes build-identity.json (scripts/write_build_identity.mjs)
// with the commit and the SHA-256 of the two artifacts the answer depends on. A V2
// record is offered ONLY if that file exists AND the bytes this page was served for
// those artifacts hash to the same values. Anything else (local checkout, failed
// deploy step, stale cache, redeploy mid-session, no Web Crypto) yields no record,
// and the export stays a plain V1 dossier. Nothing here invents an identity.
const DOSSIER_ARTIFACT_VERSIONS = Object.freeze({
  "data/source_registry.json": REGISTRY_ASSET_VERSION,
  "data/planning/madrid_ambito_state.json": AREA_ASSET_VERSION,
});
async function resolveDossierVerification() {
  try {
    if (!(window.crypto && window.crypto.subtle)) return { reason: "NO_WEB_CRYPTO" };
    const response = await fetch("build-identity.json", { cache: "no-store" });
    if (!response.ok) return { reason: `NO_BUILD_IDENTITY_${response.status}` };
    const record = await response.json();
    const declared = record && Array.isArray(record.artifacts) ? record.artifacts : [];
    const paths = Object.keys(DOSSIER_ARTIFACT_VERSIONS);
    if (declared.length !== paths.length || !paths.every((file) => declared.some((entry) => entry && entry.path === file))) {
      return { reason: "IDENTITY_ARTIFACT_SET" };
    }
    for (const entry of declared) {
      // Same URL the application itself fetched, so a stale cache is detected here.
      const served = await fetch(`${entry.path}?v=${DOSSIER_ARTIFACT_VERSIONS[entry.path]}`);
      if (!served.ok) return { reason: "ARTIFACT_UNAVAILABLE" };
      const digest = await window.crypto.subtle.digest("SHA-256", await served.arrayBuffer());
      const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (hex !== entry.sha256) return { reason: "ARTIFACT_FINGERPRINT_DIFFERS" };
    }
    return { record };
  } catch (error) {
    return { reason: "IDENTITY_UNAVAILABLE" };
  }
}

// M3: prepare the two-file dossier only from a completed frozen M2 outcome.
// The pure assembler is fetched on the explicit action, so ordinary map and
// question interactions pay no dossier-generation cost. Context is checked
// before and after the asynchronous module load; an old answer can never be
// labelled as describing the current Lens, radius, selection or date window.
async function createQuestionDossier({ outcome, statusNode, button }) {
  const copy = questionExplorer.module.copyFor(shellLanguage()).verify;
  const fail = () => {
    if (statusNode && statusNode.isConnected) {
      statusNode.dataset.tone = "error";
      statusNode.textContent = copy.dossierFailed;
    }
  };
  if (!outcome || questionExplorer.module.contextKey(questionContext()) !== outcome.contextKey || questionExplorer.view.snapshot().stale) {
    fail();
    return;
  }
  if (questionExplorer.dossierRequest) return questionExplorer.dossierRequest;
  if (statusNode) {
    statusNode.dataset.tone = "pending";
    statusNode.textContent = copy.dossierPreparing;
  }
  const wantsVerification = outcome.questionId === "AMBITO_PHASES" && outcome.status === "answered";
  questionExplorer.dossierRequest = Promise.all([
    import(moduleUrl("evidence-dossier.js")),
    wantsVerification ? resolveDossierVerification() : null,
  ])
    .then(([dossierModule, identity]) => {
      const context = questionContext();
      const currentKey = questionExplorer.module.contextKey(context);
      if (currentKey !== outcome.contextKey || questionExplorer.view.snapshot().stale) throw new Error("DOSSIER_CONTEXT_STALE");
      const registry = questionRegistry();
      if (!registry || !shell.registry) throw new Error("DOSSIER_REGISTRY_UNAVAILABLE");
      const presentation = questionExplorer.module.presentOutcome(outcome, {
        language: shellLanguage(), reading: shell.reading, context, registry,
      });
      const sourceIds = [];
      const addSource = (result) => {
        if (result && result.kind === "EVIDENCE" && result.sourceId && !sourceIds.includes(result.sourceId)) sourceIds.push(result.sourceId);
      };
      addSource(outcome.result);
      for (const trace of outcome.trace || []) addSource(trace.result);
      const sourceRecords = sourceIds.map((id) => {
        // K13 is the identity gatekeeper. The raw record is copied only after
        // SOURCE_PROVENANCE authenticates the id against this committed registry.
        if (!registry.sourceProvenance(id)) return null;
        return shell.registry.sources.find((source) => source.id === id) || null;
      }).filter(Boolean);
      const generatedAt = new Date().toISOString();
      const input = {
        outcome,
        presentation,
        context,
        currentContextKey: currentKey,
        sourceRecords,
        generatedAt,
        stateUrl: buildShareUrl(window.location.href, k11CurrentState()),
        identification: {
          language: shellLanguage(),
          reading: shell.reading,
          questionExplorerModelVersion: questionExplorer.module.MODEL_VERSION,
          registryContractVersion: shell.registry.contract_version || null,
          deploymentBuildId: K11_SNAPSHOT_ID,
        },
      };
      let dossier = null;
      if (identity && identity.record) {
        try {
          dossier = dossierModule.buildEvidenceDossier({ ...input, verification: identity.record });
        } catch (error) {
          if (error && error.message === "DOSSIER_CONTEXT_STALE") throw error;
          console.warn("Verifiable dossier unavailable; exporting V1", error);
        }
      } else if (identity) {
        console.info("Verifiable dossier not offered:", identity.reason);
      }
      const verifiable = Boolean(dossier);
      if (!dossier) dossier = dossierModule.buildEvidenceDossier(input);
      const files = dossierModule.buildDossierFiles(dossier);
      questionExplorer.lastDossier = { dossier, files };
      deliverQuestionDossier(files, statusNode, copy, identity ? (verifiable ? copy.dossierVerifiable : copy.dossierV1Only) : null);
      return { dossier, files };
    })
    .catch((error) => {
      console.warn("Evidence dossier unavailable", error);
      fail();
      return null;
    })
    .finally(() => {
      questionExplorer.dossierRequest = null;
      if (button && button.isConnected) button.disabled = false;
    });
  return questionExplorer.dossierRequest;
}

function deliverQuestionDossier(files, statusNode, copy, note = null) {
  revokeQuestionDossierUrls();
  const created = files.map((file) => ({
    name: file.name,
    url: URL.createObjectURL(new Blob([file.text], { type: file.mime })),
  }));
  questionExplorer.dossierUrls = created;
  for (const file of created) {
    const anchor = document.createElement("a");
    anchor.href = file.url;
    anchor.download = file.name;
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }
  if (statusNode && statusNode.isConnected) {
    statusNode.dataset.tone = "ok";
    statusNode.textContent = `${copy.dossierReady} `;
    for (const file of created) {
      const link = document.createElement("a");
      link.href = file.url;
      link.download = file.name;
      link.rel = "noopener";
      link.textContent = file.name.endsWith(".html") ? "HTML" : "JSON";
      statusNode.append(link, document.createTextNode(" "));
    }
    if (note) {
      const explanation = document.createElement("span");
      explanation.className = "qx-dossier-note";
      explanation.textContent = note;
      statusNode.append(explanation);
    }
  }
}

function revokeQuestionDossierUrls() {
  for (const item of questionExplorer.dossierUrls) URL.revokeObjectURL(item.url);
  questionExplorer.dossierUrls = [];
}

window.addEventListener("pagehide", (event) => {
  if (!event.persisted) revokeQuestionDossierUrls();
});

// Prefetched like the finder's resolver: after `load`, on idle, never on the
// critical path. Opening the finder first requests it immediately.
function prefetchQuestionExplorer() {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => loadQuestionExplorer(), { timeout: 6000 });
  else setTimeout(loadQuestionExplorer, 2000);
}
function scheduleQuestionExplorerPrefetch() { setTimeout(prefetchQuestionExplorer, 0); }
if (document.readyState === "complete") scheduleQuestionExplorerPrefetch();
else window.addEventListener("load", scheduleQuestionExplorerPrefetch, { once: true });

if (haloRegressionRequested && haloRegressionLocal) {
  window.__QUESTION_EXPLORER_TEST__ = Object.freeze({
    whenReady: () => loadQuestionExplorer(),
    requested: () => questionExplorer.request !== null,
    context: () => questionContext(),
    registry: () => questionRegistry(),
    model: () => questionExplorer.module,
    view: () => questionExplorer.view,
    snapshot: () => (questionExplorer.view ? questionExplorer.view.snapshot() : null),
    dossier: () => questionExplorer.lastDossier,
  });
  window.__GEO_SEARCH_TEST__ = Object.freeze({
    indexBuildMs: () => geoSearch.indexBuildMs,
    moduleRequested: () => geoSearchModuleRequest !== null,
    whenModuleReady: () => loadGeoSearchModule(),
    // Read-only. The two independent Lens radii, so a regression can prove the
    // explicit Analyze action left both of them exactly as the reader set them.
    radii: () => ({ ...radii }),
    entryCount: () => (geoSearch.index ? geoSearch.index.counts.total : 0),
    query: (text) => {
      const index = ensureGeoSearchIndex();
      return index ? geoSearch.module.searchGeoEntities(index, text) : null;
    },
    snapshot: () => ({
      state: document.getElementById("geoSearchPanel").dataset.state || null,
      placement: document.getElementById("geoSearchPanel").dataset.placement || null,
      open: geoSearch.surfaceOpen,
      compactOpen: geoSearch.surfaceOpen && document.getElementById("geoSearchPanel").dataset.presentation === "overlay",
      query: geoSearch.query,
      selectedId: geoSearch.selectedId,
      selectedLayer: Boolean(geoSearchLayer),
      cameraMoves: geoSearch.cameraMoves,
      lensMoves: geoSearch.lensMoves,
      lastAction: geoSearch.lastAction,
      counts: geoSearch.index ? { ...geoSearch.index.counts } : null,
      coverage: geoSearch.index ? { ...geoSearch.index.coverage } : null,
      universeStatus: { administrative: geographyState, ambito: planningState },
      results: [...document.querySelectorAll("#geoSearchResults button")].map((button) => ({
        id: button.dataset.id,
        type: button.dataset.type,
        match: button.dataset.match,
        ambiguous: button.dataset.ambiguous === "true",
      })),
      cardHidden: document.getElementById("geoSearchCard").hasAttribute("hidden"),
      analyzeHidden: document.getElementById("geoSearchAnalyze").hasAttribute("hidden"),
    }),
    interiorPointFor: (entryId) => {
      const entry = geoSearch.index ? geoSearch.index.byId(entryId) : null;
      return entry ? geoSearchInteriorPoint(entry) : null;
    },
  });
}
