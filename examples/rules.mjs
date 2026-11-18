const COLORS = new Set(['B', 'W']);

export function createPosition(size = 19, next = 'B') {
  validateSize(size);
  validateColor(next, 'next');
  return {
    size,
    stones: Array(size * size).fill(null),
    next,
    captures: { B: 0, W: 0 },
    last: null,
    moveNumber: 0,
    ko: null,
  };
}

export function play(position, x, y, color = position.next) {
  validatePosition(position);
  validateColor(color, 'color');
  if (x === null && y === null) {
    return { ...position, next: opposite(color), last: { x: null, y: null, color }, moveNumber: position.moveNumber + 1, ko: null };
  }
  validateCoordinate(position.size, x, y);
  const point = indexOf(position.size, x, y);
  if (position.ko === point) throw new Error('Simple ko');
  if (position.stones[point] !== null) throw new Error('That point is occupied');

  const stones = position.stones.slice();
  stones[point] = color;
  let captured = 0;
  for (const neighbor of neighbors(position.size, x, y)) {
    const neighborPoint = indexOf(position.size, neighbor.x, neighbor.y);
    if (stones[neighborPoint] === opposite(color)) {
      const group = groupAt(stones, position.size, neighbor.x, neighbor.y);
      if (group.liberties.size === 0) {
        for (const stone of group.stones) stones[stone] = null;
        captured += group.stones.length;
      }
    }
  }

  const ownGroup = groupAt(stones, position.size, x, y);
  if (ownGroup.liberties.size === 0) throw new Error('Suicide is not allowed');
  const ko = captured === 1 && ownGroup.stones.length === 1
    ? position.stones.findIndex((stone, i) => stone === opposite(color) && stones[i] === null)
    : null;
  return {
    size: position.size,
    stones,
    next: opposite(color),
    captures: { ...position.captures, [color]: position.captures[color] + captured },
    last: { x, y, color },
    moveNumber: position.moveNumber + 1,
    ko: ko === -1 ? null : ko,
  };
}

export function toRendererStones(position) {
  return position.stones.flatMap((color, index) => color
    ? [{ x: index % position.size, y: Math.floor(index / position.size), color: color === 'B' ? 'black' : 'white' }]
    : []);
}

function validatePosition(position) {
  if (!position || typeof position !== 'object') throw new Error('Invalid position');
  validateSize(position.size);
  if (!Array.isArray(position.stones) || position.stones.length !== position.size ** 2) throw new Error('Invalid stones');
  position.stones.forEach(stone => { if (stone !== null) validateColor(stone, 'stone'); });
  validateColor(position.next, 'next');
}
function validateSize(size) { if (!Number.isInteger(size) || ![9, 13, 19].includes(size)) throw new Error('Board size must be 9, 13, or 19'); }
function validateColor(color, name) { if (!COLORS.has(color)) throw new Error(`${name} must be B or W`); }
function validateCoordinate(size, x, y) { if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= size || y >= size) throw new Error('Point is out of bounds'); }
function indexOf(size, x, y) { return y * size + x; }
function opposite(color) { return color === 'B' ? 'W' : 'B'; }
function neighbors(size, x, y) { return [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }].filter(p => p.x >= 0 && p.y >= 0 && p.x < size && p.y < size); }
function groupAt(stones, size, x, y) {
  const color = stones[indexOf(size, x, y)];
  const group = { stones: [], liberties: new Set() };
  if (!color) return group;
  const seen = new Set();
  const pending = [indexOf(size, x, y)];
  while (pending.length) {
    const point = pending.pop();
    if (seen.has(point)) continue;
    seen.add(point);
    const px = point % size;
    const py = Math.floor(point / size);
    group.stones.push(point);
    for (const neighbor of neighbors(size, px, py)) {
      const neighborPoint = indexOf(size, neighbor.x, neighbor.y);
      if (stones[neighborPoint] === null) group.liberties.add(neighborPoint);
      else if (stones[neighborPoint] === color && !seen.has(neighborPoint)) pending.push(neighborPoint);
    }
  }
  return group;
}
