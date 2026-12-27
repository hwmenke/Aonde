// Interacoes entre branches que so existem na arvore combinada (#92 a #98).

import { test } from "node:test";
import assert from "node:assert/strict";

import { pacoteDoDia } from "../src/daily/dailyPick.js";
import { consultarExplorador } from "../src/render/explorador.js";
import { montarCalendario, validarFiltros } from "../src/render/calendario.js";

const AGORA = new Date("2026-12-27T15:00:00Z");
const OFERTA = {
  id: "gig-ssa", origem: "GRU", destino: "SSA", cidade: "Salvador", status: "publicada",
  preco_centavos: 70000, ida: "2027-03-10", volta: "2027-03-17", affiliate_url: "https://example.org/x",
};

const noHoje = (extra) => pacoteDoDia("2026-12-27", { offers: [{ ...OFERTA, ...extra }] }).itens[0].oferta;
const explorar = (extra) => consultarExplorador({}, { hoje: AGORA, offers: [{ ...OFERTA, ...extra }] });
const noExplorar = (extra, id = "salvador") => explorar(extra).resultados.find((r) => r.id === id).oferta;
const calendario = (extra) => montarCalendario(validarFiltros({}).filtros, { agora: AGORA, offers: [{ ...OFERTA, ...extra }] });

test("M2: preco retirado nao volta pelo texto antigo em /hoje, /explorar e /calendario", () => {
  for (const preco_centavos of [null, 0]) {
    const retirado = { preco_centavos, preco: "R$ 100", media: "R$ 500" };
    assert.equal(noHoje(retirado).preco, "");
    assert.equal(noHoje(retirado).media, "");
    assert.equal(noExplorar(retirado).precoCentavos, null);
    assert.equal(noExplorar(retirado).precoTexto, "");
    assert.equal(calendario(retirado).resumo.ofertasNoAr, 0);
  }
});

test("moeda em branco nao esconde `currency` em nenhuma das tres paginas", () => {
  const emDolar = { moeda: " ", currency: "USD" };
  assert.equal(noHoje(emDolar).preco, "US$ 700");
  assert.equal(noExplorar(emDolar).precoTexto, "US$ 700");
  assert.equal(calendario(emDolar).resumo.ofertasNoAr, 0);
  assert.equal(calendario({ moeda: " " }).resumo.ofertasNoAr, 1, "sem moeda nenhuma e real");
});

test("/explorar usa a regra de /saida: voo que ja partiu hoje e rota na mesma cidade saem", () => {
  assert.equal(noExplorar({ ida: "2026-12-27", ida_em: "2026-12-27T11:00:00-03:00" }), null);
  assert.ok(noExplorar({ ida: "2026-12-27", ida_em: "2026-12-27T13:00:00-03:00" }));
  assert.equal(noExplorar({ origem: "SDU", destino: "GIG" }, "rio"), null);
});

test("cache de /explorar e /calendario respeita todos os campos de prazo e a partida", () => {
  const prazo = "2026-12-27T15:01:00Z";
  for (const extra of [{ valid_until: prazo }, { validUntil: prazo }, { supplierExpiresAt: prazo }, { ida: "2026-12-27", volta: "2026-12-30", ida_em: prazo }]) {
    assert.equal(explorar(extra).validoAte, Date.parse(prazo), JSON.stringify(extra));
    assert.equal(calendario(extra).validoAte, new Date(prazo).toISOString(), JSON.stringify(extra));
  }
});
