import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createGame, IllegalMoveError } from '../src/game.mjs';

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
