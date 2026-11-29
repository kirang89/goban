// @ts-check

// The game core. A game is an immutable value; every function here takes one and returns a new one
// (or the same one, when nothing changes), so callers can keep, compare and discard values freely.
// It imports nothing from the board or the DOM: Node agents and servers can import it directly.
//
// Inside, a value is an SGF document (the record) plus where it is viewed, the scoring statuses and
// the result. The rules come from the internal engine, which replays the record. The engine is
// shared by every value derived from one new or opened game and only ever grows, so a value maps its
// record's nodes onto the engine's: trying a move from any value costs one engine step, not a replay.
// All of that is kept in a module-private WeakMap, so values can't be forged and serialise to their
// public fields alone.

import { IllegalMoveError } from './engine.mjs';
import { nodeNotes, nodeValues, parseSgf, replaySgf, rootValue, SgfError, SgfReplayError, withMarks, withProperties } from './sgf.mjs';
import { DEFAULT_KOMI, key, regionAt, score as count } from './scoring.mjs';

/** @import { Action, Color, Game, GoError, GroupStatus, Move, Mark, Mode, MoveId, MoveSummary, Point, Result, Rules, Score, Shape, Size } from './game.mjs' */
/** @import { Engine, EngineState } from './engine.mjs' */
/** @import { SgfDocument, SgfNode } from './sgf.mjs' */

const SIZES = new Set([9, 13, 19]);
const RULES = new Set(['japanese', 'chinese']);
const MODES = new Set(['play', 'review']);
const SHAPES = ['circle', 'triangle', 'square', 'cross', 'dot'];
const STATUSES = new Set(['alive', 'dead', 'seki']);
const LETTERS = 'abcdefghijklmnopqrs';

/**
 * The result, at the move where the game ended. `counted` results come with a count there (an
 * accepted score, or a file's TB/TW); others (resignation, time, a file's bare RE) don't.
 * @typedef {{ text: string, node: number, counted: boolean }} Ended
 */
/**
 * Everything a value is, beyond its public fields. Node numbers are indices into `record.nodes`.
 * @typedef {{
 *   record: SgfDocument,
 *   engine: Engine,
 *   map: readonly number[],
 *   serial: number,
 *   cursor: number,
 *   rules: Rules,
 *   komi: number,
 *   handicap: number,
 *   mode: Mode,
 *   statuses: ReadonlyMap<number, ReadonlyMap<string, 'dead'|'seki'>>,
 *   ended: Ended|null,
 *   resumed: ReadonlySet<number>,
 *   live: boolean,
 *   finished: boolean,
 * }} Inside
 *   `map`: each record node's engine node. `serial`: which new or opened game the engine belongs to,
 *   for move IDs. `statuses`: scoring statuses by node, by stone ("x,y"); a missing stone is alive.
 *   `resumed`: moves where scoring was declined, so play goes on after the two passes.
 *   `live`: the game has been in play mode. A live game's latest move belongs to play mode, so
 *   review can't go on from it or change its result. `finished`: opened from a file, so a record to
 *   review, never in play mode, and its result stays the file's.
 */

/** @type {WeakMap<object, Inside>} */
const inside = new WeakMap();
let serials = 0;

// A programmer error in a direct call. apply turns these, and only these, into 'invalid-action'.
class ArgumentTypeError extends TypeError {}

const MESSAGES = {
  occupied: 'That point already has a stone.',
  suicide: 'That move would leave its own stones without liberties.',
  ko: 'Ko: that recapture has to wait a move.',
  'off-board': 'That point is off the board.',
  'game-over': 'The game is over.',
  scoring: 'The game is being scored. Resume play to play on.',
  'not-scoring': 'The game isn’t being scored.',
  'not-at-latest-move': 'This is a live game: moves are played at the latest move.',
  'not-a-group': 'There are no stones there.',
  'not-in-review': 'Marks and comments are for review mode.',
  'live-game': 'This is a live game: it goes on from its latest move in play mode.',
  'finished-record': 'This game was opened from a file: it\u2019s a finished record, so it stays in review mode and its result stays as it is.',
  'unknown-move': 'That move isn’t in this game.',
};

/** @param {Game} game @returns {Result} */
const ok = game => Object.freeze({ ok: true, game });

/**
 * @param {GoError['code']} code @param {Record<string, unknown>} [details] @param {string} [message]
 * @returns {Result}
 */
function refuse(code, details = {}, message = MESSAGES[/** @type {keyof typeof MESSAGES} */ (code)]) {
  return Object.freeze({ ok: false, error: /** @type {GoError} */ (Object.freeze({ code, ...details, message })) });
}

/** @param {unknown} value */
const show = value => {
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
};

/** @param {unknown} game @returns {Inside} */
function open(game) {
  const data = inside.get(/** @type {object} */ (game));
  if (!data) { throw new TypeError('Expected a game made by newGame, openSgf or another game function.'); }
  return data;
}

/** @param {unknown} point @returns {Point} */
function checkPoint(point) {
  const p = /** @type {Partial<Point>|null} */ (point);
  if (p === null || typeof p !== 'object' || !Number.isInteger(p.x) || !Number.isInteger(p.y)) {
    throw new ArgumentTypeError(`A point is { x, y } with integer coordinates; got ${show(point)}.`);
  }
  return Object.freeze({ x: /** @type {number} */ (p.x), y: /** @type {number} */ (p.y) });
}

/** @param {unknown} mode @returns {Mode} */
function checkMode(mode) {
  if (!MODES.has(/** @type {string} */ (mode))) { throw new ArgumentTypeError(`Mode must be 'play' or 'review'; got ${show(mode)}.`); }
  return /** @type {Mode} */ (mode);
}

/** @param {Inside} data @param {Point} p */
const onBoard = (data, p) => p.x >= 0 && p.y >= 0 && p.x < sizeOf(data) && p.y < sizeOf(data);

// --- Reading a value's record ------------------------------------------------------------------

/** @type {WeakMap<SgfDocument, number[][]>} */
const childLists = new WeakMap();

/** Each node's continuations, in order. @param {SgfDocument} record */
function childrenOf(record) {
  let lists = childLists.get(record);
  if (!lists) {
    lists = record.nodes.map(() => /** @type {number[]} */ ([]));
    for (const [id, node] of record.nodes.entries()) { if (node.parentId !== null) { lists[node.parentId].push(id); } }
    childLists.set(record, lists);
  }
  return lists;
}

/** The latest move of the main line, which follows each move's first continuation. @param {SgfDocument} record */
function latestOf(record) {
  const children = childrenOf(record);
  let id = 0;
  while (children[id].length) { id = children[id][0]; }
  return id;
}

/** @type {WeakMap<SgfNode, { marks: readonly Mark[], comment: string|null }>} */
const notes = new WeakMap();

/** @param {SgfDocument} record @param {number} id */
function notesOf(record, id) {
  const node = record.nodes[id];
  let found = notes.get(node);
  if (!found) {
    const { marks, comment } = nodeNotes(record, id);
    found = Object.freeze({ marks: Object.freeze(marks.map(mark => Object.freeze({ ...mark, at: Object.freeze({ ...mark.at }) }))), comment });
    notes.set(node, found);
  }
  return found;
}

/** The position at a record node. @param {Inside} data @param {number} id @returns {EngineState} */
const stateAt = (data, id) => data.engine.getNode(data.map[id]).state;
/** @param {Inside} data @returns {Size} */
const sizeOf = data => stateAt(data, 0).size;
/** @param {Inside} data @param {number} id @returns {MoveId} */
const idOf = (data, id) => `${data.serial.toString(36)}-${data.map[id].toString(36)}`;

/** @type {WeakMap<readonly number[], Map<string, number>>} */
const lookups = new WeakMap();

/** The record node a move ID names in this value, if any. @param {Inside} data @param {string} move */
function nodeOf(data, move) {
  let lookup = lookups.get(data.map);
  if (!lookup) {
    lookup = new Map(data.map.map((_, id) => [idOf(data, id), id]));
    lookups.set(data.map, lookup);
  }
  return lookup.get(move);
}

/** @param {Inside} data @returns {Game['phase']} */
function phaseOf(data) {
  if (data.ended?.node === data.cursor) { return 'over'; }
  if (data.resumed.has(data.cursor)) { return 'playing'; }
  const parent = data.record.nodes[data.cursor].parentId;
  if (stateAt(data, data.cursor).lastMove?.kind !== 'pass' || parent === null) { return 'playing'; }
  // After play resumes, the passes before it don't count: scoring waits for two more.
  if (data.resumed.has(parent)) { return 'playing'; }
  return stateAt(data, parent).lastMove?.kind === 'pass' ? 'scoring' : 'playing';
}

// --- Making values ------------------------------------------------------------------------------

/** A read-only, enumerable property holding value. @param {unknown} value */
const field = value => ({ value, enumerable: true });

/** @param {Inside} data @returns {Game} */
function make(data) {
  const state = stateAt(data, data.cursor);
  const parent = data.record.nodes[data.cursor].parentId;
  const { marks, comment } = notesOf(data.record, data.cursor);
  const phase = phaseOf(data);
  /** @type {readonly MoveSummary[]|undefined} */
  let moves;
  /** @type {Score|null|undefined} */
  let scored;
  const game = {};
  // moves and score are worked out on first read: an agent trying many moves rarely reads them.
  Object.defineProperties(game, {
    size: field(state.size),
    rules: field(data.rules),
    komi: field(data.komi),
    mode: field(data.mode),
    stones: { get: () => state.stones, enumerable: true },
    toPlay: field(state.next),
    prisoners: field(state.captures),
    lastMove: field(state.lastMove),
    moveNumber: field(state.moveNumber),
    current: field(Object.freeze({
      id: idOf(data, data.cursor),
      parentId: parent === null ? null : idOf(data, parent),
      children: Object.freeze(childrenOf(data.record)[data.cursor].map(id => idOf(data, id))),
      marks,
      comment,
    })),
    moves: { get: () => (moves ??= movesOf(data)), enumerable: true },
    phase: field(phase),
    score: { get: () => (scored === undefined ? (scored = scoreOf(data, phase)) : scored), enumerable: true },
  });
  Object.freeze(game);
  inside.set(game, data);
  return /** @type {Game} */ (game);
}

/** @param {Inside} data @returns {readonly MoveSummary[]} */
function movesOf(data) {
  return Object.freeze(data.record.nodes.map((node, id) => {
    const state = stateAt(data, id);
    return Object.freeze({
      id: idOf(data, id),
      parentId: node.parentId === null ? null : idOf(data, node.parentId),
      move: state.lastMove,
      moveNumber: state.moveNumber,
    });
  }));
}

/** Starts a value for a new or opened record: one engine, rules from the record, the file's result. */
/** @param {SgfDocument} record @param {Mode} mode @param {boolean} finished @returns {Game} */
function fresh(record, mode, finished) {
  const rules = rulesFrom(rootValue(record, 'RU'));
  const km = Number.parseFloat(rootValue(record, 'KM') ?? '');
  const ha = Number.parseInt(rootValue(record, 'HA') ?? '', 10);
  /** @type {Inside} */
  const data = {
    record,
    engine: replaySgf(record),
    map: Object.freeze(record.nodes.map((_, id) => id)),
    serial: ++serials,
    cursor: 0,
    rules,
    komi: Number.isFinite(km) ? km : DEFAULT_KOMI[rules],
    handicap: ha >= 2 ? ha : 0,
    mode,
    statuses: new Map(),
    ended: null,
    resumed: new Set(),
    live: mode === 'play',
    finished,
  };
  Object.assign(data, resultFromFile(data));
  return make(data);
}

/** @param {Size} size @param {Rules} rules @param {number} komi */
const emptyRecord = (size, rules, komi) =>
  parseSgf(`(;FF[4]GM[1]CA[UTF-8]SZ[${size}]KM[${komi}]RU[${rules === 'chinese' ? 'Chinese' : 'Japanese'}])`);

/** Rules named by an SGF RU value: Chinese, AGA and New Zealand count area; the rest count territory. @param {string|undefined} value @returns {Rules} */
const rulesFrom = value => /chinese|aga|nz|new zealand|area/i.test(value ?? '') ? 'chinese' : 'japanese';

/** SGF points ("cd") and compressed rectangles ("aa:cc") as "x,y" keys. @param {string} value */
function pointKeys(value) {
  const [from, to = from] = value.split(':');
  const [x1, y1, x2, y2] = [from[0], from[1], to[0], to[1]].map(c => (c ?? '').charCodeAt(0) - 97);
  if (![x1, y1, x2, y2].every(v => v >= 0 && v < 19)) { return []; }
  const keys = [];
  for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) { keys.push(key(x, y)); }
  }
  return keys;
}

/**
 * A file's RE ends the game at the last move of its main line. TB and TW there, if any, give the
 * count: a group with a stone on the other side's territory was dead, and under Japanese rules a
 * living group bordering an area the count would give someone, but the file doesn't, is in seki.
 * @param {Inside} data @returns {Pick<Inside, 'statuses'|'ended'>}
 */
function resultFromFile(data) {
  const { record } = data;
  const text = rootValue(record, 'RE')?.trim();
  if (!text) { return { statuses: new Map(), ended: null }; }
  const node = latestOf(record);
  const listed = (/** @type {string} */ name) => new Set(nodeValues(record, node, name).flatMap(pointKeys));
  const tb = listed('TB'), tw = listed('TW');
  const counted = tb.size + tw.size > 0;
  /** @type {Map<string, 'dead'|'seki'>} */
  const statuses = new Map();
  if (counted) {
    const state = stateAt(data, node);
    const groups = groupsOf(state.size, state.stones);
    for (const group of groups) {
      const theirs = group.color === 'black' ? tw : tb;
      if (group.stones.some(p => theirs.has(key(p.x, p.y)))) { for (const p of group.stones) { statuses.set(key(p.x, p.y), 'dead'); } }
    }
    if (data.rules === 'japanese') {
      const first = count(state, { rules: data.rules, komi: data.komi, handicap: data.handicap, dead: new Set(statuses.keys()), neutral: new Set() });
      const left = new Set([...first.territory.black, ...first.territory.white].flatMap(p => { const k = key(p.x, p.y); return tb.has(k) || tw.has(k) ? [] : [k]; }));
      for (const group of groups) {
        if (statuses.has(key(group.stones[0].x, group.stones[0].y))) { continue; }
        if (group.stones.some(p => neighbours(state.size, p).some(n => left.has(key(n.x, n.y))))) {
          for (const p of group.stones) { statuses.set(key(p.x, p.y), 'seki'); }
        }
      }
    }
  }
  return { statuses: new Map([[node, statuses]]), ended: { text, node, counted } };
}

// --- Counting -----------------------------------------------------------------------------------

/** @param {number} size @param {Point} p */
function neighbours(size, { x, y }) {
  return [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }]
    .filter(n => n.x >= 0 && n.y >= 0 && n.x < size && n.y < size);
}

/**
 * Every group on the board, in reading order, each with its stones in reading order.
 * @param {number} size @param {readonly { x: number, y: number, color: Color }[]} stones
 */
function groupsOf(size, stones) {
  const colors = new Map(stones.map(stone => [key(stone.x, stone.y), stone.color]));
  const seen = new Set();
  /** @type {{ stones: Point[], color: Color }[]} */
  const groups = [];
  for (const stone of stones) {
    if (seen.has(key(stone.x, stone.y))) { continue; }
    /** @type {Point[]} */
    const found = [];
    const stack = [{ x: stone.x, y: stone.y }];
    seen.add(key(stone.x, stone.y));
    while (stack.length) {
      const p = /** @type {Point} */ (stack.pop());
      found.push(p);
      for (const n of neighbours(size, p)) {
        const k = key(n.x, n.y);
        if (!seen.has(k) && colors.get(k) === stone.color) { seen.add(k); stack.push(n); }
      }
    }
    found.sort((a, b) => a.y - b.y || a.x - b.x);
    groups.push({ stones: found, color: stone.color });
  }
  return groups;
}

/** The group at a point, or none. @param {Inside} data @param {Point} at */
function groupAtPoint(data, at) {
  const state = stateAt(data, data.cursor);
  return groupsOf(state.size, state.stones).find(group => group.stones.some(p => p.x === at.x && p.y === at.y));
}

/**
 * The count at a scored move. Dead groups come off the board; under Japanese rules, the empty areas a
 * seki group touches count for nobody. Under Chinese rules seki changes nothing: its eyes count for
 * their owner, and shared liberties border both colours anyway.
 * @param {Inside} data @param {number} id
 */
function countAt(data, id) {
  const state = stateAt(data, id);
  const statuses = data.statuses.get(id) ?? new Map();
  const dead = new Set([...statuses].flatMap(([k, status]) => status === 'dead' ? [k] : []));
  const neutral = new Set();
  if (data.rules === 'japanese') {
    for (const [k, status] of statuses) {
      if (status !== 'seki') { continue; }
      const [x, y] = k.split(',').map(Number);
      for (const n of neighbours(state.size, { x, y })) {
        if (neutral.has(key(n.x, n.y))) { continue; }
        for (const point of regionAt(state.size, state.stones, dead, n)) { neutral.add(point); }
      }
    }
  }
  const counted = count(state, { rules: data.rules, komi: data.komi, handicap: data.handicap, dead, neutral });
  const groups = groupsOf(state.size, state.stones).map(group => Object.freeze({
    stones: Object.freeze(group.stones.map(p => Object.freeze(p))),
    color: group.color,
    status: /** @type {GroupStatus} */ (statuses.get(key(group.stones[0].x, group.stones[0].y)) ?? 'alive'),
  }));
  return { ...counted, groups };
}

/** Frozen copies of points. @param {readonly Point[]} points */
const frozen = points => Object.freeze(points.map(p => Object.freeze({ x: p.x, y: p.y })));

/** @param {Inside} data @param {Game['phase']} phase @returns {Score|null} */
function scoreOf(data, phase) {
  if (phase === 'playing') { return null; }
  const { ended } = data;
  if (phase === 'over' && ended && !ended.counted) {
    return Object.freeze({ result: ended.text, black: null, white: null, territory: Object.freeze({ black: frozen([]), white: frozen([]) }), dame: frozen([]), groups: Object.freeze([]) });
  }
  const counted = countAt(data, data.cursor);
  return Object.freeze({
    // An opened file's result stands as written, even if this count would differ.
    result: phase === 'over' && ended ? ended.text : counted.result,
    black: counted.black,
    white: counted.white,
    territory: Object.freeze({ black: frozen(counted.territory.black), white: frozen(counted.territory.white) }),
    dame: frozen(counted.neutral),
    groups: Object.freeze(counted.groups),
  });
}

// --- Making and saving games --------------------------------------------------------------------

/** @param {unknown} komi */
const validKomi = komi => typeof komi === 'number' && Number.isFinite(komi) && Math.abs(komi) <= 100 && Number.isInteger(komi * 2);

/**
 * @param {{ size?: Size, rules?: Rules, komi?: number, mode?: Mode }} [options]
 * @returns {Game}
 */
export function newGame(options = {}) {
  if (options === null || typeof options !== 'object') { throw new TypeError(`newGame options are an object; got ${show(options)}.`); }
  const { size = 19, rules = 'japanese', komi = DEFAULT_KOMI[rules] ?? 0, mode = 'play' } = options;
  if (!SIZES.has(size)) {
    throw typeof size === 'number' ? new RangeError(`Board size must be 9, 13 or 19; got ${size}.`) : new TypeError(`Board size must be 9, 13 or 19; got ${show(size)}.`);
  }
  if (!RULES.has(rules)) { throw new TypeError(`Rules must be 'japanese' or 'chinese'; got ${show(rules)}.`); }
  if (typeof komi !== 'number') { throw new TypeError(`Komi is a number; got ${show(komi)}.`); }
  if (!validKomi(komi)) { throw new RangeError(`Komi must be a whole or half number up to 100; got ${komi}.`); }
  return fresh(emptyRecord(size, rules, komi), checkMode(mode), false);
}

/**
 * Opens a file as a finished record: in review mode for good, with the file's result, as online
 * servers treat a game loaded from SGF.
 * @param {string|Uint8Array} text @returns {Result}
 */
export function openSgf(text) {
  // oxlint-disable-next-line @nkzw/no-instanceof -- Bytes are a Uint8Array; there's no other check for one.
  if (typeof text !== 'string' && !(text instanceof Uint8Array)) { throw new ArgumentTypeError(`SGF is text or bytes; got ${show(text)}.`); }
  if (arguments[1] !== undefined) {
    throw new ArgumentTypeError('openSgf takes only the text: an opened file is a finished record, shown in review mode.');
  }
  let record;
  try {
    record = parseSgf(text);
    return ok(fresh(record, 'review', true));
  } catch (error) {
    if (error instanceof SgfReplayError) {
      const node = error.nodeId ?? Number(/node (\d+)/.exec(error.message)?.[1] ?? 1) - 1;
      return refuse('unplayable-sgf', { move: Math.max(0, node) }, `That SGF record can’t be played through on this board: ${error.detail}.`);
    }
    if (error instanceof SgfError) {
      const at = Number(/at character (\d+)/.exec(error.message)?.[1] ?? 0);
      return refuse('invalid-sgf', { at }, `That file isn’t a valid SGF record: ${error.detail}.`);
    }
    throw error;
  }
}

/** @param {Game} game @returns {string} */
export function saveSgf(game) {
  const { record } = open(game);
  return record.toText();
}

// --- Moves --------------------------------------------------------------------------------------

/**
 * Play mode is a live game: changes happen only at the latest move of the main line. Review of a
 * live game is the other way round: anything but that move, so moves tried out never become part
 * of the game.
 * @param {Inside} data
 */
function notLive(data) {
  if (data.mode === 'play') { return data.cursor === latestOf(data.record) ? undefined : refuse('not-at-latest-move'); }
  return liveEnd(data);
}

/** In review, a live game's latest move is play mode's to change. @param {Inside} data */
function liveEnd(data) {
  return data.mode === 'review' && data.live && data.cursor === latestOf(data.record) ? refuse('live-game') : undefined;
}

/** A finished record's result is the file's: review can't end the game or take the result back. @param {Inside} data */
const finishedResult = data => (data.finished ? refuse('finished-record') : undefined);

/**
 * A game ends only at the latest move of its main line, in either mode: that's where an SGF file's
 * one result (RE) belongs, and where opening the file puts it back.
 * @param {Inside} data
 */
function notLatest(data) {
  if (data.cursor === latestOf(data.record)) { return liveEnd(data); }
  return data.mode === 'play' ? refuse('not-at-latest-move') : refuse('not-at-latest-move', {}, 'A game ends at the latest move of its main line.');
}

/** Moves and passes wait once the game is over, and while it is being scored. @param {Inside} data */
function notPlaying(data) {
  const phase = phaseOf(data);
  if (phase === 'over') { return refuse('game-over'); }
  if (phase === 'scoring') { return refuse('scoring'); }
}

/** @param {Inside} data @param {Partial<Inside>} changes */
const next = (data, changes) => ok(make({ ...data, ...changes }));

/**
 * After the engine played or passed from this value's move: go to that move, adding it to the record
 * unless the record already has it.
 * @param {Inside} data
 */
function moved(data) {
  const engineNode = data.engine.getNode();
  const move = /** @type {Move} */ (engineNode.state.lastMove);
  const record = data.record.withMove(data.cursor, move);
  return next(data, { record, map: Object.freeze([...data.map, engineNode.id]), cursor: record.nodes.length - 1 });
}

/** The record's continuation from this move that plays `move`, if any. @param {Inside} data @param {(move: Move|null) => boolean} same */
const continuation = (data, same) => childrenOf(data.record)[data.cursor].find(id => same(stateAt(data, id).lastMove));

/** @param {Game} game @param {Point} point @returns {Result} */
export function play(game, point) {
  const data = open(game);
  const p = checkPoint(point);
  if (!onBoard(data, p)) { return refuse('off-board', { point: p }); }
  const refused = notLive(data) ?? notPlaying(data);
  if (refused) { return refused; }
  const color = stateAt(data, data.cursor).next;
  // Playing an existing continuation goes to it instead of copying it.
  const existing = continuation(data, move => move?.kind === 'play' && move.color === color && move.point.x === p.x && move.point.y === p.y);
  if (existing !== undefined) { return next(data, { cursor: existing }); }
  data.engine.goTo(data.map[data.cursor]);
  try {
    data.engine.play(p);
  } catch (error) {
    if (error instanceof IllegalMoveError && error.reason !== 'out-of-bounds') { return refuse(error.reason, { point: p }); }
    throw error;
  }
  return moved(data);
}

/** @param {Game} game @returns {Result} */
export function pass(game) {
  const data = open(game);
  const refused = notLive(data) ?? notPlaying(data);
  if (refused) { return refused; }
  const color = stateAt(data, data.cursor).next;
  const existing = continuation(data, move => move?.kind === 'pass' && move.color === color);
  if (existing !== undefined) { return next(data, { cursor: existing }); }
  data.engine.goTo(data.map[data.cursor]);
  data.engine.pass();
  return moved(data);
}

/** @param {Game} game @returns {Result} */
export function resign(game) {
  const data = open(game);
  const refused = notLatest(data) ?? finishedResult(data) ?? (phaseOf(data) === 'over' ? refuse('game-over') : undefined);
  if (refused) { return refused; }
  // The player to move resigns.
  const text = `${stateAt(data, data.cursor).next === 'black' ? 'W' : 'B'}+R`;
  const record = withProperties(data.record, 0, { RE: [text] });
  return next(data, { record, ended: { text, node: data.cursor, counted: false } });
}

// --- Navigation ---------------------------------------------------------------------------------

/** @param {Inside} data @param {number} id @param {Game} game */
const goTo = (data, id, game) => (id === data.cursor ? ok(game) : next(data, { cursor: id }));

/** @param {Game} game @param {MoveId} move @returns {Result} */
export function goToMove(game, move) {
  const data = open(game);
  if (typeof move !== 'string') { throw new ArgumentTypeError(`A move ID is a string; got ${show(move)}.`); }
  const id = nodeOf(data, move);
  return id === undefined ? refuse('unknown-move', { move }) : goTo(data, id, game);
}

/** @param {Game} game @returns {Result} */
export function nextMove(game) {
  const data = open(game);
  return goTo(data, childrenOf(data.record)[data.cursor][0] ?? data.cursor, game);
}

/** @param {Game} game @returns {Result} */
export function previousMove(game) {
  const data = open(game);
  return goTo(data, data.record.nodes[data.cursor].parentId ?? data.cursor, game);
}

// --- Review: marks and comments -----------------------------------------------------------------

/**
 * Sets the marks on the move being viewed, in review mode.
 * @param {Game} game @param {Point} p @param {Mark|null} mark what goes on `p`, or null for nothing
 * @returns {Result}
 */
function setMark(game, p, mark) {
  const data = open(game);
  if (data.mode !== 'review') { return refuse('not-in-review'); }
  if (!onBoard(data, p)) { return refuse('off-board', { point: p }); }
  const marks = notesOf(data.record, data.cursor).marks;
  const others = marks.filter(m => m.at.x !== p.x || m.at.y !== p.y);
  const current = marks.find(m => m.at.x === p.x && m.at.y === p.y);
  const same = mark ? current?.kind === mark.kind && (mark.kind !== 'label' || (current.kind === 'label' && current.text === mark.text)) : !current;
  if (same) { return ok(game); }
  return next(data, { record: withMarks(data.record, data.cursor, mark ? [...others, mark] : others) });
}

/** @param {Game} game @param {Point} point @param {Shape} shape @returns {Result} */
export function markPoint(game, point, shape) {
  open(game);
  const p = checkPoint(point);
  if (!SHAPES.includes(shape)) { throw new ArgumentTypeError(`Shape must be one of ${SHAPES.join(', ')}; got ${show(shape)}.`); }
  return setMark(game, p, { at: p, kind: shape });
}

/** @param {Game} game @param {Point} point @param {string} text @returns {Result} */
export function labelPoint(game, point, text) {
  open(game);
  const p = checkPoint(point);
  if (typeof text !== 'string' || !text.trim()) { throw new ArgumentTypeError(`A label is non-empty text; got ${show(text)}.`); }
  return setMark(game, p, { at: p, kind: 'label', text: text.trim() });
}

/** @param {Game} game @param {Point} point @returns {Result} */
export function clearMark(game, point) {
  open(game);
  return setMark(game, checkPoint(point), null);
}

/** @param {Game} game @param {string} text @returns {Result} */
export function setComment(game, text) {
  const data = open(game);
  if (typeof text !== 'string') { throw new ArgumentTypeError(`A comment is text; got ${show(text)}.`); }
  if (data.mode !== 'review') { return refuse('not-in-review'); }
  const record = data.record.withComment(data.cursor, text);
  return record === data.record ? ok(game) : next(data, { record });
}

// --- Scoring ------------------------------------------------------------------------------------

/** @param {Game} game @param {Point} point @param {GroupStatus} status @returns {Result} */
export function markGroup(game, point, status) {
  const data = open(game);
  const p = checkPoint(point);
  if (!STATUSES.has(status)) { throw new ArgumentTypeError(`Status must be 'alive', 'dead' or 'seki'; got ${show(status)}.`); }
  if (!onBoard(data, p)) { return refuse('off-board', { point: p }); }
  const refused = notLive(data) ?? (phaseOf(data) !== 'scoring' ? refuse('not-scoring') : undefined);
  if (refused) { return refused; }
  const group = groupAtPoint(data, p);
  if (!group) { return refuse('not-a-group', { point: p }); }
  const before = data.statuses.get(data.cursor) ?? new Map();
  if ((before.get(key(p.x, p.y)) ?? 'alive') === status) { return ok(game); }
  const after = new Map(before);
  for (const stone of group.stones) {
    if (status === 'alive') { after.delete(key(stone.x, stone.y)); } else { after.set(key(stone.x, stone.y), status); }
  }
  return next(data, { statuses: new Map(data.statuses).set(data.cursor, after) });
}

/** @param {readonly Point[]} points */
const sgfPoints = points => points.map(({ x, y }) => LETTERS[x] + LETTERS[y]);

/** @param {Game} game @returns {Result} */
export function acceptScore(game) {
  const data = open(game);
  const refused = notLatest(data) ?? finishedResult(data) ?? (phaseOf(data) !== 'scoring' ? refuse('not-scoring') : undefined);
  if (refused) { return refused; }
  const counted = countAt(data, data.cursor);
  let record = withProperties(data.record, 0, {
    RE: [counted.result], KM: [String(data.komi)], RU: [data.rules === 'chinese' ? 'Chinese' : 'Japanese'],
  });
  record = withProperties(record, data.cursor, { TB: sgfPoints(counted.territory.black), TW: sgfPoints(counted.territory.white) });
  return next(data, { record, ended: { text: counted.result, node: data.cursor, counted: true } });
}

/** @param {Game} game @returns {Result} */
export function resumePlay(game) {
  const data = open(game);
  const refused = notLive(data);
  if (refused) { return refused; }
  const phase = phaseOf(data);
  const { ended } = data;
  if (phase === 'over' && ended) {
    const locked = finishedResult(data);
    if (locked) { return locked; }
    // Take the result back; a scored game returns to scoring, a resignation to play.
    let record = withProperties(data.record, 0, { RE: null });
    if (ended.counted) { record = withProperties(record, ended.node, { TB: null, TW: null }); }
    return next(data, { record, ended: null });
  }
  if (phase !== 'scoring') { return refuse('not-scoring'); }
  // Both passes stay in the record, and play goes on after them.
  return next(data, { resumed: new Set(data.resumed).add(data.cursor) });
}

/** @param {Game} game @param {Mode} mode @returns {Result} */
export function setMode(game, mode) {
  const data = open(game);
  checkMode(mode);
  if (mode === data.mode) { return ok(game); }
  if (data.finished) { return refuse('finished-record'); }
  // Back to play is back to the live game: its latest move, so play goes on at once. Variations
  // made in review stay in the tree. From then on the game is live.
  return next(data, mode === 'play' ? { mode, cursor: latestOf(data.record), live: true } : { mode });
}

// --- Actions as data ----------------------------------------------------------------------------

/** @type {Record<string, (game: Game, action: any) => Result>} */
const ACTIONS = {
  play: (game, action) => play(game, action.point),
  pass: game => pass(game),
  resign: game => resign(game),
  goToMove: (game, action) => goToMove(game, action.move),
  nextMove: game => nextMove(game),
  previousMove: game => previousMove(game),
  markPoint: (game, action) => markPoint(game, action.point, action.shape),
  labelPoint: (game, action) => labelPoint(game, action.point, action.text),
  clearMark: (game, action) => clearMark(game, action.point),
  setComment: (game, action) => setComment(game, action.text),
  markGroup: (game, action) => markGroup(game, action.point, action.status),
  acceptScore: game => acceptScore(game),
  resumePlay: game => resumePlay(game),
  setMode: (game, action) => setMode(game, action.mode),
  openSgf: (_game, action) => openSgf(action.text),
};

/** @param {string} message @returns {Result} */
const invalid = message => refuse('invalid-action', {}, message);

/** @param {Game} game @param {Action} action @returns {Result} */
export function apply(game, action) {
  open(game);
  if (action === null || typeof action !== 'object' || Array.isArray(action)) { return invalid(`An action is an object with a type; got ${show(action)}.`); }
  if (typeof action.type !== 'string' || !Object.hasOwn(ACTIONS, action.type)) { return invalid(`Unknown action type: ${show(action.type)}.`); }
  try {
    return ACTIONS[action.type](game, action);
  } catch (error) {
    if (error instanceof ArgumentTypeError) { return invalid(error.message); }
    throw error;
  }
}
