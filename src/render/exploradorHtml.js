// Página /explorar. Recebe a consulta pronta de explorador.js e só monta HTML.
//
// Tudo funciona sem JavaScript: os filtros são um <form method="get"> e
// "Comparar" é um link com a lista nova no endereço. O script do fim só evita a
// recarga: busca o MESMO endereço e troca os pedaços da página, então existe um
// desenho só, o do servidor.

import { htmlDocument, siteFooter, resilientImg, sharedEnhancementScript } from "./htmlRenderer.js";
import { escapeHtml, formatBRL } from "./texto.js";
import { buildBreadcrumbList } from "./structuredData.js";
import {
  CATALOGO,
  ESCOPOS,
  ESTILOS,
  MAX_COMPARAR,
  MESES,
  ORCAMENTOS,
  ORDENS,
  ORIGEM_REFERENCIA,
  hrefExplorar,
  rotuloCidade,
} from "./explorador.js";

const TAMANHOS_CARTAO = "(max-width:860px) 100vw, 380px";
const e = escapeHtml;
const reais = (valor) => formatBRL(Math.round(valor * 100));

// ---- Filtros ----------------------------------------------------------------

function seletor(rotulo, nome, opcoes, atual) {
  return (
    `<label class="feed-campo" for="exp-${nome}"><span>${e(rotulo)}</span>` +
    `<select id="exp-${nome}" name="${nome}">` +
    opcoes
      .map(([valor, texto]) => `<option value="${e(valor)}"${valor === atual ? " selected" : ""}>${e(texto)}</option>`)
      .join("") +
    `</select></label>`
  );
}

function grupo(rotulo, nome, opcoes, atual) {
  return (
    `<fieldset class="exp-grupo"><legend>${e(rotulo)}</legend><div class="chips">` +
    opcoes
      .map(
        ([valor, texto]) =>
          `<label class="exp-opcao"><input type="radio" name="${nome}" value="${e(valor)}"${valor === atual ? " checked" : ""}>` +
          `<span>${e(texto)}</span></label>`
      )
      .join("") +
    `</div></fieldset>`
  );
}

function filtrosHtml({ filtros, origens }) {
  // Valor digitado no endereço (1500) ganha a própria opção; sem isso, o
  // próximo envio do formulário perderia o orçamento em silêncio.
  const valores = [...new Set([...ORCAMENTOS, ...(filtros.orcamento ? [filtros.orcamento] : [])])].sort((a, b) => a - b);
  const temFiltro = hrefExplorar(filtros, { comparar: [] }) !== "/explorar";
  return (
    `<form class="exp-filtros" method="get" action="/explorar" data-exp-form aria-label="Filtrar destinos">` +
    `<div class="exp-campos">` +
    seletor("Saindo de", "origem", origens.map((o) => [o.iata, o.rotulo]), filtros.origem) +
    seletor("Mês da viagem", "mes", [["", "Qualquer mês"], ...MESES.map((m, i) => [i + 1, m])], filtros.mes) +
    seletor("Ordenar por", "ordenar", ORDENS.map((o) => [o.id, o.nome]), filtros.ordenar) +
    `</div>` +
    `<div class="exp-grupos">` +
    grupo("Orçamento da passagem", "orcamento", [["", "Qualquer valor"], ...valores.map((v) => [v, `Até ${reais(v)}`])], filtros.orcamento) +
    grupo("Onde", "escopo", ESCOPOS.map((o) => [o.id, o.nome]), filtros.escopo) +
    grupo("Estilo", "estilo", [["", "Todos os estilos"], ...ESTILOS.map((o) => [o.id, o.nome])], filtros.estilo) +
    `</div>` +
    `<div class="exp-acoes">` +
    `<label class="exp-check"><input type="checkbox" name="soMelhorEpoca" value="1"${filtros.soMelhorEpoca ? " checked" : ""}> Só na melhor época</label>` +
    `<a class="exp-limpar" href="${e(hrefExplorar({ comparar: filtros.comparar }))}" data-exp-nav data-exp-manter="comparar" data-exp-limpar${temFiltro ? "" : " hidden"}>Limpar filtros</a>` +
    `<input type="hidden" name="comparar" value="${e(filtros.comparar.join(","))}">` +
    `<button class="btn btn-green" type="submit">Ver destinos</button>` +
    `</div></form>`
  );
}

// ---- Peças comuns ao cartão e à tabela ------------------------------------------

function seloEpoca(r, mes) {
  if (r.naMelhorEpoca) return `<p class="exp-selo exp-selo--sim">Melhor época em ${e(MESES[mes - 1])}</p>`;
  return `<p class="exp-selo">${mes ? "Fora da melhor época, que é" : "Melhor época:"} ${e(r.epoca.rotulo)}</p>`;
}

/**
 * O preço em destaque é o mesmo que o orçamento usa: com mês escolhido, a
 * referência daquele mês; sem mês, a do roteiro, com o valor do mês das datas
 * sugeridas logo abaixo.
 */
function referenciaVisivel(r, mes) {
  const doMes = r.referenciaNoMes;
  const acima = !!(doMes && doMes.acimaDoOrcamento);
  if (mes && doMes) {
    const notas = [
      acima ? "Acima do seu orçamento." : "",
      doMes.centavos === r.referencia.centavos ? "" : `O destaque do roteiro, sem mês definido, é ${r.referencia.texto}.`,
    ];
    return {
      texto: doMes.texto,
      nota: `referência editorial para ${MESES[mes - 1]}, saindo de ${rotuloCidade(ORIGEM_REFERENCIA)}`,
      extra: notas.filter(Boolean).join(" "),
      acima,
    };
  }
  const extra = doMes ? `Em ${MESES[doMes.mes - 1]}, a referência do roteiro é ${doMes.texto}${acima ? ", acima do seu orçamento" : ""}.` : "";
  return { texto: r.referencia.texto, nota: r.referencia.nota, extra, acima };
}

function linkVoo(r, origem) {
  if (r.mesmaCidade) return `<a class="btn btn-green" href="${e(r.hrefGuia)}" aria-label="${e(`Ler roteiro: ${r.nome}`)}">Ler roteiro →</a>`;
  return (
    `<a class="btn btn-green" href="${e(r.hrefVoo)}" aria-label="${e(`Ver passagens para ${r.aeroporto.rotulo}, roteiro ${r.nome}`)}" data-evento="saida" data-local="explorar" data-alvo="voo:${e(origem)}-${e(r.aeroporto.iata)}">` +
    `Ver passagens para ${e(r.aeroporto.rotulo)}&nbsp;→</a>`
  );
}

function linkOferta(r, conteudo, classe = "") {
  return (
    `<a${classe ? ` class="${classe}"` : ""} href="${e(r.oferta.href)}" data-evento="guia-oferta" data-local="explorar" data-alvo="${e(r.oferta.id)}">` +
    `${conteudo}</a>`
  );
}

function detalheDaOferta(o) {
  return [`saindo de ${o.origemRotulo}`, o.datas, o.cia].filter(Boolean).join(" · ");
}

function tituloDaOferta(o) {
  if (o.soConsulta) return `Consulta de preço${o.idaNoMes === false && o.mesDaIda ? ` em ${MESES[o.mesDaIda - 1]}` : ""}`;
  if (o.idaNoMes !== false) return "Oferta no ar";
  return o.mesDaIda ? `Oferta em ${MESES[o.mesDaIda - 1]}` : "Oferta sem mês informado";
}

/** Diz por que uma consulta de preço, ou a oferta de outro mês, não mexe na busca. */
function avisoForaDaBusca(o, mes) {
  if (o.soConsulta) {
    const quando = /^\d{4}-\d{2}-\d{2}$/.test(o.fontePrecoEm) ? ` em ${o.fontePrecoEm.split("-").reverse().join("/")}` : "";
    const visto = o.fontePreco ? `Preço visto no ${o.fontePreco}${quando}, sem` : "Sem";
    return `${visto} reserva confirmada no parceiro: não conta no orçamento nem na ordem desta busca.`;
  }
  return o.idaNoMes === false ? `Não é uma oferta para ${MESES[mes - 1]}: não conta no orçamento nem na ordem desta busca.` : "";
}

const AVISO_ERRO = "Preço abaixo do normal por engano da companhia: ela pode cancelar.";

function avisoMesmaCidade(r) {
  return r.aeroporto.maisProximo
    ? `Mesma cidade de saída: ${r.aeroporto.rotulo} já é o aeroporto usado neste roteiro. Daí em diante, o caminho é por terra.`
    : "Mesma cidade de saída: você já está nesta cidade.";
}

// ---- Cartão -----------------------------------------------------------------------

function linkComparar(r, filtros) {
  const marcado = filtros.comparar.includes(r.id);
  if (!marcado && filtros.comparar.length >= MAX_COMPARAR) {
    return `<span class="exp-link exp-link--parado">Comparação cheia (${MAX_COMPARAR} destinos)</span>`;
  }
  const lista = marcado ? filtros.comparar.filter((id) => id !== r.id) : [...filtros.comparar, r.id];
  const texto = marcado ? "Tirar da comparação" : "Comparar";
  return (
    `<a class="exp-link" href="${e(hrefExplorar(filtros, { comparar: lista }))}" data-exp-nav data-exp-${marcado ? "tira" : "poe"}="${e(r.id)}" data-exp-foco="comparar-${e(r.id)}" ` +
    `aria-label="${e(`${texto}: ${r.nome}`)}">${texto}</a>`
  );
}

function cartaoHtml(r, filtros) {
  const o = r.oferta;
  const ref = referenciaVisivel(r, filtros.mes);
  const dado = (rotulo, valor) => (valor ? `<dt>${rotulo}</dt><dd>${e(valor)}</dd>` : "");
  return (
    `<li><article class="exp-card${filtros.comparar.includes(r.id) ? " exp-card--marcado" : ""}">` +
    `<div class="exp-media">` +
    resilientImg(r.foto.src, r.foto.alt, r.nome, "media-img", 900, false, "", false, TAMANHOS_CARTAO) +
    (r.foto.credito
      ? `<a class="exp-credito" href="${e(r.foto.creditoHref)}" target="_blank" rel="noopener nofollow">${e(r.foto.credito)}</a>`
      : "") +
    `</div>` +
    `<div class="exp-corpo">` +
    `<p class="exp-tag">${e(r.categoria)} · ${e(r.regiao)}</p>` +
    `<h3>${e(r.nome)}</h3>` +
    seloEpoca(r, filtros.mes) +
    `<p class="exp-preco"><strong>${e(ref.texto)}</strong><span>${e(ref.nota)}</span>` +
    (ref.extra ? `<span class="exp-no-mes${ref.acima ? " exp-acima" : ""}">${e(ref.extra)}</span>` : "") +
    `</p>` +
    (o
      ? linkOferta(
          r,
          `<strong>${e([tituloDaOferta(o), o.precoTexto].filter(Boolean).join(": "))} →</strong>` +
            e([detalheDaOferta(o), avisoForaDaBusca(o, filtros.mes), o.erroDeTarifa ? AVISO_ERRO : ""].filter(Boolean).join(". ")),
          "exp-oferta"
        )
      : "") +
    `<dl class="exp-dados">` +
    dado(`Voo de ${e(rotuloCidade(ORIGEM_REFERENCIA))}`, r.voo.texto) +
    dado("Aeroporto mais próximo", r.aeroporto.maisProximo ? r.aeroporto.rotulo : "") +
    dado("Onde ficar", r.base) +
    `</dl>` +
    `<div class="exp-pe">` +
    `<p class="exp-fino">${r.mesmaCidade ? e(avisoMesmaCidade(r)) : `Datas sugeridas: ${e(r.datas.rotulo)}. Você pode trocar no site do parceiro.`}</p>` +
    linkVoo(r, filtros.origem) +
    `<div class="exp-links">` +
    (r.mesmaCidade ? "" : `<a class="exp-link" href="${e(r.hrefGuia)}" aria-label="${e(`Ler roteiro: ${r.nome}`)}">Ler roteiro</a>`) +
    linkComparar(r, filtros) +
    `</div></div></div></article></li>`
  );
}

// ---- Comparação --------------------------------------------------------------------

function comparacaoHtml(destinos, filtros) {
  if (destinos.length < 2) return "";
  const linha = (rotulo, celula) =>
    `<tr><th scope="row">${e(rotulo)}</th>${destinos.map((r) => `<td>${celula(r)}</td>`).join("")}</tr>`;
  const detalhe = (texto) => (texto ? `<small>${e(texto)}</small>` : "");
  return (
    `<section class="exp-comparar" id="comparacao" aria-labelledby="exp-comparar-h">` +
    `<h2 class="exp-h2" id="exp-comparar-h">Comparação lado a lado</h2>` +
    `<div class="exp-rolagem" role="region" aria-labelledby="exp-comparar-h" tabindex="0">` +
    `<table class="exp-tabela"><thead><tr><th scope="col">Destino</th>` +
    destinos.map((r) => `<th scope="col">${e(r.nome)}</th>`).join("") +
    `</tr></thead><tbody>` +
    linha("Melhor época", (r) => {
      const noMes = filtros.mes ? `${r.naMelhorEpoca ? "Boa época" : "Fora da melhor época"} em ${MESES[filtros.mes - 1]}` : "";
      return e(r.epoca.texto) + detalhe(noMes);
    }) +
    linha("Referência de passagem", (r) => {
      const ref = referenciaVisivel(r, filtros.mes);
      return `<strong>${e(ref.texto)}</strong>${detalhe(ref.nota)}${detalhe(ref.extra)}`;
    }) +
    linha("Duração do roteiro", (r) => e(r.duracao.texto)) +
    linha(`Voo de ${rotuloCidade(ORIGEM_REFERENCIA)}`, (r) => e(r.voo.texto)) +
    linha("Onde ficar", (r) => e(r.base)) +
    linha("Oferta no ar", (r) =>
      r.oferta
        ? linkOferta(r, `${e([r.oferta.soConsulta ? "Consulta" : "", r.oferta.precoTexto].filter(Boolean).join(": ") || "Ver oferta")} →`) +
          detalhe(detalheDaOferta(r.oferta)) +
          detalhe(avisoForaDaBusca(r.oferta, filtros.mes)) +
          (r.oferta.erroDeTarifa ? detalhe(AVISO_ERRO) : "")
        : "Nenhuma no momento"
    ) +
    linha("Roteiro completo", (r) => `<a href="${e(r.hrefGuia)}" aria-label="${e(`Ler roteiro: ${r.nome}`)}">Ler roteiro</a>`) +
    linha("Passagem", (r) => linkVoo(r, filtros.origem) + detalhe(r.mesmaCidade ? avisoMesmaCidade(r) : `Datas sugeridas: ${r.datas.rotulo}`)) +
    `</tbody></table></div>` +
    `<div class="exp-comparar-acoes">` +
    `<button type="button" class="btn btn-ghost btn-ghost--claro" data-exp-copiar="${e(hrefExplorar(filtros))}" hidden>Copiar link da comparação</button>` +
    `<a class="exp-limpar" href="${e(hrefExplorar(filtros, { comparar: [] }))}" data-exp-nav data-exp-tira="*">Limpar comparação</a>` +
    `<span role="status" data-exp-copiado></span>` +
    `</div></section>`
  );
}

function barraHtml(destinos, filtros) {
  if (!destinos.length) return "";
  const nomes = destinos.map((r) => r.nome).join(", ");
  return (
    `<div class="exp-barra no-print" role="group" aria-label="Destinos na comparação">` +
    `<p><strong>Na comparação: ${destinos.length} de ${MAX_COMPARAR}</strong> <span>${e(nomes)}</span></p>` +
    (destinos.length > 1
      ? `<a class="exp-link" href="#comparacao">Ver lado a lado</a>`
      : `<span class="exp-link exp-link--parado">Escolha mais um destino</span>`) +
    `<a class="exp-link" href="${e(hrefExplorar(filtros, { comparar: [] }))}" data-exp-nav data-exp-tira="*">Limpar</a>` +
    `</div>`
  );
}

// ---- Página --------------------------------------------------------------------------

function contagem({ total, filtros }) {
  const n = total === 1 ? "1 destino" : `${total} destinos`;
  const partes = [
    filtros.mes ? `em ${MESES[filtros.mes - 1]}` : "",
    filtros.orcamento ? `com referência ou oferta até ${reais(filtros.orcamento)}` : "",
  ].filter(Boolean);
  return [n, ...partes].join(" ");
}

/** Que preço o orçamento usou. Sem isso, a lista parece prometer mais do que sabe. */
function regraDoOrcamento({ mes, orcamento }) {
  if (!orcamento) return "";
  return mes
    ? `Orçamento comparado com a referência de ${MESES[mes - 1]}. Oferta só conta se sair da sua cidade e a ida for em ${MESES[mes - 1]}.`
    : "Sem mês escolhido, o orçamento é comparado com o preço em destaque do roteiro, que costuma ser o de um mês barato. Oferta só conta se sair da sua cidade.";
}

function saidaHtml(consulta) {
  const { filtros, resultados, comparacao, aviso } = consulta;
  const soVoo = "O tempo é o do voo saindo de São Paulo (GRU). Quando o roteiro não informa esse tempo, o destino fica no fim da lista.";
  return (
    (aviso ? `<p class="exp-aviso" role="alert">${e(aviso)}</p>` : "") +
    (filtros.origem !== ORIGEM_REFERENCIA
      ? `<p class="exp-nota exp-nota--origem">Cidade de saída: ${e(rotuloCidade(filtros.origem))}. O botão de passagens já usa essa cidade, mas o preço de referência e o tempo de voo continuam sendo os de ${e(rotuloCidade(ORIGEM_REFERENCIA))}.</p>`
      : "") +
    comparacaoHtml(comparacao, filtros) +
    `<h2 class="exp-h2 exp-h2--lista">Destinos</h2>` +
    (filtros.orcamento ? `<p class="exp-fino">${e(regraDoOrcamento(filtros))}</p>` : "") +
    (filtros.ordenar === "voo-curto" ? `<p class="exp-fino">${soVoo}</p>` : "") +
    (resultados.length
      ? `<ul class="exp-grid">${resultados.map((r) => cartaoHtml(r, filtros)).join("")}</ul>`
      : `<div class="exp-vazio"><p>Nenhum dos nossos ${CATALOGO.length} roteiros combina com esses filtros. Aumente o orçamento, troque o mês ou ` +
        `<a data-exp-manter="origem,comparar" href="${e(hrefExplorar({ origem: filtros.origem, comparar: filtros.comparar }))}" data-exp-nav>veja todos os destinos</a>.</p></div>`) +
    barraHtml(comparacao, filtros)
  );
}

/** @param {object} consulta o que consultarExplorador() devolve */
export function renderExplorePage(consulta) {
  const referencia = rotuloCidade(ORIGEM_REFERENCIA);
  const body =
    `<main id="conteudo" tabindex="-1"><section class="wrap map-head" data-explorar>` +
    `<p class="breadcrumb"><a href="/">Início</a> · <span>Onde ir</span></p>` +
    `<h1 class="map-title">Onde ir com o seu orçamento</h1>` +
    `<p class="map-sub">Diga o mês, quanto quer gastar na passagem e de onde sai. Compare até ${MAX_COMPARAR} destinos lado a lado.</p>` +
    `<div class="exp-nota"><p><strong>Os preços daqui são referências dos nossos roteiros, saindo de ${e(referencia)}.</strong> Não são tarifas ao vivo.</p>` +
    `<p>O botão “Ver passagens” abre a página de saída do Aonde. De lá você segue para o parceiro, que mostra o preço do dia.</p></div>` +
    `<div data-exp-painel>${filtrosHtml(consulta)}</div>` +
    `<p class="exp-conta" role="status" aria-live="polite" tabindex="-1" data-exp-conta>${e(contagem(consulta))}</p>` +
    `<div class="exp-saida" data-exp-saida>${saidaHtml(consulta)}</div>` +
    `</section></main>` +
    siteFooter();
  return htmlDocument({
    title: "Onde ir: destinos por mês e orçamento · Aonde",
    description: `Escolha o destino pelo mês, pelo orçamento e pela cidade de saída. Compare ${CATALOGO.length} roteiros pelo Brasil e América do Sul e veja as passagens.`,
    body,
    script: `${scriptExplorar()}\n${sharedEnhancementScript()}`,
    // Um endereço só para os buscadores: as combinações de filtro são a mesma página.
    canonical: "/explorar",
    jsonld: [
      buildBreadcrumbList([
        { name: "Início", url: "/" },
        { name: "Onde ir", url: "/explorar" },
      ]),
    ],
  });
}

function scriptExplorar() {
  return `(function(){
  var raiz=document.querySelector('[data-explorar]');
  if(!raiz||!window.fetch||!window.DOMParser||!window.URLSearchParams)return;
  var painel=raiz.querySelector('[data-exp-painel]');
  var saida=raiz.querySelector('[data-exp-saida]');
  var conta=raiz.querySelector('[data-exp-conta]');
  var ORDEM=['origem','mes','orcamento','escopo','estilo','ordenar','soMelhorEpoca','comparar'];
  var PADRAO={origem:'${ORIGEM_REFERENCIA}',escopo:'todos',ordenar:'recomendado'};
  var vez=0;
  // barra: o endereço na barra do navegador. pedido: o último que a pessoa pediu,
  // que pode ainda estar a caminho. Todo clique parte do pedido, não do que está
  // desenhado; senão, o segundo clique rápido apagaria o primeiro.
  var barra=location.pathname+location.search;
  var pedido=comLista(barra);
  function estado(href){
    var f={};
    new URLSearchParams(href.split('?')[1]||'').forEach(function(v,k){f[k]=v;});
    return f;
  }
  // O mesmo formato de hrefExplorar(): sem o que é padrão, sempre na mesma ordem.
  function endereco(f){
    var q=ORDEM.filter(function(k){return f[k]&&f[k]!==PADRAO[k];})
      .map(function(k){return k+'='+encodeURIComponent(f[k]).replace(/%2C/g,',');});
    return '/explorar'+(q.length?'?'+q.join('&'):'');
  }
  function igual(a,b){return endereco(estado(a))===endereco(estado(b));}
  // A comparação que vale é a que o servidor aceitou, guardada no formulário.
  function comLista(href){
    var f=estado(href);
    f.comparar=painel.querySelector('[name="comparar"]').value;
    return endereco(f);
  }
  function mostraCopiar(){
    var b=raiz.querySelector('[data-exp-copiar]');
    if(b)b.hidden=false;
  }
  function porFoco(chave){return chave?saida.querySelector('[data-exp-foco="'+chave+'"]'):0;}
  // Busca a página do novo endereço e troca filtros, contagem e resultados.
  // Se a mudança veio do formulário, ele fica como está para não perder o foco.
  function vai(href,doForm,semHistorico){
    var minha=++vez;
    pedido=href;
    raiz.setAttribute('aria-busy','true');
    fetch(href,{headers:{Accept:'text/html'}})
      .then(function(r){if(!r.ok)throw new Error('falha');return r.text();})
      .then(function(html){
        if(minha!==vez)return;
        // Voltar/Avançar: a barra já mudou de novo, e outro popstate vem aí.
        if(semHistorico&&location.pathname+location.search!==href)return;
        var doc=new DOMParser().parseFromString(html,'text/html');
        var ativo=document.activeElement;
        var dentro=saida.contains(ativo)||(!doForm&&painel.contains(ativo));
        var chave=ativo&&ativo.getAttribute?ativo.getAttribute('data-exp-foco'):'';
        var antes=ativo&&chave?ativo.getBoundingClientRect().top:0;
        if(doForm){
          var limpar=doc.querySelector('[data-exp-limpar]');
          var aqui=painel.querySelector('[data-exp-limpar]');
          aqui.hidden=limpar.hidden;
          aqui.setAttribute('href',limpar.getAttribute('href'));
          painel.querySelector('[name="comparar"]').value=doc.querySelector('[name="comparar"]').value;
        }else painel.innerHTML=doc.querySelector('[data-exp-painel]').innerHTML;
        saida.innerHTML=doc.querySelector('[data-exp-saida]').innerHTML;
        conta.textContent=doc.querySelector('[data-exp-conta]').textContent;
        raiz.removeAttribute('aria-busy');
        mostraCopiar();
        pedido=comLista(href);
        if(!semHistorico&&!igual(href,barra)){
          history.pushState({},'',href);
          barra=href;
        }
        if(!dentro)return;
        // A tabela entra acima dos cartões: compensa a rolagem para o cartão
        // em que a pessoa clicou não fugir da tela.
        var mesmo=porFoco(chave);
        if(mesmo){
          mesmo.focus({preventScroll:true});
          window.scrollBy(0,mesmo.getBoundingClientRect().top-antes);
        }else conta.focus();
      })
      .catch(function(){if(minha===vez)location.assign(href);});
  }
  // Pedido igual ao que já está na tela, ou a caminho, não busca de novo.
  function pede(href,doForm){if(!igual(href,pedido))vai(href,doForm);}
  function enderecoDoForm(form){
    var f={};
    new FormData(form).forEach(function(v,k){f[k]=v;});
    f.comparar=estado(pedido).comparar;
    return endereco(f);
  }
  function enderecoDoLink(a){
    var f=estado(pedido);
    var manter=a.getAttribute('data-exp-manter');
    var poe=a.getAttribute('data-exp-poe');
    var tira=a.getAttribute('data-exp-tira');
    if(manter){
      manter=manter.split(',');
      ORDEM.forEach(function(k){if(manter.indexOf(k)<0)delete f[k];});
      limpaForm(manter);
    }
    var lista=(f.comparar||'').split(',').filter(function(id){return id&&id!==tira&&tira!=='*';});
    if(poe&&lista.indexOf(poe)<0&&lista.length<${MAX_COMPARAR})lista.push(poe);
    f.comparar=lista.join(',');
    return endereco(f);
  }
  // O formulário acompanha na hora: a próxima mudança nele é lida inteira.
  function limpaForm(manter){
    [].forEach.call(painel.querySelector('[data-exp-form]').elements,function(c){
      if(!c.name||c.type==='hidden'||manter.indexOf(c.name)>=0)return;
      var padrao=PADRAO[c.name]||'';
      if(c.type==='checkbox')c.checked=false;
      else if(c.type==='radio')c.checked=c.value===padrao;
      else c.value=padrao;
    });
  }
  raiz.addEventListener('change',function(ev){
    var form=ev.target.closest('[data-exp-form]');
    if(form)pede(enderecoDoForm(form),true);
  });
  raiz.addEventListener('submit',function(ev){
    ev.preventDefault();
    pede(enderecoDoForm(ev.target),true);
    conta.scrollIntoView({block:'center'});
  });
  raiz.addEventListener('click',function(ev){
    var copiar=ev.target.closest('[data-exp-copiar]');
    if(copiar){
      var link=location.origin+copiar.getAttribute('data-exp-copiar');
      var fala=raiz.querySelector('[data-exp-copiado]');
      var manual=function(){window.prompt('Copie o link da comparação:',link);};
      if(navigator.clipboard)navigator.clipboard.writeText(link).then(function(){fala.textContent='Link copiado.';},manual);
      else manual();
      return;
    }
    var a=ev.target.closest('a[data-exp-nav]');
    if(!a||ev.button||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;
    ev.preventDefault();
    pede(enderecoDoLink(a));
  });
  window.addEventListener('popstate',function(){
    var href=location.pathname+location.search;
    // Só a âncora mudou ("Ver lado a lado"): os resultados são os mesmos.
    if(href===barra)return;
    barra=href;
    // Busca mesmo que seja o que está na tela: é o que descarta o pedido anterior.
    vai(href,false,true);
  });
  mostraCopiar();
})();`;
}
