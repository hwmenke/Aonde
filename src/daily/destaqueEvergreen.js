// ---------------------------------------------------------------------------
// DESTAQUE DO DIA (evergreen) — o que /hoje mostra quando nenhuma oferta
// datada esta no ar.
//
// Sem preco, sem desconto, sem historico de tarifa: e uma ROTA do catalogo
// evergreen (src/render/rotasEvergreen.js) que tem guia de destino de verdade
// (src/render/destinosEvergreen.js). O texto vem desses dois catalogos; o
// preco fica no parceiro, na hora da busca.
//
// A escolha e deterministica pela chave do dia (AAAA-MM-DD, fuso do produto):
// o mesmo dia sempre da a mesma rota e dias seguidos andam pelo catalogo.
// ---------------------------------------------------------------------------

import { listarRotas, hrefRota, rotuloCidade, guiaDaRota } from "../render/rotasEvergreen.js";
import { destinoPorId, guiaDoDestino, hrefDestino } from "../render/destinosEvergreen.js";
import { chaveDoDia } from "./dailyPick.js";

/**
 * Catalogo curado: a primeira rota (a de maior demanda, pela ordem do
 * arquivo) de cada destino que tem guia em /destinos/:id. Um destino por
 * entrada, para a rotacao nao repetir a mesma cidade saindo de outro aeroporto.
 */
export function catalogoDoDestaque() {
  const vistos = new Set();
  const lista = [];
  for (const rota of listarRotas()) {
    const destino = rota.destinoId ? destinoPorId(rota.destinoId) : null;
    if (!destino || vistos.has(destino.id)) continue;
    if (!/^[A-Z]{3}$/.test(rota.origem) || !/^[A-Z]{3}$/.test(rota.destino)) continue;
    vistos.add(destino.id);
    lista.push({ rota, destino });
  }
  return lista;
}

/** Indice do dia: dias desde 1970 (UTC) da chave AAAA-MM-DD. Nunca NaN. */
function indiceDoDia(chave) {
  const ms = Date.parse(`${chave}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 86400000) : 0;
}

/** Primeira frase de um texto editorial (para destaque curto). */
function primeiraFrase(txt) {
  const t = String(txt || "").trim();
  if (!t) return "";
  // Nao corta em inicial abreviada ("John F. Kennedy"): ponto logo depois de
  // uma maiuscula isolada nao fecha frase.
  const m = /^(.+?(?<![\s(][A-Z])[.!?])(\s|$)/.exec(t);
  return (m ? m[1] : t).trim();
}

/**
 * Destaque evergreen do dia. Rotacao sequencial (dia N -> item N mod total),
 * como a escolha datada: dois dias seguidos nunca repetem o destino.
 *
 * @param {Date|string} data
 * @returns {null|{dia:string, origem:string, destino:string, origemCidade:string,
 *   destinoCidade:string, destinoId:string, nome:string, pais:string,
 *   resumo:string, destaques:Array<{rotulo:string,texto:string}>,
 *   cidadeHotel:string, hrefDestino:string, hrefRota:string,
 *   guia:null|{id:string,titulo:string,href:string,foto:null|object}}}
 */
export function destaqueEvergreenDoDia(data = new Date(), { catalogo = catalogoDoDestaque() } = {}) {
  if (!Array.isArray(catalogo) || !catalogo.length) return null;
  const dia = chaveDoDia(data);
  const n = catalogo.length;
  const { rota, destino } = catalogo[((indiceDoDia(dia) % n) + n) % n];
  const guia = guiaDaRota(rota) || guiaDoDestino(destino);
  const destaques = [
    // "Quando ir" vem do guia do destino (/destinos/:id), a fonte editorial
    // da epoca; a rota so preenche quando o destino nao tem o campo. Assim o
    // destaque nunca contradiz o guia que o proprio card linka.
    { rotulo: "Quando ir", texto: primeiraFrase(destino.quandoIr) || rota.meses || "" },
    destino.aeroportos ? { rotulo: "Aeroporto", texto: primeiraFrase(destino.aeroportos) } : null,
    destino.passagemBarata ? { rotulo: "Dica de busca", texto: primeiraFrase(destino.passagemBarata) } : null,
  ].filter((x) => x && x.texto);
  return {
    dia,
    origem: rota.origem,
    destino: rota.destino,
    origemCidade: rotuloCidade(rota.origem),
    destinoCidade: rotuloCidade(rota.destino),
    destinoId: destino.id,
    nome: destino.nome,
    pais: destino.pais || "",
    resumo: destino.resumo || rota.resumo || "",
    destaques,
    cidadeHotel: destino.nome,
    hrefDestino: hrefDestino(destino.id),
    hrefRota: hrefRota(rota.origem, rota.destino),
    guia: guia
      ? {
          id: guia.id,
          titulo: guia.titulo || "",
          href: `/guias/${guia.id}`,
          foto: guia.heroSrc ? { url: guia.heroSrc, credito: guia.heroCredit || "", href: guia.heroCreditHref || "" } : null,
        }
      : null,
  };
}
