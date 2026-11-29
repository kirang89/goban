import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { replayEngine, replayGame } from '../tla/replay.mjs';

const sample = name => JSON.parse(readFileSync(new URL(`../tla/traces/${name}.json`, import.meta.url), 'utf8'));

// The committed samples of random runs of tla/Engine.tla and tla/Game.tla (tla/traces.sh), replayed
// through the code. `node tla/replay.mjs <folder>` replays as many fresh runs as you like.
test('the engine agrees with the TLA+ rules model on a sample run', () => {
  assert.equal(replayEngine(sample('engine-sample').steps), null);
});

test('the game core agrees with the TLA+ game model on a sample run', () => {
  assert.equal(replayGame(sample('game-sample').steps), null);
});

// The replay tries what the model refuses, so a code that accepts too much, or refuses with another
// reason, is a mismatch: change what the sample says is refused and the replay must notice.
test('the replay notices when the code and the model disagree on a refusal', () => {
  const { steps } = sample('game-sample');
  const last = steps.length - 1;
  const changed = (/** @type {(refused: any) => void} */ edit) => {
    const copy = structuredClone(steps);
    edit(copy[last].state.values.h1.refused);
    return replayGame(copy);
  };
  assert.equal(changed(() => {}), null);
  assert.equal(changed(refused => { refused.pass = ['no-such-reason']; })?.what.includes('refusal of pass'), true);
  assert.equal(changed(refused => { refused.play.blocked = ['no-such-reason']; })?.what.includes('refusal of play 0,0'), true);
  assert.equal(changed(refused => { refused.setMode = ['no-such-reason']; })?.what.includes('refusal of setMode'), true);
});
