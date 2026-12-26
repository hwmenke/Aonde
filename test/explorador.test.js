// /explorar: leitura dos roteiros, datas sugeridas, filtros, comparação,
// página, API e o caminho até a saída rastreada.
//
// `hoje` é sempre injetado nos testes de domínio e de página: nada aqui vence
// com o calendário.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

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
import { renderHomePage, renderGuidesIndexPage } from "../src/render/htmlRenderer.js";
import { GUIDE_LIST } from "../src/render/aondeContent.js";
import { cidadeDoIata } from "../src/render/aeroportos.js";
import { eventoPermitido } from "../src/analytics/events.js";
import { ofertaEncerrada } from "../src/offerDeparture.js";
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
  assert.equal(o.href, "/saida/gru-bue");
});

test("oferta com link de parceiro vai para /saida; sem link, para a página da oferta", () => {
  const href = (extra) => achar(consultar({}, { offers: [oferta(extra)] }), "salvador").oferta.href;
  assert.equal(href({ aviasalesUrl: "https://www.aviasales.com/search/GRU1003SSA17031" }), "/saida/gru-ssa-teste");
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
    assert.match(href, /^\/saida\/voo\?origem=BEL&destino=[A-Z]{3}&ida=2027-09-\d\d&volta=2027-09-\d\d&adultos=1$/);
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
  const r = await fetch(`${base}/api/explorar?origem=GIG&mes=7&comparar=salvador,noronha`);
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
    const cache = async (token) => (await fetch(`${base}/api/explorar`, { headers: { "x-admin-token": token } })).headers.get("cache-control");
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
