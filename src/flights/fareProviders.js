// Abstracao de provedores de tarifa (Travelpayouts + Amadeus) com fallback
// gracioso. NUNCA inventa preco: sem credencial ou em falha, devolve ok:false
// e deals:[]. Cache e rate limiting ficam na camada HTTP (src/http.js) —
// esta camada so orquestra quem consultar e em que ordem.
//
// Contratos estaveis:
//   searchCachedFares(...)  — monitor / curadoria (Travelpayouts Data API)
//   searchLiveFares(...)    — /resultados (Amadeus Flight Offers)
//   providerStatus()        — diagnostico sem rede (health / setup)

import { searchDealsTravelpayouts } from "../partners/travelpayouts.js";
import {
  hasAmadeusCredentials,
  searchFlightOffers,
  getTypicalPrices,
} from "../partners/amadeus.js";
import { getConfig } from "../config.js";
import { validateSearchOptions } from "../validate.js";
import { mapAmadeusOffersToFlights } from "./mapAmadeus.js";
import { camposDeStaleness } from "./staleness.js";

const PROVIDER_TRAVELPAYOUTS = "travelpayouts";
const PROVIDER_AMADEUS = "amadeus";

function agoraIso() {
  return new Date().toISOString();
}

function hasTravelpayoutsToken() {
  return Boolean(getConfig().travelpayouts && getConfig().travelpayouts.token);
}

function hasTravelpayoutsMarker() {
  return Boolean(getConfig().travelpayouts && getConfig().travelpayouts.marker);
}

/**
 * Estado de cada provedor sem tocar a rede. Util para /api/health e o setup.
 */
export function providerStatus() {
  const tpToken = hasTravelpayoutsToken();
  const tpMarker = hasTravelpayoutsMarker();
  const amadeus = hasAmadeusCredentials();
  return {
    travelpayouts: {
      id: PROVIDER_TRAVELPAYOUTS,
      ready: tpToken && tpMarker,
      partial: (tpToken || tpMarker) && !(tpToken && tpMarker),
      canSearch: tpToken,
      canAffiliateLinks: tpMarker,
      missing: [
        !tpMarker ? "TRAVELPAYOUTS_MARKER" : null,
        !tpToken ? "TRAVELPAYOUTS_TOKEN" : null,
      ].filter(Boolean),
    },
    amadeus: {
      id: PROVIDER_AMADEUS,
      ready: amadeus,
      partial: false,
      canSearch: amadeus,
      canTypicalPrices: amadeus,
      missing: amadeus
        ? []
        : ["AMADEUS_CLIENT_ID", "AMADEUS_CLIENT_SECRET"],
      env: getConfig().amadeus.env || "test",
    },
  };
}

/**
 * Anexa campos de staleness a cada deal normalizado (visto_em / fonte).
 * Nao altera preco. Sem foundAt, usa fetchedAt do lote.
 */
function anexarStaleness(deals, { fonte, fetchedAt }) {
  return (Array.isArray(deals) ? deals : []).map((deal) => {
    const visto = deal && (deal.foundAt || deal.found_at || fetchedAt);
    const st = camposDeStaleness(visto, { fonte });
    return {
      ...deal,
      visto_em: st.visto_em,
      fonte_preco: st.fonte_preco,
      fonte_preco_em: st.fonte_preco_em,
      rotulo_visto: st.rotulo_visto,
    };
  });
}

/**
 * Busca tarifas em cache (Travelpayouts Data API) — caminho do monitor.
 * Resiliente: nunca lanca. Sem token → ok:false com motivo claro.
 *
 * @returns {Promise<{
 *   ok: boolean,
 *   provider: string|null,
 *   deals: object[],
 *   error: string|null,
 *   fetchedAt: string,
 *   motivo?: string
 * }>}
 */
export async function searchCachedFares(options = {}) {
  const fetchedAt = agoraIso();
  const validation = validateSearchOptions(options);
  if (!validation.ok) {
    return {
      ok: false,
      provider: null,
      deals: [],
      error: validation.error,
      fetchedAt,
      motivo: "entrada-invalida",
    };
  }

  if (!hasTravelpayoutsToken()) {
    return {
      ok: false,
      provider: PROVIDER_TRAVELPAYOUTS,
      deals: [],
      error:
        "TRAVELPAYOUTS_TOKEN nao configurado. Sem ele o monitor nao consulta a Data API — nao ha deals inventados.",
      fetchedAt,
      motivo: "sem-credencial",
    };
  }

  try {
    const search = await searchDealsTravelpayouts({
      ...options,
      ...validation.normalized,
    });
    if (!search.ok) {
      return {
        ok: false,
        provider: PROVIDER_TRAVELPAYOUTS,
        deals: [],
        error: search.error || "Falha ao buscar deals no Travelpayouts.",
        fetchedAt,
        motivo: "erro-provedor",
      };
    }
    const deals = anexarStaleness(search.deals, {
      fonte: "Travelpayouts",
      fetchedAt,
    });
    return {
      ok: true,
      provider: PROVIDER_TRAVELPAYOUTS,
      deals,
      error: null,
      fetchedAt,
      motivo: deals.length ? "ok" : "sem-resultados",
    };
  } catch (err) {
    return {
      ok: false,
      provider: PROVIDER_TRAVELPAYOUTS,
      deals: [],
      error: (err && err.message) || String(err),
      fetchedAt,
      motivo: "erro",
    };
  }
}

/**
 * Busca ao vivo (Amadeus). Sem credencial ou em falha → ok:false, sem voos
 * inventados. O chamador (/resultados) decide o empty state honesto.
 *
 * @returns {Promise<{
 *   ok: boolean,
 *   provider: string|null,
 *   voos: object[],
 *   error: string|null,
 *   fetchedAt: string,
 *   motivo: string
 * }>}
 */
export async function searchLiveFares(params = {}) {
  const fetchedAt = agoraIso();
  if (!hasAmadeusCredentials()) {
    return {
      ok: false,
      provider: PROVIDER_AMADEUS,
      voos: [],
      error: "AMADEUS_CLIENT_ID/SECRET nao configurados.",
      fetchedAt,
      motivo: "sem-credencial",
    };
  }

  const {
    origin,
    destination,
    departureDate,
    returnDate,
    adults = 1,
    children = 0,
    infants = 0,
    currency = "BRL",
    max = 6,
    timeoutMs,
    signal,
  } = params;

  try {
    const res = await searchFlightOffers({
      origin,
      destination,
      departureDate,
      returnDate,
      adults,
      children,
      infants,
      currency,
      max,
      timeoutMs,
      retries: 0,
      signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        provider: PROVIDER_AMADEUS,
        voos: [],
        error: res.error || "Falha Amadeus",
        fetchedAt,
        motivo: res.error === "busca-cancelada" ? "cancelada" : "erro",
      };
    }
    const voos = mapAmadeusOffersToFlights(res.data, {
      max,
      pax: { adultos: adults, criancas: children, bebes: infants },
    });
    if (!voos.length) {
      return {
        ok: false,
        provider: PROVIDER_AMADEUS,
        voos: [],
        error: null,
        fetchedAt,
        motivo: "sem-resultados",
      };
    }
    return {
      ok: true,
      provider: PROVIDER_AMADEUS,
      voos,
      error: null,
      fetchedAt,
      motivo: "ok",
    };
  } catch (err) {
    return {
      ok: false,
      provider: PROVIDER_AMADEUS,
      voos: [],
      error: (err && err.message) || String(err),
      fetchedAt,
      motivo: "erro",
    };
  }
}

/**
 * Media tipica de rota via Amadeus (fallback do monitor). Nunca inventa.
 */
export async function typicalFareFallback(params = {}) {
  const fetchedAt = agoraIso();
  if (!hasAmadeusCredentials()) {
    return {
      ok: false,
      provider: PROVIDER_AMADEUS,
      mediaCentavos: null,
      error: "AMADEUS_CLIENT_ID/SECRET nao configurados.",
      fetchedAt,
      motivo: "sem-credencial",
    };
  }
  try {
    const typical = await getTypicalPrices(params);
    if (!typical.ok || typeof typical.quartiles?.median !== "number") {
      return {
        ok: false,
        provider: PROVIDER_AMADEUS,
        mediaCentavos: null,
        error: typical.error || "Sem mediana Amadeus",
        fetchedAt,
        motivo: "erro-provedor",
      };
    }
    return {
      ok: true,
      provider: PROVIDER_AMADEUS,
      mediaCentavos: typical.quartiles.median,
      error: null,
      fetchedAt,
      motivo: "ok",
    };
  } catch (err) {
    return {
      ok: false,
      provider: PROVIDER_AMADEUS,
      mediaCentavos: null,
      error: (err && err.message) || String(err),
      fetchedAt,
      motivo: "erro",
    };
  }
}

export const FARE_PROVIDERS = {
  travelpayouts: PROVIDER_TRAVELPAYOUTS,
  amadeus: PROVIDER_AMADEUS,
};
