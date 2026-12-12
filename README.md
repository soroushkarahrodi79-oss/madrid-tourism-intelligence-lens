<div align="center">

# Madrid Urban Evidence Lens

**A place-first, source-disciplined map for reading what official sources document about urban development in Madrid — and what that evidence does *not* let you conclude.**

[![Live demo](https://img.shields.io/badge/live_demo-open_the_lens-2ea0d8?style=for-the-badge)](https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/)
&nbsp;
[![Claims & limits](https://img.shields.io/badge/read_first-claims_%26_limits-555?style=for-the-badge)](docs/CLAIMS_AND_LIMITATIONS.md)

![Static site](https://img.shields.io/badge/static_site-no_build_step-1f6feb)
![Vanilla JS](https://img.shields.io/badge/vanilla_JS-Leaflet-199900)
![Official open data](https://img.shields.io/badge/data-official_open_data-b30000)
![EN / ES](https://img.shields.io/badge/language-EN_%7C_ES-6f42c1)
![License](https://img.shields.io/badge/code-MIT-lightgrey)

<br>

<img src="docs/screenshots/place-desktop.jpg" alt="Madrid Urban Evidence Lens, Place mode: a draggable Lens circle over central Madrid, with the containing barrio, registered residents, licensed VUT, registered unemployment and planning-ámbito context in the side panel" width="920">

<sub>Place mode · a draggable Lens circle over central Madrid, read against the official barrio it sits in.</sub>

</div>

## At a glance

| | |
|---|---|
| **Starts from** | a place and a question about it, not from a dataset |
| **Answers** | which official area this is · what official sources document there · how it compares with another place · which source backs each statement and what it **cannot** be used to claim |
| **Built for** | residents and local stakeholders as primary readers, and planners, researchers or assessors who verify the **same** evidence |
| **Evidence** | official Madrid, INE, EMT and CRTM open data, each documented with provenance, licence and an interpretation ceiling |
| **Also** | place search, a guided tour, system / light / dark appearance, adjustable text size and an English / Español switch |
| **Runs as** | a static browser app — vanilla JS in `js/`, Leaflet vendored, no framework, no build |

> **Why trust it.** Figures are shown with their source, unit and date wherever the publisher provides them; unavailable data reads `N/A`, never a silent zero; and nothing is scored, ranked or presented as the thing it only approximates. The spatial-scope and source-freshness contract (K2, #64, closed on 6 October 2026) defines **scope and freshness** in code (`js/evidence-scope.js`), and the evidence drawer shows each source's **interpretation ceiling** verbatim. Making those three properties uniform across all evidence objects is still the next architecture step, not a guarantee: today the ceiling is documented per source, and coverage across all views has not been re-audited.

## Three ways to read the same evidence

<table>
<tr>
<td width="33%" valign="top">

**◎ Place**

What the evidence says about *this* place: the official barrio, registered residents, licensed VUT, registered unemployment as socioeconomic context, the containing planning ámbito and the four Lens-circle figures.

</td>
<td width="33%" valign="top">

**⇄ Compare**

Lens A against Lens B, or two planning ámbitos: Comparison Bridge, Decision Insight, spatial-window sensitivity. Observed differences only — no score, no ranking.

</td>
<td width="33%" valign="top">

**▦ City**

Municipality-wide hotel demand and domestic-origin context from INE. Independent of the Lens: moving it changes nothing here.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/place-desktop.jpg" alt="Place mode"></td>
<td><img src="docs/screenshots/compare-desktop.jpg" alt="Compare mode: Lens A and Lens B side by side with the Decision Insight panel"></td>
<td><img src="docs/screenshots/city-desktop.jpg" alt="City mode: monthly hotel demand for the municipality of Madrid"></td>
</tr>
</table>

A mode changes how existing evidence is read; it never flies the camera, switches a layer or moves a Lens.

## Quick start

If you downloaded the v1.0.0 scientific ZIP or a GitHub source archive,
follow the [archive instructions](docs/RELEASE_V1_0_0_PROPOSAL.md#4-reproducibilidad)
to recover the inputs needed to boot the viewer. The scientific ZIP includes
the pinned input hashes. Screenshots and extended documentation are in
[the GitHub repository](https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens).

No build step, no dependencies. Any static file server works:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Optional tests: unit tests use the Node built-in runner (`node --test tests/<name>.test.mjs`); browser tests need `npm install` first, then `npm run test:browser`.

## Documentation map

| Read this | For |
|---|---|
| [`docs/STATUS.md`](docs/STATUS.md) | **one page: what is public, what is local only, what is decided and what is pending** |
| [`docs/DATA_RELIABILITY_V1.md`](docs/DATA_RELIABILITY_V1.md) | audited source availability, refresh safety, known gaps and operating procedure |
| [`docs/PRODUCT_SEMANTICS.md`](docs/PRODUCT_SEMANTICS.md) | the vocabulary that keeps the citizen and analyst readings honest |
| [`docs/CLAIMS_AND_LIMITATIONS.md`](docs/CLAIMS_AND_LIMITATIONS.md) | what the project does and does not claim |
| [`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md) | every dataset's source, licence and vintage |
| [`docs/NETWORK_EVIDENCE_V1.md`](docs/NETWORK_EVIDENCE_V1.md) | Network Evidence Level 1 method, scope and limits |
| [`docs/NETWORK_REACH_V1.md`](docs/NETWORK_REACH_V1.md) | Network Reach (Level 2B): walking reach from a point in San Isidro, method, licences and limits |
| [`docs/GATE_K_URBAN_DECISION_WORKSPACE.md`](docs/GATE_K_URBAN_DECISION_WORKSPACE.md) | current scope, product boundary and next direction |
| [`docs/INFORMATION_ARCHITECTURE_V2.md`](docs/INFORMATION_ARCHITECTURE_V2.md) | Place / Compare / City, scope-and-freshness rail, evidence drawer |
| [`docs/EVIDENCE_EXPORT.md`](docs/EVIDENCE_EXPORT.md) | shareable URLs and the five-file export bundle |

Network Evidence Level 1 preserves its historical OSM inputs in two version-specific Zenodo datasets: [San Isidro road network](https://doi.org/10.5281/zenodo.24288645) and [four comparison-area road networks plus five barrier extracts](https://doi.org/10.5281/zenodo.24664797). Two network views are public (state on 30 November 2026, see [`docs/STATUS.md`](docs/STATUS.md)):

- **Network Evidence** (aggregate, five neighbourhoods): counts only, activated in #245. Per-portal results are not published and are not part of the Zenodo deposits.
- **Network Reach** (San Isidro only): walking reach from a point the user picks, activated in #251 and deployed on 30 November 2026. The browser reads two separate files from [`data/network/reach/`](data/network/reach/): a walking graph derived only from OpenStreetMap, distributed under **ODbL 1.0**, and 38 municipal sports-facility points under **CC BY 4.0**. The per-point dossier export is **disabled** in the public view because its licence status is unresolved.

The sections below are the full reference. The two longest are collapsed; expand what you need.

---

## See Lens in action

[![Lens Compare view: Lens A at 900 m and Lens B at 500 m, with the mobility comparison withheld because the window sizes differ.](docs/showcase/lens-cover.webp)](docs/showcase.md)

- **Place:** search an official barrio and read its registered residents and licensed VUT units, each with its scope and reference date. Barrio figures are never presented as Lens-circle figures.
- **Compare:** place two Lens windows side by side. Densities are compared where that is valid; the mobility comparison above is withheld because the window sizes differ.
- **Evidence:** ask a question the evidence cannot support and Lens refuses it, then open Evidence & limits for the source, dates and interpretation ceiling.

[See the full evidence demonstration, with screenshots, limits and capture provenance →](docs/showcase.md)

## 1. What question does it answer?

It starts from a place and a question about it, not from a dataset. For a point
on the map it is built to answer, in plain terms:

- *Which official area am I looking at, and who lives there?*
- *What do official sources document about this place?*
- *How does this place compare with another, at a spatial window I control?*
- *Which source supports each statement, and what can it **not** be used to claim?*

The reading is designed for two audiences over the **same** evidence: a Madrid
resident or local stakeholder as the primary reader, and a planner, researcher
or assessor who verifies it. A citizen reading may omit detail; it never makes a
different claim. The vocabulary that keeps those two readings honest is defined
in [`docs/PRODUCT_SEMANTICS.md`](docs/PRODUCT_SEMANTICS.md).

## 2. What is shipped today, and what is the authorized next direction?

**Currently shipped** is the tourism-and-context evidence the sections below
describe in full: a draggable spatial lens over central Madrid that recalculates
local counts of museums, tourist information, accommodation and mobility nodes;
optional observed pedestrian-counter activity and bounded HATI thermal research;
the whole-barrio Area Profile, licensed-VUT and city hotel-demand context; and
the comparison, halo and sensitivity machinery. None of that changes with this
reframing.

**The authorized next direction**, set by
[Gate K](docs/GATE_K_URBAN_DECISION_WORKSPACE.md), is to make urban-development
evidence the organising frame, with tourism **retained as one documented
domain** rather than the headline. That is a change of emphasis and vocabulary,
not of data in itself. K6 (#68) reads the current official edition for the
planning ámbito that contains a Lens centre, and K7 (#69) adds a two-edition
comparison for the named 2025-07 and 2026-01 publications. K9 (#71) adds the
opt-in granted urban-licence layer — an administrative address-point register
read inside the Lens by licence family and grant date, where a grant is **not**
construction. See
[Planning-ámbito evidence V1](docs/PLANNING_AMBITO_EVIDENCE_V1.md) and
[Official edition change detection V1](docs/AMBITO_CHANGE_DETECTION_V1.md). The spatial lens itself
solves a real problem the next direction keeps: static maps force you to look at
a whole city at once, or at one predefined zone, while the lens lets you ask a
**local, comparative** question — "what is represented within this exact spatial
window, given the evidence currently loaded?" — and move it around the map,
including comparing two places at once.

## 3. What can the user explore?

<details>
<summary><b>Show the full list of interactions and evidence surfaces</b></summary>

- Move **Lens A** (always on) by dragging it or clicking the map.
- Enable **Lens B** to compare two locations side by side.
- Read the **Radial Halo V3** quantitative perimeter bars around each circle:
  Tourism POIs at 12, Hotels & stays at 2, Mobility nodes at 6, and mean HATI
  UTCI at 9 o'clock. Each bar points outward and **prints its own raw value**, and for the three count
  metrics its length is that lens's **density** (count per km²) relative to a fixed
  Madrid reference, so the map shows which lens is denser — comparably even when
  the two lenses have different radii, in single-lens and Compare mode.
  Bar lengths compare **within a metric only, never across metrics**. The panel
  Focusing a metric highlights that same slot on both lenses and its comparison
  row. The panel stays authoritative for exact values, provenance and interpretation; Pedestrian
  activity is panel-only. See
  [`docs/radial-halo-v3.md`](docs/radial-halo-v3.md).
- Use the **Comparison Bridge** in the Lens A ↔ Lens B panel: focus (hover /
  keyboard) or lock (click / Enter) one of the four canonical metrics — from a
  halo mark or from the metric name in the table — to read Lens A, Lens B and the
  observed **B − A** in one place, with both radii shown. Unequal windows compare
  by **represented-record density** or are explicitly **withheld** (e.g. mobility
  under different window sizes); zero, N/A and OFF stay distinct and never become
  a delta. It is a focused reading, not a score or ranking. See
  [`docs/COMPARISON_BRIDGE_V1.md`](docs/COMPARISON_BRIDGE_V1.md).
- Check **spatial sensitivity** of that reading: freeze the current comparison as
  a **baseline window**, then change the Lens radii to make the live
  configuration a **scenario window**. Each canonical metric reports whether its
  relationship stayed the same, changed **B − A** direction, changed comparison
  **basis** (raw counts → represented-record density, where the numeric change is
  withheld because the two are not comparable), became **withheld** (mobility
  under different window sizes) or became available. Changing a radius changes
  which geography each Lens includes — it is **not** a forecast and not a causal
  effect, and there is no score or ranking. Moving a Lens centre or changing the
  evidence configuration invalidates the baseline rather than posing as radius
  sensitivity. See
  [`docs/SPATIAL_WINDOW_SENSITIVITY_V1.md`](docs/SPATIAL_WINDOW_SENSITIVITY_V1.md).
- Adjust one active-Lens **radius** (100 m – 5 km); Lens A and Lens B keep
  independent radii, and both are shown in Compare mode. Lens B copies A's
  current radius on its first enable in a session and remembers its own radius
  after later disable/re-enable cycles.
- Compare equal-radius POI and stay windows with eligible raw represented-count
  deltas. For unequal radii, retain both raw counts and compare represented
  records/km² only when both full circles fit inside Madrid's official
  municipality polygon and source states are compatible. The single active
  radius slider never changes the inactive Lens.
- Read the panel in one of three **modes** (the control at the top of the panel):
  **Place** (what the evidence says about this place: the barrio the Lens sits in, the four
  Lens-circle figures, and a Detail disclosure), **Compare** (Lens A against Lens B: the
  Comparison Bridge, Decision Insight, Spatial Window Sensitivity and the comparison table) and
  **City** (municipality-wide hotel demand and domestic-origin context). A mode changes how
  existing evidence is read; it never flies the camera, switches a layer or moves a Lens.
  Entering Compare enables Lens B and leaving it follows the previous cleanup.
- Compare two official **planning ámbitos** in Compare mode (same surfaces, a second scope): the
  four published phases read as same/different with no direction, available buildability and
  surface read as a B − A m² difference, cross-scope (ámbito vs Lens circle) and cross-edition
  pairs are refused or withheld with a stated reason, and radius sensitivity is replaced by an
  explicit edition sensitivity because an ámbito's geometry is fixed. See
  [Ámbito Comparison V1](docs/AMBITO_COMPARISON_V1.md).
- Check, at any width, what the evidence on screen describes and how old it is: the always-visible
  **scope and freshness rail** names the scope (glyph and label) and the oldest contributing
  reference date, or says the date is not published. The **Evidence & limits** drawer shows, for
  any value, its source, authority, scope, unit, the five date and state fields and the
  interpretation ceiling verbatim, in a citizen or an analyst reading.
- **Share and export a reading.** From the **Evidence & limits** drawer, copy a versioned,
  human-inspectable URL that reproduces the exact reading on another device (or states precisely
  what it could not restore), and export a five-file bundle — displayed values, official geometry
  (EPSG:4326), contributing sources with their freshness and licences, a plain-text README, and the
  shareable URL — for QGIS, GeoLibre or a spreadsheet. The export is a transcript of what is on
  screen, never a recomputation. See [Evidence export](docs/EVIDENCE_EXPORT.md).
- Switch the document language (English / Español) with one control; the shell, rail, drawer,
  comparison reading, hospitality and domestic-origin surfaces follow it.
- Toggle each operational data layer on/off.
- Opt into **observed pedestrian activity** from Madrid's permanent counters;
  the lens reports the mean published hourly count for counters inside the
  lens, explicitly labelled as pedestrian rather than tourist activity.
- Optionally show the official **Principal parks** context layer; it is map context only and never enters lens metrics.
- Opt into **Hospitality & Commercial Context** as one administrative
  barrio selector over the 131 official barrios, and switch among the five
  exact Gate F indicators. Only the hospitality membership share shades the
  polygons (five quantile classes with a class legend); the other four stay on
  HOLD ([docs/HOSPITALITY_CHOROPLETH_HOLD.md](docs/HOSPITALITY_CHOROPLETH_HOLD.md));
  values are read in the administrative context card. It remains separate from the Lens circle and A/B compare.
- Opt into the bounded HATI research-evidence layer, then switch its modelled time-of-day (12:00 / 15:00 / 18:00).
- Filter the accommodation layer by accommodation type, as the Comunidad de
  Madrid tourism register itself categorises each establishment.
- Read descriptive counts, category mix, and the 5 nearest features inside
  the active lens.
- Read the **Area Profile**: the official barrio and district containing the
  active lens's centre, and that barrio's registered residents with their
  Padrón reference date. The barrio is a different geometry from the circle,
  and the interface keeps the two apart — the resident figure describes the
  whole barrio, never the part of it the circle covers.
- Read the **licensed VUT context** for that same whole barrio: the licensed
  tourist-dwelling **units** the Ayuntamiento's Agencia de Actividades
  documents there, the **granted activity licences** they come from, and a
  descriptive **per 1,000 registered residents** figure shown only alongside
  both raw counts. These are licences **granted**, not dwellings in operation,
  and the figure is descriptive administrative supply context — never a
  pressure, saturation or capacity reading, and never ranked or scored.
- Read the **Destination Context**: how hotel demand in the **whole city** is
  changing month by month — hotel travellers and overnight stays for the latest
  published month, their residence composition, a **same-month-previous-year**
  comparison and a 24-month trend. This surface is deliberately **independent of
  the Lens**: it describes the municipality of Madrid, and moving either Lens
  cannot change a single figure on it. Hotel demand is **not** total tourism
  demand.
- Read **Domestic origins** within that same Destination Context: published
  origin municipalities for residents travelling to Madrid municipality from
  another Spanish province in a selected source month. Same-province travel is
  outside the source universe; within it, INE publishes only crossings above 30
  tourists, so an absent origin is **not zero** and the list is not a complete
  domestic-tourism distribution. It is also independent of the Lens.
- Read the **planning ámbito** that contains the active Lens centre: its official
  denomination and **exact official code** (labelled a planning ámbito - not the
  barrio, not the district, not the Lens circle), the **four independent published
  development-phase values** verbatim, the characteristic use, the published
  surface, and the **available buildability** by use class in **m² edificable**,
  each figure carrying its unit, its whole-ámbito scope and the edition's
  reference date next to it. `No Necesita` keeps its own label and the note that
  the publisher never defines it; `PGOUM-85`/`PGOUM-97` stay verbatim as
  plan-of-origin markers. There is no overall stage, no percentage and no
  progress. A point outside every ámbito says so explicitly. A secondary
  **Official edition comparison** names the 2025-07 and 2026-01 reference dates
  and compares only their published tabular evidence. The PLACE detail also lists
  **which** ámbitos the Lens circle touches - membership only, with no share of
  their quantities. See [Planning-ámbito evidence V1](docs/PLANNING_AMBITO_EVIDENCE_V1.md)
  and [Official edition change detection V1](docs/AMBITO_CHANGE_DETECTION_V1.md).

- Opt into the **granted urban-licence** layer (off by default, under
  *Administrative register* in the layer rail): the official register of urban
  licences the Ayuntamiento has **granted**, placed at their official address
  point and read inside the active Lens by **licence family** — building /
  urbanistic, activity and temporary activity, counted separately and **never
  summed into one total** — and a bounded **grant-date window** you set. Each
  point opens a popup with its family, grant date, official licence type and
  address-point provenance. A granted licence is an administrative step, **not**
  evidence that work started or anything was built, and because the register is
  granted-only there is no approval, rejection or refusal rate. The mapped points
  are the resolved subset (97.97%) of a known register; the unresolved rows are
  reported, never dropped or approximated. See
  [Granted urban licences V1](docs/URBAN_LICENCES_V1.md).

- Optionally overlay the full lattice of **district** or **barrio** outlines;
  the containing barrio is always outlined, the lattice defaults to off.

</details>

## 4. Which datasets are used?

<details>
<summary><b>Show every dataset, source and licence note</b></summary>

- **Museums** and **tourist information** — Madrid Open Data
- **Accommodation** — [Comunidad de Madrid tourism register](https://datos.comunidad.madrid/dataset/alojamientos_turisticos)
  (an administrative register of establishments, not capacity), placed on
  [Official Callejero](https://datos.madrid.es/dataset/213605-0-callejero-oficial-madrid)
  address points by the committed crosswalk
  `data/accommodation/madrid_registered_establishments.json`; the layer carries
  the register's own type categories. The published layer is the georeferenced
  subset of the register: 1,027 of 1,187 candidate establishments.
  Until 2026-11-30 the accommodation source was the Madrid Destino /
  esmadrid.com promotion catalogue; that feed is withdrawn and is history, not a
  current source
- **BiciMAD** — EMT Madrid open data
- **Metro & Cercanías stations** — CRTM open data (M4 and M5 station layers)
- **Permanent pedestrian counters** — Madrid Open Data, observed activity evidence
- **Principal municipal parks and gardens** — Madrid Open Data, context only
- **HATI-Madrid outdoor UTCI samples** — a bounded research evidence layer (see below)
- **Administrative geography** (21 districts, 131 barrios) — Ayuntamiento de
  Madrid / IDEAM, the canonical join target for administrative context
- **Registered residents per barrio** — Ayuntamiento de Madrid, Subdirección
  General de Estadística (Padrón Municipal), reference date 1 January 2026
- **Hospitality & Commercial Context** — Ayuntamiento de Madrid, *Censo de
  Locales*, pinned Locales and Actividades snapshots for September 2026. The
  production sidecar contains only municipality/district/barrio aggregates for
  the four Gate F production candidates and the one conditional per-resident
  candidate. These are administratively documented premises, not verified
  operating businesses; the conditional indicator keeps the separate 1 January
  2026 Padrón date visible and is not a tourism-pressure measure. Full contract:
  [`docs/HOSPITALITY_COMMERCIAL_METHOD_GATE.md`](docs/HOSPITALITY_COMMERCIAL_METHOD_GATE.md).
- **Licensed tourist-dwelling (VUT) activity licences per barrio** —
  Ayuntamiento de Madrid, Agencia de Actividades (dataset 300694). A committed
  administrative snapshot of **granted** licences: 1,025 licences covering
  1,483 tourist-dwelling units across the 131 barrios. The source declares no
  reference date, so the interface reports the resource file's observed state
  (September 2026) and never calls it a reference date
- **Official planning ámbitos** (724 polygons with their exact official codes) —
  Ayuntamiento de Madrid, DG de Planeamiento, through the Geoportal-catalogued
  planning WFS, with attribution under the municipality's general reuse conditions
  recorded at build time. The later institutional response R-1409 (2026-11-24)
  identifies CC BY 4.0 as the current Geoportal reference; its effective date
  and applicability to the earlier artifact remain unspecified. See
  [provenance](docs/DATA_PROVENANCE.md#institutional-clarification-r-1409-2026-11-24). Geometry and identifier only: no quantity is taken from it, and
  the publisher declares no date for it
- **Published ámbito development state and available buildability** —
  Ayuntamiento de Madrid, DG de Planificación Estratégica, datasets *PGOUM 97.
  Estado de desarrollo de los ámbitos* and *PGOUM 97. Edificabilidad remanente en
  ámbitos* (CC BY 4.0). K6 reads each current edition by its source-stated date.
  K7 compares only the named 2025-07 and 2026-01 editions within their current
  schema eras. The row-preserving method and reconciliation are documented in
  [Official edition change detection V1](docs/AMBITO_CHANGE_DETECTION_V1.md).
  No dwelling count or overall stage is derived
- **Granted urban licences** (11,498 pinned rows, 11,265 resolved to an official
  address point) — Ayuntamiento de Madrid granted-licence register (CC BY 4.0),
  resolved through the current + historical Callejero Oficial by an exact,
  date-aware NDP crosswalk (97.97% coverage, reproducing Gate M). Granted-only, so
  no approval/rejection rate; a grant is **not** construction; the three families
  are counted separately with no cross-family total. See
  [Granted urban licences V1](docs/URBAN_LICENCES_V1.md) and
  [Gate M](docs/CALLEJERO_NDP_CROSSWALK_GATE_M.md)
- **Monthly hotel demand for the city of Madrid** — Instituto Nacional de
  Estadística, *Encuesta de Ocupación Hotelera* (statistical operation 238), read
  through INE's Tempus3 API. A committed statistical snapshot: 104 contiguous
  months, **2018-01 to 2026-08**, of travellers and overnight stays with their
  residence split. The source unit is the official **punto turístico** `Madrid`,
  which INE defines as a municipality and publishes under municipality code
  **28079** — the same code as the canonical geography

On GitHub Pages, operational POI layers are **deployment-snapshot first** so
the map renders immediately and does not wait on cross-origin APIs. The latest
successful public-source snapshot is generated during the Pages build. A small
curated repository sample is the final packaged fallback where a deployment
source is unavailable. Direct live requests are only attempted when no packaged
data exists. No coordinates are invented. See
[`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md).

</details>

## 5. What is HATI's role?

[HATI-Madrid](https://github.com/soroushkarahrodi79-oss/heat-adaptive-tourism-madrid)
is a separate, independent research repository studying heat exposure at 28
tourism-relevant assets in central Madrid. This project **reads** 14 of its
outdoor assets' UTCI values (one modelled pilot day, three times of day) in a
read-only, provenance-labelled way — it never modifies HATI, never
extrapolates its values beyond the sampled points, and never carries forward
HATI's own feasibility/recommendation labels. Full extraction details,
including the exact source commit, are in
[`data/hati_provenance.json`](data/hati_provenance.json).

## 6. What does the project NOT claim?

It does not establish tourist pressure, overtourism, carrying capacity,
tourist behaviour, tourist-specific footfall, safety outcomes, tourism quality,
economic impact, causal heat effects, real-time conditions, city-wide HATI
coverage, or a complete inventory of Madrid green space. The hotel-demand series
is **not** total tourism demand, **not** all accommodation and **not** a count of
unique visitors, and nothing explains **why** a figure moved. Full list in
[`docs/CLAIMS_AND_LIMITATIONS.md`](docs/CLAIMS_AND_LIMITATIONS.md).

The Radial Halo V3 makes the Lens itself a compact quantitative display. Its
screen-space bars attach just outside, but do not enlarge, the analytical Lens
boundary, and follow it through pan, zoom, radius and Compare-mode changes. The
printed number is always the **raw count** inside the Lens (`12`, `1,284`, or
`31.6°C` for UTCI). For the three count metrics the **bar length is a density** —
`clamp((rawCount / circleAreaKm2(radius)) / referenceDensity, 0..1)` — against a
deterministic Madrid reference density (the p95 of per-feature local density in a
fixed 900 m window); UTCI's bar is the mean's position in a model-derived Celsius
band and is never area-normalized. Encoding density (not a raw count) keeps
**unequal A/B radii comparable**: a bigger window no longer buys a longer bar, and
counts that scale with area give equal bars. The **same reference density drives
Lens A and Lens B**, and the identical rule applies in single-lens, equal-radius
and unequal-radius modes. Bar lengths are comparable **within a metric only, never
across metrics**. The circle boundary is quieter than the bars; A and B differ by
hue **and** structure (B's fill is dashed). Densities above the reference saturate
the bar while the raw number keeps its real magnitude. Exact values stay
panel-authoritative; the scale is not a Madrid benchmark, percentage, score, or
ranking. Unavailable data reads `N/A`, off reads `OFF`, both distinct from a
genuine observed `0`. Full contract:
[`docs/radial-halo-v3.md`](docs/radial-halo-v3.md).

## 7. How do I run it locally?

No build step, no dependencies. Any static file server works:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## 8. How do I deploy it?

A GitHub Actions workflow (`.github/workflows/deploy-pages.yml`) deploys the
static site to GitHub Pages on every push to `main`. **GitHub Pages must
first be enabled in the repository settings** (Settings → Pages → Source:
GitHub Actions) — this is an admin action the repository owner needs to take
once; it is not done automatically by this PR.

The CARTO basemap key is injected at deploy time from the repository secret
`CARTO_BASEMAP_KEY`; the key is not committed to git. Because this is a
browser-side static app, the deployed key is still visible to visitors, so
restrict it in the CARTO Basemaps dashboard to the GitHub Pages host
`soroushkarahrodi79-oss.github.io`.

A local checkout (or fork, or PR preview) has no CARTO key, so it renders OpenStreetMap tiles
instead of CARTO Positron/Dark Matter; the base-map selector says so, logs one console
warning, and exposes `data-effective-provider` on `#basemapSelect`. Account for this when
measuring marker contrast, which depends on the basemap.

## 9. What is the evidence status?

- Museums, tourist information, BiciMAD, Metro/Cercanías and accommodation: live public data
  where the browser can reach it; otherwise a labelled deployment snapshot
  generated during the latest GitHub Pages build. The small curated sample is
  only the last-resort fallback.
- Observed pedestrian activity: **off by default** and explicitly opt-in. It is
  a deployment snapshot aggregated from Madrid's latest published permanent
  pedestrian-counter CSV (2024 published period); it is not real-time and is
  not tourism-specific. No interpolation is performed between counters.
- HATI thermal layer: **off by default** and explicitly opt-in. When enabled,
  it shows locked, model-derived evidence from a single historical pilot day.
  Lenses with zero HATI samples inside them show **"No evidence"**, never a
  fabricated value.
- Destination Context (monthly hotel demand): a **committed statistical
  snapshot** verified at the deployment gate. Each observation carries the
  publisher's own **definitive/provisional** status, and months the publisher
  withheld stay withheld — shown as unavailable, never as zero, and never
  interpolated across. The browser never calls the publisher's API at runtime.
  This surface fails **independently**: if it is unavailable, the Area Profile,
  the Lens metrics, licensed VUT and HATI are untouched.
- Administrative geography, registered residents and licensed VUT: **committed
  artifacts**, not rebuilt when the site deploys, each verified at the
  deployment gate. Each keeps its own period or state and they are never shown
  as one: the geography publishes only a dataset version, the residents a real
  1 January 2026 reference date, and the licensed-VUT source **no reference date
  at all** — for which the interface reports the resource file's observed state
  rather than inventing one. The hotel-demand series is the only temporal
  evidence, and it owns its own period: there is still **no global time
  control**, and no other surface became time-aware.

## 10. Decision utility

Gate G formalizes what the current product can and cannot support as a management aid. Today Lens can support three bounded descriptive questions: same-radius local comparison, whole-barrio administrative context, and municipality-wide hotel-demand monitoring. It cannot rank barrios, measure tourism pressure, infer causality, allocate citywide demand to local areas, or recommend investment/restriction/promotion from the current evidence.

See [Gate G — Decision utility and next evidence increment](docs/DECISION_UTILITY_GATE_G.md).

## 11. What is next?

> Current state and pending decisions are kept in [`docs/STATUS.md`](docs/STATUS.md). The text below records the product direction set by Gate K in October 2026; it is history, not the current plan.

**Gate K has closed and set the next product direction.** Gates H, I and J are closed and
shipped (Destination Origin Context, the spatial comparison contract and the independent-radius
contract). [Gate K — Madrid Urban Decision Workspace](docs/GATE_K_URBAN_DECISION_WORKSPACE.md)
decided the product boundary: this becomes an **urban development evidence lens** for Madrid,
with tourism retained as one documented domain rather than the organising frame. The first
authorized production increment is an **ámbito evidence layer at ámbito scope** — official
geometry, the four published development phases (Planeamiento / Gestión / Urbanización /
Edificación) and remaining buildability in m² by use class — and it is gated behind
**Gate L (official urban-planning source contract)** plus the spatial-scope and source-freshness
contracts that precede it. K6 and K7 ship the bounded tabular evidence and
two-edition comparison, and add no geometry history; K9 (#71) ships the opt-in
**granted urban-licence** address-point layer, read inside the Lens by licence
family and grant date (granted ≠ built; see
[Granted urban licences V1](docs/URBAN_LICENCES_V1.md)). The panel's reading architecture
(PLACE / COMPARE / CITY modes, the scope-and-freshness rail and the evidence drawer) is described
in [Information architecture V2](docs/INFORMATION_ARCHITECTURE_V2.md); it reorganizes existing
evidence and does not add planning evidence.

- Continue hardening reproducible AOI snapshots for operational POI layers and verify exact BiciMAD coordinates against the official EMT Madrid source before any BiciMAD fallback is reintroduced.
- Add automated visual regression checks for the map UI.
- Decide, explicitly and separately, whether the **accommodation layer** can
  ever carry a per-resident measure. It still cannot: Gate A ruled NO-GO on the
  withdrawn Madrid Destino catalogue, and the register-based layer that replaced
  it publishes a known-incomplete subset (1,027 of 1,187 candidates), which is
  its own reason to withhold a ratio. The licensed-VUT figure that does exist
  uses a different, separately qualified administrative source. An
  accommodation-per-resident ratio remains deliberately absent.
- Decide, as its own design and methodology question, whether the licensed-VUT
  figure should ever be mapped. It is deliberately a panel figure today: a
  choropleth would import normalisation choices, class breaks, legends and
  ranking implications that need their own explicit decision.
- Extend the temporal axis beyond hotels, only where a source can preserve the
  same discipline. The Destination Context now answers "how is hotel demand
  changing", which is deliberately narrower than "how is tourism changing";
  closing that gap needs the tourist-apartment survey, the INE experimental VUT
  series or an origin/destination source, each with its own gate.

## 12. Project structure

```
index.html            entry point
css/app.css            styling
js/lens.js             pure lens geometry + POI statistics (tested)
js/radial-halo.js      pure Radial Halo V3 model: within-metric references, bar magnitudes, glyph specs (tested)
js/evidence.js          pure HATI evidence statistics (tested)
js/evidence-scope.js    pure scope & freshness contract: analytical scopes, five-field freshness (tested)
js/modes.js             pure PLACE / COMPARE / CITY mode state and transition plans (tested)
js/scope-rail.js        pure scope-and-freshness rail model, evidence-drawer records, citizen/analyst projections (tested)
js/shell-copy.js        ES/EN dictionaries for the shell, rail and drawer (tested)
js/legacy-copy.js       product-copy catalogue (ES) for surfaces built before the shared i18n layer (tested)
js/geography.js         pure administrative containment / point-in-polygon (tested)
js/area-profile.js      pure Area Profile model: place, residents, licensed VUT, states (tested)
js/destination-context.js  pure citywide hotel-demand model: period, YoY, trend, states (tested)
js/domestic-origin-context.js pure municipality-level domestic-origin model (tested)
js/extraction-bounds.js  CRTM rail extraction rectangle (single definition) + pure whole-circle Lens eligibility for the combined Mobility count (tested)
js/data.js              deployment-snapshot-first + bounded live fallback loading
js/app.js               Leaflet map + UI wiring
data/                   HATI evidence extract + POI snapshot + provenance
scripts/                source builders (geography, population, VUT, destination) + deployment validator
docs/                   methodology, data provenance, claims & limitations
tests/                  Node built-in test runner, no framework
```

## 13. License

The MIT license in [LICENSE](LICENSE) covers **this repository's original
code and documentation only**. It does not relicense any third-party data or
software this project reads or bundles:

- **Leaflet** (vendored in `assets/leaflet/`) keeps its own upstream license
  — see `assets/leaflet/LICENSE`.
- **OpenStreetMap-derived references** cited in HATI's own asset records remain
  subject to the [ODbL](https://opendatacommons.org/licenses/odbl/) and its
  attribution requirement.
- **Network Reach walking graph** (`data/network/reach/network/`) is a
  database derived only from OpenStreetMap and is distributed under the
  [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (contents: DbCL 1.0),
  with its own `LICENSE.md`, not under MIT. The sports-facility points beside it
  (`data/network/reach/municipal/`) are City of Madrid data under CC BY 4.0. The
  two files are kept separate; this is a design choice, not a certified legal
  reading (see [NETWORK_REACH_V1.md §7](docs/NETWORK_REACH_V1.md)).
- **Madrid Open Data** (museums, tourist information, administrative geography,
  registered residents, licensed VUT activity licences, Official Callejero
  address points), **Comunidad de Madrid** (tourist-accommodation register),
  **EMT Madrid open data** (BiciMAD),
  **CRTM open data** (Metro/Cercanías), and **Instituto Nacional de Estadística**
  (Encuesta de Ocupación Hotelera — monthly hotel demand)
  remain subject to the reuse terms published by their respective portals —
  see [datos.madrid.es](https://datos.madrid.es/),
  [datos.comunidad.madrid](https://datos.comunidad.madrid/),
  [datos.emtmadrid.es](https://datos.emtmadrid.es/), and
  [datos.crtm.es](https://datos.crtm.es/) directly; this project
  does not restate or assume a specific license text for them.
- **HATI-Madrid evidence** (`data/hati_assets.json`, `data/hati_provenance.json`)
  remains subject to the source repository's own terms and governance
  (`RELEASE_LOCKED` / `RESEARCH_FROZEN` layers) — see
  [DATA_PROVENANCE.md](docs/DATA_PROVENANCE.md).
