await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  // Count live size observers and pixel-density listeners. Patch before the module loads.
  const live = new Set();
  const NativeObserver = window.ResizeObserver;
  window.ResizeObserver = class extends NativeObserver {
    observe(...args) { live.add(this); return super.observe(...args); }
    disconnect() { live.delete(this); return super.disconnect(); }
  };
  const density = [];
  const add = MediaQueryList.prototype.addEventListener;
  MediaQueryList.prototype.addEventListener = function (type, listener, options) {
    if (this.media.includes('resolution')) { density.push(options?.signal); }
    return add.call(this, type, listener, options);
  };
  const armed = () => density.filter(signal => !signal?.aborted).length;
  try {
    const { createBoard, newGame, play } = await import('../src/index.mjs');
    const host = document.querySelector('main');
    const boards = [];
    for (const size of [9, 13, 19]) {
      const board = await createBoard(host, { game: newGame({ size }) });
      board.show(play(board.state, { x: 0, y: 0 }).game);
      boards.push(board);
    }
    if (live.size !== 3) { return `Expected each board to watch its size, found ${live.size} observers`; }
    if (armed() < 3) { return `Expected each board to watch the pixel density, found ${armed()} listeners`; }
    for (const board of boards) { board.destroy(); }
    if (host.children.length) { return 'Destroy left DOM behind'; }
    if (live.size) { return `${live.size} size observers still running after destroy`; }
    if (armed()) { return `${armed()} pixel-density listeners still armed after destroy`; }
    return 'ok';
  } finally {
    window.ResizeObserver = NativeObserver;
    MediaQueryList.prototype.addEventListener = add;
  }
});
if (result !== 'ok') { throw new Error(result); }
return 'Boards watch size and pixel density while mounted and release both on destroy';
