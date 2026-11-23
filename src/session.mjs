import { IllegalMoveError } from './engine.mjs';
import { nodeValues, parseSgf, replaySgf, rootValue, SgfError, SgfReplayError, withMarks, withProperties } from './sgf.mjs';
import { DEFAULT_KOMI, groupAt, key, regionAt, score } from './scoring.mjs';

/** @import { Action, ActionResult, BoardState, Color, Mark, Point, Size } from './index.mjs' */
/** @typedef {import('./index.mjs').ActionError} ActionErrorCode */
/** @typedef {{ type: 'undo' } | { type: 'redo' }} UndoAction Internal for now: no control or public action reaches it. */
/** @typedef {import('./scoring.mjs').Rules} Rules */
/** @import { Engine, EngineNode } from './engine.mjs' */
/** @import { SgfDocument } from './sgf.mjs' */

const SIZES = [9, 13, 19];
const HISTORY = 200;
const KINDS = ['circle', 'triangle', 'square', 'cross', 'selection'];
const RULES = /** @type {const} */ (['japanese', 'chinese']);
const LETTERS = 'abcdefghijklmnopqrs';

/** @param {Size} size @param {Rules} rules @param {number} komi */
const emptyRecord = (size, rules, komi) =>
  parseSgf(`(;FF[4]GM[1]CA[UTF-8]SZ[${size}]KM[${komi}]RU[${rules === 'chinese' ? 'Chinese' : 'Japanese'}])`);

/** Rules named by an SGF RU value: Chinese, AGA and New Zealand count area; the rest count territory. @param {string|undefined} value @returns {Rules} */
const rulesFrom = value => /chinese|aga|nz|new zealand|area/i.test(value ?? '') ? 'chinese' : 'japanese';

/** @param {unknown} komi */
const validKomi = komi => typeof komi === 'number' && Number.isFinite(komi) && Math.abs(komi) <= 100 && Number.isInteger(komi * 2);

/**
 * Scoring marks for one move after two passes: stones marked dead and empty points marked neutral.
 * @typedef {{ dead: readonly string[], neutral: readonly string[] }} Marking
 * The game's result, at the move where it ended. `counted` results come with a count there (an
 * accepted score, or a file's TB/TW); others (resignation, time, a file's bare RE) don't.
 * @typedef {{ text: string, node: number, counted: boolean }} Result
 */

/** SGF points ("cd") and compressed rectangles ("aa:cc") as "x,y" keys. @param {string} value */
function pointKeys(value) {
  const [from, to = from] = value.split(':');
  const [x1, y1, x2, y2] = [from[0], from[1], to[0], to[1]].map(c => (c ?? '').charCodeAt(0) - 97);
  if (![x1, y1, x2, y2].every(v => v >= 0 && v < 19)) return [];
  const keys = [];
  for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) keys.push(key(x, y));
  }
  return keys;
}

/**
 * The board's game: one SGF document as the record, replayed into a game for the rules, plus the
 * rules and komi, scoring marks, and the result. Every change, from the built-in controls or from
 * board.act, goes through `apply`, so people and code can reach exactly the same states.
 * @param {Size} size
 */
export function createSession(size) {
  /** @type {Rules} */
  let rules = 'japanese';
  /** @type {number} */
  let komi = DEFAULT_KOMI.japanese;
  /** @type {SgfDocument} */
  let record = emptyRecord(size, rules, komi);
  /** @type {Engine} */
  let game = replaySgf(record);
  /** @type {ReadonlyMap<number, Marking>} Scoring marks by node. */
  let marking = new Map();
  /** @type {Result|null} Set when the game ends: accepted score, resignation, or a file's result. */
  let ended = null;
  /** Handicap stones from the file's HA, which area scoring compensates. */
  let handicap = 0;
  /** Bumped when the tree's shape or labels change, so views know to redraw it. */
  let treeVersion = 0;
  /**
   * Undo and redo of edits: moves that add nodes, marks, comments, scoring marks, accepting a
   * score, resigning and resuming. Each entry holds the state to restore, the node the edit
   * touched, and the node shown before it. Navigation isn't an edit. A new game or an opened
   * file starts a fresh history.
   * @typedef {{ record: SgfDocument, marking: ReadonlyMap<number, Marking>, ended: Result|null, at: number, from: number }} Edit
   */
  /** @type {Edit[]} */
  let undoStack = [];
  /** @type {Edit[]} */
  let redoStack = [];

  const saved = () => ({ record, marking, ended });
  /** Remembers the state before an edit to node `at`. @param {ReturnType<typeof saved>} before @param {number} at @param {number} from */
  function remember(before, at, from) {
    undoStack.push({ ...before, at, from });
    if (undoStack.length > HISTORY) undoStack.shift();
    redoStack = [];
  }

  /** @type {BoardState|null} The snapshot, until the next action changes something. */
  let cached = null;

  /** @returns {BoardState} */
  function snapshot() {
    return cached ??= build();
  }

  /** Play, scoring (two passes in a row at this move), or ended (at the move where it ended). */
  function phase() {
    if (ended && game.getNode().id === ended.node) return 'ended';
    const node = game.getNode();
    const last = node.state.lastMove;
    if (last?.kind !== 'pass' || node.parentId === null) return 'play';
    return game.getNode(node.parentId).state.lastMove?.kind === 'pass' ? 'scoring' : 'play';
  }

  /** The count at a scored move. @param {number} id */
  function countAt(id) {
    const state = game.getNode(id).state;
    const marks = marking.get(id) ?? { dead: [], neutral: [] };
    return score(state, { rules, komi, handicap, dead: new Set(marks.dead), neutral: new Set(marks.neutral) });
  }

  /** @returns {BoardState['score']} */
  function currentScore() {
    const current = phase();
    if (current === 'play') return null;
    if (current === 'ended' && ended && !ended.counted) {
      return Object.freeze({ result: ended.text, black: null, white: null, territory: Object.freeze({ black: [], white: [] }), dead: [], neutral: [] });
    }
    const counted = countAt(game.getNode().id);
    return Object.freeze({
      // An opened file's result stands as written, even if this count would differ.
      result: current === 'ended' && ended ? ended.text : counted.result, black: counted.black, white: counted.white,
      territory: Object.freeze({ black: counted.territory.black, white: counted.territory.white }),
      dead: counted.dead, neutral: counted.neutral,
    });
  }

  /** @returns {BoardState} */
  function build() {
    const node = game.getNode();
    /** @type {{ id: number, parentId: number|null, move: import('./engine.mjs').LastMove|null }[]} */
    const tree = [];
    for (let id = 0; id < record.nodes.length; id++) {
      const entry = game.getNode(id);
      tree.push(Object.freeze({ id, parentId: entry.parentId, move: entry.state.lastMove }));
    }
    return Object.freeze({
      ...node.state,
      node: Object.freeze({ id: node.id, parentId: node.parentId, children: node.children, marks: node.marks, comment: node.comment }),
      tree: Object.freeze(tree),
      rules,
      komi,
      phase: phase(),
      score: currentScore(),
    });
  }

  /** Swaps in a new record and replays it, keeping the cursor on `id` when it still exists. */
  /** @param {SgfDocument} next @param {number} id */
  function replace(next, id) {
    const replayed = replaySgf(next);
    record = next;
    game = replayed;
    if (id < record.nodes.length) game.goTo(id);
    treeVersion++;
  }

  /** A fresh game or file: rules and komi from the record, no scoring marks, no result, no history. */
  function reset() {
    rules = rulesFrom(rootValue(record, 'RU'));
    const km = Number.parseFloat(rootValue(record, 'KM') ?? '');
    komi = Number.isFinite(km) ? km : DEFAULT_KOMI[rules];
    const ha = Number.parseInt(rootValue(record, 'HA') ?? '', 10);
    handicap = ha >= 2 ? ha : 0;
    marking = new Map();
    ended = null;
    resultFromFile();
    undoStack = [];
    redoStack = [];
  }

  /**
   * A file's RE ends the game at the last move of its main line. TB and TW there, if any, give
   * the count: stones on the other side's territory were dead, and empty points the count would
   * give someone but the file doesn't were neutral.
   */
  function resultFromFile() {
    const text = rootValue(record, 'RE')?.trim();
    if (!text) return;
    let node = game.getNode(0);
    while (node.children.length) node = game.getNode(node.children[0]);
    const listed = (/** @type {string} */ name) => new Set(nodeValues(record, node.id, name).flatMap(pointKeys));
    const tb = listed('TB'), tw = listed('TW');
    const counted = tb.size + tw.size > 0;
    if (counted) {
      const { state } = node;
      const dead = state.stones.filter(s => (s.color === 'black' ? tw : tb).has(key(s.x, s.y))).map(s => key(s.x, s.y));
      const first = score(state, { rules, komi, handicap, dead: new Set(dead), neutral: new Set() });
      const neutral = [...first.territory.black, ...first.territory.white].map(p => key(p.x, p.y)).filter(k => !tb.has(k) && !tw.has(k));
      marking = new Map([[node.id, Object.freeze({ dead: Object.freeze(dead), neutral: Object.freeze(neutral) })]]);
    }
    ended = { text, node: node.id, counted };
  }

  /** A new result elsewhere replaces the old one: its count comes off that move. @param {SgfDocument} next @param {number} id */
  function withoutOldCount(next, id) {
    return ended?.counted && ended.node !== id && ended.node < next.nodes.length ? withProperties(next, ended.node, { TB: null, TW: null }) : next;
  }

  /** @param {Point} at */
  function checkPoint(at) {
    const n = game.getState().size;
    if (!at || ![at.x, at.y].every(v => Number.isInteger(v) && v >= 0 && v < n)) throw new ActionError('out-of-bounds');
  }

  /** Moves and passes are refused once the game is over, and while it is being scored. */
  function checkPlaying() {
    const current = phase();
    if (current === 'ended') throw new ActionError('game-over');
    if (current === 'scoring') throw new ActionError('scoring');
  }

  /** Marks on the current node with whatever sat on `at` taken off. @param {Point} at */
  function marksWithout(at) {
    return game.getNode().marks.filter(mark => mark.at.x !== at.x || mark.at.y !== at.y);
  }

  /** @param {readonly Mark[]} marks */
  function setMarks(marks) {
    const id = game.getNode().id;
    const before = saved();
    replace(withMarks(record, id, marks), id);
    remember(before, id, id);
  }

  /** @param {readonly Point[]} points */
  const sgfPoints = points => points.map(({ x, y }) => LETTERS[x] + LETTERS[y]);

  /** Moves one edit from one stack to the other, restoring its state. @param {Edit[]} from @param {Edit[]} to */
  function swap(from, to) {
    const edit = from.pop();
    if (!edit) throw new ActionError('unknown-action');
    to.push({ ...saved(), at: edit.at, from: edit.from });
    replace(edit.record, 0);
    marking = edit.marking;
    ended = edit.ended;
    // Show the edited move. Undoing a new move removes it, so show where it was played from,
    // which always exists.
    game.goTo(edit.at < record.nodes.length ? edit.at : edit.from);
  }

  /**
   * Applies one action. Never throws for a rejected action: the result says why.
   * @param {Action | UndoAction} action @returns {ActionResult}
   */
  function apply(action) {
    // Hover and redraws read the snapshot many times between actions, so it is built once
    // per action rather than on every read.
    cached = null;
    try {
      const extra = run(action);
      return /** @type {ActionResult} */ (Object.freeze({ ok: true, state: snapshot(), ...extra }));
    } catch (error) {
      /** @param {ActionErrorCode} code @param {string} [message] @returns {ActionResult} */
      const rejected = (code, message) => Object.freeze({ ok: false, error: code, ...(message && { message }), state: snapshot() });
      if (error instanceof IllegalMoveError) return rejected(error.reason);
      if (error instanceof ActionError) return rejected(error.code);
      if (error instanceof SgfReplayError) return rejected('unreplayable-sgf', error.message);
      if (error instanceof SgfError) return rejected('invalid-sgf', error.message);
      throw error;
    }
  }

  /** @param {Action | UndoAction} action @returns {object|undefined} extra fields for the result */
  function run(action) {
    switch (action?.type) {
      case 'play': {
        checkPoint(action.at);
        checkPlaying();
        const parent = game.getNode();
        game.play({ x: action.at.x, y: action.at.y });
        syncNewNode(parent);
        return;
      }
      case 'pass': {
        checkPlaying();
        const parent = game.getNode();
        game.pass();
        syncNewNode(parent);
        return;
      }
      case 'newGame': {
        const nextSize = action.size ?? game.getState().size;
        if (!SIZES.includes(nextSize)) throw new ActionError('invalid-size');
        const nextRules = action.rules ?? rules;
        if (!RULES.includes(nextRules)) throw new ActionError('invalid-rules');
        // Changing the rules without a komi takes that ruleset's default.
        const nextKomi = action.komi ?? (action.rules && action.rules !== rules ? DEFAULT_KOMI[nextRules] : komi);
        if (!validKomi(nextKomi)) throw new ActionError('invalid-komi');
        replace(emptyRecord(/** @type {Size} */ (nextSize), nextRules, nextKomi), 0);
        reset();
        return;
      }
      case 'previous': game.previous(); return;
      case 'next': game.next(); return;
      case 'goTo': {
        if (!Number.isInteger(action.node) || action.node < 0 || action.node >= record.nodes.length) throw new ActionError('unknown-node');
        game.goTo(action.node);
        return;
      }
      case 'mark': {
        checkPoint(action.at);
        if (!KINDS.includes(action.kind)) throw new ActionError('invalid-mark');
        setMarks([...marksWithout(action.at), { at: { x: action.at.x, y: action.at.y }, kind: action.kind }]);
        return;
      }
      case 'label': {
        checkPoint(action.at);
        if (typeof action.text !== 'string' || !action.text.trim()) throw new ActionError('invalid-label');
        setMarks([...marksWithout(action.at), { at: { x: action.at.x, y: action.at.y }, kind: 'label', text: action.text.trim() }]);
        return;
      }
      case 'unmark': {
        checkPoint(action.at);
        setMarks(marksWithout(action.at));
        return;
      }
      case 'comment': {
        if (typeof action.text !== 'string') throw new ActionError('invalid-comment');
        const id = game.getNode().id;
        const before = saved();
        const next = record.withComment(id, action.text);
        if (next === record) return; // unchanged: not an edit
        replace(next, id);
        remember(before, id, id);
        return;
      }
      case 'resign': {
        if (phase() === 'ended') throw new ActionError('game-over');
        const id = game.getNode().id;
        const before = saved();
        // The player to move resigns.
        const winner = /** @type {Color} */ (game.getState().next === 'black' ? 'white' : 'black');
        const text = `${winner === 'black' ? 'B' : 'W'}+R`;
        replace(withoutOldCount(withProperties(record, 0, { RE: [text] }), id), id);
        ended = { text, node: id, counted: false };
        remember(before, id, id);
        return;
      }
      case 'toggleDead': {
        checkPoint(action.at);
        if (phase() !== 'scoring') throw new ActionError('not-scoring');
        const id = game.getNode().id;
        const state = game.getState();
        const marks = marking.get(id) ?? { dead: [], neutral: [] };
        const dead = new Set(marks.dead), neutral = new Set(marks.neutral);
        const group = groupAt(state.size, state.stones, action.at);
        if (group.length) {
          // A stone toggles its whole group.
          const on = !dead.has(group[0]);
          for (const point of group) on ? dead.add(point) : dead.delete(point);
        } else {
          // An empty point toggles its whole region between counted and neutral.
          const region = regionAt(state.size, state.stones, dead, action.at);
          const on = !region.some(point => neutral.has(point));
          for (const point of region) on ? neutral.add(point) : neutral.delete(point);
        }
        const before = saved();
        const next = new Map(marking);
        next.set(id, Object.freeze({ dead: Object.freeze([...dead]), neutral: Object.freeze([...neutral]) }));
        marking = next;
        remember(before, id, id);
        return;
      }
      case 'acceptScore': {
        if (phase() !== 'scoring') throw new ActionError('not-scoring');
        const id = game.getNode().id;
        const counted = countAt(id);
        const before = saved();
        let next = withoutOldCount(withProperties(record, 0, {
          RE: [counted.result], KM: [String(komi)], RU: [rules === 'chinese' ? 'Chinese' : 'Japanese'],
        }), id);
        next = withProperties(next, id, { TB: sgfPoints(counted.territory.black), TW: sgfPoints(counted.territory.white) });
        replace(next, id);
        ended = { text: counted.result, node: id, counted: true };
        remember(before, id, id);
        return;
      }
      case 'resumePlay': {
        const current = phase();
        const id = game.getNode().id;
        if (current === 'ended' && ended) {
          // Take the result back; a scored game returns to scoring, a resignation to play.
          const before = saved();
          let next = withProperties(record, 0, { RE: null });
          if (ended.counted) next = withProperties(next, ended.node, { TB: null, TW: null });
          const at = ended.node;
          replace(next, at);
          ended = null;
          remember(before, at, id);
          return;
        }
        if (current === 'scoring') {
          // Go back to before the second pass, so the next player can play on.
          game.goTo(/** @type {number} */ (game.getNode().parentId));
          return;
        }
        throw new ActionError('not-scoring');
      }
      case 'loadSgf': {
        if (typeof action.text !== 'string' && !(action.text instanceof Uint8Array)) throw new ActionError('invalid-sgf');
        replace(parseSgf(action.text), 0);
        reset();
        return;
      }
      // Undo and redo have no control or public action for now; board.act refuses them.
      case 'undo': swap(undoStack, redoStack); return;
      case 'redo': swap(redoStack, undoStack); return;
      case 'saveSgf': {
        const bytes = record.toBytes();
        const encoding = record.decoding?.encoding ?? 'utf-8';
        return { sgf: new TextDecoder(encoding).decode(bytes) };
      }
      default:
        throw new ActionError('unknown-action');
    }
  }

  /** After play or pass: record a new continuation in the SGF document. @param {EngineNode} parent */
  function syncNewNode(parent) {
    const node = game.getNode();
    if (node.id < record.nodes.length) return; // an existing continuation
    const move = node.state.lastMove;
    if (!move) return;
    const before = saved();
    record = record.withMove(parent.id, move);
    treeVersion++;
    remember(before, node.id, parent.id);
  }

  return {
    apply,
    snapshot,
    get game() { return game; },
    /** The document as saved: original bytes for an untouched file, UTF-8 otherwise. */
    toBytes: () => record.toBytes(),
    get treeVersion() { return treeVersion; },
    /** Handicap stones that area scoring compensates White for. */
    get handicap() { return handicap; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
  };
}

class ActionError extends Error {
  /** @param {ActionErrorCode} code */
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/**
 * The next free label on a node: A–Z, then 1, 2, 3 ….
 * @param {readonly Mark[]} marks
 */
export function nextLabel(marks) {
  const used = new Set(marks.flatMap(mark => mark.kind === 'label' ? [mark.text] : []));
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.has(letter)) return letter;
  for (let n = 1; ; n++) if (!used.has(String(n))) return String(n);
}
