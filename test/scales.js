await page.goto('http://127.0.0.1:8768/examples/scales.html');
await page.getByRole('heading', { name: 'Board at different sizes' }).waitFor({ timeout: 3000 });
const boards = page.locator('main canvas');
await boards.nth(3).waitFor();
const original = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
try {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => [...document.querySelectorAll('main canvas')].every(canvas =>
      canvas.width === Math.min(1432, Math.round(canvas.clientWidth * devicePixelRatio))));
    const sizes = await boards.evaluateAll(canvases => canvases.map(canvas => canvas.clientWidth));
    const expected = width === 1440 ? '180,300,480,700' : '180,300,358,358';
    if (sizes.join() !== expected) {
      throw new Error(`Unexpected board widths at ${width}px: ${sizes}`);
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('Comparison page overflows');
  }
  await page.getByRole('combobox', { name: 'Background' }).selectOption('light');
  const corners = await boards.evaluateAll(canvases => canvases.map(canvas =>
    [...canvas.getContext('2d').getImageData(0, 0, 1, 1).data].join()));
  if (corners.some(rgb => rgb !== '247,246,242,255')) throw new Error('Not all boards changed background');
} finally {
  await page.setViewportSize(original);
}
return 'Four sizes scale without overflow and share the background control';
