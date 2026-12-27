// Saude do feed de ofertas: quantos achados ainda valem hoje (fuso do produto,
// America/Sao_Paulo) e em quantos dias o feed esvazia se ninguem publicar nada.
//
// Mesma regra da pagina /ofertas (src/server.js handleOffersHtml +
// ofertasDoFeed em src/render/htmlRenderer.js): store publicada e real
// (filtrarOfertasReais) e, so quando nao ha nenhuma, o catalogo editorial sem
// os ids bloqueados no store (offersParaEscolha). Ida via src/offerDeparture.js
// sobre o mesmo view-model da pagina. Tarifa vencida (expires_at) conta como
// expirada, e o prazo do feed usa o que vier antes: a ida ou esse vencimento.
// Sem PII: so contagens e datas de ida.

import { diaProduto, idaDaOferta, ultimoDiaDaOferta } from "../offerDeparture.js";
import { offersParaEscolha } from "../offers/elegibilidade.js";
import { filtrarOfertasReais } from "../offers/emptyFeed.js";
import { listOffers } from "../store/offersStore.js";
import { OFFERS as CONTENT_OFFERS } from "../render/aondeContent.js";
import { ofertasDoFeed } from "../render/htmlRenderer.js";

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

const PREFIXO_ISO_DIA = /^(\d{4}-\d{2}-\d{2})(?=[TtZz\s+-]|$)/;

/**
 * Referencia utilizavel: Date valida, instante finito, ou string que seja um
 * dia ISO real ou um instante parseavel. Dia ISO inexistente ("2026-02-31")
 * e lixo sao recusados (a fonte seguinte vale) em vez de rolar de mes — vale
 * tambem para o prefixo de um instante completo: `new Date("2026-02-30T12:00:00Z")`
 * vira 2026-03-02 em silencio, entao o AAAA-MM-DD do inicio e conferido.
 */
export function referenciaValida(v) {
  if (v === undefined || v === null || v === "") return false;
  if (v instanceof Date) return !Number.isNaN(v.getTime());
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string") {
    const s = v.trim();
    if (!s) return false;
    if (ISO_DIA.test(s)) return diaIsoValido(s);
    const prefixo = PREFIXO_ISO_DIA.exec(s);
    if (prefixo && !diaIsoValido(prefixo[1])) return false;
    return Number.isFinite(Date.parse(s));
  }
  return false;
}

/**
 * Referencia: hoje > agora > NOW > AONDE_TEST_NOW > relogio (a primeira valida).
 * `dia` decide a ida; `agora` (instante, ou so o dia quando e o que ha) decide
 * o vencimento da tarifa. `hoje` so-dia aproveita o `agora` recebido.
 */
function resolverReferencia({ hoje, agora } = {}) {
  const limpar = (v) => (typeof v === "string" ? v.trim() : v);
  const fonte = [hoje, agora, process.env.NOW, process.env.AONDE_TEST_NOW].find(referenciaValida);
  const ref = fonte === undefined ? new Date() : limpar(fonte);
  const soDia = typeof ref === "string" && ISO_DIA.test(ref);
  return { dia: diaProduto(ref), agora: soDia && referenciaValida(agora) ? limpar(agora) : ref };
}

function diasEntre(deIso, ateIso) {
  return Math.round((Date.parse(`${ateIso}T00:00:00Z`) - Date.parse(`${deIso}T00:00:00Z`)) / DIA_MS);
}

/**
 * O que a pagina /ofertas mostraria hoje, com as mesmas regras.
 * `storeOffers` e o store INTEIRO (todos os status): rascunho/arquivada
 * bloqueia o texto editorial de mesmo id, como em /ofertas/:id.
 */
function poolDoFeed(storeOffers, editoriais, { dia, agora }) {
  const store = Array.isArray(storeOffers) ? storeOffers : [];
  const base = Array.isArray(editoriais) ? editoriais : [];
  // = publishedLiveOffers() + filtrarOfertasReais em handleOffersHtml.
  const live = filtrarOfertasReais(store.filter((o) => o && o.status === "publicada"));
  // = editoriaisPublicas() em src/server.js.
  const ids = new Set(offersParaEscolha(store, base).map((o) => o.id));
  const editoriaisPublicas = base.filter((o) => o && ids.has(o.id));
  return ofertasDoFeed(live, { hoje: dia, agora, editoriais: editoriaisPublicas });
}

const statusPublicavel = (o) => o && typeof o === "object" && (!o.status || o.status === "publicada");

/**
 * @param {{ storeOffers?: object[], editoriais?: object[], agora?: Date|string|number, hoje?: Date|string }} [opts]
 *   storeOffers: o store inteiro (todos os status), como listOffers().
 * @returns {{ ok: true, hoje: string, status: "ok"|"warning"|"empty", total: number,
 *   ativas: number, expiradas: number, semData: number, menorIdaAtiva: string|null,
 *   ultimaIdaAtiva: string|null, diasAteEsvaziar: number|null }}
 */
export function avaliarSaudeOfertas({ storeOffers, editoriais, agora, hoje } = {}) {
  const referencia = resolverReferencia({ hoje, agora });
  const { dia } = referencia;
  const { fonte, vmsAtivas } = poolDoFeed(storeOffers, editoriais, referencia);

  // total: candidatas da fonte que a pagina usaria (publicaveis); o que nao
  // aparece hoje por data conta como expirada.
  const total = fonte.filter(statusPublicavel).length;
  const ativas = vmsAtivas.length;
  const expiradas = Math.max(0, total - ativas);
  let semData = 0;
  let menorIdaAtiva = null;
  let ultimaIdaAtiva = null;
  let ultimoDiaDoFeed = null;
  let semPrazo = 0;

  for (const vm of vmsAtivas) {
    const ida = idaDaOferta(vm, dia);
    if (ida) {
      if (!menorIdaAtiva || ida < menorIdaAtiva) menorIdaAtiva = ida;
      if (!ultimaIdaAtiva || ida > ultimaIdaAtiva) ultimaIdaAtiva = ida;
    } else {
      semData += 1;
    }
    const ultimoDia = ultimoDiaDaOferta(vm, dia);
    if (!ultimoDia) semPrazo += 1;
    else if (!ultimoDiaDoFeed || ultimoDia > ultimoDiaDoFeed) ultimoDiaDoFeed = ultimoDia;
  }

  // Oferta sem ida nem vencimento de tarifa nunca sai sozinha, entao com uma
  // delas ativa o feed nao esvazia: o prazo das outras nao serve. Nesse caso
  // diasAteEsvaziar = null.
  let diasAteEsvaziar;
  if (ativas === 0) diasAteEsvaziar = 0;
  else if (semPrazo > 0) diasAteEsvaziar = null;
  else diasAteEsvaziar = Math.max(0, diasEntre(dia, ultimoDiaDoFeed) + 1);

  let status = "ok";
  if (ativas === 0) status = "empty";
  else if (diasAteEsvaziar !== null && diasAteEsvaziar < DIAS_AVISO) status = "warning";

  return {
    ok: true,
    hoje: dia,
    status,
    total,
    ativas,
    expiradas,
    semData,
    menorIdaAtiva,
    ultimaIdaAtiva,
    diasAteEsvaziar,
  };
}

/**
 * Le o store inteiro + catalogo editorial e avalia. Store ausente = vazio
 * legitimo. Store corrompido/ilegivel PROPAGA o erro: /ofertas tambem nao
 * renderiza nesse caso e /api/health responde 503, entao contar o catalogo
 * editorial como "ativas" seria mentir. Quem chama decide (503, exit != 0).
 */
export function saudeOfertasAtual(opts = {}) {
  const lidas = listOffers();
  const storeOffers = Array.isArray(lidas) ? lidas : [];
  const editoriais = Array.isArray(CONTENT_OFFERS) ? CONTENT_OFFERS : [];
  return avaliarSaudeOfertas({ storeOffers, editoriais, ...opts });
}
