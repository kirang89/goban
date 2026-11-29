// The patterns the guides teach for carrying a game on: storing and replaying moves (docs/guide/games.md,
// wrapped in helpers here), a server that keeps them (without-a-board.md, as written), and pages
// that send moves to it from a controlled board (controlled.md, as written).
// oxlint-disable curly -- The guides' code is copied as written, and they leave out braces.
import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, newGame, setMode } from '../src/game.mjs';

const MOVES = new Set(['play', 'pass', 'resign', 'markGroup', 'acceptScore', 'resumePlay']);
const at = (x, y) => ({ x, y });

/** games.md: keep a game and the moves that changed it. */
function recorder(options) {
  const actions = [];
  let game = newGame(options);
  const act = action => {
    const changesGame = game.mode === 'play' && MOVES.has(action.type);
    const result = apply(game, action);
    if (result.ok) {
      game = result.game;
      if (changesGame) { actions.push(action); }
    }
    return result;
  };
  return { act, actions, get game() { return game; } };
}

/** games.md: the same game again, from its options and moves. */
function replay(options, actions) {
  let again = newGame(options);
  for (const action of actions) {
    const result = apply(again, action);
    if (!result.ok) { throw new Error(`Stored game doesn't replay: ${result.error.message}`); }
    again = result.game;
  }
  return again;
}

/** The main line's moves, without their IDs: from the start, each move's first continuation. */
function mainLine(game) {
  const first = new Map();
  for (const m of game.moves) { if (m.parentId !== null && !first.has(m.parentId)) { first.set(m.parentId, m); } }
  const line = [];
  for (let m = first.get(game.moves[0].id); m; m = first.get(m.id)) { line.push(m.move); }
  return line;
}

test('a stored game replays with its moves, through navigation, review and scoring', () => {
  const options = { size: 9 };
  const kept = recorder(options);
  const { act } = kept;
  // Play, look back, review with a variation, marks and a comment, then play on and score.
  for (const point of [at(2, 2), at(6, 6), at(2, 6)]) { assert.ok(act({ type: 'play', point }).ok); }
  act({ type: 'previousMove' });
  act({ type: 'nextMove' });
  act({ type: 'setMode', mode: 'review' });
  act({ type: 'goToMove', move: kept.game.moves[1].id });
  assert.ok(act({ type: 'play', point: at(4, 4) }).ok);
  act({ type: 'markPoint', point: at(4, 4), shape: 'circle' });
  act({ type: 'setComment', text: 'What if?' });
  act({ type: 'setMode', mode: 'play' });
  for (const action of [{ type: 'play', point: at(6, 2) }, { type: 'pass' }, { type: 'pass' }]) { assert.ok(act(action).ok); }
  assert.ok(act({ type: 'markGroup', point: at(6, 6), status: 'dead' }).ok);
  assert.ok(act({ type: 'acceptScore' }).ok);
  assert.deepEqual(kept.actions.map(a => a.type), ['play', 'play', 'play', 'play', 'pass', 'pass', 'markGroup', 'acceptScore']);
  // Stored or sent as JSON, and read back.
  const stored = JSON.stringify(kept.actions);
  const again = replay(options, JSON.parse(stored));
  for (const key of ['moveNumber', 'toPlay', 'phase', 'prisoners', 'score', 'stones']) {
    assert.deepEqual(again[key], kept.game[key], key);
  }
  assert.deepEqual(mainLine(again), mainLine(kept.game));
  assert.equal(again.moves.length, mainLine(again).length + 1, 'review’s variation came along');
});

test('a server keeps a game as its moves, and refuses anything but moves', () => {
  // without-a-board.md: handleMove as written, with save() keeping what it's given.
  let saved = { options: { size: 9 }, actions: [] };
  const save = value => { saved = value; };
  function handleMove(stored, action) {
    if (!MOVES.has(action?.type)) throw new Error(`Not a move: ${action?.type}`);
    let game = newGame(stored.options);
    for (const earlier of stored.actions) {
      const replayed = apply(game, earlier);
      if (!replayed.ok) throw new Error(`Stored game doesn't replay: ${replayed.error.message}`);
      game = replayed.game;
    }
    const result = apply(game, action);
    if (result.ok) save({ ...stored, actions: [...stored.actions, action] });
    return result;
  }
  assert.ok(handleMove(saved, { type: 'play', point: at(2, 2) }).ok);
  assert.ok(handleMove(saved, { type: 'play', point: at(6, 6) }).ok);
  assert.throws(() => handleMove(saved, { type: 'previousMove' }), /Not a move/);
  assert.equal(handleMove(saved, { type: 'play', point: at(2, 2) }).error.code, 'occupied');
  assert.equal(saved.actions.length, 2);
  assert.ok(handleMove(saved, { type: 'play', point: at(4, 4) }).ok);
  assert.equal(replay(saved.options, saved.actions).moveNumber, 3);
});

/**
 * controlled.md: a page with a controlled board, its handler and its socket listener as written.
 * The board is a stand-in: it shows a game, and shows the ok result an intent handler returns.
 */
function page(network) {
  const board = { state: null, show(game) { this.state = game; } };
  const socket = { send: data => network.send(data) };
  let official = newGame({ size: 19 });
  board.show(official);
  const onIntent = action => {
    if (board.state.mode === 'review' || !MOVES.has(action.type)) return apply(board.state, action);
    if (board.state.current.id !== official.current.id) return board.show(official);
    socket.send(JSON.stringify(action));
  };
  const onMessage = data => {
    const result = apply(official, JSON.parse(data));
    if (!result.ok) return;
    official = result.game;
    if (board.state.mode === 'play') board.show(official);
  };
  // What the board does with a person's action: ask the handler, and show an ok result.
  const intend = action => {
    const result = onIntent(action);
    if (result?.ok) { board.show(result.game); }
    return result;
  };
  return { board, intend, onMessage, get official() { return official; } };
}

test('pages send moves to the server and keep navigation and review to themselves', () => {
  const sent = [];
  const pages = [];
  // A server that accepts every move it's sent, and sends it to every page.
  const network = { send: data => { sent.push(data); for (const p of pages) { p.onMessage(data); } } };
  pages.push(page(network), page(network));
  const [a, b] = pages;
  a.intend({ type: 'play', point: at(3, 3) });
  b.intend({ type: 'play', point: at(15, 15) });
  assert.equal(sent.length, 2);
  for (const p of pages) { assert.equal(p.board.state, p.official); }

  // Back and forward again: at the latest move, so the next move is sent.
  a.intend({ type: 'previousMove' });
  assert.equal(a.board.state.moveNumber, 1);
  assert.equal(b.board.state.moveNumber, 2, 'navigation stayed on its page');
  a.intend({ type: 'nextMove' });
  a.intend({ type: 'play', point: at(3, 15) });
  assert.equal(sent.length, 3);

  // A move made while looking at an earlier one goes back to the game instead of being sent.
  b.intend({ type: 'previousMove' });
  b.intend({ type: 'play', point: at(10, 10) });
  assert.deepEqual([sent.length, b.board.state], [3, b.official]);

  // Review stays on its page: a variation, while the server's moves arrive and wait.
  a.board.show(setMode(a.board.state, 'review').game);
  a.intend({ type: 'previousMove' });
  assert.ok(a.intend({ type: 'play', point: at(9, 9) }).ok);
  b.intend({ type: 'play', point: at(15, 3) });
  assert.equal(sent.length, 4);
  assert.deepEqual([a.board.state.mode, a.board.state.moveNumber, a.official.moveNumber], ['review', 3, 4]);

  // Back to the game: show it, and play on.
  a.board.show(a.official);
  a.intend({ type: 'play', point: at(9, 3) });
  assert.equal(sent.length, 5);
  for (const p of pages) { assert.deepEqual([p.board.state.mode, p.official.moveNumber, p.board.state], ['play', 5, p.official]); }
});
