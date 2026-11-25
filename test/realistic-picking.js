// In both realistic views, a click on the spot where an intersection is drawn must report that
// intersection. The keyboard focus box is drawn on the overlay at the projected position, so
// the test finds where the board draws each point by looking for the box, then clicks there.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard, newGame } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  host.style.maxWidth = '640px';
  const board = await createBoard(host, { style: 'realistic' });
  const lastPlayed = () => board.state.lastMove?.point ?? null;
  const surface = host.querySelector('[role="application"]');
  const key = k => surface.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const failures = [];
  try {
    for (const view of ['top', 'seated']) {
      if ((await board.configure({ view })).view !== view) { return `Could not switch to ${view}`; }
      // Each view starts from an empty board, since every click plays a stone.
      board.show(newGame());
      // The renderer sizes its canvases on its first frames.
      await new Promise(r => { setTimeout(r, 300); });
      const overlay = host.querySelectorAll('canvas')[1];
      // Find the centre of the focus box's light inner stroke, in CSS pixels.
      const focusCentre = () => {
        const ctx = overlay.getContext('2d');
        const { data, width, height } = ctx.getImageData(0, 0, overlay.width, overlay.height);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            if (data[i + 3] > 200 && data[i] > 240 && data[i + 1] > 210 && data[i + 1] < 240 && data[i + 2] > 140 && data[i + 2] < 190) {
              x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
            }
          }
        }
        if (x0 === Infinity) { return null; }
        const r = overlay.getBoundingClientRect();
        return { x: r.left + (x0 + x1 + 1) / 2 * r.width / width, y: r.top + (y0 + y1 + 1) / 2 * r.height / height };
      };
      surface.focus();
      // Focus starts at the centre on the first key; walk it to each target.
      let at = null;
      for (const target of [{ x: 0, y: 0 }, { x: 18, y: 0 }, { x: 0, y: 18 }, { x: 18, y: 18 }, { x: 9, y: 9 }, { x: 3, y: 15 }, { x: 16, y: 2 }]) {
        if (!at) { key('ArrowRight'); key('ArrowLeft'); at = { x: 9, y: 9 }; }
        while (at.x < target.x) { key('ArrowRight'); at.x++; }
        while (at.x > target.x) { key('ArrowLeft'); at.x--; }
        while (at.y < target.y) { key('ArrowDown'); at.y++; }
        while (at.y > target.y) { key('ArrowUp'); at.y--; }
        const centre = focusCentre();
        if (!centre) { failures.push(`${view}: no focus box at ${target.x},${target.y}`); continue; }
        const before = board.state.moveNumber;
        surface.dispatchEvent(new MouseEvent('click', { clientX: centre.x, clientY: centre.y, bubbles: true }));
        const got = board.state.moveNumber > before ? lastPlayed() : null;
        if (got?.x !== target.x || got?.y !== target.y) { failures.push(`${view}: clicked ${target.x},${target.y}, got ${got ? `${got.x},${got.y}` : 'nothing'}`); }
      }
      surface.blur();
    }
  } finally {
    board.destroy();
  }
  return failures.length ? failures.join('; ') : 'ok';
});
if (result !== 'ok') { throw new Error(result); }
return 'Clicks land on the drawn intersection at corners and inside, in the top and seated views';
