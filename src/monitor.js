// Job de monitoramento de tarifas.
//
// Fecha o ciclo da curadoria: para cada rota, busca os deals no Travelpayouts,
// grava no historico de precos, calcula a estatistica da rota e gera um
// rascunho de Offer (via offerAdapter) para o melhor deal, aplicando a
// heuristica de erro de tarifa. Os rascunhos sao persistidos no offersStore
// com upsert por id (nao duplica a cada rodada).
//
// Resiliente por rota: uma rota que falha (rede, credencial, sem deals) NAO
// interrompe as demais. Sequencial de proposito: respeita o rate limiter ja
// embutido na camada HTTP (a Data API tem cota por hora/IP).

import { searchCachedFares, typicalFareFallback, providerStatus } from "./flights/fareProviders.js";
import { hasAmadeusCredentials } from "./partners/amadeus.js";
import { centavosFromPrice, toOffer } from "./offerAdapter.js";
import { recordPrices, getRouteStats, routeKey } from "./store/priceHistory.js";
import { detectFareError } from "./fareError.js";
import { upsert } from "./store/offersStore.js";
import { dispatchAlerts } from "./newsletter/alertMatcher.js";
import { camposDeStaleness } from "./flights/staleness.js";
import { moedaDaOferta, ofertaExpirada, ofertaPodeSerEnviada, viagemAindaVale } from "./offers/elegibilidade.js";

function logMonitor(level, msg, extra) {
  const line = {
    ts: new Date().toISOString(),
    level,
    component: "monitor",
    msg,
    ...(extra && typeof extra === "object" ? extra : {}),
  };
  const text = JSON.stringify(line);
  if (level === "error") console.error(text);
  else console.log(text);
}

/**
 * A observacao serve de preco? Valor finito e maior que zero, na moeda pedida
 * (numeros de moedas diferentes nao se comparam nem entram na mesma media).
 */
function precoUtilizavel(deal, currency) {
  if (!deal || !Number.isFinite(deal.price) || !(centavosFromPrice(deal.price) > 0)) return false;
  return moedaDaOferta({ moeda: deal.currency || currency }) === moedaDaOferta({ moeda: currency });
}

/** Escolhe o deal de menor preco. */
function bestDeal(deals) {
  let best = null;
  for (const deal of deals) {
    if (best === null || deal.price < best.price) best = deal;
  }
  return best;
}

/**
 * O deal ainda pode ser comprado? Voo nao partiu e tarifa nao venceu. Usa o
 * proprio toOffer para aplicar as mesmas regras de quando a oferta for enviada.
 */
function dealVigente(deal, agora) {
  const offer = toOffer(deal);
  return viagemAindaVale({ ...offer, status: "publicada" }, agora) && !ofertaExpirada(offer, agora);
}

// Deriva uma data de ida no formato YYYY-MM-DD para consultar a Amadeus (que
// exige departureDate). Prioriza a data pedida na busca (searchOptions.dateFrom,
// quando ja for uma data completa) e, na falta, a data de ida do melhor deal
// (ex.: "2026-09-01T10:00:00" -> "2026-09-01"). Sem data utilizavel, retorna
// null e o fallback e simplesmente ignorado (rota segue sem media).
function resolveDepartureDate(searchOptions, best) {
  const fromOptions = searchOptions && searchOptions.dateFrom;
  if (typeof fromOptions === "string" && /^\d{4}-\d{2}-\d{2}/.test(fromOptions.trim())) {
    return fromOptions.trim().slice(0, 10);
  }
  const dep = best && best.departDate;
  if (typeof dep === "string" && /^\d{4}-\d{2}-\d{2}/.test(dep.trim())) {
    return dep.trim().slice(0, 10);
  }
  return null;
}

/**
 * Roda o monitor sobre uma lista de rotas.
 *
 * @param {object} options
 * @param {Array<{origin: string, destination: string}>} options.routes
 * @param {string} [options.currency="BRL"]
 * @param {number} [options.windowDays] janela para getRouteStats (default do store: 90)
 * @param {string} [options.draftStatus="rascunho"] status das ofertas geradas
 * @param {object} [options.searchOptions] options extras repassadas ao searchDeals (ex.: dateFrom)
 * @param {"amadeus"|"none"} [options.mediaFallback="none"] fonte alternativa de
 *   "media de rota" quando o historico proprio ainda nao tem amostra suficiente
 *   (getRouteStats ok:false). Com "amadeus" (e credenciais Amadeus presentes),
 *   usa a mediana dos quartis da Flight Price Analysis API como media da rota.
 *   Falha da Amadeus NAO derruba a rota (segue sem media). Default "none"
 *   preserva o comportamento atual (so historico proprio).
 * @returns {Promise<{ ok: boolean, offers: object[], perRoute: Record<string, object>,
 *   startedAt: string, finishedAt: string }>}
 */
export async function runMonitor(options = {}) {
  const {
    routes = [],
    currency = "BRL",
    windowDays,
    draftStatus = "rascunho",
    searchOptions = {},
    mediaFallback = "none",
    alertas = true,
  } = options;

  const startedAt = new Date().toISOString();
  const offers = [];
  const perRoute = {};
  const providers = providerStatus();

  logMonitor("info", "monitor.start", {
    routes: routes.length,
    currency,
    mediaFallback,
    travelpayouts: providers.travelpayouts.canSearch,
    amadeus: providers.amadeus.canSearch,
  });

  if (!providers.travelpayouts.canSearch) {
    logMonitor("warn", "monitor.sem-credencial-travelpayouts", {
      missing: providers.travelpayouts.missing,
      hint: "Sem TRAVELPAYOUTS_TOKEN o monitor nao encontra deals ao vivo (nao inventa precos).",
    });
  }

  for (const route of routes) {
    const origin = route && route.origin;
    const destination = route && route.destination;
    const key = routeKey(origin, destination);

    try {
      if (!origin || !destination) {
        perRoute[key] = {
          ok: false,
          dealsFound: 0,
          statsUsed: null,
          error: "Rota invalida: origin e destination sao obrigatorios.",
          motivo: "entrada-invalida",
        };
        logMonitor("warn", "monitor.rota-invalida", { route: key });
        continue;
      }

      const search = await searchCachedFares({ ...searchOptions, origin, destination, currency });

      if (!search.ok) {
        perRoute[key] = {
          ok: false,
          dealsFound: 0,
          statsUsed: null,
          error: search.error || "Falha ao buscar deals.",
          motivo: search.motivo || "erro",
          provider: search.provider,
        };
        logMonitor("warn", "monitor.rota-falha", {
          route: key,
          motivo: search.motivo,
          error: search.error,
        });
        continue;
      }

      // Preco zerado, negativo ou em outra moeda sai antes de tudo: nao entra no
      // historico, nao vira oferta e nao gera alerta.
      const recebidos = Array.isArray(search.deals) ? search.deals : [];
      const deals = recebidos.filter((deal) => precoUtilizavel(deal, currency));
      if (deals.length < recebidos.length) {
        logMonitor("warn", "monitor.deals-descartados", {
          route: key,
          descartados: recebidos.length - deals.length,
          currency,
        });
      }

      // Grava todas as observacoes validas no historico antes de calcular a estatistica
      // (assim a rodada atual ja entra na media).
      // Deal sem moeda esta na moeda pedida; sem isto o historico o leria como real.
      recordPrices(deals.map((deal) => (deal.currency ? deal : { ...deal, currency })));

      // Vencidos e embarcados saem ANTES da escolha, para o mais barato deles nao
      // tomar a vaga de uma tarifa valida. Se nenhum esta vigente, a rota ainda
      // registra o melhor deal, com a validade vencida gravada: assim ele
      // substitui o preco antigo do store e fica fora dos alertas.
      const agora = new Date();
      const best = bestDeal(deals.filter((deal) => dealVigente(deal, agora))) || bestDeal(deals);

      // Media, amostra minima e erro de tarifa so comparam precos na moeda da
      // propria oferta: o historico da rota pode ter outras.
      const moeda = moedaDaOferta({ moeda: best && best.currency, currency });
      const stats = getRouteStats(origin, destination, { windowDays, currency: moeda });

      if (!best) {
        perRoute[key] = {
          ok: true,
          dealsFound: 0,
          statsUsed: stats.ok ? stats : null,
          statsSource: stats.ok ? "own-history" : null,
          error: null,
          motivo: "sem-resultados",
          provider: search.provider,
          fetchedAt: search.fetchedAt,
        };
        logMonitor("info", "monitor.rota-sem-deals", { route: key, provider: search.provider });
        continue;
      }

      // Media da rota: preferimos SEMPRE o historico proprio quando confiavel.
      // Se ele ainda nao tem amostra suficiente (stats.ok === false) e o
      // chamador pediu mediaFallback === "amadeus" (com credenciais presentes),
      // usamos a mediana dos quartis da Amadeus como referencia imediata.
      let mediaCentavos = stats.ok ? stats.mediaCentavos : undefined;
      let statsSource = stats.ok ? "own-history" : null;

      if (!stats.ok && mediaFallback === "amadeus" && hasAmadeusCredentials()) {
        const departureDate = resolveDepartureDate(searchOptions, best);
        if (departureDate) {
          // Falha da Amadeus NAO derruba a rota: em qualquer erro a rota segue
          // sem media (comportamento atual), sem statsSource "amadeus-median".
          const typical = await typicalFareFallback({
            origin,
            destination,
            departureDate,
            currency: moeda,
          });
          if (typical.ok && typeof typical.mediaCentavos === "number") {
            mediaCentavos = typical.mediaCentavos;
            statsSource = "amadeus-median";
          } else {
            logMonitor("warn", "monitor.amadeus-fallback-falhou", {
              route: key,
              error: typical.error,
            });
          }
        }
      }

      const offer = toOffer(best, { mediaCentavos, status: draftStatus });
      // Sempre gravada: o upsert junta com o registro anterior, que pode ter
      // outra moeda.
      offer.moeda = moeda;

      // Staleness: marca quando a tarifa foi vista (foundAt do deal ou agora).
      const st = camposDeStaleness(best.visto_em || best.foundAt || search.fetchedAt, {
        fonte: "Travelpayouts",
      });
      offer.visto_em = st.visto_em;
      offer.fonte_preco = st.fonte_preco;
      offer.fonte_preco_em = st.fonte_preco_em;
      offer.fontePreco = st.fonte_preco;
      offer.fontePrecoEm = st.fonte_preco_em;

      // Deteccao de erro de tarifa continua exigindo HISTORICO PROPRIO (com
      // sampleCount): a mediana da Amadeus, por nao trazer contagem de amostra,
      // nunca sinaliza erro de tarifa sozinha — decisao conservadora que
      // preserva o comportamento atual da heuristica.
      const fare = detectFareError({
        precoCentavos: offer.preco_centavos,
        mediaCentavos: stats.ok ? stats.mediaCentavos : null,
        sampleCount: stats.ok ? stats.sampleCount : 0,
      });
      offer.is_erro_tarifa = fare.isFareError;
      offer.fare_error_reason = fare.reason;

      const stored = upsert(offer);
      offers.push(stored);

      perRoute[key] = {
        ok: true,
        dealsFound: deals.length,
        statsUsed: stats.ok ? stats : null,
        statsSource,
        // Media efetivamente usada na oferta (centavos), venha do historico
        // proprio ou da Amadeus; null quando nenhuma media estava disponivel.
        mediaCentavos: typeof mediaCentavos === "number" ? mediaCentavos : null,
        isFareError: fare.isFareError,
        error: null,
        motivo: "ok",
        provider: search.provider,
        fetchedAt: search.fetchedAt,
        visto_em: st.visto_em,
      };
      logMonitor("info", "monitor.rota-ok", {
        route: key,
        deals: deals.length,
        mediaCentavos: perRoute[key].mediaCentavos,
        statsSource,
        isFareError: fare.isFareError,
        visto_em: st.visto_em,
      });
    } catch (err) {
      // Rede de seguranca por rota: nenhum erro inesperado interrompe o job.
      perRoute[key] = {
        ok: false,
        dealsFound: 0,
        statsUsed: null,
        error: (err && err.message) || String(err),
        motivo: "erro",
      };
      logMonitor("error", "monitor.rota-excecao", { route: key, error: perRoute[key].error });
    }
  }

  const finishedAt = new Date().toISOString();
  const ok = Object.values(perRoute).some((r) => r.ok);

  // Fecha o ciclo do alerta: so ofertas publicadas, no ar e em reais entram na
  // fila (hash do e-mail, sem PII). Rascunho espera a curadoria: o link do alerta
  // daria 404. O envio real fica com scripts/enviar-alertas.js.
  const publicadas = offers.filter((o) => o.status === "publicada" && ofertaPodeSerEnviada(o));
  let alerts = { ok: true, queued: 0, items: [] };
  if (alertas && publicadas.length) {
    try {
      alerts = dispatchAlerts(publicadas);
    } catch (err) {
      alerts = { ok: false, queued: 0, items: [], error: (err && err.message) || String(err) };
      logMonitor("error", "monitor.alertas-falha", { error: alerts.error });
    }
  }

  logMonitor("info", "monitor.finish", {
    ok,
    offers: offers.length,
    routesOk: Object.values(perRoute).filter((r) => r.ok).length,
    routesFail: Object.values(perRoute).filter((r) => !r.ok).length,
    alertsQueued: alerts.queued || 0,
    startedAt,
    finishedAt,
  });

  return { ok, offers, perRoute, startedAt, finishedAt, alerts, providers };
}
