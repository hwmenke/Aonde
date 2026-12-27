// Protecao de open-redirect em /saida/* e no helper isSafeRedirectUrl.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { isSafeRedirectUrl, isSafeInternalPath } from "../src/security/redirect.js";
import { createServer } from "../src/server.js";
import { upsert } from "../src/store/offersStore.js";

test("isSafeRedirectUrl: aceita https de parceiro; rejeita javascript/data/credenciais", () => {
  assert.equal(isSafeRedirectUrl("https://tp.media/r?marker=1"), true);
  assert.equal(isSafeRedirectUrl("https://www.aviasales.com/search/GRULIS"), true);
  assert.equal(isSafeRedirectUrl("http://example.com/ok"), true);

  assert.equal(isSafeRedirectUrl("javascript:alert(1)"), false);
  assert.equal(isSafeRedirectUrl("JAVASCRIPT:alert(1)"), false);
  assert.equal(isSafeRedirectUrl("data:text/html,hi"), false);
  assert.equal(isSafeRedirectUrl("vbscript:msgbox(1)"), false);
  assert.equal(isSafeRedirectUrl("file:///etc/passwd"), false);
  assert.equal(isSafeRedirectUrl("https://user:pass@evil.com/"), false);
  assert.equal(isSafeRedirectUrl(""), false);
  assert.equal(isSafeRedirectUrl(null), false);
  assert.equal(isSafeRedirectUrl("/relative/path"), false);
});

test("isSafeRedirectUrl: AONDE_AFFILIATE_HOSTS=default aplica allowlist", () => {
  const prev = process.env.AONDE_AFFILIATE_HOSTS;
  process.env.AONDE_AFFILIATE_HOSTS = "default";
  try {
    assert.equal(isSafeRedirectUrl("https://tp.media/r?m=1"), true);
    assert.equal(isSafeRedirectUrl("https://www.aviasales.com/x"), true);
    assert.equal(isSafeRedirectUrl("https://evil.example/phish"), false);
  } finally {
    if (prev === undefined) delete process.env.AONDE_AFFILIATE_HOSTS;
    else process.env.AONDE_AFFILIATE_HOSTS = prev;
  }
});

test("isSafeInternalPath: so paths relativos seguros (pagina=)", () => {
  assert.equal(isSafeInternalPath("/voos/gru-mco"), true);
  assert.equal(isSafeInternalPath("/ofertas?origem=GRU"), true);
  assert.equal(isSafeInternalPath("//evil.com"), false);
  assert.equal(isSafeInternalPath("https://evil.com"), false);
  assert.equal(isSafeInternalPath("/\\evil"), false);
  assert.equal(isSafeInternalPath("/path@evil"), false);
  assert.equal(isSafeInternalPath("voos/gru-mco"), false);
});

async function withServer(t) {
  const originalDataDir = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-openredir-"));
  process.env.AONDE_DATA_DIR = dir;
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    if (originalDataDir === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = originalDataDir;
    await rm(dir, { recursive: true, force: true });
  });
  return baseUrl;
}

test("GET /saida/:id rejeita javascript: (409)", async (t) => {
  const baseUrl = await withServer(t);
  upsert({
    id: "open-js",
    origem: "GRU",
    destino: "LIS",
    preco_centavos: 100000,
    affiliate_url: "javascript:alert(1)",
    status: "publicada",
  });
  const res = await fetch(`${baseUrl}/saida/open-js`);
  assert.equal(res.status, 409);
});

test("GET /saida/:id rejeita https com userinfo (409)", async (t) => {
  const baseUrl = await withServer(t);
  upsert({
    id: "open-userinfo",
    origem: "GRU",
    destino: "LIS",
    preco_centavos: 100000,
    affiliate_url: "https://attacker:secret@evil.example/steal",
    status: "publicada",
  });
  const res = await fetch(`${baseUrl}/saida/open-userinfo`);
  assert.equal(res.status, 409);
});

test("POST /api/offers/:id/click rejeita data: e aceita tp.media", async (t) => {
  const baseUrl = await withServer(t);
  upsert({
    id: "click-data",
    origem: "GRU",
    destino: "LIS",
    preco_centavos: 100000,
    affiliate_url: "data:text/html,hi",
    status: "publicada",
  });
  const bad = await fetch(`${baseUrl}/api/offers/click-data/click`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(bad.status, 409);

  upsert({
    id: "click-ok",
    origem: "GRU",
    destino: "LIS",
    preco_centavos: 100000,
    affiliate_url: "https://tp.media/r?marker=1",
    status: "publicada",
  });
  const ok = await fetch(`${baseUrl}/api/offers/click-ok/click`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.redirect, "https://tp.media/r?marker=1");
});

test("GET /saida/:id com allowlist default rejeita host fora da lista", async (t) => {
  const prev = process.env.AONDE_AFFILIATE_HOSTS;
  process.env.AONDE_AFFILIATE_HOSTS = "default";
  t.after(() => {
    if (prev === undefined) delete process.env.AONDE_AFFILIATE_HOSTS;
    else process.env.AONDE_AFFILIATE_HOSTS = prev;
  });

  const baseUrl = await withServer(t);
  upsert({
    id: "open-host",
    origem: "GRU",
    destino: "LIS",
    preco_centavos: 100000,
    affiliate_url: "https://phishing.example/steal",
    status: "publicada",
  });
  const res = await fetch(`${baseUrl}/saida/open-host`);
  assert.equal(res.status, 409);
});

test("respostas incluem headers de seguranca reforcados", async (t) => {
  const baseUrl = await withServer(t);
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.ok(res.headers.get("content-security-policy"));
  assert.match(res.headers.get("content-security-policy") || "", /form-action 'self'/);
  assert.equal(res.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=(), payment=()");
  assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin");
});
