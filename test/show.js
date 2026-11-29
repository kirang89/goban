// board.show replaces the game shown: onChange fires once with source 'api', and not at all for the
// game already shown. A game in the other mode switches the board's interface live, and a game of
// another size redraws the board. Anything that isn't a game is refused.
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
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  const sidebar = () => host.querySelector('.goban-side').getClientRects().length > 0;
  const board = await g.createBoard(host);
  check(board.state.size === 19 && board.state.mode === 'play' && board.state.moveNumber === 0, 'A bare board did not start with a new 19×19 game in play mode');
  const events = [];
  board.onChange((state, event) => events.push({ state, event }));

  // show fires once, with source 'api', and the board's state is the game shown.
  const game = g.newGame({ size: 13 });
  board.show(game);
  check(events.length === 1 && events[0].state === game && events[0].event.source === 'api' && !('action' in events[0].event), 'show did not fire onChange once with source api');
  check(board.state === game, 'board.state is not the game shown');
  check(host.querySelector('[role="application"]').getAttribute('aria-label') === '13 by 13 Go grid', 'A 13×13 game did not redraw the board');
  // The same game again fires nothing.
  board.show(game);
  board.show(board.state);
  check(events.length === 1, 'Showing the same game again fired onChange');
  // A navigation result that returns the same game fires nothing either.
  board.show(g.previousMove(board.state).game);
  check(events.length === 1, 'Showing an unchanged game fired onChange');

  // setMode and show switch the interface live, keeping the renderer.
  const canvas = host.querySelector('canvas');
  check(!sidebar(), 'Play mode showed the sidebar');
  // A game in play mode goes to review once it has a result.
  board.show(g.setMode(g.resign(board.state).game, 'review').game);
  check(sidebar() && host.querySelector('canvas') === canvas, 'setMode to review did not show the sidebar on the same board');
  check(events.length === 2 && events[1].state.mode === 'review' && events[1].state.phase === 'over', 'The mode change did not reach onChange');
  host.querySelector('textarea').focus();
  board.show(g.setMode(board.state, 'play').game);
  check(!sidebar() && document.activeElement?.getAttribute('role') === 'application', 'setMode to play kept the sidebar or left focus in it');

  // Only games: a copy or a plain object is refused, and the board keeps its game.
  for (const value of [null, {}, { ...game }, JSON.parse(JSON.stringify(game))]) {
    let refused = false;
    try { board.show(value); } catch (error) { refused = error instanceof TypeError; }
    check(refused, 'show accepted ' + JSON.stringify(value)?.slice(0, 40));
  }
  check(board.state.size === 13 && events.length === 3, 'A refused show changed the board');
  board.destroy();
  if (failures.length) throw new Error(failures.join('; '));
`);
return 'show fires onChange once with api and never for the game already shown, setMode switches the interface live, a new size redraws, and non-games are refused';
