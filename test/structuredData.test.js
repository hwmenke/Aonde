// Testes dos dados estruturados (JSON-LD) para SEO: builders puros em
// structuredData.js + a integracao nas paginas via htmlDocument
// (htmlRenderer.js). Puros (sem rede).

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  renderHomePage,
  renderHelpPage,
  renderGuidePage,
  renderOfferPage,
} from "../src/render/htmlRenderer.js";
import { OFFERS as CONTENT_OFFERS } from "../src/render/aondeContent.js";
import {
  SITE_URL,
  buildOrganization,
  buildWebSite,
  buildBreadcrumbList,
  buildFaqPage,
  buildTouristTrip,
  buildOfferProduct,
  FAQ_GROUPS,
} from "../src/render/structuredData.js";

// Extrai o conteudo de todos os <script type="application/ld+json"> de um
// documento HTML e devolve os objetos ja parseados (lanca se algum nao for
// JSON valido).
function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  return blocks.map((m) => JSON.parse(m[1]));
}

// ---------------------------------------------------------------------------
// Builders puros
// ---------------------------------------------------------------------------

test("buildOrganization devolve um Organization valido com @id e url absolutos", () => {
  const org = buildOrganization();
  assert.equal(org["@type"], "Organization");
  assert.equal(org.name, "Aonde");
  assert.equal(org.url, SITE_URL);
  assert.ok(org["@id"].startsWith(SITE_URL));
});

test("buildWebSite referencia a Organization via publisher.@id e nao inventa SearchAction", () => {
  const site = buildWebSite();
  assert.equal(site["@type"], "WebSite");
  assert.equal(site.publisher["@id"], buildOrganization()["@id"]);
  assert.equal(site.potentialAction, undefined, "sem caixa de busca real, nao deve fabricar SearchAction");
});

test("buildBreadcrumbList monta ListItem sequenciais com URL absoluta", () => {
  const bc = buildBreadcrumbList([
    { name: "Início", url: "/" },
    { name: "Guias de destino", url: "/guias" },
    { name: "Salvador", url: "/guias/salvador" },
  ]);
  assert.equal(bc["@type"], "BreadcrumbList");
  assert.equal(bc.itemListElement.length, 3);
  assert.deepEqual(
    bc.itemListElement.map((i) => i.position),
    [1, 2, 3]
  );
  assert.equal(bc.itemListElement[2].item, `${SITE_URL}/guias/salvador`);
});

test("buildBreadcrumbList devolve null sem itens validos", () => {
  assert.equal(buildBreadcrumbList([]), null);
  assert.equal(buildBreadcrumbList(null), null);
});

test("buildFaqPage usa FAQ_GROUPS por padrao e cobre todas as perguntas", () => {
  const faq = buildFaqPage();
  const totalItems = FAQ_GROUPS.reduce((n, g) => n + g.items.length, 0);
  assert.equal(faq["@type"], "FAQPage");
  assert.equal(faq.mainEntity.length, totalItems);
  for (const q of faq.mainEntity) {
    assert.equal(q["@type"], "Question");
    assert.ok(q.name.length > 0);
    assert.equal(q.acceptedAnswer["@type"], "Answer");
    assert.ok(q.acceptedAnswer.text.length > 0);
  }
});

test("buildFaqPage devolve null sem perguntas", () => {
  assert.equal(buildFaqPage([]), null);
});

test("buildTouristTrip monta o itinerario a partir dos dias/pontos do guia", () => {
  const g = {
    id: "salvador",
    titulo: "Salvador em 5 dias, sem pressa",
    breadcrumb: "Salvador",
    intro: "Intro do guia.",
    dias: [
      { n: 1, pontos: [{ nome: "Pelourinho", nota: "casario colorido" }] },
      { n: 2, pontos: [{ nome: "Farol da Barra" }] },
    ],
  };
  const trip = buildTouristTrip(g);
  assert.equal(trip["@type"], "TouristTrip");
  assert.equal(trip.name, g.titulo);
  assert.equal(trip.url, `${SITE_URL}/guias/salvador`);
  assert.equal(trip.itinerary["@type"], "ItemList");
  assert.equal(trip.itinerary.itemListElement.length, 2);
  assert.equal(trip.itinerary.itemListElement[0].item.name, "Pelourinho");
  assert.equal(trip.itinerary.itemListElement[0].item.description, "casario colorido");
});

test("buildTouristTrip devolve null sem titulo", () => {
  assert.equal(buildTouristTrip(null), null);
  assert.equal(buildTouristTrip({ dias: [] }), null);
});

const PRECO_FRESCO = { fontePrecoEm: "2026-10-18", agora: "2026-10-19" };

test("buildOfferProduct converte o preco em BRL formatado para numero + Offer valido", () => {
  const product = buildOfferProduct({
    id: "gru-lis",
    origem: "GRU",
    destino: "LIS",
    cidade: "Lisboa",
    preco: "R$ 1.847",
    thumbUrl: "https://example.com/lis.jpg",
    href: "/ofertas/gru-lis",
    affiliateUrl: "https://parceiro.exemplo/lis",
    ...PRECO_FRESCO,
  });
  assert.equal(product["@type"], "Product");
  assert.match(product.name, /Lisboa/);
  assert.equal(product.image, "https://example.com/lis.jpg");
  assert.equal(product.offers["@type"], "Offer");
  assert.equal(product.offers.price, 1847);
  assert.equal(product.offers.priceCurrency, "BRL");
  assert.equal(product.offers.availability, undefined);
  assert.equal(product.offers.url, `${SITE_URL}/ofertas/gru-lis`);
});

test("buildOfferProduct lida com preco com centavos (virgula pt-BR)", () => {
  const product = buildOfferProduct({
    cidade: "Recife",
    preco: "R$ 1.847,50",
    href: "/ofertas/x",
    affiliateUrl: "https://parceiro.exemplo/rec",
    ...PRECO_FRESCO,
  });
  assert.equal(product.offers.price, 1847.5);
});

test("buildOfferProduct sem preco reconhecivel omite offers, mas ainda devolve o Product", () => {
  const product = buildOfferProduct({ cidade: "Recife", preco: "", href: "/ofertas/x" });
  assert.equal(product["@type"], "Product");
  assert.equal(product.offers, undefined);
});

test("buildOfferProduct nao trata USD $242 como reais", () => {
  const product = buildOfferProduct({
    id: "for-ssa",
    origem: "FOR",
    destino: "SSA",
    cidade: "Salvador",
    preco: "USD $242",
    href: "/ofertas/for-ssa",
    affiliateUrl: "https://www.aviasales.com/search/FOR0310SSA10101",
    ...PRECO_FRESCO,
  });
  assert.equal(product.offers.price, 242);
  assert.equal(product.offers.priceCurrency, "USD");
  assert.notEqual(product.offers.priceCurrency, "BRL");
});

test("buildOfferProduct devolve null sem destino", () => {
  assert.equal(buildOfferProduct(null), null);
  assert.equal(buildOfferProduct({ preco: "R$ 10" }), null);
});

// ---------------------------------------------------------------------------
// Integracao nas paginas — cada pagina relevante deve conter
// application/ld+json PARSEAVEL com o(s) tipo(s) correto(s).
// ---------------------------------------------------------------------------

test("renderHomePage inclui Organization + WebSite parseaveis", () => {
  const html = renderHomePage({});
  assert.ok(html.includes('type="application/ld+json"'));
  const objs = extractJsonLd(html);
  const types = objs.map((o) => o["@type"]);
  assert.ok(types.includes("Organization"));
  assert.ok(types.includes("WebSite"));
});

test("renderHelpPage inclui um FAQPage parseavel com todas as perguntas", () => {
  const html = renderHelpPage();
  assert.ok(html.includes('type="application/ld+json"'));
  const objs = extractJsonLd(html);
  const faq = objs.find((o) => o["@type"] === "FAQPage");
  assert.ok(faq, "deve conter um bloco FAQPage");
  const totalItems = FAQ_GROUPS.reduce((n, g) => n + g.items.length, 0);
  assert.equal(faq.mainEntity.length, totalItems);
});

test("renderGuidePage (roteiro editorial) inclui TouristTrip + BreadcrumbList parseaveis", () => {
  const html = renderGuidePage("salvador");
  assert.ok(html.includes('type="application/ld+json"'));
  const objs = extractJsonLd(html);
  const trip = objs.find((o) => o["@type"] === "TouristTrip");
  const bc = objs.find((o) => o["@type"] === "BreadcrumbList");
  assert.ok(trip, "deve conter um bloco TouristTrip");
  assert.equal(trip.name, "Salvador em 5 dias, sem pressa");
  assert.ok(trip.itinerary.itemListElement.length > 0, "itinerario com pontos");
  assert.ok(bc, "deve conter um bloco BreadcrumbList");
  assert.equal(bc.itemListElement.at(-1).name, "Salvador");
});

test("renderOfferPage inclui Product + BreadcrumbList parseaveis", () => {
  const offer = CONTENT_OFFERS.find((o) => o.id === "gru-lis");
  const html = renderOfferPage(offer, {});
  assert.ok(html.includes('type="application/ld+json"'));
  const objs = extractJsonLd(html);
  const product = objs.find((o) => o["@type"] === "Product");
  const bc = objs.find((o) => o["@type"] === "BreadcrumbList");
  assert.ok(product, "deve conter um bloco Product");
  assert.ok(bc, "deve conter um bloco BreadcrumbList");
});

test("JSON-LD nao anuncia preco garantido quando a pagina nao garante preco", () => {
  // O bloco Product so leva `offers` quando ha preco de verdade por tras:
  // sem erro de tarifa E com link de afiliado. Antes, o JSON-LD dizia
  // availability:InStock com preco firme ate na oferta marcada "Erro de
  // tarifa, pode ser cancelado pela cia" — o oposto do que a pagina dizia
  // ao usuario na mesma tela.
  const semLink = buildOfferProduct({ cidade: "Lisboa", preco: "R$ 1.847", href: "/ofertas/a" });
  assert.equal(semLink.offers, undefined, "sem link de afiliado nao ha preco garantido");

  const erroTarifa = buildOfferProduct({
    cidade: "Recife",
    preco: "R$ 587",
    href: "/ofertas/b",
    affiliateUrl: "https://parceiro.exemplo/rec",
    erro: true,
  });
  assert.equal(erroTarifa.offers, undefined, "erro de tarifa nao pode virar InStock");

  const garantido = buildOfferProduct({
    cidade: "Salvador",
    preco: "R$ 612",
    href: "/ofertas/c",
    affiliateUrl: "https://parceiro.exemplo/ssa",
    ...PRECO_FRESCO,
  });
  assert.equal(garantido.offers.price, 612);
  assert.equal(garantido.offers.availability, undefined, "sem vaga confirmada não há InStock");

  const semFonte = buildOfferProduct({
    cidade: "Salvador",
    preco: "R$ 612",
    href: "/ofertas/c",
    affiliateUrl: "https://parceiro.exemplo/ssa",
  });
  assert.equal(semFonte.offers, undefined, "preço sem data de fonte não entra no JSON-LD");
});

// ---------------------------------------------------------------------------
// Seguranca — um nome de guia/oferta com "</script>" nao pode escapar do
// bloco JSON-LD (breakout classico). O JSON-LD continua parseavel e a string
// crua de breakout nunca aparece no HTML.
// ---------------------------------------------------------------------------

test("XSS: titulo de guia com </script> nao escapa do bloco JSON-LD", () => {
  const payload = 'Evil</script><script>alert(1)</script>';
  const evilGuide = {
    id: "evil-guide",
    breadcrumb: payload,
    titulo: payload,
    intro: "intro",
    dias: [{ n: 1, pontos: [{ nome: payload }] }],
  };
  const html = renderGuidePage(evilGuide);
  assert.ok(!html.includes(payload), "a string crua de breakout nao deve aparecer no HTML");
  const objs = extractJsonLd(html); // lanca se algum bloco nao for JSON valido
  const trip = objs.find((o) => o["@type"] === "TouristTrip");
  assert.equal(trip.name, payload, "o dado original e preservado dentro do JSON parseado");
});

test("XSS: nome de destino de oferta com </script> nao escapa do bloco JSON-LD", () => {
  const payload = 'Recife</script><script>alert(2)</script>';
  const offer = {
    id: "evil-offer",
    origem: "GRU",
    destino: "XXX",
    cidade: payload,
    preco: "R$ 100",
    href: "/ofertas/evil-offer",
  };
  const html = renderOfferPage(offer, {});
  assert.ok(!html.includes(payload), "a string crua de breakout nao deve aparecer no HTML");
  const objs = extractJsonLd(html); // lanca se algum bloco nao for JSON valido
  const product = objs.find((o) => o["@type"] === "Product");
  assert.match(product.name, /Recife/);
});

// ---------------------------------------------------------------------------
// A03: preco e moeda do JSON-LD iguais aos da pagina
// ---------------------------------------------------------------------------

function ofertaDoJsonLd(html) {
  const blocos = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  return blocos.flat().find((b) => b["@type"] === "Product").offers;
}

test("A03: pagina da oferta em USD, EUR e BRL publica o mesmo valor e a moeda no JSON-LD", () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  for (const [moeda, visivel] of [["USD", "US$ 1.234,56"], ["EUR", "€ 1.234,56"], ["BRL", "R$ 1.234,56"], [undefined, "R$ 1.234,56"]]) {
    const html = renderOfferPage(
      {
        id: "gru-lis", status: "publicada", origem: "GRU", destino: "LIS", cidade: "Lisboa",
        preco_centavos: 123456, moeda, ida: "2099-03-10", affiliate_url: "https://parceiro.exemplo/lis", fonte_preco_em: ontem,
      },
      { hoje }
    );
    assert.ok(html.includes(visivel), visivel);
    const { price, priceCurrency } = ofertaDoJsonLd(html);
    assert.deepEqual({ price, priceCurrency }, { price: 1234.56, priceCurrency: moeda || "BRL" });
  }
});

const offersDe = (extra) =>
  buildOfferProduct({ cidade: "Lisboa", href: "/ofertas/x", affiliateUrl: "https://parceiro.exemplo/lis", ...PRECO_FRESCO, ...extra }).offers;

test("A03: preco em texto le milhar e decimal, com a moeda certa", () => {
  for (const [preco, price, priceCurrency] of [
    ["US$ 1.234,56", 1234.56, "USD"],
    ["€ 1.234,56", 1234.56, "EUR"],
    ["R$ 1.234,56", 1234.56, "BRL"],
    ["R$\u00a01.234,56", 1234.56, "BRL"],
    ["EUR 1.234,56", 1234.56, "EUR"],
    ["US$ 1.234", 1234, "USD"],
    ["USD $1.234", 1234, "USD"],
    ["$1,234.56", 1234.56, "USD"],
    ["$242.50", 242.5, "USD"],
    ["R$ 1.234.567,8", 1234567.8, "BRL"],
    ["1.847", 1847, "BRL"],
  ]) {
    const offers = offersDe({ preco });
    assert.deepEqual([offers.price, offers.priceCurrency], [price, priceCurrency], preco);
  }
});

test("A03: centavos e moeda mandam sobre o texto; valor ou moeda duvidosos ficam sem preco", () => {
  const { price, priceCurrency } = offersDe({ preco: "texto qualquer", preco_centavos: 123456, moeda: "eur" });
  assert.deepEqual([price, priceCurrency], [1234.56, "EUR"]);
  assert.equal(offersDe({ preco: "1.234,56", moeda: "EUR" }).priceCurrency, "EUR");
  for (const extra of [
    { preco: "R$ 300", moeda: "USD" },
    { preco: "£ 100" },
    { preco: "R$ 1.570 ou US$ 322" },
    { preco: "R$ 300 a 500" },
    { preco: "-R$ 10" },
    { preco: "R$ -10" },
    { preco: "R$ 300", precoCentavos: 0 },
    { preco: "R$ 300", precoCentavos: NaN },
    { precoCentavos: 30000, moeda: "R$" },
  ]) {
    assert.equal(offersDe(extra), undefined, JSON.stringify(extra));
  }
});
