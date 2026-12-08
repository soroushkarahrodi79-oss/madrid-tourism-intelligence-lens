import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createHash } from "node:crypto";

import { validateDeployment, readArtifacts, canonicalJson } from "../scripts/validate_deployment.mjs";
import { ANALYTICAL_SCOPES, UPDATE_FREQUENCIES, SOURCE_STATES, freshnessOf } from "../js/evidence-scope.js";
import extractionBounds from "../js/extraction-bounds.js";

const REAL_REGISTRY = JSON.parse(
  fs.readFileSync(new URL("../data/source_registry.json", import.meta.url), "utf8")
);
const REAL_PLANNING_STATE = JSON.parse(
  fs.readFileSync(new URL("../data/planning/madrid_ambito_state.json", import.meta.url), "utf8")
);
const REAL_PLANNING_STATE_META = JSON.parse(
  fs.readFileSync(new URL("../data/planning/madrid_ambito_state.meta.json", import.meta.url), "utf8")
);
// The committed K9 artifacts (callejero NDP crosswalk + granted urban licences)
// are real and already pass every guard; the validators only read them, so the
// healthy fixture references them directly rather than synthesising 11k records.
const REAL_CROSSWALK = JSON.parse(
  fs.readFileSync(new URL("../data/callejero/madrid_ndp_crosswalk.json", import.meta.url), "utf8")
);
const REAL_CROSSWALK_META = JSON.parse(
  fs.readFileSync(new URL("../data/callejero/madrid_ndp_crosswalk.meta.json", import.meta.url), "utf8")
);
const REAL_LICENCES = JSON.parse(
  fs.readFileSync(new URL("../data/planning/madrid_urban_licences.json", import.meta.url), "utf8")
);
const REAL_LICENCES_META = JSON.parse(
  fs.readFileSync(new URL("../data/planning/madrid_urban_licences.meta.json", import.meta.url), "utf8")
);

const GENERATED_AT = "2026-09-29T09:00:00.000Z";

// A Madrid coordinate that sits inside every scope the registry declares, so
// fixtures can share it and only the deliberate mutations move out of bounds.
const LAT = 40.42;
const LON = -3.7;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

// The real registry, with collapse guardrails scaled down so fixtures can stay
// small. Rule behaviour is what these tests exercise; the real thresholds are
// asserted separately in "source registry is internally coherent".
function testRegistry() {
  const registry = clone(REAL_REGISTRY);
  for (const source of registry.sources) {
    if (source.integrity_guardrail) source.integrity_guardrail.min_count = 2;
    // The planning floors and the join baselines describe the real committed
    // editions (666 and 230 exact matches against 724 polygons), so they are
    // re-aimed at the fixture's own small universe here. Their behaviour is
    // asserted on its own below, and the real numbers are asserted in
    // "source registry is internally coherent" and against the real artifacts.
    if (source.integrity_guardrail?.min_development_state_rows) {
      source.integrity_guardrail.min_development_state_rows = 1;
      source.integrity_guardrail.min_buildability_rows = 1;
    }
    if (source.expected_joins) {
      source.expected_joins.development_state_matched = 1;
      source.expected_joins.buildability_matched = 1;
    }
    // The pinned edition identities and the reference date describe the real
    // committed editions, so they are re-aimed at the fixture's editions. The
    // pin's behaviour is asserted on its own below.
    if (source.id === "planning_ambito_state") {
      source.editions.development_state.snapshot_identity = PLANNING_FIXTURE.s1Identity;
      source.editions.development_state.sha256 = PLANNING_FIXTURE.s1Sha;
      source.editions.available_buildability.snapshot_identity = PLANNING_FIXTURE.s2Identity;
      source.editions.available_buildability.sha256 = PLANNING_FIXTURE.s2Sha;
      source.reference_date = PLANNING_FIXTURE.referenceDate;
    }
    if (source.integrity_guardrail?.minimum_rows_per_published_month) source.integrity_guardrail.minimum_rows_per_published_month = 2;
    if (source.required_modes) {
      for (const rule of Object.values(source.required_modes.modes)) rule.min_count = 1;
    }
    // The pinned committed-snapshot totals describe the real artifact, so they
    // are re-aimed at the fixture's own totals here. The pin's behaviour is
    // asserted on its own below, and the real numbers are asserted in
    // "source registry is internally coherent".
    if (source.expected_source_totals) {
      source.expected_source_totals.licences = VUT_FIXTURE_TOTALS.licences;
      source.expected_source_totals.units = VUT_FIXTURE_TOTALS.units;
    }
    if (source.id === "hospitality_commercial_context") {
      source.expected_municipality_values = hospitalityArtifact().municipality["28079"].indicators;
    }
    // The series-length floor describes the real committed artifact, so it is
    // re-aimed at the fixture's own short series here. The floor's behaviour is
    // asserted on its own below, and the real number is asserted in
    // "source registry is internally coherent".
    if (source.expected_counts && source.expected_counts.months_minimum) {
      source.expected_counts.months_minimum = 2;
    }
  }
  return registry;
}

function poiRecords(prefix, count, extra = () => ({})) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i}`,
    name: `${prefix} ${i}`,
    lat: LAT,
    lon: LON,
    ...extra(i),
  }));
}

// A structurally complete synthetic geography: 1 municipality, 21 districts and
// 131 barrios, each a tiny valid square inside madrid_city_area, so the healthy
// build exercises the admin_geography validator with no warnings. The real
// artifact is checked separately in "the committed artifacts satisfy the real
// registry".
function squareAt(i) {
  const lon = LON + (i % 20) * 0.0005;
  const lat = LAT + (Math.floor(i / 20) % 20) * 0.0005;
  const d = 0.0002;
  return {
    type: "Polygon",
    coordinates: [
      [
        [lon, lat],
        [lon + d, lat],
        [lon + d, lat + d],
        [lon, lat + d],
        [lon, lat],
      ],
    ],
  };
}

function geographyFeatureCollection() {
  const features = [
    {
      type: "Feature",
      properties: {
        geography_level: "municipality",
        official_id: "28079",
        official_name: "Madrid",
        parent_id: null,
        parent_name: null,
        geometry_provenance: "DERIVED_FROM_OFFICIAL_GEOMETRY",
      },
      geometry: squareAt(0),
    },
  ];
  const districtCodes = [];
  for (let d = 1; d <= 21; d += 1) {
    const code = String(d).padStart(2, "0");
    districtCodes.push(code);
    features.push({
      type: "Feature",
      properties: {
        geography_level: "district",
        official_id: code,
        official_name: `District ${code}`,
        parent_id: "28079",
        parent_name: "Madrid",
        geometry_provenance: "OFFICIAL_GEOMETRY",
      },
      geometry: squareAt(d),
    });
  }
  for (let b = 0; b < 131; b += 1) {
    const parent = districtCodes[b % districtCodes.length];
    features.push({
      type: "Feature",
      properties: {
        geography_level: "barrio",
        official_id: `${parent}${String(b).padStart(3, "0")}`,
        official_name: `Barrio ${b}`,
        parent_id: parent,
        parent_name: `District ${parent}`,
        geometry_provenance: "OFFICIAL_GEOMETRY",
      },
      geometry: squareAt(b),
    });
  }
  return { type: "FeatureCollection", name: "madrid_admin", features };
}

function geographyMeta() {
  return {
    contract_version: "1.0.0",
    source_version: {
      published_version_exposed: true,
      geometry_effective_date_exposed: false,
      datasets: {
        district: { published_version: "v3.2.1", catalog_metadata_modified: "2026-07-27" },
        barrio: { published_version: "v3.4.1", catalog_metadata_modified: "2026-07-27" },
      },
    },
    retrieved_at: GENERATED_AT,
  };
}

// A population artifact whose barrio ids and parents are taken from the geography
// fixture, so the join universe lines up exactly. District and municipality
// totals are derived from the barrio values.
function populationArtifact() {
  const geo = geographyFeatureCollection();
  const barrios = geo.features.filter((f) => f.properties.geography_level === "barrio");
  const districts = geo.features.filter((f) => f.properties.geography_level === "district");
  const muni = geo.features.find((f) => f.properties.geography_level === "municipality");

  const barrioRecords = barrios.map((b, i) => ({
    geography_level: "barrio",
    official_id: b.properties.official_id,
    parent_id: b.properties.parent_id,
    residents: 1000 + i,
    residents_provenance: "SOURCE_REPORTED",
  }));

  const byDistrict = new Map();
  let municipalityTotal = 0;
  for (const b of barrioRecords) {
    byDistrict.set(b.parent_id, (byDistrict.get(b.parent_id) ?? 0) + b.residents);
    municipalityTotal += b.residents;
  }

  const records = [
    {
      geography_level: "municipality",
      official_id: muni.properties.official_id,
      parent_id: null,
      residents: municipalityTotal,
      residents_provenance: "DERIVED_FROM_BARRIO_POPULATION",
    },
    ...districts.map((d) => ({
      geography_level: "district",
      official_id: d.properties.official_id,
      parent_id: d.properties.parent_id,
      residents: byDistrict.get(d.properties.official_id) ?? 0,
      residents_provenance: "DERIVED_FROM_BARRIO_POPULATION",
    })),
    ...barrioRecords,
  ];

  return {
    contract_version: "1.0.0",
    source_period: { reference_date: "2026-01-01", label: "1 de enero de 2026", type: "padron_annual_reference_date", provisional: false },
    counts: { municipality: 1, districts: 21, barrios: 131 },
    records,
  };
}

function populationMeta() {
  return {
    contract_version: "1.0.0",
    source_period: { reference_date: "2026-01-01", type: "padron_annual_reference_date" },
    geography_linkage: { barrio_geography_version: "v3.4.1", district_geography_version: "v3.2.1" },
    retrieved_at: GENERATED_AT,
  };
}

function hospitalityArtifact() {
  const geo = geographyFeatureCollection();
  const barrios = geo.features.filter((f) => f.properties.geography_level === "barrio");
  const districts = geo.features.filter((f) => f.properties.geography_level === "district");
  const indicatorIds = [
    "source_included_premises_count",
    "core_hospitality_premises_count",
    "accommodation_class_premises_count",
    "core_hospitality_membership_share_of_populated_taxonomy_premises",
    "core_hospitality_premises_per_1000_residents",
  ];
  const values = (factor) => ({
    [indicatorIds[0]]: 100 * factor,
    [indicatorIds[1]]: 20 * factor,
    [indicatorIds[2]]: 5 * factor,
    [indicatorIds[3]]: 25,
    [indicatorIds[4]]: 4.5,
  });
  return {
    contract_version: "1.0.0",
    metadata: {
      generated_at: GENERATED_AT,
      premises_nominal_period: "2026-09",
      premises_sha256: "4ca33fed004b836d685aa55961adeca89fdedb8f333f3adc0e8abb8f7a4b87c1",
      activities_nominal_period: "2026-09",
      activities_sha256: "ba9279d6d187105b57889d30b4fe335fe5a60f5fe9efbf47425f46068f0d91a2",
      geography_version: { era: "CURRENT_131", district: "v3.2.1", barrio: "v3.4.1" },
      population_reference_date: "2026-01-01",
      population_artifact_sha256: "e6bc8a209927d2acdfd1f0489638d7996b8fed809624093436beafd78cfa8e08",
      selectable_indicator_ids: indicatorIds,
      default_indicator_id: "core_hospitality_premises_count",
      interpretation_ceiling: ["no pressure claims"],
      conditional_indicator: {
        indicator_id: "core_hospitality_premises_per_1000_residents",
        premises_period: "Sep 2026",
        population_date: "2026-01-01",
        denominator_type: "registered residents / Padron reference-date stock",
        interpretation_ceiling: "Not tourism pressure.",
      },
    },
    municipality: {
      "28079": { official_name: "Madrid", parent_id: null, indicators: values(131) },
    },
    districts: Object.fromEntries(
      districts.map((feature) => [
        feature.properties.official_id,
        { official_name: feature.properties.official_name, parent_id: "28079", indicators: values(6) },
      ])
    ),
    barrios: Object.fromEntries(
      barrios.map((feature) => [
        feature.properties.official_id,
        {
          official_name: feature.properties.official_name,
          parent_id: feature.properties.parent_id,
          indicators: values(1),
        },
      ])
    ),
  };
}

// A licensed-VUT numerator whose barrio ids and parents come from the geography
// fixture, carrying TWO independent counts per barrio with units never fewer
// than licences, and derived district and municipality totals. Some barrios
// carry a real published zero, which is valid for this source and must not be
// confused with missing data.
function vutArtifact() {
  const geo = geographyFeatureCollection();
  const barrios = geo.features.filter((f) => f.properties.geography_level === "barrio");
  const districts = geo.features.filter((f) => f.properties.geography_level === "district");
  const muni = geo.features.find((f) => f.properties.geography_level === "municipality");

  const barrioRecords = barrios.map((b, i) => {
    const licences = i % 4; // every fourth barrio is a genuine zero
    return {
      geography_level: "barrio",
      official_id: b.properties.official_id,
      parent_id: b.properties.parent_id,
      vut_licences: licences,
      vut_units: licences + (i % 3), // one licence may contain several units
      value_provenance: "DERIVED_FROM_LICENCE_RECORDS",
    };
  });

  const sum = (records, field) => records.reduce((total, r) => total + r[field], 0);
  const byDistrict = new Map();
  for (const b of barrioRecords) {
    const bucket = byDistrict.get(b.parent_id) ?? [];
    bucket.push(b);
    byDistrict.set(b.parent_id, bucket);
  }

  const records = [
    {
      geography_level: "municipality",
      official_id: muni.properties.official_id,
      parent_id: null,
      vut_licences: sum(barrioRecords, "vut_licences"),
      vut_units: sum(barrioRecords, "vut_units"),
      value_provenance: "DERIVED_FROM_BARRIO_TOTALS",
    },
    ...districts.map((d) => {
      const bucket = byDistrict.get(d.properties.official_id) ?? [];
      return {
        geography_level: "district",
        official_id: d.properties.official_id,
        parent_id: d.properties.parent_id,
        vut_licences: sum(bucket, "vut_licences"),
        vut_units: sum(bucket, "vut_units"),
        value_provenance: "DERIVED_FROM_BARRIO_TOTALS",
      };
    }),
    ...barrioRecords,
  ];

  return {
    contract_version: "1.0.0",
    source_state: {
      xlsx_http_last_modified: "Mon, 07 Sep 2026 10:11:03 GMT",
      http_last_modified_is_not_a_reference_date:
        "This is the HTTP Last-Modified header observed on the resource file, not a publisher-declared reference date.",
      grant_date_span: { earliest_grant_date: "2019-03-06", latest_grant_date: "2026-09-02" },
    },
    counts: {
      licences: sum(barrioRecords, "vut_licences"),
      vut_units: sum(barrioRecords, "vut_units"),
      barrios_with_at_least_one_licence: barrioRecords.filter((b) => b.vut_licences > 0).length,
      barrios: barrioRecords.length,
    },
    records,
  };
}

// The fixture's own totals. The real registry pins the REAL committed
// snapshot's totals (1025 licences / 1483 units), which the fixtures cannot
// reproduce, so testRegistry() re-aims the pin at these and the pin itself is
// exercised by its own tests plus the real-artifact run at the end of the file.
const VUT_FIXTURE_TOTALS = (() => {
  const artifact = vutArtifact();
  return { licences: artifact.counts.licences, units: artifact.counts.vut_units };
})();

// The sidecar's MINIMUM provenance contract, as a healthy build carries it.
// Every field below is one the user-facing disclosure reads, so the fixture
// states them rather than relying on the real file: the tests that follow strip
// one field at a time to prove each is genuinely required to publish.
function vutMeta() {
  return {
    contract_version: "1.0.0",
    source: {
      dataset: "Viviendas de uso turistico con licencia",
      authority: "Ayuntamiento de Madrid - Agencia de Actividades",
    },
    unit_of_analysis: {
      vut_units: "SUM of the source column 'N VUT': tourist-dwelling units included in each licence.",
    },
    universe: {
      currency_caveat:
        "The source carries no revocation, expiry or cessation field, so the extract cannot establish " +
        "current operation and must never be called 'operating VUT'.",
    },
    source_period: {
      reference_date_published_by_source: false,
      effective_date_published_by_source: false,
      xlsx_http_last_modified: "Mon, 07 Sep 2026 10:11:03 GMT",
    },
    geography_linkage: { barrio_geography_version: "v3.4.1", district_geography_version: "v3.2.1" },
    interpretation_ceiling:
      "A count of granted activity licences and the units they contain. NOT operating dwellings, NOT " +
      "all accommodation, NOT a measure of tourism pressure.",
    retrieved_at: GENERATED_AT,
  };
}

// A small but structurally complete destination series: contiguous months, a
// published residence split, one real zero and one suppressed month, so the
// healthy build exercises the destination validator the way the real artifact
// does. The real file is checked separately in "the committed evidence
// artifacts satisfy the real registry".
const DESTINATION_FIXTURE_MONTHS = 6;

function destinationObservations() {
  const records = [];
  for (let i = 0; i < DESTINATION_FIXTURE_MONTHS; i += 1) {
    const period = `2026-${String(i + 1).padStart(2, "0")}`;
    // Month 3 is suppressed by the publisher; month 4 is a real published zero.
    if (i === 2) {
      records.push({
        period,
        year: 2026,
        month: i + 1,
        travellers: null,
        overnight_stays: null,
        travellers_residents_spain: null,
        travellers_residents_abroad: null,
        status: "definitive",
        source_notes: ["Dato no disponible"],
      });
      continue;
    }
    const spain = i === 3 ? 0 : 400 + i;
    const abroad = i === 3 ? 0 : 600 + i;
    records.push({
      period,
      year: 2026,
      month: i + 1,
      travellers: spain + abroad,
      overnight_stays: (spain + abroad) * 2,
      travellers_residents_spain: spain,
      travellers_residents_abroad: abroad,
      status: i >= DESTINATION_FIXTURE_MONTHS - 2 ? "provisional" : "definitive",
    });
  }
  return records;
}

function destinationArtifact() {
  const observations = destinationObservations();
  const last = observations[observations.length - 1];
  return {
    contract_version: "1.0.0",
    geography: {
      source_term: "Punto turistico",
      source_value: "Madrid",
      level: "municipality",
      municipality_code: "28079",
      municipality_name: "Madrid",
      scope_note: "The whole municipality of Madrid. It describes no barrio and no Lens circle.",
    },
    source_period: {
      granularity: "month",
      earliest: observations[0].period,
      latest: last.period,
      latest_status: last.status,
      count: observations.length,
      semantics: "Each observation describes the calendar month named by its period.",
    },
    metrics: {
      travellers: { series: "EOT42434", unit: "travellers", provenance: "SOURCE_REPORTED" },
      overnight_stays: { series: "EOT42540", unit: "overnight stays", provenance: "SOURCE_REPORTED" },
      travellers_residents_spain: { series: "EOT2743", unit: "travellers", provenance: "SOURCE_REPORTED" },
      travellers_residents_abroad: { series: "EOT2744", unit: "travellers", provenance: "SOURCE_REPORTED" },
    },
    schema_fingerprint: "f".repeat(64),
    observations,
  };
}

// The minimum provenance a publishable Destination Context sidecar must carry.
// Kept complete here so each regression test below can remove exactly one field
// and assert that its absence alone blocks the deployment.
function destinationMeta() {
  return {
    contract_version: "1.0.0",
    source: {
      authority: "Instituto Nacional de Estadistica (INE)",
      survey: "Encuesta de Ocupacion Hotelera (EOH)",
      statistical_operation: 238,
      api: "Tempus3 JSON API",
    },
    geography: {
      source_term: "Punto turistico",
      source_value: "Madrid",
      resolved_level: "municipality",
      municipality_code: "28079",
      hard_gate_1: "PASS",
    },
    survey_definitions: {
      viajeros:
        "Persons making one or more consecutive overnight stays in the same establishment. " +
        "Counted per establishment stay, so this is not a count of unique people.",
    },
    schema_fingerprint: "f".repeat(64),
    retrieved_at: GENERATED_AT,
    interpretation_ceiling: "Hotel-sector demand only. NOT total tourism demand.",
  };
}

// ---------------------------------------------------------- planning fixtures
//
// Small but CONTRACT-COMPLETE planning artifacts: two ámbitos, one with both
// published records and one with geometry but no published row, so one fixture
// exercises the PUBLISHED and NOT_PUBLISHED_IN_EDITION paths, a published zero,
// a blank published cell, a plan-of-origin marker, `No Necesita` and a `-RP`
// code. The fingerprints are computed with the validator's own canonical
// serialisation, so the fixture can never drift from the integrity check it is
// meant to satisfy.
const PLANNING_FIXTURE = {
  referenceDate: "2026-01-01",
  s1Identity: "S1:2026-01:585db074c122",
  s1Sha: "585db074c122caec3293137e56742b5c9d77189205050aab328520a2dd1ec677",
  s2Identity: "S2:2026-01:326edf48d221",
  s2Sha: "326edf48d2214e73175256777fd5083a3f656a05d0bcf0bec36b63ac6cc899e8",
};

function planningSquare(lon, lat, size = 0.004) {
  return {
    type: "MultiPolygon",
    coordinates: [
      [
        [
          [lon, lat],
          [lon + size, lat],
          [lon + size, lat + size],
          [lon, lat + size],
          [lon, lat],
        ],
      ],
    ],
  };
}

function planningGeometryArtifact() {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {
          ambito_code: "APE.01.01",
          ambito_denomination: "FIXTURE AMBITO",
          source_record_class: "PLANNING_AMBITO",
        },
        geometry: planningSquare(LON, LAT),
      },
      {
        type: "Feature",
        properties: {
          // A Revisión Parcial code, so the fixture carries the exact identifier
          // that must never be normalised.
          ambito_code: "UZPp.03.01-RP",
          ambito_denomination: "FIXTURE AMBITO NOT MONITORED",
          source_record_class: "PLANNING_AMBITO",
        },
        geometry: planningSquare(LON + 0.01, LAT),
      },
    ],
  };
}

function planningFingerprint(artifact) {
  return createHash("sha256").update(canonicalJson(artifact), "utf8").digest("hex");
}

function planningGeometryMeta(artifact = planningGeometryArtifact()) {
  return {
    source: {
      catalogue_record_url: "https://geoportal.madrid.es/IDEAM_WBGEOPORTAL/dataset.iam?id=fixture",
      authority: "Ayuntamiento de Madrid",
    },
    retrieval: {
      request_url: "https://sigma.madrid.es/hosted/services/fixture/WFSServer?request=GetFeature",
      retrieved_at: GENERATED_AT,
      response_sha256: "b".repeat(64),
      http_last_modified: null,
      etag: null,
    },
    reuse: {
      basis: "AYUNTAMIENTO_DE_MADRID_GENERAL_REUSE_CONDITIONS",
      conditions_url: "https://datos.madrid.es/pages/condiciones-generales-ayuntamiento-de-madrid",
      attribution: "Origen de los datos: Ayuntamiento de Madrid",
    },
    freshness: { reference_date: null, published_at: null, source_state: "NOT_DECLARED_BY_PUBLISHER" },
    crs: {
      source: "EPSG:25830",
      target: "EPSG:4326",
      transformation: "EPSG:25830 -> EPSG:4326 (pyproj Transformer, always_xy=True)",
      verification: { within_tolerance: true, max_deviation_deg: 1e-9 },
      simplification: "NONE",
    },
    route_equivalence: { equivalent: true, verdict: "AUTHORITATIVE_EQUIVALENCE_ESTABLISHED" },
    universe: {
      included_feature_count: artifact.features.length,
      classification_rule: "classified by exact official code",
      excluded_by_class: {
        NORMA_ZONAL_GRADE: { count: 1 },
        NON_DEVELOPABLE_LAND_CLASS: { count: 1 },
        UNCLASSIFIED_SOURCE_RECORD: { count: 0 },
      },
    },
    fingerprint: { algorithm: "sha256", value: planningFingerprint(artifact) },
    interpretation_ceiling: "Official planning-ámbito boundaries and codes. Not evidence of development state.",
  };
}

function planningPhase(sourceValue, kind, vocabulary, column) {
  return {
    source_value: sourceValue,
    state: "PUBLISHED",
    kind,
    vocabulary,
    documented_as: vocabulary === "SOURCE_DOCUMENTED" ? sourceValue : null,
    source_column: column,
  };
}

function planningEdition(family, identity, sha) {
  return {
    family,
    title: "Fixture edition",
    dataset_url: "https://datos.madrid.es/dataset/fixture",
    snapshot_identity: identity,
    snapshot_identity_form: "family : reference_date : sha256[:12]",
    resource_id: "fixture-0",
    schema_era: family === "S1" ? "S1_FOUR_PHASE_FLAT" : "S2_SPLIT_RESIDENTIAL_FLAT",
    schema_fingerprint: "fixture",
    reference_date: PLANNING_FIXTURE.referenceDate,
    reference_date_month: "2026-01",
    reference_date_method: "IN_FILE_EXCEL_SERIAL",
    reference_date_source_column: "Estado del desarrollo a fecha",
    published_at: "2026-03-24",
    published_at_timestamp: "2026-03-24T07:44:00Z",
    retrieved_at: GENERATED_AT,
    sha256: sha,
    license: "CC BY 4.0",
    update_frequency: "SEMESTRAL",
    source_state: "DEFINITIVE",
  };
}

function planningStateArtifact(registry = REAL_REGISTRY) {
  const source = registry.sources.find((s) => s.id === "planning_ambito_state");
  const phaseColumns = source.published_fields.phase_fields;
  const useColumns = source.published_fields.use_classes;
  const phaseKeys = ["planeamiento", "gestion", "urbanizacion_proyecto", "urbanizacion_obras"];
  const useKeys = ["colectiva_residencial", "unifamiliar_residencial", "industrial", "terciario"];
  return {
    contract_version: "1.0.0",
    scope: "PLANNING_AMBITO",
    phase_fields: phaseKeys.map((key, index) => ({ key, source_column: phaseColumns[index], independent: true })),
    phase_fields_note: "FOUR INDEPENDENT PUBLISHED FIELDS.",
    use_classes: useKeys.map((key, index) => ({ key, source_column: useColumns[index], unit: "m² edificable" })),
    editions: {
      development_state: planningEdition("S1", PLANNING_FIXTURE.s1Identity, PLANNING_FIXTURE.s1Sha),
      available_buildability: planningEdition("S2", PLANNING_FIXTURE.s2Identity, PLANNING_FIXTURE.s2Sha),
    },
    // K7's paired source editions are independent of this small K6 geometry
    // fixture. They are copied from the committed pair so the deployment gate
    // runs the real classifier/audit logic in the healthy-fixture path too.
    change_detection: clone(REAL_PLANNING_STATE.change_detection),
    ambitos: {
      "APE.01.01": {
        ambito_code: "APE.01.01",
        geometry_denomination: "FIXTURE AMBITO",
        development_state: {
          availability: "PUBLISHED",
          denomination: "FIXTURE AMBITO",
          district: { code: "1", name: "CENTRO" },
          characteristic_use: "Residencial",
          surface: { state: "PUBLISHED", value: 12000, unit: "m²", source_column: "Superficie (m²)" },
          phases: {
            planeamiento: planningPhase("Finalizado", "PHASE_VALUE", "SOURCE_DOCUMENTED", phaseColumns[0]),
            // `No Necesita` stays its own state: structurally distinct, with no
            // official definition.
            gestion: planningPhase("No Necesita", "UNRESOLVED_MEANING", "SOURCE_DOCUMENTED", phaseColumns[1]),
            // A plan-of-origin marker occupying a phase cell, verbatim.
            urbanizacion_proyecto: planningPhase("PGOUM-85", "PLAN_ORIGIN_MARKER", "SOURCE_DOCUMENTED", phaseColumns[2]),
            // Observed in the data, absent from the structure document.
            urbanizacion_obras: planningPhase("En Ejecución", "PHASE_VALUE", "SOURCE_OBSERVED_NOT_DOCUMENTED", phaseColumns[3]),
          },
          source_row: 1,
        },
        available_buildability: {
          availability: "PUBLISHED",
          publication: "SINGLE_PUBLISHED_ROW",
          row_count: 1,
          cause: null,
          detail: null,
          rows: [
            {
              source_row: 1,
              denomination: "FIXTURE AMBITO",
              district_code: "1",
              district_name: "CENTRO",
              situacion: "FASE DE EDIFICACION",
              observaciones: null,
              use_classes: {
                colectiva_residencial: { state: "PUBLISHED", value: 1749, unit: "m² edificable", source_column: useColumns[0] },
                // A published zero: a real zero, never a missing value.
                unifamiliar_residencial: { state: "PUBLISHED", value: 0, unit: "m² edificable", source_column: useColumns[1] },
                // A blank published cell: missing, and never a zero.
                industrial: { state: "NOT_PUBLISHED", value: null, unit: "m² edificable", source_column: useColumns[2] },
                terciario: { state: "PUBLISHED", value: 2569.25, unit: "m² edificable", source_column: useColumns[3] },
              },
            },
          ],
        },
      },
      "UZPp.03.01-RP": {
        ambito_code: "UZPp.03.01-RP",
        geometry_denomination: "FIXTURE AMBITO NOT MONITORED",
        // Geometry but no published row: an absence of evidence, never a zero.
        development_state: { availability: "NOT_PUBLISHED_IN_EDITION", note: "no row in this edition" },
        available_buildability: { availability: "NOT_PUBLISHED_IN_EDITION", note: "no row in this edition" },
      },
    },
  };
}

function planningStateMeta(artifact = planningStateArtifact()) {
  return {
    authority: "Ayuntamiento de Madrid",
    families: { S1: { package: "203200-0-desarrollo-ambitos" }, S2: { package: "203182-0-ambitos-remanente" } },
    edition_selection: { rule: "newest stated reference date within the current schema era" },
    schema_assertion: { mode: "FAIL_CLOSED" },
    phase_vocabulary: {
      no_scalar_stage: "MULTI_DIMENSIONAL_NO_SCALAR_STAGE",
      no_necesita: { status: "SOURCE_OBSERVED_INTERPRETATION_UNRESOLVED" },
    },
    buildability: {
      unit: "m² edificable",
      dwelling_proxy_exclusion: {
        columns: ["Colectiva. Nº Viviendas", "Unifamiliar. Nº Viviendas"],
        published_in_artifact: false,
        reason: "residential buildability divided by 100, fractional; not a count of dwelling units",
      },
    },
    aggregate_total_rows: { rule: "An aggregate Total row never enters the artifact." },
    joins: {
      S1: { matching: "EXACT", normalisation: "NONE", matched: 1, table_codes: 1, unmatched_in_table: [] },
      S2: { matching: "EXACT", normalisation: "NONE", matched: 1, table_codes: 1, unmatched_in_table: [] },
    },
    fingerprint: { algorithm: "sha256", value: planningFingerprint(artifact) },
    change_detection: clone(REAL_PLANNING_STATE_META.change_detection),
    interpretation_ceiling: "Four independent published administrative phase values. No overall stage.",
  };
}

// F-02: the per-service retrieval-reconciliation record a healthy rail build carries.
function reconciledService(mode, n, patch = {}) {
  return {
    mode,
    status: "RECONCILED",
    failure_code: null,
    retrieved_at: "2026-09-29T08:59:00.000Z",
    completed_at: "2026-09-29T08:59:02.000Z",
    service_url: `https://example.test/${mode}/FeatureServer/0`,
    query: {
      extraction_contract_version: extractionBounds.CONTRACT_VERSION,
      crs: "EPSG:4326",
      bounds: { ...extractionBounds.RAIL_EXTRACTION_BOUNDS },
      where: "1=1",
      geometry: extractionBounds.envelopeParam(),
      geometry_type: "esriGeometryEnvelope",
      in_sr: "4326",
      spatial_rel: "esriSpatialRelIntersects",
    },
    queried_count: n,
    queried_count_recheck: n,
    id_count: n,
    unique_id_count: n,
    returned_count: n,
    enumerated_count: n,
    exceeded_transfer_limit: { ids: "NOT_REPORTED", features: false, enumeration: "NOT_REPORTED" },
    object_id_reconciliation: { ids_vs_enumeration: "RECONCILED", ids_vs_geojson: "RECONCILED" },
    source_edit: { data_last_edit_date: "2026-09-01T00:00:00.000Z", stable_during_retrieval: true },
    ...patch,
  };
}

function healthyRailRetrieval(rail, patch = {}) {
  const count = (mode) => rail.filter((r) => r.mode === mode).length;
  return {
    contract_version: "1.0.0",
    scope: "RETRIEVAL_WITHIN_QUERY_BOUNDARY",
    status: "RECONCILED",
    recorded_at: "2026-09-29T08:59:03.000Z",
    extraction_contract_version: extractionBounds.CONTRACT_VERSION,
    is_coverage_evidence: false,
    source_completeness: "NOT_VERIFIED",
    services: { metro: reconciledService("metro", count("metro")), cercanias: reconciledService("cercanias", count("cercanias")) },
    ...patch,
  };
}

// Barrio registered-unemployment rate: one record per canonical fixture barrio,
// with a few explicit non-VALID states so the healthy world exercises them.
function unemploymentArtifact() {
  const barrios = geographyFeatureCollection().features.filter((f) => f.properties.geography_level === "barrio");
  const records = barrios.map((b, i) => {
    const state = i === 1 ? "MISSING_IN_SOURCE" : i === 2 ? "NOT_PUBLISHED" : "VALID";
    return {
      official_id: b.properties.official_id,
      parent_id: b.properties.parent_id,
      rate_percent: state === "VALID" ? 2.5 + (i % 7) : null,
      state,
    };
  });
  const valid = records.filter((r) => r.state === "VALID").length;
  return {
    contract_version: "1.0.0",
    indicator: { id: "registered_unemployment_rate", unit: "percent" },
    source_period: { panel_edition: "2026", reference_year: "2026", numerator_month: "febrero", provisional: false },
    counts: { barrios: records.length, valid, missing: records.length - valid },
    records,
  };
}

function unemploymentMeta() {
  return {
    source: { dataset: "Panel de indicadores de distritos y barrios de Madrid", license: "CC BY 4.0" },
    indicator_definition: "Registered unemployed divided by the 16-64 Padron population of the same zone.",
    source_period: {
      reference_year: "2026",
      period_verification: {
        numerator_month_year_gate: { performed: true, year: "2026", month: "febrero", barrios_compared: 131, mismatches: 0 },
      },
    },
    interpretation_ceiling: "Contextual socioeconomic evidence, not a tourism impact.",
  };
}

// Synthetic all-Spain reference points, built from the REAL registry entry so the
// healthy world agrees with the registered authority, licence, edition and
// retrieval. The two points besides Madrid are the origins of the domestic-origin
// fixture below, because the validator requires every published origin to resolve.
function pointsArtifact() {
  const source = REAL_REGISTRY.sources.find((s) => s.id === "municipality_reference_points");
  return {
    contract_version: "1.0.0",
    source: { authority: source.authority, dataset: "NGMEP", edition: source.reference_date, table: "MUNICIPIOS.csv", download_page: source.dataset_url, licence: source.license, retrieved_at: source.retrieved_at },
    key: { field: "COD_INE" },
    coordinates: { order: "[longitude, latitude]", crs: "ETRS89", decimals: 6, semantics: "Reference point inside the main population nucleus; not the centroid of the municipal territory." },
    record_count: 3,
    points: { "01001": [-2.512508, 42.840452], "08019": [2.17744, 41.38229], "28079": [-3.691978, 40.419026] },
  };
}
function pointsMeta() {
  return { contract_version: "1.0.0", artifact: "spain_municipality_points.json", source: pointsArtifact().source, fingerprints: { archive_sha256: "a".repeat(64), table_sha256: "b".repeat(64) }, integrity: { record_count: 3 } };
}

function healthyArtifacts() {
  const layers = {
    museum: poiRecords("museum", 3),
    info: poiRecords("info", 3),
    bike: poiRecords("bike", 3),
    rail: poiRecords("rail", 4, (i) => ({ mode: i < 3 ? "metro" : "cercanias" })),
    stay: poiRecords("stay", 3, () => ({
      stayKind: "hotel",
      accommodationCategory: "Hoteles",
    })),
    park: poiRecords("park", 3),
  };

  const status = {};
  for (const [id, records] of Object.entries(layers)) {
    status[id] = { ok: true, count: records.length, error: null };
  }
  status.stay.source = "Comunidad de Madrid tourism register + Official Madrid Callejero";
  status.bike.edition_state = "current_source";
  status.bike.edition_metadata = {
    source_id: "bike",
    record_count: layers.bike.length,
    retrieved_at: GENERATED_AT,
    license: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
    license_url: "https://creativecommons.org/licenses/by/4.0/",
    records_sha256: createHash("sha256").update(JSON.stringify(layers.bike)).digest("hex"),
  };
  // The build records the rectangle the CRTM rail query used (F-01).
  status.rail.extraction = extractionBounds.RAIL_EXTRACTION_RECORD;
  // F-02: and the reconciliation of what each CRTM service answered to that query.
  status.rail.retrieval = healthyRailRetrieval(layers.rail);

  const pedestrianStations = poiRecords("pedestrian", 3, (i) => ({
    stationId: `counter-${i}`,
    observationCount: 100,
    meanObserved: 500.5,
    dateMin: "2024-01-01",
    dateMax: "2024-06-30",
  }));
  const counterLocations = pedestrianStations.map((station, i) => ({
    id: `counter-location-${i}`,
    stationId: station.stationId,
    lat: station.lat,
    lon: station.lon,
  }));

  return {
    "runtime_poi.json": {
      generatedAt: GENERATED_AT,
      sourceMode: "deployment-snapshot",
      layers,
      status,
      sources: {},
    },
    "pedestrian_activity.json": {
      available: true,
      generatedAt: GENERATED_AT,
      editionState: "historical",
      source: {
        dataset: "Madrid Open Data — Aforos de peatones y bicicletas",
        datasetUrl: "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas",
        resourceUrl: "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas/resource/x.csv",
        year: 2024,
        retrievedAt: "2026-09-29T08:00:00Z",
        license: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
        licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
        editionSha256: createHash("sha256").update(canonicalJson(pedestrianStations)).digest("hex"),
        locationsSha256: createHash("sha256").update(canonicalJson(counterLocations)).digest("hex"),
      },
      latestPublishedQuarterMayBeProvisional: true,
      stations: pedestrianStations,
      counterLocations,
      counterLocationCount: counterLocations.length,
      locationsAvailable: true,
      stationCount: 3,
      observationCount: 300,
      dateMin: "2024-01-01",
      dateMax: "2024-06-30",
      error: null,
    },
    "hati_assets.json": poiRecords("heat", 3, () => ({
      utci_mean_10m: { "12:00": 35.1, "15:00": 40.2, "18:00": 38.3 },
    })),
    "hati_provenance.json": {
      source_commit_sha: "f02f5f6b6c5645adde94ae658bccbf9829e727e2",
      study_date: "2023-08-21",
    },
    "snapshot_poi.json": {
      museum: poiRecords("snap-museum", 2),
      info: poiRecords("snap-info", 2),
    },
    "geography/madrid_admin.geojson": geographyFeatureCollection(),
    "geography/madrid_admin.meta.json": geographyMeta(),
    "population/madrid_population.json": populationArtifact(),
    "population/madrid_population.meta.json": populationMeta(),
    "accommodation/madrid_vut_licences.json": vutArtifact(),
    "accommodation/madrid_vut_licences.meta.json": vutMeta(),
    "socioeconomic/madrid_registered_unemployment.json": unemploymentArtifact(),
    "socioeconomic/madrid_registered_unemployment.meta.json": unemploymentMeta(),
    "destination/madrid_hotel_demand.json": destinationArtifact(),
    "destination/madrid_hotel_demand.meta.json": destinationMeta(),
    "destination/madrid_domestic_origins.json": { source: { authority: "INE", source_url: "https://www.ine.es/experimental/turismo_moviles/exp_tmov_interno_mun_2026.xlsx", workbook_year: 2026, retrieved_at: GENERATED_AT }, source_universe: { residence: "Residents in Spain", trip_condition: "Travel to a province different from the province of residence", same_province_travel_excluded: true }, geography: { level: "municipality", municipality_code: "28079" }, source_period: { latest: "2026-01", available_months: ["2026-01"] }, suppression: { rule: "more than 30 tourists", absent_is_not_zero: "never materialised as zero" }, source_schema: ["mes", "mun_orig_cod", "mun_orig", "dest_cod", "dest", "turistas", "prov_orig_cod", "prov_orig", "prov_dest_cod", "prov_dest"], schema_fingerprint: "a".repeat(64), months: [{ source_month: "2026-01", published_origins: [{ origin_municipality_code: "01001", origin_municipality_name: "A", origin_province_code: "01", origin_province_name: "A", source_reported_tourists: 40 }, { origin_municipality_code: "08019", origin_municipality_name: "B", origin_province_code: "08", origin_province_name: "B", source_reported_tourists: 50 }] }] },
    "destination/madrid_domestic_origins.meta.json": { source: { authority: "INE", source_url: "https://www.ine.es/experimental/turismo_moviles/exp_tmov_interno_mun_2026.xlsx", workbook_year: 2026, retrieved_at: GENERATED_AT }, source_universe: { residence: "Residents in Spain", trip_condition: "Travel to a province different from the province of residence", same_province_travel_excluded: true }, schema_fingerprint: "a".repeat(64), geography: { municipality_code: "28079", resolved_level: "municipality", destination_corroboration: { dest: "Madrid", prov_dest_cod: "28", prov_dest: "Madrid" } } },
    "geography/spain_municipality_points.json": pointsArtifact(),
    "geography/spain_municipality_points.meta.json": pointsMeta(),
    "hospitality-commercial-context.json": hospitalityArtifact(),
    "planning/madrid_ambitos.geojson": planningGeometryArtifact(),
    "planning/madrid_ambitos.meta.json": planningGeometryMeta(),
    "planning/madrid_ambito_state.json": planningStateArtifact(),
    "planning/madrid_ambito_state.meta.json": planningStateMeta(),
    "callejero/madrid_ndp_crosswalk.json": REAL_CROSSWALK,
    "callejero/madrid_ndp_crosswalk.meta.json": REAL_CROSSWALK_META,
    "planning/madrid_urban_licences.json": REAL_LICENCES,
    "planning/madrid_urban_licences.meta.json": REAL_LICENCES_META,
  };
}

function run(artifacts, registry = testRegistry(), extra = {}) {
  return validateDeployment({ registry, artifacts, generatedAt: GENERATED_AT, ...extra });
}

function errorText(result) {
  return result.errors.join(" | ");
}

// ------------------------------------------------------------------ baseline

test("a healthy deployment build passes and reports every layer available", () => {
  const result = run(healthyArtifacts());
  assert.equal(errorText(result), "");
  assert.equal(result.ok, true);
  assert.equal(result.manifest.build_state, "pass");
  assert.equal(result.manifest.totals.layers_unavailable, 0);
  assert.equal(result.manifest.totals.operational_layers_available, 5);
});

test("domestic-origin integrity is progress-aware for one or seven published months", () => {
  const oneMonth = healthyArtifacts();
  assert.equal(errorText(run(oneMonth)), "");

  const sevenMonths = healthyArtifacts();
  const origins = sevenMonths["destination/madrid_domestic_origins.json"];
  origins.months = Array.from({ length: 7 }, (_, index) => {
    const source_month = `2026-${String(index + 1).padStart(2, "0")}`;
    return { ...clone(origins.months[0]), source_month };
  });
  origins.source_period = {
    latest: "2026-07",
    available_months: origins.months.map((month) => month.source_month),
  };
  assert.equal(errorText(run(sevenMonths)), "");
});

test("domestic-origin guards fail a near-empty month without weakening Madrid, source-universe or suppression gates", () => {
  const truncated = healthyArtifacts();
  truncated["destination/madrid_domestic_origins.json"].months[0].published_origins.pop();
  assert.match(errorText(run(truncated)), /per-published-month extraction floor/);

  const suppressed = healthyArtifacts();
  suppressed["destination/madrid_domestic_origins.json"].months[0].published_origins[0].source_reported_tourists = 30;
  assert.match(errorText(run(suppressed)), /invalid, suppressed or duplicate origin row/);

  const wrongMadrid = healthyArtifacts();
  wrongMadrid["destination/madrid_domestic_origins.json"].geography.municipality_code = "28080";
  assert.match(errorText(run(wrongMadrid)), /strictly Madrid municipality 28079/);

  const wrongUniverse = healthyArtifacts();
  wrongUniverse["destination/madrid_domestic_origins.json"].source_universe.same_province_travel_excluded = false;
  assert.match(errorText(run(wrongUniverse)), /province-different source universe/);
});

test("municipality reference points: the healthy world passes and each integrity break fails the build", () => {
  const mutate = (fn) => {
    const artifacts = healthyArtifacts();
    fn(artifacts["geography/spain_municipality_points.json"], artifacts["geography/spain_municipality_points.meta.json"], artifacts);
    return errorText(run(artifacts));
  };
  assert.equal(errorText(run(healthyArtifacts())), "");
  assert.match(mutate((p) => { p.points["28079"] = [40.419026, -3.691978]; }), /outside the declared integrity envelope/);
  assert.match(mutate((p) => { p.points["28079"] = [-3.691978]; }), /malformed key or value/);
  assert.match(mutate((p) => { p.coordinates.order = "[latitude, longitude]"; }), /coordinate order/);
  assert.match(mutate((p) => { p.coordinates.semantics = "Municipality centroid."; }), /not the territory centroid/);
  assert.match(mutate((p) => { delete p.points["08019"]; p.record_count = 2; }), /published origin municipality code\(s\) have no reference point \(first: 08019\)/);
  assert.match(mutate((p) => { delete p.points["28079"]; p.record_count = 2; }), /Madrid \(28079\), the map destination, has no point/);
  assert.match(mutate((p) => { p.record_count = 4; }), /record_count \(4\) does not match the 3 points/);
  assert.match(mutate((p, m) => { delete p.points["01001"]; delete p.points["08019"]; p.record_count = 1; m.integrity.record_count = 1; }), /below the collapse floor 2/);
  assert.match(mutate((p, m) => { p.source.licence = "unknown"; m.source = p.source; }), /licence does not match the registered licence/);
  assert.match(mutate((p, m) => { p.source.edition = "2020-01"; m.source = p.source; }), /edition\/retrieval does not match the registry/);
  assert.match(mutate((p, m) => { m.source = { ...m.source, retrieved_at: "2000-01-01T00:00:00Z" }; }), /sidecar source provenance does not match/);
  assert.match(mutate((p, m) => { m.fingerprints.table_sha256 = "short"; }), /table_sha256 is missing or malformed/);
  assert.match(mutate((p, m, a) => { delete a["geography/spain_municipality_points.json"]; }), /missing or has no points object/);
});

// ------------------------------------------------------------------ structure

test("hospitality administrative records require non-empty official names", () => {
  const artifacts = healthyArtifacts();
  const hospitality = artifacts["hospitality-commercial-context.json"];
  const barrioId = Object.keys(hospitality.barrios)[0];
  hospitality.barrios[barrioId].official_name = "";

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), new RegExp(`Hospitality & Commercial Context: barrio ${barrioId} has no official_name`));
});

test("a missing critical layer fails the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["runtime_poi.json"].layers.stay;
  delete artifacts["runtime_poi.json"].status.stay;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /registry declares layer "stay" but the build did not emit it/);
});

test("F-01: a healthy build records the rail extraction rectangle and passes the contract gate", () => {
  const result = run(healthyArtifacts());
  assert.equal(result.ok, true, errorText(result));
});

test("F-01: a rail build that does not record its extraction rectangle fails the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["runtime_poi.json"].status.rail.extraction;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /status\.rail\.extraction is missing or is not the extraction contract/);
});

test("F-01: a rail build recorded with a different rectangle fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].status.rail.extraction = {
    ...extractionBounds.RAIL_EXTRACTION_RECORD,
    bounds: { ...extractionBounds.RAIL_EXTRACTION_BOUNDS, east: -3.6 },
  };

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /status\.rail\.extraction is missing or is not the extraction contract/);
});

test("F-01: a rail build whose recorded metadata contradicts the contract (CRS, kind, coverage claim, completeness) fails the build", () => {
  for (const patch of [{ crs: "EPSG:25830" }, { kind: "COVERAGE_POLYGON" }, { is_coverage_evidence: true }, { completeness: "VERIFIED" }]) {
    const artifacts = healthyArtifacts();
    artifacts["runtime_poi.json"].status.rail.extraction = { ...extractionBounds.RAIL_EXTRACTION_RECORD, ...patch };
    const result = run(artifacts);
    assert.equal(result.ok, false, JSON.stringify(patch));
    assert.match(errorText(result), /status\.rail\.extraction is missing or is not the extraction contract/);
  }
});

test("F-01: the rail extraction declaration is mandatory — a missing rail source or extraction_bounds fails the gate", () => {
  const noBounds = structuredClone(testRegistry());
  delete noBounds.sources.find((source) => source.id === "rail").extraction_bounds;
  const noBoundsResult = run(healthyArtifacts(), noBounds);
  assert.equal(noBoundsResult.ok, false);
  assert.match(errorText(noBoundsResult), /does not declare extraction_bounds/);

  for (const bad of [null, "QUERY_ENVELOPE", []]) {
    const registry = structuredClone(testRegistry());
    registry.sources.find((source) => source.id === "rail").extraction_bounds = bad;
    const result = run(healthyArtifacts(), registry);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.match(errorText(result), /does not declare extraction_bounds/);
  }

  // A registry with no rail source at all is refused, not skipped.
  const noRail = structuredClone(testRegistry());
  noRail.sources = noRail.sources.filter((source) => source.id !== "rail");
  const noRailResult = run(healthyArtifacts(), noRail);
  assert.equal(noRailResult.ok, false);
  assert.match(errorText(noRailResult), /no rail source for runtime_poi\.json/);
});

test("F-01: every contract-defining registry field is validated against the shared contract", () => {
  const fields = ["contract_version", "kind", "crs", "west", "south", "east", "north", "boundary_tolerance_m"];
  for (const field of fields) {
    const missing = structuredClone(testRegistry());
    delete missing.sources.find((source) => source.id === "rail").extraction_bounds[field];
    const missingResult = run(healthyArtifacts(), missing);
    assert.equal(missingResult.ok, false, `missing ${field}`);
    assert.match(errorText(missingResult), new RegExp(`missing or contradictory: ${field}\\b`));
  }
  const contradictions = {
    contract_version: "1.0.1",
    kind: "COVERAGE_POLYGON",
    crs: "EPSG:25830",
    west: -3.8,
    south: 40.3,
    east: -3.6,
    north: 40.5,
    boundary_tolerance_m: 0,
  };
  for (const [field, value] of Object.entries(contradictions)) {
    const registry = structuredClone(testRegistry());
    registry.sources.find((source) => source.id === "rail").extraction_bounds[field] = value;
    const result = run(healthyArtifacts(), registry);
    assert.equal(result.ok, false, `contradictory ${field}`);
    assert.match(errorText(result), new RegExp(`missing or contradictory: ${field}\\b`));
  }
  for (const patch of [{ is_coverage_evidence: undefined }, { is_coverage_evidence: "false" }, { completeness: undefined }, { completeness: "VERIFIED" }]) {
    const registry = structuredClone(testRegistry());
    Object.assign(registry.sources.find((source) => source.id === "rail").extraction_bounds, patch);
    const result = run(healthyArtifacts(), registry);
    assert.equal(result.ok, false, JSON.stringify(patch));
    assert.match(errorText(result), /never coverage evidence/);
  }
});

test("F-01: the registry boundary must equal the shared extraction contract and never claim coverage", () => {
  const drifted = structuredClone(testRegistry());
  drifted.sources.find((source) => source.id === "rail").extraction_bounds.north = 40.5;
  const driftedResult = run(healthyArtifacts(), drifted);
  assert.equal(driftedResult.ok, false);
  assert.match(driftedResult.errors.join("\n"), /extraction_bounds does not equal the extraction contract/);

  const overclaimed = structuredClone(testRegistry());
  overclaimed.sources.find((source) => source.id === "rail").extraction_bounds.is_coverage_evidence = true;
  const overclaimedResult = run(healthyArtifacts(), overclaimed);
  assert.equal(overclaimedResult.ok, false);
  assert.match(overclaimedResult.errors.join("\n"), /never coverage evidence/);
});

test("a missing required top-level field fails the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["runtime_poi.json"].sourceMode;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /required top-level field "sourceMode" is missing/);
});

test("layer and status names must agree", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].status.ghost = { ok: true, count: 0, error: null };

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /layer and status names disagree.*in status only: ghost/);
});

test("a declared count that disagrees with the actual records fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].status.museum.count = 99;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /declared count 99 does not equal the actual 3 record/);
});

test("a critical layer reported not ok fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].status.bike = { ok: false, count: 0, error: "HTTP 503" };
  artifacts["runtime_poi.json"].layers.bike = [];

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /BiciMAD stations: build reported the layer as unavailable.*HTTP 503/);
});

test("a critical layer that is ok but empty fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.museum = [];
  artifacts["runtime_poi.json"].status.museum.count = 0;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /Museums: build reported ok but produced zero records/);
});

// ------------------------------------------------------------------ identifiers

test("duplicate ids fail where ids must be unique", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.museum[1].id = artifacts["runtime_poi.json"].layers.museum[0].id;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /Museums: 1 duplicate id\(s\)/);
});

test("an unusable id fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.info[0].id = "";

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /Tourist information offices and points: 1 record\(s\) have no usable id/);
});

// ------------------------------------------------------------------ coordinates

test("a non-finite coordinate fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.bike[0].lat = null;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /non-finite coordinate/);
});

test("a coordinate outside Madrid fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.museum[0].lat = 41.39;
  artifacts["runtime_poi.json"].layers.museum[0].lon = 2.17; // Barcelona

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /Museums: 1 record\(s\) fall outside the declared spatial scope/);
});

test("null-island coordinates fail the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.rail[0].lat = 0;
  artifacts["runtime_poi.json"].layers.rail[0].lon = 0;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /fall outside the declared spatial scope/);
});

test("swapped latitude and longitude fail the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.stay[0].lat = LON;
  artifacts["runtime_poi.json"].layers.stay[0].lon = LAT;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /fall outside the declared spatial scope/);
});

// ------------------------------------------------------------------ collapse guardrail

test("a catastrophic count collapse fails an operational layer", () => {
  const registry = testRegistry();
  const bike = registry.sources.find((s) => s.id === "bike");
  bike.integrity_guardrail.min_count = 250;
  bike.integrity_guardrail.baseline_count = 631;

  const artifacts = healthyArtifacts();
  // A truncated response: parseable, non-empty, analytically collapsed.
  artifacts["runtime_poi.json"].layers.bike = poiRecords("bike", 30);
  artifacts["runtime_poi.json"].status.bike.count = 30;

  const result = run(artifacts, registry);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /BiciMAD stations: 30 record\(s\) is below the integrity guardrail of 250/);
  assert.match(errorText(result), /ingestion-collapse guardrail, not an analytical threshold/);
});

test("a count above the guardrail passes, so legitimate source change is tolerated", () => {
  const registry = testRegistry();
  const bike = registry.sources.find((s) => s.id === "bike");
  bike.integrity_guardrail.min_count = 250;

  const artifacts = healthyArtifacts();
  // Well below the 631 baseline but comfortably above the floor.
  artifacts["runtime_poi.json"].layers.bike = poiRecords("bike", 300);
  artifacts["runtime_poi.json"].status.bike.count = 300;
  artifacts["runtime_poi.json"].status.bike.edition_metadata.record_count = 300;
  artifacts["runtime_poi.json"].status.bike.edition_metadata.records_sha256 = createHash("sha256")
    .update(JSON.stringify(artifacts["runtime_poi.json"].layers.bike)).digest("hex");

  const result = run(artifacts, registry);
  assert.equal(errorText(result), "");
  assert.equal(result.ok, true);
});

test("a collapse in an optional context layer warns but does not block deployment", () => {
  const registry = testRegistry();
  const park = registry.sources.find((s) => s.id === "park");
  park.integrity_guardrail.min_count = 30;

  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.park = poiRecords("park", 2);
  artifacts["runtime_poi.json"].status.park.count = 2;

  const result = run(artifacts, registry);
  assert.equal(result.ok, true);
  assert.equal(result.manifest.build_state, "pass");
  assert.match(result.warnings.join(" | "), /below the integrity guardrail of 30/);
});

// ------------------------------------------------------------------ rail modes

test("rail missing a required mode fails even when the combined count looks healthy", () => {
  const artifacts = healthyArtifacts();
  // Cercanias silently disappears; the combined layer still has records.
  artifacts["runtime_poi.json"].layers.rail = poiRecords("rail", 10, () => ({ mode: "metro" }));
  artifacts["runtime_poi.json"].status.rail.count = 10;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /required mode "cercanias" has 0 record\(s\)/);
  assert.match(errorText(result), /can stay healthy while one mode silently disappears/);
});

test("the manifest records the rail mode split for audit", () => {
  const result = run(healthyArtifacts());
  const rail = result.manifest.layers.find((l) => l.source_id === "rail");
  assert.match(rail.warnings.join(" "), /mode split: metro=3, cercanias=1/);
});

// ------------------------------------------------------------------ accommodation authority

test("a non-authoritative accommodation source fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].status.stay.source = "OpenStreetMap via Overpass API";

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /does not identify an authoritative source/);
  assert.match(errorText(result), /must not be published as this layer's deployment artifact/);
});

test("an accommodation artifact with no source attribution fails the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["runtime_poi.json"].status.stay.source;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /does not identify an authoritative source/);
});

test("accommodation taxonomy disappearing fails the build", () => {
  const artifacts = healthyArtifacts();
  for (const record of artifacts["runtime_poi.json"].layers.stay) {
    delete record.accommodationCategory;
  }

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /record\(s\) carry accommodationCategory/);
});

test("accommodation collapsing to unclassified fails the build", () => {
  const artifacts = healthyArtifacts();
  for (const record of artifacts["runtime_poi.json"].layers.stay) {
    record.stayKind = "other";
  }

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /classified as "other".*above the .*guardrail/s);
});

test("the official info catalogue may abstain only for a valid response below its unchanged floor", () => {
  const registry = testRegistry();
  const info = registry.sources.find((source) => source.id === "info");
  info.integrity_guardrail.min_count = 4;
  info.integrity_guardrail.baseline_count = 10;
  info.unavailable_under_guardrail_is_allowed = true;

  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.info = [];
  artifacts["runtime_poi.json"].status.info = {
    ok: false,
    count: 0,
    error: "official catalogue coverage below structural floor: 1 valid record(s), minimum 4; withheld as unavailable",
    degradation_reason: "below_integrity_floor",
    observed_count: 1,
  };

  const result = run(artifacts, registry);
  assert.equal(errorText(result), "");
  assert.equal(result.ok, true);
  assert.match(result.warnings.join(" | "), /Tourist information offices and points: unavailable in this build/);
  assert.match(result.warnings.join(" | "), /1 valid record\(s\), minimum 4/);
  assert.equal(info.integrity_guardrail.min_count, 4);
  assert.equal(info.integrity_guardrail.baseline_count, 10);
});

test("info HTTP/schema failures and malformed under-floor declarations still block", () => {
  const registry = testRegistry();
  const info = registry.sources.find((source) => source.id === "info");
  info.integrity_guardrail.min_count = 4;
  info.unavailable_under_guardrail_is_allowed = true;

  const cases = [
    { error: "HTTP 403" },
    { error: "official catalogue coverage below structural floor: 4 valid record(s), minimum 4", degradation_reason: "below_integrity_floor", observed_count: 4 },
    { error: "official catalogue coverage below structural floor: 1 valid record(s), minimum 4", degradation_reason: "below_integrity_floor", observed_count: 1, keepRecord: true },
  ];
  for (const testCase of cases) {
    const artifacts = healthyArtifacts();
    artifacts["runtime_poi.json"].layers.info = testCase.keepRecord ? poiRecords("info", 1) : [];
    artifacts["runtime_poi.json"].status.info = {
      ok: false,
      count: 0,
      error: testCase.error,
      ...(testCase.degradation_reason ? { degradation_reason: testCase.degradation_reason } : {}),
      ...(testCase.observed_count ? { observed_count: testCase.observed_count } : {}),
    };
    assert.equal(run(artifacts, registry).ok, false, testCase.error);
  }
});

test("an info response marked available still fails the unchanged structural floor", () => {
  const registry = testRegistry();
  const info = registry.sources.find((source) => source.id === "info");
  info.integrity_guardrail.min_count = 4;
  info.unavailable_under_guardrail_is_allowed = true;
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.info = poiRecords("info", 1);
  artifacts["runtime_poi.json"].status.info.count = 1;

  const result = run(artifacts, registry);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /Tourist information offices and points: 1 record\(s\) is below the integrity guardrail of 4/);
});

// The 2026-12-01 case: Madrid Destino migrated its portal and the published
// accommodation XML route died. A vanished publisher must not be treated as a
// corrupt build, because that froze the whole site; but it must not weaken any
// of the gates that catch wrong data either.

test("a declared-unavailable accommodation layer warns and still publishes", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.stay = [];
  artifacts["runtime_poi.json"].status.stay = {
    ok: false,
    count: 0,
    error: "official accommodation XML produced zero geocoded records: root=html",
    source: "Madrid Destino / esmadrid.com",
  };

  const result = run(artifacts);
  assert.equal(errorText(result), "");
  assert.equal(result.ok, true);
  assert.equal(result.manifest.build_state, "pass");
  assert.match(result.warnings.join(" | "), /unavailable in this build .*root=html/);
  assert.match(result.warnings.join(" | "), /the app shows an explicit unavailable state/);
});

test("tolerating the unavailable state is the registry's decision, not the build's", () => {
  const registry = testRegistry();
  const stay = registry.sources.find((s) => s.id === "stay");
  delete stay.unavailable_is_allowed;

  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.stay = [];
  artifacts["runtime_poi.json"].status.stay = { ok: false, count: 0, error: "gone", source: "Madrid Destino / esmadrid.com" };

  const result = run(artifacts, registry);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /build reported the layer as unavailable.*blocks deployment/);
});

test("a tolerated unavailable state does not weaken the accommodation corruption gates", () => {
  // Same registry entry, data that is present but wrong: still refuses to publish.
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].status.stay.source = "OpenStreetMap via Overpass API";
  assert.equal(run(artifacts).ok, false);

  const swapped = healthyArtifacts();
  for (const record of swapped["runtime_poi.json"].layers.stay) {
    const { lat, lon } = record;
    record.lat = lon;
    record.lon = lat;
  }
  assert.equal(run(swapped).ok, false);
});

// ------------------------------------------------------------------ pedestrian

test("pedestrian available with zero observations fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"].observationCount = 0;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /available but observationCount is 0/);
});

test("pedestrian stationCount disagreeing with the station list fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"].stationCount = 99;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /declared stationCount 99 does not equal the actual 3 station/);
});

test("incoherent pedestrian date bounds fail the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"].dateMin = "2024-12-31";
  artifacts["pedestrian_activity.json"].dateMax = "2024-01-01";

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /incoherent date bounds/);
});

test("pedestrian losing its dataset identity fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"].source.datasetUrl = "https://example.com/some-other-dataset";
  artifacts["pedestrian_activity.json"].source.resourceUrl = "https://example.com/some-other-dataset.csv";

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /does not reference the municipal pedestrian-counter dataset/);
});

test("a pedestrian station shipped with no observations fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"].stations[0].observationCount = 0;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /station\(s\) carry no observations but are shipped as evidence/);
});

test("an explicit pedestrian unavailable state is allowed and does not block deployment", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"] = {
    available: false,
    generatedAt: null,
    source: {
      datasetUrl: "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas",
      resourceUrl: "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas/resource/x.csv",
      retrievedAt: null,
    },
    stations: [],
    counterLocations: [],
    counterLocationCount: 0,
    locationsAvailable: false,
    stationCount: 0,
    observationCount: 0,
    dateMin: null,
    dateMax: null,
    error: "source unreachable",
  };

  const result = run(artifacts);
  assert.equal(result.ok, true);
  assert.equal(result.manifest.build_state, "pass");

  const pedestrian = result.manifest.layers.find((l) => l.source_id === "pedestrian");
  assert.equal(pedestrian.state, "unavailable");
  assert.equal(pedestrian.record_count, 0);
  assert.equal(pedestrian.source_period, null);
  assert.match(result.warnings.join(" | "), /activity unavailable \(source unreachable\)/);
});

test("an unavailable pedestrian layer carrying numeric evidence fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"].available = false;
  artifacts["pedestrian_activity.json"].error = "source unreachable";
  // stations, stationCount, observationCount and dates left populated.

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /An unavailable layer must not carry numeric evidence/);
  assert.match(errorText(result), /marked unavailable but declares a date range; no period may be fabricated/);
});

test("an unavailable pedestrian layer must state a reason", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"] = {
    available: false,
    stations: [],
    stationCount: 0,
    observationCount: 0,
    dateMin: null,
    dateMax: null,
    error: "",
  };

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /marked unavailable without stating a reason/);
});

test("a non-boolean pedestrian availability flag fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"].available = "yes";

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /"available" must be an explicit boolean/);
});

// ------------------------------------------------------------------ committed evidence

test("HATI evidence shrinking below its locked pilot size fails the build", () => {
  const registry = testRegistry();
  registry.sources.find((s) => s.id === "hati").integrity_guardrail.min_count = 14;

  const artifacts = healthyArtifacts();
  artifacts["hati_assets.json"] = poiRecords("heat", 3, () => ({ utci_mean_10m: { "15:00": 40 } }));

  const result = run(artifacts, registry);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /below the locked pilot size of 14/);
});

test("HATI evidence without a pinned source commit fails the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["hati_provenance.json"].source_commit_sha;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /no source_commit_sha, so the evidence is not traceable to a commit/);
});

test("an emptied packaged fallback fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["snapshot_poi.json"] = { museum: [], info: [] };

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /packaged last-resort fallback must not silently become empty/);
});

// ------------------------------------------------------------------ manifest contract

test("generated_at and source_period stay separate concepts", () => {
  const result = run(healthyArtifacts());

  for (const layer of result.manifest.layers) {
    if (layer.source_period) {
      assert.notEqual(layer.source_period.from, result.manifest.generated_at);
      assert.notEqual(layer.source_period.to, result.manifest.generated_at);
    }
  }

  // Sources that publish no period must report null rather than a build clock.
  for (const id of ["museum", "info", "bike", "rail", "stay", "park"]) {
    const layer = result.manifest.layers.find((l) => l.source_id === id);
    assert.equal(layer.source_period, null, `${id} must not claim a source period`);
    assert.equal(layer.source_period_known, false);
  }
});

test("pedestrian and HATI source periods come from the evidence, not the build", () => {
  const result = run(healthyArtifacts());

  const pedestrian = result.manifest.layers.find((l) => l.source_id === "pedestrian");
  assert.deepEqual(pedestrian.source_period, {
    from: "2024-01-01",
    to: "2024-06-30",
    type: "observed_record_range",
    provisional: true,
  });
  assert.equal(pedestrian.source_period_known, true);

  const hati = result.manifest.layers.find((l) => l.source_id === "hati");
  assert.equal(hati.source_period.from, "2023-08-21");
  assert.equal(hati.source_period.type, "modelled_pilot_day");
  assert.equal(hati.evidence_type, "MODEL-DERIVED");
});

test("the manifest carries authority, builder and interpretation ceiling for every layer", () => {
  const result = run(healthyArtifacts());

  for (const layer of result.manifest.layers) {
    assert.ok(layer.authority, `${layer.source_id} must record an authority`);
    assert.ok(layer.builder, `${layer.source_id} must record a builder`);
    assert.ok(layer.interpretation_ceiling, `${layer.source_id} must record an interpretation ceiling`);
    assert.ok(["available", "unavailable"].includes(layer.state));
  }
});

test("the manifest never carries a secret", () => {
  const result = run(healthyArtifacts());
  const serialised = JSON.stringify(result.manifest);
  assert.doesNotMatch(serialised, /CARTO_BASEMAP_KEY/i);
  assert.doesNotMatch(serialised, /\bsecret\b/i);
  assert.doesNotMatch(serialised, /\btoken\b/i);
  assert.doesNotMatch(serialised, /api[_-]?key/i);
});

test("a failed build still produces a manifest, so failures are auditable", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["runtime_poi.json"].layers.museum;
  delete artifacts["runtime_poi.json"].status.museum;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.equal(result.manifest.build_state, "fail");
  assert.ok(result.manifest.validation.error_count > 0);
  assert.equal(result.manifest.layers.length, REAL_REGISTRY.sources.length);
});

test("a missing runtime_poi.json reports how to build it instead of crashing", () => {
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"] = null;

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /Run the deployment builders first/);
});

// ------------------------------------------------------------------ build-step outcome

test("a failed build step blocks deployment even when the artifacts look healthy", () => {
  // The decisive case: a build step can fail after writing complete-looking
  // artifacts. The artifacts must not be allowed to vouch for the build.
  const result = run(healthyArtifacts(), testRegistry(), { buildStepOutcome: "failure" });

  assert.equal(result.ok, false);
  assert.equal(result.manifest.build_state, "fail");
  assert.equal(result.manifest.build_step_outcome, "failure");
  assert.match(errorText(result), /the data build step reported "failure"/);
  assert.match(errorText(result), /must not be published from an incomplete or failed build/);
});

test("a failed build step still produces a manifest describing every layer", () => {
  // What makes a build failure auditable: the manifest exists and is complete.
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"] = null;

  const result = run(artifacts, testRegistry(), { buildStepOutcome: "failure" });

  assert.equal(result.manifest.build_state, "fail");
  assert.equal(result.manifest.build_step_outcome, "failure");
  assert.equal(result.manifest.layers.length, REAL_REGISTRY.sources.length);
  assert.ok(result.manifest.validation.error_count > 0);
  // The committed evidence is still reported, so the manifest shows what survived.
  assert.equal(result.manifest.layers.find((l) => l.source_id === "hati").state, "available");
});

test("a successful build step does not add an error of its own", () => {
  const result = run(healthyArtifacts(), testRegistry(), { buildStepOutcome: "success" });
  assert.equal(errorText(result), "");
  assert.equal(result.manifest.build_step_outcome, "success");
});

test("a skipped or cancelled build step blocks deployment", () => {
  for (const outcome of ["skipped", "cancelled"]) {
    const result = run(healthyArtifacts(), testRegistry(), { buildStepOutcome: outcome });
    assert.equal(result.ok, false, `outcome "${outcome}" must block`);
    assert.match(errorText(result), new RegExp(`build step reported "${outcome}"`));
  }
});

test("running outside the workflow records no build outcome and does not invent one", () => {
  const result = run(healthyArtifacts());
  assert.equal(result.manifest.build_step_outcome, null);
  assert.equal(result.ok, true);
});

// ------------------------------------------------------------------ provenance state

test("the manifest labels each layer's provenance state", () => {
  const result = run(healthyArtifacts());
  const stateOf = (id) => result.manifest.layers.find((l) => l.source_id === id).provenance_state;

  for (const id of ["museum", "info", "bike", "rail", "stay", "park", "pedestrian"]) {
    assert.equal(stateOf(id), "deployment_snapshot", `${id} is rebuilt at deploy time`);
  }
  assert.equal(stateOf("hati"), "committed_research_evidence");
  assert.equal(stateOf("snapshot_fallback"), "packaged_sample");
});

test("the geography carries no fabricated source period; its published version is surfaced", () => {
  const result = run(healthyArtifacts());
  const geography = result.manifest.layers.find((l) => l.source_id === "geography");

  // A catalogue metadata-modified date must never be turned into a geometry
  // vintage: the geography exposes no effective date, so it has no source period.
  assert.equal(geography.source_period, null);
  assert.equal(geography.source_period_known, false);
  assert.doesNotMatch(JSON.stringify(result.manifest), /administrative_geography_edition/);

  // The authoritative published dataset version is what identifies the edition.
  assert.ok(
    geography.warnings.some((w) => /published version:.*v3\.2\.1.*v3\.4\.1/.test(w)),
    "the manifest should surface the published district/barrio versions"
  );
});

test("the population layer carries a source-derived reference period and derived totals", () => {
  const result = run(healthyArtifacts());
  const population = result.manifest.layers.find((l) => l.source_id === "population");

  assert.equal(population.role, "reference");
  assert.equal(population.evidence_type, "ADMINISTRATIVE_REGISTER");
  assert.equal(population.blocks_deployment, true);
  assert.equal(population.state, "available");

  // The period is the source reference date, not the build clock.
  assert.equal(population.source_period_known, true);
  assert.equal(population.source_period.from, "2026-01-01");
  assert.equal(population.source_period.type, "padron_annual_reference_date");

  // The manifest states the geography version the population joins against.
  assert.ok(
    population.warnings.some((w) => /period 2026-01-01 joined to barrio geography v3\.4\.1/.test(w)),
    "the manifest should record the population period and the geography version it joins"
  );
});

test("a population artifact whose totals disagree with the barrio sums blocks the deployment", () => {
  const artifacts = healthyArtifacts();
  // Corrupt the municipality total so it no longer equals the barrio sum.
  const pop = artifacts["population/madrid_population.json"];
  pop.records.find((r) => r.geography_level === "municipality").residents += 1;
  const result = run(artifacts);
  // Now that the Area Profile publishes resident figures, an incoherent
  // denominator withholds the site instead of being noted in passing.
  assert.equal(result.ok, false);
  assert.match(errorText(result), /municipality total .* does not equal the sum of the barrios/);
});

test("a broken geography or population artifact cannot be published", () => {
  // The decisive consequence of the contract change: the Area Profile is a
  // user-facing feature, so its two reference artifacts are now publication
  // gates rather than test-suite-only contracts.
  const missingGeography = healthyArtifacts();
  missingGeography["geography/madrid_admin.geojson"] = null;
  const withoutGeography = run(missingGeography);
  assert.equal(withoutGeography.ok, false);
  assert.match(errorText(withoutGeography), /is missing or is not a GeoJSON FeatureCollection/);

  const missingPopulation = healthyArtifacts();
  missingPopulation["population/madrid_population.json"] = null;
  const withoutPopulation = run(missingPopulation);
  assert.equal(withoutPopulation.ok, false);
  assert.match(errorText(withoutPopulation), /is missing or has no records array/);

  // A barrio silently dropped from the geography is the quiet failure that
  // would otherwise publish a Lens that cannot name where it is.
  const truncated = healthyArtifacts();
  const geography = truncated["geography/madrid_admin.geojson"];
  const droppedBarrio = geography.features.find((f) => f.properties.geography_level === "barrio")
    .properties.official_id;
  geography.features = geography.features.filter(
    (f) => f.properties.official_id !== droppedBarrio
  );
  const withTruncatedGeography = run(truncated);
  assert.equal(withTruncatedGeography.ok, false);
  assert.match(errorText(withTruncatedGeography), /administrative division/);

  // And a barrio left without a resident count must not be published either.
  const gap = healthyArtifacts();
  gap["population/madrid_population.json"].records = gap[
    "population/madrid_population.json"
  ].records.filter((r) => !(r.geography_level === "barrio" && r.official_id === droppedBarrio));
  const withPopulationGap = run(gap);
  assert.equal(withPopulationGap.ok, false);
  assert.match(errorText(withPopulationGap), /has no population value|expected \d+ barrio/);
});

// ----------------------------------------- committed licensed-VUT numerator
//
// The gate exists because the failure mode is a PLAUSIBLE WRONG NUMBER, not an
// empty panel: the interface reports these counts and a ratio derived from them.

test("a missing or malformed licensed-VUT artifact cannot be published", () => {
  for (const broken of [null, {}, { records: "not-an-array" }, { records: [] }]) {
    const artifacts = healthyArtifacts();
    artifacts["accommodation/madrid_vut_licences.json"] = broken;
    const result = run(artifacts);
    assert.equal(result.ok, false, `a ${JSON.stringify(broken)} artifact must block the build`);
  }

  const missing = healthyArtifacts();
  missing["accommodation/madrid_vut_licences.json"] = null;
  const result = run(missing);
  assert.match(errorText(result), /is missing or has no records array/);

  // The layer is reported unavailable in the manifest rather than reported as a
  // healthy layer holding zero licensed units.
  const layer = result.manifest.layers.find((l) => l.source_id === "vut_licences");
  assert.equal(layer.state, "unavailable");
  assert.equal(layer.record_count, 0);
});

test("a barrio with no licensed-VUT record cannot be published as a gap", () => {
  const artifacts = healthyArtifacts();
  const vut = artifacts["accommodation/madrid_vut_licences.json"];
  const dropped = vut.records.find((r) => r.geography_level === "barrio");
  vut.records = vut.records.filter((r) => r !== dropped);
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /has no licensed-VUT record|expected \d+ barrios? licence record/);
});

test("a licensed-VUT record outside the canonical geography cannot be published", () => {
  const artifacts = healthyArtifacts();
  const vut = artifacts["accommodation/madrid_vut_licences.json"];
  vut.records.find((r) => r.geography_level === "barrio").official_id = "999";
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /is not a canonical barrio/);
});

test("licence and unit counts must be coherent non-negative integers", () => {
  for (const [field, value, pattern] of [
    ["vut_units", -1, /invalid vut_units/],
    ["vut_units", 2.5, /invalid vut_units/],
    ["vut_units", "7", /invalid vut_units/],
    ["vut_licences", null, /invalid vut_licences/],
  ]) {
    const artifacts = healthyArtifacts();
    const vut = artifacts["accommodation/madrid_vut_licences.json"];
    vut.records.find((r) => r.geography_level === "barrio")[field] = value;
    const result = run(artifacts);
    assert.equal(result.ok, false, `${field}=${value} must block the build`);
    assert.match(errorText(result), pattern);
  }
});

test("more licences than units means the two columns were confused, and blocks", () => {
  // One licence contains one or more dwelling units, so units below licences is
  // structurally impossible and would silently rename the indicator.
  const artifacts = healthyArtifacts();
  const vut = artifacts["accommodation/madrid_vut_licences.json"];
  const barrio = vut.records.find((r) => r.geography_level === "barrio" && r.vut_licences > 0);
  barrio.vut_units = barrio.vut_licences - 1;
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /units can never be fewer than licences/);
});

test("licensed-VUT aggregates must be exact sums of the barrios, for both counts", () => {
  for (const field of ["vut_licences", "vut_units"]) {
    const districtBroken = healthyArtifacts();
    const districtRecord = districtBroken["accommodation/madrid_vut_licences.json"].records.find(
      (r) => r.geography_level === "district"
    );
    districtRecord[field] += 1;
    const district = run(districtBroken);
    assert.equal(district.ok, false);
    assert.match(errorText(district), new RegExp(`district .* ${field} total`));

    const muniBroken = healthyArtifacts();
    const muniRecord = muniBroken["accommodation/madrid_vut_licences.json"].records.find(
      (r) => r.geography_level === "municipality"
    );
    muniRecord[field] += 1;
    const municipality = run(muniBroken);
    assert.equal(municipality.ok, false);
    assert.match(errorText(municipality), new RegExp(`municipality ${field} total`));
  }
});

test("declared headline counts must agree with the licensed-VUT records", () => {
  const artifacts = healthyArtifacts();
  artifacts["accommodation/madrid_vut_licences.json"].counts.vut_units += 10;
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /declared \d+ unit\(s\) but the records sum to/);
});

test("a silent change to the committed snapshot's totals blocks the build", () => {
  // The pinned totals make a partial or accidental regeneration a visible
  // failure. A DELIBERATE refresh updates the artifact and the pin together.
  const artifacts = healthyArtifacts();
  const vut = artifacts["accommodation/madrid_vut_licences.json"];
  const barrio = vut.records.find((r) => r.geography_level === "barrio" && r.vut_licences > 0);
  const delta = barrio.vut_licences;
  barrio.vut_licences = 0;
  barrio.vut_units -= delta;
  // Re-derive the aggregates and the headline so ONLY the pin disagrees.
  for (const field of ["vut_licences", "vut_units"]) {
    const barrios = vut.records.filter((r) => r.geography_level === "barrio");
    for (const district of vut.records.filter((r) => r.geography_level === "district")) {
      district[field] = barrios
        .filter((b) => b.parent_id === district.official_id)
        .reduce((total, b) => total + b[field], 0);
    }
    const total = barrios.reduce((sum, b) => sum + b[field], 0);
    vut.records.find((r) => r.geography_level === "municipality")[field] = total;
    vut.counts[field === "vut_licences" ? "licences" : "vut_units"] = total;
  }

  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /but the registry pins/);
  assert.match(errorText(result), /update expected_source_totals in the same reviewed pull request/);
});

test("licensed-VUT provenance flags must stay derived, never source-reported", () => {
  const barrioFlag = healthyArtifacts();
  barrioFlag["accommodation/madrid_vut_licences.json"].records.find(
    (r) => r.geography_level === "barrio"
  ).value_provenance = "SOURCE_REPORTED";
  const barrio = run(barrioFlag);
  assert.equal(barrio.ok, false);
  assert.match(errorText(barrio), /must be flagged DERIVED_FROM_LICENCE_RECORDS/);

  const aggregateFlag = healthyArtifacts();
  aggregateFlag["accommodation/madrid_vut_licences.json"].records.find(
    (r) => r.geography_level === "district"
  ).value_provenance = "DERIVED_FROM_LICENCE_RECORDS";
  const aggregate = run(aggregateFlag);
  assert.equal(aggregate.ok, false);
  assert.match(errorText(aggregate), /must be flagged DERIVED_FROM_BARRIO_TOTALS/);
});

test("a population or a ratio appearing on a licence record blocks the build", () => {
  // Field creep here is a semantic failure, not untidiness: the numerator
  // artifact must never carry a denominator or a derived rate.
  for (const field of ["residents", "licensed_vut_per_1000_residents", "ratio"]) {
    const artifacts = healthyArtifacts();
    artifacts["accommodation/madrid_vut_licences.json"].records.find(
      (r) => r.geography_level === "barrio"
    )[field] = 1;
    const result = run(artifacts);
    assert.equal(result.ok, false, `${field} must not be admitted onto a licence record`);
    assert.match(errorText(result), new RegExp(`carries unexpected field\\(s\\): ${field}`));
  }
});

test("the licensed-VUT layer never acquires a source period, and says why", () => {
  const { manifest } = run(healthyArtifacts());
  const layer = manifest.layers.find((l) => l.source_id === "vut_licences");

  // The decisive assertion: the HTTP header is NOT promoted into a period.
  assert.equal(layer.source_period, null);
  assert.equal(layer.source_period_known, false);
  assert.match(layer.source_period_semantics, /declares NO reference date and NO effective date/);

  // It is reported as a file state, named as such, in the audit lines.
  const audit = layer.warnings.join(" | ");
  assert.match(audit, /source file state \(HTTP Last-Modified, not a reference date\)/);
  assert.match(audit, /licence grant dates span 2019-03-06 to 2026-09-02/);
  assert.match(audit, /the residential denominator keeps its own separate reference date/);

  // The denominator still carries its own real reference date, separately.
  const population = manifest.layers.find((l) => l.source_id === "population");
  assert.equal(population.source_period.from, "2026-01-01");
  assert.notEqual(population.source_period, layer.source_period);
});

test("an artifact that drops the not-a-reference-date disclaimer blocks the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["accommodation/madrid_vut_licences.json"].source_state
    .http_last_modified_is_not_a_reference_date;
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /must never be published as a publisher-declared reference date/);
});

test("a sidecar claiming a publisher-declared reference or effective date blocks the build", () => {
  // The load-bearing pair. A sidecar that claimed either date would licence the
  // interface to print one for a source that declares neither.
  for (const flag of ["reference_date_published_by_source", "effective_date_published_by_source"]) {
    for (const claimed of [true, "2026-09-07", null, undefined]) {
      const artifacts = healthyArtifacts();
      artifacts["accommodation/madrid_vut_licences.meta.json"].source_period[flag] = claimed;
      const result = run(artifacts);
      assert.equal(result.ok, false, `${flag} = ${claimed} must block the build`);
      assert.match(errorText(result), new RegExp(`must record source_period\\.${flag} as false`));
      assert.match(errorText(result), /the project must not invent one/);
    }
  }
});

// ------------------------------- the licensed-VUT sidecar is a publication gate
//
// The sidecar carries the provenance the user-facing disclosure reads to say
// what the figure counts and what it does not mean. Publishing the indicator
// without it would put a number on screen that the product cannot qualify, so
// it blocks deployment exactly as a broken artifact does. It is NOT a warning.

test("a missing licensed-VUT sidecar blocks the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["accommodation/madrid_vut_licences.meta.json"] = null;
  const result = run(artifacts);

  assert.equal(result.ok, false, "a missing sidecar must not be publishable");
  assert.match(errorText(result), /is missing or is not an object/);
  assert.match(errorText(result), /what it counts - and what it does not mean - is required to publish it/);

  // It is an ERROR, not a warning: the distinction is the whole point.
  assert.ok(
    !result.warnings.some((w) => /madrid_vut_licences\.meta\.json/.test(w)),
    "the missing sidecar must not be reported as a mere warning"
  );
});

test("a malformed licensed-VUT sidecar blocks the build", () => {
  for (const malformed of ["", "not json", 42, [], true]) {
    const artifacts = healthyArtifacts();
    artifacts["accommodation/madrid_vut_licences.meta.json"] = malformed;
    const result = run(artifacts);
    assert.equal(result.ok, false, `a ${JSON.stringify(malformed)} sidecar must block the build`);
    assert.match(errorText(result), /is missing or is not an object/);
  }
});

test("a sidecar missing the dataset or the authority blocks the build", () => {
  for (const [path, mutate, pattern] of [
    ["source.dataset", (m) => delete m.source.dataset, /no usable source\.dataset/],
    ["source.authority", (m) => delete m.source.authority, /no usable source\.authority/],
    ["source", (m) => delete m.source, /no usable source\.dataset/],
    ["source.dataset (blank)", (m) => (m.source.dataset = "   "), /no usable source\.dataset/],
  ]) {
    const artifacts = healthyArtifacts();
    mutate(artifacts["accommodation/madrid_vut_licences.meta.json"]);
    const result = run(artifacts);
    assert.equal(result.ok, false, `${path} must be required`);
    assert.match(errorText(result), pattern);
  }
  // And the reason is stated, not just the field name.
  const artifacts = healthyArtifacts();
  delete artifacts["accommodation/madrid_vut_licences.meta.json"].source.authority;
  assert.match(errorText(run(artifacts)), /names the authority that publishes it/);
});

test("a sidecar missing the unit definition blocks the build", () => {
  // Without it the disclosure cannot say what one "unit" is - and a licence is
  // not a dwelling, which is the distinction this whole indicator turns on.
  for (const mutate of [
    (m) => delete m.unit_of_analysis.vut_units,
    (m) => delete m.unit_of_analysis,
    (m) => (m.unit_of_analysis.vut_units = ""),
  ]) {
    const artifacts = healthyArtifacts();
    mutate(artifacts["accommodation/madrid_vut_licences.meta.json"]);
    const result = run(artifacts);
    assert.equal(result.ok, false);
    assert.match(errorText(result), /no usable unit_of_analysis\.vut_units, which defines what one unit is/);
  }
});

test("a sidecar missing the currency or operation caveat blocks the build", () => {
  for (const mutate of [
    (m) => delete m.universe.currency_caveat,
    (m) => delete m.universe,
    (m) => (m.universe.currency_caveat = "  "),
  ]) {
    const artifacts = healthyArtifacts();
    mutate(artifacts["accommodation/madrid_vut_licences.meta.json"]);
    const result = run(artifacts);
    assert.equal(result.ok, false);
    assert.match(
      errorText(result),
      /no usable universe\.currency_caveat, which records that the extract cannot establish current operation/
    );
  }
});

test("a sidecar missing the interpretation ceiling blocks the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["accommodation/madrid_vut_licences.meta.json"].interpretation_ceiling;
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /no usable interpretation_ceiling, which states what the figure is not/);
});

test("a sidecar without a usable geography linkage blocks the build", () => {
  for (const mutate of [
    (m) => delete m.geography_linkage.barrio_geography_version,
    (m) => delete m.geography_linkage,
    (m) => (m.geography_linkage.barrio_geography_version = ""),
  ]) {
    const artifacts = healthyArtifacts();
    mutate(artifacts["accommodation/madrid_vut_licences.meta.json"]);
    const result = run(artifacts);
    assert.equal(result.ok, false);
    assert.match(errorText(result), /no usable geography_linkage\.barrio_geography_version/);
  }
});

// ------------------------------------------- destination context provenance
//
// The sidecar is a DEPLOYMENT CONTRACT, not documentation that happens to sit
// beside the data. These figures are user-facing official statistics, so the
// provenance that states what they measure - and what they do not mean - is part
// of what makes publishing them defensible. Every failure below is an ERROR, not
// a warning, and runtime graceful degradation is a separate concern asserted
// elsewhere.

const DEST_META = "destination/madrid_hotel_demand.meta.json";

test("a missing destination sidecar blocks the build", () => {
  const artifacts = healthyArtifacts();
  artifacts[DEST_META] = null;
  const result = run(artifacts);

  assert.equal(result.ok, false, "a missing sidecar must not be publishable");
  assert.match(errorText(result), /is missing or is not an object/);
  assert.match(errorText(result), /what they measure - and what they do not mean - is required/);

  // It is an ERROR, not a warning: the distinction is the whole point.
  assert.ok(
    !result.warnings.some((w) => /madrid_hotel_demand\.meta\.json/.test(w)),
    "the missing sidecar must not be reported as a mere warning"
  );
});

test("a malformed destination sidecar blocks the build", () => {
  for (const malformed of ["", "not json", 42, [], true]) {
    const artifacts = healthyArtifacts();
    artifacts[DEST_META] = malformed;
    const result = run(artifacts);
    assert.equal(result.ok, false, `a ${JSON.stringify(malformed)} sidecar must block the build`);
    assert.match(errorText(result), /is missing or is not an object/);
  }
});

test("a destination sidecar missing any required provenance field blocks the build", () => {
  for (const [name, mutate, pattern] of [
    ["source.authority", (m) => delete m.source.authority, /no usable source\.authority/],
    ["source.survey", (m) => delete m.source.survey, /no usable source\.survey/],
    ["source.api", (m) => delete m.source.api, /no usable source\.api/],
    ["source (whole)", (m) => delete m.source, /no usable source\.authority/],
    ["source.authority blank", (m) => (m.source.authority = "   "), /no usable source\.authority/],
    [
      "geography.source_term",
      (m) => delete m.geography.source_term,
      /no usable geography\.source_term/,
    ],
    [
      "geography.source_value",
      (m) => delete m.geography.source_value,
      /no usable geography\.source_value/,
    ],
    [
      "survey_definitions.viajeros",
      (m) => delete m.survey_definitions.viajeros,
      /no usable survey_definitions\.viajeros/,
    ],
    [
      "survey_definitions (whole)",
      (m) => delete m.survey_definitions,
      /no usable survey_definitions\.viajeros/,
    ],
    [
      "interpretation_ceiling",
      (m) => delete m.interpretation_ceiling,
      /no usable interpretation_ceiling/,
    ],
    ["retrieved_at", (m) => delete m.retrieved_at, /no usable retrieved_at/],
    ["schema_fingerprint", (m) => delete m.schema_fingerprint, /no usable schema_fingerprint/],
  ]) {
    const artifacts = healthyArtifacts();
    mutate(artifacts[DEST_META]);
    const result = run(artifacts);
    assert.equal(result.ok, false, `a sidecar without ${name} must block the build`);
    assert.match(errorText(result), pattern, `missing ${name} must be reported by name`);
  }
});

test("a destination sidecar naming the wrong statistical operation blocks the build", () => {
  // THE central guard. Operations 238 and 239 publish series with identical
  // names through the same dimension, and the 239 values are roughly fifteen
  // times smaller. Provenance that names a different survey than the pinned one
  // means the artifact and its documentation disagree about which survey
  // produced the numbers.
  for (const wrong of [239, 180, "238", null, undefined]) {
    const artifacts = healthyArtifacts();
    artifacts[DEST_META].source.statistical_operation = wrong;
    const result = run(artifacts);
    assert.equal(result.ok, false, `operation ${JSON.stringify(wrong)} must block the build`);
    assert.match(errorText(result), /declares statistical operation/);
    assert.match(errorText(result), /the registry pins 238/);
  }

  // And the reason is spelled out, so a reviewer meeting this failure for the
  // first time learns what it is protecting against.
  const artifacts = healthyArtifacts();
  artifacts[DEST_META].source.statistical_operation = 239;
  assert.match(errorText(run(artifacts)), /Operation 239 publishes identically named series/);
});

test("the registry must pin an expected operation id for the destination series", () => {
  // Without the pin there is nothing to check the sidecar against, which would
  // silently disable the survey-identity guard.
  const registry = testRegistry();
  const source = registry.sources.find((s) => s.id === "hotel_demand");
  delete source.expected_operation_id;
  const result = run(healthyArtifacts(), registry);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /declares no expected_operation_id/);

  // The real registry carries it.
  assert.equal(REAL_REGISTRY.sources.find((s) => s.id === "hotel_demand").expected_operation_id, 238);
});

test("a destination sidecar with the wrong geography blocks the build", () => {
  for (const [name, mutate, pattern] of [
    [
      "a different municipality",
      (m) => (m.geography.municipality_code = "08019"),
      /records municipality "08019", but the registry declares 28079/,
    ],
    [
      "no municipality code",
      (m) => delete m.geography.municipality_code,
      /records municipality undefined, but the registry declares 28079/,
    ],
    [
      "a sub-municipal level",
      (m) => (m.geography.resolved_level = "barrio"),
      /records geography\.resolved_level "barrio", not "municipality"/,
    ],
    [
      "no resolved level",
      (m) => delete m.geography.resolved_level,
      /not "municipality"/,
    ],
    [
      "geography removed entirely",
      (m) => delete m.geography,
      /not "municipality"/,
    ],
  ]) {
    const artifacts = healthyArtifacts();
    mutate(artifacts[DEST_META]);
    const result = run(artifacts);
    assert.equal(result.ok, false, `${name} must block the build`);
    assert.match(errorText(result), pattern);
  }
});

test("a destination sidecar whose geography gate has not passed blocks the build", () => {
  for (const state of ["CONDITIONAL", "FAIL", "", undefined, "pass"]) {
    const artifacts = healthyArtifacts();
    artifacts[DEST_META].geography.hard_gate_1 = state;
    const result = run(artifacts);
    assert.equal(result.ok, false, `hard_gate_1 ${JSON.stringify(state)} must block the build`);
    assert.match(errorText(result), /records geography\.hard_gate_1 as/);
    assert.match(errorText(result), /would put an unverified claim in front of the reader/);
  }
});

test("a destination sidecar that does not describe the committed series blocks the build", () => {
  const artifacts = healthyArtifacts();
  artifacts[DEST_META].schema_fingerprint = "a".repeat(64);
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /schema fingerprints disagree/);
  assert.match(errorText(result), /the provenance does not describe the committed series/);

  // Reported once, not twice.
  const matches = result.errors.filter((e) => /fingerprints disagree/.test(e));
  assert.equal(matches.length, 1, "a fingerprint mismatch must be reported as a single failure");
});

test("a healthy destination sidecar publishes, and the real committed one passes", () => {
  // The fixture, complete, is publishable.
  assert.equal(run(healthyArtifacts()).ok, true);

  // And so is the real committed sidecar, against the real registry: the gate
  // above is only useful if it is satisfied by what this repository ships.
  const committedRegistry = {
    ...REAL_REGISTRY,
    sources: REAL_REGISTRY.sources.filter((s) => s.id === "hotel_demand"),
  };
  const { errors } = validateDeployment({
    registry: committedRegistry,
    artifacts: readArtifacts(fileURLToPath(new URL("../data/", import.meta.url))),
    generatedAt: GENERATED_AT,
  });
  assert.deepEqual(errors, [], `the committed destination sidecar must validate: ${errors.join(" | ")}`);
});

test("counts joined to a different barrio geography than the one shipped block the build", () => {
  // A numerator resolved against boundaries that have since moved is the
  // quiet mis-join this check exists to catch.
  const artifacts = healthyArtifacts();
  artifacts["accommodation/madrid_vut_licences.meta.json"].geography_linkage.barrio_geography_version = "v3.3.0";
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /resolved against barrio geography v3\.3\.0, but the committed geography ships v3\.4\.1/);
  assert.match(errorText(result), /Re-run the builder against the current geography/);

  // Agreement passes, and the audit line still reports the version.
  const healthy = run(healthyArtifacts());
  assert.deepEqual(healthy.errors, []);
  const layer = healthy.manifest.layers.find((l) => l.source_id === "vut_licences");
  assert.ok(layer.warnings.some((w) => /joined to barrio geography v3\.4\.1/.test(w)));
});

test("the sidecar gate does not weaken when only one field is wrong", () => {
  // Each field is independently required: fixing one does not excuse another.
  const artifacts = healthyArtifacts();
  const meta = artifacts["accommodation/madrid_vut_licences.meta.json"];
  delete meta.interpretation_ceiling;
  delete meta.unit_of_analysis;
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /interpretation_ceiling/);
  assert.match(errorText(result), /unit_of_analysis\.vut_units/);
});

test("the REAL committed licensed-VUT sidecar satisfies the gate", () => {
  // Runs the real registry's real rules against the real committed files, so a
  // future edit that strips required provenance fails here rather than on the
  // deploy runner.
  const committedRegistry = {
    ...REAL_REGISTRY,
    sources: REAL_REGISTRY.sources.filter((s) => s.id === "vut_licences" || s.id === "geography"),
  };
  const { errors, warnings, manifest } = validateDeployment({
    registry: committedRegistry,
    artifacts: readArtifacts(fileURLToPath(new URL("../data/", import.meta.url))),
    generatedAt: GENERATED_AT,
  });

  assert.deepEqual(errors, [], `the committed sidecar must satisfy the gate: ${errors.join(" | ")}`);
  assert.deepEqual(warnings, [], `and must do so without warnings: ${warnings.join(" | ")}`);

  const layer = manifest.layers.find((l) => l.source_id === "vut_licences");
  assert.equal(layer.state, "available");
  // Still no invented period, and the real geography version is reported.
  assert.equal(layer.source_period, null);
  assert.equal(layer.source_period_known, false);
  assert.ok(layer.warnings.some((w) => /joined to barrio geography v3\.4\.1/.test(w)));
});

test("an incoherent licence grant-date span blocks the build", () => {
  const artifacts = healthyArtifacts();
  const span = artifacts["accommodation/madrid_vut_licences.json"].source_state.grant_date_span;
  span.earliest_grant_date = "2026-09-02";
  span.latest_grant_date = "2019-03-06";
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /grant-date span is incoherent/);
});

test("a real published zero in the licensed-VUT artifact is valid and publishable", () => {
  // The one documented exception to "missing is not zero", and it must not be
  // mistaken for a broken artifact: the fixture deliberately contains zeros.
  const artifacts = healthyArtifacts();
  const vut = artifacts["accommodation/madrid_vut_licences.json"];
  const zeros = vut.records.filter((r) => r.geography_level === "barrio" && r.vut_units === 0);
  assert.ok(zeros.length > 0, "fixture precondition: some barrios carry a published zero");

  const result = run(artifacts);
  assert.deepEqual(result.errors, []);
  const layer = result.manifest.layers.find((l) => l.source_id === "vut_licences");
  assert.equal(layer.state, "available");
});

test("the manifest cannot present the packaged fallback as authoritative Madrid evidence", () => {
  const result = run(healthyArtifacts());
  const fallback = result.manifest.layers.find((l) => l.source_id === "snapshot_fallback");

  // Not a deployment snapshot, and not attributed to an official authority.
  assert.equal(fallback.provenance_state, "packaged_sample");
  assert.equal(fallback.rebuilt_at_deploy, false);
  assert.match(fallback.authority, /^MIXED/);
  assert.doesNotMatch(fallback.authority, /Madrid Destino \/ esmadrid\.com$/);

  // It must say where its records really come from, and say it is a sample.
  assert.equal(fallback.provenance_reference, "data/snapshot_provenance.json");
  assert.match(fallback.interpretation_ceiling, /non-exhaustive/i);
  assert.match(fallback.interpretation_ceiling, /SNAPSHOT SAMPLE/);
  // #290: the sample covers museums and tourist information only. Accommodation
  // is an official register committed to this repository, so it has no packaged
  // stand-in and can never be served from another publisher's records.
  assert.match(fallback.interpretation_ceiling, /museums and tourist information ONLY/);
  assert.match(fallback.interpretation_ceiling, /never be served from an OpenStreetMap-derived sample/);
  assert.match(fallback.authority, /REMOVED on 7 December 2026/);

  // Only a mixed-provenance layer needs the pointer; the rest stay null.
  const stay = result.manifest.layers.find((l) => l.source_id === "stay");
  assert.equal(stay.provenance_reference, null);
  assert.equal(stay.provenance_state, "deployment_snapshot");
});

// ------------------------------------------------------------------ real registry

test("source registry is internally coherent", () => {
  const ids = REAL_REGISTRY.sources.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "source ids must be unique");
  const info = REAL_REGISTRY.sources.find((source) => source.id === "info");
  assert.equal(info.integrity_guardrail.min_count, 4, "info structural floor stays unchanged");
  // Recalibrated on the deduplicated union of catalogues 201105 and 206577 (#290).
  assert.equal(info.integrity_guardrail.baseline_count, 16, "info baseline follows the union of the declared catalogues");
  assert.equal(info.integrity_guardrail.min_count, 4, "the structural floor itself is unchanged");
  assert.deepEqual(info.catalogues.members.map((m) => m.id), ["201105", "206577"]);
  assert.equal(info.catalogues.union, "DEDUPLICATED_UNION");
  assert.equal(info.update_frequency, "DAILY", "the publisher declares a daily update cadence");
  assert.equal(info.unavailable_under_guardrail_is_allowed, true);
  assert.match(info.unavailable_under_guardrail_note, /unknown coverage, not a citywide count or zero/);

  for (const source of REAL_REGISTRY.sources) {
    assert.ok(source.display_name, `${source.id} needs a display_name`);
    assert.ok(source.authority, `${source.id} needs an authority`);
    assert.ok(source.artifact, `${source.id} needs an artifact`);
    assert.ok(source.builder, `${source.id} needs a builder`);
    assert.ok(source.interpretation_ceiling, `${source.id} needs an interpretation_ceiling`);
    assert.ok(source.source_period_semantics, `${source.id} needs source_period_semantics`);
    assert.equal(typeof source.blocks_deployment, "boolean", `${source.id} must declare blocks_deployment`);
    assert.ok(
      [
        "operational",
        "context",
        "observed_evidence",
        "research_evidence",
        "packaged_fallback",
        "reference",
        // A committed administrative indicator the interface reports for a whole
        // official area. Distinct from "reference" (join material such as the
        // geography and the denominator) and from "context" (cartographic
        // context that is never a numerator).
        "administrative_context",
        // A citywide official statistical series shown on its own surface.
        // Distinct from "administrative_context" (an administrative fact about
        // one official AREA the Lens is in) because it is a survey ESTIMATE for
        // the whole municipality and is attached to no sub-municipal geography
        // at all.
        "destination_context",
      ].includes(source.role),
      `${source.id} has an unknown role`
    );
    assert.ok(
      [
        "deployment_snapshot",
        "committed_research_evidence",
        "packaged_sample",
        "committed_reference_geography",
        "committed_reference_evidence",
        "committed_administrative_snapshot",
        "committed_fingerprinted_administrative_snapshot",
        "committed_statistical_snapshot",
        // Official planning-ambito polygons and codes: join/orientation material
        // whose publisher declares no date at all, retrieved through the
        // catalogued route that states the reuse conditions (#68).
        "committed_reference_geometry",
        // ONE dated edition of each official planning family, pinned by its own
        // stated reference date and its content fingerprint (#68).
        "committed_edition_snapshot",
        // The committed official-callejero NDP crosswalk: reference/join material
        // fingerprinted and pinned to the Gate M edition (#71).
        "committed_fingerprinted_crosswalk",
      ].includes(source.provenance_state),
      `${source.id} must declare a known provenance_state`
    );
    assert.equal(
      source.provenance_state === "deployment_snapshot",
      source.rebuilt_at_deploy === true,
      `${source.id}: provenance_state and rebuilt_at_deploy disagree`
    );
    // Every source that HAS a geometry must declare which envelope its records
    // are expected to fall in. A source may declare null instead, but only by
    // explaining why a spatial envelope would be meaningless for it - which is
    // true of a citywide statistical series carrying no coordinates at all.
    if (source.expected_spatial_scope === null) {
      assert.ok(
        source.spatial_scope_note,
        `${source.id} declares no spatial scope and must explain why`
      );
    } else {
      assert.ok(
        REAL_REGISTRY.spatial_scopes[source.expected_spatial_scope],
        `${source.id} references undefined scope ${source.expected_spatial_scope}`
      );
    }

    // K2: an enumerated analytical scope, declared in spatial_scopes.analytical_scopes
    // and distinct from the integrity-envelope expected_spatial_scope above.
    assert.ok(
      REAL_REGISTRY.spatial_scopes.analytical_scopes?.[source.scope],
      `${source.id} must declare an analytical scope defined in spatial_scopes.analytical_scopes`
    );
    assert.ok(ANALYTICAL_SCOPES.includes(source.scope), `${source.id} analytical scope out of vocabulary`);
    assert.notEqual(
      source.scope,
      source.expected_spatial_scope,
      `${source.id}: analytical scope and integrity envelope must not be the same token`
    );

    // K2: the five-field freshness contract, present with valid closed vocabulary.
    // Nulls are explicit facts, never inferred; retrieved_at follows the
    // committed-vs-rebuilt rule.
    for (const field of ["reference_date", "published_at", "retrieved_at", "update_frequency", "source_state"]) {
      assert.ok(field in source, `${source.id} must carry freshness field ${field}`);
    }
    assert.ok(UPDATE_FREQUENCIES.includes(source.update_frequency), `${source.id} update_frequency out of vocabulary`);
    assert.ok(SOURCE_STATES.includes(source.source_state), `${source.id} source_state out of vocabulary`);
    assert.ok(
      source.reference_date === null || /^\d{4}-\d{2}(-\d{2})?$/.test(source.reference_date),
      `${source.id} reference_date must be an ISO month, ISO date, or null`
    );
    assert.ok(
      source.published_at === null || /^\d{4}-\d{2}-\d{2}$/.test(source.published_at),
      `${source.id} published_at must be an ISO date or null`
    );
    if (source.rebuilt_at_deploy) {
      assert.equal(
        source.retrieved_at,
        null,
        `${source.id}: a rebuilt-at-deploy source resolves retrieved_at at deploy, so its registry value must be null`
      );
    } else {
      assert.ok(
        typeof source.retrieved_at === "string" && /^\d{4}-\d{2}-\d{2}/.test(source.retrieved_at),
        `${source.id}: a committed source must carry a real retrieved_at`
      );
    }
    // No committed snapshot may claim a DAILY cadence as currency.
    if (source.rebuilt_at_deploy === false) {
      assert.notEqual(source.update_frequency, "DAILY", `${source.id}: a committed snapshot must not claim DAILY`);
    }

    if (source.shape === "destination_demand_series") {
      // A monthly series has neither an exact administrative-count contract nor
      // a record-collapse floor: its integrity guardrail is a minimum series
      // LENGTH, because the failure it guards against is a truncated download.
      const counts = source.expected_counts;
      assert.ok(counts, `${source.id} needs expected_counts`);
      assert.ok(counts.months_minimum > 0, `${source.id} needs a months_minimum floor`);
      assert.ok(
        counts.months_minimum <= counts.baseline_months,
        `${source.id} floor ${counts.months_minimum} must not exceed its baseline ${counts.baseline_months}`
      );
      assert.ok(counts.calibrated_on, `${source.id} guardrail needs a calibration date`);
      assert.ok(counts.note, `${source.id} guardrail needs a stated rationale`);
    } else if (source.shape === "destination_domestic_origins") {
      const guard = source.integrity_guardrail;
      assert.ok(guard, `${source.id} needs an integrity_guardrail`);
      assert.ok(guard.rationale, `${source.id} guardrail needs a stated rationale`);
      assert.ok(guard.calibrated_on, `${source.id} guardrail needs a calibration date`);
      assert.ok(guard.minimum_rows_per_published_month > 0, `${source.id} needs a per-published-month floor`);
      assert.ok(guard.baseline_months > 0, `${source.id} needs a baseline month count`);
      assert.ok(guard.baseline_rows_per_published_month >= guard.minimum_rows_per_published_month, `${source.id} per-month floor must not exceed its calibrated baseline`);
    } else if (source.shape === "planning_ambito_geometry") {
      // The official planning layer is a MIXED UNIVERSE, so it has neither an
      // exact-count contract (the publisher may add or remove an ambito) nor a
      // count of a fixed administrative division. Its guardrail is a collapse
      // floor, and the pinned class counts beside it make a change in the
      // universe a visible diff rather than a silent one.
      const guard = source.integrity_guardrail;
      assert.ok(guard, `${source.id} needs an integrity_guardrail`);
      assert.ok(guard.rationale, `${source.id} guardrail needs a stated rationale`);
      assert.ok(guard.calibrated_on, `${source.id} guardrail needs a calibration date`);
      assert.ok(
        guard.min_count <= guard.baseline_count,
        `${source.id} guardrail floor ${guard.min_count} must not exceed its baseline ${guard.baseline_count}`
      );
      const counts = source.expected_counts;
      assert.ok(counts, `${source.id} needs expected_counts`);
      assert.ok(counts.raw_source_features > counts.included_planning_ambitos, `${source.id} must record the mixed universe it filtered`);
      assert.equal(
        counts.included_planning_ambitos + counts.excluded_norma_zonal_grade + counts.excluded_non_developable_land_class,
        counts.raw_source_features,
        `${source.id} must account for every raw feature: nothing is silently discarded`
      );
      assert.match(counts.note, /mixed universe/i, `${source.id} must state that the raw count is not an ambito count`);
      assert.match(counts.note, /prohibited wording/i, `${source.id} must record that "765 ambitos" is prohibited`);
    } else if (source.shape === "planning_ambito_state") {
      // Two families, two row floors: the estado edition publishes one row per
      // ambito while the edificabilidad edition publishes one row per situacion,
      // so a single min_count would be the wrong instrument for both.
      const guard = source.integrity_guardrail;
      assert.ok(guard, `${source.id} needs an integrity_guardrail`);
      assert.ok(guard.rationale, `${source.id} guardrail needs a stated rationale`);
      assert.ok(guard.calibrated_on, `${source.id} guardrail needs a calibration date`);
      assert.ok(
        guard.min_development_state_rows <= guard.baseline_development_state_rows,
        `${source.id} development-state floor must not exceed its baseline`
      );
      assert.ok(
        guard.min_buildability_rows <= guard.baseline_buildability_rows,
        `${source.id} buildability floor must not exceed its baseline`
      );
      // Exact joins only: normalising a code would merge an annulled ambito with
      // its Revision Parcial replacement.
      assert.equal(source.expected_joins.matching, "EXACT");
      assert.equal(source.expected_joins.normalisation, "NONE");
      assert.match(source.expected_joins.note, /-RP suffix is NEVER stripped/);
      // Four independent published fields, and no dwelling count anywhere.
      assert.equal(source.published_fields.phase_fields.length, 4);
      assert.equal(source.published_fields.phase_fields_are_independent, true);
      assert.match(source.published_fields.no_scalar_stage, /no overall stage/i);
      assert.deepEqual(source.published_fields.excluded_columns, ["Colectiva. Nº Viviendas", "Unifamiliar. Nº Viviendas"]);
      assert.match(source.published_fields.excluded_columns_reason, /not a count of\s+dwelling units/i);
      assert.equal(source.published_fields.buildability_unit, "m2 edificable");
    } else if (["address_point_crosswalk", "address_point_licences"].includes(source.shape)) {
      // The K9 crosswalk and licence layer guard against an INGESTION COLLAPSE,
      // not a fixed administrative count: the floors are a match rate, a
      // resolved-rows floor and a historical-recovery floor, pinned to Gate M.
      const guard = source.integrity_guardrail;
      assert.ok(guard, `${source.id} needs an integrity_guardrail`);
      assert.ok(guard.rationale, `${source.id} guardrail needs a stated rationale`);
      assert.ok(guard.baseline?.calibrated_on, `${source.id} guardrail needs a calibration date`);
      assert.ok(
        guard.min_row_match_rate > 0 && guard.min_row_match_rate <= 1,
        `${source.id} needs a match-rate floor in (0, 1]`
      );
      assert.ok(
        Number.isInteger(guard.min_resolved_rows) && guard.min_resolved_rows <= guard.baseline.resolved_rows,
        `${source.id} resolved-rows floor must not exceed its baseline`
      );
      assert.ok(
        Number.isInteger(guard.min_historical_recovered) && guard.min_historical_recovered >= 0,
        `${source.id} needs a historical-recovery floor`
      );
      if (source.shape === "address_point_licences") {
        for (const family of [
          "BUILDING_URBANISTIC_LICENCE_FAMILY",
          "ACTIVITY_LICENCE_FAMILY",
          "TEMPORARY_ACTIVITY_FAMILY",
        ]) {
          assert.ok(
            guard.min_family_counts?.[family] <= guard.baseline.family_counts[family],
            `${source.id} ${family} floor must not exceed its baseline`
          );
        }
      }
    } else if (["admin_geography", "admin_population", "admin_licence_counts", "admin_hospitality_context"].includes(source.shape)) {
      // The administrative geography, the population denominator and the
      // licensed-VUT numerator have an exact-count contract, not a collapse
      // floor: they cover exactly the official number of districts and barrios,
      // so a min_count guardrail would be the wrong instrument.
      const counts = source.expected_counts;
      assert.ok(counts, `${source.id} needs expected_counts`);
      assert.equal(counts.districts, 21, `${source.id} must expect 21 districts`);
      assert.equal(counts.barrios, 131, `${source.id} must expect 131 barrios`);
    } else if (source.shape === "admin_rate_percent") {
      // Barrio-only exact-count contract: the publisher's district figure is on a
      // different basis (it includes persons coded 'no consta'), so this source
      // deliberately carries no district or municipality records.
      const counts = source.expected_counts;
      assert.ok(counts, `${source.id} needs expected_counts`);
      assert.equal(counts.barrios, 131, `${source.id} must expect 131 barrios`);
      assert.equal(counts.districts, undefined, `${source.id} must not claim district records`);
    } else {
      const guard = source.integrity_guardrail;
      assert.ok(guard, `${source.id} needs an integrity_guardrail`);
      assert.ok(guard.rationale, `${source.id} guardrail needs a stated rationale`);
      assert.ok(guard.calibrated_on, `${source.id} guardrail needs a calibration date`);
      assert.ok(
        guard.min_count <= guard.baseline_count,
        `${source.id} guardrail floor ${guard.min_count} must not exceed its baseline ${guard.baseline_count}`
      );
    }
  }

  // The integrity-envelope boxes (referenced by expected_spatial_scope) are the
  // spatial_scopes entries that carry coordinates. The analytical_scopes block is
  // a different concept (what a value MEANS) and is validated separately, so the
  // two must never be conflated here.
  const boxes = Object.entries(REAL_REGISTRY.spatial_scopes).filter(
    ([, v]) => v && typeof v === "object" && typeof v.lat_min === "number"
  );
  assert.ok(boxes.length >= 3, "the integrity-envelope boxes must remain defined");
  for (const [, scope] of boxes) {
    assert.ok(scope.lat_min < scope.lat_max && scope.lon_min < scope.lon_max);
    assert.ok(scope.note, "each scope must explain what it is for");
  }

  // Every enumerated analytical scope is defined with a one-line definition, and
  // the registry's set matches the pure model's closed enum exactly.
  const analytical = REAL_REGISTRY.spatial_scopes.analytical_scopes;
  assert.ok(analytical, "the registry must define analytical_scopes");
  assert.deepEqual(
    Object.keys(analytical).sort(),
    [...ANALYTICAL_SCOPES].sort(),
    "registry analytical_scopes must match the closed enum in js/evidence-scope.js"
  );
  for (const [id, def] of Object.entries(analytical)) {
    assert.ok(
      typeof def.definition === "string" && def.definition.length > 0,
      `${id} analytical scope needs a one-line definition`
    );
    assert.equal(def.lat_min, undefined, `${id} is an analytical scope, not an integrity box`);
  }

  assert.equal(REAL_REGISTRY.contract_version, "1.1.0", "registry must be at contract 1.1.0");
  assert.match(REAL_REGISTRY.guardrail_note, /not a tourism indicator/i);
});

test("the evidence vocabulary distinguishes a register from a licence", () => {
  // The taxonomy is extended, not redesigned: each new family is added only
  // because an existing one would MISLABEL the source.
  //
  //   ADMINISTRATIVE_REGISTER  an enumerated administrative universe (the Padron)
  //   ADMINISTRATIVE_LICENSE   a granted administrative ACT, which is not a universe
  //   OBSERVED                 located records observed in the world
  //   MODEL-DERIVED            a model output, not a measurement
  //   REFERENCE                join material: geography and identifiers
  //   OFFICIAL_STATISTICAL_SERIES
  //                            a SAMPLE-BASED ESTIMATE produced by an official
  //                            statistical operation, carrying its own
  //                            provisional/definitive revision status and its
  //                            own statistical-confidentiality suppression. It
  //                            is not a register: nobody is enumerated, and the
  //                            publisher may withhold a value. It is not
  //                            OBSERVED: it is an estimate, not a record. It is
  //                            not MODEL-DERIVED: it comes from a statutory
  //                            survey of real establishments, not a simulation.
  //   ADMINISTRATIVE_PLANNING_STATE
  //                            an administrative STATE a planning instrument
  //                            publishes about an area, plus the buildability
  //                            that instrument makes available there. Not a
  //                            register: nothing is enumerated. Not a licence:
  //                            no act has been granted to anyone. Not OBSERVED:
  //                            a published phase value is an administrative
  //                            state, never a measurement of physical
  //                            construction. Not a statistical series: it is a
  //                            plan's own record, not a survey estimate.
  const families = new Set(REAL_REGISTRY.sources.map((s) => s.evidence_type));
  assert.deepEqual(
    [...families].sort(),
    [
      "ADMINISTRATIVE_LICENSE",
      "ADMINISTRATIVE_PLANNING_STATE",
      "ADMINISTRATIVE_REGISTER",
      "MODEL-DERIVED",
      "OBSERVED",
      "OFFICIAL_STATISTICAL_SERIES",
      "REFERENCE",
    ]
  );

  const hotel = REAL_REGISTRY.sources.find((s) => s.id === "hotel_demand");
  assert.equal(hotel.evidence_type, "OFFICIAL_STATISTICAL_SERIES");
  // The two properties that make it a different family from everything above:
  // a revision status per observation, and a publisher that may withhold.
  assert.match(hotel.source_period_semantics, /Definitivo or Provisional/);
  assert.match(hotel.zero_semantics, /NULL/);
  assert.equal(hotel.rebuilt_at_deploy, false);
  assert.equal(hotel.provenance_state, "committed_statistical_snapshot");
  assert.match(hotel.deployment_source_role, /COMMITTED STATISTICAL SNAPSHOT/);
  assert.match(hotel.deployment_source_role, /Nothing about this layer is live data/);

  const vut = REAL_REGISTRY.sources.find((s) => s.id === "vut_licences");
  const population = REAL_REGISTRY.sources.find((s) => s.id === "population");
  assert.equal(vut.evidence_type, "ADMINISTRATIVE_LICENSE");
  assert.equal(population.evidence_type, "ADMINISTRATIVE_REGISTER");
  assert.notEqual(vut.evidence_type, population.evidence_type);

  // The licence source is a committed snapshot, never presented as live data.
  assert.equal(vut.rebuilt_at_deploy, false);
  assert.equal(vut.provenance_state, "committed_administrative_snapshot");
  assert.match(vut.deployment_source_role, /COMMITTED ADMINISTRATIVE SNAPSHOT/);
  assert.match(vut.deployment_source_role, /does NOT mean the upstream source was re-fetched/);
  assert.match(vut.deployment_source_role, /Nothing about this layer is live data/);
});

test("the licensed-VUT registry entry states its ceiling and refuses the forbidden readings", () => {
  const vut = REAL_REGISTRY.sources.find((s) => s.id === "vut_licences");

  // What it IS.
  assert.match(vut.interpretation_ceiling, /GRANTED/);
  assert.match(vut.interpretation_ceiling, /tourist-dwelling units those licences include/);
  assert.match(vut.interpretation_ceiling, /a licence is NOT a dwelling/i);
  assert.match(vut.interpretation_ceiling, /WHOLE OFFICIAL BARRIO/);
  assert.match(vut.interpretation_ceiling, /never be spatially distributed into a circular/i);

  // What it is NOT. Each of these is a claim the source cannot support.
  for (const forbidden of [
    /does NOT establish that the dwellings are currently operating/i,
    /NOT all VUT/,
    /NOT all accommodation/,
    /NOT beds, rooms or places/,
    /NOT platform listings/,
    /legality of any platform listing/i,
    /NOT a measure of tourism pressure/i,
    /overtourism/i,
    /saturation/i,
    /carrying capacity/i,
    /displacement/i,
    /never ranked, banded, scored or mapped as a heat surface/i,
    /the denominator is registered residents, never homes or households/i,
  ]) {
    assert.match(vut.interpretation_ceiling, forbidden, `the ceiling must state: ${forbidden}`);
  }

  // The period contract, which is the delicate part: no invented reference date.
  assert.equal(vut.source_period_exposed_by_source, false);
  assert.match(vut.source_period_semantics, /declares NO reference date and NO effective date/);
  assert.match(vut.source_period_semantics, /not publication or reference/);
  assert.match(vut.source_period_semantics, /never shown as one shared period/);

  // The zero is a real zero, and a failure is never degraded into one.
  assert.equal(vut.zero_is_a_real_zero, true);
  assert.match(vut.zero_semantics, /must never be degraded into a zero/);
});

test("the accommodation layer declares a strictly municipal scope, never a regional one", () => {
  const scopes = REAL_REGISTRY.spatial_scopes;

  // The old name invited reading an accommodation layer as a Comunidad de Madrid contract.
  assert.ok(!("madrid_region" in scopes), "no scope may be named madrid_region");

  // With #290 the layer stopped being the Madrid Destino city-and-surroundings
  // feed and became the regional register SELECTED TO THE MUNICIPALITY by the
  // register's own localidad field, placed on municipal address points. Its
  // envelope is therefore the municipal one, and the scope tightened rather
  // than widened: the authority is regional, the extent is not.
  const stay = REAL_REGISTRY.sources.find((s) => s.id === "stay");
  assert.equal(stay.expected_spatial_scope, "madrid_city_area");
  assert.equal(stay.warn_outside_scope, "madrid_city_area");

  // The municipal box is an integrity envelope and says so itself: its job is
  // to catch null-island, swapped or unconverted coordinates, not to assert a
  // boundary or a coverage claim.
  const scope = scopes[stay.expected_spatial_scope];
  assert.match(scope.note, /not to assert an administrative boundary/);

  // Nothing in the registry may read this source as regional evidence, and the
  // ceiling must say in words whose register it is.
  assert.doesNotMatch(JSON.stringify(REAL_REGISTRY), /feed is regional/);
  assert.match(stay.interpretation_ceiling, /NOT a municipal register: the register's authority is the Comunidad de Madrid/);
  assert.match(stay.interpretation_ceiling, /selected to the municipality of Madrid by the register's own localidad field/);
});

test("the accommodation layer is an administrative register and says what it is not", () => {
  // Gate A ruled the Madrid Destino feed a tourism-promotion catalogue, not a
  // register, and #290 replaced it: the source IS now an administrative
  // register, so the overclaim to guard against changed. The layer must not be
  // read as the accommodation stock of Madrid, as capacity, or as what is
  // trading today, and it must never be summed with the licensed-VUT layer.
  const stay = REAL_REGISTRY.sources.find((s) => s.id === "stay");

  assert.equal(stay.evidence_type, "ADMINISTRATIVE_REGISTER");
  assert.match(stay.evidence_type_note, /no longer observations in a tourism-promotion catalogue/);

  assert.match(stay.interpretation_ceiling, /Counted ONE PER ESTABLISHMENT/);
  assert.match(stay.interpretation_ceiling, /NOT capacity, beds, places or rooms/);
  assert.match(stay.interpretation_ceiling, /NOT evidence that an establishment is open on any given day/);
  assert.match(stay.interpretation_ceiling, /NOT the accommodation stock of Madrid/);
  assert.match(stay.interpretation_ceiling, /must never be summed with the licensed-VUT layer/);

  // The exclusions and the unresolved remainder are stated as numbers, so the
  // ceiling itself carries the layer's coverage limit.
  assert.match(stay.interpretation_ceiling, /viviendas de uso turistico \(4,307 register rows in Madrid\) and casas de huespedes \(387\) are excluded by design/);
  assert.match(stay.interpretation_ceiling, /160 of the 1,187 remaining establishments could not be placed on an official address point/);
  assert.match(stay.interpretation_ceiling, /86\.5% of the candidate register visible/);

  // Several establishments really do share a doorway, so the ceiling says that a
  // second marker at one point is a second establishment and not a duplicate.
  assert.match(stay.interpretation_ceiling, /265 of the 1,027 establishments sit on a coordinate shared with another/);
  assert.match(stay.interpretation_ceiling, /never be read as one point per building/);

  // Every coordinate is an official address point, and the registry says so.
  assert.equal(stay.crosswalk_evidence.coordinate_provenance, "OFFICIAL_CALLEJERO_ADDRESS_POINT");
  assert.equal(stay.crosswalk_evidence.provenance_state, "committed_fingerprinted_crosswalk");
  assert.match(stay.crosswalk_evidence.claim, /no street or barrio centroid, no number interpolation and no\s+third-party geocoder/);
  assert.match(stay.crosswalk_evidence.not_a_claim, /not coverage evidence/);
  assert.equal(stay.crosswalk_evidence.unresolved_are_published_as_states, true);

  // The dead feed must not be reachable as this layer's authority any more.
  assert.doesNotMatch(stay.authority, /Madrid Destino|esmadrid/i);
  assert.ok(stay.authoritative_builder.must_not_include_any.includes("esmadrid"));
  assert.ok(stay.authoritative_builder.must_not_include_any.includes("Madrid Destino"));
  assert.ok(stay.authoritative_builder.must_include_any.includes("Comunidad de Madrid tourism register"));
});

test("the packaged fallback declares mixed provenance and points at its record", () => {
  const fallback = REAL_REGISTRY.sources.find((s) => s.id === "snapshot_fallback");

  assert.match(fallback.display_name, /multi-source/i);
  assert.match(fallback.authority, /^MIXED/);
  assert.match(fallback.authority, /NOT the same set of authorities/);
  // The OpenStreetMap-derived accommodation sample is gone (#290) and the
  // registry says so, with the reason, rather than quietly dropping it.
  assert.match(fallback.authority, /REMOVED on 7 December 2026/);
  assert.equal(fallback.provenance_reference, "data/snapshot_provenance.json");
  assert.equal(fallback.provenance_state, "packaged_sample");
  assert.match(fallback.interpretation_ceiling, /non-exhaustive/i);
  assert.match(fallback.interpretation_ceiling, /SNAPSHOT SAMPLE/);
  assert.match(fallback.source_period_semantics, /no source period of its own/);

  // The referenced file must actually carry the per-layer provenance claimed.
  const provenance = JSON.parse(
    fs.readFileSync(new URL("../data/snapshot_provenance.json", import.meta.url), "utf8")
  );
  assert.match(provenance.layers.museums.live_source, /Madrid Open Data/);
  // Accommodation can no longer be served from a sample of another publisher's
  // records: the layer is an official register with no third-party stand-in.
  assert.equal(provenance.layers.accommodation, undefined);
  assert.match(provenance.layers_removed.accommodation.former_live_source, /OpenStreetMap/);
  assert.match(provenance.layers_removed.accommodation.reason, /never stand in for one/);
  const snapshot = JSON.parse(fs.readFileSync(new URL("../data/snapshot_poi.json", import.meta.url), "utf8"));
  assert.equal(snapshot.stay, undefined, "no packaged accommodation sample may remain in the fallback ladder");
});

// ------------------------------------- planning ámbito evidence (K6, #68)
//
// The failure modes these cover are each a CONFIDENT WRONG ANSWER rather than a
// visibly empty panel: a wrong place, an invented quantity, a missing value read
// as a zero, a progression invented from four independent fields, or a dwelling
// count conjured out of an m²/100 proxy.

test("K6 a missing or empty planning geometry fails the build", () => {
  for (const broken of [null, { type: "FeatureCollection", features: [] }, { nope: true }]) {
    const artifacts = healthyArtifacts();
    artifacts["planning/madrid_ambitos.geojson"] = broken;
    const result = run(artifacts);
    assert.equal(result.ok, false, JSON.stringify(broken));
    assert.match(errorText(result), /is missing or is not a GeoJSON FeatureCollection|carries no features/);
  }
});

test("K6 a collapsed ring, a projection leak and a duplicate code each fail the build", () => {
  // A ring with fewer than four positions cannot contain a point, so a
  // containment answer built from it would be meaningless.
  let artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.geojson"].features[0].geometry.coordinates[0][0] = [[LON, LAT], [LON, LAT]];
  artifacts["planning/madrid_ambitos.meta.json"] = planningGeometryMeta(artifacts["planning/madrid_ambitos.geojson"]);
  assert.match(errorText(run(artifacts)), /their geometry has collapsed/);

  // Coordinates left in EPSG:25830 would silently move every boundary.
  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.geojson"].features[0].geometry = planningSquare(440461, 4475228, 10);
  artifacts["planning/madrid_ambitos.meta.json"] = planningGeometryMeta(artifacts["planning/madrid_ambitos.geojson"]);
  assert.match(errorText(run(artifacts)), /projection leak/);

  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.geojson"].features[1].properties.ambito_code = "APE.01.01";
  artifacts["planning/madrid_ambitos.meta.json"] = planningGeometryMeta(artifacts["planning/madrid_ambitos.geojson"]);
  assert.match(errorText(run(artifacts)), /duplicate ámbito_code "APE\.01\.01"/);
});

test("K6 a non-ámbito record from the mixed universe may not ship as a planning ámbito", () => {
  const artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.geojson"].features[0].properties.source_record_class = "NORMA_ZONAL_GRADE";
  artifacts["planning/madrid_ambitos.meta.json"] = planningGeometryMeta(artifacts["planning/madrid_ambitos.geojson"]);
  assert.match(errorText(run(artifacts)), /only the ámbito-like class may ship/);
});

test("K6 an unresolved route equivalence or an unverified reprojection fails the build", () => {
  // The issue's STOP condition, enforced at the publication gate too: geometry
  // whose reuse basis was never established must not reach a deployment.
  let artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.meta.json"].route_equivalence = { equivalent: false, verdict: "NOT_EQUIVALENT" };
  assert.match(errorText(run(artifacts)), /reuse basis for the committed geometry is unresolved/);

  artifacts = healthyArtifacts();
  delete artifacts["planning/madrid_ambitos.meta.json"].route_equivalence;
  assert.match(errorText(run(artifacts)), /route equivalence is "absent"/);

  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.meta.json"].crs.verification.within_tolerance = false;
  assert.match(errorText(run(artifacts)), /was not verified against the publisher's own/);

  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.meta.json"].crs.simplification = "DOUGLAS_PEUCKER";
  assert.match(errorText(run(artifacts)), /K6 ships unsimplified geometry/);
});

test("K6 a back-filled geometry reference date fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.meta.json"].freshness.reference_date = "2026-03-05";
  assert.match(errorText(run(artifacts)), /The null is known absence and is never back-filled/);
});

test("K6 an unclassified source record may not be silently admitted", () => {
  const artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.meta.json"].universe.excluded_by_class.UNCLASSIFIED_SOURCE_RECORD.count = 2;
  assert.match(errorText(run(artifacts)), /unclassified source record\(s\) were recorded/);
});

test("K6 a hand-edited planning artifact is caught by the recomputed fingerprint", () => {
  for (const key of ["planning/madrid_ambitos.geojson", "planning/madrid_ambito_state.json"]) {
    const artifacts = healthyArtifacts();
    // A plausible-looking edit that leaves the structure intact.
    if (key.endsWith(".geojson")) artifacts[key].features[0].properties.ambito_denomination = "EDITED BY HAND";
    else artifacts[key].ambitos["APE.01.01"].development_state.characteristic_use = "Industrial";
    const result = run(artifacts);
    assert.equal(result.ok, false, key);
    assert.match(errorText(result), /does not match the artifact's recomputed/, key);
  }
});

test("K6 a cross-era edition is refused rather than parsed as equivalent evidence", () => {
  const artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].editions.development_state.schema_era = "S1_SINGLE_STATE_PER_DISTRICT";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /not the current comparable era/);
});

test("K6 a missing stated reference date, or one the registry disagrees with, fails the build", () => {
  let artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].editions.development_state.reference_date = null;
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /states no ISO reference date/);

  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].editions.development_state.reference_date = "2025-07-01";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /does not match the selected edition's stated/);
});

test("K6 a silently changed edition identity fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].editions.available_buildability.snapshot_identity = "S2:2026-07:deadbeefcafe";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /does not match the registry's pinned/);
});

test("K7 a missing edition or a pair with duplicate editions fails deployment validation", () => {
  let artifacts = healthyArtifacts();
  delete artifacts["planning/madrid_ambito_state.json"].change_detection.current.families.S2;
  assert.match(errorText(run(artifacts)), /K7 current S2 edition is missing/);

  artifacts = healthyArtifacts();
  const state = artifacts["planning/madrid_ambito_state.json"];
  state.change_detection.current.families.S2 = clone(state.change_detection.previous.families.S2);
  artifacts["planning/madrid_ambito_state.meta.json"].fingerprint.value = planningFingerprint(state);
  const result = run(artifacts);
  assert.match(errorText(result), /K7 current edition is missing or has an unexpected source-stated reference date|K7 S2 supplies the same edition twice/);
});

test("K7 pair drift, missing fingerprint, cross-era presentation and row collapse fail deployment validation", () => {
  let artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].change_detection.pair_id = "2025-01__2026-01";
  artifacts["planning/madrid_ambito_state.meta.json"].fingerprint.value = planningFingerprint(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /K7 comparison pair drifted/);

  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].change_detection.previous.families.S1.sha256 = "";
  artifacts["planning/madrid_ambito_state.meta.json"].fingerprint.value = planningFingerprint(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /K7 previous S1 full fingerprint is missing/);

  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].change_detection.previous.families.S2.schema_era = "S2_COLECTIVA_UNIFAMILIAR";
  artifacts["planning/madrid_ambito_state.meta.json"].fingerprint.value = planningFingerprint(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /K7 S2 presents a cross-era pair as comparable/);

  artifacts = healthyArtifacts();
  const state = artifacts["planning/madrid_ambito_state.json"];
  const duplicated = Object.entries(state.change_detection.current.families.S2.records).find(([, rows]) => rows.length > 1);
  duplicated[1].pop();
  artifacts["planning/madrid_ambito_state.meta.json"].fingerprint.value = planningFingerprint(state);
  assert.match(errorText(run(artifacts)), /K7 current S2 published row multiplicity does not match the retained rows|K7 current S2 row multiplicity collapsed/);
});

test("K7 source strings remain verbatim in both pinned edition snapshots", () => {
  const artifacts = healthyArtifacts();
  const state = artifacts["planning/madrid_ambito_state.json"];
  const record = Object.values(state.change_detection.previous.families.S2.records).find((rows) => rows.length)[0];
  delete record.source_verbatim.situacion;
  artifacts["planning/madrid_ambito_state.meta.json"].fingerprint.value = planningFingerprint(state);
  assert.match(errorText(run(artifacts)), /K7 previous S2 .* lost its verbatim situacion value/);
});

test("K6 a scalar stage, a dwelling count or an aggregate Total row fails the build", () => {
  // A derived progression over four independent published fields.
  let artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].ambitos["APE.01.01"].development_state.overall_stage = "En Ejecución";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /forbidden key\(s\) overall_stage/);

  // The m²/100 proxy published as a count of homes.
  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].ambitos["APE.01.01"].available_buildability.rows[0].dwelling_count = 17.49;
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /forbidden key\(s\) dwelling_count/);

  // The excluded source column itself.
  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].ambitos["APE.01.01"].available_buildability.rows[0].use_classes.colectiva_residencial.source_column =
    "Colectiva. Nº Viviendas";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /excluded dwelling-proxy column .* appears in the published artifact/);

  // A city total published as one place's figure.
  artifacts = healthyArtifacts();
  const state = artifacts["planning/madrid_ambito_state.json"];
  state.ambitos.Total = JSON.parse(JSON.stringify(state.ambitos["APE.01.01"]));
  state.ambitos.Total.ambito_code = "Total";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(state);
  assert.match(errorText(run(artifacts)), /aggregate Total row\(s\) entered the per-ámbito artifact/);
});

test("K6 a bare buildability number and a missing-value-turned-zero each fail the build", () => {
  let artifacts = healthyArtifacts();
  delete artifacts["planning/madrid_ambito_state.json"].ambitos["APE.01.01"].available_buildability.rows[0].use_classes.terciario.unit;
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /carry a value without its unit/);

  // A blank published cell must stay null: missing never becomes zero.
  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].ambitos["APE.01.01"].available_buildability.rows[0].use_classes.industrial.value = 0;
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /missing never becomes zero/);
});

test("K6 four phase fields that stop being four fail the build", () => {
  let artifacts = healthyArtifacts();
  delete artifacts["planning/madrid_ambito_state.json"].ambitos["APE.01.01"].development_state.phases.urbanizacion_obras;
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /do not carry exactly the four phase fields/);

  // A published phase with no source value is a state the publisher never issued.
  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].ambitos["APE.01.01"].development_state.phases.gestion.source_value = "";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /marked PUBLISHED but carry no source value/);
});

test("K6 a normalised or collapsed join fails the build", () => {
  let artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.meta.json"].joins.S1.normalisation = "STRIP_RP";
  assert.match(errorText(run(artifacts)), /Codes join exactly and are never normalised/);

  artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.meta.json"].joins.S2.matched = 0;
  artifacts["planning/madrid_ambito_state.meta.json"].joins.S2.table_codes = 1;
  assert.match(errorText(run(artifacts)), /below the registry's expected/);

  // Unmatched records must be listed, never merely counted away.
  artifacts = healthyArtifacts();
  delete artifacts["planning/madrid_ambito_state.meta.json"].joins.S1.unmatched_in_table;
  assert.match(errorText(run(artifacts)), /does not list its unmatched records/);
});

test("K6 planning artifacts built from different universes fail the build", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["planning/madrid_ambito_state.json"].ambitos["UZPp.03.01-RP"];
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /not built from the same universe/);
});

test("K6 a planning scope mismatch fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambito_state.json"].scope = "LENS_INTERSECT_AMBITO";
  artifacts["planning/madrid_ambito_state.meta.json"] = planningStateMeta(artifacts["planning/madrid_ambito_state.json"]);
  assert.match(errorText(run(artifacts)), /does not match the registry scope/);
});

test("K6 a missing planning sidecar field fails the build", () => {
  for (const [artifactKey, metaKey, path] of [
    ["planning/madrid_ambitos.meta.json", "reuse", "reuse.conditions_url"],
    ["planning/madrid_ambitos.meta.json", "interpretation_ceiling", "interpretation_ceiling"],
    ["planning/madrid_ambito_state.meta.json", "edition_selection", "edition_selection.rule"],
    ["planning/madrid_ambito_state.meta.json", "aggregate_total_rows", "aggregate_total_rows.rule"],
  ]) {
    const artifacts = healthyArtifacts();
    delete artifacts[artifactKey][metaKey];
    const result = run(artifacts);
    assert.equal(result.ok, false, path);
    assert.match(errorText(result), new RegExp(`has no ${path.replace(/\./g, "\\.")}`), path);
  }
  // A missing sidecar altogether is reported, not shrugged off.
  for (const key of ["planning/madrid_ambitos.meta.json", "planning/madrid_ambito_state.meta.json"]) {
    const artifacts = healthyArtifacts();
    artifacts[key] = null;
    assert.match(errorText(run(artifacts)), /is missing, so the (?:geometry's|editions')/, key);
  }
});

test("K6 a planning count below the ingestion guardrail fails the build", () => {
  const artifacts = healthyArtifacts();
  artifacts["planning/madrid_ambitos.geojson"].features = [artifacts["planning/madrid_ambitos.geojson"].features[0]];
  artifacts["planning/madrid_ambitos.meta.json"] = planningGeometryMeta(artifacts["planning/madrid_ambitos.geojson"]);
  // testRegistry() scales the floor to 2, so one feature is a collapse.
  assert.match(errorText(run(artifacts)), /below the ingestion guardrail/);
});

test("exactly the layers a user-facing feature depends on block deployment", () => {
  const blocking = REAL_REGISTRY.sources.filter((s) => s.blocks_deployment).map((s) => s.id).sort();
  assert.deepEqual(blocking, [
    "bike",
    "callejero_ndp_crosswalk",
    "domestic_origin_context",
    "geography",
    "hati",
    "hospitality_commercial_context",
    "hotel_demand",
    "info",
    "municipality_reference_points",
    "museum",
    "planning_ambito_geometry",
    "planning_ambito_state",
    "population",
    "rail",
    "registered_unemployment_rate",
    "snapshot_fallback",
    "stay",
    "urban_licences",
    "vut_licences",
  ]);

  const nonBlocking = REAL_REGISTRY.sources.filter((s) => !s.blocks_deployment).map((s) => s.id).sort();
  assert.deepEqual(nonBlocking, ["park", "pedestrian"]);

  for (const id of ["park", "pedestrian"]) {
    assert.equal(REAL_REGISTRY.sources.find((s) => s.id === id).unavailable_is_allowed, true);
  }

  // The geography and the population denominator became publication gates when
  // the Area Profile started naming the official barrio of a Lens centre and
  // reporting its registered residents. They are committed artifacts, so they
  // must always be present (never an allowed unavailable state), and the
  // registry has to record why the gate exists.
  for (const id of ["geography", "population", "vut_licences"]) {
    const source = REAL_REGISTRY.sources.find((s) => s.id === id);
    assert.equal(source.unavailable_is_allowed, false, `${id} must not allow an unavailable state`);
    assert.match(
      source.blocks_deployment_note,
      /BLOCKING since the Area Profile/,
      `${id} must document why it blocks`
    );
  }

  // The two planning sources became publication gates with K6 (#68), when the
  // interface began naming the containing official planning ambito and
  // publishing its four official phase values and available buildability. Both
  // are committed artifacts, so neither may be allowed to be absent, and each
  // has to record why its gate exists.
  for (const id of ["planning_ambito_geometry", "planning_ambito_state"]) {
    const source = REAL_REGISTRY.sources.find((s) => s.id === id);
    assert.equal(source.unavailable_is_allowed, false, `${id} must not allow an unavailable state`);
    assert.match(
      source.blocks_deployment_note,
      /BLOCKING from the moment K6/,
      `${id} must document why it blocks`
    );
  }

  // Runtime graceful degradation and deployment integrity stay separate
  // concerns, and the registry has to say so for the layer the UI now reads.
  const vut = REAL_REGISTRY.sources.find((s) => s.id === "vut_licences");
  assert.match(vut.blocks_deployment_note, /plausible-looking zero/);
  assert.match(vut.blocks_deployment_note, /degrades gracefully when a runtime fetch fails/);

  // The destination series became a publication gate when the Destination
  // Context surface began publishing citywide figures with a year-over-year
  // comparison. Its runtime failure must be independent of every other surface.
  const hotel = REAL_REGISTRY.sources.find((s) => s.id === "hotel_demand");
  assert.equal(hotel.unavailable_is_allowed, false);
  assert.match(hotel.blocks_deployment_note, /BLOCKING because the Destination Context surface/);
  assert.match(hotel.blocks_deployment_note, /wrong statistical operation/);
  assert.match(
    hotel.blocks_deployment_note,
    /leaving the Area Profile, the Lens metrics, VUT and HATI untouched/
  );
});

test("the committed evidence artifacts satisfy the real registry", () => {
  // Scoped to the sources that are committed rather than fetched at deploy time,
  // because runtime_poi.json is a build artifact and is absent from a clean
  // checkout. This runs the real registry's real thresholds against the real
  // files, so a bad commit to HATI or the packaged fallback is caught here.
  const committedRegistry = {
    ...REAL_REGISTRY,
    sources: REAL_REGISTRY.sources.filter((s) => s.rebuilt_at_deploy === false),
  };
  assert.deepEqual(
    committedRegistry.sources.map((s) => s.id).sort(),
    ["callejero_ndp_crosswalk", "domestic_origin_context", "geography", "hati", "hospitality_commercial_context", "hotel_demand", "municipality_reference_points", "planning_ambito_geometry", "planning_ambito_state", "population", "registered_unemployment_rate", "snapshot_fallback", "urban_licences", "vut_licences"],
    "the set of committed, non-rebuilt sources changed; update this test deliberately"
  );

  const { errors } = validateDeployment({
    registry: committedRegistry,
    artifacts: readArtifacts(fileURLToPath(new URL("../data/", import.meta.url))),
    generatedAt: GENERATED_AT,
  });

  assert.deepEqual(errors, [], `committed artifacts must validate: ${errors.join(" | ")}`);
});

// ---------------------------------------------------------------- K2 freshness + scope

// A clone of the real registry with scaled guardrails, mutated per test. Using
// testRegistry() keeps every other source valid so each test isolates one defect.
function sourceById(registry, id) {
  return registry.sources.find((s) => s.id === id);
}

test("K2: an out-of-vocabulary update_frequency fails the build", () => {
  const registry = testRegistry();
  sourceById(registry, "population").update_frequency = "FORTNIGHTLY";
  const result = run(healthyArtifacts(), registry);
  assert.match(errorText(result), /update_frequency "FORTNIGHTLY" is not one of/);
});

test("K2: an out-of-vocabulary source_state fails the build", () => {
  const registry = testRegistry();
  sourceById(registry, "population").source_state = "FINAL";
  const result = run(healthyArtifacts(), registry);
  assert.match(errorText(result), /source_state "FINAL" is not one of/);
});

test("K2: a missing mandatory freshness field fails the build", () => {
  const registry = testRegistry();
  delete sourceById(registry, "hotel_demand").source_state;
  const result = run(healthyArtifacts(), registry);
  assert.match(errorText(result), /missing mandatory freshness field "source_state"/);
});

test("K2: a committed source with no usable retrieved_at fails the build", () => {
  const registry = testRegistry();
  // population is committed (rebuilt_at_deploy false): a null retrieved_at is not
  // allowed, and neither is a missing one.
  sourceById(registry, "population").retrieved_at = null;
  const nulled = run(healthyArtifacts(), registry);
  assert.match(errorText(nulled), /retrieved_at.*not an ISO datetime or date in the registry/s);

  const registry2 = testRegistry();
  delete sourceById(registry2, "population").retrieved_at;
  const missing = run(healthyArtifacts(), registry2);
  assert.match(errorText(missing), /missing mandatory freshness field "retrieved_at"/);
});

test("K2: an available rebuilt-at-deploy layer whose artifact has no generatedAt fails", () => {
  const registry = testRegistry();
  const artifacts = healthyArtifacts();
  delete artifacts["runtime_poi.json"].generatedAt; // POI layers are available
  const result = run(artifacts, registry);
  assert.match(errorText(result), /no usable retrieved_at; an available source must record when it was obtained/);
});

test("K2: an unknown analytical scope fails the build", () => {
  const registry = testRegistry();
  sourceById(registry, "hotel_demand").scope = "CITY_BLOCK";
  const result = run(healthyArtifacts(), registry);
  assert.match(errorText(result), /analytical scope "CITY_BLOCK" is not declared in spatial_scopes\.analytical_scopes/);
});

test("K2: a source declaring no analytical scope fails the build", () => {
  const registry = testRegistry();
  delete sourceById(registry, "geography").scope;
  const result = run(healthyArtifacts(), registry);
  assert.match(errorText(result), /declares no analytical scope/);
});

test("K2: a committed snapshot may not claim a DAILY cadence as currency", () => {
  const registry = testRegistry();
  // hotel_demand is a committed statistical snapshot.
  sourceById(registry, "hotel_demand").update_frequency = "DAILY";
  const result = run(healthyArtifacts(), registry);
  assert.match(errorText(result), /declares update_frequency DAILY while shipping a committed snapshot/);
});

test("K2: a rebuilt-at-deploy source must carry retrieved_at: null in the registry", () => {
  const registry = testRegistry();
  // museum is rebuilt at deploy; a static committed date would misreport currency.
  sourceById(registry, "museum").retrieved_at = "2026-01-01T00:00:00Z";
  const result = run(healthyArtifacts(), registry);
  assert.match(errorText(result), /must carry retrieved_at: null in the registry/);
});

test("K2: an unavailable rebuilt-at-deploy layer may carry a null retrieved_at", () => {
  // The opt-in pedestrian snapshot, not built in this checkout, is the one case
  // where a null retrieved_at is correct, mirroring its already-null source_period.
  const artifacts = healthyArtifacts();
  artifacts["pedestrian_activity.json"] = {
    available: false,
    generatedAt: null,
    source: {
      dataset: "Madrid Open Data — Aforos de peatones y bicicletas",
      datasetUrl: "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas",
      resourceUrl: "https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas/resource/x.csv",
      year: 2024,
      retrievedAt: null,
    },
    stations: [],
    counterLocations: [],
    counterLocationCount: 0,
    locationsAvailable: false,
    stationCount: 0,
    observationCount: 0,
    dateMin: null,
    dateMax: null,
    error: "Deployment snapshot not built in this checkout.",
  };
  const result = run(artifacts);
  assert.equal(result.ok, true, `pedestrian unavailable must be allowed: ${errorText(result)}`);
  const pedestrian = result.manifest.layers.find((l) => l.source_id === "pedestrian");
  assert.equal(pedestrian.state, "unavailable");
  assert.equal(pedestrian.freshness.retrieved_at, null);
});

test("K2: the manifest carries the five freshness fields and the analytical scope for every layer", () => {
  const result = run(healthyArtifacts());
  assert.equal(result.ok, true, errorText(result));
  assert.equal(result.manifest.registry_contract_version, "1.1.0");
  for (const layer of result.manifest.layers) {
    assert.ok(ANALYTICAL_SCOPES.includes(layer.analytical_scope), `${layer.source_id} must carry an analytical scope`);
    const f = layer.freshness;
    assert.ok(f, `${layer.source_id} must carry a freshness block`);
    for (const field of ["reference_date", "published_at", "retrieved_at", "update_frequency", "source_state"]) {
      assert.ok(field in f, `${layer.source_id} freshness must carry ${field}`);
    }
    assert.ok(UPDATE_FREQUENCIES.includes(f.update_frequency));
    assert.ok(SOURCE_STATES.includes(f.source_state));
    // The analytical scope and the integrity envelope are carried side by side and
    // are never the same token.
    assert.notEqual(layer.analytical_scope, layer.spatial_scope);
  }
});

test("K2: a rebuilt-at-deploy layer's manifest retrieved_at is the built artifact's generatedAt", () => {
  const result = run(healthyArtifacts());
  const museum = result.manifest.layers.find((l) => l.source_id === "museum");
  // The registry value is null (deploy-resolved); the manifest reports the real
  // artifact generatedAt, so a live fetch is never misreported as a stale date.
  assert.equal(sourceById(REAL_REGISTRY, "museum").retrieved_at, null);
  assert.equal(museum.freshness.retrieved_at, GENERATED_AT);
});

test("K2 regression: a catalogue update date never becomes reference_date or published_at (Plano de ordenación)", () => {
  // Real repo case: the geography catalogue record was last modified 2026-07-27
  // (geography/madrid_admin.meta.json), while the geometry publishes no edition
  // date. That catalogue date must NOT have leaked into reference_date/published_at.
  const meta = JSON.parse(
    fs.readFileSync(new URL("../data/geography/madrid_admin.meta.json", import.meta.url), "utf8")
  );
  const catalogueDate = meta.source_version.datasets.barrio.catalog_metadata_modified;
  assert.equal(catalogueDate, "2026-07-27");
  const geo = sourceById(REAL_REGISTRY, "geography");
  assert.equal(geo.reference_date, null, "geography reference_date must be null, not the catalogue date");
  assert.equal(geo.published_at, null, "geography published_at must be null, not the catalogue date");
  assert.notEqual(geo.reference_date, catalogueDate);
  assert.notEqual(geo.published_at, catalogueDate);

  // Gate K proof case: PGOUM 97. Plano de ordenación reports a catalogue Fecha de
  // actualización of 29/07/2026 while its coverage ends 17 April 1997. The
  // five-field contract has no field that would turn that catalogue date into
  // evidence currency: a catalogue date can only live under its own name, and
  // freshnessOf ignores it entirely.
  const plano = {
    id: "plano_ordenacion_fixture",
    scope: "PLANNING_AMBITO",
    reference_date: "1997-04-17",
    published_at: null,
    retrieved_at: "2026-10-05T00:00:00Z",
    update_frequency: "DECLARED_UNDEFINED",
    source_state: "DEFINITIVE",
    catalogue_updated_at: "2026-07-29",
  };
  const fresh = freshnessOf(plano);
  assert.equal(fresh.reference_date, "1997-04-17");
  assert.notEqual(fresh.reference_date, plano.catalogue_updated_at);
  assert.notEqual(fresh.published_at, plano.catalogue_updated_at);
  assert.ok(!("catalogue_updated_at" in fresh), "the catalogue date is not one of the five freshness fields");
});

// ------------------------------------------------------- F-02 rail reconciliation
//
// The build must carry, per CRTM service, proof that the answer to the extraction
// query was complete and stable when retrieved. It is a SECOND claim, separate
// from the extraction contract, and it never reads as coverage or completeness.

const F02 = /rail: retrieval reconciliation/;

function withRetrieval(mutate) {
  const artifacts = healthyArtifacts();
  mutate(artifacts["runtime_poi.json"].status.rail.retrieval, artifacts["runtime_poi.json"]);
  return run(artifacts);
}

test("F-02: a healthy build passes and the manifest records the reconciliation for audit", () => {
  const result = run(healthyArtifacts());
  assert.equal(result.ok, true);
  assert.equal(errorText(result), "");
  const rail = result.manifest.layers.find((l) => l.source_id === "rail");
  assert.match(rail.warnings.join(" "), /retrieval reconciliation \(query boundary only, not source completeness\): metro=RECONCILED 3\/3, cercanias=RECONCILED 1\/1/);
});

test("F-02: a rail layer without a retrieval record is refused", () => {
  const artifacts = healthyArtifacts();
  delete artifacts["runtime_poi.json"].status.rail.retrieval;
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /retrieval reconciliation record \(status\.rail\.retrieval\) is missing/);
  for (const bad of [null, "RECONCILED", [], 3]) {
    const a = healthyArtifacts();
    a["runtime_poi.json"].status.rail.retrieval = bad;
    assert.equal(run(a).ok, false, JSON.stringify(bad));
  }
});

test("F-02: a FAILED, or differently versioned or scoped, record is refused", () => {
  assert.match(errorText(withRetrieval((r) => { r.status = "FAILED"; })), /status is "FAILED"/);
  assert.match(errorText(withRetrieval((r) => { r.services.metro.status = "FAILED"; })), /mode "metro" status is "FAILED"/);
  assert.match(errorText(withRetrieval((r) => { r.contract_version = "0.9.0"; })), /contract_version/);
  assert.match(errorText(withRetrieval((r) => { r.scope = "MUNICIPAL_COVERAGE"; })), /scope is/);
  assert.match(errorText(withRetrieval((r) => { r.extraction_contract_version = "0.1.0"; })), /different extraction contract version/);
});

test("F-02: every disagreement among queried, rechecked, ID, unique, returned and enumerated counts is refused", () => {
  for (const field of ["queried_count", "queried_count_recheck", "id_count", "unique_id_count", "returned_count", "enumerated_count"]) {
    const result = withRetrieval((r) => { r.services.metro[field] += 1; });
    assert.equal(result.ok, false, field);
    assert.match(errorText(result), /counts do not all agree/, field);
  }
  assert.match(errorText(withRetrieval((r) => { r.services.metro.queried_count = "3"; })), /counts do not all agree/);
});

test("F-02: the reconciled count must equal the number of records actually published for that mode", () => {
  const artifacts = healthyArtifacts();
  const poi = artifacts["runtime_poi.json"];
  poi.layers.rail = poi.layers.rail.concat(poiRecords("rail-extra", 1, () => ({ mode: "metro" })));
  poi.status.rail.count = poi.layers.rail.length;
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /reconciled 3 feature\(s\) but 4 record\(s\) were published/);
});

test("F-02: a record reconciled against another boundary, or without a stable source, is refused", () => {
  assert.match(errorText(withRetrieval((r) => { r.services.metro.query.bounds.east = -3.6; })), /query boundary other than the extraction contract/);
  assert.match(errorText(withRetrieval((r) => { r.services.metro.query.geometry = "-3.8,40.3,-3.6,40.5"; })), /query boundary other than the extraction contract/);
  assert.match(errorText(withRetrieval((r) => { r.services.cercanias.query.crs = "EPSG:3857"; })), /query boundary other than the extraction contract/);
  assert.match(errorText(withRetrieval((r) => { r.services.metro.source_edit.stable_during_retrieval = false; })), /no stable source edit timestamp/);
  assert.match(errorText(withRetrieval((r) => { r.services.metro.source_edit.data_last_edit_date = null; })), /no stable source edit timestamp/);
  assert.match(errorText(withRetrieval((r) => { r.services.metro.retrieved_at = "yesterday"; })), /no retrieval timestamp/);
});

test("F-02: OBJECTID sets must be reconciled against an independent enumeration, and no transfer limit may be reported", () => {
  assert.match(errorText(withRetrieval((r) => { r.services.metro.object_id_reconciliation.ids_vs_enumeration = "NOT_EXPOSED"; })), /not reconciled against an independent enumeration/);
  assert.match(errorText(withRetrieval((r) => { r.services.metro.object_id_reconciliation.ids_vs_geojson = "MISMATCH"; })), /not reconciled against an independent enumeration/);
  assert.match(errorText(withRetrieval((r) => { r.services.metro.exceeded_transfer_limit.features = true; })), /reports a transfer limit or does not record it/);
  assert.match(errorText(withRetrieval((r) => { delete r.services.metro.exceeded_transfer_limit; })), /reports a transfer limit or does not record it/);
  const exposed = withRetrieval((r) => { r.services.metro.object_id_reconciliation.ids_vs_geojson = "NOT_EXPOSED"; });
  assert.equal(exposed.ok, true, "GeoJSON ids not being exposed is allowed when the independent enumeration reconciles");
});

test("F-02: a record for every required mode is demanded", () => {
  assert.match(errorText(withRetrieval((r) => { delete r.services.cercanias; })), /has no record for mode "cercanias"/);
  assert.match(errorText(withRetrieval((r) => { r.services = {}; })), /has no record for mode "metro"/);
});

test("F-02: reconciliation can never be read as coverage or completeness evidence", () => {
  assert.match(errorText(withRetrieval((r) => { r.is_coverage_evidence = true; })), /is_coverage_evidence=false and source_completeness=NOT_VERIFIED/);
  assert.match(errorText(withRetrieval((r) => { r.source_completeness = "VERIFIED"; })), /source_completeness=NOT_VERIFIED/);
  // The extraction contract's own claims are still enforced exactly as before.
  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].status.rail.extraction = { ...extractionBounds.RAIL_EXTRACTION_RECORD, completeness: "VERIFIED" };
  assert.equal(run(artifacts).ok, false);
});

test("F-02: the registry must declare the reconciliation as retrieval-only, never coverage", () => {
  const rail = (reg) => reg.sources.find((s) => s.id === "rail");
  const without = testRegistry();
  delete rail(without).retrieval_reconciliation;
  assert.match(errorText(run(healthyArtifacts(), without)), /must declare retrieval_reconciliation/);
  for (const patch of [{ is_coverage_evidence: true }, { source_completeness: "VERIFIED" }, { scope: "MUNICIPAL_COVERAGE" }, { contract_version: "2.0.0" }]) {
    const reg = testRegistry();
    Object.assign(rail(reg).retrieval_reconciliation, patch);
    assert.match(errorText(run(healthyArtifacts(), reg)), /must declare retrieval_reconciliation/, JSON.stringify(patch));
  }
});

test("F-02: a failed rail build still blocks deployment through the existing availability gate", () => {
  const artifacts = healthyArtifacts();
  const poi = artifacts["runtime_poi.json"];
  poi.layers.rail = [];
  poi.status.rail = { ...poi.status.rail, ok: false, count: 0, error: "CRTM_RECONCILIATION_FAILED[COUNT_DOES_NOT_EQUAL_ID_COUNT]: metro: count 139 but 138 IDs" };
  poi.status.rail.retrieval = { ...poi.status.rail.retrieval, status: "FAILED" };
  const result = run(artifacts);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /build reported the layer as unavailable \(builder reported: CRTM_RECONCILIATION_FAILED\[COUNT_DOES_NOT_EQUAL_ID_COUNT\]/);
  assert.match(errorText(result), /this layer blocks deployment/);
});

test("F-02: the committed registry declares reconciliation as retrieval-only", () => {
  const rail = REAL_REGISTRY.sources.find((s) => s.id === "rail");
  assert.equal(rail.retrieval_reconciliation.scope, "RETRIEVAL_WITHIN_QUERY_BOUNDARY");
  assert.equal(rail.retrieval_reconciliation.is_coverage_evidence, false);
  assert.equal(rail.retrieval_reconciliation.source_completeness, "NOT_VERIFIED");
  assert.equal(rail.extraction_bounds.completeness, "NOT_VERIFIED");
  assert.equal(rail.extraction_bounds.is_coverage_evidence, false);
  // Recalibrated with extraction contract 2.0.0 (#290): the floors are measured
  // against the municipal rectangle's observed counts, so a truncated municipal
  // response is still caught. Keeping the contract-1.0.0 floors would have made
  // them unreachable noise against a layer twice the size.
  assert.equal(rail.integrity_guardrail.min_count, 135, "the collapse guardrail is calibrated on the municipal rectangle");
  assert.equal(rail.integrity_guardrail.baseline_count, 339);
  assert.equal(rail.required_modes.modes.metro.min_count, 100);
  assert.equal(rail.required_modes.modes.cercanias.min_count, 15);
  // The superseded rectangle stays on the record, so the change is auditable.
  assert.equal(rail.extraction_bounds.superseded.contract_version, "1.0.0");
  assert.equal(rail.extraction_bounds.contract_version, "2.0.0");
});

// --- Registered unemployment rate (barrio) -------------------------------------
// The Area Profile shows this rate and the evidence export transcribes it, so a
// broken committed artifact must block the build instead of surfacing a number.

test("the registered-unemployment healthy world passes and reports its period", () => {
  const result = run(healthyArtifacts());
  assert.equal(errorText(result), "");
  const layer = result.manifest.layers.find((l) => l.source_id === "registered_unemployment_rate");
  assert.equal(layer.state, "available");
  assert.equal(layer.record_count, 131);
});

test("a missing or malformed registered-unemployment artifact cannot be published", () => {
  for (const broken of [null, {}, { records: "not-an-array" }]) {
    const artifacts = healthyArtifacts();
    artifacts["socioeconomic/madrid_registered_unemployment.json"] = broken;
    assert.equal(run(artifacts).ok, false, `a ${JSON.stringify(broken)} artifact must block the build`);
  }
});

test("a missing barrio value may never be published as a number, and a VALID rate must be plausible", () => {
  const zeroed = healthyArtifacts();
  const missingRecord = zeroed["socioeconomic/madrid_registered_unemployment.json"].records.find((r) => r.state === "MISSING_IN_SOURCE");
  missingRecord.rate_percent = 0;
  assert.match(errorText(run(zeroed)), /missing value is never a number/);

  const implausible = healthyArtifacts();
  implausible["socioeconomic/madrid_registered_unemployment.json"].records[0].rate_percent = 250;
  assert.match(errorText(run(implausible)), /not a number within 0-100/);

  const nullValid = healthyArtifacts();
  nullValid["socioeconomic/madrid_registered_unemployment.json"].records[0].rate_percent = null;
  assert.match(errorText(run(nullValid)), /VALID but its rate/);
});

test("registered-unemployment records must join the canonical barrios exactly", () => {
  const foreign = healthyArtifacts();
  foreign["socioeconomic/madrid_registered_unemployment.json"].records[0].official_id = "999";
  assert.match(errorText(run(foreign)), /is not a canonical barrio/);

  const wrongParent = healthyArtifacts();
  wrongParent["socioeconomic/madrid_registered_unemployment.json"].records[0].parent_id = "99";
  assert.match(errorText(run(wrongParent)), /declares parent 99/);

  const duplicated = healthyArtifacts();
  const records = duplicated["socioeconomic/madrid_registered_unemployment.json"].records;
  records[1] = { ...records[0] };
  assert.match(errorText(run(duplicated)), /duplicate record for barrio/);
});

test("the registered-unemployment period and counts must agree across data, metadata and registry", () => {
  const driftedMeta = healthyArtifacts();
  driftedMeta["socioeconomic/madrid_registered_unemployment.meta.json"].source_period.reference_year = "2025";
  assert.match(errorText(run(driftedMeta)), /disagrees with metadata/);

  const wrongCount = healthyArtifacts();
  wrongCount["socioeconomic/madrid_registered_unemployment.json"].counts.valid = 131;
  assert.match(errorText(run(wrongCount)), /disagree with the records/);

  const noCeiling = healthyArtifacts();
  delete noCeiling["socioeconomic/madrid_registered_unemployment.meta.json"].interpretation_ceiling;
  assert.match(errorText(run(noCeiling)), /missing interpretation_ceiling/);
});

test("a registered-unemployment sidecar without a passed period verification cannot be published", () => {
  for (const mutate of [
    (g) => { g.performed = false; },
    (g) => { g.mismatches = 3; },
    (g) => { g.year = "2025"; },
    (g) => { g.month = "enero"; },
    (g) => { g.barrios_compared = 0; },
  ]) {
    const artifacts = healthyArtifacts();
    mutate(artifacts["socioeconomic/madrid_registered_unemployment.meta.json"].source_period.period_verification.numerator_month_year_gate);
    assert.match(errorText(run(artifacts)), /does not record a passed independent verification/);
  }
  const absent = healthyArtifacts();
  delete absent["socioeconomic/madrid_registered_unemployment.meta.json"].source_period.period_verification;
  assert.match(errorText(run(absent)), /does not record a passed independent verification/);
});

// ------------------------------------ external transport outage (#290, P0)
//
// One unreachable third party must not keep four valid official layers out of
// production, and it must not buy a single inch of tolerance for bad data. The
// five scenarios below are the whole contract: A publishes normally, B publishes
// the rest while declaring the outage, C and D still block, and E needs no code
// change to recover.

function transportOutage(artifacts, degradationClass = "transport_connection_failed") {
  artifacts["runtime_poi.json"].layers.bike = [];
  artifacts["runtime_poi.json"].status.bike = {
    ok: false, count: 0, error: "fetch failed",
    degradation_reason: "external_transport_failure",
    degradation_class: degradationClass,
  };
  return artifacts;
}

test("A · EMT reachable: the deployment publishes normally, with BiciMAD available", () => {
  const result = run(healthyArtifacts());
  assert.equal(errorText(result), "");
  assert.equal(result.ok, true);
  const bike = result.manifest.layers.find((l) => l.source_id === "bike");
  assert.equal(bike.state, "available");
  assert.equal(bike.record_count, 3);
});

test("B · EMT unreachable: the other layers are published and the outage is declared", () => {
  const result = run(transportOutage(healthyArtifacts()));
  assert.equal(errorText(result), "", "one unreachable third party no longer withholds the whole site");
  assert.equal(result.ok, true);

  const bike = result.manifest.layers.find((l) => l.source_id === "bike");
  assert.equal(bike.state, "unavailable", "unavailable is published as unavailable");
  assert.equal(bike.record_count, 0, "an outage is never turned into a count");
  assert.deepEqual(bike.degradation, {
    reason: "external_transport_failure", class: "transport_connection_failed", error: "fetch failed",
  }, "the manifest records why the layer is missing");

  const notice = result.warnings.join(" | ");
  assert.match(notice, /BiciMAD stations: the publisher could not be reached/);
  assert.match(notice, /never as zero and never from older data/);
  assert.match(notice, /structural and scientific gates are unchanged/);

  // The layers #290 restored are published in the same build.
  for (const id of ["museum", "info", "rail", "stay"]) {
    assert.equal(result.manifest.layers.find((l) => l.source_id === id).state, "available", `${id} is published`);
  }
});

test("B · every transport class the builder can report is accepted, and nothing else is", () => {
  for (const cls of ["transport_timeout", "transport_enotfound", "transport_http_503", "transport_http_429"]) {
    const result = run(transportOutage(healthyArtifacts(), cls));
    assert.equal(errorText(result), "", `${cls} is a transport failure`);
  }
  for (const cls of ["transport_http_403", "parse_error", "below_integrity_floor", "", "transport_"]) {
    const result = run(transportOutage(healthyArtifacts(), cls));
    assert.match(errorText(result), /BiciMAD stations: build reported the layer as unavailable/,
      `${cls || "(empty)"} is not a recognised transport failure and must still block`);
  }
});

test("B · the allowance is the registry's, and a build can never declare itself tolerable", () => {
  const registry = testRegistry();
  const bike = registry.sources.find((s) => s.id === "bike");
  delete bike.unavailable_under_external_transport_failure_is_allowed;

  const result = run(transportOutage(healthyArtifacts()), registry);
  assert.match(errorText(result), /BiciMAD stations: build reported the layer as unavailable/);
  assert.equal(result.ok, false);
});

test("B · an outage may not be published with records, nor with a count that disagrees", () => {
  const withRecords = transportOutage(healthyArtifacts());
  withRecords["runtime_poi.json"].layers.bike = poiRecords("bike", 3);
  assert.match(errorText(run(withRecords)), /BiciMAD stations/,
    "a layer declared unreachable cannot also publish records");

  const withCount = transportOutage(healthyArtifacts());
  withCount["runtime_poi.json"].status.bike.count = 300;
  assert.match(errorText(run(withCount)), /BiciMAD stations/);
});

test("C · a corrupt or incompatible response still blocks the deployment", () => {
  // The publisher answered; what it served is unusable. That is evidence about
  // the data, and no transport allowance applies to it.
  const corruptIds = healthyArtifacts();
  corruptIds["runtime_poi.json"].layers.bike = poiRecords("bike", 3).map((r) => ({ ...r, id: "bike-0" }));
  assert.match(errorText(run(corruptIds)), /BiciMAD stations: 1 duplicate id/);

  const corruptCoords = healthyArtifacts();
  corruptCoords["runtime_poi.json"].layers.bike[0].lat = "not a number";
  assert.match(errorText(run(corruptCoords)), /BiciMAD stations: 1 record\(s\) have a non-finite/);

  // A parse that yields nothing is reported by the builder as an empty response,
  // which carries no transport classification and therefore blocks.
  const empty = healthyArtifacts();
  empty["runtime_poi.json"].layers.bike = [];
  empty["runtime_poi.json"].status.bike = { ok: false, count: 0, error: "empty response" };
  assert.match(errorText(run(empty)), /BiciMAD stations: build reported the layer as unavailable.*empty response/);
});

test("D · a count under the structural floor still blocks the deployment", () => {
  const registry = testRegistry();
  const bike = registry.sources.find((s) => s.id === "bike");
  bike.integrity_guardrail.min_count = 250;
  bike.integrity_guardrail.baseline_count = 631;

  const artifacts = healthyArtifacts();
  artifacts["runtime_poi.json"].layers.bike = poiRecords("bike", 30);
  artifacts["runtime_poi.json"].status.bike.count = 30;

  const result = run(artifacts, registry);
  assert.equal(result.ok, false);
  assert.match(errorText(result), /below the integrity guardrail of 250/);
});

test("E · recovery needs no intervention: the same registry publishes BiciMAD again", () => {
  const registry = testRegistry();
  assert.equal(registry.sources.find((s) => s.id === "bike").blocks_deployment, true,
    "the layer never stopped blocking");

  const outage = run(transportOutage(healthyArtifacts()), registry);
  assert.equal(outage.manifest.layers.find((l) => l.source_id === "bike").state, "unavailable");

  const recovered = run(healthyArtifacts(), registry);
  assert.equal(errorText(recovered), "");
  assert.equal(recovered.manifest.layers.find((l) => l.source_id === "bike").state, "available");
  assert.equal(recovered.manifest.layers.find((l) => l.source_id === "bike").record_count, 3);
  assert.equal(recovered.manifest.layers.find((l) => l.source_id === "bike").degradation, undefined,
    "a recovered layer carries no degradation record");
});
