const context = await page.context().browser().newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
});
try {
  const phone = await context.newPage();
  const cdp = await context.newCDPSession(phone);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000,
  });
  await phone.goto('http://127.0.0.1:8768/examples/board.html');
  const board = phone.getByRole('application');
  const reset = phone.getByRole('button', { name: 'New game' });
  const waitForTurn = text => phone.waitForFunction(t => document.querySelector('.demo-status')?.textContent.startsWith(t), text);
  await waitForTurn('Black to play');
  const { width, height } = await board.boundingBox();
  await board.tap({ position: { x: width * 0.5, y: height * 0.492 } });
  await waitForTurn('White to play');
  await board.tap({ position: { x: width * 0.547, y: height * 0.492 } });
  await waitForTurn('Black to play');
  await phone.setViewportSize({ width: 844, height: 390 });
  await reset.tap();
  const rotated = await board.boundingBox();
  await board.tap({ position: { x: rotated.width * 0.5, y: rotated.height * 0.492 } });
  await waitForTurn('White to play');
} finally {
  await context.close();
}
return '3× touch, 4× CPU throttle, constrained network, rotation, and reset passed';
