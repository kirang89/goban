// Styles for the board's built-in controls. Everything is scoped under .goban and uses goban-
// class names, so the host page's CSS and the board's don't collide. Layout follows the board's
// container, not the window, so a board in a narrow column stacks its controls under the board.

const css = `
.goban {
  --goban-ink: #1e211d;
  --goban-muted: #6f7469;
  --goban-line: #d6d2c6;
  --goban-field: #ffffff;
  --goban-track: #e6e2d7;
  --goban-accent: #26392f;
  --goban-accent-hover: #34503f;
  --goban-focus: #b0742c;
  --goban-height: 34px;
  --goban-radius: 8px;
  container: goban / inline-size;
  color: var(--goban-ink);
  font: 400 14px/1.4 system-ui, sans-serif;
}
.goban *, .goban *::before, .goban *::after { box-sizing: border-box; }
.goban-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 300px); gap: 24px; align-items: start; }
@container goban (max-width: 760px) {
  .goban-layout { grid-template-columns: minmax(0, 1fr); gap: 18px; }
}
.goban-main { display: grid; gap: 10px; min-width: 0; }
.goban-side { display: grid; gap: 16px; min-width: 0; }
.goban-section { display: grid; gap: 10px; padding-top: 14px; border-top: 1px solid var(--goban-line); }
.goban-section:first-child { padding-top: 0; border-top: 0; }
.goban-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.goban-status { margin: 0; font-weight: 600; font-size: 15px; }
.goban-captures { color: var(--goban-muted); font-size: 13px; }
.goban-message { margin: 0; min-height: 1.2em; color: #8b4b31; font-size: 13px; }
.goban-score { display: grid; gap: 8px; padding: 10px 12px; border-radius: var(--goban-radius); background: #eeece4; }
.goban-score[hidden] { display: none; }
.goban-score-line { margin: 0; font-weight: 600; font-size: 13px; }
.goban-hint { margin: 0; color: var(--goban-muted); font-size: 12px; }
.goban-hint[hidden], .goban-btn[hidden] { display: none; }
.goban-number {
  width: 72px; height: var(--goban-height); padding: 0 8px; border: 1px solid var(--goban-line); border-radius: var(--goban-radius);
  background: var(--goban-field); color: var(--goban-ink); font: 500 13px system-ui, sans-serif;
}
.goban-inline-field { display: inline-flex; align-items: center; gap: 6px; color: var(--goban-muted); font-size: 13px; }
.goban-inline-field .goban-number { width: 64px; }
.goban-number:focus-visible { outline: 2px solid var(--goban-focus); outline-offset: 2px; }
.goban-message:empty { display: none; }
.goban-steps { display: flex; align-items: center; gap: 10px; }
.goban-steps output { flex: 1; text-align: center; font: 500 12px ui-monospace, monospace; color: var(--goban-muted); }
.goban-label { font: 600 11px/1 system-ui, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: var(--goban-muted); }
.goban-field { display: grid; gap: 6px; min-width: 0; }
.goban-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.goban-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: var(--goban-height); padding: 0 14px;
  border: 1px solid var(--goban-line); border-radius: var(--goban-radius);
  background: var(--goban-field); color: var(--goban-ink);
  font: 500 13px/1 system-ui, sans-serif; cursor: pointer;
}
.goban-btn:hover:not(:disabled) { border-color: #b9b4a6; background: #faf9f5; }
.goban-btn:disabled { opacity: .45; cursor: default; }
.goban-btn.goban-primary { border-color: var(--goban-accent); background: var(--goban-accent); color: #fff; }
.goban-btn.goban-primary:hover:not(:disabled) { border-color: var(--goban-accent-hover); background: var(--goban-accent-hover); }
.goban-btn.goban-icon { width: var(--goban-height); padding: 0; font-size: 16px; }

.goban-segmented { display: flex; padding: 3px; gap: 2px; border-radius: calc(var(--goban-radius) + 1px); background: var(--goban-track); }
.goban-segmented label { position: relative; display: flex; flex: 1; }
.goban-segmented input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
.goban-segmented span {
  flex: 1; display: grid; place-items: center; height: calc(var(--goban-height) - 6px); padding: 0 8px;
  border-radius: 6px; color: var(--goban-muted); font: 500 13px/1 system-ui, sans-serif; white-space: nowrap;
}
.goban-segmented label:hover span { color: var(--goban-ink); }
.goban-segmented input:checked + span { background: var(--goban-field); color: var(--goban-ink); box-shadow: 0 1px 2px #0000001f, 0 0 0 1px #0000000d; }
.goban-segmented:has(input:disabled) { opacity: .5; }
.goban-segmented input:disabled { cursor: default; }
.goban-segmented input:focus-visible + span { outline: 2px solid var(--goban-focus); outline-offset: 1px; }

.goban-switch { display: inline-flex; align-items: center; gap: 10px; min-height: var(--goban-height); cursor: pointer; font: 500 13px system-ui, sans-serif; }
.goban-switch input {
  appearance: none; flex: none; position: relative; margin: 0; width: 32px; height: 18px;
  border-radius: 9px; background: #c9c4b7; cursor: pointer;
}
.goban-switch input::after {
  content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px;
  border-radius: 50%; background: #fff; box-shadow: 0 1px 2px #0003; transition: transform .15s;
}
.goban-switch input:checked { background: var(--goban-accent); }
.goban-switch input:checked::after { transform: translateX(14px); }
.goban-switch input:disabled { opacity: .5; cursor: default; }

.goban-select {
  height: var(--goban-height); padding: 0 28px 0 10px; border: 1px solid var(--goban-line); border-radius: var(--goban-radius);
  background: var(--goban-field) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%236f7469' stroke-width='1.5'/%3E%3C/svg%3E") no-repeat right 10px center;
  color: var(--goban-ink); font: 500 13px system-ui, sans-serif; appearance: none; cursor: pointer;
}
.goban-comment {
  width: 100%; min-height: 72px; padding: 8px 10px; resize: vertical;
  border: 1px solid var(--goban-line); border-radius: var(--goban-radius); background: var(--goban-field);
  color: var(--goban-ink); font: 400 13px/1.45 system-ui, sans-serif;
}
.goban-btn:focus-visible, .goban-select:focus-visible, .goban-switch input:focus-visible, .goban-comment:focus-visible,
.goban [role="application"]:focus-visible {
  outline: 2px solid var(--goban-focus); outline-offset: 2px;
}
.goban canvas { border-radius: 6px; }

.goban-tree { overflow: auto; max-height: 240px; border: 1px solid var(--goban-line); border-radius: var(--goban-radius); background: #eeece4; }
.goban-tree .move-graph { position: relative; }
.goban-tree .move-graph svg { position: absolute; inset: 0; pointer-events: none; }
.goban-tree .move-graph path { fill: none; stroke: #a5a18e; stroke-width: 1.5; }
.goban-tree .move-graph path.active { stroke: #536955; stroke-width: 2.5; }
.goban-tree .move-node {
  position: absolute; transform: translate(-50%, -50%); width: 30px; height: 30px;
  display: grid; place-items: center; padding: 0; border: 1px solid #aba698; border-radius: 50%;
  background: #fffdf5; color: #262821; cursor: pointer; font: 600 11px system-ui, sans-serif; font-variant-numeric: tabular-nums;
}
.goban-tree .move-node.black { background: #2c302a; border-color: #2c302a; color: #fffdf5; }
.goban-tree .move-node.root { background: #e0ddd0; }
.goban-tree .move-node[aria-current="step"] { outline: 2px solid #5a765a; outline-offset: 3px; }
.goban-tree .move-node:focus-visible { outline: 2px dashed var(--goban-focus); outline-offset: 4px; }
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
