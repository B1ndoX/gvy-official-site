import { expect, test } from '@playwright/test';

async function openChooser(page, baseURL) {
  const origin = new URL(baseURL).origin;
  await page.route(url => url.origin !== origin, route => route.abort());
  await page.goto('/?open=games#fleet-games', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-game-card]')).toHaveCount(3);
  await expect(page.locator('[data-game-hub]')).toBeVisible();
  await page.locator('[data-game-preview]').evaluateAll(images => Promise.all(images.map(img => img.decode())));
}

async function expectPlaying(card) {
  const video = card.locator('[data-game-teaser]');
  await expect(video).toHaveCSS('opacity', '1');
  await expect.poll(() => video.evaluate(v => !v.paused && v.muted && v.loop && v.currentTime > 0)).toBe(true);
  await expect(card.page().locator('[data-member-brawl-frame]')).not.toHaveAttribute('src', /.+/);
}

// Compare the actual rewound frame against the poster, allowing for browser YUV conversion.
function firstFrameDifference(card) {
  const video = card.querySelector('video');
  if (video.seeking || video.readyState < 2) return Infinity;
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = source => {
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const poster = pixels(card.querySelector('img'));
  const frame = pixels(video);
  let total = 0;
  for (let i = 0; i < frame.length; i++) {
    if (i % 4 !== 3) total += Math.abs(poster[i] - frame[i]);
  }
  return total / (canvas.width * canvas.height * 3);
}

test('desktop cards play on hover and return to their matching first frame', async ({ page, baseURL }) => {
  await openChooser(page, baseURL);
  await expect(page.locator('[data-game-teaser][src]')).toHaveCount(0);
  for (const name of ['members', 'ships', 'flight']) {
    const card = page.locator(`[data-game-card="${name}"]`);
    const video = card.locator('[data-game-teaser]');
    await card.hover();
    await expectPlaying(card);
    const { poster, declared, aspect } = await card.evaluate(el => {
      const img = el.querySelector('img');
      const v = el.querySelector('video');
      return {
        poster: [img.naturalWidth, img.naturalHeight],
        declared: [Number(img.getAttribute('width')), Number(img.getAttribute('height'))],
        aspect: v.videoWidth / v.videoHeight,
      };
    });
    expect(poster).toEqual(declared);
    expect(aspect).toBeCloseTo(poster[0] / poster[1], 4);
    await page.mouse.move(1, 1);
    await expect(video).toHaveJSProperty('paused', true);
    await expect(video).toHaveJSProperty('currentTime', 0);
    await expect(video).toHaveCSS('opacity', '0');
    await expect.poll(() => card.evaluate(firstFrameDifference)).toBeLessThan(8);
  }
});

test.describe('touch card previews', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('a tablet dock keeps still posters and resumes previews when restored', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await openChooser(page, baseURL);
    const playing = page.locator('[data-game-card].is-previewing');
    await expect(playing).toHaveCount(1);
    await expect(page.locator('[data-game-teaser][src]')).toHaveCount(1);
    await page.locator('[data-member-brawl-minimize]').tap();
    await expect(page.locator('.member-brawl-dock-preview')).toBeVisible();
    // Let visibility changes from the new dock geometry reach the observer.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator('[data-game-teaser][src]')).toHaveCount(0);
    await expect(playing).toHaveCount(0);
    await page.locator('.member-brawl-dock-preview').tap();
    await expect(playing).toHaveCount(1);
    await expectPlaying(playing);
  });

  test('a failed ship launch does not leave an alert in a new chooser session', async ({ page, baseURL }) => {
    await page.route(/\/fleet-members\.js(?:\?|$)/, route => route.fulfill({
      contentType: 'text/javascript', body: 'window.__gvyFleetRoster = { members: [] };',
    }));
    await openChooser(page, baseURL);
    await page.locator('[data-game-select="ships"]').tap();
    const status = page.locator('[data-game-status]');
    await expect(status).toContainText('名单暂不可用');
    await page.locator('[data-member-brawl-close]').tap();
    await page.locator('[data-member-brawl-open]').tap();
    await expect(page.locator('[data-game-hub]')).toBeVisible();
    await expect(status).toBeEmpty();
  });

  for (const reducedMotion of ['no-preference', 'reduce']) {
    test(`scrolling to pixel flight with motion set to ${reducedMotion}`, async ({ page, baseURL }) => {
      await page.emulateMedia({ reducedMotion });
      await openChooser(page, baseURL);
      const card = page.locator('[data-game-card="flight"]');
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeInViewport({ ratio: 0.55 });
      if (reducedMotion === 'reduce') {
        await expect(card.locator('[data-game-preview]')).toBeVisible();
        await expect(page.locator('[data-game-teaser][src]')).toHaveCount(0);
        await expect(page.locator('[data-member-brawl-frame]')).not.toHaveAttribute('src', /.+/);
      } else {
        await expectPlaying(card);
      }
    });
  }
});
