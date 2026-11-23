import { createBoard, type Action, type ActionResult, type BoardState, type ChangeEvent } from '../src/index.mjs';
import { createGame, IllegalMoveError } from '../src/game.mjs';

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

const game = createGame({ size: 9 });
const state = game.play({ x: 1, y: 0 });
// @ts-expect-error Snapshots cannot expose writable captures.
state.captures.black = 10;
// @ts-expect-error Snapshot stones are immutable.
state.stones[0].x = 2;
// @ts-expect-error Passing is a separate operation.
game.play(null);
const error = new IllegalMoveError('ko');
// @ts-expect-error Reasons are a closed union.
const invalid: typeof error.reason = 'bad move';
