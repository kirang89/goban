await page.goto('http://127.0.0.1:8768/examples/two-player.html');
const board = page.getByRole('application');
const picture = board.locator('canvas');
const sound = page.getByRole('switch', { name: 'Stone sound' });
await sound.waitFor({ timeout: 3000 });
if (await sound.isChecked()) throw new Error('Stone sound should be off by default');
await page.evaluate(() => {
  window.placementsHeard = 0;
  document.addEventListener('play', () => window.placementsHeard++, true);
});
await board.press('Enter');
if (await page.evaluate(() => window.placementsHeard) !== 0) throw new Error('Muted placement played a sound');
await sound.check();
await board.press('Enter');
if (!(await page.locator('#notice').innerText()).match(/occupied/i)) throw new Error('Occupied point accepted');
const background = page.getByRole('radiogroup', { name: 'Background' });
await background.getByRole('radio', { name: 'Light' }).check();
await background.getByRole('radio', { name: 'Transparent' }).check();
await board.press('Enter');
if (!(await page.locator('#notice').innerText()).match(/occupied/i)) throw new Error('Switching background cleared the stone');
await background.getByRole('radio', { name: 'Dark' }).check();
if (await page.evaluate(() => window.placementsHeard) !== 0) throw new Error('Controls or a rejected move played a sound');
await sound.uncheck();
// The sidebar holds the move graph and every board control; navigation sits under the board.
const sidebar = page.getByRole('complementary', { name: 'Game' });
for (const name of ['Renderer', 'View', 'Background']) {
  if (!await sidebar.getByRole('radiogroup', { name }).count()) throw new Error(`The sidebar has no ${name} control`);
}
if (!await sidebar.getByRole('switch', { name: 'Coordinates' }).isChecked()) throw new Error('Coordinates should be on by default');
const tree = sidebar.getByRole('region', { name: 'Move tree' });
const previous = page.getByRole('button', { name: 'Previous move' });
const next = page.getByRole('button', { name: 'Next move' });
const boardBox = await board.boundingBox(), previousBox = await previous.boundingBox();
if (previousBox.y < boardBox.y + boardBox.height) throw new Error('Navigation should sit under the board');
if (await tree.getByRole('button').count() !== 2) throw new Error('The move graph should show the start and the one move');
await previous.click();
if (await page.locator('#notice').textContent() !== 'Black to play' || !await next.isEnabled()) throw new Error('Previous did not step back');
await board.evaluate(element => element.focus());
await board.press('ArrowLeft');
await board.press('Enter');
if (await page.locator('#notice').textContent() !== 'White to play') throw new Error('Could not play from an earlier move');
if (await tree.getByRole('button').count() !== 3) throw new Error('Playing from an earlier move should add a variation');
await previous.click();
await next.click();
if (await page.locator('#notice').textContent() !== 'White to play') throw new Error('Next did not step forward');
await page.getByRole('button',{name:'New game'}).click();
await board.press('Enter');
if (!(await page.locator('#notice').textContent()).includes('White to play')) {
  throw new Error('New game did not clear the board and restore Black’s turn');
}

await page.getByRole('button', { name: 'New game' }).click();
const box = await board.boundingBox();
const corner = (x, y) => ({ x: box.width * (0.078 + x * 0.0469), y: box.height * (0.076 + y * 0.0464) });
const clickPoint = (x, y) => board.click({ position: corner(x, y) });
const blue = (x, y) => picture.evaluate((element, [fx, fy]) =>
  element.getContext('2d').getImageData(Math.round(fx * element.width), Math.round(fy * element.height), 1, 1).data[2],
  [corner(x, y).x / box.width, corner(x, y).y / box.height]);
const emptyCorner = await blue(0, 0);
const emptyNeighbor = await blue(1, 0);
await sound.check();
await clickPoint(1, 0);
await page.waitForFunction(() => window.placementsHeard === 1);
await sound.uncheck();
await clickPoint(0, 0);
if (await blue(0, 0) < emptyCorner + 40) throw new Error('White stone did not render at A19');
await clickPoint(0, 1);
if (Math.abs(await blue(0, 0) - emptyCorner) > 15) throw new Error('Captured stone still appears at A19');
if (await blue(1, 0) > 75 || await blue(0, 1) > 75) throw new Error('Capture must leave both black stones');
await page.getByRole('button', { name: 'New game' }).click();
if ((await page.locator('#notice').textContent()) !== 'Black to play' || Math.abs(await blue(1, 0) - emptyNeighbor) > 15) {
  throw new Error('Reset did not clear the capture position');
}

if (await page.evaluate(() => window.placementsHeard) !== 1) throw new Error('Turning sound off did not mute later moves');

const viewport = page.viewportSize();
try {
  await page.setViewportSize({width:390,height:320});
  const box = await board.boundingBox();
  if (box.width < 320 || box.width > 390) throw new Error('The play board is cramped in a short window');
} finally {
  await page.setViewportSize(viewport);
}

return 'Local play, capture, reset, and sound passed';
