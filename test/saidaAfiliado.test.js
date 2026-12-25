// Construtor unico de /saida/voo + pílulas de valor + barra fixa.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  hrefSaidaVoo,
  hrefSaidaSugerida,
  hrefSaidaDoGuia,
  iataDeDestName,
  attrsCliqueHtml,
  janelaDatasTexto,
  pillsValorHtml,
  barraReservaHtml,
  LOCAIS_SAIDA,
} from "../src/render/saidaAfiliado.js";
import { GUIDES } from "../src/render/aondeContent.js";
import { renderHomePage, renderGuidePage, renderRotaPage, renderOfferPage } from "../src/render/htmlRenderer.js";
import { OFFERS } from "../src/render/aondeContent.js";
import { localDoPedido, registrarCliqueAfiliado } from "../src/analytics/affiliateClicks.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const HOJE = "2026-12-21";
const orlando = OFFERS.find((o) => o.id === "gru-mco");

test("hrefSaidaVoo: IATA, datas e atribuicao; recusa lixo", () => {
  assert.equal(
    hrefSaidaVoo({ origem: "gru", destino: "mco", ida: "2027-02-10", volta: "2027-02-17" }),
    "/saida/voo?origem=GRU&destino=MCO&ida=2027-02-10&volta=2027-02-17"
  );
  const comAtrib = hrefSaidaVoo({
    origem: "GRU",
    destino: "MCO",
    ida: "2027-02-10",
    volta: "2027-02-17",
    pagina: "/voos/gru-mco",
    local: "rota",
  });
  const q = new URL(comAtrib, "http://x").searchParams;
  assert.equal(q.get("pagina"), "/voos/gru-mco");
  assert.equal(q.get("local"), "rota");
  assert.equal(hrefSaidaVoo({ origem: "GRU", destino: "GRU" }), "");
  assert.equal(hrefSaidaVoo({ origem: "GRU", destino: "MCO", pagina: "https://evil" }), "/saida/voo?origem=GRU&destino=MCO");
  assert.equal(hrefSaidaVoo({ origem: "GRU", destino: "MCO", local: "popup" }).includes("local="), false);
  assert.equal(hrefSaidaVoo({ origem: "GRU", destino: "MCO", ida: "10/02/2027" }).includes("ida="), false);
  assert.ok(LOCAIS_SAIDA.includes("barra"));
});

test("iataDeDestName e hrefSaidaDoGuia", () => {
  assert.equal(iataDeDestName("Salvador (SSA)"), "SSA");
  assert.equal(iataDeDestName("nada"), "");
  const href = hrefSaidaDoGuia(GUIDES.salvador, { hoje: HOJE, local: "guia" });
  const q = new URL(href, "http://x").searchParams;
  assert.equal(q.get("origem"), "GRU");
  assert.equal(q.get("destino"), "SSA");
  assert.equal(q.get("pagina"), "/guias/salvador");
  assert.equal(q.get("local"), "guia");
  assert.ok(q.get("ida") > HOJE);
  assert.ok(q.get("volta") > q.get("ida"));
  assert.equal(hrefSaidaDoGuia(null), "");
});

test("attrs, janela e pílulas so com dado real", () => {
  assert.match(attrsCliqueHtml({ local: "barra", alvo: "voo:GRU-MCO" }), /data-local="barra"/);
  assert.equal(attrsCliqueHtml({ local: "popup", alvo: "voo:GRU-MCO" }), "");
  assert.equal(janelaDatasTexto("2027-02-10", "2027-02-17"), "10 fev – 17 fev");
  assert.equal(janelaDatasTexto("", ""), "");
  const pills = pillsValorHtml({ datas: "10–24 jan", paradas: "Voo direto", economia: "R$ 1.100" });
  assert.match(pills, /of-pill--data/);
  assert.match(pills, /Voo direto/);
  assert.match(pills, /R\$ 1\.100 abaixo da média/);
  assert.equal(pillsValorHtml({}), "");
  assert.doesNotMatch(pillsValorHtml({ datas: "10–24 jan" }), /só hoje|última vaga/i);
});

test("barraReservaHtml: sticky com rel nofollow e gancho de evento", () => {
  const html = barraReservaHtml({
    href: "/saida/voo?origem=GRU&destino=SSA",
    rotulo: "Ver preço atual no Aviasales →",
    titulo: "Passagens para Salvador",
    sub: "Busca com 10 fev – 17 fev",
    seletor: ".guia-aside .btn-green",
    depois: true,
    alvo: "voo:GRU-SSA",
  });
  assert.match(html, /class="guia-sticky-cta"/);
  assert.match(html, /data-barra-fixa/);
  assert.match(html, /data-barra-depois/);
  assert.match(html, /rel="nofollow"/);
  assert.match(html, /data-local="barra"/);
  assert.match(html, /data-alvo="voo:GRU-SSA"/);
  assert.equal(barraReservaHtml({ href: "", rotulo: "x" }), "");
});

test("home: cartoes de tarifa trazem pílulas ao lado do CTA, sem pular pro parceiro", () => {
  const html = renderHomePage({ hoje: HOJE, temEscolhaDoDia: false });
  const card = html.match(/<a class="of-card[\s\S]*?<\/a>/)[0];
  assert.match(card, /class="of-cta-bloco"/);
  assert.match(card, /class="of-valor-pills"/);
  assert.match(card, /href="\/ofertas\//);
  assert.doesNotMatch(card, /href="\/saida\//);
  if (orlando.paradas) assert.match(html, /Voo direto/);
  if (orlando.economia) assert.match(html, /abaixo da média/);
});

test("/voos/gru-mco: CTA + barra sticky com pagina e local", () => {
  const html = renderRotaPage("gru-mco", { hoje: HOJE });
  assert.match(html, /\/saida\/voo\?[^"]*pagina=%2Fvoos%2Fgru-mco/);
  assert.match(html, /local=rota/);
  assert.match(html, /local=barra/);
  assert.match(html, /class="guia-sticky-cta"/);
  assert.match(html.split("</main>")[1] || "", /guia-sticky-cta/, "barra fora do main, acima do rodapé");
  assert.match(html, /Ver preço atual no Aviasales/);
  assert.match(html, /of-valor-pills|of-pill--data/);
  assert.doesNotMatch(html, /R\$\s*[\d.]+/);
  assert.doesNotMatch(html, /só hoje|última vaga/i);
});

test("/guias/salvador: CTA principal e sticky vao ao parceiro", () => {
  const html = renderGuidePage("salvador", { hoje: HOJE });
  const sticky = html.match(/<aside class="guia-sticky-cta"[\s\S]*?<\/aside>/)[0];
  assert.match(html.split("</main>")[1] || "", /guia-sticky-cta/, "barra fora do main, acima do rodapé");
  assert.match(sticky, /\/saida\/voo\?/);
  assert.match(sticky, /destino=SSA/);
  assert.match(sticky, /local=barra/);
  assert.match(sticky, /pagina=%2Fguias%2Fsalvador/);
  const aside = html.match(/<aside class="guia-aside"[\s\S]*?<\/aside>/)[0];
  assert.match(aside, /\/saida\/voo\?/);
  assert.match(aside, /local=guia/);
  assert.doesNotMatch(html, /só hoje|acaba em/i);
});

test("oferta: busca no parceiro carrega pagina e local", () => {
  const html = renderOfferPage(orlando, { hoje: HOJE });
  const cta = html.match(/<a class="btn btn-green det-buy-cta"[^>]*>/)[0];
  assert.match(cta, /\/saida\/voo\?/);
  assert.match(cta, /pagina=%2Fofertas%2Fgru-mco/);
  assert.match(cta, /local=oferta/);
  assert.match(cta, /data-evento="saida"/);
  assert.match(html, /class="of-valor-pills"/);
  const barra = html.match(/<aside class="det-barra"[\s\S]*?<\/aside>/)[0];
  assert.match(barra, /\/saida\/voo\?/);
  assert.match(barra, /local=barra/);
  assert.match(barra, /data-local="barra"/);
});

test("localDoPedido e JSONL aceitam so a lista fechada", async (t) => {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-local-"));
  process.env.AONDE_DATA_DIR = dir;
  t.after(async () => {
    if (original === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = original;
    await rm(dir, { recursive: true, force: true });
  });
  const url = new URL("http://x/saida/voo?local=barra&pagina=/guias/salvador");
  assert.equal(localDoPedido(url), "barra");
  assert.equal(localDoPedido(new URL("http://x/saida/voo?local=popup")), "");
  assert.equal(registrarCliqueAfiliado({ partner: "aviasales", local: "popup" }).ok, false);
  assert.equal(registrarCliqueAfiliado({ partner: "aviasales", route: "GRU-SSA", page: "/guias/salvador", local: "barra", kind: "busca" }).ok, true);
  const bruto = await readFile(path.join(dir, "affiliate_clicks.jsonl"), "utf8");
  assert.match(bruto, /"local":"barra"/);
  assert.doesNotMatch(bruto, /popup|userAgent|@/);
});

test("hrefSaidaSugerida nao inventa origem", () => {
  assert.equal(hrefSaidaSugerida({ origem: "", destino: "SSA", hoje: HOJE }), "");
  assert.match(hrefSaidaSugerida({ origem: "GRU", destino: "SSA", hoje: HOJE }), /origem=GRU/);
});
