// Rotas evergreen: paginas SEO sem preco inventado, sitemap e prateleira.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import {
  ROTAS_EVERGREEN,
  hrefRota,
  rotaPorSlug,
  tituloDaRota,
  descricaoDaRota,
  gradeRotasHtml,
} from "../src/render/rotasEvergreen.js";
import { renderRotaPage, renderRotasIndexPage, renderHomePage, renderOffersPage } from "../src/render/htmlRenderer.js";

async function withServer(t) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-voos-"));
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

test("catalogo evergreen nao traz preco nem urgencia", () => {
  assert.ok(ROTAS_EVERGREEN.length >= 12);
  for (const r of ROTAS_EVERGREEN) {
    assert.match(r.origem, /^[A-Z]{3}$/);
    assert.match(r.destino, /^[A-Z]{3}$/);
    assert.ok(r.resumo && r.meses);
    assert.equal(r.preco, undefined);
    assert.equal(r.media, undefined);
    assert.equal(r.economia, undefined);
    assert.doesNotMatch(r.resumo, /\bR\$\s*\d/);
    assert.doesNotMatch(r.resumo, /só hoje|última vaga|acaba/i);
  }
});

test("slug e titulos sao estaveis", () => {
  assert.equal(hrefRota("GRU", "MCO"), "/voos/gru-mco");
  const rota = rotaPorSlug("gru-mco");
  assert.equal(rota.destino, "MCO");
  assert.match(tituloDaRota(rota), /São Paulo/);
  assert.match(tituloDaRota(rota), /Orlando/);
  assert.ok(descricaoDaRota(rota).length <= 160);
});

test("renderRotaPage: CTA no parceiro, sem Offer/Product com preco", () => {
  const html = renderRotaPage("gru-mco");
  assert.ok(html);
  assert.match(html, /<link rel="canonical" href="[^"]*\/voos\/gru-mco"/);
  assert.match(html, /\/saida\/voo\?[^"]*origem=GRU[^"]*destino=MCO/);
  assert.match(html, /pagina=%2Fvoos%2Fgru-mco/);
  assert.match(html, /local=rota/);
  assert.match(html, /class="guia-sticky-cta"/);
  assert.match(html, /Ver preço atual no Aviasales/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"@type":"WebPage"/);
  assert.doesNotMatch(html, /"@type":"Product"/);
  assert.doesNotMatch(html, /"@type":"AggregateOffer"/);
  assert.doesNotMatch(html, /R\$\s*[\d.]+/);
});

test("renderRotasIndexPage lista o catalogo", () => {
  const html = renderRotasIndexPage();
  assert.match(html, /Rotas para pesquisar passagem/);
  assert.match(html, /\/voos\/gru-mco/);
  assert.match(html, /\/voos\/gru-eze/);
});

test("home e ofertas vazias mostram a prateleira de rotas", () => {
  const home = renderHomePage({ offers: [], hoje: "2026-12-24" });
  assert.match(home, /Rotas que o brasileiro mais pesquisa|\/voos\/gru-mco/);
  const feed = renderOffersPage([], { hoje: "2026-12-24", editoriais: [] });
  assert.match(feed, /Enquanto isso, pesquise estas rotas/);
  assert.match(feed, /\/voos\/gru-mco/);
  assert.match(gradeRotasHtml(ROTAS_EVERGREEN.slice(0, 2), { titulo: "x" }), /rota-card/);
});

test("GET /voos e /voos/gru-mco e sitemap", async (t) => {
  const base = await withServer(t);
  const idx = await fetch(`${base}/voos`);
  assert.equal(idx.status, 200);
  const idxHtml = await idx.text();
  assert.match(idxHtml, /gru-mco/);

  const page = await fetch(`${base}/voos/gru-mco`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Passagens São Paulo/);
  assert.match(html, /\/saida\/voo\?/);

  const missing = await fetch(`${base}/voos/xxx-yyy`);
  assert.equal(missing.status, 404);

  const bad = await fetch(`${base}/voos/GRU-MCO`);
  assert.equal(bad.status, 404, "slug e so minusculo");

  const xml = await (await fetch(`${base}/sitemap.xml`)).text();
  assert.match(xml, /\/voos<\/loc>/);
  assert.match(xml, /\/voos\/gru-mco</);
  assert.match(xml, /\/voos\/gig-mia</);
});
