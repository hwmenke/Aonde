// Rotas evergreen: paginas SEO de alta intencao SEM preco inventado.
//
// Cada entrada e so origem/destino + texto editorial. O CTA abre a busca do
// parceiro via /saida/voo (marker + registro de clique). Quando o catalogo
// editorial de ofertas esta quase vazio, estas rotas mantêm a home e /ofertas
// uteis — e indexaveis — sem fingir um achado com tarifa.

import { cidadeDoIata } from "./aeroportos.js";
import { GUIDE_LIST } from "./aondeContent.js";
import { escapeHtml } from "./texto.js";
import { datasSugeridas } from "../flights/consulta.js";
import { diaProduto } from "../offerDeparture.js";

/**
 * Catalogo fixo de rotas Brasil/America do Sul (e um pouco alem) com demanda
 * de busca alta. Sem `preco`, `media` nem urgencia. `meses` e orientacao
 * editorial generica ("quando o brasileiro costuma ir"), nao uma janela de
 * tarifa medida. `hospedagem` (opcional) e a cidade onde se dorme quando ela
 * nao e a do aeroporto (CJC/Calama -> San Pedro de Atacama).
 */
export const ROTAS_EVERGREEN = Object.freeze([
  {
    origem: "GRU",
    destino: "MCO",
    intencao: "internacional",
    destinoId: "orlando",
    meses: "setembro a novembro e janeiro (fora das férias escolares dos EUA)",
    resumo:
      "Orlando é a rota mais buscada do brasileiro para os Estados Unidos. Compare ida e volta no parceiro com as datas que você tem — o Aonde não inventa o preço.",
  },
  {
    origem: "GRU",
    destino: "MIA",
    intencao: "internacional",
    destinoId: "miami",
    meses: "abril a junho e setembro a novembro",
    resumo:
      "Miami concentra conexões e tarifas competitivas saindo de São Paulo. Use a busca do parceiro para ver o preço do momento nesta rota.",
  },
  {
    origem: "GIG",
    destino: "MIA",
    intencao: "internacional",
    destinoId: "miami",
    meses: "abril a junho e setembro a novembro",
    resumo:
      "Saindo do Rio, Miami costuma aparecer com opções diretas e com conexão. Confira no parceiro antes de fechar a data.",
  },
  {
    origem: "GRU",
    destino: "EZE",
    intencao: "america-sul",
    destinoId: "buenos-aires",
    meses: "março a maio e setembro a novembro",
    guiaId: "buenosaires",
    resumo:
      "Buenos Aires (Ezeiza) é o clássico curto de fim de semana ou feriado prolongado. Há roteiro de 5 dias no Aonde para combinar com a passagem.",
  },
  {
    origem: "GRU",
    destino: "SCL",
    intencao: "america-sul",
    destinoId: "santiago",
    meses: "setembro a novembro (primavera no Chile)",
    resumo:
      "Santiago é porta de entrada para o Chile e para o Atacama. A busca no parceiro mostra o preço atual; o Aonde não publica tarifa sem conferência.",
  },
  {
    origem: "GRU",
    destino: "BRC",
    intencao: "america-sul",
    meses: "junho a setembro (neve) e dezembro a fevereiro (lagos)",
    guiaId: "bariloche",
    resumo:
      "Bariloche muda de perfil conforme a estação. Veja o preço no parceiro e o roteiro de 5 dias se a viagem for de neve ou de verão na Patagônia argentina.",
  },
  {
    origem: "GRU",
    destino: "CUZ",
    intencao: "america-sul",
    destinoId: "cusco",
    guiaId: "cusco",
    meses: "abril a outubro (estação seca no Peru)",
    resumo:
      "Cusco (Machu Picchu) pede planejamento de altitude e datas. Comece pela busca de passagem no parceiro; não há preço fixo nesta página.",
  },
  {
    origem: "GRU",
    destino: "LIS",
    intencao: "internacional",
    destinoId: "lisboa",
    meses: "março a maio e setembro a novembro",
    resumo:
      "Lisboa é a ponte mais comum do Brasil para a Europa. Compare no parceiro com ida e volta — aqui só apontamos a rota.",
  },
  {
    origem: "GRU",
    destino: "REC",
    intencao: "nacional",
    destinoId: "recife",
    meses: "setembro a março (mais sol no litoral)",
    guiaId: "portodegalinhas",
    resumo:
      "Recife e Porto de Galinhas são o combo praia + cidade do Nordeste. Há roteiro pronto; a passagem você confere no parceiro.",
  },
  {
    origem: "GRU",
    destino: "SSA",
    intencao: "nacional",
    destinoId: "salvador",
    meses: "setembro a março",
    guiaId: "salvador",
    resumo:
      "Salvador combina centro histórico e praia. Use o roteiro de 5 dias do Aonde e busque a passagem atual no parceiro.",
  },
  {
    origem: "GRU",
    destino: "FOR",
    intencao: "nacional",
    destinoId: "fortaleza",
    meses: "julho a dezembro (vento e sol no Ceará)",
    guiaId: "jeri",
    resumo:
      "Fortaleza é a porta para Jericoacoara e o litoral cearense. A passagem GRU–FOR muda bastante — confira no parceiro.",
  },
  {
    origem: "GRU",
    destino: "FLN",
    intencao: "nacional",
    destinoId: "florianopolis",
    guiaId: "florianopolis",
    meses: "dezembro a março (verão) e julho (frio na serra próxima)",
    resumo:
      "Florianópolis e o eixo da serra catarinense saem barato em várias janelas. Sem preço inventado aqui: só a busca no parceiro.",
  },
  {
    origem: "CGH",
    destino: "IGU",
    intencao: "nacional",
    destinoId: "foz-do-iguacu",
    meses: "março a junho e agosto a novembro",
    guiaId: "foz",
    resumo:
      "Foz do Iguaçu a partir de Congonhas é o pulo curto para as cataratas. Há roteiro no Aonde; a tarifa você vê no parceiro.",
  },
  {
    origem: "GIG",
    destino: "SSA",
    intencao: "nacional",
    destinoId: "salvador",
    meses: "setembro a março",
    guiaId: "salvador",
    resumo:
      "Rio–Salvador é um clássico de feriado. Compare no parceiro e, se quiser o roteiro, abra o guia de Salvador.",
  },
  {
    origem: "REC",
    destino: "GRU",
    intencao: "nacional",
    meses: "o ano todo (demanda de trabalho e família)",
    resumo:
      "Nordeste → São Paulo é rota de retorno e de visita. A busca no parceiro aceita as datas que você escolher.",
  },
  {
    origem: "GRU",
    destino: "FEN",
    intencao: "nacional",
    meses: "agosto a dezembro (melhor mar)",
    guiaId: "noronha",
    resumo:
      "Fernando de Noronha exige planejamento (taxa, voos limitados). O roteiro de 5 dias ajuda; a passagem sai pelo parceiro.",
  },
  // --- expansao SEO (alta intencao BR / America do Sul + hubs) ---
  {
    origem: "GRU",
    destino: "NAT",
    intencao: "nacional",
    destinoId: "natal",
    meses: "setembro a março",
    resumo:
      "Natal e o litoral potiguar concentram busca de sol e dunas. Sem preço inventado: abra a busca atual no parceiro.",
  },
  {
    origem: "GRU",
    destino: "MCZ",
    intencao: "nacional",
    destinoId: "maceio",
    guiaId: "maceio",
    meses: "setembro a março",
    resumo:
      "Maceió e as piscinas naturais de Alagoas. Há roteiro no Aonde; a passagem GRU–MCZ você confere no Aviasales.",
  },
  {
    origem: "GRU",
    destino: "BPS",
    intencao: "nacional",
    meses: "setembro a março",
    guiaId: "trancoso",
    resumo:
      "Porto Seguro é a porta aérea para o extremo sul da Bahia (Trancoso, Arraial). Compare no parceiro antes de fechar a data.",
  },
  {
    origem: "GRU",
    destino: "MAO",
    intencao: "nacional",
    guiaId: "manaus",
    meses: "maio a outubro (menos chuva na região)",
    resumo:
      "Manaus e a porta de entrada da Amazônia urbana. Há roteiro; a passagem e as regras de vacina você confirma nas fontes oficiais e no parceiro.",
  },
  {
    origem: "GRU",
    destino: "MVD",
    intencao: "america-sul",
    destinoId: "montevideu",
    guiaId: "montevideu",
    meses: "março a maio e setembro a novembro",
    resumo:
      "Montevidéu a partir de Guarulhos é o clássico curto no Prata. Há roteiro no Aonde; o preço do dia fica no parceiro.",
  },
  {
    origem: "GRU",
    destino: "LIM",
    intencao: "america-sul",
    destinoId: "lima",
    meses: "abril a outubro (estação seca no Peru andino)",
    resumo:
      "Lima é hub para Cusco e Machu Picchu. Comece pela busca GRU–LIM no parceiro — sem tarifa inventada aqui.",
  },
  {
    origem: "GIG",
    destino: "EZE",
    intencao: "america-sul",
    destinoId: "buenos-aires",
    guiaId: "buenosaires",
    meses: "março a maio e setembro a novembro",
    resumo:
      "Rio–Buenos Aires (Ezeiza) é o pulo internacional curto clássico. Compare no parceiro e abra o roteiro se quiser o dia a dia.",
  },
  {
    origem: "GIG",
    destino: "REC",
    intencao: "nacional",
    destinoId: "recife",
    guiaId: "portodegalinhas",
    meses: "setembro a março",
    resumo:
      "Rio–Recife alimenta o litoral pernambucano. Roteiro de praia no Aonde; passagem no parceiro.",
  },
  {
    origem: "GIG",
    destino: "FOR",
    intencao: "nacional",
    destinoId: "fortaleza",
    guiaId: "jeri",
    meses: "julho a dezembro",
    resumo:
      "Rio–Fortaleza para quem segue a Jericoacoara ou fica na capital. Confira a tarifa atual no Aviasales.",
  },
  {
    origem: "CGH",
    destino: "SSA",
    intencao: "nacional",
    destinoId: "salvador",
    guiaId: "salvador",
    meses: "setembro a março",
    resumo:
      "Congonhas–Salvador é o trecho doméstico curto para a Bahia. Roteiro no Aonde; preço no parceiro.",
  },
  {
    origem: "POA",
    destino: "MVD",
    intencao: "america-sul",
    destinoId: "montevideu",
    guiaId: "montevideu",
    meses: "o ano todo (rota curta do Sul)",
    resumo:
      "Porto Alegre–Montevidéu é a conexão natural do Sul. Há roteiro; a busca no parceiro aceita as suas datas.",
  },
  {
    origem: "BSB",
    destino: "SSA",
    intencao: "nacional",
    destinoId: "salvador",
    guiaId: "salvador",
    meses: "setembro a março",
    resumo:
      "Brasília–Salvador cobre quem sai do Centro-Oeste rumo à Bahia. Sem preço inventado nesta página.",
  },
  {
    origem: "GRU",
    destino: "JFK",
    intencao: "internacional",
    destinoId: "nova-york",
    meses: "abril a junho e setembro a novembro",
    resumo:
      "São Paulo–Nova York (JFK) é hub do nordeste americano. Visto americano à parte; a passagem você vê no parceiro.",
  },
  {
    origem: "GIG",
    destino: "LIS",
    intencao: "internacional",
    destinoId: "lisboa",
    meses: "março a maio e setembro a novembro",
    resumo:
      "Rio–Lisboa é a ponte atlântica clássica saindo do Galeão. Compare ida e volta no Aviasales — aqui só a rota.",
  },
  {
    origem: "CNF",
    destino: "SSA",
    intencao: "nacional",
    destinoId: "salvador",
    guiaId: "salvador",
    meses: "setembro a março",
    resumo:
      "Belo Horizonte–Salvador liga Minas à Bahia. Use o roteiro do Aonde e a busca do parceiro para a tarifa do dia.",
  },
  {
    origem: "GRU",
    destino: "CJC",
    intencao: "america-sul",
    guiaId: "atacama",
    // Calama e so o aeroporto: ninguem se hospeda la para o Atacama. O CTA de
    // hospedagem (e o ?destino= do Hotellook) usa a base do roteiro.
    hospedagem: "San Pedro de Atacama",
    meses: "abril a novembro (deserto mais seco)",
    resumo:
      "Calama (CJC) é a porta aérea do Atacama. Há roteiro; compare também via Santiago (SCL) no parceiro.",
  },
]);

const POR_SLUG = new Map(ROTAS_EVERGREEN.map((r) => [slugDaRota(r.origem, r.destino), r]));

/** "GRU"+"MCO" → "gru-mco" (path /voos/gru-mco). */
export function slugDaRota(origem, destino) {
  return `${String(origem || "").toLowerCase()}-${String(destino || "").toLowerCase()}`;
}

/** Path canonico da pagina da rota. */
export function hrefRota(origem, destino) {
  const o = String(origem || "").toUpperCase();
  const d = String(destino || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(o) || !/^[A-Z]{3}$/.test(d)) return "";
  return `/voos/${slugDaRota(o, d)}`;
}

/** Resolve /voos/gru-mco → entrada do catalogo, ou null. */
export function rotaPorSlug(slug) {
  if (!slug || typeof slug !== "string") return null;
  return POR_SLUG.get(slug.trim().toLowerCase()) || null;
}

export function listarRotas({ intencao } = {}) {
  if (!intencao) return [...ROTAS_EVERGREEN];
  return ROTAS_EVERGREEN.filter((r) => r.intencao === intencao);
}

/** Cidade de exibicao: mapa IATA, senao o proprio codigo. */
export function rotuloCidade(iata) {
  return cidadeDoIata(iata) || String(iata || "").toUpperCase();
}

/** Guia editorial ligado a rota, se existir no catalogo. */
export function guiaDaRota(rota) {
  if (!rota || !rota.guiaId) return null;
  return GUIDE_LIST.find((g) => g.id === rota.guiaId) || null;
}

/** Titulo curto para <title>, H1 e OG. */
export function tituloDaRota(rota) {
  if (!rota) return "";
  return `Passagens ${rotuloCidade(rota.origem)} → ${rotuloCidade(rota.destino)}`;
}

/** Meta description sem preco nem urgencia. */
export function descricaoDaRota(rota) {
  if (!rota) return "";
  const base = `${rotuloCidade(rota.origem)} (${rota.origem}) para ${rotuloCidade(rota.destino)} (${rota.destino}).`;
  return `${base} Compare o preço atual no Aviasales pelo Aonde. ${rota.resumo}`.slice(0, 160);
}

/** /saida/voo com datas sugeridas a partir de hoje (produto). */
export function hrefBuscaParceiro(origem, destino, hoje, pagina = "") {
  const o = String(origem || "").toUpperCase();
  const d = String(destino || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(o) || !/^[A-Z]{3}$/.test(d)) return "";
  const { ida, volta } = datasSugeridas(diaProduto(hoje || new Date()));
  const params = { origem: o, destino: d };
  // Sem datas validas (dia extremo), a busca abre sem datas; nunca "null".
  if (ida && volta) Object.assign(params, { ida, volta });
  if (typeof pagina === "string" && /^\/[A-Za-z0-9/_-]{0,80}$/.test(pagina)) params.pagina = pagina;
  return `/saida/voo?${new URLSearchParams(params)}`;
}

/** Card de rota SEM preco — aponta para a pagina /voos/... (SEO) . */
export function cartaoRotaHtml(rota, { classe = "" } = {}) {
  if (!rota) return "";
  const href = hrefRota(rota.origem, rota.destino);
  if (!href) return "";
  const de = rotuloCidade(rota.origem);
  const para = rotuloCidade(rota.destino);
  return (
    `<a class="rota-card${classe ? ` ${escapeHtml(classe)}` : ""}" href="${escapeHtml(href)}">` +
    `<span class="rota-card-k">${escapeHtml(rota.origem)} → ${escapeHtml(rota.destino)}</span>` +
    `<strong class="rota-card-tit">${escapeHtml(de)} → ${escapeHtml(para)}</strong>` +
    `<span class="rota-card-txt">${escapeHtml(rota.resumo)}</span>` +
    `<span class="rota-card-cta">Ver a rota e pesquisar preço →</span>` +
    `</a>`
  );
}

/** Grade das rotas evergreen (home, /ofertas vazio, indice). */
export function gradeRotasHtml(rotas, { titulo, sub, max = 8 } = {}) {
  const lista = (Array.isArray(rotas) ? rotas : []).slice(0, max);
  if (!lista.length) return "";
  const cards = lista.map((r) => cartaoRotaHtml(r)).join("");
  return (
    `<section class="rotas-ever" aria-labelledby="rotas-ever-h">` +
    (titulo ? `<h2 id="rotas-ever-h" class="rotas-ever-h">${escapeHtml(titulo)}</h2>` : `<h2 id="rotas-ever-h" class="so-leitor">Rotas para pesquisar</h2>`) +
    (sub ? `<p class="rotas-ever-sub">${escapeHtml(sub)}</p>` : "") +
    `<div class="rotas-ever-grid">${cards}</div>` +
    `<p class="rotas-ever-mais"><a href="/voos">Ver todas as rotas →</a></p>` +
    `</section>`
  );
}
