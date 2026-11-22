import { aspectRatio, createView } from './view.mjs';
import { readFrame, pointName, stoneAt } from './frame.mjs';

/** @import { Board, BoardOptions, Frame, Point } from './index.mjs' */

/** @type {Partial<Record<string, [number, number]>>} */
const directions = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

/** @param {HTMLElement} container @param {BoardOptions} [options] @returns {Promise<Board>} */
export async function createBoard(container, {
  coordinates = false, onIntersection, label = 'Go board', background = 'dark',
} = {}) {
  if (container?.nodeType !== 1) throw new TypeError('A board needs an HTML container.');
  if (onIntersection !== undefined && typeof onIntersection !== 'function') {
    throw new TypeError('onIntersection must be a function.');
  }
  const initialFrame = { size: /** @type {const} */ (19), background };
  let frame = readFrame(initialFrame);
  const doc = container.ownerDocument;
  const group = doc.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const canvas = doc.createElement('canvas');
  canvas.style.cssText = `display:block;width:100%;height:auto;aspect-ratio:${aspectRatio};touch-action:manipulation`;
  canvas.textContent = 'A browser with Canvas 2D support is required.';
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  group.append(canvas, status);

  const events = new AbortController();
  const view = await createView(canvas, coordinates, () => {
    if (!events.signal.aborted) draw();
  });
  /**
   * @template {keyof HTMLElementEventMap} EventName
   * @param {EventName} name
   * @param {(event: HTMLElementEventMap[EventName]) => void} fn
   */
  const listen = (name, fn) => canvas.addEventListener(name, fn, { signal: events.signal });
  /** @type {Point|undefined} */
  let hover;
  /** @type {Point|undefined} */
  let focus;
  const enabled = () => Boolean(onIntersection && frame.interactive);

  function draw(pointerOnly = false) {
    view.draw(frame, hover ?? focus, focus, pointerOnly);
    const message = focus ? `${pointName(frame.size, focus)}, ${stoneAt(frame, focus) ?? 'empty'}` : '';
    if (status.textContent !== message) status.textContent = message;
  }

  listen('pointermove', event => {
    if (!enabled() || event.pointerType === 'touch') return;
    const point = view.pointAt(event, frame.size);
    if (point?.x === hover?.x && point?.y === hover?.y && !focus) return;
    hover = point;
    focus = undefined;
    draw(true);
  });
  listen('pointerleave', () => {
    if (!hover) return;
    hover = undefined;
    draw(true);
  });
  listen('blur', () => { focus = undefined; draw(); });
  listen('click', event => {
    if (!onIntersection || !enabled()) return;
    const point = view.pointAt(event, frame.size);
    if (point) onIntersection(point);
  });
  listen('keydown', event => {
    if (!onIntersection || !enabled()) return;
    const direction = directions[event.key];
    if (!direction && event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    hover = undefined;
    const center = Math.floor(frame.size / 2);
    focus ??= { x: center, y: center };
    if (direction) {
      /** @param {number} n */
      const clamp = n => Math.max(0, Math.min(frame.size - 1, n));
      focus = { x: clamp(focus.x + direction[0]), y: clamp(focus.y + direction[1]) };
    } else {
      onIntersection({ ...focus });
    }
    draw();
  });

  /** @param {Frame} input */
  function render(input) {
    if (events.signal.aborted) throw new Error('The board has been destroyed.');
    const next = readFrame({ ...input, background: input.background ?? background });
    if (next.size !== frame?.size || !next.interactive) hover = focus = undefined;
    frame = next;
    const interactive = enabled();
    if (interactive) {
      canvas.setAttribute('aria-description', 'Use the arrow keys to move, then Enter or Space to select.');
      canvas.tabIndex = 0;
    } else {
      frame.preview = undefined;
      canvas.removeAttribute('aria-description');
      canvas.removeAttribute('tabindex');
    }
    canvas.setAttribute('role', interactive ? 'application' : 'img');
    canvas.setAttribute('aria-label', `${frame.size} by ${frame.size} Go grid`);
    canvas.style.cursor = interactive ? 'crosshair' : '';
    draw();
  }

  const observer = new ResizeObserver(() => draw());
  // The observer sees CSS size changes only. Moving the window to a display with another
  // pixel density changes devicePixelRatio without a resize, so watch the resolution too.
  const win = doc.defaultView;
  const watchDensity = () => {
    if (!win?.matchMedia || events.signal.aborted) return;
    win.matchMedia(`(resolution: ${win.devicePixelRatio}dppx)`).addEventListener('change', () => {
      draw();
      watchDensity();
    }, { once: true, signal: events.signal });
  };
  container.append(group);
  render(initialFrame);
  observer.observe(canvas);
  watchDensity();
  return {
    render,
    destroy() {
      events.abort();
      observer.disconnect();
      group.remove();
    },
  };
}
