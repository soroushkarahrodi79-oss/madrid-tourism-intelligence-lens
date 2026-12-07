# Core map layers restoration — #290

**What this is:** the source-by-source verdict behind the restoration of the
Lens's basic cartographic layers, and the evidence contract of the accommodation
layer that replaced the dead Madrid Destino catalogue.

- **Diagnosis run:** 6 December 2026, against the live public sources, from this
  repository.
- **Base:** `main` @ `b2b2e02`, after v1.0.0 (frozen) and PRs #287/#288.
- **Scope:** the `stay`, `info` and `rail` layers. No indicator, no ratio, no
  ranking and no score is created anywhere in this work.

Nothing here reopens v1.0.0, its tag, its ZIP or its DOI, and nothing here
touches HATI, Urban What-If, restricted exports or scheduled jobs.

---

## How a layer was judged

A status code is not evidence that a source works. Every verdict below was
reached by reading the bytes the publisher actually served, and by separating
four failures that look identical from the application:

| Failure class | What it means | How it was told apart |
|---|---|---|
| **Source** | The publisher no longer serves the data | Final URL after redirects, content type, byte length, and a count of the records in the body |
| **Transformation** | The data arrives but the builder narrows or mangles it | Rebuild locally and compare the builder's own output against the source's record count |
| **Publication** | The artefact is built but the layer never reaches it | Read `data/runtime_poi.json` and `status.<layer>` directly |
| **Rendering** | The layer reaches the browser but nothing is drawn | Count the map's own layer objects, not DOM marker icons: dense layers are canvas circle markers and never produce `.leaflet-marker-icon` |

That last line matters for anyone repeating this work: at zoom 16 and above the
accommodation and BiciMAD layers draw 1,027 and 683 canvas markers while
`document.querySelectorAll(".leaflet-marker-icon").length` reads 1. Counting
DOM icons would have reported a working layer as empty.

---

## Verdicts

### 1. Accommodation — `datos.madrid.es` 300032 · **NO-GO, source failure**

The catalogue entry is alive and still advertises the feed as **DAILY**, with
`metadata_modified` of 27 November 2026. The data is gone.

All **seven** language resources behave identically (6 December 2026):

| Resource | HTTP | Redirects | Final URL | Content type | Bytes | `<latitude>` nodes |
|---|---|---|---|---|---|---|
| `alojamientos_v1_es.xml` | 200 | 1 | `https://www.madridcitytourism.com/` | `text/html` | 932,599 | 0 |
| `_en`, `_fr`, `_de`, `_pt`, `_ru` | 200 | 1 | same | `text/html` | 932,599 | 0 |
| `_it` | 200 | 1 | same | `text/html` | 932,529 | 0 |

The CKAN proxy route (`/egob/catalogo/300032-0-turismo-alojamientos.xml`) answers
**404**. A checker that trusts the status code reports this feed as available.

**There is no migrated equivalent to repoint to**, so the layer was rebuilt from
other official sources rather than left unavailable. See *The accommodation
layer* below.

### 2. Tourist information — `datos.madrid.es` 201105 + 206577 · **GO, declared union**

201105 (*Puntos de información turística*) has collapsed to **1 record**, below
its guardrail floor of 4, which is why the layer was abstaining. 206577
(*Oficinas de turismo*) is alive with **16** coordinate-bearing records under
CC BY, and contains 201105's single record under the same catalogue id 178759,
so deduplication on the record id is exact and loses nothing.

The layer is now the **declared, deduplicated union** of the two catalogues.
Each record carries the catalogue it came from and the operator that catalogue
names, because some offices are run by other administrations: the layer is not
municipal-only and never says it is. One catalogue failing still fails the
layer, as before. Delivered in **PR #293**.

### 3. Metro and Cercanías — CRTM · **GO, transformation failure, not source**

The source was never the problem. The extraction rectangle the builder sent to
the CRTM feature services covered roughly **11%** of the municipality, so the
deployed layer held 138 Metro + 10 Cercanías = **148** stations.

Querying the municipal bounding box and clipping to the official municipal
polygon (`data/geography/madrid_admin.geojson`, INE 28079) returns **242 Metro +
39 Cercanías = 281** inside the municipality, which reproduces exactly the
candidate counts an earlier audit reached from a different geometry — two
independent routes to the same numbers.

The published layer holds **339** stations: everything the municipal rectangle
returns, *not* clipped to the polygon. Clipping the published layer was
considered and rejected: a layer narrower than its own query rectangle would let
a Lens placed just outside the municipal boundary read a fabricated zero. The
municipal subset is recorded as descriptive evidence only. Delivered in
**PR #292**, which raises the extraction contract to 2.0.0 and records the
superseded 1.0.0 rectangle with its reason.

An extraction rectangle remains a **query boundary, never coverage evidence**:
`is_coverage_evidence: false`, `completeness: "NOT_VERIFIED"`.

#### The two networks, represented independently

Metro and Cercanias are two networks, two operators and two CRTM feature
services, and the published layer carries both. The interface now lets a reader
represent and count **one network without the other**, from a control beside the
rail toggle that carries each network's own count read from the published layer
(`Metro de Madrid · 281`, `Cercanias Renfe · 58`).

Verified against the deployed layer: 281 + 58 = **339** drawn, which is the whole
published layer and nothing added. At Sol with a 900 m Lens the Mobility card
reads 56 combined, 55 with Metro alone and 39 with Cercanias alone, each one the
rail recount inside the circle plus the 38 BiciMAD stations that never move.

Three rules hold the representation honest:

- The two networks are **never summed into a new figure**. Mobility is the
  published metric it always was (rail + BiciMAD); the control only narrows
  which rail stations are in the layer being read.
- A station that declares **no network** is in the combined view and in neither
  network's count. It is never assigned to one.
- A network with **no station** in a deployment is offered as a disabled option
  showing its zero, and the control stands down entirely when fewer than two
  networks are present: an absent network is a fact about the published layer,
  and hiding it would make that fact unreadable.

Changing the represented network is an **evidence-configuration change**, not a
geography change: it enters `spatialEvidenceKey()` and therefore invalidates a
captured Spatial Sensitivity baseline, exactly as the accommodation category
does. No Lens centre or radius is touched.

The network a reading was taken over travels with the reading, under its own
`rm` parameter, so a reader can reproduce the **same rail universe** a figure
was computed over: in a shared link, in a saved session file, in the exported
bundle's `state_url`, and named in the comparison's own provenance line beside
the Mobility figure. A link that names a network this deployment does not
publish — unknown, or published with no station — is a **stated partial
restore** with its reason, and the layer stays on the combined view: silently
widening it back to both networks would hand the reader a different universe
under the same address. A link written before the control existed carries no
`rm` and restores exactly, inventing nothing.

### 4. BiciMAD GeoJSON — `datos.madrid.es` 208327 · **NO-GO, already optimal**

Every ZIP, KML, CSV and GeoJSON resource catalogued under 208327 answers **404**.
EMT publishes only the CSV the application already reads, which yields **683**
valid stations from 685 rows (one invalid coordinate, one blank row), with the
exclusions recorded in the artefact. There is nothing to gain here and the layer
was left alone.

---

## The accommodation layer

### Why the regional register, and what was kept out of it

The Comunidad de Madrid tourism register (`datos.comunidad.madrid`, CC BY,
`metadata_modified` 30 November 2026) holds **5,881** rows whose `localidad` is
exactly `Madrid`. It is authoritative about *which* establishments are
registered and publishes an address but **no coordinate**.

Two universes were excluded **before** matching, not filtered afterwards:

| Universe | Rows | Why it is out |
|---|---|---|
| `VIVIENDAS DE USO TU` (VUT) | 4,307 | A different universe and a different unit. The municipality publishes its own licensed-VUT layer with official point geometry (dataset 300694). Summing granted municipal licences with regional register entries would be a total across incompatible universes. |
| `CASA HUESPEDES` | 387 | Rooms let inside a private dwelling. Publishing those addresses as map points would publish private homes. |

That leaves **1,187** non-residential establishments: hotels, hostales,
pensiones, apartamentos turísticos, hosterías, hoteles-apartamento and one
campsite.

### How a coordinate was obtained, and when it was refused

Every coordinate in the layer is an **official municipal address point** from
the Official Madrid Callejero (`datos.madrid.es` 213605, CC BY). The committed
crosswalk pins the exact callejero file by sha256
(`dc063f60…`, 34,644,651 bytes, 214,303 rows — the same edition the committed
NDP crosswalk uses).

Matching runs in declared tiers, each counted in the artefact's own metadata:

| Tier | Rule | Admitted |
|---|---|---|
| `portal/name_as_published` | Closed street-type table; key `(VIA_CLASE, VIA_PAR + VIA_NOMBRE, NUMERO)`; `TIPO_NDP = PORTAL`; unique; postcode equal | 939 |
| `portal/name_without_particle` | The same, with the particle dropped from the street name, accepted only when unique municipality-wide | 41 |
| `portal/…/clustered` | Several official points, agreeing on the postcode and within 30 m of each other; the first is taken and the spread recorded | 26 |
| `facade/name_as_published` | `TIPO_NDP = FRENTE FACHADA`, used only when no portal carries the address | 21 |
| | **Total** | **1,027 of 1,187 (86.5%)** |

The particle tier exists because the two publishers genuinely disagree: the
register writes *de la Chinchilla* where the municipality writes *DE
CHINCHILLA*, and *de Carretas* where the municipality writes *DE LAS CARRETAS*.
The name proper is the same name.

**160 establishments were refused**, each with its exact residual state:

| State | Count | What it means |
|---|---|---|
| `NO_OFFICIAL_ADDRESS_POINT` | 62 | The municipality has no such address. *Calle Puenteareas 4* is not a street the callejero knows. |
| `NO_PLAIN_STREET_NUMBER` | 32 | `S/N`, `8-10`, `3,500`, *Calle 25 (Mercamadrid)*: not interpolated |
| `POSTCODE_DISAGREES` | 32 | The official point's postcode is not the register's |
| `REGISTER_STATES_NO_POSTCODE` | 22 | The key may be unique, but nothing corroborates it |
| `OFFICIAL_POINTS_MORE_THAN_30_M_APART` | 12 | Different places, not one doorway: never averaged |

There is **no fuzzy or phonetic matching, no street or barrio centroid, no
number interpolation and no third-party geocoder** anywhere in the chain. A
refused record is published in the crosswalk with its state and no geometry, and
never reaches the map.

### What the layer is, and what it is not

- One record = **one registered establishment**. Not beds, rooms, places or
  capacity: a 300-room hotel and a 4-room pension each count as one.
- Not occupancy, price, demand or revenue.
- Not evidence that an establishment is **open on any given day**: the register
  publishes no operating status. This is a dated register inventory.
- Not the **accommodation stock of Madrid**: two universes are excluded by
  design and 160 of the remaining 1,187 are absent. A count inside a Lens is
  *registered establishments placed on an official address point*, with 86.5% of
  the candidate register visible.
- Not a municipal register: the authority is the **Comunidad de Madrid**. The
  municipality's authority here is over the **address**, not the establishment.
- **265 of the 1,027 establishments share a coordinate with another**, across
  103 shared address points and 865 distinct ones, because several
  establishments really do share a doorway: *Gran Vía 44* holds nine registered
  hostales and pensiones on different floors of one building. Two markers at one
  point are two establishments, not a duplicate record.
- It must **never be summed** with the licensed-VUT layer, nor with the dead
  Madrid Destino catalogue, whose universe was different again.

### How it is built and published

```
Comunidad de Madrid register  ─┐
                               ├─ scripts/build_accommodation_establishments.py
Official Madrid Callejero     ─┘        (network; run by a person, reviewed in a PR)
                                   │
                                   ▼
          data/accommodation/madrid_registered_establishments.json  (committed, fingerprinted)
          data/accommodation/madrid_registered_establishments.meta.json
                                   │
                                   ▼
          scripts/fill_stays_from_official_register.py   (deploy time, OFFLINE)
                                   │
                                   ▼
                        data/runtime_poi.json  ·  status.stay.composition
```

The deploy step makes **no network request** for this layer. It neither
downloads 34 MB of callejero on every build nor depends on either portal being
up, and the published data can only change through a reviewable diff. The
browser's own fallback reads the same committed file, so it can never show a
different accommodation universe from the artefact — and never an
OpenStreetMap-derived one, which the previous Overpass fallback could.

The artefact states its own coverage limit in `status.stay.composition`:
candidates, published, unresolved, match rate, the tier breakdown and the
residual states. A reader does not have to infer it.

### Verified on the map

Counts read from the application's own Lens card, each one reproduced by an
independent geometric recount over the published artefact:

| Area | 500 m | 900 m | 2,000 m |
|---|---|---|---|
| Sol | 295 | 518 | 695 |
| Gran Vía | 248 | 515 | 698 |
| Chamartín | 1 | 6 | 48 |
| Ciudad Lineal | 1 | 6 | 22 |
| Villaverde | 0 | 0 | 8 |
| Barajas | 0 | 10 | 19 |

The zeros at Villaverde and Barajas are **real zeros**, not withheld values and
not unavailability: the layer is present and no registered establishment falls
inside those circles.

The same six areas were read again with a **custom polygon** as the active
geometry — a 1 km square (4 vertices, 0.998 km2) drawn through the application's
own polygon tool, not a circle — because a polygon reading takes a different
path through the code: exact point-in-polygon membership instead of a radius
test. Every reading reproduces an independent point-in-polygon recount over the
published artefact exactly:

| Area | Lens card | Independent recount |
|---|---|---|
| Sol | 346 | 346 |
| Gran Via | 295 | 295 |
| Chamartin | 6 | 6 |
| Ciudad Lineal | 2 | 2 |
| Villaverde | 2 | 2 |
| Barajas | 17 | 17 |

Under a polygon the panel keeps saying which sections are **published per
official area and not clipped to the polygon** (the administrative-area
register, planning ambitos, the granted-licence register, hospitality context
and radius sensitivity). The accommodation count is clipped, because it is a
point membership and not a published areal figure.

---

## Reproducing a figure: the identity of the accommodation edition

A saved session carries the spatial-comparison transcript, and restoring it
checks the current evidence against that transcript. The check is only as
honest as the identity each source states about itself, and the accommodation
layer is read two ways: from the published deployment artefact, which is
identified by the artefact's own generation time, and — where no artefact
published it — live from the committed crosswalk in this repository.

For that live read the identity is the crosswalk's **declared contract version
plus a fingerprint of its contents**, for example `1.0.0+fp025e03b62e385d`:

- It is **not the moment the page fetched the file.** The crosswalk ships with
  the deployment and does not change between two page loads, so stamping the
  browser's clock made two readings of the same immutable file compare as two
  different source versions, and a reader could not reproduce a figure from a
  saved session. That was the defect; it is fixed.
- It is **not the contract version alone.** The contract names the shape of the
  file, not its edition: two editions can both declare `1.0.0` and still differ
  record by record. Verified in a browser before the fingerprint existed — a
  session saved against one edition and restored against a second edition whose
  only change lay outside both polygons was reported as *the same evidence*.
  With the fingerprint, the same edition still restores as equal and the second
  edition is reported as differing.
- It claims **no retrieval date**, because this page's clock is not when the
  project retrieved the register. The register retrieval and the callejero
  edition live in the crosswalk's metadata file, which the browser does not
  fetch; the published artefact states them, and the accommodation card shows
  them as dates distinct from the deployment date.

Third-party sources that really are queried live keep stamping their retrieval
time: there a second read genuinely is a second retrieval.

The fingerprint is a **non-cryptographic content identifier**. It is not a
SHA-256 and not an authenticity guarantee: it answers "are these two reads of the
same edition?" and nothing else. It is unkeyed and cheap to forge, so anyone who
rewrites the file and recomputes it defeats it, and it proves nothing about
authorship or integrity against a deliberate edit. The deployment's own
SHA-256 artefact checksums, verified at build time, are the integrity mechanism.

Regressions: `tests/data.test.mjs` (edition identity, stability across two
reads of the same file, and that only a live read states it) and the session
round-trip in `browser-tests/polygon-analysis.browser.mjs`.

---

## When a publisher cannot be reached: controlled degradation per source

On 7 December 2026 the restored layers were built correctly and still did not
reach production. Three deployments in a row were refused, each with one error:

```
[runtime-poi] bike unavailable: fetch failed
ERROR: BiciMAD stations: build reported the layer as unavailable
       (builder reported: fetch failed), and this layer blocks deployment
refusing to publish a degraded deployment. GitHub Pages keeps the previous good deployment.
```

`datos.emtmadrid.es` was unreachable (connection timeout) while
`datos.madrid.es` answered normally. One unreachable third party was keeping
four valid official layers — registered accommodation, tourist information,
Metro and Cercanías — invisible in production. That is the gate of this issue,
*an unavailable source must not hide another valid source*, failing at the
publication step instead of inside a panel.

**What changed.** Two kinds of failure are now distinguished, and only the first
may degrade a deployment:

| | | |
|---|---|---|
| **External transport failure** | The publisher could not be reached: timeout, connection failure or reset, DNS failure, or a transient HTTP unavailability status (408, 425, 429, 5xx). | May degrade, if the registry authorises it for that source. |
| **Integrity failure** | The publisher answered and what it served is unusable: a 401/403/404, an empty response, a malformed CSV, inconsistent or duplicate ids, coordinates outside the declared scope, a count under the structural guardrail. | Always blocks. |

The classification is made in `scripts/build_runtime_poi.mjs`, at the only place
that sees the error, and is carried on the status record as
`degradation_reason: "external_transport_failure"` with a named
`degradation_class`. It is a **closed list**, not any caught exception: an error
the builder does not recognise is not a transport failure, so a new failure mode
blocks until someone adds it deliberately. An empty response is raised as a
plain error precisely so that it cannot be classified as transport.

`scripts/validate_deployment.mjs` tolerates the state only when all of this
holds: the registry authorises it for that source, the builder named a class
from the validator's own closed list, and the layer really is empty and declares
itself empty. Every other gate — authority, coordinates, ids, taxonomy, the
collapse guardrail — is untouched and still blocks. The validator is never
disabled and `continue-on-error` is not used anywhere.

**BiciMAD keeps `blocks_deployment: true`.** It loses only the power to withhold
the other layers, and only for a classified transport failure
(`unavailable_under_external_transport_failure_is_allowed` in
`data/source_registry.json`, with its rationale beside it). No other source has
that allowance.

**What the reader sees during an outage.** The layer is published as
*unavailable*, which the app renders as "No data" — the source state, distinct
from "Withheld" (a geographic truncation) and from a genuine observed zero. No
record is invented and no older sample is substituted. The combined Mobility
metric needs both BiciMAD and rail, so it abstains. Metro and Cercanías stay
published and independently filterable. The deployment manifest records why the
layer is missing, so nobody reading it has to guess whether a missing layer means
"nothing in the territory" or "we could not reach the publisher".

**The last valid BiciMAD snapshot as dated historical reference: evaluated, not
built.** There is no compatible mechanism. `data/snapshot_poi.json` carries only
museums and tourist information; it has never held a BiciMAD sample, because
exact station coordinates could not be verified against the official dataset.
Publishing an older station set during an outage would also be the one thing the
gate forbids — older data presented as current. Building a dated-historical
route is therefore out of scope here and is not attempted.

Regressions: `tests/external_transport_degradation.test.mjs` runs the real
builder offline against a timeout, a DNS failure, a 503, a 403, a corrupt CSV
and a healthy response; `tests/deployment_validation.test.mjs` covers the five
scenarios A–E (reachable, unreachable, corrupt, under floor, recovered);
`browser-tests/mobility-extraction.browser.mjs` covers what the reader sees.
Recovery needs no code change: the next build that reaches EMT publishes the
layer again.

---

## Still open

**The licensed-VUT layer (`datos.madrid.es` 300694) is ready and not yet
published.** The municipality publishes it as a point shapefile in ETRS89 / UTM
zone 30N (`VIVIENDAS_USO_TURISTICO.zip`, 72,962 bytes, 4 November 2026, CC BY
4.0). Verified on 6 December 2026: **1,031 points, every one carrying geometry,
every one inside the official municipal polygon, 1,031 unique `EXPEDIENTE`
values, every record `DECRETO_LU = "Conceder"`, every record with an address,
across all 21 districts** (with four spelling variants of district names, an
observation and not a defect). It needs no geocoding at all.

If it is published it goes in as its **own layer with its own toggle**, never
merged into the `stay` metric: granted municipal activity licences and regional
register entries are different universes with different units, and the two must
not share a total.

**It is not published here, and the decision is not a technical one.** This
repository already carries licensed VUT as a *panel figure for the whole
official barrio*, under a contract that is tested on every push
(`tests/licensed_vut_context.test.mjs`), and one of its clauses forbids the
indicator reaching the map at all:

> licensed VUT introduces no choropleth or map layer. The indicator is a panel
> figure. Nothing paints it onto the map.

The stated reason is a choropleth's normalisation, class breaks and visual
salience, which a point layer would not import. But two things are true at once
and only the owner can weigh them:

- The municipality **publishes the point geometry itself**, openly and under
  CC BY 4.0, so a point layer would disclose nothing the publisher does not.
- Each point is a **dwelling**, and 1,031 of them drawn individually is a map of
  licensed homes. That is a representation and privacy decision, not a data
  decision, and the existing contract currently says no.

So the layer is built-ready and withheld: the evidence above is verified and the
geometry needs no geocoding, but publishing it would mean lifting a declared,
tested prohibition, which is the owner's call and not this work's.

### Individual VUT publication: HOLD (owner's decision, 7 December 2026)

The owner reviewed the built-ready layer and **held** the publication of the
1,031 individual points. The decision, recorded here as the operative one:

- The **current per-barrio VUT contract stands unchanged.** Licensed VUT
  activity continues to be read as the aggregated, separately qualified figure
  it is read as today.
- **No residential address is added to the accommodation layer.** The register
  crosswalk already excludes `CASA HUESPEDES` (387 records in Madrid) for the
  same reason, and `VIVIENDAS DE USO TU` (4,307) as a different universe. The
  1,031 municipal licence points are dwellings; publishing them individually
  would publish private homes as map points, whatever their licence status.
- The 300694 verification above is kept as evidence of what the source
  contains, not as a plan to draw it. Nothing in this repository publishes those
  points, and nothing sums them with the `stay` metric.

A **future evaluation of an aggregated representation and its privacy
conditions** is registered as work of its own in **#296**, independent of
closing #290: it
is not a prerequisite for this restoration and must not be bundled into it. The
question it has to answer is whether any aggregation of licensed-dwelling
locations (barrio counts already published, or a coarser grid) adds evidence the
per-barrio figure does not already carry, and under what re-identification
threshold — not how to draw 1,031 dwellings.
