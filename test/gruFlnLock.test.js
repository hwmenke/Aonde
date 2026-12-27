// Testes para a segunda oferta bloqueada (GRU-FLN) com aviasalesUrl.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import { OFFERS, GUIDES, GRU_FLN_SEMANA, FOR_SSA_SEMANA } from "../src/render/aondeContent.js";
import { pacoteDoDia } from "../src/daily/dailyPick.js";
import { renderOfferPage, renderGuidePage, renderTodayPage } from "../src/render/htmlRenderer.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";

// Antes da ida de todas as ofertas editoriais: /saida/:id nao abre voo que ja partiu.
const ANTES_DAS_IDAS = "2026-08-30";

// 9 out 2026: gru-fln, gru-eze e for-ssa ja embarcaram; gig-ssa e gru-mco seguem no ar.
const DIA_DO_TESTE = "2026-10-09";

async function withServer(t) {
  const original = process.env.AONDE_DATA_DIR;
  const originalMarker = process.env.TRAVELPAYOUTS_MARKER;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-gru-fln-"));
  process.env.AONDE_DATA_DIR = dir;

  const server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (original === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = original;
    if (originalMarker === undefined) delete process.env.TRAVELPAYOUTS_MARKER;
    else process.env.TRAVELPAYOUTS_MARKER = originalMarker;
    await rm(dir, { recursive: true, force: true });
  });

  return { baseUrl, dir };
}

test("GET /saida/gru-fln COM marker constroi tp.media com aviasalesUrl exato", async (t) => {
  fixaRelogio(t, ANTES_DAS_IDAS);
  process.env.TRAVELPAYOUTS_MARKER = "test-marker-fln";
  const { baseUrl } = await withServer(t);
  const res = await fetch(`${baseUrl}/saida/gru-fln`, { redirect: "manual" });
  assert.strictEqual(res.status, 200, "deve devolver 200 OK");
  const html = await res.text();
  
  // Deve construir tp.media com a URL exata do Aviasales.
  assert.ok(html.includes("tp.media/r?"), "deve ter tp.media");
  assert.ok(html.includes("GRU2709FLN03101"), "deve ter a URL exata do Aviasales");
  assert.ok(html.includes("marker=test-marker-fln.gru-fln"), "deve ter marker com sub_id");
  assert.ok(html.includes("p=4114"), "deve ter program ID 4114");
  assert.match(html, /bloqueada, sem botão Buy/, "leave path diz que nao ha Buy");
  assert.doesNotMatch(html, /A reserva de/, "nao finge que da para reservar");
});

test("GET /ofertas/gru-fln mostra consulta Google Flights 10 set, sem Buy inventado", async (t) => {
  fixaRelogio(t, DIA_DO_TESTE);
  const { baseUrl } = await withServer(t);
  const res = await fetch(`${baseUrl}/ofertas/gru-fln`);
  assert.strictEqual(res.status, 200, "deve devolver 200 OK");
  const html = await res.text();

  assert.ok(html.includes("R$ 1.566"), "deve mostrar R$ 1.566");
  assert.match(html, /Visto no Google Flights, 10 set 2026/, "R$ 1.566 e consulta Google Flights 10 set");
  assert.match(html, /10 de setembro de 2026/, "consulta vigente e 10 set");
  assert.match(html, /consulta, não preço de reserva|Não é preço de reserva/);

  assert.doesNotMatch(html, /R\$\s*770\b/, "R$ 770 da consulta 21 ago sai da pagina");
  assert.doesNotMatch(html, /21 de agosto de 2026|21 ago 2026/, "nao cita a consulta velha de 21 ago");
  assert.doesNotMatch(html, /com botão Buy/);
  assert.doesNotMatch(html, /\$\s?158/, "nao imprime dolar Aviasales antigo");
  assert.doesNotMatch(html, /R\$\s*158\b/, "nao imprime $158 como reais");
  assert.doesNotMatch(html, /R\$\s*153\b/, "nao imprime o $153 antigo como reais");
  assert.doesNotMatch(html, /Reservar no Aviasales/, "sem Buy, CTA nao finge reserva");
  assert.match(html, /Esta oferta já encerrou/, "ida de 27 set ja passou: sem CTA de busca");
  assert.doesNotMatch(html, /Tarifa ao vivo/);
  assert.doesNotMatch(html, /ao vivo no Aviasales/);
  assert.doesNotMatch(html, /encontramos (hoje|esta manhã|esta manha)/i);
});

test("GET /saida/gru-fln SEM marker nao cria botao falso de reserva", async (t) => {
  fixaRelogio(t, ANTES_DAS_IDAS);
  delete process.env.TRAVELPAYOUTS_MARKER;
  const { baseUrl } = await withServer(t);
  const res = await fetch(`${baseUrl}/saida/gru-fln`, { redirect: "manual" });
  assert.strictEqual(res.status, 200, "deve devolver 200 OK");
  const html = await res.text();
  
  // Sem marker, nao deve ter tp.media (honestidade).
  assert.ok(!html.includes("tp.media/r?"), "nao deve ter tp.media sem marker");
  
  // Deve devolver a pagina da oferta sem link de reserva.
  assert.ok(html.includes("Florianópolis"), "deve mostrar o destino");
});

test("GET /saida/gru-fln?origem=REC reconstroi URL do Aviasales com REC", async (t) => {
  fixaRelogio(t, ANTES_DAS_IDAS);
  process.env.TRAVELPAYOUTS_MARKER = "test-marker-fln";
  const { baseUrl } = await withServer(t);
  const res = await fetch(`${baseUrl}/saida/gru-fln?origem=REC`, { redirect: "manual" });
  assert.strictEqual(res.status, 200, "deve devolver 200 OK");
  const html = await res.text();
  
  // Deve trocar GRU por REC na URL do Aviasales.
  assert.ok(html.includes("REC2709FLN03101"), "deve trocar GRU por REC");
  assert.ok(html.includes("gru-fln_rec"), "deve incluir origem no sub_id");
});

test("GET /hoje para 2026-08-22 mostra GRU-FLN com roteiro de Florianópolis", async (t) => {
  const { baseUrl } = await withServer(t);
  const res = await fetch(`${baseUrl}/hoje?dia=2026-08-22`);
  assert.strictEqual(res.status, 200, "deve devolver 200 OK");
  const html = await res.text();

  assert.ok(html.includes("Florianópolis"), "deve mostrar Florianópolis");
  assert.ok(html.includes("R$ 1.566"), "deve mostrar o preco da consulta 10 set");
  assert.ok(html.includes("27 set"), "deve mostrar as datas");

  assert.ok(html.includes("data-origin-selector"), "deve ter seletor de origem");
  assert.doesNotMatch(html, /id="semana-gru-fln"/, "/hoje nao renderiza a semana lock");
  assert.doesNotMatch(html, /Editorial, escrito em 28 de agosto/, "/hoje nao leva o aviso editorial da janela");
  assert.doesNotMatch(html, /Henrique Veras do Nascimento/, "/hoje nao cresce a semana lock");
});

test("GET /ofertas/gru-fln encerrada nao mostra seletor de origem", async (t) => {
  fixaRelogio(t, DIA_DO_TESTE);
  const { baseUrl } = await withServer(t);
  const res = await fetch(`${baseUrl}/ofertas/gru-fln`);
  assert.strictEqual(res.status, 200, "deve devolver 200 OK");
  const html = await res.text();

  assert.ok(html.includes("Esta oferta já encerrou"), "ida ja passou");
  assert.ok(!html.includes('id="origem-gru-fln"'), "sem seletor de reserva numa oferta encerrada");
  assert.ok(!html.includes('class="origin-selector"'), "sem seletor de reserva numa oferta encerrada");
});

const offerById = (id) => OFFERS.find((o) => o.id === id);

const LOCK_WEEK_MARKERS = [
  "Henrique Veras do Nascimento",
  "box 04S",
  "Baldicero Filomeno",
  "Av. das Lagostas",
  "Abelardo Otacílio Gomes",
];

const WEEK_RESTAURANTS = [
  "Restaurante Oliveira",
  "Box 32",
  "Ostradamus",
  "Ammo Beach",
  "Bar do Arante",
];

test("a semana editorial GRU-FLN vive so em /ofertas/gru-fln, nao no guia de Floripa", () => {
  const guia = renderGuidePage("florianopolis");
  const oferta = renderOfferPage(offerById("gru-fln"), { related: [] });

  assert.equal(GUIDES.florianopolis.dias.length, 5, "guia de Floripa continua com 5 dias");
  assert.ok(GUIDES.florianopolis.dias.some((d) => d.restaurante === "Box 32 (Mercado Público)"));
  assert.ok(GUIDES.florianopolis.dias.some((d) => d.titulo === "Centro Histórico e Mercado Público"));
  assert.equal(GUIDES.florianopolis.semana, undefined);
  assert.ok(GRU_FLN_SEMANA);
  assert.equal(GRU_FLN_SEMANA.offerId, "gru-fln");
  assert.equal(GRU_FLN_SEMANA.tarifa, "R$ 1.566");
  assert.equal(offerById("gru-fln").semana, GRU_FLN_SEMANA);
  assert.notEqual(offerById("for-ssa").semana, GRU_FLN_SEMANA);
  assert.equal(offerById("for-ssa").semana, FOR_SSA_SEMANA);

  assert.doesNotMatch(guia, /Editorial, escrito em 28 de agosto/);
  assert.doesNotMatch(guia, /id="semana-gru-fln"/);
  assert.doesNotMatch(guia, /Não é um texto de quem mora aí/);
  assert.doesNotMatch(guia, /Domingo 27, chegada/);
  for (const marker of LOCK_WEEK_MARKERS) {
    assert.ok(!guia.includes(marker), `guia nao deve citar ${marker}`);
  }
  assert.match(guia, /ROTEIRO DE 5 DIAS/);
  assert.match(guia, /Centro Histórico e Mercado Público/);

  for (const restaurante of WEEK_RESTAURANTS) {
    assert.ok(oferta.includes(restaurante), `oferta deve citar ${restaurante}`);
  }
  for (const marker of LOCK_WEEK_MARKERS) {
    assert.ok(oferta.includes(marker), `oferta deve citar ${marker}`);
  }
  assert.match(oferta, /Editorial, escrito em 28 de agosto de 2026/);
  assert.match(oferta, /Não é um texto de quem mora aí/);
  assert.match(oferta, /id="semana-gru-fln"/);
  assert.doesNotMatch(oferta, /id="semana-for-ssa"/);
  assert.match(oferta, /São Paulo \(GRU\) → Florianópolis \(FLN\)/);
  assert.match(oferta, /R\$ 1\.566/);
  assert.match(oferta, /Tarifa vista no Google Flights em 10 de setembro de 2026/);
  assert.match(oferta, /Visto no Google Flights, 10 set 2026/);
  assert.match(oferta, /16h50 GRU/);
  assert.match(oferta, /19h30 FLN/);
  assert.match(oferta, /Horários da consulta no Google Flights em 10 de setembro de 2026/);
  assert.doesNotMatch(oferta, /(USD|US)\$\s?158/);
  assert.doesNotMatch(oferta, /9h50 GRU/);
  assert.doesNotMatch(oferta, /10h35 FLN/);
  assert.match(oferta, /href="\/guias\/florianopolis"/);
  assert.doesNotMatch(oferta, /Tarifa ao vivo/);
  assert.doesNotMatch(oferta, /ao vivo no Aviasales/);
  assert.doesNotMatch(oferta, /R\$\s*158\b/);
  assert.doesNotMatch(oferta, /R\$\s*153\b/);
  assert.doesNotMatch(oferta, /Centro Histórico e Mercado Público/, "oferta nao despeja o guia evergreen");
  assert.doesNotMatch(oferta, /eu moro|moro em Floripa|quem vive aí/i);
});

test("titulos editoriais das tres ofertas lock", () => {
  const fln = renderOfferPage(offerById("gru-fln"), { related: [] });
  const forSsa = renderOfferPage(offerById("for-ssa"), { related: [] });
  const gig = renderOfferPage(offerById("gig-ssa"), { related: [] });
  assert.match(fln, /<title>São Paulo–Florianópolis em setembro: voo direto e 5 dias na ilha<\/title>/);
  assert.match(forSsa, /<title>Fortaleza–Salvador em outubro: voo direto, base no Rio Vermelho\.<\/title>/);
  assert.match(gig, /<title>Rio–Salvador em novembro: voo direto, Pelourinho e praia<\/title>/);
});

test("semana lock nao vaza para for-ssa, salvador, gig-ssa nem /hoje", () => {
  const forSsa = renderOfferPage(offerById("for-ssa"), { related: [] });
  const gig = renderOfferPage(offerById("gig-ssa"), { related: [] });
  const salvador = renderGuidePage("salvador");
  const hoje = renderTodayPage(pacoteDoDia("2026-08-22"));
  const hoje28 = renderTodayPage(pacoteDoDia("2026-08-28"));

  for (const html of [forSsa, gig, salvador, hoje, hoje28]) {
    assert.doesNotMatch(html, /id="semana-gru-fln"/);
    assert.doesNotMatch(html, /Henrique Veras do Nascimento/);
    assert.doesNotMatch(html, /Baldicero Filomeno/);
  }
  assert.match(forSsa, /id="semana-for-ssa"/);
  assert.match(forSsa, /Acarajé da Dinha/);
  assert.doesNotMatch(hoje, /class="semana-lock"/);
  assert.equal((hoje.match(/hoje-card/g) || []).length > 0, true);
});

test("origin-swap esconde a tarifa lock da semana, sem implicar outra origem", () => {
  const html = renderOfferPage(offerById("gru-fln"), { related: [] });
  assert.match(html, /id="semana-gru-fln"/);
  assert.match(html, /semana-lock-fare" data-origin-price="GRU"/);
  assert.match(html, /saindo de GRU/);
  assert.match(html, /closest\('\.hoje-card'\)\|\|select\.closest\('main'\)/);
  assert.match(html, /el\.hidden=true/);
});

test("este PR nao adiciona *-ig.jpg nem inventa FOR-SSA.jpg", () => {
  const ogDir = path.join(process.cwd(), "public", "og");
  for (const name of ["GRU-FLN-ig.jpg", "gru-fln-ig.jpg", "FOR-SSA.jpg", "FOR-SSA-story.jpg", "FOR-SSA-ig.jpg"]) {
    assert.equal(existsSync(path.join(ogDir, name)), false, `${name} nao entra neste PR`);
  }
});

test("GET /guias/florianopolis nao tem a semana lock; GET /ofertas/gru-fln tem, sem tarifa ao vivo", async (t) => {
  const { baseUrl } = await withServer(t);
  const guia = await (await fetch(`${baseUrl}/guias/florianopolis`)).text();
  const oferta = await (await fetch(`${baseUrl}/ofertas/gru-fln`)).text();
  const forSsa = await (await fetch(`${baseUrl}/ofertas/for-ssa`)).text();
  const hoje = await (await fetch(`${baseUrl}/hoje?dia=2026-08-22`)).text();

  assert.doesNotMatch(guia, /Editorial, escrito em 28 de agosto/);
  assert.doesNotMatch(guia, /id="semana-gru-fln"/);
  assert.doesNotMatch(guia, /Henrique Veras do Nascimento/);
  assert.match(guia, /Florianópolis em 5 dias/);

  assert.match(oferta, /Editorial, escrito em 28 de agosto de 2026/);
  assert.match(oferta, /id="semana-gru-fln"/);
  assert.match(oferta, /Tarifa vista no Google Flights em 10 de setembro de 2026/);
  assert.match(oferta, /Visto no Google Flights, 10 set 2026/);
  assert.doesNotMatch(oferta, /Tarifa ao vivo/);
  assert.doesNotMatch(oferta, /R\$\s*158\b/);
  assert.doesNotMatch(oferta, /R\$\s*153\b/);

  assert.match(forSsa, /id="semana-for-ssa"/);
  assert.doesNotMatch(forSsa, /id="semana-gru-fln"/);
  assert.doesNotMatch(forSsa, /Henrique Veras do Nascimento/);

  assert.doesNotMatch(hoje, /id="semana-gru-fln"/);
  assert.doesNotMatch(hoje, /Editorial, escrito em 28 de agosto/);
});

test("lock GRU-FLN abre na semana datada, consulta ao lado de Reservar, sem countdown", () => {
  const html = renderOfferPage(offerById("gru-fln"), { related: [], hoje: "2026-08-01" });

  const weekAt = html.indexOf('id="semana-gru-fln"');
  const flexAt = html.indexOf("Datas com o preço disponível");
  const dicasAt = html.indexOf("Antes de comprar");
  assert.ok(weekAt > -1, "semana lock presente");
  assert.ok(weekAt < flexAt, "semana aparece antes das datas flex");
  assert.ok(weekAt < dicasAt, "semana aparece antes das dicas");

  assert.doesNotMatch(html, /Horários que travam a semana/);
  assert.doesNotMatch(html, /class="semana-lock-horarios"/);
  assert.match(html, /Box 32 fecha domingo/);

  assert.doesNotMatch(html, /publicado há/);
  assert.doesNotMatch(html, /class="det-pub"/);
  assert.doesNotMatch(html, /há 2h|há 2 horas/);

  const buy = (html.match(/<div class="det-buy">([\s\S]*?)<p class="det-buy-perks">/) || [])[1] || "";
  const ctaAt = buy.indexOf("Ver busca no Aviasales");
  const fonteAt = buy.indexOf("Visto no Google Flights, 10 set 2026");
  assert.ok(ctaAt > -1 && fonteAt > ctaAt, "fontePreco fica ao lado do CTA, nao acima");
  assert.match(html, /class="det-fonte-preco det-buy-fonte"/);
  assert.doesNotMatch(html, /Reservar no Aviasales/);

  assert.match(html, /href="\/guias\/florianopolis"/);
  assert.doesNotMatch(html, /Centro Histórico e Mercado Público/);
  assert.doesNotMatch(html, /R\$\s*153\b/);
  assert.doesNotMatch(html, /R\$\s*158\b/);
  assert.doesNotMatch(html, /R\$\s*770\b/);
  assert.match(html, /R\$ 1\.566/);
});

test("WhatsApp share da oferta GRU-FLN usa R$ 1.566 consulta 10 set", () => {
  const html = renderOfferPage(offerById("gru-fln"), { related: [] });
  const encoded = (html.match(/wa\.me\/\?text=([^"&]+)/) || [])[1] || "";
  const text = decodeURIComponent(encoded);
  assert.match(text, /R\$ 1\.566/);
  assert.match(text, /consulta 10 set/);
  assert.doesNotMatch(text, /770/);
  const hoje = renderTodayPage(pacoteDoDia("2026-08-22"));
  const hojeText = decodeURIComponent((hoje.match(/wa\.me\/\?text=([^"&]+)/) || [])[1] || "");
  assert.match(hojeText, /R\$ 1\.566/);
  assert.match(hojeText, /consulta 10 set/);
  assert.doesNotMatch(hojeText, /770/);
});

test("JSON-LD de gru-fln nao anuncia InStock — consulta, nao reserva", () => {
  const html = renderOfferPage(offerById("gru-fln"), { related: [] });
  assert.doesNotMatch(html, /InStock/);
});

test("FOR-SSA continua com a semana propria; guia de 5 dias e link irmao", () => {
  const html = renderOfferPage(offerById("for-ssa"), { related: [] });
  assert.match(html, /id="semana-for-ssa"/);
  const weekAt = html.indexOf('id="semana-for-ssa"');
  const flexAt = html.indexOf("Datas com o preço disponível");
  assert.ok(weekAt > -1 && (flexAt === -1 || weekAt < flexAt));
  assert.match(html, /href="\/guias\/salvador"/);
  assert.doesNotMatch(html, /id="semana-gru-fln"/);
  assert.doesNotMatch(html, /Horários que travam a semana/);
  assert.doesNotMatch(html, /publicado há/);
  assert.doesNotMatch(html, /R\$\s*242\b/);
});
