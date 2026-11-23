// Styles for the board's built-in controls. The controls use Basecoat's markup and class names
// (basecoatui.com, MIT, © 2025 Ronan Berder), and the rules below are the parts of Basecoat's
// default (Vega) style that the board uses, rewritten as plain CSS. Basecoat's own stylesheet
// isn't loaded: it brings Tailwind's page-wide reset and :root tokens, which would restyle the
// host page. Here every rule and token is scoped under .goban, so the host page and the board
// don't collide and the host doesn't need to add anything. Layout follows the board's container,
// not the window, so a board in a narrow column stacks its controls under the board.

const css = `
.goban {
  /* Basecoat theme tokens: a warm stone neutral with the board's deep green as primary. */
  --radius: 10px;
  --background: oklch(1 0 0);
  --foreground: oklch(0.21 0.008 120);
  --card: oklch(0.995 0.002 90);
  --primary: oklch(0.33 0.035 155);
  --primary-foreground: oklch(0.985 0.002 100);
  --muted: oklch(0.945 0.006 85);
  --muted-foreground: oklch(0.52 0.012 90);
  --border: oklch(0.88 0.008 85);
  --input: oklch(0.86 0.008 85);
  --ring: oklch(0.6 0.05 150);
  --destructive: oklch(0.55 0.17 32);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-xl: calc(var(--radius) + 4px);
  --goban-control: 36px;
  --goban-font: ui-sans-serif, system-ui, sans-serif;
  --goban-shadow-xs: 0 1px 2px 0 rgb(0 0 0 / .05);
  --goban-focus-ring: 0 0 0 3px color-mix(in oklab, var(--ring) 50%, transparent);
  container: goban / inline-size;
  color: var(--foreground);
  font: 400 14px/1.43 var(--goban-font);
  -webkit-font-smoothing: antialiased;
}
.goban *, .goban *::before, .goban *::after { box-sizing: border-box; }
.goban [hidden] { display: none !important; }

/* Layout */
.goban-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 300px); gap: 28px; align-items: start; }
@container goban (max-width: 760px) {
  .goban-layout { grid-template-columns: minmax(0, 1fr); gap: 20px; }
}
.goban-main { display: grid; gap: 10px; min-width: 0; }
.goban-side { display: grid; gap: 18px; min-width: 0; }
.goban-section { display: grid; gap: 12px; padding-top: 18px; border-top: 1px solid var(--border); }
.goban-section:first-child { padding-top: 0; border-top: 0; }
.goban-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.goban-field { display: grid; gap: 8px; min-width: 0; }
.goban-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* Game */
.goban-status { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--foreground); font-size: 16px; font-weight: 600; line-height: 1.3; }
.goban-status[data-turn]:not([data-turn=""])::before {
  content: ''; flex: none; width: 12px; height: 12px; border-radius: 50%;
  background: #1d1f1c; box-shadow: inset 0 0 0 1px rgb(0 0 0 / .25);
}
.goban-status[data-turn="white"]::before { background: #fbfaf6; box-shadow: inset 0 0 0 1px var(--input); }
.goban-captures { margin-top: -6px; color: var(--muted-foreground); font-size: 13px; font-variant-numeric: tabular-nums; }
.goban-history { margin-inline-start: auto; }
.goban-message { margin: 0; color: var(--destructive); font-size: 13px; }
.goban-message:empty { display: none; }
.goban-score-line { margin: 0; color: var(--foreground); font-weight: 500; font-variant-numeric: tabular-nums; }
.goban-hint { margin: 0; color: var(--muted-foreground); font-size: 13px; }

/* New game */
.goban-new-game { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr) 72px; gap: 8px; }
.goban-new-game .select, .goban-new-game .input { width: 100%; }
.goban-caption { color: var(--muted-foreground); font-size: 13px; font-weight: 400; }
.goban-new-game + .goban-row .btn { flex: 1; }

/* Navigation */
.goban-steps { display: flex; align-items: center; gap: 10px; }
.goban-steps output { flex: 1; text-align: center; color: var(--muted-foreground); font-size: 13px; font-variant-numeric: tabular-nums; }

/* Basecoat: label */
.goban .label {
  display: flex; align-items: center; gap: 8px; margin: 0;
  color: var(--foreground); font-size: 14px; font-weight: 500; line-height: 1; user-select: none;
}

/* Basecoat: button */
.goban .btn {
  position: relative; display: inline-flex; flex-shrink: 0; align-items: center; justify-content: center; gap: 6px;
  height: var(--goban-control); margin: 0; padding: 0 10px;
  border: 1px solid transparent; border-radius: var(--radius-md); background-clip: padding-box;
  font: 500 14px/1.43 var(--goban-font); text-decoration: none; white-space: nowrap; vertical-align: middle;
  cursor: pointer; outline: none; user-select: none; -webkit-tap-highlight-color: transparent;
  transition: background-color .15s, border-color .15s, color .15s, box-shadow .15s;
}
.goban .btn:active:not(:disabled) { translate: 0 1px; }
.goban .btn:disabled, .goban .btn:has(> input:disabled) { opacity: .5; pointer-events: none; }
.goban .btn:focus-visible, .goban .btn:has(> input:focus-visible) { border-color: var(--ring); box-shadow: var(--goban-focus-ring); }
.goban .btn:not([data-variant]) { background-color: var(--primary); color: var(--primary-foreground); }
.goban .btn[data-variant="outline"] {
  border-color: var(--border); background-color: var(--background); color: var(--foreground); box-shadow: var(--goban-shadow-xs);
}
.goban .btn[data-variant="ghost"] { background-color: transparent; color: var(--foreground); }
@media (hover: hover) {
  .goban .btn:not([data-variant]):hover { background-color: color-mix(in oklab, var(--primary) 88%, transparent); }
  .goban .btn[data-variant="outline"]:hover, .goban .btn[data-variant="ghost"]:hover { background-color: var(--muted); }
}
.goban .btn[data-variant="outline"]:focus-visible { border-color: var(--ring); box-shadow: var(--goban-focus-ring); }
.goban .btn[data-size="icon"] { width: var(--goban-control); padding: 0; font-size: 16px; }

/* Basecoat: button group, and the toggle group built from radio buttons in one */
.goban .button-group { isolation: isolate; display: inline-flex; width: fit-content; align-items: stretch; }
.goban .button-group > .btn:focus-visible, .goban .button-group > .btn:has(> input:focus-visible) { z-index: 10; }
.goban .button-group > .btn:not(:first-child) { border-start-start-radius: 0; border-end-start-radius: 0; border-inline-start-width: 0; }
.goban .button-group > .btn:not(:last-child) { border-start-end-radius: 0; border-end-end-radius: 0; }
.goban .goban-toggle-group { display: flex; width: 100%; }
.goban .goban-toggle-group > .btn { flex: 1 1 0; min-width: 0; padding: 0 8px; color: var(--muted-foreground); }
/* The radio covers its button, so a click or tap anywhere on it chooses it. */
.goban .btn > input[type="radio"] { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.goban .btn:has(> input:checked), .goban .btn:has(> input:checked):hover { background-color: var(--muted); color: var(--foreground); }

/* Basecoat: input, native select, textarea */
.goban .input:not([type="checkbox"]), .goban .select, .goban .textarea {
  width: auto; min-width: 0; margin: 0; border: 1px solid var(--input); border-radius: var(--radius-md);
  background-color: var(--background); color: var(--foreground); box-shadow: var(--goban-shadow-xs);
  font: 400 14px/1.43 var(--goban-font); outline: none; transition: border-color .15s, box-shadow .15s;
}
.goban .input:not([type="checkbox"]), .goban .select { height: var(--goban-control); padding: 4px 10px; }
.goban .select {
  appearance: none; padding-inline-end: 30px; cursor: pointer;
  background: var(--background) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23777b70' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 9px center;
}
.goban .textarea { display: block; width: 100%; min-height: 72px; padding: 8px 10px; resize: vertical; }
.goban .input:focus-visible, .goban .select:focus-visible, .goban .textarea:focus-visible { border-color: var(--ring); box-shadow: var(--goban-focus-ring); }

/* Basecoat: switch */
.goban .goban-switches { display: grid; gap: 4px; }
.goban .goban-switch { justify-content: space-between; min-height: 32px; font-weight: 400; cursor: pointer; }
.goban .goban-switch:has(input:disabled) { color: var(--muted-foreground); cursor: default; }
.goban .input[type="checkbox"][role="switch"] {
  appearance: none; display: inline-flex; flex-shrink: 0; align-items: center; position: relative;
  width: 32px; height: 18.4px; margin: 0; padding: 0; border: 1px solid transparent; border-radius: 9999px;
  background-color: var(--input); box-shadow: var(--goban-shadow-xs); cursor: pointer; outline: none; transition: background-color .15s, box-shadow .15s;
}
.goban .input[type="checkbox"][role="switch"]::before {
  content: ''; display: block; width: 16px; height: 16px; border-radius: 50%; pointer-events: none;
  background-color: var(--background); box-shadow: 0 1px 2px rgb(0 0 0 / .18); transition: translate .15s;
}
.goban .input[type="checkbox"][role="switch"]:checked { background-color: var(--primary); }
.goban .input[type="checkbox"][role="switch"]:checked::before { translate: calc(100% - 2px) 0; }
.goban .input[type="checkbox"][role="switch"]:focus-visible { border-color: var(--ring); box-shadow: var(--goban-focus-ring); }
.goban .input[type="checkbox"][role="switch"]:disabled { opacity: .5; cursor: default; }

/* Basecoat: alert, for the score */
.goban .alert {
  display: grid; gap: 6px; width: 100%; padding: 12px 14px;
  border: 1px solid var(--border); border-radius: var(--radius-md); background-color: var(--card); color: var(--foreground);
  font-size: 14px; line-height: 1.43;
}
.goban .alert .goban-row { margin-top: 6px; }

/* The board surface */
.goban [role="application"]:focus-visible { outline: 2px solid var(--ring); outline-offset: 3px; border-radius: 6px; }
.goban canvas { border-radius: 6px; }

/* Move tree */
.goban-tree {
  overflow: auto; max-height: 240px; border: 1px solid var(--border); border-radius: var(--radius-md);
  background: var(--muted); outline: none;
}
.goban-tree:focus-visible { border-color: var(--ring); box-shadow: var(--goban-focus-ring); }
.goban-tree .move-graph { position: relative; }
.goban-tree .move-graph svg { position: absolute; inset: 0; pointer-events: none; }
.goban-tree .move-graph path { fill: none; stroke: oklch(0.76 0.01 90); stroke-width: 1.5; }
.goban-tree .move-graph path.active { stroke: var(--primary); stroke-width: 2.5; }
.goban-tree .move-node {
  position: absolute; transform: translate(-50%, -50%); width: 30px; height: 30px;
  display: grid; place-items: center; margin: 0; padding: 0; border: 1px solid oklch(0.72 0.01 90); border-radius: 50%;
  background: #fbfaf6; color: #262821; cursor: pointer; font: 600 11px var(--goban-font); font-variant-numeric: tabular-nums;
}
.goban-tree .move-node.black { background: #1d1f1c; border-color: #1d1f1c; color: #fbfaf6; }
.goban-tree .move-node.root { background: var(--background); border-color: var(--input); color: var(--muted-foreground); }
.goban-tree .move-node[aria-current="step"] { outline: 2px solid var(--primary); outline-offset: 3px; }
.goban-tree .move-node:focus-visible { outline: 2px dashed var(--ring); outline-offset: 4px; }
`;

/** @type {WeakSet<Document>} */
const installed = new WeakSet();

/** Adds the board's stylesheet to a document once. @param {Document} doc */
export function installStyles(doc) {
  if (installed.has(doc)) return;
  installed.add(doc);
  const style = doc.createElement('style');
  style.dataset.goban = '';
  style.textContent = css;
  doc.head.append(style);
}
