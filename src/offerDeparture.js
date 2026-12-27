// Datas de ida das ofertas editoriais (`OFFERS[].datas`): intervalo pt-BR
// sem ano, tipo "12–24 out" ou "27 set–3 out". A ida e o primeiro dia.
//
// O ano e inferido pelo dia mais proximo de "hoje" no fuso do produto
// (America/Sao_Paulo — o mesmo de `chaveDoDia` em src/daily/dailyPick.js).
// Oferta cuja ida e anterior a hoje esta encerrada.
//
// Quando a oferta diz quando foi publicada, o ano sai da publicacao, nao de
// "hoje" (ver diaDaIda).
//
// `hoje` e injetavel (Date, instante ou "AAAA-MM-DD") para testes
// deterministicos. Intervalo editorial ilegivel nao encerra a oferta; campo de
// partida (`CAMPOS_IDA`) preenchido com data, hora ou fuso invalido encerra.

const FUSO_PRODUTO = process.env.AONDE_TIMEZONE || "America/Sao_Paulo";

const MESES = {
  jan: 1,
  fev: 2,
  mar: 3,
  abr: 4,
  mai: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  set: 9,
  out: 10,
  nov: 11,
  dez: 12,
};

const ISO_DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
// Ida com horario ("2026-12-26T10:00:00-03:00"); o fuso e opcional. Os limites
// de hora (00-23), minuto, segundo e fuso ficam na propria expressao.
const ISO_COM_HORA =
  /^(\d{4}-\d{2}-\d{2})[T ]((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(?:\.(\d+))?)?\s*(?:(Z)|([+-](?:[01]\d|2[0-3]))(?::?([0-5]\d))?)?$/i;

/**
 * Campos que declaram a partida, do canonico (o que o monitor grava, ver
 * src/offerAdapter.js) para os apelidos antigos. A ordem e a precedencia.
 */
export const CAMPOS_IDA = ["ida", "ida_em", "departure_at", "dataIda"];
// Para o horario, `ida_em` vem antes: `ida` do monitor traz so o dia.
const CAMPOS_HORARIO = ["ida_em", "departure_at", "ida", "dataIda"];
// Data e hora sem fuso: o relogio e o do produto, entao o dia escrito ja e o dia
// do produto. Passar por `new Date` usaria o fuso do servidor.
const ISO_SEM_FUSO = /^(\d{4})-(\d{2})-(\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const PARTE_DIA_MES = /^(\d{1,2})(?:\s+([a-zçá-ú]{3,})\.?)?$/i;

function semAcento(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function isoDate(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${y}-${p(m)}-${p(d)}`;
}

/**
 * "Hoje" como AAAA-MM-DD no fuso do produto. String so-dia passa intacta
 * (mesmo contrato de `chaveDoDia`). Data e hora sem fuso valem no fuso do
 * produto, qualquer que seja o do servidor.
 */
export function diaProduto(date = new Date()) {
  if (typeof date === "string") {
    const m = ISO_DIA.exec(date.trim()) || ISO_SEM_FUSO.exec(date.trim());
    if (m) {
      const [, a, mes, dia] = m;
      const valida = new Date(`${a}-${mes}-${dia}T12:00:00Z`);
      if (!Number.isNaN(valida.getTime()) && valida.getUTCDate() === Number(dia)) {
        return `${a}-${mes}-${dia}`;
      }
    }
  }
  let d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) d = new Date();
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: FUSO_PRODUTO,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
}

function mesNumero(raw) {
  if (!raw) return null;
  const chave = semAcento(raw).slice(0, 3).toLowerCase();
  return MESES[chave] || null;
}

function parseDiaMes(parte) {
  if (!parte) return null;
  const m = PARTE_DIA_MES.exec(String(parte).trim());
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = m[2] ? mesNumero(m[2]) : null;
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) return null;
  return { dia, mes };
}

function partesDoIntervalo(datas) {
  const str = String(datas || "").trim().toLowerCase();
  if (!str) return null;
  const [idaRaw, voltaRaw] = str.split(/\s*[-–—]\s*/, 2);
  const ida = parseDiaMes(idaRaw);
  if (!ida) return null;
  if (!ida.mes && voltaRaw) {
    const volta = parseDiaMes(voltaRaw);
    if (volta && volta.mes) ida.mes = volta.mes;
  }
  if (!ida.mes) return null;
  return ida;
}

function anoMaisProximo(mes, dia, hojeIso) {
  const y = Number(hojeIso.slice(0, 4));
  const cands = [y - 1, y, y + 1].map((yy) => isoDate(yy, mes, dia)).filter(Boolean);
  if (!cands.length) return null;
  const t = Date.parse(`${hojeIso}T12:00:00Z`);
  let best = cands[0];
  let bestAbs = Infinity;
  for (const c of cands) {
    const abs = Math.abs(Date.parse(`${c}T12:00:00Z`) - t);
    if (abs < bestAbs) {
      best = c;
      bestAbs = abs;
    }
  }
  return best;
}

/** ISO AAAA-MM-DD da ida, ou null se `datas` nao for um intervalo reconhecivel. */
export function dataIdaIso(datas, hoje = new Date()) {
  const partes = partesDoIntervalo(datas);
  if (!partes) return null;
  const hojeIso = diaProduto(hoje);
  return anoMaisProximo(partes.mes, partes.dia, hojeIso);
}

function textoDatas(offer) {
  if (offer == null) return "";
  if (typeof offer === "string") return offer;
  return offer.datas || offer.datas_sugeridas || "";
}

function isoValido(valor) {
  const m = ISO_DIA.exec(typeof valor === "string" ? valor.trim() : "");
  return m ? isoDate(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

/** Partes de um horario ISO, ou null quando o valor nao traz hora legivel. */
function partesComHora(valor) {
  const m = ISO_COM_HORA.exec(typeof valor === "string" ? valor.trim() : "");
  if (!m) return null;
  const dia = isoValido(m[1]);
  if (!dia) return null;
  const ms = (m[4] || "").slice(0, 3).padEnd(3, "0"); // ".9" = 900 ms
  const local = `${dia}T${m[2]}:${m[3] || "00"}.${ms}`;
  return { dia, local, fuso: m[5] ? "Z" : m[6] ? `${m[6]}:${m[7] || "00"}` : "" };
}

/**
 * Dia AAAA-MM-DD de uma data ISO com ou sem horario, ou null se a data, a hora
 * ou o fuso nao existem. Vale o dia ESCRITO, sem converter fuso: a ida e um dia
 * de calendario no aeroporto de saida.
 */
export function diaDe(valor) {
  const comHora = partesComHora(valor);
  return comHora ? comHora.dia : isoValido(valor);
}

/** Dia da ida declarado nos campos da oferta (ver `CAMPOS_IDA`), ou null. */
export function idaExplicita(offer) {
  if (!offer || typeof offer !== "object") return null;
  for (const campo of CAMPOS_IDA) {
    const dia = diaDe(offer[campo]);
    if (dia) return dia;
  }
  return null;
}

/** Volta informada com ano (`volta` ou `dataVolta`), com a mesma regra da ida. */
export function voltaExplicita(offer) {
  if (!offer || typeof offer !== "object") return null;
  return diaDe(offer.volta) || diaDe(offer.dataVolta);
}

/**
 * Algum campo de partida esta preenchido e nao da para ler? Sem saber quando o
 * voo sai, a oferta conta como encerrada em vez de ficar no ar para sempre.
 */
export function idaIlegivel(offer) {
  if (!offer || typeof offer !== "object") return false;
  return CAMPOS_IDA.some((campo) => {
    const valor = offer[campo];
    if (valor === undefined || valor === null || String(valor).trim() === "") return false;
    return diaDe(valor) === null;
  });
}

/**
 * Horario da ida, quando a oferta traz um. So vale se for do mesmo dia da ida:
 * o upsert do store mescla campos, e um `ida_em` antigo nao pode encerrar uma
 * oferta cuja data a curadoria mudou.
 */
function horarioDaIda(offer) {
  const dia = idaExplicita(offer);
  if (!dia) return null;
  for (const campo of CAMPOS_HORARIO) {
    const partes = partesComHora(offer[campo]);
    if (partes && partes.dia === dia) return partes;
  }
  return null;
}

/** Data e hora de parede no fuso do produto, "AAAA-MM-DDTHH:MM:SS.mmm". */
function horaLocalProduto(date) {
  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO_PRODUTO,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const ms = String(date.getUTCMilliseconds()).padStart(3, "0");
  return `${diaProduto(date)}T${hora}.${ms}`;
}

/**
 * O voo ja saiu, pelo horario exato? null quando nao da para decidir pelo
 * horario (oferta so com a data, ou `agora` so-dia): ai vale a regra por dia.
 * Horario sem fuso e lido no fuso do produto, nao no do servidor.
 */
export function jaPartiuNoHorario(offer, agora = new Date()) {
  const partes = horarioDaIda(offer);
  if (!partes) return null;
  if (typeof agora === "string" && ISO_DIA.test(agora.trim())) return null;
  const instante = new Date(agora);
  if (Number.isNaN(instante.getTime())) return null;
  if (!partes.fuso) return partes.local <= horaLocalProduto(instante);
  return Date.parse(`${partes.local}${partes.fuso}`) <= instante.getTime();
}

/**
 * Instante (ms) da partida, ou null quando a oferta nao diz um horario legivel.
 * Nunca NaN. Horario sem fuso e do fuso do produto, como em jaPartiuNoHorario.
 */
export function instanteDaPartida(offer) {
  const partes = horarioDaIda(offer);
  if (!partes) return null;
  if (partes.fuso) return Date.parse(`${partes.local}${partes.fuso}`);
  const alvo = Date.parse(`${partes.local}Z`);
  let ms = alvo;
  // Duas passadas: a segunda corrige quando o primeiro palpite cai do outro lado
  // de uma mudanca de horario de verao.
  for (let i = 0; i < 2; i++) ms += alvo - Date.parse(`${horaLocalProduto(new Date(ms))}Z`);
  return ms;
}

/**
 * Primeira data de publicacao legivel da oferta (editorial ou do store), ou null.
 * `created_at` vem antes de `updated_at`: o store regrava `updated_at` a cada
 * upsert, e uma edicao tardia faria a oferta velha valer para o ano seguinte.
 */
export function publicacaoDaOferta(offer) {
  if (!offer || typeof offer !== "object") return null;
  const candidatas = [offer.publicadoEm, offer.published_at, offer.created_at, offer.updated_at];
  return candidatas.find((v) => v && !Number.isNaN(new Date(v).getTime())) || null;
}

const FOLGA_PUBLICACAO_DIAS = 90;

/**
 * Dia da ida (AAAA-MM-DD), ou null quando a oferta nao diz. Regra unica: quem
 * decide se a oferta vale, em que mes ela cai e o que mostrar usa esta data.
 *
 * A ida com ano manda. Sem ela, "10–20 ago" nao tem ano, e o mais proximo de
 * hoje engana: meio ano depois da viagem, a oferta velha voltaria como se fosse
 * a do ano seguinte. Por isso o ano sai da publicacao, no fuso do produto. A
 * folga e porque `updated_at` pode ser de semanas depois da viagem; com ela, a
 * ida cai entre uns 3 meses antes e uns 9 meses depois da publicacao.
 */
export function diaDaIda(offer, hoje = new Date()) {
  const explicita = idaExplicita(offer);
  if (explicita) return explicita;
  const publicada = publicacaoDaOferta(offer);
  if (!publicada) return dataIdaIso(textoDatas(offer), hoje);
  const referencia = new Date(`${diaProduto(publicada)}T12:00:00Z`);
  referencia.setUTCDate(referencia.getUTCDate() + FOLGA_PUBLICACAO_DIAS);
  return dataIdaIso(textoDatas(offer), referencia.toISOString().slice(0, 10));
}

/**
 * True quando a ida ja passou: pelo horario, se a oferta tem um e `hoje` e um
 * instante; senao, por dia (estritamente antes de hoje). Partida declarada e
 * ilegivel tambem encerra.
 */
export function ofertaEncerrada(offer, hoje = new Date()) {
  if (idaIlegivel(offer)) return true;
  const partiu = jaPartiuNoHorario(offer, hoje);
  if (partiu !== null) return partiu;
  const ida = diaDaIda(offer, hoje);
  if (!ida) return false;
  return ida < diaProduto(hoje);
}

export function ofertasAtivas(offers, hoje = new Date()) {
  if (!Array.isArray(offers)) return [];
  return offers.filter((o) => !ofertaEncerrada(o, hoje));
}
