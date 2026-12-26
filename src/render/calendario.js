// ---------------------------------------------------------------------------
// CALENDARIO (/calendario e /api/calendario): quando ir e para onde, mes a mes.
//
// Modulo de dominio puro: nao le disco, nao faz rede e nao monta HTML. Quem
// chama entrega as ofertas publicadas do store.
//
// Dois precos diferentes convivem aqui e NUNCA se misturam:
//   - `oferta`: tarifa publicada no store, em real, com ida futura e no prazo;
//   - `referencia`: a curva mensal de cada roteiro (`opt.months`), levantada
//     pela curadoria saindo de Sao Paulo (GRU). Nao e tarifa ao vivo e nao muda
//     quando a pessoa troca a origem — toda tela que a exibe precisa dizer isso.
// ---------------------------------------------------------------------------

import { GUIDE_LIST, MONTH_NAMES } from "./aondeContent.js";
import { cidadeDoIata } from "./aeroportos.js";
import { formatBRL } from "./texto.js";
import { dataIdaIso, diaProduto } from "../offerDeparture.js";
import { somarDiasIso } from "../flights/consulta.js";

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

// `noites` = volta - ida. `min`/`max` dizem quais ofertas cabem na faixa.
export const DURACOES = [
  { id: "fim-de-semana", nome: "Fim de semana", noites: 2, min: 2, max: 3 },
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
  const cidade = cidadeDoIata(iata) || (iata === "LEC" ? "Lençóis" : "");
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

const LEITORES = {
  origem: (v) => (ORIGENS.includes(v.toUpperCase()) ? v.toUpperCase() : null),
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
 * Doze meses a partir do primeiro que ainda tem partida possível. No último dia
 * do mês isso já é o mês seguinte: não há como sugerir ida futura no atual.
 */
export function janelaDeMeses(hojeIso) {
  const amanha = somarDiasIso(hojeIso, 1);
  const ano = Number(amanha.slice(0, 4));
  const mes = Number(amanha.slice(5, 7));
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
 */
export function sugerirDatas(chave, duracao, hojeIso) {
  const noites = noitesDaDuracao(duracao);
  const diasBons = noites <= 3 ? [5] : [2, 3];
  const amanha = somarDiasIso(hojeIso, 1);
  const maior = (a, b) => (a > b ? a : b);
  const inicios = [maior(`${chave}-08`, somarDiasIso(hojeIso, 7)), maior(`${chave}-01`, amanha)];
  let ida = null;
  for (const inicio of inicios) {
    for (let d = inicio; !ida && d.startsWith(chave); d = somarDiasIso(d, 1)) {
      if (diasBons.includes(diaDaSemana(d))) ida = d;
    }
  }
  ida = ida || inicios[1];
  return { ida, volta: somarDiasIso(ida, noites) };
}

/** "14 a 21 jan 2027", "29 jan a 5 fev 2027", "30 dez 2027 a 6 jan 2028". */
export function rotuloDatas(ida, volta) {
  const partes = (iso) => {
    const [a, m, d] = iso.split("-").map(Number);
    return { a, d, m: MONTH_NAMES[m - 1].toLowerCase() };
  };
  const i = partes(ida);
  const v = partes(volta);
  const comeco = i.a !== v.a ? `${i.d} ${i.m} ${i.a}` : i.m !== v.m ? `${i.d} ${i.m}` : `${i.d}`;
  return `${comeco} a ${v.d} ${v.m} ${v.a}`;
}

/** "14 jan 2027". */
export function rotuloDia(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTH_NAMES[m - 1].toLowerCase()} ${a}`;
}

/** Saída rastreada do Aonde — nunca o endereço do parceiro direto. */
export function hrefSaidaVoo({ origem, destino, ida, volta }) {
  return `/saida/voo?${new URLSearchParams({ origem, destino, ida, volta })}`;
}

// ---- Ofertas do store ---------------------------------------------------------

/** O dia ESCRITO ("2027-03-01T23:00:00-03:00" é 1º de março), se existir no calendário. */
function diaEscrito(valor) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ]|$)/.exec(typeof valor === "string" ? valor.trim() : "");
  return m && somarDiasIso(m[1], 0) === m[1] ? m[1] : null;
}

/**
 * Dia da ida. Regra única: decide se a oferta vale, em que mês ela cai e a data
 * do link. A data com ano manda. Sem ela, "10–20 ago" ganha o ano da publicação
 * (de uns 3 meses antes a uns 9 depois), e não o mais próximo de hoje: senão a
 * oferta velha voltaria como se fosse a do ano seguinte.
 */
export function idaDaOferta(oferta, hojeIso) {
  const explicita = diaEscrito(oferta.ida) || diaEscrito(oferta.dataIda);
  if (explicita) return explicita;
  const publicada = [oferta.published_at, oferta.publicadoEm, oferta.updated_at].find(
    (v) => v && !Number.isNaN(new Date(v).getTime())
  );
  const referencia = publicada ? somarDiasIso(diaProduto(publicada), 90) : hojeIso;
  return dataIdaIso(oferta.datas || oferta.datas_sugeridas, referencia);
}

/**
 * Dia da volta, ou null se o registro não diz. Sem campo próprio, vale o fim de
 * "12–24 out", desde que o texto fale da mesma ida: o link tem de levar as datas
 * da tarifa, não uma volta inventada.
 */
function voltaDaOferta(oferta, ida) {
  const explicita = diaEscrito(oferta.volta) || diaEscrito(oferta.dataVolta);
  const texto = String(oferta.datas || oferta.datas_sugeridas || "");
  const volta = explicita || (dataIdaIso(texto, ida) === ida ? dataIdaIso(texto.split(/[-–—]/)[1], ida) : null);
  return volta && volta >= ida ? volta : null;
}

/**
 * True quando `expires_at` já passou no instante `agora`. Prazo só com o dia vale
 * até o fim dele no fuso do produto; hora sem fuso é horário de Brasília. Prazo
 * preenchido e ilegível conta como vencido: não dá para confirmar a tarifa.
 */
function vencida(oferta, agora) {
  const prazo = oferta.expires_at ?? oferta.expiresAt;
  if (prazo === undefined || prazo === null || prazo === "") return false;
  if (typeof prazo === "string" && /^\d{4}-\d{2}-\d{2}$/.test(prazo.trim())) {
    return !diaEscrito(prazo) || prazo.trim() < diaProduto(agora);
  }
  const semFuso = typeof prazo === "string" && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(prazo.trim());
  const fim = new Date(semFuso ? `${prazo.trim().replace(" ", "T")}-03:00` : prazo).getTime();
  return Number.isNaN(fim) || fim <= agora.getTime();
}

/** Registro sem moeda é em real: o monitor busca em BRL e o store não grava o campo. */
function emReal(oferta) {
  return [oferta.moeda, oferta.currency].every((m) => !m || String(m).trim().toUpperCase() === "BRL");
}

/** Só o que dá para reservar, em real, ainda no prazo e com ida futura. Resto: null. */
function lerOferta(oferta, agora, hojeIso) {
  if (!oferta || !oferta.id || oferta.status !== "publicada" || oferta.aviasalesBuy === false) return null;
  if (!emReal(oferta) || !Number.isSafeInteger(oferta.preco_centavos) || oferta.preco_centavos <= 0) return null;
  const origem = String(oferta.origem || "").trim().toUpperCase();
  const destino = String(oferta.destino || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(origem) || !/^[A-Z]{3}$/.test(destino)) return null;
  const ida = idaDaOferta(oferta, hojeIso);
  if (!ida || ida < hojeIso || vencida(oferta, agora)) return null;
  return {
    id: String(oferta.id),
    precoCentavos: oferta.preco_centavos,
    preco: formatBRL(oferta.preco_centavos),
    origem,
    destino,
    ida,
    volta: voltaDaOferta(oferta, ida),
    cia: oferta.cia ? String(oferta.cia) : "",
    erroDeTarifa: oferta.is_erro_tarifa === true,
    href: `/ofertas/${encodeURIComponent(oferta.id)}`,
  };
}

/** Com duração pedida, só entra a oferta cuja duração é conhecida e cabe nela. */
function cabeNaDuracao(oferta, duracao) {
  if (duracao === null) return true;
  if (!oferta.volta) return false;
  const noites = diasEntre(oferta.ida, oferta.volta);
  if (typeof duracao === "number") return noites === duracao - 1;
  const faixa = DURACOES.find((d) => d.id === duracao);
  return noites >= faixa.min && noites <= faixa.max;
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
  if (referencia && destino.curva[indice] === Math.min(...destino.curva)) selos.push("Mês mais barato");

  // O preço da oferta só vale no trecho e nas datas dela: o link leva os dois.
  const datas = sugerirDatas(mes.chave, duracao, hojeIso);
  const trecho = melhor
    ? {
        origem: melhor.origem,
        destino: melhor.destino,
        ida: melhor.ida,
        volta: melhor.volta || somarDiasIso(melhor.ida, noitesDaDuracao(duracao)),
      }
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
    ida: trecho.ida,
    volta: trecho.volta,
    datas: rotuloDatas(trecho.ida, trecho.volta),
    hrefSaida: hrefSaidaVoo(trecho),
    // Rio e Paraty usam o mesmo aeroporto, e a telemetria junta alvos iguais em
    // 30 s: mês e destino no fim deixam cada célula com um alvo só dela.
    alvo: `voo:${trecho.origem}-${trecho.destino}:${mes.chave}:${destino.id}`,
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
  };
}

/**
 * @param {object} filtros os de `validarFiltros`
 * @param {{agora?: Date, offers?: object[]}} [opts] `offers`: registros do store
 */
export function montarCalendario(filtros, { agora = new Date(), offers = [] } = {}) {
  const hojeIso = diaProduto(agora);
  const janela = janelaDeMeses(hojeIso);
  const noAr = (Array.isArray(offers) ? offers : [])
    .map((o) => lerOferta(o, agora, hojeIso))
    .filter((o) => o && mesmaCidade(o.origem, filtros.origem) && cabeNaDuracao(o, filtros.duracao));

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
      tarifaMaisBarata: contadas.reduce((a, b) => (a && a.precoCentavos <= b.precoCentavos ? a : b), null),
    },
    meses,
    matriz: linhas,
    foraDaMatriz,
  };
}
