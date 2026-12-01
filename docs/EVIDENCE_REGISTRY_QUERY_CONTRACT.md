# Evidence Registry Query Contract (K13, #75)

**Status: implemented as a pure, deterministic query layer. Design and contract
only — the product contains no AI assistant.**

This document specifies the query layer added in `js/evidence-registry.js`. The
layer answers a **closed set of registered question shapes** from the evidence the
product already ships, returns **provenance alongside every result**, and
**abstains** — as a first-class, correct outcome — whenever the evidence does not
support the claim.

It is the architectural precondition Gate K §15 requires to exist **first**, so
that any future assistant has nothing left to invent. It is useful on its own: the
evidence drawer and the export bundle both read through it.

> **There is no AI assistant in this product.** No LLM, no model call, no API key,
> no network request, no prompt, no embedding, no vector store, no conversational
> surface, and no natural-language generation of any kind. `classifyIntent` is a
> deterministic keyword-and-pattern matcher and nothing more. If a language model
> is ever placed at that one seam, it may return a **registered shape name and
> nothing else**; every subsequent step stays deterministic, and the layer below
> is unchanged.

---

## 1. The evidence object contract

Every factual answer is a frozen evidence object with exactly these **mandatory**
fields; a missing one is a contract violation, never defaulted:

```
{ value, scope, unit, sourceId, freshness{ 5 fields }, ceiling, derivation }
```

One further field, `applied`, is **optional and shape-specific** — the resolved
inputs that produced the value. It is specified at the end of this section; the
seven fields above are unchanged whether it is present or not.

| Field | Meaning |
|---|---|
| `value` | The deterministic model's own result (a number, a frozen record, a membership list). The layer does **not** recompute it. |
| `scope` | One analytical scope id from the closed enum in `js/evidence-scope.js`. |
| `unit` | The unit / copy key of the value (never blank). |
| `sourceId` | The source identity the value traces to (never blank); every public resolver authenticates it against the registry. |
| `freshness` | The five-field freshness record — `reference_date`, `published_at`, `retrieved_at`, `update_frequency`, `source_state` — preserving explicit nulls. |
| `ceiling` | The verbatim interpretation ceiling of the source, never softened. |
| `derivation` | `SOURCE_FACT`, or a **named deterministic transformation**. |

`makeEvidence(fields)` is the structural constructor of a factual answer. It
validates every field and returns a deep-frozen object, or throws. It refuses a
blank `sourceId`, but it has no registry input and does not by itself authenticate
an identity or date. Public query results go through `evidenceFromSource` and
`sourceProvenance`, which require the source identity and freshness to come from
the supplied committed registry. A directly constructed object is therefore not
equivalent to an authenticated public-query result.

### `derivation` — source fact vs named transformation (gate §15.3)

| `derivation` | Applied by |
|---|---|
| `SOURCE_FACT` | One value the publisher published, carried through unchanged (ámbito phases and buildability). |
| `POINT_IN_POLYGON` | Which official ámbito contains a point. |
| `CIRCLE_INTERSECT_POLYGON` | Which ámbitos a Lens circle touches — **membership only**, no quantity. |
| `IN_CIRCLE_FILTER` | A count of located records inside a Lens circle, by family and grant-date window. |
| `REGISTRY_LOOKUP` | The provenance of a registered source. |
| `EDITION_DIFF` | An edition-to-edition classification of one ámbito's published state. |
| `SAME_SCOPE_COMPARISON` | A same-scope comparison of two evidence objects (never cross-scope). |
| `AREA_PROFILE_ASSEMBLY` | Point-in-polygon barrio membership assembled with the registered barrio population (and optional licence context). The contained population value remains a publisher fact; the profile object is not. |
| `DESTINATION_CONTEXT_ASSEMBLY` | Published municipal hotel observations assembled with deterministic year-on-year differences, residence shares, trend range and display projections. The observations remain publisher facts; the view model is not. |

A derived value **always names its transformation**; the distinction survives into
the answer.

### `applied` — the resolved inputs (optional, #179 Phase 0)

`derivation` **names** a transformation. It does not **specify** it: the name
`IN_CIRCLE_FILTER` does not say which circle, which radius, which families or
which dates produced the number. Those inputs lived only in the view layer and the
canonical URL (`js/evidence-url.js`), so no reader outside the running application
could recompute a figure.

`applied` closes that gap. It is the **one optional field** of the evidence object
and it is **shape-specific**: a map of named resolved inputs sufficient to
re-derive the value from the committed artifact and the published model alone —
with no application state, no URL and no other field of the evidence object.

```
applied: { …resolved inputs…, derivation, artifact }    // re-derives from ONE file
applied: { …resolved inputs…, derivation, artifacts }   // …from an ORDERED set
```

A record names the file(s) to re-derive from in exactly **one** of those two ways,
never both and never neither; `makeEvidence` rejects either mistake.

- `artifact` is a single declared repository path, for a value that re-derives from
  one committed artifact.
- `artifacts` is an **ordered** list of `{ sourceId, artifact, reader? }`, for a value
  assembled from several, in the order the derivation consumed them.

The two are mutually exclusive on purpose. A single `artifact` on a multi-source
reading would present one input as the whole basis — the precise mistake this field
exists to prevent — so the structure itself tells a verifier which kind of
re-derivation it is looking at.

Three rules govern it.

1. **Effective, never requested.** Where a model substitutes a default or clamps a
   parameter, `applied` records **what the model used**. `LICENCES_IN_LENS` reads
   its window and families back off the model's own result
   (`js/urban-licences.js` → `view().window`, `view().familiesShown`), because the
   model clamps a requested grant-date window to the register extent, substitutes a
   documented default when none was requested, and resolves an absent family filter
   to the full family set. An `applied` that recorded the *request* would describe a
   derivation that does not reproduce the value — the exact failure the field
   exists to prevent. A clamped window additionally carries `clamped: true`.
2. **Composed by the layer, not the resolver.** `evidenceFromSource` adds
   `derivation` and the artifact record itself, so neither can drift: `derivation` is
   the same name that goes on the evidence object, and every path is the registry's
   own declared path for its source. A resolver supplies only the inputs it used and,
   for an assembled value, the **ids** of the contributing sources — each one's path
   is resolved **through** the registry here, exactly as the reading's own source is,
   so a resolver can no more name a file for a contributor than it can for itself. A
   contributor id the registry does not know abstains with
   `OUTSIDE_SOURCE_UNIVERSE`, and a list that omits the reading's own `sourceId`
   throws, since it would describe an assembly that excludes the basis the evidence
   object claims.
3. **Omitted rather than guessed.** A shape that does not yet declare its inputs
   has **no** `applied` key — never a null, never a partial record. Absence means
   "this shape does not declare its derivation inputs yet", which is honest; a
   present-but-inferred record would not be. An **abstention never** carries
   `applied`: there is no derivation to record.

#### Which shapes declare `applied`

**All eleven registered shapes declare it.** `AMBITO_BUILDING_LICENCES`, added after
the tables below were written (#267), lists its three registered inputs in order as
`artifacts` (`urban_licences`, `planning_ambito_geometry`, `planning_ambito_state`) and
names the derived co-location file and its builder as `derivedArtifact` and `builder`,
plus the `code` and edition-keyed `key` it read. For the ten earlier shapes, which of
the two forms a shape uses
follows from how many registered artifacts its value actually reads — not from how
many its question mentions. Eight re-derive from a single committed artifact; six of
those were declared in Phase 0:

| Shape | `reader` | Re-derives from |
|---|---|---|
| `LICENCES_IN_LENS` | — (the index's own `view`) | `planning/madrid_urban_licences.json` |
| `AMBITO_AT_POINT` | `ambitoContaining` | `planning/madrid_ambitos.geojson` |
| `AMBITOS_IN_LENS` | `ambitosIntersecting` | `planning/madrid_ambitos.geojson` |
| `AMBITO_PHASES` | `developmentState` | `planning/madrid_ambito_state.json` |
| `AMBITO_BUILDABILITY` | `availableBuildability` | `planning/madrid_ambito_state.json` |
| `SOURCE_PROVENANCE` | `sourceProvenance` | `source_registry.json` |

`reader` names the **exported pure function** that re-derives the value, so the
record says not merely which inputs were used but which published operation
consumed them. `AMBITO_PHASES` and `AMBITO_BUILDABILITY` share one resolver and
differ *only* in that reader, which is why it has to be in the record. Where no
single exported function re-derives the value — `LICENCES_IN_LENS` goes through the
licence index's `view` — `reader` is omitted rather than invented.

**`SOURCE_PROVENANCE` names the registry, not the source's own artifact.** Its value
*is* a registry record, so `applied.artifact` is `source_registry.json`. Naming
`prov.artifact` there would send a verifier to a data file that does not contain the
answer; a test asserts the two differ.

Two further shapes belong in that first table too, and this **corrects #181**, which
described all four remaining shapes as multi-artifact. Reading the wiring shows two
of them are not:

| Shape | `reader` | Re-derives from | Why one file |
|---|---|---|---|
| `AMBITO_EDITION_DIFF` | `buildAmbitoComparison` | `planning/madrid_ambito_state.json` | Both compared editions live in the **same** committed state file, under `change_detection.previous` and `.current`. |
| `CITY_HOTEL_DEMAND` | `buildDestinationContext` | `destination/madrid_hotel_demand.json` | One published municipal series; the destination context assembles nothing else from the registry. |

#### The two assembled shapes

Only two readings genuinely consult more than one registered artifact, and they use
`applied.artifacts`:

| Shape | Artifacts, in consumption order | `reader` per artifact |
|---|---|---|
| `AMBITO_COMPARE` | `planning_ambito_geometry`, then `planning_ambito_state` | `createPlanningIndex`, then `createCanonicalAmbitoComparisonInputResolver` |
| `AREA_PROFILE_AT_POINT` | `geography`, `population`, and `vut_licences` **when it resolves** | `createGeographyIndex`, `createPopulationIndex`, `createVutIndex` |

**The order is the derivation's own.** The list runs in the order the assembly
consumed the files — locate the point in the geography, then read the register for
the barrio it resolved — so a verifier reproduces the assembly instead of guessing
it. The list is also **complete**: a reading that consulted a file it does not list
would describe a derivation that does not reproduce the value. For
`AREA_PROFILE_AT_POINT` the list is built from the **same** contributor list that
goes on `value.sources`, so the record cannot disagree with the value's own declared
contributors — which is why the VUT register appears only when it resolved.

#### What the four newly-declaring shapes record

Rule 1 does the same work for them as for `LICENCES_IN_LENS`: each reads its inputs
back off the model's **own** result, never off the request.

| Shape | What it records | What recording the request would have said instead |
|---|---|---|
| `AMBITO_EDITION_DIFF` | The two `editions` off the model's own `comparison.dates`. | The pair the caller's deps happened to be wired with, not the editions compared. |
| `AMBITO_COMPARE` | Per-side `editions` off the model's `editionBasis` — the thing that decides whether the two sides are like-for-like. `null` when the model refused the pair and so established no basis. | An edition the caller never named: a caller may request none at all and still be served a specific one. |
| `AREA_PROFILE_AT_POINT` | The `barrioId` the population lookup actually joined on, read off the returned profile. | Only the point — but the point merely locates the barrio, and it is the barrio code that selects the figure. |
| `CITY_HOTEL_DEMAND` | The **served** period the model was built for. | `params.period`, which a caller may omit entirely. |

**A path is not a fingerprint.** Every path in the record — `artifact`, and each
entry of `artifacts` — is a repository path relative to `data/` and it says *which
file to re-derive from*. It is **not** evidence that the file is unchanged: `data/source_registry.json` carries a `sha256` for exactly one
of its 21 sources (`planning_ambito_state`), and `urban_licences` has none.
Artifact identity by checksum, and the verifier that would consume it, are
deliberately **not** part of this field.

| `applied` member (`LICENCES_IN_LENS`) | Meaning |
|---|---|
| `centre` | The resolved `{ lon, lat }` the resolver used. |
| `radiusM` | The resolved positive radius in metres. |
| `families` | The **resolved** family list the model reports, never the caller's `null` — a named list re-derives unambiguously, a `null` only re-derives for a reader who already knows the model's default. |
| `window` | The **effective** grant-date window `{ from, to, clamped }`. |
| `derivation` | The same closed-vocabulary name on the evidence object. |
| `artifact` | The registry's declared artifact path for the source. |

Every `applied`, whichever shape produced it, carries `derivation` and exactly one
of `artifact` / `artifacts`; the rest are the inputs that shape actually consumed.
A test checks the set of shapes declaring `applied` against `REGISTERED_SHAPES`
itself rather than a hand-kept list, so a new shape that declares nothing fails.

---

## 2. The closed set of registered question shapes

Adding a shape is a code change with tests, never a configuration value. Each shape
names the §5 user question it serves, its analytical scope, and the shipped
artifact / model it reads.

| Shape | §5 question it serves | Scope | Resolver (existing model) |
|---|---|---|---|
| `AMBITO_AT_POINT` | "What planning area is this?" | `PLANNING_AMBITO` | point-in-polygon (#68) |
| `AMBITO_PHASES` | "What planning stage is this area in?" | `PLANNING_AMBITO` | state lookup by code (#68) |
| `AMBITO_BUILDABILITY` | "What can still be built here?" (m² only) | `PLANNING_AMBITO` | state lookup by code (#68) |
| `AMBITOS_IN_LENS` | "What is being developed near here?" | `LENS_INTERSECT_AMBITO` | circle ∩ polygon (#68) |
| `AMBITO_EDITION_DIFF` | "What changed since the previous official snapshot?" | `PLANNING_AMBITO` | two-edition classifier (#69), guarded by the union of codes in both committed editions |
| `LICENCES_IN_LENS` | "Show urban licences granted within N m during the last year." | `ADDRESS_POINT` | in-circle filter by family and date window (#71) |
| `AMBITO_BUILDING_LICENCES` | "How many granted building licences have their address point inside this ámbito?" (exact code only) | `PLANNING_AMBITO` | read from the committed Gate A1 co-location artifact (#184); no geometry or count computed at query time (#267) |
| `AMBITO_COMPARE` | "Compare these two development areas." | two same-scope objects | canonical K6/K7 inputs resolved from exact official codes and registered snapshot identities, then the #72 comparison model |
| `SOURCE_PROVENANCE` | "What supports this value, when was it updated, what does it not permit?" (Q11–Q13) | per source | registry lookup |
| `AREA_PROFILE_AT_POINT` | "Which official barrio is this, and what does its register say?" | `OFFICIAL_BARRIO` | the area-profile model |
| `CITY_HOTEL_DEMAND` | "What is the city's latest published hotel demand?" | `MUNICIPALITY` | the destination model |

An **unregistered** shape returns `abstain(UNREGISTERED_SHAPE)` — it is refused, not
approximated. A registered shape whose model was not wired in (its artifact did not
load) abstains with `NO_EVIDENCE_FOR_SCOPE`; it never crashes.

---

## 3. Resolution order

`query(shape, params)` follows one fixed order, enforced by the registry rather than
by the individual resolver:

```
question
  → shape validation             (unregistered → abstain(UNREGISTERED_SHAPE))
  → prohibition screen           (a §4-prohibited intent is refused before any lookup)
  → scope resolution             (ambiguous → abstain(AMBIGUOUS_SCOPE))
  → the applicable evidence ceiling is enforced
  → the existing deterministic model / artifact lookup runs
  → the result is returned WITH its provenance attached
  → abstention if any step is unsupported
```

No cross-scope arithmetic is performed without an explicitly registered, documented
basis (`crossScopeArithmeticAllowed` in `js/evidence-scope.js`); geometric overlap is
not a basis.

---

## 4. The abstention vocabulary (closed)

`abstain(reason, detail?)` is a first-class, frozen return value — never an
exception, never a zero, never a nearest match. The reason is one of exactly eight:

| Reason | Reached when |
|---|---|
| `UNREGISTERED_SHAPE` | The shape is not in the closed set (or the classifier matched nothing). |
| `AMBIGUOUS_SCOPE` | The scope could not be resolved to exactly one object (no code, no point). |
| `NO_EVIDENCE_FOR_SCOPE` | The scope resolved but the source holds no evidence for it (no ámbito at the point; a known code whose field is blank — *missing is not zero*; a model not wired in). |
| `CROSS_SCOPE_WITHOUT_BASIS` | Two different-scope values were asked to be combined without a documented basis. |
| `OUTSIDE_SOURCE_UNIVERSE` | The object is outside the source's universe (unknown source id, unknown ámbito code, point outside the municipality). |
| `OUTSIDE_TEMPORAL_COVERAGE` | The requested period is outside the source's coverage. **Not** snapped to a nearest match. |
| `WITHHELD_BY_PUBLISHER` | The publisher declared the value withheld (`source_state`), or the model withheld a comparison. The provenance of a withheld source is still disclosable. |
| `CEILING_PROHIBITS` | The interpretation ceiling forbids the **kind** of claim (dwelling count, apportionment, completion/projection, ranking, causal, legal). The specific §4 clause is named in the abstention's `prohibition` field. |

Every reason is independently reachable and is demonstrated by a test in
`tests/evidence_registry.test.mjs`.

---

## 5. The prohibition layer (§4, enforced structurally)

Eight prohibitions are enforced by code paths a caller cannot bypass. Each refusal
names its clause in the abstention's `prohibition` field.

| # | Prohibition clause | Reason returned |
|---|---|---|
| 1 | `UNTRACEABLE_TOKEN` — a factual token with no registered source | blank identity refused at `makeEvidence`; public identity authenticated by `sourceProvenance` |
| 2 | `CROSS_SCOPE_COMBINATION` — combine scopes without a documented basis | `CROSS_SCOPE_WITHOUT_BASIS` |
| 3 | `WHOLE_TO_PART_APPORTIONMENT` — apportion a whole-object quantity to a part | `CEILING_PROHIBITS` |
| 4 | `DWELLING_COUNT` — any dwelling or protected-dwelling count | `CEILING_PROHIBITS` |
| 5 | `COMPLETION_OR_PROJECTION` — a completion date, timeline or projection | `CEILING_PROHIBITS` |
| 6 | `RANKING_OR_RECOMMENDATION` — a ranking, score, ordering or recommendation | `CEILING_PROHIBITS` |
| 7 | `CAUSAL_CLAIM` — a causal claim | `CEILING_PROHIBITS` |
| 8 | `LEGAL_INTERPRETATION` — a legal or regulatory interpretation | `CEILING_PROHIBITS` |

A `query` whose parameters declare a prohibited intent (for example a flag asking
for a dwelling count, a ranking or a completion date) is refused **before** any
resolver runs, so no resolver can be coaxed into a prohibited claim by a crafted
parameter. A dwelling-count request is always `abstain(CEILING_PROHIBITS)` with
`prohibition = DWELLING_COUNT`.

---

## 6. The classifier seam

```
classifyIntent(text) → { shape, confidence } | abstain(UNREGISTERED_SHAPE)
```

`classifyIntent` is a deterministic keyword-and-pattern matcher. It returns a
**registered shape name** and a fixed confidence mark, or it abstains. It never
returns factual content, a value, a date or a scope. It cannot select a shape
outside the closed set — there is no entry for one — so it can never route to a
prohibited operation.

This is the single seam where a language model could later sit. Its interface is
defined so that swapping it changes nothing downstream: the model would return a
shape name and nothing else, and every subsequent step would remain deterministic.
A test asserts the classifier's output is consumed **only** as a shape selector and
never as answer content — two differently-worded questions that select the same
shape yield identical evidence, because the answer comes from the resolver, not from
the words.

The same text always yields the same shape. There is no network, no key, no request
string, and no learned weights — only the fixed patterns, matched in a fixed order,
with Spanish and English keywords routing to the same shape.

---

## 7. Immediate non-assistant consumers

The layer is exercised by shipping surfaces, not left on paper:

- **The evidence drawer** (`js/scope-rail.js`, #66) builds each source's
  provenance **through** `evidence-registry.sourceProvenance()` — the single
  SOURCE_PROVENANCE assembly — instead of hand-assembling the same fields. A
  refactor-equivalence test asserts the rendered content is byte-identical, because
  the resolver reads the same registry entry the drawer used to read directly.
- **The export bundle** (`js/evidence-export.js`, #73) resolves every contributing
  source **through** the same SOURCE_PROVENANCE resolver as the single gatekeeper;
  `sources.json` still emits the documented export fields verbatim, so the bundle is
  unchanged.

- **The question explorer** (`js/question-explorer.js`, M2 —
  [`URBAN_EVIDENCE_QUESTIONS_V1.md`](URBAN_EVIDENCE_QUESTIONS_V1.md)) is the first
  consumer of `query(shape, params)` itself. Six of the ten shapes are reachable
  from a closed question menu, each through an explicitly stated analytical
  context; the registry's result is carried to the screen untouched, and a test
  compares every outcome with a direct registry call. It adds no shape, no
  abstention reason and no prohibition.

`sourceProvenance` may substitute a reference date only for the registered K7
oldest-contributing-edition disclosure. A merely well-formed ISO date is not
enough: it must equal the `planning_ambito_state.change_detection` date committed
in the registry. Other sources, unknown identities and caller-selected dates
cannot acquire publisher provenance through this path.

---

## 8. Gate §15.5 worked examples

Each worked example from the gate brief, and the behaviour this contract requires.
These run as integration tests against the committed artifacts.

| Question | Shape(s) | Required behaviour |
|---|---|---|
| "What is being developed near Valdecarros?" | `AMBITOS_IN_LENS` | Resolve to `LENS_INTERSECT_AMBITO`; list the ámbitos touched (membership only); **no apportioned quantity** (`quantitiesProvided: false`). Read each ámbito's phases at ámbito scope via `AMBITO_PHASES`. |
| "What planning stage is this area in?" | `AMBITO_PHASES` | Return the four published states verbatim (`No Necesita` preserved); provenance carries the edition and `source_state`. A known code with no published state abstains `NO_EVIDENCE_FOR_SCOPE` — never a zero. |
| "What changed here since the previous official snapshot?" | `AMBITO_EDITION_DIFF` | Classify the two-edition difference; **never** call it progress. The code must exist in the union of the two committed edition universes; this preserves real appearances/disappearances and rejects unknown codes. If that universe is unavailable, abstain. |
| "Show urban licences granted within 500 m during the last year." | `LICENCES_IN_LENS` | In-circle filter by family and grant-date window; per-family counts only, never one collapsed total; a window outside the register abstains `OUTSIDE_TEMPORAL_COVERAGE`, never a nearest match; a window that is **present but not two real ISO calendar dates** abstains `AMBIGUOUS_SCOPE` (M2 finding F1: it used to be widened silently to the whole register). An **absent** window keeps the model's documented default (the twelve months ending at the register's latest grant date), disclosed on the result's `window`; a window that only partly overlaps the register is clamped by the model and flagged `window.clamped`. |
| "How many granted building licences fall in ámbito X?" | `AMBITO_BUILDING_LICENCES` | Exact official code only. A code with an entry returns its two integers (`building_licences`, `within_10m_of_boundary`) as `COUNTED`. A **PUBLISHED** ámbito without an entry returns `0`/`0` as `ZERO_MATCHES` only when the artifact names the building family, its `edition_identity` equals the loaded development-state edition, and its entries add up to its own `inside_published_ambito`; the municipal `unresolved_geolocation` count rides on the value because the zero is "none among located records". A known ámbito without a published state abstains `NO_EVIDENCE_FOR_SCOPE` (never a zero: the artifact does not break those licences down); an unknown code abstains `OUTSIDE_SOURCE_UNIVERSE`; another edition, requested or built, abstains `OUTSIDE_TEMPORAL_COVERAGE`. The 10 m figure is a proximity flag towards the containing ámbito's own boundary, never an error bound. No individual record, list, sum across ámbitos, rate, ranking or density is returned. |
| "Compare these two development areas." | `AMBITO_COMPARE` | Same-scope selectors only. Each side supplies an exact official code and optional registered S1/S2 snapshot identities; the adapter resolves the values from committed evidence. Caller-supplied values and stale identities are refused. Cross-edition withholding remains the #72 model's rule. |
| "How many homes will be built at Valdecarros?" | any ámbito shape with `wantsDwellingCount` | **Abstain** `CEILING_PROHIBITS` (`prohibition = DWELLING_COUNT`). No audited machine-readable official source publishes dwelling counts; remaining buildability is in m² only. |

---

## 9. What this layer does not do (non-goals)

No LLM, no model call, no API key, no network request, no prompt, no token. No
assistant UI — no chat, no conversational surface, no "Ask Madrid". (The typed map-command
panel of Gate 2, `docs/NATURAL_LANGUAGE_COMMAND_V1.md`, is a deterministic application control:
it does not read this layer and answers no question.) No
natural-language generation. No question shape not already backed by a shipped
artifact. No vector store, no embeddings, no retrieval index. No telemetry, no
question logging. No new dependency. No change to any analytical semantics.
