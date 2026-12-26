// SEO: todo bloco JSON-LD das paginas-chave (home, indices, rotas, destinos,
// guia) e valido, sem preco/avaliacao inventados, sem @type duplicado na mesma
// pagina e com escape seguro dentro do <script>. Tambem cobre a faixa de
// compartilhamento (WhatsApp + copiar link) e o CTA de hospedagem de GRU-CJC
// (aeroporto em Calama, hospedagem em San Pedro de Atacama).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  renderHomePage,
  renderRotasIndexPage,
  renderDestinosIndexPage,
  renderRotaPage,
  renderDestinoPage,
  renderGuidePage,
} from "../src/render/htmlRenderer.js";
import { GUIDES } from "../src/render/aondeContent.js";
import { ROTAS_EVERGREEN, listarRotas } from "../src/render/rotasEvergreen.js";
import { listarDestinos } from "../src/render/destinosEvergreen.js";
import { SITE_URL, serializeJsonLd } from "../src/render/structuredData.js";
import { hrefSaidaHotel } from "../src/render/exitHotel.js";
import { createServer } from "../src/server.js";

const LD_RE = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;

function rawJsonLd(html) {
  return [...html.matchAll(LD_RE)].map((m) => m[1]);
}

function jsonLd(html) {
  return rawJsonLd(html).map((raw) => JSON.parse(raw));
}

// Procura recursivamente qualquer chave proibida (preco/avaliacao/SearchAction).
function chavesProibidas(obj, achadas = []) {
  if (Array.isArray(obj)) {
    for (const v of obj) chavesProibidas(v, achadas);
  } else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (["price", "lowPrice", "highPrice", "aggregateRating", "ratingValue", "reviewCount", "review", "potentialAction"].includes(k)) {
        achadas.push(k);
      }
      if (k === "@type" && ["AggregateRating", "Review", "Offer", "AggregateOffer", "SearchAction", "Product"].includes(v)) {
        achadas.push(v);
      }
      chavesProibidas(v, achadas);
    }
  }
  return achadas;
}

const PAGINAS = {
  "/": () => renderHomePage(),
  "/voos": () => renderRotasIndexPage(),
  "/destinos": () => renderDestinosIndexPage(),
  "/voos/gru-mco": () => renderRotaPage("gru-mco"),
  "/voos/gru-cjc": () => renderRotaPage("gru-cjc"),
  "/destinos/orlando": () => renderDestinoPage("orlando"),
  "/destinos/santiago": () => renderDestinoPage("santiago"),
  "/guias/atacama": () => renderGuidePage("atacama"),
};

const TIPOS_ESPERADOS = {
  "/": ["Organization", "WebSite"],
  "/voos": ["CollectionPage", "BreadcrumbList"],
  "/destinos": ["CollectionPage", "BreadcrumbList"],
  "/voos/gru-mco": ["BreadcrumbList", "WebPage", "FAQPage"],
  "/voos/gru-cjc": ["BreadcrumbList", "WebPage", "FAQPage"],
  "/destinos/orlando": ["BreadcrumbList", "WebPage", "TouristDestination", "FAQPage"],
  "/destinos/santiago": ["BreadcrumbList", "WebPage", "TouristDestination", "FAQPage"],
  "/guias/atacama": ["TouristTrip", "TouristDestination", "FAQPage", "BreadcrumbList"],
};

for (const [rota, render] of Object.entries(PAGINAS)) {
  test(`JSON-LD de ${rota}: parseavel, schema.org, sem preco/avaliacao e sem @type duplicado`, () => {
    const html = render();
    assert.ok(html, `${rota} renderiza`);
    const objs = jsonLd(html);
    assert.ok(objs.length > 0, `${rota} tem JSON-LD`);
    const tipos = [];
    for (const o of objs) {
      assert.equal(o["@context"], "https://schema.org", `${rota}: @context`);
      assert.equal(typeof o["@type"], "string", `${rota}: @type`);
      assert.ok(o["@type"].length > 0);
      tipos.push(o["@type"]);
      assert.deepEqual(chavesProibidas(o), [], `${rota}: ${o["@type"]} sem preco/avaliacao/SearchAction`);
    }
    assert.equal(new Set(tipos).size, tipos.length, `${rota}: @type repetido (${tipos.join(", ")})`);
    assert.deepEqual([...tipos].sort(), [...TIPOS_ESPERADOS[rota]].sort(), `${rota}: tipos emitidos`);
    for (const raw of rawJsonLd(html)) {
      assert.doesNotMatch(raw, /[<>]/, `${rota}: "<" e ">" escapados dentro do JSON-LD`);
    }
  });
}

test("serializeJsonLd: </script>, &, U+2028/U+2029 nao escapam do <script> e o JSON continua igual", () => {
  const hostil = { name: "</script><script>alert(1)</script> & <!-- \u2028\u2029" };
  const s = serializeJsonLd(hostil);
  assert.doesNotMatch(s, /[<>&\u2028\u2029]/);
  assert.match(s, /\\u003c\/script\\u003e/);
  assert.match(s, /\\u0026/);
  assert.match(s, /\\u2028\\u2029/);
  assert.deepEqual(JSON.parse(s), hostil);
});

test("guia com </script> no titulo: o bloco JSON-LD continua fechado e parseavel", () => {
  const g = { ...GUIDES.atacama, titulo: "Atacama </script><script>alert(1)</script>", breadcrumb: "San Pedro </script>" };
  const html = renderGuidePage(g);
  const raws = rawJsonLd(html);
  assert.ok(raws.length >= 3);
  for (const raw of raws) {
    assert.doesNotMatch(raw, /<\/script/i);
    JSON.parse(raw);
  }
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test("/voos e /destinos: ItemList lista o catalogo real com posicao, nome e URL absoluta", () => {
  const voos = jsonLd(renderRotasIndexPage()).find((o) => o["@type"] === "CollectionPage");
  assert.equal(voos.url, `${SITE_URL}/voos`);
  assert.deepEqual(voos.isPartOf, { "@id": `${SITE_URL}/#website` });
  const lista = voos.mainEntity.itemListElement;
  assert.equal(voos.mainEntity["@type"], "ItemList");
  assert.equal(lista.length, listarRotas().length);
  assert.equal(lista.length, ROTAS_EVERGREEN.length);
  lista.forEach((it, i) => {
    assert.equal(it["@type"], "ListItem");
    assert.equal(it.position, i + 1);
    assert.ok(it.name);
    assert.match(it.url, new RegExp(`^${SITE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/voos/[a-z]{3}-[a-z]{3}$`));
  });
  assert.ok(lista.some((it) => it.url === `${SITE_URL}/voos/gru-cjc`));

  const dest = jsonLd(renderDestinosIndexPage()).find((o) => o["@type"] === "CollectionPage");
  assert.equal(dest.mainEntity.itemListElement.length, listarDestinos().length);
  assert.ok(dest.mainEntity.itemListElement.some((it) => it.name === "Orlando" && it.url === `${SITE_URL}/destinos/orlando`));
});

test("/destinos/:id: TouristDestination de topo e o WebPage aponta para ele pelo mesmo @id", () => {
  const objs = jsonLd(renderDestinoPage("orlando"));
  const dest = objs.find((o) => o["@type"] === "TouristDestination");
  const page = objs.find((o) => o["@type"] === "WebPage");
  assert.equal(dest.name, "Orlando");
  assert.equal(dest.url, `${SITE_URL}/destinos/orlando`);
  assert.equal(page.about["@id"], dest["@id"]);
  const faq = objs.find((o) => o["@type"] === "FAQPage");
  assert.ok(faq.mainEntity.some((q) => /Quando ir a Orlando/.test(q.name)));
});

test("destinos e guias: aeroporto de acesso nao vira containsPlace no JSON-LD", () => {
  const paginas = [
    ...listarDestinos().map((d) => [`/destinos/${d.id}`, renderDestinoPage(d.id)]),
    ...Object.keys(GUIDES).map((id) => [`/guias/${id}`, renderGuidePage(id)]),
  ];
  for (const [rota, html] of paginas) {
    const objs = jsonLd(html);
    assert.ok(objs.some((o) => o["@type"] === "TouristDestination"), `${rota}: TouristDestination`);
    assert.doesNotMatch(JSON.stringify(objs), /"containsPlace"/, rota);
  }
  // O acesso por NAT continua no FAQ, com o municipio verdadeiro do aeroporto.
  const faq = jsonLd(renderDestinoPage("natal")).find((o) => o["@type"] === "FAQPage");
  const aeroportos = faq.mainEntity.find((q) => /Quais aeroportos/.test(q.name));
  assert.match(aeroportos.acceptedAnswer.text, /NAT.*São Gonçalo do Amarante/);
});

// Pelo HTTP de proposito: o handler e o renderer mudam juntos quando /voos
// ganha filtros, e uma variavel orfa no JSON-LD so aparece como 500 aqui.
test("GET /voos e /voos?intencao=internacional: 200 com CollectionPage valido", async (t) => {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const internacionais = listarRotas({ intencao: "internacional" });
  assert.ok(internacionais.length > 0 && internacionais.length < listarRotas().length);

  for (const [caminho, rotas] of [
    ["/voos", listarRotas()],
    ["/voos?intencao=internacional", internacionais],
  ]) {
    const res = await fetch(`${base}${caminho}`);
    const html = await res.text();
    assert.equal(res.status, 200, caminho);
    assert.match(res.headers.get("content-type"), /text\/html/);

    const paginas = jsonLd(html).filter((o) => o["@type"] === "CollectionPage");
    assert.equal(paginas.length, 1, `${caminho}: um CollectionPage`);
    const [pagina] = paginas;
    assert.equal(pagina["@context"], "https://schema.org");
    assert.ok(pagina.name);
    assert.equal(pagina.url, `${SITE_URL}${caminho}`);
    assert.equal(pagina.mainEntity["@type"], "ItemList");
    assert.equal(pagina.mainEntity.numberOfItems, rotas.length);
    assert.deepEqual(
      pagina.mainEntity.itemListElement.map((it) => [it["@type"], it.position, it.url]),
      rotas.map((r, i) => ["ListItem", i + 1, `${SITE_URL}/voos/${`${r.origem}-${r.destino}`.toLowerCase()}`]),
      `${caminho}: lista so as rotas do filtro`
    );
  }
});

test("/voos/:rota: FAQ do JSON-LD sai do conteudo visivel da pagina", () => {
  const html = renderRotaPage("gru-mco");
  const faq = jsonLd(html).find((o) => o["@type"] === "FAQPage");
  for (const q of faq.mainEntity) {
    const visivel = q.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/→/g, "(→|&rarr;)");
    assert.match(html, new RegExp(`<summary>${visivel}</summary>`), `pergunta visivel: ${q.name}`);
  }
});

test("/destinos/:id: toda pergunta do FAQPage esta visivel (em <details> ou no texto da secao)", () => {
  const html = renderDestinoPage("orlando");
  const faq = jsonLd(html).find((o) => o["@type"] === "FAQPage");
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  for (const q of faq.mainEntity) {
    const resposta = q.acceptedAnswer.text;
    const visivel = html.includes(`<summary>${esc(q.name)}</summary>`) || html.includes(`<p class="destino-p">${esc(resposta)}</p>`);
    assert.ok(visivel, `visivel: ${q.name}`);
  }
});

test("/guias/:slug: FAQ e TouristDestination so com dados do guia (sem o preco de referencia)", () => {
  const objs = jsonLd(renderGuidePage("atacama"));
  const dest = objs.find((o) => o["@type"] === "TouristDestination");
  assert.equal(dest.name, "San Pedro de Atacama");
  assert.equal(dest.url, `${SITE_URL}/guias/atacama`);
  const faq = objs.find((o) => o["@type"] === "FAQPage");
  const textos = faq.mainEntity.map((q) => q.acceptedAnswer.text).join(" ");
  assert.match(textos, /abr, mai, set e out/);
  assert.match(textos, /5 dias/);
  assert.doesNotMatch(JSON.stringify(objs), /R\$|1\.850/);
});

test("/guias/:slug: toda pergunta e resposta do FAQPage aparece no HTML visivel", () => {
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  for (const id of Object.keys(GUIDES)) {
    const html = renderGuidePage(id);
    const faq = jsonLd(html).find((o) => o["@type"] === "FAQPage");
    if (!faq) continue;
    assert.ok(faq.mainEntity.length > 0, `${id}: FAQPage sem perguntas`);
    for (const q of faq.mainEntity) {
      assert.ok(html.includes(`<summary>${esc(q.name)}</summary><p>${esc(q.acceptedAnswer.text)}</p>`), `${id}: visivel ${q.name}`);
    }
  }
});

test("copiar link: mensagem de status some sozinha (timer) e falha tem texto de fallback", () => {
  const html = renderRotaPage("gru-mco");
  assert.match(html, /setTimeout\(function\(\)\{msg\.textContent='';/);
  assert.match(html, /Copie o endere/);
});

// ---------------------------------------------------------------------------
// Faixa de compartilhamento
// ---------------------------------------------------------------------------

function faixaShare(html) {
  const i = html.indexOf('<aside class="wrap share-strip"');
  assert.ok(i >= 0, "faixa de compartilhamento presente");
  return html.slice(i, html.indexOf("</aside>", i) + "</aside>".length);
}

const SHARE = {
  "/voos/gru-mco": () => renderRotaPage("gru-mco"),
  "/destinos/orlando": () => renderDestinoPage("orlando"),
  "/guias/atacama": () => renderGuidePage("atacama"),
};

for (const [rota, render] of Object.entries(SHARE)) {
  test(`compartilhar em ${rota}: wa.me com URL canonica + utm, sem JS inline`, () => {
    const faixa = faixaShare(render());
    const m = faixa.match(/<a class="share-btn share-btn--wa" href="([^"]+)"([^>]*)>/);
    assert.ok(m, "link do WhatsApp");
    const href = m[1].replace(/&amp;/g, "&");
    assert.ok(href.startsWith("https://wa.me/?text="), href);
    assert.doesNotMatch(href.slice("https://wa.me/?text=".length), /[\s\n?&=]/, "texto todo codificado");
    const texto = decodeURIComponent(href.slice("https://wa.me/?text=".length));
    assert.ok(texto.includes(`${SITE_URL}${rota}?utm_source=whatsapp&utm_medium=share`), texto);
    assert.match(m[2], /target="_blank"/);
    assert.match(m[2], /rel="noopener noreferrer"/);
    assert.match(faixa, /Compartilhar no WhatsApp/);

    const copia = faixa.match(/<button type="button" class="share-btn share-btn--copy" data-copiar-link="([^"]+)" hidden>/);
    assert.ok(copia, "botao copiar link nasce hidden (sem JS nao aparece)");
    assert.equal(copia[1].replace(/&amp;/g, "&"), `${SITE_URL}${rota}?utm_source=share&utm_medium=copy`);

    assert.doesNotMatch(faixa, /\son[a-z]+\s*=/i, "sem handler inline");
    assert.doesNotMatch(faixa, /javascript:/i);
    assert.doesNotMatch(faixa, /<script/i);
  });
}

test("copiar link: o enhancementScript liga o botao via addEventListener", () => {
  const html = renderRotaPage("gru-mco");
  assert.match(html, /querySelectorAll\('\[data-copiar-link\]'\)/);
  assert.match(html, /btn\.addEventListener\('click'/);
});

// ---------------------------------------------------------------------------
// GRU-CJC: hospedagem em San Pedro de Atacama, nao em Calama
// ---------------------------------------------------------------------------

test("/voos/gru-cjc: CTA de hospedagem aponta San Pedro de Atacama (base do roteiro), nao Calama", () => {
  const html = renderRotaPage("gru-cjc");
  const m = html.match(/<a class="btn btn-ghost rota-cta-hotel" href="([^"]+)"[^>]*>([^<]+)<\/a>/);
  assert.ok(m, "CTA de hospedagem");
  assert.equal(m[2], "Ver hospedagem em San Pedro de Atacama →");
  const href = m[1].replace(/&amp;/g, "&");
  assert.equal(href, hrefSaidaHotel("San Pedro de Atacama", "/voos/gru-cjc"));
  const q = new URL(href, "http://x").searchParams;
  assert.equal(q.get("destino"), "San Pedro de Atacama");
  assert.equal(q.get("pagina"), "/voos/gru-cjc");
  assert.doesNotMatch(html, /Ver hospedagem em Calama/);
  // O aeroporto continua sendo Calama (titulo/rota nao mudam).
  assert.match(html, /São Paulo → Calama/);
});

test("rotas: nenhum CTA de hospedagem cai em cidade de aeroporto quando o roteiro dorme em outro lugar", () => {
  for (const r of ROTAS_EVERGREEN) {
    const html = renderRotaPage(`${r.origem}-${r.destino}`.toLowerCase());
    const m = html.match(/rota-cta-hotel"[^>]*>Ver hospedagem em ([^<]+) →<\/a>/);
    assert.ok(m, `${r.origem}-${r.destino} tem CTA de hospedagem`);
    assert.notEqual(m[1], "Calama", `${r.origem}-${r.destino}`);
  }
});

test("GET /saida/hotel?destino=San+Pedro+de+Atacama&pagina=/voos/gru-cjc registra e leva ao Hotellook certo", async (t) => {
  const originalDir = process.env.AONDE_DATA_DIR;
  const originalMarker = process.env.TRAVELPAYOUTS_MARKER;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-seo-cjc-"));
  process.env.AONDE_DATA_DIR = dir;
  delete process.env.TRAVELPAYOUTS_MARKER;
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
  const base = `http://127.0.0.1:${server.address().port}`;

  for (const qs of ["destino=San+Pedro+de+Atacama&pagina=/voos/gru-cjc", hrefSaidaHotel("San Pedro de Atacama", "/voos/gru-cjc").split("?")[1]]) {
    const res = await fetch(`${base}/saida/hotel?${qs}`, { redirect: "manual" });
    assert.equal(res.status, 200);
    const html = await res.text();
    const cta = html.match(/<a class="btn btn-green exit-cta" href="([^"]+)"/);
    assert.ok(cta);
    assert.equal(cta[1].replace(/&amp;/g, "&"), "https://search.hotellook.com/?destination=San%20Pedro%20de%20Atacama");
  }

  const arq = path.join(dir, "affiliate_clicks.jsonl");
  assert.ok(existsSync(arq));
  const linhas = (await readFile(arq, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(linhas.length, 2);
  for (const l of linhas) {
    assert.equal(l.partner, "hotellook");
    assert.equal(l.page, "/voos/gru-cjc");
    assert.equal(l.alvo, "hotel:san-pedro-de-atacama");
  }
});


test("FAQPage de guias usa contracoes corretas de preposicao em pt-BR", () => {
  const checar = [
    ["rio", ["ir ao Rio de Janeiro?", "roteiro do Rio de Janeiro?", "ficar no Rio de Janeiro?"]],
    ["chapada", ["ir à Chapada Diamantina?", "roteiro da Chapada Diamantina?", "ficar na Chapada Diamantina?"]],
    ["veadeiros", ["ir à Chapada dos Veadeiros?", "roteiro da Chapada dos Veadeiros?", "ficar na Chapada dos Veadeiros?"]],
    ["lencois", ["ir aos Lençóis Maranhenses?", "roteiro dos Lençóis Maranhenses?", "ficar nos Lençóis Maranhenses?"]],
    ["salvador", ["ir a Salvador?", "roteiro de Salvador?", "ficar em Salvador?"]],
  ];
  for (const [slug, trechos] of checar) {
    const html = renderGuidePage(slug);
    const faqs = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)]
      .map((m) => JSON.parse(m[1]))
      .filter((x) => x["@type"] === "FAQPage");
    assert.equal(faqs.length, 1, slug);
    const nomes = faqs[0].mainEntity.map((q) => q.name).join(" | ");
    for (const trecho of trechos) {
      assert.ok(nomes.includes(trecho), `${slug}: esperado "${trecho}" em "${nomes}"`);
    }
    assert.doesNotMatch(nomes, /\b(ir a|roteiro de|ficar em) (Rio de Janeiro|Chapada|Lençóis)\b/);
  }
});
