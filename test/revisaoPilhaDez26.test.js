// Regressoes da revisao de 26 dez 2026: atribuicao de cliques, metrica publica
// sem paths arbitrarios, seletor de origem e saida sem link de parceiro.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import { createServer } from "../src/server.js";
import { paginaDoPedido, paginaPublica, resumoSemanal } from "../src/analytics/affiliateClicks.js";
import { eventoPermitido, resetarEventosMemoria } from "../src/analytics/events.js";
import { renderOfferPage, sharedEnhancementScript } from "../src/render/htmlRenderer.js";
import { OFFERS } from "../src/render/aondeContent.js";
import { catalogoDescoberta } from "../src/render/descoberta.js";
import { upsert } from "../src/store/offersStore.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

// Antes da ida de todas as ofertas editoriais: /saida/:id nao abre voo que ja partiu.
const ANTES_DAS_IDAS = "2026-08-30";

const AVIASALES = "https://www.aviasales.com/search/GRU1209MCO19091";

function comEnv(t, nome, valor) {
  const original = process.env[nome];
  if (valor === undefined) delete process.env[nome];
  else process.env[nome] = valor;
  t.after(() => {
    if (original === undefined) delete process.env[nome];
    else process.env[nome] = original;
  });
}

async function comDados(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-dez26-"));
  comEnv(t, "AONDE_DATA_DIR", dir);
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function comServidor(t, { marker } = {}) {
  const dir = await comDados(t);
  comEnv(t, "TRAVELPAYOUTS_MARKER", marker);
  resetarEventosMemoria();
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

async function linhas(dir, nome) {
  const arq = path.join(dir, nome);
  if (!existsSync(arq)) return [];
  return (await readFile(arq, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

function botaoDoParceiro(html) {
  const m = html.match(/<a class="btn btn-green exit-cta" href="([^"]+)"[^>]*data-alvo="([^"]*)"/);
  assert.ok(m, "interstitial tem o botao do parceiro");
  return { url: new URL(m[1].replace(/&amp;/g, "&")), alvo: m[2] };
}

// ---- A08 -----------------------------------------------------------------

test("A08: cliques de /explorar e /calendario sao atribuidos a pagina", async (t) => {
  const { base, dir } = await comServidor(t);
  await fetch(`${base}/saida/hotel?pagina=/explorar`);
  await fetch(`${base}/saida/voo?origem=GRU&destino=REC`, { headers: { Referer: `${base}/calendario?mes=3` } });
  assert.deepEqual((await linhas(dir, "affiliate_clicks.jsonl")).map((l) => l.page), ["/explorar", "/calendario"]);
  const { porPagina } = await (await fetch(`${base}/api/metricas/cliques`)).json();
  assert.deepEqual(porPagina, { "/calendario": 1, "/explorar": 1 });
});

// ---- A02 -----------------------------------------------------------------

test("A02: so slugs do catalogo sao paginas publicas", async (t) => {
  await comDados(t);
  const regiao = catalogoDescoberta().hubs[0].slug;
  for (const ok of ["/guias/salvador", "/destinos/orlando", `/regioes/${regiao}`, "/voos/gru-mco", "/ofertas/gru-eze"]) {
    assert.equal(paginaPublica(ok), true, ok);
  }
  for (const ruim of [
    "/guias/maria-silva",
    "/guias/constructor",
    "/destinos/maria-silva",
    "/regioes/maria-silva",
    "/voos/abc-xyz",
    "/ofertas/maria-silva",
    "/clients/CPF-12345678909",
  ]) {
    assert.equal(paginaPublica(ruim), false, ruim);
  }
});

test("A02: oferta do store so e pagina publica quando publicada", async (t) => {
  await comDados(t);
  upsert({ id: "gru-xap", status: "rascunho" });
  assert.equal(paginaPublica("/ofertas/gru-xap"), false);
  upsert({ id: "gru-xap", status: "publicada" });
  assert.equal(paginaPublica("/ofertas/gru-xap"), true);
});

test("A02: Referer de outra origem nao vira pagina", (t) => {
  comEnv(t, "AONDE_SITE_URL", "https://staging.aonde.example");
  const url = { searchParams: new URLSearchParams() };
  const pagina = (referer, host = "app.interno:8080") => paginaDoPedido({ headers: { host, referer } }, url);
  for (const site of [
    "https://aonde.com.br",
    "https://www.aonde.com.br",
    "http://localhost:3333",
    "http://127.0.0.1:4000",
    "http://app.interno:8080",
    "https://staging.aonde.example",
  ]) {
    assert.equal(pagina(`${site}/guias/salvador?x=1`), "/guias/salvador", site);
  }
  for (const fora of [
    "https://evil.com",
    "https://aonde.com.br.evil.com",
    "https://evilaonde.com.br",
    "http://app.interno:9999",
    "ftp://aonde.com.br",
  ]) {
    assert.equal(pagina(`${fora}/guias/salvador`), "", fora);
  }
  assert.equal(paginaDoPedido({ headers: { referer: "https://evil.com/ofertas" } }, url), "", "sem Host");
});

test("A02: registros antigos sao revalidados na agregacao", async (t) => {
  const dir = await comDados(t);
  const agora = new Date("2026-12-24T15:00:00Z");
  const antigo = (extra) => JSON.stringify({ ts: agora.toISOString(), partner: "aviasales", route: "GRU-MCO", page: "", ...extra });
  await writeFile(
    path.join(dir, "affiliate_clicks.jsonl"),
    [
      antigo({ page: "/guias/maria-silva" }),
      antigo({ page: "/clients/CPF-12345678909" }),
      antigo({ page: "/guias/salvador/" }),
      antigo({ page: "/ofertas/gru-eze" }),
      antigo({ page: 42, partner: "maria@exemplo.com", route: "maria-silva" }),
    ].join("\n") + "\n"
  );
  const r = resumoSemanal({ agora });
  assert.equal(r.total, 5);
  assert.deepEqual(r.porPagina, { "(sem página)": 3, "/guias/salvador": 1, "/ofertas/gru-eze": 1 });
  assert.deepEqual(r.porParceiro, { aviasales: 4, outro: 1 });
  assert.deepEqual(r.porRota, { "GRU-MCO": 4 });
});

// ---- A06 -----------------------------------------------------------------

/** Roda o trecho real do seletor de origem sobre os <a> da pagina renderizada. */
function paginaComSeletor(html) {
  const js = sharedEnhancementScript();
  const ini = js.indexOf("document.querySelectorAll('[data-origin-selector]')");
  assert.ok(ini > -1);
  const trecho = js.slice(ini, js.indexOf("\n})();", ini));
  const base = "https://aonde.com.br";
  const links = [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"[^>]*>/g)].map((m) => ({
    attr: m[1].replace(/&amp;/g, "&"),
    cta: m[0].includes('data-oferta-cta="1"'),
    // Como no navegador: a propriedade href e sempre absoluta.
    get href() { return new URL(this.attr, base).href; },
    set href(v) { this.attr = v; },
    setAttribute(_nome, v) { this.attr = v; },
  }));
  const consulta = (sel) => {
    if (sel === 'a[data-oferta-cta="1"]') return links.filter((l) => l.cta);
    // Forma antiga do seletor: a[href="..."],a[href^="..."]
    const partes = [...sel.matchAll(/a\[href(\^?)="([^"]+)"\]/g)];
    return links.filter((l) => partes.some(([, pre, v]) => (pre ? l.attr.startsWith(v) : l.attr === v)));
  };
  let mudou;
  const id = html.match(/data-origin-selector data-offer-id="([^"]+)"/)[1];
  const select = {
    value: "GRU",
    options: [],
    selectedIndex: -1,
    getAttribute: () => id,
    closest: (s) => (s === "main" ? { querySelectorAll: consulta } : null),
    addEventListener: (_e, fn) => { mudou = fn; },
  };
  const document = {
    querySelectorAll: (s) => (s === "[data-origin-selector]" ? [select] : consulta(s)),
  };
  vm.runInNewContext(trecho, { document, URL });
  return { links, escolher(iata) { select.value = iata; mudou(); } };
}

test("A06: trocar a origem varias vezes atualiza so os botoes da oferta", () => {
  for (const [id, saida] of [["gru-teste", "/saida/gru-teste"], ["hotel", "/saida/oferta/hotel"]]) {
    const html = renderOfferPage({
      id, origem: "GRU", destino: "MCO", cidade: "Orlando", preco: "R$ 2.500", datas: "12–19 set", aviasalesUrl: AVIASALES,
    });
    const pagina = paginaComSeletor(html);
    const ctas = pagina.links.filter((l) => l.cta);
    assert.equal(ctas.length, 2, "botao de compra e barra fixa");
    const outros = pagina.links.filter((l) => !l.cta);
    const antes = outros.map((l) => l.attr);
    assert.ok(antes.some((h) => h.startsWith("/saida/hotel")), "menu tem o link Hotéis");
    for (const iata of ["GIG", "GRU", "REC"]) {
      pagina.escolher(iata);
      for (const l of ctas) assert.equal(l.attr, `${saida}?pagina=%2Fofertas%2F${id}&origem=${iata}`);
    }
    assert.deepEqual(outros.map((l) => l.attr), antes, "nenhum outro link muda");
  }
});

test("A06: a metrica grava a origem realmente usada na busca do parceiro", async (t) => {
  fixaRelogio(t, ANTES_DAS_IDAS);
  const { base, dir } = await comServidor(t, { marker: "777" });
  upsert({ id: "fixa", origem: "GRU", destino: "MCO", preco_centavos: 1, affiliate_url: "https://tp.media/r?p=1", status: "publicada" });
  for (const p of ["/saida/gru-eze?origem=rec", "/saida/gru-eze", "/saida/gru-eze?origem=INVALIDO", "/saida/fixa?origem=REC"]) {
    assert.equal((await fetch(`${base}${p}`)).status, 200, p);
  }
  // "fixa" tem link pronto: o parceiro abre GRU, qualquer que seja o ?origem=.
  assert.deepEqual((await linhas(dir, "affiliate_clicks.jsonl")).map((l) => l.route), ["REC-EZE", "GRU-EZE", "GRU-EZE", "GRU-MCO"]);
});

// ---- A09 -----------------------------------------------------------------

test("A09: eventos de hotel tem alvo proprio por cidade e nao colidem com a oferta 'hotel'", async (t) => {
  const { base, dir } = await comServidor(t);
  upsert({ id: "hotel", origem: "GRU", destino: "MCO", preco_centavos: 1, affiliate_url: "https://tp.media/r?p=1", status: "publicada" });
  const casos = [
    ["/saida/hotel", "hotel:geral"],
    ["/saida/hotel?destino=Orlando", "hotel:orlando"],
    ["/saida/hotel?destino=Foz%20do%20Igua%C3%A7u", "hotel:foz-do-iguacu"],
    ["/saida/oferta/hotel", "hotel"],
  ];
  for (const [p, alvo] of casos) {
    const botao = botaoDoParceiro(await (await fetch(`${base}${p}`)).text());
    assert.equal(botao.alvo, alvo, p);
    const evento = { tipo: "parceiro", local: "saida", alvo: botao.alvo };
    assert.deepEqual(eventoPermitido(evento), evento);
    await fetch(`${base}/api/eventos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(evento),
    });
  }
  const alvos = casos.map(([, alvo]) => alvo);
  const eventos = await linhas(dir, "events.jsonl");
  for (const tipo of ["saida", "parceiro"]) {
    assert.deepEqual(eventos.filter((e) => e.tipo === tipo).map((e) => e.alvo), alvos, tipo);
  }
  assert.deepEqual((await linhas(dir, "affiliate_clicks.jsonl")).map((l) => l.alvo), alvos);
});

// ---- A12 -----------------------------------------------------------------

test("A12: so canal conhecido e origem valida entram no marker", async (t) => {
  fixaRelogio(t, ANTES_DAS_IDAS);
  const { base } = await comServidor(t, { marker: "777" });
  const casos = [
    ["utm_source=wa&origem=REC", "777.wa_gru-eze_rec"],
    ["utm_source=WA", "777.wa_gru-eze"],
    ["utm_source=maria%40exemplo.com", "777.gru-eze"],
    ["utm_source=x.999%26p%3D1", "777.gru-eze"],
    ["utm_source=" + "a".repeat(500), "777.gru-eze"],
    ["origem=REC%26x", "777.gru-eze"],
    ["origem=maria-silva", "777.gru-eze"],
    ["origem=GRU", "777.gru-eze"],
  ];
  for (const [qs, marker] of casos) {
    const { url } = botaoDoParceiro(await (await fetch(`${base}/saida/gru-eze?${qs}`)).text());
    assert.equal(url.searchParams.get("marker"), marker, qs);
  }
});

// ---- A15 -----------------------------------------------------------------

test("A15: oferta editorial com affiliateUrl (camelCase) conta no parceiro certo", async (t) => {
  const { base, dir } = await comServidor(t);
  OFFERS.push({ id: "camel-teste", origem: "GRU", destino: "MCO", cidade: "Orlando", preco: "R$ 1", affiliateUrl: "https://tp.media/r?p=1" });
  t.after(() => OFFERS.splice(OFFERS.findIndex((o) => o.id === "camel-teste"), 1));
  assert.equal((await fetch(`${base}/saida/camel-teste`)).status, 200);
  const [linha] = await linhas(dir, "affiliate_clicks.jsonl");
  assert.equal(linha.partner, "aviasales");
});

// ---- A18 -----------------------------------------------------------------

test("A18: sem link de parceiro, /saida mostra aviso em vez de botao para si mesma", async (t) => {
  fixaRelogio(t, ANTES_DAS_IDAS);
  const { base, dir } = await comServidor(t);
  upsert({ id: "insegura", origem: "GRU", destino: "MCO", cidade: "Orlando", preco_centavos: 1, affiliate_url: "javascript:alert(1)", status: "publicada" });
  for (const [id, status] of [["gru-eze", 200], ["gru-fln", 200], ["insegura", 409], ["gru-lis", 409]]) {
    const res = await fetch(`${base}/saida/${id}`);
    assert.equal(res.status, status, id);
    const html = await res.text();
    assert.ok(!html.includes(`href="/saida/${id}`), `${id}: nenhum link para a propria saida`);
    assert.doesNotMatch(html, /det-buy-cta"|class="det-barra"|data-oferta-cta|<select[^>]*data-origin-selector/, id);
    assert.match(html, /data-link-indisponivel role="status">O link do parceiro para esta oferta não está disponível agora/, id);
  }
  assert.equal((await linhas(dir, "affiliate_clicks.jsonl")).length, 0, "nenhum clique contado");
});
