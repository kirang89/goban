// The examples' own controls. The board only draws itself, navigation and, in review mode, its
// review tools; a page adds whatever else it needs with the game functions, board.show and
// board.configure. This panel does that for the demos: game actions, a new game, the mode, and every
// board setting. It uses only the public API.

import { acceptScore, newGame, pass, resign, resumePlay, setMode } from '../src/index.mjs';

/** @import { Board, BoardSettings, Game, Result } from '../src/index.mjs' */

let ids = 0;

/** @param {string} tag @param {Record<string, string>} [attributes] @param {...(Node|string)} children */
function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) { node.setAttribute(name, value); }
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
    input.addEventListener('change', () => { if (input.checked) { onChange(value); } });
    group.append(element('label', {}, input, element('span', {}, text)));
  }
  const inputs = () => /** @type {HTMLInputElement[]} */ ([...group.querySelectorAll('input')]);
  return {
    field: element('div', { class: 'demo-field' }, caption, group),
    /** @param {string} value */
    set value(value) { for (const input of inputs()) { input.checked = input.value === value; } },
    /** @param {boolean} off */
    set disabled(off) { for (const input of inputs()) { input.disabled = off; } },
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
  for (const [value, text] of options) { control.add(new Option(text, value)); }
  return { field: element('div', { class: 'demo-field' }, element('label', { class: 'demo-label', for: id }, label), control), control };
}

/**
 * Builds the demo panel for a board and keeps it in step with the board.
 * @param {HTMLElement} container @param {Board} board
 * @param {{ game?: boolean }} [options] game: false leaves out the game actions and new game
 */
export async function mountControls(container, board, { game = true } = {}) {
  const panel = element('aside', { class: 'demo-panel', 'aria-label': 'Demo controls' });

  // Game: what board.state says, and the actions the board leaves to the page. Each makes a new
  // value from the one shown and shows it; a refusal is the page's to explain.
  const status = element('p', { class: 'demo-status' });
  const refusal = element('p', { class: 'demo-refusal', role: 'status' });
  /** @param {(game: Game) => Result} change */
  const run = change => {
    const result = change(board.state);
    if (result.ok) { board.show(result.game); }
    else { refusal.textContent = result.error.message; }
  };
  const passButton = button('Pass', () => run(pass));
  const resignButton = button('Resign', () => run(resign));
  const accept = button('Accept score', () => run(acceptScore), true);
  const resume = button('Resume play', () => run(resumePlay));
  const size = select('Size', [['19', '19×19'], ['13', '13×13'], ['9', '9×9']]);
  const rules = select('Rules', [['japanese', 'Japanese'], ['chinese', 'Chinese']]);
  const komiId = `demo-komi-${++ids}`;
  const komi = /** @type {HTMLInputElement} */ (element('input', { id: komiId, type: 'number', step: '0.5', min: '-100', max: '100', value: '6.5' }));
  rules.control.addEventListener('change', () => { komi.value = rules.control.value === 'chinese' ? '7.5' : '6.5'; });
  // A new game keeps the page's mode.
  const start = button('New game', () => {
    try {
      board.show(newGame({
        size: /** @type {9|13|19} */ (Number(size.control.value)),
        rules: /** @type {'japanese'|'chinese'} */ (rules.control.value),
        komi: Number(komi.value),
        mode: board.state.mode,
      }));
    } catch (error) {
      refusal.textContent = error instanceof Error ? error.message : String(error);
    }
  }, true);
  if (game) {
    panel.append(
      element('section', { class: 'demo-section' }, heading('Game'), status, refusal,
        element('div', { class: 'demo-row' }, passButton, resignButton, accept, resume)),
      element('section', { class: 'demo-section' }, heading('New game'),
        element('div', { class: 'demo-grid' }, size.field, rules.field,
          element('div', { class: 'demo-field' }, element('label', { class: 'demo-label', for: komiId }, 'Komi'), komi)),
        start),
    );
  }

  // Board settings, all through configure.
  /** @param {Partial<BoardSettings>} changes */
  // oxlint-disable-next-line no-console -- The example reports a failed configure in the console.
  const set = changes => board.configure(changes).then(show, error => console.error(error));
  // Mode is on the game: the page makes a value in the other mode and shows it.
  const mode = choice('Mode', [['play', 'Play'], ['review', 'Review']], value => {
    run(game => setMode(game, /** @type {'play'|'review'} */ (value)));
    // A game still being played can't go to review: the choice goes back to the game's mode.
    mode.value = board.state.mode;
  });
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
    const { phase, toPlay, prisoners, score } = board.state;
    const turn = toPlay === 'black' ? 'Black to play' : 'White to play';
    status.textContent = `${phase === 'over' ? `Game over (${score?.result})` : phase === 'scoring' ? 'Scoring' : turn} · Prisoners: Black ${prisoners.black}, White ${prisoners.white}`;
    refusal.textContent = '';
    passButton.disabled = resignButton.disabled = phase !== 'playing';
    accept.hidden = phase !== 'scoring';
    resume.hidden = phase === 'playing';
    mode.value = board.state.mode;
  }

  board.onChange(follow);
  follow();
  show(await board.configure({}));
  container.append(panel);
  return panel;
}
