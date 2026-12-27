// Partida com data, hora ou fuso impossível (M1): a oferta conta como encerrada
// e sai do calendário, sem derrubar /calendario nem /api/calendario.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { fixaRelogio } from "../scripts/test-support/relogio.js";
import { createServer } from "../src/server.js";
import {
  CAMPOS_IDA,
  idaIlegivel,
  instanteDaPartida,
  jaPartiuNoHorario,
  ofertaEncerrada,
} from "../src/offerDeparture.js";
import { montarCalendario, rotuloDatas, rotuloDia, validarFiltros } from "../src/render/calendario.js";
import { renderOfferPage } from "../src/render/htmlRenderer.js";

const AGORA = "2026-12-26T15:00:00Z"; // 12:00 em Brasília

const RUINS = [
  "2026-12-26T10:00:00+25:00", // mesmo dia
  "2026-12-25T10:00:00+25:00", // véspera
  "2027-03-09T10:00:00+25:00",
  "2027-03-09T10:00:00-24:00",
  "2027-03-09T10:00:00+03:60",
  "2027-03-09T10:00:00+3",
  "2027-03-09T25:00:00Z",
  "2027-03-09T24:00:00Z",
  "2027-03-09T10:60:00Z",
  "2027-03-09T10:00:60Z",
  "2027-02-30T10:00:00Z",
  "2027-02-30",
  "2027-13-01",
  "2027-03-09Tlixo",
  "lixo",
  1798300800000,
];

function oferta(extra = {}) {
  return {
    id: "boa",
    status: "publicada",
    origem: "GRU",
    destino: "REC",
    cia: "GOL",
    preco_centavos: 48900,
    ida: "2027-03-09",
    volta: "2027-03-16",
    affiliate_url: "https://www.aviasales.com/search/GRU0903REC16031",
    ...extra,
  };
}

/** Cada valor em cada campo: sozinho, e ao lado de uma `ida` válida. */
function ofertasRuins() {
  return CAMPOS_IDA.flatMap((campo) =>
    RUINS.flatMap((valor, i) => {
      const id = `ruim-${campo}-${i}`;
      const sozinha = oferta({ id, preco_centavos: 100, ida: null, [campo]: valor });
      return campo === "ida" ? [sozinha] : [sozinha, oferta({ id: `${id}-com-ida`, preco_centavos: 100, [campo]: valor })];
    })
  );
}

const calendario = (offers, params = {}, agora = new Date(AGORA)) =>
  montarCalendario(validarFiltros(params).filtros, { agora, offers });

async function servidor(t, offers) {
  const antes = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-partida-"));
  process.env.AONDE_DATA_DIR = dir;
  await writeFile(path.join(dir, "offers.json"), JSON.stringify(offers));
  const server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (antes === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = antes;
    await rm(dir, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function conferirRotas(base, noAr) {
  for (const query of ["", "?mes=12", "?mes=3&duracao=semana", "?duracao=fim-de-semana"]) {
    const api = await fetch(`${base}/api/calendario${query}`);
    const texto = await api.text();
    assert.equal(api.status, 200, `api ${query}: ${texto.slice(0, 200)}`);
    assert.doesNotMatch(texto, /ruim-/, `api ${query}`);
    const corpo = JSON.parse(texto);
    assert.ok(!Number.isNaN(Date.parse(corpo.validoAte)), "validoAte legível");
    if (query === "") assert.equal(corpo.resumo.ofertasNoAr, noAr);

    const pagina = await fetch(`${base}/calendario${query}`);
    const html = await pagina.text();
    assert.equal(pagina.status, 200, `html ${query}`);
    assert.doesNotMatch(html, /ruim-|NaN|undefined|Invalid Date/, `html ${query}`);
    if (query === "") assert.equal(html.includes("/ofertas/boa"), noAr > 0);
  }
}

test("M1: fuso +25:00 no mesmo dia ou na véspera não derruba as rotas nem fica clicável", async (t) => {
  fixaRelogio(t, AGORA);
  for (const valor of RUINS.slice(0, 2)) {
    for (const campo of CAMPOS_IDA) {
      // Volta coerente com a ida: só o fuso está errado.
      const volta = "2027-01-02";
      const base = await servidor(t, [oferta({ id: "ruim-so", ida: null, volta, [campo]: valor })]);
      await conferirRotas(base, 0);
    }
  }
});

test("M1: nenhuma partida ilegível, em nenhum campo, esconde ou acompanha a oferta boa", async (t) => {
  fixaRelogio(t, AGORA);
  const base = await servidor(t, [...ofertasRuins(), oferta()]);
  await conferirRotas(base, 1);
});

test("M1: partida ilegível encerra a oferta em qualquer campo, e instante nunca é NaN", () => {
  for (const o of ofertasRuins()) {
    const caso = JSON.stringify(o);
    assert.equal(idaIlegivel(o), true, caso);
    assert.equal(ofertaEncerrada(o, new Date(AGORA)), true, caso);
    assert.equal(ofertaEncerrada(o, "2026-12-26"), true, caso);
    assert.ok(!Number.isNaN(instanteDaPartida(o)), caso);
    assert.equal(calendario([o]).resumo.ofertasNoAr, 0, caso);
  }
  for (const vazio of [undefined, null, "", "  "]) {
    for (const campo of CAMPOS_IDA) assert.equal(idaIlegivel({ [campo]: vazio }), false);
  }
});

test("M1: a página da oferta com partida ilegível sai como encerrada", () => {
  const encerrou = /Esta oferta já encerrou/;
  const pagina = (extra) => renderOfferPage(oferta(extra), { hoje: "2026-12-26" });
  assert.doesNotMatch(pagina({}), encerrou);
  for (const campo of CAMPOS_IDA) assert.match(pagina({ [campo]: RUINS[0] }), encerrou, campo);
});

test("partidas válidas seguem no ar, com fuso extremo, compacto ou ausente", () => {
  for (const hora of ["10:00", "10:00:00", "10:00:00.900", "10:00:00Z", "10:00:00-0300", "10:00:00-03", "10:00:00+14:00", "10:00:00+05:45"]) {
    for (const campo of CAMPOS_IDA) {
      const cal = calendario([oferta({ ida: null, [campo]: `2027-03-09T${hora}` })]);
      assert.equal(cal.resumo.ofertasNoAr, 1, `${campo} ${hora}`);
      assert.equal(cal.resumo.tarifaMaisBarata.ida, "2027-03-09");
    }
  }
});

test("fração de segundo da partida é preservada, com e sem fuso", () => {
  for (const ida_em of ["2026-12-26T15:00:00.900Z", "2026-12-26T12:00:00.900-03:00", "2026-12-26T12:00:00.9"]) {
    const o = oferta({ ida: "2026-12-26", volta: "2027-01-02", ida_em });
    const em = (ms) => new Date(Date.parse(AGORA) + ms);
    assert.equal(instanteDaPartida(o), Date.parse(AGORA) + 900, ida_em);
    assert.equal(jaPartiuNoHorario(o, em(899)), false, ida_em);
    assert.equal(jaPartiuNoHorario(o, em(900)), true, ida_em);
    const cal = calendario([o], {}, em(899));
    assert.deepEqual([cal.resumo.ofertasNoAr, cal.validoAte], [1, em(900).toISOString()], ida_em);
    assert.equal(calendario([o], {}, em(900)).resumo.ofertasNoAr, 0, ida_em);
  }
});

test("horário de outro dia, sobra de upsert, não encerra a ida que a curadoria mudou", () => {
  const o = oferta({ ida_em: "2026-12-20T10:00:00-03:00" });
  assert.equal(ofertaEncerrada(o, new Date(AGORA)), false);
  assert.equal(calendario([o]).resumo.ofertasNoAr, 1);
});

test("data no limite do calendário não trava o filtro de fim de semana", () => {
  // O sábado seguinte cairia no ano 10000: antes, o laço não terminava.
  const o = oferta({ ida: "9999-12-28", volta: "9999-12-31" });
  assert.equal(calendario([o], { duracao: "fim-de-semana" }).resumo.ofertasNoAr, 0);
});

test("relógio ou data ilegível não lança: usa agora e rótulo vazio", () => {
  assert.doesNotThrow(() => calendario([oferta()], {}, new Date(NaN)));
  for (const ruim of [null, undefined, "", "NaN-NaN-NaN", "2027-13-01", "2027-02-30"]) {
    assert.equal(rotuloDia(ruim), "");
    assert.equal(rotuloDatas(ruim, "2027-03-16"), "");
    assert.equal(rotuloDatas("2027-03-09", ruim), "");
  }
});
