// Testes de /calendario e /api/calendario.
//
// O domínio (src/render/calendario.js) recebe `agora` injetado: nenhum teste de
// data depende do relógio da máquina. Os testes de HTTP usam ofertas com ida
// calculada a partir de hoje.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { eventoPermitido, registrarEvento, resetarEventosMemoria } from "../src/analytics/events.js";
import { somarDiasIso, validarConsulta } from "../src/flights/consulta.js";
import { toOffer } from "../src/offerAdapter.js";
import { diaProduto, ofertaEncerrada } from "../src/offerDeparture.js";
import { resetFetchImpl, setFetchImpl } from "../src/http.js";
import { runMonitor } from "../src/monitor.js";
import { listOffers, upsert } from "../src/store/offersStore.js";
import { GUIDE_LIST } from "../src/render/aondeContent.js";
import { opcoesAeroporto, resolveAeroporto } from "../src/render/aeroportos.js";
import { formatBRL } from "../src/render/texto.js";
import { pageStylesCss, renderHomePage } from "../src/render/htmlRenderer.js";
import { renderCalendarioPage } from "../src/render/calendarioHtml.js";
import {
  CATALOGO,
  ORIGENS,
  REGIOES,
  hrefCalendario,
  janelaDeMeses,
  mesmaCidade,
  montarCalendario,
  rotuloDatas,
  sugerirDatas,
  validarFiltros,
} from "../src/render/calendario.js";

const AGORA = new Date("2027-01-10T15:00:00Z");

function oferta(extra = {}) {
  return {
    id: "gru-rec",
    status: "publicada",
    origem: "GRU",
    destino: "REC",
    cia: "GOL",
    preco_centavos: 48900,
    ida: "2027-03-09",
    volta: "2027-03-16",
    ...extra,
  };
}

function calendario(params = {}, offers = [], agora = AGORA) {
  const { ok, erros, filtros } = validarFiltros(params);
  assert.ok(ok, JSON.stringify(erros));
  return montarCalendario(filtros, { agora, offers });
}

const linha = (cal, id) => cal.matriz.find((l) => l.destino.id === id);
const celula = (cal, id, chave) => linha(cal, id).celulas.find((c) => c.chave === chave);
const todasAsCelulas = (cal) => cal.matriz.flatMap((l) => l.celulas);
const saida = (href) => Object.fromEntries(new URL(href, "http://x").searchParams);

async function servidor(t, { offers = [], env = {} } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-calendario-"));
  const novas = { AONDE_DATA_DIR: dir, ...env };
  const antigas = Object.fromEntries(Object.keys(novas).map((k) => [k, process.env[k]]));
  Object.assign(process.env, novas);
  await writeFile(path.join(dir, "offers.json"), JSON.stringify(offers));
  const server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [k, v] of Object.entries(antigas)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await rm(dir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

/** Relógio do servidor parado em `agora`; só `Date`, os timers seguem reais. */
function fixarRelogio(t, agora = AGORA) {
  t.mock.timers.enable({ apis: ["Date"], now: agora });
}

// ---- Catálogo -----------------------------------------------------------------

test("catálogo: todo roteiro com curva está no calendário e o aeroporto é o da curva", () => {
  const comCurva = GUIDE_LIST.filter((g) => g.opt && g.opt.months.length === 12);
  assert.equal(CATALOGO.length, comCurva.length, "roteiro novo precisa de uma entrada em DESTINOS");
  for (const d of CATALOGO) {
    const guia = comCurva.find((g) => g.id === d.id);
    const via = /\bvia ([A-Z]{3})\b/.exec(guia.opt.destName);
    const iata = via ? via[1] : resolveAeroporto(guia.opt.destName);
    assert.ok(mesmaCidade(iata, d.iata), `${d.id}: ${guia.opt.destName} x ${d.iata}`);
    assert.ok(REGIOES.some((r) => r.id === d.regiao), d.id);
    assert.ok(d.curva.every((p) => Number.isFinite(p) && p > 0), d.id);
  }
});

// ---- Validação ------------------------------------------------------------------

test("filtros: padrões, campos vazios e valores válidos", () => {
  const vazio = { origem: "GRU", mes: null, orcamento: null, regiao: null, duracao: null };
  assert.deepEqual(validarFiltros({}).filtros, vazio);
  assert.deepEqual(validarFiltros("origem=&mes=&orcamento=&regiao=&duracao=").filtros, vazio);
  assert.deepEqual(validarFiltros("origem=gig&mes=12&orcamento=1500&regiao=sul&duracao=semana").filtros, {
    origem: "GIG", mes: 12, orcamento: 1500, regiao: "sul", duracao: "semana",
  });
  assert.equal(validarFiltros("duracao=10").filtros.duracao, 10);
  for (const origem of ORIGENS) assert.equal(validarFiltros({ origem }).ok, true, origem);
});

const INVALIDOS = {
  origem: ["XXX", "MIA", "GR", "GRUU", "São Paulo", "<script>", "__proto__"],
  mes: ["0", "13", "-1", "1.5", "1e0", "março", " 3", "NaN", "0x1"],
  orcamento: ["0", "99", "-500", "50001", "1.500", "1500,00", "1e3", "abc", "Infinity", "99999999999999999999"],
  regiao: ["Nordeste", "europa", "constructor", "nordeste "],
  duracao: ["0", "2", "31", "7.5", "mes", "-7"],
};

test("GET /api/calendario: filtro inválido ou repetido responde 400 JSON e diz o campo", async (t) => {
  const { base } = await servidor(t);
  const casos = Object.entries(INVALIDOS).flatMap(([campo, vs]) => vs.map((v) => [campo, `${campo}=${encodeURIComponent(v)}`]));
  casos.push(["mes", "mes=3&mes=4"], ["origem", "origem=GRU&origem=GRU"]);
  for (const [campo, query] of casos) {
    const res = await fetch(`${base}/api/calendario?${query}`);
    assert.equal(res.status, 400, query);
    assert.match(res.headers.get("content-type"), /application\/json/);
    assert.doesNotMatch(res.headers.get("cache-control") || "", /public/, "erro não vai para cache público");
    const corpo = await res.json();
    assert.equal(corpo.ok, false);
    assert.ok(corpo.error);
    assert.deepEqual(corpo.erros.map((e) => e.campo), [campo], query);
  }
  const varios = await (await fetch(`${base}/api/calendario?mes=13&regiao=x`)).json();
  assert.deepEqual(varios.erros.map((e) => e.campo), ["mes", "regiao"], "relata todos de uma vez");
});

// ---- HTTP: métodos e cache ----------------------------------------------------------

test("GET /api/calendario: 200, 12 meses por destino e cache público curto", async (t) => {
  fixarRelogio(t); // perto da meia-noite o cache público encurta
  const { base } = await servidor(t);
  const res = await fetch(`${base}/api/calendario?origem=GIG`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=300");
  const corpo = await res.json();
  assert.equal(corpo.ok, true);
  assert.equal(corpo.filtros.origem, "GIG");
  assert.deepEqual(corpo.origensDisponiveis.map((o) => o.iata), ORIGENS);
  assert.equal(corpo.meses.length, 12);
  assert.ok(corpo.matriz.length > 0);
  assert.ok(corpo.matriz.every((l) => l.celulas.length === 12));
});

test("pedido de admin recebe private, no-store, também no erro e no HEAD", async (t) => {
  fixarRelogio(t); // perto da meia-noite o cache público encurta
  const { base } = await servidor(t, { env: { AONDE_ADMIN_TOKEN: "segredo" } });
  const admin = { headers: { "x-admin-token": "segredo" } };
  for (const [url, opts] of [
    ["/api/calendario", admin],
    ["/api/calendario?mes=99", admin],
    ["/api/calendario", { ...admin, method: "HEAD" }],
    ["/calendario", admin],
  ]) {
    const res = await fetch(base + url, opts);
    assert.equal(res.headers.get("cache-control"), "private, no-store", url);
  }
  const errado = await fetch(`${base}/api/calendario`, { headers: { "x-admin-token": "outro" } });
  assert.equal(errado.headers.get("cache-control"), "public, max-age=300");
});

test("HEAD repete status e tamanho do GET, sem corpo; outros métodos são 405 com Allow", async (t) => {
  const { base } = await servidor(t);
  for (const [url, status] of [["/api/calendario?mes=3", 200], ["/api/calendario?mes=99", 400], ["/calendario", 200]]) {
    // Sem compressão, o Content-Length dos dois é comparável.
    const headers = { "accept-encoding": "identity" };
    const get = await fetch(base + url, { headers });
    const head = await fetch(base + url, { headers, method: "HEAD" });
    assert.equal(head.status, status, url);
    assert.equal(await head.text(), "");
    assert.equal(head.headers.get("content-length"), get.headers.get("content-length"), url);
    assert.equal(head.headers.get("content-type"), get.headers.get("content-type"));
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const res = await fetch(`${base}/api/calendario?mes=99`, { method });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get("allow"), "GET, HEAD");
    assert.ok((await res.json()).error);
  }
});

// ---- Filtros aplicados ---------------------------------------------------------------

test("região: só os destinos dela, e toda região tem destino", () => {
  for (const { id } of REGIOES) {
    const cal = calendario({ regiao: id });
    assert.ok(cal.matriz.length > 0, id);
    assert.ok(cal.matriz.every((l) => l.destino.regiao === id), id);
  }
});

test("mês: destaque no mês pedido, matriz segue com os 12", () => {
  const cal = calendario({ mes: "5" });
  assert.ok(cal.matriz.every((l) => l.destaque === "2027-05" && l.celulas.length === 12));
  assert.deepEqual(cal.meses.filter((m) => m.emFoco).map((m) => m.chave), ["2027-05"]);
});

test("orçamento: o destino fica se cabe no mês pedido (ou em algum mês), limite incluso", () => {
  const maio = calendario({ mes: "5", orcamento: "500" });
  const esperado = CATALOGO.filter((d) => d.curva[4] <= 500).map((d) => d.id).sort();
  assert.ok(esperado.length > 0 && esperado.length < CATALOGO.length, "o caso precisa separar destinos");
  assert.deepEqual(maio.matriz.map((l) => l.destino.id).sort(), esperado);

  const algum = calendario({ orcamento: "500" });
  assert.equal(algum.matriz.length, CATALOGO.filter((d) => Math.min(...d.curva) <= 500).length);

  const exato = calendario({ orcamento: "489", mes: "3" }, [oferta()]);
  assert.equal(celula(exato, "portodegalinhas", "2027-03").dentroDoOrcamento, true);
  assert.ok(!linha(calendario({ orcamento: "488", mes: "3" }, [oferta()]), "portodegalinhas"));
});

test("orçamento: com oferta no ar vale o preço dela, não a referência", () => {
  const cara = calendario({ orcamento: "2000", mes: "3" }, [oferta({ preco_centavos: 300000 })]);
  assert.ok(!linha(cara, "portodegalinhas"));
});

test("duração: muda as datas sugeridas e só aceita oferta que cabe", () => {
  const noites = (cal) => {
    const c = celula(cal, "foz", "2027-06");
    return (Date.parse(c.volta) - Date.parse(c.ida)) / 86400000;
  };
  assert.equal(noites(calendario()), 7);
  assert.equal(noites(calendario({ duracao: "fim-de-semana" })), 2);
  assert.equal(noites(calendario({ duracao: "quinzena" })), 14);
  assert.equal(noites(calendario({ duracao: "10" })), 9);

  const total = (duracao, o) => calendario({ duracao }, [o]).resumo.ofertasNoAr;
  assert.equal(total("semana", oferta()), 1);
  assert.equal(total("8", oferta()), 1, "7 noites são 8 dias");
  assert.equal(total("quinzena", oferta()), 0);
  assert.equal(total("semana", oferta({ volta: null })), 0, "sem volta conhecida não dá para afirmar");
  assert.equal(total("", oferta({ volta: null })), 0, "sem volta não se compara com preço de ida e volta");
});

test("ordem: oferta no ar primeiro, depois o menor preço em destaque", () => {
  const cal = calendario({ mes: "3" }, [oferta({ preco_centavos: 500000 })]);
  assert.equal(cal.matriz[0].destino.id, "portodegalinhas");
  const resto = cal.matriz.slice(1).map((l) => l.celulas.find((c) => c.chave === l.destaque).considerado.centavos);
  assert.deepEqual(resto, [...resto].sort((a, b) => a - b));
});

test("endereço compartilhável: ordem fixa, sem vazios, e volta aos mesmos filtros", () => {
  const { filtros } = validarFiltros("duracao=10&regiao=sul&orcamento=900&mes=7&origem=poa");
  const href = hrefCalendario(filtros);
  assert.equal(href, "/calendario?origem=POA&mes=7&orcamento=900&regiao=sul&duracao=10");
  assert.deepEqual(validarFiltros(new URL(href, "http://x").searchParams).filtros, filtros);
  assert.equal(hrefCalendario(filtros, { mes: null, orcamento: null }), "/calendario?origem=POA&regiao=sul&duracao=10");
  assert.equal(hrefCalendario(), "/calendario?origem=GRU");
});

// ---- Ofertas do store -------------------------------------------------------------------

test("oferta válida: preço, trecho e datas dela vão para a célula e para o link", () => {
  const cal = calendario({}, [oferta()]);
  const c = celula(cal, "portodegalinhas", "2027-03");
  assert.equal(c.oferta.precoCentavos, 48900);
  assert.deepEqual(c.considerado, { centavos: 48900, texto: c.oferta.preco, fonte: "oferta" });
  assert.deepEqual(saida(c.hrefSaida), { origem: "GRU", destino: "REC", ida: "2027-03-09", volta: "2027-03-16", pagina: "/calendario" });
  assert.equal(cal.resumo.tarifaMaisBarata.id, "gru-rec");
});

test("oferta fora da regra não aparece nem conta no orçamento", () => {
  const casos = {
    "sem Buy": { aviasalesBuy: false },
    rascunho: { status: "rascunho" },
    "dólar": { moeda: "USD" },
    "currency em euro": { currency: "eur" },
    "moedas em conflito": { moeda: "BRL", currency: "USD" },
    zero: { preco_centavos: 0 },
    negativo: { preco_centavos: -100 },
    fracionado: { preco_centavos: 489.5 },
    texto: { preco_centavos: "48900" },
    NaN: { preco_centavos: NaN },
    "inteiro inseguro": { preco_centavos: Number.MAX_SAFE_INTEGER + 1 },
    "preço ausente": { preco_centavos: null },
    "ida passada": { ida: "2027-01-09", volta: "2027-01-20" },
    "sem data": { ida: null, volta: null },
    "ida impossível": { ida: "2027-02-30" },
    "origem torta": { origem: "SAOPAULO" },
    "sem id": { id: "" },
    "além de 12 meses": { ida: "2028-03-09", volta: "2028-03-16" },
  };
  const limpo = JSON.stringify(calendario({ orcamento: "500" }));
  for (const [nome, extra] of Object.entries(casos)) {
    const cal = calendario({ orcamento: "500" }, [oferta(extra)]);
    assert.equal(cal.resumo.ofertasNoAr, 0, nome);
    assert.equal(cal.resumo.tarifaMaisBarata, null, nome);
    assert.equal(JSON.stringify(cal), limpo, `${nome}: igual a não ter oferta`);
  }
  for (const extra of [{ moeda: "BRL" }, { currency: "brl" }, { aviasalesBuy: true }]) {
    assert.equal(calendario({}, [oferta(extra)]).resumo.ofertasNoAr, 1, JSON.stringify(extra));
  }
});

test("oferta sem Buy mais barata não esconde a reservável", () => {
  const cal = calendario({}, [oferta({ id: "busca", preco_centavos: 10000, aviasalesBuy: false }), oferta()]);
  assert.equal(celula(cal, "portodegalinhas", "2027-03").oferta.id, "gru-rec");
  assert.equal(cal.resumo.tarifaMaisBarata.precoCentavos, 48900);
});

test("lista de ofertas estranha não derruba o calendário", () => {
  for (const offers of [null, undefined, {}, [null, undefined, 1, "x", {}, []]]) {
    assert.equal(calendario({}, offers).resumo.ofertasNoAr, 0);
  }
});

test("expires_at vale pelo instante, com fuso; ilegível conta como vencido", () => {
  const noAr = (expires_at, agora = AGORA) => calendario({}, [oferta({ expires_at })], agora).resumo.ofertasNoAr;
  assert.equal(noAr("2027-01-10T15:00:01Z"), 1, "um segundo depois");
  assert.equal(noAr("2027-01-10T15:00:00Z"), 0, "no instante exato já venceu");
  assert.equal(noAr("2027-01-10T14:59:59Z"), 0);
  assert.equal(noAr("2027-01-10T12:30:00-03:00"), 1, "15h30 UTC");
  assert.equal(noAr("2027-01-10T16:30:00+02:00"), 0, "14h30 UTC");
  assert.equal(noAr("2027-01-10T12:30:00"), 1, "sem fuso é horário de Brasília");
  assert.equal(noAr("2027-01-10T11:59:00"), 0);
  assert.equal(noAr("2027-01-10"), 1, "só o dia: vale até o fim dele");
  assert.equal(noAr("2027-01-10", new Date("2027-01-11T02:59:00Z")), 1, "23h59 em Brasília");
  assert.equal(noAr("2027-01-10", new Date("2027-01-11T03:00:00Z")), 0);
  for (const ruim of ["amanhã", "2027-02-30", "0000"]) assert.equal(noAr(ruim), 0, ruim);
  for (const vazio of [null, undefined, ""]) assert.equal(noAr(vazio), 1);
  assert.equal(calendario({}, [oferta({ expiresAt: "2027-01-01T00:00:00Z" })]).resumo.ofertasNoAr, 0);
});

test("datas só em texto: ida e volta saem dele, no ano da publicação", () => {
  const texto = (datas_sugeridas, extra = {}) =>
    calendario({}, [oferta({ ida: null, volta: null, datas_sugeridas, updated_at: "2027-01-05T12:00:00Z", ...extra })]);
  const c = celula(texto("12–24 mar"), "portodegalinhas", "2027-03");
  assert.deepEqual([c.ida, c.volta, c.oferta.volta], ["2027-03-12", "2027-03-24", "2027-03-24"]);

  const virada = celula(texto("28 mar–03 abr"), "portodegalinhas", "2027-03");
  assert.deepEqual([virada.ida, virada.volta], ["2027-03-28", "2027-04-03"]);

  const ano = celula(texto("28 dez–04 jan", { updated_at: "2027-08-01T12:00:00Z" }), "portodegalinhas", "2027-12");
  assert.deepEqual([ano.ida, ano.volta], ["2027-12-28", "2028-01-04"]);

  assert.equal(texto("12–24 mar", { updated_at: "2026-01-05T12:00:00Z" }).resumo.ofertasNoAr, 0, "oferta de 2026 não vira de 2027");
  assert.equal(texto("a combinar").resumo.ofertasNoAr, 0);

  assert.equal(texto("12 mar").resumo.ofertasNoAr, 0, "sem volta, a oferta fica de fora");
  // Texto que fala de outra viagem não empresta a volta.
  const outra = calendario({}, [oferta({ volta: null, datas_sugeridas: "10–24 jun" })]);
  assert.equal(outra.resumo.ofertasNoAr, 0);
  const mesma = calendario({}, [oferta({ volta: null, datas_sugeridas: "09–16 mar" })]);
  assert.equal(celula(mesma, "portodegalinhas", "2027-03").oferta.volta, "2027-03-16");
});

test("data com hora e fuso: vale o dia escrito", () => {
  const cal = calendario({}, [oferta({ ida: "2027-03-01T23:00:00-03:00", volta: "2027-03-08T01:00:00Z" })]);
  const c = celula(cal, "portodegalinhas", "2027-03");
  assert.deepEqual([c.ida, c.volta], ["2027-03-01", "2027-03-08"]);
});

// ---- Origem e aeroportos de acesso ----------------------------------------------------

test("origem: oferta de outra cidade não entra; Congonhas serve a São Paulo", () => {
  assert.equal(calendario({ origem: "GIG" }, [oferta()]).resumo.ofertasNoAr, 0);
  const cgh = calendario({ origem: "GRU" }, [oferta({ origem: "CGH" })]);
  assert.equal(saida(celula(cgh, "portodegalinhas", "2027-03").hrefSaida).origem, "CGH");
});

test("aeroporto de acesso não é a mesma cidade: JJD/FOR e LEC/SSA ficam separados", () => {
  assert.equal(mesmaCidade("JJD", "FOR"), false);
  assert.equal(mesmaCidade("LEC", "SSA"), false);

  // Quem está em Fortaleza voa a JJD; a referência é de GRU–FOR e não vale aqui.
  const jeri = linha(calendario({ origem: "FOR" }), "jeri");
  assert.equal(jeri.destino.aeroporto, "JJD");
  assert.ok(jeri.celulas.every((c) => c.referencia === null && saida(c.hrefSaida).destino === "JJD"));
  assert.equal(linha(calendario({ origem: "SSA" }), "chapada").destino.aeroporto, "LEC");
  assert.equal(linha(calendario({ origem: "GRU" }), "jeri").destino.aeroporto, "FOR");

  // Oferta que sai de JJD não é oferta de quem sai de Fortaleza.
  assert.equal(calendario({ origem: "FOR" }, [oferta({ origem: "JJD" })]).resumo.ofertasNoAr, 0);
  assert.equal(calendario({ origem: "SSA" }, [oferta({ origem: "LEC" })]).resumo.ofertasNoAr, 0);

  // Oferta para Lençóis serve à Chapada, não a Salvador; para SSA serve às duas, contada uma vez.
  const lec = calendario({}, [oferta({ destino: "LEC" })]);
  assert.ok(celula(lec, "chapada", "2027-03").oferta);
  assert.equal(celula(lec, "salvador", "2027-03").oferta, null);
  const ssa = calendario({}, [oferta({ destino: "SSA" })]);
  assert.ok(celula(ssa, "chapada", "2027-03").oferta && celula(ssa, "salvador", "2027-03").oferta);
  assert.equal(ssa.resumo.ofertasNoAr, 1);
  assert.equal(ssa.meses.find((m) => m.chave === "2027-03").ofertasNoAr, 1);
});

test("nenhuma origem recebe voo para a própria cidade; o que sai da lista é explicado", () => {
  for (const origem of ORIGENS) {
    const cal = calendario({ origem });
    for (const c of todasAsCelulas(cal)) {
      const q = saida(c.hrefSaida);
      assert.ok(!mesmaCidade(q.origem, q.destino), `${origem}: ${c.hrefSaida}`);
    }
    assert.equal(cal.matriz.length + cal.foraDaMatriz.length, CATALOGO.length, origem);
  }
  assert.deepEqual(calendario({ origem: "POA" }).foraDaMatriz.map((d) => d.id), ["gramado"]);
});

// ---- Datas e fuso ------------------------------------------------------------------------

test("todo link tem datas reais e futuras, aceitas pela validação da busca", () => {
  const instantes = [
    "2026-12-31T23:30:00Z", "2027-01-01T02:59:00Z", "2027-01-01T03:00:00Z", "2027-01-31T12:00:00Z",
    "2027-02-28T12:00:00Z", "2028-02-28T23:59:00Z", "2028-02-29T12:00:00Z", "2027-06-30T01:00:00Z", "2027-12-26T12:00:00Z",
  ];
  for (const instante of instantes) {
    const agora = new Date(instante);
    const hoje = diaProduto(agora);
    for (const duracao of ["", "fim-de-semana", "quinzena", "30"]) {
      for (const c of todasAsCelulas(calendario({ duracao }, [], agora))) {
        const q = saida(c.hrefSaida);
        assert.ok(q.ida > hoje, `${instante} ${duracao}: ${q.ida}`);
        assert.ok(q.ida.startsWith(c.chave), `${instante}: ${q.ida} em ${c.chave}`);
        assert.deepEqual(validarConsulta(q, { hoje }).erros, [], `${instante} ${c.hrefSaida}`);
      }
    }
  }
});

test("janela: 12 meses seguidos a partir do próximo dia possível, no fuso do produto", () => {
  const chaves = janelaDeMeses("2027-01-10").map((m) => m.chave);
  assert.equal(chaves.length, 12);
  assert.deepEqual([chaves[0], chaves[11]], ["2027-01", "2027-12"]);
  assert.equal(janelaDeMeses("2027-01-31")[0].chave, "2027-02");
  assert.equal(janelaDeMeses("2027-12-31")[0].chave, "2028-01");
  // 1h UTC de 1º de julho ainda é 30 de junho em Brasília: ida a partir de 1º de julho.
  assert.equal(calendario({}, [], new Date("2027-07-01T01:00:00Z")).meses[0].chave, "2027-07");
  assert.equal(calendario({}, [], new Date("2027-06-30T01:00:00Z")).meses[0].chave, "2027-06");
});

test("datas sugeridas: semana sai terça ou quarta, fim de semana na sexta", () => {
  const dia = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
  for (const m of janelaDeMeses("2027-01-10")) {
    assert.ok([2, 3].includes(dia(sugerirDatas(m.chave, "semana", "2027-01-10").ida)), m.chave);
    assert.equal(dia(sugerirDatas(m.chave, "fim-de-semana", "2027-01-10").ida), 5, m.chave);
  }
  assert.equal(rotuloDatas("2027-01-14", "2027-01-21"), "14 a 21 jan 2027");
  assert.equal(rotuloDatas("2027-01-29", "2027-02-05"), "29 jan a 5 fev 2027");
  assert.equal(rotuloDatas("2027-12-30", "2028-01-06"), "30 dez 2027 a 6 jan 2028");
});

test("o resultado não muda com o fuso do servidor", () => {
  const url = new URL("../src/render/calendario.js", import.meta.url).href;
  const codigo =
    `const m=await import(${JSON.stringify(url)});` +
    `const f=m.validarFiltros({}).filtros;` +
    `console.log(JSON.stringify(["2027-03-01T02:30:00Z","2027-10-31T12:00:00Z"].map(a=>` +
    `m.montarCalendario(f,{agora:new Date(a),offers:[${JSON.stringify(oferta({ expires_at: "2027-12-01T10:00:00" }))}]}))))`;
  const rodar = (TZ) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", codigo], { env: { ...process.env, TZ }, encoding: "utf8", maxBuffer: 1e8 });
  const utc = rodar("UTC");
  for (const tz of ["America/Sao_Paulo", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) assert.ok(rodar(tz) === utc, tz);
});

// ---- Saída rastreada e telemetria ----------------------------------------------------------

test("toda saída da página é /saida/voo, com alvo único e aceito pela telemetria", () => {
  resetarEventosMemoria();
  for (const origem of ORIGENS) {
    const html = renderCalendarioPage(calendario({ origem }, [oferta({ destino: "GIG" })]));
    const tags = html.match(/<a [^>]*data-local="calendario"[^>]*>/g);
    assert.ok(tags.length > 12 * 20, origem);
    const alvos = tags.map((tag) => {
      assert.match(tag, /href="\/saida\/voo\?origem=[A-Z]{3}&amp;destino=[A-Z]{3}&amp;ida=\d{4}-\d{2}-\d{2}&amp;volta=\d{4}-\d{2}-\d{2}&amp;pagina=%2Fcalendario"/);
      assert.match(tag, /data-evento="saida"/);
      const alvo = /data-alvo="([^"]*)"/.exec(tag)[1];
      assert.ok(eventoPermitido({ tipo: "saida", local: "calendario", alvo }), alvo);
      return alvo;
    });
    assert.equal(new Set(alvos).size, alvos.length, `${origem}: alvos repetidos seriam juntados`);
    assert.doesNotMatch(html.split("<main")[1].split("</main>")[0], /aviasales\.com/, "nunca o parceiro direto");
  }
});

test("POST /api/eventos grava Rio e Paraty (mesmo aeroporto) separados e junta só o clique repetido", async (t) => {
  resetarEventosMemoria();
  const { base, dir } = await servidor(t);
  const cal = calendario();
  const rio = celula(cal, "rio", "2027-05");
  const paraty = celula(cal, "paraty", "2027-05");
  assert.equal(rio.hrefSaida, paraty.hrefSaida, "o caso só interessa com a mesma rota");
  const enviar = (alvo, local = "calendario") =>
    fetch(`${base}/api/eventos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tipo: "saida", local, alvo }),
    });
  for (const alvo of [rio.alvo, paraty.alvo, rio.alvo]) assert.equal((await enviar(alvo)).status, 204);
  await enviar(rio.alvo, "calendario-falso");
  const linhas = (await readFile(path.join(dir, "events.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(linhas.map((l) => l.alvo), [rio.alvo, paraty.alvo]);
  assert.ok(linhas.every((l) => l.tipo === "saida" && l.local === "calendario"));
  assert.equal(registrarEvento({ tipo: "saida", local: "calendario", alvo: "a@b" }).ok, false);
});

test("o link da célula abre a saída e leva marker e datas ao parceiro", async (t) => {
  const { base, dir } = await servidor(t, { env: { TRAVELPAYOUTS_MARKER: "777" } });
  const { matriz } = await (await fetch(`${base}/api/calendario`)).json();
  const c = matriz[0].celulas[6];
  const res = await fetch(base + c.hrefSaida);
  assert.equal(res.status, 200);
  const q = saida(c.hrefSaida);
  const ddmm = (iso) => iso.slice(8) + iso.slice(5, 7);
  const html = await res.text();
  assert.ok(html.includes(`https://www.aviasales.com/search/${q.origem}${ddmm(q.ida)}${q.destino}${ddmm(q.volta)}`), c.hrefSaida);
  assert.match(html, /marker=777/);
  assert.match(await readFile(path.join(dir, "clicks.jsonl"), "utf8"), new RegExp(`voo:${q.origem}-${q.destino}`));
});

// ---- Página --------------------------------------------------------------------------------

test("GET /calendario: SEO, JSON-LD válido, sitemap e link no rodapé", async (t) => {
  const { base } = await servidor(t);
  const res = await fetch(`${base}/calendario?origem=REC&mes=7`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-robots-tag"), null);
  const html = await res.text();
  assert.match(html, /<title>[^<]*Calendário de passagens[^<]*<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]{50,}"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/[^"?]+\/calendario">/);
  assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
  const blocos = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(blocos.map((b) => b["@type"]), ["BreadcrumbList", "ItemList"]);
  assert.equal(blocos[1].itemListElement.length, CATALOGO.length - 1, "sem Recife para quem sai de Recife");
  assert.match(html, /<option value="REC" selected>/);
  assert.match(html, /<option value="7" selected>/);

  assert.match(await (await fetch(`${base}/sitemap.xml`)).text(), /<loc>[^<]+\/calendario<\/loc>/);
  assert.match(renderHomePage().split("<footer")[1], /href="\/calendario"/);
});

test("filtro inválido na página: avisa, não indexa e continua útil", async (t) => {
  const { base } = await servidor(t);
  const res = await fetch(`${base}/calendario?mes=13&origem=GIG`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("x-robots-tag"), /noindex/);
  const html = await res.text();
  assert.match(html, /role="alert"[^]*Mês inválido/);
  assert.match(html, /<meta name="robots" content="noindex/);
  assert.match(html, /class="cal-tabela"/);
  assert.match(html, /<option value="GIG" selected>/);
});

const ATAQUE = `"><script>alert(1)</script><img src=x onerror=alert(1)>`;

test("XSS: nem o endereço nem a oferta injetam marcação", async (t) => {
  const { base } = await servidor(t);
  for (const campo of ["origem", "mes", "orcamento", "regiao", "duracao", "outro"]) {
    const url = `?${campo}=${encodeURIComponent(ATAQUE)}`;
    assert.ok(!(await (await fetch(`${base}/calendario${url}`)).text()).includes("alert(1)"), campo);
    assert.ok(!(await (await fetch(`${base}/api/calendario${url}`)).text()).includes("alert(1)"), campo);
  }
  const html = renderCalendarioPage(calendario({}, [oferta({ id: ATAQUE, cia: ATAQUE, cidade: ATAQUE })]));
  assert.ok(html.includes("Detalhes da oferta"), "a oferta está na página");
  assert.ok(!html.includes("<script>alert(1)") && !html.includes("<img src=x"));
});

test("JSON-LD e textos: </script> no nome do destino não fecha a tag", () => {
  const cal = structuredClone(calendario());
  cal.matriz[0].destino.nome = `Rio </script>${ATAQUE}`;
  const html = renderCalendarioPage(cal, { erros: [{ campo: "mes", mensagem: ATAQUE }] });
  assert.ok(!html.includes("<script>alert(1)") && !html.includes("<img src=x"));
  const lista = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]))[1];
  assert.equal(lista.itemListElement[0].name, cal.matriz[0].destino.nome);
});

test("sem ofertas: referência rotulada, nunca chamada de tarifa no ar", () => {
  const cal = calendario({ origem: "CWB" });
  assert.equal(cal.resumo.ofertasNoAr, 0);
  assert.ok(todasAsCelulas(cal).every((c) => c.oferta === null && c.considerado.fonte === "referencia"));
  const html = renderCalendarioPage(cal);
  assert.match(html, /Nenhuma agora/);
  assert.match(html, /nenhuma oferta no ar/);
  assert.match(html, /Não são tarifas ao vivo e não mudam com a origem escolhida/);
  assert.match(html, /referência saindo de São Paulo \(GRU\)/);
  assert.doesNotMatch(html, /tarifa no ar, ida e volta|cal-cartao--oferta"/);
  assert.doesNotMatch(html.split("<main")[1].split("</main>")[0], /undefined|NaN|\bnull\b|Infinity/);
});

test("nenhum destino combina: página e API seguem de pé, com saída para o usuário", async (t) => {
  const { base } = await servidor(t);
  const q = "origem=GRU&orcamento=100&regiao=norte";
  const api = await fetch(`${base}/api/calendario?${q}`);
  assert.equal(api.status, 200);
  const corpo = await api.json();
  assert.deepEqual(corpo.matriz, []);
  assert.equal(corpo.resumo.melhorMes, null);
  assert.equal(corpo.meses.length, 12);
  const html = await (await fetch(`${base}/calendario?${q}`)).text();
  assert.match(html, /Nenhum destino combina esses filtros/);
  assert.match(html, /href="\/calendario\?origem=GRU&amp;regiao=norte"[^>]*>Tirar o limite/);
  assert.doesNotMatch(html, /"ItemList"/);
});

test("rótulo da tarifa: 'ida e volta' só com volta conhecida; erro de tarifa avisado", () => {
  const html = (extra) => renderCalendarioPage(calendario({}, [oferta(extra)]));
  assert.match(html({}), /tarifa no ar, ida e volta/);
  assert.match(html({}), /ida em 9 mar 2027/);
  assert.doesNotMatch(html({ volta: null }), /tarifa no ar, ida e volta|R\$ 489/);
  assert.match(html({ is_erro_tarifa: true }), /a companhia pode cancelar/);
  assert.doesNotMatch(html({}), /a companhia pode cancelar/);
});

// ---- Tema, contraste e celular ----------------------------------------------------------------

function contraste(a, b) {
  const lum = (hex) => {
    const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex;
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

test("tema: só cores do site, e contraste AA nas células, no hover e nos dois temas", () => {
  const css = /<style data-calendario>([\s\S]*?)<\/style>/.exec(renderCalendarioPage(calendario()))[1];
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?=[;} ])/i, "cor fixa quebraria um dos temas");
  const geral = pageStylesCss();
  const regras = [...css.matchAll(/^\s*([^{}\n]+)\{([^}]*background:var\(--([\w-]+)\)[^}]*[;]color:var\(--([\w-]+)\)[^}]*)\}/gm)]
    .map((m) => ({ seletor: m[1], fundo: m[3], texto: m[4] }));
  assert.ok(regras.some((r) => /td a:hover/.test(r.seletor)), "hover da célula tem fundo e texto próprios");
  assert.ok(regras.filter((r) => /^\.cal-c--/.test(r.seletor)).length >= 5);
  for (const tema of ["claro", "escuro"]) {
    const bloco = new RegExp(`:root\\[data-tema="${tema}"\\]\\s*\\{([^}]*)\\}`).exec(geral)[1];
    const cor = (nome) => new RegExp(`--${nome}:(#[0-9a-f]{3,6})\\b`, "i").exec(bloco)[1];
    for (const r of regras) {
      const c = contraste(cor(r.fundo), cor(r.texto));
      assert.ok(c >= 4.5, `${tema} ${r.seletor}: ${c.toFixed(2)}`);
    }
  }
});

test("celular e teclado: a tabela rola dentro da caixa, sem alargar a página", () => {
  const html = renderCalendarioPage(calendario());
  // Sem position:relative, os textos .cal-oculto (absolutos) escapam da caixa.
  assert.match(html, /\.cal-rolagem\{position:relative;overflow-x:auto;/);
  assert.match(html, /class="cal-rolagem" role="region" aria-labelledby="cal-legenda" tabindex="0"/);
  assert.match(html, /@media \(max-width:860px\)/);
  const tabela = /<table class="cal-tabela">[^]*?<\/table>/.exec(html)[0];
  assert.equal(tabela.match(/<th scope="col"/g).length, 13);
  assert.equal(tabela.match(/<th scope="row"/g).length, CATALOGO.length);
  assert.match(html, /<form [^>]*method="get" action="\/calendario"/, "funciona sem JavaScript");
});

test("servidor: o <style> da página sobrevive à troca do CSS geral por arquivo", async (t) => {
  const amanha = somarDiasIso(diaProduto(), 40);
  const { base } = await servidor(t, { offers: [oferta({ ida: amanha, volta: somarDiasIso(amanha, 7) })] });
  const html = await (await fetch(`${base}/calendario`)).text();
  assert.match(html, /<link rel="stylesheet" href="\/assets\/estilo-/);
  assert.match(html, /<style data-calendario>/);
  assert.match(html, /1 oferta no ar/, "a oferta do store chega à página");
});

// ---- Auditoria: preço, moeda e prazo ----------------------------------------------------------

const DEAL = {
  origin: "GRU", destination: "REC", departDate: "2027-03-09T10:00:00-03:00", returnDate: "2027-03-16T10:00:00-03:00",
  price: 125, currency: "BRL",
};
const publicar = (extra) => toOffer({ ...DEAL, ...extra }, { status: "publicada" });
const noAr = (o, agora = AGORA, params = {}) => calendario(params, [].concat(o), agora).resumo.ofertasNoAr;

test("achado 1: tarifa em dólar passa pelo adapter com a moeda e não vira real", () => {
  const dolar = publicar({ currency: "usd" });
  assert.equal(dolar.moeda, "USD");
  const cal = calendario({ mes: "3", orcamento: "500" }, [dolar]);
  assert.equal(cal.resumo.ofertasNoAr, 0);
  assert.ok(!linha(cal, "portodegalinhas"), "125 dólares não cabem em R$ 500 por engano");
  assert.equal(noAr(publicar({})), 1);
});

test("achados 1 e 3: o monitor grava moeda e prazo, e a rodada seguinte não deixa sobra da anterior", async (t) => {
  await servidor(t, { env: { TRAVELPAYOUTS_TOKEN: "x", TRAVELPAYOUTS_MARKER: "1" } });
  t.after(resetFetchImpl);
  let item = { origin: "GRU", destination: "REC", price: 125, departure_at: DEAL.departDate, return_at: DEAL.returnDate, expires_at: "2027-01-02T00:00:00Z" };
  setFetchImpl(async () => new Response(JSON.stringify({ success: true, data: [item] }), { headers: { "content-type": "application/json" } }));
  const rodar = (currency, dateFrom) =>
    runMonitor({ routes: [{ origin: "GRU", destination: "REC" }], currency, draftStatus: "publicada", searchOptions: { dateFrom } });
  assert.equal((await rodar("USD", "2027-03-09")).ok, true);
  assert.deepEqual(listOffers().map((o) => [o.moeda, o.supplier_expires_at]), [["USD", "2027-01-02T00:00:00Z"]]);
  assert.equal(noAr(listOffers()), 0);
  item = { ...item, expires_at: undefined };
  assert.equal((await rodar("BRL", "2027-03-10")).ok, true);
  assert.deepEqual(listOffers().map((o) => [o.moeda, o.supplier_expires_at]), [["BRL", null]]);
  assert.equal(noAr(listOffers()), 1);
});

test("achado 2: tarifa só de ida ou sem volta não entra na comparação nem inventa volta", () => {
  for (const extra of [{ volta: null }, { volta: "" }, { volta: "2027-02-30" }, { volta: "2027-03-01" }]) {
    const cal = calendario({ mes: "3", orcamento: "500" }, [oferta(extra)]);
    assert.equal(cal.resumo.ofertasNoAr, 0, JSON.stringify(extra));
    assert.ok(!linha(cal, "portodegalinhas"));
  }
  const html = renderCalendarioPage(calendario({}, [publicar({ returnDate: null })]));
  assert.doesNotMatch(html, /R\$ 125\b/);
});

test("achado 3: prazo do fornecedor sobrevive ao adapter e derruba a oferta", () => {
  assert.equal(noAr(publicar({ expiresAt: "2027-01-02T00:00:00Z" })), 0);
  const valida = publicar({ expiresAt: "2027-01-12T00:00:00Z" });
  assert.equal(valida.supplier_expires_at, "2027-01-12T00:00:00Z");
  assert.equal(noAr(valida), 1);
  // O da curadoria não estica o do fornecedor, nem o contrário.
  assert.equal(noAr({ ...valida, expires_at: "2027-01-05" }), 0);
  assert.equal(noAr({ ...valida, supplier_expires_at: "2027-01-05T00:00:00Z", expires_at: "2027-02-05" }), 0);
});

test("achado 4: prazo com dia impossível vence, e campo vazio não esconde o outro nome", () => {
  for (const ruim of ["2027-02-30T00:00:00Z", "2027-02-30T00:00:00", "2027-13-01T00:00:00Z", "2027-03-01T99:00:00Z", "2027-03-01Tx"]) {
    assert.equal(noAr(oferta({ expires_at: ruim })), 0, ruim);
  }
  for (const vazio of ["", null, "  "]) {
    assert.equal(noAr(oferta({ expires_at: vazio, expiresAt: "2027-01-01T00:00:00Z" })), 0);
    assert.equal(noAr(oferta({ expires_at: vazio, expiresAt: "2027-02-01T00:00:00Z" })), 1);
  }
  assert.equal(noAr(oferta({ expires_at: "2027-02-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z" })), 0);
  assert.equal(noAr(oferta({ expires_at: "2027-01-10T15:00:01+0000" })), 1);
});

test("achado 5: o cache da API não passa do primeiro prazo, da partida nem da virada do dia", async (t) => {
  const casos = [
    [[oferta({ expires_at: "2027-01-10T15:00:01Z" })], AGORA, "public, max-age=1", 1],
    [[oferta({ expires_at: "2027-01-10T15:00:00.500Z" })], AGORA, "no-store", 1],
    [[oferta({ supplier_expires_at: "2027-01-10T15:01:00Z" }), oferta({ id: "b", expires_at: "2027-01-10T15:02:00Z" })], AGORA, "public, max-age=60", 2],
    [[oferta({ ida: "2027-01-10T12:03:20-03:00", volta: "2027-01-17" })], AGORA, "public, max-age=200", 1],
    [[oferta({ expires_at: "2027-01-10T15:00:01Z" })], new Date("2027-01-10T15:00:01Z"), "public, max-age=300", 0],
    [[oferta()], AGORA, "public, max-age=300", 1],
    [[], new Date("2027-01-11T02:59:00Z"), "public, max-age=59", 0],
    [[oferta({ expires_at: "2027-01-10" })], new Date("2027-01-11T02:59:00Z"), "public, max-age=59", 1],
    // Oferta de outra origem não está na resposta, então não encurta o cache.
    [[oferta({ origem: "POA", expires_at: "2027-01-10T15:00:01Z" })], AGORA, "public, max-age=300", 0],
  ];
  const { base, dir } = await servidor(t);
  fixarRelogio(t);
  for (const [offers, agora, cache, total] of casos) {
    await writeFile(path.join(dir, "offers.json"), JSON.stringify(offers));
    t.mock.timers.setTime(agora.getTime());
    const res = await fetch(`${base}/api/calendario`);
    assert.equal(res.headers.get("cache-control"), cache, JSON.stringify(offers));
    assert.equal((await res.json()).resumo.ofertasNoAr, total);
  }
});

// ---- Auditoria: datas -------------------------------------------------------------------------

test("achado 6: voo que já partiu hoje não aparece; só com o dia, a ida é a partir de amanhã", () => {
  const ida = (valor) => noAr(oferta({ ida: valor, volta: "2027-01-17" }));
  assert.equal(ida("2027-01-10T01:00:00-03:00"), 0);
  assert.equal(ida("2027-01-10T12:00:00-03:00"), 0, "partindo agora");
  assert.equal(ida("2027-01-10T11:59:00"), 0, "sem fuso é horário de Brasília");
  assert.equal(ida("2027-01-10T18:00:00-03:00"), 1, "ainda hoje");
  assert.equal(ida("2027-01-10"), 0);
  assert.equal(ida("2027-01-11"), 1);
  assert.equal(ida("2027-01-11T01:00:00+14:00"), 0, "amanhã lá, mas já partiu");
  assert.equal(ida("2027-01-12T99:00:00Z"), 0, "hora impossível");
});

test("achado 7: datas sem ano e sem publicação ficam de fora em qualquer época", () => {
  const velha = (extra = {}) => oferta({ ida: null, volta: null, datas_sugeridas: "12–19 jan", ...extra });
  for (const dia of ["2027-01-10", "2027-01-20", "2027-12-10"]) {
    const agora = new Date(`${dia}T15:00:00Z`);
    assert.equal(noAr(velha(), agora), 0, dia);
    const esperado = dia === "2027-01-10" ? 1 : 0;
    for (const publicacao of [
      { created_at: "2027-01-02T12:00:00Z" },
      { updated_at: "2027-01-02T12:00:00Z" },
      { created_at: "2027-01-02T12:00:00Z", updated_at: "2027-12-01T12:00:00Z" },
    ]) {
      assert.equal(noAr(velha(publicacao), agora), esperado, `${dia} ${JSON.stringify(publicacao)}`);
    }
  }
});

test("achado 8: ida impossível derruba a oferta, e ida e volta vêm da mesma fonte", () => {
  const texto = { datas_sugeridas: "12–24 mar", updated_at: "2027-01-05T12:00:00Z" };
  for (const ida of ["2027-02-30", "2027-02-30T10:00:00Z", "logo", "2027-3-9"]) {
    assert.equal(noAr(oferta({ ida, ...texto })), 0, ida);
    assert.equal(noAr(oferta({ ida: null, dataIda: ida, ...texto })), 0, ida);
  }
  assert.equal(noAr(oferta({ ida: null, ...texto })), 0, "ida do texto com volta explícita de outra viagem");
  assert.equal(noAr(oferta({ volta: "2027-02-30", datas_sugeridas: "09–16 mar" })), 0, "volta impossível não cai no texto");
  assert.equal(noAr(oferta({ dataIda: "2027-03-10" })), 0, "dois campos que discordam");
  const c = celula(calendario({}, [oferta({ ida: null, volta: "2027-03-24", ...texto })]), "portodegalinhas", "2027-03");
  assert.deepEqual([c.ida, c.volta], ["2027-03-12", "2027-03-24"]);
});

test("achado 9: oferta do calendário não aparece encerrada na própria página", async (t) => {
  const set = oferta({
    ida: "2027-09-09", volta: "2027-09-16", datas_sugeridas: "09–16 set",
    affiliate_url: "https://www.aviasales.com/search/GRU0909REC16091",
  });
  const soTexto = { ...set, id: "so-texto", ida: null, volta: null, published_at: "2027-01-10T01:00:00" };
  for (const o of [set, soTexto]) assert.equal(ofertaEncerrada(o, "2027-01-10"), false, o.id);
  assert.equal(ofertaEncerrada(set, "2027-09-10"), true);
  const { base } = await servidor(t, { offers: [set, soTexto] });
  fixarRelogio(t);
  assert.equal((await (await fetch(`${base}/api/calendario`)).json()).resumo.ofertasNoAr, 2);
  for (const { id } of [set, soTexto]) {
    const res = await fetch(`${base}/ofertas/${id}`);
    assert.equal(res.headers.get("x-robots-tag"), null, id);
    const html = await res.text();
    assert.doesNotMatch(html, /Esta oferta já encerrou/, id);
    // O botão pode levar a página de origem (?pagina=, atribuição do clique), e só ela.
    assert.match(html, new RegExp(`href="/saida/${id}(?:\\?pagina=%2Fofertas%2F${id})?"`), "com o botão de reserva");
  }
});

test("achado 19: publicação sem fuso é horário do produto, não do servidor", () => {
  const url = (arquivo) => JSON.stringify(new URL(`../src/${arquivo}`, import.meta.url).href);
  const o = oferta({ ida: null, volta: null, published_at: "2027-01-10T01:00:00", datas_sugeridas: "09–16 out" });
  const codigo =
    `const m=await import(${url("render/calendario.js")});const d=await import(${url("offerDeparture.js")});` +
    `const c=m.montarCalendario(m.validarFiltros({}).filtros,{agora:new Date("2027-01-10T15:00:00Z"),offers:[${JSON.stringify(o)}]});` +
    `console.log(c.resumo.ofertasNoAr,c.resumo.tarifaMaisBarata?.ida,d.diaProduto("2027-01-10T01:00:00"))`;
  for (const TZ of ["UTC", "America/Sao_Paulo", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    const saiu = execFileSync(process.execPath, ["--input-type=module", "-e", codigo], { env: { ...process.env, TZ }, encoding: "utf8" });
    assert.equal(saiu.trim(), "1 2027-10-09 2027-01-10", TZ);
  }
});

test("achado 21: fim de semana passa a noite de sábado fora, na oferta e na sugestão", () => {
  const cabe = (ida, volta) => noAr(oferta({ ida, volta }), AGORA, { duracao: "fim-de-semana" });
  assert.equal(cabe("2027-03-09", "2027-03-11"), 0, "terça a quinta");
  assert.equal(cabe("2027-03-11", "2027-03-13"), 0, "quinta a sábado");
  assert.equal(cabe("2027-03-07", "2027-03-09"), 0, "domingo a terça");
  assert.equal(cabe("2027-03-12", "2027-03-14"), 1, "sexta a domingo");
  assert.equal(cabe("2027-03-11", "2027-03-14"), 1, "quinta a domingo");
  assert.equal(cabe("2027-03-13", "2027-03-15"), 1, "sábado a segunda");
  assert.equal(noAr(oferta({ volta: "2027-03-11" }), AGORA, { duracao: "3" }), 1, "3 dias não promete fim de semana");

  assert.deepEqual(sugerirDatas("2027-01", "fim-de-semana", "2027-01-30"), { ida: "2027-02-05", volta: "2027-02-07" });
  assert.deepEqual(sugerirDatas("2027-07", "fim-de-semana", "2027-07-30"), { ida: "2027-07-31", volta: "2027-08-02" });
  assert.equal(janelaDeMeses("2027-01-30")[0].chave, "2027-01");
  assert.equal(janelaDeMeses("2027-01-30", "fim-de-semana")[0].chave, "2027-02");
  for (let hoje = "2027-01-01"; hoje < "2028-01-01"; hoje = somarDiasIso(hoje, 1)) {
    for (const { chave } of janelaDeMeses(hoje, "fim-de-semana")) {
      const { ida } = sugerirDatas(chave, "fim-de-semana", hoje);
      assert.ok(ida > hoje && ida.startsWith(chave) && [5, 6].includes(new Date(`${ida}T12:00:00Z`).getUTCDay()), `${hoje} ${chave} ${ida}`);
    }
  }
});

// ---- Auditoria: o que a página diz ------------------------------------------------------------

const cartoes = (html) => html.match(/<li class="cal-cartao[^]*?<\/li>/g) || [];
const tds = (html) => html.match(/<td class="cal-c[^]*?<\/td>/g) || [];

test("achado 10: aeroporto diferente do escolhido aparece na célula, no cartão e no nome do link", () => {
  const cal = calendario({ origem: "GRU", mes: "3" }, [oferta({ origem: "CGH", destino: "JJD" })]);
  assert.deepEqual(celula(cal, "jeri", "2027-03").trecho, { origem: "CGH", destino: "JJD", outroAeroporto: true });
  const html = renderCalendarioPage(cal);
  const td = tds(html).find((x) => x.includes("destino=JJD"));
  assert.match(td, /CGH → JJD/);
  assert.match(td, /Voo de São Paulo \(CGH\) a Jericoacoara \(JJD\)/);
  const cartao = cartoes(html).find((x) => x.includes("destino=JJD"));
  assert.match(cartao, /<p class="cal-nota">Voo de São Paulo \(CGH\) a Jericoacoara \(JJD\)<\/p>/);
  assert.match(cartao, /aria-label="Buscar voos[^"]*Voo de São Paulo \(CGH\) a Jericoacoara \(JJD\)"/);

  // Só um lado diferente também conta; trecho esperado não ganha aviso.
  for (const [extra, aviso] of [[{ origem: "CGH" }, "CGH → REC"], [{ destino: "JJD" }, "GRU → JJD"], [{}, null]]) {
    const celulas = tds(renderCalendarioPage(calendario({}, [oferta(extra)]))).filter((x) => x.includes("cal-trecho"));
    assert.equal(celulas.length, aviso ? 1 : 0);
    if (aviso) assert.ok(celulas[0].includes(aviso));
  }
});

test("achado 11: preço de oferta não leva o selo 'Mês mais barato' da referência", () => {
  const barato = "2027-04";
  assert.ok(celula(calendario(), "portodegalinhas", barato).selos.includes("Mês mais barato"), "abril é o menor da curva");
  const cal = calendario({ mes: "4" }, [oferta(), oferta({ id: "abr", ida: "2027-04-09", volta: "2027-04-16", preco_centavos: 300000 })]);
  assert.deepEqual(celula(cal, "portodegalinhas", barato).selos, ["Oferta no ar"]);
  assert.doesNotMatch(cartoes(renderCalendarioPage(cal)).find((x) => x.includes("R$ 3.000")), /Mês mais barato/);
});

test("achado 12: risco de erro de tarifa está no resumo, na célula e no cartão", () => {
  const partes = (params) => {
    const html = renderCalendarioPage(calendario(params, [oferta({ is_erro_tarifa: true })]));
    return [/<div class="cal-tile cal-tile--oferta">[^]*?<\/div>/.exec(html)[0], tds(html).find((x) => x.includes("cal-c--oferta")), cartoes(html).join("")];
  };
  const risco = /a companhia pode cancelar/;
  const [resumo, td, destaque] = partes({ mes: "4" });
  assert.match(resumo, risco);
  assert.match(td, /<span class="cal-risco">Possível erro de tarifa/);
  assert.match(td, risco);
  assert.doesNotMatch(destaque, risco, "em abril a oferta de março não é cartão");
  assert.match(partes({ mes: "3" })[2], risco);
  assert.equal(calendario({}, [oferta({ is_erro_tarifa: true, preco_centavos: 100 })]).meses.find((m) => m.chave === "2027-03").maisBarato.erroDeTarifa, true);
});

test("achado 13: trocar a duração muda o alvo, na célula e no cartão", () => {
  resetarEventosMemoria();
  const alvos = ["semana", "fim-de-semana", "quinzena"].map((duracao) => celula(calendario({ duracao }), "rio", "2027-05").alvo);
  assert.equal(alvos[0], "voo:GRU-GIG:2027-05-11:2027-05-18:rio");
  assert.equal(new Set(alvos).size, 3);
  const maior = Math.max(...todasAsCelulas(calendario()).map((c) => `${c.alvo}:cartao`.length));
  assert.ok(maior <= 80, `${maior} caracteres`);
});

/**
 * Só os cliques no parceiro e, se o servidor registrar "saida" ao abrir /saida/voo, exatamente
 * `saidas`, na ordem. Sem esse registro, nenhuma; parte delas ou qualquer outra é erro.
 */
function conferirEventosDeSaida(eventos, parceiros, saidas) {
  const chaves = (tipo) => eventos.filter((e) => e.tipo === tipo).map((e) => `${e.local}|${e.alvo}`);
  const esperadas = (alvos) => alvos.map((alvo) => `saida|${alvo}`);
  assert.deepEqual(eventos.filter((e) => !["parceiro", "saida"].includes(e.tipo)), [], "só parceiro e saida");
  assert.deepEqual(chaves("parceiro"), esperadas(parceiros));
  const noServidor = chaves("saida");
  if (noServidor.length) assert.deepEqual(noServidor, esperadas(saidas));
}

test("achado 14: o clique no parceiro leva rota e datas, e viagens diferentes não se juntam", async (t) => {
  resetarEventosMemoria();
  const { base, dir } = await servidor(t);
  const alvoDe = async (query) => {
    const html = await (await fetch(`${base}/saida/voo?${query}`)).text();
    return /data-evento="parceiro" data-local="saida" data-alvo="([^"]*)"/.exec(html)[1];
  };
  const alvos = [
    await alvoDe("origem=GRU&destino=GIG&ida=2027-05-11&volta=2027-05-18"),
    await alvoDe("origem=GRU&destino=REC&ida=2027-05-11&volta=2027-05-18"),
    await alvoDe("origem=GRU&destino=REC&ida=2027-05-14&volta=2027-05-16"),
    await alvoDe("origem=gru&destino=rec"),
  ];
  // O alvo da "saida" é só a rota: os quatro pedidos a GRU-REC, em menos de 30 s, viram um evento.
  const SAIDAS = ["voo:GRU-GIG", "voo:GRU-REC"];
  assert.deepEqual(alvos, ["voo:GRU-GIG:2027-05-11:2027-05-18", "voo:GRU-REC:2027-05-11:2027-05-18", "voo:GRU-REC:2027-05-14:2027-05-16", "voo:GRU-REC"]);
  assert.equal(await alvoDe(`origem=GRU&destino=REC&ida=${encodeURIComponent(ATAQUE)}&volta=2027-05-18`), "voo:GRU-REC");
  for (const alvo of alvos) {
    const res = await fetch(`${base}/api/eventos`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tipo: "parceiro", local: "saida", alvo }),
    });
    assert.equal(res.status, 204);
  }
  const eventos = (await readFile(path.join(dir, "events.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  conferirEventosDeSaida(eventos, alvos, SAIDAS);

  // A conferência recusa o que não veio destes pedidos, com ou sem "saida" no servidor.
  const evento = (tipo, alvo, local = "saida") => ({ tipo, local, alvo });
  const parceiros = alvos.map((alvo) => evento("parceiro", alvo));
  const [gig, rec] = SAIDAS.map((alvo) => evento("saida", alvo));
  const bogota = evento("saida", "voo:BOG-LIS");
  for (const certo of [[], [gig, rec]]) conferirEventosDeSaida([...parceiros, ...certo], alvos, SAIDAS);
  for (const errado of [
    [bogota], [gig, rec, bogota], [gig, bogota], // alvo de outra rota
    [gig, rec, rec], [rec, rec], [gig], // repetido ou faltando
    [gig, evento("saida", "voo:GRU-REC", "calendario")], [gig, rec, evento("busca", "voo:GRU-REC")], // outro local ou tipo
  ]) {
    assert.throws(() => conferirEventosDeSaida([...parceiros, ...errado], alvos, SAIDAS), assert.AssertionError, JSON.stringify(errado));
  }
});

test("achado 27: a mais barata em destaque respeita o orçamento", () => {
  const cara = oferta({ preco_centavos: 300000 });
  const cal = calendario({ orcamento: "1000" }, [cara]);
  assert.equal(cal.resumo.ofertasNoAr, 1);
  assert.equal(cal.resumo.tarifaMaisBarata, null);
  const html = renderCalendarioPage(cal);
  assert.match(html, /<strong>Acima do orçamento<\/strong><span>1 oferta no ar passa de R\$ 1\.000/);
  assert.doesNotMatch(html, /Tarifa no ar mais barata|Nenhuma agora/);
  const duas = calendario({ orcamento: "3000" }, [cara, oferta({ id: "b", preco_centavos: 300001 })]);
  assert.equal(duas.resumo.tarifaMaisBarata.id, "gru-rec");
  assert.match(renderCalendarioPage(duas), /Tarifa no ar mais barata no orçamento/);
  assert.equal(calendario({}, [cara]).resumo.tarifaMaisBarata.id, "gru-rec");
});

test("achado 28: o maior preço aceito não perde o centavo", () => {
  const preco = (preco_centavos) => calendario({}, [oferta({ preco_centavos })]).resumo.tarifaMaisBarata.preco;
  assert.equal(preco(Number.MAX_SAFE_INTEGER), "R$ 90.071.992.547.409,91");
  assert.equal(preco(Number.MAX_SAFE_INTEGER - 1), "R$ 90.071.992.547.409,90");
  assert.deepEqual([184700, 184750, 5, 0, -150, -200].map(formatBRL), ["R$ 1.847", "R$ 1.847,50", "R$ 0,05", "R$ 0", "-R$ 1,50", "-R$ 2"]);
});

// ---- Auditoria: registros e códigos -----------------------------------------------------------

test("achados 18 e 23: id malformado sai sozinho, sem derrubar as duas páginas", async (t) => {
  const ruins = ["\uD800", "a\uDC00", ".", "..", " ", 12, true, {}, ["x"]].map((id) => oferta({ id, preco_centavos: 100 }));
  assert.equal(noAr(ruins), 0);
  const { base } = await servidor(t);
  for (const { id } of ruins) assert.throws(() => upsert(oferta({ id })), /upsert/, String(JSON.stringify(id)));
  assert.equal(upsert(oferta({ id: "a..b/ç" })).id, "a..b/ç");
  assert.equal(calendario({}, listOffers()).resumo.tarifaMaisBarata.href, "/ofertas/a..b%2F%C3%A7");
  const { base: outra } = await servidor(t, { offers: [...ruins, oferta()] });
  fixarRelogio(t);
  for (const url of [base, outra]) {
    assert.equal((await fetch(`${url}/calendario?origem=REC`)).status, 200);
    const api = await fetch(`${url}/api/calendario`);
    assert.equal(api.status, 200);
    assert.equal((await api.json()).resumo.ofertasNoAr, 1);
  }
});

test("achado 20: só letras ASCII viram código, na origem pedida e na oferta", () => {
  for (const origem of ["ßa", "GıG", "BſB", "ＧＲＵ"]) {
    assert.deepEqual(validarFiltros({ origem }).erros.map((e) => e.campo), ["origem"], origem);
    assert.equal(noAr(oferta({ origem })), 0);
    assert.equal(noAr(oferta({ destino: origem }), AGORA, { origem: "REC" }), 0);
  }
  assert.equal(validarFiltros({ origem: "sSa" }).filtros.origem, "SSA");
  assert.equal(noAr(oferta({ origem: " gru ", destino: "rec" })), 1);
});

test("achado 22: todo link, de toda origem e apelido de aeroporto, passa na validação da busca", () => {
  const hoje = diaProduto(AGORA);
  const irmaos = { GRU: ["CGH"], GIG: ["SDU"], CNF: ["PLU"], EZE: ["AEP", "BUE"] };
  const comIrmaos = (iata) => [iata, ...(irmaos[iata] || [])];
  const destinos = [...new Set(CATALOGO.flatMap((d) => [...comIrmaos(d.iata), d.proprio].filter(Boolean)))];
  assert.ok(destinos.includes("LEC") && destinos.includes("PLU"));
  for (const origem of ORIGENS) {
    const offers = comIrmaos(origem).flatMap((o) => destinos.map((d, i) => oferta({ id: `${o}-${d}`, origem: o, destino: d, preco_centavos: 10000 + i })));
    // Uma por vez: na mesma célula só a mais barata vira link.
    const cals = [calendario({ origem }), ...offers.map((o) => calendario({ origem, mes: "3" }, [o]))];
    for (const cal of cals) {
      for (const href of new Set(todasAsCelulas(cal).map((c) => c.hrefSaida))) {
        assert.deepEqual(validarConsulta(saida(href), { hoje }).erros, [], href);
      }
    }
  }
  assert.equal(saida(celula(calendario({ origem: "SSA" }), "chapada", "2027-05").hrefSaida).destino, "LEC");
  assert.equal(noAr(oferta({ origem: "PLU" }), AGORA, { origem: "CNF" }), 1);
  // Os códigos novos não roubam buscas por nome.
  assert.equal(resolveAeroporto("Belo Horizonte"), "CNF");
  assert.equal(resolveAeroporto("Lençóis Maranhenses"), null);
  assert.ok(!opcoesAeroporto().some((o) => o.iata === "PLU"));
});

test("achado 24: id também guardado como rascunho não é anunciado; repetido vale o primeiro", async (t) => {
  const rascunho = oferta({ status: "rascunho" });
  for (const offers of [[rascunho, oferta()], [oferta(), rascunho]]) assert.equal(noAr(offers), 0);
  const { base, dir } = await servidor(t, { offers: [rascunho, oferta()] });
  fixarRelogio(t);
  assert.equal((await fetch(`${base}/ofertas/gru-rec`)).status, 404);
  assert.equal((await (await fetch(`${base}/api/calendario`)).json()).resumo.ofertasNoAr, 0);
  assert.match(await (await fetch(`${base}/calendario`)).text(), /nenhuma oferta no ar/);

  const repetidas = [oferta({ preco_centavos: 70000 }), oferta({ preco_centavos: 10000 })];
  await writeFile(path.join(dir, "offers.json"), JSON.stringify(repetidas));
  const { resumo } = await (await fetch(`${base}/api/calendario`)).json();
  assert.deepEqual([resumo.ofertasNoAr, resumo.tarifaMaisBarata.preco], [1, "R$ 700"]);
  assert.match(await (await fetch(`${base}/ofertas/gru-rec`)).text(), /R\$ 700/);
});

// ---- Auditoria: o script da página, executado ---------------------------------------------------
//
// O projeto não tem DOM. Este é o mínimo que o script usa, montado a partir do
// HTML que o servidor devolve: formulário, controle deslizante, links e <head>.

const solta = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function elemento(tag) {
  const attrs = new Map([...tag.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].slice(1).map((m) => [m[1], solta(m[2] ?? "")]));
  const ouvintes = {};
  return {
    getAttribute: (n) => attrs.get(n) ?? null,
    hasAttribute: (n) => attrs.has(n),
    setAttribute: (n, v) => attrs.set(n, String(v)),
    removeAttribute: (n) => attrs.delete(n),
    addEventListener: (tipo, fn) => (ouvintes[tipo] = fn),
    dispara: (tipo, ev = {}) => ouvintes[tipo]({ preventDefault() {}, ...ev }),
    querySelector: () => null,
  };
}

function campoSelect(marcacao) {
  let html = "";
  let opcoes = [];
  const el = {
    get options() { return opcoes; },
    selectedIndex: 0,
    get innerHTML() { return html; },
    set innerHTML(v) {
      html = v;
      opcoes = [...v.matchAll(/<option value="([^"]*)"( selected)?>/g)].map((m) => ({ value: solta(m[1]), selected: !!m[2] }));
      el.selectedIndex = Math.max(0, opcoes.findIndex((o) => o.selected));
    },
    get value() { return opcoes[el.selectedIndex]?.value ?? ""; },
    set value(v) { el.selectedIndex = opcoes.findIndex((o) => o.value === String(v)); },
    add(o) { opcoes.push(o); el.selectedIndex = opcoes.length - 1; },
  };
  el.innerHTML = marcacao;
  return el;
}

function documento(html) {
  const caixas = {};
  for (const id of ["cal-erros", "cal-status", "cal-resultado"]) {
    const m = new RegExp(`<(div|p|section)([^>]* id="${id}"|  *id="${id}")[^>]*>([^]*?)</\\1>`).exec(html);
    // O resultado tem <section>/<div> aninhados: vale até o fim do <main>.
    const corpo = id === "cal-resultado" ? html.slice(m.index + m[0].indexOf(">") + 1, html.indexOf("</main>")) : m[3];
    caixas[id] = { ...elemento("<x>"), innerHTML: corpo, contains: () => false };
  }
  const form = elemento(/<form [^>]*id="cal-form"[^>]*>/.exec(html)[0]);
  const faixa = elemento(/<input type="range"[^>]*>/.exec(html)[0]);
  faixa.max = faixa.getAttribute("max");
  faixa.value = faixa.getAttribute("value");
  const elements = Object.fromEntries(["origem", "mes", "regiao", "duracao"].map((n) =>
    [n, campoSelect(new RegExp(`<select id="cal-${n}"[^>]*>([^]*?)</select>`).exec(html)[1])]));
  elements.orcamento = { value: elemento(/<input id="cal-orcamento"[^>]*>/.exec(html)[0]).getAttribute("value") };
  Object.assign(form, { elements, reportValidity: () => true, querySelector: () => faixa });
  let seo = html.split("</head>")[0].match(/<script type="application\/ld\+json">[^]*?<\/script>|<meta name="robots"[^>]*>/g) || [];
  return {
    ...elemento("<x>"),
    form, faixa, caixas,
    getElementById: (id) => (id === "cal-form" ? form : caixas[id] || null),
    importNode: (n) => n,
    head: {
      querySelectorAll: () => seo.map((texto) => ({ texto, remove: () => (seo = seo.filter((x) => x !== texto)) })),
      appendChild: (n) => seo.push(n.texto),
    },
    get seo() { return seo; },
  };
}

/** Abre `url` e executa o script da página; cada pedido espera por `responde`. */
function navegar(url, offers = []) {
  const servir = (endereco) => {
    const { filtros, erros } = validarFiltros(new URL(endereco, "http://x").searchParams);
    return renderCalendarioPage(montarCalendario(filtros, { agora: AGORA, offers }), { erros });
  };
  const html = servir(url);
  const document = documento(html);
  const janela = { ...elemento("<x>") };
  const pilha = [{ url, state: null }];
  let i = 0;
  const pedidos = [];
  const location = {
    get search() { return new URL(pilha[i].url, "http://x").search; },
    assign: (u) => assert.fail(`recarregou ${u}`),
  };
  const history = {
    replaceState: (state) => (pilha[i].state = state),
    pushState: (state, _t, novo) => { pilha.splice(++i, Infinity, { url: novo, state }); },
  };
  const fetchFalso = (alvo, { signal }) =>
    new Promise((resolve, reject) => {
      pedidos.push({ url: alvo, signal, resolve });
      signal.addEventListener("abort", () => reject(new Error("abortado")));
    });
  Object.assign(janela, { fetch: fetchFalso, DOMParser: true, AbortController, URLSearchParams });
  const contexto = {
    window: janela, document, location, history, fetch: fetchFalso, AbortController, URLSearchParams,
    DOMParser: function () { this.parseFromString = documento; },
    FormData: function (form) { return Object.entries(form.elements).map(([k, c]) => [k, c.value]); },
    Option: function (_texto, value) { this.value = value; },
    URL: function (href) { return new URL(href, "http://x"); },
  };
  vm.runInNewContext(/<script>(\(function\(\)\{\n {2}var form=document\.getElementById\('cal-form'\)[^]*?\n\}\)\(\));\n/.exec(html)[1], contexto);
  const volta = async (passos) => {
    i += passos;
    janela.dispara("popstate", { state: pilha[i].state });
  };
  return {
    document, pedidos, pilha, volta,
    get url() { return pilha[i].url; },
    valores: () => Object.fromEntries(Object.entries(document.form.elements).map(([k, c]) => [k, c.value])),
    escolhe(campo, valor) {
      document.form.elements[campo].value = valor;
      document.form.dispara("change", { target: document.form.elements[campo] });
    },
    envia: () => document.form.dispara("submit"),
    clica(trecho) {
      const tag = (document.caixas["cal-resultado"].innerHTML.match(/<a [^>]*data-cal-nav[^>]*>/g) || []).find((x) => x.includes(trecho));
      assert.ok(tag, `link ${trecho}`);
      const a = elemento(tag);
      a.href = a.getAttribute("href");
      document.dispara("click", { target: { closest: () => a } });
    },
    ancora(hash) {
      pilha.splice(++i, Infinity, { url: pilha[i - 1].url + hash, state: null });
      janela.dispara("popstate", { state: null });
    },
    async responde() {
      const p = pedidos.at(-1);
      p.resolve({ ok: true, text: async () => servir(p.url) });
      await new Promise((r) => setImmediate(r));
    },
  };
}

test("achado 15: clicar num mês com um filtro ainda carregando mantém o filtro novo", async () => {
  const p = navegar("/calendario");
  p.escolhe("origem", "REC");
  p.clica('id="cal-col-5"');
  assert.deepEqual(p.pedidos.map((x) => x.url), ["/calendario?origem=REC", "/calendario?origem=REC&mes=5"]);
  assert.equal(p.pedidos[0].signal.aborted, true);
  assert.equal(p.valores().origem, "REC");
  // A tabela velha ainda mostra maio sem foco: outro clique pede maio de novo, não desmarca.
  p.clica('id="cal-col-5"');
  assert.equal(p.pedidos.length, 2);
  await p.responde();
  p.clica('id="cal-col-5"');
  assert.equal(p.url, "/calendario?origem=REC", "com maio em foco, o clique tira o mês");
  assert.equal(p.document.caixas["cal-resultado"].getAttribute("aria-busy"), "true");
});

test("achado 15: tirar o limite de orçamento também parte do filtro em curso", async () => {
  const p = navegar("/calendario?origem=GRU&orcamento=100&regiao=norte");
  p.escolhe("regiao", "sul");
  p.clica('data-cal-campo="orcamento"');
  assert.equal(p.url, "/calendario?origem=GRU&regiao=sul");
});

test("achado 16: endereço com campo repetido pode ser corrigido e revisitado", async () => {
  const p = navegar("/calendario?mes=3&mes=4");
  assert.equal(p.valores().mes, "");
  p.escolhe("mes", "3");
  assert.equal(p.url, "/calendario?origem=GRU&mes=3");
  await p.responde();
  assert.equal(p.document.caixas["cal-erros"].innerHTML, "");
  await p.volta(-1);
  assert.equal(p.pedidos.at(-1).url, "/calendario?mes=3&mes=4", "o pedido é o endereço da barra");
  await p.responde();
  assert.match(p.document.caixas["cal-erros"].innerHTML, /uma vez só/);
  assert.equal(p.valores().mes, "");
  // De volta ao inválido, enviar sem mudar nada limpa o endereço.
  p.envia();
  assert.equal(p.url, "/calendario?origem=GRU");
  await p.responde();
  p.envia();
  assert.equal(p.pedidos.length, 3, "já canônico: nada a fazer");
});

test("achado 17: endereço válido fora do padrão não duplica histórico, e voltar restaura os controles", async () => {
  const p = navegar("/calendario?origem=gig&mes=03&duracao=07&orcamento=0900");
  const inicio = { origem: "GIG", mes: "3", orcamento: "900", regiao: "", duracao: "7" };
  assert.deepEqual(p.valores(), inicio);
  p.envia();
  assert.equal(p.pilha.length, 1);
  p.document.form.elements.orcamento.value = "00900";
  p.envia();
  assert.equal(p.pilha.length, 1, "zero à esquerda digitado é o mesmo valor");
  p.escolhe("duracao", "semana");
  await p.responde();
  await p.volta(-1);
  assert.deepEqual(p.valores(), inicio, "antes mesmo da resposta");
  await p.responde();
  assert.deepEqual(p.valores(), inicio);
  assert.equal(p.document.form.elements.duracao.options.filter((o) => o.value === "7").length, 1);
});

test("achado 17: voltar a duracao=999 não cria a opção '999 dias'", async () => {
  const p = navegar("/calendario?duracao=999&origem=rec");
  p.escolhe("mes", "5");
  assert.equal(p.url, "/calendario?origem=REC&mes=5");
  await p.responde();
  await p.volta(-1);
  await p.responde();
  assert.deepEqual(p.valores(), { origem: "REC", mes: "", orcamento: "", regiao: "", duracao: "" });
  assert.ok(!p.document.form.elements.duracao.options.some((o) => o.value === "999"));
});

test("âncora na mesma página não recarrega e não perde o estado da entrada", async () => {
  const p = navegar("/calendario?origem=REC");
  p.ancora("#conteudo");
  assert.equal(p.pedidos.length, 0);
  p.escolhe("mes", "5");
  await p.responde();
  await p.volta(-1);
  assert.deepEqual([p.valores().origem, p.valores().mes], ["REC", ""]);
});

test("achado 25: o controle deslizante distingue limite ativo de sem limite", () => {
  const faixa = (query) => {
    const el = elemento(/<input type="range"[^>]*>/.exec(renderCalendarioPage(calendario(query)))[0]);
    return ["min", "max", "value", "aria-valuetext"].map((a) => el.getAttribute(a));
  };
  assert.deepEqual(faixa(""), ["100", "6100", "6100", "sem limite"]);
  assert.deepEqual(faixa("orcamento=6000"), ["100", "6100", "6000", "até R$ 6.000"]);
  assert.deepEqual(faixa("orcamento=8000"), ["100", "8100", "8000", "até R$ 8.000"]);
  assert.deepEqual(faixa("orcamento=100"), ["100", "6100", "100", "até R$ 100"]);
  assert.deepEqual(faixa("orcamento=50000"), ["100", "50100", "50000", "até R$ 50.000"]);

  // O script chega aos mesmos valores e acompanha o arraste.
  for (const query of ["", "orcamento=6000", "orcamento=8000", "orcamento=100", "orcamento=50000"]) {
    const { faixa: f } = navegar(`/calendario?${query}`).document;
    assert.deepEqual([f.max, f.value, f.getAttribute("aria-valuetext")], faixa(query).slice(1), query);
  }
  const p = navegar("/calendario");
  p.document.faixa.value = "1500";
  p.document.faixa.dispara("input");
  assert.equal(p.valores().orcamento, "1500");
  assert.equal(p.document.faixa.getAttribute("aria-valuetext"), "até R$ 1.500");
  p.document.faixa.value = p.document.faixa.max;
  p.document.faixa.dispara("input");
  assert.equal(p.valores().orcamento, "");
  assert.equal(p.document.faixa.getAttribute("aria-valuetext"), "sem limite");
});

test("achado 26: JSON-LD e robots acompanham a navegação sem recarga", async () => {
  const p = navegar("/calendario?mes=13");
  const lista = () => p.document.seo.filter((x) => x.includes('"ItemList"')).map((x) => JSON.parse(x.replace(/<[^>]*>/g, "")).itemListElement.length);
  const robos = () => p.document.seo.filter((x) => x.startsWith("<meta")).length;
  assert.deepEqual([lista(), robos()], [[CATALOGO.length], 1]);
  p.escolhe("regiao", "norte");
  await p.responde();
  assert.deepEqual([lista(), robos()], [[1], 0]);
  p.escolhe("orcamento", "100");
  await p.responde();
  assert.deepEqual([lista(), robos()], [[], 0], "resultado vazio não deixa a lista antiga");
  await p.volta(-2);
  await p.responde();
  assert.deepEqual([lista(), robos()], [[CATALOGO.length], 1]);
});
