// Game end and scoring: actions from code, clicks on the board, and the status line under it, in both renderers.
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
// The board shows only the count or the result, in one line under it; the phase comes from getState.
const read = async () => ({
  phase: await fromPage('board.getState().phase'),
  line: await page.evaluate(() => document.querySelector('.goban-score-line').textContent),
  shown: await page.evaluate(() => getComputedStyle(document.querySelector('.goban-info')).display !== 'none'),
});
const act = action => inPage(`board.act(${JSON.stringify(action)});`);
// Black walls column E and White column F; then each side invades the other's area.
const split = `
  for (let y = 0; y < 9; y++) { board.act({ type: 'play', at: { x: 4, y } }); board.act({ type: 'play', at: { x: 5, y } }); }
  board.act({ type: 'play', at: { x: 7, y: 7 } });
  board.act({ type: 'play', at: { x: 1, y: 1 } });`;
await inPage(`
  const { createBoard } = await import('../src/index.mjs');
  // Small enough that the whole board fits in the window, so clicks at points need no scrolling.
  document.querySelector('main').style.maxWidth = '560px';
  window.board = await createBoard(document.querySelector('main'), { size: 9 });
  window.events = [];
  board.onChange(event => events.push(event.source + ':' + event.action.type));
  ${split}`);
const surface = page.getByRole('application');
const box = await surface.boundingBox();
const at = (x, y) => ({ position: { x: box.width * (0.078 + x * (0.844 / 8)), y: box.height * (0.076 + y * (0.835 / 8)) } });
try {
  if ((await read()).shown) throw new Error('The status line showed during play');
  if (await page.getByRole('button', { name: /^(Pass|Resign|Accept score|Resume play|New game)$/ }).count()) throw new Error('The board shows game buttons');
  await act({ type: 'pass' });
  await act({ type: 'pass' });
  let view = await read();
  if (view.phase !== 'scoring' || !view.shown) throw new Error(`Two passes did not start scoring: ${view.phase}`);
  if (!view.line.startsWith('Black 0 · White 6.5')) throw new Error(`Unexpected count before marking: ${view.line}`);
  // Click White's invader to mark it dead, and Black's.
  await surface.click(at(1, 1));
  await surface.click(at(7, 7));
  view = await read();
  if (view.line !== 'Black 37 · White 34.5 · Black wins by 2.5') throw new Error(`Unexpected count: ${view.line}`);
  await act({ type: 'acceptScore' });
  view = await read();
  if (view.phase !== 'ended' || view.line !== 'Black wins by 2.5') throw new Error(`Accepting did not end the game: ${view.line}`);
  await surface.click(at(0, 0));
  if (await fromPage('board.getState().stones.length') !== 20) throw new Error('A move was played after the game ended');
  const sgf = await fromPage("board.act({ type: 'saveSgf' }).sgf");
  if (!/RE\[B\+2\.5\]/.test(sgf) || !/TB\[/.test(sgf)) throw new Error('The result and territory were not saved');

  // A click after the end says why nothing happened.
  if (!/game is over/.test(await page.locator('.goban-message').textContent())) throw new Error('A click after the game gave no reason');

  // Resume play takes the acceptance back, then leaves scoring.
  await act({ type: 'resumePlay' });
  if ((await read()).phase !== 'scoring') throw new Error('Resume play did not take the acceptance back');
  await act({ type: 'resumePlay' });
  view = await read();
  if (view.phase !== 'play' || await fromPage('board.getState().next') !== 'white' || view.shown) throw new Error('Resume play did not return to play');

  // Resign: the player to move loses.
  await act({ type: 'resign' });
  if ((await read()).line !== 'Black wins by resignation') throw new Error('Resign did not end the game');

  // New game with Chinese rules takes their komi.
  await act({ type: 'newGame', rules: 'chinese' });
  const state = await fromPage('board.getState()');
  if (state.rules !== 'chinese' || state.komi !== 7.5 || state.phase !== 'play') throw new Error('New game did not use the chosen rules');

  // An opened file's result shows at its last move.
  await inPage(`board.act({ type: 'loadSgf', text: '(;FF[4]SZ[9]RE[B+Time];B[ee];W[cc])' }); board.act({ type: 'goTo', node: 2 });`);
  if ((await read()).line !== 'Black wins on time') throw new Error(`An opened result read: ${(await read()).line}`);
  await inPage(`board.act({ type: 'newGame' });`);

  // The WebGL renderer shows territory too: marking a group dead changes the picture.
  await inPage(`await board.configure({ style: 'realistic' }); ${split} board.act({ type: 'pass' }); board.act({ type: 'pass' });`);
  await page.waitForTimeout(800);
  const picture = () => page.evaluate(() => [...document.querySelectorAll('main canvas')].map(c => c.toDataURL()).join());
  const before = await picture();
  await surface.click(at(1, 1));
  await page.waitForTimeout(800);
  if (await picture() === before) throw new Error('Marking a group dead did not change the WebGL picture');

  const events = await fromPage("events.filter(e => /pass|toggleDead|acceptScore|resumePlay|resign/.test(e)).join(' ')");
  const expected = 'api:pass api:pass user:toggleDead user:toggleDead api:acceptScore api:resumePlay api:resumePlay api:resign api:pass api:pass user:toggleDead';
  if (events !== expected) {
    throw new Error(`onChange saw: ${events}`);
  }
} finally {
  await inPage('window.board?.destroy();');
}
return 'Two passes start scoring, clicks mark dead stones, the line under the board shows the count and result, accept and resign end the game, resume works, rules set komi, opened results show, and WebGL shows territory';
