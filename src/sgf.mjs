// @ts-check

import { createRecord } from './engine.mjs';
/** @import { Color, Mark, Point, Size } from './index.mjs' */
/** @import { Engine, Move } from './engine.mjs' */
/** @import { RecordEntry, SgfDecoding, SgfDocument, SgfNode, SgfProperty } from './sgf.d.mts' */

const MAX_TEXT = 16 * 1024 * 1024;
export const MAX_SGF_NODES = 75_000;
const MAX_VALUE = 4 * 1024 * 1024;
const COLORS = /** @type {const} */ ({ B: 'black', W: 'white' });

export class SgfError extends Error {
  /** @param {string} message @param {number|undefined} [nodeId] */
  constructor(message, nodeId) {
    super(nodeId === undefined ? `SGF: ${message}` : `SGF node ${nodeId}: ${message}`);
    this.name = 'SgfError';
    this.detail = message;
    if (nodeId !== undefined) { this.nodeId = nodeId; }
  }
}

export class SgfReplayError extends SgfError {
  /** @param {string} message @param {number} [nodeId] */
  constructor(message, nodeId) {
    super(message, nodeId);
    this.name = 'SgfReplayError';
  }
}

/** Parse the document without imposing Go rules or renderer limits.
 * @param {string|Uint8Array} source @returns {SgfDocument}
 */
export function parseSgf(source) {
  // oxlint-disable-next-line @nkzw/no-instanceof -- Bytes are a Uint8Array; there's no other check for one.
  if (typeof source !== 'string' && !(source instanceof Uint8Array)) {
    throw new TypeError('SGF input must be text or bytes');
  }
  if (source.length > MAX_TEXT) { throw new SgfError('file is too large (maximum 16 MiB of input)'); }
  if (typeof source === 'string') { return makeDocument(parseNodes(source)); }
  const original = new Uint8Array(source);
  const { text, decoding } = decodeFile(original);
  return makeDocument(parseNodes(text), original, decoding);
}

/** Build a strict Go replay without changing the document.
 * @param {SgfDocument} document @returns {Engine}
 */
export function replaySgf(document) {
  const { nodes } = document;
  if (nodes.some((node, id) => id > 0 && node.parentId === null)) {
    throw new SgfReplayError('multiple game trees are not supported for replay');
  }
  const root = nodes[0];
  let size;
  try {
    size = readSize(root.properties);
    validateHeader(root.properties);
  } catch (error) {
    if (!(error instanceof SgfError)) { throw error; }
    throw new SgfReplayError(error.detail);
  }
  const entries = nodes.map((node, id) => {
    try {
      return makeEntry(node, size);
    } catch (error) {
      if (!(error instanceof SgfError)) { throw error; }
      throw new SgfReplayError(error.detail, id);
    }
  });
  try {
    return createRecord(size, entries);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SgfReplayError(`record is illegal: ${message}`);
  }
}

/** @param {string|Uint8Array} source @returns {Engine} */
export function importSgf(source) {
  return replaySgf(parseSgf(source));
}

/** @param {string} text */
function parseNodes(text) {
  return new Parser(text).parseCollection().map(node => freezeNode(node.parentId, node.properties));
}

/** @param {number|null} parentId @param {readonly SgfProperty[]} properties @returns {SgfNode} */
function freezeNode(parentId, properties) {
  return Object.freeze({ parentId, properties: Object.freeze(properties.map(({ name, values }) =>
    Object.freeze({ name, values: Object.freeze([...values]) }))) });
}

/** @param {SgfNode[]} nodes @param {Uint8Array} [original] @param {SgfDecoding} [decoding] @returns {SgfDocument} */
function makeDocument(nodes, original, decoding) {
  const document = Object.freeze({
    nodes: Object.freeze(nodes),
    ...(decoding && { decoding: Object.freeze(decoding) }),
    toBytes() {
      return original ? original.slice() : serializeUtf8(nodes);
    },
    toText() {
      // Text is saved as UTF-8, so only an untouched UTF-8 file keeps its own text. Anything else is
      // written out again, with its charset declaration changed to match.
      const utf8 = original && decoding?.encoding === 'utf-8';
      return new TextDecoder('utf-8', { ignoreBOM: true }).decode(utf8 ? original : serializeUtf8(nodes));
    },
    /** @param {number} parentId @param {Move} move */
    withMove(parentId, move) {
      if (!Number.isInteger(parentId) || !nodes[parentId]) { throw new RangeError(`Unknown SGF node: ${parentId}`); }
      if (nodes.length >= MAX_SGF_NODES) { throw new SgfError(`too many nodes (maximum ${MAX_SGF_NODES})`); }
      const name = move.color === 'black' ? 'B' : 'W';
      let value = '';
      if (move.kind === 'play') {
        const { x, y } = move.point;
        if (![x, y].every(n => Number.isInteger(n) && n >= 0 && n < 52)) {
          throw new RangeError('Point cannot be represented in SGF');
        }
        const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
        value = letters[x] + letters[y];
      }
      return makeDocument([...nodes, freezeNode(parentId, [{ name, values: [value] }])]);
    },
    /** @param {number} id @param {string} text */
    withComment(id, text) {
      const node = nodes[id];
      if (!Number.isInteger(id) || !node) { throw new RangeError(`Unknown SGF node: ${id}`); }
      const index = node.properties.findIndex(property => property.name === 'C');
      const current = node.properties[index];
      if (text === (propertyValue(node.properties, 'C') ?? '')) { return document; }
      const value = text.replaceAll(/[\\\]]/g, String.raw`\$&`);
      if (value.length >= MAX_VALUE) { throw new SgfError('comment value is too large', id); }
      const properties = [...node.properties];
      if (current) { properties[index] = { name: 'C', values: [value, ...current.values.slice(1)] }; }
      else { properties.push({ name: 'C', values: [value] }); }
      const updated = [...nodes];
      updated[id] = freezeNode(node.parentId, properties);
      return makeDocument(updated);
    },
  });
  return document;
}

/**
 * Returns a document whose node `id` has these properties set (values already in SGF form) or,
 * for `null`, removed. Its other properties are kept. Internal: the board uses it to record
 * results, komi, rules and territory.
 * @param {SgfDocument} document @param {number} id @param {Record<string, readonly string[] | null>} changes
 * @returns {SgfDocument}
 */
export function withProperties(document, id, changes) {
  const nodes = document.nodes;
  const node = nodes[id];
  if (!Number.isInteger(id) || !node) { throw new RangeError(`Unknown SGF node: ${id}`); }
  const names = Object.keys(changes);
  const properties = node.properties.filter(property => !names.includes(property.name));
  for (const [name, values] of Object.entries(changes)) {
    if (values?.length) { properties.push({ name, values: values.map(value => value.replaceAll(/[\\\]]/g, String.raw`\$&`)) }); }
  }
  const updated = [...nodes];
  updated[id] = freezeNode(node.parentId, properties);
  return makeDocument(updated);
}

/** The first value of a root property, unescaped, or undefined. @param {SgfDocument} document @param {string} name */
export function rootValue(document, name) {
  return propertyValue(document.nodes[0].properties, name);
}

/**
 * Every value of a property on node `id`, unescaped. Internal: the board reads a result's TB and TW.
 * @param {SgfDocument} document @param {number} id @param {string} name @returns {string[]}
 */
export function nodeValues(document, id, name) {
  return propertyValues(document.nodes[id]?.properties ?? [], name).map(decode);
}

/**
 * The marks and comment on node `id`, as replaySgf reads them. Internal: the game core reads them
 * straight from the record, so editing marks or a comment needs no replay.
 * @param {SgfDocument} document @param {number} id @returns {{ marks: Mark[], comment: string|null }}
 */
export function nodeNotes(document, id) {
  const { properties } = document.nodes[id];
  return { marks: makeMarks(properties, readSize(document.nodes[0].properties)), comment: propertyValue(properties, 'C') ?? null };
}

const MARK_PROPERTIES = /** @type {const} */ ({ circle: 'CR', triangle: 'TR', square: 'SQ', cross: 'MA', dot: 'SL' });

/**
 * Returns a document whose node `id` has exactly these marks. Its other properties are kept.
 * Internal: the board uses it to save marks people place; it is not part of the SgfDocument API.
 * @param {SgfDocument} document @param {number} id @param {readonly Mark[]} marks @returns {SgfDocument}
 */
export function withMarks(document, id, marks) {
  const nodes = document.nodes;
  const node = nodes[id];
  if (!Number.isInteger(id) || !node) { throw new RangeError(`Unknown SGF node: ${id}`); }
  const size = readSize(nodes[0].properties);
  const letters = 'abcdefghijklmnopqrs';
  /** @param {Point} at */
  const encode = ({ x, y }) => {
    if (![x, y].every(n => Number.isInteger(n) && n >= 0 && n < size)) { throw new SgfError(`mark point ${x},${y} is outside ${size}x${size} board`, id); }
    return letters[x] + letters[y];
  };
  // FF[4]: one shape mark per point within a node, and label points must be unique.
  const seen = new Set();
  /** @type {Record<string, string[]>} */
  const values = {};
  for (const mark of marks) {
    const point = encode(mark.at);
    const group = mark.kind === 'label' ? 'LB' : MARK_PROPERTIES[mark.kind];
    if (!group) { throw new SgfError(`unknown mark kind '${mark.kind}'`, id); }
    const key = `${group === 'LB' ? 'LB' : 'shape'}:${point}`;
    if (seen.has(key)) { throw new SgfError(`two marks at ${point}`, id); }
    seen.add(key);
    const value = mark.kind === 'label' ? `${point}:${String(mark.text).replaceAll(/[\\\]]/g, String.raw`\$&`)}` : point;
    (values[group] ??= []).push(value);
  }
  const kept = node.properties.filter(property => !['CR', 'TR', 'SQ', 'MA', 'SL', 'LB'].includes(property.name));
  const properties = [...kept, ...Object.entries(values).map(([name, list]) => ({ name, values: list }))];
  const updated = [...nodes];
  updated[id] = freezeNode(node.parentId, properties);
  return makeDocument(updated);
}

/** @param {readonly SgfNode[]} nodes */
function serializeUtf8(nodes) {
  /** @type {number[][]} */ const children = nodes.map(() => []);
  /** @type {number[]} */ const roots = [];
  for (const [id, node] of nodes.entries()) {
    (node.parentId === null ? roots : children[node.parentId]).push(id);
  }
  const output = [];
  // Walk iteratively: a long sequence or deeply nested variations must not overflow the stack.
  /** @type {(number|'('|')')[]} */ const pending = [];
  for (const root of roots.reverse()) { pending.push(')', root, '('); }
  while (pending.length) {
    const id = pending.pop();
    if (id === undefined) { break; }
    if (typeof id === 'string') {
      output.push(id);
      continue;
    }
    const node = nodes[id];
    output.push(';');
    for (const { name, values } of node.properties) {
      output.push(name);
      for (const raw of values) {
        const value = node.parentId === null && name === 'CA' && !isUtf8(decode(raw)) ? 'UTF-8' : raw;
        output.push('[', value, ']');
      }
    }
    const branches = children[id];
    if (branches.length === 1) { pending.push(branches[0]); }
    else { for (let i = branches.length - 1; i >= 0; i -= 1) { pending.push(')', branches[i], '('); } }
  }
  const bytes = new TextEncoder().encode(output.join(''));
  if (bytes.length > MAX_TEXT) { throw new SgfError('file is too large (maximum 16 MiB of input)'); }
  return bytes;
}

/** @param {string} label */
function isUtf8(label) {
  try { return new TextDecoder(label).encoding === 'utf-8'; }
  catch { return false; }
}

/** @param {Uint8Array} bytes @returns {{ text: string, decoding: SgfDecoding }} */
function decodeFile(bytes) {
  const bom = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
    : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be'
    : bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191 ? 'utf-8' : null;
  if (bom) { return { text: decodeAs(bytes, bom), decoding: { encoding: bom, declared: null, fallback: false } }; }

  // Read the ASCII charset declaration from the root before decoding comments.
  const header = new Parser(new TextDecoder('windows-1252').decode(bytes));
  header.skipSpace();
  header.take('(');
  header.skipSpace();
  header.take(';');
  const declared = propertyValue(header.parseNode(null).properties, 'CA')?.trim() || null;
  if (declared) {
    // Many older records carry a label that is unknown or does not match their bytes.
    // Fall back as for an unlabelled file rather than refusing to open it.
    try {
      const decoder = new TextDecoder(declared, { fatal: true });
      return { text: decoder.decode(bytes), decoding: { encoding: decoder.encoding, declared, fallback: false } };
    } catch {
      // Not a label TextDecoder knows, or not valid in it: fall back below.
    }
  }
  const fallback = declared !== null;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), decoding: { encoding: 'utf-8', declared, fallback } };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), decoding: { encoding: 'windows-1252', declared, fallback } };
  }
}

/** @param {Uint8Array} bytes @param {string} encoding */
function decodeAs(bytes, encoding) {
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw new SgfError(`could not decode file as ${encoding}`); }
}

class Parser {
  /** @param {string} text */
  constructor(text) { this.text = text; this.at = 0; }

  parseCollection() {
    /** @type {SgfNode[]} */ const result = [];
    this.skipSpace();
    if (this.peek() !== '(') { this.fail('expected a game tree'); }
    do {
      this.parseTree(result);
      this.skipSpace();
    } while (this.peek() === '(');
    if (this.at !== this.text.length) { this.fail('expected a game tree'); }
    return result;
  }

  /** @param {SgfNode[]} result */
  parseTree(result) {
    this.take('(');
    /** @type {{current:number|null, hasNode:boolean, hasVariation:boolean}[]} */ const stack = [{ current: null, hasNode: false, hasVariation: false }];
    while (stack.length) {
      this.skipSpace();
      const ch = this.peek();
      const frame = /** @type {{current:number|null, hasNode:boolean, hasVariation:boolean}} */ (stack.at(-1));
      if (ch === ';') {
        if (frame.hasVariation) { this.fail('sequence cannot continue after a variation'); }
        if (result.length >= MAX_SGF_NODES) { this.fail(`too many nodes (maximum ${MAX_SGF_NODES})`); }
        this.at += 1;
        const node = this.parseNode(frame.current);
        const id = result.length;
        result.push(node);
        frame.current = id;
        frame.hasNode = true;
      } else if (ch === '(') {
        if (!frame.hasNode) { this.fail('variation starts before its sequence'); }
        frame.hasVariation = true;
        stack.push({ current: frame.current, hasNode: false, hasVariation: false });
        this.at += 1;
      } else if (ch === ')') {
        if (!frame.hasNode) { this.fail('game tree has an empty sequence'); }
        this.at += 1;
        stack.pop();
      } else {
        this.fail(ch === '' ? 'unexpected end of input' : `expected ';', '(', or ')', got '${ch}'`);
      }
    }
  }

  /** @param {number|null} parentId */
  parseNode(parentId) {
    /** @type {SgfProperty[]} */ const properties = [];
    this.skipSpace();
    while (/[A-Z]/.test(this.peek())) {
      const start = this.at;
      while (/[A-Z]/.test(this.peek())) { this.at += 1; }
      const name = this.text.slice(start, this.at);
      const values = [];
      this.skipSpace();
      if (this.peek() !== '[') { this.fail(`property ${name} has no value`); }
      while (this.peek() === '[') {
        this.at += 1;
        const valueStart = this.at;
        let raw = '';
        let closed = false;
        while (this.at < this.text.length) {
          const ch = this.text[this.at++];
          if (ch === ']') { closed = true; break; }
          if (ch === '\\') {
            if (this.at >= this.text.length) { this.fail(`unterminated value for ${name}`); }
            const next = this.text[this.at++];
            raw += '\\' + next;
            if ((next === '\r' && this.text[this.at] === '\n') || (next === '\n' && this.text[this.at] === '\r')) {
              raw += this.text[this.at++];
            }
          } else { raw += ch; }
        }
        if (!closed) { this.fail(`unterminated value for ${name}`); }
        if (this.at - valueStart > MAX_VALUE) { this.fail(`property ${name} value is too large`); }
        values.push(raw);
        this.skipSpace();
      }
      properties.push({ name, values });
    }
    // FF[4] allows empty nodes; some joseki records use them as branch points.
    return { parentId, properties };
  }

  skipSpace() { while (/\s/.test(this.peek())) { this.at += 1; } }
  peek() { return this.text[this.at] ?? ''; }
  /** @param {string} expected */
  take(expected) { if (this.peek() !== expected) { this.fail(`expected '${expected}'`); } this.at += 1; }
  /** @param {string} message */
  fail(message) { throw new SgfError(`${message} at character ${this.at}`); }
}

/** @typedef {{parentId:number|null, move?:Move, setup?:readonly {point:Point,color:Color|null}[], next?:Color, marks?:readonly Mark[], comment?:string|null}} MutableRecordEntry */

/** @param {readonly SgfProperty[]} properties */
function readSize(properties) {
  const value = propertyValue(properties, 'SZ');
  if (value === undefined || value === '') { return 19; }
  if (!/^(9|13|19)$/.test(value)) { throw new SgfError(`unsupported board size '${value}'`); }
  return /** @type {Size} */ (Number(value));
}

/** @param {readonly SgfProperty[]} properties */
function validateHeader(properties) {
  const gm = propertyValue(properties, 'GM');
  if (gm !== undefined && gm !== '1') { throw new SgfError(`unsupported game type GM[${gm}]`); }
  const ff = propertyValue(properties, 'FF');
  if (ff !== undefined && !/^[1-4]$/.test(ff)) { throw new SgfError(`unsupported SGF format FF[${ff}]`); }
}

/** @param {readonly SgfProperty[]} properties @param {string} name */
function propertyValues(properties, name) { return properties.filter(p => p.name === name).flatMap(p => p.values); }
/** @param {readonly SgfProperty[]} properties @param {string} name */
function propertyValue(properties, name) { const values = propertyValues(properties, name); return values[0] === undefined ? undefined : decode(values[0]); }

/** @param {SgfNode} node @param {Size} size @returns {RecordEntry} */
function makeEntry(node, size) {
  const moveProperties = node.properties.filter(p => p.name === 'B' || p.name === 'W');
  if (moveProperties.length > 1 || (moveProperties.length === 1 && moveProperties[0].values.length !== 1)) {
    throw new SgfError('node has more than one move');
  }
  /** @type {MutableRecordEntry} */ const entry = { parentId: node.parentId };
  if (moveProperties.length) { entry.move = makeMove(moveProperties[0].name, decode(moveProperties[0].values[0]), size); }
  const setup = makeSetup(node.properties, size);
  if (setup.length) { entry.setup = setup; }
  const pl = propertyValue(node.properties, 'PL');
  if (pl !== undefined) {
    if (pl !== 'B' && pl !== 'W') { throw new SgfError(`invalid player PL[${pl}]`); }
    entry.next = COLORS[pl];
  } else if (node.parentId === null) {
    const handicap = propertyValue(node.properties, 'HA');
    if (handicap !== undefined && !/^\d+$/.test(handicap)) {
      throw new SgfError(`invalid handicap HA[${handicap}]`);
    }
    if (handicap !== undefined && Number(handicap) >= 2) { entry.next = 'white'; }
  }
  const marks = makeMarks(node.properties, size);
  if (marks.length) { entry.marks = marks; }
  const comment = propertyValue(node.properties, 'C');
  if (comment !== undefined) { entry.comment = comment; }
  return entry;
}

/** @param {string} name @param {string} value @param {Size} size @returns {Move} */
function makeMove(name, value, size) {
  const color = COLORS[/** @type {'B'|'W'} */ (name)];
  // `tt` was the conventional pass marker before FF4 made an empty value standard.
  if (value === '' || value === 'tt') { return { kind: 'pass', color }; }
  return { kind: 'play', point: parsePoint(value, size), color };
}

/** @param {readonly SgfProperty[]} properties @param {Size} size */
function makeSetup(properties, size) {
  /** @type {{point:Point,color:Color|null}[]} */ const result = [];
  for (const property of properties) {
    const color = property.name === 'AB' ? 'black' : property.name === 'AW' ? 'white' : property.name === 'AE' ? null : undefined;
    if (color === undefined) { continue; }
    for (const raw of property.values) { for (const point of expandPoints(raw, size)) { result.push({ point, color }); } }
  }
  return result;
}

/** @param {readonly SgfProperty[]} properties @param {Size} size */
function makeMarks(properties, size) {
  /** @type {Mark[]} */ const result = [];
  for (const property of properties) {
    const kind = property.name === 'TR' ? 'triangle' : property.name === 'SQ' ? 'square' : property.name === 'MA' ? 'cross' : property.name === 'CR' ? 'circle' : property.name === 'SL' ? 'dot' : null;
    if (kind) { for (const value of property.values) { for (const at of expandPoints(value, size)) { result.push({ at, kind }); } } }
    if (property.name === 'LB') {
      for (const value of property.values) {
        const separator = unescapedColon(value);
        if (separator < 0) { throw new SgfError('label is missing its colon'); }
        result.push({ at: parsePoint(decode(value.slice(0, separator)), size), kind: 'label', text: decode(value.slice(separator + 1)) });
      }
    }
  }
  return result;
}

/** @param {string} value */
function unescapedColon(value) {
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '\\') { i += 1; continue; }
    if (value[i] === ':') { return i; }
  }
  return -1;
}

/** @param {string} raw @param {Size} size */
function expandPoints(raw, size) {
  const decoded = decode(raw);
  const parts = decoded.split(':');
  if (parts.length > 2) { throw new SgfError(`invalid setup point '${decoded}'`); }
  const first = parsePoint(parts[0], size);
  if (parts.length === 1) { return [first]; }
  const last = parsePoint(parts[1], size);
  if (last.x < first.x || last.y < first.y) { throw new SgfError(`invalid setup rectangle '${decoded}'`); }
  const points = [];
  for (let y = first.y; y <= last.y; y += 1) { for (let x = first.x; x <= last.x; x += 1) { points.push({ x, y }); } }
  return points;
}

/** @param {string} value @param {Size} size @returns {Point} */
function parsePoint(value, size) {
  if (!/^[a-s]{2}$/.test(value)) { throw new SgfError(`invalid point '${value}'`); }
  const point = { x: value.charCodeAt(0) - 97, y: value.charCodeAt(1) - 97 };
  if (point.x >= size || point.y >= size) { throw new SgfError(`point '${value}' is outside ${size}x${size} board`); }
  return point;
}

/** @param {string} value */
function decode(value) {
  let result = '';
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] !== '\\') { result += value[i]; continue; }
    const next = value[++i];
    if (next === '\r' || next === '\n') {
      if ((next === '\r' && value[i + 1] === '\n') || (next === '\n' && value[i + 1] === '\r')) { i += 1; }
    }
    else { result += next; }
  }
  return result;
}
