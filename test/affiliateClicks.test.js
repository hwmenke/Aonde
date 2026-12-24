// Metrica norte: cliques de afiliado por parceiro / rota / pagina (sem PII).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import {
  parceiroDoUrl,
  rotaDoClique,
  paginaDoPedido,
  registrarCliqueAfiliado,
  resumoSemanal,
} from "../src/analytics/affiliateClicks.js";

async function withData(t) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-aff-"));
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

test("parceiroDoUrl e rotaDoClique", () => {
  assert.equal(parceiroDoUrl("https://www.aviasales.com/search/GRU"), "aviasales");
  assert.equal(parceiroDoUrl("https://tp.media/r?marker=1"), "aviasales");
  assert.equal(parceiroDoUrl("https://www.clubehu.com.br/go/x"), "hurb");
  assert.equal(rotaDoClique({ alvo: "voo:GRU-MCO" }), "GRU-MCO");
  assert.equal(rotaDoClique({ origem: "gig", destino: "mia" }), "GIG-MIA");
  assert.equal(paginaDoPedido({}, { searchParams: new URLSearchParams("pagina=/voos/gru-mco") }), "/voos/gru-mco");
  assert.equal(paginaDoPedido({ headers: {} }, { searchParams: new URLSearchParams("pagina=https://evil") }), "");
});

test("registrarCliqueAfiliado nao grava PII e resume a semana", async (t) => {
  const dir = await withData(t);
  const agora = new Date("2026-12-24T15:00:00Z");
  assert.equal(
    registrarCliqueAfiliado(
      { partner: "aviasales", route: "GRU-MCO", page: "/voos/gru-mco", alvo: "voo:GRU-MCO", kind: "busca" },
      agora
    ).ok,
    true
  );
  assert.equal(
    registrarCliqueAfiliado(
      { partner: "aviasales", route: "GRU-EZE", page: "/ofertas", alvo: "gru-eze", kind: "oferta", userAgent: "should-ignore", email: "x@y.z" },
      agora
    ).ok,
    true
  );
  assert.equal(registrarCliqueAfiliado({ partner: "nope", route: "GRU-MCO" }, agora).ok, false);

  const bruto = await readFile(path.join(dir, "affiliate_clicks.jsonl"), "utf8");
  assert.doesNotMatch(bruto, /userAgent|User-Agent|@|email/i);
  assert.match(bruto, /"partner":"aviasales"/);
  assert.match(bruto, /"route":"GRU-MCO"/);
  assert.match(bruto, /"page":"\/voos\/gru-mco"/);

  const resumo = resumoSemanal({ agora });
  assert.equal(resumo.total, 2);
  assert.equal(resumo.porParceiro.aviasales, 2);
  assert.equal(resumo.porRota["GRU-MCO"], 1);
  assert.equal(resumo.porPagina["/voos/gru-mco"], 1);
});

test("GET /saida/voo grava clique com parceiro, rota e pagina", async (t) => {
  const { base, dir } = await withServer(t);
  const res = await fetch(
    `${base}/saida/voo?origem=GRU&destino=MCO&ida=2027-02-10&volta=2027-02-17&pagina=/voos/gru-mco`
  );
  assert.equal(res.status, 200);
  const aff = await readFile(path.join(dir, "affiliate_clicks.jsonl"), "utf8");
  assert.match(aff, /"partner":"aviasales"/);
  assert.match(aff, /"route":"GRU-MCO"/);
  assert.match(aff, /"page":"\/voos\/gru-mco"/);
  assert.match(aff, /"alvo":"voo:GRU-MCO"/);
  assert.doesNotMatch(aff, /Mozilla|userAgent/i);

  const events = await readFile(path.join(dir, "events.jsonl"), "utf8");
  assert.match(events, /voo:GRU-MCO/);

  const metricas = await (await fetch(`${base}/api/metricas/cliques`)).json();
  assert.equal(metricas.ok, true);
  assert.ok(metricas.total >= 1);
  assert.equal(metricas.porParceiro.aviasales >= 1, true);

  const health = await (await fetch(`${base}/api/health`)).json();
  assert.ok(health.affiliateClicksThisWeek >= 1);
});
