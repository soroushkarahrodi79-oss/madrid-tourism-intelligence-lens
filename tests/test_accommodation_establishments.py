"""The register-to-callejero accommodation crosswalk refuses to guess (#290).

These tests exercise the matcher as a pure function against a tiny synthetic
callejero, so they assert the RULE, not a particular edition of either source.
Every case here is a case where guessing would have produced a plausible point
on the map, and the rule must refuse it instead.
"""

from __future__ import annotations

import importlib.util
import pathlib
import unittest

MODULE_PATH = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "build_accommodation_establishments.py"
SPEC = importlib.util.spec_from_file_location("build_accommodation_establishments", MODULE_PATH)
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)


def address_point(clase, par, nombre, numero, *, ndp, kind="PORTAL", postal="28013",
                  lat="40°26'15.32'' N", lon="3°36'5.49'' W", utmx="440000,00", utmy="4474000,00"):
    return {
        "VIA_CLASE": clase, "VIA_PAR": par, "VIA_NOMBRE": nombre, "VIA_NOMBRE_ACENTOS": nombre,
        "NUMERO": numero, "TIPO_NDP": kind, "COD_NDP": ndp, "COD_POSTAL": postal,
        "DISTRITO": "1", "BARRIO": "6", "LATITUD": lat, "LONGITUD": lon,
        "UTMX_ETRS": utmx, "UTMY_ETRS": utmy,
    }


def register_row(via_tipo="CALLE", via_nombre="de la Chinchilla", numero="6", postal="28013",
                 tipo="HOTEL", signatura="HM-1"):
    return {
        "signatura": signatura, "alojamiento_tipo": tipo, "categoria": f"3-{tipo}",
        "denominacion": "PRUEBA", "via_tipo": via_tipo, "via_nombre": via_nombre,
        "numero": numero, "cdpostal": postal, "localidad": "Madrid",
    }


def index_of(*rows):
    index, _ = BUILDER.index_callejero(list(rows))
    return index


class ResolveTests(unittest.TestCase):
    def test_a_direct_portal_match_with_an_equal_postcode_resolves(self):
        index = index_of(address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111"))
        record = BUILDER.resolve(register_row(), index)
        self.assertEqual(record["state"], "RESOLVED")
        self.assertEqual(record["match_tier"], "portal/name_as_published")
        self.assertEqual(record["cod_ndp"], "111")
        self.assertEqual(record["coordinate_provenance"], "OFFICIAL_CALLEJERO_ADDRESS_POINT")
        self.assertAlmostEqual(record["lat"], 40.437589, places=5)
        self.assertAlmostEqual(record["lon"], -3.601525, places=5)

    def test_the_two_publishers_may_disagree_about_the_particle(self):
        # The register writes "de la Chinchilla"; the municipality writes
        # "DE CHINCHILLA". The name proper is the same name, and the
        # particle-free key is unique, so the match is admitted and SAYS which
        # tier it came from.
        index = index_of(address_point("CALLE", "DE", "CHINCHILLA", "6", ndp="111"))
        record = BUILDER.resolve(register_row(), index)
        self.assertEqual(record["state"], "RESOLVED")
        self.assertEqual(record["match_tier"], "portal/name_without_particle")

    def test_a_facade_point_is_used_only_when_no_portal_carries_the_address(self):
        facade = address_point("CALLE", "DE", "GOYA", "3", ndp="222", kind="FRENTE FACHADA")
        portal = address_point("CALLE", "DE", "GOYA", "3", ndp="333", kind="PORTAL")
        row = register_row(via_nombre="de Goya", numero="3")

        only_facade = BUILDER.resolve(row, index_of(facade))
        self.assertEqual(only_facade["state"], "RESOLVED")
        self.assertEqual(only_facade["match_tier"], "facade/name_as_published")
        self.assertEqual(only_facade["tipo_ndp"], "FRENTE FACHADA")

        with_portal = BUILDER.resolve(row, index_of(facade, portal))
        self.assertEqual(with_portal["match_tier"], "portal/name_as_published")
        self.assertEqual(with_portal["cod_ndp"], "333")

    def test_parcels_garages_and_gardens_are_never_an_establishment_address(self):
        for kind in ("PARCELA", "GARAJE", "JARDÍN/PARQUE"):
            index = index_of(address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111", kind=kind))
            record = BUILDER.resolve(register_row(), index)
            self.assertEqual(record["state"], "NO_OFFICIAL_ADDRESS_POINT", kind)
            self.assertIsNone(record["lat"])

    def test_a_postcode_that_disagrees_is_refused_rather_than_resolved(self):
        index = index_of(address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111", postal="28045"))
        record = BUILDER.resolve(register_row(postal="28013"), index)
        self.assertEqual(record["state"], "POSTCODE_DISAGREES")
        self.assertIsNone(record["cod_ndp"])

    def test_a_register_record_without_a_postcode_is_never_admitted_uncorroborated(self):
        # The key would have been unique. The second signal is missing, so the
        # record is reported, not placed.
        index = index_of(address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111"))
        record = BUILDER.resolve(register_row(postal=""), index)
        self.assertEqual(record["state"], "REGISTER_STATES_NO_POSTCODE")

    def test_co_located_points_are_accepted_within_the_tolerance_and_recorded(self):
        index = index_of(
            address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111", utmx="440000,00", utmy="4474000,00"),
            address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="112", utmx="440012,00", utmy="4474000,00"),
        )
        record = BUILDER.resolve(register_row(), index)
        self.assertEqual(record["state"], "RESOLVED")
        self.assertTrue(record["match_tier"].endswith("/clustered"))
        self.assertEqual(record["match_spread_m"], 12.0)

    def test_points_further_apart_than_the_tolerance_are_refused_not_averaged(self):
        index = index_of(
            address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111", utmx="440000,00", utmy="4474000,00"),
            address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="112", utmx="440200,00", utmy="4474000,00"),
        )
        record = BUILDER.resolve(register_row(), index)
        self.assertEqual(record["state"], "OFFICIAL_POINTS_MORE_THAN_30_M_APART")
        self.assertIsNone(record["lat"])

    def test_an_unmapped_street_type_is_reported_never_guessed(self):
        index = index_of(address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111"))
        record = BUILDER.resolve(register_row(via_tipo="SENDA"), index)
        self.assertEqual(record["state"], "STREET_TYPE_NOT_IN_CLOSED_TABLE")

    def test_an_address_that_is_not_a_plain_number_is_not_interpolated(self):
        index = index_of(address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111"))
        for numero in ("S/N", "8-10", "3,500", ""):
            record = BUILDER.resolve(register_row(numero=numero), index)
            self.assertEqual(record["state"], "NO_PLAIN_STREET_NUMBER", numero)

    def test_a_street_the_official_callejero_does_not_have_stays_unresolved(self):
        index = index_of(address_point("CALLE", "DE", "PUENTEARENAS", "4", ndp="111"))
        record = BUILDER.resolve(register_row(via_nombre="PUENTEAREAS", numero="4"), index)
        self.assertEqual(record["state"], "NO_OFFICIAL_ADDRESS_POINT")

    def test_every_unresolved_state_the_matcher_can_emit_is_declared(self):
        # The artefact's metadata lists the residual states. A state the matcher
        # can produce but the contract does not name would be invisible.
        index = index_of(address_point("CALLE", "DE LA", "CHINCHILLA", "6", ndp="111"))
        rows = [
            register_row(via_tipo="SENDA"), register_row(numero="S/N"), register_row(postal=""),
            register_row(via_nombre="OTRA CALLE"), register_row(postal="28045"),
        ]
        seen = {BUILDER.resolve(row, index)["state"] for row in rows}
        self.assertTrue(seen.issubset(set(BUILDER.UNRESOLVED_STATES)), seen)


class UniverseTests(unittest.TestCase):
    def test_the_residential_universes_are_named_with_their_reasons(self):
        self.assertIn("VIVIENDAS DE USO TU", BUILDER.RESIDENTIAL_UNIVERSES)
        self.assertIn("CASA HUESPEDES", BUILDER.RESIDENTIAL_UNIVERSES)
        self.assertIn("300694", BUILDER.RESIDENTIAL_UNIVERSES["VIVIENDAS DE USO TU"])
        self.assertIn("private dwelling", BUILDER.RESIDENTIAL_UNIVERSES["CASA HUESPEDES"])

    def test_the_street_type_table_is_closed_and_maps_onto_official_classes(self):
        # Every value must be a class the official callejero actually publishes.
        official = {
            "ACCESO", "AUTOPISTA", "AUTOVIA", "AVENIDA", "BULEVAR", "CALLE", "CALLEJON", "CAMINO",
            "CARRERA", "CARRETERA", "COSTANILLA", "CUESTA", "ESCALINATA", "GALERIA", "GLORIETA",
            "PARTICULAR", "PASADIZO", "PASAJE", "PASEO", "PISTA", "PLAZA", "PLAZUELA", "PUENTE",
            "RONDA", "TRAVESIA",
        }
        self.assertTrue(set(BUILDER.VIA_CLASE.values()).issubset(official))

    def test_a_register_category_without_a_filter_option_falls_to_other_not_to_a_hotel(self):
        self.assertEqual(BUILDER.STAY_KIND["HOTEL"], "hotel")
        self.assertEqual(BUILDER.STAY_KIND["PENSION"], "guest")
        self.assertEqual(BUILDER.STAY_KIND["HOSTERIAS"], "other")
        self.assertNotIn("VIVIENDAS DE USO TU", BUILDER.STAY_KIND)


class CoordinateTests(unittest.TestCase):
    def test_degrees_minutes_seconds_are_read_with_their_hemisphere(self):
        self.assertAlmostEqual(BUILDER.dms_to_decimal("40°26'15.32'' N"), 40.437589, places=6)
        self.assertAlmostEqual(BUILDER.dms_to_decimal("3°36'5.49'' W"), -3.601525, places=6)
        self.assertIsNone(BUILDER.dms_to_decimal(""))
        self.assertIsNone(BUILDER.dms_to_decimal("40.4209"))


if __name__ == "__main__":
    unittest.main()
