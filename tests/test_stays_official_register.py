"""The published `stay` layer carries its own coverage limit (#290).

The deploy step reads the committed crosswalk offline and writes the layer into
the deployment artefact. These tests pin the two things a reader downstream
depends on: that only resolved records become map points, and that the artefact
states in its own bytes how far the layer is from the register it came from.
"""

from __future__ import annotations

import importlib.util
import json
import pathlib
import shutil
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODULE_PATH = ROOT / "scripts" / "fill_stays_from_official_register.py"


def load(root: pathlib.Path):
    """Load the filler with its paths pointed at a temporary repository root."""
    spec = importlib.util.spec_from_file_location("fill_stays_from_official_register", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.ROOT = root
    module.CROSSWALK = root / "data" / "accommodation" / "madrid_registered_establishments.json"
    module.CROSSWALK_META = root / "data" / "accommodation" / "madrid_registered_establishments.meta.json"
    module.OUTPUT_PATH = root / "data" / "runtime_poi.json"
    return module


def resolved(signatura="HM-1", kind="hotel", tipo="HOTEL"):
    return {
        "signatura": signatura, "alojamiento_tipo": tipo, "categoria": f"3-{tipo}",
        "denominacion": "PRUEBA", "register_address": "CALLE de la Chinchilla 6",
        "cdpostal": "28013", "state": "RESOLVED", "stay_kind": kind,
        "official_address": "CALLE DE LA CHINCHILLA 6", "cod_ndp": "111", "tipo_ndp": "PORTAL",
        "district_code": "1", "barrio_code": "6", "match_tier": "portal/name_as_published",
        "match_spread_m": 0.0, "coordinate_crs": "EPSG:4326",
        "coordinate_provenance": "OFFICIAL_CALLEJERO_ADDRESS_POINT",
        "lat": 40.437589, "lon": -3.601525,
    }


def unresolved(signatura="HM-2", state="NO_OFFICIAL_ADDRESS_POINT"):
    return {
        "signatura": signatura, "alojamiento_tipo": "HOSTAL", "categoria": "1-HOSTAL",
        "denominacion": "SIN SITIO", "register_address": "CALLE PUENTEAREAS 4",
        "cdpostal": "28002", "state": state, "lat": None, "lon": None, "cod_ndp": None,
    }


class FillerTests(unittest.TestCase):
    def setUp(self):
        self.root = pathlib.Path(tempfile.mkdtemp())
        (self.root / "data" / "accommodation").mkdir(parents=True)
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.module = load(self.root)

    def write_crosswalk(self, records, *, counts=None, meta=None):
        self.module.CROSSWALK.write_text(json.dumps({
            "contract_version": "1.0.0",
            "counts": counts or {
                "register_rows_in_madrid": 5881, "candidates": 2, "resolved": 1, "unresolved": 1,
                "match_rate": 0.5, "resolved_by_match_tier": {"portal/name_as_published": 1},
                "unresolved_by_state": {"NO_OFFICIAL_ADDRESS_POINT": 1},
            },
            "records": [r for r in records if r["state"] == "RESOLVED"],
            "unresolved": [r for r in records if r["state"] != "RESOLVED"],
        }), encoding="utf-8")
        self.module.CROSSWALK_META.write_text(json.dumps(meta or {
            "generated_at": "2026-12-06T22:06:29Z",
            "excluded_before_matching": {
                "VIVIENDAS DE USO TU": {"records_in_madrid": 4307},
                "CASA HUESPEDES": {"records_in_madrid": 387},
            },
        }), encoding="utf-8")

    def run_filler(self):
        self.assertEqual(self.module.main(), 0)
        return json.loads(self.module.OUTPUT_PATH.read_text(encoding="utf-8"))

    def test_only_resolved_records_become_map_points(self):
        self.write_crosswalk([resolved(), unresolved()])
        payload = self.run_filler()
        self.assertEqual([p["id"] for p in payload["layers"]["stay"]], ["stay-register-HM-1"])
        self.assertEqual(payload["status"]["stay"]["count"], 1)
        self.assertTrue(payload["status"]["stay"]["ok"])

    def test_each_point_carries_the_official_address_and_which_point_it_is(self):
        self.write_crosswalk([resolved()])
        point = self.run_filler()["layers"]["stay"][0]
        self.assertEqual(point["address"], "CALLE DE LA CHINCHILLA 6")
        self.assertEqual(point["addressPoint"], "PORTAL")
        self.assertEqual(point["addressPointId"], "111")
        self.assertEqual(point["addressMatch"], "portal/name_as_published")
        self.assertEqual(point["registerId"], "HM-1")
        # The register's own taxonomy survives next to the filter's vocabulary.
        self.assertEqual(point["accommodationType"], "HOTEL")
        self.assertEqual(point["accommodationCategory"], "3-HOTEL")
        self.assertEqual(point["stayKind"], "hotel")

    def test_the_artefact_states_the_layer_s_coverage_limit_in_its_own_bytes(self):
        self.write_crosswalk([resolved(), unresolved()])
        composition = self.run_filler()["status"]["stay"]["composition"]
        self.assertEqual(composition["candidates"], 2)
        self.assertEqual(composition["published"], 1)
        self.assertEqual(composition["unresolved"], 1)
        self.assertEqual(composition["match_rate"], 0.5)
        self.assertEqual(composition["unresolved_by_state"], {"NO_OFFICIAL_ADDRESS_POINT": 1})
        self.assertEqual(composition["excluded_universes"],
                         {"VIVIENDAS DE USO TU": 4307, "CASA HUESPEDES": 387})
        self.assertEqual(composition["coordinate_provenance"], "OFFICIAL_CALLEJERO_ADDRESS_POINT")
        self.assertIn("never beds, rooms or places", composition["note"])
        self.assertEqual(composition["crosswalk_generated_at"], "2026-12-06T22:06:29Z")

    def test_the_source_names_both_authorities_and_neither_dead_feed_nor_osm(self):
        self.write_crosswalk([resolved()])
        status = self.run_filler()["status"]["stay"]
        self.assertIn("Comunidad de Madrid tourism register", status["source"])
        self.assertIn("Callejero", status["source"])
        for forbidden in ("esmadrid", "Madrid Destino", "OpenStreetMap", "Overpass"):
            self.assertNotIn(forbidden.lower(), status["source"].lower())

    def test_a_missing_crosswalk_declares_the_layer_unavailable_not_empty_data(self):
        payload = self.run_filler()
        self.assertFalse(payload["status"]["stay"]["ok"])
        self.assertEqual(payload["layers"]["stay"], [])
        self.assertIn("missing committed crosswalk", payload["status"]["stay"]["error"])

    def test_a_crosswalk_that_resolved_nothing_is_unavailable_not_a_zero(self):
        self.write_crosswalk([unresolved()], counts={"candidates": 1, "resolved": 0, "unresolved": 1})
        status = self.run_filler()["status"]["stay"]
        self.assertFalse(status["ok"])
        self.assertIn("resolved no establishment", status["error"])

    def test_the_step_preserves_the_layers_the_node_builder_already_wrote(self):
        self.module.OUTPUT_PATH.write_text(json.dumps({
            "generatedAt": "2026-12-06T22:00:00Z",
            "layers": {"museum": [{"id": "museum-1"}]},
            "status": {"museum": {"ok": True, "count": 1, "error": None}},
            "sources": {"museums": "https://datos.madrid.es/"},
        }), encoding="utf-8")
        self.write_crosswalk([resolved()])
        payload = self.run_filler()
        self.assertEqual(payload["generatedAt"], "2026-12-06T22:00:00Z")
        self.assertEqual(len(payload["layers"]["museum"]), 1)
        self.assertTrue(payload["status"]["museum"]["ok"])
        self.assertIn("alojamientos_turisticos", payload["sources"]["stays"])


if __name__ == "__main__":
    unittest.main()
