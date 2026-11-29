// The geometry of the classic board artwork in plate-assets.mjs, kept apart from the images so
// layout code (the realistic renderer's framing, for one) can use it without loading them.
// test/plate-layout.test.mjs checks these against plate-assets.mjs.

/** Pixel position of the 19×19 grid's centre point in the board image. */
export const origin = /** @type {const} */ ([900, 762.6654704823153]);
/** Pixel step between grid lines along x. */
export const axisX = /** @type {const} */ ([67.16417910447761, 0]);
/** Pixel width of a stone sprite at the 19×19 spacing. */
export const spriteSize = 126.26865671641791;
