import test from "node:test";
import assert from "node:assert/strict";

import { feedCurado, filtrarOfertasReais } from "../src/offers/emptyFeed.js";

test("feedCurado: com ofertas ativas nao inventa e nao marca empty", () => {
  const feed = feedCurado(
    [],
    [
      {
        id: "gru-lis",
        origem: "GRU",
        destino: "LIS",
        preco: "R$ 1.847",
        datas: "12–24 out",
        ida: "2027-10-12",
        publicadoEm: "2027-07-01T00:00:00Z",
      },
    ],
    "2027-08-01"
  );
  assert.equal(feed.empty, false);
  assert.equal(feed.items.length, 1);
  assert.equal(feed.reason, null);
  assert.equal(feed.items[0].preco, "R$ 1.847");
});

test("feedCurado: apos janela encerrada → items vazios, sem preco inventado", () => {
  const feed = feedCurado(
    [],
    [
      {
        id: "gru-mco",
        origem: "GRU",
        destino: "MCO",
        preco: "R$ 2.560",
        datas: "10–24 jan",
        ida: "2027-01-10",
        publicadoEm: "2026-07-25T00:00:00Z",
      },
    ],
    "2027-01-11"
  );
  assert.equal(feed.empty, true);
  assert.equal(feed.reason, "janela-encerrada");
  assert.deepEqual(feed.items, []);
  assert.ok(feed.activeCount === 0);
  assert.ok(feed.cta.alertas === "/alertas");
  assert.ok(feed.cta.rotas === "/voos");
  assert.ok(feed.cta.destinos === "/destinos");
  assert.match(feed.message, /encerraram|válidas/i);
});

test("feedCurado: sem publicacoes → sem-publicadas, items []", () => {
  const feed = feedCurado([], [], "2027-03-01");
  assert.equal(feed.empty, true);
  assert.equal(feed.reason, "sem-publicadas");
  assert.deepEqual(feed.items, []);
});

test("filtrarOfertasReais remove fabricados sem preco/rota", () => {
  const limpos = filtrarOfertasReais([
    { id: "ok", origem: "GRU", destino: "LIS", preco_centavos: 10000 },
    { id: "sem-preco", origem: "GRU", destino: "LIS" },
    { id: "sem-rota", preco: "R$ 10" },
    null,
    { preco_centavos: 1 },
  ]);
  assert.equal(limpos.length, 1);
  assert.equal(limpos[0].id, "ok");
});
