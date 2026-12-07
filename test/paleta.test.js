// Paleta NT 04 (claro / Rio) e NT 10 (escuro / Iguaçu).
// Os pares abaixo são os que o texto realmente usa. AA = 4.5:1.

import { test } from "node:test";
import assert from "node:assert/strict";

import { tokensClaro, tokensEscuro } from "../src/render/paleta.js";
import { pageStyles } from "../src/render/estilos.js";

function canal(c) {
  const x = c / 255;
  return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

function luminancia(hex) {
  const n = hex.replace("#", "");
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}

function contraste(a, b) {
  const L1 = luminancia(a);
  const L2 = luminancia(b);
  const [hi, lo] = L1 > L2 ? [L1, L2] : [L2, L1];
  return (hi + 0.05) / (lo + 0.05);
}

function vars(css) {
  const out = {};
  for (const m of css.matchAll(/--([a-z0-9-]+):([^;]+)/g)) out[m[1]] = m[2].trim();
  return out;
}

test("tokens claros e escuros declaram os mesmos nomes", () => {
  const a = new Set(Object.keys(vars(tokensClaro)));
  const b = new Set(Object.keys(vars(tokensEscuro)));
  for (const nome of a) assert.ok(b.has(nome), `falta no escuro: --${nome}`);
  for (const nome of b) assert.ok(a.has(nome), `falta no claro: --${nome}`);
});

test("texto do tema claro passa AA", () => {
  const pares = [
    ["texto na duna", "#2c2456", "#f1ddb8"],
    ["texto no cartão", "#2c2456", "#f7ecd8"],
    ["texto no campo", "#2c2456", "#fbf6ec"],
    ["mudo na duna", "#695d74", "#f1ddb8"],
    ["mudo no cartão", "#695d74", "#f7ecd8"],
    ["link na duna", "#a64322", "#f1ddb8"],
    ["link no cartão", "#a64322", "#f7ecd8"],
    ["link no aviso", "#a64322", "#f6e4d0"],
    ["texto do botão índigo", "#f1ddb8", "#2c2456"],
    ["texto do botão no hover", "#f1ddb8", "#1f1844"],
    ["branco no selo terracota", "#ffffff", "#a64322"],
    ["erro no cartão", "#9a3412", "#f7ecd8"],
  ];
  for (const [nome, fg, bg] of pares) {
    const r = contraste(fg, bg);
    assert.ok(r >= 4.5, `${nome}: ${r.toFixed(2)} < 4.5`);
  }
});

test("texto do tema escuro passa AA e branco não vai no coral", () => {
  const pares = [
    ["texto no marsh", "#eef6f0", "#04181b"],
    ["texto no cartão", "#eef6f0", "#102326"],
    ["texto no campo", "#eef6f0", "#0c2226"],
    ["mudo no marsh", "#7e8b8a", "#04181b"],
    ["mudo no cartão", "#7e8b8a", "#102326"],
    ["mudo no campo", "#7e8b8a", "#0c2226"],
    ["coral no marsh", "#ff563b", "#04181b"],
    ["coral no cartão", "#ff563b", "#102326"],
    ["coral no campo", "#ff563b", "#0c2226"],
    ["texto no botão coral", "#04181b", "#ff563b"],
    ["texto no hover do coral", "#04181b", "#ff7a64"],
    ["link hover no marsh", "#ff8f7a", "#04181b"],
  ];
  for (const [nome, fg, bg] of pares) {
    const r = contraste(fg, bg);
    assert.ok(r >= 4.5, `${nome}: ${r.toFixed(2)} < 4.5`);
  }
  assert.ok(contraste("#ffffff", "#ff563b") < 4.5, "branco no coral não pode voltar a passar por engano");
});

test("a folha publicada usa a paleta central", () => {
  const css = pageStyles();
  const claro = vars(tokensClaro);
  const escuro = vars(tokensEscuro);
  assert.equal(claro.bg, "#f1ddb8");
  assert.equal(claro["foot-bg"], "#f1ddb8");
  assert.equal(claro["foot-ink"], "#2c2456");
  assert.equal(escuro.bg, "#04181b");
  assert.equal(escuro["foot-bg"], "#04181b");
  assert.equal(escuro["foot-ink"], "#eef6f0");
  assert.equal(claro.band, "#04181b");
  assert.equal(escuro.band, "#04181b");
  assert.match(css, /--bg:#f1ddb8/);
  assert.match(css, /--bg:#04181b/);
  assert.match(css, /--foot-bg:#f1ddb8/);
  assert.match(css, /--foot-bg:#04181b/);
  assert.match(css, /\.site-footer\{[^}]*var\(--foot-bg\)/);
});
