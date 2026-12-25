// Estrategia de feed vazio: quando nao ha achados com datas ainda validas,
// NUNCA inventa ofertas nem precos. Devolve um payload honesto com saidas
// uteis (alertas, rotas evergreen, busca no parceiro) para a UI / API.
//
// A renderizacao HTML (cards, CSS) fica com o renderer; este modulo so decide
// o CONTEUDO do feed — lista vazia + motivo + CTAs sem preco inventado.

import { ofertaEncerrada, ofertasAtivas, diaProduto } from "../offerDeparture.js";
import { offersParaEscolha } from "./elegibilidade.js";

/**
 * Monta o conjunto ativo do feed (store publicada + editorial), sem inventar.
 *
 * @param {object[]} [storeOffers]
 * @param {object[]} [editoriais]
 * @param {string|Date} [hoje]
 * @returns {{
 *   items: object[],
 *   empty: boolean,
 *   reason: null|"sem-publicadas"|"janela-encerrada",
 *   activeCount: number,
 *   expiredCount: number,
 *   cta: { alertas: string, rotas: string, busca: string }
 * }}
 */
export function feedCurado(storeOffers = [], editoriais = [], hoje = new Date()) {
  const dia = diaProduto(hoje);
  const pool = offersParaEscolha(storeOffers, editoriais);
  const ativas = ofertasAtivas(pool, dia);
  const encerradas = pool.filter((o) => o && ofertaEncerrada(o, dia));

  const cta = {
    alertas: "/alertas",
    rotas: "/voos",
    destinos: "/destinos",
    busca: "/#busca",
  };

  if (ativas.length > 0) {
    return {
      items: ativas,
      empty: false,
      reason: null,
      activeCount: ativas.length,
      expiredCount: encerradas.length,
      cta,
    };
  }

  // Vazio real: ou nunca houve publicacao, ou todas as idas ja passaram.
  // Em ambos os casos items fica [] — zero preco inventado.
  const reason =
    pool.length === 0 || encerradas.length === 0
      ? "sem-publicadas"
      : "janela-encerrada";

  return {
    items: [],
    empty: true,
    reason,
    activeCount: 0,
    expiredCount: encerradas.length,
    cta,
    message:
      reason === "janela-encerrada"
        ? "Hoje não há achados com datas ainda válidas — os publicados para esta janela já encerraram."
        : "Ainda não há achados publicados.",
  };
}

/**
 * Garante que um array de "ofertas" para exibir nao traga itens fabricados
 * sem id/origem/destino/preco. Usado como rede de seguranca antes de render.
 * Remove entradas sem identificacao minima; NAO completa campos faltantes.
 */
export function filtrarOfertasReais(offers) {
  if (!Array.isArray(offers)) return [];
  return offers.filter((o) => {
    if (!o || typeof o !== "object") return false;
    if (!o.id || typeof o.id !== "string") return false;
    const temPreco =
      (typeof o.preco_centavos === "number" && o.preco_centavos > 0) ||
      (typeof o.preco === "string" && o.preco.trim() !== "");
    const temRota = Boolean(o.origem && o.destino);
    return temPreco && temRota;
  });
}
