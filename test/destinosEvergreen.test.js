// Destinos evergreen: paginas SEO sem preco, sitemap, JSON-LD e links internos.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import {
  DESTINOS_EVERGREEN,
  destinoPorId,
  hrefDestino,
  tituloDoDestino,
  descricaoDoDestino,
  rotasDoDestino,
} from "../src/render/destinosEvergreen.js";
import { ROTAS_EVERGREEN } from "../src/render/rotasEvergreen.js";
import {
  renderDestinoPage,
  renderDestinosIndexPage,
  renderRotaPage,
  renderRotasIndexPage,
} from "../src/render/htmlRenderer.js";
import { buildDestinoFaq, buildDestinoWebPage, SITE_URL } from "../src/render/structuredData.js";

async function withServer(t) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-destinos-"));
  process.env.AONDE_DATA_DIR = dir;
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    if (original === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = original;
    await rm(dir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  return blocks.map((m) => JSON.parse(m[1]));
}

test("catalogo de destinos nao traz preco nem urgencia", () => {
  assert.ok(DESTINOS_EVERGREEN.length >= 12);
  for (const d of DESTINOS_EVERGREEN) {
    assert.match(d.id, /^[a-z0-9-]+$/);
    assert.ok(d.nome && d.resumo && d.quandoIr && d.aeroportos && d.passagemBarata);
    assert.equal(d.preco, undefined);
    assert.doesNotMatch(d.resumo, /\bR\$\s*\d/);
    assert.doesNotMatch(d.quandoIr, /\bR\$\s*\d/);
    assert.doesNotMatch(d.passagemBarata, /\bR\$\s*\d/);
    assert.ok(d.entrada && d.entrada.texto && d.entrada.conferidoEm);
    assert.ok(Array.isArray(d.entrada.fontes) && d.entrada.fontes.length >= 1);
    for (const f of d.entrada.fontes) {
      assert.ok(f.nome && /^https:\/\//.test(f.url));
    }
  }
});

test("rotas evergreen expandiram e ligam destinos", () => {
  assert.ok(ROTAS_EVERGREEN.length >= 28, `esperado >=28 rotas, veio ${ROTAS_EVERGREEN.length}`);
  const comDestino = ROTAS_EVERGREEN.filter((r) => r.destinoId);
  assert.ok(comDestino.length >= 16);
  for (const r of comDestino) {
    assert.ok(destinoPorId(r.destinoId), `destinoId ${r.destinoId} deve existir`);
  }
  assert.ok(ROTAS_EVERGREEN.some((r) => r.origem === "GRU" && r.destino === "NAT"));
  assert.ok(ROTAS_EVERGREEN.some((r) => r.origem === "GIG" && r.destino === "EZE"));
  assert.ok(ROTAS_EVERGREEN.some((r) => r.origem === "GRU" && r.destino === "JFK"));
});

test("titulos e hrefs de destino sao estaveis", () => {
  assert.equal(hrefDestino("orlando"), "/destinos/orlando");
  const d = destinoPorId("orlando");
  assert.match(tituloDoDestino(d), /Orlando/);
  assert.ok(descricaoDoDestino(d).length <= 160);
  assert.ok(rotasDoDestino(d).some((r) => r.destino === "MCO"));
});

test("buildDestinoWebPage e FAQ parseaveis sem Product/Offer", () => {
  const d = destinoPorId("buenos-aires");
  const page = buildDestinoWebPage({
    name: tituloDoDestino(d),
    description: descricaoDoDestino(d),
    url: hrefDestino(d.id),
    iatas: d.iatas,
  });
  assert.equal(page["@type"], "WebPage");
  assert.equal(page.url, `${SITE_URL}/destinos/buenos-aires`);
  assert.equal(page.about["@type"], "TouristDestination");
  const faq = buildDestinoFaq(d);
  assert.equal(faq["@type"], "FAQPage");
  assert.ok(faq.mainEntity.length >= 2);
});

test("renderDestinoPage: CTA com pagina=, JSON-LD valido, sem preco", () => {
  const html = renderDestinoPage("orlando");
  assert.ok(html);
  assert.match(html, /<link rel="canonical" href="[^"]*\/destinos\/orlando"/);
  assert.match(html, /hreflang="pt-BR"/);
  assert.match(html, /hreflang="x-default"/);
  assert.match(html, /\/saida\/voo\?[^"]*origem=GRU[^"]*destino=MCO/);
  assert.match(html, /pagina=%2Fdestinos%2Forlando/);
  assert.match(html, /Quando ir/);
  assert.match(html, /Aeroportos/);
  assert.match(html, /Fontes/);
  assert.match(html, /br\.usembassy\.gov/);
  const objs = extractJsonLd(html);
  assert.ok(objs.some((o) => o["@type"] === "WebPage"));
  assert.ok(objs.some((o) => o["@type"] === "FAQPage"));
  assert.ok(objs.some((o) => o["@type"] === "BreadcrumbList"));
  assert.ok(!objs.some((o) => o["@type"] === "Product" || o["@type"] === "AggregateOffer"));
  assert.doesNotMatch(html, /R\$\s*[\d.]+/);
  assert.match(html, /class="btn btn-green rota-cta-principal"/);
  assert.match(html, /class="det-barra"[^>]*data-barra-fixa="\.rota-cta-principal"/);
  assert.match(html, /href="\/alertas"/);
  assert.doesNotMatch(html, /<code>\?pagina=/);
});

test("renderDestinosIndexPage lista o catalogo", () => {
  const html = renderDestinosIndexPage();
  assert.match(html, /Destinos para planejar/);
  assert.match(html, /\/destinos\/orlando/);
  assert.match(html, /\/destinos\/buenos-aires/);
  assert.match(html, /class="voos-item-cta">Ver guia do destino →/);
  assert.match(html, /hreflang="pt-BR"/);
});

test("rota evergreen aponta para destino e mantem pagina= no CTA", () => {
  const html = renderRotaPage("gru-mco");
  assert.match(html, /\/destinos\/orlando/);
  assert.match(html, /Guia de Orlando/);
  assert.match(html, /class="btn btn-green rota-cta-principal"/);
  assert.match(html, /class="det-barra"[^>]*data-barra-fixa="\.rota-cta-principal"/);
  assert.match(html, /\/saida\/voo\?[^"]*pagina=%2Fvoos%2Fgru-mco|pagina=\/voos\/gru-mco/);
  assert.match(html, /hreflang="pt-BR"/);
});

test("indice de rotas inclui bloco de destinos", () => {
  const html = renderRotasIndexPage();
  assert.match(html, /\/destinos\/salvador|Destinos para planejar/);
});

test("GET /destinos, /destinos/orlando e sitemap", async (t) => {
  const { base } = await withServer(t);
  const idx = await fetch(`${base}/destinos`);
  assert.equal(idx.status, 200);
  assert.match(await idx.text(), /orlando/);

  const page = await fetch(`${base}/destinos/orlando`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Orlando/);
  assert.match(html, /\/saida\/voo\?/);

  const missing = await fetch(`${base}/destinos/nao-existe`);
  assert.equal(missing.status, 404);

  const xml = await (await fetch(`${base}/sitemap.xml`)).text();
  assert.match(xml, /\/destinos<\/loc>/);
  assert.match(xml, /\/destinos\/orlando</);
  assert.match(xml, /\/destinos\/buenos-aires</);
  assert.match(xml, /\/voos\/gru-nat</);
  assert.match(xml, /\/voos\/gig-eze</);
  assert.match(xml, /\/voos\/gru-jfk</);
});

test("GET /saida/voo a partir de /destinos/orlando grava pagina no JSONL", async (t) => {
  const { base, dir } = await withServer(t);
  const res = await fetch(
    `${base}/saida/voo?origem=GRU&destino=MCO&ida=2027-03-01&volta=2027-03-08&pagina=/destinos/orlando`
  );
  assert.equal(res.status, 200);
  const aff = await readFile(path.join(dir, "affiliate_clicks.jsonl"), "utf8");
  assert.match(aff, /"page":"\/destinos\/orlando"/);
  assert.match(aff, /"route":"GRU-MCO"/);
});
