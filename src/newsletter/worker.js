// ---------------------------------------------------------------------------
// WORKER DA FILA DE ALERTAS — pega o que dispatchAlerts enfileirou e manda.
//
// A fila (`alert_queue.jsonl`) e append-only: dispatchAlerts escreve, o worker
// le. Como o arquivo nunca e reescrito no meio do caminho, uma queda no meio
// do processamento nao corrompe nada — o worker recomeca do checkpoint.
//
// IDEMPOTENCIA: o checkpoint guarda quantas linhas ja foram processadas. Rodar
// o worker duas vezes seguidas NAO reenvia o que ja saiu. Isso importa porque
// o cron pode disparar em paralelo com uma execucao manual, e e-mail repetido
// e a forma mais rapida de perder um assinante.
//
// CANAIS: item.canal === "whatsapp" vai para whatsappSender (dry-run sem
// credenciais); o restante continua em e-mail.
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync, openSync, closeSync, writeSync, unlinkSync, existsSync, statSync } from "node:fs";
import path from "node:path";

import { resolveDataDir, ensureDir } from "../store/dataDir.js";
import { enviarEmail, provedorConfigurado } from "./sender.js";
import { buildPriceAlertEmail } from "./emailTemplates.js";
import { listSubscribers, hashEmail } from "./subscriberStore.js";
import { getConfig } from "../config.js";
import { attributedOfferUrl } from "./attribution.js";
import {
  enviarWhatsapp,
  montarTextoAlertaWhatsapp,
  provedorWhatsappConfigurado,
} from "./whatsappSender.js";
import { formatBRL } from "../render/texto.js";
import { getOffer } from "../store/offersStore.js";
import { OFFERS as CONTENT_OFFERS } from "../render/aondeContent.js";
import { ofertaPodeSerEnviada, precoCentavosDaOferta } from "../offers/elegibilidade.js";
import { matchAlerts } from "./alertMatcher.js";
import { listAlertRules } from "./alertRules.js";

function arquivoFila() {
  return path.join(resolveDataDir(), "alert_queue.jsonl");
}
function arquivoCheckpoint() {
  return path.join(resolveDataDir(), "alert_queue.checkpoint");
}
function arquivoEstados() {
  return path.join(resolveDataDir(), "alert_queue.states.json");
}
function arquivoLock() {
  return path.join(resolveDataDir(), "alert_queue.lock");
}

function lerEstados() {
  try {
    const data = JSON.parse(readFileSync(arquivoEstados(), "utf-8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function gravarEstados(estados) {
  ensureDir(resolveDataDir());
  writeFileSync(arquivoEstados(), JSON.stringify(estados), "utf-8");
}

// Dois workers ao mesmo tempo não podem mandar a mesma linha. O lock é
// exclusivo (wx). Lock abandonado há mais de 2 minutos é descartado.
function adquirirLock() {
  const lock = arquivoLock();
  ensureDir(resolveDataDir());
  try {
    if (existsSync(lock)) {
      const idade = Date.now() - statSync(lock).mtimeMs;
      if (idade < 120000) return null;
      unlinkSync(lock);
    }
  } catch {
    return null;
  }
  try {
    const fd = openSync(lock, "wx");
    writeSync(fd, String(process.pid));
    closeSync(fd);
    return lock;
  } catch {
    return null;
  }
}

function lerCheckpoint() {
  try {
    const n = Number.parseInt(readFileSync(arquivoCheckpoint(), "utf-8").trim(), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function gravarCheckpoint(n) {
  const dir = resolveDataDir();
  ensureDir(dir);
  writeFileSync(arquivoCheckpoint(), String(n), "utf-8");
}

function lerFila() {
  try {
    return readFileSync(arquivoFila(), "utf-8")
      .split("\n")
      .filter((l) => l.trim());
  } catch {
    return [];
  }
}

/**
 * Acha o assinante pelo hash do e-mail — a fila NUNCA guarda o endereco, so o
 * hash. Depois do descadastro o registro guarda `email_hash` e perde o e-mail,
 * entao as duas formas precisam casar.
 */
function assinantePorHash(hash, assinantes) {
  return (
    assinantes.find(
      (s) => s && (s.email_hash === hash || (s.email && hashEmail(s.email) === hash))
    ) || null
  );
}

/**
 * A oferta da linha como esta AGORA, ou null se nao pode mais ser anunciada. Ela
 * pode ter vencido, saido do ar ou mudado de moeda ou de preco enquanto esperava
 * na fila; quem envia usa sempre o preco devolvido aqui, nunca o da linha.
 * Mesma precedencia da pagina /ofertas/:id: o store manda, e o editorial so vale
 * para id fora do store.
 * Oferta que nao existe mais tambem nao sai (o link daria 404).
 */
function ofertaAtual(offerId, agora) {
  if (!offerId) return null;
  const doStore = getOffer(offerId);
  if (doStore && doStore.status !== "publicada") return null;
  const oferta = doStore || CONTENT_OFFERS.find((o) => o.id === offerId);
  if (!ofertaPodeSerEnviada(oferta, agora)) return null;
  const preco = precoCentavosDaOferta(oferta);
  return preco === null ? null : { ...oferta, preco_centavos: preco };
}

/** A oferta atual ainda atende a alguma regra do assinante, neste canal? */
function atendeRegra(oferta, sub, canal, agora) {
  return matchAlerts(oferta, { rules: listAlertRules(), subscribers: [sub], agora }).some(
    (m) => String(m.canal || "email").toLowerCase() === canal
  );
}

/**
 * Processa a fila de alertas pendentes. O relogio (`now`) e lido de novo a cada
 * linha: uma tarifa que vence no meio da rodada nao sai para os proximos.
 * `agora` congela o instante da rodada inteira.
 *
 * @param {{limite?: number, agora?: Date, now?: () => Date|number}} [opts]
 * @returns {Promise<{ok:boolean, lidos:number, enviados:number, pulados:number, falhas:number, modo:string}>}
 */
export async function processarFila({ limite = 200, agora, now = () => agora ?? new Date() } = {}) {
  const lock = adquirirLock();
  if (!lock) {
    return {
      ok: true,
      lidos: 0,
      enviados: 0,
      pulados: 0,
      falhas: 0,
      modo: "bloqueado",
      pendentesRestantes: 0,
      motivo: "em-andamento",
    };
  }
  try {
    return await processarFilaInterna({ limite, now });
  } finally {
    try {
      unlinkSync(lock);
    } catch {
      // O próximo worker descarta lock antigo pelo prazo.
    }
  }
}

async function processarFilaInterna({ limite, now }) {
  const linhas = lerFila();
  const jaFeitos = lerCheckpoint();
  const pendentes = linhas.slice(jaFeitos, jaFeitos + limite);
  const estados = lerEstados();

  const provEmail = provedorConfigurado();
  const provWa = provedorWhatsappConfigurado();
  // `modo` permanece o do e-mail (compat com scripts/enviar-alertas.js e testes).
  const modo = !provEmail || provEmail.erro ? "registro" : provEmail.nome;
  const modoWhatsapp = !provWa || provWa.erro ? "registro" : provWa.nome;

  let enviados = 0;
  let pulados = 0;
  let falhas = 0;
  let processadas = 0;

  for (let i = 0; i < pendentes.length; i++) {
    const linha = pendentes[i];
    processadas++;
    let item;
    try {
      item = JSON.parse(linha);
    } catch {
      pulados++;
      continue; // linha corrompida nao trava a fila
    }

    const chave = item && item.id ? String(item.id) : `linha:${jaFeitos + i}`;
    if (estados[chave] === "enviado") {
      pulados++;
      continue;
    }

    // Relê o store imediatamente antes do envio: descadastro no meio da fila
    // não pode receber o e-mail que já estava na linha.
    const assinantes = listSubscribers();
    const sub = assinantePorHash(item.subscriberEmailHash, assinantes);
    // Assinante apagado, descadastrado ou com a PII removida: nao ha para quem
    // mandar, e isso NAO e falha — e o sistema respeitando o descadastro.
    if (!sub || !sub.double_optin_confirmed || sub.unsubscribed_at) {
      pulados++;
      continue;
    }

    const canal = String(item.canal || "email").toLowerCase();
    const agora = now();
    const oferta = ofertaAtual(item.offerId, agora);
    if (!oferta || !atendeRegra(oferta, sub, canal, agora)) {
      pulados++;
      estados[chave] = "pulado";
      gravarEstados(estados);
      continue;
    }

    const base = getConfig().siteUrl;
    const origem = String(oferta.origem).toUpperCase();
    const destino = String(oferta.destino || "").toUpperCase() || null;
    const offerUrl = attributedOfferUrl(base, oferta.id, {
      medium: canal === "whatsapp" ? "whatsapp" : "email",
      campaign: "price-alert",
      content: oferta.id,
    });
    const unsubscribeUrl = sub.email
      ? `${base}/api/newsletter/unsubscribe?email=${encodeURIComponent(sub.email)}`
      : `${base}/alertas`;

    estados[chave] = "reivindicado";
    gravarEstados(estados);

    let r;
    if (canal === "whatsapp") {
      if (!sub.whatsapp) {
        pulados++;
        estados[chave] = "pulado";
        gravarEstados(estados);
        continue;
      }
      const texto = montarTextoAlertaWhatsapp({
        origem,
        destino,
        precoLabel: formatBRL(oferta.preco_centavos),
        offerUrl,
      });
      r = await enviarWhatsapp({
        para: sub.whatsapp,
        texto,
        emailHash: item.subscriberEmailHash,
      });
    } else {
      if (!sub.email) {
        pulados++;
        estados[chave] = "pulado";
        gravarEstados(estados);
        continue;
      }
      const { assunto, textoPlano, html } = buildPriceAlertEmail({
        email: sub.email,
        origem,
        destino,
        precoCentavos: oferta.preco_centavos,
        offerUrl,
        unsubscribeUrl,
      });
      r = await enviarEmail({ para: sub.email, assunto, textoPlano, html });
    }

    if (r.ok) {
      enviados++;
      estados[chave] = "enviado";
      gravarEstados(estados);
    } else if (r.estado === "falha_temporaria") {
      // Para AQUI e nao avanca o checkpoint alem desta linha: na proxima
      // rodada ela e retentada, em vez de ser perdida.
      delete estados[chave];
      gravarEstados(estados);
      console.error(
        "[aonde-affiliates] Falha temporária ao enviar alerta; a linha volta para a fila.",
        r.motivo || r.estado || ""
      );
      falhas++;
      processadas--;
      break;
    } else if (r.estado === "sem_provedor") {
      // Dry-run: credenciais ausentes. Avanca o checkpoint para nao travar a
      // fila, mas NAO marca como enviado — o log do canal registra o dry-run.
      estados[chave] = "registro";
      gravarEstados(estados);
      pulados++;
    } else {
      estados[chave] = "falha";
      gravarEstados(estados);
      console.error("[aonde-affiliates] Falha ao enviar alerta:", (r && (r.motivo || r.estado)) || "falha");
      pulados++;
    }
  }

  if (processadas > 0) gravarCheckpoint(jaFeitos + processadas);

  return {
    ok: true,
    lidos: pendentes.length,
    enviados,
    pulados,
    falhas,
    modo,
    modoWhatsapp,
    pendentesRestantes: Math.max(0, linhas.length - (jaFeitos + processadas)),
  };
}
