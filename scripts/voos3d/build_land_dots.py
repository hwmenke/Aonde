#!/usr/bin/env python3
"""Amostra terra (Natural Earth 110m) para o globo de rotas.

Gera, num JSON compacto:
  - dots: preenchimento pontilhado (Américas + Ibéria, costa da SA mais densa)
  - coasts: anéis de costa simplificados (mundo, SA mais detalhada)
  - mask: bitmap 1-bit equiretangular 360×180 (silhueta de continentes)

Público: domínio público (Natural Earth).
"""
from __future__ import annotations

import base64
import json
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
    (-56, 15, -85, -30, 1.55),  # América do Sul (mais densa)
    (7, 55, -130, -52, 0.85),  # América do Norte
    (5, 25, -100, -58, 0.75),  # América Central / Caribe
    (35, 52, -12, 8, 0.7),  # Europa Ocidental / Ibéria
    (28, 38, -18, -5, 0.4),  # NW África (costa)
]

TARGET_DOTS = 2800
SENTINEL = 32767
MASK_W, MASK_H = 360, 180
BUDGET = 72_000  # silhueta + costa valem o extra vs. só pontos


def load_land():
    data = json.loads(SRC.read_text(encoding="utf-8"))
    geoms = [shape(f["geometry"]) for f in data["features"] if f.get("geometry")]
    union = unary_union(geoms)
    return union, prep(union)


def sample_dots(land, n: int) -> list[tuple[float, float]]:
    weights = []
    for lat0, lat1, lon0, lon1, dens in BOXES:
        weights.append(abs(lat1 - lat0) * abs(lon1 - lon0) * dens)
    total = sum(weights)
    quotas = [max(30, int(n * w / total)) for w in weights]

    pts: list[tuple[float, float]] = []
    rng = random.Random(42)
    for (lat0, lat1, lon0, lon1, _d), quota in zip(BOXES, quotas):
        got = 0
        tries = 0
        limit = quota * 90
        while got < quota and tries < limit:
            tries += 1
            lat = rng.uniform(lat0, lat1)
            lon = rng.uniform(lon0, lon1)
            if land.contains(Point(lon, lat)):
                pts.append((round(lat, 2), round(lon, 2)))
                got += 1
    seen = set()
    unique = []
    for lat, lon in pts:
        key = (int(lat * 16), int(lon * 16))
        if key in seen:
            continue
        seen.add(key)
        unique.append((lat, lon))
    rng.shuffle(unique)
    return unique[:n]


def _ring_in_sa(coords: list[tuple[float, float]]) -> bool:
    for lon, lat in coords:
        if -56 <= lat <= 15 and -85 <= lon <= -30:
            return True
    return False


def _ring_in_americas(coords: list[tuple[float, float]]) -> bool:
    for lon, lat in coords:
        if -56 <= lat <= 55 and -130 <= lon <= -30:
            return True
    return False


def extract_coasts(union) -> list[list[tuple[float, float]]]:
    """Anéis exteriores simplificados. SA mais densa; Antártida pulada."""
    rings: list[list[tuple[float, float]]] = []
    geoms = list(union.geoms) if union.geom_type == "MultiPolygon" else [union]
    for geom in geoms:
        if geom.is_empty or geom.area < 0.4:
            continue
        # Pula Antártida (média de lat < -60).
        cent = geom.centroid
        if cent.y < -60:
            continue
        coords = list(geom.exterior.coords)
        sample = [(float(x), float(y)) for x, y in coords[:: max(1, len(coords) // 12)]]
        if _ring_in_sa(sample):
            simp = geom.simplify(0.22, preserve_topology=True)
        elif _ring_in_americas(sample):
            simp = geom.simplify(0.4, preserve_topology=True)
        else:
            simp = geom.simplify(0.85, preserve_topology=True)
        if simp.is_empty:
            continue
        parts = list(simp.geoms) if simp.geom_type == "MultiPolygon" else [simp]
        for part in parts:
            ring = [(round(lat, 2), round(lon, 2)) for lon, lat in part.exterior.coords]
            if len(ring) < 4:
                continue
            # Fecha o anel.
            if ring[0] != ring[-1]:
                ring.append(ring[0])
            rings.append(ring)
    return rings


def raster_mask(land) -> bytes:
    """1-bit, row-major, norte no topo, bit 7 = pixel 0 de cada byte."""
    bits = bytearray((MASK_W * MASK_H + 7) // 8)
    for y in range(MASK_H):
        lat = 90.0 - (y + 0.5) * 180.0 / MASK_H
        for x in range(MASK_W):
            lon = -180.0 + (x + 0.5) * 360.0 / MASK_W
            if land.contains(Point(lon, lat)):
                i = y * MASK_W + x
                bits[i >> 3] |= 1 << (7 - (i & 7))
    return bytes(bits)


def pack(dots, coasts, mask_bytes) -> dict:
    flat_dots: list[int] = []
    for lat, lon in dots:
        flat_dots.append(int(round(lat * 100)))
        flat_dots.append(int(round(lon * 100)))
    flat_coasts: list[int] = []
    for ring in coasts:
        if flat_coasts:
            flat_coasts.append(SENTINEL)
        for lat, lon in ring:
            flat_coasts.append(int(round(lat * 100)))
            flat_coasts.append(int(round(lon * 100)))
    return {
        "scale": 100,
        "n": len(dots),
        "bbox": [-56, 55, -130, 8],
        "src": "Natural Earth 110m land (public domain)",
        "dots": flat_dots,
        "coasts": flat_coasts,
        "mask": {
            "w": MASK_W,
            "h": MASK_H,
            "b64": base64.b64encode(mask_bytes).decode("ascii"),
        },
    }


def main() -> int:
    if not SRC.exists():
        print(f"missing {SRC}", file=sys.stderr)
        return 1
    union, land = load_land()
    dots = sample_dots(land, TARGET_DOTS)
    coasts = extract_coasts(union)
    mask = raster_mask(land)
    payload = pack(dots, coasts, mask)
    raw = json.dumps(payload, separators=(",", ":"))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(raw + "\n", encoding="utf-8")
    size = OUT.stat().st_size
    print(
        f"wrote {OUT} dots={payload['n']} coast_rings={len(coasts)} "
        f"coast_vals={len(payload['coasts'])} mask={MASK_W}x{MASK_H} bytes={size}"
    )
    if size > BUDGET:
        print(f"WARNING: exceeds {BUDGET} bytes", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
