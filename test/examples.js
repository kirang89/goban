await page.goto('http://127.0.0.1:8768/examples/two-player.html');
const canvas = page.getByRole('application');
const sound = page.getByRole('checkbox', { name: 'Stone sound' });
await sound.waitFor({ timeout: 3000 });
if (await sound.isChecked()) throw new Error('Stone sound should be off by default');
await page.evaluate(() => {
  window.placementsHeard = 0;
  document.addEventListener('play', () => window.placementsHeard++, true);
});
await canvas.press('Enter');
if (await page.evaluate(() => window.placementsHeard) !== 0) throw new Error('Muted placement played a sound');
await sound.check();
await canvas.press('Enter');
if (!(await page.locator('#notice').innerText()).match(/occupied/i)) throw new Error('Occupied point accepted');
const background = page.getByRole('combobox', { name: 'Background' });
await background.selectOption('light');
await background.selectOption('transparent');
await canvas.press('Enter');
if (!(await page.locator('#notice').innerText()).match(/occupied/i)) throw new Error('Switching background cleared the stone');
await background.selectOption('dark');
if (await page.evaluate(() => window.placementsHeard) !== 0) throw new Error('Controls or a rejected move played a sound');
await sound.uncheck();
const buttons = page.getByRole('button');
if (await buttons.count() !== 1 || await buttons.first().innerText() !== 'New game') {
  throw new Error('The play demo should show only the New game button');
}
if (await page.getByRole('heading').count() || await page.getByRole('complementary').count()) {
  throw new Error('The play demo still has a heading or sidebar');
}
await page.getByRole('button',{name:'New game'}).click();
await canvas.press('Enter');
if (!(await page.locator('#notice').textContent()).includes('White to play')) {
  throw new Error('New game did not clear the board and restore Black’s turn');
}

await page.getByRole('button', { name: 'New game' }).click();
const box = await canvas.boundingBox();
const corner = (x, y) => ({ x: box.width * (0.078 + x * 0.0469), y: box.height * (0.076 + y * 0.0464) });
const clickPoint = (x, y) => canvas.click({ position: corner(x, y) });
const blue = (x, y) => canvas.evaluate((element, [fx, fy]) =>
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
  const box = await canvas.boundingBox();
  if (box.width < 320 || box.width > 390) throw new Error('The play board is cramped in a short window');
} finally {
  await page.setViewportSize(viewport);
}

await page.goto('http://127.0.0.1:8768/examples/review.html');
await page.getByRole('button',{name:'Next frame'}).click();
await page.getByText('Frame 2 / 5', {exact:false}).waitFor();
await page.getByRole('button',{name:'Sharp cut'}).click();
await page.getByText('Frame 1 / 4', {exact:false}).waitFor();
return 'Local play and annotated branch navigation passed';
