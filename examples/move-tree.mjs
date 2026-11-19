const step = 46;
const inset = 24;
const svg = 'http://www.w3.org/2000/svg';

/** @import { Game, GameNode, NodeId } from '../src/game.mjs' */

/**
 * @param {HTMLElement} container
 * @param {Game} game
 * @param {NodeId} root
 * @param {(node: GameNode) => string} describe
 * @param {(id: NodeId) => void} select
 */
export function renderMoveTree(container, game, root, describe, select) {
  const cursor = game.getNode();
  const active = new Set();
  for (let id = /** @type {NodeId|null} */ (cursor.id); id !== null; id = game.getNode(id).parentId) active.add(id);

  const { entries, width, height } = layout(game, root);
  const graph = document.createElement('div');
  graph.className = 'move-graph';
  graph.style.width = `${width}px`;
  graph.style.height = `${height}px`;
  const edges = document.createElementNS(svg, 'svg');
  edges.setAttribute('width', String(width));
  edges.setAttribute('height', String(height));
  edges.setAttribute('aria-hidden', 'true');
  graph.append(edges);

  /** @type {HTMLButtonElement|undefined} */
  let selected;
  for (const { node, x, y, from } of entries) {
    if (from) {
      const edge = document.createElementNS(svg, 'path');
      edge.setAttribute('d', `M ${from.x} ${from.y} H ${from.x + 16} L ${x} ${y}`);
      edge.classList.toggle('active', active.has(node.id));
      edges.append(edge);
    }
    const move = node.state.lastMove;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `move-node ${move?.color ?? 'root'}`;
    button.style.left = `${x}px`;
    button.style.top = `${y}px`;
    button.textContent = move?.kind === 'pass' ? 'P' : String(node.state.moveNumber);
    button.title = describe(node);
    button.setAttribute('aria-label', button.title);
    if (node.id === cursor.id) {
      button.setAttribute('aria-current', 'step');
      selected = button;
    }
    button.addEventListener('click', () => select(node.id));
    graph.append(button);
  }
  const hadFocus = container.contains(document.activeElement) && document.activeElement !== container;
  container.replaceChildren(graph);
  if (!selected) return;
  if (hadFocus) selected.focus({ preventScroll: true });
  container.scrollLeft = reveal(container.scrollLeft, container.clientWidth, selected.offsetLeft);
  container.scrollTop = reveal(container.scrollTop, container.clientHeight, selected.offsetTop);
}

/** @param {Game} game @param {NodeId} root */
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
  return Math.min(Math.max(scroll, center + 20 - size), center - 20);
}
