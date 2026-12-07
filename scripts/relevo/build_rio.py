#!/usr/bin/env python3
"""Pipeline offline do "Rio em relevo".

Baixa o DEM Terrarium (AWS Open Data, zoom 13) e os mapas da Library of
Congress já espelhados no Wikimedia Commons, alinha cada folha ao recorte
Web Mercator e grava os assets de public/relevo/. Não roda no request.

Requer Pillow e NumPy (pip install pillow numpy). Os arquivos grandes de
origem ficam em cache em /tmp/relevo; o que o site serve é o recorte.
"""

from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "relevo"
CACHE = Path("/tmp/relevo")
UA = "AondeRelevo/0.1 (educational historic-map pilot; +https://github.com/hwmenke/Aonde)"

# Recorte ~13 km, Botafogo entre o Corcovado e a boca da baía, para caber
# Cristo, Pão de Açúcar, Arpoador, Santa Teresa, o Centro e o MAC.
CENTER_LAT = -22.948
CENTER_LON = -43.180
HALF_KM = 6.6
ZOOM = 13
DEM_PX = 512
MAP_PX = 2048
MAP_MOVEL = 1024

# NT 04 (claro) e NT 10 (escuro), os mesmos hex de src/render/paleta.js.
DUNE = np.array([241, 221, 184], np.float32)
INDIGO = np.array([44, 36, 86], np.float32)
MARSH = np.array([4, 24, 27], np.float32)
CORAL = np.array([255, 86, 59], np.float32)
AGUA_CLARA = np.array([58, 74, 120], np.float32)
AGUA_ESCURA = np.array([6, 28, 36], np.float32)
PAPEL = np.array([236, 226, 206], np.uint8)

# Marcos com coordenada publicada (Wikidata). O pixel é a leitura na folha
# baixada (largura 3840). A transformação é uma similaridade (rotação, escala
# única e translação): planta cadastral, sem perspectiva forte.
MARCOS = {
    "1867": {
        "arquivo": "Nova planta da cidade do Rio de Janeiro. LOC 2003682769.jpg",
        "url": "https://commons.wikimedia.org/wiki/Special:FilePath/Nova%20planta%20da%20cidade%20do%20Rio%20de%20Janeiro.%20LOC%202003682769.jpg?width=3840",
        "cache": "1867.jpg",
        "pontos": [
            {"nome": "Morro do Corcovado", "px": 908, "py": 896, "lat": -22.9525, "lon": -43.211666666667, "fonte": "Wikidata Q506938"},
            {"nome": "Mosteiro de São Bento", "px": 3330, "py": 1805, "lat": -22.8970349, "lon": -43.178051, "fonte": "Wikidata Q2820360"},
            {"nome": "Ilha das Cobras", "px": 3450, "py": 2110, "lat": -22.895833333333, "lon": -43.171666666667, "fonte": "Wikidata Q5997836"},
        ],
    },
    "1900": {
        "arquivo": "Planta da cidade do Rio de Janeiro LOC 2012593122.jpg",
        "url": "https://commons.wikimedia.org/wiki/Special:FilePath/Planta%20da%20cidade%20do%20Rio%20de%20Janeiro%20LOC%202012593122.jpg?width=3840",
        "cache": "1900.jpg",
        "pontos": [
            {"nome": "Pão de Açúcar", "px": 345, "py": 1290, "lat": -22.949444444444, "lon": -43.156666666667, "fonte": "Wikidata Q210722"},
            {"nome": "Morro da Urca", "px": 455, "py": 1455, "lat": -22.95094, "lon": -43.16471, "fonte": "Wikidata Q22030730"},
        ],
    },
    "1941": {
        "arquivo": "Central area map of the city of Rio de Janeiro LOC 2012593121.jpg",
        "url": "https://commons.wikimedia.org/wiki/Special:FilePath/Central%20area%20map%20of%20the%20city%20of%20Rio%20de%20Janeiro%20LOC%202012593121.jpg?width=3840",
        "cache": "1941.jpg",
        "pontos": [
            {"nome": "Mosteiro de São Bento", "px": 2260, "py": 2185, "lat": -22.8970349, "lon": -43.178051, "fonte": "Wikidata Q2820360"},
            {"nome": "Ilha Fiscal", "px": 1745, "py": 2660, "lat": -22.896902, "lon": -43.166404, "fonte": "Wikidata Q985128"},
            {"nome": "Ilha das Cobras", "px": 1985, "py": 2505, "lat": -22.895833333333, "lon": -43.171666666667, "fonte": "Wikidata Q5997836"},
        ],
    },
}

# Texto dos marcadores copiado dos pontos do guia (src/render/aondeContent.js).
# Coordenadas: Wikidata, conferidas no build e gravadas no CREDITS.md.
MARCADORES = [
    {"n": 1, "nome": "Copacabana e Ipanema", "lat": -22.967033, "lon": -43.180697, "diaDoRoteiro": 1,
     "texto": "Calçadão de ponta a ponta; posto 9 em Ipanema é o point.", "fonte": "Wikidata Q202730"},
    {"n": 1, "nome": "Pedra do Arpoador", "lat": -22.990556, "lon": -43.191667, "diaDoRoteiro": 1,
     "texto": "O pôr do sol que a cidade inteira aplaude, entre as duas praias.", "fonte": "Wikidata Q775787"},
    {"n": 2, "nome": "Cristo Redentor", "lat": -22.951916, "lon": -43.210464, "diaDoRoteiro": 2,
     "texto": "Van oficial do Cosme Velho; vá no primeiro horário.", "fonte": "Wikidata Q79961"},
    {"n": 2, "nome": "Santa Teresa e Escadaria Selarón", "lat": -22.915406, "lon": -43.179414, "diaDoRoteiro": 2,
     "texto": "Bondinho, ateliês e os degraus de azulejo do Jorge Selarón.", "fonte": "Wikidata Q2200939"},
    {"n": 3, "nome": "Pão de Açúcar", "lat": -22.949444, "lon": -43.156667, "diaDoRoteiro": 3,
     "texto": "Dois teleféricos até 396 m; suba uma hora antes do pôr do sol.", "fonte": "Wikidata Q210722"},
    {"n": 3, "nome": "Centro histórico", "lat": -22.908987, "lon": -43.176666, "diaDoRoteiro": 3,
     "texto": "Theatro Municipal, Cinelândia e a Confeitaria Colombo art nouveau.", "fonte": "Wikidata Q1968538"},
    {"n": 4, "nome": "Jardim Botânico", "lat": -22.9675, "lon": -43.223889, "diaDoRoteiro": 4,
     "texto": "Aleia das palmeiras imperiais e o jardim dos beija-flores.", "fonte": "Wikidata Q45242"},
    {"n": 5, "nome": "MAC de Niterói", "lat": -22.907778, "lon": -43.126111, "diaDoRoteiro": 5,
     "texto": "O disco voador do Niemeyer com a mais bela vista da orla do Rio.", "fonte": "Wikidata Q1573239"},
]


def baixar(url: str, destino: Path) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    if destino.exists() and destino.stat().st_size > 1000:
        return
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as resp, destino.open("wb") as out:
        out.write(resp.read())


def lonlat_para_px(lon: float, lat: float, z: int = ZOOM) -> tuple[float, float]:
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n * 256.0
    lat_r = math.radians(lat)
    y = (1.0 - math.log(math.tan(lat_r) + 1.0 / math.cos(lat_r)) / math.pi) / 2.0 * n * 256.0
    return x, y


def moldura() -> dict:
    mpp = 156543.03392 * math.cos(math.radians(CENTER_LAT)) / (2 ** ZOOM)
    half = HALF_KM * 1000.0 / mpp
    cx, cy = lonlat_para_px(CENTER_LON, CENTER_LAT)
    return {"mpp": mpp, "half": half, "x0": cx - half, "y0": cy - half, "lado": half * 2.0}


def uv_de(lat: float, lon: float, mol: dict) -> tuple[float, float]:
    gx, gy = lonlat_para_px(lon, lat)
    return (gx - mol["x0"]) / mol["lado"], (gy - mol["y0"]) / mol["lado"]


def tile_xy(gx: float) -> int:
    return int(math.floor(gx / 256.0))


def montar_dem(mol: dict) -> tuple[np.ndarray, np.ndarray]:
    """Devolve (altura em metros no recorte 512, máscara de água)."""
    x0, y0, lado = mol["x0"], mol["y0"], mol["lado"]
    tx0, tx1 = tile_xy(x0), tile_xy(x0 + lado)
    ty0, ty1 = tile_xy(y0), tile_xy(y0 + lado)
    grade = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256, 3), np.uint8)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            nome = CACHE / "dem" / f"{ZOOM}-{tx}-{ty}.png"
            baixar(
                f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{tx}/{ty}.png",
                nome,
            )
            tile = np.asarray(Image.open(nome).convert("RGB"))
            grade[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = tile
    origem_x = tx0 * 256
    origem_y = ty0 * 256
    # Amostra o recorte direto no grid do tile, sem passar pelo perfil de cor.
    xs = origem_x + (np.linspace(0.0, 1.0, DEM_PX, endpoint=False) + 0.5 / DEM_PX) * lado
    ys = origem_y + (np.linspace(0.0, 1.0, DEM_PX, endpoint=False) + 0.5 / DEM_PX) * lado
    # Índice local.
    ix = np.clip(np.rint(xs - origem_x).astype(int), 0, grade.shape[1] - 1)
    iy = np.clip(np.rint(ys - origem_y).astype(int), 0, grade.shape[0] - 1)
    amostra = grade[iy[:, None], ix[None, :]]
    r = amostra[:, :, 0].astype(np.float32)
    g = amostra[:, :, 1].astype(np.float32)
    b = amostra[:, :, 2].astype(np.float32)
    altura = (r * 256.0 + g + b / 256.0) - 32768.0
    agua = altura < 0.0
    return altura.astype(np.float32), agua


def codificar_terrarium(altura: np.ndarray) -> Image.Image:
    v = np.clip(altura + 32768.0, 0, 65535)
    r = np.floor(v / 256.0).astype(np.uint8)
    g = np.floor(np.mod(v, 256.0)).astype(np.uint8)
    b = np.floor(np.clip(v - np.floor(v), 0, 0.999) * 256.0).astype(np.uint8)
    return Image.fromarray(np.dstack([r, g, b]), "RGB")


def relevo_sombreado(altura: np.ndarray, agua: np.ndarray, escuro: bool) -> Image.Image:
    h = np.maximum(altura, 0.0)
    mpp = (HALF_KM * 2000.0) / h.shape[0]
    dy, dx = np.gradient(h, mpp)
    inclinacao = np.arctan(np.hypot(dx, dy))
    aspecto = np.arctan2(-dx, dy)
    zenite = math.radians(48.0)
    azimute = math.radians(315.0)
    hs = np.cos(zenite) * np.cos(inclinacao) + np.sin(zenite) * np.sin(inclinacao) * np.cos(azimute - aspecto)
    hs = np.clip(hs, 0.0, 1.0)
    hs = 0.38 + 0.62 * hs
    pico = float(np.percentile(h[~agua], 98)) if np.any(~agua) else 1.0
    t = np.clip(h / max(pico, 1.0), 0.0, 1.0) ** 0.72
    if escuro:
        # O brejo é a terra. O coral só acende a crista iluminada, senão o
        # maciço vira um campo de lava.
        terra = np.array([12, 46, 44], np.float32)
        base = MARSH * (1.0 - 0.55 * t)[..., None] + terra * (0.55 * t)[..., None]
        luz = (0.42 + 0.58 * hs)[..., None]
        realce = np.clip((hs - 0.78) / 0.22, 0.0, 1.0) * (0.25 + 0.75 * t)
        rgb = base * luz * (1.0 - 0.55 * realce)[..., None] + CORAL * (0.55 * realce)[..., None]
    else:
        base = DUNE * (1.0 - t)[..., None] + INDIGO * t[..., None]
        rgb = base * hs[..., None]
    rgb = np.clip(rgb, 0, 255)
    agua_cor = AGUA_ESCURA if escuro else AGUA_CLARA
    rgb[agua] = agua_cor
    return Image.fromarray(rgb.astype(np.uint8), "RGB")


def similaridade(pontos: list[dict], mol: dict) -> tuple[np.ndarray, list[dict]]:
    """Mínimos quadrados: pixel da folha -> pixel da moldura MAP_PX.

    u = a x - b y + tx
    v = b x + a y + ty
    """
    linhas = []
    alvos = []
    for p in pontos:
        u, v = uv_de(p["lat"], p["lon"], mol)
        u *= MAP_PX
        v *= MAP_PX
        x, y = float(p["px"]), float(p["py"])
        linhas.append([x, -y, 1.0, 0.0])
        linhas.append([y, x, 0.0, 1.0])
        alvos.append(u)
        alvos.append(v)
    coef, *_ = np.linalg.lstsq(np.array(linhas, np.float64), np.array(alvos, np.float64), rcond=None)
    a, b, tx, ty = coef
    erros = []
    for p in pontos:
        u, v = uv_de(p["lat"], p["lon"], mol)
        u *= MAP_PX
        v *= MAP_PX
        x, y = float(p["px"]), float(p["py"])
        pu = a * x - b * y + tx
        pv = b * x + a * y + ty
        du = pu - u
        dv = pv - v
        metros = math.hypot(du, dv) * (HALF_KM * 2000.0 / MAP_PX)
        erros.append({**p, "erro_m": round(metros, 1), "du_px": round(du, 2), "dv_px": round(dv, 2)})
    return coef, erros


def inversa_pil(coef: np.ndarray) -> tuple[float, float, float, float, float, float]:
    """Coeficientes PIL (saída -> folha) da similaridade folha -> moldura."""
    a, b, tx, ty = coef
    # [u] = [ a -b] [x] + [tx]
    # [v]   [ b  a] [y]   [ty]
    det = a * a + b * b
    if det < 1e-12:
        raise RuntimeError("similaridade degenerada")
    # x = ( a (u-tx) + b (v-ty) ) / det
    # y = ( -b (u-tx) + a (v-ty) ) / det
    ia, ib = a / det, b / det
    ic = (-a * tx - b * ty) / det
    id_, ie = -b / det, a / det
    iff = (b * tx - a * ty) / det
    return (ia, ib, ic, id_, ie, iff)


def aplicar_mascaras(im: Image.Image, ano: str) -> Image.Image:
    """Tira legenda e cartela, que não são território, antes de entortar a folha."""
    im = im.convert("RGB")
    w, h = im.size
    caixas = {
        # Explicação à esquerda, rodapé e a cartela do título sobre a baía.
        "1867": [(0, 0, 620, h), (0, 2560, w, h), (1680, 2140, 3000, 2560)],
        # Título e legenda nas margens da folha cadastral.
        "1900": [(0, 0, w, 180)],
        # Legenda em coluna na margem e a cartela "Central area map".
        "1941": [(0, 0, 520, h)],
    }
    papel = (236, 226, 206)
    agua = (118, 146, 128)
    desenho = ImageDraw.Draw(im)
    for x0, y0, x1, y1 in caixas.get(ano, []):
        x0, y0 = max(0, x0), max(0, y0)
        x1, y1 = min(w - 1, x1), min(h - 1, y1)
        cor = agua if ano == "1867" and y0 > 1800 else papel
        desenho.rectangle((x0, y0, x1, y1), fill=cor)
    return im


def warpar(im: Image.Image, coef: np.ndarray) -> Image.Image:
    dados = inversa_pil(coef)
    return im.convert("RGB").transform(
        (MAP_PX, MAP_PX),
        Image.Transform.AFFINE,
        dados,
        resample=Image.Resampling.BICUBIC,
        fillcolor=tuple(int(c) for c in PAPEL),
    )


def salvar_webp(im: Image.Image, caminho: Path, qualidade: int) -> None:
    im.save(caminho, "WEBP", quality=qualidade, method=6)


def poster(altura: np.ndarray, agua: np.ndarray, textura: Image.Image) -> Image.Image:
    """Pose hero do Paper Terrain: elevação 56°, azimute 0°, olhando o norte."""
    n = 72
    W, H = 1200, 900
    h = np.maximum(altura, 0.0)
    h = h - h.min()
    span = max(float(h.max()), 1.0)
    # Mesma tampa tanh do viewer (exagero 5×, H_CAP = 13,5% do bloco).
    slab = 10.8
    h_cap = slab * 0.135
    max_elev = h_cap * math.tanh(((span / (HALF_KM * 2000.0)) * slab * 5.0) / h_cap)
    elev = (h / span) ** 0.90 * max_elev
    tex = np.asarray(textura.resize((n, n), Image.Resampling.BILINEAR)).astype(np.float32)
    agua_p = np.array(Image.fromarray(agua.astype(np.uint8) * 255).resize((n, n), Image.Resampling.NEAREST)) > 127

    xs = np.linspace(-slab / 2, slab / 2, n, dtype=np.float32)
    zs = np.linspace(-slab / 2, slab / 2, n, dtype=np.float32)
    xg, zg = np.meshgrid(xs, zs)
    iy = np.linspace(0, elev.shape[0] - 1, n).astype(int)
    ix = np.linspace(0, elev.shape[1] - 1, n).astype(int)
    elev_n = elev[iy][:, ix]
    verts = np.stack([xg, elev_n, zg], axis=-1)

    elev_deg, azim_deg, dist, fov = 56.0, 0.0, 24.2, 32.5
    er, ar = math.radians(elev_deg), math.radians(azim_deg)
    hr = dist * math.cos(er)
    cam = np.array([math.sin(ar) * hr, dist * math.sin(er), math.cos(ar) * hr], np.float32)
    alvo = np.array([0.0, 0.55, 0.0], np.float32)
    frente = alvo - cam
    frente /= np.linalg.norm(frente)
    mundo_up = np.array([0.0, 1.0, 0.0], np.float32)
    direita = np.cross(frente, mundo_up)
    direita /= np.linalg.norm(direita)
    cima = np.cross(direita, frente)
    f = 1.0 / math.tan(math.radians(fov) / 2.0)

    rel = verts - cam
    xc = rel @ direita
    yc = rel @ cima
    zc = rel @ frente
    zc = np.maximum(zc, 0.05)
    sx = (xc / zc) * f
    sy = (yc / zc) * f
    px = (sx * 0.5 + 0.5) * W
    py = (1.0 - (sy * 0.5 + 0.5)) * H

    img = np.empty((H, W, 3), np.float32)
    img[:] = np.array([241, 221, 184], np.float32)
    zb = np.full((H, W), np.inf, np.float32)
    luz = np.array([-0.45, 0.82, 0.35], np.float32)
    luz /= np.linalg.norm(luz)

    def pintar(i0, j0, i1, j1, i2, j2):
        p = np.stack([
            np.array([px[j0, i0], py[j0, i0], zc[j0, i0]]),
            np.array([px[j1, i1], py[j1, i1], zc[j1, i1]]),
            np.array([px[j2, i2], py[j2, i2], zc[j2, i2]]),
        ])
        minx = max(int(np.floor(p[:, 0].min())), 0)
        maxx = min(int(np.ceil(p[:, 0].max())), W - 1)
        miny = max(int(np.floor(p[:, 1].min())), 0)
        maxy = min(int(np.ceil(p[:, 1].max())), H - 1)
        if minx >= maxx or miny >= maxy:
            return
        area = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (p[1, 1] - p[0, 1])
        if abs(area) < 1e-4:
            return
        ys, xs = np.mgrid[miny:maxy + 1, minx:maxx + 1]
        x = xs.astype(np.float32) + 0.5
        y = ys.astype(np.float32) + 0.5
        w1 = ((p[1, 0] - x) * (p[2, 1] - y) - (p[2, 0] - x) * (p[1, 1] - y)) / area
        w2 = ((p[2, 0] - x) * (p[0, 1] - y) - (p[0, 0] - x) * (p[2, 1] - y)) / area
        w0 = 1.0 - w1 - w2
        dentro = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not np.any(dentro):
            return
        z = w0 * p[0, 2] + w1 * p[1, 2] + w2 * p[2, 2]
        mais = dentro & (z < zb[miny:maxy + 1, minx:maxx + 1])
        if not np.any(mais):
            return
        cor = (w0[..., None] * tex[j0, i0] + w1[..., None] * tex[j1, i1] + w2[..., None] * tex[j2, i2])
        v0, v1, v2 = verts[j0, i0], verts[j1, i1], verts[j2, i2]
        normal = np.cross(v1 - v0, v2 - v0)
        nn = np.linalg.norm(normal) or 1.0
        ndl = float(np.clip(np.dot(normal / nn, luz), 0.0, 1.0))
        if agua_p[j0, i0] and agua_p[j1, i1] and agua_p[j2, i2]:
            ndl = 0.72
        sombra = 0.74 + 0.26 * ndl
        bloco = zb[miny:maxy + 1, minx:maxx + 1]
        bloco[mais] = z[mais]
        destino = img[miny:maxy + 1, minx:maxx + 1]
        destino[mais] = cor[mais] * sombra

    for j in range(n - 1):
        for i in range(n - 1):
            pintar(i, j, i + 1, j, i + 1, j + 1)
            pintar(i, j, i + 1, j + 1, i, j + 1)

    # Borda de papel: uma faixa sob a silhueta, como a pilha de folhas.
    tinta = img.copy()
    borda = np.array([214, 196, 168], np.float32)
    for desloc in range(1, 18):
        faixa = (zb[desloc:] == np.inf) & (zb[:-desloc] < np.inf)
        img[desloc:] = np.where(faixa[..., None], borda, img[desloc:])
    # O miolo pintado fica por cima da faixa.
    vis = zb < np.inf
    img[vis] = tinta[vis]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def metros(rms_px: float) -> float:
    return rms_px * (HALF_KM * 2000.0 / MAP_PX)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (CACHE / "dem").mkdir(parents=True, exist_ok=True)
    (CACHE / "maps").mkdir(parents=True, exist_ok=True)
    mol = moldura()
    print(f"moldura {HALF_KM*2:.1f} km  {mol['mpp']:.2f} m/px no zoom {ZOOM}")
    altura, agua = montar_dem(mol)
    print(f"DEM {altura.shape} min {altura.min():.1f} max {altura.max():.1f} água {agua.mean()*100:.1f}%")
    codificar_terrarium(altura).save(OUT_DIR / "rio-dem.png", optimize=True)

    claro = relevo_sombreado(altura, agua, escuro=False)
    escuro = relevo_sombreado(altura, agua, escuro=True)
    salvar_webp(claro.resize((MAP_PX, MAP_PX), Image.Resampling.BILINEAR), OUT_DIR / "rio-hoje.webp", 72)
    salvar_webp(claro.resize((MAP_MOVEL, MAP_MOVEL), Image.Resampling.LANCZOS), OUT_DIR / "rio-hoje-m.webp", 64)
    salvar_webp(escuro.resize((MAP_PX, MAP_PX), Image.Resampling.BILINEAR), OUT_DIR / "rio-hoje-escuro.webp", 72)
    salvar_webp(escuro.resize((MAP_MOVEL, MAP_MOVEL), Image.Resampling.LANCZOS), OUT_DIR / "rio-hoje-escuro-m.webp", 64)

    print("gerando pôster…")
    cartaz = poster(altura, agua, claro)
    salvar_webp(cartaz, OUT_DIR / "rio-poster.webp", 70)
    salvar_webp(cartaz.resize((800, 600), Image.Resampling.LANCZOS), OUT_DIR / "rio-poster-m.webp", 62)

    creditos = []
    camadas = []
    for ano, meta in MARCOS.items():
        origem = CACHE / "maps" / meta["cache"]
        baixar(meta["url"], origem)
        folha = aplicar_mascaras(Image.open(origem), ano)
        coef, erros = similaridade(meta["pontos"], mol)
        rms = math.sqrt(sum(e["erro_m"] ** 2 for e in erros) / len(erros))
        print(f"{ano} similaridade RMS {rms:.1f} m")
        for e in erros:
            print(f"  {e['nome']}: {e['erro_m']} m")
        alinhado = warpar(folha, coef)
        salvar_webp(alinhado, OUT_DIR / f"rio-{ano}.webp", 68)
        salvar_webp(alinhado.resize((MAP_MOVEL, MAP_MOVEL), Image.Resampling.LANCZOS), OUT_DIR / f"rio-{ano}-m.webp", 60)
        # Conferência visual: relevo sombreado sob o mapa, a meia tinta.
        qa = Image.blend(claro.resize((900, 900)), alinhado.resize((900, 900)), 0.55)
        qa_dir = CACHE / "qa"
        qa_dir.mkdir(parents=True, exist_ok=True)
        qa.save(qa_dir / f"overlay-{ano}.jpg", quality=80)
        creditos.append({"ano": ano, "arquivo": meta["arquivo"], "rms_m": round(rms, 1), "pontos": erros})
        camadas.append({
            "ano": int(ano),
            "rotulo": ano,
            "arquivo": f"rio-{ano}.webp",
            "arquivoMovel": f"rio-{ano}-m.webp",
            "credito": "Library of Congress, Geography and Map Division",
        })

    camadas.append({
        "ano": 2026,
        "rotulo": "hoje",
        "arquivo": "rio-hoje.webp",
        "arquivoMovel": "rio-hoje-m.webp",
        "arquivoEscuro": "rio-hoje-escuro.webp",
        "arquivoMovelEscuro": "rio-hoje-escuro-m.webp",
        "credito": "Relevo sombreado gerado do SRTM/USGS; cores da paleta do Aonde",
    })

    marcadores = []
    for m in MARCADORES:
        u, v = uv_de(m["lat"], m["lon"], mol)
        marcadores.append({
            "n": m["n"],
            "nome": m["nome"],
            "lat": m["lat"],
            "lon": m["lon"],
            "u": round(u, 5),
            "v": round(v, 5),
            "diaDoRoteiro": m["diaDoRoteiro"],
            "texto": m["texto"],
            "fonte": m["fonte"],
        })
        print(f"  pin {m['nome']}: u {u:.3f} v {v:.3f} dentro={0 <= u <= 1 and 0 <= v <= 1}")

    rio = {
        "centro": {"lat": CENTER_LAT, "lon": CENTER_LON},
        "halfKm": HALF_KM,
        "dem": "rio-dem.png",
        "poster": "rio-poster.webp",
        "posterMovel": "rio-poster-m.webp",
        "camadas": camadas,
        "marcadores": marcadores,
    }
    (OUT_DIR / "rio.json").write_text(json.dumps(rio, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    linhas = [
        "# Créditos — Rio em relevo",
        "",
        "Recorte Web Mercator de cerca de 13,2 km (meia-largura 6,6 km),",
        f"centrado em {CENTER_LAT}, {CENTER_LON} (Botafogo, entre o Corcovado e a baía).",
        "O centro pedido no briefing (−22,95, −43,21) cai no cume do Corcovado;",
        "a moldura anda uns 3 km para leste para o Pão de Açúcar, o Centro e o MAC",
        "continuarem dentro do quadrado sem achatar o relevo da Zona Sul.",
        "",
        "Relevo: tiles Terrarium do AWS Open Data (Mapzen Terrain Tiles), zoom 13.",
        "Decodificação `altura_m = (R*256 + G + B/256) − 32768`. Valores abaixo de 0 são mar.",
        "Dados de relevo SRTM, cortesia do U.S. Geological Survey.",
        "Terrain Tiles © Mapzen, CC BY 4.0, via AWS Open Data.",
        "",
        "Mapas (domínio público): Library of Congress, Geography and Map Division.",
        "",
        "Georreferência: similaridade (rotação, escala única, translação) por mínimos",
        "quadrados. O erro é a distância, em metros no chão, entre o marco e o",
        "ponto em que a folha o coloca. Com dois marcos a similaridade fecha",
        "exato neles; o resíduo aparece quando há três ou mais.",
        "",
    ]
    for bloco in creditos:
        linhas.append(f"## {bloco['ano']}")
        linhas.append("")
        linhas.append(f"Arquivo de origem: `{bloco['arquivo']}`.")
        linhas.append(f"Erro RMS: **{bloco['rms_m']} m**.")
        linhas.append("")
        linhas.append("| Marco | Fonte | Pixel na folha | Erro (m) |")
        linhas.append("| --- | --- | --- | --- |")
        for p in bloco["pontos"]:
            linhas.append(
                f"| {p['nome']} | {p['fonte']} ({p['lat']}, {p['lon']}) | {p['px']}, {p['py']} | {p['erro_m']} |"
            )
        linhas.append("")
    linhas += [
        "## Marcadores do roteiro",
        "",
        "Coordenadas publicadas no Wikidata. O texto é o do guia do Rio.",
        "",
        "| Dia | Nome | Fonte |",
        "| --- | --- | --- |",
    ]
    for m in MARCADORES:
        linhas.append(f"| {m['diaDoRoteiro']} | {m['nome']} | {m['fonte']} ({m['lat']}, {m['lon']}) |")
    linhas.append("")
    (OUT_DIR / "CREDITS.md").write_text("\n".join(linhas) + "\n", encoding="utf-8")

    total_m = 0
    total_d = 0
    print("\nTamanhos:")
    for arq in sorted(OUT_DIR.iterdir()):
        if arq.suffix not in {".webp", ".png", ".json"}:
            continue
        kb = arq.stat().st_size / 1024
        print(f"  {arq.name:28} {kb:7.1f} KB")
        if arq.suffix == ".webp" and arq.name.endswith("-m.webp"):
            total_m += arq.stat().st_size
        if arq.suffix == ".webp" and not arq.name.endswith("-m.webp"):
            total_d += arq.stat().st_size
    print(f"mapas+pôster móvel {total_m/1024:.0f} KB; desktop {total_d/1024:.0f} KB")


if __name__ == "__main__":
    main()
