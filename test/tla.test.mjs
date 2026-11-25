import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { replayEngine } from '../tla/replay.mjs';

// The committed sample of a random run of tla/Engine.tla (tla/traces.sh), replayed through the
// engine. `node tla/replay.mjs <folder>` replays as many fresh runs as you like.
test('the engine agrees with the TLA+ rules model on a sample run', () => {
  const trace = JSON.parse(readFileSync(new URL('../tla/traces/engine-sample.json', import.meta.url), 'utf8'));
  assert.equal(replayEngine(trace.steps), null);
});
