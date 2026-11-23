// Game end and scoring through the board's own controls, in both renderers.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
// Build the position in the page itself (some drivers evaluate in an isolated world).
const inPage = async code => {
  await page.evaluate(code => {
    delete document.documentElement.dataset.done;
    const script = document.createElement('script');
    script.type = 'module';
    script.textContent = `${code}\ndocument.documentElement.dataset.done = '1';`;
    document.documentElement.append(script);
    script.remove();
  }, code);
  await page.waitForFunction(() => document.documentElement.dataset.done === '1');
};
// Read a value computed in the page itself.
const fromPage = async expression => {
  await inPage(`document.documentElement.dataset.value = JSON.stringify(${expression});`);
  return page.evaluate(() => JSON.parse(document.documentElement.dataset.value));
};
const read = () => page.evaluate(() => ({
  status: document.querySelector('.goban-status').textContent,
  score: document.querySelector('.goban-score-line').textContent,
  panel: !document.querySelector('.goban-score').hidden,
}));
// Black walls column E and White column F; then each side invades the other's area.
const split = `
  for (let y = 0; y < 9; y++) { board.act({ type: 'play', at: { x: 4, y } }); board.act({ type: 'play', at: { x: 5, y } }); }
  board.act({ type: 'play', at: { x: 7, y: 7 } });
  board.act({ type: 'play', at: { x: 1, y: 1 } });`;
await inPage(`
  const { createBoard } = await import('../src/index.mjs');
  window.board = await createBoard(document.querySelector('main'), { size: 9 });
  window.events = [];
  board.onChange(event => events.push(event.source + ':' + event.action.type));
  ${split}`);
const surface = page.getByRole('application');
const box = await surface.boundingBox();
const at = (x, y) => ({ position: { x: box.width * (0.078 + x * (0.844 / 8)), y: box.height * (0.076 + y * (0.835 / 8)) } });
const pass = page.getByRole('button', { name: 'Pass', exact: true });
try {
  if ((await read()).panel) throw new Error('The score panel showed during play');
  await pass.click();
  await pass.click();
  let view = await read();
  if (view.status !== 'Scoring' || !view.panel) throw new Error(`Two passes did not start scoring: ${view.status}`);
  if (!await pass.isDisabled() || !await page.getByRole('button', { name: 'Resign', exact: true }).isDisabled()) throw new Error('Pass and Resign should wait while scoring');
  // Click White's invader to mark it dead, and Black's.
  await surface.click(at(1, 1));
  await surface.click(at(7, 7));
  view = await read();
  if (!view.score.startsWith('Black 37 · White 34.5') || !view.score.endsWith('Black wins by 2.5')) throw new Error(`Unexpected count: ${view.score}`);
  await page.getByRole('button', { name: 'Accept score' }).click();
  if ((await read()).status !== 'Game over: Black wins by 2.5') throw new Error('Accepting did not end the game');
  await surface.click(at(0, 0));
  if (await fromPage('board.getState().stones.length') !== 20) throw new Error('A move was played after the game ended');
  const sgf = await fromPage("board.act({ type: 'saveSgf' }).sgf");
  if (!/RE\[B\+2\.5\]/.test(sgf) || !/TB\[/.test(sgf)) throw new Error('The result and territory were not saved');

  // Undo takes the acceptance back; Resume play leaves scoring.
  await page.getByRole('button', { name: 'Undo' }).click();
  if ((await read()).status !== 'Scoring') throw new Error('Undo did not take the acceptance back');
  await page.getByRole('button', { name: 'Resume play' }).click();
  if ((await read()).status !== 'White to play') throw new Error('Resume play did not return to play');

  // Resign: the player to move loses.
  await page.getByRole('button', { name: 'Resign', exact: true }).click();
  if ((await read()).status !== 'Game over: Black wins by resignation') throw new Error('Resign did not end the game');

  // New game with Chinese rules takes their komi.
  await page.getByLabel('Rules').selectOption('chinese');
  if (await page.getByLabel('Komi').inputValue() !== '7.5') throw new Error('Choosing Chinese rules did not set komi 7.5');
  await page.getByRole('button', { name: 'New game' }).click();
  const state = await fromPage('board.getState()');
  if (state.rules !== 'chinese' || state.komi !== 7.5 || state.phase !== 'play') throw new Error('New game did not use the chosen rules');

  // An opened file's result shows at its last move.
  await inPage(`board.act({ type: 'loadSgf', text: '(;FF[4]SZ[9]RE[B+Time];B[ee];W[cc])' }); board.act({ type: 'goTo', node: 2 });`);
  if ((await read()).status !== 'Game over: Black wins on time') throw new Error(`An opened result read: ${(await read()).status}`);
  await inPage(`board.act({ type: 'newGame' });`);

  // The WebGL renderer shows territory too: marking a group dead changes the picture.
  await inPage(`await board.configure({ style: 'realistic' }); ${split} board.act({ type: 'pass' }); board.act({ type: 'pass' });`);
  await page.waitForTimeout(800);
  const picture = () => page.evaluate(() => [...document.querySelectorAll('main canvas')].map(c => c.toDataURL()).join());
  const before = await picture();
  await surface.click(at(1, 1));
  await page.waitForTimeout(800);
  if (await picture() === before) throw new Error('Marking a group dead did not change the WebGL picture');

  const events = await fromPage("events.filter(e => /pass|toggleDead|acceptScore|resumePlay|resign|undo/.test(e) && e.startsWith('user')).join(' ')");
  if (events !== 'user:pass user:pass user:toggleDead user:toggleDead user:acceptScore user:undo user:resumePlay user:resign user:toggleDead') {
    throw new Error(`onChange saw: ${events}`);
  }
} finally {
  await inPage('window.board?.destroy();');
}
return 'Two passes start scoring, clicks mark dead stones, accept and resign end the game, undo and resume work, rules set komi, opened results show, and WebGL shows territory';
