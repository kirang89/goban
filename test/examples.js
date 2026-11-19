await page.goto('http://127.0.0.1:8768/examples/two-player.html');
const canvas = page.getByRole('application');
await canvas.press('Enter');
await canvas.press('Enter');
if (!(await page.locator('#notice').innerText()).match(/occupied/i)) throw new Error('Occupied point accepted');
const background = page.getByRole('combobox', { name: 'Background' });
await background.selectOption('light');
await background.selectOption('transparent');
await canvas.press('Enter');
if (!(await page.locator('#notice').innerText()).match(/occupied/i)) throw new Error('Switching background cleared the stone');
await background.selectOption('dark');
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
