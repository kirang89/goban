// Stone sound: a configure setting, off until turned on, heard for every stone placed.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
// Run in the page itself, so audio playback can be counted (some drivers evaluate in an isolated world).
const inPage = code => page.evaluate(code => {
  const script = document.createElement('script');
  script.type = 'module';
  script.textContent = code;
  document.documentElement.append(script);
  script.remove();
}, code);
await inPage(`
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    document.documentElement.dataset.plays = String(Number(document.documentElement.dataset.plays ?? 0) + 1);
    return play.call(this).catch(() => {});
  };
  const { createBoard, newGame, play: playMove } = await import('../src/index.mjs');
  window.playMove = playMove;
  window.board = await createBoard(document.querySelector('main'), { game: newGame({ size: 9 }) });
  document.documentElement.dataset.ready = '1';`);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
const plays = () => page.evaluate(() => Number(document.documentElement.dataset.plays ?? 0));
const loaded = () => page.evaluate(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/stone-sound.mjs')));
const setSound = on => inPage(`window.board.configure({ sound: ${on} }).then(s => { document.documentElement.dataset.sound = String(s.sound); });`);
const soundSetting = () => page.evaluate(() => document.documentElement.dataset.sound);
const surface = page.getByRole('application');
const box = await surface.boundingBox();
const click = (fx, fy) => surface.click({ position: { x: box.width * fx, y: box.height * fy } });
try {
  await inPage(`window.board.configure({}).then(s => { document.documentElement.dataset.sound = String(s.sound); });`);
  await page.waitForFunction(() => document.documentElement.dataset.sound !== undefined);
  if (await soundSetting() !== 'false') { throw new Error('Stone sound should start off'); }
  await click(0.5, 0.5);
  if (await plays() !== 0 || await loaded()) { throw new Error('Sound played or loaded while switched off'); }
  await setSound(true);
  await page.waitForTimeout(300);
  if (await soundSetting() !== 'true') { throw new Error('configure did not report the sound on'); }
  await click(0.6, 0.5);
  if (await plays() !== 1) { throw new Error('A stone played by a person was silent'); }
  await click(0.6, 0.5);
  if (await plays() !== 1) { throw new Error('A refused move made a sound'); }
  // A move made by code is heard too.
  await inPage(`window.board.show(window.playMove(window.board.state, { x: 1, y: 1 }).game);`);
  await page.waitForTimeout(200);
  if (await plays() !== 2) { throw new Error('A stone played by code was silent'); }
  // Navigation and marks aren't placements.
  await page.getByRole('button', { name: 'Previous move' }).click();
  await page.getByRole('button', { name: 'Next move' }).click();
  if (await plays() !== 2) { throw new Error('Moving through the game made a sound'); }
  await setSound(false);
  await page.waitForTimeout(100);
  await click(0.3, 0.3);
  if (await plays() !== 2) { throw new Error('Sound played after switching it off'); }
  // createBoard takes sound too: the clip loads before the board resolves.
  await inPage(`window.board.destroy();
    const { createBoard, newGame } = await import('../src/index.mjs');
    window.board = await createBoard(document.querySelector('main'), { game: newGame({ size: 9 }), sound: true });
    document.documentElement.dataset.sound = String(window.board.settings.sound);
    document.documentElement.dataset.ready = '2';`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '2');
  if (await soundSetting() !== 'true') { throw new Error('createBoard({ sound: true }) did not report the sound on'); }
  await click(0.5, 0.5);
  if (await plays() !== 3) { throw new Error('A board created with sound was silent'); }
} finally {
  await inPage(`window.board.destroy();`);
}
return 'Stone sound starts off, is set through configure, loads only when switched on, sounds for every stone placed, and stays silent for refused moves, navigation, and when off';
