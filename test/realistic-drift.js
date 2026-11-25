// A restarted area of the realistic board must converge to the same picture as the rest.
// With too little precision in the running mean, it drifts with the sample count and
// moving the pointer leaves lighter and darker patches. Steps are short so that any
// browser driver's evaluation timeout is fine.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
await page.evaluate(async () => {
  const { createBoard, play } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  // Wide enough for the full 768-sample budget, so leftover noise stays well under the limit.
  host.style.maxWidth = '480px';
  window.board = await createBoard(host, { style: 'realistic' });
  // Black at D16; White to play, so hovering previews a white stone.
  window.board.show(play(window.board.state, { x: 3, y: 3 }).game);
  const canvas = host.querySelector('canvas');
  window.brightness = (fx, fy) => {
    const c = document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    const half = Math.round(canvas.width * 0.012), cx = Math.round(canvas.width * fx), cy = Math.round(canvas.height * fy);
    const data = ctx.getImageData(cx - half, cy - half, half * 2, half * 2).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) { sum += data[i] + data[i + 1] + data[i + 2]; }
    return sum / (data.length / 4 * 3);
  };
});
const settle = async () => {
  for (let i = 0, last = ''; i < 60; i++) {
    await page.waitForTimeout(500);
    const now = await page.evaluate(() => document.querySelector('main canvas').toDataURL());
    if (now === last) { return; }
    last = now;
  }
  throw new Error('The realistic board never finished refining');
};
await settle();
const before = await page.evaluate(() => [window.brightness(0.5, 0.494), window.brightness(0.2, 0.2)]);
for (let i = 0; i < 6; i++) {
  await page.evaluate(() => {
    const surface = document.querySelector('[role="application"]'), r = surface.getBoundingClientRect();
    surface.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width * 0.5, clientY: r.top + r.height * 0.494, pointerType: 'mouse', bubbles: true }));
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => document.querySelector('[role="application"]').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })));
  await page.waitForTimeout(100);
}
await settle();
const after = await page.evaluate(() => [window.brightness(0.5, 0.494), window.brightness(0.2, 0.2)]);
await page.evaluate(() => window.board.destroy());
const shifts = after.map((value, i) => Math.abs(value - before[i]));
if (shifts.some(shift => shift > 1)) {
  throw new Error(`Brightness drifted by ${shifts.map(s => s.toFixed(2)).join(' and ')} levels after restarts`);
}
return `Restarted and untouched areas converge to the same picture (drift ${shifts.map(s => s.toFixed(2)).join(', ')} levels)`;
