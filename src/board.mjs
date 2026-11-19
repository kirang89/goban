import { createView } from './view.mjs';
import { readFrame, pointName, stoneAt } from './frame.mjs';

const directions = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

export async function createBoard(container, {
  coordinates = false, onIntersection, label = 'Go board',
} = {}) {
  if (container?.nodeType !== 1) throw new TypeError('A board needs an HTML container.');
  if (onIntersection !== undefined && typeof onIntersection !== 'function') {
    throw new TypeError('onIntersection must be a function.');
  }
  const doc = container.ownerDocument;
  const group = doc.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const canvas = doc.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:auto;aspect-ratio:1800/1550;touch-action:manipulation';
  canvas.textContent = 'A browser with Canvas 2D support is required.';
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  group.append(canvas, status);

  const view = await createView(canvas, coordinates);
  const events = new AbortController();
  const listen = (name, fn) => canvas.addEventListener(name, fn, { signal: events.signal });
  let frame, hover, focus;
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
    if (!enabled()) return;
    const point = view.pointAt(event, frame.size);
    if (point) onIntersection(point);
  });
  listen('keydown', event => {
    if (!enabled()) return;
    const direction = directions[event.key];
    if (!direction && event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    hover = undefined;
    const center = Math.floor(frame.size / 2);
    focus ??= { x: center, y: center };
    if (direction) {
      const clamp = n => Math.max(0, Math.min(frame.size - 1, n));
      focus = { x: clamp(focus.x + direction[0]), y: clamp(focus.y + direction[1]) };
    } else {
      onIntersection({ ...focus });
    }
    draw();
  });

  function render(input) {
    if (events.signal.aborted) throw new Error('The board has been destroyed.');
    const next = readFrame(input);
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
  container.append(group);
  render({ size: 19 });
  observer.observe(canvas);
  return {
    render,
    destroy() {
      events.abort();
      observer.disconnect();
      group.remove();
    },
  };
}
