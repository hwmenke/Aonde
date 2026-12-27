// Rotas evergreen: paginas SEO de alta intencao SEM preco inventado.
//
// Cada entrada e so origem/destino + texto editorial. O CTA abre a busca do
// parceiro via /saida/voo (marker + registro de clique). Quando o catalogo
// editorial de ofertas esta quase vazio, estas rotas mantêm a home e /ofertas
// uteis — e indexaveis — sem fingir um achado com tarifa.

import { AEROPORTO_LOCAL, cidadeDoIata } from "./aeroportos.js";
import { GUIDE_LIST } from "./aondeContent.js";
import { escapeHtml, semAcento } from "./texto.js";
import { datasSugeridas } from "../flights/consulta.js";
import { diaProduto } from "../offerDeparture.js";

/**
 * Catalogo fixo de rotas Brasil/America do Sul (e um pouco alem) com demanda
 * de busca alta. Sem `preco`, `media` nem urgencia. `meses` e orientacao
 * editorial generica ("quando o brasileiro costuma ir"), nao uma janela de
 * tarifa medida. `hospedagem` (opcional) e a cidade onde se dorme quando ela
 * nao e a do aeroporto (CJC/Calama -> San Pedro de Atacama).
 */
const ROTAS_BASE = [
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
];

// --- Metadados factuais para o filtro de /voos --------------------------------
//
// Regiao, pais e visto dependem so do DESTINO. `semVisto` vale para cidadao
// brasileiro em TURISMO e bate com o bloco `entrada` de destinosEvergreen.js:
//   - Brasil: trecho domestico, sem visto.
//   - Argentina, Chile, Peru, Uruguai: Mercosul/associados, sem visto de turismo.
//   - Portugal: Schengen sem visto (ate 90 dias em 180). ETIAS e autorizacao
//     eletronica, nao visto — a pagina do destino ja avisa para acompanhar.
//   - Estados Unidos (MCO, MIA, JFK): exige visto B1/B2; o Brasil nao esta no
//     Visa Waiver Program.

export const REGIOES_ROTAS = Object.freeze([
  Object.freeze({ slug: "brasil", nome: "Brasil" }),
  Object.freeze({ slug: "america-sul", nome: "América do Sul" }),
  Object.freeze({ slug: "america-norte", nome: "América do Norte" }),
  Object.freeze({ slug: "europa", nome: "Europa" }),
]);

const BR = { pais: "Brasil", regiao: "brasil", semVisto: true };
const DESTINO_META = {
  MCO: { pais: "Estados Unidos", regiao: "america-norte", semVisto: false },
  MIA: { pais: "Estados Unidos", regiao: "america-norte", semVisto: false },
  JFK: { pais: "Estados Unidos", regiao: "america-norte", semVisto: false },
  EZE: { pais: "Argentina", regiao: "america-sul", semVisto: true },
  BRC: { pais: "Argentina", regiao: "america-sul", semVisto: true },
  SCL: { pais: "Chile", regiao: "america-sul", semVisto: true },
  CJC: { pais: "Chile", regiao: "america-sul", semVisto: true },
  CUZ: { pais: "Peru", regiao: "america-sul", semVisto: true },
  LIM: { pais: "Peru", regiao: "america-sul", semVisto: true },
  MVD: { pais: "Uruguai", regiao: "america-sul", semVisto: true },
  LIS: { pais: "Portugal", regiao: "europa", semVisto: true },
  REC: BR, SSA: BR, FOR: BR, FLN: BR, IGU: BR, GRU: BR, FEN: BR,
  NAT: BR, MCZ: BR, BPS: BR, MAO: BR,
};

/**
 * Faixa APROXIMADA de tempo no ar (estimativa editorial, nao horario medido),
 * somando os trechos quando a ligacao costuma ter conexao (CUZ via Lima, CJC
 * via Santiago, BRC via Buenos Aires fora da temporada de voo direto, FEN via
 * Recife/Natal). Nao conta espera de conexao — o horario real sai na busca do
 * parceiro. Rotas na borda (GRU–MAO e GRU–SCL, ~4h direto) ficam com rotulo
 * "cerca de" de proposito. POA–MVD tem voo direto curto (~1h45) em alguns dias
 * da semana; nos outros, a conexao alonga a viagem.
 */
export const FAIXAS_TEMPO_VOO = Object.freeze({
  "<4h": "Até cerca de 4h de voo",
  "4-8h": "Cerca de 4h a 8h de voo",
  "8h+": "Cerca de 8h ou mais de voo",
});

const TEMPO_VOO = {
  "gru-mco": "8h+", "gru-mia": "8h+", "gig-mia": "8h+", "gru-jfk": "8h+",
  "gru-lis": "8h+", "gig-lis": "8h+",
  "gru-scl": "4-8h", "gru-brc": "4-8h", "gru-cuz": "4-8h", "gru-lim": "4-8h",
  "gru-cjc": "4-8h", "gru-fen": "4-8h", "poa-mvd": "<4h",
  "gru-eze": "<4h", "gig-eze": "<4h", "gru-mvd": "<4h", "gru-rec": "<4h",
  "gru-ssa": "<4h", "gru-for": "<4h", "gru-fln": "<4h", "cgh-igu": "<4h",
  "gig-ssa": "<4h", "rec-gru": "<4h", "gru-nat": "<4h", "gru-mcz": "<4h",
  "gru-bps": "<4h", "gru-mao": "<4h", "gig-rec": "<4h", "gig-for": "<4h",
  "cgh-ssa": "<4h", "bsb-ssa": "<4h", "cnf-ssa": "<4h",
};

const MESES = [
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** Texto de `meses` sem os parenteses explicativos. */
export function rotuloMelhoresMeses(meses) {
  return String(meses || "").replace(/\s*\([^)]*\)/g, "").trim();
}

/**
 * "setembro a novembro e janeiro" → [9, 10, 11, 1]. So le o que o texto
 * editorial ja diz; "o ano todo" vira os 12 meses.
 */
export function mesesDoTexto(meses) {
  const txt = semAcento(rotuloMelhoresMeses(meses));
  if (/ano todo/.test(txt)) return MESES.map((_, i) => i + 1);
  const out = [];
  const add = (m) => {
    if (m >= 1 && !out.includes(m)) out.push(m);
  };
  for (const parte of txt.split(/\s+e\s+|,/)) {
    const range = parte.match(/([a-z]+)\s+a\s+([a-z]+)/);
    if (range) {
      const a = MESES.indexOf(range[1]) + 1;
      const b = MESES.indexOf(range[2]) + 1;
      if (!a || !b) continue;
      for (let m = a, n = 0; n < 12; n++) {
        add(m);
        if (m === b) break;
        m = (m % 12) + 1;
      }
      continue;
    }
    const um = MESES.indexOf(parte.trim()) + 1;
    if (um) add(um);
  }
  return out;
}

function enriquecer(r) {
  const meta = DESTINO_META[r.destino] || {};
  const regiao = REGIOES_ROTAS.find((x) => x.slug === meta.regiao);
  return Object.freeze({
    ...r,
    pais: meta.pais || "",
    regiao: regiao ? regiao.slug : "",
    regiaoNome: regiao ? regiao.nome : "",
    tempoVoo: TEMPO_VOO[slugDaRota(r.origem, r.destino)] || "",
    semVisto: meta.semVisto === true,
    melhoresMeses: Object.freeze(mesesDoTexto(r.meses)),
  });
}

export const ROTAS_EVERGREEN = Object.freeze(ROTAS_BASE.map(enriquecer));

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

export const INTENCOES_ROTAS = Object.freeze([
  Object.freeze({ slug: "nacional", nome: "Nacional" }),
  Object.freeze({ slug: "america-sul", nome: "América do Sul" }),
  Object.freeze({ slug: "internacional", nome: "Internacional" }),
]);

/** Origens distintas do catalogo, na ordem em que aparecem, com cidade. */
export const ORIGENS_ROTAS = Object.freeze(
  [...new Set(ROTAS_EVERGREEN.map((r) => r.origem))].map((iata) =>
    Object.freeze({ iata, cidade: cidadeDoIata(iata) || iata })
  )
);

/** Texto pesquisavel da rota (sem acento, minusculo): cidade, IATA, pais, regiao, resumo. */
export function palheiroDaRota(r) {
  if (!r) return "";
  return semAcento(
    [
      r.origem,
      rotuloCidade(r.origem),
      AEROPORTO_LOCAL[r.origem] || "",
      r.destino,
      rotuloCidade(r.destino),
      AEROPORTO_LOCAL[r.destino] || "",
      r.pais,
      r.regiaoNome,
    ].join(" ")
  ).replace(/\s+/g, " ");
}

/**
 * Normaliza a querystring de /voos. Valor desconhecido e IGNORADO (nunca
 * vira filtro que esvazia a lista nem chega cru ao HTML).
 */
export function normalizarFiltrosRotas(params = {}) {
  const pega = (k) => {
    const v = typeof params.get === "function" ? params.get(k) : params[k];
    return typeof v === "string" ? v : "";
  };
  const intencao = pega("intencao").trim().toLowerCase();
  const origem = pega("origem").trim().toUpperCase();
  const regiao = pega("regiao").trim().toLowerCase();
  const sv = pega("sem_visto").trim().toLowerCase();
  const q = pega("q")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return {
    intencao: INTENCOES_ROTAS.some((x) => x.slug === intencao) ? intencao : "",
    origem: ORIGENS_ROTAS.some((x) => x.iata === origem) ? origem : "",
    regiao: REGIOES_ROTAS.some((x) => x.slug === regiao) ? regiao : "",
    semVisto: sv === "1" || sv === "true",
    q,
  };
}

/** Algum filtro ativo? (decide canonical x noindex). */
export function filtrosAtivos(f = {}) {
  return Boolean(f.intencao || f.origem || f.regiao || f.semVisto || (f.q && f.q.trim()));
}

/**
 * Lista rotas filtradas. Compativel com o uso antigo `listarRotas({ intencao })`.
 * `q` casa sem acento e sem caixa; com varias palavras, todas precisam aparecer.
 */
export function listarRotas({ intencao, origem, regiao, semVisto, q } = {}) {
  const qLimpa = String(q || "").replace(/[\u0000-\u001f\u007f]/g, " ");
  const termos = semAcento(qLimpa).split(/[^a-z0-9]+/).filter(Boolean);
  return ROTAS_EVERGREEN.filter((r) => {
    if (intencao && r.intencao !== intencao) return false;
    if (origem && r.origem !== String(origem).toUpperCase()) return false;
    if (regiao && r.regiao !== regiao) return false;
    if (semVisto && !r.semVisto) return false;
    if (termos.length) {
      const palavras = palheiroDaRota(r).split(/[^a-z0-9]+/).filter(Boolean);
      if (!termos.every((t) => palavras.some((w) => w.startsWith(t)))) return false;
    }
    return true;
  });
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
