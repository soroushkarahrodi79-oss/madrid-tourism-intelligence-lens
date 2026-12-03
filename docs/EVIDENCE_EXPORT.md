# Shareable evidence state & documented export (K11)

This document is the interoperability contract for two capabilities added in K11
(issue #73):

1. **A shareable URL state** that reproduces a reading of the workspace.
2. **A documented, client-side evidence export** — a five-file bundle any
   external tool can read, so a reading becomes a traceable, citable evidence
   object rather than a temporary configuration of a map.

There is **no backend, no database, no account, no URL shortener, no zip
dependency and no GeoLibre-specific code**. The URL is plain
`history.replaceState` + `URLSearchParams`; the bundle is plain `Blob`
downloads. One export contract serves QGIS, GeoLibre and a spreadsheet equally.

---

## 1. The URL state

### 1.1 Schema and version policy

The reading is encoded as the page's query string, always beginning with the
schema version `v=1`. The pure contract lives in `js/evidence-url.js`; the app
wiring lives in the K11 block of `js/app.js`.

| key  | meaning | example |
|------|---------|---------|
| `v`  | schema version (required) | `1` |
| `s`  | evidence-snapshot identity | `20261015-1` |
| `m`  | mode | `PLACE` · `COMPARE` · `CITY` |
| `a`  | Lens A centre + radius `lat,lon,r` (metres) | `40.41490,-3.69000,900` |
| `b`  | Lens B centre + radius | `40.42240,-3.70370,1200` |
| `be` | Lens B enabled | `1` / `0` |
| `al` | active Lens | `A` / `B` |
| `ly` | enabled operational layers, `.`-joined | `museum.stay.pedestrian.licences` |
| `ts` | heat (HATI) timestep | `15:00` |
| `sk` | accommodation (stay-kind) filter | `hotel` |
| `om` | domestic-origin source month (CITY) | `2024-06` |
| `lw` | licence grant-date window `from,to` (both bounds) | `2025-01-01,2025-12-31` |
| `hm` | hospitality metric selection | `core_hospitality_premises_count` |
| `hb` | hospitality selected official barrio | `079604` |
| `sc` | comparison scope | `LENS` · `AMBITO` |
| `aa` | ámbito A — exact official code | `AOE.00.01` |
| `ab` | ámbito B — exact official code | `API.03.11` |
| `fm` | focused/locked metric id | `ambito_surface` |
| `fl` | metric is locked (not just focused) | `1` / `0` |
| `rd` | reading preference | `citizen` · `analyst` |
| `lg` | document language | `es` · `en` |
| `bl` | sensitivity baseline `radiusA,radiusB,radiusMode` | `900,1200,UNEQUAL_RADIUS` |
| `bk` | baseline evidence-contract identity | `hati:15:00\|stay:all\|…` |

Keys are emitted in a fixed canonical order, so one reading maps to exactly one
string. Only keys that carry meaning for the reading are present (`aa`/`ab` only
in `AMBITO` scope; `bl`/`bk` only when a baseline is captured).

**There is deliberately no `edition` key.** The official edition is a property
of the committed artifact — it is shown in the interface but never *chosen* by
the user, so a URL cannot select one. The edition travels instead in the
evidence-snapshot identity (`s`) and in the export's `sources.json`.

A link whose `v` is missing or is not `1` is **refused**: the workspace loads in
its default reading and says, in a visible notice, that the link could not be
restored. An old schema is never silently reinterpreted into a different reading.

### 1.2 Exact, partial and refused restoration

Every dimension is validated on read. A value that is out of range, unknown or
malformed does **not** clamp into a different-but-plausible reading — it degrades
with a reason code, and the rest of the reading still restores:

| reason code | cause |
|-------------|-------|
| `VERSION_MISSING` / `VERSION_UNSUPPORTED` | missing or unsupported `v` → whole link refused |
| `INVALID_COORDINATES` | a Lens centre outside the Madrid envelope |
| `INVALID_RADIUS` | a Lens radius outside 100–5000 m |
| `RADIUS_NOT_ON_STEP` | a Lens (or baseline) radius in range but off the 50 m step — the app would snap it, so it is never claimed as an exact restoration |
| `UNKNOWN_AMBITO` | an ámbito code not in the committed official universe |
| `UNKNOWN_LAYER` | an operational-layer id the app does not define |
| `UNKNOWN_METRIC` | a metric not valid in the current scope |
| `INVALID_SCOPE` / `INVALID_MODE` / `INVALID_READING` / `INVALID_LANGUAGE` | an unsupported enum value |
| `INVALID_BASELINE` / `INVALID_TIMESTEP` / `INVALID_STAY_KIND` | an invalid sub-state |
| `INVALID_LICENCE_WINDOW` | a licence window reversed, half-open, or outside the register extent (it would clamp to a different window) → partial, never silently clamped |
| `UNKNOWN_HOSPITALITY_METRIC` / `UNKNOWN_HOSPITALITY_BARRIO` | a hospitality indicator or barrio not in the published set |
| `SNAPSHOT_MISMATCH` | the committed evidence snapshot has moved since the link was made |

Three outcomes result: **EXACT** (every dimension restored), **PARTIAL** (some
dimensions degraded, each named in a dismissible notice) and **REFUSED** (the
version is unsupported).

Restoration respects the real initialisation order. Interface dimensions (mode,
lenses, layers, language, reading, metric) restore once the map and operational
layers are ready; the ámbito comparison and the sensitivity baseline restore once
the planning index has loaded **or failed**, so an ámbito code is never rejected
merely because its official geometry was still loading. The licence grant-date
window, the domestic-origin month, and the hospitality metric/barrio are
**layer/panel sub-states** that restore once their own artifact has loaded, each
validated against the real loaded data — the licence window against the register
extent (a window the model would clamp to a *different* one is reported, never
silently substituted), the hospitality metric against the approved indicator ids,
the barrio against the loaded barrio index. The hospitality layer's *visibility*
itself travels in `ly` (it is `data-layer="hospitality"`), as does the licence
layer's. Changing any of these controls updates the canonical URL via
`history.replaceState`, so dragging a Lens — or retuning a window — never pushes a
browser-history entry.

### 1.3 Interface vs evidence-snapshot reproducibility

A URL restores the **interface** exactly. It does **not** freeze the underlying
evidence. The committed artifacts behind the workspace can be redeployed, and a
redeployment can publish different values. The link therefore carries a snapshot
identity (`s`).

**What `s` is, and is not.** `s` is the **deployment build** identity
(`AREA_ASSET_VERSION`, a cache-busting asset version) — it is *not* a
cryptographic fingerprint of the data, and a matching `s` is therefore **not** a
proof that the underlying data is byte-for-byte unchanged. The authoritative
per-artifact identities are the **editions and snapshot fingerprints** the
registry declares (e.g. the planning `change_detection` `sha256`), which travel
in `sources.json`. When `s` differs from the running deployment, the workspace
shows a visible **"different deployment build"** warning: the interface restored,
but the link was made on a different build that *may* have republished different
values — never a claim that a newly rendered value is identical to the historical
one. No silent substitution.

---

## 2. The evidence export

One **Export evidence** button in the *Evidence & limits* drawer writes a
five-file bundle describing **exactly what is on screen** for the current
reading. The bundle is generated client-side from the same frozen models the
surfaces render (`js/evidence-export.js`); it never recomputes a value and never
contains a value not shown. Filenames carry the retrieval date
(`reading-YYYYMMDD-HHMM.json`) so two exports are distinguishable. Because some
browsers block several automatic downloads, a clickable fallback link for every
file is rendered after the export runs, and the status never claims a download
succeeded that it cannot confirm.

### 2.0 The export follows the visible reading

The bundle transcribes the reading **currently on screen**, selected by the live
mode — never a selection left in memory. The value set is:

| visible reading | values transcribed | value scope |
|---|---|---|
| **PLACE** | the active Lens metric panel (tourism, stays, mobility, and UTCI / pedestrian when their layer is on) | `LENS_CIRCLE` |
| **COMPARE · Lens** | the four Halo comparison metrics | `LENS_CIRCLE` |
| **COMPARE · ámbito** | the nine planning comparison metrics (S1 development-state vs S2 available-buildability named per value) | `PLANNING_AMBITO` |
| **CITY** | the destination-context metrics (hotel demand) and the domestic-origin rows | `MUNICIPALITY` |

Switching from COMPARE to PLACE or CITY drops the retained Lens/ámbito comparison
from the export, and the geometry follows the same rule (PLACE: the active Lens
circle(s) + the containing barrio, scope `OFFICIAL_BARRIO`; COMPARE·ámbito: the
official ámbito polygons; CITY: no Lens geometry).

#### Value coverage

Issue #73 asks the bundle to represent **every displayed value**, and it does:
beyond the primary quantities above, the value layer transcribes every displayed
quantitative surface of the visible mode, each as a `reading.json` value record
with full per-value provenance:

| displayed surface | mode | value records |
|---|---|---|
| registered residents | PLACE | `residents` (`OFFICIAL_BARRIO`) |
| licensed-VUT: units, **licence count**, **units per 1,000 residents** | PLACE | `vut_units`, `vut_licences`, `vut_ratio` (`OFFICIAL_BARRIO`) |
| containing-ámbito planning: four phases, surface, four buildability use-classes | PLACE | `place_*` (`PLANNING_AMBITO`, S1/S2 named) |
| **K7 edition change**: comparability verdict, per-family (S1/S2) classification, buildability use-class differences | PLACE | `change_comparability`, `change_s1`/`change_s2`, `change_buildability_state`, `change_build_*` (`PLANNING_AMBITO`) |
| category mix shares | PLACE | `mix_*` (`LENS_CIRCLE`) |
| nearest features | PLACE | `nearest_*` (`LENS_CIRCLE`, metres) |
| granted licences per family (in-lens **aggregate count**) | PLACE | `licences_*` (`LENS_CIRCLE`, `aggregate_of: ADDRESS_POINT`) |
| hospitality / commercial indicator | PLACE | `hospitality_*` (actual unit, not null) |
| domestic-origin monthly dynamics: summary counts | CITY | `dynamics_*` (`MUNICIPALITY`) |
| domestic-origin **per shared-origin row**: previous/current counts, absolute & percent change | CITY | `dynamics_sharedrow_*` (`MUNICIPALITY`) |
| domestic-origin **newly-present / no-longer-present rows**: the single published count, its month, and the published-set classification (absent side `null`, never zero) | CITY | `dynamics_newrow_*`, `dynamics_gonerow_*` (`MUNICIPALITY`) |
| spatial-window sensitivity (delta carries its actual unit) | COMPARE | `sensitivity_*` (`LENS_CIRCLE`, interpretive) |

Each is read from the **same frozen model the surface rendered** — the area
profile (units, licence count and the per-1,000-residents ratio with its own
abstention reason), the authoritative ámbito comparison model (read single-sided
for the containing ámbito, S1 vs S2 preserved), the K7 edition-change comparison
(classifications and the model's own `observedDifference` per use-class — never a
difference computed in the export), `categoryMixState`, the single licence view,
the hospitality record, the domestic-origin dynamics model (summary **and** each
shared-origin row) and the spatial-sensitivity model — never recomputed and never
parsed from the DOM.

**Scope of an aggregate vs a point.** An in-lens licence figure is a *count* of
address-point records inside the Lens, so its analytical scope is `LENS_CIRCLE`
(a spatial aggregate over the generated window); the `ADDRESS_POINT` geometry of
each underlying record is the record identity, carried as `aggregate_of`, and is
never promoted to the scope of the summed figure.

**Suppression & withholding survive.** A shared-origin row whose published count
the source suppressed (so the model states no change) is `WITHHELD` with no
fabricated number; a K7 buildability cell the model withheld carries its reason
and null values (blank is never read as zero); a spatial-sensitivity reading is
interpretive — its observed change is carried where the model authorised a numeric
one, otherwise the item keeps its transition label and an `INTERPRETIVE` state.

**No recomputation (invariant).** The quantities that both a renderer and the
export read — `heatStatsFor`, `pedestrianStatsFor`, `categoryMixState`, the
licence view, the single-sided planning adapter — are each evaluated **once** in
`refresh()` / the renderer and reused by the capture (the metric renderers return
the very projection they drew). The export module has no access to raw evidence
and computes no displayed figure. Browser tests assert rendered value ↔ exported
value for the origin rows (two months, incl. a non-default month), the VUT ratio,
the licence aggregate scope, the K7 edition-change states and the shared-origin
dynamics; a per-mode test additionally asserts that every displayed evidence
surface is disclosed in `evidence_surfaces`.

### 2.0.1 Polygon and mixed Lens comparisons

Use **Save session** in the evidence drawer for Compare readings that contain a
polygon. The version-1 session keeps the exact rings and circles supported by
#197, plus an optional `spatial_comparison` transcript. It records full-precision
areas, the area of use for each denominator, original counts, eligible rates and
B−A differences, null states with reasons, sampling dates and counts, the stay
filter, overlap warning, methodology and source identities. When the deployment
reports a commit, it is included alongside the application asset version.
Only analytical values and provenance travel. The transcript carries no
upstream point records.

`geometry_fingerprint` binds the transcript to the saved A/B geometry and the
checksum detects accidental edits to the reading. On restore, Lens recomputes
the current comparison and checks it against the saved document. Identical
geometry can produce a different reading if sources, availability or methodology
changed. The checksums provide integrity checks, without verifying authorship.
Existing links and version-1 sessions without the extra transcript still restore
through the same contract. Links carry interface state and rounded polygon
vertices. Use the session for exact geometry or when the link is too large.

See [Spatial Comparison V2](SPATIAL_COMPARISON_V2.md) for admission rules and the
proof fixture.

### 2.1 `reading.json`

A machine-readable transcript of the displayed reading. Each value is
**independently interpretable**: it carries its own `provenance` (the five
freshness fields and verbatim ceiling of every contributing source, resolved
from the registry), its `source_ids` and — for planning metrics — its
`source_family` (`S1_DEVELOPMENT_STATE` or `S2_AVAILABLE_BUILDABILITY`).

```json
{
  "export_contract_version": 1,
  "generated_at": "2026-10-15T09:30:00.000Z",
  "reading": { "mode": "COMPARE", "comparison_scope": "LENS",
               "reading_preference": "analyst", "language": "en" },
  "evidence_snapshot": { "snapshot_id": "20261015-1",
                         "registry_contract_version": "…",
                         "note": "deployment build identity, not a data fingerprint; see §1.3" },
  "state_url": "https://…/?v=1&m=COMPARE&…",
  "values": [
    { "id": "tourism", "label": "Tourism POIs", "scope": "LENS_CIRCLE",
      "unit": "POIs", "source_family": null, "a_value": 5, "b_value": 10, "delta": 5,
      "state": "VALID", "comparison_basis": "RAW_COUNT",
      "source_ids": ["museum", "info"],
      "provenance": [
        { "id": "museum", "display_name": "Museums", "authority": "Ayuntamiento de Madrid",
          "freshness": { "reference_date": null, "published_at": null, "retrieved_at": "2026-09-29",
                         "update_frequency": "NONE_DECLARED", "source_state": "NOT_DECLARED_BY_PUBLISHER" },
          "interpretation_ceiling": "Counts of museum POIs inside the Lens circle…" }
      ] },
    { "id": "mobility", "scope": "LENS_CIRCLE", "unit": "nodes", "source_family": null,
      "a_value": null, "b_value": null, "delta": null,
      "state": "WITHHELD", "withheld_reason": "different window sizes",
      "source_ids": ["bike", "rail"], "provenance": [ "…" ] }
  ],
  "evidence_surfaces": [
    { "surface": "compare.tourism", "scope": "LENS_CIRCLE", "unit": "unit.poi",
      "sources": [
        { "id": "museum", "display_name": "Museums",
          "freshness": { "reference_date": null, "published_at": null,
                         "retrieved_at": "2026-09-29",
                         "update_frequency": "NONE_DECLARED",
                         "source_state": "NOT_DECLARED_BY_PUBLISHER" },
          "interpretation_ceiling": "Counts of museum POIs inside the Lens circle…" }
      ] }
  ]
}
```

Each displayed **value** carries its analytical scope, unit, state and (where it
is a comparison) its basis; a withheld value keeps its reason. Each **evidence
surface** carries, per contributing source, the five mandatory freshness fields
(`reference_date`, `published_at`, `retrieved_at`, `update_frequency`,
`source_state`) and the verbatim interpretation ceiling.

Value states are first-class and never collapsed:

- `VALID` with a numeric value — including a **published zero**, which is a real
  zero, not a missing value;
- `WITHHELD` — a comparison the model declined, with `withheld_reason` (e.g.
  different window sizes, cross-edition, multiple rows not combined) — or, for the
  combined **Mobility** value, a count withheld because the Lens circle is not
  wholly inside the Metro/Cercanías extraction rectangle (`geographic extraction
  bounds`). That value carries `extraction_eligibility`: the derived state
  (`WITHIN_`/`PARTIAL_`/`OUTSIDE_EXTRACTION_BOUNDS` or `EXTRACTION_BOUNDS_UNKNOWN`;
  `a_state`/`b_state` in COMPARE) and three separate statements that are never
  merged: `expected_contract` (the rectangle, CRS, kind and origin the
  **application** expects — never evidence), `artifact_extraction` (what the
  **loaded artefact** actually records, or `null`; `status` is
  `RECORDED_MATCHES_CONTRACT`, `RECORDED_CONTRADICTS_CONTRACT` with the artefact's
  own numbers and the `mismatched_fields`, `UNVERIFIED_NOT_RECORDED`,
  `UNVERIFIED_NO_DEPLOYMENT_ARTIFACT`, or `LIVE_QUERY_ISSUED_BY_THIS_BUILD`; even a
  match is builder-declared, not checked against the CRTM service) and
  `is_coverage_evidence: false` / `completeness: NOT_VERIFIED`, so even a valid
  Mobility count states that completeness inside the rectangle is not verified.
  `sources.json` and `README` carry the rail `extraction_bounds` as the *expected*
  boundary;
- `UNAVAILABLE` — a source that could not be read;
- `INDETERMINATE` — a categorical pair where a side publishes no state.

### 2.2 `sources.json`

Only the registry entries for the **contributing** sources, never the whole
registry. Each entry carries, where the registry declares it: `display_name`,
`authority` (publisher), `dataset_url` / `retrieval_route`, the relevant official
`editions`, the `change_detection` snapshot fingerprints, `license` +
`license_url` + `attribution`, and the five freshness fields.

### 2.3 `geometry.geojson`

A valid `EPSG:4326` `FeatureCollection` of the geometries the reading actually
used. Each feature is tagged in its `properties` with:

- `scope` — `LENS_CIRCLE`, `PLANNING_AMBITO` or `ADMIN_BARRIO`;
- `role` — `lensA`, `lensB`, `ambitoA`, `ambitoB` or `barrio`;
- `identity` — the Lens letter, the exact ámbito code, or the barrio name;
- `geometry_kind` — `generated_analytical_window` or `official_boundary`.

A Lens circle is a **generated analytical window** (a 64-point polygon around the
centre), explicitly not an official boundary. An official ámbito polygon is the
publisher's **own geometry**, never replaced by its bounding box, and it carries
the publisher's declared state (which may be `NOT_DECLARED_BY_PUBLISHER`). No
fake precision and no attributes inferred from geometric overlap are introduced.

### 2.4 `README.txt`

The reading in plain text: the selected analytical objects, the retrieval date,
each contributing source's freshness, licence and verbatim interpretation
ceiling, an **ATTRIBUTION** block naming every CC BY 4.0 source as the licence
requires, the geometry conventions, and the limits of reproducibility.

### 2.5 `state.url`

The canonical shareable URL for the **same** reading. The URL in `state.url` and
the `state_url` field inside `reading.json` are identical and describe the reading
that produced the bundle — they are captured together, so a later change to the
selection cannot make them disagree.

---

## 3. Worked example — QGIS

Target: inspect the exported ámbito comparison alongside its evidence in QGIS
(tested conceptually against QGIS 3.x; nothing QGIS-specific is in the bundle).

1. **Load the geometry.** `Layer ▸ Add Layer ▸ Add Vector Layer…` and choose
   `geometry-YYYYMMDD-HHMM.geojson`. QGIS reads the declared `EPSG:4326` CRS; if
   your project CRS differs, QGIS reprojects on the fly — the file itself stays
   WGS-84 lon/lat.
2. **Read the identities.** Open the layer's attribute table. Each feature shows
   `scope`, `role`, `identity` and `geometry_kind`. Filter
   `"geometry_kind" = 'official_boundary'` to isolate the official ámbito
   polygons from the generated Lens circles.
3. **Join the evidence.** Open `reading-*.json` in a text editor (or
   `Layer ▸ Add Layer ▸ Add Vector Layer` with the GeoJSON driver if you prefer
   a table view of the values). Match a feature's `identity` (e.g. `AOE.00.01`)
   to the ámbito values in `reading.json`; the `scope` of each value
   (`PLANNING_AMBITO`) tells you it describes the whole official ámbito, not the
   Lens circle.
4. **Keep the provenance with the map.** `sources.json` and `README.txt` are the
   provenance of every value you now see. The CC BY 4.0 attribution in
   `README.txt` must travel with any derived map you publish.

What QGIS must **not** be used to do with this bundle: do not treat a Lens-circle
polygon as an official boundary, and do not apportion a `PLANNING_AMBITO` value
into a Lens circle or a barrio — the scope tag says the value describes the whole
ámbito.

---

## 4. Worked example — GeoLibre

GeoLibre is a full cloud-native platform (v3.3.0, with its own backend, Docker
and server). K11 does **not** embed, integrate or plugin GeoLibre; it emits a
generic export that GeoLibre reads like any other GeoJSON source.

1. **Import the geometry.** In GeoLibre, create or open a project and import
   `geometry-YYYYMMDD-HHMM.geojson` as a vector dataset. It is standard
   `EPSG:4326` GeoJSON, so it imports without a projection step.
2. **Style by scope, not by value.** Use the `scope` / `geometry_kind`
   properties to distinguish the official ámbito polygons from the generated Lens
   windows. Do not build a graduated/ranked symbology from the geometry — the
   bundle publishes no rank, stage or score, and the geometry carries none.
3. **Attach the evidence and provenance.** Load `reading.json` and
   `sources.json` as attribute tables and relate them to the geometry by
   `identity`. Each value keeps its scope, unit, state and freshness, so a
   withheld comparison stays withheld in GeoLibre too.
4. **Carry the licence.** Reproduce the `README.txt` attribution block wherever
   you publish a GeoLibre view derived from this bundle; the CC BY 4.0 sources
   and the official geometry's publisher copyright must remain visible.

---

## 5. Known limitations

- The URL restores the interface; it does **not** freeze the underlying data. A
  snapshot-id mismatch is surfaced as a warning, not papered over.
- The bundle is a transcript of one reading. It contains no coordinate, value or
  record the product does not already ship, and no raw upstream dataset.
- A withheld comparison is withheld in the bundle, with its reason — it is never a
  zero and never a missing value, and the two are kept distinct from a real
  published zero.
- No stage, rank, percentage, score or composite is published or derivable, in
  the product or in the bundle.
- Multiple-file delivery depends on the browser allowing several downloads; the
  rendered fallback links are the reliable path when it does not.
