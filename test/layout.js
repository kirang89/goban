// The board fits any width: controls beside it on wide containers, under it on narrow ones,
// navigation always under the board, and nothing wider than the page. Each width is an iframe,
// so the check doesn't depend on the test browser's window size.
await page.goto('http://127.0.0.1:8768/test/fixture.html');
// One width per evaluation, so no single step runs long.
const failures = [];
for (const [width, beside] of [[1440, true], [1024, true], [760, false], [390, false]]) {
  failures.push(...await page.evaluate(async ([width, beside]) => {
    const failures = [];
    const frame = document.createElement('iframe');
    frame.style.cssText = `width:${width}px;height:1200px;border:0;display:block`;
    frame.src = '../examples/board.html';
    document.body.append(frame);
    await new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    const doc = frame.contentDocument;
    // The board mounts after its artwork loads; give a busy machine time.
    for (let i = 0; i < 300 && !(doc.querySelector('.goban-side') && doc.querySelector('[role="application"] canvas')); i++) await new Promise(r => setTimeout(r, 50));
    const box = el => el.getBoundingClientRect();
    const board = box(doc.querySelector('[role="application"]'));
    const side = box(doc.querySelector('.goban-side'));
    const steps = box(doc.querySelector('.goban-steps'));
    const canvas = box(doc.querySelector('[role="application"] canvas'));
    const overflow = doc.documentElement.scrollWidth - frame.contentWindow.innerWidth;
    if (overflow > 0) failures.push(`${width}px overflows by ${overflow}px`);
    if (beside ? side.left < board.right - 1 : side.top < steps.bottom - 1) failures.push(`${width}px: controls should be ${beside ? 'beside' : 'under'} the board`);
    if (steps.top < board.bottom - 1) failures.push(`${width}px: navigation is not under the board`);
    if (canvas.width > board.width + 1) failures.push(`${width}px: the board is wider than its place`);
    frame.remove();
    return failures;
  }, [width, beside]));
}
const result = failures.length ? failures.join('; ') : 'ok';
if (result !== 'ok') throw new Error(result);
return 'Layout fits at 1440, 1024, 760 and 390 px, with controls beside or under the board as space allows';
