// ---------------------------------------------------------------------------
// REVISTA + OFERTAS: pecas de tela do funil (destaque do hero, corpo do cartao
// de oferta, rotas para pesquisar, barra fixa) e a camada de estilo editorial.
//
// Fica fora de htmlRenderer.js/estilos.js porque os dois arquivos sao tocados
// por quase todo PR aberto. A folha daqui entra DEPOIS da base e usa so tokens
// de cor; onde o token ainda nao existe na base (--band, --accent-ink), vai um
// valor de reserva igual ao atual, para herdar a paleta quando ela mudar.
//
// Regra de honestidade: nada aqui cria preco, prazo ou urgencia. O que aparece
// vem da oferta (preco, media, datas, cia, publicacao) ou do catalogo de guias.
// ---------------------------------------------------------------------------

import { GUIDE_LIST } from "./aondeContent.js";
import { aeroportoConhecido, cidadeDoIata } from "./aeroportos.js";
import { escapeHtml } from "./texto.js";
import { diaProduto, periodoDaOferta } from "../offerDeparture.js";
import { datasSugeridas } from "../flights/consulta.js";
import { hrefRota, rotaPorSlug, slugDaRota } from "./rotasEvergreen.js";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const ISO_DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Acima disto o preco publicado ganha o aviso de que pode ter mudado. */
const PRECO_ANTIGO_DIAS = 14;

/** "2027-01-10" -> "10 jan 2027" (ou "10 jan" com `comAno` falso). */
function dataCurta(iso, comAno = true) {
  const m = ISO_DIA.exec(String(iso || ""));
  if (!m) return "";
  return `${Number(m[3])} ${MESES[Number(m[2]) - 1]}${comAno ? ` ${m[1]}` : ""}`;
}

function diasEntre(deIso, ateIso) {
  const de = Date.parse(`${deIso}T12:00:00Z`);
  const ate = Date.parse(`${ateIso}T12:00:00Z`);
  return Number.isNaN(de) || Number.isNaN(ate) ? null : Math.round((ate - de) / 86400000);
}

function diaDaPublicacao(vm) {
  if (!vm || !vm.publicadoEm) return "";
  const d = new Date(vm.publicadoEm);
  return Number.isNaN(d.getTime()) ? "" : diaProduto(d);
}

/** "25 jul 2026", a data real em que o achado entrou no ar, ou "". */
export function publicadoEmTexto(vm) {
  return dataCurta(diaDaPublicacao(vm));
}

/** True quando o preco (fonte ou publicacao) tem mais de duas semanas no dia `hoje`. */
export function precoAntigo(vm, hoje) {
  if (!ISO_DIA.test(String(hoje || ""))) return false;
  const visto = ISO_DIA.test(String((vm && vm.fontePrecoEm) || "")) ? vm.fontePrecoEm : diaDaPublicacao(vm);
  const idade = visto ? diasEntre(visto, hoje) : null;
  return idade !== null && idade > PRECO_ANTIGO_DIAS;
}

/**
 * Anexa ?pagina= (ou &pagina=) a um href de /saida/* para a metrica norte
 * (affiliate_clicks.jsonl). Path sozinho, sem query; invalido = href intacto.
 */
export function comPagina(href, pagina) {
  const base = String(href || "");
  if (!base.startsWith("/saida/")) return base;
  const path = String(pagina || "");
  if (!/^\/[A-Za-z0-9/_-]{0,80}$/.test(path)) return base;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}pagina=${encodeURIComponent(path)}`;
}

/**
 * Busca do parceiro ja nas datas do achado, para oferta sem link proprio.
 * Passa por /saida/voo, que registra o clique e aplica o marker de afiliado.
 * Sem ida e volta legiveis nos dados, devolve "" (nao chuta data).
 * `pagina` opcional alimenta affiliate_clicks.jsonl (?pagina=).
 */
export function buscaNoParceiroHref(vm, hoje, pagina = "") {
  if (!vm || !vm.origem || !vm.destino || !ISO_DIA.test(String(hoje || ""))) return "";
  const periodo = periodoDaOferta(vm, hoje);
  if (!periodo || periodo.ida < hoje) return "";
  // /saida/voo recusa origem que o site nao conhece; sem link morto aqui.
  if (!aeroportoConhecido(vm.origem) || vm.origem === vm.destino) return "";
  return saidaVoo(vm.origem, vm.destino, periodo, pagina);
}

function saidaVoo(origem, destino, { ida, volta }, pagina = "") {
  const params = { origem, destino, ida, volta };
  if (typeof pagina === "string" && /^\/[A-Za-z0-9/_-]{0,80}$/.test(pagina)) params.pagina = pagina;
  return `/saida/voo?${new URLSearchParams(params)}`;
}

const ICONES = {
  data: '<path d="M5 4.5h14v15H5zM5 9h14M9 2.5v4M15 2.5v4"/>',
  voo: '<path d="M3 13.5l18-7-6.5 14-3-6.5z"/>',
  parada: '<path d="M4 12h16M14.5 6.5L20 12l-5.5 5.5"/>',
};

function fato(icone, texto) {
  return (
    `<span class="fato"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONES[icone]}</svg>` +
    `${escapeHtml(texto)}</span>`
  );
}

/** Datas, companhia e paradas: so o que a oferta traz. */
function fatosHtml(vm) {
  const fatos = [
    vm.datas ? fato("data", vm.datas) : "",
    vm.cia ? fato("voo", vm.cia) : "",
    vm.paradas ? fato("parada", vm.paradas) : "",
  ].join("");
  return fatos ? `<span class="fatos">${fatos}</span>` : "";
}

function origemPorExtenso(vm) {
  return cidadeDoIata(vm.origem) || vm.origem || "";
}

/**
 * Corpo do cartao de oferta (home e feed), sempre na mesma ordem de leitura:
 * de onde sai, para onde vai, quando e com quem, quanto custa, de quando e o
 * preco, e o que acontece no clique.
 */
export function corpoDoCartaoHtml(vm, { hoje = "", erroNota = "", fonteLinha = "", cta = "" } = {}) {
  const destino = vm.cidade || vm.destino || "Destino";
  const cidadeOrigem = cidadeDoIata(vm.origem);
  const rota = vm.origem
    ? `saindo de ${escapeHtml(cidadeOrigem || vm.origem)}${cidadeOrigem ? ` (${escapeHtml(vm.origem)})` : ""}`
    : escapeHtml(vm.tipo || "");
  const publicado = publicadoEmTexto(vm);
  const quando = fonteLinha
    ? `<span class="of-fonte">${escapeHtml(fonteLinha)}</span>`
    : publicado
      ? `<span class="of-data">Preço publicado em ${escapeHtml(publicado)}${precoAntigo(vm, hoje) ? "; pode ter mudado" : ""}</span>`
      : "";
  return (
    `<div class="of-body">` +
    (rota ? `<span class="of-rota">${rota}</span>` : "") +
    `<h3 class="of-cidade">${escapeHtml(destino)}</h3>` +
    fatosHtml(vm) +
    `<div class="of-preco-row">` +
    (vm.preco ? `<span class="of-preco">${escapeHtml(vm.preco)}</span>` : "") +
    (vm.preco ? `<span class="of-iv">ida e volta</span>` : "") +
    (vm.media ? `<span class="of-de"><span class="so-leitor">média de </span><s>${escapeHtml(vm.media)}</s></span>` : "") +
    `</div>` +
    (vm.economia ? `<span class="of-economia">${escapeHtml(vm.economia)} abaixo da média da rota</span>` : "") +
    quando +
    erroNota +
    cta +
    `</div>`
  );
}

/** Achado em destaque ao lado do titulo da home (so em tela larga, ver CSS). */
export function destaqueDoHeroHtml(vm, { hoje = "", fonteLinha = "" } = {}) {
  if (!vm || !vm.id || !vm.preco) return "";
  const publicado = publicadoEmTexto(vm);
  const quando = fonteLinha || (publicado ? `Preço publicado em ${publicado}` : "");
  return (
    `<a class="hero-oferta" href="/ofertas/${encodeURIComponent(vm.id)}">` +
    `<span class="hero-oferta-k">Achado no ar${vm.badge ? ` <b>${escapeHtml(vm.badge)}</b>` : ""}</span>` +
    `<span class="hero-oferta-rota">${escapeHtml(origemPorExtenso(vm))} <i aria-hidden="true">→</i><span class="so-leitor">para</span> ${escapeHtml(vm.cidade || vm.destino)}</span>` +
    fatosHtml(vm) +
    `<span class="hero-oferta-preco"><strong>${escapeHtml(vm.preco)}</strong> ida e volta` +
    (vm.media ? ` <s>${escapeHtml(vm.media)}</s>` : "") +
    `</span>` +
    (quando ? `<span class="hero-oferta-quando">${escapeHtml(quando)}${precoAntigo(vm, hoje) ? "; pode ter mudado" : ""}</span>` : "") +
    `<span class="hero-oferta-cta">Ver esta oferta →</span>` +
    `</a>`
  );
}

/** Destinos com roteiro publicado e aeroporto conhecido, sem repetir aeroporto. */
function destinosComRoteiro() {
  const vistos = new Map();
  for (const g of GUIDE_LIST) {
    const m = /\(([A-Z]{3})\)/.exec((g.opt && g.opt.destName) || "");
    if (m && !vistos.has(m[1])) vistos.set(m[1], cidadeDoIata(m[1]) || g.breadcrumb);
  }
  return [...vistos].map(([iata, cidade]) => ({ iata, cidade }));
}

/**
 * Rotas para pesquisar direto no parceiro. Sem preco nenhum: e um atalho de
 * busca, e o texto diz isso. Cobre os dias em que ha poucos achados no ar.
 */
export function rotasParaPesquisarHtml({ origem = "GRU", hoje, max = 8, titulo = "Não achou a sua rota?", classe = "" } = {}) {
  const dia = diaProduto(hoje || new Date());
  const { ida, volta } = datasSugeridas(dia);
  const saida = /^[A-Z]{3}$/.test(origem) ? origem : "GRU";
  const cidade = cidadeDoIata(saida) || saida;
  const itens = destinosComRoteiro()
    .filter((d) => d.iata !== saida && d.cidade !== cidade)
    .slice(0, max)
    .map((d) => {
      const evergreen = rotaPorSlug(slugDaRota(saida, d.iata));
      const href = evergreen ? hrefRota(saida, d.iata) : saidaVoo(saida, d.iata, { ida, volta });
      const rel = evergreen ? "" : ` rel="nofollow"`;
      const ver = evergreen ? "Ver a rota →" : "Pesquisar →";
      return (
        `<li><a href="${escapeHtml(href)}"${rel}>` +
        `<span>${escapeHtml(cidade)} <i aria-hidden="true">→</i><span class="so-leitor">para</span> <strong>${escapeHtml(d.cidade)}</strong></span>` +
        `<span class="rotas-ver" aria-hidden="true">${ver}</span></a></li>`
      );
    })
    .join("");
  if (!itens) return "";
  return (
    `<div class="rotas${classe ? ` ${escapeHtml(classe)}` : ""}">` +
    `<h3 class="rotas-h">${escapeHtml(titulo)}</h3>` +
    `<p class="rotas-sub">Pesquise o preço do momento no Aviasales, nosso parceiro. A busca abre com ida em ${escapeHtml(dataCurta(ida, false))} e volta em ${escapeHtml(dataCurta(volta, false))}, e você troca as datas por lá.</p>` +
    `<ul class="rotas-lista">${itens}</ul>` +
    `</div>`
  );
}

/**
 * /resultados com voos de exemplo: a primeira coisa da lista e a saida para o
 * preco de verdade. Sem datas na busca, abre com as sugeridas e diz quais sao.
 */
export function precoRealHtml({ rota, consulta, hoje, href }) {
  if (!rota || !/^[A-Z]{3}$/.test(rota.origem || "") || !/^[A-Z]{3}$/.test(rota.destino || "")) return "";
  const pedido = consulta || {};
  const datas = pedido.ida ? { ida: pedido.ida, volta: pedido.volta } : datasSugeridas(diaProduto(hoje || new Date()));
  const de = cidadeDoIata(rota.origem) || rota.origem;
  const para = cidadeDoIata(rota.destino) || rota.destino;
  const quando = [
    `ida em ${dataCurta(datas.ida)}`,
    datas.volta ? `volta em ${dataCurta(datas.volta)}` : "",
  ].filter(Boolean).join(" e ");
  return (
    `<section class="res-real" aria-labelledby="res-real-h"><div>` +
    `<h2 id="res-real-h">Veja o preço de agora no Aviasales</h2>` +
    `<p>${escapeHtml(de)} para ${escapeHtml(para)}, ${escapeHtml(quando)}. A busca e a compra são no site do parceiro.</p></div>` +
    `<a class="btn btn-green" href="${escapeHtml(href({ ...pedido, ...datas }))}" rel="nofollow">Ver preços no Aviasales →</a>` +
    `</section>`
  );
}

/** Barra de compra no pe da tela do celular (pagina da oferta / rota). */
export function barraDaOfertaHtml({
  preco,
  datas,
  href,
  rotulo,
  atributoPreco = "",
  atributoLink = "",
  forma = ".det-buy-cta",
  ariaLabel = "Resumo da oferta",
  sub = "",
} = {}) {
  if (!href) return "";
  const linhaPreco = preco
    ? `<p${atributoPreco}><strong>${escapeHtml(preco)}</strong><span>${escapeHtml(
        [sub || "ida e volta", datas].filter(Boolean).join(" · ")
      )}</span></p>`
    : `<p><strong>${escapeHtml(sub || "Preço no parceiro")}</strong><span>${escapeHtml(
        datas || "Confira datas e tarifa no Aviasales"
      )}</span></p>`;
  const relSaida = String(href || "").startsWith("/saida/") ? ` rel="nofollow"` : "";
  return (
    `<aside class="det-barra" data-barra-fixa="${escapeHtml(forma)}" aria-label="${escapeHtml(ariaLabel)}">` +
    linhaPreco +
    `<a class="btn btn-green" href="${escapeHtml(href)}"${relSaida}${atributoLink}>${escapeHtml(rotulo)}</a>` +
    `</aside>`
  );
}

/**
 * Esconde a barra fixa enquanto o botao principal da pagina esta na tela: dois
 * botoes iguais lado a lado so atrapalham. Sem JS ou sem IntersectionObserver
 * a barra fica sempre visivel.
 */
export function barraFixaScript() {
  return (
    `(function(){if(!('IntersectionObserver' in window))return;` +
    `[].slice.call(document.querySelectorAll('[data-barra-fixa]')).forEach(function(b){` +
    `var alvo=document.querySelector(b.getAttribute('data-barra-fixa'));if(!alvo)return;` +
    // "depois": o botao ainda por vir tambem conta como visivel, entao a barra so
    // aparece quando ele ja ficou para tras.
    `var margem=b.hasAttribute('data-barra-depois')?'0px 0px 100000px 0px':'0px';` +
    `new IntersectionObserver(function(es){var esconde=es[es.length-1].isIntersecting;` +
    `b.classList.toggle('is-oculta',esconde);b.inert=esconde;},{rootMargin:margem}).observe(alvo);});})();`
  );
}

export const estilosRevista = `
  /* ==== Revista e ofertas (src/render/revista.js) ==== */
  .so-leitor{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}
  /* Manchas de cor atras do texto tiravam o ar de revista: fundo limpo. */
  .seasons3d{display:none;}
  .section{padding-top:88px;}
  .section-head h2,.section>h2,.guia-h2,.opt-head h2,.roteiros-head h2,.section-title-wide{font-size:clamp(32px,4vw,46px);line-height:1.04;letter-spacing:-.8px;text-wrap:balance;}
  .section-head{align-items:flex-end;}
  .section-head p{max-width:58ch;}
  .section-links{flex-direction:row;gap:20px;flex-wrap:wrap;}
  .section-link{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.3em;}
  .roteiros-head .eyebrow,.news-copy .eyebrow,.news-strip-copy .eyebrow,.explore-copy .eyebrow{margin:0 0 12px;font-size:13px;color:var(--band-accent,var(--lime-2));}
  .btn{border-radius:var(--pill);}
  .btn-green:hover{color:var(--on-green);}
  .btn-ghost{color:var(--text);border-color:var(--border-2);}
  .btn-ghost:hover{color:var(--text);border-color:var(--text);}
  .hero .btn-ghost,.guia-cta .btn-ghost,.res-topbar .btn-ghost{color:var(--band-text,#f7f7f5);border-color:rgba(247,247,245,.6);}
  .hero .btn-ghost{background:rgba(24,24,27,.35);}
  .hero .btn-ghost:hover,.guia-cta .btn-ghost:hover,.res-topbar .btn-ghost:hover{color:var(--band-text,#f7f7f5);border-color:var(--band-text,#f7f7f5);}
  .sc-field input,.sc-field select,.alerts-form input[type=email]{color:var(--text);background:var(--input-bg);}
  .site-nav a:hover{color:var(--text);}

  /* Cabecalho em uma linha */
  .site-nav{gap:24px;}
  .site-nav a{white-space:nowrap;}
  .site-header-in{gap:20px;}
  .site-header-right{gap:14px;}
  .site-header-right .btn{white-space:nowrap;}
  .tema-toggle{width:40px;height:40px;padding:0;justify-content:center;}
  .tema-toggle [data-tema-toggle-label]{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);}
  /* Sem telefone nem WhatsApp configurado, o canal e a Central: basta "Ajuda". */
  .site-atend[href="/ajuda"]{white-space:nowrap;}
  .site-atend[href="/ajuda"] span{display:inline;font-size:15px;font-weight:500;letter-spacing:0;text-transform:none;color:var(--muted);}
  .site-atend[href="/ajuda"] strong{display:none;}

  /* Hero */
  .hero,.hero-in{min-height:560px;}
  .hero-in{padding:64px 32px 116px;display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,360px);gap:56px;align-items:center;}
  .hero-in>:only-child{grid-column:1/-1;}
  .hero-title{font-size:clamp(44px,6vw,76px);max-width:11em;letter-spacing:-1.6px;text-wrap:balance;}
  .hero-sub{max-width:34em;font-size:18px;text-wrap:pretty;}
  .hero-ctas{margin-top:28px;gap:12px;}
  .hero-ctas .btn{padding:15px 24px;font-size:16px;}
  .hero-passo{margin-top:16px;max-width:36em;}
  .hero-passo a{color:inherit;}
  .hero-tabs{margin-top:32px;align-items:center;}
  .hero-tab{opacity:.72;}
  .hero-legenda{bottom:72px;right:max(32px,calc(50% - var(--maxw) / 2 + 32px));padding:6px 12px;font-size:12px;font-weight:500;border-radius:var(--pill);}
  .fatos{display:flex;flex-wrap:wrap;gap:4px 14px;}
  .fato{display:inline-flex;align-items:center;gap:6px;font-size:14px;line-height:1.4;color:var(--muted);}
  .fato svg{width:15px;height:15px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round;}
  /* Hero e .roteiros podem trocar --text e afins por cores de faixa escura. A ficha do
     hero e o indice de /guias tem fundo claro e precisam dos valores da pagina: lidos
     na raiz, chegam aqui sem a troca. */
  :root{--pagina-text:var(--text);--pagina-muted:var(--muted);--pagina-muted-2:var(--muted-2);--pagina-border:var(--border);--pagina-border-2:var(--border-2);--pagina-green:var(--green);--pagina-green-2:var(--green-2);--pagina-on-green:var(--on-green);--pagina-lime:var(--lime);--pagina-lime-2:var(--lime-2);--pagina-lime-hover:var(--lime-hover);--pagina-on-lime:var(--on-lime);--pagina-surface:var(--surface);--pagina-tint:var(--tint);--pagina-accent-ink:var(--accent-ink,var(--green-2));}
  .hero-oferta,.roteiros--indice{--text:var(--pagina-text);--muted:var(--pagina-muted);--muted-2:var(--pagina-muted-2);--border:var(--pagina-border);--border-2:var(--pagina-border-2);--green:var(--pagina-green);--green-2:var(--pagina-green-2);--on-green:var(--pagina-on-green);--lime:var(--pagina-lime);--lime-2:var(--pagina-lime-2);--lime-hover:var(--pagina-lime-hover);--on-lime:var(--pagina-on-lime);--surface:var(--pagina-surface);--tint:var(--pagina-tint);--accent-ink:var(--pagina-accent-ink);}
  .hero-oferta{display:flex;flex-direction:column;gap:12px;background:var(--surface);color:var(--text);border-radius:var(--r-lg);padding:24px;box-shadow:0 28px 60px -28px rgba(0,0,0,.6);transition:transform .2s;}
  .hero-oferta:hover{color:var(--text);transform:translateY(-3px);}
  .hero-oferta-k{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted-2);}
  .hero-oferta-k b{background:var(--tint);color:var(--accent-ink,var(--green-2));border-radius:var(--pill);padding:4px 10px;letter-spacing:0;text-transform:none;}
  .hero-oferta-rota{font-family:var(--serif);font-size:31px;line-height:1.05;letter-spacing:-.5px;}
  .hero-oferta-rota i{font-style:normal;color:var(--accent-ink,var(--green));}
  .hero-oferta-preco{border-top:1px solid var(--border);padding-top:14px;font-size:14px;color:var(--muted);}
  .hero-oferta-preco strong{font-size:34px;letter-spacing:-1px;line-height:1;color:var(--text);margin-right:4px;}
  .hero-oferta-quando{font-size:13px;color:var(--muted);}
  .hero-oferta-cta{background:var(--green);color:var(--on-green);border-radius:var(--pill);padding:12px 20px;text-align:center;font-weight:700;font-size:15px;}

  /* Busca da home */
  .search-card{overflow:visible;}
  .sc-titulo{margin:0;padding:24px 28px 0;font-size:30px;}
  .sc-notice{margin:8px 28px 0;padding:0;background:none;border:0;border-radius:0;color:var(--muted);max-width:92ch;}
  .sc-notice::before{content:none;}
  .sc-notice-tag{color:var(--text);}
  .sc-grid{padding:20px 28px 28px;}
  .sc-field{min-width:0;}
  .sc-field input,.sc-field select{height:49px;}
  fieldset.sc-pax legend{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);}
  [data-tema="escuro"] input[type=date]{color-scheme:dark;}
  @media (prefers-color-scheme:dark){:root:not([data-tema="claro"]) input[type=date]{color-scheme:dark;}}
  .search-perks{padding:14px 28px 0;}

  /* Cartao de oferta */
  .of-card{border-radius:var(--r-lg);}
  .of-media{height:auto;aspect-ratio:3/2;}
  .of-media .media-img{transition:transform .5s;}
  .of-card:hover .of-media .media-img{transform:scale(1.03);}
  .of-badge{top:auto;bottom:12px;}
  .of-body{padding:20px 22px 22px;gap:8px;}
  .of-rota{letter-spacing:.04em;}
  .of-cidade{font-family:var(--serif);font-weight:400;font-size:32px;line-height:1.02;letter-spacing:-.6px;}
  .of-preco-row{margin-top:auto;padding-top:14px;gap:4px 8px;}
  .of-preco{font-size:32px;line-height:1.05;letter-spacing:-1px;color:var(--text);}
  .of-de{margin-left:auto;}
  .of-economia{align-self:flex-start;background:var(--tint);color:var(--green-2);border-radius:8px;padding:5px 10px;font-size:13px;font-weight:700;}
  .of-data,.of-fonte{font-size:12.5px;line-height:1.45;color:var(--muted);}
  .of-card .of-cta{align-self:stretch;text-align:center;justify-content:center;padding:13px 18px;font-size:15px;margin-top:8px;}
  .of-grid{grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:28px 24px;}
  .salvar-wrap{align-items:stretch;}
  .salvar-wrap .of-card{flex:1;}
  .salvar-wrap .btn-salvar{align-self:flex-start;}
  .btn-salvar{color:var(--muted);background:var(--surface);padding:8px 16px;font-size:13px;font-weight:600;}
  /* Um achado so: cartao de um lado, rotas para pesquisar do outro. */
  .of-dupla{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:24px;margin-top:28px;align-items:stretch;}
  .of-dupla .of-grid{margin-top:0;grid-template-columns:1fr;}
  .of-dupla .of-media{aspect-ratio:2/1;}
  .of-dupla .rotas{display:flex;flex-direction:column;}
  .of-dupla .rotas-lista{flex:1;grid-auto-rows:1fr;}
  .of-dupla .rotas-lista a{height:100%;}
  .rotas{border:1px solid var(--border);border-radius:var(--r-lg);background:var(--surface);padding:28px;}
  .rotas-h{font-size:30px;}
  .rotas-sub{margin:10px 0 0;font-size:15px;line-height:1.55;color:var(--muted);max-width:62ch;}
  .rotas-lista{list-style:none;margin:16px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:0 32px;}
  .rotas-lista a{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:50px;border-top:1px solid var(--border);color:var(--muted);font-size:15px;}
  .rotas-lista strong{color:var(--text);}
  .rotas-ver{font-size:13px;font-weight:700;color:var(--green);white-space:nowrap;}
  .rotas-lista a:hover strong{text-decoration:underline;text-underline-offset:.2em;}
  .rotas--solta{margin-top:40px;}

  /* Feed de ofertas */
  .feed-topo{padding-top:48px;padding-bottom:28px;}
  .feed-topo h1{font-size:clamp(38px,5.4vw,62px);letter-spacing:-1.2px;max-width:15em;text-wrap:balance;}
  .feed-topo p:not(.eyebrow){margin:14px 0 0;font-size:18px;line-height:1.55;color:var(--muted);max-width:60ch;}
  .feed-lista{padding-top:40px;}
  .orig-bar{background:rgba(var(--bg-rgb),.94);backdrop-filter:blur(12px);border-top:1px solid var(--border);}
  .orig-in{flex-wrap:nowrap;}
  .orig-label{white-space:nowrap;}
  .orig-pills{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:3px;margin:-3px;}
  .orig-pills::-webkit-scrollbar{display:none;}
  .orig-pill{white-space:nowrap;flex:none;}
  .orig-pill.is-active{background:var(--invert-bg);color:var(--invert-text);border-color:var(--invert-bg);}
  .news-copy h2{font-size:clamp(32px,4vw,44px);line-height:1.05;}
  .cf-grid{margin-top:32px;gap:32px;}
  .cf-card{background:none;border:0;border-top:2px solid var(--text);border-radius:0;padding:20px 0 0;}
  .cf-num{width:auto;height:auto;background:none;border-radius:0;font-family:var(--serif);font-weight:400;font-size:34px;line-height:1;}

  .news-wrap{padding-top:64px;}
  .news-strip-wrap{padding-top:64px;}

  /* Pagina da oferta */
  .det-grid{grid-template-columns:minmax(0,1.5fr) minmax(320px,1fr);gap:56px;}
  .det-cidade{font-size:clamp(46px,7vw,80px);letter-spacing:-1.8px;line-height:.96;}
  .det-cidade-origem{font-size:17px;margin-top:12px;}
  .det-rota{letter-spacing:.02em;}
  .det-prova{height:auto;aspect-ratio:16/9;border-radius:var(--r-lg);}
  .det-h2{font-family:var(--serif);font-weight:400;font-size:32px;letter-spacing:-.5px;}
  .det-texto{font-size:19px;color:var(--text);max-width:60ch;}
  .det-flex{gap:0;}
  .det-flex-row{background:none;border:0;border-top:1px solid var(--border);border-radius:0;padding:14px 0;}
  .det-flex-row strong{color:var(--text);}
  .det-buy{border-radius:var(--r-lg);padding:28px;}
  .det-buy-preco{font-size:46px;line-height:1;letter-spacing:-1.6px;color:var(--text);margin-top:6px;}
  .det-buy-comparo{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:12px 0 0;font-size:14px;color:var(--muted);}
  .det-buy-comparo[hidden]{display:none;}
  .det-buy-comparo b{background:var(--tint);color:var(--green-2);border-radius:8px;padding:5px 10px;}
  .det-buy-sub{margin:8px 0 0;font-size:15px;}
  .det-buy-quando{margin:12px 0 0;font-size:13px;line-height:1.5;color:var(--muted);}
  .det-buy-passo{margin:20px 0 12px;font-weight:500;}
  .det-buy-cta-row .det-buy-cta{width:100%;flex:1 1 100%;padding:16px 20px;font-size:17px;}
  .det-buy-perks,.det-buy-fine{text-align:left;font-weight:400;font-size:13px;color:var(--muted);line-height:1.5;}
  .trust-mini{background:none;border:0;border-top:1px solid var(--border);border-radius:0;padding:16px 0 0;}
  .trust-mini-item{color:var(--muted);}
  .trust-mini-item a{color:inherit;}
  .trust-mini-ico{color:var(--green);font-weight:700;}
  .det-barra{display:none;}
  @media (min-width:861px){
    .det-grid--ativa .det-main .det-preco-row,.det-grid--ativa .det-main .det-econ,.det-grid--ativa .det-main .det-fonte-preco{display:none;}
  }

  /* Sem chave do Google Maps, o desenho vazio nao informa nada: fica o link. */
  .guia-map--placeholder{height:auto;border:0;background:none;display:block;overflow:visible;margin-top:16px;}
  .guia-map--placeholder .media-placeholder{display:none;}

  /* Roteiro */
  .guia-hero{height:min(64vh,560px);border-radius:var(--r-lg);}
  .guia-intro-grid{grid-template-columns:minmax(0,1.6fr) minmax(300px,1fr);gap:64px;margin-top:44px;}
  .guia-title{font-size:clamp(44px,6.4vw,76px);line-height:.98;letter-spacing:-1.6px;text-wrap:balance;}
  .guia-intro{font-size:clamp(18px,1.7vw,21px);line-height:1.6;color:var(--text);margin-top:22px;}
  .guia-aside{border-radius:var(--r-lg);gap:12px;}
  .guia-aside-h{font-family:var(--serif);font-weight:400;font-size:26px;}
  .guia-aside-preco,.guia-aside-oferta{text-align:left;}
  .guia-url{display:none;}
  .guia-regiao{margin:0 0 16px;font-size:14px;color:var(--muted);}
  .guia-toc-extras{align-items:center;}
  .opt{padding-top:88px;}
  .opt-head{display:block;}
  .opt-sub{margin-top:12px;max-width:64ch;}
  .opt-ring-wrap svg{overflow:visible;}
  .opt-grid-wrap{align-items:start;}
  .guia-toc{background:none;border:0;border-top:2px solid var(--text);border-radius:0;padding:18px 0 0;max-width:none;margin-top:40px;}
  .dias--guia{max-width:820px;gap:0;}
  .dias--guia .dia{background:none;border:0;border-top:1px solid var(--border-2);border-radius:0;padding:40px 0;grid-template-columns:96px minmax(0,1fr);gap:24px;}
  .dias--guia .dia-num{width:auto;height:auto;background:none;border-radius:0;color:var(--text);align-items:flex-start;justify-content:flex-start;gap:2px;}
  .dias--guia .dia-num span{color:var(--muted-2);}
  .dias--guia .dia-num strong{font-family:var(--serif);font-weight:400;font-size:68px;line-height:.85;letter-spacing:-2px;}
  .dias--guia .dia-body h3{font-family:var(--serif);font-weight:400;font-size:clamp(28px,3vw,36px);line-height:1.05;letter-spacing:-.6px;}
  .dias--guia .dia-desc{font-size:17px;}
  .guia-sticky-cta.is-oculta,.det-barra.is-oculta{transform:translateY(120%);opacity:0;pointer-events:none;}
  .guia-sticky-cta.is-oculta .guia-sticky-cta-link{pointer-events:none;}

  /* Indice de roteiros */
  .guia-filtros .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:3px;margin:-3px;}
  .guia-filtros .chips::-webkit-scrollbar{display:none;}
  .guia-filtros .chip{white-space:nowrap;flex:none;}
  .map-title{font-size:clamp(40px,6vw,68px);letter-spacing:-1.4px;line-height:1;}
  .map-head .guia-filtros{display:grid;gap:2px;}
  .rot-card{transition:transform .2s;}
  .rot-media{height:auto;aspect-ratio:4/3;border-radius:var(--r);}
  .rot-body h3{font-size:30px;line-height:1.05;letter-spacing:-.5px;}
  .roteiros--indice{background:none;color:var(--text);margin-top:0;}
  .roteiros--indice .wrap{padding-top:16px;padding-bottom:0;}
  .roteiros--indice .rot-grid{grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr));gap:48px 28px;}
  .roteiros--indice .rot-card,.roteiros--indice .rot-card:hover{color:var(--text);}
  .roteiros--indice .rot-body p{color:var(--muted);}
  .roteiros--indice .rot-tag,.roteiros--indice .rot-cta{color:var(--accent-ink,var(--green-2));}
  .roteiros--indice .rot-mes{color:var(--muted);border-color:var(--border-2);}

  /* Resultados: a saida para o preco de verdade vem antes dos exemplos */
  .res-real{background:var(--surface);border:2px solid var(--green);border-radius:var(--r-lg);padding:22px 24px;display:flex;flex-wrap:wrap;align-items:center;gap:16px 24px;}
  .res-real>div{flex:1 1 320px;}
  .res-real h2{font-size:28px;}
  .res-real p{margin:6px 0 0;font-size:15px;line-height:1.5;color:var(--muted);}
  .res-real .btn{padding:15px 24px;font-size:16px;}
  .res-topbar-in{padding-top:28px;padding-bottom:28px;}

  .res-sel{margin-left:auto;}
  .res-alert-form .btn-dark{background:var(--band-accent,var(--lime-2));color:var(--on-band-accent,#18181b);}

  /* Confianca da home */
  .explore-map .media-placeholder svg{position:absolute;left:0;top:50%;height:auto;transform:translateY(-62%);}
  .style-item .chips+a{display:inline-block;margin-top:14px;}
  .conf-stat p:last-child::first-letter{text-transform:uppercase;}
  .conf-card{align-items:start;background:none;border:0;border-top:2px solid var(--text);border-radius:0;padding:32px 0 0;}
  .conf-card h2{font-size:clamp(30px,3.4vw,40px);}
  .conf-valor{font-family:var(--serif);font-weight:400;font-size:32px;line-height:1.1;color:var(--text);}
  .style-item h3{font-size:34px;}
  .extras-grid{max-width:none;}

  @media (min-width:861px){
    .sc-grid{grid-template-columns:minmax(0,1.3fr) auto minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr);}
    fieldset.sc-pax{grid-column:1/4;}
    .sc-submit{grid-column:4/-1;min-height:49px;font-size:16px;}
    .sc-hint{position:absolute;margin-top:4px;top:100%;}
    .sc-field--num{position:relative;}
    .sc-grid{padding-bottom:44px;}
    .sc-swap{width:46px;height:46px;margin-bottom:2px;padding:0;font-size:0;border-radius:50%;}
    .sc-swap::before{content:"⇄";font-size:18px;}
    .rot-grid--capa .rot-card:first-child{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:40px;align-items:center;}
    .rot-grid--capa .rot-card:first-child[hidden]{display:none;}
    .rot-grid--capa .rot-card:first-child h3{font-size:clamp(40px,4.4vw,58px);line-height:1;letter-spacing:-1.2px;}
    .rot-grid--capa .rot-card:first-child p{font-size:18px;}
    .rot-grid--capa .rot-card:first-child .rot-media{aspect-ratio:16/10;}
  }
  /* Entre tablet e notebook o menu nao cabe ao lado da marca. */
  @media (min-width:861px) and (max-width:1120px){
    .site-header-in{height:auto;flex-wrap:wrap;padding-top:10px;padding-bottom:12px;gap:8px 20px;}
    .site-nav{order:3;width:100%;justify-content:space-between;}
    .orig-bar{top:104px;}
    .hero-in{grid-template-columns:minmax(0,1fr) 300px;gap:32px;}
  }
  @media (max-width:860px){
    .section{padding-top:60px;}
    .site-header-in{gap:6px 12px;}
    .site-header-right .btn{padding:9px 16px;}
    .tema-toggle{width:44px;height:44px;}
    .site-atend{justify-content:center;}
    .site-atend[href="/ajuda"] span{font-size:14px;}
    .det,.guia-top,.res-grid{padding-top:22px;}
    .map-head{padding-top:32px;}
    .chip{gap:5px;}
    .res-side{width:100%;}
    .explore-map{height:180px;}
    .explore-map .media-placeholder svg{transform:translateY(-50%);}
    .opt{padding-top:60px;}
    .news-wrap,.news-strip-wrap{padding-top:48px;}
    .site-nav{gap:20px;}
    .hero-in{display:block;padding:44px 20px 88px;}
    .hero-title{letter-spacing:-1px;}
    .hero-sub{font-size:17px;margin-top:16px;}
    .hero-ctas{margin-top:22px;}
    .hero-oferta,.hero-legenda{display:none;}
    .hero-tabs{margin-top:20px;}
    .sc-titulo{padding:20px 18px 0;}
    .sc-notice{margin:8px 18px 0;}
    .sc-grid{padding:16px 18px 20px;grid-template-columns:minmax(0,1fr) minmax(0,1fr);}
    .sc-airport,.sc-submit,.sc-swap{grid-column:1/-1;}
    .sc-swap{justify-self:start;margin:0;}
    .sc-field input,.sc-field select{width:100%;min-width:0;font-size:16px;}
    .sc-submit{min-height:50px;}
    .search-perks{padding-left:18px;}
    .of-dupla{grid-template-columns:1fr;}
    .rotas{padding:22px 20px;}
    .feed-topo{padding-top:32px;padding-bottom:20px;}
    .feed-topo p:not(.eyebrow){font-size:16.5px;}
    .feed-lista{padding-top:28px;}
    .orig-bar{position:static;}
    .orig-in{padding:10px 0 10px 20px;}
    .orig-pills{padding-right:20px;margin-right:0;}
    .feed-filtros{flex-wrap:wrap;gap:12px;}
    .feed-campo--busca{flex:1 1 0;}
    .feed-filtros .btn-dark{width:auto;}
    .det-grid{grid-template-columns:minmax(0,1fr);gap:28px;}
    .det-prova{margin-top:22px;}
    .guia-hero{height:min(52vh,380px);}
    .guia-hero-flags{left:14px;right:14px;bottom:14px;flex-wrap:wrap;gap:6px;}
    .guia-intro-grid{grid-template-columns:minmax(0,1fr);gap:32px;margin-top:28px;}
    .dias--guia .dia{grid-template-columns:minmax(0,1fr);gap:12px;padding:30px 0;}
    .dias--guia .dia-num{flex-direction:row;align-items:baseline;gap:8px;padding:0;}
    .dias--guia .dia-num strong{font-size:48px;}
    .roteiros .wrap{padding-top:56px;padding-bottom:56px;}
    .roteiros--indice .wrap{padding-top:8px;}
    .roteiros--indice .rot-grid{gap:36px;}
    .guia-filtros .chips{margin-right:-20px;padding-right:20px;}
    .guia-sticky-cta{padding-top:10px;gap:0;}
    .guia-sticky-cta-tit{display:none;}
    .res-real .btn,.res-sel{width:100%;}
    .foot-grid{grid-template-columns:1fr 1fr;gap:28px 20px;padding:40px 20px 28px;}
    .foot-brand{grid-column:1/-1;}
    .foot-bar-in{padding-top:20px;padding-bottom:24px;}
    .foot-legal a{display:inline-flex;}
    .det-barra{position:fixed;z-index:40;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:14px;
      padding:10px 20px calc(10px + env(safe-area-inset-bottom,0px));background:rgba(var(--bg-rgb),.97);border-top:1px solid var(--border);box-shadow:0 -8px 24px rgba(0,0,0,.1);}
    .det-barra p{margin:0;display:flex;flex-direction:column;line-height:1.25;min-width:0;}
    .det-barra p[hidden]{display:none;}
    .det-barra strong{font-size:21px;letter-spacing:-.4px;}
    .det-barra span{font-size:12px;color:var(--muted);}
    .det-barra .btn{padding:13px 18px;white-space:nowrap;}
    main#conteudo:has(.det-barra)~.site-footer{padding-bottom:84px;}
  }
  @media (max-width:420px){
    .det-buy{padding:22px 18px;}
  }
  @media (prefers-reduced-motion:no-preference){
    .det-barra{transition:transform .2s ease,opacity .2s ease;}
  }

  /* Rotas evergreen */
  .rotas-ever{margin-top:48px;padding-top:8px;}
  .rotas-ever-h{margin:0 0 8px;font-size:clamp(28px,3.4vw,40px);}
  .rotas-ever-sub{margin:0 0 24px;max-width:62ch;color:var(--muted);}
  .rotas-ever-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:18px;}
  .rota-card{display:flex;flex-direction:column;gap:10px;padding:20px 22px;border:1px solid var(--border);border-radius:var(--r-lg);background:var(--surface);color:var(--text);transition:transform .2s,border-color .2s;}
  .rota-card:hover{color:var(--text);transform:translateY(-2px);border-color:var(--border-2);}
  .rota-card-k{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted-2);}
  .rota-card-tit{font-family:var(--serif);font-size:24px;line-height:1.1;letter-spacing:-.4px;font-weight:400;}
  .rota-card-txt{font-size:14px;line-height:1.45;color:var(--muted);flex:1;}
  .rota-card-cta{display:inline-flex;align-items:center;min-height:44px;font-size:14px;font-weight:700;color:var(--accent-ink,var(--green-2));}
  .rotas-ever-mais{margin:20px 0 0;}
  .voos-lista{list-style:none;margin:0;padding:0;display:grid;gap:14px;}
  .voos-item a{display:grid;gap:6px;padding:18px 20px;border:1px solid var(--border);border-radius:var(--r-lg);background:var(--surface);color:var(--text);transition:border-color .2s,transform .2s;}
  .voos-item a:hover{color:var(--text);border-color:var(--green);transform:translateY(-1px);}
  .voos-item a:focus-visible{outline:3px solid var(--green);outline-offset:2px;}
  .voos-item-k{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted-2);}
  .voos-item strong{font-family:var(--serif);font-size:26px;font-weight:400;letter-spacing:-.4px;}
  .voos-item-cta{margin-top:8px;font-size:14px;font-weight:700;color:var(--accent-ink,var(--green-2));}
  .voos-item a > span:nth-of-type(2){color:var(--muted);font-size:15px;line-height:1.45;}
  .voos-chips{margin-top:22px;}
  .rota-meses{margin-top:16px;max-width:62ch;color:var(--muted);font-size:15px;}
  .rota-ctas{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px;}
  .rota-cta-principal{min-height:48px;padding:14px 22px;font-size:16px;}
  .rota-aviso{margin-top:14px;font-size:13px;color:var(--muted);max-width:62ch;}
  .rota-card:focus-visible{outline:3px solid var(--green);outline-offset:2px;}
  .rota-faq{padding-top:8px;padding-bottom:40px;}
  .rota-faq h2{margin:0 0 16px;font-size:28px;}
  .rota-faq details{border-top:1px solid var(--border);padding:14px 0;}
  .rota-faq summary{cursor:pointer;font-weight:600;}
  .rota-faq p{margin:10px 0 0;color:var(--muted);max-width:62ch;}
  .destino-bloco{padding-top:8px;padding-bottom:28px;}
  .destino-h2{margin:0 0 12px;font-size:clamp(26px,3vw,34px);}
  .destino-h3{margin:18px 0 8px;font-family:var(--sans);font-size:16px;font-weight:700;}
  .destino-p{margin:0;max-width:66ch;font-size:16px;line-height:1.65;color:var(--muted);}
  .destino-rotas{margin:10px 0 0;padding-left:1.2em;max-width:66ch;}
  .destino-rotas a{font-weight:600;}
  .destino-rota-iata{font-weight:500;color:var(--muted-2);font-size:13px;}
  .destino-fontes{margin-top:18px;padding:16px 18px;border:1px solid var(--border);border-radius:var(--r);background:var(--surface);max-width:66ch;}
  .destino-fontes ul{margin:8px 0 0;padding-left:1.2em;}
  .destino-fontes-data{margin:0;font-size:13px;line-height:1.5;color:var(--muted);}
  @media (max-width:720px){
    .rota-card-tit,.voos-item strong{font-size:22px;}
    .rotas-ever{margin-top:36px;}
  }

  @media print{
    .det-barra,.rotas,.hero-oferta{display:none !important;}
    .guia-url{display:block;}
  }
`;
