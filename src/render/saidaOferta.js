// Link de saida de uma OFERTA do catalogo.
//
// /saida/voo e /saida/hotel sao saidas de busca (Aviasales por rota e
// Hotellook). Uma oferta publicada com id "voo" ou "hotel" faria
// /saida/<id> cair nesses handlers — o CTA Aviasales de /ofertas/hotel levava
// ao Hotellook e contava clique "hotellook". Para esses ids reservados o link
// usa /saida/oferta/<id>, que o servidor sempre trata como saida de oferta.
// Os demais ids mantem /saida/<id> (links ja compartilhados continuam valendo).

export const IDS_SAIDA_RESERVADOS = new Set(["voo", "hotel", "oferta"]);

export function hrefSaidaOferta(id) {
  const s = String(id);
  const enc = encodeURIComponent(s);
  return IDS_SAIDA_RESERVADOS.has(s) ? `/saida/oferta/${enc}` : `/saida/${enc}`;
}
