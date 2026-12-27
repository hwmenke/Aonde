// ---------------------------------------------------------------------------
// CALENDARIO (/calendario e /api/calendario): quando ir e para onde, mes a mes.
//
// Modulo de dominio puro: nao le disco, nao faz rede e nao monta HTML. Quem
// chama entrega as ofertas publicadas do store.
//
// Dois precos diferentes convivem aqui e NUNCA se misturam:
//   - `oferta`: tarifa publicada no store, em real, de ida e volta com as duas
//     datas conhecidas, ida futura e no prazo;
//   - `referencia`: a curva mensal de cada roteiro (`opt.months`), levantada
//     pela curadoria saindo de Sao Paulo (GRU). Nao e tarifa ao vivo e nao muda
//     quando a pessoa troca a origem — toda tela que a exibe precisa dizer isso.
// ---------------------------------------------------------------------------

import { GUIDE_LIST, MONTH_NAMES } from "./aondeContent.js";
import { cidadeDoIata } from "./aeroportos.js";
import { formatBRL } from "./texto.js";
import {
  dataIdaIso,
  diaDaIda,
  diaDe,
  diaProduto,
  idaExplicita,
  instanteDaPartida,
  ofertaEncerrada,
  publicacaoDaOferta,
  voltaExplicita,
} from "../offerDeparture.js";
import { offersParaEscolha } from "../offers/elegibilidade.js";
import { somarDiasIso } from "../flights/consulta.js";
import { idDeOfertaValido } from "../validate.js";

export const ORIGEM_REFERENCIA = "GRU";
export const ORIGENS = ["GRU", "GIG", "BSB", "CNF", "POA", "REC", "SSA", "CWB", "FOR", "FLN"];
export const ORCAMENTO_MIN = 100;
export const ORCAMENTO_MAX = 50000;

export const REGIOES = [
  { id: "nordeste", nome: "Nordeste" },
  { id: "sudeste", nome: "Sudeste" },
  { id: "sul", nome: "Sul" },
  { id: "norte", nome: "Norte" },
  { id: "centro-oeste", nome: "Centro-Oeste" },
  { id: "internacional", nome: "Exterior" },
];

// `noites` = volta - ida. `min`/`max` dizem quais ofertas cabem na faixa. Fim de
// semana ainda exige a noite de sábado para domingo (ver `cabeNaDuracao`).
const FIM_DE_SEMANA = "fim-de-semana";
export const DURACOES = [
  { id: FIM_DE_SEMANA, nome: "Fim de semana", noites: 2, min: 2, max: 3 },
  { id: "semana", nome: "Uma semana", noites: 7, min: 5, max: 9 },
  { id: "quinzena", nome: "Quinze dias", noites: 14, min: 12, max: 16 },
];
export const DIAS_MIN = 3;
export const DIAS_MAX = 30;
const NOITES_PADRAO = 7;

export const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

const ANO_TODO = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// O que o roteiro nao traz em campo proprio.
//   iata:    aeroporto da curva de referencia (o mesmo de `opt.destName`; ha teste)
//   proprio: aeroporto pequeno, ja no destino. Oferta para ele serve a este
//            destino e a nenhum outro: Jericoacoara (JJD) nao e Fortaleza (FOR),
//            Lencois (LEC) nao e Salvador (SSA).
//   epoca:   meses de "Melhor epoca" do `meta` do roteiro
//   dentro/fora: [tag, rotulo] do clima, so com o que o texto do roteiro diz.
//            Sem informacao de clima no roteiro, a tag e null.
const FORA = [null, "Fora da melhor época"];
const BOA = [null, "Melhor época"];
const DESTINOS = {
  portodegalinhas: { iata: "REC", regiao: "nordeste", epoca: [9, 10, 11, 12, 1, 2, 3], dentro: ["sol", "Menos chuva"], fora: ["chuva", "Mais chuva"] },
  salvador: { iata: "SSA", regiao: "nordeste", epoca: [9, 10, 11, 12, 1, 2, 3], dentro: ["sol", "Verão baiano"], fora: FORA },
  noronha: { iata: "FEN", regiao: "nordeste", epoca: [8, 9, 10, 11, 12], dentro: [null, "Mar calmo"], fora: FORA },
  rio: { iata: "GIG", regiao: "sudeste", epoca: [4, 5, 6, 8, 9, 10], dentro: BOA, fora: FORA },
  bariloche: { iata: "BRC", regiao: "internacional", epoca: [7, 8, 9], dentro: ["neve", "Temporada de neve"], fora: [null, "Fora da temporada de neve"] },
  chapada: { iata: "SSA", proprio: "LEC", regiao: "nordeste", epoca: [4, 5, 6, 7, 8, 9, 10], dentro: ["seca", "Seca, trilhas seguras"], fora: FORA },
  foz: { iata: "IGU", regiao: "sul", epoca: ANO_TODO, dentro: [null, "Bom o ano todo"], fora: FORA },
  jeri: { iata: "FOR", proprio: "JJD", regiao: "nordeste", epoca: [7, 8, 9, 10, 11, 12, 1, 2], dentro: BOA, fora: FORA },
  buenosaires: { iata: "EZE", regiao: "internacional", epoca: [3, 4, 5, 9, 10, 11], dentro: BOA, fora: FORA },
  gramado: { iata: "POA", regiao: "sul", epoca: [6, 7, 8, 11, 12], dentro: [null, "Inverno ou Natal Luz"], fora: FORA },
  maceio: { iata: "MCZ", regiao: "nordeste", epoca: [9, 10, 11, 12, 1, 2, 3], dentro: ["sol", "Mar calmo, pouca chuva"], fora: ["chuva", "Mais chuva"] },
  lencois: { iata: "SLZ", regiao: "nordeste", epoca: [6, 7, 8, 9], dentro: ["sol", "Lagoas cheias, pouca chuva"], fora: FORA },
  trancoso: { iata: "BPS", regiao: "nordeste", epoca: [5, 6], dentro: [null, "Clima ainda quente"], fora: FORA },
  ouropreto: { iata: "CNF", regiao: "sudeste", epoca: [4, 5, 6, 7, 8, 9], dentro: BOA, fora: FORA },
  florianopolis: { iata: "FLN", regiao: "sul", epoca: [12, 1, 2, 3], dentro: BOA, fora: FORA },
  paraty: { iata: "GIG", regiao: "sudeste", epoca: [4, 5, 6, 9, 10], dentro: BOA, fora: FORA },
  bonito: { iata: "CGR", proprio: "BYO", regiao: "centro-oeste", epoca: [4, 5, 6, 7, 8, 9, 10], dentro: [null, "Águas mais claras"], fora: FORA },
  veadeiros: { iata: "BSB", regiao: "centro-oeste", epoca: [5, 6, 7, 8, 9], dentro: ["seca", "Seca, trilhas abertas"], fora: FORA },
  manaus: { iata: "MAO", regiao: "norte", epoca: [7, 8, 9, 10, 11], dentro: ["seca", "Seca, praias de rio"], fora: FORA },
  cusco: { iata: "CUZ", regiao: "internacional", epoca: [4, 5, 6, 7, 8, 9, 10], dentro: ["seca", "Época seca"], fora: ["chuva", "Época de chuvas"] },
  atacama: { iata: "CJC", regiao: "internacional", epoca: [4, 5, 9, 10], dentro: BOA, fora: FORA },
  montevideu: { iata: "MVD", regiao: "internacional", epoca: [9, 10, 11, 3, 4, 5], dentro: BOA, fora: FORA },
};

const TEMPORADAS = {
  alta: { tag: "alta", rotulo: "Alta temporada" },
  ombro: { tag: "ombro", rotulo: "Meia temporada" },
  baixa: { tag: "baixa", rotulo: "Baixa temporada" },
};

// Aeroportos da MESMA cidade. Aeroporto de acesso nao entra aqui (ver `proprio`).
const MESMA_CIDADE = [
  ["GRU", "CGH"],
  ["GIG", "SDU"],
  ["CNF", "PLU"],
  ["EZE", "AEP", "BUE"],
];

export function mesmaCidade(a, b) {
  return a === b || MESMA_CIDADE.some((g) => g.includes(a) && g.includes(b));
}

/** "São Paulo (GRU)"; código sem cidade no registro volta sozinho. */
export function rotuloCidade(iata) {
  const cidade = cidadeDoIata(iata);
  return cidade ? `${cidade} (${iata})` : iata;
}

/** Temporada pela posição do mês na curva de preço do próprio destino. */
function temporadaDoMes(curva, indice) {
  const min = Math.min(...curva);
  const max = Math.max(...curva);
  const t = max === min ? 0.5 : (curva[indice] - min) / (max - min);
  return t >= 2 / 3 ? TEMPORADAS.alta : t <= 1 / 3 ? TEMPORADAS.baixa : TEMPORADAS.ombro;
}

/** Roteiros publicados com o que o calendário precisa. Conteúdo estático. */
export const CATALOGO = GUIDE_LIST.filter((g) => DESTINOS[g.id] && g.opt && g.opt.months.length === 12).map((g) => ({
  id: g.id,
  nome: g.breadcrumb,
  curva: g.opt.months,
  ...DESTINOS[g.id],
}));

// ---- Filtros ----------------------------------------------------------------

const MENSAGENS = {
  origem: `Origem inválida. Use um destes códigos: ${ORIGENS.join(", ")}.`,
  mes: "Mês inválido. Use um número inteiro de 1 (janeiro) a 12 (dezembro).",
  orcamento: `Orçamento inválido. Use um número inteiro em reais, de ${ORCAMENTO_MIN} a ${ORCAMENTO_MAX}, sem pontos nem centavos.`,
  regiao: `Região inválida. Use uma destas: ${REGIOES.map((r) => r.id).join(", ")}.`,
  duracao: `Duração inválida. Use ${DURACOES.map((d) => d.id).join(", ")} ou um número inteiro de dias, de ${DIAS_MIN} a ${DIAS_MAX}.`,
};

function inteiroEntre(texto, min, max) {
  if (!/^\d{1,6}$/.test(texto)) return null;
  const n = Number(texto);
  return n >= min && n <= max ? n : null;
}

/**
 * Código de três letras em maiúsculas, ou null. O teste vem ANTES da conversão:
 * "ßa".toUpperCase() é "SSA", e "GıG" vira "GIG".
 */
function lerIata(valor) {
  const texto = String(valor ?? "");
  return /^[A-Za-z]{3}$/.test(texto) ? texto.toUpperCase() : null;
}

const LEITORES = {
  origem: (v) => (ORIGENS.includes(lerIata(v)) ? lerIata(v) : null),
  mes: (v) => inteiroEntre(v, 1, 12),
  orcamento: (v) => inteiroEntre(v, ORCAMENTO_MIN, ORCAMENTO_MAX),
  regiao: (v) => (REGIOES.some((r) => r.id === v) ? v : null),
  duracao: (v) => (DURACOES.some((d) => d.id === v) ? v : inteiroEntre(v, DIAS_MIN, DIAS_MAX)),
};

/**
 * Lê os filtros crus do endereço. Campo vazio é campo ausente (o formulário sem
 * JavaScript manda todos). Campo inválido ou repetido vira erro e fica no padrão
 * em `filtros`: a API responde 400, a página avisa e segue útil.
 *
 * @param {URLSearchParams|object} params
 * @returns {{ok: boolean, erros: {campo: string, mensagem: string}[], filtros: object}}
 */
export function validarFiltros(params) {
  const q = params instanceof URLSearchParams ? params : new URLSearchParams(params || {});
  const filtros = { origem: ORIGEM_REFERENCIA, mes: null, orcamento: null, regiao: null, duracao: null };
  const erros = [];
  for (const campo of Object.keys(filtros)) {
    const valores = q.getAll(campo);
    if (valores.length > 1) {
      erros.push({ campo, mensagem: `Informe "${campo}" uma vez só.` });
      continue;
    }
    if (!valores.length || valores[0] === "") continue;
    const lido = LEITORES[campo](valores[0]);
    if (lido === null) erros.push({ campo, mensagem: MENSAGENS[campo] });
    else filtros[campo] = lido;
  }
  return { ok: erros.length === 0, erros, filtros };
}

/** Endereço compartilhável, sempre na mesma ordem e sem campos vazios. */
export function hrefCalendario(filtros = {}, mudancas = {}) {
  const f = { origem: ORIGEM_REFERENCIA, ...filtros, ...mudancas };
  const q = new URLSearchParams();
  for (const campo of ["origem", "mes", "orcamento", "regiao", "duracao"]) {
    if (f[campo]) q.set(campo, String(f[campo]));
  }
  return `/calendario?${q}`;
}

// ---- Datas (sempre dia de calendário, em UTC) --------------------------------

const pad = (n) => String(n).padStart(2, "0");
const diaDaSemana = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/**
 * Primeiro dia a partir de `iso` que cai num dos `dias` da semana (0 = domingo),
 * ou null se a data não existe ou passa de 9999: sem isso o laço não teria fim.
 */
function proximoDia(iso, dias) {
  let d = iso;
  for (let i = 0; i < 7; i++) {
    const semana = diaDaSemana(d);
    if (Number.isNaN(semana)) return null;
    if (dias.includes(semana)) return d;
    d = somarDiasIso(d, 1);
  }
  return null;
}

// Ida que ainda pega a noite de sábado para domingo com duas noites de viagem.
const IDAS_DE_FIM_DE_SEMANA = [5, 6];

/** Primeira ida possível depois de hoje; no fim de semana, só sexta ou sábado. */
function primeiraIda(aPartirDe, duracao) {
  return duracao === FIM_DE_SEMANA ? proximoDia(aPartirDe, IDAS_DE_FIM_DE_SEMANA) : aPartirDe;
}

/**
 * Doze meses a partir do primeiro que ainda tem partida possível. No último dia
 * do mês isso já é o mês seguinte: não há como sugerir ida futura no atual. Com
 * a duração "fim de semana", também quando o mês não tem mais nenhum.
 */
export function janelaDeMeses(hojeIso, duracao = null) {
  const primeira = primeiraIda(somarDiasIso(hojeIso, 1), duracao);
  const ano = Number(primeira.slice(0, 4));
  const mes = Number(primeira.slice(5, 7));
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((mes - 1 + i) % 12) + 1;
    const a = ano + Math.floor((mes - 1 + i) / 12);
    return { mes: m, ano: a, chave: `${a}-${pad(m)}`, nome: MESES[m - 1], rotulo: `${MONTH_NAMES[m - 1]} ${a}` };
  });
}

function noitesDaDuracao(duracao) {
  if (typeof duracao === "number") return duracao - 1;
  const faixa = DURACOES.find((d) => d.id === duracao);
  return faixa ? faixa.noites : NOITES_PADRAO;
}

/**
 * Ida e volta sugeridas dentro do mês `chave` ("AAAA-MM"). Viagem curta sai na
 * sexta; as outras, na terça ou quarta. Prefere fugir da virada do mês e dar uma
 * semana de antecedência; no fim do mês corrente aceita a partir de amanhã.
 *
 * Fim de semana nunca vira viagem de meio de semana: se o mês não tem mais
 * nenhum, sai o próximo, já no mês seguinte (a matriz nem mostra esse mês, ver
 * `janelaDeMeses`).
 */
export function sugerirDatas(chave, duracao, hojeIso) {
  const noites = noitesDaDuracao(duracao);
  const diasBons = noites <= 3 ? [5] : [2, 3];
  const maior = (a, b) => (a > b ? a : b);
  const folgada = maior(`${chave}-08`, somarDiasIso(hojeIso, 7));
  const cedo = maior(`${chave}-01`, somarDiasIso(hojeIso, 1));
  const ultimoCaso = primeiraIda(cedo, duracao);
  const ida = [proximoDia(folgada, diasBons), proximoDia(cedo, diasBons)].find((d) => d.startsWith(chave)) || ultimoCaso;
  return { ida, volta: somarDiasIso(ida, noites) };
}

/** "14 a 21 jan 2027", "29 jan a 5 fev 2027", "30 dez 2027 a 6 jan 2028". Data ilegível: "". */
export function rotuloDatas(ida, volta) {
  if (!soDiaValido(ida) || !soDiaValido(volta)) return "";
  const partes = (iso) => {
    const [a, m, d] = iso.split("-").map(Number);
    return { a, d, m: MONTH_NAMES[m - 1].toLowerCase() };
  };
  const i = partes(ida);
  const v = partes(volta);
  const comeco = i.a !== v.a ? `${i.d} ${i.m} ${i.a}` : i.m !== v.m ? `${i.d} ${i.m}` : `${i.d}`;
  return `${comeco} a ${v.d} ${v.m} ${v.a}`;
}

/** "14 jan 2027". Data ilegível: "". */
export function rotuloDia(iso) {
  if (!soDiaValido(iso)) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTH_NAMES[m - 1].toLowerCase()} ${a}`;
}

// Página de onde sai o clique, para a atribuição (/saida/... lê `pagina`).
const PAGINA = "/calendario";

/** Saída rastreada do Aonde — nunca o endereço do parceiro direto. */
export function hrefSaidaVoo({ origem, destino, ida, volta }) {
  return `/saida/voo?${new URLSearchParams({ origem, destino, ida, volta, pagina: PAGINA })}`;
}

// ---- Ofertas do store ---------------------------------------------------------

/** O dia ESCRITO ("2027-03-01T23:00:00-03:00" é 1º de março), se existir no calendário. */
function diaEscrito(valor) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ]|$)/.exec(typeof valor === "string" ? valor.trim() : "");
  return m && somarDiasIso(m[1], 0) === m[1] ? m[1] : null;
}

const preenchido = (v) => v !== undefined && v !== null && String(v).trim() !== "";
const soDia = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
const soDiaValido = (v) => soDia(v) && diaDe(v) !== null;

/**
 * Instante em milissegundos. Hora sem fuso é horário de Brasília. Texto ilegível
 * ou dia que não existe dá NaN: `new Date` faria de 30 de fevereiro 2 de março.
 */
function instante(valor) {
  if (typeof valor !== "string") return new Date(valor).getTime();
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?:(Z)|([+-]\d{2}):?(\d{2}))?$/i.exec(valor.trim());
  if (!m || !diaEscrito(m[1])) return NaN;
  return Date.parse(`${m[1]}T${m[2]}${m[3] ? "Z" : m[4] ? `${m[4]}:${m[5]}` : "-03:00"}`);
}

/** As grafias de um mesmo campo de data têm de existir no calendário e concordar. */
function datasCoerentes(...valores) {
  const cheios = valores.filter(preenchido);
  return cheios.every(diaDe) && new Set(cheios.map(diaDe)).size <= 1;
}

/**
 * Ida e volta da tarifa, ou null quando o registro não diz as duas. As duas vêm
 * da mesma fonte: o preço vale para aquela viagem, e o link leva essas datas.
 *
 * A data com ano manda (a regra é a de `diaDaIda`, a mesma da página da oferta).
 * Preenchida e impossível, derruba a oferta em vez de cair no texto. Só com
 * "12–24 out", o ano sai da publicação; sem saber quando foi publicada, a oferta
 * fica de fora, senão voltaria todo ano como se fosse nova.
 */
function itinerarioDaOferta(oferta) {
  if (!datasCoerentes(oferta.ida, oferta.dataIda) || !datasCoerentes(oferta.volta, oferta.dataVolta)) return null;
  const temIda = idaExplicita(oferta);
  if (!temIda && !publicacaoDaOferta(oferta)) return null;
  const ida = diaDaIda(oferta);
  if (!ida) return null;
  const texto = String(oferta.datas || oferta.datas_sugeridas || "");
  const doTexto = dataIdaIso(texto, ida) === ida ? dataIdaIso(texto.split(/[-–—]/)[1], ida) : null;
  const explicita = voltaExplicita(oferta);
  if (!temIda && explicita && explicita !== doTexto) return null;
  const volta = explicita || doTexto;
  return volta && volta >= ida ? { ida, volta } : null;
}

/** Só com o dia, a ida tem de ser depois de hoje; com hora, depois de agora. */
function aindaVaiPartir(oferta, ida, agora, hojeIso) {
  const partida = instanteDaPartida(oferta);
  return partida === null ? ida > hojeIso : ida >= hojeIso && partida > agora.getTime();
}

/** Prazos preenchidos, da curadoria e do fornecedor: vale o que vencer primeiro. */
function prazosDaOferta(oferta) {
  return [oferta.expires_at, oferta.expiresAt, oferta.supplier_expires_at].filter(preenchido);
}

/**
 * True quando algum prazo já passou no instante `agora`. Prazo só com o dia vale
 * até o fim dele no fuso do produto. Prazo preenchido e ilegível conta como
 * vencido: não dá para confirmar a tarifa.
 */
function vencida(oferta, agora) {
  return prazosDaOferta(oferta).some((prazo) =>
    soDia(prazo) ? !diaEscrito(prazo) || prazo.trim() < diaProduto(agora) : !(instante(prazo) > agora.getTime())
  );
}

/** Último instante do dia de hoje no fuso do produto, em milissegundos. */
function fimDoDia(agora) {
  const hoje = diaProduto(agora);
  let dentro = agora.getTime();
  let fora = dentro + 26 * 3600000;
  while (fora - dentro > 1) {
    const meio = Math.floor((dentro + fora) / 2);
    if (diaProduto(new Date(meio)) === hoje) dentro = meio;
    else fora = meio;
  }
  return dentro;
}

/** Registro sem moeda é em real: é a convenção dos antigos (ver `toOffer`). */
function emReal(oferta) {
  return [oferta.moeda, oferta.currency].every((m) => !m || String(m).trim().toUpperCase() === "BRL");
}

/** Só o que dá para reservar, em real, ainda no prazo e com ida futura. Resto: null. */
function lerOferta(oferta, agora, hojeIso) {
  if (!oferta || !idDeOfertaValido(oferta.id) || oferta.status !== "publicada" || oferta.aviasalesBuy === false) return null;
  if (!emReal(oferta) || !Number.isSafeInteger(oferta.preco_centavos) || oferta.preco_centavos <= 0) return null;
  // Partida ilegível em qualquer campo (fuso +25:00, hora 25) também encerra.
  if (ofertaEncerrada(oferta, agora)) return null;
  const origem = lerIata(String(oferta.origem || "").trim());
  const destino = lerIata(String(oferta.destino || "").trim());
  if (!origem || !destino) return null;
  const viagem = itinerarioDaOferta(oferta);
  if (!viagem || !aindaVaiPartir(oferta, viagem.ida, agora, hojeIso) || vencida(oferta, agora)) return null;
  return {
    id: oferta.id,
    precoCentavos: oferta.preco_centavos,
    preco: formatBRL(oferta.preco_centavos),
    origem,
    destino,
    ida: viagem.ida,
    volta: viagem.volta,
    cia: oferta.cia ? String(oferta.cia) : "",
    erroDeTarifa: oferta.is_erro_tarifa === true,
    href: `/ofertas/${encodeURIComponent(oferta.id)}`,
  };
}

/** Com duração pedida, só entra a oferta que cabe nela. Fim de semana é a viagem
 * que passa a noite de sábado para domingo fora, não qualquer uma de 2 noites. */
function cabeNaDuracao(oferta, duracao) {
  if (duracao === null) return true;
  const noites = diasEntre(oferta.ida, oferta.volta);
  if (typeof duracao === "number") return noites === duracao - 1;
  const faixa = DURACOES.find((d) => d.id === duracao);
  if (noites < faixa.min || noites > faixa.max) return false;
  if (duracao !== FIM_DE_SEMANA) return true;
  const domingo = somarDiasIso(proximoDia(oferta.ida, [6]), 1);
  return domingo !== null && domingo <= oferta.volta;
}

// ---- Matriz -------------------------------------------------------------------

/**
 * Aeroporto de chegada de um destino para quem sai de `origem`. Quem já mora na
 * cidade de acesso (Fortaleza, para Jericoacoara) usa o aeroporto do próprio
 * destino, se houver; sem ele, não há voo a sugerir (null).
 */
function chegada(destino, origem) {
  if (!mesmaCidade(destino.iata, origem)) return destino.iata;
  return destino.proprio || null;
}

function montarCelula(destino, mes, filtros, ofertas, hojeIso) {
  const { origem, orcamento, duracao } = filtros;
  const iata = chegada(destino, origem);
  const indice = mes.mes - 1;
  const doMes = ofertas.filter((o) => o.ida.startsWith(mes.chave));
  const melhor = doMes.reduce((a, b) => (a && a.precoCentavos <= b.precoCentavos ? a : b), null);
  // A curva é do trecho até `destino.iata`; para outro aeroporto ela não vale.
  const centavos = destino.curva[indice] * 100;
  const referencia =
    iata === destino.iata
      ? {
          centavos,
          texto: formatBRL(centavos),
          tipo: "referencia-editorial",
          rotulo: `Referência editorial ${ORIGEM_REFERENCIA}–${destino.iata}, ida e volta. Não é tarifa ao vivo.`,
        }
      : null;
  const considerado = melhor
    ? { centavos: melhor.precoCentavos, texto: melhor.preco, fonte: "oferta" }
    : referencia
      ? { centavos: referencia.centavos, texto: referencia.texto, fonte: "referencia" }
      : null;
  const melhorEpoca = destino.epoca.includes(mes.mes);
  const [tag, rotulo] = melhorEpoca ? destino.dentro : destino.fora;
  const dentroDoOrcamento = orcamento === null ? null : !!considerado && considerado.centavos <= orcamento * 100;

  const selos = [];
  if (melhor) selos.push("Oferta no ar");
  if (dentroDoOrcamento) selos.push(melhor ? "Dentro do orçamento" : "Referência dentro do orçamento");
  if (melhorEpoca) selos.push("Melhor época");
  // O selo fala da curva de referência: ao lado do preço de uma oferta, diria que
  // ele é o mais barato do ano sem ninguém ter comparado.
  if (!melhor && referencia && destino.curva[indice] === Math.min(...destino.curva)) selos.push("Mês mais barato");

  // O preço da oferta só vale no trecho e nas datas dela: o link leva os dois.
  const datas = sugerirDatas(mes.chave, duracao, hojeIso);
  const trecho = melhor
    ? { origem: melhor.origem, destino: melhor.destino, ida: melhor.ida, volta: melhor.volta }
    : { origem, destino: iata, ...datas };

  return {
    mes: mes.mes,
    ano: mes.ano,
    chave: mes.chave,
    rotulo: mes.rotulo,
    temporada: temporadaDoMes(destino.curva, indice),
    clima: { tag, rotulo, melhorEpoca },
    ofertasNoAr: doMes.length,
    oferta: melhor,
    referencia,
    considerado,
    dentroDoOrcamento,
    selos,
    // Congonhas em vez de Guarulhos, Jericoacoara em vez de Fortaleza: a oferta
    // pode usar outro aeroporto que o da origem escolhida ou o da linha.
    trecho: {
      origem: trecho.origem,
      destino: trecho.destino,
      outroAeroporto: trecho.origem !== origem || trecho.destino !== iata,
    },
    ida: trecho.ida,
    volta: trecho.volta,
    datas: rotuloDatas(trecho.ida, trecho.volta),
    hrefSaida: hrefSaidaVoo(trecho),
    // Rio e Paraty usam o mesmo aeroporto, e a telemetria junta alvos iguais em
    // 30 s: datas e destino deixam cada célula com um alvo só dela, inclusive
    // quando a pessoa troca a duração e o mês continua o mesmo.
    alvo: `voo:${trecho.origem}-${trecho.destino}:${trecho.ida}:${trecho.volta}:${destino.id}`,
  };
}

const valor = (celula) => (celula.considerado ? celula.considerado.centavos : Infinity);
/** Oferta no ar primeiro; depois, o menor preço. */
const porInteresse = (a, b) => !!b.oferta - !!a.oferta || (valor(a) === valor(b) ? 0 : valor(a) - valor(b));

function resumoDaCelula(linha, celula) {
  return {
    destino: linha.destino.id,
    nome: linha.destino.nome,
    centavos: celula.considerado.centavos,
    texto: celula.considerado.texto,
    fonte: celula.considerado.fonte,
    erroDeTarifa: !!celula.oferta && celula.oferta.erroDeTarifa,
  };
}

/**
 * Os registros que a página da oferta mostraria: sem os ids que também estão
 * guardados como não publicados e, em id repetido, só o primeiro.
 */
function registrosVisiveis(offers) {
  const vistos = new Set();
  return offersParaEscolha(offers, []).filter((o) => !vistos.has(o.id) && vistos.add(o.id));
}

/**
 * @param {object} filtros os de `validarFiltros`
 * @param {{agora?: Date, offers?: object[]}} [opts] `offers`: registros do store,
 *   de preferência todos: o não publicado bloqueia o publicado de mesmo id
 */
export function montarCalendario(filtros, { agora: relogio, offers = [] } = {}) {
  const agora = relogio instanceof Date && !Number.isNaN(relogio.getTime()) ? relogio : new Date();
  const hojeIso = diaProduto(agora);
  const janela = janelaDeMeses(hojeIso, filtros.duracao);
  const noAr = [];
  let validoAte = fimDoDia(agora);
  for (const registro of registrosVisiveis(offers)) {
    const o = lerOferta(registro, agora, hojeIso);
    if (!o || !mesmaCidade(o.origem, filtros.origem) || !cabeNaDuracao(o, filtros.duracao)) continue;
    noAr.push(o);
    // Prazo só com o dia acaba na virada, que já é o teto.
    const prazos = prazosDaOferta(registro).filter((p) => !soDia(p)).map(instante);
    // Um NaN aqui derrubaria a resposta inteira em `toISOString`.
    const instantes = [instanteDaPartida(registro) ?? Infinity, ...prazos].filter((ms) => !Number.isNaN(ms));
    validoAte = Math.min(validoAte, ...instantes);
  }

  const foraDaMatriz = [];
  const linhas = [];
  const idsNaMatriz = new Set();
  for (const destino of CATALOGO) {
    if (filtros.regiao && destino.regiao !== filtros.regiao) continue;
    const iata = chegada(destino, filtros.origem);
    if (!iata) {
      foraDaMatriz.push({ id: destino.id, nome: destino.nome, motivo: `O acesso é por ${rotuloCidade(destino.iata)}, a cidade de onde você sai.` });
      continue;
    }
    const ofertas = noAr.filter(
      (o) => !mesmaCidade(o.destino, filtros.origem) && (mesmaCidade(o.destino, destino.iata) || o.destino === destino.proprio)
    );
    const celulas = janela.map((mes) => montarCelula(destino, mes, filtros, ofertas, hojeIso));
    const candidatas = celulas.filter(
      (c) => (filtros.mes === null || c.mes === filtros.mes) && c.dentroDoOrcamento !== false
    );
    if (!candidatas.length) continue;
    ofertas.forEach((o) => idsNaMatriz.add(o.id));
    linhas.push({
      destino: {
        id: destino.id,
        nome: destino.nome,
        regiao: destino.regiao,
        aeroporto: iata,
        aeroportoRotulo: rotuloCidade(iata),
        guia: `/guias/${encodeURIComponent(destino.id)}`,
      },
      // A célula que representa o destino: a do mês pedido ou a mais interessante.
      destaque: [...candidatas].sort(porInteresse)[0].chave,
      celulas,
    });
  }
  const destacada = (l) => l.celulas.find((c) => c.chave === l.destaque);
  linhas.sort((a, b) => porInteresse(destacada(a), destacada(b)) || a.destino.nome.localeCompare(b.destino.nome, "pt"));

  // Salvador e Chapada dividem as ofertas para SSA: conta cada uma só uma vez.
  const contadas = noAr.filter((o) => idsNaMatriz.has(o.id) && janela.some((m) => o.ida.startsWith(m.chave)));
  // A mais barata em destaque respeita o orçamento; `ofertasNoAr` conta todas.
  const noOrcamento = contadas.filter((o) => filtros.orcamento === null || o.precoCentavos <= filtros.orcamento * 100);

  const medias = janela.map((_, i) => {
    const refs = linhas.map((l) => l.celulas[i].referencia).filter(Boolean);
    return refs.length ? Math.round(refs.reduce((s, r) => s + r.centavos, 0) / refs.length) : null;
  });
  const menorMedia = Math.min(...medias.filter((m) => m !== null));
  const iMelhor = medias.indexOf(menorMedia);

  const meses = janela.map((mes, i) => {
    const baratas = linhas.filter((l) => l.celulas[i].considerado).sort((a, b) => valor(a.celulas[i]) - valor(b.celulas[i]));
    return {
      ...mes,
      emFoco: filtros.mes === mes.mes,
      melhorValor: i === iMelhor,
      mediaReferenciaCentavos: medias[i],
      ofertasNoAr: contadas.filter((o) => o.ida.startsWith(mes.chave)).length,
      maisBarato: baratas.length ? resumoDaCelula(baratas[0], baratas[0].celulas[i]) : null,
    };
  });

  return {
    filtros,
    // Até quando esta resposta vale: a próxima oferta a vencer ou a partir, ou a
    // virada do dia. Quem guarda em cache não pode passar daqui.
    validoAte: new Date(validoAte).toISOString(),
    origensDisponiveis: ORIGENS.map((iata) => ({ iata, cidade: cidadeDoIata(iata) })),
    referencia: {
      origem: ORIGEM_REFERENCIA,
      nota: `Os preços de referência vêm do levantamento editorial do Aonde, ida e volta saindo de ${rotuloCidade(ORIGEM_REFERENCIA)}. Não são tarifas ao vivo e não mudam com a origem escolhida.`,
      temporada: "Alta, meia e baixa temporada saem da curva de preço de referência de cada destino.",
    },
    resumo: {
      melhorMes: iMelhor >= 0 ? { ...janela[iMelhor], mediaReferenciaCentavos: medias[iMelhor] } : null,
      totalDestinos: linhas.length,
      ofertasNoAr: contadas.length,
      tarifaMaisBarata: noOrcamento.reduce((a, b) => (a && a.precoCentavos <= b.precoCentavos ? a : b), null),
    },
    meses,
    matriz: linhas,
    foraDaMatriz,
  };
}
