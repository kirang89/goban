await page.goto('http://127.0.0.1:8768/examples/scales.html');
await page.getByRole('radiogroup', { name: 'Background' }).waitFor({ timeout: 5000 });
const boards = page.locator('main canvas');
await boards.nth(3).waitFor();
const original = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
try {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => [...document.querySelectorAll('main canvas')].every(canvas =>
      canvas.width === Math.min(2048, Math.round(canvas.clientWidth * devicePixelRatio))));
    const sizes = await boards.evaluateAll(canvases => canvases.map(canvas => canvas.clientWidth));
    const expected = width === 1440 ? '180,300,480,700' : '180,300,358,358';
    if (sizes.join() !== expected) {
      throw new Error(`Unexpected board widths at ${width}px: ${sizes}`);
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('Comparison page overflows');
  }
  await page.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name: 'Light' }).check();
  const corners = await boards.evaluateAll(canvases => canvases.map(canvas =>
    canvas.getContext('2d').getImageData(0, 0, 1, 1).data[0]));
  if (corners.some(red => red < 225)) throw new Error('Not all boards changed background');
} finally {
  await page.setViewportSize(original);
}
return 'Four sizes scale without overflow and share the background control';
