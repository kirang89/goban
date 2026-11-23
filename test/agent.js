// The agent interface drives the same board as people: act, getState and onChange.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const board = await createBoard(host, { size: 9, mode: 'review' });
  window.board = board;
  const events = [];
  window.stop = board.onChange(event => events.push(`${event.source}:${event.action.type}`));
  window.events = events;
  const fail = message => { board.destroy(); return message; };
  if (!board.act({ type: 'play', at: { x: 2, y: 2 } }).ok) return fail('Could not play');
  const refused = board.act({ type: 'play', at: { x: 2, y: 2 } });
  if (refused.ok || refused.error !== 'occupied') return fail('An occupied point was not refused');
  board.act({ type: 'play', at: { x: 6, y: 6 } });
  board.act({ type: 'mark', at: { x: 6, y: 6 }, kind: 'square' });
  board.act({ type: 'label', at: { x: 4, y: 4 }, text: 'A' });
  board.act({ type: 'comment', text: 'Corner approach' });
  // The review panels follow what code does.
  if (host.querySelector('.goban-comment').value !== 'Corner approach') return fail('The comment box did not show the comment');
  if (host.querySelectorAll('.move-node').length !== 3) return fail('The move tree did not grow');
  board.act({ type: 'previous' });
  if (host.querySelector('.goban-comment').value !== '') return fail('The comment box kept a comment after moving back');
  board.act({ type: 'play', at: { x: 2, y: 6 } });
  const state = board.getState();
  if (state.tree.length !== 4 || state.node.parentId !== 1) return fail('Playing from an earlier move did not start a variation');
  if (!board.act({ type: 'goTo', node: 2 }).ok || board.getState().node.marks.length !== 2) return fail('Marks were not kept on their move');
  const saved = board.act({ type: 'saveSgf' });
  if (!saved.ok || !/C\[Corner approach\]/.test(saved.sgf) || !/SQ\[gg\]/.test(saved.sgf)) return fail('saveSgf did not include marks and comments');
  const bad = board.act({ type: 'loadSgf', text: '(;GM[1' });
  if (bad.ok || bad.error !== 'invalid-sgf' || board.getState().tree.length !== 4) return fail('A bad SGF replaced the game');
  if (!board.act({ type: 'loadSgf', text: saved.sgf }).ok || board.getState().tree.length !== 4) return fail('The saved SGF did not load back');
  return 'ok';
});
if (result !== 'ok') throw new Error(result);
// A person's move reaches onChange as 'user'.
const surface = page.getByRole('application');
const box = await surface.boundingBox();
await page.evaluate(() => window.board.act({ type: 'newGame' }));
await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
const events = await page.evaluate(() => window.events.join(' '));
const expected = 'api:play api:play api:mark api:label api:comment api:previous api:play api:goTo api:loadSgf api:newGame user:play';
await page.evaluate(() => { window.stop(); window.board.destroy(); });
if (events !== expected) throw new Error(`onChange saw: ${events}`);
return 'act, getState and onChange drive and follow the board; the UI follows code and code follows people';
