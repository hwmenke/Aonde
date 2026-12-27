import test from "node:test";
import assert from "node:assert/strict";

import {
  diaDeIso,
  formatarDiaCurto,
  idadeEmDias,
  tarifaAntiga,
  rotuloVistoEm,
  camposDeStaleness,
} from "../src/flights/staleness.js";

test("diaDeIso aceita ISO completo e so-dia; rejeita lixo", () => {
  assert.equal(diaDeIso("2027-01-10T15:30:00Z"), "2027-01-10");
  assert.equal(diaDeIso("2027-01-10"), "2027-01-10");
  assert.equal(diaDeIso("10/01/2027"), null);
  assert.equal(diaDeIso(""), null);
  assert.equal(diaDeIso(null), null);
});

test("formatarDiaCurto e idadeEmDias", () => {
  assert.equal(formatarDiaCurto("2027-01-10"), "10 jan 2027");
  assert.equal(idadeEmDias("2027-01-07", "2027-01-10"), 3);
  assert.equal(idadeEmDias("2027-01-10", "2027-01-10"), 0);
  assert.equal(idadeEmDias("lixo", "2027-01-10"), null);
});

test("tarifaAntiga: so com data real e acima do limiar", () => {
  assert.equal(tarifaAntiga("2026-12-01", "2027-01-10"), true);
  assert.equal(tarifaAntiga("2027-01-05", "2027-01-10"), false);
  assert.equal(tarifaAntiga(null, "2027-01-10"), false, "sem data nao inventa idade");
});

test("rotuloVistoEm: hoje / ontem / ha N dias / data absoluta", () => {
  assert.equal(rotuloVistoEm("2027-01-10", "2027-01-10"), "visto hoje");
  assert.equal(rotuloVistoEm("2027-01-09", "2027-01-10"), "visto ontem");
  assert.equal(rotuloVistoEm("2027-01-07", "2027-01-10"), "visto há 3 dias");
  assert.match(rotuloVistoEm("2026-06-01", "2027-01-10"), /visto em /);
  assert.equal(rotuloVistoEm(null, "2027-01-10"), "");
  assert.match(
    rotuloVistoEm("2027-01-10T12:00:00Z", "2027-01-10", { fonte: "Travelpayouts" }),
    /visto no Travelpayouts/
  );
});

test("camposDeStaleness nao inventa instante", () => {
  assert.equal(camposDeStaleness(null).visto_em, null);
  const c = camposDeStaleness("2027-01-10T08:00:00Z", { fonte: "Travelpayouts", hoje: "2027-01-12" });
  assert.equal(c.fonte_preco_em, "2027-01-10");
  assert.equal(c.fonte_preco, "Travelpayouts");
  assert.ok(c.visto_em.includes("2027-01-10"));
  assert.match(c.rotulo_visto, /Travelpayouts/);
  assert.equal(c.antiga, false);
});
