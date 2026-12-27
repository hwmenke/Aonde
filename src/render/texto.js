// ---------------------------------------------------------------------------
// UTILITARIOS DE TEXTO — escape de HTML e formatacao de moeda.
//
// Vivem AQUI, e nao no htmlRenderer.js, para quebrar um ciclo de importacao:
// sparkline.js precisa dos dois, e o htmlRenderer.js precisa do sparkline.js
// para desenhar o grafico na pagina de oferta. Enquanto os dois estavam no
// htmlRenderer.js, o ciclo funcionava por sorte — as duas eram declaracoes de
// funcao (hoisted). Bastava alguem trocar uma por `const x = () => {}` para o
// site quebrar no carregamento do modulo, com um erro difícil de ligar a causa.
//
// O htmlRenderer.js reexporta as duas, entao quem ja importava de la continua
// funcionando.
// ---------------------------------------------------------------------------

/** Escapa os cinco caracteres perigosos em HTML. Nao-string => "". */
export function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Formata centavos como Real (pt-BR), sem centavos quando redondo
 * (184700 => "R$ 1.847"), com duas casas quando ha (184750 => "R$ 1.847,50").
 * Entrada invalida => "".
 */
export function formatBRL(centavos) {
  if (typeof centavos !== "number" || Number.isNaN(centavos)) return "";
  const reais = centavos / 100;
  const isRedondo = centavos % 100 === 0;
  const casas = isRedondo ? 0 : 2;
  try {
    const nf = new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: casas,
      maximumFractionDigits: casas,
    });
    // Texto decimal, e nao `reais`: perto do maior inteiro seguro a divisao por
    // 100 ja perde o ultimo centavo.
    const abs = Math.abs(centavos);
    const exato = `${centavos < 0 ? "-" : ""}${(abs - (abs % 100)) / 100}.${String(abs % 100).padStart(2, "0")}`;
    return nf.format(Number.isSafeInteger(centavos) ? exato : reais).replace(/\u00a0/g, " ");
  } catch {
    const inteiro = Math.trunc(Math.abs(reais));
    const milhar = String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    const sinal = reais < 0 ? "-" : "";
    if (isRedondo) return `${sinal}R$ ${milhar}`;
    const cent = String(Math.round(Math.abs(centavos) % 100)).padStart(2, "0");
    return `${sinal}R$ ${milhar},${cent}`;
  }
}

const SIMBOLO_PARA_ISO = { R$: "BRL", US$: "USD", "€": "EUR" };

/**
 * Codigo da moeda em maiusculas ("usd" => "USD"). Vazio e real: e a convencao
 * dos registros antigos, gravados sem moeda. Codigo desconhecido fica como veio,
 * para nunca se misturar com real.
 */
export function normalizarMoeda(moeda) {
  const codigo = String(moeda ?? "").trim().toUpperCase();
  return SIMBOLO_PARA_ISO[codigo] || codigo || "BRL";
}

/** Centavos na moeda da oferta: "R$ 300", "US$ 300", "€ 300". Nao converte valor. */
export function formatCentavos(centavos, moeda = "BRL") {
  if (moeda === "BRL") return formatBRL(centavos);
  if (typeof centavos !== "number" || Number.isNaN(centavos)) return "";
  const casas = centavos % 100 === 0 ? 0 : 2;
  const opcoes = { minimumFractionDigits: casas, maximumFractionDigits: casas };
  try {
    const nf = new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda, ...opcoes });
    return nf.format(centavos / 100).replace(/\u00a0/g, " ");
  } catch {
    return `${moeda} ${(centavos / 100).toFixed(casas).replace(".", ",")}`; // codigo fora da ISO 4217
  }
}

/**
 * Formata centavos na moeda da oferta (codigo ISO), com a mesma regra de casas
 * do formatBRL: "USD" => "US$ 268", "EUR" => "€ 450". Sem moeda declarada, e
 * real. Nao converte valor. Codigo que o Intl nao aceita aparece como veio.
 */
export function formatMoeda(centavos, moeda) {
  const codigo = typeof moeda === "string" ? moeda.trim().toUpperCase() : "";
  if (!codigo || codigo === "BRL") return formatBRL(centavos);
  if (typeof centavos !== "number" || Number.isNaN(centavos)) return "";
  const casas = centavos % 100 === 0 ? 0 : 2;
  const opcoes = { minimumFractionDigits: casas, maximumFractionDigits: casas };
  try {
    return new Intl.NumberFormat("pt-BR", { ...opcoes, style: "currency", currency: codigo })
      .format(centavos / 100)
      .replace(/\u00a0/g, " ");
  } catch {
    return `${codigo} ${new Intl.NumberFormat("pt-BR", opcoes).format(centavos / 100)}`;
  }
}

/**
 * Marcador de dolar SO PARA EXIBICAO. Os dados guardam "USD $268" (codigo ISO
 * e simbolo juntos); na tela isso vira "US$ 268", a forma usada em pt-BR, com
 * um unico marcador de moeda. O "$" solto antes de numero ("o $513") tambem
 * vira "US$": no conteudo de oferta ele sempre e dolar, e "R$" fica intacto.
 * Nao converte valor nenhum — so reescreve o rotulo.
 */
export function formatMoedaExibicao(txt) {
  if (txt === null || txt === undefined) return "";
  return String(txt)
    .replace(/\bUSD\s*\$\s*(?=\d)/g, "US$ ")
    .replace(/\bUSD\s+(?=\d)/g, "US$ ")
    .replace(/(?<![A-Za-z$\d])\$\s*(?=\d)/g, "US$ ");
}

/**
 * Texto sem acento e sem caixa, para comparar/buscar: quem digita
 * "florianopolis" precisa achar "Florianópolis".
 */
export function semAcento(txt) {
  return String(txt || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

// ---------------------------------------------------------------------------
// PREPOSICAO + NOME DE LUGAR, com a contracao certa do pt-BR.
//
// Cidade quase nunca leva artigo ("ir a Salvador", "ficar em Cusco"), mas
// alguns destinos levam: o Rio de Janeiro, a Chapada Diamantina, os Lencois
// Maranhenses. Interpolar "ir a ${nome}" as cegas gerava "ir a Rio de
// Janeiro" / "ficar em Chapada Diamantina" — portugues errado em texto que
// vai para o Google (FAQPage) e para a pagina. Aqui o artigo vem de uma lista
// curta e explicita (nada de adivinhar por genero da palavra) ou de um
// `artigo` declarado pelo proprio conteudo.
// ---------------------------------------------------------------------------

const ARTIGOS_VALIDOS = new Set(["o", "a", "os", "as"]);

// Casamento por nome inteiro (sem acento/caixa) ou por prefixo de nome
// geografico que sempre leva artigo ("Chapada ...", "Serra ...").
const ARTIGO_POR_NOME = new Map([
  ["rio de janeiro", "o"],
  ["lencois maranhenses", "os"],
  ["pantanal", "o"],
  ["jalapao", "o"],
]);
const ARTIGO_POR_PREFIXO = [
  [/^chapadas?\s/, (m) => (m[0].trim() === "chapadas" ? "as" : "a")],
  [/^serra\s/, () => "a"],
  [/^ilha\s/, () => "a"],
  [/^vale\s/, () => "o"],
];

/** Artigo definido que o nome de lugar pede ("o", "a", "os", "as") ou "". */
export function artigoDoLugar(nome, artigo) {
  if (typeof artigo === "string" && ARTIGOS_VALIDOS.has(artigo)) return artigo;
  const chave = semAcento(nome).replace(/\s+/g, " ");
  if (!chave) return "";
  if (ARTIGO_POR_NOME.has(chave)) return ARTIGO_POR_NOME.get(chave);
  for (const [re, art] of ARTIGO_POR_PREFIXO) {
    const m = chave.match(re);
    if (m) return art(m);
  }
  return "";
}

const CONTRACOES = {
  a: { "": "a", o: "ao", a: "à", os: "aos", as: "às" },
  de: { "": "de", o: "do", a: "da", os: "dos", as: "das" },
  em: { "": "em", o: "no", a: "na", os: "nos", as: "nas" },
  para: { "": "para", o: "para o", a: "para a", os: "para os", as: "para as" },
};

/**
 * "a"/"de"/"em"/"para" + lugar, ja contraido: ("a", "Rio de Janeiro") =>
 * "ao Rio de Janeiro"; ("em", "Chapada Diamantina") => "na Chapada
 * Diamantina"; ("de", "Salvador") => "de Salvador". `artigo` opcional força
 * o artigo ("" nao força nada).
 */
export function comPreposicao(prep, nome, artigo) {
  const lugar = String(nome || "").trim();
  const tabela = CONTRACOES[prep];
  if (!tabela) throw new Error(`preposicao nao suportada: ${prep}`);
  if (!lugar) return tabela[""];
  return `${tabela[artigoDoLugar(lugar, artigo)]} ${lugar}`;
}
