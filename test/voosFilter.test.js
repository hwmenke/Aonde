// /voos: metadados factuais das rotas, filtro no servidor + realce no cliente.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createServer } from "../src/server.js";
import {
  ROTAS_EVERGREEN,
  REGIOES_ROTAS,
  ORIGENS_ROTAS,
  FAIXAS_TEMPO_VOO,
  listarRotas,
  normalizarFiltrosRotas,
  filtrosAtivos,
  mesesDoTexto,
} from "../src/render/rotasEvergreen.js";
import { DESTINOS_EVERGREEN } from "../src/render/destinosEvergreen.js";
import { renderRotasIndexPage, sharedEnhancementScript } from "../src/render/htmlRenderer.js";

async function withServer(t) {
  const original = process.env.AONDE_DATA_DIR;
  const dir = await mkdtemp(path.join(os.tmpdir(), "aonde-voos-filtro-"));
  process.env.AONDE_DATA_DIR = dir;
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    if (original === undefined) delete process.env.AONDE_DATA_DIR;
    else process.env.AONDE_DATA_DIR = original;
    await rm(dir, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

const cartoes = (html) => html.match(/<li class="voos-item voos-card"[^>]*>/g) || [];
const slugsDosCartoes = (html) =>
  [...html.matchAll(/<a class="voos-item-link" href="\/voos\/([a-z]{3}-[a-z]{3})"/g)].map((m) => m[1]);
const TOTAL = ROTAS_EVERGREEN.length;

// --- metadados -----------------------------------------------------------------

test("as 32 rotas tem regiao, tempo de voo, visto booleano e meses validos", () => {
  assert.equal(TOTAL, 32);
  const regioes = new Set(REGIOES_ROTAS.map((r) => r.slug));
  for (const r of ROTAS_EVERGREEN) {
    const id = `${r.origem}-${r.destino}`;
    assert.ok(regioes.has(r.regiao), `${id}: regiao ${r.regiao}`);
    assert.ok(r.regiaoNome, `${id}: regiaoNome`);
    assert.ok(Object.hasOwn(FAIXAS_TEMPO_VOO, r.tempoVoo), `${id}: tempoVoo ${r.tempoVoo}`);
    assert.equal(typeof r.semVisto, "boolean", `${id}: semVisto`);
    assert.ok(r.pais, `${id}: pais`);
    assert.ok(Array.isArray(r.melhoresMeses) && r.melhoresMeses.length > 0, `${id}: melhoresMeses`);
    for (const m of r.melhoresMeses) assert.ok(Number.isInteger(m) && m >= 1 && m <= 12);
    // sem preco inventado
    assert.equal(r.preco, undefined);
    assert.doesNotMatch(JSON.stringify(r), /R\$\s*\d|USD\s*\$?\s*\d/);
  }
  // cada regiao tem pelo menos uma rota
  for (const reg of REGIOES_ROTAS) assert.ok(ROTAS_EVERGREEN.some((r) => r.regiao === reg.slug), reg.slug);
});

test("visto: EUA exigem; Brasil, America do Sul e Portugal (Schengen) nao", () => {
  for (const r of ROTAS_EVERGREEN) {
    if (["MCO", "MIA", "JFK"].includes(r.destino)) {
      assert.equal(r.semVisto, false, `${r.destino} exige visto B1/B2`);
      assert.equal(r.regiao, "america-norte");
    } else {
      assert.equal(r.semVisto, true, `${r.destino}`);
    }
  }
  const lis = ROTAS_EVERGREEN.find((r) => r.destino === "LIS");
  assert.equal(lis.regiao, "europa");
  const eze = ROTAS_EVERGREEN.find((r) => r.destino === "EZE");
  assert.equal(eze.regiao, "america-sul");
  const ssa = ROTAS_EVERGREEN.find((r) => r.destino === "SSA");
  assert.equal(ssa.regiao, "brasil");
});

test("semVisto e pais batem com o bloco de entrada de destinosEvergreen", () => {
  for (const r of ROTAS_EVERGREEN) {
    if (!r.destinoId) continue;
    const d = DESTINOS_EVERGREEN.find((x) => x.id === r.destinoId);
    assert.ok(d, r.destinoId);
    assert.equal(d.pais, r.pais, `${r.destinoId}: pais`);
    const texto = d.entrada.texto;
    if (r.semVisto) assert.doesNotMatch(texto, /precisa de visto|com visto de turismo B1\/B2/i, r.destinoId);
    else assert.match(texto, /visto/i, r.destinoId);
  }
});

test("tempo de voo: longos para EUA/Europa, curtos para domesticos e Prata", () => {
  const t = (o, d) => ROTAS_EVERGREEN.find((r) => r.origem === o && r.destino === d).tempoVoo;
  assert.equal(t("GRU", "MCO"), "8h+");
  assert.equal(t("GRU", "LIS"), "8h+");
  assert.equal(t("GRU", "JFK"), "8h+");
  assert.equal(t("GRU", "LIM"), "4-8h");
  assert.equal(t("GRU", "CUZ"), "4-8h");
  assert.equal(t("GRU", "EZE"), "<4h");
  assert.equal(t("GRU", "FLN"), "<4h");
  assert.equal(t("CGH", "IGU"), "<4h");
});

test("mesesDoTexto le so o texto editorial (faixas, virada de ano, ano todo)", () => {
  assert.deepEqual(mesesDoTexto("setembro a novembro e janeiro (fora das férias)"), [9, 10, 11, 1]);
  assert.deepEqual(mesesDoTexto("setembro a março"), [9, 10, 11, 12, 1, 2, 3]);
  assert.equal(mesesDoTexto("o ano todo (rota curta)").length, 12);
  assert.deepEqual(mesesDoTexto(""), []);
});

test("origens distintas tem cidade; listarRotas continua aceitando so { intencao }", () => {
  const iatas = ORIGENS_ROTAS.map((o) => o.iata);
  for (const i of ["GRU", "GIG", "CGH", "REC", "POA", "BSB", "CNF"]) assert.ok(iatas.includes(i), i);
  for (const o of ORIGENS_ROTAS) assert.notEqual(o.cidade, o.iata, `${o.iata} sem cidade`);
  assert.equal(listarRotas().length, TOTAL);
  const nac = listarRotas({ intencao: "nacional" });
  assert.ok(nac.length > 0 && nac.every((r) => r.intencao === "nacional"));
});

test("listarRotas filtra por origem, regiao, semVisto e q (sem acento e sem caixa)", () => {
  assert.ok(listarRotas({ origem: "GIG" }).every((r) => r.origem === "GIG"));
  assert.ok(listarRotas({ regiao: "europa" }).every((r) => r.destino === "LIS"));
  assert.ok(listarRotas({ semVisto: true }).every((r) => r.semVisto));
  assert.equal(listarRotas({ semVisto: true, regiao: "america-norte" }).length, 0);
  const sp = listarRotas({ q: "SAO PAULO" }).length;
  assert.ok(sp > 0);
  assert.equal(listarRotas({ q: "São Paulo" }).length, sp);
  assert.deepEqual(
    listarRotas({ q: "florianopolis" }).map((r) => r.destino),
    listarRotas({ q: "Florianópolis" }).map((r) => r.destino)
  );
  assert.ok(listarRotas({ q: "peru" }).every((r) => r.pais === "Peru"));
  assert.ok(listarRotas({ q: "mco" }).some((r) => r.destino === "MCO"));
});

test("normalizarFiltrosRotas ignora valor desconhecido e corta busca longa", () => {
  const f = normalizarFiltrosRotas({ origem: "xxx", regiao: "marte", sem_visto: "abc", intencao: "lua", q: "a".repeat(500) });
  assert.equal(f.origem, "");
  assert.equal(f.regiao, "");
  assert.equal(f.semVisto, false);
  assert.equal(f.intencao, "");
  assert.equal(f.q.length, 60);
  assert.equal(normalizarFiltrosRotas({ sem_visto: "true" }).semVisto, true);
  assert.equal(normalizarFiltrosRotas({ sem_visto: "1" }).semVisto, true);
  assert.equal(normalizarFiltrosRotas({ origem: "gig" }).origem, "GIG");
  assert.equal(filtrosAtivos(normalizarFiltrosRotas({})), false);
  assert.equal(normalizarFiltrosRotas({ origem: ["GRU"] }).origem, "", "array nao vira filtro");
});

// --- renderer ------------------------------------------------------------------

test("/voos sem filtro: 32 cartoes, contagem, canonical e formulario acessivel", () => {
  const html = renderRotasIndexPage();
  assert.equal(cartoes(html).length, TOTAL);
  assert.match(html, new RegExp(`Mostrando ${TOTAL} de ${TOTAL} rotas`));
  assert.match(html, /<p class="voos-filtro-conta" role="status" aria-live="polite"/);
  assert.match(html, /<link rel="canonical" href="[^"]*\/voos"/);
  assert.doesNotMatch(html, /noindex/);
  assert.match(html, /<form class="voos-filtro" method="GET" action="\/voos"[^>]*data-completo="1"/);
  for (const [id, name] of [
    ["voos-q", "q"],
    ["voos-origem", "origem"],
    ["voos-regiao", "regiao"],
    ["voos-sem-visto", "sem_visto"],
  ]) {
    assert.match(html, new RegExp(`<label for="${id}">`), `label de ${id}`);
    assert.match(html, new RegExp(`id="${id}"[^>]*name="${name}"`), `campo ${name}`);
  }
  assert.match(html, /name="sem_visto" value="1"/);
  assert.match(html, /<button type="submit"[^>]*>Filtrar rotas<\/button>/);
  assert.match(html, /<a class="voos-filtro-limpar" href="\/voos"[^>]*>Limpar filtros<\/a>/);
  assert.match(html, /<option value="GIG">Rio de Janeiro[^<]*\(GIG\)<\/option>/);
  assert.match(html, /<option value="europa">Europa<\/option>/);
  // chips antigos de intencao continuam
  assert.match(html, /href="\/voos\?intencao=nacional"/);
});

test("cada cartao tem link da rota, busca rastreada com pagina=/voos e selos factuais", () => {
  const html = renderRotasIndexPage({ hoje: "2026-12-24" });
  const lis = html.match(/<li class="voos-item voos-card"[\s\S]*?<\/li>(?=<li class="voos-item|<\/ol>)/g);
  assert.equal(lis.length, TOTAL);
  for (const li of lis) {
    const rota = li.match(/href="\/voos\/([a-z]{3})-([a-z]{3})"/);
    assert.ok(rota, "link para a pagina da rota");
    const busca = li.match(/href="(\/saida\/voo\?[^"]+)"/);
    assert.ok(busca, "CTA de busca rastreada");
    const qs = new URLSearchParams(busca[1].replace(/&amp;/g, "&").split("?")[1]);
    assert.equal(qs.get("origem"), rota[1].toUpperCase());
    assert.equal(qs.get("destino"), rota[2].toUpperCase());
    assert.match(qs.get("ida"), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(qs.get("volta"), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(qs.get("volta") > qs.get("ida"));
    assert.ok(qs.get("ida") > "2026-12-24", "ida no futuro");
    assert.equal(qs.get("pagina"), "/voos");
    assert.match(li, /pagina=%2Fvoos/);
    assert.match(li, /rel="nofollow"/);
    assert.match(li, /class="voos-badge">(Brasil|América do Sul|América do Norte|Europa)</);
    assert.match(li, /de voo</);
    assert.match(li, /Melhor época: /);
  }
  assert.doesNotMatch(html, /aviasales\.(com|ru)\/search|tp\.media|hotellook\.com/i);
  // so os EUA ficam sem o selo "Sem visto"
  const comVisto = lis.filter((li) => !/Sem visto para brasileiros<\/li>/.test(li));
  assert.equal(comVisto.length, 4);
  for (const li of comVisto) assert.match(li, /data-regiao="america-norte"/);
});

test("filtros no servidor: so os cartoes que casam, contagem e noindex", () => {
  const eur = renderRotasIndexPage({ regiao: "europa" });
  assert.deepEqual(slugsDosCartoes(eur).sort(), ["gig-lis", "gru-lis"]);
  assert.match(eur, new RegExp(`Mostrando 2 de ${TOTAL} rotas`));
  assert.match(eur, /noindex/);
  assert.doesNotMatch(eur, /<link rel="canonical"/);
  assert.match(eur, /data-completo="0"/);
  assert.match(eur, /<option value="europa" selected>/);

  const gig = renderRotasIndexPage({ origem: "GIG" });
  assert.ok(slugsDosCartoes(gig).length > 0);
  assert.ok(slugsDosCartoes(gig).every((s) => s.startsWith("gig-")));
  assert.match(gig, /<option value="GIG" selected>/);

  const sv = renderRotasIndexPage({ sem_visto: "1" });
  assert.equal(slugsDosCartoes(sv).length, TOTAL - 4);
  assert.ok(!slugsDosCartoes(sv).includes("gru-mco"));
  assert.match(sv, /name="sem_visto" value="1" checked/);

  const combo = renderRotasIndexPage({ origem: "GRU", regiao: "america-sul", sem_visto: "true", q: "peru" });
  assert.deepEqual(slugsDosCartoes(combo).sort(), ["gru-cuz", "gru-lim"]);
  assert.match(combo, new RegExp(`Mostrando 2 de ${TOTAL} rotas`));
});

test("busca livre ignora acento e caixa; zero resultados mostra estado vazio honesto", () => {
  const a = slugsDosCartoes(renderRotasIndexPage({ q: "FLORIANOPOLIS" }));
  const b = slugsDosCartoes(renderRotasIndexPage({ q: "florianópolis" }));
  assert.deepEqual(a, ["gru-fln"]);
  assert.deepEqual(a, b);
  assert.deepEqual(slugsDosCartoes(renderRotasIndexPage({ q: "lisboa" })).sort(), ["gig-lis", "gru-lis"]);

  const vazio = renderRotasIndexPage({ q: "zzzzqqq" });
  assert.equal(cartoes(vazio).length, 0);
  assert.match(vazio, new RegExp(`Mostrando 0 de ${TOTAL} rotas`));
  assert.match(vazio, /<div class="feed-vazio voos-vazio" role="status" data-voos-vazio>/);
  assert.match(vazio, /Nenhuma rota encontrada com esses filtros\./);
  assert.match(vazio, /href="\/voos" data-voos-limpar>Limpar filtros/);

  const cheio = renderRotasIndexPage();
  assert.match(cheio, /data-voos-vazio hidden>/);
});

test("intencao continua funcionando e se combina com os filtros novos", () => {
  const nac = renderRotasIndexPage({ intencao: "nacional" });
  const esperado = listarRotas({ intencao: "nacional" }).length;
  assert.equal(cartoes(nac).length, esperado);
  assert.match(nac, /class="chip is-active" href="\/voos\?intencao=nacional"/);
  assert.match(nac, /<input type="hidden" name="intencao" value="nacional">/);
  assert.match(nac, /noindex/);
  const combo = renderRotasIndexPage({ intencao: "nacional", origem: "GIG" });
  assert.ok(slugsDosCartoes(combo).every((s) => s.startsWith("gig-")));
  // chip preserva os outros filtros
  assert.match(combo, /href="\/voos\?intencao=america-sul&amp;origem=GIG"/);
});

test("script de realce do /voos esta no JS compartilhado e e valido", () => {
  const js = sharedEnhancementScript();
  assert.doesNotThrow(() => new Function(js));
  assert.match(js, /\[data-voos-filtro\]/);
  assert.match(js, /history\.replaceState/);
  assert.match(js, /Mostrando '\+n\+' de '\+vTotal\+' rotas/);
  assert.match(js, /data-completo/);
  assert.match(js, /\\u0300-\\u036f/, "regex de acento sobreviveu ao template");
});

// --- servidor ------------------------------------------------------------------

test("GET /voos com filtros: 200, recorte certo e intencao retrocompativel", async (t) => {
  const base = await withServer(t);
  const r = await fetch(`${base}/voos?regiao=europa`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.deepEqual(slugsDosCartoes(html).sort(), ["gig-lis", "gru-lis"]);

  const q = await (await fetch(`${base}/voos?q=S%C3%83O%20PAULO&origem=gru&sem_visto=true`)).text();
  const slugs = slugsDosCartoes(q);
  assert.ok(slugs.length > 0);
  assert.ok(slugs.every((s) => s.startsWith("gru-") || s.endsWith("-gru")));
  assert.ok(!slugs.includes("gru-mco") && !slugs.includes("gru-jfk"));

  const intencao = await (await fetch(`${base}/voos?intencao=america-sul`)).text();
  assert.equal(cartoes(intencao).length, listarRotas({ intencao: "america-sul" }).length);

  const todos = await (await fetch(`${base}/voos`)).text();
  assert.equal(cartoes(todos).length, TOTAL);
  assert.match(todos, /<link rel="canonical" href="[^"]*\/voos"/);
});

test("GET /voos com lixo e XSS: 200, escapado, filtros desconhecidos ignorados", async (t) => {
  const base = await withServer(t);
  const payload = "<script>alert(1)</script>";
  const url =
    `${base}/voos?q=${encodeURIComponent(payload)}&origem=XXX&regiao=invalid&sem_visto=abc` +
    `&intencao=${encodeURIComponent('"><img src=x onerror=alert(1)>')}`;
  const r = await fetch(url);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /value="&lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
  assert.doesNotMatch(html, /<option value="XXX"/);
  const form = html.match(/<form class="voos-filtro"[\s\S]*?<\/form>/)[0];
  assert.doesNotMatch(form, /<option value="[^"]+" selected>/, "origem/regiao invalidas nao ficam selecionadas");
  assert.equal((form.match(/<option value="" selected>/g) || []).length, 2, "cai em Todas");
  assert.doesNotMatch(html, /name="sem_visto" value="1" checked/);

  for (const qs of ["?q=%E0%A4%A", "?origem[]=GRU", "?sem_visto=&q=", "?q=" + "x".repeat(5000), "?regiao=%00"]) {
    const res = await fetch(`${base}/voos${qs}`);
    assert.equal(res.status, 200, qs);
    await res.text();
  }
});

// Regressao A01: com o #95 junto, o JSON-LD de /voos referenciava `intencao` fora
// de escopo e toda a pagina respondia 500.
for (const [rota, filtro] of [
  ["/voos", {}],
  ["/voos?q=LIS", { q: "LIS" }],
  ["/voos?intencao=internacional", { intencao: "internacional" }],
  ["/voos?sem_visto=1", { semVisto: true }],
]) {
  test(`regressao A01: GET ${rota} responde 200 com HTML completo e JSON-LD valido`, async (t) => {
    const base = await withServer(t);
    const r = await fetch(`${base}${rota}`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /^text\/html/);
    const html = await r.text();
    assert.match(html, /^<!doctype html>/i);
    assert.match(html, /<\/html>\s*$/i);
    assert.match(html, /<h1 class="map-title">Rotas para pesquisar passagem<\/h1>/);

    const esperadas = listarRotas(filtro).map((x) => `${x.origem}-${x.destino}`.toLowerCase());
    assert.ok(esperadas.length > 0);
    assert.deepEqual(slugsDosCartoes(html), esperadas);

    // Exatamente um chip ativo, e o da intencao pedida.
    const ativos = [...html.matchAll(/<a class="chip is-active"[^>]*data-voos-chip="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(ativos, [filtro.intencao || ""]);

    const blocos = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) =>
      JSON.parse(m[1])
    );
    assert.ok(blocos.length > 0, "tem bloco JSON-LD");
    for (const b of blocos) assert.equal(b["@context"], "https://schema.org");
    assert.ok(blocos.some((b) => b["@type"] === "BreadcrumbList"), "BreadcrumbList presente");
  });
}

test("GET /voos: CSP, script externo cacheavel e sem handler inline", async (t) => {
  const base = await withServer(t);
  const r = await fetch(`${base}/voos?regiao=brasil`);
  assert.equal(r.status, 200);
  assert.ok(r.headers.get("content-security-policy"), "CSP presente");
  const html = await r.text();
  // O <head> compartilhado tem o loader de fonte (fora do escopo do /voos);
  // o conteudo da pagina — filtro e cartoes — nao pode ter handler inline.
  const main = html.match(/<main[\s\S]*?<\/main>/)[0];
  assert.doesNotMatch(main, /\son[a-z]+=/i, "sem onclick=/onchange= inline");
  assert.doesNotMatch(main, /<script/i, "nenhum script inline no conteudo");
  const src = html.match(/<script defer src="(\/assets\/site-[a-f0-9]+\.js)"><\/script>/);
  assert.ok(src, "JS compartilhado servido como asset");
  assert.doesNotMatch(html, /data-voos-filtro'\)/, "o filtro nao vai inline");
  const js = await fetch(`${base}${src[1]}`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type"), /application\/javascript/);
  assert.match(await js.text(), /data-voos-filtro/);
});

test("GET /saida/voo a partir do cartao de /voos registra pagina=/voos", async (t) => {
  const base = await withServer(t);
  const html = await (await fetch(`${base}/voos`)).text();
  const href = html.match(/href="(\/saida\/voo\?[^"]+)"/)[1].replace(/&amp;/g, "&");
  const r = await fetch(`${base}${href}`);
  assert.equal(r.status, 200);
  await r.text();
});

// --- script do cliente rodando contra um DOM minimo -----------------------------
//
// Sem jsdom no projeto: monta so os elementos que o filtro de /voos le, a partir
// do HTML que o servidor gera, e roda o JS compartilhado de verdade.

const desescapa = (s) =>
  s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function elemento(attrs = {}) {
  const a = { ...attrs };
  const ouvintes = {};
  return {
    value: "",
    checked: false,
    textContent: "",
    getAttribute: (k) => (Object.hasOwn(a, k) ? a[k] : null),
    setAttribute: (k, v) => {
      a[k] = String(v);
    },
    removeAttribute: (k) => {
      delete a[k];
    },
    hasAttribute: (k) => Object.hasOwn(a, k),
    addEventListener: (tipo, fn) => {
      (ouvintes[tipo] ||= []).push(fn);
    },
    dispara(tipo, extra = {}) {
      let impedido = false;
      const ev = { preventDefault: () => (impedido = true), ...extra };
      for (const fn of ouvintes[tipo] || []) fn(ev);
      return impedido;
    },
    focus() {},
    querySelector: () => null,
  };
}

function montaVoos(html) {
  const cards = [...html.matchAll(/<li class="voos-item voos-card" data-voos-card([^>]*)>[\s\S]*?href="\/voos\/([a-z]{3}-[a-z]{3})"/g)].map(
    ([, attrs, slug]) => {
      const a = {};
      for (const [, k, v] of attrs.matchAll(/\s(data-[a-z-]+)="([^"]*)"/g)) a[k] = desescapa(v);
      const el = elemento(a);
      el.slug = slug;
      return el;
    }
  );
  const form = html.match(/<form class="voos-filtro"[^>]*>/)[0];
  const vf = elemento({
    "data-total": form.match(/data-total="(\d+)"/)[1],
    "data-completo": form.match(/data-completo="(\d)"/)[1],
  });
  const intencao = html.match(/<input type="hidden" name="intencao" value="([^"]*)">/);
  const campos = {
    "[data-voos-q]": elemento(),
    "[data-voos-origem]": elemento(),
    "[data-voos-regiao]": elemento(),
    "[data-voos-sem-visto]": elemento(),
    "[data-voos-conta]": elemento(),
    'input[name="intencao"]': intencao ? Object.assign(elemento(), { value: intencao[1] }) : null,
  };
  vf.querySelector = (sel) => campos[sel] || null;
  let enviado = 0;
  vf.submit = () => enviado++;
  const vazio = elemento(/data-voos-vazio hidden>/.test(html) ? { hidden: "" } : {});
  const limpar = [elemento(), elemento()];
  const chips = [...html.matchAll(/<a class="chip[^"]*" href="([^"]*)" data-voos-chip="([^"]*)"/g)].map(([, href, slug]) =>
    elemento({ href: desescapa(href), "data-voos-chip": slug })
  );
  const urls = [];
  const document = {
    querySelector: (sel) => (sel === "[data-voos-filtro]" ? vf : sel === "[data-voos-vazio]" ? vazio : null),
    querySelectorAll: (sel) =>
      sel === "[data-voos-card]" ? cards : sel === "[data-voos-limpar]" ? limpar : sel === "[data-voos-chip]" ? chips : [],
    getElementById: () => null,
    addEventListener() {},
    documentElement: elemento(),
    body: null,
    readyState: "complete",
    cookie: "",
  };
  const location = { pathname: "/voos", search: "", href: "http://x/voos" };
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), location };
  const history = { replaceState: (_s, _t, u) => urls.push(u) };
  const storage = { getItem: () => null, setItem() {} };
  new Function("document", "window", "history", "location", "localStorage", sharedEnhancementScript())(
    document,
    window,
    history,
    location,
    storage
  );
  return {
    vf,
    campos,
    vazio,
    limpar,
    chips,
    urls,
    enviados: () => enviado,
    visiveis: () => cards.filter((c) => !c.hasAttribute("hidden")).map((c) => c.slug),
    chip: (slug) => chips.find((c) => c.getAttribute("data-voos-chip") === slug).getAttribute("href"),
  };
}

test("cliente: o script compartilhado nao quebra numa pagina sem o filtro", () => {
  const document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener() {},
    documentElement: elemento(),
    body: null,
    readyState: "complete",
    cookie: "",
  };
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), location: {} };
  assert.doesNotThrow(() =>
    new Function("document", "window", "history", "location", "localStorage", sharedEnhancementScript())(
      document,
      window,
      { replaceState() {} },
      {},
      { getItem: () => null, setItem() {} }
    )
  );
});

test("cliente: filtro na hora, contagem, URL e estado vazio que some de novo", () => {
  const p = montaVoos(renderRotasIndexPage());
  assert.equal(p.visiveis().length, TOTAL);
  p.campos["[data-voos-regiao]"].value = "europa";
  p.vf.dispara("change");
  assert.deepEqual(p.visiveis().sort(), ["gig-lis", "gru-lis"]);
  assert.equal(p.campos["[data-voos-conta]"].textContent, `Mostrando 2 de ${TOTAL} rotas`);
  assert.equal(p.urls.at(-1), "/voos?regiao=europa");
  assert.ok(p.vazio.hasAttribute("hidden"));

  p.campos["[data-voos-q]"].value = "zzzzqqq";
  p.vf.dispara("input");
  assert.equal(p.visiveis().length, 0);
  assert.ok(!p.vazio.hasAttribute("hidden"), "estado vazio aparece");
  assert.equal(p.campos["[data-voos-conta]"].textContent, `Mostrando 0 de ${TOTAL} rotas`);

  p.campos["[data-voos-q]"].value = "";
  p.vf.dispara("input");
  assert.equal(p.visiveis().length, 2);
  assert.ok(p.vazio.hasAttribute("hidden"), "estado vazio some quando volta a casar");

  // submit nao recarrega quando a lista inteira esta na pagina
  assert.equal(p.vf.dispara("submit"), true);
  assert.equal(p.enviados(), 0);
});

test("cliente: chips de intencao preservam o filtro aplicado no cliente (bug corrigido)", () => {
  const p = montaVoos(renderRotasIndexPage());
  assert.equal(p.chip("internacional"), "/voos?intencao=internacional");
  p.campos["[data-voos-regiao]"].value = "europa";
  p.campos["[data-voos-sem-visto]"].checked = true;
  p.vf.dispara("change");
  assert.equal(p.chip("internacional"), "/voos?intencao=internacional&regiao=europa&sem_visto=1");
  assert.equal(p.chip(""), "/voos?regiao=europa&sem_visto=1");
  // o servidor, ao receber o href do chip, devolve o mesmo recorte que o cliente mostraria
  const srv = slugsDosCartoes(renderRotasIndexPage({ intencao: "internacional", regiao: "europa", sem_visto: "1" }));
  assert.deepEqual(srv.sort(), ["gig-lis", "gru-lis"]);

  // "Limpar filtros" zera os campos, mostra tudo e devolve os chips ao href original
  assert.equal(p.limpar[0].dispara("click"), true);
  assert.equal(p.visiveis().length, TOTAL);
  assert.equal(p.campos["[data-voos-regiao]"].value, "");
  assert.equal(p.campos["[data-voos-sem-visto]"].checked, false);
  assert.equal(p.chip("internacional"), "/voos?intencao=internacional");
  assert.equal(p.urls.at(-1), "/voos");
});

test("cliente: busca sem acento casa exatamente com a busca do servidor", () => {
  const p = montaVoos(renderRotasIndexPage());
  for (const q of ["São Paulo", "SAO PAULO", "florianópolis", "  peru   lima ", "Montevidéu", "ssa", "MACEIÓ", "ç", "europa sem"]) {
    p.campos["[data-voos-q]"].value = q;
    p.vf.dispara("input");
    const srv = listarRotas(normalizarFiltrosRotas({ q })).map((r) => `${r.origem}-${r.destino}`.toLowerCase());
    assert.deepEqual(p.visiveis(), srv, `q=${JSON.stringify(q)}`);
  }
});

test("cliente: chegando com ?intencao=, busca refina o recorte ao vivo e selects recarregam via GET", () => {
  const p = montaVoos(renderRotasIndexPage({ intencao: "internacional" }));
  const antes = p.visiveis();
  assert.ok(antes.length > 0 && antes.length < TOTAL);
  p.campos["[data-voos-q]"].value = "lisboa";
  p.vf.dispara("input");
  assert.deepEqual(p.visiveis(), ["gru-lis", "gig-lis"], "busca refina ao vivo o recorte do servidor");
  assert.equal(p.vf.dispara("submit"), false, "submit nativo (GET) segue");
  p.campos["[data-voos-regiao]"].value = "europa";
  p.campos["[data-voos-regiao]"].dispara("change");
  assert.equal(p.enviados(), 1, "troca de select envia o formulario com a intencao oculta");
  // e o servidor combina intencao + regiao
  assert.deepEqual(slugsDosCartoes(renderRotasIndexPage({ intencao: "internacional", regiao: "europa" })).sort(), ["gig-lis", "gru-lis"]);
  assert.equal(renderRotasIndexPage({ intencao: "nacional", regiao: "europa" }).includes("data-voos-vazio>"), true);
});

test("tempo de voo: rotulos aproximados e POA–MVD coerente com 'rota curta'", () => {
  for (const v of Object.values(FAIXAS_TEMPO_VOO)) assert.match(v, /de voo$/);
  assert.match(FAIXAS_TEMPO_VOO["<4h"], /cerca de/i);
  assert.match(FAIXAS_TEMPO_VOO["4-8h"], /cerca de/i);
  const poa = ROTAS_EVERGREEN.find((r) => r.origem === "POA" && r.destino === "MVD");
  assert.match(poa.meses, /rota curta/);
  assert.equal(poa.tempoVoo, "<4h");
});


test("regressao: busca por IATA (SSA, REC, LIS) nao casa substrings dentro de outras palavras", () => {
  const slugs = (q) => listarRotas({ q }).map((r) => `${r.origem.toLowerCase()}-${r.destino.toLowerCase()}`);
  assert.deepEqual(slugs("SSA"), ["gru-ssa", "gig-ssa", "cgh-ssa", "bsb-ssa", "cnf-ssa"]);
  assert.deepEqual(slugs("REC"), ["gru-rec", "rec-gru", "gig-rec"]);
  assert.deepEqual(slugs("LIS"), ["gru-lis", "gig-lis"]);
});

test("regressao: busca por nome do aeroporto (Guarulhos, Galeao) encontra as rotas", () => {
  const slugs = (q) => listarRotas({ q }).map((r) => `${r.origem.toLowerCase()}-${r.destino.toLowerCase()}`);
  assert.deepEqual(slugs("Guarulhos Lisboa"), ["gru-lis"]);
  assert.deepEqual(slugs("Galeão Miami"), ["gig-mia"]);
});

test("regressao: cliente filtra ao vivo em /voos?regiao=europa e normaliza caracteres de controle", () => {
  const eur = renderRotasIndexPage({ regiao: "europa" });
  const p = montaVoos(eur);
  p.campos["[data-voos-regiao]"].value = "europa";
  p.campos["[data-voos-q]"].value = "GIG";
  p.vf.dispara("input");
  assert.deepEqual(p.visiveis(), ["gig-lis"]);
  assert.equal(p.campos["[data-voos-conta]"].textContent, `Mostrando 1 de ${TOTAL} rotas`);
  assert.equal(p.urls.at(-1), "/voos?regiao=europa&q=GIG");
  assert.equal(p.chip("internacional"), "/voos?intencao=internacional&regiao=europa&q=GIG");

  const home = renderRotasIndexPage();
  const p2 = montaVoos(home);
  p2.campos["[data-voos-q]"].value = "Lima\u001fPeru";
  p2.vf.dispara("input");
  assert.deepEqual(p2.visiveis(), ["gru-lim"]);
  assert.equal(p2.urls.at(-1), "/voos?q=Lima+Peru");
});
