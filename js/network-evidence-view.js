// Network Evidence Level 1 — browser view (DOM + Leaflet). Loaded by js/app.js
// ONLY when the staging flag is on (loopback / private-LAN host AND
// ?networkEvidence=1). Every number it shows comes from js/network-evidence.js
// reading the artifact; this file only renders and wires controls.
import {
  buildNetworkDossier, describePortal, dossierFileName, MUNICIPAL_THRESHOLD_M, portalsInClass,
  summarize, THRESHOLDS_M, validateArtifact,
} from "./network-evidence.js";

const MANIFEST_URL = "data/network/manifest.json";
// Short on-map credit (OSMF attribution guideline: "OpenStreetMap" linked to the
// copyright page, near the map). The full credit, incl. the municipal CC BY 4.0
// sources, sits in the card and in every export.
const MAP_ATTRIBUTION = 'Red peatonal: <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> (ODbL)';

const COPY = {
  es: {
    railLabel: "Evidencia de red · brecha de proximidad (piloto)",
    railNote: "experimental · solo local",
    title: "Brecha de proximidad",
    close: "Cerrar evidencia de red",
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
    hintRoad: (h) => `La línea recta cruza a nivel una vía excluida de la red peatonal (${h.highway}${h.label ? ` · ${h.label}` : ""}).`,
    hintNone: "Sin indicio de barrera en los atributos disponibles (el extracto no contiene ferrocarril, ríos, vallas ni recintos).",
    hintSensitive: { STEPS: "cambia si se excluyen escaleras", ACCESS_RESTRICTIONS: "cambia si se ignoran las restricciones de acceso", SNAPPING_TOLERANCE: "cambia con un ajuste a la red de 50 m", FACILITY_CATCHMENT: "cambia con un entorno de IDB de 500 m", OTHER: "cambia en otra variante" },
    hintCaveat: "Un indicio es una hipótesis comprobable, no la causa de la discrepancia.",
    classLabel: { IN_BOTH: "Dentro por ambos", GAP: "Brecha", OUTSIDE: "Fuera", NOT_EVALUABLE: "No evaluable" },
    robustLabel: { ROBUST: "robusta", SENSITIVE: "sensible", NOT_EVALUABLE: "—" },
    gapList: (n) => `Portales con brecha (${n})`,
    method: "Método, fuentes y límites",
    methodItems: (a) => [
      `Orígenes: ${a.ledger.origins_total} portales oficiales (callejero 213605, CC BY 4.0). Unidad: portal, no residentes.`,
      `Destinos: ${a.category.access_points ?? a.facilities.length} puntos de acceso IDB (registro 200215, CC BY 4.0; ${a.category.records_in_catchment ?? "—"} filas = subinstalaciones). Coordenada publicada, no entrada verificada.`,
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
    title: "Proximity gap",
    close: "Close network evidence",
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
    hintRoad: (h) => `The straight line crosses, at grade, a way excluded from the walking network (${h.highway}${h.label ? ` · ${h.label}` : ""}).`,
    hintNone: "No barrier hint in the available attributes (the extract holds no railways, rivers, fences or enclosures).",
    hintSensitive: { STEPS: "changes if steps are excluded", ACCESS_RESTRICTIONS: "changes if access restrictions are ignored", SNAPPING_TOLERANCE: "changes with a 50 m snapping tolerance", FACILITY_CATCHMENT: "changes with a 500 m IDB catchment", OTHER: "changes in another variant" },
    hintCaveat: "A hint is a testable hypothesis, not the cause of the discrepancy.",
    classLabel: { IN_BOTH: "Within both", GAP: "Gap", OUTSIDE: "Outside", NOT_EVALUABLE: "Not evaluable" },
    robustLabel: { ROBUST: "robust", SENSITIVE: "sensitive", NOT_EVALUABLE: "—" },
    gapList: (n) => `Portals with a gap (${n})`,
    method: "Method, sources and limits",
    methodItems: (a) => [
      `Origins: ${a.ledger.origins_total} official address portals (callejero 213605, CC BY 4.0). Unit: portal, not residents.`,
      `Destinations: ${a.category.access_points ?? a.facilities.length} IDB access points (register 200215, CC BY 4.0; ${a.category.records_in_catchment ?? "—"} rows = sub-installations). Published coordinate, not a verified entrance.`,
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

export function mountNetworkEvidence({ map, L, getDeploymentCommit }) {
  const state = { on: false, threshold: MUNICIPAL_THRESHOLD_M, artifact: null, manifest: null, entry: null, sha: null, selected: null, status: null, layers: null, highlight: null };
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

  function railCopy() {
    railText.textContent = t().railLabel;
    railNote.textContent = t().railNote;
  }

  async function load() {
    state.status = "LOADING";
    render();
    try {
      const manifestResponse = await fetch(MANIFEST_URL, { cache: "no-store" });
      if (!manifestResponse.ok) throw Object.assign(new Error("manifest"), { code: "NO_MANIFEST" });
      state.manifest = await manifestResponse.json();
      state.entry = state.manifest.areas[0];
      const artifactResponse = await fetch(state.entry.artifact_path, { cache: "no-store" });
      if (!artifactResponse.ok) throw Object.assign(new Error("artifact"), { code: "NOT_BUILT" });
      const buffer = await artifactResponse.arrayBuffer();
      state.sha = await sha256Hex(buffer);
      if (state.sha !== state.entry.artifact_sha256) throw Object.assign(new Error("sha"), { code: "FINGERPRINT" });
      try {
        state.artifact = validateArtifact(JSON.parse(new TextDecoder().decode(buffer)));
      } catch (error) {
        console.error(error);
        throw Object.assign(new Error("invalid"), { code: "INVALID" });
      }
      state.status = "READY";
      drawLayers();
    } catch (error) {
      state.status = error.code || "INVALID";
      state.artifact = null;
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

  function clearLayers() {
    if (state.layers) { map.removeLayer(state.layers); state.layers = null; }
    if (state.highlight) { map.removeLayer(state.highlight); state.highlight = null; }
    if (map.attributionControl) map.attributionControl.removeAttribution(MAP_ATTRIBUTION);
  }

  function frame() {
    if (!state.artifact) return;
    const bounds = L.latLngBounds(state.artifact.portals.map((p) => [p.lat, p.lon]));
    // Keep the area clear of the floating panel: beside it on desktop, above it on phones.
    const mapBox = map.getContainer().getBoundingClientRect();
    const box = panel.hidden ? null : panel.getBoundingClientRect();
    const options = { maxZoom: 17, paddingTopLeft: [32, 32], paddingBottomRight: [32, 32] };
    if (box && window.innerWidth > 850) {
      options.paddingTopLeft = [Math.max(32, box.right - mapBox.left + 16), 32];
      const side = document.getElementById("analysisPanel");
      const sideBox = side && !side.hidden ? side.getBoundingClientRect() : null;
      if (sideBox && sideBox.width && sideBox.left < mapBox.right) options.paddingBottomRight = [Math.max(32, mapBox.right - sideBox.left + 16), 32];
    } else if (box) options.paddingBottomRight = [32, Math.max(32, mapBox.bottom - box.top + 16)];
    map.fitBounds(bounds, options);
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
    render();
    const s = state.artifact ? summarize(state.artifact, value) : null;
    if (s) live.textContent = `${value} m: ${t().classLabel.GAP} ${s.gap}`;
  }

  function exportDossier() {
    const note = panel.querySelector(".net-ev-export-note");
    Promise.resolve(getDeploymentCommit ? getDeploymentCommit() : null).then((commit) => {
      const dossier = buildNetworkDossier({
        artifact: state.artifact, manifestEntry: state.entry, artifactSha256: state.sha, thresholdM: state.threshold,
        selectedPortalId: state.selected, deploymentCommit: commit, exportedAt: new Date().toISOString(),
        url: window.location.href, language: lang(),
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
      for (const h of p.barrier_hints) hints.append(el("li", { text: c.hintRoad(h) }));
      for (const s of p.sensitivity) hints.append(el("li", { text: `${c.classLabel[p.class]} → ${c.classLabel[s.class]}: ${c.hintSensitive[s.decision] || c.hintSensitive.OTHER}` }));
      if (!p.barrier_hints.length && p.class === "GAP") hints.append(el("li", { text: c.hintNone }));
      if (hints.childElementCount) box.append(el("p", { class: "net-ev-subtitle", text: c.hints }), hints, el("p", { class: "net-ev-muted", text: c.hintCaveat }));
    }
    return box;
  }

  function render() {
    const c = t();
    railCopy();
    panel.hidden = !state.on;
    if (!state.on) return;
    panel.replaceChildren();
    const head = el("div", { class: "net-ev-head" }, [
      el("h2", { id: "netEvTitle", class: "net-ev-title", text: c.title }),
      el("button", { type: "button", class: "net-ev-close", "aria-label": c.close, onclick: () => setOn(false), html: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>' }),
    ]);
    panel.append(head);
    if (state.status === "LOADING") { panel.append(el("p", { class: "net-ev-muted", role: "status", text: c.loading })); return; }
    if (state.status !== "READY") {
      panel.append(el("p", { class: "net-ev-abstain", role: "status", "data-reason": state.status, text: c.abstain[state.status] || c.abstain.INVALID }));
      return;
    }
    const a = state.artifact;
    if (a.kind === "SYNTHETIC_FIXTURE") panel.append(el("p", { class: "net-ev-fixture", role: "note", text: c.fixture }));
    const label = lang() === "en" ? a.category.label_en : a.category.label_es;
    panel.append(el("div", { class: "net-ev-scope" }, [
      el("p", {}, [el("span", { class: "net-ev-k", text: `${c.area}: ` }), el("b", { text: `${a.area.name} (${a.area.code}) · ${a.area.district}` }), " ",
        el("button", { type: "button", class: "net-ev-link", text: c.frame, onclick: frame })]),
      el("p", {}, [el("span", { class: "net-ev-k", text: `${c.category}: ` }), el("span", { text: label })]),
    ]));
    const fieldset = el("fieldset", { class: "net-ev-thresholds" }, [el("legend", { text: c.threshold })]);
    for (const value of THRESHOLDS_M) {
      const id = `netEvT${value}`;
      fieldset.append(el("input", { type: "radio", name: "netEvThreshold", id, value, checked: value === state.threshold, onchange: () => setThreshold(value) }),
        el("label", { for: id, text: `${value} m` }));
    }
    panel.append(fieldset);
    panel.append(el("p", { class: "net-ev-muted net-ev-threshold-note", text: state.threshold === MUNICIPAL_THRESHOLD_M ? c.municipal : c.sensitivityThreshold(state.threshold) }));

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
      el("summary", { text: `${c.fitness}: ${f.verdict}` }),
      el("p", { text: c.fitnessLine(f) }),
      el("p", { text: c.fitnessStrict(f.strict_pedestrian.measured_pct_of_total) }),
    ]));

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

  function setOn(on) {
    state.on = on;
    railInput.checked = on;
    if (on && !state.artifact) load();
    else if (on) { drawLayers(); render(); }
    else { clearLayers(); render(); }
  }

  railInput.addEventListener("change", () => setOn(railInput.checked));
  new MutationObserver(() => { if (state.on && state.status === "READY") { clearLayers(); drawLayers(); } render(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  railCopy();

  return {
    setOn,
    select,
    setThreshold,
    snapshot: () => ({
      on: state.on, status: state.status, threshold: state.threshold, selected: state.selected,
      kind: state.artifact ? state.artifact.kind : null,
      summary: state.artifact ? summarize(state.artifact, state.threshold) : null,
      layerCount: state.layers ? state.layers.getLayers().length : 0,
      // What the map actually drew, per class, for the consistency check against the card.
      drawnByClass: state.layers ? { ...state.drawnByClass } : null,
      inspectorClass: panel.querySelector(".net-ev-class") ? panel.querySelector(".net-ev-class").dataset.class : null,
    }),
  };
}
