// The board fits any width: in play mode the board and navigation alone; in review mode the
// sidebar beside the board on wide containers and under it on narrow ones; navigation always
// under the board, and nothing wider than the page. Each width is an iframe, so the check
// doesn't depend on the test browser's window size.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
// One width and mode per evaluation, so no single step runs long.
const failures = [];
for (const [width, beside] of [[1440, true], [1024, true], [760, false], [390, false]]) {
  for (const mode of ['play', 'review']) {
    failures.push(...await page.evaluate(async ([width, beside, mode]) => {
      const failures = [];
      const frame = document.createElement('iframe');
      frame.style.cssText = `width:${width}px;height:1200px;border:0;display:block`;
      frame.src = './fixture.html';
      document.body.append(frame);
      await new Promise(resolve => { frame.addEventListener('load', resolve, { once: true }); });
      const doc = frame.contentDocument;
      doc.querySelector('main').style.maxWidth = 'none';
      const { createBoard, newGame } = await import('../src/index.mjs');
      const board = await createBoard(doc.querySelector('main'), { game: newGame({ mode }) });
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page with the rest of this function; it can't move out.
      const box = el => el.getBoundingClientRect();
      const surface = box(doc.querySelector('[role="application"]'));
      const steps = box(doc.querySelector('.goban-steps'));
      const canvas = box(doc.querySelector('[role="application"] canvas'));
      const side = doc.querySelector('.goban-side');
      const overflow = doc.documentElement.scrollWidth - frame.contentWindow.innerWidth;
      const where = `${width}px ${mode}`;
      if (overflow > 0) { failures.push(`${where} overflows by ${overflow}px`); }
      if (mode === 'play') {
        if (side.getClientRects().length) { failures.push(`${where}: play mode shows the sidebar`); }
        if (surface.width < width - 40) { failures.push(`${where}: the board doesn't use the width it has`); }
      } else {
        const sideBox = box(side);
        if (beside ? sideBox.left < surface.right - 1 : sideBox.top < steps.bottom - 1) { failures.push(`${where}: the sidebar should be ${beside ? 'beside' : 'under'} the board`); }
      }
      if (steps.top < surface.bottom - 1) { failures.push(`${where}: navigation is not under the board`); }
      if (canvas.width > surface.width + 1) { failures.push(`${where}: the board is wider than its place`); }
      board.destroy();
      frame.remove();
      return failures;
    }, [width, beside, mode]));
  }
}
const result = failures.length ? failures.join('; ') : 'ok';
if (result !== 'ok') { throw new Error(result); }
return 'Layout fits at 1440, 1024, 760 and 390 px in both modes, with the review sidebar beside or under the board as space allows';
