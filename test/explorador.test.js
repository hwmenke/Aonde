// /explorar: leitura dos roteiros, datas sugeridas, filtros, comparação,
// página, API e o caminho até a saída rastreada.
//
// `hoje` é sempre injetado nos testes de domínio e de página: nada aqui vence
// com o calendário.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import {
  CATALOGO,
  ESTILOS,
  ORIGENS,
  consultarExplorador,
  hrefExplorar,
  hrefSaidaVoo,
  mesesDaEpoca,
  precoEmCentavos,
  rotuloDatas,
  rotuloDosMeses,
  sugerirDatasParaMes,
} from "../src/render/explorador.js";
import { renderExplorePage } from "../src/render/exploradorHtml.js";
import { renderHomePage, renderGuidesIndexPage, renderOfferPage } from "../src/render/htmlRenderer.js";
import { GUIDE_LIST, OFFERS } from "../src/render/aondeContent.js";
import { cidadeDoIata } from "../src/render/aeroportos.js";
import { eventoPermitido, resetarEventosMemoria } from "../src/analytics/events.js";
import { ofertaEncerrada } from "../src/offerDeparture.js";
import { toOffer } from "../src/offerAdapter.js";
import { moedaDaOferta, viagemAindaVale } from "../src/offers/elegibilidade.js";
import { upsert } from "../src/store/offersStore.js";
import { recordPrices } from "../src/store/priceHistory.js";
import { fixaRelogio } from "../scripts/test-support/relogio.js";
import { pageStyles } from "../src/render/estilos.js";
import { createServer } from "../src/server.js";

const HOJE = "2026-12-26";

const consultar = (params = {}, opts = {}) => consultarExplorador(params, { hoje: HOJE, offers: [], ...opts });
const pagina = (params, opts) => renderExplorePage(consultar(params, opts));
const ids = (consulta) => consulta.resultados.map((r) => r.id);
const achar = (consulta, id) => consulta.resultados.find((r) => r.id === id);

const oferta = (extra = {}) => ({
  id: "gru-ssa-teste", origem: "GRU", destino: "SSA", cidade: "Salvador", preco: "R$ 700",
  cia: "Azul", datas: "10–17 mar", ida: "2027-03-10", publicadoEm: "2026-12-20T00:00:00Z", ...extra,
});

/** Só o conteúdo principal, sem scripts nem estilos: o que a pessoa lê. */
function principal(html) {
  return html.slice(html.indexOf("<main"), html.indexOf("</main>")).replaceAll("&amp;", "&").replaceAll("&#39;", "'");
}
const textoVisivel = (html) => principal(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

// ---- Catálogo -------------------------------------------------------------

test("os 22 roteiros têm aeroporto conhecido, preço, meses, duração e estilo", () => {
  assert.equal(GUIDE_LIST.length, 22);
  assert.deepEqual(CATALOGO.map((d) => d.id), GUIDE_LIST.map((g) => g.id));
  const estilos = new Set(ESTILOS.map((item) => item.id));
  for (const d of CATALOGO) {
    const guia = GUIDE_LIST.find((g) => g.id === d.id);
    assert.match(d.aeroporto.iata, /^[A-Z]{3}$/, d.id);
    assert.ok(cidadeDoIata(d.aeroporto.iata), `${d.id}: aeroporto sem cidade`);
    assert.ok(d.referencia.centavos > 0, `${d.id}: sem preço`);
    assert.equal(d.referencia.texto, guia.preco);
    assert.match(d.referencia.nota, /referência editorial saindo de São Paulo \(GRU\)/);
    assert.equal(d.referenciaPorMes.length, 12, d.id);
    assert.ok(d.epoca.meses.length > 0, `${d.id}: sem meses`);
    assert.ok(d.epoca.meses.every((m) => Number.isInteger(m) && m >= 1 && m <= 12), d.id);
    assert.equal(new Set(d.epoca.meses).size, d.epoca.meses.length, `${d.id}: mês repetido`);
    assert.ok(d.estilos.length && d.estilos.every((s) => estilos.has(s)), d.id);
    assert.ok(d.voo.texto && d.duracao.texto && d.base && d.foto.src && d.regiao, d.id);
  }
});

test("o aeroporto é o mesmo da referência de preço do roteiro", () => {
  // `opt.destName` diz para onde é o preço: "Porto Alegre (POA)", "(via CJC)".
  for (const g of GUIDE_LIST) {
    const codigo = /\b([A-Z]{3})\)/.exec(g.opt.destName)[1];
    assert.equal(CATALOGO.find((d) => d.id === g.id).aeroporto.iata, codigo, g.id);
  }
});

test("aeroporto em outra cidade é avisado; destino com aeroporto próprio não", () => {
  const proximo = (id) => CATALOGO.find((d) => d.id === id).aeroporto.maisProximo;
  for (const id of ["portodegalinhas", "gramado", "ouropreto", "paraty", "bonito", "jeri"]) assert.equal(proximo(id), true, id);
  for (const id of ["salvador", "rio", "noronha", "manaus", "cusco"]) assert.equal(proximo(id), false, id);
});

test("exterior é só Argentina, Chile, Peru e Uruguai", () => {
  assert.deepEqual(
    CATALOGO.filter((d) => d.escopo === "internacional").map((d) => d.id).sort(),
    ["atacama", "bariloche", "buenosaires", "cusco", "montevideu"]
  );
});

test("mesesDaEpoca lê intervalos, viradas de ano, listas e notas", () => {
  const casos = [
    ["set a mar (menos chuva)", [9, 10, 11, 12, 1, 2, 3]],
    ["set a mar (mar calmo, pouca chuva)", [9, 10, 11, 12, 1, 2, 3]],
    ["abr–jun e ago–out", [4, 5, 6, 8, 9, 10]],
    ["julho a setembro", [7, 8, 9]],
    ["março a maio", [3, 4, 5]],
    ["dez a mar", [12, 1, 2, 3]],
    ["abr, mai, set e out", [4, 5, 9, 10]],
    ["abr a out, águas mais claras", [4, 5, 6, 7, 8, 9, 10]],
    ["jul–fev (vento p/ kite jul–jan)", [7, 8, 9, 10, 11, 12, 1, 2]],
    ["inverno (jun–ago) e Natal Luz", [6, 7, 8, 11, 12]],
    ["ano todo (evite feriados)", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]],
    ["águas mais claras", []],
    ["", []],
  ];
  for (const [texto, esperado] of casos) assert.deepEqual(mesesDaEpoca(texto), esperado, texto);
});

test("rotuloDosMeses resume a temporada, inclusive na virada do ano", () => {
  assert.equal(rotuloDosMeses([9, 10, 11, 12, 1, 2, 3]), "set–mar");
  assert.equal(rotuloDosMeses([4, 5, 6, 8, 9, 10]), "abr–jun e ago–out");
  assert.equal(rotuloDosMeses([5]), "mai");
  assert.equal(rotuloDosMeses(mesesDaEpoca("ano todo")), "ano todo");
});

test("precoEmCentavos só aceita real", () => {
  assert.equal(precoEmCentavos("R$ 1.680"), 168000);
  assert.equal(precoEmCentavos("R$ 349"), 34900);
  assert.equal(precoEmCentavos("R$ 1.847,50"), 184750);
  for (const ruim of ["USD $268", "$ 268", "", undefined, "R$ abc"]) assert.equal(precoEmCentavos(ruim), null);
});

test("tempo de voo: estrada e último trecho não contam como voo desde São Paulo", () => {
  const minutos = (id) => CATALOGO.find((d) => d.id === id).voo.minutos;
  assert.equal(minutos("rio"), 65);
  assert.equal(minutos("cusco"), 420);
  assert.equal(minutos("ouropreto"), 60, "1h de voo, sem a 1h30 de estrada");
  for (const id of ["lencois", "bonito", "veadeiros", "noronha", "jeri", "chapada"]) assert.equal(minutos(id), null, id);
});

// ---- Datas ------------------------------------------------------------------

const diasEntre = (a, b) => (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000;
const diaDaSemana = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();

test("datas sugeridas: futuras, no mês pedido e com a duração certa, em qualquer dia do ano", () => {
  for (let i = 0; i < 366 * 2; i += 1) {
    const hoje = new Date(Date.UTC(2027, 0, 1 + i, 12)).toISOString().slice(0, 10);
    for (let mes = 1; mes <= 12; mes += 1) {
      const { ida, volta } = sugerirDatasParaMes(mes, 5, hoje);
      const contexto = `hoje ${hoje}, mês ${mes}: ${ida}`;
      assert.equal(Number(ida.slice(5, 7)), mes, contexto);
      assert.ok(diasEntre(hoje, ida) >= 7 && diasEntre(hoje, ida) <= 380, contexto);
      assert.equal(diasEntre(ida, volta), 4, contexto);
    }
  }
});

test("datas sugeridas: quinta ou sexta sempre que o mês ainda permite", () => {
  for (let mes = 1; mes <= 12; mes += 1) assert.ok([4, 5].includes(diaDaSemana(sugerirDatasParaMes(mes, 5, HOJE).ida)));
  // 21 jun 2027 + 7 = 28 (segunda): só restam seg, ter e qua em junho.
  assert.equal(sugerirDatasParaMes(6, 5, "2027-06-21").ida, "2027-06-28");
});

test("datas sugeridas: mês corrente perto do fim passa para o ano seguinte", () => {
  assert.match(sugerirDatasParaMes(12, 5, "2026-12-26").ida, /^2027-12-/);
  assert.match(sugerirDatasParaMes(12, 5, "2026-12-10").ida, /^2026-12-(1[7-9]|2\d)$/);
  assert.match(sugerirDatasParaMes(1, 5, "2026-12-26").ida, /^2027-01-/);
  assert.match(sugerirDatasParaMes(1, 5, "2027-01-28").ida, /^2028-01-/);
});

test("datas sugeridas: viradas de ano e 29 de fevereiro são datas reais", () => {
  assert.deepEqual(sugerirDatasParaMes(12, 10, "2026-12-20"), { ida: "2026-12-31", volta: "2027-01-09" });
  assert.deepEqual(sugerirDatasParaMes(2, 5, "2028-02-20"), { ida: "2028-02-27", volta: "2028-03-02" });
  assert.match(sugerirDatasParaMes(2, 5, "2028-02-29").ida, /^2029-02-/);
});

test("datas sugeridas: mês inválido não vira data; duração inválida vira 5 dias", () => {
  for (const mes of [0, 13, 1.5, "7", undefined]) assert.equal(sugerirDatasParaMes(mes, 5, HOJE), null);
  assert.deepEqual(sugerirDatasParaMes(7, -1, HOJE), sugerirDatasParaMes(7, 5, HOJE));
});

test("rotuloDatas não repete mês nem ano à toa", () => {
  assert.equal(rotuloDatas({ ida: "2027-01-14", volta: "2027-01-18" }), "14 a 18 jan 2027");
  assert.equal(rotuloDatas({ ida: "2027-01-29", volta: "2027-02-02" }), "29 jan a 2 fev 2027");
  assert.equal(rotuloDatas({ ida: "2027-12-30", volta: "2028-01-03" }), "30 dez 2027 a 3 jan 2028");
});

// ---- Consulta ------------------------------------------------------------------

test("sem filtro: 22 destinos, saindo de GRU, com datas dentro da melhor época", () => {
  const c = consultar();
  assert.equal(c.total, 22);
  assert.equal(c.filtros.origem, "GRU");
  assert.equal(c.aviso, "");
  for (const r of c.resultados) {
    assert.equal(r.naMelhorEpoca, null);
    assert.ok(r.epoca.meses.includes(Number(r.datas.ida.slice(5, 7))), r.id);
    assert.equal(r.hrefVoo, hrefSaidaVoo("GRU", r.aeroporto.iata, r.datas));
  }
});

test("mês: quem está na melhor época vem primeiro; os outros continuam marcados", () => {
  const c = consultar({ mes: "7" });
  assert.equal(c.total, 22);
  const marcas = c.resultados.map((r) => r.naMelhorEpoca);
  assert.deepEqual(marcas, [...marcas].sort((a, b) => b - a));
  assert.ok(marcas.includes(true) && marcas.includes(false));
  assert.ok(c.resultados.every((r) => r.datas.ida.startsWith("2027-07-")));
});

test("soMelhorEpoca restringe com mês e avisa sem mês", () => {
  const c = consultar({ mes: "1", soMelhorEpoca: "1" });
  assert.ok(c.total > 0 && c.total < 22);
  assert.ok(c.resultados.every((r) => r.epoca.meses.includes(1)));
  const semMes = consultar({ soMelhorEpoca: "1" });
  assert.equal(semMes.total, 22);
  assert.match(semMes.aviso, /Escolha um mês/);
});

test("orçamento sem mês usa o destaque do roteiro e denuncia o mês que passa do limite", () => {
  const c = consultar({ orcamento: "400" });
  assert.ok(c.total > 0);
  assert.ok(c.resultados.every((r) => r.referencia.centavos <= 40000 && r.precoConsiderado.fonte === "roteiro"));
  const floripa = achar(c, "florianopolis");
  assert.deepEqual(floripa.referenciaNoMes, { mes: 1, centavos: 95000, texto: "R$ 950", acimaDoOrcamento: true });
  const texto = textoVisivel(pagina({ orcamento: "400" }));
  assert.match(texto, /Em janeiro, a referência do roteiro é R\$ 950, acima do seu orçamento/);
  assert.match(texto, /Sem mês escolhido, o orçamento é comparado com o preço em destaque do roteiro/);
});

test("orçamento com mês usa a referência daquele mês, para incluir e para excluir", () => {
  // Jericoacoara: destaque R$ 1.120, março R$ 980.
  const marco = achar(consultar({ mes: "3", orcamento: "1000" }), "jeri");
  assert.deepEqual(marco.precoConsiderado, { centavos: 98000, texto: "R$ 980", fonte: "mes" });
  assert.ok(!ids(consultar({ orcamento: "1000" })).includes("jeri"));
  // Florianópolis: destaque R$ 399, janeiro R$ 950.
  assert.ok(ids(consultar({ orcamento: "900" })).includes("florianopolis"));
  assert.ok(!ids(consultar({ mes: "1", orcamento: "900" })).includes("florianopolis"));
  assert.ok(ids(consultar({ mes: "1", orcamento: "950" })).includes("florianopolis"), "o limite é inclusivo");
  for (let mes = 1; mes <= 12; mes += 1) {
    const esperado = CATALOGO.filter((d) => d.referenciaPorMes[mes - 1] <= 100000).map((d) => d.id).sort();
    assert.deepEqual(ids(consultar({ mes: String(mes), orcamento: "1000" })).sort(), esperado, `mês ${mes}`);
    const precos = consultar({ mes: String(mes), ordenar: "menor-preco" }).resultados.map((r) => r.referenciaNoMes.centavos);
    assert.deepEqual(precos, [...precos].sort((x, y) => x - y), `ordem no mês ${mes}`);
  }
});

test("com mês escolhido, cartão e tabela destacam o preço que o orçamento usou", () => {
  const html = principal(pagina({ mes: "3", orcamento: "1000", comparar: "jeri,buenosaires" }));
  assert.equal(html.split("<strong>R$ 980</strong>").length - 1 >= 2, true, "cartão e tabela");
  const texto = textoVisivel(html + "</main>");
  assert.match(texto, /R\$ 980 referência editorial para março, saindo de São Paulo \(GRU\) O destaque do roteiro, sem mês definido, é R\$ 1\.120\./);
  assert.match(texto, /R\$ 1\.420 referência editorial para março, saindo de São Paulo \(GRU\) Acima do seu orçamento\./);
  assert.match(texto, /Orçamento comparado com a referência de março\. Oferta só conta se sair da sua cidade e a ida for em março/);
});

test("orçamento digitado com ponto ou vírgula sobrevive à ida e volta pelo endereço", () => {
  const casos = {
    "899,99": 899.99, "899.99": 899.99, "899,9": 899.9, "899.9": 899.9, "1.500": 1500, "1500": 1500,
    "R$ 1.500": 1500, "R$ 1.500,50": 1500.5, "1500.50": 1500.5, "0,29": 0.29, "1,15": 1.15, "100.000": 100000,
  };
  for (const [digitado, esperado] of Object.entries(casos)) {
    const { filtros, aviso } = consultar({ orcamento: digitado, comparar: "rio" });
    assert.equal(filtros.orcamento, esperado, digitado);
    assert.equal(aviso, "", digitado);
    const volta = consultar(new URL(hrefExplorar(filtros, { comparar: ["rio", "foz"] }), "http://x").searchParams);
    assert.equal(volta.filtros.orcamento, esperado, `${digitado} se perdeu ao comparar`);
    assert.equal(volta.aviso, "");
  }
  for (let centavos = 1; centavos <= 200_000; centavos += 1997) {
    assert.equal(consultar({ orcamento: String(centavos / 100) }).filtros.orcamento, centavos / 100);
  }
  for (const ruim of ["1.2.3", "1,500", "1500,", "1e3", "100000,01", "-1", "abc"]) {
    const c = consultar({ orcamento: ruim });
    assert.equal(c.filtros.orcamento, "", ruim);
    assert.match(c.aviso, /esse orçamento/, ruim);
  }
  assert.match(principal(pagina({ orcamento: "899,99" })), /name="orcamento" value="899\.99" checked><span>Até R\$ 899,99</);
});

test("estilo e escopo filtram, com ou sem acento", () => {
  assert.deepEqual(ids(consultar({ estilo: "neve" })), ["bariloche"]);
  assert.equal(consultar({ estilo: "História" }).filtros.estilo, "historia");
  for (const { id } of ESTILOS) assert.ok(consultar({ estilo: id }).resultados.every((r) => r.estilos.includes(id)));
  assert.equal(consultar({ escopo: "internacional" }).total, 5);
  assert.equal(consultar({ escopo: "nacional" }).total, 17);
});

test("ordem: menor preço e voo mais curto, com voo desconhecido no fim", () => {
  const precos = consultar({ ordenar: "menor-preco" }).resultados.map((r) => r.referencia.centavos);
  assert.deepEqual(precos, [...precos].sort((a, b) => a - b));
  const minutos = consultar({ ordenar: "voo-curto" }).resultados.map((r) => r.voo.minutos ?? Infinity);
  assert.deepEqual(minutos, [...minutos].sort((a, b) => (a === b ? 0 : a - b)));
});

test("mesma cidade de saída: sem passagem, no fim da lista, com explicação", () => {
  const c = consultar({ origem: "GIG" });
  assert.deepEqual(ids(c).slice(-2).sort(), ["paraty", "rio"]);
  for (const id of ["rio", "paraty"]) {
    const r = achar(c, id);
    assert.equal(r.mesmaCidade, true);
    assert.equal(r.hrefVoo, null);
    assert.equal(r.oferta, null);
  }
  const html = pagina({ origem: "GIG", comparar: "rio,salvador" });
  assert.ok(!principal(html).includes("origem=GIG&destino=GIG"));
  assert.match(textoVisivel(html), /você já está nesta cidade/);
  assert.match(textoVisivel(html), /Rio de Janeiro \(GIG\) já é o aeroporto usado neste roteiro/);
});

test("todas as origens são aceitas e têm cidade", () => {
  assert.equal(ORIGENS.length, 13);
  for (const { iata, rotulo } of ORIGENS) {
    assert.match(rotulo, /^\p{L}[\p{L} ]+ \([A-Z]{3}\)$/u);
    const c = consultar({ origem: iata.toLowerCase() });
    assert.equal(c.filtros.origem, iata);
    assert.equal(c.aviso, "");
  }
});

test("entrada inválida cai no padrão com aviso em português, sem ecoar o que veio", () => {
  const c = consultar({ origem: "<script>", mes: "13", orcamento: "-5", estilo: "xyz", escopo: "lua", ordenar: "abc" });
  assert.deepEqual(c.filtros, {
    origem: "GRU", mes: "", orcamento: "", estilo: "", escopo: "todos", ordenar: "recomendado", soMelhorEpoca: false, comparar: [],
  });
  for (const trecho of [/cidade de saída/, /esse mês/, /esse orçamento/, /esse estilo/, /essa região/, /essa ordem/]) assert.match(c.aviso, trecho);
  assert.ok(!/<script|xyz|lua/.test(c.aviso));
  assert.match(consultar({ origem: "LIS" }).aviso, /São Paulo \(GRU\)/);
  assert.equal(consultar({ orcamento: "0" }).filtros.orcamento, "");
});

test("comparação: sem repetição, no máximo 3, ids desconhecidos fora, filtros não a afetam", () => {
  assert.deepEqual(consultar({ comparar: "rio,RIO, salvador" }).filtros.comparar, ["rio", "salvador"]);
  const muitos = consultar({ comparar: "rio,salvador,noronha,foz" });
  assert.deepEqual(muitos.comparacao.map((r) => r.id), ["rio", "salvador", "noronha"]);
  assert.match(muitos.aviso, /até 3 destinos/);
  const estranho = consultar({ comparar: "rio,constructor,__proto__" });
  assert.deepEqual(estranho.filtros.comparar, ["rio"]);
  assert.match(estranho.aviso, /não existe no nosso catálogo/);
  assert.deepEqual(consultar({ estilo: "neve", comparar: "rio,salvador" }).comparacao.map((r) => r.id), ["rio", "salvador"]);
});

// ---- Ofertas ----------------------------------------------------------------------

test("oferta: a da origem escolhida vence; a de outra cidade aparece com a origem", () => {
  const offers = [oferta({ id: "for-ssa", origem: "FOR", preco: "R$ 300" }), oferta()];
  assert.equal(achar(consultar({}, { offers }), "salvador").oferta.id, "gru-ssa-teste");
  const deRecife = achar(consultar({ origem: "REC" }, { offers }), "salvador").oferta;
  assert.equal(deRecife.id, "for-ssa", "sem oferta da origem, a mais barata");
  assert.equal(deRecife.daSuaOrigem, false);
  assert.match(textoVisivel(pagina({ origem: "REC" }, { offers })), /Oferta no ar: R\$ 300 → saindo de Fortaleza \(FOR\)/);
});

test("oferta que já partiu não aparece, nem quando a data sem ano 'renasce'", () => {
  const some = (extra, hoje = HOJE) =>
    assert.equal(achar(consultar({}, { hoje, offers: [oferta(extra)] }), "salvador").oferta, null);
  some({ datas: "10–17 nov", ida: "2026-11-10" });
  some({ datas: "10–17 nov", ida: undefined });
  some({ status: "rascunho" });
  // Publicada em julho para 10–20 ago de 2026: em março de 2027, o agosto mais
  // próximo já é o de 2027.
  some({ datas: "10–20 ago", ida: undefined, publicadoEm: "2026-07-29T08:15:00Z" }, "2027-03-20");
});

test("a ida com ano manda sobre o texto de datas sem ano", () => {
  const em = (hoje, extra, params = {}) => achar(consultar(params, { hoje, offers: [oferta({ publicadoEm: undefined, ...extra })] }), "salvador").oferta;
  // Em 1º de março, o outubro mais próximo é o do ano anterior.
  for (const ida of ["2027-10-01", "2027-10-01T09:30:00-03:00", "2027-10-01T00:00:00Z"]) {
    assert.equal(em("2027-03-01", { ida, datas: "1–5 out" })?.mesDaIda, 10, ida);
    assert.equal(em("2027-10-01", { ida, datas: "1–5 out" })?.id, "gru-ssa-teste", "no dia da ida ainda vale");
    assert.equal(em("2027-10-02", { ida, datas: "1–5 out" }), null, ida);
  }
  assert.ok(em("2027-03-01", { ida: undefined, dataIda: "2027-10-01", datas: "1–5 out" }));
  assert.ok(em("2027-03-01", { publicadoEm: "2026-10-20T12:00:00Z", ida: "2027-10-01", datas: "1–5 out" }), "vale também com publicação");
  assert.equal(em("2027-03-01", { ida: "2027-02-30", datas: "1–5 out" }), null, "ida impossível não conta como explícita");
  // A página da oferta usa a mesma regra; senão o cartão levaria a "encerrada".
  assert.equal(ofertaEncerrada({ ida: "2027-10-01", datas: "1–5 out" }, "2027-03-01"), false);
  assert.equal(ofertaEncerrada({ ida: "2026-10-01", datas: "1–5 out" }, "2027-08-01"), true);
});

test("a publicação é lida no fuso do produto, e oferta mexida depois da ida não renasce", () => {
  const viva = (extra, hoje) => !!achar(consultar({}, { hoje, offers: [oferta({ ida: undefined, datas: "10–20 ago", ...extra })] }), "salvador").oferta;
  // 01:00Z de 11 de agosto ainda é 10 de agosto em São Paulo.
  assert.equal(viva({ publicadoEm: "2026-08-11T01:00:00Z" }, "2027-03-20"), false);
  assert.equal(viva({ publicadoEm: "2026-08-11T01:00:00Z" }, "2026-08-10"), true);
  assert.equal(viva({ publicadoEm: undefined, updated_at: "2026-09-15T12:00:00Z" }, "2027-03-20"), false);
  assert.equal(viva({ publicadoEm: "2027-03-01T12:00:00Z" }, "2027-03-20"), true);
  assert.equal(viva({ publicadoEm: "sem data" }, "2027-06-01"), true, "publicação ilegível: vale o ano mais próximo");
});

test("mês escolhido: oferta de outro mês aparece, mas não conta para orçamento nem ordem", () => {
  const setembro = oferta({ id: "gru-rec-set", destino: "REC", preco: "R$ 587", datas: "9–16 set", ida: "2027-09-09" });
  const offers = [setembro];
  // Porto de Galinhas: janeiro R$ 1.480, setembro R$ 1.040.
  assert.ok(!ids(consultar({ mes: "1", orcamento: "900" }, { offers })).includes("portodegalinhas"));
  assert.ok(ids(consultar({ mes: "9", orcamento: "900" }, { offers })).includes("portodegalinhas"));
  assert.ok(ids(consultar({ orcamento: "900" }, { offers })).includes("portodegalinhas"), "sem mês, vale qualquer data");

  const janeiro = achar(consultar({ mes: "1" }, { offers }), "portodegalinhas");
  assert.equal(janeiro.oferta.idaNoMes, false);
  assert.equal(janeiro.oferta.mesDaIda, 9);
  assert.deepEqual(janeiro.precoConsiderado, { centavos: 148000, texto: "R$ 1.480", fonte: "mes" });
  assert.deepEqual(achar(consultar({ mes: "9" }, { offers }), "portodegalinhas").precoConsiderado, { centavos: 58700, texto: "R$ 587", fonte: "oferta" });
  for (const ordenar of ["recomendado", "menor-preco"]) {
    assert.deepEqual(ids(consultar({ mes: "1", ordenar }, { offers })), ids(consultar({ mes: "1", ordenar })), ordenar);
  }

  const html = pagina({ mes: "1", comparar: "portodegalinhas,rio" }, { offers });
  assert.match(textoVisivel(html), /Oferta em setembro: R\$ 587 → saindo de São Paulo \(GRU\) · 9–16 set · Azul\. Não é uma oferta para janeiro: não conta no orçamento nem na ordem desta busca/);
  assert.equal(textoVisivel(html).split("Não é uma oferta para janeiro").length - 1, 2, "cartão e tabela");
  assert.doesNotMatch(textoVisivel(pagina({ mes: "9" }, { offers })), /Não é uma oferta para/);
});

test("mês escolhido: a oferta daquele mês vence a mais barata de outro; sem data legível, não conta", () => {
  const offers = [
    oferta({ id: "set", preco: "R$ 300", datas: "9–16 set", ida: "2027-09-09" }),
    oferta({ id: "mar" }),
  ];
  assert.equal(achar(consultar({ mes: "3" }, { offers }), "salvador").oferta.id, "mar");
  assert.equal(achar(consultar({}, { offers }), "salvador").oferta.id, "set");
  const semData = [oferta({ preco: "R$ 300", datas: "a combinar", ida: undefined })];
  assert.ok(!ids(consultar({ mes: "3", orcamento: "500" }, { offers: semData })).includes("salvador"));
  assert.match(textoVisivel(pagina({ mes: "3" }, { offers: semData })), /Oferta sem mês informado: R\$ 300/);
});

test("oferta sem preço não deixa dois-pontos nem link vazio", () => {
  const html = pagina({ comparar: "salvador,rio" }, { offers: [oferta({ preco: undefined })] });
  assert.match(textoVisivel(html), /Oferta no ar → saindo de São Paulo/);
  assert.match(textoVisivel(html), /Ver oferta →/);
});

test("dado de oferta hostil sai escapado", () => {
  const ruim = `"><img src=x onerror=alert(1)>`;
  const html = pagina({ comparar: "salvador,rio" }, { offers: [oferta({ id: ruim, cia: ruim, datas: ruim, preco: ruim, origem: ruim })] });
  assert.ok(!html.includes("<img src=x"));
});

test("só oferta da própria origem, em reais, faz o destino caber no orçamento", () => {
  const barata = { orcamento: "750" };
  assert.ok(!ids(consultar(barata)).includes("salvador"));
  assert.ok(ids(consultar(barata, { offers: [oferta()] })).includes("salvador"));
  assert.ok(!ids(consultar(barata, { offers: [oferta({ origem: "FOR", preco: "R$ 300" })] })).includes("salvador"));
  const emDolar = consultar({}, { offers: [oferta({ preco: "USD $242" })] });
  assert.equal(achar(emDolar, "salvador").oferta.precoCentavos, null);
  assert.equal(achar(emDolar, "salvador").oferta.precoTexto, "US$ 242");
});

test("oferta do store (centavos) e o código BUE casam com o destino", () => {
  const offers = [
    { id: "gru-bue", status: "publicada", origem: "CGH", destino: "BUE", preco_centavos: 98900, datas_sugeridas: "3–10 mar", affiliate_url: "https://ex.com" },
  ];
  const { oferta: o } = achar(consultar({}, { offers }), "buenosaires");
  assert.equal(o.precoTexto, "R$ 989");
  assert.equal(o.daSuaOrigem, true, "Congonhas também é São Paulo");
  assert.equal(o.href, "/saida/gru-bue?pagina=%2Fexplorar");
});

test("oferta com link de parceiro vai para /saida; sem link, para a página da oferta", () => {
  const href = (extra) => achar(consultar({}, { offers: [oferta(extra)] }), "salvador").oferta.href;
  assert.equal(href({ aviasalesUrl: "https://www.aviasales.com/search/GRU1003SSA17031" }), "/saida/gru-ssa-teste?pagina=%2Fexplorar");
  assert.equal(href({}), "/ofertas/gru-ssa-teste");
});

// ---- Página ----------------------------------------------------------------------------

const VARIACOES = [
  {},
  { mes: "7" },
  { origem: "GIG", mes: "7", orcamento: "1500", comparar: "salvador,noronha" },
  { origem: "REC", comparar: "rio,portodegalinhas,jeri", ordenar: "voo-curto" },
  { orcamento: "1" },
  { origem: "zzz", mes: "99", comparar: "nada" },
];

test("a página não vaza template quebrado e não aponta para o parceiro", () => {
  for (const params of VARIACOES) {
    const html = pagina(params, { offers: [oferta(), oferta({ id: "x", preco: undefined, cia: undefined, destino: "GIG", origem: "REC" })] });
    assert.match(html, /^<!doctype html>\s*<html lang="pt-BR">/);
    assert.doesNotMatch(html, /\b(undefined|null|NaN)\b|\[object/, JSON.stringify(params));
    assert.doesNotMatch(principal(html), /aviasales|tp\.media/i);
    for (const tag of ["li", "article", "section", "td", "a", "div"]) {
      const abre = principal(html).match(new RegExp(`<${tag}[ >]`, "g")) || [];
      const fecha = principal(html).match(new RegExp(`</${tag}>`, "g")) || [];
      assert.equal(abre.length, fecha.length, `<${tag}> desbalanceada em ${JSON.stringify(params)}`);
    }
  }
});

test("todo botão de passagem usa /saida/voo com origem, destino, datas e 1 adulto", () => {
  const html = principal(pagina({ origem: "BEL", mes: "9", comparar: "rio,foz" }));
  const links = [...html.matchAll(/<a class="btn btn-green" href="([^"]+)"([^>]*)>/g)];
  assert.equal(links.length, 22 + 2);
  for (const [, href, attrs] of links) {
    assert.match(href, /^\/saida\/voo\?origem=BEL&destino=[A-Z]{3}&ida=2027-09-\d\d&volta=2027-09-\d\d&adultos=1&pagina=%2Fexplorar$/);
    const [, tipo, local, alvo] = /data-evento="([^"]+)" data-local="([^"]+)" data-alvo="([^"]+)"/.exec(attrs);
    assert.ok(eventoPermitido({ tipo, local, alvo }), `evento recusado: ${tipo}/${local}/${alvo}`);
    assert.equal(alvo, `voo:BEL-${/destino=([A-Z]{3})/.exec(href)[1]}`);
  }
});

test("código de aeroporto sempre acompanhado da cidade", () => {
  for (const params of VARIACOES) {
    const texto = textoVisivel(pagina(params, { offers: [oferta()] }));
    for (const m of texto.matchAll(/\b[A-Z]{3}\b/g)) {
      if (m[0] !== "LEC" && !cidadeDoIata(m[0])) continue;
      const cidade = m[0] === "LEC" ? "Lençóis" : cidadeDoIata(m[0]);
      assert.equal(texto.slice(m.index - cidade.length - 2, m.index + 4), `${cidade} (${m[0]})`);
    }
  }
});

test("texto em português: sem jargão em inglês e com o aviso de que não é tarifa ao vivo", () => {
  for (const params of VARIACOES) {
    const texto = textoVisivel(pagina(params, { offers: [oferta()] }));
    assert.doesNotMatch(texto, /\b(transfer|lodge|kite|checkout|budget|deals?|tickets?|link share|hub|score|ranking|fare)\b/i);
    assert.match(texto, /referências dos nossos roteiros, saindo de São Paulo \(GRU\)\. Não são tarifas ao vivo/);
  }
  assert.match(textoVisivel(pagina({ mes: "7" })), /Melhor época em julho/);
  assert.match(textoVisivel(pagina({ mes: "7" })), /Fora da melhor época, que é set–mar/);
  assert.match(textoVisivel(pagina({ origem: "GIG" })), /preço de referência e o tempo de voo continuam sendo os de São Paulo \(GRU\)/);
});

test("acessibilidade: um h1, main, região viva, rótulos e nomes de link únicos por destino", () => {
  const html = principal(pagina({ comparar: "rio,salvador" }));
  assert.equal((html.match(/<h1/g) || []).length, 1);
  assert.match(html, /role="status" aria-live="polite"[^>]*data-exp-conta>22 destinos</);
  for (const nome of ["origem", "mes", "ordenar"]) assert.match(html, new RegExp(`<label[^>]*for="exp-${nome}">[\\s\\S]*?<select id="exp-${nome}"`));
  assert.equal((html.match(/<fieldset/g) || []).length, (html.match(/<legend/g) || []).length);
  assert.match(html, /aria-label="Comparar: Fernando de Noronha">Comparar</);
  assert.match(html, /aria-label="Tirar da comparação: Salvador">Tirar da comparação</);
  // Salvador e Chapada usam o mesmo aeroporto: o nome do link diz de qual roteiro é.
  assert.match(html, /aria-label="Ver passagens para Salvador \(SSA\), roteiro Salvador"/);
  assert.match(html, /aria-label="Ver passagens para Salvador \(SSA\), roteiro Chapada Diamantina"/);
  assert.match(principal(pagina({ soMelhorEpoca: "1" })), /class="exp-aviso" role="alert">Escolha um mês/);
  for (const [img] of html.matchAll(/<img[^>]*>/g)) {
    assert.match(img, /alt="[^"]+"/);
    if (img.includes("upload.wikimedia.org")) assert.match(img, /crossorigin="anonymous"/, "foto sem cookie de terceiro");
  }
});

test("sem JavaScript: o formulário é GET, guarda a comparação e o orçamento digitado", () => {
  const html = principal(pagina({ orcamento: "1500", comparar: "rio,salvador", mes: "7" }));
  assert.match(html, /<form[^>]*method="get" action="\/explorar"/);
  assert.match(html, /<input type="hidden" name="comparar" value="rio,salvador">/);
  assert.match(html, /name="orcamento" value="1500" checked/);
  assert.match(html, /<option value="7" selected>julho/);
  assert.match(html, /data-exp-copiar="[^"]+" hidden>/, "botão que só o script faz funcionar começa escondido");
  // `.btn{display:inline-block}` venceria o [hidden] do navegador.
  assert.match(pageStyles(), /\.btn\[hidden\]\{display:none;\}/);
});

test("tabela de comparação aparece com 2 ou 3 destinos, nunca com 1", () => {
  for (const [comparar, n] of [["rio,salvador", 2], ["rio,salvador,noronha", 3]]) {
    const html = principal(pagina({ comparar }));
    const tabela = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
    assert.equal((tabela.match(/<th scope="col">/g) || []).length, n + 1);
    for (const linha of ["Melhor época", "Referência de passagem", "Duração do roteiro", "Voo de São Paulo (GRU)", "Onde ficar", "Oferta no ar", "Roteiro completo", "Passagem"]) {
      assert.ok(tabela.includes(`<th scope="row">${linha}</th>`), linha);
    }
    assert.equal((tabela.match(/href="\/saida\/voo\?/g) || []).length, n);
    assert.match(html, /Copiar link da comparação/);
  }
  const um = principal(pagina({ comparar: "rio" }));
  assert.ok(!um.includes("<table"));
  assert.match(um, /Escolha mais um destino/);
  assert.match(principal(pagina({ comparar: "rio,salvador,noronha" })), /Comparação cheia \(3 destinos\)/);
});

test("lista vazia explica e oferece saída", () => {
  const html = principal(pagina({ orcamento: "1", origem: "REC" }));
  assert.match(html, /Nenhum dos nossos 22 roteiros combina/);
  assert.match(html, /href="\/explorar\?origem=REC" data-exp-nav>veja todos os destinos/);
});

test("hrefExplorar omite o que é padrão e a consulta o lê de volta", () => {
  assert.equal(hrefExplorar(consultar().filtros), "/explorar");
  const { filtros } = consultar({
    origem: "GIG", mes: "7", orcamento: "1500", estilo: "praia", escopo: "nacional", ordenar: "voo-curto", soMelhorEpoca: "1", comparar: "rio,foz",
  });
  const volta = consultar(new URL(hrefExplorar(filtros), "http://x").searchParams);
  assert.deepEqual(volta.filtros, filtros);
});

test("home e índice de roteiros levam a /explorar", () => {
  assert.match(principal(renderHomePage({})), /href="\/explorar"/);
  assert.match(principal(renderGuidesIndexPage()), /href="\/explorar"/);
  assert.match(renderHomePage({}), /<nav class="site-nav">[\s\S]*?<a href="\/explorar"[^>]*>Onde ir<\/a>/);
});

// ---- Servidor -------------------------------------------------------------------------------

let servidor;
let base;
let dir;
const dirAntes = process.env.AONDE_DATA_DIR;

before(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "aonde-explorar-"));
  process.env.AONDE_DATA_DIR = dir;
  servidor = createServer();
  await new Promise((resolve) => servidor.listen(0, resolve));
  base = `http://localhost:${servidor.address().port}`;
});

after(() => {
  servidor.close();
  if (dirAntes === undefined) delete process.env.AONDE_DATA_DIR;
  else process.env.AONDE_DATA_DIR = dirAntes;
  rmSync(dir, { recursive: true, force: true });
});

/** Congela o relógio do processo (o servidor de teste roda nele) durante `fn`. */
async function noInstante(iso, fn) {
  const RealDate = globalThis.Date;
  const agora = RealDate.parse(iso);
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [agora]));
    }
    static now() {
      return agora;
    }
  };
  try {
    return await fn();
  } finally {
    globalThis.Date = RealDate;
  }
}
const MEIO_DIA = "2026-12-26T15:00:00Z"; // longe da virada do dia, que encurta o cache

test("GET /explorar responde a página, com e sem filtros", async () => {
  const simples = await fetch(`${base}/explorar`);
  assert.equal(simples.status, 200);
  assert.match(simples.headers.get("content-type"), /text\/html/);
  assert.match(await simples.text(), /<link rel="canonical" href="[^"]+\/explorar">/);

  const filtrada = await fetch(`${base}/explorar?origem=GIG&mes=7&orcamento=1500&comparar=salvador,noronha`);
  assert.equal(filtrada.status, 200);
  const html = await filtrada.text();
  assert.match(html, /class="exp-tabela"/);
  assert.match(html, /<option value="GIG" selected>Rio de Janeiro \(GIG\)/);
  assert.match(html, /destinos em julho com referência ou oferta até R\$ 1\.500/);
});

test("endereço hostil não injeta HTML", async () => {
  const ataque = encodeURIComponent(`"><script>alert(1)</script>`);
  const r = await fetch(`${base}/explorar?origem=${ataque}&mes=${ataque}&estilo=${ataque}&comparar=${ataque}&orcamento=${ataque}`);
  assert.equal(r.status, 200);
  assert.ok(!(await r.text()).includes("<script>alert(1)"));
});

test("GET /api/explorar devolve a mesma consulta, com cache curto", async () => {
  const r = await noInstante(MEIO_DIA, () => fetch(`${base}/api/explorar?origem=GIG&mes=7&comparar=salvador,noronha`));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "public, max-age=300");
  const corpo = await r.json();
  assert.equal(corpo.filtros.origem, "GIG");
  assert.equal(corpo.total, corpo.resultados.length);
  assert.deepEqual(corpo.comparacao.map((d) => d.id), ["salvador", "noronha"]);
  assert.equal(corpo.origens.length, 13);
  assert.equal(corpo.aviso, "");

  const ruim = await (await fetch(`${base}/api/explorar?origem=ZZZ`)).json();
  assert.equal(ruim.filtros.origem, "GRU");
  assert.match(ruim.aviso, /São Paulo \(GRU\)/);
});

test("/api/explorar: 405 anuncia GET e HEAD, e HEAD responde sem corpo", async () => {
  const post = await fetch(`${base}/api/explorar`, { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.match((await post.json()).error, /use GET ou HEAD/);
  const head = await fetch(`${base}/api/explorar`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("/api/explorar: pedido de admin continua private, no-store", async () => {
  const antes = process.env.AONDE_ADMIN_TOKEN;
  process.env.AONDE_ADMIN_TOKEN = "segredo-de-teste";
  try {
    const cache = (token) =>
      noInstante(MEIO_DIA, async () => (await fetch(`${base}/api/explorar`, { headers: { "x-admin-token": token } })).headers.get("cache-control"));
    assert.equal(await cache("segredo-de-teste"), "private, no-store");
    assert.equal(await cache("errado"), "public, max-age=300");
  } finally {
    if (antes === undefined) delete process.env.AONDE_ADMIN_TOKEN;
    else process.env.AONDE_ADMIN_TOKEN = antes;
  }
});

test("sitemap inclui /explorar", async () => {
  assert.match(await (await fetch(`${base}/sitemap.xml`)).text(), /<loc>[^<]+\/explorar<\/loc>/);
});

test("o link gerado abre a página de saída, registra o clique e leva as datas ao parceiro", async () => {
  const { resultados } = await (await fetch(`${base}/api/explorar?origem=GIG&mes=7`)).json();
  const salvador = resultados.find((r) => r.id === "salvador");
  const r = await fetch(base + salvador.hrefVoo);
  assert.equal(r.status, 200);
  const html = await r.text();
  const ddmm = (iso) => iso.slice(8, 10) + iso.slice(5, 7);
  assert.ok(html.includes(`/search/GIG${ddmm(salvador.datas.ida)}SSA${ddmm(salvador.datas.volta)}1`), "datas e passageiro no link do parceiro");
  assert.match(html, /Você está indo para Aviasales/);
  assert.match(readFileSync(path.join(dir, "clicks.jsonl"), "utf8"), /"id":"voo:GIG-SSA"/);
});

test("POST /api/eventos grava o clique vindo de /explorar", async () => {
  const r = await fetch(`${base}/api/eventos`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tipo: "saida", local: "explorar", alvo: "voo:GRU-REC" }),
  });
  assert.equal(r.status, 204);
  assert.match(readFileSync(path.join(dir, "events.jsonl"), "utf8"), /"local":"explorar","alvo":"voo:GRU-REC"/);
});

// ---- Regressões da auditoria do PR #97 (uma por achado) --------------------------------------

/** Registro como o store guarda: centavos, sem `preco` em texto. */
const guardada = (extra = {}) => ({
  id: "gru-ssa", status: "publicada", origem: "GRU", destino: "SSA", ida: "2027-03-10", preco_centavos: 30000, ...extra,
});
const MARCO_350 = { mes: "3", orcamento: "350" };
const idsCom = (offer, params = MARCO_350, opts = {}) => ids(consultar(params, { offers: [offer], ...opts })).sort();
const SO_SALVADOR_E_CHAPADA = ["chapada", "salvador"];
const CAMPOS_DE_PRAZO = ["expires_at", "expiresAt", "valid_until", "validUntil", "supplier_expires_at", "supplierExpiresAt"];
const PRAZOS_ILEGIVEIS = ["garbage", "sem data", "2027-02-30", "2027-02-30T10:00:00Z", "2027-01-10T99:00:00Z", ["2027-02-30"], {}, true];

test("achado 1: aeroporto de acesso (JJD, LEC, BYO) não vale como cidade de saída nem para outro roteiro", () => {
  // Saída por Jericoacoara não é saída por Fortaleza.
  const deJeri = guardada({ id: "jjd-ssa", origem: "JJD" });
  const deFortaleza = consultar({ origem: "FOR", ...MARCO_350 }, { offers: [deJeri] });
  assert.ok(!ids(deFortaleza).includes("salvador"));
  const salvador = achar(consultar({ origem: "FOR", mes: "3" }, { offers: [deJeri] }), "salvador");
  assert.equal(salvador.oferta.daSuaOrigem, false);
  assert.notEqual(salvador.precoConsiderado.fonte, "oferta");
  assert.equal(achar(consultar({ origem: "SSA" }, { offers: [guardada({ origem: "LEC", destino: "REC" })] }), "portodegalinhas").oferta.daSuaOrigem, false);

  // Destino: cada acesso serve só ao roteiro dele.
  const comOferta = (destino) => consultar({}, { offers: [guardada({ destino })] }).resultados.filter((r) => r.oferta).map((r) => r.id).sort();
  assert.deepEqual(comOferta("LEC"), ["chapada"]);
  assert.deepEqual(comOferta("JJD"), ["jeri"]);
  assert.deepEqual(comOferta("BYO"), ["bonito"]);
  assert.deepEqual(comOferta("SSA"), SO_SALVADOR_E_CHAPADA);
  assert.deepEqual(idsCom(guardada({ destino: "LEC" })), ["chapada"]);

  // Aeroportos da mesma cidade continuam equivalentes.
  assert.equal(achar(consultar({ origem: "GIG" }, { offers: [guardada({ origem: "SDU" })] }), "salvador").oferta.daSuaOrigem, true);
});

test("achado 2: tarifa em dólar guarda a moeda, aparece como dólar e não entra no orçamento em reais", () => {
  const deal = { origin: "GRU", destination: "SSA", price: 300, departDate: "2027-03-10", returnDate: "2027-03-14" };
  const emDolar = toOffer({ ...deal, currency: "USD" }, { status: "publicada" });
  assert.equal(emDolar.moeda, "USD");
  assert.deepEqual(idsCom(emDolar), []);
  const { oferta: o, precoConsiderado } = achar(consultar({ mes: "3" }, { offers: [emDolar] }), "salvador");
  assert.equal(o.precoCentavos, null);
  assert.equal(o.precoTexto, "US$ 300");
  assert.notEqual(precoConsiderado.fonte, "oferta");
  assert.doesNotMatch(textoVisivel(pagina({ mes: "3" }, { offers: [emDolar] })), /R\$ 300\b/);
  // A página da oferta, um clique depois, diz a mesma moeda.
  assert.match(textoVisivel(renderOfferPage(emDolar)), /US\$ 300/);
  assert.doesNotMatch(textoVisivel(renderOfferPage(emDolar)), /(?<!U)R\$ 300/);
  // `currency` cru e código em minúsculas também contam como outra moeda.
  for (const extra of [{ currency: "EUR" }, { moeda: "usd" }, { preco_centavos: undefined, preco: "R$ 300", moeda: "USD" }]) {
    assert.deepEqual(idsCom(guardada(extra)), [], JSON.stringify(extra));
  }
  // Real explícito e registro antigo sem moeda seguem valendo.
  for (const extra of [{}, { moeda: "BRL" }, { moeda: " ", currency: " " }, { moeda: " ", currency: "brl" }]) assert.deepEqual(idsCom(guardada(extra)), SO_SALVADOR_E_CHAPADA);
  assert.deepEqual(idsCom(toOffer({ ...deal, currency: "BRL" }, { status: "publicada" })), SO_SALVADOR_E_CHAPADA);
});

test("H6: moeda só com espaços não esconde a de currency, no explorador e no histórico da página da oferta", () => {
  for (const moeda of [" ", "\t", "", null]) {
    const emDolar = guardada({ moeda, currency: " usd " });
    const caso = JSON.stringify(moeda);
    assert.equal(moedaDaOferta(emDolar), "USD", caso);
    assert.deepEqual(idsCom(emDolar), [], caso);
    const { oferta: o, precoConsiderado } = achar(consultar({ mes: "3" }, { offers: [emDolar] }), "salvador");
    assert.equal(o.precoCentavos, null, caso);
    assert.equal(o.precoTexto, "US$ 300", caso);
    assert.notEqual(precoConsiderado.fonte, "oferta", caso);
  }

  // Cinco preços em dólar e cinco em real na rota: o gráfico é só o da moeda da oferta.
  const arquivo = path.join(dir, "history", "GRU-SSA.json");
  const preco = (price, currency) => ({ origin: "GRU", destination: "SSA", price, currency });
  recordPrices(Array.from({ length: 5 }, () => [preco(268, "USD"), preco(1999, "BRL")]).flat());
  try {
    const historico = (offer) => {
      const html = renderOfferPage(offer);
      return html.slice(html.indexOf('class="det-hist"'), html.indexOf('class="det-hist-fine"'));
    };
    // Do store (centavos) e editorial (texto), cada um pelo próprio caminho.
    for (const fazer of [guardada, oferta]) {
      const bloco = historico(fazer({ moeda: " ", currency: "USD" }));
      assert.match(bloco, /US\$ 268/);
      assert.doesNotMatch(bloco, /1\.999/);
    }
    // Só espaços não é declarar real: quem diz a moeda é o texto do preço.
    assert.match(historico(oferta({ preco: "USD $300", moeda: " " })), /US\$ 268/);
    assert.match(historico(guardada({ moeda: " " })), /1\.999/);
  } finally {
    rmSync(arquivo, { force: true });
  }
});

test("achado 3: expires_at vence no instante do pedido, não no fim do dia", () => {
  const offer = guardada({ expires_at: "2026-12-26T14:00:00Z" });
  const as = (hoje, extra = {}) => idsCom({ ...offer, ...extra }, MARCO_350, { hoje });
  assert.deepEqual(as(new Date("2026-12-26T15:00:00Z")), []);
  assert.deepEqual(as("2026-12-26T15:00:00Z"), []);
  assert.deepEqual(as(new Date("2026-12-26T14:00:00Z")), [], "no instante exato já venceu");
  assert.deepEqual(as(new Date("2026-12-26T13:59:59Z")), SO_SALVADOR_E_CHAPADA);
  assert.doesNotMatch(textoVisivel(pagina({ mes: "3" }, { offers: [offer], hoje: new Date("2026-12-26T15:00:00Z") })), /Oferta no ar/);
  // Só o dia: vale até o fim dele, no fuso do produto.
  assert.deepEqual(as(new Date("2026-12-27T01:00:00Z"), { expires_at: "2026-12-26" }), SO_SALVADOR_E_CHAPADA);
  assert.deepEqual(as(new Date("2026-12-27T04:00:00Z"), { expires_at: "2026-12-26" }), []);
  // Sem prazo a oferta fica; com prazo preenchido e ilegível ela sai.
  for (const expires_at of [undefined, null, "", " "]) assert.deepEqual(as(new Date("2026-12-26T15:00:00Z"), { expires_at }), SO_SALVADOR_E_CHAPADA);
  for (const expires_at of PRAZOS_ILEGIVEIS) assert.deepEqual(as(new Date("2026-12-26T15:00:00Z"), { expires_at }), [], JSON.stringify(expires_at));
});

test("achado 3: prazo ilegível em qualquer campo tira a oferta dos resultados, do orçamento e da página", () => {
  for (const campo of [...CAMPOS_DE_PRAZO, "expira_em", "expiraEm"]) {
    for (const prazo of PRAZOS_ILEGIVEIS) {
      const caso = `${campo}: ${JSON.stringify(prazo)}`;
      const offer = guardada({ [campo]: prazo });
      assert.deepEqual(idsCom(offer), [], caso);
      assert.ok(consultar({ mes: "3" }, { offers: [offer] }).resultados.every((r) => !r.oferta && r.precoConsiderado.fonte !== "oferta"), caso);
    }
  }
  // Um prazo bom em outro campo não salva o ilegível, e a oferta vizinha não é afetada.
  const ruim = guardada({ expires_at: "2027-02-28", valid_until: "2027-02-30" });
  assert.deepEqual(idsCom(ruim), []);
  const boa = guardada({ id: "gru-ssa-boa", preco_centavos: 32000, expires_at: "2027-02-28" });
  const consulta = consultar(MARCO_350, { offers: [ruim, boa] });
  assert.deepEqual(ids(consulta).sort(), SO_SALVADOR_E_CHAPADA);
  assert.equal(achar(consulta, "salvador").oferta.id, "gru-ssa-boa");
  assert.ok(Number.isFinite(consulta.validoAte));
  assert.doesNotMatch(textoVisivel(pagina({ mes: "3" }, { offers: [guardada({ expires_at: "garbage" })] })), /Oferta no ar/);
  assert.match(textoVisivel(pagina({ mes: "3" }, { offers: [boa] })), /Oferta no ar/);
});

test("achado 4: published_at (e depois updated_at) dá o ano; vale a primeira data legível", () => {
  const agosto = guardada({ ida: undefined, datas_sugeridas: "10–20 ago" });
  const em2027 = (extra) => idsCom({ ...agosto, ...extra }, { mes: "8", orcamento: "350" }, { hoje: "2027-03-20" });
  const velha = "2026-07-29T08:15:00Z";
  const nova = "2027-03-01T12:00:00Z";
  for (const campo of ["publicadoEm", "published_at", "created_at", "updated_at"]) {
    assert.deepEqual(em2027({ [campo]: velha }), [], campo);
    assert.deepEqual(em2027({ [campo]: nova }), SO_SALVADOR_E_CHAPADA, campo);
  }
  assert.deepEqual(em2027({ publicadoEm: "sem data", published_at: velha, updated_at: nova }), [], "ilegível passa para a próxima");
  assert.deepEqual(em2027({ published_at: velha, updated_at: nova }), [], "publicação vem antes da atualização");
});

test("achado 5: a mesma oferta tem a mesma ida em dezembro e em março, no explorador e na página dela", () => {
  const offer = guardada({ ida: undefined, datas_sugeridas: "10–20 ago", publicadoEm: "2026-12-20T12:00:00Z" });
  for (const hoje of ["2026-12-26", "2027-03-01", "2027-08-10"]) {
    const c = consultar({ mes: "8", orcamento: "350" }, { hoje, offers: [offer] });
    assert.deepEqual(ids(c).sort(), SO_SALVADOR_E_CHAPADA, hoje);
    assert.equal(achar(c, "salvador").oferta.mesDaIda, 8);
    assert.equal(ofertaEncerrada(offer, hoje), false, hoje);
    assert.doesNotMatch(renderOfferPage(offer, { hoje }), /Esta oferta já encerrou/, hoje);
  }
  assert.deepEqual(idsCom(offer, { mes: "8", orcamento: "350" }, { hoje: "2027-08-11" }), []);
  assert.match(renderOfferPage(offer, { hoje: "2027-08-11" }), /Esta oferta já encerrou/);
});

test("achado 6: datas de calendário não andam um dia com o servidor em America/Sao_Paulo", () => {
  const tzAntes = process.env.TZ;
  try {
    for (const tz of ["America/Sao_Paulo", "UTC", "Asia/Tokyo"]) {
      process.env.TZ = tz;
      const deal = { origin: "GRU", destination: "SSA", price: 300, currency: "BRL", departDate: "2027-03-01", returnDate: "2027-03-05" };
      const offer = toOffer(deal, { status: "publicada" });
      assert.equal(offer.datas_sugeridas, "01–05 mar", tz);
      assert.equal(toOffer({ ...deal, returnDate: null }).datas_sugeridas, "a partir de 01 mar", tz);
      const texto = textoVisivel(pagina({ mes: "3" }, { offers: [offer] }));
      assert.match(texto, /saindo de São Paulo \(GRU\) · 01–05 mar/, tz);
      // Registro já gravado com o texto errado: as datas com ano corrigem.
      const errada = { ...offer, datas_sugeridas: "28 fev–04 mar" };
      assert.equal(achar(consultar({ mes: "3" }, { offers: [errada] }), "salvador").oferta.datas, "01–05 mar", tz);
      const soIda = { ...errada, volta: null };
      assert.equal(achar(consultar({ mes: "3" }, { offers: [soIda] }), "salvador").oferta.datas, "a partir de 01 mar", tz);
    }
  } finally {
    if (tzAntes === undefined) delete process.env.TZ;
    else process.env.TZ = tzAntes;
  }
});

test("achado 7: cada rota chega ao parceiro com o próprio alvo, sem a deduplicação juntar as duas", async () => {
  resetarEventosMemoria();
  const { resultados } = await (await fetch(`${base}/api/explorar?origem=GIG&mes=7`)).json();
  const esperados = [];
  for (const id of ["salvador", "foz"]) {
    const { hrefVoo, datas, aeroporto } = resultados.find((r) => r.id === id);
    esperados.push(`voo:GIG-${aeroporto.iata}:${datas.ida}:${datas.volta}`);
    const html = await (await fetch(base + hrefVoo)).text();
    const [, tipo, local, alvo] = /data-evento="(parceiro)" data-local="([^"]*)" data-alvo="([^"]*)"/.exec(html);
    const r = await fetch(`${base}/api/eventos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tipo, local, alvo }),
    });
    assert.equal(r.status, 204);
    assert.match(html, /<a href="\/ofertas">voos GIG → /, "a trilha não aponta para uma oferta que não existe");
  }
  const gravados = readFileSync(path.join(dir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(gravados.filter((ev) => ev.tipo === "parceiro").map((ev) => ev.alvo), esperados);
  assert.match(esperados[0], /^voo:GIG-SSA:2027-07-\d\d:2027-07-\d\d$/);
});

test("alvo da saída de voo: datas só entram quando as duas são legíveis", async () => {
  const alvo = async (query) =>
    /data-evento="parceiro"[^>]*data-alvo="([^"]*)"/.exec(await (await fetch(`${base}/saida/voo?origem=gig&destino=ssa${query}`)).text())[1];
  assert.equal(await alvo("&ida=2027-07-08&volta=2027-07-12"), "voo:GIG-SSA:2027-07-08:2027-07-12");
  for (const query of ["", "&ida=2027-07-08", "&volta=2027-07-12", "&ida=08/07/2027&volta=2027-07-12"]) {
    assert.equal(await alvo(query), "voo:GIG-SSA", query);
  }
});

test("A08: na página, saídas de voo e de oferta levam pagina=/explorar; a página da oferta não", () => {
  const comLink = pagina({ mes: "3" }, { offers: [oferta({ affiliateUrl: "https://example.org/" })] });
  const saidas = [...principal(comLink).matchAll(/href="(\/saida\/[^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
  assert.ok(saidas.some((h) => h.startsWith("/saida/voo?")));
  assert.ok(saidas.includes("/saida/gru-ssa-teste?pagina=%2Fexplorar"));
  for (const href of saidas) {
    assert.match(href, /[?&]pagina=%2Fexplorar$/);
    assert.equal(new URL(href, base).searchParams.get("pagina"), "/explorar");
  }
  assert.match(principal(pagina({ mes: "3" }, { offers: [oferta()] })), /href="\/ofertas\/gru-ssa-teste"/);
});

test("achado 8: sem TRAVELPAYOUTS_MARKER, a página de saída não aponta para ela mesma", async (t) => {
  fixaRelogio(t, "2026-09-12"); // dia da ida de gru-eze: depois dele /saida mostra a oferta encerrada
  const noAr = consultarExplorador({ mes: "9" }, { hoje: "2026-09-12", offers: OFFERS });
  assert.equal(achar(noAr, "buenosaires").oferta.href, "/saida/gru-eze?pagina=%2Fexplorar");
  const antes = process.env.TRAVELPAYOUTS_MARKER;
  delete process.env.TRAVELPAYOUTS_MARKER;
  try {
    for (const [id, destino] of [["gru-eze", "EZE"], ["gru-fln", "FLN"]]) {
      const r = await fetch(`${base}/saida/${id}`);
      assert.equal(r.status, 200);
      const completo = await r.text();
      assert.doesNotMatch(completo, new RegExp(`href="/saida/(oferta/)?${id}["?]`), id);
      const html = principal(completo);
      assert.doesNotMatch(html, /href="\/saida\//, id);
      assert.doesNotMatch(html, /Reservar no Aviasales|Ver busca no Aviasales/, id);
      // A saída é a busca da rota no Aonde: no próprio botão ou no aviso que o substitui.
      const rota = `/resultados?origem=GRU&destino=${destino}`;
      const botoes = [...html.matchAll(/det-buy-cta" href="([^"]*)"/g)].map((m) => m[1]);
      const aviso = /<p[^>]* data-link-indisponivel[^>]*>.*?<\/p>/s.exec(html)?.[0];
      if (aviso) {
        assert.deepEqual(botoes, [], `${id}: aviso e botão de compra juntos`);
        assert.ok(aviso.includes(`href="${rota}"`), id);
      } else {
        assert.deepEqual(botoes, [rota], id);
      }
      assert.match(aviso || html, /link do parceiro para esta oferta (está indisponível|não está disponível)/, id);
    }
    process.env.TRAVELPAYOUTS_MARKER = "marcador";
    assert.match(await (await fetch(`${base}/saida/gru-eze`)).text(), /tp\.media\/r\?marker=marcador\.gru-eze/);
  } finally {
    if (antes === undefined) delete process.env.TRAVELPAYOUTS_MARKER;
    else process.env.TRAVELPAYOUTS_MARKER = antes;
  }
});

// O script da página roda aqui de verdade, sobre um DOM mínimo montado com o HTML
// do servidor. Cada fetch fica pendente até o teste responder, na ordem que quiser.

const lerAtributos = (tag) =>
  Object.fromEntries([...tag.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].slice(1).map((m) => [m[1], (m[2] ?? "").replaceAll("&amp;", "&")]));

function elemento(tag) {
  const attrs = lerAtributos(tag);
  return {
    name: attrs.name || "", type: attrs.type || "", value: attrs.value || "", checked: "checked" in attrs, hidden: "hidden" in attrs,
    getAttribute: (nome) => attrs[nome] ?? null,
    setAttribute: (nome, valor) => { attrs[nome] = valor; },
  };
}

function camposDoFormulario(html) {
  const selects = [...html.matchAll(/<select[^>]*name="([^"]+)">([\s\S]*?)<\/select>/g)].map(([, name, opcoes]) => ({
    name, type: "select-one", value: (/value="([^"]*)" selected/.exec(opcoes) || /value="([^"]*)"/.exec(opcoes))[1],
  }));
  return [...selects, ...[...html.matchAll(/<input[^>]*>/g)].map(([tag]) => elemento(tag))];
}

function pedacos(html) {
  const entre = (a, b) => html.slice(html.indexOf(a) + a.length, html.indexOf(b, html.indexOf(a)));
  return {
    painel: entre("<div data-exp-painel>", '</div><p class="exp-conta"'),
    conta: /data-exp-conta>([^<]*)</.exec(html)[1],
    saida: entre("data-exp-saida>", "</div></section></main>"),
  };
}

function abrirNavegador(inicial) {
  const servir = (href) => pagina(Object.fromEntries(new URL(href, "http://x").searchParams));
  const pilha = [inicial];
  let posicao = 0;
  const ouvintes = {};
  const pedidos = [];
  const empurrados = [];

  const painel = {
    set innerHTML(html) {
      this.html = html;
      this.form = { elements: camposDoFormulario(html), closest: () => this.form };
      this.limpar = elemento(/<a[^>]*data-exp-limpar[^>]*>/.exec(html)[0]);
    },
    querySelector(seletor) {
      if (seletor === "[data-exp-form]") return this.form;
      if (seletor === "[data-exp-limpar]") return this.limpar;
      if (seletor === '[name="comparar"]') return this.form.elements.find((c) => c.name === "comparar");
      throw new Error(`seletor não previsto: ${seletor}`);
    },
    contains: () => false,
  };
  const saida = { innerHTML: "", contains: () => false, querySelector: () => null };
  const conta = { textContent: "", rolagens: 0, scrollIntoView() { this.rolagens += 1; }, focus() {} };
  const html = servir(inicial);
  const primeiro = pedacos(html);
  painel.innerHTML = primeiro.painel;
  saida.innerHTML = primeiro.saida;
  conta.textContent = primeiro.conta;

  const raiz = {
    querySelector: (s) => ({ "[data-exp-painel]": painel, "[data-exp-saida]": saida, "[data-exp-conta]": conta })[s] || null,
    setAttribute() {}, removeAttribute() {},
    addEventListener: (tipo, fn) => { ouvintes[tipo] = fn; },
  };
  const janela = {
    URLSearchParams,
    document: { querySelector: () => raiz, activeElement: null },
    location: {
      get pathname() { return new URL(pilha[posicao], "http://x").pathname; },
      get search() { return new URL(pilha[posicao], "http://x").search; },
      assign() { throw new Error("o script desistiu e recarregou a página"); },
    },
    history: {
      pushState(_estado, _titulo, href) { pilha.splice(posicao + 1, Infinity, href); posicao += 1; empurrados.push(href); },
    },
    addEventListener: (tipo, fn) => { ouvintes[tipo] = fn; },
    fetch: (href) => new Promise((resolve) => {
      pedidos.push({ href, responder: async () => {
        resolve({ ok: true, text: async () => servir(href) });
        await new Promise((pronto) => setTimeout(pronto, 5));
      } });
    }),
    FormData: class {
      constructor(form) { this.form = form; }
      forEach(fn) {
        for (const c of this.form.elements) if (c.name && (!["radio", "checkbox"].includes(c.type) || c.checked)) fn(c.value, c.name);
      }
    },
    DOMParser: class {
      parseFromString(texto) {
        const p = pedacos(texto);
        const novo = Object.create(painel);
        novo.innerHTML = p.painel;
        return { querySelector: (s) => ({ "[data-exp-painel]": { innerHTML: p.painel }, "[data-exp-saida]": { innerHTML: p.saida }, "[data-exp-conta]": { textContent: p.conta } })[s] || novo.querySelector(s) };
      }
    },
  };
  janela.window = janela;
  const inicio = html.indexOf("(function(){\n  var raiz=document.querySelector('[data-explorar]')");
  vm.runInNewContext(html.slice(inicio, html.indexOf("\n})();", inicio) + 6), janela);

  const mudarHistorico = (passo) => { posicao += passo; ouvintes.popstate({}); };
  return {
    pedidos, empurrados, conta, saida, painel,
    get barra() { return pilha[posicao]; },
    links: () => [...`${painel.html}${saida.innerHTML}`.matchAll(/<a [^>]*data-exp-nav[^>]*>/g)].map(([tag]) => elemento(tag)),
    clicar(achou) {
      const a = this.links().find(achou);
      assert.ok(a, "link não encontrado");
      ouvintes.click({ target: { closest: (s) => (s === "a[data-exp-nav]" ? a : null) }, preventDefault() {} });
    },
    comparar(id) { this.clicar((a) => a.getAttribute("data-exp-foco") === `comparar-${id}`); },
    escolher(nome, valor) {
      for (const c of painel.form.elements.filter((x) => x.name === nome)) {
        if (["radio", "checkbox"].includes(c.type)) c.checked = c.value === valor;
        else c.value = valor;
      }
      ouvintes.change({ target: painel.form });
    },
    enviar() { ouvintes.submit({ target: painel.form, preventDefault() {} }); },
    voltar: () => mudarHistorico(-1),
    avancar: () => mudarHistorico(1),
    ancora() { ouvintes.popstate({}); },
  };
}

const ultimo = (nav) => nav.pedidos.at(-1);

test("achado 9: cliques e filtros rápidos se somam em vez de um apagar o outro", async () => {
  const dois = abrirNavegador("/explorar");
  dois.comparar("rio");
  dois.comparar("foz");
  assert.deepEqual(dois.pedidos.map((p) => p.href), ["/explorar?comparar=rio", "/explorar?comparar=rio,foz"]);
  await dois.pedidos[1].responder();
  await dois.pedidos[0].responder();
  assert.equal(dois.barra, "/explorar?comparar=rio,foz");
  assert.match(dois.saida.innerHTML, /<table class="exp-tabela">/);

  const mesDepois = abrirNavegador("/explorar");
  mesDepois.escolher("mes", "7");
  mesDepois.comparar("rio");
  await ultimo(mesDepois).responder();
  assert.equal(mesDepois.barra, "/explorar?mes=7&comparar=rio");
  assert.match(mesDepois.conta.textContent, /em julho/);

  const mesAntes = abrirNavegador("/explorar");
  mesAntes.comparar("rio");
  mesAntes.escolher("mes", "7");
  await ultimo(mesAntes).responder();
  assert.equal(mesAntes.barra, "/explorar?mes=7&comparar=rio");
  mesAntes.comparar("foz");
  await ultimo(mesAntes).responder();
  assert.equal(mesAntes.barra, "/explorar?mes=7&comparar=rio,foz");

  // Clique duplo não desfaz, tirar vale com pedido pendente, e o quarto não entra.
  const varios = abrirNavegador("/explorar?comparar=salvador");
  for (const id of ["rio", "rio", "salvador", "foz", "noronha", "cusco"]) varios.comparar(id);
  assert.equal(ultimo(varios).href, "/explorar?comparar=rio,foz,noronha");

  // "Limpar filtros" com pedido pendente: o filtro limpo não volta na mudança seguinte.
  const limpo = abrirNavegador("/explorar?mes=7&estilo=praia&comparar=rio");
  limpo.clicar((a) => a.getAttribute("data-exp-limpar") !== null);
  assert.equal(ultimo(limpo).href, "/explorar?comparar=rio");
  limpo.escolher("escopo", "nacional");
  assert.equal(ultimo(limpo).href, "/explorar?escopo=nacional&comparar=rio");
});

test("achado 9: sem nada pendente, o script pede o mesmo endereço que o link tem sem JavaScript", () => {
  for (const inicial of ["/explorar", "/explorar?origem=GIG&mes=7&orcamento=899.99&ordenar=voo-curto&soMelhorEpoca=1&comparar=salvador,noronha", "/explorar?origem=REC&orcamento=1"]) {
    const total = abrirNavegador(inicial).links().length;
    for (let i = 0; i < total; i += 1) {
      const nav = abrirNavegador(inicial);
      const link = nav.links()[i];
      nav.clicar((a) => a.getAttribute("href") === link.getAttribute("href"));
      assert.equal(nav.pedidos[0]?.href ?? inicial, link.getAttribute("href"));
    }
  }
});

test("achado 10: Voltar e Avançar rápidos terminam com resultado e endereço iguais", async () => {
  const nav = abrirNavegador("/explorar?mes=6");
  nav.escolher("mes", "7");
  await ultimo(nav).responder();
  assert.equal(nav.barra, "/explorar?mes=7");
  nav.voltar();
  const junho = ultimo(nav);
  assert.equal(junho.href, "/explorar?mes=6");
  nav.avancar();
  await junho.responder();
  assert.equal(nav.barra, "/explorar?mes=7");
  assert.match(nav.conta.textContent, /em julho/);
  await ultimo(nav).responder();
  assert.match(nav.conta.textContent, /em julho/);
  assert.equal(nav.painel.form.elements.find((c) => c.name === "mes").value, "7");
  assert.equal(nav.empurrados.length, 1, "andar no histórico não cria entrada");

  // "Ver lado a lado" é só âncora: não descarta o filtro que está a caminho.
  nav.escolher("mes", "8");
  const agosto = ultimo(nav);
  nav.ancora();
  await agosto.responder();
  assert.equal(nav.barra, "/explorar?mes=8");
});

test("achado 11: aviasalesBuy:false aparece como consulta e não conta no orçamento nem na ordem", () => {
  const opts = { hoje: "2026-09-12", offers: OFFERS };
  const floripa = achar(consultar({ mes: "9" }, opts), "florianopolis");
  assert.equal(floripa.oferta.id, "gru-fln");
  assert.equal(floripa.oferta.soConsulta, true);
  assert.equal(floripa.oferta.fontePreco, "Google Flights");
  const texto = textoVisivel(pagina({ mes: "9", comparar: "florianopolis,rio" }, opts));
  assert.doesNotMatch(texto, /Oferta no ar: R\$ 1\.566/);
  assert.match(texto, /Consulta de preço: R\$ 1\.566 →/);
  assert.match(texto, /Consulta: R\$ 1\.566 →/, "na tabela também");
  assert.match(texto, /Preço visto no Google Flights em 10\/09\/2026, sem reserva confirmada no parceiro: não conta no orçamento/);

  const barata = guardada({ aviasalesBuy: false });
  assert.deepEqual(idsCom(barata), []);
  assert.deepEqual(ids(consultar({ mes: "3" }, { offers: [barata] })), ids(consultar({ mes: "3" })), "não muda a ordem");
  const reservavel = guardada({ id: "reservavel", preco_centavos: 34000 });
  assert.equal(achar(consultar({ mes: "3" }, { offers: [barata, reservavel] }), "salvador").oferta.id, "reservavel");
});

// #92 (M1): campo de partida ilegível encerra a oferta em toda parte, mesmo com
// outro campo legível. Antes do merge, `dataIda` assumia o lugar da `ida` impossível.
test("achado 12: ida impossível encerra a oferta em toda parte, mesmo com dataIda", () => {
  const impossivel = guardada({ ida: "2026-02-30", dataIda: "2027-03-10", datas_sugeridas: "10–14 mar" });
  assert.equal(viagemAindaVale(impossivel, HOJE), false);
  assert.deepEqual(idsCom(impossivel), []);
  assert.deepEqual(idsCom({ ...impossivel, ida: undefined }), SO_SALVADOR_E_CHAPADA);

  const desconhecida = { ida: "unknown", dataIda: "2027-10-01" };
  for (const offer of [guardada({ ...desconhecida, datas_sugeridas: "1–5 out" }), oferta({ ...desconhecida, datas: "1–5 out", publicadoEm: undefined })]) {
    assert.equal(achar(consultar({}, { hoje: "2027-03-01", offers: [offer] }), "salvador").oferta, null);
    assert.match(renderOfferPage(offer, { hoje: "2027-03-01" }), /Esta oferta já encerrou/);
  }
});

test("achado 13: preço zero, fração de centavo e estouro valem como sem preço", () => {
  const ruins = [
    { preco: "R$ 0" }, { preco: "R$ 0,00" }, { preco: `R$ ${"9".repeat(310)}` }, { preco: "R$ 99999999999999999" },
    ...[0, 0.1, 30000.5, -1, NaN, Infinity, 2 ** 53].map((preco_centavos) => ({ preco_centavos })),
  ];
  for (const ruim of ruins) {
    const offer = guardada({ preco_centavos: undefined, ...ruim });
    const { oferta: o, precoConsiderado } = achar(consultar({ mes: "3" }, { offers: [offer] }), "salvador");
    assert.equal(o.precoCentavos, null, JSON.stringify(ruim));
    assert.equal(o.precoTexto, "", JSON.stringify(ruim));
    assert.equal(precoConsiderado.fonte, "mes");
    assert.deepEqual(idsCom(offer, { mes: "3", orcamento: "1" }), []);
    assert.doesNotMatch(textoVisivel(pagina({ mes: "3" }, { offers: [offer] })), /∞|R\$ 0\b|NaN/);
  }
  assert.equal(precoEmCentavos("R$ 0"), null);
  assert.equal(precoEmCentavos(`R$ ${"9".repeat(310)}`), null);
  assert.equal(precoEmCentavos("R$ 0,01"), 1);
});

test("achado 14: enviar os mesmos filtros não busca nem cria outra entrada no histórico", async () => {
  const nav = abrirNavegador("/explorar");
  nav.escolher("mes", "7");
  nav.enviar();
  assert.equal(nav.pedidos.length, 1, "o pedido já está a caminho");
  await ultimo(nav).responder();
  nav.enviar();
  assert.equal(nav.pedidos.length, 1);
  assert.equal(nav.empurrados.length, 1);
  assert.equal(nav.conta.rolagens, 2, "o botão continua levando até a contagem");
  nav.voltar();
  assert.equal(nav.barra, "/explorar");

  // Endereço com os padrões escritos é o mesmo estado; mudar e desmudar também.
  const extenso = abrirNavegador("/explorar?origem=GRU&mes=7&ordenar=recomendado&escopo=todos");
  extenso.enviar();
  assert.equal(extenso.pedidos.length, 0);
  extenso.escolher("mes", "8");
  extenso.escolher("mes", "7");
  for (const p of extenso.pedidos) await p.responder();
  assert.deepEqual(extenso.empurrados, []);
  assert.match(extenso.conta.textContent, /em julho/);
});

test("achado 15: botão verde e menu continuam legíveis com o mouse em cima, nos dois temas", () => {
  const css = pageStyles();
  assert.match(css, /\.btn-green:hover\{background:var\(--green-2\);color:var\(--on-green\);\}/);
  assert.match(css, /\.site-nav a:hover\{color:var\(--text\);\}/);
  const luminancia = (hex) => {
    const cheio = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex;
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(cheio.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contraste = (a, b) => {
    const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
    return (claro + 0.05) / (escuro + 0.05);
  };
  // Só os blocos que definem a cor; apelidos como --x-on-green:var(--on-green) não são tema.
  const temas = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(:root[^{]*)\{([^}]*)\}/g)]
    .filter(([, , bloco]) => /(^|[;\s])--on-green:/.test(bloco));
  assert.deepEqual(
    temas.map(([, seletor]) => seletor.trim()).sort(),
    [":root", ":root", ':root[data-tema="claro"]', ':root[data-tema="escuro"]'],
    "claro e escuro, pelo sistema e pelo botão"
  );
  for (const [, , bloco] of temas) {
    const cor = (nome) => new RegExp(`--${nome}:(#[0-9a-f]+)`, "i").exec(bloco)[1];
    assert.ok(contraste(cor("on-green"), cor("green-2")) >= 4.5);
    assert.ok(contraste(cor("text"), cor("bg")) >= 4.5);
  }
});

/** Grava ofertas no store do servidor de teste só durante `fn`. */
async function comStore(offers, fn) {
  const arquivo = path.join(dir, "offers.json");
  writeFileSync(arquivo, JSON.stringify(offers));
  try {
    await fn();
  } finally {
    rmSync(arquivo, { force: true });
  }
}
const FUTURA = "2099-03-10";
const hrefDaOferta = async () =>
  (await (await fetch(`${base}/api/explorar?mes=3`)).json()).resultados.find((r) => r.id === "salvador").oferta.href;
/** O botão da página da oferta vai para `saida`; o único parâmetro aceito é a própria página como origem do clique. */
async function conferirBotaoDaOferta(id, saida) {
  const html = principal(await (await fetch(`${base}/ofertas/${id}`)).text());
  const botoes = [...html.matchAll(/det-buy-cta" href="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(botoes.length, 1, id);
  const url = new URL(botoes[0], base);
  assert.equal(url.origin + url.pathname, base + saida);
  if (url.search) assert.deepEqual([...url.searchParams], [["pagina", `/ofertas/${id}`]]);
}

test("achado 16: affiliateUrl leva ao parceiro como affiliate_url", async () => {
  for (const campo of ["affiliateUrl", "affiliate_url"]) {
    await comStore([guardada({ ida: FUTURA, [campo]: "https://example.org/" })], async () => {
      const href = await hrefDaOferta();
      assert.equal(href, "/saida/gru-ssa?pagina=%2Fexplorar");
      const saida = await fetch(base + href);
      assert.equal(saida.status, 200, campo);
      assert.match(await saida.text(), /class="btn btn-green exit-cta" href="https:\/\/example\.org\/"/);
      await conferirBotaoDaOferta("gru-ssa", "/saida/gru-ssa");
      const clique = await fetch(`${base}/api/offers/gru-ssa/click`, { method: "POST" });
      assert.deepEqual([clique.status, await clique.json()], [200, { redirect: "https://example.org/" }]);
    });
  }
  // Esquema proibido segue barrado, sem botão que volte para a própria página.
  await comStore([guardada({ ida: FUTURA, affiliateUrl: "javascript:alert(1)" })], async () => {
    const r = await fetch(`${base}/saida/gru-ssa`);
    assert.equal(r.status, 409);
    assert.doesNotMatch(principal(await r.text()), /javascript:|href="\/saida\//);
  });
});

test('achado 17: id "voo" é recusado em oferta nova, e o registro antigo tem saída própria', async () => {
  const voo = guardada({ id: "voo", ida: FUTURA, affiliate_url: "https://example.org/" });
  assert.throws(() => upsert(voo), /reservado/);
  await comStore([voo], async () => {
    const href = await hrefDaOferta();
    assert.equal(href, "/saida/oferta/voo?pagina=%2Fexplorar");
    const saida = await fetch(base + href);
    assert.equal(saida.status, 200);
    assert.match(await saida.text(), /exit-cta" href="https:\/\/example\.org\/"/);
    await conferirBotaoDaOferta("voo", "/saida/oferta/voo");
    assert.equal(upsert({ id: "voo", status: "expirada" }).status, "expirada", "dá para retirar o registro antigo");
  });
  // A busca por rota continua dona de /saida/voo.
  assert.equal((await fetch(`${base}/saida/voo`)).status, 400);
  assert.equal((await fetch(`${base}/saida/voo?origem=GRU&destino=SSA`)).status, 200);
});

// ---- M6: o cache da API não passa do prazo da oferta nem da virada do dia ----

/** Cache-Control e oferta de Salvador da API, com `extra` na oferta guardada e o relógio em `iso`. */
async function apiEm(iso, extra) {
  const arquivo = path.join(dir, "offers.json");
  if (extra) writeFileSync(arquivo, JSON.stringify([guardada({ id: "m6-gru-ssa", affiliate_url: "https://exemplo.test/x", ...extra })]));
  try {
    return await noInstante(iso, async () => {
      const r = await fetch(`${base}/api/explorar?mes=3`);
      const corpo = await r.json();
      assert.equal("validoAte" in corpo, false);
      const { oferta: o } = corpo.resultados.find((d) => d.id === "salvador");
      return { cache: r.headers.get("cache-control"), noAr: !!o && o.id === "m6-gru-ssa" };
    });
  } finally {
    rmSync(arquivo, { force: true });
  }
}

test("M6: oferta que vence em 10 s limita o cache, em qualquer grafia do prazo", async () => {
  for (const campo of CAMPOS_DE_PRAZO) {
    const vence = { [campo]: "2026-12-26T15:00:10Z" };
    assert.deepEqual(await apiEm(MEIO_DIA, vence), { cache: "public, max-age=10", noAr: true }, campo);
    // Menos de 1 s: sem cache. No instante do prazo a oferta sai, e o cache volta ao teto.
    assert.deepEqual(await apiEm("2026-12-26T15:00:09.500Z", vence), { cache: "no-store", noAr: true }, campo);
    assert.deepEqual(await apiEm("2026-12-26T15:00:10Z", vence), { cache: "public, max-age=300", noAr: false }, campo);
  }
  // Vale o primeiro prazo, e um prazo distante não passa do teto.
  const dois = { expires_at: "2026-12-26T18:00:00Z", supplier_expires_at: "2026-12-26T15:00:20Z" };
  assert.equal((await apiEm(MEIO_DIA, dois)).cache, "public, max-age=20");
  assert.equal((await apiEm(MEIO_DIA, { expires_at: "2026-12-26T18:00:00Z" })).cache, "public, max-age=300");
});

test("M6: prazo sem fuso é horário de Brasília; ilegível tira a oferta da resposta", async () => {
  for (const prazo of ["2026-12-26T12:00:10", "2026-12-26 12:00:10", "2026-12-26T12:00:10-03:00"]) {
    assert.deepEqual(await apiEm(MEIO_DIA, { expires_at: prazo }), { cache: "public, max-age=10", noAr: true }, prazo);
  }
  // Sem a oferta, a resposta volta a poder ir para cache até o teto.
  for (const prazo of PRAZOS_ILEGIVEIS) {
    assert.deepEqual(await apiEm(MEIO_DIA, { valid_until: prazo }), { cache: "public, max-age=300", noAr: false }, JSON.stringify(prazo));
  }
});

test("M6: sem prazo antes dela, a virada do dia em Brasília limita o cache", async () => {
  assert.equal((await apiEm("2026-12-27T02:59:15Z")).cache, "public, max-age=45");
  assert.equal((await apiEm("2026-12-27T02:59:59.500Z")).cache, "no-store");
  assert.equal((await apiEm("2026-12-27T03:00:00Z")).cache, "public, max-age=300");
  // Meia-noite em UTC não é virada aqui. Prazo só com o dia acaba na virada.
  assert.equal((await apiEm("2026-12-26T23:59:30Z")).cache, "public, max-age=300");
  const soODia = { expires_at: "2026-12-26" };
  assert.deepEqual(await apiEm("2026-12-27T02:59:15Z", soODia), { cache: "public, max-age=45", noAr: true });
  assert.deepEqual(await apiEm("2026-12-27T03:00:00Z", soODia), { cache: "public, max-age=300", noAr: false });
});
