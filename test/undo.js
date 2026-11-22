// Undo and redo with the board's buttons and shortcuts; code can't call them, but onChange hears them.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  window.board = await createBoard(document.querySelector('main'), { size: 9 });
  window.events = [];
  window.board.onChange(event => window.events.push(`${event.source}:${event.action.type}`));
});
const undo = page.getByRole('button', { name: 'Undo' });
const redo = page.getByRole('button', { name: 'Redo' });
const surface = page.getByRole('application');
const moves = () => page.evaluate(() => window.board.getState().tree.length - 1);
const modifier = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
try {
  if (await undo.isEnabled() || await redo.isEnabled()) throw new Error('Undo and redo should start disabled');
  await surface.evaluate(element => element.focus());
  await surface.press('Enter');
  await surface.press('ArrowRight');
  await surface.press('Enter');
  if (await moves() !== 2 || !await undo.isEnabled()) throw new Error('Playing did not enable Undo');
  await undo.click();
  if (await moves() !== 1 || !await redo.isEnabled()) throw new Error('Undo did not take back the last move');
  await redo.click();
  if (await moves() !== 2) throw new Error('Redo did not restore the move');

  // Shortcuts from the board.
  await surface.evaluate(element => element.focus());
  await page.keyboard.press(`${modifier}+z`);
  if (await moves() !== 1) throw new Error(`${modifier}+Z did not undo`);
  await page.keyboard.press(`${modifier}+Shift+z`);
  if (await moves() !== 2) throw new Error(`${modifier}+Shift+Z did not redo`);
  await page.keyboard.press(`${modifier}+z`);
  await page.keyboard.press('Control+y');
  if (await moves() !== 2) throw new Error('Ctrl+Y did not redo');

  // In the comment box, the shortcut undoes typing, not the board.
  const comment = page.getByLabel('Comment');
  await comment.fill('Note');
  await comment.press(`${modifier}+z`);
  if (await moves() !== 2) throw new Error('Undo in the comment box changed the board');
  await comment.blur();
  await undo.click();
  if (await page.evaluate(() => window.board.getState().node.comment) !== null) throw new Error('Undo did not take back the comment');

  // Code can't undo; onChange reports a person's undo and redo.
  const refused = await page.evaluate(() => window.board.act({ type: 'undo' }));
  if (refused.ok || refused.error !== 'unknown-action') throw new Error('act accepted undo');
  const events = await page.evaluate(() => window.events.filter(e => /undo|redo/.test(e)).join(' '));
  if (events !== 'user:undo user:redo user:undo user:redo user:undo user:redo user:undo') throw new Error(`onChange saw: ${events}`);

  // A new game starts a fresh history.
  await page.getByRole('button', { name: 'New game' }).click();
  if (await undo.isEnabled() || await redo.isEnabled()) throw new Error('New game kept the undo history');
} finally {
  await page.evaluate(() => window.board.destroy());
}
return 'Undo and redo with buttons and shortcuts, text fields keep their own undo, act refuses undo, onChange reports it, and new game clears history';
