import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createGame, IllegalMoveError } from '../src/game.mjs';
import { key, score } from '../src/scoring.mjs';

const cwd = fileURLToPath(new URL('../verify/', import.meta.url));
const point = (x, y) => ({ x, y });

function compare(size, moves) {
  const trace = JSON.parse(execFileSync('lake', ['env', 'lean', '--run', 'Main.lean'], {
    cwd, input: JSON.stringify({ size, moves }), encoding: 'utf8',
  }));
  assert.equal(trace.length, moves.length);
  const game = createGame({ size });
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
function compareScore(size, moves, { rules, dead = [], neutral = [] }) {
  const komi = rules === 'chinese' ? 7.5 : 6.5;
  const lean = JSON.parse(execFileSync('lake', ['env', 'lean', '--run', 'ScoreMain.lean'], {
    cwd, encoding: 'utf8',
    input: JSON.stringify({ size, moves, rules: rules === 'chinese' ? 'area' : 'territory', komi2: komi * 2, dead, neutral }),
  }));
  const game = createGame({ size });
  for (const move of moves) {
    try { move === null ? game.pass() : game.play(move); } catch (error) { if (!(error instanceof IllegalMoveError)) throw error; }
  }
  const js = score(game.getState(), {
    rules, komi, dead: new Set(dead.map(p => key(p.x, p.y))), neutral: new Set(neutral.map(p => key(p.x, p.y))),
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
