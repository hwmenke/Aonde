// Uma oferta só entra em superfície "de agora" (escolha do dia, feed, ofertas
// relacionadas, sitemap) quando está publicada e a ida ainda não passou.
// Sem data de ida explícita, a oferta não é tratada como expirada: o código
// não inventa o ano. Com ida AAAA-MM-DD anterior ao dia pedido, fica de fora.

import { diaProduto, idaExplicita } from "../offerDeparture.js";

const ISO_DIA = /^\d{4}-\d{2}-\d{2}$/;

export function viagemAindaVale(offer, diaIso) {
  if (!offer || typeof offer !== "object") return false;
  if (offer.status && offer.status !== "publicada") return false;
  const ida = idaExplicita(offer);
  if (!ida) return true;
  if (!ISO_DIA.test(String(diaIso || ""))) return false;
  return ida >= diaIso;
}

/**
 * Junta ofertas publicadas do store com o catálogo editorial. Um id guardado
 * de propósito como não publicado não volta pelo texto editorial de mesmo id.
 */
export function offersParaEscolha(storeOffers, editoriais) {
  const store = Array.isArray(storeOffers) ? storeOffers : [];
  const bloqueados = new Set(
    store.filter((o) => o && o.id && o.status !== "publicada").map((o) => o.id)
  );
  const publicadas = store.filter((o) => o && o.status === "publicada" && o.id && !bloqueados.has(o.id));
  const idsPublicados = new Set(publicadas.map((o) => o.id));
  const base = Array.isArray(editoriais) ? editoriais : [];
  const resto = base.filter((o) => o && o.id && !bloqueados.has(o.id) && !idsPublicados.has(o.id));
  return [...publicadas, ...resto];
}

/**
 * True quando `expires_at` já passou. `agora` é o instante do pedido: a tarifa
 * que venceu às 11h não vale às 12h do mesmo dia. Se um dos dois lados for só um
 * dia, sem hora, a comparação é por dia, e a oferta vale até o fim dele.
 * Prazo ausente ou ilegível não vence a oferta.
 */
export function tarifaVencida(offer, agora = new Date()) {
  const prazo = offer && (offer.expires_at || offer.expiresAt);
  const fim = prazo ? new Date(prazo) : null;
  if (!fim || Number.isNaN(fim.getTime())) return false;
  const soDia = (v) => typeof v === "string" && ISO_DIA.test(v.trim());
  if (soDia(prazo) || soDia(agora)) return diaProduto(prazo) < diaProduto(agora);
  return fim.getTime() <= new Date(agora).getTime();
}

/** Moeda do preço (ISO 4217). Registro antigo, sem o campo, é em real. */
export function moedaDaOferta(offer) {
  return String((offer && (offer.moeda || offer.currency)) || "BRL").trim().toUpperCase();
}

/** Link de afiliado guardado na oferta; o store e o editorial grafam diferente. */
export function linkAfiliado(offer) {
  return (offer && (offer.affiliate_url || offer.affiliateUrl)) || "";
}

// /saida/voo é a busca por rota (ver src/server.js), não uma oferta.
const IDS_RESERVADOS = new Set(["voo"]);

export function idDeOfertaReservado(id) {
  return IDS_RESERVADOS.has(String(id));
}

/** Saída rastreada da oferta. Id que colide com outra rota usa /saida/oferta/{id}. */
export function hrefSaidaOferta(id) {
  return `/saida/${idDeOfertaReservado(id) ? "oferta/" : ""}${encodeURIComponent(id)}`;
}
