const colors = ['black', 'white'];
const shapes = ['circle', 'triangle', 'square', 'cross', 'selection'];

export function readFrame({ size, stones = [], marks = [], lastMove, preview, interactive = true }) {
  if (![9, 13, 19].includes(size)) throw new RangeError('Board size must be 9, 13, or 19.');
  const readPoint = ({ x, y }) => {
    if (![x, y].every(n => Number.isInteger(n) && n >= 0 && n < size)) {
      throw new RangeError(`Point (${x}, ${y}) is outside the board.`);
    }
    return { x, y };
  };
  const readColor = color => {
    if (!colors.includes(color)) throw new TypeError('Stone color must be black or white.');
    return color;
  };
  const grid = Array(size * size).fill(null);
  for (const stone of stones) {
    const { x, y } = readPoint(stone);
    if (grid[y * size + x]) throw new Error(`Duplicate stone at (${x}, ${y}).`);
    grid[y * size + x] = readColor(stone.color);
  }
  return {
    size, grid, interactive,
    preview: preview === undefined ? undefined : readColor(preview),
    lastMove: lastMove === undefined ? undefined : readPoint(lastMove),
    marks: marks.map(({ at, kind, text }) => {
      if (kind === 'label' ? typeof text !== 'string' : !shapes.includes(kind)) {
        throw new TypeError('A mark needs a supported shape or a text label.');
      }
      return { at: readPoint(at), kind, text };
    }),
  };
}

export function stoneAt(frame, { x, y }) {
  return frame.grid[y * frame.size + x];
}

export function columnName(x) {
  return 'ABCDEFGHJKLMNOPQRST'[x];
}

export function pointName(size, { x, y }) {
  return columnName(x) + (size - y);
}
