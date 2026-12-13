# Planning-ámbito geometry: diagnosis and verification (13 December 2026)

## Verdict

The Ayuntamiento's geometry is valid. Its **WFS GeoJSON serialisation is not**, and the
builder consumed that serialisation without checking validity. A second, independent
defect was the builder's rounding to 7 decimals.

## Sources consulted

URLs, retrieval times, byte sizes, content types and SHA-256 of every response are in
[`retrieval_log.json`](retrieval_log.json). All in EPSG:25830 unless the name says 4326.
The `*_extract.*` files hold only API.19.01 and API.02.14, cut from those responses.
The full responses (about 65 MB) are not committed.

## The 724 ámbitos, read with Shapely 2.1.2 (GEOS)

| Source | Polygon parts | Holes | Invalid | "Holes" outside their shell |
|---|---:|---:|---:|---:|
| WFS GML | 778 | 30 | 0 | 0 |
| REST GeoJSON | 778 | 30 | 0 | 0 |
| REST Esri JSON | 778 | 30 | 0 | 0 |
| WFS GeoJSON | 724 | 84 | 36 | 54 |
| Previous artifact | 724 | 84 | 40 | 54 |

- Ring roles come from the GML structure (`exterior`/`interior`). For Esri JSON, which has
  no grouping, they were rebuilt from containment depth, not from winding.
- GML and REST agree on parts and holes for all 724; maximum Hausdorff distance 1.0e-9 m.
- The previous artifact's vertices equal the GML vertices reprojected. No coordinate was
  lost or invented: only the structure (36 ámbitos) and validity were wrong.
- The other 4 invalid features (APE.09.22, APE.12.01, APE.17.04, API.09.14-M) are valid at
  8 or more decimals and self-intersect at 7.

## The two test points (EPSG:4326 lon, lat)

| Ámbito | Point | WFS GML / REST | WFS GeoJSON | Previous artifact |
|---|---|---|---|---|
| API.19.01 (3 parts, 0 holes) | -3.613239, 40.396586 | contained | invalid: `Hole lies outside shell` | no ámbito |
| API.02.14 (6 parts, 3 holes) | -3.683005, 40.389786 | contained | invalid: `Hole lies outside shell` | no ámbito |

Containment was computed with Shapely `covers` on the official geometry in EPSG:25830
(252 m and 188 m from the nearest boundary), independently of the Lens JavaScript.

## Effect on derived data

`madrid_ambito_building_licences.json`, granted building licences:

| Group | Before | After |
|---|---:|---:|
| Inside an ámbito with published state | 967 | 986 |
| Inside an ámbito without published state | 354 | 360 |
| Outside every ámbito | 4653 | 4628 |

Eight ámbitos change; all counts go up.

## Limitations

- The server-side cause of the GeoJSON flattening was observed, not explained.
- The publisher declares no reference date for this geometry. The WFS GeoJSON response
  differs by 41 bytes from the one retrieved on 6 October 2026; that response was not kept.
- Validity and agreement between routes say nothing about positional accuracy.
- WFS and REST are served by the same municipal ArcGIS server, so their agreement is
  not independent confirmation of the survey.
