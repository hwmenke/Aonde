// structuredData — builders PUROS (sem rede, sem I/O) de dados estruturados
// schema.org (JSON-LD) para SEO do Aonde. Cada builder devolve um objeto JS
// simples pronto para ser embutido num <script type="application/ld+json">
// pelo chamador (ver `htmlDocument`/`jsonForScript` em htmlRenderer.js, que
// faz a serializacao SEGURA — este modulo nao serializa nada, so monta dados).
//
// Principios:
//   - Nunca inventar fatos (SearchAction sem busca real, geo sem coordenada
//     verificada, avaliacoes sem dado, etc.) — so schema.org do que existe.
//   - Builders retornam `null` quando nao ha dado suficiente para um bloco
//     valido; o chamador filtra os nulos antes de passar para `htmlDocument`.
//   - Cada objeto de topo carrega o proprio "@context" para poder viver em um
//     <script> independente (varios blocos JSON-LD por pagina, cada um
//     autocontido).

// Le a mesma fonte que alimenta canonical/og:url. Estava cravado: com
// AONDE_SITE_URL=staging, o canonical seguia o ambiente mas TouristTrip.url,
// Organization e BreadcrumbList continuavam apontando para producao — o dado
// estruturado do staging anunciava as URLs do site de verdade.
import { getConfig } from "../config.js";

export const SITE_URL = getConfig().siteUrl;

// Absolutiza um caminho relativo ("/guias/salvador") usando SITE_URL. URLs
// absolutas (http/https) passam intactas. Vazio/invalido => "".
function absUrl(u) {
  if (!u || typeof u !== "string") return "";
  if (/^https?:\/\//.test(u)) return u;
  return `${SITE_URL}${u.startsWith("/") ? "" : "/"}${u}`;
}

// ---------------------------------------------------------------------------
// Organization + WebSite (home)
// ---------------------------------------------------------------------------

export function buildOrganization() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: "Aonde",
    url: SITE_URL,
    description:
      "Aonde compara passagens aereas, hospedagem e roteiros de viagem pelo Brasil e America do Sul.",
  };
}

// Sem SearchAction: o site nao tem uma caixa de busca por palavra-chave com
// um padrao de URL generico (so paginas de categoria, ex. /ofertas) —
// declarar um SearchAction fabricado seria enganoso.
export function buildWebSite() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: "Aonde",
    url: SITE_URL,
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}

// ---------------------------------------------------------------------------
// BreadcrumbList — generico e reutilizavel.
// `items`: [{ name, url? }], na ordem (raiz -> pagina atual). `url` relativo
// ("/guias") ou absoluto; item sem `url` fica sem a propriedade `item` (ainda
// valido, mas preferimos sempre informar quando disponivel).
// ---------------------------------------------------------------------------

export function buildBreadcrumbList(items) {
  const valid = (Array.isArray(items) ? items : []).filter((it) => it && it.name);
  if (!valid.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: valid.map((it, i) => {
      const el = { "@type": "ListItem", position: i + 1, name: String(it.name) };
      const url = absUrl(it.url);
      if (url) el.item = url;
      return el;
    }),
  };
}

// ---------------------------------------------------------------------------
// FAQPage — Central de ajuda. Conteudo centralizado aqui (fonte unica de
// verdade) para nao duplicar pergunta/resposta entre o HTML renderizado e o
// JSON-LD; `renderHelpPage` (htmlRenderer.js) consome FAQ_GROUPS para montar
// os <details> visiveis, e `buildFaqPage` monta o mainEntity a partir do
// MESMO conteudo.
//
// `a` pode conter marcacao inline simples (<a href>) — o Google aceita um
// subconjunto de HTML (a, b, br, h2-h6, li, ol, p, ul) dentro de Answer.text,
// entao mantemos o link em vez de descartar a referencia a outra pagina.
// ---------------------------------------------------------------------------

export const FAQ_GROUPS = [
  {
    titulo: "Antes de comprar",
    items: [
      {
        q: "Os preços do Aonde são garantidos?",
        a: "Não. O Aonde compara e destaca tarifas encontradas nos sites dos parceiros; o preço final é sempre o que o parceiro mostrar no pagamento. Datas concorridas e promoções relâmpago podem esgotar em minutos.",
      },
      {
        q: "Por que o preço muda quando chego no parceiro?",
        a: "Quem controla as vagas e a tarifa é o parceiro, não o Aonde. Assentos promocionais são limitados e o preço pode subir (ou o voo sumir) entre o momento em que publicamos e o da compra.",
      },
      {
        q: "O Aonde cobra alguma taxa a mais?",
        a: "Não. Quando você compra por um link do Aonde, o parceiro pode nos pagar uma comissão — isso não muda o preço que você paga.",
      },
    ],
  },
  {
    titulo: "Depois de comprar",
    items: [
      {
        q: "Quem processa minha reserva?",
        a: "A companhia aérea, agência ou plataforma parceira que você acessou pelo nosso link. O Aonde não processa pagamento, não emite bilhete e não guarda seus dados de reserva.",
      },
      {
        q: "Não recebi a confirmação. E agora?",
        a: "Confira a caixa de spam usando o e-mail que você digitou no site do parceiro. Se não aparecer, fale direto com o suporte deles — eles têm acesso ao seu pagamento e à sua reserva, o Aonde não tem.",
      },
      {
        q: "Quero cancelar ou alterar minha reserva.",
        a: 'Veja <a href="/cancelamentos">Trocas e cancelamentos</a> — explicamos com quem falar e o que a lei garante.',
      },
    ],
  },
  {
    titulo: "Alertas de preço",
    items: [
      {
        q: "Como recebo alertas de preço?",
        a: "Cadastre seu e-mail em qualquer página de ofertas. Você confirma a inscrição pelo link que enviamos por e-mail, antes de receber qualquer alerta.",
      },
      {
        q: "Como cancelo a inscrição?",
        a: 'Todo e-mail nosso tem um link de descadastro. Você também pode cancelar em <a href="/alertas">Gerenciar meus alertas</a>.',
      },
    ],
  },
];

export function buildFaqPage(groups) {
  const src = Array.isArray(groups) ? groups : FAQ_GROUPS;
  const items = src.flatMap((g) => (Array.isArray(g.items) ? g.items : [])).filter((it) => it && it.q && it.a);
  if (!items.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  };
}

// ---------------------------------------------------------------------------
// TouristTrip — roteiro/guia (dia a dia). `g` e o view model ja normalizado
// por guideFromContent/guideFromItinerary em htmlRenderer.js: espera
// { id, titulo, breadcrumb, intro, dias: [{ pontos: [{ nome, nota }] }] }.
// ---------------------------------------------------------------------------

export function buildTouristTrip(g) {
  if (!g || !g.titulo) return null;
  const cidade = g.breadcrumb || g.titulo || "";
  const dias = Array.isArray(g.dias) ? g.dias : [];

  const itineraryItems = [];
  let pos = 1;
  for (const dia of dias) {
    const pontos = Array.isArray(dia.pontos) ? dia.pontos : [];
    for (const p of pontos) {
      if (!p || !p.nome) continue;
      const attraction = { "@type": "TouristAttraction", name: p.nome };
      if (p.nota) attraction.description = p.nota;
      if (cidade) attraction.address = cidade;
      itineraryItems.push({ "@type": "ListItem", position: pos++, item: attraction });
    }
  }

  const trip = {
    "@context": "https://schema.org",
    "@type": "TouristTrip",
    name: g.titulo,
  };
  if (g.intro) trip.description = g.intro;
  if (g.id) trip.url = absUrl(`/guias/${encodeURIComponent(g.id)}`);
  if (itineraryItems.length) {
    trip.itinerary = { "@type": "ItemList", itemListElement: itineraryItems };
  }
  return trip;
}

// ---------------------------------------------------------------------------
// Offer/Product — detalhe de oferta. `vm` e o view model normalizado
// (normalizeLiveOffer/normalizeContentOffer em htmlRenderer.js): espera
// { id, origem, destino, cidade, preco, thumbUrl, href }. `preco` chega
// como string formatada em pt-BR (ex. "R$ 1.847" ou "R$ 1.847,50").
// ---------------------------------------------------------------------------

function looksLikeUsd(str) {
  if (/USD/i.test(str)) return true;
  // "$242" is USD. "R$ 242" is reais (the $ sits inside R$).
  return /\$/.test(str) && !/R\s*\$/.test(str);
}

// "R$ 1.847,50" -> 1847.5 ; "R$ 587" -> 587. Entrada invalida => null.
// "USD $242" nao e real: o strip de nao-digitos viraria 242 em BRL.
function parseBRLToNumber(str) {
  if (typeof str !== "string" || !str.trim()) return null;
  if (looksLikeUsd(str)) return null;
  const cleaned = str.replace(/[^\d,.-]/g, "");
  if (!cleaned) return null;
  const normalized = cleaned.replace(/\./g, "").replace(",", ".");
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? n : null;
}

// "USD $242" / "$242" -> 242. Recusa R$.
function parseUSDToNumber(str) {
  if (typeof str !== "string" || !str.trim()) return null;
  if (!looksLikeUsd(str)) return null;
  const cleaned = str.replace(/[^\d.]/g, "");
  if (!cleaned) return null;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function buildOfferProduct(vm) {
  if (!vm) return null;
  const destinoLabel = vm.cidade || vm.destino || "";
  if (!destinoLabel) return null;

  const name = `Passagem aérea para ${destinoLabel}`;
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
  };
  const desc =
    vm.origem && vm.destino
      ? `Oferta de passagem aérea de ${vm.origem} para ${vm.destino}.`
      : `Oferta de passagem aérea para ${destinoLabel}.`;
  product.description = desc;
  if (vm.thumbUrl) product.image = vm.thumbUrl;

  // O preco so entra no dado estruturado quando o site tambem o apresenta
  // como preco de verdade. Duas situacoes em que NAO entra:
  //   1) erro de tarifa — a propria pagina avisa que a cia pode cancelar;
  //   2) oferta sem link de afiliado — o CTA cai na busca de exemplo, entao
  //      nao ha preco garantido nenhum por tras.
  // Antes, o JSON-LD afirmava availability:InStock com preco firme nos dois
  // casos, contradizendo o texto visivel da mesma pagina. Isso e desonesto
  // com o usuario que ve o resultado na busca e ainda arrisca penalizacao por
  // dado estruturado enganoso.
  const usd = parseUSDToNumber(vm.preco);
  const brl = parseBRLToNumber(vm.preco);
  const price = usd !== null ? usd : brl;
  // Sem disponibilidade real (a vaga é do parceiro) o JSON-LD não diz InStock.
  // Preço só entra com fonte datada e ainda recente, e com a ida não partida
  // quando a oferta declara a data. Preço zero ou negativo não é oferta.
  const precoGarantido =
    price !== null &&
    price > 0 &&
    !vm.erro &&
    !!vm.affiliateUrl &&
    vm.aviasalesBuy !== false &&
    precoFonteRecente(vm) &&
    idaAindaVale(vm);
  if (precoGarantido) {
    product.offers = {
      "@type": "Offer",
      price,
      priceCurrency: usd !== null ? "USD" : "BRL",
      url: absUrl(vm.href || (vm.id ? `/ofertas/${encodeURIComponent(vm.id)}` : "")),
    };
  }
  return product;
}

const FRESCOR_MS = 7 * 24 * 60 * 60 * 1000;

function diaReferencia(vm) {
  if (vm && typeof vm.agora === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vm.agora)) return vm.agora;
  const ms = vm && vm.agora instanceof Date ? vm.agora.getTime() : Date.now();
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

function precoFonteRecente(vm) {
  const iso = vm && (vm.fontePrecoEm || vm.fonte_preco_em);
  const visto = typeof iso === "string" ? iso.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visto)) return false;
  const hoje = diaReferencia(vm);
  const idadeDias = Math.round((Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${visto}T00:00:00Z`)) / 86400000);
  return idadeDias >= 0 && idadeDias * 86400000 <= FRESCOR_MS;
}

function idaAindaVale(vm) {
  const ida = vm && (vm.ida || vm.dataIda);
  if (typeof ida !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(ida)) return true;
  return ida >= diaReferencia(vm);
}

// ---------------------------------------------------------------------------
// Pagina de rota evergreen (/voos/gru-mco) — sem Offer/Product (nao ha preco).
// ---------------------------------------------------------------------------

/** FAQ honesto: deixa claro que o preco esta no parceiro. */
export function buildRotaFaq(rota) {
  if (!rota || !rota.origem || !rota.destino) return null;
  const de = rota.de || rota.origem;
  const para = rota.para || rota.destino;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: `O Aonde mostra o preço da passagem ${de} → ${para}?`,
        acceptedAnswer: {
          "@type": "Answer",
          text:
            "Nesta página, não. O botão abre a busca atual no Aviasales (parceiro). O preço que você vê lá é o do momento da consulta — o Aonde não inventa tarifa nesta página.",
        },
      },
      {
        "@type": "Question",
        name: "O Aonde ganha comissão se eu comprar?",
        acceptedAnswer: {
          "@type": "Answer",
          text:
            "Sim, quando a compra passa pelo link do parceiro. Não há custo extra para você. Isso ajuda a manter o site no ar.",
        },
      },
    ],
  };
}

/** WebPage + aeroportos, sem AggregateOffer nem preco. */
export function buildRotaWebPage({ name, description, url, origem, destino }) {
  if (!name || !url || !origem || !destino) return null;
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name,
    description: description || undefined,
    url: absUrl(url),
    isPartOf: { "@id": `${SITE_URL}/#website` },
    about: {
      "@type": "Flight",
      departureAirport: { "@type": "Airport", iataCode: String(origem).toUpperCase() },
      arrivalAirport: { "@type": "Airport", iataCode: String(destino).toUpperCase() },
    },
  };
}

// ---------------------------------------------------------------------------
// Pagina de destino evergreen (/destinos/orlando) — sem Offer/Product.
// ---------------------------------------------------------------------------

/** FAQ honesto do destino: quando ir / visto / preco no parceiro. */
export function buildDestinoFaq(destino) {
  if (!destino || !destino.nome) return null;
  const nome = destino.nome;
  const entrada = destino.entrada && destino.entrada.texto ? String(destino.entrada.texto) : "";
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: `Quando ir a ${nome}?`,
        acceptedAnswer: {
          "@type": "Answer",
          text:
            destino.quandoIr ||
            `A melhor época depende do que você quer fazer em ${nome}. Confira a seção "Quando ir" nesta página e as fontes oficiais do destino.`,
        },
      },
      {
        "@type": "Question",
        name: `O Aonde mostra o preço da passagem para ${nome}?`,
        acceptedAnswer: {
          "@type": "Answer",
          text:
            "Nesta página, não. Os links abrem a rota no Aonde ou a busca atual no Aviasales (parceiro). O preço é o do momento da consulta — o Aonde não inventa tarifa aqui.",
        },
      },
      ...(entrada
        ? [
            {
              "@type": "Question",
              name: `Brasileiro precisa de visto para ${nome}?`,
              acceptedAnswer: { "@type": "Answer", text: entrada },
            },
          ]
        : []),
    ],
  };
}

/** TouristDestination + WebPage, sem preco. */
export function buildDestinoWebPage({ name, description, url, iatas }) {
  if (!name || !url) return null;
  const codes = (Array.isArray(iatas) ? iatas : []).filter(Boolean).map((c) => String(c).toUpperCase());
  const page = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name,
    description: description || undefined,
    url: absUrl(url),
    isPartOf: { "@id": `${SITE_URL}/#website` },
    about: {
      "@type": "TouristDestination",
      name,
      ...(codes.length
        ? {
            containsPlace: codes.map((code) => ({
              "@type": "Airport",
              iataCode: code,
            })),
          }
        : {}),
    },
  };
  return page;
}
