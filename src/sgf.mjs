// @ts-check

import { createRecord } from './game.mjs';
/** @import { Color, Mark, Point, Size } from './index.mjs' */
/** @import { Game, LastMove } from './game.mjs' */
/** @import { RecordEntry } from './sgf.d.mts' */

const MAX_TEXT = 16 * 1024 * 1024;
const MAX_NODES = 75_000;
const MAX_VALUE = 4 * 1024 * 1024;
const COLORS = /** @type {const} */ ({ B: 'black', W: 'white' });

export class SgfError extends Error {
  /** @param {string} message @param {number|undefined} [nodeId] */
  constructor(message, nodeId) {
    super(nodeId === undefined ? `SGF: ${message}` : `SGF node ${nodeId}: ${message}`);
    this.name = 'SgfError';
    if (nodeId !== undefined) this.nodeId = nodeId;
  }
}

/** @param {string|Uint8Array} source @returns {Game} */
export function importSgf(source) {
  if (typeof source !== 'string' && !(source instanceof Uint8Array)) {
    throw new TypeError('SGF input must be text or bytes');
  }
  if (source.length > MAX_TEXT) throw new SgfError('file is too large (maximum 16 MiB of input)');
  const text = typeof source === 'string' ? source : decodeFile(source);
  const parser = new Parser(text);
  const raw = parser.parseCollection();
  const root = raw[0];
  const size = readSize(root.properties);
  validateHeader(root.properties);
  /** @type {RecordEntry[]} */ const entries = [];
  for (let id = 0; id < raw.length; id += 1) {
    try {
      entries.push(makeEntry(raw[id], size));
    } catch (error) {
      if (error instanceof SgfError) throw error.nodeId === undefined
        ? new SgfError(error.message, id) : error;
      throw new SgfError(error instanceof Error ? error.message : String(error), id);
    }
  }
  try {
    return createRecord(size, entries);
  } catch (error) {
    if (error instanceof SgfError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new SgfError(`record is illegal: ${message}`);
  }
}

/** @param {Uint8Array} bytes */
function decodeFile(bytes) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) return new TextDecoder().decode(bytes);

  // Read the ASCII charset declaration from the root before decoding comments.
  const header = new Parser(new TextDecoder('windows-1252').decode(bytes));
  header.skipSpace();
  header.take('(');
  header.skipSpace();
  header.take(';');
  const encoding = propertyValue(header.parseNode(null).properties, 'CA')?.trim();
  try {
    if (encoding) return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('windows-1252').decode(bytes); }
  } catch {
    throw new SgfError(`could not decode file as ${encoding}`);
  }
}

class Parser {
  /** @param {string} text */
  constructor(text) { this.text = text; this.at = 0; }

  parseCollection() {
    /** @type {RawNode[]} */ const result = [];
    this.skipSpace();
    if (this.peek() !== '(') this.fail('expected a game tree');
    this.parseTree(result);
    this.skipSpace();
    if (this.at !== this.text.length) this.fail('multiple game trees are not supported');
    return result;
  }

  /** @param {RawNode[]} result */
  parseTree(result) {
    this.take('(');
    /** @type {{current:number|null, hasNode:boolean, hasVariation:boolean}[]} */ const stack = [{ current: null, hasNode: false, hasVariation: false }];
    while (stack.length) {
      this.skipSpace();
      const ch = this.peek();
      const frame = stack[stack.length - 1];
      if (ch === ';') {
        if (frame.hasVariation) this.fail('sequence cannot continue after a variation');
        if (result.length >= MAX_NODES) this.fail(`too many nodes (maximum ${MAX_NODES})`);
        this.at += 1;
        const node = this.parseNode(frame.current);
        const id = result.length;
        result.push(node);
        frame.current = id;
        frame.hasNode = true;
      } else if (ch === '(') {
        if (!frame.hasNode) this.fail('variation starts before its sequence');
        frame.hasVariation = true;
        stack.push({ current: frame.current, hasNode: false, hasVariation: false });
        this.at += 1;
      } else if (ch === ')') {
        if (!frame.hasNode) this.fail('game tree has an empty sequence');
        this.at += 1;
        stack.pop();
      } else {
        this.fail(ch === '' ? 'unexpected end of input' : `expected ';', '(', or ')', got '${ch}'`);
      }
    }
  }

  /** @param {number|null} parentId */
  parseNode(parentId) {
    /** @type {RawProperty[]} */ const properties = [];
    this.skipSpace();
    while (/[A-Z]/.test(this.peek())) {
      const start = this.at;
      while (/[A-Z]/.test(this.peek())) this.at += 1;
      const name = this.text.slice(start, this.at);
      const values = [];
      this.skipSpace();
      if (this.peek() !== '[') this.fail(`property ${name} has no value`);
      while (this.peek() === '[') {
        this.at += 1;
        const valueStart = this.at;
        let raw = '';
        let closed = false;
        while (this.at < this.text.length) {
          const ch = this.text[this.at++];
          if (ch === ']') { closed = true; break; }
          if (ch === '\\') {
            if (this.at >= this.text.length) this.fail(`unterminated value for ${name}`);
            const next = this.text[this.at++];
            raw += '\\' + next;
            if ((next === '\r' && this.text[this.at] === '\n') || (next === '\n' && this.text[this.at] === '\r')) {
              raw += this.text[this.at++];
            }
          } else raw += ch;
        }
        if (!closed) this.fail(`unterminated value for ${name}`);
        if (this.at - valueStart > MAX_VALUE) this.fail(`property ${name} value is too large`);
        values.push(raw);
        this.skipSpace();
      }
      properties.push({ name, values });
    }
    // FF[4] allows empty nodes; some joseki records use them as branch points.
    return { parentId, properties };
  }

  skipSpace() { while (/\s/.test(this.peek())) this.at += 1; }
  peek() { return this.text[this.at] ?? ''; }
  /** @param {string} expected */
  take(expected) { if (this.peek() !== expected) this.fail(`expected '${expected}'`); this.at += 1; }
  /** @param {string} message */
  fail(message) { throw new SgfError(`${message} at character ${this.at}`); }
}

/** @typedef {{parentId:number|null, properties:RawProperty[]}} RawNode */
/** @typedef {{parentId:number|null, move?:LastMove, setup?:readonly {point:Point,color:Color|null}[], next?:Color, marks?:readonly Mark[], comment?:string|null}} MutableRecordEntry */
/** @typedef {{name:string, values:string[]}} RawProperty */

/** @param {RawProperty[]} properties */
function readSize(properties) {
  const value = propertyValue(properties, 'SZ');
  if (value === undefined || value === '') return 19;
  if (!/^(9|13|19)$/.test(value)) throw new SgfError(`unsupported board size '${value}'`);
  return /** @type {Size} */ (Number(value));
}

/** @param {RawProperty[]} properties */
function validateHeader(properties) {
  const gm = propertyValue(properties, 'GM');
  if (gm !== undefined && gm !== '1') throw new SgfError(`unsupported game type GM[${gm}]`);
  const ff = propertyValue(properties, 'FF');
  if (ff !== undefined && !/^[1-4]$/.test(ff)) throw new SgfError(`unsupported SGF format FF[${ff}]`);
}

/** @param {RawProperty[]} properties @param {string} name */
function propertyValues(properties, name) { return properties.filter(p => p.name === name).flatMap(p => p.values); }
/** @param {RawProperty[]} properties @param {string} name */
function propertyValue(properties, name) { const values = propertyValues(properties, name); return values[0] === undefined ? undefined : decode(values[0]); }

/** @param {RawNode} node @param {Size} size @returns {RecordEntry} */
function makeEntry(node, size) {
  const moveProperties = node.properties.filter(p => p.name === 'B' || p.name === 'W');
  if (moveProperties.length > 1 || (moveProperties.length === 1 && moveProperties[0].values.length !== 1)) {
    throw new SgfError('node has more than one move');
  }
  /** @type {MutableRecordEntry} */ const entry = { parentId: node.parentId };
  if (moveProperties.length) entry.move = makeMove(moveProperties[0].name, decode(moveProperties[0].values[0]), size);
  const setup = makeSetup(node.properties, size);
  if (setup.length) entry.setup = setup;
  const pl = propertyValue(node.properties, 'PL');
  if (pl !== undefined) {
    if (pl !== 'B' && pl !== 'W') throw new SgfError(`invalid player PL[${pl}]`);
    entry.next = COLORS[pl];
  } else if (node.parentId === null) {
    const handicap = propertyValue(node.properties, 'HA');
    if (handicap !== undefined && !/^\d+$/.test(handicap)) {
      throw new SgfError(`invalid handicap HA[${handicap}]`);
    }
    if (handicap !== undefined && Number(handicap) >= 2) entry.next = 'white';
  }
  const marks = makeMarks(node.properties, size);
  if (marks.length) entry.marks = marks;
  const comment = propertyValue(node.properties, 'C');
  if (comment !== undefined) entry.comment = comment;
  return entry;
}

/** @param {string} name @param {string} value @param {Size} size @returns {LastMove} */
function makeMove(name, value, size) {
  const color = COLORS[/** @type {'B'|'W'} */ (name)];
  // `tt` was the conventional pass marker before FF4 made an empty value standard.
  if (value === '' || value === 'tt') return { kind: 'pass', color };
  return { kind: 'play', point: parsePoint(value, size), color };
}

/** @param {RawProperty[]} properties @param {Size} size */
function makeSetup(properties, size) {
  /** @type {{point:Point,color:Color|null}[]} */ const result = [];
  for (const property of properties) {
    const color = property.name === 'AB' ? 'black' : property.name === 'AW' ? 'white' : property.name === 'AE' ? null : undefined;
    if (color === undefined) continue;
    for (const raw of property.values) for (const point of expandPoints(raw, size)) result.push({ point, color });
  }
  return result;
}

/** @param {RawProperty[]} properties @param {Size} size */
function makeMarks(properties, size) {
  /** @type {Mark[]} */ const result = [];
  for (const property of properties) {
    const kind = property.name === 'TR' ? 'triangle' : property.name === 'SQ' ? 'square' : property.name === 'MA' ? 'cross' : property.name === 'CR' ? 'circle' : property.name === 'SL' ? 'selection' : null;
    if (kind) for (const value of property.values) for (const at of expandPoints(value, size)) result.push({ at, kind });
    if (property.name === 'LB') for (const value of property.values) {
      const separator = unescapedColon(value);
      if (separator < 0) throw new SgfError('label is missing its colon');
      result.push({ at: parsePoint(decode(value.slice(0, separator)), size), kind: 'label', text: decode(value.slice(separator + 1)) });
    }
  }
  return result;
}

/** @param {string} value */
function unescapedColon(value) {
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '\\') { i += 1; continue; }
    if (value[i] === ':') return i;
  }
  return -1;
}

/** @param {string} raw @param {Size} size */
function expandPoints(raw, size) {
  const decoded = decode(raw);
  const parts = decoded.split(':');
  if (parts.length > 2) throw new SgfError(`invalid setup point '${decoded}'`);
  const first = parsePoint(parts[0], size);
  if (parts.length === 1) return [first];
  const last = parsePoint(parts[1], size);
  if (last.x < first.x || last.y < first.y) throw new SgfError(`invalid setup rectangle '${decoded}'`);
  const points = [];
  for (let y = first.y; y <= last.y; y += 1) for (let x = first.x; x <= last.x; x += 1) points.push({ x, y });
  return points;
}

/** @param {string} value @param {Size} size @returns {Point} */
function parsePoint(value, size) {
  if (!/^[a-s]{2}$/.test(value)) throw new SgfError(`invalid point '${value}'`);
  const point = { x: value.charCodeAt(0) - 97, y: value.charCodeAt(1) - 97 };
  if (point.x >= size || point.y >= size) throw new SgfError(`point '${value}' is outside ${size}x${size} board`);
  return point;
}

/** @param {string} value */
function decode(value) {
  let result = '';
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] !== '\\') { result += value[i]; continue; }
    const next = value[++i];
    if (next === '\r' || next === '\n') {
      if ((next === '\r' && value[i + 1] === '\n') || (next === '\n' && value[i + 1] === '\r')) i += 1;
    }
    else result += next;
  }
  return result;
}
