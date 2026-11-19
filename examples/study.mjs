/** @type {import('../src/index.mjs').Stone[]} */
const stones = [
  ...[[3,3], [5,3], [3,5], [15,3], [14,5], [3,15], [6,15], [14,14], [15,15], [14,16], [12,14]]
    .map(([x, y]) => ({ x, y, color: /** @type {const} */ ('black') })),
  ...[[4,3], [4,4], [5,4], [15,4], [16,5], [4,15], [4,16], [15,13], [16,14], [16,15], [15,16]]
    .map(([x, y]) => ({ x, y, color: /** @type {const} */ ('white') })),
];
/** @type {import('../src/index.mjs').Frame} */
export const frame = {
  size: 19, stones, lastMove: { x: 14, y: 16 },
  marks: [{ at: { x: 13, y: 15 }, kind: 'label', text: 'A' }],
};
