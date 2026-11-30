// Level 2B — network reach from a point: browser view (DOM + Leaflet).
// mode "public": reads the published databases (data/network/reach/: OSM graph under
// ODbL 1.0, facilities under CC BY 4.0, docs/NETWORK_REACH_V1.md §7); the per-point
// dossier export is DISABLED. mode "local" (loopback / private-LAN host with
// ?networkReach=1): reads the git-ignored local build and keeps the LOCAL_ONLY export.
// Every figure comes from js/network-reach.js; this file renders and wires controls.
import {
  buildReachDossier, covers, FACILITY_CLASS, fromUtm30, prepareFacilities, prepareGraph, reachFrom,
  REACH_MAX_M, REACH_MIN_M, REACH_STEP_M, SEARCH_LIMIT_M, STATUS, verifyReachDossier,
} from "./network-reach.js?v=20261130-reach-v2";
import { createFloatingPanel } from "./floating-panel.js?v=20261130-reach-v2";

const MANIFEST_URL = { public: "data/network/reach/manifest.json", local: "data/network/local/reach/manifest.json" };
const GEOGRAPHY_URL = "data/geography/madrid_admin.geojson";
// ODbL 4.3 notice for the walking network, in the interface language. When another layer
// (the OSM or CARTO basemap) already credits OpenStreetMap on screen, only the licence of
// the derived network is added, so OSM is named once; otherwise (satellite, PNOA) the full
// credit is shown. Never hidden: the network is an OSM-derived database (ODbL 1.0).
const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";
const ODBL = "https://opendatacommons.org/licenses/odbl/1-0/";
const MAP_ATTRIBUTION = {
  es: { full: `Red peatonal: <a href="${OSM_COPYRIGHT}">© OpenStreetMap</a> (<a href="${ODBL}">ODbL</a>)`, short: `Red peatonal: <a href="${ODBL}">ODbL</a>` },
  en: { full: `Walking network: <a href="${OSM_COPYRIGHT}">© OpenStreetMap</a> (<a href="${ODBL}">ODbL</a>)`, short: `Walking network: <a href="${ODBL}">ODbL</a>` },
};
const PRESETS = [300, 500, 800];
const REACH_COLOUR = "#0b5fae";

const COPY = {
  es: {
    rail: "Alcance peatonal desde un punto (2B)", railNote: (mode) => (mode === "local" ? "experimental · solo local · San Isidro" : "experimental · San Isidro"),
    title: "Alcance por red", move: "Mover panel: arrastra o usa las flechas", resetPos: "Restablecer posición del panel",
    minimise: "Minimizar panel", restore: "Restaurar panel", close: "Cerrar alcance por red",
    intro: "Distancia modelizada sobre la red de OpenStreetMap desde un punto, no un tiempo de viaje ni una ruta verificada. Cubre solo puntos dentro del barrio de San Isidro.",
    loading: "Cargando la red…",
    abstain: {
      NOT_BUILT: "La red no está disponible aquí (en local: scripts/build_network_reach_graph.py). No se muestra nada.",
      FINGERPRINT: "La huella de la red no coincide con su manifiesto: no se muestran cifras.",
      INVALID: "Los archivos de la red no son válidos: no se muestran cifras.",
      OUT_OF_RANGE: "La distancia debe estar entre 100 y 1000 m, en pasos de 50.",
      OUTSIDE_AREA: "El punto está fuera del barrio de San Isidro: no se calcula (fuera del ámbito cubierto).",
      NOT_SNAPPED: "No hay ningún tramo de la red a 30 m o menos del punto: no se puede medir. No significa que no haya acceso.",
      DISCONNECTED: "El tramo más cercano está en un fragmento de red desconectado del resto: no se calcula.",
    },
    step1: "1 · Punto", pick: "Seleccionar en el mapa", picking: "Haz clic en el mapa…", centre: "Usar el centro del mapa",
    noPoint: "Sin punto seleccionado.", point: (lat, lon) => `Punto: ${lat}, ${lon} (arrastrable)`,
    step2: "2 · Distancia máxima por red", metres: (m) => `${m} m`,
    step3: "Calcular alcance",
    reached: "Red alcanzable", reachedValue: (km, pct, total) => `${km} km · ${pct} % de los ${total} km de red mapeada dentro del círculo`,
    snapped: (m) => `Tu punto se engancha al tramo de red más cercano, a ${m} m (línea de puntos); esos metros cuentan. Comprueba que es la calle que esperas.`,
    caveatsTitle: "Antes de interpretar",
    caveats: (date) => [
      "Línea recta: ignora calles y barreras (círculo discontinuo; no es la zona alcanzable). Por red: sigue los tramos dibujados en azul.",
      "El resultado vale para este punto exacto: moverlo menos de un metro puede engancharlo a otro tramo y cambiar las distancias en decenas de metros.",
      `La red son ejes de calle de OpenStreetMap a ${date}, no aceras ni cruces verificados: puede faltar un paso real o figurar uno que no lo es. No hubo trabajo de campo.`,
    ],
    facilities: "Instalaciones deportivas básicas (IDB)",
    counts: (s) => `En línea recta: ${s.facilities_by_straight_line} · por red: ${s.facilities_by_network} · dentro en recta pero no por red: ${s.facilities_gap} · no evaluables: ${s.facilities_not_evaluable}`,
    none: "Ninguna instalación a esa distancia en línea recta.",
    row: (f, net) => `${f.title} — recta ${Math.round(f.straight_m)} m · red ${net}`,
    beyond: `más de ${SEARCH_LIMIT_M} m`, noMeasure: "no evaluable",
    cls: { IN_BOTH: "Alcanzable por red", GAP: "En recta sí, por red no", NOT_EVALUABLE: "No evaluable" },
    legend: "Leyenda", legendReach: "Tramos de red alcanzables (cortados donde se agota la distancia)", legendCircle: "Círculo en línea recta: no es el área alcanzable", legendArea: "Ámbito cubierto (barrio oficial)",
    noPolygon: "No se dibuja un polígono de alcance: nada se afirma sobre el terreno entre calles.",
    method: "Método, procedencia y límites",
    methodItems: (g, src) => [
      `Red: OpenStreetMap (ODbL), estado ${g.osm.state_date}, extracto archivado ${g.osm.archive_doi || "—"}. Calles y vías peatonales sin simplificar.`,
      `Instalaciones: Ayuntamiento de Madrid, IDB 200215 (CC BY 4.0)${src?.retrieved_at ? `, descargado ${String(src.retrieved_at).slice(0, 10)}` : ""}. Coordenada publicada, no entrada verificada.`,
      "Proyección EPSG:25830; enganche al tramo más cercano a 30 m como máximo; Dijkstra; solo la componente principal.",
      "El punto es sensible: moverlo menos de un metro puede cambiar el tramo de enganche y la distancia en decenas de metros.",
      "No mide tiempo, pendiente, comodidad, accesibilidad sin escalones ni horarios. No cuenta personas.",
      "Cobertura de OpenStreetMap no auditada. Sin verificación de campo.",
    ],
    publication: (mode) => (mode === "local"
      ? "Publicación: compilación local (no la publicada)."
      : "La red se publica como base de datos propia bajo ODbL 1.0 y las instalaciones, aparte, bajo CC BY 4.0. Separar los archivos es una decisión de diseño, no una garantía jurídica."),
    data: "Datos, licencias y descarga",
    links: { graph: "Red peatonal (JSON, ODbL 1.0)", licence: "Licencia de la red (ODbL 1.0)", readme: "Método y reconstrucción de la red", facilities: "Instalaciones (JSON, CC BY 4.0)", municipalReadme: "Procedencia de las instalaciones", checksums: "Huellas SHA-256" },
    exportOff: "La exportación de evidencia por punto no está disponible en la versión pública: su encaje de licencia está sin resolver.",
    export: "Exportar evidencia (JSON)", exported: (ok) => (ok ? "Evidencia exportada y verificada." : "La evidencia exportada no se verifica."),
    mapFacility: (title, cls) => `${title}: ${cls}`,
  },
  en: {
    rail: "Walking reach from a point (2B)", railNote: (mode) => (mode === "local" ? "experimental · local only · San Isidro" : "experimental · San Isidro"),
    title: "Network reach", move: "Move panel: drag or use the arrow keys", resetPos: "Reset panel position",
    minimise: "Minimise panel", restore: "Restore panel", close: "Close network reach",
    intro: "Modelled distance over the OpenStreetMap network from a point, not a travel time nor a verified route. Only points inside the San Isidro barrio are covered.",
    loading: "Loading the network…",
    abstain: {
      NOT_BUILT: "The network is not available here (locally: scripts/build_network_reach_graph.py). Nothing is shown.",
      FINGERPRINT: "The network's fingerprint does not match its manifest: no figures shown.",
      INVALID: "The network files are not valid: no figures shown.",
      OUT_OF_RANGE: "The distance must be 100 to 1000 m, in steps of 50.",
      OUTSIDE_AREA: "The point is outside the San Isidro barrio: not computed (outside the covered area).",
      NOT_SNAPPED: "No network segment within 30 m of the point: it cannot be measured. It does not mean there is no access.",
      DISCONNECTED: "The nearest segment belongs to a fragment disconnected from the network: not computed.",
    },
    step1: "1 · Point", pick: "Pick on the map", picking: "Click the map…", centre: "Use the map centre",
    noPoint: "No point selected.", point: (lat, lon) => `Point: ${lat}, ${lon} (draggable)`,
    step2: "2 · Maximum network distance", metres: (m) => `${m} m`,
    step3: "Compute reach",
    reached: "Reachable network", reachedValue: (km, pct, total) => `${km} km · ${pct}% of the ${total} km of mapped network inside the circle`,
    snapped: (m) => `Your point joins the nearest network segment ${m} m away (dotted line); those metres count. Check it is the street you expect.`,
    caveatsTitle: "Before you interpret",
    caveats: (date) => [
      "Straight line: ignores streets and barriers (dashed circle; not the reachable area). By network: follows the segments drawn in blue.",
      "The result holds for this exact point: moving it less than a metre can join it to another segment and change distances by tens of metres.",
      `The network is OpenStreetMap street centrelines as of ${date}, not verified pavements or crossings: a real passage may be missing, or a mapped one not passable. No field work.`,
    ],
    facilities: "Basic sports facilities (IDB)",
    counts: (s) => `Straight line: ${s.facilities_by_straight_line} · by network: ${s.facilities_by_network} · within in a straight line but not by network: ${s.facilities_gap} · not evaluable: ${s.facilities_not_evaluable}`,
    none: "No facility within that straight-line distance.",
    row: (f, net) => `${f.title} — straight ${Math.round(f.straight_m)} m · network ${net}`,
    beyond: `more than ${SEARCH_LIMIT_M} m`, noMeasure: "not evaluable",
    cls: { IN_BOTH: "Reachable by network", GAP: "Straight line yes, network no", NOT_EVALUABLE: "Not evaluable" },
    legend: "Legend", legendReach: "Reachable network segments (cut where the distance ends)", legendCircle: "Straight-line circle: not the reachable area", legendArea: "Covered area (official barrio)",
    noPolygon: "No reach polygon is drawn: nothing is claimed about the land between streets.",
    method: "Method, provenance and limits",
    methodItems: (g, src) => [
      `Network: OpenStreetMap (ODbL), state ${g.osm.state_date}, archived extract ${g.osm.archive_doi || "—"}. Streets and pedestrian ways, unsimplified.`,
      `Facilities: City of Madrid, IDB 200215 (CC BY 4.0)${src?.retrieved_at ? `, retrieved ${String(src.retrieved_at).slice(0, 10)}` : ""}. Published coordinate, not a verified entrance.`,
      "EPSG:25830 projection; snapping to the nearest segment within 30 m; Dijkstra; main component only.",
      "The point is sensitive: moving it less than a metre can change the segment it joins and the distance by tens of metres.",
      "Does not measure time, slope, comfort, step-free access or opening hours. Counts no people.",
      "OpenStreetMap coverage not audited. No field verification.",
    ],
    publication: (mode) => (mode === "local"
      ? "Publication: local build (not the published one)."
      : "The network is published as its own database under ODbL 1.0 and the facilities, separately, under CC BY 4.0. Keeping the files apart is a design choice, not a legal guarantee."),
    data: "Data, licences and download",
    links: { graph: "Walking network (JSON, ODbL 1.0)", licence: "Network licence (ODbL 1.0)", readme: "Network method and rebuild", facilities: "Facilities (JSON, CC BY 4.0)", municipalReadme: "Facility provenance", checksums: "SHA-256 checksums" },
    exportOff: "Per-point evidence export is not available in the public release: its licence position is unresolved.",
    export: "Export evidence (JSON)", exported: (ok) => (ok ? "Evidence exported and verified." : "The exported evidence does not verify."),
    mapFacility: (title, cls) => `${title}: ${cls}`,
  },
};

const svg = (body) => `<svg viewBox="0 0 18 18" aria-hidden="true">${body}</svg>`;
// Shape and fill carry the class, not colour alone.
const GLYPH = {
  IN_BOTH: svg('<path d="M9 2l7 13H2z" fill="#0b5fae" stroke="#fff" stroke-width="1.2"/>'),
  GAP: svg('<path d="M9 2l7 13H2z" fill="#fff" stroke="#b45309" stroke-width="2.4"/>'),
  NOT_EVALUABLE: svg('<path d="M4 4l10 10M14 4L4 14" stroke="#5b6878" stroke-width="2.4"/>'),
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") node.textContent = value;
    else if (key === "html") node.innerHTML = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of [].concat(children)) if (child) node.append(child);
  return node;
}

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function mountNetworkReach({ map, L, clampPosition, isDesktop, getDeploymentCommit, onActivate, mode = "public" }) {
  const local = mode === "local";
  const state = { on: false, status: null, data: null, point: null, distance: 500, picking: false, result: null, note: "", timings: {} };
  const lang = () => ((document.documentElement.lang || "es").slice(0, 2) === "en" ? "en" : "es");
  const t = () => COPY[lang()];
  const fmt = (v, digits = 1) => Number(v).toLocaleString(lang() === "es" ? "es-ES" : "en-GB", { maximumFractionDigits: digits });

  const research = document.querySelector('[data-rail-group="research"] .rail-group-content');
  const railText = el("span", { id: "reachRailLabel" });
  const railInput = el("input", { id: "reachToggle", type: "checkbox", "aria-labelledby": "reachRailLabel" });
  const railNote = el("p", { class: "rail-group-note" });
  if (research) {
    research.append(el("div", { class: "layer research-layer reach-rail" }, [
      el("div", { class: "layer-left" }, [railText]), el("label", { class: "switch" }, [railInput, el("span")]),
    ]), railNote);
  }
  const panel = el("section", { id: "reachPanel", class: "net-ev reach", hidden: true, "aria-labelledby": "reachTitle" });
  const live = el("p", { class: "sr-only", role: "status", "aria-live": "polite" });
  document.body.append(panel, live);
  const floating = createFloatingPanel(panel, {
    storageKey: "lens.reachPanel.v1",
    ids: { move: "reachMove", reset: "reachResetPos", minimise: "reachMinimise", close: "reachClose" },
    labels: () => t(), map, clampPosition, isDesktop,
  });

  const layers = L.layerGroup();
  const outline = L.layerGroup();
  let marker = null;

  async function fetchVerified(entry) {
    const response = await fetch(entry.path, { cache: "no-store" });
    if (!response.ok) throw Object.assign(new Error(entry.path), { code: "NOT_BUILT" });
    const buffer = await response.arrayBuffer();
    if ((await sha256Hex(buffer)) !== entry.sha256) throw Object.assign(new Error(entry.path), { code: "FINGERPRINT" });
    return buffer;
  }

  async function load() {
    state.status = "LOADING";
    render();
    const started = performance.now();
    try {
      const response = await fetch(MANIFEST_URL[local ? "local" : "public"], { cache: "no-store" });
      if (!response.ok) throw Object.assign(new Error("manifest"), { code: "NOT_BUILT" });
      const manifest = await response.json();
      const entry = manifest.areas[0];
      const [graphBytes, facilityBytes, geography] = await Promise.all([
        fetchVerified(entry.graph), fetchVerified(entry.facilities), fetch(GEOGRAPHY_URL).then((r) => r.json()),
      ]);
      const fetched = performance.now();
      const decode = (b) => JSON.parse(new TextDecoder().decode(b));
      const graph = prepareGraph(decode(graphBytes));
      const facilityJson = decode(facilityBytes);
      const area = geography.features.find((f) => f.properties.geography_level === "barrio" && `BARRIO:${f.properties.official_id}` === entry.id);
      if (!area) throw new Error("official barrio geometry missing");
      state.data = {
        graph, facilities: prepareFacilities(graph, facilityJson), area, sources: facilityJson.source,
        fingerprints: { graph: entry.graph.sha256, facilities: entry.facilities.sha256 }, name: entry.name,
        downloads: local ? null : { graph: entry.graph.path, facilities: entry.facilities.path, ...(manifest.documents || {}) },
      };
      state.timings = { fetch_ms: Math.round(fetched - started), prepare_ms: Math.round(performance.now() - fetched), graph_bytes: graphBytes.byteLength };
      state.status = "READY";
      drawArea();
    } catch (error) {
      console.error(error);
      state.status = error.code || "INVALID";
      state.data = null;
    }
    render();
    // Framed only now, against the card at its real size.
    if (state.data && !state.point) frameArea();
  }

  function frameArea() {
    map.fitBounds(L.geoJSON(state.data.area).getBounds(), padding());
  }

  function drawArea() {
    outline.clearLayers();
    L.geoJSON(state.data.area, { renderer: L.svg(), interactive: false, style: { color: "#3a3a3a", weight: 2, dashArray: "6 4", fill: false, className: "reach-area" } }).addTo(outline);
    outline.addTo(map);
    syncAttribution();
  }

  // Exactly one network credit while the tool is on: re-chosen on language and basemap
  // changes (Leaflet 1.9 redraws the control synchronously, so the DOM check is current).
  let shownAttribution = "";
  function syncAttribution() {
    const control = map.attributionControl;
    if (!control) return;
    if (shownAttribution) control.removeAttribution(shownAttribution);
    shownAttribution = "";
    if (!state.on || !state.data) return;
    const credited = Boolean(control.getContainer()?.querySelector(`a[href^="${OSM_COPYRIGHT}"]`));
    shownAttribution = MAP_ATTRIBUTION[lang()][credited ? "short" : "full"];
    control.addAttribution(shownAttribution);
  }
  let attributionQueued = false;
  map.on("layeradd layerremove", () => {
    if (!state.on || attributionQueued) return;
    attributionQueued = true;
    setTimeout(() => { attributionQueued = false; syncAttribution(); }, 0);
  });

  // Keep what was framed clear of the card: beside it on desktop, above it on phones.
  function padding() {
    const mapBox = map.getContainer().getBoundingClientRect();
    const box = panel.hidden || floating.minimised ? null : panel.getBoundingClientRect();
    const options = { maxZoom: 17, paddingTopLeft: [32, 90], paddingBottomRight: [32, 32] };
    if (window.innerWidth > 850) {
      // Clear the analysis panel on the right and the card on whichever side it sits.
      const side = document.getElementById("analysisPanel")?.getBoundingClientRect();
      let right = side?.width && side.left < mapBox.right ? mapBox.right - side.left + 16 : 32;
      let left = 32;
      if (box && box.left + box.width / 2 <= mapBox.left + mapBox.width / 2) left = box.right - mapBox.left + 16;
      else if (box) right = Math.max(right, mapBox.right - box.left + 16);
      options.paddingTopLeft = [left, 90];
      options.paddingBottomRight = [right, 32];
    } else {
      if (box) options.paddingBottomRight = [32, Math.max(32, mapBox.bottom - box.top + 16)];
      // Phones keep the legal credit near the top (css/app.css). Frame the result below
      // it; when that leaves under 96 px (short phones), at least keep the origin, which
      // is the centre of the framed circle, clear of it.
      const credit = map.attributionControl?.getContainer()?.getBoundingClientRect();
      if (credit?.height && credit.top < mapBox.top + mapBox.height / 2) {
        const below = Math.ceil(credit.bottom - mapBox.top);
        const floor = mapBox.height - options.paddingBottomRight[1];
        let top = below + 12;
        if (floor - top < 96) top = 2 * (below + 24) - floor;
        options.paddingTopLeft = [32, Math.max(90, Math.min(top, floor - 48))];
      }
    }
    return options;
  }

  function clearResult() {
    state.result = null;
    state.note = "";
    layers.clearLayers();
  }

  function setPoint(latlng) {
    state.point = { lat: latlng.lat, lon: latlng.lng };
    state.picking = false;
    map.getContainer().classList.remove("reach-picking");
    clearResult();
    if (!marker) {
      marker = L.marker(latlng, { draggable: true, zIndexOffset: 1200, title: "Punto de origen", icon: L.divIcon({ className: "reach-origin", iconSize: [18, 18], html: svg('<circle cx="9" cy="9" r="7" fill="#111" stroke="#fff" stroke-width="2"/>') }) });
      marker.on("dragend", () => setPoint(marker.getLatLng()));
    }
    marker.setLatLng(latlng).addTo(map);
    live.textContent = t().point(latlng.lat.toFixed(5), latlng.lng.toFixed(5));
    render();
  }

  function setPicking(on) {
    state.picking = on;
    map.getContainer().classList.toggle("reach-picking", on);
    // On a phone the card would cover the map being picked.
    if (!isDesktop()) floating.setMinimised(on);
    render();
  }

  // While waiting for the origin, a map click chooses it and nothing else. Taken in
  // the capture phase on the map container, so no Lens, layer or area handler sees it.
  // A drag still pans the map, and the map's own controls keep working.
  let downAt = null;
  const container = map.getContainer();
  container.addEventListener("pointerdown", (event) => { downAt = [event.clientX, event.clientY]; }, true);
  container.addEventListener("click", (event) => {
    if (!state.on || !state.picking || event.target.closest(".leaflet-control")) return;
    if (downAt && Math.hypot(event.clientX - downAt[0], event.clientY - downAt[1]) > 5) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if (!isDesktop()) floating.setMinimised(false);
    setPoint(map.mouseEventToLatLng(event));
  }, true);

  function setDistance(value) {
    state.distance = Number(value);
    clearResult();
    render();
  }

  function compute() {
    if (state.status !== "READY" || !state.point) return null;
    layers.clearLayers();
    const started = performance.now();
    const result = reachFrom(state.data, state.point.lon, state.point.lat, state.distance);
    state.timings.compute_ms = Math.round((performance.now() - started) * 10) / 10;
    state.result = result;
    state.note = "";
    if (result.status === STATUS.OK) draw(result);
    render();
    live.textContent = result.status === STATUS.OK ? t().counts(result.summary) : t().abstain[result.status];
    return result;
  }

  function draw(result) {
    const toLatLng = (x, y) => { const [lon, lat] = fromUtm30(x, y); return [lat, lon]; };
    const origin = [result.query.lat, result.query.lon];
    const circle = L.circle(origin, { renderer: L.svg(), radius: result.query.max_m, color: "#444", weight: 1.5, dashArray: "4 6", fill: false, interactive: false, className: "reach-circle" });
    const renderer = L.canvas({ padding: 0.3 });
    const lines = result.pieces.map(([x1, y1, x2, y2]) => [toLatLng(x1, y1), toLatLng(x2, y2)]);
    layers.addLayer(circle);
    layers.addLayer(L.polyline(lines, { renderer, color: REACH_COLOUR, weight: 4, opacity: 0.85, interactive: false }));
    layers.addLayer(L.polyline([origin, toLatLng(result.snap.x, result.snap.y)], { color: "#111", weight: 2, dashArray: "2 4", interactive: false }));
    for (const f of result.facilities) {
      if (f.class === FACILITY_CLASS.OUTSIDE) continue;
      const label = t().mapFacility(f.title, t().cls[f.class]);
      layers.addLayer(L.marker(toLatLng(f.x, f.y), { title: label, alt: label, keyboard: false, icon: L.divIcon({ className: `reach-facility reach-${f.class}`, iconSize: [18, 18], html: GLYPH[f.class] }) }));
    }
    layers.addTo(map);
    map.fitBounds(circle.getBounds(), padding());
  }

  async function exportDossier() {
    const result = state.result;
    if (!local || !result || result.status !== STATUS.OK) return null;
    const commit = getDeploymentCommit ? await getDeploymentCommit() : null;
    const dossier = buildReachDossier({
      result, graph: state.data.graph, fingerprints: state.data.fingerprints, sources: state.data.sources,
      exportedAt: new Date().toISOString(), url: window.location.href, deploymentCommit: commit,
    });
    const check = verifyReachDossier(dossier, state.data);
    const name = `network-reach-${dossier.area_id.split(":")[1]}-${dossier.query.max_m}m.json`;
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(dossier, null, 2)}\n`], { type: "application/json" }));
    const anchor = el("a", { href: url, download: name });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    window.__NETWORK_REACH_LAST_DOSSIER__ = dossier;
    state.note = t().exported(check.ok);
    render();
    return dossier;
  }

  function resultNodes(result) {
    const c = t();
    if (result.status !== STATUS.OK) return [el("p", { class: "net-ev-abstain", role: "status", "data-reason": result.status, text: c.abstain[result.status] })];
    const s = result.summary;
    const shown = result.facilities.filter((f) => f.class !== FACILITY_CLASS.OUTSIDE);
    const list = el("ul", { class: "net-ev-rows reach-list" });
    for (const f of shown) {
      const network = !f.evaluable ? c.noMeasure : f.network_m === null ? c.beyond : `${Math.round(f.network_m)} m`;
      list.append(el("li", { class: "net-ev-row", "data-class": f.class }, [
        el("span", { class: "net-ev-glyph", html: GLYPH[f.class] }),
        el("span", { class: "net-ev-row-label" }, [el("span", { text: c.row(f, network) }), el("span", { class: "net-ev-muted reach-cls", text: ` · ${c.cls[f.class]}` })]),
      ]));
    }
    return [
      el("div", { class: "reach-figures" }, [
        el("p", { class: "net-ev-subtitle", text: c.reached }),
        el("p", { class: "reach-length", text: c.reachedValue(fmt(s.reached_length_m / 1000, 2), fmt(s.reached_share_of_circle_pct ?? 0), fmt(s.network_length_in_circle_m / 1000, 2)) }),
        el("p", { class: "net-ev-muted", text: c.snapped(fmt(s.snap_offset_m)) }),
        el("p", { class: "net-ev-subtitle", text: c.facilities }),
        el("p", { class: "reach-counts", text: c.counts(s) }),
        shown.length ? list : el("p", { class: "net-ev-muted", text: c.none }),
      ]),
      el("div", { class: "reach-caveats", role: "note" }, [
        el("p", { class: "net-ev-subtitle", text: c.caveatsTitle }),
        el("ul", { class: "net-ev-method" }, c.caveats(String(state.data.graph.osm.state_date).slice(0, 10)).map((text) => el("li", { text }))),
      ]),
      el("details", { class: "net-ev-details", "data-part": "legend" }, [
        el("summary", { text: c.legend }),
        el("ul", { class: "net-ev-method" }, [c.legendReach, c.legendCircle, c.legendArea].map((text) => el("li", { text }))),
        el("p", { class: "net-ev-muted", text: c.noPolygon }),
      ]),
      local
        ? el("div", { class: "net-ev-actions" }, [
          el("button", { type: "button", id: "reachExport", class: "net-ev-export", text: c.export, onclick: exportDossier }),
          el("p", { class: "net-ev-export-note", role: "status", text: state.note }),
        ])
        : el("p", { class: "net-ev-muted reach-export-off", "data-export": "disabled", text: c.exportOff }),
    ];
  }

  function body() {
    const c = t();
    if (state.status === "LOADING") return [el("p", { class: "net-ev-muted", role: "status", text: c.loading })];
    if (state.status !== "READY") return [el("p", { class: "net-ev-abstain", role: "status", "data-reason": state.status, text: c.abstain[state.status] || c.abstain.INVALID })];
    const point = state.point;
    const outside = point && !covers(state.data.area.geometry, point.lon, point.lat);
    const presets = el("div", { class: "reach-presets" }, PRESETS.map((m) => el("button", { type: "button", id: `reachPreset${m}`, class: "reach-chip", "aria-pressed": state.distance === m ? "true" : "false", text: c.metres(m), onclick: () => setDistance(m) })));
    return [
      el("p", { class: "net-ev-muted", text: c.intro }),
      el("p", { class: "net-ev-subtitle", text: c.step1 }),
      el("div", { class: "reach-buttons" }, [
        el("button", { type: "button", id: "reachPick", class: "reach-chip", "aria-pressed": state.picking ? "true" : "false", text: state.picking ? c.picking : c.pick, onclick: () => setPicking(!state.picking) }),
        el("button", { type: "button", id: "reachCentre", class: "reach-chip", text: c.centre, onclick: () => setPoint(map.getCenter()) }),
      ]),
      el("p", { class: "net-ev-muted reach-point", text: point ? c.point(point.lat.toFixed(5), point.lon.toFixed(5)) : c.noPoint }),
      outside ? el("p", { class: "net-ev-abstain", role: "status", "data-reason": "OUTSIDE_AREA", text: c.abstain.OUTSIDE_AREA }) : null,
      el("label", { class: "net-ev-subtitle", for: "reachDistance", text: c.step2 }),
      el("div", { class: "reach-distance" }, [
        el("input", { id: "reachDistance", type: "range", min: REACH_MIN_M, max: REACH_MAX_M, step: REACH_STEP_M, value: state.distance, "aria-valuetext": c.metres(state.distance), onchange: (event) => setDistance(event.target.value) }),
        el("output", { for: "reachDistance", text: c.metres(state.distance) }),
      ]),
      presets,
      el("button", { type: "button", id: "reachCompute", class: "net-ev-export reach-compute", text: c.step3, disabled: !point || outside, onclick: compute }),
      ...(state.result ? resultNodes(state.result) : []),
      el("details", { class: "net-ev-details", "data-part": "method" }, [
        el("summary", { text: c.method }),
        el("ul", { class: "net-ev-method" }, [...c.methodItems(state.data.graph, state.data.sources), c.publication(mode)].map((text) => el("li", { text }))),
      ]),
      state.data.downloads ? el("details", { class: "net-ev-details", "data-part": "data" }, [
        el("summary", { text: c.data }),
        el("ul", { class: "net-ev-method reach-links" }, [
          ["graph", state.data.downloads.graph], ["licence", state.data.downloads.network_licence], ["readme", state.data.downloads.network_readme],
          ["facilities", state.data.downloads.facilities], ["municipalReadme", state.data.downloads.municipal_readme], ["checksums", state.data.downloads.checksums],
        ].filter(([, href]) => href).map(([key, href]) => el("li", {}, [el("a", { href, "data-link": key, target: "_blank", rel: "noopener", text: c.links[key] })]))),
      ]) : null,
    ];
  }

  function render() {
    const c = t();
    railText.textContent = c.rail;
    railNote.textContent = c.railNote(mode);
    panel.hidden = !state.on;
    if (!state.on) return;
    const focusId = panel.contains(document.activeElement) ? document.activeElement.id : "";
    panel.replaceChildren(floating.head({ titleId: "reachTitle", title: c.title, summary: `${state.data?.name || ""} · ${c.metres(state.distance)}`, onClose: () => setOn(false) }), ...body().filter(Boolean));
    floating.apply();
    if (focusId) panel.querySelector(`#${CSS.escape(focusId)}`)?.focus({ preventScroll: true });
  }

  function setOn(on) {
    state.on = on;
    railInput.checked = on;
    if (on) {
      onActivate?.();
      if (!state.data) { load(); return; }
      drawArea();
      if (marker && state.point) marker.addTo(map);
      if (state.result?.status === STATUS.OK) draw(state.result);
    } else {
      state.picking = false;
      map.getContainer().classList.remove("reach-picking");
      layers.clearLayers();
      layers.remove();
      outline.remove();
      marker?.remove();
      syncAttribution();
    }
    render();
  }

  railInput.addEventListener("change", () => setOn(railInput.checked));
  // The two research cards share a corner: opening Network Evidence closes this one.
  document.getElementById("netEvToggle")?.addEventListener("change", (event) => { if (event.target.checked && state.on) setOn(false); });
  new MutationObserver(() => { if (state.on && state.result?.status === STATUS.OK) { layers.clearLayers(); draw(state.result); } syncAttribution(); render(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  render();

  return {
    setOn,
    setPoint: (lat, lon) => setPoint(L.latLng(lat, lon)),
    setDistance,
    compute,
    exportDossier,
    snapshot: () => ({
      mode, on: state.on, status: state.status, point: state.point, distance: state.distance, picking: state.picking,
      minimised: floating.minimised, timings: { ...state.timings },
      result: state.result ? { status: state.result.status, summary: state.result.summary || null, facilities: state.result.facilities?.map(({ id, class: cls, straight_m, network_m }) => ({ id, class: cls, straight_m, network_m })) || [], pieces: state.result.pieces?.length || 0 } : null,
    }),
  };
}
