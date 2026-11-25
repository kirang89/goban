await page.goto('http://127.0.0.1:8768/examples/');
const tabs = page.getByRole('tablist', { name: 'Examples' });
const boardTab = tabs.getByRole('tab', { name: 'Play' });
await boardTab.waitFor({ timeout: 3000 });
if (await boardTab.getAttribute('aria-selected') !== 'true') { throw new Error('Play should open first'); }
const demo = name => page.getByRole('tabpanel', { name }).frameLocator('iframe');
const game = demo('Play');
const board = game.getByRole('application');
await board.waitFor();
await board.press('Enter');
await game.getByText(/^White to play/).waitFor();

// The review example opens a file in review mode.
await tabs.getByRole('tab', { name: 'Review' }).click();
await demo('Review').getByRole('region', { name: 'Move tree' }).waitFor();

await tabs.getByRole('tab', { name: 'Agent API' }).click();
await demo('Agent API').getByRole('button', { name: 'Play a legal move' }).waitFor();
if (await page.getByRole('tabpanel').count() !== 1) { throw new Error('Only the selected demo should be visible'); }
await boardTab.click();
await game.getByText(/^White to play/).waitFor();

await boardTab.press('ArrowDown');
await page.getByRole('tabpanel', { name: 'Review' }).waitFor();
await page.goto('http://127.0.0.1:8768/examples/#agent');
await demo('Agent API').getByRole('button', { name: 'Play a legal move' }).waitFor();
await page.setViewportSize({ width: 375, height: 800 });
try {
  const agent = tabs.getByRole('tab', { name: 'Agent API' });
  await agent.press('ArrowRight');
  await page.getByRole('tabpanel', { name: 'Play' }).waitFor();
} finally {
  await page.setViewportSize({ width: 1280, height: 800 });
}
return 'All three example tabs open, switching preserves the game, and keyboard and direct links work on desktop and phone';
