// Globo/arco Three.js nas rotas evergreen: markup, fallback, catalogo e CSP.

import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { renderHomePage, renderRotaPage } from "../src/render/htmlRenderer.js";
import { manifestoVoos3d, rotasParaGlobo, heroGloboHtml, rotaArcoHtml } from "../src/render/voos3d.js";
import { ROTAS_EVERGREEN, rotaPorSlug, hrefRota } from "../src/render/rotasEvergreen.js";

const CSP =
  "script-src 'self' 'unsafe-inline' https://maps.googleapis.com https://maps.gstatic.com";

async function withServer(t) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-voos3d-"));
  process.env.AONDE_DATA_DIR = dir;
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    if (original === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = original;
    await rm(dir, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function pedir(base, caminho) {
  const url = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: caminho,
        method: "GET",
        headers: { "accept-encoding": "identity" },
      },
      (res) => {
        const pedacos = [];
        res.on("data", (p) => pedacos.push(p));
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(pedacos) })
        );
      }
    );
    req.on("error", reject);
    req.end();
  });
}

test("rotas do globo existem no catalogo evergreen", () => {
  const rotas = rotasParaGlobo();
  assert.ok(rotas.length >= 12);
  assert.equal(rotas.length, ROTAS_EVERGREEN.length);
  for (const r of rotas) {
    assert.ok(rotaPorSlug(r.slug), `slug ${r.slug} no catalogo`);
    assert.equal(r.href, hrefRota(r.o, r.d));
    assert.doesNotMatch(JSON.stringify(r), /R\$\s*\d|preco|media/i);
  }
});

test("home traz globo com fallback SVG, canvas aria-hidden e boot lazy", () => {
  const html = renderHomePage({});
  assert.match(html, /data-voos3d/);
  assert.match(html, /data-modo="globo"/);
  assert.match(html, /class="voos3d-fallback"/);
  assert.match(html, /<canvas class="voos3d-tela" hidden aria-hidden="true">/);
  assert.match(html, /IntersectionObserver/);
  assert.match(html, /data-modulo="\/voos3d\/voos3d\.[a-f0-9]{12}\.js"/);
  assert.match(html, /import\(u\)\.then/);
  assert.match(html, /data-three="\/voos3d\/three-r170\.module\.min\.[a-f0-9]{12}\.js"/);
  assert.match(html, /prefers-reduced-motion/);
  assert.doesNotMatch(html, /unpkg\.com|cdn\.jsdelivr|cdnjs/);
  // Lista acessivel espelha o catalogo (nao so a animacao).
  assert.match(html, /class="voos3d-lista so-leitor"/);
  assert.match(html, /\/voos\/gru-mco\?pagina=%2F/);
});

test("CSS reduz movimento: tela some, fallback fica", () => {
  const html = renderHomePage({});
  assert.match(html, /@media \(prefers-reduced-motion:reduce\)/);
  assert.match(html, /\.hero-globo \.voos3d-tela/);
  assert.match(html, /\.hero-globo \.voos3d-fallback/);
});

test("pagina de rota traz banner, IATA, distancia km e fallback sem preco", () => {
  const html = renderRotaPage("gru-mco");
  assert.ok(html);
  assert.match(html, /class="rota-banner voos3d"/);
  assert.match(html, /data-modo="arco"/);
  assert.match(html, /data-origem="GRU"/);
  assert.match(html, /data-destino="MCO"/);
  assert.match(html, /rota-banner-iata--o">GRU</);
  assert.match(html, /rota-banner-iata--d">MCO</);
  assert.match(html, /rota-banner-dist">[\d.]+ km</);
  assert.match(html, /class="voos3d-fallback voos3d-fallback--arco"/);
  assert.match(html, /<canvas class="voos3d-tela" hidden aria-hidden="true">/);
  assert.doesNotMatch(html, /R\$\s*[\d.]+/);
  assert.match(html, /data-modulo="\/voos3d\/voos3d\.[a-f0-9]{12}\.js"/);
  assert.match(html, /import\(u\)\.then/);
});

test("markup de fallback e heroGlobo/rotaArco exportados", () => {
  const hero = heroGloboHtml({ pagina: "/" });
  assert.match(hero, /hero-globo/);
  assert.match(hero, /svg class="voos3d-fallback"/);
  const arco = rotaArcoHtml("GIG", "SSA", { pagina: "/voos/gig-ssa" });
  assert.match(arco, /data-origem="GIG"/);
  assert.match(arco, /data-destino="SSA"/);
  assert.equal(rotaArcoHtml("XX", "YY"), "");
});

test("assets voos3d com hash, JSON do catalogo e travessia recusada", async (t) => {
  const base = await withServer(t);
  const man = manifestoVoos3d();

  const modulo = await pedir(base, man.moduloUrl);
  assert.equal(modulo.status, 200);
  assert.match(modulo.headers["content-type"], /javascript/);
  assert.match(modulo.headers["cache-control"], /immutable/);

  const three = await pedir(base, man.threeUrl);
  assert.equal(three.status, 200);
  assert.ok(three.body.length > 100_000);

  const dados = await pedir(base, man.jsonUrl);
  assert.equal(dados.status, 200);
  const json = JSON.parse(dados.body.toString("utf8"));
  assert.ok(Array.isArray(json.rotas));
  assert.equal(json.rotas.length, ROTAS_EVERGREEN.length);
  for (const r of json.rotas) {
    assert.ok(rotaPorSlug(r.slug), r.slug);
  }
  assert.match(json.land, /\/voos3d\/land-dots\.[a-f0-9]{12}\.json/);
  const land = await pedir(base, json.land);
  assert.equal(land.status, 200);
  const landJson = JSON.parse(land.body.toString("utf8"));
  assert.ok(landJson.n > 1000);
  assert.ok(Array.isArray(landJson.dots));
  assert.ok(Array.isArray(landJson.coasts) && landJson.coasts.length > 200, "costas compactas");
  assert.equal(landJson.mask.w, 360);
  assert.equal(landJson.mask.h, 180);
  assert.ok(typeof landJson.mask.b64 === "string" && landJson.mask.b64.length > 100);
  assert.ok(land.body.length < 60_000, "land-dots < 60KB");

  const errado = await pedir(base, man.moduloUrl.replace(/[a-f0-9]{12}/, "0123456789ab"));
  assert.equal(errado.status, 404);

  const extensao = await pedir(base, "/voos3d/voos3d.0123456789ab.html");
  assert.equal(extensao.status, 400);

  const sobe = await pedir(base, "/voos3d/../package.json");
  assert.equal(sobe.status, 400);
  const codificado = await pedir(base, "/voos3d/%2e%2e/package.json");
  assert.equal(codificado.status, 400);
});

test("CSP da home e da rota continua igual e sem CDN", async (t) => {
  const base = await withServer(t);
  const home = await pedir(base, "/");
  const rota = await pedir(base, "/voos/gru-eze");
  assert.equal(home.status, 200);
  assert.equal(rota.status, 200);
  assert.equal(home.headers["content-security-policy"], rota.headers["content-security-policy"]);
  assert.match(home.headers["content-security-policy"], new RegExp(CSP.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(home.headers["content-security-policy"], /unpkg|jsdelivr|cdnjs/);
  assert.match(home.body.toString("utf8"), /data-modo="globo"/);
  assert.match(rota.body.toString("utf8"), /data-modo="arco"/);
});

test("modulo cliente nao puxa CDN e trata reduced-motion", () => {
  const fonte = readFileSync(new URL("../public/voos3d/voos3d.js", import.meta.url), "utf8");
  assert.doesNotMatch(fonte, /unpkg|jsdelivr|cdnjs|fonts\.googleapis/);
  assert.match(fonte, /prefers-reduced-motion:\s*reduce/);
  assert.match(fonte, /voos3d--plano/);
  assert.match(fonte, /devicePixelRatio/);
  assert.match(fonte, /DPR_MOBILE/);
  assert.match(fonte, /visibilitychange/);
  assert.match(fonte, /IntersectionObserver/);
  assert.match(fonte, /webglcontextlost/);
  assert.match(fonte, /requestIdleCallback/);
  assert.match(fonte, /DataTexture/);
  assert.match(fonte, /LineSegments/);
  assert.match(fonte, /SpriteMaterial/);
  assert.doesNotMatch(fonte, /IcosahedronGeometry|wireframe:\s*true/);
  assert.match(fonte, /TubeGeometry/);
  assert.match(fonte, /OrthographicCamera/);
  const aviso = readFileSync(new URL("../public/voos3d/THIRD_PARTY_NOTICES.md", import.meta.url), "utf8");
  assert.match(aviso, /Three\.js/);
  assert.match(aviso, /MIT/);
  assert.match(aviso, /Natural Earth/);
});

test("distancia km usa coordenadas reais", async () => {
  const { distanciaKm } = await import("../src/render/voos3dCoords.js");
  const km = distanciaKm("GRU", "MCO");
  assert.ok(km > 6000 && km < 8000, `GRU-MCO ~6900km, veio ${km}`);
  assert.equal(distanciaKm("XX", "YY"), null);
});
