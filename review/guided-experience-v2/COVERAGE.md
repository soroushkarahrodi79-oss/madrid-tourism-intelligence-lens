# Guided Experience V2 · audit and review

Base: `origin/main` at `3a78b01`. The original eight-step guide used a border-only rectangle, a fixed progress count, and long copy with internal codes. The working tree on `feat/core-indicator-coverage-v1` was left untouched. This branch changes only the guide, its styling and independently versioned CSS/JS assets, its browser tests, and these review artifacts.

## Capability coverage

| Capability and status | Actual entry point | Guide step |
| --- | --- | --- |
| Active circular or custom polygon Lens; public | Map, radius and spatial tools | Discover: study area; Spatial: shapes |
| A/B independent centres, radii, polygons; public | Compare mode, Lens A/B, spatial toolbar | Discover: compare; Spatial: shapes, Bridge |
| Official barrio, district, planning ámbito and municipality; public | Place finder, scope and planning controls | Discover: find; Spatial: official geography |
| Comparison Bridge, Decision Insight, radial halo and spatial sensitivity; public in Compare, conditional on metric/scope | Compare panel | Spatial: Bridge |
| PNOA and historical orthophotos; public, reference imagery only | Map display rail | Spatial: history |
| Typed Spatial Command, bounded natural-language parser; public | Command button | Spatial: command |
| Voice transcription; conditionally available by browser | Command panel microphone | Spatial: command |
| HATI UTCI/SOLWEIG, locked 21 Aug 2023 at 12:00/15:00/18:00; public research pilot | Research rail, `hatiFrameButton` | Research: thermal |
| Network Evidence, aggregate five-barrio public pilot, 300/500/800 m; public research pilot | Dynamically mounted research rail | Research: proximity gap |
| Network Evidence portal records; local/staging only | Private-host query and ignored local artifact | Excluded |
| Walking Reach, San Isidro OSM pilot, 100–1000 m; public research pilot | Dynamically mounted research rail | Research: walking reach |
| Walking Reach per-point dossier; local only | Private-host build | Excluded |
| Urban What If beta; unavailable (`URBAN_WHAT_IF_BETA_ENABLED=false`) | No public entry | Excluded |
| Hospitality context, pedestrian observations and other context layers; public or source-conditionally available | Layer rail | Research: context; Evidence: sources |
| Evidence & limits, provenance, scope, source dates, coverage; public | Scope rail and evidence drawer | Discover: verify; Evidence: provenance |
| Registered evidence questions and answer dossier; public when supported | Place finder, Questions disclosure | Evidence: questions |
| Workspace export and shareable state; public | Evidence drawer | Evidence: sharing |

## Interaction contract

The guide reads `activeAnalysisGeometry()` and projects each geographic vertex through the live Leaflet map. A circular geometry is sampled on the sphere and then projected. The single SVG mask dims the rest of the interface. If authoritative geometry cannot be projected, the step uses the live map rectangle. All other steps use measured control rectangles, clipped to visible scroll containers. The map and its legends retain their actual colors.

The guide does not activate analytical layers, submit commands or questions, move a Lens, or create exports. It may open and scroll the research rail temporarily; it restores that interface state on exit if its tour-controlled scroll position is intact. Legacy `madrid-lens-tutorial-v1` preferences remain authoritative. Shared URLs and regression harnesses do not receive a first-visit invitation.

## Review evidence and limits

- `before/` and `after/` contain desktop and phone baseline and implementation screenshots; `after/` also shows the geometry spotlight, tablet and Research Lab controls.
- Browser tests cover Chromium and WebKit, both languages, first visit, v1 preferences, shared URLs, chapter progress, state invariance, focus return, projection, responsive containment, research reveal and cleanup.
- The network chapters teach the published bounded pilots; the guide does not claim citywide routing or a physical barrier diagnosis. Historical imagery remains visual reference and does not change analytical source dates.
- The map can be partly outside a narrow screen. The geometry mask clips to the viewport; it cannot reframe the map because that would change the visitor's view.

## Verification recorded

- Browser shard 1: 333 passed, 0 failed, 3 optional captures skipped; UX-C2 Chromium partition 1: 42 passed, 0 failed.
- Tutorial browser tests, final run: Chromium 7 passed / 1 optional capture skipped; WebKit 7 passed / 1 optional capture skipped.
- Tutorial unit tests: 4 passed. Search-surface integration: 2 passed. Asset-URL test: 1 passed. Browser shard inventory: 52 files assigned, 0 duplicates.
- Inspected before/after desktop and phone images plus Research Lab, dark phone and 844×390 landscape. The landscape inspection exposed an overlap, corrected by measuring candidate overlap and using a compact card.
- Final change after the full shard: City mode uses the visible map rectangle when there is no analytical Lens; Research copy clarifies bounded interpretation; landscape card placement changed. These changes were covered by the final focused Chromium and WebKit tutorial runs.

## Local unit-suite note

The broad local `node --test tests/*.test.mjs` run initially exposed the stylesheet token and shared-version assumptions, both corrected and retested (14 focused checks passed). `tests/dossier_verification.test.mjs` still fails locally before its test body because it decodes `import.meta.url` using `.pathname` and treats the workspace's `Lens%20Madrid` path literally; this is unrelated to the guide. CI uses a checkout path without spaces and is monitored on the Draft PR.

## Final refinement on Draft PR #310

- The existing SVG stays mounted across step changes. Rectangle-to-rectangle focus moves over 220 ms; geographic-to-control changes crossfade without morphing analytical shapes. Map movement updates geometry immediately. Reduced-motion mode skips transitions.
- The chapter selector now uses the same resize and visual-viewport scheduling as cards. Language changes keep the selector open, its focus behavior and the selected chapter state. The selector's research count updates on late module mount.
- Each chapter snapshots available step IDs on entry. A late module joins only on re-entry; a disappearing control changes to an honest fallback without changing the current instruction or progress. On mobile with Layers closed, Research Lab highlights the Layers entry and gives a short access hint.
- Browser evidence: `transition-crossfade.png`, `transition-rectangle.png`, `chapters-landscape.png`, `chapters-spanish.png`, `research-mobile.png`, `polygon-spotlight.png`, `phone-dark.png`, and `phone-large-dark.png` in `after/`.
- A large-text mobile test exposed a shared CSS class that accidentally made a top sheet a flex row. The placement class is now distinct, and the action row wraps at large text size. The final screenshots show the corrected layout.
