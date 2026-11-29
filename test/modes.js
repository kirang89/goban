// What the board shows follows the mode of the game it shows: by default only the board and
// navigation; navigation: false hides that too; a review-mode game adds the sidebar; showing a
// game in the other mode switches live and moves focus out of a part that goes away.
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
await inPage(`
  const g = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const shown = selector => [...host.querySelectorAll(selector)].filter(el => el.getClientRects().length);
  const names = () => shown('button, input, textarea, select, [role="radiogroup"]')
    .map(el => el.getAttribute('aria-label') ?? el.textContent.trim()).join(', ');
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  const show = result => board.show(result.game);

  // Default: a new game in play mode, with navigation, and nothing else.
  let board = await g.createBoard(host, { game: g.newGame({ size: 9 }) });
  let settings = await board.configure({});
  check(!('mode' in settings) && settings.navigation === true && settings.sound === false, 'Unexpected default settings: ' + JSON.stringify(settings));
  check(board.state.mode === 'play', 'A new game did not start in play mode');
  check(names() === 'Previous move, Next move', 'The default board shows: ' + names());
  check(shown('.goban-side').length === 0, 'The default board shows a sidebar');
  check(shown('.goban-info').length === 0, 'The status line shows with nothing to say');
  check(host.querySelector('.goban-steps output').textContent === 'Start', 'Navigation does not show the move');
  board.destroy();

  // No navigation: the board alone.
  board = await g.createBoard(host, { game: g.newGame({ size: 9 }), navigation: false });
  check(names() === '', 'navigation: false still shows: ' + names());
  // A refused click still explains itself in the status line.
  show(g.play(board.state, { x: 4, y: 4 }));
  const surface = host.querySelector('[role="application"]');
  const rect = surface.getBoundingClientRect();
  surface.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  check(/already has a stone/.test(host.querySelector('.goban-message').textContent) && shown('.goban-info').length === 1, 'A refused click gave no reason without navigation');
  // Arrow keys outside the board don't navigate when navigation is hidden.
  host.querySelector('.goban').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  check(board.state.moveNumber === 1, 'ArrowLeft navigated with navigation hidden');
  await board.configure({ navigation: true });
  check(names() === 'Previous move, Next move', 'configure did not bring navigation back');
  board.destroy();

  // A review-mode game: tools, tree, comment and files.
  board = await g.createBoard(host, { game: g.newGame({ size: 9, mode: 'review' }) });
  const review = names();
  for (const name of ['Previous move', 'Next move', 'Play stones', 'Triangle', 'Label', 'Open SGF', 'Save SGF']) check(review.includes(name), 'Review mode lacks ' + name);
  check(shown('.goban-tree').length === 1 && shown('textarea').length === 1, 'Review mode lacks the tree or the comment box');
  check(!/Pass|Resign|Undo|Redo|New game|Accept score|Resume play|Renderer|Stone sound/.test(review), 'Review mode shows game or settings controls: ' + review);

  // Live switch to play with setMode: same board, sidebar gone, focus moved to the board, mark tool back to stones.
  show(g.play(board.state, { x: 2, y: 2 }));
  const triangle = host.querySelector('input[aria-label="Triangle"]');
  triangle.checked = true;
  triangle.dispatchEvent(new Event('change'));
  const canvas = host.querySelector('canvas');
  host.querySelector('textarea').focus();
  show(g.setMode(board.state, 'play'));
  check(board.state.mode === 'play' && shown('.goban-side').length === 0, 'setMode did not switch the board to play mode');
  check(host.querySelector('canvas') === canvas && board.state.moveNumber === 1, 'Switching mode recreated the board or lost the game');
  check(document.activeElement?.getAttribute('role') === 'application', 'Focus went to ' + document.activeElement?.tagName + ' instead of the board');
  check(g.play(board.state, { x: 3, y: 3 }).ok, 'Play mode did not play');
  show(g.play(board.state, { x: 3, y: 3 }));
  const corner = host.querySelector('[role="application"]').getBoundingClientRect();
  host.querySelector('[role="application"]').dispatchEvent(new MouseEvent('click', {
    bubbles: true, clientX: corner.left + corner.width * 0.078, clientY: corner.top + corner.height * 0.076,
  }));
  check(board.state.current.marks.length === 0 && board.state.moveNumber === 3, 'A click in play mode marked instead of playing');
  // Review-only functions are refused in play mode.
  check(g.markPoint(board.state, { x: 0, y: 0 }, 'circle').error?.code === 'not-in-review', 'markPoint was not refused in play mode');
  // A game still being played can't go to review; once it has a result it can, live, with the tree showing the game.
  check(g.setMode(board.state, 'review').error?.code === 'game-in-progress', 'A game in progress went to review');
  show(g.setMode(g.resign(board.state).game, 'review'));
  check(shown('.goban-side').length === 1 && host.querySelectorAll('.move-node').length === 4, 'Switching back to review did not show the tree');

  // Mode isn't a board setting, and bad settings are refused.
  for (const bad of [{ mode: 'review' }, { navigation: 'no' }, { sound: 1 }]) {
    let refused = false;
    try { await board.configure(bad); } catch { refused = true; }
    check(refused, 'configure accepted ' + JSON.stringify(bad));
  }
  board.destroy();
  for (const bad of [{ mode: 'review' }, { size: 9 }, { game: { size: 9 } }]) {
    let refused = false;
    try { await g.createBoard(host, bad); } catch { refused = true; }
    check(refused && !host.children.length, 'createBoard accepted ' + JSON.stringify(bad));
  }
  if (failures.length) throw new Error(failures.join('; '));
`);
return 'The board follows the game: play mode shows the board and navigation only, navigation off hides it, a review-mode game shows the sidebar, setMode switches live with focus, and size, mode and bad settings are refused';
