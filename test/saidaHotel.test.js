// Saida rastreada de hospedagem: GET /saida/hotel registra o clique de
// afiliado (parceiro "hotellook") e mostra a interstitial. Nenhum link do site
// vai direto ao Hotellook, e nada da querystring vira URL de redirecionamento.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import {
  buildHotellookSearchUrl,
  normalizarDestinoHotel,
  hrefSaidaHotel,
  alvoHotel,
} from "../src/render/exitHotel.js";
import { renderGuidePage } from "../src/render/htmlRenderer.js";
import { GUIDES } from "../src/render/aondeContent.js";
import { parceiroDoUrl } from "../src/analytics/affiliateClicks.js";

async function withServer(t, { marker } = {}) {
  const originalDir = process.env.AONDE_DATA_DIR;
  const originalMarker = process.env.TRAVELPAYOUTS_MARKER;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-saida-hotel-"));
  process.env.AONDE_DATA_DIR = dir;
  if (marker) process.env.TRAVELPAYOUTS_MARKER = marker;
  else delete process.env.TRAVELPAYOUTS_MARKER;
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    if (originalDir === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = originalDir;
    if (originalMarker === undefined) delete process.env.TRAVELPAYOUTS_MARKER;
    else process.env.TRAVELPAYOUTS_MARKER = originalMarker;
    await rm(dir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

async function linhasCliques(dir) {
  const arq = path.join(dir, "affiliate_clicks.jsonl");
  if (!existsSync(arq)) return [];
  return (await readFile(arq, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

function ctaParceiro(html) {
  const m = html.match(/<a class="btn btn-green exit-cta" href="([^"]+)"([^>]*)>/);
  assert.ok(m, "interstitial tem o botao do parceiro");
  return { href: m[1].replace(/&amp;/g, "&"), attrs: m[2] };
}

test("buildHotellookSearchUrl: mesmo formato do link antigo, com marker opcional", (t) => {
  const original = process.env.TRAVELPAYOUTS_MARKER;
  t.after(() => {
    if (original === undefined) delete process.env.TRAVELPAYOUTS_MARKER;
    else process.env.TRAVELPAYOUTS_MARKER = original;
  });
  delete process.env.TRAVELPAYOUTS_MARKER;
  assert.equal(buildHotellookSearchUrl(""), "https://search.hotellook.com/");
  assert.equal(
    buildHotellookSearchUrl("Foz do Iguaçu"),
    "https://search.hotellook.com/?destination=Foz%20do%20Igua%C3%A7u"
  );
  process.env.TRAVELPAYOUTS_MARKER = "12345";
  assert.equal(buildHotellookSearchUrl(""), "https://search.hotellook.com/?marker=12345");
  assert.equal(buildHotellookSearchUrl("Recife"), "https://search.hotellook.com/?destination=Recife&marker=12345");
  assert.equal(parceiroDoUrl("https://search.hotellook.com/?destination=Recife"), "hotellook");
  assert.equal(alvoHotel("Foz do Iguaçu"), "hotel:foz-do-iguacu");
  assert.equal(alvoHotel(""), "hotel");
  assert.equal(hrefSaidaHotel("Recife", "/voos/gru-rec"), "/saida/hotel?destino=Recife&pagina=%2Fvoos%2Fgru-rec");
  assert.equal(hrefSaidaHotel("", "https://evil.com"), "/saida/hotel");
});

const MALICIOSOS = [
  "https://evil.com",
  "//evil.com",
  "javascript:alert(1)",
  "evil.com",
  "www.evil.com",
  "Recife\r\nLocation: https://evil.com",
  "\u0000Recife<script>",
  "data:text/html,<b>x</b>",
  "a".repeat(81),
  "Rio ".repeat(500),
];

test("normalizarDestinoHotel rejeita URL/esquema/controle/tamanho e aceita cidade", () => {
  for (const ruim of MALICIOSOS) assert.equal(normalizarDestinoHotel(ruim), "", JSON.stringify(ruim));
  assert.equal(normalizarDestinoHotel("  São   Paulo "), "São Paulo");
  assert.equal(normalizarDestinoHotel("Recife\u0007"), "Recife");
});

test("GET /saida/hotel registra clique hotellook com pagina e mostra interstitial honesta", async (t) => {
  const { base, dir } = await withServer(t, { marker: "777" });
  const res = await fetch(`${base}/saida/hotel?destino=Salvador&pagina=/destinos/salvador`, { redirect: "manual" });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("x-robots-tag") || "", /noindex/);
  const html = await res.text();
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  const cta = ctaParceiro(html);
  assert.equal(cta.href, "https://search.hotellook.com/?destination=Salvador&marker=777");
  assert.match(cta.attrs, /rel="noopener sponsored nofollow"/);
  const card = html.slice(html.indexOf('class="wrap exit"'), html.indexOf("</main>"));
  assert.match(card, /Você está indo para Hotellook/);
  assert.match(card, /Salvador/);
  assert.doesNotMatch(card, /passagem|\bvoo\b|R\$/i, "copy de hotel, sem preco nem termo de voo");

  const linhas = await linhasCliques(dir);
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].partner, "hotellook");
  assert.equal(linhas[0].page, "/destinos/salvador");
  assert.equal(linhas[0].alvo, "hotel:salvador");
  assert.equal(linhas[0].route, "");
  const legado = await readFile(path.join(dir, "clicks.jsonl"), "utf8");
  assert.match(legado, /"id":"hotel:salvador"/);

  const met = await (await fetch(`${base}/api/metricas/cliques`)).json();
  assert.equal(met.porParceiro.hotellook, 1);
  assert.equal(met.porPagina["/destinos/salvador"], 1);
});

test("HEAD /saida/hotel nao registra clique", async (t) => {
  const { base, dir } = await withServer(t);
  const res = await fetch(`${base}/saida/hotel?destino=Recife&pagina=/voos/gru-rec`, { method: "HEAD" });
  assert.equal(res.status, 200);
  assert.equal((await linhasCliques(dir)).length, 0);
  assert.equal(existsSync(path.join(dir, "clicks.jsonl")), false);
});

test("destino malicioso nunca gera saida para fora de search.hotellook.com", async (t) => {
  const { base, dir } = await withServer(t);
  for (const ruim of MALICIOSOS) {
    const res = await fetch(`${base}/saida/hotel?destino=${encodeURIComponent(ruim)}&pagina=${encodeURIComponent("//evil.com")}`, {
      redirect: "manual",
    });
    assert.ok(res.status < 300 || res.status >= 400, `sem redirect HTTP para ${JSON.stringify(ruim)}`);
    assert.equal(res.headers.get("location"), null);
    if (res.status !== 200) continue;
    const html = await res.text();
    const cta = ctaParceiro(html);
    const u = new URL(cta.href);
    assert.equal(u.protocol, "https:");
    assert.equal(u.hostname, "search.hotellook.com");
    assert.equal(cta.href, "https://search.hotellook.com/", `cai na busca generica: ${JSON.stringify(ruim)}`);
    assert.doesNotMatch(html, /evil\.com/);
  }
  // Cliques continuam contando (busca generica), sem pagina forjada.
  const linhas = await linhasCliques(dir);
  assert.equal(linhas.length, MALICIOSOS.length);
  for (const l of linhas) {
    assert.equal(l.partner, "hotellook");
    assert.equal(l.alvo, "hotel");
    assert.equal(l.page, "");
  }
});

test("clique de hotel nao grava IP, User-Agent nem e-mail", async (t) => {
  const { base, dir } = await withServer(t);
  await fetch(`${base}/saida/hotel?destino=Natal`, {
    headers: {
      "User-Agent": "AgenteSecreto/9.9",
      "X-Forwarded-For": "203.0.113.77",
      Referer: `${base}/destinos/natal?email=pessoa@exemplo.com`,
    },
  });
  const bruto = await readFile(path.join(dir, "affiliate_clicks.jsonl"), "utf8");
  assert.doesNotMatch(bruto, /AgenteSecreto|203\.0\.113|127\.0\.0\.1|@|email|userAgent|ip"/i);
  const [linha] = bruto.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(Object.keys(linha).sort(), ["alvo", "kind", "page", "partner", "route", "ts"]);
  assert.equal(linha.page, "/destinos/natal", "Referer vira so o path, sem querystring");
  const legado = await readFile(path.join(dir, "clicks.jsonl"), "utf8");
  assert.doesNotMatch(legado, /AgenteSecreto|203\.0\.113|@/);
});

test("nenhum link do site vai direto ao Hotellook; Hotéis passa por /saida/hotel", async (t) => {
  const { base } = await withServer(t);
  const paginas = [
    "/",
    "/ofertas",
    "/resultados",
    "/resultados?origem=GRU&destino=REC&ida=2027-08-12&volta=2027-08-19",
    "/destinos",
    "/destinos/salvador",
    "/voos",
    "/voos/gru-mco",
    "/guias",
    "/guias/salvador",
    "/ajuda",
  ];
  for (const p of paginas) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, p);
    const html = await res.text();
    assert.doesNotMatch(html, /href="https?:\/\/[^"]*hotellook\.com/, `link direto ao Hotellook em ${p}`);
    const hoteis = html.match(/<a href="([^"]+)"[^>]*>Hotéis( <span|<\/a>)/g) || [];
    assert.ok(hoteis.length >= 2, `menu e rodape com Hotéis em ${p}`);
    for (const a of hoteis) assert.match(a, /href="\/saida\/hotel(\?pagina=[^"]*)?"/, `${p}: ${a}`);
  }
  const voo = await (await fetch(`${base}/voos/gru-mco`)).text();
  assert.match(voo, /<a href="\/saida\/hotel\?pagina=%2Fvoos%2Fgru-mco" rel="nofollow"[^>]*>Hotéis/);
});

test("todo roteiro manda 'Onde ficar' para /saida/hotel com destino e pagina", () => {
  for (const id of Object.keys(GUIDES)) {
    const html = renderGuidePage(id);
    if (!html || !html.includes('id="onde-ficar"')) continue;
    const onde = html.slice(html.indexOf('id="onde-ficar"'), html.indexOf("</section>", html.indexOf('id="onde-ficar"')));
    assert.match(
      onde,
      new RegExp(`href="/saida/hotel\\?destino=[^"&]+&amp;pagina=%2Fguias%2F${id}"`),
      `roteiro ${id}`
    );
  }
});

test("/destinos/:id e /voos/:rota tem CTA de hospedagem secundario ao de voo", async (t) => {
  const { base } = await withServer(t);
  const casos = [
    ["/destinos/foz-do-iguacu", "Foz do Iguaçu", "Foz%20do%20Igua%C3%A7u"],
    ["/voos/gru-mco", "Orlando", "Orlando"],
  ];
  for (const [p, cidade, cod] of casos) {
    const html = await (await fetch(base + p)).text();
    const href = `/saida/hotel?destino=${cod}&amp;pagina=${encodeURIComponent(p)}`;
    const cta = `<a class="btn btn-ghost rota-cta-hotel" href="${href}" rel="nofollow">Ver hospedagem em ${cidade} →</a>`;
    assert.ok(html.includes(cta), `${p} tem o CTA de hospedagem`);
    const voo = html.indexOf("rota-cta-principal");
    assert.ok(voo > -1 && voo < html.indexOf("rota-cta-hotel"), `${p}: CTA de voo continua primeiro`);
    const ctas = html.slice(html.indexOf('class="rota-ctas"'), html.indexOf("</p>", html.indexOf('class="rota-ctas"')));
    assert.doesNotMatch(ctas.slice(ctas.indexOf("rota-cta-hotel")), /R\$/);
  }
});

test("robos e prefetch nao contam clique de hotel (menu em toda pagina)", async (t) => {
  const { base, dir } = await withServer(t);
  const automaticos = [
    { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
    { "User-Agent": "Mozilla/5.0 (compatible; AhrefsBot/7.0)" },
    { "User-Agent": "facebookexternalhit/1.1" },
    { "User-Agent": "Mozilla/5.0 Chrome/120", "Sec-Purpose": "prefetch" },
    { "User-Agent": "Mozilla/5.0 Firefox/120", Purpose: "prefetch" },
  ];
  for (const headers of automaticos) {
    const res = await fetch(`${base}/saida/hotel?destino=Recife&pagina=/voos/gru-rec`, { headers });
    assert.equal(res.status, 200, "pagina continua servida");
  }
  assert.equal((await linhasCliques(dir)).length, 0, "nenhum clique gravado para robo/prefetch");
  await fetch(`${base}/saida/hotel?destino=Recife&pagina=/voos/gru-rec`, {
    headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1" },
  });
  assert.equal((await linhasCliques(dir)).length, 1, "pessoa real conta");
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  assert.match(robots, /Disallow: \/saida\//);
});
