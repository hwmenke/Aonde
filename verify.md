# verify.md — como checar o Aonde de ponta a ponta

Use este arquivo depois de qualquer mudança. Se um passo falhar, pare e corrija antes de abrir ou atualizar o PR.

## 0. Ambiente

```bash
node -v          # >= 18 (CI usa 20)
cp -n .env.example .env   # opcional; o site sobe sem credenciais
```

Credenciais úteis (não obrigatórias para os testes):

| Variável | Efeito |
|----------|--------|
| `TRAVELPAYOUTS_MARKER` | Comissão e botão de saída com wrap `tp.media` |
| `TRAVELPAYOUTS_TOKEN` | Monitor / Data API |
| `AMADEUS_CLIENT_ID` / `SECRET` | Preços ao vivo em `/resultados` |
| `AONDE_EMAIL_PROVIDER` + chave + from | Envio real de alertas |

## 1. Testes automatizados

```bash
npm ci            # precisa de package-lock.json (mesmo fluxo do CI / PR #45)
npm test          # alias de: node --test
```

Esperado: **0 fail**. Skips de Playwright/OG são aceitáveis sem Chrome ou sem JPEGs em `public/og/`.

Com relógio fixo (datas de oferta):

```bash
AONDE_TEST_NOW=2027-06-01T12:00:00Z \
  NODE_OPTIONS="--import ./scripts/test-support/relogio.js" \
  npm test
```

## 2. Subir o servidor

```bash
AONDE_DATA_DIR=/tmp/aonde-verify PORT=3333 npm start
```

Health:

```bash
curl -s http://127.0.0.1:3333/api/health | head
```

## 3. Páginas-chave (navegador ou curl)

Abra e confira título + CTA principal:

| URL | O que deve aparecer |
|-----|---------------------|
| `/` | Hero, busca, ofertas ou prateleira de rotas se houver poucos achados |
| `/ofertas` | Achados ativos **ou** rotas evergreen se a lista estiver vazia |
| `/voos` | Índice de rotas **sem preço inventado** |
| `/voos/gru-mco` | CTA “Ver preço atual no Aviasales” → `/saida/voo?...&pagina=/voos/gru-mco` + secundário “Ver hospedagem em Orlando →” → `/saida/hotel?destino=Orlando&pagina=%2Fvoos%2Fgru-mco` |
| `/destinos` | Índice de guias de planejamento **sem preço inventado** |
| `/destinos/orlando` | CTA Aviasales com `?pagina=/destinos/orlando` + “Ver hospedagem em Orlando →” (`/saida/hotel`) + barra sticky no celular |
| `/guias/salvador` | Roteiro + CTA sticky |
| `/resultados?origem=GRU&destino=SSA&ida=2027-02-10&volta=2027-02-17` | Exemplos rotulados **ou** voos reais se Amadeus estiver configurado |
| `/alertas` | Formulário de inscrição (rota + preço) / cancelamento |
| `/sitemap.xml` | Contém `/voos`, `/voos/gru-mco`, `/destinos`, `/destinos/orlando` |

## 4. Métrica norte — cliques de afiliado (obrigatório)

O Aonde mede **cliques de afiliado por semana** (meta: 3× o baseline até 31 mar 2027). Cada saída para o parceiro grava uma linha em `affiliate_clicks.jsonl` com **parceiro, rota e página** — sem IP, sem User-Agent, sem e-mail.

### 4.1 Disparar um clique

```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  "http://127.0.0.1:3333/saida/voo?origem=GRU&destino=MCO&ida=2027-02-10&volta=2027-02-17&pagina=/voos/gru-mco"
# esperado: 200
```

Clique de hospedagem (Hotellook) — também passa pelo servidor:

```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  "http://127.0.0.1:3333/saida/hotel?destino=Orlando&pagina=/destinos/orlando"
# esperado: 200 (interstitial noindex; botão vai para https://search.hotellook.com/?destination=Orlando)
# Robôs e pré-carregamentos recebem a página mas NÃO contam clique (vale também para /saida/voo e /saida/:id):
curl -s -o /dev/null -A "Googlebot/2.1" "http://127.0.0.1:3333/saida/hotel?destino=Lima"
curl -s -o /dev/null -H "Sec-Purpose: prefetch" "http://127.0.0.1:3333/saida/hotel?destino=Lima"
# esperado: o total de /api/metricas/cliques não sobe.
# robots.txt bloqueia as interstitials:
curl -s http://127.0.0.1:3333/robots.txt | grep -q 'Disallow: /saida/' && echo OK_robots || echo FAIL

# Nenhum link do site vai direto ao Hotellook (só a interstitial /saida/hotel tem o href externo)
for p in / /ofertas /voos/gru-mco /destinos/orlando /guias/salvador /resultados; do
  curl -s "http://127.0.0.1:3333$p" | grep -q 'href="https://search.hotellook' && echo "FAIL $p"
done; echo hotel_links_ok

# Destino malicioso nunca sai do search.hotellook.com (sem Location, CTA genérico)
curl -s -D - "http://127.0.0.1:3333/saida/hotel?destino=https://evil.com" | grep -iE '^location:|evil\.com' && echo FAIL || echo OK_sem_open_redirect
```

### 4.2 Confirmar que gravou

```bash
# Agregado da semana (API)
curl -s http://127.0.0.1:3333/api/metricas/cliques
# esperado: ok:true, total >= 1, porParceiro.aviasales >= 1, porParceiro.hotellook >= 1,
#           porRota["GRU-MCO"], porPagina["/voos/gru-mco"], porPagina["/destinos/orlando"]

# CLI semanal (mesma fonte)
AONDE_DATA_DIR=/tmp/aonde-verify node scripts/cliques-semana.js
AONDE_DATA_DIR=/tmp/aonde-verify node scripts/cliques-semana.js --json

# Arquivo bruto (não deve conter e-mail nem User-Agent)
grep -E '@|userAgent|Mozilla' /tmp/aonde-verify/affiliate_clicks.jsonl && echo FAIL || echo OK_sem_PII
```

### 4.3 Health

```bash
curl -s http://127.0.0.1:3333/api/health | grep affiliateClicksThisWeek
```

## 5. Funil afiliado (manual)

1. `/voos/gru-mco` → botão verde → `/saida/voo` (interstitial) → link do parceiro.
2. Confirme no HTML da saída que o `href` é `https://` (Aviasales ou `tp.media` se houver marker).
3. Rode o passo 4.2 de novo: o total da semana deve subir.

Sem `TRAVELPAYOUTS_MARKER`, a busca Aviasales direta ainda funciona; o wrap `tp.media` (melhor atribuição) precisa do marker.

## 6. Monitor → alertas (quando houver token)

```bash
# Gera rascunhos. Rascunho não gera alerta: só oferta publicada, no ar e em BRL entra na fila
node scripts/setup-fares.js   # valida env sem chamar API paga
node scripts/monitor.js --routes GRU-MCO,GRU-EZE --media-fallback amadeus
# docs/FARE-PIPELINE.md — cron, staleness, empty feed, credenciais
# Para pular a fila: --sem-alertas

# Envio (modo registro sem provedor de e-mail — não finge envio)
node scripts/enviar-alertas.js

# Digest semanal (só ofertas publicadas; sem credencial de e-mail, não finge envio)
node scripts/enviar-digest-semanal.js
```

## 7. Edge cases rápidos

- `/voos/GRU-MCO` → 404 (slug só minúsculo).
- `/voos/xxx-yyy` → 404.
- `/destinos/nao-existe` → 404.
- `/saida/voo` sem origem/destino → 400.
- `/saida/hotel` sem destino → 200 com a busca genérica `https://search.hotellook.com/` (clique conta como `hotel:geral`).
- Oferta encerrada → `noindex`, fora do sitemap.
- Tema claro/escuro: ficha do hero e índice de `/guias` legíveis (texto não some).

## 8. CI local (igual ao workflow)

```bash
npm ci && npm test
```

O workflow em `.github/workflows/test.yml` (Node 20, `npm ci`, `npm test`) é o mesmo desenho do PR #45.
