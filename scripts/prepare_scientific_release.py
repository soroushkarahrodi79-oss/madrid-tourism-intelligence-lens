"""Build the reviewed software ZIP and its checksum from a committed Git tree."""

from argparse import ArgumentParser
import hashlib
import io
from pathlib import Path
import subprocess
from zipfile import ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "madrid-urban-evidence-lens-1.0.0"
REQUIRED = {
    "CITATION.cff",
    "LICENSE",
    "docs/RELEASE_V1_0_0_PROPOSAL.md",
    "index.html",
    "package-lock.json",
    "scripts/build_network_reach_graph.py",
}
RUNTIME_INPUTS = (
    "data/accommodation",
    "data/callejero",
    "data/destination",
    "data/geography",
    "data/hati_assets.json",
    "data/hati_provenance.json",
    "data/hospitality-commercial-context.json",
    "data/network/manifest.json",
    "data/network/reach",
    "data/network/summary_1b.json",
    "data/pedestrian_activity.json",
    "data/planning",
    "data/population",
    "data/snapshot_poi.json",
    "data/snapshot_provenance.json",
    "data/socioeconomic",
    "data/source_registry.json",
)


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def checksum(content, filename):
    return f"{hashlib.sha256(content).hexdigest()}  {filename}\n"


def runtime_manifest(commit):
    paths = git("ls-tree", "-r", "--name-only", commit, "--", *RUNTIME_INPUTS)
    return "".join(
        checksum(git("show", f"{commit}:{path}"), path)
        for path in paths.decode("utf-8").splitlines()
    )


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("revision", help="Commit or tag in a Git checkout")
    parser.add_argument("output", type=Path, help="Directory for the ZIP and its SHA-256")
    args = parser.parse_args()
    commit = git("rev-parse", "--verify", "--end-of-options", args.revision + "^{commit}").decode().strip()
    with ZipFile(io.BytesIO(git("archive", "--format=zip", commit))) as source:
        entries = [item for item in source.infolist() if not item.is_dir()]
        names = {item.filename for item in entries}
        unexpected = {
            name for name in names
            if name.startswith(("data/", "discover/", "urban-what-if/"))
            or (name.startswith("research/") and name not in {
                "research/network_accessibility_pilot/pilot_common.py",
                "research/network_accessibility_pilot/run_pilot.py",
            })
        }
        if unexpected or not REQUIRED <= names:
            parser.error(f"unexpected archive contents: {sorted(unexpected)}; missing: {sorted(REQUIRED - names)}")
        contents = {item.filename: source.read(item) for item in entries}

    contents["RELEASE_COMMIT"] = f"{commit}\n".encode()
    contents["RUNTIME_INPUTS.sha256"] = runtime_manifest(commit).encode()
    contents["MANIFEST.sha256"] = "".join(
        checksum(contents[name], name) for name in sorted(contents)
    ).encode()

    args.output.mkdir(parents=True, exist_ok=True)
    target = args.output / f"{PACKAGE}.zip"
    with ZipFile(target, "w") as archive:
        # Fixed ZIP metadata (writestr defaults to the current time).
        for name in sorted(contents):
            member = ZipInfo(f"{PACKAGE}/{name}")
            member.create_system = 3  # Unix file mode, including on Windows.
            member.external_attr = 0o100644 << 16
            archive.writestr(member, contents[name])

    digest = checksum(target.read_bytes(), target.name)
    target.with_suffix(".zip.sha256").write_text(digest, encoding="utf-8", newline="\n")
    print(digest, end="")


if __name__ == "__main__":
    main()
