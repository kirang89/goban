const browser = page.context().browser();
for (const { viewport, dpr, hd } of [
  { viewport: { width: 1440, height: 1000 }, dpr: 2, hd: true },
  { viewport: { width: 390, height: 844 }, dpr: 3, hd: false },
]) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  try {
    const tab = await context.newPage();
    const requests = [];
    tab.on('request', request => requests.push(request.url()));
    await tab.goto('http://127.0.0.1:8768/examples/board.html');
    const canvas = tab.locator('[role="application"] canvas').first();
    await canvas.waitFor();
    // Sharp stones load when a stone is drawn at a size that needs them, so play one.
    const surface = tab.getByRole('application');
    const box = await surface.boundingBox();
    await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
    const [backingWidth, expected] = await canvas.evaluate(element => [element.width, Math.min(2048, Math.round(element.clientWidth * devicePixelRatio))]);
    if (backingWidth !== expected) { throw new Error(`Expected ${expected} backing pixels, got ${backingWidth}`); }
    if (hd) { await tab.waitForFunction(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/stones-hd.mjs'))); }
    if (requests.some(url => url.endsWith('/stones-hd.mjs')) !== hd) { throw new Error('Unexpected high-resolution asset loading'); }
    if (hd) {
      // Once the sharp stones arrive, the board must redraw with them.
      await tab.goto('http://127.0.0.1:8768/test/fixture.html');
      const swapped = await tab.evaluate(async () => {
        const { createBoard, newGame, play } = await import('../src/index.mjs');
        const host = document.querySelector('main');
        host.style.maxWidth = '1000px';
        const board = await createBoard(host, { game: newGame({ size: 9 }) });
        board.show(play(board.state, { x: 4, y: 4 }).game);
        board.show(play(board.state, { x: 5, y: 4 }).game);
        const canvas = host.querySelector('canvas');
        const first = canvas.toDataURL();
        for (let i = 0; i < 100 && canvas.toDataURL() === first; i++) { await new Promise(r => { setTimeout(r, 50); }); }
        const swapped = canvas.toDataURL() !== first;
        board.destroy();
        return swapped;
      });
      if (!swapped) { throw new Error('High-resolution stones loaded but the board never showed them'); }
    }
  } finally {
    await context.close();
  }
}
return 'Retina desktop and 3× phone render at native resolution; HD stones load only on desktop in this comparison and replace the low-resolution ones';
