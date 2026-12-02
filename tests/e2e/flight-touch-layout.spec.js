import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function openFlight(page) {
  await page.goto('/?open=games#fleet-games');
  await page.locator('[data-game-select="flight"]').tap();
  const game = page.frameLocator('[data-member-brawl-frame]');
  await expect(game.locator('.flight-dpad')).toBeVisible();
  return game;
}

async function center(locator, id = 1) {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: x + width / 2, y: y + height / 2, id };
}

async function openEditor(game, sendTouch) {
  await sendTouch('touchStart', await center(game.getByRole('button', { name: '虚拟按键', exact: true })));
  await expect(game.getByText('拖动按钮调整位置', { exact: true })).toBeVisible();
  await sendTouch('touchEnd');
}

test('a saved touch layout is reachable after changing orientation and returns to its original position', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses native Chromium touch input.');
  const game = await openFlight(page);
  const cdp = await page.context().newCDPSession(page);
  const sendTouch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await openEditor(game, sendTouch);
  const dpad = game.locator('.flight-dpad');
  const point = await center(dpad);
  await sendTouch('touchStart', point);
  await sendTouch('touchMove', { ...point, y: 215 });
  await sendTouch('touchEnd');
  const shell = game.locator('.flight-shell');
  const pos = () => shell.evaluate(element => {
    const area = element.getBoundingClientRect();
    const button = element.querySelector('.flight-dpad').getBoundingClientRect();
    return { top: button.top - area.top, bottom: area.bottom - button.bottom, height: area.height };
  });
  await expect.poll(async () => (await pos()).top).toBeLessThan(180);
  await game.getByRole('button', { name: '完成', exact: true }).tap();
  const portrait = await pos();

  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(async () => (await pos()).height).toBeLessThan(portrait.height);
  await expect.poll(async () => (await pos()).top).toBeGreaterThanOrEqual(5);
  expect((await pos()).bottom).toBeGreaterThanOrEqual(5);
  const right = game.getByRole('button', { name: '方向右', exact: true });
  await sendTouch('touchStart', await center(right));
  await expect(right).toHaveAttribute('aria-pressed', 'true');
  await sendTouch('touchEnd');
  await expect(right).toHaveAttribute('aria-pressed', 'false');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(pos).toEqual(portrait);
  await page.reload();
  await page.locator('[data-game-select="flight"]').tap();
  await expect.poll(pos).toEqual(portrait);
});

test('another finger cannot take over an active button drag', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses native Chromium multi-touch input.');
  const game = await openFlight(page);
  const cdp = await page.context().newCDPSession(page);
  const sendTouch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await openEditor(game, sendTouch);
  const view = game.getByRole('button', { name: '视角', exact: true });
  const boost = game.getByRole('button', { name: /推进，按住开启/ });
  const first = await center(view);
  const second = await center(boost, 2);
  await sendTouch('touchStart', first);
  await sendTouch('touchStart', first, second);
  await sendTouch('touchMove', { ...first, y: first.y - 140 }, second);
  await sendTouch('touchEnd');
  await expect.poll(async () => (await center(view)).y).toBeLessThan(first.y - 100);
  await expect.poll(() => center(boost, 2)).toEqual(second);
  await expect(boost).toHaveAttribute('aria-pressed', 'false');
  await game.getByRole('button', { name: '重置', exact: true }).tap();
  await expect.poll(() => center(view)).toEqual(first);
  await game.getByRole('button', { name: '完成', exact: true }).tap();
  await expect(game.getByText('拖动按钮调整位置', { exact: true })).toBeHidden();
});
