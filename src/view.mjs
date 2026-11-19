import art from './plate-assets.mjs';
import { columnName, stoneAt } from './frame.mjs';

const width = 1800;
const height = 1550;
const [centerX, centerY] = art.origin;
const pitch = art.axisX[0];

function loadImage(src) {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}

let artwork;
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

function spacing(size) { return 18 * pitch / (size - 1); }

function project(size, { x, y }) {
  const middle = (size - 1) / 2;
  return [centerX + (x - middle) * spacing(size), centerY + (y - middle) * spacing(size)];
}

function stonePlacement(size, point, settled = true) {
  const [x, y] = project(size, point);
  const seed = point.x * 13 + point.y * 29;
  const edge = art.spriteSize * spacing(size) / pitch;
  const jitter = settled ? 2.3 : 0;
  return { x: x + Math.sin(seed) * jitter, y: y + Math.cos(seed * 2) * jitter, edge, seed };
}

export async function createView(canvas, coordinates) {
  const [wood, black, white] = await loadArtwork();
  const sprites = { black, white };
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is required.');
  const base = canvas.ownerDocument.createElement('canvas');
  const background = base.getContext('2d');
  let gridSize, cachedFrame;

  function resize() {
    const ratio = canvas.ownerDocument.defaultView.devicePixelRatio || 1;
    const w = Math.min(width, Math.round(canvas.clientWidth * ratio));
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

  function drawStone(ctx, size, point, color, opacity = 1) {
    const { x, y, edge, seed } = stonePlacement(size, point, opacity === 1);
    const images = sprites[color];
    ctx.globalAlpha = opacity;
    ctx.drawImage(images[seed % images.length], x - edge / 2, y - edge / 2, edge, edge);
    ctx.globalAlpha = 1;
  }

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
      // Smaller boards space out the grid, not the wooden margin around it.
      const limit = middle * step + pitch / 2;
      if (Math.abs(px) >= limit || Math.abs(py) >= limit) return;
      return { x: Math.round(px / step + middle), y: Math.round(py / step + middle) };
    },
    draw(frame, preview, focus, pointerOnly = false) {
      if (!resize()) return;
      const { size, lastMove, marks } = frame;
      if (gridSize !== size || (cachedFrame && cachedFrame !== frame)) {
        background.drawImage(wood, 0, 0, width, height);
        drawGrid(background, size, coordinates);
        gridSize = size;
        cachedFrame = undefined;
      }
      // Reuse the grid canvas for settled stones only when the pointer moves.
      if (pointerOnly && !cachedFrame) {
        drawStones(background, frame);
        cachedFrame = frame;
      }
      ctx.drawImage(base, 0, 0, width, height);
      if (!cachedFrame) drawStones(ctx, frame);
      if (preview && frame.preview && !stoneAt(frame, preview)) drawStone(ctx, size, preview, frame.preview, 0.5);
      if (lastMove && !marks.some(({ at }) => at.x === lastMove.x && at.y === lastMove.y)) {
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

function drawGrid(ctx, size, coordinates) {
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
  if (!coordinates) return;
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < size; i++) {
    const [x, y] = project(size, { x: i, y: i });
    ctx.fillText(columnName(i), x, top - 28);
    ctx.fillText(columnName(i), x, bottom + 28);
    ctx.fillText(size - i, left - 28, y);
    ctx.fillText(size - i, right + 28, y);
  }
}

function drawMark(ctx, frame, { at, kind, text }) {
  const color = stoneAt(frame, at);
  let [x, y] = project(frame.size, at);
  if (color) {
    const stone = stonePlacement(frame.size, at);
    // The sprite is anchored at the grid point, below the center of its raised face.
    x = stone.x;
    y = stone.y - stone.edge * 0.025;
  }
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
      const w = Math.min(radius * 3, ctx.measureText(text).width) + 8;
      ctx.fillStyle = '#dfbb87';
      ctx.fillRect(x - w / 2, y - radius, w, radius * 2);
      ctx.fillStyle = ink;
    }
    ctx.fillText(text, x, y, radius * 3);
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
