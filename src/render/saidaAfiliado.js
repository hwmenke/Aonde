// Construtor unico do caminho de saida para o parceiro (/saida/voo).
//
// Antes havia tres montagens (htmlRenderer, revista, rotasEvergreen), e so
// algumas passavam `pagina` — a metrica norte (cliques / semana) perdia a
// origem do clique. Aqui o href leva origem, destino, datas e atribuicao
// fechada (pagina + local). Sem preco inventado, sem urgencia.
//
// O marker / wrap tp.media continua em /saida (exitFlight + server). Este
// modulo so monta o caminho INTERNO, com ganchos de evento no HTML.

import { escapeHtml } from "./texto.js";
import { datasSugeridas } from "../flights/consulta.js";
import { diaProduto } from "../offerDeparture.js";

const ISO_DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
const IATA = /^[A-Z]{3}$/;
const PAGINA_RE = /^\/[A-Za-z0-9/_-]{0,80}$/;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Superficies de CTA que o JSONL e os data-local aceitam. Fechado de proposito. */
export const LOCAIS_SAIDA = Object.freeze([
  "home",
  "feed",
  "oferta",
  "rota",
  "guia",
  "barra",
  "resultados",
  "lista",
]);

const LOCAIS = new Set(LOCAIS_SAIDA);
const EVENTOS = new Set(["saida", "parceiro", "guia-oferta", "busca"]);

function iata(valor) {
  const s = String(valor || "").trim().toUpperCase();
  return IATA.test(s) ? s : "";
}

function inteiroOpcional(valor, min, max) {
  if (valor === undefined || valor === null || String(valor).trim() === "") return "";
  const n = Number(valor);
  if (!Number.isInteger(n) || n < min || n > max) return "";
  return String(n);
}

/** "Salvador (SSA)" → "SSA". Sem codigo, "". */
export function iataDeDestName(destName) {
  const m = /\(([A-Za-z]{3})\)/.exec(String(destName || ""));
  return m ? m[1].toUpperCase() : "";
}

export function localSaidaValido(local) {
  return typeof local === "string" && LOCAIS.has(local);
}

export function paginaSaidaValida(pagina) {
  return typeof pagina === "string" && PAGINA_RE.test(pagina);
}

/**
 * /saida/voo com atribuicao estruturada.
 * Parametros desconhecidos ou ilegais sao omitidos — nunca chuta data, IATA
 * ou pagina. Origem e destino iguais devolvem "".
 */
export function hrefSaidaVoo({
  origem,
  destino,
  ida,
  volta,
  adultos,
  criancas,
  bebes,
  pagina,
  local,
} = {}) {
  const o = iata(origem);
  const d = iata(destino);
  if (!o || !d || o === d) return "";
  const params = new URLSearchParams({ origem: o, destino: d });
  if (ISO_DIA.test(String(ida || ""))) params.set("ida", ida);
  if (ISO_DIA.test(String(volta || ""))) params.set("volta", volta);
  const ad = inteiroOpcional(adultos, 1, 9);
  if (ad) params.set("adultos", ad);
  const cr = inteiroOpcional(criancas, 1, 9);
  if (cr) params.set("criancas", cr);
  const bb = inteiroOpcional(bebes, 1, 9);
  if (bb) params.set("bebes", bb);
  if (paginaSaidaValida(pagina)) params.set("pagina", pagina);
  if (localSaidaValido(local)) params.set("local", local);
  return `/saida/voo?${params}`;
}

/**
 * Busca sugerida (ida +7d / volta +7d a partir de hoje) com atribuicao.
 * Usada nas rotas evergreen e nos CTAs dos guias, que nao tem tarifa propria.
 */
export function hrefSaidaSugerida({ origem, destino, hoje, pagina, local } = {}) {
  const dia = diaProduto(hoje || new Date());
  const { ida, volta } = datasSugeridas(dia);
  return hrefSaidaVoo({ origem, destino, ida, volta, pagina, local });
}

/** CTA de um guia editorial (origem GRU, destino do destName). */
export function hrefSaidaDoGuia(guide, { hoje, local = "guia", pagina } = {}) {
  if (!guide) return "";
  const destino = iataDeDestName(guide.opt && guide.opt.destName);
  if (!destino) return "";
  const path = paginaSaidaValida(pagina) ? pagina : guide.id ? `/guias/${guide.id}` : "";
  return hrefSaidaSugerida({
    origem: "GRU",
    destino,
    hoje,
    pagina: path,
    local,
  });
}

/** data-evento / data-local / data-alvo — so valores da lista fechada. */
export function attrsCliqueHtml({ evento = "saida", local, alvo } = {}) {
  const ev = EVENTOS.has(evento) ? evento : "";
  const loc = localSaidaValido(local) ? local : "";
  const al = alvo === undefined || alvo === null ? "" : String(alvo);
  if (!ev || !loc || !/^[A-Za-z0-9:_-]{0,80}$/.test(al)) return "";
  return (
    ` data-evento="${escapeHtml(ev)}" data-local="${escapeHtml(loc)}"` +
    (al ? ` data-alvo="${escapeHtml(al)}"` : "")
  );
}

/** "2027-02-10" → "10 fev". Sem ano: a pílula cabe no CTA. */
export function dataCurtaSaida(iso, { comAno = false } = {}) {
  const m = ISO_DIA.exec(String(iso || ""));
  if (!m) return "";
  const dia = Number(m[3]);
  const mes = MESES[Number(m[2]) - 1];
  if (!mes) return "";
  return comAno ? `${dia} ${mes} ${m[1]}` : `${dia} ${mes}`;
}

/** "10 fev – 17 fev" a partir de ida/volta ISO. */
export function janelaDatasTexto(ida, volta) {
  const a = dataCurtaSaida(ida);
  const b = dataCurtaSaida(volta);
  if (a && b) return `${a} – ${b}`;
  return a || b || "";
}

/**
 * Pílulas de valor ao lado do CTA. So o que a oferta (ou a busca sugerida)
 * realmente traz: janela de datas, direto/paradas, economia vs média.
 */
export function pillsValorHtml({
  datas = "",
  paradas = "",
  economia = "",
  media = "",
  janela = "",
} = {}) {
  const itens = [];
  const quando = janela || datas;
  if (quando) itens.push(["data", quando]);
  if (paradas) itens.push(["voo", paradas]);
  if (economia) itens.push(["economia", `${economia} abaixo da média`]);
  else if (media) itens.push(["media", `média da rota ${media}`]);
  if (!itens.length) return "";
  return (
    `<ul class="of-valor-pills">` +
    itens
      .map(
        ([tipo, texto]) =>
          `<li class="of-pill of-pill--${escapeHtml(tipo)}">${escapeHtml(texto)}</li>`
      )
      .join("") +
    `</ul>`
  );
}

/**
 * Barra fixa de reserva (celular). Reusa as classes da barra dos roteiros
 * para o CSS existente valer em /voos e /guias sem duplicar folha.
 */
export function barraReservaHtml({
  href,
  rotulo,
  titulo,
  sub = "",
  seletor = "",
  depois = false,
  evento = "saida",
  local = "barra",
  alvo = "",
  nofollow = true,
} = {}) {
  if (!href || !rotulo) return "";
  const titId = "reserva-sticky-titulo";
  const depoisAttr = depois ? " data-barra-depois" : "";
  const seletorAttr = seletor ? ` data-barra-fixa="${escapeHtml(seletor)}"` : "";
  const rel = nofollow ? ' rel="nofollow"' : "";
  return (
    `<aside class="guia-sticky-cta"${seletorAttr}${depoisAttr} aria-labelledby="${titId}">` +
    `<p class="guia-sticky-cta-tit" id="${titId}"><span class="guia-sticky-cta-nome">${escapeHtml(titulo || "Preço atual no parceiro")}</span>` +
    (sub ? `<span class="guia-sticky-cta-sub">${escapeHtml(sub)}</span>` : "") +
    `</p>` +
    `<a class="guia-sticky-cta-link btn btn-green" href="${escapeHtml(href)}"${rel}${attrsCliqueHtml({
      evento,
      local,
      alvo,
    })}>${escapeHtml(rotulo)}</a>` +
    `</aside>`
  );
}
