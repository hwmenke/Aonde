// Rotulos de "quando a tarifa foi vista pela ultima vez".
//
// Puro: nao toca rede, nao inventa preco. So formata um instante ISO (ou
// AAAA-MM-DD) em texto pt-BR para cards/API/monitor. Quem chama decide de
// onde vem o instante (found_at do parceiro, updated_at do store, etc.).

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const ISO_DIA = /^(\d{4})-(\d{2})-(\d{2})/;

/** Extrai AAAA-MM-DD de um ISO completo ou so-dia; null se ilegivel. */
export function diaDeIso(valor) {
  if (typeof valor !== "string" || !valor.trim()) return null;
  const m = ISO_DIA.exec(valor.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** "2027-01-10" -> "10 jan 2027". */
export function formatarDiaCurto(isoDia) {
  const m = ISO_DIA.exec(String(isoDia || ""));
  if (!m) return "";
  return `${Number(m[3])} ${MESES[Number(m[2]) - 1]} ${m[1]}`;
}

/**
 * Idade em dias inteiros entre dois AAAA-MM-DD (ate - de). Null se ilegivel.
 */
export function idadeEmDias(vistoEm, hojeIso) {
  const de = diaDeIso(vistoEm);
  const ate = diaDeIso(hojeIso);
  if (!de || !ate) return null;
  const a = Date.parse(`${de}T12:00:00Z`);
  const b = Date.parse(`${ate}T12:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

/**
 * True quando a tarifa tem mais de `maxDias` (default 14) no dia `hoje`.
 * Sem data de vista, NAO marca como antiga (nao inventa idade).
 */
export function tarifaAntiga(vistoEm, hojeIso, maxDias = 14) {
  const idade = idadeEmDias(vistoEm, hojeIso);
  return idade !== null && idade > maxDias;
}

/**
 * Rotulo curto e honesto: "visto em 10 jan 2027" / "visto ha 3 dias".
 * Sem instante → "".
 *
 * @param {string|null|undefined} vistoEm ISO ou AAAA-MM-DD
 * @param {string} [hojeIso] AAAA-MM-DD (default: hoje UTC)
 * @param {{fonte?: string}} [opts]
 */
export function rotuloVistoEm(vistoEm, hojeIso, opts = {}) {
  const dia = diaDeIso(vistoEm);
  if (!dia) return "";
  const hoje =
    diaDeIso(hojeIso) ||
    new Date().toISOString().slice(0, 10);
  const idade = idadeEmDias(dia, hoje);
  const quando =
    idade === 0
      ? "hoje"
      : idade === 1
        ? "ontem"
        : idade !== null && idade > 1 && idade <= 14
          ? `há ${idade} dias`
          : formatarDiaCurto(dia);
  const fonte = typeof opts.fonte === "string" ? opts.fonte.trim() : "";
  if (fonte && quando === "hoje") return `visto no ${fonte} hoje`;
  if (fonte) return `visto no ${fonte}, ${quando.startsWith("há") || quando === "ontem" ? quando : `em ${quando}`}`;
  if (quando === "hoje" || quando === "ontem" || quando.startsWith("há")) return `visto ${quando}`;
  return `visto em ${quando}`;
}

/**
 * Campos padronizados para persistir no Offer / API: instante + dia + rotulo.
 * Nunca inventa o instante — sem input, devolve nulls.
 */
export function camposDeStaleness(vistoEm, { fonte = "", hoje } = {}) {
  const dia = diaDeIso(vistoEm);
  if (!dia) {
    return {
      visto_em: null,
      fonte_preco_em: null,
      fonte_preco: fonte || null,
      rotulo_visto: "",
      antiga: false,
    };
  }
  const iso =
    typeof vistoEm === "string" && vistoEm.includes("T") && !Number.isNaN(Date.parse(vistoEm))
      ? new Date(vistoEm).toISOString()
      : `${dia}T12:00:00.000Z`;
  const hojeIso = diaDeIso(hoje) || new Date().toISOString().slice(0, 10);
  return {
    visto_em: iso,
    fonte_preco_em: dia,
    fonte_preco: fonte || null,
    rotulo_visto: rotuloVistoEm(iso, hojeIso, { fonte }),
    antiga: tarifaAntiga(dia, hojeIso),
  };
}
