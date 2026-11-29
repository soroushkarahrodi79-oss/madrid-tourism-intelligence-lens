"""Unit tests for the Network Evidence builder's pure logic (standard library only).

Covers the classification, the robustness rule, the denominator ledger (the
check that would have caught the 23.84 % / 1,754 inconsistency), the variant
validity rule, the threshold summary partition, the barrier-hint geometry and
the publication boundary of the committed manifest.
"""

import importlib.util
import json
import pathlib
import unittest

REPO = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("build_network_evidence", REPO / "scripts" / "build_network_evidence.py")
B = importlib.util.module_from_spec(spec)
spec.loader.exec_module(B)


class Classify(unittest.TestCase):
    def test_inclusive_thresholds(self):
        self.assertEqual(B.classify("MEASURED", 500.0, 500.0, 500), B.IN_BOTH)
        self.assertEqual(B.classify("MEASURED", 500.0, 500.001, 500), B.GAP)
        self.assertEqual(B.classify("MEASURED", 500.001, 900.0, 500), B.OUTSIDE)

    def test_unmeasured_is_never_outside_or_gap(self):
        for state in ("NOT_SNAPPED", "UNREACHABLE"):
            self.assertEqual(B.classify(state, 10.0, None, 500), B.NOT_EVALUABLE)
            self.assertEqual(B.classify(state, 9000.0, None, 500), B.NOT_EVALUABLE)
        self.assertEqual(B.classify("MEASURED", 10.0, None, 500), B.NOT_EVALUABLE)


class Robustness(unittest.TestCase):
    def test_robust_only_when_every_variant_agrees(self):
        self.assertEqual(B.robustness(B.GAP, {"a": B.GAP, "b": B.GAP}), B.ROBUST)
        self.assertEqual(B.robustness(B.GAP, {"a": B.GAP, "b": B.IN_BOTH}), B.SENSITIVE)

    def test_unmeasured_variant_makes_it_sensitive(self):
        self.assertEqual(B.robustness(B.GAP, {"a": B.GAP, "b": B.NOT_EVALUABLE}), B.SENSITIVE)

    def test_not_evaluable_baseline_stays_not_evaluable(self):
        self.assertEqual(B.robustness(B.NOT_EVALUABLE, {"a": B.GAP}), B.NOT_EVALUABLE)


class Ledger(unittest.TestCase):
    def rows(self, not_snapped, unreachable, measured):
        return ([{"state": "NOT_SNAPPED"}] * not_snapped + [{"state": "UNREACHABLE"}] * unreachable
                + [{"state": "MEASURED"}] * measured)

    def test_strict_pedestrian_populations(self):
        # Published pilot, strict_pedestrian: 2,651 total, 1,754 not snapped,
        # 897 snapped of which 265 unreachable, 632 measured (23.84 % of 2,651).
        ledger = B.origin_ledger(self.rows(1754, 265, 632))
        self.assertEqual(ledger["origins_total"], 2651)
        self.assertEqual(ledger["origins_snapped"], 897)
        self.assertEqual(B.pct(ledger["origins_measured"], ledger["origins_total"]), 23.84)
        self.assertEqual(B.pct(ledger["origins_snapped"], ledger["origins_total"]), 33.84)

    def test_ledger_rejects_a_population_that_does_not_add_up(self):
        # Treating the 897 snapped origins as "measured" is exactly the error the
        # check exists to stop.
        with self.assertRaises(ValueError):
            B.check_ledger({"origins_total": 2651, "origins_not_snapped": 1754, "origins_snapped": 897,
                            "origins_unreachable": 265, "origins_measured": 897})
        with self.assertRaises(ValueError):
            B.check_ledger({"origins_total": 2651, "origins_not_snapped": 1754, "origins_snapped": 900,
                            "origins_unreachable": 268, "origins_measured": 632})

    def test_variant_validity_uses_a1_and_a3(self):
        strict = B.origin_ledger(self.rows(1754, 265, 632))
        ok, why = B.variant_is_valid(strict)
        self.assertFalse(ok)
        self.assertIn("A1", why)
        snap15 = B.origin_ledger(self.rows(148, 6, 2497))
        self.assertFalse(B.variant_is_valid(snap15)[0])
        baseline = B.origin_ledger(self.rows(9, 6, 2636))
        self.assertTrue(B.variant_is_valid(baseline)[0])
        a3_only = B.origin_ledger(self.rows(0, 6, 94))  # 100 % snapped, 6 % unmeasured
        ok, why = B.variant_is_valid(a3_only)
        self.assertFalse(ok)
        self.assertIn("A3", why)


class Summary(unittest.TestCase):
    def portal(self, cls, rob=B.ROBUST):
        return {"classes": {"500": cls}, "robustness": {"500": rob if cls != B.NOT_EVALUABLE else B.NOT_EVALUABLE}}

    def test_partition_and_denominators(self):
        portals = ([self.portal(B.IN_BOTH)] * 6 + [self.portal(B.GAP)] * 3 + [self.portal(B.GAP, B.SENSITIVE)]
                   + [self.portal(B.OUTSIDE)] * 2 + [self.portal(B.NOT_EVALUABLE)] * 2)
        s = B.threshold_summary(portals, 500)
        self.assertEqual(s["origins_total"], 14)
        self.assertEqual(s["origins_evaluable"], 12)
        self.assertEqual(s["within_by_straight_line"], 10)
        self.assertEqual(s["gap"], 4)
        self.assertEqual(s["robust"][B.GAP] + s["sensitive"][B.GAP], s["gap"])
        self.assertEqual(s["gap_share_of_straight_line_inside_pct"], 40.0)
        self.assertEqual(s["gap_share_of_evaluable_pct"], 33.33)
        self.assertEqual(s["origins_not_evaluable"] + s["origins_evaluable"], s["origins_total"])


class Geometry(unittest.TestCase):
    def test_segment_intersection(self):
        self.assertTrue(B.segments_intersect((0, 0), (10, 10), (0, 10), (10, 0)))
        self.assertFalse(B.segments_intersect((0, 0), (10, 0), (0, 1), (10, 1)))   # parallel
        self.assertTrue(B.segments_intersect((0, 0), (10, 0), (5, 0), (5, 5)))    # touching
        self.assertFalse(B.segments_intersect((0, 0), (1, 1), (5, 5), (6, 7)))     # disjoint
        self.assertTrue(B.segments_intersect((0, 0), (10, 0), (2, 0), (4, 0)))     # collinear overlap

    def test_barrier_hints_only_for_crossed_lines(self):
        road = {"kind": B.HINT_EXCLUDED_ROAD, "highway": "motorway", "label": "M-30",
                "coords": [(5, -10), (5, 10)], "bbox": (5, -10, 5, 10)}
        far = {"kind": B.HINT_EXCLUDED_ROAD, "highway": "trunk", "label": None,
               "coords": [(50, -10), (50, 10)], "bbox": (50, -10, 50, 10)}
        hints = B.barrier_hints((0, 0), (10, 0), [road, far])
        self.assertEqual(hints, [{"kind": B.HINT_EXCLUDED_ROAD, "highway": "motorway", "label": "M-30"}])
        self.assertEqual(B.barrier_hints((0, 0), (4, 0), [road, far]), [])

    def test_barrier_way_rule(self):
        self.assertEqual(B.is_barrier_way({"highway": "motorway"}), B.HINT_EXCLUDED_ROAD)
        self.assertIsNone(B.is_barrier_way({"highway": "motorway", "tunnel": "yes"}))
        self.assertIsNone(B.is_barrier_way({"highway": "trunk", "bridge": "yes"}))
        # foot=no carriageway with mapped sidewalks is a tagging convention, not a barrier.
        self.assertIsNone(B.is_barrier_way({"highway": "residential", "foot": "no", "sidewalk": "both"}))

    def test_calle_del_tercio_is_the_negative_reference(self):
        # The exact tags of OSM way 553693538 (Calle del Tercio) in the archived extract.
        tercio = {"foot": "no", "highway": "residential", "lanes": "2", "name": "Calle del Tercio",
                  "oneway": "no", "sidewalk": "both", "surface": "asphalt"}
        self.assertIsNone(B.is_barrier_way(tercio))

    def test_fase_1b_barrier_kinds(self):
        self.assertEqual(B.is_barrier_way({"railway": "rail"}), B.HINT_RAILWAY)
        self.assertIsNone(B.is_barrier_way({"railway": "rail", "bridge": "yes"}))
        self.assertIsNone(B.is_barrier_way({"railway": "subway"}))
        self.assertEqual(B.is_barrier_way({"waterway": "river"}), B.HINT_WATERWAY)
        self.assertIsNone(B.is_barrier_way({"waterway": "river", "tunnel": "culvert"}))
        self.assertEqual(B.is_barrier_way({"barrier": "fence"}), B.HINT_FENCE_WALL)
        self.assertEqual(B.is_barrier_way({"barrier": "wall"}), B.HINT_FENCE_WALL)

    def test_queries_are_pinned_to_one_osm_state(self):
        bbox = {"south": 40.37, "west": -3.75, "north": 40.40, "east": -3.71}
        for query in (B.highway_query(bbox), B.barrier_query(bbox)):
            self.assertIn(f'[date:"{B.OSM_DATE}"]', query)
        self.assertEqual(B.OSM_DATE, "2026-11-16T17:20:19Z")
        self.assertEqual(B.AREAS[0], B.REFERENCE_AREA)


class PublicationBoundary(unittest.TestCase):
    def test_manifest_carries_no_osm_derived_values(self):
        manifest = json.loads((REPO / "data" / "network" / "manifest.json").read_text(encoding="utf-8"))
        text = json.dumps(manifest)
        for forbidden in ("portals", "network_m", "euclid_m", "summary_by_threshold", "barrier_hints"):
            self.assertNotIn(forbidden, text)
        for area in manifest["areas"]:
            self.assertEqual(area["publication_status"], "LOCAL_ONLY")
            self.assertTrue(area["artifact_path"].startswith("data/network/local/"))
            self.assertRegex(area["artifact_sha256"], r"^[0-9a-f]{64}$")

    def test_local_artifacts_are_git_ignored(self):
        ignore = (REPO / ".gitignore").read_text(encoding="utf-8").splitlines()
        self.assertIn("data/network/local/", [line.strip() for line in ignore])

    def test_canonical_bytes_are_order_independent(self):
        self.assertEqual(B.canonical_bytes({"b": 1, "a": [2, {"d": 3, "c": 4}]}),
                         B.canonical_bytes({"a": [2, {"c": 4, "d": 3}], "b": 1}))


if __name__ == "__main__":
    unittest.main()
