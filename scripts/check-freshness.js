#!/usr/bin/env node
// Frescor do feed de ofertas: quantos achados ainda valem hoje (BRT) e em
// quantos dias o feed esvazia sem nova publicacao.
//
//   node scripts/check-freshness.js                 # resumo legivel
//   node scripts/check-freshness.js --json          # JSON
//   node scripts/check-freshness.js --now 2026-10-01
//   NOW=2026-10-01 node scripts/check-freshness.js
//   node scripts/check-freshness.js --strict        # exit 1 se warning/empty
//
// Le <AONDE_DATA_DIR>/offers.json (pode nao existir) + catalogo editorial.
// Nao chama rede. Sem PII.

import { saudeOfertasAtual, diaIsoValido } from "../src/analytics/offerFreshness.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const strict = args.includes("--strict");

function valorDe(flag) {
  const i = args.indexOf(flag);
  if (i !== -1) return args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "";
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
}

// Dia inexistente (2026-02-31) ou flag sem valor: erro, nunca o relogio em silencio.
const now = valorDe("--now");
if (now !== undefined && !diaIsoValido(now)) {
  console.error(`--now espera uma data AAAA-MM-DD valida (recebido: ${now || "(vazio)"})`);
  process.exit(2);
}
const envNow = process.env.NOW;
const envNowOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? diaIsoValido(v) : Number.isFinite(Date.parse(v)));
if (now === undefined && envNow !== undefined && envNow.trim() !== "" && !envNowOk(envNow)) {
  console.error(`NOW invalido (recebido: ${envNow})`);
  process.exit(2);
}

let saude;
try {
  saude = saudeOfertasAtual(now ? { hoje: now } : {});
} catch (err) {
  console.error("[aonde] check-freshness: falha ao avaliar ofertas:", err && err.message);
  process.exit(strict ? 1 : 0);
}

if (json) {
  console.log(JSON.stringify(saude, null, 2));
} else {
  const dias = saude.diasAteEsvaziar === null ? "n/a (ofertas sem data de ida)" : String(saude.diasAteEsvaziar);
  console.log(`Frescor do feed — ${saude.hoje} (BRT)`);
  console.log(`Status: ${saude.status.toUpperCase()}`);
  console.log(`Ofertas: ${saude.ativas} ativas / ${saude.expiradas} encerradas (total ${saude.total}, sem data ${saude.semData})`);
  console.log(`Ida ativa mais próxima: ${saude.menorIdaAtiva || "—"}`);
  console.log(`Última ida ativa: ${saude.ultimaIdaAtiva || "—"}`);
  console.log(`Dias até o feed esvaziar: ${dias}`);
}

process.exit(strict && saude.status !== "ok" ? 1 : 0);
