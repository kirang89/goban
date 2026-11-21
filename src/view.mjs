import art from './plate-assets.mjs';
import { columnName, stoneAt } from './frame.mjs';

/** @import { Background, Color, Mark, Point, Size } from './index.mjs' */
/** @typedef {import('./frame.mjs').RenderFrame} RenderFrame */
/** @typedef {{ fill: string|null, ink: string, shadow: string, textShadow: string }} Palette */

const slab = { x: 240, y: 104, width: 1320, height: 1336 };
const margin = 56;
const width = slab.width + 2 * margin;
const height = slab.height + 2 * margin;
const centerX = art.origin[0] - slab.x + margin;
const centerY = art.origin[1] - slab.y + margin;
/** @type {Record<Exclude<Background, 'transparent'>, Palette>} */
const backgrounds = {
  dark: { fill: '#222322', ink: '#e1ded6', shadow: '#0009', textShadow: '#000c' },
  light: { fill: '#f7f6f2', ink: '#46423b', shadow: '#30200e44', textShadow: '#30200e44' },
};

export const aspectRatio = width / height;
const pitch = art.axisX[0];
const maxBackingWidth = 2048;

const loadStones = (/** @type {typeof art.stones} */ sources) => Promise.all([
  Promise.all(sources.B.map(loadImage)),
  Promise.all(sources.W.map(loadImage)),
]);

/** @type {ReturnType<typeof loadStones>|undefined} */
let hdStones;
function loadHDStones() {
  return hdStones ??= import('./stones-hd.mjs').then(module => loadStones(module.default)).catch(error => {
    hdStones = undefined;
    throw error;
  });
}

/** @param {HTMLCanvasElement} canvas */
function context2D(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is required.');
  return ctx;
}

/** @param {string} src @returns {Promise<HTMLImageElement>} */
function loadImage(src) {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}

/** @type {Promise<[HTMLImageElement, HTMLImageElement[], HTMLImageElement[]]>|undefined} */
let artwork;
/** @returns {Promise<[HTMLImageElement, HTMLImageElement[], HTMLImageElement[]]>} */
function loadArtwork() {
  artwork ??= Promise.all([
    loadImage(art.board),
    Promise.all(art.stones.B.map(loadImage)),
    Promise.all(art.stones.W.map(loadImage)),
  ]).catch(error => {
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

/** @param {Size} size @param {Point} point @returns {{x: number, y: number, edge: number, seed: number}} */
function stonePlacement(size, point) {
  const [x, y] = project(size, point);
  return { x, y, edge: art.spriteSize * spacing(size) / pitch, seed: point.x * 13 + point.y * 29 };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {boolean} coordinates
 * @param {() => void} redraw
 * @returns {Promise<{pointAt(event: MouseEvent, size: Size): Point|undefined, draw(frame: RenderFrame, preview: Point|undefined, focus: Point|undefined, pointerOnly?: boolean): void}>}
 */
export async function createView(canvas, coordinates, redraw) {
  const [wood, black, white] = await loadArtwork();
  /** @type {Record<Color, HTMLImageElement[]>} */
  const sprites = { black, white };
  /** @type {Record<Color, HTMLImageElement[]>|undefined} */
  let hdSprites;
  let requestedHD = false;
  const ctx = context2D(canvas);
  const base = canvas.ownerDocument.createElement('canvas');
  const background = context2D(base);
  /** @type {Size|undefined} */
  let gridSize;
  /** @type {Palette|undefined} */
  let gridPalette;
  /** @type {RenderFrame|undefined} */
  let cachedFrame;
  /** @type {RenderFrame|undefined} */
  let transparentFrame;
  /** @type {Palette|undefined} */
  let transparentPalette;
  /** @type {CanvasRenderingContext2D|undefined} */
  let sample;
  /** @type {CanvasPattern|undefined} */
  let grain;

  /** @param {RenderFrame} frame @returns {Palette} */
  function paletteFor(frame) {
    if (frame.background !== 'transparent') return backgrounds[frame.background];
    if (transparentFrame !== frame) {
      sample ??= createSample(canvas.ownerDocument);
      transparentPalette = transparentPalettes[pageIsDark(canvas, sample) ? 'dark' : 'light'];
      transparentFrame = frame;
    }
    return transparentPalette ?? transparentPalettes.light;
  }

  function resize() {
    const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
    const w = Math.min(maxBackingWidth, Math.round(canvas.clientWidth * ratio));
    if (w < 1) return false;
    if (gridSize && w === canvas.width) return true;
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
        if (cachedFrame) gridSize = cachedFrame = undefined;
        redraw();
      }, error => console.warn('Goban could not load high-resolution stones:', error));
    }
    const images = (needsHD && hdSprites ? hdSprites : sprites)[color];
    ctx.globalAlpha = opacity;
    // The visible stone sits above the sprite's midpoint because the sprite includes its shadow.
    const faceOffset = color === 'black' ? 0.023 : 0.025;
    ctx.drawImage(images[seed % images.length], x - edge / 2, y - edge / 2 + edge * faceOffset, edge, edge);
    ctx.globalAlpha = 1;
  }

  /** @param {CanvasRenderingContext2D} ctx @param {RenderFrame} frame */
  function drawStones(ctx, { size, grid }) {
    for (const [i, color] of grid.entries()) {
      if (color) drawStone(ctx, size, { x: i % size, y: Math.floor(i / size) }, color);
    }
  }

  return {
    pointAt(event, size) {
      const rect = canvas.getBoundingClientRect();
      const middle = (size - 1) / 2;
      const step = spacing(size);
      const px = (event.clientX - rect.left) * width / rect.width - centerX;
      const py = (event.clientY - rect.top) * height / rect.height - centerY;
      // Each edge point owns half a space past the edge line, like interior points.
      // Smaller boards space out the grid, so their edge stones reach further out.
      const limit = (middle + 0.5) * step;
      if (Math.abs(px) >= limit || Math.abs(py) >= limit) return;
      return { x: Math.round(px / step + middle), y: Math.round(py / step + middle) };
    },
    /** @param {RenderFrame} frame @param {Point|undefined} preview @param {Point|undefined} focus @param {boolean} [pointerOnly] */
    draw(frame, preview, focus, pointerOnly = false) {
      if (!resize()) return;
      const { size, lastMove, marks } = frame;
      const palette = paletteFor(frame);
      if (gridSize !== size || gridPalette !== palette || (cachedFrame && cachedFrame !== frame)) {
        if (palette.fill) grain ??= createGrain(background);
        drawSlab(background, wood, palette, grain);
        drawGrid(background, size, coordinates ? palette : undefined);
        gridSize = size;
        gridPalette = palette;
        cachedFrame = undefined;
      }
      // Reuse the grid canvas for settled stones only when the pointer moves.
      if (pointerOnly && !cachedFrame) {
        drawStones(background, frame);
        cachedFrame = frame;
      }
      // A transparent copy won't cover pixels left by the previous frame.
      if (!palette.fill) ctx.clearRect(0, 0, width, height);
      ctx.drawImage(base, 0, 0, width, height);
      if (!cachedFrame) drawStones(ctx, frame);
      if (preview && frame.preview && !stoneAt(frame, preview)) drawStone(ctx, size, preview, frame.preview, 0.5);
      if (lastMove && !marks.some(mark => mark.at.x === lastMove.x && mark.at.y === lastMove.y)) {
        drawMark(ctx, frame, { at: lastMove, kind: 'circle' });
      }
      for (const mark of marks) drawMark(ctx, frame, mark);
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
    },
  };
}

const transparentPalettes = {
  dark: { ...backgrounds.dark, fill: null, ink: '#fff' },
  light: { ...backgrounds.light, fill: null, ink: '#000' },
};

/** @param {Document} doc @returns {CanvasRenderingContext2D} */
function createSample(doc) {
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is required.');
  ctx.globalCompositeOperation = 'destination-over';
  return ctx;
}

/** @param {HTMLCanvasElement} canvas @param {CanvasRenderingContext2D} sample */
function pageIsDark(canvas, sample) {
  const window = canvas.ownerDocument.defaultView;
  if (!window) return false;
  sample.clearRect(0, 0, 1, 1);
  for (let element = /** @type {Element|null} */ (canvas); element;) {
    sample.fillStyle = window.getComputedStyle(element).backgroundColor;
    sample.fillRect(0, 0, 1, 1);
    const parent = element.parentElement;
    if (parent) {
      element = parent;
    } else {
      const root = element.getRootNode();
      element = root instanceof ShadowRoot ? root.host : null;
    }
  }
  const scheme = window.getComputedStyle(canvas.ownerDocument.documentElement).colorScheme.split(' ');
  const dark = scheme.includes('dark') &&
    (!scheme.includes('light') || window.matchMedia('(prefers-color-scheme: dark)').matches);
  sample.fillStyle = dark ? '#121212' : '#fff';
  sample.fillRect(0, 0, 1, 1);

  const [r, g, b] = sample.getImageData(0, 0, 1, 1).data;
  /** @param {number} value */
  const linear = (value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) < 0.179;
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
  if (!pattern) throw new Error('Could not create the background grain.');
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
  for (const y of stars) for (const x of stars) {
    if (size === 9 && (x === middle) !== (y === middle)) continue;
    ctx.beginPath();
    ctx.arc(...project(size, { x, y }), 4.2, 0, 2 * Math.PI);
    ctx.fill();
  }
  if (!palette) return;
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

/** @param {CanvasRenderingContext2D} ctx @param {RenderFrame} frame @param {Mark} mark */
function drawMark(ctx, frame, mark) {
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
  if (kind === 'circle' || kind === 'selection') {
    ctx.arc(x, y, kind === 'selection' ? radius * 0.58 : radius, 0, Math.PI * 2);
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
  if (kind === 'selection') ctx.fill();
  else ctx.stroke();
}
