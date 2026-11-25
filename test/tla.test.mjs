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
