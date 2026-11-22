/** @import { Background, Board, Style, View } from '../src/index.mjs' */

const params = new URLSearchParams(location.search);
const backgrounds = ['dark', 'light', 'transparent'];
let groups = 0;

/**
 * Board settings named in the page URL, e.g. `?renderer=webgl&camera=seated&coordinates=off&background=light&fps=off`.
 * Pages pass `style`, `view` and `coordinates` to createBoard and use `background` in their frames.
 * The FPS readout is switched on by addBoardControls, through configure.
 */
export const initial = {
  style: /** @type {Style} */ (params.get('renderer') === 'webgl' ? 'realistic' : 'classic'),
  view: /** @type {View} */ (params.get('camera') === 'seated' ? 'seated' : 'top'),
  coordinates: params.get('coordinates') !== 'off',
  // The examples show the WebGL frame rate unless asked not to.
  stats: params.get('fps') !== 'off',
  background: /** @type {Background|'each'|null} */ (params.get('background')),
};

/**
 * A labelled segmented control: a radio group drawn as one pill (see controls.css).
 * @param {Document} doc
 * @param {string} label
 * @param {[value: string, text: string][]} options
 * @param {string} value
 * @param {(value: string) => void} onChange
 */
export function segmentedField(doc, label, options, value, onChange) {
  const name = `segmented-${++groups}`;
  const field = doc.createElement('div');
  field.className = 'field';
  const caption = doc.createElement('span');
  caption.className = 'field-label';
  caption.id = `${name}-label`;
  caption.textContent = label;
  const group = doc.createElement('div');
  group.className = 'segmented';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', caption.id);
  for (const [optionValue, text] of options) {
    const option = doc.createElement('label');
    const input = doc.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = optionValue;
    input.checked = optionValue === value;
    input.addEventListener('change', () => { if (input.checked) onChange(optionValue); });
    const span = doc.createElement('span');
    span.textContent = text;
    option.append(input, span);
    group.append(option);
  }
  field.append(caption, group);
  return {
    field,
    get value() { return /** @type {HTMLInputElement|null} */ (group.querySelector('input:checked'))?.value ?? value; },
    set value(next) { for (const input of group.querySelectorAll('input')) input.checked = input.value === next; },
    set disabled(off) { for (const input of group.querySelectorAll('input')) input.disabled = off; },
  };
}

/**
 * A switch: a checkbox with role="switch" (see controls.css).
 * @param {Document} doc @param {string} label @param {boolean} checked @param {(checked: boolean) => void} onChange
 */
export function switchControl(doc, label, checked, onChange) {
  const wrap = doc.createElement('label');
  wrap.className = 'switch';
  const input = doc.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  wrap.append(input, label);
  return { element: wrap, input };
}

/**
 * Adds the board settings every example shares: Renderer, View, Background, Coordinates and FPS.
 * Renderer, View, Coordinates and FPS reconfigure the boards in place. Background is part of each
 * frame, so the page redraws through `onBackground` and reads `controls.background`.
 * @param {Element} parent
 * @param {Board[]} boards
 * @param {{ background: Background|'each', each?: boolean, stacked?: boolean, onBackground: () => void }} options
 *   `each` adds an "Each" choice that leaves every board on its own background.
 *   `stacked` lays the controls out in a column, for side panels.
 */
export function addBoardControls(parent, boards, { background, each = false, stacked = false, onBackground }) {
  const doc = parent.ownerDocument;
  const control = doc.createElement('div');
  control.className = `board-controls${stacked ? ' stacked' : ''}`;
  const allowed = each ? ['each', ...backgrounds] : backgrounds;
  const startBackground = initial.background && allowed.includes(initial.background) ? initial.background : background;

  const renderer = segmentedField(doc, 'Renderer', [['classic', 'Classic'], ['realistic', 'WebGL']], boards[0]?.style ?? initial.style, () => configure());
  const camera = segmentedField(doc, 'View', [['top', 'Top'], ['seated', 'Seated']], boards[0]?.view ?? initial.view, () => configure());
  const backdrop = segmentedField(doc, 'Background', [
    ...(each ? /** @type {[string, string][]} */ ([['each', 'Each']]) : []), ['dark', 'Dark'], ['light', 'Light'], ['transparent', 'Transparent'],
  ], startBackground, () => { onBackground(); remember(); });
  const coordinates = switchControl(doc, 'Coordinates', boards[0]?.coordinates ?? initial.coordinates, () => configure());
  const fps = switchControl(doc, 'FPS', initial.stats, () => configure());
  const notice = doc.createElement('p');
  notice.className = 'board-controls-notice';
  notice.setAttribute('role', 'status');
  control.append(renderer.field, camera.field, backdrop.field, coordinates.element, fps.element, notice);
  // View and FPS only apply to the WebGL renderer.
  const syncCamera = () => { camera.disabled = fps.input.disabled = renderer.value !== 'realistic'; };

  function remember() {
    const url = new URL(location.href);
    url.searchParams.set('renderer', renderer.value === 'realistic' ? 'webgl' : 'classic');
    url.searchParams.set('camera', camera.value);
    url.searchParams.set('coordinates', coordinates.input.checked ? 'on' : 'off');
    url.searchParams.set('background', backdrop.value);
    url.searchParams.set('fps', fps.input.checked ? 'on' : 'off');
    history.replaceState(null, '', url);
  }

  async function configure() {
    const wanted = /** @type {Style} */ (renderer.value);
    control.setAttribute('aria-busy', 'true');
    renderer.disabled = camera.disabled = coordinates.input.disabled = fps.input.disabled = true;
    try {
      const used = await Promise.all(boards.map(board => board.configure({
        style: wanted, view: /** @type {View} */ (camera.value), coordinates: coordinates.input.checked, stats: fps.input.checked,
      })));
      renderer.value = used[0]?.style ?? wanted;
      notice.textContent = renderer.value === wanted ? '' : 'WebGL is not available here, so the classic renderer is shown.';
      remember();
    } finally {
      renderer.disabled = coordinates.input.disabled = false;
      control.removeAttribute('aria-busy');
      syncCamera();
    }
  }

  parent.append(control);
  syncCamera();
  // Stats can only be switched on through configure, which applies them without a rebuild.
  if (initial.stats) for (const board of boards) board.configure({ stats: true });
  return {
    element: control,
    /** The chosen background, or 'each' to leave every board on its own. */
    get background() { return /** @type {Background|'each'} */ (backdrop.value); },
  };
}
