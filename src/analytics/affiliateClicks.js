// Cliques de afiliado — metrica norte do Aonde (cliques / semana).
//
// Privacidade: grava so parceiro, rota, pagina, alvo e tipo. Sem IP, sem
 // User-Agent, sem e-mail, sem querystring. Arquivo JSONL em
// <AONDE_DATA_DIR>/affiliate_clicks.jsonl. O resumo semanal agrega em memoria.

import { appendFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { getConfig } from "../config.js";
import { resolveDataDir, ensureDir } from "../store/dataDir.js";
import { listOffers } from "../store/offersStore.js";
import { GUIDES, OFFERS as CONTENT_OFFERS } from "../render/aondeContent.js";
import { DESTINOS_EVERGREEN } from "../render/destinosEvergreen.js";
import { ROTAS_EVERGREEN, slugDaRota } from "../render/rotasEvergreen.js";
import { catalogoDescoberta } from "../render/descoberta.js";

const PARCEIROS = new Set(["aviasales", "hotellook", "hurb", "passagens-promo", "awin", "outro"]);
const ALVO_RE = /^[A-Za-z0-9:_-]{1,80}$/;
const ROTA_RE = /^[A-Z]{3}-[A-Z]{3}$/;
const PAGINA_RE = /^\/[A-Za-z0-9/_-]{0,80}$/;
const MAX_LINHAS = 50_000;

// Paginas do site que podem aparecer em porPagina (publico em
// /api/metricas/cliques). Antes qualquer path do Referer passava — um 404 em
// /clients/CPF-12345678909 que clicasse "Hotéis" no menu vazava esse path na
// metrica publica. Agora so secoes conhecidas; o resto vira "" (sem pagina).
const PAGINAS_EXATAS = new Set([
  "/",
  "/hoje",
  "/home",
  "/ofertas",
  "/resultados",
  "/mapa",
  "/guias",
  "/voos",
  "/destinos",
  "/explorar",
  "/calendario",
  "/ajuda",
  "/salvos",
  "/cancelamentos",
  "/privacidade",
  "/termos",
  "/alertas",
]);
// Paginas com slug: so as que existem no catalogo. O formato sozinho nao basta,
// porque /guias/maria-silva (404) tem cara de guia e exporia o nome.
const PAGINAS_DO_CATALOGO = new Set([
  ...Object.keys(GUIDES).map((id) => `/guias/${id}`),
  ...DESTINOS_EVERGREEN.map((d) => `/destinos/${d.id}`),
  ...catalogoDescoberta().hubs.map((h) => `/regioes/${h.slug}`),
  ...ROTAS_EVERGREEN.map((r) => `/voos/${slugDaRota(r.origem, r.destino)}`),
]);

/** Ids de oferta com pagina publica: editoriais + publicadas no store. */
function idsDeOfertasPublicas() {
  const ids = new Set(CONTENT_OFFERS.map((o) => o.id));
  try {
    for (const o of listOffers({ status: "publicada" })) ids.add(o.id);
  } catch {
    /* store ilegivel: ficam so as editoriais */
  }
  return ids;
}

/**
 * True quando `page` e uma pagina que existe no site: secao fixa, entrada do
 * catalogo ou oferta publica.
 * @param {string} page
 * @param {Set<string>} [idsOfertas] ids ja carregados (evita reler o store a
 *   cada registro na agregacao)
 */
export function paginaPublica(page, idsOfertas) {
  if (typeof page !== "string" || !PAGINA_RE.test(page)) return false;
  if (PAGINAS_EXATAS.has(page) || PAGINAS_DO_CATALOGO.has(page)) return true;
  const oferta = /^\/ofertas\/([^/]+)$/.exec(page);
  return !!oferta && (idsOfertas || idsDeOfertasPublicas()).has(oferta[1]);
}

function normalizarPagina(raw, idsOfertas) {
  if (typeof raw !== "string") return "";
  const p = raw.length > 1 ? raw.replace(/\/+$/, "") || "/" : raw;
  return paginaPublica(p, idsOfertas) ? p : "";
}

const HOSTS_DO_SITE = new Set(["aonde.com.br", "www.aonde.com.br", "localhost", "127.0.0.1"]);

/** True quando o Referer veio do proprio site (e nao de um site qualquer). */
function refererDoSite(ref, req) {
  if (ref.protocol !== "https:" && ref.protocol !== "http:") return false;
  if (HOSTS_DO_SITE.has(ref.hostname)) return true;
  const host = req.headers.host;
  if (typeof host === "string" && host.toLowerCase() === ref.host) return true;
  try {
    return new URL(getConfig().siteUrl).host === ref.host;
  } catch {
    return false;
  }
}

function arquivo() {
  return path.join(resolveDataDir(), "affiliate_clicks.jsonl");
}

function inteiroEnv(nome, padrao) {
  const raw = process.env[nome];
  if (raw === undefined || raw === null || String(raw).trim() === "") return padrao;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : padrao;
}

function podar(pathArquivo) {
  let texto = "";
  try {
    texto = readFileSync(pathArquivo, "utf8");
  } catch {
    return;
  }
  const linhas = texto.split("\n").filter(Boolean);
  const teto = inteiroEnv("AONDE_AFFILIATE_CLICKS_MAX_LINES", MAX_LINHAS);
  if (linhas.length <= teto) return;
  writeFileSync(pathArquivo, linhas.slice(-teto).join("\n") + "\n", "utf8");
}

/** Host → parceiro canonico. */
export function parceiroDoUrl(url) {
  if (!url || typeof url !== "string") return "outro";
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "outro";
  }
  if (host === "tp.media" || host.endsWith(".tp.media") || host.includes("aviasales") || host.includes("jetradar")) {
    return "aviasales";
  }
  if (host === "hotellook.com" || host.endsWith(".hotellook.com")) return "hotellook";
  if (host.includes("clubehu") || host.includes("hurb")) return "hurb";
  if (host.includes("parceirospromo") || host.includes("passagenspromo") || host.includes("amopromo")) {
    return "passagens-promo";
  }
  if (host.includes("awin") || host.includes("decolar")) return "awin";
  return "outro";
}

/** "voo:GRU-MCO" ou origem+destino → "GRU-MCO". */
export function rotaDoClique({ alvo = "", origem = "", destino = "" } = {}) {
  const o = String(origem || "").toUpperCase();
  const d = String(destino || "").toUpperCase();
  if (/^[A-Z]{3}$/.test(o) && /^[A-Z]{3}$/.test(d)) return `${o}-${d}`;
  const m = /^voo:([A-Za-z]{3})-([A-Za-z]{3})$/i.exec(String(alvo || ""));
  if (m) return `${m[1].toUpperCase()}-${m[2].toUpperCase()}`;
  return "";
}

/** Path da pagina de origem (?pagina= ou Referer do proprio site). Sem querystring. */
export function paginaDoPedido(req, url) {
  const raw =
    (url && typeof url.searchParams?.get === "function" && (url.searchParams.get("pagina") || url.searchParams.get("from"))) ||
    "";
  const daQuery = normalizarPagina(raw);
  if (daQuery) return daQuery;
  const ref = req && (req.headers?.referer || req.headers?.referrer);
  if (!ref || typeof ref !== "string") return "";
  try {
    const u = new URL(ref);
    return refererDoSite(u, req) ? normalizarPagina(u.pathname) : "";
  } catch {
    /* ignore */
  }
  return "";
}

/**
 * Grava um clique. Rejeita campos estranhos; nunca persiste UA/IP/e-mail.
 * @returns {{ ok: boolean, motivo?: string }}
 */
export function registrarCliqueAfiliado(evento, agora = new Date()) {
  if (!evento || typeof evento !== "object" || Array.isArray(evento)) {
    return { ok: false, motivo: "ignorado" };
  }
  const partner = String(evento.partner || "outro");
  if (!PARCEIROS.has(partner)) return { ok: false, motivo: "parceiro" };
  const route = String(evento.route || "");
  if (route && !ROTA_RE.test(route)) return { ok: false, motivo: "rota" };
  const pageRaw = String(evento.page || "");
  if (pageRaw && !PAGINA_RE.test(pageRaw)) return { ok: false, motivo: "pagina" };
  // Path desconhecido nao derruba o clique: so nao vira pagina publica.
  const page = normalizarPagina(pageRaw);
  const alvo = evento.alvo === undefined || evento.alvo === null ? "" : String(evento.alvo);
  if (alvo && !ALVO_RE.test(alvo)) return { ok: false, motivo: "alvo" };
  const kind = evento.kind === "oferta" || evento.kind === "busca" ? evento.kind : "busca";

  const when = agora instanceof Date && !Number.isNaN(agora.getTime()) ? agora : new Date();
  const linha = JSON.stringify({
    ts: when.toISOString(),
    partner,
    route,
    page,
    alvo,
    kind,
  });

  try {
    const dir = resolveDataDir();
    ensureDir(dir);
    const dest = arquivo();
    appendFileSync(dest, linha + "\n", "utf8");
    podar(dest);
    return { ok: true };
  } catch (err) {
    console.error("[aonde] clique afiliado não gravado:", err && err.message);
    return { ok: false, motivo: "falha" };
  }
}

function lerLinhas() {
  const dest = arquivo();
  if (!existsSync(dest)) return [];
  let texto = "";
  try {
    texto = readFileSync(dest, "utf8");
  } catch {
    return [];
  }
  const out = [];
  for (const linha of texto.split("\n")) {
    if (!linha) continue;
    try {
      const obj = JSON.parse(linha);
      if (obj && typeof obj.ts === "string") out.push(obj);
    } catch {
      /* linha corrompida: ignora */
    }
  }
  return out;
}

/** Inicio (UTC) da semana ISO que contem `data`. */
export function inicioSemanaIso(data = new Date()) {
  const d = data instanceof Date ? new Date(data.getTime()) : new Date(data);
  if (Number.isNaN(d.getTime())) return null;
  // ISO: segunda = inicio. getUTCDay: 0=domingo.
  const dia = d.getUTCDay();
  const diff = dia === 0 ? -6 : 1 - dia;
  d.setUTCDate(d.getUTCDate() + diff);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

export function rotuloSemanaIso(data = new Date()) {
  const inicio = inicioSemanaIso(data);
  if (!inicio) return "";
  // ISO week year + week number
  const t = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth(), inicio.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7));
  const week1 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week =
    1 +
    Math.round(((t.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function bump(map, key) {
  map[key] = (map[key] || 0) + 1;
}

const TIPOS_PAGINA = ["/voos", "/destinos", "/guias", "/hoje", "/resultados", "/explorar", "/calendario"];
const DIA_MS = 86_400_000;
const TOP_N = 10;

/**
 * Agrupa o path da pagina de origem num tipo de pagina do funil:
 * "/", "/voos", "/destinos", "/guias", "/hoje", "/resultados", "/explorar",
 * "/calendario" ou "outro".
 * Subpaginas ("/voos/gru-mco") caem no tipo do prefixo.
 */
export function classificarTipoPagina(pagina) {
  const p = typeof pagina === "string" ? pagina.trim() : "";
  if (p === "/") return "/";
  for (const tipo of TIPOS_PAGINA) {
    if (p === tipo || p.startsWith(tipo + "/")) return tipo;
  }
  return "outro";
}

function dataValida(d) {
  return d instanceof Date && !Number.isNaN(d.getTime());
}

/**
 * Date valida a partir de Date, string parseavel (ISO) ou epoch-ms finito.
 * Qualquer outra coisa (ou instante invalido) → null.
 */
function comoData(v) {
  if (v instanceof Date) return dataValida(v) ? v : null;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null;
  } else if (typeof v === "string") {
    if (!v.trim()) return null;
  } else {
    return null;
  }
  const d = new Date(typeof v === "string" ? v.trim() : v);
  return dataValida(d) ? d : null;
}

function instantesDosCliques(linhas) {
  const out = [];
  for (const c of linhas) {
    const t = Date.parse(c.ts);
    if (Number.isFinite(t)) out.push(t);
  }
  return out;
}

function contarEntre(instantes, desdeMs, ateMs, incluirFim = false) {
  let n = 0;
  for (const t of instantes) if (t >= desdeMs && (incluirFim ? t <= ateMs : t < ateMs)) n += 1;
  return n;
}

/**
 * Janela atual [fim-7d, fim] (fim inclusivo: um clique no mesmo milissegundo
 * de "agora" conta) ou [fim-7d, fim) quando `fimExclusivo` (ancorada no `ate`
 * de resumoSemanal, que e semiaberto). Anterior sempre [fim-14d, fim-7d): o
 * instante fim-7d cai so na atual, sem contagem dupla.
 */
function tendenciaDe(instantes, agora, { fimExclusivo = false } = {}) {
  const ref = comoData(agora);
  const fim = ref ? ref.getTime() : Date.now();
  const meio = fim - 7 * DIA_MS;
  const inicio = fim - 14 * DIA_MS;
  const atual = contarEntre(instantes, meio, fim, !fimExclusivo);
  const anterior = contarEntre(instantes, inicio, meio);
  // Escala inteira antes de dividir: (delta / anterior) * 1000 perde precisao
  // (203/400 → 507.49999… → 50.7 em vez de 50.8).
  const variacaoPct = anterior === 0 ? null : Math.round(((atual - anterior) * 1000) / anterior) / 10;
  return {
    atual,
    anterior,
    delta: atual - anterior,
    variacaoPct,
    janelaAtual: { desde: new Date(meio).toISOString(), ate: new Date(fim).toISOString() },
    janelaAnterior: { desde: new Date(inicio).toISOString(), ate: new Date(meio).toISOString() },
  };
}

/**
 * Janela movel de 7 dias [agora-7d, agora] contra os 7 dias anteriores
 * [agora-14d, agora-7d). Sem base anterior (0 cliques), variacaoPct = null.
 */
export function tendencia7Dias({ agora = new Date() } = {}) {
  return tendenciaDe(instantesDosCliques(lerLinhas()), agora);
}

const ordenarDesc = (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]);

/**
 * Agrega cliques entre [desde, ate) (Date). Default: semana ISO atual.
 * @returns {{ semana: string, desde: string, ate: string, total: number,
 *   porParceiro: Record<string,number>, porRota: Record<string,number>,
 *   porPagina: Record<string,number>, porTipoPagina: Record<string,number>,
 *   topRotas: {rota: string, cliques: number}[],
 *   topPaginas: {pagina: string, tipo: string, cliques: number}[],
 *   tendencia7d: ReturnType<typeof tendencia7Dias> }}
 */
export function resumoSemanal({ desde, ate, agora } = {}) {
  // agora aceita Date, string ISO ou epoch-ms (como antes da tendencia7d).
  const agoraData = comoData(agora);
  const agoraExplicito = agoraData !== null;
  const ref = agoraData || new Date();
  const start = dataValida(desde) ? desde : inicioSemanaIso(ref);
  let end = dataValida(ate) ? ate : null;
  // Tendencia: agora explicito vence; so `ate` explicito ancora no fim da janela.
  const refTendencia = agoraExplicito ? agoraData : end || ref;
  // Ancorada no `ate` (semiaberto), o fim fica exclusivo como no total.
  const tendenciaFimExclusivo = !agoraExplicito && Boolean(end);
  if (!end) {
    end = new Date(start.getTime());
    end.setUTCDate(end.getUTCDate() + 7);
  }
  const linhas = lerLinhas();
  const porParceiro = {};
  const porRota = {};
  const porPagina = {};
  const porTipoPagina = {};
  let total = 0;
  // Registros antigos foram gravados com regras mais frouxas: tudo que sai na
  // metrica publica e revalidado aqui, nao so na gravacao. A pagina e
  // normalizada UMA vez por registro, para porPagina, topPaginas e
  // porTipoPagina contarem sempre a mesma coisa.
  const idsOfertas = idsDeOfertasPublicas();
  for (const c of linhas) {
    const t = Date.parse(c.ts);
    if (!Number.isFinite(t) || t < start.getTime() || t >= end.getTime()) continue;
    const pagina = normalizarPagina(c.page, idsOfertas);
    total += 1;
    bump(porParceiro, PARCEIROS.has(c.partner) ? c.partner : "outro");
    if (typeof c.route === "string" && ROTA_RE.test(c.route)) bump(porRota, c.route);
    bump(porPagina, pagina || "(sem página)");
    bump(porTipoPagina, classificarTipoPagina(pagina));
  }
  const sortDesc = (obj) => Object.fromEntries(Object.entries(obj).sort(ordenarDesc));
  const topRotas = Object.entries(porRota)
    .sort(ordenarDesc)
    .slice(0, TOP_N)
    .map(([rota, cliques]) => ({ rota, cliques }));
  const topPaginas = Object.entries(porPagina)
    .sort(ordenarDesc)
    .slice(0, TOP_N)
    .map(([pagina, cliques]) => ({ pagina, tipo: classificarTipoPagina(pagina), cliques }));
  return {
    semana: rotuloSemanaIso(start),
    desde: start.toISOString(),
    ate: end.toISOString(),
    total,
    porParceiro: sortDesc(porParceiro),
    porRota: sortDesc(porRota),
    porPagina: sortDesc(porPagina),
    porTipoPagina: sortDesc(porTipoPagina),
    topRotas,
    topPaginas,
    tendencia7d: tendenciaDe(instantesDosCliques(linhas), refTendencia, { fimExclusivo: tendenciaFimExclusivo }),
  };
}

/** Total de cliques na semana ISO atual (atalho para /api/health). */
export function totalSemanaAtual(agora = new Date()) {
  return resumoSemanal({ agora }).total;
}
