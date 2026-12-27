#!/usr/bin/env node
// Setup one-command do pipeline de tarifas — roda DEPOIS de preencher o .env.
//
// Uso:
//   cp .env.example .env   # preencha TRAVELPAYOUTS_* e/ou AMADEUS_*
//   node scripts/setup-fares.js
//
// Nao chama APIs pagas: so valida env (validateConfig / providerStatus) e
// imprime o proximo passo (monitor dry-run com --routes). Exit 0 se o
// minimo para afiliado OU busca ao vivo estiver pronto; exit 1 se nada.

import { validateConfig } from "../src/health.js";
import { providerStatus } from "../src/flights/fareProviders.js";

function main() {
  const config = validateConfig();
  const providers = providerStatus();

  console.log("=== Aonde — setup do pipeline de tarifas ===\n");
  console.log("Parceiros:");
  for (const [name, detail] of Object.entries(config.partners)) {
    const estado = detail.ready ? "ready" : detail.missing.length ? `faltando ${detail.missing.join(", ")}` : "parcial";
    console.log(`  - ${name}: ${estado}`);
  }

  console.log("\nPipeline:");
  console.log(
    `  monitor (Travelpayouts Data API): ${providers.travelpayouts.canSearch ? "PRONTO" : "BLOQUEADO — falta TRAVELPAYOUTS_TOKEN"}`
  );
  console.log(
    `  links afiliado (tp.media):        ${providers.travelpayouts.canAffiliateLinks ? "PRONTO" : "BLOQUEADO — falta TRAVELPAYOUTS_MARKER"}`
  );
  console.log(
    `  /resultados ao vivo (Amadeus):    ${providers.amadeus.canSearch ? "PRONTO" : "BLOQUEADO — falta AMADEUS_CLIENT_ID/SECRET"}`
  );

  console.log("\nCredenciais que o Caspar precisa para tarifas ao vivo:");
  console.log("  TRAVELPAYOUTS_MARKER   — Partner ID em travelpayouts.com → Profile");
  console.log("  TRAVELPAYOUTS_TOKEN    — API token (Data API / monitor)");
  console.log("  AMADEUS_CLIENT_ID      — API Key em developers.amadeus.com");
  console.log("  AMADEUS_CLIENT_SECRET  — API Secret (par do ID)");
  console.log("  AMADEUS_ENV            — test (sandbox) ou production");

  if (!providers.travelpayouts.canSearch && !providers.amadeus.canSearch) {
    console.log("\nNenhuma credencial de busca configurada.");
    console.log("Preencha o .env (veja .env.example e docs/FARE-PIPELINE.md) e rode de novo.");
    process.exitCode = 1;
    return;
  }

  console.log("\nProximos passos (quando houver token):");
  if (providers.travelpayouts.canSearch) {
    console.log("  node scripts/monitor.js --routes GRU-MCO,GRU-EZE,GIG-SSA --media-fallback amadeus");
  } else {
    console.log("  (monitor: configure TRAVELPAYOUTS_TOKEN primeiro)");
  }
  if (providers.amadeus.canSearch) {
    console.log("  node scripts/serve.js   # depois abra /resultados?origem=GRU&destino=MCO");
  }
  console.log("\nAgendamento (cron, horario de Brasilia ≈ UTC−3):");
  console.log("  0 12 * * *  cd /caminho/do/aonde && node scripts/monitor.js --routes GRU-MCO,GRU-EZE,GIG-SSA --media-fallback amadeus >> logs/monitor.log 2>&1");
  console.log("\nOK — setup concluido sem chamar API paga.");
}

main();
