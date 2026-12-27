// M6 (revisao, rodada 2B), parte do #93: trocar a origem de uma oferta nunca
// monta rota dentro da mesma cidade. Caso relatado: oferta REC->SAO aceitava GRU
// e gerava a busca GRU1203SAO19031, com clique registrado.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { pacoteDoDia } from "../src/daily/dailyPick.js";
import { aviasalesComOrigem } from "../src/render/exitFlight.js";
import { renderOfferCard, renderOfferPage, renderTodayPage } from "../src/render/htmlRenderer.js";
import { upsert } from "../src/store/offersStore.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

const HOJE = "2026-12-26";
const LOGS = ["affiliate_clicks.jsonl", "clicks.jsonl", "events.jsonl"];

function oferta(origem, destino, extra = {}) {
  return {
    id: `${origem}-${destino}-m6`.toLowerCase(),
    origem,
    destino,
    cidade: destino,
    tipo: "Nacional",
    status: "publicada",
    moeda: "BRL",
    preco_centavos: 30000,
    ida: "2027-03-12",
    volta: "2027-03-19",
    aviasalesUrl: `https://www.aviasales.com/search/${origem}1203${destino}19031`,
    ...extra,
  };
}

// destino metropolitano -> aeroportos da propria cidade
const METROPOLES = { SAO: ["GRU", "CGH", "VCP"], RIO: ["GIG", "SDU"], BHZ: ["CNF", "PLU"], BUE: ["EZE", "AEP"] };
const PROPRIA_CIDADE = [["GRU", "SAO"], ["GIG", "RIO"], ["CNF", "BHZ"]];

async function servidor(t, { marker = "777" } = {}) {
  fixaRelogio(t, HOJE);
  const dir = mkdtempSync(path.join(os.tmpdir(), "aonde-m6-"));
  const novo = { AONDE_DATA_DIR: dir, TRAVELPAYOUTS_MARKER: marker, AONDE_INBOUND_RATE_LIMIT_DISABLED: "1" };
  const antes = Object.fromEntries(Object.keys(novo).map((k) => [k, process.env[k]]));
  Object.assign(process.env, novo);
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

function semCliques(dir) {
  for (const arquivo of LOGS) assert.equal(existsSync(path.join(dir, arquivo)), false, arquivo);
}

async function recusa(url, opcoes) {
  const res = await fetch(url, opcoes);
  const corpo = await res.text();
  assert.equal(res.status, 400, url);
  assert.match(JSON.parse(corpo).error, /cidades diferentes/);
  assert.doesNotMatch(corpo, /aviasales|tp\.media/);
}

function origensDoSeletor(html) {
  const select = /<select[^>]*data-origin-selector[^>]*>([\s\S]*?)<\/select>/.exec(html);
  assert.ok(select, "tem seletor de origem");
  return [...select[1].matchAll(/<option value="([A-Z]{3})"/g)].map((m) => m[1]);
}

test("M6: aviasalesComOrigem recusa GRU em REC->SAO e as outras metropoles", () => {
  for (const [destino, aeroportos] of Object.entries(METROPOLES)) {
    for (const aviasalesUrl of [oferta("REC", destino).aviasalesUrl, "nao e url", undefined]) {
      const o = oferta("REC", destino, { aviasalesUrl });
      for (const a of [...aeroportos, aeroportos[0].toLowerCase(), destino]) {
        assert.equal(aviasalesComOrigem(o, a), "", `${a}->${destino} (${aviasalesUrl})`);
      }
    }
  }
  // Destino so na URL (oferta diz GRU, busca diz SAO) ou so na oferta.
  assert.equal(aviasalesComOrigem({ aviasalesUrl: "https://www.aviasales.com/search/REC1203SAO19031" }, "GRU"), "");
  assert.equal(aviasalesComOrigem(oferta("REC", "GRU"), "CGH"), "");
  // Origem de outra cidade continua valendo.
  assert.equal(aviasalesComOrigem(oferta("REC", "SAO"), "GIG"), "https://www.aviasales.com/search/GIG1203SAO19031");
  assert.equal(aviasalesComOrigem(oferta("REC", "RIO"), "GRU"), "https://www.aviasales.com/search/GRU1203RIO19031");
});

test("M6: seletor do detalhe e de /hoje exclui os aeroportos da cidade de destino", () => {
  const pacote = pacoteDoDia("2026-08-23");
  const item = pacote.itens[0];
  for (const [destino, aeroportos] of Object.entries(METROPOLES)) {
    const o = oferta("REC", destino);
    const fonte = { ...item.oferta.__source, ...o };
    const hoje = renderTodayPage({ ...pacote, itens: [{ ...item, oferta: { ...item.oferta, ...o, __source: fonte } }] });
    for (const [tela, html] of [["detalhe", renderOfferPage(o, { hoje: HOJE })], ["hoje", hoje]]) {
      const lista = origensDoSeletor(html);
      assert.ok(lista.includes("REC") && lista.includes("BSB"), tela);
      assert.deepEqual(lista.filter((i) => aeroportos.includes(i) || i === destino), [], `${tela} REC->${destino}`);
    }
  }
});

test("M6: /saida e clique da API recusam origem na cidade do destino, sem contar clique", async (t) => {
  const { base, dir } = await servidor(t);
  for (const [destino, aeroportos] of Object.entries(METROPOLES)) {
    const o = oferta("REC", destino);
    upsert(o);
    upsert({ ...o, id: `${o.id}-fixa`, aviasalesUrl: undefined, affiliate_url: "https://tp.media/r?p=1" });
    for (const a of [...aeroportos, aeroportos[0].toLowerCase()]) {
      for (const id of [o.id, `${o.id}-fixa`]) {
        await recusa(`${base}/saida/${id}?origem=${a}`);
        await recusa(`${base}/saida/oferta/${id}?origem=${a}&utm_source=wa`);
        await recusa(`${base}/api/offers/${id}/click?origem=${a}`, { method: "POST" });
      }
    }
  }
  semCliques(dir);

  // A mesma oferta segue saindo pela origem dela e por outra cidade.
  for (const [q, esperado] of [["", "REC1203SAO19031"], ["?origem=GIG", "GIG1203SAO19031"], ["?origem=SAO", "REC1203SAO19031"]]) {
    const res = await fetch(`${base}/saida/rec-sao-m6${q}`);
    assert.equal(res.status, 200, q);
    assert.match(await res.text(), new RegExp(esperado), q);
  }
  assert.equal((await fetch(`${base}/api/offers/rec-sao-m6-fixa/click`, { method: "POST" })).status, 200);
  const rotas = readFileSync(path.join(dir, "affiliate_clicks.jsonl"), "utf-8").trim().split("\n").map((l) => JSON.parse(l).route);
  assert.deepEqual(rotas, ["REC-SAO", "GIG-SAO", "REC-SAO", "REC-SAO"]);
});

test("M6: sem marker, REC->SAO com GRU tambem e 400", async (t) => {
  const { base, dir } = await servidor(t, { marker: "" });
  upsert(oferta("REC", "SAO"));
  await recusa(`${base}/saida/rec-sao-m6?origem=GRU`);
  semCliques(dir);
});

test("M6: detalhe REC->SAO com ?origem=GRU mantem REC", async (t) => {
  const { base } = await servidor(t);
  upsert(oferta("REC", "SAO"));
  const res = await fetch(`${base}/ofertas/rec-sao-m6?origem=GRU`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal(origensDoSeletor(html).includes("GRU"), false);
  assert.match(html, /name="origem" value="REC" data-origin-value/);
  assert.doesNotMatch(html, /GRU1203SAO|\/saida\/[^"]*origem=GRU/);
});

test("M6: GRU->SAO, GIG->RIO e CNF->BHZ sao 400 em todas as saidas, sem contar clique", async (t) => {
  const { base, dir } = await servidor(t);
  for (const [origem, destino] of PROPRIA_CIDADE) {
    await recusa(`${base}/saida/voo?origem=${origem}&destino=${destino}`);
    const o = oferta(origem, destino, { affiliate_url: "https://tp.media/r?p=1" });
    upsert(o);
    await recusa(`${base}/saida/${o.id}`);
    await recusa(`${base}/saida/${o.id}?origem=${origem}`);
    await recusa(`${base}/api/offers/${o.id}/click`, { method: "POST" });
    // Nenhuma tela aponta para a saida que responde 400.
    for (const pagina of [renderOfferPage(o, { hoje: HOJE }), renderOfferCard(o)]) {
      const html = pagina.replace(/<script[\s\S]*?<\/script>/g, "");
      assert.doesNotMatch(html, new RegExp(`/saida/${o.id}`));
      assert.doesNotMatch(html, /data-origin-selector|data-oferta-cta="1"/);
    }
  }
  semCliques(dir);
});
