await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const board = await createBoard(host, { onIntersection() {} });
  const canvas = host.querySelector('canvas');
  const at = { x: 9, y: 9 };
  const frame = { size: 19, stones: [{ x: 8, y: 9, color: 'white' }], preview: 'black', marks: [{ at, kind: 'label', text: 'A' }] };
  const capture = () => canvas.toDataURL();
  const hover = fraction => {
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new PointerEvent('pointermove', {
      clientX: rect.left + rect.width * fraction, clientY: rect.top + rect.height * 0.492, pointerType: 'mouse',
    }));
  };
  const leave = () => canvas.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  try {
    board.render(frame);
    const before = capture();
    hover(0.5);
    const preview = capture();
    if (preview === before) return 'Missing hover preview';
    hover(0.5746);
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
    return 'ok';
  } finally {
    board.destroy();
  }
});
if (result !== 'ok') throw new Error(result);
return 'Hover, marks, and scene invalidation passed';
