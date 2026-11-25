// @ts-check
// Replays TLA+ traces (tla/traces.sh) through the JavaScript and reports the first step where
// the code and the model disagree. Usage: node tla/replay.mjs <file or folder>...
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestEngine, IllegalMoveError } from '../src/engine.mjs';

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ x: number, y: number, color: string }} Stone
 * @typedef {{ x: number, y: number, reason: string }} Refused
 * @typedef {{ size: number, stones: Stone[], next: string, captures: Record<string, number>, refused: Refused[] }} EngineStateJson
 * @typedef {{ action: string, args: any, state: any }} Step
 * @typedef {{ model: string, steps: Step[] }} Trace
 * @typedef {{ step: number, action: string, what: string, model: unknown, code: unknown }} Mismatch
 */

/** @param {Trace} trace @returns {Mismatch|null} */
export function replay(trace) {
  if (trace.model === 'Engine') return replayEngine(trace.steps);
  throw new Error(`No replay for model ${trace.model} yet`);
}

/**
 * Plays an Engine trace on an engine of the trace's size. After every step it compares the
 * stones, the player to move and the captures, and tries every point to compare which are
 * refused and why. The engine's ko board isn't visible, so ko is checked through the refusals.
 * @param {Step[]} steps
 * @returns {Mismatch|null}
 */
export function replayEngine(steps) {
  const size = steps[0].state.size;
  const engine = createTestEngine(size);
  for (const [index, { action, args, state }] of steps.entries()) {
    const at = (/** @type {string} */ what, /** @type {unknown} */ model, /** @type {unknown} */ code) =>
      ({ step: index, action, what, model, code });
    try {
      if (action === 'Play') engine.play({ x: args.x, y: args.y });
      else if (action === 'Pass') engine.pass();
      else if (action !== 'Init') return at('action', action, 'unknown action');
    } catch (error) {
      return at('accepted', true, error instanceof IllegalMoveError ? error.reason : String(error));
    }
    const actual = engine.getState();
    /** @type {EngineStateJson} */
    const expected = state;
    const fields = /** @type {const} */ ([
      ['stones', expected.stones, actual.stones.map(({ x, y, color }) => ({ x, y, color }))],
      ['next', expected.next, actual.next],
      ['captures', expected.captures, { black: actual.captures.black, white: actual.captures.white }],
      ['refused', expected.refused, refusals(engine, size)],
    ]);
    for (const [what, model, code] of fields) {
      if (JSON.stringify(model) !== JSON.stringify(code)) return at(what, model, code);
    }
  }
  return null;
}

/**
 * Every point the player to move may not play, and why, in the order the model lists them.
 * A point that is accepted adds a node, so the engine goes back after each try.
 * @param {import('../src/engine.mjs').Engine} engine @param {number} size @returns {Refused[]}
 */
function refusals(engine, size) {
  const here = engine.getNode().id;
  /** @type {Refused[]} */
  const refused = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      try {
        engine.play({ x, y });
        engine.goTo(here);
      } catch (error) {
        if (!(error instanceof IllegalMoveError)) throw error;
        refused.push({ x, y, reason: error.reason });
      }
    }
  }
  return refused;
}

/** @param {string} path @returns {string[]} */
function traceFiles(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).filter(name => name.endsWith('.json')).sort().map(name => join(path, name));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2).flatMap(traceFiles);
  if (files.length === 0) {
    console.error('Usage: node tla/replay.mjs <trace file or folder>...');
    process.exit(1);
  }
  let failed = 0;
  let steps = 0;
  for (const file of files) {
    /** @type {Trace} */
    const trace = JSON.parse(readFileSync(file, 'utf8'));
    steps += trace.steps.length;
    const mismatch = replay(trace);
    if (mismatch) {
      failed += 1;
      console.log(`${file}: step ${mismatch.step} (${mismatch.action}), ${mismatch.what} differs`);
      console.log(`  model: ${JSON.stringify(mismatch.model)}`);
      console.log(`  code:  ${JSON.stringify(mismatch.code)}`);
    }
  }
  console.log(`${files.length - failed} of ${files.length} traces agree (${steps} steps)`);
  process.exit(failed === 0 ? 0 : 1);
}
