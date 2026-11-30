"""The ODbL packager refuses a network file that carries anything but the graph."""

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from prepare_network_reach_odbl_package import check_network_only, public_manifest  # noqa: E402

GRAPH = {
    "schema": "network-reach-graph/1", "licence": "ODbL-1.0", "origin_m": [1, 2],
    "nodes": [0, 0, 100, 0], "edges": [0, 1], "osm": {"state_date": "x"},
}


class NetworkOnlyTests(unittest.TestCase):
    def test_accepts_the_graph(self):
        check_network_only(GRAPH)

    def test_refuses_extra_fields_other_licences_and_non_integers(self):
        for bad in (
            {**GRAPH, "facilities": [{"id": "1"}]},
            {**GRAPH, "osm": {"state_date": "x", "municipal": "y"}},
            {**GRAPH, "licence": "CC-BY-4.0"},
            {**GRAPH, "nodes": [0, 0, "100", 0]},
            {**GRAPH, "edges": [0, 1.5]},
        ):
            with self.assertRaises(ValueError):
                check_network_only(bad)


class PublicManifestTests(unittest.TestCase):
    def test_points_at_the_two_separate_published_files_and_disables_the_export(self):
        build = {"areas": [{"id": "BARRIO:113", "name": "San Isidro", "max_reach_m": 1000}]}
        files = {"network/barrio-113-graph.json": b"g", "municipal/barrio-113-facilities.json": b"f"}
        manifest = public_manifest(build, files)
        self.assertEqual(manifest["publication_status"], "PUBLIC")
        self.assertEqual(manifest["export"], "DISABLED")
        area = manifest["areas"][0]
        self.assertEqual(area["graph"]["path"], "data/network/reach/network/barrio-113-graph.json")
        self.assertEqual(area["graph"]["licence"], "ODbL-1.0")
        self.assertEqual(area["facilities"]["path"], "data/network/reach/municipal/barrio-113-facilities.json")
        self.assertEqual(area["facilities"]["licence"], "CC-BY-4.0")
        self.assertEqual(area["graph"]["bytes"], 1)


if __name__ == "__main__":
    unittest.main()
