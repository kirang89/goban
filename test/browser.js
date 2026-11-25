// Mounting, clicks that play, the margin, refused moves, mark tools, and cleanup.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
const setup = await page.evaluate(async () => {
  const { createBoard, newGame } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const first = await createBoard(host, { game: newGame({ size: 9 }) });
  first.destroy();
  if (host.children.length) { return 'Destroy left DOM behind'; }
  // Review mode, for the mark tools.
  window.board = await createBoard(host, { game: newGame({ size: 9, mode: 'review' }), label: 'Test Go board' });
  return 'ok';
});
if (setup !== 'ok') { throw new Error(setup); }
const group = page.getByRole('group', { name: 'Test Go board' });
const surface = group.getByRole('application');
const box = await surface.boundingBox();
const last = () => page.evaluate(() => JSON.stringify(window.board.state.lastMove?.point ?? null));
const moves = () => page.evaluate(() => window.board.state.moveNumber);
const marks = () => page.evaluate(() => JSON.stringify(window.board.state.current.marks));
try {
  await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
  if (await last() !== '{"x":4,"y":4}') { throw new Error('A click on the centre did not play there'); }
  await surface.click({ position: { x: box.width * 0.015, y: box.height / 2 } });
  if (await moves() !== 1) { throw new Error('A click on the backdrop played a move'); }
  await surface.click({ position: { x: box.width * 0.078, y: box.height / 2 } });
  if (await last() !== '{"x":0,"y":4}') { throw new Error('An edge intersection cannot be clicked'); }
  await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
  if (await moves() !== 2) { throw new Error('An occupied point accepted a stone'); }
  if (!/already has a stone/.test(await page.locator('.goban-message').textContent())) { throw new Error('A refused move gave no reason'); }
  // With a mark tool, clicks mark instead of playing, and a second click takes the mark off.
  await page.getByRole('radio', { name: 'Triangle' }).check();
  await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
  if (await marks() !== '[{"at":{"x":4,"y":4},"kind":"triangle"}]' || await moves() !== 2) { throw new Error('The triangle tool did not mark the point'); }
  await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
  if (await marks() !== '[]') { throw new Error('A second click did not take the mark off'); }
  await page.getByRole('radio', { name: 'Label' }).check();
  await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await surface.click({ position: { x: box.width * 0.078, y: box.height / 2 } });
  if (await page.evaluate(() => window.board.state.current.marks.map(m => m.text).join()) !== 'A,B') { throw new Error('Labels did not count A, B'); }
} finally {
  await page.evaluate(() => window.board.destroy());
}
if (await page.locator('main').evaluate(main => main.children.length)) { throw new Error('Destroy left DOM behind'); }
return 'Clicks play, the margin is ignored, refused moves say why, mark and label tools work, and destroy cleans up';
