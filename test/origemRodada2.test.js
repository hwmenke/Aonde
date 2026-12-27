// Troca de origem (revisao, rodada 2):
//  M3 oferta ao vivo so com aviasalesUrl continua reservavel e guarda a origem;
//  M4 o seletor de /hoje nao oferece o destino nem aeroporto da mesma cidade;
//  M5 nenhum valor da rota original fica na tela depois da troca.
// Rodada 2B: o alerta sai com a origem escolhida e sem o alvo escondido; URL com
// codigo de cidade (SAO) tambem troca de origem; contagem de /hoje por instante.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import { createServer } from "../src/server.js";
import { renderOfferPage, renderOfferCard, renderTodayPage, sharedEnhancementScript } from "../src/render/htmlRenderer.js";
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

// --- Rodada 2B: alerta depois da troca -------------------------------------

/** Roda os trechos reais (seletor + envio do alerta) sobre o form renderizado. */
function paginaComAlerta(html, endereco = "https://aonde.com.br/ofertas/x") {
  const js = sharedEnhancementScript();
  const trecho = (de, ate) => {
    const ini = js.indexOf(de);
    const fim = js.indexOf(ate, ini);
    assert.ok(ini > -1 && fim > ini, de);
    return js.slice(ini, fim);
  };
  const envio = trecho("document.querySelectorAll('[data-newsletter]')", "// Formulario de descadastro");
  const troca = trecho("document.querySelectorAll('[data-origin-selector]')", "\n})();");

  const formHtml = /<form class="det-alert"[\s\S]*?<\/form>/.exec(html)[0];
  const atributo = (tag, nome) => (new RegExp(`\\s${nome}="([^"]*)"`).exec(tag) || [])[1];
  const inputs = [...formHtml.matchAll(/<input\b[^>]*>/g)].map(([tag]) => ({
    tag, name: atributo(tag, "name"), value: atributo(tag, "value") || "",
    hidden: false, disabled: false,
    addEventListener() {}, removeAttribute() {}, setAttribute() {}, focus() {},
  }));
  const rotulos = [...formHtml.matchAll(/<span data-origin-iata-label>([^<]*)</g)].map((m) => ({ textContent: m[1] }));
  const consulta = (sel) => {
    if (sel === "[data-origin-iata-label]") return rotulos;
    const m = /^\[(data-origin-[a-z]+)(?:="([^"]*)")?\]$/.exec(sel);
    if (!m) return [];
    return inputs.filter((i) => (m[2] === undefined ? new RegExp(`\\s${m[1]}\\b`).test(i.tag) : atributo(i.tag, m[1]) === m[2]));
  };

  let enviar;
  let mudou;
  const form = {
    action: "/api/newsletter/subscribe",
    querySelector: (s) => (s === "[data-newsletter-msg]" ? {} : { textContent: "", setAttribute() {}, removeAttribute() {} }),
    querySelectorAll: () => [], setAttribute() {},
    addEventListener: (_e, fn) => { enviar = fn; },
  };
  for (const input of inputs) form[input.name] = input;
  const lista = opcoes(html);
  const select = {
    value: lista.find((o) => o.selecionada).iata,
    options: lista.map((o) => ({ value: o.iata, getAttribute: () => "" })),
    selectedIndex: -1,
    closest: (s) => (s === "main" ? { querySelectorAll: consulta } : null),
    addEventListener: (_e, fn) => { mudou = fn; },
  };
  const corpos = [];
  vm.runInNewContext(`${envio}\n${troca}`, {
    document: { querySelectorAll: (s) => (s === "[data-newsletter]" ? [form] : s === "[data-origin-selector]" ? [select] : []) },
    URL, AbortController, setTimeout: () => 0, clearTimeout() {},
    window: { location: { href: endereco } },
    fetch: async (_url, { body }) => {
      corpos.push(JSON.parse(body));
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ status: "pendente" }) };
    },
  });
  return {
    rotulos,
    escolher(iata) { select.value = iata; mudou(); },
    async enviar() {
      form.email.value = "pessoa@example.com";
      enviar({ preventDefault() {} });
      await new Promise((r) => setImmediate(r));
      return corpos.at(-1);
    },
  };
}

test("2B: alerta apos trocar GRU por REC envia REC, sem o alvo escondido", async () => {
  const pagina = paginaComAlerta(renderOfferPage({ ...AO_VIVO, preco_centavos: 12345 }, { hoje: HOJE }));
  const original = { email: "pessoa@example.com", origem: "GRU", destino: "SSA", precoAlvoCentavos: 12345 };
  assert.deepEqual(await pagina.enviar(), original);

  pagina.escolher("REC");
  assert.deepEqual(await pagina.enviar(), { email: "pessoa@example.com", origem: "REC", destino: "SSA" });
  assert.deepEqual(pagina.rotulos.map((r) => r.textContent), ["REC"], "o texto do alerta acompanha");

  pagina.escolher("GRU");
  assert.deepEqual(await pagina.enviar(), original, "de volta a GRU, o alvo volta");
});

test("2B: pagina aberta com ?origem=REC tambem envia o alerta de REC", async () => {
  const pagina = paginaComAlerta(renderOfferPage(AO_VIVO, { hoje: HOJE }), "https://aonde.com.br/ofertas/x?origem=REC");
  const corpo = await pagina.enviar();
  assert.equal(corpo.origem, "REC");
  assert.ok(!("precoAlvoCentavos" in corpo));
});

// --- Rodada 2B: origem na URL do Aviasales ---------------------------------

/** URL do Aviasales dentro do link tp.media da tela de saida. */
function buscaDoParceiro(html) {
  const href = /<a class="btn btn-green exit-cta" href="([^"]+)"/.exec(html)[1].replace(/&amp;/g, "&");
  return new URL(href).searchParams.get("u");
}

test("2B: ?origem= troca tambem o codigo de cidade da URL do parceiro", async (t) => {
  const get = await servidor(t, { marker: "marker-teste" });
  const casos = [
    ["GRU", "SSA", "SAO1203SSA19031", "REC", "REC1203SSA19031"],
    ["GRU", "SSA", "SAO1203SSA19031", "CGH", "CGH1203SSA19031"],
    ["GRU", "SSA", "SAO1203SSA19031", "GRU", "SAO1203SSA19031"], // sem troca: intacta
    ["GIG", "SSA", "RIO1203SSA1", "REC", "REC1203SSA1"],
    ["CNF", "SSA", "BHZ1203SSA1903c211", "REC", "REC1203SSA1903c211"],
    ["EZE", "SSA", "BUE1203SSA19031", "GRU", "GRU1203SSA19031"],
    ["GRU", "SSA", "GRU1203SSA19031?t=GRUSSA_123", "REC", "REC1203SSA19031"], // bilhete antigo sai
  ];
  for (const [origem, destino, caminho, pedida, esperado] of casos) {
    upsert({ ...AO_VIVO, id: "cidade", origem, destino, aviasalesUrl: `https://www.aviasales.com/search/${caminho}` });
    const { status, html } = await get(`/saida/cidade?origem=${pedida}`);
    assert.equal(status, 200);
    assert.equal(buscaDoParceiro(html), `https://www.aviasales.com/search/${esperado}`, `${caminho} -> ${pedida}`);
  }
});

test("2B: URL que nao da para reescrever vira busca nova saindo da origem pedida", async (t) => {
  const get = await servidor(t, { marker: "marker-teste" });
  for (const aviasalesUrl of [
    "https://www.aviasales.com/search/SAO0711SSA-SSA1411SAO1",
    "https://www.aviasales.com/?origin_iata=SAO&destination_iata=SSA",
    "https://tp.media/r?u=https%3A%2F%2Fwww.aviasales.com%2Fsearch%2FSAO0711SSA14111",
    "nao e url",
  ]) {
    upsert({ ...AO_VIVO, id: "outra", affiliate_url: "https://tp.media/r?p=1", aviasalesUrl });
    const { html } = await get("/saida/outra?origem=REC");
    assert.equal(buscaDoParceiro(html), "https://www.aviasales.com/search/REC0711SSA14111", aviasalesUrl);
  }
});

// --- Rodada 2B: polimento --------------------------------------------------

test("2B: tarifa vencida mais cedo hoje sai da contagem de /hoje e de /ofertas", async (t) => {
  const get = await servidor(t); // relogio: 12h em Brasilia
  upsert({ id: "gig-ssa", origem: "GIG", destino: "SSA", status: "rascunho" });
  upsert({ ...AO_VIVO, expires_at: `${HOJE}T18:00:00-03:00` });
  upsert({ ...AO_VIVO, id: "vencida", expires_at: `${HOJE}T09:00:00-03:00` });
  upsert({ ...AO_VIVO, id: "partiu", ida: HOJE, ida_em: `${HOJE}T09:00:00-03:00` });
  const ofertas = (await get("/ofertas")).html;
  assert.match(ofertas, /class="feed-count">1 oferta ativa</);
  assert.doesNotMatch(ofertas, /\/ofertas\/(vencida|partiu)"/);
  assert.match((await get("/hoje")).html, /<a href="\/ofertas">1 oferta ativa em \/ofertas<\/a>/);
});

test("2B: ctaFine proprio some com a troca; o aviso de comissao fica", () => {
  const ctaFine = "Só R$ 800 <saindo> de São Paulo.";
  const editorial = OFFERS.find((o) => o.id === "gru-fln");
  const detalhe = renderOfferPage({ ...editorial, ctaFine }, { hoje: "2026-08-29" });
  assert.match(detalhe, /<p class="det-buy-fine" data-origin-price="GRU">Só R\$ 800 &lt;saindo&gt;/);
  assert.match(renderOfferPage(AO_VIVO, { hoje: HOJE }), /<p class="det-buy-fine">O Aonde pode receber comissão/);

  const hoje = renderTodayPage(pacoteCom({ ctaFine, aviasalesBuy: false }));
  assert.match(hoje, /<span data-origin-price="GIG"> Só R\$ 800 &lt;saindo&gt; de São Paulo\.<\/span>/);
  const card = /<article class="hoje-card"[\s\S]*?<\/article>/.exec(hoje)[0];
  assert.doesNotMatch(depoisDaTroca(`<main>${card}</main>`), /R\$ 800/);
});
