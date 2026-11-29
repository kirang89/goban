import { axisX, origin, spriteSize } from '../plate-layout.mjs';
import { columnName } from '../frame.mjs';
import { watchSize } from './watch-size.mjs';

/** @import { Color, Mark, Point, Size } from '../index.mjs' */
/** @import { CreateRenderer, Cursor, ResolvedBackground, ResolvedFrame } from './types.d.mts' */
/** @typedef {{ fill: string|null, ink: string, shadow: string, textShadow: string }} Palette */
/** @typedef {{ project(size: Size, point: Point): [number, number], spacing(size: Size): number }} MarkLayout */

const slab = { x: 240, y: 104, width: 1320, height: 1336 };
const margin = 56;
const width = slab.width + 2 * margin;
const height = slab.height + 2 * margin;
const centerX = origin[0] - slab.x + margin;
const centerY = origin[1] - slab.y + margin;
const dark = { fill: '#222322', ink: '#e1ded6', shadow: '#0009', textShadow: '#000c' };
const light = { fill: '#f7f6f2', ink: '#46423b', shadow: '#30200e44', textShadow: '#30200e44' };
/** @type {Record<ResolvedBackground, Palette>} */
export const palettes = {
  dark,
  light,
  'transparent-on-dark': { ...dark, fill: null, ink: '#fff' },
  'transparent-on-light': { ...light, fill: null, ink: '#000' },
};

const pitch = axisX[0];
/** Width over height of the classic board, coordinates margin included. */
export const aspectRatio = width / height;
/** Fractions of the frame between the grid's outer lines and the frame's edges, for matching framing. */
export const gridInset = {
  left: (centerX - 9 * pitch) / width, right: (width - centerX - 9 * pitch) / width,
  top: (centerY - 9 * pitch) / height, bottom: (height - centerY - 9 * pitch) / height,
};
const maxBackingWidth = 2048;

const loadStones = (/** @type {{ B: string[], W: string[] }} */ sources) => Promise.all([
  Promise.all(sources.B.map(loadImage)),
  Promise.all(sources.W.map(loadImage)),
]);

/** @type {ReturnType<typeof loadStones>|undefined} */
let hdStones;
function loadHDStones() {
  return hdStones ??= import('../stones-hd.mjs').then(module => loadStones(module.default)).catch(error => {
    hdStones = undefined;
    throw error;
  });
}

/** @param {HTMLCanvasElement} canvas */
function context2D(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) { throw new Error('Canvas 2D is required.'); }
  return ctx;
}

/** @param {string} src @returns {Promise<HTMLImageElement>} */
function loadImage(src) {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}

/** @type {Promise<typeof import('../plate-assets.mjs').default>|undefined} */
let artFile;
function loadArtFile() {
  return artFile ??= import('../plate-assets.mjs').then(module => module.default).catch(error => {
    artFile = undefined;
    throw error;
  });
}
// The artwork is a module of its own, so it stays out of the library's first download, but its
// fetch starts as soon as the library loads, so the first classic board doesn't wait for it. A
// failed fetch is retried when a classic board needs the artwork.
// oxlint-disable-next-line unicorn/prefer-top-level-await -- Awaiting would hold up the library's loading until the artwork arrives.
loadArtFile().catch(() => {});

/** @type {Promise<[HTMLImageElement, HTMLImageElement[], HTMLImageElement[]]>|undefined} */
let artwork;
/** @returns {Promise<[HTMLImageElement, HTMLImageElement[], HTMLImageElement[]]>} */
function loadArtwork() {
  // Decoded on first use, so apps that only draw realistic boards don't spend memory on the images.
  artwork ??= loadArtFile().then(art => Promise.all([
    loadImage(art.board),
    Promise.all(art.stones.B.map(loadImage)),
    Promise.all(art.stones.W.map(loadImage)),
  ])).catch(error => {
    artwork = undefined;
    throw error;
  });
  return artwork;
}

/** @param {Size} size */
function spacing(size) { return 18 * pitch / (size - 1); }

/** @param {Size} size @param {Point} point @returns {[number, number]} */
function project(size, { x, y }) {
  const middle = (size - 1) / 2;
  return [centerX + (x - middle) * spacing(size), centerY + (y - middle) * spacing(size)];
}

/** @type {MarkLayout} */
const classicLayout = { project, spacing };

/** @param {Size} size @param {Point} point @returns {{x: number, y: number, edge: number, seed: number}} */
function stonePlacement(size, point) {
  const [x, y] = project(size, point);
  return { x, y, edge: spriteSize * spacing(size) / pitch, seed: point.x * 13 + point.y * 29 };
}

/** @param {ResolvedFrame} frame @param {Point} point */
function stoneAt({ size, stones }, { x, y }) {
  return stones[y * size + x];
}

/** The Canvas 2D renderer: photographed wood and pre-rendered stone sprites. @type {CreateRenderer} */
export async function createClassicRenderer(container, { coordinates }) {
  const [wood, black, white] = await loadArtwork();
  const doc = container.ownerDocument;
  const canvas = doc.createElement('canvas');
  canvas.style.cssText = `display:block;width:100%;height:auto;aspect-ratio:${width / height}`;
  canvas.textContent = 'A browser with Canvas 2D support is required.';
  container.append(canvas);
  /** @type {Record<Color, HTMLImageElement[]>} */
  const sprites = { black, white };
  /** @type {Record<Color, HTMLImageElement[]>|undefined} */
  let hdSprites;
  let requestedHD = false;
  let destroyed = false;
  const ctx = context2D(canvas);
  const base = doc.createElement('canvas');
  const background = context2D(base);
  /** @type {Size|undefined} */
  let gridSize;
  /** @type {Palette|undefined} */
  let gridPalette;
  /** @type {ResolvedFrame|undefined} */
  let cachedFrame;
  /** @type {CanvasPattern|undefined} */
  let grain;
  /** @type {ResolvedFrame|undefined} */
  let frame;
  /** @type {Cursor} */
  let cursor = {};

  function resize() {
    const ratio = doc.defaultView?.devicePixelRatio || 1;
    const w = Math.min(maxBackingWidth, Math.round(canvas.clientWidth * ratio));
    if (w < 1) { return false; }
    if (gridSize && w === canvas.width) { return true; }
    canvas.width = base.width = w;
    canvas.height = base.height = Math.max(1, Math.round(height * w / width));
    for (const context of [ctx, background]) {
      context.setTransform(w / width, 0, 0, canvas.height / height, 0, 0);
      context.imageSmoothingQuality = 'high';
    }
    gridSize = cachedFrame = undefined;
    return true;
  }

  /** @param {CanvasRenderingContext2D} ctx @param {Size} size @param {Point} point @param {Color} color @param {number} [opacity] */
  function drawStone(ctx, size, point, color, opacity = 1) {
    const { x, y, edge, seed } = stonePlacement(size, point);
    // The sprite includes its contact shadow. Compare its whole footprint to the source.
    const needsHD = edge * canvas.width / width > sprites[color][0].naturalWidth;
    if (needsHD && !requestedHD) {
      requestedHD = true;
      loadHDStones().then(([black, white]) => {
        hdSprites = { black, white };
        if (cachedFrame) { gridSize = cachedFrame = undefined; }
        paint();
      // oxlint-disable-next-line no-console -- The board recovers from this; the console is the only place to report it.
      }, error => console.warn('Goban could not load high-resolution stones:', error));
    }
    const images = (needsHD && hdSprites ? hdSprites : sprites)[color];
    ctx.globalAlpha = opacity;
    // The visible stone sits above the sprite's midpoint because the sprite includes its shadow.
    const faceOffset = color === 'black' ? 0.023 : 0.025;
    ctx.drawImage(images[seed % images.length], x - edge / 2, y - edge / 2 + edge * faceOffset, edge, edge);
    ctx.globalAlpha = 1;
  }

  /** @param {CanvasRenderingContext2D} ctx @param {ResolvedFrame} frame */
  function drawStones(ctx, { size, stones, dead }) {
    for (const [i, color] of stones.entries()) {
      if (color) { drawStone(ctx, size, { x: i % size, y: Math.floor(i / size) }, color); }
    }
    for (const stone of dead ?? []) { drawStone(ctx, size, stone, stone.color, DEAD_OPACITY); }
  }

  /** @param {boolean} [cursorOnly] Only the cursor changed since the last paint. */
  function paint(cursorOnly = false) {
    if (destroyed || !frame || !resize()) { return; }
    const { size, lastMove, marks } = frame;
    const palette = palettes[frame.background];
    if (gridSize !== size || gridPalette !== palette || (cachedFrame && cachedFrame !== frame)) {
      if (palette.fill) { grain ??= createGrain(background); }
      drawSlab(background, wood, palette, grain);
      drawGrid(background, size, coordinates ? palette : undefined);
      gridSize = size;
      gridPalette = palette;
      cachedFrame = undefined;
    }
    // Reuse the grid canvas for settled stones only when the cursor moves.
    if (cursorOnly && !cachedFrame) {
      drawStones(background, frame);
      cachedFrame = frame;
    }
    // A transparent copy won't cover pixels left by the previous frame.
    if (!palette.fill) { ctx.clearRect(0, 0, width, height); }
    ctx.drawImage(base, 0, 0, width, height);
    if (!cachedFrame) { drawStones(ctx, frame); }
    const { previewStone, focus } = cursor;
    if (previewStone) { drawStone(ctx, size, previewStone, previewStone.color, 0.5); }
    if (lastMove) { drawMark(ctx, frame, { at: lastMove, kind: 'circle' }, classicLayout); }
    for (const mark of marks) { drawMark(ctx, frame, mark, classicLayout); }
    drawTerritory(ctx, frame, classicLayout);
    if (focus) {
      const [x, y] = project(size, focus);
      const radius = spacing(size) * 0.43;
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#27190f';
      ctx.strokeRect(x - radius, y - radius, radius * 2, radius * 2);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#ffe5a6';
      ctx.strokeRect(x - radius, y - radius, radius * 2, radius * 2);
    }
  }

  const stopWatching = watchSize(canvas, () => paint());

  return {
    setFrame(next, nextCursor) {
      frame = next;
      cursor = nextCursor;
      paint();
    },
    setCursor(next) {
      cursor = next;
      paint(true);
    },
    intersectionAt(x, y) {
      if (!frame) { return; }
      const { size } = frame;
      const rect = canvas.getBoundingClientRect();
      const middle = (size - 1) / 2;
      const step = spacing(size);
      const px = x * width / rect.width - centerX;
      const py = y * height / rect.height - centerY;
      // Each edge point owns half a space past the edge line, like interior points.
      // Smaller boards space out the grid, so their edge stones reach further out.
      const limit = (middle + 0.5) * step;
      if (Math.abs(px) >= limit || Math.abs(py) >= limit) { return; }
      return { x: Math.round(px / step + middle), y: Math.round(py / step + middle) };
    },
    // Classic draws only when something changes, so it has no frame rate to show.
    showStats() {},
    destroy() {
      destroyed = true;
      stopWatching();
      canvas.remove();
    },
  };
}

/** @param {CanvasRenderingContext2D} ctx */
function createGrain(ctx) {
  const tile = ctx.canvas.ownerDocument.createElement('canvas');
  tile.width = tile.height = 96;
  const tileCtx = context2D(tile);
  const pixels = tileCtx.createImageData(tile.width, tile.height);
  let seed = 19;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const shade = seed & 1 ? 255 : 0;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
    pixels.data[i + 3] = (seed >>> 8) % 13;
  }
  tileCtx.putImageData(pixels, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) { throw new Error('Could not create the background grain.'); }
  return pattern;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement} wood
 * @param {Palette} palette
 * @param {CanvasPattern} [grain]
 */
function drawSlab(ctx, wood, palette, grain) {
  if (palette.fill) {
    ctx.fillStyle = palette.fill;
    ctx.fillRect(0, 0, width, height);
    if (grain) {
      grain.setTransform(new DOMMatrix().scale(width / ctx.canvas.width, height / ctx.canvas.height));
      ctx.fillStyle = grain;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    ctx.clearRect(0, 0, width, height);
  }
  ctx.save();
  // High-quality resampling of the large wood image costs 30-250 ms of raster
  // work per redraw at 2-3x; medium is visually indistinguishable here.
  // Stones keep the context's high quality: restore() undoes this.
  ctx.imageSmoothingQuality = 'medium';
  ctx.shadowColor = palette.shadow;
  const scale = ctx.canvas.width / width;
  ctx.shadowBlur = 22 * scale;
  ctx.shadowOffsetY = 8 * scale;
  ctx.drawImage(wood, slab.x, slab.y, slab.width, slab.height,
    margin, margin, slab.width, slab.height);
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {Size} size @param {Palette|undefined} palette */
function drawGrid(ctx, size, palette) {
  const end = size - 1;
  const [left, top] = project(size, { x: 0, y: 0 });
  const [right, bottom] = project(size, { x: end, y: end });
  ctx.beginPath();
  for (let i = 0; i < size; i++) {
    const [x, y] = project(size, { x: i, y: i });
    ctx.moveTo(x, top); ctx.lineTo(x, bottom);
    ctx.moveTo(left, y); ctx.lineTo(right, y);
  }
  ctx.strokeStyle = 'rgba(44,29,17,.92)';
  ctx.lineWidth = 2.05;
  ctx.stroke();
  ctx.fillStyle = '#352518';
  const middle = end / 2;
  const inset = size === 9 ? 2 : 3;
  const stars = [inset, middle, end - inset];
  for (const y of stars) {
    for (const x of stars) {
      if (size === 9 && (x === middle) !== (y === middle)) { continue; }
      ctx.beginPath();
      ctx.arc(...project(size, { x, y }), 4.2, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  if (!palette) { return; }
  ctx.save();
  ctx.fillStyle = palette.ink;
  const scale = ctx.canvas.width / width;
  ctx.shadowColor = palette.textShadow;
  ctx.shadowBlur = 4 * scale;
  ctx.shadowOffsetY = 3 * scale;
  ctx.font = '600 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < size; i++) {
    const [x, y] = project(size, { x: i, y: i });
    ctx.fillText(String(columnName(i)), x, margin / 2);
    ctx.fillText(String(columnName(i)), x, height - margin / 2);
    ctx.fillText(String(size - i), margin / 2, y);
    ctx.fillText(String(size - i), width - margin / 2, y);
  }
  ctx.restore();
}

/** How strongly dead stones show while counting: clearly there, clearly not in play. */
export const DEAD_OPACITY = 0.45;

/**
 * Dead stones as faded discs, for renderers without stone sprites (the realistic renderer's decal).
 * @param {CanvasRenderingContext2D} ctx @param {ResolvedFrame} frame @param {MarkLayout} layout
 */
export function drawDeadDiscs(ctx, frame, { project, spacing }) {
  const radius = spacing(frame.size) * 0.47;
  for (const stone of frame.dead ?? []) {
    const [x, y] = project(frame.size, stone);
    ctx.globalAlpha = DEAD_OPACITY;
    ctx.fillStyle = stone.color === 'black' ? '#151513' : '#f6f3ea';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

/**
 * Counting marks. Territory is small filled squares in the owner's colour, the usual SGF TB/TW
 * markers; on a faded stone the square shows whose prisoner it is. Points that count for neither
 * side get a small grey cross.
 * @param {CanvasRenderingContext2D} ctx @param {ResolvedFrame} frame @param {MarkLayout} layout
 */
export function drawTerritory(ctx, frame, { project, spacing }) {
  if (!frame.territory) { return; }
  const half = spacing(frame.size) * 0.13;
  ctx.strokeStyle = '#6f7469';
  ctx.lineWidth = Math.max(1.5, half / 3);
  ctx.lineCap = 'round';
  for (const point of frame.neutral ?? []) {
    const [x, y] = project(frame.size, point);
    const r = half * 0.8;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
    ctx.stroke();
  }
  for (const [color, points] of /** @type {const} */ ([['black', frame.territory.black], ['white', frame.territory.white]])) {
    ctx.fillStyle = color === 'black' ? '#151513' : '#f6f3ea';
    ctx.strokeStyle = color === 'black' ? '#f6f3ea99' : '#151513aa';
    ctx.lineWidth = Math.max(1, half / 5);
    for (const point of points) {
      const [x, y] = project(frame.size, point);
      // Full size where the owner's influence is strong, shrinking as it weakens.
      const strength = frame.territory.strength?.[point.y * frame.size + point.x] ?? 1;
      const h = half * (0.3 + 0.7 * strength);
      ctx.fillRect(x - h, y - h, h * 2, h * 2);
      ctx.strokeRect(x - h, y - h, h * 2, h * 2);
    }
  }
}

/**
 * Draws a mark in the layout's units. The realistic renderer reuses this for its mark decals.
 * @param {CanvasRenderingContext2D} ctx @param {ResolvedFrame} frame @param {Mark} mark @param {MarkLayout} layout
 */
export function drawMark(ctx, frame, mark, { project, spacing }) {
  const { at, kind } = mark;
  const color = stoneAt(frame, at);
  const [x, y] = project(frame.size, at);
  const radius = spacing(frame.size) * 0.22;
  const ink = color === 'black' ? '#fff3dc' : '#332013';
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = Math.max(3, radius / 5);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (kind === 'label') {
    ctx.font = `700 ${radius * 1.8}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!color) {
      const w = Math.min(radius * 3, ctx.measureText(mark.text).width) + 8;
      ctx.fillStyle = '#dfbb87';
      ctx.fillRect(x - w / 2, y - radius, w, radius * 2);
      ctx.fillStyle = ink;
    }
    ctx.fillText(mark.text, x, y, radius * 3);
    return;
  }
  ctx.beginPath();
  if (kind === 'circle' || kind === 'dot') {
    ctx.arc(x, y, kind === 'dot' ? radius * 0.58 : radius, 0, Math.PI * 2);
  } else if (kind === 'triangle') {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y + radius * 0.8);
    ctx.lineTo(x - radius, y + radius * 0.8);
    ctx.closePath();
  } else if (kind === 'square') {
    ctx.rect(x - radius, y - radius, radius * 2, radius * 2);
  } else {
    ctx.moveTo(x - radius, y - radius); ctx.lineTo(x + radius, y + radius);
    ctx.moveTo(x + radius, y - radius); ctx.lineTo(x - radius, y + radius);
  }
  if (kind === 'dot') { ctx.fill(); }
  else { ctx.stroke(); }
}
