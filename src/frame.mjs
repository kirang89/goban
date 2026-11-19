/** @import { Background, Color, Frame, Mark, Point, Size } from './index.mjs' */
/** @typedef {{size: Size, grid: (Color|null)[], interactive: boolean, background: Background, preview: Color|undefined, lastMove: Point|undefined, marks: Mark[]}} RenderFrame */

const colors = ['black', 'white'];
const shapes = ['circle', 'triangle', 'square', 'cross', 'selection'];

/** @param {Frame & {background: Background}} input @returns {RenderFrame} */
export function readFrame({ size, stones = [], marks = [], lastMove, preview, interactive = true, background }) {
  if (!['dark', 'light', 'transparent'].includes(background)) {
    throw new TypeError('Background must be dark, light, or transparent.');
  }
  if (![9, 13, 19].includes(size)) throw new RangeError('Board size must be 9, 13, or 19.');
  /** @param {Point} point */
  const readPoint = ({ x, y }) => {
    if (![x, y].every(n => Number.isInteger(n) && n >= 0 && n < size)) {
      throw new RangeError(`Point (${x}, ${y}) is outside the board.`);
    }
    return { x, y };
  };
  /** @param {Color} color */
  const readColor = color => {
    if (!colors.includes(color)) throw new TypeError('Stone color must be black or white.');
    return color;
  };
  /** @type {(Color|null)[]} */
  const grid = Array(size * size).fill(null);
  for (const stone of stones) {
    const { x, y } = readPoint(stone);
    if (grid[y * size + x]) throw new Error(`Duplicate stone at (${x}, ${y}).`);
    grid[y * size + x] = readColor(stone.color);
  }
  return {
    size, grid, interactive, background,
    preview: preview === undefined ? undefined : readColor(preview),
    lastMove: lastMove === undefined ? undefined : readPoint(lastMove),
    marks: marks.map(mark => {
      if (mark.kind === 'label' ? typeof mark.text !== 'string' : !shapes.includes(mark.kind)) {
        throw new TypeError('A mark needs a supported shape or a text label.');
      }
      return { ...mark, at: readPoint(mark.at) };
    }),
  };
}

/** @param {RenderFrame} frame @param {Point} point */
export function stoneAt(frame, { x, y }) {
  return frame.grid[y * frame.size + x];
}

/** @param {number} x */
export function columnName(x) {
  return 'ABCDEFGHJKLMNOPQRST'[x];
}

/** @param {Size} size @param {Point} point */
export function pointName(size, { x, y }) {
  return columnName(x) + (size - y);
}
