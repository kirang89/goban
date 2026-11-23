import { createClassicRenderer } from './renderers/classic.mjs';
import { columnName, pointName } from './frame.mjs';
import { pageIsDark } from './page-tone.mjs';
import { createSession, nextLabel } from './session.mjs';
import { territoryStrength } from './scoring.mjs';
import { installStyles } from './ui/styles.mjs';
import { button, fieldLabel, icon, segmented, select, toggle } from './ui/controls.mjs';
import { markMoveTree, renderMoveTree } from './ui/move-tree.mjs';

/** @import { Action, ActionResult, Background, Board, BoardOptions, BoardSettings, BoardState, ChangeEvent, Mark, Point, Size, Style, View } from './index.mjs' */
/** @import { Cursor, Renderer, ResolvedFrame } from './renderers/types.d.mts' */
/** @import { GameNode } from './game.mjs' */

/** @type {Partial<Record<string, [number, number]>>} */
const directions = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

/** @typedef {[tag: string, attributes: Record<string, string|number>][]} Shapes */
/**
 * The mark tools, each drawn as an icon of the mark it places, except the label tool's letter.
 * @type {[tool: string, symbol: Shapes|string, name: string][]}
 */
const TOOLS = [
  ['play', [['circle', { cx: 12, cy: 12, r: 7, fill: 'currentColor' }]], 'Play stones'],
  ['circle', [['circle', { cx: 12, cy: 12, r: 7 }]], 'Circle'],
  ['triangle', [['path', { d: 'M12 4.5 19.5 18h-15Z' }]], 'Triangle'],
  ['square', [['rect', { x: 5.5, y: 5.5, width: 13, height: 13, rx: 1 }]], 'Square'],
  ['cross', [['path', { d: 'M6.5 6.5l11 11M17.5 6.5l-11 11' }]], 'Cross'],
  ['selection', [['circle', { cx: 12, cy: 12, r: 3.5, fill: 'currentColor' }]], 'Dot'],
  ['label', 'A', 'Label'],
];
/** @type {Record<'previous'|'next', Shapes>} */
const ARROWS = {
  previous: [['path', { d: 'm12 19-7-7 7-7' }], ['path', { d: 'M19 12H5' }]],
  next: [['path', { d: 'M5 12h14' }], ['path', { d: 'm12 5 7 7-7 7' }]],
};

/** A result in words: "B+3.5" reads "Black wins by 3.5". @param {string} result */
function describe(result) {
  if (result === '0') return 'Draw';
  if (/^(draw|jigo)$/i.test(result)) return 'Draw';
  if (/^void$/i.test(result)) return 'No result';
  if (result === '?') return 'Result unknown';
  const match = /^([BW])\+(.*)$/.exec(result);
  if (!match) return result;
  const who = match[1] === 'B' ? 'Black' : 'White';
  // SGF results: B+R or B+Resign, B+T or B+Time, B+F or B+Forfeit, B+3.5, or just B+.
  const how = match[2];
  if (/^r(esign)?$/i.test(how)) return `${who} wins by resignation`;
  if (/^t(ime)?$/i.test(how)) return `${who} wins on time`;
  if (/^f(orfeit)?$/i.test(how)) return `${who} wins by forfeit`;
  return how ? `${who} wins by ${how}` : `${who} wins`;
}

/** What a rejected action means, for the board's message line. */
const MESSAGES = /** @type {Record<string, string>} */ ({
  occupied: 'That point already has a stone.',
  suicide: 'That move would capture its own stones.',
  ko: 'Ko: that recapture has to wait a move.',
  'out-of-bounds': 'That point is off the board.',
  'invalid-sgf': 'That file isn’t a valid SGF record.',
  'unreplayable-sgf': 'That SGF record can’t be played through on this board.',
  'game-over': 'The game is over. Resume play to continue it.',
  scoring: 'Finish scoring first, or resume play.',
  'invalid-komi': 'Komi needs to be a multiple of 0.5.',
});

/** @param {HTMLElement} container @param {BoardOptions} [options] @returns {Promise<Board>} */
export async function createBoard(container, {
  size = 19, label = 'Go board', style = 'classic', view = 'top', coordinates = true, background = 'dark',
} = {}) {
  if (container?.nodeType !== 1) throw new TypeError('A board needs an HTML container.');
  if (![9, 13, 19].includes(size)) throw new RangeError('Board size must be 9, 13, or 19.');
  coordinates = Boolean(coordinates);
  // Stats are only switched on through configure or the board's FPS switch.
  const stats = false;
  checkSettings({ style, view, coordinates, background, stats });
  const doc = container.ownerDocument;
  installStyles(doc);
  const session = createSession(/** @type {Size} */ (size));
  const events = new AbortController();
  /** @type {Set<(event: ChangeEvent) => void>} */
  const listeners = new Set();

  // Layout: the board with move navigation under it, and the controls beside it, or under it
  // when the container is narrow.
  const root = doc.createElement('div');
  root.className = 'goban';
  const layout = doc.createElement('div');
  layout.className = 'goban-layout';
  const main = doc.createElement('div');
  main.className = 'goban-main';
  const group = doc.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  // The surface takes focus and input, and outlives any renderer drawn inside it.
  const surface = doc.createElement('div');
  surface.style.cssText = 'display:block;touch-action:manipulation;cursor:crosshair';
  surface.setAttribute('role', 'application');
  surface.setAttribute('aria-description', 'Use the arrow keys to move, then Enter or Space to select.');
  surface.tabIndex = 0;
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  status.className = 'goban-visually-hidden';
  group.append(surface, status);

  const steps = doc.createElement('div');
  steps.className = 'goban-steps';
  const previous = button(doc, icon(doc, ARROWS.previous), { icon: true, label: 'Previous move', onClick: () => perform({ type: 'previous' }, 'user') });
  const position = doc.createElement('output');
  const next = button(doc, icon(doc, ARROWS.next), { icon: true, label: 'Next move', onClick: () => perform({ type: 'next' }, 'user') });
  steps.append(previous, position, next);
  main.append(group, steps);

  const side = doc.createElement('aside');
  side.className = 'goban-side';
  side.setAttribute('aria-label', `${label} controls`);
  /** @param {...Node} children */
  const section = (...children) => {
    const element = doc.createElement('section');
    element.className = 'goban-section';
    element.append(...children);
    side.append(element);
    return element;
  };

  // Game: whose turn or the result, captures, and the moves that aren't on the board.
  const turn = doc.createElement('p');
  turn.className = 'goban-status';
  const captures = doc.createElement('span');
  captures.className = 'goban-captures';
  const message = doc.createElement('p');
  message.className = 'goban-message';
  message.setAttribute('role', 'status');
  const pass = button(doc, 'Pass', { onClick: () => perform({ type: 'pass' }, 'user') });
  const resign = button(doc, 'Resign', { onClick: () => perform({ type: 'resign' }, 'user') });
  // Undo and redo reverse edits to the record (moves, marks, comments, scoring), not moving around it.
  const undo = button(doc, 'Undo', { onClick: () => perform({ type: 'undo' }, 'user') });
  const redo = button(doc, 'Redo', { onClick: () => perform({ type: 'redo' }, 'user') });
  undo.setAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
  redo.setAttribute('aria-keyshortcuts', 'Control+Shift+Z Meta+Shift+Z Control+Y');
  const history = doc.createElement('div');
  history.className = 'button-group goban-history';
  history.append(undo, redo);
  const actionRow = doc.createElement('div');
  actionRow.className = 'goban-row';
  actionRow.append(pass, resign, history);

  // Scoring, after two passes: mark dead stones, then accept the count or play on.
  const scorePanel = doc.createElement('div');
  scorePanel.className = 'alert goban-score';
  const scoreLine = doc.createElement('p');
  scoreLine.className = 'goban-score-line';
  const scoreHint = doc.createElement('p');
  scoreHint.className = 'goban-hint';
  scoreHint.textContent = 'Click a group to mark it dead, or an empty area to count it for neither side.';
  const accept = button(doc, 'Accept score', { variant: 'primary', onClick: () => perform({ type: 'acceptScore' }, 'user') });
  const resume = button(doc, 'Resume play', { onClick: () => perform({ type: 'resumePlay' }, 'user') });
  const scoreRow = doc.createElement('div');
  scoreRow.className = 'goban-row';
  scoreRow.append(accept, resume);
  scorePanel.append(scoreLine, scoreHint, scoreRow);
  section(turn, captures, actionRow, scorePanel, message);

  // New game: size, rules, and komi, which follows the rules unless changed.
  const newSize = select(doc, 'New game size', [['19', '19×19'], ['13', '13×13'], ['9', '9×9']], String(size), () => {});
  const newRules = select(doc, 'Rules', [['japanese', 'Japanese'], ['chinese', 'Chinese']], 'japanese', value => {
    newKomi.value = value === 'chinese' ? '7.5' : '6.5';
  });
  const newKomi = doc.createElement('input');
  newKomi.type = 'number';
  newKomi.step = '0.5';
  newKomi.min = '-100';
  newKomi.max = '100';
  newKomi.value = '6.5';
  newKomi.className = 'input';
  // Size, rules and komi side by side, each with a visible label, and the button under them.
  const fieldId = `goban-new-${Math.random().toString(36).slice(2)}`;
  /** @param {string} text @param {HTMLSelectElement|HTMLInputElement} control @param {string} id */
  const newGameField = (text, control, id) => {
    const field = doc.createElement('div');
    field.className = 'goban-field';
    const caption = doc.createElement('label');
    caption.className = 'label goban-caption';
    caption.htmlFor = control.id = `${fieldId}-${id}`;
    caption.textContent = text;
    field.append(caption, control);
    return field;
  };
  const optionsRow = doc.createElement('div');
  optionsRow.className = 'goban-new-game';
  optionsRow.append(newGameField('Size', newSize, 'size'), newGameField('Rules', newRules, 'rules'), newGameField('Komi', newKomi, 'komi'));
  const newGameRow = doc.createElement('div');
  newGameRow.className = 'goban-row';
  newGameRow.append(
    button(doc, 'New game', {
      variant: 'primary',
      onClick: () => perform({
        type: 'newGame',
        size: /** @type {Size} */ (Number(newSize.value)),
        rules: /** @type {'japanese'|'chinese'} */ (newRules.value),
        komi: Number(newKomi.value),
      }, 'user'),
    }),
  );
  section(fieldLabel(doc, 'New game'), optionsRow, newGameRow);

  // Tools: play stones, or place and remove marks and labels.
  let tool = 'play';
  const tools = segmented(doc, 'Tool', TOOLS.map(([value, symbol, name]) => [value, typeof symbol === 'string' ? symbol : icon(doc, symbol), name]), tool, value => {
    tool = value;
    moveCursor();
  });
  section(tools.field);

  // Moves: the game tree. Select any move to go there; play from it to start a variation.
  const tree = doc.createElement('div');
  tree.className = 'goban-tree';
  tree.setAttribute('role', 'region');
  tree.setAttribute('aria-label', 'Move tree');
  tree.tabIndex = 0;
  section(fieldLabel(doc, 'Moves'), tree);

  // Comment on the current move, saved when the field loses focus.
  const commentId = `goban-comment-${Math.random().toString(36).slice(2)}`;
  const commentLabel = doc.createElement('label');
  commentLabel.className = 'label';
  commentLabel.htmlFor = commentId;
  commentLabel.textContent = 'Comment';
  const comment = doc.createElement('textarea');
  comment.className = 'textarea goban-comment';
  comment.id = commentId;
  comment.rows = 3;
  comment.addEventListener('change', () => perform({ type: 'comment', text: comment.value }, 'user'), { signal: events.signal });
  section(commentLabel, comment);

  // Files: open and save SGF. Untouched files save byte for byte.
  let fileName = 'game.sgf';
  const fileInput = doc.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.sgf,application/x-go-sgf,text/plain';
  fileInput.className = 'goban-visually-hidden';
  fileInput.tabIndex = -1;
  fileInput.setAttribute('aria-hidden', 'true');
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const result = perform({ type: 'loadSgf', text: new Uint8Array(await file.arrayBuffer()) }, 'user');
    if (result.ok) fileName = file.name;
  }, { signal: events.signal });
  const fileRow = doc.createElement('div');
  fileRow.className = 'goban-row';
  fileRow.append(
    button(doc, 'Open SGF', { onClick: () => fileInput.click() }),
    button(doc, 'Save SGF', { onClick: save }),
    fileInput,
  );
  section(fieldLabel(doc, 'File'), fileRow);

  // Board settings.
  const rendererControl = segmented(doc, 'Renderer', [['classic', 'Classic'], ['realistic', 'WebGL']], style, value => configure({ style: /** @type {Style} */ (value) }));
  const viewControl = segmented(doc, 'View', [['top', 'Top'], ['seated', 'Seated']], view, value => configure({ view: /** @type {View} */ (value) }));
  const backgroundControl = segmented(doc, 'Background', [['dark', 'Dark'], ['light', 'Light'], ['transparent', 'Transparent']], background,
    value => configure({ background: /** @type {Background} */ (value) }));
  const coordinatesControl = toggle(doc, 'Coordinates', coordinates, on => configure({ coordinates: on }));
  const fpsControl = toggle(doc, 'FPS', stats, on => configure({ stats: on }));
  // Stone sound is a setting for the person at the board only: it is off until they turn it on,
  // and the clip loads only then. Take 1 of GoStoneSounds by billhails2 (CC0, freesound.org/s/588317).
  /** @type {HTMLAudioElement|null} */
  let placement = null;
  const soundControl = toggle(doc, 'Stone sound', false, on => {
    if (on) placement ??= Object.assign(new Audio(new URL('./assets/stone-placement.wav', import.meta.url).href), { preload: 'auto' });
    else placement?.pause();
  });
  const switches = doc.createElement('div');
  switches.className = 'goban-switches';
  switches.append(coordinatesControl.element, fpsControl.element, soundControl.element);
  section(rendererControl.field, viewControl.field, backgroundControl.field, switches);

  layout.append(main, side);
  root.append(layout);

  /**
   * Starts a renderer in the surface. The realistic style falls back to classic when WebGL2 can't start.
   * @param {Omit<BoardSettings, 'background'>} wanted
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

  /** @type {{ renderer: Renderer, style: Style, view: View, coordinates: boolean, background: Background, stats: boolean, token: object }} */
  const current = { ...(await mount({ style, view, coordinates, stats })), view, coordinates, background, stats };
  let switching = Promise.resolve();
  /** @returns {BoardSettings} */
  const settings = () => ({
    style: current.style, view: current.view, coordinates: current.coordinates, background: current.background, stats: current.stats,
  });

  /** Brings the settings controls in line with what is in use. */
  function syncSettings() {
    rendererControl.value = current.style;
    viewControl.value = current.view;
    backgroundControl.value = current.background;
    coordinatesControl.input.checked = current.coordinates;
    fpsControl.input.checked = current.stats;
    // View and FPS only apply to the WebGL renderer.
    viewControl.disabled = fpsControl.input.disabled = current.style !== 'realistic';
  }

  /**
   * Changes any of style, view, coordinates, background and stats in place. Calls run in order.
   * @param {Partial<BoardSettings>} changes @returns {Promise<BoardSettings>}
   */
  function configure(changes = {}) {
    const result = switching.then(async () => {
      if (events.signal.aborted) throw new Error('The board has been destroyed.');
      const wanted = { ...settings(), ...changes };
      checkSettings(wanted);
      if (wanted.style === current.style && wanted.view === current.view && wanted.coordinates === current.coordinates) {
        // Stats and background don't need a new renderer: the image keeps refining.
        if (wanted.stats !== current.stats) {
          current.stats = wanted.stats;
          current.renderer.showStats(wanted.stats);
        }
        // Asking for 'transparent' again re-reads the page's colours, for after a theme change.
        if (wanted.background !== current.background || changes.background === 'transparent') {
          current.background = wanted.background;
          draw();
        }
        syncSettings();
        return settings();
      }
      const next = await mount(wanted);
      if (events.signal.aborted) {
        next.renderer.destroy();
        throw new Error('The board has been destroyed.');
      }
      current.renderer.destroy();
      Object.assign(current, next, { view: wanted.view, coordinates: wanted.coordinates, background: wanted.background, stats: wanted.stats });
      draw();
      syncSettings();
      return settings();
    });
    switching = result.then(() => {}, () => { syncSettings(); });
    return result;
  }

  /**
   * @template {keyof HTMLElementEventMap} EventName
   * @param {EventTarget} target @param {EventName} name
   * @param {(event: HTMLElementEventMap[EventName]) => void} fn
   */
  const listen = (target, name, fn) => target.addEventListener(name, /** @type {EventListener} */ (fn), { signal: events.signal });
  /** @type {Point|undefined} */
  let hover;
  /** @type {Point|undefined} */
  let focus;

  /** @param {Point} point */
  const stoneAt = point => session.snapshot().stones.find(stone => stone.x === point.x && stone.y === point.y)?.color ?? null;

  /** @returns {Cursor} */
  function cursor() {
    const point = hover ?? focus;
    // Only the play tool previews a stone; mark tools leave the board as it is.
    const state = session.snapshot();
    const color = tool === 'play' && state.phase === 'play' ? state.next : undefined;
    return {
      previewStone: point && color && !stoneAt(point) ? { ...point, color } : undefined,
      focus,
    };
  }

  /** @param {BoardState} state @returns {ResolvedFrame} */
  function resolve(state) {
    /** @type {(import('./index.mjs').Color|null)[]} */
    const stones = Array(state.size * state.size).fill(null);
    for (const stone of state.stones) stones[stone.y * state.size + stone.x] = stone.color;
    // While counting, dead stones come off the board and are drawn faded instead.
    const counted = state.score && state.score.black !== null ? state.score : undefined;
    const dead = counted?.dead.map(point => {
      const i = point.y * state.size + point.x;
      const color = /** @type {import('./index.mjs').Color} */ (stones[i]);
      stones[i] = null;
      return { ...point, color };
    });
    const last = state.lastMove?.kind === 'play' ? state.lastMove.point : undefined;
    const covered = last && state.node.marks.some(mark => mark.at.x === last.x && mark.at.y === last.y);
    return {
      size: state.size,
      stones,
      marks: state.node.marks,
      lastMove: covered ? undefined : last,
      territory: counted && { ...counted.territory, strength: territoryStrength(state.size, state.stones, counted.dead, counted.territory) },
      dead,
      neutral: counted?.neutral,
      background: current.background === 'transparent'
        ? (pageIsDark(surface) ? 'transparent-on-dark' : 'transparent-on-light')
        : current.background,
    };
  }

  /** @param {GameNode} node */
  function nodeLabel(node) {
    const move = node.state.lastMove;
    if (node.parentId === null) return 'Start';
    if (!move) return `Move ${node.state.moveNumber}`;
    const color = move.color === 'black' ? 'Black' : 'White';
    const what = move.kind === 'pass' ? `${color} passes` : `${color} ${columnName(move.point.x)}${node.state.size - move.point.y}`;
    return `Move ${node.state.moveNumber} · ${what}`;
  }

  let drawnGame = /** @type {unknown} */ (null);
  let drawnVersion = -1;

  /** Draws the board and brings every panel in line with the game. */
  function draw() {
    const state = session.snapshot();
    current.renderer.setFrame(resolve(state), cursor());
    const toPlay = state.next === 'black' ? 'Black to play' : 'White to play';
    turn.dataset.turn = state.phase === 'play' ? state.next : '';
    turn.textContent = state.phase === 'ended' ? `Game over: ${describe(state.score?.result ?? '')}`
      : state.phase === 'scoring' ? 'Scoring' : toPlay;
    scorePanel.hidden = state.phase === 'play';
    if (state.score) {
      const { black, white, result } = state.score;
      scoreLine.textContent = black === null ? describe(result)
        : `Black ${black} · White ${white} (komi ${state.komi}${state.rules === 'chinese' && session.handicap ? ` + ${session.handicap} handicap` : ''}, ${state.rules === 'chinese' ? 'area' : 'territory'}) · ${describe(result)}`;
    }
    scoreHint.hidden = accept.hidden = state.phase !== 'scoring';
    pass.disabled = resign.disabled = state.phase !== 'play';
    if (state.phase === 'ended') resign.disabled = true;
    captures.textContent = `Captures: Black ${state.captures.black} · White ${state.captures.white}`;
    const node = session.game.getNode();
    position.textContent = nodeLabel(node);
    previous.disabled = node.parentId === null;
    next.disabled = node.children.length === 0;
    undo.disabled = !session.canUndo;
    redo.disabled = !session.canRedo;
    if (drawnGame === session.game && drawnVersion === session.treeVersion) {
      markMoveTree(tree, session.game);
    } else {
      renderMoveTree(tree, session.game, 0, nodeLabel, id => perform({ type: 'goTo', node: id }, 'user'));
      drawnGame = session.game;
      drawnVersion = session.treeVersion;
    }
    if (doc.activeElement !== comment) comment.value = state.node.comment ?? '';
    surface.setAttribute('aria-label', `${state.size} by ${state.size} Go grid`);
    announce();
  }

  function announce() {
    const size = session.snapshot().size;
    const text = focus ? `${pointName(size, focus)}, ${stoneAt(focus) ?? 'empty'}` : '';
    if (status.textContent !== text) status.textContent = text;
  }

  function moveCursor() {
    current.renderer.setCursor(cursor());
    announce();
  }

  /**
   * The single path for every change: the board's controls and board.act both come here.
   * @param {Action | { type: 'undo' } | { type: 'redo' }} action @param {'user'|'api'} source @returns {ActionResult}
   */
  function perform(action, source) {
    if (events.signal.aborted) throw new Error('The board has been destroyed.');
    const before = session.snapshot().size;
    const result = session.apply(action);
    if (source === 'user') message.textContent = result.ok ? '' : MESSAGES[result.error] ?? '';
    if (!result.ok || action.type === 'saveSgf') return result;
    if (result.state.size !== before) hover = focus = undefined;
    draw();
    // Every stone placed is heard, whether a person or code played it.
    if (action.type === 'play' && placement && soundControl.input.checked) {
      placement.currentTime = 0;
      placement.play().catch(error => {
        if (error.name !== 'AbortError') console.warn('Goban could not play the stone sound:', error);
      });
    }
    /** @type {ChangeEvent} */
    const event = Object.freeze({ action, state: result.state, source });
    for (const listener of [...listeners]) {
      try { listener(event); } catch (error) { console.error('Goban onChange listener failed:', error); }
    }
    return result;
  }

  /** What a click or Enter does at a point: scoring marks while scoring, otherwise the tool's job. @param {Point} at */
  function choose(at) {
    const phase = session.snapshot().phase;
    if (phase === 'scoring') return perform({ type: 'toggleDead', at }, 'user');
    if (tool === 'play') return perform({ type: 'play', at }, 'user');
    const marks = session.snapshot().node.marks;
    const existing = marks.find(mark => mark.at.x === at.x && mark.at.y === at.y);
    // Clicking a point that already has this tool's mark takes it off.
    if (existing?.kind === tool) return perform({ type: 'unmark', at }, 'user');
    if (tool === 'label') return perform({ type: 'label', at, text: nextLabel(marks) }, 'user');
    return perform({ type: 'mark', at, kind: /** @type {Exclude<Mark['kind'], 'label'>} */ (tool) }, 'user');
  }

  function save() {
    const bytes = session.toBytes();
    const url = URL.createObjectURL(new Blob([/** @type {BlobPart} */ (bytes)], { type: 'application/x-go-sgf' }));
    const link = doc.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** @param {{clientX: number, clientY: number}} event */
  function intersectionAt({ clientX, clientY }) {
    const rect = surface.getBoundingClientRect();
    return current.renderer.intersectionAt(clientX - rect.left, clientY - rect.top);
  }

  listen(surface, 'pointermove', event => {
    if (event.pointerType === 'touch') return;
    const point = intersectionAt(event);
    if (point?.x === hover?.x && point?.y === hover?.y && !focus) return;
    hover = point;
    focus = undefined;
    moveCursor();
  });
  listen(surface, 'pointerleave', () => {
    if (!hover) return;
    hover = undefined;
    moveCursor();
  });
  listen(surface, 'blur', () => { focus = undefined; moveCursor(); });
  listen(surface, 'click', event => {
    const point = intersectionAt(event);
    if (point) choose(point);
  });
  listen(surface, 'keydown', event => {
    const direction = directions[event.key];
    if (!direction && event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    hover = undefined;
    const size = session.snapshot().size;
    const center = Math.floor(size / 2);
    focus ??= { x: center, y: center };
    if (direction) {
      /** @param {number} n */
      const clamp = n => Math.max(0, Math.min(size - 1, n));
      focus = { x: clamp(focus.x + direction[0]), y: clamp(focus.y + direction[1]) };
    } else {
      choose({ ...focus });
    }
    moveCursor();
  });
  // Left and right step through moves, unless something else, such as the board, uses the key.
  // Ctrl/⌘+Z undoes and Ctrl/⌘+Shift+Z or Ctrl+Y redoes, except in text fields, which keep their own undo.
  listen(root, 'keydown', event => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (event.defaultPrevented || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || (key === 'y' && event.ctrlKey))) {
      event.preventDefault();
      const redoing = key === 'y' || event.shiftKey;
      if (redoing ? session.canRedo : session.canUndo) perform({ type: redoing ? 'redo' : 'undo' }, 'user');
      return;
    }
    if (event.key === 'ArrowLeft' && !previous.disabled) { event.preventDefault(); perform({ type: 'previous' }, 'user'); }
    if (event.key === 'ArrowRight' && !next.disabled) { event.preventDefault(); perform({ type: 'next' }, 'user'); }
  });

  // Attach before the first draw so a transparent board can sample the page behind it.
  container.append(root);
  syncSettings();
  draw();
  return {
    getState: () => session.snapshot(),
    act(action) {
      // Undo and redo belong to the board's own controls; code can't call them.
      if (action?.type === /** @type {string} */ ('undo') || action?.type === /** @type {string} */ ('redo')) {
        return Object.freeze({ ok: false, error: 'unknown-action', state: session.snapshot() });
      }
      return perform(action, 'api');
    },
    onChange(listener) {
      if (typeof listener !== 'function') throw new TypeError('onChange needs a function.');
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    configure,
    get style() { return current.style; },
    get view() { return current.view; },
    get coordinates() { return current.coordinates; },
    destroy() {
      events.abort();
      listeners.clear();
      placement?.pause();
      current.renderer.destroy();
      root.remove();
    },
  };
}

/** @param {{ style?: unknown, view?: unknown, coordinates?: unknown, background?: unknown, stats?: unknown }} settings */
function checkSettings({ style, view, coordinates, background, stats }) {
  if (style !== 'classic' && style !== 'realistic') throw new TypeError('Style must be classic or realistic.');
  if (view !== 'top' && view !== 'seated') throw new TypeError('View must be top or seated.');
  if (typeof coordinates !== 'boolean') throw new TypeError('Coordinates must be true or false.');
  if (background !== 'dark' && background !== 'light' && background !== 'transparent') {
    throw new TypeError('Background must be dark, light, or transparent.');
  }
  if (typeof stats !== 'boolean') throw new TypeError('Stats must be true or false.');
}
