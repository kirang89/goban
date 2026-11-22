await page.goto('http://127.0.0.1:8768/test/fixture.html');
await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const before = Object.assign(document.createElement('button'), { textContent: 'Before' });
  const after = Object.assign(document.createElement('button'), { textContent: 'After' });
  host.before(before);
  host.after(after);
  // A tall page, so unhandled arrow keys would scroll it.
  document.body.append(Object.assign(document.createElement('div'), { style: 'height: 3000px' }));
  window.unhandledKeys = [];
  addEventListener('keydown', event => { if (!event.defaultPrevented) window.unhandledKeys.push(event.key); });
  window.points = [];
  window.board = await createBoard(host, { label: 'Keyboard board', onIntersection: point => window.points.push(point) });
  window.board.render({ size: 9, stones: [{ x: 4, y: 4, color: 'black' }] });
  before.focus();
});
const board = page.getByRole('group', { name: 'Keyboard board' });
const capture = () => board.locator('canvas').evaluate(canvas => canvas.toDataURL());
const status = () => board.getByRole('status').textContent();
const resting = await capture();
try {
  await page.keyboard.press('Tab');
  if (await page.evaluate(() => document.activeElement?.getAttribute('role')) !== 'application') {
    throw new Error('Tab does not reach the board');
  }
  await page.keyboard.press('ArrowRight');
  if (await capture() === resting) throw new Error('Arrow keys do not draw a focus box');
  if (await status() !== 'F5, empty') throw new Error(`Focus is not announced: "${await status()}"`);
  await page.keyboard.press('ArrowLeft');
  if (await status() !== 'E5, black') throw new Error('Occupied focus is not announced');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400); // scrolling is smooth, so give it time to start
  if (await page.evaluate(() => scrollY) !== 0) throw new Error('Arrow keys scrolled the page');
  if (await page.evaluate(() => window.unhandledKeys.some(key => key.startsWith('Arrow')))) {
    throw new Error('The board did not claim its arrow keys');
  }
  await page.keyboard.press('Enter');
  if (await page.evaluate(() => JSON.stringify(window.points)) !== '[{"x":4,"y":6}]') throw new Error('Enter did not select the focused point');
  await page.keyboard.press('Tab');
  if (await page.evaluate(() => document.activeElement?.textContent) !== 'After') throw new Error('Tab did not leave the board');
  if (await capture() !== resting) throw new Error('The focus box stayed after leaving the board');
  if (await status() !== '') throw new Error('Status kept the old focus after leaving the board');
} finally {
  await page.evaluate(() => window.board.destroy());
}
return 'Tab, focus box, announcements, no page scroll, Enter, and leaving the board passed';
