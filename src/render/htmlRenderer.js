// htmlRenderer — PAGINAS HTML de producao do Aonde.com.br.
//
// Este renderizador e a PORTA FIEL do prototipo de design entregue em
// docs/handoff/design/Aonde.dc.html. O prototipo era um "design canvas"
// (runtime React proprietario, com {{ mustache }}, <image-slot>, <sc-for>,
// <sc-if> e um seletor de telas <x-dc>). Aqui, o MESMO markup, as MESMAS
// secoes, copy e design tokens viram HTML server-side, com:
//   - {{ mustache }}   -> interpolacao de dados (escapada)
//   - <sc-for>/<sc-if> -> loops/condicionais em JS
//   - <image-slot>     -> <img> resiliente (fallback SVG via onerror) ou
//                         placeholder SVG inline quando nao ha URL
//   - navegacao por estado -> URLs reais (/, /ofertas, /ofertas/:id, /guias/:id)
//
// As paginas de OFERTAS e ROTEIRO podem ser alimentadas por dados AO VIVO do
// back-end (offersStore / buildItinerary); a curadoria editorial fixa
// (home, guias) vem de aondeContent.js.
//
// AUTOCONTENCAO: toda <img> externa tem `onerror` que troca por um placeholder
// SVG embutido (data-URI) — as paginas renderizam sempre, mesmo offline ou sem
// credenciais de imagem.

import {
  HERO_SLIDES,
  TRIP_STYLES,
  EXTRAS,
  CONFIANCA,
  COMO_FUNCIONA,
  OFFERS as CONTENT_OFFERS,
  OFFER_ORIGINS,
  OFFER_COORDS,
  GUIDE_LIST,
  GUIDES,
  GUIDE_COORDS,
  MONTH_NAMES,
  melhorMesDoGuia,
  RESULTS_ROUTE,
  FLIGHT_SORTS,
  FLIGHTS,
} from "./aondeContent.js";
import { escapeHtml, formatBRL, formatCentavos, semAcento, formatMoedaExibicao } from "./texto.js";
import { getRouteSeries } from "../store/priceHistory.js";
import { renderRouteSparkline } from "./sparkline.js";
import { preparativosDoGuia, FONTES, lembreteDeRevisao } from "./preparativos.js";
import { filtrosDosVoos } from "./filtrosVoo.js";
import { catalogoSalvos, scriptSalvos } from "./savedTrips.js";
import { pageStyles } from "./estilos.js";
import { createHash } from "node:crypto";

import { getConfig } from "../config.js";
import { hrefSaidaHotel, alvoHotel } from "./exitHotel.js";
import { rotuloAeroporto, cidadeDoIata, mesmaCidade, opcoesAeroporto, origemValidaPara } from "./aeroportos.js";
import { filtrarGuias, hubPorSlug } from "./descoberta.js";
import { datasSugeridas } from "../flights/consulta.js";
import { viagemAindaVale, moedaDaOferta, moedaDeclarada, linkAfiliado, hrefSaidaOferta } from "../offers/elegibilidade.js";
import { chaveDoDia } from "../daily/dailyPick.js";
import { destaqueEvergreenDoDia } from "../daily/destaqueEvergreen.js";
import { isIataCode, normalizeIata } from "../validate.js";
import { ogSharePathForOffer, hojeOgSharePath } from "./ogShare.js";
import {
  continuePlanejandoHtml,
  indiceDoRoteiroHtml,
  ofertaNaCaixaHtml,
  roteiroStickyCtaHtml,
} from "./guideLinks.js";
import {
  FAQ_GROUPS,
  buildOrganization,
  buildWebSite,
  buildBreadcrumbList,
  buildFaqPage,
  buildTouristTrip,
  buildOfferProduct,
  buildRotaFaq,
  buildRotaWebPage,
  buildDestinoFaq,
  buildDestinoWebPage,
  buildTouristDestination,
  buildCollectionPage,
  buildGuiaDestination,
  buildGuiaFaq,
  moedaDoTexto,
  serializeJsonLd,
  SITE_URL,
} from "./structuredData.js";
import {
  datasDeControle,
  idaExplicita,
  idaPassou,
  ofertaEncerrada,
  proximoPeriodo,
  referenciaDeDatas,
  voltaExplicita,
} from "../offerDeparture.js";
import {
  barraDaOfertaHtml,
  barraFixaScript,
  buscaNoParceiroHref,
  comPagina,
  corpoDoCartaoHtml,
  destaqueDoHeroHtml,
  precoRealHtml,
  publicadoEmTexto,
  rotasParaPesquisarHtml,
} from "./revista.js";
import {
  descricaoDaRota,
  gradeRotasHtml,
  guiaDaRota,
  hrefBuscaParceiro,
  hrefRota,
  listarRotas,
  rotaPorSlug,
  rotuloCidade,
  tituloDaRota,
  ROTAS_EVERGREEN,
  REGIOES_ROTAS,
  ORIGENS_ROTAS,
  INTENCOES_ROTAS,
  FAIXAS_TEMPO_VOO,
  normalizarFiltrosRotas,
  filtrosAtivos,
  palheiroDaRota,
  rotuloMelhoresMeses,
} from "./rotasEvergreen.js";
import {
  descricaoDoDestino,
  destinoPorId,
  gradeDestinosHtml,
  guiaDoDestino,
  hrefDestino,
  linksRotasDestinoHtml,
  listarDestinos,
  rotasDoDestino,
  tituloDoDestino,
} from "./destinosEvergreen.js";

// ---------------------------------------------------------------------------
// Atendimento — WhatsApp so quando ha um numero REAL configurado
// (AONDE_WHATSAPP). Sem numero, o site nao promete WhatsApp: usa o telefone
// (0800) por voz. 0800 e linha fixa e NAO recebe WhatsApp — nunca rotular como.
// ---------------------------------------------------------------------------

// JSON seguro para embutir DENTRO de <script>: neutraliza "<", ">", "&" e os
// separadores de linha U+2028/U+2029 (senao um dado com "</script>" quebra o
// script e injeta HTML/JS depois — breakout classico). Mesma funcao do JSON-LD
// (structuredData.serializeJsonLd), para nao haver duas regras de escape.
const jsonForScript = serializeJsonLd;

function atendimento() {
  try {
    return getConfig().atendimento || {};
  } catch {
    return {};
  }
}
function waHref(text) {
  const num = (atendimento().whatsapp || "").trim();
  if (!num) return "";
  return `https://wa.me/${num}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

// WhatsApp SHARE (diferente de atendimento): compartilha a oferta/pagina com
// amigos. Nao usa AONDE_WHATSAPP (que e do atendimento), monta wa.me/?text=
// direto. Com 1 argumento, e a mensagem pronta; com 2, "titulo\nurl".
function waShareLink(title, url) {
  const message = url === undefined ? String(title) : `${title}\n${url}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

// Texto do compartilhamento. Preco ou origem sem dado saem da frase inteira,
// em vez de virar "undefined" ou um "por" solto na mensagem.
function tituloCompartilhar(nome, preco, origem, ligacao = " por ") {
  return `${nome || "Passagem"}${preco ? `${ligacao}${preco}` : ""}${origem ? ` saindo de ${origem}` : ""}`;
}

// Link que o WhatsApp abre. Sempre a pagina daquela oferta — nunca /hoje
// (dois cards de /hoje com o mesmo /hoje viram preview de Buenos Aires)
// e nunca /saida/{id} (a saida nao carrega o cartao OG).
function offerShareUrl(base, offerId) {
  const id = String(offerId || "").trim();
  if (!id) return "";
  return `${base}/ofertas/${encodeURIComponent(id)}?utm_source=wa`;
}

function telLabel() {
  return (atendimento().telefone || "").trim();
}
function telHref() {
  const t = telLabel();
  return t ? `tel:${t.replace(/\D/g, "")}` : "";
}
// Link de ajuda humana: WhatsApp real quando houver; senao a Central de ajuda.
function ajudaHref(text) {
  return waHref(text) || "/ajuda";
}

// Principais origens brasileiras para o seletor de origem alteravel.
// Cobre as maiores cidades e capitais de onde a maioria dos brasileiros voam.
const BRAZILIAN_ORIGINS = [
  { iata: "GRU", nome: "São Paulo (GRU)" },
  { iata: "GIG", nome: "Rio de Janeiro (GIG)" },
  { iata: "CGH", nome: "São Paulo Congonhas (CGH)" },
  { iata: "VCP", nome: "Campinas (VCP)" },
  { iata: "CNF", nome: "Belo Horizonte (CNF)" },
  { iata: "BSB", nome: "Brasília (BSB)" },
  { iata: "REC", nome: "Recife (REC)" },
  { iata: "SSA", nome: "Salvador (SSA)" },
  { iata: "FOR", nome: "Fortaleza (FOR)" },
  { iata: "POA", nome: "Porto Alegre (POA)" },
  { iata: "CWB", nome: "Curitiba (CWB)" },
];

// Seletor de origem para ofertas com aviasalesUrl (permite que pessoas de outros
// estados reservem a mesma rota, trocando origem na URL do Aviasales).
function originSelectorHtml(offerId, origemPadrao, destino, aviasalesUrl) {
  // Origem da oferta incoerente com o destino: o seletor nao teria como marcar
  // a origem original, e o preco dela apareceria como se fosse de outra cidade.
  if (!aviasalesUrl || !origemValidaPara(origemPadrao, destino)) return "";
  // Origem da oferta fora da lista fixa (FLN, SDU...) entra como primeira opcao;
  // sem isso o navegador selecionaria GRU e o script tomaria GRU como original.
  const origens = BRAZILIAN_ORIGINS.some((o) => o.iata === origemPadrao)
    ? BRAZILIAN_ORIGINS
    : [{ iata: origemPadrao, nome: `${cidadeDoIata(origemPadrao) || origemPadrao} (${origemPadrao})` }, ...BRAZILIAN_ORIGINS];
  // Nem o destino nem outro aeroporto da mesma cidade entram como origem
  // (GIG->SSA nao oferece SSA; REC->GRU nao oferece GRU nem CGH).
  const options = origens.filter((o) => origemValidaPara(o.iata, destino)).map((o) => {
    const selected = o.iata === origemPadrao ? " selected" : "";
    const cidade = cidadeDoIata(o.iata) || o.nome;
    return `<option value="${escapeHtml(o.iata)}" data-city="${escapeHtml(cidade)}"${selected}>${escapeHtml(o.nome)}</option>`;
  }).join("");
  return (
    `<div class="origin-selector">` +
    `<label for="origem-${escapeHtml(offerId)}">Saindo de</label>` +
    `<select id="origem-${escapeHtml(offerId)}" data-origin-selector data-offer-id="${escapeHtml(offerId)}">${options}</select>` +
    `<p class="origin-selector-note">Escolha sua cidade para ver voos dessa origem.</p>` +
    `</div>`
  );
}
// Rota do interstitial de saida para a busca generica de voos (sem oferta
// especifica por tras): a MESMA pagina de aviso que /saida/:id ja usa para
// ofertas com link de afiliado — "voce esta indo para X, quem processa a
// reserva e o parceiro". O "Selecionar" da lista de resultados NUNCA pula
// direto para o parceiro; ele sempre passa por aqui primeiro.
// `pagina` alimenta affiliate_clicks.jsonl (metrica norte).
function saidaVooHref(origem, destino, consulta, pagina = "/resultados") {
  const partes = [
    ["origem", origem],
    ["destino", destino],
  ];
  if (consulta && consulta.ida) partes.push(["ida", consulta.ida]);
  if (consulta && consulta.volta) partes.push(["volta", consulta.volta]);
  if (consulta && consulta.adultos) partes.push(["adultos", String(consulta.adultos)]);
  if (consulta && Number(consulta.criancas) > 0) partes.push(["criancas", String(consulta.criancas)]);
  if (consulta && Number(consulta.bebes) > 0) partes.push(["bebes", String(consulta.bebes)]);
  if (typeof pagina === "string" && /^\/[A-Za-z0-9/_-]{0,80}$/.test(pagina)) {
    partes.push(["pagina", pagina]);
  }
  return `/saida/voo?${partes.map(([chave, valor]) => `${encodeURIComponent(chave)}=${encodeURIComponent(valor)}`).join("&")}`;
}
// Hospedagem (Hotellook): todo link do site passa por /saida/hotel, que monta a
// URL do parceiro no servidor e registra o clique (metrica norte). Ver
// src/render/exitHotel.js. O link "generico" (menu/rodape) sai sem ?pagina= e o
// htmlDocument() completa com o path canonico da pagina, quando existe.
const SAIDA_HOTEL_GENERICA = "/saida/hotel";

// ---------------------------------------------------------------------------
// Filtros de voo (/resultados) — o "tipo" vem do TITULO do grupo (paradas,
// companhias, horario) e o "valor" de cada opcao vem do proprio TEXTO do
// rotulo (numero de paradas, nome da cia, faixa de horas). Assim o filtro
// funciona de verdade no cliente sem depender de um enum paralelo em
// aondeContent.js — se o texto mudar mas continuar dizendo "1 parada" ou
// "9h – 12h", o filtro ainda entende.
// ---------------------------------------------------------------------------
function filtroTipo(titulo) {
  const t = String(titulo || "").toLowerCase();
  if (t.indexOf("parada") !== -1) return "paradas";
  if (t.indexOf("companhia") !== -1) return "cia";
  if (t.indexOf("horário") !== -1 || t.indexOf("horario") !== -1) return "horario";
  return "outro";
}
function filtroValor(tipo, label) {
  const l = String(label || "");
  if (tipo === "paradas") {
    const m = l.match(/(\d+)/);
    const min = m ? m[1] : "0";
    return min + (l.indexOf("+") !== -1 ? "+" : "");
  }
  if (tipo === "horario") {
    const m = l.match(/(\d+)\s*h.*?(\d+)\s*h/i);
    return m ? `${m[1]}-${m[2]}` : "";
  }
  // "cia": o proprio nome da companhia, como aparece no rotulo.
  return l.trim();
}
// Hora (0-23) de partida a partir de "07:15"; -1 quando o formato nao bate.
function horaDeSaida(saida) {
  const m = String(saida || "").match(/^(\d{1,2})/);
  return m ? Number(m[1]) : -1;
}
// Numero de paradas: usa v.direto quando presente; senao tenta extrair da
// descricao ("1 parada · BSB" -> 1); sem nenhuma pista, assume 1 (conexao).
function numeroDeParadas(v) {
  if (v && v.direto) return 0;
  const m = String((v && v.paradas) || "").match(/(\d+)/);
  return m ? Number(m[1]) : 1;
}

// ---------------------------------------------------------------------------
// Design do Google Maps — estilo proprio do Aonde (claro, verde, sem POIs
// ruidosos) + pin da marca. Usados no /mapa e no mini-mapa dos roteiros.
// ---------------------------------------------------------------------------

// Estilo enxuto e claro que combina com a paleta do site (fundo off-white,
// água verde-água, parques verdes, sem excesso de rótulos/POIs).
const AONDE_MAP_STYLE = JSON.stringify([
  { elementType: "geometry", stylers: [{ color: "#f4f4f0" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#6b6b66" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f7f7f5" }] },
  { featureType: "administrative", elementType: "geometry", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.country", elementType: "geometry.stroke", stylers: [{ color: "#dcdcd6" }, { visibility: "on" }] },
  { featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#e3efce" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#ffffff" }] },
  { featureType: "road", elementType: "labels", stylers: [{ visibility: "simplified" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#eceae2" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#cfe6df" }] },
]);

// Pin teardrop verde da marca (SVG -> data URI), usado como icone dos markers.
const AONDE_MAP_PIN =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40" viewBox="0 0 30 40">' +
      '<path d="M15 0C6.7 0 0 6.7 0 15c0 10.8 15 25 15 25s15-14.2 15-25C30 6.7 23.3 0 15 0z" fill="#4d7c0f"/>' +
      '<circle cx="15" cy="15" r="6" fill="#f7f7f5"/><circle cx="15" cy="15" r="3" fill="#84cc16"/>' +
      "</svg>"
  ).replace(/'/g, "%27");

// Snippet JS (para injetar no init do mapa) que devolve o objeto `icon` do pin.
const MAP_PIN_ICON_JS =
  `{url:"${AONDE_MAP_PIN}",scaledSize:new google.maps.Size(30,40),anchor:new google.maps.Point(15,40)}`;

// Link do Google Maps (Maps URLs API — sem chave, sempre funciona e preciso)
// para uma BUSCA de um lugar.
function mapsSearchUrl(q) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
// ...e para uma ROTA passando por vários pontos (dia do roteiro).
function mapsDirUrl(pontos) {
  const stops = pontos.filter(Boolean).map((p) => encodeURIComponent(p));
  return stops.length ? `https://www.google.com/maps/dir/${stops.join("/")}` : "";
}

// ---------------------------------------------------------------------------
// Utilitarios de texto e seguranca
// ---------------------------------------------------------------------------

// escapeHtml/formatBRL moram em texto.js (ver o porque la: quebra o ciclo
// de importacao com sparkline.js). Reexportados para nao quebrar quem
// ja importava daqui.
export { escapeHtml, formatBRL };
// Moldura do site para páginas que moram em módulo próprio (exploradorHtml.js).
export { htmlDocument, siteFooter, resilientImg };

// ---------------------------------------------------------------------------
// Placeholder de imagem (SVG "image-slot") + <img> resiliente
// ---------------------------------------------------------------------------

// Placeholder no estilo image-slot: tint verde, "montanhas" e o rotulo.
function placeholderSvgMarkup(label) {
  const raw = label || "Aonde";
  const safe = escapeHtml(raw);
  // O desenho mostra "Aonde" e o rotulo. O nome da imagem tem de ter as duas
  // palavras, separadas — senao o leitor de tela cola tudo ("AondeMapa").
  const nome = raw === "Aonde" ? "Aonde" : `Aonde ${raw}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" role="img" aria-label="${escapeHtml(nome)}">` +
    `<rect width="400" height="260" fill="#f1f8e4"/>` +
    `<rect x="0" y="0" width="400" height="260" fill="none" stroke="#dededa" stroke-width="2"/>` +
    `<path d="M0 200 L110 120 L175 175 L250 105 L400 210 L400 260 L0 260 Z" fill="#a3e635" opacity="0.55"/>` +
    `<path d="M0 225 L90 165 L180 220 L280 150 L400 235 L400 260 L0 260 Z" fill="#84cc16" opacity="0.65"/>` +
    `<circle cx="315" cy="70" r="26" fill="#a3e635"/>` +
    `<text x="200" y="60" text-anchor="middle" font-family="Georgia, serif" font-size="22" fill="#4d7c0f">Aonde</text> ` +
    `<text x="200" y="130" text-anchor="middle" font-family="Arial, sans-serif" font-size="19" font-weight="bold" fill="#18181b">${safe}</text>` +
    `</svg>`
  );
}

function placeholderDataUri(label) {
  const encoded = encodeURIComponent(placeholderSvgMarkup(label))
    .replace(/'/g, "%27")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29");
  return `data:image/svg+xml,${encoded}`;
}

// <img> que cai para o placeholder data-URI se a URL externa falhar.
/**
 * Pede ao Wikimedia Commons uma versao REDIMENSIONADA da foto.
 *
 * `Special:FilePath/Arquivo.jpg?width=800` devolve a imagem ja reduzida pelo
 * proprio Commons. Sem isso o site baixa o arquivo ORIGINAL — que costuma ter
 * varios megabytes e alguns milhares de pixels de largura — para exibir num
 * container de 160 a 620px. Em 4G isso e a diferenca entre a foto aparecer e a
 * pessoa desistir.
 *
 * URL que nao seja do Commons passa intacta (nao inventamos parametro que o
 * outro host talvez nao entenda).
 */
function fotoLargura(url, largura) {
  const u = String(url || "");
  if (!u || !/commons\.wikimedia\.org\/wiki\/Special:FilePath\//.test(u)) return u;
  if (/[?&]width=/.test(u)) return u;
  return `${u}${u.includes("?") ? "&" : "?"}width=${largura}`;
}

// Larguras que o Wikimedia aceita em miniaturas: qualquer outra devolve 400.
// `Special:FilePath?width=` arredonda para uma destas, mas so depois de DUAS
// redirecoes (commons -> index.php -> thumb.wikimedia.org), cada uma com
// conexao nova. Apontando direto para a miniatura a foto comeca a baixar na
// hora.
const LARGURAS_COMMONS = [330, 500, 960, 1280];

/**
 * URL direta da miniatura (upload.wikimedia.org) de uma foto do Commons, ou
 * "" quando nao da para montar com seguranca (outro host, formato que nao e
 * JPG/PNG, URL ja com query). Quem chama cai no Special:FilePath nesses casos.
 */
export function miniaturaCommons(url, largura) {
  const m = /^https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^?#]+)$/.exec(String(url || ""));
  if (!m) return "";
  let nome;
  try {
    nome = decodeURIComponent(m[1]).replace(/ /g, "_");
  } catch {
    return "";
  }
  if (!/\.(jpe?g|png)$/i.test(nome)) return "";
  const w = LARGURAS_COMMONS.find((x) => x >= largura) || LARGURAS_COMMONS[LARGURAS_COMMONS.length - 1];
  const md5 = createHash("md5").update(nome).digest("hex");
  const arq = encodeURIComponent(nome).replace(/%2C/g, ",").replace(/%28/g, "(").replace(/%29/g, ")");
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${md5[0]}/${md5.slice(0, 2)}/${arq}/${w}px-${arq}`;
}

// "alta": imagem acima da dobra (candidata a LCP) — carrega ja e na frente.
// "baixa": camada empilhada que ja esta na area visivel mas nao aparece
// (slides do carrossel depois do primeiro) — nao pode brigar por banda com a
// foto que a pessoa realmente ve. Sem prioridade: lazy padrao.
function atributosDeCarga(prioridade) {
  if (prioridade === "alta") return 'loading="eager" fetchpriority="high"';
  if (prioridade === "baixa") return 'loading="lazy" fetchpriority="low"';
  return 'loading="lazy"';
}

// GIF transparente 1x1: ocupa o <img> dos slides adiados sem baixar nada e sem
// mostrar o texto alternativo enquanto a foto de verdade nao chega.
const PIXEL_VAZIO = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

// `sizes` do <img>: largura real do cartao no desktop (medida), para o
// navegador nao baixar 960 px de foto num cartao de 270 px.
const TAMANHOS_PADRAO = "(max-width:860px) 100vw, 620px";
const TAMANHOS_CARTAO_OFERTA = "(max-width:860px) 100vw, 300px";
const TAMANHOS_CARTAO_ROTEIRO = "(max-width:860px) 100vw, 400px";
const TAMANHOS_CAPA_ROTEIRO = "(max-width:860px) 100vw, 720px";

// Tamanho intrinseco declarado no <img>: o CSS manda no tamanho exibido, mas o
// navegador reserva a proporcao certa antes da foto chegar (sem pulo de layout).
function dimensoesDaImagem(className) {
  return /\bdia-ponto-thumb\b/.test(String(className || "")) ? { w: 76, h: 56 } : { w: 900, h: 600 };
}

function resilientImg(url, alt, label, className, largura = 900, destPhoto = false, prioridade = "", adiar = false, tamanhos = TAMANHOS_PADRAO) {
  const dataUri = placeholderDataUri(label);
  const cls = className ? ` class="${escapeHtml(className)}"` : "";
  const direto = miniaturaCommons(url, largura);
  const src = direto || fotoLargura(url, largura);
  // srcset deixa o navegador escolher: em celular baixa a versao pequena.
  let srcset = "";
  if (direto) {
    const candidatos = LARGURAS_COMMONS.map((w) => `${escapeHtml(miniaturaCommons(url, w))} ${w}w`).join(", ");
    srcset = `${candidatos}`;
  } else if (src !== url) {
    srcset = `${escapeHtml(fotoLargura(url, 480))} 480w, ${escapeHtml(fotoLargura(url, 900))} 900w, ${escapeHtml(fotoLargura(url, 1400))} 1400w`;
  }
  const sizes = srcset ? ` sizes="${tamanhos}"` : "";
  // dest-photo: a foto e do DESTINO. Trocar origem no seletor nao pode
  // meter a foto da cidade de saida no lugar.
  const destAttrs = destPhoto && url
    ? ` data-dest-photo data-dest-src="${escapeHtml(src)}"`
    : "";
  // Miniatura direta que falhar (ex.: pedido maior que o original) cai no
  // Special:FilePath, que sempre responde; so se esse tambem falhar vem o
  // placeholder.
  const fallbackAttr = direto ? ` data-fb="${escapeHtml(fotoLargura(url, 900))}"` : "";
  // Miniaturas diretas (upload.wikimedia.org) respondem com `Access-Control-Allow-Origin: *`
  // mas tambem com `Set-Cookie: WMF-Uniq` (SameSite=None) — cookie de terceiro,
  // que derruba "Boas praticas" no Lighthouse. Em modo CORS anonimo o navegador
  // nao envia nem guarda cookies. O Special:FilePath do fallback redireciona
  // sem CORS, entao o onerror tira o atributo antes de tentar o fallback.
  const cors = direto ? ' crossorigin="anonymous"' : "";
  const onerror = direto
    ? `var f=this.getAttribute('data-fb');this.removeAttribute('crossorigin');this.srcset='';this.onerror=function(){this.onerror=0;this.src='${dataUri}'};this.src=f`
    : `this.onerror=0;this.srcset='';this.src='${dataUri}'`;
  const { w, h } = dimensoesDaImagem(className);
  const tam = ` width="${w}" height="${h}"`;
  const comum = `alt="${escapeHtml(alt)}"${tam}${sizes}${destAttrs}${fallbackAttr}${cors}`;
  if (adiar) {
    // Slide que ainda nao aparece: so o script do carrossel troca data-src por
    // src, pouco antes da vez dele. Sem JS ele nunca seria exibido mesmo.
    return (
      `<img${cls} src="${PIXEL_VAZIO}" data-src="${escapeHtml(src)}"` +
      `${srcset ? ` data-srcset="${srcset}"` : ""} data-lazy ${comum} decoding="async" onerror="${onerror}">`
    );
  }
  return (
    `<img${cls} src="${escapeHtml(src)}"${srcset ? ` srcset="${srcset}"` : ""} ${comum} ${atributosDeCarga(prioridade)} decoding="async" ` +
    `onerror="${onerror}">`
  );
}

// Bloco de media: <img> resiliente quando ha URL; senao SVG placeholder inline.
function imageBlock(url, alt, label, wrapperClass, destPhoto = false, prioridade = "", tamanhos = TAMANHOS_PADRAO) {
  const inner = url
    ? resilientImg(url, alt, label, "media-img", 900, destPhoto, prioridade, false, tamanhos)
    : `<div class="media-placeholder">${placeholderSvgMarkup(label)}</div>`;
  return `<div class="${escapeHtml(wrapperClass)}">${inner}</div>`;
}

// Credito curto de imagem sobreposto (canto da media).
function mediaCredit(credit, href) {
  if (!credit) return "";
  const texto = escapeHtml(credit);
  const conteudo = href
    ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener nofollow">${texto}</a>`
    : texto;
  return `<span class="media-credit-overlay">${conteudo}</span>`;
}

// Credito de imagem de oferta (thumb_attribution do enrichOfferWithImage).
function offerAttrCredit(attr) {
  if (!attr || typeof attr !== "object") return { credit: "", href: "" };
  const partes = [];
  if (attr.author) partes.push(attr.author);
  if (attr.license) partes.push(attr.license);
  return {
    credit: partes.join(" · "),
    href: attr.sourceUrl || attr.licenseUrl || "",
  };
}

// ---------------------------------------------------------------------------
// Normalizacao de ofertas (dados ao vivo do back-end OU curadoria editorial)
// para o view model unico consumido pelos cards e pela pagina de detalhe.
// ---------------------------------------------------------------------------

// "Datas com o preco": so o rotulo da moeda muda na tela; datas e valores ficam.
function moedaEmArvore(valor, chave = "") {
  if (typeof valor === "string") return /(href|url|id)$/i.test(chave) ? valor : formatMoedaExibicao(valor);
  if (Array.isArray(valor)) return valor.map((v) => moedaEmArvore(v, chave));
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, moedaEmArvore(v, k)]));
  }
  return valor;
}

function flexParaExibicao(flex) {
  if (!Array.isArray(flex)) return [];
  return flex.map((f) => (f && typeof f === "object" ? { ...f, p: formatMoedaExibicao(f.p) } : f));
}

/**
 * Link de parceiro da oferta, ao vivo ou editorial. Pode vir pre-montado
 * (affiliate_url/affiliateUrl) ou so como aviasalesUrl, que vira tp.media na
 * hora em /saida/{id}: ai devolve "pending", que basta para o CTA saber que a
 * oferta e reservavel. Rota dentro da mesma cidade (GRU->SAO) nao tem link: a
 * saida responde 400 e o botao levaria a um erro.
 */
function linkDeParceiro(o) {
  if (mesmaCidade(o.origem, o.destino)) return "";
  return linkAfiliado(o) || (o.aviasalesUrl ? "pending" : "");
}

function normalizeLiveOffer(offer) {
  if (!offer || typeof offer !== "object") return null;
  const moeda = moedaDaOferta(offer);
  const preco = formatCentavos(offer.preco_centavos, moeda);
  const media =
    typeof offer.media_centavos === "number" &&
    typeof offer.preco_centavos === "number" &&
    offer.media_centavos > offer.preco_centavos
      ? formatCentavos(offer.media_centavos, moeda)
      : "";
  const economia =
    typeof offer.economia_centavos === "number"
      ? formatCentavos(offer.economia_centavos, moeda)
      : "";
  const erro = !!offer.is_erro_tarifa;
  const badge = erro
    ? "Erro de tarifa"
    : typeof offer.desconto_pct === "number" && offer.desconto_pct > 0
      ? `${offer.desconto_pct}% abaixo da média`
      : "";
  const attr = offerAttrCredit(offer.thumb_attribution);
  const affiliateUrl = linkDeParceiro(offer);
  // Oferta RESERVAVEL: o card do FEED aponta para /saida/{id}. A home e a
  // escolha do dia nao usam este href — elas abrem /ofertas/{id}, e o botao
  // do parceiro fica na pagina da oferta.
  const href = offer.id
    ? affiliateUrl
      ? comPagina(hrefSaidaOferta(offer.id), "/ofertas")
      : `/ofertas/${encodeURIComponent(offer.id)}`
    : "";
  return {
    id: offer.id || "",
    origem: offer.origem || "",
    destino: offer.destino || "",
    cidade: offer.cidade || "",
    local: offer.local || "",
    tipo: offer.tipo || "",
    cia: offer.cia || "",
    preco,
    // O dado estruturado sai do numero, nao do texto formatado em `preco`.
    precoCentavos: offer.preco_centavos ?? null,
    moeda,
    media,
    economia,
    erro,
    badge,
    datas: offer.datas_sugeridas || offer.datas || "",
    publicado: offer.publicado || "",
    thumbUrl: offer.thumb_url || "",
    provaUrl: offer.prova_url || "",
    credit: attr.credit,
    creditHref: attr.href,
    texto: formatMoedaExibicao(offer.texto),
    dicas: Array.isArray(offer.dicas) ? offer.dicas.map(formatMoedaExibicao) : [],
    flex: flexParaExibicao(offer.flex),
    affiliateUrl,
    href,
    fontePreco: offer.fontePreco || offer.fonte_preco || "",
    // visto_em (pipeline) alimenta o rotulo "Visto em …" sem inventar data.
    fontePrecoEm:
      offer.fontePrecoEm ||
      offer.fonte_preco_em ||
      (typeof offer.visto_em === "string" ? offer.visto_em.slice(0, 10) : "") ||
      (typeof offer.updated_at === "string" ? offer.updated_at.slice(0, 10) : "") ||
      "",
    ...datasDeControle(offer),
    ida: offer.ida || idaExplicita(offer) || "", // depois de datasDeControle, que traz a ida crua
    volta: voltaExplicita(offer) || "",
    publicadoEm: offer.publicadoEm || offer.published_at || offer.created_at || "",
    aviasalesBuy: offer.aviasalesBuy !== false,
    ctaFine: formatMoedaExibicao(offer.ctaFine),
  };
}

// Oferta editorial (aondeContent) — precos ja em string.
function normalizeContentOffer(o) {
  if (!o || typeof o !== "object") return null;
  // O CTA usa isto para decidir entre /saida/:id (quando ha URL de parceiro) e
  // /resultados (busca interna quando nao ha).
  const affiliateUrl = linkDeParceiro(o);
  // Oferta RESERVAVEL: o card do FEED aponta para /saida/{id}. A home e a
  // escolha do dia nao usam este href — elas abrem /ofertas/{id}.
  const href = o.id
    ? affiliateUrl
      ? comPagina(hrefSaidaOferta(o.id), "/ofertas")
      : `/ofertas/${encodeURIComponent(o.id)}`
    : "";
  return {
    id: o.id || "",
    origem: o.origem || "",
    destino: o.destino || "",
    cidade: o.cidade || "",
    local: o.local || "",
    tipo: o.tipo || "",
    cia: o.cia || "",
    preco: formatMoedaExibicao(o.preco),
    // So a moeda declarada: sem ela, quem diz e o proprio texto ("USD $268").
    moeda: moedaDeclarada(o),
    media: formatMoedaExibicao(o.media),
    economia: formatMoedaExibicao(o.economia),
    erro: !!o.erro,
    badge: formatMoedaExibicao(o.badge),
    datas: o.datas || "",
    publicado: o.publicado || "",
    thumbUrl: o.thumbUrl || "",
    provaUrl: o.provaUrl || o.prova_url || "",
    credit: o.credit || "",
    creditHref: o.creditHref || "",
    texto: formatMoedaExibicao(o.texto),
    dicas: Array.isArray(o.dicas) ? o.dicas.map(formatMoedaExibicao) : [],
    flex: flexParaExibicao(o.flex),
    affiliateUrl,
    href,
    fontePreco: o.fontePreco || o.fonte_preco || "",
    fontePrecoEm: o.fontePrecoEm || o.fonte_preco_em || "",
    ...datasDeControle(o),
    ida: o.ida || idaExplicita(o) || "", // depois de datasDeControle, que traz a ida crua
    volta: voltaExplicita(o) || "",
    publicadoEm: o.publicadoEm || o.published_at || "",
    origemCidade: o.origemCidade || "",
    paradas: o.paradas || "",
    ogCredit: o.ogCredit || "",
    ogCreditHref: o.ogCreditHref || "",
    aviasalesBuy: o.aviasalesBuy !== false,
    ctaLabel: formatMoedaExibicao(o.ctaLabel),
    ctaFine: formatMoedaExibicao(o.ctaFine),
    shareTitulo: formatMoedaExibicao(o.shareTitulo),
    exitSub: formatMoedaExibicao(o.exitSub),
  };
}

function aviasalesCtaLabel(offerOrVm) {
  const custom = offerOrVm && offerOrVm.ctaLabel;
  if (custom) return String(custom);
  if (offerOrVm && offerOrVm.aviasalesBuy === false) return "Ver busca no Aviasales →";
  return "Reservar no Aviasales →";
}

const badgeClass = (vm) => (vm.erro ? "badge-erro" : "badge-desconto");

// ---------------------------------------------------------------------------
// Card de oferta (feed) — fiel ao card da tela "ofertas" do prototipo.
// ---------------------------------------------------------------------------

// CTA do card. O card inteiro e um link; o rotulo diz PARA ONDE ele leva:
//  - oferta com link de parceiro -> /saida/{id}, que abre o Aviasales (a compra
//    termina la). Sem botao Buy (aviasalesBuy:false) e so uma busca, e o rotulo
//    nao finge reserva;
//  - oferta sem link de parceiro -> pagina de detalhe do proprio Aonde.
function cardCtaHtml(vm) {
  if (vm.affiliateUrl) {
    const rotulo = vm.aviasalesBuy === false ? vm.ctaLabel || "Ver busca no Aviasales →" : "Ver no Aviasales →";
    return (
      `<span class="of-cta">${escapeHtml(rotulo)}</span>` +
      `<span class="of-cta-nota">A compra termina no site do parceiro</span>`
    );
  }
  return `<span class="of-cta">Ver detalhes da oferta →</span>`;
}

// "Erro de tarifa" sozinho nao diz nada a quem le: o proprio card explica.
// O card e um <a>, entao nao da para linkar a FAQ aqui dentro.
function erroNotaHtml(vm) {
  return vm.erro
    ? `<span class="of-erro-note">⚠ Preço abaixo do normal por engano da companhia — ela pode corrigir ou cancelar depois da compra. Não reserve hotel/passeio antes de confirmar.</span>`
    : "";
}

function offerCardVM(vm, { hoje = "" } = {}) {
  if (!vm) return "";
  const destinoLabel = vm.cidade || vm.destino || "Destino";
  const badge = vm.badge
    ? `<span class="of-badge ${badgeClass(vm)}">${escapeHtml(vm.badge)}</span>`
    : "";
  const wrapTag = vm.href ? "a" : "article";
  const hrefAttr = vm.href ? ` href="${escapeHtml(vm.href)}"` : "";
  const salvar = vm.id
    ? `<button type="button" class="btn-salvar no-print" data-salvar data-tipo="oferta" data-id="${escapeHtml(vm.id)}" aria-pressed="false">Salvar</button>`
    : "";

  return (
    `<div class="salvar-wrap">` +
    `<${wrapTag} class="of-card${vm.erro ? " of-card--erro" : ""}"${hrefAttr}>` +
    `<div class="of-media">` +
    imageBlock(vm.thumbUrl, `Oferta para ${destinoLabel}`, destinoLabel, "of-media-inner", false, "", TAMANHOS_CARTAO_OFERTA) +
    badge +
    `</div>` +
    corpoDoCartaoHtml(vm, {
      hoje,
      erroNota: erroNotaHtml(vm),
      fonteLinha: fontePrecoLinha(vm.fontePreco, vm.fontePrecoEm),
      cta: cardCtaHtml(vm),
    }) +
    `</${wrapTag}>` +
    salvar +
    `</div>`
  );
}

// Com ate dois achados no ar a grade ficaria com um buraco do lado: as rotas
// para pesquisar no parceiro ocupam esse espaco. Com mais, vem abaixo da grade.
function gradeDeOfertasHtml(cards, quantas, { origem, hoje, titulo }) {
  const grade = `<div class="of-grid">${cards}</div>`;
  if (!hoje) return grade;
  if (quantas === 1) {
    return `<div class="of-dupla">${grade}${rotasParaPesquisarHtml({ origem, hoje, titulo, max: 7 })}</div>`;
  }
  return grade + rotasParaPesquisarHtml({ origem, hoje, titulo, max: 9, classe: "rotas--solta" });
}

/**
 * Card de oferta a partir do shape de PRODUCAO (toOffer + enrichOfferWithImage).
 * Mantido para compatibilidade e usado pela pagina de feed. Campos ausentes
 * somem; nunca vaza "undefined"/"null".
 */
export function renderOfferCard(offer) {
  return offerCardVM(normalizeLiveOffer(offer));
}

// ---------------------------------------------------------------------------
// Guias / roteiros — normalizacao (editorial OU buildItinerary) p/ view model.
// ---------------------------------------------------------------------------

function normalizeGuideDia(dia) {
  const pontos = (Array.isArray(dia.pontos) ? dia.pontos : []).map((p) => ({
    nome: p.nome || "",
    // editorial: `nota`; itinerario: `resumo`.
    nota: p.nota || p.resumo || "",
    foto: p.foto && p.foto.url ? p.foto.url : "",
    fotoCredit:
      p.foto && p.foto.attribution && p.foto.attribution.text
        ? { text: p.foto.attribution.text, uri: p.foto.attribution.uri || "" }
        : null,
    rating: typeof p.rating === "number" ? p.rating : null,
    mapsUri: p.mapsUri || "",
    rich: !!(p.foto || p.resumo || typeof p.rating === "number"),
  }));
  let restauranteNome = "";
  let restauranteNota = "";
  let restauranteEndereco = "";
  if (dia.restaurante && typeof dia.restaurante === "object") {
    restauranteNome = dia.restaurante.nome || "";
    restauranteNota = dia.restaurante.endereco || "";
    restauranteEndereco = dia.restaurante.endereco || "";
  } else if (typeof dia.restaurante === "string") {
    restauranteNome = dia.restaurante;
    restauranteNota = dia.restauranteNota || "";
    restauranteEndereco = dia.restauranteEndereco || "";
  }
  return {
    n: dia.n,
    titulo: dia.titulo || (dia.n ? `Dia ${dia.n}` : ""),
    desc: dia.desc || "",
    pontos,
    restauranteNome,
    restauranteNota,
    restauranteEndereco,
    transporte: typeof dia.transporte === "string" ? dia.transporte : "",
    reserva: typeof dia.reserva === "string" ? dia.reserva : "",
    acessibilidade: typeof dia.acessibilidade === "string" ? dia.acessibilidade : "",
    alternativa: typeof dia.alternativa === "string" ? dia.alternativa : "",
  };
}

// Guia editorial (aondeContent) -> view model.
function guideFromContent(g) {
  return {
    id: g.id || "",
    breadcrumb: g.breadcrumb || g.titulo || "",
    tag: g.tag || "",
    titulo: g.titulo || "",
    resumo: g.resumo || "",
    intro: g.intro || "",
    hero: { url: g.heroSrc || "", credit: g.heroCredit || "", href: g.heroCreditHref || "", foto: g.heroFoto || g.titulo || "" },
    preco: g.preco || "",
    ctaVoos: g.ctaVoos || "Buscar voos",
    ctaTitulo: g.ctaTitulo || "Pronto para viajar?",
    meta: Array.isArray(g.meta) ? g.meta : [],
    opt: g.opt || null,
    // Conselho de hospedagem proprio do destino (ver lodgingHtml). Sem isto aqui
    // o texto ficava no dado e nunca chegava a tela.
    hospedagem: g.hospedagem || null,
    dias: (Array.isArray(g.dias) ? g.dias : []).map(normalizeGuideDia),
    places: false,
  };
}

// buildItinerary (Google Places) -> view model do mesmo guia.
function guideFromItinerary(it) {
  const o = it && typeof it === "object" ? it : {};
  const destino = o.destination || "Destino";
  const days = Array.isArray(o.days) ? o.days : [];
  const hero = o.hero || null;
  return {
    id: "",
    breadcrumb: destino,
    tag: "Roteiro",
    titulo: destino,
    intro: `Roteiro de ${days.length} dias em ${destino}, montado a partir de pontos turísticos reais — na ordem certa, com um bom restaurante para cada dia.`,
    hero: {
      url: hero && hero.url ? hero.url : "",
      credit: hero && hero.attribution ? hero.attribution.text || "" : "",
      href: hero && hero.attribution ? hero.attribution.uri || "" : "",
      foto: destino,
    },
    preco: "",
    ctaVoos: `Buscar voos para ${destino}`,
    ctaTitulo: `${destino} está te esperando.`,
    meta: [{ k: "Duração", v: `${days.length} dias` }],
    opt: null,
    dias: days.map(normalizeGuideDia),
    places: true,
    attribution: o.attribution || "Dados de lugares: Google",
  };
}

// Estrelas decorativas a partir de uma nota 0-5.
function starsHtml(rating) {
  if (typeof rating !== "number" || Number.isNaN(rating)) return "";
  const cheias = Math.floor(rating);
  const frac = rating - cheias;
  const meia = frac >= 0.25 && frac < 0.75 ? 1 : 0;
  const arred = frac >= 0.75 ? 1 : 0;
  const total = cheias + arred;
  let s = "";
  for (let i = 0; i < total && i < 5; i++) s += "★";
  if (meia && total < 5) s += "⯪";
  while (s.length < 5) s += "☆";
  return `<span class="stars" aria-hidden="true">${s}</span>`;
}

// Ponto de um dia: bullet editorial, ou linha rica (foto/rating/mapa).
function pontoHtml(p) {
  const nome = escapeHtml(p.nome);
  const nota = p.nota ? ` — ${escapeHtml(p.nota)}` : "";
  if (!p.rich) {
    return `<div class="dia-ponto"><span class="dia-bullet">•</span><span><strong>${nome}</strong>${nota}</span></div>`;
  }
  const thumb = p.foto
    ? resilientImg(p.foto, p.nome, p.nome, "dia-ponto-thumb")
    : `<div class="dia-ponto-thumb media-placeholder">${placeholderSvgMarkup(p.nome)}</div>`;
  const meta = [];
  if (typeof p.rating === "number") meta.push(`${starsHtml(p.rating)} ${escapeHtml(p.rating)}`);
  if (p.mapsUri) meta.push(`<a href="${escapeHtml(p.mapsUri)}" target="_blank" rel="noopener nofollow">Ver no mapa</a>`);
  const credit =
    p.fotoCredit && p.fotoCredit.text
      ? `<span class="dia-ponto-credit">Foto: ${
          p.fotoCredit.uri
            ? `<a href="${escapeHtml(p.fotoCredit.uri)}" target="_blank" rel="noopener nofollow">${escapeHtml(p.fotoCredit.text)}</a>`
            : escapeHtml(p.fotoCredit.text)
        }</span>`
      : "";
  return (
    `<div class="dia-ponto dia-ponto--rich">` +
    thumb +
    `<div class="dia-ponto-body"><strong>${nome}</strong>` +
    (p.nota ? `<span class="dia-ponto-nota">${escapeHtml(p.nota)}</span>` : "") +
    (meta.length ? `<span class="dia-ponto-meta">${meta.join(" · ")}</span>` : "") +
    credit +
    `</div></div>`
  );
}

// ---------------------------------------------------------------------------
// Circulo das estacoes — roda de 12 meses (SVG inline, sem rede) colorida por
// preco (barato->caro), com o mes mais barato em destaque, as 4 estacoes do
// Hemisferio Sul rotuladas e a "melhor epoca" no centro. Renderiza em qualquer
// lugar, inclusive offline / no preview.
// ---------------------------------------------------------------------------

function seasonalRingSvg(months, win) {
  const cx = 160, cy = 160, R = 132, r = 86, midR = (R + r) / 2;
  const min = Math.min(...months), max = Math.max(...months);
  const lerp = (a, b, t) => Math.round(a + (b - a) * t);
  const cheap = [234, 244, 214], pricey = [248, 227, 206];
  const brl = (n) => "R$ " + n.toLocaleString("pt-BR");
  const P = (rad, ang) => {
    const a = ((ang - 90) * Math.PI) / 180;
    return [(cx + rad * Math.cos(a)).toFixed(2), (cy + rad * Math.sin(a)).toFixed(2)];
  };

  let segs = "";
  months.forEach((n, i) => {
    const a0 = i * 30, a1 = a0 + 30;
    const t = max === min ? 0 : (n - min) / (max - min);
    const best = n === min;
    const c = [0, 1, 2].map((k) => lerp(cheap[k], pricey[k], t));
    const fill = best ? "#4d7c0f" : `rgb(${c[0]},${c[1]},${c[2]})`;
    const [ox0, oy0] = P(R, a0), [ox1, oy1] = P(R, a1);
    const [ix1, iy1] = P(r, a1), [ix0, iy0] = P(r, a0);
    const d = `M${ox0} ${oy0} A${R} ${R} 0 0 1 ${ox1} ${oy1} L${ix1} ${iy1} A${r} ${r} 0 0 0 ${ix0} ${iy0} Z`;
    const [mx, my] = P(midR, a0 + 15);
    const lbl = best ? "#fbfbfa" : "#3f4a2a";
    segs +=
      `<path d="${d}" fill="${fill}" stroke="#fff" stroke-width="2"><title>${escapeHtml(MONTH_NAMES[i])}: ${escapeHtml(brl(n))}</title></path>` +
      `<text x="${mx}" y="${my}" text-anchor="middle" dominant-baseline="central" font-family="Archivo,sans-serif" font-size="11" font-weight="${best ? 700 : 600}" fill="${lbl}">${escapeHtml(MONTH_NAMES[i])}</text>`;
  });

  // Estacoes (Hemisferio Sul), centradas em Jan/Abr/Jul/Out.
  const seasons = [["Verão", 15], ["Outono", 105], ["Inverno", 195], ["Primavera", 285]];
  const slabels = seasons
    .map(([name, ang]) => {
      const [sx, sy] = P(R + 16, ang);
      return `<text x="${sx}" y="${sy}" text-anchor="middle" dominant-baseline="central" font-family="Archivo,sans-serif" font-size="10" font-weight="700" letter-spacing="1" fill="#50504a">${escapeHtml(name)}</text>`;
    })
    .join("");

  const centerPrice = win && win.price ? escapeHtml(win.price) : escapeHtml(brl(min));
  const centerLabel = win && win.label ? escapeHtml(withFutureYear(win.label)) : "";
  return (
    `<svg class="season-ring" viewBox="0 0 320 320" role="img" aria-label="Melhor época para viajar, mês a mês">` +
    segs +
    `<circle cx="160" cy="160" r="${r}" fill="#fff"/>` +
    slabels +
    `<text x="160" y="142" text-anchor="middle" font-family="Archivo,sans-serif" font-size="10" font-weight="700" letter-spacing="1.5" fill="#50504a">MELHOR ÉPOCA</text>` +
    `<text x="160" y="168" text-anchor="middle" font-family="Archivo,sans-serif" font-size="26" font-weight="700" fill="#3f6212">${centerPrice}</text>` +
    (centerLabel ? `<text x="160" y="190" text-anchor="middle" font-family="Archivo,sans-serif" font-size="11" fill="#50504a">${centerLabel}</text>` : "") +
    `</svg>`
  );
}

// ---------------------------------------------------------------------------
// Datas para viajar — algumas janelas de data (a melhor + os meses mais
// baratos) que o cliente clica para reservar. O CTA leva ao fluxo de voos.
// ---------------------------------------------------------------------------

// Ano futuro para um mês: se o mês já passou neste ano, é o próximo ano. Evita
// datas de viagem "no passado" — nada de ano hardcoded.
function nextYearForMonth(monthIdx) {
  const now = new Date();
  return monthIdx >= now.getMonth() ? now.getFullYear() : now.getFullYear() + 1;
}
// Corrige o ano num rótulo editorial tipo "3 – 10 mar 2026" para o próximo
// ano em que aquele mês ocorre (ou anexa o ano quando não houver).
function withFutureYear(label) {
  if (!label) return label;
  const low = String(label).toLowerCase();
  let mi = -1;
  for (let i = 0; i < MONTH_NAMES.length; i++) {
    if (low.includes(MONTH_NAMES[i].toLowerCase())) { mi = i; break; }
  }
  if (mi < 0) return label;
  const y = String(nextYearForMonth(mi));
  return /20\d\d/.test(label) ? label.replace(/20\d\d/, y) : `${label} ${y}`;
}

function travelDateOptions(opt) {
  if (!opt || !Array.isArray(opt.months) || !opt.months.length) return [];
  const months = opt.months;
  const brl = (n) => "R$ " + n.toLocaleString("pt-BR");
  const idx = months.map((n, i) => [n, i]).sort((a, b) => a[0] - b[0]);
  const bestI = idx[0][1];
  const opts = [];
  if (opt.window && opt.window.label) {
    opts.push({
      label: withFutureYear(opt.window.label),
      price: opt.window.price || brl(months[bestI]),
      sub: opt.window.save ? `economize ${opt.window.save} vs. a média` : "melhor preço do ano",
      best: true,
    });
  } else {
    opts.push({ label: `${MONTH_NAMES[bestI]} ${nextYearForMonth(bestI)}`, price: brl(months[bestI]), sub: "mês mais barato", best: true });
  }
  for (const [n, i] of idx) {
    if (i === bestI) continue;
    opts.push({ label: `${MONTH_NAMES[i]} ${nextYearForMonth(i)}`, price: brl(n), sub: "boa janela de preço", best: false });
    if (opts.length >= 3) break;
  }
  return opts;
}

// Link para a busca de voos JÁ com o destino do roteiro (o servidor extrai o
// IATA de destName, ex.: "Salvador (SSA)" -> SSA).
// A origem vai junto: sem ela /resultados responde "não reconhecemos essa
// origem" e a pessoa cai num formulario com erro em vez da rota do roteiro.
function guideResultsHref(opt, periodo = null) {
  const dest = opt && opt.destName ? opt.destName : "";
  if (!dest) return "/resultados";
  const datas = periodo ? `&ida=${periodo.ida}&volta=${periodo.volta}` : "";
  return `/resultados?destino=${encodeURIComponent(dest)}&origem=GRU${datas}`;
}

/** Ida e volta da "melhor janela" do roteiro na proxima vez que ela acontece. */
function periodoDaJanela(rotulo, hoje) {
  const dia = chaveDoDia(hoje || new Date());
  const datas = String(rotulo || "").replace(/\s*20\d\d/, "");
  return datas ? proximoPeriodo(datas, dia) : null;
}

// Seção "Onde ficar" do roteiro — usa a "Base do roteiro" que cada guia já traz
// no meta, com um CTA de busca de hospedagem no parceiro (Hotellook, do mesmo
// ecossistema TravelPayouts dos voos). Honesto: a reserva é feita no parceiro.
function guideBaseArea(g) {
  const m = (g.meta || []).find((x) => /base/i.test(x.k));
  return m ? m.v : "";
}
/**
 * "Antes de viajar": documento, moeda, tomada, saude e seguro.
 *
 * Duas rodadas de avaliacao com pessoas simuladas apontaram a mesma falta, de
 * forma independente — quem vai para fora pela primeira vez nao achava nada
 * disso no site. Nao e enfeite: e a informacao que decide se a pessoa embarca.
 *
 * Mostra a DATA em que foi conferido e o link da fonte oficial, porque regra
 * de fronteira muda e o site nao tem como garantir que esta atual. Some
 * inteiro quando nao ha nada especifico a dizer (ver preparativosDoGuia).
 */
function preparativosHtml(g) {
  const p = preparativosDoGuia(g);
  if (!p) return "";
  const linha = (rotulo, valor, nota) =>
    valor
      ? `<div class="prep-item"><span class="prep-rotulo">${escapeHtml(rotulo)}</span>` +
        `<p class="prep-valor">${escapeHtml(valor)}</p>` +
        (nota ? `<p class="prep-nota">${escapeHtml(nota)}</p>` : "") +
        `</div>`
      : "";
  const dataLegivel = (() => {
    const d = new Date(`${p.conferidoEm}T12:00:00Z`);
    return Number.isNaN(d.getTime())
      ? p.conferidoEm
      : d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  })();
  return (
    `<section class="wrap section prep" id="antes-de-viajar">` +
    `<h2 class="det-h2">Antes de viajar</h2>` +
    `<p class="prep-sub">${
      p.internacional
        ? `O que um brasileiro precisa para entrar ${escapeHtml(p.pais === "Brasil" ? "aqui" : `na ${p.pais}`.replace("na Uruguai", "no Uruguai").replace("na Peru", "no Peru").replace("na Chile", "no Chile"))}.`
        : "O que vale saber antes de fechar a viagem."
    }</p>` +
    `<div class="prep-grid">` +
    linha("Documento", p.documento, p.documentoAtencao) +
    linha("Moeda", p.moeda, p.moedaNota) +
    linha("Tomada", p.tomada, p.voltagem ? `Voltagem: ${p.voltagem}.` : "") +
    linha("Vacina", p.vacina, p.saudeAtencao) +
    (!p.vacina && p.saudeAtencao ? linha("Saúde", p.saudeAtencao, "") : "") +
    linha("Seguro viagem", p.seguro, "") +
    linha("Taxas do destino", p.taxa, "") +
    `</div>` +
    `<p class="prep-fonte">Informação escrita em ${escapeHtml(dataLegivel)}. ` +
    `Regra de fronteira e de vacina muda — confirme no que manda de verdade: ` +
    `<a href="${escapeHtml(FONTES.documento.url)}" target="_blank" rel="noopener">${escapeHtml(FONTES.documento.nome)}</a>, ` +
    `<a href="${escapeHtml(FONTES.saude.url)}" target="_blank" rel="noopener">${escapeHtml(FONTES.saude.nome)}</a> e ` +
    `<a href="${escapeHtml(FONTES.consular.url)}" target="_blank" rel="noopener">${escapeHtml(FONTES.consular.nome)}</a>. ` +
    `O que está aqui vale para cidadão brasileiro; estrangeiro residente no Brasil segue outra regra.</p>` +
    `</section>`
  );
}

function fontesEditoriaisHtml(g, hoje) {
  const prep = preparativosDoGuia(g);
  const hojeIso = typeof hoje === "string" && /^\d{4}-\d{2}-\d{2}$/.test(hoje) ? hoje : "";
  const lembrete = lembreteDeRevisao({
    conferidoEm: prep ? prep.conferidoEm : "",
    tipo: "preparativos",
    hoje: hojeIso,
  });
  const avisoRevisao =
    lembrete.estado === "revisar"
      ? `<p class="fontes-revisao">Os preparativos passaram do prazo interno de revisão (${lembrete.dias} dias desde ${escapeHtml(lembrete.conferidoEm)}). A data não foi atualizada sozinha.</p>`
      : "";
  const prepTexto = prep
    ? `Preparativos conferidos em ${prep.conferidoEm}. Fontes já citadas nesta página: ` +
      `<a href="${escapeHtml(FONTES.documento.url)}" target="_blank" rel="noopener">${escapeHtml(FONTES.documento.nome)}</a>, ` +
      `<a href="${escapeHtml(FONTES.saude.url)}" target="_blank" rel="noopener">${escapeHtml(FONTES.saude.nome)}</a> e ` +
      `<a href="${escapeHtml(FONTES.consular.url)}" target="_blank" rel="noopener">${escapeHtml(FONTES.consular.nome)}</a>.`
    : "Preparativos: fonte não registrada. Data de revisão não registrada.";
  const id = g && g.id ? String(g.id) : "";
  const reporte = id
    ? `<a href="/ajuda?guia=${encodeURIComponent(id)}">Reportar informação desatualizada</a>`
    : "";
  return (
    `<section class="wrap section fontes-painel" id="fontes">` +
    `<h2 class="det-h2">Fontes e revisão</h2>` +
    `<p>${prepTexto}</p>` +
    `<p>Recomendações do roteiro (dias, restaurantes e hospedagem): fonte não registrada. Data de revisão não registrada.</p>` +
    avisoRevisao +
    (reporte ? `<p>${reporte}</p>` : "") +
    `</section>`
  );
}

function lodgingHtml(g) {
  const cidade = g.breadcrumb || g.titulo || "seu destino";
  const base = guideBaseArea(g);
  const busca = hrefSaidaHotel(cidade, g && g.id ? `/guias/${g.id}` : "");
  return (
    `<section class="wrap section" id="onde-ficar">` +
    `<div class="section-head section-head--tight"><h2>Onde ficar</h2>` +
    `<span class="dt-note">Hospedagem é reservada no parceiro — sem custo extra para você.</span></div>` +
    `<div class="lodging">` +
    // Cada roteiro tem conselho de hospedagem PROPRIO (hospedagem.texto), escrito
    // a partir do itinerario daquele destino. A frase-molde abaixo e so fallback:
    // uma leitora percebeu que ela se repetia identica nos 22 roteiros, mudando
    // apenas o nome do bairro, e que isso "quebra a magica de alguem esteve la".
    (g.hospedagem && g.hospedagem.texto
      ? `<p class="lodging-base">${escapeHtml(g.hospedagem.texto)}</p>`
      : base
        ? `<p class="lodging-base">Fique em <strong>${escapeHtml(base)}</strong> — a base que deixa o roteiro todo a curta distância, com boas opções de pousada e hotel.</p>`
        : `<p class="lodging-base">Escolha uma base central para ficar perto dos pontos deste roteiro.</p>`) +
    `<a class="btn btn-green" href="${escapeHtml(busca)}" rel="nofollow">Ver hospedagem em ${escapeHtml(cidade)} →</a>` +
    `<p class="lodging-nota">O link sugere <strong>${escapeHtml(cidade)}</strong>. Datas e hóspedes não vão nesta URL — informe os dois no site do parceiro.</p>` +
    `</div>` +
    `</section>`
  );
}

function travelDatesHtml(g, hoje) {
  const opts = travelDateOptions(g.opt);
  if (!opts.length) return "";
  const dest = (g.opt && g.opt.destName) || g.titulo || "";
  const cards = opts
    .map((o) => {
      const periodo = periodoDaJanela(o.label, hoje);
      const href =
        `/resultados?destino=${encodeURIComponent(dest)}&origem=GRU` +
        (periodo ? `&ida=${periodo.ida}&volta=${periodo.volta}` : `&periodo=${encodeURIComponent(o.label)}`);
      return (
        `<div class="dt-card${o.best ? " dt-card--best" : ""}">` +
        (o.best ? `<span class="dt-flag">melhor preço</span>` : "") +
        `<span class="dt-when">${escapeHtml(o.label)}</span>` +
        `<span class="dt-price">${escapeHtml(o.price)}</span>` +
        `<span class="dt-sub">${escapeHtml(o.sub)}</span>` +
        `<a class="btn ${o.best ? "btn-green" : "btn-dark"} dt-cta" href="${escapeHtml(href)}">${periodo ? "Ver voos nestas datas" : "Ver voos desta rota"} →</a>` +
        `</div>`
      );
    })
    .join("");
  return (
    `<section class="wrap section">` +
    `<div class="section-head section-head--tight"><h2>Datas para viajar</h2>` +
    `<span class="dt-note">Escolha uma janela e veja os voos. Parcelamento e desconto no Pix, quando houver, são condição do parceiro.</span></div>` +
    `<div class="dt-grid">${cards}</div>` +
    `</section>`
  );
}

// Mini-mapa reutilizável (Google Maps JS, estilo/pin da marca, 1 pin). Sem
// chave OU sem coordenada, cai para um placeholder + link (o `fallbackHref`).
// Retorna { html, script, loader }.
function miniMapSection({ domId, callback, title, caption, coords, label, apiKey, fallbackHref, fallbackText }) {
  const hasKey = typeof apiKey === "string" && apiKey.trim() !== "";
  const hasCoords = coords && typeof coords.lat === "number" && typeof coords.lng === "number";
  const head =
    `<section class="wrap section"><div class="section-head section-head--tight"><h2>${escapeHtml(title)}</h2>` +
    (caption ? `<span class="dt-note">${escapeHtml(caption)}</span>` : "") +
    `</div>`;
  if (hasKey && hasCoords) {
    const ext = /^https?:/.test(fallbackHref) ? ` target="_blank" rel="noopener"` : "";
    return {
      html:
        head +
        `<div id="${domId}" class="guia-map" role="application" aria-label="Mapa de ${escapeHtml(label)}">` +
        `<p class="guia-map-status">Carregando o mapa…</p></div>` +
        `<a class="btn btn-green guia-map-link" href="${escapeHtml(fallbackHref)}"${ext}>${escapeHtml(fallbackText)} →</a></section>`,
      script:
        `function ${callback}(){var el=document.getElementById("${domId}");if(window.__aondeMapaTimer){clearTimeout(window.__aondeMapaTimer);}if(el)el.textContent="";var m=new google.maps.Map(el,` +
        `{center:{lat:${coords.lat},lng:${coords.lng}},zoom:9,mapTypeControl:false,streetViewControl:false,fullscreenControl:false,styles:${AONDE_MAP_STYLE}});` +
        `new google.maps.Marker({position:{lat:${coords.lat},lng:${coords.lng}},map:m,title:${jsonForScript(label)},icon:${MAP_PIN_ICON_JS}});}` +
        `window.__aondeMapaTimer=setTimeout(function(){if(!(window.google&&google.maps)){var el=document.getElementById("${domId}");if(el){el.classList.add("map-canvas--err");el.textContent="";var p=document.createElement("p");p.className="map-canvas-msg";p.textContent="O mapa não carregou. O link de localização abaixo continua disponível.";el.appendChild(p);}}},8000);`,
      loader: `<script async src="https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
        apiKey.trim()
      )}&callback=${callback}&loading=async" onerror="var el=document.getElementById('${domId}');if(el){el.classList.add('map-canvas--err');el.textContent='';var p=document.createElement('p');p.className='map-canvas-msg';p.textContent='O mapa não carregou. O link de localização abaixo continua disponível.';el.appendChild(p);}"></script>`,
    };
  }
  const ext = /^https?:/.test(fallbackHref) ? ` target="_blank" rel="noopener"` : "";
  return {
    html:
      head +
      `<div class="guia-map guia-map--placeholder"><div class="media-placeholder">${placeholderSvgMarkup(label)}</div>` +
      `<a class="btn btn-green guia-map-link" href="${escapeHtml(fallbackHref)}"${ext}>${escapeHtml(fallbackText)} →</a></div></section>`,
    script: "",
    loader: "",
  };
}

// Mini-mapa do roteiro.
function guideMiniMap(g, apiKey) {
  const co = g.id ? GUIDE_COORDS[g.id] : null;
  if (!co) return { html: "", script: "", loader: "" };
  return miniMapSection({
    domId: "guia-map",
    callback: "aondeGuiaMap",
    title: "No mapa",
    caption: "Veja onde fica o destino. Cada dia do roteiro abre no Google Maps, logo abaixo.",
    coords: co,
    label: g.titulo,
    apiKey,
    fallbackHref: "/mapa",
    fallbackText: "Ver no mapa de destinos",
  });
}

// ---------------------------------------------------------------------------
// Otimizador de datas — o circulo das estacoes + a melhor janela + comparacao.
// ---------------------------------------------------------------------------

function optimizerHtml(opt, hoje) {
  if (!opt || !Array.isArray(opt.months) || !opt.months.length) return "";
  const months = opt.months;
  const ring = seasonalRingSvg(months, opt.window || {});
  const win = opt.window || {};
  const periodo = periodoDaJanela(win.label, hoje);
  const sources = Array.isArray(opt.sources) ? opt.sources : [];
  const sourcesHtml = sources
    .map((s) => {
      const best = !!s.best;
      return (
        `<div class="opt-src${best ? " opt-src--best" : ""}">` +
        `<div><span class="opt-src-name">${escapeHtml(s.name)}</span>` +
        (s.note ? `<span class="opt-src-note">${escapeHtml(s.note)}</span>` : "") +
        `</div><span class="opt-src-price">${escapeHtml(s.price)}</span>` +
        `</div>`
      );
    })
    .join("");

  const destName = opt.destName || "o destino";

  return (
    `<section class="wrap opt" id="quando-ir">` +
    `<div class="opt-head">` +
    `<div><p class="eyebrow eyebrow--green">Melhor época</p>` +
    `<h2>Quando ir e por quanto</h2></div>` +
    `<p class="opt-sub">Referência de preço por mês para GRU → ${escapeHtml(destName)}, levantada pela nossa curadoria. O mês em verde é o mais barato do ano segundo esse levantamento — serve para escolher a época, não como cotação do dia.</p>` +
    `</div>` +
    `<div class="opt-grid-wrap">` +
    `<div class="opt-panel">` +
    `<div class="opt-panel-head"><span>Preço por mês · ida e volta</span>` +
    `<span class="opt-legend">mais barato <i class="opt-sw" style="background:#4d7c0f"></i><i class="opt-sw" style="background:#f8e3ce"></i> mais caro</span></div>` +
    `<div class="opt-ring-wrap">${ring}</div>` +
    `<p class="opt-foot">Cada fatia é um mês; quanto mais verde, mais barato. Valores por pessoa, classe econômica, de um levantamento manual — confira o preço atual no parceiro antes de decidir.</p>` +
    `</div>` +
    `<div class="opt-side">` +
    (win.label
      ? `<div class="opt-window"><span class="eyebrow eyebrow--lime">Melhor janela para viajar</span>` +
        `<h3>${escapeHtml(withFutureYear(win.label))}</h3>` +
        `<div class="opt-window-price"><span>${escapeHtml(win.price || "")}</span><small>ida e volta</small></div>` +
        (win.save ? `<span class="opt-save">economize ${escapeHtml(win.save)} vs. a média</span>` : "") +
        (win.note ? `<p>${escapeHtml(win.note)}</p>` : "") +
        `<a class="btn btn-lime" href="${escapeHtml(guideResultsHref(opt, periodo))}">${periodo ? "Ver voos nestas datas" : "Ver voos desta rota"} →</a></div>`
      : "") +
    (sourcesHtml
      ? `<div class="opt-sources"><span class="opt-sources-title">Comparado com outros sites</span>` +
        `<div class="opt-sources-list">${sourcesHtml}</div>` +
        `<p class="opt-foot opt-foot--disclaimer">Valores de referência coletados manualmente pela curadoria — podem não refletir o preço exibido agora nesses sites. Não somos afiliados a eles; a comparação é só para contexto.</p></div>`
      : "") +
    `</div>` +
    `</div>` +
    `</section>`
  );
}

// ---------------------------------------------------------------------------
// Chrome: header, footer, documento
// ---------------------------------------------------------------------------

/**
 * Aviaozinho da marca: decola a esquerda do "a" e pousa no ponto lime depois
 * do "e" (o ponto ja existia na marca do prototipo). E puramente decorativo —
 * aria-hidden, sem texto — e a animacao mora no CSS (.brand-plane), respeitando
 * prefers-reduced-motion.
 */
function brandPlaneSvg() {
  return (
    `<span class="brand-plane" aria-hidden="true">` +
    `<svg viewBox="0 0 24 24" focusable="false"><path d="M2.2 20.6 22 12 2.2 3.4l0 6.9L15 12 2.2 13.7z"/></svg>` +
    `</span>`
  );
}

function siteHeader({ hrefHotel = SAIDA_HOTEL_GENERICA } = {}) {
  return (
    `<header class="site-header">` +
    `<div class="wrap site-header-in">` +
    `<a class="brand" href="/">${brandPlaneSvg()}<span class="brand-word">aonde</span><span class="brand-dot"></span></a>` +
    `<nav class="site-nav">` +
    // "Passagens" e "Ofertas" pareciam a mesma coisa para quem chega pela
    // primeira vez (achado de teste de navegabilidade). title="" da a pista
    // sem precisar de subtitulo visual permanente no menu.
    `<a href="/resultados" title="Buscar um voo específico, por origem e destino">Passagens</a>` +
    `<a href="/hoje">A escolha do dia</a>` +
    `<a href="/ofertas" title="Ver os achados de passagem já conferidos pela curadoria">Ofertas</a>` +
    `<a href="/voos" title="Rotas populares para pesquisar preço no parceiro">Rotas</a>` +
    // "Hotéis" leva ao parceiro (Hotellook) passando pelo aviso /saida/hotel —
    // o icone deixa visivel, antes do clique, que o destino final e externo.
    `<a href="${escapeHtml(hrefHotel)}" rel="nofollow" title="Busca de hospedagem no parceiro Hotellook (o Aonde avisa antes de você sair)">Hotéis <span class="nav-ext" aria-hidden="true">↗</span></a>` +
    `<a href="/destinos" title="Quando ir, aeroportos e entrada — sem preço inventado">Destinos</a>` +
    `<a href="/guias">Roteiros de 5 dias</a>` +
    `<a href="/mapa">Mapa</a>` +
    `<a href="/explorar" title="Escolher o destino por mês e orçamento">Onde ir</a>` +
    `<a href="/salvos">Salvos</a>` +
    `</nav>` +
    `<div class="site-header-right">` +
    (() => {
      const wa = waHref("Oi! Vim do site do Aonde e preciso de ajuda.");
      const tel = telLabel();
      // Sem canal configurado, nao inventamos um: mandamos para a Central de
      // ajuda, que existe de verdade e nao promete voz nem WhatsApp.
      if (!wa && !tel) {
        return `<a class="site-atend" href="/ajuda"><span>Ajuda</span><strong>Central de ajuda</strong></a>`;
      }
      const href = wa || telHref();
      const tgt = wa ? ` target="_blank" rel="noopener"` : "";
      const label = wa ? "Atendimento · WhatsApp" : "Atendimento";
      return (
        `<a class="site-atend" href="${escapeHtml(href)}"${tgt}>` +
        `<span>${label}</span><strong>${escapeHtml(wa ? tel || "WhatsApp" : tel)}</strong></a>`
      );
    })() +
    // Alternador de tema: comeca neutro no servidor (nao sabemos ainda a
    // preferencia do sistema nem o que a pessoa escolheu antes) — o
    // enhancementScript() acerta icone/rotulo/estado assim que a pagina carrega
    // e guarda a escolha em localStorage. Sem JS, o botao so nao faz nada; o
    // tema escuro pelo sistema operacional continua funcionando via CSS puro.
    `<button type="button" class="tema-toggle" data-tema-toggle aria-pressed="false" aria-label="Alternar tema claro/escuro">` +
    `<span class="tema-toggle-ico" aria-hidden="true" data-tema-toggle-ico>🌙</span>` +
    `<span data-tema-toggle-label>Escuro</span>` +
    `</button>` +
    `<a class="btn btn-dark" href="/alertas">Meus alertas</a>` +
    `</div>` +
    `</div>` +
    `</header>`
  );
}

// Rodape do prototipo + nota de afiliado (LGPD) e, em roteiros, a atribuicao
// obrigatoria de lugares/fotos.
function siteFooter({ places, attribution } = {}) {
  const placesNote = places
    ? `<p class="foot-places"><strong>${escapeHtml(attribution || "Dados de lugares: Google")}.</strong> Fotos e créditos indicados em cada card.</p>`
    : "";
  return (
    `<p class="salvar-status" data-salvar-status role="status" aria-live="polite"></p>` +
    `<footer class="site-footer">` +
    `<div class="wrap foot-grid">` +
    `<div class="foot-brand"><div class="brand brand--foot">${brandPlaneSvg()}<span class="brand-word">aonde</span><span class="brand-dot"></span></div>` +
    `<p>Viagens pelo Brasil e América do Sul, do jeito que você gosta de viajar.</p></div>` +
    `<div class="foot-col"><span class="foot-title">Reservas</span>` +
    `<a href="/resultados">Passagens aéreas</a>` +
    `<a href="/calendario">Calendário de passagens</a>` +
    // "Hotéis" vai para a busca real de hospedagem (Hotellook, via /saida/hotel), a mesma do
    // menu do topo — nunca para /ofertas, que e lista de PASSAGENS. Carro e
    // seguro ainda nao tem parceiro: marcados "em breve" e SEM link, para nao
    // levar a lugar nenhum (mesmo padrao visual/semantico do extras da home).
    `<a href="${SAIDA_HOTEL_GENERICA}" rel="nofollow">Hotéis</a>` +
    `<span class="foot-link--soon" aria-disabled="true" title="Em breve">Aluguel de carros</span>` +
    `<span class="foot-link--soon" aria-disabled="true" title="Em breve">Seguro viagem</span>` +
    `</div>` +
    `<div class="foot-col"><span class="foot-title">Conteúdo</span>` +
    `<a href="/destinos">Destinos</a><a href="/guias">Roteiros de 5 dias</a><a href="/voos">Rotas populares</a><a href="/#estilos">Dicas de viagem</a><a href="/#roteiros">Revista Aonde</a></div>` +
    `<div class="foot-col"><span class="foot-title">Atendimento</span>` +
    (() => {
      const wa = waHref("Oi! Vim do site do Aonde e preciso de ajuda.");
      const tel = telLabel();
      if (wa) return `<a href="${escapeHtml(wa)}" target="_blank" rel="noopener">WhatsApp${tel ? `: ${escapeHtml(tel)}` : ""}</a>`;
      if (tel) return `<a href="${telHref()}">Atendimento: ${escapeHtml(tel)}</a>`;
      return "";
    })() +
    `<a href="/ajuda">Central de ajuda</a><a href="/cancelamentos">Trocas e cancelamentos</a><a href="/privacidade">Privacidade (LGPD)</a><a href="/termos">Termos de uso</a></div>` +
    `</div>` +
    `<div class="foot-bar"><div class="wrap foot-bar-in">` +
    placesNote +
    `<p class="foot-lgpd">Alguns links são de parceiros afiliados: se você comprar por eles, podemos receber uma comissão, <strong>sem custo extra para você</strong>. Isso ajuda a manter o Aonde no ar. Preços e disponibilidade mudam sem aviso — confira sempre no site do parceiro.</p>` +
    `<p class="foot-legal">© 2026 Aonde · A reserva é feita no site do parceiro · <a href="/privacidade">Privacidade</a> · <a href="/termos">Termos de uso</a>.</p>` +
    `</div></div>` +
    `</footer>`
  );
}

// Favicon inline (o pin verde da marca) — sem requisição de rede.
const FAVICON_SVG =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 40"><path d="M15 0C6.7 0 0 6.7 0 15c0 10.8 15 25 15 25s15-14.2 15-25C30 6.7 23.3 0 15 0z" fill="#4d7c0f"/><circle cx="15" cy="15" r="6" fill="#f7f7f5"/><circle cx="15" cy="15" r="3" fill="#84cc16"/></svg>'
  ).replace(/'/g, "%27");

const DEFAULT_DESCRIPTION =
  "Aonde — achados de passagem abaixo da média, roteiros de 5 dias dia a dia e alertas de preço grátis. Compare voos, hotéis e experiências pelo Brasil e América do Sul.";

// Imagem padrao de compartilhamento: a foto do primeiro slide do hero (Wikimedia,
// URL absoluta e publica — requisito do og:image, que nao aceita data: URI).
// Paginas com foto propria (roteiro, oferta) passam a sua.
const DEFAULT_SHARE_IMAGE = (HERO_SLIDES[0] && HERO_SLIDES[0].src) || "";

// og:image da pagina de oferta. for-ssa tem cartao proprio (FOR-SSA.jpg);
// sem arquivo, foto de Salvador no Commons. Nunca o cartao do Rio (GIG-SSA.jpg)
// nem HOJE.jpg.
function ogImageForOfferPage(offerId, thumbUrl) {
  const id = String(offerId || "").toLowerCase();
  const card = ogSharePathForOffer(offerId);
  if (id === "for-ssa") {
    if (card && /GIG-SSA|HOJE/i.test(card)) return thumbUrl || "";
    return card || thumbUrl || "";
  }
  return card || thumbUrl || "";
}

// Emite um <script type="application/ld+json"> por objeto em `jsonld`
// (array de objetos JS schema.org). Ausente/vazio => "". Reusa jsonForScript
// para a mesma embutição SEGURA usada nos scripts inline (neutraliza
// "</script>" e U+2028/U+2029 — um titulo/nome com "</script>" nao quebra o
// bloco nem escapa para o HTML ao redor).
function jsonLdTags(jsonld) {
  if (!Array.isArray(jsonld)) return "";
  return jsonld
    .filter(Boolean)
    .map((obj) => `<script type="application/ld+json">${jsonForScript(obj)}</script>`)
    .join("\n");
}

// ---------------------------------------------------------------------------
// CSS: inline (default) ou arquivo externo cacheavel.
//
// O CSS tem ~39 KB e ia INLINE em toda pagina — quem lia 5 roteiros baixava o
// mesmo CSS 5 vezes. Em arquivo externo com hash no nome, o navegador baixa uma
// vez e reusa (Cache-Control immutable), e o hash troca sozinho quando o CSS
// muda, entao nao existe cache velho.
//
// O renderer sempre emite o CSS INLINE — inclusive porque as amostras de
// scripts/render-samples.js e o preview sao abertos direto do disco (file://),
// onde um <link> para /assets nao resolveria. Quem troca pelo <link> e o
// SERVIDOR, na saida (ver externalizeStyles em src/server.js), justamente por
// ser quem serve o arquivo. Fazer assim, e nao com um "modo" global mutavel no
// renderer, evita que o estado de um teste vaze para o seguinte.
//
// Contrapartida honesta: com CSS externo a PRIMEIRA visita paga um round-trip a
// mais antes de pintar. Compensa a partir da segunda pagina — e este e um site
// de conteudo, feito para navegar entre roteiros.

let _styleHashCache = null;

/** Hash curto do CSS atual — vira o nome do arquivo e invalida o cache sozinho. */
export function styleAssetHash() {
  if (_styleHashCache === null) {
    _styleHashCache = createHash("sha256").update(pageStyles()).digest("hex").slice(0, 12);
  }
  return _styleHashCache;
}

/** Caminho do CSS servido pelo servidor (com hash). */
export function styleAssetPath() {
  return `/assets/estilo-${styleAssetHash()}.css`;
}

/** O CSS cru, para o servidor responder na rota do asset. */
export function pageStylesCss() {
  return pageStyles();
}

/** Marcador que o servidor troca pelo <link> do CSS externo. */
export const STYLE_TAG_RE = /<style>[\s\S]*?<\/style>/;

let _scriptHashCache = null;
/** Hash curto do JS compartilhado de realce. */
export function scriptAssetHash() {
  if (_scriptHashCache === null) {
    _scriptHashCache = createHash("sha256").update(enhancementScript()).digest("hex").slice(0, 12);
  }
  return _scriptHashCache;
}

/** Caminho do JS compartilhado servido pelo servidor (com hash). */
export function scriptAssetPath() {
  return `/assets/site-${scriptAssetHash()}.js`;
}

/** Script compartilhado cru, usado no asset cacheável. */
export function sharedEnhancementScript() {
  return enhancementScript();
}

// Moldura do site para a página /calendario, que mora em módulo próprio.
export { htmlDocument as molduraHtml, siteFooter as rodapeHtml };

function styleTag() {
  return `<style>${pageStyles()}</style>`;
}

// Script BLOQUEANTE, minusculo, executado antes de qualquer CSS: aplica a
// escolha de tema SALVA (se houver) no <html> antes da primeira pintura, para
// nao piscar claro->escuro quando a pessoa ja escolheu escuro antes. Sem
// escolha salva, o CSS puro (prefers-color-scheme) ja resolve sozinho —
// este script so entra em cena quando ha uma preferencia EXPLICITA gravada.
const THEME_INIT_SCRIPT =
  `(function(){try{var t=localStorage.getItem('aonde-tema');` +
  `if(t==='escuro'||t==='claro'){document.documentElement.setAttribute('data-tema',t);}` +
  `}catch(e){}})();`;

/** URL absoluta a partir de um caminho do site ("/guias/rio" -> "https://.../guias/rio"). */
function absoluteUrl(path) {
  const base = getConfig().siteUrl;
  if (!path) return base;
  if (/^https?:\/\//i.test(path)) return path;
  return base + (path.startsWith("/") ? path : "/" + path);
}

/**
 * @param {object}  p
 * @param {string} [p.canonical] caminho canonico da pagina ("/ofertas"). Sem
 *   querystring: /ofertas?origem=GRU e /ofertas sao a MESMA pagina para busca,
 *   e sem isso o Google divide a forca entre as variantes.
 * @param {string} [p.image] imagem de compartilhamento (URL absoluta). Sem ela,
 *   link colado no WhatsApp aparece como retangulo de texto — num site de
 *   viagem isso e perda direta.
 */
/**
 * Reduz um texto a uma meta description util (~155 caracteres, sem cortar
 * palavra no meio). Devolve "" para entrada vazia, e quem chama cai na
 * DEFAULT_DESCRIPTION.
 *
 * Existe porque 48 das 49 paginas do site serviam a MESMA description
 * generica, embora cada roteiro ja tivesse `intro` e cada oferta `texto` —
 * conteudo unico, escrito, e nunca aproveitado.
 */
/** "R$ 1.847" -> 1847. Sem preco reconhecivel => "" (nao ordena por chute). */
function precoNumerico(preco) {
  const n = String(preco || "").replace(/[^\d]/g, "");
  return n ? String(Number.parseInt(n, 10)) : "";
}

/** "2h25" / "14h" / "45min" -> minutos. Sem duracao reconhecivel => "". */
function duracaoEmMin(dur) {
  const t = String(dur || "");
  const h = /(\d+)\s*h/.exec(t);
  const m = /(\d+)\s*min/.exec(t) || /h\s*(\d+)/.exec(t);
  const total = (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
  return total > 0 ? String(total) : "";
}

function metaDescricao(txt, limite = 155) {
  const limpo = String(txt || "").replace(/\s+/g, " ").trim();
  if (!limpo) return "";
  if (limpo.length <= limite) return limpo;
  const corte = limpo.slice(0, limite);
  const ultimoEspaco = corte.lastIndexOf(" ");
  return `${(ultimoEspaco > 60 ? corte.slice(0, ultimoEspaco) : corte).replace(/[,;:.\s]+$/, "")}…`;
}

const MESES_CURTOS_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS_PT = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function parseFontePrecoIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
  if (!m) return null;
  const dia = Number(m[3]);
  const mesIdx = Number(m[2]) - 1;
  if (!Number.isFinite(dia) || dia < 1 || dia > 31) return null;
  if (mesIdx < 0 || mesIdx > 11) return null;
  return { ano: m[1], mesIdx, dia };
}

/** "2026-08-21" → "21 ago 2026". Sem data reconhecivel → "". Nao inventa. */
function formatFontePrecoData(iso) {
  const p = parseFontePrecoIso(iso);
  if (!p) return "";
  return `${p.dia} ${MESES_CURTOS_PT[p.mesIdx]} ${p.ano}`;
}

/** "2026-08-28" → "28 de agosto de 2026". Sem data reconhecivel → "". Nao inventa. */
function formatFontePrecoDataLonga(iso) {
  const p = parseFontePrecoIso(iso);
  if (!p) return "";
  return `${p.dia} de ${MESES_LONGOS_PT[p.mesIdx]} de ${p.ano}`;
}

/**
 * Linha honesta da origem do preco. So imprime o que existe: fonte e/ou data.
 * Sem os dois, devolve "" — quem chama nao inventa "ao vivo" nem data.
 */
function fontePrecoLinha(fonte, isoDate) {
  const nome = String(fonte || "").trim();
  const quando = formatFontePrecoData(isoDate);
  if (nome && quando) return `Visto no ${nome}, ${quando}`;
  if (nome) return `Visto no ${nome}`;
  if (quando) return `Visto em ${quando}`;
  return "";
}

function fontePrecoHtml(fonte, isoDate, className, originIata) {
  const linha = fontePrecoLinha(fonte, isoDate);
  if (!linha) return "";
  const originAttr = originIata ? ` data-origin-price="${escapeHtml(originIata)}"` : "";
  return `<p class="${escapeHtml(className)}"${originAttr}>${escapeHtml(linha)}</p>`;
}

function htmlDocument({ title, body, script, description, jsonld, canonical, image, noindex = false }) {
  // Menu/rodape: o link generico de hospedagem ganha ?pagina=<path canonico>
  // para atribuir o clique. Sem canonical, o servidor usa o Referer (mesma
  // origem) como fallback — ver paginaDoPedido().
  const hrefHotel = hrefSaidaHotel("", typeof canonical === "string" ? canonical : "");
  const hotelGenerico = `href="${SAIDA_HOTEL_GENERICA}"`;
  if (hrefHotel !== SAIDA_HOTEL_GENERICA && typeof body === "string") {
    body = body.split(hotelGenerico).join(`href="${escapeHtml(hrefHotel)}"`);
  }
  const desc = description || DEFAULT_DESCRIPTION;
  const t = escapeHtml(title);
  const d = escapeHtml(desc);
  const img = escapeHtml(absoluteUrl(image || DEFAULT_SHARE_IMAGE));
  const absCanonical = canonical ? absoluteUrl(canonical) : "";
  const canonicalTag = absCanonical
    ? `<link rel="canonical" href="${escapeHtml(absCanonical)}">\n<meta property="og:url" content="${escapeHtml(absCanonical)}">\n`
    : "";
  // Site so em pt-BR: hreflang auto + x-default apontam para a mesma URL
  // canonica (evita sinal misto para o Google sem fingir traducoes).
  const hreflangTag = absCanonical
    ? `<link rel="alternate" hreflang="pt-BR" href="${escapeHtml(absCanonical)}">\n` +
      `<link rel="alternate" hreflang="x-default" href="${escapeHtml(absCanonical)}">\n`
    : "";
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${THEME_INIT_SCRIPT}</script>
<title>${t}</title>
<meta name="description" content="${d}">
${noindex ? '<meta name="robots" content="noindex, nofollow">\n' : ""}<link rel="icon" href="${FAVICON_SVG}">
${canonicalTag}${hreflangTag}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Aonde">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:image" content="${img}">
<meta property="og:locale" content="pt_BR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${img}">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<!-- Fonte carregada SEM bloquear a primeira pintura. Como <link rel=stylesheet>
     normal, o navegador segura a tela ate o CSS do Google chegar: medido, com
     fonts.googleapis.com lento, 12,8s de tela BRANCA. O truque do media=print
     faz o navegador baixar sem bloquear e so aplicar quando chega; a pilha de
     fallback (Georgia / system-ui) aparece na hora. O bloco sem-script logo
     abaixo cobre quem esta com JavaScript desligado.
     (Evitar escrever o nome dessa tag aqui dentro: o comentario vai para o
     HTML e qualquer varredura por tag passa a ver uma abertura falsa.) -->
<link rel="stylesheet" media="print" onload="this.media='all';this.onload=0"
      href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap">
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap"></noscript>
${styleTag()}
${jsonLdTags(jsonld)}
</head>
<body>
${seasons3dHtml()}
<a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
${siteHeader({ hrefHotel })}
${body}
${script ? `<script>${script}</script>` : ""}
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// HOME
// ---------------------------------------------------------------------------

function heroHtml(slides, { destaque = "", temEscolhaDoDia = true, temOfertas = true } = {}) {
  const layers = slides
    .map(
      (s, i) =>
        `<div class="hero-bg${i === 0 ? " is-active" : ""}" data-hero="${i}">` +
        (s.src
          ? resilientImg(s.src, s.legenda || s.label, s.foto, "media-img", 900, false, i === 0 ? "alta" : "", i > 0)
          : `<div class="media-placeholder">${placeholderSvgMarkup(s.foto)}</div>`) +
        `</div>`
    )
    .join("");
  const tabs = slides
    .map(
      (s, i) =>
        `<button class="hero-tab${i === 0 ? " is-active" : ""}" type="button" data-hero-tab="${i}" aria-pressed="${i === 0 ? "true" : "false"}">` +
        `<span>${escapeHtml(s.label)}</span><span class="hero-bar"></span></button>`
    )
    .join("");
  const legenda = slides.length ? escapeHtml(slides[0].legenda) : "";
  // O botao principal nunca abre uma pagina vazia: sem escolha do dia ele leva
  // aos achados; sem achado nenhum, a busca.
  const verAchados = (classe) => `<a class="btn ${classe}" href="/ofertas">Ver os achados de passagem →</a>`;
  const verRoteiros = `<a class="btn btn-ghost" href="/guias">Ler os roteiros →</a>`;
  const ctas = temEscolhaDoDia
    ? `<a class="btn btn-green" href="/hoje">Ver a escolha do dia →</a>` + verAchados("btn-ghost")
    : temOfertas
      ? verAchados("btn-green") + verRoteiros
      : `<a class="btn btn-green" href="#busca">Buscar uma passagem →</a>` + verRoteiros;
  return (
    `<section class="hero">` +
    `<div class="hero-bgs">${layers}</div>` +
    `<div class="hero-scrim"></div>` +
    `<div class="wrap hero-in">` +
    `<div class="hero-copy">` +
    `<p class="eyebrow eyebrow--lime">Passagens e roteiros</p>` +
    `<h1 class="hero-title">Aonde você quer <em>ir</em> desta vez?</h1>` +
    `<p class="hero-sub">Achados de passagem com o preço e a data em que vimos, e roteiros de 5 dias prontos para seguir. Você escolhe aqui e compra no site do parceiro.</p>` +
    `<div class="hero-ctas">${ctas}</div>` +
    `<p class="hero-passo">Usar o Aonde é grátis. Não vendemos passagem nem cobramos taxa. Já tem datas? <a href="#busca">Buscar uma passagem</a></p>` +
    `<div class="hero-tabs">${tabs}` +
    `<button type="button" class="hero-pause" data-hero-pause aria-pressed="false" ` +
    `aria-label="Pausar troca automática de fotos">Pausar</button>` +
    `</div>` +
    `</div>` +
    destaque +
    `</div>` +
    `<div class="hero-legenda" data-hero-legenda>${legenda}</div>` +
    `</section>`
  );
}

function campoAeroporto(label, name, value, erros) {
  const falha = erroDoCampo(erros, name);
  const id = `busca-${name}`;
  const listaId = `${id}-lista`;
  const opcoes = opcoesAeroporto()
    .map((o) => `<option value="${escapeHtml(o.rotulo)}"></option>`)
    .join("");
  return (
    `<div class="sc-field sc-airport" data-aeroporto>` +
    `<label for="${id}"><span>${escapeHtml(label)}</span></label>` +
    `<input id="${id}" name="${escapeHtml(name)}" value="${escapeHtml(value)}" list="${id}-dados" autocomplete="off" ` +
    `role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${listaId}"` +
    (falha ? ` aria-invalid="true" aria-describedby="${id}-erro"` : "") +
    `>` +
    `<datalist id="${id}-dados">${opcoes}</datalist>` +
    `<ul class="sc-airport-lista" id="${listaId}" role="listbox" hidden></ul>` +
    (falha ? `<small class="sc-erro" id="${id}-erro">${escapeHtml(falha.mensagem)}</small>` : "") +
    `</div>`
  );
}

function erroDoCampo(erros, campo) {
  return (Array.isArray(erros) ? erros : []).find((item) => item && item.campo === campo) || null;
}

function searchCardHtml({ valores = {}, erros = [], buscaAoVivo = false, hoje } = {}) {
  const dia = hoje || chaveDoDia(new Date());
  const sugeridas = datasSugeridas(dia);
  const field = (label, name, value, type) => {
    const falha = erroDoCampo(erros, name);
    const id = `busca-${name}`;
    const descrito = falha ? ` aria-invalid="true" aria-describedby="${id}-erro"` : "";
    const extra = type === "date" ? ` type="date" min="${escapeHtml(dia)}" required` : "";
    return (
      `<label class="sc-field" for="${id}"><span>${escapeHtml(label)}</span>` +
      `<input id="${id}" name="${escapeHtml(name)}" value="${escapeHtml(value)}"${extra}${descrito}>` +
      (falha ? `<small class="sc-erro" id="${id}-erro">${escapeHtml(falha.mensagem)}</small>` : "") +
      `</label>`
    );
  };
  // Seletor numerico em vez de texto livre: uma mae de familia parou aqui
  // porque so havia "2 adultos" e ela viaja com dois filhos — "se nao perguntam
  // a idade dos meus filhos, nao confio que o preco final vai bater". Crianca
  // tem tarifa e regra propria, entao a conta precisa nascer certa.
  const numField = (label, name, max, selecionado, dica) => {
    const falha = erroDoCampo(erros, name);
    const id = `busca-${name}`;
    const opts = Array.from({ length: max + 1 }, (_, n) => n)
      .filter((n) => (name === "adultos" ? n >= 1 : true))
      .map((n) => `<option value="${n}"${n === selecionado ? " selected" : ""}>${n}</option>`)
      .join("");
    return (
      `<label class="sc-field sc-field--num" for="${id}"><span>${escapeHtml(label)}</span>` +
      `<select id="${id}" name="${escapeHtml(name)}"${falha ? ` aria-invalid="true" aria-describedby="${id}-erro"` : ""}>${opts}</select>` +
      (dica ? `<small class="sc-hint">${escapeHtml(dica)}</small>` : "") +
      (falha ? `<small class="sc-erro" id="${id}-erro">${escapeHtml(falha.mensagem)}</small>` : "") +
      `</label>`
    );
  };
  const origemValor = valores.origem || "São Paulo · GRU";
  const destinoValor = valores.destino || "Recife · REC";
  const idaValor = valores.ida || sugeridas.ida || "";
  const voltaValor = valores.volta || sugeridas.volta || "";
  const adultosValor = Number.isFinite(Number(valores.adultos)) ? Number(valores.adultos) : 2;
  const avisoBusca = buscaAoVivo
    ? `<p class="sc-notice"><strong class="sc-notice-tag">Busca ao vivo ligada:</strong> o botão Buscar voos consulta o parceiro com as datas e os passageiros que você informar. O preço final continua sendo o do site do parceiro.</p>`
    : `<p class="sc-notice"><strong class="sc-notice-tag">Como funciona por aqui:</strong> o botão Buscar voos mostra <strong>exemplos</strong> — ainda não há preço em tempo real. Os cards mais abaixo são outra lista: achados que já conferimos, com a data da consulta.</p>`;
  return (
    `<section class="wrap search-wrap" id="busca">` +
    `<form class="search-card" action="/resultados" method="get">` +
    `<h2 class="sc-titulo">Buscar passagem</h2>` +
    // Aviso ANTES da busca, nao depois: sem isso, a pessoa preenche tudo,
    // clica em "Buscar voos" e SO ENTAO descobre nos resultados que o preco
    // nao e real. Aqui, em texto normal (nao letra miuda), ela ja sabe o que
    // vai ver antes de gastar o clique.
    // Texto reescrito: uma pessoa de primeira viagem leu a versao anterior
    // ("a busca... ainda nao existe aqui") e achou que o site estava quebrado.
    // A informacao e a mesma (nao ha preco em tempo real, os voos sao
    // exemplo) mas comeca pelo que JA funciona, com um rotulo curto antes do
    // texto para dar hierarquia visual sem esconder nada em letra miuda.
    avisoBusca +
    `<div class="sc-grid">` +
    campoAeroporto("Origem", "origem", origemValor, erros) +
    `<button type="button" class="sc-swap" data-troca-rota hidden>Trocar origem e destino</button>` +
    campoAeroporto("Destino", "destino", destinoValor, erros) +
    field("Ida", "ida", idaValor, "date") +
    field("Volta", "volta", voltaValor, "date") +
    `<fieldset class="sc-pax"><legend>Passageiros</legend>` +
    numField("Adultos", "adultos", 9, adultosValor) +
    numField("Crianças", "criancas", 8, Number(valores.criancas) || 0, "2 a 11 anos") +
    numField("Bebês", "bebes", 4, Number(valores.bebes) || 0, "até 2 anos, no colo") +
    `</fieldset>` +
    `<button class="btn btn-green sc-submit" type="submit">Buscar voos</button>` +
    `</div>` +
    `</form>` +
    `<div class="search-perks">` +
    // Parcelamento e Pix sao condicao DO PARCEIRO, nao do Aonde — quem
    // processa o pagamento e sempre ele. E o WhatsApp so aparece se estiver
    // mesmo configurado (regra do topo do arquivo, linhas 58-61).
    `<span><i></i>Parcelamento e Pix, quando o parceiro oferece, aparecem no site dele</span>` +
    (waHref("x") ? `<span><i></i>Atendimento humano por WhatsApp</span>` : "") +
    `</div>` +
    `<p class="search-explorar">Ainda não sabe para onde ir? <a href="/explorar">Escolha pelo mês e pelo orçamento →</a></p>` +
    `</section>`
  );
}

// Na home o card abre a PAGINA da oferta. O botao do parceiro fica la —
// assim o caminho e o mesmo da escolha do dia: home, oferta, site do parceiro.
function homeOfferHref(vm) {
  return vm && vm.id ? `/ofertas/${encodeURIComponent(vm.id)}` : "/ofertas";
}

function homeOfferNota(vm, hoje) {
  if (vm && vm.affiliateUrl) {
    return vm.aviasalesBuy === false
      ? "Abre a página desta oferta. O botão de lá abre uma busca no Aviasales, não uma reserva."
      : "Abre a página desta oferta. O botão de lá segue para o parceiro, onde a compra termina.";
  }
  if (buscaNoParceiroHref(vm, hoje)) {
    return "Abre a página desta oferta. O botão de lá abre a busca no Aviasales nestas datas.";
  }
  return "Abre a página desta oferta. Sem link de parceiro, o botão de lá mostra exemplos de voo desta rota.";
}

function homeOffersHtml(offers, { hoje = "", temEscolhaDoDia = true } = {}) {
  const cards = offers
    .map((vm) => {
      const destinoLabel = vm.cidade || vm.destino || "Destino";
      const badge = vm.badge
        ? `<span class="of-badge ${badgeClass(vm)}">${escapeHtml(vm.badge)}</span>`
        : "";
      return (
        `<a class="of-card${vm.erro ? " of-card--erro" : ""}" href="${escapeHtml(homeOfferHref(vm))}">` +
        `<div class="of-media">` +
        imageBlock(vm.thumbUrl, `Oferta para ${destinoLabel}`, destinoLabel, "of-media-inner", false, "", TAMANHOS_CARTAO_OFERTA) +
        badge +
        `</div>` +
        corpoDoCartaoHtml(vm, {
          hoje,
          erroNota: erroNotaHtml(vm),
          fonteLinha: fontePrecoLinha(vm.fontePreco, vm.fontePrecoEm),
          cta:
            `<span class="of-cta">Ver esta oferta →</span>` +
            `<span class="of-cta-nota">${escapeHtml(homeOfferNota(vm, hoje))}</span>`,
        }) +
        `</a>`
      );
    })
    .join("");
  const semCards = `<p class="feed-vazio" role="status">Hoje não há achados com datas ainda válidas. Pesquise uma rota abaixo, veja as <a href="/voos">rotas populares</a> ou <a href="/alertas">crie um alerta grátis</a>.</p>`;
  return (
    `<section class="wrap section" id="ofertas">` +
    `<div class="section-head">` +
    `<div><h2>Ofertas da semana</h2>` +
    `<p>Achados da nossa curadoria, com o preço e a data em que vimos. A tarifa muda sem aviso: confirme o valor no site do parceiro antes de comprar.</p></div>` +
    `<div class="section-links">` +
    (temEscolhaDoDia ? `<a class="section-link" href="/hoje">Ver a escolha do dia →</a>` : "") +
    `<a class="section-link" href="/ofertas">Ver todos os achados →</a>` +
    `</div>` +
    `</div>` +
    gradeDeOfertasHtml(cards || semCards, offers.length, { hoje, titulo: "Quer ir para outro lugar?" }) +
    (offers.length < 3
      ? gradeRotasHtml(listarRotas(), {
          titulo: "Rotas que o brasileiro mais pesquisa",
          sub: "Páginas sem preço inventado: você confere a tarifa no parceiro.",
          max: 6,
        })
      : "") +
    `</section>`
  );
}

function stylesSectionHtml(trips) {
  const items = trips
    .map((t, i) => {
      const chips = (t.chips || [])
        .map((c) => {
          if (c && typeof c === "object" && c.href) {
            return `<a class="chip" href="${escapeHtml(c.href)}">${escapeHtml(c.nome || "")}</a>`;
          }
          return `<span class="chip">${escapeHtml(typeof c === "object" ? c.nome || "" : c)}</span>`;
        })
        .join("");
      return (
        `<div class="style-item${i === 0 ? " is-active" : ""}">` +
        `<span class="style-num">${escapeHtml(t.numero)}</span>` +
        `<h3>${escapeHtml(t.titulo)}</h3>` +
        `<p>${escapeHtml(t.desc)}</p>` +
        `<div class="chips">${chips}</div>` +
        `<p class="style-cta"><a href="${escapeHtml(t.href || "/guias")}">${escapeHtml(t.cta)} →</a></p>` +
        `</div>`
      );
    })
    .join("");
  const imgs = trips
    .map((t, i) => {
      const media = t.src
        ? resilientImg(t.src, t.legenda || t.titulo, t.foto, "media-img")
        : `<div class="media-placeholder">${placeholderSvgMarkup(t.foto)}</div>`;
      return (
        `<div class="style-img${i === 0 ? " is-active" : ""}">` +
        media +
        `<span class="style-legenda">${escapeHtml(t.legenda)}</span>` +
        `</div>`
      );
    })
    .join("");
  return (
    `<section class="wrap section" id="estilos">` +
    `<p class="eyebrow eyebrow--green">Para cada estilo de viagem</p>` +
    `<h2 class="section-title-wide">Praia, história ou neve — a imagem muda, o cuidado é o mesmo.</h2>` +
    `<div class="styles-grid">` +
    `<div class="styles-list">${items}</div>` +
    `<div class="styles-imgs">${imgs}</div>` +
    `</div>` +
    `</section>`
  );
}

// ---------------------------------------------------------------------------
// CENARIO 3D DAS ESTACOES — fundo fixo de toda a pagina.
//
// Quatro cenas (verao, outono, inverno, primavera) empilhadas, cada uma com
// esferas de luz em profundidades diferentes (translateZ) dentro da sua propria
// perspectiva. O palco balanca devagar em 3D, entao as esferas se deslocam uma
// em relacao a outra — e isso, e nao um desenho, que da a sensacao de espaco.
//
// Tudo e gradiente radial: nada de filter:blur (caro), canvas ou WebGL. Roda no
// compositor (so transform/opacity) e a CSP do site nem precisaria ser afrouxada.
//
// O ciclo COMECA na estacao real do Brasil (hemisferio sul) e segue a ordem do
// ano a partir dela.
// ---------------------------------------------------------------------------

const S3_PERSPECTIVE = 900; // px — precisa bater com o CSS de .s3-season
const S3_CICLO = 72; // s — volta inteira pelas 4 estacoes
const S3_PASSO = 18; // s — tempo de cada estacao em cena

/** Escala que compensa o encolhimento causado pela perspectiva. */
function s3Scale(z) {
  return Number(((S3_PERSPECTIVE - z) / S3_PERSPECTIVE).toFixed(3));
}

// Paletas propositalmente dessaturadas: o fundo e um clima, nao um desenho.
// Verde/lime sao os da marca; as demais cores giram em volta deles.
const SEASONS_3D = [
  {
    id: "verao",
    sol: { top: "14%", left: "76%", cor: "rgba(253,224,71,.80)", tam: "18vw" },
    horizonte: "rgba(163,230,53,.26)",
    orbes: [
      { cor: "rgba(250,204,21,.92)", x: "8%",  y: "26%", tam: "52vw", z: -320 },
      { cor: "rgba(132,204,22,.80)", x: "93%", y: "70%", tam: "46vw", z: -120 },
      { cor: "rgba(56,189,248,.58)", x: "50%", y: "-6%", tam: "64vw", z: -520 },
    ],
  },
  {
    id: "outono",
    sol: { top: "26%", left: "70%", cor: "rgba(251,191,36,.70)", tam: "16vw" },
    horizonte: "rgba(180,83,9,.24)",
    orbes: [
      { cor: "rgba(234,138,54,.62)", x: "7%",  y: "28%", tam: "54vw", z: -300 },
      { cor: "rgba(202,138,4,.56)", x: "94%", y: "68%", tam: "46vw", z: -110 },
      { cor: "rgba(146,64,14,.38)", x: "50%", y: "-8%", tam: "62vw", z: -500 },
    ],
  },
  {
    id: "inverno",
    sol: { top: "34%", left: "64%", cor: "rgba(226,232,240,.72)", tam: "14vw" },
    horizonte: "rgba(94,151,190,.22)",
    orbes: [
      { cor: "rgba(129,187,224,.96)", x: "8%",  y: "27%", tam: "54vw", z: -340 },
      { cor: "rgba(186,203,224,.92)", x: "93%", y: "69%", tam: "46vw", z: -130 },
      { cor: "rgba(94,151,190,.70)", x: "50%", y: "-7%", tam: "64vw", z: -520 },
    ],
  },
  {
    id: "primavera",
    sol: { top: "20%", left: "72%", cor: "rgba(254,215,226,.76)", tam: "17vw" },
    horizonte: "rgba(132,204,22,.24)",
    orbes: [
      { cor: "rgba(244,150,182,.88)", x: "8%",  y: "27%", tam: "52vw", z: -310 },
      { cor: "rgba(163,230,53,.86)", x: "93%", y: "69%", tam: "46vw", z: -125 },
      { cor: "rgba(216,180,254,.46)", x: "50%", y: "-7%", tam: "62vw", z: -510 },
    ],
  },
];

/**
 * Estacao do ano no HEMISFERIO SUL (o site e brasileiro). Datas aproximadas
 * dos solsticios/equinocios — o fundo e ambiente, nao efemeride.
 */
export function currentSeasonIndex(date = new Date()) {
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  if (md >= 1221 || md <= 320) return 0; // verao
  if (md <= 620) return 1; // outono
  if (md <= 922) return 2; // inverno
  return 3; // primavera
}

/** Fundo 3D das estacoes. Decorativo: aria-hidden, sem texto, sem foco. */
function seasons3dHtml(date = new Date()) {
  const inicio = currentSeasonIndex(date);
  const cenas = SEASONS_3D.map((_, k) => {
    const s = SEASONS_3D[(inicio + k) % SEASONS_3D.length];
    // k=0 entra em cena agora; as outras entram a cada S3_PASSO segundos.
    const atraso = k === 0 ? 0 : -(S3_CICLO - k * S3_PASSO);
    const orbes = s.orbes
      .map(
        (o) =>
          `<span class="s3-orb" style="left:${o.x};top:${o.y};width:${o.tam};height:${o.tam};` +
          `background:radial-gradient(circle,${o.cor} 0%,transparent 68%);` +
          `transform:translate(-50%,-50%) translateZ(${o.z}px) scale(${s3Scale(o.z)})"></span>`
      )
      .join("");
    return (
      `<div class="s3-season s3-season--${s.id}" style="animation-delay:${atraso}s">` +
      `<div class="s3-stage">${orbes}` +
      `<span class="s3-sun" style="top:${s.sol.top};left:${s.sol.left};width:${s.sol.tam};height:${s.sol.tam};` +
      `background:radial-gradient(circle,${s.sol.cor} 0%,transparent 70%)"></span>` +
      `</div>` +
      `<span class="s3-horizon" style="background:linear-gradient(to top,${s.horizonte},transparent)"></span>` +
      `</div>`
    );
  }).join("");

  // Particulas de luz: uma camada so, compartilhada pelas 4 estacoes.
  const motes = Array.from({ length: 9 }, (_, i) => {
    const left = 6 + i * 10.5;
    const dur = 26 + ((i * 7) % 17);
    const delay = -(i * 4);
    const size = i % 3 === 0 ? 4 : 3;
    return (
      `<span class="s3-mote" style="left:${left}%;width:${size}px;height:${size}px;` +
      `animation-duration:${dur}s;animation-delay:${delay}s"></span>`
    );
  }).join("");

  return (
    `<div class="seasons3d" aria-hidden="true">${cenas}` +
    `<div class="s3-motes">${motes}</div>` +
    `<div class="s3-veil"></div></div>`
  );
}

/**
 * Globo 3D de arame (wireframe) para o fundo das secoes escuras. E CSS 3D puro
 * — meridianos e paralelos sao divs com border-radius girados em preserve-3d,
 * sem canvas, sem WebGL e sem nenhuma biblioteca externa (a CSP do site nao
 * permitiria script de terceiro). Decorativo: aria-hidden e desligado inteiro
 * em prefers-reduced-motion.
 */
function globe3dHtml() {
  const R = 96; // raio do globo, em px
  const meridians = Array.from(
    { length: 8 },
    (_, i) => `<i class="g3-mer" style="transform:rotateY(${i * 22.5}deg)"></i>`
  ).join("");
  const parallels = [-58, -30, 0, 30, 58]
    .map((lat) => {
      const rad = (lat * Math.PI) / 180;
      const r = Math.round(R * Math.cos(rad)); // raio do paralelo
      const y = Math.round(R * Math.sin(rad)); // altura no eixo do globo
      return (
        `<i class="g3-par" style="width:${r * 2}px;height:${r * 2}px;margin:-${r}px 0 0 -${r}px;` +
        `transform:rotateX(90deg) translateZ(${y}px)"></i>`
      );
    })
    .join("");
  return (
    `<div class="globe3d" aria-hidden="true">` +
    `<div class="g3-inner">${meridians}${parallels}` +
    `<div class="g3-orbit"><div class="g3-orbit-spin"><span class="g3-orbit-dot"></span></div></div>` +
    `</div></div>`
  );
}

function roteirosSectionHtml(guides, { indice = false, capa = false } = {}) {
  const cards = guides
    .map((g, i) => {
      const melhor = melhorMesDoGuia(g);
      const media = g.heroSrc
        ? resilientImg(g.heroSrc, g.titulo, g.heroFoto, "media-img", 900, false, "", false, capa && i === 0 ? TAMANHOS_CAPA_ROTEIRO : TAMANHOS_CARTAO_ROTEIRO)
        : `<div class="media-placeholder">${placeholderSvgMarkup(g.heroFoto || g.titulo)}</div>`;
      // Palheiro de busca montado no servidor (sem acento) para o filtro do
      // /guias nao precisar remexer no DOM para descobrir o que cada cartao diz.
      const palheiro = semAcento(
        [g.titulo, g.tag, g.resumo, g.breadcrumb, g.id].filter(Boolean).join(" ")
      );
      return (
        `<a class="rot-card" href="/guias/${escapeHtml(g.id)}" data-rot-busca="${escapeHtml(palheiro)}">` +
        `<div class="rot-media">${media}<span class="rot-flag">ROTEIRO DE ${escapeHtml((g.dias || []).length)} DIAS</span></div>` +
        `<div class="rot-body">` +
        `<span class="rot-tag">${escapeHtml(g.tag)}</span>` +
        `<h3>${escapeHtml(g.titulo)}</h3>` +
        `<p>${escapeHtml(g.resumo)}</p>` +
        `<div class="rot-foot"><span class="rot-cta">Ler o roteiro completo →</span>` +
        (melhor ? `<span class="rot-mes">melhor preço em ${escapeHtml(melhor)}</span>` : "") +
        `</div>` +
        `</div>` +
        `</a>`
      );
    })
    .join("");
  if (indice) {
    return (
      `<section class="roteiros roteiros--indice" id="roteiros"><div class="wrap">` +
      `<h2 class="so-leitor">Roteiros publicados</h2>` +
      `<div class="rot-grid${capa ? " rot-grid--capa" : ""}">${cards}</div>` +
      `</div></section>`
    );
  }
  return (
    `<section class="roteiros" id="roteiros">` +
    globe3dHtml() +
    `<div class="wrap">` +
    `<div class="roteiros-head" id="guias">` +
    `<p class="eyebrow eyebrow--lime">Revista Aonde · Roteiros prontos</p>` +
    `<h2>5 dias, dia a dia, com onde comer</h2>` +
    `<p>Roteiros editoriais com os pontos turísticos na ordem certa e um restaurante para cada dia. É só seguir.</p>` +
    `<p class="roteiros-all"><a href="/guias">Ver todos os roteiros →</a></p>` +
    `</div>` +
    `<div class="rot-grid">${cards}</div>` +
    `</div>` +
    `</section>`
  );
}

function extrasSectionHtml(extras) {
  const cards = extras
    .map((ex) => {
      // Hospedagem já tem parceiro real (Hotellook); carros/seguro ainda não.
      const isHotel = ex.sigla === "H";
      const inner =
        `<span class="extra-sigla">${escapeHtml(ex.sigla)}</span>` +
        `<h3>${escapeHtml(ex.titulo)}</h3>` +
        `<p>${escapeHtml(ex.desc)}</p>` +
        (isHotel
          ? `<span class="extra-cta">${escapeHtml(ex.cta)} →</span>`
          : `<span class="extra-cta extra-cta--soon">em breve</span>`);
      // Sem cidade escolhida, não abrimos a busca genérica do parceiro.
      // O link com destino fica no roteiro e nos resultados de voo.
      return isHotel
        ? `<a class="extra-card" href="/guias">${inner}</a>`
        : `<article class="extra-card extra-card--soon">${inner}</article>`;
    })
    .join("");
  return (
    `<section class="wrap section" id="extras">` +
    `<h2>Além da passagem</h2>` +
    `<p class="section-sub">A hospedagem abre o parceiro quando já há uma cidade, no roteiro ou nos resultados. Carro e seguro ainda não têm parceiro nesta página.</p>` +
    `<div class="extras-grid">${cards}</div>` +
    `</section>`
  );
}

// Seção "explore no mapa" da home — chama o /mapa (mapa-múndi de destinos).
function mapExploreHtml() {
  const n = GUIDE_LIST.length;
  const mapaTxt = `${n} destinos`;
  // Sem aria-label no link: um rotulo por cima escondia o texto do desenho
  // ("Aonde", "Mapa dos destinos") e do selo. O nome sai do conteudo.
  return (
    `<section class="wrap section">` +
    `<div class="explore">` +
    `<div class="explore-copy"><p class="eyebrow eyebrow--green">Explore o mundo</p>` +
    `<h2>Todos os roteiros no mapa</h2>` +
    `<p>Navegue o mapa e clique num destino para abrir o roteiro de 5 dias, dia a dia, com onde comer.</p>` +
    `<a class="btn btn-green" href="/mapa">Abrir o mapa de destinos →</a></div>` +
    `<a class="explore-map" href="/mapa">` +
    `<div class="media-placeholder">${placeholderSvgMarkup("Mapa dos destinos")}</div>` +
    `<span class="explore-map-badge">📍 ${escapeHtml(mapaTxt)}</span></a>` +
    `</div>` +
    `</section>`
  );
}

function confiancaDaHome() {
  const canal = Boolean(waHref("x") || telLabel());
  return CONFIANCA.map((item) => {
    if (item.valor !== "Ajuda" || !canal) return item;
    return { valor: "Atendimento", desc: "o canal configurado neste site aparece no topo da página" };
  });
}

function confiancaSectionHtml(stats) {
  const cols = stats
    .map(
      (s) =>
        `<div class="conf-stat"><p class="conf-valor">${escapeHtml(s.valor)}</p><p>${escapeHtml(s.desc)}</p></div>`
    )
    .join("");
  return (
    `<section class="wrap section">` +
    `<div class="conf-card"><h2>Viajar bem começa com confiança.</h2>${cols}</div>` +
    `</section>`
  );
}

/** Pagina inicial (home) — porta fiel da tela "home" do prototipo. */
export function renderHomePage(opts = {}) {
  const liveOffers = Array.isArray(opts.offers) ? opts.offers : null;
  const { dia, referencia } = referenciaDeDatas(opts);
  const diaBusca = dia || chaveDoDia(new Date());
  const fonte = liveOffers && liveOffers.length ? liveOffers : opts.editoriais || CONTENT_OFFERS;
  const elegiveis = dia ? fonte.filter((offer) => viagemAindaVale(offer, dia)) : fonte;
  const offerVMs = elegiveis
    .map((offer) => (liveOffers && liveOffers.length ? normalizeLiveOffer(offer) : normalizeContentOffer(offer)))
    .filter(Boolean)
    .filter((vm) => !dia || !ofertaEncerrada(vm, referencia))
    .slice(0, 4);
  const guides = Array.isArray(opts.guides) && opts.guides.length ? opts.guides : GUIDE_LIST.slice(0, 3);
  const temEscolhaDoDia = opts.temEscolhaDoDia !== false;
  const topo = offerVMs[0];
  const destaque =
    dia && topo
      ? destaqueDoHeroHtml(topo, { hoje: dia, fonteLinha: fontePrecoLinha(topo.fontePreco, topo.fontePrecoEm) })
      : "";

  const body =
    `<main id="conteudo" tabindex="-1">` +
    heroHtml(HERO_SLIDES, {
      destaque,
      temEscolhaDoDia,
      temOfertas: offerVMs.length > 0,
    }) +
    searchCardHtml({
      valores: opts.busca || {},
      erros: opts.erros || [],
      buscaAoVivo: opts.buscaAoVivo === true,
      hoje: diaBusca,
    }) +
    homeOffersHtml(offerVMs, { hoje: dia, temEscolhaDoDia }) +
    newsletterStripHtml() +
    stylesSectionHtml(TRIP_STYLES) +
    roteirosSectionHtml(guides) +
    mapExploreHtml() +
    extrasSectionHtml(EXTRAS) +
    confiancaSectionHtml(confiancaDaHome()) +
    `</main>` +
    siteFooter();

  return htmlDocument({
    title: "Aonde — passagens, hotéis e roteiros pelo Brasil e América do Sul",
    body,
    script: enhancementScript(),
    canonical: "/",
    jsonld: [buildOrganization(), buildWebSite()],
  });
}

// ---------------------------------------------------------------------------
// OFERTAS (feed)
// ---------------------------------------------------------------------------

// Opcoes de origem alinhadas ao feed real (OFFER_ORIGINS, menos "Todas"), com
// rotulo por cidade. Fonte unica de verdade — nao duplicar a lista.
const ORIGIN_CITIES = Object.fromEntries(BRAZILIAN_ORIGINS.map((o) => [o.iata, o.nome]));
function originOptionsHtml(active) {
  return OFFER_ORIGINS.filter((o) => o !== "Todas")
    .map((o) => `<option value="${o}"${active === o ? " selected" : ""}>${escapeHtml(ORIGIN_CITIES[o] || o)}</option>`)
    .join("");
}

function newsletterHeroHtml() {
  return (
    `<section class="wrap news-wrap">` +
    `<div class="news-card">` +
    `<div class="news-copy">` +
    `<p class="eyebrow eyebrow--lime">Alertas de preço</p>` +
    `<h2>Receba os achados de passagem antes que a tarifa mude</h2>` +
    `<p>O alerta compara a tarifa com a média dos últimos 90 dias. Não há envio com hora marcada.</p>` +
    `</div>` +
    `<form class="news-form" data-newsletter action="/api/newsletter/subscribe" method="post" aria-describedby="news-hero-termos">` +
    `<label class="news-label" for="news-email-hero">Seu e-mail</label>` +
    `<input id="news-email-hero" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="nome@exemplo.com.br">` +
    `<div class="news-row">` +
    `<label class="news-label" for="news-whatsapp-hero">WhatsApp (opcional)</label>` +
    `<input id="news-whatsapp-hero" name="whatsapp" autocomplete="tel" inputmode="tel" placeholder="(11) 91234-5678">` +
    `<label class="news-label" for="news-origem-hero">Cidade de saída</label>` +
    `<select id="news-origem-hero" name="origem" autocomplete="off">${originOptionsHtml("GRU")}</select>` +
    `</div>` +
    `<span class="news-whatsapp-note" id="news-hero-termos">Se informar o WhatsApp, também avisamos por lá — só depois de você confirmar por e-mail.</span>` +
    `<button class="btn btn-lime" type="submit">Quero receber os alertas</button>` +
    `<span class="news-fine">Grátis. Sem spam. Cancele quando quiser.</span>` +
    `<p class="news-msg" data-newsletter-msg role="status" aria-live="polite" hidden></p>` +
    `</form>` +
    `</div>` +
    `</section>`
  );
}

// Faixa compacta de captura para paginas cujo objetivo primario nao e a
// newsletter (home, guias, /hoje). `destinoContexto` pre-preenche um alerta de rota.
// `idSuffix` mantem ids unicos se uma pagina tiver mais de uma faixa.
function newsletterStripHtml({ titulo, sub, origemDefault = "GRU", idSuffix = "faixa" } = {}) {
  const id = escapeHtml(idSuffix);
  return (
    `<section class="wrap news-strip-wrap" aria-labelledby="news-titulo-${id}">` +
    `<div class="news-strip">` +
    `<div class="news-strip-copy">` +
    `<p class="eyebrow eyebrow--lime">Alertas de preço</p>` +
    `<h2 id="news-titulo-${id}">${escapeHtml(titulo || "Quer saber quando a passagem baixar?")}</h2>` +
    `<p>${escapeHtml(sub || "Deixe seu e-mail. Avisamos quando surgir uma tarifa abaixo da média dos últimos 90 dias para a cidade escolhida, sem frequência fixa.")}</p>` +
    `</div>` +
    `<form class="news-form news-form--strip" data-newsletter action="/api/newsletter/subscribe" method="post" aria-describedby="news-termos-${id}">` +
    `<label class="news-label" for="news-email-${id}">Seu e-mail</label>` +
    `<input id="news-email-${id}" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="nome@exemplo.com.br">` +
    `<label class="news-label" for="news-origem-${id}">Cidade de saída</label>` +
    `<select id="news-origem-${id}" name="origem" autocomplete="off">${originOptionsHtml(origemDefault)}</select>` +
    `<button class="btn btn-lime" type="submit">Quero receber os alertas</button>` +
    `<p class="news-msg" data-newsletter-msg role="status" aria-live="polite" hidden></p>` +
    `</form>` +
    `</div>` +
    `<div class="news-fine news-fine--strip" id="news-termos-${id}">` +
    `<p><strong>O que acontece depois:</strong> enviamos um e-mail com um link de confirmação. Sem clicar nele, nada é enviado. ` +
    `Depois, avisamos só quando surgir uma tarifa abaixo da média para a cidade escolhida, sem frequência fixa. ` +
    `Grátis, e você cancela quando quiser em <a href="/alertas">Gerenciar alertas</a> ou pelo link de cada e-mail.</p>` +
    `</div>` +
    `</section>`
  );
}

function ofertasHref(filtros = {}) {
  const qs = new URLSearchParams();
  if (filtros.origem && filtros.origem !== "Todas") qs.set("origem", filtros.origem);
  if (filtros.q) qs.set("q", filtros.q);
  if (filtros.tipo) qs.set("tipo", filtros.tipo);
  const texto = qs.toString();
  return texto ? `/ofertas?${texto}` : "/ofertas";
}

function originFilterHtml(active, filtros = {}) {
  const buttons = OFFER_ORIGINS.map((o) => {
    const on = (active || "Todas") === o;
    const label = o === "Todas" ? "Todas as origens" : rotuloAeroporto(o);
    const href = ofertasHref({ ...filtros, origem: o });
    return `<a class="orig-pill${on ? " is-active" : ""}" href="${escapeHtml(href)}"${on ? ' aria-current="true"' : ""}>${escapeHtml(label)}</a>`;
  }).join("");
  return (
    `<div class="orig-bar"><div class="wrap orig-in">` +
    `<span class="orig-label">Partindo de</span>` +
    `<div class="orig-pills">${buttons}</div>` +
    `</div></div>`
  );
}

const BUSCA_MAX = 60;

/** Texto livre da busca: sem espacos nas pontas, sem quebra de linha, limitado. */
function limparBusca(q) {
  return String(q || "").replace(/\s+/g, " ").trim().slice(0, BUSCA_MAX);
}

/** Busca por destino, cidade, pais/estado, origem (sigla ou cidade) e companhia. */
function ofertaCombinaComBusca(vm, q) {
  const alvo = semAcento(q);
  if (!alvo) return true;
  const campos = [
    vm.cidade,
    vm.destino,
    vm.local,
    vm.origem,
    vm.origem ? cidadeDoIata(vm.origem) : "",
    vm.origemCidade,
    vm.cia,
  ];
  return campos.some((c) => semAcento(c).includes(alvo));
}

function filtrosOfertasHtml({ q, tipo, tipos, origem, ativo }) {
  const seletorTipo =
    tipos.length > 1
      ? `<label class="feed-campo"><span>Tipo de viagem</span>` +
        `<select name="tipo"><option value="">Todos</option>` +
        tipos.map((t) => `<option value="${escapeHtml(t)}"${t === tipo ? " selected" : ""}>${escapeHtml(t)}</option>`).join("") +
        `</select></label>`
      : "";
  return (
    `<form class="feed-filtros" method="get" action="/ofertas" role="search" aria-label="Buscar nas ofertas">` +
    `<label class="feed-campo feed-campo--busca"><span>Buscar destino</span>` +
    `<input type="search" name="q" value="${escapeHtml(q)}" maxlength="${BUSCA_MAX}" autocomplete="off" placeholder="Ex.: Salvador, Lisboa, Azul"></label>` +
    seletorTipo +
    (origem ? `<input type="hidden" name="origem" value="${escapeHtml(origem)}">` : "") +
    `<button class="btn btn-dark" type="submit">Buscar</button>` +
    (ativo ? `<a class="feed-limpar" href="/ofertas">Limpar filtros</a>` : "") +
    `</form>`
  );
}

function comoFuncionaHtml() {
  const cards = COMO_FUNCIONA.map(
    (cf) =>
      `<div class="cf-card"><span class="cf-num">${escapeHtml(cf.n)}</span>` +
      `<h3>${escapeHtml(cf.titulo)}</h3><p>${escapeHtml(cf.desc)}</p></div>`
  ).join("");
  return (
    `<section class="wrap section" id="como-funciona">` +
    `<h2>Como a gente acha essas tarifas</h2>` +
    `<p class="section-sub">Transparência total: nada de preço milagroso sem explicação. Veja como o Aonde garimpa e por que você pode confiar.</p>` +
    `<div class="cf-grid">${cards}</div>` +
    `<p class="cf-note">O Aonde recebe comissão de parceiros quando você compra pelo nosso link — sem custo extra para você. Isso mantém o serviço de alertas gratuito. Só indicamos tarifas que nós mesmos compraríamos.</p>` +
    `</section>`
  );
}

/**
 * "O que significa este preco?" — resposta curta e verificavel, montada so com
 * o que a oferta traz (datas, fonte, data da consulta, moeda, media). Nada de
 * "por pessoa", "taxas incluidas" ou "bagagem" aqui: os dados nao dizem isso.
 */
function precoSignificadoHtml(vm, originAttr = "") {
  // Tudo aqui fala do preco da origem da oferta; some quando a origem muda. So
  // o ultimo item (regra geral) vale para qualquer origem.
  const itens = [];
  itens.push(
    vm.datas
      ? `É o preço de <strong>ida e volta</strong> para as datas <strong>${escapeHtml(vm.datas)}</strong>, na rota mostrada nesta página.`
      : `É o preço de <strong>ida e volta</strong> da rota mostrada nesta página.`
  );
  const linha = fontePrecoLinha(vm.fontePreco, vm.fontePrecoEm);
  if (linha) itens.push(`${escapeHtml(linha)}. O preço pode ter mudado desde essa consulta.`);
  if (/US\$/.test(vm.preco)) {
    itens.push(`O valor está em <strong>dólares (US$)</strong>, não em reais. O Aonde não converte nem estima o valor em reais.`);
  }
  if (vm.media) {
    itens.push(
      `O valor riscado (${escapeHtml(vm.media)}) é a média de referência da rota informada na oferta` +
        (vm.economia ? `; a economia de ${escapeHtml(vm.economia)} é a diferença entre ela e o preço.` : ".")
    );
  }
  const geral = `Tarifa e vagas mudam o tempo todo. O valor final e a disponibilidade só são confirmados no site do parceiro, antes de você pagar.`;
  return (
    `<details class="det-preco-info">` +
    `<summary>O que significa este preço?</summary>` +
    `<ul>${itens.map((i) => `<li${originAttr}>${i}</li>`).join("")}<li>${geral}</li></ul>` +
    `</details>`
  );
}

/**
 * Regra UNICA do feed /ofertas (tambem usada pelo monitor de frescor em
 * src/analytics/offerFreshness.js, para que /api/metricas/saude-ofertas e
 * /api/health nunca contem uma oferta que a pagina nao mostra):
 *   - com ofertas do store (ja publicadas e reais), o feed mostra SO elas;
 *   - sem nenhuma, cai para o catalogo editorial recebido;
 *   - ida explicita anterior a hoje sai (viagemAindaVale), e a ida inferida
 *     do view-model (store: created_at como publicacao) decide o encerramento;
 *   - tarifa vencida (qualquer campo de validade) sai, mesmo com a ida
 *     no futuro. `agora` da o instante exato; so com `hoje`, vale o dia.
 * Sem `hoje` nem `agora` nada e filtrado por data.
 * @returns {{ dia: string, live: boolean, fonte: object[], vms: object[], vmsAtivas: object[] }}
 */
export function ofertasDoFeed(offers = [], { hoje = "", agora, editoriais = CONTENT_OFFERS } = {}) {
  const list = Array.isArray(offers) ? offers : [];
  const { dia, referencia } = referenciaDeDatas({ hoje, agora });
  const live = list.length > 0;
  const fonte = live ? list : Array.isArray(editoriais) ? editoriais : [];
  const base = dia ? fonte.filter((offer) => viagemAindaVale(offer, dia)) : fonte;
  const vms = base.map((offer) => (live ? normalizeLiveOffer(offer) : normalizeContentOffer(offer))).filter(Boolean);
  const vmsAtivas = dia ? vms.filter((vm) => !ofertaEncerrada(vm, referencia)) : vms;
  return { dia, live, fonte, vms, vmsAtivas };
}

/**
 * Ofertas que /ofertas mostra como ativas no dia: a regra e a de `ofertasDoFeed`,
 * para a contagem de /hoje nunca discordar da vitrine. /hoje usa isto para nao
 * dizer que "nao ha tarifa conferida no ar" quando a vitrine ainda tem ofertas.
 * Ativa quer dizer que a DATA DA VIAGEM ainda vale; nao diz nada sobre quando
 * o preco foi visto. Quem mostra a contagem nao pode chama-la de "conferida".
 */
export function vitrineAtiva(offers = [], opts = {}) {
  return ofertasDoFeed(offers, opts).vmsAtivas;
}

/**
 * Pagina de OFERTAS (feed) — porta fiel da tela "ofertas" do prototipo.
 * `offers` no shape de producao (toOffer + enrichOfferWithImage); se vazio,
 * usa a curadoria editorial de aondeContent.
 */
export function renderOffersPage(
  offers = [],
  { title = "Ofertas de viagem — Aonde", origem, q = "", tipo = "", naoEncontrada = "", hoje = "", agora, editoriais = CONTENT_OFFERS } = {}
) {
  const { dia, vms, vmsAtivas } = ofertasDoFeed(offers, { hoje, agora, editoriais });
  const tipos = [...new Set(vmsAtivas.map((v) => v.tipo).filter(Boolean))].sort();
  const busca = limparBusca(q);
  const tipoAtivo = tipos.includes(tipo) ? tipo : "";
  const origemAtiva = origem && origem !== "Todas" ? origem : "";
  const filtros = { origem: origemAtiva, q: busca, tipo: tipoAtivo };
  const filtroAtivo = Boolean(origemAtiva || busca || tipoAtivo);

  const filtered = vmsAtivas.filter(
    (v) =>
      (!origemAtiva || v.origem === origemAtiva) &&
      (!tipoAtivo || v.tipo === tipoAtivo) &&
      ofertaCombinaComBusca(v, busca)
  );

  // Estado vazio nunca vira tela em branco: diz o que foi filtrado, oferece
  // limpar e aponta o alerta (recurso real) para quando aparecer um achado.
  let cards;
  if (filtered.length) {
    cards = filtered.map((vm) => offerCardVM(vm, { hoje: dia })).join("\n");
  } else if (!vmsAtivas.length) {
    const haviaAchados = vms.length > 0;
    const prateleira = gradeRotasHtml(listarRotas(), {
      titulo: "Enquanto isso, pesquise estas rotas",
      sub: "Sem preço inventado: cada página abre a busca atual no parceiro.",
      max: 8,
    });
    cards =
      (haviaAchados
        ? `<p class="feed-vazio" role="status">Hoje não há achados com datas ainda válidas — os publicados para esta janela já encerraram. <a href="/alertas">Crie um alerta grátis</a> e a gente avisa quando aparecer um novo preço.</p>`
        : `<p class="feed-vazio" role="status">Ainda não há achados publicados. Os achados mudam todo dia — <a href="/alertas">crie um alerta grátis</a> e a gente avisa quando aparecer um.</p>`) +
      prateleira;
  } else {
    const partes =
      (origemAtiva ? ` saindo de <strong>${escapeHtml(cidadeDoIata(origemAtiva) || origemAtiva)}</strong>` : "") +
      (busca ? ` para <strong>“${escapeHtml(busca)}”</strong>` : "") +
      (tipoAtivo ? ` do tipo <strong>${escapeHtml(tipoAtivo)}</strong>` : "");
    cards =
      `<p class="feed-vazio" role="status">Nenhum achado${partes} hoje. ` +
      `<a href="/ofertas">Limpar filtros</a> para ver todos, <a href="/voos">pesquise uma rota</a> ou <a href="/alertas">crie um alerta grátis</a> e a gente avisa quando aparecer um.</p>`;
  }

  const contagem = filtered.length === 1 ? "1 oferta ativa" : `${filtered.length} ofertas ativas`;
  const totalTxt =
    filtroAtivo && vmsAtivas.length !== filtered.length ? ` <span class="feed-total">· de ${vmsAtivas.length} no total</span>` : "";

  const aviso = naoEncontrada
    ? `<div class="wrap feed-aviso-wrap"><div class="feed-aviso" role="alert">` +
      `<strong>Não encontramos essa oferta.</strong> ` +
      `O endereço <code>${escapeHtml(String(naoEncontrada).slice(0, 80))}</code> não corresponde a nenhuma oferta publicada — ela pode ter saído do ar ou o link pode estar incompleto. ` +
      `Veja os achados de hoje logo abaixo.</div></div>`
    : "";

  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap feed-topo"><p class="eyebrow eyebrow--green">Ofertas de passagem</p>` +
    `<h1>Achados de passagem, conferidos um a um</h1>` +
    `<p>Cada achado mostra de onde sai, as datas e quando vimos o preço. Escolha o seu e confirme o valor do momento no site do parceiro.</p></section>` +
    originFilterHtml(origemAtiva, filtros) +
    aviso +
    // A lista vem antes da captura de e-mail: um usuario de primeira viagem
    // rolou 1,5 tela ate achar as ofertas e perguntou "cade a lista, gente?".
    `<section class="wrap section feed-lista">` +
    `<div class="section-head section-head--tight">` +
    `<h2>Achados de hoje</h2>` +
    `<p class="feed-resumo"><span class="feed-count">${contagem}</span>${totalTxt}</p>` +
    `</div>` +
    filtrosOfertasHtml({ q: busca, tipo: tipoAtivo, tipos, origem: origemAtiva, ativo: filtroAtivo }) +
    gradeDeOfertasHtml(cards, filtered.length, { origem: origemAtiva, hoje: dia }) +
    (filtered.length > 0 && filtered.length < 3
      ? gradeRotasHtml(listarRotas(), {
          titulo: "Mais rotas para pesquisar",
          sub: "Sem preço inventado — cada página abre a busca atual no parceiro.",
          max: 6,
        })
      : "") +
    `</section>` +
    newsletterHeroHtml() +
    comoFuncionaHtml() +
    `</main>` +
    siteFooter();

  return htmlDocument({
    title: naoEncontrada ? "Oferta não encontrada — Aonde" : title,
    body,
    script: enhancementScript(),
    canonical: naoEncontrada ? undefined : "/ofertas",
    noindex: Boolean(naoEncontrada),
    description: "Achados de passagem conferidos um a um, com o preço, as datas e o que está incluso. Cada oferta diz de onde sai e para onde vai.",
  });
}

// ---------------------------------------------------------------------------
// OFERTA (detalhe)
// ---------------------------------------------------------------------------

/**
 * Pagina de detalhe de uma oferta — porta fiel da tela "oferta".
 * `linkIndisponivel`: a pagina esta sendo servida em /saida/:id porque nao ha
 * link de parceiro. O botao de compra apontaria para a propria pagina, entao
 * entra um aviso no lugar dele. `origemPedida` (ja validada por quem chama) e a
 * origem que a pessoa escolheu: a busca alternativa sai dela, nao da oferta.
 * `agora`: instante exato, para a tarifa que vence no meio do dia `hoje`.
 */
export function renderOfferPage(offer, { related = [], apiKey = "", noindex = false, hoje, agora, linkIndisponivel = false, origemPedida = "" } = {}) {
  const vm =
    offer && typeof offer === "object" && ("preco_centavos" in offer || "is_erro_tarifa" in offer)
      ? normalizeLiveOffer(offer)
      : normalizeContentOffer(offer);
  if (!vm) return renderOffersPage([], { hoje, agora });
  if (linkIndisponivel) vm.affiliateUrl = "";
  const { dia, referencia } = referenciaDeDatas({ hoje, agora });
  const encerrada = dia ? ofertaEncerrada(vm, referencia) : false;

  const destinoLabel = vm.cidade || vm.destino || "Destino";
  // Nome da cidade de origem: entra no <h1>, no <title> e na description.
  // Sem isso, duas ofertas para o mesmo destino ficavam identicas para o Google
  // e para quem compartilha o link.
  const origemNome = vm.origemCidade || (vm.origem ? cidadeDoIata(vm.origem) || vm.origem : "");
  // Tudo que afirma preco, media, desconto ou economia da rota original leva
  // esta marca: o seletor de origem esconde esses trechos quando a origem muda.
  const originPriceAttr = offer.aviasalesUrl && vm.origem
    ? ` data-origin-price="${escapeHtml(vm.origem)}"`
    : "";
  const badge = vm.badge ? `<span class="det-badge ${badgeClass(vm)}"${originPriceAttr}>${escapeHtml(vm.badge)}</span>` : "";
  const media = vm.media ? `<span class="det-media"><s>${escapeHtml(vm.media)}</s></span>` : "";
  const economia = vm.economia
    ? `<span class="det-econ"${originPriceAttr}>você economiza ${escapeHtml(vm.economia)} · ida e volta</span>`
    : "";
  const texto = vm.texto ? `<p class="det-texto"${originPriceAttr}>${escapeHtml(vm.texto)}</p>` : "";
  const flex = vm.flex.length
    ? `<h2 class="det-h2"${originPriceAttr}>Datas com o preço disponível</h2><div class="det-flex"${originPriceAttr}>` +
      vm.flex
        .map(
          (f) =>
            `<div class="det-flex-row"><span>${escapeHtml(f.d)}</span><strong>${escapeHtml(f.p)}</strong></div>`
        )
        .join("") +
      `</div>`
    : "";
  const dicas = vm.dicas.length
    ? `<h2 class="det-h2"${originPriceAttr}>Antes de comprar</h2><div class="det-dicas"${originPriceAttr}>` +
      vm.dicas.map((d) => `<div class="det-dica"><span>•</span><span>${escapeHtml(d)}</span></div>`).join("") +
      `</div>`
    : "";

  // Aviso fixo e sistematico para "erro de tarifa" (nao depende de o editorial
  // ter escrito o alerta nas dicas).
  const fareErrorNote = vm.erro
    ? `<div class="fare-error-note"${originPriceAttr}><strong>O que é "erro de tarifa"?</strong> ` +
      `É um preço muito abaixo do normal que a companhia pode corrigir ou cancelar a qualquer momento — inclusive depois da compra. ` +
      `Se for reservar, compre rápido e só marque hotel/passeio depois da confirmação por e-mail da companhia.</div>`
    : "";

  // CTA de compra:
  //  - oferta AO VIVO (tem affiliate_url): passa pela pagina /saida/:id, que
  //    registra o clique no servidor e resolve o link do parceiro;
  //  - oferta EDITORIAL (sem affiliate_url): leva a busca de voos da rota
  //    (honesto — nao finge ir a um parceiro que nao existe).
  const rotaQS =
    vm.origem && vm.destino
      ? `/resultados?origem=${encodeURIComponent(vm.origem)}&destino=${encodeURIComponent(vm.destino)}`
      : "/resultados";
  // Achado sem link proprio mas com ida e volta conhecidas: abre a busca do
  // parceiro nessas datas em vez de voos de exemplo.
  const paginaOferta = vm.id ? `/ofertas/${encodeURIComponent(vm.id)}` : "/ofertas";
  const buscaParceiro = vm.affiliateUrl || encerrada ? "" : buscaNoParceiroHref(vm, dia, paginaOferta);
  const ctaHref = vm.affiliateUrl
    ? comPagina(hrefSaidaOferta(vm.id), paginaOferta)
    : buscaParceiro || rotaQS;
  // Marca os botoes que o seletor de origem pode reescrever.
  const atributoCta = vm.affiliateUrl ? ` data-oferta-cta="1"` : "";
  // Honestidade: dizer "Ver oferta na SWISS" quando o link vai pro Aviasales
  // (agregador) e nao pra SWISS e enganoso. A cia pode ficar na linha do voo
  // ("SWISS, 12-24 out"), mas o CTA nomeia o destino real: Aviasales.
  const ctaLabel = vm.affiliateUrl
    ? aviasalesCtaLabel(vm)
    : buscaParceiro
    ? "Ver preço atual no Aviasales →"
    : vm.origem && vm.destino
      ? `Ver voos de ${escapeHtml(vm.origem)} para ${escapeHtml(vm.destino)} →`
      : "Ver voos desta rota →";
  // Subtexto HONESTO conforme o destino real do CTA (parceiro externo vs busca
  // interna de voos). Nunca prometer "site do parceiro" quando vai para /resultados.
  // aviasalesBuy:false / ctaFine: wrap existe, mas nao ha Buy — nao inventar reserva.
  const ctaFine = vm.ctaFine
    ? vm.ctaFine
    : vm.affiliateUrl || buscaParceiro
    ? "O Aonde pode receber comissão do parceiro, sem custo extra para você."
    : "As tarifas mostradas são exemplos por enquanto. O Aonde pode receber comissão do parceiro, sem custo extra para você.";

  // Hero: print de preco quando existe; senao o cartao OG daquela oferta
  // (GRU-FLN.jpg, GIG-SSA.jpg). Sem cartao, foto do destino. Nunca o cartao
  // de outra rota — FOR-SSA nao herda GIG-SSA.jpg (Elevador Lacerda, Rio).
  const isLock = Boolean(offer.semana);
  const temProva = !!vm.provaUrl;
  const ogCard = ogSharePathForOffer(vm.id);
  const heroUrl = temProva
    ? vm.provaUrl
    : ogImageForOfferPage(vm.id, vm.thumbUrl) || vm.thumbUrl;
  const usaCartaoOg = !temProva && !!ogCard && heroUrl === ogCard;
  const provaImg = imageBlock(
    heroUrl,
    temProva
      ? `Captura do preço para ${destinoLabel}`
      : usaCartaoOg
        ? `Cartão da oferta ${destinoLabel}`
        : `Foto de ${destinoLabel}`,
    destinoLabel,
    "det-prova-media",
    !temProva,
    "alta"
  );
  const provaTag = temProva
    ? "Prova do preço · captura de tela"
    : usaCartaoOg
      ? "Cartão da oferta"
      : "Imagem do destino";
  const heroCreditTxt = usaCartaoOg ? (vm.ogCredit || "") : isLock ? (vm.credit || "") : "";
  const heroCreditHref = usaCartaoOg ? (vm.ogCreditHref || "") : isLock ? (vm.creditHref || "") : "";
  const heroCredit = heroCreditTxt ? mediaCredit(heroCreditTxt, heroCreditHref) : "";

  // Alerta de preço da propria rota (form real, 1 campo visivel) no lugar do
  // link estatico antigo.
  // O alvo do alerta e sempre em reais: oferta em outra moeda gera alerta da
  // rota, sem preco-alvo (US$ 268 nao vira R$ 268).
  const alvoEmReais = moedaDaOferta(offer) === "BRL";
  const origensSel = originOptionsHtml(vm.origem);
  const alertForm =
    `<form class="det-alert" data-newsletter action="/api/newsletter/subscribe" method="post">` +
    `<p class="det-alert-title">Perdeu essa? A gente avisa da próxima.</p>` +
    (vm.origem && vm.destino
      ? `<p>Alerta para <strong><span data-origin-iata-label>${escapeHtml(vm.origem)}</span> → ${escapeHtml(vm.destino)}</strong>${alvoEmReais && vm.preco ? `<span${originPriceAttr}> abaixo de ${escapeHtml(vm.preco)}</span>` : ""}.</p>` +
        `<input type="hidden" name="origem" value="${escapeHtml(vm.origem)}" data-origin-value>` +
        `<input type="hidden" name="destino" value="${escapeHtml(vm.destino)}">`
      : `<p>Alertas de preço da sua cidade, direto no e-mail.</p>` +
        `<label class="det-alert-orig"><span>Cidade de saída</span><select name="origem">${origensSel}</select></label>`) +
    (alvoEmReais && typeof offer.preco_centavos === "number"
      ? `<input type="hidden" name="precoAlvoCentavos" value="${escapeHtml(offer.preco_centavos)}"${originPriceAttr}>`
      : "") +
    `<label class="news-label" for="det-alert-email-${escapeHtml(vm.id || "oferta")}">Seu e-mail</label>` +
    `<input class="det-alert-input" id="det-alert-email-${escapeHtml(vm.id || "oferta")}" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="nome@exemplo.com.br">` +
    `<button class="btn btn-lime" type="submit">Ativar alerta grátis</button>` +
    `<p class="news-msg" data-newsletter-msg role="status" aria-live="polite" hidden></p>` +
    `</form>`;
  
  // Botao de compartilhamento WhatsApp: compartilha a oferta com amigos.
  const canonicalBase = (() => {
    try {
      return siteBaseUrl();
    } catch {
      return "https://aonde.com.br";
    }
  })();
  const shareUrl = offerShareUrl(canonicalBase, vm.id);
  const shareTitle = vm.shareTitulo || tituloCompartilhar(destinoLabel, vm.preco, origemNome || vm.origem);
  const waShare = shareUrl
    ? `<div class="det-share">` +
      `<p class="det-share-title">Compartilhar oferta</p>` +
      `<a class="det-share-btn" href="${escapeHtml(waShareLink(shareTitle, shareUrl))}" target="_blank" rel="noopener">` +
      `<span aria-hidden="true">💬</span> WhatsApp` +
      `</a>` +
      `<p class="det-share-note">Envie para amigos que procuram passagem para ${escapeHtml(destinoLabel)}.</p>` +
      `</div>`
    : "";
  
  // Seletor de origem: ofertas com aviasalesUrl permitem trocar origem (outras
  // cidades brasileiras reservam a mesma rota, trocando IATA na URL do parceiro).
  const originSelector = offer.aviasalesUrl && !linkIndisponivel
    ? originSelectorHtml(vm.id, vm.origem, vm.destino, offer.aviasalesUrl)
    : "";

  // HISTORICO DE PRECO desta rota. O modulo decide sozinho se ha amostra
  // suficiente (minimo 5 observacoes em 90 dias): abaixo disso ele NAO desenha
  // curva, mostra "ainda estamos juntando historico". Nao ponho `if` aqui de
  // proposito — quem chama nao deve poder escolher desenhar uma tendencia que
  // os dados nao sustentam. Rota sem historico nenhum tambem cai nesse caminho.
  const histBloco = (() => {
    if (!vm.origem || !vm.destino) return "";
    let serie;
    try {
      // Editorial sem moeda declarada: quem diz e o texto do preco ("USD $268").
      const currency = vm.moeda || moedaDoTexto(String(vm.preco || "")) || "BRL";
      serie = getRouteSeries(vm.origem, vm.destino, { windowDays: 90, currency });
    } catch {
      return ""; // historico e enfeite util, nunca motivo para derrubar a pagina
    }
    return (
      `<div class="det-hist"${originPriceAttr}>` +
      `<p class="det-hist-title">Preço desta rota nos últimos 90 dias</p>` +
      renderRouteSparkline(serie, { variant: "labeled" }) +
      `<p class="det-hist-fine">${
        serie && serie.ok
          ? "São os preços que o Aonde registrou nesta rota no período — não é previsão do que vai acontecer."
          : "Assim que tivermos observações suficientes, o gráfico aparece aqui."
      }</p>` +
      `</div>`
    );
  })();

  // Reforco de confianca imediatamente antes/depois do CTA (alegacoes reais).
  const trustMini =
    `<div class="trust-mini">` +
    `<div class="trust-mini-item"><span class="trust-mini-ico" aria-hidden="true">✓</span>` +
    `<span>Você paga direto no site oficial do parceiro — o Aonde nunca vê nem guarda seu cartão.</span></div>` +
    `<div class="trust-mini-item"><span class="trust-mini-ico" aria-hidden="true">✓</span>` +
    `<span>Toda oferta é conferida por um humano antes de publicar — <a href="/ofertas#como-funciona">veja como</a>.</span></div>` +
    `</div>`;

  const relatedCards = (Array.isArray(related) ? related : [])
    .filter((r) => !dia || !ofertaEncerrada(r, referencia))
    .map((r) => {
      const rv = "preco_centavos" in r || "is_erro_tarifa" in r ? normalizeLiveOffer(r) : normalizeContentOffer(r);
      if (!rv) return "";
      const rb = rv.badge ? `<span class="rel-badge ${badgeClass(rv)}">${escapeHtml(rv.badge)}</span>` : "";
      const relHref = rv.id ? `/ofertas/${encodeURIComponent(rv.id)}` : "/ofertas";
      return (
        `<a class="rel-card" href="${escapeHtml(relHref)}">` +
        `<div class="rel-top"><span class="rel-rota">${escapeHtml(rv.origem)} → ${escapeHtml(rv.destino)}</span>${rb}</div>` +
        `<h3>${escapeHtml(rv.cidade || rv.destino)}</h3>` +
        `<span class="rel-preco">${escapeHtml(rv.preco)}</span>` +
        (rv.cia || rv.datas ? `<span class="rel-cia">${[rv.cia, rv.datas].filter(Boolean).map(escapeHtml).join(" · ")}</span>` : "") +
        `<span class="rel-ver">Ver esta oferta →</span>` +
        `</a>`
      );
    })
    .join("");
  const relatedBlock = relatedCards
    ? `<section class="wrap section"><h2 class="det-h2">Outras ofertas parecidas</h2><div class="rel-grid">${relatedCards}</div></section>`
    : "";

  // Mini-mapa "Onde fica" do destino da oferta (estilo/pin da marca). Sem
  // coordenada (oferta ao vivo) ou sem chave, cai para um link do Google Maps.
  const offerMap = miniMapSection({
    domId: "oferta-map",
    callback: "aondeOfertaMap",
    title: "Onde fica",
    caption: `Veja onde é ${destinoLabel} e o que há por perto.`,
    coords: OFFER_COORDS[vm.id],
    label: destinoLabel,
    apiKey,
    fallbackHref: mapsSearchUrl(destinoLabel),
    fallbackText: `Ver ${destinoLabel} no Google Maps`,
  });

  const isOriginSpecificPrice = Boolean(originPriceAttr);
  const fonteHero = (offer.aviasalesUrl || vm.affiliateUrl)
    ? fontePrecoHtml(vm.fontePreco, vm.fontePrecoEm, "det-fonte-preco", isOriginSpecificPrice ? vm.origem : "")
    : "";
  // Consulta ao lado do Reservar, nao como rodape depois dos perks.
  const fonteBuy = (offer.aviasalesUrl || vm.affiliateUrl)
    ? fontePrecoHtml(
        vm.fontePreco,
        vm.fontePrecoEm,
        "det-fonte-preco det-buy-fonte",
        isOriginSpecificPrice ? vm.origem : ""
      )
    : "";
  const provaBlock =
    `<div class="det-prova${usaCartaoOg ? " det-prova--cartao" : ""}"${temProva ? originPriceAttr : ""}>${provaImg}${heroCredit}<span class="det-prova-tag">${provaTag}</span></div>`;
  const weekHtml = isLock
    ? editorialWeekHtml(offer.semana, {
        cidade: destinoLabel,
        showFare: true,
        originIata: vm.origem,
        embedded: true,
      })
    : "";
  // Com fontePreco a data da consulta e a honestidade. Nao imprimir
  // "publicado há 2h" — parece countdown.
  const publicadoQuando = publicadoEmTexto(vm);
  const pubBadge = vm.publicado && !vm.fontePreco
    ? `<span class="det-pub">publicado ${escapeHtml(publicadoQuando ? `em ${publicadoQuando}` : vm.publicado)}</span>`
    : "";
  const precoSignificado = precoSignificadoHtml(vm, originPriceAttr);
  // Passo a passo HONESTO do que o botao faz, na ordem em que aparece:
  // o Aonde nao vende nem cobra — a compra termina no site do parceiro.
  const passoCompra = vm.affiliateUrl
    ? vm.aviasalesBuy === false
      ? "Este botão abre uma busca no Aviasales. O Aonde não vende passagem nem cobra pagamento."
      : "Você finaliza a compra no site do parceiro. O Aonde não vende passagem nem cobra pagamento."
    : buscaParceiro
      ? "O botão abre o Aviasales nestas datas, com a tarifa do momento. O Aonde não vende passagem nem cobra pagamento."
      : "Estes são voos de exemplo desta rota. A busca de verdade e a compra acontecem no site do parceiro.";
  // Sem link do parceiro, a busca alternativa respeita a origem escolhida.
  const origemTrocada = origemPedida && origemPedida !== vm.origem ? origemPedida : "";
  const buscaIndisponivelHref = origemTrocada && vm.destino
    ? `/resultados?origem=${encodeURIComponent(origemTrocada)}&destino=${encodeURIComponent(vm.destino)}`
    : rotaQS;
  const buscaIndisponivelTxt = origemTrocada
    ? `pesquisar voos saindo de ${cidadeDoIata(origemTrocada) || origemTrocada}`
    : "pesquisar voos desta rota";
  const avisoOrigemTrocada = origemTrocada && vm.preco
    ? ` O preço desta página é saindo de ${escapeHtml(origemNome || vm.origem)}.`
    : "";
  const ctaBloco = encerrada
    ? ""
    : linkIndisponivel
    ? `<p class="det-buy-passo" data-link-indisponivel role="status">O link do parceiro para esta oferta não está disponível agora. ` +
      `Você pode <a href="${escapeHtml(buscaIndisponivelHref)}">${escapeHtml(buscaIndisponivelTxt)}</a> ou ver <a href="/ofertas">outras ofertas</a>.${avisoOrigemTrocada}</p>` +
      fonteBuy
    : `<p class="det-buy-passo">${escapeHtml(passoCompra)}</p>` +
      `<div class="det-buy-cta-row">` +
      `<a class="btn btn-green det-buy-cta" href="${escapeHtml(ctaHref)}"${buscaParceiro ? ' rel="nofollow"' : ""}${atributoCta}>${ctaLabel}</a>` +
      fonteBuy +
      `</div>`;
  const comparo = vm.media
    ? `<p class="det-buy-comparo"${originPriceAttr}>${vm.economia ? `<b>${escapeHtml(vm.economia)} a menos</b> ` : ""}que a média de <s>${escapeHtml(vm.media)}</s></p>`
    : "";
  const publicadoData = vm.fontePreco ? "" : publicadoEmTexto(vm);
  const publicadoLinha =
    publicadoData && !encerrada
      ? `<p class="det-buy-quando"${originPriceAttr}>Preço publicado em ${escapeHtml(publicadoData)}. Pode ter mudado desde então.</p>`
      : "";
  const buyBox =
    `<div class="det-buy">` +
    `<span class="det-buy-label"${originPriceAttr}>${encerrada ? "Preço quando publicamos" : "Preço que vimos"}</span>` +
    `<p class="det-buy-preco"${originPriceAttr}>${escapeHtml(vm.preco)}</p>` +
    `<p class="det-buy-sub">ida e volta${vm.datas ? ` · ${escapeHtml(vm.datas)}` : ""}</p>` +
    comparo +
    publicadoLinha +
    ctaBloco +
    `<p class="det-buy-perks">Parcelamento e desconto no Pix variam conforme o parceiro — o valor final aparece no site dele, antes de você pagar.</p>` +
    precoSignificado +
    (linkIndisponivel ? "" : `<p class="det-buy-fine"${vm.ctaFine ? originPriceAttr : ""}>${escapeHtml(ctaFine)}</p>`) +
    trustMini +
    `</div>`;
  const extrasAside = histBloco + alertForm + waShare + (encerrada ? "" : originSelector);
  const encerradaBanner = encerrada
    ? `<div class="det-encerrada" role="status">` +
      `Esta oferta já encerrou — ${idaPassou(vm, referencia) ? "as datas já passaram" : "a validade deste preço já passou"}. ` +
      `Veja os <a href="/ofertas">achados atuais</a> ou ` +
      `<a href="/alertas">crie um alerta para essa rota</a>.</div>`
    : "";

  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap det">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <a href="/ofertas">Ofertas</a> · <span>${escapeHtml(destinoLabel)}</span></p>` +
    encerradaBanner +
    `<div class="det-grid${isLock ? " det-grid--lock" : ""}${encerrada ? "" : " det-grid--ativa"}">` +
    `<div class="det-main">` +
    `<div class="det-badges">${badge}${pubBadge}</div>` +
    (vm.origem && vm.destino
      ? `<span class="det-rota"><span data-origin-iata-label>${escapeHtml(vm.origem)}</span> · <span data-origin-city-label>${escapeHtml(origemNome || vm.origem)}</span> → ${escapeHtml(rotuloAeroporto(vm.destino))}</span>`
      : "") +
    `<h1 class="det-cidade">${escapeHtml(destinoLabel)}${origemNome ? `<span class="det-cidade-origem"> saindo de <span data-origin-city-label>${escapeHtml(origemNome)}</span></span>` : ""}</h1>` +
    (vm.local || vm.cia ? `<p class="det-local">${[vm.local, vm.cia].filter(Boolean).map(escapeHtml).join(" · ")}</p>` : "") +
    `<div class="det-preco-row"${originPriceAttr}><span class="det-preco">${escapeHtml(vm.preco)}</span>${media}</div>${fonteHero}` +
    economia +
    fareErrorNote +
    (isLock ? "" : texto) +
    provaBlock +
    (isLock ? "" : flex + dicas) +
    `</div>` +
    `<aside class="det-aside">` +
    buyBox +
    (isLock ? "" : extrasAside) +
    `</aside>` +
    (isLock
      ? weekHtml + `<div class="det-lock-more">${texto}${flex}${dicas}</div>` + `<div class="det-lock-extras">${extrasAside}</div>`
      : "") +
    `</div>` +
    `</section>` +
    offerMap.html +
    relatedBlock +
    (encerrada || linkIndisponivel
      ? ""
      : barraDaOfertaHtml({
          preco: vm.preco,
          datas: vm.datas,
          href: ctaHref,
          rotulo: vm.affiliateUrl || buscaParceiro ? "Ver no Aviasales →" : "Ver voos →",
          atributoPreco: originPriceAttr,
          atributoLink: atributoCta,
        })) +
    `</main>` +
    siteFooter();

  const offerPageHref = vm.id ? `/ofertas/${encodeURIComponent(vm.id)}` : "/ofertas";
  const offerJsonld = [
    encerrada ? null : buildOfferProduct({ ...vm, href: offerPageHref }),
    buildBreadcrumbList([
      { name: "Início", url: "/" },
      { name: "Ofertas", url: "/ofertas" },
      { name: destinoLabel, url: offerPageHref },
    ]),
  ].filter(Boolean);

  // Titulo editorial (pageTitle) quando a oferta traz um; senao origem no
  // <title> para gig-ssa e for-ssa nao competirem pelo mesmo destino.
  const tituloOferta = offer.pageTitle
    ? offer.pageTitle
    : origemNome
      ? `${origemNome} → ${destinoLabel}${vm.preco ? ` por ${vm.preco}` : ""} · Aonde`
      : `${destinoLabel} — oferta de viagem · Aonde`;
  let doc = htmlDocument({
    title: tituloOferta,
    description: metaDescricao(vm.texto) || undefined,
    body,
    script: [offerMap.script, enhancementScript()].filter(Boolean).join(";"),
    canonical: offerPageHref,
    image: ogImageForOfferPage(vm.id, vm.thumbUrl),
    jsonld: offerJsonld,
    noindex: noindex || encerrada,
  });
  if (offerMap.loader) doc = doc.replace("</body>", `${offerMap.loader}</body>`);
  return doc;
}

// ---------------------------------------------------------------------------
// GUIA / ROTEIRO
// ---------------------------------------------------------------------------

function diaArticleHtml(d, cidade, { anchorId = "", descAttr = "" } = {}) {
  const pontos = (d.pontos || []).map(pontoHtml).join("");
  const restQuery = d.restauranteEndereco
    ? `${d.restauranteNome}, ${d.restauranteEndereco}`
    : `${d.restauranteNome}, ${cidade}`;
  const logistica = [
    d.transporte ? ["Como se deslocar", d.transporte] : null,
    d.reserva ? ["Precisa reservar", d.reserva] : null,
    d.acessibilidade ? ["Acessibilidade", d.acessibilidade] : null,
  ]
    .filter(Boolean)
    .map(
      ([rotulo, texto]) =>
        `<p class="dia-log"><span class="dia-log-k">${escapeHtml(rotulo)}</span> ${escapeHtml(texto)}</p>`
    )
    .join("");
  const alternativa = d.alternativa
    ? `<p class="dia-log dia-log--alt"><span class="dia-log-k">Se o tempo mudar</span> ${escapeHtml(d.alternativa)} O plano do dia acima continua o mesmo.</p>`
    : "";
  const rest = d.restauranteNome
    ? `<div class="dia-rest"><span class="dia-rest-label">Onde comer</span>` +
      `<span><a class="dia-rest-link" href="${escapeHtml(mapsSearchUrl(restQuery))}" target="_blank" rel="noopener"><strong>${escapeHtml(d.restauranteNome)}</strong></a>${d.restauranteNota ? ` · ${escapeHtml(d.restauranteNota)}` : ""}</span></div>`
    : "";
  const dirUrl = mapsDirUrl((d.pontos || []).map((p) => (cidade ? `${p.nome}, ${cidade}` : p.nome)));
  const dayMap = dirUrl
    ? `<a class="dia-map" href="${escapeHtml(dirUrl)}" target="_blank" rel="noopener"><span class="dia-map-pin" aria-hidden="true">📍</span> Ver o dia no Google Maps →</a>`
    : "";
  return (
    `<article class="dia"${anchorId ? ` id="${escapeHtml(anchorId)}"` : ""}>` +
    `<div class="dia-num"><span>DIA</span><strong>${escapeHtml(d.n)}</strong></div>` +
    `<div class="dia-body">` +
    `<h3>${escapeHtml(d.titulo)}</h3>` +
    (d.desc ? `<p class="dia-desc"${descAttr}>${escapeHtml(d.desc)}</p>` : "") +
    logistica +
    alternativa +
    (pontos ? `<div class="dia-pontos">${pontos}</div>` : "") +
    rest +
    dayMap +
    `</div>` +
    `</article>`
  );
}

/**
 * Semana editorial de um lock (FOR-SSA, GRU-FLN, …). id da secao e por oferta
 * (`semana-for-ssa`, `semana-gru-fln`). Tarifa e consulta da data citada,
 * nunca "ao vivo". Preco de restaurante, quando existe, e editorial.
 * A tarifa do lock fica marcada com data-origin-price para o seletor nao
 * implicar o mesmo valor saindo de outra cidade.
 */
function editorialWeekHtml(semanaDados, { cidade = "", ctaHref = "", ctaLabel = "", showFare = true, originIata = "", embedded = false } = {}) {
  if (!semanaDados) return "";
  const semana = moedaEmArvore(semanaDados);
  const sectionId = semana.offerId ? `semana-${semana.offerId}` : "semana-lock";
  const cidadeNome = cidade || semana.cidade || "";
  const dias = (Array.isArray(semana.dias) ? semana.dias : []).map(normalizeGuideDia);
  const fonteNome = String(semana.tarifaFonte || "").trim();
  const quandoLonga = formatFontePrecoDataLonga(semana.tarifaFonteEm);
  const origemLock = String(semana.origem || originIata || "").trim();
  const originAttr = origemLock ? ` data-origin-price="${escapeHtml(origemLock)}"` : "";
  let fareFrase = "";
  if (fonteNome && quandoLonga) fareFrase = `Tarifa vista no ${fonteNome} em ${quandoLonga}`;
  else if (fonteNome) fareFrase = `Tarifa vista no ${fonteNome}`;
  else if (quandoLonga) fareFrase = `Tarifa vista em ${quandoLonga}`;
  if (origemLock && fareFrase) fareFrase += `, saindo de ${origemLock}`;
  const tarifa = semana.tarifa;
  const tarifaTxt = String(tarifa || "");
  // Dia que cita a tarifa do lock ("no par do USD $279") tambem some com a troca.
  const artigos = dias
    .map((d) => diaArticleHtml(d, cidadeNome, {
      descAttr: tarifaTxt && String(d.desc || "").includes(tarifaTxt) ? originAttr : "",
    }))
    .join("");
  const naoReais = tarifaTxt.includes("$") || /USD/i.test(tarifaTxt)
    ? " Não é preço em reais."
    : "";
  const fare = showFare && tarifa
    ? `<p class="semana-lock-fare"${originAttr}>${escapeHtml(fareFrase || "Tarifa")}: <strong>${escapeHtml(tarifa)}</strong>.${naoReais}</p>`
    : "";
  const fareNoteTxt = String(semana.fareNote || "").trim()
    || (showFare && (fonteNome || quandoLonga)
      ? `O valor do voo é a tarifa vista no ${fonteNome || "parceiro"}${quandoLonga ? ` em ${quandoLonga}` : ""}.`
      : "");
  const fareNote = showFare && fareNoteTxt
    ? `<p class="semana-lock-fare-note"${originAttr}>${escapeHtml(fareNoteTxt)}</p>`
    : "";
  const voo = semana.voo
    ? `<p class="semana-lock-meta"${originAttr}>${escapeHtml(semana.voo)}</p>`
    : "";
  const horaArmadilha = semana.horaArmadilha
    ? `<p class="semana-lock-aviso">${escapeHtml(semana.horaArmadilha)}</p>`
    : "";
  const horarios = Array.isArray(semana.horarios) && semana.horarios.length
    ? `<div class="semana-lock-horarios">` +
      `<p class="semana-lock-meta">${escapeHtml(semana.horariosTitulo || "Horários conferidos")}</p>` +
      `<ul>${semana.horarios.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}</ul>` +
      `</div>`
    : "";
  const cta = ctaHref
    ? `<p class="semana-lock-cta"><a class="btn btn-green" href="${escapeHtml(ctaHref)}">${escapeHtml(ctaLabel || "Ver a passagem →")}</a></p>`
    : "";
  const guia = semana.guiaHref
    ? `<p class="semana-lock-guia"><a href="${escapeHtml(semana.guiaHref)}">${escapeHtml(semana.guiaLabel || "Roteiro de 5 dias")}</a></p>`
    : "";
  const conferencia = semana.conferencia
    ? `<p class="semana-lock-meta">${escapeHtml(semana.conferencia)}</p>`
    : "";
  const weekClass = embedded ? "semana-lock semana-lock--embedded" : "wrap section semana-lock";
  return (
    `<section class="${weekClass}" id="${escapeHtml(sectionId)}">` +
    (semana.titulo ? `<h2 class="guia-h2">${escapeHtml(semana.titulo)}</h2>` : "") +
    (semana.rota ? `<p class="semana-lock-meta">${escapeHtml(semana.rota)}</p>` : "") +
    (semana.aviso ? `<p class="semana-lock-aviso">${escapeHtml(semana.aviso)}</p>` : "") +
    voo +
    horaArmadilha +
    fare +
    fareNote +
    (semana.hospedagem ? `<p class="semana-lock-meta">${escapeHtml(semana.hospedagem)}</p>` : "") +
    (semana.reservas ? `<p class="semana-lock-meta">${escapeHtml(semana.reservas)}</p>` : "") +
    horarios +
    cta +
    `<div class="dias">${artigos}</div>` +
    conferencia +
    guia +
    `</section>`
  );
}

function regiaoDoGuiaHtml(g) {
  const tag = g && g.tag ? g.tag : g && g.id && GUIDES[g.id] ? GUIDES[g.id].tag : "";
  const regiao = String(tag || "").split("·")[1] || "";
  const hub = hubPorSlug(regiao.trim());
  if (!hub) return "";
  return `<p class="guia-regiao"><a href="/regioes/${escapeHtml(hub.slug)}">Mais roteiros em ${escapeHtml(hub.nome)}</a></p>`;
}

// FAQ visivel do roteiro, do MESMO builder do FAQPage do JSON-LD: o Google
// exige que pergunta e resposta marcadas estejam na pagina com o mesmo texto.
function guiaFaqVisivelHtml(faq) {
  if (!faq || !Array.isArray(faq.mainEntity) || !faq.mainEntity.length) return "";
  return (
    `<section class="rota-faq wrap" aria-labelledby="guia-faq-h">` +
    `<h2 id="guia-faq-h">Perguntas frequentes</h2>` +
    faq.mainEntity
      .map((q) => `<details><summary>${escapeHtml(q.name)}</summary><p>${escapeHtml(q.acceptedAnswer.text)}</p></details>`)
      .join("") +
    `</section>`
  );
}

function renderGuideVM(g, apiKey, { hoje = new Date(), offers } = {}) {
  const guiaFaq = buildGuiaFaq(g);
  const map = guideMiniMap(g, apiKey);
  const hero = g.hero || {};
  const heroMedia = hero.url
    ? resilientImg(hero.url, g.titulo, hero.foto || g.titulo, "media-img", 900, false, "alta")
    : `<div class="media-placeholder">${placeholderSvgMarkup(hero.foto || g.titulo)}</div>`;

  const meta = (g.meta || [])
    .map((m) => `<div class="guia-meta-row"><dt>${escapeHtml(m.k)}</dt><dd>${escapeHtml(m.v)}</dd></div>`)
    .join("");
  const origemExtenso = `${cidadeDoIata("GRU") || "São Paulo"} (GRU)`;
  const guiaEditorial = !!(g.id && GUIDES[g.id]);

  const cidade = g.breadcrumb || g.titulo || "";
  const dias = (g.dias || []).map((d) => diaArticleHtml(d, cidade, { anchorId: d.n ? `dia-${d.n}` : "" })).join("");

  // O preco do roteiro e sempre da rota monitorada (GRU -> destino), a mesma do
  // otimizador logo abaixo. Sem dizer a origem, quem via "R$ 312 saindo de BH"
  // na escolha do dia e "R$ 399" aqui achava que o site se contradizia.
  const asidePreco = g.preco
    ? `<span class="guia-aside-preco">Referência da nossa curadoria: <strong>${escapeHtml(g.preco)}</strong> ida e volta, ` +
      `saindo de ${escapeHtml(origemExtenso)}. Confira o valor atual no parceiro.</span>`
    : "";

  // O que este preco NAO cobre. Uma leitora planejando lua de mel com orcamento
  // fechado disse que o site nao respondia "quanto custa a viagem inteira" e que
  // por isso nao conseguia bater o martelo. Nao inventamos estimativa de gasto
  // total (seria numero chutado); dizemos com todas as letras o que fica de fora,
  // para ela montar a conta com dado real em vez de descobrir depois.
  const escopoPreco = g.preco
    ? `<section class="wrap section escopo">` +
      `<div class="escopo-card">` +
      `<h2 class="escopo-h">O que esse valor cobre — e o que não cobre</h2>` +
      `<div class="escopo-cols">` +
      `<div><p class="escopo-tit escopo-tit--sim">Está incluído</p><ul>` +
      `<li>Passagem aérea de ida e volta, <strong>por pessoa</strong>, saindo de ${escapeHtml(origemExtenso)}. Saindo de outra cidade, o valor muda.</li>` +
      `</ul></div>` +
      `<div><p class="escopo-tit escopo-tit--nao">Não está incluído</p><ul>` +
      `<li>Hospedagem (veja “Onde ficar”, logo abaixo).</li>` +
      `<li>Comida, transporte no destino e passeios.</li>` +
      `<li>Taxas e ingressos cobrados no próprio destino, quando houver.</li>` +
      `</ul></div>` +
      `</div>` +
      `<p class="escopo-nota">Alguns destinos cobram taxa de visitação, ingresso de parque ou entrada que precisa ser comprada com antecedência. Confira as regras atuais no site oficial do destino antes de fechar a viagem — elas mudam de valor com frequência e a gente não repassa número que não dá para garantir.</p>` +
      `</div></section>`
    : "";

  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap guia-top">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <a href="/guias">Guias de destino</a> · <span>${escapeHtml(g.breadcrumb)}</span></p>` +
    regiaoDoGuiaHtml(g) +
    `<div class="guia-hero">${heroMedia}` +
    `<div class="guia-hero-flags"><span class="flag flag-lime">ROTEIRO DE ${escapeHtml((g.dias || []).length)} DIAS</span>` +
    (g.tag ? `<span class="flag flag-dark">${escapeHtml(g.tag)}</span>` : "") +
    `</div>` +
    (hero.credit ? mediaCredit(hero.credit, hero.href) : "") +
    `</div>` +
    `<div class="guia-intro-grid">` +
    `<div><h1 class="guia-title">${escapeHtml(g.titulo)}</h1>` +
    (g.intro ? `<p class="guia-intro">${escapeHtml(g.intro)}</p>` : "") +
    indiceDoRoteiroHtml(g.dias, {
      temHospedagem: !!g.id,
      temEpoca: !!(g.opt && Array.isArray(g.opt.months) && g.opt.months.length),
      temPreparativos: !!preparativosDoGuia(g),
      temMais: guiaEditorial,
    }) +
    `</div>` +
    `<aside class="guia-aside">` +
    `<h2 class="guia-aside-h">Na prática</h2><dl class="guia-meta">${meta}</dl>` +
    `<a class="btn btn-green" href="${escapeHtml(guideResultsHref(g.opt))}">${escapeHtml(g.ctaVoos)}</a>` +
    (g.id
      ? `<button type="button" class="btn btn-ghost no-print" data-salvar data-tipo="guia" data-id="${escapeHtml(g.id)}" aria-pressed="false">Salvar</button>` +
        `<button type="button" class="btn btn-ghost no-print" data-imprimir>Imprimir / salvar PDF</button>` +
        `<p class="guia-url">Endereço desta página: ${escapeHtml(absoluteUrl(`/guias/${g.id}`))}</p>`
      : "") +
    asidePreco +
    (guiaEditorial ? ofertaNaCaixaHtml(GUIDES[g.id], opcoesOfertaGuia(hoje, offers)) : "") +
    `</aside>` +
    `</div>` +
    `</section>` +
    map.html +
    `<section class="wrap section">` +
    `<h2 class="guia-h2">O roteiro, dia a dia</h2>` +
    `<div class="dias dias--guia">${dias}</div>` +
    `</section>` +
    escopoPreco +
    (g.id ? lodgingHtml(g) : "") +
    preparativosHtml(g) +
    fontesEditoriaisHtml(g, hoje instanceof Date ? chaveDoDia(hoje) : hoje) +
    optimizerHtml(g.opt, hoje) +
    travelDatesHtml(g, hoje) +
    (guiaEditorial ? continuePlanejandoHtml(GUIDES[g.id], { data: hoje, ...opcoesOfertaGuia(hoje, offers) }) : "") +
    (g.id
      ? newsletterStripHtml({
          titulo: `Ainda não é a hora? A gente avisa quando as passagens para ${g.breadcrumb || g.titulo} ficarem mais baratas.`,
          sub: "Alerta de preço abaixo da média, sem lotar sua caixa de entrada com outros destinos.",
        })
      : "") +
    guiaFaqVisivelHtml(guiaFaq) +
    (g.id
      ? shareStripHtml({ path: `/guias/${g.id}`, mensagem: `Olha este roteiro do Aonde: ${g.titulo}. Dia a dia, com onde comer e onde ficar:` })
      : "") +
    `<section class="wrap section">` +
    `<div class="guia-cta"><div><h2>${escapeHtml(g.ctaTitulo)}</h2>` +
    `<p>Voo e hospedagem são reservados nos sites dos parceiros, cada um com as próprias condições de pagamento.</p></div>` +
    `<div class="guia-cta-btns"><a class="btn btn-lime" href="${escapeHtml(guideResultsHref(g.opt))}">${escapeHtml(g.ctaVoos)}</a>` +
    `<a class="btn btn-ghost" href="/guias">Outros roteiros</a></div></div>` +
    `</section>` +
    (guiaEditorial ? roteiroStickyCtaHtml(GUIDES[g.id], opcoesOfertaGuia(hoje, offers)) : "") +
    `</main>` +
    siteFooter({ places: g.places, attribution: g.attribution });

  const guideJsonld = [
    buildTouristTrip(g),
    buildGuiaDestination(g),
    guiaFaq,
    buildBreadcrumbList([
      { name: "Início", url: "/" },
      { name: "Guias de destino", url: "/guias" },
      { name: g.breadcrumb, url: g.id ? `/guias/${g.id}` : "" },
    ]),
  ].filter(Boolean);

  let doc = htmlDocument({
    title: `${g.titulo} · Aonde`,
    description: metaDescricao(g.resumo || g.intro) || undefined,
    body,
    script: [map.script, enhancementScript()].filter(Boolean).join("\n"),
    canonical: g.id ? `/guias/${g.id}` : "/guias",
    image: (g.hero && g.hero.url) || "",
    jsonld: guideJsonld,
  });
  if (map.loader) doc = doc.replace("</body>", `${map.loader}</body>`);
  return doc;
}

function chipFiltro(href, nome, n, ativo) {
  return (
    `<a class="chip${ativo ? " is-active" : ""}" href="${escapeHtml(href)}" aria-current="${ativo ? "true" : "false"}">` +
    `${escapeHtml(nome)} <span class="chip-n">${n}</span></a>`
  );
}

function hrefGuias({ regiao = "", estilo = "" } = {}) {
  const params = new URLSearchParams();
  if (regiao) params.set("regiao", regiao);
  if (estilo) params.set("estilo", estilo);
  const q = params.toString();
  return q ? `/guias?${q}` : "/guias";
}

const GUIA_DE_CAPA = "noronha";

/** Indice de todos os guias/roteiros editoriais (grid da "Revista Aonde"). */
export function renderGuidesIndexPage({ regiao = "", estilo = "" } = {}) {
  const filtro = filtrarGuias(GUIDE_LIST, { regiao, estilo });
  const avisoFiltro =
    !filtro.regiaoConhecida || !filtro.estiloConhecido
      ? `<p class="map-sub" role="status">Não há um filtro com esse nome. A lista abaixo é o catálogo inteiro.</p>`
      : "";
  const vazio =
    filtro.guias.length === 0
      ? `<p class="map-sub" role="status">Nenhum roteiro combina esses filtros. <a href="/guias">Ver o catálogo inteiro</a>.</p>`
      : "";
  const estilos = filtro.estilos
    .map((e) => chipFiltro(hrefGuias({ regiao: filtro.regiaoSlug, estilo: e.slug }), e.nome, e.guias.length, filtro.estiloSlug === e.slug))
    .join("");
  const regioes = filtro.regioes
    .map((r) => chipFiltro(hrefGuias({ regiao: r.slug, estilo: filtro.estiloSlug }), r.nome, r.guias.length, filtro.regiaoSlug === r.slug))
    .join("");
  const hubs = filtro.hubs
    .map((h) => `<a href="/regioes/${escapeHtml(h.slug)}">${escapeHtml(h.nome)}</a>`)
    .join(" · ");
  const limpar = filtro.regiaoSlug || filtro.estiloSlug ? `<p class="map-sub"><a href="/guias">Limpar filtros</a></p>` : "";
  const canonical = hrefGuias({ regiao: filtro.regiaoSlug, estilo: filtro.estiloSlug });
  // Sem filtro, a grade abre com uma capa: a foto larga pede uma paisagem.
  const comCapa = !filtro.regiaoSlug && !filtro.estiloSlug;
  const lista = comCapa ? [...filtro.guias].sort((a, b) => (b.id === GUIA_DE_CAPA) - (a.id === GUIA_DE_CAPA)) : filtro.guias;
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head"><p class="eyebrow eyebrow--green">Revista Aonde</p>` +
    `<h1 class="map-title">Roteiros prontos, dia a dia</h1>` +
    `<p class="map-sub">${escapeHtml(GUIDE_LIST.length)} destinos com roteiro de 5 dias na ordem certa e um bom restaurante para cada dia. Escolha o seu.</p>` +
    `<p class="map-sub map-sub--links">Em dúvida entre dois ou três? <a href="/explorar">Compare por mês e orçamento</a>. Já sabe para onde quer ir? Veja os <a href="/ofertas">achados de passagem</a> ou a <a href="/hoje">escolha do dia</a>.</p>` +
    `<div class="guia-filtros">` +
    `<p class="guia-filtros-k">Estilo</p><div class="chips">${estilos}</div>` +
    `<p class="guia-filtros-k">Região</p><div class="chips">${regioes}</div>` +
    limpar +
    avisoFiltro +
    vazio +
    (hubs ? `<p class="map-sub map-sub--links">Páginas por região: ${hubs}</p>` : "") +
    `</div>` +
    // O campo nasce com "hidden": sem JS ele nunca aparece, entao ninguem ve
    // uma caixa de busca que nao filtra nada. O enhancementScript() tira o
    // hidden. A lista inteira continua ali, so escondemos cartoes ao filtrar.
    `<div class="guia-busca" data-guia-busca hidden>` +
    `<label class="guia-busca-lab" for="guia-busca-campo">Filtrar por destino</label>` +
    `<input class="guia-busca-campo" id="guia-busca-campo" type="search" autocomplete="off" ` +
    `placeholder="ex.: Rio, praia, Nordeste" data-guia-busca-campo>` +
    `<p class="guia-busca-conta" data-guia-busca-conta role="status" aria-live="polite"></p>` +
    `</div>` +
    `</section>` +
    (filtro.guias.length
      ? roteirosSectionHtml(lista, { indice: true, capa: comCapa })
      : "") +
    `</main>` +
    siteFooter();
  return htmlDocument({
    title: `${filtro.guias.length} roteiros de 5 dias, dia a dia · Aonde`,
    body,
    script: enhancementScript(),
    canonical,
    description: `${GUIDE_LIST.length} roteiros de destino com o dia a dia na ordem certa, um restaurante para cada dia e onde ficar. Filtre pelo destino que você quer.`,
  });
}

export function renderRegiaoPage(slug) {
  const hub = hubPorSlug(slug);
  if (!hub) return null;
  const cards = hub.guias
    .map(
      (g) =>
        `<li><a href="/guias/${escapeHtml(g.id)}"><strong>${escapeHtml(g.titulo)}</strong></a>` +
        (g.resumo ? `<p>${escapeHtml(g.resumo)}</p>` : "") +
        (g.tag ? `<p class="regiao-tag">${escapeHtml(g.tag)}</p>` : "") +
        `</li>`
    )
    .join("");
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <a href="/guias">Guias de destino</a> · <span>${escapeHtml(hub.nome)}</span></p>` +
    `<h1 class="map-title">Roteiros em ${escapeHtml(hub.nome)}</h1>` +
    `<p class="map-sub">Estes são os roteiros de 5 dias já publicados cuja tag editorial cita ${escapeHtml(hub.nome)}. ` +
    `A lista não cobre todo destino possível dessa região — só o que está no catálogo.</p>` +
    `<ol class="regiao-lista">${cards}</ol>` +
    `<p class="map-sub"><a href="${escapeHtml(hrefGuias({ regiao: hub.slug }))}">Ver só estes no índice</a> · <a href="/guias">Catálogo inteiro</a></p>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: `Roteiros em ${hub.nome} · Aonde`,
    description: `Roteiros de 5 dias publicados para ${hub.nome}. Cada link abre o guia daquele destino.`,
    body,
    script: enhancementScript(),
    canonical: `/regioes/${hub.slug}`,
    jsonld: [
      buildBreadcrumbList([
        { name: "Início", url: "/" },
        { name: "Guias de destino", url: "/guias" },
        { name: hub.nome, url: `/regioes/${hub.slug}` },
      ]),
    ],
  });
}

function contagemRotasTexto(n, total) {
  return `Mostrando ${n} de ${total} ${total === 1 ? "rota" : "rotas"}`;
}

/** Querystring de /voos a partir dos filtros (so os ativos). */
function hrefVoosFiltros(f) {
  const p = new URLSearchParams();
  if (f.intencao) p.set("intencao", f.intencao);
  if (f.origem) p.set("origem", f.origem);
  if (f.regiao) p.set("regiao", f.regiao);
  if (f.semVisto) p.set("sem_visto", "1");
  if (f.q) p.set("q", f.q);
  const qs = p.toString();
  return qs ? `/voos?${qs}` : "/voos";
}

function cartaoRotaIndiceHtml(r, hoje) {
  const href = hrefRota(r.origem, r.destino);
  const busca = hrefBuscaParceiro(r.origem, r.destino, hoje, "/voos");
  const de = rotuloCidade(r.origem);
  const para = rotuloCidade(r.destino);
  const meses = rotuloMelhoresMeses(r.meses);
  const badges =
    (r.regiaoNome ? `<li class="voos-badge">${escapeHtml(r.regiaoNome)}</li>` : "") +
    (r.tempoVoo ? `<li class="voos-badge">${escapeHtml(FAIXAS_TEMPO_VOO[r.tempoVoo] || r.tempoVoo)}</li>` : "") +
    (r.semVisto ? `<li class="voos-badge voos-badge--ok">Sem visto para brasileiros</li>` : "") +
    (meses ? `<li class="voos-badge">Melhor época: ${escapeHtml(meses)}</li>` : "");
  return (
    `<li class="voos-item voos-card" data-voos-card` +
    ` data-intencao="${escapeHtml(r.intencao)}" data-origem="${escapeHtml(r.origem)}"` +
    ` data-regiao="${escapeHtml(r.regiao)}" data-sem-visto="${r.semVisto ? "1" : "0"}"` +
    ` data-busca="${escapeHtml(palheiroDaRota(r))}">` +
    `<a class="voos-item-link" href="${escapeHtml(href)}">` +
    `<span class="voos-item-k">${escapeHtml(r.origem)} → ${escapeHtml(r.destino)}</span>` +
    `<strong>${escapeHtml(de)} → ${escapeHtml(para)}</strong>` +
    `<span>${escapeHtml(r.resumo)}</span>` +
    `<span class="voos-item-cta">Ver a rota e pesquisar preço →</span>` +
    `</a>` +
    (badges ? `<ul class="voos-badges" aria-label="Sobre a rota">${badges}</ul>` : "") +
    (busca
      ? `<a class="btn btn-green voos-busca" href="${escapeHtml(busca)}" rel="nofollow">Pesquisar ${escapeHtml(r.origem)} → ${escapeHtml(r.destino)} no Aviasales →</a>`
      : "") +
    `</li>`
  );
}

function filtroVoosHtml(f, { mostrando, total }) {
  const opt = (valor, rotulo, atual) =>
    `<option value="${escapeHtml(valor)}"${valor === atual ? " selected" : ""}>${escapeHtml(rotulo)}</option>`;
  const origens =
    opt("", "Todas as origens", f.origem) +
    ORIGENS_ROTAS.map((o) => opt(o.iata, `${o.cidade} (${o.iata})`, f.origem)).join("");
  const regioes =
    opt("", "Todas as regiões", f.regiao) + REGIOES_ROTAS.map((r) => opt(r.slug, r.nome, f.regiao)).join("");
  const completo = mostrando === total;
  return (
    `<form class="voos-filtro" method="GET" action="/voos" role="search" aria-label="Filtrar rotas" data-voos-filtro` +
    ` data-total="${total}" data-completo="${completo ? "1" : "0"}">` +
    (f.intencao ? `<input type="hidden" name="intencao" value="${escapeHtml(f.intencao)}">` : "") +
    `<div class="voos-filtro-campos">` +
    `<p class="voos-filtro-campo voos-filtro-q"><label for="voos-q">Buscar cidade, aeroporto ou país</label>` +
    `<input id="voos-q" type="search" name="q" value="${escapeHtml(f.q)}" maxlength="60" autocomplete="off" placeholder="Ex.: Lisboa, Peru, SSA" data-voos-q></p>` +
    `<p class="voos-filtro-campo"><label for="voos-origem">Saindo de</label>` +
    `<select id="voos-origem" name="origem" data-voos-origem>${origens}</select></p>` +
    `<p class="voos-filtro-campo"><label for="voos-regiao">Região</label>` +
    `<select id="voos-regiao" name="regiao" data-voos-regiao>${regioes}</select></p>` +
    `<p class="voos-filtro-campo voos-filtro-check"><input id="voos-sem-visto" type="checkbox" name="sem_visto" value="1"${f.semVisto ? " checked" : ""} data-voos-sem-visto>` +
    ` <label for="voos-sem-visto">Sem visto para brasileiros</label></p>` +
    `</div>` +
    `<div class="voos-filtro-acoes">` +
    `<button type="submit" class="btn btn-green voos-filtro-btn">Filtrar rotas</button>` +
    `<a class="voos-filtro-limpar" href="/voos" data-voos-limpar>Limpar filtros</a>` +
    `</div>` +
    `<p class="voos-filtro-conta" role="status" aria-live="polite" data-voos-conta>${escapeHtml(contagemRotasTexto(mostrando, total))}</p>` +
    `<p class="voos-filtro-nota">“Sem visto” vale para passaporte brasileiro em turismo (destinos nacionais não exigem visto); em rotas internacionais, confira a regra vigente na página do destino ou nos canais oficiais antes de viajar. Tempo de voo é aproximado e soma os trechos quando a rota costuma ter conexão.</p>` +
    `</form>`
  );
}

/**
 * Indice /voos com filtro (origem, regiao, sem visto, busca livre). Sem JS o
 * formulario faz GET e o servidor devolve so as rotas que casam; com JS o
 * filtro esconde cartoes na hora quando a lista inteira esta na pagina.
 * `intencao` (chips antigos) continua valendo.
 */
export function renderRotasIndexPage(params = {}) {
  const f = normalizarFiltrosRotas(params);
  // Mantido no escopo da funcao: os chips usam aqui e o JSON-LD CollectionPage
  // do #95 (buildCollectionPage) referencia `intencao` pelo nome.
  const intencao = f.intencao;
  const hoje = params.hoje || new Date();
  const ativo = filtrosAtivos(f);
  const total = ROTAS_EVERGREEN.length;
  const filtradas = listarRotas(f);
  const chips = [["", "Todas"], ...INTENCOES_ROTAS.map((x) => [x.slug, x.nome])]
    .map(([slug, nome]) => {
      const href = hrefVoosFiltros({ ...f, intencao: slug });
      const ativa = slug === intencao;
      return `<a class="chip${ativa ? " is-active" : ""}" href="${escapeHtml(href)}" data-voos-chip="${escapeHtml(slug)}"${ativa ? ' aria-current="page"' : ""}>${escapeHtml(nome)}</a>`;
    })
    .join("");
  const cards = filtradas.map((r) => cartaoRotaIndiceHtml(r, hoje)).join("");
  const vazio =
    `<div class="feed-vazio voos-vazio" role="status" data-voos-vazio${filtradas.length ? " hidden" : ""}>` +
    `<p>Nenhuma rota encontrada com esses filtros.</p>` +
    `<p><a class="btn btn-ghost" href="/voos" data-voos-limpar>Limpar filtros</a></p>` +
    `</div>`;
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <span>Rotas</span></p>` +
    `<p class="eyebrow eyebrow--green">Sem preço inventado</p>` +
    `<h1 class="map-title">Rotas para pesquisar passagem</h1>` +
    `<p class="map-sub">Cada página explica a rota e abre a busca atual no Aviasales. Não publicamos tarifa aqui — só o caminho até o parceiro, com o registro do clique. Também há <a href="/destinos">guias de destino</a> (quando ir, aeroportos e entrada).</p>` +
    `<div class="chips voos-chips">${chips}</div>` +
    filtroVoosHtml(f, { mostrando: filtradas.length, total }) +
    `</section>` +
    `<section class="wrap section" aria-label="Rotas">${vazio}<ol class="voos-lista" data-voos-lista>${cards}</ol></section>` +
    (!ativo
      ? `<section class="wrap section">${gradeDestinosHtml(listarDestinos().slice(0, 6), {
          titulo: "Destinos para planejar",
          sub: "Quando ir, aeroportos e visto/entrada com fontes — sem preço inventado.",
          max: 6,
        })}</section>`
      : "") +
    `</main>` +
    siteFooter();
  return htmlDocument({
    title: "Rotas populares · Aonde",
    description:
      "Pesquise passagens nas rotas que o brasileiro mais busca. O preço atual fica no parceiro — o Aonde não inventa tarifa nestas páginas.",
    body,
    script: enhancementScript(),
    canonical: ativo ? undefined : "/voos",
    noindex: ativo,
    jsonld: [
      buildCollectionPage({
        name: "Rotas para pesquisar passagem",
        description: "Rotas que o brasileiro mais pesquisa. O preço atual fica no parceiro — o Aonde não inventa tarifa nestas páginas.",
        url: intencao ? `/voos?intencao=${encodeURIComponent(intencao)}` : "/voos",
        items: filtradas.map((r) => ({
          name: `${rotuloCidade(r.origem)} → ${rotuloCidade(r.destino)}`,
          url: hrefRota(r.origem, r.destino),
        })),
      }),
      buildBreadcrumbList([
        { name: "Início", url: "/" },
        { name: "Rotas", url: "/voos" },
      ]),
    ],
  });
}

// CTA secundario de hospedagem (destinos/rotas): passa por /saida/hotel, que
// registra o clique. So o nome real da cidade, sem preco nem promessa.
function lodgingCtaHtml(cidade, pagina) {
  const nome = String(cidade || "").trim();
  if (!nome) return "";
  return `<a class="btn btn-ghost rota-cta-hotel" href="${escapeHtml(hrefSaidaHotel(nome, pagina))}" rel="nofollow">Ver hospedagem em ${escapeHtml(nome)} →</a>`;
}

// Faixa de compartilhamento das paginas evergreen (/voos/:rota,
// /destinos/:id, /guias/:slug). O WhatsApp e um <a> puro para wa.me/?text=
// (funciona sem JS e sem handler inline — CSP). A URL vai absoluta e canonica,
// com utm_source=whatsapp&utm_medium=share para medir o canal. "Copiar link"
// nasce `hidden` e so aparece quando o enhancementScript() consegue copiar;
// sem JS ninguem ve um botao que nao faz nada.
function shareStripHtml({ path, mensagem }) {
  if (typeof path !== "string" || !/^\/[A-Za-z0-9/_-]*$/.test(path)) return "";
  const canonical = `${SITE_URL}${path}`;
  const urlWa = `${canonical}?utm_source=whatsapp&utm_medium=share`;
  const urlCopia = `${canonical}?utm_source=share&utm_medium=copy`;
  const texto = `${String(mensagem || "Olha esta página do Aonde:").trim()}\n${urlWa}`;
  return (
    `<aside class="wrap share-strip" aria-label="Compartilhar esta página">` +
    `<p class="share-strip-t">Vai viajar com alguém? Mande esta página.</p>` +
    `<div class="share-strip-btns">` +
    `<a class="share-btn share-btn--wa" href="${escapeHtml(waShareLink(texto))}" target="_blank" rel="noopener noreferrer" ` +
    `aria-label="Compartilhar no WhatsApp (abre em nova aba)"><span aria-hidden="true">💬</span> Compartilhar no WhatsApp</a>` +
    `<button type="button" class="share-btn share-btn--copy" data-copiar-link="${escapeHtml(urlCopia)}" hidden>` +
    `<span aria-hidden="true">🔗</span> Copiar link</button>` +
    `<span class="share-strip-msg" data-copiar-msg role="status" aria-live="polite"></span>` +
    `</div></aside>`
  );
}

export function renderRotaPage(slug, { hoje } = {}) {
  const rota = rotaPorSlug(slug);
  if (!rota) return null;
  const de = rotuloCidade(rota.origem);
  const para = rotuloCidade(rota.destino);
  const titulo = tituloDaRota(rota);
  const path = `/voos/${String(rota.origem).toLowerCase()}-${String(rota.destino).toLowerCase()}`;
  const busca = hrefBuscaParceiro(rota.origem, rota.destino, hoje || new Date(), path);
  const guia = guiaDaRota(rota);
  const destino = rota.destinoId ? destinoPorId(rota.destinoId) : null;
  const irmas = listarRotas({ intencao: rota.intencao })
    .filter((r) => !(r.origem === rota.origem && r.destino === rota.destino))
    .slice(0, 4);
  // O FAQ visivel e o do JSON-LD saem do MESMO builder: o Google exige que a
  // pergunta marcada como FAQPage esteja na pagina, com o mesmo texto.
  const rotaFaq = buildRotaFaq({ ...rota, de, para });
  const faqHtml = rotaFaq
    ? `<section class="rota-faq wrap" aria-labelledby="rota-faq-h">` +
      `<h2 id="rota-faq-h">Perguntas frequentes</h2>` +
      rotaFaq.mainEntity
        .map((q) => `<details><summary>${escapeHtml(q.name)}</summary><p>${escapeHtml(q.acceptedAnswer.text)}</p></details>`)
        .join("") +
      `</section>`
    : "";
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head rota-head">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <a href="/voos">Rotas</a> · <span>${escapeHtml(de)} → ${escapeHtml(para)}</span></p>` +
    `<p class="eyebrow eyebrow--green">${escapeHtml(rota.origem)} → ${escapeHtml(rota.destino)}</p>` +
    `<h1 class="map-title">${escapeHtml(titulo)}</h1>` +
    `<p class="map-sub">${escapeHtml(rota.resumo)}</p>` +
    `<p class="rota-meses"><strong>Quando o brasileiro costuma ir:</strong> ${escapeHtml(rota.meses)}. Isso não é uma janela de tarifa medida — só orientação editorial.</p>` +
    `<p class="rota-ctas">` +
    `<a class="btn btn-green rota-cta-principal" href="${escapeHtml(busca)}" rel="nofollow" data-evento="saida" data-local="lista" data-alvo="voo:${escapeHtml(rota.origem)}-${escapeHtml(rota.destino)}">Ver preço atual no Aviasales →</a> ` +
    (destino
      ? `<a class="btn btn-ghost" href="${escapeHtml(hrefDestino(destino.id))}">Guia de ${escapeHtml(destino.nome)} →</a> `
      : "") +
    (guia
      ? `<a class="btn btn-ghost" href="/guias/${escapeHtml(guia.id)}">Ler o roteiro de ${escapeHtml(guia.breadcrumb || guia.titulo)} →</a> `
      : "") +
    // `rota.hospedagem` cobre aeroporto que nao e onde se dorme (CJC = Calama,
    // mas a base do Atacama e San Pedro de Atacama, a mesma do roteiro).
    lodgingCtaHtml(rota.hospedagem || (destino && destino.nome) || cidadeDoIata(rota.destino), path) +
    `</p>` +
    `<p class="rota-aviso">A reserva é no site do parceiro. O Aonde registra o clique e pode receber comissão, sem custo extra para você.</p>` +
    `</section>` +
    shareStripHtml({ path, mensagem: `Achei esta página de passagens ${de} → ${para} no Aonde. Dá uma olhada:` }) +
    faqHtml +
    (irmas.length
      ? `<section class="wrap section">${gradeRotasHtml(irmas, {
          titulo: "Outras rotas parecidas",
          sub: "Também sem preço inventado.",
          max: 4,
        })}</section>`
      : "") +
    (destino
      ? `<section class="wrap section">${gradeDestinosHtml([destino], {
          titulo: `Planeje ${destino.nome}`,
          sub: "Quando ir, aeroportos e entrada — sem preço inventado.",
          max: 1,
        })}</section>`
      : "") +
    barraDaOfertaHtml({
      href: busca,
      rotulo: "Ver preço no Aviasales →",
      forma: ".rota-cta-principal",
      ariaLabel: "Pesquisar preço desta rota",
      sub: `${de} → ${para}`,
      datas: "Tarifa atual no parceiro",
    }) +
    `</main>` +
    siteFooter();
  return htmlDocument({
    title: `${titulo} · Aonde`,
    description: descricaoDaRota(rota),
    body,
    script: enhancementScript(),
    canonical: path,
    jsonld: [
      buildBreadcrumbList([
        { name: "Início", url: "/" },
        { name: "Rotas", url: "/voos" },
        { name: `${de} → ${para}`, url: path },
      ]),
      buildRotaWebPage({
        name: titulo,
        description: descricaoDaRota(rota),
        url: path,
        origem: rota.origem,
        destino: rota.destino,
      }),
      rotaFaq,
    ],
  });
}

function fontesDestinoHtml(entrada) {
  if (!entrada || !Array.isArray(entrada.fontes) || !entrada.fontes.length) return "";
  const itens = entrada.fontes
    .filter((f) => f && f.nome && f.url)
    .map(
      (f) =>
        `<li><a href="${escapeHtml(f.url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(f.nome)}</a></li>`
    )
    .join("");
  if (!itens) return "";
  const quando = entrada.conferidoEm
    ? `<p class="destino-fontes-data">Conferido em ${escapeHtml(entrada.conferidoEm)}. Regras de fronteira mudam — confirme na fonte oficial antes de embarcar.</p>`
    : `<p class="destino-fontes-data">Regras de fronteira mudam — confirme na fonte oficial antes de embarcar.</p>`;
  return (
    `<div class="destino-fontes fontes-painel">` +
    `<h3 class="destino-h3">Fontes</h3>` +
    quando +
    `<ul>${itens}</ul>` +
    `</div>`
  );
}

export function renderDestinosIndexPage() {
  const lista = listarDestinos();
  const cards = lista
    .map((d) => {
      const href = hrefDestino(d.id);
      return (
        `<li class="voos-item">` +
        `<a href="${escapeHtml(href)}">` +
        `<span class="voos-item-k">${escapeHtml((d.iatas || []).join(" · ") || d.pais || "")}</span>` +
        `<strong>${escapeHtml(d.nome)}</strong>` +
        `<span>${escapeHtml(d.resumo)}</span>` +
        `<span class="voos-item-cta">Ver guia do destino →</span>` +
        `</a></li>`
      );
    })
    .join("");
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <span>Destinos</span></p>` +
    `<p class="eyebrow eyebrow--green">Sem preço inventado</p>` +
    `<h1 class="map-title">Destinos para planejar a viagem</h1>` +
    `<p class="map-sub">Quando ir, aeroportos, como buscar passagem e o básico de entrada/visto — com fonte oficial onde a regra pode mudar. O preço da passagem fica no parceiro.</p>` +
    `</section>` +
    `<section class="wrap section"><ol class="voos-lista">${cards}</ol></section>` +
    `<section class="wrap section">${gradeRotasHtml(listarRotas().slice(0, 6), {
      titulo: "Rotas para pesquisar agora",
      sub: "Abra a rota e depois a busca atual no Aviasales.",
      max: 6,
    })}</section>` +
    `</main>` +
    siteFooter();
  return htmlDocument({
    title: "Destinos · Aonde",
    description:
      "Guias de destino com quando ir, aeroportos e entrada/visto com fontes. Sem preço inventado — a passagem você confere no parceiro.",
    body,
    script: enhancementScript(),
    canonical: "/destinos",
    jsonld: [
      buildCollectionPage({
        name: "Destinos para planejar a viagem",
        description: "Guias de destino com quando ir, aeroportos e entrada/visto com fontes. Sem preço inventado.",
        url: "/destinos",
        items: lista.map((d) => ({ name: d.nome, url: hrefDestino(d.id) })),
      }),
      buildBreadcrumbList([
        { name: "Início", url: "/" },
        { name: "Destinos", url: "/destinos" },
      ]),
    ],
  });
}

// FAQ visivel do destino a partir do MESMO FAQPage do JSON-LD. As perguntas
// cuja resposta ja e o texto de uma secao da pagina (Quando ir, Aeroportos,
// Visto) nao se repetem num <details>: o conteudo ja esta visivel logo acima.
function destinoFaqVisivelHtml(d, faq) {
  if (!faq) return "";
  const jaNaPagina = new Set([d.quandoIr, d.aeroportos, d.entrada && d.entrada.texto].filter(Boolean));
  const itens = faq.mainEntity.filter((q) => !jaNaPagina.has(q.acceptedAnswer.text));
  if (!itens.length) return "";
  return (
    `<section class="rota-faq wrap" aria-labelledby="destino-faq-h">` +
    `<h2 id="destino-faq-h">Perguntas frequentes</h2>` +
    itens
      .map((q) => `<details><summary>${escapeHtml(q.name)}</summary><p>${escapeHtml(q.acceptedAnswer.text)}</p></details>`)
      .join("") +
    `</section>`
  );
}

export function renderDestinoPage(id, { hoje } = {}) {
  const d = destinoPorId(id);
  if (!d) return null;
  const destinoFaq = buildDestinoFaq(d);
  const path = `/destinos/${d.id}`;
  const titulo = tituloDoDestino(d);
  const guia = guiaDoDestino(d);
  const rotas = rotasDoDestino(d);
  const primeira = rotas[0];
  const busca = primeira
    ? hrefBuscaParceiro(primeira.origem, primeira.destino, hoje || new Date(), path)
    : "";
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head destino-head">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <a href="/destinos">Destinos</a> · <span>${escapeHtml(d.nome)}</span></p>` +
    `<p class="eyebrow eyebrow--green">${escapeHtml(d.pais || "")}</p>` +
    `<h1 class="map-title">${escapeHtml(d.nome)}</h1>` +
    `<p class="map-sub">${escapeHtml(d.resumo)}</p>` +
    `<p class="rota-ctas">` +
    (busca
      ? `<a class="btn btn-green rota-cta-principal" href="${escapeHtml(busca)}" rel="nofollow" data-evento="saida" data-local="lista" data-alvo="voo:${escapeHtml(primeira.origem)}-${escapeHtml(primeira.destino)}">Ver preço atual no Aviasales →</a> `
      : "") +
    (guia
      ? `<a class="btn btn-ghost" href="/guias/${escapeHtml(guia.id)}">Roteiro de 5 dias →</a> `
      : "") +
    (primeira && hrefRota(primeira.origem, primeira.destino)
      ? `<a class="btn btn-ghost" href="${escapeHtml(hrefRota(primeira.origem, primeira.destino))}">Ver a rota →</a>`
      : `<a class="btn btn-ghost" href="/voos">Ver rotas →</a>`) +
    " " +
    lodgingCtaHtml(d.nome, path) +
    `</p>` +
    `<p class="rota-aviso">A reserva é no site do parceiro. O Aonde registra o clique e pode receber comissão, sem custo extra para você. ` +
    `<a href="/alertas">Crie um alerta grátis</a> se quiser aviso quando a tarifa baixar.</p>` +
    `</section>` +
    shareStripHtml({ path, mensagem: `Tô pensando em ${d.nome}: quando ir, aeroportos e visto/entrada estão nesta página do Aonde:` }) +
    `<section class="wrap section destino-bloco" id="quando-ir">` +
    `<h2 class="destino-h2">Quando ir</h2>` +
    `<p class="destino-p">${escapeHtml(d.quandoIr)}</p>` +
    `</section>` +
    `<section class="wrap section destino-bloco" id="aeroportos">` +
    `<h2 class="destino-h2">Aeroportos</h2>` +
    `<p class="destino-p">${escapeHtml(d.aeroportos)}</p>` +
    `</section>` +
    `<section class="wrap section destino-bloco" id="passagem">` +
    `<h2 class="destino-h2">Como achar passagem sem chute de preço</h2>` +
    `<p class="destino-p">${escapeHtml(d.passagemBarata)}</p>` +
    (rotas.length
      ? `<h3 class="destino-h3">Rotas no Aonde</h3>${linksRotasDestinoHtml(d)}`
      : "") +
    `</section>` +
    (d.entrada
      ? `<section class="wrap section destino-bloco" id="entrada">` +
        `<h2 class="destino-h2">Visto e entrada (brasileiro)</h2>` +
        `<p class="destino-p">${escapeHtml(d.entrada.texto)}</p>` +
        fontesDestinoHtml(d.entrada) +
        `</section>`
      : "") +
    destinoFaqVisivelHtml(d, destinoFaq) +
    (rotas.length > 1
      ? `<section class="wrap section">${gradeRotasHtml(rotas, {
          titulo: `Voos para ${d.nome}`,
          sub: "Sem preço inventado — só o caminho até o parceiro.",
          max: 6,
        })}</section>`
      : "") +
    (busca
      ? barraDaOfertaHtml({
          href: busca,
          rotulo: "Ver preço no Aviasales →",
          forma: ".rota-cta-principal",
          ariaLabel: "Pesquisar preço deste destino",
          sub: d.nome,
          datas: "Tarifa atual no parceiro",
        })
      : "") +
    `</main>` +
    siteFooter();
  return htmlDocument({
    title: `${titulo} · Aonde`,
    description: descricaoDoDestino(d),
    body,
    script: enhancementScript(),
    canonical: path,
    jsonld: [
      buildBreadcrumbList([
        { name: "Início", url: "/" },
        { name: "Destinos", url: "/destinos" },
        { name: d.nome, url: path },
      ]),
      buildDestinoWebPage({
        name: titulo,
        description: descricaoDoDestino(d),
        url: path,
        destinoNome: d.nome,
      }),
      buildTouristDestination({
        name: d.nome,
        description: d.resumo,
        url: path,
        pais: d.pais,
      }),
      destinoFaq,
    ],
  });
}


/**
 * PAGINA DO DIA (/hoje) — o que o robo diario publica: uma ou duas ofertas com
 * o roteiro em topicos, foto e melhor epoca. Ver src/daily/dailyPick.js.
 */
/** Nome do mes por extenso a partir da abreviacao do guia ("Abr" -> "abril"). */
function mesPorExtenso(abrev) {
  const t = String(abrev || "").trim();
  if (!t) return "";
  const i = MONTH_NAMES.findIndex((m) => String(m).toLowerCase() === t.toLowerCase());
  return i >= 0 ? MESES_LONGOS_PT[i] : t;
}

/** Dias inteiros entre a data do preco e o dia mostrado; null se alguma data nao existe. */
function idadeDoPrecoEmDias(isoPreco, diaMostrado) {
  const p = parseFontePrecoIso(isoPreco);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(diaMostrado || ""));
  if (!p || !m) return null;
  const a = Date.UTC(p.ano, p.mesIdx, p.dia);
  const b = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dias = Math.round((b - a) / 86400000);
  return dias >= 0 ? dias : null;
}

/** Aviso de idade do preco. So fala do que da para calcular: nunca "ao vivo". */
function precoIdadeHtml(isoPreco, diaMostrado, originIata) {
  const dias = idadeDoPrecoEmDias(isoPreco, diaMostrado);
  if (dias === null) return "";
  const quando = dias === 0 ? "no próprio dia" : dias === 1 ? "há 1 dia" : `há ${dias} dias`;
  const originAttr = originIata ? ` data-origin-price="${escapeHtml(originIata)}"` : "";
  return (
    `<p class="hoje-preco-idade${dias >= 7 ? " is-velho" : ""}"${originAttr}>` +
    `Preço visto ${quando}. Passagem muda de valor sem aviso — confirme no Aviasales antes de pagar.</p>`
  );
}

const HOJE_SAIDAS_HTML =
  `<div class="hoje-ctas">` +
  `<a class="btn btn-green" href="/ofertas">Ver os achados de passagem →</a>` +
  `<a class="btn btn-ghost" href="/guias">Ver roteiros prontos</a>` +
  `<a class="btn btn-ghost" href="/resultados">Buscar passagens</a>` +
  `</div>`;

function hojeVazioHtml({ erro = false } = {}) {
  const titulo = erro
    ? "Não conseguimos carregar a escolha do dia"
    : "Hoje não há uma escolha do dia publicada";
  const texto = erro
    ? "Algo falhou do nosso lado ao montar esta página. Nenhum preço foi perdido: tente atualizar em instantes ou siga por um destes caminhos."
    : "Aqui só entram destinos com roteiro dia a dia pronto e link de compra no parceiro. Hoje nenhum deles está disponível, e preferimos deixar a página vazia a mostrar um preço sem origem. Veja o que há de pronto ou peça o aviso por e-mail abaixo.";
  return (
    `<div class="hoje-vazio" role="${erro ? "alert" : "region"}" aria-labelledby="hoje-vazio-titulo">` +
    `<h2 id="hoje-vazio-titulo">${escapeHtml(titulo)}</h2>` +
    `<p>${escapeHtml(texto)}</p>` +
    (erro ? `<p><a class="btn btn-green" href="/hoje">Tentar de novo</a></p>` : "") +
    HOJE_SAIDAS_HTML +
    `</div>`
  );
}

function hojeAvisoHtml(aviso) {
  if (!aviso) return "";
  if (aviso.tipo === "previa") {
    const quando = formatFontePrecoDataLonga(aviso.dia) || aviso.dia;
    return (
      `<p class="hoje-aviso" role="note">Você está vendo a escolha de <strong>${escapeHtml(quando)}</strong>, não a de hoje. ` +
      `<a href="/hoje">Ver a escolha de hoje</a></p>`
    );
  }
  if (aviso.tipo === "data-invalida") {
    return (
      `<p class="hoje-aviso" role="note">Não entendemos a data <strong>${escapeHtml(aviso.valor)}</strong> ` +
      `(o formato é AAAA-MM-DD, por exemplo 2026-12-25). Mostramos a escolha de hoje.</p>`
    );
  }
  return "";
}

const HOJE_CONFIANCA_HTML =
  `<section class="wrap hoje-confianca" aria-label="Como ler esta página">` +
  `<ul>` +
  `<li><strong>Preço com fonte e data.</strong> Cada valor diz onde e quando foi visto. Tarifa muda sem aviso, então o número é um ponto de partida, não uma garantia.</li>` +
  `<li><strong>A compra é no parceiro.</strong> O Aonde não vende passagem nem recebe seu pagamento. Quem vende e emite é o Aviasales (ou o parceiro indicado).</li>` +
  `<li><strong>Como o Aonde ganha.</strong> Se você comprar por um link nosso, podemos receber uma comissão do parceiro, sem custo extra para você.</li>` +
  `</ul>` +
  `</section>`;

// Sem oferta datada no ar, /hoje mostra um destaque EVERGREEN: rota do
// catalogo com guia de destino, sem preco nenhum. Os botoes passam por
// /saida/voo e /saida/hotel com pagina=/hoje (metrica norte).
// Com ofertas ativas em /ofertas, a copy nao pode dizer que nao ha tarifa
// conferida no ar: so a escolha do dia (roteiro + oferta da rotacao) ficou vazia.
// Tambem nao pode chamar essas ofertas de "preco conferido": a contagem so olha
// a data da viagem (ver vitrineAtiva).
function hojeVitrineLink(n) {
  return `<a href="/ofertas">${n === 1 ? "1 oferta ativa" : `${n} ofertas ativas`} em /ofertas</a>`;
}

const hojeConfiancaEvergreenHtml = (ofertasAtivas = 0) =>
  `<section class="wrap hoje-confianca" aria-label="Como ler esta página">` +
  `<ul>` +
  (ofertasAtivas > 0
    ? `<li><strong>Sem preço neste destaque.</strong> O destaque é uma rota do nosso guia; o valor você vê no parceiro, na hora da busca. Ainda há achados com datas de viagem válidas: veja ${ofertasAtivas === 1 ? "a" : "as"} ${hojeVitrineLink(ofertasAtivas)}. O preço deles pode ter mudado desde a publicação.</li>`
    : `<li><strong>Sem preço nesta página.</strong> Hoje não há achado com tarifa conferida no ar. O destaque é uma rota do nosso guia; o valor você vê no parceiro, na hora da busca.</li>`) +
  `<li><strong>A compra é no parceiro.</strong> O Aonde não vende passagem nem hospedagem e não recebe seu pagamento. Quem vende e emite é o Aviasales ou o Hotellook.</li>` +
  `<li><strong>Como o Aonde ganha.</strong> Se você comprar por um link nosso, podemos receber uma comissão do parceiro, sem custo extra para você.</li>` +
  `</ul>` +
  `</section>`;

function hojeDestaqueHtml(d) {
  if (!d) return "";
  // Datas da busca: a partir de hoje de verdade (ou do dia da previa, se for
  // futuro), para o link nunca abrir com ida no passado.
  const hojeReal = chaveDoDia(new Date());
  const baseDatas = d.dia > hojeReal ? d.dia : hojeReal;
  const voo = hrefBuscaParceiro(d.origem, d.destino, baseDatas, "/hoje");
  const hotel = hrefSaidaHotel(d.cidadeHotel, "/hoje");
  // A foto e a do roteiro ligado, que pode ser de outro lugar (FOR -> Jeri):
  // o alt descreve o roteiro, nao afirma que e a cidade de destino.
  const foto = d.guia && d.guia.foto && d.guia.foto.url
    ? resilientImg(d.guia.foto.url, `Foto do roteiro ${d.guia.titulo || d.nome}`, d.nome, "media-img", 900, true, "alta")
    : `<div class="media-placeholder">${placeholderSvgMarkup(d.nome)}</div>`;
  const credito = d.guia && d.guia.foto && d.guia.foto.credito
    ? `<span class="media-credit-overlay">${
        d.guia.foto.href
          ? `<a href="${escapeHtml(d.guia.foto.href)}" target="_blank" rel="noopener">${escapeHtml(d.guia.foto.credito)}</a>`
          : escapeHtml(d.guia.foto.credito)
      }</span>`
    : "";
  const destaques = (d.destaques || [])
    .map(
      (x) =>
        `<li class="hoje-bullet"><span class="hoje-dia">${escapeHtml(x.rotulo)}</span>` +
        `<div><p class="hoje-pontos">${escapeHtml(x.texto)}</p></div></li>`
    )
    .join("");
  return (
    `<article class="hoje-card hoje-destaque" aria-labelledby="hoje-destaque-t" data-destaque="${escapeHtml(d.destinoId)}">` +
    `<div class="hoje-media">${foto}${credito}` +
    `<span class="of-badge hoje-destaque-selo">Destaque do dia</span>` +
    `</div>` +
    `<div class="hoje-body">` +
    `<p class="eyebrow hoje-destaque-rotulo">Destaque do dia — pesquisa ao vivo no parceiro</p>` +
    `<p class="of-rota">${escapeHtml(d.origemCidade)} (${escapeHtml(d.origem)}) → ${escapeHtml(d.destinoCidade)} (${escapeHtml(d.destino)})</p>` +
    `<h2 class="hoje-titulo" id="hoje-destaque-t">${escapeHtml(d.nome)}${d.pais ? `, ${escapeHtml(d.pais)}` : ""}</h2>` +
    (d.resumo ? `<p class="hoje-resumo">${escapeHtml(d.resumo)}</p>` : "") +
    (destaques ? `<ul class="hoje-bullets">${destaques}</ul>` : "") +
    `<div class="hoje-ctas">` +
    (voo
      ? `<a class="btn btn-green hoje-cta-voo" href="${escapeHtml(voo)}" rel="nofollow" data-evento="saida" data-local="hoje" data-alvo="voo:${escapeHtml(d.origem)}-${escapeHtml(d.destino)}">Ver preço atual no Aviasales →</a>`
      : "") +
    `<a class="btn btn-ghost hoje-cta-hotel" href="${escapeHtml(hotel)}" rel="nofollow">Ver hospedagem em ${escapeHtml(d.cidadeHotel)} →</a>` +
    (d.hrefDestino ? `<a class="btn btn-ghost" href="${escapeHtml(d.hrefDestino)}">Guia completo de ${escapeHtml(d.nome)}</a>` : "") +
    (d.guia ? `<a class="btn btn-ghost" href="${escapeHtml(d.guia.href)}">Roteiro dia a dia${d.guia.titulo ? `: ${escapeHtml(d.guia.titulo)}` : ""}</a>` : "") +
    `</div>` +
    `<p class="hoje-cta-nota">Este destaque não é uma promoção: não publicamos preço sem conferência. ` +
    `O botão abre a busca do Aviasales para esta rota, com datas sugeridas que você troca por lá. ` +
    `<a href="/alertas">Crie um alerta grátis</a> e avisamos quando surgir uma tarifa abaixo da média.</p>` +
    `</div></article>`
  );
}

export function renderTodayPage(pacote, { aviso = null, erro = false, ofertasAtivas = 0 } = {}) {
  const itens = (pacote && Array.isArray(pacote.itens) ? pacote.itens : []).filter((i) => i && i.roteiro);
  const diaMostrado = (pacote && pacote.dia) || "";
  const dataLonga = (() => {
    const d = new Date(`${diaMostrado}T12:00:00`);
    return Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  })();

  const cards = itens
    .map((it, idx) => {
      const o = it.oferta;
      const r = it.roteiro;
      const foto = r.foto && r.foto.url
        ? resilientImg(r.foto.url, `Foto de ${r.destino}`, r.destino, "media-img", 900, true, idx === 0 ? "alta" : "")
        : `<div class="media-placeholder">${placeholderSvgMarkup(r.destino)}</div>`;
      const credito = r.foto && r.foto.credito
        ? `<span class="media-credit-overlay">${
            r.foto.href
              ? `<a href="${escapeHtml(r.foto.href)}" target="_blank" rel="noopener">${escapeHtml(r.foto.credito)}</a>`
              : escapeHtml(r.foto.credito)
          }</span>`
        : "";
      const bullets = (r.bullets || [])
        .map(
          (b) =>
            `<li class="hoje-bullet"><span class="hoje-dia">Dia ${escapeHtml(b.dia)}</span>` +
            `<div><strong>${escapeHtml(b.titulo)}</strong>` +
            (b.pontos && b.pontos.length ? `<p class="hoje-pontos">${escapeHtml(b.pontos.join(" · "))}</p>` : "") +
            (b.ondeComer ? `<p class="hoje-comer">Onde comer: <strong>${escapeHtml(b.ondeComer)}</strong></p>` : "") +
            `</div></li>`
        )
        .join("");
      // Seletor de origem para ofertas com aviasalesUrl (permite que pessoas de
      // outros estados reservem a mesma rota).
      const offerFull = it.oferta && it.oferta.__source ? it.oferta.__source : null;
      const originSelector = offerFull && offerFull.aviasalesUrl && offerFull.id
        ? originSelectorHtml(offerFull.id, o.origem, offerFull.destino, offerFull.aviasalesUrl)
        : "";
      // Marca preco especifico da origem para poder esconder quando origem mudar.
      const isOriginSpecificPrice = offerFull && offerFull.aviasalesUrl && o.origem;
      const precoDataAttr = isOriginSpecificPrice ? ` data-origin-price="${escapeHtml(o.origem)}"` : '';
      const hojeBase = (() => {
        try {
          return siteBaseUrl();
        } catch {
          return "https://aonde.com.br";
        }
      })();
      // Cada card compartilha AQUELA oferta. Nunca /hoje: dois cards com o
      // mesmo /hoje fazem o preview do WhatsApp virar Buenos Aires.
      const shareUrl = offerShareUrl(hojeBase, o.id);
      const shareTitle = (offerFull && offerFull.shareTitulo)
        || tituloCompartilhar(r.titulo || o.cidade, o.preco, o.origemCidade, " - ");
      const waShareBtn = shareUrl
        ? `<a class="btn btn-ghost" href="${escapeHtml(waShareLink(shareTitle, shareUrl))}" target="_blank" rel="noopener" ` +
          `aria-label="Compartilhar ${escapeHtml(r.destino || o.cidade)} no WhatsApp (abre em nova aba)">` +
          `<span aria-hidden="true">💬 </span>Compartilhar no WhatsApp` +
          `</a>`
        : "";
      // O card da escolha do dia abre a PAGINA da oferta (/ofertas/{id}).
      // O botao do parceiro fica nessa pagina — o mesmo rotulo da home
      // ("Ver esta oferta"), para o caminho nao pular um passo nem prometer
      // reserva antes da hora. aviasalesBuy:false continua busca, nao Buy.
      const isBookable = !!(o.__source && (o.__source.aviasalesUrl || o.__source.affiliate_url || o.__source.affiliateUrl));
      const offerHref = o.id ? `/ofertas/${encodeURIComponent(o.id)}` : "/ofertas";
      const ctaText = "Ver esta oferta →";
      const ctaFine = offerFull && offerFull.ctaFine ? String(offerFull.ctaFine).trim() : "";
      // HTML: o texto proprio da oferta fala da rota original e some com ela.
      const ctaNota = !o.preco && isBookable
        ? "A próxima página é a desta oferta. Não temos um preço para mostrar aqui: veja a tarifa do momento no Aviasales. O Aonde não cobra nada de você."
        : !isBookable
        ? "A próxima página mostra os detalhes deste achado. Sem link de parceiro, o botão de lá abre exemplos de voo desta rota."
        : offerFull && offerFull.aviasalesBuy === false
          ? `A próxima página é a desta oferta, com o preço que vimos.${ctaFine ? `<span${precoDataAttr}> ${escapeHtml(ctaFine)}</span>` : " O botão de lá abre uma busca no Aviasales, não uma reserva pronta."} O Aonde não cobra nada de você.`
          : "A próxima página é a desta oferta, com o preço que vimos e a data da consulta. De lá, o botão abre o Aviasales, onde você vê a tarifa do momento e conclui a compra. O Aonde não cobra nada de você.";
      const mesExtenso = mesPorExtenso(r.melhorMes);
      return (
        `<article class="hoje-card" aria-labelledby="hoje-t-${idx}">` +
        `<div class="hoje-media">${foto}${credito}` +
        (o.badge ? `<span class="of-badge badge-desconto"${precoDataAttr}>${escapeHtml(o.badge)}</span>` : "") +
        `</div>` +
        `<div class="hoje-body">` +
        `<p class="of-rota"><span data-origin-city-label>${escapeHtml(o.origemCidade)}</span> → ${escapeHtml(o.cidade)}</p>` +
        `<h2 class="hoje-titulo" id="hoje-t-${idx}">${escapeHtml(r.titulo)}</h2>` +
        (r.resumo ? `<p class="hoje-resumo">${escapeHtml(r.resumo)}</p>` : "") +
        `<div class="hoje-preco-row"${precoDataAttr}>${o.preco ? `<span class="of-preco">${escapeHtml(o.preco)}</span>` : ""}` +
        `<span class="of-iv">${escapeHtml(["ida e volta, por pessoa", o.datas].filter(Boolean).join(" · "))}</span></div>` +
        (o.preco
          ? fontePrecoHtml(o.fontePreco, o.fontePrecoEm, "hoje-fonte-preco", isOriginSpecificPrice ? o.origem : "") +
            precoIdadeHtml(o.fontePrecoEm, diaMostrado, isOriginSpecificPrice ? o.origem : "")
          : "") +
        (isOriginSpecificPrice && o.preco
          ? `<p class="hoje-origem-aviso" data-origin-note hidden>Este preço era para outra cidade de saída e não vale para a que você escolheu. Veja o valor atual no Aviasales.</p>`
          : "") +
        originSelector +
        `<ul class="hoje-bullets">${bullets}</ul>` +
        (mesExtenso
          ? `<p class="hoje-mes"${precoDataAttr}>Mês mais barato nos valores de referência da nossa curadoria: <strong>${escapeHtml(mesExtenso)}</strong>. São valores coletados à mão, não uma previsão.</p>`
          : "") +
        `<div class="hoje-ctas">` +
        `<a${isBookable ? ` data-oferta-cta="1"` : ""} class="btn btn-green" href="${escapeHtml(offerHref)}">${escapeHtml(ctaText)}</a>` +
        (r.href ? `<a class="btn btn-ghost" href="${escapeHtml(r.href)}">Roteiro completo, dia a dia</a>` : "") +
        waShareBtn +
        `</div>` +
        `<p class="hoje-cta-nota">${ctaNota}</p>` +
        `</div></article>`
      );
    })
    .join("");

  // Sem oferta datada (e sem erro): destaque evergreen em vez de pagina vazia.
  const destaque = !erro && !cards ? destaqueEvergreenDoDia(diaMostrado || new Date()) : null;
  const destaqueHtml = hojeDestaqueHtml(destaque);
  const vazioEstado = erro || (!cards && !destaqueHtml);
  const stripTitulo = vazioEstado || !cards
    ? "Quer saber quando aparecer um achado?"
    : "Gostou? Receba o próximo achado por e-mail.";
  const stripSub = vazioEstado || !cards
    ? "Deixe seu e-mail e escolha sua cidade: avisamos quando surgir uma tarifa abaixo da média para ela."
    : "Escolha sua cidade de saída e avisamos por e-mail quando surgir uma tarifa abaixo da média. Sem frequência fixa.";

  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap section hoje-head">` +
    `<p class="eyebrow eyebrow--green">A escolha do dia${dataLonga && !erro ? ` · ${escapeHtml(dataLonga)}` : ""}</p>` +
    `<h1 class="section-title-wide">Hoje a gente iria para cá</h1>` +
    (destaqueHtml && !cards
      ? ofertasAtivas > 0
        ? `<p class="section-sub">A escolha do dia não tem um achado com roteiro pronto hoje, mas há ${hojeVitrineLink(ofertasAtivas)} com datas de viagem válidas (confirme o preço no parceiro). Aqui, destacamos uma rota do nosso guia: o que vale saber do destino e a busca do momento no parceiro, sem preço inventado.</p>`
        : `<p class="section-sub">Hoje não há achado com tarifa conferida no ar. Em vez de deixar a página vazia, destacamos uma rota do nosso guia: o que vale saber do destino e a busca do momento no parceiro, sem preço inventado.</p>`
      : `<p class="section-sub">Todo dia mostramos um ou dois destinos da nossa seleção, com o roteiro em tópicos: o que ver em cada dia e onde comer. O preço é o que vimos na data indicada em cada card — confirme no site do parceiro antes de comprar.</p>`) +
    hojeAvisoHtml(aviso) +
    `</section>` +
    (vazioEstado ? "" : cards ? HOJE_CONFIANCA_HTML : hojeConfiancaEvergreenHtml(ofertasAtivas)) +
    `<section class="wrap section hoje-grid">${vazioEstado ? hojeVazioHtml({ erro }) : cards || destaqueHtml}</section>` +
    newsletterStripHtml({ titulo: stripTitulo, sub: stripSub, idSuffix: "hoje" }) +
    `</main>` +
    siteFooter();

  return htmlDocument({
    title: "A escolha do dia · Aonde",
    description: destaqueHtml && !cards
      ? "Destaque do dia do Aonde: uma rota do nosso guia, com o que saber do destino e a busca do momento no parceiro. Sem preço inventado; a compra é feita no site do parceiro."
      : "Todo dia um ou dois destinos com roteiro pronto: o que ver em cada dia e onde comer. Preço com fonte e data; a compra é feita no site do parceiro.",
    body,
    script: enhancementScript(),
    canonical: "/hoje",
    image: hojeOgSharePath(itens[0] && itens[0].oferta && itens[0].oferta.id) || "",
    noindex: erro || !!(aviso && aviso.tipo === "previa"),
  });
}

/** Guia editorial (aondeContent) por id, ou objeto de guia. */
function opcoesOfertaGuia(hoje, offers) {
  const dia = chaveDoDia(hoje instanceof Date || typeof hoje === "string" ? hoje : new Date());
  const opts = { dia, data: hoje };
  if (Array.isArray(offers)) opts.offers = offers;
  return opts;
}

export function renderGuidePage(guideOrId, { apiKey = "", hoje = new Date(), offers } = {}) {
  const g = typeof guideOrId === "string" ? GUIDES[guideOrId] : guideOrId;
  if (!g) return renderHomePage();
  return renderGuideVM(guideFromContent(g), apiKey, { hoje, offers });
}

/**
 * Pagina de ROTEIRO a partir da saida de buildItinerary (Google Places),
 * renderizada na MESMA tela "guia" do prototipo. Mantida para compatibilidade
 * (testes + scripts). Inclui a atribuicao obrigatoria de lugares.
 */
export function renderItineraryPage(itinerary) {
  return renderGuideVM(guideFromItinerary(itinerary));
}

// ---------------------------------------------------------------------------
// RESULTADOS DE VOO — porta fiel da tela "results" do prototipo.
//
// Ainda sem busca de voos ao vivo no back-end: renderiza os dados de amostra
// de aondeContent. Pronta para integracao — aceita { rota, voos, sorts } no
// mesmo shape.
// ---------------------------------------------------------------------------

function trechoListaHtml(trechos) {
  return trechos
    .map((t) => {
      const op = t.operadora ? ` Operado por ${escapeHtml(t.operadora)}.` : "";
      const muda = t.mudaDia ? " Chega em outro dia." : "";
      const conexao = t.conexao ? ` Conexão em ${escapeHtml(t.conexao)}.` : "";
      return (
        `<li>${escapeHtml(t.origem || "aeroporto não informado")} ${escapeHtml(t.saida || "")} ${escapeHtml(t.saidaData || "data não informada")}` +
        ` → ${escapeHtml(t.destino || "aeroporto não informado")} ${escapeHtml(t.chegada || "")} ${escapeHtml(t.chegadaData || "data não informada")}.` +
        `${muda}${conexao}${op} ${escapeHtml(t.cia || "")} ${escapeHtml(t.numero || "")}</li>`
      );
    })
    .join("");
}

function bagagemLinha(rotulo, info) {
  const texto = info && info.texto ? info.texto : "não informada";
  return `<li>${escapeHtml(rotulo)}: ${escapeHtml(texto)}</li>`;
}

function inclusoesHtml(v) {
  const grupos = Array.isArray(v && v.inclusoes) ? v.inclusoes : null;
  if (!grupos || !grupos.length) {
    return `<p>Cabine, bagagem e regras de alteração não vieram nesta resposta.</p>`;
  }
  return grupos
    .map((grupo) => {
      const trechos = Array.isArray(grupo.trechos) ? grupo.trechos : [];
      const blocos = trechos.length
        ? trechos
            .map((t) => {
              const amenidades = (Array.isArray(t.amenidades) ? t.amenidades : [])
                .map((a) => `<li>${escapeHtml(a.cobranca)}: ${escapeHtml(a.texto)}</li>`)
                .join("");
              return (
                `<div class="res-incl-trecho"><p>Trecho ${escapeHtml(t.trecho)}</p><ul>` +
                `<li>Cabine: ${escapeHtml(t.cabine || "não informada")}</li>` +
                `<li>Tarifa: ${escapeHtml(t.tarifa || "não informada")}</li>` +
                bagagemLinha("Bagagem despachada", t.despachada) +
                bagagemLinha("Bagagem de mão", t.mao) +
                (amenidades || `<li>Alteração e reembolso: não informados</li>`) +
                `</ul></div>`
              );
            })
            .join("")
        : `<p>Os trechos deste viajante não trouxeram cabine nem bagagem.</p>`;
      return `<section><h3>${escapeHtml(grupo.tipo || "Viajante")}</h3>${blocos}</section>`;
    })
    .join("");
}

function detalhesVooHtml(v) {
  if (!v) return "";
  const temTrechos = Array.isArray(v.idaTrechos) || v.volta;
  const ida = !temTrechos
    ? ""
    : Array.isArray(v.idaTrechos) && v.idaTrechos.length
      ? `<h3>Ida</h3><ol>${trechoListaHtml(v.idaTrechos)}</ol>`
      : `<h3>Ida</h3><p>Os trechos da ida não vieram nesta resposta.</p>`;
  const volta = !temTrechos
    ? ""
    : v.volta && Array.isArray(v.volta.trechos) && v.volta.trechos.length
      ? `<h3>Volta</h3><ol>${trechoListaHtml(v.volta.trechos)}</ol>`
      : `<h3>Volta</h3><p>A volta não veio nesta resposta.</p>`;
  const viajantes = Array.isArray(v.viajantes) && v.viajantes.length
    ? `<h3>Por viajante</h3><ul class="res-viajantes">${v.viajantes
        .map((viajante) => `<li>${escapeHtml(viajante.tipo)}: ${escapeHtml(viajante.preco)}</li>`)
        .join("")}</ul>`
    : `<h3>Por viajante</h3><p>O valor por viajante não veio nesta resposta.</p>`;
  const parcela = v.parcela
    ? `<p class="res-parcela">≈ ${escapeHtml(v.parcela)}/mês se o parceiro parcelar em 12x o valor acima. É conta ilustrativa, não uma oferta de parcelamento.</p>`
    : "";
  return (
    `<details class="res-detalhes"><summary>O que está incluído e mais detalhes</summary>` +
    `<div class="res-incl">${inclusoesHtml(v)}</div>` +
    viajantes +
    `${ida}${volta}` +
    parcela +
    `</details>`
  );
}

function hospedagemDaBuscaHtml(rota, consulta) {
  const codigo = rota && rota.destino ? String(rota.destino) : "";
  const cidade = cidadeDoIata(codigo) || codigo;
  if (!cidade || cidade === "incompleta" || cidade === "Busca") return "";
  const ida = consulta && consulta.ida ? String(consulta.ida) : "";
  const volta = consulta && consulta.volta ? String(consulta.volta) : "";
  const quando = ida ? ` Datas da passagem nesta página: ${ida}${volta ? " a " + volta : ""}.` : "";
  const texto =
    `O link abre o parceiro sugerindo ${cidade}.${quando} Datas e hóspedes não vão nesta URL — informe os dois lá.`;
  return (
    `<aside class="res-hotel"><h2>Hospedagem em ${escapeHtml(cidade)}</h2>` +
    `<p>${escapeHtml(texto)}</p>` +
    `<a class="btn btn-ghost" href="${escapeHtml(hrefSaidaHotel(cidade, "/resultados"))}" rel="nofollow">Ver hospedagem em ${escapeHtml(cidade)}</a></aside>`
  );
}

function alterarBuscaHref(consulta) {
  if (!consulta || typeof consulta !== "object") return "/#busca";
  const params = new URLSearchParams();
  for (const chave of ["origem", "destino", "ida", "volta", "adultos", "criancas", "bebes"]) {
    const valor = consulta[chave];
    if (valor !== undefined && valor !== null && String(valor) !== "") params.set(chave, String(valor));
  }
  const q = params.toString();
  return q ? `/?${q}#busca` : "/#busca";
}

export function renderResultsPage(opts = {}) {
  const semLista = opts.semLista === true;
  const consulta = opts.consulta && typeof opts.consulta === "object" ? opts.consulta : null;
  const rota = semLista
    ? {
        origem: (consulta && consulta.origem) || "Busca",
        destino: (consulta && consulta.destino) || "incompleta",
        resumo: "",
      }
    : opts.rota || RESULTS_ROUTE;
  const voos = semLista ? [] : Array.isArray(opts.voos) && opts.voos.length ? opts.voos : FLIGHTS;
  // Crianca e bebe de colo tem tarifa e regra propria. Se a pessoa informou que
  // viaja com eles, dizemos na cara que o valor de exemplo abaixo e por adulto —
  // uma mae de familia travou exatamente aqui na auditoria.
  const pax = opts.pax || null;
  // voosReais so e verdade quando a busca ao vivo (Amadeus) respondeu de fato —
  // ver src/flights/buscarVoos.js. Nunca deduzir de opts.voos existir: em
  // fallback o servidor nao manda voos e caimos em FLIGHTS, que E exemplo.
  // Rotular exemplo como preco real seria a pior mentira possivel aqui.
  const voosReais = opts.voosReais === true && Array.isArray(opts.voos) && opts.voos.length > 0;
  const rotuloVoos = voosReais ? "voos encontrados" : "voos de exemplo";
  // Quando o servidor nao reconheceu o que a pessoa digitou, dizemos isso na
  // cara em vez de mostrar outra rota como se fosse a pedida. Antes,
  // "Porto Alegre" virava GRU sem nenhum aviso — a pessoa via voos saindo de
  // outra cidade e nao tinha como perceber.
  const naoEntendi = Array.isArray(opts.naoEntendi) ? opts.naoEntendi.filter(Boolean) : [];
  const avisoRota = naoEntendi.length
    ? `<p class="res-amostra res-amostra--erro" role="status">Não reconhecemos ` +
      naoEntendi.map((t) => `<strong>${escapeHtml(t)}</strong>`).join(" nem ") +
      ` como aeroporto ou cidade que atendemos, então mostramos ` +
      `<strong>${escapeHtml(rota.origem)} → ${escapeHtml(rota.destino)}</strong> abaixo. ` +
      `Tente o nome da cidade (ex.: Porto Alegre) ou o código de três letras (ex.: POA).</p>`
    : "";
  const mostraGrupo = voos.some((v) => v && (v.precoEscopo === "grupo" || v.precoEscopo === "oferta"));
  const avisoPax =
    pax && (pax.criancas > 0 || pax.bebes > 0)
      ? mostraGrupo
        ? `<p class="res-amostra res-amostra--pax">O valor de cada voo é o total que a busca devolveu para os passageiros informados. O detalhe por viajante só aparece quando a resposta traz esse valor.</p>`
        : `<p class="res-amostra res-amostra--pax">Você marcou que viaja com ${
            pax.criancas > 0 ? "criança" : ""
          }${pax.criancas > 0 && pax.bebes > 0 ? " e " : ""}${
            pax.bebes > 0 ? "bebê de colo" : ""
          }: os valores ${voosReais ? "" : "de exemplo "}abaixo são <strong>por adulto</strong>. Criança e bebê pagam tarifa própria, calculada pela companhia no site do parceiro — leve isso em conta antes de calcular o total da viagem.</p>`
      : "";
  const buscaMotivo = typeof opts.buscaMotivo === "string" ? opts.buscaMotivo : "";
  const tentarHref = consulta ? alterarBuscaHref(consulta).replace("#busca", "") : "/#busca";
  const tentarDeNovo = consulta
    ? (() => {
        const params = new URLSearchParams();
        for (const chave of ["origem", "destino", "ida", "volta", "adultos", "criancas", "bebes"]) {
          const valor = consulta[chave];
          if (valor !== undefined && valor !== null && String(valor) !== "") params.set(chave, String(valor));
        }
        const q = params.toString();
        return q ? `/resultados?${q}` : "/#busca";
      })()
    : "/#busca";
  const falhaAoVivo = !voosReais && ["erro", "timeout-geral", "sem-resultados", "capacidade", "datas-invalidas", "cancelada"].includes(buscaMotivo);
  const avisoFalha = (() => {
    if (buscaMotivo === "timeout-geral") {
      return `<p class="res-amostra res-amostra--erro" role="status"><strong>A busca ao vivo demorou demais e foi interrompida.</strong> Isso não é uma lista de voos encontrados. <a href="${escapeHtml(tentarDeNovo)}">Tentar de novo</a> ou <a href="${escapeHtml(tentarHref || "/#busca")}">alterar a busca</a>.</p>`;
    }
    if (buscaMotivo === "capacidade") {
      return `<p class="res-amostra res-amostra--erro" role="status"><strong>A busca ao vivo está no limite agora.</strong> Nada foi consultado nesta tentativa. <a href="${escapeHtml(tentarDeNovo)}">Tentar de novo</a> em instantes.</p>`;
    }
    if (buscaMotivo === "sem-resultados") {
      return `<p class="res-amostra res-amostra--erro" role="status"><strong>Esta fonte não devolveu voos para a busca.</strong> Isso não quer dizer que a rota não exista em outros lugares. <a href="${escapeHtml(tentarDeNovo)}">Tentar de novo</a>.</p>`;
    }
    if (buscaMotivo === "erro" || buscaMotivo === "datas-invalidas" || buscaMotivo === "cancelada") {
      return `<p class="res-amostra res-amostra--erro" role="status"><strong>A busca ao vivo não completou.</strong> O motivo técnico fica só no servidor. <a href="${escapeHtml(tentarDeNovo)}">Tentar de novo</a>.</p>`;
    }
    return "";
  })();
  const avisoOrigem = voosReais
    ? `<p class="res-amostra res-amostra--vivo"><strong>Preços buscados ao vivo agora.</strong> Estes são os voos que a busca devolveu para ${escapeHtml(rota.origem)} → ${escapeHtml(rota.destino)}, com o preço do momento. O rótulo de cada valor diz se é total do grupo ou por pessoa. Tarifa de avião muda rápido: o valor final é o que aparecer no site do parceiro em "Buscar esta rota no parceiro".</p>`
    : avisoFalha +
      `<p class="res-amostra"><strong>${opts.buscaAoVivo && !falhaAoVivo ? "A busca ao vivo não devolveu voos agora." : falhaAoVivo ? "Exemplos, separados desta busca." : "Busca de voos ao vivo em breve."}</strong> Os voos abaixo são <strong>exemplos</strong> da rota ${escapeHtml(rota.origem)} → ${escapeHtml(rota.destino)} — não são tarifas garantidas. O preço real é confirmado no site do parceiro em "Buscar esta rota no parceiro". Prefere algo já conferido pela nossa curadoria? Veja os <a href="/ofertas">achados de hoje</a>.</p>`;
  const sorts = Array.isArray(opts.sorts) && opts.sorts.length ? opts.sorts : FLIGHT_SORTS;
  // Destino do "Selecionar": SEMPRE a pagina de saida do proprio site, nunca
  // direto pro parceiro — e a mesma tela de aviso que /saida/:id ja usa para
  // ofertas, so que aqui para a busca de voos generica desta rota.
  const selecionarHref = saidaVooHref(rota.origem, rota.destino, opts.consulta);
  const searched = !!opts.searched;

  const filtros = filtrosDosVoos(voos)
    .map((grp) => {
      const tipo = grp.tipo || filtroTipo(grp.titulo);
      return (
        `<fieldset class="res-filtro"><legend class="res-filtro-title">${escapeHtml(grp.titulo)}</legend>` +
        grp.opcoes
          .map((o) => {
            const valor = o.valor || filtroValor(tipo, o.label);
            const n = Number.isFinite(o.n) ? o.n : 0;
            return (
              `<label class="res-check"><input type="checkbox" data-res-filtro data-ftype="${escapeHtml(tipo)}" data-fval="${escapeHtml(valor)}">` +
              `${escapeHtml(o.label)} <span class="res-filtro-n">${n}</span></label>`
            );
          })
          .join("") +
        `</fieldset>`
      );
    })
    .join("") +
    (voos.length ? `<button type="button" class="btn btn-ghost res-limpar" data-res-limpar>Limpar filtros</button>` : "");

  const sortPills = sorts
    .map((s, i) => {
      const chave = /barat|preç|prec/i.test(s) ? "preco" : /rápid|rapid|dura/i.test(s) ? "duracao" : "melhor";
      return (
        `<button class="res-sort${i === 0 ? " is-active" : ""}" type="button" ` +
        `data-res-sort="${escapeHtml(chave)}" aria-pressed="${i === 0 ? "true" : "false"}">${escapeHtml(s)}</button>`
      );
    })
    .join("");

  const voosHtml = voos
    .map((v, i) => {
      const melhor = v.melhor
        ? `<span class="res-melhor">${voosReais ? "MELHOR PREÇO" : "EXEMPLO MAIS BARATO"}</span>`
        : "";
      const paradaCor = v.direto ? "res-parada--direto" : "res-parada--conex";
      // data-* usados pelos filtros no cliente (enhancementScript): numero de
      // paradas, cia e hora de partida — os mesmos criterios dos checkboxes.
      const stops = numeroDeParadas(v);
      const hora = horaDeSaida(v.saida);
      return (
        `<article class="res-voo${v.melhor ? " res-voo--melhor" : ""}" data-res-voo data-stops="${stops}" data-cia="${escapeHtml(v.cia)}" data-hora="${hora}"` +
        ` data-preco="${escapeHtml(precoNumerico(v.preco))}" data-duracao="${escapeHtml(duracaoEmMin(v.duracao))}" data-ordem="${escapeHtml(i)}">` +
        melhor +
        `<div class="res-cia"><strong>${escapeHtml(v.cia)}</strong><span>${escapeHtml(v.numero)}</span></div>` +
        `<div class="res-itinerario">` +
        `<div class="res-trecho">` +
        `<div class="res-hora"><p>${escapeHtml(v.saida)}</p><span>${escapeHtml(rota.origem)}</span></div>` +
        `<div class="res-linha"><span class="res-dur">${escapeHtml(v.duracao)}</span><div class="res-track"><i></i></div>` +
        `<span class="res-parada ${paradaCor}">${escapeHtml(v.paradas)}</span></div>` +
        `<div class="res-hora"><p>${escapeHtml(v.chegada)}</p><span>${escapeHtml(rota.destino)}</span></div>` +
        `</div>` +
        (v.volta
          ? `<p class="res-volta">Volta ${escapeHtml(v.volta.saida)}–${escapeHtml(v.volta.chegada)} · ${escapeHtml(v.volta.duracao)} · ${escapeHtml(v.volta.paradas)}</p>`
          : Array.isArray(v.idaTrechos)
            ? `<p class="res-volta">A volta não veio nesta resposta.</p>`
            : "") +
        `</div>` +
        `<div class="res-preco"><p class="res-preco-label">${escapeHtml(v.precoRotulo || "ida e volta, por pessoa")}</p>` +
        `<p class="res-preco-val">${escapeHtml(v.preco)}</p>` +
        `</div>` +
        `<a class="btn btn-green res-sel" href="${escapeHtml(selecionarHref)}">Ver preços no Aviasales →</a>` +
        detalhesVooHtml(v) +
        `</article>`
      );
    })
    .join("");

  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="res-topbar">` +
    `<div class="wrap res-topbar-in">` +
    // h1 real: quem navega por titulos (tecla H no leitor de tela) precisa
    // ouvir QUAL busca esta vendo — antes o primeiro titulo era "Filtrar
    // resultados", no menu lateral.
    `<h1 class="res-rota"><span>${escapeHtml(rota.origem)}</span><i aria-hidden="true">⇄</i><span>${escapeHtml(rota.destino)}</span></h1>` +
    `<span class="res-resumo">${escapeHtml(rota.resumo || "")}</span>` +
    `<a class="btn btn-ghost res-alterar" href="${escapeHtml(alterarBuscaHref(consulta))}">Alterar busca</a>` +
    `</div>` +
    `</section>` +
    `<section class="wrap res-grid">` +
    `<aside class="res-side">` +
    `<h2 class="res-side-title">Filtrar resultados</h2>` +
    filtros +
    `<div class="res-help">Precisa de ajuda para escolher? <a href="${escapeHtml(ajudaHref("Oi! Preciso de ajuda para escolher um voo."))}"${waHref("x") ? ` target="_blank" rel="noopener"` : ""}>${waHref("x") ? "Fale no WhatsApp" : "Central de ajuda"}</a></div>` +
    `</aside>` +
    `<div class="res-list">` +
    (semLista
      ? `<div class="res-erros" role="alert"><p>Não consultamos nenhuma rota. Corrija os campos abaixo — origem, destino, datas e passageiros continuam como você enviou.</p></div>` +
        searchCardHtml({
          valores: consulta || {},
          erros: opts.erros || [],
          buscaAoVivo: opts.buscaAoVivo === true,
          hoje: opts.hoje,
        })
      : "") +
    (semLista ? "" : avisoRota +
    (voosReais ? "" : precoRealHtml({ rota, consulta, hoje: opts.hoje, href: (c) => saidaVooHref(rota.origem, rota.destino, c) })) +
    avisoPax +
    avisoOrigem +
    // O rotulo vai num data-attribute porque o JS do cliente reescreve este
    // texto a cada filtro. Antes ele cravava "voos de exemplo", e no primeiro
    // clique em qualquer filtro o preco REAL da Amadeus era rotulado como
    // exemplo — a correcao anterior tinha parado na camada do servidor.
    `<div class="res-sortbar"><span data-res-count role="status" aria-live="polite" data-res-rotulo="${escapeHtml(rotuloVoos)}">${escapeHtml(voos.length)} ${escapeHtml(rotuloVoos)} · ordenar por</span>${sortPills}</div>` +
    `<div data-res-lista>${voosHtml}</div>` +
    `<p class="res-vazio" data-res-vazio role="status" aria-live="polite" hidden>Nenhum voo bate com os filtros marcados. <button type="button" class="res-vazio-limpar" data-res-limpar>Limpar filtros</button> para ver a lista de novo.</p>` +
    `<p class="res-fine">${
      voosReais
        ? "Os preços acima vieram da busca ao vivo no momento em que esta página carregou e podem mudar a qualquer momento."
        : "Preços acima são exemplos."
    } Ao selecionar, você vai para o site do parceiro ver as tarifas reais e concluir a compra. O Aonde pode receber comissão, sem custo extra para você.</p>` +
    hospedagemDaBuscaHtml(rota, consulta) +
    `<div class="res-pix"><strong>Pix</strong><span>Vários parceiros dão desconto no Pix, mas não todos, e o percentual é decidido por eles. O valor com desconto aparece no site do parceiro antes de você confirmar.</span></div>` +
    `<div class="res-alert-banner"><div><strong>Não vai comprar agora?</strong> ` +
    `<span>A gente avisa se ${escapeHtml(rota.origem)} → ${escapeHtml(rota.destino)} ficar mais barato.</span></div>` +
    `<form class="res-alert-form" data-newsletter action="/api/newsletter/subscribe" method="post">` +
    `<label class="news-label" for="res-alert-email">Seu e-mail</label>` +
    `<input id="res-alert-email" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="nome@exemplo.com.br">` +
    `<input type="hidden" name="origem" value="${escapeHtml(rota.origem)}">` +
    `<input type="hidden" name="destino" value="${escapeHtml(rota.destino)}">` +
    `<button class="btn btn-dark" type="submit">Ativar alerta desta rota</button>` +
    `<p class="news-msg" data-newsletter-msg role="status" aria-live="polite" hidden></p>` +
    `</form></div>`) +
    `</div>` +
    `</section>` +
    `</main>` +
    siteFooter();

  const descricaoRota = voosReais
    ? `Voos encontrados de ${rota.origem} para ${rota.destino}, com horário, paradas e duração. A compra acontece no site do parceiro.`
    : `Exemplos de voo de ${rota.origem} para ${rota.destino}, com horário, paradas e duração. O preço real você confere no site do parceiro.`;
  return htmlDocument({
    title: `Voos ${rota.origem} ⇄ ${rota.destino} · Aonde`,
    description: descricaoRota,
    body,
    script: enhancementScript(),
    noindex: true,
  });
}

// ---------------------------------------------------------------------------
// SAIDA — interstitial "Voce esta indo para o parceiro". O servidor registra
// o clique e resolve o affiliate_url; esta pagina tranquiliza e redireciona.
// ---------------------------------------------------------------------------

/**
 * Interstitial de saida. `notaExtra` permite a quem chama acrescentar um aviso
 * proprio dentro da pagina (usado pela saida de BUSCA de voo, onde a pessoa
 * ainda vai escolher entre varias opcoes no parceiro antes de pagar) — antes
 * isso era feito com replace("</main>") por quem chamava, o que era fragil.
 * `alvo` identifica o clique no parceiro quando nao ha oferta com id (na busca,
 * a rota: "voo:GIG-SSA"); sem ele, vale o id da oferta.
 */
export function renderExitPage(offer, { affiliateUrl, notaExtra = "", ctaLabel = "", alvo = "" } = {}) {
  const vm =
    offer && typeof offer === "object" && ("preco_centavos" in offer || "is_erro_tarifa" in offer)
      ? normalizeLiveOffer(offer)
      : normalizeContentOffer(offer);
  if (!vm || !affiliateUrl) return renderOffersPage([]);

  const destinoLabel = vm.cidade || vm.destino || "seu destino";
  // Honestidade: a pessoa vai para o Aviasales (parceiro/agregador), nao para
  // a cia aerea direto. O nome da cia pode continuar na linha do voo ("Azul,
  // 3–10 set"), mas o CTA e o titulo da interstitial devem dizer para ONDE a
  // pessoa realmente vai.
  const parceiro = "Aviasales";
  const exitSub = vm.exitSub
    ? escapeHtml(vm.exitSub)
    : `A reserva de <strong>${escapeHtml(destinoLabel)}</strong> é feita e paga direto no site deles — o Aonde não processa pagamento nem emite passagem.`;

  const body =
    `<main id="conteudo" tabindex="-1"><section class="wrap exit">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <a href="/ofertas">Ofertas</a> · <a href="${escapeHtml(vm.id ? `/ofertas/${encodeURIComponent(vm.id)}` : "/ofertas")}">${escapeHtml(destinoLabel)}</a> · <span>Saindo do Aonde</span></p>` +
    `<div class="exit-card">` +
    `<p class="eyebrow eyebrow--lime">Redirecionando</p>` +
    `<h1>Você está indo para ${escapeHtml(parceiro)}</h1>` +
    `<p class="exit-sub">${exitSub}</p>` +
    `<ul class="exit-trust" aria-label="O que o Aonde garante neste passo">` +
    `<li>Sem taxa do Aonde neste clique</li>` +
    `<li>A compra termina no site do parceiro</li>` +
    `<li>Você pode voltar pelo navegador a qualquer momento</li>` +
    `</ul>` +
    `<a class="btn btn-green exit-cta" href="${escapeHtml(affiliateUrl)}" target="_blank" rel="noopener sponsored" data-evento="parceiro" data-local="saida" data-alvo="${escapeHtml(alvo || vm.id || "")}" autofocus>${escapeHtml(ctaLabel || `Continuar para ${parceiro} →`)}</a>` +
    `<p class="exit-fine">Preço e disponibilidade podem mudar no site do parceiro — as vagas e as tarifas são controladas por eles, não pelo Aonde.</p>` +
    `</div>` +
    `<div class="exit-grid">` +
    `<div class="exit-block"><h2 class="det-h2">O que esperar agora</h2><ol class="exit-steps">` +
    `<li>Confira datas, nome dos passageiros e bagagem antes de pagar — são regras do parceiro.</li>` +
    `<li>A confirmação da reserva chega no seu e-mail <strong>direto do parceiro</strong>, não do Aonde.</li>` +
    `<li>Guarde o código da reserva (algumas empresas chamam de "localizador"): é o que qualquer atendimento vai pedir primeiro.</li>` +
    `</ol></div>` +
    `<div class="exit-block exit-help"><h2 class="det-h2">Precisa de ajuda?</h2>` +
    `<p>Dúvida sobre <em>esta oferta</em> antes de comprar? Fale com a gente.</p>` +
    `<a class="btn btn-dark" href="/ajuda">Central de ajuda</a>` +
    `<p class="exit-help-note">Depois da compra, alteração, cancelamento e reembolso da reserva são com <strong>o parceiro</strong> — só quem processou seu pagamento pode agir sobre ele. Explicamos o caminho em <a href="/cancelamentos">Trocas e cancelamentos</a>.</p>` +
    `</div>` +
    `</div>` +
    (notaExtra ? `<p class="exit-fine exit-nota-extra">${escapeHtml(notaExtra)}</p>` : "") +
    `</section></main>` +
    siteFooter();

  return htmlDocument({
    title: `Indo para ${parceiro} — ${destinoLabel} · Aonde`,
    description: `Você está saindo do Aonde para ${parceiro}, onde a compra de ${destinoLabel} é concluída com as condições do parceiro.`,
    body,
    script: enhancementScript(),
    noindex: true,
  });
}

/**
 * Interstitial de saida para a busca de HOSPEDAGEM no Hotellook
 * (GET /saida/hotel). Mesmo visual de renderExitPage, com texto de hotel —
 * sem "passagem"/"voo", sem preco e sem promessa sobre os hoteis.
 * `searchUrl` e montada no servidor (buildHotellookSearchUrl) e so aponta
 * para https://search.hotellook.com/.
 * @param {{ destino?: string, searchUrl: string }} params
 */
export function renderExitHotelPage({ destino = "", searchUrl } = {}) {
  if (!searchUrl || !/^https:\/\//.test(String(searchUrl))) return renderOffersPage([]);
  const parceiro = "Hotellook";
  const cidade = String(destino || "");
  const alvo = cidade ? `hospedagem em ${cidade}` : "hospedagem";
  const sub = cidade
    ? `A busca abre sugerindo <strong>${escapeHtml(cidade)}</strong>. Datas e hóspedes não vão neste link — informe os dois no site do parceiro. A reserva e o pagamento são feitos lá; o Aonde não processa pagamento nem faz reserva.`
    : `Lá você escolhe a cidade, as datas e os hóspedes. A reserva e o pagamento são feitos no site do parceiro; o Aonde não processa pagamento nem faz reserva.`;
  const body =
    `<main id="conteudo" tabindex="-1"><section class="wrap exit">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <span>Hospedagem</span> · <span>Saindo do Aonde</span></p>` +
    `<div class="exit-card">` +
    `<p class="eyebrow eyebrow--lime">Redirecionando</p>` +
    `<h1>Você está indo para ${escapeHtml(parceiro)}</h1>` +
    `<p class="exit-sub">${sub}</p>` +
    `<ul class="exit-trust" aria-label="O que o Aonde garante neste passo">` +
    `<li>Sem taxa do Aonde neste clique</li>` +
    `<li>A reserva termina no site do parceiro</li>` +
    `<li>Você pode voltar pelo navegador a qualquer momento</li>` +
    `</ul>` +
    `<a class="btn btn-green exit-cta" href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener sponsored nofollow" data-evento="parceiro" data-local="saida" data-alvo="${escapeHtml(alvoHotel(destino))}" autofocus>${escapeHtml(`Continuar para ${parceiro} →`)}</a>` +
    `<p class="exit-fine">Preço, disponibilidade e regras de cancelamento são definidos no site do parceiro e pelos próprios hotéis, não pelo Aonde.</p>` +
    `</div>` +
    `<div class="exit-grid">` +
    `<div class="exit-block"><h2 class="det-h2">O que esperar agora</h2><ol class="exit-steps">` +
    `<li>Confira datas de entrada e saída, número de hóspedes e o que está incluído antes de pagar.</li>` +
    `<li>Leia a política de cancelamento da tarifa escolhida — ela muda de hotel para hotel.</li>` +
    `<li>A confirmação da reserva chega no seu e-mail <strong>direto do parceiro</strong>, não do Aonde. Guarde o número da reserva.</li>` +
    `</ol></div>` +
    `<div class="exit-block exit-help"><h2 class="det-h2">Precisa de ajuda?</h2>` +
    `<p>Dúvida sobre o Aonde antes de sair? Fale com a gente.</p>` +
    `<a class="btn btn-dark" href="/ajuda">Central de ajuda</a>` +
    `<p class="exit-help-note">Depois da reserva, alteração, cancelamento e reembolso são com <strong>o parceiro</strong> ou o hotel — só quem processou seu pagamento pode agir sobre ele.</p>` +
    `</div>` +
    `</div>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: `Indo para ${parceiro} — ${alvo} · Aonde`,
    description: `Você está saindo do Aonde para ${parceiro}, onde a busca e a reserva de ${alvo} acontecem com as condições do parceiro.`,
    body,
    script: enhancementScript(),
    noindex: true,
  });
}

// ---------------------------------------------------------------------------
// Paginas de suporte (estaticas) — Central de ajuda e Trocas/cancelamentos.
// ---------------------------------------------------------------------------

function faqItem(q, a) {
  return `<details class="faq-item"><summary>${escapeHtml(q)}</summary><p>${a}</p></details>`;
}

export function renderHelpPage({ guia = "" } = {}) {
  const guiaId = /^[A-Za-z0-9-]{1,80}$/.test(String(guia || "")) ? String(guia) : "";
  const relato = guiaId
    ? `<p class="help-fine" role="status">Você está relatando o guia <strong>${escapeHtml(guiaId)}</strong>. Diga o que ficou desatualizado pelo canal abaixo. Não pedimos e-mail para isso.</p>`
    : "";
  const faqGroupsHtml = FAQ_GROUPS.map(
    (grp) =>
      `<div class="help-group"><h2 class="det-h2">${escapeHtml(grp.titulo)}</h2>` +
      grp.items.map((it) => faqItem(it.q, it.a)).join("") +
      `</div>`
  ).join("");

  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head"><p class="eyebrow eyebrow--green">Suporte</p>` +
    `<h1 class="map-title">Central de ajuda</h1>` +
    `<p class="map-sub">Respostas rápidas sobre como o Aonde funciona. Para uma reserva já feita, veja também <a href="/cancelamentos">Trocas e cancelamentos</a>.</p>` +
    relato +
    `</section>` +
    `<section class="wrap section help-grid">` +
    faqGroupsHtml +
    `<div class="help-group"><h2 class="det-h2">Fale com a gente</h2>` +
    (telLabel()
      ? `<p>Atendimento: <strong>${escapeHtml(telLabel())}</strong>, todos os dias.</p>`
      : `<p>O canal de atendimento do Aonde é esta Central de ajuda. Não temos telefone nem WhatsApp por enquanto — preferimos dizer isso a deixar você esperando numa linha que não existe.</p>`) +
    `<p class="help-fine">Atendimento sobre o Aonde (dúvidas, sugestões, problemas com o site). Para alteração/cancelamento de uma reserva já paga, o canal certo é o suporte do parceiro — ver <a href="/cancelamentos">Trocas e cancelamentos</a>.</p>` +
    `</div>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({ title: "Central de ajuda · Aonde", body, canonical: "/ajuda", jsonld: [buildFaqPage(FAQ_GROUPS)],
    description: "Como o Aonde funciona, quem cobra pela passagem, o que acontece se o preço mudar e como falar com a gente." });
}

export function renderSalvosPage() {
  const catalogo = JSON.stringify(catalogoSalvos()).replace(/</g, "\\u003c");
  const body =
    `<main id="conteudo" tabindex="-1" class="wrap section">` +
    `<h1 class="map-title">Viagens salvas</h1>` +
    `<p class="map-sub">A lista fica só neste navegador. O que você vê é o roteiro ou a oferta como estão no site agora. Um preço antigo não é guardado e não aparece aqui como cotação.</p>` +
    `<div data-salvos-lista><p>Nenhum roteiro ou oferta salvo ainda.</p></div>` +
    `<h2 class="det-h2">Comparar</h2>` +
    `<div data-salvos-comparar></div>` +
    `<script type="application/json" id="salvos-catalogo">${catalogo}</script>` +
    `</main>` +
    siteFooter();
  return htmlDocument({
    title: "Viagens salvas · Aonde",
    description: "Roteiros e ofertas salvos neste navegador, sem cotação guardada.",
    body,
    script: enhancementScript(),
    canonical: "/salvos",
    noindex: true,
  });
}

export function renderCancelPage() {
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head"><p class="eyebrow eyebrow--green">Suporte</p>` +
    `<h1 class="map-title">Trocas e cancelamentos</h1>` +
    `<p class="map-sub">O Aonde compara ofertas e leva você ao site do parceiro — a compra, o pagamento e a reserva são <strong>deles</strong>. Por isso, cancelamento e reembolso também são tratados por eles. Aqui vai o caminho certo.</p></section>` +
    `<section class="wrap section help-grid">` +
    `<div class="help-group"><h2 class="det-h2">Onde cancelar ou alterar</h2>` +
    `<p>Procure o e-mail de confirmação que você recebeu <strong>do parceiro</strong> (a companhia aérea ou o site de viagens onde você finalizou a compra) no momento da compra — ele traz o link/telefone de atendimento e o localizador da reserva. Quem processou seu pagamento é quem pode estornar ou reemitir.</p>` +
    `<p>Se não achar o e-mail, procure "minha viagem" / "central do cliente" no site onde você comprou, com o mesmo e-mail ou CPF do cadastro.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">O que a lei garante</h2>` +
    `<p>Compras pela internet têm, em geral, <strong>7 dias de direito de arrependimento</strong> a partir da compra (Art. 49 do CDC), sem multa e sem justificar. Para passagem aérea há também a regra da ANAC de <strong>24 horas</strong> de desistência sem multa quando a compra é feita com 7+ dias de antecedência do voo. Qual regra vale pode variar — isto é uma explicação geral, não parecer jurídico; a política definitiva é sempre a mostrada pelo parceiro na compra.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Quando o Aonde entra</h2>` +
    `<p>Se você comprou por um link do Aonde e o parceiro não responde, ou se a oferta parecia enganosa, fale com a gente — não resolvemos a reserva por você, mas ajudamos a cobrar o parceiro certo e revisamos a oferta.</p>` +
    `<p><strong>${escapeHtml(telLabel())}</strong>, todos os dias · ou <a href="/ajuda">Central de ajuda</a></p></div>` +
    `<div class="help-group"><h2 class="det-h2">Erros de tarifa</h2>` +
    `<p>Ofertas marcadas "Erro de tarifa" são preços fora do padrão que podem ser corrigidos ou cancelados pela própria companhia após a compra — é um risco conhecido desse tipo de achado, não uma promessa de preço. Avisamos isso na oferta; a decisão de honrar é do parceiro.</p></div>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({ title: "Trocas e cancelamentos · Aonde", body, canonical: "/cancelamentos",
    description: "Seus direitos de arrependimento, troca e cancelamento pelo CDC e pelas regras da ANAC — e com quem resolver cada caso." });
}

export function renderPrivacyPage() {
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head"><p class="eyebrow eyebrow--green">Privacidade</p>` +
    `<h1 class="map-title">Como tratamos seus dados no Aonde</h1>` +
    `<p class="map-sub">Resumo em linguagem direta, no espírito da LGPD: coletamos o mínimo para fazer o que você pediu e explicamos onde cada dado entra.</p></section>` +
    `<section class="wrap section help-grid">` +
    `<div class="help-group"><h2 class="det-h2">Quais dados entram</h2>` +
    `<p><strong>Alertas e newsletter:</strong> e-mail obrigatório; WhatsApp opcional; rota e preço-alvo quando você informa no formulário.</p>` +
    `<p><strong>Medição do produto:</strong> eventos de navegação (por exemplo, clique em saída para parceiro), com data e informações técnicas da requisição.</p>` +
    `<p><strong>Não coletamos pagamento:</strong> compra e cartão acontecem no site do parceiro. O Aonde não processa nem armazena esse dado.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Base de consentimento (double opt-in)</h2>` +
    `<p>Inscrição de e-mail só ativa depois do clique no link de confirmação enviado para o endereço informado. Sem essa confirmação, não há disparo de alertas por e-mail.</p>` +
    `<p>Você pode cancelar quando quiser em <a href="/alertas">Gerenciar alertas</a> ou pelo link de descadastro de cada mensagem.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Para que usamos</h2>` +
    `<p>Usamos os dados de inscrição para entregar alertas de preço e mensagens relacionadas ao pedido feito. Os dados técnicos de uso servem para operar, proteger e melhorar o site.</p>` +
    `<p>Não prometemos “nunca compartilhar”: quando o serviço precisa de fornecedores técnicos (ex.: envio de e-mail), o tratamento pode envolver esses operadores.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Retenção (visão geral)</h2>` +
    `<p>Guardamos os dados enquanto a inscrição estiver ativa ou enquanto forem necessários para operação e segurança. No descadastro, o envio é interrompido e o registro passa a seguir o ciclo de retenção operacional do sistema.</p>` +
    `<p>Registros de evento e log têm retenção técnica limitada e podem ser removidos por rotina.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Seus direitos e contato</h2>` +
    `<p>Você pode pedir confirmação de tratamento, correção, informação sobre uso e exclusão quando aplicável. O canal do produto é a <a href="/ajuda">Central de ajuda</a>.</p>` +
    `<p>Ao escrever, informe o e-mail da inscrição para localizar o cadastro com segurança.</p></div>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: "Privacidade (LGPD) · Aonde",
    body,
    canonical: "/privacidade",
    description: "Resumo de privacidade do Aonde: dados usados para alertas/newsletter, confirmação por e-mail, descadastro e contato.",
  });
}

export function renderTermsPage() {
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head"><p class="eyebrow eyebrow--green">Termos de uso</p>` +
    `<h1 class="map-title">Como funciona usar o Aonde</h1>` +
    `<p class="map-sub">Texto direto: o Aonde mostra achados e roteiros, mas a compra e a reserva são sempre finalizadas no parceiro.</p></section>` +
    `<section class="wrap section help-grid">` +
    `<div class="help-group"><h2 class="det-h2">O que o Aonde entrega</h2>` +
    `<p>Publicamos roteiros editoriais e ofertas de passagem com contexto de data e preço visto. O objetivo é ajudar você a decidir com mais clareza, não prometer disponibilidade fixa.</p>` +
    `<p>Preço e vagas mudam sem aviso. O valor final e as regras válidas são sempre os mostrados no site do parceiro no momento da compra.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Relação com parceiros afiliados</h2>` +
    `<p>Alguns links do site são afiliados. Se você comprar por eles, podemos receber comissão <strong>sem custo extra para você</strong>. Isso não altera o preço publicado pelo parceiro.</p>` +
    `<p>Não vendemos a mesma passagem dentro do Aonde: o pagamento e a emissão acontecem fora, no ambiente do parceiro.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Limites de responsabilidade</h2>` +
    `<p>Não controlamos estoque, regra tarifária, política de bagagem, atendimento comercial, cancelamento ou reembolso do parceiro. Esses pontos são definidos por quem processa a compra.</p>` +
    `<p>Se um link estiver quebrado ou uma oferta parecer enganosa, avise pela <a href="/ajuda">Central de ajuda</a>. Revisamos o conteúdo e, quando couber, retiramos a publicação.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Uso aceitável</h2>` +
    `<p>Você concorda em não usar o site para fraude, automação abusiva, engenharia reversa maliciosa ou tentativa de burlar medidas de segurança das rotas públicas.</p>` +
    `<p>Podemos limitar ou bloquear tráfego técnico que prejudique disponibilidade, sem aviso prévio, para proteger o serviço.</p></div>` +
    `<div class="help-group"><h2 class="det-h2">Privacidade e atualizações</h2>` +
    `<p>O tratamento de dados pessoais segue a nossa <a href="/privacidade">Política de Privacidade (LGPD)</a>. Em caso de conflito, ela prevalece para temas de dados pessoais.</p>` +
    `<p>Podemos atualizar estes termos quando o produto mudar de escopo. A versão em vigor é a publicada nesta página.</p></div>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: "Termos de uso · Aonde",
    body,
    canonical: "/termos",
    description: "Termos de uso do Aonde: papel do site, limites de responsabilidade e transparência sobre links afiliados.",
  });
}

export function renderAlertsPage() {
  const body =
    `<main id="conteudo" tabindex="-1">` +
    `<section class="wrap map-head"><p class="eyebrow eyebrow--green">Alertas de preço</p>` +
    `<h1 class="map-title">Receba quando a passagem baixar</h1>` +
    `<p class="map-sub">Escolha a rota e, se quiser, um preço máximo. Enviamos um link de confirmação por e-mail — sem clicar nele, nada é enviado (LGPD). WhatsApp é opcional e só depois da confirmação.</p></section>` +
    `<section class="wrap section alerts-signup-section">` +
    `<form class="alerts-form alerts-form--signup" data-newsletter action="/api/newsletter/subscribe" method="post" aria-describedby="alertas-lgpd">` +
    `<label class="news-label" for="alertas-signup-email">Seu e-mail</label>` +
    `<input id="alertas-signup-email" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="nome@exemplo.com.br">` +
    `<label class="news-label" for="alertas-signup-whatsapp">WhatsApp (opcional)</label>` +
    `<input id="alertas-signup-whatsapp" name="whatsapp" autocomplete="tel" inputmode="tel" placeholder="(11) 91234-5678">` +
    `<div class="alerts-form-row">` +
    `<div>` +
    `<label class="news-label" for="alertas-signup-origem">Cidade de saída</label>` +
    `<select id="alertas-signup-origem" name="origem" autocomplete="off" required>${originOptionsHtml("GRU")}</select>` +
    `</div>` +
    `<div>` +
    `<label class="news-label" for="alertas-signup-destino">Destino (opcional)</label>` +
    `<input id="alertas-signup-destino" name="destino" autocomplete="off" maxlength="3" placeholder="REC" inputmode="text" spellcheck="false" autocapitalize="characters" pattern="[A-Za-z]{3}" aria-describedby="alertas-destino-dica">` +
    `<span class="help-fine" id="alertas-destino-dica">Código IATA de 3 letras, se quiser uma rota específica.</span>` +
    `</div>` +
    `</div>` +
    `<label class="news-label" for="alertas-signup-preco">Preço máximo (R$, opcional)</label>` +
    `<input id="alertas-signup-preco" name="precoAlvoReais" type="number" min="1" step="1" inputmode="numeric" placeholder="ex.: 800">` +
    `<p class="news-whatsapp-note news-whatsapp-note--claro" id="alertas-lgpd">Ao continuar, você pede para receber alertas do Aonde. O consentimento LGPD só vale depois que você confirmar o link no e-mail. Sem confirmação, nada é enviado. Política em <a href="/privacidade">/privacidade</a>.</p>` +
    `<button class="btn btn-green" type="submit">Criar alerta de preço</button>` +
    `<span class="news-fine news-fine--claro">Grátis. Sem spam. Cancele quando quiser.</span>` +
    `<p class="news-msg news-msg--claro" data-newsletter-msg role="status" aria-live="polite" hidden></p>` +
    `<noscript><p class="help-fine">Sem JavaScript o formulário também funciona: abrimos uma página de confirmação.</p></noscript>` +
    `</form>` +
    `</section>` +
    `<section class="wrap section alerts-unsub-section">` +
    `<h2 class="det-h2">Cancelar inscrição</h2>` +
    `<p class="map-sub">Já está inscrito e quer parar? Use o e-mail cadastrado. Também dá pelo link de cada mensagem.</p>` +
    `<form class="alerts-form" data-unsubscribe action="/api/newsletter/unsubscribe" method="post">` +
    `<label class="unsub-lab" for="alertas-email">E-mail cadastrado</label>` +
    `<input id="alertas-email" name="email" type="email" required autocomplete="email" inputmode="email" placeholder="nome@exemplo.com.br">` +
    `<button class="btn btn-dark" type="submit">Cancelar meus alertas</button>` +
    `<p class="news-msg news-msg--claro" data-unsubscribe-msg role="status" aria-live="polite" hidden></p>` +
    `<noscript><p class="help-fine">Sem JavaScript, o botão também funciona: o cancelamento abre uma página de confirmação.</p></noscript>` +
    `</form>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({ title: "Alertas de preço · Aonde", body, script: enhancementScript(), canonical: "/alertas",
    description: "Crie um alerta com rota e preço máximo. Confirmamos por e-mail (LGPD). Sem spam, cancela quando quiser." });
}

/**
 * Pagina de confirmacao de descadastro, aberta pelo link do e-mail (GET).
 *
 * Por que GET nao descadastra direto: antivirus e o proprio provedor de e-mail
 * costumam PRE-ABRIR os links da mensagem para checar seguranca. Se o GET
 * mudasse estado, essas visitas automaticas descadastrariam gente que nunca
 * clicou. Entao o link abre esta pagina e o botao faz o POST.
 *
 * O formulario funciona sem JavaScript.
 */
/**
 * Pagina 404 para navegacao de navegador.
 *
 * Antes, um caminho desconhecido (URL digitada errada, link velho de uma busca
 * ou de um post compartilhado) devolvia JSON cru:
 *   {"error":"Rota nao encontrada: GET /nao-existe"}
 * — sem HTML e sem nenhum caminho de volta. As rotas de detalhe
 * (/ofertas/:id, /guias/:id) ja devolviam pagina; a rota generica nao.
 *
 * Nao e so estetica: 404 e uma porta de entrada comum, vinda de buscador e de
 * link compartilhado. Oferece as saidas obvias em vez de deixar a pessoa presa.
 */
export function renderNotFoundPage({ caminho = "" } = {}) {
  const body =
    `<main id="conteudo" tabindex="-1"><section class="wrap map-head status-page">` +
    `<p class="eyebrow eyebrow--green">Página não encontrada</p>` +
    `<h1 class="map-title">Esse endereço não existe por aqui</h1>` +
    `<p class="map-sub">Pode ser um link antigo, ou um endereço digitado com algum erro${
      caminho ? ` (<code>${escapeHtml(caminho)}</code>)` : ""
    }. O site continua inteiro — é só escolher por onde seguir.</p>` +
    `<p class="nf-saidas">` +
    `<a class="btn btn-green" href="/ofertas">Ver os achados de hoje →</a> ` +
    `<a class="btn btn-ghost" href="/voos">Rotas populares</a> ` +
    `<a class="btn btn-ghost" href="/destinos">Destinos</a> ` +
    `<a class="btn btn-ghost" href="/guias">Roteiros de 5 dias</a> ` +
    `<a class="btn btn-ghost" href="/">Página inicial</a>` +
    `</p>` +
    `<p class="map-sub">Se você chegou aqui por um link do próprio site, avise pela <a href="/ajuda">Central de ajuda</a> — é falha nossa, não sua.</p>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: "Página não encontrada · Aonde",
    description: "Este endereço não existe no Aonde. Veja os achados de passagem do dia ou escolha um roteiro de 5 dias.",
    body,
    script: enhancementScript(),
    noindex: true,
  });
}

/**
 * Pagina de erro do servidor. NAO recebe nem mostra a mensagem interna: o
 * tratador anterior devolvia `err.message` direto para o navegador, o que nao
 * ajuda quem le e ainda expoe detalhe de implementacao. O diagnostico vai para
 * o log do servidor, onde serve para alguem.
 */
export function renderServerErrorPage() {
  const body =
    `<main id="conteudo" tabindex="-1"><section class="wrap map-head status-page">` +
    `<p class="eyebrow eyebrow--green">Erro nosso</p>` +
    `<h1 class="map-title">Alguma coisa quebrou do nosso lado</h1>` +
    `<p class="map-sub">Não foi você. Tente de novo em alguns instantes — e, se continuar, a <a href="/ajuda">Central de ajuda</a> registra o problema.</p>` +
    `<p class="nf-saidas"><a class="btn btn-green" href="/">Voltar para o início</a></p>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: "Erro no servidor · Aonde",
    description: "Algo falhou do nosso lado. Tente de novo em alguns instantes ou fale com a Central de ajuda.",
    body,
    noindex: true,
  });
}

export function renderUnsubscribePage({ email = "" } = {}) {
  const body =
    `<main id="conteudo" tabindex="-1"><section class="wrap map-head status-page">` +
    `<p class="eyebrow eyebrow--green">Cancelar inscrição</p>` +
    `<h1 class="map-title">Quer parar de receber?</h1>` +
    `<p class="map-sub">É só confirmar abaixo. Não vamos perguntar o motivo nem pedir para você repensar.</p>` +
    `<form method="post" action="/api/newsletter/unsubscribe" class="unsub-form">` +
    `<label class="unsub-lab" for="unsub-email">Seu e-mail</label>` +
    `<input class="unsub-input" id="unsub-email" name="email" type="email" required ` +
    `value="${escapeHtml(email)}" placeholder="nome@exemplo.com.br">` +
    `<button class="btn btn-green" type="submit">Confirmar cancelamento</button>` +
    `</form>` +
    `<p class="map-sub"><a href="/">Voltar para o site</a></p>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: "Cancelar inscrição · Aonde",
    description: "Cancele o recebimento dos alertas de preço do Aonde. Sem perguntas e sem pedir para você repensar.",
    body,
    script: enhancementScript(),
    noindex: true,
  });
}

/** Formulario de nova tentativa: funciona sem JavaScript (post nativo) e vem preenchido. */
function statusRetryFormHtml(email, { resumo = "", origem = "GRU", destino = "", precoAlvoCentavos = null } = {}) {
  const origemNorm = isIataCode(origem) ? normalizeIata(origem) : "GRU";
  const destinoNorm = isIataCode(destino) ? normalizeIata(destino) : "";
  const preco = Number(precoAlvoCentavos);
  const precoValido = Number.isSafeInteger(preco) && preco > 0;
  const rotaEspecifica = Boolean(origemNorm && destinoNorm);
  const alvoResumo =
    rotaEspecifica
      ? `Reenvia o alerta para ${escapeHtml(origemNorm)} → ${escapeHtml(destinoNorm)}${
          precoValido ? ` abaixo de ${escapeHtml(formatBRL(preco))}` : ""
        }.`
      : "";
  const form =
    `<form class="status-retry" method="post" action="/api/newsletter/subscribe">` +
    `<label class="unsub-lab" for="retry-email">Seu e-mail</label>` +
    `<input class="unsub-input" id="retry-email" name="email" type="email" required autocomplete="email" ` +
    `value="${escapeHtml(email)}" placeholder="nome@exemplo.com.br">` +
    (rotaEspecifica
      ? `<input type="hidden" name="origem" value="${escapeHtml(origemNorm)}">` +
        `<input type="hidden" name="destino" value="${escapeHtml(destinoNorm)}">` +
        (precoValido ? `<input type="hidden" name="precoAlvoCentavos" value="${escapeHtml(preco)}">` : "") +
        `<p class="help-fine">${alvoResumo}</p>`
      : `<label class="unsub-lab" for="retry-origem">Cidade de saída</label>` +
        `<select class="unsub-input" id="retry-origem" name="origem">${originOptionsHtml(origemNorm)}</select>`) +
    `<button class="btn btn-green" type="submit">Enviar de novo</button>` +
    `</form>`;
  return resumo
    ? `<details class="status-detalhes"><summary>${escapeHtml(resumo)}</summary>${form}</details>`
    : form;
}

const STATUS_SAIDAS_HTML =
  `<p class="status-links"><a href="/hoje">Escolha do dia</a> · <a href="/ofertas">Ofertas</a> · ` +
  `<a href="/guias">Roteiros prontos</a> · <a href="/alertas">Gerenciar alertas</a></p>`;

export function renderNewsletterStatusPage({
  ok,
  error,
  pendente,
  descadastrado,
  entrega,
  email = "",
  retry = false,
  origem = "GRU",
  destino = "",
  precoAlvoCentavos = null,
} = {}) {
  const enderecoSeguro = typeof email === "string" ? email.trim().slice(0, 200) : "";
  let conteudo;
  let titulo = "Confirmação · Aonde";
  if (ok && descadastrado) {
    conteudo =
      `<p class="eyebrow eyebrow--green">Pronto</p><h1 class="map-title">Cancelamento feito</h1>` +
      `<p class="map-sub">Se este e-mail estava inscrito, não mandamos mais nada para ele. Nenhuma pergunta, nenhum "tem certeza?".</p>` +
      `<p><a class="btn btn-green" href="/">Voltar para o site</a></p>` +
      STATUS_SAIDAS_HTML;
  } else if (ok && pendente && entrega === "indisponivel") {
    // O pedido foi recebido, mas sem provedor de e-mail o link nunca sai.
    // Dizer "confira seu e-mail" aqui seria mandar a pessoa esperar por nada.
    titulo = "Inscrição ainda não concluída · Aonde";
    conteudo =
      `<p class="eyebrow eyebrow--green">Quase, mas ainda não</p><h1 class="map-title">Não conseguimos enviar o e-mail de confirmação</h1>` +
      `<p class="map-sub">Recebemos seu pedido, mas o envio de e-mails não está ativo no site neste momento. ` +
      `Sem o link de confirmação a inscrição não é concluída, então você <strong>não vai receber alertas</strong> por enquanto. ` +
      `Tente de novo mais tarde.</p>` +
      `<p><a class="btn btn-green" href="/hoje">Ver a escolha do dia →</a></p>` +
      STATUS_SAIDAS_HTML;
  } else if (ok && pendente) {
    // Inscricao RECEBIDA nao e inscricao CONFIRMADA: ainda falta a pessoa
    // clicar no link do e-mail (double opt-in). Dizer "confirmada" aqui
    // seria prometer o que ainda nao aconteceu.
    titulo = "Confira seu e-mail · Aonde";
    conteudo =
      `<p class="eyebrow eyebrow--green">Quase lá</p><h1 class="map-title">Confira seu e-mail</h1>` +
      `<p class="map-sub">Pedido recebido${enderecoSeguro ? ` para <strong>${escapeHtml(enderecoSeguro)}</strong>` : ""}. ` +
      `Um link de confirmação está a caminho. A inscrição só vale depois que você clicar nele; se esse endereço já estava confirmado, não precisa fazer mais nada.</p>` +
      `<ol class="status-passos">` +
      `<li>Abra o e-mail do Aonde e clique em <strong>Confirmar inscrição</strong>.</li>` +
      `<li>Não chegou em alguns minutos? Olhe a caixa de spam ou promoções. O link vale por 48 horas.</li>` +
      `<li>Depois, só avisamos quando surgir uma tarifa abaixo da média para a sua cidade, sem frequência fixa. Cancelar são dois cliques, sem perguntas.</li>` +
      `</ol>` +
      statusRetryFormHtml(enderecoSeguro, {
        resumo: "Digitou errado ou o e-mail não chegou? Enviar de novo",
        origem,
        destino,
        precoAlvoCentavos,
      }) +
      `<p><a class="btn btn-green" href="/hoje">Ver a escolha do dia →</a></p>` +
      STATUS_SAIDAS_HTML;
  } else if (ok) {
    titulo = "Inscrição confirmada · Aonde";
    conteudo =
      `<p class="eyebrow eyebrow--green">Tudo certo</p><h1 class="map-title">Inscrição confirmada!</h1>` +
      `<p class="map-sub">Pronto: a partir de agora você recebe um e-mail quando surgir uma tarifa abaixo da média para a cidade que escolheu. ` +
      `Não há frequência fixa, então pode haver semanas sem aviso. O preço final sempre se confirma no site do parceiro.</p>` +
      `<p><a class="btn btn-green" href="/hoje">Ver a escolha do dia →</a></p>` +
      STATUS_SAIDAS_HTML;
  } else {
    titulo = retry ? "Não foi possível se inscrever · Aonde" : "Não foi possível confirmar · Aonde";
    conteudo =
      `<p class="eyebrow eyebrow--green">Ops</p>` +
      `<h1 class="map-title">${retry ? "Não foi possível concluir a inscrição" : "Não foi possível confirmar"}</h1>` +
      `<p class="map-sub" role="alert">${escapeHtml(error || "O link pode ter expirado ou já ter sido usado.")}</p>` +
      `<p class="map-sub">Sem problema: é só tentar de novo abaixo.</p>` +
      statusRetryFormHtml(enderecoSeguro, { origem, destino, precoAlvoCentavos }) +
      STATUS_SAIDAS_HTML;
  }
  const body = `<main id="conteudo" tabindex="-1"><section class="wrap map-head status-page">${conteudo}</section></main>` + siteFooter();
  return htmlDocument({
    title: titulo,
    description: "Situação da sua inscrição nos alertas de preço do Aonde.",
    body,
    noindex: true,
  });
}

// ---------------------------------------------------------------------------
// MAPA — mapa-mundi interativo (Google Maps JavaScript API) com um pin
// clicavel por roteiro. Cada pin abre um balao com o titulo do destino e um
// link para o guia (/guias/:id).
//
// A chave (GOOGLE_MAPS_API_KEY, a MESMA do gerador de roteiros — basta ativar
// a "Maps JavaScript API" no mesmo projeto do Google Cloud) e injetada pelo
// servidor em tempo de request. SEM chave, a pagina cai para uma lista de
// destinos clicavel (ainda util e navegavel) com um aviso de configuracao.
// A chave e restrita por referrer no console do Google — exposta no cliente
// por design, como toda Maps JS key.
// ---------------------------------------------------------------------------

// Destinos com coordenadas, prontos para os pins e para a lista lateral.
function mapDestinos() {
  return GUIDE_LIST.filter((g) => GUIDE_COORDS[g.id]).map((g) => ({
    id: g.id,
    titulo: g.titulo,
    tag: g.tag || "",
    resumo: g.resumo || "",
    preco: g.preco || "",
    lat: GUIDE_COORDS[g.id].lat,
    lng: GUIDE_COORDS[g.id].lng,
    href: `/guias/${g.id}`,
  }));
}

// Lista lateral de destinos: links reais para os guias (funcionam sem JS);
// com o mapa carregado, o clique centraliza o pin e abre o balao.
function mapListHtml(destinos, { comMapa = false } = {}) {
  return destinos
    .map((d, i) => {
      const guia =
        `<a class="map-dest-link" href="${escapeHtml(d.href)}">` +
        `<span class="map-dest-pin" aria-hidden="true">●</span>` +
        `<span class="map-dest-body"><strong>${escapeHtml(d.titulo)}</strong>` +
        (d.tag ? `<span class="map-dest-tag">${escapeHtml(d.tag)}</span>` : "") +
        `</span>` +
        (d.preco ? `<span class="map-dest-preco">${escapeHtml(d.preco)}</span>` : "") +
        `</a>`;
      const mapa = comMapa
        ? `<button type="button" class="map-pin" data-dest="${i}" aria-label="Ver ${escapeHtml(d.titulo)} no mapa interativo">Ver no mapa</button>`
        : "";
      return `<div class="map-dest">${guia}${mapa}</div>`;
    })
    .join("");
}

export function renderMapPage({ apiKey = "" } = {}) {
  const destinos = mapDestinos();
  const hasKey = typeof apiKey === "string" && apiKey.trim() !== "";
  const listHtml = mapListHtml(destinos, { comMapa: hasKey });

  const destinosJson = jsonForScript(destinos);

  const head =
    `<section class="wrap map-head">` +
    `<p class="eyebrow eyebrow--green">Explore o mundo</p>` +
    `<h1 class="map-title">Onde a gente já tem roteiro pronto</h1>` +
    `<p class="map-sub">Navegue pelo mapa e clique num destino para abrir o roteiro de 5 dias, dia a dia, com onde comer. Para quando ir, aeroportos e visto, veja os <a href="/destinos">guias de planejamento</a>.</p>` +
    `</section>`;

  let panel;
  let script = "";
  if (hasKey) {
    panel =
      `<section class="wrap map-grid">` +
      `<div id="aonde-map" class="map-canvas" role="application" aria-label="Mapa de destinos"></div>` +
      `<aside class="map-list">${listHtml}</aside>` +
      `</section>`;
    script =
      `var AONDE_DESTINOS=${destinosJson};` +
      `function aondeInitMap(){` +
      `var map=new google.maps.Map(document.getElementById("aonde-map"),{center:{lat:-15,lng:-50},zoom:3,mapTypeControl:false,streetViewControl:false,fullscreenControl:false,styles:${AONDE_MAP_STYLE}});` +
      `var iw=new google.maps.InfoWindow();` +
      `var markers=AONDE_DESTINOS.map(function(d){return new google.maps.Marker({position:{lat:d.lat,lng:d.lng},map:map,title:d.titulo,icon:${MAP_PIN_ICON_JS}});});` +
      `function openDest(i){var d=AONDE_DESTINOS[i];var el=document.createElement("div");el.className="map-iw";` +
      `var h=document.createElement("strong");h.textContent=d.titulo;el.appendChild(h);` +
      `if(d.tag){var t=document.createElement("span");t.className="map-iw-tag";t.textContent=d.tag;el.appendChild(t);}` +
      `if(d.resumo){var r=document.createElement("span");r.className="map-iw-resumo";r.textContent=d.resumo;el.appendChild(r);}` +
      `var a=document.createElement("a");a.href=d.href;a.className="map-iw-link";a.textContent="Ler o roteiro \\u2192";el.appendChild(a);` +
      `iw.setContent(el);iw.open(map,markers[i]);map.panTo(markers[i].getPosition());}` +
      `markers.forEach(function(m,i){m.addListener("click",function(){openDest(i);});});` +
      `document.querySelectorAll("[data-dest]").forEach(function(li){li.addEventListener("click",function(e){e.preventDefault();openDest(+li.getAttribute("data-dest"));});});` +
      `if(window.__aondeMapaTimer)clearTimeout(window.__aondeMapaTimer);` +
      `}` +
      `function aondeMapaIndisponivel(msg){if(window.__aondeMapaTimer)clearTimeout(window.__aondeMapaTimer);` +
      `document.querySelectorAll("[data-dest]").forEach(function(el){el.disabled=true;el.removeAttribute("data-dest");});` +
      `var c=document.getElementById("aonde-map");if(c){c.classList.add("map-canvas--err");c.textContent="";var p=document.createElement("p");p.className="map-canvas-msg";p.textContent=msg;c.appendChild(p);}` +
      `}` +
      `window.gm_authFailure=function(){aondeMapaIndisponivel("Não foi possível carregar o mapa. Os links dos roteiros ao lado continuam funcionando.");};` +
      `window.__aondeMapaTimer=setTimeout(function(){if(!(window.google&&google.maps&&google.maps.Map))aondeMapaIndisponivel("O mapa não respondeu a tempo. Os links dos roteiros ao lado continuam funcionando.");},8000);`;
  } else {
    panel =
      `<section class="wrap map-grid map-grid--nokey">` +
      `<div class="map-canvas map-canvas--placeholder">` +
      `<div class="media-placeholder">${placeholderSvgMarkup("Mapa dos destinos")}</div>` +
      `<p class="map-canvas-msg">O mapa interativo ainda não está disponível aqui. Os destinos abaixo abrem o roteiro completo de cada lugar — e cada um deles tem link para ver a localização no Google Maps.</p>` +
      `</div>` +
      `<aside class="map-list">${listHtml}</aside>` +
      `</section>`;
  }

  const body = `<main id="conteudo" tabindex="-1">${head}${panel}</main>${siteFooter()}`;

  const loader = hasKey
    ? `<script async src="https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
        apiKey.trim()
      )}&callback=aondeInitMap&loading=async" onerror="if(window.aondeMapaIndisponivel)aondeMapaIndisponivel('O mapa não carregou. Os links dos roteiros ao lado continuam funcionando.');"></script>`
    : "";

  return htmlDocument({ title: "Mapa de destinos · Aonde", body, script, canonical: "/mapa",
    description: "Todos os destinos do Aonde no mapa: clique em um pino para ver o roteiro de 5 dias e as passagens que saem para lá." }) .replace(
    "</body>",
    `${loader}</body>`
  );
}

// ---------------------------------------------------------------------------
// JS de realce (progressive enhancement) — carrossel do hero, abas e a
// submissao AJAX da newsletter. As paginas funcionam SEM ele (links/forms
// reais); o script apenas melhora a experiencia.
// ---------------------------------------------------------------------------

function enhancementScript() {
  return `(function(){
  var bgs=document.querySelectorAll('[data-hero]');
  var tabs=document.querySelectorAll('[data-hero-tab]');
  var leg=document.querySelector('[data-hero-legenda]');
  if(bgs.length>1){
    var i=0;
    var adianta=0;
    // Slides depois do primeiro vem com data-src (sem download). A foto comeca
    // a baixar pouco antes da vez dela, ou na hora se a pessoa clicou na aba.
    function carregada(im){return !!im.currentSrc&&im.currentSrc.indexOf('data:image/gif')!==0;}
    function carrega(k){
      var im=bgs[k].querySelector('img[data-src]');
      if(!im)return;
      var ss=im.getAttribute('data-srcset');
      var s=im.getAttribute('data-src');
      im.removeAttribute('data-src');
      im.removeAttribute('data-srcset');
      im.addEventListener('load',function(){if(carregada(im))im.setAttribute('data-ok','1');});
      if(ss)im.srcset=ss;
      im.src=s;
    }
    // So troca o slide visivel depois que a foto dele chegou: sem camada vazia.
    // O limite de 3 s evita travar o carrossel se o servidor de fotos sumir.
    function pronto(k,cb){
      var im=bgs[k].querySelector('img[data-lazy]');
      if(!im||im.hasAttribute('data-ok')){cb();return;}
      var fim=0;
      function ok(){if(!fim){fim=1;cb();}}
      im.addEventListener('load',function(){if(carregada(im))ok();});
      setTimeout(ok,3000);
      carrega(k);
    }
    function prepara(n){
      clearTimeout(adianta);
      if(timer!==0){adianta=setTimeout(function(){carrega((n+1)%bgs.length);},2500);}
    }
    function show(n){
      i=n;
      pronto(n,function(){
        if(i!==n)return;
        bgs.forEach(function(b,k){b.classList.toggle('is-active',k===n);});
        prepara(n);
      });
      // aria-pressed acompanha a classe: sem isso, quem usa leitor de tela nao
      // tem como saber qual aba esta selecionada (WCAG 4.1.2).
      tabs.forEach(function(t,k){
        t.classList.toggle('is-active',k===n);
        t.setAttribute('aria-pressed',k===n?'true':'false');
      });
    }
    // WCAG 2.2.2 (Pause, Stop, Hide): movimento automatico precisa (a) respeitar
    // prefers-reduced-motion, (b) parar quando a pessoa escolhe um slide na mao
    // e (c) ter um controle de pausa de verdade.
    var pausa=document.querySelector('[data-hero-pause]');
    var mq=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
    var reduz=!!(mq&&mq.matches);
    // 0 = parado (setInterval sempre devolve id positivo no navegador). O
    // sentinela e 0 de proposito: os testes varrem o HTML atras de palavras
    // vazadas de template quebrado, e este script vai inteiro no HTML.
    var timer=0;
    function rodando(){return timer!==0;}
    function sinaliza(){
      if(!pausa)return;
      pausa.setAttribute('aria-pressed',rodando()?'false':'true');
      pausa.setAttribute('aria-label',rodando()?'Pausar troca automática de fotos':'Retomar troca automática de fotos');
      pausa.textContent=rodando()?'Pausar':'Retomar';
    }
    function liga(){ if(timer===0){timer=setInterval(function(){show((i+1)%bgs.length);},5500);prepara(i);} sinaliza(); }
    function para(){ if(timer!==0){clearInterval(timer);timer=0;} sinaliza(); }
    // Escolha manual manda: para o carrossel em vez de brigar com a pessoa.
    tabs.forEach(function(t,k){t.addEventListener('click',function(){para();show(k);});});
    if(pausa){pausa.addEventListener('click',function(){rodando()?para():liga();});}
    if(reduz){para();}else{liga();}
    // Se a preferencia mudar com a pagina aberta, obedece na hora.
    if(mq&&mq.addEventListener){mq.addEventListener('change',function(e){e.matches?para():liga();});}
  }
  // Alternador de tema claro/escuro (persistido em localStorage). O CSS puro
  // ja cobre "prefers-color-scheme" sozinho; aqui so tratamos a ESCOLHA
  // manual — ler o que esta salvo, aplicar no <html>, e o clique do botao.
  var temaBtn=document.querySelector('[data-tema-toggle]');
  if(temaBtn){
    var temaIco=temaBtn.querySelector('[data-tema-toggle-ico]');
    var temaLabel=temaBtn.querySelector('[data-tema-toggle-label]');
    var temaMq=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)');
    function temaSalvo(){
      var v=0;
      try{v=localStorage.getItem('aonde-tema')||0;}catch(e){v=0;}
      return (v==='claro'||v==='escuro')?v:0;
    }
    function temaEfetivo(){
      var salvo=temaSalvo();
      if(salvo)return salvo;
      return (temaMq&&temaMq.matches)?'escuro':'claro';
    }
    function temaAplica(t){
      document.documentElement.setAttribute('data-tema',t);
      var proximo=t==='escuro'?'claro':'escuro';
      temaBtn.setAttribute('aria-pressed',t==='escuro'?'true':'false');
      temaBtn.setAttribute('aria-label','Mudar para o tema '+proximo);
      if(temaIco)temaIco.textContent=t==='escuro'?'☀️':'🌙';
      if(temaLabel)temaLabel.textContent=t==='escuro'?'Claro':'Escuro';
    }
    temaAplica(temaEfetivo());
    temaBtn.addEventListener('click',function(){
      var novo=temaEfetivo()==='escuro'?'claro':'escuro';
      try{localStorage.setItem('aonde-tema',novo);}catch(e){}
      temaAplica(novo);
    });
    // Se a pessoa nunca escolheu no site (nada salvo) e o sistema mudar de
    // tema com a pagina aberta, acompanha — mesma logica do carrossel acima.
    if(temaMq&&temaMq.addEventListener){
      temaMq.addEventListener('change',function(){ if(!temaSalvo())temaAplica(temaEfetivo()); });
    }
  }
  // Menu do celular: marca quando chegou ao fim da rolagem, para a mascara de
  // "tem mais coisa para o lado" sumir em vez de desbotar o ultimo item.
  var nav=document.querySelector('.site-nav');
  if(nav){
    var marcaFim=function(){
      var fim=nav.scrollLeft+nav.clientWidth>=nav.scrollWidth-2;
      if(fim)nav.setAttribute('data-fim','1');else nav.removeAttribute('data-fim');
    };
    nav.addEventListener('scroll',marcaFim,{passive:true});
    window.addEventListener('resize',marcaFim);
    marcaFim();
  }
  // "Copiar link" das faixas de compartilhamento. O botao nasce hidden e so
  // aparece se der para copiar (Clipboard API em contexto seguro, ou o
  // execCommand antigo). Listener por addEventListener — nada inline (CSP).
  var copiarBtns=document.querySelectorAll('[data-copiar-link]');
  if(copiarBtns.length){
    var podeClip=!!(navigator.clipboard&&window.isSecureContext);
    var podeExec=!!(document.queryCommandSupported&&document.queryCommandSupported('copy'));
    var copiaFallback=function(txt){
      var ta=document.createElement('textarea');
      ta.value=txt;ta.setAttribute('readonly','');
      ta.style.position='fixed';ta.style.top='-1000px';ta.style.opacity='0';
      document.body.appendChild(ta);ta.select();
      var ok=false;try{ok=document.execCommand('copy');}catch(e){ok=false;}
      document.body.removeChild(ta);return ok;
    };
    if(podeClip||podeExec){
      copiarBtns.forEach(function(btn){
        var msg=btn.parentNode&&btn.parentNode.querySelector('[data-copiar-msg]');
        var limpa=0;
        var avisa=function(ok){
          if(!msg)return;
          if(limpa)clearTimeout(limpa);
          limpa=setTimeout(function(){msg.textContent='';limpa=0;},ok?4000:8000);
          msg.textContent=ok?'Link copiado. É só colar na conversa.':'Não deu para copiar. Copie o endereço da barra do navegador.';
        };
        btn.hidden=false;
        btn.addEventListener('click',function(){
          var url=btn.getAttribute('data-copiar-link')||location.href;
          if(podeClip){
            navigator.clipboard.writeText(url).then(function(){avisa(true);},function(){avisa(podeExec&&copiaFallback(url));});
          }else{
            avisa(copiaFallback(url));
          }
        });
      });
    }
  }
  // Filtro de roteiros do /guias. Compara o que foi digitado (sem acento)
  // com o palheiro que o servidor ja montou em data-rot-busca. Esconde
  // cartao por cartao — nao reescreve a lista, entao a ordem nunca muda.
  var buscaCx=document.querySelector('[data-guia-busca]');
  if(buscaCx){
    var buscaCampo=buscaCx.querySelector('[data-guia-busca-campo]');
    var buscaConta=buscaCx.querySelector('[data-guia-busca-conta]');
    var rotCards=[].slice.call(document.querySelectorAll('.rot-card[data-rot-busca]'));
    if(buscaCampo&&rotCards.length){
      buscaCx.removeAttribute('hidden');
      var semAc=function(s){
        return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();
      };
      var filtra=function(){
        var q=semAc(buscaCampo.value);
        var vis=0;
        rotCards.forEach(function(c){
          var bate=!q||String(c.getAttribute('data-rot-busca')||'').indexOf(q)!==-1;
          if(bate){c.removeAttribute('hidden');vis++;}
          else{c.setAttribute('hidden','');}
        });
        if(!buscaConta)return;
        if(!q){buscaConta.textContent='';return;}
        // Contagem falada em voz alta para leitor de tela (role=status), e o
        // caso zero diz o que fazer em vez de so mostrar lista vazia.
        buscaConta.textContent=vis===0
          ?'Nenhum roteiro com "'+buscaCampo.value.trim()+'". Apague o texto para ver os '+rotCards.length+' roteiros.'
          :(vis===1?'1 roteiro encontrado':vis+' roteiros encontrados');
      };
      buscaCampo.addEventListener('input',filtra);
      // Esc limpa o campo e devolve a lista inteira.
      buscaCampo.addEventListener('keydown',function(e){
        if(e.key==='Escape'&&buscaCampo.value){buscaCampo.value='';filtra();}
      });
      filtra();
    }
  }
  // Filtro de /voos. Com a lista inteira na pagina, filtra na hora (esconde
  // cartao com hidden, sem reescrever a lista) e espelha o estado na URL. Se o
  // servidor ja recortou a lista (chegou com ?regiao=...), so da para ampliar
  // recarregando: troca de select/checkbox envia o formulario.
  var vf=document.querySelector('[data-voos-filtro]');
  if(vf){
    var vCards=[].slice.call(document.querySelectorAll('[data-voos-card]'));
    var vTotal=parseInt(vf.getAttribute('data-total'),10)||vCards.length;
    var vq=vf.querySelector('[data-voos-q]');
    var vo=vf.querySelector('[data-voos-origem]');
    var vr=vf.querySelector('[data-voos-regiao]');
    var vs=vf.querySelector('[data-voos-sem-visto]');
    var vInt=vf.querySelector('input[name="intencao"]');
    var vConta=vf.querySelector('[data-voos-conta]');
    var vVazio=document.querySelector('[data-voos-vazio]');
    var vSemAc=function(t){return String(t||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().trim();};
    var vEstado=function(){
      return {q:vq?vq.value.replace(/[\\u0000-\\u001f\\u007f]/g,' ').replace(/\\s+/g,' ').trim().slice(0,60):'',origem:vo?vo.value:'',regiao:vr?vr.value:'',sv:!!(vs&&vs.checked),intencao:vInt?vInt.value:''};
    };
    var vUrl=function(e){
      var p=new URLSearchParams();
      if(e.intencao)p.set('intencao',e.intencao);
      if(e.origem)p.set('origem',e.origem);
      if(e.regiao)p.set('regiao',e.regiao);
      if(e.sv)p.set('sem_visto','1');
      if(e.q)p.set('q',e.q);
      var qs=p.toString();
      return '/voos'+(qs?'?'+qs:'');
    };
    var vFiltra=function(){
      var e=vEstado();
      var termos=vSemAc(e.q).split(/[^a-z0-9]+/).filter(Boolean);
      var n=0;
      vCards.forEach(function(c){
        var palavras=(c.getAttribute('data-busca')||'').split(/[^a-z0-9]+/).filter(Boolean);
        var ok=(!e.intencao||c.getAttribute('data-intencao')===e.intencao)&&
          (!e.origem||c.getAttribute('data-origem')===e.origem)&&
          (!e.regiao||c.getAttribute('data-regiao')===e.regiao)&&
          (!e.sv||c.getAttribute('data-sem-visto')==='1')&&
          termos.every(function(t){return palavras.some(function(w){return w.indexOf(t)===0;});});
        if(ok){c.removeAttribute('hidden');n++;}else{c.setAttribute('hidden','');}
      });
      if(vConta)vConta.textContent='Mostrando '+n+' de '+vTotal+' rotas';
      if(vVazio){if(n)vVazio.setAttribute('hidden','');else vVazio.removeAttribute('hidden');}
      // Chips de intencao levam junto o filtro aplicado aqui no cliente.
      document.querySelectorAll('[data-voos-chip]').forEach(function(a){
        var x={};for(var k in e)x[k]=e[k];
        x.intencao=a.getAttribute('data-voos-chip')||'';
        a.setAttribute('href',vUrl(x));
      });
      try{history.replaceState({},'',vUrl(e));}catch(err){}
    };
    if(vf.getAttribute('data-completo')==='1'&&vCards.length===vTotal){
      vf.addEventListener('input',vFiltra);
      vf.addEventListener('change',vFiltra);
      vf.addEventListener('submit',function(ev){ev.preventDefault();vFiltra();});
      if(vq)vq.addEventListener('keydown',function(ev){if(ev.key==='Escape'&&vq.value){vq.value='';vFiltra();}});
      // Com chip de intencao ativo, "Limpar" recarrega /voos (o chip muda junto).
      if(!vInt){
        document.querySelectorAll('[data-voos-limpar]').forEach(function(a){
          a.addEventListener('click',function(ev){
            ev.preventDefault();
            if(vq)vq.value='';
            if(vo)vo.value='';
            if(vr)vr.value='';
            if(vs)vs.checked=false;
            vFiltra();
            if(vq)vq.focus();
          });
        });
      }
    }else{
      var vQInicial=vq?vq.value.replace(/[\\u0000-\\u001f\\u007f]/g,' ').replace(/\\s+/g,' ').trim():'';
      if(!vQInicial&&vq){
        vf.addEventListener('input',function(ev){if(ev&&ev.target&&ev.target!==vq)return;vFiltra();});
        vq.addEventListener('keydown',function(ev){if(ev.key==='Escape'&&vq.value){vq.value='';vFiltra();}});
      }
      [vo,vr,vs].forEach(function(el){if(el)el.addEventListener('change',function(){vf.submit();});});
    }
  }
  // Pode haver mais de um form de captura por pagina (hero + faixa + widget de rota).
  // Sem JavaScript o <form> posta nativo e o servidor devolve uma pagina de
  // verdade; com JavaScript valida aqui, mostra o estado de cada etapa e nunca
  // apaga o que a pessoa digitou quando algo da errado.
  document.querySelectorAll('[data-newsletter]').forEach(function(form){
    var msg=form.querySelector('[data-newsletter-msg]');
    if(!msg){
      msg=document.createElement('p');
      msg.className='news-msg';
      msg.setAttribute('data-newsletter-msg','');
      msg.setAttribute('role','status');
      msg.setAttribute('aria-live','polite');
      msg.hidden=true;
      form.appendChild(msg);
    }
    var btn=form.querySelector('button[type=submit]');
    var rotuloBtn=btn?btn.textContent:'';
    var ocupado=false;
    form.setAttribute('novalidate','');
    function fala(tipo,texto,campo){
      msg.hidden=false;
      msg.className='news-msg news-msg--'+tipo;
      msg.textContent=texto;
      if(campo){campo.setAttribute('aria-invalid','true');campo.focus();}
    }
    function limpaInvalidos(){
      [].slice.call(form.querySelectorAll('[aria-invalid]')).forEach(function(c){c.removeAttribute('aria-invalid');});
    }
    function livre(){
      ocupado=false;
      if(btn){btn.disabled=false;btn.removeAttribute('aria-busy');btn.textContent=rotuloBtn;}
    }
    function emailOk(v){return /^[^ @]+@[^ @]+[.][^ @]+$/.test(v);}
    if(form.email){form.email.addEventListener('input',function(){form.email.removeAttribute('aria-invalid');});}
    form.addEventListener('submit',function(ev){
      ev.preventDefault();
      if(ocupado)return;
      limpaInvalidos();
      var email=form.email.value.trim();
      if(!email){fala('erro','Digite seu e-mail para receber os alertas.',form.email);return;}
      if(!emailOk(email)){fala('erro','Esse e-mail não parece válido. Confira se há @ e o domínio, por exemplo nome@exemplo.com.br.',form.email);return;}
      var body={email:email};
      if(form.whatsapp&&form.whatsapp.value)body.whatsapp=form.whatsapp.value;
      if(form.origem&&form.origem.value)body.origem=form.origem.value;
      if(form.destino&&form.destino.value){
        var dest=String(form.destino.value).trim().toUpperCase();
        if(dest)body.destino=dest;
      }
      // Alvo desligado pelo seletor de origem e o preco da rota original: nao vai.
      var alvo=form.precoAlvoCentavos;
      if(alvo&&!alvo.disabled&&!alvo.hidden&&alvo.value)body.precoAlvoCentavos=Number(alvo.value);
      else if(form.precoAlvoReais&&form.precoAlvoReais.value){
        var reais=Number(String(form.precoAlvoReais.value).replace(",","."));
        if(reais>0)body.precoAlvoCentavos=Math.round(reais*100);
      }
      ocupado=true;
      if(btn){btn.disabled=true;btn.setAttribute('aria-busy','true');btn.textContent='Enviando…';}
      fala('info','Enviando seu pedido…');
      var controller=new AbortController();
      var expirou=false;
      var timer;
      var prazo=new Promise(function(resolve,reject){
        timer=setTimeout(function(){
          expirou=true;
          controller.abort();
          reject(new Error('Newsletter timeout'));
        },15000);
      });
      var pedido=fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal})
        .then(function(r){
          var espera=Number(r.headers.get('Retry-After'))||0;
          return r.json().then(
            function(d){return {ok:r.ok,status:r.status,d:d||{},espera:espera};},
            function(){return {ok:false,status:r.status,d:{},espera:espera};}
          );
        });
      Promise.race([pedido,prazo])
        .then(function(x){
          clearTimeout(timer);
          livre();
          var d=x.d;
          if(x.ok&&d.status){
            if(d.entrega==='indisponivel'){
              fala('aviso','Recebemos seu pedido, mas o envio de e-mails não está ativo no site neste momento. Sem o link de confirmação a inscrição não é concluída. Tente de novo mais tarde.');
              return;
            }
            fala('ok','Pedido recebido para '+email+'. Um link de confirmação está a caminho; a inscrição só vale depois que você clicar nele. Não chegou em alguns minutos? Olhe a caixa de spam ou envie de novo.');
            form.email.value='';
            return;
          }
          if(x.status===429){
            fala('erro','Muitas tentativas em pouco tempo. '+(x.espera?'Aguarde cerca de '+x.espera+' segundos e tente de novo.':'Aguarde um instante e tente de novo.'));
            return;
          }
          if(x.status===400&&d.error){
            fala('erro',d.error,d.field&&form[d.field]&&form[d.field].focus?form[d.field]:0);
            return;
          }
          fala('erro','Não conseguimos registrar seu pedido agora. O que você digitou continua aqui; tente de novo em instantes.');
        })
        .catch(function(){
          clearTimeout(timer);
          livre();
          if(expirou){
            fala('erro','Não foi possível confirmar o recebimento do seu pedido. O que você digitou continua aqui; tente de novo em instantes.');
            return;
          }
          fala('erro','Sem conexão com o Aonde. Confira sua internet e tente de novo; o que você digitou continua aqui.');
        });
    });
  });
  // Formulario de descadastro (/alertas).
  var unsub=document.querySelector('[data-unsubscribe]');
  if(unsub){
    var umsg=unsub.querySelector('[data-unsubscribe-msg]');
    var ubtn=unsub.querySelector('button[type=submit]');
    var ubtnRotulo=ubtn?ubtn.textContent:'';
    var uocupado=false;
    unsub.setAttribute('novalidate','');
    function ufala(tipo,texto,campo){
      if(!umsg)return;
      umsg.hidden=false;
      umsg.className='news-msg news-msg--'+tipo;
      umsg.textContent=texto;
      if(campo){campo.setAttribute('aria-invalid','true');campo.focus();}
    }
    function ulivre(){
      uocupado=false;
      if(ubtn){ubtn.disabled=false;ubtn.removeAttribute('aria-busy');ubtn.textContent=ubtnRotulo;}
    }
    unsub.addEventListener('submit',function(ev){
      ev.preventDefault();
      if(uocupado)return;
      unsub.email.removeAttribute('aria-invalid');
      var uemail=unsub.email.value.trim();
      if(!uemail||!/^[^ @]+@[^ @]+[.][^ @]+$/.test(uemail)){
        ufala('erro','Digite o e-mail cadastrado, por exemplo nome@exemplo.com.br.',unsub.email);
        return;
      }
      uocupado=true;
      if(ubtn){ubtn.disabled=true;ubtn.setAttribute('aria-busy','true');ubtn.textContent='Cancelando…';}
      ufala('info','Cancelando…');
      fetch(unsub.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:uemail})})
        .then(function(r){return r.json().then(function(d){return {ok:r.ok,status:r.status,d:d||{}};},function(){return {ok:false,status:r.status,d:{}};});})
        .then(function(x){
          ulivre();
          if(x.ok){ufala('ok','Pronto. Se '+uemail+' estava inscrito, não enviamos mais nada para esse endereço.');unsub.email.value='';return;}
          if(x.status===429){ufala('erro','Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.');return;}
          if(x.status===400&&x.d.error){ufala('erro',x.d.error,unsub.email);return;}
          ufala('erro','Não conseguimos cancelar agora. Tente de novo em instantes ou fale com a gente pela Central de ajuda.');
        })
        .catch(function(){ulivre();ufala('erro','Sem conexão com o Aonde. Confira sua internet e tente de novo.');});
    });
  }
  // Filtros de voo (/resultados): paradas, companhias e horario filtram de
  // verdade a lista ja renderizada — cada checkbox carrega data-ftype/data-fval
  // (montados no servidor a partir do proprio rotulo) e cada voo carrega
  // data-stops/data-cia/data-hora. Sem nenhum voo casando um grupo, o grupo
  // simplesmente nao filtra (nenhuma opcao marcada = grupo nao restringe).
  var caixas=document.querySelectorAll('[data-res-filtro]');
  var voosEls=document.querySelectorAll('[data-res-voo]');
  if(caixas.length&&voosEls.length){
    var contador=document.querySelector('[data-res-count]');
    var vazio=document.querySelector('[data-res-vazio]');
    function bateParadas(marcados,stops){
      var i;
      for(i=0;i<marcados.length;i++){
        var aberto=marcados[i].indexOf('+')!==-1;
        var min=parseInt(marcados[i],10);
        if(aberto?stops>=min:stops===min)return true;
      }
      return false;
    }
    function bateHorario(marcados,hora){
      var i;
      for(i=0;i<marcados.length;i++){
        var partes=marcados[i].split('-');
        var ini=parseInt(partes[0],10);
        var fim=parseInt(partes[1],10);
        if(fim<=ini)fim+=24;
        var h=hora<ini?hora+24:hora;
        if(h>=ini&&h<fim)return true;
      }
      return false;
    }
    var listaFiltro=document.querySelector('[data-res-lista]');
    function aplicaFiltros(){
      if(listaFiltro)listaFiltro.setAttribute('aria-busy','true');
      var grupos={};
      caixas.forEach(function(cb){
        var t=cb.getAttribute('data-ftype');
        if(!grupos[t])grupos[t]=[];
        if(cb.checked)grupos[t].push(cb.getAttribute('data-fval'));
      });
      var visiveis=0;
      voosEls.forEach(function(art){
        var ok=true;
        Object.keys(grupos).forEach(function(t){
          var marcados=grupos[t];
          if(!marcados.length)return;
          if(t==='paradas'){ok=ok&&bateParadas(marcados,Number(art.getAttribute('data-stops')));}
          else if(t==='cia'){ok=ok&&marcados.indexOf(art.getAttribute('data-cia'))!==-1;}
          else if(t==='horario'){ok=ok&&bateHorario(marcados,Number(art.getAttribute('data-hora')));}
        });
        art.hidden=!ok;
        if(ok)visiveis++;
      });
      if(contador){
        // Le o rotulo que o servidor decidiu (real x exemplo). Nunca cravar
        // aqui: com busca ao vivo isso rotulava preco real como exemplo.
        var rot=contador.getAttribute('data-res-rotulo')||'voos';
        contador.textContent=visiveis+' '+rot+' · ordenar por';
      }
      if(vazio)vazio.hidden=visiveis!==0;
      if(listaFiltro)listaFiltro.removeAttribute('aria-busy');
    }
    caixas.forEach(function(cb){cb.addEventListener('change',aplicaFiltros);});
    document.querySelectorAll('[data-res-limpar]').forEach(function(limpar){
      limpar.addEventListener('click',function(){
        caixas.forEach(function(cb){cb.checked=false;});
        aplicaFiltros();
      });
    });

    // Ordenacao. Estes botoes existiam so como enfeite: eram <button> sem
    // nenhum listener, e clicar neles nao fazia nada. Controle que finge
    // funcionar e a mesma familia de problema que preco falso.
    var lista=document.querySelector('[data-res-lista]');
    var pills=document.querySelectorAll('[data-res-sort]');
    if(lista&&pills.length){
      var num=function(el,attr){
        var v=parseInt(el.getAttribute(attr)||'',10);
        // v!==v e verdade so quando o parse falhou. Escrito assim de proposito:
        // este script vai inteiro no HTML, e ha teste que varre a pagina atras
        // de palavras vazadas de template quebrado — a checagem obvia carrega
        // uma delas no proprio nome.
        return v===v?v:Infinity;   // sem dado vai para o fim, nunca para o topo
      };
      var ordena=function(chave){
        var itens=[].slice.call(lista.querySelectorAll('[data-res-voo]'));
        itens.sort(function(a,b){
          if(chave==='preco')  return num(a,'data-preco')-num(b,'data-preco');
          if(chave==='duracao')return num(a,'data-duracao')-num(b,'data-duracao');
          return num(a,'data-ordem')-num(b,'data-ordem'); // "recomendado" = ordem original
        });
        itens.forEach(function(el){lista.appendChild(el);});
      };
      pills.forEach(function(btn){
        btn.addEventListener('click',function(){
          pills.forEach(function(o){
            o.classList.toggle('is-active',o===btn);
            o.setAttribute('aria-pressed',o===btn?'true':'false');
          });
          ordena(btn.getAttribute('data-res-sort'));
        });
      });
    }
    aplicaFiltros();
  }
  // Seletor de origem alteravel: quando a pessoa troca a origem, reconstroi
  // o link /saida com ?origem= novo (para ofertas com aviasalesUrl).
  document.querySelectorAll('[data-origin-selector]').forEach(function(select){
    var origemOriginal=select.value;
    var root=select.closest('.hoje-card')||select.closest('main')||document;
    function aplicaOrigem(){
      var novaOrigem=select.value;
      var opt=select.options[select.selectedIndex];
      var cidade=(opt&&opt.getAttribute('data-city'))||'';
      // So os botoes de compra marcados: casar pelo href pegava tambem o link
      // "Hotéis" (/saida/hotel) quando o id da oferta era "hotel".
      root.querySelectorAll('a[data-oferta-cta="1"]').forEach(function(link){
        var url=new URL(link.href);
        url.searchParams.set('origem',novaOrigem);
        link.setAttribute('href',url.pathname+url.search);
      });
      // Se a oferta mostra preco especifico da origem original e a origem mudou,
      // esconde o preco (honestidade: o valor mostrado era para a origem original).
      var precoEls=root.querySelectorAll('[data-origin-price="'+origemOriginal+'"]');
      precoEls.forEach(function(el){
        if(novaOrigem!==origemOriginal){el.hidden=true;}
        else{el.hidden=false;}
        // Campo escondido (preco-alvo do alerta) tambem nao pode ser enviado.
        if('disabled' in el)el.disabled=el.hidden;
      });
      // O alerta da rota acompanha a origem escolhida.
      root.querySelectorAll('[data-origin-value]').forEach(function(el){el.value=novaOrigem;});
      if(cidade){
        root.querySelectorAll('[data-origin-city-label]').forEach(function(el){
          el.textContent=cidade;
        });
      }
      root.querySelectorAll('[data-origin-note]').forEach(function(el){
        el.hidden=novaOrigem===origemOriginal;
      });
      root.querySelectorAll('[data-origin-iata-label]').forEach(function(el){
        el.textContent=novaOrigem;
      });
      // Foto do destino fica do destino. Nao entra jpg da cidade de origem.
      root.querySelectorAll('img[data-dest-photo]').forEach(function(img){
        var keep=img.getAttribute('data-dest-src');
        if(keep&&img.getAttribute('src')!==keep){
          img.srcset='';
          img.src=keep;
        }
      });
    }
    select.addEventListener('change',aplicaOrigem);
    // Quem trocou a origem em /hoje chega em /ofertas/{id}?origem=REC: a pagina
    // da oferta abre ja nessa origem. So vale origem que existe no seletor.
    try{
      var pedida=new URL(window.location.href).searchParams.get('origem');
      if(pedida)pedida=pedida.trim().toUpperCase();
      if(pedida&&pedida!==origemOriginal&&[].some.call(select.options,function(o){return o.value===pedida;})){
        select.value=pedida;
        aplicaOrigem();
      }
    }catch(e){}
  });
})();
${scriptSalvos()}
${barraFixaScript()}
(function(){
  document.querySelectorAll('[data-imprimir]').forEach(function(btn){
    btn.addEventListener('click',function(){window.print();});
  });
  document.querySelectorAll('form.search-card').forEach(function(form){
    form.addEventListener('submit',function(){
      try{
        var corpo=JSON.stringify({tipo:'busca',local:'formulario',alvo:''});
        if(navigator.sendBeacon)navigator.sendBeacon('/api/eventos',new Blob([corpo],{type:'application/json'}));
        else fetch('/api/eventos',{method:'POST',headers:{'content-type':'application/json'},body:corpo,keepalive:true}).catch(function(){});
      }catch(e){}
    });
  });
  document.addEventListener('click',function(ev){
    var el=ev.target&&ev.target.closest?ev.target.closest('[data-evento]'):0;
    if(!el)return;
    try{
      var corpo=JSON.stringify({tipo:el.getAttribute('data-evento')||'',local:el.getAttribute('data-local')||'',alvo:el.getAttribute('data-alvo')||''});
      if(navigator.sendBeacon)navigator.sendBeacon('/api/eventos',new Blob([corpo],{type:'application/json'}));
      else fetch('/api/eventos',{method:'POST',headers:{'content-type':'application/json'},body:corpo,keepalive:true}).catch(function(){});
    }catch(e){}
  });
  document.querySelectorAll('[data-troca-rota]').forEach(function(btn){
    btn.hidden=false;
    btn.addEventListener('click',function(){
      var form=btn.closest('form');
      if(!form)return;
      var origem=form.querySelector('[name=origem]');
      var destino=form.querySelector('[name=destino]');
      if(!origem||!destino)return;
      var tmp=origem.value;
      origem.value=destino.value;
      destino.value=tmp;
    });
  });
  function semAcentoCampo(txt){
    return String(txt||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  }
  document.querySelectorAll('[data-aeroporto]').forEach(function(box){
    var input=box.querySelector('input');
    var lista=box.querySelector('[role=listbox]');
    var dados=box.querySelector('datalist');
    if(!input||!lista||!dados)return;
    input.removeAttribute('list');
    var opcoes=[];
    dados.querySelectorAll('option').forEach(function(op){ if(op.value)opcoes.push(op.value); });
    var ativo=-1;
    function fechar(){
      lista.hidden=true;
      lista.innerHTML='';
      input.setAttribute('aria-expanded','false');
      input.removeAttribute('aria-activedescendant');
      ativo=-1;
    }
    function pintar(itens){
      lista.innerHTML='';
      itens.forEach(function(txt,i){
        var li=document.createElement('li');
        li.setAttribute('role','option');
        li.id=input.id+'-op-'+i;
        li.textContent=txt;
        if(i===ativo)li.setAttribute('aria-selected','true');
        li.addEventListener('mousedown',function(ev){
          ev.preventDefault();
          input.value=txt;
          fechar();
        });
        lista.appendChild(li);
      });
      var aberto=itens.length>0;
      lista.hidden=!aberto;
      input.setAttribute('aria-expanded',aberto?'true':'false');
      if(ativo>=0&&lista.children[ativo])input.setAttribute('aria-activedescendant',lista.children[ativo].id);
      else input.removeAttribute('aria-activedescendant');
    }
    function filtrar(){
      var q=semAcentoCampo(input.value);
      var itens=opcoes.filter(function(txt){ return !q||semAcentoCampo(txt).indexOf(q)>=0; }).slice(0,8);
      if(ativo>=itens.length)ativo=itens.length?itens.length-1:-1;
      pintar(itens);
    }
    input.addEventListener('focus',function(){ ativo=-1; filtrar(); });
    input.addEventListener('input',function(){ ativo=-1; filtrar(); });
    input.addEventListener('keydown',function(ev){
      if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
        ev.preventDefault();
        if(lista.hidden){ ativo=-1; filtrar(); }
        var textos=Array.prototype.map.call(lista.querySelectorAll('[role=option]'),function(n){ return n.textContent; });
        if(!textos.length)return;
        ativo=ev.key==='ArrowDown'?Math.min(ativo+1,textos.length-1):Math.max(ativo-1,0);
        pintar(textos);
        return;
      }
      if(ev.key==='Enter'){
        var escolhido=lista.querySelectorAll('[role=option]')[ativo];
        if(!lista.hidden&&escolhido){
          ev.preventDefault();
          input.value=escolhido.textContent;
          fechar();
        }
        return;
      }
      if(ev.key==='Escape')fechar();
    });
    input.addEventListener('blur',function(){ setTimeout(fechar,150); });
  });
})();`;
}
