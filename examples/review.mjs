import { createBoard } from '../src/index.mjs';
import { createGame, IllegalMoveError } from '../src/game.mjs';
import { MAX_SGF_NODES, parseSgf, replaySgf, SgfError, SgfReplayError } from '../src/sgf.mjs';
import { renderMoveTree } from './move-tree.mjs';

let game;
let root;
let fork;
let labels;
let loadToken = 0;
let record = null;
let recordName = '';

function createSeededGame() {
  const seeded = createGame({ size: 9 });
  const seededLabels = new Map();
  const seededRoot = seeded.getNode().id;
  for (const [x, y] of [[2, 2], [6, 6], [6, 2], [2, 6]]) seeded.play({ x, y });
  const seededFork = seeded.getNode().id;
  for (const [name, line] of [
    ['Main line', [[3, 2], [5, 6], [3, 3]]],
    ['Sharp cut', [[3, 3], [4, 3], [3, 4]]],
  ]) {
    seeded.goTo(seededFork);
    for (const [index, [x, y]] of line.entries()) {
      seeded.play({ x, y });
      if (index === 0) seededLabels.set(seeded.getNode().id, name);
    }
  }
  seeded.goTo(seededFork);
  return { game: seeded, root: seededRoot, fork: seededFork, labels: seededLabels };
}

({ game, root, fork, labels } = createSeededGame());

const status = document.querySelector('#status');
const jump = document.querySelector('#jump');
const tree = document.querySelector('#move-tree');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const addVariation = document.querySelector('#add-variation');
const openSgf = document.querySelector('#open-sgf');
const sgfFile = document.querySelector('#sgf-file');
const saveSgf = document.querySelector('#save-sgf');
const exampleSgf = document.querySelector('#example-sgf');
const comment = document.querySelector('#comment');
let adding = false;

const board = await createBoard(document.querySelector('#board'), {
  coordinates: true,
  label: 'Review Go board',
  onIntersection(point) {
    if (!game || !adding) return;
    const parent = game.getNode();
    try {
      game.play(point);
    } catch (error) {
      if (!(error instanceof IllegalMoveError)) throw error;
      status.textContent = error.message;
      return;
    }
    adding = false;
    const node = game.getNode();
    const existing = parent.children.includes(node.id);
    if (!existing && record) record = record.withMove(parent.id, node.state.lastMove);
    status.textContent = existing ? 'Opened existing continuation.' : 'Variation added.';
    render();
  },
});

previous.addEventListener('click', () => navigate(() => game.previous()));
next.addEventListener('click', () => navigate(() => game.next()));
jump.addEventListener('change', () => navigate(() => game.goTo(Number(jump.value))));
openSgf.addEventListener('click', () => sgfFile.click());
saveSgf.addEventListener('click', downloadSgf);
sgfFile.addEventListener('change', async () => {
  const file = sgfFile.files?.[0];
  sgfFile.value = '';
  if (!file) return;
  await loadSgf(file.name, async () => new Uint8Array(await file.arrayBuffer()));
});
exampleSgf.addEventListener('change', async () => {
  const path = exampleSgf.value;
  if (!path) {
    loadToken += 1;
    return;
  }
  await loadSgf(exampleSgf.selectedOptions[0].textContent, async () => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Could not load example (${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
  }, path.split('/').at(-1));
});
addVariation.addEventListener('click', () => {
  adding = !adding;
  status.textContent = adding ? 'Choose an empty intersection.' : '';
  render();
  if (adding) document.querySelector('#board canvas').focus();
});
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
  if (event.key === 'ArrowLeft') previous.click();
  if (event.key === 'ArrowRight') next.click();
});
render();

function navigate(action) {
  action();
  adding = false;
  status.textContent = '';
  render();
}

async function loadSgf(name, read, filename = name) {
  const token = ++loadToken;
  let parsed;
  try {
    const source = await read();
    if (token !== loadToken) return;
    parsed = parseSgf(source);
  } catch (error) {
    if (token !== loadToken) return;
    status.textContent = `Could not open ${name}: ${error instanceof Error ? error.message : 'invalid SGF'}`;
    return;
  }
  let replay;
  try {
    replay = replaySgf(parsed);
    status.textContent = `Opened ${name}.`;
  } catch (error) {
    if (!(error instanceof SgfReplayError)) throw error;
    status.textContent = `Opened ${name}. Cannot replay: ${error.message}. You can still save the file.`;
  }
  record = parsed;
  recordName = filename;
  game = replay ?? null;
  root = game?.getNode().id ?? null;
  fork = null;
  labels = new Map();
  adding = false;
  render();
}

function downloadSgf() {
  if (!record) return;
  let bytes;
  try {
    bytes = record.toBytes();
  } catch (error) {
    if (!(error instanceof SgfError)) throw error;
    status.textContent = `Could not save ${recordName}: ${error.message}`;
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/x-go-sgf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = /\.sgf$/i.test(recordName) ? recordName : `${recordName}.sgf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function moveLabel(node) {
  const move = node.state.lastMove;
  if (!move) return node.parentId === null ? 'Start' : 'Position';
  const color = move.color === 'black' ? 'Black' : 'White';
  if (move.kind === 'pass') return `${color} passes`;
  return `${color} ${columnLabel(move.point.x)}${node.state.size - move.point.y}`;
}

function columnLabel(x) {
  return 'ABCDEFGHJKLMNOPQRST'.at(x) ?? '?';
}

function nodeLabel(node) {
  const name = node.id === fork ? 'fork' : labels.get(node.id) ?? moveLabel(node);
  return `Move ${node.state.moveNumber} · ${name}`;
}

function branchLabel(node) {
  while (node.parentId !== null) {
    const label = labels.get(node.id);
    if (label) return label;
    const parent = game.getNode(node.parentId);
    if (parent.children.length > 1) return `Variation · ${moveLabel(node)}`;
    node = parent;
  }
  return 'Opening';
}

function render() {
  saveSgf.disabled = !record;
  jump.disabled = !game;
  addVariation.disabled = !game || (record?.nodes.length ?? 0) >= MAX_SGF_NODES;
  if (!game) {
    document.querySelector('.board-wrap').hidden = true;
    document.querySelector('#position-notes').hidden = true;
    document.querySelector('#mode').textContent = 'SGF kept without replay';
    addVariation.setAttribute('aria-pressed', 'false');
    addVariation.classList.remove('active');
    previous.disabled = true;
    next.disabled = true;
    tree.replaceChildren();
    jump.replaceChildren();
    return;
  }
  document.querySelector('.board-wrap').hidden = false;
  document.querySelector('#position-notes').hidden = false;
  const node = game.getNode();
  const { size, stones, next: color, lastMove, moveNumber } = node.state;
  board.render({
    size, stones, lastMove: lastMove?.kind === 'play' ? lastMove.point : undefined,
    interactive: adding, preview: adding ? color : undefined,
    marks: node.id === fork && !adding ? [
      { at: { x: 3, y: 2 }, kind: 'label', text: 'A' },
      { at: { x: 3, y: 3 }, kind: 'label', text: 'B' },
    ] : node.marks,
  });
  document.querySelector('#frame-label').textContent = `Move ${moveNumber} · ${node.id === fork ? 'fork' : moveLabel(node)}`;
  comment.textContent = node.comment ?? '';
  document.querySelector('#move').textContent = moveNumber;
  document.querySelector('#branch-name').textContent = node.id === fork ? 'Fork' : branchLabel(node);
  document.querySelector('#mode').textContent = adding ? 'Adding a variation' : 'Read-only review';
  previous.disabled = node.parentId === null;
  next.disabled = node.children.length === 0;
  addVariation.setAttribute('aria-pressed', String(adding));
  addVariation.classList.toggle('active', adding);

  renderMoveTree(tree, game, root, nodeLabel, id => navigate(() => game.goTo(id)));

  jump.replaceChildren();
  const pending = [{ id: root, depth: 0 }];
  while (pending.length) {
    const { id, depth } = pending.pop();
    const entry = game.getNode(id);
    jump.add(new Option(`${'  '.repeat(depth)}${nodeLabel(entry)}`, String(id)));
    for (const child of [...entry.children].reverse()) pending.push({ id: child, depth: depth + 1 });
  }
  jump.value = String(node.id);
}
