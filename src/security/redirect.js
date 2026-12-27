// Protecao contra open-redirect e esquemas perigosos em URLs de saida
// (/saida/*, POST /api/offers/:id/click).
//
// Regra: so http/https, sem credenciais embutidas, host nao-vazio, sem
// caracteres de controle. Opcionalmente, allowlist via AONDE_AFFILIATE_HOSTS
// (lista separada por virgula). Sem allowlist, qualquer host https e aceito
// (parceiros Awin/Travelpayouts variam) — o bloqueio critico e o esquema.

const SAFE_SCHEMES = new Set(["http:", "https:"]);

/** Hosts padrao aceitos quando AONDE_AFFILIATE_HOSTS esta vazio (comum em prod). */
const DEFAULT_AFFILIATE_HOST_SUFFIXES = [
  "tp.media",
  "aviasales.com",
  "aviasales.ru",
  "jetradar.com",
  "travelpayouts.com",
  "awin1.com",
  "decolar.com",
  "clubehu.com.br",
  "hurb.com",
  "parceirospromo.com.br",
  "passagenspromo.com.br",
  // Busca de hospedagem do /saida/hotel (Travelpayouts/Hotellook). Sem isto,
  // AONDE_AFFILIATE_HOSTS=default fazia /saida/hotel responder 409.
  "search.hotellook.com",
];

function controlChars(str) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

function hostAllowlist() {
  const raw = process.env.AONDE_AFFILIATE_HOSTS;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return null; // null = nao restringe a lista (so esquema/credenciais)
  }
  if (String(raw).trim().toLowerCase() === "default") {
    return DEFAULT_AFFILIATE_HOST_SUFFIXES;
  }
  return String(raw)
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function hostPermitido(hostname, allow) {
  if (!allow) return true;
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  return allow.some((sufixo) => host === sufixo || host.endsWith(`.${sufixo}`));
}

/**
 * True quando a URL e um destino seguro para redirecionar o usuario ao
 * parceiro. False para javascript:, data:, file:, credenciais embutidas,
 * URL malformada, ou (se AONDE_AFFILIATE_HOSTS estiver setado) host fora da lista.
 *
 * @param {string|null|undefined} url
 * @param {{enforceAllowlist?: boolean}} [opts]
 *   enforceAllowlist:true aplica a lista default mesmo sem env (testes / saida).
 */
export function isSafeRedirectUrl(url, opts = {}) {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || controlChars(trimmed)) return false;
  // Esquemas obvios antes do parser (defesa em profundidade).
  if (/^(javascript|data|vbscript|file|blob):/i.test(trimmed)) return false;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (!SAFE_SCHEMES.has(parsed.protocol)) return false;
  // user:pass@host e vetor classico de phishing / open-redirect confuso.
  if (parsed.username || parsed.password) return false;
  if (!parsed.hostname) return false;

  let allow = hostAllowlist();
  if (opts.enforceAllowlist && allow === null) {
    allow = DEFAULT_AFFILIATE_HOST_SUFFIXES;
  }
  if (!hostPermitido(parsed.hostname, allow)) return false;

  return true;
}

/**
 * Path interno relativo seguro (ex.: ?pagina=/voos/gru-mco). Rejeita
 * protocolo-relativo (//evil), backslash, e qualquer coisa fora de /...
 */
export function isSafeInternalPath(path) {
  if (typeof path !== "string") return false;
  const p = path.trim();
  if (!p.startsWith("/")) return false;
  if (p.startsWith("//") || p.includes("\\")) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(p)) return false; // "/http:..." nao, mas "http:" no meio
  if (controlChars(p)) return false;
  // So path + query/hash simples; sem @ que vira userinfo em alguns parsers.
  if (p.includes("@")) return false;
  return /^\/[A-Za-z0-9/_?=&%#.\-]{0,200}$/.test(p);
}

export { DEFAULT_AFFILIATE_HOST_SUFFIXES };
