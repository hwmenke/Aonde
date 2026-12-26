#!/usr/bin/env node
// Resumo semanal da metrica norte: cliques de afiliado.
//
//   node scripts/cliques-semana.js           # semana ISO atual
//   node scripts/cliques-semana.js --json
//
// Le <AONDE_DATA_DIR>/affiliate_clicks.jsonl (sem PII). Nao chama rede.

import { resumoSemanal, rotuloSemanaIso } from "../src/analytics/affiliateClicks.js";
import { saudeOfertasAtual } from "../src/analytics/offerFreshness.js";

const json = process.argv.includes("--json");
const resumo = resumoSemanal();

let saudeOfertas = null;
try {
  saudeOfertas = saudeOfertasAtual();
} catch (err) {
  console.error("[aonde] saúde das ofertas indisponível:", err && err.message);
}

// Sem process.exit(): com stdout em pipe (64 KiB) a escrita e assincrona e
// exit() cortaria o JSON no meio. O Node sai sozinho depois do flush.
if (json) {
  process.stdout.write(JSON.stringify({ ...resumo, saudeOfertas }, null, 2) + "\n");
} else {
  imprimirLegivel();
}

function imprimirLegivel() {
  function secao(titulo, entradas, formatar) {
    console.log(`\n${titulo}`);
    if (!entradas.length) console.log("  (nenhum)");
    else for (const e of entradas) console.log(`  ${formatar(e)}`);
  }

  const largura = (lista) => lista.reduce((m, s) => Math.max(m, String(s).length), 0);

  console.log(`Cliques de afiliado — semana ${resumo.semana || rotuloSemanaIso()}`);
  console.log(`Janela: ${resumo.desde} → ${resumo.ate}`);
  console.log(`Total: ${resumo.total}`);

  const t = resumo.tendencia7d;
  const sinal = t.delta > 0 ? "+" : "";
  const pct = t.variacaoPct === null ? "n/a" : `${t.variacaoPct > 0 ? "+" : ""}${t.variacaoPct}%`;
  console.log(`\nTendência 7d: ${t.atual} vs ${t.anterior} nos 7 dias anteriores (${sinal}${t.delta}, ${pct})`);

  const parceiros = Object.entries(resumo.porParceiro);
  const wP = largura(parceiros.map(([k]) => k));
  secao("Por parceiro:", parceiros, ([k, v]) => `${k.padEnd(wP)}  ${v}`);

  const tipos = Object.entries(resumo.porTipoPagina);
  const wT = largura(tipos.map(([k]) => k));
  secao("Por tipo de página:", tipos, ([k, v]) => `${k.padEnd(wT)}  ${v}`);

  const topPags = resumo.topPaginas.slice(0, 5);
  const wG = largura(topPags.map((p) => p.pagina));
  secao("Top 5 páginas que convertem:", topPags, (p) => `${p.pagina.padEnd(wG)}  ${p.cliques}  (${p.tipo})`);

  const wR = largura(resumo.topRotas.map((r) => r.rota));
  secao("Top rotas:", resumo.topRotas, (r) => `${r.rota.padEnd(wR)}  ${r.cliques}`);

  console.log("\nFrescor do feed de ofertas:");
  if (!saudeOfertas) {
    console.log("  (indisponível)");
  } else {
    const dias = saudeOfertas.diasAteEsvaziar === null ? "n/a" : saudeOfertas.diasAteEsvaziar;
    console.log(`  Status: ${saudeOfertas.status.toUpperCase()} (${saudeOfertas.hoje} BRT)`);
    console.log(`  Ofertas: ${saudeOfertas.ativas} ativas / ${saudeOfertas.expiradas} encerradas`);
    console.log(`  Dias até esvaziar: ${dias}`);
  }
}
