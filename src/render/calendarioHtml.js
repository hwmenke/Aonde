// Página /calendario. Recebe o calendário pronto de calendario.js e só monta HTML.
//
// Tudo funciona sem JavaScript: os filtros são um <form method="get">, o mês do
// cabeçalho da tabela é um link e cada célula já é a saída rastreada. O script
// só evita a recarga: busca o MESMO endereço e troca o resultado, então existe
// um desenho só, o do servidor.
//
// O CSS mora aqui, e não em estilos.js, porque só esta página usa.

import { molduraHtml, rodapeHtml, sharedEnhancementScript } from "./htmlRenderer.js";
import { escapeHtml as e, formatBRL } from "./texto.js";
import { SITE_URL, buildBreadcrumbList } from "./structuredData.js";
import {
  DURACOES,
  MESES,
  ORCAMENTO_MAX,
  ORCAMENTO_MIN,
  ORIGEM_REFERENCIA,
  REGIOES,
  hrefCalendario,
  rotuloCidade,
  rotuloDia,
} from "./calendario.js";

const MAX_CARTOES = 6;
const DIAS_AVULSOS = [5, 10, 21, 30];
const FAIXA_PASSO = 100;
const FAIXA_MAX = 6000;
const RISCO = "Possível erro de tarifa: a companhia pode cancelar.";

const inicialMaiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// ---- Filtros ------------------------------------------------------------------

function seletor(rotulo, nome, opcoes, atual) {
  const itens = opcoes
    .map(([v, texto]) => `<option value="${e(v)}"${String(v) === String(atual ?? "") ? " selected" : ""}>${e(texto)}</option>`)
    .join("");
  return (
    `<label class="feed-campo" for="cal-${nome}"><span>${e(rotulo)}</span>` +
    `<select id="cal-${nome}" name="${nome}">${itens}</select></label>`
  );
}

/**
 * O fim do controle deslizante é "sem limite", então ele vai um passo além do
 * maior valor. Orçamento acima de FAIXA_MAX estica a faixa em vez de cair no fim,
 * onde pareceria sem limite. O script repete a conta (`ajustaFaixa`).
 */
function faixaHtml(orcamento) {
  const topo = Math.max(FAIXA_MAX, Math.ceil((orcamento || 0) / FAIXA_PASSO) * FAIXA_PASSO) + FAIXA_PASSO;
  return (
    `<input type="range" data-cal-faixa hidden min="${ORCAMENTO_MIN}" max="${topo}" step="${FAIXA_PASSO}" value="${orcamento || topo}" ` +
    `aria-label="Ajustar o orçamento por pessoa" aria-valuetext="${e(orcamento ? `até ${formatBRL(orcamento * 100)}` : "sem limite")}">`
  );
}

function filtrosHtml({ filtros, origensDisponiveis }, erros) {
  const dias = DIAS_AVULSOS.includes(filtros.duracao) || typeof filtros.duracao !== "number"
    ? DIAS_AVULSOS
    : [...DIAS_AVULSOS, filtros.duracao].sort((a, b) => a - b);
  return (
    // O script compara com este endereço, o dos filtros que o servidor aceitou, e
    // não com o da barra, que pode ter campo inválido, repetido ou "mes=03".
    `<form class="feed-filtros cal-form" id="cal-form" method="get" action="/calendario" ` +
    `data-cal-endereco="${e(hrefCalendario(filtros))}"${erros.length ? " data-cal-invalido" : ""}>` +
    seletor("Saindo de", "origem", origensDisponiveis.map((o) => [o.iata, rotuloCidade(o.iata)]), filtros.origem) +
    seletor("Mês", "mes", [["", "Qualquer mês"], ...MESES.map((m, i) => [i + 1, inicialMaiuscula(m)])], filtros.mes) +
    `<div class="feed-campo cal-orcamento"><label for="cal-orcamento"><span>Até, por pessoa (R$)</span></label>` +
    `<input id="cal-orcamento" name="orcamento" type="number" inputmode="numeric" min="${ORCAMENTO_MIN}" max="${ORCAMENTO_MAX}" step="1" ` +
    `placeholder="ex.: 1500" value="${e(filtros.orcamento ?? "")}">` +
    // Nasce escondido: sem JavaScript, o controle deslizante não teria efeito.
    `${faixaHtml(filtros.orcamento)}</div>` +
    seletor("Região", "regiao", [["", "Todas"], ...REGIOES.map((r) => [r.id, r.nome])], filtros.regiao) +
    seletor(
      "Duração",
      "duracao",
      [["", "Qualquer duração"], ...DURACOES.map((d) => [d.id, d.nome]), ...dias.map((d) => [d, `${d} dias`])],
      filtros.duracao
    ) +
    `<button class="btn btn-green cal-enviar" type="submit">Ver calendário</button>` +
    `<a class="feed-limpar" href="/calendario" data-cal-nav>Limpar</a>` +
    `</form>`
  );
}

function errosHtml(erros) {
  if (!erros.length) return "";
  return (
    `<div class="feed-aviso" role="alert"><strong>Ajustamos a sua busca.</strong> ` +
    `${erros.map((x) => e(x.mensagem)).join(" ")} O resto do calendário segue valendo.</div>`
  );
}

// ---- Resultado ------------------------------------------------------------------

/** "Voo de São Paulo (CGH) a Jericoacoara (JJD)", se não for o trecho esperado. */
function avisoDeAeroporto({ trecho }) {
  return trecho.outroAeroporto ? `Voo de ${rotuloCidade(trecho.origem)} a ${rotuloCidade(trecho.destino)}` : "";
}

/** Link que muda um filtro só. O script aplica a mudança sobre o pedido em curso. */
function mudaFiltroAttrs(filtros, campo, valor) {
  return `href="${e(hrefCalendario(filtros, { [campo]: valor }))}" data-cal-nav data-cal-campo="${campo}" data-cal-valor="${e(valor ?? "")}"`;
}

/** Atributos de toda saída da página: busca rastreada, com um alvo por célula. */
function saidaAttrs(celula, sufixo = "") {
  return (
    `href="${e(celula.hrefSaida)}" rel="nofollow" data-evento="saida" data-local="calendario" ` +
    `data-alvo="${e(celula.alvo + sufixo)}"`
  );
}

function resumoHtml({ resumo, filtros }) {
  const { melhorMes, tarifaMaisBarata: t } = resumo;
  const mes = melhorMes
    ? `<div class="cal-tile"><span class="cal-tile-k">Mês de melhor valor</span>` +
      `<strong>${e(inicialMaiuscula(melhorMes.nome))} de ${melhorMes.ano}</strong>` +
      `<span>média de ${e(formatBRL(Math.round(melhorMes.mediaReferenciaCentavos / 100) * 100))} nas referências saindo de ${e(rotuloCidade(ORIGEM_REFERENCIA))}</span></div>`
    : "";
  const semOferta = resumo.ofertasNoAr
    ? `<strong>Acima do orçamento</strong><span>${e(plural(resumo.ofertasNoAr, "oferta no ar passa", "ofertas no ar passam"))} de ${e(formatBRL(filtros.orcamento * 100))}. A tabela marca o que passa do limite.</span>`
    : `<strong>Nenhuma agora</strong><span>saindo de ${e(rotuloCidade(filtros.origem))}. A referência de cada mês continua abaixo, e cada valor abre a busca com datas.</span>`;
  const oferta = t
    ? `<div class="cal-tile cal-tile--oferta"><span class="cal-tile-k">Tarifa no ar mais barata${filtros.orcamento ? " no orçamento" : ""}</span><strong>${e(t.preco)}</strong>` +
      `<span>${e(rotuloCidade(t.origem))} a ${e(rotuloCidade(t.destino))}, ida em ${e(rotuloDia(t.ida))} · <a href="${e(t.href)}">ver a oferta</a></span>` +
      `${t.erroDeTarifa ? `<span class="cal-risco">${RISCO}</span>` : ""}</div>`
    : `<div class="cal-tile"><span class="cal-tile-k">Tarifas no ar</span>${semOferta}</div>`;
  return `<div class="cal-tiles">${mes}${oferta}</div>`;
}

function cartaoHtml(linha) {
  const { destino } = linha;
  const c = linha.celulas.find((x) => x.chave === linha.destaque);
  const cta = `Buscar voos de ${c.datas} →`;
  const outroAeroporto = avisoDeAeroporto(c);
  const rotuloCta = `${cta} ${destino.nome}${outroAeroporto ? `. ${outroAeroporto}` : ""}`;
  const preco = c.considerado
    ? `<p class="cal-preco"><strong>${e(c.considerado.texto)}</strong> <span>${
        c.oferta ? "tarifa no ar, ida e volta" : `referência saindo de ${e(rotuloCidade(ORIGEM_REFERENCIA))}`
      }</span></p>`
    : `<p class="cal-preco"><span>Sem referência de preço para este trecho</span></p>`;
  const detalhes = c.oferta
    ? `<p class="cal-nota">${c.oferta.erroDeTarifa ? `<span class="cal-risco">${RISCO}</span> ` : ""}` +
      `<a href="${e(c.oferta.href)}">Detalhes da oferta</a></p>`
    : "";
  return (
    `<li class="cal-cartao${c.oferta ? " cal-cartao--oferta" : ""}">` +
    `<p class="cal-quando">${e(inicialMaiuscula(MESES[c.mes - 1]))} de ${c.ano}</p>` +
    `<h3><a href="${e(destino.guia)}">${e(destino.nome)}</a></h3>` +
    `<p class="cal-nota">${e(outroAeroporto || `Voo até ${destino.aeroportoRotulo}`)}</p>` +
    preco +
    (c.selos.length ? `<p class="cal-selos">${c.selos.map((s) => `<span>${e(s)}</span>`).join("")}</p>` : "") +
    `<p class="cal-nota">${e(c.temporada.rotulo)} · ${e(c.clima.rotulo)}</p>` +
    detalhes +
    `<a class="btn btn-green cal-cta" ${saidaAttrs(c, ":cartao")} aria-label="${e(rotuloCta)}">${e(cta)}</a>` +
    `</li>`
  );
}

function celulaHtml(linha, c, emFoco) {
  const classes = [
    "cal-c",
    c.oferta ? "cal-c--oferta" : `cal-c--${c.temporada.tag}`,
    c.dentroDoOrcamento === false ? "cal-c--acima" : "",
    emFoco ? "is-foco" : "",
  ].filter(Boolean);
  const outroAeroporto = avisoDeAeroporto(c);
  const fonte = c.oferta ? "Oferta no ar" : c.referencia ? "referência" : "sem referência";
  return (
    `<td class="${classes.join(" ")}"><a ${saidaAttrs(c)}>` +
    `<span class="cal-oculto">${e(linha.destino.nome)}, ${e(c.rotulo)}: </span>` +
    `<strong>${e(c.considerado ? c.considerado.texto : "Ver voos")}</strong>` +
    `<span>${fonte}</span>` +
    (outroAeroporto
      ? `<span class="cal-trecho" aria-hidden="true">${e(`${c.trecho.origem} → ${c.trecho.destino}`)}</span><span class="cal-oculto">. ${e(outroAeroporto)}. </span>`
      : "") +
    (c.oferta && c.oferta.erroDeTarifa ? `<span class="cal-risco">Possível erro de tarifa<span class="cal-oculto">: a companhia pode cancelar.</span></span>` : "") +
    `<span>${e(c.temporada.rotulo)}</span>` +
    (c.clima.melhorEpoca ? `<span class="cal-epoca">Melhor época</span>` : "") +
    (c.dentroDoOrcamento === false && c.considerado ? `<span>acima do orçamento</span>` : "") +
    `<span class="cal-oculto">. Buscar voos de ${e(c.datas)}</span>` +
    `</a></td>`
  );
}

function tabelaHtml({ filtros, meses, matriz }) {
  const cabecalho = meses
    .map((m) => {
      const muda = mudaFiltroAttrs(filtros, "mes", m.emFoco ? null : m.mes);
      return (
        `<th scope="col" class="${m.emFoco ? "is-foco" : ""}"${m.emFoco ? " data-cal-foco" : ""}>` +
        `<a id="cal-col-${m.mes}" ${muda} rel="nofollow"${m.emFoco ? ` aria-current="true"` : ""}>${e(m.rotulo)}</a>` +
        (m.melhorValor ? `<span class="cal-melhor">Melhor valor</span>` : "") +
        `</th>`
      );
    })
    .join("");
  const linhas = matriz
    .map(
      (l) =>
        `<tr><th scope="row"><a href="${e(l.destino.guia)}">${e(l.destino.nome)}</a>` +
        `<span>${e(l.destino.aeroportoRotulo)}</span></th>` +
        l.celulas.map((c, i) => celulaHtml(l, c, meses[i].emFoco)).join("") +
        `</tr>`
    )
    .join("");
  return (
    `<div class="cal-rolagem" role="region" aria-labelledby="cal-legenda" tabindex="0">` +
    `<table class="cal-tabela"><caption id="cal-legenda"><span>Preço por destino e mês, por pessoa, ida e volta. Cada valor abre a busca de voos com datas daquele mês.</span></caption>` +
    `<thead><tr><th scope="col">Destino</th>${cabecalho}</tr></thead><tbody>${linhas}</tbody></table></div>`
  );
}

function statusTexto({ resumo, filtros }) {
  return (
    `${plural(resumo.totalDestinos, "destino", "destinos")} saindo de ${rotuloCidade(filtros.origem)}` +
    ` · ${resumo.ofertasNoAr ? plural(resumo.ofertasNoAr, "oferta no ar", "ofertas no ar") : "nenhuma oferta no ar"}`
  );
}

function resultadoHtml(cal) {
  const { filtros, matriz, foraDaMatriz, referencia } = cal;
  const fora = foraDaMatriz.length
    ? `<p class="cal-nota">Fora da lista: ${foraDaMatriz.map((d) => e(d.nome)).join(", ")}. Quem sai de ${e(rotuloCidade(filtros.origem))} já está na cidade de chegada do voo.</p>`
    : "";
  if (!matriz.length) {
    return (
      `<div class="cal-vazio"><h2>Nenhum destino combina esses filtros</h2>` +
      `<p>Tente aumentar o orçamento, trocar o mês ou ver todas as regiões. ` +
      (filtros.orcamento ? `<a ${mudaFiltroAttrs(filtros, "orcamento", null)}>Tirar o limite de orçamento</a> · ` : "") +
      `<a href="/calendario" data-cal-nav>Limpar os filtros</a></p>${fora}</div>`
    );
  }
  const titulo = filtros.mes ? `Para onde ir em ${MESES[filtros.mes - 1]}` : "O melhor mês de cada destino";
  return (
    resumoHtml(cal) +
    `<h2>${e(titulo)}</h2>` +
    `<ul class="cal-cartoes">${matriz.slice(0, MAX_CARTOES).map(cartaoHtml).join("")}</ul>` +
    `<h2>O ano inteiro, destino por destino</h2>` +
    `<p class="cal-nota">${e(referencia.nota)} ${e(referencia.temporada)}</p>` +
    `<p class="cal-chaves"><span class="cal-c--oferta">Oferta no ar</span><span class="cal-c--baixa">Baixa temporada</span>` +
    `<span class="cal-c--ombro">Meia temporada</span><span class="cal-c--alta">Alta temporada</span></p>` +
    tabelaHtml(cal) +
    fora +
    `<p class="cal-nota">As companhias costumam abrir a venda uns 11 meses antes, então os últimos meses podem aparecer vazios no parceiro. ` +
    `As datas são uma sugestão: dá para trocar no site dele. A compra termina lá, e podemos receber comissão, sem custo extra para você.</p>`
  );
}

// ---- Página ---------------------------------------------------------------------

const DESCRICAO =
  "Veja em que mês cada destino costuma custar menos, compare 12 meses lado a lado por origem, orçamento e região e abra a busca de voos já com datas.";

function listaJsonLd(matriz) {
  if (!matriz.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Destinos do calendário de passagens",
    itemListElement: matriz.map((l, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: l.destino.nome,
      url: `${SITE_URL}${l.destino.guia}`,
    })),
  };
}

/**
 * @param {object} cal o de `montarCalendario`
 * @param {{erros?: {campo: string, mensagem: string}[]}} [opts]
 */
export function renderCalendarioPage(cal, { erros = [] } = {}) {
  const body =
    `<main id="conteudo" tabindex="-1" class="cal">` +
    `<section class="wrap map-head">` +
    `<p class="breadcrumb"><a href="/">Início</a> · <span>Calendário de passagens</span></p>` +
    `<p class="eyebrow eyebrow--green">Calendário de passagens</p>` +
    `<h1 class="map-title">Quando ir e para onde, mês a mês</h1>` +
    `<p class="map-sub">Compare 12 meses de preço para cada destino com roteiro no Aonde. Escolha de onde sai e quanto quer gastar; cada valor abre a busca de voos já com datas.</p>` +
    filtrosHtml(cal, erros) +
    `<div id="cal-erros">${errosHtml(erros)}</div>` +
    `<p id="cal-status" class="feed-total" role="status" aria-live="polite">${e(statusTexto(cal))}</p>` +
    `</section>` +
    `<section class="wrap cal-resultado" id="cal-resultado" aria-label="Resultado">${resultadoHtml(cal)}</section>` +
    `</main>` +
    rodapeHtml();
  const html = molduraHtml({
    title: "Calendário de passagens: o mês mais barato de cada destino · Aonde",
    description: DESCRICAO,
    body,
    script: `${SCRIPT};\n${sharedEnhancementScript()}`,
    canonical: "/calendario",
    noindex: erros.length > 0,
    jsonld: [
      buildBreadcrumbList([
        { name: "Início", url: "/" },
        { name: "Calendário de passagens", url: "/calendario" },
      ]),
      listaJsonLd(cal.matriz),
    ],
  });
  // Atributo no <style>: o servidor troca só o <style> geral pelo arquivo do site.
  return html.replace("</head>", () => `<style data-calendario>${CSS}</style>\n</head>`);
}

const CSS = `
.cal-form{margin-top:24px;padding:18px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);}
.cal-form .feed-campo{flex:1 1 170px;}
.cal-orcamento label{display:block;}
.cal-orcamento input[type=range]{padding:0;border:0;background:transparent;accent-color:var(--green);min-height:28px;width:100%;}
.cal .btn-green:hover{color:var(--on-green);}
.cal-enviar,.cal-cta{min-height:44px;}
#cal-erros .feed-aviso{margin-top:16px;}
#cal-status{margin:16px 0 0;}
.cal-resultado{padding-top:20px;padding-bottom:64px;transition:opacity .15s;}
.cal-resultado[aria-busy=true]{opacity:.6;}
.cal-resultado h2{font-size:32px;margin:36px 0 14px;}
.cal-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:16px;}
.cal-tile{display:flex;flex-direction:column;gap:4px;padding:18px 20px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);font-size:14px;color:var(--muted);}
.cal-tile strong{font-family:var(--serif);font-weight:400;font-size:30px;line-height:1.1;color:var(--text);}
.cal-tile--oferta{background:var(--tint);border-color:var(--tint-border);}
.cal-tile a{text-decoration:underline;}
.cal-tile-k{font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--muted-2);}
.cal-cartoes{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:16px;}
.cal-cartao{display:flex;flex-direction:column;gap:6px;padding:18px 20px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);}
.cal-cartao--oferta{border-color:var(--green);}
.cal-cartao p{margin:0;}
.cal-cartao h3{font-size:24px;}
.cal-cartao h3 a{color:var(--text);}
.cal-cartao h3 a:hover{color:var(--green-2);text-decoration:underline;}
.cal-quando{font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--muted-2);}
.cal-preco{font-size:13px;color:var(--muted);}
.cal-preco strong{font-size:26px;color:var(--green-2);letter-spacing:-.5px;}
.cal-nota{font-size:14px;color:var(--muted);line-height:1.5;}
.cal-selos,.cal-chaves{display:flex;flex-wrap:wrap;gap:6px;}
.cal-selos span{font-size:12px;font-weight:600;padding:3px 10px;border-radius:var(--pill);background:var(--tint);border:1px solid var(--tint-border);color:var(--green-2);}
.cal-cta{margin-top:auto;}
.cal-chaves span{font-size:13px;font-weight:600;padding:4px 12px;border-radius:8px;border:1px solid var(--border-2);}
.cal-rolagem{position:relative;overflow-x:auto;border:1px solid var(--border);border-radius:var(--r);background:var(--surface);-webkit-overflow-scrolling:touch;}
.cal-rolagem:focus-visible{outline:3px solid var(--green);outline-offset:2px;border-radius:var(--r);}
.cal-tabela{border-collapse:separate;border-spacing:0;font-size:13px;min-width:100%;}
.cal-tabela caption{text-align:left;padding:14px 16px;font-size:14px;color:var(--muted);}
.cal-tabela caption span{display:inline-block;position:sticky;left:16px;max-width:min(640px,calc(100vw - 80px));}
.cal-tabela th,.cal-tabela td{border-top:1px solid var(--border);border-left:1px solid var(--border);padding:0;text-align:left;vertical-align:top;}
.cal-tabela thead th{padding:4px 10px;white-space:nowrap;}
.cal-tabela thead a{display:flex;align-items:center;min-height:40px;color:var(--text);text-decoration:underline;text-underline-offset:.2em;}
.cal-tabela thead a:hover{color:var(--green-2);}
.cal-tabela th:first-child{position:sticky;left:0;z-index:2;border-left:0;background:var(--surface);padding:10px 14px;min-width:168px;max-width:200px;white-space:normal;}
.cal-tabela tbody th span{display:block;font-weight:400;font-size:12px;color:var(--muted);}
.cal-tabela td a{display:flex;flex-direction:column;gap:1px;min-width:118px;height:100%;min-height:44px;padding:10px;color:inherit;font-size:12px;line-height:1.35;}
.cal-tabela td strong{font-size:15px;}
.cal-tabela td a:hover,.cal-tabela td a:focus-visible{background:var(--invert-bg);color:var(--invert-text);}
.cal-tabela td a:focus-visible{outline-offset:-3px;border-radius:0;}
.cal-epoca,.cal-risco,.cal-trecho{font-weight:700;}
.cal-melhor{display:block;margin-bottom:6px;font-size:12px;font-weight:700;color:var(--green-2);}
.cal-c--oferta{background:var(--green);color:var(--on-green);}
.cal-c--baixa{background:var(--tint);color:var(--green-2);}
.cal-c--ombro{background:var(--surface);color:var(--text);}
.cal-c--alta{background:var(--risk-bg);color:var(--risk-text);}
.cal-c--acima{background:var(--bg);color:var(--muted);}
.cal-tabela .is-foco{box-shadow:inset 2px 0 0 var(--green),inset -2px 0 0 var(--green);}
.cal-tabela thead .is-foco{background:var(--tint);}
.cal-vazio{padding:28px 0;}
.cal-oculto{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
@media (max-width:860px){
  .cal-tabela th:first-child{min-width:124px;max-width:124px;padding:10px;}
  .cal-tabela thead a{min-height:44px;}
  .cal-enviar,.cal-form .feed-campo{flex:1 1 100%;}
  .cal-cartao h3 a,.cal-cartao .cal-nota a,.cal-tile a{display:inline-block;padding:10px 0;margin:-10px 0;}
}
`;

// `atual` é o endereço canônico dos filtros que estão (ou vão estar) na tela, e
// quem diz qual é ele é o servidor, no formulário: o script não valida de novo.
// Muda ANTES do pedido: clique repetido não empilha histórico, resposta atrasada
// de um filtro antigo é descartada, e link da tabela velha parte dele.
//
// Cada entrada do histórico guarda o seu `atual`. Ao voltar, o pedido leva o
// endereço da barra como está, com campo repetido e tudo, para dar o mesmo que
// recarregar, e o formulário que o servidor devolve corrige os controles.
const SCRIPT = `(function(){
  var form=document.getElementById('cal-form');
  var caixa=document.getElementById('cal-resultado');
  if(!form||!caixa||!window.fetch||!window.DOMParser||!window.AbortController||!window.URLSearchParams||!history.pushState)return;
  var CAMPOS=['origem','mes','orcamento','regiao','duracao'];
  var PARTES=['cal-erros','cal-status','cal-resultado'];
  var SEO='script[type="application/ld+json"],meta[name="robots"]';
  var faixa=form.querySelector('[data-cal-faixa]');
  var numero=form.elements.orcamento;
  var atual,invalido;
  var barra=location.search;
  var pedido=null;
  function leEstado(f){
    atual=f.getAttribute('data-cal-endereco');
    invalido=f.hasAttribute('data-cal-invalido');
  }
  function anota(){ history.replaceState({cal:atual,invalido:invalido},''); }
  function endereco(q){
    var s=new URLSearchParams();
    CAMPOS.forEach(function(c){
      var v=q.get(c)||(c==='origem'?'${ORIGEM_REFERENCIA}':'');
      if(v&&isFinite(v))v=String(Number(v));
      if(v)s.set(c,v);
    });
    return '/calendario?'+s.toString();
  }
  function filtrosAtuais(){ return new URLSearchParams(atual.split('?')[1]); }
  function dizFaixa(){
    faixa.setAttribute('aria-valuetext',numero.value?'até R$ '+Number(numero.value).toLocaleString('pt-BR'):'sem limite');
  }
  function ajustaFaixa(){
    var n=Math.min(Number(numero.value)||0,${ORCAMENTO_MAX});
    faixa.max=String(Math.max(${FAIXA_MAX},Math.ceil(n/${FAIXA_PASSO})*${FAIXA_PASSO})+${FAIXA_PASSO});
    faixa.value=n?String(n):faixa.max;
    dizFaixa();
  }
  function sincroniza(){
    var q=filtrosAtuais();
    CAMPOS.forEach(function(c){
      var campo=form.elements[c];
      var v=q.get(c)||'';
      campo.value=v;
      if(c==='duracao'&&campo.selectedIndex<0)campo.add(new Option(v+' dias',v,true,true));
    });
    ajustaFaixa();
  }
  function restaura(f){
    CAMPOS.forEach(function(c){
      var campo=form.elements[c],certo=f.elements[c];
      if(campo.options)campo.innerHTML=certo.innerHTML;
      campo.value=certo.value;
    });
    ajustaFaixa();
  }
  function trocaSeo(doc){
    document.head.querySelectorAll(SEO).forEach(function(n){ n.remove(); });
    doc.head.querySelectorAll(SEO).forEach(function(n){ document.head.appendChild(document.importNode(n,true)); });
  }
  function mostraFoco(){
    var rol=caixa.querySelector('.cal-rolagem');
    var col=caixa.querySelector('[data-cal-foco]');
    if(rol&&col)rol.scrollLeft=col.offsetLeft-rol.querySelector('th').offsetWidth;
  }
  function carrega(voltando){
    if(pedido)pedido.abort();
    var meu=pedido=new AbortController();
    var destino='/calendario'+barra;
    caixa.setAttribute('aria-busy','true');
    fetch(destino,{signal:meu.signal,headers:{accept:'text/html'}}).then(function(r){
      if(!r.ok)throw new Error(String(r.status));
      return r.text();
    }).then(function(txt){
      if(meu!==pedido)return;
      var doc=new DOMParser().parseFromString(txt,'text/html');
      var f=doc.getElementById('cal-form');
      if(!f||!doc.getElementById('cal-resultado'))throw new Error('resposta');
      var foco=document.activeElement&&caixa.contains(document.activeElement)?document.activeElement.id:'';
      PARTES.forEach(function(id){
        document.getElementById(id).innerHTML=doc.getElementById(id).innerHTML;
      });
      trocaSeo(doc);
      leEstado(f);
      anota();
      if(voltando)restaura(f);
      caixa.removeAttribute('aria-busy');
      mostraFoco();
      var volta=foco&&document.getElementById(foco);
      if(volta)volta.focus({preventScroll:true});
    }).catch(function(){
      if(meu===pedido)location.assign(destino);
    });
  }
  function vai(novo){
    if(novo===atual&&!invalido)return;
    atual=novo;
    invalido=false;
    barra=novo.slice(novo.indexOf('?'));
    history.pushState({cal:atual,invalido:false},'',novo);
    sincroniza();
    carrega(false);
  }
  function enviaForm(){
    if(form.reportValidity())vai(endereco(new URLSearchParams(new FormData(form))));
  }
  form.addEventListener('submit',function(ev){ ev.preventDefault(); enviaForm(); });
  form.addEventListener('change',function(ev){ if(ev.target===numero)ajustaFaixa(); enviaForm(); });
  faixa.addEventListener('input',function(){ numero.value=faixa.value===faixa.max?'':faixa.value; dizFaixa(); });
  document.addEventListener('click',function(ev){
    var a=ev.target.closest?ev.target.closest('a[data-cal-nav]'):null;
    if(!a||ev.defaultPrevented||ev.button||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;
    ev.preventDefault();
    var campo=a.getAttribute('data-cal-campo');
    var q=campo?filtrosAtuais():new URL(a.href).searchParams;
    if(campo)q.set(campo,a.getAttribute('data-cal-valor'));
    vai(endereco(q));
  });
  window.addEventListener('popstate',function(ev){
    // Mesma busca: só mudou a âncora (#conteudo), e a entrada nova vem sem estado.
    if(location.search===barra){ if(!ev.state)anota(); return; }
    barra=location.search;
    if(ev.state&&ev.state.cal){
      atual=ev.state.cal;
      invalido=ev.state.invalido;
      sincroniza();
    }
    carrega(true);
  });
  leEstado(form);
  anota();
  faixa.hidden=false;
  ajustaFaixa();
  mostraFoco();
})()`;
