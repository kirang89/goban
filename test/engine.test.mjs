import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, IllegalMoveError } from '../src/engine.mjs';

const stonesAt = (state) => state.stones.map(({ x, y, color }) => `${x},${y}:${color}`);

test('starts with an empty frozen snapshot', () => {
  const game = createEngine({ size: 9 });
  const state = game.getState();

  assert.deepEqual(state, {
    size: 9,
    stones: [],
    next: 'black',
    captures: { black: 0, white: 0 },
    lastMove: null,
    moveNumber: 0,
  });
  assert.equal(Object.isFrozen(state), true);
  assert.equal(Object.isFrozen(state.captures), true);
  assert.equal(Object.isFrozen(state.stones), true);
});

test('plays alternating stones and returns y-major sorted snapshots', () => {
  const game = createEngine({ size: 9 });

  const state = game.play({ x: 3, y: 4 });
  game.play({ x: 1, y: 1 });

  assert.deepEqual(stonesAt(state), ['3,4:black']);
  assert.deepEqual(game.getState().stones, [
    { x: 1, y: 1, color: 'white' },
    { x: 3, y: 4, color: 'black' },
  ]);
  assert.equal(game.getState().next, 'black');
  assert.equal(game.getState().moveNumber, 2);
});

test('captures a corner stone and credits the capturing color', () => {
  const game = createEngine({ size: 9 });
  game.play({ x: 1, y: 0 });
  game.play({ x: 0, y: 0 });
  const state = game.play({ x: 0, y: 1 });

  assert.deepEqual(state.stones, [
    { x: 1, y: 0, color: 'black' },
    { x: 0, y: 1, color: 'black' },
  ]);
  assert.deepEqual(state.captures, { black: 1, white: 0 });
});

test('rejects occupied, out-of-bounds, and suicide moves without changing state', () => {
  const game = createEngine({ size: 9 });
  game.play({ x: 1, y: 0 });
  const beforeOccupied = game.getState();
  assert.throws(() => game.play({ x: 1, y: 0 }), (error) => error instanceof IllegalMoveError && error.reason === 'occupied');
  assert.deepEqual(game.getState(), beforeOccupied);

  assert.throws(() => game.play({ x: -1, y: 0 }), (error) => error instanceof IllegalMoveError && error.reason === 'out-of-bounds');
  assert.deepEqual(game.getState(), beforeOccupied);

  const suicideGame = createEngine({ size: 9 });
  suicideGame.play({ x: 1, y: 0 });
  suicideGame.play({ x: 8, y: 8 });
  suicideGame.play({ x: 0, y: 1 });
  suicideGame.play({ x: 8, y: 7 });
  suicideGame.play({ x: 2, y: 1 });
  suicideGame.play({ x: 7, y: 8 });
  suicideGame.play({ x: 1, y: 2 });
  const beforeSuicide = suicideGame.getState();
  assert.throws(() => suicideGame.play({ x: 1, y: 1 }), (error) => error instanceof IllegalMoveError && error.reason === 'suicide');
  assert.deepEqual(suicideGame.getState(), beforeSuicide);
});

function koGame() {
  const game = createEngine({ size: 9 });
  for (const move of [[1, 2], [2, 2], [3, 2], [1, 3], [2, 1], [3, 3], null, [2, 4], [2, 3]]) {
    if (move) { game.play({ x: move[0], y: move[1] }); }
    else { game.pass(); }
  }
  return game;
}

test('passes, records the move, and clears immediate ko', () => {
  const game = koGame();
  const before = game.getState();
  assert.throws(() => game.play({ x: 2, y: 2 }), { reason: 'ko' });
  const state = game.pass();
  assert.deepEqual(state.lastMove, { kind: 'pass', color: 'white' });
  assert.equal(state.next, 'black');
  assert.equal(state.moveNumber, 10);
  assert.deepEqual(state.stones, before.stones);
  assert.deepEqual(state.captures, before.captures);
  game.pass();
  assert.equal(game.play({ x: 2, y: 2 }).captures.white, 1);
});

test('simple ko rejects an immediate recapture but allows a legal intervening move', () => {
  const game = koGame();
  const before = game.getState();
  assert.throws(() => game.play({ x: 2, y: 2 }), { reason: 'ko' });
  assert.deepEqual(game.getState(), before);
  game.play({ x: 8, y: 8 });
  game.play({ x: 7, y: 8 });
  assert.equal(game.play({ x: 2, y: 2 }).captures.white, 1);
});

test('snapback: an immediate recapture that takes more than one stone is not ko', () => {
  const game = createEngine({ size: 9 });
  // White B9 and B8 are walled in by black C9, C8, B7 and A7. Moves elsewhere are tenuki.
  for (const point of [
    { x: 2, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 1 },
    { x: 1, y: 2 }, { x: 8, y: 8 }, { x: 0, y: 2 }, { x: 8, y: 7 },
  ]) { game.play(point); }

  // Black throws in at A9; White captures it at A8, leaving its three stones one liberty.
  game.play({ x: 0, y: 0 });
  const captured = game.play({ x: 0, y: 1 });
  assert.equal(captured.captures.white, 1);
  assert.equal(stonesAt(captured).includes('0,0:black'), false);

  // Black plays straight back at A9. This takes three stones, so the board is new: not ko.
  const snapback = game.play({ x: 0, y: 0 });
  assert.equal(snapback.captures.black, 3);
  for (const point of ['1,0', '1,1', '0,1']) {
    assert.equal(stonesAt(snapback).some(stone => stone.startsWith(`${point}:`)), false);
  }
  assert.equal(stonesAt(snapback).includes('0,0:black'), true);
  assert.equal(snapback.next, 'white');
});

test('snapshots remain deeply isolated from later actions and mutation attempts', () => {
  const game = createEngine({ size: 9 });
  const first = game.play({ x: 2, y: 2 });
  assert.throws(() => { first.stones.push({ x: 0, y: 0, color: 'white' }); }, TypeError);
  assert.throws(() => { first.captures.black = 99; }, TypeError);
  assert.throws(() => { first.lastMove.point.x = 99; }, TypeError);

  game.play({ x: 3, y: 3 });
  assert.deepEqual(first.stones, [{ x: 2, y: 2, color: 'black' }]);
  assert.deepEqual(first.lastMove, { kind: 'play', point: { x: 2, y: 2 }, color: 'black' });
});
