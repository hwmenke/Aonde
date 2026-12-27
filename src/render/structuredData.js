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
import { idaExplicita, idaIlegivel } from "../offerDeparture.js";
import { comPreposicao } from "./texto.js";

export const SITE_URL = getConfig().siteUrl;

// Absolutiza um caminho relativo ("/guias/salvador") usando SITE_URL. URLs
// absolutas (http/https) passam intactas. Vazio/invalido => "".
function absUrl(u) {
  if (!u || typeof u !== "string") return "";
  if (/^https?:\/\//.test(u)) return u;
  return `${SITE_URL}${u.startsWith("/") ? "" : "/"}${u}`;
}

// Serializacao SEGURA para embutir DENTRO de <script type="application/ld+json">
// (ou qualquer <script>). JSON.stringify sozinho deixa passar "</script>",
// "<!--" e os separadores U+2028/U+2029; um nome/titulo com "</script>" fecharia
// o bloco e injetaria HTML. Escapamos "<", ">", "&", U+2028 e U+2029 como
// \uXXXX — continua JSON valido (JSON.parse devolve o texto original) e nao ha
// como sair do <script>.
const UNSAFE_IN_SCRIPT = /[<>&\u2028\u2029]/g;
export function serializeJsonLd(value) {
  const json = JSON.stringify(value);
  if (typeof json !== "string") return "null";
  return json.replace(UNSAFE_IN_SCRIPT, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

// Uma resposta de FAQ nunca carrega preco: o dado estruturado do Aonde nao
// anuncia tarifa fora da pagina de oferta (com fonte datada). Qualquer texto
// com "R$", "US$"/"USD" ou "$123" e descartado em vez de virar FAQ.
const PARECE_PRECO_RE = /R\$|US\$|USD|\$\s*\d/i;
function semPreco(txt) {
  const t = typeof txt === "string" ? txt.trim() : "";
  return t && !PARECE_PRECO_RE.test(t) ? t : "";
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
// { id, origem, destino, cidade, preco, precoCentavos, moeda, thumbUrl, href }.
// `precoCentavos` e `moeda` (ISO 4217) dao o preco; sem centavos, ele sai de
// `preco`, string formatada (ex. "R$ 1.847,50", "US$ 1.234,56" ou "USD $242").
// ---------------------------------------------------------------------------

const MARCADORES_MOEDA = [
  ["BRL", /(?<![A-Za-z])(?:R\s*\$|BRL(?![A-Za-z]))/i],
  ["USD", /(?<![A-Za-z])(?:USD(?![A-Za-z])|(?:US\s*)?\$)/i],
  ["EUR", /€|(?<![A-Za-z])EUR(?![A-Za-z])/i],
];

// Moeda escrita no texto. "" sem marcador nenhum; null quando ha mais de uma ou
// uma que nao conhecemos ("£ 100"): melhor sem preco do que na moeda errada.
export function moedaDoTexto(str) {
  const achadas = MARCADORES_MOEDA.filter(([, re]) => re.test(str)).map(([iso]) => iso);
  if (achadas.length === 1) return achadas[0];
  return achadas.length || /\p{Sc}/u.test(str) ? null : "";
}

// "1.234,56" -> 1234.56 ; "1.847" -> 1847 ; "1,234.56" -> 1234.56. So e decimal o
// ultimo separador seguido de 1 ou 2 digitos; os outros separam milhar.
// Negativo, ou mais de um numero no texto => null.
function numeroDoTexto(str) {
  const numeros = str.match(/\d[\d.,]*/g) || [];
  if (numeros.length !== 1 || /[-−]\s*(?:[A-Za-z]*\s*[$€]?\s*)\d/.test(str)) return null;
  const [, inteiro, decimal = ""] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(numeros[0].replace(/[.,]+$/, ""));
  return Number(`${inteiro.replace(/[.,]/g, "")}.${decimal || "0"}`);
}

// Preco em texto -> { price, priceCurrency }, ou null. `moeda` e a declarada na
// oferta: decide o texto sem marcador e, se contradiz o texto, anula o preco.
// Sem nenhuma das duas, o texto e em real (convencao do conteudo editorial).
function precoDoTexto(str, moeda) {
  if (typeof str !== "string") return null;
  const escrita = moedaDoTexto(str);
  const price = numeroDoTexto(str);
  if (escrita === null || price === null || (escrita && moeda && escrita !== moeda)) return null;
  return { price, priceCurrency: escrita || moeda || "BRL" };
}

// Os centavos da oferta mandam; o texto formatado so vale quando ela nao os tem.
function precoEstruturado(vm) {
  const moeda = String(vm.moeda || "").trim().toUpperCase();
  if (moeda && !/^[A-Z]{3}$/.test(moeda)) return null;
  const centavos = vm.precoCentavos ?? vm.preco_centavos;
  if (centavos === undefined || centavos === null) return precoDoTexto(vm.preco, moeda);
  return Number.isSafeInteger(centavos) ? { price: centavos / 100, priceCurrency: moeda || "BRL" } : null;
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
  const preco = precoEstruturado(vm);
  // Sem disponibilidade real (a vaga é do parceiro) o JSON-LD não diz InStock.
  // Preço só entra com fonte datada e ainda recente, e com a ida não partida
  // quando a oferta declara a data. Preço zero ou negativo não é oferta.
  const precoGarantido =
    preco !== null &&
    preco.price > 0 &&
    !vm.erro &&
    !!vm.affiliateUrl &&
    vm.aviasalesBuy !== false &&
    precoFonteRecente(vm) &&
    idaAindaVale(vm);
  if (precoGarantido) {
    product.offers = {
      "@type": "Offer",
      ...preco,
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
  if (idaIlegivel(vm)) return false;
  const ida = idaExplicita(vm); // a do view-model pode vir com horario
  return !ida || ida >= diaReferencia(vm);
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
      ...(semPreco(rota.meses)
        ? [
            {
              "@type": "Question",
              name: `Quando o brasileiro costuma voar ${de} → ${para}?`,
              acceptedAnswer: {
                "@type": "Answer",
                text: `${maiuscula(semPreco(rota.meses))}. É orientação editorial, não uma janela de tarifa medida.`,
              },
            },
          ]
        : []),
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

function maiuscula(txt) {
  const t = String(txt || "");
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function faqPage(perguntas) {
  const items = perguntas.filter((p) => p && p.q && p.a);
  if (!items.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((p) => ({
      "@type": "Question",
      name: p.q,
      acceptedAnswer: { "@type": "Answer", text: p.a },
    })),
  };
}

/** FAQ honesto do destino: quando ir / aeroportos / visto / preco no parceiro. */
export function buildDestinoFaq(destino) {
  if (!destino || !destino.nome) return null;
  const nome = destino.nome;
  const entrada = destino.entrada && destino.entrada.texto ? semPreco(String(destino.entrada.texto)) : "";
  return faqPage([
    {
      q: `Quando ir ${comPreposicao("a", nome, destino.artigo)}?`,
      a:
        semPreco(destino.quandoIr) ||
        `A melhor época depende do que você quer fazer ${comPreposicao("em", nome, destino.artigo)}. Confira a seção "Quando ir" nesta página e as fontes oficiais do destino.`,
    },
    { q: `Quais aeroportos atendem ${nome}?`, a: semPreco(destino.aeroportos) },
    {
      q: `O Aonde mostra o preço da passagem ${comPreposicao("para", nome, destino.artigo)}?`,
      a: "Nesta página, não. Os links abrem a rota no Aonde ou a busca atual no Aviasales (parceiro). O preço é o do momento da consulta — o Aonde não inventa tarifa aqui.",
    },
    entrada ? { q: `Brasileiro precisa de visto ${comPreposicao("para", nome, destino.artigo)}?`, a: entrada } : null,
    entrada
      ? {
          q: "As regras de visto desta página são uma garantia?",
          a: "Não. São um resumo com data de conferência e link para a fonte oficial. A companhia e a imigração têm a palavra final.",
        }
      : null,
  ]);
}

/**
 * TouristDestination de topo (/destinos/:id). So nome, descricao, URL da
 * pagina e pais — sem geo inventada, sem avaliacao, sem preco. `@id` estavel
 * para o WebPage apontar.
 *
 * Os `iatas` do catalogo dizem por qual aeroporto se CHEGA ao destino, nao que
 * o aeroporto fica dentro dele (NAT fica em Sao Goncalo do Amarante; CJC, em
 * Calama, atende San Pedro de Atacama). Por isso nao viram `containsPlace`: os
 * aeroportos seguem descritos no texto da pagina e no FAQPage.
 */
export function buildTouristDestination({ name, description, url, pais }) {
  if (!name || !url) return null;
  const abs = absUrl(url);
  const dest = {
    "@context": "https://schema.org",
    "@type": "TouristDestination",
    "@id": `${abs}#destino`,
    name: String(name),
    url: abs,
  };
  if (description) dest.description = String(description);
  if (pais) dest.containedInPlace = { "@type": "Country", name: String(pais) };
  return dest;
}

/**
 * WebPage do destino. O `about` so REFERENCIA o TouristDestination de topo
 * (mesmo @id) — os dados do destino moram num bloco so, sem duas versoes
 * diferentes do mesmo lugar na pagina.
 */
export function buildDestinoWebPage({ name, description, url, destinoNome }) {
  if (!name || !url) return null;
  const abs = absUrl(url);
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name,
    description: description || undefined,
    url: abs,
    inLanguage: "pt-BR",
    isPartOf: { "@id": `${SITE_URL}/#website` },
    about: { "@type": "TouristDestination", "@id": `${abs}#destino`, name: String(destinoNome || name) },
  };
}

// ---------------------------------------------------------------------------
// Paginas-indice (/voos, /destinos): CollectionPage com ItemList das entradas
// REAIS do catalogo (posicao, nome e URL absoluta). Sem preco, sem avaliacao.
// isPartOf aponta para o WebSite da home por @id — nao repetimos o bloco
// WebSite inteiro em cada indice.
// ---------------------------------------------------------------------------

export function buildCollectionPage({ name, description, url, items }) {
  if (!name || !url) return null;
  const lista = (Array.isArray(items) ? items : []).filter((it) => it && it.name && it.url);
  const page = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: String(name),
    url: absUrl(url),
    inLanguage: "pt-BR",
    isPartOf: { "@id": `${SITE_URL}/#website` },
  };
  if (description) page.description = String(description);
  if (lista.length) {
    page.mainEntity = {
      "@type": "ItemList",
      numberOfItems: lista.length,
      itemListElement: lista.map((it, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: String(it.name),
        url: absUrl(it.url),
      })),
    };
  }
  return page;
}

// ---------------------------------------------------------------------------
// Guia/roteiro (/guias/:slug): TouristDestination + FAQPage montados SO com o
// que o guia publica (breadcrumb, resumo, linhas de "meta" como Duração e
// Melhor época, e o conselho de hospedagem). O campo `preco` do guia nunca
// entra aqui.
// ---------------------------------------------------------------------------

function metaDoGuia(g, re) {
  const m = (Array.isArray(g && g.meta) ? g.meta : []).find((x) => x && re.test(String(x.k || "")));
  return m ? semPreco(String(m.v || "")) : "";
}

export function buildGuiaDestination(g) {
  if (!g || !g.id) return null;
  const nome = g.breadcrumb || g.titulo;
  if (!nome) return null;
  const abs = absUrl(`/guias/${encodeURIComponent(g.id)}`);
  const dest = {
    "@context": "https://schema.org",
    "@type": "TouristDestination",
    "@id": `${abs}#destino`,
    name: String(nome),
    url: abs,
  };
  const desc = semPreco(g.resumo || "");
  if (desc) dest.description = desc;
  return dest;
}

export function buildGuiaFaq(g) {
  if (!g || !g.id) return null;
  const nome = g.breadcrumb || g.titulo;
  if (!nome) return null;
  const epoca = metaDoGuia(g, /melhor\s+[ée]poca/i);
  const duracao = metaDoGuia(g, /dura[çc][ãa]o/i);
  const base = metaDoGuia(g, /^base/i);
  const hosp = g.hospedagem && g.hospedagem.texto ? semPreco(String(g.hospedagem.texto)) : "";
  const ondeFicar = hosp || (base ? `O roteiro usa ${base} como base.` : "");
  return faqPage([
    epoca ? { q: `Qual a melhor época para ir ${comPreposicao("a", nome, g.artigo)}?`, a: `Segundo este roteiro: ${epoca}.` } : null,
    duracao ? { q: `Quantos dias tem o roteiro ${comPreposicao("de", nome, g.artigo)}?`, a: `${duracao}, organizado dia a dia nesta página.` } : null,
    ondeFicar ? { q: `Onde ficar ${comPreposicao("em", nome, g.artigo)}?`, a: ondeFicar } : null,
  ]);
}
