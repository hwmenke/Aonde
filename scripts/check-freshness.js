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

import { saudeOfertasAtual, diaIsoValido, referenciaValida } from "../src/analytics/offerFreshness.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const strict = args.includes("--strict");

function valorDe(flag) {
  const i = args.indexOf(flag);
  if (i !== -1) return args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "";
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
}

// Sem process.exit(): com stdout em pipe a escrita e assincrona e exit()
// cortaria o JSON. process.exitCode deixa o Node sair depois do flush.
function main() {
  // Dia inexistente (2026-02-31) ou flag sem valor: erro, nunca o relogio em silencio.
  const now = valorDe("--now");
  if (now !== undefined && !diaIsoValido(now)) {
    console.error(`--now espera uma data AAAA-MM-DD valida (recebido: ${now || "(vazio)"})`);
    return 2;
  }
  // NOW aceita dia ou instante ISO; o prefixo AAAA-MM-DD e conferido no
  // calendario ("2026-02-30T12:00:00Z" nao rola para 2026-03-02).
  const envNow = process.env.NOW;
  if (now === undefined && envNow !== undefined && envNow.trim() !== "" && !referenciaValida(envNow)) {
    console.error(`NOW invalido (recebido: ${envNow})`);
    return 2;
  }

  let saude;
  try {
    saude = saudeOfertasAtual(now ? { hoje: now } : {});
  } catch (err) {
    // Store ilegivel: /ofertas tambem nao renderiza; nunca reporta "ok".
    console.error("[aonde] check-freshness: falha ao avaliar ofertas:", err && err.message);
    return 1;
  }

  if (json) {
    process.stdout.write(JSON.stringify(saude, null, 2) + "\n");
  } else {
    const dias = saude.diasAteEsvaziar === null ? "n/a (ofertas sem data de ida)" : String(saude.diasAteEsvaziar);
    console.log(`Frescor do feed — ${saude.hoje} (BRT)`);
    console.log(`Status: ${saude.status.toUpperCase()}`);
    console.log(`Ofertas: ${saude.ativas} ativas / ${saude.expiradas} encerradas (total ${saude.total}, sem data ${saude.semData})`);
    console.log(`Ida ativa mais próxima: ${saude.menorIdaAtiva || "—"}`);
    console.log(`Última ida ativa: ${saude.ultimaIdaAtiva || "—"}`);
    console.log(`Dias até o feed esvaziar: ${dias}`);
  }
  return strict && saude.status !== "ok" ? 1 : 0;
}

process.exitCode = main();
