// Troca de origem (revisao, rodada 2):
//  M3 oferta ao vivo so com aviasalesUrl continua reservavel e guarda a origem;
//  M4 o seletor de /hoje nao oferece o destino nem aeroporto da mesma cidade;
//  M5 nenhum valor da rota original fica na tela depois da troca.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { renderOfferPage, renderOfferCard, renderTodayPage } from "../src/render/htmlRenderer.js";
import { pageStyles } from "../src/render/estilos.js";
import { OFFERS } from "../src/render/aondeContent.js";
import { pacoteDoDia } from "../src/daily/dailyPick.js";
import { upsert } from "../src/store/offersStore.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

const HOJE = "2026-10-03";

const AO_VIVO = {
  id: "gru-ssa-vivo",
  origem: "GRU",
  destino: "SSA",
  cidade: "Salvador",
  tipo: "Nacional",
  status: "publicada",
  moeda: "BRL",
  preco_centavos: 80000,
  media_centavos: 120000,
  economia_centavos: 40000,
  desconto_pct: 33,
  datas_sugeridas: "7–14 nov",
  ida: "2026-11-07",
  volta: "2026-11-14",
  fonte_preco: "Aviasales",
  fonte_preco_em: "2026-10-01",
  aviasalesUrl: "https://www.aviasales.com/search/GRU0711SSA14111",
};

async function servidor(t, { marker = "" } = {}) {
  fixaRelogio(t, HOJE);
  const antes = { dir: process.env.AONDE_DATA_DIR, marker: process.env.TRAVELPAYOUTS_MARKER };
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-origem2-"));
  process.env.AONDE_DATA_DIR = dir;
  if (marker) process.env.TRAVELPAYOUTS_MARKER = marker;
  else delete process.env.TRAVELPAYOUTS_MARKER;
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    for (const [chave, valor] of [["AONDE_DATA_DIR", antes.dir], ["TRAVELPAYOUTS_MARKER", antes.marker]]) {
      if (valor === undefined) delete process.env[chave];
      else process.env[chave] = valor;
    }
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (caminho) => {
    const res = await fetch(base + caminho);
    return { status: res.status, html: await res.text() };
  };
}

function opcoes(html) {
  const select = /<select id="origem-[^>]*data-origin-selector[^>]*>([\s\S]*?)<\/select>/.exec(html);
  assert.ok(select, "tem seletor de origem");
  return [...select[1].matchAll(/<option value="([A-Z]{3})"[^>]*?( selected)?>/g)].map((m) => ({
    iata: m[1],
    selecionada: Boolean(m[2]),
  }));
}
const iatas = (html) => opcoes(html).map((o) => o.iata);

/** HTML visivel depois da troca: tira cada elemento marcado, com o conteudo dele. */
function depoisDaTroca(html) {
  let resto = /<main[\s\S]*<\/main>/.exec(html)[0].replace(/<script[\s\S]*?<\/script>/g, "");
  for (;;) {
    const m = /<([a-z][a-z0-9]*)\b[^>]*\sdata-origin-price="[^"]*"[^>]*>/.exec(resto);
    if (!m) return resto.replace(/<[^>]+>/g, " ");
    let fim = m.index + m[0].length;
    if (m[1] !== "input") {
      const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, "g");
      tags.lastIndex = fim;
      for (let nivel = 1; nivel > 0; ) {
        const tag = tags.exec(resto);
        assert.ok(tag, `<${m[1]}> sem fechamento`);
        nivel += tag[1] ? -1 : 1;
        fim = tags.lastIndex;
      }
    }
    resto = resto.slice(0, m.index) + resto.slice(fim);
  }
}

const pacoteCom = (offer) => {
  const pacote = pacoteDoDia("2026-08-23");
  const item = pacote.itens[0];
  return {
    ...pacote,
    itens: [{ ...item, oferta: { ...item.oferta, ...offer, __source: { ...item.oferta.__source, ...offer } } }],
  };
};

// --- M3 --------------------------------------------------------------------

test("M3: oferta ao vivo so com aviasalesUrl marca os CTAs de compra", async (t) => {
  const get = await servidor(t);
  upsert(AO_VIVO);
  const { status, html } = await get(`/ofertas/${AO_VIVO.id}`);
  assert.equal(status, 200);
  assert.ok(iatas(html).includes("REC"));
  const ctas = [...html.matchAll(/<a [^>]*data-oferta-cta="1"[^>]*>/g)].map((m) => m[0]);
  assert.equal(ctas.length, 2, "botao da caixa e barra fixa");
  for (const cta of ctas) assert.match(cta, /href="\/saida\/gru-ssa-vivo\?/);
  assert.match(renderOfferCard(AO_VIVO), /href="\/saida\/gru-ssa-vivo\?/);
});

test("M3: /saida da oferta ao vivo leva ?origem=REC ate o parceiro", async (t) => {
  const get = await servidor(t, { marker: "marker-teste" });
  upsert(AO_VIVO);
  const { status, html } = await get(`/saida/${AO_VIVO.id}?origem=REC`);
  assert.equal(status, 200);
  assert.match(html, /REC0711SSA14111/);
  assert.doesNotMatch(html, /GRU0711SSA14111/);
});

test("M3: sem marker, a busca alternativa preserva a origem valida e ignora as outras", async (t) => {
  const get = await servidor(t);
  upsert(AO_VIVO);
  for (const id of [AO_VIVO.id, "gig-ssa"]) {
    const original = id === "gig-ssa" ? "GIG" : "GRU";
    for (const [pedida, esperada] of [["REC", "REC"], ["rec", "REC"], ["SSA", original], ["ZZZ", original], ["", original]]) {
      const { status, html } = await get(`/saida/${id}?origem=${pedida}`);
      assert.equal(status, 200);
      const aviso = /<p[^>]*data-link-indisponivel[\s\S]*?<\/p>/.exec(html)[0];
      assert.ok(
        aviso.includes(`href="/resultados?origem=${esperada}&amp;destino=SSA"`),
        `${id} ?origem=${pedida}: ${aviso}`
      );
      assert.equal(/saindo de Recife/.test(aviso), esperada === "REC");
    }
  }
});

// --- M4 --------------------------------------------------------------------

test("M4: GET /hoje (GIG->SSA) nao oferece SSA, com ou sem ?origem=", async (t) => {
  const get = await servidor(t);
  for (const q of ["", "&origem=SSA", "&origem=ZZZ"]) {
    const { status, html } = await get(`/hoje?dia=2026-08-23${q}`);
    assert.equal(status, 200);
    const lista = opcoes(html);
    assert.ok(!lista.some((o) => o.iata === "SSA"));
    assert.deepEqual(lista.filter((o) => o.selecionada).map((o) => o.iata), ["GIG"]);
  }
});

test("M4: seletor de /hoje e do detalhe exclui aeroporto da mesma cidade", () => {
  const casos = [
    { origem: "REC", destino: "GRU", fora: ["GRU", "CGH"] },
    { origem: "REC", destino: "CGH", fora: ["GRU", "CGH"] },
    { origem: "REC", destino: "SDU", fora: ["GIG", "SDU"] },
    { origem: "GRU", destino: "BUE", fora: ["EZE", "AEP", "BUE"] },
  ];
  for (const { origem, destino, fora } of casos) {
    const offer = { ...AO_VIVO, origem, destino };
    for (const html of [renderTodayPage(pacoteCom(offer)), renderOfferPage(offer, { hoje: HOJE })]) {
      const lista = iatas(html);
      assert.ok(lista.includes("BSB"));
      for (const iata of fora) assert.ok(!lista.includes(iata), `${origem}->${destino} oferece ${iata}`);
    }
  }
});

test("M4: origem da oferta fora da lista fixa entra selecionada", () => {
  const offer = { ...AO_VIVO, origem: "FLN" };
  for (const html of [renderTodayPage(pacoteCom(offer)), renderOfferPage(offer, { hoje: HOJE })]) {
    assert.deepEqual(opcoes(html).filter((o) => o.selecionada).map((o) => o.iata), ["FLN"]);
  }
});

// --- M5 --------------------------------------------------------------------

const VALOR = /R\$|US\$|USD|abaixo da média|economiza|a menos|média de|Erro de tarifa/;

test("M5: detalhe ao vivo nao deixa preco, media, desconto nem economia apos a troca", () => {
  for (const offer of [AO_VIVO, { ...AO_VIVO, is_erro_tarifa: true }]) {
    const html = renderOfferPage(offer, { hoje: HOJE });
    assert.match(html, /class="det-badge [^"]*" data-origin-price="GRU"/);
    assert.match(html, /class="det-econ" data-origin-price="GRU"/);
    assert.match(html, /<li data-origin-price="GRU">O valor riscado/);
    assert.match(html, /name="precoAlvoCentavos"[^>]*data-origin-price="GRU"/);
    assert.match(html, /class="det-hist" data-origin-price="GRU"/);
    const texto = depoisDaTroca(html);
    assert.doesNotMatch(texto, VALOR);
    assert.match(texto, /Tarifa e vagas mudam o tempo todo/, "a regra geral continua na tela");
  }
});

test("M5: nenhuma oferta editorial com seletor vaza a tarifa original", () => {
  const comSeletor = OFFERS.filter((o) => o.aviasalesUrl);
  assert.ok(comSeletor.length >= 9);
  for (const offer of comSeletor) {
    const texto = depoisDaTroca(renderOfferPage(offer, { hoje: "2026-08-29" }));
    const valores = `${offer.preco} ${offer.preco_usd || ""} ${(offer.semana && offer.semana.tarifa) || ""}`.match(/\d[\d.]*/g);
    for (const valor of new Set(valores)) {
      assert.doesNotMatch(texto, new RegExp(`\\$\\s?${valor.replace(/\./g, "\\.")}(?!\\d)`), `${offer.id}: ${valor}`);
    }
  }
});

test("M5: /hoje marca o selo e o mes de referencia", () => {
  const html = renderTodayPage(pacoteCom({ badge: "33% abaixo da média" }));
  assert.match(html, /class="of-badge badge-desconto" data-origin-price="GIG"/);
  assert.match(html, /class="hoje-mes" data-origin-price="GIG"/);
  const card = /<article class="hoje-card"[\s\S]*?<\/article>/.exec(html)[0];
  assert.doesNotMatch(depoisDaTroca(`<main>${card}</main>`), /R\$|US\$|abaixo da média|Mês mais barato/);
});

test("M5: oferta sem seletor de origem nao ganha marcas", () => {
  const { aviasalesUrl, ...semBusca } = AO_VIVO;
  const main = /<main[\s\S]*<\/main>/.exec(renderOfferPage(semBusca, { hoje: HOJE }))[0];
  assert.doesNotMatch(main, /data-origin-(price|selector)/);
});

test("M5: CSS garante que hidden vence display:flex", () => {
  assert.ok(pageStyles().includes("[hidden] { display: none !important; }"));
});
