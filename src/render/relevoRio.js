// Seção "Rio em relevo" do guia do Rio. O HTML sai no renderer; os arquivos
// em public/relevo/ são servidos com hash no nome (ver src/server.js).

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { escapeHtml } from "./texto.js";

const DIR = path.join(process.cwd(), "public", "relevo");

let cache = null;

function tipoDe(ext) {
  if (ext === ".js") return "application/javascript; charset=utf-8";
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".webp") return "image/webp";
  if (ext === ".png") return "image/png";
  return "application/octet-stream";
}

function publicar(nome) {
  const buf = readFileSync(path.join(DIR, nome));
  const hash = createHash("sha256").update(buf).digest("hex").slice(0, 12);
  const ext = nome.slice(nome.lastIndexOf("."));
  const base = nome.slice(0, -ext.length);
  return {
    buf,
    url: `/relevo/${base}.${hash}${ext}`,
    tipo: tipoDe(ext),
    comprimir: ext === ".js" || ext === ".json",
  };
}

export function manifestoRelevo() {
  if (cache) return cache;
  const cru = JSON.parse(readFileSync(path.join(DIR, "rio.json"), "utf8"));
  const nomes = new Set(["relevo.js", "three-r170.module.min.js", cru.dem, cru.poster, cru.posterMovel]);
  for (const camada of cru.camadas) {
    for (const chave of ["arquivo", "arquivoMovel", "arquivoEscuro", "arquivoMovelEscuro"]) {
      if (camada[chave]) nomes.add(camada[chave]);
    }
  }
  const porNome = new Map();
  const arquivos = new Map();
  for (const nome of nomes) {
    const info = publicar(nome);
    porNome.set(nome, info);
    arquivos.set(info.url, info);
  }
  const url = (nome) => (nome && porNome.has(nome) ? porNome.get(nome).url : "");
  const publico = {
    centro: cru.centro,
    halfKm: cru.halfKm,
    dem: url(cru.dem),
    camadas: cru.camadas.map((camada) => ({
      ano: camada.ano,
      rotulo: camada.rotulo,
      arquivo: url(camada.arquivo),
      arquivoMovel: url(camada.arquivoMovel),
      arquivoEscuro: url(camada.arquivoEscuro || ""),
      arquivoMovelEscuro: url(camada.arquivoMovelEscuro || ""),
    })),
    marcadores: cru.marcadores.map(({ fonte, ...marcador }) => marcador),
  };
  const corpo = Buffer.from(JSON.stringify(publico));
  const hash = createHash("sha256").update(corpo).digest("hex").slice(0, 12);
  const jsonUrl = `/relevo/rio.${hash}.json`;
  arquivos.set(jsonUrl, { buf: corpo, url: jsonUrl, tipo: tipoDe(".json"), comprimir: true });
  cache = {
    jsonUrl,
    moduloUrl: url("relevo.js"),
    threeUrl: url("three-r170.module.min.js"),
    poster: url(cru.poster),
    posterMovel: url(cru.posterMovel),
    marcadores: cru.marcadores,
    camadas: cru.camadas,
    arquivos,
  };
  return cache;
}

export function secaoRelevoRioHtml() {
  const man = manifestoRelevo();
  const planos = man.camadas
    .map(
      (camada) =>
        `<img data-ano="${camada.ano}" alt="${escapeHtml(`Mapa do Rio em ${camada.rotulo}`)}" width="1024" height="1024">`
    )
    .join("");
  const pinos = man.marcadores
    .map(
      (marcador, i) =>
        `<button type="button" class="relevo-pino" data-i="${i}" hidden>` +
        `<span aria-hidden="true">${marcador.n}</span>` +
        `<span class="relevo-sr">${escapeHtml(marcador.nome)}</span></button>`
    )
    .join("");
  const lista = man.marcadores
    .map(
      (marcador) =>
        `<li><a href="#dia-${marcador.diaDoRoteiro}">${marcador.n}. ${escapeHtml(marcador.nome)} — ver no dia ${marcador.diaDoRoteiro}</a></li>`
    )
    .join("");
  return (
    `<section class="wrap section relevo" id="relevo" data-relevo data-modulo="${escapeHtml(man.moduloUrl)}" data-three="${escapeHtml(man.threeUrl)}" data-dados="${escapeHtml(man.jsonUrl)}">` +
    `<h2 class="guia-h2">Rio em relevo: de 1867 a hoje</h2>` +
    `<p class="relevo-sub">Veja como a cidade mudou sobre o relevo real do Rio.</p>` +
    `<div class="relevo-palco">` +
    `<picture class="relevo-poster">` +
    `<source media="(max-width: 720px)" srcset="${escapeHtml(man.posterMovel)}" type="image/webp">` +
    `<img src="${escapeHtml(man.poster)}" alt="Bloco de papel com o relevo do Rio de Janeiro, visto de frente. Os mapas de cada ano aparecem quando esta seção entra na tela." width="1200" height="900" loading="lazy" decoding="async">` +
    `</picture>` +
    `<div class="relevo-planos" hidden>${planos}</div>` +
    `<canvas class="relevo-tela" hidden role="img" aria-label="Relevo do Rio de Janeiro com o mapa histórico do ano escolhido. Arraste para girar depois de tocar em Explorar em 3D."></canvas>` +
    pinos +
    `<div class="relevo-card" hidden role="dialog" aria-labelledby="relevo-card-nome">` +
    `<p class="relevo-card-n" data-card-n></p>` +
    `<p class="relevo-card-nome" id="relevo-card-nome" data-card-nome></p>` +
    `<p class="relevo-card-texto" data-card-texto></p>` +
    `<a class="relevo-card-dia" data-card-dia href="#dia-1">Ver no dia 1</a>` +
    `<button type="button" class="btn btn-ghost" data-relevo-fechar>Fechar</button>` +
    `</div>` +
    `</div>` +
    `<div class="relevo-controles">` +
    `<label class="relevo-ano" for="relevo-ano">Ano do mapa <strong data-relevo-rotulo>1867</strong></label>` +
    `<input id="relevo-ano" data-relevo-ano type="range" min="1867" max="2026" step="1" value="1867" aria-valuemin="1867" aria-valuemax="2026" aria-valuenow="1867" aria-valuetext="1867">` +
    `<div class="relevo-marcas" aria-hidden="true"><span style="left:0%">1867</span><span style="left:20.75%">1900</span><span style="left:46.54%">1941</span><span style="left:100%">hoje</span></div>` +
    `<div class="relevo-botoes">` +
    `<button type="button" class="btn btn-green" data-relevo-voar>Voar pela história</button>` +
    `<button type="button" class="btn btn-ghost" data-relevo-explorar aria-pressed="false">Explorar em 3D</button>` +
    `</div>` +
    `<p class="relevo-nota" data-relevo-nota hidden></p>` +
    `</div>` +
    `<ul class="relevo-lista">${lista}</ul>` +
    `<p class="relevo-credito">Mapas: Library of Congress · Relevo: SRTM/USGS · Inspirado no Paper Terrain (MIT)</p>` +
    `</section>`
  );
}

export function roteiroRelevoBoot() {
  const man = manifestoRelevo();
  return (
    `(function(){` +
    `var secao=document.querySelector("[data-relevo]");` +
    `if(!secao)return;` +
    `var visto=new IntersectionObserver(function(entradas){` +
    `for(var i=0;i<entradas.length;i++){` +
    `if(!entradas[i].isIntersecting)continue;` +
    `visto.disconnect();` +
    `import(${JSON.stringify(man.moduloUrl)}).then(function(mod){return mod.montar(secao);}).catch(function(){secao.classList.add("relevo--plano");});` +
    `break;}` +
    `},{rootMargin:"200px"});` +
    `visto.observe(secao);` +
    `})();`
  );
}
