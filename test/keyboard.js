await page.goto('http://127.0.0.1:8768/test/fixture.html');
await page.evaluate(async () => {
  const { createBoard, newGame, play } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const before = Object.assign(document.createElement('button'), { textContent: 'Before' });
  host.before(before);
  // A tall page, so unhandled arrow keys would scroll it.
  document.body.append(Object.assign(document.createElement('div'), { style: 'height: 3000px' }));
  window.unhandledKeys = [];
  addEventListener('keydown', event => { if (!event.defaultPrevented) { window.unhandledKeys.push(event.key); } });
  window.board = await createBoard(host, { game: newGame({ size: 9 }), label: 'Keyboard board' });
  window.board.show(play(window.board.state, { x: 4, y: 4 }).game);
  before.focus();
});
const board = page.getByRole('group', { name: 'Keyboard board' });
const status = () => board.getByRole('status').textContent();
// The focus box is drawn in a light yellow (#ffe5a6) that nothing else on the board uses.
const focusBoxShown = () => board.locator('canvas').first().evaluate(canvas => {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < data.length; i += 4) { if (data[i] > 245 && data[i + 1] > 220 && data[i + 1] < 238 && data[i + 2] > 155 && data[i + 2] < 178) { return true; } }
  return false;
});
try {
  await page.keyboard.press('Tab');
  if (await page.evaluate(() => document.activeElement?.getAttribute('role')) !== 'application') { throw new Error('Tab does not reach the board'); }
  if (await focusBoxShown()) { throw new Error('A focus box showed before any arrow key'); }
  await page.keyboard.press('ArrowRight');
  if (!await focusBoxShown()) { throw new Error('Arrow keys do not draw a focus box'); }
  if (await status() !== 'F5, empty') { throw new Error(`Focus is not announced: "${await status()}"`); }
  await page.keyboard.press('ArrowLeft');
  if (await status() !== 'E5, black') { throw new Error('Occupied focus is not announced'); }
  // Tab may scroll a tall board into view; the arrow keys must not scroll any further.
  const scrolled = await page.evaluate(() => scrollY);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400); // scrolling is smooth, so give it time to start
  if (await page.evaluate(() => scrollY) !== scrolled) { throw new Error('Arrow keys scrolled the page'); }
  if (await page.evaluate(() => window.unhandledKeys.some(key => key.startsWith('Arrow')))) { throw new Error('The board did not claim its arrow keys'); }
  await page.keyboard.press('Enter');
  if (await page.evaluate(() => JSON.stringify(window.board.state.lastMove?.point)) !== '{"x":4,"y":6}') { throw new Error('Enter did not play the focused point'); }
  await page.keyboard.press('Tab');
  if (await page.evaluate(() => document.activeElement?.getAttribute('role')) === 'application') { throw new Error('Tab did not leave the board'); }
  if (await focusBoxShown()) { throw new Error('The focus box stayed after leaving the board'); }
  if (await status() !== '') { throw new Error('Status kept the old focus after leaving the board'); }
} finally {
  await page.evaluate(() => window.board.destroy());
}
return 'Tab, focus box, announcements, no page scroll, Enter plays, and leaving the board passed';
