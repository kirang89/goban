import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_KOMI, groupAt, key, regionAt, result, score, territoryStrength } from '../src/scoring.mjs';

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

// Positions drawn as pictures: X black, O white, . empty; row 9 at the top.
const picture = (rows, captures = { black: 0, white: 0 }) => ({
  size: 9, captures,
  stones: rows.flatMap((row, y) => [...row].flatMap((c, x) => c === 'X' ? [{ x, y, color: 'black' }] : c === 'O' ? [{ x, y, color: 'white' }] : [])),
});
const halves = Array(9).fill('....XO...');
const rulesets = { japanese: { rules: 'japanese', komi: 6.5 }, chinese: { rules: 'chinese', komi: 7.5 } };
const count = (pos, rules, { komi, dead = [], neutral = [] } = {}) =>
  score(pos, { ...rulesets[rules], ...(komi !== undefined && { komi }), dead: new Set(dead.map(([x, y]) => key(x, y))), neutral: new Set(neutral.map(([x, y]) => key(x, y))) });

test('seki without eyes: the shared liberties count for nobody, and the stones stay', () => {
  // A9 and D9 are the shared liberties of Black's B9–C9 group and White's A8–D8 group.
  const seki = picture(['.XX.XO...', 'OOOOXO...', 'XXXXXO...', ...halves.slice(3)]);
  const j = count(seki, 'japanese');
  assert.deepEqual([j.neutral.length, j.territory.black.length, j.territory.white.length, j.result], [2, 24, 27, 'W+9.5']);
  const c = count(seki, 'chinese');
  assert.deepEqual([c.black, c.white, c.result], [39, 47.5, 'W+8.5']);
});

test('seki with an eye each: Japanese rules need the eyes marked neutral, Chinese rules count them', () => {
  // Black's eye at A9, White's at E9, one shared liberty at C9.
  const seki = picture(['.X.O.OX..', 'XXXOOOX..', 'OOOXXXX..', ...Array(6).fill('..OX.....')]);
  const eyes = [[0, 0], [4, 0]];
  const unmarked = count(seki, 'japanese');
  const marked = count(seki, 'japanese', { neutral: eyes });
  assert.deepEqual([unmarked.black - marked.black, unmarked.white - marked.white, marked.neutral.length], [1, 1, 3]);
  // Under area rules the eyes are each side's own, so the unmarked count is the right one.
  assert.deepEqual([count(seki, 'chinese').neutral.length, count(seki, 'chinese').result], [1, 'B+18.5']);
});

test('ko: a ko capture is a prisoner under Japanese rules, and the rulesets can disagree on the winner', () => {
  // White took the ko at E8, capturing the black stone at F8.
  const ko = picture(['....XO...', '...XO.O..', ...halves.slice(2)], { black: 0, white: 1 });
  assert.deepEqual([count(ko, 'japanese').white, count(ko, 'japanese').result], [34.5, 'B+0.5']);
  assert.deepEqual([count(ko, 'chinese').black, count(ko, 'chinese').result], [44, 'W+0.5']);
});

test('an unresolved ko counts the position as it stands, or with the stone in atari marked dead', () => {
  // Black's F8 stone is in atari inside White's area; E8 is the ko point.
  const ko = picture(['....XO...', '...X.XO..', ...halves.slice(2)]);
  assert.equal(count(ko, 'japanese').result, 'B+3.5');
  const dead = count(ko, 'japanese', { dead: [[5, 1]] });
  // With F8 off the board, E8 and F8 touch both colours: two neutral points.
  assert.deepEqual([dead.neutral.length, dead.result], [2, 'B+1.5']);
});

test('jigo: whole-number komi can draw, under both rulesets', () => {
  assert.equal(count(picture(halves), 'japanese', { komi: 9 }).result, '0');
  assert.equal(count(picture(halves), 'chinese', { komi: 9 }).result, '0');
});

test('miai of two eyes: a living group inside the other side’s area keeps its eyes', () => {
  const alive = picture(['.O.OXO...', 'OOOOXO...', 'XXXXXO...', ...halves.slice(3)]);
  const j = count(alive, 'japanese');
  assert.deepEqual([j.territory.black.length, j.territory.white.length, j.result], [24, 29, 'W+11.5']);
  assert.equal(count(alive, 'chinese').result, 'W+14.5');
});

test('unfinished borders and an empty board count nothing as territory', () => {
  const gap = picture(halves.map((row, y) => (y === 4 ? '.........' : row)));
  assert.deepEqual([count(gap, 'japanese').neutral.length, count(gap, 'japanese').result], [65, 'W+6.5']);
  const empty = picture(Array(9).fill('.........'));
  assert.deepEqual([count(empty, 'japanese').result, count(empty, 'chinese').result, count(empty, 'chinese').neutral.length], ['W+6.5', 'W+7.5', 81]);
});

test('reverse komi and a dead group of several stones', () => {
  assert.equal(count(picture(halves), 'japanese', { komi: -3.5 }).result, 'B+12.5');
  const invaders = picture(halves.map((row, y) => (y === 6 ? '.OOOXO...' : row)));
  const j = count(invaders, 'japanese', { dead: [[1, 6], [2, 6], [3, 6]] });
  assert.deepEqual([j.detail.black.prisoners, j.territory.black.length, j.result], [3, 36, 'B+5.5']);
  assert.deepEqual(groupAt(9, invaders.stones, { x: 2, y: 6 }).length, 3);
});

test('territory markers are largest where the owner’s influence is strongest, and fade as it weakens', () => {
  // Black's wall is column E and White's column F; a white stone at B3 is marked dead.
  const pos = picture(halves.map((row, y) => (y === 6 ? '.O..XO...' : row)));
  const counted = count(pos, 'japanese', { dead: [[1, 6]] });
  const strength = territoryStrength(9, pos.stones, counted.dead, counted.territory);
  const row = (y, xs) => xs.map(x => strength[y * 9 + x]);
  // Next to the owner's own wall is strongest; strength falls away from it, on both sides.
  const black = row(4, [3, 2, 1, 0]), white = row(4, [6, 7, 8]);
  assert.ok(black.every((v, i) => i === 0 || v < black[i - 1]), `Black fades: ${black}`);
  assert.ok(white.every((v, i) => i === 0 || v < white[i - 1]), `White fades: ${white}`);
  assert.ok(black[0] > 0.8 && black[3] < 0.25, `Black's range: ${black}`);
  // The dead stone's point stays full, and it gives off no influence: C3 matches C7, its mirror
  // image across the middle row, where there's no stone.
  assert.equal(strength[6 * 9 + 1], 1);
  assert.equal(strength[6 * 9 + 2], strength[2 * 9 + 2]);
  // No territory, no strength.
  assert.equal(strength[4 * 9 + 4], 0);
});
