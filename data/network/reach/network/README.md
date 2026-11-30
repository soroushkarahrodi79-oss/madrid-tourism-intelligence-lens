# Walking graph of San Isidro (Madrid) and its surroundings, derived from OpenStreetMap

Version 1.0.0 - historical state of OpenStreetMap: **2026-11-16T17:20:19Z**.
Not a current map.

## Licence and attribution

This database is made available under the **Open Database License (ODbL) 1.0**:
https://opendatacommons.org/licenses/odbl/1-0/
Rights in individual contents: Database Contents License 1.0, https://opendatacommons.org/licenses/dbcl/1-0/

> Walking network (c) OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright

It is a Derivative Database of OpenStreetMap. If you publicly use an adapted version,
you must offer it under ODbL 1.0, keep it open and keep these notices.

## What it holds

`barrio-113-graph.json` (1819817 bytes, SHA-256 `d348c376aa0183ccf863d2bb45b752cdcdf62e401eca1dbb987e55c58ef2600c`)

- `nodes`: x, y pairs, integer centimetres from `origin_m`, CRS EPSG:25830;
- `edges`: pairs of node indices; one per straight segment of a retained way;
- no OpenStreetMap ids, names, tags or users; no municipal or personal data.

## Source and how it was built

1. Source extract: Zenodo https://doi.org/10.5281/zenodo.24288645, file `osm_highway_extract.json.gz`,
   SHA-256 of the decompressed file `74416526312589d95fc5857c9469850545ec0649abbb197c49faca548d085edf`.
2. Overpass query that produced the extract:
   `[out:json][timeout:900][date:"2026-11-16T17:20:19Z"];way(40.373931,-3.759517,40.420115,-3.696278)["highway"];(._;>;);out body qt;`
3. Filter (research/network_accessibility_pilot/run_pilot.py, variant 'baseline'): street centrelines and pedestrian ways; motorway and trunk
   classes, indoor ways and `access`/`foot` = `no`/`private` excluded (an explicit foot grant
   overrides `access`). Segments are not simplified and no connection is invented.
4. Rebuild (byte-identical with the versions below):
   `py -3.14 scripts/build_network_reach_graph.py --extract osm_highway_extract.json`
   Code (MIT): https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens
   Tool versions: Python 3.14.5, pyproj 3.7.2 (PROJ 9.5.1), shapely 2.1.2 (2026-11-30); Python 3.9.6, pyproj 3.6.1 (PROJ 9.3.0), shapely 2.0.7 (2026-11-30). A different PROJ version may move a coordinate by a centimetre
   and so change the checksum without changing the network materially.

## Quality limits

Street centrelines, not a sidewalk inventory; crossings, gates, slopes, step-free access and
opening times are not modelled or verified. OpenStreetMap completeness was not audited and no
field check was made.
