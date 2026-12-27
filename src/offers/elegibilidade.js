// Uma oferta só entra em superfície "de agora" (escolha do dia, feed, ofertas
// relacionadas, sitemap) quando está publicada e a ida ainda não passou.
// Sem data de ida explícita, a oferta não é tratada como expirada: o código
// não inventa o ano. Com ida AAAA-MM-DD anterior ao dia pedido, fica de fora.

import { idaExplicita } from "../offerDeparture.js";
import { normalizarMoeda } from "../render/texto.js";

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

/** Moeda que o registro declara (ISO 4217), ou "". Campo só com espaços é campo vazio. */
export function moedaDeclarada(offer) {
  const escrita = [offer?.moeda, offer?.currency].find((m) => String(m ?? "").trim());
  return escrita ? normalizarMoeda(escrita) : "";
}

/** Moeda do preço (ISO 4217). Registro antigo, sem o campo, é em real. */
export function moedaDaOferta(offer) {
  return moedaDeclarada(offer) || "BRL";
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
