// Regressoes da revisao adversarial 2B (H8, H9, M1-M6, L1): partida, moeda e
// preco vindos do parceiro, fila de alertas, resumo semanal e mesma cidade.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { fixaRelogio } from "../scripts/test-support/relogio.js";
import { createServer } from "../src/server.js";
import { runMonitor } from "../src/monitor.js";
import { setFetchImpl, resetFetchImpl, clearHttpCache } from "../src/http.js";
import { searchDealsTravelpayouts } from "../src/partners/travelpayouts.js";
import { upsert, getOffer } from "../src/store/offersStore.js";
import { subscribe, confirm, unsubscribe } from "../src/newsletter/subscriberStore.js";
import { addAlertRule } from "../src/newsletter/alertRules.js";
import { dispatchAlerts } from "../src/newsletter/alertMatcher.js";
import { processarFila } from "../src/newsletter/worker.js";
import { enviarDigestSemanal, selecionarOfertasDigest } from "../src/newsletter/weeklyDigest.js";
import { moedaDaOferta, ofertaPodeSerEnviada, precoCentavosDaOferta, viagemAindaVale } from "../src/offers/elegibilidade.js";
import { jaPartiuNoHorario, ofertaEncerrada } from "../src/offerDeparture.js";
import { toOffer } from "../src/offerAdapter.js";
import { mesmaCidade, opcoesAeroporto, origemValidaPara } from "../src/render/aeroportos.js";
import { renderOfferPage } from "../src/render/htmlRenderer.js";
import { buscaNoParceiroHref } from "../src/render/revista.js";
import { validarConsulta } from "../src/flights/consulta.js";

const AGORA = "2026-12-26T15:00:00Z"; // 12:00 em Sao Paulo
const EMAIL = "leitor@example.com";
const ROTA = { routes: [{ origin: "GRU", destination: "SSA" }], draftStatus: "publicada" };

const oferta = (extra = {}) => ({
  id: "gru-ssa",
  origem: "GRU",
  destino: "SSA",
  preco_centavos: 12345,
  moeda: "BRL",
  ida: "2027-01-10",
  volta: "2027-01-17",
  status: "publicada",
  ...extra,
});

const deal = (price, extra = {}) => ({
  origin: "GRU",
  destination: "SSA",
  price,
  departure_at: "2027-01-10T10:00:00-03:00",
  return_at: "2027-01-17T10:00:00-03:00",
  link: "/search/x",
  ...extra,
});

function ambiente(t, env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "aonde-r2b-"));
  const novo = {
    AONDE_DATA_DIR: dir,
    AONDE_EMAIL_PROVIDER: "resend",
    AONDE_EMAIL_API_KEY: "k",
    AONDE_EMAIL_FROM: "a@example.com",
    TRAVELPAYOUTS_TOKEN: "fake",
    TRAVELPAYOUTS_MARKER: "1",
    AONDE_INBOUND_RATE_LIMIT_DISABLED: "1",
    ...env,
  };
  const antes = Object.fromEntries(Object.keys(novo).map((k) => [k, process.env[k]]));
  Object.assign(process.env, novo);
  t.after(() => {
    resetFetchImpl();
    clearHttpCache();
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  fixaRelogio(t, AGORA);
  return dir;
}

function assinante({ email = EMAIL, alvo = 20000 } = {}) {
  const c = confirm(subscribe({ email, origem: "GRU" }).token);
  assert.equal(addAlertRule({ subscriberId: c.subscriber.id, origem: "GRU", destino: "SSA", precoAlvoCentavos: alvo }).ok, true);
}

/** Parceiro e provedor de e-mail simulados: devolve os envios feitos. */
function rede(data) {
  const envios = [];
  setFetchImpl(async (url, opts) => {
    if (String(url).includes("resend.com")) {
      envios.push(JSON.parse(opts.body));
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ success: true, data }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  clearHttpCache();
  return envios;
}

function historico(dir) {
  const arquivo = path.join(dir, "history", "GRU-SSA.json");
  return existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf-8")) : [];
}

// --- H8 ----------------------------------------------------------------------

const VELHA = "2026-12-26T18:00:00-03:00";
const NOVA = "2026-12-26T10:00:00-03:00";

test("H8: horario canonico vale mais que o apelido antigo, em qualquer ordem dos campos", () => {
  for (const o of [
    oferta({ ida: "2026-12-26", ida_em: NOVA, dataIda: VELHA }),
    oferta({ ida: undefined, dataIda: VELHA, ida_em: NOVA }),
    oferta({ ida: "2026-12-26", departure_at: NOVA, dataIda: VELHA }),
    oferta({ ida: VELHA, ida_em: NOVA }),
  ]) {
    assert.equal(ofertaEncerrada(o, new Date(AGORA)), true, JSON.stringify(o));
    assert.equal(viagemAindaVale(o, new Date(AGORA)), false);
  }
  // O contrario tambem: apelido antigo ja passado nao derruba o voo novo.
  assert.equal(ofertaEncerrada(oferta({ ida: "2026-12-26", ida_em: VELHA, dataIda: NOVA }), new Date(AGORA)), false);
});

test("H8: monitor troca o voo e o que ja partiu nao gera alerta, resumo nem envio", async (t) => {
  ambiente(t);
  assinante();
  upsert(oferta({ ida: undefined, dataIda: VELHA }));
  assert.equal(dispatchAlerts([getOffer("gru-ssa")]).queued, 1);

  const envios = rede([deal(123.45, { departure_at: NOVA, return_at: null })]);
  const r = await runMonitor(ROTA);
  assert.equal(r.alerts.queued, 0);
  const atual = getOffer("gru-ssa");
  assert.equal(atual.ida_em, NOVA);
  assert.equal("dataIda" in atual, false);
  assert.equal(ofertaEncerrada(atual), true);
  assert.deepEqual(selecionarOfertasDigest([atual]), []);
  const fila = await processarFila();
  assert.deepEqual([fila.enviados, fila.pulados], [0, 1]);
  assert.equal(envios.length, 0);
});

test("H8: upsert sincroniza os campos de partida e preserva o que nao mudou", (t) => {
  ambiente(t);
  upsert(oferta({ ida: "2026-12-26", dataIda: VELHA, departure_at: VELHA, cidade: "Salvador" }));
  upsert({ id: "gru-ssa", ida_em: "2026-12-28T10:00:00-03:00" });
  let o = getOffer("gru-ssa");
  assert.equal(o.ida, "2026-12-28");
  assert.equal("dataIda" in o || "departure_at" in o, false);
  assert.equal(o.cidade, "Salvador");

  // Atualizacao que nao fala da ida, ou repete a mesma, nao apaga o horario.
  upsert({ id: "gru-ssa", preco_centavos: 100 });
  upsert({ id: "gru-ssa", ida: "2026-12-28" });
  o = getOffer("gru-ssa");
  assert.equal(o.ida_em, "2026-12-28T10:00:00-03:00");

  // A curadoria muda pelo apelido: os canonicos antigos saem.
  upsert({ id: "gru-ssa", dataIda: "2027-02-01" });
  o = getOffer("gru-ssa");
  assert.deepEqual([o.ida, o.ida_em, o.dataIda], ["2027-02-01", undefined, "2027-02-01"]);

  // Tarifa nova sem data conhecida: a data antiga nao fica valendo.
  upsert({ id: "gru-ssa", ida: null, ida_em: null });
  assert.equal(getOffer("gru-ssa").dataIda, undefined);
});

test("H8: moeda nova do monitor remove o `currency` antigo", async (t) => {
  ambiente(t);
  upsert(oferta({ moeda: undefined, currency: "USD" }));
  rede([deal(150)]);
  await runMonitor(ROTA);
  const o = getOffer("gru-ssa");
  assert.equal(o.moeda, "BRL");
  assert.equal("currency" in o, false);

  // No sentido inverso, `currency` novo nao fica escondido pela `moeda` antiga.
  upsert({ id: "gru-ssa", currency: "USD" });
  assert.equal(moedaDaOferta(getOffer("gru-ssa")), "USD");
  // Moeda em branco nao e atualizacao.
  upsert({ id: "gru-ssa", moeda: " " });
  assert.equal(getOffer("gru-ssa").currency, "USD");
});

// --- H9 ----------------------------------------------------------------------

test("H9: adapter preserva a moeda de cada tarifa e so completa a que falta", async (t) => {
  ambiente(t);
  rede([deal(90, { currency: " usd " }), deal(150, { currency: "BRL" }), deal(160), deal(170, { currency: " " })]);
  const r = await searchDealsTravelpayouts({ origin: "GRU", destination: "SSA", currency: "BRL" });
  assert.deepEqual(r.deals.map((d) => d.currency), ["USD", "BRL", "BRL", "BRL"]);
});

test("H9: tarifa em outra moeda nao vira oferta, historico nem alerta", async (t) => {
  const dir = ambiente(t);
  assinante();
  const envios = rede([deal(90, { currency: "USD" }), deal(150, { currency: "BRL" })]);
  const r = await runMonitor(ROTA);
  assert.equal(getOffer("gru-ssa").preco_centavos, 15000);
  assert.deepEqual(historico(dir).map((h) => [h.price, h.currency]), [[150, "BRL"]]);
  assert.equal(r.alerts.queued, 1);
  await processarFila();
  assert.equal(envios.length, 1);
  assert.match(envios[0].text, /R\$\s150/);
});

test("H9: so tarifa em outra moeda conta como sem resultados", async (t) => {
  const dir = ambiente(t);
  rede([deal(90, { currency: "USD" })]);
  const r = await runMonitor(ROTA);
  assert.equal(r.perRoute["GRU-SSA"].motivo, "sem-resultados");
  assert.equal(getOffer("gru-ssa"), null);
  assert.deepEqual(historico(dir), []);
});

// --- M1 ----------------------------------------------------------------------

const INVALIDAS = [
  "2026-12-26T10:00:00+25:00",
  "2026-12-26T10:00:00-24:00",
  "2026-12-26T10:00:00+03:60",
  "2026-12-26T24:00:00Z",
  "2026-12-26T10:60:00Z",
  "2026-12-26T10:00:60Z",
  "2026-02-30T10:00:00Z",
  "2026-13-01",
  "amanha",
];

test("M1: partida preenchida e ilegivel encerra a oferta, em qualquer campo", () => {
  const antes = new Date("2026-12-01T12:00:00Z");
  for (const valor of INVALIDAS) {
    for (const campo of ["ida", "ida_em", "departure_at", "dataIda"]) {
      for (const base of [{ ida: undefined }, { ida: "2027-01-10" }]) {
        const o = oferta({ ...base, [campo]: valor });
        const caso = `${campo}=${valor}`;
        assert.equal(ofertaEncerrada(o, antes), true, caso);
        assert.equal(ofertaEncerrada(o, "2026-12-01"), true, caso);
        assert.equal(viagemAindaVale(o, antes), false, caso);
        assert.equal(ofertaPodeSerEnviada(o, antes), false, caso);
      }
    }
  }
  for (const vazio of [undefined, null, "", "  "]) {
    assert.equal(ofertaEncerrada(oferta({ ida: vazio, ida_em: vazio }), antes), false);
  }
});

test("M1: fusos validos seguem valendo", () => {
  const partida = Date.parse("2026-12-26T13:00:00Z");
  for (const valor of [
    "2026-12-26T10:00:00-03:00",
    "2026-12-26T10:00:00-0300",
    "2026-12-26T10:00:00-03",
    "2026-12-26T13:00Z",
    "2026-12-26T18:30:00+05:30",
  ]) {
    const o = oferta({ ida: undefined, ida_em: valor });
    assert.equal(jaPartiuNoHorario(o, new Date(partida - 1)), false, valor);
    assert.equal(jaPartiuNoHorario(o, new Date(partida)), true, valor);
  }
});

test("M1: fuso invalido do parceiro nao desloca o voo valido nem gera alerta", async (t) => {
  ambiente(t);
  assinante();
  const ruim = deal(90, { departure_at: "2026-12-27T10:00:00+25:00" });
  assert.equal(ofertaEncerrada(toOffer({ ...ruim, departDate: ruim.departure_at })), true);

  rede([ruim]);
  assert.equal((await runMonitor(ROTA)).alerts.queued, 0);
  // O detalhe chega ao mesmo resultado que o servidor.
  assert.doesNotMatch(renderOfferPage(getOffer("gru-ssa"), { hoje: "2026-12-26" }), /href="\/saida\/gru-ssa/);

  rede([ruim, deal(150)]);
  assert.equal((await runMonitor(ROTA)).alerts.queued, 1);
  assert.equal(getOffer("gru-ssa").preco_centavos, 15000);
});

// --- L1 ----------------------------------------------------------------------

test("L1: fracao de segundo da partida conta em milissegundos", () => {
  const base = Date.parse(AGORA);
  for (const [fracao, ms] of [["9", 900], ["90", 900], ["900", 900], ["1234", 123], ["05", 50], ["0", 0]]) {
    // Com fuso e sem fuso (= hora do produto).
    for (const ida_em of [`2026-12-26T15:00:00.${fracao}Z`, `2026-12-26T12:00:00.${fracao}`]) {
      const o = oferta({ ida: "2026-12-26", ida_em });
      assert.equal(ofertaEncerrada(o, new Date(base + ms - 1)), false, ida_em);
      assert.equal(ofertaEncerrada(o, new Date(base + ms)), true, ida_em);
    }
  }
});

// --- M2 ----------------------------------------------------------------------

test("M2: preco numerico retirado nao volta pelo texto antigo", async (t) => {
  for (const vazio of [null, undefined, 0, NaN]) {
    const o = oferta({ preco_centavos: vazio, preco: "R$ 99,99" });
    assert.equal(precoCentavosDaOferta(o), null, String(vazio));
    assert.deepEqual(selecionarOfertasDigest([o], { agora: new Date(AGORA) }), []);
    await t.test(`worker: ${vazio}`, async (t) => {
      ambiente(t);
      assinante();
      const envios = rede([]);
      upsert(oferta({ preco: "R$ 99,99" }));
      assert.equal(dispatchAlerts([getOffer("gru-ssa")]).queued, 1);
      upsert(o);
      assert.equal(getOffer("gru-ssa").preco_centavos ?? null, vazio === 0 ? 0 : null);
      assert.doesNotMatch(renderOfferPage(getOffer("gru-ssa"), { hoje: "2026-12-26" }), /99,99/);
      const r = await processarFila();
      assert.deepEqual([r.enviados, r.pulados], [0, 1]);
      assert.equal(envios.length, 0);
    });
  }
  // O editorial, que nunca teve o numero, segue pelo rotulo.
  assert.equal(precoCentavosDaOferta({ preco: "R$ 99,99" }), 9999);
});

test("M2: registro do store sem o campo numerico tambem nao envia", async (t) => {
  const dir = ambiente(t);
  assinante();
  const envios = rede([]);
  assert.equal(dispatchAlerts([oferta()]).queued, 1);
  const { preco_centavos, ...semCampo } = oferta({ preco: "R$ 99,99" });
  writeFileSync(path.join(dir, "offers.json"), JSON.stringify([semCampo]));
  assert.equal((await processarFila()).pulados, 1);
  assert.equal(envios.length, 0);
});

// --- M3 ----------------------------------------------------------------------

test("M3: alerta pulado no envio nao gasta o intervalo; o entregue e o pendente gastam", async (t) => {
  ambiente(t);
  assinante();
  assinante({ email: "outra@example.com" });
  const envios = rede([]);
  const t0 = Date.parse(AGORA);
  const minuto = (n) => ({ agora: t0 + n * 60000 });

  upsert(oferta({ preco_centavos: 12345 }));
  assert.equal(dispatchAlerts([getOffer("gru-ssa")], minuto(0)).queued, 2);
  assert.equal(dispatchAlerts([getOffer("gru-ssa")], minuto(0)).suprimidos, 2, "pendente segura");

  upsert(oferta({ preco_centavos: 90000 }));
  assert.equal((await processarFila()).pulados, 2);

  upsert(oferta({ preco_centavos: 13000 }));
  assert.equal(dispatchAlerts([getOffer("gru-ssa")], minuto(1)).queued, 2);
  assert.equal((await processarFila()).enviados, 2);
  assert.equal(envios.length, 2);
  assert.match(envios[0].text, /R\$\s130/);

  assert.equal(dispatchAlerts([getOffer("gru-ssa")], minuto(2)).suprimidos, 2, "entregue segura");
});

test("M3: so libera o que terminou sem entrega, inclusive linha antiga sem id", (t) => {
  const dir = ambiente(t);
  assinante();
  const { items } = dispatchAlerts([oferta()]);
  const fila = path.join(dir, "alert_queue.jsonl");
  const estados = path.join(dir, "alert_queue.states.json");
  const original = readFileSync(fila, "utf-8");
  const { id, ...semId } = items[0];
  for (const [linha, chave] of [[original, id], [`${JSON.stringify(semId)}\n`, "linha:0"]]) {
    for (const [estado, queued] of [["pulado", 1], ["registro", 1], ["falha", 1], ["enviado", 0], ["reivindicado", 0]]) {
      writeFileSync(fila, linha);
      writeFileSync(estados, JSON.stringify({ [chave]: estado }));
      assert.equal(dispatchAlerts([oferta()]).queued, queued, `${chave}: ${estado}`);
    }
  }
});

// --- M4 ----------------------------------------------------------------------

test("M4: preco zerado, negativo ou menor que um centavo nao desloca a tarifa valida", async (t) => {
  for (const ruim of [0, -50, 0.001]) {
    await t.test(String(ruim), async (t) => {
      const dir = ambiente(t);
      assinante();
      rede([deal(ruim), deal(150)]);
      const r = await runMonitor(ROTA);
      assert.equal(getOffer("gru-ssa").preco_centavos, 15000);
      assert.deepEqual(historico(dir).map((h) => h.price), [150]);
      assert.deepEqual(r.alerts.items.map((i) => i.precoCentavos), [15000]);
    });
  }
});

test("M4: so precos invalidos mantem a oferta anterior e nao gastam o intervalo", async (t) => {
  const dir = ambiente(t);
  assinante();
  upsert(oferta({ preco_centavos: 15000 }));
  rede([deal(0), deal(-1)]);
  const r = await runMonitor(ROTA);
  assert.equal(r.perRoute["GRU-SSA"].motivo, "sem-resultados");
  assert.equal(r.alerts.queued, 0);
  assert.equal(getOffer("gru-ssa").preco_centavos, 15000);
  assert.deepEqual(historico(dir), []);
  rede([deal(150)]);
  assert.equal((await runMonitor(ROTA)).alerts.queued, 1);
});

// --- M5 ----------------------------------------------------------------------

test("M5: quem se descadastra ou e removido no meio da rodada nao recebe o resumo", async (t) => {
  const emails = ["a@example.com", "b@example.com", "c@example.com"];
  for (const injetada of [false, true]) {
    for (const saida of ["descadastro", "remocao"]) {
      await t.test(`${saida}, lista ${injetada ? "injetada" : "do store"}`, async (t) => {
        const dir = ambiente(t);
        emails.forEach((email) => assinante({ email }));
        const para = [];
        const r = await enviarDigestSemanal({
          ofertas: [oferta()],
          assinantes: injetada ? emails.map((email) => ({ email, double_optin_confirmed: true })) : null,
          enviar: async (m) => {
            para.push(m.para);
            if (m.para !== emails[0]) return { ok: true };
            if (saida === "descadastro") unsubscribe(emails[1]);
            else {
              const arquivo = path.join(dir, "subscribers.json");
              const lista = JSON.parse(readFileSync(arquivo, "utf-8"));
              writeFileSync(arquivo, JSON.stringify(lista.filter((s) => s.email !== emails[1])));
            }
            return { ok: true };
          },
        });
        assert.deepEqual(para, [emails[0], emails[2]]);
        assert.deepEqual([r.candidatos, r.enviados, r.pulados], [3, 2, 1]);
      });
    }
  }
});

test("M5: quem se descadastrou e voltou a se inscrever recebe", async (t) => {
  ambiente(t);
  assinante();
  unsubscribe(EMAIL);
  assinante();
  const r = await enviarDigestSemanal({ ofertas: [oferta()], enviar: async () => ({ ok: true }) });
  assert.equal(r.enviados, 1);
});

// --- M6 ----------------------------------------------------------------------

test("M6: codigo de cidade e seus aeroportos sao a mesma cidade", () => {
  for (const [cidade, aeroportos] of Object.entries({
    SAO: "GRU CGH VCP", RIO: "GIG SDU", BHZ: "CNF PLU", BUE: "EZE AEP", NYC: "JFK LGA EWR", LON: "LHR LGW",
    PAR: "CDG ORY", MIL: "MXP LIN", ROM: "FCO CIA", TYO: "HND NRT", WAS: "IAD DCA", CHI: "ORD MDW",
    MOW: "SVO DME", STO: "ARN BMA", OSA: "KIX ITM", SEL: "ICN GMP", YTO: "YYZ YTZ", YMQ: "YUL",
  })) {
    for (const a of aeroportos.split(" ")) {
      assert.equal(mesmaCidade(a.toLowerCase(), cidade), true, `${a}-${cidade}`);
      assert.equal(mesmaCidade(cidade, a), true, `${cidade}-${a}`);
      assert.equal(origemValidaPara(a, cidade), false);
    }
  }
  for (const [a, b] of [["GRU", "RIO"], ["GIG", "SAO"], ["GRU", "SSA"], ["ZZZ", "YYY"], ["", ""]]) {
    assert.equal(mesmaCidade(a, b), false, `${a}-${b}`);
  }
  assert.equal(origemValidaPara("REC", "SAO"), true);
  // O codigo de cidade nao aparece como aeroporto para escolher.
  assert.equal(opcoesAeroporto().some((o) => ["SAO", "RIO", "BHZ", "NYC"].includes(o.iata)), false);
});

test("M6: /saida/voo recusa aeroporto e codigo da propria cidade, sem contar clique", async (t) => {
  const dir = ambiente(t);
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/saida/voo`;
  for (const [o, d] of [["GRU", "SAO"], ["GIG", "RIO"], ["CNF", "BHZ"], ["VCP", "sao"], ["SAO", "GRU"], ["AEP", "BUE"], ["JFK", "NYC"], ["CDG", "PAR"]]) {
    assert.equal((await fetch(`${base}?origem=${o}&destino=${d}`)).status, 400, `${o}-${d}`);
  }
  for (const arquivo of ["affiliate_clicks.jsonl", "clicks.jsonl"]) {
    assert.equal(existsSync(path.join(dir, arquivo)), false, arquivo);
  }
  assert.equal((await fetch(`${base}?origem=REC&destino=SAO`)).status, 200);
});

test("M6: seletor, busca e link do parceiro nao oferecem rota dentro da cidade", () => {
  const html = renderOfferPage(
    { id: "rec-sao", origem: "REC", destino: "SAO", preco: "R$ 300", ida: "2027-03-12", volta: "2027-03-19",
      aviasalesUrl: "https://www.aviasales.com/search/REC1203SAO19031" },
    { hoje: "2026-12-26" }
  );
  const seletor = /<select[^>]*data-origin-selector[\s\S]*?<\/select>/.exec(html)[0];
  assert.match(seletor, /value="REC"/);
  assert.doesNotMatch(seletor, /value="(GRU|CGH|VCP)"/);

  const vm = { origem: "GRU", destino: "SAO", ida: "2027-03-12", volta: "2027-03-19" };
  assert.equal(buscaNoParceiroHref(vm, "2026-12-26"), "");
  assert.match(buscaNoParceiroHref({ ...vm, origem: "REC" }, "2026-12-26"), /destino=SAO/);

  const consulta = validarConsulta({ origem: "GRU", destino: "CGH" }, { hoje: "2026-12-26", exigirDatas: false });
  assert.match(JSON.stringify(consulta), /cidades diferentes/);
});
