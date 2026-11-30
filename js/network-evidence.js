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
export function buildNetworkDossier({ artifact, manifestEntry, artifactSha256, thresholdM, selectedPortalId = null, deploymentCommit = null, exportedAt, url = null, language = "es", comparison = null }) {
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
    // Optional territorial comparison as shown on screen; each row carries its own
    // area code so it can be re-derived from that area's artifact.
    comparison: comparison ? { threshold_m: thresholdM, rows: comparison } : null,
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

// Territorial comparison at one threshold. Rows are comparable only when they
// share the category and the OSM state date AND each area's network meets the
// pilot's fitness criteria; otherwise the row abstains with a reason instead of
// offering a number to rank.
export function compareAreas(artifacts, thresholdM) {
  return compareAggregates(artifacts.map((artifact) => aggregateFromArtifact(validateArtifact(artifact))), thresholdM);
}

// The aggregate view of one artifact: the SAME shape as one area of the
// publishable data/network/summary_1b.json (scripts/build_network_evidence_summary.py),
// so a local per-portal artifact and the public summary feed one comparison.
export function aggregateFromArtifact(artifact) {
  return {
    area: { id: artifact.area.id, code: artifact.area.code, name: artifact.area.name, district: artifact.area.district, role: artifact.area.role || null },
    category: artifact.category.id,
    representation: artifact.method.representation || null,
    access_points: artifact.facilities.length,
    osm_state_date: artifact.network.osm_state_date || artifact.network.timestamp_osm_base,
    ledger: artifact.ledger,
    fitness: {
      verdict: artifact.fitness.verdict,
      A1_snapped_pct: artifact.fitness.A1_snapped_pct,
      A3_unmeasured_pct: artifact.fitness.A3_unmeasured_pct,
      largest_component_share_pct: artifact.fitness.largest_component_share_pct,
      strict_pedestrian_measured_pct: artifact.fitness.strict_pedestrian ? artifact.fitness.strict_pedestrian.measured_pct_of_total : null,
    },
    by_threshold: Object.fromEntries(THRESHOLDS_M.map((t) => [String(t), summarize(artifact, t)])),
  };
}

export function compareAggregates(aggregates, thresholdM) {
  if (!THRESHOLDS_M.includes(thresholdM)) fail(`unsupported threshold ${thresholdM}`);
  const reference = aggregates[0];
  return aggregates.map((agg) => {
    const reasons = [];
    if (agg.category !== reference.category) reasons.push("CATEGORY_DIFFERS");
    if (agg.osm_state_date !== reference.osm_state_date) reasons.push("OSM_STATE_DIFFERS");
    if (agg.fitness.verdict === "NOT_FIT") reasons.push("NETWORK_NOT_FIT");
    const s = agg.by_threshold[String(thresholdM)];
    if (s.in_both + s.gap + s.outside !== s.origins_evaluable || s.origins_evaluable + s.origins_not_evaluable !== s.origins_total) {
      fail(`aggregate for ${agg.area.id} does not partition its origins`);
    }
    return {
      area: agg.area,
      comparable: reasons.length === 0,
      reasons,
      origins_total: s.origins_total,
      origins_evaluable: s.origins_evaluable,
      origins_not_evaluable: s.origins_not_evaluable,
      not_evaluable_pct: pct(s.origins_not_evaluable, s.origins_total),
      within_by_straight_line: s.within_by_straight_line,
      in_both: s.in_both,
      gap: s.gap,
      outside: s.outside,
      gap_share_of_straight_line_inside_pct: s.gap_share_of_straight_line_inside_pct,
      gap_share_of_evaluable_pct: s.gap_share_of_evaluable_pct,
      gap_robust: s.robust.GAP,
      gap_sensitive: s.sensitive.GAP,
      sensitive_share_of_gap_pct: pct(s.sensitive.GAP, s.gap),
      fitness_verdict: agg.fitness.verdict,
      // Same filter, different mapped geometry: shown as a caveat, not hidden in the number.
      representation: agg.representation || null,
      representation_differs: Boolean(agg.representation && reference.representation && agg.representation !== reference.representation),
      strict_measurable_pct: agg.fitness.strict_pedestrian_measured_pct,
      access_points: agg.access_points,
    };
  });
}

// ---------------------------------------------------------------- public (aggregate) release
export const AGGREGATE_DOSSIER_SCHEMA = "network-evidence-aggregate-dossier/1";
// Presentation classes for the thematic map: fixed round breaks on the gap share
// of straight-line-inside portals. The exact value is always shown next to it.
export const GAP_SHARE_BREAKS = Object.freeze([20, 30]);

export function gapShareClass(sharePct) {
  if (sharePct === null || sharePct === undefined || !Number.isFinite(sharePct)) return null;
  return sharePct < GAP_SHARE_BREAKS[0] ? "LOW" : sharePct < GAP_SHARE_BREAKS[1] ? "MID" : "HIGH";
}

// Fail closed on a summary the public card could misread.
export function validateSummary(summary) {
  if (!isObject(summary) || summary.schema !== "network-evidence-summary/1") fail("unsupported summary schema");
  if (!Array.isArray(summary.areas) || !summary.areas.length) fail("summary has no areas");
  const text = JSON.stringify(summary);
  for (const forbidden of ['"portals"', '"lat"', '"lon"', '"cod_ndp"']) if (text.includes(forbidden)) fail(`summary carries per-record field ${forbidden}`);
  for (const area of summary.areas) {
    for (const t of THRESHOLDS_M) {
      const s = area.by_threshold && area.by_threshold[String(t)];
      if (!isObject(s)) fail(`${area.area && area.area.id}: missing ${t} m`);
      if (s.in_both + s.gap + s.outside !== s.origins_evaluable || s.origins_evaluable + s.origins_not_evaluable !== s.origins_total) {
        fail(`${area.area.id} at ${t} m does not partition its origins`);
      }
      if (s.robust.GAP + s.sensitive.GAP !== s.gap) fail(`${area.area.id} at ${t} m: robust + sensitive != gap`);
    }
  }
  compareAggregates(summary.areas, MUNICIPAL_THRESHOLD_M);
  return summary;
}

export function buildAggregateDossier({ summary, summarySha256, areaId, thresholdM, exportedAt, url = null, deploymentCommit = null, language = "es" }) {
  validateSummary(summary);
  if (!/^[0-9a-f]{64}$/.test(summarySha256 || "")) fail("summary SHA-256 required");
  if (typeof exportedAt !== "string" || !exportedAt) fail("exportedAt required");
  const area = summary.areas.find((a) => a.area.id === areaId);
  if (!area) fail(`area ${areaId} not in the summary`);
  const rows = compareAggregates(summary.areas, thresholdM);
  const dossier = {
    schema: AGGREGATE_DOSSIER_SCHEMA,
    model_version: MODEL_VERSION,
    language,
    exported_at: exportedAt,
    url,
    question: {
      id: "NETWORK_PROXIMITY_GAP_AGGREGATE",
      text_es: `En este barrio, ¿cuántos portales están a ${thresholdM} m o menos de una IDB en línea recta, pero no por la red peatonal modelizada?`,
      text_en: `In this barrio, how many portals are within ${thresholdM} m of an IDB by straight line but not by the modelled walking network?`,
    },
    area: area.area,
    threshold_m: thresholdM,
    result: rows.find((r) => r.area.id === areaId),
    comparison: { threshold_m: thresholdM, rows },
    fitness: area.fitness,
    representation: area.representation || null,
    osm_state_date: area.osm_state_date,
    reproduction: area.osm_reproduction || null,
    municipal_indicator_note: thresholdM === MUNICIPAL_THRESHOLD_M
      ? "500 m equals the threshold of municipal indicator I.Gn.2.1.2 for public-use sports facilities; this result is not that indicator (portals, not residents; IDB only; network measure added)."
      : `${thresholdM} m is a sensitivity threshold, not a municipal standard.`,
    limits: [
      "Counts address portals, not residents; a gap is not a share of people without access.",
      "Network distances are modelled on OpenStreetMap; they are not travel times and not verified routes.",
      "IDB locations are published representative coordinates, not verified entrances.",
      "Robust means stable across model variants, not empirically exact; no field verification was made.",
      "Five barrios chosen as contrasts by a pre-registered rule; not a sample of Madrid.",
      "045 Lista maps pavements as separate ways (different representation); compare with care.",
      "Fase 1B method deviation: robustness uses one fixed common variant set in every barrio (docs/NETWORK_EVIDENCE_V1.md §12.1).",
    ],
    attribution: summary.attribution,
    verification: {
      verification_schema_version: 1,
      commit: /^[0-9a-f]{40}$/.test(deploymentCommit || "") ? deploymentCommit : null,
      artifacts: [{ path: "data/network/summary_1b.json", sha256: summarySha256 }],
      code: ["js/network-evidence.js", "scripts/build_network_evidence_summary.py"],
      reader: "js/network-evidence.js#compareAggregates",
    },
  };
  return deepFreeze(JSON.parse(JSON.stringify(dossier)));
}

export function verifyAggregateDossier(dossier, summary, summarySha256) {
  const problems = [];
  if (!isObject(dossier) || dossier.schema !== AGGREGATE_DOSSIER_SCHEMA) return { ok: false, problems: ["unsupported dossier schema"] };
  if (dossier.verification.artifacts[0].sha256 !== summarySha256) problems.push("summary fingerprint differs");
  try { validateSummary(summary); } catch (error) { problems.push(error.message); }
  if (!problems.length) {
    const rows = compareAggregates(summary.areas, dossier.threshold_m);
    if (JSON.stringify(rows) !== JSON.stringify(dossier.comparison.rows)) problems.push("comparison rows differ");
    const mine = rows.find((r) => r.area.id === dossier.area.id);
    if (JSON.stringify(mine) !== JSON.stringify(dossier.result)) problems.push("result differs");
  }
  return { ok: problems.length === 0, problems };
}

// ---------------------------------------------------------------- command reading (Level 2A)
export const COMMAND_READING_SCHEMA = "network-evidence-command-reading/1";

// The record a Spatial Command query returns. Every figure is a row of
// compareAggregates() over the published summary; nothing is recomputed here and
// Command holds no figure of its own. Warnings are codes the view words.
export function readNetworkEvidence({ summary, summarySha256, areaIds, thresholdM }) {
  validateSummary(summary);
  if (!/^[0-9a-f]{64}$/.test(summarySha256 || "")) fail("summary SHA-256 required");
  const rows = compareAggregates(summary.areas, thresholdM);
  const picked = areaIds.map((id) => rows.find((r) => r.area.id === id) || fail(`area ${id} not in the summary`));
  const areas = areaIds.map((id) => summary.areas.find((a) => a.area.id === id));
  const warnings = [
    "PORTALS_NOT_RESIDENTS_IDB_COORDINATE", "MODELLED_NETWORK_NOT_ROUTE", "ROBUST_NOT_ACCURACY",
    "NOT_EVALUABLE_NOT_NO_ACCESS", "NO_BARRIER_CAUSE", "CONTRAST_BARRIOS_NOT_SAMPLE",
    thresholdM === MUNICIPAL_THRESHOLD_M ? "MUNICIPAL_THRESHOLD_NOT_INDICATOR" : "SENSITIVITY_THRESHOLD",
  ];
  if (picked.some((r) => r.representation === "SEPARATE_PAVEMENTS")) warnings.push("SEPARATE_PAVEMENTS");
  if (picked.length > 1) warnings.push("NOT_A_RANKING");
  if (picked.some((r) => !r.comparable)) warnings.push("NOT_COMPARABLE");
  const dois = areas.flatMap((a) => [a.osm_reproduction?.archive_doi, a.osm_reproduction?.barrier_archive_doi]).filter(Boolean);
  return deepFreeze(JSON.parse(JSON.stringify({
    schema: COMMAND_READING_SCHEMA,
    category: areas[0].category,
    threshold_m: thresholdM,
    rows: picked,
    data_version: { summary_schema: summary.schema, summary_sha256: summarySha256, osm_state_date: areas[0].osm_state_date, model_version: MODEL_VERSION },
    warnings,
    dois: [...new Set(dois)],
  })));
}

// A reading is verifiable: re-deriving it from the same summary gives the same record.
export function verifyNetworkReading(reading, summary, summarySha256) {
  if (!isObject(reading) || reading.schema !== COMMAND_READING_SCHEMA) return { ok: false, problems: ["unsupported reading schema"] };
  try {
    const mine = readNetworkEvidence({ summary, summarySha256, areaIds: reading.rows.map((r) => r.area.id), thresholdM: reading.threshold_m });
    const ok = JSON.stringify(mine) === JSON.stringify(reading);
    return { ok, problems: ok ? [] : ["reading differs from the summary"] };
  } catch (error) {
    return { ok: false, problems: [error.message] };
  }
}

export function dossierFileName(dossier) {
  if (dossier.schema === AGGREGATE_DOSSIER_SCHEMA) return `network-evidence-aggregate-${dossier.area.code}-${dossier.threshold_m}m.json`;
  return `network-evidence-${dossier.area.code}-${dossier.category.id.toLowerCase()}-${dossier.threshold_m}m.json`;
}
