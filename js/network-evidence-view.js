// Network Evidence Level 1 — browser view (DOM + Leaflet). Loaded by js/app.js
// ONLY when the staging flag is on (loopback / private-LAN host AND
// ?networkEvidence=1). Every number it shows comes from js/network-evidence.js
// reading the artifact; this file only renders and wires controls.
import {
  aggregateFromArtifact, buildAggregateDossier, buildNetworkDossier, compareAggregates, describePortal, dossierFileName, gapShareClass,
  MUNICIPAL_THRESHOLD_M, portalsInClass, validateSummary,
  summarize, THRESHOLDS_M, validateArtifact, readNetworkEvidence, verifyAggregateDossier,
} from "./network-evidence.js?v=20261130-ne-command-v1";

// Positions in `publicLimits`, so a command answer can quote the card's own sentences.
const LIMIT = Object.freeze({ UNIT_AND_DESTINATIONS: 0, NETWORK: 1, ROBUST: 2, BARRIER_CAUSE: 4, CONTRAST_BARRIOS: 5 });
const MANIFEST_URL = "data/network/manifest.json";
// Publishable aggregate statistics (no per-record values); used when the local
// per-portal artifact is absent, which is always the case outside a local build.
const SUMMARY_URL = "data/network/summary_1b.json";
// Official barrio geometry already committed and used by Lens.
const GEOGRAPHY_URL = "data/geography/madrid_admin.geojson";
// Thematic fill for the gap share (sequential, no good/bad colour convention).
const AREA_FILL = Object.freeze({ LOW: "#f1dcae", MID: "#dea24a", HIGH: "#9b5b14" });
// Short on-map credit (OSMF attribution guideline: "OpenStreetMap" linked to the
// copyright page, near the map). The full credit, incl. the municipal CC BY 4.0
// sources, sits in the card and in every export.
const MAP_ATTRIBUTION = 'Red peatonal: <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> (ODbL)';

const COPY = {
  es: {
    railLabel: "Evidencia de red · brecha de proximidad (piloto)",
    railNote: "experimental · solo local",
    railNotePublic: "5 barrios de contraste · cifras agregadas",
    publicIntro: "Discrepancia modelizada entre la proximidad en línea recta y por red peatonal (OpenStreetMap) a instalaciones deportivas básicas, en 5 barrios de contraste. Cuenta portales, no residentes: no es un porcentaje de personas sin acceso ni un déficit físico demostrado.",
    publicRoadArchive: "Extracto viario OSM",
    publicBarrierArchive: "Extracto de barreras OSM",
    notEvaluated: "no evaluado (sin datos de red)",
    notEvaluatedLegend: "Barrio no evaluado: sin cálculo, no significa «sin brecha»",
    areaTooltip: (r, t, p) => `${r.area.name} (${r.area.code}): ${r.gap} de ${r.within_by_straight_line} portales dentro en recta no lo están por red a ${t} m (${p} %)`,
    mapLegend: "Leyenda del mapa",
    legendLow: "Brecha < 20 % de los portales dentro en recta",
    legendMid: "Brecha 20–30 %",
    legendHigh: "Brecha ≥ 30 %",
    legendNote: "Clases redondas fijas para lectura visual; el valor exacto y su denominador están en la tarjeta. Contorno discontinuo: red con aceras mapeadas (†). No es un ranking de accesibilidad.",
    publicLimits: [
      "Unidad: portal oficial (callejero 213605), no residentes. Destinos: IDB (registro 200215) en su coordenada publicada, no en su entrada real.",
      "Red: OpenStreetMap a 2026-11-16, ejes de calle y vías peatonales; distancia modelizada, no tiempo de viaje ni ruta verificada.",
      "«Robusta» = estable entre variantes del modelo; no es exactitud empírica. No hubo trabajo de campo.",
      "Revisión visual en ortofoto PNOA de una muestra de 29 casos: no valida accesos, puertas ni horarios.",
      "Los indicios de barrera no se publican: la intersección con vías, vallas o ferrocarril no demuestra causa.",
      "5 barrios elegidos por contraste con una regla prerregistrada; no representan Madrid.",
      "Desviación de método en 1B: robustez con un conjunto común de variantes en todos los barrios.",
      "500 m coincide con el umbral del indicador municipal I.Gn.2.1.2, pero esto no es ese indicador.",
    ],
    title: "Brecha de proximidad",
    close: "Cerrar evidencia de red",
    minimise: "Minimizar panel",
    restore: "Restaurar panel",
    move: "Mover panel: arrastra o usa las flechas",
    resetPos: "Restablecer posición del panel",
    area: "Ámbito",
    frame: "Encuadrar",
    category: "Equipamiento",
    threshold: "Umbral",
    loading: "Cargando artefacto local…",
    fixture: "FIXTURE SINTÉTICO de prueba: estas cifras no son datos.",
    abstain: {
      NO_MANIFEST: "No hay manifiesto de evidencia de red en este despliegue.",
      NOT_BUILT: "El artefacto de este ámbito es solo local y no está disponible aquí. Constrúyelo con scripts/build_network_evidence.py.",
      FINGERPRINT: "La huella del artefacto local no coincide con el manifiesto: no se muestran cifras.",
      INVALID: "El artefacto no supera la validación de consistencia: no se muestran cifras.",
    },
    evaluable: (e, t) => `${e} portales evaluables de ${t}`,
    rows: {
      IN_BOTH: "Dentro por recta y por red",
      GAP: "Brecha: dentro en línea recta, fuera por red",
      OUTSIDE: "Fuera en línea recta",
      NOT_EVALUABLE: "No evaluables (sin conexión válida a la red)",
    },
    gapShare: (gap, inside, p) => `${gap} de ${inside} portales dentro en línea recta (${p} %) no lo están por la red modelizada.`,
    robustLine: (r, s) => `Brecha robusta entre variantes: ${r} · sensible: ${s}`,
    robustNote: "Robusta = misma clase en todas las variantes válidas de la red. No equivale a exactitud empírica.",
    notEvaluableNote: "No evaluable no significa falta de acceso: el modelo no puede medirlo.",
    municipal: "500 m coincide con el umbral del indicador municipal I.Gn.2.1.2 para equipamientos deportivos de uso público, pero esto no es ese indicador: cuenta portales (no residentes), solo IDB y añade la distancia por red.",
    sensitivityThreshold: (t) => `${t} m es un umbral de sensibilidad del piloto, no un estándar municipal.`,
    fitness: "Aptitud de la red",
    fitnessLine: (f) => `${f.A1_snapped_pct} % de portales ajustados a ≤30 m · ${f.A3_unmeasured_pct} % sin medir · ${f.largest_component_share_pct ?? "—"} % de nodos en el componente principal`,
    fitnessStrict: (p) => `Con solo vías peatonales etiquetadas sería medible el ${p} % de los portales: la red usa ejes de calle, no un inventario de aceras.`,
    inspector: "Portal seleccionado",
    inspectorEmpty: "Selecciona un portal en el mapa o en la lista de brechas.",
    straight: "Línea recta",
    network: "Por red modelizada",
    nearest: "IDB más cercana",
    sameFacility: "misma IDB por ambos métodos",
    otherFacility: "la IDB más cercana cambia según el método",
    excess: (m) => `+${m} m sobre la línea recta`,
    stateNot: { NOT_SNAPPED: "Sin tramo de red a ≤30 m: no evaluable.", UNREACHABLE: "Ajustado a la red, pero sin ruta a ninguna IDB en el componente principal: no evaluable." },
    hints: "Indicios",
    hintKind: (h) => `Indicio: la línea recta cruza ${({
      CROSSES_EXCLUDED_ROAD_AT_GRADE: "a nivel una vía de alta capacidad excluida de la red peatonal",
      CROSSES_RAILWAY_AT_GRADE: "a nivel una vía de ferrocarril",
      CROSSES_WATERWAY: "un cauce (río o canal)",
      CROSSES_FENCE_OR_WALL: "una valla o muro mapeado (indicio inespecífico: aparece también donde no hay brecha)",
    })[h.kind] || "un elemento mapeado"} (${h.highway}${h.label ? ` · ${h.label}` : ""}).`,
    aggregateNote: "Vista agregada: cifras por barrio sin detalle por portal (el detalle no se publica). Mismo cálculo, mismas reglas.",
    verdict: { FIT_WITH_CAVEATS: "apta con reservas", NOT_FIT: "no apta" },
    roleReference: "referencia (piloto)",
    roleContrast: "contraste (regla prerregistrada)",
    compare: "Comparar barrios (mismo umbral)",
    compareCaption: (t) => `${t} m · misma categoría IDB, mismo estado OSM (2026-11-16) y mismas reglas`,
    compareCols: ["Barrio", "Brecha / dentro en recta", "Sensibles", "No evaluables", "Aptitud de red"],
    notComparable: (why) => `No comparable: ${why}`,
    reason: { CATEGORY_DIFFERS: "categoría distinta", OSM_STATE_DIFFERS: "estado OSM distinto", NETWORK_NOT_FIT: "red no apta" },
    representationNote: "† Aceras mapeadas como vías propias: la red pasa por aceras y cruces, no solo por ejes de calle. Mismo filtro, distinta geometría disponible; compara con cautela.",
    compareNote: "Describe discrepancias modelizadas entre barrios elegidos por contraste; no es un ranking de accesibilidad ni una muestra de Madrid.",
    hintNone: "Sin indicio de barrera en los atributos disponibles (el extracto no contiene ferrocarril, ríos, vallas ni recintos).",
    hintSensitive: { STEPS: "cambia si se excluyen escaleras", ACCESS_RESTRICTIONS: "cambia si se ignoran las restricciones de acceso", SNAPPING_TOLERANCE: "cambia con un ajuste a la red de 50 m", FACILITY_CATCHMENT: "cambia con un entorno de IDB de 500 m", OTHER: "cambia en otra variante" },
    hintCaveat: "Un indicio es una hipótesis comprobable, no la causa de la discrepancia.",
    classLabel: { IN_BOTH: "Dentro por ambos", GAP: "Brecha", OUTSIDE: "Fuera", NOT_EVALUABLE: "No evaluable" },
    robustLabel: { ROBUST: "robusta", SENSITIVE: "sensible", NOT_EVALUABLE: "—" },
    gapList: (n) => `Portales con brecha (${n})`,
    method: "Método, fuentes y límites",
    methodItems: (a) => [
      `Orígenes: ${a.ledger.origins_total} portales oficiales (callejero 213605, CC BY 4.0). Unidad: portal, no residentes.`,
      `Destinos: ${a.category.access_points ?? a.facilities.length} puntos de acceso IDB (registro 200215, CC BY 4.0; ${a.category.records_in_catchment ?? "—"} filas del registro; una fila es un registro de instalación, no una subinstalación). Coordenada publicada, no entrada verificada.`,
      `Red: OpenStreetMap (ODbL), estado ${a.network.timestamp_osm_base}, archivo ${a.network.archive_doi}. Ejes de calle + vías peatonales; ajuste a la red ≤30 m.`,
      "Línea recta: distancia plana EPSG:25830 al punto de acceso más cercano. Red: camino mínimo modelizado + conectores de ajuste. No es tiempo de viaje.",
      "Umbrales inclusivos (≤). Variantes de robustez: sin escaleras, acceso permisivo, ajuste 50 m, entorno IDB 500 m.",
      "No mide: tiempo, comodidad, pendiente, movilidad reducida, horarios ni entradas reales.",
      "Validación: corrección computacional probada; validación topológica parcial; adecuación metodológica MODIFY (piloto); datos OSM sin auditar fuera de este ámbito; publicación BLOQUEADA (solo local).",
    ],
    attribution: "Red peatonal © OpenStreetMap contributors (ODbL) · Portales e IDB © Ayuntamiento de Madrid (CC BY 4.0)",
    exportBtn: "Exportar evidencia (JSON)",
    exported: "Evidencia exportada.",
    exportFailed: "No se pudo exportar.",
    portalAria: (p) => `${p.address}: ${p.cls}`,
  },
  en: {
    railLabel: "Network evidence · proximity gap (pilot)",
    railNote: "experimental · local only",
    railNotePublic: "5 contrast barrios · aggregate figures",
    publicIntro: "Modelled discrepancy between straight-line and walking-network (OpenStreetMap) proximity to basic sports facilities, in 5 contrast barrios. It counts portals, not residents: it is not a share of people without access nor a proven physical deficit.",
    publicRoadArchive: "OSM road-network extract",
    publicBarrierArchive: "OSM barrier extract",
    notEvaluated: "not evaluated (no network data)",
    notEvaluatedLegend: "Barrio not evaluated: no computation, it does not mean \"no gap\"",
    areaTooltip: (r, t, p) => `${r.area.name} (${r.area.code}): ${r.gap} of ${r.within_by_straight_line} portals within by straight line are not within by network at ${t} m (${p}%)`,
    mapLegend: "Map legend",
    legendLow: "Gap < 20% of straight-line-inside portals",
    legendMid: "Gap 20–30%",
    legendHigh: "Gap ≥ 30%",
    legendNote: "Fixed round classes for visual reading; the exact value and its denominator are on the card. Dashed outline: network with mapped pavements (†). Not an accessibility ranking.",
    publicLimits: [
      "Unit: official address portal (callejero 213605), not residents. Destinations: IDB (register 200215) at their published coordinate, not their real entrance.",
      "Network: OpenStreetMap as of 2026-11-16, street centrelines and pedestrian ways; modelled distance, not travel time nor a verified route.",
      "\"Robust\" = stable across model variants; not empirical accuracy. No field work.",
      "Visual PNOA orthophoto review of a 29-case sample: it does not validate entrances, gates or opening hours.",
      "Barrier hints are not published: crossing a road, fence or railway does not prove cause.",
      "5 barrios chosen as contrasts by a pre-registered rule; they do not represent Madrid.",
      "Fase 1B method deviation: robustness uses one common variant set in every barrio.",
      "500 m equals the threshold of municipal indicator I.Gn.2.1.2, but this is not that indicator.",
    ],
    title: "Proximity gap",
    close: "Close network evidence",
    minimise: "Minimise panel",
    restore: "Restore panel",
    move: "Move panel: drag or use the arrow keys",
    resetPos: "Reset panel position",
    area: "Area",
    frame: "Frame",
    category: "Facility",
    threshold: "Threshold",
    loading: "Loading local artifact…",
    fixture: "SYNTHETIC TEST FIXTURE: these figures are not data.",
    abstain: {
      NO_MANIFEST: "No network-evidence manifest in this deployment.",
      NOT_BUILT: "This area's artifact is local-only and not available here. Build it with scripts/build_network_evidence.py.",
      FINGERPRINT: "The local artifact's fingerprint does not match the manifest: no figures shown.",
      INVALID: "The artifact fails the consistency checks: no figures shown.",
    },
    evaluable: (e, t) => `${e} evaluable portals of ${t}`,
    rows: {
      IN_BOTH: "Within by straight line and by network",
      GAP: "Gap: within by straight line, not by network",
      OUTSIDE: "Outside by straight line",
      NOT_EVALUABLE: "Not evaluable (no valid network connection)",
    },
    gapShare: (gap, inside, p) => `${gap} of ${inside} portals within by straight line (${p}%) are not within by the modelled network.`,
    robustLine: (r, s) => `Gap robust across variants: ${r} · sensitive: ${s}`,
    robustNote: "Robust = same class in every valid network variant. It is not empirical accuracy.",
    notEvaluableNote: "Not evaluable does not mean no access: the model cannot measure it.",
    municipal: "500 m equals the threshold of municipal indicator I.Gn.2.1.2 for public-use sports facilities, but this is not that indicator: it counts portals (not residents), IDB only, and adds network distance.",
    sensitivityThreshold: (t) => `${t} m is a sensitivity threshold of the pilot, not a municipal standard.`,
    fitness: "Network fitness",
    fitnessLine: (f) => `${f.A1_snapped_pct}% of portals snapped within 30 m · ${f.A3_unmeasured_pct}% unmeasured · ${f.largest_component_share_pct ?? "—"}% of nodes in the main component`,
    fitnessStrict: (p) => `With tagged pedestrian ways only, ${p}% of portals would be measurable: the network uses street centrelines, not a sidewalk inventory.`,
    inspector: "Selected portal",
    inspectorEmpty: "Select a portal on the map or in the gap list.",
    straight: "Straight line",
    network: "Modelled network",
    nearest: "Nearest IDB",
    sameFacility: "same IDB by both methods",
    otherFacility: "the nearest IDB changes with the method",
    excess: (m) => `+${m} m over the straight line`,
    stateNot: { NOT_SNAPPED: "No network segment within 30 m: not evaluable.", UNREACHABLE: "Snapped, but no path to any IDB on the main component: not evaluable." },
    hints: "Hints",
    hintKind: (h) => `Hint: the straight line crosses ${({
      CROSSES_EXCLUDED_ROAD_AT_GRADE: "an at-grade high-capacity road excluded from the walking network",
      CROSSES_RAILWAY_AT_GRADE: "an at-grade railway",
      CROSSES_WATERWAY: "a river or canal",
      CROSSES_FENCE_OR_WALL: "a mapped fence or wall (non-specific hint: it also appears where there is no gap)",
    })[h.kind] || "a mapped feature"} (${h.highway}${h.label ? ` · ${h.label}` : ""}).`,
    aggregateNote: "Aggregate view: figures per barrio without per-portal detail (the detail is not published). Same computation, same rules.",
    verdict: { FIT_WITH_CAVEATS: "fit with caveats", NOT_FIT: "not fit" },
    roleReference: "reference (pilot)",
    roleContrast: "contrast (pre-registered rule)",
    compare: "Compare barrios (same threshold)",
    compareCaption: (t) => `${t} m · same IDB category, same OSM state (2026-11-16) and same rules`,
    compareCols: ["Barrio", "Gap / within by straight line", "Sensitive", "Not evaluable", "Network fitness"],
    notComparable: (why) => `Not comparable: ${why}`,
    reason: { CATEGORY_DIFFERS: "different category", OSM_STATE_DIFFERS: "different OSM state", NETWORK_NOT_FIT: "network not fit" },
    representationNote: "† Pavements mapped as their own ways: the network runs on pavements and crossings, not only street centrelines. Same filter, different available geometry; compare with care.",
    compareNote: "Describes modelled discrepancies between barrios chosen for contrast; it is not an accessibility ranking nor a sample of Madrid.",
    hintNone: "No barrier hint in the available attributes (the extract holds no railways, rivers, fences or enclosures).",
    hintSensitive: { STEPS: "changes if steps are excluded", ACCESS_RESTRICTIONS: "changes if access restrictions are ignored", SNAPPING_TOLERANCE: "changes with a 50 m snapping tolerance", FACILITY_CATCHMENT: "changes with a 500 m IDB catchment", OTHER: "changes in another variant" },
    hintCaveat: "A hint is a testable hypothesis, not the cause of the discrepancy.",
    classLabel: { IN_BOTH: "Within both", GAP: "Gap", OUTSIDE: "Outside", NOT_EVALUABLE: "Not evaluable" },
    robustLabel: { ROBUST: "robust", SENSITIVE: "sensitive", NOT_EVALUABLE: "—" },
    gapList: (n) => `Portals with a gap (${n})`,
    method: "Method, sources and limits",
    methodItems: (a) => [
      `Origins: ${a.ledger.origins_total} official address portals (callejero 213605, CC BY 4.0). Unit: portal, not residents.`,
      `Destinations: ${a.category.access_points ?? a.facilities.length} IDB access points (register 200215, CC BY 4.0; ${a.category.records_in_catchment ?? "—"} register rows; a row is an installation record, not a sub-installation). Published coordinate, not a verified entrance.`,
      `Network: OpenStreetMap (ODbL), state ${a.network.timestamp_osm_base}, archive ${a.network.archive_doi}. Street centrelines + pedestrian ways; snapping ≤30 m.`,
      "Straight line: planar EPSG:25830 distance to the nearest access point. Network: modelled shortest path + snap connectors. Not travel time.",
      "Inclusive thresholds (≤). Robustness variants: no steps, permissive access, 50 m snapping, 500 m IDB catchment.",
      "Does not measure: time, comfort, slope, reduced mobility, opening hours or real entrances.",
      "Validation: computational correctness tested; topological validation partial; methodological adequacy MODIFY (pilot); OSM data unaudited outside this area; publication BLOCKED (local only).",
    ],
    attribution: "Walking network © OpenStreetMap contributors (ODbL) · Portals and IDB © Ayuntamiento de Madrid (CC BY 4.0)",
    exportBtn: "Export evidence (JSON)",
    exported: "Evidence exported.",
    exportFailed: "Export failed.",
    portalAria: (p) => `${p.address}: ${p.cls}`,
  },
};

// Map encoding: class by SIZE + FILL + SHAPE, robustness by a DASHED outline,
// so no category depends on colour alone.
const STYLE = {
  IN_BOTH: { radius: 3, color: "#ffffff", weight: 1, fillColor: "#2f6f8f", fillOpacity: 0.9 },
  GAP: { radius: 6, color: "#1b1b1b", weight: 2, fillColor: "#e07a1f", fillOpacity: 0.95 },
  OUTSIDE: { radius: 3.5, color: "#5b6878", weight: 1.5, fillColor: "#5b6878", fillOpacity: 0 },
};
const GLYPH = {
  IN_BOTH: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.5" fill="#2f6f8f" stroke="#fff"/></svg>',
  GAP: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="#e07a1f" stroke="#1b1b1b" stroke-width="2"/></svg>',
  OUTSIDE: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4" fill="none" stroke="#5b6878" stroke-width="1.5"/></svg>',
  NOT_EVALUABLE: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="#5b6878" stroke-width="2"/></svg>',
  SENSITIVE: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="#e07a1f" fill-opacity=".35" stroke="#1b1b1b" stroke-width="2" stroke-dasharray="3 2"/></svg>',
};
// Panel chrome icons (stroke inherits the button colour).
const icon = (path) => `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
const ICON = {
  move: icon("M7 5h.01M13 5h.01M7 10h.01M13 10h.01M7 15h.01M13 15h.01"),
  reset: icon("M4.5 8a6 6 0 1 1 .3 4.8M4 4v4.5h4.5"),
  minimise: icon("M5 10h10"),
  restore: icon("M5 10h10M10 5v10"),
  close: icon("M5 5l10 10M15 5L5 15"),
};
// Presentation only (where the panel sits, whether it is minimised): kept for the
// browser session, never in a link or export, and never touches the analysis.
const PANEL_UI_KEY = "lens.netEvPanel.v1";
const KEY_STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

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

const fmt = (value, lang) => (value === null || value === undefined ? "—" : Number(value).toLocaleString(lang === "es" ? "es-ES" : "en-GB", { maximumFractionDigits: 1 }));

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function mountNetworkEvidence({ map, L, getDeploymentCommit, mode = "local", clampPosition, isDesktop }) {
  // mode "public": aggregate-only release — never requests per-portal data.
  const state = {
    on: false, threshold: MUNICIPAL_THRESHOLD_M, artifact: null, manifest: null, entry: null, sha: null, selected: null, status: null, layers: null, highlight: null,
    areaId: null, loaded: {}, compare: null, compareOpen: false, summary: undefined, aggregate: null,
    summarySha: null, summaryError: null, barrios: undefined, areaLayer: null, drawnAreas: null,
    dataFailed: false, compared: null,
  };
  const lang = () => (document.documentElement.lang || "es").slice(0, 2) === "en" ? "en" : "es";
  const t = () => COPY[lang()];

  // Rail entry inside the existing "Research evidence" group (bounded pilots).
  const researchContent = document.querySelector('[data-rail-group="research"] .rail-group-content');
  const railRow = el("div", { class: "layer research-layer net-ev-rail", "data-net-ev": "rail" });
  const railText = el("span", { id: "netEvRailLabel" });
  const railInput = el("input", { id: "netEvToggle", type: "checkbox", "aria-labelledby": "netEvRailLabel" });
  railRow.append(el("div", { class: "layer-left" }, [railText]), el("label", { class: "switch" }, [railInput, el("span")]));
  const railNote = el("p", { class: "rail-group-note net-ev-rail-note" });
  if (researchContent) researchContent.append(railRow, railNote);

  const panel = el("section", { id: "netEvPanel", class: "net-ev", hidden: true, "aria-labelledby": "netEvTitle" });
  document.body.append(panel);
  const live = el("p", { class: "sr-only", role: "status", "aria-live": "polite" });
  document.body.append(live);

  const ui = { minimised: false, pos: null, drag: null };
  try {
    const saved = JSON.parse(sessionStorage.getItem(PANEL_UI_KEY) || "null");
    ui.minimised = saved?.minimised === true;
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) ui.pos = { x: saved.x, y: saved.y };
  } catch (_) { /* storage is optional; the default placement applies */ }
  const saveUi = () => {
    try { sessionStorage.setItem(PANEL_UI_KEY, JSON.stringify({ minimised: ui.minimised, ...(ui.pos || {}) })); } catch (_) { /* optional */ }
  };

  // The default (bottom) placement sits above what it must not cover: the map credit
  // on desktop; on a phone, once minimised, the analysis sheet.
  function liftPx() {
    const blocker = isDesktop() ? map.getContainer().querySelector(".leaflet-control-attribution")
      : ui.minimised ? document.getElementById("analysisPanel") : null;
    const r = blocker?.getBoundingClientRect();
    if (!r?.height || r.top >= window.innerHeight || (isDesktop() && r.top < window.innerHeight / 2)) return 0;
    return Math.min(Math.ceil(window.innerHeight - r.top), Math.round(window.innerHeight * 0.65));
  }

  // A chosen position applies to the desktop layout only; it is clamped for display
  // but kept as the preference, so it comes back if the window grows again.
  function applyUi() {
    panel.dataset.mode = ui.minimised ? "minimised" : "expanded";
    const toggle = panel.querySelector("#netEvMinimise");
    if (toggle) {
      const label = ui.minimised ? t().restore : t().minimise;
      if (toggle.title !== label) {
        toggle.setAttribute("aria-label", label);
        toggle.title = label;
        toggle.innerHTML = ui.minimised ? ICON.restore : ICON.minimise;
      }
      toggle.setAttribute("aria-expanded", String(!ui.minimised));
    }
    const reset = panel.querySelector("#netEvResetPos");
    if (reset) reset.hidden = !(ui.pos && isDesktop());
    if (panel.hidden) return;
    panel.style.setProperty("--net-ev-lift", `${liftPx()}px`);
    if (ui.pos && isDesktop()) {
      panel.dataset.placed = "true";
      panel.style.left = `${ui.pos.x}px`;
      panel.style.top = `${ui.pos.y}px`;
      const fit = clampPosition(ui.pos, panel);
      panel.style.left = `${fit.x}px`;
      panel.style.top = `${fit.y}px`;
    } else {
      delete panel.dataset.placed;
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
    }
  }

  function toggleMinimised() {
    ui.minimised = !ui.minimised;
    saveUi();
    applyUi();
  }

  function resetPosition() {
    ui.pos = null;
    saveUi();
    applyUi();
    panel.querySelector("#netEvMinimise")?.focus({ preventScroll: true });
  }

  function moveByKey(event) {
    const step = KEY_STEP[event.key];
    if (!step || !isDesktop()) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const size = event.shiftKey ? 64 : 16;
    ui.pos = clampPosition({ x: rect.left + step[0] * size, y: rect.top + step[1] * size }, panel);
    saveUi();
    applyUi();
  }

  // Drag by the header (desktop only). The panel is outside the Leaflet container and
  // the pointer is captured on it, so the map never pans; the capture is on the panel
  // because the header is rebuilt by every render.
  panel.addEventListener("pointerdown", (event) => {
    if (!isDesktop() || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (!event.target.closest(".net-ev-head") || event.target.closest("button:not(.net-ev-move), input, select, textarea, a, label")) return;
    const rect = panel.getBoundingClientRect();
    ui.drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, from: ui.pos };
    panel.setPointerCapture(event.pointerId);
    panel.dataset.dragging = "true";
    event.preventDefault();
    event.target.closest(".net-ev-move")?.focus({ preventScroll: true });
  });
  panel.addEventListener("pointermove", (event) => {
    if (!ui.drag || event.pointerId !== ui.drag.id) return;
    ui.pos = clampPosition({ x: event.clientX - ui.drag.dx, y: event.clientY - ui.drag.dy }, panel);
    applyUi();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    panel.addEventListener(type, (event) => {
      const drag = ui.drag;
      if (!drag || event.pointerId !== drag.id) return;
      ui.drag = null;
      delete panel.dataset.dragging;
      if (type === "pointercancel") ui.pos = drag.from; else saveUi();
      applyUi();
    });
  }
  // Content that grows (comparison, method) or a resized window must not push it off screen.
  const resized = new ResizeObserver(() => { if (!ui.drag) applyUi(); });
  for (const node of [panel, document.getElementById("analysisPanel")]) if (node) resized.observe(node);
  window.addEventListener("resize", applyUi);

  function railCopy() {
    railText.textContent = t().railLabel;
    railNote.textContent = mode === "public" ? t().railNotePublic : t().railNote;
  }

  const coded = (code) => Object.assign(new Error(code), { code });

  // One area's artifact, fingerprint-checked against the manifest and validated.
  async function fetchArea(entry) {
    const response = await fetch(entry.artifact_path, { cache: "no-store" });
    if (!response.ok) throw coded("NOT_BUILT");
    const buffer = await response.arrayBuffer();
    const sha = await sha256Hex(buffer);
    if (sha !== entry.artifact_sha256) throw coded("FINGERPRINT");
    try {
      return { artifact: validateArtifact(JSON.parse(new TextDecoder().decode(buffer))), sha, entry };
    } catch (error) {
      console.error(error);
      throw coded("INVALID");
    }
  }

  async function loadManifest() {
    if (state.manifest) return;
    const response = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) throw coded("NO_MANIFEST");
    state.manifest = await response.json();
  }

  async function load(areaId = state.areaId) {
    state.status = "LOADING";
    render();
    try {
      await loadManifest();
      const entry = (areaId && state.manifest.areas.find((a) => a.id === areaId)) || state.manifest.areas[0];
      state.areaId = entry.id;
      state.entry = entry;
      state.selected = null;
      state.aggregate = null;
      try {
        if (mode === "public") throw coded("NOT_BUILT"); // the public release never asks for per-portal data
        if (!state.loaded[entry.id]) state.loaded[entry.id] = await fetchArea(entry);
      } catch (error) {
        // No per-portal artifact here (it is never deployed): fall back to the
        // publishable aggregate summary when it covers this area.
        const summary = error.code === "NOT_BUILT" ? await loadSummary() : null;
        const agg = summary && summary.areas.find((a) => a.area.id === entry.id);
        if (!agg) throw state.summaryError ? coded(state.summaryError) : error;
        state.artifact = null;
        state.aggregate = agg;
        state.status = "AGGREGATE";
        clearLayers();
        await drawAreas();
        render();
        frameArea();
        return;
      }
      state.artifact = state.loaded[entry.id].artifact;
      state.sha = state.loaded[entry.id].sha;
      state.status = "READY";
      drawLayers();
    } catch (error) {
      state.status = error.code || "INVALID";
      state.artifact = null;
      clearLayers();
    }
    render();
    if (state.status === "READY") frame();
  }

  function drawLayers() {
    clearLayers();
    const a = state.artifact;
    const key = String(state.threshold);
    const group = L.layerGroup();
    const renderer = L.canvas({ padding: 0.2 });
    const order = { OUTSIDE: 0, IN_BOTH: 1, NOT_EVALUABLE: 2, GAP: 3 };
    const portals = [...a.portals].sort((p, q) => order[p.classes[key]] - order[q.classes[key]]);
    state.drawnByClass = { IN_BOTH: 0, GAP: 0, OUTSIDE: 0, NOT_EVALUABLE: 0 };
    for (const p of portals) {
      const cls = p.classes[key];
      state.drawnByClass[cls] += 1;
      let marker;
      if (cls === "NOT_EVALUABLE") {
        marker = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: "net-ev-x", html: GLYPH.NOT_EVALUABLE, iconSize: [14, 14] }), keyboard: false });
      } else {
        const sensitive = p.robustness[key] === "SENSITIVE";
        const style = { ...STYLE[cls], renderer, dashArray: sensitive ? "3 2" : null };
        if (sensitive && cls === "GAP") style.fillOpacity = 0.35;
        marker = L.circleMarker([p.lat, p.lon], style);
      }
      marker.on("click", () => select(p.id));
      group.addLayer(marker);
    }
    for (const f of a.facilities) {
      const icon = L.divIcon({ className: "net-ev-fac", html: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2l6 11H2z" fill="${f.inside_area ? "#1b1b1b" : "none"}" stroke="#1b1b1b" stroke-width="1.6"/></svg>`, iconSize: [14, 14] });
      group.addLayer(L.marker([f.lat, f.lon], { icon, keyboard: false, title: f.title }));
    }
    group.addTo(map);
    state.layers = group;
    if (map.attributionControl) map.attributionControl.addAttribution(MAP_ATTRIBUTION);
    if (state.selected) highlight();
  }

  // Official barrio geometry (the same committed file Lens already uses).
  async function loadBarrios() {
    if (state.barrios !== undefined) return state.barrios;
    try {
      const response = await fetch(GEOGRAPHY_URL);
      const geo = response.ok ? await response.json() : null;
      state.barrios = geo ? geo.features.filter((f) => f.properties.geography_level === "barrio") : null;
    } catch (_) {
      state.barrios = null;
    }
    return state.barrios;
  }

  // Thematic layer: the studied barrios filled by their gap share at the current
  // threshold (fixed round classes, value always shown); every other barrio is
  // outlined as NOT EVALUATED — never as "no gap".
  async function drawAreas() {
    const barrios = await loadBarrios();
    if (state.areaLayer) { map.removeLayer(state.areaLayer); state.areaLayer = null; }
    if (!barrios || !state.summary) return;
    const c = t();
    const rows = Object.fromEntries(compareAggregates(state.summary.areas, state.threshold).map((r) => [r.area.id, r]));
    state.drawnAreas = { studied: 0, not_evaluated: 0, classes: {} };
    const layer = L.geoJSON({ type: "FeatureCollection", features: barrios }, {
      renderer: L.svg(),
      style: (feature) => {
        const id = `BARRIO:${feature.properties.official_id}`;
        const row = rows[id];
        if (!row) return { color: "#6b7785", weight: 0.8, dashArray: "2 4", fill: true, fillOpacity: 0, opacity: 0.7, className: "net-ev-barrio-ne" };
        const cls = gapShareClass(row.gap_share_of_straight_line_inside_pct);
        return {
          color: id === state.areaId ? "#111111" : "#3a3a3a", weight: id === state.areaId ? 4 : 1.5,
          dashArray: row.representation === "SEPARATE_PAVEMENTS" ? "6 4" : null,
          fillColor: AREA_FILL[cls] || "#cccccc", fillOpacity: id === state.areaId ? 0.7 : 0.55, className: "net-ev-barrio",
        };
      },
      onEachFeature: (feature, lyr) => {
        const id = `BARRIO:${feature.properties.official_id}`;
        const row = rows[id];
        if (!row) {
          state.drawnAreas.not_evaluated += 1;
          lyr.bindTooltip(`${feature.properties.official_name} · ${c.notEvaluated}`, { sticky: true });
          return;
        }
        state.drawnAreas.studied += 1;
        const cls = gapShareClass(row.gap_share_of_straight_line_inside_pct);
        state.drawnAreas.classes[id] = cls;
        lyr.bindTooltip(c.areaTooltip(row, state.threshold, fmt(row.gap_share_of_straight_line_inside_pct, lang())), { sticky: true });
        lyr.on("click", () => load(id));
      },
    });
    layer.addTo(map);
    state.areaLayer = layer;
    if (map.attributionControl) map.attributionControl.addAttribution(MAP_ATTRIBUTION);
  }

  function frameArea() {
    if (!state.areaLayer) return;
    let bounds = null;
    state.areaLayer.eachLayer((lyr) => {
      if (`BARRIO:${lyr.feature.properties.official_id}` === state.areaId) bounds = lyr.getBounds();
    });
    if (bounds) map.fitBounds(bounds, panelSafePadding(16));
  }

  function clearLayers() {
    if (state.areaLayer) { map.removeLayer(state.areaLayer); state.areaLayer = null; }
    if (state.layers) { map.removeLayer(state.layers); state.layers = null; }
    if (state.highlight) { map.removeLayer(state.highlight); state.highlight = null; }
    if (map.attributionControl) map.attributionControl.removeAttribution(MAP_ATTRIBUTION);
  }

  function frame() {
    if (!state.artifact) return;
    const bounds = L.latLngBounds(state.artifact.portals.map((p) => [p.lat, p.lon]));
    map.fitBounds(bounds, panelSafePadding(17));
  }

  // Keep the framed area clear of the floating panel: beside it on desktop, above it on phones.
  function panelSafePadding(maxZoom) {
    const mapBox = map.getContainer().getBoundingClientRect();
    const box = panel.hidden ? null : panel.getBoundingClientRect();
    const options = { maxZoom, paddingTopLeft: [32, 32], paddingBottomRight: [32, 32] };
    if (box && window.innerWidth > 850) {
      const side = document.getElementById("analysisPanel");
      const sideBox = side && !side.hidden ? side.getBoundingClientRect() : null;
      if (sideBox && sideBox.width && sideBox.left < mapBox.right) options.paddingBottomRight = [Math.max(32, mapBox.right - sideBox.left + 16), 32];
      // A minimised bar needs no room; an expanded card is avoided on the side it sits.
      if (!ui.minimised && box.left + box.width / 2 <= mapBox.left + mapBox.width / 2) options.paddingTopLeft = [Math.max(32, box.right - mapBox.left + 16), 32];
      else if (!ui.minimised) options.paddingBottomRight = [Math.max(options.paddingBottomRight[0], mapBox.right - box.left + 16), 32];
    } else if (box) options.paddingBottomRight = [32, Math.max(32, mapBox.bottom - box.top + 16)];
    return options;
  }

  function highlight() {
    if (state.highlight) map.removeLayer(state.highlight);
    const p = state.artifact.portals.find((item) => item.id === state.selected);
    if (!p) return;
    state.highlight = L.circleMarker([p.lat, p.lon], { radius: 11, color: "#1b1b1b", weight: 3, fill: false, interactive: false }).addTo(map);
  }

  function select(id) {
    state.selected = id;
    highlight();
    render();
    const inspector = panel.querySelector(".net-ev-inspector");
    if (inspector) inspector.scrollIntoView({ block: "nearest" });
  }

  function setThreshold(value) {
    state.threshold = value;
    if (state.status === "READY") drawLayers();
    if (state.status === "AGGREGATE") drawAreas();
    render();
    const s = state.artifact ? summarize(state.artifact, value) : null;
    if (s) live.textContent = `${value} m: ${t().classLabel.GAP} ${s.gap}`;
  }

  async function loadSummary() {
    if (state.summary !== undefined) return state.summary;
    try {
      const response = await fetch(SUMMARY_URL, { cache: "no-store" });
      if (!response.ok) { state.summary = null; return null; }
      const buffer = await response.arrayBuffer();
      const sha = await sha256Hex(buffer);
      const expected = state.manifest && state.manifest.summary && state.manifest.summary.sha256;
      if (expected && sha !== expected) { state.summaryError = "FINGERPRINT"; state.summary = null; return null; }
      state.summary = validateSummary(JSON.parse(new TextDecoder().decode(buffer)));
      state.summarySha = sha;
    } catch (error) {
      console.error(error);
      state.summaryError = state.summaryError || "INVALID";
      state.summary = null;
    }
    return state.summary;
  }

  // Territorial comparison: every area of the manifest, same threshold, same rules.
  // A local per-portal artifact is used where present; otherwise the aggregate summary.
  async function loadComparison() {
    state.compare = { status: "LOADING", unavailable: [] };
    render();
    const unavailable = [];
    const summary = await loadSummary();
    for (const entry of state.manifest.areas) {
      if (state.loaded[entry.id]) continue;
      if (mode === "public") { if (!(summary && summary.areas.some((a) => a.area.id === entry.id))) unavailable.push({ id: entry.id, name: entry.name, reason: state.summaryError || "NOT_BUILT" }); continue; }
      try { state.loaded[entry.id] = await fetchArea(entry); } catch (error) {
        if (!(summary && summary.areas.some((a) => a.area.id === entry.id))) unavailable.push({ id: entry.id, name: entry.name, reason: error.code || "INVALID" });
      }
    }
    state.compare = { status: "READY", unavailable };
    render();
  }

  function comparisonRows() {
    if (!state.compare || state.compare.status !== "READY") return null;
    const aggregates = [];
    for (const entry of state.manifest.areas) {
      if (state.loaded[entry.id]) aggregates.push(aggregateFromArtifact(state.loaded[entry.id].artifact));
      else if (state.summary) {
        const agg = state.summary.areas.find((a) => a.area.id === entry.id);
        if (agg) aggregates.push(agg);
      }
    }
    return aggregates.length ? compareAggregates(aggregates, state.threshold) : null;
  }

  // Public-candidate view: aggregate figures only (no map points, no portal detail).
  function renderAggregate() {
    const c = t();
    const agg = state.aggregate;
    const s = agg.by_threshold[String(state.threshold)];
    panel.append(el("p", { class: "net-ev-fixture net-ev-aggregate-note", role: "note", text: mode === "public" ? c.publicIntro : c.aggregateNote }));
    panel.append(el("div", { class: "net-ev-scope" }, [
      el("p", {}, [el("span", { class: "net-ev-k", text: `${c.area}: ` }), el("b", { text: `${agg.area.name} (${agg.area.code}) · ${agg.area.district}` }), " ",
        el("span", { class: "net-ev-muted", text: agg.area.role && agg.area.role.startsWith("reference") ? c.roleReference : c.roleContrast }), " ",
        el("button", { type: "button", class: "net-ev-link", text: c.frame, onclick: frameArea })]),
    ]));
    if (agg.representation === "SEPARATE_PAVEMENTS") panel.append(el("p", { class: "net-ev-muted net-ev-repr-note", text: c.representationNote }));
    panel.append(thresholdControls());
    panel.append(el("p", { class: "net-ev-denominator", text: c.evaluable(s.origins_evaluable, s.origins_total) }));
    const list = el("ul", { class: "net-ev-rows" });
    list.append(legendRow("IN_BOTH", c.rows.IN_BOTH, s.in_both));
    list.append(legendRow("GAP", c.rows.GAP, s.gap));
    list.append(legendRow("OUTSIDE", c.rows.OUTSIDE, s.outside));
    list.append(legendRow("NOT_EVALUABLE", c.rows.NOT_EVALUABLE, s.origins_not_evaluable));
    panel.append(list);
    if (s.within_by_straight_line) panel.append(el("p", { class: "net-ev-share", text: c.gapShare(s.gap, s.within_by_straight_line, fmt(s.gap_share_of_straight_line_inside_pct, lang())) }));
    panel.append(el("p", { class: "net-ev-robust" }, [el("span", { class: "net-ev-glyph", html: GLYPH.SENSITIVE }), el("span", { text: c.robustLine(s.robust.GAP, s.sensitive.GAP) })]));
    panel.append(el("p", { class: "net-ev-muted", text: `${c.robustNote} ${c.notEvaluableNote}` }));
    panel.append(el("details", { class: "net-ev-details", "data-part": "fitness" }, [
      el("summary", { text: `${c.fitness}: ${c.verdict[agg.fitness.verdict] || agg.fitness.verdict}` }),
      el("p", { text: c.fitnessLine({ A1_snapped_pct: agg.fitness.A1_snapped_pct, A3_unmeasured_pct: agg.fitness.A3_unmeasured_pct, largest_component_share_pct: agg.fitness.largest_component_share_pct }) }),
      el("p", { text: c.fitnessStrict(agg.fitness.strict_pedestrian_measured_pct) }),
    ]));
    // Map legend: the thematic classes, and what an outline-only barrio means.
    const legend = el("ul", { class: "net-ev-maplegend", "aria-label": c.mapLegend });
    for (const [cls, label] of [["LOW", c.legendLow], ["MID", c.legendMid], ["HIGH", c.legendHigh]]) {
      legend.append(el("li", {}, [el("span", { class: "net-ev-swatch", html: `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1" y="1" width="14" height="14" fill="${AREA_FILL[cls]}" stroke="#3a3a3a"/></svg>` }), el("span", { text: label })]));
    }
    legend.append(el("li", {}, [el("span", { class: "net-ev-swatch", html: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1" y="1" width="14" height="14" fill="none" stroke="#6b7785" stroke-dasharray="2 2"/></svg>' }), el("span", { text: c.notEvaluatedLegend })]));
    panel.append(el("details", { class: "net-ev-details", "data-part": "legend" }, [el("summary", { text: c.mapLegend }), legend, el("p", { class: "net-ev-muted", text: c.legendNote })]));
    if (state.manifest.areas.length > 1) panel.append(renderComparison());
    const archives = agg.osm_reproduction || {};
    const archiveItems = [[c.publicRoadArchive, archives.archive_doi], [c.publicBarrierArchive, archives.barrier_archive_doi]]
      .filter(([, doi]) => typeof doi === "string" && /^10\.5281\/zenodo\.\d+$/.test(doi))
      .map(([label, doi]) => el("li", {}, [`${label}: `, el("a", { href: `https://doi.org/${doi}` }, [doi])]));
    panel.append(el("details", { class: "net-ev-details", "data-part": "method" }, [
      el("summary", { text: c.method }),
      el("ul", { class: "net-ev-method" }, [...c.publicLimits.map((item) => el("li", { text: item })), ...archiveItems]),
    ]));
    panel.append(el("p", { class: "net-ev-attrib", text: c.attribution }));
    panel.append(el("div", { class: "net-ev-actions" }, [
      el("button", { type: "button", class: "net-ev-export", text: c.exportBtn, onclick: exportAggregate, disabled: !state.summarySha }),
      el("p", { class: "net-ev-export-note", role: "status" }),
    ]));
  }

  function exportAggregate() {
    const note = panel.querySelector(".net-ev-export-note");
    return Promise.resolve(getDeploymentCommit ? getDeploymentCommit() : null).then((commit) => {
      const dossier = buildAggregateDossier({
        summary: state.summary, summarySha256: state.summarySha, areaId: state.areaId, thresholdM: state.threshold,
        exportedAt: new Date().toISOString(), url: window.location.href, deploymentCommit: commit, language: lang(),
      });
      const url = URL.createObjectURL(new Blob([`${JSON.stringify(dossier, null, 2)}\n`], { type: "application/json" }));
      const anchor = el("a", { href: url, download: dossierFileName(dossier) });
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      window.__NETWORK_EVIDENCE_LAST_DOSSIER__ = dossier;
      if (note) note.textContent = t().exported;
      return { file: dossierFileName(dossier), verified: verifyAggregateDossier(dossier, state.summary, state.summarySha).ok };
    }).catch((error) => {
      console.error(error);
      if (note) note.textContent = t().exportFailed;
      return null;
    });
  }

  function renderComparison() {
    const c = t();
    const details = el("details", { class: "net-ev-details", "data-part": "compare", open: state.compareOpen });
    details.append(el("summary", { text: c.compare }));
    details.addEventListener("toggle", () => {
      state.compareOpen = details.open;
      if (details.open && !state.compare) loadComparison();
    });
    if (!state.compare) return details;
    if (state.compare.status === "LOADING") { details.append(el("p", { class: "net-ev-muted", role: "status", text: c.loading })); return details; }
    const rows = comparisonRows() || [];
    const table = el("table", { class: "net-ev-compare" });
    table.append(el("caption", { class: "net-ev-muted", text: c.compareCaption(state.threshold) }));
    table.append(el("thead", {}, [el("tr", {}, c.compareCols.map((h) => el("th", { scope: "col", text: h })))]));
    const body = el("tbody");
    for (const r of rows) {
      const name = `${r.area.name} (${r.area.code})${r.representation === "SEPARATE_PAVEMENTS" ? " †" : ""}${r.area.id === state.areaId || state.compared?.includes(r.area.id) ? " ●" : ""}`;
      const cells = r.comparable
        ? [`${r.gap} / ${r.within_by_straight_line} (${fmt(r.gap_share_of_straight_line_inside_pct, lang())} %)`,
          `${r.gap_sensitive}`, `${fmt(r.not_evaluable_pct, lang())} %`, c.verdict[r.fitness_verdict] || r.fitness_verdict]
        : [c.notComparable(r.reasons.map((x) => c.reason[x] || x).join(", ")), "—", "—", c.verdict[r.fitness_verdict] || r.fitness_verdict];
      body.append(el("tr", { "data-area": r.area.code, "data-comparable": r.comparable ? "true" : "false" },
        [el("th", { scope: "row", text: name }), ...cells.map((text) => el("td", { text }))]));
    }
    for (const u of state.compare.unavailable) {
      body.append(el("tr", { "data-area": u.id, "data-comparable": "false" }, [el("th", { scope: "row", text: u.name }), el("td", { colspan: "4", text: c.abstain[u.reason] || c.abstain.INVALID })]));
    }
    table.append(body);
    details.append(table, el("p", { class: "net-ev-muted", text: c.compareNote }));
    if (rows.some((r) => r.representation === "SEPARATE_PAVEMENTS")) details.append(el("p", { class: "net-ev-muted net-ev-repr-note", text: c.representationNote }));
    return details;
  }

  function exportDossier() {
    const note = panel.querySelector(".net-ev-export-note");
    Promise.resolve(getDeploymentCommit ? getDeploymentCommit() : null).then((commit) => {
      const dossier = buildNetworkDossier({
        artifact: state.artifact, manifestEntry: state.entry, artifactSha256: state.sha, thresholdM: state.threshold,
        selectedPortalId: state.selected, deploymentCommit: commit, exportedAt: new Date().toISOString(),
        url: window.location.href, language: lang(), comparison: comparisonRows(),
      });
      const url = URL.createObjectURL(new Blob([`${JSON.stringify(dossier, null, 2)}\n`], { type: "application/json" }));
      const anchor = el("a", { href: url, download: dossierFileName(dossier) });
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      window.__NETWORK_EVIDENCE_LAST_DOSSIER__ = dossier;
      if (note) note.textContent = t().exported;
    }).catch((error) => {
      console.error(error);
      if (note) note.textContent = t().exportFailed;
    });
  }

  function thresholdControls() {
    const c = t();
    const wrap = el("div", { class: "net-ev-threshold-wrap" });
    const fieldset = el("fieldset", { class: "net-ev-thresholds" }, [el("legend", { text: c.threshold })]);
    for (const value of THRESHOLDS_M) {
      const id = `netEvT${value}`;
      fieldset.append(el("input", { type: "radio", name: "netEvThreshold", id, value, checked: value === state.threshold, onchange: () => setThreshold(value) }),
        el("label", { for: id, text: `${value} m` }));
    }
    wrap.append(fieldset, el("p", { class: "net-ev-muted net-ev-threshold-note", text: state.threshold === MUNICIPAL_THRESHOLD_M ? c.municipal : c.sensitivityThreshold(state.threshold) }));
    return wrap;
  }

  function legendRow(cls, label, count, extra) {
    return el("li", { class: "net-ev-row", "data-class": cls }, [
      el("span", { class: "net-ev-glyph", html: GLYPH[cls] }),
      el("span", { class: "net-ev-row-label", text: label }),
      el("span", { class: "net-ev-row-count", text: count }),
      extra || null,
    ]);
  }

  function renderInspector(a) {
    const c = t();
    const box = el("div", { class: "net-ev-inspector", "aria-labelledby": "netEvInspectorTitle" }, [el("h3", { id: "netEvInspectorTitle", text: c.inspector })]);
    if (!state.selected) { box.append(el("p", { class: "net-ev-muted", text: c.inspectorEmpty })); return box; }
    const p = describePortal(a, state.selected, state.threshold);
    box.append(el("p", { class: "net-ev-addr", text: `${p.address} · ${p.id}` }));
    box.append(el("p", { class: "net-ev-class", "data-class": p.class, text: `${c.classLabel[p.class]}${p.class !== "NOT_EVALUABLE" ? ` · ${c.robustLabel[p.robustness]}` : ""}` }));
    const dl = el("dl", { class: "net-ev-dl" });
    dl.append(el("dt", { text: c.straight }), el("dd", { text: `${fmt(p.straight_line.distance_m, lang())} m · ${c.nearest}: ${p.straight_line.facility ? p.straight_line.facility.title : "—"}` }));
    if (p.network) {
      dl.append(el("dt", { text: c.network }), el("dd", { text: `${fmt(p.network.distance_m, lang())} m · ${c.excess(fmt(p.excess_m, lang()))} · ${p.same_facility ? c.sameFacility : c.otherFacility}` }));
    } else {
      dl.append(el("dt", { text: c.network }), el("dd", { text: c.stateNot[p.state] || "—" }));
    }
    box.append(dl);
    if (p.class !== "NOT_EVALUABLE") {
      const hints = el("ul", { class: "net-ev-hints", "aria-label": c.hints });
      for (const h of p.barrier_hints) hints.append(el("li", { text: c.hintKind(h) }));
      for (const s of p.sensitivity) hints.append(el("li", { text: `${c.classLabel[p.class]} → ${c.classLabel[s.class]}: ${c.hintSensitive[s.decision] || c.hintSensitive.OTHER}` }));
      if (!p.barrier_hints.length && p.class === "GAP") hints.append(el("li", { text: c.hintNone }));
      if (hints.childElementCount) box.append(el("p", { class: "net-ev-subtitle", text: c.hints }), hints, el("p", { class: "net-ev-muted", text: c.hintCaveat }));
    }
    return box;
  }

  // Rebuilding the card must not throw a keyboard user back to the page body.
  function render() {
    const focusId = panel.contains(document.activeElement) ? document.activeElement.id : "";
    renderContent();
    applyUi();
    if (focusId) panel.querySelector(`#${CSS.escape(focusId)}`)?.focus({ preventScroll: true });
  }

  function renderHead() {
    const c = t();
    const area = state.manifest?.areas.find((entry) => entry.id === state.areaId);
    const button = (id, cls, label, glyph, attrs) => el("button", { type: "button", id, class: `net-ev-iconbtn ${cls}`, "aria-label": label, title: label, html: glyph, ...attrs });
    return el("div", { class: "net-ev-head" }, [
      button("netEvMove", "net-ev-move", c.move, ICON.move, { onkeydown: moveByKey }),
      el("div", { class: "net-ev-head-text" }, [
        el("h2", { id: "netEvTitle", class: "net-ev-title", text: c.title }),
        el("p", { class: "net-ev-summary", text: area ? `${area.name} · ${state.threshold} m` : `${state.threshold} m` }),
      ]),
      button("netEvResetPos", "net-ev-reset", c.resetPos, ICON.reset, { onclick: resetPosition }),
      button("netEvMinimise", "net-ev-min", "", ICON.minimise, { onclick: toggleMinimised }),
      button("netEvClose", "net-ev-close", c.close, ICON.close, { onclick: () => setOn(false) }),
    ]);
  }

  function renderContent() {
    const c = t();
    railCopy();
    panel.hidden = !state.on;
    if (!state.on) return;
    panel.replaceChildren();
    panel.append(renderHead());
    if (state.manifest && state.manifest.areas.length > 1) {
      const areas = el("fieldset", { class: "net-ev-thresholds net-ev-areas" }, [el("legend", { text: c.area })]);
      for (const entry of state.manifest.areas) {
        const id = `netEvA${entry.id.replace(/\W/g, "")}`;
        areas.append(el("input", { type: "radio", name: "netEvArea", id, value: entry.id, checked: entry.id === state.areaId, onchange: () => load(entry.id) }),
          el("label", { for: id, text: entry.name, title: `${entry.id} · ${entry.district || ""}` }));
      }
      panel.append(areas);
    }
    if (state.status === "LOADING") { panel.append(el("p", { class: "net-ev-muted", role: "status", text: c.loading })); return; }
    if (state.status === "AGGREGATE") { renderAggregate(); return; }
    if (state.status !== "READY") {
      panel.append(el("p", { class: "net-ev-abstain", role: "status", "data-reason": state.status, text: c.abstain[state.status] || c.abstain.INVALID }));
      return;
    }
    const a = state.artifact;
    if (a.kind === "SYNTHETIC_FIXTURE") panel.append(el("p", { class: "net-ev-fixture", role: "note", text: c.fixture }));
    const label = lang() === "en" ? a.category.label_en : a.category.label_es;
    panel.append(el("div", { class: "net-ev-scope" }, [
      el("p", {}, [el("span", { class: "net-ev-k", text: `${c.area}: ` }), el("b", { text: `${a.area.name} (${a.area.code}) · ${a.area.district}` }), " ",
        el("span", { class: "net-ev-muted", text: a.area.role && a.area.role.startsWith("reference") ? c.roleReference : c.roleContrast }), " ",
        el("button", { type: "button", class: "net-ev-link", text: c.frame, onclick: frame })]),
      el("p", {}, [el("span", { class: "net-ev-k", text: `${c.category}: ` }), el("span", { text: label })]),
    ]));
    panel.append(thresholdControls());

    const s = summarize(a, state.threshold);
    panel.append(el("p", { class: "net-ev-denominator", text: c.evaluable(s.origins_evaluable, s.origins_total) }));
    const list = el("ul", { class: "net-ev-rows" });
    list.append(legendRow("IN_BOTH", c.rows.IN_BOTH, s.in_both));
    list.append(legendRow("GAP", c.rows.GAP, s.gap));
    list.append(legendRow("OUTSIDE", c.rows.OUTSIDE, s.outside));
    list.append(legendRow("NOT_EVALUABLE", c.rows.NOT_EVALUABLE, s.origins_not_evaluable));
    panel.append(list);
    if (s.within_by_straight_line) panel.append(el("p", { class: "net-ev-share", text: c.gapShare(s.gap, s.within_by_straight_line, fmt(s.gap_share_of_straight_line_inside_pct, lang())) }));
    panel.append(el("p", { class: "net-ev-robust" }, [el("span", { class: "net-ev-glyph", html: GLYPH.SENSITIVE }), el("span", { text: c.robustLine(s.robust.GAP, s.sensitive.GAP) })]));
    panel.append(el("p", { class: "net-ev-muted", text: `${c.robustNote} ${c.notEvaluableNote}` }));

    const f = a.fitness;
    panel.append(el("details", { class: "net-ev-details", "data-part": "fitness" }, [
      el("summary", { text: `${c.fitness}: ${c.verdict[f.verdict] || f.verdict}` }),
      el("p", { text: c.fitnessLine(f) }),
      el("p", { text: c.fitnessStrict(f.strict_pedestrian.measured_pct_of_total) }),
    ]));

    if (state.manifest && state.manifest.areas.length > 1) panel.append(renderComparison());

    panel.append(renderInspector(a));

    const gaps = portalsInClass(a, state.threshold, "GAP");
    const gapList = el("ul", { class: "net-ev-gaplist" });
    for (const p of gaps) {
      gapList.append(el("li", {}, [el("button", { type: "button", class: "net-ev-gapbtn", "aria-pressed": p.id === state.selected ? "true" : "false", "data-portal": p.id, onclick: () => select(p.id),
        text: `${p.address}${p.robustness[String(state.threshold)] === "SENSITIVE" ? ` · ${c.robustLabel.SENSITIVE}` : ""}` })]));
    }
    panel.append(el("details", { class: "net-ev-details", "data-part": "gaps" }, [el("summary", { text: c.gapList(gaps.length) }), gapList]));

    panel.append(el("details", { class: "net-ev-details", "data-part": "method" }, [
      el("summary", { text: c.method }),
      el("ul", { class: "net-ev-method" }, c.methodItems(a).map((item) => el("li", { text: item }))),
    ]));
    panel.append(el("p", { class: "net-ev-attrib", text: c.attribution }));
    panel.append(el("div", { class: "net-ev-actions" }, [
      el("button", { type: "button", class: "net-ev-export", text: c.exportBtn, onclick: exportDossier }),
      el("p", { class: "net-ev-export-note", role: "status" }),
    ]));
  }

  // ---- Spatial Command (Level 2A). Command holds no figure and no barrio list of its
  // own: everything below reads the published aggregate this card already shows.
  async function ensureData() {
    if (mode !== "public") return;
    try {
      await loadManifest();
      await loadSummary();
    } catch (error) {
      console.error(error);
      state.dataFailed = true;
    }
  }

  function commandContext() {
    let status = "NOT_READY";
    if (mode !== "public" || state.dataFailed || state.summary === null) status = "UNAVAILABLE";
    else if (state.summary && state.manifest) status = "OK";
    const areas = status === "OK"
      ? state.manifest.areas.filter((entry) => state.summary.areas.some((a) => a.area.id === entry.id)).map((entry) => ({ id: entry.id, name: entry.name }))
      : [];
    return { status, on: state.on, areaId: state.areaId, thresholdM: state.threshold, thresholds: [...THRESHOLDS_M], areas };
  }

  async function applyCommand({ areaId, areaIds, thresholdM, topic }) {
    ui.minimised = false;
    saveUi();
    state.threshold = thresholdM;
    state.on = true;
    railInput.checked = true;
    state.compared = areaIds.length > 1 ? [...areaIds] : null;
    if (state.compared) state.compareOpen = true;
    await load(areaId);
    if (state.compared) await loadComparison();
    const method = topic === "method" && panel.querySelector('[data-part="method"]');
    if (method) method.open = true;
    applyUi();
  }

  async function restoreCommand(previous) {
    if (!previous.on) setOn(false);
    else await applyCommand({ areaId: previous.areaId, areaIds: [previous.areaId], thresholdM: previous.threshold, topic: "summary" });
    ui.minimised = previous.minimised;
    saveUi();
    applyUi();
    return state.on === previous.on && (!previous.on || (state.areaId === previous.areaId && state.threshold === previous.threshold));
  }

  // The answer is worded with the card's own sentences, from the reading's rows.
  function answer(reading, topic) {
    const c = t();
    const th = reading.threshold_m;
    const blocks = reading.rows.map((r) => {
      const lines = [];
      const notEvaluable = `${c.rows.NOT_EVALUABLE}: ${r.origins_not_evaluable}. ${c.evaluable(r.origins_evaluable, r.origins_total)}`;
      const robust = c.robustLine(r.gap_robust, r.gap_sensitive);
      const share = c.gapShare(r.gap, r.within_by_straight_line, fmt(r.gap_share_of_straight_line_inside_pct, lang()));
      if (!r.comparable) lines.push(c.notComparable(r.reasons.map((x) => c.reason[x] || x).join(", ")));
      else if (topic === "not_evaluable") lines.push(notEvaluable);
      else if (topic === "robustness") lines.push(robust);
      else if (topic === "gap") lines.push(share, robust);
      else if (topic !== "method") lines.push(`${c.rows.IN_BOTH}: ${r.in_both}`, share, `${c.rows.OUTSIDE}: ${r.outside}`, notEvaluable, robust);
      return { heading: `${r.area.name} (${r.area.code}) · ${th} m`, lines };
    });
    const limit = (index) => c.publicLimits[index];
    const words = {
      PORTALS_NOT_RESIDENTS_IDB_COORDINATE: limit(LIMIT.UNIT_AND_DESTINATIONS),
      MODELLED_NETWORK_NOT_ROUTE: limit(LIMIT.NETWORK),
      ROBUST_NOT_ACCURACY: limit(LIMIT.ROBUST),
      NOT_EVALUABLE_NOT_NO_ACCESS: c.notEvaluableNote,
      NO_BARRIER_CAUSE: limit(LIMIT.BARRIER_CAUSE),
      CONTRAST_BARRIOS_NOT_SAMPLE: limit(LIMIT.CONTRAST_BARRIOS),
      MUNICIPAL_THRESHOLD_NOT_INDICATOR: c.municipal,
      SENSITIVITY_THRESHOLD: c.sensitivityThreshold(th),
      SEPARATE_PAVEMENTS: c.representationNote,
      NOT_A_RANKING: c.compareNote,
    };
    // Always on screen; the rest is one disclosure away, and "method" shows it all.
    const primary = ["PORTALS_NOT_RESIDENTS_IDB_COORDINATE", "SEPARATE_PAVEMENTS", "NOT_A_RANKING"];
    const say = (codes) => codes.map((code) => words[code]).filter(Boolean);
    return {
      blocks,
      warnings: say(reading.warnings.filter((code) => topic === "method" || primary.includes(code))),
      more: topic === "method" ? [] : say(reading.warnings.filter((code) => !primary.includes(code))),
      attribution: c.attribution,
    };
  }

  const command = Object.freeze({
    ensureData,
    context: commandContext,
    snapshot: () => ({ on: state.on, minimised: ui.minimised, status: state.status, areaId: state.areaId, threshold: state.threshold, compareOpen: state.compareOpen, comparison: comparisonRows() }),
    apply: applyCommand,
    restore: restoreCommand,
    read: ({ areaIds, thresholdM }) => readNetworkEvidence({ summary: state.summary, summarySha256: state.summarySha, areaIds: [...areaIds], thresholdM }),
    answer,
    exportDossier: () => exportAggregate(),
  });

  function setOn(on) {
    state.on = on;
    railInput.checked = on;
    if (!on) state.compared = null;
    if (on && !state.artifact) load();
    else if (on) { drawLayers(); render(); }
    else { clearLayers(); render(); }
  }

  railInput.addEventListener("change", () => setOn(railInput.checked));
  new MutationObserver(() => { if (state.on && state.status === "READY") { clearLayers(); drawLayers(); } render(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  railCopy();

  return {
    command,
    setOn,
    select,
    setThreshold,
    selectArea: (id) => load(id),
    openComparison: () => { state.compareOpen = true; return loadComparison(); },
    snapshot: () => ({
      on: state.on, status: state.status, threshold: state.threshold, selected: state.selected,
      minimised: ui.minimised, position: ui.pos ? { ...ui.pos } : null,
      areaId: state.areaId,
      aggregate: state.status === "AGGREGATE",
      mode,
      drawnAreas: state.areaLayer && state.drawnAreas ? JSON.parse(JSON.stringify(state.drawnAreas)) : null,
      summarySha: state.summarySha,
      comparison: comparisonRows(),
      kind: state.artifact ? state.artifact.kind : null,
      summary: state.artifact ? summarize(state.artifact, state.threshold) : null,
      layerCount: state.layers ? state.layers.getLayers().length : 0,
      // What the map actually drew, per class, for the consistency check against the card.
      drawnByClass: state.layers ? { ...state.drawnByClass } : null,
      inspectorClass: panel.querySelector(".net-ev-class") ? panel.querySelector(".net-ev-class").dataset.class : null,
    }),
  };
}
