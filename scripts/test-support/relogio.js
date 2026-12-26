// Relogio controlado para testes.
//
// As ofertas editoriais tem data de ida; no relogio real, todas embarcam um dia
// e o teste que dependia delas quebra sozinho, sem ninguem mexer no codigo.
//
// Num teste:            fixaRelogio(t, "2026-10-03");
// Na suite inteira:     AONDE_TEST_NOW=2027-02-10 \
//                       NODE_OPTIONS="--import ./scripts/test-support/relogio.js" node --test
//
// O tempo continua correndo a partir do instante dado, entao esperas e
// timeouts funcionam. Feito a mao porque o mock de Date do node:test nao existe
// no Node 18, que o projeto suporta.

const DateReal = globalThis.Date;

function dateDeslocado(agora) {
  const alvo = new DateReal(/^\d{4}-\d{2}-\d{2}$/.test(agora) ? `${agora}T12:00:00-03:00` : agora).getTime();
  if (Number.isNaN(alvo)) throw new Error(`Data de teste invalida: ${agora}`);
  const desvio = alvo - DateReal.now();
  return class DateDeTeste extends DateReal {
    constructor(...args) {
      if (args.length) super(...args);
      else super(DateReal.now() + desvio);
    }
    static now() {
      return DateReal.now() + desvio;
    }
    static [Symbol.hasInstance](valor) {
      return valor instanceof DateReal;
    }
  };
}

/** Faz `new Date()` e `Date.now()` partirem de `agora` ate o fim do teste `t`. */
export function fixaRelogio(t, agora) {
  const anterior = globalThis.Date;
  globalThis.Date = dateDeslocado(agora);
  t.after(() => {
    globalThis.Date = anterior;
  });
}

if (process.env.AONDE_TEST_NOW) globalThis.Date = dateDeslocado(process.env.AONDE_TEST_NOW);
