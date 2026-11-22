import { vertexShader, traceShader, displayShader } from './realistic-shaders.mjs';
import { aspectRatio as classicAspect, drawMark, palettes } from './classic.mjs';
import { columnName } from '../frame.mjs';
import { watchSize } from './watch-size.mjs';

/** @import { Point, Size, View } from '../index.mjs' */
/** @import { CreateRenderer, Cursor, ResolvedFrame } from './types.d.mts' */
/** @typedef {[number, number, number]} Vec3 */

// Board geometry in centimetres, from a Japanese table board. The board top is y = 0.
const HX = 21.2, HZ = 22.75, TH = 5;
const SPACING_19 = { x: 2.2, z: 2.37 };
const seatedAspect = 4 / 3;
const maxBackingWidth = 2048;
// Path tracing cost grows with pixels, so cap the backing store.
const maxBackingPixels = 2.4e6;
// Decal canvas pixels per centimetre: classic's scale, so drawMark's pixel constants still fit.
const decalScale = 67.16417910447761 / SPACING_19.x;
const decalResolution = 1.5;
const exposure = 1.25;

/** @param {Size} size */
function spacing(size) {
  const k = 18 / (size - 1);
  return { x: SPACING_19.x * k, z: SPACING_19.z * k, scale: k };
}

const sub = (/** @type {Vec3} */ a, /** @type {Vec3} */ b) => /** @type {Vec3} */ ([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);
const dot = (/** @type {Vec3} */ a, /** @type {Vec3} */ b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (/** @type {Vec3} */ a, /** @type {Vec3} */ b) => /** @type {Vec3} */ ([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
const norm = (/** @type {Vec3} */ a) => { const l = Math.hypot(...a); return /** @type {Vec3} */ ([a[0] / l, a[1] / l, a[2] / l]); };

/**
 * @typedef {{ pos: Vec3, r: Vec3, u: Vec3, f: Vec3, tan: number, aspect: number, shift: [number, number], aperture: number, focus: number }} Camera
 */

/** Projects a world point to normalised device coordinates. @param {Camera} cam @param {Vec3} p */
function toNdc(cam, p) {
  const d = sub(p, cam.pos);
  const z = dot(d, cam.f);
  return [dot(d, cam.r) / (z * cam.tan * cam.aspect) + cam.shift[0], dot(d, cam.u) / (z * cam.tan) + cam.shift[1]];
}

/**
 * The top view matches classic's framing: the same aspect ratio, and the 19×19 grid's top and
 * bottom lines at the same heights. The seated view fits the whole board, front edge included.
 * @param {View} view @returns {Camera}
 */
function makeCamera(view) {
  if (view === 'top') {
    const aspect = classicAspect;
    const fov = 14 * Math.PI / 180, tan = Math.tan(fov / 2);
    // Classic's 19×19 outer lines sit at these NDC heights (top 7.6%, bottom 8.9% of the frame).
    const top = 1 - 2 * 0.0761, bottom = -(1 - 2 * 0.0886);
    const half = 9 * SPACING_19.z;
    const dt = 2 * half / (top - bottom);
    return {
      pos: [0, dt / tan, 0], r: [1, 0, 0], u: [0, 0, -1], f: [0, -1, 0], tan, aspect,
      shift: [0, (top + bottom) / 2], aperture: 0, focus: dt / tan,
    };
  }
  const aspect = seatedAspect;
  const fov = 28 * Math.PI / 180, tan = Math.tan(fov / 2);
  const pitch = 50 * Math.PI / 180;
  const target = /** @type {Vec3} */ ([0, 0, 1.5]);
  const back = /** @type {Vec3} */ ([0, Math.sin(pitch), Math.cos(pitch)]);
  const f = /** @type {Vec3} */ ([-back[0], -back[1], -back[2]]);
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  /** @type {Vec3[]} */
  const points = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    points.push([sx * HX, 0, sz * HZ], [sx * (HX + 2), -TH, sz * (HZ + 2)]);
  }
  points.push([-HX, -TH, HZ], [HX, -TH, HZ]);
  /** @param {number} dist */
  const extents = dist => {
    /** @type {Camera} */
    const cam = { pos: [target[0] + back[0] * dist, target[1] + back[1] * dist, target[2] + back[2] * dist], r, u, f, tan, aspect, shift: [0, 0], aperture: 0, focus: dist };
    const ndc = points.map(p => toNdc(cam, p));
    const xs = ndc.map(p => p[0]), ys = ndc.map(p => p[1]);
    return { cam, x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
  };
  let lo = 30, hi = 600;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    const e = extents(m);
    if ((e.x[1] - e.x[0]) / 2 > 0.94 || (e.y[1] - e.y[0]) / 2 > 0.94) lo = m; else hi = m;
  }
  const { cam, x, y } = extents(hi);
  cam.shift = [-(x[0] + x[1]) / 2, -(y[0] + y[1]) / 2];
  cam.aperture = 0.35;
  return cam;
}

/** Small integer hash for stable per-point placement. @param {number} n */
function hash(n) {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** @param {WebGL2RenderingContext} gl @param {number} type @param {string} source */
function compile(gl, type, source) {
  const shader = /** @type {WebGLShader} */ (gl.createShader(type));
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader failed to compile: ${gl.getShaderInfoLog(shader)}`);
  return shader;
}

/** @param {WebGL2RenderingContext} gl @param {string} fragment */
function program(gl, fragment) {
  const p = /** @type {WebGLProgram} */ (gl.createProgram());
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vertexShader));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shader failed to link: ${gl.getProgramInfoLog(p)}`);
  /** @type {Record<string, WebGLUniformLocation>} */
  const u = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(p, i);
    if (!info) continue;
    const name = info.name.replace(/\[0\]$/, '');
    const location = gl.getUniformLocation(p, info.name);
    if (location) u[name] = location;
  }
  return { p, u };
}

/** @param {Point} a @param {Point|undefined} b */
const samePoint = (a, b) => a.x === b?.x && a.y === b?.y;

/** The WebGL renderer: a path-traced board in a warm, softly lit room. @type {CreateRenderer} */
export async function createRealisticRenderer(container, { coordinates, view, stats, onFailure }) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const wrap = doc.createElement('div');
  wrap.style.cssText = `position:relative;width:100%;aspect-ratio:${view === 'top' ? classicAspect : seatedAspect}`;
  const canvas = doc.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  canvas.textContent = 'A browser with WebGL2 support is required.';
  const overlay = doc.createElement('canvas');
  overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
  wrap.append(canvas, overlay);
  // Frame rate and sampling progress, for tuning: a caption under the board, so it never
  // covers the board or its coordinates. Screen readers skip it.
  const hud = stats ? doc.createElement('div') : null;
  if (hud) {
    hud.className = 'goban-stats';
    hud.setAttribute('aria-hidden', 'true');
    hud.style.cssText = 'margin-top:6px;min-height:1.3em;text-align:right;color:#6f7469;' +
      'font:500 11px/1.3 ui-monospace,monospace;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none';
  }

  const context = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!context) throw new Error('WebGL2 is not available.');
  const gl = context;
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 float colour buffers are not available.');
  const overlayCtx = overlay.getContext('2d');
  if (!overlayCtx) throw new Error('Canvas 2D is required.');
  const tracer = program(gl, traceShader);
  const display = program(gl, displayShader);
  const camera = makeCamera(view);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /** @param {number} internal @param {number} format @param {number} w @param {number} h @param {ArrayBufferView|null} [data] @param {number} [filter] @param {number} [type] */
  function texture(internal, format, w, h, data = null, filter = gl.NEAREST, type = /** @type {number} */ (gl.HALF_FLOAT)) {
    const tex = /** @type {WebGLTexture} */ (gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  const stoneData = new Uint8Array(19 * 19 * 4);
  const stoneTex = texture(gl.RGBA8, gl.RGBA, 19, 19, stoneData, gl.NEAREST, gl.UNSIGNED_BYTE);
  const decal = doc.createElement('canvas');
  decal.width = Math.round(2 * HX * decalScale * decalResolution);
  decal.height = Math.round(2 * HZ * decalScale * decalResolution);
  const decalCtx = /** @type {CanvasRenderingContext2D} */ (decal.getContext('2d'));
  const decalTex = texture(gl.RGBA8, gl.RGBA, 1, 1, new Uint8Array(4), gl.LINEAR, gl.UNSIGNED_BYTE);

  /** @type {{ fb: WebGLFramebuffer, accum: WebGLTexture, cover: WebGLTexture }[]} */
  let targets = [];
  let W = 0, H = 0;
  let pass = 0;
  let remaining = 0;
  let target = 0;
  // Share of the image traced per pass, as one in `stride` blocks. It adapts to keep frames
  // under about 33 ms, including when several boards on a page share the GPU.
  let stride = 1;
  let lastTick = 0;
  let interval = 0;
  /** @type {number[]} */
  const frameTimes = [];
  let hudUpdated = 0;
  let resetAll = true;
  /** @type {number[][]} */
  let resets = [];
  /** @type {ResolvedFrame|undefined} */
  let frame;
  /** @type {Cursor} */
  let cursor = {};
  let raf = 0;
  let visible = true;
  let destroyed = false;

  function allocate() {
    for (const t of targets) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.accum); gl.deleteTexture(t.cover); }
    targets = [0, 1].map(() => {
      // 32-bit floats: with half floats, each new sample's share of the running mean drops
      // below the format's precision after a few hundred samples. The mean then drifts with
      // the sample count, and areas restarted at different times end up visibly different.
      const accum = texture(gl.RGBA32F, gl.RGBA, W, H, null, gl.NEAREST, gl.FLOAT);
      const cover = texture(gl.R32F, gl.RED, W, H, null, gl.NEAREST, gl.FLOAT);
      const fb = /** @type {WebGLFramebuffer} */ (gl.createFramebuffer());
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, accum, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, cover, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return { fb, accum, cover };
    });
  }

  /** @returns {boolean} whether the canvas has a size */
  function resize() {
    const ratio = win?.devicePixelRatio || 1;
    let w = Math.min(maxBackingWidth, Math.round(wrap.clientWidth * ratio));
    if (w < 1) return false;
    let h = Math.max(1, Math.round(w / (view === 'top' ? classicAspect : seatedAspect)));
    const k = Math.min(1, Math.sqrt(maxBackingPixels / (w * h)));
    w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    if (w === W && h === H) return true;
    W = canvas.width = overlay.width = w;
    H = canvas.height = overlay.height = h;
    allocate();
    restart();
    drawOverlay();
    return true;
  }

  /** Samples per pixel before the image is considered finished. */
  const budget = () => (wrap.clientWidth < 420 ? 256 : 768);

  function restart() {
    resetAll = true;
    resets = [];
    remaining = target = budget();
    schedule();
  }

  /** Projects a world point to backing-store pixels from the top-left. @param {Vec3} p @returns {[number, number]} */
  function toPixels(p) {
    const [x, y] = toNdc(camera, p);
    return [(x + 1) / 2 * W, (1 - y) / 2 * H];
  }

  /** Starts sampling again around one intersection, wide enough to cover its shadow. @param {Point} point */
  function refreshAround(point) {
    if (!frame || resetAll) return;
    const s = spacing(frame.size), m = (frame.size - 1) / 2;
    const cx = (point.x - m) * s.x, cz = (point.y - m) * s.z;
    const rx = 1.6 * s.x, rz = 1.6 * s.z;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const dx of [-rx, rx]) for (const dz of [-rz, rz]) for (const y of [-0.2, 1.1 * s.scale]) {
      const [px, py] = toPixels([cx + dx, y, cz + dz]);
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    // GL pixel rows count from the bottom.
    resets.push([x0 - 2, H - y1 - 2, x1 + 2, H - y0 + 2]);
    if (resets.length > 16) resetAll = true;
    remaining = target = budget();
    schedule();
  }

  function uploadStones() {
    if (!frame) return;
    const { size, stones } = frame;
    stoneData.fill(0);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const color = stones[y * size + x];
      if (!color) continue;
      // Real stones never sit dead centre. Each point gets its own stable offset and shell grain.
      const o = (y * 19 + x) * 4, seed = x * 13 + y * 29;
      stoneData[o] = color === 'black' ? 128 : 255;
      stoneData[o + 1] = Math.floor(28 + hash(seed) * 200);
      stoneData[o + 2] = Math.floor(28 + hash(seed + 7919) * 200);
      stoneData[o + 3] = Math.floor(hash(seed + 104729) * 256);
    }
    gl.bindTexture(gl.TEXTURE_2D, stoneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 19, 19, 0, gl.RGBA, gl.UNSIGNED_BYTE, stoneData);
  }

  function uploadDecal() {
    if (!frame) return;
    const { size } = frame;
    const s = spacing(size), m = (size - 1) / 2;
    decalCtx.setTransform(decalResolution, 0, 0, decalResolution, 0, 0);
    decalCtx.clearRect(0, 0, decal.width, decal.height);
    /** @type {import('./classic.mjs').MarkLayout} */
    const layout = {
      project: (_, p) => [(HX + (p.x - m) * s.x) * decalScale, (HZ + (p.y - m) * s.z) * decalScale],
      spacing: () => s.x * decalScale,
    };
    if (frame.lastMove) drawMark(decalCtx, frame, { at: frame.lastMove, kind: 'circle' }, layout);
    for (const mark of frame.marks) drawMark(decalCtx, frame, mark, layout);
    gl.bindTexture(gl.TEXTURE_2D, decalTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, decal);
  }

  function drawOverlay() {
    const ctx = /** @type {CanvasRenderingContext2D} */ (overlayCtx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!frame) return;
    const { size } = frame;
    const s = spacing(size), m = (size - 1) / 2;
    const unit = W / (view === 'top' ? 1432 : 1700);
    if (coordinates) {
      const palette = palettes[frame.background];
      ctx.save();
      ctx.fillStyle = palette.ink;
      ctx.shadowColor = palette.textShadow;
      ctx.shadowBlur = 4 * unit;
      ctx.shadowOffsetY = 3 * unit;
      ctx.font = `600 ${32 * unit}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < size; i++) {
        const along = (i - m);
        // Row numbers sit level with the board's surface so they stay in line with the rows in perspective.
        // Seated, the near letters sit on the table below the front edge, and the far ones would be
        // hidden behind the board, so they are left out.
        /** @type {[string, Vec3][]} */
        const labels = [
          [String(size - i), [-(HX + 1.9), 0, along * s.z]], [String(size - i), [HX + 1.9, 0, along * s.z]],
          [columnName(i), view === 'top' ? [along * s.x, 0, HZ + 1.6] : [along * s.x, -TH, HZ + 1.6]],
        ];
        if (view === 'top') labels.push([columnName(i), [along * s.x, 0, -(HZ + 1.3)]]);
        for (const [text, p] of labels) ctx.fillText(text, ...toPixels(p));
      }
      ctx.restore();
    }
    const { focus } = cursor;
    if (focus) {
      const color = frame.stones[focus.y * size + focus.x];
      const y = color ? (color === 'black' ? 0.94 : 0.88) * s.scale : 0.05;
      const cx = (focus.x - m) * s.x, cz = (focus.y - m) * s.z;
      const hx = 0.43 * s.x, hz = 0.43 * s.z;
      ctx.beginPath();
      /** @type {Vec3[]} */
      const corners = [[cx - hx, y, cz - hz], [cx + hx, y, cz - hz], [cx + hx, y, cz + hz], [cx - hx, y, cz + hz]];
      for (const [i, p] of corners.entries()) ctx[i ? 'lineTo' : 'moveTo'](...toPixels(p));
      ctx.closePath();
      ctx.lineJoin = 'miter';
      ctx.lineWidth = 7 * unit;
      ctx.strokeStyle = '#27190f';
      ctx.stroke();
      ctx.lineWidth = 4 * unit;
      ctx.strokeStyle = '#ffe5a6';
      ctx.stroke();
    }
  }

  function schedule() {
    if (!raf && !destroyed && visible && remaining > 0) raf = requestAnimationFrame(tick);
    if (!raf) lastTick = 0;
  }

  function tick() {
    raf = 0;
    if (destroyed || !frame || !resize()) return;
    if (gl.isContextLost()) return;
    const src = targets[pass & 1], dst = targets[(pass + 1) & 1];
    const s = spacing(frame.size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, W, H);
    gl.useProgram(tracer.p);
    const U = tracer.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.accum);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, src.cover);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, stoneTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, decalTex);
    gl.uniform1i(U.uAccum, 0); gl.uniform1i(U.uCoverage, 1); gl.uniform1i(U.uStones, 2); gl.uniform1i(U.uDecal, 3);
    gl.uniform4f(U.uDecalMap, 1 / (2 * HX), 0.5, 1 / (2 * HZ), 0.5);
    gl.uniform2f(U.uRes, W, H);
    gl.uniform1i(U.uFrame, pass);
    gl.uniform3fv(U.uCamPos, camera.pos);
    gl.uniformMatrix3fv(U.uCamRot, false, [...camera.r, ...camera.u, -camera.f[0], -camera.f[1], -camera.f[2]]);
    gl.uniform1f(U.uTanHalf, camera.tan);
    gl.uniform2fv(U.uShift, camera.shift);
    gl.uniform1f(U.uAperture, camera.aperture);
    gl.uniform1f(U.uFocus, camera.focus);
    gl.uniform1i(U.uSize, frame.size);
    gl.uniform2f(U.uSpacing, s.x, s.z);
    gl.uniform1f(U.uScale, s.scale);
    const p = cursor.previewStone;
    gl.uniform3i(U.uPreview, p?.x ?? 0, p?.y ?? 0, p ? (p.color === 'black' ? 1 : 2) : 0);
    gl.uniform1i(U.uBackground, frame.background === 'dark' ? 0 : frame.background === 'light' ? 1 : 2);
    gl.uniform1i(U.uResetAll, resetAll ? 1 : 0);
    gl.uniform1i(U.uResetCount, Math.min(resets.length, 16));
    adapt();
    gl.uniform1i(U.uStride, stride);
    gl.uniform1i(U.uPhase, pass % stride);
    if (resets.length) gl.uniform4fv(U.uReset, resets.slice(0, 16).flat());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    resetAll = false;
    resets = [];
    pass++;
    remaining = Math.max(0, remaining - 1 / stride);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(display.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.accum);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, dst.cover);
    gl.uniform1i(display.u.uAccum, 0); gl.uniform1i(display.u.uCoverage, 1);
    gl.uniform1f(display.u.uExposure, exposure);
    gl.uniform1i(display.u.uTransparent, frame.background.startsWith('transparent') ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    updateHud();
    schedule();
  }

  /** Adjusts how much of the image each pass traces from the measured frame interval. */
  function adapt() {
    const now = performance.now();
    // Only time consecutive frames; a pause, such as an idle board, says nothing about cost.
    const gap = lastTick ? now - lastTick : 0;
    lastTick = now;
    if (!gap || gap > 250) return;
    interval = interval ? interval * 0.8 + gap * 0.2 : gap;
    // Grow the skip in proportion to the overrun, so a heavy page settles within a few frames;
    // shrink it one step at a time, so it doesn't swing back past the target.
    if (interval > 30 && stride < 16) { stride = Math.min(16, Math.max(stride + 1, Math.ceil(stride * interval / 26))); interval = 0; }
    else if (interval < 20 && stride > 1) { stride--; interval = 0; }
  }

  /** Frames per second over the last second, and samples done out of the budget. */
  function updateHud() {
    if (!hud) return;
    const now = performance.now();
    frameTimes.push(now);
    while (frameTimes.length > 1 && now - frameTimes[0] > 1000) frameTimes.shift();
    if (remaining > 0 && now - hudUpdated < 250) return;
    hudUpdated = now;
    const span = now - frameTimes[0];
    const fps = frameTimes.length > 1 && span > 0 ? Math.round((frameTimes.length - 1) * 1000 / span) : 0;
    const share = stride > 1 ? ` · 1/${stride}` : '';
    hud.textContent = remaining > 0 ? `${fps} fps · ${Math.floor(target - remaining)}/${target}${share}` : `idle · ${target} samples`;
    if (remaining === 0) { frameTimes.length = 0; lastTick = 0; }
  }

  const stopWatching = watchSize(wrap, () => { if (resize()) schedule(); });
  const intersection = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting);
    schedule();
  });
  intersection.observe(wrap);
  const onVisibility = () => { visible = !doc.hidden; schedule(); };
  doc.addEventListener('visibilitychange', onVisibility);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    if (!destroyed) onFailure(new Error('The WebGL context was lost.'));
  });
  container.append(wrap);
  if (hud) container.append(hud);

  /** @param {Cursor} next */
  function setCursor(next) {
    const before = cursor.previewStone, after = next.previewStone;
    cursor = next;
    if (before && !(after && samePoint(before, after) && before.color === after.color)) refreshAround(before);
    if (after && !(before && samePoint(after, before) && before.color === after.color)) refreshAround(after);
    drawOverlay();
  }

  return {
    setFrame(next, nextCursor) {
      const prev = frame;
      frame = next;
      const sameLayout = prev && prev.size === next.size && prev.background === next.background;
      const sameMarks = prev && sameLayout && JSON.stringify(prev.marks) === JSON.stringify(next.marks) &&
        (prev.lastMove === next.lastMove || (next.lastMove && samePoint(next.lastMove, prev.lastMove)));
      if (!sameMarks) uploadDecal();
      uploadStones();
      if (prev && sameLayout && sameMarks) {
        for (let i = 0; i < next.stones.length; i++) {
          if (next.stones[i] !== prev.stones[i]) refreshAround({ x: i % next.size, y: Math.floor(i / next.size) });
        }
      } else {
        restart();
      }
      // A transparent board has no table to cast a shadow on, so let the page carry one.
      canvas.style.filter = next.background.startsWith('transparent') ? 'drop-shadow(0 0.6% 1.2% rgb(0 0 0 / 0.35))' : '';
      setCursor(nextCursor);
    },
    setCursor,
    intersectionAt(x, y) {
      if (!frame) return;
      const rect = wrap.getBoundingClientRect();
      const sx = (x / rect.width) * 2 - 1 - camera.shift[0], sy = 1 - (y / rect.height) * 2 - camera.shift[1];
      const dir = norm(/** @type {Vec3} */ ([0, 1, 2].map(i => camera.r[i] * sx * camera.tan * camera.aspect + camera.u[i] * sy * camera.tan + camera.f[i])));
      const s = spacing(frame.size), m = (frame.size - 1) / 2;
      const height = 0.45 * s.scale;
      if (dir[1] >= 0) return;
      const t = (height - camera.pos[1]) / dir[1];
      const px = camera.pos[0] + dir[0] * t, pz = camera.pos[2] + dir[2] * t;
      // Each edge point owns half a space past the edge line, as on the classic board.
      if (Math.abs(px) >= (m + 0.5) * s.x || Math.abs(pz) >= (m + 0.5) * s.z) return;
      return { x: Math.round(px / s.x + m), y: Math.round(pz / s.z + m) };
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      stopWatching();
      intersection.disconnect();
      doc.removeEventListener('visibilitychange', onVisibility);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      wrap.remove();
      hud?.remove();
    },
  };
}
