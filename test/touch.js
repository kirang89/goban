const context = await page.context().browser().newContext({ viewport: { width: 390, height: 840 }, hasTouch: true, isMobile: true });
try {
  const mobile = await context.newPage();
  await mobile.goto('http://127.0.0.1:8768/test/fixture.html');
  await mobile.evaluate(async () => {
    const { createBoard } = await import('../src/index.mjs');
    window.board = await createBoard(document.querySelector('main'), { size: 9 });
  });
  const surface = mobile.getByRole('application');
  const { width, height } = await surface.boundingBox();
  await surface.tap({ position: { x: width * 0.5, y: height * 0.5 } });
  const state = await mobile.evaluate(() => window.board.getState());
  if (state.moveNumber !== 1 || state.lastMove.point.x !== 4 || state.lastMove.point.y !== 4) {
    throw new Error('One tap must play the centre exactly once');
  }
} finally {
  await context.close();
}
return 'Touch play passed';
