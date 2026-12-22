// O site depois que as ofertas editoriais embarcam. Os testes que dependem de
// oferta no ar fixam o relogio (scripts/test-support/relogio.js); aqui fica o
// outro lado: o que acontece quando elas vencem, e a garantia de que um achado
// de 2026 nao volta ao ar quando o calendario chega perto do mesmo mes em 2027.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { idaDaOferta, ofertaEncerrada, ofertasAtivas, periodoDaOferta } from "../src/offerDeparture.js";
import { ofertasDoRoteiro, roteiroStickyCtaHtml } from "../src/render/guideLinks.js";
import { GUIDES, GUIDE_LIST, OFFERS } from "../src/render/aondeContent.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

const TUDO_EMBARCOU = "2027-02-10";

async function comServidor(t, agora) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-encerradas-"));
  process.env.AONDE_DATA_DIR = dir;
  fixaRelogio(t, agora);
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    if (original === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = original;
    await rm(dir, { recursive: true, force: true });
  });
  return async (rota) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${rota}`);
    return { status: res.status, html: await res.text(), robots: res.headers.get("x-robots-tag") };
  };
}

test("o ano da ida vem da publicacao: achado de 2026 nao volta como viagem de 2027", () => {
  const agosto = { datas: "20–27 ago", publicadoEm: "2026-07-25T00:49:29Z" };
  assert.equal(idaDaOferta(agosto, "2027-03-10"), "2026-08-20");
  assert.equal(ofertaEncerrada(agosto, "2026-08-20"), false);
  assert.equal(ofertaEncerrada(agosto, "2026-08-21"), true);
  assert.equal(ofertaEncerrada(agosto, "2027-03-10"), true);

  const janeiro = { datas: "10–24 jan", publicadoEm: "2026-07-25T00:49:29Z" };
  assert.equal(idaDaOferta(janeiro, "2026-07-26"), "2027-01-10");
  assert.equal(ofertaEncerrada(janeiro, "2027-01-11"), true);
});

test("ida ISO da oferta vale mais que o texto; publicacao ilegivel cai no ano mais proximo", () => {
  assert.equal(idaDaOferta({ ida: "2027-05-02", datas: "3–10 abr", publicadoEm: "2026-07-25" }, "2026-12-21"), "2027-05-02");
  assert.equal(idaDaOferta({ ida: "2027-02-30", datas: "3–10 abr" }, "2026-12-21"), "2027-04-03");
  assert.equal(idaDaOferta({ datas: "3–10 abr", publicadoEm: "ontem" }, "2026-12-21"), "2027-04-03");
});

test("periodoDaOferta so devolve ida e volta que estao nos dados", () => {
  const pub = "2026-07-25T00:49:29Z";
  assert.deepEqual(periodoDaOferta({ datas: "10–24 jan", publicadoEm: pub }), { ida: "2027-01-10", volta: "2027-01-24" });
  assert.deepEqual(periodoDaOferta({ datas: "27 dez–3 jan", publicadoEm: pub }), { ida: "2026-12-27", volta: "2027-01-03" });
  assert.deepEqual(periodoDaOferta({ ida: "2026-10-10", volta: "2026-10-17" }), { ida: "2026-10-10", volta: "2026-10-17" });
  assert.equal(periodoDaOferta({ datas: "10 jan", publicadoEm: pub }), null);
  assert.equal(periodoDaOferta({ datas: "flexivel", publicadoEm: pub }), null);
  assert.equal(periodoDaOferta(null), null);
});

test("nenhuma oferta editorial atual reaparece em 2027 e 2028", () => {
  const doCatalogo = OFFERS.filter((o) => o.publicadoEm < "2026-12-31");
  for (let mes = 0; mes < 23; mes++) {
    const dia = new Date(Date.UTC(2027, 1 + mes, 10)).toISOString().slice(0, 10);
    assert.deepEqual(ofertasAtivas(doCatalogo, dia).map((o) => o.id), [], dia);
  }
});

test("roteiro nao aponta para oferta que ja embarcou", () => {
  for (const g of GUIDE_LIST) {
    for (const o of ofertasDoRoteiro(g, { dia: TUDO_EMBARCOU })) assert.ok(!ofertaEncerrada(o, TUDO_EMBARCOU), `${g.id}: ${o.id}`);
  }
  const barra = roteiroStickyCtaHtml(GUIDES.salvador, { offers: OFFERS.filter((o) => o.id === "gig-ssa"), dia: "2026-12-21" });
  assert.match(barra, /href="\/ofertas"/);
  assert.doesNotMatch(barra, /gig-ssa/);
});

test("sem oferta no ar, as paginas principais respondem e nao mostram achado vencido", async (t) => {
  const abre = await comServidor(t, TUDO_EMBARCOU);
  for (const rota of ["/", "/ofertas", "/hoje", "/guias", "/guias/salvador"]) {
    const { status, html } = await abre(rota);
    assert.equal(status, 200, rota);
    for (const o of OFFERS.filter((x) => ofertaEncerrada(x, TUDO_EMBARCOU))) {
      assert.ok(!html.includes(`href="/ofertas/${o.id}"`), `${rota} aponta para ${o.id}`);
      assert.ok(!html.includes(`href="/saida/${o.id}"`), `${rota} manda para o parceiro com ${o.id}`);
    }
  }
  const feed = await abre("/ofertas");
  assert.doesNotMatch(feed.html, /class="of-card/);
  const naoExiste = await abre("/ofertas/nao-existe");
  assert.equal(naoExiste.status, 404);
  assert.doesNotMatch(naoExiste.html, /class="of-card/);
});

test("oferta encerrada continua legivel, avisa, sai do Google e nao vende", async (t) => {
  const abre = await comServidor(t, "2026-12-21");
  const { status, html, robots } = await abre("/ofertas/gig-ssa");
  assert.equal(status, 200);
  assert.equal(robots, "noindex, nofollow");
  assert.match(html, /det-encerrada/);
  assert.doesNotMatch(html, /href="\/saida\/gig-ssa/);
  assert.doesNotMatch(html, /data-origin-selector/);
});
