import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createEngine, IllegalMoveError } from '../src/engine.mjs';
import { markGroup, openSgf, pass, play, resumePlay } from '../src/game.mjs';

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
      if (!(error instanceof IllegalMoveError)) { throw error; }
      result = { state: game.getState(), error: error.reason };
    }
    assert.deepEqual(result, trace[index], `First divergence: ${JSON.stringify({ size, moves: moves.slice(0, index + 1) })}`);
  }
  return trace;
}

test('every Lean theorem uses only the standard axioms', () => {
  const output = execFileSync('lake', ['env', 'lean', 'Test/Axioms.lean'], { cwd, encoding: 'utf8' });
  const lines = output.trim().split('\n');
  const listed = readFileSync(new URL('../verify/Test/Axioms.lean', import.meta.url), 'utf8').match(/^#print axioms /gm).length;
  assert.equal(lines.length, listed, output);
  for (const line of lines) {
    const match = /^'([\w.]+)' (?:does not depend on any axioms|depends on axioms: \[([\w., ]*)\])$/.exec(line);
    assert.ok(match, `Unexpected output: ${line}`);
    for (const axiom of (match[2] ?? '').split(', ').filter(Boolean)) {
      assert.ok(['propext', 'Classical.choice', 'Quot.sound'].includes(axiom), `${match[1]} uses ${axiom}`);
    }
  }
});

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
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return Math.floor(state / 2 ** 32 * n);
      };
      const moves = Array.from({ length: 240 }, () => random(25) === 0 ? null : point(random(size + 1), random(size + 1)));
      compare(size, moves);
    }
  });
}

// Scoring: play the moves through the game core and the Lean model, set group statuses with
// markGroup, and compare the counts. The JavaScript lists every stone of each group it marks, so
// the Lean model sees the same statuses point by point.
function compareScore(size, moves, { rules, komi = rules === 'chinese' ? 7.5 : 6.5, statuses = [], handicap = 0 }) {
  // PL[B]: Black moves first, as in the Lean model, even with a handicap.
  const header = `(;FF[4]GM[1]SZ[${size}]KM[${komi}]RU[${rules === 'chinese' ? 'Chinese' : 'Japanese'}]${handicap ? `HA[${handicap}]PL[B]` : ''})`;
  // A review game, which plays on from wherever it is, as the Lean model does; two passes in the
  // middle of the moves are resumed from.
  let game = openSgf(header).game;
  const accepted = [];
  for (const move of moves) {
    if (game.phase === 'scoring') { game = resumePlay(game).game; }
    const result = move === null ? pass(game) : play(game, move);
    if (result.ok) {
      game = result.game;
      accepted.push(move);
    }
  }
  while (game.phase !== 'scoring') {
    game = pass(game).game;
    accepted.push(null);
  }
  for (const { point: at, status } of statuses) {
    const result = markGroup(game, at, status);
    if (result.ok) { game = result.game; }
  }
  const marked = game.score.groups.filter(group => group.status !== 'alive')
    .flatMap(group => group.stones.map(({ x, y }) => ({ x, y, status: group.status })));
  const lean = JSON.parse(execFileSync('lake', ['env', 'lean', '--run', 'ScoreMain.lean'], {
    cwd, encoding: 'utf8',
    input: JSON.stringify({ size, moves: accepted, rules: rules === 'chinese' ? 'area' : 'territory', komi2: komi * 2, statuses: marked, handicap }),
  }));
  const js = game.score;
  assert.deepEqual(
    { black2: js.black * 2, white2: js.white * 2, territoryBlack: js.territory.black.length, territoryWhite: js.territory.white.length, neutral: js.dame.length },
    { black2: lean.black2, white2: lean.white2, territoryBlack: lean.territoryBlack, territoryWhite: lean.territoryWhite, neutral: lean.neutral },
    `Scores differ: ${JSON.stringify({ size, moves: accepted, rules, statuses: marked, handicap })}`,
  );
  return { ...lean, marked: new Set(marked.map(m => m.status)) };
}

test('Lean and Goban count the same score for dead and seki groups', () => {
  // Black walls column E, White column F; Black invades at H2 and White at B8.
  const moves = [];
  for (let y = 0; y < 9; y++) { moves.push(point(4, y), point(5, y)); }
  moves.push(point(7, 7), point(1, 1), null, null);
  for (const rules of ['japanese', 'chinese']) {
    compareScore(9, moves, { rules });
    compareScore(9, moves, { rules, statuses: [{ point: point(1, 1), status: 'dead' }, { point: point(7, 7), status: 'dead' }] });
    const lean = compareScore(9, moves, { rules, statuses: [{ point: point(7, 7), status: 'dead' }, { point: point(1, 1), status: 'seki' }] });
    assert.equal(lean.territoryBlack, 0);
    // White's wall in seki: under territory rules White's whole area counts for nobody.
    const wall = compareScore(9, moves, { rules, statuses: [{ point: point(7, 7), status: 'dead' }, { point: point(5, 0), status: 'seki' }] });
    assert.equal(wall.territoryWhite, rules === 'japanese' ? 0 : 27);
  }
});

for (const size of [9, 13, 19]) {
  test(`Lean and Goban count the same score after seeded ${size}×${size} games with random statuses`, () => {
    const seen = new Set();
    for (const seed of [7, 4242, 90_210]) {
      let state = seed;
      const random = (n) => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return Math.floor(state / 2 ** 32 * n);
      };
      const moves = Array.from({ length: 200 }, () => random(30) === 0 ? null : point(random(size), random(size)));
      // Random statuses on random points; empty points are refused with not-a-group and skipped.
      const statuses = Array.from({ length: 10 }, () => ({ point: point(random(size), random(size)), status: ['alive', 'dead', 'seki'][random(3)] }));
      for (const rules of ['japanese', 'chinese']) {
        for (const status of compareScore(size, moves, { rules, statuses }).marked) { seen.add(status); }
      }
    }
    assert.deepEqual([...seen].sort(), ['dead', 'seki'], 'the random statuses marked both dead and seki groups');
  });
}

// A picture (X black, O white, row 9 at the top) as alternating moves, with passes where one
// colour has more stones. Every group in a picture has a liberty, so nothing is captured on the way.
function movesFrom(rows) {
  const of = c => rows.flatMap((row, y) => [...row].flatMap((v, x) => (v === c ? [point(x, y)] : [])));
  const black = of('X'), white = of('O');
  return Array.from({ length: Math.max(black.length, white.length) }, (_, i) => [black[i] ?? null, white[i] ?? null]).flat();
}

const halfPoints = lean => [lean.black2 / 2, lean.white2 / 2];

test('Lean and Goban agree on seki, ko, jigo, two eyes, and an empty board', () => {
  const halves = Array(9).fill('....XO...');
  // Seki without eyes: A9 and D9 are shared liberties, dame whether or not the groups are marked seki.
  const seki = movesFrom(['.XX.XO...', 'OOOOXO...', 'XXXXXO...', ...halves.slice(3)]);
  const sekiGroups = [{ point: point(1, 0), status: 'seki' }, { point: point(0, 1), status: 'seki' }];
  for (const statuses of [[], sekiGroups]) {
    assert.deepEqual(halfPoints(compareScore(9, seki, { rules: 'japanese', statuses })), [24, 33.5]);
    assert.deepEqual(halfPoints(compareScore(9, seki, { rules: 'chinese', statuses })), [39, 47.5]);
  }
  // Seki with an eye each: marked seki, the eyes count for nobody under territory rules only.
  const sekiEyes = movesFrom(['.X.O.OX..', 'XXXOOOX..', 'OOOXXXX..', ...Array(6).fill('..OX.....')]);
  const eyes = [{ point: point(1, 0), status: 'seki' }, { point: point(3, 0), status: 'seki' }];
  assert.deepEqual(halfPoints(compareScore(9, sekiEyes, { rules: 'japanese', statuses: eyes })), [36, 18.5]);
  assert.deepEqual(halfPoints(compareScore(9, sekiEyes, { rules: 'japanese' })), [37, 19.5]);
  const { marked, ...area } = compareScore(9, sekiEyes, { rules: 'chinese', statuses: eyes });
  const { marked: none, ...plain } = compareScore(9, sekiEyes, { rules: 'chinese' });
  assert.deepEqual([[...marked], [...none], area], [['seki'], [], plain]);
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
