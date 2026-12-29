import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('virtual controls in flight settings match the active layout and survive a reload', async ({ page }) => {
  await page.goto('/games/pixel-flight/index.html');
  const settings = page.getByRole('button', { name: '设置', exact: true });
  const choice = page.getByRole('group', { name: '虚拟按键' });
  await expect(page.locator('.flight-dpad')).toBeVisible();
  await settings.tap();
  await expect(choice.getByText('开启')).toHaveAttribute('aria-pressed', 'true');
  await choice.getByText('关闭').tap();
  await expect(choice.getByText('关闭')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('.flight-virtual-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.flight-dpad')).toBeHidden();
});

test('tablet flight lessons use touch hints even with the virtual keys folded', async ({ page }) => {
  await page.setViewportSize({width: 1024, height: 768});
  await page.goto('/games/pixel-flight/index.html');
  await expect(page.locator('.flight-dpad')).toBeHidden();
  await page.getByRole('button', { name: '飞行教学' }).tap();
  await expect(page.getByRole('status')).toContainText('拖动');
  await page.getByRole('button', { name: '结束教学' }).tap();
  await expect(page.locator('.flight-dpad')).toBeHidden();
});

test('the lesson card clears the leaderboard and flight buttons in both orientations', async ({ page }) => {
  await page.goto('/games/pixel-flight/index.html');
  await page.getByRole('button', { name: '飞行教学' }).tap();
  const lesson = page.getByRole('status');
  for (const [width, height] of [[390, 844], [568, 320], [844, 390], [1366, 1024], [1440, 1024]]) {
    await page.setViewportSize({width, height});
    if (width === 1366) await page.getByRole('button', { name: '显示界面按钮' }).tap();
    if (width >= 1366) await expect(page.getByRole('button', { name: '排行榜' })).toBeVisible();
    await expect(lesson).toBeVisible();
    await expect.poll(() => lesson.evaluate(card => {
      const r = card.getBoundingClientRect();
      return [...document.querySelectorAll('.flight-toolbar button, .flight-touch-console button, .flight-corner-actions button')].filter(button => {
        const b = button.getBoundingClientRect();
        return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
      }).map(button => button.className);
    })).toEqual([]);
  }
});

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

async function openEditor(page, game) {
  const cdp = await page.context().newCDPSession(page);
  const sendTouch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await sendTouch('touchStart', await center(game.getByRole('button', { name: '虚拟按键', exact: true })));
  await expect(game.getByText('拖动按钮调整位置', { exact: true })).toBeVisible();
  await sendTouch('touchEnd');
  return sendTouch;
}

async function finishEditor(game, sendTouch) {
  const done = game.getByRole('button', { name: '完成', exact: true });
  await expect.poll(() => done.evaluate(button => {
    const r = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
  // After a drag the browser may suppress the compatibility click. The
  // editor must accept the native press before the finger is released.
  await sendTouch('touchStart', await center(done));
  await expect(done).toBeHidden();
  await sendTouch('touchEnd');
  // While editing, the same D-pad press starts a drag. Confirm the mode
  // change before rotating the viewport or checking flight input.
  await expect(game.locator('.flight-touch-console')).toHaveAttribute('data-editing', 'false');
  await expect(game.getByText('拖动按钮调整位置', { exact: true })).toBeHidden();
}

test('a saved touch layout is reachable after changing orientation and returns to its original position', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses native Chromium touch input.');
  const game = await openFlight(page);
  const sendTouch = await openEditor(page, game);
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
  await finishEditor(game, sendTouch);
  const portrait = await pos();

  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(async () => (await pos()).height).toBeLessThan(portrait.height);
  await expect.poll(async () => (await pos()).top).toBeGreaterThanOrEqual(5);
  expect((await pos()).bottom).toBeGreaterThanOrEqual(5);
  const toggle = game.locator('.flight-hud-toggle');
  const clearOf = async control => {
    const [pad, tools] = await Promise.all([dpad.boundingBox(), control.boundingBox()]);
    if (!pad || !tools) return false;
    return pad.y >= tools.y + tools.height;
  };
  await expect.poll(() => clearOf(toggle)).toBe(true);
  await toggle.tap();
  await expect.poll(() => clearOf(game.locator('.flight-toolbar'))).toBe(true);
  await toggle.tap();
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

test('dragging onto Done keeps the editor and landscape flight tools usable', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses native Chromium touch input.');
  const game = await openFlight(page);
  const sendTouch = await openEditor(page, game);
  const boost = game.getByRole('button', { name: /推进，按住开启/ });
  const done = game.getByRole('button', { name: '完成', exact: true });
  const target = await center(done);
  await sendTouch('touchStart', await center(boost));
  await sendTouch('touchMove', target);
  await sendTouch('touchEnd');
  await expect.poll(async () => Math.abs((await center(boost)).y - target.y)).toBeLessThan(2);
  await finishEditor(game, sendTouch);
  await expect(boost).toHaveAttribute('aria-pressed', 'false');
  const portrait = await center(boost);
  const help = game.getByRole('button', { name: '操作说明', exact: true });
  const tutorial = game.getByRole('button', { name: '飞行教学', exact: true });
  for (const [width, height] of [[568, 320], [500, 280], [780, 300], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await expect(game.locator('.flight-hud-toggle')).toBeVisible();
    await expect.poll(async () => {
      const [key, info, lesson, missile] = await Promise.all(
        [boost, help, tutorial, game.locator('.flight-face-b')].map(el => el.boundingBox()),
      );
      if (!key || !info || !lesson || !missile) return false;
      return key.y >= Math.max(info.y + info.height, lesson.y + lesson.height) &&
        key.y + key.height <= missile.y;
    }, `no overlap at ${width}`).toBe(true);
    await sendTouch('touchStart', await center(boost));
    await expect(boost).toHaveAttribute('aria-pressed', 'true');
    await sendTouch('touchEnd');
    await expect(boost).toHaveAttribute('aria-pressed', 'false');
    if (width === 568) {
      await help.tap();
      await game.getByRole('button', { name: '关闭操作说明', exact: true }).tap();
      await tutorial.tap();
      await game.getByRole('button', { name: '结束教学', exact: true }).tap();
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => center(boost)).toEqual(portrait);
});

test('short landscape views keep touch controls inside the visible game frame', async ({ page, browserName }) => {
  const game = await openFlight(page);
  for (const [width, height] of [[568, 320], [480, 280], [375, 320], [720, 360], [780, 300], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => game.locator('.flight-shell').evaluate(shell => {
      if (innerWidth < innerHeight || shell.clientHeight > innerHeight) return false;
      const boost = shell.querySelector('.flight-touch-boost').getBoundingClientRect();
      const missile = shell.querySelector('.flight-face-b').getBoundingClientRect();
      if (boost.bottom > missile.top) return false;
      const buttons = [...shell.querySelectorAll('.flight-touch-console button, .flight-corner-actions button, .flight-hud-toggle')];
      return buttons.length > 0 && buttons.every(button => {
        const r = button.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
          button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
    }), String(width)).toBe(true);
    if (width === 568 && browserName === 'chromium') {
      await game.getByRole('button', { name: '显示界面按钮' }).tap();
      const sendTouch = await openEditor(page, game);
      await finishEditor(game, sendTouch);
    }
    await game.getByRole('button', { name: '视角', exact: true }).tap();
  }
});

test('another finger cannot take over an active button drag', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses native Chromium multi-touch input.');
  const game = await openFlight(page);
  const sendTouch = await openEditor(page, game);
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
  await sendTouch('touchStart', await center(game.getByRole('button', { name: '重置', exact: true })));
  await expect.poll(() => center(view)).toEqual(first);
  await sendTouch('touchEnd');
  await finishEditor(game, sendTouch);
});

test('touch layout actions keep keyboard activation and ignore the secondary mouse button', async ({page, browserName}) => {
  test.skip(browserName !== 'chromium', 'Uses native Chromium touch input.');
  const game = await openFlight(page);
  const sendTouch = await openEditor(page, game);
  const dpad = game.locator('.flight-dpad');
  const start = await center(dpad);
  await sendTouch('touchStart', start);
  await sendTouch('touchMove', { ...start, y: start.y - 90 });
  await sendTouch('touchEnd');
  await expect.poll(() => center(dpad)).not.toEqual(start);
  await game.getByRole('button', { name: '重置', exact: true }).press('Enter');
  await expect.poll(() => center(dpad)).toEqual(start);
  const done = game.getByRole('button', { name: '完成', exact: true });
  await done.click({ button: 'right' });
  await expect(done).toBeVisible();
  await done.press('Enter');
  await expect(game.locator('.flight-touch-console')).toHaveAttribute('data-editing', 'false');
});
