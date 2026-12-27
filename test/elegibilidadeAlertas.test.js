// H4 / M2 / M4 da revisao adversarial: alerta, resumo semanal e seletor de
// origem nao podem anunciar oferta vencida, nao publicada ou em outra moeda,
// nem montar rota impossivel.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { fixaRelogio } from "../scripts/test-support/relogio.js";
import { createServer } from "../src/server.js";
import { runMonitor } from "../src/monitor.js";
import { setFetchImpl, resetFetchImpl, clearHttpCache } from "../src/http.js";
import { upsert, getOffer } from "../src/store/offersStore.js";
import { subscribe, confirm, hashEmail } from "../src/newsletter/subscriberStore.js";
import { addAlertRule, listAlertRules, removeAlertRule } from "../src/newsletter/alertRules.js";
import { dispatchAlerts } from "../src/newsletter/alertMatcher.js";
import { processarFila } from "../src/newsletter/worker.js";
import { selecionarOfertasDigest, enviarDigestSemanal } from "../src/newsletter/weeklyDigest.js";
import {
  moedaDaOferta,
  ofertaExpirada,
  ofertaPodeSerEnviada,
  precoCentavosDaOferta,
  viagemAindaVale,
} from "../src/offers/elegibilidade.js";
import { idaDaOferta, ofertaEncerrada, periodoDaOferta } from "../src/offerDeparture.js";
import { toOffer } from "../src/offerAdapter.js";
import { origemValidaPara } from "../src/render/aeroportos.js";
import { renderOfferPage } from "../src/render/htmlRenderer.js";
import { OFFERS } from "../src/render/aondeContent.js";

// Antes da ida de todas as ofertas editoriais: /saida/:id nao abre voo que ja partiu.
const ANTES_DAS_IDAS = "2026-08-30";

const HOJE = "2026-10-03";
const PASSADO = "2026-10-02T10:00:00Z";
const FUTURO = "2026-10-20T10:00:00Z";
const CAMPOS_VALIDADE = [
  "expires_at",
  "supplier_expires_at",
  "expiresAt",
  "supplierExpiresAt",
  "expira_em",
  "expiraEm",
];
const EMAIL = "leitor@example.com";

const oferta = (extra = {}) => ({
  id: "gru-lis",
  origem: "GRU",
  destino: "LIS",
  preco_centavos: 26800,
  moeda: "BRL",
  ida: "2026-11-10",
  volta: "2026-11-20",
  status: "publicada",
  ...extra,
});

const INELEGIVEIS = {
  rascunho: { status: "rascunho" },
  expirada: { status: "expirada" },
  embarcada: { ida: "2026-10-01" },
  dolar: { moeda: "USD" },
  "dolar em currency": { moeda: undefined, currency: "usd" },
  ...Object.fromEntries(CAMPOS_VALIDADE.map((c) => [`${c} vencido`, { [c]: PASSADO }])),
};

function ambiente(t, env = {}, hoje = HOJE) {
  const dir = mkdtempSync(path.join(tmpdir(), "aonde-eleg-"));
  const novo = {
    AONDE_DATA_DIR: dir,
    AONDE_EMAIL_PROVIDER: "resend",
    AONDE_EMAIL_API_KEY: "k",
    AONDE_EMAIL_FROM: "a@example.com",
    ...env,
  };
  const antes = Object.fromEntries(Object.keys(novo).map((k) => [k, process.env[k]]));
  Object.assign(process.env, novo);
  t.after(() => {
    resetFetchImpl();
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  fixaRelogio(t, hoje);
  return dir;
}

function assinante(regra = { origem: "GRU", destino: "LIS", precoAlvoCentavos: 30000 }) {
  const c = confirm(subscribe({ email: EMAIL, origem: "GRU" }).token);
  assert.equal(addAlertRule({ subscriberId: c.subscriber.id, ...regra }).ok, true);
}

function contaEnvios() {
  const envios = [];
  setFetchImpl(async (_url, opts) => {
    envios.push(JSON.parse(opts.body));
    return { ok: true, status: 200, headers: new Map(), text: async () => "{}", json: async () => ({}) };
  });
  return envios;
}

// --- regras puras ----------------------------------------------------------

test("validade so-dia vale ate o fim do dia; ilegivel encerra", () => {
  assert.equal(ofertaExpirada({ expires_at: "2026-10-03" }, HOJE), false);
  assert.equal(ofertaExpirada({ expires_at: "2026-10-02" }, HOJE), true);
  assert.equal(ofertaExpirada({ expires_at: "em breve" }, HOJE), true);
  assert.equal(ofertaExpirada({ expires_at: FUTURO, supplier_expires_at: PASSADO }, HOJE), true);
  const agora = new Date("2026-10-03T12:00:00Z");
  assert.equal(ofertaExpirada({ expiresAt: "2026-10-03T11:59:00Z" }, agora), true);
  assert.equal(ofertaExpirada({ expiresAt: "2026-10-03T12:01:00Z" }, agora), false);
});

test("moeda: campo explicito, rotulo editorial, e BRL quando vazia", () => {
  assert.equal(moedaDaOferta({ moeda: "usd" }), "USD");
  assert.equal(moedaDaOferta({ preco: "USD $268" }), "USD");
  assert.equal(moedaDaOferta({ preco: "R$ 1.320", preco_usd: "$259" }), "BRL");
  assert.equal(moedaDaOferta({ preco_centavos: 100 }), "BRL");
});

// --- H4: fila ---------------------------------------------------------------

test("dispatchAlerts so enfileira oferta publicada, no ar e em reais", (t) => {
  const dir = ambiente(t);
  assinante();
  for (const [caso, extra] of Object.entries(INELEGIVEIS)) {
    assert.equal(dispatchAlerts([oferta(extra)]).queued, 0, caso);
  }
  assert.equal(existsSync(path.join(dir, "alert_queue.jsonl")), false);
  assert.equal(dispatchAlerts([oferta({ expires_at: FUTURO })]).queued, 1);
});

test("monitor grava moeda e validade e so alerta oferta publicada em reais", async (t) => {
  const dir = ambiente(t, { TRAVELPAYOUTS_TOKEN: "fake", TRAVELPAYOUTS_MARKER: "1" });
  assinante();
  let expires = FUTURO;
  setFetchImpl(async () =>
    new Response(
      JSON.stringify({
        success: true,
        data: [
          {
            origin: "GRU",
            destination: "LIS",
            price: 268,
            departure_at: "2026-11-10T10:00:00Z",
            return_at: "2026-11-20T10:00:00Z",
            expires_at: expires,
            link: "/search/x",
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )
  );
  const roda = (opts) => {
    clearHttpCache();
    return runMonitor({ routes: [{ origin: "GRU", destination: "LIS" }], ...opts });
  };

  const rascunho = await roda({});
  assert.equal(rascunho.offers.length, 1);
  assert.equal(rascunho.alerts.queued, 0, "rascunho");

  assert.equal((await roda({ draftStatus: "publicada", currency: "USD" })).alerts.queued, 0, "USD");
  assert.equal(getOffer("gru-lis").moeda, "USD");

  expires = PASSADO;
  assert.equal((await roda({ draftStatus: "publicada" })).alerts.queued, 0, "vencida");
  assert.equal(getOffer("gru-lis").supplier_expires_at, PASSADO);
  assert.equal(existsSync(path.join(dir, "alert_queue.jsonl")), false);

  expires = FUTURO;
  assert.equal((await roda({ draftStatus: "publicada" })).alerts.queued, 1, "publicada em reais");
});

// --- H4: envio --------------------------------------------------------------

test("worker revalida a oferta antes de enviar", async (t) => {
  const dir = ambiente(t);
  assinante();
  const envios = contaEnvios();

  upsert(oferta({ id: "valida" }));
  const casos = Object.entries(INELEGIVEIS);
  casos.forEach(([, extra], i) => upsert(oferta({ id: `ruim-${i}`, ...extra })));
  // gru-scl e editorial em dolar; gru-eze e editorial e ja embarcou.
  const ids = [...casos.map((_, i) => `ruim-${i}`), "nao-existe", null, "gru-scl", "gru-eze", "valida"];
  writeFileSync(
    path.join(dir, "alert_queue.jsonl"),
    ids
      .map((offerId, i) =>
        JSON.stringify({
          id: `linha-${i}`,
          queuedAt: new Date().toISOString(),
          subscriberEmailHash: hashEmail(EMAIL),
          canal: "email",
          offerId,
          offerRoute: "GRU-LIS",
          precoCentavos: 26800,
        })
      )
      .join("\n") + "\n"
  );

  const r = await processarFila();
  assert.equal(r.enviados, 1);
  assert.equal(r.pulados, ids.length - 1);
  assert.equal(r.pendentesRestantes, 0);
  assert.equal(envios.length, 1);
  assert.match(envios[0].html, /\/ofertas\/valida/);
  const estados = JSON.parse(readFileSync(path.join(dir, "alert_queue.states.json"), "utf-8"));
  assert.equal(estados["linha-0"], "pulado");
});

test("oferta despublicada entre a fila e o envio nao sai", async (t) => {
  ambiente(t);
  assinante();
  const envios = contaEnvios();
  upsert(oferta());
  assert.equal(dispatchAlerts([getOffer("gru-lis")]).queued, 1);
  upsert(oferta({ status: "rascunho" }));
  const r = await processarFila();
  assert.equal(r.enviados, 0);
  assert.equal(r.pulados, 1);
  assert.equal(envios.length, 0);
});

// --- H4: formulario ---------------------------------------------------------

test("formulario de alerta so leva preco-alvo quando a oferta esta em reais", () => {
  const form = (o) => /<form class="det-alert"[\s\S]*?<\/form>/.exec(renderOfferPage(o, { hoje: HOJE }))[0];
  assert.match(form(oferta()), /name="precoAlvoCentavos" value="26800"/);
  for (const o of [oferta({ moeda: "USD" }), OFFERS.find((x) => x.id === "gru-scl")]) {
    const html = form(o);
    assert.doesNotMatch(html, /precoAlvoCentavos|abaixo de|R\$|US\$/);
    assert.match(html, /name="destino"/);
  }
});

// --- M2: resumo semanal -----------------------------------------------------

test("digest: oferta invalida mais barata nao desloca a valida em reais", async (t) => {
  ambiente(t);
  const valida = oferta({ id: "valida", preco_centavos: 184700 });
  for (const [caso, extra] of Object.entries(INELEGIVEIS)) {
    const ruim = oferta({ id: "ruim", ...extra });
    assert.deepEqual(
      selecionarOfertasDigest([ruim, valida], { limite: 1 }).map((o) => o.id),
      ["valida"],
      caso
    );
  }
  const assinantes = [{ email: EMAIL, double_optin_confirmed: true, origem_preferida: "GRU" }];
  const textos = [];
  const enviar = async (m) => {
    textos.push(m.textoPlano);
    return { ok: true };
  };
  const ofertas = [oferta({ id: "usd", moeda: "USD" }), oferta({ id: "velha", expires_at: PASSADO }), valida];
  await enviarDigestSemanal({ ofertas, assinantes, enviar });
  assert.equal(textos.length, 1);
  assert.match(textos[0], /R\$ 1\.847/);
  assert.doesNotMatch(textos[0], /R\$ 268/);

  // `agora` injetado vale para a selecao inteira.
  const depois = await enviarDigestSemanal({ ofertas, assinantes, enviar, agora: new Date("2026-11-11T12:00:00Z") });
  assert.equal(depois.motivo, "sem_ofertas");
});

test("oferta editorial sem status segue a mesma regra de validade e moeda", () => {
  assert.equal(ofertaPodeSerEnviada(OFFERS.find((o) => o.id === "gig-ssa"), HOJE), true);
  assert.equal(ofertaPodeSerEnviada(OFFERS.find((o) => o.id === "gru-scl"), HOJE), false);
  assert.equal(ofertaPodeSerEnviada(OFFERS.find((o) => o.id === "gru-eze"), HOJE), false);
  assert.equal(ofertaPodeSerEnviada(undefined, HOJE), false);
});

// --- M4: origem -------------------------------------------------------------

test("origemValidaPara recusa desconhecida, destino e mesma cidade", () => {
  assert.equal(origemValidaPara("rec", "SSA"), true);
  assert.equal(origemValidaPara("BEL", "SSA"), true); // conhecido so no catalogo do adapter
  assert.equal(origemValidaPara("ZZZ", "SSA"), false);
  assert.equal(origemValidaPara("SSA", "SSA"), false);
  assert.equal(origemValidaPara("SDU", "GIG"), false);
  assert.equal(origemValidaPara("BUE", "EZE"), false);
});

async function sobe(t) {
  const dir = ambiente(t, { TRAVELPAYOUTS_MARKER: "marker-x", AONDE_INBOUND_RATE_LIMIT_DISABLED: "1" });
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}

test("seletor de origem nao oferece o destino da oferta", async (t) => {
  const { base } = await sobe(t);
  for (const p of ["/ofertas/gig-ssa", "/ofertas/rec-gig"]) {
    const destino = p.slice(-3).toUpperCase();
    const html = await (await fetch(base + p)).text();
    const select = /<select[^>]*data-origin-selector[\s\S]*?<\/select>/.exec(html)[0];
    assert.doesNotMatch(select, new RegExp(`value="${destino}"`), p);
    assert.match(select, /value="GRU"/);
    assert.match(select, new RegExp(`value="${p.slice(9, 12).toUpperCase()}"[^>]* selected`));
  }
});

test("/saida/:id ignora origem igual ao destino ou desconhecida", async (t) => {
  fixaRelogio(t, ANTES_DAS_IDAS);
  const { base, dir } = await sobe(t);
  for (const origem of ["SSA", "ssa", "ZZZ"]) {
    const res = await fetch(`${base}/saida/gig-ssa?origem=${origem}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /GIG0711SSA14111/, origem);
    assert.doesNotMatch(html, /(SSA|ZZZ)0711SSA|gig-ssa_/, origem);
  }
  assert.match(await (await fetch(`${base}/saida/gig-ssa?origem=REC`)).text(), /REC0711SSA14111/);
  const rotas = readFileSync(path.join(dir, "affiliate_clicks.jsonl"), "utf-8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l).route);
  assert.deepEqual(rotas, ["GIG-SSA", "GIG-SSA", "GIG-SSA", "REC-SSA"]);
});

test("/saida/voo recusa origem desconhecida, igual ao destino ou da mesma cidade", async (t) => {
  const { base, dir } = await sobe(t);
  for (const qs of [
    "origem=ZZZ&destino=REC",
    "origem=REC&destino=rec",
    "origem=GRU&destino=CGH",
    "origem=gig&destino=sdu",
    "origem=EZE&destino=BUE",
  ]) {
    const res = await fetch(`${base}/saida/voo?${qs}`);
    assert.equal(res.status, 400, qs);
    assert.match((await res.json()).error, /IATA/);
  }
  assert.equal(existsSync(path.join(dir, "affiliate_clicks.jsonl")), false);
  assert.equal((await fetch(`${base}/saida/voo?origem=BEL&destino=REC`)).status, 200);
});

// --- Rodada 2B ---------------------------------------------------------------

test("H5: worker envia o preco ATUAL, nunca o da fila", async (t) => {
  ambiente(t);
  assinante({ origem: "GRU", destino: "LIS", precoAlvoCentavos: 20000 });
  const envios = contaEnvios();
  upsert(oferta({ preco_centavos: 12345 }));
  assert.equal(dispatchAlerts([getOffer("gru-lis")]).queued, 1);
  upsert(oferta({ preco_centavos: 15000 }));
  assert.equal((await processarFila()).enviados, 1);
  const corpo = JSON.stringify(envios[0]);
  assert.match(corpo, /R\$\s150/);
  assert.doesNotMatch(corpo, /123,45/);
});

test("H5: preco atual acima do alvo descarta o alerta", async (t) => {
  ambiente(t);
  assinante({ origem: "GRU", destino: "LIS", precoAlvoCentavos: 20000 });
  const envios = contaEnvios();
  upsert(oferta({ preco_centavos: 12345 }));
  assert.equal(dispatchAlerts([getOffer("gru-lis")]).queued, 1);
  upsert(oferta({ preco_centavos: 90000 }));
  const r = await processarFila();
  assert.deepEqual([r.enviados, r.pulados, r.pendentesRestantes], [0, 1, 0]);
  assert.equal(envios.length, 0);
});

test("H5: sem preco atual ou sem regra, o alerta nao sai", async (t) => {
  for (const caso of ["preco", "regra"]) {
    await t.test(caso, async (t) => {
      ambiente(t);
      assinante({ origem: "GRU", destino: "LIS" });
      const envios = contaEnvios();
      upsert(oferta());
      assert.equal(dispatchAlerts([getOffer("gru-lis")]).queued, 1);
      if (caso === "preco") upsert(oferta({ preco_centavos: null }));
      else removeAlertRule(listAlertRules()[0].id);
      assert.equal((await processarFila()).pulados, 1);
      assert.equal(envios.length, 0);
    });
  }
});

test("H5: WhatsApp tambem leva o preco atual", async (t) => {
  ambiente(t, {
    AONDE_WHATSAPP_PROVIDER: "twilio",
    AONDE_TWILIO_ACCOUNT_SID: "AC1",
    AONDE_TWILIO_AUTH_TOKEN: "t",
    AONDE_TWILIO_WHATSAPP_FROM: "+14155238886",
  });
  const c = confirm(subscribe({ email: EMAIL, origem: "GRU", whatsapp: "11999887766" }).token);
  addAlertRule({ subscriberId: c.subscriber.id, origem: "GRU", precoAlvoCentavos: 20000, canais: ["whatsapp"] });
  const corpos = [];
  setFetchImpl(async (_url, opts) => {
    corpos.push(new URLSearchParams(String(opts.body)).get("Body"));
    return { ok: true, status: 200, headers: new Map(), text: async () => "{}", json: async () => ({}) };
  });
  upsert(oferta({ preco_centavos: 12345 }));
  assert.equal(dispatchAlerts([getOffer("gru-lis")]).queued, 1);
  upsert(oferta({ preco_centavos: 15000 }));
  assert.equal((await processarFila()).enviados, 1);
  assert.match(corpos[0], /R\$\s150/);
  assert.doesNotMatch(corpos[0], /123,45/);
});

test("preco editorial em reais vira centavos; o resto e null", () => {
  assert.equal(precoCentavosDaOferta({ preco: "R$ 1.320" }), 132000);
  assert.equal(precoCentavosDaOferta({ preco: "R$ 312,50" }), 31250);
  assert.equal(precoCentavosDaOferta({ preco_centavos: 100, preco: "R$ 9" }), 100);
  for (const o of [null, {}, { preco: "USD $268" }, { preco_centavos: 0 }, { preco_centavos: NaN }]) {
    assert.equal(precoCentavosDaOferta(o), null);
  }
});

test("H6: moeda so com espacos nao esconde a moeda estrangeira", () => {
  assert.equal(moedaDaOferta({ moeda: " ", currency: "USD" }), "USD");
  assert.equal(moedaDaOferta({ moeda: "\t", currency: " eur " }), "EUR");
  assert.equal(moedaDaOferta({ moeda: " ", currency: " ", preco: "USD $268" }), "USD");
  assert.equal(moedaDaOferta({ moeda: " R$ " }), "BRL");
  assert.equal(moedaDaOferta({ moeda: " ", currency: "" }), "BRL");
  assert.equal(ofertaPodeSerEnviada(oferta({ moeda: " ", currency: "USD" }), HOJE), false);
  assert.equal(toOffer({ origin: "GRU", destination: "LIS", price: 1, currency: " " }).moeda, null);
});

const PARTIDA = "2026-12-26T10:00:00-03:00";
const ANTES = new Date("2026-12-26T09:59:00-03:00");
const DEPOIS = new Date("2026-12-26T12:00:00-03:00");

test("H7: voo com horario sai do ar quando parte, nao na virada do dia", () => {
  const doDeal = toOffer({ origin: "GRU", destination: "LIS", price: 100, departDate: PARTIDA }, { status: "publicada" });
  assert.equal(doDeal.ida, "2026-12-26");
  assert.equal(doDeal.ida_em, PARTIDA);
  // Com fuso, no proprio `ida`, em UTC e sem fuso (= hora do produto).
  const formas = [
    doDeal,
    oferta({ ida: PARTIDA }),
    oferta({ ida: undefined, dataIda: PARTIDA }),
    oferta({ ida: "2026-12-26T13:00:00Z" }),
    oferta({ ida: "2026-12-26T10:00" }),
  ];
  for (const o of formas) {
    const caso = JSON.stringify([o.ida, o.dataIda, o.ida_em]);
    assert.equal(ofertaPodeSerEnviada(o, ANTES), true, caso);
    assert.equal(viagemAindaVale(o, ANTES), true, caso);
    assert.equal(ofertaPodeSerEnviada(o, DEPOIS), false, caso);
    assert.equal(viagemAindaVale(o, DEPOIS), false, caso);
    assert.equal(ofertaEncerrada(o, DEPOIS), true, caso);
    // Consulta por dia continua por dia.
    assert.equal(viagemAindaVale(o, "2026-12-26"), true, caso);
    assert.equal(viagemAindaVale(o, "2026-12-27"), false, caso);
  }
  // So a data: vale o dia inteiro.
  assert.equal(ofertaPodeSerEnviada(oferta({ ida: "2026-12-26" }), DEPOIS), true);
  assert.equal(idaDaOferta(oferta({ ida: PARTIDA })), "2026-12-26");
  assert.deepEqual(periodoDaOferta(oferta({ ida: PARTIDA, volta: "2027-01-05T08:00:00Z" })), {
    ida: "2026-12-26",
    volta: "2027-01-05",
  });
});

test("H7: ida_em de outro dia nao encerra a oferta com data nova", () => {
  assert.equal(ofertaPodeSerEnviada(oferta({ ida: "2027-01-10", ida_em: PARTIDA }), DEPOIS), true);
});

test("H7: fila, worker e digest descartam o voo que partiu ha 2 horas", async (t) => {
  ambiente(t, {}, ANTES.toISOString());
  assinante();
  const envios = contaEnvios();
  const o = oferta({ ida: "2026-12-26", ida_em: PARTIDA });
  upsert(o);
  assert.equal(dispatchAlerts([o], { agora: DEPOIS.getTime() }).queued, 0);
  assert.equal(dispatchAlerts([o], { agora: ANTES.getTime() }).queued, 1);
  assert.deepEqual(selecionarOfertasDigest([o], { agora: DEPOIS }), []);
  assert.equal(selecionarOfertasDigest([o], { agora: ANTES }).length, 1);
  const r = await processarFila({ now: () => DEPOIS });
  assert.deepEqual([r.enviados, r.pulados], [0, 1]);
  assert.equal(envios.length, 0);
});

test("worker: tarifa que vence no meio da rodada nao sai para os proximos", async (t) => {
  ambiente(t);
  for (const email of ["a@example.com", "b@example.com"]) {
    const c = confirm(subscribe({ email, origem: "GRU" }).token);
    addAlertRule({ subscriberId: c.subscriber.id, origem: "GRU", destino: "LIS" });
  }
  let agora = new Date("2026-10-03T15:00:00Z");
  const o = oferta({ expires_at: "2026-10-03T15:30:00Z" });
  upsert(o);
  assert.equal(dispatchAlerts([o], { agora: agora.getTime() }).queued, 2);
  let envios = 0;
  setFetchImpl(async () => {
    envios++;
    agora = new Date("2026-10-03T16:00:00Z"); // o envio demorou e a tarifa venceu
    return { ok: true, status: 200, headers: new Map(), text: async () => "{}", json: async () => ({}) };
  });
  const r = await processarFila({ now: () => agora });
  assert.deepEqual([r.enviados, r.pulados], [1, 1]);
  assert.equal(envios, 1);
});

test("digest: tarifa que vence no meio da rodada nao sai para os proximos", async (t) => {
  ambiente(t);
  let agora = new Date("2026-10-03T15:00:00Z");
  const textos = [];
  const r = await enviarDigestSemanal({
    ofertas: [
      oferta({ id: "vence", preco_centavos: 9000, expires_at: "2026-10-03T15:30:00Z" }),
      oferta({ id: "fica", preco_centavos: 15000 }),
    ],
    assinantes: ["a@example.com", "b@example.com"].map((email) => ({ email, double_optin_confirmed: true })),
    now: () => agora,
    enviar: async (m) => {
      textos.push(m.textoPlano);
      agora = new Date("2026-10-03T16:00:00Z");
      return { ok: true };
    },
  });
  assert.equal(r.enviados, 2);
  assert.match(textos[0], /ofertas\/vence/);
  assert.doesNotMatch(textos[1], /ofertas\/vence/);
  assert.match(textos[1], /ofertas\/fica/);
});

test("monitor: deal vencido ou embarcado mais barato nao desloca o valido", async (t) => {
  ambiente(t, { TRAVELPAYOUTS_TOKEN: "fake", TRAVELPAYOUTS_MARKER: "1" });
  assinante();
  const deal = (price, extra = {}) => ({
    origin: "GRU",
    destination: "LIS",
    price,
    departure_at: "2026-11-10T10:00:00Z",
    return_at: "2026-11-20T10:00:00Z",
    expires_at: FUTURO,
    link: "/search/x",
    ...extra,
  });
  const data = [
    deal(80, { departure_at: "2026-10-03T10:00:00-03:00" }), // partiu ha 2 horas
    deal(90, { expires_at: PASSADO }),
    deal(150),
    deal(200),
  ];
  setFetchImpl(
    async () =>
      new Response(JSON.stringify({ success: true, data }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
  );
  clearHttpCache();
  const r = await runMonitor({ routes: [{ origin: "GRU", destination: "LIS" }], draftStatus: "publicada" });
  assert.equal(r.offers[0].preco_centavos, 15000);
  assert.equal(getOffer("gru-lis").preco_centavos, 15000);
  assert.equal(r.alerts.queued, 1);
  assert.equal(r.alerts.items[0].precoCentavos, 15000);
});
