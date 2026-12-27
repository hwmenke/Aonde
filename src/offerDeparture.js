// Datas de ida das ofertas editoriais (`OFFERS[].datas`): intervalo pt-BR
// sem ano, tipo "12–24 out" ou "27 set–3 out". A ida e o primeiro dia.
//
// O ano vem, nesta ordem: da ida ISO da oferta (`ida`), da publicacao
// (`publicadoEm`, senao `published_at`, `created_at` ou `updated_at`: ver
// idaDaOferta) ou, sem nenhuma delas, do dia mais proximo de "hoje" no fuso do produto
// (America/Sao_Paulo — o mesmo de `chaveDoDia` em src/daily/dailyPick.js).
// A publicacao importa: so com "o mais proximo de hoje", um achado de agosto de
// 2026 voltaria ao ar em fevereiro de 2027, como se fosse de agosto de 2027.
// `created_at` vem antes de `updated_at` porque o monitor regrava a oferta a cada
// rodada: ancorar no update empurraria a ida para o ano seguinte.
// Oferta cuja ida e anterior a hoje esta encerrada.
//
// A tarifa tambem pode vencer antes da ida (CAMPOS_VALIDADE): ver tarifaExpirada.
// `ofertaEncerrada` junta as duas regras; quem decide se a oferta segue no ar
// usa so ela (ou `ofertasAtivas`).
//
// `hoje` e injetavel (Date, instante ou "AAAA-MM-DD") para testes
// deterministicos. Intervalo editorial ilegivel nao encerra a oferta; campo de
// partida (`CAMPOS_IDA`) preenchido com data, hora ou fuso invalido encerra, e
// validade de tarifa ilegivel tambem.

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

/**
 * Dia AAAA-MM-DD que existe no calendario, ou null. So o dia: valor com horario
 * passa por `partesComHora`, que confere tambem a hora e o fuso.
 */
function isoValido(valor) {
  const m = ISO_DIA.exec(typeof valor === "string" ? valor.trim() : "");
  return m ? isoDate(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

/**
 * Primeira data de publicacao legivel da oferta (editorial ou do store), como
 * esta gravada, ou null. `created_at` vem antes de `updated_at`: o store regrava
 * `updated_at` a cada upsert.
 */
export function publicacaoDaOferta(offer) {
  if (!offer || typeof offer !== "object") return null;
  const candidatas = [offer.publicadoEm, offer.published_at, offer.created_at, offer.updated_at];
  return candidatas.find((v) => v && !Number.isNaN(new Date(v).getTime())) || null;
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
export function diaDaIdaExplicita(offer) {
  if (!offer || typeof offer !== "object") return null;
  for (const campo of CAMPOS_IDA) {
    const dia = diaDe(offer[campo]);
    if (dia) return dia;
  }
  return null;
}

/** Nome da mesma regra em /explorar e /calendario. */
export { diaDaIdaExplicita as idaExplicita };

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
  const dia = diaDaIdaExplicita(offer);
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

const FOLGA_PUBLICACAO_DIAS = 90;

/**
 * Ida da oferta em AAAA-MM-DD (ver a ordem no topo do arquivo), ou null. Regra
 * unica: quem decide se a oferta vale, em que mes ela cai e o que mostrar usa
 * esta data.
 *
 * Sem ida com ano, ele sai da publicacao, no fuso do produto, com uma folga:
 * `updated_at` pode ser de semanas depois da viagem, e a oferta velha nao pode
 * virar a do ano seguinte. Com a folga, a ida cai entre uns 3 meses antes e uns
 * 9 meses depois da publicacao.
 */
export function idaDaOferta(offer, hoje = new Date()) {
  const daOferta = offer && typeof offer === "object" ? offer : {};
  const explicita = diaDaIdaExplicita(daOferta);
  if (explicita) return explicita;
  const publicada = publicacaoDaOferta(daOferta);
  if (!publicada) return dataIdaIso(textoDatas(offer), hoje);
  const referencia = new Date(`${diaProduto(publicada)}T12:00:00Z`);
  referencia.setUTCDate(referencia.getUTCDate() + FOLGA_PUBLICACAO_DIAS);
  return dataIdaIso(textoDatas(offer), referencia.toISOString().slice(0, 10));
}

/** Nome da mesma regra em /explorar e /calendario. */
export { idaDaOferta as diaDaIda };

/**
 * Ida e volta em ISO, so quando as duas saem dos dados da oferta. Serve para
 * abrir a busca do parceiro ja nas datas do achado; sem volta legivel, null.
 */
export function periodoDaOferta(offer, hoje = new Date()) {
  const ida = idaDaOferta(offer, hoje);
  if (!ida) return null;
  const explicita = voltaExplicita(offer);
  if (explicita) return explicita > ida ? { ida, volta: explicita } : null;
  const partes = partesDoIntervalo(textoDatas(offer));
  if (!partes || !partes.volta) return null;
  const volta = primeiraOcorrencia(partes.volta.mes, partes.volta.dia, ida);
  return volta && volta > ida ? { ida, volta } : null;
}

/**
 * Ida e volta de "12–24 out" na proxima vez que o intervalo acontece, a partir de
 * `desde` (inclusive). Para janelas de roteiro, que nao tem publicacao.
 */
export function proximoPeriodo(datas, desde = new Date()) {
  const partes = partesDoIntervalo(datas);
  const ida = partes && primeiraOcorrencia(partes.mes, partes.dia, diaProduto(desde));
  return ida ? periodoDaOferta({ datas, ida }) : null;
}

/**
 * True quando a ida ja passou: pelo horario, se a oferta tem um e `hoje` e um
 * instante; senao, por dia (estritamente antes de hoje). Partida declarada e
 * ilegivel tambem encerra.
 */
export function idaPassou(offer, hoje = new Date()) {
  if (idaIlegivel(offer)) return true;
  const partiu = jaPartiuNoHorario(offer, hoje);
  if (partiu !== null) return partiu;
  const ida = idaDaOferta(offer, hoje);
  if (!ida) return false;
  return ida < diaProduto(hoje);
}

/**
 * True quando a oferta saiu do ar: a ida ja passou ou a tarifa venceu. Passe o
 * instante (Date) quando houver: com so o dia, a tarifa que vence hoje ainda vale.
 */
export function ofertaEncerrada(offer, hoje = new Date()) {
  return idaPassou(offer, hoje) || tarifaExpirada(offer, hoje);
}

// Validade da tarifa: da curadoria (expires_at / expira_em / valid_until) ou do parceiro
// (supplier_expires_at, gravado pelo monitor), nas grafias aceitas.
const CAMPOS_VALIDADE = [
  "expires_at",
  "expiresAt",
  "supplier_expires_at",
  "supplierExpiresAt",
  "expira_em",
  "expiraEm",
  "valid_until",
  "validUntil",
];

/**
 * Datas que decidem se a oferta segue no ar, para os adaptadores levarem
 * intactas ao view-model. Vao todos os campos de partida: faltando um, a
 * precedencia muda e o view-model discorda do servidor.
 */
export function datasDeControle(offer) {
  return Object.fromEntries(
    ["published_at", "created_at", "updated_at", ...CAMPOS_IDA, ...CAMPOS_VALIDADE].map((campo) => [campo, offer[campo]])
  );
}

/**
 * Junta o dia da pagina (`hoje`, AAAA-MM-DD) com o relogio (`agora`).
 * `referencia` e o que vai para `ofertaEncerrada`: o instante, quando ele cai
 * em `dia`, ou so o dia (`agora` de outro dia, numa previa, nao serve de
 * relogio). Sem nenhum dos dois, `dia` e "" e nada deve ser filtrado por data.
 */
export function referenciaDeDatas({ hoje, agora } = {}) {
  const instante = agora === undefined || agora === null || agora === "" ? null : new Date(agora);
  const diaDoInstante = instante && !Number.isNaN(instante.getTime()) ? diaProduto(agora) : "";
  const dia = typeof hoje === "string" && ISO_DIA.test(hoje) ? hoje : diaDoInstante;
  return { dia, referencia: diaDoInstante && diaDoInstante === dia ? agora : dia };
}

const HORARIO_VALIDADE = /^[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(?:(z)|([+-]\d{2})(?::?(\d{2}))?)?$/i;

/**
 * Instante (ms) de "AAAA-MM-DD HH:MM[:SS]", ou NaN. Horario sem fuso e de
 * Brasilia (-03:00), seja qual for o fuso do servidor.
 */
function instanteDaValidade(texto) {
  const dia = isoValido(texto.slice(0, 10));
  const m = dia && HORARIO_VALIDADE.exec(texto.slice(10));
  if (!m) return NaN;
  const [, hora, utc, fusoHora, fusoMin] = m;
  const fuso = utc ? "Z" : fusoHora ? `${fusoHora}:${fusoMin || "00"}` : "-03:00";
  return Date.parse(`${dia}T${hora}${fuso}`);
}

/**
 * Le um prazo preenchido: `{ dia, ms }`, ou null se ilegivel. `dia` e o ultimo
 * dia (fuso do produto) em que a tarifa ainda vale; `ms` e o instante exato, ou
 * Infinity quando so ha o dia (vale o dia todo).
 */
function lerPrazo(valor) {
  let ms = NaN;
  if (valor instanceof Date) ms = valor.getTime();
  else if (typeof valor === "number") ms = valor;
  else if (typeof valor === "string") {
    const s = valor.trim();
    if (ISO_DIA.test(s)) {
      const dia = isoValido(s);
      return dia ? { dia, ms: Infinity } : null;
    }
    ms = instanteDaValidade(s);
  }
  // Vencer a meia-noite em ponto e valer ate o fim do dia anterior.
  const ultimo = new Date(ms - 1);
  return Number.isNaN(ultimo.getTime()) ? null : { dia: diaProduto(ultimo), ms };
}

/** Todos os prazos preenchidos da oferta, ja lidos (null = ilegivel). */
function prazosDaTarifa(offer) {
  if (!offer || typeof offer !== "object") return [];
  return CAMPOS_VALIDADE.map((campo) => offer[campo])
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
    .map(lerPrazo);
}

/**
 * Instante (ms) em que a oferta sai do ar pelo relogio: o primeiro prazo ou a
 * partida com horario. Infinity quando so ha dias (ai quem manda e a virada do
 * dia) e NaN com prazo ilegivel. E o teto de cache de quem lista ofertas.
 */
export function instanteDeSaidaDoAr(offer) {
  const prazos = prazosDaTarifa(offer).map((prazo) => (prazo ? prazo.ms : NaN));
  return Math.min(instanteDaPartida(offer) ?? Infinity, ...prazos);
}

/** O prazo legivel que vence primeiro, ou null sem nenhum. */
function validadeDaTarifa(offer) {
  return prazosDaTarifa(offer)
    .filter(Boolean)
    .reduce((a, b) => (a && (a.dia < b.dia || (a.dia === b.dia && a.ms <= b.ms)) ? a : b), null);
}

/**
 * True quando algum prazo da tarifa ja venceu em `agora`: vale o que vencer
 * primeiro. Com um instante a comparacao e exata; com so um dia ("AAAA-MM-DD")
 * ela vence no dia seguinte ao ultimo em que valeu. Prazo ausente ou vazio nao
 * vence a oferta; preenchido e ilegivel vence, porque nao da para confirmar o
 * preco.
 */
export function tarifaExpirada(offer, agora = new Date()) {
  if (prazosDaTarifa(offer).includes(null)) return true;
  const validade = validadeDaTarifa(offer);
  if (!validade) return false;
  if (validade.dia < diaProduto(agora)) return true;
  if (typeof agora === "string" && ISO_DIA.test(agora.trim())) return false;
  return validade.ms <= new Date(agora).getTime();
}

/**
 * Ultimo dia em que a oferta pode aparecer: o da ida ou o da validade da
 * tarifa, o que vier antes. Null quando ela nao tem nenhum dos dois.
 */
export function ultimoDiaDaOferta(offer, hoje = new Date()) {
  const ida = idaDaOferta(offer, hoje);
  const validade = validadeDaTarifa(offer);
  if (!ida || !validade) return ida || (validade && validade.dia);
  return ida < validade.dia ? ida : validade.dia;
}

export function ofertasAtivas(offers, hoje = new Date()) {
  if (!Array.isArray(offers)) return [];
  return offers.filter((o) => !ofertaEncerrada(o, hoje));
}
