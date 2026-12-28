import { expect, test } from "@playwright/test";
import { collectRuntimeFailures, checkOperationSources } from "./smoke-checks.js";
import { observePlayback } from "./playback-audit.js";

test("responsive navigation shows every destination and leaves section headings clear", async ({ page }) => {
  // Load the initial fragment at the first size. A pending desktop fragment
  // scroll can otherwise land after the first mobile navigation click.
  const sizes = [[320,568], [390,844], [667,375], [768,1024], [1024,768], [1200,800], [1440,900]];
  await page.setViewportSize({ width: sizes[0][0], height: sizes[0][1] });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#fleet-signal");
  await page.waitForFunction(() => window.__gvyCinematicHomepage);
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const nav = page.locator("[data-command-nav]");
    const links = nav.locator(".nav-item");
    await expect(links).toHaveCount(6);
    expect(await links.evaluateAll(items => items.every(item => {
      const rect = item.getBoundingClientRect(), rail = item.parentElement.getBoundingClientRect();
      return rect.left >= rail.left - 1 && rect.right <= rail.right + 1 && rect.height >= 44;
    })), String(width)).toBe(true);
    // A resize can reflow the page between two remote boundingBox calls.
    expect(await page.evaluate(() => {
      const copy = document.querySelector(".signal-story").getBoundingClientRect();
      const emblem = document.querySelector(".signal-logo").getBoundingClientRect();
      return emblem.bottom <= copy.top || copy.right <= emblem.left;
    }), String(width)).toBe(true);
    for (const [id, title] of [["operations", ".operations-route-cue"], ["archive", ".system-label"]]) {
      await nav.locator('a[href="#' + id + '"]').click();
      await expect.poll(() => page.locator("#" + id + " " + title).evaluate(element => {
        const heading = element.getBoundingClientRect();
        const header = document.querySelector("[data-command-nav]").getBoundingClientRect();
        return heading.top >= header.bottom && heading.bottom <= innerHeight;
      }), id + " at " + width).toBe(true);
    }
  }
});

test("reduced motion exposes all four distinct operation scenes without inert switches", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#operations");
  await expect(page.locator(".operation-progress")).toBeHidden();
  await expect(page.locator(".operation-copy")).toHaveCount(4);
  let bottom = 0;
  for (const item of await page.locator(".operation-copy").all()) {
    await expect(item).toHaveCSS("opacity", "1");
    const box = await item.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(bottom - 1);
    bottom = box.y + box.height;
  }
});

test("mobile cold startup keeps immediate reverse scrolling stable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const runtimeFailures = collectRuntimeFailures(page);
  await page.route(/fleet-hero-\d+-mobile-720p-v1\.mp4/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_800));
    await route.abort("failed");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const initial = await page.evaluate(() => ({
    fullHeight: getComputedStyle(document.documentElement).getPropertyValue("--gvy-mobile-full-height").trim(),
    heroHeight: document.querySelector("[data-hero-sequence]")?.getBoundingClientRect().height,
    scrollHeight: document.documentElement.scrollHeight,
    heroState: document.querySelector("[data-hero-shell]")?.dataset.heroState,
    videoReadyState: document.querySelector("[data-hero-video]")?.readyState,
  }));
  expect(initial.fullHeight).toBe("844px");
  expect(initial.heroState).toBe("loading");
  expect(initial.videoReadyState).toBeLessThan(2);

  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(150);
  const downwardPosition = await page.evaluate(() => window.scrollY);
  expect(downwardPosition).toBeGreaterThan(0);
  await page.mouse.wheel(0, -500);
  await page.waitForTimeout(220);
  const upwardPosition = await page.evaluate(() => window.scrollY);
  expect(upwardPosition).toBeLessThan(downwardPosition);

  const afterReverse = await page.evaluate(() => ({
    fullHeight: getComputedStyle(document.documentElement).getPropertyValue("--gvy-mobile-full-height").trim(),
    heroHeight: document.querySelector("[data-hero-sequence]")?.getBoundingClientRect().height,
    scrollHeight: document.documentElement.scrollHeight,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  expect(afterReverse.fullHeight).toBe(initial.fullHeight);
  expect(afterReverse.heroHeight).toBeCloseTo(initial.heroHeight, 3);
  expect(afterReverse.scrollHeight).toBe(initial.scrollHeight);
  expect(afterReverse.horizontalOverflow).toBe(false);
  expect(runtimeFailures).toEqual([]);
});

test("2K 16:9 keeps the dedicated pacing and selects the available 1440p hero", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  const runtimeFailures = collectRuntimeFailures(page);
  await page.addInitScript(() => {
    localStorage.setItem("gvy-command-hero-video:v6", JSON.stringify({ index: 1, selectedAt: Date.now() }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const state = await page.evaluate(() => {
    const hero = document.querySelector("[data-hero-sequence]");
    const video = document.querySelector("[data-hero-video]");
    const operations = document.querySelector("[data-operations-section]");
    return {
      heroHeight: hero.getBoundingClientRect().height,
      heroQuality: video.dataset.heroVideoQuality,
      heroSource: video.src,
      operationsMinHeight: Number.parseFloat(getComputedStyle(operations).minHeight),
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

  expect(state.heroHeight).toBeCloseTo(3600, 0);
  expect(state.operationsMinHeight).toBeCloseTo(4752, 0);
  expect(state.heroQuality).toBe("1440p");
  expect(state.heroSource).toMatch(/fleet-hero-02-1440p-v4\.mp4/);
  expect(state.horizontalOverflow).toBe(false);
  expect(runtimeFailures).toEqual([]);
});

test("transient stalled and waiting events preserve the playing hero and locked source", async ({ page, browserName }) => {
  const audit = await observePlayback(page, browserName);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-hero-shell]")).toHaveAttribute("data-hero-state", "playing");
  const before = await page.locator("[data-hero-video]").evaluate((video) => {
    const state = { src: video.src, time: video.currentTime };
    video.dispatchEvent(new Event("stalled"));
    video.dispatchEvent(new Event("waiting"));
    return state;
  });
  const primary = (await audit.snapshot()).media.find(video => video.role === "hero");
  expect(primary.rebufferCount).toBeGreaterThan(0);
  expect(primary.firstWait).toMatchObject({ buffered: expect.any(Array), readyState: expect.any(Number),
    currentTime: expect.any(Number), beforeFirstFrame: expect.any(Boolean) });
  await expect(page.locator("[data-hero-shell]")).toHaveAttribute("data-hero-state", "playing");
  await expect.poll(() => page.locator("[data-hero-video]").evaluate((v) => v.currentTime)).toBeGreaterThan(before.time);
  expect(await page.locator("[data-hero-video]").evaluate((v) => v.src)).toBe(before.src);
});

test("operation state follows both breakpoint directions without duplicate players", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await checkOperationSources(page);
  const section = page.locator("[data-operations-section]");
  for (let i = 0; i < 2; i++) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("[data-operation-visual='3']").evaluate((v) => v.scrollIntoView({ block: "center" }));
    await expect(section).toHaveAttribute("data-operation-active", "3");
    await expect.poll(() => section.locator("video").nth(3).evaluate((v) => !!v.src && !v.paused)).toBe(true);
    await page.setViewportSize({ width: 1512, height: 982 });
    await page.getByRole("button", { name: "切换到工业与资源", exact: true }).click();
    await expect(section).toHaveAttribute("data-operation-active", "1");
    await expect.poll(() => section.locator("video").evaluateAll((vs) => vs.filter((v) => v.src && !v.paused).length)).toBe(1);
  }
});
