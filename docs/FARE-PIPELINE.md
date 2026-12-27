# Pipeline de tarifas (produção)

Objetivo: achar tarifas reais, nunca inventar preço, e manter o feed honesto
quando a janela editorial acaba (ex.: após 10 jan 2027).

## One-command setup (depois das credenciais)

```bash
cp .env.example .env
# edite .env — veja a lista abaixo
node scripts/setup-fares.js
```

`setup-fares.js` **não chama API paga**: só valida o ambiente e imprime o
próximo passo. Exit `0` se Travelpayouts **ou** Amadeus estiver utilizável;
exit `1` se nada de busca estiver configurado.

## Credenciais (Caspar)

| Variável | Para quê | Onde obter |
|---|---|---|
| `TRAVELPAYOUTS_MARKER` | Links `tp.media` em `/saida/*` | travelpayouts.com → Profile (Partner ID) |
| `TRAVELPAYOUTS_TOKEN` | Monitor / Data API (deals em cache) | travelpayouts.com → Profile (API token) |
| `AMADEUS_CLIENT_ID` | `/resultados` ao vivo + mediana de rota | developers.amadeus.com → app → API Key |
| `AMADEUS_CLIENT_SECRET` | Par do client id | mesma app → API Secret |
| `AMADEUS_ENV` | `test` (sandbox, default) ou `production` | painel Amadeus (pares diferentes) |

Opcionais úteis: `AONDE_CACHE_TTL_MS`, `AONDE_RATE_LIMIT`, `AMADEUS_SEARCH_TIMEOUT_MS`,
`AONDE_AFFILIATE_HOSTS=default` (trava redirects a hosts de parceiro conhecidos).

## Monitor agendado

```bash
# Uma vez (com token Travelpayouts):
node scripts/monitor.js --routes GRU-MCO,GRU-EZE,GIG-SSA --media-fallback amadeus

# Cron (ex.: 9h BRT = 12:00 UTC):
0 12 * * *  cd /caminho/do/aonde && node scripts/monitor.js --routes GRU-MCO,GRU-EZE,GIG-SSA --media-fallback amadeus >> logs/monitor.log 2>&1
```

Cada rota emite uma linha JSON (`component:"monitor"`) com `motivo`,
`visto_em`, deals e erros — fácil de grepar no log. Rascunhos vão para
`data/offers.json` (status `rascunho`); revise antes de publicar.

Sem `TRAVELPAYOUTS_TOKEN` o monitor **não inventa deals**: loga
`monitor.sem-credencial-travelpayouts` e marca cada rota como falha clara.

## Abstração de provedores

- `src/flights/fareProviders.js` — `searchCachedFares` (Travelpayouts),
  `searchLiveFares` / `typicalFareFallback` (Amadeus), `providerStatus()`.
- Cache + rate limit: `src/http.js` + `src/httpCache.js` + `src/rateLimiter.js`.
- Staleness: `src/flights/staleness.js` → campos `visto_em` / `fonte_preco_em`
  nas ofertas do monitor (“Visto no Travelpayouts, …”).

## Feed vazio (sem fake deals)

`src/offers/emptyFeed.js` → `feedCurado()`: se todas as idas passaram, `items:[]`
e `reason:"janela-encerrada"`. A UI já mostra o empty state + alertas/rotas;
este módulo garante que a camada de dados **nunca** completa a prateleira com
preço inventado. `/api/health` expõe `feed.activeCount` / `feed.empty`.

## Saúde

```bash
curl -s http://127.0.0.1:3333/api/health | jq '.farePipeline, .feed, .config.partners.amadeus'
```

## Segurança (saída)

`/saida/*` e `POST /api/offers/:id/click` só aceitam `http`/`https`, rejeitam
credenciais embutidas e esquemas `javascript:` / `data:`. Com
`AONDE_AFFILIATE_HOSTS=default`, o host também precisa ser de parceiro conhecido.
