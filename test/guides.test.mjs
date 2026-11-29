// The patterns the guides teach for carrying a game on (docs/guide/games.md, without-a-board.md
// and controlled.md), run as written: store only play mode's moves, replay them, and serve them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, newGame } from '../src/game.mjs';

const GAME_ACTIONS = new Set(['play', 'pass', 'resign', 'markGroup', 'acceptScore', 'resumePlay']);
const at = (x, y) => ({ x, y });

/** games.md: keep a game and the moves that changed it. */
function recorder(options) {
  const actions = [];
  let game = newGame(options);
  const act = action => {
    const changesGame = game.mode === 'play' && GAME_ACTIONS.has(action.type);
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
  assert.equal(again.moves.length, mainLine(again).length + 1, 'review\u2019s variation came along');
});

test('a server keeps a game as its moves, and refuses anything but moves', () => {
  // without-a-board.md: handleMove, with save() as a variable.
  let saved = { options: { size: 9 }, actions: [] };
  const handleMove = (stored, action) => {
    if (!GAME_ACTIONS.has(action?.type)) { throw new Error(`Not a move: ${action?.type}`); }
    const game = replay(stored.options, stored.actions);
    const result = apply(game, action);
    if (result.ok) { saved = { ...stored, actions: [...stored.actions, action] }; }
    return result;
  };
  assert.ok(handleMove(saved, { type: 'play', point: at(2, 2) }).ok);
  assert.ok(handleMove(saved, { type: 'play', point: at(6, 6) }).ok);
  assert.throws(() => handleMove(saved, { type: 'previousMove' }), /Not a move/);
  assert.equal(handleMove(saved, { type: 'play', point: at(2, 2) }).error.code, 'occupied');
  assert.equal(saved.actions.length, 2);
  assert.ok(handleMove(saved, { type: 'play', point: at(4, 4) }).ok);
  assert.equal(replay(saved.options, saved.actions).moveNumber, 3);
});

test('pages that apply the server’s moves to their own copy stay together, whatever each one browses', () => {
  // controlled.md: each page keeps the official game and what it shows.
  const pages = [0, 1].map(() => {
    const official = newGame({ size: 9 });
    return { official, shown: official };
  });
  const broadcast = action => {
    const sent = JSON.stringify(action);
    for (const p of pages) {
      const result = apply(p.official, JSON.parse(sent));
      if (!result.ok) { continue; }
      p.official = result.game;
      p.shown = p.official;
    }
  };
  broadcast({ type: 'play', point: at(2, 2) });
  // One page looks back; that stays on that page.
  pages[0].shown = apply(pages[0].shown, { type: 'previousMove' }).game;
  assert.equal(pages[0].shown.moveNumber, 0);
  broadcast({ type: 'play', point: at(6, 6) });
  for (const p of pages) { assert.deepEqual([p.shown.moveNumber, p.shown.stones], [2, pages[1].official.stones]); }
});
