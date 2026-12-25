import { expect, test } from "@playwright/test";
import { collectRuntimeFailures, checkOperationSources, checkRosterImages } from "./smoke-checks.js";

test("desktop homepage, gallery and member arena remain operational", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const runtimeFailures = collectRuntimeFailures(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });

  await expect(page).toHaveTitle(/星远 GVY/);
  await expect(page.locator("[data-hero-shell]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await checkOperationSources(page);

  const gallery = page.locator("[data-archive-grid]");
  const galleryViewport = page.locator(".archive-grid-viewport");
  await galleryViewport.scrollIntoViewIfNeeded();
  const originals = gallery.locator("button[data-archive-open]:not([data-archive-clone])");
  await expect(gallery.locator("[data-archive-clone]")).toHaveCount(await originals.count());
  await expect(gallery.locator("button[data-archive-clone]")).toHaveCount(0);
  const playback = page.locator("[data-archive-carousel-toggle]");
  await playback.click();
  const pausedAt = await galleryViewport.evaluate((element) => element.scrollLeft);
  await page.waitForTimeout(450);
  const pausedAfter = await galleryViewport.evaluate((element) => element.scrollLeft);
  expect(Math.abs(pausedAfter - pausedAt)).toBeLessThan(1);

  const bounds = await galleryViewport.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.move(bounds.x + bounds.width * 0.65, bounds.y + bounds.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.35, bounds.y + bounds.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator("[data-archive-dialog]")).not.toHaveAttribute("open", "");

  const targetPhoto = originals.nth(Math.min(2, (await originals.count()) - 1));
  const expectedSource = await targetPhoto.locator("source").getAttribute("srcset");
  await targetPhoto.click();
  await expect(page.locator("[data-archive-dialog]")).toHaveAttribute("open", "");
  await expect(page.locator("[data-archive-dialog-image]")).toHaveAttribute("srcset", expectedSource);
  await page.locator("[data-archive-close]").click();

  const brawlOpener = page.locator("[data-member-brawl-open]");
  await brawlOpener.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await expect(brawlOpener).toBeVisible();
  await brawlOpener.click();
  await page.locator('[data-game-select="members"]').click();
  await expect(page.locator("[data-member-brawl-dialog]")).toHaveAttribute("open", "");
  const arena = page.frameLocator("[data-member-brawl-frame]");
  await arena.locator("[data-brawl-start]").click();
  await checkRosterImages(arena);
  await page.locator("[data-member-brawl-close]").click();

  expect(runtimeFailures).toEqual([]);
});
