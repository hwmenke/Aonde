#!/usr/bin/env python3
"""Amostra pontos em terra (Natural Earth 110m) para o globo de rotas.

Foco: Américas + borda Europa/Ibéria (LIS). Saída compacta: lista intercalada
de lat/lon ×100 como int16 (JSON). Público: domínio público (Natural Earth).
"""
from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.ops import unary_union
from shapely.prepared import prep

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "voos3d" / "land-dots.json"
SRC = Path("/tmp/ne_110m_land.geojson")

# Caixas de interesse (lat_min, lat_max, lon_min, lon_max, densidade relativa)
BOXES = [
    (-56, 15, -85, -30, 1.35),   # América do Sul (mais densa)
    (7, 55, -130, -52, 1.0),     # América do Norte
    (5, 25, -100, -58, 0.9),     # América Central / Caribe
    (35, 52, -12, 8, 0.85),      # Europa Ocidental / Ibéria
    (28, 38, -18, -5, 0.5),      # NW África (costa)
]

TARGET = 5200  # ~ pontos; cabe confortável em <60 KB


def load_land():
    data = json.loads(SRC.read_text(encoding="utf-8"))
    geoms = [shape(f["geometry"]) for f in data["features"] if f.get("geometry")]
    return prep(unary_union(geoms))


def sample(land, n: int) -> list[tuple[float, float]]:
    # Peso por área da caixa × densidade
    weights = []
    for lat0, lat1, lon0, lon1, dens in BOXES:
        area = abs(lat1 - lat0) * abs(lon1 - lon0) * dens
        weights.append(area)
    total = sum(weights)
    quotas = [max(40, int(n * w / total)) for w in weights]

    pts: list[tuple[float, float]] = []
    rng = random.Random(42)
    for (lat0, lat1, lon0, lon1, _d), quota in zip(BOXES, quotas):
        got = 0
        tries = 0
        limit = quota * 80
        while got < quota and tries < limit:
            tries += 1
            lat = rng.uniform(lat0, lat1)
            lon = rng.uniform(lon0, lon1)
            if land.contains(Point(lon, lat)):
                pts.append((round(lat, 2), round(lon, 2)))
                got += 1
    # Dedup aproximado
    seen = set()
    unique = []
    for lat, lon in pts:
        key = (int(lat * 20), int(lon * 20))
        if key in seen:
            continue
        seen.add(key)
        unique.append((lat, lon))
    rng.shuffle(unique)
    return unique[:n]


def pack(pts: list[tuple[float, float]]) -> dict:
    # Intercalado lat,lon ×100 → int16 range
    flat: list[int] = []
    for lat, lon in pts:
        flat.append(int(round(lat * 100)))
        flat.append(int(round(lon * 100)))
    return {
        "scale": 100,
        "n": len(pts),
        "bbox": [-56, 55, -130, 8],
        "src": "Natural Earth 110m land (public domain)",
        "dots": flat,
    }


def main() -> int:
    if not SRC.exists():
        print(f"missing {SRC}", file=sys.stderr)
        return 1
    land = load_land()
    pts = sample(land, TARGET)
    payload = pack(pts)
    raw = json.dumps(payload, separators=(",", ":"))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(raw + "\n", encoding="utf-8")
    print(f"wrote {OUT} points={payload['n']} bytes={OUT.stat().st_size}")
    if OUT.stat().st_size > 60_000:
        print("WARNING: exceeds 60KB", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
