// Nodes are 28px across, 40px apart, with room around the edge for the current-move ring.
const step = 40;
const inset = 22;
const svg = 'http://www.w3.org/2000/svg';

/** @import { Game, MoveId, MoveSummary } from '../game.mjs' */

/**
 * @typedef {{
 *   buttons: Map<MoveId, HTMLButtonElement>,
 *   edges: Map<MoveId, SVGPathElement>,
 *   parents: Map<MoveId, MoveId|null>,
 *   active: Set<MoveId>,
 *   selected?: HTMLButtonElement,
 * }} DrawnTree
 */

/** @type {WeakMap<HTMLElement, DrawnTree>} */
const drawn = new WeakMap();

/**
 * Draws every move of the game's record, then marks the move being viewed. Call this when the
 * record's moves change; use markMoveTree when only the move being viewed changed.
 * @param {HTMLElement} container
 * @param {Game} game
 * @param {(move: MoveSummary) => string} describe
 * @param {(id: MoveId) => void} select
 */
export function renderMoveTree(container, game, describe, select) {
  const { entries, width, height } = layout(game.moves);
  const doc = container.ownerDocument;
  const graph = doc.createElement('div');
  graph.className = 'move-graph';
  graph.style.width = `${width}px`;
  graph.style.height = `${height}px`;
  const edges = doc.createElementNS(svg, 'svg');
  edges.setAttribute('width', String(width));
  edges.setAttribute('height', String(height));
  edges.setAttribute('aria-hidden', 'true');
  graph.append(edges);

  /** @type {DrawnTree} */
  const tree = { buttons: new Map(), edges: new Map(), parents: new Map(), active: new Set() };
  for (const { summary, x, y, from } of entries) {
    tree.parents.set(summary.id, summary.parentId);
    if (from) {
      const edge = doc.createElementNS(svg, 'path');
      edge.setAttribute('d', `M ${from.x} ${from.y} H ${from.x + 14} L ${x} ${y}`);
      edges.append(edge);
      tree.edges.set(summary.id, edge);
    }
    const { move } = summary;
    // oxlint-disable-next-line react/button-has-type -- The type is set on the next line; the rule only sees JSX-style attributes.
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = `move-node ${move?.color ?? 'root'}`;
    button.style.left = `${x}px`;
    button.style.top = `${y}px`;
    button.textContent = move?.kind === 'pass' ? 'P' : String(summary.moveNumber);
    button.title = describe(summary);
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', () => select(summary.id));
    graph.append(button);
    tree.buttons.set(summary.id, button);
  }
  const hadFocus = hasFocusWithin(container);
  container.replaceChildren(graph);
  drawn.set(container, tree);
  mark(container, tree, game, hadFocus);
}

/**
 * Moves the current-move marks of a tree drawn by renderMoveTree.
 * @param {HTMLElement} container
 * @param {Game} game
 */
export function markMoveTree(container, game) {
  const tree = drawn.get(container);
  if (tree) { mark(container, tree, game, hasFocusWithin(container)); }
}

/** @param {HTMLElement} container */
function hasFocusWithin(container) {
  const active = container.ownerDocument.activeElement;
  return container.contains(active) && active !== container;
}

/** @param {HTMLElement} container @param {DrawnTree} tree @param {Game} game @param {boolean} hadFocus */
function mark(container, tree, game, hadFocus) {
  /** @type {Set<MoveId>} */
  const active = new Set();
  for (let id = /** @type {MoveId|null|undefined} */ (game.current.id); id; id = tree.parents.get(id)) { active.add(id); }
  for (const id of tree.active) { if (!active.has(id)) { tree.edges.get(id)?.classList.remove('active'); } }
  for (const id of active) { if (!tree.active.has(id)) { tree.edges.get(id)?.classList.add('active'); } }
  tree.active = active;

  tree.selected?.removeAttribute('aria-current');
  const selected = tree.buttons.get(game.current.id);
  tree.selected = selected;
  if (!selected) { return; }
  selected.setAttribute('aria-current', 'step');
  if (hadFocus) { selected.focus({ preventScroll: true }); }
  container.scrollLeft = reveal(container.scrollLeft, container.clientWidth, selected.offsetLeft);
  container.scrollTop = reveal(container.scrollTop, container.clientHeight, selected.offsetTop);
}

/** @param {readonly MoveSummary[]} moves */
function layout(moves) {
  /** @type {Map<MoveId, MoveSummary[]>} */
  const children = new Map();
  for (const summary of moves) {
    if (summary.parentId === null) { continue; }
    const list = children.get(summary.parentId);
    if (list) { list.push(summary); }
    else { children.set(summary.parentId, [summary]); }
  }
  /** @type {{ summary: MoveSummary, column: number, lane: number|null, from?: { x: number, y: number } }[]} */
  const pending = [{ summary: moves[0], column: 0, lane: 0 }];
  const entries = [];
  let lastColumn = 0;
  let lastLane = 0;
  while (pending.length) {
    const entry = pending.pop();
    if (!entry) { break; }
    const { summary, column, lane: assigned, from } = entry;
    const lane = assigned ?? ++lastLane;
    const x = inset + column * step;
    const y = inset + lane * step;
    entries.push({ summary, x, y, from });
    lastColumn = Math.max(lastColumn, column);
    const next = children.get(summary.id) ?? [];
    for (let i = next.length - 1; i >= 0; i--) {
      pending.push({ summary: next[i], column: column + 1, lane: i === 0 ? lane : null, from: { x, y } });
    }
  }
  return { entries, width: inset * 2 + lastColumn * step, height: inset * 2 + lastLane * step };
}

/** @param {number} scroll @param {number} size @param {number} center */
function reveal(scroll, size, center) {
  return Math.min(Math.max(scroll, center + inset - size), center - inset);
}
