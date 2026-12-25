// Funil das paginas principais: cada botao leva a algum lugar util, o cartao so
// diz o que a oferta traz, e a busca no parceiro abre nas datas certas.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import {
  renderGuidePage,
  renderGuidesIndexPage,
  renderHomePage,
  renderOfferPage,
  renderOffersPage,
  renderResultsPage,
} from "../src/render/htmlRenderer.js";
import { GUIDE_LIST, OFFERS } from "../src/render/aondeContent.js";
import { buscaNoParceiroHref, estilosRevista, precoAntigo, publicadoEmTexto } from "../src/render/revista.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

const HOJE = "2026-12-21";
const orlando = OFFERS.find((o) => o.id === "gru-mco");
const heroDe = (html) => html.split('class="hero"')[1].split('id="busca"')[0];
const links = (html) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

async function comServidor(t, agora) {
  const antes = { dir: process.env.AONDE_DATA_DIR, marker: process.env.TRAVELPAYOUTS_MARKER };
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-funil-"));
  process.env.AONDE_DATA_DIR = dir;
  process.env.TRAVELPAYOUTS_MARKER = "marcador-teste";
  fixaRelogio(t, agora);
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    for (const [k, v] of [["AONDE_DATA_DIR", antes.dir], ["TRAVELPAYOUTS_MARKER", antes.marker]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { dir, pega: async (u) => (await fetch(base + u)).text() };
}

test("hero: o botao principal nao manda para uma pagina vazia", () => {
  const semEscolha = heroDe(renderHomePage({ hoje: HOJE, temEscolhaDoDia: false }));
  assert.match(semEscolha, /btn-green" href="\/ofertas">/);
  assert.doesNotMatch(semEscolha, /href="\/hoje"/);

  const semNada = heroDe(renderHomePage({ hoje: "2027-02-10", temEscolhaDoDia: false }));
  assert.match(semNada, /btn-green" href="#busca">/);
  assert.doesNotMatch(semNada, /hero-oferta|href="\/hoje"/);
});

test("hero: o destaque repete os dados da oferta e abre a pagina dela", () => {
  const html = heroDe(renderHomePage({ hoje: HOJE, temEscolhaDoDia: false }));
  const card = html.match(/<a class="hero-oferta"[\s\S]*?<\/a>/)[0];
  assert.match(card, /href="\/ofertas\/gru-mco"/);
  for (const dado of [orlando.preco, orlando.media, orlando.datas, orlando.cia]) assert.ok(card.includes(dado), dado);
  assert.match(card, /pode ter mudado/, "preco de julho visto em dezembro leva o aviso");
});

test("cartao: idade do preco vem da publicacao, e so avisa quando ela e antiga", () => {
  assert.equal(publicadoEmTexto({ publicadoEm: "2026-07-25T15:00:00Z" }), "25 jul 2026");
  assert.equal(publicadoEmTexto({}), "");
  assert.equal(publicadoEmTexto({ publicadoEm: "lixo" }), "");
  assert.equal(precoAntigo({ publicadoEm: "2026-12-15T15:00:00Z" }, HOJE), false);
  assert.equal(precoAntigo({ publicadoEm: "2026-07-25T15:00:00Z" }, HOJE), true);
  assert.equal(precoAntigo({ publicadoEm: "2026-07-25T15:00:00Z", fontePrecoEm: "2026-12-20" }, HOJE), false);
});

test("cartao: paradas so aparecem quando a oferta informa", () => {
  const html = (o) => renderOffersPage([], { hoje: HOJE, editoriais: [o] });
  assert.match(html(orlando), /class="fato">[\s\S]*?Voo direto</);
  assert.doesNotMatch(html({ ...orlando, paradas: undefined }).split('id="como-funciona"')[0], /Voo direto/);
});

test("busca no parceiro: datas do achado, ou nenhum link", () => {
  assert.equal(buscaNoParceiroHref(orlando, HOJE), "/saida/voo?origem=GRU&destino=MCO&ida=2027-01-10&volta=2027-01-24");
  assert.equal(buscaNoParceiroHref(orlando, "2027-02-10"), "", "ida ja passou");
  assert.equal(buscaNoParceiroHref({ ...orlando, datas: "janeiro" }, HOJE), "", "sem datas legiveis");
  assert.equal(buscaNoParceiroHref(orlando, ""), "");
});

test("oferta sem link proprio: botao e barra abrem o Aviasales nas mesmas datas", () => {
  const html = renderOfferPage(orlando, { hoje: HOJE });
  const destino = buscaNoParceiroHref(orlando, HOJE);
  const compra = html.match(/<a class="btn btn-green det-buy-cta"[^>]*>[^<]*/)[0];
  const barra = html.match(/<aside class="det-barra"[\s\S]*?<\/aside>/)[0];
  const qDe = (href) => new URL(href, "http://x").searchParams;
  const qCompra = qDe(links(compra)[0]);
  const qBarra = qDe(links(barra)[0]);
  const qDestino = qDe(destino);
  assert.equal(qCompra.get("origem"), qDestino.get("origem"));
  assert.equal(qCompra.get("destino"), qDestino.get("destino"));
  assert.equal(qCompra.get("ida"), qDestino.get("ida"));
  assert.equal(qCompra.get("volta"), qDestino.get("volta"));
  assert.equal(qCompra.get("pagina"), "/ofertas/gru-mco");
  assert.equal(qCompra.get("local"), "oferta");
  assert.equal(qBarra.get("ida"), qDestino.get("ida"));
  assert.equal(qBarra.get("local"), "barra");
  assert.match(compra, /rel="nofollow"/);
  assert.match(html, /Pode ter mudado desde então/);
  assert.doesNotMatch(html, /voos de exemplo desta rota/);
});

test("oferta com link proprio continua saindo por /saida/:id", () => {
  const recGig = OFFERS.find((o) => o.id === "rec-gig");
  const html = renderOfferPage(recGig, { hoje: "2026-09-10" });
  assert.match(html, /det-buy-cta" href="\/saida\/rec-gig"/);
  assert.ok(!links(html).some((h) => h.startsWith("/saida/voo")));
});

test("oferta encerrada nao vende: sem botao de compra e sem barra fixa", () => {
  const html = renderOfferPage(orlando, { hoje: "2027-02-10" });
  assert.doesNotMatch(html, /<a class="btn btn-green det-buy-cta"|<aside class="det-barra"/);
  assert.match(html, /Preço quando publicamos/);
});

test("rotas para pesquisar: respeitam a origem filtrada e nao mostram preco", () => {
  const html = renderOffersPage([], { hoje: HOJE, origem: "REC" });
  const bloco = html.match(/<div class="rotas[ "][\s\S]*?<\/ul><\/div>/)[0];
  const hrefs = links(bloco);
  assert.ok(hrefs.length > 3);
  for (const h of hrefs) {
    const q = new URL(h, "http://x").searchParams;
    assert.equal(q.get("origem"), "REC");
    assert.notEqual(q.get("destino"), "REC");
    assert.ok(q.get("ida") > HOJE && q.get("volta") > q.get("ida"));
  }
  assert.doesNotMatch(bloco, /R\$|US\$/);
});

test("/ofertas: os achados vem antes do formulario de alerta", () => {
  const html = renderOffersPage([], { hoje: HOJE });
  assert.ok(html.indexOf('class="of-card') < html.indexOf('id="news-email-hero"'));
  assert.equal((html.match(/<h1/g) || []).length, 1);
});

test("roteiros: todo link de voo leva origem, destino e datas que a busca aceita", async (t) => {
  const { pega } = await comServidor(t, HOJE);
  for (const g of GUIDE_LIST) {
    const voos = links(renderGuidePage(g.id, { hoje: HOJE })).filter((h) => h.startsWith("/resultados?"));
    assert.ok(voos.length, g.id);
    for (const h of new Set(voos)) {
      const q = new URL(h, "http://x").searchParams;
      assert.equal(q.get("origem"), "GRU", `${g.id}: ${h}`);
      const pagina = await pega(h);
      assert.doesNotMatch(pagina, /Não consultamos nenhuma rota/, `${g.id}: ${h}`);
    }
  }
});

test("/guias: capa so no indice completo, sem perder roteiro", () => {
  const todos = renderGuidesIndexPage();
  assert.match(todos, /rot-grid--capa/);
  assert.equal((todos.match(/class="rot-card"/g) || []).length, GUIDE_LIST.length);
  assert.doesNotMatch(renderGuidesIndexPage({ regiao: "bahia" }), /class="rot-grid rot-grid--capa/);
});

test("/resultados: com voos de exemplo, a saida para o preco real vem primeiro", () => {
  const rota = { origem: "GRU", destino: "SSA", resumo: "" };
  const consulta = { origem: "GRU", destino: "SSA", ida: "2027-02-10", volta: "2027-02-17", adultos: 2 };
  const html = renderResultsPage({ rota, consulta, searched: true, hoje: HOJE });
  assert.ok(html.indexOf('class="res-real"') < html.indexOf("data-res-voo"));
  const saidaRes = links(html).find((h) => h.startsWith("/saida/voo?"));
  const qRes = new URL(saidaRes, "http://x").searchParams;
  assert.equal(qRes.get("origem"), "GRU");
  assert.equal(qRes.get("destino"), "SSA");
  assert.equal(qRes.get("ida"), "2027-02-10");
  assert.equal(qRes.get("volta"), "2027-02-17");
  assert.equal(qRes.get("adultos"), "2");
  assert.equal(qRes.get("pagina"), "/resultados");
  assert.equal(qRes.get("local"), "resultados");
  assert.match(html, /EXEMPLO MAIS BARATO/);

  const voos = [{ cia: "GOL", numero: "G3 1", saida: "06:15", chegada: "08:35", duracao: "2h20", paradas: "Direto", direto: true, preco: "R$ 587", melhor: true }];
  const aoVivo = renderResultsPage({ rota, consulta, searched: true, hoje: HOJE, voos, voosReais: true });
  assert.doesNotMatch(aoVivo, /class="res-real"/);
  assert.match(aoVivo, /MELHOR PREÇO/);
});

test("da home ao parceiro: marker de afiliado no link e clique registrado", async (t) => {
  const { dir, pega } = await comServidor(t, HOJE);
  const home = await pega("/");
  assert.ok(links(home).includes("/ofertas/gru-mco"));
  const oferta = await pega("/ofertas/gru-mco");
  const saida = links(oferta).find((h) => h.startsWith("/saida/voo?"));
  const parceiro = links(await pega(saida)).find((h) => /aviasales|tp\.media/.test(h));
  assert.ok(parceiro.includes("marcador-teste"), parceiro);
  assert.match(decodeURIComponent(parceiro), /GRU1001MCO2401/);
  assert.match(await readFile(path.join(dir, "clicks.jsonl"), "utf8"), /voo:GRU-MCO/);
});

test("/guias: a busca consegue esconder o cartao de capa", () => {
  const css = estilosRevista;
  const mostra = css.indexOf(".rot-grid--capa .rot-card:first-child{");
  const esconde = css.indexOf(".rot-grid--capa .rot-card:first-child[hidden]{display:none;}");
  assert.ok(mostra > 0 && esconde > mostra, "display:grid da capa venceria o atributo hidden");
});

test("ficha do hero e indice de /guias usam as cores da pagina, nao as da faixa escura", () => {
  for (const cor of ["text", "muted", "surface", "green", "on-green"]) {
    assert.ok(estilosRevista.includes(`--pagina-${cor}:var(--${cor})`), `raiz guarda --${cor}`);
    assert.ok(estilosRevista.includes(`--${cor}:var(--pagina-${cor})`), `devolve --${cor}`);
  }
});
