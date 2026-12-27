// Funil da metrica norte: tipos de pagina, tendencia 7d, tops, frescor do feed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createServer } from "../src/server.js";
import {
  classificarTipoPagina,
  tendencia7Dias,
  resumoSemanal,
  registrarCliqueAfiliado,
} from "../src/analytics/affiliateClicks.js";
import { ofertasDoFeed, renderOffersPage } from "../src/render/htmlRenderer.js";
import { idaDaOferta, ofertaEncerrada, periodoDaOferta, tarifaExpirada } from "../src/offerDeparture.js";
import { viagemAindaVale } from "../src/offers/elegibilidade.js";
import { avaliarSaudeOfertas, saudeOfertasAtual, diaIsoValido, referenciaValida } from "../src/analytics/offerFreshness.js";

const execFileP = promisify(execFile);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PII = /userAgent|user-agent|@|email|"ip"|referer/i;

async function withData(t) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-funil-"));
  process.env.AONDE_DATA_DIR = dir;
  t.after(async () => {
    if (original === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = original;
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function withServer(t) {
  const dir = await withData(t);
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

/** Escreve cliques crus no JSONL (permite timestamps arbitrarios). */
async function gravarCliques(dir, cliques) {
  const linhas = cliques.map((c) =>
    JSON.stringify({ ts: c.ts, partner: c.partner || "aviasales", route: c.route || "", page: c.page || "", alvo: "", kind: "busca" })
  );
  await writeFile(path.join(dir, "affiliate_clicks.jsonl"), linhas.join("\n") + "\n", "utf8");
}

function repetir(n, base) {
  return Array.from({ length: n }, () => ({ ...base }));
}

// ---------------------------------------------------------------------------
// classificarTipoPagina

test("classificarTipoPagina: todos os buckets", () => {
  assert.equal(classificarTipoPagina("/"), "/");
  assert.equal(classificarTipoPagina("/voos"), "/voos");
  assert.equal(classificarTipoPagina("/voos/gru-mco"), "/voos");
  assert.equal(classificarTipoPagina("/destinos"), "/destinos");
  assert.equal(classificarTipoPagina("/destinos/lisboa"), "/destinos");
  assert.equal(classificarTipoPagina("/guias"), "/guias");
  assert.equal(classificarTipoPagina("/guias/salvador"), "/guias");
  assert.equal(classificarTipoPagina("/hoje"), "/hoje");
  assert.equal(classificarTipoPagina("/hoje/2026-12-25"), "/hoje");
  assert.equal(classificarTipoPagina("/resultados"), "/resultados");
  assert.equal(classificarTipoPagina("/resultados/gru-lis"), "/resultados");
  assert.equal(classificarTipoPagina("/explorar"), "/explorar");
  assert.equal(classificarTipoPagina("/calendario"), "/calendario");
});

test("classificarTipoPagina: vazio, desconhecido e prefixos falsos viram outro", () => {
  for (const p of ["", "(sem página)", "/alertas", "/ofertas", "/ofertas/gru-eze", "/voosbaratos", "/hojeemdia", undefined, null, 42]) {
    assert.equal(classificarTipoPagina(p), "outro", `pagina ${String(p)}`);
  }
});

// ---------------------------------------------------------------------------
// tendencia7Dias

const AGORA = new Date("2026-12-24T12:00:00Z");
const DIAS = (n) => new Date(AGORA.getTime() - n * 86_400_000).toISOString();

test("tendencia7Dias: delta positivo", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, [...repetir(6, { ts: DIAS(1) }), ...repetir(4, { ts: DIAS(10) })]);
  const r = tendencia7Dias({ agora: AGORA });
  assert.equal(r.atual, 6);
  assert.equal(r.anterior, 4);
  assert.equal(r.delta, 2);
  assert.equal(r.variacaoPct, 50);
  assert.deepEqual(r.janelaAtual, { desde: DIAS(7), ate: AGORA.toISOString() });
  assert.deepEqual(r.janelaAnterior, { desde: DIAS(14), ate: DIAS(7) });
});

test("tendencia7Dias: delta negativo com arredondamento de 1 casa", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, [...repetir(1, { ts: DIAS(2) }), ...repetir(3, { ts: DIAS(8) })]);
  const r = tendencia7Dias({ agora: AGORA });
  assert.equal(r.atual, 1);
  assert.equal(r.anterior, 3);
  assert.equal(r.delta, -2);
  assert.equal(r.variacaoPct, -66.7);
});

test("tendencia7Dias: estavel = 0%", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, [{ ts: DIAS(3) }, { ts: DIAS(9) }]);
  const r = tendencia7Dias({ agora: AGORA });
  assert.equal(r.delta, 0);
  assert.equal(r.variacaoPct, 0);
});

test("tendencia7Dias: base anterior zero -> variacaoPct null (nunca Infinity/NaN)", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, repetir(5, { ts: DIAS(1) }));
  const r = tendencia7Dias({ agora: AGORA });
  assert.equal(r.atual, 5);
  assert.equal(r.anterior, 0);
  assert.equal(r.delta, 5);
  assert.equal(r.variacaoPct, null);

  // Sem arquivo nenhum: tudo zero, ainda null.
  await rm(path.join(dir, "affiliate_clicks.jsonl"));
  const vazio = tendencia7Dias({ agora: AGORA });
  assert.equal(vazio.atual, 0);
  assert.equal(vazio.anterior, 0);
  assert.equal(vazio.variacaoPct, null);
  assert.doesNotMatch(JSON.stringify(vazio), /Infinity|NaN/);
});

test("tendencia7Dias: limites [agora-7d, agora] e [agora-14d, agora-7d), sem contagem dupla", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, [
    { ts: AGORA.toISOString() }, // atual (fim inclusivo: clique no mesmo ms de agora)
    { ts: new Date(AGORA.getTime() + 1).toISOString() }, // fora (futuro)
    { ts: DIAS(7) }, // atual (inicio inclusivo) — e so na atual
    { ts: new Date(AGORA.getTime() - 7 * 86_400_000 - 1).toISOString() }, // anterior
    { ts: DIAS(14) }, // anterior (inicio inclusivo)
    { ts: DIAS(15) }, // fora
  ]);
  const r = tendencia7Dias({ agora: AGORA });
  assert.equal(r.atual, 2);
  assert.equal(r.anterior, 2);
});

test("tendencia7Dias: clique registrado agora conta na janela atual", async (t) => {
  await withData(t);
  const agora = new Date("2026-12-24T12:00:00.000Z");
  registrarCliqueAfiliado({ partner: "aviasales", route: "GRU-LIS", page: "/voos" }, agora);
  assert.equal(tendencia7Dias({ agora }).atual, 1);
  assert.equal(resumoSemanal({ agora }).tendencia7d.atual, 1);
});

test("resumoSemanal: tendencia ancorada em ate e semiaberta como o total", async (t) => {
  const dir = await withData(t);
  const desde = new Date("2026-06-08T00:00:00Z");
  const ate = new Date("2026-06-15T00:00:00Z");
  await gravarCliques(dir, [{ ts: desde.toISOString() }, { ts: ate.toISOString() }, { ts: "2026-06-10T10:00:00Z" }]);
  const r = resumoSemanal({ desde, ate });
  assert.equal(r.total, 2);
  // Janela de 7d exata: a tendencia atual bate com o total (o clique em `ate` fica fora dos dois).
  assert.equal(r.tendencia7d.atual, r.total);
});

// ---------------------------------------------------------------------------
// resumoSemanal

test("resumoSemanal: campos antigos intactos + porTipoPagina + parceiros", async (t) => {
  await withData(t);
  const agora = new Date("2026-12-24T15:00:00Z");
  const cliques = [
    { partner: "aviasales", route: "GRU-MCO", page: "/voos/gru-mco" },
    { partner: "aviasales", route: "GRU-MCO", page: "/voos" },
    { partner: "hotellook", page: "/destinos/lisboa" },
    { partner: "hotellook", page: "/guias/salvador" },
    { partner: "aviasales", route: "GIG-SSA", page: "/hoje" },
    { partner: "aviasales", route: "GRU-EZE", page: "/" },
    { partner: "hurb", page: "/ofertas" },
    { partner: "aviasales" },
  ];
  const umaHoraAntes = new Date(agora.getTime() - 3_600_000);
  for (const c of cliques) assert.equal(registrarCliqueAfiliado(c, umaHoraAntes).ok, true);

  const r = resumoSemanal({ agora });
  for (const k of ["semana", "desde", "ate", "total", "porParceiro", "porRota", "porPagina"]) {
    assert.ok(k in r, `campo ${k}`);
  }
  assert.equal(r.semana, "2026-W52");
  assert.equal(r.desde, "2026-12-21T00:00:00.000Z");
  assert.equal(r.ate, "2026-12-28T00:00:00.000Z");
  assert.equal(r.total, 8);
  assert.deepEqual(r.porParceiro, { aviasales: 5, hotellook: 2, hurb: 1 });
  assert.deepEqual(Object.keys(r.porParceiro), ["aviasales", "hotellook", "hurb"]);
  assert.equal(r.porRota["GRU-MCO"], 2);
  assert.equal(r.porPagina["(sem página)"], 1);

  assert.deepEqual(r.porTipoPagina, {
    "/voos": 2,
    outro: 2,
    "/": 1,
    "/destinos": 1,
    "/guias": 1,
    "/hoje": 1,
  });
  const valores = Object.values(r.porTipoPagina);
  assert.deepEqual(valores, [...valores].sort((a, b) => b - a));

  assert.equal(r.tendencia7d.atual, 8);
  assert.equal(r.tendencia7d.anterior, 0);
  assert.equal(r.tendencia7d.variacaoPct, null);
  assert.doesNotMatch(JSON.stringify(r), PII);
});

test("resumoSemanal: topRotas e topPaginas com teto 10 e desempate alfabetico", async (t) => {
  const dir = await withData(t);
  const ts = "2026-12-23T10:00:00Z";
  const cliques = [];
  // 12 rotas/paginas do catalogo. As 3 primeiras com 3 cliques, resto 1.
  const sufixos = ["MIA", "BRC", "SSA", "BPS", "CUZ", "EZE", "FEN", "FLN", "FOR", "JFK", "LIM", "LIS"];
  sufixos.forEach((s, i) => {
    const n = i < 3 ? 3 : 1;
    for (let k = 0; k < n; k++) cliques.push({ ts, route: `GRU-${s}`, page: `/voos/gru-${s.toLowerCase()}` });
  });
  await gravarCliques(dir, cliques);

  const r = resumoSemanal({ desde: new Date("2026-12-21T00:00:00Z"), ate: new Date("2026-12-28T00:00:00Z") });
  assert.equal(r.topRotas.length, 10);
  assert.equal(r.topPaginas.length, 10);
  assert.deepEqual(
    r.topRotas.map((x) => x.rota),
    ["GRU-BRC", "GRU-MIA", "GRU-SSA", "GRU-BPS", "GRU-CUZ", "GRU-EZE", "GRU-FEN", "GRU-FLN", "GRU-FOR", "GRU-JFK"]
  );
  assert.deepEqual(r.topRotas[0], { rota: "GRU-BRC", cliques: 3 });
  assert.deepEqual(r.topPaginas[0], { pagina: "/voos/gru-brc", tipo: "/voos", cliques: 3 });
  assert.equal(r.topPaginas[9].pagina, "/voos/gru-jfk");
  // porRota continua completo (sem teto).
  assert.equal(Object.keys(r.porRota).length, 12);
});

test("resumoSemanal: ate explicito sem agora ancora a tendencia no fim da janela", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, [
    { ts: "2026-06-10T10:00:00Z" },
    { ts: "2026-06-02T10:00:00Z" },
    { ts: "2026-06-03T10:00:00Z" },
  ]);
  const ate = new Date("2026-06-15T00:00:00Z");
  const r = resumoSemanal({ desde: new Date("2026-06-08T00:00:00Z"), ate });
  assert.equal(r.total, 1);
  assert.equal(r.tendencia7d.janelaAtual.ate, ate.toISOString());
  assert.equal(r.tendencia7d.atual, 1);
  assert.equal(r.tendencia7d.anterior, 2);
  assert.equal(r.tendencia7d.variacaoPct, -50);

  // agora explicito vence ate.
  const agora = new Date("2026-06-09T00:00:00Z");
  const r2 = resumoSemanal({ desde: new Date("2026-06-08T00:00:00Z"), ate, agora });
  assert.equal(r2.tendencia7d.janelaAtual.ate, agora.toISOString());
  assert.equal(r2.tendencia7d.atual, 2);
});

// ---------------------------------------------------------------------------
// avaliarSaudeOfertas

// Store real como /ofertas exige (filtrarOfertasReais): rota + preco.
const pub = (id, ida, extra = {}) => ({ id, status: "publicada", origem: "GRU", destino: "LIS", preco_centavos: 150000, ida, ...extra });

test("avaliarSaudeOfertas: ok com >= 7 dias", () => {
  const r = avaliarSaudeOfertas({
    storeOffers: [pub("a", "2026-10-05"), pub("b", "2026-10-20"), pub("c", "2026-09-01")],
    editoriais: [],
    hoje: "2026-10-01",
  });
  assert.equal(r.ok, true);
  assert.equal(r.hoje, "2026-10-01");
  assert.equal(r.status, "ok");
  assert.equal(r.total, 3);
  assert.equal(r.ativas, 2);
  assert.equal(r.expiradas, 1);
  assert.equal(r.semData, 0);
  assert.equal(r.menorIdaAtiva, "2026-10-05");
  assert.equal(r.ultimaIdaAtiva, "2026-10-20");
  assert.equal(r.diasAteEsvaziar, 20);
});

test("avaliarSaudeOfertas: warning com < 7 dias; ida hoje = 1 dia", () => {
  const hoje = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-10-01")], hoje: "2026-10-01" });
  assert.equal(hoje.diasAteEsvaziar, 1);
  assert.equal(hoje.status, "warning");

  const amanha = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-10-02")], hoje: "2026-10-01" });
  assert.equal(amanha.diasAteEsvaziar, 2);

  const seis = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-10-06")], hoje: "2026-10-01" });
  assert.equal(seis.diasAteEsvaziar, 6);
  assert.equal(seis.status, "warning");

  const sete = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-10-07")], hoje: "2026-10-01" });
  assert.equal(sete.diasAteEsvaziar, 7);
  assert.equal(sete.status, "ok");
});

test("avaliarSaudeOfertas: empty sem ativas (e sem nada)", () => {
  const encerradas = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-09-01")], editoriais: [], hoje: "2026-10-01" });
  assert.equal(encerradas.status, "empty");
  assert.equal(encerradas.ativas, 0);
  assert.equal(encerradas.expiradas, 1);
  assert.equal(encerradas.diasAteEsvaziar, 0);
  assert.equal(encerradas.menorIdaAtiva, null);
  assert.equal(encerradas.ultimaIdaAtiva, null);

  const nada = avaliarSaudeOfertas({ hoje: "2026-10-01" });
  assert.equal(nada.status, "empty");
  assert.equal(nada.total, 0);
  assert.equal(nada.diasAteEsvaziar, 0);
});

test("avaliarSaudeOfertas: ativas sem data de ida -> diasAteEsvaziar null, status ok", () => {
  const r = avaliarSaudeOfertas({
    storeOffers: [{ id: "x", status: "publicada", origem: "GRU", destino: "LIS", preco_centavos: 150000 }],
    hoje: "2026-10-01",
  });
  assert.equal(r.ativas, 1);
  assert.equal(r.semData, 1);
  assert.equal(r.diasAteEsvaziar, null);
  assert.equal(r.status, "ok");
});

test("avaliarSaudeOfertas: ativa sem data + datada perto de acabar -> nao avisa esvaziamento falso", () => {
  const r = avaliarSaudeOfertas({
    storeOffers: [pub("a", "2026-10-02"), { id: "x", status: "publicada", origem: "GRU", destino: "LIS", preco_centavos: 150000 }],
    hoje: "2026-10-01",
  });
  assert.equal(r.ativas, 2);
  assert.equal(r.semData, 1);
  assert.equal(r.ultimaIdaAtiva, "2026-10-02");
  // A sem data nunca encerra: o feed nao esvazia em 2 dias.
  assert.equal(r.diasAteEsvaziar, null);
  assert.equal(r.status, "ok");
});

test("avaliarSaudeOfertas: oferta com ida ja passada e oferta nula nao quebram", () => {
  const r = avaliarSaudeOfertas({ storeOffers: [null, pub("a", "2026-09-30"), pub("b", "2026-10-01")], hoje: "2026-10-01" });
  assert.equal(r.expiradas, 1);
  assert.equal(r.ativas, 1);
  assert.equal(r.diasAteEsvaziar, 1);
  assert.doesNotMatch(JSON.stringify(r), /NaN|Infinity/);
});

test("avaliarSaudeOfertas: dia inexistente ou lixo nao rola de mes", (t) => {
  const original = process.env.NOW;
  process.env.NOW = "2026-10-01";
  t.after(() => {
    if (original === undefined) delete process.env.NOW;
    else process.env.NOW = original;
  });
  // hoje invalido cai para a proxima fonte valida (NOW), nunca vira 2026-03-03.
  assert.equal(avaliarSaudeOfertas({ hoje: "2026-02-31" }).hoje, "2026-10-01");
  assert.equal(avaliarSaudeOfertas({ hoje: "lixo" }).hoje, "2026-10-01");
  assert.equal(avaliarSaudeOfertas({ agora: new Date("x") }).hoje, "2026-10-01");
  process.env.NOW = "2026-02-31";
  assert.notEqual(avaliarSaudeOfertas({}).hoje.slice(0, 7), "2026-03");
});

test("diaIsoValido", () => {
  assert.equal(diaIsoValido("2026-02-28"), true);
  assert.equal(diaIsoValido("2028-02-29"), true);
  for (const v of ["2026-02-29", "2026-02-31", "2026-13-01", "2026-00-10", "2026-1-1", "", null, 20260101]) {
    assert.equal(diaIsoValido(v), false, String(v));
  }
});

test("avaliarSaudeOfertas: como /ofertas, store publicada real substitui o catalogo editorial", () => {
  const r = avaliarSaudeOfertas({
    storeOffers: [pub("a", "2026-10-10"), { id: "b", status: "rascunho", ida: "2026-10-10" }],
    editoriais: [{ id: "b", ida: "2026-12-01" }, { id: "c", ida: "2026-11-01" }],
    hoje: "2026-10-01",
  });
  assert.equal(r.total, 1);
  assert.equal(r.ativas, 1);
  assert.equal(r.ultimaIdaAtiva, "2026-10-10");
});

test("avaliarSaudeOfertas: sem store publicada, editorial sem os ids bloqueados por rascunho", () => {
  const r = avaliarSaudeOfertas({
    storeOffers: [{ id: "b", status: "rascunho", ida: "2026-10-10" }],
    editoriais: [{ id: "b", ida: "2026-12-01" }, { id: "c", ida: "2026-11-01" }],
    hoje: "2026-10-01",
  });
  assert.equal(r.total, 1);
  assert.equal(r.ultimaIdaAtiva, "2026-11-01");
});

test("avaliarSaudeOfertas: fronteira de fuso BRT (23h em Brasilia ainda e o mesmo dia)", () => {
  // 2026-10-10T02:00Z = 2026-10-09 23:00 em America/Sao_Paulo.
  const agora = new Date("2026-10-10T02:00:00Z");
  const r = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-10-09")], agora });
  assert.equal(r.hoje, "2026-10-09");
  assert.equal(r.ativas, 1);
  assert.equal(r.diasAteEsvaziar, 1);
  assert.equal(r.status, "warning");

  // 03:00Z = meia-noite em Brasilia: a ida de ontem encerrou.
  const depois = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-10-09")], agora: new Date("2026-10-10T03:00:00Z") });
  assert.equal(depois.hoje, "2026-10-10");
  assert.equal(depois.status, "empty");
});

test("avaliarSaudeOfertas: NOW do ambiente e usado quando nada e injetado", (t) => {
  const original = process.env.NOW;
  process.env.NOW = "2026-10-01";
  t.after(() => {
    if (original === undefined) delete process.env.NOW;
    else process.env.NOW = original;
  });
  const r = avaliarSaudeOfertas({ storeOffers: [pub("a", "2026-10-03")] });
  assert.equal(r.hoje, "2026-10-01");
  assert.equal(r.diasAteEsvaziar, 3);
});

test("saudeOfertasAtual: data dir vazio nao quebra e inclui editoriais", async (t) => {
  await withData(t);
  const r = saudeOfertasAtual({ hoje: "2026-09-25" });
  assert.equal(r.ok, true);
  assert.ok(r.total > 0);
  assert.ok(["ok", "warning", "empty"].includes(r.status));
});

// ---------------------------------------------------------------------------
// HTTP

test("GET /api/metricas/cliques: compat + campos novos + sem PII", async (t) => {
  const { base } = await withServer(t);
  registrarCliqueAfiliado({ partner: "hotellook", page: "/destinos/lisboa" });
  registrarCliqueAfiliado({ partner: "aviasales", route: "GRU-LIS", page: "/voos/gru-lis" });
  const res = await fetch(`${base}/api/metricas/cliques`);
  assert.equal(res.status, 200);
  const texto = await res.text();
  assert.doesNotMatch(texto, PII);
  const body = JSON.parse(texto);
  assert.equal(body.ok, true);
  for (const k of ["semana", "desde", "ate", "total", "porParceiro", "porRota", "porPagina", "porTipoPagina", "topRotas", "topPaginas", "tendencia7d"]) {
    assert.ok(k in body, `campo ${k}`);
  }
  assert.equal(body.total, 2);
  assert.equal(body.porParceiro.hotellook, 1);
  assert.equal(body.porTipoPagina["/destinos"], 1);
  assert.deepEqual(body.topRotas, [{ rota: "GRU-LIS", cliques: 1 }]);
  assert.equal(body.tendencia7d.atual, 2);
});

test("GET /api/metricas/saude-ofertas", async (t) => {
  const { base } = await withServer(t);
  const res = await fetch(`${base}/api/metricas/saude-ofertas`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") || "", /application\/json/);
  const texto = await res.text();
  assert.doesNotMatch(texto, PII);
  const body = JSON.parse(texto);
  assert.equal(body.ok, true);
  assert.match(body.hoje, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(["ok", "warning", "empty"].includes(body.status));
  for (const k of ["total", "ativas", "expiradas", "semData"]) assert.equal(typeof body[k], "number");
  assert.ok("menorIdaAtiva" in body && "ultimaIdaAtiva" in body && "diasAteEsvaziar" in body);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(res.headers.get("access-control-allow-origin") !== undefined);
});

test("GET /api/metricas/saude-ofertas: store corrompido conta como vazio, sem vazar caminho", async (t) => {
  const { base, dir } = await withServer(t);
  await writeFile(path.join(dir, "offers.json"), "{corrompido", "utf8");
  const res = await fetch(`${base}/api/metricas/saude-ofertas`);
  assert.ok(res.status === 200 || res.status === 503);
  const texto = await res.text();
  assert.ok(!texto.includes(dir), "nao expoe o data dir");
  assert.doesNotMatch(texto, PII);
  assert.equal(typeof JSON.parse(texto).ok, "boolean");
});

test("GET /api/health: feed mantem campos e ganha status/diasAteEsvaziar", async (t) => {
  const { base } = await withServer(t);
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(typeof body.affiliateClicksThisWeek, "number");
  const f = body.feed;
  assert.equal(typeof f.empty, "boolean");
  assert.equal(typeof f.activeCount, "number");
  assert.equal(typeof f.expiredCount, "number");
  assert.ok("reason" in f);
  assert.ok(["ok", "warning", "empty"].includes(f.status));
  assert.ok(f.diasAteEsvaziar === null || typeof f.diasAteEsvaziar === "number");
  assert.equal(f.status === "empty", f.empty);
});

// ---------------------------------------------------------------------------
// CLI

async function rodar(script, args, dir, env = {}) {
  const { stdout } = await execFileP(process.execPath, [path.join(RAIZ, "scripts", script), ...args], {
    cwd: RAIZ,
    env: { ...process.env, AONDE_DATA_DIR: dir, ...env },
  });
  return stdout;
}

test("CLI check-freshness.js --json com data dir vazio", async (t) => {
  const dir = await withData(t);
  const out = await rodar("check-freshness.js", ["--json", "--now", "2026-09-25"], dir);
  assert.doesNotMatch(out, PII);
  const r = JSON.parse(out);
  assert.equal(r.ok, true);
  assert.equal(r.hoje, "2026-09-25");
  assert.ok(["ok", "warning", "empty"].includes(r.status));

  const viaEnv = JSON.parse(await rodar("check-freshness.js", ["--json"], dir, { NOW: "2026-09-26" }));
  assert.equal(viaEnv.hoje, "2026-09-26");

  const texto = await rodar("check-freshness.js", ["--now", "2026-09-25"], dir);
  assert.match(texto, /Status: (OK|WARNING|EMPTY)/);
});

test("CLI check-freshness.js recusa --now inexistente, vazio e NOW invalido (exit 2)", async (t) => {
  const dir = await withData(t);
  for (const args of [["--now", "2026-02-31"], ["--now"], ["--now", "--json"], ["--now=2026-13-01"]]) {
    await assert.rejects(rodar("check-freshness.js", args, dir), (err) => err.code === 2, args.join(" "));
  }
  await assert.rejects(rodar("check-freshness.js", ["--json"], dir, { NOW: "2026-02-31" }), (err) => err.code === 2);
  const ok = JSON.parse(await rodar("check-freshness.js", ["--json", "--now=2028-02-29"], dir));
  assert.equal(ok.hoje, "2028-02-29");
});

test("CLI check-freshness.js --strict sai com 1 quando o feed esta vazio", async (t) => {
  const dir = await withData(t);
  await assert.rejects(
    rodar("check-freshness.js", ["--strict", "--now", "2099-01-01"], dir),
    (err) => err.code === 1
  );
});

test("CLI cliques-semana.js --json e modo legivel", async (t) => {
  const dir = await withData(t);
  const agora = new Date();
  registrarCliqueAfiliado({ partner: "aviasales", route: "GRU-MCO", page: "/voos/gru-mco" }, agora);
  registrarCliqueAfiliado({ partner: "hotellook", page: "/destinos/orlando" }, agora);

  const out = await rodar("cliques-semana.js", ["--json"], dir);
  assert.doesNotMatch(out, PII);
  const r = JSON.parse(out);
  for (const k of ["semana", "desde", "ate", "total", "porParceiro", "porRota", "porPagina", "porTipoPagina", "topRotas", "topPaginas", "tendencia7d", "saudeOfertas"]) {
    assert.ok(k in r, `campo ${k}`);
  }
  assert.equal(r.total, 2);
  assert.equal(r.porParceiro.hotellook, 1);
  assert.equal(r.saudeOfertas.ok, true);

  const texto = await rodar("cliques-semana.js", [], dir);
  assert.match(texto, /Tendência 7d/);
  assert.match(texto, /Por tipo de página/);
  assert.match(texto, /\/voos\/gru-mco/);
  assert.match(texto, /Frescor do feed/);
});

// ---------------------------------------------------------------------------
// Regressoes (review do PR #94)

test("resumoSemanal/tendencia7Dias: agora aceita Date, string ISO e epoch-ms", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, [{ ts: "2026-06-10T10:00:00Z", page: "/voos" }]);
  const iso = "2026-06-10T12:00:00Z";
  for (const agora of [new Date(iso), iso, ` ${iso} `, Date.parse(iso)]) {
    const r = resumoSemanal({ agora });
    assert.equal(r.semana, "2026-W24", `agora=${JSON.stringify(agora)}`);
    assert.equal(r.total, 1, `agora=${JSON.stringify(agora)}`);
    assert.equal(r.tendencia7d.atual, 1);
    assert.equal(r.tendencia7d.janelaAtual.ate, new Date(iso).toISOString());
    assert.equal(tendencia7Dias({ agora }).janelaAtual.ate, new Date(iso).toISOString());
  }
  // Lixo / instante invalido continua caindo para o relogio, sem NaN.
  for (const agora of ["lixo", Number.NaN, Infinity, new Date("x")]) {
    assert.doesNotMatch(JSON.stringify(resumoSemanal({ agora })), /NaN|Invalid/);
  }
});

test("tendencia7Dias: variacaoPct sem erro de ponto flutuante (203/400 = 50.75 -> 50.8)", async (t) => {
  const dir = await withData(t);
  await gravarCliques(dir, [...repetir(603, { ts: DIAS(1) }), ...repetir(400, { ts: DIAS(10) })]);
  const r = tendencia7Dias({ agora: AGORA });
  assert.equal(r.atual, 603);
  assert.equal(r.anterior, 400);
  assert.equal(r.delta, 203);
  assert.equal(r.variacaoPct, 50.8);
  assert.equal(resumoSemanal({ agora: AGORA }).tendencia7d.variacaoPct, 50.8);
});

test("referenciaValida: prefixo AAAA-MM-DD de instante completo e conferido no calendario", (t) => {
  assert.equal(referenciaValida("2026-02-28T12:00:00Z"), true);
  assert.equal(referenciaValida("2028-02-29T12:00:00Z"), true);
  for (const v of ["2026-02-30T12:00:00Z", "2026-02-29T00:00:00-03:00", "2026-04-31 10:00", "2026-13-01T00:00:00Z"]) {
    assert.equal(referenciaValida(v), false, v);
  }
  const original = process.env.NOW;
  process.env.NOW = "2026-10-01";
  t.after(() => {
    if (original === undefined) delete process.env.NOW;
    else process.env.NOW = original;
  });
  // Nunca rola para 2026-03-02: cai para a proxima fonte valida.
  assert.equal(avaliarSaudeOfertas({ agora: "2026-02-30T12:00:00Z" }).hoje, "2026-10-01");
  process.env.NOW = "2026-02-30T12:00:00Z";
  assert.notEqual(avaliarSaudeOfertas({}).hoje, "2026-03-02");
});

test("CLI check-freshness.js: NOW instante com dia inexistente -> exit 2; instante valido passa", async (t) => {
  const dir = await withData(t);
  await assert.rejects(
    rodar("check-freshness.js", ["--json"], dir, { NOW: "2026-02-30T12:00:00Z" }),
    (err) => err.code === 2
  );
  const ok = JSON.parse(await rodar("check-freshness.js", ["--json"], dir, { NOW: "2026-02-28T12:00:00Z" }));
  assert.equal(ok.hoje, "2026-02-28");
});

test("CLI cliques-semana.js --json em pipe > 64 KiB sai inteiro (JSON valido)", async (t) => {
  const dir = await withData(t);
  const ts = new Date().toISOString();
  // Paginas de ofertas publicadas: paths fora do catalogo viram "(sem página)"
  // (A02) e o JSON encolheria para poucas linhas, sem encher o pipe.
  const ids = Array.from({ length: 2580 }, (_, i) => `oferta-de-teste-${String(i).padStart(5, "0")}`);
  await writeFile(path.join(dir, "offers.json"), JSON.stringify(ids.map((id) => pub(id, "2099-01-01"))), "utf8");
  await gravarCliques(dir, ids.map((id) => ({ ts, page: `/ofertas/${id}` })));
  // Pipe de verdade (64 KiB) com leitor lento: e assim que process.exit()
  // cortava a saida em 65.536 bytes. execFile drena rapido demais para ver.
  const { stdout: out } = await execFileP(
    "sh",
    ["-c", '"$0" "$1" --json | { sleep 0.5; cat; }', process.execPath, path.join(RAIZ, "scripts", "cliques-semana.js")],
    { cwd: RAIZ, env: { ...process.env, AONDE_DATA_DIR: dir }, maxBuffer: 16 * 1024 * 1024 }
  );
  assert.ok(Buffer.byteLength(out) > 65_536, `saida de ${Buffer.byteLength(out)} bytes`);
  const r = JSON.parse(out);
  assert.equal(r.total, 2580);
  assert.equal(Object.keys(r.porPagina).length, 2580);
  assert.equal(r.porPagina["(sem página)"], undefined);
});

// Mesmas regras de /ofertas: rascunho bloqueia editorial, store publicada
// substitui o catalogo, ano inferido pelo created_at, store corrompido.
const DIA_REVIEW = "2026-12-26";

async function comStore(t, offers) {
  const dir = await withData(t);
  await writeFile(path.join(dir, "offers.json"), typeof offers === "string" ? offers : JSON.stringify(offers), "utf8");
  return dir;
}

test("saudeOfertasAtual: rascunho bloqueia a oferta editorial de mesmo id (como /ofertas/:id = 404)", async (t) => {
  const livre = (await withData(t), saudeOfertasAtual({ hoje: DIA_REVIEW }));
  // Sanidade do cenario: sem o rascunho, gru-mco (10–24 jan) seria a unica ativa.
  assert.equal(livre.ativas, 1);
  assert.equal(livre.ultimaIdaAtiva, "2027-01-10");

  await comStore(t, [{ id: "gru-mco", status: "rascunho" }]);
  const r = saudeOfertasAtual({ hoje: DIA_REVIEW });
  assert.equal(r.ativas, 0);
  assert.equal(r.status, "empty");
  assert.equal(r.diasAteEsvaziar, 0);
  assert.equal(r.ultimaIdaAtiva, null);
});

test("saudeOfertasAtual: store publicada encerrada esvazia o feed (editorial nao entra, como /ofertas)", async (t) => {
  await comStore(t, [
    { id: "gru-lis", status: "publicada", origem: "GRU", destino: "LIS", preco_centavos: 184700, ida: "2026-12-25" },
  ]);
  const r = saudeOfertasAtual({ hoje: DIA_REVIEW });
  assert.equal(r.ativas, 0);
  assert.equal(r.expiradas, 1);
  assert.equal(r.total, 1);
  assert.equal(r.status, "empty");
});

test("saudeOfertasAtual: ano da ida do store vem do created_at (como /ofertas)", async (t) => {
  await comStore(t, [
    {
      id: "gru-rec",
      status: "publicada",
      origem: "GRU",
      destino: "REC",
      preco_centavos: 58700,
      datas_sugeridas: "10–12 ago",
      created_at: "2026-07-25T10:00:00Z",
    },
  ]);
  const r = saudeOfertasAtual({ hoje: DIA_REVIEW });
  assert.equal(r.ativas, 0);
  assert.equal(r.expiradas, 1);
  assert.equal(r.status, "empty");
});

test("saudeOfertasAtual: store corrompido nao cai para o catalogo editorial", async (t) => {
  await comStore(t, "{invalid");
  assert.throws(() => saudeOfertasAtual({ hoje: DIA_REVIEW }));
});

test("HTTP: store corrompido -> saude-ofertas 503 como /api/health, sem vazar caminho", async (t) => {
  const { base, dir } = await withServer(t);
  await writeFile(path.join(dir, "offers.json"), "{invalid", "utf8");
  const saude = await fetch(`${base}/api/metricas/saude-ofertas`);
  assert.equal(saude.status, 503);
  const texto = await saude.text();
  assert.ok(!texto.includes(dir));
  assert.equal(JSON.parse(texto).ok, false);
  assert.equal(saude.headers.get("cache-control"), "no-store");
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 503);
});

test("HTTP: saude-ofertas e /api/health contam exatamente o que /ofertas mostra", async (t) => {
  const { base, dir } = await withServer(t);
  const hoje = new Date();
  const futura = new Date(hoje.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  const cenarios = [
    [],
    [{ id: "gru-mco", status: "rascunho" }],
    [{ id: "gru-lis", status: "publicada", origem: "GRU", destino: "LIS", preco_centavos: 184700, ida: "2000-01-01" }],
    [
      { id: "gru-lis", status: "publicada", origem: "GRU", destino: "LIS", preco_centavos: 184700, ida: futura },
      { id: "gru-x", status: "publicada", origem: "GRU", destino: "REC", preco_centavos: 58700, ida: "2000-01-01" },
      { id: "sem-preco", status: "publicada", origem: "GRU", destino: "SSA", ida: futura },
    ],
    // A05: tarifa que venceu ha um minuto, com a ida ainda no futuro.
    [
      pub("vencida", futura, { expires_at: new Date(hoje.getTime() - 60_000).toISOString() }),
      pub("valida", futura, { expires_at: new Date(hoje.getTime() + 86_400_000).toISOString() }),
    ],
    [pub("vencida", futura, { expires_at: new Date(hoje.getTime() - 60_000).toISOString() })],
  ];
  for (const offers of cenarios) {
    await writeFile(path.join(dir, "offers.json"), JSON.stringify(offers), "utf8");
    const html = await (await fetch(`${base}/ofertas`)).text();
    const m = /<span class="feed-count">(\d+) ofertas? ativas?<\/span>/.exec(html);
    assert.ok(m, "contagem do feed na pagina");
    const naPagina = Number(m[1]);
    const saude = await (await fetch(`${base}/api/metricas/saude-ofertas`)).json();
    const health = await (await fetch(`${base}/api/health`)).json();
    const rotulo = JSON.stringify(offers.map((o) => o.id));
    assert.equal(saude.ativas, naPagina, `saude-ofertas ${rotulo}`);
    assert.equal(health.feed.activeCount, naPagina, `health ${rotulo}`);
    assert.equal(health.feed.empty, naPagina === 0);
    assert.equal(health.feed.status === "empty", naPagina === 0);
  }
});

// ---------------------------------------------------------------------------
// A02 + A08 + A19: uma so normalizacao de pagina para todos os agregados

test("A02/A08: porPagina, topPaginas e porTipoPagina contam a mesma pagina normalizada", async (t) => {
  const dir = await withData(t);
  const ts = "2026-12-23T10:00:00Z";
  await gravarCliques(dir, [
    { ts, page: "/explorar" },
    { ts, page: "/explorar/" },
    { ts, page: "/calendario" },
    { ts, page: "/voos/gru-mco" },
    // Registros antigos: tem cara de pagina do tipo, mas nao existem no site.
    { ts, page: "/voos/maria-silva" },
    { ts, page: "/guias/maria-silva" },
    { ts, page: "/clients/CPF-12345678909" },
    { ts },
  ]);
  const r = resumoSemanal({ agora: "2026-12-24T12:00:00Z" });
  assert.equal(r.total, 8);
  assert.deepEqual(r.porPagina, { "(sem página)": 4, "/explorar": 2, "/calendario": 1, "/voos/gru-mco": 1 });
  assert.deepEqual(r.porTipoPagina, { outro: 4, "/explorar": 2, "/calendario": 1, "/voos": 1 });
  assert.deepEqual(r.topPaginas, [
    { pagina: "(sem página)", tipo: "outro", cliques: 4 },
    { pagina: "/explorar", tipo: "/explorar", cliques: 2 },
    { pagina: "/calendario", tipo: "/calendario", cliques: 1 },
    { pagina: "/voos/gru-mco", tipo: "/voos", cliques: 1 },
  ]);
  assert.doesNotMatch(JSON.stringify(r), /maria-silva|CPF/);
});

// ---------------------------------------------------------------------------
// A05: tarifa vencida

const MEIO_DIA = new Date("2026-12-26T15:00:00Z"); // 12h em Brasilia
const idsAtivos = (offers, opts) => ofertasDoFeed(offers, opts).vmsAtivas.map((v) => v.id);

test("A05: tarifa vencida sai do feed e do frescor, nos tres nomes de campo", () => {
  const passado = "2026-12-26T14:59:00Z";
  const offers = [
    pub("a", "2027-02-01", { expires_at: passado }),
    pub("b", "2027-02-01", { expira_em: passado }),
    pub("c", "2027-02-01", { expiraEm: passado }),
    pub("viva", "2027-02-01", { expires_at: "2026-12-26T15:01:00Z" }),
    pub("sem-validade", "2027-02-01"),
  ];
  const vivas = ["viva", "sem-validade"];
  assert.deepEqual(idsAtivos(offers, { hoje: "2026-12-26", agora: MEIO_DIA }), vivas);
  assert.deepEqual(idsAtivos(offers, { agora: MEIO_DIA }), vivas);
  const r = avaliarSaudeOfertas({ storeOffers: offers, hoje: "2026-12-26", agora: MEIO_DIA });
  assert.equal(r.total, 5);
  assert.equal(r.ativas, 2);
  assert.equal(r.expiradas, 3);
  assert.equal(avaliarSaudeOfertas({ storeOffers: offers, agora: MEIO_DIA }).ativas, 2);

  const html = renderOffersPage(offers.slice(0, 1), { hoje: "2026-12-26", agora: MEIO_DIA });
  assert.match(html, /Hoje não há achados com datas ainda válidas/);
});

test("A05: vale tambem para o catalogo editorial", () => {
  const editoriais = [{ id: "e", origem: "GRU", destino: "LIS", preco: "R$ 1", ida: "2027-02-01", expires_at: "2026-12-20" }];
  assert.deepEqual(idsAtivos([], { hoje: "2026-12-26", editoriais }), []);
  assert.equal(avaliarSaudeOfertas({ editoriais, hoje: "2026-12-26" }).status, "empty");
});

test("A05: validade so-dia vale o dia inteiro em Brasilia; instante e exato; sem fuso e Brasilia; lixo vence", () => {
  const soDia = { expires_at: "2026-12-26" };
  assert.equal(tarifaExpirada(soDia, new Date("2026-12-27T02:59:00Z")), false);
  assert.equal(tarifaExpirada(soDia, new Date("2026-12-27T03:00:00Z")), true);
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26T12:00:00-03:00" }, MEIO_DIA), true);
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26T12:00:01-03:00" }, MEIO_DIA), false);
  // Sem fuso = Brasilia, em qualquer servidor.
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26T12:00:00" }, MEIO_DIA), true);
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26T12:00:01" }, MEIO_DIA), false);
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26 12:00" }, MEIO_DIA), true);
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26 12:01" }, MEIO_DIA), false);
  // So com o dia de referencia, ainda vale no dia em que vence.
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26T15:00:00Z" }, "2026-12-26"), false);
  assert.equal(tarifaExpirada({ expires_at: "2026-12-26T15:00:00Z" }, "2026-12-27"), true);
  for (const v of [undefined, null, "", "  "]) {
    assert.equal(tarifaExpirada({ expires_at: v }, MEIO_DIA), false, String(v));
  }
  // Preenchido e ilegivel (ou dia que nao existe) falha fechado.
  for (const v of ["bad", "2027-02-30", "2027-02-30T10:00:00Z", "2027-01-10T25:00:00", "2027-01-10T12:30:00 lixo", new Date(NaN)]) {
    assert.equal(tarifaExpirada({ expires_at: v }, MEIO_DIA), true, String(v));
    assert.equal(tarifaExpirada({ expires_at: "2027-01-10", supplier_expires_at: v }, MEIO_DIA), true, String(v));
  }
});

test("A05: diasAteEsvaziar usa o que vier antes, a ida ou o fim da tarifa", () => {
  const dias = (...storeOffers) => avaliarSaudeOfertas({ storeOffers, hoje: "2026-12-26", agora: MEIO_DIA });
  const tarifaCurta = dias(pub("a", "2027-02-01", { expires_at: "2026-12-28T15:00:00Z" }));
  assert.equal(tarifaCurta.diasAteEsvaziar, 3);
  assert.equal(tarifaCurta.status, "warning");
  assert.equal(tarifaCurta.ultimaIdaAtiva, "2027-02-01");
  assert.equal(dias(pub("a", "2026-12-27", { expires_at: "2027-02-01" })).diasAteEsvaziar, 2);
  // Meia-noite de Brasilia em ponto: o ultimo dia e o anterior.
  assert.equal(dias(pub("a", "2027-02-01", { expires_at: "2026-12-27T03:00:00Z" })).diasAteEsvaziar, 1);
  // O feed dura ate a ULTIMA oferta sair.
  assert.equal(dias(pub("a", "2027-02-01", { expires_at: "2026-12-27" }), pub("b", "2027-01-04")).diasAteEsvaziar, 10);
  // Sem ida, mas com validade: agora ha prazo.
  const semIda = dias(pub("a", undefined, { expires_at: "2026-12-27" }));
  assert.equal(semIda.semData, 1);
  assert.equal(semIda.diasAteEsvaziar, 2);
});

// ---------------------------------------------------------------------------
// A13: ida com horario ISO / A04: ancora de publicacao

test("A13: ida com horario ISO usa o dia escrito e encerra", () => {
  for (const ida of ["2026-12-20T10:00:00Z", "2026-12-20T23:30:00-03:00", "2026-12-20 10:00:00", "2026-12-20T00:30:00Z"]) {
    assert.equal(idaDaOferta({ ida }), "2026-12-20", ida);
    assert.equal(idaDaOferta({ dataIda: ida }), "2026-12-20", ida);
    assert.equal(ofertaEncerrada({ ida }, "2026-12-20"), false, ida);
    assert.equal(ofertaEncerrada({ ida }, "2026-12-21"), true, ida);
    assert.equal(viagemAindaVale({ ida }, "2026-12-20"), true, ida);
    assert.equal(viagemAindaVale({ ida }, "2026-12-21"), false, ida);
    assert.deepEqual(idsAtivos([pub("a", ida)], { hoje: "2026-12-26" }), [], ida);
    const r = avaliarSaudeOfertas({ storeOffers: [pub("a", ida)], hoje: "2026-12-19" });
    assert.equal(r.semData, 0, ida);
    assert.equal(r.diasAteEsvaziar, 2, ida);
  }
  assert.deepEqual(periodoDaOferta({ ida: "2026-12-20T10:00:00Z", volta: "2026-12-27T22:00:00-03:00" }), {
    ida: "2026-12-20",
    volta: "2026-12-27",
  });
  for (const ida of ["2026-02-31T10:00:00Z", "2026-12-20lixo"]) assert.equal(idaDaOferta({ ida }), null, ida);
});

test("A04: data sem ano ancora no created_at, nao no updated_at", () => {
  const antiga = {
    id: "a", status: "publicada", origem: "GRU", destino: "REC", preco_centavos: 58700,
    datas_sugeridas: "10–12 ago", created_at: "2026-07-25T10:00:00Z", updated_at: "2026-12-26T10:00:00Z",
  };
  assert.equal(idaDaOferta(antiga, "2027-06-01"), "2026-08-10");
  assert.deepEqual(idsAtivos([antiga], { hoje: "2027-06-01" }), []);
  // Sem created_at legivel, updated_at ainda e melhor que o relogio.
  const legado = { ...antiga, created_at: "lixo", updated_at: "2026-07-26T10:00:00Z" };
  assert.equal(idaDaOferta(legado, "2027-06-01"), "2026-08-10");
  assert.deepEqual(idsAtivos([legado], { hoje: "2027-06-01" }), []);
});
