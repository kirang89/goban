// Run from goban/ with: playwright-cli -s=goban run-code "async page => { $(<test/browser.js) }"
await page.goto('http://127.0.0.1:8768/test/fixture.html');
await page.waitForFunction(() => typeof window.check === 'function');
const result = await page.evaluate(() => window.check());
if (result !== 'ok') throw new Error(result);
const markers = await page.evaluate(() => window.checkMarkers());
if (markers !== 'ok') throw new Error(markers);
const board = page.getByRole('group', {name:'Test Go board'});
const surface = board.getByRole('application');
await surface.press('ArrowRight');
await surface.press('Enter');
if (await page.evaluate(() => JSON.stringify(window.points.at(-1))) !== '{"x":5,"y":4}') throw new Error('Keyboard point mismatch');
await page.setViewportSize({width:390,height:840});
try {
  const canvas = board.locator('canvas');
  const box = await canvas.boundingBox();
  if (box.width >= 390) throw new Error('Board did not resize');
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
  if (await page.evaluate(() => JSON.stringify(window.points.at(-1))) !== '{"x":4,"y":4}') throw new Error('Pointer did not report occupied center');
  let count = await page.evaluate(() => window.points.length);
  await canvas.click({ position: { x: box.width * 0.015, y: box.height / 2 } });
  if (await page.evaluate(() => window.points.length) !== count) throw new Error('The backdrop reported an edge intersection');
  await canvas.click({ position: { x: box.width * 0.078, y: box.height / 2 } });
  if (await page.evaluate(() => JSON.stringify(window.points.at(-1))) !== '{"x":0,"y":4}') throw new Error('Edge intersection cannot be clicked');
  count++;
  await page.evaluate(() => window.board.render({size:9,interactive:false}));
  if (await board.locator('[aria-description]').count()) throw new Error('Read-only board advertises keyboard controls');
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
  if (await page.evaluate(() => window.points.length) !== count) throw new Error('Read-only frame emitted a click');
} finally {
  await page.setViewportSize({width:1280,height:800});
}
return 'Frame replacement, marker alignment, input, read-only frames, and cleanup passed';
