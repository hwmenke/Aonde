// Retencao: signup com rota+preco, opt-in, descadastro, WhatsApp dry-run,
// atribuicao de links e digest semanal — sem enviar mensagem real.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { setFetchImpl, resetFetchImpl } from "../src/http.js";
import {
  subscribe,
  confirm,
  unsubscribe,
  getSubscriberByEmail,
  hashEmail,
} from "../src/newsletter/subscriberStore.js";
import { listAlertRules } from "../src/newsletter/alertRules.js";
import { dispatchAlerts } from "../src/newsletter/alertMatcher.js";
import { upsert } from "../src/store/offersStore.js";
import { processarFila } from "../src/newsletter/worker.js";
import {
  enviarWhatsapp,
  provedorWhatsappConfigurado,
  normalizarTelefoneE164,
} from "../src/newsletter/whatsappSender.js";
import { attributedOfferUrl, withAttribution } from "../src/newsletter/attribution.js";
import {
  buildWeeklyDigestEmail,
  buildWelcomeEmail,
  buildPriceAlertEmail,
} from "../src/newsletter/emailTemplates.js";
import {
  selecionarOfertasDigest,
  enviarDigestSemanal,
} from "../src/newsletter/weeklyDigest.js";
import { renderAlertsPage } from "../src/render/htmlRenderer.js";
import { estaSuprimido } from "../src/newsletter/sender.js";

function comDataDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "aonde-ret-"));
  const antes = process.env.AONDE_DATA_DIR;
  process.env.AONDE_DATA_DIR = dir;
  t.after(() => {
    if (antes === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = antes;
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function limpaEnv(t, chaves) {
  const antes = Object.fromEntries(chaves.map((k) => [k, process.env[k]]));
  for (const k of chaves) delete process.env[k];
  t.after(() => {
    for (const k of chaves) {
      if (antes[k] === undefined) delete process.env[k];
      else process.env[k] = antes[k];
    }
  });
}

async function withServer(t, extraEnv = {}) {
  comDataDir(t);
  limpaEnv(t, [
    "AONDE_EMAIL_PROVIDER",
    "AONDE_EMAIL_API_KEY",
    "AONDE_EMAIL_FROM",
    "AONDE_WHATSAPP_PROVIDER",
    "AONDE_TWILIO_ACCOUNT_SID",
    "AONDE_TWILIO_AUTH_TOKEN",
    "AONDE_TWILIO_WHATSAPP_FROM",
    "AONDE_WHATSAPP_TOKEN",
    "AONDE_WHATSAPP_PHONE_NUMBER_ID",
    "AONDE_INBOUND_RATE_LIMIT_DISABLED",
    ...Object.keys(extraEnv),
  ]);
  process.env.AONDE_INBOUND_RATE_LIMIT_DISABLED = "1";
  Object.assign(process.env, extraEnv);
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  t.after(() => server.close());
  return { baseUrl: `http://127.0.0.1:${port}`, server };
}

// ---------------------------------------------------------------------------
// Signup UI + API (rota + preco maximo)
// ---------------------------------------------------------------------------

test("/alertas mostra formulario de inscricao com rota e preco maximo", () => {
  const html = renderAlertsPage();
  assert.match(html, /data-newsletter/);
  assert.match(html, /name="origem"/);
  assert.match(html, /name="destino"/);
  assert.match(html, /name="precoAlvoReais"/);
  assert.match(html, /Criar alerta de preço/);
  assert.match(html, /link de confirmação|LGPD/i);
  assert.match(html, /data-unsubscribe/);
  assert.match(html, /Cancelar meus alertas/);
  assert.match(html, /href="\/privacidade"/);
});

test("POST /api/newsletter/subscribe com destino + precoAlvoReais cria pending_alert", async (t) => {
  const { baseUrl } = await withServer(t);
  const res = await fetch(`${baseUrl}/api/newsletter/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "rota@example.com",
      origem: "GRU",
      destino: "REC",
      precoAlvoReais: 800,
      whatsapp: "11999887766",
    }),
  });
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.status, "ok");
  // Sem provedor de e-mail: entrega indisponivel (honesto).
  assert.equal(json.entrega, "indisponivel");

  const sub = getSubscriberByEmail("rota@example.com");
  assert.ok(sub);
  assert.equal(sub.pending_alert.destino, "REC");
  assert.equal(sub.pending_alert.preco_alvo_centavos, 80000);
  assert.ok(sub.channels.includes("whatsapp"));
  assert.equal(sub.double_optin_confirmed, false);
  assert.equal(sub.consent_lgpd_at, null);
});

test("double opt-in confirma LGPD, cria AlertRule e nao expoe token", async (t) => {
  const { baseUrl } = await withServer(t);
  const s = subscribe({
    email: "optin@example.com",
    origem: "GRU",
    destino: "LIS",
    precoAlvoCentavos: 250000,
  });
  assert.equal(s.status, "pending_optin");
  assert.ok(s.token);

  const subRes = await fetch(`${baseUrl}/api/newsletter/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "outro@example.com", origem: "GRU" }),
  });
  const body = await subRes.json();
  assert.equal(body.status, "ok");
  assert.equal("token" in body, false);

  const conf = await fetch(`${baseUrl}/api/newsletter/confirm?token=${s.token}`, {
    headers: { Accept: "application/json" },
  });
  assert.equal(conf.status, 200);
  const confirmed = getSubscriberByEmail("optin@example.com");
  assert.equal(confirmed.double_optin_confirmed, true);
  assert.ok(confirmed.consent_lgpd_at);
  assert.equal(confirmed.optin_token, null);

  const rules = listAlertRules().filter((r) => r.subscriber_id === confirmed.id);
  assert.equal(rules.length, 1);
  assert.equal(rules[0].destino, "LIS");
  assert.equal(rules[0].preco_alvo_centavos, 250000);
});

test("unsubscribe e idempotente, purga PII e entra na lista de supressao", async (t) => {
  const { baseUrl } = await withServer(t);
  const s = subscribe({ email: "sair@example.com", origem: "GRU", whatsapp: "11988776655" });
  confirm(s.token);

  const r1 = await fetch(`${baseUrl}/api/newsletter/unsubscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "sair@example.com" }),
  });
  assert.equal(r1.status, 200);
  assert.equal((await r1.json()).ok, true);

  const depois = getSubscriberByEmail("sair@example.com");
  assert.equal(depois, null); // e-mail apagado — lookup por e-mail nao acha
  // Mas o registro com hash existe e esta na supressao.
  assert.equal(estaSuprimido("sair@example.com"), true);

  const r2 = await fetch(`${baseUrl}/api/newsletter/unsubscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "sair@example.com" }),
  });
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).ok, true);
});

// ---------------------------------------------------------------------------
// WhatsApp: dry-run sem credenciais; mock com Twilio
// ---------------------------------------------------------------------------

test("WhatsApp sem credenciais: dry-run, nao finge envio", async (t) => {
  comDataDir(t);
  limpaEnv(t, [
    "AONDE_WHATSAPP_PROVIDER",
    "AONDE_TWILIO_ACCOUNT_SID",
    "AONDE_TWILIO_AUTH_TOKEN",
    "AONDE_TWILIO_WHATSAPP_FROM",
  ]);
  assert.equal(provedorWhatsappConfigurado(), null);
  let rede = 0;
  setFetchImpl(async () => {
    rede++;
    return { ok: true, status: 200 };
  });
  t.after(() => resetFetchImpl());
  const r = await enviarWhatsapp({ para: "11999887766", texto: "oi" });
  assert.equal(r.ok, false);
  assert.equal(r.estado, "sem_provedor");
  assert.equal(r.dryRun, true);
  assert.equal(rede, 0);
});

test("WhatsApp com Twilio mockado envia; normaliza telefone BR", async (t) => {
  comDataDir(t);
  limpaEnv(t, [
    "AONDE_WHATSAPP_PROVIDER",
    "AONDE_TWILIO_ACCOUNT_SID",
    "AONDE_TWILIO_AUTH_TOKEN",
    "AONDE_TWILIO_WHATSAPP_FROM",
  ]);
  process.env.AONDE_WHATSAPP_PROVIDER = "twilio";
  process.env.AONDE_TWILIO_ACCOUNT_SID = "ACxxx";
  process.env.AONDE_TWILIO_AUTH_TOKEN = "token";
  process.env.AONDE_TWILIO_WHATSAPP_FROM = "whatsapp:+14155238886";

  assert.equal(normalizarTelefoneE164("(11) 99988-7766"), "5511999887766");

  let visto = null;
  setFetchImpl(async (url, opts) => {
    visto = { url: String(url), body: opts && opts.body };
    return { ok: true, status: 201, headers: new Map(), text: async () => "{}", json: async () => ({}) };
  });
  t.after(() => resetFetchImpl());

  const r = await enviarWhatsapp({ para: "11999887766", texto: "Alerta Aonde" });
  assert.equal(r.ok, true);
  assert.equal(r.estado, "enviado");
  assert.match(visto.url, /api\.twilio\.com/);
  assert.match(visto.body, /whatsapp%3A%2B5511999887766|whatsapp:\+5511999887766/);
});

test("worker: canal whatsapp sem credenciais nao chama rede e nao marca enviado", async (t) => {
  const dir = comDataDir(t);
  limpaEnv(t, [
    "AONDE_EMAIL_PROVIDER",
    "AONDE_EMAIL_API_KEY",
    "AONDE_EMAIL_FROM",
    "AONDE_WHATSAPP_PROVIDER",
  ]);
  const s = subscribe({
    email: "wa@example.com",
    origem: "GRU",
    whatsapp: "11911223344",
  });
  const { subscriber } = confirm(s.token);
  const { addAlertRule } = await import("../src/newsletter/alertRules.js");
  assert.equal(addAlertRule({ subscriberId: subscriber.id, origem: "GRU", canais: ["whatsapp"] }).ok, true);
  upsert({ id: "gru-rec", origem: "GRU", destino: "REC", preco_centavos: 58700, status: "publicada" });
  writeFileSync(
    path.join(dir, "alert_queue.jsonl"),
    JSON.stringify({
      id: "wa-1",
      queuedAt: new Date().toISOString(),
      subscriberEmailHash: hashEmail("wa@example.com"),
      canal: "whatsapp",
      offerId: "gru-rec",
      offerRoute: "GRU-REC",
      precoCentavos: 58700,
    }) + "\n",
    "utf-8"
  );
  let rede = 0;
  setFetchImpl(async () => {
    rede++;
    throw new Error("nao deveria chamar a rede");
  });
  t.after(() => resetFetchImpl());
  const r = await processarFila();
  assert.equal(r.enviados, 0);
  assert.equal(rede, 0);
  assert.equal(r.modoWhatsapp, "registro");
  const states = JSON.parse(readFileSync(path.join(dir, "alert_queue.states.json"), "utf-8"));
  assert.equal(states["wa-1"], "registro");
});

test("dispatchAlerts com assinante elegivel enfileira email+whatsapp; sem envio", async (t) => {
  const dir = comDataDir(t);
  limpaEnv(t, ["AONDE_WHATSAPP_PROVIDER", "AONDE_EMAIL_PROVIDER"]);
  const s = subscribe({
    email: "disp@example.com",
    origem: "GRU",
    destino: "REC",
    precoAlvoCentavos: 90000,
    whatsapp: "21988776655",
  });
  confirm(s.token);
  // confirm + pending_alert precisa virar regra (server faz isso; aqui simulamos)
  const { addAlertRule } = await import("../src/newsletter/alertRules.js");
  const sub = getSubscriberByEmail("disp@example.com");
  addAlertRule({
    subscriberId: sub.id,
    origem: "GRU",
    destino: "REC",
    precoAlvoCentavos: 90000,
    canais: sub.channels,
  });

  const r = dispatchAlerts([
    { id: "gru-rec", origem: "GRU", destino: "REC", preco_centavos: 58700, status: "publicada" },
  ]);
  assert.equal(r.ok, true);
  assert.ok(r.queued >= 2, "email + whatsapp");
  const fila = readFileSync(path.join(dir, "alert_queue.jsonl"), "utf-8");
  assert.match(fila, /"canal":"email"/);
  assert.match(fila, /"canal":"whatsapp"/);
  assert.doesNotMatch(fila, /disp@example\.com/);
});

// ---------------------------------------------------------------------------
// Atribuicao + templates
// ---------------------------------------------------------------------------

test("links de alerta carregam UTM de atribuicao", () => {
  const url = attributedOfferUrl("https://aonde.com.br", "gru-lis", {
    medium: "email",
    campaign: "price-alert",
  });
  assert.match(url, /utm_source=alert/);
  assert.match(url, /utm_medium=email/);
  assert.match(url, /utm_campaign=price-alert/);
  assert.match(url, /\/ofertas\/gru-lis/);

  const wa = withAttribution("https://aonde.com.br/ofertas/gru-rec", {
    source: "alert",
    medium: "whatsapp",
    campaign: "price-alert",
  });
  assert.match(wa, /utm_medium=whatsapp/);
});

test("template de alerta e digest incluem unsubscribe e precos reais", () => {
  const alerta = buildPriceAlertEmail({
    email: "a@b.com",
    origem: "GRU",
    destino: "REC",
    precoCentavos: 58700,
    offerUrl: "https://aonde.com.br/ofertas/gru-rec?utm_source=alert",
    unsubscribeUrl: "https://aonde.com.br/api/newsletter/unsubscribe?email=a%40b.com",
  });
  assert.match(alerta.html, /Cancelar inscrição/);
  assert.match(alerta.html, /utm_source=alert/);
  assert.match(alerta.textoPlano, /R\$\s*587/);
  assert.doesNotMatch(alerta.html, /ultimas horas|corra|só hoje/i);

  const digest = buildWeeklyDigestEmail({
    email: "a@b.com",
    origemPreferida: "GRU",
    ofertas: [
      {
        origem: "GRU",
        destino: "REC",
        cidade: "Recife",
        precoCentavos: 58700,
        offerUrl: "https://aonde.com.br/ofertas/gru-rec?utm_campaign=weekly-digest",
      },
    ],
    unsubscribeUrl: "https://aonde.com.br/api/newsletter/unsubscribe?email=a%40b.com",
    semanaLabel: "25 de dez.",
  });
  assert.match(digest.assunto, /achado/i);
  assert.match(digest.html, /weekly-digest/);
  assert.match(digest.html, /Cancelar inscrição/);
  assert.match(digest.textoPlano, /R\$\s*587/);

  const welcome = buildWelcomeEmail({
    email: "a@b.com",
    origem: "GRU",
    unsubscribeUrl: "https://aonde.com.br/api/newsletter/unsubscribe?email=a%40b.com",
  });
  assert.match(welcome.textoPlano, /Resumo semanal/);
  assert.match(welcome.html, /Cancelar inscrição/);
});

test("digest nunca inventa oferta: sem publicadas = sem_ofertas", async (t) => {
  comDataDir(t);
  limpaEnv(t, ["AONDE_EMAIL_PROVIDER"]);
  assert.deepEqual(selecionarOfertasDigest([]), []);
  assert.deepEqual(
    selecionarOfertasDigest([{ id: "x", origem: "GRU", destino: "REC", preco_centavos: 100, status: "rascunho" }]),
    []
  );

  const r = await enviarDigestSemanal({
    ofertas: [],
    assinantes: [{ email: "a@b.com", double_optin_confirmed: true, origem_preferida: "GRU" }],
    enviar: async () => {
      throw new Error("nao deveria enviar");
    },
  });
  assert.equal(r.motivo, "sem_ofertas");
  assert.equal(r.enviados, 0);
});

test("digest com ofertas publicadas e modo registro nao chama rede", async (t) => {
  comDataDir(t);
  limpaEnv(t, ["AONDE_EMAIL_PROVIDER", "AONDE_EMAIL_API_KEY", "AONDE_EMAIL_FROM"]);
  let chamadas = 0;
  const r = await enviarDigestSemanal({
    ofertas: [
      {
        id: "gru-rec",
        origem: "GRU",
        destino: "REC",
        preco_centavos: 58700,
        status: "publicada",
        cidade: "Recife",
      },
    ],
    assinantes: [
      {
        email: "dig@example.com",
        double_optin_confirmed: true,
        origem_preferida: "GRU",
        unsubscribed_at: null,
      },
    ],
    enviar: async () => {
      chamadas++;
      return { ok: false, estado: "sem_provedor" };
    },
  });
  assert.equal(r.enviados, 0);
  assert.equal(r.modo, "registro");
  assert.equal(chamadas, 1); // tentou o caminho, recebeu sem_provedor
});

test("worker de e-mail inclui UTM no HTML enviado (mock)", async (t) => {
  const dir = comDataDir(t);
  limpaEnv(t, ["AONDE_EMAIL_PROVIDER", "AONDE_EMAIL_API_KEY", "AONDE_EMAIL_FROM", "AONDE_SITE_URL"]);
  process.env.AONDE_EMAIL_PROVIDER = "resend";
  process.env.AONDE_EMAIL_API_KEY = "k";
  process.env.AONDE_EMAIL_FROM = "alertas@aonde.test";
  process.env.AONDE_SITE_URL = "https://aonde.test";

  const s = subscribe({ email: "utm@example.com", origem: "GRU" });
  const { subscriber } = confirm(s.token);
  const { addAlertRule } = await import("../src/newsletter/alertRules.js");
  assert.equal(addAlertRule({ subscriberId: subscriber.id, origem: "GRU", destino: "LIS" }).ok, true);
  upsert({ id: "gru-lis", origem: "GRU", destino: "LIS", preco_centavos: 184700, status: "publicada" });
  writeFileSync(
    path.join(dir, "alert_queue.jsonl"),
    JSON.stringify({
      id: "utm-1",
      queuedAt: new Date().toISOString(),
      subscriberEmailHash: hashEmail("utm@example.com"),
      canal: "email",
      offerId: "gru-lis",
      offerRoute: "GRU-LIS",
      precoCentavos: 184700,
    }) + "\n",
    "utf-8"
  );

  let htmlEnviado = "";
  setFetchImpl(async (_url, opts) => {
    const body = JSON.parse(opts.body);
    htmlEnviado = body.html || "";
    return { ok: true, status: 200, headers: new Map(), text: async () => "{}", json: async () => ({}) };
  });
  t.after(() => resetFetchImpl());

  const r = await processarFila();
  assert.equal(r.enviados, 1);
  assert.match(htmlEnviado, /utm_source=alert/);
  assert.match(htmlEnviado, /utm_medium=email/);
  assert.match(htmlEnviado, /utm_campaign=price-alert/);
  assert.match(htmlEnviado, /Cancelar inscrição/);
  assert.ok(existsSync(path.join(dir, "email_log.jsonl")));
});
