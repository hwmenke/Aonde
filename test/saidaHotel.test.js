// Saida rastreada de hospedagem: GET /saida/hotel registra o clique de
// afiliado (parceiro "hotellook") e mostra a interstitial. Nenhum link do site
// vai direto ao Hotellook, e nada da querystring vira URL de redirecionamento.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, mkdir, writeFile, chmod } from "node:fs/promises";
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
import { parceiroDoUrl, paginaDoPedido, paginaPublica } from "../src/analytics/affiliateClicks.js";
import { upsert } from "../src/store/offersStore.js";
import { isSafeRedirectUrl } from "../src/security/redirect.js";
import { hrefSaidaOferta } from "../src/render/saidaOferta.js";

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
  assert.equal(alvoHotel(""), "hotel:geral");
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
    assert.equal(l.alvo, "hotel:geral");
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

// ---------------------------------------------------------------------------
// Regressoes da revisao do PR #92
// ---------------------------------------------------------------------------

function comEnv(t, nome, valor) {
  const original = process.env[nome];
  process.env[nome] = valor;
  t.after(() => {
    if (original === undefined) delete process.env[nome];
    else process.env[nome] = original;
  });
}

async function linhasEventos(dir) {
  const arq = path.join(dir, "events.jsonl");
  if (!existsSync(arq)) return [];
  return (await readFile(arq, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

test("AONDE_AFFILIATE_HOSTS=default aceita search.hotellook.com (menu e CTA de cidade)", async (t) => {
  comEnv(t, "AONDE_AFFILIATE_HOSTS", "default");
  assert.equal(isSafeRedirectUrl("https://search.hotellook.com/?destination=Orlando"), true);
  assert.equal(isSafeRedirectUrl("https://hotellook.com.evil.com/"), false);
  const { base, dir } = await withServer(t);
  for (const p of ["/saida/hotel", "/saida/hotel?destino=Orlando"]) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 200, p);
    assert.match(ctaParceiro(await res.text()).href, /^https:\/\/search\.hotellook\.com\//);
  }
  const linhas = await linhasCliques(dir);
  assert.deepEqual(
    linhas.map((l) => [l.partner, l.alvo]),
    [
      ["hotellook", "hotel:geral"],
      ["hotellook", "hotel:orlando"],
    ]
  );
});

test("oferta publicada com id 'hotel' sai pelo Aviasales, nao pelo Hotellook", async (t) => {
  const { base, dir } = await withServer(t);
  const aviasales = "https://tp.media/r?marker=teste&p=4114&u=https%3A%2F%2Fwww.aviasales.com%2Fsearch%2FGRU1209MCO19091";
  upsert({
    id: "hotel",
    origem: "GRU",
    destino: "MCO",
    cidade: "Orlando",
    preco_centavos: 250000,
    affiliate_url: aviasales,
    status: "publicada",
  });
  assert.equal(hrefSaidaOferta("hotel"), "/saida/oferta/hotel");
  assert.equal(hrefSaidaOferta("voo"), "/saida/oferta/voo");
  assert.equal(hrefSaidaOferta("gru-eze"), "/saida/gru-eze");

  const pagina = await (await fetch(`${base}/ofertas/hotel`)).text();
  const compra = pagina.match(/det-buy-cta" href="([^"]+)"/);
  assert.ok(compra, "pagina da oferta tem CTA de compra");
  assert.equal(compra[1], "/saida/oferta/hotel?pagina=%2Fofertas%2Fhotel");
  assert.match(pagina, /class="det-barra"[\s\S]*href="\/saida\/oferta\/hotel\?pagina=%2Fofertas%2Fhotel"/, "barra fixa tambem");

  const res = await fetch(`${base}${compra[1]}`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes(aviasales.replace(/&/g, "&amp;")), "CTA vai ao Aviasales");
  assert.doesNotMatch(html, /search\.hotellook\.com/);
  let linhas = await linhasCliques(dir);
  assert.deepEqual(linhas.map((l) => [l.partner, l.alvo, l.page]), [["aviasales", "hotel", "/ofertas/hotel"]]);

  // As saidas de hospedagem continuam no Hotellook mesmo com a oferta "hotel"
  // (inclusive o "Hotéis" do menu da propria /ofertas/hotel).
  for (const p of ["/saida/hotel", "/saida/hotel?destino=Orlando&pagina=/voos/gru-mco", "/saida/hotel?pagina=%2Fofertas%2Fhotel"]) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 200, p);
    assert.match(ctaParceiro(await res.text()).href, /^https:\/\/search\.hotellook\.com\//, p);
  }
  linhas = await linhasCliques(dir);
  assert.deepEqual(linhas.slice(1).map((l) => [l.partner, l.alvo, l.page]), [
    ["hotellook", "hotel:geral", ""],
    ["hotellook", "hotel:orlando", "/voos/gru-mco"],
    ["hotellook", "hotel:geral", "/ofertas/hotel"],
  ]);
});

test("disco sem escrita (EISDIR/EACCES) nao derruba /saida/hotel nem /saida/voo", async (t) => {
  const { base, dir } = await withServer(t);
  const avisos = [];
  const warn = console.warn;
  console.warn = (...a) => avisos.push(a.join(" "));
  t.after(() => {
    console.warn = warn;
  });
  // Diretorio no lugar do arquivo: falha de escrita mesmo rodando como root.
  await mkdir(path.join(dir, "clicks.jsonl"));
  await mkdir(path.join(dir, "affiliate_clicks.jsonl"));
  for (const p of ["/saida/hotel?destino=Recife", "/saida/voo?origem=GRU&destino=REC"]) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 200, p);
    assert.match(await res.text(), /exit-cta/, `${p}: interstitial servida`);
  }
  assert.ok(avisos.some((a) => /clicks\.jsonl indisponivel/.test(a)), "aviso no stderr");
});

test("arquivos de clique somente leitura (0444) nao derrubam a saida", async (t) => {
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    t.skip("root ignora permissao de arquivo");
    return;
  }
  const { base, dir } = await withServer(t);
  const warn = console.warn;
  console.warn = () => {};
  t.after(() => {
    console.warn = warn;
  });
  for (const nome of ["clicks.jsonl", "affiliate_clicks.jsonl"]) {
    await writeFile(path.join(dir, nome), "");
    await chmod(path.join(dir, nome), 0o444);
  }
  for (const p of ["/saida/hotel", "/saida/voo?origem=GRU&destino=MCO"]) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 200, p);
  }
});

test("GoogleOther e Purpose: prefetch nao contam clique nem evento de saida", async (t) => {
  const { base, dir } = await withServer(t);
  const automaticos = [
    { "User-Agent": "GoogleOther" },
    { "User-Agent": "GoogleOther-Image/1.0" },
    { "User-Agent": "Mozilla/5.0 Chrome/120", "Sec-Purpose": "preview", Purpose: "prefetch" },
    { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
    { "User-Agent": "Mozilla/5.0 Chrome/120", "Sec-Purpose": "prefetch" },
  ];
  for (const headers of automaticos) {
    for (const p of ["/saida/hotel?destino=Recife", "/saida/voo?origem=GRU&destino=REC"]) {
      const res = await fetch(`${base}${p}`, { headers });
      assert.equal(res.status, 200, `${p} ${JSON.stringify(headers)}`);
    }
  }
  assert.equal((await linhasCliques(dir)).length, 0, "nenhum clique de afiliado");
  assert.equal(existsSync(path.join(dir, "clicks.jsonl")), false, "nenhum clique legado");
  assert.equal((await linhasEventos(dir)).filter((e) => e.tipo === "saida").length, 0, "nenhum evento saida");

  // Destino proprio: o dedup de 30 s de events.js e por processo.
  await fetch(`${base}/saida/hotel?destino=Maceió`, { headers: { "User-Agent": "Mozilla/5.0 Firefox/120" } });
  assert.equal((await linhasCliques(dir)).length, 1, "pessoa real conta");
  assert.equal((await linhasEventos(dir)).filter((e) => e.tipo === "saida").length, 1, "evento da pessoa real");
});

test("Referer de path desconhecido (404) nao vaza em affiliate_clicks nem porPagina", async (t) => {
  const { base, dir } = await withServer(t);
  const notFound = await fetch(`${base}/clients/CPF-12345678909`);
  assert.equal(notFound.status, 404);
  await notFound.text();
  const vazamentos = [
    { headers: { Referer: `${base}/clients/CPF-12345678909` }, p: "/saida/hotel" },
    { headers: {}, p: "/saida/hotel?pagina=/clients/CPF-12345678909" },
    { headers: { Referer: `${base}/ofertas/cpf-12345678909` }, p: "/saida/hotel" },
  ];
  for (const { headers, p } of vazamentos) {
    const res = await fetch(`${base}${p}`, { headers });
    assert.equal(res.status, 200, p);
  }
  await fetch(`${base}/saida/hotel`, { headers: { Referer: `${base}/destinos/orlando` } });

  const linhas = await linhasCliques(dir);
  assert.deepEqual(linhas.map((l) => l.page), ["", "", "", "/destinos/orlando"]);
  const bruto = await readFile(path.join(dir, "affiliate_clicks.jsonl"), "utf8");
  assert.doesNotMatch(bruto, /clients|12345678909/i);
  const met = await (await fetch(`${base}/api/metricas/cliques`)).json();
  assert.doesNotMatch(JSON.stringify(met.porPagina), /clients|12345678909/i);
  assert.equal(met.porPagina["/destinos/orlando"], 1);
  assert.equal(met.porPagina["(sem página)"], 3);

  assert.equal(paginaPublica("/"), true);
  assert.equal(paginaPublica("/voos/gru-mco"), true);
  assert.equal(paginaPublica("/clients/CPF-12345678909"), false);
  assert.equal(paginaPublica("/admin"), false);
  assert.equal(
    paginaDoPedido({ headers: { host: "aonde.example", referer: "https://aonde.example/guias/salvador/" } }, { searchParams: new URLSearchParams("pagina=/x/y") }),
    "/guias/salvador"
  );
});
