import { createBoard, type Action, type ActionResult, type BoardState, type ChangeEvent } from '../src/index.mjs';

// People: create a board; it drives itself.
const board = await createBoard(document.createElement('div'));
await createBoard(document.createElement('div'), { size: 13, label: 'Club game', style: 'realistic', view: 'seated', coordinates: false, background: 'light' });
// @ts-expect-error Sizes are 9, 13 and 19.
await createBoard(document.createElement('div'), { size: 15 });
// @ts-expect-error Backgrounds are a closed set.
await createBoard(document.createElement('div'), { background: '#222' });
// @ts-expect-error The board drives itself: there is no click callback.
await createBoard(document.createElement('div'), { onIntersection() {} });
// @ts-expect-error Stats are set through configure only.
await createBoard(document.createElement('div'), { stats: true });
// Modes and navigation.
await createBoard(document.createElement('div'), { mode: 'review', navigation: false });
// @ts-expect-error Modes are play and review.
await createBoard(document.createElement('div'), { mode: 'edit' });
// @ts-expect-error Navigation is on or off.
await createBoard(document.createElement('div'), { navigation: 'hidden' });
// @ts-expect-error Sound is set through configure only.
await createBoard(document.createElement('div'), { sound: true });

// Agents: read, act, and follow changes.
const snapshot: BoardState = board.getState();
const nextColor: 'black' | 'white' = snapshot.next;
// @ts-expect-error Snapshots are read-only.
snapshot.moveNumber = 3;
const actions: Action[] = [
  { type: 'play', at: { x: 3, y: 3 } }, { type: 'pass' }, { type: 'newGame', size: 9 }, { type: 'previous' },
  { type: 'next' }, { type: 'goTo', node: 0 }, { type: 'mark', at: { x: 1, y: 1 }, kind: 'triangle' },
  { type: 'label', at: { x: 2, y: 2 }, text: 'A' }, { type: 'unmark', at: { x: 1, y: 1 } },
  { type: 'comment', text: 'Good shape' }, { type: 'loadSgf', text: '(;GM[1]SZ[9])' }, { type: 'saveSgf' },
];
for (const action of actions) {
  const result: ActionResult = board.act(action);
  if (!result.ok) {
    const reason: string = result.error;
  }
}
// Game end and scoring.
board.act({ type: 'newGame', size: 9, rules: 'chinese', komi: 7.5 });
board.act({ type: 'resign' });
board.act({ type: 'toggleDead', at: { x: 0, y: 0 } });
board.act({ type: 'acceptScore' });
board.act({ type: 'resumePlay' });
const phase: 'play' | 'scoring' | 'ended' = snapshot.phase;
const rules: 'japanese' | 'chinese' = snapshot.rules;
const komi: number = snapshot.komi;
const blackPoints: number | null | undefined = snapshot.score?.black;
const result: string | undefined = snapshot.score?.result;
// @ts-expect-error Rules are a closed set.
board.act({ type: 'newGame', rules: 'ing' });
// @ts-expect-error toggleDead needs a point.
board.act({ type: 'toggleDead' });
// @ts-expect-error Labels need text.
board.act({ type: 'label', at: { x: 0, y: 0 } });
// @ts-expect-error Marks are a closed set.
board.act({ type: 'mark', at: { x: 0, y: 0 }, kind: 'star' });
const stop: () => void = board.onChange((event: ChangeEvent) => {
  const source: 'user' | 'api' = event.source;
  if (event.action.type === 'undo' || event.action.type === 'redo') return;
});
// @ts-expect-error Undo and redo aren't public actions.
board.act({ type: 'undo' });
stop();

const settings = await board.configure({ background: 'light', stats: true });
const statsOn: boolean = settings.stats;
const shown: { mode: 'play' | 'review'; navigation: boolean; sound: boolean } = await board.configure({ mode: 'review', navigation: false, sound: true });
// @ts-expect-error Modes are play and review.
board.configure({ mode: 'edit' });
// @ts-expect-error Sound is on or off.
board.configure({ sound: 'loud' });
// @ts-expect-error Mode is set through configure; the board has no mode property.
board.mode;
// @ts-expect-error There is no stats property on the board; configure reports it.
board.stats;
// @ts-expect-error Frames are gone: the board decides what to draw.
board.render({ size: 19 });
board.destroy();

// The game core: values and pure functions.
import {
  apply, newGame, openSgf, play, saveSgf, markGroup, goToMove, setMode,
  type Game, type GoError, type Result, type MoveId, type Score,
} from '../src/game.mjs';
const game: Game = newGame({ size: 9, rules: 'chinese', komi: 7.5, mode: 'review' });
// @ts-expect-error Sizes are 9, 13 and 19.
newGame({ size: 15 });
// @ts-expect-error Modes are play and review.
newGame({ mode: 'edit' });
// @ts-expect-error Games are read-only.
game.komi = 3;
// @ts-expect-error Stones are read-only.
game.stones[0].x = 2;
const played: Result = play(game, { x: 3, y: 3 });
if (played.ok) {
  const next: Game = played.game;
  const id: MoveId = next.move.id;
  goToMove(next, id);
} else {
  const error: GoError = played.error;
  if (error.code === 'ko') { const where: { x: number; y: number } = error.point; }
  if (error.code === 'invalid-sgf') { const position: number = error.at; }
  // @ts-expect-error Codes are a closed union.
  if (error.code === 'out-of-bounds') {}
}
// @ts-expect-error Passing is a separate function.
play(game, null);
const score: Score | null = game.score;
const status: 'alive' | 'dead' | 'seki' | undefined = score?.groups[0]?.status;
markGroup(game, { x: 0, y: 0 }, 'seki');
// @ts-expect-error Statuses are alive, dead and seki.
markGroup(game, { x: 0, y: 0 }, 'neutral');
apply(game, { type: 'markGroup', point: { x: 0, y: 0 }, status: 'dead' });
apply(game, { type: 'openSgf', text: '(;GM[1])' });
// @ts-expect-error Undo isn't a game function: keep the earlier value instead.
apply(game, { type: 'undo' });
const opened: Result = openSgf(new Uint8Array(), { mode: 'play' });
const text: string = saveSgf(game);
setMode(game, 'play');
