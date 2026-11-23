// The examples' own controls. The board only draws itself, navigation and, in review mode, its
// review tools; a page adds whatever else it needs through board.act and board.configure. This
// panel does that for the demos: game actions, a new game, and every board setting.

/** @import { Board, BoardSettings } from '../src/index.mjs' */

let ids = 0;

/** @param {string} tag @param {Record<string, string>} [attributes] @param {...(Node|string)} children */
function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/** @param {string} text @param {() => void} onClick @param {boolean} [primary] */
function button(text, onClick, primary = false) {
  const node = /** @type {HTMLButtonElement} */ (element('button', { type: 'button', class: primary ? 'demo-btn demo-primary' : 'demo-btn' }, text));
  node.addEventListener('click', onClick);
  return node;
}

/** @param {string} text */
const heading = text => element('h2', { class: 'demo-heading' }, text);

/**
 * A row of radio buttons drawn as one control.
 * @param {string} label @param {[value: string, text: string][]} options @param {(value: string) => void} onChange
 */
function choice(label, options, onChange) {
  const name = `demo-choice-${++ids}`;
  const caption = element('span', { class: 'demo-label', id: `${name}-label` }, label);
  const group = element('div', { class: 'demo-choice', role: 'radiogroup', 'aria-labelledby': caption.id });
  for (const [value, text] of options) {
    const input = /** @type {HTMLInputElement} */ (element('input', { type: 'radio', name, value }));
    input.addEventListener('change', () => { if (input.checked) onChange(value); });
    group.append(element('label', {}, input, element('span', {}, text)));
  }
  const inputs = () => /** @type {HTMLInputElement[]} */ ([...group.querySelectorAll('input')]);
  return {
    field: element('div', { class: 'demo-field' }, caption, group),
    /** @param {string} value */
    set value(value) { for (const input of inputs()) input.checked = input.value === value; },
    /** @param {boolean} off */
    set disabled(off) { for (const input of inputs()) input.disabled = off; },
  };
}

/** @param {string} label @param {(on: boolean) => void} onChange */
function toggle(label, onChange) {
  const input = /** @type {HTMLInputElement} */ (element('input', { type: 'checkbox', role: 'switch' }));
  input.addEventListener('change', () => onChange(input.checked));
  return { element: element('label', { class: 'demo-switch' }, label, input), input };
}

/** @param {string} label @param {[value: string, text: string][]} options */
function select(label, options) {
  const id = `demo-select-${++ids}`;
  const control = /** @type {HTMLSelectElement} */ (element('select', { id }));
  for (const [value, text] of options) control.add(new Option(text, value));
  return { field: element('div', { class: 'demo-field' }, element('label', { class: 'demo-label', for: id }, label), control), control };
}

/**
 * Builds the demo panel for a board and keeps it in step with the board.
 * @param {HTMLElement} container @param {Board} board
 * @param {{ game?: boolean }} [options] game: false leaves out the game actions and new game
 */
export async function mountControls(container, board, { game = true } = {}) {
  const panel = element('aside', { class: 'demo-panel', 'aria-label': 'Demo controls' });

  // Game: what getState says, and the actions the board leaves to the page.
  const status = element('p', { class: 'demo-status' });
  const pass = button('Pass', () => board.act({ type: 'pass' }));
  const resign = button('Resign', () => board.act({ type: 'resign' }));
  const accept = button('Accept score', () => board.act({ type: 'acceptScore' }), true);
  const resume = button('Resume play', () => board.act({ type: 'resumePlay' }));
  const size = select('Size', [['19', '19×19'], ['13', '13×13'], ['9', '9×9']]);
  const rules = select('Rules', [['japanese', 'Japanese'], ['chinese', 'Chinese']]);
  const komiId = `demo-komi-${++ids}`;
  const komi = /** @type {HTMLInputElement} */ (element('input', { id: komiId, type: 'number', step: '0.5', min: '-100', max: '100', value: '6.5' }));
  rules.control.addEventListener('change', () => { komi.value = rules.control.value === 'chinese' ? '7.5' : '6.5'; });
  const newGame = button('New game', () => board.act({
    type: 'newGame',
    size: /** @type {9|13|19} */ (Number(size.control.value)),
    rules: /** @type {'japanese'|'chinese'} */ (rules.control.value),
    komi: Number(komi.value),
  }), true);
  if (game) {
    panel.append(
      element('section', { class: 'demo-section' }, heading('Game'), status,
        element('div', { class: 'demo-row' }, pass, resign, accept, resume)),
      element('section', { class: 'demo-section' }, heading('New game'),
        element('div', { class: 'demo-grid' }, size.field, rules.field,
          element('div', { class: 'demo-field' }, element('label', { class: 'demo-label', for: komiId }, 'Komi'), komi)),
        newGame),
    );
  }

  // Board settings, all through configure.
  /** @param {Partial<BoardSettings>} changes */
  const set = changes => board.configure(changes).then(show, error => console.error(error));
  const mode = choice('Mode', [['play', 'Play'], ['review', 'Review']], value => set({ mode: /** @type {'play'|'review'} */ (value) }));
  const style = choice('Renderer', [['classic', 'Classic'], ['realistic', 'WebGL']], value => set({ style: /** @type {'classic'|'realistic'} */ (value) }));
  const view = choice('View', [['top', 'Top'], ['seated', 'Seated']], value => set({ view: /** @type {'top'|'seated'} */ (value) }));
  const background = choice('Background', [['dark', 'Dark'], ['light', 'Light'], ['transparent', 'Transparent']],
    value => set({ background: /** @type {'dark'|'light'|'transparent'} */ (value) }));
  const coordinates = toggle('Coordinates', on => set({ coordinates: on }));
  const navigation = toggle('Navigation', on => set({ navigation: on }));
  const stats = toggle('FPS', on => set({ stats: on }));
  const sound = toggle('Stone sound', on => set({ sound: on }));
  panel.append(element('section', { class: 'demo-section' }, heading('Board'), mode.field, style.field, view.field, background.field,
    element('div', { class: 'demo-switches' }, coordinates.element, navigation.element, stats.element, sound.element)));

  /** @param {BoardSettings} settings */
  function show(settings) {
    mode.value = settings.mode;
    style.value = settings.style;
    view.value = settings.view;
    background.value = settings.background;
    coordinates.input.checked = settings.coordinates;
    navigation.input.checked = settings.navigation;
    stats.input.checked = settings.stats;
    sound.input.checked = settings.sound;
    // View and FPS only apply to the WebGL renderer.
    view.disabled = stats.input.disabled = settings.style !== 'realistic';
  }

  function follow() {
    const { phase, next, captures, score } = board.getState();
    const turn = next === 'black' ? 'Black to play' : 'White to play';
    status.textContent = `${phase === 'ended' ? `Game over (${score?.result})` : phase === 'scoring' ? 'Scoring' : turn} · Captures: Black ${captures.black}, White ${captures.white}`;
    pass.disabled = resign.disabled = phase !== 'play';
    accept.hidden = phase !== 'scoring';
    resume.hidden = phase === 'play';
  }

  board.onChange(follow);
  follow();
  show(await board.configure({}));
  container.append(panel);
  return panel;
}
