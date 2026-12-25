import { expect, test } from "@playwright/test";
import { collectRuntimeFailures, checkRosterImages, readFleetRoster } from "./smoke-checks.js";

test("arena start waits for deferred scripts before accepting the first click", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const runtimeFailures = collectRuntimeFailures(page);
  let releaseScript;
  const scriptGate = new Promise((resolve) => { releaseScript = resolve; });
  await page.route(/\/assets\/vendor\/matter\.min\.js(?:\?|$)/, async (route) => {
    await scriptGate;
    await route.continue();
  });
  await page.goto("/member-brawl.html", { waitUntil: "commit" });
  const start = page.locator("[data-brawl-start]");
  try {
    await expect(start).toHaveCount(1);
    await expect(start).toHaveAttribute("hidden", "");
    await expect(start).toBeHidden();
  } finally {
    releaseScript();
  }
  await expect(start).toBeVisible();
  await expect(start).toBeEnabled();
  expect(await start.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await start.click();
  await checkRosterImages(page);
  const fighter = page.locator(".member-fighter:not([hidden])").first();
  await expect.poll(() => fighter.evaluate((v) => getComputedStyle(v).transform)).not.toBe("none");
  const firstPosition = await fighter.evaluate((v) => getComputedStyle(v).transform);
  await expect.poll(() => fighter.evaluate((v) => getComputedStyle(v).transform)).not.toBe(firstPosition);
  expect(runtimeFailures).toEqual([]);
});

test("arena consumes the current local snapshot and safely displays changed member names without contacting RSI", async ({ page }) => {
  const failures = collectRuntimeFailures(page);
  const upstream = [];
  const rosterRequests = [];
  page.on("request", (request) => { if (/^https:\/\/(?:cdn\.)?robertsspaceindustries\.com\//.test(request.url())) upstream.push(request.url()); });
  page.on("request", (request) => { if (/fleet-members\.js|fleet-command-brawl\.js|\/member-avatars\//.test(request.url())) rosterRequests.push(request.url()); });
  const avatar = readFleetRoster().members[0].avatar;
  let names = ['<img src=x onerror="window.unexpectedRosterMarkup=1">', "成员甲 & 成员乙"];
  await page.route(/\/assets\/js\/fleet-members\.js(?:\?|$)/, (route) => route.fulfill({
    contentType: "text/javascript", body: `window.__gvyFleetRoster = ${JSON.stringify({ members: names.map((name) => ({ name, rank: "星舰船员", avatar })) })};`,
  }));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__gvyCinematicHomepage));
  expect(rosterRequests).toEqual([]);
  await page.goto("/member-brawl.html");
  await page.locator("[data-brawl-start]").click();
  await expect(page.locator(".member-fighter")).toHaveCount(2);
  expect(await page.locator(".fighter-name").allTextContents()).toEqual(names);
  await expect(page.locator(".fighter-name img")).toHaveCount(0);
  expect(await page.evaluate(() => window.unexpectedRosterMarkup)).toBeUndefined();
  names = ["改名后的成员", "新加入的成员", "第三位成员"];
  await page.reload();
  await page.locator("[data-brawl-start]").click();
  await expect(page.locator(".member-fighter")).toHaveCount(3);
  expect(await page.locator(".fighter-name").allTextContents()).toEqual(names);
  expect(upstream).toEqual([]);
  expect(failures).toEqual([]);
});

test("docking keeps one live arena and only the dock close unloads its document", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("[data-member-brawl-open]").evaluate((v) => v.click());await page.locator('[data-game-select="members"]').click();
  const arena = page.frameLocator("[data-member-brawl-frame]");
  await arena.locator("[data-arena-mode]").selectOption("classic");
  await arena.locator("[data-brawl-start]").click();
  const frame = page.frames().find((f) => f.url().includes("member-brawl.html"));
  await frame.evaluate(() => { window.__arenaAuditIdentity = true; });
  const before = await frame.evaluate(() => window.__gvyArena.snapshot().simTime);
  await page.locator("[data-member-brawl-close]").click();
  await expect(page.locator("[data-member-brawl-dialog]")).toHaveAttribute("data-window-state", "docked");
  await expect.poll(() => frame.evaluate(() => window.__gvyArena.snapshot().simTime)).toBeGreaterThan(before + 250);
  await page.locator("[data-member-brawl-restore]").first().click();
  expect(await frame.evaluate(() => window.__arenaAuditIdentity)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-member-brawl-dialog]")).toHaveAttribute("data-window-state", "docked");
  await page.locator("[data-member-brawl-end]").click();
  await expect(page.locator("[data-member-brawl-dialog]")).not.toHaveAttribute("open", "");
  await expect(page.locator("[data-member-brawl-frame]")).not.toHaveAttribute("src", /.+/);
});

test("manual pause during an attack freezes damage, effects and cooldowns across docking until resumed", async ({ page }) => {
  await page.addInitScript(() => {
    let seed = 20260907;
    Math.random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("[data-member-brawl-open]").evaluate((v) => v.click());await page.locator('[data-game-select="members"]').click();
  const arena = page.frameLocator("[data-member-brawl-frame]");
  await arena.locator("[data-arena-mode]").selectOption("classic");
  await arena.locator("[data-brawl-start]").click();
  const state = () => arena.locator(".member-fighter").evaluateAll((fighters) =>
    fighters.map((v) => ({ id: v.dataset.index, style: v.style.cssText, classes: v.className })));
  for (let cycle = 0; cycle < 3; cycle++) {
    await expect.poll(() => arena.locator(".is-attacking").count()).toBeGreaterThan(0);
    await arena.locator("[data-arena-pause]").click();
    const frozen = await state();
    await page.locator("[data-member-brawl-minimize]").click();
    await page.waitForTimeout(700);
    expect(await state()).toEqual(frozen);
    await page.locator("[data-member-brawl-restore]").first().click();
    await arena.locator("[data-arena-pause]").click();
    await expect.poll(state).not.toEqual(frozen);
  }
});
