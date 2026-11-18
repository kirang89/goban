const context = await page.context().browser().newContext({ viewport: { width: 390, height: 840 }, hasTouch: true, isMobile: true });
try {
  const mobile = await context.newPage();
  await mobile.goto('http://127.0.0.1:8768/test/fixture.html');
  await mobile.evaluate(() => window.check());
  const canvas = mobile.getByRole('application');
  const {width, height} = await canvas.boundingBox();
  await canvas.tap({ position: { x: width * 0.5, y: height * 0.5 } });
  const points = await mobile.evaluate(() => window.points);
  if (points.length !== 1 || points[0].x !== 4 || points[0].y !== 4) {
    throw new Error('One tap must report the occupied center exactly once');
  }
} finally {
  await context.close();
}
return 'Touch selection passed';
