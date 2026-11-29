import {
  apply, createBoard, goToMove, markGroup, newGame, openSgf, play, saveSgf, setMode,
  type Action, type Board, type BoardSettings, type Game, type GoError, type MoveId, type Result, type Score,
} from '../src/index.mjs';
import * as core from '../src/game.mjs';

// People: create a board; it shows a new game and drives itself.
const board: Board = await createBoard(document.createElement('div'));
await createBoard(document.createElement('div'), {
  game: newGame({ size: 13, rules: 'chinese' }), label: 'Club game', style: 'realistic', view: 'seated', coordinates: false, background: 'light', navigation: false,
});
// @ts-expect-error Size comes from the game.
await createBoard(document.createElement('div'), { size: 9 });
// @ts-expect-error Mode comes from the game.
await createBoard(document.createElement('div'), { mode: 'review' });
// @ts-expect-error Backgrounds are a closed set.
await createBoard(document.createElement('div'), { background: '#222' });
// @ts-expect-error The board drives itself: there is no click callback.
await createBoard(document.createElement('div'), { onIntersection() {} });
await createBoard(document.createElement('div'), { stats: true, sound: true });
// @ts-expect-error Sound is on or off.
await createBoard(document.createElement('div'), { sound: 'loud' });
// @ts-expect-error A game is a value made by newGame or openSgf, not a size.
await createBoard(document.createElement('div'), { game: 9 });

// Values: the board shows one; code reads it and shows another.
const shown: Game = board.state;
// @ts-expect-error The board's game is replaced with show, not assigned.
board.state = newGame();
board.show(newGame({ size: 9 }));
const stop: () => void = board.onChange((state: Game, event) => {
  const source: 'user' | 'api' = event.source;
  const action: Action | undefined = event.action;
});
stop();
const stopRefusals: () => void = board.onRefusal((error: GoError, event) => {
  const code: GoError['code'] = error.code;
  const action: Action = event.action;
});
stopRefusals();
// Controlled: one line.
board.onIntent(action => apply(board.state, action));
board.onIntent(action => { if (action.type === 'play') { board.show(newGame()); } });
board.onIntent(null);
// @ts-expect-error A handler returns a result or nothing, not a game.
board.onIntent(action => board.state);
// @ts-expect-error The old agent API is gone.
board.act({ type: 'pass' });
// @ts-expect-error The old agent API is gone.
board.getState();

const settings: BoardSettings = await board.configure({ background: 'light', stats: true });
const statsOn: boolean = settings.stats;
const parts: { navigation: boolean; sound: boolean } = await board.configure({ navigation: false, sound: true });
// @ts-expect-error Mode is on the game: setMode and show.
board.configure({ mode: 'review' });
// @ts-expect-error Sound is on or off.
board.configure({ sound: 'loud' });
// @ts-expect-error There is no stats property on the board; settings has it.
board.stats;
const readBack: Readonly<BoardSettings> = board.settings;
const soundOn: boolean = readBack.sound;
// @ts-expect-error Settings are read here and changed through configure.
board.settings.sound = true;
// @ts-expect-error Frames are gone: the board decides what to draw.
board.render({ size: 19 });
board.destroy();

// The core loads on its own, and index re-exports the same functions.
const same: typeof core.play = play;

// The game core: values and pure functions.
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
  const id: MoveId = next.current.id;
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
const opened: Result = openSgf(new Uint8Array());
// @ts-expect-error An opened file is a finished record: openSgf has no mode.
openSgf('', { mode: 'play' });
const text: string = saveSgf(game);
setMode(game, 'play');
