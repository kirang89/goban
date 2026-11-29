// Styles for the board's built-in controls. The controls use Basecoat's markup and class names
// (basecoatui.com, MIT, © 2025 Ronan Berder), and the rules below are the parts of Basecoat's
// default (Vega) style that the board uses, rewritten as plain CSS. Basecoat's own stylesheet
// isn't loaded: it brings Tailwind's page-wide reset and :root tokens, which would restyle the
// host page. Here every rule and token is scoped under .goban, so the host page and the board
// don't collide and the host doesn't need to add anything. Layout follows the board's container,
// not the window, so a review board in a narrow column stacks its sidebar under the board.

const css = `
.goban {
  /* Basecoat theme tokens: a warm stone neutral with the board's deep green as primary. */
  --radius: 10px;
  --background: oklch(1 0 0);
  --foreground: oklch(0.21 0.008 120);
  --primary: oklch(0.33 0.035 155);
  --primary-foreground: oklch(0.985 0.002 100);
  --muted: oklch(0.945 0.006 85);
  --muted-foreground: oklch(0.52 0.012 90);
  --border: oklch(0.88 0.008 85);
  --input: oklch(0.88 0.008 85);
  --ring: oklch(0.6 0.05 150);
  --destructive: oklch(0.55 0.17 32);
  --radius-md: calc(var(--radius) - 2px);
  --goban-control: 36px;
  --goban-stone-black: #1d1f1c;
  --goban-stone-white: #fbfaf6;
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

/* Layout: the board alone in play mode; review mode adds a sidebar beside it, or under it when narrow. */
.goban-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 28px; align-items: start; }
.goban[data-mode="review"] .goban-layout { grid-template-columns: minmax(0, 1fr) minmax(240px, 300px); }
@container goban (max-width: 760px) {
  .goban[data-mode="review"] .goban-layout { grid-template-columns: minmax(0, 1fr); gap: 20px; }
}
.goban-main { display: grid; gap: 10px; min-width: 0; }
/*
 * The realistic style fills whatever height the container gives the board: the board keeps its
 * framing and the table reaches every edge. Without a set height, the percentages fall back to auto
 * and the board takes its usual shape. The classic style lays out as always.
 */
.goban[data-style="realistic"], .goban[data-style="realistic"] .goban-layout { height: 100%; }
.goban[data-style="realistic"] .goban-layout { grid-template-rows: minmax(0, 1fr); }
/* The board's box takes the given height with its aspect ratio, which would otherwise set a minimum
   width wider than a narrow container: the column and the group keep to the container's width. */
.goban[data-style="realistic"] .goban-main { height: 100%; grid-template-rows: minmax(0, 1fr); grid-template-columns: minmax(0, 1fr); }
.goban[data-style="realistic"] .goban-main > [role="group"],
.goban[data-style="realistic"] .goban-main > [role="group"] > [role="application"] { height: 100%; min-height: 0; min-width: 0; }
.goban-side { display: grid; gap: 18px; min-width: 0; }
.goban-section { display: grid; gap: 12px; padding-top: 18px; border-top: 1px solid var(--border); }
.goban-section:first-child { padding-top: 0; border-top: 0; }
.goban-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.goban-field { display: grid; gap: 8px; min-width: 0; }
.goban-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* Under the board: navigation, then one quiet status line that is only there when it has something to say. */
.goban-steps { display: flex; align-items: center; gap: 10px; }
.goban-steps output { flex: 1; text-align: center; color: var(--muted-foreground); font-size: 13px; font-variant-numeric: tabular-nums; }
.goban-info { margin: 0; text-align: center; font-size: 13px; line-height: 1.43; font-variant-numeric: tabular-nums; }
.goban-info:has(> .goban-score-line:empty):has(> .goban-message:empty) { display: none; }
.goban-score-line { color: var(--foreground); font-weight: 500; }
.goban-message { color: var(--destructive); }
/* A refused click's reason takes the line for a moment; the count comes back with the next move. */
.goban-info:has(> .goban-message:not(:empty)) > .goban-score-line { display: none; }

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
.goban .btn[data-size="icon"] { width: var(--goban-control); padding: 0; }
.goban .btn svg { flex-shrink: 0; pointer-events: none; }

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

/* Basecoat: textarea */
.goban .textarea {
  display: block; width: 100%; min-width: 0; min-height: 72px; margin: 0; padding: 8px 10px; resize: vertical;
  border: 1px solid var(--input); border-radius: var(--radius-md); background-color: var(--background); color: var(--foreground);
  box-shadow: var(--goban-shadow-xs); font: 400 14px/1.43 var(--goban-font); outline: none; transition: border-color .15s, box-shadow .15s;
}
.goban .textarea:focus-visible { border-color: var(--ring); box-shadow: var(--goban-focus-ring); }

/* The board surface */
.goban [role="application"] { border-radius: var(--radius-md); outline: none; }
.goban [role="application"]:focus-visible { box-shadow: var(--goban-focus-ring); }
.goban canvas { border-radius: var(--radius-md); }

/* Move tree: a bordered field like the others, stones as small stones, the current path in primary. */
.goban-tree {
  overflow: auto; max-height: 220px; border: 1px solid var(--input); border-radius: var(--radius-md);
  background: var(--background); box-shadow: var(--goban-shadow-xs); outline: none; transition: border-color .15s, box-shadow .15s;
}
.goban-tree:focus-visible { border-color: var(--ring); box-shadow: var(--goban-focus-ring); }
.goban-tree .move-graph { position: relative; }
.goban-tree .move-graph svg { position: absolute; inset: 0; pointer-events: none; }
.goban-tree .move-graph path { fill: none; stroke: var(--border); stroke-width: 1.5; stroke-linejoin: round; }
.goban-tree .move-graph path.active { stroke: var(--primary); stroke-width: 2; }
.goban-tree .move-node {
  position: absolute; transform: translate(-50%, -50%); width: 28px; height: 28px;
  display: grid; place-items: center; margin: 0; padding: 0; border: 1px solid var(--input); border-radius: 50%;
  background: var(--goban-stone-white); color: var(--goban-stone-black); box-shadow: var(--goban-shadow-xs);
  cursor: pointer; outline: none; font: 600 11px/1 var(--goban-font); font-variant-numeric: tabular-nums;
  transition: box-shadow .15s;
}
.goban-tree .move-node.black { background: var(--goban-stone-black); border-color: var(--goban-stone-black); color: var(--goban-stone-white); }
.goban-tree .move-node.root { background: var(--muted); color: var(--muted-foreground); }
.goban-tree .move-node[aria-current="step"] { box-shadow: 0 0 0 2px var(--background), 0 0 0 4px var(--primary); }
.goban-tree .move-node:focus-visible { box-shadow: var(--goban-focus-ring); }
.goban-tree .move-node[aria-current="step"]:focus-visible { box-shadow: 0 0 0 2px var(--background), 0 0 0 4px var(--primary), 0 0 0 7px color-mix(in oklab, var(--ring) 50%, transparent); }
`;

/** @type {WeakSet<Document>} */
const installed = new WeakSet();

/** Adds the board's stylesheet to a document once. @param {Document} doc */
export function installStyles(doc) {
  if (installed.has(doc)) { return; }
  installed.add(doc);
  const style = doc.createElement('style');
  style.dataset.goban = '';
  style.textContent = css;
  doc.head.append(style);
}
