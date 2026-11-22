/** @import { Point, Size } from './index.mjs' */

/** Go column letters skip I. @param {number} x */
export function columnName(x) {
  return 'ABCDEFGHJKLMNOPQRST'[x];
}

/** @param {Size} size @param {Point} point */
export function pointName(size, { x, y }) {
  return columnName(x) + (size - y);
}
