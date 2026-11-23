import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createEngine, IllegalMoveError } from '../src/engine.mjs';
import { key, score } from '../src/scoring.mjs';

const cwd = fileURLToPath(new URL('../verify/', import.meta.url));
const point = (x, y) => ({ x, y });

function compare(size, moves) {
  const trace = JSON.parse(execFileSync('lake', ['env', 'lean', '--run', 'Main.lean'], {
    cwd, input: JSON.stringify({ size, moves }), encoding: 'utf8',
  }));
  assert.equal(trace.length, moves.length);
  const game = createEngine({ size });
  for (const [index, move] of moves.entries()) {
    let result;
    try {
      result = { state: move === null ? game.pass() : game.play(move) };
    } catch (error) {
      if (!(error instanceof IllegalMoveError)) throw error;
      result = { state: game.getState(), error: error.reason };
    }
    assert.deepEqual(result, trace[index], `First divergence: ${JSON.stringify({ size, moves: moves.slice(0, index + 1) })}`);
  }
  return trace;
}

test('Lean and Goban agree on capture, pass, and illegal placements', () => {
  const trace = compare(9, [point(1, 0), point(0, 0), point(0, 1), point(0, 0), point(1, 0), point(-1, 0), null]);
  assert.deepEqual(trace.map(result => result.error), [undefined, undefined, undefined, 'suicide', 'occupied', 'out-of-bounds', undefined]);
  assert.equal(trace.at(-1).state.captures.black, 1);
});

test('Lean and Goban agree on ko rejection and recapture after passes', () => {
  const setup = [[1, 2], [2, 2], [3, 2], [1, 3], [2, 1], [3, 3], null, [2, 4], [2, 3]];
  const trace = compare(9, [...setup, [2, 2], null, null, [2, 2]].map(p => p && point(...p)));
  assert.equal(trace.at(-4).error, 'ko');
  assert.deepEqual(trace.at(-1).state.captures, { black: 1, white: 1 });
});

test('Lean and Goban agree that a snapback recapture is legal', () => {
  // Black throws in at A9, White captures at A8, and Black retakes three stones at A9.
  const moves = [[2, 0], [1, 0], [2, 1], [1, 1], [1, 2], [8, 8], [0, 2], [8, 7], [0, 0], [0, 1], [0, 0]];
  const trace = compare(9, moves.map(p => point(...p)));
  assert.equal(trace.at(-1).error, undefined);
  assert.deepEqual(trace.at(-1).state.captures, { black: 3, white: 1 });
});

for (const size of [9, 13, 19]) {
  test(`Lean and Goban agree on seeded ${size}×${size} games`, () => {
    for (const seed of [19, 1971, 8219]) {
      let state = seed;
      const random = (n) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor(state / 2 ** 32 * n);
      };
      const moves = Array.from({ length: 240 }, () => random(25) === 0 ? null : point(random(size + 1), random(size + 1)));
      compare(size, moves);
    }
  });
}

// Scoring: replay the moves in both, score the final position in both, and compare.
function compareScore(size, moves, { rules, komi = rules === 'chinese' ? 7.5 : 6.5, dead = [], neutral = [], handicap = 0 }) {
  const lean = JSON.parse(execFileSync('lake', ['env', 'lean', '--run', 'ScoreMain.lean'], {
    cwd, encoding: 'utf8',
    input: JSON.stringify({ size, moves, rules: rules === 'chinese' ? 'area' : 'territory', komi2: komi * 2, dead, neutral, handicap }),
  }));
  const game = createEngine({ size });
  for (const move of moves) {
    try { move === null ? game.pass() : game.play(move); } catch (error) { if (!(error instanceof IllegalMoveError)) throw error; }
  }
  const js = score(game.getState(), {
    rules, komi, handicap, dead: new Set(dead.map(p => key(p.x, p.y))), neutral: new Set(neutral.map(p => key(p.x, p.y))),
  });
  assert.deepEqual(
    { black2: js.black * 2, white2: js.white * 2, territoryBlack: js.territory.black.length, territoryWhite: js.territory.white.length, neutral: js.neutral.length },
    { black2: lean.black2, white2: lean.white2, territoryBlack: lean.territoryBlack, territoryWhite: lean.territoryWhite, neutral: lean.neutral },
    `Scores differ: ${JSON.stringify({ size, moves, rules, dead, neutral })}`,
  );
  return lean;
}

test('Lean and Goban count the same score for marked dead stones and neutral regions', () => {
  // Black walls column E, White column F; Black invades at H2 and White at B8.
  const moves = [];
  for (let y = 0; y < 9; y++) moves.push(point(4, y), point(5, y));
  moves.push(point(7, 7), point(1, 1), null, null);
  for (const rules of ['japanese', 'chinese']) {
    compareScore(9, moves, { rules });
    compareScore(9, moves, { rules, dead: [point(1, 1), point(7, 7)] });
    const lean = compareScore(9, moves, { rules, dead: [point(1, 1)], neutral: [point(0, 0)] });
    assert.equal(lean.territoryBlack, 0);
  }
});

for (const size of [9, 13, 19]) {
  test(`Lean and Goban count the same score after seeded ${size}×${size} games`, () => {
    for (const seed of [7, 4242, 90210]) {
      let state = seed;
      const random = (n) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor(state / 2 ** 32 * n);
      };
      const moves = Array.from({ length: 200 }, () => random(30) === 0 ? null : point(random(size), random(size)));
      const somewhere = count => Array.from({ length: count }, () => point(random(size), random(size)));
      for (const rules of ['japanese', 'chinese']) {
        compareScore(size, moves, { rules, dead: somewhere(6), neutral: somewhere(2) });
      }
    }
  });
}

// A picture (X black, O white, row 9 at the top) as alternating moves, with passes where one
// colour has more stones. Every group in a picture has a liberty, so nothing is captured on the way.
function movesFrom(rows) {
  const of = c => rows.flatMap((row, y) => [...row].flatMap((v, x) => (v === c ? [point(x, y)] : [])));
  const black = of('X'), white = of('O');
  return Array.from({ length: Math.max(black.length, white.length) }, (_, i) => [black[i] ?? null, white[i] ?? null]).flat();
}

test('Lean and Goban agree on seki, ko, jigo, two eyes, and an empty board', () => {
  const halves = Array(9).fill('....XO...');
  const halfPoints = lean => [lean.black2 / 2, lean.white2 / 2];
  // Seki without eyes: A9 and D9 are shared liberties.
  const seki = movesFrom(['.XX.XO...', 'OOOOXO...', 'XXXXXO...', ...halves.slice(3)]);
  assert.deepEqual(halfPoints(compareScore(9, seki, { rules: 'japanese' })), [24, 33.5]);
  assert.deepEqual(halfPoints(compareScore(9, seki, { rules: 'chinese' })), [39, 47.5]);
  // Seki with an eye each, marked neutral under Japanese rules.
  const sekiEyes = movesFrom(['.X.O.OX..', 'XXXOOOX..', 'OOOXXXX..', ...Array(6).fill('..OX.....')]);
  compareScore(9, sekiEyes, { rules: 'japanese', neutral: [point(0, 0), point(4, 0)] });
  compareScore(9, sekiEyes, { rules: 'chinese' });
  // Ko: White takes at E8, Black's retake is refused, both pass.
  const ko = [...movesFrom(['....XO...', '...X.XO..', ...halves.slice(2)]), null, point(4, 1), point(5, 1), null, null];
  assert.deepEqual(halfPoints(compareScore(9, ko, { rules: 'japanese' })), [35, 34.5]);
  assert.deepEqual(halfPoints(compareScore(9, ko, { rules: 'chinese' })), [44, 44.5]);
  // Jigo with whole-number komi.
  assert.deepEqual(halfPoints(compareScore(9, movesFrom(halves), { rules: 'japanese', komi: 9 })), [36, 36]);
  // Two eyes inside the other side's area.
  assert.deepEqual(halfPoints(compareScore(9, movesFrom(['.O.OXO...', 'OOOOXO...', 'XXXXXO...', ...halves.slice(3)]), { rules: 'chinese' })), [37, 51.5]);
  // An empty board: nothing is anyone's.
  assert.equal(compareScore(9, [null, null], { rules: 'japanese' }).neutral, 81);
  // Handicap: White gets a point per stone under area rules only.
  assert.deepEqual(halfPoints(compareScore(9, movesFrom(halves), { rules: 'chinese', handicap: 3 })), [45, 46.5]);
  assert.deepEqual(halfPoints(compareScore(9, movesFrom(halves), { rules: 'japanese', handicap: 3 })), [36, 33.5]);
});
