await page.goto('http://127.0.0.1:8768/examples/review.html');
const examples = page.getByRole('combobox', { name: 'Example SGF' });
const grid = page.getByRole('group', { name: 'Review Go board' }).locator('canvas');
const picture = () => grid.evaluate(canvas => canvas.toDataURL());
const next = page.getByRole('button', { name: 'Next move' });
await page.getByRole('button', { name: 'Open SGF' }).waitFor();
async function chooseFile(name, text) {
  await page.locator('#sgf-file').evaluate((input, { name, text }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], name, { type: 'application/x-go-sgf' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { name, text });
}
await chooseFile('test-game.sgf', '(;FF[4]SZ[13]C[Uploaded setup]AB[dd];W[jj]C[Uploaded move])');
await page.getByText('Uploaded setup', { exact: true }).waitFor();
await page.getByRole('img', { name: '13 by 13 Go grid' }).waitFor();
const setup = await picture();
await next.click();
await page.getByText('Uploaded move', { exact: true }).waitFor();
if (setup === await picture()) throw new Error('The uploaded move did not draw');
const played = await picture();
await chooseFile('broken.sgf', '(;SZ[9]C[broken');
await page.getByText(/Could not open broken.sgf/).waitFor();
if (played !== await picture()) throw new Error('Failed import replaced the current board');
// A file that declares UTF-8 but is saved as Latin-1 opens with a notice instead of failing.
await page.locator('#sgf-file').evaluate(async input => {
  const bytes = await (await fetch('/test/fixtures/mislabelled-charset.sgf')).arrayBuffer();
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], 'mislabelled-charset.sgf', { type: 'application/x-go-sgf' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.getByText(/Opened mislabelled-charset\.sgf\. Its declared character set, UTF-8, could not be used, so it was read as WINDOWS-1252\./).waitFor();
await page.getByRole('img', { name: '9 by 9 Go grid' }).waitFor();
await examples.selectOption('./sgf/capture.sgf');
await page.getByText('White is surrounded with one liberty.', { exact: true }).waitFor();
const before = await picture();
await next.click();
await page.getByText('Black captures on the edge.', { exact: true }).waitFor();
if (before === await picture()) throw new Error('The example did not draw its capture');
await examples.selectOption('./sgf/handicap.sgf');
await page.getByText(/Opened Handicap opening/).waitFor();
await page.getByRole('img', { name: '13 by 13 Go grid' }).waitFor();
await examples.selectOption('./sgf/marked-variation.sgf');
await page.getByRole('img', { name: '19 by 19 Go grid' }).waitFor();
await next.click();
await page.getByRole('region', { name: 'Move tree' }).getByRole('button', { name: 'Move 2 · White R17' }).click();
await page.getByText('White keeps the corner.', { exact: true }).waitFor();
return 'SGF upload, invalid-file recovery, a mislabelled charset, all three examples, and imported branch navigation passed';
