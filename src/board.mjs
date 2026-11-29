import { createClassicRenderer, loadArtFile } from './renderers/classic.mjs';
import { columnName, pointName } from './frame.mjs';
import { pageIsDark } from './page-tone.mjs';
import { apply, newGame, saveSgf, setMode } from './game.mjs';
import { territoryStrength } from './scoring.mjs';
import { installStyles } from './ui/styles.mjs';
import { button, fieldLabel, icon, segmented } from './ui/controls.mjs';
import { markMoveTree, renderMoveTree } from './ui/move-tree.mjs';
import { nextLabel } from './ui/next-label.mjs';

/** @import { Action, Background, Board, BoardOptions, BoardSettings, Color, Game, GoError, GroupStatus, MoveSummary, Point, Result, Shape, Style, View } from './index.mjs' */
/** @import { Cursor, Renderer, ResolvedFrame } from './renderers/types.d.mts' */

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
  ['dot', [['circle', { cx: 12, cy: 12, r: 3.5, fill: 'currentColor' }]], 'Dot'],
  ['label', 'A', 'Label'],
];
/** @type {Record<'previous'|'next', Shapes>} */
const ARROWS = {
  previous: [['path', { d: 'm12 19-7-7 7-7' }], ['path', { d: 'M19 12H5' }]],
  next: [['path', { d: 'M5 12h14' }], ['path', { d: 'm12 5 7 7-7 7' }]],
};

/** While scoring, a click on a group moves it to the next status. @type {Record<GroupStatus, GroupStatus>} */
const CYCLE = { alive: 'dead', dead: 'seki', seki: 'alive' };
/** What createBoard accepts. */
const OPTIONS = ['game', 'label', 'style', 'view', 'coordinates', 'background', 'navigation', 'sound', 'stats'];

/** A result in words: "B+3.5" reads "Black wins by 3.5". @param {string} result */
function describe(result) {
  if (result === '0') { return 'Draw'; }
  if (/^(draw|jigo)$/i.test(result)) { return 'Draw'; }
  if (/^void$/i.test(result)) { return 'No result'; }
  if (result === '?') { return 'Result unknown'; }
  const match = /^([BW])\+(.*)$/.exec(result);
  if (!match) { return result; }
  const who = match[1] === 'B' ? 'Black' : 'White';
  // SGF results: B+R or B+Resign, B+T or B+Time, B+F or B+Forfeit, B+3.5, or just B+.
  const how = match[2];
  if (/^r(esign)?$/i.test(how)) { return `${who} wins by resignation`; }
  if (/^t(ime)?$/i.test(how)) { return `${who} wins on time`; }
  if (/^f(orfeit)?$/i.test(how)) { return `${who} wins by forfeit`; }
  return how ? `${who} wins by ${how}` : `${who} wins`;
}

/** Throws a TypeError unless `game` is a game value, using only the public API. @param {unknown} game @returns {Game} */
function checkGame(game) {
  // setMode with the game's own mode returns it unchanged, and throws for anything that isn't a game.
  setMode(/** @type {Game} */ (game), /** @type {Game} */ (game)?.mode);
  return /** @type {Game} */ (game);
}

/** @param {HTMLElement} container @param {BoardOptions} [options] @returns {Promise<Board>} */
export async function createBoard(container, options = {}) {
  if (container?.nodeType !== 1) { throw new TypeError('A board needs an HTML container.'); }
  if ('size' in options || 'mode' in options) {
    throw new TypeError('Size and mode come from the game: createBoard(container, { game: newGame({ size, mode }) }).');
  }
  const unknown = Object.keys(options).filter(key => !OPTIONS.includes(key));
  if (unknown.length) {
    throw new TypeError(`Unknown board option${unknown.length > 1 ? 's' : ''} ${unknown.join(', ')}. Board options are ${OPTIONS.join(', ')}.`);
  }
  const { label = 'Go board', style = 'classic', view = 'top', background = 'dark' } = options;
  let { game = newGame(), coordinates = true, navigation = true, stats = false, sound = false } = options;
  checkGame(game);
  coordinates = Boolean(coordinates);
  navigation = Boolean(navigation);
  stats = Boolean(stats);
  sound = Boolean(sound);
  checkSettings({ style, view, coordinates, background, stats, navigation, sound });
  // Any board may draw the classic style (realistic falls back to it), so the artwork's fetch starts
  // now, alongside the board's setup. Errors surface when a classic board needs the artwork.
  loadArtFile().catch(() => {});
  const doc = container.ownerDocument;
  installStyles(doc);
  const events = new AbortController();
  /** @typedef {(state: Game, event: { source: 'user'|'api', action?: Action }) => void} Listener */
  /** @type {Set<Listener>} */
  const listeners = new Set();
  /** @typedef {(error: GoError, event: { action: Action }) => void} RefusalListener */
  /** @type {Set<RefusalListener>} */
  const refusalListeners = new Set();
  /** @type {((action: Action) => Result|void)|null} The caller decides intents when set: a controlled board. */
  let handler = null;

  // Layout: the board with move navigation and a status line under it. Review mode adds a sidebar
  // beside the board, or under it when the container is narrow.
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
  const previous = button(doc, icon(doc, ARROWS.previous), { icon: true, label: 'Previous move', onClick: () => intend({ type: 'previousMove' }) });
  const position = doc.createElement('output');
  const next = button(doc, icon(doc, ARROWS.next), { icon: true, label: 'Next move', onClick: () => intend({ type: 'nextMove' }) });
  steps.append(previous, position, next);
  // Only what matters right now: the count while scoring, the result once the game is over, or
  // why an intent was refused. Whose turn it is and the prisoners are on board.state.
  const info = doc.createElement('p');
  info.className = 'goban-info';
  info.setAttribute('role', 'status');
  const scoreLine = doc.createElement('span');
  scoreLine.className = 'goban-score-line';
  const message = doc.createElement('span');
  message.className = 'goban-message';
  info.append(scoreLine, message);
  main.append(group, steps, info);

  // Review: the mark tools, the move tree, a comment on the current move, and SGF files.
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
  comment.addEventListener('change', () => intend({ type: 'setComment', text: comment.value }), { signal: events.signal });
  section(commentLabel, comment);

  // Files: open and save SGF. Untouched files save as they were read.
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
    if (!file) { return; }
    const result = intend({ type: 'openSgf', text: new Uint8Array(await file.arrayBuffer()) });
    if (result?.ok !== false) { fileName = file.name; }
  }, { signal: events.signal });
  const fileRow = doc.createElement('div');
  fileRow.className = 'goban-row';
  fileRow.append(
    button(doc, 'Open SGF', { onClick: () => fileInput.click() }),
    button(doc, 'Save SGF', { onClick: save }),
    fileInput,
  );
  section(fieldLabel(doc, 'File'), fileRow);

  // Stone sound is off until code turns it on, and the clip loads only then.
  /** @type {HTMLAudioElement|null} */
  let placement = null;

  layout.append(main, side);
  root.append(layout);

  /**
   * Starts a renderer in the surface. The realistic style falls back to classic when WebGL2 can't start.
   * @param {Pick<BoardSettings, 'style'|'view'|'coordinates'|'stats'>} wanted
   * @returns {Promise<{ renderer: Renderer, style: Style, token: object }>}
   */
  async function mount({ style: wantedStyle, view: wantedView, coordinates: wantedCoordinates, stats: wantedStats }) {
    const token = {};
    /** @param {Error} error */
    const onFailure = error => {
      if (current.token !== token || events.signal.aborted) { return; }
      // oxlint-disable-next-line no-console -- The board recovers from this; the console is the only place to report it.
      console.warn('Goban lost the realistic style; switching to classic.', error);
      // oxlint-disable-next-line no-console -- The board recovers from this; the console is the only place to report it.
      configure({ style: 'classic' }).catch(error_ => console.error('Goban could not switch to classic:', error_));
    };
    const options = { coordinates: wantedCoordinates, view: wantedView, stats: wantedStats, onFailure };
    if (wantedStyle === 'realistic') {
      try {
        const { createRealisticRenderer } = await import('./renderers/realistic.mjs');
        return { renderer: await createRealisticRenderer(surface, options), style: 'realistic', token };
      } catch (error) {
        // oxlint-disable-next-line no-console -- The board recovers from this; the console is the only place to report it.
        console.warn('Goban could not start the realistic style; using classic.', error);
      }
    }
    return { renderer: await createClassicRenderer(surface, options), style: 'classic', token };
  }

  /**
   * @type {{ renderer: Renderer, style: Style, view: View, coordinates: boolean, background: Background, stats: boolean,
   *   navigation: boolean, sound: boolean, token: object }}
   */
  const current = { ...(await mount({ style, view, coordinates, stats })), view, coordinates, background, stats, navigation, sound: false };
  // The realistic style's table fills whatever height the container gives the board (see styles).
  root.dataset.style = current.style;
  let switching = Promise.resolve();
  /** @returns {BoardSettings} */
  const settings = () => ({
    style: current.style, view: current.view, coordinates: current.coordinates, background: current.background, stats: current.stats,
    navigation: current.navigation, sound: current.sound,
  });

  /** Shows the parts of the interface that the game's mode and the navigation setting ask for. */
  function showParts() {
    const review = game.mode === 'review';
    // Focus in a part that is going away moves to the board, so keyboard users aren't left nowhere.
    const active = doc.activeElement;
    const leaving = (!review && side.contains(active)) || (!current.navigation && steps.contains(active));
    root.dataset.mode = game.mode;
    side.hidden = !review;
    steps.hidden = !current.navigation;
    // Marks are for review; play mode only places stones.
    if (!review && tool !== 'play') {
      tool = 'play';
      tools.value = 'play';
    }
    if (leaving) { surface.focus({ preventScroll: true }); }
  }

  /**
   * Turns the stone sound on or off. The clip is a module of its own, so it travels with the code
   * through any bundler or CDN, and loads the first time the sound is turned on.
   * @param {boolean} on
   */
  async function setSound(on) {
    if (on && !placement) {
      const { default: clip } = await import('./stone-sound.mjs');
      if (events.signal.aborted) { throw new Error('The board has been destroyed.'); }
      placement = Object.assign(new Audio(clip), { preload: 'auto' });
    }
    if (!on) { placement?.pause(); }
    current.sound = on;
  }

  /**
   * Changes any of the settings in place. Calls run in order.
   * @param {Partial<BoardSettings>} changes @returns {Promise<BoardSettings>}
   */
  function configure(changes = {}) {
    const result = switching.then(async () => {
      if (events.signal.aborted) { throw new Error('The board has been destroyed.'); }
      if (changes && 'mode' in changes) { throw new TypeError('Mode is on the game: board.show(setMode(board.state, mode).game).'); }
      const wanted = { ...settings(), ...changes };
      checkSettings(wanted);
      // Navigation and sound only change the interface around the board.
      if (wanted.sound !== current.sound) { await setSound(wanted.sound); }
      if (wanted.navigation !== current.navigation) {
        current.navigation = wanted.navigation;
        showParts();
      }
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
        return settings();
      }
      const next = await mount(wanted);
      if (events.signal.aborted) {
        next.renderer.destroy();
        throw new Error('The board has been destroyed.');
      }
      current.renderer.destroy();
      Object.assign(current, next, { view: wanted.view, coordinates: wanted.coordinates, background: wanted.background, stats: wanted.stats });
      root.dataset.style = current.style;
      draw();
      return settings();
    });
    switching = result.then(() => {}, () => {});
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
  /** Whether a stone can be played at the move shown: drawn as a preview stone under the pointer. */
  let playable = false;

  /** @param {Point} point */
  const stoneAt = point => game.stones.find(stone => stone.x === point.x && stone.y === point.y)?.color ?? null;

  /** @returns {Cursor} */
  function cursor() {
    const point = hover ?? focus;
    // Only the play tool previews a stone; mark tools leave the board as it is.
    const color = tool === 'play' && playable ? game.toPlay : undefined;
    return {
      previewStone: point && color && !stoneAt(point) ? { ...point, color } : undefined,
      focus,
    };
  }

  /** Whether moves are played at the move shown: while playing, and in a live game only at its latest move. */
  function canPlay() {
    if (game.phase !== 'playing') { return false; }
    if (game.mode === 'review') { return true; }
    if (game.current.children.length) { return false; }
    // The latest move of the main line: every move from the start is its parent's first continuation.
    /** @type {Map<string, string>} */
    const first = new Map();
    for (const summary of game.moves) { if (summary.parentId !== null && !first.has(summary.parentId)) { first.set(summary.parentId, summary.id); } }
    let id = game.moves[0].id;
    while (first.has(id)) { id = /** @type {string} */ (first.get(id)); }
    return id === game.current.id;
  }

  /** @returns {ResolvedFrame} */
  function resolve() {
    const { size } = game;
    /** @type {(Color|null)[]} */
    const stones = Array(size * size).fill(null);
    for (const stone of game.stones) { stones[stone.y * size + stone.x] = stone.color; }
    // While counting, dead stones come off the board and are drawn faded instead.
    const counted = game.score && game.score.black !== null ? game.score : undefined;
    const dead = counted?.groups.filter(g => g.status === 'dead').flatMap(g => g.stones.map(p => ({ x: p.x, y: p.y, color: g.color })));
    for (const stone of dead ?? []) { stones[stone.y * size + stone.x] = null; }
    const last = game.lastMove?.kind === 'play' ? game.lastMove.point : undefined;
    const covered = last && game.current.marks.some(mark => mark.at.x === last.x && mark.at.y === last.y);
    return {
      size,
      stones,
      marks: game.current.marks,
      lastMove: covered ? undefined : last,
      territory: counted && dead && { ...counted.territory, strength: territoryStrength(size, game.stones, dead, counted.territory) },
      dead,
      // Dame, including the empty areas a seki group touches under Japanese rules, show a grey ×.
      neutral: counted?.dame,
      background: current.background === 'transparent'
        ? (pageIsDark(surface) ? 'transparent-on-dark' : 'transparent-on-light')
        : current.background,
    };
  }

  /** @param {MoveSummary} summary */
  function moveLabel(summary) {
    const { move } = summary;
    if (summary.parentId === null) { return 'Start'; }
    if (!move) { return `Move ${summary.moveNumber}`; }
    const color = move.color === 'black' ? 'Black' : 'White';
    const what = move.kind === 'pass' ? `${color} passes` : `${color} ${columnName(move.point.x)}${game.size - move.point.y}`;
    return `Move ${summary.moveNumber} · ${what}`;
  }

  /** The record's moves, as the tree last drew them. */
  let drawnMoves = '';

  /** Draws the board and brings every panel in line with the game. */
  function draw() {
    playable = canPlay();
    current.renderer.setFrame(resolve(), cursor());
    const { score } = game;
    scoreLine.textContent = !score ? ''
      : game.phase === 'over' || score.black === null ? describe(score.result)
        : `Black ${score.black} · White ${score.white} · ${describe(score.result)}`;
    const here = { id: game.current.id, parentId: game.current.parentId, move: game.lastMove, moveNumber: game.moveNumber };
    position.textContent = moveLabel(here);
    previous.disabled = game.current.parentId === null;
    next.disabled = game.current.children.length === 0;
    // The tree is only shown in review; it's drawn again when the record's moves change.
    if (game.mode === 'review') {
      const moves = game.moves.map(summary => summary.id).join();
      if (moves === drawnMoves) { markMoveTree(tree, game); }
      else {
        renderMoveTree(tree, game, moveLabel, id => intend({ type: 'goToMove', move: id }));
        drawnMoves = moves;
      }
      if (doc.activeElement !== comment) { comment.value = game.current.comment ?? ''; }
    }
    surface.setAttribute('aria-label', `${game.size} by ${game.size} Go grid`);
    announce();
  }

  function announce() {
    const text = focus ? `${pointName(game.size, focus)}, ${stoneAt(focus) ?? 'empty'}` : '';
    if (status.textContent !== text) { status.textContent = text; }
  }

  function moveCursor() {
    current.renderer.setCursor(cursor());
    announce();
  }

  /**
   * Shows a game value: draws it, updates the panels, and tells onChange listeners.
   * @param {Game} value @param {'user'|'api'} source @param {Action} [action]
   */
  function display(value, source, action) {
    const before = game;
    if (value === before) { return; }
    game = value;
    // A refusal says why until the next change.
    message.textContent = '';
    if (value.size !== before.size) { hover = focus = undefined; }
    if (value.mode !== before.mode) { showParts(); }
    draw();
    // Every stone placed is heard, whether a person or code played it.
    const placed = value.lastMove?.kind === 'play' && value.current.parentId === before.current.id && (!action || action.type === 'play');
    if (placed && placement && current.sound) {
      placement.currentTime = 0;
      placement.play().catch(error => {
        // oxlint-disable-next-line no-console -- The board recovers from this; the console is the only place to report it.
        if (error.name !== 'AbortError') { console.warn('Goban could not play the stone sound:', error); }
      });
    }
    const event = Object.freeze(action ? { source, action } : { source });
    // oxlint-disable-next-line unicorn/no-useless-spread -- Copy first: a listener may subscribe or unsubscribe while the others run.
    for (const listener of [...listeners]) {
      // oxlint-disable-next-line no-console -- One listener failing mustn't stop the others; its error goes to the console.
      try { listener(value, event); } catch (error) { console.error('Goban onChange listener failed:', error); }
    }
  }

  /**
   * What a person asked for. An uncontrolled board applies it; a controlled board hands it to the
   * intent handler, and shows the game or the reason the handler returns.
   * @param {Action} action @returns {Result|void}
   */
  function intend(action) {
    if (events.signal.aborted) { return; }
    /** @type {Result|void} */
    let result;
    if (handler) {
      result = handler(action);
      // Nothing, or a promise from an async handler: the caller shows what it wants, when it wants.
      if (result === undefined || typeof (/** @type {any} */ (result))?.then === 'function') { return; }
      if (result?.ok !== true && result?.ok !== false) { throw new TypeError('An intent handler returns a result, such as apply(board.state, action), or nothing.'); }
    } else {
      result = apply(game, action);
    }
    if (result.ok) { display(result.game, 'user', action); }
    else { refuse(result.error, action); }
    return result;
  }

  /** Says why under the board, and tells onRefusal listeners. @param {GoError} error @param {Action} action */
  function refuse(error, action) {
    message.textContent = error.message;
    const event = Object.freeze({ action });
    // oxlint-disable-next-line unicorn/no-useless-spread -- Copy first: a listener may subscribe or unsubscribe while the others run.
    for (const listener of [...refusalListeners]) {
      // oxlint-disable-next-line no-console -- One listener failing mustn't stop the others; its error goes to the console.
      try { listener(error, event); } catch (error_) { console.error('Goban onRefusal listener failed:', error_); }
    }
  }

  /** What a click or Enter does at a point: group statuses while scoring, otherwise the tool's job. @param {Point} point */
  function choose(point) {
    if (game.phase === 'scoring') {
      const status = game.score?.groups.find(g => g.stones.some(p => p.x === point.x && p.y === point.y))?.status ?? 'alive';
      return intend({ type: 'markGroup', point, status: CYCLE[status] });
    }
    if (tool === 'play') { return intend({ type: 'play', point }); }
    const marks = game.current.marks;
    const existing = marks.find(mark => mark.at.x === point.x && mark.at.y === point.y);
    // Clicking a point that already has this tool's mark takes it off.
    if (existing?.kind === tool) { return intend({ type: 'clearMark', point }); }
    if (tool === 'label') { return intend({ type: 'labelPoint', point, text: nextLabel(marks) }); }
    return intend({ type: 'markPoint', point, shape: /** @type {Shape} */ (tool) });
  }

  function save() {
    const url = URL.createObjectURL(new Blob([saveSgf(game)], { type: 'application/x-go-sgf' }));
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
    if (event.pointerType === 'touch') { return; }
    const point = intersectionAt(event);
    if (point?.x === hover?.x && point?.y === hover?.y && !focus) { return; }
    hover = point;
    focus = undefined;
    moveCursor();
  });
  listen(surface, 'pointerleave', () => {
    if (!hover) { return; }
    hover = undefined;
    moveCursor();
  });
  listen(surface, 'blur', () => { focus = undefined; moveCursor(); });
  listen(surface, 'click', event => {
    const point = intersectionAt(event);
    if (point) { choose(point); }
  });
  listen(surface, 'keydown', event => {
    const direction = directions[event.key];
    if (!direction && event.key !== 'Enter' && event.key !== ' ') { return; }
    event.preventDefault();
    hover = undefined;
    const size = game.size;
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
  // With navigation shown, left and right step through moves, unless something else, such as the
  // board or a text field, uses the key.
  listen(root, 'keydown', event => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (!current.navigation || event.defaultPrevented || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) { return; }
    if (event.key === 'ArrowLeft' && !previous.disabled) { event.preventDefault(); intend({ type: 'previousMove' }); }
    if (event.key === 'ArrowRight' && !next.disabled) { event.preventDefault(); intend({ type: 'nextMove' }); }
  });

  // Attach before the first draw so a transparent board can sample the page behind it.
  container.append(root);
  showParts();
  draw();
  if (sound) {
    try { await setSound(true); } catch (error) { destroy(); throw error; }
  }
  function destroy() {
    events.abort();
    listeners.clear();
    refusalListeners.clear();
    handler = null;
    placement?.pause();
    current.renderer.destroy();
    root.remove();
  }
  return {
    get state() { return game; },
    show(value) {
      if (events.signal.aborted) { throw new Error('The board has been destroyed.'); }
      display(checkGame(value), 'api');
    },
    onChange(listener) {
      if (typeof listener !== 'function') { throw new TypeError('onChange needs a function.'); }
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    onRefusal(listener) {
      if (typeof listener !== 'function') { throw new TypeError('onRefusal needs a function.'); }
      refusalListeners.add(listener);
      return () => { refusalListeners.delete(listener); };
    },
    onIntent(value) {
      if (value !== null && typeof value !== 'function') { throw new TypeError('onIntent needs a function, or null to stop.'); }
      handler = value;
    },
    configure,
    get style() { return current.style; },
    get view() { return current.view; },
    get coordinates() { return current.coordinates; },
    get settings() { return Object.freeze(settings()); },
    destroy,
  };
}

/**
 * @param {{ style?: unknown, view?: unknown, coordinates?: unknown, background?: unknown, stats?: unknown,
 *   navigation?: unknown, sound?: unknown }} settings
 */
function checkSettings({ style, view, coordinates, background, stats, navigation, sound }) {
  if (style !== 'classic' && style !== 'realistic') { throw new TypeError('Style must be classic or realistic.'); }
  if (view !== 'top' && view !== 'seated') { throw new TypeError('View must be top or seated.'); }
  if (typeof coordinates !== 'boolean') { throw new TypeError('Coordinates must be true or false.'); }
  if (background !== 'dark' && background !== 'light' && background !== 'transparent') {
    throw new TypeError('Background must be dark, light, or transparent.');
  }
  if (typeof stats !== 'boolean') { throw new TypeError('Stats must be true or false.'); }
  if (typeof navigation !== 'boolean') { throw new TypeError('Navigation must be true or false.'); }
  if (typeof sound !== 'boolean') { throw new TypeError('Sound must be true or false.'); }
}
