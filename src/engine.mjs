// @ts-check

/** @typedef {import('./game.mjs').Color} Color */
/** @typedef {import('./game.mjs').Point} Point */
/** @typedef {import('./game.mjs').Size} Size */
/** @import { Engine, EngineNode, EngineState, IllegalMoveReason, Move, NodeId } from './engine.mjs' */

const COLORS = /** @type {const} */ ({ black: 'black', white: 'white' });

export class IllegalMoveError extends Error {
  /** @param {IllegalMoveReason} reason */
  constructor(reason) {
    super(`Illegal move: ${reason}`);
    this.name = 'IllegalMoveError';
    this.reason = reason;
  }
}

/** @param {Readonly<{ size?: Size }>} [options] @returns {Engine} */
export function createEngine(options = {}) {
  return createRecord(options.size ?? 19, []);
}

/** @param {Size} size @param {readonly import('./sgf.mjs').RecordEntry[]} entries @returns {Engine} */
export function createRecord(size, entries) {
  validateSize(size);
  return buildRecord(size, entries);
}

/**
 * Not public: an empty engine at any size from 2 up, for tests that replay the small-board
 * TLA+ models. The public functions allow only 9, 13 and 19.
 * @param {number} size @returns {Engine}
 */
export function createTestEngine(size) {
  if (!Number.isInteger(size) || size < 2) { throw new RangeError('Board size must be an integer of at least 2'); }
  return buildRecord(/** @type {Size} */ (size), []);
}

/** @param {Size} size @param {readonly import('./sgf.mjs').RecordEntry[]} entries @returns {Engine} */
function buildRecord(size, entries) {
  /** @type {(Color|null)[]} */
  let board = emptyBoard(size);
  /** @type {(Color|null)[]|null} */
  let koBoard = null;
  /** @type {Color} */
  let next = COLORS.black;
  let captures = { black: 0, white: 0 };
  /** @type {Move|null} */
  let lastMove = null;
  let moveNumber = 0;
  let state = makeSnapshot();

  const nodes = [saveNode(null)];
  let cursor = 0;

  for (const [id, entry] of entries.entries()) {
    try {
      if (id !== 0) {
        if (entry.parentId === null) { throw new Error('Missing parent'); }
        goTo(entry.parentId);
        lastMove = null;
      }
      if (entry.setup?.length) {
        board = board.slice();
        for (const { point, color } of entry.setup) {
          validatePoint(size, point);
          board[indexOf(size, point.x, point.y)] = color;
        }
        koBoard = null;
      }
      const move = entry.move;
      if (move?.kind === 'play') { place(move.point, move.color); }
      if (move?.kind === 'pass') { recordPass(move.color); }
      if (entry.next) { next = entry.next; }
      state = makeSnapshot();
      const node = saveNode(entry.parentId, entry.marks, entry.comment);
      if (id === 0) { nodes[0] = node; }
      else {
        nodes[cursor].children.push(id);
        nodes.push(node);
      }
    } catch (error) {
      throw new Error(`node ${id + 1}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }
  goTo(0);
  return { getState, play, pass, getNode, goTo, previous, next: nextNode };

  /** @param {NodeId|null} parentId @param {readonly import('./game.mjs').Mark[]} [marks] @param {string|null} [comment] */
  function saveNode(parentId, marks = [], comment = null) {
    return { parentId, state, board, koBoard, marks: deepFreeze(marks.map(mark => ({ ...mark, at: { ...mark.at } }))),
      comment, children: /** @type {NodeId[]} */ ([]) };
  }

  /** @param {NodeId} [id] @returns {EngineNode} */
  function getNode(id = cursor) {
    const { parentId, state, children, marks, comment } = lookup(id);
    return Object.freeze({ id, parentId, state, marks, comment, children: Object.freeze([...children]) });
  }

  /** @param {NodeId} id */
  function lookup(id) {
    if (!Number.isInteger(id) || id < 0 || id >= nodes.length) {
      throw new RangeError(`Unknown game node: ${id}`);
    }
    return nodes[id];
  }

  /** @param {NodeId} id */
  function goTo(id) {
    const node = lookup(id);
    cursor = id;
    ({ state, board, koBoard } = node);
    ({ next, captures, lastMove, moveNumber } = state);
    return getNode();
  }

  function previous() {
    return goTo(nodes[cursor].parentId ?? cursor);
  }

  /** @param {NodeId} [childId] */
  function nextNode(childId) {
    const { children } = nodes[cursor];
    if (childId !== undefined && !children.includes(childId)) {
      throw new RangeError(`Node ${childId} is not a continuation of node ${cursor}`);
    }
    return goTo(childId ?? children[0] ?? cursor);
  }

  function addNode() {
    state = makeSnapshot();
    const id = nodes.length;
    nodes.push(saveNode(cursor));
    nodes[cursor].children.push(id);
    cursor = id;
    return state;
  }

  function getState() {
    return state;
  }

  /** @param {Point} point */
  function play(point) {
    validatePoint(size, point);
    const position = indexOf(size, point.x, point.y);
    if (board[position] !== null) { throw new IllegalMoveError('occupied'); }
    const existing = nodes[cursor].children.find(id => {
      const move = nodes[id].state.lastMove;
      return move?.kind === 'play' && move.color === next && move.point.x === point.x && move.point.y === point.y;
    });
    if (existing !== undefined) { return goTo(existing).state; }

    place(point, next);
    return addNode();
  }

  /** @param {Point} point @param {Color} color */
  function place(point, color) {
    validatePoint(size, point);
    const position = indexOf(size, point.x, point.y);
    if (board[position] !== null) { throw new IllegalMoveError('occupied'); }
    const candidate = board.slice();
    candidate[position] = color;
    let captured = 0;
    const checked = new Set();
    for (const neighbor of neighbors(size, point.x, point.y)) {
      const neighborIndex = indexOf(size, neighbor.x, neighbor.y);
      if (candidate[neighborIndex] !== opposite(color) || checked.has(neighborIndex)) { continue; }
      const group = groupAt(candidate, size, neighbor.x, neighbor.y);
      for (const stone of group.stones) { checked.add(stone); }
      if (group.liberties.size === 0) {
        for (const stone of group.stones) { candidate[stone] = null; }
        captured += group.stones.size;
      }
    }

    if (groupAt(candidate, size, point.x, point.y).liberties.size === 0) {
      throw new IllegalMoveError('suicide');
    }
    if (koBoard !== null && sameBoard(candidate, koBoard)) {
      throw new IllegalMoveError('ko');
    }

    const previousBoard = board;
    board = candidate;
    koBoard = previousBoard;
    captures = { ...captures, [color]: captures[color] + captured };
    lastMove = { kind: 'play', point: { x: point.x, y: point.y }, color };
    next = opposite(color);
    moveNumber += 1;
  }

  function pass() {
    const existing = nodes[cursor].children.find(id => {
      const move = nodes[id].state.lastMove;
      return move?.kind === 'pass' && move.color === next;
    });
    if (existing !== undefined) { return goTo(existing).state; }
    recordPass(next);
    return addNode();
  }

  /** @param {Color} color */
  function recordPass(color) {
    koBoard = null;
    lastMove = { kind: 'pass', color };
    next = opposite(color);
    moveNumber += 1;
  }

  /** @returns {EngineState} */
  function makeSnapshot() {
    const stones = [];
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const color = board[indexOf(size, x, y)];
        if (color !== null) { stones.push(Object.freeze({ x, y, color })); }
      }
    }
    /** @type {EngineState} */
    const snapshot = {
      size,
      stones,
      next,
      captures: { ...captures },
      lastMove: lastMove === null ? null : lastMove.kind === 'pass'
        ? { kind: 'pass', color: lastMove.color }
        : { kind: 'play', point: { ...lastMove.point }, color: lastMove.color },
      moveNumber,
    };
    return deepFreeze(snapshot);
  }
}

/** @param {Size} size */
function emptyBoard(size) {
  return Array(size * size).fill(null);
}

/** @param {number} size */
function validateSize(size) {
  if (!Number.isInteger(size) || ![9, 13, 19].includes(size)) {
    throw new RangeError('Board size must be 9, 13, or 19');
  }
}

/** @param {number} size @param {Point} point */
function validatePoint(size, point) {
  if (!point || !Number.isInteger(point.x) || !Number.isInteger(point.y)
    || point.x < 0 || point.y < 0 || point.x >= size || point.y >= size) {
    throw new IllegalMoveError('out-of-bounds');
  }
}

/** @param {Color} color */
function opposite(color) {
  return color === COLORS.black ? COLORS.white : COLORS.black;
}

/** @param {number} size @param {number} x @param {number} y */
function indexOf(size, x, y) {
  return y * size + x;
}

/** @param {number} size @param {number} x @param {number} y */
function neighbors(size, x, y) {
  return [
    { x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 },
  ].filter((neighbor) => neighbor.x >= 0 && neighbor.y >= 0 && neighbor.x < size && neighbor.y < size);
}

/** @param {(Color|null)[]} board @param {number} size @param {number} x @param {number} y */
function groupAt(board, size, x, y) {
  const color = board[indexOf(size, x, y)];
  const stones = new Set();
  const liberties = new Set();
  if (color === null) { return { stones, liberties }; }
  const pending = [indexOf(size, x, y)];
  while (pending.length > 0) {
    const point = pending.pop();
    if (point === undefined || stones.has(point)) { continue; }
    stones.add(point);
    const pointX = point % size;
    const pointY = Math.floor(point / size);
    for (const { x: neighborX, y: neighborY } of neighbors(size, pointX, pointY)) {
      const neighbor = indexOf(size, neighborX, neighborY);
      if (board[neighbor] === null) { liberties.add(neighbor); }
      else if (board[neighbor] === color && !stones.has(neighbor)) { pending.push(neighbor); }
    }
  }
  return { stones, liberties };
}

/** @param {(Color|null)[]} first @param {(Color|null)[]} second */
function sameBoard(first, second) {
  return first.length === second.length && first.every((stone, index) => stone === second[index]);
}

/** @template {object} T @param {T} value @returns {Readonly<T>} */
function deepFreeze(value) {
  for (const nested of Object.values(value)) {
    if (nested !== null && typeof nested === 'object' && !Object.isFrozen(nested)) { deepFreeze(nested); }
  }
  return Object.freeze(value);
}
