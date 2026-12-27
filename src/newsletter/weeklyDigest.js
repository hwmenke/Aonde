// ---------------------------------------------------------------------------
// RESUMO SEMANAL — melhores ofertas/rotas JA PUBLICADAS.
//
// Regra dura do produto: NUNCA inventar preco. Se o store nao tem ofertas
// publicadas, o digest nao envia nada (ok: true, enviados: 0, motivo
// "sem_ofertas"). A curadoria editorial de aondeContent NAO entra aqui — so
// o que passou pelo fluxo de publicacao.
// ---------------------------------------------------------------------------

import { listOffers } from "../store/offersStore.js";
import { listSubscribers, hashEmail } from "./subscriberStore.js";
import { buildWeeklyDigestEmail } from "./emailTemplates.js";
import { enviarEmail, provedorConfigurado } from "./sender.js";
import { attributedOfferUrl } from "./attribution.js";
import { getConfig } from "../config.js";
import { cidadeDoIata } from "../render/aeroportos.js";
import { ofertaPodeSerEnviada } from "../offers/elegibilidade.js";

/**
 * Escolhe ate `limite` ofertas publicadas, preferindo a origem do assinante
 * e depois as mais baratas. Puro sobre a lista recebida. Vencidas, embarcadas e
 * fora de BRL saem ANTES de ordenar e deduplicar, para nao tomarem a vaga de
 * uma oferta valida da mesma rota.
 *
 * @param {object[]} ofertas
 * @param {{origemPreferida?: string|null, limite?: number, agora?: Date}} [opts]
 */
export function selecionarOfertasDigest(ofertas, { origemPreferida = null, limite = 5, agora = new Date() } = {}) {
  const pub = (Array.isArray(ofertas) ? ofertas : []).filter(
    (o) =>
      o &&
      o.status === "publicada" &&
      typeof o.preco_centavos === "number" &&
      o.preco_centavos > 0 &&
      o.origem &&
      o.destino &&
      ofertaPodeSerEnviada(o, agora)
  );
  const pref = origemPreferida ? String(origemPreferida).toUpperCase() : null;
  const ordenadas = [...pub].sort((a, b) => {
    if (pref) {
      const aMatch = String(a.origem).toUpperCase() === pref ? 0 : 1;
      const bMatch = String(b.origem).toUpperCase() === pref ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
    }
    return a.preco_centavos - b.preco_centavos;
  });
  // Dedup por rota ORIGEM-DESTINO (fica a mais barata).
  const visto = new Set();
  const escolhidas = [];
  for (const o of ordenadas) {
    const chave = `${String(o.origem).toUpperCase()}-${String(o.destino).toUpperCase()}`;
    if (visto.has(chave)) continue;
    visto.add(chave);
    escolhidas.push(o);
    if (escolhidas.length >= limite) break;
  }
  return escolhidas;
}

function labelSemana(agora = new Date()) {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "short",
    }).format(agora);
  } catch {
    return "";
  }
}

/**
 * Envia o digest para assinantes confirmados (e-mail). Dry-run quando nao ha
 * provedor de e-mail: nao finge envio.
 *
 * As ofertas sao relidas e reavaliadas com o relogio (`now`) antes de CADA
 * envio: o que vence ou sai do ar no meio da rodada nao vai para os proximos.
 * O mesmo vale para a inscricao: quem se descadastra no meio da rodada, antes da
 * sua vez, nao recebe.
 * `agora` congela o instante da rodada inteira.
 *
 * @returns {Promise<{ok:boolean, candidatos:number, enviados:number, pulados:number, falhas:number, modo:string, motivo?:string}>}
 */
export async function enviarDigestSemanal({
  limitePorPessoa = 5,
  agora,
  now = () => agora ?? new Date(),
  ofertas = null,
  assinantes = null,
  enviar = enviarEmail,
} = {}) {
  const prov = provedorConfigurado();
  const modo = !prov || prov.erro ? "registro" : prov.nome;

  const inicio = now();
  const montarPool = (instante) =>
    selecionarOfertasDigest(ofertas != null ? ofertas : listOffers({ status: "publicada" }), {
      limite: 40,
      agora: instante,
    });
  if (!montarPool(inicio).length) {
    return {
      ok: true,
      candidatos: 0,
      enviados: 0,
      pulados: 0,
      falhas: 0,
      modo,
      motivo: "sem_ofertas",
    };
  }

  const ativo = (s) => s && s.email && s.double_optin_confirmed && !s.unsubscribed_at;
  const noStore = listSubscribers();
  const subs = (assinantes != null ? assinantes : noStore).filter(ativo);
  // O descadastro apaga o e-mail e deixa o hash. Lista injetada pode trazer quem
  // nunca esteve no store; esses nao tem inscricao para reconferir.
  const conhecidos = new Set(noStore.filter(Boolean).map((s) => s.email_hash || hashEmail(s.email)));
  const saiuDoStore = (hash) =>
    conhecidos.has(hash) && !listSubscribers().some((s) => ativo(s) && hashEmail(s.email) === hash);

  const base = getConfig().siteUrl;
  const semana = labelSemana(inicio);
  let enviados = 0;
  let pulados = 0;
  let falhas = 0;

  for (const sub of subs) {
    if (saiuDoStore(hashEmail(sub.email))) {
      pulados++;
      continue;
    }
    const instante = now();
    const escolhidas = selecionarOfertasDigest(montarPool(instante), {
      origemPreferida: sub.origem_preferida,
      limite: limitePorPessoa,
      agora: instante,
    });
    if (!escolhidas.length) {
      pulados++;
      continue;
    }

    const payload = escolhidas.map((o) => ({
      origem: o.origem,
      destino: o.destino,
      cidade: o.cidade || cidadeDoIata(o.destino) || "",
      precoCentavos: o.preco_centavos,
      offerUrl: attributedOfferUrl(base, o.id, {
        medium: "email",
        campaign: "weekly-digest",
        content: o.id,
      }),
    }));

    const { assunto, textoPlano, html } = buildWeeklyDigestEmail({
      email: sub.email,
      origemPreferida: sub.origem_preferida,
      ofertas: payload,
      unsubscribeUrl: `${base}/api/newsletter/unsubscribe?email=${encodeURIComponent(sub.email)}`,
      semanaLabel: semana,
    });

    const r = await enviar({ para: sub.email, assunto, textoPlano, html });
    if (r && r.ok) {
      enviados++;
    } else if (r && r.estado === "sem_provedor") {
      // Modo registro: conta como pulado, nao como falha — nao ha o que reenviar
      // ate o Caspar ligar o provedor.
      pulados++;
    } else if (r && r.estado === "falha_temporaria") {
      falhas++;
    } else {
      pulados++;
    }
    // emailHash so para deixar rastreavel em testes sem PII no retorno.
    void hashEmail(sub.email);
  }

  return {
    ok: true,
    candidatos: subs.length,
    enviados,
    pulados,
    falhas,
    modo,
    motivo: modo === "registro" ? "sem_provedor" : undefined,
  };
}
