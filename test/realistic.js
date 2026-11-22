await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const points = [];
  const frame = { size: 19, stones: [{ x: 3, y: 3, color: 'black' }], preview: 'white' };
  const board = await createBoard(host, { onIntersection: point => points.push(point), style: 'realistic' });
  try {
    if (board.style !== 'realistic' || board.view !== 'top') return `Expected realistic/top, got ${board.style}/${board.view}`;
    board.render(frame);
    const surface = host.querySelector('[role="application"]');
    const rect = surface.getBoundingClientRect();
    surface.dispatchEvent(new MouseEvent('click', { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height * 0.494, bubbles: true }));
    if (JSON.stringify(points.at(-1)) !== '{"x":9,"y":9}') return `Top view centre click gave ${JSON.stringify(points.at(-1))}`;
    surface.dispatchEvent(new MouseEvent('click', { clientX: rect.left + 3, clientY: rect.top + rect.height / 2, bubbles: true }));
    if (points.length !== 1) return 'A click on the table margin reported an intersection';

    // Switching keeps the frame and keyboard focus; classic pixels survive a round trip.
    surface.focus();
    if (await board.setStyle('classic') !== 'classic') return 'Could not switch to classic';
    const classic = host.querySelector('canvas').toDataURL();
    if (await board.setStyle('realistic', { view: 'seated' }) !== 'realistic' || board.view !== 'seated') return 'Could not switch to seated';
    if (document.activeElement !== surface) return 'Switching style lost keyboard focus';
    if (host.querySelectorAll('canvas').length !== 2) return 'Realistic boards draw a WebGL canvas and an overlay';
    const gl = host.querySelector('canvas').getContext('webgl2');
    await board.setStyle('classic');
    if (!gl.isContextLost()) return 'Switching away did not release the WebGL context';
    if (host.querySelector('canvas').toDataURL() !== classic) return 'The classic picture changed after a round trip';
    if (host.querySelectorAll('canvas').length !== 1) return 'Switching left an old canvas behind';
  } finally {
    board.destroy();
  }

  // Without WebGL2 the realistic style falls back to classic.
  const getContext = HTMLCanvasElement.prototype.getContext;
  const warn = console.warn;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    return type === 'webgl2' ? null : getContext.call(this, type, ...rest);
  };
  console.warn = () => {};
  try {
    const fallback = await createBoard(host, { style: 'realistic' });
    const style = fallback.style;
    fallback.render({ size: 9 });
    fallback.destroy();
    if (style !== 'classic') return 'Realistic style did not fall back to classic without WebGL2';
  } finally {
    HTMLCanvasElement.prototype.getContext = getContext;
    console.warn = warn;
  }
  return 'ok';
});
if (result !== 'ok') throw new Error(result);
return 'Realistic style: picking, margin clicks, switching with focus and context release, classic round trip, and fallback passed';
