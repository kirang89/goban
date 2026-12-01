// Play KataGo on a Goban board. The board is controlled: the page decides every input, refusing
// moves while it's KataGo's turn, and asks KataGo for its move through the bridge (bridge.mjs),
// which answers KataGo analysis queries over HTTP. Everything here uses Goban's public API.

import { apply, createBoard, markGroup, newGame, pass, play, resign } from '../../src/index.mjs';
import { mountControls } from '../controls.mjs';

/** @import { Action, Color, Game, Point, Result, Size } from '../../src/index.mjs' */

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const log = $('log');
/** @param {string} text */
const write = text => { log.textContent = `${text}\n${log.textContent}`.slice(0, 6000); };

// KataGo names points as GTP does: columns skip I, and rows count up from the bottom.
const COLUMNS = 'ABCDEFGHJKLMNOPQRST';
/** @param {number} size @param {Point} point */
const vertex = (size, { x, y }) => COLUMNS[x] + (size - y);
/** @param {number} size @param {string} name @returns {Point|null} null for a pass */
const pointAt = (size, name) => name.toLowerCase() === 'pass' ? null : { x: COLUMNS.indexOf(name[0].toUpperCase()), y: size - Number(name.slice(1)) };

/** The moves from the start to the move a game shows, as KataGo's [player, vertex] pairs. @param {Game} game */
function history(game) {
  const byId = new Map(game.moves.map(summary => [summary.id, summary]));
  const moves = [];
  for (let at = byId.get(game.current.id); at; at = at.parentId ? byId.get(at.parentId) : undefined) {
    const { move } = at;
    if (move) { moves.push([move.color === 'black' ? 'B' : 'W', move.kind === 'pass' ? 'pass' : vertex(game.size, move.point)]); }
  }
  return moves.reverse();
}

/** @type {Color} */
let you = 'black';
/** The latest move of the live game; the board may be showing an earlier one. */
let tip = newGame({ size: 9 });
/** The bridge's URL once connected. @type {string|null} */
let bridge = null;
/** The bridge's token, sent with every query; empty when it needs none. */
let token = '';
/** KataGo's search for its move; aborting it terminates the query. @type {AbortController|null} */
let thinking = null;
/** KataGo's moves in a row where it saw itself nearly lost. */
let losing = 0;

const board = await createBoard($('board'), { game: tip, label: 'Game against KataGo', sound: true });

/**
 * Asks KataGo about the position a game shows. Winrates, score leads and ownership come back from
 * Black's side (the bridge sets that).
 * @param {Game} game @param {object} [extra] @param {AbortSignal} [signal]
 */
async function ask(game, extra = {}, signal) {
  const response = await fetch(`${bridge}/query`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    signal,
    body: JSON.stringify({
      moves: history(game),
      rules: game.rules,
      komi: game.komi,
      boardXSize: game.size,
      boardYSize: game.size,
      maxVisits: Number($('visits').value),
      includeOwnership: true,
      ...extra,
    }),
  });
  const body = await response.json();
  if (!response.ok || body.error) { throw new Error(body.error ?? `HTTP ${response.status}`); }
  return body;
}

/** @param {string} message @returns {Result} */
// GoError has no code for "not your turn", so this one is the page's own; the board shows its message.
const refuse = message => /** @type {Result} */ (/** @type {unknown} */ ({ ok: false, error: { code: 'not-your-turn', message } }));

// Controlled: every input comes here. Navigation, scoring and review mode go to the rules as they
// are; moves only when it's your turn in play mode.
/** @param {Action} action @returns {Result} */
function decide(action) {
  const game = board.state;
  if (game.mode === 'play' && (action.type === 'play' || action.type === 'pass' || action.type === 'resign')) {
    if (!bridge) { return refuse('Connect to KataGo first.'); }
    if (thinking || game.toPlay !== you) { return refuse("It's KataGo's turn."); }
  }
  return apply(game, action);
}
board.onIntent(decide);

/** The panel's buttons go through the same decisions as the board. @param {Action} action */
function act(action) {
  const result = decide(action);
  if (result.ok) { board.show(result.game); }
  else { $('refusal').textContent = result.error.message; }
}

const kataGoToMove = () => Boolean(bridge) && !thinking && tip.mode === 'play' && tip.phase === 'playing' && tip.toPlay !== you;

async function kataGoMove() {
  const game = tip;
  const controller = new AbortController();
  thinking = controller;
  follow();
  try {
    const profile = $('strength').value;
    // At a rank, the human network picks the move, so a short search is enough for passing and resigning.
    const analysis = await ask(game, profile ? { includePolicy: true, overrideSettings: { humanSLProfile: profile }, maxVisits: 16 } : {}, controller.signal);
    if (thinking !== controller) { return; }
    thinking = null;
    showEval(analysis, game, 'KataGo considered');
    const ownWinrate = game.toPlay === 'black' ? analysis.rootInfo.winrate : 1 - analysis.rootInfo.winrate;
    losing = ownWinrate < 0.03 ? losing + 1 : 0;
    /** @type {Result} */
    let result;
    if (losing >= 3 && game.moveNumber > game.size * 2) {
      result = resign(game);
      write('KataGo resigns.');
    } else {
      const best = analysis.moveInfos[0];
      // KataGo decides when to pass; the human network isn't reliable at it.
      const human = profile && best.move !== 'pass' ? humanMove(analysis.humanPolicy, game) : null;
      const move = human?.move ?? best.move;
      const point = pointAt(game.size, move);
      result = point ? play(game, point) : pass(game);
      write(human
        ? `KataGo as a ${$('strength').selectedOptions[0].text}: ${move} (a ${$('strength').selectedOptions[0].text} plays it ${(human.chance * 100).toFixed(1)}% of the time)`
        : `KataGo: ${move} (${best.visits} visits, ${(ownWinrate * 100).toFixed(1)}% to win)`);
    }
    if (result.ok) { board.show(result.game); }
    else { write(`KataGo's move was refused: ${result.error.message}`); follow(); }
  } catch (error) {
    if (thinking !== controller) { return; }
    thinking = null;
    write(`KataGo failed: ${error instanceof Error ? error.message : error}`);
    follow();
  }
}

/**
 * A move the way a player of the profile's rank might play it: drawn at random from the human
 * network's prediction, as KataGo's own human-play config does. The temperature squashes only the
 * unlikely moves (under 1%), and less so early in the game, when players vary most.
 * @param {number[]|undefined} policy size×size+1 chances, row by row from the top left, then pass; -1 where illegal
 * @param {Game} game @returns {{ move: string, chance: number }|null}
 */
function humanMove(policy, game) {
  if (!policy) { return null; }
  const temperature = 0.7 + 0.15 * 0.5 ** (game.moveNumber / 80);
  const weights = policy.slice(0, -1).map(chance => chance <= 0 ? 0 : chance >= 0.01 ? chance : 0.01 * (chance / 0.01) ** (1 / temperature));
  let pick = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    pick -= weight;
    if (weight > 0 && pick <= 0) { return { move: vertex(game.size, { x: index % game.size, y: Math.floor(index / game.size) }), chance: policy[index] }; }
  }
  return null;
}

/** Two passes: KataGo's ownership marks the dead groups, for you to check and accept. @param {Game} game */
async function markDead(game) {
  try {
    const { ownership } = await ask(game, { maxVisits: Math.max(200, Number($('visits').value)) });
    if (tip !== game || !game.score) { return; }
    let marked = game;
    for (const group of game.score.groups) {
      const black = group.stones.reduce((sum, { x, y }) => sum + ownership[y * game.size + x], 0) / group.stones.length;
      const dead = group.color === 'black' ? black < -0.5 : black > 0.5;
      if (!dead || group.status === 'dead') { continue; }
      const result = markGroup(marked, group.stones[0], 'dead');
      if (result.ok) { marked = result.game; }
    }
    if (marked !== game) { board.show(marked); }
    write('Scoring: KataGo marked the dead stones. Click a group to change it, then accept the score.');
  } catch (error) {
    write(`Couldn't get KataGo's ownership: ${error instanceof Error ? error.message : error}`);
  }
}

/** One row of the candidates list. @param {...string} cells */
const row = (...cells) => { const li = document.createElement('li'); li.append(...cells.map(text => Object.assign(document.createElement('span'), { textContent: text }))); return li; };

/** @param {any} analysis @param {Game} game @param {string} caption */
function showEval(analysis, game, caption) {
  const { winrate, scoreLead } = analysis.rootInfo;
  $('winrate').style.width = `${(winrate * 100).toFixed(1)}%`;
  const leader = scoreLead >= 0 ? 'B' : 'W';
  $('lead').textContent = `Black ${(winrate * 100).toFixed(1)}% · ${leader}+${Math.abs(scoreLead).toFixed(1)} · move ${game.moveNumber}`;
  // Each candidate from the side of the player it was for.
  const side = game.toPlay === 'black' ? 1 : -1;
  const title = Object.assign(document.createElement('li'), { textContent: caption, className: 'caption' });
  $('candidates').replaceChildren(title, row('move', 'win', 'lead', 'visits'), ...analysis.moveInfos.slice(0, 6).map((/** @type {any} */ info) =>
    row(String(info.move), `${((side === 1 ? info.winrate : 1 - info.winrate) * 100).toFixed(1)}%`, (side * info.scoreLead).toFixed(1), String(info.visits))));
}

function clearEval() {
  $('winrate').style.width = '50%';
  $('lead').textContent = 'No evaluation yet.';
  $('candidates').replaceChildren();
}

function follow() {
  const game = board.state;
  const yours = game.mode === 'play' && game.phase === 'playing' && Boolean(bridge) && !thinking && tip.toPlay === you;
  const turn = !bridge ? 'Connect to KataGo to play.' : thinking ? 'KataGo is thinking…' : tip.toPlay === you ? 'Your move.' : "KataGo's move.";
  const phase = game.phase === 'over' ? `Game over: ${game.score?.result}.` : game.phase === 'scoring' ? 'Scoring.' : turn;
  $('status').textContent = `${phase} You are ${you}. Prisoners: Black ${game.prisoners.black}, White ${game.prisoners.white}.`;
  $('refusal').textContent = '';
  $('pass').disabled = $('resign').disabled = $('hint').disabled = !yours;
  $('accept').hidden = game.phase !== 'scoring';
  $('resume').hidden = game.phase === 'playing';
}

board.onChange(state => {
  const before = tip;
  // In play mode the latest move is the one with nothing after it; review mode's variations aren't the game.
  if (state.mode === 'play' && state.current.children.length === 0) { tip = state; }
  follow();
  if (tip !== before && tip.phase === 'scoring' && before.phase !== 'scoring' && bridge) { markDead(tip); }
  if (kataGoToMove()) { kataGoMove(); }
});

$('pass').addEventListener('click', () => act({ type: 'pass' }));
$('resign').addEventListener('click', () => act({ type: 'resign' }));
$('accept').addEventListener('click', () => act({ type: 'acceptScore' }));
$('resume').addEventListener('click', () => act({ type: 'resumePlay' }));
$('hint').addEventListener('click', async () => {
  const game = tip;
  try {
    const analysis = await ask(game);
    if (tip === game) { showEval(analysis, game, 'Your best'); }
  } catch (error) {
    write(`Hint failed: ${error instanceof Error ? error.message : error}`);
  }
});

$('rules').addEventListener('change', () => { $('komi').value = $('rules').value === 'chinese' ? '7.5' : '6.5'; });
$('new').addEventListener('click', () => {
  thinking?.abort();
  thinking = null;
  losing = 0;
  you = $('you').value;
  clearEval();
  try {
    board.show(newGame({ size: /** @type {Size} */ (Number($('size').value)), rules: $('rules').value, komi: Number($('komi').value) }));
  } catch (error) {
    $('refusal').textContent = error instanceof Error ? error.message : String(error);
  }
});

// The last bridge connected to, or ?bridge=<url>, so a deployed bridge is one click away.
const saved = JSON.parse(localStorage.getItem('goban-katago-bridge') ?? '{}');
$('url').value = new URLSearchParams(location.search).get('bridge') ?? saved.url ?? $('url').value;
// A bridge serving this page (bridge.mjs --static) is the one to use, unless the link names another.
if (!new URLSearchParams(location.search).has('bridge')) {
  try {
    const status = await (await fetch(`${location.origin}/status`)).json();
    if (typeof status?.ready === 'boolean') { $('url').value = location.origin; }
  } catch {
    // Not served by a bridge.
  }
}
// A link can carry the token after #token=, which browsers don't send to servers; it's taken off the address.
const linked = new URLSearchParams(location.hash.slice(1)).get('token');
$('token').value = linked ?? saved.token ?? '';
if (linked) { window.history.replaceState(null, '', location.pathname + location.search); }

$('connect').addEventListener('click', async () => {
  const url = $('url').value.trim().replace(/\/+$/, '');
  token = $('token').value.trim();
  const connection = $('connection');
  bridge = null;
  thinking?.abort();
  thinking = null;
  follow();
  // KataGo loads its model before answering; wait for it.
  for (let tries = 0; tries < 120; tries++) {
    try {
      const status = await (await fetch(`${url}/status`)).json();
      if (status.error) { connection.textContent = `The bridge is up, but ${status.error}.`; return; }
      if (status.token && !token) { connection.textContent = 'This bridge needs its token.'; return; }
      if (status.ready) {
        if (status.token) {
          const check = await fetch(`${url}/query`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ action: 'query_version' }) });
          if (check.status === 401) { connection.textContent = "That token isn't the bridge's."; return; }
        }
        bridge = url;
        for (const option of $('strength').options) { option.disabled = option.value !== '' && !status.human; }
        if (!status.human && $('strength').value) {
          $('strength').value = '';
          write("This bridge has no human network, so KataGo plays at full strength.");
        }
        localStorage.setItem('goban-katago-bridge', JSON.stringify({ url, token }));
        connection.textContent = `Connected to KataGo ${status.version}.`;
        write(`Connected to KataGo ${status.version} at ${url}.`);
        follow();
        if (kataGoToMove()) { kataGoMove(); }
        return;
      }
      connection.textContent = 'KataGo is loading its model…';
    } catch {
      connection.textContent = `No bridge at ${url}. Is bridge.mjs running, or the machine starting?`;
      return;
    }
    await new Promise(resolve => { setTimeout(resolve, 1000); });
  }
});

// Board settings, through configure; the mode switch lets you review the game and try variations.
await mountControls($('side'), board, { game: false });
follow();
