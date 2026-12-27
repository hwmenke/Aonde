// Uma oferta só entra em superfície "de agora" (escolha do dia, feed, ofertas
// relacionadas, sitemap) quando está publicada e a ida ainda não passou.
// Sem data de ida explícita, a oferta não é tratada como expirada: o código
// não inventa o ano. Com ida AAAA-MM-DD anterior ao dia pedido, fica de fora;
// com ida preenchida mas ilegível, também.
// Tarifa vencida (qualquer campo de validade) é com ofertaEncerrada, em
// src/offerDeparture.js.

import { diaDaIdaExplicita, diaProduto, idaIlegivel, jaPartiuNoHorario, ofertaEncerrada } from "../offerDeparture.js";
import { hrefSaidaOferta } from "../render/saidaOferta.js";
import { normalizarMoeda } from "../render/texto.js";

export { tarifaExpirada as ofertaExpirada } from "../offerDeparture.js";

/**
 * `agora` pode ser um dia (AAAA-MM-DD) ou um instante (Date, ISO ou ms). Com
 * instante, um voo com horario conhecido sai do ar assim que parte, e nao so na
 * virada do dia.
 */
export function viagemAindaVale(offer, agora) {
  if (!offer || typeof offer !== "object") return false;
  if (offer.status && offer.status !== "publicada") return false;
  if (idaIlegivel(offer)) return false;
  const ida = diaDaIdaExplicita(offer);
  if (!ida) return true;
  if (!agora || Number.isNaN(new Date(agora).getTime())) return false;
  const partiu = jaPartiuNoHorario(offer, agora);
  if (partiu !== null) return !partiu;
  return ida >= diaProduto(agora);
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
 * Moeda que o registro declara (ISO 4217), ou "". Campo so com espacos e campo
 * vazio: `moeda: " "` nao pode esconder `currency: "USD"`.
 */
export function moedaDeclarada(offer) {
  const escrita = [offer?.moeda, offer?.currency].find((m) => String(m ?? "").trim());
  return escrita ? normalizarMoeda(escrita) : "";
}

/**
 * Moeda do preco da oferta (codigo ISO). Vale o campo explicito; sem ele, o
 * rotulo do preco editorial ("USD $268"). Sem nenhum dos dois, BRL: e o padrao
 * do pipeline e o que ofertas antigas do store, gravadas sem moeda, usam.
 */
export function moedaDaOferta(offer) {
  const explicita = moedaDeclarada(offer);
  if (explicita) return explicita;
  const preco = offer && typeof offer.preco === "string" ? offer.preco : "";
  if (/R\$|BRL/i.test(preco)) return "BRL";
  if (/\$|USD/i.test(preco)) return "USD";
  if (/€|EUR/i.test(preco)) return "EUR";
  return "BRL";
}

/**
 * Preco atual em centavos: o numero do store ou, no editorial, o rotulo em
 * reais ("R$ 1.320"). null quando nao ha preco legivel. Quem tem o campo
 * `preco_centavos`, mesmo vazio, vale so pelo numero (como no detalhe e no
 * resumo semanal): o texto antigo nao traz de volta um preco retirado.
 */
export function precoCentavosDaOferta(offer) {
  if (!offer) return null;
  if ("preco_centavos" in offer) {
    return Number.isFinite(offer.preco_centavos) && offer.preco_centavos > 0 ? offer.preco_centavos : null;
  }
  const m = /^\s*R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?\s*$/.exec(String(offer.preco || ""));
  if (!m) return null;
  return Number(m[1].replace(/\./g, "")) * 100 + Number(m[2] || 0) || null;
}

/**
 * Pode virar alerta de preco ou item do resumo semanal? Publicada (sem status =
 * editorial, como em viagemAindaVale), ida nao passada, validade nao vencida e
 * preco em reais — alvo e texto das mensagens sao sempre em R$.
 */
export function ofertaPodeSerEnviada(offer, agora = new Date()) {
  return (
    viagemAindaVale(offer, agora) &&
    !ofertaEncerrada(offer, agora) &&
    moedaDaOferta(offer) === "BRL"
  );
}

/** Link de afiliado guardado na oferta; o store e o editorial grafam diferente. */
export function linkAfiliado(offer) {
  return (offer && (offer.affiliate_url || offer.affiliateUrl)) || "";
}

// O link de saida (com os ids que usam /saida/oferta/{id}) tem uma regra so, em
// src/render/saidaOferta.js.
export { hrefSaidaOferta };

// Ids que o store recusa em oferta nova. "hotel" e "oferta" tambem colidem com
// rotas de /saida, mas sao aceitos: hrefSaidaOferta ja desvia os dois.
const IDS_RECUSADOS = new Set(["voo"]);

export function idDeOfertaReservado(id) {
  return IDS_RECUSADOS.has(String(id));
}
