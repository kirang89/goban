await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard, newGame, play } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const board = await createBoard(host, { style: 'realistic', coordinates: true });
  const played = () => board.state.moveNumber;
  try {
    if (board.style !== 'realistic' || board.view !== 'top') { return `Expected realistic/top, got ${board.style}/${board.view}`; }
    board.show(play(board.state, { x: 3, y: 3 }).game);
    const surface = host.querySelector('[role="application"]');
    const rect = surface.getBoundingClientRect();
    surface.dispatchEvent(new MouseEvent('click', { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height * 0.494, bubbles: true }));
    const centre = board.state.lastMove?.point;
    if (JSON.stringify(centre) !== '{"x":9,"y":9}') { return `Top view centre click gave ${JSON.stringify(centre)}`; }
    surface.dispatchEvent(new MouseEvent('click', { clientX: rect.left + 3, clientY: rect.top + rect.height / 2, bubbles: true }));
    if (played() !== 2) { return 'A click on the table margin played a move'; }

    // Switching keeps the frame and keyboard focus; classic pixels survive a round trip.
    surface.focus();
    if ((await board.configure({ style: 'classic' })).style !== 'classic') { return 'Could not switch to classic'; }
    const classic = host.querySelector('canvas').toDataURL();
    const seated = await board.configure({ style: 'realistic', view: 'seated' });
    if (seated.style !== 'realistic' || seated.view !== 'seated' || board.view !== 'seated') { return 'Could not switch to seated'; }
    if (document.activeElement !== surface) { return 'Switching style lost keyboard focus'; }
    if (host.querySelectorAll('canvas').length !== 2) { return 'Realistic boards draw a WebGL canvas and an overlay'; }
    const gl = host.querySelector('canvas').getContext('webgl2');
    await board.configure({ style: 'classic' });
    if (!gl.isContextLost()) { return 'Switching away did not release the WebGL context'; }
    if (host.querySelector('canvas').toDataURL() !== classic) { return 'The classic picture changed after a round trip'; }
    if (host.querySelectorAll('canvas').length !== 1) { return 'Switching left an old canvas behind'; }

    // Coordinates switch in place too, keeping focus, and switching back restores the picture.
    const plain = await board.configure({ coordinates: false });
    if (plain.coordinates || board.coordinates) { return 'Coordinates did not turn off'; }
    if (host.querySelector('canvas').toDataURL() === classic) { return 'Turning coordinates off did not change the picture'; }
    if (document.activeElement !== surface) { return 'Turning coordinates off lost keyboard focus'; }
    await board.configure({ coordinates: true });
    if (host.querySelector('canvas').toDataURL() !== classic) { return 'Coordinates did not come back the same'; }
    let rejected = false;
    try { await board.configure({ coordinates: 'yes' }); } catch { rejected = true; }
    if (!rejected || !board.coordinates) { return 'configure accepted a non-boolean coordinates value'; }

    // The frame-rate readout appears only on realistic boards with stats on.
    await board.configure({ style: 'realistic', view: 'top' });
    if (host.querySelector('.goban-stats')) { return 'Stats showed without being asked for'; }
    const canvas = host.querySelector('canvas');
    await board.configure({ stats: true });
    if (host.querySelector('canvas') !== canvas) { return 'Turning stats on rebuilt the renderer'; }
    await new Promise(r => { setTimeout(r, 600); });
    if (!/fps|idle/.test(host.querySelector('.goban-stats')?.textContent ?? '')) { return 'Stats did not show the frame rate'; }
    await board.configure({ style: 'classic' });
    if (host.querySelector('.goban-stats') || !(await board.configure({})).stats) { return 'Classic should keep the setting but show no readout'; }
    await board.configure({ stats: false });
    // createBoard takes stats too, and settings reads it back.
    const spare = document.createElement('div');
    host.after(spare);
    const withStats = await createBoard(spare, { style: 'realistic', stats: true });
    const shown = spare.querySelector('.goban-stats');
    const reported = withStats.settings.stats;
    withStats.destroy();
    if (!shown || !reported) { spare.remove(); return 'createBoard({ stats: true }) did not show or report stats'; }
    // An option the board doesn't know throws, naming it, instead of doing nothing.
    const unknown = await createBoard(spare, { style: 'realistic', stat: true }).then(() => '', error => error.message);
    const leftBehind = spare.children.length;
    spare.remove();
    if (!/Unknown board option stat\b/.test(unknown)) { return `An unknown option gave: "${unknown}"`; }
    if (leftBehind) { return 'A refused option left DOM behind'; }
  } finally {
    board.destroy();
  }

  // Without WebGL2 the realistic style falls back to classic.
  const getContext = HTMLCanvasElement.prototype.getContext;
  // oxlint-disable-next-line no-console -- Silences the warning the check expects while it forces a failure.
  const warn = console.warn;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    return type === 'webgl2' ? null : getContext.call(this, type, ...rest);
  };
  // oxlint-disable-next-line no-console -- As above.
  console.warn = () => {};
  try {
    const fallback = await createBoard(host, { style: 'realistic' });
    const style = fallback.style;
    fallback.show(newGame({ size: 9 }));
    fallback.destroy();
    if (style !== 'classic') { return 'Realistic style did not fall back to classic without WebGL2'; }
  } finally {
    HTMLCanvasElement.prototype.getContext = getContext;
    // oxlint-disable-next-line no-console -- Puts console.warn back.
    console.warn = warn;
  }
  return 'ok';
});
if (result !== 'ok') { throw new Error(result); }
return 'Realistic style: picking, margin clicks, switching with focus and context release, classic round trip, live coordinates, and fallback passed';
