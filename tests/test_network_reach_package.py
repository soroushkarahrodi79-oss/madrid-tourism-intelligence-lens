"""The ODbL packager refuses a network file that carries anything but the graph."""

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from prepare_network_reach_odbl_package import check_network_only  # noqa: E402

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


if __name__ == "__main__":
    unittest.main()
