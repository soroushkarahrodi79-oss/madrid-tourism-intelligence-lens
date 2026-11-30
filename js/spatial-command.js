// Spatial command contract — pure, versioned (Lens command initiative, Gate 1).
//
// WHAT THIS IS. A closed, structured command protocol for a small set of Lens
// operations the application ALREADY supports by hand: frame a place, place a
// Lens, set a Lens radius, and place both Lenses for a circle comparison. It is
// the deterministic core a future input modality could sit on top of.
//
// WHAT THIS IS NOT. There is no voice control, no natural-language parsing, no
// language model, no assistant and no input surface here or anywhere in Gate 1.
// A command is a plain object built by code; nothing in this file reads text a
// person typed or said. (Gate 2 adds js/nl-command.js and a typed panel ON TOP of
// this contract; this file is unchanged and still reads no text.) The no-assistant contract in docs/CLAIMS_AND_LIMITATIONS.md
// is unchanged.
//
// THIS MODULE IS PURE: no DOM, no Leaflet, no fetch, no clock, no `window`. It has
// two stages, and the app adapter (js/app.js) adds only the third:
//   1. validateSpatialCommand(input)          — structure, types, limits.
//   2. planSpatialCommand(command, context)   — preconditions against a plain
//      snapshot of the app, area resolution through a supplied resolver, and the
//      complete target state. Planning cannot mutate anything: it only reads.
//   3. (app.js) execute the plan through the app's own Lens controls.
//
// IT IS NOT A SECOND GIS ENGINE. It computes no distance, no containment, no
// indicator and no reading. Official geometry and the interior point a Lens is
// placed on come from the resolver the app supplies (the unified geographic
// search, js/geo-search.js); every reading is recomputed by the app afterwards.
//
// FAIL-SAFE, NEVER FAIL-SILENT. Nothing is coerced. A radius of "750", 120 or
// 6000, an unknown field, an unknown action, a non-finite coordinate or a point
// outside the Madrid window is REJECTED with a reason code, never snapped or
// clamped into a plausible-but-different command.

const SPATIAL_COMMAND_VERSION = 1;

const SPATIAL_COMMAND_ACTIONS = Object.freeze([
  "navigate_to_location",
  "set_lens_location",
  "set_lens_radius",
  "compare_locations",
]);

// Cartographic controls (Command 2.0 Gate 2). A SEPARATE protocol version, so a
// version-1 command means exactly what it meant before: each action belongs to
// exactly one version, and the wrong pairing is refused.
const SPATIAL_COMMAND_CARTO_VERSION = 2;
const SPATIAL_COMMAND_CARTO_ACTIONS = Object.freeze([
  "set_mode",
  "set_lens_b",
  "select_lens",
  "set_layer",
  "set_basemap",
]);
// Network Evidence queries (Level 2A). A third protocol version, for the same
// reason: versions 1 and 2 keep their exact meaning. These ask the published
// aggregate for what the Network Evidence panel already shows; the barrio list
// and the thresholds are the artifact's own, supplied in the context.
const SPATIAL_COMMAND_EVIDENCE_VERSION = 3;
const SPATIAL_COMMAND_EVIDENCE_ACTIONS = Object.freeze([
  "show_network_evidence",
  "compare_network_evidence",
  "export_network_evidence",
]);
const SPATIAL_COMMAND_NETWORK_TOPICS = Object.freeze(["summary", "gap", "robustness", "not_evaluable", "method"]);

// The values of #basemapSelect. PNOA, historical and 3D imagery are not base maps.
const SPATIAL_COMMAND_BASEMAPS = Object.freeze(["light", "satellite", "dark"]);

const SPATIAL_COMMAND_STATUS = Object.freeze({
  APPLIED: "applied",
  NO_CHANGE: "no_change",
  REJECTED: "rejected",
  FAILED: "failed",
});

// Every reason a command can be refused or fail. Stable strings: a caller may
// branch on them, so they are part of the contract.
const SPATIAL_COMMAND_ERROR = Object.freeze({
  // structure
  INVALID_COMMAND: "INVALID_COMMAND",
  MISSING_FIELD: "MISSING_FIELD",
  UNKNOWN_FIELD: "UNKNOWN_FIELD",
  INVALID_TYPE: "INVALID_TYPE",
  UNSUPPORTED_VERSION: "UNSUPPORTED_VERSION",
  UNKNOWN_ACTION: "UNKNOWN_ACTION",
  INVALID_LENS: "INVALID_LENS",
  INVALID_LOCATION_TYPE: "INVALID_LOCATION_TYPE",
  INVALID_COORDINATES: "INVALID_COORDINATES",
  COORDINATES_OUT_OF_BOUNDS: "COORDINATES_OUT_OF_BOUNDS",
  INVALID_AREA_ID: "INVALID_AREA_ID",
  INVALID_RADIUS: "INVALID_RADIUS",
  RADIUS_OUT_OF_RANGE: "RADIUS_OUT_OF_RANGE",
  RADIUS_OFF_STEP: "RADIUS_OFF_STEP",
  INVALID_ZOOM: "INVALID_ZOOM",
  INVALID_MODE: "INVALID_MODE",
  INVALID_LAYER: "INVALID_LAYER",
  INVALID_BASEMAP: "INVALID_BASEMAP",
  UNSUPPORTED_FIELD_COMBINATION: "UNSUPPORTED_FIELD_COMBINATION",
  // application state
  ZOOM_OUT_OF_RANGE: "ZOOM_OUT_OF_RANGE",
  GEOGRAPHY_NOT_READY: "GEOGRAPHY_NOT_READY",
  AREA_NOT_FOUND: "AREA_NOT_FOUND",
  AREA_TYPE_NOT_SUPPORTED: "AREA_TYPE_NOT_SUPPORTED",
  AREA_INTERIOR_POINT_UNAVAILABLE: "AREA_INTERIOR_POINT_UNAVAILABLE",
  MODE_NOT_SUPPORTED: "MODE_NOT_SUPPORTED",
  LENS_B_NOT_ENABLED: "LENS_B_NOT_ENABLED",
  COMPARE_SCOPE_AMBITO: "COMPARE_SCOPE_AMBITO",
  HISTORICAL_COMPARISON_ACTIVE: "HISTORICAL_COMPARISON_ACTIVE",
  GEOMETRY_NOT_CIRCLE: "GEOMETRY_NOT_CIRCLE",
  GEOMETRY_EDIT_IN_PROGRESS: "GEOMETRY_EDIT_IN_PROGRESS",
  LAYER_UNAVAILABLE: "LAYER_UNAVAILABLE",
  LAYER_NOT_READY: "LAYER_NOT_READY",
  // Network Evidence
  INVALID_TOPIC: "INVALID_TOPIC",
  INVALID_THRESHOLD: "INVALID_THRESHOLD",
  NETWORK_EVIDENCE_UNAVAILABLE: "NETWORK_EVIDENCE_UNAVAILABLE",
  NETWORK_EVIDENCE_NOT_READY: "NETWORK_EVIDENCE_NOT_READY",
  NETWORK_AREA_NOT_A_BARRIO: "NETWORK_AREA_NOT_A_BARRIO",
  NETWORK_AREA_NOT_EVALUATED: "NETWORK_AREA_NOT_EVALUATED",
  NETWORK_AREA_REQUIRED: "NETWORK_AREA_REQUIRED",
  NETWORK_THRESHOLD_NOT_SUPPORTED: "NETWORK_THRESHOLD_NOT_SUPPORTED",
  NETWORK_SAME_AREA: "NETWORK_SAME_AREA",
  // execution
  EXECUTION_FAILED: "EXECUTION_FAILED",
  EXECUTION_STATE_MISMATCH: "EXECUTION_STATE_MISMATCH",
});

// Facts a receipt states about what was executed. Never an analytical value.
const SPATIAL_COMMAND_NOTE = Object.freeze({
  // A Lens placed from an official area is a CIRCLE on a verified interior point
  // of that area — not the area, and no whole-area figure applies to it.
  LENS_CIRCLE_NOT_AREA: "LENS_CIRCLE_NOT_AREA",
  MODE_CHANGED: "MODE_CHANGED",
  ACTIVE_LENS_CHANGED: "ACTIVE_LENS_CHANGED",
  // Enabling Lens B for the first time starts it at Lens A's radius (the app's
  // own rule, js/lens.js initializeLensBRadius) when the command gives none.
  LENS_B_RADIUS_FROM_LENS_A: "LENS_B_RADIUS_FROM_LENS_A",
  // A moved centre invalidates a captured radius-sensitivity baseline (the app's
  // own rule); the command does not keep or fake it.
  CENTRE_MOVED: "CENTRE_MOVED",
  // Cartographic side effects, each one something the manual control also does.
  LENS_B_WILL_BE_ENABLED: "LENS_B_WILL_BE_ENABLED",
  LENS_B_WILL_BE_DISABLED: "LENS_B_WILL_BE_DISABLED",
  LEAVES_COMPARE_MODE: "LEAVES_COMPARE_MODE",
  METRIC_FOCUS_CLEARED: "METRIC_FOCUS_CLEARED",
  BASELINE_DISCARDED: "BASELINE_DISCARDED",
  AMBITO_COMPARISON_HIDDEN: "AMBITO_COMPARISON_HIDDEN",
  PLANNING_EXPLORER_CLEARED: "PLANNING_EXPLORER_CLEARED",
  DRAWN_SHAPES_KEPT: "DRAWN_SHAPES_KEPT",
  LAYER_DISPLAY_ONLY: "LAYER_DISPLAY_ONLY",
  LAYER_CONTEXT_ONLY: "LAYER_CONTEXT_ONLY",
  LAYER_RAIL_INCLUDES_CERCANIAS: "LAYER_RAIL_INCLUDES_CERCANIAS",
  LAYER_HATI_RESEARCH: "LAYER_HATI_RESEARCH",
  LAYER_PEDESTRIAN_READING: "LAYER_PEDESTRIAN_READING",
  LAYER_LICENCE_REGISTER: "LAYER_LICENCE_REGISTER",
  LAYER_LOADS_DATA: "LAYER_LOADS_DATA",
  BASEMAP_DISPLAY_ONLY: "BASEMAP_DISPLAY_ONLY",
  BASEMAP_SERVES_OSM: "BASEMAP_SERVES_OSM",
  PNOA_COVERS_BASEMAP: "PNOA_COVERS_BASEMAP",
});

const SPATIAL_COMMAND_LENSES = Object.freeze(["A", "B"]);
const SPATIAL_COMMAND_AREA_TYPES = Object.freeze(["MUNICIPALITY", "DISTRICT", "BARRIO", "AMBITO"]);
// The municipality has no interior point a Lens could honestly stand for; the
// manual "Analyze with Lens" action refuses it for the same reason.
const SPATIAL_COMMAND_LENS_AREA_TYPES = Object.freeze(["DISTRICT", "BARRIO", "AMBITO"]);
const SPATIAL_COMMAND_AREA_ID = /^(MUNICIPALITY|DISTRICT|BARRIO|AMBITO):[A-Za-z0-9][A-Za-z0-9./-]{0,39}$/;

// The camera framing of the manual "View on map" action (js/app.js
// showGeoSearchOnMap), so a framed area is framed identically.
const SPATIAL_COMMAND_FIT = Object.freeze({ paddingPx: 32, maxZoom: 15 });

// Limits are the app's OWN rules, read from the modules that define them, never
// restated: js/lens.js (radius) and js/evidence-url.js (the Madrid window a Lens
// centre may occupy). In the browser both are classic scripts loaded earlier.
const SPATIAL_COMMAND_RADIUS = typeof LENS_RADIUS !== "undefined" ? LENS_RADIUS : require("./lens.js").LENS_RADIUS;
const SPATIAL_COMMAND_BOUNDS = typeof LENS_SPATIAL_BOUNDS !== "undefined" ? LENS_SPATIAL_BOUNDS : require("./evidence-url.js").LENS_SPATIAL_BOUNDS;
// The layer catalog and the mode list are likewise the app's own.
const SPATIAL_COMMAND_LAYERS = typeof EVIDENCE_URL_LAYERS !== "undefined" ? EVIDENCE_URL_LAYERS : require("./evidence-url.js").EVIDENCE_URL_LAYERS;
const SPATIAL_COMMAND_MODES = typeof MODES !== "undefined" ? MODES : require("./modes.js").MODES;

// Exact field sets per action. Anything else is UNKNOWN_FIELD.
const SPATIAL_COMMAND_FIELDS = Object.freeze({
  navigate_to_location: Object.freeze({ required: ["version", "action", "location"], optional: ["zoom"] }),
  set_lens_location: Object.freeze({ required: ["version", "action", "lens", "location"], optional: [] }),
  set_lens_radius: Object.freeze({ required: ["version", "action", "lens", "radiusM"], optional: [] }),
  compare_locations: Object.freeze({ required: ["version", "action", "a", "b"], optional: [] }),
  set_mode: Object.freeze({ required: ["version", "action", "mode"], optional: [] }),
  set_lens_b: Object.freeze({ required: ["version", "action", "enabled"], optional: [] }),
  select_lens: Object.freeze({ required: ["version", "action", "lens"], optional: [] }),
  set_layer: Object.freeze({ required: ["version", "action", "layer", "visible"], optional: [] }),
  set_basemap: Object.freeze({ required: ["version", "action", "basemap"], optional: [] }),
  show_network_evidence: Object.freeze({ required: ["version", "action", "topic"], optional: ["area", "thresholdM"] }),
  compare_network_evidence: Object.freeze({ required: ["version", "action", "a", "b"], optional: ["thresholdM"] }),
  export_network_evidence: Object.freeze({ required: ["version", "action"], optional: ["area", "thresholdM"] }),
});
const SPATIAL_COMMAND_SIDE_FIELDS = Object.freeze({ required: ["location"], optional: ["radiusM"] });
const SPATIAL_COMMAND_LOCATION_FIELDS = Object.freeze({
  coordinates: Object.freeze({ required: ["type", "lat", "lon"], optional: [] }),
  official_area: Object.freeze({ required: ["type", "id"], optional: [] }),
});

// ------------------------------------------------------------------ helpers

function spatialCommandError(code, field, detail) {
  const error = { code, field: field || null };
  if (detail !== undefined) error.detail = detail;
  return Object.freeze({ ok: false, error: Object.freeze(error) });
}

function spatialCommandIsRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function spatialCommandOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// Exact key-set check. Required first (so a missing field is reported as such),
// then any extra key. Returns an error result or null.
function spatialCommandCheckFields(record, spec, path) {
  for (const key of spec.required) {
    if (!spatialCommandOwn(record, key) || record[key] === undefined) return spatialCommandError(SPATIAL_COMMAND_ERROR.MISSING_FIELD, path + key);
  }
  const allowed = new Set([...spec.required, ...spec.optional]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return spatialCommandError(SPATIAL_COMMAND_ERROR.UNKNOWN_FIELD, path + key);
  }
  return null;
}

function spatialCommandCheckRadius(value, field) {
  if (typeof value !== "number" || !Number.isFinite(value)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_RADIUS, field);
  const { minM, maxM, stepM } = SPATIAL_COMMAND_RADIUS;
  if (value < minM || value > maxM) return spatialCommandError(SPATIAL_COMMAND_ERROR.RADIUS_OUT_OF_RANGE, field, { minM, maxM });
  if ((value - minM) % stepM !== 0) return spatialCommandError(SPATIAL_COMMAND_ERROR.RADIUS_OFF_STEP, field, { stepM });
  return null;
}

function spatialCommandInBounds(lat, lon) {
  const b = SPATIAL_COMMAND_BOUNDS;
  return lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon;
}

// -> { location } | { result: error }
function spatialCommandCheckLocation(value, path) {
  const parent = path.slice(0, -1);
  if (!spatialCommandIsRecord(value)) return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_TYPE, parent) };
  if (!spatialCommandOwn(value, "type") || value.type === undefined) return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.MISSING_FIELD, path + "type") };
  const spec = typeof value.type === "string" && spatialCommandOwn(SPATIAL_COMMAND_LOCATION_FIELDS, value.type) ? SPATIAL_COMMAND_LOCATION_FIELDS[value.type] : null;
  if (!spec) return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_LOCATION_TYPE, path + "type") };
  const fieldError = spatialCommandCheckFields(value, spec, path);
  if (fieldError) return { result: fieldError };
  if (value.type === "coordinates") {
    for (const key of ["lat", "lon"]) {
      if (typeof value[key] !== "number" || !Number.isFinite(value[key])) {
        return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_COORDINATES, path + key) };
      }
    }
    if (!spatialCommandInBounds(value.lat, value.lon)) {
      return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.COORDINATES_OUT_OF_BOUNDS, parent, { ...SPATIAL_COMMAND_BOUNDS }) };
    }
    return { location: Object.freeze({ type: "coordinates", lat: value.lat, lon: value.lon }) };
  }
  if (typeof value.id !== "string" || !SPATIAL_COMMAND_AREA_ID.test(value.id)) {
    return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_AREA_ID, path + "id") };
  }
  return { location: Object.freeze({ type: "official_area", id: value.id }) };
}

function spatialCommandCheckLens(value, field) {
  if (typeof value !== "string" || !SPATIAL_COMMAND_LENSES.includes(value)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_LENS, field);
  return null;
}

function spatialCommandVersionOf(action) {
  if (SPATIAL_COMMAND_EVIDENCE_ACTIONS.includes(action)) return SPATIAL_COMMAND_EVIDENCE_VERSION;
  return SPATIAL_COMMAND_CARTO_ACTIONS.includes(action) ? SPATIAL_COMMAND_CARTO_VERSION : SPATIAL_COMMAND_VERSION;
}

// Structure only: which barrios are evaluated and which thresholds exist is
// application state, judged by the planner.
function validateEvidenceCommand(input) {
  const command = { version: SPATIAL_COMMAND_EVIDENCE_VERSION, action: input.action };
  if (input.action === "show_network_evidence") {
    if (!SPATIAL_COMMAND_NETWORK_TOPICS.includes(input.topic)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_TOPIC, "topic");
    command.topic = input.topic;
  }
  for (const key of input.action === "compare_network_evidence" ? ["a", "b"] : ["area"]) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== "string" || !SPATIAL_COMMAND_AREA_ID.test(input[key])) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_AREA_ID, key);
    command[key] = input[key];
  }
  if (input.thresholdM !== undefined) {
    if (typeof input.thresholdM !== "number" || !Number.isFinite(input.thresholdM)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_THRESHOLD, "thresholdM");
    command.thresholdM = input.thresholdM;
  }
  return Object.freeze({ ok: true, command: Object.freeze(command) });
}

// ------------------------------------------------------------------ stage 1

// validateSpatialCommand(input) -> { ok: true, command } | { ok: false, error }
// `command` is a NEW frozen object holding only the contract's fields, so nothing
// the caller attached can travel further.
function validateSpatialCommand(input) {
  if (!spatialCommandIsRecord(input)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_COMMAND, null);
  if (!spatialCommandOwn(input, "version") || input.version === undefined) return spatialCommandError(SPATIAL_COMMAND_ERROR.MISSING_FIELD, "version");
  if (typeof input.version !== "number") return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_TYPE, "version");
  const versions = [SPATIAL_COMMAND_VERSION, SPATIAL_COMMAND_CARTO_VERSION, SPATIAL_COMMAND_EVIDENCE_VERSION];
  if (!versions.includes(input.version)) return spatialCommandError(SPATIAL_COMMAND_ERROR.UNSUPPORTED_VERSION, "version", { supported: versions });
  if (!spatialCommandOwn(input, "action") || input.action === undefined) return spatialCommandError(SPATIAL_COMMAND_ERROR.MISSING_FIELD, "action");
  const carto = SPATIAL_COMMAND_CARTO_ACTIONS.includes(input.action);
  const evidence = SPATIAL_COMMAND_EVIDENCE_ACTIONS.includes(input.action);
  if (typeof input.action !== "string" || (!carto && !evidence && !SPATIAL_COMMAND_ACTIONS.includes(input.action))) {
    return spatialCommandError(SPATIAL_COMMAND_ERROR.UNKNOWN_ACTION, "action");
  }
  const action = input.action;
  const version = spatialCommandVersionOf(action);
  if (input.version !== version) return spatialCommandError(SPATIAL_COMMAND_ERROR.UNSUPPORTED_VERSION, "version", { supported: [version] });
  const fieldError = spatialCommandCheckFields(input, SPATIAL_COMMAND_FIELDS[action], "");
  if (fieldError) return fieldError;
  if (evidence) return validateEvidenceCommand(input);

  if (action === "navigate_to_location") {
    const loc = spatialCommandCheckLocation(input.location, "location.");
    if (loc.result) return loc.result;
    const command = { version: SPATIAL_COMMAND_VERSION, action, location: loc.location };
    if (spatialCommandOwn(input, "zoom") && input.zoom !== undefined) {
      if (loc.location.type !== "coordinates") return spatialCommandError(SPATIAL_COMMAND_ERROR.UNSUPPORTED_FIELD_COMBINATION, "zoom");
      if (typeof input.zoom !== "number" || !Number.isInteger(input.zoom)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_ZOOM, "zoom");
      command.zoom = input.zoom;
    }
    return Object.freeze({ ok: true, command: Object.freeze(command) });
  }

  if (action === "set_lens_location") {
    const lensError = spatialCommandCheckLens(input.lens, "lens");
    if (lensError) return lensError;
    const loc = spatialCommandCheckLocation(input.location, "location.");
    if (loc.result) return loc.result;
    return Object.freeze({ ok: true, command: Object.freeze({ version: SPATIAL_COMMAND_VERSION, action, lens: input.lens, location: loc.location }) });
  }

  if (action === "set_lens_radius") {
    const lensError = spatialCommandCheckLens(input.lens, "lens");
    if (lensError) return lensError;
    const radiusError = spatialCommandCheckRadius(input.radiusM, "radiusM");
    if (radiusError) return radiusError;
    return Object.freeze({ ok: true, command: Object.freeze({ version: SPATIAL_COMMAND_VERSION, action, lens: input.lens, radiusM: input.radiusM }) });
  }

  if (carto) {
    const accept = (fields) => Object.freeze({ ok: true, command: Object.freeze({ version, action, ...fields }) });
    if (action === "set_mode") {
      if (!SPATIAL_COMMAND_MODES.includes(input.mode)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_MODE, "mode");
      return accept({ mode: input.mode });
    }
    if (action === "set_lens_b") {
      if (typeof input.enabled !== "boolean") return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_TYPE, "enabled");
      return accept({ enabled: input.enabled });
    }
    if (action === "select_lens") {
      return spatialCommandCheckLens(input.lens, "lens") || accept({ lens: input.lens });
    }
    if (action === "set_layer") {
      if (!SPATIAL_COMMAND_LAYERS.includes(input.layer)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_LAYER, "layer");
      if (typeof input.visible !== "boolean") return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_TYPE, "visible");
      return accept({ layer: input.layer, visible: input.visible });
    }
    if (!SPATIAL_COMMAND_BASEMAPS.includes(input.basemap)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_BASEMAP, "basemap");
    return accept({ basemap: input.basemap });
  }

  // compare_locations — BOTH sides are fully validated before anything returns ok.
  const sides = {};
  for (const side of ["a", "b"]) {
    const value = input[side];
    if (!spatialCommandIsRecord(value)) return spatialCommandError(SPATIAL_COMMAND_ERROR.INVALID_TYPE, side);
    const sideError = spatialCommandCheckFields(value, SPATIAL_COMMAND_SIDE_FIELDS, side + ".");
    if (sideError) return sideError;
    const loc = spatialCommandCheckLocation(value.location, side + ".location.");
    if (loc.result) return loc.result;
    const normalized = { location: loc.location };
    if (spatialCommandOwn(value, "radiusM") && value.radiusM !== undefined) {
      const radiusError = spatialCommandCheckRadius(value.radiusM, side + ".radiusM");
      if (radiusError) return radiusError;
      normalized.radiusM = value.radiusM;
    }
    sides[side] = Object.freeze(normalized);
  }
  return Object.freeze({ ok: true, command: Object.freeze({ version: SPATIAL_COMMAND_VERSION, action, a: sides.a, b: sides.b }) });
}

// ------------------------------------------------------------------ stage 2

// context — a plain READ-ONLY snapshot the app supplies:
//   mode               "PLACE" | "COMPARE" | "CITY"
//   compareScope       "LENS" | "AMBITO"
//   lensBEnabled       boolean
//   lensBInitialized   boolean (has Lens B ever been enabled in this page)
//   activeLens         "A" | "B"
//   historicalComparisonActive boolean
//   lenses             { A: { lat, lon, radiusM, geometry: "CIRCLE"|"POLYGON", editing }, B: {…} }
//   camera             { lat, lon, zoom }
//   zoomRange          { min, max }
//   (version 2) layers { <id>: { visible, availability: "OK"|"UNAVAILABLE"|"NOT_READY",
//                        loadsOnShow } }, basemap { requested, keyless, pnoa },
//                      baselineCaptured, metricFocus, planningExplorerSelected, drawnShapes
//   resolveArea(id) -> { status: "OK", type, name, point: { lat, lon, method } | null,
//                        bounds: { south, west, north, east } }
//                    | { status: "NOT_READY" } | { status: "NOT_FOUND" }
//
// planSpatialCommand(command, context) -> { ok: true, plan } | { ok: false, error }
//   plan = { action, command, kind: "camera" | "lens", changed, notes, resolved, target }
function planSpatialCommand(command, context) {
  const ctx = context || {};
  if (ctx.historicalComparisonActive) return spatialCommandError(SPATIAL_COMMAND_ERROR.HISTORICAL_COMPARISON_ACTIVE, null);

  // -> { point, area, bounds } | { result: error }
  const resolveLocation = (location, path, forLens) => {
    if (location.type === "coordinates") {
      return { point: { lat: location.lat, lon: location.lon, method: "COORDINATES" }, area: null };
    }
    const type = location.id.slice(0, location.id.indexOf(":"));
    if (forLens && !SPATIAL_COMMAND_LENS_AREA_TYPES.includes(type)) {
      return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.AREA_TYPE_NOT_SUPPORTED, path + "id") };
    }
    const resolved = typeof ctx.resolveArea === "function" ? ctx.resolveArea(location.id) : { status: "NOT_READY" };
    if (!resolved || resolved.status === "NOT_READY") return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.GEOGRAPHY_NOT_READY, path + "id") };
    if (resolved.status !== "OK") return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.AREA_NOT_FOUND, path + "id") };
    const area = Object.freeze({ id: location.id, type: resolved.type, name: resolved.name ?? null });
    if (!forLens) return { point: null, area, bounds: resolved.bounds };
    const p = resolved.point;
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !spatialCommandInBounds(p.lat, p.lon)) {
      return { result: spatialCommandError(SPATIAL_COMMAND_ERROR.AREA_INTERIOR_POINT_UNAVAILABLE, path + "id") };
    }
    return { point: { lat: p.lat, lon: p.lon, method: p.method || null }, area };
  };

  if (command.action === "navigate_to_location") {
    const loc = resolveLocation(command.location, "location.", false);
    if (loc.result) return loc.result;
    if (command.location.type === "official_area") {
      const bounds = loc.bounds;
      if (!bounds || ![bounds.south, bounds.west, bounds.north, bounds.east].every(Number.isFinite)) {
        return spatialCommandError(SPATIAL_COMMAND_ERROR.AREA_NOT_FOUND, "location.id");
      }
      return Object.freeze({ ok: true, plan: Object.freeze({
        action: command.action, command, kind: "camera", changed: true, notes: Object.freeze([]),
        resolved: Object.freeze({ location: loc.area }),
        target: Object.freeze({ camera: Object.freeze({
          fit: Object.freeze({ south: bounds.south, west: bounds.west, north: bounds.north, east: bounds.east }),
          paddingPx: SPATIAL_COMMAND_FIT.paddingPx,
          maxZoom: SPATIAL_COMMAND_FIT.maxZoom,
        }) }),
      }) });
    }
    const camera = ctx.camera || {};
    const zoom = command.zoom !== undefined ? command.zoom : camera.zoom;
    const range = ctx.zoomRange || {};
    if (!Number.isInteger(zoom) || !(zoom >= range.min && zoom <= range.max)) {
      return spatialCommandError(SPATIAL_COMMAND_ERROR.ZOOM_OUT_OF_RANGE, "zoom", { min: range.min, max: range.max });
    }
    const changed = !(camera.lat === command.location.lat && camera.lon === command.location.lon && camera.zoom === zoom);
    return Object.freeze({ ok: true, plan: Object.freeze({
      action: command.action, command, kind: "camera", changed, notes: Object.freeze([]),
      resolved: Object.freeze({ location: null }),
      target: Object.freeze({ camera: Object.freeze({ view: Object.freeze({ lat: command.location.lat, lon: command.location.lon, zoom }) }) }),
    }) });
  }

  if (SPATIAL_COMMAND_CARTO_ACTIONS.includes(command.action)) return planCartographicCommand(command, ctx);
  if (SPATIAL_COMMAND_EVIDENCE_ACTIONS.includes(command.action)) return planEvidenceCommand(command, ctx);

  // ----- Lens actions. Every precondition, for EVERY side, is checked before a
  // target is built, so a refusal on B can never leave A changed.
  const lenses = ctx.lenses || {};
  if (SPATIAL_COMMAND_LENSES.some((w) => lenses[w] && lenses[w].editing)) {
    return spatialCommandError(SPATIAL_COMMAND_ERROR.GEOMETRY_EDIT_IN_PROGRESS, null);
  }
  const compareScopeAmbito = ctx.mode === "COMPARE" && ctx.compareScope === "AMBITO";
  const lensOf = (w) => ({ lat: lenses[w] ? lenses[w].lat : null, lon: lenses[w] ? lenses[w].lon : null, radiusM: lenses[w] ? lenses[w].radiusM : null });
  const before = { mode: ctx.mode, activeLens: ctx.activeLens, lensBEnabled: Boolean(ctx.lensBEnabled), lenses: { A: lensOf("A"), B: lensOf("B") } };
  const after = { mode: before.mode, activeLens: before.activeLens, lensBEnabled: before.lensBEnabled, lenses: { A: { ...before.lenses.A }, B: { ...before.lenses.B } } };
  const notes = [];
  const resolved = {};
  const note = (code) => { if (!notes.includes(code)) notes.push(code); };

  if (command.action === "set_lens_location" || command.action === "set_lens_radius") {
    const which = command.lens;
    if (ctx.mode === "CITY") return spatialCommandError(SPATIAL_COMMAND_ERROR.MODE_NOT_SUPPORTED, null, { mode: ctx.mode });
    if (which === "B" && !ctx.lensBEnabled) return spatialCommandError(SPATIAL_COMMAND_ERROR.LENS_B_NOT_ENABLED, "lens");
    if (compareScopeAmbito) return spatialCommandError(SPATIAL_COMMAND_ERROR.COMPARE_SCOPE_AMBITO, null);
    if (!lenses[which] || lenses[which].geometry !== "CIRCLE") return spatialCommandError(SPATIAL_COMMAND_ERROR.GEOMETRY_NOT_CIRCLE, "lens");
    if (command.action === "set_lens_location") {
      const loc = resolveLocation(command.location, "location.", true);
      if (loc.result) return loc.result;
      after.lenses[which].lat = loc.point.lat;
      after.lenses[which].lon = loc.point.lon;
      resolved[which] = Object.freeze({ area: loc.area, point: Object.freeze(loc.point) });
      if (loc.area) note(SPATIAL_COMMAND_NOTE.LENS_CIRCLE_NOT_AREA);
    } else {
      after.lenses[which].radiusM = command.radiusM;
    }
    // Every manual Lens action (drag, map click, slider) acts on the ACTIVE Lens,
    // so acting on a Lens makes it active — exactly as by hand.
    after.activeLens = which;
  } else {
    // compare_locations: two Lens CIRCLES. Never a district or barrio comparison.
    if (compareScopeAmbito) return spatialCommandError(SPATIAL_COMMAND_ERROR.COMPARE_SCOPE_AMBITO, null);
    for (const w of SPATIAL_COMMAND_LENSES) {
      if (!lenses[w] || lenses[w].geometry !== "CIRCLE") return spatialCommandError(SPATIAL_COMMAND_ERROR.GEOMETRY_NOT_CIRCLE, w === "A" ? "a" : "b");
    }
    const points = {};
    for (const [side, which] of [["a", "A"], ["b", "B"]]) {
      const loc = resolveLocation(command[side].location, side + ".location.", true);
      if (loc.result) return loc.result;
      points[which] = loc;
    }
    // Only now, with BOTH sides resolved, is the target built.
    after.mode = "COMPARE";
    after.lensBEnabled = true;
    // Enabling B for the first time starts it at A's radius (js/lens.js).
    const firstEnable = !ctx.lensBEnabled && !ctx.lensBInitialized;
    const defaultRadiusB = firstEnable ? before.lenses.A.radiusM : before.lenses.B.radiusM;
    if (firstEnable && command.b.radiusM === undefined) note(SPATIAL_COMMAND_NOTE.LENS_B_RADIUS_FROM_LENS_A);
    for (const [side, which] of [["a", "A"], ["b", "B"]]) {
      after.lenses[which].lat = points[which].point.lat;
      after.lenses[which].lon = points[which].point.lon;
      const given = command[side].radiusM;
      after.lenses[which].radiusM = given !== undefined ? given : which === "A" ? before.lenses.A.radiusM : defaultRadiusB;
      resolved[which] = Object.freeze({ area: points[which].area, point: Object.freeze(points[which].point) });
      if (points[which].area) note(SPATIAL_COMMAND_NOTE.LENS_CIRCLE_NOT_AREA);
    }
    // The manual sequence (COMPARE, then Lens A, then Lens B) ends with B active.
    after.activeLens = "B";
  }

  if (after.mode !== before.mode) note(SPATIAL_COMMAND_NOTE.MODE_CHANGED);
  if (after.activeLens !== before.activeLens) note(SPATIAL_COMMAND_NOTE.ACTIVE_LENS_CHANGED);
  for (const w of SPATIAL_COMMAND_LENSES) {
    const moved = after.lenses[w].lat !== before.lenses[w].lat || after.lenses[w].lon !== before.lenses[w].lon;
    if (moved) note(SPATIAL_COMMAND_NOTE.CENTRE_MOVED);
  }
  const changed = JSON.stringify(after) !== JSON.stringify(before);
  return Object.freeze({ ok: true, plan: Object.freeze({
    action: command.action,
    command,
    kind: "lens",
    changed,
    // Operation notes (what the command changed) are meaningless when nothing
    // changed; the scope warning is not — a Lens placed from an area is still a
    // circle on an interior point, never the area, however often it is asked for.
    notes: Object.freeze(changed ? notes : notes.filter((code) => code === SPATIAL_COMMAND_NOTE.LENS_CIRCLE_NOT_AREA)),
    resolved: Object.freeze(resolved),
    target: Object.freeze({
      mode: after.mode,
      activeLens: after.activeLens,
      lensBEnabled: after.lensBEnabled,
      lenses: Object.freeze({ A: Object.freeze(after.lenses.A), B: Object.freeze(after.lenses.B) }),
    }),
  }) });
}

// Version-2 planning. `before` and `target` state exactly what is current and what is
// proposed; nothing here computes a reading.
function planCartographicCommand(command, ctx) {
  const notes = [];
  const note = (code) => notes.push(SPATIAL_COMMAND_NOTE[code]);
  const done = (kind, before, target) => {
    const proposed = kind === "mode" ? { mode: target.mode, activeLens: target.activeLens, lensBEnabled: target.lensBEnabled } : target;
    const changed = JSON.stringify(before) !== JSON.stringify(proposed);
    return Object.freeze({ ok: true, plan: Object.freeze({
      action: command.action, command, kind, changed,
      // As in version 1, operation notes vanish when nothing changes; a scope fact does not.
      notes: Object.freeze(changed ? notes : notes.filter((code) => code === SPATIAL_COMMAND_NOTE.LAYER_RAIL_INCLUDES_CERCANIAS)),
      resolved: Object.freeze({}),
      before: Object.freeze(before), target: Object.freeze(target),
    }) });
  };

  if (command.action === "set_layer") {
    const id = command.layer;
    const layer = ctx.layers ? ctx.layers[id] : null;
    if (!layer) return spatialCommandError(SPATIAL_COMMAND_ERROR.LAYER_UNAVAILABLE, "layer");
    // Hiding is always possible; showing needs something to show.
    if (command.visible && !layer.visible && layer.availability !== "OK") {
      return spatialCommandError(layer.availability === "NOT_READY" ? SPATIAL_COMMAND_ERROR.LAYER_NOT_READY : SPATIAL_COMMAND_ERROR.LAYER_UNAVAILABLE, "layer");
    }
    if (["museum", "stay", "bike", "rail", "info"].includes(id)) note("LAYER_DISPLAY_ONLY");
    if (id === "park" || id === "hospitality") note("LAYER_CONTEXT_ONLY");
    if (id === "rail") note("LAYER_RAIL_INCLUDES_CERCANIAS");
    if (id === "heat") {
      note("LAYER_HATI_RESEARCH");
      // HATI visibility is part of the evidence contract of a captured baseline.
      if (ctx.baselineCaptured) note("BASELINE_DISCARDED");
    }
    if (id === "pedestrian") note("LAYER_PEDESTRIAN_READING");
    if (id === "licences") note("LAYER_LICENCE_REGISTER");
    if (command.visible && layer.loadsOnShow) note("LAYER_LOADS_DATA");
    return done("layer", { layer: id, visible: Boolean(layer.visible) }, { layer: id, visible: command.visible });
  }

  if (command.action === "set_basemap") {
    const current = ctx.basemap || {};
    note("BASEMAP_DISPLAY_ONLY");
    if (current.keyless && command.basemap !== "satellite") note("BASEMAP_SERVES_OSM");
    if (current.pnoa) note("PNOA_COVERS_BASEMAP");
    return done("basemap", { basemap: current.requested }, { basemap: command.basemap });
  }

  // Mode, Lens B and active Lens. A draft or vertex edit is never disturbed.
  const lenses = ctx.lenses || {};
  if (SPATIAL_COMMAND_LENSES.some((w) => lenses[w] && lenses[w].editing)) {
    return spatialCommandError(SPATIAL_COMMAND_ERROR.GEOMETRY_EDIT_IN_PROGRESS, null);
  }
  const before = { mode: ctx.mode, activeLens: ctx.activeLens, lensBEnabled: Boolean(ctx.lensBEnabled) };
  const after = { ...before };

  if (command.action === "select_lens") {
    if (ctx.mode === "CITY") return spatialCommandError(SPATIAL_COMMAND_ERROR.MODE_NOT_SUPPORTED, null, { mode: ctx.mode });
    if (command.lens === "B" && !ctx.lensBEnabled) return spatialCommandError(SPATIAL_COMMAND_ERROR.LENS_B_NOT_ENABLED, "lens");
    if (ctx.mode === "COMPARE" && ctx.compareScope === "AMBITO") return spatialCommandError(SPATIAL_COMMAND_ERROR.COMPARE_SCOPE_AMBITO, null);
    after.activeLens = command.lens;
  } else if (command.action === "set_mode") {
    after.mode = command.mode;
    // The mode controller's own rule (js/modes.js planModeTransition).
    if (command.mode !== before.mode) {
      if (command.mode === "COMPARE") after.lensBEnabled = true;
      else if (before.mode === "COMPARE") after.lensBEnabled = false;
    }
  } else if (command.enabled && !before.lensBEnabled) {
    // The manual "+ Enable Lens B" button enters Compare.
    after.mode = "COMPARE";
    after.lensBEnabled = true;
  } else if (!command.enabled && before.lensBEnabled) {
    // By hand, Lens B is switched off by leaving Compare.
    after.lensBEnabled = false;
    if (before.mode === "COMPARE") after.mode = "PLACE";
  }

  const enabling = after.lensBEnabled && !before.lensBEnabled;
  const disabling = !after.lensBEnabled && before.lensBEnabled;
  if (enabling) after.activeLens = "B";
  if (disabling) after.activeLens = "A";

  if (after.mode !== before.mode) {
    note("MODE_CHANGED");
    if (before.mode === "COMPARE") note("LEAVES_COMPARE_MODE");
    if (before.mode === "COMPARE" && ctx.compareScope === "AMBITO") note("AMBITO_COMPARISON_HIDDEN");
    if (before.mode === "PLACE" && ctx.planningExplorerSelected) note("PLANNING_EXPLORER_CLEARED");
  }
  const radiusOf = (w) => (lenses[w] ? lenses[w].radiusM : null);
  let radiusB = radiusOf("B");
  if (enabling) {
    note("LENS_B_WILL_BE_ENABLED");
    if (!ctx.lensBInitialized) {
      radiusB = radiusOf("A");
      note("LENS_B_RADIUS_FROM_LENS_A");
    }
  }
  if (disabling) {
    note("LENS_B_WILL_BE_DISABLED");
    if (ctx.metricFocus) note("METRIC_FOCUS_CLEARED");
    if (ctx.baselineCaptured) note("BASELINE_DISCARDED");
  }
  if ((enabling || disabling) && ctx.drawnShapes) note("DRAWN_SHAPES_KEPT");
  if (after.activeLens !== before.activeLens) note("ACTIVE_LENS_CHANGED");

  const lensOf = (w, radiusM) => Object.freeze({ lat: lenses[w] ? lenses[w].lat : null, lon: lenses[w] ? lenses[w].lon : null, radiusM });
  return done("mode", before, { ...after, lenses: Object.freeze({ A: lensOf("A", radiusOf("A")), B: lensOf("B", radiusB) }) });
}

// Version-3 planning. context.networkEvidence is what the Network Evidence panel
// itself holds:
//   { status: "OK"|"NOT_READY"|"UNAVAILABLE", on, areaId, thresholdM, thresholds: [], areas: [{ id, name }] }
// Anything the published aggregate does not cover is refused, never estimated.
function planEvidenceCommand(command, ctx) {
  const net = ctx.networkEvidence || { status: "UNAVAILABLE" };
  if (net.status === "NOT_READY") return spatialCommandError(SPATIAL_COMMAND_ERROR.NETWORK_EVIDENCE_NOT_READY, null);
  if (net.status !== "OK" || !net.areas.length) return spatialCommandError(SPATIAL_COMMAND_ERROR.NETWORK_EVIDENCE_UNAVAILABLE, null);

  const areaError = (id, field) => {
    const detail = { id, evaluated: net.areas.map((a) => a.name) };
    if (!id.startsWith("BARRIO:")) return spatialCommandError(SPATIAL_COMMAND_ERROR.NETWORK_AREA_NOT_A_BARRIO, field, detail);
    if (!net.areas.some((a) => a.id === id)) return spatialCommandError(SPATIAL_COMMAND_ERROR.NETWORK_AREA_NOT_EVALUATED, field, detail);
    return null;
  };

  let ids;
  if (command.action === "compare_network_evidence") {
    ids = [command.a, command.b];
  } else {
    let id = command.area;
    // Without a named barrio: the one on screen. Merely opening the panel may use
    // the first evaluated barrio; a query about "the gap" of nothing may not.
    if (!id && net.on) id = net.areaId;
    if (!id && command.action === "show_network_evidence" && command.topic === "summary") id = net.areaId || net.areas[0].id;
    if (!id) return spatialCommandError(SPATIAL_COMMAND_ERROR.NETWORK_AREA_REQUIRED, "area", { evaluated: net.areas.map((a) => a.name) });
    ids = [id];
  }
  for (const [index, id] of ids.entries()) {
    const fault = areaError(id, ids.length > 1 ? ["a", "b"][index] : "area");
    if (fault) return fault;
  }
  if (ids.length > 1 && ids[0] === ids[1]) return spatialCommandError(SPATIAL_COMMAND_ERROR.NETWORK_SAME_AREA, "b");
  const thresholdM = command.thresholdM !== undefined ? command.thresholdM : net.thresholdM;
  if (!net.thresholds.includes(thresholdM)) {
    return spatialCommandError(SPATIAL_COMMAND_ERROR.NETWORK_THRESHOLD_NOT_SUPPORTED, "thresholdM", { supported: [...net.thresholds] });
  }

  const areas = Object.freeze(ids.map((id) => Object.freeze({ id, name: net.areas.find((a) => a.id === id).name })));
  const topic = command.action === "show_network_evidence" ? command.topic : command.action === "compare_network_evidence" ? "compare" : "export";
  return Object.freeze({ ok: true, plan: Object.freeze({
    action: command.action, command, kind: "evidence",
    // Answering is the effect, so an evidence query is never "nothing to do".
    changed: true, notes: Object.freeze([]),
    resolved: Object.freeze({ areas }),
    target: Object.freeze({ areaId: ids[0], areaIds: Object.freeze([...ids]), thresholdM, topic }),
  }) });
}

// prepareSpatialCommand(input, context) — stages 1 and 2 in one call. Pure.
function prepareSpatialCommand(input, context) {
  const validated = validateSpatialCommand(input);
  if (!validated.ok) return validated;
  return planSpatialCommand(validated.command, context);
}

// The execution receipt. It records WHAT was executed and the resulting Lens /
// camera state as read back from the application afterwards. A version-1 or -2
// receipt never carries a reading, a count or any other analytical value. A
// version-3 receipt carries `evidence`: the published aggregate record the query
// asked for (js/network-evidence.js readNetworkEvidence), verifiable against it.
function buildSpatialCommandReceipt({ input, prepared, status, error = null, state = null, rolledBack, evidence } = {}) {
  const plan = prepared && prepared.ok ? prepared.plan : null;
  let action = null;
  if (plan) action = plan.action;
  else if (spatialCommandIsRecord(input) && typeof input.action === "string"
    && [SPATIAL_COMMAND_ACTIONS, SPATIAL_COMMAND_CARTO_ACTIONS, SPATIAL_COMMAND_EVIDENCE_ACTIONS].some((list) => list.includes(input.action))) action = input.action;
  const receipt = {
    version: spatialCommandVersionOf(action),
    action,
    status,
    command: plan ? plan.command : null,
    resolved: plan ? plan.resolved : null,
    error: error || (prepared && !prepared.ok ? prepared.error : null),
    notes: plan && (status === SPATIAL_COMMAND_STATUS.APPLIED || status === SPATIAL_COMMAND_STATUS.NO_CHANGE) ? plan.notes : Object.freeze([]),
    state,
  };
  if (rolledBack !== undefined) receipt.rolledBack = rolledBack;
  if (evidence !== undefined) receipt.evidence = evidence;
  return Object.freeze(receipt);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SPATIAL_COMMAND_VERSION,
    SPATIAL_COMMAND_ACTIONS,
    SPATIAL_COMMAND_CARTO_VERSION,
    SPATIAL_COMMAND_CARTO_ACTIONS,
    SPATIAL_COMMAND_EVIDENCE_VERSION,
    SPATIAL_COMMAND_EVIDENCE_ACTIONS,
    SPATIAL_COMMAND_NETWORK_TOPICS,
    SPATIAL_COMMAND_BASEMAPS,
    SPATIAL_COMMAND_LAYERS,
    SPATIAL_COMMAND_STATUS,
    SPATIAL_COMMAND_ERROR,
    SPATIAL_COMMAND_NOTE,
    SPATIAL_COMMAND_AREA_TYPES,
    SPATIAL_COMMAND_LENS_AREA_TYPES,
    SPATIAL_COMMAND_FIT,
    validateSpatialCommand,
    planSpatialCommand,
    prepareSpatialCommand,
    buildSpatialCommandReceipt,
  };
}
