// Conversao + UX: CTAs com ?pagina=, saida com sinais de confianca,
// resultados mais clicaveis, rota com barra fixa no celular.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import {
  renderOfferCard,
  renderOfferPage,
  renderOffersPage,
  renderResultsPage,
  renderExitPage,
  renderRotaPage,
  renderRotasIndexPage,
  renderHomePage,
  pageStylesCss,
} from "../src/render/htmlRenderer.js";
import { comPagina, buscaNoParceiroHref, estilosRevista } from "../src/render/revista.js";
import { OFFERS } from "../src/render/aondeContent.js";

const byId = (id) => OFFERS.find((o) => o.id === id);

async function withServer(t) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-conv-"));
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

test("comPagina so anexa path valido em /saida/*", () => {
  assert.equal(comPagina("/saida/gru-eze", "/ofertas/gru-eze"), "/saida/gru-eze?pagina=%2Fofertas%2Fgru-eze");
  assert.equal(
    comPagina("/saida/voo?origem=GRU&destino=MCO", "/voos/gru-mco"),
    "/saida/voo?origem=GRU&destino=MCO&pagina=%2Fvoos%2Fgru-mco"
  );
  assert.equal(comPagina("/ofertas/gru-eze", "/ofertas"), "/ofertas/gru-eze");
  assert.equal(comPagina("/saida/gru-eze", "https://evil"), "/saida/gru-eze");
  assert.equal(comPagina("/saida/gru-eze", ""), "/saida/gru-eze");
});

test("feed e detalhe marcam ?pagina= na saida do parceiro", () => {
  const card = renderOfferCard({
    id: "gru-rec",
    origem: "GRU",
    destino: "REC",
    cidade: "Recife",
    preco_centavos: 47900,
    affiliate_url: "https://tp.media/r?p=1",
    status: "publicada",
  });
  assert.match(card, /href="\/saida\/gru-rec\?pagina=%2Fofertas"/);

  const detalhe = renderOfferPage(byId("rec-gig"), { related: [], hoje: "2026-09-10" });
  assert.match(detalhe, /det-buy-cta" href="\/saida\/rec-gig\?pagina=%2Fofertas%2Frec-gig"/);
  assert.match(detalhe, /class="det-barra"[\s\S]*href="\/saida\/rec-gig\?pagina=%2Fofertas%2Frec-gig"/);
});

test("buscaNoParceiroHref aceita pagina opcional sem inventar data", () => {
  const orlando = byId("gru-mco");
  assert.equal(
    buscaNoParceiroHref(orlando, "2026-12-21"),
    "/saida/voo?origem=GRU&destino=MCO&ida=2027-01-10&volta=2027-01-24"
  );
  assert.match(
    buscaNoParceiroHref(orlando, "2026-12-21", "/ofertas/gru-mco"),
    /pagina=%2Fofertas%2Fgru-mco/
  );
});

test("/resultados: CTA verde nomeia o Aviasales e carrega pagina=/resultados", () => {
  const html = renderResultsPage({
    rota: { origem: "GRU", destino: "REC", resumo: "" },
    voos: [
      {
        cia: "GOL",
        numero: "G3 1",
        saida: "07:00",
        chegada: "10:00",
        duracao: "3h",
        paradas: "Direto",
        direto: true,
        preco: "R$ 900",
        melhor: true,
      },
    ],
  });
  assert.match(html, /class="btn btn-green res-sel"/);
  assert.match(html, /Ver preços no Aviasales →/);
  assert.match(html, /href="\/saida\/voo\?origem=GRU&amp;destino=REC&amp;pagina=%2Fresultados"/);
  assert.match(html, /data-res-vazio[\s\S]*data-res-limpar/);
  assert.match(html, /Limpar filtros/);
});

test("pagina de saida: confianca sem estatistica inventada e CTA com autofocus", () => {
  const html = renderExitPage(byId("gru-eze"), {
    affiliateUrl: "https://www.aviasales.com/search/GRUEZE",
  });
  assert.match(html, /class="exit-trust"/);
  assert.match(html, /Sem taxa do Aonde neste clique/);
  assert.match(html, /A compra termina no site do parceiro/);
  assert.doesNotMatch(html, /\d+\s*%\s*de satisfação|milhares de|avaliac/i);
  assert.match(html, /class="btn btn-green exit-cta"[^>]*autofocus/);
});

test("/voos: lista com CTA claro; rota tem barra fixa e pagina no link", () => {
  const idx = renderRotasIndexPage();
  assert.match(idx, /class="voos-item-cta">Ver a rota e pesquisar preço →/);

  const rota = renderRotaPage("gru-mco");
  assert.match(rota, /class="btn btn-green rota-cta-principal"/);
  assert.match(rota, /\/saida\/voo\?[^"]*pagina=%2Fvoos%2Fgru-mco/);
  assert.match(rota, /class="det-barra"[^>]*data-barra-fixa="\.rota-cta-principal"/);
  assert.match(rota, /Ver preço no Aviasales →/);
  const barra = rota.match(/<aside class="det-barra"[\s\S]*?<\/aside>/)[0];
  assert.match(barra, /rel="nofollow"/);
});

test("CSS de conversao: CTA do card tocavel, saida e filtro de resultados", () => {
  const css = pageStylesCss() + estilosRevista;
  assert.match(css, /\.of-card \.of-cta\{[^}]*min-height:44px/);
  assert.match(css, /\.exit-trust\{/);
  assert.match(css, /\.res-vazio-limpar\{/);
  assert.match(css, /\.rota-cta-principal\{/);
  assert.match(css, /\.voos-item-cta\{/);
});

test("home vazia aponta rotas e alertas; feed vazio continua com role=status", () => {
  const home = renderHomePage({ offers: [], hoje: "2026-12-24" });
  assert.match(home, /role="status"/);
  assert.match(home, /href="\/voos"/);
  const feed = renderOffersPage([], { hoje: "2026-12-24", editoriais: [] });
  assert.match(feed, /feed-vazio"[^>]*role="status"/);
});

test("GET /saida/voo com pagina= grava a pagina no JSONL de afiliado", async (t) => {
  const { base, dir } = await withServer(t);
  const res = await fetch(
    `${base}/saida/voo?origem=GRU&destino=REC&ida=2027-03-01&volta=2027-03-08&pagina=/resultados`
  );
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /exit-trust|Você está indo para/);
  const aff = await readFile(path.join(dir, "affiliate_clicks.jsonl"), "utf8");
  assert.match(aff, /"page":"\/resultados"/);
  assert.match(aff, /"route":"GRU-REC"/);
});
