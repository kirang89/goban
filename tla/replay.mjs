// @ts-check
// Replays TLA+ traces (tla/traces.sh) through the JavaScript and reports the first step where
// the code and the model disagree. Usage: node tla/replay.mjs <file or folder>...
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createTestEngine, IllegalMoveError } from '../src/engine.mjs';
import { acceptScore, goToMove, newGame, pass, play, resign, resumePlay, setMode } from '../src/game.mjs';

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
  if (trace.model === 'Engine') { return replayEngine(trace.steps); }
  if (trace.model === 'Game') { return replayGame(trace.steps); }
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
      if (action === 'Play') { engine.play({ x: args.x, y: args.y }); }
      else if (action === 'Pass') { engine.pass(); }
      else if (action !== 'Init') { return at('action', action, 'unknown action'); }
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
      if (JSON.stringify(model) !== JSON.stringify(code)) { return at(what, model, code); }
    }
  }
  return null;
}

/**
 * @typedef {import('../src/game.mjs').Game} Game
 * @typedef {{ kind: string, x?: number, y?: number, color: string }|null} MoveJson
 * @typedef {{ parent: number|null, engine: number }} RecordNode
 */

const HOLDERS = ['h1', 'h2'];

/** A move from the model's JSON or from a game, as one comparable shape. @param {any} move @returns {MoveJson} */
const moveShape = move => {
  if (!move) { return null; }
  if (move.kind === 'pass') { return { kind: 'pass', color: move.color }; }
  const { x, y } = move.point ?? move;
  return { kind: 'play', x, y, color: move.color };
};

/**
 * Game.tla's Phase for any record node of a value (the JSON only has it at the cursor), so that
 * `resumed` is checked at every node. @param {any} state @param {any} value @param {number} i
 */
function modelPhase(state, value, i) {
  const isPass = (/** @type {number} */ n) => state.engine[value.record[n].engine].move?.kind === 'pass';
  const parent = value.record[i].parent;
  if (value.ended && value.ended.at === i) { return 'over'; }
  if (value.resumed.includes(i)) { return 'playing'; }
  if (parent === null || !isPass(i)) { return 'playing'; }
  if (value.resumed.includes(parent)) { return 'playing'; }
  return isPass(parent) ? 'scoring' : 'playing';
}

/**
 * What a game value shows at every node of its record. The game exposes one position at a time, so
 * this visits each node with goToMove (which doesn't change the value).
 * @param {Game} game
 */
function nodesOf(game) {
  return game.moves.map(summary => {
    const at = goToMove(game, summary.id);
    if (!at.ok) { throw new Error(`goToMove refused a move of the value: ${at.error.code}`); }
    const g = at.game;
    return {
      id: summary.id,
      parentId: summary.parentId,
      move: moveShape(summary.move),
      phase: g.phase,
      stones: g.stones.map(({ x, y, color }) => ({ x, y, color })),
      toPlay: g.toPlay,
      children: g.current.children,
      resigned: g.phase === 'over' && /\+R$/.test(g.score?.result ?? ''),
    };
  });
}

/**
 * Plays a Game trace on two callers' values of `src/game.mjs`. Each action goes to the function of
 * the same name, and must be accepted. Fork copies a value; GoToMove names a record index, which
 * is that node's ID in the value. After every step, each caller's value is compared with the model:
 *
 * - mode, the node being viewed, its phase, and the phase of every other node (which checks
 *   `resumed`, which the code doesn't expose)
 * - the result: where the game ended, and whether by an accepted score or a resignation
 * - the latest move, the path from the start to the move viewed, and the main line
 * - the record's tree: each node's parent, children in order, and move
 * - the stones and player to move at every node
 * - IDs: the model's engine index and the code's move ID name each other, one to one, in both
 *   callers' values and over the whole run (built in order of appearance)
 *
 * Not compared, because the model leaves them out: prisoners, scores, who won, marks, comments.
 *
 * It also tries, on each caller's value, every action the model has a say on (pass, resign,
 * acceptScore, resumePlay, play at every point) and checks the code allows it exactly when the
 * model's `refused` list is empty, and otherwise refuses with the list's first code.
 * @param {Step[]} steps
 * @returns {Mismatch|null}
 */
export function replayGame(steps) {
  const size = steps[0].state.size;
  /** @type {Record<string, Game>} */
  const values = {};
  /** @type {Map<number, string>} */
  const idOf = new Map();
  /** @type {Map<string, number>} */
  const engineOf = new Map();
  for (const [index, { action, args, state }] of steps.entries()) {
    const at = (/** @type {string} */ what, /** @type {unknown} */ model, /** @type {unknown} */ code) =>
      ({ step: index, action, what, model, code });
    // The trace's own list of what was allowed must allow the action it then took.
    const allowed = index > 0 && ACTIONS.has(action) && modelRefusals(steps[index - 1].state.values[args.h].refused, action, args);
    if (allowed && allowed.length > 0) { return at('trace allows its own action', [], allowed); }
    if (action === 'Init') {
      // Both callers start with the same value of one new game, as in the model.
      for (const h of HOLDERS) { values[h] = values.h1 ?? newGame({ size, mode: state.values[h].mode }); }
    } else if (action === 'Fork') {
      values[args.g] = values[args.h];
    } else {
      const current = values[args.h];
      let result;
      if (action === 'Play') { result = play(current, { x: args.x, y: args.y }); }
      else if (action === 'Pass') { result = pass(current); }
      else if (action === 'Resign') { result = resign(current); }
      else if (action === 'AcceptScore') { result = acceptScore(current); }
      else if (action === 'ResumePlay') { result = resumePlay(current); }
      else if (action === 'SetMode') { result = setMode(current, args.mode); }
      else if (action === 'GoToMove') {
        const id = current.moves[args.node]?.id;
        if (id === undefined) { return at('record index', args.node, `the value has ${current.moves.length} moves`); }
        result = goToMove(current, id);
      } else { return at('action', action, 'unknown action'); }
      if (!result.ok) { return at('accepted', true, `refused: ${result.error.code}`); }
      values[args.h] = result.game;
    }
    for (const h of HOLDERS) {
      const mismatch = compareValue(state, state.values[h], values[h], idOf, engineOf);
      if (mismatch) { return at(`${h}: ${mismatch[0]}`, mismatch[1], mismatch[2]); }
    }
    for (const h of HOLDERS) {
      if (h !== HOLDERS[0] && values[h] === values[HOLDERS[0]]) { continue; } // the same value, the same refusals
      const mismatch = compareRefusals(values[h], state.values[h].refused, size);
      if (mismatch) { return at(`${h}: ${mismatch[0]}`, mismatch[1], mismatch[2]); }
    }
  }
  return null;
}

/** Whether two values are the same as JSON. @param {unknown} a @param {unknown} b */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The moves from the start to move i, following parents back.
 * @param {number|undefined} i @param {(n: number) => number|null|undefined} parentOf @param {(n: number) => unknown} moveOf
 */
function pathOf(i, parentOf, moveOf) {
  const path = [];
  for (let n = i; n !== null && n !== undefined && n > 0; n = parentOf(n)) { path.unshift(moveOf(n)); }
  return path;
}

/**
 * One caller's value against the model's. Returns [what, model, code] for the first difference.
 * @param {any} state @param {any} value the model's value @param {Game} game
 * @param {Map<number, string>} idOf engine index to move ID @param {Map<string, number>} engineOf
 * @returns {[string, unknown, unknown]|null}
 */
function compareValue(state, value, game, idOf, engineOf) {
  const nodes = nodesOf(game);
  /** @type {RecordNode[]} */
  const record = value.record;
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const cursor = index.get(game.current.id);
  const overAt = nodes.findIndex(node => node.phase === 'over');
  // The main line follows each move's first continuation; the path goes back by parents.
  const firstChild = (/** @type {number} */ i) => nodes[i].children.length ? index.get(nodes[i].children[0]) : undefined;
  let latest = 0;
  for (let next = firstChild(0); next !== undefined; next = firstChild(next)) { latest = next; }
  const modelMove = (/** @type {number} */ n) => moveShape(state.engine[record[n].engine].move);
  const codeParent = (/** @type {number} */ n) => nodes[n].parentId === null ? null : index.get(nodes[n].parentId);
  /** @type {[string, unknown, unknown][]} */
  const checks = [
    ['record size', record.length, nodes.length],
    ['mode', value.mode, game.mode],
    ['cursor', value.cursor, cursor],
    ['phase', value.phase, game.phase],
    ['ended', value.ended, overAt < 0 ? null : { at: overAt, counted: !nodes[overAt].resigned }],
    ['latest', value.latest, latest],
    ['path to the move viewed', pathOf(value.cursor, n => record[n].parent, modelMove), pathOf(cursor, codeParent, n => nodes[n].move)],
    ['main line', pathOf(value.latest, n => record[n].parent, modelMove), pathOf(latest, codeParent, n => nodes[n].move)],
    ['parents', record.map(node => node.parent), nodes.map((_, n) => codeParent(n))],
    ['children', record.map((_, n) => record.flatMap((node, j) => node.parent === n ? [j] : [])), nodes.map(node => node.children.map(id => index.get(id)))],
    ['moves', record.map((_, n) => modelMove(n)), nodes.map(node => node.move)],
    ['phases', record.map((_, n) => modelPhase(state, value, n)), nodes.map(node => node.phase)],
    ['stones', record.map(node => state.engine[node.engine].stones), nodes.map(node => node.stones)],
    ['toPlay', record.map(node => state.engine[node.engine].toPlay), nodes.map(node => node.toPlay)],
  ];
  for (const [what, model, code] of checks) { if (!same(model, code)) { return [what, model, code]; } }
  // IDs: engine index and move ID name each other, one to one, over the whole run.
  for (const [i, node] of record.entries()) {
    const id = nodes[i].id;
    const known = idOf.get(node.engine);
    const engineIndex = engineOf.get(id);
    if (known !== undefined && known !== id) { return ['ids: engine node has two IDs', { engine: node.engine, id: known }, { engine: node.engine, id }]; }
    if (engineIndex !== undefined && engineIndex !== node.engine) { return ['ids: ID names two engine nodes', { id, engine: engineIndex }, { id, engine: node.engine }]; }
    idOf.set(node.engine, id);
    engineOf.set(id, node.engine);
  }
  return null;
}

const ACTIONS = new Set(['Play', 'Pass', 'Resign', 'AcceptScore', 'ResumePlay', 'SetMode']);

/**
 * Why the model refuses an action in a value, as a list of codes in the code's order of checks
 * (empty: allowed). `refused` is the `refused` field of the model's value.
 * @param {any} refused @param {string} action @param {{ x?: number, y?: number }} args @returns {string[]}
 */
function modelRefusals(refused, action, args) {
  if (action === 'Pass') { return refused.pass; }
  if (action === 'Resign') { return refused.resign; }
  if (action === 'AcceptScore') { return refused.acceptScore; }
  if (action === 'ResumePlay') { return refused.resumePlay; }
  if (action === 'SetMode') { return refused.setMode; }
  const point = refused.play.points.find((/** @type {Refused} */ r) => r.x === args.x && r.y === args.y);
  return [...refused.play.blocked, ...(point ? [point.reason] : [])];
}

/**
 * Tries every action the model has a say on, on the caller's value, and checks the code refuses
 * it exactly when the model does, with the first of the model's reasons. A value is immutable, so
 * trying an action changes nothing. Plays are tried at every point of the board, and a point off
 * the board and a move ID that isn't in the game are tried too (the model has no counterpart, the
 * code must refuse them as `off-board` and `unknown-move`).
 * @param {Game} game @param {any} refused @param {number} size
 * @returns {[string, unknown, unknown]|null}
 */
function compareRefusals(game, refused, size) {
  /** @type {[string, () => import('../src/game.mjs').Result, string[]][]} */
  const tries = [
    ['pass', () => pass(game), refused.pass],
    ['resign', () => resign(game), refused.resign],
    ['acceptScore', () => acceptScore(game), refused.acceptScore],
    ['resumePlay', () => resumePlay(game), refused.resumePlay],
    ['setMode to the other mode', () => setMode(game, game.mode === 'play' ? 'review' : 'play'), refused.setMode],
    ['play off the board', () => play(game, { x: size, y: 0 }), ['off-board']],
    ['goToMove of an unknown move', () => goToMove(game, 'no-such-move'), ['unknown-move']],
  ];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) { tries.push([`play ${x},${y}`, () => play(game, { x, y }), modelRefusals(refused, 'Play', { x, y })]); }
  }
  for (const [what, run, reasons] of tries) {
    const result = run();
    const code = result.ok ? 'allowed' : result.error.code;
    const model = reasons.length === 0 ? 'allowed' : reasons[0];
    if (code !== model) { return [`refusal of ${what} (model's reasons: ${reasons.join(', ') || 'none'})`, model, code]; }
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
        if (!(error instanceof IllegalMoveError)) { throw error; }
        refused.push({ x, y, reason: error.reason });
      }
    }
  }
  return refused;
}

/** @param {string} path @returns {string[]} */
function traceFiles(path) {
  if (!statSync(path).isDirectory()) { return [path]; }
  return readdirSync(path).filter(name => name.endsWith('.json')).sort().map(name => join(path, name));
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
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
