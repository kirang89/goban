// A controlled board: with an intent handler the board changes nothing itself. The one-line loop
// plays as before; a refusal the handler returns shows its reason under the board; a handler that
// returns nothing leaves the game alone; null makes the board uncontrolled again. Open SGF goes
// through the same path, controlled and uncontrolled, and opens files in review mode.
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
  document.querySelector('main').style.maxWidth = '560px';
  window.board = await g.createBoard(document.querySelector('main'), { game: g.newGame({ size: 9 }) });
  window.events = [];
  window.intents = [];
  board.onChange((state, event) => events.push(event.source + ':' + (event.action?.type ?? 'show')));
  // The one-line controlled loop, with the intents recorded.
  window.loop = action => { intents.push(action.type); return g.apply(board.state, action); };
  board.onIntent(loop);
  window.refusals = [];
  board.onRefusal((error, event) => refusals.push(error.code + ':' + event.action.type));
`);
const surface = page.getByRole('application');
const box = await surface.boundingBox();
const at = (x, y) => ({ position: { x: box.width * (0.078 + x * (0.844 / 8)), y: box.height * (0.076 + y * (0.835 / 8)) } });
const message = () => page.locator('.goban-message').textContent();
const moveNumber = () => fromPage('board.state.moveNumber');
const open = async (name, text) => {
  await page.evaluate(([name, text]) => {
    const input = document.querySelector('.goban input[type="file"]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([new TextEncoder().encode(text)], name));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  }, [name, text]);
  await page.waitForTimeout(300);
};
try {
  // Clicks play through the handler.
  await surface.click(at(4, 4));
  if (await moveNumber() !== 1) { throw new Error('The controlled loop did not play a click'); }
  // A refused intent: the handler returns the refusal, and the board says why.
  await surface.click(at(4, 4));
  if (await message() !== 'That point already has a stone.') { throw new Error(`A refusal from the handler showed: "${await message()}"`); }
  if (await moveNumber() !== 1) { throw new Error('A refused intent changed the game'); }
  // Play mode is a live game: stepping back and clicking is refused with its reason.
  await page.getByRole('button', { name: 'Previous move' }).click();
  await surface.click(at(2, 2));
  if (!/live game/.test(await message())) { throw new Error(`Playing at an earlier move in play mode showed: "${await message()}"`); }
  const refused = await fromPage('refusals.join()');
  if (refused !== 'occupied:play,not-at-latest-move:play') { throw new Error(`onRefusal heard: "${refused}"`); }
  await page.getByRole('button', { name: 'Next move' }).click();
  if (await message() !== '') { throw new Error('The refusal stayed after the next change'); }
  // A handler that returns nothing: the board shows nothing new until the page does.
  await inPage(`board.onIntent(action => { intents.push('later:' + action.type); });`);
  await surface.click(at(6, 6));
  if (await moveNumber() !== 1) { throw new Error('A handler that returned nothing still changed the game'); }
  if (await fromPage('refusals.length') !== 2) { throw new Error('onRefusal fired for a handler that returned nothing'); }
  await inPage(`board.show(g.play(board.state, { x: 6, y: 6 }).game);`);
  if (await moveNumber() !== 2) { throw new Error('The page could not show the move itself'); }
  // Uncontrolled again.
  await inPage('board.onIntent(null);');
  await surface.click(at(2, 2));
  if (await moveNumber() !== 3) { throw new Error('onIntent(null) did not make the board uncontrolled again'); }
  let refusedHandler = false;
  try { await inPage("board.onIntent('apply');"); } catch { refusedHandler = true; }
  if (!refusedHandler) { throw new Error('onIntent accepted a string'); }

  // Open SGF, controlled: the handler's apply opens the file in review mode.
  await inPage(`board.show(g.newGame({ size: 9, mode: 'review' })); board.onIntent(loop);`);
  await open('game.sgf', '(;FF[4]GM[1]SZ[9];B[ee];W[cc](;B[gg])(;B[dd]))');
  if (await fromPage('[board.state.mode, board.state.moves.length, board.state.moveNumber]').then(JSON.stringify) !== '["review",5,0]') { throw new Error('Open SGF through the handler did not open the file in review mode at its start'); }
  if (await page.locator('.move-node').count() !== 5) { throw new Error('The move tree did not show the opened file'); }
  // The review tools reach the handler too: the move tree, the comment box and the mark tools.
  await page.locator('.move-node').last().click();
  if (await fromPage('board.state.moveNumber') !== 3) { throw new Error('Choosing a move in the tree did not go there through the handler'); }
  await page.getByLabel('Comment').fill('Through the handler');
  await page.getByLabel('Comment').blur();
  if (await fromPage('board.state.current.comment') !== 'Through the handler') { throw new Error('The comment did not go through the handler'); }
  await page.getByRole('radio', { name: 'Triangle' }).check();
  await surface.click(at(0, 0));
  if (await fromPage('board.state.current.marks.map(m => m.kind).join()') !== 'triangle') { throw new Error('The mark did not go through the handler'); }
  await page.getByRole('radio', { name: 'Play stones' }).check();
  await open('broken.sgf', '(;GM[1]SZ[9];B[zz');
  if (!/isn’t a valid SGF/.test(await message())) { throw new Error(`A bad file through the handler showed: "${await message()}"`); }
  if (await fromPage('board.state.moves.length') !== 5) { throw new Error('A bad file replaced the open game'); }
  // Open SGF, uncontrolled: the board opens the file itself.
  await inPage('board.onIntent(null);');
  await open('other.sgf', '(;FF[4]GM[1]SZ[13];B[aa])');
  if (await fromPage('[board.state.size, board.state.mode, board.state.moves.length].join()') !== '13,review,2') { throw new Error('Open SGF on an uncontrolled board did not open the file in review mode'); }

  const events = await fromPage("events.join(' ')");
  const expected = 'user:play user:previousMove user:nextMove api:show user:play api:show user:openSgf user:goToMove user:setComment user:markPoint user:openSgf';
  if (events !== expected) { throw new Error(`onChange saw: ${events}`); }
  const seen = await fromPage("intents.join(' ')");
  if (seen !== 'play play previousMove play nextMove later:play openSgf goToMove setComment markPoint openSgf') { throw new Error(`The handler saw: ${seen}`); }
} finally {
  await inPage('window.board.destroy();');
}
return 'The one-line controlled loop plays, refusals it returns show their reason, a handler that returns nothing changes nothing, null makes the board uncontrolled, and Open SGF opens files in review mode controlled and uncontrolled';
