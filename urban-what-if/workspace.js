import { toUtm30 } from "../js/network-reach.js";
import { URBAN_WHAT_IF_BETA_ENABLED } from "../js/urban-what-if-release.js";
import { COPY } from "./copy.js";
import { canonicalPoint, createWorkspaceModel, HORIZON, THRESHOLDS } from "./model.js";

const el = (id) => document.getElementById(id);
const lang = () => document.documentElement.lang;
const words = () => COPY[lang()];
const number = (value) => Intl.NumberFormat(lang(), { maximumFractionDigits: 3 }).format(value);
const ll = ({ lon, lat }) => [lat, lon];
const ROLES = ["origin", "destination"];
const file = {
  manifest: "/data/network/reach/manifest.json",
  graph: "/data/network/reach/network/barrio-113-graph.json",
  facilities: "/data/network/reach/municipal/barrio-113-facilities.json",
  geography: "/data/geography/madrid_admin.geojson",
};

const L = window.L;
const mapNode = el("labMap");
const map = L.map(mapNode, { zoomControl: false, preferCanvas: true, minZoom: 12, maxZoom: 22, zoomSnap: 0.5,
  zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false });
map.setView([40.39, -3.73], 15);
L.control.zoom({ position: "topright" }).addTo(map);
L.control.scale({ position: "bottomleft", imperial: false }).addTo(map);
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution('<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap (ODbL)</a> · <a href="data/network/reach/municipal/README.md">© Ayuntamiento de Madrid</a>');
const base = L.layerGroup().addTo(map);
const municipal = L.layerGroup().addTo(map);
const geometry = L.layerGroup().addTo(map);
const state = {
  picking: null, inspecting: null, model: null, points: {}, result: null, feedback: null,
};
const viewport = matchMedia("(max-width: 760px)");
if (viewport.matches) el("mapKey").open = false;
viewport.addEventListener("change", render);
new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(mapNode);
el("frameBarrio").addEventListener("click", () => {
  state.inspecting = null;
  frameScope();
  render();
});
el("switchLanguage").addEventListener("click", () => {
  document.documentElement.lang = lang() === "es" ? "en" : "es";
  translate();
  render();
  drawMunicipal();
});

async function bytes(url, expected) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error("Missing baseline resource");
  const content = await response.arrayBuffer();
  if (expected) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", content));
    const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (hash !== expected) throw new Error("Incompatible baseline fingerprint");
  }
  return JSON.parse(new TextDecoder().decode(content));
}

function showBoundary(area) {
  const shape = L.geoJSON(area, { interactive: false, renderer: L.svg(),
    style: { color: "#456172", weight: 2, dashArray: "7 5", fill: false, className: "lab-boundary" } });
  const bounds = shape.getBounds();
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const [x0, y0] = toUtm30(sw.lng, sw.lat);
  const [x1, y1] = toUtm30(ne.lng, ne.lat);
  L.polyline(state.model.backdrop([x0 - 370, y0 - 370, x1 + 370, y1 + 370]), {
    color: "#91a4aa", opacity: 0.62, weight: 1.15, interactive: false,
  }).addTo(base);
  shape.addTo(base);
  map.setMaxBounds(bounds.pad(0.85));
  state.bounds = bounds;
  frameScope();
}

function frameScope() {
  const padding = viewport.matches ? [18, 30] : [38, 38];
  map.fitBounds(state.bounds, { padding, maxZoom: 17, animate: false });
}

async function start() {
  if (!URBAN_WHAT_IF_BETA_ENABLED) {
    el("baselineStatus").dataset.i18n = "betaClosed";
    translate();
    return;
  }
  try {
    const baseline = await bytes("urban-what-if/baseline.json");
    if (baseline.data_kind !== "PUBLIC_BETA" || !Object.values(file).every((url) => /^[a-f0-9]{64}$/.test(baseline.hashes?.[url]))) {
      throw new Error("Invalid baseline descriptor");
    }
    const [manifest, graphDocument, facilityDocument, geography] = await Promise.all(
      Object.values(file).map((url) => bytes(url.slice(1), baseline.hashes[url])),
    );
    const entry = manifest.areas?.find((area) => area.id === baseline.scope);
    if (entry?.graph?.sha256 !== baseline.hashes[file.graph] || entry?.facilities?.sha256 !== baseline.hashes[file.facilities]
      || manifest.publication_status !== "PUBLIC" || manifest.export !== "DISABLED"
      || !Number.isFinite(entry.max_reach_m) || entry.max_reach_m < HORIZON
      || entry.graph.licence !== "ODbL-1.0" || entry.facilities.licence !== "CC-BY-4.0"
      || entry.graph.path !== file.graph.slice(1) || entry.facilities.path !== file.facilities.slice(1)) {
      throw new Error("Inconsistent Reach manifest");
    }
    const area = geography.features.find((f) => f.properties.geography_level === "barrio" && f.properties.official_id === "113");
    state.model = createWorkspaceModel({ baseline, graphDocument, facilityDocument, area });
    state.source = { osm: graphDocument.osm?.state_date, idb: facilityDocument.source?.retrieved_at };
    showBoundary(area);
    drawMunicipal();
    update();
    el("startupStatus").hidden = true;
    el("mapKey").hidden = false;
    el("interventionPanel").hidden = false;
  } catch {
    el("baselineStatus").dataset.i18n = "loadError";
    translate();
  }
}

function stopPicking() {
  state.picking = null;
  mapNode.classList.remove("lab-is-picking");
  el("mapPrompt").hidden = true;
}

function picking(role) {
  if (state.picking === role) stopPicking();
  else {
    state.picking = role;
    mapNode.classList.add("lab-is-picking");
    if (viewport.matches) mapNode.scrollIntoView({ block: "start" });
  }
  render();
}

function changePoint(role, point, feedback = null) {
  state.points[role] = point;
  state.feedback = feedback;
  if (state.inspecting === role) state.inspecting = null;
  stopPicking();
  update();
}

map.on("click", ({ latlng }) => {
  if (!state.picking) return;
  changePoint(state.picking, canonicalPoint({ lat: latlng.lat, lon: latlng.lng }));
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.picking) {
    const role = state.picking;
    stopPicking();
    render();
    el(role === "origin" ? "pickOrigin" : "pickDestination").focus();
  }
});

const coordinateNumber = (source) => /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(source.trim())
  ? Number(source.replace(",", ".")) : NaN;
const inspectId = (role) => role === "origin" ? "inspectOrigin" : "inspectDestination";
for (const role of ROLES) {
  el(role === "origin" ? "pickOrigin" : "pickDestination").addEventListener("click", () => picking(role));
  el(inspectId(role)).addEventListener("click", () => {
    const { point, snapPoint } = state.result[role];
    if (!point || !snapPoint) return;
    state.inspecting = role;
    map.fitBounds([ll(point), ll(snapPoint)], { padding: [85, 70], maxZoom: 22, animate: false });
    if (viewport.matches) mapNode.scrollIntoView({ block: "start" });
    render();
  });
  el(role + "Coordinates").addEventListener("submit", (event) => {
    event.preventDefault();
    const inputs = new FormData(event.currentTarget);
    const point = canonicalPoint({ lon: coordinateNumber(inputs.get("lon")), lat: coordinateNumber(inputs.get("lat")) });
    changePoint(role, point || {}, point ? null : "invalidCoordinates");
    if (point) map.panInside(ll(point), { padding: [38, 38], animate: false });
  });
}

el("removeIntervention").addEventListener("click", () => {
  state.points.destination = null;
  state.feedback = "restored";
  if (state.inspecting === "destination") state.inspecting = null;
  stopPicking();
  update();
});

function update() {
  state.result = state.model.evaluate(state.points.origin, state.points.destination);
  syncControls();
  render();
}

function syncControls() {
  for (const role of ROLES) {
    const form = el(role + "Coordinates");
    const point = state.points[role];
    for (const axis of ["lon", "lat"]) form.elements[axis].value = point?.[axis] ?? "";
  }
}

function translate() {
  const c = words();
  for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = c[node.dataset.i18n];
  for (const node of document.querySelectorAll("[data-label]")) node.setAttribute("aria-label", c[node.dataset.label]);
  el("switchLanguage").textContent = lang() === "es" ? "EN" : "ES";
  el("switchLanguage").setAttribute("aria-label", c.language);
}

function renderFeedback(id, key) {
  const node = el(id);
  node.hidden = !key;
  node.textContent = key ? words()[key] : "";
}

function renderLocation(role, location) {
  const c = words();
  const engine = el(role + "Engine");
  engine.dataset.state = location.status;
  engine.textContent = location.status === "OK" ? c.offset + " " + number(location.hit.offset) + " m"
    : c.state[location.status] || c.noEngine;
  const evidence = el(role + "Territory");
  evidence.textContent = c.physical + " · " + c.physicalUnknown;
  const pick = el(role === "origin" ? "pickOrigin" : "pickDestination");
  pick.setAttribute("aria-pressed", String(state.picking === role));
  pick.textContent = state.picking === role ? c.picking : c.mapPick;
  pick.setAttribute("aria-label", pick.textContent + " · " + c[role]);
  const inspect = el(inspectId(role));
  inspect.hidden = !location.snapPoint || location.status === "DUPLICATE_ACCESS_POINT";
  inspect.setAttribute("aria-label", c.inspectConnector + " · " + c[role]);
}

function resultMessage(result) {
  const c = words();
  if (result.origin.status === "NOT_SET") return c.waiting;
  if (result.status === "ORIGIN_UNAVAILABLE") return c.outOrigin;
  if (result.status === "BASELINE_UNAVAILABLE") return c.noBaseline;
  if (result.status === "DESTINATION_UNAVAILABLE") return c.outDestination;
  if (result.destination.status === "DUPLICATE_ACCESS_POINT") return c.duplicate;
  if (result.destination.status === "NOT_SET") return c.equal;
  if (result.differences.saving === 0 && result.differences.counts.every((n) => n === 0)) return c.noChange;
  return result.differences.saving === null ? c.added + " " + c.partial : c.added;
}

function row(title, subtitle, cells, id) {
  const heading = document.createElement("th");
  heading.scope = "row";
  heading.textContent = title;
  const meta = document.createElement("small");
  meta.textContent = subtitle;
  heading.append(meta);
  const tr = document.createElement("tr");
  tr.dataset.metric = id;
  tr.append(heading);
  for (const [value, status, label] of cells) {
    const td = document.createElement("td");
    td.textContent = value;
    td.dataset.state = status;
    if (label) {
      td.title = label;
      td.setAttribute("aria-label", label);
    }
    tr.append(td);
  }
  return tr;
}

function renderTable(result) {
  const c = words();
  const blank = ["—", "unavailable", c.blank];
  const nearest = (side) => !side ? blank : side.nearestStatus === "CENSORED"
    ? [">" + HORIZON + " m", "censored", c.censored + " · >" + HORIZON + " m"] : [number(side.nearest) + " m", "exact"];
  const count = (side, i) => side ? [number(side.counts[i]), "exact"] : blank;
  const delta = (n, unit = "") => n === undefined || n === null ? blank
    : [(n > 0 ? "+" : "") + number(n) + unit, n === 0 ? "zero-delta" : "change", n === 0 ? c.zeroDelta : null];
  const save = result.differences?.saving;
  const savings = save === null ? ["—", "censored", c.partial] : delta(save, " m");
  el("metrics").replaceChildren(
    row(c.nearest, c.saving, [nearest(result.A), nearest(result.B), savings], "nearest"),
    ...THRESHOLDS.map((threshold, i) => row(c.opportunity, threshold + " m", [
      count(result.A, i), count(result.B, i), delta(result.differences?.counts[i]),
    ], String(threshold))),
  );
}

function render() {
  const result = state.result;
  if (!result) return;
  const c = words();
  for (const role of ROLES) renderLocation(role, result[role]);
  el("removeIntervention").disabled = !state.points.destination;
  el("patchStatus").textContent = state.points.destination ? c.patch : c.noPatch;
  el("mapPrompt").hidden = !state.picking;
  el("frameBarrio").hidden = !state.inspecting;
  el("mapPrompt").textContent = state.picking === "origin" ? c.mapOrigin : c.mapDestination;
  el("resultStatus").textContent = resultMessage(result);
  el("resultStatus").dataset.state = result.status;
  renderTable(result);
  renderFeedback("inputStatus", state.feedback);
  const dates = [state.source.osm, state.source.idb].filter(Boolean).map((date) => String(date).slice(0, 10));
  el("sourceIdentity").textContent = [c.publicBaseline, ...dates].join(" · ");
  drawGeometry(result);
}

function markerIcon(kind, text = "") {
  const icon = document.createElement("span");
  icon.className = "lab-symbol " + kind;
  icon.textContent = text;
  return L.divIcon({ className: "lab-glyph", html: icon, iconSize: [20, 20], iconAnchor: [10, 10] });
}

function label(text) {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

function drawMunicipal() {
  municipal.clearLayers();
  for (const facility of state.model?.observed || []) {
    L.circleMarker(ll(facility), {
      radius: 4, weight: 1.8, color: "#246665", fillColor: "#f6ffff", fillOpacity: 1, bubblingMouseEvents: true,
    }).bindTooltip(label(words().municipal + " · " + facility.title)).addTo(municipal);
  }
}

function drawGeometry(result) {
  geometry.clearLayers();
  const c = words();
  for (const role of ROLES) {
    const { point, snapPoint, status } = result[role];
    if (!point || status === "DUPLICATE_ACCESS_POINT") continue;
    const origin = role === "origin";
    const color = origin ? "#244b68" : "#b2651b";
    if (snapPoint) {
      const connectorLabel = c.connector + " · " + c.physicalUnknown;
      L.polyline([ll(point), ll(snapPoint)], { color, weight: 2.5,
        dashArray: "5 5", renderer: L.svg(),
        className: "lab-connector-line", bubblingMouseEvents: true,
      }).bindTooltip(label(connectorLabel), { sticky: state.inspecting !== role, permanent: state.inspecting === role,
        direction: "top", offset: L.point(0, -29), className: "lab-connector-label",
      }).addTo(geometry);
      L.marker(ll(snapPoint), { icon: markerIcon("snap"),
        title: c.snap + " · " + c[role] + " · " + connectorLabel, zIndexOffset: 120 }).addTo(geometry);
    }
    const labelOffset = origin ? -12 : 12;
    L.marker(ll(point), { icon: markerIcon(origin ? "origin" : "hypothetical", origin ? "+" : ""),
      title: c[role], zIndexOffset: 350,
    }).bindTooltip(label(c[role]), { permanent: true,
      direction: viewport.matches ? (origin ? "top" : "bottom") : (origin ? "left" : "right"),
      offset: viewport.matches ? L.point(0, labelOffset) : L.point(labelOffset, 0),
      className: "lab-point-label " + (origin ? "origin-label" : "hypothetical-label"),
    }).addTo(geometry);
  }
}

if (new URLSearchParams(location.search).get("lang") === "en") document.documentElement.lang = "en";
translate();
start();
