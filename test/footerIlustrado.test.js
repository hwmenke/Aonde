// Rodape ilustrado: texto em HTML, gravura decorativa (Rio no claro,
// Iguacu no escuro), links que ja existiam no site.

import { test } from "node:test";
import assert from "node:assert/strict";

import { createServer } from "../src/server.js";
import { renderHomePage, renderFooterPreviewPage, pageStylesCss } from "../src/render/htmlRenderer.js";

const home = renderHomePage({});

test("rodape traz a tagline e as gravuras como imagem decorativa", () => {
  assert.match(home, /Viaje pelo Brasil gastando menos/);
  assert.match(home, /data-foot-arte="claro"/);
  assert.match(home, /data-foot-arte="escuro"/);
  assert.match(home, /type="image\/avif"/);
  assert.match(home, /type="image\/webp"/);
  assert.match(home, /\/footer\/rio-480\.avif 480w/);
  assert.match(home, /\/footer\/iguacu-1280\.webp 1280w/);
  assert.match(home, /\/footer\/rio-768\.jpg/);
  assert.match(home, /alt=""[^>]*loading="lazy"/);
  assert.match(home, /<noscript><picture class="foot-scene-pic foot-scene-pic--noscript">/);
  assert.match(home, /prefers-color-scheme: dark/);
  // A arte nao leva texto: o © continua sendo HTML.
  assert.match(home, /<p class="foot-legal">© 2026 Aonde/);
});

test("colunas do rodape apontam para rotas que existem", () => {
  assert.match(home, /<span class="foot-title">Reservas<\/span>/);
  assert.match(home, /<span class="foot-title">Guias<\/span>/);
  assert.match(home, /<span class="foot-title">Achados do dia<\/span>/);
  assert.match(home, /<span class="foot-title">Atendimento<\/span>/);
  for (const href of ["/resultados", "/guias", "/#estilos", "/#roteiros", "/mapa", "/hoje", "/ofertas", "/alertas", "/ajuda", "/cancelamentos", "/privacidade", "/termos"]) {
    assert.ok(home.includes(`href="${href}"`), `falta o link ${href}`);
  }
  assert.match(home, /Aluguel de carros/);
  assert.match(home, /Seguro viagem/);
  assert.doesNotMatch(home, /Quem somos/);
  assert.doesNotMatch(home, /href="\/newsletter"/);
  assert.doesNotMatch(home, /href="\/sobre"/);
});

test("o CSS troca a gravura com o tema do site e com o sistema", () => {
  const css = pageStylesCss();
  assert.match(css, /--foot-bg:#F3EBDD/);
  assert.match(css, /--foot-bg:#0F2A22/);
  assert.match(css, /@media \(prefers-color-scheme:dark\)/);
  assert.match(css, /data-tema="escuro"/);
  assert.match(css, /foot-scene-pic--escuro\.is-armed\{display:block/);
  assert.match(css, /object-position:76% 56%/);
  assert.match(css, /object-position:center 64%/);
});

test("a previa estatica mostra os dois temas com imagens relativas", () => {
  const html = renderFooterPreviewPage();
  assert.match(html, /Tema claro/);
  assert.match(html, /Tema escuro/);
  assert.match(html, /site-footer--claro/);
  assert.match(html, /site-footer--escuro/);
  assert.match(html, /assets\/rio-768\.jpg/);
  assert.match(html, /assets\/iguacu-1280\.avif 1280w/);
  assert.doesNotMatch(html, /src="\/footer\//);
  assert.ok(!/\bundefined\b/.test(html));
  assert.ok(!/\bnull\b/.test(html.replace(/onerror="[^"]*"/g, "")));
});

test("GET /footer/ serve avif, webp e jpeg e rejeita nome estranho", async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const webp = await fetch(`${base}/footer/rio-768.webp`);
  assert.equal(webp.status, 200);
  assert.match(webp.headers.get("content-type") || "", /image\/webp/);

  const avif = await fetch(`${base}/footer/iguacu-480.avif`);
  assert.equal(avif.status, 200);
  assert.match(avif.headers.get("content-type") || "", /image\/avif/);

  const jpg = await fetch(`${base}/footer/rio-1280.jpg`);
  assert.equal(jpg.status, 200);
  assert.match(jpg.headers.get("content-type") || "", /image\/jpeg/);

  const ruim = await fetch(`${base}/footer/arquivo!.jpg`);
  assert.equal(ruim.status, 400);
  assert.equal(await ruim.text(), "Nome de arquivo inválido");

  const falta = await fetch(`${base}/footer/rio-480.png`);
  assert.equal(falta.status, 400);
});
