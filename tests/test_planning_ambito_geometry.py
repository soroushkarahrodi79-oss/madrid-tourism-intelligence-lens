"""Geometry integrity of the committed planning-ámbito artifact, and of the builder gates.

Standard library only, so it runs in CI, and independent of the builder's own
Shapely/GEOS validation: ring and hole relationships are recomputed here.

The defect these defend against: the WFS GeoJSON output flattened multi-part
ámbitos into one Polygon, so detached parts became "holes" outside their shell and
points inside them resolved to no ámbito; and rounding to 7 decimals made four
valid polygons self-intersect.
"""

import importlib.util
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("build_planning_ambitos", ROOT / "scripts" / "build_planning_ambitos.py")
BUILDER = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(BUILDER)

FEATURES = json.loads((ROOT / "data" / "planning" / "madrid_ambitos.geojson").read_text(encoding="utf-8"))["features"]


def _orient(a, b, c):
    value = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    return (value > 0) - (value < 0)


def _crossings(rings):
    """Pairs of edges that properly cross, within or between the given rings."""
    edges = sorted(
        ((min(a[0], b[0]), max(a[0], b[0]), tuple(a), tuple(b)) for ring in rings for a, b in zip(ring, ring[1:])),
    )
    found = []
    for i, (_, max_x, a, b) in enumerate(edges):
        for min_x, _, c, d in edges[i + 1:]:
            if min_x > max_x:
                break
            if _orient(a, b, c) * _orient(a, b, d) < 0 and _orient(c, d, a) * _orient(c, d, b) < 0:
                found.append((a, b, c, d))
    return found


def _on_edge(point, ring):
    return any(
        _orient(a, b, point) == 0
        and min(a[0], b[0]) <= point[0] <= max(a[0], b[0])
        and min(a[1], b[1]) <= point[1] <= max(a[1], b[1])
        for a, b in zip(ring, ring[1:])
    )


def _inside(point, ring):
    x, y = point
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def _problems(polygons):
    problems = []
    for shell, *holes in polygons:
        for ring in (shell, *holes):
            if len(ring) < 4 or ring[0] != ring[-1]:
                problems.append("open or collapsed ring")
        for hole in holes:
            free = [p for p in hole if not _on_edge(p, shell)]
            if any(not _inside(p, shell) for p in free):
                problems.append("hole outside its shell")
    if _crossings([ring for polygon in polygons for ring in polygon]):
        problems.append("crossing edges")
    return problems


def _square(x, y, size):
    return [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]


class CommittedGeometryIntegrity(unittest.TestCase):
    def test_no_ring_crosses_and_every_hole_lies_inside_its_shell(self):
        bad = {}
        for feature in FEATURES:
            geometry = feature["geometry"]
            polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
            problems = _problems(polygons)
            if problems:
                bad[feature["properties"]["ambito_code"]] = problems
        self.assertEqual(bad, {})

    def test_multipart_structure_is_preserved(self):
        by_code = {f["properties"]["ambito_code"]: f["geometry"]["coordinates"] for f in FEATURES}
        self.assertEqual([len(p) - 1 for p in by_code["API.19.01"]], [0, 0, 0])
        self.assertEqual(len(by_code["API.02.14"]), 6)
        self.assertEqual(sum(len(p) - 1 for p in by_code["API.02.14"]), 3)

    def test_the_checker_catches_both_original_defects(self):
        self.assertIn("hole outside its shell", _problems([[_square(0, 0, 1), _square(5, 5, 1)]]))
        bowtie = [[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]
        self.assertIn("crossing edges", _problems([[bowtie]]))


GML = """<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0"
 xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:x="urn:x" numberMatched="1">
 <wfs:member><x:Layer><x:Etiqueta>APE.00.01</x:Etiqueta><x:Geometria>
  <gml:MultiSurface srsName="urn:ogc:def:crs:EPSG::25830">
   <gml:surfaceMember><gml:Polygon>
    <gml:exterior><gml:LinearRing><gml:posList>0 0 9 0 9 9 0 9 0 0</gml:posList></gml:LinearRing></gml:exterior>
    <gml:interior><gml:LinearRing><gml:posList>1 1 1 2 2 2 2 1 1 1</gml:posList></gml:LinearRing></gml:interior>
   </gml:Polygon></gml:surfaceMember>
   <gml:surfaceMember><gml:Polygon>
    <gml:exterior><gml:LinearRing><gml:posList>20 0 21 0 21 1 20 0</gml:posList></gml:LinearRing></gml:exterior>
   </gml:Polygon></gml:surfaceMember>
  </gml:MultiSurface>
 </x:Geometria></x:Layer></wfs:member>
</wfs:FeatureCollection>"""


class GmlParsingAndRouteComparison(unittest.TestCase):
    def test_gml_keeps_parts_and_holes_apart(self):
        (feature,) = BUILDER.parse_gml_features(GML.encode("utf-8"))
        self.assertEqual(feature["properties"]["Etiqueta"], "APE.00.01")
        self.assertEqual([len(p) for p in feature["geometry"]["coordinates"]], [2, 1])

    def test_gml_fails_closed_on_another_crs_or_a_partial_response(self):
        for broken in (GML.replace("EPSG::25830", "EPSG::4326"), GML.replace('numberMatched="1"', 'numberMatched="2"')):
            with self.assertRaises(SystemExit):
                BUILDER.parse_gml_features(broken.encode("utf-8"))

    def test_a_part_turned_into_a_hole_is_not_equivalent(self):
        shell, part = _square(0, 0, 1), _square(5, 5, 1)
        flattened = [{"properties": {"Etiqueta": "APE.00.01"}, "geometry": {"type": "MultiPolygon", "coordinates": [[shell, part]]}}]
        correct = [{"properties": {"AMB_TX_ETIQ": "APE.00.01"}, "geometry": {"type": "MultiPolygon", "coordinates": [[part], [shell]]}}]
        self.assertEqual(BUILDER.vertex_key_set(flattened[0]["geometry"]), BUILDER.vertex_key_set(correct[0]["geometry"]))
        self.assertFalse(BUILDER.compare_routes(flattened, correct)["equivalent"])

    def test_start_vertex_direction_and_part_order_do_not_matter(self):
        ring = _square(0, 0, 1)
        rotated = (ring[2:-1] + ring[:3])[::-1]
        self.assertEqual(
            BUILDER.topology_key({"type": "Polygon", "coordinates": [ring]}),
            BUILDER.topology_key({"type": "MultiPolygon", "coordinates": [[rotated]]}),
        )


@unittest.skipUnless(importlib.util.find_spec("shapely"), "shapely is a build-only dependency")
class BuilderValidityGate(unittest.TestCase):
    def test_an_invalid_geometry_stops_the_build(self):
        with self.assertRaises(SystemExit):
            BUILDER.validate_geometries(
                {"APE.00.01": {"type": "Polygon", "coordinates": [_square(0, 0, 1), _square(5, 5, 1)]}}, "test"
            )


if __name__ == "__main__":
    unittest.main()
