// SGF files through the review sidebar: open, a bad file, browse the tree, comment, save.
await page.goto('http://127.0.0.1:8768/examples/board.html?mode=review');
await page.getByRole('application').waitFor();
// Run code in the page itself (some drivers evaluate in an isolated world).
const inPage = code => page.evaluate(code => {
  const script = document.createElement('script');
  script.textContent = code;
  document.documentElement.append(script);
  script.remove();
}, code);
// Capture what Save SGF downloads, and choose files without a file dialog.
await inPage(`
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && this.href.startsWith('blob:')) {
      fetch(this.href).then(r => r.arrayBuffer()).then(b => {
        document.documentElement.dataset.saved = Array.from(new Uint8Array(b)).join(',');
        document.documentElement.dataset.savedName = this.download;
      });
      return;
    }
    return click.call(this);
  };`);
const open = async (name, bytes) => {
  await page.evaluate(([name, bytes]) => {
    const input = document.querySelector('.goban input[type="file"]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], name));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  }, [name, bytes]);
  await page.waitForTimeout(300);
};
const save = async () => {
  await page.evaluate(() => { delete document.documentElement.dataset.saved; });
  await page.getByRole('button', { name: 'Save SGF' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.saved !== undefined, undefined, { timeout: 10_000 });
  return page.evaluate(() => [document.documentElement.dataset.saved, document.documentElement.dataset.savedName]);
};
const fetchBytes = url => page.evaluate(async url => Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer())), url);
const tree = page.getByRole('region', { name: 'Move tree' });
const position = () => page.locator('.goban-steps output').textContent();

for (const name of ['capture.sgf', 'handicap.sgf', 'marked-variation.sgf']) {
  const bytes = await fetchBytes(`./sgf/${name}`);
  await open(name, bytes);
  if (await position() !== 'Start') { throw new Error(`${name} did not open at the start`); }
  const [saved, savedName] = await save();
  if (saved !== bytes.join(',') || savedName !== name) { throw new Error(`${name} did not save byte for byte under its name`); }
}

// A file with Windows line ends, spaces, and no final newline saves exactly too.
const plain = await page.evaluate(() => Array.from(new TextEncoder().encode('(;FF[4]GM[1]SZ[9]\r\nC[Two  spaces ]\r\n;B[ee];W[cc])  ')));
await open('plain.sgf', plain);
const [savedPlain] = await save();
if (savedPlain !== plain.join(',')) { throw new Error('A file with no final newline did not save byte for byte'); }

// A bad file is refused with a reason, and the open game stays.
const nodes = await tree.getByRole('button').count();
await open('broken.sgf', await page.evaluate(() => Array.from(new TextEncoder().encode('(;GM[1]SZ[9];B[zz'))));
if (!/isn’t a valid SGF/.test(await page.locator('.goban-message').textContent())) { throw new Error('A bad file gave no reason'); }
if (await tree.getByRole('button').count() !== nodes) { throw new Error('A bad file replaced the open game'); }

// Browse the tree, comment on a variation, and save the edit.
const buttons = tree.getByRole('button');
await buttons.nth((await buttons.count()) - 1).click();
const where = await position();
if (where === 'Start') { throw new Error('Choosing a move in the tree did not go there'); }
await page.getByLabel('Comment').fill('A new thought');
await page.getByLabel('Comment').blur();
const [edited] = await save();
const text = await page.evaluate(bytes => new TextDecoder().decode(new Uint8Array(bytes.split(',').map(Number))), edited);
if (!text.includes('C[A new thought]')) { throw new Error('The saved file does not have the comment'); }
await open('edited.sgf', edited.split(',').map(Number));
await buttons.nth((await buttons.count()) - 1).click();
if (await page.getByLabel('Comment').inputValue() !== 'A new thought') { throw new Error('The comment did not survive saving and reopening'); }
return 'Opening and saving the three examples byte for byte, refusing a bad file, browsing the tree, and saving a comment passed';
