// Undo is going back to an earlier value, not a game function: the board has no Undo or Redo
// buttons or shortcuts, and apply refuses undo and redo as actions it can't use, in both modes.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
const inPage = async code => {
  await page.evaluate(code => {
    delete document.documentElement.dataset.done;
    delete document.documentElement.dataset.error;
    const script = document.createElement('script');
    script.type = 'module';
    script.textContent = `try { ${code} } catch (error) { document.documentElement.dataset.error = String(error?.stack ?? error); }
      document.documentElement.dataset.done = '1';`;
    document.documentElement.append(script);
    script.remove();
  }, code);
  await page.waitForFunction(() => document.documentElement.dataset.done === '1');
  const error = await page.evaluate(() => document.documentElement.dataset.error);
  if (error) { throw new Error(error); }
};
const fromPage = async expression => {
  await inPage(`document.documentElement.dataset.value = JSON.stringify(${expression});`);
  return page.evaluate(() => JSON.parse(document.documentElement.dataset.value));
};
await inPage(`
  window.g = await import('../src/index.mjs');
  window.board = await g.createBoard(document.querySelector('main'), { game: g.newGame({ size: 9, mode: 'review' }) });
  window.events = [];
  board.onChange((state, event) => events.push(event.source + ':' + (event.action?.type ?? 'show')));
`);
const surface = page.getByRole('application');
const moves = () => fromPage('board.state.moves.length - 1');
const modifier = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
try {
  if (await page.getByRole('button', { name: /^(Undo|Redo)$/ }).count()) { throw new Error('The board shows Undo or Redo'); }
  await surface.evaluate(element => element.focus());
  await surface.press('Enter');
  await surface.press('ArrowRight');
  await surface.press('Enter');
  if (await moves() !== 2) { throw new Error('Keyboard play did not add two moves'); }

  // The old shortcuts do nothing to the board.
  await surface.evaluate(element => element.focus());
  await page.keyboard.press(`${modifier}+z`);
  await page.keyboard.press(`${modifier}+Shift+z`);
  await page.keyboard.press('Control+y');
  if (await moves() !== 2) { throw new Error('A keyboard shortcut changed the record'); }

  // Code can't undo through the game API either: it keeps the earlier value instead.
  for (const mode of ['review', 'play']) {
    for (const type of ['undo', 'redo']) {
      const refused = await fromPage(`g.apply(g.setMode(board.state, '${mode}').game, { type: '${type}' })`);
      if (refused.ok || refused.error.code !== 'invalid-action') { throw new Error(`apply accepted ${type} in ${mode} mode`); }
    }
  }
  if (await moves() !== 2) { throw new Error('A refused undo changed the record'); }
  const events = await fromPage("events.join(' ')");
  if (events !== 'user:play user:play') { throw new Error(`onChange saw: ${events}`); }
} finally {
  await inPage('window.board.destroy();');
}
return 'No Undo or Redo controls or shortcuts, and apply refuses undo and redo in both modes';
