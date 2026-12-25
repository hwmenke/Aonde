// Globo de rotas (home) e banner de arco (/voos/:rota).
// HTML no renderer; arquivos em public/voos3d/ com hash (src/server.js).
// Three.js r170 vendored — CSP 'self', sem CDN.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { escapeHtml } from "./texto.js";
import { ROTAS_EVERGREEN, hrefRota, slugDaRota } from "./rotasEvergreen.js";
import { cidadeDoIata } from "./aeroportos.js";
import { distanciaKm } from "./voos3dCoords.js";

const DIR = path.join(process.cwd(), "public", "voos3d");

let cache = null;

function tipoDe(ext) {
  if (ext === ".js") return "application/javascript; charset=utf-8";
  if (ext === ".json") return "application/json; charset=utf-8";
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
    comprimir: ext === ".js" || ext === ".json",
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
  const nomes = ["voos3d.js", "three-r170.module.min.js", "land-dots.json"];
  const porNome = new Map();
  const arquivos = new Map();
  for (const nome of nomes) {
    const info = publicar(nome);
    porNome.set(nome, info);
    arquivos.set(info.url, info);
  }
  const url = (nome) => porNome.get(nome).url;
  const rotas = rotasParaGlobo();
  const corpo = Buffer.from(JSON.stringify({ rotas, land: url("land-dots.json") }));
  const hash = createHash("sha256").update(corpo).digest("hex").slice(0, 12);
  const jsonUrl = `/voos3d/rotas.${hash}.json`;
  arquivos.set(jsonUrl, {
    buf: corpo,
    url: jsonUrl,
    tipo: tipoDe(".json"),
    comprimir: true,
  });
  cache = {
    jsonUrl,
    moduloUrl: url("voos3d.js"),
    threeUrl: url("three-r170.module.min.js"),
    landUrl: url("land-dots.json"),
    rotas,
    arquivos,
  };
  return cache;
}

function fallbackSvgGlobo() {
  // Silhueta das Américas (SA reconhecível) + arcos + avião (estático / reduced-motion).
  return (
    `<svg class="voos3d-fallback" viewBox="0 0 360 280" width="360" height="280" aria-hidden="true" focusable="false">` +
    `<defs><radialGradient id="voos3d-atm" cx="50%" cy="45%" r="55%">` +
    `<stop offset="70%" stop-color="rgba(132,204,22,0)"/><stop offset="100%" stop-color="rgba(163,230,53,.22)"/>` +
    `</radialGradient></defs>` +
    `<circle cx="175" cy="145" r="108" fill="url(#voos3d-atm)"/>` +
    `<circle cx="175" cy="145" r="96" fill="#071208" fill-opacity=".55" stroke="rgba(132,204,22,.35)" stroke-width="1.4"/>` +
    `<path d="M108 78 C98 108 100 138 112 168 C122 196 138 216 156 226 C168 218 164 194 156 172 C172 204 166 232 148 242 C132 236 112 206 104 172 C92 138 96 104 108 78Z" fill="rgba(163,230,53,.82)" stroke="#ecfccb" stroke-width="1.6"/>` +
    `<path d="M122 52 C108 70 112 96 128 108 C146 96 152 70 140 54 C134 48 126 48 122 52Z" fill="rgba(190,242,100,.78)" stroke="#ecfccb" stroke-width="1.2"/>` +
    `<path d="M232 78 C248 72 268 84 262 100 C250 108 236 96 232 78Z" fill="rgba(163,230,53,.62)" stroke="#ecfccb" stroke-width="1.1"/>` +
    `<path d="M125 155 C165 90, 220 70, 255 95" fill="none" stroke="rgba(163,230,53,.4)" stroke-width="7" stroke-linecap="round"/>` +
    `<path d="M125 155 C165 90, 220 70, 255 95" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>` +
    `<path d="M125 155 C165 90, 220 70, 255 95" fill="none" stroke="#a3e635" stroke-width="1.6" stroke-linecap="round"/>` +
    `<path d="M128 160 C180 120, 230 140, 248 175" fill="none" stroke="#a3e635" stroke-width="1.8" stroke-linecap="round" opacity=".55"/>` +
    `<circle cx="125" cy="155" r="6" fill="#a3e635" stroke="#fff" stroke-width="1.5"/>` +
    `<circle cx="255" cy="95" r="5" fill="#fff" stroke="#a3e635" stroke-width="1.4"/>` +
    `<g transform="translate(188 108) rotate(-28)">` +
    `<polygon points="14,0 -8,5 -6,1.5 -16,1.5 -18,6 -20,6 -18,0 -20,-6 -18,-6 -16,-1.5 -6,-1.5 -8,-5" fill="#f7ffe8" stroke="#84cc16" stroke-width="1.2" stroke-linejoin="round"/>` +
    `</g>` +
    `</svg>`
  );
}

function fallbackSvgArco(origem, destino, km) {
  const o = escapeHtml(origem);
  const d = escapeHtml(destino);
  const dist = km != null ? `${km.toLocaleString("pt-BR")} km` : "";
  return (
    `<svg class="voos3d-fallback voos3d-fallback--arco" viewBox="0 0 720 160" width="720" height="160" aria-hidden="true" focusable="false">` +
    `<path d="M80 110 C220 20, 500 20, 640 110" fill="none" stroke="rgba(132,204,22,.28)" stroke-width="14" stroke-linecap="round"/>` +
    `<path d="M80 110 C220 20, 500 20, 640 110" fill="none" stroke="rgba(163,230,53,.55)" stroke-width="7" stroke-linecap="round"/>` +
    `<path d="M80 110 C220 20, 500 20, 640 110" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>` +
    `<path d="M80 110 C220 20, 500 20, 640 110" fill="none" stroke="#a3e635" stroke-width="1.8" stroke-linecap="round"/>` +
    `<circle cx="80" cy="110" r="9" fill="#a3e635" stroke="#fff" stroke-width="2"/>` +
    `<circle cx="640" cy="110" r="9" fill="#fff" stroke="#a3e635" stroke-width="2"/>` +
    `<g transform="translate(250 58) rotate(-18)">` +
    `<polygon points="18,0 -10,7 -8,2 -22,2 -24,8 -27,8 -24,0 -27,-8 -24,-8 -22,-2 -8,-2 -10,-7" fill="#f7ffe8" stroke="#84cc16" stroke-width="1.6" stroke-linejoin="round"/>` +
    `</g>` +
    `<text x="80" y="140" text-anchor="middle" fill="currentColor" font-size="14" font-weight="700" font-family="system-ui,sans-serif">${o}</text>` +
    `<text x="640" y="140" text-anchor="middle" fill="currentColor" font-size="14" font-weight="700" font-family="system-ui,sans-serif">${d}</text>` +
    (dist
      ? `<text x="360" y="48" text-anchor="middle" fill="currentColor" font-size="13" font-family="system-ui,sans-serif" opacity=".7">${escapeHtml(dist)}</text>`
      : "") +
    `</svg>`
  );
}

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

/** Banner full-width origem→destino no cabeçalho de /voos/:rota. */
export function rotaArcoHtml(origem, destino, { pagina = "" } = {}) {
  const o = String(origem || "").toUpperCase();
  const d = String(destino || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(o) || !/^[A-Z]{3}$/.test(d)) return "";
  const man = manifestoVoos3d();
  const pathPagina = pagina || hrefRota(o, d);
  const km = distanciaKm(o, d);
  const kmTxt = km != null ? `${km.toLocaleString("pt-BR")} km` : "";
  return (
    `<div class="rota-banner voos3d" data-voos3d data-modo="arco" data-origem="${escapeHtml(o)}" data-destino="${escapeHtml(d)}" ` +
    `data-pagina="${escapeHtml(pathPagina)}" ` +
    `data-modulo="${escapeHtml(man.moduloUrl)}" data-three="${escapeHtml(man.threeUrl)}" data-dados="${escapeHtml(man.jsonUrl)}">` +
    `<div class="voos3d-palco voos3d-palco--arco">` +
    fallbackSvgArco(o, d, km) +
    `<canvas class="voos3d-tela" hidden aria-hidden="true"></canvas>` +
    `<div class="rota-banner-ui" aria-hidden="true">` +
    `<span class="rota-banner-iata rota-banner-iata--o">${escapeHtml(o)}</span>` +
    (kmTxt ? `<span class="rota-banner-dist">${escapeHtml(kmTxt)}</span>` : "") +
    `<span class="rota-banner-iata rota-banner-iata--d">${escapeHtml(d)}</span>` +
    `</div>` +
    `</div>` +
    `<p class="so-leitor">Distância aproximada entre ${escapeHtml(o)} e ${escapeHtml(d)}${kmTxt ? `: ${escapeHtml(kmTxt)}` : ""}.</p>` +
    `</div>`
  );
}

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
