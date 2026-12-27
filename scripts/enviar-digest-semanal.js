#!/usr/bin/env node
// ---------------------------------------------------------------------------
// RESUMO SEMANAL — envia digest das ofertas JA PUBLICADAS.
//
//   node scripts/enviar-digest-semanal.js
//   node scripts/enviar-digest-semanal.js --json
//   node scripts/enviar-digest-semanal.js --limite 3
//
// Sem AONDE_EMAIL_PROVIDER: modo registro (nao finge envio).
// Sem ofertas publicadas: sai com enviados=0 e motivo=sem_ofertas — nunca
// inventa preco.
// ---------------------------------------------------------------------------

import { enviarDigestSemanal } from "../src/newsletter/weeklyDigest.js";
import { provedorConfigurado } from "../src/newsletter/sender.js";

function arg(nome, padrao = null) {
  const i = process.argv.indexOf(`--${nome}`);
  if (i === -1) return padrao;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : true;
}

const limite = Number.parseInt(arg("limite", "5"), 10) || 5;
const prov = provedorConfigurado();

const r = await enviarDigestSemanal({ limitePorPessoa: limite });

if (arg("json")) {
  console.log(JSON.stringify(r, null, 2));
} else {
  if (r.modo === "registro") {
    console.log("MODO REGISTRO — nenhum e-mail de digest foi enviado de verdade.");
    console.log(prov && prov.erro ? `  Motivo: ${prov.erro}` : "  Motivo: AONDE_EMAIL_PROVIDER nao definida.");
    console.log("  Configure AONDE_EMAIL_PROVIDER, AONDE_EMAIL_API_KEY e AONDE_EMAIL_FROM (ver .env.example).\n");
  }
  if (r.motivo === "sem_ofertas") {
    console.log("Sem ofertas publicadas no store — nada a enviar (nao inventamos preço).\n");
  }
  console.log(`Candidatos (confirmados): ${r.candidatos}`);
  console.log(`Enviados:                 ${r.enviados}`);
  console.log(`Pulados:                  ${r.pulados}`);
  console.log(`Falhas temporarias:       ${r.falhas}`);
}
if (r.falhas > 0) process.exitCode = 1;
