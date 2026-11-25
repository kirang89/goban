// Game end and scoring: game functions from code, clicks on the board that cycle a group alive,
// dead, seki, and the status line under it, in both renderers.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
// Run code in the page itself, where the board lives (some drivers evaluate in an isolated world).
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
// The board shows only the count or the result, in one line under it; the phase is on board.state.
const read = async () => ({
  phase: await fromPage('board.state.phase'),
  line: await page.evaluate(() => document.querySelector('.goban-score-line').textContent),
  shown: await page.evaluate(() => getComputedStyle(document.querySelector('.goban-info')).display !== 'none'),
});
// Code changes the game by making a new value and showing it.
const run = name => inPage(`run(g.${name});`);
// Black walls column E and White column F; then each side invades the other's area.
const split = `
  for (let y = 0; y < 9; y++) { move(4, y); move(5, y); }
  move(7, 7);
  move(1, 1);`;
await inPage(`
  window.g = await import('../src/index.mjs');
  // Small enough that the whole board fits in the window, so clicks at points need no scrolling.
  document.querySelector('main').style.maxWidth = '560px';
  window.board = await g.createBoard(document.querySelector('main'), { game: g.newGame({ size: 9 }) });
  window.run = change => { const result = change(board.state); if (result.ok) board.show(result.game); return result; };
  window.move = (x, y) => run(game => g.play(game, { x, y }));
  window.events = [];
  board.onChange((state, event) => { if (event.source === 'user') events.push(event.action.type + ':' + event.action.status); });
  ${split}`);
const surface = page.getByRole('application');
const box = await surface.boundingBox();
const at = (x, y) => ({ position: { x: box.width * (0.078 + x * (0.844 / 8)), y: box.height * (0.076 + y * (0.835 / 8)) } });
const statusOf = (x, y) => fromPage(`board.state.score.groups.find(group => group.stones.some(p => p.x === ${x} && p.y === ${y})).status`);
// The pictures on the board's canvases, to tell whether a click changed what's drawn.
const picture = () => page.evaluate(() => [...document.querySelectorAll('main canvas')].map(c => c.toDataURL()).join());
try {
  if ((await read()).shown) { throw new Error('The status line showed during play'); }
  if (await page.getByRole('button', { name: /^(Pass|Resign|Accept score|Resume play|New game)$/ }).count()) { throw new Error('The board shows game buttons'); }
  await run('pass');
  await run('pass');
  let view = await read();
  if (view.phase !== 'scoring' || !view.shown) { throw new Error(`Two passes did not start scoring: ${view.phase}`); }
  if (!view.line.startsWith('Black 0 · White 6.5')) { throw new Error(`Unexpected count before marking: ${view.line}`); }
  // Click White's invader to mark it dead, and Black's.
  await surface.click(at(1, 1));
  await surface.click(at(7, 7));
  view = await read();
  if (view.line !== 'Black 37 · White 34.5 · Black wins by 2.5') { throw new Error(`Unexpected count: ${view.line}`); }
  // A click moves a group on: dead becomes seki, and under Japanese rules the area a seki group
  // touches counts for nobody; seki becomes alive; alive becomes dead again.
  await surface.click(at(1, 1));
  if (await statusOf(1, 1) !== 'seki' || (await read()).line !== 'Black 0 · White 34.5 · White wins by 34.5') { throw new Error(`A second click did not make the group seki: ${(await read()).line}`); }
  await surface.click(at(1, 1));
  if (await statusOf(1, 1) !== 'alive') { throw new Error('A third click did not bring the group back alive'); }
  await surface.click(at(1, 1));
  if (await statusOf(1, 1) !== 'dead' || (await read()).line !== 'Black 37 · White 34.5 · Black wins by 2.5') { throw new Error('A fourth click did not mark the group dead again'); }
  // A click on an empty point while scoring says there's no group there.
  await surface.click(at(0, 0));
  if (!/no stones there/.test(await page.locator('.goban-message').textContent())) { throw new Error('A click on an empty point while scoring gave no reason'); }
  await run('acceptScore');
  view = await read();
  if (view.phase !== 'over' || view.line !== 'Black wins by 2.5') { throw new Error(`Accepting did not end the game: ${view.line}`); }
  await surface.click(at(0, 0));
  if (await fromPage('board.state.stones.length') !== 20) { throw new Error('A move was played after the game ended'); }
  const sgf = await fromPage('g.saveSgf(board.state)');
  if (!/RE\[B\+2\.5\]/.test(sgf) || !/TB\[/.test(sgf)) { throw new Error('The result and territory were not saved'); }

  // A click after the end says why nothing happened.
  if (!/game is over/.test(await page.locator('.goban-message').textContent())) { throw new Error('A click after the game gave no reason'); }

  // Resume play takes the acceptance back, then leaves scoring; a live game plays on after the passes.
  await run('resumePlay');
  if ((await read()).phase !== 'scoring') { throw new Error('Resume play did not take the acceptance back'); }
  await run('resumePlay');
  view = await read();
  if (view.phase !== 'playing' || await fromPage('board.state.toPlay') !== 'black' || view.shown) { throw new Error('Resume play did not return to play'); }

  // Resign: the player to move loses.
  await run('resign');
  if ((await read()).line !== 'White wins by resignation') { throw new Error(`Resign did not end the game: ${(await read()).line}`); }

  // A new game with Chinese rules takes their komi.
  await inPage(`board.show(g.newGame({ size: 9, rules: 'chinese' }));`);
  const state = await fromPage('board.state');
  if (state.rules !== 'chinese' || state.komi !== 7.5 || state.phase !== 'playing') { throw new Error('New game did not use the chosen rules'); }

  // An opened file's result shows at its last move.
  await inPage(`const opened = g.openSgf('(;FF[4]SZ[9]RE[B+Time];B[ee];W[cc])').game; board.show(g.goToMove(opened, opened.moves.at(-1).id).game);`);
  if ((await read()).line !== 'Black wins on time') { throw new Error(`An opened result read: ${(await read()).line}`); }

  // The WebGL renderer shows territory too: marking a group dead changes the picture.
  await inPage(`await board.configure({ style: 'realistic' }); board.show(g.newGame({ size: 9 })); ${split} run(g.pass); run(g.pass);`);
  await page.waitForTimeout(800);
  const before = await picture();
  await surface.click(at(1, 1));
  await page.waitForTimeout(800);
  if (await picture() === before) { throw new Error('Marking a group dead did not change the WebGL picture'); }

  const events = await fromPage("events.join(' ')");
  const expected = 'markGroup:dead markGroup:dead markGroup:seki markGroup:alive markGroup:dead markGroup:dead';
  if (events !== expected) { throw new Error(`onChange saw: ${events}`); }
} finally {
  await inPage('window.board?.destroy();');
}
return 'Two passes start scoring, clicks cycle groups alive, dead, seki, the line under the board shows the count and result, accept and resign end the game, resume plays on, rules set komi, opened results show, and WebGL shows territory';
