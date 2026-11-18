await page.goto('http://127.0.0.1:8768/examples/two-player.html');
const canvas = page.getByRole('application');
await canvas.press('Enter');
await canvas.press('Enter');
if (!(await page.locator('#notice').innerText()).match(/occupied/i)) throw new Error('Occupied point accepted');
await page.getByRole('button',{name:'Undo'}).click();
if (!(await page.locator('#turn').innerText()).includes('Black to play · move 1')) throw new Error('Undo did not remove Black’s first move');
await page.getByRole('button',{name:'Pass'}).click();
await page.getByRole('button',{name:'Undo'}).click();
if (!(await page.getByRole('button',{name:'Undo'}).isDisabled())) throw new Error('Rejected move left an undo entry');

await page.goto('http://127.0.0.1:8768/examples/review.html');
await page.getByRole('button',{name:'Next frame'}).click();
await page.getByText('Frame 2 / 5', {exact:false}).waitFor();
await page.getByRole('button',{name:'Sharp cut'}).click();
await page.getByText('Frame 1 / 4', {exact:false}).waitFor();
return 'Local play and annotated branch navigation passed';
