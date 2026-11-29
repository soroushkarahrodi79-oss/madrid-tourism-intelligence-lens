// Network Evidence Level 1 — proximity gap: pure model (no DOM, no Leaflet, no fetch,
// no clock). Contract: docs/NETWORK_EVIDENCE_V1.md. Shared by the browser view
// (js/network-evidence-view.js) and `node --test` (tests/network_evidence.test.mjs).
//
// WHAT IT DOES. Validates one per-area artifact built offline by
// scripts/build_network_evidence.py, recomputes every count from the per-portal
// records (so the card, the map and the dossier read ONE derivation and can never
// disagree with each other or with the builder), describes one portal, and
// assembles a frozen, verifiable evidence record for export.
//
// WHAT IT DOES NOT. It computes no distance, no route and no new classification:
// every class comes from the artifact. It never turns a NOT_EVALUABLE origin into
// "outside" or "no access", and it never calls a variant-stable result "accurate".

export const NETWORK_EVIDENCE_SCHEMA = "network-evidence/1";
export const NETWORK_DOSSIER_SCHEMA = "network-evidence-dossier/1";
export const MODEL_VERSION = "network-evidence-model-1";
export const CLASSES = Object.freeze(["IN_BOTH", "GAP", "OUTSIDE", "NOT_EVALUABLE"]);
export const EVALUABLE_CLASSES = Object.freeze(["IN_BOTH", "GAP", "OUTSIDE"]);
export const THRESHOLDS_M = Object.freeze([300, 500, 800]);
// The ONE threshold whose value coincides with the municipal indicator I.Gn.2.1.2
// (sports facilities of public use). It is a coincidence of value, not a reproduction.
export const MUNICIPAL_THRESHOLD_M = 500;

// Which modelling decision each valid variant changes; used to explain SENSITIVE results.
export const VARIANT_MEANING = Object.freeze({
  no_steps: "STEPS",
  permissive_access: "ACCESS_RESTRICTIONS",
  snap_50m: "SNAPPING_TOLERANCE",
  facility_buffer_500m: "FACILITY_CATCHMENT",
});

function fail(message) {
  throw new TypeError(`network-evidence: ${message}`);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
}

function pct(numerator, denominator) {
  return denominator ? Math.round((10000 * numerator) / denominator) / 100 : null;
}

// Recompute the counts at one threshold from the portal records.
export function summarize(artifact, thresholdM) {
  if (!THRESHOLDS_M.includes(thresholdM)) fail(`unsupported threshold ${thresholdM}`);
  const key = String(thresholdM);
  const counts = { IN_BOTH: 0, GAP: 0, OUTSIDE: 0, NOT_EVALUABLE: 0 };
  const robust = { IN_BOTH: 0, GAP: 0, OUTSIDE: 0 };
  const sensitive = { IN_BOTH: 0, GAP: 0, OUTSIDE: 0 };
  for (const portal of artifact.portals) {
    const cls = portal.classes[key];
    if (!(cls in counts)) fail(`portal ${portal.id} has unknown class ${cls}`);
    counts[cls] += 1;
    if (cls !== "NOT_EVALUABLE") (portal.robustness[key] === "ROBUST" ? robust : sensitive)[cls] += 1;
  }
  const total = artifact.portals.length;
  const evaluable = total - counts.NOT_EVALUABLE;
  const straightInside = counts.IN_BOTH + counts.GAP;
  return {
    threshold_m: thresholdM,
    origins_total: total,
    origins_evaluable: evaluable,
    origins_not_evaluable: counts.NOT_EVALUABLE,
    within_by_straight_line: straightInside,
    within_by_network: counts.IN_BOTH,
    in_both: counts.IN_BOTH,
    gap: counts.GAP,
    outside: counts.OUTSIDE,
    gap_share_of_straight_line_inside_pct: pct(counts.GAP, straightInside),
    gap_share_of_evaluable_pct: pct(counts.GAP, evaluable),
    robust,
    sensitive,
  };
}

const SUMMARY_FIELDS = Object.freeze([
  "origins_total", "origins_evaluable", "origins_not_evaluable", "within_by_straight_line",
  "within_by_network", "in_both", "gap", "outside",
  "gap_share_of_straight_line_inside_pct", "gap_share_of_evaluable_pct",
]);

// Fail closed on anything that would let the interface show an inconsistent number.
export function validateArtifact(artifact) {
  if (!isObject(artifact)) fail("artifact must be an object");
  if (artifact.schema !== NETWORK_EVIDENCE_SCHEMA) fail(`unsupported schema ${artifact.schema}`);
  for (const field of ["area", "category", "origins", "network", "method", "ledger", "summary_by_threshold", "fitness", "licensing"]) {
    if (!isObject(artifact[field])) fail(`missing ${field}`);
  }
  if (!Array.isArray(artifact.portals) || !Array.isArray(artifact.facilities)) fail("portals and facilities must be arrays");
  const ids = new Set();
  for (const portal of artifact.portals) {
    if (ids.has(portal.id)) fail(`duplicate portal id ${portal.id}`);
    ids.add(portal.id);
    if (!Number.isFinite(portal.lat) || !Number.isFinite(portal.lon)) fail(`portal ${portal.id} has no coordinate`);
    const measured = portal.state === "MEASURED";
    if (measured !== Number.isFinite(portal.network_m)) fail(`portal ${portal.id}: network distance and state disagree`);
    for (const t of THRESHOLDS_M) {
      const cls = portal.classes[String(t)];
      if (!CLASSES.includes(cls)) fail(`portal ${portal.id}: bad class at ${t}`);
      if (!measured && cls !== "NOT_EVALUABLE") fail(`portal ${portal.id}: unmeasured origin carries class ${cls}`);
      if (measured && cls === "NOT_EVALUABLE") fail(`portal ${portal.id}: measured origin marked not evaluable`);
      if (measured && portal.network_m + 1e-6 < portal.euclid_m) fail(`portal ${portal.id}: network below straight line`);
    }
  }
  const facilityIds = new Set(artifact.facilities.map((f) => f.id));
  for (const portal of artifact.portals) {
    if (!facilityIds.has(portal.euclid_facility)) fail(`portal ${portal.id}: unknown straight-line facility`);
    if (portal.network_facility !== null && !facilityIds.has(portal.network_facility)) fail(`portal ${portal.id}: unknown network facility`);
  }
  const ledger = artifact.ledger;
  if (ledger.origins_not_snapped + ledger.origins_snapped !== ledger.origins_total
    || ledger.origins_unreachable + ledger.origins_measured !== ledger.origins_snapped
    || ledger.origins_total !== artifact.portals.length) fail("origin ledger does not add up");
  const measuredCount = artifact.portals.filter((p) => p.state === "MEASURED").length;
  if (measuredCount !== ledger.origins_measured) fail("measured origins differ from the ledger");
  for (const t of THRESHOLDS_M) {
    const mine = summarize(artifact, t);
    const stored = artifact.summary_by_threshold[String(t)];
    if (!isObject(stored)) fail(`missing summary at ${t}`);
    for (const field of SUMMARY_FIELDS) {
      if (stored[field] !== mine[field]) fail(`summary ${field} at ${t} m differs from the portal records`);
    }
    if (mine.in_both + mine.gap + mine.outside !== mine.origins_evaluable) fail("classes do not partition evaluable origins");
  }
  return artifact;
}

export function facilityById(artifact, id) {
  return artifact.facilities.find((facility) => facility.id === id) || null;
}

// Computed explanations of a SENSITIVE result: which modelling decision flips it.
export function sensitivityReasons(portal, thresholdM) {
  const dissent = (portal.dissent && portal.dissent[String(thresholdM)]) || [];
  return dissent.map((entry) => ({ variant: entry.variant, decision: VARIANT_MEANING[entry.variant] || "OTHER", class: entry.class }));
}

export function describePortal(artifact, portalId, thresholdM) {
  const portal = artifact.portals.find((item) => item.id === portalId);
  if (!portal) return null;
  const key = String(thresholdM);
  const straight = facilityById(artifact, portal.euclid_facility);
  const network = portal.network_facility ? facilityById(artifact, portal.network_facility) : null;
  return {
    id: portal.id,
    address: portal.address,
    lat: portal.lat,
    lon: portal.lon,
    state: portal.state,
    class: portal.classes[key],
    robustness: portal.robustness[key],
    straight_line: { distance_m: portal.euclid_m, facility: straight ? { id: straight.id, title: straight.title } : null },
    network: portal.state === "MEASURED"
      ? { distance_m: portal.network_m, facility: network ? { id: network.id, title: network.title } : null, snap_offset_m: portal.snap_offset_m }
      : null,
    excess_m: portal.state === "MEASURED" ? Math.round((portal.network_m - portal.euclid_m) * 10) / 10 : null,
    same_facility: portal.state === "MEASURED" ? portal.network_facility === portal.euclid_facility : null,
    barrier_hints: portal.barrier_hints || [],
    sensitivity: sensitivityReasons(portal, thresholdM),
  };
}

// Portals of one class at one threshold, in a stable reading order (by address).
export function portalsInClass(artifact, thresholdM, cls) {
  const key = String(thresholdM);
  return artifact.portals
    .filter((portal) => portal.classes[key] === cls)
    .sort((a, b) => a.address.localeCompare(b.address, "es", { numeric: true }) || a.id.localeCompare(b.id));
}

// The frozen export. Everything a reader needs to re-derive the numbers from the
// same artifact: identities, fingerprints, rules, the counts and their
// denominators, the limits and the licensing state.
export function buildNetworkDossier({ artifact, manifestEntry, artifactSha256, thresholdM, selectedPortalId = null, deploymentCommit = null, exportedAt, url = null, language = "es" }) {
  validateArtifact(artifact);
  if (!isObject(manifestEntry)) fail("manifest entry required");
  if (!/^[0-9a-f]{64}$/.test(artifactSha256 || "")) fail("artifact SHA-256 required");
  if (artifactSha256 !== manifestEntry.artifact_sha256) fail("artifact fingerprint does not match the manifest");
  if (typeof exportedAt !== "string" || !exportedAt) fail("exportedAt required");
  const summary = summarize(artifact, thresholdM);
  const dossier = {
    schema: NETWORK_DOSSIER_SCHEMA,
    model_version: MODEL_VERSION,
    language,
    exported_at: exportedAt,
    url,
    question: {
      id: "NETWORK_PROXIMITY_GAP",
      text_es: `¿Qué portales están a ${thresholdM} m o menos de una IDB en línea recta, pero no por la red peatonal modelizada?`,
      text_en: `Which portals are within ${thresholdM} m of an IDB by straight line but not by the modelled walking network?`,
    },
    area: artifact.area,
    category: artifact.category,
    threshold_m: thresholdM,
    municipal_indicator_note: thresholdM === MUNICIPAL_THRESHOLD_M
      ? artifact.municipal_indicator_note
      : { note: `${thresholdM} m is a sensitivity threshold of the pilot, not a municipal standard.` },
    result: { ...summary, denominators: artifact.summary_by_threshold[String(thresholdM)].denominators },
    selected_portal: selectedPortalId ? describePortal(artifact, selectedPortalId, thresholdM) : null,
    method: artifact.method,
    robustness_variants: artifact.robustness_variants,
    ledger: artifact.ledger,
    fitness: artifact.fitness,
    sources: { origins: artifact.origins, network: artifact.network, facilities: artifact.category },
    validation_status: artifact.validation_status,
    epistemic_status: artifact.epistemic_status,
    licensing: {
      ...artifact.licensing,
      export_note: "This export repeats aggregate counts and at most one portal record. It inherits the attribution duties of its sources.",
    },
    verification: {
      verification_schema_version: 1,
      commit: /^[0-9a-f]{40}$/.test(deploymentCommit || "") ? deploymentCommit : null,
      commit_note: deploymentCommit ? null : "Local build: no deployment commit is known; verify against the artifact fingerprint.",
      artifacts: [{ path: manifestEntry.artifact_path, sha256: artifactSha256 }],
      code: ["js/network-evidence.js", "scripts/build_network_evidence.py"],
      reader: "js/network-evidence.js#summarize",
      rebuild: manifestEntry.rebuild,
    },
  };
  return deepFreeze(JSON.parse(JSON.stringify(dossier)));
}

// Headless re-derivation: does this dossier say what this artifact says?
export function verifyNetworkDossier(dossier, artifact, artifactSha256) {
  const problems = [];
  if (!isObject(dossier) || dossier.schema !== NETWORK_DOSSIER_SCHEMA) return { ok: false, problems: ["unsupported dossier schema"] };
  const recorded = dossier.verification && dossier.verification.artifacts && dossier.verification.artifacts[0];
  if (!recorded || recorded.sha256 !== artifactSha256) problems.push("artifact fingerprint differs");
  try { validateArtifact(artifact); } catch (error) { problems.push(error.message); }
  if (!problems.length) {
    const mine = summarize(artifact, dossier.threshold_m);
    for (const field of SUMMARY_FIELDS) if (dossier.result[field] !== mine[field]) problems.push(`result.${field} differs`);
    if (dossier.selected_portal) {
      const portal = describePortal(artifact, dossier.selected_portal.id, dossier.threshold_m);
      if (!portal || portal.class !== dossier.selected_portal.class) problems.push("selected portal class differs");
    }
  }
  return { ok: problems.length === 0, problems };
}

export function dossierFileName(dossier) {
  return `network-evidence-${dossier.area.code}-${dossier.category.id.toLowerCase()}-${dossier.threshold_m}m.json`;
}
