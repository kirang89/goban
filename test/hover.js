await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const board = await createBoard(host, { onIntersection() {} });
  const canvas = host.querySelector('canvas');
  // Synthetic pointer events don't bubble, so send them to the element that takes input.
  const surface = host.querySelector('[role="application"]');
  const at = { x: 9, y: 9 };
  const frame = { size: 19, stones: [{ x: 8, y: 9, color: 'white' }], preview: 'black', marks: [{ at, kind: 'label', text: 'A' }] };
  const capture = () => canvas.toDataURL();
  const hover = fraction => {
    const rect = canvas.getBoundingClientRect();
    surface.dispatchEvent(new PointerEvent('pointermove', {
      clientX: rect.left + rect.width * fraction, clientY: rect.top + rect.height * 0.492, pointerType: 'mouse',
    }));
  };
  const leave = () => surface.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  try {
    board.render(frame);
    const before = capture();
    hover(0.5);
    const preview = capture();
    if (preview === before) return 'Missing hover preview';
    hover(0.594);
    hover(0.5);
    if (capture() !== preview) return 'Hover changed the marks or left a stale preview';
    leave();
    if (capture() !== before) return 'Leaving the board did not restore the position';
    hover(0.5);
    board.render({ size: 19 });
    leave();
    const empty = capture();
    board.render({ size: 9 });
    board.render({ size: 19 });
    if (capture() !== empty || empty === before) return 'Replacing the frame left stale stones or marks';

    // A new frame, such as the opponent's reply, keeps the preview under a still pointer.
    const reply = { ...frame, stones: [...frame.stones, { x: 0, y: 0, color: 'black' }] };
    board.render(frame);
    hover(0.5);
    board.render(reply);
    const kept = capture();
    leave();
    board.render(reply);
    hover(0.5);
    if (capture() !== kept) return 'A new frame dropped the preview under the pointer';

    // Playing at the hovered point replaces the preview with the stone.
    leave();
    board.render(frame);
    hover(0.5);
    const played = { ...frame, stones: [...frame.stones, { x: 9, y: 9, color: 'black' }] };
    board.render(played);
    const underPointer = capture();
    leave();
    board.render(played);
    if (underPointer !== capture()) return 'The preview stone stayed over the stone just played';

    // Touch has no hover, so it never leaves a preview stone behind.
    leave();
    const untouched = capture();
    surface.dispatchEvent(new PointerEvent('pointermove', {
      clientX: canvas.getBoundingClientRect().left + canvas.getBoundingClientRect().width * 0.5,
      clientY: canvas.getBoundingClientRect().top + canvas.getBoundingClientRect().height * 0.492, pointerType: 'touch',
    }));
    if (capture() !== untouched) return 'A touch move drew a preview stone';

    // An explicit mark on the last move replaces the last-move circle.
    const stone = { x: 9, y: 9, color: 'black' };
    board.render({ size: 19, stones: [stone], marks: [{ at: stone, kind: 'label', text: 'A' }] });
    const labelled = capture();
    board.render({ size: 19, stones: [stone], marks: [{ at: stone, kind: 'label', text: 'A' }], lastMove: stone });
    if (capture() !== labelled) return 'The last-move circle was drawn under an explicit mark';
    return 'ok';
  } finally {
    board.destroy();
  }
});
if (result !== 'ok') throw new Error(result);
return 'Hover, marks, scene invalidation, preview across frames, touch, and last-move precedence passed';
