const reviewUrl = 'http://127.0.0.1:8768/examples/review.html';
const originalSgf = String.raw`(;FF[4]GM[1]SZ[9]PB[René]XX[root-one][root-two]C[Root \] and \\ value]
  ;B[aa]YY[first][second]C[Fork]
  (;W[cc]C[Branch one];;B[dd]C[Leaf branch])
  (;W[bb]C[Branch two])
)`;
const unreplayableSgf = String.raw`(;FF[4]GM[1]SZ[9]C[Unreplayable setup]AB[aa];B[aa]C[Illegal occupied point])`;

await page.goto(reviewUrl);
const status = page.getByRole('status');
const board = page.getByRole('group', { name: 'Review Go board' });
const canvas = board.locator('canvas');
const encode = text => page.evaluate(value => [...new TextEncoder().encode(value)], text);
const decode = bytes => page.evaluate(values => new TextDecoder().decode(new Uint8Array(values)), [...bytes]);
const parse = source => page.evaluate(async text => {
  const { parseSgf } = await import('/src/sgf.mjs');
  return parseSgf(new TextEncoder().encode(text)).nodes;
}, source);
const chooseFile = async (name, bytesOrText) => {
  const bytes = typeof bytesOrText === 'string' ? await encode(bytesOrText) : [...bytesOrText];
  await page.locator('#sgf-file').evaluate((input, { name, bytes }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/x-go-sgf' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { name, bytes });
};
const readDownload = async download => {
  try {
    const path = await download.path();
    const { readFile } = await import('node:fs/promises');
    return new Uint8Array(await readFile(path));
  } catch {
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const size = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  }
};
const sha256 = async bytes => {
  try {
    const { createHash } = await import('node:crypto');
    return createHash('sha256').update(bytes).digest('hex');
  } catch {
    return page.evaluate(async values => {
      const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(values));
      return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
    }, [...bytes]);
  }
};
const downloadSgf = async () => {
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save SGF' }).click();
  return readDownload(await event);
};
const equalBytes = (left, right) => left.length === right.length && left.every((value, index) => value === right[index]);

await chooseFile('roundtrip-original.sgf', originalSgf);
await status.filter({ hasText: 'Opened roundtrip-original.sgf.' }).waitFor();
const originalNodes = await parse(originalSgf);
if (originalNodes[0].properties.find(property => property.name === 'XX').values.length !== 2) {
  throw new Error('The browser SGF parser did not retain multiple unknown-property values');
}
if (!originalNodes.some(node => node.properties.length === 0)) throw new Error('Fixture did not exercise an empty node');

const tree = page.getByRole('region', { name: 'Move tree' });
const leaf = tree.getByRole('button', { name: /Black D6/ });
const fork = tree.getByRole('button', { name: /Black A9/ });
await leaf.click();
await page.getByText('Leaf branch', { exact: true }).waitFor();
const originalBytes = new Uint8Array(await encode(originalSgf));
const savedOriginal = await downloadSgf();
if (!equalBytes(originalBytes, savedOriginal)) throw new Error('Untouched non-root save was not byte-for-byte identical');
const originalHash = await sha256(savedOriginal);

await chooseFile('broken.sgf', '(;SZ[9]C[broken');
await status.filter({ hasText: 'Could not open broken.sgf' }).waitFor();
await page.getByText('Leaf branch', { exact: true }).waitFor();
if (!equalBytes(originalBytes, await downloadSgf())) throw new Error('Malformed upload replaced the retained document');

await fork.click();
await page.getByRole('button', { name: 'Add variation' }).click();
const box = await board.getByRole('application').boundingBox();
await board.getByRole('application').click({ position: { x: box.width / 2, y: box.height / 2 } });
await status.getByText('Variation added.', { exact: true }).waitFor();

const downloaded = await downloadSgf();
const downloadedText = await decode(downloaded);
const downloadedNodes = await parse(downloadedText);
const expectedNodes = [...originalNodes, { parentId: 1, properties: [{ name: 'W', values: ['ee'] }] }];
if (JSON.stringify(downloadedNodes) !== JSON.stringify(expectedNodes)) {
  throw new Error(`Saved SGF tree changed unexpectedly: ${JSON.stringify(downloadedNodes)}`);
}
if (!equalBytes(downloaded, new Uint8Array(await encode(downloadedText)))) throw new Error('Downloaded SGF bytes were not readable');
const roundtripHash = await sha256(downloaded);
await chooseFile('roundtrip-downloaded.sgf', downloaded);
await status.filter({ hasText: 'Opened roundtrip-downloaded.sgf.' }).waitFor();
await leaf.click();
await page.getByText('Leaf branch', { exact: true }).waitFor();
await tree.getByRole('button', { name: /White E5/ }).click();
await page.locator('#frame-label').getByText(/White E5/).waitFor();
await chooseFile('unreplayable.sgf', unreplayableSgf);
await status.filter({ hasText: 'Cannot replay' }).waitFor();
await canvas.waitFor({ state: 'hidden' });
if (await page.getByRole('button', { name: 'Add variation' }).isEnabled()) throw new Error('Unreplayable SGF left edit controls enabled');
const unreplayableBytes = new Uint8Array(await encode(unreplayableSgf));
const savedUnreplayable = await downloadSgf();
if (!equalBytes(savedUnreplayable, unreplayableBytes)) throw new Error('Unreplayable SGF was not downloaded byte-for-byte');
const unreplayableHash = await sha256(savedUnreplayable);

return `Lossless SGF save passed: untouched SHA-256 ${originalHash}; edited SHA-256 ${roundtripHash}; unreplayable SHA-256 ${unreplayableHash}; retained unknown properties, escapes, multiple values, comments, branches, empty node, added variation, and actual downloads`;
