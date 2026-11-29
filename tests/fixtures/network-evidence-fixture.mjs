// SYNTHETIC FIXTURE for Network Evidence tests. Not data: every value here is
// invented to exercise each class, the robustness rule and the abstention path.
// The app labels any artifact whose `kind` is SYNTHETIC_FIXTURE as such.
import { createHash } from "node:crypto";
import { summarize, THRESHOLDS_M } from "../../js/network-evidence.js";

const R = "ROBUST";

function portal(id, address, lat, lon, state, euclid, network, classes, robustness = {}, dissent = {}) {
  const measured = state === "MEASURED";
  const rob = Object.fromEntries(THRESHOLDS_M.map((t) => [String(t), measured ? (robustness[t] || R) : "NOT_EVALUABLE"]));
  const dis = measured ? Object.fromEntries(THRESHOLDS_M.map((t) => [String(t), dissent[t] || []])) : {};
  return {
    id, address, lat, lon, state,
    snap_offset_m: state === "NOT_SNAPPED" ? null : 5,
    euclid_m: euclid, euclid_facility: "F1",
    network_m: measured ? network : null, network_facility: measured ? "F1" : null,
    classes: Object.fromEntries(THRESHOLDS_M.map((t, i) => [String(t), classes[i]])),
    robustness: rob, dissent: dis, barrier_hints: [],
  };
}

export function makeSyntheticArtifact() {
  const portals = [
    portal("S1", "CALLE SINTETICA 1", 40.3900, -3.7300, "MEASURED", 100, 150, ["IN_BOTH", "IN_BOTH", "IN_BOTH"]),
    portal("S2", "CALLE SINTETICA 2", 40.3905, -3.7310, "MEASURED", 250, 420, ["GAP", "IN_BOTH", "IN_BOTH"]),
    portal("S3", "CALLE SINTETICA 3", 40.3910, -3.7320, "MEASURED", 400, 650, ["OUTSIDE", "GAP", "IN_BOTH"]),
    portal("S4", "CALLE SINTETICA 4", 40.3915, -3.7330, "MEASURED", 450, 560, ["OUTSIDE", "GAP", "IN_BOTH"],
      { 500: "SENSITIVE" }, { 500: [{ variant: "permissive_access", class: "IN_BOTH" }] }),
    portal("S5", "CALLE SINTETICA 5", 40.3920, -3.7340, "MEASURED", 700, 900, ["OUTSIDE", "OUTSIDE", "GAP"]),
    portal("S6", "CALLE SINTETICA 6", 40.3925, -3.7350, "NOT_SNAPPED", 120, null, ["NOT_EVALUABLE", "NOT_EVALUABLE", "NOT_EVALUABLE"]),
    portal("S7", "CALLE SINTETICA 7", 40.3930, -3.7360, "UNREACHABLE", 600, null, ["NOT_EVALUABLE", "NOT_EVALUABLE", "NOT_EVALUABLE"]),
  ];
  const artifact = {
    schema: "network-evidence/1",
    kind: "SYNTHETIC_FIXTURE",
    area: { id: "BARRIO:113", type: "BARRIO", code: "113", name: "San Isidro (fixture)", district: "Carabanchel" },
    category: { id: "IDB_200215", label_es: "IDB (fixture)", label_en: "IDB (fixture)", geometry_semantics: "synthetic", licence: "n/a" },
    origins: { source: "synthetic" },
    network: { source: "synthetic", timestamp_osm_base: "2026-11-16T17:20:19Z", archive_doi: "n/a" },
    method: { crs: "EPSG:25830" },
    ledger: { origins_total: 7, origins_not_snapped: 1, origins_snapped: 6, origins_unreachable: 1, origins_measured: 5 },
    fitness: { verdict: "FIT_WITH_CAVEATS", A1_snapped_pct: 85.71, A3_unmeasured_pct: 28.57, strict_pedestrian: { measured_pct_of_total: 23.84, ledger: {} } },
    licensing: { publication_status: "LOCAL_ONLY", attribution: ["synthetic"] },
    municipal_indicator_note: { what_does_not: "synthetic" },
    validation_status: {},
    epistemic_status: {},
    robustness_variants: ["no_steps", "permissive_access", "snap_50m", "facility_buffer_500m"],
    facilities: [{ id: "F1", title: "IDB sintética", subtypes: [], record_ids: ["F1"], lat: 40.3895, lon: -3.7295, inside_area: true }],
    portals,
  };
  artifact.summary_by_threshold = Object.fromEntries(THRESHOLDS_M.map((t) => [String(t), { ...summarize(artifact, t), denominators: {} }]));
  return artifact;
}

export function canonicalBytes(value) {
  const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === "object"
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;
  return Buffer.from(`${JSON.stringify(sort(value))}\n`, "utf8");
}

export function syntheticManifest(bytes) {
  return {
    schema: "network-evidence-manifest/1",
    areas: [{
      id: "BARRIO:113", name: "San Isidro (fixture)", category: "IDB_200215", thresholds_m: [300, 500, 800],
      artifact_path: "data/network/local/barrio-113-idb.json",
      artifact_sha256: createHash("sha256").update(bytes).digest("hex"),
      artifact_bytes: bytes.length, publication_status: "LOCAL_ONLY", rebuild: "synthetic",
    }],
  };
}

// A second synthetic area (same OSM state and category) for the multi-area UI.
export function makeSecondSyntheticArtifact() {
  const artifact = makeSyntheticArtifact();
  artifact.area = { ...artifact.area, id: "BARRIO:174", code: "174", name: "Los Rosales (fixture)", district: "Villaverde", role: "contrast (fixture)" };
  artifact.portals = artifact.portals.map((p) => ({ ...p, lat: p.lat - 0.04 }));
  artifact.facilities = artifact.facilities.map((f) => ({ ...f, lat: f.lat - 0.04 }));
  return artifact;
}

export function syntheticManifestFor(entries) {
  return {
    schema: "network-evidence-manifest/1",
    osm_state_date: "2026-11-16T17:20:19Z",
    areas: entries.map(({ artifact, bytes }) => ({
      id: artifact.area.id, name: artifact.area.name, district: artifact.area.district, category: "IDB_200215", thresholds_m: [300, 500, 800],
      artifact_path: `data/network/local/barrio-${artifact.area.code}-idb.json`,
      artifact_sha256: createHash("sha256").update(bytes).digest("hex"),
      artifact_bytes: bytes.length, publication_status: "LOCAL_ONLY", rebuild: "synthetic",
    })),
  };
}
