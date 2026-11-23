// What the board shows by mode: by default only the board and navigation; navigation: false
// hides that too; review mode adds the sidebar; configure switches both live and moves focus out
// of a part that goes away.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
const result = await page.evaluate(async () => {
  const { createBoard } = await import('../src/index.mjs');
  const host = document.querySelector('main');
  const shown = selector => [...host.querySelectorAll(selector)].filter(el => el.getClientRects().length);
  const names = () => shown('button, input, textarea, select, [role="radiogroup"]')
    .map(el => el.getAttribute('aria-label') ?? el.textContent.trim()).join(', ');
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };

  // Default: play mode with navigation, and nothing else.
  let board = await createBoard(host, { size: 9 });
  let settings = await board.configure({});
  check(settings.mode === 'play' && settings.navigation === true && settings.sound === false, `Unexpected default settings: ${JSON.stringify(settings)}`);
  check(names() === 'Previous move, Next move', `The default board shows: ${names()}`);
  check(shown('.goban-side').length === 0, 'The default board shows a sidebar');
  check(shown('.goban-info').length === 0, 'The status line shows with nothing to say');
  check(host.querySelector('.goban-steps output').textContent === 'Start', 'Navigation does not show the move');
  board.destroy();

  // No navigation: the board alone.
  board = await createBoard(host, { size: 9, navigation: false });
  check(names() === '', `navigation: false still shows: ${names()}`);
  // A refused click still explains itself in the status line.
  board.act({ type: 'play', at: { x: 4, y: 4 } });
  const surface = host.querySelector('[role="application"]');
  const rect = surface.getBoundingClientRect();
  surface.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  check(/already has a stone/.test(host.querySelector('.goban-message').textContent) && shown('.goban-info').length === 1, 'A refused click gave no reason without navigation');
  // Arrow keys outside the board don't navigate when navigation is hidden.
  host.querySelector('.goban').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  check(board.getState().moveNumber === 1, 'ArrowLeft navigated with navigation hidden');
  await board.configure({ navigation: true });
  check(names() === 'Previous move, Next move', 'configure did not bring navigation back');
  board.destroy();

  // Review mode: tools, tree, comment and files.
  board = await createBoard(host, { size: 9, mode: 'review' });
  const review = names();
  for (const name of ['Previous move', 'Next move', 'Play stones', 'Triangle', 'Label', 'Open SGF', 'Save SGF']) check(review.includes(name), `Review mode lacks ${name}`);
  check(shown('.goban-tree').length === 1 && shown('textarea').length === 1, 'Review mode lacks the tree or the comment box');
  check(!/Pass|Resign|Undo|Redo|New game|Accept score|Resume play|Renderer|Stone sound/.test(review), `Review mode shows game or settings controls: ${review}`);

  // Live switch to play: same board, sidebar gone, focus moved to the board, mark tool back to stones.
  board.act({ type: 'play', at: { x: 2, y: 2 } });
  const triangle = host.querySelector('input[aria-label="Triangle"]');
  triangle.checked = true;
  triangle.dispatchEvent(new Event('change'));
  const canvas = host.querySelector('canvas');
  host.querySelector('textarea').focus();
  settings = await board.configure({ mode: 'play' });
  check(settings.mode === 'play' && shown('.goban-side').length === 0, 'configure did not switch to play mode');
  check(host.querySelector('canvas') === canvas && board.getState().moveNumber === 1, 'Switching mode recreated the board or lost the game');
  check(document.activeElement?.getAttribute('role') === 'application', `Focus went to ${document.activeElement?.tagName} instead of the board`);
  check(board.act({ type: 'play', at: { x: 3, y: 3 } }).ok, 'Play mode did not play');
  const corner = host.querySelector('[role="application"]').getBoundingClientRect();
  host.querySelector('[role="application"]').dispatchEvent(new MouseEvent('click', {
    bubbles: true, clientX: corner.left + corner.width * 0.078, clientY: corner.top + corner.height * 0.076,
  }));
  check(board.getState().node.marks.length === 0 && board.getState().moveNumber === 3, 'A click in play mode marked instead of playing');
  // And back to review, live, with the tree showing the game.
  await board.configure({ mode: 'review' });
  check(shown('.goban-side').length === 1 && host.querySelectorAll('.move-node').length === 4, 'Switching back to review did not show the tree');

  // Bad settings are refused.
  for (const bad of [{ mode: 'edit' }, { navigation: 'no' }, { sound: 1 }]) {
    let refused = false;
    try { await board.configure(bad); } catch { refused = true; }
    check(refused, `configure accepted ${JSON.stringify(bad)}`);
  }
  board.destroy();
  let refused = false;
  try { await createBoard(host, { mode: 'edit' }); } catch { refused = true; }
  check(refused && !host.children.length, 'createBoard accepted mode: edit');
  return failures.length ? failures.join('; ') : 'ok';
});
if (result !== 'ok') throw new Error(result);
return 'Default board and navigation only, navigation off, review sidebar, live mode switching with focus, and setting checks passed';
