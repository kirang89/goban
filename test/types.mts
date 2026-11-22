import { createBoard, type Frame } from '../src/index.mjs';
import { createGame, IllegalMoveError } from '../src/game.mjs';

const board = await createBoard(document.createElement('div'), {
  coordinates: true,
  background: 'transparent',
  onIntersection({ x, y }) {
    const frame: Frame = {
      size: 19,
      stones: [{ x, y, color: 'black' }],
      marks: [{ at: { x, y }, kind: 'label', text: '1' }],
      preview: 'white',
    };
    board.render(frame);
  },
});

board.render({ size: 13, interactive: false, background: 'light' });
// @ts-expect-error Mount accepts only the supported background modes.
await createBoard(document.createElement('div'), { background: '#222' });
// @ts-expect-error Redraw accepts the same modes as mount.
board.render({ size: 19, background: 'black' });
// @ts-expect-error v1 supports 9, 13, and 19 only.
board.render({ size: 15 });
// @ts-expect-error Labels require text.
board.render({ size: 9, marks: [{ at: { x: 0, y: 0 }, kind: 'label' }] });
const settings = await board.configure({ stats: true });
const statsOn: boolean = settings.stats;
// @ts-expect-error Stats are set through configure only.
await createBoard(document.createElement('div'), { stats: true });
// @ts-expect-error There is no stats property on the board; configure reports it.
board.stats;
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
