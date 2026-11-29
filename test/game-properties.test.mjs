// Randomised checks of what the Lean model can't express: game values never change, move IDs are
// never reused, play mode is a live game, and review-only functions are refused in play mode.
// Long seeded sequences of actions go through apply, including going back to earlier values (undo).
import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, goToMove, newGame, openSgf, saveSgf } from '../src/game.mjs';

const REVIEW_ONLY = new Set(['markPoint', 'labelPoint', 'clearMark', 'setComment']);
const NAVIGATION = new Set(['goToMove', 'nextMove', 'previousMove', 'setMode']);

/** The latest move of the main line: from the start, each move's first continuation. */
function latest(game) {
  const first = new Map();
  for (const m of game.moves) { if (m.parentId !== null && !first.has(m.parentId)) { first.set(m.parentId, m.id); } }
  let id = game.moves[0].id;
  while (first.has(id)) { id = first.get(id); }
  return id;
}

/** A game's result, as its SGF records it. */
const resultOf = game => /RE\[([^\]]*)\]/.exec(saveSgf(game))?.[1] ?? null;

function randomAction(random, game, seenIds) {
  const point = () => ({ x: random(game.size + 2) - 1, y: random(game.size + 2) - 1 });
  const stone = () => game.stones.length && random(2) ? (({ x, y }) => ({ x, y }))(game.stones[random(game.stones.length)]) : point();
  const kind = random(100);
  if (kind < 40) { return { type: 'play', point: point() }; }
  if (kind < 46) { return { type: 'pass' }; }
  if (kind < 47) { return { type: 'resign' }; }
  if (kind < 53) { return { type: 'goToMove', move: random(5) ? seenIds[random(seenIds.length)] : 'nowhere' }; }
  if (kind < 58) { return { type: 'previousMove' }; }
  if (kind < 61) { return { type: 'nextMove' }; }
  if (kind < 64) { return { type: 'markPoint', point: point(), shape: ['circle', 'triangle', 'square', 'cross', 'dot'][random(5)] }; }
  if (kind < 66) { return { type: 'labelPoint', point: point(), text: 'ABC'[random(3)] }; }
  if (kind < 68) { return { type: 'clearMark', point: point() }; }
  if (kind < 70) { return { type: 'setComment', text: random(2) ? '' : `note ${random(9)}` }; }
  if (kind < 80) { return { type: 'markGroup', point: stone(), status: ['alive', 'dead', 'seki'][random(3)] }; }
  if (kind < 83) { return { type: 'acceptScore' }; }
  if (kind < 86) { return { type: 'resumePlay' }; }
  if (kind < 90) { return { type: 'setMode', mode: random(2) ? 'play' : 'review' }; }
  // Malformed JSON from an agent.
  return [{ type: 'play' }, { type: 'markPoint', point: point(), shape: 'star' }, { type: 'fly' }, null, { type: 'play', point: { x: 0.5, y: 1 } }][random(5)];
}

for (const seed of [1, 29, 314, 2718, 65_537]) {
  test(`seeded action sequence ${seed}: values never change, IDs never move, play mode stays live`, () => {
    let state = seed;
    const random = n => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return Math.floor(state / 2 ** 32 * n);
    };
    const size = [9, 13, 19][seed % 3];
    // A game in play mode; even seeds start two moves in.
    let game = newGame({ size });
    if (seed % 2 === 0) { game = apply(apply(game, { type: 'play', point: { x: 2, y: 2 } }).game, { type: 'play', point: { x: 3, y: 3 } }).game; }
    /** Every value made, with its JSON when it was made. */
    const values = [{ game, json: JSON.stringify(game), sgf: saveSgf(game) }];
    /** What each move ID named when first seen: its parent and move. */
    const named = new Map();
    const record = value => {
      for (const m of value.moves) {
        const what = JSON.stringify([m.parentId, m.move, m.moveNumber]);
        if (!named.has(m.id)) { named.set(m.id, what); }
        else { assert.equal(named.get(m.id), what, `ID ${m.id} names a different move`); }
      }
    };
    record(game);
    /** Values that have been in play mode, and so are live games. */
    const live = new WeakSet([game]);
    /** Values opened from a file: finished records, never played on. */
    const finished = new WeakSet();
    const counts = { ok: 0, refused: 0, invalid: 0, playModeChanges: 0, reviewRefused: 0, liveRefused: 0, undo: 0, liveReview: 0, liveGameRefused: 0, reopened: 0, finishedRefused: 0 };
    for (let step = 0; step < 1500; step++) {
      // Sometimes go back to an earlier value, as undo would, and go on from there.
      if (random(25) === 0) {
        game = values[random(values.length)].game;
        counts.undo++;
      }
      // Sometimes save the game and open it again: a finished record, whatever the game was.
      if (random(60) === 0) {
        game = openSgf(saveSgf(game)).game;
        finished.add(game);
        record(game);
        values.push({ game, json: JSON.stringify(game), sgf: saveSgf(game) });
        counts.reopened++;
      }
      const action = randomAction(random, game, [...named.keys()]);
      const before = { json: JSON.stringify(game), sgf: saveSgf(game) };
      const result = apply(game, action);
      // The game given is never changed.
      assert.equal(JSON.stringify(game), before.json);
      assert.equal(saveSgf(game), before.sgf);
      assert.equal(Object.isFrozen(result), true);
      if (!result.ok) {
        counts[result.error.code === 'invalid-action' ? 'invalid' : 'refused']++;
        if (action && game.mode === 'play' && REVIEW_ONLY.has(action.type) && result.error.code !== 'invalid-action') {
          assert.equal(result.error.code, 'not-in-review');
          counts.reviewRefused++;
        }
        if (result.error.code === 'not-at-latest-move') { counts.liveRefused++; }
        if (result.error.code === 'live-game') {
          assert.ok(game.mode === 'review' && live.has(game) && game.current.id === latest(game), `live-game refused ${action.type} outside a live game's end in review`);
          counts.liveGameRefused++;
        }
        // Only a record opened from a file refuses with finished-record: play mode, and changes to its result.
        if (result.error.code === 'finished-record') {
          const changes = (action?.type === 'setMode' && action.mode === 'play') || ['resign', 'acceptScore', 'resumePlay'].includes(action?.type);
          assert.ok(finished.has(game) && changes, `${action?.type}: finished-record`);
        }
        if (result.error.code === 'finished-record') { counts.finishedRefused++; }
        continue;
      }
      counts.ok++;
      const next = result.game;
      // Review-only functions never succeed in play mode.
      assert.ok(!(game.mode === 'play' && REVIEW_ONLY.has(action.type)), `${action.type} succeeded in play mode`);
      if (action.type !== 'openSgf') { record(next); }
      // Play mode is a live game: a change other than navigation happens only at the latest move,
      // and keeps every earlier move as it was; new moves only follow the latest move.
      if (game.mode === 'play' && !NAVIGATION.has(action.type) && next !== game) {
        counts.playModeChanges++;
        assert.equal(game.current.id, latest(game), `${action.type} changed a live game away from its latest move`);
        const old = new Map(game.moves.map(m => [m.id, JSON.stringify(m)]));
        for (const [id, json] of old) { assert.equal(JSON.stringify(next.moves.find(m => m.id === id)), json); }
        for (const m of next.moves) { if (!old.has(m.id)) { assert.equal(m.parentId, latest(game)); } }
      }
      if (action.type === 'openSgf') { finished.add(next); }
      else {
        if (finished.has(game)) { finished.add(next); }
        if (live.has(game) || next.mode === 'play') { live.add(next); }
      }
      assert.ok(!(finished.has(next) && next.mode === 'play'), 'a record opened from a file reached play mode');
      // Review never changes a live game: its main line and its result stay as play mode left them.
      // A finished record keeps its file's result.
      if (finished.has(game) && action.type !== 'openSgf') {
        assert.equal(resultOf(next), resultOf(game), `${action.type} changed a finished record's result`);
      }
      if (game.mode === 'review' && live.has(game) && action.type !== 'openSgf') {
        counts.liveReview++;
        assert.equal(latest(next), latest(game), `${action.type} in review changed a live game's main line`);
        assert.equal(resultOf(next), resultOf(game), `${action.type} in review changed a live game's result`);
        const end = value => (({ phase, score }) => JSON.stringify([phase, score]))(goToMove(value, latest(value)).game);
        assert.equal(end(next), end(game), `${action.type} in review changed a live game's phase or count`);
      }
      // Switching to play goes to the latest move; switching to review stays put.
      if (action.type === 'setMode' && next.mode !== game.mode) {
        assert.equal(next.current.id, next.mode === 'play' ? latest(next) : game.current.id, `setMode ${next.mode} went to the wrong move`);
      }
      game = next;
      values.push({ game, json: JSON.stringify(game), sgf: saveSgf(game) });
    }
    // Every value ever made is exactly as it was made.
    for (const value of values) {
      assert.equal(JSON.stringify(value.game), value.json);
      assert.equal(saveSgf(value.game), value.sgf);
    }
    // The sequence exercised what it checks.
    for (const key of ['ok', 'refused', 'invalid', 'playModeChanges', 'reviewRefused', 'liveRefused', 'undo', 'liveReview', 'liveGameRefused', 'reopened', 'finishedRefused']) { assert.ok(counts[key] > 0, `no ${key} in ${JSON.stringify(counts)}`); }
  });
}
