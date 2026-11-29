import { expect, test } from '@playwright/test';

const dialogSelector = '[data-member-brawl-dialog]';
const landscapeSelector = '[data-member-brawl-landscape]';

async function enterFlight(page) {
  await page.goto('/?open=games#fleet-games');
  await page.locator('[data-game-select="flight"]').click();
  const game = page.frameLocator('[data-member-brawl-frame]');
  await expect(game.locator('canvas[role="img"]')).toBeVisible();
  return game;
}

async function landscapeSize(page) {
  const frame = await page.locator('[data-member-brawl-frame]').elementHandle();
  return (await frame.contentFrame()).evaluate(() => ({ width: innerWidth, height: innerHeight }));
}

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
  test.describe(`landscape fallback ${viewport.width}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });
    test('landscape has real child dimensions, working controls, and reversible orientation without reloading', async ({ page, browserName }) => {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = undefined;
        Object.defineProperty(screen.orientation, 'lock', { value: undefined, configurable: true });
      });
      const game = await enterFlight(page);
      const frame = page.frames().find(frame => frame.url().includes('/games/pixel-flight/'));
      await frame.evaluate(() => { window.landscapeSession = 'retained'; });
      await page.locator(landscapeSelector).click();
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-landscape-rotated', 'true');
      const size = await landscapeSize(page);
      expect(size.width).toBeGreaterThan(size.height);
      expect(size.width).toBe(viewport.height);
      const bounds = await page.locator(dialogSelector).boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(-1);
      expect(bounds.y).toBeGreaterThanOrEqual(-1);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
      await expect(page.locator('[data-member-brawl-minimize]')).toBeHidden();
      await expect(page.locator('[data-member-brawl-rotate-hint]')).toHaveCount(0);

      // Parent rotation must not swap the child's input axes. Check real input,
      // rather than dispatching a fabricated child-document pointer event.
      // Phone landscape keeps the view clear: the toolbar waits behind the corner button.
      await expect(game.locator('.flight-toolbar')).toBeHidden();
      await game.getByRole('button', { name: '显示界面按钮', exact: true }).click();
      await expect(game.locator('.flight-toolbar')).toBeVisible();
      if (viewport.width > 600) await game.getByRole('button', { name: '虚拟按键', exact: true }).click();
      await game.getByRole('button', { name: '隐藏界面按钮', exact: true }).click();
      await expect(game.locator('.flight-toolbar')).toBeHidden();
      const right = game.getByRole('button', { name: '方向右', exact: true });
      const button = await right.boundingBox();
      const x = button.x + button.width / 2, y = button.y + button.height / 2;
      if (browserName === 'chromium') {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
        await expect(right).toHaveAttribute('aria-pressed', 'true');
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else {
        await page.mouse.move(x, y); await page.mouse.down();
        await expect(right).toHaveAttribute('aria-pressed', 'true');
        await page.mouse.up();
      }
      await expect(right).toHaveAttribute('aria-pressed', 'false');
      await game.getByRole('button', { name: '显示界面按钮', exact: true }).click();
      await expect(game.locator('.flight-toolbar')).toBeVisible();
      await game.getByRole('button', { name: '设置', exact: true }).click();
      await expect(game.getByRole('button', { name: '返回游戏', exact: true })).toBeVisible();
      await game.getByRole('button', { name: '返回游戏', exact: true }).click();
      await game.getByRole('button', { name: '隐藏界面按钮', exact: true }).click();
      await expect(game.locator('.flight-toolbar')).toBeHidden();

      await page.setViewportSize({ width: viewport.height, height: viewport.width });
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-landscape-rotated', 'false');
      const actual = await landscapeSize(page);
      expect(actual.width).toBeGreaterThan(actual.height);
      await page.setViewportSize(viewport);
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-landscape-rotated', 'true');
      expect(await frame.evaluate(() => window.landscapeSession)).toBe('retained');
      await page.locator(landscapeSelector).click();
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-window-maximized', 'false');
      expect((await landscapeSize(page)).width).toBeLessThan((await landscapeSize(page)).height);
      await page.locator(landscapeSelector).click();
      await page.locator('[data-game-back]').click();
      await expect(page.locator('[data-member-brawl-frame]')).not.toHaveAttribute('src', /.+/);
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-landscape-rotated', 'false');
      expect(errors).toEqual([]);
    });
  });
}

test.describe('native fullscreen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('a rejected orientation lock still renders landscape and system fullscreen exit restores it', async ({ page }) => {
    await page.addInitScript(() => {
      let fullscreen = null;
      Object.defineProperty(document, 'fullscreenElement', { get: () => fullscreen, configurable: true });
      Element.prototype.requestFullscreen = async () => { fullscreen = document.documentElement; };
      document.exitFullscreen = async () => { fullscreen = null; document.dispatchEvent(new Event('fullscreenchange')); };
      Object.defineProperty(screen.orientation, 'lock', { value: async () => { throw new DOMException('unsupported', 'NotSupportedError'); }, configurable: true });
    });
    await enterFlight(page);
    await page.locator(landscapeSelector).click();
    await expect(page.locator(dialogSelector)).toHaveAttribute('data-landscape-rotated', 'true');
    expect((await landscapeSize(page)).width).toBe(844);
    await page.evaluate(() => document.exitFullscreen());
    await expect(page.locator(dialogSelector)).toHaveAttribute('data-window-maximized', 'false');
    await expect(page.locator(landscapeSelector)).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('the other games use the same landscape owner', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const game of ['members', 'ships']) {
    test(`${game} gets a landscape document and closing unloads it`, async ({ page }) => {
      await page.addInitScript(() => { Element.prototype.requestFullscreen = undefined; });
      await page.goto('/?open=games#fleet-games');
      await page.locator(`[data-game-select="${game}"]`).click();
      const child = page.frameLocator('[data-member-brawl-frame]');
      await expect(game === 'members' ? child.locator('[data-brawl-start]') : child.getByRole('button', { name: '开始战斗', exact: true })).toBeVisible();
      await page.locator(landscapeSelector).click();
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-landscape-rotated', 'true');
      const size = await landscapeSize(page);
      expect(size.width).toBe(844);
      expect(size.width).toBeGreaterThan(size.height);
      await page.locator('[data-member-brawl-close]').click();
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-window-state', 'closed');
      await expect(page.locator('[data-member-brawl-frame]')).not.toHaveAttribute('src', /.+/);
      await expect(page.locator(dialogSelector)).toHaveAttribute('data-landscape-rotated', 'false');
    });
  }
});
