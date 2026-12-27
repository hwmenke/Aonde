// Links de alerta/digest com UTM — sem isso o clique no e-mail/WhatsApp
// chega no /saida sem origem e o funil de afiliado perde a atribuicao.
//
// So monta query string; nao inventa oferta nem preco.

/**
 * Acrescenta parametros de atribuicao a uma URL absoluta ou relativa.
 * Nunca altera o path; se a URL for invalida, devolve a string original.
 *
 * @param {string} url
 * @param {{
 *   source?: string,
 *   medium?: string,
 *   campaign?: string,
 *   content?: string|null,
 * }} [attrs]
 * @returns {string}
 */
export function withAttribution(
  url,
  { source = "alert", medium = "email", campaign = "price-alert", content = null } = {}
) {
  const raw = typeof url === "string" ? url.trim() : "";
  if (!raw) return "";
  try {
    const u = new URL(raw, "https://aonde.com.br");
    if (source) u.searchParams.set("utm_source", String(source));
    if (medium) u.searchParams.set("utm_medium", String(medium));
    if (campaign) u.searchParams.set("utm_campaign", String(campaign));
    if (content) u.searchParams.set("utm_content", String(content));
    // Se a entrada era absoluta, devolve absoluta; se era relativa ao site,
    // preserva path+query (sem forçar o host do fallback).
    if (/^https?:\/\//i.test(raw)) return u.toString();
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return raw;
  }
}

/**
 * URL publica da oferta com UTM de alerta.
 *
 * @param {string} siteUrl base (ex.: https://aonde.com.br)
 * @param {string|null|undefined} offerId
 * @param {{medium?: string, campaign?: string, content?: string|null}} [opts]
 */
export function attributedOfferUrl(siteUrl, offerId, opts = {}) {
  const base = String(siteUrl || "").replace(/\/+$/, "") || "https://aonde.com.br";
  const path = offerId ? `${base}/ofertas/${encodeURIComponent(offerId)}` : base;
  return withAttribution(path, {
    source: "alert",
    medium: opts.medium || "email",
    campaign: opts.campaign || "price-alert",
    content: opts.content || (offerId ? String(offerId) : null),
  });
}
