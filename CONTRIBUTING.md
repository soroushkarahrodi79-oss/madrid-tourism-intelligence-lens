# Contributing

This is a single-author research and portfolio project: Soroush Karahrodi owns it and decides
what goes in. Outside contributions are welcome as issues and pull requests, but there is no
service-level commitment and no guarantee that a pull request will be merged.

The file exists for a narrower reason: this repository publishes evidence, so a change to it
can change what the public site claims about Madrid. The rules below protect that, not a
coding style.

## The one rule that is not negotiable

**A figure is never shown without its source, its date and its interpretation ceiling, and
missing data is never a zero.** Unavailable data is an explicit abstention (`N/A` and a stated
reason). Nothing is scored, ranked or presented as the thing it only approximates. If a change
cannot keep that property, it does not go in, however convenient it is.
See [`docs/CLAIMS_AND_LIMITATIONS.md`](docs/CLAIMS_AND_LIMITATIONS.md) and
[`docs/METHODOLOGY.md`](docs/METHODOLOGY.md).

## Merging is publishing

A merge into `main` triggers `.github/workflows/deploy-pages.yml` and the change goes to the
public site. There is no staging environment. Treat every merge as a publication decision, and
check the deploy run afterwards: the deployment validator refuses to publish incomplete
evidence, so a green merge with a red deploy means `main` moved and the public site did not.

## Running the checks locally

No build step. The application is vanilla JavaScript with Leaflet vendored; open
`index.html` over a local HTTP server.

```sh
node --test                                    # Node test suite
python -m unittest discover -s tests -p "test_*.py"   # data and builder tests
npm install && npm run test:browser            # Playwright browser suite (slow)
```

CI runs the Node and Python suites on Linux and Windows, because the tests read source files
and line endings differ. Browser tests run in Playwright's own image, sharded.

While fixing a failure, re-run only what failed. Re-run a whole suite when more than a small
fraction of it failed, or when the runner cannot select tests.

## Working with data sources

- Every source is declared in `data/source_registry.json` with its publisher (`authority`),
  its interpretation ceiling (`interpretation_ceiling`), its update frequency and its
  freshness evidence. A new source without those is not a source yet. The licence is *not* a
  field of the registry today: it is documented in prose in `docs/DATA_PROVENANCE.md`, so a
  new source has to be added in both places.
- Licences are kept apart on disk. The ODbL pedestrian graph and the CC BY municipal
  facilities live in separate directories with their own `LICENSE.md`; the browser joins them
  at runtime. Do not merge differently licensed data into one file.
- Reproducibility is checked by fingerprint: `SHA256SUMS` next to the data, and a pinned
  upstream state (an archived OpenStreetMap extract with a version DOI) rather than a live
  query. A change that makes a dataset unreproducible needs to say so in its pull request.
- No licence reading in this repository has been reviewed by a lawyer. Separating files and
  declaring licences is a design decision, not a legal guarantee.

## Pull requests

- One subject per pull request. State what you verified and how, and what you did not verify.
  "Not tested on a physical device" is a useful sentence; silence is not.
- Mark what the change makes public, if anything.
- Documentation-only changes are normal here and do not need to pretend to be code changes.

## Releases

Tags are cut by the owner only, and a tag is what makes a state citable. The current proposal
for the first versioned release of the present code is in
[`docs/RELEASE_V1_0_0_PROPOSAL.md`](docs/RELEASE_V1_0_0_PROPOSAL.md); the record of what
changed is [`CHANGELOG.md`](CHANGELOG.md), and [`CITATION.cff`](CITATION.cff) must be updated
in the same commit as a tag, because it carries the version, the date and the commit.

## Licence

Code is MIT (see [`LICENSE`](LICENSE)). Data keeps the licence of its publisher, which is never
MIT; `docs/DATA_PROVENANCE.md` lists each one. By contributing you agree your code
contribution is published under MIT.
