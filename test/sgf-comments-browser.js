const reviewUrl = 'http://127.0.0.1:8768/examples/review.html';
const originalSgf = String.raw`(;FF[4]GM[1]SZ[9]C[Review notes]
;B[aa]
(;W[bb])
(;W[cc]C[Keep this comment]))`;

page.setDefaultTimeout(2000);
await page.goto(reviewUrl);

const encode = text => page.evaluate(value => [...new TextEncoder().encode(value)], text);
const parse = source => page.evaluate(async text => {
  const { parseSgf } = await import('/src/sgf.mjs');
  return parseSgf(new TextEncoder().encode(text)).nodes;
}, source);
const chooseFile = async (name, text) => {
  await page.locator('#sgf-file').evaluate((input, { name, text }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], name, { type: 'application/x-go-sgf' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { name, text });
};
const readDownload = async download => {
  const stream = await download.createReadStream();
  const bytes = [];
  for await (const chunk of stream) bytes.push(...chunk);
  return page.evaluate(values => new TextDecoder().decode(new Uint8Array(values)), bytes);
};
const downloadSgf = async () => {
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save SGF' }).click();
  return readDownload(await event);
};
const commentValues = node => node.properties.find(property => property.name === 'C')?.values ?? [];
const withoutComments = nodes => nodes.map(node => ({
  parentId: node.parentId,
  properties: node.properties.filter(property => property.name !== 'C'),
}));
const changedCommentNodes = (before, after) => before.reduce((changed, node, index) =>
  JSON.stringify(commentValues(node)) === JSON.stringify(commentValues(after[index])) ? changed : changed + 1, 0);
const tree = page.getByRole('region', { name: 'Move tree' });

await chooseFile('comments-original.sgf', originalSgf);
await page.getByRole('status').getByText('Opened comments-original.sgf.', { exact: true }).waitFor();
const before = await parse(originalSgf);

await tree.getByRole('button', { name: /White B8/ }).click();
await page.getByRole('button', { name: 'Add comment', exact: true }).click();
const addDialog = page.getByRole('dialog');
await addDialog.getByLabel('Comment', { exact: true }).fill('Added to the first branch');
await addDialog.getByRole('button', { name: 'Save comment', exact: true }).click();
await page.locator('#comment').getByText('Added to the first branch', { exact: true }).waitFor();

await tree.getByRole('button', { name: /White C7/ }).click();
await page.getByRole('button', { name: 'Edit comment', exact: true }).click();
const editDialog = page.getByRole('dialog');
await editDialog.getByLabel('Comment', { exact: true }).fill('Edited on the second branch');
await editDialog.getByRole('button', { name: 'Save comment', exact: true }).click();
await page.locator('#comment').getByText('Edited on the second branch', { exact: true }).waitFor();

const downloadedText = await downloadSgf();
const after = await parse(downloadedText);
if (before.length !== after.length || JSON.stringify(withoutComments(before)) !== JSON.stringify(withoutComments(after))) {
  throw new Error('Comment editing changed SGF structure or non-comment properties');
}
if (changedCommentNodes(before, after) !== 2) {
  throw new Error(`Expected exactly two changed C properties, got ${changedCommentNodes(before, after)}`);
}
if (commentValues(after[2]).join('\n') !== 'Added to the first branch') throw new Error('Added comment was not saved to its branch');
if (commentValues(after[3]).join('\n') !== 'Edited on the second branch') throw new Error('Edited comment was not saved to its branch');

await chooseFile('comments-downloaded.sgf', downloadedText);
await page.getByRole('status').getByText('Opened comments-downloaded.sgf.', { exact: true }).waitFor();
await tree.getByRole('button', { name: /White B8/ }).click();
await page.locator('#comment').getByText('Added to the first branch', { exact: true }).waitFor();
await tree.getByRole('button', { name: /White C7/ }).click();
await page.locator('#comment').getByText('Edited on the second branch', { exact: true }).waitFor();

await page.getByRole('button', { name: 'Edit comment', exact: true }).click();
const cancelDialog = page.getByRole('dialog');
await cancelDialog.getByLabel('Comment', { exact: true }).fill('Must not be saved');
await cancelDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
if (await page.locator('#comment').textContent() !== 'Edited on the second branch') throw new Error('Cancel changed the existing comment');

return 'SGF comments were added, edited, downloaded, reopened, and verified on both branches';
