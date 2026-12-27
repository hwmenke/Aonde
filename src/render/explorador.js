// ---------------------------------------------------------------------------
// EXPLORADOR (/explorar): para onde ir, dado o mês, o orçamento e a origem.
//
// Módulo de domínio puro: não lê disco, não faz rede e não monta HTML. Preço,
// época, duração, voo e hospedagem saem do que cada roteiro já publica em
// `preco`, `meta` e `opt.months`. À mão, aqui, só o que o roteiro não traz em
// campo próprio: o aeroporto, os estilos e o tipo de acesso.
//
// O preço é referência EDITORIAL saindo de São Paulo (GRU). Nunca é tarifa ao
// vivo e não muda quando a pessoa troca a origem — quem exibe precisa dizer isso.
// ---------------------------------------------------------------------------

import { GUIDE_LIST, OFFERS } from "./aondeContent.js";
import { cidadeDoIata } from "./aeroportos.js";
import { partesDaTag } from "./guideLinks.js";
import { formatBRL, formatCentavos, formatMoedaExibicao, semAcento } from "./texto.js";
import { chaveDoDia } from "../daily/dailyPick.js";
import { dataIdaIso, diaDaIda, idaExplicita, ofertaEncerrada, voltaExplicita } from "../offerDeparture.js";
import { formatDateRangePtBr } from "../offerAdapter.js";
import { hrefSaidaOferta, linkAfiliado, moedaDaOferta, viagemAindaVale } from "../offers/elegibilidade.js";
import { somarDiasIso } from "../flights/consulta.js";

export const ORIGEM_REFERENCIA = "GRU";
export const MAX_COMPARAR = 3;
export const ORCAMENTOS = [900, 1300, 2000, 3000];

export const ORIGENS = ["GRU", "GIG", "BSB", "CNF", "SSA", "REC", "FOR", "POA", "CWB", "FLN", "BEL", "MAO", "VCP"].map(
  (iata) => ({ iata, cidade: cidadeDoIata(iata), rotulo: rotuloCidade(iata) })
);

export const ESTILOS = [
  { id: "praia", nome: "Praia" },
  { id: "cidade", nome: "Cidade" },
  { id: "natureza", nome: "Natureza" },
  { id: "neve", nome: "Neve" },
  { id: "historia", nome: "História" },
];

export const ESCOPOS = [
  { id: "todos", nome: "Todos" },
  { id: "nacional", nome: "Brasil" },
  { id: "internacional", nome: "Exterior" },
];

export const ORDENS = [
  { id: "recomendado", nome: "Recomendados" },
  { id: "menor-preco", nome: "Menor preço" },
  { id: "voo-curto", nome: "Voo mais curto" },
];

export const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const MESES_CURTOS = MESES.map((m) => m.slice(0, 3));

// `iata` é o aeroporto da referência de preço do roteiro (o mesmo código de
// `opt.destName`; há teste para isso). `proximo` marca quando ele fica em outra
// cidade e o resto do caminho é por terra. `acessos` são aeroportos menores, já
// perto do destino: oferta para eles serve a este roteiro e a nenhum outro.
const DESTINOS = {
  portodegalinhas: { iata: "REC", proximo: true, estilos: ["praia", "historia"], base: "2 noites em Recife + 2 noites em Porto de Galinhas" },
  salvador: { iata: "SSA", estilos: ["cidade", "historia", "praia"] },
  noronha: { iata: "FEN", estilos: ["praia", "natureza"] },
  rio: { iata: "GIG", estilos: ["cidade", "praia"] },
  bariloche: { iata: "BRC", estilos: ["neve", "natureza"] },
  chapada: { iata: "SSA", proximo: true, acessos: ["LEC"], estilos: ["natureza"] },
  foz: { iata: "IGU", estilos: ["natureza"] },
  jeri: { iata: "FOR", proximo: true, acessos: ["JJD"], estilos: ["praia", "natureza"] },
  buenosaires: { iata: "EZE", estilos: ["cidade"] },
  gramado: { iata: "POA", proximo: true, estilos: ["cidade", "natureza"] },
  maceio: { iata: "MCZ", estilos: ["praia"] },
  lencois: { iata: "SLZ", proximo: true, estilos: ["natureza"] },
  trancoso: { iata: "BPS", proximo: true, estilos: ["praia"] },
  ouropreto: { iata: "CNF", proximo: true, estilos: ["historia", "cidade"] },
  florianopolis: { iata: "FLN", estilos: ["praia"] },
  paraty: { iata: "GIG", proximo: true, estilos: ["historia", "praia", "natureza"] },
  bonito: { iata: "CGR", proximo: true, acessos: ["BYO"], estilos: ["natureza"] },
  veadeiros: { iata: "BSB", proximo: true, estilos: ["natureza"] },
  manaus: { iata: "MAO", estilos: ["natureza", "cidade"] },
  cusco: { iata: "CUZ", estilos: ["historia", "natureza"] },
  atacama: { iata: "CJC", proximo: true, estilos: ["natureza"] },
  montevideu: { iata: "MVD", estilos: ["cidade", "historia"] },
};

const PAISES_VIZINHOS = new Set(["Argentina", "Chile", "Peru", "Uruguai"]);

// Códigos da mesma cidade, para casar ofertas. Aeroporto de acesso a um destino
// não entra aqui (Jericoacoara não é Fortaleza): vai em `acessos`, acima.
const MESMA_CIDADE = [
  ["GRU", "CGH"],
  ["GIG", "SDU"],
  ["EZE", "AEP", "BUE"],
];

function mesmaCidadeIata(a, b) {
  return a === b || MESMA_CIDADE.some((grupo) => grupo.includes(a) && grupo.includes(b));
}

/** "São Paulo (GRU)"; código desconhecido volta sozinho, sem cidade inventada. */
export function rotuloCidade(iata) {
  const cidade = cidadeDoIata(iata);
  return cidade ? `${cidade} (${iata})` : String(iata || "");
}

// ---- Leitura dos campos do roteiro ---------------------------------------

const centavosValidos = (centavos) => Number.isSafeInteger(centavos) && centavos > 0;

/** "R$ 1.680" -> 168000. Outra moeda, texto sem valor ou valor impossível -> null. */
export function precoEmCentavos(texto) {
  const centavos = lerReais(texto);
  return centavosValidos(centavos) ? centavos : null;
}

/** O número escrito, sem julgar se é um preço possível; null quando não é real. */
function lerReais(texto) {
  const m = /^R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?$/.exec(String(texto || "").replace(/ /g, " ").trim());
  if (!m) return null;
  return Number(m[1].replace(/\./g, "")) * 100 + Number(m[2] || 0);
}

/**
 * Orçamento digitado, em centavos: "1500", "1.500", "899,99", "R$ 1.500,50" e
 * também "899.99", que é como o número volta no endereço. Ponto seguido de três
 * dígitos é milhar; de um ou dois, é centavo. O resto -> null.
 */
function orcamentoEmCentavos(texto) {
  const m = /^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?$/i.exec(texto);
  return m ? Number(m[1].replace(/\./g, "")) * 100 + Number((m[2] || "").padEnd(2, "0")) : null;
}

// Só o nome curto ou o nome inteiro: "mais claras" não pode virar maio.
const MES_RE = MESES.map((m) => {
  const nome = semAcento(m);
  return `${nome.slice(0, 3)}(?:${nome.slice(3)})?`;
}).join("|");

function mesesDoTrecho(texto) {
  const intervalo = new RegExp(`\\b(${MES_RE})\\b(?:\\s*(?:a|ate|-|–|—)\\s*(${MES_RE})\\b)?`, "g");
  const numero = (nome) => MESES_CURTOS.findIndex((m) => m === nome.slice(0, 3)) + 1;
  const meses = [];
  for (const [, de, ate] of texto.matchAll(intervalo)) {
    const fim = ate ? numero(ate) : numero(de);
    for (let m = numero(de); ; m = (m % 12) + 1) {
      if (!meses.includes(m)) meses.push(m);
      if (m === fim) break;
    }
  }
  return meses;
}

/**
 * Meses (1..12) do texto de "Melhor época", na ordem da temporada:
 * "set a mar" -> [9,10,11,12,1,2,3].
 *
 * O que está entre parênteses costuma ser nota ("vento p/ kite jul–jan"), então
 * só conta quando não há mês fora deles ("inverno (jun–ago) e Natal Luz").
 */
export function mesesDaEpoca(texto) {
  const t = semAcento(texto);
  if (/\bano todo\b/.test(t)) return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  let meses = mesesDoTrecho(t.replace(/\([^)]*\)/g, " "));
  if (!meses.length) meses = mesesDoTrecho(t);
  // O Natal Luz de Gramado passa do fim de outubro a janeiro; contamos só os
  // dois meses inteiros.
  if (/\bnatal luz\b/.test(t)) for (const m of [11, 12]) if (!meses.includes(m)) meses.push(m);
  return meses;
}

/** [9,10,11,12,1,2,3] -> "set–mar"; [4,5,6,8,9,10] -> "abr–jun e ago–out". */
export function rotuloDosMeses(meses) {
  if (meses.length === 12) return "ano todo";
  const trechos = [];
  for (const m of meses) {
    const ultimo = trechos[trechos.length - 1];
    if (ultimo && (ultimo[1] % 12) + 1 === m) ultimo[1] = m;
    else trechos.push([m, m]);
  }
  const nomes = trechos.map(([a, b]) =>
    a === b ? MESES_CURTOS[a - 1] : `${MESES_CURTOS[a - 1]}–${MESES_CURTOS[b - 1]}`
  );
  return listaEm(nomes);
}

function listaEm(nomes) {
  return nomes.length < 2 ? nomes[0] || "" : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/**
 * Minutos de voo desde GRU, ou null quando o roteiro não diz. "4h de estrada"
 * depois do "+" não é voo, e o "~1h" de Noronha é só o último trecho.
 */
function minutosDeVoo({ k, v }) {
  if (/^voo via/i.test(k)) return null;
  const m = /(\d+)h(\d{2})?/.exec(String(v).split("+")[0]);
  return m ? Number(m[1]) * 60 + Number(m[2] || 0) : null;
}

// Reescreve para leitura o texto curto do `meta`: sigla ganha cidade, e
// abreviação ou termo em inglês vira português corrente.
function textoClaro(texto) {
  return String(texto || "")
    .replace(/p\/ kite\b/g, "para kitesurfe")
    .replace(/\btransfer\b/g, "traslado")
    .replace(/\blodge de selva\b/g, "hotel de selva")
    .replace(/^av\. /, "avenida ")
    .replace(/^GRU–/, "até ")
    .replace(/(\()?\b([A-Z]{3})\b/g, (tudo, parentese, codigo) => {
      const cidade = codigo === "LEC" ? "Lençóis" : cidadeDoIata(codigo);
      return cidade && !parentese ? `${cidade} (${codigo})` : tudo;
    });
}

function montarDestino(guia) {
  const destino = DESTINOS[guia.id];
  if (!destino) return null;
  const meta = (chave) => (guia.meta || []).find((m) => chave.test(m.k)) || { k: "", v: "" };
  const epoca = meta(/^(melhor época|temporada)/i).v;
  const voo = meta(/^(voo|acesso)/i);
  const duracao = meta(/^duração/i).v;
  const estilo = meta(/^estilo/i).v;
  const { categoria, regiao } = partesDaTag(guia.tag);
  const meses = mesesDaEpoca(epoca);
  const vooTexto = textoClaro(voo.v);
  return {
    id: guia.id,
    nome: guia.breadcrumb,
    resumo: guia.resumo || "",
    categoria,
    regiao,
    escopo: PAISES_VIZINHOS.has(regiao) ? "internacional" : "nacional",
    estilos: destino.estilos,
    estiloTexto: textoClaro(estilo),
    aeroporto: {
      iata: destino.iata,
      cidade: cidadeDoIata(destino.iata),
      rotulo: rotuloCidade(destino.iata),
      maisProximo: destino.proximo === true,
    },
    referencia: {
      centavos: precoEmCentavos(guia.preco),
      texto: guia.preco,
      origem: ORIGEM_REFERENCIA,
      nota: `referência editorial saindo de ${rotuloCidade(ORIGEM_REFERENCIA)}`,
    },
    referenciaPorMes: ((guia.opt && guia.opt.months) || []).map((reais) => reais * 100),
    epoca: { meses, rotulo: rotuloDosMeses(meses), texto: textoClaro(epoca) },
    voo: {
      texto: /^voo via/i.test(voo.k) ? `via ${vooTexto.replace(" · ", ", ")} no último trecho` : vooTexto,
      minutos: minutosDeVoo(voo),
    },
    duracao: { texto: duracao, dias: Number.parseInt(duracao, 10) || 5 },
    base: destino.base || textoClaro(meta(/^base/i).v),
    foto: { src: guia.heroSrc || "", alt: guia.heroFoto || "", credito: guia.heroCredit || "", creditoHref: guia.heroCreditHref || "" },
    hrefGuia: `/guias/${encodeURIComponent(guia.id)}`,
  };
}

/** Os roteiros publicados, já lidos. Montado uma vez: o conteúdo é estático. */
export const CATALOGO = GUIDE_LIST.map(montarDestino).filter(Boolean);

// ---- Datas ----------------------------------------------------------------

const ANTECEDENCIA_DIAS = 7;

/**
 * Ida e volta (AAAA-MM-DD) na próxima ocorrência do mês. A ida fica pelo menos
 * 7 dias à frente e, sempre que o mês permite, cai numa quinta ou sexta. Uma
 * viagem de 5 dias são 4 noites: ida na quinta, volta na segunda.
 *
 * @param {number} mes 1..12
 * @param {number} [duracaoDias=5]
 * @param {Date|string} [hoje]
 * @returns {{ida: string, volta: string}|null} null quando o mês não existe
 */
export function sugerirDatasParaMes(mes, duracaoDias = 5, hoje = new Date()) {
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) return null;
  const dias = Number.isInteger(duracaoDias) && duracaoDias > 0 ? Math.min(duracaoDias, 30) : 5;
  const minimo = somarDiasIso(chaveDoDia(hoje), ANTECEDENCIA_DIAS);
  const mm = String(mes).padStart(2, "0");
  let ano = Number(minimo.slice(0, 4));
  if (minimo.slice(5, 7) > mm) ano += 1;
  const prefixo = `${ano}-${mm}`;
  // Começa no dia 8 para fugir da virada do mês (Ano-Novo, 1º de maio, Finados).
  const partida = [`${prefixo}-08`, minimo].sort()[1];
  let ida = partida;
  for (let d = partida; d.startsWith(prefixo); d = somarDiasIso(d, 1)) {
    const diaDaSemana = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (diaDaSemana === 4 || diaDaSemana === 5) {
      ida = d;
      break;
    }
  }
  return { ida, volta: somarDiasIso(ida, dias - 1) };
}

/** Sem mês escolhido: a data mais próxima dentro da melhor época do destino. */
function datasDoDestino(destino, mes, hoje) {
  const meses = mes ? [mes] : destino.epoca.meses;
  return meses
    .map((m) => sugerirDatasParaMes(m, destino.duracao.dias, hoje))
    .sort((a, b) => a.ida.localeCompare(b.ida))[0];
}

/** "14 a 18 jan 2027", "29 jan a 2 fev 2027", "30 dez 2027 a 3 jan 2028". */
export function rotuloDatas({ ida, volta }) {
  const [a1, m1, d1] = ida.split("-").map(Number);
  const [a2, m2, d2] = volta.split("-").map(Number);
  const fim = `${d2} ${MESES_CURTOS[m2 - 1]} ${a2}`;
  if (a1 !== a2) return `${d1} ${MESES_CURTOS[m1 - 1]} ${a1} a ${fim}`;
  return m1 === m2 ? `${d1} a ${fim}` : `${d1} ${MESES_CURTOS[m1 - 1]} a ${fim}`;
}

// Página de origem do clique nas saídas rastreadas, como nos links de hotel.
const PAGINA = "/explorar";

/** Saída rastreada do Aonde — nunca o endereço do parceiro direto. */
export function hrefSaidaVoo(origem, destino, { ida, volta }) {
  return `/saida/voo?${new URLSearchParams({ origem, destino, ida, volta, adultos: "1", pagina: PAGINA })}`;
}

// ---- Ofertas ----------------------------------------------------------------

// Prazos da curadoria e do fornecedor, nas grafias que os registros usam. Vale o
// que vencer primeiro.
const CAMPOS_DE_PRAZO = [
  "expires_at", "expiresAt", "valid_until", "validUntil",
  "supplier_expires_at", "supplierExpiresAt", "expira_em", "expiraEm",
];

/** Primeiro instante (ms) depois do dia `dia` (AAAA-MM-DD) no fuso do produto. */
function viradaDoDia(dia) {
  const meiaNoiteUtc = Date.parse(`${dia}T00:00:00Z`);
  let dentro = meiaNoiteUtc - 15 * 3600000;
  let fora = meiaNoiteUtc + 48 * 3600000;
  while (fora - dentro > 1) {
    const meio = Math.floor((dentro + fora) / 2);
    if (chaveDoDia(new Date(meio)) <= dia) dentro = meio;
    else fora = meio;
  }
  return fora;
}

/**
 * Instante (ms) em que o prazo vence. Só o dia vale até o fim dele; hora sem fuso
 * é horário de Brasília, e não o do servidor. Ilegível ou impossível dá NaN.
 */
function fimDoPrazo(valor) {
  if (typeof valor === "number" || valor instanceof Date) return new Date(valor).getTime();
  if (typeof valor !== "string") return NaN;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?:(Z)|([+-]\d{2}):?(\d{2}))?)?$/i.exec(valor.trim());
  // Ida e volta por somarDiasIso: 30 de fevereiro viraria 2 de março.
  if (!m || somarDiasIso(m[1], 0) !== m[1]) return NaN;
  const [, dia, hora, utc, fusoHora, fusoMinuto] = m;
  if (!hora) return viradaDoDia(dia);
  return Date.parse(`${dia}T${hora}${utc ? "Z" : fusoHora ? `${fusoHora}:${fusoMinuto}` : "-03:00"}`);
}

function prazosDaOferta(oferta) {
  return CAMPOS_DE_PRAZO.map((campo) => oferta[campo])
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
    .map(fimDoPrazo);
}

/**
 * True quando todos os prazos preenchidos ainda estão por vencer. Prazo ilegível
 * (NaN) tira a oferta do ar: não dá para confirmar a tarifa.
 */
function dentroDoPrazo(oferta, agora) {
  return prazosDaOferta(oferta).every((fim) => fim > agora);
}

/** `hoje` como instante (ms). Só o dia, sem hora, conta desde o começo dele. */
function instanteDoPedido(hoje, dia) {
  if (typeof hoje === "string" && hoje.trim() === dia) return viradaDoDia(somarDiasIso(dia, -1));
  const ms = new Date(hoje).getTime();
  return Number.isNaN(ms) ? Date.now() : ms;
}

function ofertaNoAr(oferta, dia) {
  return !!(oferta && oferta.id) && viagemAindaVale(oferta, dia) && !ofertaEncerrada(oferta, dia);
}

/**
 * Preço em reais entra em `centavos` e conta para orçamento e ordem. Outra moeda
 * só aparece como texto. Valor impossível (zero, fração de centavo, estouro) é o
 * mesmo que não ter preço.
 */
function precoDaOferta(oferta) {
  const moeda = moedaDaOferta(oferta);
  if (typeof oferta.preco_centavos === "number") {
    const valido = centavosValidos(oferta.preco_centavos);
    return {
      centavos: valido && moeda === "BRL" ? oferta.preco_centavos : null,
      texto: valido ? formatCentavos(oferta.preco_centavos, moeda) : "",
    };
  }
  const emReais = lerReais(oferta.preco);
  if (emReais === null) return { centavos: null, texto: formatMoedaExibicao(oferta.preco) };
  // "R$" no texto com outra moeda no registro: não dá para saber qual vale.
  const centavos = moeda === "BRL" && centavosValidos(emReais) ? emReais : null;
  return { centavos, texto: centavos === null ? "" : formatBRL(centavos) };
}

/**
 * As datas com ano mandam; o texto guardado só fica quando diz o mesmo que elas
 * (há registro com "28 fev–04 mar" para uma viagem de 1 a 5 de março).
 */
function datasDaOferta(oferta) {
  const texto = oferta.datas || oferta.datas_sugeridas || "";
  const ida = idaExplicita(oferta);
  if (!ida) return texto;
  const volta = voltaExplicita(oferta);
  if (!volta || volta < ida) return dataIdaIso(texto, ida) === ida ? texto : formatDateRangePtBr(ida, null);
  const certo = formatDateRangePtBr(ida, volta);
  const semZero = (t) => t.replace(/\b0(?=\d)/g, "");
  return semZero(texto) === semZero(certo) ? texto : certo;
}

function lerOferta(oferta, { origem, mes }, hoje) {
  const ida = diaDaIda(oferta, hoje);
  const mesDaIda = ida ? Number(ida.slice(5, 7)) : null;
  const preco = precoDaOferta(oferta);
  const temParceiro = !!(linkAfiliado(oferta) || oferta.aviasalesUrl);
  return {
    id: oferta.id,
    origem: oferta.origem,
    origemRotulo: rotuloCidade(oferta.origem),
    destinoRotulo: rotuloCidade(oferta.destino),
    daSuaOrigem: mesmaCidadeIata(oferta.origem, origem),
    precoCentavos: preco.centavos,
    precoTexto: preco.texto,
    datas: datasDaOferta(oferta),
    mesDaIda,
    // null sem mês escolhido. Com mês, só `true` conta para orçamento e ordem;
    // oferta sem data legível não conta, porque não sabemos se é daquele mês.
    idaNoMes: mes ? mesDaIda === mes : null,
    // Preço visto numa consulta, sem reserva confirmada no parceiro: aparece
    // como consulta e não conta para orçamento nem ordem.
    soConsulta: oferta.aviasalesBuy === false,
    fontePreco: oferta.fontePreco || oferta.fonte_preco || "",
    fontePrecoEm: oferta.fontePrecoEm || oferta.fonte_preco_em || "",
    cia: oferta.cia || "",
    erroDeTarifa: !!(oferta.erro || oferta.is_erro_tarifa),
    href: temParceiro ? `${hrefSaidaOferta(oferta.id)}?${new URLSearchParams({ pagina: PAGINA })}` : `/ofertas/${encodeURIComponent(oferta.id)}`,
  };
}

/**
 * Oferta no ar para o destino: a do mês escolhido vence; depois, a que dá para
 * reservar; depois, a da origem escolhida; depois, a mais barata.
 */
function ofertaDoDestino(destino, filtros, hoje, ofertasNoAr) {
  const { iata, acessos = [] } = DESTINOS[destino.id];
  const preco = (o) => (o.precoCentavos === null ? Infinity : o.precoCentavos);
  return (
    ofertasNoAr
      .filter((o) => mesmaCidadeIata(o.destino, iata) || acessos.includes(o.destino))
      .map((o) => lerOferta(o, filtros, hoje))
      .sort(
        (a, b) =>
          b.idaNoMes - a.idaNoMes ||
          a.soConsulta - b.soConsulta ||
          b.daSuaOrigem - a.daSuaOrigem ||
          (preco(a) === preco(b) ? 0 : preco(a) - preco(b))
      )[0] || null
  );
}

// ---- Consulta ---------------------------------------------------------------

function lerFiltros(params) {
  const cru = params instanceof URLSearchParams ? Object.fromEntries(params) : params || {};
  const valor = (chave) => String(cru[chave] ?? "").trim();
  const avisos = [];

  const daLista = (chave, lista, padrao, aviso) => {
    const pedido = semAcento(valor(chave));
    if (!pedido) return padrao;
    if (lista.some((item) => item.id === pedido)) return pedido;
    avisos.push(aviso);
    return padrao;
  };

  let origem = valor("origem").toUpperCase() || ORIGEM_REFERENCIA;
  if (!ORIGENS.some((o) => o.iata === origem)) {
    avisos.push(`Não reconhecemos essa cidade de saída. Mostramos os destinos saindo de ${rotuloCidade(ORIGEM_REFERENCIA)}.`);
    origem = ORIGEM_REFERENCIA;
  }

  let mes = "";
  if (valor("mes")) {
    if (/^(0?[1-9]|1[0-2])$/.test(valor("mes"))) mes = Number(valor("mes"));
    else avisos.push("Não reconhecemos esse mês. Mostramos qualquer mês.");
  }

  let orcamento = "";
  if (valor("orcamento")) {
    const centavos = orcamentoEmCentavos(valor("orcamento"));
    if (centavos > 0 && centavos <= 100_000_00) orcamento = centavos / 100;
    else avisos.push("Não reconhecemos esse orçamento. Use só o valor em reais, como 1500. Mostramos qualquer valor.");
  }

  const estilo = daLista("estilo", ESTILOS, "", "Não temos esse estilo de viagem. Mostramos todos os estilos.");
  const escopo = daLista("escopo", ESCOPOS, "todos", "Não reconhecemos essa região. Mostramos Brasil e exterior.");
  const ordenar = daLista("ordenar", ORDENS, "recomendado", "Não reconhecemos essa ordem. Mostramos os recomendados primeiro.");

  const soMelhorEpoca = /^(1|true|on|sim)$/i.test(valor("soMelhorEpoca"));
  if (soMelhorEpoca && !mes) avisos.push("Escolha um mês para ver só os destinos na melhor época.");

  const pedidos = [...new Set(valor("comparar").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean))];
  const validos = pedidos.filter((id) => CATALOGO.some((d) => d.id === id));
  if (validos.length < pedidos.length) avisos.push("Parte dos destinos da comparação não existe no nosso catálogo e ficou de fora.");
  if (validos.length > MAX_COMPARAR) avisos.push(`A comparação aceita até ${MAX_COMPARAR} destinos. Ficamos com os ${MAX_COMPARAR} primeiros.`);

  return {
    filtros: { origem, mes, orcamento, estilo, escopo, ordenar, soMelhorEpoca, comparar: validos.slice(0, MAX_COMPARAR) },
    avisos,
  };
}

function montarResultado(destino, filtros, hoje, ofertasNoAr) {
  const { origem, mes, orcamento } = filtros;
  const { referenciaPorMes, ...publico } = destino;
  const mesmaCidade = mesmaCidadeIata(destino.aeroporto.iata, origem);
  const datas = datasDoDestino(destino, mes, hoje);
  const mesDaIda = Number(datas.ida.slice(5, 7));
  const centavosDoMes = referenciaPorMes[mesDaIda - 1];
  const oferta = mesmaCidade ? null : ofertaDoDestino(destino, filtros, hoje, ofertasNoAr);
  return {
    ...publico,
    precoConsiderado: precoConsiderado(destino, mes, oferta),
    naMelhorEpoca: mes ? destino.epoca.meses.includes(mes) : null,
    // A curva mensal do próprio roteiro, no mês escolhido ou, sem ele, no das
    // datas sugeridas. O preço em destaque costuma ser o de um mês barato;
    // esconder a diferença venderia janeiro pelo preço de junho.
    referenciaNoMes: centavosDoMes && (mes || !mesmaCidade)
      ? {
          mes: mesDaIda,
          centavos: centavosDoMes,
          texto: formatBRL(centavosDoMes),
          acimaDoOrcamento: orcamento !== "" && centavosDoMes > Math.round(orcamento * 100),
        }
      : null,
    mesmaCidade,
    oferta,
    datas: mesmaCidade ? null : { ...datas, rotulo: rotuloDatas(datas) },
    hrefVoo: mesmaCidade ? null : hrefSaidaVoo(origem, destino.aeroporto.iata, datas),
  };
}

/**
 * O valor que decide orçamento e ordem, com a fonte dele:
 * - "mes": a referência do mês escolhido;
 * - "roteiro": sem mês escolhido, o preço em destaque do roteiro;
 * - "oferta": oferta mais barata que a referência, saindo da origem escolhida e,
 *   com mês escolhido, com ida naquele mês. As outras, e as que são só consulta
 *   de preço, aparecem no cartão, mas não fazem o destino caber no orçamento.
 */
function precoConsiderado(destino, mes, oferta) {
  const doMes = mes ? destino.referenciaPorMes[mes - 1] : 0;
  const centavos = doMes || destino.referencia.centavos;
  if (contaNaBusca(oferta) && oferta.daSuaOrigem && oferta.precoCentavos !== null && oferta.precoCentavos < centavos) {
    return { centavos: oferta.precoCentavos, texto: formatBRL(oferta.precoCentavos), fonte: "oferta" };
  }
  return { centavos, texto: formatBRL(centavos), fonte: doMes ? "mes" : "roteiro" };
}

function contaNaBusca(oferta) {
  return !!oferta && oferta.idaNoMes !== false && !oferta.soConsulta;
}

const menorPreco = (r) => r.precoConsiderado.centavos;
const pesoDaOferta = (r) => (contaNaBusca(r.oferta) ? (r.oferta.daSuaOrigem ? 2 : 1) : 0);
const minutosOuFim = (r) => r.voo.minutos ?? Number.MAX_SAFE_INTEGER;

const COMPARADORES = {
  recomendado: (a, b) =>
    Number(b.naMelhorEpoca) - Number(a.naMelhorEpoca) || pesoDaOferta(b) - pesoDaOferta(a) || menorPreco(a) - menorPreco(b),
  "menor-preco": (a, b) => menorPreco(a) - menorPreco(b),
  "voo-curto": (a, b) => minutosOuFim(a) - minutosOuFim(b) || menorPreco(a) - menorPreco(b),
};

/**
 * @param {object|URLSearchParams} params filtros crus, como vieram do endereço
 * @param {{hoje?: Date|string, offers?: object[]}} [opts] `hoje` pode ser um dia
 *   ou um instante (com ele, `expires_at` vence na hora certa); `offers` já conciliadas
 *   com o que está guardado (offersParaEscolha); o padrão é o catálogo editorial
 *
 * `validoAte` (ms) é até quando a resposta vale: o primeiro prazo entre as ofertas
 * no ar ou a virada do dia. Oferta com prazo ilegível não entra na resposta.
 */
export function consultarExplorador(params = {}, { hoje = new Date(), offers = OFFERS } = {}) {
  const dia = chaveDoDia(hoje);
  const { filtros, avisos } = lerFiltros(params);
  const agora = instanteDoPedido(hoje, dia);
  const ofertasNoAr = (Array.isArray(offers) ? offers : [])
    .filter((o) => ofertaNoAr(o, dia))
    .filter((o) => dentroDoPrazo(o, agora));
  const validoAte = Math.min(viradaDoDia(dia), ...ofertasNoAr.flatMap(prazosDaOferta));
  const todos = CATALOGO.map((d) => montarResultado(d, filtros, dia, ofertasNoAr));

  const resultados = todos
    .filter((r) => {
      if (filtros.escopo !== "todos" && r.escopo !== filtros.escopo) return false;
      if (filtros.estilo && !r.estilos.includes(filtros.estilo)) return false;
      if (filtros.orcamento !== "" && menorPreco(r) > Math.round(filtros.orcamento * 100)) return false;
      return !(filtros.soMelhorEpoca && filtros.mes) || r.naMelhorEpoca;
    })
    // Quem já está na cidade não procura passagem para ela: vai para o fim.
    .sort(
      (a, b) =>
        Number(a.mesmaCidade) - Number(b.mesmaCidade) ||
        COMPARADORES[filtros.ordenar](a, b) ||
        a.nome.localeCompare(b.nome, "pt")
    );

  return {
    filtros,
    total: resultados.length,
    resultados,
    comparacao: filtros.comparar.map((id) => todos.find((r) => r.id === id)),
    aviso: avisos.join(" "),
    origens: ORIGENS,
    validoAte,
  };
}

/** Endereço de /explorar com os filtros dados; o que é padrão fica de fora. */
export function hrefExplorar(filtros = {}, mudancas = {}) {
  const f = { ...filtros, ...mudancas };
  const q = [];
  const poe = (chave, valor) => q.push(`${chave}=${encodeURIComponent(valor)}`);
  if (f.origem && f.origem !== ORIGEM_REFERENCIA) poe("origem", f.origem);
  if (f.mes) poe("mes", f.mes);
  if (f.orcamento) poe("orcamento", f.orcamento);
  if (f.escopo && f.escopo !== "todos") poe("escopo", f.escopo);
  if (f.estilo) poe("estilo", f.estilo);
  if (f.ordenar && f.ordenar !== "recomendado") poe("ordenar", f.ordenar);
  if (f.soMelhorEpoca) poe("soMelhorEpoca", 1);
  if (f.comparar && f.comparar.length) q.push(`comparar=${f.comparar.map(encodeURIComponent).join(",")}`);
  return q.length ? `/explorar?${q.join("&")}` : "/explorar";
}
