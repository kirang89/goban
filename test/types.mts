import { createBoard, type Frame } from '../src/index.mjs';

const board = await createBoard(document.createElement('div'), {
  coordinates: true,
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

board.render({ size: 13, interactive: false });
// @ts-expect-error v1 supports 9, 13, and 19 only.
board.render({ size: 15 });
// @ts-expect-error Labels require text.
board.render({ size: 9, marks: [{ at: { x: 0, y: 0 }, kind: 'label' }] });
board.destroy();
