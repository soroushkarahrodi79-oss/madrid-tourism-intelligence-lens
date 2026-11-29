"""Network Evidence Fase 1B — pre-registered validation sample and PNOA review sheets (LOCAL tool).

Implements the sampling protocol committed in docs/NETWORK_EVIDENCE_V1.md §11:
at 500 m, per area, seed 20261129, order by sha256("20261129:<portal id>"):
3 robust gaps, 1 sensitive gap, 1 within-both, 1 not evaluable (all if fewer).

For each sampled portal it requests one PNOA orthophoto (IGN WMS
pnoa-ma, OI.OrthoimageCoverage, CC BY 4.0 scne.es) around the portal and its
straight-line-nearest IDB, and overlays:
  red line      the straight segment portal -> straight-line-nearest IDB
  yellow lines  the OSM highway ways of the area extract (the modelled network's source)
  cyan lines    mapped railways / motorways / rivers / fences / walls (barrier extract)
  white dot     the portal; black triangle the IDB (published coordinate)

Output (git-ignored, data/network/local/validation/): one PNG sheet per area and
validation_sample_1b.json. The sheets carry OSM-derived geometry: local only.
The review itself is a visual reading of orthoimagery by the agent, recorded
separately; it is NOT field verification.

Usage: python scripts/network_evidence_validation_sheets.py
"""

from __future__ import annotations

import hashlib
import io
import json
import pathlib
import sys
import urllib.request

REPO = pathlib.Path(__file__).resolve().parents[1]
LOCAL = REPO / "data" / "network" / "local"
OUT = LOCAL / "validation"
SEED = "20261129"
THRESHOLD = "500"
STRATA = (("GAP_ROBUST", 3), ("GAP_SENSITIVE", 1), ("IN_BOTH", 1), ("NOT_EVALUABLE", 1))
WMS = ("https://www.ign.es/wms-inspire/pnoa-ma?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=OI.OrthoimageCoverage"
       "&STYLES=&CRS=EPSG:25830&BBOX={minx:.1f},{miny:.1f},{maxx:.1f},{maxy:.1f}&WIDTH={w}&HEIGHT={h}&FORMAT=image/jpeg")
PANEL = 420


def stratum(portal: dict) -> str:
    cls, rob = portal["classes"][THRESHOLD], portal["robustness"][THRESHOLD]
    if cls == "GAP":
        return "GAP_ROBUST" if rob == "ROBUST" else "GAP_SENSITIVE"
    return cls


def sample(portals: list[dict]) -> list[dict]:
    """Pure: the pre-registered sample (deterministic order by seeded hash)."""
    order = sorted(portals, key=lambda p: hashlib.sha256(f"{SEED}:{p['id']}".encode()).hexdigest())
    picked = []
    for name, n in STRATA:
        picked += [dict(p, stratum=name) for p in [q for q in order if stratum(q) == name][:n]]
    return picked


def main() -> int:
    import pyproj  # noqa: PLC0415
    from PIL import Image, ImageDraw  # noqa: PLC0415

    fwd = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:25830", always_xy=True).transform
    manifest = json.loads((REPO / "data" / "network" / "manifest.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    record = {"schema": "network-evidence-validation-sample/1", "seed": SEED, "threshold_m": int(THRESHOLD), "areas": {}}
    for entry in manifest["areas"]:
        code = entry["id"].split(":")[1]
        artifact = json.loads((REPO / entry["artifact_path"]).read_text(encoding="utf-8"))
        facilities = {f["id"]: f for f in artifact["facilities"]}
        cache = LOCAL / "cache" / f"area-{code}"
        hw = json.loads((cache / "osm_highway_extract.json").read_text(encoding="utf-8"))
        br = json.loads((cache / "osm_barriers_area.json").read_text(encoding="utf-8"))

        def ways(osm):
            nodes = {e["id"]: fwd(e["lon"], e["lat"]) for e in osm["elements"] if e["type"] == "node"}
            return [[nodes[n] for n in e.get("nodes", []) if n in nodes] for e in osm["elements"] if e["type"] == "way"]
        hw_lines, br_lines = ways(hw), ways(br)

        picked = sample(artifact["portals"])
        panels = []
        for p in picked:
            px, py = fwd(p["lon"], p["lat"])
            f = facilities[p["euclid_facility"]]
            fx, fy = fwd(f["lon"], f["lat"])
            cx, cy = (px + fx) / 2, (py + fy) / 2
            half = max(abs(px - fx), abs(py - fy)) / 2 + 60
            box = (cx - half, cy - half, cx + half, cy + half)
            url = WMS.format(minx=box[0], miny=box[1], maxx=box[2], maxy=box[3], w=PANEL, h=PANEL)
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "madrid-urban-evidence-lens-research"}), timeout=60) as r:
                img = Image.open(io.BytesIO(r.read())).convert("RGB")
            draw = ImageDraw.Draw(img)

            def to_px(x, y):
                return ((x - box[0]) / (box[2] - box[0]) * PANEL, (box[3] - y) / (box[3] - box[1]) * PANEL)
            for line in hw_lines:
                if len(line) > 1 and any(box[0] <= x <= box[2] and box[1] <= y <= box[3] for x, y in line):
                    draw.line([to_px(*c) for c in line], fill=(255, 214, 10), width=1)
            for line in br_lines:
                if len(line) > 1 and any(box[0] <= x <= box[2] and box[1] <= y <= box[3] for x, y in line):
                    draw.line([to_px(*c) for c in line], fill=(0, 230, 255), width=2)
            draw.line([to_px(px, py), to_px(fx, fy)], fill=(255, 40, 40), width=3)
            ax, ay = to_px(px, py)
            draw.ellipse([ax - 6, ay - 6, ax + 6, ay + 6], fill=(255, 255, 255), outline=(0, 0, 0), width=2)
            bx, by = to_px(fx, fy)
            draw.polygon([(bx, by - 8), (bx - 7, by + 6), (bx + 7, by + 6)], fill=(0, 0, 0), outline=(255, 255, 255))
            net = "-" if p["network_m"] is None else f"{p['network_m']:.0f} m"
            label = f"{len(panels) + 1}. {p['stratum']} {p['id']} recta {p['euclid_m']:.0f} m red {net}"
            draw.rectangle([0, 0, PANEL, 18], fill=(0, 0, 0))
            draw.text((4, 3), label, fill=(255, 255, 255))
            panels.append(img)
        sheet = Image.new("RGB", (PANEL * 3, PANEL * ((len(panels) + 2) // 3)), (40, 40, 40))
        for i, img in enumerate(panels):
            sheet.paste(img, ((i % 3) * PANEL, (i // 3) * PANEL))
        sheet.save(OUT / f"sheet-{code}.png")
        record["areas"][code] = [{"panel": i + 1, "id": p["id"], "stratum": p["stratum"], "address": p["address"],
                                  "euclid_m": p["euclid_m"], "network_m": p["network_m"], "state": p["state"],
                                  "barrier_hints": p["barrier_hints"], "dissent_500": p.get("dissent", {}).get(THRESHOLD, [])}
                                 for i, p in enumerate(picked)]
        print(code, entry["name"], [p["stratum"] for p in picked], flush=True)
    (OUT / "validation_sample_1b.json").write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
