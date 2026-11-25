await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard, newGame, play } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const board = await createBoard(host, { game: newGame({ mode: 'review' }), label: 'Hover board' });
  const move = (x, y) => board.show(play(board.state, { x, y }).game);
  const canvas = host.querySelector('canvas');
  // Synthetic pointer events don't bubble, so send them to the element that takes input.
  const surface = host.querySelector('[role="application"]');
  const capture = () => canvas.toDataURL();
  const hover = (fraction, pointerType = 'mouse') => {
    const rect = canvas.getBoundingClientRect();
    surface.dispatchEvent(new PointerEvent('pointermove', {
      clientX: rect.left + rect.width * fraction, clientY: rect.top + rect.height * 0.492, pointerType,
    }));
  };
  const leave = () => surface.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  const tool = name => { const radio = host.querySelector(`input[aria-label="${name}"]`); radio.checked = true; radio.dispatchEvent(new Event('change')); };
  try {
    move(8, 9);
    const before = capture();
    hover(0.5);
    const preview = capture();
    if (preview === before) { return 'Missing hover preview'; }
    hover(0.594);
    hover(0.5);
    if (capture() !== preview) { return 'Hover changed the board or left a stale preview'; }
    leave();
    if (capture() !== before) { return 'Leaving the board did not restore the position'; }

    // The opponent's reply, made by code, keeps the preview under a still pointer.
    hover(0.5);
    move(0, 0);
    const kept = capture();
    leave();
    hover(0.5);
    if (capture() !== kept) { return 'A move elsewhere dropped the preview under the pointer'; }

    // Playing at the hovered point replaces the preview with the stone.
    move(9, 9);
    const underPointer = capture();
    leave();
    if (underPointer !== capture()) { return 'The preview stone stayed over the stone just played'; }

    // Touch has no hover, so it never leaves a preview stone behind.
    const untouched = capture();
    hover(0.3, 'touch');
    if (capture() !== untouched) { return 'A touch move drew a preview stone'; }

    // Mark tools don't preview a stone.
    tool('Triangle');
    hover(0.3);
    if (capture() !== untouched) { return 'A mark tool drew a preview stone'; }
    leave();
    return 'ok';
  } finally {
    board.destroy();
  }
});
if (result !== 'ok') { throw new Error(result); }
return 'Hover preview, moves under a still pointer, playing at the pointer, touch, and mark tools passed';
