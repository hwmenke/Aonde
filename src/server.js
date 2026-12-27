// API REST zero-dependencia (node:http, sem framework).
//
// createServer() retorna o http.Server SEM dar listen — quem chama decide a
// porta (nos testes, server.listen(0) sobe numa porta livre). Todo request e
// tratado dentro de um try/catch: um request malformado responde erro JSON,
// nunca derruba o processo.
//
// Endpoints:
//   GET  /api/health              -> validateConfig() + contagem de rotas/ofertas
//   GET  /api/offers?status=...   -> ofertas publicadas e no ar; com
//                                    x-admin-token, todas ou so as do status
//   GET  /api/offers/:id          -> oferta ou 404 JSON (encerrada tambem e
//                                    404, menos para o admin)
//   POST /api/offers/:id/click    -> registra clique (data/clicks.jsonl) e
//                                    responde { redirect: affiliate_url };
//                                    encerrada: 410 { ok: false }, sem registro
//   GET  /api/explorar?origem=&mes=&orcamento=&comparar=... -> destinos por
//                                    mês, orçamento e origem (mesma consulta
//                                    da página /explorar)
//   GET  /saida/voo?origem=&destino= -> interstitial de saida para busca de
//                                    voo por rota (nao e uma oferta do
//                                    catalogo); registra clique com id
//                                    "voo:ORIGEM-DESTINO". Ver handleExitFlightHtml.
//   GET  /saida/hotel?destino=&pagina= -> interstitial de saida para a busca
//                                    de hospedagem (Hotellook); URL montada no
//                                    servidor. Ver handleExitHotelHtml.
//   POST /api/newsletter/subscribe   -> dispara double opt-in (LGPD)
//   GET  /api/newsletter/confirm     -> confirma opt-in via token
//   POST /api/newsletter/unsubscribe -> descadastro idempotente
//   POST /api/alerts                 -> cria regra de alerta de preco
//
// CORS: habilitado apenas se AONDE_CORS_ORIGIN estiver definido (ausente = sem
// header CORS algum).
//
// SEGURANCA (inbound):
//   - Rate limiting por IP (janela fixa, em memoria) nos 4 POSTs publicos de
//     escrita acima (subscribe/unsubscribe/alerts/click). Ver
//     src/inboundRateLimiter.js para o algoritmo e as env vars de config.
//   - A resposta de /api/newsletter/subscribe e sempre { status: "ok" } —
//     nunca revela se o e-mail ja estava cadastrado/confirmado (evita
//     enumeracao de e-mails). O comportamento interno (nao reenviar opt-in a
//     quem ja confirmou) continua diferenciado, so a resposta HTTP nao vaza.
//   - Redirecionamentos de afiliado (handleClick/handleExitHtml) so aceitam
//     affiliate_url com esquema http:/https: — outros esquemas (ex.:
//     "javascript:") sao rejeitados com 409.

import http from "node:http";
import { gzipSync, brotliCompressSync, constants as zlibConstants } from "node:zlib";
import path from "node:path";
import { appendFileSync, readFileSync, existsSync } from "node:fs";

import { validateConfig } from "./health.js";
import { getConfig } from "./config.js";
import { listOffers, getOffer, countOffers } from "./store/offersStore.js";
import {
  renderHomePage,
  renderOffersPage,
  renderOfferPage,
  renderGuidePage,
  renderGuidesIndexPage,
  renderResultsPage,
  renderMapPage,
  renderExitPage,
  renderExitHotelPage,
  renderHelpPage,
  renderSalvosPage,
  renderCancelPage,
  renderPrivacyPage,
  renderTermsPage,
  renderAlertsPage,
  renderNewsletterStatusPage,
  renderUnsubscribePage,
  renderNotFoundPage,
  renderServerErrorPage,
  renderTodayPage,
  vitrineAtiva,
  renderRegiaoPage,
  renderRotasIndexPage,
  renderRotaPage,
  renderDestinosIndexPage,
  renderDestinoPage,
  styleAssetPath,
  scriptAssetPath,
  pageStylesCss,
  sharedEnhancementScript,
  STYLE_TAG_RE,
} from "./render/htmlRenderer.js";
import { renderExplorePage } from "./render/exploradorHtml.js";
import { consultarExplorador } from "./render/explorador.js";
import { renderExitFlightPage, montarBuscaAviasales, aviasalesComOrigem } from "./render/exitFlight.js";
import {
  buildHotellookSearchUrl,
  normalizarDestinoHotel,
  isHotellookUrl,
  alvoHotel,
} from "./render/exitHotel.js";
import { OFFERS as CONTENT_OFFERS, GUIDES } from "./render/aondeContent.js";
import { ROTAS_EVERGREEN, hrefRota } from "./render/rotasEvergreen.js";
import { DESTINOS_EVERGREEN, hrefDestino } from "./render/destinosEvergreen.js";
import { ofertaEncerrada, ofertasAtivas } from "./offerDeparture.js";
import { aeroportoConhecido, mesmaCidade, origemValidaPara } from "./render/aeroportos.js";
import { buscarVoosAoVivo } from "./flights/buscarVoos.js";
import { escolhaDoDia, pacoteDoDia, chaveDoDia } from "./daily/dailyPick.js";
import { listRoutes } from "./store/priceHistory.js";
import { resolveDataDir, ensureDir, storageStatus } from "./store/dataDir.js";
import {
  subscribe as subscribeNewsletter,
  confirm as confirmNewsletter,
  confirmPendingRule,
  unsubscribe as unsubscribeNewsletter,
  clearPendingAlert,
} from "./newsletter/subscriberStore.js";
import { addAlertRule } from "./newsletter/alertRules.js";
import { enqueueEmailJob, markEmailJob } from "./newsletter/emailJobs.js";
import {
  envioDeEmailDisponivel,
  enviarConfirmacaoOptin,
  enviarConfirmacaoNovaRota,
} from "./newsletter/optinMail.js";
import { enviarEmail, suprimir } from "./newsletter/sender.js";
import { buildWelcomeEmail } from "./newsletter/emailTemplates.js";
import { validarConsulta } from "./flights/consulta.js";
import { viagemAindaVale, offersParaEscolha, linkAfiliado } from "./offers/elegibilidade.js";
import { catalogoDescoberta } from "./render/descoberta.js";
import { hasAmadeusCredentials } from "./partners/amadeus.js";
import { createInboundRateLimiter, clientIp } from "./inboundRateLimiter.js";
import { httpCacheStats } from "./httpCache.js";
import { estatisticasBuscaAoVivo } from "./flights/buscaAoVivoLimite.js";
import { registrarEvento } from "./analytics/events.js";
import {
  paginaDoPedido,
  parceiroDoUrl,
  registrarCliqueAfiliado,
  resumoSemanal,
  rotaDoClique,
  totalSemanaAtual,
} from "./analytics/affiliateClicks.js";
import { filtrarOfertasReais } from "./offers/emptyFeed.js";
import { avaliarSaudeOfertas, saudeOfertasAtual } from "./analytics/offerFreshness.js";
import { providerStatus } from "./flights/fareProviders.js";
import { isSafeRedirectUrl, isSafeInternalPath } from "./security/redirect.js";

export { isSafeRedirectUrl, isSafeInternalPath };

import { validarFiltros, montarCalendario } from "./render/calendario.js";
import { renderCalendarioPage } from "./render/calendarioHtml.js";

let inboundAtual = null;

function corsHeaders() {
  const origin = process.env.AONDE_CORS_ORIGIN;
  if (!origin || origin.trim() === "") return {};
  return {
    "Access-Control-Allow-Origin": origin.trim(),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

// Headers de seguranca aplicados a TODA resposta, inclusive 404 e 500.
// A CSP declara default-src e libera explicitamente so o que o site usa
// (fontes do Google, Maps, imagens https). 'unsafe-inline' segue necessario
// porque ha <script>/<style> embutidos — trocar por nonce e o proximo passo.
function securityHeaders() {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    // script-src/style-src explicitos: sem eles nao havia restricao NENHUMA
    // sobre execucao de script — mais fraco que declarar 'unsafe-inline'. Hoje
    // nao ha XSS conhecido (foi atacado com payload real e seguraram), mas isto
    // e defesa em profundidade: se um escape falhar amanha, a CSP limita o
    // estrago. 'unsafe-inline' e necessario porque o site serve <script> e
    // <style> embutidos; o passo seguinte e trocar por nonce por resposta.
    "Content-Security-Policy": [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://maps.googleapis.com https://maps.gstatic.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: https:",
      "connect-src 'self' https://maps.googleapis.com",
      "frame-src 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
      "form-action 'self'",
    ].join("; "),
  };
}

// Requisicao de curadoria interna autenticada por token (AONDE_ADMIN_TOKEN).
function isAdminRequest(req) {
  const token = process.env.AONDE_ADMIN_TOKEN;
  return !!token && req.headers["x-admin-token"] === token;
}

// Troca o <style> inline pelo <link> do CSS cacheavel. O renderer emite inline
// (as amostras em disco dependem disso); quem serve o arquivo e este servidor,
// entao a troca acontece aqui, na saida — sem estado global no renderer.
function externalizeStyles(html) {
  return html.replace(STYLE_TAG_RE, `<link rel="stylesheet" href="${styleAssetPath()}">`);
}

function externalizeSharedScript(html) {
  const shared = sharedEnhancementScript();
  const assetTag = `<script defer src="${scriptAssetPath()}"></script>`;
  const separators = [";\n", ";\r\n", ";", "\n", "\r\n"];
  return html.replace(/<script>([\s\S]*?)<\/script>/g, (full, body) => {
    if (body === shared) return assetTag;
    for (const sep of separators) {
      const tail = sep + shared;
      if (!body.endsWith(tail)) continue;
      const inline = body.slice(0, -tail.length).trim();
      return `${inline ? `<script>${inline}</script>` : ""}${assetTag}`;
    }
    return full;
  });
}

function externalizeAssets(html) {
  return externalizeSharedScript(externalizeStyles(html));
}

/**
 * Verdadeiro quando quem pediu foi um NAVEGADOR navegando (aceita text/html),
 * e o caminho nao e de API. Serve para decidir entre pagina e JSON nos erros.
 */
function querHtml(req, pathname) {
  if (typeof pathname === "string" && pathname.startsWith("/api/")) return false;
  const aceita = String((req && req.headers && req.headers.accept) || "");
  return aceita.includes("text/html");
}

// Brotli no nivel padrao (11) leva dezenas de ms por pagina de ~70 KB e roda a
// cada requisicao, empurrando o TTFB. 5 mantem quase toda a economia de bytes.
// Conteudo imutavel (CSS com hash) usa 11, mas comprime so uma vez.
const BROTLI_NIVEL_DINAMICO = 5;
const BROTLI_NIVEL_MAXIMO = 11;

// Uma unica escolha para os bytes comprimidos e a chave do cache de CSS.
// Identity implicito e fallback; quando explicito, participa da preferencia.
function negociarEncoding(aceita) {
  const qualities = new Map();
  for (const item of String(aceita || "").split(",")) {
    const [name, ...params] = item.trim().toLowerCase().split(";");
    if (!name) continue;
    let quality = 1;
    for (const param of params) {
      const match = param.trim().match(/^q\s*=\s*(.*)$/);
      if (match) quality = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(match[1]) ? Number(match[1]) : 0;
    }
    qualities.set(name, quality);
  }
  let selected = null;
  let best = 0;
  for (const encoding of ["br", "gzip", "identity"]) {
    const quality = qualities.get(encoding) ?? (encoding === "identity" ? 0 : qualities.get("*") ?? 0);
    if (quality > best) {
      selected = encoding === "identity" ? null : encoding;
      best = quality;
    }
  }
  return selected;
}

/**
 * Compressao de resposta. HTML e CSS deste site sao texto puro e comprimem
 * MUITO bem; sem isto cada visita em 4G baixa varias vezes mais bytes do que
 * precisa. Escolhe brotli quando o navegador aceita (melhor taxa), senao gzip,
 * senao manda cru.
 *
 * Sincrono de proposito: as respostas aqui sao pequenas (dezenas de KB) e o
 * caminho assincrono complicaria o Content-Length, que varios testes conferem.
 */
function comprimir(encoding, corpo, nivelBrotli = BROTLI_NIVEL_DINAMICO) {
  const buf = Buffer.isBuffer(corpo) ? corpo : Buffer.from(corpo, "utf-8");
  // Abaixo de ~1 KB o cabecalho de compressao custa mais do que economiza.
  if (buf.length < 1024) return { buf, encoding: null };
  try {
    if (encoding === "br") {
      const params = { [zlibConstants.BROTLI_PARAM_QUALITY]: nivelBrotli };
      return { buf: brotliCompressSync(buf, { params }), encoding: "br" };
    }
    if (encoding === "gzip") return { buf: gzipSync(buf), encoding: "gzip" };
  } catch {
    // Falha de compressao nunca pode derrubar a resposta: manda cru.
  }
  return { buf, encoding: null };
}

// /saida/:id sem marker devolve a pagina da oferta sem botao de reserva: e uma
// copia de /ofertas/:id sob outra URL e nao deve ser indexada. O cabecalho
// acompanha o <meta robots> para crawlers que so olham a resposta HTTP.
const NOINDEX_HEADERS = { "X-Robots-Tag": "noindex, nofollow" };

function sendHtml(res, status, rawHtml, extraHeaders) {
  const html = externalizeAssets(rawHtml);
  const { buf, encoding } = comprimir(negociarEncoding(res.aceitaEncoding), html);
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": buf.length,
    ...(encoding ? { "Content-Encoding": encoding } : {}),
    Vary: "Accept-Encoding",
    ...securityHeaders(),
    ...corsHeaders(),
    ...(extraHeaders || {}),
  });
  res.end(buf);
}

function sendText(res, status, text, contentType) {
  const { buf, encoding } = comprimir(negociarEncoding(res.aceitaEncoding), text);
  res.writeHead(status, {
    "Content-Type": contentType || "text/plain; charset=utf-8",
    "Content-Length": buf.length,
    ...(encoding ? { "Content-Encoding": encoding } : {}),
    Vary: "Accept-Encoding",
    ...securityHeaders(),
    ...corsHeaders(),
  });
  res.end(buf);
}

function sendJson(res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...securityHeaders(),
    ...corsHeaders(),
    ...(extraHeaders || {}),
  });
  res.end(body);
}

/**
 * Le o corpo da requisicao e faz parse como JSON. Resolve para { ok, body } ou
 * { ok: false, error } (JSON invalido / corpo grande demais). Limite defensivo
 * de 64 KB — os payloads desta API sao pequenos.
 */
function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let aborted = false;
    req.on("data", (chunk) => {
      if (aborted) return;
      size += chunk.length;
      if (size > 64 * 1024) {
        aborted = true;
        resolve({ ok: false, error: "Corpo da requisição grande demais." });
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString("utf-8").trim();
      if (raw === "") return resolve({ ok: true, body: {} });

      // Um <form method="post"> sem JavaScript manda
      // application/x-www-form-urlencoded, nao JSON. Antes so aceitavamos JSON,
      // entao quem estava sem JS (ou com ele quebrado) recebia
      // 400 {"error":...} cru na tela, sem HTML e sem caminho de volta — nos
      // tres formularios do site: newsletter, alerta de preco e descadastro.
      const tipo = String((req.headers && req.headers["content-type"]) || "");
      if (tipo.includes("application/x-www-form-urlencoded")) {
        const body = {};
        for (const [k, v] of new URLSearchParams(raw)) body[k] = v;
        return resolve({ ok: true, body, form: true });
      }

      try {
        resolve({ ok: true, body: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, error: "Corpo da requisição não é um JSON válido." });
      }
    });
    req.on("error", () => resolve({ ok: false, error: "Falha ao ler o corpo da requisição." }));
  });
}

/** Registra um clique em data/clicks.jsonl (legado: id + timestamp, sem UA). */
function recordClick(id) {
  const dir = resolveDataDir();
  ensureDir(dir);
  const line =
    JSON.stringify({
      id,
      timestamp: new Date().toISOString(),
    }) + "\n";
  appendFileSync(path.join(dir, "clicks.jsonl"), line, "utf-8");
}

// Robos e pre-carregamentos nao sao cliques de pessoas. Desde que o menu/rodape
// de TODA pagina aponta para /saida/hotel, um crawler que ignore rel=nofollow
// inflaria a metrica norte em uma "saida" por pagina visitada. O User-Agent e
// so consultado aqui, nunca gravado.
const BOT_UA_RE =
  /bot\b|bot\/|crawl|spider|slurp|facebookexternalhit|embedly|preview|lighthouse|headlesschrome|googleother|google-inspectiontool|google-extended|mediapartners-google|adsbot|apis-google|feedfetcher/i;
export function pedidoAutomatico(req) {
  const h = (req && req.headers) || {};
  // Todos os cabecalhos de proposito juntos: "Sec-Purpose: preview" nao pode
  // mascarar um "Purpose: prefetch" no mesmo pedido.
  const proposito = [h["sec-purpose"], h.purpose, h["x-purpose"], h["x-moz"]]
    .flat()
    .filter((v) => typeof v === "string")
    .join(" ")
    .toLowerCase();
  if (/prefetch|prerender|preview/.test(proposito)) return true;
  const ua = typeof h["user-agent"] === "string" ? h["user-agent"] : "";
  return BOT_UA_RE.test(ua);
}

/**
 * Clique de afiliado: legado (clicks.jsonl) + metrica norte (affiliate_clicks.jsonl)
 * com parceiro / rota / pagina. Sem IP nem User-Agent.
 */
function recordAffiliateClick({ id, partnerUrl, origem, destino, kind, req, url }) {
  if (pedidoAutomatico(req)) return;
  const alvo = id || "";
  // Falha de disco (EACCES, ENOSPC, ...) nunca pode quebrar a saida da pessoa:
  // o log e acessorio, a interstitial e o produto.
  try {
    recordClick(alvo);
  } catch (err) {
    console.warn("[aonde] clicks.jsonl indisponivel:", err && err.message);
  }
  try {
    const partner = parceiroDoUrl(partnerUrl);
    const route = rotaDoClique({ alvo, origem, destino });
    const page = paginaDoPedido(req, url);
    registrarCliqueAfiliado({ partner, route, page, alvo, kind: kind || "busca" });
  } catch (err) {
    console.warn("[aonde] clique afiliado:", err && err.message);
  }
}

/**
 * Registra uma saida (clique de afiliado + evento "saida" do funil). Robos,
 * prefetch e HEAD nao registram nada. Nunca lanca.
 */
function registrarSaida(req, clique) {
  if (req.method === "HEAD" || pedidoAutomatico(req)) return;
  recordAffiliateClick({ ...clique, req });
  try {
    registrarEvento({ tipo: "saida", local: "saida", alvo: clique.id || "" });
  } catch (err) {
    console.warn("[aonde] saída sem evento:", err && err.message);
  }
}

function handleHealth(res) {
  const config = validateConfig();
  const storage = storageStatus();
  if (!storage.ready) {
    sendJson(res, 503, {
      ok: false,
      config,
      storedRoutes: 0,
      storedOffers: 0,
      storage,
    });
    return;
  }
  let storedRoutes = 0;
  let storedOffers = 0;
  try {
    storedRoutes = listRoutes().length;
    storedOffers = countOffers();
  } catch (err) {
    console.error("[aonde-affiliates] health: dados persistidos ilegíveis:", err && err.message);
    sendJson(res, 503, {
      ok: false,
      config,
      storedRoutes,
      storedOffers,
      storage: { ...storage, ready: false },
    });
    return;
  }
  // Mesma regra de /ofertas (offerFreshness → ofertasDoFeed): store inteiro
  // (rascunho bloqueia o editorial de mesmo id) e, havendo publicadas reais,
  // so elas. feed.* e status saem da MESMA conta, entao nunca discordam.
  let saude = null;
  const agora = new Date();
  try {
    saude = avaliarSaudeOfertas({ storeOffers: listOffers(), editoriais: CONTENT_OFFERS, hoje: chaveDoDia(agora), agora });
  } catch (err) {
    console.error("[aonde-affiliates] health: falha ao avaliar saude das ofertas:", err && err.message);
  }
  const feed = saude
    ? {
        empty: saude.ativas === 0,
        activeCount: saude.ativas,
        expiredCount: saude.expiradas,
        reason: saude.ativas > 0 ? null : saude.expiradas > 0 ? "janela-encerrada" : "sem-publicadas",
      }
    : { empty: true, activeCount: 0, expiredCount: 0, reason: "sem-publicadas" };
  if (!saude) saude = { status: "empty", diasAteEsvaziar: 0 };
  const providers = providerStatus();
  sendJson(res, 200, {
    ok: true,
    config,
    storedRoutes,
    storedOffers,
    storage,
    affiliateClicksThisWeek: totalSemanaAtual(),
    farePipeline: {
      monitorReady: providers.travelpayouts.canSearch,
      liveSearchReady: providers.amadeus.canSearch,
      affiliateLinksReady: providers.travelpayouts.canAffiliateLinks,
      travelpayouts: providers.travelpayouts,
      amadeus: providers.amadeus,
    },
    feed: {
      empty: feed.empty,
      activeCount: feed.activeCount,
      expiredCount: feed.expiredCount,
      reason: feed.reason,
      status: saude.status,
      diasAteEsvaziar: saude.diasAteEsvaziar,
    },
    memoria: {
      cache: httpCacheStats(),
      inbound: inboundAtual ? inboundAtual.stats() : { baldes: 0, expurgos: 0, expirados: 0 },
      busca: estatisticasBuscaAoVivo(),
    },
  });
}

function handleListOffers(req, res, url) {
  // Publico: SO ofertas publicadas (rascunhos nao revisados nunca vazam) e no
  // ar (ida nao passou, tarifa nao venceu).
  // Curadoria interna (admin token) pode listar todas / filtrar por status.
  if (isAdminRequest(req)) {
    const status = url.searchParams.get("status") || undefined;
    const offers = listOffers({ status });
    sendJson(res, 200, { ok: true, count: offers.length, offers });
    return;
  }
  const offers = ofertasAtivas(listOffers({ status: "publicada" }), new Date());
  sendJson(res, 200, { ok: true, count: offers.length, offers });
}

function handleGetOffer(req, res, id) {
  const offer = getOffer(id);
  // 404 para inexistente, rascunho (nao revela a existencia) e encerrada. O
  // admin ve todas.
  const noAr = offer && offer.status === "publicada" && !ofertaEncerrada(offer, new Date());
  if (!offer || (!noAr && !isAdminRequest(req))) {
    sendJson(res, 404, { error: `Oferta não encontrada: ${id}` });
    return;
  }
  sendJson(res, 200, { ok: true, offer });
}

const ERRO_MESMA_CIDADE = "Origem e destino precisam ser aeroportos (IATA) de cidades diferentes.";

/**
 * `?origem=` traz outro codigo da cidade do destino (GRU numa oferta REC->SAO)?
 * O proprio codigo do destino fica de fora: como a origem desconhecida, ele e
 * ignorado e vale a origem da oferta.
 */
function pedeOrigemNaCidadeDoDestino(url, offer) {
  const origem = (url.searchParams.get("origem") || "").trim().toUpperCase();
  return origem !== String(offer.destino || "").trim().toUpperCase() && mesmaCidade(origem, offer.destino);
}

function handleClick(req, res, id, url) {
  const offer = getOffer(id);
  // Rascunho e retirada respondem o mesmo 404 de id desconhecido: sem corpo
  // da oferta, sem affiliate_url e sem linha em clicks.jsonl.
  if (!offer || (offer.status !== "publicada" && !isAdminRequest(req))) {
    sendJson(res, 404, { error: `Oferta não encontrada: ${id}` });
    return;
  }
  // Encerrada (ida passada ou tarifa vencida): sem link do parceiro e sem linha
  // em clicks.jsonl, tambem para o admin.
  if (ofertaEncerrada(offer, new Date())) {
    sendJson(res, 410, { ok: false, error: `Oferta encerrada: ${id}` });
    return;
  }
  // Rota dentro da mesma cidade nao existe: recusa antes de contar o clique.
  if (pedeOrigemNaCidadeDoDestino(url, offer) || mesmaCidade(offer.origem, offer.destino)) {
    sendJson(res, 400, { error: ERRO_MESMA_CIDADE });
    return;
  }
  const affiliateUrl = linkAfiliado(offer);
  if (!affiliateUrl) {
    sendJson(res, 409, {
      error: `Oferta "${id}" não possui affiliate_url — não há para onde redirecionar.`,
    });
    return;
  }
  // So http:/https: sao aceitos como destino (defesa contra esquemas como
  // "javascript:" num affiliate_url mal formado/adulterado).
  if (!isSafeRedirectUrl(affiliateUrl)) {
    sendJson(res, 409, {
      error: `Oferta "${id}" possui affiliate_url com esquema não permitido (só http/https).`,
    });
    return;
  }
  recordAffiliateClick({
    id,
    partnerUrl: affiliateUrl,
    origem: offer.origem,
    destino: offer.destino,
    kind: "oferta",
    req,
    url,
  });
  // O front decide redirecionar (contrato do handoff do produto): devolvemos a
  // URL de destino com status 200, sem emitir um 302 aqui.
  sendJson(res, 200, { redirect: affiliateUrl });
}

// Grava o trabalho ANTES da resposta HTTP. O envio em si continua sem await
// (o provedor pode repetir falha temporária), mas a falha fica no job.
function agendarEmailConfirmacao({ tipo, subscriber, token }) {
  const job = enqueueEmailJob({
    tipo,
    para: subscriber.email,
    payload: { subscriberId: subscriber.id, tipo },
  });
  const envio =
    tipo === "nova-rota"
      ? enviarConfirmacaoNovaRota({ subscriber, token, baseUrl: siteBaseUrl() })
      : enviarConfirmacaoOptin({ subscriber, token, baseUrl: siteBaseUrl() });
  envio
    .then((resultado) => {
      if (resultado && resultado.ok) {
        markEmailJob(job.id, "enviado");
        return;
      }
      const motivo = (resultado && (resultado.motivo || resultado.estado)) || "falha";
      console.error(`[aonde-affiliates] Falha ao enviar e-mail de ${tipo}:`, motivo);
      markEmailJob(job.id, "falha", motivo);
    })
    .catch((err) => {
      const motivo = (err && err.message) || String(err);
      console.error(`[aonde-affiliates] Falha ao enviar e-mail de ${tipo}:`, motivo);
      markEmailJob(job.id, "falha", motivo);
    });
  return job;
}

async function handleNewsletterSubscribe(req, res) {
  const parsed = await readJsonBody(req);
  // Submit de <form> nativo (sem JS) merece HTML, nao JSON cru na tela. O JS
  // da pagina manda JSON e continua recebendo JSON, como antes.
  const veioDeForm = parsed.form === true;
  if (!parsed.ok) {
    if (veioDeForm) sendHtml(res, 400, renderNewsletterStatusPage({ ok: false, error: parsed.error, retry: true }));
    else sendJson(res, 400, { error: parsed.error });
    return;
  }
  const body = parsed.body || {};
  const { email, whatsapp, origem, destino } = body;
  // Formulario de /alertas manda preco em reais (UX); a API interna usa centavos.
  let precoAlvoCentavos = body.precoAlvoCentavos;
  if (
    (precoAlvoCentavos === undefined || precoAlvoCentavos === null || precoAlvoCentavos === "") &&
    body.precoAlvoReais !== undefined &&
    body.precoAlvoReais !== null &&
    String(body.precoAlvoReais).trim() !== ""
  ) {
    const reais = Number(String(body.precoAlvoReais).replace(",", "."));
    if (Number.isFinite(reais) && reais > 0) {
      precoAlvoCentavos = Math.round(reais * 100);
    } else {
      precoAlvoCentavos = body.precoAlvoReais; // deixa o store rejeitar com mensagem clara
    }
  }
  const newsletterContext = {
    email: typeof email === "string" ? email : "",
    origem: typeof origem === "string" ? origem : "GRU",
    destino: typeof destino === "string" ? destino : "",
    precoAlvoCentavos,
  };
  const result = subscribeNewsletter({ email, whatsapp, origem, destino, precoAlvoCentavos });
  if (!result.ok) {
    if (veioDeForm) {
      sendHtml(
        res,
        400,
        renderNewsletterStatusPage({ ok: false, error: result.error, retry: true, ...newsletterContext })
      );
    } else {
      sendJson(res, 400, { error: result.error, ...(result.field ? { field: result.field } : {}) });
    }
    return;
  }

  // DEV: quando AONDE_DEV_LOG_OPTIN=1 logamos a URL de confirmacao no console
  // do servidor, para teste manual sem provedor de e-mail.
  // NUNCA habilite isso em producao — o token no log da acesso a confirmacao.
  if (result.status === "pending_optin" && process.env.AONDE_DEV_LOG_OPTIN === "1") {
    console.log(
      `[aonde-affiliates][DEV] Opt-in de ${result.subscriber.email}: /api/newsletter/confirm?token=${result.token}`
    );
  }

  // O link de confirmacao so existe por e-mail. Sem provedor configurado
  // (AONDE_EMAIL_PROVIDER, ver src/newsletter/sender.js) NADA sai — e a pessoa
  // merece saber, em vez de esperar um e-mail que nao vem. `entrega` e uma
  // propriedade do servidor, igual para todo visitante: nao revela quem ja
  // esta inscrito.
  const entregaDisponivel = envioDeEmailDisponivel();
  if (
    entregaDisponivel &&
    (result.status === "pending_optin" || result.status === "pending_rule") &&
    result.token
  ) {
    try {
      agendarEmailConfirmacao({
        tipo: result.status === "pending_rule" ? "nova-rota" : "optin",
        subscriber: result.subscriber,
        token: result.token,
      });
    } catch (err) {
      console.error(
        "[aonde-affiliates] Não foi possível gravar o e-mail de confirmação:",
        err && err.message
      );
      const aviso = "Não conseguimos registrar o envio do e-mail agora. Tente de novo em instantes.";
      if (veioDeForm) sendHtml(res, 503, renderNewsletterStatusPage({ ok: false, error: aviso, retry: true, ...newsletterContext }));
      else sendJson(res, 503, { error: aviso });
      return;
    }
  }
  const entrega = entregaDisponivel ? "email" : "indisponivel";

  // Resposta HTTP GENERICA de proposito: nao distinguimos "pending_optin" de
  // "already_confirmed" para quem consome a API. Devolver o status real
  // permitiria enumerar e-mails ja cadastrados (bastaria tentar assinar um
  // e-mail e observar a resposta). O comportamento interno CONTINUA
  // diferenciado (nao reenviamos opt-in para quem ja confirmou — ver
  // subscriberStore.subscribe()); so a resposta publica foi uniformizada. O
  // token JAMAIS aparece na resposta publica.
  if (veioDeForm) {
    sendHtml(
      res,
      200,
      renderNewsletterStatusPage({
        ok: true,
        pendente: true,
        entrega,
        email: result.subscriber.email,
        origem: newsletterContext.origem,
        destino: newsletterContext.destino,
        precoAlvoCentavos: newsletterContext.precoAlvoCentavos,
      })
    );
    return;
  }
  sendJson(res, 200, { status: "ok", entrega });
}

// Depois do double opt-in, transforma um `pending_alert` em AlertRule real.
// Resiliente: NUNCA falha a confirmacao do e-mail por causa disso.
function activatePendingAlert(subscriber) {
  const pa = subscriber && subscriber.pending_alert;
  if (!pa) return;
  try {
    addAlertRule({
      subscriberId: subscriber.id,
      origem: subscriber.origem_preferida,
      destino: pa.destino || undefined,
      precoAlvoCentavos: pa.preco_alvo_centavos || undefined,
      canais: subscriber.channels,
    });
    clearPendingAlert(subscriber.id);
  } catch {
    /* nunca derruba a confirmacao */
  }
}

function handleConfirmRota(req, res, url) {
  const token = url.searchParams.get("token");
  const result = confirmPendingRule(token);
  const wantsHtml = (req.headers.accept || "").includes("text/html");
  if (!result.ok) {
    if (wantsHtml) {
      sendHtml(res, 400, renderNewsletterStatusPage({ ok: false, error: result.error }));
      return;
    }
    sendJson(res, 400, { ok: false, error: result.error });
    return;
  }
  const pending = result.pending || {};
  const regra = addAlertRule({
    subscriberId: result.subscriber.id,
    origem: pending.origem,
    destino: pending.destino || undefined,
    precoAlvoCentavos: pending.preco_alvo_centavos || undefined,
    canais: result.subscriber.channels,
  });
  if (!regra.ok) {
    if (wantsHtml) {
      sendHtml(res, 400, renderNewsletterStatusPage({ ok: false, error: regra.error }));
      return;
    }
    sendJson(res, 400, { ok: false, error: regra.error });
    return;
  }
  if (wantsHtml) {
    sendHtml(res, 200, renderNewsletterStatusPage({ ok: true }));
    return;
  }
  sendJson(res, 200, { ok: true, message: "Rota confirmada. O alerta passa a valer para essa inscrição." });
}

function agendarEmailBoasVindas(subscriber) {
  if (!envioDeEmailDisponivel() || !subscriber || !subscriber.email) return;
  const base = String(getConfig().siteUrl || "").replace(/\/+$/, "");
  const pending = subscriber.pending_alert || {};
  try {
    const { assunto, textoPlano, html } = buildWelcomeEmail({
      email: subscriber.email,
      origem: subscriber.origem_preferida,
      destino: pending.destino || null,
      precoAlvoCentavos: pending.preco_alvo_centavos || null,
      unsubscribeUrl: `${base}/api/newsletter/unsubscribe?email=${encodeURIComponent(subscriber.email)}`,
    });
    // Fire-and-forget: a pagina de confirmacao nao espera a rede.
    Promise.resolve(enviarEmail({ para: subscriber.email, assunto, textoPlano, html })).catch((err) => {
      console.error(
        "[aonde-affiliates] Falha ao enviar e-mail de boas-vindas:",
        err && err.message
      );
    });
  } catch (err) {
    console.error(
      "[aonde-affiliates] Não foi possível montar o e-mail de boas-vindas:",
      err && err.message
    );
  }
}

function handleNewsletterConfirm(req, res, url) {
  const token = url.searchParams.get("token");
  const result = confirmNewsletter(token);
  if (result.ok) {
    // Boas-vindas ANTES de limpar pending_alert (o template usa destino/preço).
    agendarEmailBoasVindas(result.subscriber);
    activatePendingAlert(result.subscriber);
  }
  // Este link e aberto no navegador (vindo do e-mail): quando o cliente aceita
  // HTML, devolvemos uma pagina de verdade; senao, mantemos o contrato JSON.
  const wantsHtml = (req.headers.accept || "").includes("text/html");
  if (!result.ok) {
    if (wantsHtml) {
      sendHtml(res, 400, renderNewsletterStatusPage({ ok: false, error: result.error }));
      return;
    }
    sendJson(res, 400, { ok: false, error: result.error });
    return;
  }
  if (wantsHtml) {
    sendHtml(res, 200, renderNewsletterStatusPage({ ok: true }));
    return;
  }
  sendJson(res, 200, { ok: true, message: "Inscrição confirmada! Você receberá nossos alertas de preço." });
}

async function handleNewsletterUnsubscribe(req, res) {
  const parsed = await readJsonBody(req);
  const veioDeForm =
    parsed.form === true ||
    String((req.headers && req.headers["content-type"]) || "").includes("application/x-www-form-urlencoded");
  if (!parsed.ok) {
    if (veioDeForm) sendHtml(res, 400, renderNewsletterStatusPage({ ok: false, error: parsed.error }));
    else sendJson(res, 400, { error: parsed.error });
    return;
  }
  const { email } = parsed.body || {};
  const result = unsubscribeNewsletter(email);
  if (!result.ok) {
    // Unico caso de 400: input invalido (e-mail malformado).
    if (veioDeForm) sendHtml(res, 400, renderNewsletterStatusPage({ ok: false, error: result.error }));
    else sendJson(res, 400, { error: result.error });
    return;
  }
  // Lista de supressao: garante que o worker nao tente reenviar mesmo se
  // sobrar linha na fila. Idempotente; e-mail invalido ja foi rejeitado acima.
  try {
    if (typeof email === "string" && email.trim()) suprimir(email, "descadastro");
  } catch {
    /* nunca derruba o descadastro */
  }
  // Idempotente e sem vazar existencia: sempre a mesma resposta.
  if (veioDeForm) {
    sendHtml(res, 200, renderNewsletterStatusPage({ ok: true, descadastrado: true }));
    return;
  }
  sendJson(res, 200, { ok: true, message: "Se o e-mail estava inscrito, foi descadastrado." });
}

async function handleCreateAlert(req, res) {
  // Pedidos publicos exigem o link enviado ao dono do e-mail, inclusive
  // quando a inscricao ja esta confirmada. A resposta permanece generica.
  return handleNewsletterSubscribe(req, res);
}

// ---- Paginas HTML (front-end portado do prototipo) ----
//
// Alimentadas por dados AO VIVO do offersStore quando ha ofertas publicadas;
// senao, caem para a curadoria editorial de aondeContent (as paginas sempre
// renderizam, mesmo com o store vazio).

/** Ofertas publicadas do store; [] quando vazio (o renderer usa o fallback). */
function publishedLiveOffers() {
  return listOffers({ status: "publicada" });
}

function editoriaisPublicas() {
  const ids = new Set(offersParaEscolha(listOffers(), CONTENT_OFFERS).map((o) => o.id));
  return CONTENT_OFFERS.filter((o) => ids.has(o.id));
}

/** A home so manda para /hoje quando a pagina tem o que mostrar. */
function temEscolhaDoDia() {
  try {
    return escolhaDoDia(new Date(), { offers: offersParaEscolha(listOffers(), CONTENT_OFFERS) }).length > 0;
  } catch {
    return false;
  }
}

function handleHome(res, url) {
  const agora = new Date();
  const busca = {};
  if (url) {
    for (const chave of ["origem", "destino", "ida", "volta", "adultos", "criancas", "bebes"]) {
      const valor = url.searchParams.get(chave);
      if (valor !== null && valor !== "") busca[chave] = valor;
    }
  }
  sendHtml(
    res,
    200,
    renderHomePage({
      offers: publishedLiveOffers(),
      editoriais: editoriaisPublicas(),
      busca,
      buscaAoVivo: hasAmadeusCredentials(),
      hoje: chaveDoDia(agora),
      agora,
      temEscolhaDoDia: temEscolhaDoDia(),
    })
  );
}

function handleOffersHtml(res, url) {
  const origem = url.searchParams.get("origem") || undefined;
  const q = url.searchParams.get("q") || "";
  const tipo = url.searchParams.get("tipo") || "";
  const agora = new Date();
  const hoje = chaveDoDia(agora);
  // Rede de seguranca: nunca envia ao renderer ofertas sem rota/preco reais.
  const live = filtrarOfertasReais(publishedLiveOffers());
  sendHtml(res, 200, renderOffersPage(live, { origem, q, tipo, hoje, agora, editoriais: editoriaisPublicas() }));
}

// Ofertas semelhantes: mesmo `tipo`, exceto a propria, no maximo 3.
function relatedOffers(pool, current) {
  const dia = chaveDoDia(new Date());
  return pool
    .filter((o) => o && o.id !== current.id && o.tipo === current.tipo && viagemAindaVale(o, dia))
    .slice(0, 3);
}

// Store com status diferente de publicada bloqueia o id, inclusive o texto
// editorial de mesmo id. Admin (x-admin-token) pode pré-visualizar.
function ofertaPublica(req, id) {
  const live = getOffer(id);
  if (!live) return { live: null, bloqueada: false };
  if (live.status === "publicada" || isAdminRequest(req)) return { live, bloqueada: false };
  return { live: null, bloqueada: true };
}

function handleOfferHtml(req, res, id) {
  const apiKey = getConfig().googleMaps.apiKey;
  const agora = new Date();
  const hoje = chaveDoDia(agora);
  const { live, bloqueada } = ofertaPublica(req, id);
  if (bloqueada) {
    sendHtml(res, 404, renderOffersPage(publishedLiveOffers(), { naoEncontrada: id, hoje, agora, editoriais: editoriaisPublicas() }));
    return;
  }
  if (live) {
    const encerrada = ofertaEncerrada(live, agora);
    const related = relatedOffers(ofertasAtivas(offersParaEscolha(listOffers(), CONTENT_OFFERS), agora), live);
    sendHtml(
      res,
      200,
      renderOfferPage(live, { related, apiKey, noindex: encerrada, hoje, agora }),
      encerrada ? NOINDEX_HEADERS : undefined
    );
    return;
  }
  const editorial = CONTENT_OFFERS.find((o) => o.id === id);
  if (editorial) {
    const encerrada = ofertaEncerrada(editorial, agora);
    const related = relatedOffers(ofertasAtivas(offersParaEscolha(listOffers(), CONTENT_OFFERS), agora), editorial);
    sendHtml(
      res,
      200,
      renderOfferPage(editorial, { related, apiKey, noindex: encerrada, hoje, agora }),
      encerrada ? NOINDEX_HEADERS : undefined
    );
    return;
  }
  // Nao encontrada: devolve o feed de ofertas com 404 (pagina util, nao um JSON seco).
  sendHtml(res, 404, renderOffersPage(publishedLiveOffers(), { naoEncontrada: id, hoje, agora, editoriais: editoriaisPublicas() }));
}

function handleGuideHtml(res, id) {
  const agora = new Date();
  if (GUIDES[id]) {
    sendHtml(
      res,
      200,
      renderGuidePage(id, {
        apiKey: getConfig().googleMaps.apiKey,
        hoje: agora,
        offers: offersParaEscolha(listOffers(), CONTENT_OFFERS),
      })
    );
    return;
  }
  sendHtml(
    res,
    404,
    renderHomePage({ offers: publishedLiveOffers(), editoriais: editoriaisPublicas(), hoje: chaveDoDia(agora), agora })
  );
}

// Escolha do dia. `?dia=AAAA-MM-DD` serve para teste e preview; qualquer outra
// coisa vira um aviso na propria pagina em vez de ser ignorada em silencio. Se
// montar o pacote falhar, a pessoa ainda recebe uma pagina util (com saidas),
// nao a tela de erro generica.
function handleTodayHtml(res, diaParam) {
  const pedido = diaParam === null || diaParam === undefined ? "" : String(diaParam).trim();
  let data = new Date();
  let aviso = null;
  if (pedido) {
    if (chaveDoDia(pedido) === pedido && /^\d{4}-\d{2}-\d{2}$/.test(pedido)) {
      data = pedido;
      aviso = { tipo: "previa", dia: pedido };
    } else {
      aviso = { tipo: "data-invalida", valor: pedido.slice(0, 40) };
    }
  }
  let pacote;
  try {
    pacote = pacoteDoDia(data, { offers: offersParaEscolha(listOffers(), CONTENT_OFFERS) });
  } catch (err) {
    console.error("[aonde-affiliates] /hoje: falha ao montar a escolha do dia:", err && err.message);
    sendHtml(res, 500, renderTodayPage(null, { erro: true }));
    return;
  }
  // Mesma vitrine de /ofertas, no dia mostrado: o fallback evergreen nao pode
  // dizer que nao ha tarifa conferida no ar se /ofertas tem ofertas ativas.
  let ofertasAtivas = 0;
  try {
    const agora = new Date();
    ofertasAtivas = vitrineAtiva(filtrarOfertasReais(publishedLiveOffers()), {
      hoje: chaveDoDia(agora),
      agora,
      editoriais: editoriaisPublicas(),
    }).length;
  } catch (err) {
    console.error("[aonde-affiliates] /hoje: falha ao contar ofertas ativas:", err && err.message);
  }
  sendHtml(res, 200, renderTodayPage(pacote, { aviso, ofertasAtivas }));
}

function consultaExplorar(url, agora = new Date()) {
  return consultarExplorador(url.searchParams, {
    hoje: agora,
    offers: offersParaEscolha(listOffers(), CONTENT_OFFERS),
  });
}

function handleExplorarApi(res, url) {
  const agora = new Date();
  const { filtros, total, resultados, comparacao, aviso, origens, validoAte } = consultaExplorar(url, agora);
  // O cache nunca passa do primeiro prazo de oferta nem da virada do dia.
  const segundos = Math.min(300, Math.floor((validoAte - agora.getTime()) / 1000));
  // Pedido de admin já chega com "private, no-store", e o cabeçalho passado ao
  // writeHead venceria o do setHeader.
  const cache = res.hasHeader("Cache-Control") ? {} : { "Cache-Control": segundos > 0 ? `public, max-age=${segundos}` : "no-store" };
  sendJson(res, 200, { ok: true, filtros, total, resultados, comparacao, aviso, origens }, cache);
}

function siteBaseUrl() {
  // Fonte unica: config.siteUrl (o renderer usa a mesma para canonical/og:url).
  return getConfig().siteUrl;
}

// O CSS nao muda enquanto o hash do nome nao mudar: comprime uma vez por
// codificacao e reaproveita os bytes em todas as requisicoes.
const cssComprimidoCache = new Map();
function cssComprimido(res, assetPath) {
  const encoding = negociarEncoding(res.aceitaEncoding);
  const chave = `${assetPath}|${encoding}`;
  let entrada = cssComprimidoCache.get(chave);
  if (!entrada) {
    if (cssComprimidoCache.size > 8) cssComprimidoCache.clear();
    entrada = comprimir(encoding, pageStylesCss(), BROTLI_NIVEL_MAXIMO);
    cssComprimidoCache.set(chave, entrada);
  }
  return entrada;
}

const jsComprimidoCache = new Map();
function jsComprimido(res, assetPath) {
  const encoding = negociarEncoding(res.aceitaEncoding);
  const chave = `${assetPath}|${encoding}`;
  let entrada = jsComprimidoCache.get(chave);
  if (!entrada) {
    if (jsComprimidoCache.size > 8) jsComprimidoCache.clear();
    entrada = comprimir(encoding, sharedEnhancementScript(), BROTLI_NIVEL_MAXIMO);
    jsComprimidoCache.set(chave, entrada);
  }
  return entrada;
}

// CSS servido como arquivo, com hash no nome. O hash muda quando o CSS muda,
// entao pode ser cacheado para sempre sem risco de versao velha.
function handleStyleAsset(res, pathname) {
  if (pathname !== styleAssetPath()) {
    // Hash antigo (deploy anterior): responde 404 para o navegador buscar o
    // nome novo em vez de servir CSS desatualizado como se fosse eterno.
    sendText(res, 404, "/* asset nao encontrado */", "text/css; charset=utf-8");
    return;
  }
  const { buf, encoding } = cssComprimido(res, pathname);
  res.writeHead(200, {
    "Content-Type": "text/css; charset=utf-8",
    "Content-Length": buf.length,
    ...(encoding ? { "Content-Encoding": encoding } : {}),
    Vary: "Accept-Encoding",
    "Cache-Control": "public, max-age=31536000, immutable",
    ...securityHeaders(),
    ...corsHeaders(),
  });
  res.end(buf);
}

function handleScriptAsset(res, pathname) {
  if (pathname !== scriptAssetPath()) {
    sendText(res, 404, "/* asset nao encontrado */", "application/javascript; charset=utf-8");
    return;
  }
  const { buf, encoding } = jsComprimido(res, pathname);
  res.writeHead(200, {
    "Content-Type": "application/javascript; charset=utf-8",
    "Content-Length": buf.length,
    ...(encoding ? { "Content-Encoding": encoding } : {}),
    Vary: "Accept-Encoding",
    "Cache-Control": "public, max-age=31536000, immutable",
    ...securityHeaders(),
    ...corsHeaders(),
  });
  res.end(buf);
}

// Serve OG images para social sharing de public/og/. Permite apenas arquivos
// .jpg/.jpeg/.png com nome seguro (alphanumerico, hifen, underscore). Cache
// longo porque sao assets de conteudo versionados por nome.
function handleOgImage(res, pathname) {
  const filename = path.basename(pathname);
  // Validacao: so aceita nomes seguros e extensoes de imagem conhecidas.
  if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png)$/i.test(filename)) {
    sendText(res, 400, "Nome de arquivo inválido", "text/plain; charset=utf-8");
    return;
  }
  const filePath = path.join(process.cwd(), "public", "og", filename);
  if (!existsSync(filePath)) {
    sendText(res, 404, "Imagem não encontrada", "text/plain; charset=utf-8");
    return;
  }
  try {
    const buffer = readFileSync(filePath);
    const ext = path.extname(filename).toLowerCase();
    const contentType = ext === ".png" ? "image/png" : "image/jpeg";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": buffer.length,
      "Cache-Control": "public, max-age=2592000", // 30 dias
      ...securityHeaders(),
      ...corsHeaders(),
    });
    res.end(buffer);
  } catch (err) {
    console.error(`[aonde-affiliates] Falha ao ler OG image ${filename}:`, err);
    sendText(res, 500, "Erro ao ler imagem", "text/plain; charset=utf-8");
  }
}

function handleRobots(res) {
  const body = `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /resultados\nDisallow: /saida/\nSitemap: ${siteBaseUrl()}/sitemap.xml\n`;
  sendText(res, 200, body);
}

function dataPublicacao(valor) {
  if (typeof valor !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(valor.trim());
  return m ? m[1] : null;
}

function handleSitemap(res) {
  const base = siteBaseUrl();
  const agora = new Date();
  const hoje = chaveDoDia(agora);
  const entradas = [
    { loc: "/" },
    { loc: "/hoje", lastmod: hoje },
    { loc: "/ofertas" },
    { loc: "/guias" },
    { loc: "/voos" },
    { loc: "/destinos" },
    { loc: "/mapa" },
    { loc: "/explorar" },
    { loc: "/ajuda" },
    { loc: "/cancelamentos" },
    { loc: "/privacidade" },
    { loc: "/termos" },
    { loc: "/alertas" },
  ];
  entradas.push({ loc: "/calendario" });
  for (const id of Object.keys(GUIDES)) entradas.push({ loc: `/guias/${encodeURIComponent(id)}` });
  for (const hub of catalogoDescoberta().hubs) entradas.push({ loc: `/regioes/${hub.slug}` });
  for (const rota of ROTAS_EVERGREEN) {
    const path = hrefRota(rota.origem, rota.destino);
    if (path) entradas.push({ loc: path });
  }
  for (const destino of DESTINOS_EVERGREEN) {
    const path = hrefDestino(destino.id);
    if (path) entradas.push({ loc: path });
  }
  let ofertas = CONTENT_OFFERS;
  try {
    ofertas = offersParaEscolha(listOffers(), CONTENT_OFFERS);
  } catch (err) {
    console.error("[aonde-affiliates] sitemap: store de ofertas ilegível:", err && err.message);
  }
  const vistos = new Set();
  for (const o of ofertas) {
    if (!o || !o.id || vistos.has(o.id) || !viagemAindaVale(o, hoje) || ofertaEncerrada(o, agora)) continue;
    vistos.add(o.id);
    const lastmod = dataPublicacao(o.publicadoEm) || dataPublicacao(o.updated_at) || dataPublicacao(o.fontePrecoEm);
    entradas.push({ loc: `/ofertas/${encodeURIComponent(o.id)}`, lastmod });
  }
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entradas
      .map((item) => {
        const lastmod = item.lastmod ? `<lastmod>${item.lastmod}</lastmod>` : "";
        return `  <url><loc>${base}${item.loc}</loc>${lastmod}</url>`;
      })
      .join("\n") +
    `\n</urlset>\n`;
  sendText(res, 200, xml, "application/xml; charset=utf-8");
}

/**
 * Descreve os passageiros em portugues ("2 adultos e 1 criança"). Bebe de colo
 * conta separado porque tem tarifa e regra propria — foi o que uma mae de
 * familia sentiu falta na auditoria: sem informar as criancas, ela nao confiava
 * que o preco final ia bater.
 */
function paxResumo({ adultos, criancas, bebes }) {
  const partes = [];
  const plural = (n, sing, plur) => `${n} ${n === 1 ? sing : plur}`;
  partes.push(plural(adultos, "adulto", "adultos"));
  if (criancas > 0) partes.push(plural(criancas, "criança", "crianças"));
  if (bebes > 0) partes.push(plural(bebes, "bebê de colo", "bebês de colo"));
  if (partes.length === 1) return partes[0];
  return partes.slice(0, -1).join(", ") + " e " + partes[partes.length - 1];
}

// Busca ao vivo (Amadeus Flight Offers Search, ver src/flights/buscarVoos.js)
// integrada aqui: renderResultsPage ja aceita opts.voos no formato de FLIGHTS
// (src/render/aondeContent.js), entao so precisamos alimentar voos REAIS
// quando existirem — o renderer nao muda. Passamos tambem opts.voosReais,
// para quem cuida do texto na tela (src/render/htmlRenderer.js — NAO e
// arquivo deste modulo) saber se pode trocar o aviso de "exemplo" por algo
// que diga que os voos sao reais. Contrato exposto (ver relatorio da tarefa):
//   opts.voos      -> array no MESMO formato de FLIGHTS (cia, numero, saida,
//                      chegada, duracao, paradas, direto, preco, parcela,
//                      melhor) quando a busca ao vivo deu certo; ausente
//                      (undefined) quando caiu no fallback de exemplo.
//   opts.voosReais -> true SOMENTE quando opts.voos veio da Amadeus de
//                      verdade; false (ou ausente) sempre que os voos
//                      exibidos forem os de amostra — NUNCA rotular exemplo
//                      como real.
async function handleResultsHtml(req, res, url) {
  const sendResults = (status, html) => sendHtml(res, status, html, NOINDEX_HEADERS);
  if (req.method === "HEAD") {
    // The live representation can vary: omit its length rather than run a search.
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      Vary: "Accept-Encoding",
      ...NOINDEX_HEADERS,
      ...securityHeaders(),
      ...corsHeaders(),
    });
    res.end();
    return;
  }
  const oQS = url.searchParams.get("origem");
  const dQS = url.searchParams.get("destino");
  const periodo = url.searchParams.get("periodo");
  const idaQS = url.searchParams.get("ida");
  const voltaQS = url.searchParams.get("volta");
  const adultosQS = url.searchParams.get("adultos");
  const criancasQS = url.searchParams.get("criancas");
  const bebesQS = url.searchParams.get("bebes");
  const algumCampo = [oQS, dQS, idaQS, voltaQS, adultosQS, criancasQS, bebesQS].some(
    (valor) => valor !== null && String(valor).trim() !== ""
  );
  const hoje = chaveDoDia(new Date());
  const buscaAoVivo = hasAmadeusCredentials();

  // Sem campos, a página de amostra não consulta parceiro.
  if (!algumCampo) {
    sendResults(200, renderResultsPage({ searched: false, buscaAoVivo, hoje }));
    return;
  }

  const pediuDatas = [idaQS, voltaQS].some((valor) => valor !== null && String(valor).trim() !== "");
  const validacao = validarConsulta(
    {
      origem: oQS || "",
      destino: dQS || "",
      ida: idaQS || "",
      volta: voltaQS || "",
      adultos: adultosQS,
      criancas: criancasQS,
      bebes: bebesQS,
    },
    { hoje, exigirDatas: pediuDatas }
  );
  if (!validacao.ok) {
    sendResults(
      200,
      renderResultsPage({
        searched: true,
        semLista: true,
        erros: validacao.erros,
        consulta: validacao.informada,
        buscaAoVivo,
        hoje,
      })
    );
    return;
  }

  const consulta = validacao.consulta;
  const pax = { adultos: consulta.adultos, criancas: consulta.criancas, bebes: consulta.bebes };
  const temPax = ["adultos", "criancas", "bebes"].some((k) => url.searchParams.get(k) !== null);
  const rota = {
    origem: consulta.origem,
    destino: consulta.destino,
    resumo: [periodo, temPax ? paxResumo(pax) : ""].filter(Boolean).join(" · "),
  };

  let voos;
  let voosReais = false;
  const controleBusca = new AbortController();
  const aoFechar = () => {
    if (!res.writableEnded) controleBusca.abort();
  };
  req.on("close", aoFechar);
  let resultado;
  try {
    resultado = await buscarVoosAoVivo({
      origem: consulta.origem,
      destino: consulta.destino,
      ida: consulta.ida || undefined,
      volta: consulta.volta || undefined,
      pax,
      signal: controleBusca.signal,
      cliente: clientIp(req),
    });
  } finally {
    req.removeListener("close", aoFechar);
  }
  if (resultado.ok && Array.isArray(resultado.voos) && resultado.voos.length > 0) {
    voos = resultado.voos;
    voosReais = true;
  }

  sendResults(
    200,
    renderResultsPage({
      rota,
      searched: true,
      pax: temPax ? pax : null,
      voos,
      voosReais,
      consulta,
      buscaAoVivo,
      buscaMotivo: resultado && resultado.ok ? "ok" : (resultado && resultado.motivo) || "erro",
      hoje,
    })
  );
}

// Canais aceitos em utm_source. A querystring e publica: valor fora da lista
// nao entra no marker de afiliado.
const CANAIS_UTM = new Set([
  "wa", "whatsapp", "ig", "instagram", "fb", "facebook", "tiktok", "twitter", "x", "youtube",
  "telegram", "google", "email", "newsletter", "digest", "alert",
]);

// Interstitial de saida: registra o clique e resolve o link do parceiro. Um
// unico ponto que conserta o tracking e entrega a tela de transicao pos-clique.
// Quando a oferta tem aviasalesUrl (campo novo), constroi o link tp.media NA
// HORA usando TRAVELPAYOUTS_MARKER do env — nao armazena marker no codigo.
// O utm_source conhecido (CANAIS_UTM) entra no sub_id do Travelpayouts.
// ORIGEM ALTERAVEL: quando ?origem= muda de GRU para outro IATA (ex.: REC),
// reconstroi o aviasalesUrl com a nova origem, permitindo que pessoas de outros
// estados reservem a mesma rota (BUE 12-19 set).
function handleExitHtml(req, res, id, url) {
  const agora = new Date();
  const hoje = chaveDoDia(agora);
  const { live, bloqueada } = ofertaPublica(req, id);
  if (bloqueada) {
    sendHtml(res, 404, renderOffersPage(publishedLiveOffers(), { naoEncontrada: id, hoje, agora, editoriais: editoriaisPublicas() }));
    return;
  }
  const offer = live || CONTENT_OFFERS.find((o) => o.id === id);
  if (!offer) {
    sendHtml(res, 404, renderOffersPage(publishedLiveOffers(), { hoje, agora, editoriais: editoriaisPublicas() }));
    return;
  }
  
  // Encerrada (voo ja partiu ou tarifa vencida): a pagina da oferta encerrada,
  // sem mandar ao parceiro nem contar a saida. Mesma regra do 410 em handleClick.
  if (ofertaEncerrada(offer, agora)) {
    sendHtml(res, 200, renderOfferPage(offer, { noindex: true, hoje, agora }), NOINDEX_HEADERS);
    return;
  }

  const utmPedido = (url.searchParams.get("utm_source") || "").toLowerCase();
  const utmSource = CANAIS_UTM.has(utmPedido) ? utmPedido : "";
  
  // Origem alteravel: permite que quem nao e de GRU reserve a mesma rota.
  // Origem desconhecida (ZZZ) ou igual ao destino e ignorada: fica a da oferta.
  // Outro codigo da cidade do destino (GRU em REC->SAO) e recusado, sem clique.
  if (pedeOrigemNaCidadeDoDestino(url, offer)) {
    sendJson(res, 400, { error: ERRO_MESMA_CIDADE }, NOINDEX_HEADERS);
    return;
  }
  const origemQuery = url.searchParams.get("origem") || "";
  const origemPedida =
    IATA_RE.test(origemQuery) && origemValidaPara(origemQuery, offer.destino) ? origemQuery.toUpperCase() : "";
  // Preenchida so quando a busca do parceiro muda mesmo de origem; e o que vai
  // para o marker e para a metrica.
  let origemTrocada = "";
  
  // Constroi tp.media URL a partir de aviasalesUrl + marker do env.
  let affiliateUrl = linkAfiliado(offer);
  let aviasalesUrl = offer.aviasalesUrl;
  
  // Se a origem foi alterada E a oferta tem aviasalesUrl, a saida e refeita a
  // partir dela. Sem como montar a busca, nao sobra link: a pessoa nunca vai para
  // a origem errada em silencio. (So affiliate_url: link fixo, sem seletor.)
  const origemOriginal = (offer.origem || "GRU").toUpperCase();
  if (aviasalesUrl && origemPedida && origemPedida !== origemOriginal) {
    aviasalesUrl = aviasalesComOrigem(offer, origemPedida);
    affiliateUrl = "";
    if (aviasalesUrl) origemTrocada = origemPedida;
  }

  // A propria oferta pode estar cadastrada dentro de uma cidade so (GRU->SAO).
  if (mesmaCidade(origemTrocada || offer.origem, offer.destino)) {
    sendJson(res, 400, { error: ERRO_MESMA_CIDADE }, NOINDEX_HEADERS);
    return;
  }
  
  if (aviasalesUrl) {
    const marker = (getConfig().travelpayouts && getConfig().travelpayouts.marker) || "";
    if (!marker) {
      // SEM MARKER: nao ha como rastrear a comissao. Em vez de mostrar um botao
      // que nao funciona ou enviar a pessoa para HTTP 409, devolvemos 200 com
      // uma pagina honesta que explica a limitacao: o card da oferta com um
      // aviso no lugar do botao de reserva.
      sendHtml(res, 200, renderOfferPage(offer, { noindex: true, linkIndisponivel: true, origemPedida }), NOINDEX_HEADERS);
      return;
    }
    // sub_id para Travelpayouts: {utm_source}_{offer_id}_{origem}, e.g. "wa_gru-eze_rec"
    const origemSuffix = origemTrocada ? `_${origemTrocada.toLowerCase()}` : "";
    const subId = utmSource ? `${utmSource}_${id}${origemSuffix}` : `${id}${origemSuffix}`;
    // Monta tp.media: https://tp.media/r?marker={marker}.{subId}&p=4114&u={aviasalesUrl}
    const markerWithSubId = `${marker}.${subId}`;
    const params = new URLSearchParams({
      marker: markerWithSubId,
      p: "4114", // Aviasales program ID
      u: aviasalesUrl,
    });
    affiliateUrl = `https://tp.media/r?${params.toString()}`;
  }
  
  // Sem link de afiliado, ou com esquema nao permitido (defesa contra
  // "javascript:" etc.): nao ha para onde mandar com seguranca; devolve o
  // detalhe da oferta.
  if (!affiliateUrl || !isSafeRedirectUrl(affiliateUrl)) {
    sendHtml(res, 409, renderOfferPage(offer, { noindex: true, linkIndisponivel: true, origemPedida }), NOINDEX_HEADERS);
    return;
  }
  registrarSaida(req, {
    id,
    partnerUrl: affiliateUrl,
    origem: origemTrocada || offer.origem,
    destino: offer.destino,
    kind: "oferta",
    url,
  });
  sendHtml(res, 200, renderExitPage(offer, { affiliateUrl }), NOINDEX_HEADERS);
}

// GET|HEAD /api/calendario e /calendario (ver src/render/calendario.js).
function handleCalendarioApi(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "Método não permitido; use GET ou HEAD." }, { Allow: "GET, HEAD" });
    return;
  }
  const { ok, erros, filtros } = validarFiltros(url.searchParams);
  if (!ok) {
    sendJson(res, 400, { ok: false, error: erros.map((e) => e.mensagem).join(" "), erros });
    return;
  }
  const agora = new Date();
  // listOffers, e nao so as publicadas: um id tambem guardado como rascunho e
  // bloqueado na pagina da oferta, e o calendario precisa saber disso.
  const calendario = montarCalendario(filtros, { agora, offers: listOffers() });
  // O cache nunca passa do primeiro prazo de oferta nem da virada do dia.
  const segundos = Math.min(300, Math.floor((Date.parse(calendario.validoAte) - agora.getTime()) / 1000));
  // Pedido de admin ja chega com "private, no-store"; o cabecalho do writeHead
  // venceria o do setHeader.
  const cache = res.hasHeader("Cache-Control")
    ? {}
    : { "Cache-Control": segundos > 0 ? `public, max-age=${segundos}` : "no-store" };
  sendJson(res, 200, { ok: true, ...calendario }, cache);
}

function handleCalendarioHtml(res, url) {
  const { erros, filtros } = validarFiltros(url.searchParams);
  const calendario = montarCalendario(filtros, { offers: listOffers() });
  sendHtml(res, 200, renderCalendarioPage(calendario, { erros }), erros.length ? NOINDEX_HEADERS : undefined);
}

// Codigo IATA: exatamente 3 letras (case-insensitive na entrada).
const IATA_RE = /^[A-Za-z]{3}$/;

// Interstitial de saida para a BUSCA DE VOO por rota (nao e uma oferta com id
// no catalogo — e a lista de resultados do parceiro para origem->destino). O
// botao "Selecionar" da lista de voos aponta para GET /saida/voo?origem=..&
// destino=.. em vez de ir direto para o Aviasales, para que esse caminho
// tambem passe pelo aviso "voce esta saindo do Aonde" (o ponto mais elogiado
// do site na auditoria de usuarios — antes, esse botao especifico pulava a
// interstitial). Ver src/render/exitFlight.js para o HTML.
function handleExitFlightHtml(req, res, url) {
  const origemRaw = url.searchParams.get("origem");
  const destinoRaw = url.searchParams.get("destino");
  if (!IATA_RE.test(origemRaw || "") || !IATA_RE.test(destinoRaw || "")) {
    sendJson(res, 400, {
      error:
        "Informe origem e destino como codigos de aeroporto (IATA) de 3 letras, ex.: /saida/voo?origem=GRU&destino=REC.",
    });
    return;
  }
  const origem = origemRaw.toUpperCase();
  const destino = destinoRaw.toUpperCase();
  // Aqui nao ha oferta com origem canonica para onde voltar: recusa.
  // Mesma cidade (GRU/CGH, EZE/BUE) tambem nao e uma rota.
  if (!origemValidaPara(origem, destino)) {
    sendJson(res, 400, {
      error:
        aeroportoConhecido(origem) || origem === destino
          ? ERRO_MESMA_CIDADE
          : `Origem desconhecida: "${origem}". Use o código IATA de um aeroporto, ex.: GRU.`,
    });
    return;
  }
  const parametro = (chave) => {
    const valor = url.searchParams.get(chave);
    return valor === null ? undefined : valor;
  };
  const busca = montarBuscaAviasales(origem, destino, {
    ida: url.searchParams.get("ida") || "",
    volta: url.searchParams.get("volta") || "",
    adultos: parametro("adultos"),
    criancas: parametro("criancas"),
    bebes: parametro("bebes"),
  });
  const searchUrl = busca.url;
  // Mesma defesa em profundidade do /saida/:id: so segue com esquema
  // http/https. Na pratica buildAviasalesSearchUrl sempre gera https, mas o
  // teto de seguranca fica aqui caso isso mude no futuro.
  if (!isSafeRedirectUrl(searchUrl)) {
    sendJson(res, 409, { error: "Não foi possível montar o link de busca do parceiro." });
    return;
  }
  // Mesmo log dos outros cliques (data/clicks.jsonl) — identificador
  // "voo:ORIGEM-DESTINO" deixa claro, na curadoria, que e clique de busca por
  // rota (e nao clique numa oferta com id do catalogo).
  registrarSaida(req, {
    id: `voo:${origem}-${destino}`,
    partnerUrl: searchUrl,
    origem,
    destino,
    kind: "busca",
    url,
  });
  sendHtml(
    res,
    200,
    renderExitFlightPage({
      origem,
      destino,
      ida: url.searchParams.get("ida") || "",
      volta: url.searchParams.get("volta") || "",
      searchUrl,
      resumoPax: busca.resumo,
      avisoPax: busca.aviso,
    })
  );
}

// Interstitial de saida para a busca de HOSPEDAGEM (Hotellook). Antes os links
// "Hotéis"/"Ver hospedagem" iam direto ao parceiro e o clique nao era contado
// na metrica norte. A URL do parceiro e montada AQUI (buildHotellookSearchUrl),
// nunca lida da querystring: ?destino= so vira o parametro destination= e,
// se invalido, cai na busca generica. Sem open redirect.
function handleExitHotelHtml(req, res, url) {
  const destino = normalizarDestinoHotel(url.searchParams.get("destino") || "");
  const searchUrl = buildHotellookSearchUrl(destino);
  // Teto de seguranca: so https://search.hotellook.com/ sai daqui.
  if (!isHotellookUrl(searchUrl) || !isSafeRedirectUrl(searchUrl)) {
    sendJson(res, 409, { error: "Não foi possível montar o link de busca de hospedagem." });
    return;
  }
  registrarSaida(req, { id: alvoHotel(destino), partnerUrl: searchUrl, kind: "busca", url });
  sendHtml(res, 200, renderExitHotelPage({ destino, searchUrl }), NOINDEX_HEADERS);
}

/**
 * Cria o http.Server da API. NAO chama listen — deixa isso a cargo de quem usa
 * (scripts/serve.js na producao; server.listen(0) nos testes).
 * @returns {import("node:http").Server}
 */
export function createServer() {
  // Uma instancia de limitador POR SERVIDOR: isola o estado entre servidores
  // diferentes (cada teste sobe o seu via createServer()) e evita que
  // instancias concorrentes (se algum dia houver mais de um processo)
  // compartilhem baldes sem querer. Ver src/inboundRateLimiter.js.
  const inboundLimiter = createInboundRateLimiter();
  inboundAtual = inboundLimiter;

  // Aplica o rate limiting inbound a uma classe de rota de ESCRITA publica.
  // Retorna true (e ja respondeu 429) se a requisicao deve ser bloqueada;
  // false se pode prosseguir. So se aplica aos 4 endpoints POST de escrita
  // publica listados na doc do modulo — GETs de pagina/leitura NUNCA passam
  // por aqui.
  function enforceInboundRateLimit(req, res, routeClass) {
    const key = `${routeClass}:${clientIp(req)}`;
    const result = inboundLimiter.take(key);
    if (result.ok) return false;
    const segundos = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
    const aviso = "Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.";
    // Formulario sem JavaScript: HTML com caminho de volta, nao JSON cru.
    const tipo = String((req.headers && req.headers["content-type"]) || "");
    if (routeClass === "newsletter-subscribe" && tipo.includes("application/x-www-form-urlencoded")) {
      sendHtml(res, 429, renderNewsletterStatusPage({ ok: false, error: aviso, retry: true }));
      return true;
    }
    sendJson(res, 429, { error: aviso }, { "Retry-After": String(segundos) });
    return true;
  }

  return http.createServer(async (req, res) => {
    if (isAdminRequest(req)) {
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
    }
    // Anotado aqui para que sendHtml/sendText possam comprimir sem que os 27
    // pontos de chamada precisem carregar `req` adiante.
    res.aceitaEncoding = String((req.headers && req.headers["accept-encoding"]) || "");
    let pathname = "/";
    try {
      const url = new URL(req.url, "http://localhost");
      pathname = url.pathname.replace(/\/+$/, "") || "/";
      const method = req.method || "GET";
      // Node suppresses response bodies for HEAD while preserving GET headers.
      const publicRead = method === "GET" || method === "HEAD";

      // Preflight CORS.
      if (method === "OPTIONS") {
        res.writeHead(204, corsHeaders());
        res.end();
        return;
      }

      if (method === "GET" && pathname === "/api/metricas/cliques") {
        // Agregados semanais (parceiro / rota / pagina). Sem PII.
        sendJson(res, 200, { ok: true, ...resumoSemanal() });
        return;
      }
      if (method === "GET" && pathname === "/api/metricas/saude-ofertas") {
        // Frescor do feed (contagens + datas de ida). Sem PII.
        // no-store: o status muda na virada do dia BRT; cache de proxy mentiria.
        let saude;
        try {
          const agora = new Date();
          saude = saudeOfertasAtual({ hoje: chaveDoDia(agora), agora });
        } catch (err) {
          console.error("[aonde-affiliates] saude-ofertas: falha ao avaliar:", err && err.message);
          sendJson(res, 503, { ok: false, error: "Saúde das ofertas indisponível." }, { "Cache-Control": "no-store" });
          return;
        }
        sendJson(res, 200, saude, { "Cache-Control": "no-store" });
        return;
      }
      if (method === "GET" && pathname === "/api/health") {
        handleHealth(res);
        return;
      }

      // ---- Assets estaticos (GET) ----
      if (publicRead && pathname.startsWith("/assets/estilo-") && pathname.endsWith(".css")) {
        handleStyleAsset(res, pathname);
        return;
      }
      if (publicRead && pathname.startsWith("/assets/site-") && pathname.endsWith(".js")) {
        handleScriptAsset(res, pathname);
        return;
      }

      // OG images para social sharing (servidos de public/og/).
      if (publicRead && pathname.startsWith("/og/")) {
        handleOgImage(res, pathname);
        return;
      }

      // ---- Paginas HTML (GET) ----
      if (publicRead && pathname === "/robots.txt") {
        handleRobots(res);
        return;
      }
      // A escolha do dia — o que o robo diario publica (ver src/daily/dailyPick.js).
      if (publicRead && pathname === "/hoje") {
        // Permite forcar uma data especifica via ?dia=AAAA-MM-DD (para testes e preview).
        handleTodayHtml(res, url.searchParams.get("dia"));
        return;
      }
      if (publicRead && pathname === "/sitemap.xml") {
        handleSitemap(res);
        return;
      }
      if (publicRead && pathname === "/home") {
        const destino = url.search && url.search !== "?" ? `/${url.search}` : "/";
        res.writeHead(301, {
          Location: destino,
          ...securityHeaders(),
          ...corsHeaders(),
        });
        res.end();
        return;
      }
      if (publicRead && pathname === "/") {
        handleHome(res, url);
        return;
      }
      if (publicRead && pathname === "/ofertas") {
        handleOffersHtml(res, url);
        return;
      }
      if (publicRead && pathname === "/resultados") {
        await handleResultsHtml(req, res, url);
        return;
      }
      if (publicRead && pathname === "/mapa") {
        sendHtml(res, 200, renderMapPage({ apiKey: getConfig().googleMaps.apiKey }));
        return;
      }
      if (publicRead && pathname === "/explorar") {
        sendHtml(res, 200, renderExplorePage(consultaExplorar(url)));
        return;
      }
      if (publicRead && pathname === "/guias") {
        sendHtml(
          res,
          200,
          renderGuidesIndexPage({
            regiao: url.searchParams.get("regiao") || "",
            estilo: url.searchParams.get("estilo") || "",
          })
        );
        return;
      }
      if (publicRead && pathname === "/voos") {
        // renderRotasIndexPage valida cada parametro (valor desconhecido e
        // ignorado); aqui so repassa as chaves conhecidas como string.
        const filtros = {};
        for (const k of ["intencao", "origem", "regiao", "sem_visto", "q"]) {
          filtros[k] = url.searchParams.get(k) || "";
        }
        sendHtml(res, 200, renderRotasIndexPage(filtros));
        return;
      }
      const vooRotaMatch = pathname.match(/^\/voos\/([a-z]{3}-[a-z]{3})$/);
      if (publicRead && vooRotaMatch) {
        const html = renderRotaPage(vooRotaMatch[1]);
        if (!html) {
          sendHtml(res, 404, renderNotFoundPage({ caminho: pathname }));
          return;
        }
        sendHtml(res, 200, html);
        return;
      }
      if (publicRead && pathname === "/destinos") {
        sendHtml(res, 200, renderDestinosIndexPage());
        return;
      }
      const destinoMatch = pathname.match(/^\/destinos\/([a-z0-9-]+)$/);
      if (publicRead && destinoMatch) {
        const html = renderDestinoPage(destinoMatch[1]);
        if (!html) {
          sendHtml(res, 404, renderNotFoundPage({ caminho: pathname }));
          return;
        }
        sendHtml(res, 200, html);
        return;
      }
      const regiaoMatch = pathname.match(/^\/regioes\/([^/]+)$/);
      if (publicRead && regiaoMatch) {
        const html = renderRegiaoPage(decodeURIComponent(regiaoMatch[1]));
        if (!html) {
          sendHtml(res, 404, renderNotFoundPage({ caminho: pathname }));
          return;
        }
        sendHtml(res, 200, html);
        return;
      }
      if (publicRead && pathname === "/ajuda") {
        sendHtml(res, 200, renderHelpPage({ guia: url.searchParams.get("guia") || "" }));
        return;
      }
      if (publicRead && pathname === "/calendario") {
        handleCalendarioHtml(res, url);
        return;
      }
      if (pathname === "/api/calendario") {
        handleCalendarioApi(req, res, url);
        return;
      }
      if (publicRead && pathname === "/salvos") {
        sendHtml(res, 200, renderSalvosPage());
        return;
      }
      if (publicRead && pathname === "/cancelamentos") {
        sendHtml(res, 200, renderCancelPage());
        return;
      }
      if (publicRead && pathname === "/privacidade") {
        sendHtml(res, 200, renderPrivacyPage());
        return;
      }
      if (publicRead && pathname === "/termos") {
        sendHtml(res, 200, renderTermsPage());
        return;
      }
      if (publicRead && pathname === "/alertas") {
        sendHtml(res, 200, renderAlertsPage());
        return;
      }
      // Precisa vir ANTES do match generico /saida/:id logo abaixo, senao
      // "/saida/voo" seria interpretado como id="voo" (oferta inexistente).
      // Saida explicita de oferta: /saida/oferta/<id>. E o link usado para
      // ofertas cujo id colide com as saidas de busca ("voo", "hotel") — ver
      // src/render/saidaOferta.js. /saida/hotel e /saida/voo seguem sempre
      // sendo as buscas (o menu "Hotéis" de /ofertas/hotel tambem gera
      // /saida/hotel?pagina=%2Fofertas%2Fhotel, entao nao da para adivinhar).
      const exitOfertaMatch = pathname.match(/^\/saida\/oferta\/([^/]+)$/);
      if (publicRead && exitOfertaMatch) {
        handleExitHtml(req, res, decodeURIComponent(exitOfertaMatch[1]), url);
        return;
      }
      if (publicRead && pathname === "/saida/voo") {
        handleExitFlightHtml(req, res, url);
        return;
      }
      // Idem para "/saida/hotel" (hospedagem no Hotellook).
      if (publicRead && pathname === "/saida/hotel") {
        handleExitHotelHtml(req, res, url);
        return;
      }
      const exitMatch = pathname.match(/^\/saida\/([^/]+)$/);
      if (publicRead && exitMatch) {
        handleExitHtml(req, res, decodeURIComponent(exitMatch[1]), url);
        return;
      }
      const offerHtmlMatch = pathname.match(/^\/ofertas\/([^/]+)$/);
      if (publicRead && offerHtmlMatch) {
        handleOfferHtml(req, res, decodeURIComponent(offerHtmlMatch[1]));
        return;
      }
      const guideHtmlMatch = pathname.match(/^\/guias\/([^/]+)$/);
      if (publicRead && guideHtmlMatch) {
        handleGuideHtml(res, decodeURIComponent(guideHtmlMatch[1]));
        return;
      }

      if (method === "GET" && pathname === "/api/offers") {
        handleListOffers(req, res, url);
        return;
      }

      if (pathname === "/api/explorar") {
        if (!publicRead) {
          sendJson(res, 405, { error: "Método não permitido; use GET ou HEAD." }, { Allow: "GET, HEAD" });
          return;
        }
        handleExplorarApi(res, url);
        return;
      }

      // ---- Newsletter / alertas de preco (double opt-in, LGPD) ----
      if (pathname === "/api/newsletter/subscribe") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Método não permitido; use POST." });
          return;
        }
        if (enforceInboundRateLimit(req, res, "newsletter-subscribe")) return;
        await handleNewsletterSubscribe(req, res);
        return;
      }

      if (pathname === "/api/newsletter/confirm") {
        if (method !== "GET") {
          sendJson(res, 405, { error: "Método não permitido; use GET." });
          return;
        }
        handleNewsletterConfirm(req, res, url);
        return;
      }

      if (pathname === "/api/newsletter/confirm-rota") {
        if (method !== "GET") {
          sendJson(res, 405, { error: "Método não permitido; use GET." });
          return;
        }
        handleConfirmRota(req, res, url);
        return;
      }

      if (pathname === "/api/newsletter/unsubscribe") {
        // O link do e-mail e um GET. Antes devolvia 405 com JSON cru, embora o
        // proprio e-mail prometesse cancelar a inscricao em um clique. Agora
        // GET abre a pagina de confirmacao (que NAO muda estado: antivirus e
        // provedores pre-abrem links de e-mail) e o botao faz o POST.
        if (method === "GET") {
          sendHtml(res, 200, renderUnsubscribePage({ email: url.searchParams.get("email") || "" }));
          return;
        }
        if (method !== "POST") {
          sendJson(res, 405, { error: "Método não permitido; use GET ou POST." });
          return;
        }
        if (enforceInboundRateLimit(req, res, "newsletter-unsubscribe")) return;
        await handleNewsletterUnsubscribe(req, res);
        return;
      }

      if (pathname === "/api/eventos") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Método não permitido; use POST." });
          return;
        }
        if (enforceInboundRateLimit(req, res, "eventos")) return;
        const lido = await readJsonBody(req);
        if (lido.ok) {
          try {
            registrarEvento(lido.body);
          } catch (err) {
            console.error("[aonde] evento não registrado:", err && err.message);
          }
        }
        res.writeHead(204, { ...securityHeaders(), ...corsHeaders() });
        res.end();
        return;
      }

      if (pathname === "/api/alerts") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Método não permitido; use POST." });
          return;
        }
        if (enforceInboundRateLimit(req, res, "alerts")) return;
        await handleCreateAlert(req, res);
        return;
      }

      // /api/offers/:id/click
      const clickMatch = pathname.match(/^\/api\/offers\/([^/]+)\/click$/);
      if (clickMatch) {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Método não permitido; use POST." });
          return;
        }
        if (enforceInboundRateLimit(req, res, "offers-click")) return;
        handleClick(req, res, decodeURIComponent(clickMatch[1]), url);
        return;
      }

      // /api/offers/:id
      const offerMatch = pathname.match(/^\/api\/offers\/([^/]+)$/);
      if (offerMatch) {
        if (method !== "GET") {
          sendJson(res, 405, { error: "Método não permitido; use GET." });
          return;
        }
        handleGetOffer(req, res, decodeURIComponent(offerMatch[1]));
        return;
      }

      // Navegador que pediu HTML recebe pagina; cliente de API recebe JSON.
      // Antes era JSON para todo mundo: quem digitava a URL errada ou seguia um
      // link velho via {"error":"Rota nao encontrada"} na tela, sem volta.
      if (querHtml(req, pathname)) sendHtml(res, 404, renderNotFoundPage({ caminho: pathname }));
      else sendJson(res, 404, { error: `Rota não encontrada: ${method} ${pathname}` });
    } catch (err) {
      // Nunca derruba o processo por um request malformado.
      try {
        // O diagnostico vai para o LOG, nao para a tela: a mensagem interna nao
        // ajuda quem esta lendo e ainda expoe detalhe de implementacao.
        console.error("[aonde-affiliates] Falha ao responder:", err);
        if (querHtml(req, pathname)) sendHtml(res, 500, renderServerErrorPage());
        else sendJson(res, 500, { error: "Erro interno." });
      } catch {
        // Se ate o envio de erro falhar, encerra a resposta sem estourar.
        try {
          res.end();
        } catch {
          /* noop */
        }
      }
    }
  });
}
