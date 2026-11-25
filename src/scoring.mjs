// Counting a finished game. Internal: the board uses it in its scoring phase.
//
// Empty regions are flood-filled after dead stones are taken off. A region bordered only by one
// colour's living stones is that colour's territory; one touching both is neutral (dame). People
// can also mark a region neutral by hand, for seki under Japanese rules, whose eyes don't count
// but can't be told apart from territory without reading the position.
//
// Japanese (territory): territory + prisoners (captures, plus dead stones taken off) + komi for White.
// Chinese (area): living stones + territory + komi for White, plus a point for each handicap stone.
// Prisoners don't count.

/** @import { Color, Point, Size } from './index.mjs' */

/** @typedef {'japanese' | 'chinese'} Rules */

/**
 * @typedef {{
 *   black: number, white: number, result: string,
 *   territory: { black: Point[], white: Point[] }, neutral: Point[], dead: Point[],
 *   detail: { black: { territory: number, stones: number, prisoners: number }, white: { territory: number, stones: number, prisoners: number, komi: number, handicap: number } },
 * }} Score
 */

export const DEFAULT_KOMI = /** @type {const} */ ({ japanese: 6.5, chinese: 7.5 });

/** @param {number} x @param {number} y */
export const key = (x, y) => `${x},${y}`;

/**
 * @param {{ size: Size, stones: readonly { x: number, y: number, color: Color }[], captures: Readonly<Record<Color, number>> }} position
 * @param {{ rules: Rules, komi: number, handicap?: number, dead: ReadonlySet<string>, neutral: ReadonlySet<string> }} options
 *   `dead`: stones marked dead, by "x,y". `neutral`: any empty point of a region marked neutral.
 *   `handicap`: Black's handicap stones. Under area rules White gets a point for each, because
 *   Black's extra stones would otherwise count for Black.
 * @returns {Score}
 */
export function score({ size, stones, captures }, { rules, komi, handicap = 0, dead, neutral }) {
  /** @type {(Color|null)[]} */
  const board = Array(size * size).fill(null);
  const deadStones = { black: 0, white: 0 };
  /** @type {Point[]} */
  const deadPoints = [];
  const living = { black: 0, white: 0 };
  for (const stone of stones) {
    if (dead.has(key(stone.x, stone.y))) {
      deadStones[stone.color]++;
      deadPoints.push({ x: stone.x, y: stone.y });
    } else {
      board[stone.y * size + stone.x] = stone.color;
      living[stone.color]++;
    }
  }

  /** @type {{ black: Point[], white: Point[] }} */
  const territory = { black: [], white: [] };
  /** @type {Point[]} */
  const neutralPoints = [];
  const seen = new Uint8Array(size * size);
  for (let start = 0; start < size * size; start++) {
    if (board[start] !== null || seen[start]) { continue; }
    // Flood-fill one empty region (dead stones count as empty) and note which colours border it.
    /** @type {Point[]} */
    const region = [];
    const borders = new Set();
    let markedNeutral = false;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = /** @type {number} */ (stack.pop());
      const x = i % size, y = Math.floor(i / size);
      region.push({ x, y });
      if (neutral.has(key(x, y))) { markedNeutral = true; }
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) { continue; }
        const j = ny * size + nx;
        const color = board[j];
        if (color) { borders.add(color); }
        else if (!seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    const owner = borders.size === 1 && !markedNeutral ? /** @type {Color} */ ([...borders][0]) : null;
    if (owner) { territory[owner].push(...region); }
    else { neutralPoints.push(...region); }
  }

  const japanese = rules === 'japanese';
  const prisoners = {
    black: japanese ? captures.black + deadStones.white : 0,
    white: japanese ? captures.white + deadStones.black : 0,
  };
  const stonesCounted = { black: japanese ? 0 : living.black, white: japanese ? 0 : living.white };
  const black = territory.black.length + prisoners.black + stonesCounted.black;
  const compensation = japanese ? 0 : handicap;
  const white = territory.white.length + prisoners.white + stonesCounted.white + komi + compensation;
  return {
    black, white, result: result(black - white),
    territory, neutral: neutralPoints, dead: deadPoints,
    detail: {
      black: { territory: territory.black.length, stones: stonesCounted.black, prisoners: prisoners.black },
      white: { territory: territory.white.length, stones: stonesCounted.white, prisoners: prisoners.white, komi, handicap: compensation },
    },
  };
}

/** SGF RE: "B+3.5", "W+0.5", or "0" for a draw. @param {number} margin */
export function result(margin) {
  if (margin === 0) { return '0'; }
  const points = Math.abs(margin);
  return `${margin > 0 ? 'B' : 'W'}+${Number.isInteger(points) ? points : points.toFixed(1)}`;
}

/**
 * Every stone in the group at a point, as "x,y" keys, for marking a whole group dead at once.
 * @param {Size} size @param {readonly { x: number, y: number, color: Color }[]} stones @param {Point} at
 */
export function groupAt(size, stones, at) {
  const colors = new Map(stones.map(stone => [key(stone.x, stone.y), stone.color]));
  const color = colors.get(key(at.x, at.y));
  if (!color) { return []; }
  const group = new Set([key(at.x, at.y)]);
  const stack = [at];
  while (stack.length) {
    const { x, y } = /** @type {Point} */ (stack.pop());
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      const k = key(nx, ny);
      if (nx < 0 || ny < 0 || nx >= size || ny >= size || group.has(k) || colors.get(k) !== color) { continue; }
      group.add(k);
      stack.push({ x: nx, y: ny });
    }
  }
  return [...group];
}

/**
 * Every empty point in the region at a point (dead stones count as empty), for marking it neutral.
 * @param {Size} size @param {readonly { x: number, y: number, color: Color }[]} stones
 * @param {ReadonlySet<string>} dead @param {Point} at
 */
export function regionAt(size, stones, dead, at) {
  const occupied = new Set(stones.filter(stone => !dead.has(key(stone.x, stone.y))).map(stone => key(stone.x, stone.y)));
  if (occupied.has(key(at.x, at.y))) { return []; }
  const region = new Set([key(at.x, at.y)]);
  const stack = [at];
  while (stack.length) {
    const { x, y } = /** @type {Point} */ (stack.pop());
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      const k = key(nx, ny);
      if (nx < 0 || ny < 0 || nx >= size || ny >= size || region.has(k) || occupied.has(k)) { continue; }
      region.add(k);
      stack.push({ x: nx, y: ny });
    }
  }
  return [...region];
}

/**
 * How strongly each point of territory is held, from 0 (weak) to 1 (strong), for drawing only: the
 * count doesn't change. Every living stone gives off influence that falls off by `FALLOFF` per line
 * of distance; a point's strength is its owner's influence minus the other side's. A point right
 * next to a solid wall of the owner's stones, with the other side's wall just beyond, is about 1.
 * Dead stones give off nothing, and their own points stay at 1 so they still read as dead. One value
 * per point, row by row; 0 where there's no territory.
 * @param {Size} size @param {readonly { x: number, y: number, color: Color }[]} stones
 * @param {readonly Point[]} dead @param {{ black: readonly Point[], white: readonly Point[] }} territory
 * @returns {Float32Array}
 */
export function territoryStrength(size, stones, dead, territory) {
  const strength = new Float32Array(size * size);
  const isDead = new Set(dead.map(p => key(p.x, p.y)));
  const living = stones.filter(stone => !isDead.has(key(stone.x, stone.y)));
  /** @param {Point} p @param {Color} color */
  const influence = (p, color) => {
    let total = 0;
    for (const s of living) { if (s.color === color) { total += FALLOFF ** (Math.abs(s.x - p.x) + Math.abs(s.y - p.y)); } }
    return total;
  };
  for (const owner of /** @type {const} */ (['black', 'white'])) {
    const other = owner === 'black' ? 'white' : 'black';
    for (const p of territory[owner]) {
      strength[p.y * size + p.x] = isDead.has(key(p.x, p.y)) ? 1 : Math.min(1, Math.max(0, influence(p, owner) - influence(p, other)));
    }
  }
  return strength;
}

/** How much a stone's influence keeps per line of distance. */
const FALLOFF = 0.6;
