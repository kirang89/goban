import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_KOMI, groupAt, key, regionAt, result, score } from '../src/scoring.mjs';

// A 9×9 board split by a black wall in column E (x = 4) and a white wall in column F (x = 5):
// Black surrounds columns A–D (36 points), White columns G–J (27 points).
const walls = [
  ...Array.from({ length: 9 }, (_, y) => ({ x: 4, y, color: 'black' })),
  ...Array.from({ length: 9 }, (_, y) => ({ x: 5, y, color: 'white' })),
];
const none = new Set();
const position = (extra = [], captures = { black: 0, white: 0 }) => ({ size: 9, stones: [...walls, ...extra], captures });
const japanese = (pos, dead = none, neutral = none) => score(pos, { rules: 'japanese', komi: 6.5, dead, neutral });
const chinese = (pos, dead = none, neutral = none) => score(pos, { rules: 'chinese', komi: 7.5, dead, neutral });

test('counts territory under Japanese rules and area under Chinese rules', () => {
  const j = japanese(position());
  assert.deepEqual([j.black, j.white, j.result], [36, 33.5, 'B+2.5']);
  assert.deepEqual([j.territory.black.length, j.territory.white.length, j.neutral.length], [36, 27, 0]);
  const c = chinese(position());
  assert.deepEqual([c.black, c.white, c.result], [45, 43.5, 'B+1.5']);
  // Area scoring counts every point once: stones and territory fill the board.
  assert.equal(c.black + c.white - 7.5, 81);
});

test('captures count under Japanese rules only', () => {
  const pos = position([], { black: 2, white: 1 });
  assert.deepEqual([japanese(pos).black, japanese(pos).white], [38, 34.5]);
  assert.deepEqual([chinese(pos).black, chinese(pos).white], [45, 43.5]);
});

test('a dead stone becomes territory and a prisoner; a living one makes the region neutral', () => {
  const invader = [{ x: 1, y: 1, color: 'white' }];
  const dead = new Set([key(1, 1)]);
  const j = japanese(position(invader), dead);
  assert.deepEqual([j.territory.black.length, j.detail.black.prisoners, j.result], [36, 1, 'B+3.5']);
  assert.deepEqual(j.dead, [{ x: 1, y: 1 }]);
  assert.equal(chinese(position(invader), dead).result, 'B+1.5');
  // Left alive, the white stone borders Black's area, so nothing there is anyone's territory.
  const alive = japanese(position(invader));
  assert.deepEqual([alive.territory.black.length, alive.neutral.length, alive.result], [0, 35, 'W+33.5']);
});

test('a region marked neutral is nobody’s territory, as for eyes in seki', () => {
  const j = japanese(position(), none, new Set([key(0, 0)]));
  assert.deepEqual([j.territory.black.length, j.neutral.length, j.result], [0, 36, 'W+33.5']);
});

test('formats results the way SGF RE writes them', () => {
  assert.deepEqual([result(3), result(-0.5), result(0), result(12.5)], ['B+3', 'W+0.5', '0', 'B+12.5']);
  assert.deepEqual(DEFAULT_KOMI, { japanese: 6.5, chinese: 7.5 });
});

test('finds the whole group or empty region at a point', () => {
  const stones = position([{ x: 1, y: 1, color: 'white' }]).stones;
  assert.equal(groupAt(9, stones, { x: 4, y: 3 }).length, 9);
  assert.deepEqual(groupAt(9, stones, { x: 0, y: 0 }), []);
  assert.equal(regionAt(9, stones, none, { x: 0, y: 0 }).length, 35);
  assert.equal(regionAt(9, stones, new Set([key(1, 1)]), { x: 0, y: 0 }).length, 36);
  assert.deepEqual(regionAt(9, stones, none, { x: 4, y: 0 }), []);
});
