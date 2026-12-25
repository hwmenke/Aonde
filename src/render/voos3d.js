// Globo de rotas (home) e arco origem→destino (/voos/:rota).
// HTML no renderer; arquivos em public/voos3d/ servidos com hash (src/server.js).
// Three.js r170 vendored — mesma abordagem do relevo do Rio (CSP 'self', sem CDN).

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { escapeHtml } from "./texto.js";
import { ROTAS_EVERGREEN, hrefRota, slugDaRota } from "./rotasEvergreen.js";
import { cidadeDoIata } from "./aeroportos.js";

const DIR = path.join(process.cwd(), "public", "voos3d");

let cache = null;

function tipoDe(ext) {
  if (ext === ".js") return "application/javascript; charset=utf-8";
  if (ext === ".md") return "text/markdown; charset=utf-8";
  return "application/octet-stream";
}

function publicar(nome) {
  const buf = readFileSync(path.join(DIR, nome));
  const hash = createHash("sha256").update(buf).digest("hex").slice(0, 12);
  const ext = nome.slice(nome.lastIndexOf("."));
  const base = nome.slice(0, -ext.length);
  return {
    buf,
    url: `/voos3d/${base}.${hash}${ext}`,
    tipo: tipoDe(ext),
    comprimir: ext === ".js",
  };
}

/** Rotas do catalogo evergreen com href e rotulos — so o que existe de verdade. */
export function rotasParaGlobo() {
  return ROTAS_EVERGREEN.map((r) => {
    const href = hrefRota(r.origem, r.destino);
    return {
      o: r.origem,
      d: r.destino,
      href,
      slug: slugDaRota(r.origem, r.destino),
      de: cidadeDoIata(r.origem) || r.origem,
      para: cidadeDoIata(r.destino) || r.destino,
    };
  }).filter((r) => r.href);
}

export function manifestoVoos3d() {
  if (cache) return cache;
  const nomes = ["voos3d.js", "three-r170.module.min.js"];
  const porNome = new Map();
  const arquivos = new Map();
  for (const nome of nomes) {
    const info = publicar(nome);
    porNome.set(nome, info);
    arquivos.set(info.url, info);
  }
  const url = (nome) => porNome.get(nome).url;
  const rotas = rotasParaGlobo();
  const corpo = Buffer.from(JSON.stringify({ rotas }));
  const hash = createHash("sha256").update(corpo).digest("hex").slice(0, 12);
  const jsonUrl = `/voos3d/rotas.${hash}.json`;
  arquivos.set(jsonUrl, {
    buf: corpo,
    url: jsonUrl,
    tipo: "application/json; charset=utf-8",
    comprimir: true,
  });
  cache = {
    jsonUrl,
    moduloUrl: url("voos3d.js"),
    threeUrl: url("three-r170.module.min.js"),
    rotas,
    arquivos,
  };
  return cache;
}

/** Fallback 2D decorativo (sem WebGL / reduced-motion) — SVG estatico. */
function fallbackSvgGlobo() {
  const arcs = [
    "M70 118 C110 70, 170 55, 210 78",
    "M78 125 C130 95, 190 100, 228 140",
    "M72 130 C100 160, 140 175, 175 168",
    "M80 122 C145 40, 220 30, 255 70",
  ];
  const paths = arcs
    .map(
      (d, i) =>
        `<path d="${d}" fill="none" stroke="rgba(163,230,53,${0.35 + i * 0.08})" stroke-width="1.2" stroke-linecap="round"/>`
    )
    .join("");
  return (
    `<svg class="voos3d-fallback" viewBox="0 0 320 220" width="320" height="220" aria-hidden="true" focusable="false">` +
    `<circle cx="150" cy="115" r="78" fill="none" stroke="rgba(132,204,22,.28)" stroke-width="1"/>` +
    `<circle cx="150" cy="115" r="58" fill="none" stroke="rgba(132,204,22,.16)" stroke-width="1"/>` +
    `<ellipse cx="150" cy="115" rx="78" ry="28" fill="none" stroke="rgba(132,204,22,.18)" stroke-width="1"/>` +
    `<circle cx="118" cy="128" r="3.2" fill="#a3e635"/>` +
    `<circle cx="128" cy="118" r="2.4" fill="#84cc16"/>` +
    `<circle cx="210" cy="78" r="2.2" fill="#a3e635"/>` +
    `<circle cx="228" cy="140" r="2" fill="#84cc16"/>` +
    `<circle cx="175" cy="168" r="2" fill="#84cc16"/>` +
    `<circle cx="255" cy="70" r="2" fill="#a3e635"/>` +
    paths +
    `</svg>`
  );
}

function fallbackSvgArco(origem, destino) {
  const o = escapeHtml(origem);
  const d = escapeHtml(destino);
  return (
    `<svg class="voos3d-fallback voos3d-fallback--arco" viewBox="0 0 360 90" width="360" height="90" aria-hidden="true" focusable="false">` +
    `<path d="M40 70 C120 10, 240 10, 320 70" fill="none" stroke="rgba(132,204,22,.55)" stroke-width="1.6" stroke-linecap="round"/>` +
    `<circle cx="40" cy="70" r="4" fill="#a3e635"/>` +
    `<circle cx="320" cy="70" r="4" fill="#84cc16"/>` +
    `<text x="40" y="88" text-anchor="middle" fill="currentColor" font-size="11" font-family="system-ui,sans-serif">${o}</text>` +
    `<text x="320" y="88" text-anchor="middle" fill="currentColor" font-size="11" font-family="system-ui,sans-serif">${d}</text>` +
    `</svg>`
  );
}

/**
 * Bloco do globo no hero da home. Decorativo: canvas aria-hidden; rotas
 * clicaveis tambem listadas no HTML (lista so-leitor + grade evergreen).
 */
export function heroGloboHtml({ pagina = "/" } = {}) {
  const man = manifestoVoos3d();
  const lista = man.rotas
    .map(
      (r) =>
        `<li><a href="${escapeHtml(r.href)}?pagina=${encodeURIComponent(pagina)}">${escapeHtml(r.de)} → ${escapeHtml(r.para)}</a></li>`
    )
    .join("");
  return (
    `<div class="hero-globo voos3d" data-voos3d data-modo="globo" data-pagina="${escapeHtml(pagina)}" ` +
    `data-modulo="${escapeHtml(man.moduloUrl)}" data-three="${escapeHtml(man.threeUrl)}" data-dados="${escapeHtml(man.jsonUrl)}">` +
    `<div class="voos3d-palco">` +
    fallbackSvgGlobo() +
    `<canvas class="voos3d-tela" hidden aria-hidden="true"></canvas>` +
    `</div>` +
    `<p class="voos3d-nota so-leitor">Visual decorativo das rotas do catálogo. As mesmas rotas estão listadas abaixo e em /voos.</p>` +
    `<ul class="voos3d-lista so-leitor">${lista}</ul>` +
    `</div>`
  );
}

/** Arco origem→destino no cabeçalho de /voos/:rota. */
export function rotaArcoHtml(origem, destino, { pagina = "" } = {}) {
  const o = String(origem || "").toUpperCase();
  const d = String(destino || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(o) || !/^[A-Z]{3}$/.test(d)) return "";
  const man = manifestoVoos3d();
  const pathPagina = pagina || hrefRota(o, d);
  return (
    `<div class="rota-arco voos3d" data-voos3d data-modo="arco" data-origem="${escapeHtml(o)}" data-destino="${escapeHtml(d)}" ` +
    `data-pagina="${escapeHtml(pathPagina)}" ` +
    `data-modulo="${escapeHtml(man.moduloUrl)}" data-three="${escapeHtml(man.threeUrl)}" data-dados="${escapeHtml(man.jsonUrl)}">` +
    `<div class="voos3d-palco voos3d-palco--arco">` +
    fallbackSvgArco(o, d) +
    `<canvas class="voos3d-tela" hidden aria-hidden="true"></canvas>` +
    `</div>` +
    `</div>`
  );
}

/** Lazy-load depois da primeira pintura, quando o bloco chega perto da tela. */
export function voos3dBootScript() {
  return (
    `(function(){` +
    `var nos=document.querySelectorAll("[data-voos3d]");` +
    `if(!nos.length)return;` +
    `function carregar(el){` +
    `if(el.getAttribute("data-voos3d-ok"))return;` +
    `el.setAttribute("data-voos3d-ok","1");` +
    `var u=el.getAttribute("data-modulo");` +
    `if(!u)return;` +
    `import(u).then(function(m){return m.montar(el);}).catch(function(){el.classList.add("voos3d--plano");});` +
    `}` +
    `if(!("IntersectionObserver" in window)){` +
    `for(var i=0;i<nos.length;i++)carregar(nos[i]);` +
    `return;` +
    `}` +
    `var visto=new IntersectionObserver(function(ents){` +
    `for(var i=0;i<ents.length;i++){` +
    `if(!ents[i].isIntersecting)continue;` +
    `carregar(ents[i].target);` +
    `visto.unobserve(ents[i].target);` +
    `}` +
    `},{rootMargin:"180px"});` +
    `for(var j=0;j<nos.length;j++)visto.observe(nos[j]);` +
    `})();`
  );
}
