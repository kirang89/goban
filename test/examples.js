// The Board example: the board draws itself, and the page's own controls drive it through the game
// functions, show and configure.
await page.goto('http://127.0.0.1:8768/examples/board.html');
const board = page.getByRole('application');
await board.waitFor({ timeout: 5000 });
const panel = page.getByRole('complementary', { name: 'Demo controls' });
await panel.waitFor();
const status = () => panel.locator('.demo-status').textContent();
const note = () => page.locator('.goban-message').textContent();
const position = () => page.locator('.goban-steps output').textContent();
const reviewSide = page.getByRole('complementary', { name: 'Go board controls' });
for (const name of ['Mode', 'Renderer', 'View', 'Background']) {
  if (!await panel.getByRole('radiogroup', { name }).count()) { throw new Error(`The page has no ${name} control`); }
}
if (!await panel.getByRole('switch', { name: 'Coordinates' }).isChecked()) { throw new Error('Coordinates should be on by default'); }
if (await panel.getByRole('switch', { name: 'FPS' }).isEnabled()) { throw new Error('FPS should only be available with WebGL'); }
if (await reviewSide.isVisible()) { throw new Error('Play mode should show no sidebar'); }

// Keyboard play, a refused move, and the board's own explanation.
await board.evaluate(element => element.focus());
await board.press('Enter');
if (!(await status()).startsWith('White to play') || await position() !== 'Move 1 · Black K10') { throw new Error('Enter did not play the centre'); }
await board.press('Enter');
if (!/already has a stone/.test(await note())) { throw new Error('An occupied point was accepted'); }

// Navigation under the board, and a variation from an earlier move.
const previous = page.getByRole('button', { name: 'Previous move' });
const next = page.getByRole('button', { name: 'Next move' });
const boardBox = await board.boundingBox(), previousBox = await previous.boundingBox();
if (previousBox.y < boardBox.y + boardBox.height) { throw new Error('Navigation should sit under the board'); }
await board.press('ArrowRight');
await board.press('Enter');
await previous.click();
if (await position() !== 'Move 1 · Black K10' || !await next.isEnabled()) { throw new Error('Previous did not step back'); }
// Play mode is a live game: a move at an earlier move is refused, and the board says why.
await board.evaluate(element => element.focus());
await board.press('ArrowUp');
await board.press('Enter');
if (!/live game/.test(await note())) { throw new Error('Play mode accepted a move at an earlier move'); }

// A game still being played can't go to review: the page says why, and the Mode choice stays on Play.
const modeChoice = panel.getByRole('radiogroup', { name: 'Mode' });
await modeChoice.getByRole('radio', { name: 'Review' }).click();
if (!/finished games/.test(await panel.locator('.demo-refusal').textContent())) { throw new Error('Review of a game in progress was not refused'); }
if (!await modeChoice.getByRole('radio', { name: 'Play' }).isChecked() || await reviewSide.isVisible()) { throw new Error('A refused switch to review left the page in review'); }

// Once the game has a result, review mode from the page shows the tree, marks and comments,
// without recreating the board, and a move at an earlier move starts a variation.
await next.click();
await panel.getByRole('button', { name: 'Resign' }).click();
await modeChoice.getByRole('radio', { name: 'Review' }).check();
await reviewSide.waitFor();
if (!/^Move 2/.test(await position())) { throw new Error('Switching mode moved away from the move shown'); }
await previous.click();
await board.evaluate(element => element.focus());
await board.press('ArrowUp');
await board.press('Enter');
const tree = reviewSide.getByRole('region', { name: 'Move tree' });
if (await tree.getByRole('button').count() !== 4) { throw new Error('Playing from an earlier move should add a variation'); }

// Pass from the page, marks, and a comment on the current move.
await panel.getByRole('button', { name: 'Pass' }).click();
if (!/passes/.test(await position())) { throw new Error('Pass did not pass'); }
await reviewSide.getByRole('radio', { name: 'Circle' }).check();
await board.evaluate(element => element.focus());
await board.press('Enter');
await reviewSide.getByLabel('Comment').fill('Tenuki');
await reviewSide.getByLabel('Comment').blur();
await previous.click();
await next.click();
if (await reviewSide.getByLabel('Comment').inputValue() !== 'Tenuki') { throw new Error('The comment was not kept on its move'); }

// Settings change the board in place.
const background = panel.getByRole('radiogroup', { name: 'Background' });
await background.getByRole('radio', { name: 'Light' }).check();
await background.getByRole('radio', { name: 'Dark' }).check();
await panel.getByRole('switch', { name: 'Navigation' }).uncheck();
if (await previous.isVisible()) { throw new Error('Turning navigation off left it showing'); }
await panel.getByRole('switch', { name: 'Navigation' }).check();
await panel.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: 'Play' }).check();
if (await reviewSide.isVisible()) { throw new Error('Play mode kept the sidebar'); }

// New game from the page clears the board at the chosen size.
await panel.getByLabel('Size').selectOption('9');
await panel.getByRole('button', { name: 'New game' }).click();
if (!(await status()).startsWith('Black to play') || await position() !== 'Start') {
  throw new Error('New game did not start a fresh 9×9 game');
}
const viewport = page.viewportSize();
try {
  await page.setViewportSize({ width: 390, height: 320 });
  const box = await board.boundingBox();
  if (box.width < 300 || box.width > 390) { throw new Error('The board is cramped in a short window'); }
} finally {
  await page.setViewportSize(viewport);
}
return 'Keyboard play, refusals, navigation, variations, page controls for mode, pass, settings and new game, marks, and comments passed';
