import { createClassicRenderer } from './renderers/classic.mjs';
import { readFrame, pointName, stoneAt } from './frame.mjs';
import { pageIsDark } from './page-tone.mjs';

/** @import { Board, BoardOptions, BoardSettings, Frame, Point, Style, View } from './index.mjs' */
/** @import { Cursor, Renderer, ResolvedFrame } from './renderers/types.d.mts' */
/** @typedef {import('./frame.mjs').RenderFrame} RenderFrame */

/** @type {Partial<Record<string, [number, number]>>} */
const directions = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

/** @param {HTMLElement} container @param {BoardOptions} [options] @returns {Promise<Board>} */
export async function createBoard(container, {
  coordinates = false, onIntersection, label = 'Go board', background = 'dark', style = 'classic', view = 'top',
} = {}) {
  if (container?.nodeType !== 1) throw new TypeError('A board needs an HTML container.');
  if (onIntersection !== undefined && typeof onIntersection !== 'function') {
    throw new TypeError('onIntersection must be a function.');
  }
  coordinates = Boolean(coordinates);
  // Stats are only switched on through configure.
  const stats = false;
  checkSettings({ style, view, coordinates, stats });
  const initialFrame = { size: /** @type {const} */ (19), background };
  let frame = readFrame(initialFrame);
  const doc = container.ownerDocument;
  const group = doc.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  // The surface takes focus and input, and outlives any renderer drawn inside it.
  const surface = doc.createElement('div');
  surface.style.cssText = 'display:block;touch-action:manipulation';
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  group.append(surface, status);

  const events = new AbortController();

  /**
   * Starts a renderer in the surface. The realistic style falls back to classic when WebGL2 can't start.
   * @param {BoardSettings} wanted
   * @returns {Promise<{ renderer: Renderer, style: Style, token: object }>}
   */
  async function mount({ style: wantedStyle, view: wantedView, coordinates: wantedCoordinates, stats: wantedStats }) {
    const token = {};
    /** @param {Error} error */
    const onFailure = error => {
      if (current.token !== token || events.signal.aborted) return;
      console.warn('Goban lost the realistic style; switching to classic.', error);
      configure({ style: 'classic' }).catch(failure => console.error('Goban could not switch to classic:', failure));
    };
    const options = { coordinates: wantedCoordinates, view: wantedView, stats: wantedStats, onFailure };
    if (wantedStyle === 'realistic') {
      try {
        const { createRealisticRenderer } = await import('./renderers/realistic.mjs');
        return { renderer: await createRealisticRenderer(surface, options), style: 'realistic', token };
      } catch (error) {
        console.warn('Goban could not start the realistic style; using classic.', error);
      }
    }
    return { renderer: await createClassicRenderer(surface, options), style: 'classic', token };
  }

  /** @type {{ renderer: Renderer, style: Style, view: View, coordinates: boolean, stats: boolean, token: object }} */
  const current = { ...(await mount({ style, view, coordinates, stats })), view, coordinates, stats };
  let switching = Promise.resolve();
  /** @returns {BoardSettings} */
  const settings = () => ({ style: current.style, view: current.view, coordinates: current.coordinates, stats: current.stats });

  /**
   * Changes any of style, view, coordinates and stats in place. Calls run in order.
   * @param {Partial<BoardSettings>} changes @returns {Promise<BoardSettings>}
   */
  function configure(changes = {}) {
    const result = switching.then(async () => {
      if (events.signal.aborted) throw new Error('The board has been destroyed.');
      const wanted = { ...settings(), ...changes };
      checkSettings(wanted);
      if (wanted.style === current.style && wanted.view === current.view && wanted.coordinates === current.coordinates) {
        // Stats alone only show or hide a caption, so the renderer and its image stay.
        if (wanted.stats !== current.stats) {
          current.stats = wanted.stats;
          current.renderer.showStats(wanted.stats);
        }
        return settings();
      }
      const next = await mount(wanted);
      if (events.signal.aborted) {
        next.renderer.destroy();
        throw new Error('The board has been destroyed.');
      }
      current.renderer.destroy();
      Object.assign(current, next, { view: wanted.view, coordinates: wanted.coordinates, stats: wanted.stats });
      current.renderer.setFrame(resolve(frame), cursor());
      return settings();
    });
    switching = result.then(() => {}, () => {});
    return result;
  }
  /**
   * @template {keyof HTMLElementEventMap} EventName
   * @param {EventName} name
   * @param {(event: HTMLElementEventMap[EventName]) => void} fn
   */
  const listen = (name, fn) => surface.addEventListener(name, fn, { signal: events.signal });
  /** @type {Point|undefined} */
  let hover;
  /** @type {Point|undefined} */
  let focus;
  const enabled = () => Boolean(onIntersection && frame.interactive);

  /** @returns {Cursor} */
  function cursor() {
    const point = hover ?? focus;
    const color = enabled() ? frame.preview : undefined;
    return {
      previewStone: point && color && !stoneAt(frame, point) ? { ...point, color } : undefined,
      focus,
    };
  }

  /** @param {RenderFrame} frame @returns {ResolvedFrame} */
  function resolve({ size, grid, marks, lastMove, background }) {
    const covered = lastMove && marks.some(mark => mark.at.x === lastMove.x && mark.at.y === lastMove.y);
    return {
      size,
      stones: grid,
      marks,
      lastMove: covered ? undefined : lastMove,
      background: background === 'transparent'
        ? (pageIsDark(surface) ? 'transparent-on-dark' : 'transparent-on-light')
        : background,
    };
  }

  function announce() {
    const message = focus ? `${pointName(frame.size, focus)}, ${stoneAt(frame, focus) ?? 'empty'}` : '';
    if (status.textContent !== message) status.textContent = message;
  }

  function moveCursor() {
    current.renderer.setCursor(cursor());
    announce();
  }

  /** @param {{clientX: number, clientY: number}} event */
  function intersectionAt({ clientX, clientY }) {
    const rect = surface.getBoundingClientRect();
    return current.renderer.intersectionAt(clientX - rect.left, clientY - rect.top);
  }

  listen('pointermove', event => {
    if (!enabled() || event.pointerType === 'touch') return;
    const point = intersectionAt(event);
    if (point?.x === hover?.x && point?.y === hover?.y && !focus) return;
    hover = point;
    focus = undefined;
    moveCursor();
  });
  listen('pointerleave', () => {
    if (!hover) return;
    hover = undefined;
    moveCursor();
  });
  listen('blur', () => { focus = undefined; moveCursor(); });
  listen('click', event => {
    if (!onIntersection || !enabled()) return;
    const point = intersectionAt(event);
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
    moveCursor();
  });

  /** @param {Frame} input */
  function render(input) {
    if (events.signal.aborted) throw new Error('The board has been destroyed.');
    const next = readFrame({ ...input, background: input.background ?? background });
    if (next.size !== frame?.size || !next.interactive) hover = focus = undefined;
    frame = next;
    const interactive = enabled();
    if (interactive) {
      surface.setAttribute('aria-description', 'Use the arrow keys to move, then Enter or Space to select.');
      surface.tabIndex = 0;
    } else {
      surface.removeAttribute('aria-description');
      surface.removeAttribute('tabindex');
    }
    surface.setAttribute('role', interactive ? 'application' : 'img');
    surface.setAttribute('aria-label', `${frame.size} by ${frame.size} Go grid`);
    surface.style.cursor = interactive ? 'crosshair' : '';
    current.renderer.setFrame(resolve(frame), cursor());
    announce();
  }

  // Attach before the first frame so a transparent board can sample the page behind it.
  container.append(group);
  render(initialFrame);
  return {
    render,
    configure,
    get style() { return current.style; },
    get view() { return current.view; },
    get coordinates() { return current.coordinates; },
    destroy() {
      events.abort();
      current.renderer.destroy();
      group.remove();
    },
  };
}

/** @param {{ style?: unknown, view?: unknown, coordinates?: unknown, stats?: unknown }} settings */
function checkSettings({ style, view, coordinates, stats }) {
  if (style !== 'classic' && style !== 'realistic') throw new TypeError('Style must be classic or realistic.');
  if (view !== 'top' && view !== 'seated') throw new TypeError('View must be top or seated.');
  if (typeof coordinates !== 'boolean') throw new TypeError('Coordinates must be true or false.');
  if (typeof stats !== 'boolean') throw new TypeError('Stats must be true or false.');
}
