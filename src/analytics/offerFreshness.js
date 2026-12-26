// Saude do feed de ofertas: quantos achados ainda valem hoje (fuso do produto,
// America/Sao_Paulo) e em quantos dias o feed esvazia se ninguem publicar nada.
//
// Mesma regra do feed curado (src/offers/emptyFeed.js): store publicada +
// catalogo editorial via offersParaEscolha, ida via src/offerDeparture.js.
// Sem PII: so contagens e datas de ida.

import { diaProduto, idaDaOferta, ofertaEncerrada } from "../offerDeparture.js";
import { offersParaEscolha } from "../offers/elegibilidade.js";
import { listOffers } from "../store/offersStore.js";
import { OFFERS as CONTENT_OFFERS } from "../render/aondeContent.js";

const DIA_MS = 86_400_000;
const DIAS_AVISO = 7;

const ISO_DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * True para "AAAA-MM-DD" que existe no calendario. "2026-02-31" e false:
 * `new Date("2026-02-31")` rola para marco em silencio, entao a forma da
 * string nao basta.
 */
export function diaIsoValido(valor) {
  const m = ISO_DIA.exec(typeof valor === "string" ? valor.trim() : "");
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/**
 * Referencia utilizavel: Date valida, instante finito, ou string que seja um
 * dia ISO real ou um instante parseavel. Dia ISO inexistente ("2026-02-31")
 * e lixo sao recusados (a fonte seguinte vale) em vez de rolar de mes.
 */
function referenciaValida(v) {
  if (v === undefined || v === null || v === "") return false;
  if (v instanceof Date) return !Number.isNaN(v.getTime());
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string") {
    const s = v.trim();
    if (!s) return false;
    if (ISO_DIA.test(s)) return diaIsoValido(s);
    return Number.isFinite(Date.parse(s));
  }
  return false;
}

/** Dia de referencia: hoje > agora > NOW > AONDE_TEST_NOW > relogio (o primeiro valido). */
function resolverHoje({ hoje, agora } = {}) {
  for (const v of [hoje, agora, process.env.NOW, process.env.AONDE_TEST_NOW]) {
    if (referenciaValida(v)) return diaProduto(typeof v === "string" ? v.trim() : v);
  }
  return diaProduto(new Date());
}

function diasEntre(deIso, ateIso) {
  return Math.round((Date.parse(`${ateIso}T00:00:00Z`) - Date.parse(`${deIso}T00:00:00Z`)) / DIA_MS);
}

/**
 * @param {{ storeOffers?: object[], editoriais?: object[], agora?: Date|string, hoje?: Date|string }} [opts]
 * @returns {{ ok: true, hoje: string, status: "ok"|"warning"|"empty", total: number,
 *   ativas: number, expiradas: number, semData: number, menorIdaAtiva: string|null,
 *   ultimaIdaAtiva: string|null, diasAteEsvaziar: number|null }}
 */
export function avaliarSaudeOfertas({ storeOffers, editoriais, agora, hoje } = {}) {
  const dia = resolverHoje({ hoje, agora });
  const pool = offersParaEscolha(storeOffers || [], editoriais || []);

  let ativas = 0;
  let expiradas = 0;
  let semData = 0;
  let menorIdaAtiva = null;
  let ultimaIdaAtiva = null;

  for (const offer of pool) {
    if (!offer) continue;
    const ida = idaDaOferta(offer, dia);
    if (!ida) semData += 1;
    if (ofertaEncerrada(offer, dia)) {
      expiradas += 1;
      continue;
    }
    ativas += 1;
    if (ida) {
      if (!menorIdaAtiva || ida < menorIdaAtiva) menorIdaAtiva = ida;
      if (!ultimaIdaAtiva || ida > ultimaIdaAtiva) ultimaIdaAtiva = ida;
    }
  }

  // Oferta sem data de ida nunca encerra (ofertaEncerrada), entao com uma
  // delas ativa o feed nao esvazia sozinho: a ultima ida datada nao serve de
  // prazo. Nesse caso diasAteEsvaziar = null (semData diz quantas sao).
  let diasAteEsvaziar;
  if (ativas === 0) diasAteEsvaziar = 0;
  else if (semData > 0) diasAteEsvaziar = null;
  else if (ultimaIdaAtiva) diasAteEsvaziar = Math.max(0, diasEntre(dia, ultimaIdaAtiva) + 1);
  else diasAteEsvaziar = null;

  let status = "ok";
  if (ativas === 0) status = "empty";
  else if (diasAteEsvaziar !== null && diasAteEsvaziar < DIAS_AVISO) status = "warning";

  return {
    ok: true,
    hoje: dia,
    status,
    total: pool.length,
    ativas,
    expiradas,
    semData,
    menorIdaAtiva,
    ultimaIdaAtiva,
    diasAteEsvaziar,
  };
}

/**
 * Le o store publicado + catalogo editorial e avalia. Store ausente / ilegivel
 * conta como vazio (nunca derruba quem chamou).
 */
export function saudeOfertasAtual(opts = {}) {
  let storeOffers = [];
  try {
    const lidas = listOffers({ status: "publicada" });
    storeOffers = Array.isArray(lidas) ? lidas : [];
  } catch {
    storeOffers = [];
  }
  const editoriais = Array.isArray(CONTENT_OFFERS) ? CONTENT_OFFERS : [];
  return avaliarSaudeOfertas({ storeOffers, editoriais, ...opts });
}
