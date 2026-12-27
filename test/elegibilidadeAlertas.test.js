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
import { addAlertRule } from "../src/newsletter/alertRules.js";
import { dispatchAlerts } from "../src/newsletter/alertMatcher.js";
import { processarFila } from "../src/newsletter/worker.js";
import { selecionarOfertasDigest, enviarDigestSemanal } from "../src/newsletter/weeklyDigest.js";
import { moedaDaOferta, ofertaExpirada, ofertaPodeSerEnviada } from "../src/offers/elegibilidade.js";
import { origemValidaPara } from "../src/render/aeroportos.js";
import { renderOfferPage } from "../src/render/htmlRenderer.js";
import { OFFERS } from "../src/render/aondeContent.js";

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

function ambiente(t, env = {}) {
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
  fixaRelogio(t, HOJE);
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

test("validade so-dia vale ate o fim do dia; ilegivel nao encerra", () => {
  assert.equal(ofertaExpirada({ expires_at: "2026-10-03" }, HOJE), false);
  assert.equal(ofertaExpirada({ expires_at: "2026-10-02" }, HOJE), true);
  assert.equal(ofertaExpirada({ expires_at: "em breve" }, HOJE), false);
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

test("/saida/voo recusa origem desconhecida ou igual ao destino", async (t) => {
  const { base, dir } = await sobe(t);
  for (const qs of ["origem=ZZZ&destino=REC", "origem=REC&destino=rec"]) {
    const res = await fetch(`${base}/saida/voo?${qs}`);
    assert.equal(res.status, 400, qs);
    assert.match((await res.json()).error, /IATA/);
  }
  assert.equal(existsSync(path.join(dir, "affiliate_clicks.jsonl")), false);
  assert.equal((await fetch(`${base}/saida/voo?origem=BEL&destino=REC`)).status, 200);
});
