// Datas de ida das ofertas editoriais (`OFFERS[].datas`): intervalo pt-BR
// sem ano, tipo "12–24 out" ou "27 set–3 out". A ida e o primeiro dia.
//
// O ano vem, nesta ordem: da ida ISO da oferta (`ida`), da publicacao
// (`publicadoEm`: a primeira ocorrencia do dia/mes a partir dela) ou, sem
// nenhuma das duas, do dia mais proximo de "hoje" no fuso do produto
// (America/Sao_Paulo — o mesmo de `chaveDoDia` em src/daily/dailyPick.js).
// A publicacao importa: so com "o mais proximo de hoje", um achado de agosto de
// 2026 voltaria ao ar em fevereiro de 2027, como se fosse de agosto de 2027.
// Oferta cuja ida e anterior a hoje esta encerrada.
//
// `hoje` e injetavel (Date, instante ou "AAAA-MM-DD") para testes
// deterministicos. Entrada ilegivel nao encerra a oferta.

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
// Ida com horario ("2026-12-26T10:00:00-03:00"); o fuso e opcional.
const ISO_COM_HORA =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(?:(Z)|([+-]\d{2}):?(\d{2}))?$/i;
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
 * (mesmo contrato de `chaveDoDia`).
 */
export function diaProduto(date = new Date()) {
  if (typeof date === "string") {
    const m = ISO_DIA.exec(date.trim());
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
  const volta = parseDiaMes(voltaRaw);
  if (!ida.mes && volta && volta.mes) ida.mes = volta.mes;
  if (!ida.mes) return null;
  return { ...ida, volta: volta ? { dia: volta.dia, mes: volta.mes || ida.mes } : null };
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

/** Primeira ocorrencia de dia/mes em `desdeIso` ou depois (ate 29 fev acha ano bissexto). */
function primeiraOcorrencia(mes, dia, desdeIso) {
  const y = Number(desdeIso.slice(0, 4));
  for (let ano = y; ano <= y + 8; ano++) {
    const iso = isoDate(ano, mes, dia);
    if (iso && iso >= desdeIso) return iso;
  }
  return null;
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
  const local = `${m[1]}T${m[2]}:${m[3] || "00"}`;
  if (!dia || Number.isNaN(Date.parse(`${local}Z`))) return null;
  return { dia, local, fuso: m[4] ? "Z" : m[5] ? `${m[5]}:${m[6]}` : "" };
}

/** Valor com horario legivel (nao so a data)? */
export function temHorario(valor) {
  return partesComHora(valor) !== null;
}

function diaDe(valor) {
  const comHora = partesComHora(valor);
  return comHora ? comHora.dia : isoValido(valor);
}

/** Dia da ida declarado nos campos da oferta (`ida`, `dataIda`, `ida_em`), ou null. */
export function diaDaIdaExplicita(offer) {
  if (!offer || typeof offer !== "object") return null;
  return diaDe(offer.ida) || diaDe(offer.dataIda) || diaDe(offer.ida_em);
}

/**
 * Horario da ida, quando a oferta traz um. So vale se for do mesmo dia da ida:
 * o upsert do store mescla campos, e um `ida_em` antigo nao pode encerrar uma
 * oferta cuja data a curadoria mudou.
 */
function horarioDaIda(offer) {
  const dia = diaDaIdaExplicita(offer);
  if (!dia) return null;
  for (const valor of [offer.ida, offer.dataIda, offer.ida_em]) {
    const partes = partesComHora(valor);
    if (partes && partes.dia === dia) return partes;
  }
  return null;
}

/** Data e hora de parede no fuso do produto, "AAAA-MM-DDTHH:MM:SS". */
function horaLocalProduto(date) {
  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO_PRODUTO,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return `${diaProduto(date)}T${hora}`;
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

/** Ida da oferta em AAAA-MM-DD (ver a ordem no topo do arquivo), ou null. */
export function idaDaOferta(offer, hoje = new Date()) {
  const daOferta = offer && typeof offer === "object" ? offer : {};
  const explicita = diaDaIdaExplicita(daOferta);
  if (explicita) return explicita;
  const partes = partesDoIntervalo(textoDatas(offer));
  if (!partes) return null;
  const publicada = daOferta.publicadoEm ? new Date(daOferta.publicadoEm) : null;
  if (publicada && !Number.isNaN(publicada.getTime())) {
    return primeiraOcorrencia(partes.mes, partes.dia, diaProduto(publicada));
  }
  return anoMaisProximo(partes.mes, partes.dia, diaProduto(hoje));
}

/**
 * Ida e volta em ISO, so quando as duas saem dos dados da oferta. Serve para
 * abrir a busca do parceiro ja nas datas do achado; sem volta legivel, null.
 */
export function periodoDaOferta(offer, hoje = new Date()) {
  const ida = idaDaOferta(offer, hoje);
  if (!ida) return null;
  const explicita = diaDe(offer.volta) || diaDe(offer.dataVolta);
  if (explicita) return explicita > ida ? { ida, volta: explicita } : null;
  const partes = partesDoIntervalo(textoDatas(offer));
  if (!partes || !partes.volta) return null;
  const volta = primeiraOcorrencia(partes.volta.mes, partes.volta.dia, ida);
  return volta && volta > ida ? { ida, volta } : null;
}

/**
 * True quando a ida ja passou: pelo horario, se a oferta tem um e `hoje` e um
 * instante; senao, por dia (estritamente antes de hoje).
 */
export function ofertaEncerrada(offer, hoje = new Date()) {
  const partiu = jaPartiuNoHorario(offer, hoje);
  if (partiu !== null) return partiu;
  const ida = idaDaOferta(offer, hoje);
  if (!ida) return false;
  return ida < diaProduto(hoje);
}

export function ofertasAtivas(offers, hoje = new Date()) {
  if (!Array.isArray(offers)) return [];
  return offers.filter((o) => !ofertaEncerrada(o, hoje));
}
