# Changelog

All notable changes to this repository, from the first public release onwards.

Format: loosely [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning intent:
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) for the public web application and
its data contracts.

**What "released" means here.** A merge into `main` deploys to GitHub Pages automatically
(`.github/workflows/deploy-pages.yml`), so merging is publishing. A git tag is a separate,
manual act that marks a citable state; it does not deploy anything. The two must not be
confused: the entries below carry the merge date, which is the date the change reached the
public site — unless a deployment failed, which is recorded where it happened.

**Honest limits of this file.** Entries dated 30 November 2026 onwards were reconstructed PR
by PR against the GitHub API and `main`. Everything merged between v0.1.0 (25 September 2026)
and that date is **not** itemised here: no changelog was kept at the time and
reconstructing them after the fact would be guesswork. For that period the record is the git
history and the gate documents in `docs/`. The "Public surface" section below states what is
public today, which is the question a reader of a changelog usually has.

---

## [Unreleased] — proposed as v1.0.0

v1.0.0 is an unpublished candidate. Core Indicator Coverage & Recovery V1
is verified on Pages. Publication awaits the owner's authorisation.
[Proposal and publication checklist](docs/RELEASE_V1_0_0_PROPOSAL.md).

### Public surface verified on 5 December 2026

Place, Compare and City present urban development, tourism and mobility
evidence with source provenance and interpretation limits. Spatial Comparison
V2 covers circles, drawn polygons and mixed pairs. Network Evidence reports
aggregates for five neighbourhoods. Network Reach and its A/B interface cover
San Isidro. The PNOA Time Machine is a visual comparison of IGN orthophotos.
Data Reliability V1 and Professional GIS UX V1 are public. The `info` and
`stay` layers show abstentions. Urban What-If and restricted network exports
remain outside the published scope.

[Release scope, notes and archive procedure](docs/RELEASE_V1_0_0_PROPOSAL.md)

### Fixed: planning-ámbito multi-part geometry

- The WFS GeoJSON output encoded detached parts of 36 ámbitos as holes outside
  their shell, so points inside them resolved to no ámbito. The builder now reads
  GML, compares topology across routes and fails on invalid geometry.
- Coordinate precision moved from 7 to 8 decimals: rounding had made four valid
  polygons self-intersect.
- Building-licence co-location counts were rebuilt: 25 more granted licences fall
  inside an ámbito (19 in ámbitos with a published state).

### Changed in Core Indicator Coverage & Recovery V1 (#287)

- Place shows separate museum and BiciMAD records when their combined reading
  is unavailable or withheld. HATI labels the modelled date, time and samples.
  [Coverage and source audit](docs/CORE_INDICATOR_COVERAGE_V1.md)

### Added

- Evidence Registry shape `AMBITO_BUILDING_LICENCES`: for one exact ámbito code, the two
  integers of the existing Gate A1 co-location artifact (#184), with explicit zero and
  abstention rules. Reads the committed artifact only; the artifact, its builder and the
  public interface are unchanged, and the question explorer does not expose the shape.
  `js/evidence-registry.js` · #267
- Indicator framework V1: unit of analysis per barrio, normalisation per 1,000 residents,
  VUT concentration guard (units per licence ≥ 3) and a minimum mass of 5 units.
  Documentation only, no change to code, data or interface.
  `docs/INDICATOR_FRAMEWORK_V1.md` · #262, 1 December 2026
- Scheduled source refresh: a workflow that opens a draft pull request with validated source
  updates, plus a failure report written to the run log. The repository variable
  `REFRESH_SOURCES_ENABLED` is still unset, so the cron is inert and only manual runs happen.
  `docs/SOURCE_REFRESH_V1.md` · #258 and #259, 30 November 2026
- Snap sensitivity band for Network Reach: the reach distance is reported as an interval over
  the candidate street segments within the snap radius, instead of a single number that moved
  by 48 m when the origin moved by 0.1 m. Engine untouched.
  #256, 30 November 2026
- Network Reach 2B activated in public, as the minimum publication option: ODbL graph and
  CC BY facilities in separate files, per-point export disabled.
  #251, 30 November 2026
- Dynamic Network Compare core: pure A/B comparison over Network Reach, no interface.
  #250, 30 November 2026
- Network Evidence V1 aggregate view activated in public.
  #245, 30 November 2026

### Changed

- Madrid Destino withdrew the published route to its accommodation XML feed, so the
  accommodation layer now shows an explicit abstention instead of being replaced by the
  packaged six-record sample, and a declared absence no longer blocks publication of the whole
  site. Every corruption gate on the layer is unchanged: wrong data still refuses to publish.
  #265, 1 December 2026
- The pedestrian-count layer now distinguishes a local copy from a refusal by the publisher,
  and the resulting notice is visible in the deployment instead of being silent.
  #260, 1 December 2026
- Network Reach attribution is localised and no longer overlaps the map on phone widths; the
  duplicated "© OpenStreetMap" is gone.
  #253, 30 November 2026
- README, `docs/STATUS.md` and the OSMF LWG consultation draft brought back in line with what
  is actually public after #245 and #251.
  #252, 30 November 2026

### Fixed

- Dynamic Network Compare exercised against the real San Isidro graph, with the duplicated
  segment cut removed.
  #255, 30 November 2026

### Known issues

- The accommodation layer has no data and no substitute. Madrid Destino migrated its tourism
  portal on 30 November 2026: `www.esmadrid.com` redirects every request to
  `www.madridcitytourism.com`, which serves HTML, and the datos.madrid.es catalogue entry only
  links that dead file. The layer abstains until the publisher restores a route or publishes a
  new one, which nobody has asked them for yet.
- Deployment to GitHub Pages failed on every run between 30 November 2026, 23:45 UTC and the
  merge of #265, so the public site served the state of `8dacd3e` for sixteen and a half hours
  while five merges sat in `main` unpublished. Resolved: run 46689414895 published `870dc1a` on
  1 December 2026 at 16:19 UTC. The lesson stands — check the deployment run, not the merge.
- The cron of the scheduled source refresh is inert, so the monthly and bimonthly sources keep
  ageing without warning until the owner sets `REFRESH_SOURCES_ENABLED`.
- The OSMF Licensing Working Group consultation about distributing the graph is drafted and
  unsent, while the graph is already distributed.
- No post-publication verification that the files served in production match `SHA256SUMS`.

---

## [0.1.0] — 2026-09-25

First public release, then named Madrid Tourism Intelligence Lens, tagged at `9d67f2c`
(pull request #1). Release notes:
<https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/releases/tag/v0.1.0>

### Added

- Draggable spatial Lens A, optional Lens B for local comparison, adjustable analysis radius.
- Museums, tourist-information and accommodation layers; BiciMAD mobility layer when the
  official source answered.
- Bounded HATI-Madrid UTCI evidence at 12:00, 15:00 and 18:00, with explicit
  MODEL-DERIVED / NO EVIDENCE thermal states and explicit live / SNAPSHOT SAMPLE / UNAVAILABLE
  data states.
- Evidence-aware Lens A versus Lens B comparisons, provenance and claims/limitations
  documentation, reproducible HATI extraction, GitHub Pages deployment, automated Node tests.

[Unreleased]: https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/compare/v0.1.0...main
[0.1.0]: https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/releases/tag/v0.1.0
