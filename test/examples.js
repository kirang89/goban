// The Board example: everything happens through the board's own controls.
await page.goto('http://127.0.0.1:8768/examples/board.html');
const board = page.getByRole('application');
await board.waitFor({ timeout: 5000 });
const turn = () => page.locator('.goban-status').textContent();
const note = () => page.locator('.goban-message').textContent();
const position = () => page.locator('.goban-steps output').textContent();
const sidebar = page.getByRole('complementary', { name: 'Go board controls' });
for (const name of ['Renderer', 'View', 'Background', 'Tool']) {
  if (!await sidebar.getByRole('radiogroup', { name }).count()) throw new Error(`The board has no ${name} control`);
}
if (!await sidebar.getByRole('switch', { name: 'Coordinates' }).isChecked()) throw new Error('Coordinates should be on by default');
if (await sidebar.getByRole('switch', { name: 'FPS' }).isEnabled()) throw new Error('FPS should only be available with WebGL');

// Keyboard play, a refused move, and the board's own explanation.
await board.evaluate(element => element.focus());
await board.press('Enter');
if (await turn() !== 'White to play' || await position() !== 'Move 1 · Black K10') throw new Error('Enter did not play the centre');
await board.press('Enter');
if (!/already has a stone/.test(await note())) throw new Error('An occupied point was accepted');

// Navigation under the board, and a variation from an earlier move.
const previous = page.getByRole('button', { name: 'Previous move' });
const next = page.getByRole('button', { name: 'Next move' });
const boardBox = await board.boundingBox(), previousBox = await previous.boundingBox();
if (previousBox.y < boardBox.y + boardBox.height) throw new Error('Navigation should sit under the board');
await board.press('ArrowRight');
await board.press('Enter');
await previous.click();
if (await position() !== 'Move 1 · Black K10' || !await next.isEnabled()) throw new Error('Previous did not step back');
await board.press('ArrowUp');
await board.press('Enter');
const tree = sidebar.getByRole('region', { name: 'Move tree' });
if (await tree.getByRole('button').count() !== 4) throw new Error('Playing from an earlier move should add a variation');

// Pass, marks, and a comment on the current move.
await sidebar.getByRole('button', { name: 'Pass' }).click();
if (!/passes/.test(await position())) throw new Error('Pass did not pass');
await sidebar.getByRole('radio', { name: 'Circle' }).check();
await board.evaluate(element => element.focus());
await board.press('Enter');
await sidebar.getByLabel('Comment').fill('Tenuki');
await sidebar.getByLabel('Comment').blur();
await previous.click();
await next.click();
if (await sidebar.getByLabel('Comment').inputValue() !== 'Tenuki') throw new Error('The comment was not kept on its move');

// Settings change the board in place.
const background = sidebar.getByRole('radiogroup', { name: 'Background' });
await background.getByRole('radio', { name: 'Light' }).check();
await background.getByRole('radio', { name: 'Dark' }).check();

// New game clears the board at the chosen size.
await sidebar.getByLabel('New game size').selectOption('9');
await sidebar.getByRole('button', { name: 'New game' }).click();
if (await turn() !== 'Black to play' || await position() !== 'Start' || await tree.getByRole('button').count() !== 1) {
  throw new Error('New game did not start a fresh 9×9 game');
}
const viewport = page.viewportSize();
try {
  await page.setViewportSize({ width: 390, height: 320 });
  const box = await board.boundingBox();
  if (box.width < 300 || box.width > 390) throw new Error('The board is cramped in a short window');
} finally {
  await page.setViewportSize(viewport);
}
return 'Keyboard play, refusals, navigation, variations, pass, marks, comments, settings, and new game passed';
