// Agents and code use game values: try moves with the game functions, show the one they pick, and
// follow every change, a person's or their own, with onChange.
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
await inPage(`
  window.g = await import('../src/index.mjs');
  const host = document.querySelector('main');
  window.board = await g.createBoard(host, { game: g.newGame({ size: 9, mode: 'review' }) });
  window.events = [];
  window.stop = board.onChange((state, event) => events.push(event.source + ':' + (event.action?.type ?? 'show')));
  const fail = message => { throw new Error(message); };
  const show = result => { if (!result.ok) fail(result.error.message); board.show(result.game); };
  show(g.play(board.state, { x: 2, y: 2 }));
  // Trying a move changes nothing: the refusal is a value, and the game shown stays.
  const before = board.state;
  const refused = g.play(board.state, { x: 2, y: 2 });
  if (refused.ok || refused.error.code !== 'occupied' || refused.error.point.x !== 2) fail('An occupied point was not refused with its point');
  if (board.state !== before) fail('A refused try changed the game shown');
  show(g.play(board.state, { x: 6, y: 6 }));
  show(g.markPoint(board.state, { x: 6, y: 6 }, 'square'));
  show(g.labelPoint(board.state, { x: 4, y: 4 }, 'A'));
  show(g.setComment(board.state, 'Corner approach'));
  // The review panels follow what code shows.
  if (host.querySelector('.goban-comment').value !== 'Corner approach') fail('The comment box did not show the comment');
  if (host.querySelectorAll('.move-node').length !== 3) fail('The move tree did not grow');
  show(g.previousMove(board.state));
  if (host.querySelector('.goban-comment').value !== '') fail('The comment box kept a comment after moving back');
  show(g.play(board.state, { x: 2, y: 6 }));
  const state = board.state;
  if (state.moves.length !== 4 || state.current.parentId !== state.moves[1].id) fail('Playing from an earlier move did not start a variation');
  show(g.goToMove(board.state, state.moves[2].id));
  if (board.state.current.marks.length !== 2) fail('Marks were not kept on their move');
  const saved = g.saveSgf(board.state);
  if (!/C\\[Corner approach\\]/.test(saved) || !/SQ\\[gg\\]/.test(saved)) fail('saveSgf did not include marks and comments');
  const bad = g.openSgf('(;GM[1');
  if (bad.ok || bad.error.code !== 'invalid-sgf' || typeof bad.error.at !== 'number') fail('A bad SGF was not refused with its position');
  const reopened = g.openSgf(saved);
  if (!reopened.ok || reopened.game.moves.length !== 4 || reopened.game.mode !== 'review') fail('The saved SGF did not open back in review mode');
  board.show(reopened.game);
  // A malformed action from JSON is a refusal, not a throw.
  if (g.apply(board.state, { type: 'play', at: { x: 1, y: 1 } }).error?.code !== 'invalid-action') fail('A malformed action was not refused');
  board.show(g.newGame({ size: 9 }));
`);
// A person's move reaches onChange as 'user', with the action.
const surface = page.getByRole('application');
const box = await surface.boundingBox();
await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
const events = await fromPage("events.join(' ')");
const expected = 'api:show api:show api:show api:show api:show api:show api:show api:show api:show api:show user:play';
await inPage('window.stop(); window.board.destroy();');
if (events !== expected) { throw new Error(`onChange saw: ${events}`); }
return 'Code tries moves on values without changing the board, shows the ones it picks, and onChange follows both code (api) and people (user)';
