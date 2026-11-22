/** @import { Board, Style, View } from '../src/index.mjs' */

const params = new URLSearchParams(location.search);

/** The renderer and camera named in the page URL, e.g. `?renderer=webgl&camera=seated`. */
export const initial = {
  style: /** @type {Style} */ (params.get('renderer') === 'webgl' ? 'realistic' : 'classic'),
  view: /** @type {View} */ (params.get('camera') === 'seated' ? 'seated' : 'top'),
};

/**
 * Adds Renderer and View selects that switch every board on the page in place.
 * The choice is kept in the URL so a reload shows the same renderer.
 * @param {Element} parent
 * @param {Board[]} boards
 */
export function addRendererControl(parent, boards) {
  const doc = parent.ownerDocument;
  const control = doc.createElement('span');
  control.className = 'renderer-control';
  control.innerHTML = `
    <label>Renderer <select data-renderer><option value="classic">Classic</option><option value="realistic">WebGL</option></select></label>
    <label>View <select data-camera><option value="top">Top</option><option value="seated">Seated</option></select></label>
    <span class="renderer-notice" role="status"></span>`;
  const renderer = /** @type {HTMLSelectElement} */ (control.querySelector('[data-renderer]'));
  const camera = /** @type {HTMLSelectElement} */ (control.querySelector('[data-camera]'));
  const notice = /** @type {HTMLElement} */ (control.querySelector('.renderer-notice'));
  renderer.value = boards[0]?.style ?? initial.style;
  camera.value = boards[0]?.view ?? initial.view;
  const sync = () => { camera.disabled = renderer.value !== 'realistic'; };

  async function apply() {
    const wanted = /** @type {Style} */ (renderer.value);
    const view = /** @type {View} */ (camera.value);
    renderer.disabled = camera.disabled = true;
    try {
      const used = await Promise.all(boards.map(board => board.setStyle(wanted, { view })));
      renderer.value = used[0] ?? wanted;
      notice.textContent = used[0] === wanted ? '' : 'WebGL is not available here, so the classic renderer is shown.';
      const url = new URL(location.href);
      url.searchParams.set('renderer', renderer.value === 'realistic' ? 'webgl' : 'classic');
      url.searchParams.set('camera', view);
      history.replaceState(null, '', url);
    } finally {
      renderer.disabled = false;
      sync();
    }
  }

  renderer.addEventListener('change', apply);
  camera.addEventListener('change', apply);
  parent.append(control);
  sync();
  return control;
}
