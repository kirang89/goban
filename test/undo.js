// Undo and redo aren't part of the board's interface or its public actions: no buttons, no
// shortcuts, and act refuses them, in both modes.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  window.board = await createBoard(document.querySelector('main'), { size: 9, mode: 'review' });
  window.events = [];
  window.board.onChange(event => window.events.push(`${event.source}:${event.action.type}`));
});
const surface = page.getByRole('application');
const moves = () => page.evaluate(() => window.board.getState().tree.length - 1);
const modifier = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
try {
  if (await page.getByRole('button', { name: /^(Undo|Redo)$/ }).count()) throw new Error('The board shows Undo or Redo');
  await surface.evaluate(element => element.focus());
  await surface.press('Enter');
  await surface.press('ArrowRight');
  await surface.press('Enter');
  if (await moves() !== 2) throw new Error('Keyboard play did not add two moves');

  // The old shortcuts do nothing to the board.
  await surface.evaluate(element => element.focus());
  await page.keyboard.press(`${modifier}+z`);
  await page.keyboard.press(`${modifier}+Shift+z`);
  await page.keyboard.press('Control+y');
  if (await moves() !== 2) throw new Error('A keyboard shortcut changed the record');

  // Code can't undo either.
  for (const type of ['undo', 'redo']) {
    const refused = await page.evaluate(type => window.board.act({ type }), type);
    if (refused.ok || refused.error !== 'unknown-action') throw new Error(`act accepted ${type}`);
  }
  if (await moves() !== 2) throw new Error('A refused undo changed the record');
  const events = await page.evaluate(() => window.events.join(' '));
  if (events !== 'user:play user:play') throw new Error(`onChange saw: ${events}`);
} finally {
  await page.evaluate(() => window.board.destroy());
}
return 'No Undo or Redo controls or shortcuts, and act refuses undo and redo';
