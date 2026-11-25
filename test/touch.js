const context = await page.context().browser().newContext({ viewport: { width: 390, height: 840 }, hasTouch: true, isMobile: true });
try {
  const mobile = await context.newPage();
  await mobile.goto('http://127.0.0.1:8768/test/fixture.html');
  await mobile.evaluate(async () => {
    const { createBoard, newGame } = await import('../src/index.mjs');
    window.board = await createBoard(document.querySelector('main'), { game: newGame({ size: 9 }) });
  });
  const surface = mobile.getByRole('application');
  const { width, height } = await surface.boundingBox();
  await surface.tap({ position: { x: width * 0.5, y: height * 0.5 } });
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- The state as plain JSON data, as it would be sent.
  const state = await mobile.evaluate(() => JSON.parse(JSON.stringify(window.board.state)));
  if (state.moveNumber !== 1 || state.lastMove.point.x !== 4 || state.lastMove.point.y !== 4) {
    throw new Error('One tap must play the centre exactly once');
  }
} finally {
  await context.close();
}
return 'Touch play passed';
