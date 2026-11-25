await page.goto('http://127.0.0.1:8768/test/fixture.html');
await page.evaluate(async () => {
  const { createBoard, play } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const board = await createBoard(host, { background: 'light', coordinates: true });
  const canvas = host.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const rgb = (x, y) => ctx.getImageData(x, y, 1, 1).data.slice(0, 3).join(',');
  const isLight = () => ctx.getImageData(0, 0, 1, 1).data[0] > 225;
  if (!isLight()) { throw new Error('Mount did not use the light background'); }
  board.show(play(board.state, { x: 9, y: 9 }).game);
  const center = () => rgb(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2));
  const stone = center();
  const hasGrain = () => {
    const pixels = ctx.getImageData(3, 2, 16, 8).data;
    return new Set(pixels.filter((_, i) => i % 4 === 0)).size > 2;
  };
  if (!hasGrain()) { throw new Error('The light margin needs a visible grain'); }
  await board.configure({ background: 'dark' });
  if (!hasGrain()) { throw new Error('The dark margin needs a visible grain'); }
  if (ctx.getImageData(0, 0, 1, 1).data[0] > 50 || center() !== stone) { throw new Error('Redraw must change the backdrop without changing the stone'); }
  const topMargin = ctx.getImageData(0, 0, canvas.width, Math.floor(canvas.height * 0.03)).data;
  const red = topMargin.filter((_, i) => i % 4 === 0);
  if (!red.some(value => value > 180) || !red.some(value => value < 29)) {
    throw new Error('Charcoal coordinates need both bright lettering and a visible shadow');
  }
  await board.configure({ background: 'light' });
  if (!isLight()) { throw new Error('Switching back did not restore the light background'); }
  const row = Math.floor(canvas.height * 0.25);
  const leftEdge = Array.from({ length: canvas.width }, (_, x) => rgb(x, row)).findIndex(pixel => {
    const [r, g, b] = pixel.split(',').map(Number);
    return r > 120 && g > 70 && r - b > 40;
  });
  if (leftEdge < canvas.width * 0.025 || leftEdge > canvas.width * 0.055) {
    throw new Error('Backdrop must give the coordinates a narrow margin');
  }
  const sample = () => {
    const row = ctx.getImageData(0, 0, canvas.width, Math.floor(canvas.height * 0.025)).data;
    for (let i = 0; i < row.length; i += 4) {
      if (row[i + 3] > 250) { return row[i]; }
    }
    throw new Error('No visible coordinates in the transparent margin');
  };
  for (const [background, lightInk] of [['#181919', true], ['#f6f3ed', false]]) {
    host.style.backgroundColor = background;
    await board.configure({ background: 'transparent' });
    if (ctx.getImageData(0, 0, 1, 1).data[3] !== 0) { throw new Error('Canvas hides the page background'); }
    if ((sample() > 127) !== lightInk) { throw new Error('Coordinate ink does not contrast with the page'); }
  }
  // With no page colours, a dark colour scheme means a dark page.
  host.style.backgroundColor = '';
  document.documentElement.style.colorScheme = 'dark';
  try {
    await board.configure({ background: 'transparent' });
    if (sample() <= 127) { throw new Error('Coordinate ink ignores a dark colour scheme'); }
  } finally {
    document.documentElement.style.colorScheme = '';
  }
  board.destroy();
});
return 'Mount background, redraw, unchanged stone, and tight framing passed';
