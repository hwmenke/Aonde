#!/usr/bin/env node
// Resumo semanal da metrica norte: cliques de afiliado.
//
//   node scripts/cliques-semana.js           # semana ISO atual
//   node scripts/cliques-semana.js --json
//
// Le <AONDE_DATA_DIR>/affiliate_clicks.jsonl (sem PII). Nao chama rede.

import { resumoSemanal, rotuloSemanaIso } from "../src/analytics/affiliateClicks.js";

const json = process.argv.includes("--json");
const resumo = resumoSemanal();

if (json) {
  console.log(JSON.stringify(resumo, null, 2));
  process.exit(0);
}

console.log(`Cliques de afiliado — semana ${resumo.semana || rotuloSemanaIso()}`);
console.log(`Janela: ${resumo.desde} → ${resumo.ate}`);
console.log(`Total: ${resumo.total}`);
console.log("\nPor parceiro:");
for (const [k, v] of Object.entries(resumo.porParceiro)) console.log(`  ${k}: ${v}`);
console.log("\nPor rota:");
const rotas = Object.entries(resumo.porRota);
if (!rotas.length) console.log("  (nenhuma)");
else for (const [k, v] of rotas.slice(0, 30)) console.log(`  ${k}: ${v}`);
console.log("\nPor página:");
const pags = Object.entries(resumo.porPagina);
if (!pags.length) console.log("  (nenhuma)");
else for (const [k, v] of pags.slice(0, 30)) console.log(`  ${k}: ${v}`);
console.log("\nPor local do CTA:");
const locais = Object.entries(resumo.porLocal || {});
if (!locais.length) console.log("  (nenhum)");
else for (const [k, v] of locais.slice(0, 30)) console.log(`  ${k}: ${v}`);
