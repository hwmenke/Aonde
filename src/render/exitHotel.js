// Saida de HOSPEDAGEM (Hotellook) — GET /saida/hotel?destino=<cidade>&pagina=<path>.
//
// Antes, todo link "Hotéis" / "Ver hospedagem em X" ia direto para
// search.hotellook.com e o clique nunca entrava em affiliate_clicks.jsonl
// (metrica norte). Agora os links do site apontam para /saida/hotel, que
// registra o clique (src/server.js) e mostra o mesmo tipo de interstitial
// "voce esta saindo do Aonde" das saidas de voo.
//
// SEGURANCA: o destino da saida e montado AQUI, no servidor, sempre em
// https://search.hotellook.com/. Nada da querystring vira URL — o ?destino= so
// entra codificado no parametro destination=, e so se passar na validacao
// abaixo (nome de cidade; nada que pareca URL/esquema). Sem open redirect.
//
// Este modulo NAO importa htmlRenderer.js (o renderer importa daqui), para
// nao criar import circular.

import { getConfig } from "../config.js";

export const HOTELLOOK_HOST = "search.hotellook.com";
const HOTELLOOK_BASE = `https://${HOTELLOOK_HOST}/`;
const MAX_DESTINO = 80;
// Nome de cidade: letras (com acento), digitos, espaco e pontuacao comum em
// nomes de lugar. Sem ":" "/" "\" "<" ">" "?" "&" "=" "#" "@" etc.
const DESTINO_RE = /^[\p{L}\p{M}\p{N} .,'’()-]+$/u;
// Coisa com cara de dominio ("evil.com", "www.x") mesmo sem esquema.
const PARECE_DOMINIO_RE = /(^|\s)www\.|\.(com|net|org|io|br|me|co|app|xyz|info|ru|cn)(\.|\s|$)/i;
const PAGINA_RE = /^\/[A-Za-z0-9/_-]{0,80}$/;

function marker() {
  try {
    return (getConfig().travelpayouts && getConfig().travelpayouts.marker) || "";
  } catch {
    return "";
  }
}

/**
 * Valida/normaliza o nome do destino vindo da querystring.
 * @returns {string} cidade limpa, ou "" quando ausente/invalida.
 */
export function normalizarDestinoHotel(raw) {
  if (typeof raw !== "string") return "";
  // Tira caracteres de controle (C0, DEL, C1) e espacos repetidos.
  const limpo = raw
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo || limpo.length > MAX_DESTINO) return "";
  if (!DESTINO_RE.test(limpo)) return "";
  if (PARECE_DOMINIO_RE.test(limpo)) return "";
  return limpo;
}

/**
 * URL de busca do Hotellook (mesmo formato do antigo hotellookSearch() do
 * renderer): https://search.hotellook.com/ ou ?destination=<cidade>, mais
 * marker= quando TRAVELPAYOUTS_MARKER existe. Destino invalido cai na busca
 * generica.
 */
export function buildHotellookSearchUrl(destino) {
  const cidade = normalizarDestinoHotel(destino);
  const base = cidade ? `${HOTELLOOK_BASE}?destination=${encodeURIComponent(cidade)}` : HOTELLOOK_BASE;
  const m = marker();
  if (!m) return base;
  return base + (base.includes("?") ? "&" : "?") + "marker=" + encodeURIComponent(m);
}

/** So https://search.hotellook.com/... passa. Teto de seguranca da saida. */
export function isHotellookUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === HOTELLOOK_HOST && !u.username && !u.password && !u.port;
  } catch {
    return false;
  }
}

/**
 * Identificador ASCII do clique: "hotel:foz-do-iguacu", ou "hotel:geral" na
 * busca sem cidade. Sempre com o prefixo, para nao colidir com uma oferta do
 * catalogo cujo id seja "hotel".
 */
export function alvoHotel(destino) {
  const cidade = normalizarDestinoHotel(destino);
  if (!cidade) return "hotel:geral";
  const slug = cidade
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `hotel:${slug || "geral"}`;
}

/**
 * Link interno para a saida de hospedagem. `pagina` (path da pagina atual)
 * so entra se for um path simples, igual ao das saidas de voo.
 */
export function hrefSaidaHotel(destino, pagina) {
  const partes = [];
  const cidade = normalizarDestinoHotel(destino);
  if (cidade) partes.push(["destino", cidade]);
  if (typeof pagina === "string" && PAGINA_RE.test(pagina)) partes.push(["pagina", pagina]);
  if (!partes.length) return "/saida/hotel";
  return `/saida/hotel?${partes.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`;
}
