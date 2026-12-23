"""What a rebuild of the ámbito state does when an official file is lost or damaged.

These tests run the real ``build()`` of ``scripts/build_ambito_development_state.py``
from the first catalogue call to the last write. They need no network, no xlrd and
no workbook, so the test workflow runs them on both Windows and Ubuntu.

The four workbooks a rebuild needs are not in Git. The committed artifact keeps every
row it published from them, verbatim and with its source row, so the sheets are laid
out again from those records. This proves how the builder reacts to the catalogue. It
does NOT prove that the official XLS files say what the artifact says: that check
needs the files themselves and xlrd 2.0.2.

The contracts these defend:

  * Four files are indispensable: the published edition and the previous edition of
    the K7 pair, for S1 and S2. Without any of them the rebuild stops.
  * A rebuild that stops writes nothing.
  * A file that nothing pins never stops the rebuild and is never published.
  * The same bytes of the same resource give the same artifact, whatever day they are
    downloaded again. The same bytes under another resource are another retrieval.
  * A local copy is reported as a local copy, never as a check of the remote file.
  * A stop names its real cause, and no local path reaches the written files.
"""

import contextlib
import datetime
import errno
import hashlib
import importlib.util
import io
import json
import pathlib
import sys
import tempfile
import types
import unittest
import unittest.mock

ROOT = pathlib.Path(__file__).resolve().parents[1]
PLANNING = ROOT / "data" / "planning"
STATE_NAME, META_NAME = "madrid_ambito_state.json", "madrid_ambito_state.meta.json"

_spec = importlib.util.spec_from_file_location("ambito_state_builder", ROOT / "scripts" / "build_ambito_development_state.py")
BUILDER = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(BUILDER)

STATE = json.loads((PLANNING / STATE_NAME).read_text(encoding="utf-8"))
PAIR = STATE["change_detection"]
EMPTY, TEXT, NUMBER, DATE = 0, 1, 2, 3
DOWNLOADED_AT = "2031-01-01T00:00:00Z"  # later than any recorded retrieval
CONSULTED_AT = "2031-02-02T00:00:00Z"  # the builder's clock during a test rebuild
LOCAL_FOLDER = "/Users/someone/cache"  # where a real download would leave the file
REGISTRY = json.loads((ROOT / "data" / "source_registry.json").read_text(encoding="utf-8"))
REGISTERED = next(source for source in REGISTRY["sources"] if source["id"] == "planning_ambito_state")

# The files no rebuild can do without, by family and side of the K7 pair.
INDISPENSABLE = {(family, side): PAIR[side]["families"][family] for family in ("S1", "S2") for side in ("previous", "current")}
FAMILY_OF_PACKAGE = {spec["package"]: family for family, spec in BUILDER.FAMILIES.items()}


def excel_serial(day):
    return float((datetime.date.fromisoformat(day) - datetime.date(1899, 12, 30)).days)


def number_cell(cell):
    if cell["state"] == "PUBLISHED":
        return NUMBER, cell["value"]
    if cell["state"] == "NOT_PUBLISHED_NON_NUMERIC":
        # S1 records that the surface was text, not which text. A marker stands for it.
        return TEXT, cell.get("source_text", "text not kept in the artifact")
    return EMPTY, ""


def s1_rows(edition):
    for code, record in edition["records"].items():
        yield record["source_row"], {
            "Ámbito": code, "Nombre": record["denomination"], "Codigo_Distrito": record["district_code"],
            "Distrito": record["district_name"], "Uso Característico": record["characteristic_use"],
            "Superficie (m²)": number_cell(record["surface"]),
            "Estado del desarrollo a fecha": (NUMBER, excel_serial(edition["reference_date"])),
            **{column: record["source_verbatim"]["phase_values"][key] for key, column in BUILDER.PHASE_FIELDS},
        }


def s2_rows(edition):
    for code, records in edition["records"].items():
        for record in records:
            yield record["source_row"], {
                "COD_AMBITO": code, "AMBITO": record["denomination"], "COD_DISTRITO": record["district_code"],
                "DISTRITO": record["district_name"], "SITUACION DEL ÁMBITO": record["situacion"],
                "OBSERVACIONES": record["observaciones"],
                "ESTADO DEL DESARROLLO A FECHA": (NUMBER, excel_serial(edition["reference_date"])),
                **{column: number_cell(record["use_classes"][key]) for key, column in BUILDER.USE_CLASSES},
            }


class Workbook:
    """One sheet with the rows of a published edition, at their published positions."""

    datemode = 0

    def __init__(self, edition):
        header = BUILDER.S1_EXPECTED_COLUMNS if edition["family"] == "S1" else BUILDER.S2_EXPECTED_COLUMNS
        rows = dict((s1_rows if edition["family"] == "S1" else s2_rows)(edition))
        self.ncols, self.nrows = len(header), max(rows) + 1
        self.cells = [[(TEXT, name) for name in header]]
        for index in range(1, self.nrows):
            published = rows.get(index, {})
            row = [published.get(name) or (EMPTY, "") for name in header]
            self.cells.append([cell if isinstance(cell, tuple) else (TEXT, cell) for cell in row])

    def sheet_names(self):
        return ["one"]

    def sheet_by_index(self, _index):
        return self

    def row_values(self, index):
        return [value for _type, value in self.cells[index]]

    def cell_type(self, row, column):
        return self.cells[row][column][0]

    def cell_value(self, row, column):
        return self.cells[row][column][1]


WORKBOOKS = {key: Workbook(edition) for key, edition in INDISPENSABLE.items()}


def served(edition, workbook):
    """What the catalogue serves for one published file."""
    return {"family": edition["family"], "resource_id": edition["resource_id"], "url": edition["resource_url"],
            "description": edition["resource_description"], "reference_date": edition["reference_date_month"],
            "sha256": edition["sha256"], "bytes": edition["bytes"], "schema_era": edition["schema_era"],
            "schema_fingerprint": edition["schema_fingerprint"],
            "ole2": {"created": edition["published_at_timestamp"], "modified": edition["ole2_modified"]}, "workbook": workbook}


def unpinned(family, month):
    """A readable edition that nothing pins, with the content of the published one."""
    base = served(INDISPENSABLE[family, "current"], WORKBOOKS[family, "current"])
    return {**base, "resource_id": f"{family}-{month}", "url": f"https://example.invalid/{family}-{month}",
            "reference_date": month, "sha256": hashlib.sha256(f"{family} {month}".encode()).hexdigest()}


# Ways in which a file is lost. Each one returns what the catalogue serves instead.
def withdrawn(_file):
    return []


def cannot_be_downloaded(file):
    return [{**file, "fetch_error": OSError("HTTP 404")}]


def not_a_workbook(file):
    return [{**file, "sha256": hashlib.sha256(b"not a workbook").hexdigest(), "open_error": ValueError("not a BIFF8 file")}]


def replaced_by_other_bytes(file):
    # Same resource, date, columns and values: only the fingerprint gives it away.
    return [{**file, "sha256": "d" * 64}]


def pinned_bytes_that_do_not_open(file):
    return [{**file, "open_error": ValueError("not a BIFF8 file")}]


LOSSES = (withdrawn, cannot_be_downloaded, not_a_workbook, replaced_by_other_bytes, pinned_bytes_that_do_not_open)


class Catalogue:
    """The official catalogue and its files, in place of the Gate L network helpers."""

    def __init__(self, files):
        self.files = {file["resource_id"]: file for file in files}

    def package_show(self, package):
        return FAMILY_OF_PACKAGE[package]

    def xls_editions(self, family):
        return [file for file in self.files.values() if file["family"] == family]

    def fetch(self, _url, resource_id, _suffix):
        file = self.files[resource_id]
        if "fetch_error" in file:
            raise file["fetch_error"]
        copy = {"url": file["url"], "retrieved_at": DOWNLOADED_AT, "from_cache": False, **file.get("copy", {})}
        return {"cache_path": f"{LOCAL_FOLDER}/{resource_id}", "resource_id": resource_id, "bytes": file["bytes"],
                "sha256": file["sha256"], "http_last_modified": "a later header", **copy}

    def open_workbook(self, path):
        file = self.files[path.name]
        if "open_error" in file:
            raise file["open_error"]
        return types.SimpleNamespace(file=file, datemode=0, sheet_names=file["workbook"].sheet_names,
                                     sheet_by_index=file["workbook"].sheet_by_index)

    def ole2_timestamps(self, path):
        return self.files[path.name]["ole2"]

    @staticmethod
    def cell_text(value):
        return "" if value is None else str(value)

    # -- the Gate L edition audit
    @staticmethod
    def reference_date_of(workbook, _description):
        return {"reference_date": workbook.file["reference_date"], "reference_date_method": "IN_FILE"}

    @staticmethod
    def schema_signature(workbook):
        return {"schema_fingerprint": workbook.file["schema_fingerprint"], "sheet_count": 1, "schema_era": workbook.file["schema_era"]}

    @staticmethod
    def classify_era(_family, signature):
        return signature["schema_era"]


XLRD = types.SimpleNamespace(
    XL_CELL_NUMBER=NUMBER, XL_CELL_DATE=DATE,
    xldate_as_datetime=lambda serial, _mode: datetime.datetime(1899, 12, 30) + datetime.timedelta(days=serial))


def contents(folder):
    return {path.name: path.read_bytes() for path in sorted(folder.iterdir())}


class RebuildCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="planning-rebuild-")
        self.addCleanup(folder.cleanup)
        self.out = pathlib.Path(folder.name)
        for path in PLANNING.iterdir():
            if path.is_file():
                (self.out / path.name).write_bytes(path.read_bytes())

    def catalogue(self, lost=None, how=None, extra=()):
        files = [*extra]
        for key, edition in INDISPENSABLE.items():
            file = served(edition, WORKBOOKS[key])
            files += how(file) if key == lost else [file]
        return files

    def rebuild(self, files):
        catalogue, log = Catalogue(files), io.StringIO()
        with unittest.mock.patch.object(BUILDER, "_require_gate_l", lambda: (catalogue, catalogue)), \
                unittest.mock.patch.object(BUILDER, "now", lambda: CONSULTED_AT), \
                unittest.mock.patch.dict(sys.modules, {"xlrd": XLRD}), contextlib.redirect_stdout(log):
            BUILDER.build(self.out, PLANNING / "madrid_ambitos.geojson")
        return log.getvalue()

    def assert_published_artifact_is_kept(self):
        """The rebuilt artifact, byte for byte, before the K7 audit step adds ``audits``."""
        def text(state):
            return json.dumps(state, ensure_ascii=False, separators=(",", ":")) + "\n"
        committed = (PLANNING / STATE_NAME).read_text(encoding="utf-8")
        self.assertEqual(text(STATE), committed, "the committed artifact is in the builder's own form")
        expected = text({**STATE, "change_detection": {**PAIR, "audits": None}})
        # A plain comparison: a unittest diff of two 3 MB lines would never finish.
        self.assertTrue((self.out / STATE_NAME).read_bytes() == expected.encode("utf-8"), "the artifact changed")

    def meta(self):
        return json.loads((self.out / META_NAME).read_text(encoding="utf-8"))

    def check(self, family):
        return self.meta()["edition_selection"]["catalogue_check"][family]

    def stop_message(self, files):
        """The message of a rebuild that must stop, after checking that it wrote nothing."""
        before = contents(self.out)
        with self.assertRaises(SystemExit) as caught:
            self.rebuild(files)
        self.assertTrue(contents(self.out) == before, "a rebuild that stops must not write")
        return str(caught.exception)


class IndispensableFiles(RebuildCase):
    """Without a pinned file the rebuild stops, and what was published stays as it was."""

    def assert_stops_without_writing(self, side, message):
        for family in ("S1", "S2"):
            for how in LOSSES:
                with self.subTest(family=family, side=side, loss=how.__name__):
                    before = contents(self.out)
                    with self.assertRaises(SystemExit) as caught:
                        self.rebuild(self.catalogue((family, side), how))
                    self.assertIn(message, str(caught.exception))
                    self.assertIn(family, str(caught.exception))
                    self.assertTrue(contents(self.out) == before, "a rebuild that stops must not write")

    def test_the_published_edition_lost_or_damaged_stops_the_rebuild_without_writing(self):
        self.assert_stops_without_writing("current", "never replaced by another edition")

    def test_the_previous_edition_that_K7_compares_stops_the_rebuild_without_writing(self):
        self.assert_stops_without_writing("previous", "K7 pin")

    def test_a_newer_edition_does_not_stand_in_for_a_lost_published_one(self):
        for family in ("S1", "S2"):
            with self.subTest(family=family):
                message = self.stop_message(self.catalogue((family, "current"), withdrawn, extra=[unpinned(family, "2026-07")]))
                # Without this text the test would also pass when July is chosen and K7 stops later.
                self.assertIn(f"{family}: the published edition", message)
                self.assertIn("never replaced by another edition", message)

    def test_the_publication_and_K7_pin_the_same_current_edition(self):
        # The four indispensable files are only four while both pins agree.
        for family, pin in BUILDER.published_pins().items():
            self.assertEqual(BUILDER.K7_PINNED_PAIR[family]["current"][1], pin["sha256"])
            self.assertEqual({side: sha for side, (_day, sha) in BUILDER.K7_PINNED_PAIR[family].items()},
                             {side: INDISPENSABLE[family, side]["sha256"] for side in ("previous", "current")})


class OtherFiles(RebuildCase):
    """Files that nothing pins are reported. They neither stop the rebuild nor get published."""

    def test_the_same_files_downloaded_again_leave_the_artifact_identical(self):
        self.rebuild(self.catalogue())
        self.assert_published_artifact_is_kept()
        self.assertEqual(self.check("S1")["catalogue_consulted_at"], CONSULTED_AT)

    def test_an_unreadable_file_that_nothing_pins_is_reported_and_changes_nothing(self):
        for family in ("S1", "S2"):
            for month in ("2026-07", "2024-01"):  # newer and older than the published edition
                for how in (cannot_be_downloaded, not_a_workbook):
                    with self.subTest(family=family, month=month, loss=how.__name__):
                        file = unpinned(family, month)
                        log = self.rebuild(self.catalogue(extra=how(file)))
                        self.assert_published_artifact_is_kept()
                        self.assertIn(f"{family} NOT ADOPTED {file['resource_id']}", log)
                        reported = self.check(family)["unreadable"]
                        self.assertEqual([item["resource_id"] for item in reported], [file["resource_id"]])

    def test_a_readable_newer_edition_is_reported_and_january_stays_published(self):
        log = self.rebuild(self.catalogue(extra=[unpinned("S1", "2026-07"), unpinned("S2", "2026-07")]))
        self.assert_published_artifact_is_kept()
        for family, key in (("S1", "development_state"), ("S2", "available_buildability")):
            self.assertIn(f"{family} NOT ADOPTED {family}-2026-07", log)
            rebuilt = json.loads((self.out / STATE_NAME).read_text(encoding="utf-8"))["editions"][key]
            self.assertEqual(rebuilt["reference_date"], "2026-01-01")

    def test_a_reissue_with_the_date_of_a_pinned_edition_is_reported_as_not_adopted(self):
        for family in ("S1", "S2"):
            for month in ("2026-01", "2025-07"):  # the published edition and the previous one of K7
                with self.subTest(family=family, month=month):
                    reissue = {**unpinned(family, month), "resource_id": f"{family}-reissue"}
                    log = self.rebuild(self.catalogue(extra=[reissue]))
                    self.assert_published_artifact_is_kept()
                    self.assertIn(f"{family} NOT ADOPTED {family}-reissue", log)
                    self.assertEqual([(item["resource_id"], item["sha256"], item["reason"]) for item in self.check(family)["not_adopted"]],
                                     [(f"{family}-reissue", reissue["sha256"], "SAME_REFERENCE_DATE_OTHER_BYTES")])

    def test_the_resource_id_counterexample_survives_an_unreadable_edition(self):
        committed = json.loads((PLANNING / META_NAME).read_text(encoding="utf-8"))["edition_selection"]["resource_id_heuristic_would_select"]
        for family in ("S1", "S2"):
            january_2025 = {**unpinned(family, "2025-01"), "resource_id": committed[family]["resource_id"]}
            for how, measured in ((lambda file: [file], True), (cannot_be_downloaded, False)):
                with self.subTest(family=family, measured=measured):
                    self.rebuild(self.catalogue(extra=how(january_2025)))
                    record = self.meta()["edition_selection"]["resource_id_heuristic_would_select"][family]
                    self.assertEqual((record["resource_id"], record["reference_date"], record["is_the_selected_edition"]),
                                     (committed[family]["resource_id"], "2025-01", False))
                    self.assertIs(record["measured_in_this_rebuild"], measured)


class WhatWasChecked(RebuildCase):
    """Three different facts: when the catalogue was read, when a file was retrieved, and from where its bytes came."""

    def test_a_local_copy_is_not_presented_as_a_check_of_the_remote_file(self):
        def from_local_copy(file):
            return [{**file, "copy": {"from_cache": True, "retrieved_at": "2026-12-22T00:00:00Z"}}]
        for family in ("S1", "S2"):
            with self.subTest(family=family):
                log = self.rebuild(self.catalogue((family, "current"), from_local_copy))
                self.assert_published_artifact_is_kept()
                check = self.check(family)
                self.assertEqual(check["catalogue_consulted_at"], CONSULTED_AT)
                seen = {item["sha256"]: (item["bytes_from"], item["bytes_retrieved_at"]) for item in check["pinned_files"]}
                self.assertEqual(seen, {
                    INDISPENSABLE[family, "current"]["sha256"]: ("LOCAL_COPY", "2026-12-22T00:00:00Z"),
                    INDISPENSABLE[family, "previous"]["sha256"]: ("DOWNLOADED_IN_THIS_REBUILD", DOWNLOADED_AT)})
                resource = INDISPENSABLE[family, "current"]["resource_id"]
                self.assertIn(f"{family} LOCAL COPY {resource}: retrieved 2026-12-22T00:00:00Z, the remote file was not requested", log)
                self.assertNotIn("checked_at", check)

    def test_a_local_copy_from_another_address_is_not_joined_to_the_catalogue_address(self):
        def stale(file):
            return [{**file, "copy": {"from_cache": True, "url": "https://example.invalid/old"}}]
        for key in INDISPENSABLE:
            with self.subTest(key=key):
                message = self.stop_message(self.catalogue(key, stale))
                self.assertIn("the local copy came from another address", message)

    def test_the_same_bytes_under_another_resource_do_not_inherit_the_old_retrieval(self):
        moves = {"resource_id": "203200-99-moved", "url": "https://example.invalid/moved"}
        for (family, side), published in INDISPENSABLE.items():
            for field, value in moves.items():
                with self.subTest(family=family, side=side, field=field):
                    self.rebuild(self.catalogue((family, side), lambda file: [{**file, field: value}]))
                    rebuilt = json.loads((self.out / STATE_NAME).read_text(encoding="utf-8"))["change_detection"][side]["families"][family]
                    self.assertEqual(rebuilt["sha256"], published["sha256"])
                    self.assertEqual((rebuilt["retrieved_at"], rebuilt["http_last_modified"]), (DOWNLOADED_AT, "a later header"))
                    # The deployment gate compares these with the registry, so the move needs a review.
                    registered = REGISTERED["change_detection"]["editions"][side][family]
                    self.assertNotEqual([rebuilt[key] for key in ("resource_id", "resource_url", "retrieved_at")],
                                        [registered[key] for key in ("resource_id", "resource_url", "retrieved_at")])


class Diagnosis(RebuildCase):
    """A stop says what happened to the file, and does not send the reader to the pins without a reason."""

    def test_the_cause_of_a_lost_pinned_file_is_named(self):
        def refused(file):
            error = OSError("404 Client Error")
            error.response = types.SimpleNamespace(status_code=404)
            return [{**file, "fetch_error": error}]
        expected = ((refused, "could not be read (OSError, HTTP 404)"), (pinned_bytes_that_do_not_open, "could not be read (ValueError)"),
                    (withdrawn, "is no longer in the catalogue"), (replaced_by_other_bytes, "has other bytes (dddddddddddd)"))
        for (family, side), edition in INDISPENSABLE.items():
            for how, text in expected:
                with self.subTest(family=family, side=side, loss=how.__name__):
                    message = self.stop_message(self.catalogue((family, side), how))
                    self.assertIn(f"{edition['resource_id']} {text}", message)
                    self.assertEqual("the pins need no change" in message, "could not be read" in text)

    def test_other_bytes_in_a_local_copy_are_not_blamed_on_the_publisher(self):
        def damaged_copy(file):
            return [{**file, "sha256": "d" * 64, "copy": {"from_cache": True}}]
        message = self.stop_message(self.catalogue(("S1", "current"), damaged_copy))
        self.assertIn("in the local copy", message)

    def test_the_same_pinned_bytes_listed_twice_name_both_entries(self):
        message = self.stop_message(self.catalogue(("S1", "current"), lambda file: [file, {**file, "resource_id": "S1-copy"}]))
        self.assertIn("203200-15-desarrollo-ambitos, S1-copy", message)

    def test_the_whole_error_is_printed_for_whoever_runs_the_rebuild(self):
        log = self.rebuild(self.catalogue(extra=not_a_workbook(unpinned("S1", "2026-07"))))
        self.assertIn("S1 COULD NOT READ S1-2026-07: ValueError: not a BIFF8 file", log)

    def test_no_local_path_reaches_the_written_files(self):
        path = f"{LOCAL_FOLDER}/x.xls"
        errors = (FileNotFoundError(errno.ENOENT, "No such file or directory", path), PermissionError(errno.EACCES, f"cannot open {path}"),
                  ValueError(f"cannot open {path}"))
        for error in errors:
            with self.subTest(error=type(error).__name__):
                self.rebuild(self.catalogue(extra=[{**unpinned("S1", "2026-07"), "fetch_error": error}]))
                self.assertIn(type(error).__name__, self.check("S1")["unreadable"][0]["error"])
                for name in (STATE_NAME, META_NAME):
                    self.assertNotIn("someone", (self.out / name).read_text(encoding="utf-8"))


class PinsThatDisagree(RebuildCase):
    def test_moving_only_the_publication_pin_stops_before_writing_a_mixed_artifact(self):
        july = unpinned("S1", "2026-07")
        pins = BUILDER.published_pins()
        moved = {**pins, "S1": {**pins["S1"], "sha256": july["sha256"], "snapshot_identity": f"S1:2026-07:{july['sha256'][:12]}"}}
        with unittest.mock.patch.object(BUILDER, "published_pins", lambda: moved):
            message = self.stop_message(self.catalogue(extra=[july]))
        self.assertIn("S1: the published edition and the current edition of K7 are pinned to different files", message)


if __name__ == "__main__":
    unittest.main()
