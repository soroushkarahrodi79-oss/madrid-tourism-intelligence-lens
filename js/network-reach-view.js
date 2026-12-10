// Level 2B — network reach from a point: browser view (DOM + Leaflet).
// mode "public": reads the published databases (data/network/reach/: OSM graph under
// ODbL 1.0, facilities under CC BY 4.0, docs/NETWORK_REACH_V1.md §7); the per-point
// dossier export is DISABLED. mode "local" (loopback / private-LAN host with
// ?networkReach=1): reads the git-ignored local build and keeps the LOCAL_ONLY export.
// Level 2C (A/B compare, docs/NETWORK_COMPARE_V1.md §6.3) is an opt-in subsection:
// off by default, so the single-origin card is unchanged for anyone who does not ask
// for it. The comparison record is NEVER exported, in either mode, while licence
// question 4b is open. The snap-sensitivity band (NETWORK_REACH_V1.md §5) is a notice
// beside the figure, never a second shape on the map.
// Every figure comes from js/network-reach.js and js/network-compare.js; this file
// renders and wires controls and computes nothing of its own.
import {
  buildReachDossier, covers, FACILITY_CLASS, fromUtm30, prepareFacilities, prepareGraph, reachBand, reachFrom,
  REACH_MAX_M, REACH_MIN_M, REACH_STEP_M, SEARCH_LIMIT_M, STATUS, verifyReachDossier,
} from "./network-reach.js?v=20261201-reach-2c";
import { ABSTAIN_REASON, COMPARE_STATUS, compareReachFrom } from "./network-compare.js?v=20261201-reach-2c";
import { URBAN_WHAT_IF_BETA_ENABLED } from "./urban-what-if-release.js";
import { createFloatingPanel } from "./floating-panel.js?v=20261201-reach-2c";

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
// Compare (docs/NETWORK_COMPARE_V1.md §6.3). Shared network is neutral grey so neither
// origin is favoured; each origin keeps one hue. The stroke pattern repeats the same
// distinction, because colour alone must not carry meaning (the facility glyphs follow
// the same rule). No colour, weight or order means "better".
const COMPARE_STYLE = {
  shared: { color: "#3f3f46", weight: 5, dashArray: null },
  only_a: { color: "#0b5fae", weight: 4, dashArray: "14 6" },
  // Short dashes, not dots: on a dense network a dotted stroke reads as scattered points.
  only_b: { color: "#b45309", weight: 4, dashArray: "5 5" },
};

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
    band: {
      notice: (value, min, max) => `Sensibilidad del enganche: la instalación más cercana queda a ${value} m, pero si el punto se enganchara a otro tramo igual de cercano (a menos de 1 m) estaría entre ${min} y ${max}.`,
      counts: (min, max) => `Con esos enganches, el número de instalaciones dentro de la distancia estaría entre ${min} y ${max}.`,
      note: "La banda no se dibuja en el mapa: no es una zona alcanzable. Se avisa cuando supera 5 m, medida con una tolerancia de enganche de 1 m; sobre los 2636 portales del piloto avisaría en 57 (2,16 %).",
      beyond: `más de ${SEARCH_LIMIT_M} m`,
      pilot: "Cuánto pesa esta diferencia aquí: en la medición del barrio, 465 de 2.636 portales quedan dentro de 500 m en línea recta de la instalación más cercana y fuera por red.",
    },
    compare: {
      step: "3 · Comparar con un segundo punto",
      toggle: "Comparar dos puntos (A y B)",
      intro: "Compara dos puntos del mismo barrio con el mismo método, la misma categoría de instalaciones y la misma distancia. No dice cuál es mejor: más red alcanzable describe la red mapeada de OpenStreetMap, no la calidad urbana ni la accesibilidad de las personas.",
      pointA: "Punto A es el punto de arriba.",
      pickB: "Seleccionar B en el mapa", pickingB: "Haz clic en el mapa…", centreB: "Usar el centro como B",
      noPointB: "Sin punto B.", pointB: (lat, lon) => `Punto B: ${lat}, ${lon} (arrastrable)`,
      outsideB: "El punto B está fuera del barrio de San Isidro: no se compara.",
      run: "Comparar A y B",
      network: "Red alcanzable por cada punto",
      between: "Entre A y B",
      facilities: "Instalaciones deportivas básicas (IDB)",
      differences: "Diferencias",
      labels: {
        reached_a: "Alcanzable desde A", reached_b: "Alcanzable desde B",
        shared: "Alcanzable por los dos", only_a: "Solo desde A", only_b: "Solo desde B",
        union: "Unión (A o B)", overlap: "Solapamiento sobre la unión",
        straight: "Distancia en línea recta", network_between: "Distancia por red",
        fac_shared: "Alcanzables por los dos", fac_only_a: "Solo desde A", fac_only_b: "Solo desde B",
        fac_not_evaluable: "No evaluables (sin tramo a 30 m)",
        diff_length: "Red alcanzable, B menos A", diff_relative: "Lo mismo en % respecto a A",
        diff_facilities: "Instalaciones por red, B menos A",
      },
      metresValue: (m) => `${m} m`, kmValue: (km) => `${km} km`, pctValue: (v) => `${v} %`, countValue: (n) => `${n}`,
      noValue: "no interpretable",
      beyond: `más de ${SEARCH_LIMIT_M} m`,
      facilityRow: (row, a, b) => `${row.title} — desde A ${a} · desde B ${b}`,
      none: "Ninguna.",
      legend: "Leyenda de la comparación",
      legendItems: [
        "Gris continuo: tramos alcanzables desde los dos puntos.",
        "Azul de trazo largo: tramos alcanzables solo desde A.",
        "Naranja de trazo corto: tramos alcanzables solo desde B.",
        "Dos círculos discontinuos: la distancia en línea recta de cada punto, que no es su zona alcanzable.",
      ],
      noRank: "La leyenda no ordena los puntos: A y B son etiquetas, no un primero y un segundo. La diferencia relativa usa A como base, así que cambia de signo si se intercambian. En las instalaciones solo se da la diferencia absoluta, porque con recuentos tan pequeños un porcentaje no es interpretable. No hay índice compuesto.",
      noFacilityMarkers: "Las instalaciones no se marcan en el mapa en la comparación: se listan arriba con su distancia desde cada punto.",
      exportOff: "La exportación del registro de la comparación no está disponible en ninguna versión, tampoco en local: su encaje de licencia sigue sin resolver (pregunta 4b de la consulta al LWG, sin enviar).",
      abstain: {
        ORIGIN_A_NOT_EVALUABLE: "El punto A no es evaluable: no se muestra ninguna cifra de la comparación.",
        ORIGIN_B_NOT_EVALUABLE: "El punto B no es evaluable: no se muestra ninguna cifra de la comparación.",
        IDENTICAL_ORIGINS: "A y B son el mismo punto: no hay nada que comparar.",
        DIFFERENT_DISTANCE: "Los dos puntos se calcularon con distancias distintas: no se comparan.",
        ENGINE_CONTRACT_MISMATCH: "Los tramos alcanzados no son coherentes con el motor: no se muestra ninguna cifra.",
      },
      abstainOrigin: (which, text) => `Punto ${which}: ${text}`,
      live: (shared, onlyA, onlyB) => `Comparación: ${shared} m en común, ${onlyA} m solo desde A, ${onlyB} m solo desde B.`,
    },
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
    band: {
      notice: (value, min, max) => `Snap sensitivity: the nearest facility is ${value} m away, but if the point joined another equally close segment (within 1 m) it would be between ${min} and ${max}.`,
      counts: (min, max) => `With those attachments, the number of facilities within the distance would be between ${min} and ${max}.`,
      note: "The band is not drawn on the map: it is not a reachable area. It is reported above 5 m, measured with a 1 m snapping tolerance; across the 2,636 pilot addresses it would warn on 57 (2.16%).",
      beyond: `more than ${SEARCH_LIMIT_M} m`,
      pilot: "How much this gap matters here: in the barrio measurement, 465 of 2,636 addresses are within 500 m of the nearest facility in a straight line and beyond it by network.",
    },
    compare: {
      step: "3 · Compare with a second point",
      toggle: "Compare two points (A and B)",
      intro: "Compares two points of the same barrio with the same method, the same facility category and the same distance. It does not say which is better: a longer reachable network describes the mapped OpenStreetMap network, not urban quality nor accessibility for people.",
      pointA: "Point A is the point above.",
      pickB: "Pick B on the map", pickingB: "Click the map…", centreB: "Use the centre as B",
      noPointB: "No point B.", pointB: (lat, lon) => `Point B: ${lat}, ${lon} (draggable)`,
      outsideB: "Point B is outside the San Isidro barrio: not compared.",
      run: "Compare A and B",
      network: "Network reachable from each point",
      between: "Between A and B",
      facilities: "Basic sports facilities (IDB)",
      differences: "Differences",
      labels: {
        reached_a: "Reachable from A", reached_b: "Reachable from B",
        shared: "Reachable from both", only_a: "Only from A", only_b: "Only from B",
        union: "Union (A or B)", overlap: "Overlap as a share of the union",
        straight: "Straight-line distance", network_between: "Network distance",
        fac_shared: "Reachable from both", fac_only_a: "Only from A", fac_only_b: "Only from B",
        fac_not_evaluable: "Not evaluable (no segment within 30 m)",
        diff_length: "Reachable network, B minus A", diff_relative: "Same as a % of A",
        diff_facilities: "Facilities by network, B minus A",
      },
      metresValue: (m) => `${m} m`, kmValue: (km) => `${km} km`, pctValue: (v) => `${v}%`, countValue: (n) => `${n}`,
      noValue: "not interpretable",
      beyond: `more than ${SEARCH_LIMIT_M} m`,
      facilityRow: (row, a, b) => `${row.title} — from A ${a} · from B ${b}`,
      none: "None.",
      legend: "Comparison legend",
      legendItems: [
        "Solid grey: segments reachable from both points.",
        "Long-dashed blue: segments reachable only from A.",
        "Short-dashed orange: segments reachable only from B.",
        "Two dashed circles: each point's straight-line distance, which is not its reachable area.",
      ],
      noRank: "The legend does not rank the points: A and B are labels, not first and second. The relative difference uses A as its basis, so it flips when they are swapped. For facilities only the absolute difference is given, because with counts this small a percentage is not interpretable. There is no composite index.",
      noFacilityMarkers: "Facilities are not marked on the map in a comparison: they are listed above with their distance from each point.",
      exportOff: "Exporting the comparison record is not available in any release, local included: its licence position remains unresolved (question 4b of the LWG consultation, not sent).",
      abstain: {
        ORIGIN_A_NOT_EVALUABLE: "Point A is not evaluable: no comparison figure is shown.",
        ORIGIN_B_NOT_EVALUABLE: "Point B is not evaluable: no comparison figure is shown.",
        IDENTICAL_ORIGINS: "A and B are the same point: there is nothing to compare.",
        DIFFERENT_DISTANCE: "The two points were computed with different distances: not compared.",
        ENGINE_CONTRACT_MISMATCH: "The reached segments are not consistent with the engine: no figure is shown.",
      },
      abstainOrigin: (which, text) => `Point ${which}: ${text}`,
      live: (shared, onlyA, onlyB) => `Comparison: ${shared} m shared, ${onlyA} m only from A, ${onlyB} m only from B.`,
    },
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

export function mountNetworkReach({ map, L, clampPosition, isDesktop, getDeploymentCommit, onActivate, onPickStart, mode = "public", offerUrbanWhatIf = false }) {
  const local = mode === "local";
  const state = {
    on: false, status: null, data: null, point: null, pointB: null, distance: 500,
    // picking is "a", "b" or null: which origin the next map click sets.
    picking: null, result: null, band: null, compare: false, comparison: null, note: "", timings: {},
  };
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
  let markerB = null;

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
    state.band = null;
    state.comparison = null;
    state.note = "";
    layers.clearLayers();
  }

  // Origin icons. The plain dot is the single-origin marker; while comparing, each
  // origin carries its letter, because a two-point result that does not say which
  // point is which on the map cannot be read. The letter is the label, not a rank.
  const ORIGIN_HTML = {
    plain: svg('<circle cx="9" cy="9" r="7" fill="#111" stroke="#fff" stroke-width="2"/>'),
    a: svg('<circle cx="9" cy="9" r="8" fill="#0b5fae" stroke="#fff" stroke-width="2"/><text x="9" y="12.6" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">A</text>'),
    b: svg('<circle cx="9" cy="9" r="8" fill="#b45309" stroke="#fff" stroke-width="2"/><text x="9" y="12.6" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">B</text>'),
  };
  const originIcon = (key) => L.divIcon({ className: `reach-origin reach-origin-${key}`, iconSize: [18, 18], html: ORIGIN_HTML[key] });
  function syncOriginIcons() {
    marker?.setIcon(originIcon(state.compare ? "a" : "plain"));
    markerB?.setIcon(originIcon("b"));
  }

  // target is "a" (the origin) or "b" (the second point of a comparison). Moving
  // either point drops the result: a figure always belongs to one exact pair.
  function setPoint(target, latlng) {
    state.picking = null;
    map.getContainer().classList.remove("reach-picking");
    clearResult();
    if (target === "b") {
      state.pointB = { lat: latlng.lat, lon: latlng.lng };
      if (!markerB) {
        markerB = L.marker(latlng, { draggable: true, zIndexOffset: 1200, title: "Punto B", icon: originIcon("b") });
        markerB.on("dragend", () => setPoint("b", markerB.getLatLng()));
      }
      markerB.setLatLng(latlng).addTo(map);
      live.textContent = t().compare.pointB(latlng.lat.toFixed(5), latlng.lng.toFixed(5));
    } else {
      state.point = { lat: latlng.lat, lon: latlng.lng };
      if (!marker) {
        marker = L.marker(latlng, { draggable: true, zIndexOffset: 1200, title: "Punto de origen", icon: originIcon(state.compare ? "a" : "plain") });
        marker.on("dragend", () => setPoint("a", marker.getLatLng()));
      }
      marker.setLatLng(latlng).addTo(map);
      live.textContent = t().point(latlng.lat.toFixed(5), latlng.lng.toFixed(5));
    }
    render();
  }

  // Compare is opt-in: turning it off removes B and leaves the card as it was. A
  // single-origin result survives the switch (asking to compare is not asking to throw
  // the figure away); only a drawn comparison goes, because it belongs to its pair.
  function setCompare(on) {
    state.compare = on;
    state.picking = null;
    map.getContainer().classList.remove("reach-picking");
    if (state.comparison) { state.comparison = null; layers.clearLayers(); }
    if (on) { if (markerB && state.pointB) markerB.addTo(map); } else { markerB?.remove(); state.pointB = null; }
    syncOriginIcons();
    render();
  }

  function setPicking(target) {
    if (target && onPickStart?.() === false) return;
    state.picking = target;
    map.getContainer().classList.toggle("reach-picking", Boolean(target));
    // On a phone the card would cover the map being picked.
    if (!isDesktop()) floating.setMinimised(Boolean(target));
    render();
  }

  function cancelPicking() {
    if (!state.picking) return false;
    setPicking(null);
    return true;
  }

  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && cancelPicking()) event.preventDefault();
  });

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
    setPoint(state.picking, map.mouseEventToLatLng(event));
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
    state.comparison = null;
    state.band = null;
    state.note = "";
    if (result.status === STATUS.OK) {
      // The snap-sensitivity band (NETWORK_REACH_V1.md §5): one reach per nearly-tied
      // attachment, so it costs more than the figure itself. Measured, not assumed:
      // band_ms goes into the snapshot like the other timings.
      const bandStarted = performance.now();
      const band = reachBand(state.data.graph, state.data.facilities, result.point[0], result.point[1], state.distance);
      state.timings.band_ms = Math.round((performance.now() - bandStarted) * 10) / 10;
      state.band = band.status === STATUS.OK ? band : null;
      draw(result);
    }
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

  // Compare: both origins go through compareReachFrom, the covered entry point, so the
  // two reaches share one graph, one facility list and one distance by construction.
  // This file computes nothing: it draws comparison.pieces and lists the contract.
  function computeCompare() {
    if (state.status !== "READY" || !state.point || !state.pointB) return null;
    layers.clearLayers();
    const started = performance.now();
    const comparison = compareReachFrom(state.data, { a: state.point, b: state.pointB }, state.distance);
    state.timings.compare_ms = Math.round((performance.now() - started) * 10) / 10;
    state.result = null;
    state.band = null;
    state.comparison = comparison;
    state.note = "";
    if (comparison.status === COMPARE_STATUS.OK) drawCompare(comparison);
    render();
    const c = t();
    live.textContent = comparison.status === COMPARE_STATUS.OK
      ? c.compare.live(comparison.network.shared_m, comparison.network.only_a_m, comparison.network.only_b_m)
      : compareAbstainLines(comparison).join(" ");
    return comparison;
  }

  function compareAbstainLines(comparison) {
    const c = t();
    const cc = c.compare;
    return comparison.reasons.map((reason) => {
      const text = cc.abstain[reason] || cc.abstain.ENGINE_CONTRACT_MISMATCH;
      const which = reason === ABSTAIN_REASON.ORIGIN_A ? "a" : reason === ABSTAIN_REASON.ORIGIN_B ? "b" : null;
      const status = which ? comparison.origins[which].status : null;
      // The engine's own reason for that origin, in its own words, when it has one.
      return status && c.abstain[status] ? `${text} ${cc.abstainOrigin(which.toUpperCase(), c.abstain[status])}` : text;
    });
  }

  function drawCompare(comparison) {
    const toLatLng = (x, y) => { const [lon, lat] = fromUtm30(x, y); return [lat, lon]; };
    const renderer = L.canvas({ padding: 0.3 });
    const circles = [comparison.query.a, comparison.query.b].map((o) => L.circle([o.lat, o.lon], {
      renderer: L.svg(), radius: comparison.query.max_m, color: "#444", weight: 1.5, dashArray: "4 6", fill: false, interactive: false, className: "reach-circle",
    }));
    for (const circle of circles) layers.addLayer(circle);
    // Exclusive first, shared on top: the three sets are disjoint, so nothing is hidden;
    // this only keeps the shared stroke crisp where strokes meet at a junction.
    for (const key of ["only_a", "only_b", "shared"]) {
      const lines = comparison.pieces[key].map(([x1, y1, x2, y2]) => [toLatLng(x1, y1), toLatLng(x2, y2)]);
      if (lines.length) layers.addLayer(L.polyline(lines, { renderer, ...COMPARE_STYLE[key], opacity: 0.9, interactive: false }));
    }
    layers.addTo(map);
    map.fitBounds(L.featureGroup(circles).getBounds(), padding());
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
        // The band is a notice, never a second figure and never a shape on the map:
        // the headline number stays the engine's nearest attachment (§5, rule 1).
        state.band?.report ? el("div", { class: "reach-band", role: "note", "data-band": "report" }, [
          el("p", { text: c.band.notice(
            fmt(state.band.nearest_facility.value_m),
            `${fmt(state.band.nearest_facility.min_m)} m`,
            state.band.nearest_facility.max_m === null ? c.band.beyond : `${fmt(state.band.nearest_facility.max_m)} m`,
          ) }),
          state.band.facilities_by_network.min !== state.band.facilities_by_network.max
            ? el("p", { text: c.band.counts(state.band.facilities_by_network.min, state.band.facilities_by_network.max) })
            : null,
          el("p", { class: "net-ev-muted", text: c.band.note }),
        ]) : null,
        // The measured figure, stated and not linked: the research measurement is isolated
        // from the application by an explicit test, so no file here may name it or point
        // at it. Its path is in NETWORK_REACH_V1.md §5 instead.
        el("p", { class: "net-ev-muted reach-pilot", text: c.band.pilot }),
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

  // One row of the comparison table: a label and a value, never a rank or a verdict.
  function compareRow(label, value, key) {
    return el("li", { class: "net-ev-row", "data-row": key }, [
      el("span", { class: "net-ev-row-label", text: label }),
      el("span", { class: "reach-compare-value", text: value }),
    ]);
  }

  function comparisonNodes(comparison) {
    const c = t();
    const cc = c.compare;
    if (comparison.status !== COMPARE_STATUS.OK) {
      return compareAbstainLines(comparison).map((text, i) => el("p", {
        class: "net-ev-abstain", role: "status", "data-reason": comparison.reasons[i], text,
      }));
    }
    const n = comparison.network;
    const b = comparison.between;
    const f = comparison.facilities;
    const d = comparison.differences;
    const km = (m) => cc.kmValue(fmt(m / 1000, 2));
    const metres = (m) => cc.metresValue(fmt(m, 0));
    const signed = (m) => `${m > 0 ? "+" : ""}${km(m)}`;
    const sideText = (side) => {
      if (!side || side.class === FACILITY_CLASS.NOT_EVALUABLE) return c.noMeasure;
      return side.network_m === null ? cc.beyond : `${Math.round(side.network_m)} m`;
    };
    const group = (key, rows) => (rows.length
      ? el("ul", { class: "net-ev-rows reach-compare-facilities", "data-group": key },
        rows.map((row) => el("li", { class: "net-ev-row", "data-id": row.id, text: cc.facilityRow(row, sideText(row.a), sideText(row.b)) })))
      : el("p", { class: "net-ev-muted", text: cc.none }));
    const lineGlyph = (style) => svg(`<line x1="1" y1="9" x2="17" y2="9" stroke="${style.color}" stroke-width="3.5"${style.dashArray ? ` stroke-dasharray="${style.dashArray}"` : ""}/>`);
    return [
      el("div", { class: "reach-compare-figures", "data-compare": "ok" }, [
        el("p", { class: "net-ev-subtitle", text: cc.network }),
        el("ul", { class: "net-ev-rows reach-compare" }, [
          compareRow(cc.labels.reached_a, km(n.reached_a_m), "reached_a"),
          compareRow(cc.labels.reached_b, km(n.reached_b_m), "reached_b"),
          compareRow(cc.labels.shared, km(n.shared_m), "shared"),
          compareRow(cc.labels.only_a, km(n.only_a_m), "only_a"),
          compareRow(cc.labels.only_b, km(n.only_b_m), "only_b"),
          compareRow(cc.labels.union, km(n.union_m), "union"),
          compareRow(cc.labels.overlap, n.shared_share_of_union_pct === null ? cc.noValue : cc.pctValue(fmt(n.shared_share_of_union_pct)), "overlap"),
        ]),
        el("p", { class: "net-ev-subtitle", text: cc.between }),
        el("ul", { class: "net-ev-rows reach-compare" }, [
          compareRow(cc.labels.straight, b.straight_m === null ? cc.noValue : metres(b.straight_m), "straight"),
          compareRow(cc.labels.network_between, b.network_beyond_limit ? cc.beyond : metres(b.network_m), "network_between"),
        ]),
        el("p", { class: "net-ev-subtitle", text: cc.facilities }),
        el("ul", { class: "net-ev-rows reach-compare" }, [
          compareRow(cc.labels.fac_shared, cc.countValue(f.counts.shared), "fac_shared"),
          compareRow(cc.labels.fac_only_a, cc.countValue(f.counts.only_a), "fac_only_a"),
          compareRow(cc.labels.fac_only_b, cc.countValue(f.counts.only_b), "fac_only_b"),
          compareRow(cc.labels.fac_not_evaluable, cc.countValue(f.counts.not_evaluable), "fac_not_evaluable"),
        ]),
        group("shared", f.shared),
        group("only_a", f.only_a),
        group("only_b", f.only_b),
        group("not_evaluable", f.not_evaluable),
        el("p", { class: "net-ev-subtitle", text: cc.differences }),
        el("ul", { class: "net-ev-rows reach-compare" }, [
          compareRow(cc.labels.diff_length, signed(d.reached_length_b_minus_a_m), "diff_length"),
          compareRow(cc.labels.diff_relative, d.reached_length_relative_to_a_pct === null ? cc.noValue : cc.pctValue(fmt(d.reached_length_relative_to_a_pct)), "diff_relative"),
          compareRow(cc.labels.diff_facilities, cc.countValue(d.facilities_by_network_b_minus_a), "diff_facilities"),
        ]),
        el("p", { class: "net-ev-muted reach-compare-norank", role: "note", text: cc.noRank }),
      ]),
      el("details", { class: "net-ev-details", "data-part": "compare-legend" }, [
        el("summary", { text: cc.legend }),
        el("ul", { class: "net-ev-method reach-compare-legend" }, [
          el("li", {}, [el("span", { class: "net-ev-glyph", html: lineGlyph(COMPARE_STYLE.shared) }), el("span", { text: cc.legendItems[0] })]),
          el("li", {}, [el("span", { class: "net-ev-glyph", html: lineGlyph(COMPARE_STYLE.only_a) }), el("span", { text: cc.legendItems[1] })]),
          el("li", {}, [el("span", { class: "net-ev-glyph", html: lineGlyph(COMPARE_STYLE.only_b) }), el("span", { text: cc.legendItems[2] })]),
          el("li", { text: cc.legendItems[3] }),
        ]),
        el("p", { class: "net-ev-muted", text: cc.noFacilityMarkers }),
        el("p", { class: "net-ev-muted", text: c.noPolygon }),
      ]),
    ];
  }

  function compareNodes() {
    const c = t();
    const cc = c.compare;
    const pointB = state.pointB;
    const outsideA = state.point && !covers(state.data.area.geometry, state.point.lon, state.point.lat);
    const outsideB = pointB && !covers(state.data.area.geometry, pointB.lon, pointB.lat);
    return [
      el("p", { class: "net-ev-muted", text: cc.intro }),
      el("p", { class: "net-ev-muted", text: cc.pointA }),
      el("div", { class: "reach-buttons" }, [
        el("button", { type: "button", id: "reachPickB", class: "reach-chip", "aria-pressed": state.picking === "b" ? "true" : "false", text: state.picking === "b" ? cc.pickingB : cc.pickB, onclick: () => setPicking(state.picking === "b" ? null : "b") }),
        el("button", { type: "button", id: "reachCentreB", class: "reach-chip", text: cc.centreB, onclick: () => setPoint("b", map.getCenter()) }),
      ]),
      el("p", { class: "net-ev-muted reach-point-b", text: pointB ? cc.pointB(pointB.lat.toFixed(5), pointB.lon.toFixed(5)) : cc.noPointB }),
      outsideB ? el("p", { class: "net-ev-abstain", role: "status", "data-reason": "OUTSIDE_AREA_B", text: cc.outsideB }) : null,
      el("button", {
        type: "button", id: "reachCompareRun", class: "net-ev-export reach-compare-run", text: cc.run,
        disabled: !state.point || !pointB || Boolean(outsideA) || Boolean(outsideB), onclick: computeCompare,
      }),
      ...(state.comparison ? comparisonNodes(state.comparison) : []),
      // Never exported, in either mode, while licence question 4b is open (§6.3).
      el("p", { class: "net-ev-muted reach-compare-export-off", "data-export": "disabled", text: cc.exportOff }),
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
        el("button", { type: "button", id: "reachPick", class: "reach-chip", "aria-pressed": state.picking === "a" ? "true" : "false", text: state.picking === "a" ? c.picking : c.pick, onclick: () => setPicking(state.picking === "a" ? null : "a") }),
        el("button", { type: "button", id: "reachCentre", class: "reach-chip", text: c.centre, onclick: () => setPoint("a", map.getCenter()) }),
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
      el("p", { class: "net-ev-subtitle", text: c.compare.step }),
      el("label", { class: "reach-compare-switch" }, [
        el("input", { id: "reachCompareToggle", type: "checkbox", checked: state.compare, onchange: (event) => setCompare(event.target.checked) }),
        el("span", { text: c.compare.toggle }),
      ]),
      ...(state.compare ? compareNodes().filter(Boolean) : []),
      offerUrbanWhatIf && URBAN_WHAT_IF_BETA_ENABLED && !local ? el("p", { class: "net-ev-muted" }, [
        el("a", { id: "reachUrbanWhatIf", href: lang() === "en" ? "urban-what-if/?lang=en" : "urban-what-if/",
          text: lang() === "en" ? "Test an intervention" : "Evaluar una intervención" }),
      ]) : null,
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
      if (state.compare && markerB && state.pointB) markerB.addTo(map);
      syncOriginIcons();
      if (state.result?.status === STATUS.OK) draw(state.result);
      if (state.comparison?.status === COMPARE_STATUS.OK) drawCompare(state.comparison);
    } else {
      state.picking = false;
      map.getContainer().classList.remove("reach-picking");
      layers.clearLayers();
      layers.remove();
      outline.remove();
      marker?.remove();
      markerB?.remove();
      syncAttribution();
    }
    render();
  }

  railInput.addEventListener("change", () => setOn(railInput.checked));
  // The two research cards share a corner: opening Network Evidence closes this one.
  document.getElementById("netEvToggle")?.addEventListener("change", (event) => { if (event.target.checked && state.on) setOn(false); });
  new MutationObserver(() => {
    if (state.on && state.result?.status === STATUS.OK) { layers.clearLayers(); draw(state.result); }
    if (state.on && state.comparison?.status === COMPARE_STATUS.OK) { layers.clearLayers(); drawCompare(state.comparison); }
    syncAttribution();
    render();
  })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  render();

  return {
    setOn,
    setPoint: (lat, lon) => setPoint("a", L.latLng(lat, lon)),
    setPointB: (lat, lon) => setPoint("b", L.latLng(lat, lon)),
    setDistance,
    setCompare,
    cancelPicking,
    compute,
    computeCompare,
    exportDossier,
    snapshot: () => ({
      mode, on: state.on, status: state.status, point: state.point, pointB: state.pointB, distance: state.distance, picking: state.picking,
      compare: state.compare, minimised: floating.minimised, timings: { ...state.timings },
      result: state.result ? { status: state.result.status, summary: state.result.summary || null, facilities: state.result.facilities?.map(({ id, class: cls, straight_m, network_m }) => ({ id, class: cls, straight_m, network_m })) || [], pieces: state.result.pieces?.length || 0 } : null,
      band: state.band ? { report: state.band.report, tolerance_m: state.band.tolerance_m, threshold_m: state.band.threshold_m, candidates: state.band.candidates, nearest_facility: state.band.nearest_facility, facilities_by_network: state.band.facilities_by_network } : null,
      comparison: state.comparison
        ? {
          status: state.comparison.status, reasons: state.comparison.reasons || null, query: state.comparison.query,
          network: state.comparison.network || null, between: state.comparison.between || null,
          facility_counts: state.comparison.facilities?.counts || null, differences: state.comparison.differences || null,
          pieces: state.comparison.pieces ? { shared: state.comparison.pieces.shared.length, only_a: state.comparison.pieces.only_a.length, only_b: state.comparison.pieces.only_b.length } : null,
        }
        : null,
    }),
  };
}
