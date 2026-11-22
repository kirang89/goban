import { IllegalMoveError } from './game.mjs';
import { parseSgf, replaySgf, SgfError, SgfReplayError, withMarks } from './sgf.mjs';

/** @import { Action, ActionResult, BoardState, Mark, Point, Size } from './index.mjs' */
/** @typedef {import('./index.mjs').ActionError} ActionErrorCode */
/** @import { Game, GameNode } from './game.mjs' */
/** @import { SgfDocument } from './sgf.mjs' */

const SIZES = [9, 13, 19];
const KINDS = ['circle', 'triangle', 'square', 'cross', 'selection'];

/** @param {Size} size */
const emptyRecord = size => parseSgf(`(;FF[4]GM[1]CA[UTF-8]SZ[${size}])`);

/**
 * The board's game: one SGF document as the record, replayed into a game for the rules. Every
 * change, from the built-in controls or from board.act, goes through `apply`, so people and
 * code can reach exactly the same states.
 * @param {Size} size
 */
export function createSession(size) {
  /** @type {SgfDocument} */
  let record = emptyRecord(size);
  /** @type {Game} */
  let game = replaySgf(record);
  /** Bumped when the tree's shape or labels change, so views know to redraw it. */
  let treeVersion = 0;

  /** @type {BoardState|null} The snapshot, until the next action changes something. */
  let cached = null;

  /** @returns {BoardState} */
  function snapshot() {
    return cached ??= build();
  }

  /** @returns {BoardState} */
  function build() {
    const node = game.getNode();
    /** @type {{ id: number, parentId: number|null, move: import('./game.mjs').LastMove|null }[]} */
    const tree = [];
    for (let id = 0; id < record.nodes.length; id++) {
      const entry = game.getNode(id);
      tree.push(Object.freeze({ id, parentId: entry.parentId, move: entry.state.lastMove }));
    }
    return Object.freeze({
      ...node.state,
      node: Object.freeze({ id: node.id, parentId: node.parentId, children: node.children, marks: node.marks, comment: node.comment }),
      tree: Object.freeze(tree),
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

  /** @param {Point} at */
  function checkPoint(at) {
    const n = game.getState().size;
    if (!at || ![at.x, at.y].every(v => Number.isInteger(v) && v >= 0 && v < n)) throw new ActionError('out-of-bounds');
  }

  /** Marks on the current node with whatever sat on `at` taken off. @param {Point} at */
  function marksWithout(at) {
    return game.getNode().marks.filter(mark => mark.at.x !== at.x || mark.at.y !== at.y);
  }

  /** @param {readonly Mark[]} marks */
  function setMarks(marks) {
    const id = game.getNode().id;
    replace(withMarks(record, id, marks), id);
  }

  /**
   * Applies one action. Never throws for a rejected action: the result says why.
   * @param {Action} action @returns {ActionResult}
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

  /** @param {Action} action @returns {object|undefined} extra fields for the result */
  function run(action) {
    switch (action?.type) {
      case 'play': {
        checkPoint(action.at);
        const parent = game.getNode();
        game.play({ x: action.at.x, y: action.at.y });
        syncNewNode(parent);
        return;
      }
      case 'pass': {
        const parent = game.getNode();
        game.pass();
        syncNewNode(parent);
        return;
      }
      case 'newGame': {
        const next = action.size ?? game.getState().size;
        if (!SIZES.includes(next)) throw new ActionError('invalid-size');
        replace(emptyRecord(/** @type {Size} */ (next)), 0);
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
        replace(record.withComment(id, action.text), id);
        return;
      }
      case 'loadSgf': {
        if (typeof action.text !== 'string' && !(action.text instanceof Uint8Array)) throw new ActionError('invalid-sgf');
        replace(parseSgf(action.text), 0);
        return;
      }
      case 'saveSgf': {
        const bytes = record.toBytes();
        const encoding = record.decoding?.encoding ?? 'utf-8';
        return { sgf: new TextDecoder(encoding).decode(bytes) };
      }
      default:
        throw new ActionError('unknown-action');
    }
  }

  /** After play or pass: record a new continuation in the SGF document. @param {GameNode} parent */
  function syncNewNode(parent) {
    const node = game.getNode();
    if (node.id < record.nodes.length) return; // an existing continuation
    const move = node.state.lastMove;
    if (!move) return;
    record = record.withMove(parent.id, move);
    treeVersion++;
  }

  return {
    apply,
    snapshot,
    get game() { return game; },
    /** The document as saved: original bytes for an untouched file, UTF-8 otherwise. */
    toBytes: () => record.toBytes(),
    get treeVersion() { return treeVersion; },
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
