// ---------------------------------------------------------------------------
// Paleta do Aonde — um único lugar para as cores.
//
// Tema claro (padrão, papel do rodapé "Rio"): NT 04 "Dry. Slow. Endless."
//   Dune #f1ddb8, Dusk Indigo #2c2456, Terracotta #d2552b.
// Tema escuro e faixas escuras (hero, revista, rodapé "Iguaçu"): NT 10
//   "Quiet. Sharp. Airborne." Marsh Night #04181b, Egret #eef6f0,
//   Reed Coral #ff563b.
//
// Texto pequeno nunca usa o terracota puro (#d2552b, só AA grande) nem
// branco sobre o coral (3.16:1). O preenchimento que carrega texto usa
// #a64322 no claro (branco em cima passa AA) e coral com texto #04181b
// no escuro.
//
// O rodapé ilustrado (Rio no claro, Iguaçu no escuro) deve herdar
// --foot-bg / --foot-ink / --foot-muted / --foot-bg-rgb em vez de cravar
// #f3ebdd e #0f2a22.
// ---------------------------------------------------------------------------

export const CORES = {
  dune: "#f1ddb8",
  surface: "#f7ecd8",
  input: "#fbf6ec",
  indigo: "#2c2456",
  indigoDeep: "#1f1844",
  terracotta: "#d2552b",
  terracottaInk: "#a64322",
  terracottaDeep: "#8c381c",
  muted: "#695d74",
  pricey: "#e4b89a",
  marsh: "#04181b",
  marshSurface: "#102326",
  marshInput: "#0c2226",
  egret: "#eef6f0",
  coral: "#ff563b",
  coralHover: "#ff7a64",
  coralSoft: "#ff8f7a",
  mutedDark: "#7e8b8a",
  bandSoft: "#c5d2d0",
};

// Mesmas declarações nos dois caminhos do escuro (sistema e botão) e no
// claro forçado, senão o tema muda conforme COMO foi ligado.
const FAIXA = `
    --band:#04181b;--band-rgb:4,24,27;
    --band-text:#eef6f0;--band-muted:#7e8b8a;--band-soft:#c5d2d0;
    --band-accent:#ff563b;--band-accent-hover:#ff7a64;--on-band-accent:#04181b;
    --band-accent-rgb:255,86,59;--band-line:#8fa8a4;--band-input:#102326;`;

export const tokensClaro = `
    /* NT 04 — Dune, Dusk Indigo, Terracotta. Papel do rodapé Rio. */
    --bg:#f1ddb8;--text:#2c2456;--muted:#695d74;--muted-2:#695d74;
    --border:#c4ad88;--border-2:#a68462;--tint:#f6e4d0;--tint-border:#e2c2ae;--dark:#2c2456;
    --green:#2c2456;--green-2:#1f1844;--on-green:#f1ddb8;
    --lime:#a64322;--lime-2:#a64322;--lime-hover:#8c381c;--on-lime:#ffffff;
    --accent:#d2552b;--accent-ink:#a64322;--accent-ink-hover:#8c381c;--accent-rgb:210,85,43;
    --primary:#2c2456;--primary-hover:#1f1844;--on-primary:#f1ddb8;
    --erro-bg:#fde3cf;--erro-text:#9a3412;--risk-line-text:#9a3412;--erro-campo:#b91c1c;
    --surface:#f7ecd8;--input-bg:#fbf6ec;--bg-rgb:241,221,184;
    --invert-bg:#2c2456;--invert-bg-hover:#1f1844;--invert-text:#f1ddb8;
    --veil-rgb:241,221,184;--veil-a1:.58;--veil-a2:.72;--veil-a3:.64;
    --risk-bg:#fff7ed;--risk-border:#fed7aa;--risk-note-bg:#ffedd5;--risk-text:#9a3412;--risk-line:#f97316;
    --foot-bg:#f1ddb8;--foot-bg-rgb:241,221,184;--foot-ink:#2c2456;--foot-muted:#695d74;
    --foot-accent:#a64322;--foot-accent-hover:#8c381c;${FAIXA}`;

export const tokensEscuro = `
    /* NT 10 — Marsh Night, Egret, Reed Coral. Papel do rodapé Iguaçu.
       Texto sobre o coral é sempre #04181b — branco no coral fica em 3.16:1. */
    --bg:#04181b;--text:#eef6f0;--muted:#7e8b8a;--muted-2:#7e8b8a;
    --border:#2e5054;--border-2:#5e8484;--tint:#0c2226;--tint-border:#3a6064;--dark:#eef6f0;
    --green:#ff563b;--green-2:#ff7a64;--on-green:#04181b;
    --lime:#ff563b;--lime-2:#ff7a64;--lime-hover:#ff8f7a;--on-lime:#04181b;
    --accent:#ff563b;--accent-ink:#ff563b;--accent-ink-hover:#ff8f7a;--accent-rgb:255,86,59;
    --primary:#ff563b;--primary-hover:#ff7a64;--on-primary:#04181b;
    --erro-bg:#fde3cf;--erro-text:#9a3412;--risk-line-text:#fdba74;--erro-campo:#fca5a5;
    --surface:#102326;--input-bg:#0c2226;--bg-rgb:4,24,27;
    --invert-bg:#eef6f0;--invert-bg-hover:#d5e4dc;--invert-text:#04181b;
    --veil-rgb:4,24,27;--veil-a1:.62;--veil-a2:.78;--veil-a3:.70;
    --risk-bg:#2a1608;--risk-border:#7c3a12;--risk-note-bg:#341507;--risk-text:#ffd9b3;--risk-line:#fb923c;
    --foot-bg:#04181b;--foot-bg-rgb:4,24,27;--foot-ink:#eef6f0;--foot-muted:#7e8b8a;
    --foot-accent:#ff563b;--foot-accent-hover:#ff8f7a;${FAIXA}`;
