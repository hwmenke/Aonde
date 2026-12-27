// Uma oferta só entra em superfície "de agora" (escolha do dia, feed, ofertas
// relacionadas, sitemap) quando está publicada e a ida ainda não passou.
// Sem data de ida explícita, a oferta não é tratada como expirada: o código
// não inventa o ano. Com ida AAAA-MM-DD anterior ao dia pedido, fica de fora.
// Tarifa vencida (expires_at) é com ofertaEncerrada, em src/offerDeparture.js.

import { diaProduto, ofertaEncerrada } from "../offerDeparture.js";

const ISO_DIA = /^\d{4}-\d{2}-\d{2}$/;
// Ida com horario ("2026-12-20T10:00:00Z") vale pelo dia escrito.
const HORARIO_ISO = /^(\d{4}-\d{2}-\d{2})[Tt ]\d{2}:?\d{2}.*$/;

export function viagemAindaVale(offer, diaIso) {
  if (!offer || typeof offer !== "object") return false;
  if (offer.status && offer.status !== "publicada") return false;
  const bruta = typeof offer.ida === "string" ? offer.ida : typeof offer.dataIda === "string" ? offer.dataIda : "";
  const ida = bruta.trim().replace(HORARIO_ISO, "$1");
  if (!ISO_DIA.test(ida)) return true;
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

// Validade da tarifa: da curadoria (expires_at / expira_em) ou do parceiro
// (supplier_expires_at, gravado pelo monitor).
const CAMPOS_VALIDADE = [
  "expires_at",
  "expiresAt",
  "supplier_expires_at",
  "supplierExpiresAt",
  "expira_em",
  "expiraEm",
];

function validadeVencida(valor, agora) {
  if (valor === undefined || valor === null || valor === "") return false;
  // So-dia vale ate o fim daquele dia no fuso do produto.
  if (typeof valor === "string" && ISO_DIA.test(valor.trim())) return valor.trim() < diaProduto(agora);
  const fim = new Date(valor).getTime();
  if (Number.isNaN(fim)) return false; // ilegivel nao encerra (mesma regra de offerDeparture)
  // `agora` so-dia: a tarifa vale se vencer naquele dia ou depois.
  if (typeof agora === "string" && ISO_DIA.test(agora)) return diaProduto(new Date(fim)) < agora;
  return fim <= new Date(agora).getTime();
}

/** True quando qualquer validade declarada na oferta ja venceu. */
export function ofertaExpirada(offer, agora = new Date()) {
  if (!offer || typeof offer !== "object") return false;
  return CAMPOS_VALIDADE.some((campo) => validadeVencida(offer[campo], agora));
}

/**
 * Moeda do preco da oferta (codigo ISO). Vale o campo explicito; sem ele, o
 * rotulo do preco editorial ("USD $268"). Sem nenhum dos dois, BRL: e o padrao
 * do pipeline e o que ofertas antigas do store, gravadas sem moeda, usam.
 */
export function moedaDaOferta(offer) {
  const explicita = String((offer && (offer.moeda || offer.currency)) || "").trim().toUpperCase();
  if (explicita) return explicita === "R$" ? "BRL" : explicita;
  const preco = offer && typeof offer.preco === "string" ? offer.preco : "";
  if (/R\$|BRL/i.test(preco)) return "BRL";
  if (/\$|USD/i.test(preco)) return "USD";
  if (/€|EUR/i.test(preco)) return "EUR";
  return "BRL";
}

/**
 * Pode virar alerta de preco ou item do resumo semanal? Publicada (sem status =
 * editorial, como em viagemAindaVale), ida nao passada, validade nao vencida e
 * preco em reais — alvo e texto das mensagens sao sempre em R$.
 */
export function ofertaPodeSerEnviada(offer, agora = new Date()) {
  return (
    viagemAindaVale(offer, diaProduto(agora)) &&
    !ofertaEncerrada(offer, agora) &&
    !ofertaExpirada(offer, agora) &&
    moedaDaOferta(offer) === "BRL"
  );
}
