# Data provenance

This document lists every dataset used by Madrid Tourism Intelligence Lens,
its origin, and how it reaches the application.

## Build-time evidence validation

A deployment is not published unless its evidence passes an explicit gate. The
GitHub Pages workflow runs:

```
SOURCE → BUILD → VALIDATE → AUDIT MANIFEST → DEPLOY
```

**Where the rules live.** [`data/source_registry.json`](../data/source_registry.json)
is the single machine-readable registry of the sources a deployment builds or
ships. For each one it declares the authority, the builder, the evidence type,
the expected spatial scope, what its period means, its interpretation ceiling,
and whether it blocks deployment. It holds no map records.

**What enforces them.** [`scripts/validate_deployment.mjs`](../scripts/validate_deployment.mjs)
reads that registry plus the artifacts the builders produced, and checks that
declared counts equal actual record counts, that layer and status names agree,
that identifiers are present and unique, that coordinates are finite and inside
the declared scope, and that each source's own integrity rules hold — that the
combined rail layer still contains both Metro and Cercanías, that accommodation
came from the Comunidad de Madrid tourism register on official callejero address
points and still carries that register's own taxonomy, and that the pedestrian layer is internally coherent. It runs locally
(`node scripts/validate_deployment.mjs`, after the builders) and in CI, and has
no dependencies.

**Which sources block a deployment.** The five layers that feed the lens's
operational metrics — museums, tourist information, BiciMAD, Metro/Cercanías and
the accommodation register — block deployment, because a collapse in any of them
makes a displayed number wrong while it still looks authoritative. The committed
HATI evidence and the packaged fallback sample block too, since they can only
change through a commit. So do the three committed administrative artifacts the
Area Profile reads — the canonical geography, the residential denominator and the
licensed-VUT numerator — because each is now displayed in the interface and each
would fail as a confident wrong answer rather than a visibly empty panel. Principal parks and the pedestrian counters do **not**
block: parks are map context that is excluded from every metric in code, and
pedestrian activity is opt-in, off by default, and already has a first-class
unavailable state that shows "No data" rather than a number. Withholding the
whole site because an optional evidence layer was unreachable would reduce
availability without improving honesty. Their *internal coherence* is still
enforced as a hard failure: an "unavailable" pedestrian layer that still carries
station counts, observation totals or a date range fails the build, because that
is fabricated evidence rather than a missing one.

## The four dates around a source (freshness contract 1.1.0)

A single source can carry up to four different, simultaneously-true dates, and
collapsing them into one "updated" field is how "current" silently becomes "real
time". The registry's freshness contract (`source_registry.json` `1.1.0`) keeps
them apart. Worked example, the January 2026 planning-ámbito edition audited at
Gate K:

| Date | Value | What it means | Where it lives |
|---|---|---|---|
| **reference date** | January 2026 | the state the data describes (`Estado del desarrollo a fecha …`, inside the file) | `reference_date` |
| **publication date** | 9 April 2026 | the edition file's own creation timestamp | `published_at` |
| **catalogue update date** | 23 July 2026 | when the portal record last changed | **its own name, never `reference_date`/`published_at`** |
| **retrieval date** | 5 October 2026 | when this project fetched it | `retrieved_at` |

All four are accurate at once. The data describes January 2026; the publisher
issued the edition in April; the catalogue record was touched in July; we fetched
it in October. None is derived from another: `published_at` is never inferred from
`reference_date`, and the catalogue date is never written into either.

**The catalogue update date is the trap.** The portal's `Fecha de actualización`
is a *catalogue-record* date, not a data date. The decisive proof found at Gate K
is `PGOUM 97. Plano de ordenación`, which reports `Fecha de actualización =
29/07/2026` while its temporal coverage ends **17 April 1997**. Surfacing that
catalogue date as currency would claim a 1997 dataset is current to 2026. So the
rule is absolute: **the latest catalogue update is not the latest evidence**, and
the contract has no field that would let a catalogue date become `reference_date`
or `published_at`.

The same discipline already holds for the committed sources in this repository.
The canonical geography's catalogue record was last modified `2026-07-27`
(`geography/madrid_admin.meta.json` → `catalog_metadata_modified`), yet the
geometry publishes no edition date, so its `reference_date` and `published_at` are
both `null` — the catalogue date is kept out. The licensed-VUT source declares no
reference or effective date at all, so both are `null` and the HTTP `Last-Modified`
header is recorded only as a file-server state, never as a publication date: *no
reference date is not the latest date we found.* A regression test
(`tests/deployment_validation.test.mjs`) pins the `Plano de ordenación` case and
the geography case so a future change cannot quietly map a catalogue date onto
evidence currency.

**Guardrails against silent collapse.** A non-empty response is not automatically
valid evidence: a truncated download or an upstream schema change can produce
parseable JSON that is analytically degraded. Each source therefore declares a
`min_count` floor set far below the count observed at calibration, recorded
alongside that baseline, the calibration date and a rationale. These are
**engineering guardrails against an ingestion collapse — not tourism indicators,
and not claims about how many museums, stations or hotels Madrid has.** Changing
one is a visible diff that has to be justified in the pull request that changes
it. There is no upper bound: a source that grows is not degraded.

**What a failure does.** The validator exits non-zero, which fails the job before
`actions/deploy-pages` runs. Nothing is published and GitHub Pages keeps serving
the previous good deployment. The public site does not disappear; it simply does
not advance to a degraded build.

**What happens when the *build* fails.** The validation step carries
`if: ${{ !cancelled() }}`, so it runs even after the build step failed —
otherwise GitHub Actions would skip it and there would be no manifest explaining
why the deployment stopped. The build step's outcome is passed in as
`DEPLOYMENT_BUILD_OUTCOME`, and any outcome other than `success` is itself a
validation error. That matters because a build can fail *after* writing
complete-looking artifacts: the artifacts are never allowed to vouch for the
build. `continue-on-error` is deliberately not used anywhere — it would mark a
failed build successful. The publishing steps carry no condition at all, so once
the job is failing they are skipped, and a failed build cannot become a
deployable state.

**The precise auditability guarantee.** A **data-build failure or an
evidence-validation failure** produces `data/deployment_manifest.json` with
`build_state: "fail"`, uploaded as the `deployment-evidence-audit` workflow
artifact. This is not a claim that every conceivable workflow failure yields a
manifest: a failure before the repository is checked out or before Node is
available (runner or infrastructure failure), or a cancelled run, happens before
the validator can execute and leaves no manifest. Those are visible in the
workflow run itself rather than in an artifact.

**The audit manifest.** It records, per layer: what was built, from which
authority, by which builder, its provenance state, for what scope and period, how
many records, whether the layer was available, its interpretation ceiling, and
the validation verdict with any warnings. On a successful deployment it ships
with the site and can be inspected at `<site>/data/deployment_manifest.json`. It
contains no secrets — the CARTO key is injected in a later step, after the audit
artifact has been collected.

`provenance_state` distinguishes a `deployment_snapshot` (rebuilt from its
authority during this deploy) from `committed_research_evidence` (HATI), from the
`committed_reference_geography` and `committed_reference_evidence` the Area
Profile joins against, from the `committed_administrative_snapshot` of licensed
VUT, and from the `packaged_sample` fallback, so no consumer of the manifest can
mistake the curated fallback for current authoritative evidence — or a committed
snapshot for a live refetch.

`generated_at` (when this build ran) and `source_period` (what the evidence
describes) are deliberately separate fields. A source that publishes no period
records `source_period: null` and `source_period_known: false` rather than being
backfilled with the build timestamp. Only three layers report a period: the
pedestrian counters (whose records carry their own dates), HATI (a fixed modelled
pilot day) and the residential denominator (a real 1-January Padrón reference
date).

The licensed-VUT numerator deliberately reports **none**. Its publisher declares
no reference and no effective date, so `source_period` stays `null`; the HTTP
`Last-Modified` state of the resource file and the span of per-record licence
grant dates are reported in that layer's audit lines, explicitly labelled as a
file state rather than promoted into a period. A validator test asserts this,
because an HTTP header quietly becoming a reference date is exactly the kind of
drift the manifest exists to prevent.

## HATI-Madrid thermal evidence (`data/hati_assets.json`)

- **Source repository:** [heat-adaptive-tourism-madrid](https://github.com/soroushkarahrodi79-oss/heat-adaptive-tourism-madrid) (read-only; this project never modifies it)
- **Source commit:** `f02f5f6b6c5645adde94ae658bccbf9829e727e2`
- **Source files:** `data/processed/pilot_assets.csv`, `data/processed/phase2_asset_thermal_exposure.csv`
- **Extraction method:** `scripts/extract_hati_evidence.py`, run against a local checkout of that commit. The script is deterministic and re-runnable; it filters to `indoor_outdoor == "outdoor"` (14 assets) and copies `utci_mean_10m` and `utci_category` verbatim for the three modelled timesteps (12:00 / 15:00 / 18:00) of the single pilot day, 21 August 2023. **No spatial or temporal interpolation is performed.**
- **Full machine-readable record:** [`data/hati_provenance.json`](../data/hati_provenance.json)
- **UTCI stress categories:** official Bröde et al. (2012, *International Journal of Biometeorology*) bands, reused as-is from HATI's own `docs/PHASE2_UTCI_METHOD.md` — not invented for this project.
- **Study-area boundary:** copied from HATI source file `src/define_study_area.py` at the pinned commit: latitude 40.4040–40.4210, longitude -3.6960–-3.6775, a rectangular Prado–Retiro–Atocha pilot of ≈3.5 km². The UI renders this as a dashed boundary for orientation only. It is not a thermal surface; evidence remains limited to the 14 sampled points.
- **Governance:** HATI's Layer A (release artefacts) is `RELEASE_LOCKED` and Layer B (post Gate-3B research) is `RESEARCH_FROZEN`. This project only reads published, locked evidence and does not extend or re-run the HATI pipeline.

## Canonical administrative geography (`data/geography/madrid_admin.geojson`)

The territorial backbone every future Madrid City dataset joins against
(Padrón, accommodation, VUT, restaurants, housing, socioeconomic and
environmental indicators). It is **reference geography, not an analytical
metric**, and is kept clearly separate from the circular-Lens measurements.

- **Authority:** Ayuntamiento de Madrid — IDEAM (Infraestructura de Datos
  Espaciales del Ayuntamiento de Madrid), served through the official ArcGIS
  map service `sigma.madrid.es/.../CARTOGRAFIA/LIMITES_ADMINISTRATIVOS/MapServer`
  and catalogued on datos.madrid.es as *Distritos municipales de Madrid*
  (dataset 300497) and *Barrios municipales de Madrid* (dataset 300496).
  OSM, Google, hand-drawn or scraped boundaries are deliberately **not** used.
- **Hierarchy:** municipality → 21 districts → 131 barrios (verified against the
  authority on 2026-09-29). Official identifiers are preserved: districts use
  `COD_DIS_TX` (zero-padded, `01`–`21`); barrios use the 3-digit `COD_BAR`,
  prefixed by their parent district code. Names are never used as identifiers,
  and no numeric ids are invented. Each barrio declares its parent district in
  `parent_id`; the attribute hierarchy is cross-checked against geometry
  (every barrio's interior point falls inside its parent district).
- **CRS:** the source publishes EPSG:25830 (ETRS89 / UTM zone 30N); the builder
  requests `outSR=4326`, so the map server reprojects to WGS84 (CRS84, lon/lat)
  server-side. No client-side reprojection.
- **Geometry validity:** at build time every rounded district and barrio is
  checked for real `shapely` validity (non-empty, polygonal, `is_valid`); the
  build **fails** on any invalid feature rather than silently repairing the
  official geometry. Every barrio is additionally required to be exactly
  `covers()`-contained by its declared parent district (no tolerance). The
  attribute hierarchy stays authoritative; geometry is the consistency check.
- **Municipality boundary:** the service's *término municipal* layer is a
  polyline, so there is no published municipality polygon. The municipality is
  therefore **derived** as the topological union of the 21 official district
  polygons (`shapely unary_union`) and flagged
  `DERIVED_FROM_OFFICIAL_GEOMETRY`; the districts remain the authoritative
  source geometry. The union is required to be valid and is coherent (districts
  tile the municipality with no overlaps or gaps, relative area difference
  ~1e-15).
- **Build method:** `scripts/build_madrid_geography.py`, deterministic and
  re-runnable. Coordinates are rounded to **7 decimal places (~1.1 cm)** to keep
  diffs stable — rounding only, no vertices removed, no simplification. (6 dp was
  tried first but collapsed near-coincident vertices in three official features
  into ring self-intersections; the builder caught it, and the precision policy
  was moved to 7 dp at which every official feature stays valid — a documented
  policy change, not a repair.) Like the HATI evidence it is **committed, not
  rebuilt at deploy time**: administrative boundaries are not "live" and are
  never made to look fresh because the builder ran.
- **Version vs catalogue date vs build time (three separate concepts):** the
  authority publishes a dataset **version** — *Distritos* **v3.2.1**, *Barrios*
  **v3.4.1** (from the official "Versión de los datos" description) — recorded as
  `source_version.datasets[*].published_version`. The CKAN catalogue's
  metadata-modified date is recorded separately as `catalog_metadata_modified`
  and is **not** the geometry's edition or effective date. The builder's
  retrieval time is `retrieved_at`. No effective date of the geometry is
  published, so the geography carries **no source period** (`source_period` is
  null); a future join cites the version, e.g. "Padrón period X joined to Madrid
  barrio geography **v3.4.1**", never a catalogue timestamp.
- **Full machine-readable record:** [`data/geography/madrid_admin.meta.json`](../data/geography/madrid_admin.meta.json).
- **Licence:** CC BY 4.0 (© Ayuntamiento de Madrid) — see the licensing boundary below.
- **Point-in-polygon:** `js/geography.js` provides a pure, tested containment
  layer (barrio/district for a coordinate, `null` outside Madrid). `resolve()`
  is the hierarchy-coherent lookup the interface uses: it matches the barrio and
  then reads the district from that barrio's own declared parent, so a profile
  can never pair a barrio with a district it does not belong to.
- **Consumed by:** the **Area Profile** (see `docs/METHODOLOGY.md`). Each Lens
  centre is resolved to its official barrio and district, and the containing
  barrio is outlined on the map as administrative reference geometry.
- **Deployment gate:** **blocking**. A broken or truncated geography would
  publish confident wrong place names, so the site is withheld rather than
  degraded. The Node and Python suites enforce the same structural contract on
  every push.
- **Interpretation ceiling:** administrative reference for spatial joins and
  containment only — never a denominator on its own, and administrative-area
  statistics must never be spatially distributed into a Lens or any sub-area.
  This municipal geography is **not** Comunidad de Madrid geography.

## Residential population denominator (`data/population/madrid_population.json`)

The authoritative, period-explicit resident-population denominator for every
canonical barrio, with deterministic district and municipality totals. It is a
**denominator only**: it defines no indicator of its own, and the one ratio it
participates in is the descriptive *licensed VUT units per 1,000 registered
residents* figure documented in the next section. It is never a density and
never a composite score.

- **Authority / source:** Ayuntamiento de Madrid — Subdirección General de
  Estadística, dataset *"Población por distrito y barrio a 1 de enero"*
  (datos.madrid.es dataset 300557), whose own description names the underlying
  register as the *Padrón Municipal de habitantes*. CC BY 4.0. Chosen over the
  monthly *Padrón municipal* (200076) because it has an explicit 1-January
  reference date, is published at exactly district and barrio level, and exposes
  `num_personas` as the barrio total (no sex/age aggregation, so no
  double-counting risk).
- **Population concept:** persons registered in the municipal Padrón for the
  reference date.
- **Reference period:** the source's own **1 January** date (e.g. `2026-01-01`),
  recorded as `source_period.reference_date`. The builder selects the latest
  annual reference date whose barrio coverage exactly matches the canonical
  geography, so a partial year is treated as incomplete rather than "latest". The
  period is source-derived and **never** the build time; the builder's retrieval
  time is recorded separately as `retrieved_at` in the meta. Pass `--period YYYY`
  to pin a historical year.
- **Dimensions:** the source has one row per (barrio, reference date) and one
  total column; no aggregation over sex or age is performed. Sex/age breakdowns
  are out of scope for this denominator.
- **Join to canonical geography:** by **official code only**, never by name and
  never fuzzy. Source `cod_distrito`/`cod_barrio` are zero-padded (`1`→`01`,
  `11`→`011`) to the canonical `official_id`s and then checked exactly against
  the geography; a wrong mapping fails the build. All **131** canonical barrios
  reconcile with no missing, extra, duplicate or parent mismatch.
- **Aggregation:** district totals are the exact sums of their barrios and the
  municipality total is the exact sum of the 131 barrios, both flagged
  `DERIVED_FROM_BARRIO_POPULATION`; barrio counts are `SOURCE_REPORTED`. This
  dataset publishes no independent district/municipality total at the same
  period/semantics, so there is nothing to cross-check the derived totals against
  and none is invented.
- **Geography-version linkage:** the meta records the geography versions this
  joins against (barrio **v3.4.1**, district **v3.2.1**), distinct from the
  population period, so an audit can state "population period `2026-01-01` joined
  to Madrid barrio geography **v3.4.1**".
- **Evidence type / gate:** `ADMINISTRATIVE_REGISTER`, role `reference`,
  committed (not rebuilt at deploy). **Blocking**, because the Area Profile now
  shows a barrio's registered residents with its reference date. The UI abstains
  when a single figure is absent, but an artifact already broken at build time
  must not reach the public site at all. A broken committed artifact still fails
  the Node and Python suites on every push.
- **Consumed by:** the **Area Profile**, joined by official barrio code to the
  canonical geography. The interface calls it *registered residents* and labels
  its evidence *official register*; the internal enum stays
  `ADMINISTRATIVE_REGISTER`.
- **Full machine-readable record:** [`data/population/madrid_population.meta.json`](../data/population/madrid_population.meta.json).
- **Interpretation ceiling:** registered residents are **not** people physically
  present at a moment, daytime population, tourists, workers present, unique
  mobile-device users, households or housing units. A barrio population belongs to
  the whole official barrio and must **never** be spatially distributed into a
  circular Lens: a Lens may say "the centre is in barrio X, which has Y registered
  residents for period Z", where Y stays a barrio statistic — never the population
  "inside the circle". This is municipal population, not Comunidad de Madrid.

## Licensed tourist-dwelling numerator (`data/accommodation/madrid_vut_licences.json`)

A **numerator only**, admitted by the [Gate B source
audit](ACCOMMODATION_NUMERATOR_GATE_B.md). The artifact itself still carries **no
population, no ratio, no rate and no score** — a test asserts those words appear
nowhere in it — and the descriptive per-resident figure is computed in the
application's view model at read time, from this numerator and the Padrón
denominator, never written into either artifact.

It is **consumed by the Area Profile** and is therefore declared in
`data/source_registry.json` as `vut_licences`, role `administrative_context`,
evidence family `ADMINISTRATIVE_LICENSE`, committed (not rebuilt at deploy) and
**blocking**.

- **Authority / source:** Ayuntamiento de Madrid — **Agencia de Actividades**
  (Subdirección General de Actividades Económicas, Servicio de Licencias y
  Consultas), dataset *"Viviendas de uso turístico con licencia"*
  (datos.madrid.es dataset 300694), CC BY 4.0, updated bimonthly. The dataset
  publishes its own structure document, which is what fixes the semantics below.
- **Universe:** urban-planning **activity licences granted** in the city of
  Madrid for hospedaje use in the tourist-dwelling (VUT) typology. The publisher
  states that **no other hospedaje modality** is included — not tourist
  apartments, hostels, guest houses, hotels, pensions or aparthotels. Every
  record in the audited extract carries `DECRETO_LU = "Conceder"`.
- **Unit of analysis:** one row is one granted licence (`EXPEDIENTE_LU`). The
  source column `Nº VUT` is defined by the publisher as *"the number of
  tourist-dwelling units included in each activity licence"*, so one licence can
  contain many dwellings. The artifact therefore carries **two separate fields** —
  `vut_licences` (COUNT) and `vut_units` (SUM) — which are different indicators
  and must never be given each other's name. Observed: 1025 licences, 1483 units,
  with a single licence covering 48 units.
- **Geography:** the source's own PointZ geometry in EPSG:25830, reprojected to
  EPSG:4326 and resolved by containment against the canonical geography
  (barrio v3.4.1 / district v3.2.1). All 1025 records resolved to a barrio, agreed
  independently by `shapely`, by the application's `createGeographyIndex`, and by
  the official municipal address register (datos.madrid.es 213605) via `COD_NDP`.
  The source `DISTRITO` column is free text (25 spellings for 21 districts) and is
  never a join key; its one disagreement with the geometry is recorded, not
  overwritten.
- **Period:** the source publishes **no reference-date and no effective-date
  field**. Four different dates are recorded separately and never collapsed: the
  portal's catalogue metadata date; the **HTTP `Last-Modified` header observed on
  the resource file** (7 Sep 2026), which describes the file served and is *not* a
  publisher-declared publication or reference date; the span of per-record licence
  grant dates (2019-03-06 → 2026-09-02); and the build clock, recorded as
  `retrieved_at`, which is never presented as the source date. **None of these is
  a reference date comparable to the Padrón's 1 January 2026**, and any future
  indicator must show both periods rather than imply they coincide.
- **Zero semantics:** a barrio with no matched source record is emitted as `0`,
  not as missing — **scoped to this published extract and its Madrid-wide
  coverage**. The extract enumerates granted activity-licence records across the
  whole municipality, so absence within it is an observation, not a coverage gap.
  It is **not** an assertion that no tourist-dwelling activity has ever existed or
  exists today in that barrio. This is the one place where the project's "missing
  is not zero" rule does not apply, and the scope and reason are recorded in the
  sidecar metadata.
- **Evidence family:** `ADMINISTRATIVE_LICENSE`, deliberately **not**
  `ADMINISTRATIVE_REGISTER`. Gate B recorded that the registry vocabulary did not
  distinguish a *register* from a *licence*, and this PR extended it by exactly
  one family rather than redesigning the taxonomy. The families now in use are:
  `ADMINISTRATIVE_REGISTER` (an enumerated register-type universe, such as the
  Padrón), `ADMINISTRATIVE_LICENSE` (records of granted administrative licences),
  `OBSERVED` (observed, catalogue or platform-type evidence), `REFERENCE`
  (reference material such as the administrative geography) and `MODEL-DERIVED`
  (model output, such as the HATI UTCI pilot). The distinction is load-bearing: a
  granted **act** is not an enumerated **universe**, and neither may inherit the
  other's interpretation ceiling.
- **Consumed by:** the **Area Profile**, joined by official barrio code to the
  canonical geography and read alongside the Padrón denominator. The interface
  calls the figures *licensed VUT units* and *activity licences*, labels the
  evidence *administrative licence*, and shows the descriptive ratio only
  together with both raw counts. The internal enum stays
  `ADMINISTRATIVE_LICENSE` and never appears in the interface.
- **Descriptive ratio:** `vut_units / registered_residents × 1000`, computed in
  the pure view model (`js/area-profile.js`), abstaining when either side is
  absent and when the denominator is zero. It is a descriptive comparison of two
  administrative facts with **two different periods**, not a rate and not a share
  of dwellings; see
  [METHODOLOGY.md](METHODOLOGY.md#licensed-vut-context--the-first-administrative-supply-indicator).
- **Deployment gate:** **blocking**, and `unavailable_is_allowed: false`. A
  missing, malformed, mis-joined or numerically incoherent committed artifact
  fails `scripts/validate_deployment.mjs` and the deployment is withheld, because
  the failure mode here is a confident wrong number — or a plausible-looking
  zero — rather than a visibly empty panel. The validator checks the 131-barrio
  coverage against the canonical geography, both counts as non-negative integers,
  `vut_units >= vut_licences` on every record, exact district and municipality
  sums for **both** counts, the artifact's own headline totals, the totals pinned
  in the registry for this snapshot, the derived provenance flags, the presence
  of the not-a-reference-date disclaimer, the grant-date span, and that no
  population or ratio field has crept onto a licence record. A **runtime** fetch
  failure in the browser is a separate concern and degrades gracefully: the block
  reads *unavailable* and the rest of the Area Profile is untouched.
- **Committed administrative snapshot:** this artifact is **not rebuilt during
  the Pages deployment**. Deployment validation verifies the *committed* file, so
  a successful deployment does **not** mean the upstream source was re-fetched at
  deploy time. Refreshing it requires explicitly re-running
  `scripts/build_vut_licence_numerator.py`, reviewing the diff and updating the
  pinned `expected_source_totals` in the same reviewed pull request. Nothing
  about this layer is live data.
- **Full machine-readable record:** [`data/accommodation/madrid_vut_licences.meta.json`](../data/accommodation/madrid_vut_licences.meta.json).
- **Interpretation ceiling:** a count of **granted licences** and of the dwelling
  units they contain. It is **not** all accommodation, **not** all tourist
  dwellings in operation (the source carries no revocation, expiry or cessation
  field and publishes no retention policy, so the extract is not described as a
  cumulative stock), **not** beds, rooms or places, **not** the Comunidad de Madrid
  regional inventory, **not** VUT responsible declarations, **not** platform
  listings, and **not** a measure of tourism pressure, overtourism, saturation,
  carrying capacity, intensity, displacement, burden, impact or attractiveness.
  It establishes nothing about the legality of any platform listing. The
  per-1,000 figure's denominator is registered **residents**, never homes or
  households, so it is never "a percentage of homes that are tourist
  apartments"; and the figure is never ranked, banded, scored, given a percentile
  or mapped as a choropleth. Counts belong to the whole official barrio and must
  never be spatially distributed into a circular Lens.

## Registered unemployment rate (`data/socioeconomic/madrid_registered_unemployment.json`)

One contextual socioeconomic indicator for the whole official barrio, shown in the
Area Profile: the publisher's **tasa absoluta de paro registrado**.

- **Source:** Ayuntamiento de Madrid, *Panel de indicadores de distritos y barrios
  de Madrid. Estudio sociodemográfico* (dataset 300087), CC BY 4.0. Retrieved from
  the accumulated CSV
  `https://datos.madrid.es/dataset/300087-0-indicadores-distritos/resource/300087-0-indicadores-distritos-csv/download/acumulado.csv`
  (file served with `Last-Modified: 20 Oct 2026`, which is a file state, not a
  reference date). The 2026 workbook (`panel2026.xlsx`) carries the same values.
- **Definition (publisher's methodology PDF, "Indicadores de desempleo"):**
  registered unemployed persons of a zone divided by the population aged 16 to 64
  of the same zone, the latter from the Padrón Municipal de Habitantes; published
  as a percentage with two decimals. The barrio figure excludes persons coded
  "no consta", which only the district figure counts.
- **Selection:** exact `indicador_completo` =
  `Tasa absoluta de paro registrado (febrero)`, barrio level, unit `Tasa`, within
  one `Periodo panel` edition. The latest edition with a row for every canonical
  barrio is used (2026, 131/131); editions are never mixed or substituted.
- **Period (verified):** February 2026. The CSV stamps (`año` 2026,
  `fecha_indicador` 01/01/2026, indicator named "febrero") are not what
  establishes it. The Ayuntamiento's own monthly **Banco de Datos series 1.1.D**
  ("Tasa absoluta de Paro registrado por Distrito y Barrio según Sexo, Grupo de
  Edad y Mes", series `0904010000014`, source SEPE, identical definition) labels
  each value with its month and year. Its February 2026 values equal the 2026
  edition's rates numerically for all 131 barrios, 21 districts and the city
  (0 differences); the February 2024 and 2025 series equal the 2024 and 2025
  editions the same way, and the cross-year matches are 1 of 131 barrios by
  coincidence. Only 1 of 131 barrios repeats the previous edition's value, so
  the 2026 edition is not a stale re-release. A transcription of the February
  values (`tests/fixtures/banco_datos_paro_febrero.json`, retrieved 2026-11-02 by
  manual query of the Banco de Datos form) is a build gate: the builder fails if
  any barrio differs.
- **Publisher year tables (stale):** the 2026 methodology PDF (printed p. 19,
  "Indicadores y año de actualización") and the workbook's `INDICADORES` sheet
  list "2025" for this indicator, 2024 for its own numerator and 2023 for the
  women's rate. The 2024 and 2025 editions' PDF tables match their data, so the
  2026 table is internally inconsistent and is contradicted by the series above;
  it is recorded, not used. The Padrón check (the edition's `Número habitantes`
  equals `data/population/madrid_population.json`) pins the **population base**
  to 1 January 2026 and is not used to establish the numerator's year.
- **Join:** `cod_barrio.zfill(3)` = barrio `official_id`, `cod_distrito.zfill(2)`
  = parent id, and the source barrio label must equal the canonical label (an
  extra check; identity is the code). 131/131 matched.
- **Missing values:** the only missing representation is a blank cell →
  `MISSING_IN_SOURCE`; a barrio with no row → `NOT_PUBLISHED`; other text fails
  the build. None occur in the 2026 edition (131 valid, 0 missing). Never 0.
- **No derived territory:** no district or municipality record is published here,
  and no rate is computed by this product.
- **Reproduce:** `python scripts/build_madrid_unemployment.py` (standard library
  only; `--csv-path` rebuilds from a local copy). The artifact is idempotent; the
  sidecar records `selected_rows_sha256` of the exact source rows used. The raw
  CSV is not committed. Deployment validation treats the artifact as blocking.
- **Interpretation ceiling:** a barrio rate of registered unemployment over the
  16–64 Padrón population. It is **not** the EPA unemployment rate, **not**
  unemployed residents over total registered population, **not** a tourism impact
  and not evidence that tourism relates to unemployment; **not** a measure of
  vulnerability, deprivation or poverty; never ranked, banded, scored, mapped as a
  surface or combined into an index. It belongs to the whole barrio and is never
  allocated into a circular Lens.

## Destination context: hotel demand (`data/destination/madrid_hotel_demand.json`)

A **citywide monthly series**, and the first temporal evidence in this project.
It is consumed by the **Destination Context** surface and is therefore declared
in `data/source_registry.json` as `hotel_demand`, role `destination_context`,
evidence family `OFFICIAL_STATISTICAL_SERIES`, committed (not rebuilt at deploy)
and **blocking**.

It describes **the whole municipality of Madrid** and is attached to no barrio,
no district and no Lens circle. The artifact carries no coordinates and no
sub-municipal identifier of any kind, so an allocation into a circle is
impossible by construction rather than merely avoided by the interface.

- **Authority / source:** Instituto Nacional de Estadística (INE), **Encuesta de
  Ocupación Hotelera** (EOH), statistical operation **238**, read through INE's
  Tempus3 JSON API. Dataestur / API-SEGITTUR redistributes the same EOH series
  as XLSX through its `EOH_PUNT_TUR_DL` endpoint; this project reads INE — the
  originating authority — directly, so the publisher's own provisional and
  confidentiality flags survive into the artifact instead of being flattened by
  a redistribution step. (That route was also chosen because the Dataestur API
  backend was returning `504 Gateway Time-out` on every endpoint throughout the
  implementation session; see
  [the source landscape](MADRID_TOURISM_INTELLIGENCE_SOURCE_LANDSCAPE.md).)
- **Source geography — the question this module was gated on.** The source unit
  is the official INE ***punto turístico*** named `Madrid`. Two independent
  pieces of official evidence establish what that is:
  1. INE's EOH methodology (2025 edition), §5.12: *"PUNTO TURÍSTICO — Municipio
     donde la concentración de la oferta turística es significativa."* A punto
     turístico **is a municipality**. §5.13 separately defines a *zona turística*
     as a *"Conjunto de municipios"*, so the two cannot be confused.
  2. INE's own Tempus3 metadata for variable **103** (`PUNTOS TURISTÍCOS`) under
     operation 238 publishes the value `Madrid` with `Codigo` **`28079`** — the
     official INE municipality code.

  `28079` is the same municipality code carried by
  `data/geography/madrid_admin.geojson`, so this series describes exactly the
  municipality the rest of the application already knows. The geography is
  qualified at every level the reader can reach: the **compact card** shows
  *Madrid* with *whole municipality* beside it in the section head, the
  **accessible name** of that heading carries the qualified *Madrid · municipality
  28079*, and the **source disclosure** states the exact source geography — the
  publisher's own term *punto turístico*, its value `Madrid`, and the
  municipality code. The card is never left saying a bare "Madrid" with nothing
  to say which kind of place it means.
- **The trap this builder exists to avoid.** The tourist-point dimension serves
  **three** statistical operations, and two of them publish series with
  **identical names**. `EOT2743` ("Nacional. Viajeros. Madrid. Residentes en
  España.") belongs to operation **238** (hotels) and reported **320,715** for
  its latest published month; `EOT9411`, with the **byte-identical name**,
  belongs to operation **239** (*Encuesta de Ocupación en Apartamentos
  Turísticos*) and reported **21,334**. Operation **180** (*Indicadores de
  Rentabilidad del Sector Hotelero*) supplies ADR and RevPAR through the same
  dimension. Series are therefore pinned by **code**, and each one's own
  `FK_Operacion` is verified to be 238 before use. A series that changes
  operation, unit or periodicity **fails the build**; it is never matched by name.
- **Metrics (V1).** Three concepts, all source-published:
  `travellers` (`EOT42434`), `overnight_stays` (`EOT42540`), and the travellers
  **residence composition** (`EOT2743` residents in Spain / `EOT2744` residents
  abroad). **Deliberately excluded:** average stay, the three occupancy-rate
  variants, establishments / places / rooms / staff (supply side, not demand),
  ADR and RevPAR (operation 180, profitability not demand), and every
  operation-239 tourist-apartment series.
- **Totals are published, never derived.** The headline totals are read from
  source-published series and are **never** computed by adding the two residence
  components. The published total and that sum disagree by ±1 in 32 of 105
  traveller periods and 26 of 105 overnight-stay periods, because INE rounds each
  estimate independently, so summing would publish a number the source does not
  publish. The one place the components are added is the displayed composition,
  whose denominator must total 100% — and that denominator is documented as the
  sum of the components rather than as the published total.
- **Period:** monthly, **2018-01 → 2026-08**, 104 contiguous observations. The
  source-published totals run contiguously from 2018-01; one isolated earlier
  observation (2007-01) exists upstream and is excluded as non-contiguous, and
  the builder fails if that start moves.
- **Four dates, never merged:** (1) the month an observation **describes**;
  (2) whether that month is **Definitivo or Provisional**, which INE publishes
  per observation and this project stores as `status`; (3) INE's **publication
  calendar** — provisional results appear around day 23 of the following month
  (methodology §9); (4) the builder's **`retrieved_at`** clock. The interface
  shows the observation period prominently and keeps retrieval in the disclosure.
- **Provisional data:** every month of the current statistical year is published
  provisional and revised later. All eight 2026 months in this snapshot are
  provisional. A same-month-previous-year comparison therefore routinely compares
  a **provisional figure against a definitive one**, and the interface labels the
  provisional headline as such.
- **Suppression, and the one real zero.** INE marks a withheld observation with
  `Secreto=true` and `Valor=null`, carrying a note. For Madrid, **2020-05** and
  **2020-06** are null with the note *"Dato no disponible por cierre debido a
  crisis COVID19"*. **2020-04 is a real published zero** — hotels were closed
  under the state of alarm and the publisher issued an actual `0`. The two are
  kept strictly distinct: a null is never rendered as a zero, never interpolated
  and never averaged over, and the trend graphic **breaks its line** across a
  suppressed month rather than drawing through it. (Statistical secrecy rule,
  methodology §10: information may be given for strata where the number of
  establishments open with movement is 4 or more.)
- **What the figures mean, in the publisher's words.** *Viajeros entrados*
  (§5.4): *"Todas aquellas personas que realizan una o más pernoctaciones
  seguidas en el mismo alojamiento."* A traveller is counted **per establishment
  stay**, so one person staying in two hotels is counted twice — this is **not a
  count of unique people**. *Pernoctaciones* (§5.5): each night a traveller is
  accommodated. The residence split is **place of residence** (*Residentes en
  España* / *Residentes en el extranjero*), which is **not** nationality, **not**
  trip type and **not** a domestic/international tourist classification.
- **Interpretation ceiling.** Hotel-sector demand in the municipality of Madrid.
  **Not** total tourism demand, **not** all accommodation, **not** all visitors:
  it excludes tourist apartments, tourist dwellings (VUT), campsites, rural
  accommodation, day visitors and everyone in unpaid or private accommodation.
  **Not** tourism pressure, overtourism, saturation, carrying capacity, intensity
  or attractiveness. It is never ranked, banded or scored, and it carries **no
  explanation of why a figure changed** — the product reports the observation and
  never attributes it to events, weather, prices or policy.
- **Integrity:** the artifact carries a `schema_fingerprint` over the structural
  contract (operation, tourist point, pinned series with their operations, units
  and periodicities, and the observation field names). Drift is a failing diff
  rather than a silent reinterpretation.

The [Core Indicator Coverage V1 audit](CORE_INDICATOR_COVERAGE_V1.md) records
the museum and BiciMAD component readings and the separately reviewed regional
lodging register and municipal rail candidate. The latter two remain outside
the operational source registry.

## Tourism & mobility POIs (`data/runtime_poi.json` + packaged fallback)

On GitHub Pages the app is **deployment-snapshot first** so markers render immediately without waiting on third-party browser requests. The deployment snapshot is rebuilt from the public sources during Pages deployment. Per layer:

| Layer | Live source | Fallback |
|---|---|---|
| Museums | [Madrid Open Data — Museos](https://datos.madrid.es/dataset/201132-0-museos) | SNAPSHOT SAMPLE: 4 curated records, captured 2026-09-25 |
| Tourist info | [Madrid Open Data — Información turística](https://datos.madrid.es/dataset/201105-0-informacion-turismo) | SNAPSHOT SAMPLE: 2 curated records |
| Accommodation | [Comunidad de Madrid — Registro de alojamientos turísticos](https://datos.comunidad.madrid/dataset/alojamientos_turisticos) × [Ayuntamiento de Madrid — Callejero Oficial](https://datos.madrid.es/dataset/213605-0-callejero-numeraciones), as the committed crosswalk `data/accommodation/madrid_registered_establishments.json` | NONE, by design: the crosswalk is committed to this repository, so the browser reads the same official file the artefact was built from. There is **no packaged sample** — the OpenStreetMap-derived one was removed on 2026-12-07 (#290). Former source: Madrid Destino / esmadrid.com, withdrawn 2026-11-30 (see below) |
| BiciMAD | [EMT Madrid open data](https://datos.emtmadrid.es/) | Deployment snapshot generated from the official [station CSV](https://datos.emtmadrid.es/dataset/5fcc0945-2cbd-46c3-801a-6a83f4167c11/resource/2370a416-4167-4009-98d1-af66de5d709d/download/estacionesbicimad.csv) (see note below); no hand-placed coordinates |
| Metro & Cercanías | [CRTM Open Data](https://datos.crtm.es/) — M4 Estaciones (Metro) + M5 Estaciones (Cercanías) | Deployment snapshot generated from the official CRTM ArcGIS feature services; no hand-placed coordinates |

**BiciMAD source change (observed 2026-11-29).** The station GeoJSON resource
used until then returns HTTP 404 and was replaced by the CSV linked above. A
record is a station *node*, not available bikes or docks: stations flagged
`NoAvailable` and virtual stations (`IT_VIRTUAL=1`) are included: the Mobility
indicator counts published station records, so a virtual station is not evidence
of docks or any other physical infrastructure. Blank rows,
`Activate=0` rows and rows without usable coordinates are excluded and listed per
build in `status.bike.retrieval`; an unexpected column set, identifier or state
code rejects the layer. First retrieval: 685 data rows, 683 published (one blank
row and station 96, which has no coordinates, excluded). By station number,
against the last GeoJSON deployment (631 records, built 2026-11-26), 627 are in
both, 56 are only in the new layer and 4 only in the old one (`508-old`,
`8000`, `8001`, absent from the CSV, and `96`, present but without
coordinates). The cause of the difference is not established, so counts from
before and after this change must not be read as network growth.

**Historical, for the Madrid Destino era only (until 2026-11-30).** That feed
published a categorisation block with accommodation
`Tipo` and `Categoria` fields, documented in Madrid Destino's
[XML structure specification](https://datos.madrid.es/FWProjects/egob/Catalogo/Turismo/ficheros/Estructura_DS_alojamientos.pdf). The deployment builder preserves these fields
as source metadata and maps `Tipo` into a small UI-only family
(`hotel`, `hostal`, `apartment`, `hostel`, `guest`, `residence`,
`camping`, or `other`). This normalisation changes only filtering and labels;
it does not reclassify the source record for analytical claims. If the official
feed is unavailable and the app falls back to older curated records without
type metadata, the type selector is disabled rather than guessing a class.

A **SNAPSHOT SAMPLE** is a small, manually curated subset for the study area —
**not a complete inventory**. A count derived from a snapshot layer means
"records present in this sample," not "total records that exist at this
location." Full snapshot metadata (capture date, curation method,
`exhaustive: false` per layer) is in
[`data/snapshot_provenance.json`](../data/snapshot_provenance.json), which is the
authoritative description of where each fallback record came from.

The packaged fallback is **multi-source**, and its upstream sources are not the
same set of authorities the deployment sources use. It carries **museums and
tourist information only**, both curated from Madrid Open Data. The deployment
manifest marks this layer `provenance_state: "packaged_sample"` so it cannot be
mistaken for current authoritative evidence.

**The OpenStreetMap accommodation sample was removed (2026-12-07, #290).** Until
then the fallback held six OpenStreetMap-derived hotels (ODbL, via Overpass),
and they sat **ahead of the official register in the fallback ladder**: had the
deployment artefact been missing rather than explicitly unavailable, the browser
would have drawn six curated points where 1,027 registered establishments exist.
A sample from a different publisher, under a different licence, with a different
universe, is not a degraded version of an official register and must never stand
in for one. Accommodation now has no packaged fallback at all, and needs none:
the crosswalk is committed to this repository.

**Retired for a declared absence (2026-12-01).** That separately-reviewable
behaviour change has now been made, for one case only: when the deployment
artefact *declares* the accommodation source unavailable (`status.stay.ok` is
`false`), the browser no longer substitutes the packaged sample. It abstains
(`declaredUnavailable` in `js/data.js`), and the interface shows the layer and
its metric as unavailable. Two reasons: a count over six demonstration records
is a plausible-looking number where the publisher served nothing, and those six
records were OpenStreetMap-derived, so publishing them inside the accommodation
layer would also misattribute them. An artefact that says nothing about the layer
still falls back as before: silence is not a declaration — but for accommodation
there is now nothing to fall back to, because the sample itself is gone.

### Accommodation feed withdrawal (2026-12-01)

**The published route to this feed no longer exists.** Verified on 2026-12-01
from a GitHub Actions runner and from a browser: `www.esmadrid.com` redirects
every request, this XML path included, to `www.madridcitytourism.com`, which
answers HTTP 200 with the portal's HTML homepage (`content_type: text/html`,
952,113 bytes, root element `html`, zero `latitude` nodes). The same path on the
new domain returns 404. The datos.madrid.es catalogue entry
`300032-0-turismo-alojamientos` is still active and still declares a daily
update, but all eight of its resources *link* `www.esmadrid.com/opendata/alojamientos_v1_*.xml`
rather than hosting a copy, so there is no alternative authoritative route to
repoint to. The last deployment that obtained the feed was 2026-11-30 23:08 UTC,
with 613 records.

Consequences recorded here rather than inferred later: the layer is not
withdrawn from the registry, because the dataset still exists and may come
back; it keeps every corruption gate (authority, coordinates, ids, taxonomy,
collapse guardrail) and loses only the power to block publication while its
source is gone (`unavailable_is_allowed` in `data/source_registry.json`); and
the reader is shown an explicit abstention, never a substitute. No undeclared
endpoint of the new portal is used in its place: the app routes under
`madridcitytourism.com` are an application's internals, not a published open
data distribution, and reading them would be scraping an unpublished source
without licence or provenance.

**Recomprobación, 4-dic-2026:** el portal municipal aún enumera siete recursos
por idioma; el XML español mantiene metadato `application/xml`, pero su URL de
descarga siguió redirigiendo al HTML de `madridcitytourism.com` (HTTP 200,
`text/html`, raíz `html` y cero campos de latitud). La misma ruta bajo el dominio
nuevo devolvió 404. La comunicación municipal confirma la sustitución de
esMADRID.com por el portal nuevo, sin anunciar en ella una nueva ruta de
exportación del dataset. El `runtime_poi.json` servido en Pages sigue declarando
`stay.ok=false`, cero puntos y el error de contenido, no un cero de alojamientos.
No apareció una candidata oficial que permitiera comparar cobertura o esquema.
Reproducibilidad, URLs y dictamen: [`DATA_RELIABILITY_V1.md`](DATA_RELIABILITY_V1.md)
§ P1.

### Accommodation feed coverage (Madrid Destino era, historical)

Everything in this subsection describes the **withdrawn** Madrid Destino feed and
the envelope the validator applied to it. It is kept as the record of what was
once published; the current accommodation source and its scope are described in
*Accommodation: the registered-establishment layer* below.

The accommodation feed was published as **"Alojamientos de la ciudad de Madrid"**,
and its specification describes the content as accommodation of **"la ciudad de
Madrid y alrededores"** — the city of Madrid and its surroundings. It is
therefore neither a strictly municipal register nor a regional one.

The validator checks its coordinates against
`madrid_city_and_surroundings_feed_area`, which is an **integrity envelope only**
(`is_coverage_contract: false`): deliberately loose enough that a record in the
surroundings does not fail the build, while a null-island coordinate, a swapped
lat/lon or a different country still does. Records falling outside the narrower
`madrid_city_area` box are reported as a manifest warning — 4 of 613 on
2026-09-29, the furthest at 40.711 N / −3.994 E — and are **not** filtered,
because narrowing the layer would be an analytical semantics change rather than an
integrity fix.

This envelope must never be read as Comunidad de Madrid coverage. A future
Comunidad de Madrid level will require its own authoritative regional datasets and
must not inherit this feed as a proxy for them.

For CRTM rail data, the deployment builder queries the official station feature
layers only inside the municipal envelope
(40.312–40.644 N, -3.889–-3.518 E), requests WGS84 output, and preserves
the station mode and line metadata where provided. Metro and Cercanías must
both load successfully for the combined rail layer to be marked available.

#### Rail extraction boundary (F-01)

That rectangle is an **extraction query boundary**: stations outside it were
never requested. It is defined once, in `js/extraction-bounds.js`
(`RAIL_EXTRACTION_BOUNDS`, contract `2.0.0`), and shared by
`scripts/build_runtime_poi.mjs`, the browser fallback in `js/data.js`, the
registry (`source_registry.json` → `rail.extraction_bounds`), the artefact
(`runtime_poi.json` → `status.rail.extraction`, written by every build) and the
Lens eligibility test. `scripts/validate_deployment.mjs` fails the build when the
registry, the contract and the recorded rectangle disagree, or when the registry
declares the boundary to be coverage evidence.

It is **not** the `madrid_city_area` integrity envelope, which only
sanity-checks coordinates, and it is **not** proof of complete source coverage. A
Lens circle wholly inside it establishes only that the query covered the circle;
completeness of the CRTM services inside it is not verified. Provenance of the
rectangle: the bounding box of the official municipal polygon of Madrid
(INE 28079) in `data/geography/madrid_admin.geojson`, rounded outwards to five
decimals so the rectangle can only be larger than the municipality, never smaller.
`scripts/build_runtime_poi.mjs` re-checks the rectangle against the real municipal
vertices before it issues a single request and fails the build rather than
querying a rectangle that stopped containing the city.

Contract `1.0.0` (superseded by #290, kept on the record under
`rail.extraction_bounds.superseded`) was the `CENTRAL_MADRID_ENVELOPE` study
window, 40.385–40.455 N / −3.745…−3.645 E, about 11 % of the municipal area. It
returned 138 Metro and 10 Cercanías stations and left whole districts unqueried.

Every build also records a descriptive composition of what the rectangle returned
(`status.rail.composition`): per-mode counts, a duplicate-identifier check, and
how many stations fall inside the official municipal polygon (242 Metro and 39
Cercanías on 2026-12-06, which reproduces the independently audited CRTM municipal
candidate from a different extraction geometry). That breakdown is evidence about
the layer and is never applied as a filter to it.

The combined Mobility count (BiciMAD + rail) is therefore shown only for a Lens
circle that fits inside the rectangle with a 100 m safety margin
(`WITHIN_EXTRACTION_BOUNDS`); otherwise it is withheld
(`PARTIAL_`/`OUTSIDE_EXTRACTION_BOUNDS`, or `EXTRACTION_BOUNDS_UNKNOWN` when the
loaded artefact does not state the same rectangle). Withholding is a geographic
state, distinct from source unavailability, the layer being OFF and an observed
zero. BiciMAD, museums and tourist-information points are downloaded without a
spatial filter and are unchanged.

#### Tourist information: a declared union of two catalogues (#290)

The municipal catalogue publishes tourist information in **two independent
datasets**, and the layer is their **deduplicated union**, keyed on the catalogue
record id:

| catalogue | title | universe |
|---|---|---|
| [201105](https://datos.madrid.es/dataset/201105-0-informacion-turismo) | Puntos de información turística | Municipal tourist information points. |
| [206577](https://datos.madrid.es/dataset/206577-0-oficinas-turismo) | Oficinas de turismo en Madrid | Tourist offices and information points in the city, **including** ones operated by other administrations and bodies (Comunidad de Madrid, Madrid Film Office, Oficina Joven TIVE). |

On 2026-12-06 catalogue 201105 published a single record (Barajas T4, id 178759),
below its structural floor of four, so the layer withheld itself and the map lost
tourist information entirely — while catalogue 206577 was publishing 16
well-formed records, **including that same record under the same id**.

This is a **declared widening of the layer's universe, not a substitution**. Every
published record carries the catalogue it came from and the operator that
catalogue names, the popup shows both, and no record is reattributed. The layer is
therefore no longer described as municipal-only: a count from it is a count of
official tourist information service points of any operator. Each catalogue is
validated separately — schema, ids, coordinates, scope — and a malformed one still
fails the layer closed. The structural floor of four is unchanged and is applied
to the union, which is the universe the layer claims. Per-catalogue counts, the
size of the union and the number of duplicates removed are recorded in every build
at `runtime_poi.json` → `status.info.composition`.

#### Rail retrieval reconciliation (F-02)

A **second, separate claim** from the extraction boundary above. Before the
builder publishes a CRTM response, `scripts/crtm_reconciliation.mjs` proves, per
service (M4 Metro, M5 Cercanías), that the response to *that exact query* was
complete and stable when retrieved: the official `returnCountOnly` equals the
`returnIdsOnly` list, the GeoJSON feature count and an independently enumerated
OBJECTID set (compared as sets, not only as counts); OBJECTIDs are unique; every
feature has a valid Point geometry; no `exceededTransferLimit` is reported; and
the layer's `editingInfo.dataLastEditDate` and the count are unchanged between the
first and the last request. The spatial predicate is read back from the URL the
builder itself issues, so it cannot drift from the feature query.

Any API error, timeout, malformed body, mismatch, missing edit timestamp or
mid-retrieval edit fails the rail layer, which the deployment-integrity gate
refuses to publish. The per-service evidence (source, timestamps, query boundary,
contract version, queried / returned / unique-ID counts, status, source edit
timestamp) is written to `runtime_poi.json` → `status.rail.retrieval`, is
re-validated by `scripts/validate_deployment.mjs`, and is summarised in the
manifest.

It does **not** widen or reinterpret the rectangle, does not change what Mobility
means, and establishes **neither municipal coverage nor that the CRTM dataset is
complete**: `is_coverage_evidence` stays `false` and `source_completeness` stays
`NOT_VERIFIED`. A passing reconciliation is a statement about one query at one
moment, using the service's own count, IDs and edit timestamp as the reference;
an error shared by all of those (a service that consistently under-reports
itself) is outside what it can detect.

Every point returned to the UI carries an explicit provenance state. The
left-hand layer panel distinguishes deployment snapshots, small curated
fallback samples, live-only fallback results, and unavailable layers. The UI
never presents an unavailable layer as a verified numeric zero.

## Destination context: domestic origins (`data/destination/madrid_domestic_origins.json`)

This committed, Madrid-only artifact supplies the **Domestic origins** section
inside Destination Context. It is not rebuilt at deployment and is structurally
independent of barrios, districts, map coordinates and Lens state.

- **Authority / source:** Instituto Nacional de Estadística (INE), direct
  experimental internal-tourism municipality workbook
  `exp_tmov_interno_mun_<year>.xlsx`. The builder deliberately does not depend
  on Dataestur's redistribution endpoint.
- **Selection gate:** source rows are selected only with `dest_cod == "28079"`,
  then must corroborate `dest == "Madrid"`, `prov_dest_cod == "28"` and
  `prov_dest == "Madrid"`. Codes remain zero-padded strings.
- **Period and measure:** monthly sheets are discovered dynamically. Each row
  preserves its source month and source-reported `turistas`: resident tourists
  for the published origin-to-Madrid crossing in that month. The source universe
  is residents in Spain travelling to a **different province** from their
  province of residence; same-province travel, including travel within Madrid
  province, is outside it. Workbook year, retrieval time and latest actually
  published month are distinct fields, and every sheet year must match the
  declared workbook year.
- **Suppression ceiling:** INE's notes state that it publishes only crossings
  with **more than 30 tourists**. A published Madrid row at or below 30 fails
  validation. Consequently an origin absent from a month may be outside the
  source universe or, within it, suppressed; it is not zero, no “other origins”
  residual is made, and visible counts are never presented as shares of all
  domestic tourism.
- **Integrity and refresh:** `scripts/build_domestic_origin_context.py` checks
  the notes, exact ten-column schema, month-sheet structure, numeric counts,
  duplicates and Madrid corroboration before atomically writing the artifact and
  sidecar. It records a structural fingerprint. Refresh by running that builder
  against an official workbook, reviewing both committed outputs, and running
  the deployment validator; never commit the source workbook itself.
- **Derived temporal comparison:** Domestic Origin Dynamics derives its
  published-set classifications and observed count changes at runtime from this
  same artifact. The underlying counts remain official statistical observations;
  shared/newly-present/no-longer-present classifications and count deltas are
  model-derived descriptive transformations, not a second source or duplicate
  artifact. It requires the exact prior calendar month, treats absent rows as
  unavailable rather than zero, calculates numeric change only where both
  months publish a value, and remains descriptive rather than causal or
  predictive.

## Geography: Spanish municipality reference points (`data/geography/spain_municipality_points.json`)

This committed, all-Spain artifact places published origin municipalities on the
Domestic origins map. It is not rebuilt at deployment, carries no tourism,
population or flow information, and is the only coordinate source the map uses.

- **Authority / source:** Instituto Geográfico Nacional (IGN) · Centro Nacional
  de Información Geográfica (CNIG), *Nomenclátor Geográfico de Municipios y
  Entidades de Población* (NGMEP), CSV + MDB archive `BD_Municipios-Entidades.zip`
  from the CNIG download centre, edition **2026-03** (`202603_NGMEP.mdb`), table
  `MUNICIPIOS.csv`. The edition token is a label, not a publication date, so
  `published_at` is null.
- **Retrieval:** the download form is protected by bot detection, so the archive
  is downloaded by a person and is never scripted. `retrieved_at`
  (2026-11-03T07:11:22Z) is the archive's file modification time, taken as the
  retrieval time: no download log or server timestamp was recorded, so it is the
  only retrieval evidence and not an independently logged download time (the
  artifact says so in `retrieved_at_basis`). It is not the publisher's date: the
  `MUNICIPIOS.csv` inside the archive carries a 2026-05-27 timestamp. On the
  working disk the archive's creation time is 07:11:34Z, 13 s after its last write,
  consistent with the file being moved or copied there after the download finished.
  Fingerprints are in
  the sidecar: archive SHA-256
  `496e3079d3b1844e2827d9dfc328fcd2e629e72c2640b46840daa3711b915116`, table SHA-256
  `00784dfae9d601fd1d3cf2ac7e00e497e755922b260a103b6f01705041bb65a5`.
- **Key and join:** the first five digits of the eleven-digit `COD_INE`
  (province + municipality; the other six are `000000` on municipality rows), a
  zero-padded string identical to `origin_municipality_code` in
  `madrid_domestic_origins.json`. 8,132 municipalities, no duplicate key. All 2,817
  distinct origin codes across the seven committed months match (100 % of rows and
  of source-reported tourists per month).
- **Coordinates:** `LONGITUD_ETRS89_REGCAN95` / `LATITUD_ETRS89_REGCAN95`
  (decimal comma in the source), ETRS89 for the Peninsula and Balearic Islands and
  REGCAN95 for the Canary Islands; both are WGS84-compatible and used as WGS84.
  Stored as `[longitude, latitude]`, rounded to 6 decimals (about 0.1 m, far below
  the precision of the source). The sidecar records the IGN `ORIGENCOOR` source
  distribution (automatic detection 7,184; research 387; GPS 366; map 129;
  coordinated population gazetteer 66).
- **Meaning of a point:** per the IGN documentation, a point placed as centrally
  as possible inside the municipality's main **population nucleus**. It is not the
  centroid of the municipal territory and not a boundary; a municipality with
  several nuclei or a large rural area can have its point far from its geometric
  centre. The interface says so.
- **Licence:** Orden FOM/2807/2015 licence of use, compatible with CC BY 4.0;
  authorship must be acknowledged (credited on the map). The credit is the CNIG's
  own formula for a derived work ("Tipo 3" on the NGMEP file record,
  <https://centrodedescargas.cnig.es/CentroDescargas/detalleArchivo?sec=9000004>,
  read 2026-11-03): **"Obra derivada de NGMEP CC-BY 4.0 ign.es"**. It is carried in
  the artifact and sidecar (`source.attribution`, `source.attribution_source`) and
  the registry (`attribution`, `attribution_source`), and the edition stays
  identified as NGMEP 2026-03.
- **Integrity and refresh:** `scripts/build_municipality_reference_points.py`
  (`--zip <archive>`) checks the archive layout, required columns, key shape and
  uniqueness, a Spain-wide coordinate envelope (longitude −19 to 5, latitude 27 to
  44.5) and a floor of 8,000 rows before writing the artifact and sidecar. The
  deployment validator additionally requires the registered licence, edition and
  retrieval time, a Madrid (28079) point, and a point for every origin published
  in the committed INE artifact. Never commit the archive itself.


## Observed pedestrian activity (`data/pedestrian_activity.json`)

- **Dataset:** [Madrid Open Data — Aforos de peatones y bicicletas](https://datos.madrid.es/dataset/300321-0-aforos-peatones-bicicletas).
- **Distribution used:** `300321-0-aforos-peatones-bicicletas-csv` — the latest published permanent pedestrian-counter CSV labelled **Aforos peatones. 2024**.
- **Published semantics:** fixed pedestrian-count stations with records by date and hour. The source dataset is updated quarterly and states that the latest published quarter is provisional.
- **Current temporal ceiling:** the portal currently reports dataset coverage through **30 June 2024**. The app therefore treats this as historical observed evidence, not current/live pedestrian activity.
- **Deployment method:** `scripts/build_pedestrian_activity.py` downloads the CSV during GitHub Pages deployment, normalises documented field-name variants, rejects invalid/negative counts, filters to the same central-Madrid envelope used by the app, and writes station-level sufficient statistics. The current 2024 resource serialises WGS84 coordinates with grouped decimal digits (for example `40.417.386` / `-3.707.141`); the builder normalises those source strings deterministically to `40.417386` / `-3.707141` before applying the geographic bounds.
- **Lens metric:** for permanent counters inside the active lens, the app recombines station `meanObserved × observationCount` and reports the resulting mean observed pedestrian count per published hourly record. It also reports the number of counters and raw observations contributing to the value.
- **Spatial ceiling:** values exist only at published counter locations. The app does **not** interpolate a pedestrian surface between counters.
- **Interpretation ceiling:** counters observe pedestrians, not tourist status. This evidence must not be described as tourist flow, visitor demand, crowding, carrying capacity or overtourism.
- **Analytical isolation:** pedestrian-counter records are kept outside `poiPoints`; they do not change tourism POI counts, accommodation counts, mobility-node counts, category mix, or nearest-feature lists.

## Context-only parks layer

- **Dataset:** [Madrid Open Data — Principales parques y jardines municipales](https://datos.madrid.es/dataset/200761-0-parques-jardines)
- **Deployment resource:** official JSON resource `200761-5-parques-jardines-json`.
- **Scope used here:** records with official coordinates inside the app's central-Madrid envelope (40.385–40.455 N, -3.745–-3.645 E).
- **Role:** cartographic context only. Park records are kept in a separate Leaflet group and are never passed to `poiStatsInLens`; they do not affect counts, category mix, nearest-feature lists, or Lens A/B comparison.
- **Completeness ceiling:** the municipal dataset itself describes the principal/significant parks and gardens, not every green space, median, roundabout, traffic island, or small planted area in Madrid.
- **Interpretation ceiling:** the presence of a park record is not used as a proxy for shade, cooling, thermal comfort, biodiversity, accessibility, quality, or tourist attractiveness.

## Planning-ámbito geometry (`data/planning/madrid_ambitos.geojson`)

**Source.** The `Ámbitos Ordenación` layer of the planning service catalogued in
the Ayuntamiento de Madrid Geoportal (IDEAM) as *Planeamiento Urbanístico.
Modificaciones y desarrollos del PGOUM de 1997.*
(`geoportal.madrid.es/IDEAM_WBGEOPORTAL/dataset.iam?id=ca62bee0-8ce1-11e9-90e1-dc4a3e81fab6`).
Resource contact: A.G. Urbanismo, Medio Ambiente y Movilidad, Dirección General
de Planeamiento.

**Retrieval route.** The catalogued **OGC WFS 2.0.0** download service named by
that record, feature type `PLANEAMIENTO_URBANISTICO:Ámbitos_Ordenación`,
default GML 3.2 output, `srsName=EPSG::25830` (the service's GeoJSON output
flattens multi-part ámbitos into invalid polygons). Build time only: the browser reads
the committed artifact and never requests the service.

**Why this route.** Gate L audited the raw ArcGIS layer
`AMBITOS_PLANEAMIENTO_URBANISTICO` and returned **MODIFY** on reuse — it asserts
attribution but no licence, and public reachability is not a reuse grant. The
catalogued record's *Limitaciones de acceso público* field points to the
Ayuntamiento's general reuse conditions, so the catalogued route is the one with
a stated reuse basis. The builder **proves at build time** that the two routes
serve the same authoritative geometry (same 765 features, same codes, same
denominations, same 291,407 vertices, per-code vertex sets identical to 1 mm,
same 20 `-RP` codes, same exact joins) and **fails rather than substituting** if
they ever diverge.

**Historical build-time reuse basis and attribution.** Ayuntamiento de Madrid
[general reuse conditions](https://datos.madrid.es/pages/condiciones-generales-ayuntamiento-de-madrid),
which authorise reuse for commercial and non-commercial purposes subject to
citing the source, stating the original's last-update date where it carries one,
not distorting the meaning, not implying municipal endorsement and preserving the
reuse-condition metadata. Attribution retained in
`data/planning/madrid_ambitos.meta.json`: *Origen de los datos: Ayuntamiento de
Madrid.* Recorded observation: the WFS capabilities document's own
`ows:AccessConstraints` URL returned **HTTP 404** on 6 October 2026, so the
catalogue record's link is the authoritative reuse pointer; the dead link is
recorded, not corrected.

### Institutional clarification R-1409 (2026-11-24)

Source: written response of the Ayuntamiento de Madrid, Subdirección General
de Innovación e Información Urbana (Geoportal team), reference **R-1409**,
dated 2026-11-24, answering the technical enquiry of 2026-10-27 concerning
the catalogue resource and WFS feature type identified above. The original
correspondence is retained privately; this is a public technical paraphrase,
not a published municipal licence instrument. Recorded 2026-12-07.

**Confirmed by the publisher**

- CC BY 4.0 is the reference licence for data served through Geoportal; the
  municipality says this changed recently. See
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- The envelope of Geoportal services is based on the municipal extent,
  expanded by a margin relative to the northern, southern, eastern and
  western coordinate extrema.

**Unanswered or partially answered**

- Documentary identity: no confirmation that historical `docuUId`
  `{9CA9A128-7F18-4E34-B741-B14B344F9930}` and the identifier reported in the
  enquiry as current, `{D002606C-A1A2-4B45-8730-365AEA200116}`, refer to the
  same resource, or that the change was a metadata update or republication.
- The effective date of the licence change and its applicability to the
  earlier retrieved snapshot were not specified. The reply states a general
  Geoportal licence reference but does not separately address the requested
  WFS vector entities, internal research, or publication of specific results
  and derived geometries.
- The margin size and whether individual entities lie partly or wholly
  outside the administrative municipality were not specified.

**Public interpretation and reuse limits**

- Preserve the original retrieval-time reuse conditions, dead-link observation,
  catalogue identifier, checksums and attribution as historical evidence. Do
  not retroactively label the earlier artifact CC BY 4.0 on the basis of this
  later reply alone. The catalogue's CC BY 4.0 reference as reported in the
  enquiry and the institutional clarification are distinct from the original
  build-time record; no new catalogue or WFS retrieval was performed here.
- Attribute the Ayuntamiento de Madrid, identify the source and document
  modifications (including filtering and reprojection); distinguish source
  data from project-derived outputs and the project's MIT software licence.
  The reply is not a product-specific approval or municipal endorsement.
- A service envelope is not a legal administrative boundary, an exact
  footprint, or evidence of the presence or absence of extramunicipal
  features. Establish any such claim by a separate spatial comparison with
  the explicitly identified administrative boundary and CRS.
- The reply does not establish a geometry vintage, reference date, publication
  date, completeness, update cadence or positional accuracy; existing
  freshness nulls, build-time checks and interpretation ceilings remain
  unchanged. Do not equate catalogue metadata identifiers on this basis.

**The four dates.** `reference_date: null` and `published_at: null` — the layer
exposes no `editingInfo` and no `lastEditDate`, and the publisher declares no
edition, effective or reference date. The nulls are **known absence** and are
never back-filled from (1) the HTTP `Last-Modified` header or response SHA-256,
recorded under `freshness.observed_resource_state` as a description of the file
**as served**; (2) the Geoportal record's own *Fecha Creación* (2026-03-05), which
dates the **metadata record**, not the geometry; or (3) the builder's
`retrieved_at` clock. `update_frequency: NONE_DECLARED` is the publisher's
silence, which is a different fact from `DECLARED_UNDEFINED`. The interface
therefore shows **no date for the geometry at all**.

**CRS.** Source **EPSG:25830**, confirmed from four independent places (WFS
capabilities `DefaultCRS`, the response's declared CRS, the REST service metadata
`spatialReference.wkid`, the catalogue record's CRS field). Target **EPSG:4326**,
transformed explicitly with `pyproj` (`always_xy=True`) and **verified against the
publisher's own server-side reprojection**: maximum observed deviation
1.0 × 10⁻⁹ degrees over 140,507 vertices, against a 1 × 10⁻⁶ tolerance. The build
fails on a declared CRS other than 25830 and on a transform disagreement.
Coordinates are rounded to 8 decimal places (~1.1 mm): no vertex removed,
`simplification: NONE`. Geometry is validated with Shapely before and after
reprojection and rounding; nothing is repaired.

**The universe.** The service serves 765 features and is **a mixed universe, not
"765 ámbitos"** — that phrasing is prohibited. Every record is classified by its
exact official code: **724 `PLANNING_AMBITO`** (included), 34
`NORMA_ZONAL_GRADE` and 7 `NON_DEVELOPABLE_LAND_CLASS` (excluded, with every code
and reason recorded), 0 `UNCLASSIFIED_SOURCE_RECORD` — an unclassifiable code
**fails the build**. This corrects Gate L's provisional 723/18/24 split:
`US.04.10-RP` (Solana de Valdebebas) is a planning ámbito, because the estado
edition publishes a full row for it. Filtering removes 52 % of the raw vertices;
the committed artifact is 3.49 MB / 140,507 vertices.

**Identifiers.** The exact official code, never normalised. A `-RP` suffix is
never stripped: it marks a distinct Revisión Parcial ámbito, and Gate L measured
that normalising codes *reduces* exact matches.

Full contract: [Planning-ámbito evidence V1](PLANNING_AMBITO_EVIDENCE_V1.md).

## Planning-ámbito development state and available buildability (`data/planning/madrid_ambito_state.json`)

**Sources.** Two dated **CC BY 4.0** families on `datos.madrid.es`, published by
the Área de Gobierno de Urbanismo, Medio Ambiente y Movilidad, Dirección General
de Planificación Estratégica:

- **203200** *PGOUM 97. Estado de desarrollo de los ámbitos* — the four
  independent published development-phase fields, the characteristic use and the
  ámbito surface.
- **203182** *PGOUM 97. Edificabilidad remanente en ámbitos* — available
  buildability (*edificabilidad disponible*) by documented use class, in m², with
  the ámbito's published `SITUACION DEL ÁMBITO`.

**Retrieval route.** CKAN `package_show` for each dataset, resolving every XLS
resource, then reading each edition's own stated reference date from inside the
file. Legacy BIFF8 `.xls` OLE2 compound documents, read with `xlrd` 2.0.2 pinned
in `scripts/requirements-build.txt` (`openpyxl` cannot open them). Build time
only.

**One edition per family, selected by its own stated date.** The newest stated
reference date **within the current schema era** — never by resource id, resource
name, filename or catalogue position. Gate L proved the resource-id order is not
chronological (72 S1 inversions, 42 S2; `203200-15` is Enero 2026 while
`203200-16` is Enero 2025), so the "highest id" heuristic returns the *earliest*
current-era edition. The builder records what that heuristic would have chosen and
a regression test asserts it would be wrong. Selected:
`S1:2026-01:585db074c122` and `S2:2026-01:326edf48d221`.

**The schema-era boundary.** The four-phase flat S1 schema and the
split-residential flat S2 schema exist only in the three most recent editions.
The 2013–2024 editions use superseded schemas and are **not one comparable
series**; the builder refuses an out-of-era edition. Schema drift within the era
**fails the build**: the header must equal the pinned tuple exactly, in order,
with one sheet — no fuzzy matching, no index shifting, no dropped field.

**The four dates.** `reference_date: 2026-01-01` is the date **each edition states
about itself**, read from its `Estado del desarrollo a fecha` column (an Excel
serial converted with the workbook's own datemode), which the publisher's
structure document confirms is the *Fecha recogida de los datos*. `published_at:
2026-03-24` is the file's **own OLE2 root-entry creation timestamp**, a property
of the file rather than of HTTP or the catalogue (the full timestamp is kept
separately as `published_at_timestamp`). `retrieved_at` is the builder's clock.
The HTTP `Last-Modified` header is recorded but is a file-server state and is
**never** presented as a publication or reference date. `update_frequency:
SEMESTRAL` is the catalogue's machine-readable `ANNUAL_2`; `observed_cadence:
SEMESTRAL` is what the current era actually shows, with the longer observation —
annual gaps 2013–2024, semestral only from 2025 — recorded in prose beside it.
**The geometry that resolves the place is a different source that declares no date
at all**, and the two are never shown as one shared period.

**Joins.** Exact official code against the committed geometry universe,
reproducing the Gate L baseline: **S1 666/667 (99.85 %)**, **S2 230/230 (100 %)**.
The one table-only code (`APE.21.10`, Recinto Ferial) is named, not dropped; the
58 geometry-only ámbitos — the published annex's "not monitored" set, including
the historic colonias — stay in the production universe with an explicit
`NOT_PUBLISHED_IN_EDITION` state, never a zero.

**What this source does not publish.** S2 does carry `Colectiva. Nº Viviendas`
and `Unifamiliar. Nº Viviendas`, but Gate L measured them as exactly residential
buildability ÷ 100, fractional, at a match rate of 1.0 — a mechanical m²/100
proxy, not a count of dwelling units. The builder reads and counts them, records
the observation, and **excludes them by name**. Buildability ships in **m²
only** and no dwelling count is published or derivable.

**One recorded source anomaly.** The 2026-01 S2 edition publishes seven Barajas
ámbitos twice, once with `COD_DISTRITO` 20 and once with 21, naming the district
`BARAJAS` in both (Barajas is district 21), and some pairs disagree numerically.
Both rows are preserved verbatim and classified `CAUSE_UNRESOLVED`; no row is
preferred, merged or corrected, and no single figure is published for those codes.
District attribution is read from S1 only, which carries no such anomaly.

### K7 two-edition comparison

The separate K7 comparison is pinned to the source-stated references
**2025-07-01 → 2026-01-01**, selected by date plus full file fingerprint:

- S1 July: `S1:2025-07:e1ff3e0e0f63`,
  `e1ff3e0e0f63fe59dbe64d10b319026917c34d9086f395e9787b6fe3661cf49d`;
  S1 January: `S1:2026-01:585db074c122`,
  `585db074c122caec3293137e56742b5c9d77189205050aab328520a2dd1ec677`.
- S2 July: `S2:2025-07:09f6859a2541`,
  `09f6859a2541ea8c31eb3ce47464ca5fbec64d38f57a7b3b435bb65e4a5cb286`;
  S2 January: `S2:2026-01:326edf48d221`,
  `326edf48d2214e73175256777fd5083a3f656a05d0bcf0bec36b63ac6cc899e8`.

Both pairs use their current schema eras. K7 stores edition resource identity,
schema fingerprint, URL and retrieval provenance separately for each family
and date. The current K6 edition object remains unchanged and primary. S1
production reproduces **655 NO_CHANGE, 10 STATE_TRANSITION and 2 NEW_AMBITO**.
The Gate L S2 first-row result is a separately labelled audit baseline:
**220 NO_CHANGE, 9 STATE_TRANSITION, 9 ABSENT_FROM_EDITION and 1
CAUSE_UNRESOLVED**, with 54 cosmetic-only observations. Production S2 retains
all rows and reports **212 NO_CHANGE, 8 STATE_TRANSITION, 9
ABSENT_FROM_EDITION and 10 CAUSE_UNRESOLVED**. The artifact's reconciliation
enumerates each exact-code divergence, including both UZPp `-RP` examples, row
matches, unmatched rows and whether numeric buildability comparison is
permitted.

K7 numeric differences are reported as observed published differences. A
numeric result requires exact-code identity, defensible situation-row
correspondence, the same documented use class, numeric values on both dates,
and no applicable instrument event across the pair. Otherwise the value is
withheld with its reason. The detailed counts and all divergence evidence are
in the committed artifact and
[Official edition change detection V1](AMBITO_CHANGE_DETECTION_V1.md).

For absent S2 codes, K7 checks the official annex [Ámbitos del PGOUM que no son
objeto de seguimiento](https://datos.madrid.es/dataset/203200-0-desarrollo-ambitos/resource/203200-14-desarrollo-ambitos/download/203200-14-desarrollo-ambitos.pdf).
A reason is attached only when the exact published code is documented there;
otherwise the comparison keeps `ABSENT_FROM_EDITION` and marks its cause as
`CAUSE_UNRESOLVED`.

Full contract: [Planning-ámbito evidence V1](PLANNING_AMBITO_EVIDENCE_V1.md).

## Granted urban licences and the callejero NDP crosswalk (`data/planning/madrid_urban_licences.json`)

K9 (#71) ships the official **granted urban-licence** layer. Two committed,
fingerprinted artifacts, both built at build time with no runtime call to
`datos.madrid.es` or `geoportal.madrid.es`:

- `data/callejero/madrid_ndp_crosswalk.json` resolves the granted-licence NDP set
  to an official address point using the pinned **current and historical**
  Callejero Oficial (`213605-4` / `213605-1`). The join is exact
  `NDP → COD_NDP` as source text; current resolves only on a unique match;
  historical is **date-aware** by the licence grant date against
  `FECHA_DE_ALTA`/`FECHA_DE_BAJA`, publishing geometry only when exactly one
  version is active. It reproduces Gate M exactly: 11,265 / 11,498 rows (97.97%),
  11,179 current + 86 historical, 233 withheld-and-reported.
- `data/planning/madrid_urban_licences.json` is the licence product layer
  (`640505-1`, CC BY 4.0, MONTHLY): the resolved records, minimised to
  location-and-family evidence, with the three families counted **separately**.

The register is **granted-only** (`RESOLUCION = Conceder`), so there is no
approval/rejection denominator and a granted licence is never evidence of
construction. The grant date is `FECHA_FIRMA_RESOLUCION`. The three
`NIVEL_PROTECCION` absence states (empty / `Sin Catalogar` / `Sin protección`) and
`NORMA_ZONAL` missingness are preserved, never merged. Current barrios are the
callejero's official codes; historical-only barrios are polygon-derived from the
official historical coordinate, and the two provenances stay distinct.
Responsible declarations (dataset 133556) are not ingested. The deployment
validator rejects a collapsed match rate, a missing historical route, a collapsed
family, an unseen TIPO, merged protection states, a cross-family total,
approval-rate semantics or dataset 133556. Full contract:
[Granted urban licences V1](URBAN_LICENCES_V1.md); research:
[Gate M](CALLEJERO_NDP_CROSSWALK_GATE_M.md).

## Network Evidence (`data/network/manifest.json`; per-portal artifact NOT published)

Fases 1A–1C use the OSM state 2026-11-16T17:20:19Z for five Madrid barrios. The committed manifest holds identities, publication status and the SHA-256 of each local per-area artifact. These per-portal artifacts remain in git-ignored `data/network/local/`; their ODbL classification is unresolved. The source inputs also include callejero 213605 and IDB register 200215 (municipal CC BY 4.0). The OSM state date comes from the pinned Overpass attic query, not the `timestamp_osm_base` field returned by the Overpass server.

The historical OSM extracts are archived as version-specific datasets:

- [San Isidro road-network extract, 1.0.0](https://doi.org/10.5281/zenodo.24288645).
- [Four comparison-area road-network and five barrier extracts, 1.0.0](https://doi.org/10.5281/zenodo.24664797). The latter includes San Isidro's barrier extract.

Both records attribute © OpenStreetMap contributors and identify ODbL 1.0. The newer record uses Zenodo's normalized license identifier `odc-odbl`. The older record has a structured ODbL rights statement without a normalized license identifier in its public API response.

`data/network/summary_1b.json` contains aggregate statistics only (no coordinates, ids or per-record values), with OSM and municipal attribution. Its SHA-256 is pinned in `data/network/manifest.json`. The aggregate dossier carries the source DOIs and summary fingerprint. Area selection: `data/network/area_selection_1b.json`; IDB register review: `data/network/idb_source_review.json`. Archiving the OSM inputs does not settle the licensing of per-portal distances, derived graphs or dossiers with individual records.

## Base maps

The UI offers three selectable basemaps: CARTO Positron (light, default),
an Esri hybrid satellite view (World Imagery plus the World Transportation
and World Boundaries and Places reference overlays), and CARTO Dark Matter.
CARTO basemaps retain OpenStreetMap/CARTO attribution; the imagery/reference
stack retains Esri/source attribution in the Leaflet attribution control.

**PNOA aerial imagery (opt-in reference overlay).** An off-by-default switch in
*Map display* adds the Instituto Geográfico Nacional's PNOA orthophoto through
its INSPIRE WMS (`https://www.ign.es/wms-inspire/pnoa-ma`, layer
`OI.OrthoimageCoverage`, EPSG:3857, `L.tileLayer.wms`). The capabilities
document (checked 2026-11-17) declares `AccessConstraints` "CC BY 4.0 scne.es",
`Fees` "No se aplican condiciones" and CORS `*`; attribution is shown in the
Leaflet control. It is **reference cartography only**: opaque, drawn above the
basemap and below every data layer, never read by a count, indicator, Lens
result, export or the shareable URL. The coverage is a mosaic of different
acquisition dates and 0.25 m / 0.50 m resolutions, so it must not be read as the
state of the ground on any given date. Catastro's WMS is deliberately not
offered: its declared access constraints prohibit bulk downloads and tiled
requests, which `L.tileLayer.wms` is.

**Historical PNOA comparison (opt-in, 2006 | 2023).** A second off-by-default switch in *Map display* reveals two annual PNOA mosaics, `PNOA2006` (left) and `PNOA2023` (right), through the IGN historical WMS (`https://www.ign.es/wms/pnoa-historico`, EPSG:3857, `L.tileLayer.wms`, one pane each) behind a single divider on the existing Leaflet map (drag the on-map handle, or focus it and use the arrow, Page and Home/End keys; 2006-only, 50/50 and 2023-only buttons set it directly; each year reports its own loading, partial or unavailable state with a per-year retry, and a missing image is never read as "no change"). The capabilities document (checked 2026-11-17) declares `AccessConstraints` "CC BY 4.0 scne.es", `Fees` "No se aplican condiciones" and CORS `*`; that declaration is service-wide and was not verified layer by layer. The layer abstracts and the service's `infoVuelos` point query give the **flight year and resolution only** (Madrid: 0.50 m for 2006, 0.25 m for 2023), not an acquisition day, so each side is labelled as an annual mosaic and no exact date is stated. It is a visual aid, not evidence and not a Lens A/B comparison: while it is active every contemporary map pane is hidden by CSS (nothing is removed or recomputed), map clicks are swallowed, and every control that could move a Lens, selection, radius, mode, geometry or layer (search, analysis panel, geometry toolbar, non-map rail groups) is made `inert`, so no analytical state changes; the contemporary surfaces (analysis panel, geometry toolbar, search, non-map rail groups) are collapsed with CSS rather than removed, so their state returns intact on exit, and nothing they show describes 2006 or 2023; the current-PNOA overlay is paused and, with the previous map view, restored on exit. No count, indicator, export, evidence record or canonical URL reads it. Image differences include resolution, shadow, season and orthorectification effects and do not show what was built, when or why; the images are served dynamically by IGN, so what a reader sees is not reproducible from this repository. "Compare here" opens the pair on the view the reader is already looking at (inside the Madrid envelope, zoom 10 to 19; otherwise the limit is stated first and nothing moves); Madrid Río / Matadero (40.3925 N, 3.699 W) is an explicit, reversible guided example, not the default. A view can be shared as a separate link (`hv`, `hc`, `hz`, `hp`, `hd`: centre, zoom, the 2006/2023 pair, divider position; js/historical-url.js) that is distinct from the evidence link (`v=1`) and its export, and an invalid link restores nothing and says why. Whether the service returns imagery for a given view is only known once tiles load, and a missing year is reported as missing, not as no change; no other coverage claim is made.

**Urban Time Machine: independent dates per side (2026-11-25).** The comparator still opens on 2006 | 2023, but each side can now show any of **13 coverages from the same IGN service**: `AMS_1956-1957` (Vuelo Americano serie B, flights 1956–1957), `OLISTAT` (1997–1998), `SIGPAC` (1997–2003), the annual PNOA mosaics `PNOA2006`, `PNOA2009`, `PNOA2011`, `PNOA2014`, `PNOA2017`, `PNOA2020` and `PNOA2023`, and the 10 cm Madrid mosaics `pnoa10_2009`, `pnoa10_2013` and `pnoa10_2016`. A coverage is offered only if, on 2026-11-25, decoded `GetMap` images (not just HTTP 200) came back at all eight Madrid municipal test points and at Getafe. Every other layer in the service is not offered (method, matrix and HOLD/NO-GO reasons: `docs/URBAN_TIME_MACHINE_GATE0.md`; catalogue: `HIST_COVERAGES` in `js/historical-url.js`). No year between two coverages is interpolated. Interval flights are labelled with their interval, not a single date. Resolution is the service's `infoVuelos` value at Madrid; for AMS it conflicts with the layer abstract (1 m) and is shown as uncertain. PNOA10 covers the Madrid city area only. Changing a date drops that side's tiles at once and requests the new layer after a short pause. The attribution, the labels, the notice and an *Image provenance* list (product, date semantics, resolution, coverage, service layer, licence) always describe the two images on screen. The shared link carries the pair as `hp=<left>-<right>`; annual PNOA ids are their year, so every earlier `hp=2006-2023` link keeps its meaning, and an unknown or repeated date is refused, never substituted. The Comunidad de Madrid IDEM WMTS also serves historical orthophotos (1946–2025), but no open licence was found for it, so it is not used.

**Urban Time Machine Gate 2: regional exploration frame (2026-11-25).** The comparator can now be opened, navigated and shared anywhere inside a rectangular **frame around the Comunidad de Madrid**: lat 39.88–41.17, lon −4.58 to −3.05. The frame is the extent of the official boundary of the Comunidad de Madrid (IGN, INSPIRE administrative-units WFS `https://www.ign.es/wfs-inspire/unidades-administrativas`, `au:AdministrativeUnit` nationalCode `34130000000`, `AccessConstraints` "CC BY 4.0 ign.es", read 2026-11-25; exact extent lat 39.884719–41.165845, lon −4.579076 to −3.052983) rounded outward to 0.01°. It is a frame, not the boundary: its corners take in parts of bordering provinces, and no boundary geometry is shipped or drawn. The same 13 coverages were re-checked by decoding real `GetMap` images at 12 regional points (method and matrix: `docs/URBAN_TIME_MACHINE_GATE0.md`, Gate 2); the catalogue is unchanged. The frame widens only the historical-view link (`hc`, js/historical-url.js). The evidence link's Madrid envelope (`LENS_SPATIAL_BOUNDS`, lat 40.0–40.9, lon −4.2 to −3.2) and every Lens indicator, ámbito and evidence layer keep their own coverage, stay hidden while comparing, and are not computed for any regional view. Leaving the comparison returns to the Lens view the reader came from; when the comparison ended outside the Lens envelope, a note says that Lens readings do not extend to the regional view.

**Urban Time Machine Gate 3: date playback (2026-11-25).** A *Date playback* panel in the same comparator steps one side through the verified coverages while the other side stays fixed as the reference. It uses no new source and does not extend the catalogue: the frames are the same `HIST_COVERAGES` layers of the same IGN service, each with its own attribution and provenance entry. It is a sequence of discrete official observations: nothing between two dates is interpolated, morphed or faded, and the order is documented (first year, then last year, then the region-wide product before the 10 cm city one; `histSeries` in js/historical-url.js). Interval flights keep their original names (OLISTAT 1997–98 comes before SIGPAC 1997–2003 because it ends earlier; no acquisition day is assumed). By default the 10 cm city dates are left out, so the sequence stays within one family of resolutions (0.25–1 m). A reader who includes them is told that a sharper frame is a change of resolution, not a change on the ground. A frame's display time runs only while both sides show fully loaded imagery. The next date is requested invisibly (one date, current view only), and its label, attribution and provenance appear only once its tiles have loaded, so no date is ever shown over another date's image. Tiles that fail stop playback on that frame, which is named as failed. A date with no imagery in the view is shown and named as missing imagery, not as unchanged ground. Playback is never in a link, an export or an evidence record. The historical-view link now accepts zoom 9, the whole-Comunidad framing, alongside zoom 10–19; the evidence link and every Lens tool keep their own limits.

**Urban Time Machine Gate 4A: temporal manifest (2026-11-25).** The *Date playback* panel can download a JSON manifest of the current comparison: the view extent (EPSG:3857, easting/northing), image size, fixed reference, ordered sequence, per-coverage metadata, attribution, limitations and one WMS `GetMap` URL per coverage on the same IGN service. It is built in the browser and changes no state. It holds no imagery or image hashes, is not evidence, and a URL is not a claim that imagery exists there or that the service will return the same pixels later. Tile states are reported only for the images on screen at export time. Contract and verification: `docs/TEMPORAL_MANIFEST.md`.

## Licensing boundary

This repository's own MIT license (`LICENSE`) covers its original code and
documentation only. It does not relicense the third-party data or software
listed above — see the [README's License section](../README.md#license) for
the specific terms that continue to apply to Leaflet, Madrid Open Data, the
Comunidad de Madrid tourism register, the Ayuntamiento's Official Callejero,
EMT Madrid open data, CRTM open data, and HATI-Madrid
evidence (and that applied to Madrid Destino / esmadrid.com while that feed was
the accommodation source, until 2026-11-30). The tourism register of
accommodation establishments is published by the **Comunidad de Madrid** under
**CC BY**, and the address points it is placed on by the **Ayuntamiento de
Madrid** under **CC BY**; both editions are fingerprinted by sha256 in
`data/accommodation/madrid_registered_establishments.meta.json`, which is where
their attribution is retained. The canonical administrative geography is published by the Ayuntamiento
de Madrid (IDEAM) under **CC BY 4.0** and its attribution (© Ayuntamiento de
Madrid) is retained in `data/geography/madrid_admin.meta.json`. The residential
population denominator is published by the Ayuntamiento de Madrid (Subdirección
General de Estadística) under **CC BY 4.0**, with attribution retained in
`data/population/madrid_population.meta.json`. The licensed tourist-dwelling
numerator is published by the Ayuntamiento de Madrid (Agencia de Actividades)
under **CC BY 4.0**, with attribution retained in
`data/accommodation/madrid_vut_licences.meta.json`. The planning-ámbito
development state and available buildability are published by the Ayuntamiento de
Madrid (DG de Planificación Estratégica) under **CC BY 4.0**, with attribution
retained in `data/planning/madrid_ambito_state.meta.json`. The planning-ámbito
**geometry** is published by the Ayuntamiento de Madrid (DG de Planeamiento) under
the municipality's
[general reuse conditions](https://datos.madrid.es/pages/condiciones-generales-ayuntamiento-de-madrid)
as recorded at the original build, with attribution retained in
`data/planning/madrid_ambitos.meta.json`. The subsequent institutional response
R-1409 (2026-11-24) identifies CC BY 4.0 as the current Geoportal reference;
its effective date and application to the earlier artifact were not specified.
See the [institutional clarification above](#institutional-clarification-r-1409-2026-11-24).


### Madrid accommodation taxonomy (Madrid Destino era, historical)

The Madrid Destino XML taxonomy was read from the source fields documented as
`Tipo`, `Categoria` and `SubCategoria`. In the production feed these may
appear as `<item name="...">` entries inside `<extradata>`.

For filtering, the app uses **Categoria** as the accommodation family (for
example `Hoteles`, `Hostales`, `Apartahoteles`, `Pensiones`,
`Albergues`, `Residencias universitarias` or `Camping`). The generic
`Tipo` value such as `Alojamientos` is preserved as source metadata, while
`SubCategoria` is preserved for the source classification such as star/key
level. Unknown source categories remain explicitly `Other / unclassified`;
they are never inferred from the business name.
