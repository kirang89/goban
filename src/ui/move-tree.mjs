// Nodes are 28px across, 40px apart, with room around the edge for the current-move ring.
const step = 40;
const inset = 22;
const svg = 'http://www.w3.org/2000/svg';

/** @import { Engine, EngineNode, NodeId } from '../engine.mjs' */

/**
 * @typedef {{
 *   buttons: Map<NodeId, HTMLButtonElement>,
 *   edges: Map<NodeId, SVGPathElement>,
 *   active: Set<NodeId>,
 *   selected?: HTMLButtonElement,
 * }} DrawnTree
 */

/** @type {WeakMap<HTMLElement, DrawnTree>} */
const drawn = new WeakMap();

/**
 * Draws every node of the tree, then marks the current position. Call this when
 * the tree's shape or labels change; use markMoveTree when only the cursor moved.
 * @param {HTMLElement} container
 * @param {Engine} game
 * @param {NodeId} root
 * @param {(node: EngineNode) => string} describe
 * @param {(id: NodeId) => void} select
 */
export function renderMoveTree(container, game, root, describe, select) {
  const { entries, width, height } = layout(game, root);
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
  const tree = { buttons: new Map(), edges: new Map(), active: new Set() };
  for (const { node, x, y, from } of entries) {
    if (from) {
      const edge = doc.createElementNS(svg, 'path');
      edge.setAttribute('d', `M ${from.x} ${from.y} H ${from.x + 14} L ${x} ${y}`);
      edges.append(edge);
      tree.edges.set(node.id, edge);
    }
    const move = node.state.lastMove;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = `move-node ${move?.color ?? 'root'}`;
    button.style.left = `${x}px`;
    button.style.top = `${y}px`;
    button.textContent = move?.kind === 'pass' ? 'P' : String(node.state.moveNumber);
    button.title = describe(node);
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', () => select(node.id));
    graph.append(button);
    tree.buttons.set(node.id, button);
  }
  const hadFocus = hasFocusWithin(container);
  container.replaceChildren(graph);
  drawn.set(container, tree);
  mark(container, tree, game, hadFocus);
}

/**
 * Moves the current-position marks of a tree drawn by renderMoveTree.
 * @param {HTMLElement} container
 * @param {Engine} game
 */
export function markMoveTree(container, game) {
  const tree = drawn.get(container);
  if (tree) mark(container, tree, game, hasFocusWithin(container));
}

/** @param {HTMLElement} container */
function hasFocusWithin(container) {
  const active = container.ownerDocument.activeElement;
  return container.contains(active) && active !== container;
}

/** @param {HTMLElement} container @param {DrawnTree} tree @param {Engine} game @param {boolean} hadFocus */
function mark(container, tree, game, hadFocus) {
  const cursor = game.getNode();
  /** @type {Set<NodeId>} */
  const active = new Set();
  for (let id = /** @type {NodeId|null} */ (cursor.id); id !== null; id = game.getNode(id).parentId) active.add(id);
  for (const id of tree.active) if (!active.has(id)) tree.edges.get(id)?.classList.remove('active');
  for (const id of active) if (!tree.active.has(id)) tree.edges.get(id)?.classList.add('active');
  tree.active = active;

  tree.selected?.removeAttribute('aria-current');
  const selected = tree.buttons.get(cursor.id);
  tree.selected = selected;
  if (!selected) return;
  selected.setAttribute('aria-current', 'step');
  if (hadFocus) selected.focus({ preventScroll: true });
  container.scrollLeft = reveal(container.scrollLeft, container.clientWidth, selected.offsetLeft);
  container.scrollTop = reveal(container.scrollTop, container.clientHeight, selected.offsetTop);
}

/** @param {Engine} game @param {NodeId} root */
function layout(game, root) {
  /** @type {{id:NodeId, column:number, lane:number|null, from?:{x:number,y:number}}[]} */
  const pending = [{ id: root, column: 0, lane: 0 }];
  const entries = [];
  let lastColumn = 0;
  let lastLane = 0;
  while (pending.length) {
    const entry = pending.pop();
    if (!entry) break;
    const { id, column, lane: assigned, from } = entry;
    const node = game.getNode(id);
    const lane = assigned ?? ++lastLane;
    const x = inset + column * step;
    const y = inset + lane * step;
    entries.push({ node, x, y, from });
    lastColumn = Math.max(lastColumn, column);
    for (let i = node.children.length - 1; i >= 0; i--) {
      pending.push({ id: node.children[i], column: column + 1, lane: i === 0 ? lane : null, from: { x, y } });
    }
  }
  return { entries, width: inset * 2 + lastColumn * step, height: inset * 2 + lastLane * step };
}

/** @param {number} scroll @param {number} size @param {number} center */
function reveal(scroll, size, center) {
  return Math.min(Math.max(scroll, center + inset - size), center - inset);
}
