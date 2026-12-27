import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  searchCachedFares,
  searchLiveFares,
  typicalFareFallback,
  providerStatus,
} from "../src/flights/fareProviders.js";
import { setFetchImpl, resetFetchImpl } from "../src/http.js";
import { resetAmadeusState } from "../src/partners/amadeus.js";

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function withEnv(t, env, fetchImpl) {
  const snap = {};
  for (const key of Object.keys(env)) {
    snap[key] = process.env[key];
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-fare-"));
  const prevData = process.env.AONDE_DATA_DIR;
  process.env.AONDE_DATA_DIR = dir;
  resetAmadeusState();
  if (fetchImpl) setFetchImpl(fetchImpl);

  t.after(async () => {
    resetFetchImpl();
    resetAmadeusState();
    for (const [key, val] of Object.entries(snap)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    if (prevData === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = prevData;
    await rm(dir, { recursive: true, force: true });
  });
}

test("providerStatus: sem credenciais marca missing e canSearch false", async (t) => {
  await withEnv(t, {
    TRAVELPAYOUTS_TOKEN: undefined,
    TRAVELPAYOUTS_MARKER: undefined,
    AMADEUS_CLIENT_ID: undefined,
    AMADEUS_CLIENT_SECRET: undefined,
  });
  const s = providerStatus();
  assert.equal(s.travelpayouts.canSearch, false);
  assert.equal(s.amadeus.canSearch, false);
  assert.ok(s.travelpayouts.missing.includes("TRAVELPAYOUTS_TOKEN"));
  assert.ok(s.amadeus.missing.includes("AMADEUS_CLIENT_ID"));
});

test("searchCachedFares: sem token → ok:false, deals vazios (nao inventa)", async (t) => {
  await withEnv(t, { TRAVELPAYOUTS_TOKEN: undefined, TRAVELPAYOUTS_MARKER: "1" });
  const res = await searchCachedFares({ origin: "GRU", destination: "LIS" });
  assert.equal(res.ok, false);
  assert.equal(res.motivo, "sem-credencial");
  assert.deepEqual(res.deals, []);
  assert.match(res.error, /TRAVELPAYOUTS_TOKEN/);
});

test("searchCachedFares: entrada invalida → ok:false sem rede", async (t) => {
  await withEnv(t, { TRAVELPAYOUTS_TOKEN: "tok" }, async () => {
    throw new Error("nao deveria chamar fetch");
  });
  const res = await searchCachedFares({ origin: "GR", destination: "LIS" });
  assert.equal(res.ok, false);
  assert.equal(res.motivo, "entrada-invalida");
  assert.deepEqual(res.deals, []);
});

test("searchCachedFares: sucesso anexa staleness; falha do provedor nao inventa deals", async (t) => {
  let calls = 0;
  await withEnv(
    t,
    { TRAVELPAYOUTS_TOKEN: "tok", TRAVELPAYOUTS_MARKER: "555" },
    async (url) => {
      calls++;
      const u = String(url);
      if (u.includes("prices_for_dates")) {
        return jsonResponse({
          success: true,
          data: [
            {
              origin: "GRU",
              destination: "LIS",
              price: 1500,
              airline: "TP",
              departure_at: "2027-03-01T10:00:00",
              return_at: "2027-03-10T10:00:00",
              found_at: "2027-01-05T12:00:00Z",
              link: "/search/GRULIS",
            },
          ],
        });
      }
      throw new Error(`URL inesperada: ${u}`);
    }
  );

  const ok = await searchCachedFares({ origin: "gru", destination: "lis" });
  assert.equal(ok.ok, true);
  assert.equal(ok.provider, "travelpayouts");
  assert.equal(ok.deals.length, 1);
  assert.equal(ok.deals[0].fonte_preco, "Travelpayouts");
  assert.equal(ok.deals[0].fonte_preco_em, "2027-01-05");
  assert.ok(ok.deals[0].visto_em);
  assert.equal(calls, 1);

  // Segunda chamada: provedor fora — deals vazios.
  setFetchImpl(async () => jsonResponse({ success: false, error: "boom" }, 500));
  const fail = await searchCachedFares({ origin: "GRU", destination: "LIS" });
  assert.equal(fail.ok, false);
  assert.deepEqual(fail.deals, []);
});

test("searchLiveFares: sem Amadeus → sem-credencial, voos []", async (t) => {
  await withEnv(t, { AMADEUS_CLIENT_ID: undefined, AMADEUS_CLIENT_SECRET: undefined });
  const res = await searchLiveFares({
    origin: "GRU",
    destination: "MCO",
    departureDate: "2027-02-10",
    returnDate: "2027-02-17",
  });
  assert.equal(res.ok, false);
  assert.equal(res.motivo, "sem-credencial");
  assert.deepEqual(res.voos, []);
});

test("typicalFareFallback: falha Amadeus → ok:false sem mediana inventada", async (t) => {
  await withEnv(
    t,
    { AMADEUS_CLIENT_ID: "id", AMADEUS_CLIENT_SECRET: "sec" },
    async (url) => {
      const u = String(url);
      if (u.includes("/oauth2/token")) {
        return jsonResponse({ access_token: "t", expires_in: 1800, token_type: "Bearer" });
      }
      if (u.includes("itinerary-price-metrics")) {
        return jsonResponse({ errors: [{ detail: "nope" }] }, 500);
      }
      throw new Error(u);
    }
  );
  const res = await typicalFareFallback({
    origin: "GRU",
    destination: "LIS",
    departureDate: "2027-03-01",
  });
  assert.equal(res.ok, false);
  assert.equal(res.mediaCentavos, null);
});
