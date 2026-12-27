// Store de ofertas (rascunhos gerados pelo job de monitoramento).
//
// Mesmo padrao do historico de precos: arquivo JSON unico
// "<AONDE_DATA_DIR>/offers.json" com um array de Offers, escrita atomica e
// tolerancia a arquivo corrompido. O `upsert` e por `id` (a curadoria de uma
// rota tem sempre o mesmo id, ex.: "gru-lis"), para NAO duplicar a cada rodada
// do monitor: se a oferta ja existe, atualiza preco/timestamp em vez de criar
// uma nova.

import path from "node:path";

import { idDeOfertaValido } from "../validate.js";
import { resolveDataDir, readJsonSafe, writeJsonAtomic } from "./dataDir.js";
import { CAMPOS_IDA } from "../offerDeparture.js";
import { idDeOfertaReservado } from "../offers/elegibilidade.js";

function offersFile() {
  return path.join(resolveDataDir(), "offers.json");
}

function readAll() {
  const data = readJsonSafe(offersFile(), []);
  return Array.isArray(data) ? data : [];
}

const preenchido = (valor) => valor !== undefined && valor !== null && String(valor).trim() !== "";

/**
 * Tira da versao gravada os apelidos que a nova versao substitui. O upsert
 * mescla campos; sem isto, uma `dataIda` ou `currency` antiga continuaria ao
 * lado do `ida_em` ou da `moeda` nova e poderia valer no lugar dela.
 */
function semApelidosVencidos(anterior, nova) {
  const base = { ...anterior };

  const mudouIda = CAMPOS_IDA.some((c) => nova[c] !== undefined && nova[c] !== anterior[c]);
  const campoNovo = CAMPOS_IDA.find((c) => preenchido(nova[c]));
  // `ida: null` tambem substitui: a tarifa nova nao tem data conhecida.
  if (mudouIda && (campoNovo || nova.ida !== undefined)) {
    for (const campo of CAMPOS_IDA) delete base[campo];
    // As telas leem o dia em `ida`: acompanha quando so o horario foi informado.
    if (campoNovo && nova.ida === undefined) base.ida = String(nova[campoNovo]).trim().slice(0, 10);
  }

  if (preenchido(nova.moeda)) delete base.currency;
  else if (preenchido(nova.currency)) delete base.moeda;

  return base;
}

/**
 * Insere ou atualiza uma oferta por `id`. Preserva `created_at` no update e
 * sempre atualiza `updated_at`. Retorna a oferta persistida.
 *
 * @param {object} offer objeto Offer (precisa ter `id`)
 * @returns {object} a oferta gravada (com created_at/updated_at)
 */
export function upsert(offer) {
  if (!offer || !offer.id) {
    throw new Error("upsert: offer.id e obrigatorio");
  }
  if (!idDeOfertaValido(offer.id)) {
    throw new Error("upsert: offer.id precisa ser um texto que sirva de endereco em /ofertas/{id}");
  }

  const now = new Date().toISOString();
  const all = readAll();
  const index = all.findIndex((o) => o && o.id === offer.id);

  let stored;
  if (index === -1) {
    // Só na criação: registro antigo com esse id ainda pode ser atualizado.
    if (idDeOfertaReservado(offer.id)) {
      throw new Error(`upsert: o id "${offer.id}" e reservado para uma rota do site`);
    }
    stored = { ...offer, created_at: now, updated_at: now };
    all.push(stored);
  } else {
    // Mantem o created_at original; o restante e sobrescrito pela nova versao.
    stored = { ...semApelidosVencidos(all[index], offer), ...offer, created_at: all[index].created_at || now, updated_at: now };
    all[index] = stored;
  }
  // JSON descarta `undefined`: grava null para o preco retirado continuar
  // declarado, e nao virar oferta editorial com o texto `preco` antigo.
  if ("preco_centavos" in stored) stored.preco_centavos ??= null;

  writeJsonAtomic(offersFile(), all);
  return stored;
}

/**
 * Lista ofertas armazenadas, opcionalmente filtrando por status.
 * @param {object} [options]
 * @param {string} [options.status] filtra por status (ex.: "rascunho"); omitido = todas
 * @returns {object[]}
 */
export function listOffers(options = {}) {
  const all = readAll();
  if (options.status === undefined || options.status === null || options.status === "") {
    return all;
  }
  return all.filter((o) => o && o.status === options.status);
}

/**
 * Recupera uma oferta pelo id.
 * @param {string} id
 * @returns {object|null}
 */
export function getOffer(id) {
  const all = readAll();
  return all.find((o) => o && o.id === id) || null;
}

/** Total de ofertas armazenadas (util para o health-check). */
export function countOffers() {
  return readAll().length;
}
