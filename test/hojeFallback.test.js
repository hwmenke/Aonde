// /hoje nunca vira beco sem saida: sem oferta datada no ar, mostra um destaque
// EVERGREEN do catalogo (rota + guia de destino), sem preco inventado, com
// saidas rastreadas para voo (/saida/voo) e hospedagem (/saida/hotel) que
// contam em affiliate_clicks.jsonl com pagina "/hoje".

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { pacoteDoDia } from "../src/daily/dailyPick.js";
import { destaqueEvergreenDoDia, catalogoDoDestaque } from "../src/daily/destaqueEvergreen.js";
import { renderTodayPage } from "../src/render/htmlRenderer.js";
import { destinoPorId } from "../src/render/destinosEvergreen.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";
import { formatMoeda } from "../src/render/texto.js";
import { toOffer } from "../src/offerAdapter.js";
import { upsert } from "../src/store/offersStore.js";
import { eventoPermitido, estatisticasEventos, resetarEventosMemoria } from "../src/analytics/events.js";
import { datasSugeridas, somarDiasIso } from "../src/flights/consulta.js";

// 3 out 2026: gig-ssa (ida 7 nov) ainda esta no ar.
const COM_OFERTA = "2026-10-03";
// 1 jun 2027: todas as ofertas editoriais ja embarcaram.
const SEM_OFERTA = "2027-06-01";

async function withServer(t) {
  const originalDir = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-hoje-fallback-"));
  process.env.AONDE_DATA_DIR = dir;
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    if (originalDir === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = originalDir;
    await rm(dir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

async function linhasCliques(dir) {
  const arq = path.join(dir, "affiliate_clicks.jsonl");
  if (!existsSync(arq)) return [];
  return (await readFile(arq, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

const semEstilo = (html) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<script[\s\S]*?<\/script>/g, "");

function cartaoDestaque(html) {
  const ini = html.indexOf('<article class="hoje-card hoje-destaque"');
  assert.ok(ini >= 0, "tem o cartao do destaque");
  return html.slice(ini, html.indexOf("</article>", ini) + "</article>".length);
}

const hrefDe = (html, classe) => {
  const m = new RegExp(`<a class="btn [^"]*${classe}" href="([^"]+)"`).exec(html);
  assert.ok(m, `tem o link ${classe}`);
  return m[1].replace(/&amp;/g, "&");
};

// ---------------------------------------------------------------------------
// a) fallback dispara quando nao ha oferta datada
// ---------------------------------------------------------------------------

test("renderer: pacote sem itens mostra o destaque evergreen, nao a pagina vazia", () => {
  const html = renderTodayPage({ dia: SEM_OFERTA, itens: [] });
  assert.doesNotMatch(html, /class="hoje-vazio"/);
  assert.doesNotMatch(html, /Hoje não há uma escolha do dia publicada/);
  const card = cartaoDestaque(html);
  assert.match(card, /Destaque do dia — pesquisa ao vivo no parceiro/);
  const d = destaqueEvergreenDoDia(SEM_OFERTA);
  assert.match(card, new RegExp(`data-destaque="${d.destinoId}"`));
  assert.ok(card.includes(d.resumo.replace(/&/g, "&amp;")), "resumo do guia de destino");
  assert.ok((card.match(/class="hoje-bullet"/g) || []).length >= 2, "destaques do destino");
  assert.match(html, /Sem preço nesta página/);
  assert.doesNotMatch(html, /Preço com fonte e data/, "lista de confianca datada nao aparece sem preco");
  assert.ok(!/undefined|NaN/.test(semEstilo(html)));
});

test("renderer: pacote real de um dia sem ofertas no ar cai no destaque", () => {
  const pacote = pacoteDoDia(SEM_OFERTA);
  assert.equal(pacote.itens.length, 0);
  const html = renderTodayPage(pacote);
  assert.match(html, /class="hoje-card hoje-destaque"/);
});

test("GET /hoje sem oferta no ar: 200, destaque evergreen e indexavel", async (t) => {
  fixaRelogio(t, SEM_OFERTA);
  const { base } = await withServer(t);
  const res = await fetch(`${base}/hoje`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /class="hoje-card hoje-destaque"/);
  assert.doesNotMatch(html, /class="hoje-vazio"/);
  assert.doesNotMatch(html, /<meta name="robots" content="noindex/);
  assert.match(html, new RegExp(`data-destaque="${destaqueEvergreenDoDia(SEM_OFERTA).destinoId}"`));
});

// ---------------------------------------------------------------------------
// b) deterministico no dia, rotaciona entre dias
// ---------------------------------------------------------------------------

test("destaque: mesmo dia sempre da o mesmo destino (string, Date e render)", () => {
  const a = destaqueEvergreenDoDia("2027-03-10");
  const b = destaqueEvergreenDoDia("2027-03-10");
  assert.deepEqual(a, b);
  // 10 mar 2027, 09h e 23h em Brasilia: mesmo dia de produto.
  assert.equal(destaqueEvergreenDoDia(new Date("2027-03-10T12:00:00Z")).destinoId, a.destinoId);
  assert.equal(destaqueEvergreenDoDia(new Date("2027-03-11T02:00:00Z")).destinoId, a.destinoId);
  assert.equal(
    cartaoDestaque(renderTodayPage({ dia: "2027-03-10", itens: [] })),
    cartaoDestaque(renderTodayPage({ dia: "2027-03-10", itens: [] }))
  );
});

test("destaque: dias seguidos trocam de destino e o ciclo cobre o catalogo inteiro", () => {
  const catalogo = catalogoDoDestaque();
  assert.ok(catalogo.length >= 5, "catalogo curado tem variedade");
  const ids = [];
  const inicio = Date.UTC(2027, 0, 1);
  for (let i = 0; i < catalogo.length; i++) {
    const dia = new Date(inicio + i * 86400000).toISOString().slice(0, 10);
    ids.push(destaqueEvergreenDoDia(dia).destinoId);
  }
  for (let i = 1; i < ids.length; i++) assert.notEqual(ids[i], ids[i - 1], "dias seguidos nao repetem");
  assert.equal(new Set(ids).size, catalogo.length, "todo destino aparece no ciclo");
});

test("catalogo: so rotas com guia de destino real, IATAs validos e cidade de hotel", () => {
  for (const { rota, destino } of catalogoDoDestaque()) {
    assert.ok(destinoPorId(destino.id), destino.id);
    assert.match(rota.origem, /^[A-Z]{3}$/);
    assert.match(rota.destino, /^[A-Z]{3}$/);
    assert.ok(destino.iatas.includes(rota.destino), `${destino.id} chega por ${rota.destino}`);
  }
  const d = destaqueEvergreenDoDia("2027-01-01");
  assert.ok(d.cidadeHotel);
  assert.equal(d.hrefDestino, `/destinos/${d.destinoId}`);
});

// ---------------------------------------------------------------------------
// c) CTAs rastreados
// ---------------------------------------------------------------------------

test("destaque: voo e hotel passam por /saida com pagina=/hoje; guia e alertas presentes", () => {
  const html = renderTodayPage({ dia: SEM_OFERTA, itens: [] });
  const card = cartaoDestaque(html);
  const d = destaqueEvergreenDoDia(SEM_OFERTA);

  const voo = new URL(hrefDe(card, "hoje-cta-voo"), "https://aonde.com.br");
  assert.equal(voo.pathname, "/saida/voo");
  assert.equal(voo.searchParams.get("origem"), d.origem);
  assert.equal(voo.searchParams.get("destino"), d.destino);
  assert.equal(voo.searchParams.get("pagina"), "/hoje");
  assert.match(voo.searchParams.get("ida"), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(voo.searchParams.get("volta"), /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(voo.searchParams.get("volta") > voo.searchParams.get("ida"));
  assert.ok(voo.searchParams.get("ida") > SEM_OFERTA, "ida no futuro");

  const hotel = new URL(hrefDe(card, "hoje-cta-hotel"), "https://aonde.com.br");
  assert.equal(hotel.pathname, "/saida/hotel");
  assert.equal(hotel.searchParams.get("destino"), d.cidadeHotel);
  assert.equal(hotel.searchParams.get("pagina"), "/hoje");

  assert.match(card, /pagina=%2Fhoje/);
  assert.match(card, new RegExp(`href="/destinos/${d.destinoId}"`));
  assert.match(card, /href="\/alertas"/);
  assert.match(html, /data-newsletter/, "faixa de alertas continua na pagina");
});

test("destaque em previa de dia passado: datas da busca nunca ficam no passado", (t) => {
  fixaRelogio(t, SEM_OFERTA);
  const card = cartaoDestaque(renderTodayPage({ dia: "2026-01-05", itens: [] }));
  const voo = new URL(hrefDe(card, "hoje-cta-voo"), "https://aonde.com.br");
  assert.ok(voo.searchParams.get("ida") > SEM_OFERTA);
});

test("destaque mostra o roteiro dia a dia quando o destino tem guia editorial", () => {
  const inicio = Date.UTC(2027, 0, 1);
  let dia = "";
  for (let i = 0; i < catalogoDoDestaque().length && !dia; i++) {
    const k = new Date(inicio + i * 86400000).toISOString().slice(0, 10);
    if (destaqueEvergreenDoDia(k).guia) dia = k;
  }
  assert.ok(dia, "algum destino do ciclo tem roteiro editorial");
  const d = destaqueEvergreenDoDia(dia);
  const card = cartaoDestaque(renderTodayPage({ dia, itens: [] }));
  assert.match(d.guia.href, /^\/guias\/[a-z0-9-]+$/);
  assert.ok(card.includes(`href="${d.guia.href}">Roteiro dia a dia`));
});

// ---------------------------------------------------------------------------
// d) nada de preco inventado
// ---------------------------------------------------------------------------

test("destaque: sem R$, sem tarifa, sem desconto em nenhum dia do ciclo", () => {
  const n = catalogoDoDestaque().length;
  const inicio = Date.UTC(2027, 0, 1);
  for (let i = 0; i < n; i++) {
    const dia = new Date(inicio + i * 86400000).toISOString().slice(0, 10);
    const html = renderTodayPage({ dia, itens: [] });
    const card = cartaoDestaque(html);
    const texto = card.replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(card, /R\$/, dia);
    assert.doesNotMatch(texto, /\d+[.,]\d{2}\b/, `${dia}: sem numero com cara de tarifa`);
    assert.doesNotMatch(texto, /\d+\s*%|desconto|abaixo da média para esta rota|USD|US\$/i, dia);
    assert.doesNotMatch(card, /class="of-preco"|hoje-preco-row|hoje-fonte-preco/, dia);
    assert.doesNotMatch(semEstilo(html), /R\$/, `${dia}: pagina inteira sem R$`);
  }
});

// ---------------------------------------------------------------------------
// e) oferta datada continua vencendo
// ---------------------------------------------------------------------------

test("renderer: com oferta datada no ar, mostra a oferta e nao o destaque", () => {
  const pacote = pacoteDoDia(COM_OFERTA);
  assert.ok(pacote.itens.length > 0);
  const html = renderTodayPage(pacote);
  assert.match(html, /class="hoje-card"/);
  assert.doesNotMatch(html, /class="hoje-card hoje-destaque"/);
  assert.match(html, /Preço com fonte e data/);
  assert.match(html, /class="of-preco"/);
});

test("GET /hoje com oferta no ar (e ?dia= de previa) mostra a oferta datada", async (t) => {
  fixaRelogio(t, COM_OFERTA);
  const { base } = await withServer(t);
  const hoje = await (await fetch(`${base}/hoje`)).text();
  assert.match(hoje, /class="hoje-card"/);
  assert.doesNotMatch(hoje, /class="hoje-card hoje-destaque"/);

  const previa = await (await fetch(`${base}/hoje?dia=2026-08-21`)).text();
  assert.match(previa, /class="hoje-card"/);
  assert.doesNotMatch(previa, /class="hoje-card hoje-destaque"/);
  assert.match(previa, /class="hoje-aviso"/);
  assert.match(previa, /<meta name="robots" content="noindex/);
});

test("GET /hoje?dia= de previa sem oferta: destaque daquele dia, aviso e noindex", async (t) => {
  fixaRelogio(t, SEM_OFERTA);
  const { base } = await withServer(t);
  const html = await (await fetch(`${base}/hoje?dia=2027-07-15`)).text();
  assert.match(html, new RegExp(`data-destaque="${destaqueEvergreenDoDia("2027-07-15").destinoId}"`));
  assert.match(html, /class="hoje-aviso"/);
  assert.match(html, /<meta name="robots" content="noindex/);

  const invalida = await (await fetch(`${base}/hoje?dia=lixo`)).text();
  assert.match(invalida, /Não entendemos a data <strong>lixo/);
  assert.match(invalida, /class="hoje-card hoje-destaque"/);
});

// ---------------------------------------------------------------------------
// f) os cliques do /hoje contam na metrica norte
// ---------------------------------------------------------------------------

test("clicar nos CTAs do destaque registra cliques aviasales e hotellook com pagina /hoje", async (t) => {
  fixaRelogio(t, SEM_OFERTA);
  const { base, dir } = await withServer(t);
  const html = await (await fetch(`${base}/hoje`)).text();
  const card = cartaoDestaque(html);

  const voo = await fetch(`${base}${hrefDe(card, "hoje-cta-voo")}`, { redirect: "manual" });
  assert.equal(voo.status, 200);
  await voo.text();
  const hotel = await fetch(`${base}${hrefDe(card, "hoje-cta-hotel")}`, { redirect: "manual" });
  assert.equal(hotel.status, 200);
  await hotel.text();

  const linhas = await linhasCliques(dir);
  assert.equal(linhas.length, 2);
  const d = destaqueEvergreenDoDia(SEM_OFERTA);
  const cliqueVoo = linhas.find((l) => l.partner !== "hotellook");
  const cliqueHotel = linhas.find((l) => l.partner === "hotellook");
  assert.ok(cliqueVoo && cliqueHotel);
  assert.equal(cliqueVoo.partner, "aviasales");
  assert.equal(cliqueVoo.page, "/hoje");
  assert.match(cliqueVoo.route || "", new RegExp(`${d.origem}.*${d.destino}`));
  assert.equal(cliqueHotel.page, "/hoje");

  const met = await (await fetch(`${base}/api/metricas/cliques`)).json();
  assert.equal(met.porPagina["/hoje"], 2);
});

// ---------------------------------------------------------------------------
// g) erro de servidor continua com a tela amigavel
// ---------------------------------------------------------------------------

test("erro: true continua mostrando o estado de erro com Tentar de novo, sem destaque", () => {
  const html = renderTodayPage(null, { erro: true });
  assert.match(html, /role="alert"/);
  assert.match(html, /Não conseguimos carregar a escolha do dia/);
  assert.match(html, /href="\/hoje">Tentar de novo/);
  assert.doesNotMatch(html, /class="hoje-card hoje-destaque"/);
  assert.match(html, /<meta name="robots" content="noindex/);
});

// ---------------------------------------------------------------------------
// Revisao: textos curtos e alt honestos.

test("destaque: 'Aeroporto' nao corta em inicial abreviada (John F. Kennedy)", () => {
  const item = catalogoDoDestaque().find((c) => c.rota.destino === "JFK");
  assert.ok(item, "catalogo tem GRU-JFK");
  const d = destaqueEvergreenDoDia(SEM_OFERTA, { catalogo: [item] });
  const aero = d.destaques.find((x) => x.rotulo === "Aeroporto");
  assert.ok(aero, "tem destaque de aeroporto");
  assert.match(aero.texto, /John F\. Kennedy \(JFK\)/);
});

test("destaque: foto de roteiro de outro lugar nao e rotulada como a cidade (FOR -> Jeri)", () => {
  // Acha, a partir de SEM_OFERTA, o dia cuja rotacao cai em GRU-FOR.
  const n = catalogoDoDestaque().length;
  let dia = null;
  for (let k = 0; k < n && !dia; k++) {
    const cand = new Date(Date.parse(`${SEM_OFERTA}T12:00:00Z`) + k * 86400000).toISOString().slice(0, 10);
    if (destaqueEvergreenDoDia(cand).destino === "FOR") dia = cand;
  }
  assert.ok(dia, "algum dia da rotacao cai em GRU-FOR");
  const d = destaqueEvergreenDoDia(dia);
  assert.equal(d.guia && d.guia.id, "jeri");
  const card = cartaoDestaque(renderTodayPage({ dia, itens: [] }));
  assert.doesNotMatch(card, /alt="Foto de Fortaleza"/);
  assert.match(card, /alt="Foto do roteiro Jericoacoara[^"]*"/);
  assert.match(card, />Roteiro dia a dia: Jericoacoara[^<]*</);
  assert.match(card, /destino=Fortaleza/, "hospedagem continua na cidade de destino do voo");
});

// ---------------------------------------------------------------------------
// Revisao Codex (PR #93): regressoes.

test("evento do CTA de /hoje (local hoje) e gravado por POST /api/eventos", async (t) => {
  fixaRelogio(t, SEM_OFERTA);
  resetarEventosMemoria();
  t.after(() => resetarEventosMemoria());
  const { base, dir } = await withServer(t);
  const card = cartaoDestaque(await (await fetch(`${base}/hoje`)).text());
  const m = /class="btn [^"]*hoje-cta-voo"[^>]*data-evento="([^"]+)" data-local="([^"]+)" data-alvo="([^"]+)"/.exec(card);
  assert.ok(m, "CTA de voo tem data-evento/local/alvo");
  const corpo = { tipo: m[1], local: m[2], alvo: m[3] };
  assert.deepEqual(corpo, { tipo: "saida", local: "hoje", alvo: `voo:${destaqueEvergreenDoDia(SEM_OFERTA).origem}-${destaqueEvergreenDoDia(SEM_OFERTA).destino}` });
  assert.deepEqual(eventoPermitido(corpo), corpo);

  const res = await fetch(`${base}/api/eventos`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  assert.equal(res.status, 204);
  assert.deepEqual(estatisticasEventos(), { gravados: 1, ignorados: 0, duplicados: 0 });
  const linhas = (await readFile(path.join(dir, "events.jsonl"), "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].local, "hoje");
  assert.equal(linhas[0].alvo, corpo.alvo);
});

test("'Quando ir' do destaque nao contradiz o guia do destino (Recife e todo o catalogo)", () => {
  for (const item of catalogoDoDestaque()) {
    const d = destaqueEvergreenDoDia(SEM_OFERTA, { catalogo: [item] });
    const quando = d.destaques.find((x) => x.rotulo === "Quando ir");
    assert.ok(quando && quando.texto, `${item.destino.id}: tem Quando ir`);
    assert.ok(item.destino.quandoIr, `${item.destino.id}: guia tem quandoIr`);
    assert.ok(
      item.destino.quandoIr.startsWith(quando.texto),
      `${item.destino.id}: "${quando.texto}" vem do guia /destinos/${item.destino.id}`
    );
  }
  const recife = catalogoDoDestaque().find((c) => c.destino.id === "recife");
  assert.ok(recife);
  const texto = destaqueEvergreenDoDia(SEM_OFERTA, { catalogo: [recife] }).destaques.find((x) => x.rotulo === "Quando ir").texto;
  assert.match(texto, /Setembro–março/);
  assert.doesNotMatch(texto, /abril a julho \(menos chuva/i);
  assert.match(recife.rota.meses, /setembro a março/, "rota GRU-REC tambem alinhada ao guia");
});

test("?dia=9999-12-31: link de voo nunca leva ano 10000 nem volta=null", async (t) => {
  assert.equal(somarDiasIso("9999-12-31", 30), null);
  assert.equal(somarDiasIso("9999-12-01", 30), "9999-12-31");
  assert.equal(somarDiasIso("9999-12-02", 30), null, "estouraria o ano");
  assert.deepEqual(datasSugeridas("9999-12-31"), { ida: null, volta: null });
  assert.deepEqual(datasSugeridas("9999-11-26"), { ida: null, volta: null }, "ida valida sem volta valida: nenhuma");
  assert.deepEqual(datasSugeridas("2027-06-01"), { ida: "2027-07-01", volta: "2027-07-08" });

  fixaRelogio(t, SEM_OFERTA);
  const { base } = await withServer(t);
  const html = await (await fetch(`${base}/hoje?dia=9999-12-31`)).text();
  assert.equal(html.includes("10000-"), false);
  assert.doesNotMatch(html, /=null|undefined|NaN/);
  const href = hrefDe(cartaoDestaque(html), "hoje-cta-voo");
  const voo = new URL(href, "https://aonde.com.br");
  assert.equal(voo.pathname, "/saida/voo");
  assert.equal(voo.searchParams.has("ida"), false);
  assert.equal(voo.searchParams.has("volta"), false);
  assert.ok(voo.searchParams.get("origem") && voo.searchParams.get("destino"));
  assert.equal(voo.searchParams.get("pagina"), "/hoje");
  const saida = await fetch(`${base}${href}`, { redirect: "manual" });
  assert.ok(saida.status < 500, `saida sem datas nao quebra (${saida.status})`);
  await saida.text();
});

test("/hoje nao diz que nao ha tarifa conferida no ar quando /ofertas tem ofertas ativas", async (t) => {
  fixaRelogio(t, COM_OFERTA);
  const { base } = await withServer(t);
  upsert({ id: "gig-ssa", origem: "GIG", destino: "SSA", cidade: "Salvador", status: "rascunho" });

  const ofertas = await (await fetch(`${base}/ofertas`)).text();
  const n = Number((/(\d+) ofertas? ativas?/.exec(ofertas) || [])[1]);
  assert.ok(n > 0, "/ofertas tem ofertas ativas");

  const hoje = await (await fetch(`${base}/hoje`)).text();
  assert.match(hoje, /class="hoje-card hoje-destaque"/, "escolha do dia vazia: cai no destaque");
  assert.doesNotMatch(hoje, /não há achado com tarifa conferida no ar/);
  const rotulo = n === 1 ? "1 oferta ativa" : `${n} ofertas ativas`;
  assert.ok(hoje.includes(`<a href="/ofertas">${rotulo} em /ofertas</a>`), "aponta para as ofertas ativas com a mesma contagem");
});

test("renderer: sem ofertas ativas a copy de 'nada no ar' continua valendo", () => {
  const html = renderTodayPage({ dia: SEM_OFERTA, itens: [] }, { ofertasAtivas: 0 });
  assert.match(html, /Hoje não há achado com tarifa conferida no ar/);
  const com = renderTodayPage({ dia: SEM_OFERTA, itens: [] }, { ofertasAtivas: 3 });
  assert.doesNotMatch(com, /não há achado com tarifa conferida no ar/);
  assert.match(com, /3 ofertas ativas em \/ofertas/);
});

test("GET /hoje sem nenhuma oferta ativa em /ofertas mantem o aviso honesto", async (t) => {
  fixaRelogio(t, SEM_OFERTA);
  const { base } = await withServer(t);
  const ofertas = await (await fetch(`${base}/ofertas`)).text();
  assert.doesNotMatch(ofertas, /\b[1-9]\d* ofertas? ativas?/);
  const hoje = await (await fetch(`${base}/hoje`)).text();
  assert.match(hoje, /Hoje não há achado com tarifa conferida no ar/);
});

// ---------------------------------------------------------------------------
// A17: preco ao vivo sai na moeda da oferta, nunca rotulado como real.

const DEAL = {
  origin: "GRU", destination: "EZE", departDate: "2027-08-10", returnDate: "2027-08-17",
  price: 268, airline: "G3", link: "https://tp.media/r?p=1",
};

test("A17: preco e media ao vivo em USD, EUR e BRL usam a moeda do deal", () => {
  const casos = [
    ["USD", "US$ 268", "US$ 1.400,50"],
    ["EUR", "€ 268", "€ 1.400,50"],
    ["BRL", "R$ 268", "R$ 1.400,50"],
    [undefined, "R$ 268", "R$ 1.400,50"],
  ];
  for (const [currency, preco, media] of casos) {
    const offer = {
      ...toOffer({ ...DEAL, currency }, { mediaCentavos: 140050, status: "publicada" }),
      cidade: "Buenos Aires",
    };
    const pacote = pacoteDoDia(SEM_OFERTA, { offers: [offer] });
    assert.equal(pacote.itens.length, 1);
    assert.equal(pacote.itens[0].oferta.preco, preco);
    assert.equal(pacote.itens[0].oferta.media, media);
    const html = renderTodayPage(pacote);
    assert.ok(html.includes(`<span class="of-preco">${preco}</span>`), preco);
    assert.ok(html.includes(encodeURIComponent(preco)), "mensagem do WhatsApp na mesma moeda");
    if (preco.startsWith("R$")) continue;
    assert.doesNotMatch(semEstilo(html), /R\$|R%24/, `${currency}: nada rotulado como real`);
  }
});

test("A17: formatMoeda aceita caixa baixa, cai em real sem moeda e nao quebra com codigo invalido", () => {
  assert.equal(formatMoeda(26850, " usd "), "US$ 268,50");
  assert.equal(formatMoeda(184700, ""), "R$ 1.847");
  assert.equal(formatMoeda(184700, null), "R$ 1.847");
  assert.equal(formatMoeda(184700, "EURO"), "EURO 1.847");
  assert.equal(formatMoeda(undefined, "USD"), "");
});
