// A05: tarifa vencida (expires_at / expira_em / expiraEm) encerra a oferta em
// todas as superficies, mesmo com a ida ainda no futuro.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { pacoteDoDia } from "../src/daily/dailyPick.js";
import { feedCurado } from "../src/offers/emptyFeed.js";
import { ofertaEncerrada, ofertasAtivas, referenciaDeDatas } from "../src/offerDeparture.js";
import { GUIDES, OFFERS } from "../src/render/aondeContent.js";
import { ofertasDoRoteiro } from "../src/render/guideLinks.js";
import { renderGuidePage, renderHomePage, renderOfferPage } from "../src/render/htmlRenderer.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

const HOJE = "2026-12-26";
const AGORA = new Date("2026-12-26T15:00:00Z"); // 12h em Brasilia
const VENCIDA = "2026-12-26T14:59:00Z";
const VALIDA = "2026-12-26T15:01:00Z";
const CAMPOS = ["expires_at", "expira_em", "expiraEm"];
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

test("ofertaEncerrada e ofertasAtivas: tarifa vencida encerra, nos tres nomes de campo", () => {
  for (const campo of CAMPOS) {
    assert.equal(ofertaEncerrada(live("a", { [campo]: VENCIDA }), AGORA), true, campo);
    assert.equal(ofertaEncerrada(live("a", { [campo]: VALIDA }), AGORA), false, campo);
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

test("HTTP: /saida, detalhe, relacionadas, home e sitemap tratam a tarifa vencida como encerrada", async (t) => {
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
  const vencidas = [
    ...CAMPOS.map((campo) => live(`vencida-${campo.toLowerCase()}`, { [campo]: VENCIDA })),
    // Mesmo com aviasalesUrl, que monta o link do parceiro na hora.
    live("vencida-wrap", { expires_at: VENCIDA, aviasalesUrl: "https://www.aviasales.com/search/GRU0102LIS10021" }),
  ];
  await writeFile(
    path.join(dir, "offers.json"),
    JSON.stringify([...vencidas, live("viva", { expires_at: "2026-12-26T18:00:00Z" })]),
    "utf8"
  );
  const base = `http://127.0.0.1:${server.address().port}`;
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
