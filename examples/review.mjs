import { createBoard } from '../src/index.mjs';
import { addBoardControls, initial } from './board-controls.mjs';
import { IllegalMoveError } from '../src/game.mjs';
import { MAX_SGF_NODES, parseSgf, replaySgf, SgfError, SgfReplayError } from '../src/sgf.mjs';
import { markMoveTree, renderMoveTree } from './move-tree.mjs';

let record = parseSgf('(;FF[4]GM[1]SZ[9];B[cc];W[gg];B[gc];W[cg](;B[dc];W[fg];B[dd])(;B[dd];W[ed];B[de]))');
let recordName = 'review-study.sgf';
let game = replaySgf(record);
let root = game.getNode().id;
let fork = 4;
const { children: [main, cut] } = game.goTo(fork);
let labels = new Map([[main, 'Main line'], [cut, 'Sharp cut']]);
let loadToken = 0;
// The game the move tree and jump list were last drawn for. Loading a file or
// editing a comment replaces the game; adding a variation clears this.
let drawnGame = null;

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
const editComment = document.querySelector('#edit-comment');
const commentDialog = document.querySelector('#comment-dialog');
const commentText = document.querySelector('#comment-text');
const commentError = document.querySelector('#comment-error');
let adding = false;
/** @type {ReturnType<typeof addBoardControls>|undefined} */
let controls;

const board = await createBoard(document.querySelector('#board'), {
  coordinates: initial.coordinates, stats: initial.stats,
  label: 'Review Go board',
  style: initial.style,
  view: initial.view,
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
    if (!existing) {
      record = record.withMove(parent.id, node.state.lastMove);
      drawnGame = null;
    }
    status.textContent = existing ? 'Opened existing continuation.' : 'Variation added.';
    render();
  },
});

previous.addEventListener('click', () => navigate(() => game.previous()));
next.addEventListener('click', () => navigate(() => game.next()));
jump.addEventListener('change', () => navigate(() => game.goTo(Number(jump.value))));
openSgf.addEventListener('click', () => sgfFile.click());
saveSgf.addEventListener('click', downloadSgf);
editComment.addEventListener('click', () => {
  const node = game.getNode();
  adding = false;
  render();
  document.querySelector('#comment-title').textContent = editComment.textContent;
  document.querySelector('#comment-target').textContent = `Move ${node.state.moveNumber} · ${moveLabel(node)}`;
  commentText.value = node.comment ?? '';
  commentError.textContent = '';
  commentDialog.showModal();
});
document.querySelector('#cancel-comment').addEventListener('click', () => commentDialog.close());
document.querySelector('#comment-form').addEventListener('submit', event => {
  event.preventDefault();
  const { id } = game.getNode();
  try {
    const updated = record.withComment(id, commentText.value);
    if (updated !== record) {
      // Rebuild the replay from the edited SGF; node indices and the cursor stay the same.
      const replay = replaySgf(updated);
      replay.goTo(id);
      record = updated;
      game = replay;
      status.textContent = 'Comment updated. Use Save SGF to download your changes.';
      render();
    }
    commentDialog.close();
  } catch (error) {
    if (!(error instanceof SgfError)) throw error;
    commentError.textContent = error.message;
  }
});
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
  if (adding) document.querySelector('#board [role="application"]').focus();
});
window.addEventListener('keydown', event => {
  if (commentDialog.open || event.defaultPrevented || ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
  if (event.key === 'ArrowLeft') previous.click();
  if (event.key === 'ArrowRight') next.click();
});
render();
controls = addBoardControls(document.querySelector('.review-tools'), [board], { stacked: true, background: initial.background === 'light' || initial.background === 'transparent' ? initial.background : 'dark', onBackground: render });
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
  const { decoding } = parsed;
  // Say when the declared character set could not be used, so garbled names have an explanation.
  const decoded = decoding?.fallback
    ? ` Its declared character set, ${decoding.declared}, could not be used, so it was read as ${decoding.encoding.toUpperCase()}. Names and comments may show the wrong characters.`
    : '';
  try {
    replay = replaySgf(parsed);
    status.textContent = `Opened ${name}.${decoded}`;
  } catch (error) {
    if (!(error instanceof SgfReplayError)) throw error;
    status.textContent = `Opened ${name}.${decoded} Cannot replay: ${error.message}. You can still save the file.`;
  }
  if (commentDialog.open) commentDialog.close();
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
  saveSgf.disabled = false;
  jump.disabled = !game;
  addVariation.disabled = !game || record.nodes.length >= MAX_SGF_NODES;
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
    drawnGame = null;
    return;
  }
  document.querySelector('.board-wrap').hidden = false;
  document.querySelector('#position-notes').hidden = false;
  const node = game.getNode();
  const { size, stones, next: color, lastMove, moveNumber } = node.state;
  board.render({
    size, stones, lastMove: lastMove?.kind === 'play' ? lastMove.point : undefined,
    interactive: adding, preview: adding ? color : undefined,
    background: controls?.background === 'light' || controls?.background === 'transparent' ? controls.background : 'dark',
    marks: node.id === fork && !adding ? [
      { at: { x: 3, y: 2 }, kind: 'label', text: 'A' },
      { at: { x: 3, y: 3 }, kind: 'label', text: 'B' },
    ] : node.marks,
  });
  document.querySelector('#frame-label').textContent = `Move ${moveNumber} · ${node.id === fork ? 'fork' : moveLabel(node)}`;
  comment.textContent = node.comment ?? '';
  comment.hidden = !node.comment;
  editComment.textContent = node.comment ? 'Edit comment' : 'Add comment';
  document.querySelector('#move').textContent = moveNumber;
  document.querySelector('#branch-name').textContent = node.id === fork ? 'Fork' : branchLabel(node);
  document.querySelector('#mode').textContent = adding ? 'Adding a variation' : 'Read-only review';
  previous.disabled = node.parentId === null;
  next.disabled = node.children.length === 0;
  addVariation.setAttribute('aria-pressed', String(adding));
  addVariation.classList.toggle('active', adding);

  if (drawnGame === game) {
    // Only the cursor moved: rebuilding every node would make each step cost
    // time in proportion to the length of the game.
    markMoveTree(tree, game);
  } else {
    renderMoveTree(tree, game, root, nodeLabel, id => navigate(() => game.goTo(id)));
    jump.replaceChildren();
    const pending = [{ id: root, depth: 0 }];
    while (pending.length) {
      const { id, depth } = pending.pop();
      const entry = game.getNode(id);
      jump.add(new Option(`${'  '.repeat(depth)}${nodeLabel(entry)}`, String(id)));
      // Indent per variation, not per move: on a long main line, per-move indents
      // grow every label with the move number and make each render quadratic.
      for (let i = entry.children.length - 1; i >= 0; i--) {
        pending.push({ id: entry.children[i], depth: i === 0 ? depth : depth + 1 });
      }
    }
    drawnGame = game;
  }
  jump.value = String(node.id);
}
