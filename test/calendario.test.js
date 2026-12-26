// Testes de /calendario e /api/calendario.
//
// O domínio (src/render/calendario.js) recebe `agora` injetado: nenhum teste de
// data depende do relógio da máquina. Os testes de HTTP usam ofertas com ida
// calculada a partir de hoje.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { eventoPermitido, registrarEvento, resetarEventosMemoria } from "../src/analytics/events.js";
import { somarDiasIso, validarConsulta } from "../src/flights/consulta.js";
import { diaProduto } from "../src/offerDeparture.js";
import { GUIDE_LIST } from "../src/render/aondeContent.js";
import { resolveAeroporto } from "../src/render/aeroportos.js";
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
  assert.equal(total("", oferta({ volta: null })), 1);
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
  assert.deepEqual(saida(c.hrefSaida), { origem: "GRU", destino: "REC", ida: "2027-03-09", volta: "2027-03-16" });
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

  const soIda = celula(texto("12 mar"), "portodegalinhas", "2027-03");
  assert.equal(soIda.oferta.volta, null);
  assert.equal(soIda.volta, "2027-03-19", "link recebe volta sugerida, a oferta não");
  // Texto que fala de outra viagem não empresta a volta.
  const outra = calendario({}, [oferta({ volta: null, datas_sugeridas: "10–24 jun" })]);
  assert.equal(celula(outra, "portodegalinhas", "2027-03").oferta.volta, null);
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
      assert.match(tag, /href="\/saida\/voo\?origem=[A-Z]{3}&amp;destino=[A-Z]{3}&amp;ida=\d{4}-\d{2}-\d{2}&amp;volta=\d{4}-\d{2}-\d{2}"/);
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
  assert.match(html({ volta: null }), /tarifa no ar, sem volta informada/);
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
