// Destinos evergreen: paginas SEO de destino (quando ir, aeroportos, dicas
// para achar passagem, entrada/visto) SEM preco inventado.
//
// Cada entrada e editorial + fontes oficiais onde a regra pode envelhecer.
// CTAs de passagem passam por /voos/... ou /saida/voo?pagina= para atribuicao.
// Vive em arquivo proprio para nao disputar o htmlRenderer com outros workers.

import { GUIDE_LIST } from "./aondeContent.js";
import { rotuloCompletoAeroporto, cidadeDoIata } from "./aeroportos.js";
import { escapeHtml } from "./texto.js";
import { hrefRota, slugDaRota, listarRotas } from "./rotasEvergreen.js";

/** Fontes oficiais reutilizaveis (regras de entrada mudam). */
export const FONTES_DESTINO = Object.freeze({
  anacDocumentos: {
    nome: "ANAC — documentos para viajar",
    url: "https://www.gov.br/anac/pt-br/assuntos/passageiros/documentos-para-viajar",
  },
  portalConsular: {
    nome: "Portal Consular — Itamaraty",
    url: "https://www.gov.br/mre/pt-br/assuntos/portal-consular",
  },
  pfPassaporte: {
    nome: "Polícia Federal — passaporte",
    url: "https://www.gov.br/pf/pt-br/assuntos/passaporte",
  },
  embaixadaEua: {
    nome: "Embaixada dos EUA no Brasil — vistos",
    url: "https://br.usembassy.gov/pt/vistos/",
  },
  vwpEua: {
    nome: "Embaixada dos EUA — Visa Waiver Program",
    url: "https://br.usembassy.gov/visas/visa-waiver-program/",
  },
  etias: {
    nome: "ETIAS (União Europeia) — viajantes sem visto",
    url: "https://travel-europe.europa.eu/etias_en",
  },
});

const CONFERIDO_EM = "2026-12-25";

/**
 * Catalogo de destinos de alta intencao (BR + America do Sul + hubs
 * internacionais que o brasileiro mais pesquisa). Sem `preco` / urgencia.
 */
export const DESTINOS_EVERGREEN = Object.freeze([
  {
    id: "orlando",
    nome: "Orlando",
    pais: "Estados Unidos",
    iatas: ["MCO"],
    resumo:
      "Destino clássico de parques e resorts. A passagem muda muito conforme a temporada escolar dos EUA — aqui só orientamos a busca; o preço fica no parceiro.",
    quandoIr:
      "Fora das férias escolares norte-americanas (setembro–novembro e janeiro, fora do feriado de Ano Novo) costuma haver mais disponibilidade de voos e hotéis. Verão no Hemisfério Norte (junho–agosto) e o período de Thanksgiving/Natal são os mais disputados.",
    aeroportos:
      "O aeroporto principal é Orlando International (MCO). Alguns pacotes e conexões usam Orlando Sanford (SFB); confira o código no bilhete antes de reservar traslado.",
    passagemBarata:
      "Compare ida e volta com flexibilidade de ±3 dias, teste sair de GRU e de GIG, e evite fechar só pela data “redonda” de sábado. Use a página da rota no Aonde para abrir a busca atual no Aviasales — sem tarifa inventada nesta página.",
    entrada: {
      texto:
        "Brasileiro precisa de visto de turismo (B1/B2) para os Estados Unidos. O Brasil não participa do Visa Waiver Program (ESTA). Confirme o tipo de visto e a validade do passaporte no site da Embaixada dos EUA antes de comprar a passagem.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.embaixadaEua, FONTES_DESTINO.vwpEua, FONTES_DESTINO.pfPassaporte],
    },
  },
  {
    id: "miami",
    nome: "Miami",
    pais: "Estados Unidos",
    iatas: ["MIA"],
    resumo:
      "Hub de conexões e compras no sul da Flórida. Muitas tarifas saindo de São Paulo e do Rio — o valor do dia está no parceiro.",
    quandoIr:
      "Abril–junho e setembro–novembro costumam ser mais calmos que o verão americano e o auge do inverno (dezembro–fevereiro), quando a demanda de lazer sobe.",
    aeroportos:
      "Miami International (MIA) é o aeroporto principal. Fort Lauderdale (FLL) fica perto e às vezes aparece em buscas — confirme o aeroporto no bilhete.",
    passagemBarata:
      "Pesquise MIA e, se fizer sentido para o seu roteiro, FLL na mesma janela. Datas midweek e janelas fora de feriados americanos costumam abrir mais opções no comparador.",
    entrada: {
      texto:
        "Entrada nos EUA com visto de turismo B1/B2. Não há ESTA para passaporte brasileiro. Leve o passaporte válido e confira a validade do visto na Embaixada dos EUA.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.embaixadaEua, FONTES_DESTINO.vwpEua],
    },
  },
  {
    id: "buenos-aires",
    nome: "Buenos Aires",
    pais: "Argentina",
    iatas: ["EZE", "AEP"],
    guiaId: "buenosaires",
    resumo:
      "O clássico de fim de semana ou feriado prolongado na América do Sul. Há roteiro de 5 dias no Aonde para combinar com a passagem.",
    quandoIr:
      "Outono e primavera no Hemisfério Sul (março–maio e setembro–novembro) costumam ser agradáveis para caminhar. Inverno (junho–agosto) é mais frio e seco; verão (dezembro– fevereiro) é quente e de férias.",
    aeroportos:
      "Ezeiza (EZE) recebe a maior parte dos voos internacionais. Aeroparque (AEP) fica mais perto do centro e atende muitos voos regionais. O código de cidade BUE agrupa os dois — no Aonde a busca usa um aeroporto específico.",
    passagemBarata:
      "Compare EZE e AEP, e teste saídas de GRU, GIG e VCP. Feriados brasileiros longos esgotam rápido: flexibilidade de um dia já muda o resultado no parceiro.",
    entrada: {
      texto:
        "Brasileiro costuma entrar na Argentina sem visto de turismo, com RG em bom estado (emitido há menos de 10 anos, segundo a prática citada pela ANAC para destinos do bloco) ou com passaporte. CNH não serve como documento de viagem. Confirme sempre na companhia aérea e no Portal Consular antes do embarque.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos, FONTES_DESTINO.portalConsular],
    },
  },
  {
    id: "santiago",
    nome: "Santiago",
    pais: "Chile",
    iatas: ["SCL"],
    resumo:
      "Porta de entrada para o Chile e conexão comum para o Atacama e o sul. Sem preço fixo nesta página — só a rota até o parceiro.",
    quandoIr:
      "Primavera (setembro–novembro) e outono (março–maio) são períodos clássicos para a cidade. Inverno traz neve na cordilheira; verão é seco e quente no vale.",
    aeroportos:
      "Santiago (SCL / Arturo Merino Benítez) é o hub internacional. Voos para Calama (CJC) seguem para o Atacama — são outra rota.",
    passagemBarata:
      "Busque ida e volta GRU–SCL com flexibilidade. Se o destino final for o Atacama, compare passagem até SCL + conexão doméstica versus bilhete até CJC.",
    entrada: {
      texto:
        "Brasileiro costuma entrar no Chile sem visto de turismo, com RG (regras do bloco Mercosul/associados citadas pela ANAC) ou passaporte. O Chile é rigoroso com alimentos na bagagem: declare frutas, carnes e sementes. Confirme no Portal Consular e na companhia.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos, FONTES_DESTINO.portalConsular],
    },
  },
  {
    id: "cusco",
    nome: "Cusco",
    pais: "Peru",
    iatas: ["CUZ"],
    guiaId: "cusco",
    resumo:
      "Base para Machu Picchu. Peça planejamento de altitude e datas na estação seca — a passagem você confere no parceiro.",
    quandoIr:
      "Estação seca (abril–outubro) é a mais buscada para trekkings e visitas a Machu Picchu. Novembro–março traz mais chuva na serra.",
    aeroportos:
      "Cusco (CUZ) recebe voos domésticos, em geral com conexão em Lima (LIM). Quase ninguém chega de voo direto internacional longo a CUZ.",
    passagemBarata:
      "Compare GRU–LIM–CUZ no mesmo bilhete versus trechos separados. Reserve margem no primeiro dia em Cusco por causa da altitude — isso é logística, não preço.",
    entrada: {
      texto:
        "Brasileiro costuma viajar ao Peru com RG ou passaporte (prática citada pela ANAC para países do bloco). Regras de estada e documentos podem mudar: confirme no Portal Consular e na Migraciones do Peru antes de embarcar. Cusco fica a cerca de 3.400 m — fale com um médico se tiver restrição de altitude.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos, FONTES_DESTINO.portalConsular],
    },
  },
  {
    id: "montevideu",
    nome: "Montevidéu",
    pais: "Uruguai",
    iatas: ["MVD"],
    guiaId: "montevideu",
    resumo:
      "Capital uruguaia a um pulo do Sul do Brasil. Boa combinação com Colonia e praias — a tarifa do dia está no Aviasales.",
    quandoIr:
      "Primavera e outono (setembro–novembro e março–maio) são agradáveis. Verão (dezembro–fevereiro) enche o litoral; inverno é úmido e mais frio.",
    aeroportos:
      "Carrasco (MVD) é o aeroporto internacional de Montevidéu. Há também travessia de ferry a partir de Buenos Aires — outro modal, não coberto por estas páginas de voo.",
    passagemBarata:
      "Compare saídas de GRU, POA e GIG. Feriados brasileiros e o Réveillon uruguaio mudam a disponibilidade — flexibilidade de data ajuda na busca do parceiro.",
    entrada: {
      texto:
        "Brasileiro costuma entrar no Uruguai sem visto de turismo, com RG em bom estado ou passaporte (orientação alinhada à ANAC para o bloco). CNH não serve. Confirme na companhia e no Portal Consular.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos, FONTES_DESTINO.portalConsular],
    },
  },
  {
    id: "lisboa",
    nome: "Lisboa",
    pais: "Portugal",
    iatas: ["LIS"],
    resumo:
      "A ponte mais comum do Brasil para a Europa. Compare no parceiro; aqui não publicamos tarifa.",
    quandoIr:
      "Março–maio e setembro–novembro costumam equilibrar clima e movimento. Julho–agosto é alto verão europeu; inverno é mais chuvoso e com menos luz.",
    aeroportos:
      "Lisboa (LIS / Humberto Delgado) é o hub. Porto (OPO) é alternativa no norte de Portugal — outra rota no Aonde quando existir no catálogo.",
    passagemBarata:
      "Teste ida e volta com ±2 dias e, se puder, sair de GRU ou GIG. Evite amarrar só a data de feriado brasileiro prolongado sem olhar o dia seguinte.",
    entrada: {
      texto:
        "Brasileiro entra em Portugal para turismo sem visto nacional, dentro das regras do Espaço Schengen (em geral até 90 dias em qualquer período de 180 dias — confirme o texto vigente). Passaporte válido é o documento usual. O ETIAS (autorização eletrônica da UE) ainda não estava plenamente exigido para todos os viajantes na data desta página: acompanhe o site oficial da UE e o Portal Consular antes de viajar.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.portalConsular, FONTES_DESTINO.etias, FONTES_DESTINO.pfPassaporte],
    },
  },
  {
    id: "salvador",
    nome: "Salvador",
    pais: "Brasil",
    iatas: ["SSA"],
    guiaId: "salvador",
    resumo:
      "Centro histórico, orla e axé. Há roteiro de 5 dias no Aonde; a passagem nacional você confere no parceiro.",
    quandoIr:
      "Setembro–março concentra sol e movimento de verão. Abril–julho traz mais chuva em alguns trechos, com menos filas em atrações.",
    aeroportos:
      "Salvador (SSA / Deputado Luís Eduardo Magalhães) é o aeroporto internacional da capital baiana.",
    passagemBarata:
      "Rotas a partir de GRU, GIG, CGH, CNF e BSB aparecem com frequência. Compare datas midweek e evite só o feriado prolongado se puder flexionar um dia.",
    entrada: {
      texto:
        "Trecho doméstico: brasileiro viaja com documento de identificação válido conforme as regras da ANAC e da companhia. Não há visto de entrada para cidadão brasileiro no próprio país.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos],
    },
  },
  {
    id: "recife",
    nome: "Recife",
    pais: "Brasil",
    iatas: ["REC"],
    guiaId: "portodegalinhas",
    resumo:
      "Porta para Porto de Galinhas e o litoral pernambucano. Roteiro de praia + cidade no Aonde; preço no parceiro.",
    quandoIr:
      "Setembro–março costuma ter mais sol no litoral. Abril–julho concentra mais chuva — ainda assim há quem prefira menos movimento.",
    aeroportos:
      "Recife (REC / Guararapes) é o aeroporto principal. Transfer para Porto de Galinhas é terrestre — não há voo comercial até a praia.",
    passagemBarata:
      "GRU–REC e GIG–REC são as rotas mais buscadas. Flexibilidade de um dia e comparação entre cias no Aviasales bastam para começar sem inventar tarifa aqui.",
    entrada: {
      texto:
        "Voo doméstico: documento de identidade válido segundo a ANAC e a companhia aérea. Sem visto para brasileiro.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos],
    },
  },
  {
    id: "fortaleza",
    nome: "Fortaleza",
    pais: "Brasil",
    iatas: ["FOR"],
    guiaId: "jeri",
    resumo:
      "Base para Jericoacoara e o litoral cearense. A passagem GRU–FOR muda bastante — confira no parceiro.",
    quandoIr:
      "Julho–dezembro costuma reunir vento e sol no Ceará. O primeiro semestre traz mais chuva em vários trechos do estado.",
    aeroportos:
      "Fortaleza (FOR / Pinto Martins) é o hub. Jericoacoara tem aeroporto próprio (JJD) em alguns períodos — confira se o bilhete é FOR ou JJD.",
    passagemBarata:
      "Compare FOR versus JJD se o destino final for Jeri. Saídas de GRU e GIG são as mais comuns no catálogo do Aonde.",
    entrada: {
      texto:
        "Trecho doméstico com documento válido (ANAC / companhia). Sem visto para brasileiro.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos],
    },
  },
  {
    id: "florianopolis",
    nome: "Florianópolis",
    pais: "Brasil",
    iatas: ["FLN"],
    guiaId: "florianopolis",
    resumo:
      "Ilha e serra catarinense. Verão na praia, inverno na serra próxima — a tarifa você vê no parceiro.",
    quandoIr:
      "Dezembro–março é o auge do verão. Julho concentra frio e procura pela serra. Entressafra (abril–junho e agosto–novembro) costuma ter mais folga de hospedagem.",
    aeroportos:
      "Florianópolis (FLN / Hercílio Luz) atende a ilha. Quem vai à serra gaúcha às vezes voa até POA — outro destino.",
    passagemBarata:
      "GRU–FLN e CNF–FLN aparecem com frequência. Evite amarrar só o Réveillon ou o Carnaval sem olhar datas vizinhas no comparador.",
    entrada: {
      texto:
        "Voo doméstico: documento de identificação válido conforme ANAC e companhia. Sem visto para brasileiro.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos],
    },
  },
  {
    id: "foz-do-iguacu",
    nome: "Foz do Iguaçu",
    pais: "Brasil",
    iatas: ["IGU"],
    guiaId: "foz",
    resumo:
      "Cataratas e Tríplice Fronteira. Há roteiro no Aonde; Congonhas e Guarulhos costumam alimentar a rota.",
    quandoIr:
      "Março–junho e agosto–novembro costumam equilibrar clima e filas. Feriados longos e o verão (dezembro–fevereiro) concentram mais gente nas cataratas.",
    aeroportos:
      "Foz do Iguaçu (IGU) fica do lado brasileiro. Há também o aeroporto de Puerto Iguazú (IGR) na Argentina — bilhete diferente.",
    passagemBarata:
      "CGH–IGU e GRU–IGU são as rotas mais citadas no Aonde. Compare as duas origens na mesma janela de datas no parceiro.",
    entrada: {
      texto:
        "Trecho doméstico brasileiro: documento válido (ANAC). Se cruzar a fronteira para a Argentina ou o Paraguai, leve o documento aceito nesse país (RG/passaporte conforme o destino) e confirme no Portal Consular.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos, FONTES_DESTINO.portalConsular],
    },
  },
  {
    id: "nova-york",
    nome: "Nova York",
    pais: "Estados Unidos",
    iatas: ["JFK"],
    resumo:
      "Hub do nordeste americano. Brasileiro precisa de visto; o preço do voo GRU–JFK fica no parceiro.",
    quandoIr:
      "Abril–junho e setembro–novembro costumam ser mais amenos que o verão quente e o inverno rigoroso. Feriados americanos e o Réveillon em Times Square disparam a procura.",
    aeroportos:
      "John F. Kennedy (JFK) é o mais comum em voos longos do Brasil. Newark (EWR) e LaGuardia (LGA) também servem a cidade — confira o código no bilhete.",
    passagemBarata:
      "Compare JFK e EWR na mesma busca quando o parceiro permitir. Flexibilidade de dia e de aeroporto de saída (GRU/GIG) muda o resultado sem inventarmos tarifa aqui.",
    entrada: {
      texto:
        "Visto de turismo B1/B2 obrigatório para brasileiro. O Brasil não está no Visa Waiver Program (ESTA). Confirme na Embaixada dos EUA e na Polícia Federal (passaporte).",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.embaixadaEua, FONTES_DESTINO.vwpEua, FONTES_DESTINO.pfPassaporte],
    },
  },
  {
    id: "lima",
    nome: "Lima",
    pais: "Peru",
    iatas: ["LIM"],
    resumo:
      "Capital peruana e conexão habitual para Cusco. Use a busca do parceiro; regras de entrada têm fonte abaixo.",
    quandoIr:
      "Lima tem microclimas: de dezembro a abril o litoral costuma estar mais seco e quente; de junho a outubro a garúa (neblina úmida) é comum. Para Cusco, a estação seca (abril–outubro) manda no calendário.",
    aeroportos:
      "Lima (LIM / Jorge Chávez) é o hub internacional do Peru. Cusco (CUZ) segue em voo doméstico.",
    passagemBarata:
      "Compare GRU–LIM direto e GRU–LIM–CUZ se Machu Picchu for o objetivo. Datas na estação seca enchem com antecedência — isso é demanda, não um preço publicado aqui.",
    entrada: {
      texto:
        "Brasileiro costuma entrar no Peru com RG ou passaporte (orientação alinhada à ANAC para o bloco). Confirme estada e documentos no Portal Consular e na Migraciones do Peru.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos, FONTES_DESTINO.portalConsular],
    },
  },
  {
    id: "natal",
    nome: "Natal",
    pais: "Brasil",
    iatas: ["NAT"],
    resumo:
      "Dunas e litoral potiguar. Sem roteiro de 5 dias dedicado ainda — a passagem NAT você pesquisa no parceiro.",
    quandoIr:
      "Setembro–março concentra mais sol no litoral. O primeiro semestre traz mais chuva em vários anos, com menos movimento turístico.",
    aeroportos:
      "Natal (NAT / Governador Aluízio Alves, em São Gonçalo do Amarante) é o aeroporto comercial da região metropolitana.",
    passagemBarata:
      "GRU–NAT é a rota de referência no catálogo. Compare midweek e evite fechar só o feriado prolongado se puder deslocar um dia.",
    entrada: {
      texto:
        "Voo doméstico: documento válido segundo ANAC e companhia. Sem visto para brasileiro.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos],
    },
  },
  {
    id: "maceio",
    nome: "Maceió",
    pais: "Brasil",
    iatas: ["MCZ"],
    guiaId: "maceio",
    resumo:
      "Piscinas naturais e litoral alagoano. Há roteiro no Aonde; a passagem MCZ fica no parceiro.",
    quandoIr:
      "Setembro–março costuma ter mais sol. Abril–agosto concentra mais chuva — ainda assim há quem busque menos gente na praia.",
    aeroportos:
      "Maceió (MCZ / Zumbi dos Palmares) atende a capital e o litoral próximo (incluindo acessos a Maragogi por terra).",
    passagemBarata:
      "GRU–MCZ é a rota mais buscada. Flexibilidade de data e comparação no Aviasales bastam para começar sem preço inventado nesta página.",
    entrada: {
      texto:
        "Trecho doméstico com documento de identificação válido (ANAC). Sem visto para brasileiro.",
      conferidoEm: CONFERIDO_EM,
      fontes: [FONTES_DESTINO.anacDocumentos],
    },
  },
]);

const POR_ID = new Map(DESTINOS_EVERGREEN.map((d) => [d.id, d]));
const POR_IATA = new Map();
for (const d of DESTINOS_EVERGREEN) {
  for (const iata of d.iatas || []) {
    const code = String(iata).toUpperCase();
    if (!POR_IATA.has(code)) POR_IATA.set(code, d);
  }
}

export function destinoPorId(id) {
  if (!id || typeof id !== "string") return null;
  return POR_ID.get(id.trim().toLowerCase()) || null;
}

/** Resolve destino a partir do IATA de chegada da rota. */
export function destinoPorIata(iata) {
  if (!iata) return null;
  return POR_IATA.get(String(iata).trim().toUpperCase()) || null;
}

export function hrefDestino(id) {
  const d = destinoPorId(id);
  return d ? `/destinos/${d.id}` : "";
}

export function tituloDoDestino(d) {
  if (!d) return "";
  return `Guia de ${d.nome}: quando ir, aeroporto e passagem`;
}

export function descricaoDoDestino(d) {
  if (!d) return "";
  const base = `${d.nome}${d.pais ? ` (${d.pais})` : ""}.`;
  return `${base} Quando ir, aeroportos, dicas para buscar passagem barata e entrada/visto com fontes. Sem preço inventado.`.slice(0, 160);
}

export function guiaDoDestino(d) {
  if (!d || !d.guiaId) return null;
  return GUIDE_LIST.find((g) => g.id === d.guiaId) || null;
}

/** Rotas evergreen que chegam neste destino (por IATA). */
export function rotasDoDestino(d) {
  if (!d) return [];
  const set = new Set((d.iatas || []).map((x) => String(x).toUpperCase()));
  return listarRotas().filter((r) => set.has(String(r.destino).toUpperCase()));
}

export function listarDestinos() {
  return [...DESTINOS_EVERGREEN];
}

/** Card do indice /destinos — reusa visual de rota-card. */
export function cartaoDestinoHtml(d) {
  if (!d) return "";
  const href = hrefDestino(d.id);
  if (!href) return "";
  const iatas = (d.iatas || []).join(" · ");
  return (
    `<a class="rota-card" href="${escapeHtml(href)}">` +
    `<span class="rota-card-k">${escapeHtml(iatas || d.pais || "Destino")}</span>` +
    `<strong class="rota-card-tit">${escapeHtml(d.nome)}</strong>` +
    `<span class="rota-card-txt">${escapeHtml(d.resumo)}</span>` +
    `<span class="rota-card-cta">Ver guia do destino →</span>` +
    `</a>`
  );
}

export function gradeDestinosHtml(destinos, { titulo, sub, max = 8 } = {}) {
  const lista = (Array.isArray(destinos) ? destinos : []).slice(0, max);
  if (!lista.length) return "";
  const cards = lista.map((d) => cartaoDestinoHtml(d)).join("");
  return (
    `<section class="rotas-ever" aria-labelledby="destinos-ever-h">` +
    (titulo
      ? `<h2 id="destinos-ever-h" class="rotas-ever-h">${escapeHtml(titulo)}</h2>`
      : `<h2 id="destinos-ever-h" class="so-leitor">Destinos</h2>`) +
    (sub ? `<p class="rotas-ever-sub">${escapeHtml(sub)}</p>` : "") +
    `<div class="rotas-ever-grid">${cards}</div>` +
    `<p class="rotas-ever-mais"><a href="/destinos">Ver todos os destinos →</a></p>` +
    `</section>`
  );
}

/** Rotulos de aeroporto para a pagina (cidade · local · IATA). */
export function rotulosAeroportosDestino(d) {
  return (d && Array.isArray(d.iatas) ? d.iatas : [])
    .map((code) => rotuloCompletoAeroporto(code) || cidadeDoIata(code) || code)
    .filter(Boolean);
}

/** Links internos de rotas /voos/xx-yy para o destino. */
export function linksRotasDestinoHtml(d) {
  const rotas = rotasDoDestino(d);
  if (!rotas.length) return "";
  const itens = rotas
    .map((r) => {
      const href = hrefRota(r.origem, r.destino);
      if (!href) return "";
      const de = cidadeDoIata(r.origem) || r.origem;
      const para = cidadeDoIata(r.destino) || r.destino;
      return (
        `<li><a href="${escapeHtml(href)}">${escapeHtml(de)} → ${escapeHtml(para)}` +
        ` <span class="destino-rota-iata">(${escapeHtml(slugDaRota(r.origem, r.destino))})</span></a></li>`
      );
    })
    .filter(Boolean)
    .join("");
  if (!itens) return "";
  return `<ul class="destino-rotas">${itens}</ul>`;
}
