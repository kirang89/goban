import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../src/engine.mjs';

test('playing from an earlier node keeps both continuations and their positions', () => {
  const game = createEngine({ size: 9 });
  const root = game.getNode();
  game.play({ x: 1, y: 0 });
  game.play({ x: 0, y: 0 });
  const fork = game.getNode();
  game.play({ x: 0, y: 1 });
  const capture = game.getNode();
  assert.equal(game.previous().id, fork.id);
  game.play({ x: 8, y: 8 });
  const quiet = game.getNode();
  assert.deepEqual(game.getNode(fork.id).children, [capture.id, quiet.id]);
  assert.deepEqual(fork.children, []);
  assert.equal(game.getNode().id, quiet.id);
  assert.equal(game.goTo(root.id).state.moveNumber, 0);
  assert.equal(game.previous().id, root.id);
  game.goTo(fork.id);
  assert.throws(() => game.next(root.id), RangeError);
  assert.throws(() => game.goTo(99), RangeError);
  assert.equal(game.getNode().id, fork.id);
  assert.equal(game.next().id, capture.id);
  assert.equal(game.getState().captures.black, 1);
  assert.deepEqual(game.getState().stones, [{ x: 1, y: 0, color: 'black' }, { x: 0, y: 1, color: 'black' }]);
  assert.equal(game.next().id, capture.id);
  game.previous();
  assert.equal(game.next(quiet.id).state.captures.black, 0);
  assert.equal(game.getState().next, 'white');
  game.previous();
  game.play({ x: 8, y: 8 });
  assert.equal(game.getNode().id, quiet.id);
  assert.deepEqual(game.getNode(fork.id).children, [capture.id, quiet.id]);
});

test('jumping back to a ko position restores its recapture restriction', () => {
  const game = createEngine({ size: 9 });
  for (const move of [[1, 2], [2, 2], [3, 2], [1, 3], [2, 1], [3, 3], null, [2, 4], [2, 3]]) {
    if (move) { game.play({ x: move[0], y: move[1] }); }
    else { game.pass(); }
  }
  const ko = game.getNode();
  game.pass();
  game.pass();
  assert.equal(game.play({ x: 2, y: 2 }).captures.white, 1);
  game.goTo(ko.id);
  assert.throws(() => game.play({ x: 2, y: 2 }), { reason: 'ko' });
  assert.equal(game.getNode().id, ko.id);
  assert.equal(game.getNode().children.length, 1);
});
