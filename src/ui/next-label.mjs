/** @import { Mark } from '../game.mjs' */

/**
 * The next free label on a move: A–Z, then 1, 2, 3 ….
 * @param {readonly Mark[]} marks
 */
export function nextLabel(marks) {
  const used = new Set(marks.flatMap(mark => mark.kind === 'label' ? [mark.text] : []));
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { if (!used.has(letter)) { return letter; } }
  for (let n = 1; ; n++) { if (!used.has(String(n))) { return String(n); } }
}
