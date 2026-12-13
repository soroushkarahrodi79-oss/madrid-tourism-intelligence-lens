# Issue #301: reviewed LKG promotion

Run the three Pages builders in a clean checkout, then the deployment gate, then
the explicit promotion command. Inspect the resulting diff before opening a PR.
The command reads built artifacts and writes only the two LKG JSON files; it
does not fetch, merge, or deploy.

```sh
node scripts/build_runtime_poi.mjs
python3 scripts/fill_stays_from_official_register.py
python3 scripts/build_pedestrian_activity.py
node scripts/validate_deployment.mjs
node scripts/promote_mobility_lkg.mjs
git diff -- data/bicimad_last_known_good.json data/pedestrian_activity_last_known_good.json
```

Promotion requires a passing full deployment gate, a current official BiciMAD
edition, a complete official pedestrian edition, intact previous LKG hashes,
and the source floors. For pedestrian observations it also requires no rejected
rows, no duplicate station/date/hour, at least the previous count and period
coverage, and at least the previous number of counters. A new shorter 2024
resource needs a separately reviewed contract change. Neither a source outage
nor a fallback build advances LKG. An identical normalized edition leaves its
LKG byte-identical even when downloaded again.

## Review candidate, 13 December 2026

The first local all-source build was blocked by municipal tourist-information
HTTP 403. No LKG was written from that failed gate. The BiciMAD artifact from
the earlier validated PR #307 build at `de1522c` was then used with the newly
retrieved pedestrian CSV artifact; the full gate on `aff5a2fd` passed with zero
errors and zero warnings. The BiciMAD CSV digest matched the first local build.
The source build was local, so no workflow run is claimed.

| Source | Previous LKG | Candidate | Decision |
| --- | --- | --- | --- |
| BiciMAD | 683 stations, retrieved 2026-12-05 | 682 stations, retrieved 2026-12-13 17:08:43Z | Promote |
| Pedestrian | 24 counters, 102,913 observations dated 2024-01-01–2024-06-30 | Same normalized edition; CSV retrieved 2026-12-13 | Leave LKG unchanged |

BiciMAD normalized SHA-256 changes from
`f39c0a4e803d9b46ea7c65da46bd78c99fe00f380a1efed483f786160e5457b7`
to `a9cfe6b4683a1d5759fb5f0c545750005f461c3da3584be19e103b7a94110036`.
Original CSV bytes SHA-256: `a0fcb8f40d8a778d9611c38a1a577445297c9172f07de33ce517de6c722a7f35`.
The 683 source rows include one explicitly inactive `508-old`; it is excluded.
There are zero duplicate base rows and zero invalid-coordinate exclusions. The
normalised station diff has one added ID, two removed IDs and 681 changed shared
records, primarily because the new capture retains publisher anchor, virtual
and No Available attributes that the older LKG could not attribute per station.

The pedestrian normalized observation SHA-256 remains
`530c54d9991c37a73c5e73d3964a8e3ccb28e83c8a58a6a9b80d4511a8bfdd78`.
The newly downloaded CSV bytes hash to
`3dd51eba2a0b5f8ff05de1c2c822277dcac5afcc39c489eeb0c250450fae1f53`;
the 2026-12-05 LKG did not retain original bytes for comparison. The resource
does not declare a separate publisher edition date. Retrieval on 13 December
does not make the 2024 observations current, and the historical LKG keeps its
original 2026-12-05 retrieval timestamp.

The gate-validated runtime artifact SHA-256 is
`b6629acff82b3e0fe20241be27eed6da1c829cce191dd5ae3fc5f03e88d66598`.
The new pedestrian artifact SHA-256 is
`7e8254c9d71633d7f7a98add1278a45529884d1fc28d690ea1d66c7c9e14394f`.
The passing deployment manifest SHA-256 is
`90a2f732ed8b978bdb4aaf7f2217ef65617659c063a1267c911586865f457d90`.
These are build provenance hashes, not publisher signatures. The original source
bytes are not committed. This PR changes no scientific release, tag, or DOI.
Production verification remains tracked separately in #302.
