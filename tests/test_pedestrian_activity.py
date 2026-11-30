import importlib.util
import pathlib
import unittest


MODULE_PATH = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "build_pedestrian_activity.py"
SPEC = importlib.util.spec_from_file_location("build_pedestrian_activity", MODULE_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)


class PedestrianActivityBuilderTests(unittest.TestCase):
    def test_aggregates_permanent_counter_rows_inside_central_madrid(self):
        csv_text = """fecha;hora;identificador;peatones;device_id;Número_distrito;distrito;direccion;observaciones_direccion;latitude;longitude
01-01-2024;10:00;P1;100;D1;1;Centro;Gran Vía 1;;40.4160;-3.7030
01-01-2024;11:00;P1;200;D1;1;Centro;Gran Vía 1;;40.4160;-3.7030
02-01-2024;10:00;P2;300;D2;3;Retiro;Alcalá 100;;40.4210;-3.6800
02-01-2024;10:00;OUT;999;D3;99;Outside;Outside;;40.7000;-3.7000
"""
        parsed = MODULE.parse_pedestrian_csv(csv_text)
        self.assertEqual(parsed["stationCount"], 2)
        self.assertEqual(parsed["observationCount"], 3)
        self.assertEqual(parsed["dateMin"], "2024-01-01")
        self.assertEqual(parsed["dateMax"], "2024-01-02")

        p1 = next(station for station in parsed["stations"] if station["stationId"] == "P1")
        self.assertEqual(p1["name"], "Gran Vía 1")
        self.assertEqual(p1["district"], "Centro")
        self.assertEqual(p1["observationCount"], 2)
        self.assertEqual(p1["meanObserved"], 150.0)

    def test_accepts_spanish_coordinate_headers_and_decimal_commas(self):
        csv_text = """FECHA;HORA;IDENTIFICADOR;PEATONES;DISTRITO;DIRECCION;LATITUD;LONGITUD
03-02-2024;18:00;P3;450;CENTRO;Puerta del Sol;40,4169;-3,7035
"""
        parsed = MODULE.parse_pedestrian_csv(csv_text)
        self.assertEqual(parsed["stationCount"], 1)
        station = parsed["stations"][0]
        self.assertAlmostEqual(station["lat"], 40.4169)
        self.assertAlmostEqual(station["lon"], -3.7035)
        self.assertEqual(station["meanObserved"], 450.0)

    def test_parses_coordinate_and_date_shape_used_by_current_madrid_resource(self):
        # Real 2024 CKAN rows currently expose coordinates like
        # 40.417.386 / -3.707.141 and fecha with an attached hour.
        csv_text = """fecha;hora;identificador;peatones;device_id;Numero_distrito;distrito;direccion;observaciones_direccion;latitude;longitude
01/01/2024 0:00;0:00;PERM_PEA01_PM01;910;PERM_PEA01_PM01;1;Centro;Calle Arenal esquina San Martín;Calle peatonal;40.417.386;-3.707.141
"""
        parsed = MODULE.parse_pedestrian_csv(csv_text)
        self.assertEqual(parsed["stationCount"], 1)
        station = parsed["stations"][0]
        self.assertAlmostEqual(station["lat"], 40.417386)
        self.assertAlmostEqual(station["lon"], -3.707141)
        self.assertEqual(station["dateMin"], "2024-01-01")
        self.assertEqual(station["dateMax"], "2024-01-01")
        self.assertEqual(station["meanObserved"], 910.0)

    def test_accepts_current_ckan_datastore_record_shape(self):
        records = [
            {
                "_id": "1",
                "fecha": "01/01/2024 0:00",
                "hora": "0:00",
                "identificador": "PERM_PEA01_PM01",
                "peatones": "910",
                "device_id": "PERM_PEA01_PM01",
                "Numero_distrito": "1",
                "distrito": "Centro",
                "direccion": "Calle Arenal esquina San Martín",
                "observaciones_direccion": "Calle peatonal",
                "latitude": "40.417.386",
                "longitude": "-3.707.141",
            }
        ]
        normalized = [
            {
                MODULE.normalize_header(k): ("" if v is None else str(v).strip())
                for k, v in row.items()
            }
            for row in records
        ]
        parsed = MODULE.parse_pedestrian_rows(normalized)
        self.assertEqual(parsed["stationCount"], 1)
        self.assertEqual(parsed["observationCount"], 1)
        self.assertEqual(parsed["stations"][0]["meanObserved"], 910.0)

    def test_rejects_invalid_or_negative_counts_without_fabricating_values(self):
        csv_text = """fecha;hora;identificador;peatones;distrito;direccion;latitude;longitude
01-01-2024;10:00;BAD1;-1;Centro;Test;40.416;-3.703
01-01-2024;11:00;BAD2;not-a-number;Centro;Test;40.416;-3.703
"""
        parsed = MODULE.parse_pedestrian_csv(csv_text)
        self.assertEqual(parsed["stationCount"], 0)
        self.assertEqual(parsed["observationCount"], 0)
        self.assertEqual(parsed["rejectedRows"], 2)

    def test_unavailable_payload_names_a_portal_refusal_apart_from_other_failures(self):
        # WHY. The interface used to explain every unavailable snapshot as "a
        # local checkout carries no counter evidence", which is false on the
        # deployed site, where the build ran and the portal returned 403. The
        # artifact now carries the cause as a value the interface can translate.
        rejected = MODULE.unavailable_payload(
            "CKAN DataStore: HTTP Error 403: Forbidden; HTTP Error 403: Forbidden"
        )
        self.assertFalse(rejected["available"])
        self.assertEqual(rejected["unavailableReason"], "source_request_rejected")

        failed = MODULE.unavailable_payload(
            "source produced zero valid pedestrian stations inside the central-Madrid envelope"
        )
        self.assertEqual(failed["unavailableReason"], "source_request_failed")

        # The committed checkout stub keeps its own reason; the builder never
        # writes that one, because the builder only runs in a real deployment.
        self.assertEqual(MODULE.REASON_NOT_BUILT, "not_built_in_checkout")

        # An unavailable payload still carries no numeric evidence at all.
        for payload in (rejected, failed):
            self.assertEqual(payload["stations"], [])
            self.assertEqual(payload["stationCount"], 0)
            self.assertEqual(payload["observationCount"], 0)
            self.assertIsNone(payload["dateMin"])
            self.assertIsNone(payload["dateMax"])

    def test_unavailable_payload_keeps_every_failed_route(self):
        payload = MODULE.unavailable_payload(
            "CKAN DataStore: HTTP Error 403: Forbidden; HTTP Error 403: Forbidden",
            ["CKAN DataStore: HTTP Error 403: Forbidden"],
        )
        self.assertEqual(
            payload["source"]["retrievalErrors"],
            ["CKAN DataStore: HTTP Error 403: Forbidden"],
        )
        self.assertIsNone(payload["source"]["retrievalRoute"])
        # No argument means no claim about any route.
        self.assertEqual(MODULE.unavailable_payload("boom")["source"]["retrievalErrors"], [])

    def test_reason_classifier_reads_only_what_the_error_states(self):
        self.assertEqual(
            MODULE.classify_unavailable_reason("HTTP Error 403: Forbidden"),
            "source_request_rejected",
        )
        self.assertEqual(
            MODULE.classify_unavailable_reason("urllib.error.HTTPError: Forbidden"),
            "source_request_rejected",
        )
        self.assertEqual(MODULE.classify_unavailable_reason("timed out"), "source_request_failed")
        self.assertEqual(MODULE.classify_unavailable_reason(""), "source_request_failed")


if __name__ == "__main__":
    unittest.main()
