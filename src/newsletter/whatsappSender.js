// ---------------------------------------------------------------------------
// ENTREGA DE ALERTAS POR WHATSAPP
//
// O formulario ja guarda o numero (channels inclui "whatsapp") e a fila ja
// emite um item por canal. Ate agora o worker ignorava o canal e so mandava
// e-mail — o numero ficava morto no store.
//
// Aqui: Twilio ou WhatsApp Cloud API (Meta), atras de env vars. SEM credenciais
// o modulo opera em dry-run / no-op e DIZ isso (estado "sem_provedor"). Nunca
// finge envio. Em testes o fetch e mockavel via http.js (setFetchImpl).
//
// LGPD: o log guarda so o hash do e-mail do assinante + os ultimos 4 digitos
// do telefone. O corpo da mensagem nao e registrado.
// ---------------------------------------------------------------------------

import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";

import { resolveDataDir, ensureDir } from "../store/dataDir.js";
import { httpRequest } from "../http.js";

function arquivoLog() {
  return path.join(resolveDataDir(), "whatsapp_log.jsonl");
}

function registrar(entrada) {
  try {
    const dir = resolveDataDir();
    ensureDir(dir);
    appendFileSync(arquivoLog(), `${JSON.stringify(entrada)}\n`, "utf-8");
  } catch {
    // Log e auditoria; falhar em gravar nao pode derrubar o envio.
  }
}

/** So digitos; prefixa 55 se parecer numero BR local (10–11 digitos). */
export function normalizarTelefoneE164(raw) {
  const digitos = String(raw || "").replace(/\D/g, "");
  if (!digitos) return "";
  if (digitos.length >= 12) return digitos;
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos;
}

function mascaraTelefone(digitos) {
  const d = String(digitos || "");
  if (d.length < 4) return "****";
  return `***${d.slice(-4)}`;
}

/**
 * Le as credenciais. Retorna null (nenhum provider pedido) ou
 * { nome, erro? } / { nome, ...creds }.
 */
export function provedorWhatsappConfigurado() {
  const nome = String(process.env.AONDE_WHATSAPP_PROVIDER || "")
    .trim()
    .toLowerCase();
  if (!nome) return null;

  if (nome === "twilio") {
    const accountSid = process.env.AONDE_TWILIO_ACCOUNT_SID;
    const authToken = process.env.AONDE_TWILIO_AUTH_TOKEN;
    const from = process.env.AONDE_TWILIO_WHATSAPP_FROM;
    if (!accountSid || !authToken || !from) {
      return {
        nome,
        erro:
          "Twilio incompleto: defina AONDE_TWILIO_ACCOUNT_SID, AONDE_TWILIO_AUTH_TOKEN e AONDE_TWILIO_WHATSAPP_FROM.",
      };
    }
    return { nome, accountSid, authToken, from };
  }

  if (nome === "meta" || nome === "cloud" || nome === "whatsapp-cloud") {
    const token = process.env.AONDE_WHATSAPP_TOKEN;
    const phoneNumberId = process.env.AONDE_WHATSAPP_PHONE_NUMBER_ID;
    if (!token || !phoneNumberId) {
      return {
        nome: "meta",
        erro: "Meta Cloud API incompleta: defina AONDE_WHATSAPP_TOKEN e AONDE_WHATSAPP_PHONE_NUMBER_ID.",
      };
    }
    return { nome: "meta", token, phoneNumberId };
  }

  return {
    nome,
    erro: `Provedor WhatsApp desconhecido: "${nome}". Use "twilio" ou "meta".`,
  };
}

/** True quando ha provedor utilizavel (nao dry-run). */
export function envioDeWhatsappDisponivel() {
  const p = provedorWhatsappConfigurado();
  return !!p && !p.erro;
}

async function enviarViaTwilio(prov, paraE164, texto) {
  const to = `whatsapp:+${paraE164}`;
  const from = String(prov.from).startsWith("whatsapp:")
    ? prov.from
    : `whatsapp:${prov.from.startsWith("+") ? prov.from : `+${prov.from}`}`;
  const body = new URLSearchParams({ To: to, From: from, Body: texto });
  const auth = Buffer.from(`${prov.accountSid}:${prov.authToken}`).toString("base64");
  return httpRequest(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(prov.accountSid)}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      retries: 0,
    }
  );
}

async function enviarViaMeta(prov, paraE164, texto) {
  return httpRequest(
    `https://graph.facebook.com/v19.0/${encodeURIComponent(prov.phoneNumberId)}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${prov.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: paraE164,
        type: "text",
        text: { preview_url: true, body: texto },
      }),
      retries: 0,
    }
  );
}

/**
 * Envia UMA mensagem de alerta por WhatsApp. Nunca lanca.
 *
 * @param {{
 *   para: string,
 *   texto: string,
 *   emailHash?: string|null,
 * }} input
 * @returns {Promise<{ok:boolean, estado:string, motivo?:string, dryRun?:boolean}>}
 */
export async function enviarWhatsapp({ para, texto, emailHash = null } = {}) {
  const e164 = normalizarTelefoneE164(para);
  const base = {
    canal: "whatsapp",
    telefoneMascarado: mascaraTelefone(e164),
    emailHash: emailHash || null,
    em: new Date().toISOString(),
  };

  if (!e164 || e164.length < 10) {
    const saida = { ok: false, estado: "falha_permanente", motivo: "telefone_invalido" };
    registrar({ ...base, ...saida });
    return saida;
  }

  const prov = provedorWhatsappConfigurado();
  if (!prov || prov.erro) {
    // DRY-RUN / no-op: credenciais ausentes. Nao finge envio.
    const saida = {
      ok: false,
      estado: "sem_provedor",
      dryRun: true,
      motivo: (prov && prov.erro) || "AONDE_WHATSAPP_PROVIDER nao definida.",
    };
    registrar({ ...base, ...saida });
    return saida;
  }

  let resposta;
  try {
    if (prov.nome === "twilio") {
      resposta = await enviarViaTwilio(prov, e164, texto);
    } else {
      resposta = await enviarViaMeta(prov, e164, texto);
    }
  } catch (err) {
    const saida = {
      ok: false,
      estado: "falha_temporaria",
      motivo: (err && err.message) || String(err),
    };
    registrar({ ...base, ...saida, provedor: prov.nome });
    return saida;
  }

  if (resposta && resposta.ok) {
    const saida = { ok: true, estado: "enviado" };
    registrar({ ...base, ...saida, provedor: prov.nome });
    return saida;
  }

  const status = resposta ? resposta.status : 0;
  const temporaria = status === 0 || status === 408 || status === 429 || status >= 500;
  const saida = {
    ok: false,
    estado: temporaria ? "falha_temporaria" : "falha_permanente",
    motivo: `HTTP ${status}`,
  };
  registrar({ ...base, ...saida, provedor: prov.nome });
  return saida;
}

/** Le o log de WhatsApp (auditoria). */
export function historicoWhatsapp() {
  try {
    return readFileSync(arquivoLog(), "utf-8")
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Texto curto do alerta de preco (templates oficiais Meta ficam para o
 * Caspar aprovar no painel; aqui usamos texto livre so via Twilio sandbox /
 * janela de servico — o dry-run cobre o caso sem credencial).
 */
export function montarTextoAlertaWhatsapp({
  origem,
  destino,
  precoLabel,
  offerUrl,
} = {}) {
  const rota = [origem, destino].filter(Boolean).join(" → ") || "sua rota";
  const linhas = [
    `Aonde — alerta de preço`,
    ``,
    `${rota}: ${precoLabel || "preço encontrado"}.`,
    `Confira no site (o valor final é o do parceiro):`,
    String(offerUrl || "").trim(),
    ``,
    `Para cancelar alertas: abra o link de descadastro no e-mail ou em aonde.com.br/alertas`,
  ];
  return linhas.join("\n");
}
