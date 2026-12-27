// A05: tarifa vencida (em qualquer campo de validade) encerra a oferta em
// todas as superficies, mesmo com a ida ainda no futuro.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { pacoteDoDia } from "../src/daily/dailyPick.js";
import { feedCurado } from "../src/offers/emptyFeed.js";
import { ofertaEncerrada, ofertasAtivas, referenciaDeDatas, tarifaExpirada, ultimoDiaDaOferta } from "../src/offerDeparture.js";
import { ofertaPodeSerEnviada, viagemAindaVale } from "../src/offers/elegibilidade.js";
import { GUIDES, OFFERS } from "../src/render/aondeContent.js";
import { ofertasDoRoteiro } from "../src/render/guideLinks.js";
import { renderGuidePage, renderHomePage, renderOfferPage } from "../src/render/htmlRenderer.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

const HOJE = "2026-12-26";
const AGORA = new Date("2026-12-26T15:00:00Z"); // 12h em Brasilia
const VENCIDA = "2026-12-26T14:59:00Z";
const VALIDA = "2026-12-26T15:01:00Z";
const CAMPOS = [
  "expires_at",
  "expiresAt",
  "supplier_expires_at",
  "supplierExpiresAt",
  "expira_em",
  "expiraEm",
  "valid_until",
  "validUntil",
];
const BANNER = /Esta oferta já encerrou — a validade deste preço já passou\./;

const live = (id, extra = {}) => ({
  id,
  status: "publicada",
  origem: "GRU",
  destino: "LIS",
  cidade: "Lisboa",
  tipo: "Internacional",
  preco_centavos: 150000,
  ida: "2027-02-01",
  volta: "2027-02-10",
  affiliate_url: `https://www.aviasales.com/search/${id}`,
  ...extra,
});
const editorial = (id, extra = {}) => ({
  ...OFFERS.find((o) => o.id === id),
  ida: "2027-02-01",
  volta: "2027-02-10",
  ...extra,
});

test("ofertaEncerrada e ofertasAtivas: tarifa vencida encerra, em todos os nomes de campo", () => {
  for (const campo of CAMPOS) {
    assert.equal(ofertaEncerrada(live("a", { [campo]: VENCIDA }), AGORA), true, campo);
    assert.equal(ofertaEncerrada(live("a", { [campo]: VALIDA }), AGORA), false, campo);
    // Alertas e resumo semanal usam esta.
    assert.equal(ofertaPodeSerEnviada(live("a", { [campo]: VENCIDA }), AGORA), false, campo);
    assert.equal(ofertaPodeSerEnviada(live("a", { [campo]: VALIDA }), AGORA), true, campo);
  }
  const offers = [live("vencida", { expires_at: VENCIDA }), live("viva")];
  assert.deepEqual(ofertasAtivas(offers, AGORA).map((o) => o.id), ["viva"]);
  const feed = feedCurado(offers, [], AGORA);
  assert.deepEqual([feed.activeCount, feed.expiredCount], [1, 1]);
});

test("referenciaDeDatas: o instante so serve de relogio no proprio dia", () => {
  assert.deepEqual(referenciaDeDatas({ hoje: HOJE, agora: AGORA }), { dia: HOJE, referencia: AGORA });
  assert.deepEqual(referenciaDeDatas({ hoje: "2026-12-30", agora: AGORA }), { dia: "2026-12-30", referencia: "2026-12-30" });
  assert.deepEqual(referenciaDeDatas({ agora: AGORA }), { dia: HOJE, referencia: AGORA });
  assert.deepEqual(referenciaDeDatas({ hoje: HOJE }), { dia: HOJE, referencia: HOJE });
  assert.deepEqual(referenciaDeDatas(), { dia: "", referencia: "" });
});

test("pacoteDoDia: tarifa vencida sai; instante e exato e dia vale inteiro", () => {
  const ids = (data, offers) => pacoteDoDia(data, { offers }).itens.map((i) => i.oferta.id);
  for (const campo of CAMPOS) {
    const offers = [editorial("gig-ssa", { [campo]: VENCIDA }), editorial("gru-fln", { [campo]: VALIDA })];
    assert.deepEqual(ids(AGORA, offers), ["gru-fln"], campo);
    // So o dia: as duas ainda valem no dia em que vencem, e nenhuma no seguinte.
    assert.deepEqual(ids(HOJE, offers).sort(), ["gig-ssa", "gru-fln"], campo);
    assert.deepEqual(ids(HOJE, offers), ids(HOJE, offers), campo);
    assert.deepEqual(ids("2026-12-27", offers), [], campo);
    assert.equal(pacoteDoDia(AGORA, { offers }).itens[0].oferta[campo], VALIDA, `${campo} segue no view-model`);
  }
});

test("detalhe: tarifa vencida mostra encerrada, sem CTA do parceiro, com noindex", () => {
  for (const offer of [
    ...CAMPOS.map((campo) => live("x", { [campo]: VENCIDA })),
    ...CAMPOS.map((campo) => editorial("gig-ssa", { [campo]: VENCIDA })),
  ]) {
    const html = renderOfferPage(offer, { hoje: HOJE, agora: AGORA });
    assert.match(html, BANNER);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.doesNotMatch(html, /class="btn btn-green det-buy-cta"/);
    assert.doesNotMatch(html, /href="\/saida\/(?!hotel)/);
    assert.doesNotMatch(html, /"@type":"Product"/);
  }
  const viva = renderOfferPage(live("x", { expires_at: VALIDA }), { hoje: HOJE, agora: AGORA });
  assert.doesNotMatch(viva, /class="det-encerrada"/);
  assert.match(viva, /class="btn btn-green det-buy-cta" href="\/saida\/x/);

  const embarcou = renderOfferPage(live("x", { ida: "2026-12-20", expires_at: VENCIDA }), { hoje: HOJE, agora: AGORA });
  assert.match(embarcou, /Esta oferta já encerrou — as datas já passaram\./);
});

test("relacionadas e home nao mostram tarifa vencida", () => {
  const offers = [...CAMPOS.map((campo) => live(`vencida-${campo}`, { [campo]: VENCIDA })), live("viva", { expires_at: VALIDA })];
  const detalhe = renderOfferPage(live("atual"), { related: offers, hoje: HOJE, agora: AGORA });
  assert.match(detalhe, /class="rel-card" href="\/ofertas\/viva"/);
  assert.doesNotMatch(detalhe, /vencida-/);

  const home = renderHomePage({ offers, hoje: HOJE, agora: AGORA });
  assert.match(home, /href="\/ofertas\/viva"/);
  assert.doesNotMatch(home, /vencida-/);
});

test("roteiro: achado com tarifa vencida nao aparece em nenhum bloco", () => {
  const offers = [editorial("gig-ssa", { id: "ssa-vencida", expires_at: VENCIDA }), editorial("gig-ssa", { id: "ssa-viva" })];
  const guia = Object.values(GUIDES).find((g) => ofertasDoRoteiro(g, { offers, dia: "2026-12-01" }).length === 2);
  assert.ok(guia, "roteiro de Salvador");
  assert.deepEqual(ofertasDoRoteiro(guia, { offers, data: AGORA }).map((o) => o.id), ["ssa-viva"]);
  const html = renderGuidePage(guia.id, { hoje: AGORA, offers });
  assert.match(html, /\/ofertas\/ssa-viva"/);
  assert.doesNotMatch(html, /ssa-vencida/);
});

test("vale o prazo que vencer primeiro, em qualquer ordem de campos", () => {
  for (const cedo of CAMPOS) {
    for (const tarde of CAMPOS.filter((c) => c !== cedo)) {
      const caso = `${cedo} antes de ${tarde}`;
      const vencida = live("a", { [tarde]: "2027-01-10T12:00:00Z", [cedo]: VENCIDA });
      assert.equal(tarifaExpirada(vencida, AGORA), true, caso);
      assert.equal(tarifaExpirada({ ...vencida, [cedo]: VALIDA }, AGORA), false, caso);
      assert.equal(ultimoDiaDaOferta({ ...vencida, [cedo]: "2027-01-05" }, AGORA), "2027-01-05", caso);
      // Mesmo dia: o instante vem antes do fim do dia.
      assert.equal(tarifaExpirada({ [tarde]: HOJE, [cedo]: VENCIDA }, AGORA), true, caso);
    }
  }
});

async function servidor(t) {
  fixaRelogio(t, AGORA.toISOString());
  const antes = { dir: process.env.AONDE_DATA_DIR, marker: process.env.TRAVELPAYOUTS_MARKER };
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-tarifa-"));
  process.env.AONDE_DATA_DIR = dir;
  process.env.TRAVELPAYOUTS_MARKER = "123456";
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    for (const [nome, valor] of [["AONDE_DATA_DIR", antes.dir], ["TRAVELPAYOUTS_MARKER", antes.marker]]) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, base: `http://127.0.0.1:${server.address().port}` };
}

test("HTTP: /saida, detalhe, relacionadas, home e sitemap tratam a tarifa vencida como encerrada", async (t) => {
  const { dir, base } = await servidor(t);
  const vencidas = [
    ...CAMPOS.map((campo, i) => live(`vencida-${campo.toLowerCase()}-${i}`, { [campo]: VENCIDA })),
    // Mesmo com aviasalesUrl, que monta o link do parceiro na hora.
    live("vencida-wrap", { expires_at: VENCIDA, aviasalesUrl: "https://www.aviasales.com/search/GRU0102LIS10021" }),
  ];
  await writeFile(
    path.join(dir, "offers.json"),
    JSON.stringify([...vencidas, live("viva", { expires_at: "2026-12-26T18:00:00Z" })]),
    "utf8"
  );
  const get = (p) => fetch(base + p, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 teste" } });
  const cliques = path.join(dir, "clicks.jsonl");

  for (const { id } of vencidas) {
    for (const rota of [`/saida/${id}`, `/ofertas/${id}`]) {
      const res = await get(rota);
      const html = await res.text();
      assert.equal(res.status, 200, rota);
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow", rota);
      assert.match(html, BANNER, rota);
      assert.doesNotMatch(html, /tp\.media\/r|aviasales\.com\/search/, rota);
      assert.doesNotMatch(html, /class="btn btn-green det-buy-cta"/, rota);
    }
  }
  await assert.rejects(access(cliques), "saida de tarifa vencida nao conta clique");

  const saida = await get("/saida/viva");
  assert.equal(saida.status, 200);
  assert.match(await saida.text(), /aviasales\.com\/search\/viva/);
  await access(cliques);

  for (const rota of ["/ofertas/viva", "/", "/sitemap.xml"]) {
    const html = await (await get(rota)).text();
    assert.doesNotMatch(html, /vencida-/, rota);
    assert.match(html, /\/ofertas\/viva/, rota);
  }
});

test("API JSON: oferta encerrada sai da lista, da 404 no detalhe e 410 no clique, sem link nem registro", async (t) => {
  const { dir, base } = await servidor(t);
  // Limite por IP desligado: o teste clica mais vezes do que ele permite.
  for (const [nome, valor] of [["AONDE_ADMIN_TOKEN", "segredo"], ["AONDE_INBOUND_RATE_LIMIT_DISABLED", "1"]]) {
    const antes = process.env[nome];
    process.env[nome] = valor;
    t.after(() => {
      if (antes === undefined) delete process.env[nome];
      else process.env[nome] = antes;
    });
  }
  const encerradas = [
    ...CAMPOS.map((campo, i) => live(`vencida-${i}`, { [campo]: VENCIDA })),
    live("fornecedor", { expires_at: "2027-01-10", supplier_expires_at: VENCIDA }),
    live("ilegivel", { expires_at: "bad" }),
    live("sem-fuso", { expires_at: "2026-12-26T12:00:00" }),
    live("embarcou", { ida: "2026-12-20" }),
  ];
  const viva = live("viva", { expires_at: "2026-12-26T12:00:01", supplier_expires_at: "2027-01-10" });
  const rascunho = live("rascunho", { status: "rascunho", expires_at: VENCIDA });
  await writeFile(path.join(dir, "offers.json"), JSON.stringify([...encerradas, viva, rascunho]), "utf8");
  const admin = { "x-admin-token": "segredo" };
  const pede = async (rota, opts) => {
    const res = await fetch(base + rota, opts);
    return { status: res.status, body: await res.json() };
  };
  const cliques = path.join(dir, "clicks.jsonl");

  const publica = await pede("/api/offers?status=rascunho");
  assert.deepEqual([publica.body.count, publica.body.offers.map((o) => o.id)], [1, ["viva"]]);
  assert.equal((await pede("/api/offers", { headers: admin })).body.count, encerradas.length + 2);
  const publicadas = await pede("/api/offers?status=publicada", { headers: admin });
  assert.equal(publicadas.body.count, encerradas.length + 1);

  for (const { id } of encerradas) {
    const detalhe = await pede(`/api/offers/${id}`);
    assert.equal(detalhe.status, 404, id);
    assert.equal(detalhe.body.offer, undefined, id);
    assert.equal((await pede(`/api/offers/${id}`, { headers: admin })).body.offer.id, id);
    for (const headers of [{}, admin]) {
      const clique = await pede(`/api/offers/${id}/click`, { method: "POST", headers });
      assert.equal(clique.status, 410, id);
      assert.equal(clique.body.ok, false, id);
      assert.doesNotMatch(JSON.stringify(clique.body), /redirect|https?:/, id);
    }
  }
  // Rascunho vencido continua indistinguivel de id desconhecido.
  assert.equal((await pede("/api/offers/rascunho/click", { method: "POST" })).status, 404);
  assert.deepEqual(await readdir(dir), ["offers.json"], "clique em oferta encerrada nao grava nada");

  assert.equal((await pede("/api/offers/viva")).status, 200);
  const ok = await pede("/api/offers/viva/click", { method: "POST" });
  assert.deepEqual([ok.status, ok.body.redirect], [200, viva.affiliate_url]);
  await access(cliques);
});

const PARTIU = "2026-12-26T10:00:00-03:00"; // 2h antes de AGORA
const VAI_PARTIR = "2026-12-26T14:00:00-03:00";
const BANNER_IDA = /Esta oferta já encerrou — as datas já passaram\./;

test("H7: voo que ja partiu sai do feed, do detalhe, da API e de /saida, sem contar clique", async (t) => {
  const { dir, base } = await servidor(t);
  const wrap = { aviasalesUrl: "https://www.aviasales.com/search/GRU2612LIS05011" };
  const partiram = [
    live("partiu-ida-em", { ida: HOJE, ida_em: PARTIU }),
    live("partiu-so-ida-em", { ida: undefined, ida_em: PARTIU }),
    live("partiu-ida", { ida: PARTIU }),
    live("partiu-data-ida", { ida: undefined, dataIda: PARTIU }),
    live("partiu-dia-e-data-ida", { ida: HOJE, dataIda: PARTIU }),
    live("partiu-fuso-curto", { ida: HOJE, ida_em: "2026-12-26T10:00:00-03" }),
    live("partiu-wrap", { ida: HOJE, ida_em: PARTIU, ...wrap }),
    live("partiu-ontem", { ida: "2026-12-25" }),
    live("partiu-ontem-wrap", { ida: "2026-12-25", ...wrap }),
  ];
  const noAr = [live("parte-hoje", { ida: HOJE }), live("parte-mais-tarde", { ida: HOJE, ida_em: VAI_PARTIR })];
  await writeFile(path.join(dir, "offers.json"), JSON.stringify([...partiram, ...noAr]), "utf8");
  const pede = (rota, opts) => fetch(base + rota, { redirect: "manual", ...opts });

  for (const offer of partiram) {
    const { id } = offer;
    assert.equal(ofertaEncerrada(offer, AGORA), true, id);
    assert.equal(viagemAindaVale(offer, AGORA), false, id);
    for (const rota of [`/ofertas/${id}`, `/saida/${id}`, `/saida/${id}?origem=REC&utm_source=wa`]) {
      const res = await pede(rota);
      const html = await res.text();
      assert.equal(res.status, 200, rota);
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow", rota);
      assert.match(html, BANNER_IDA, rota);
      assert.doesNotMatch(html, /tp\.media\/r|aviasales\.com\/search|class="btn btn-green det-buy-cta"/, rota);
    }
    assert.equal((await pede(`/api/offers/${id}`)).status, 404, id);
    const clique = await pede(`/api/offers/${id}/click`, { method: "POST" });
    assert.equal(clique.status, 410, id);
    assert.doesNotMatch(await clique.text(), /redirect|https?:/, id);
  }
  // Editorial (fora do store) com ida passada: gig-ssa embarcou em 7 nov 2026.
  assert.match(await (await pede("/saida/gig-ssa")).text(), BANNER_IDA);
  assert.deepEqual(await readdir(dir), ["offers.json"], "voo que ja partiu nao grava clique");

  for (const rota of ["/", "/ofertas", "/sitemap.xml", "/api/offers"]) {
    const corpo = await (await pede(rota)).text();
    assert.doesNotMatch(corpo, /partiu-/, rota);
    assert.match(corpo, /parte-mais-tarde/, rota);
  }
  for (const { id, affiliate_url: link } of noAr) {
    assert.ok((await (await pede(`/saida/${id}`)).text()).includes(link), id);
  }
  await access(path.join(dir, "clicks.jsonl"));
});
