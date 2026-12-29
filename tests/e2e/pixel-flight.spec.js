import { expect, test } from "@playwright/test";

const flight = "/games/pixel-flight/index.html";

test("hidden flight shortcuts still open visible help and return control to the jet", async ({ page }) => {
  await page.goto(flight);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.locator('[data-setting="showHint"] input').uncheck();
  await page.getByRole("button", { name: "返回游戏" }).click();
  const help = page.getByRole("dialog", { name: "操作说明" });
  await expect(page.getByRole("button", { name: "操作说明" })).toBeHidden();
  await page.keyboard.press("i");
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("t");
  await expect(page.getByRole("status")).toContainText("01 / 14");
  await page.getByRole("button", { name: "结束教学" }).click();
  await expect(page.getByRole("status")).toBeHidden();
  await page.keyboard.down("j");
  await expect(page.getByText(/^2\d\d$/)).toBeVisible();
  await page.keyboard.up("j");
});

test("flight help keeps the connected controller's prompts across tabs", async ({ page }) => {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ value: i === 9 ? 1 : 0 }));
    const pad = { connected: true, id: "Xbox Wireless Controller", mapping: "standard", axes: [0, 0], buttons };
    Object.defineProperty(navigator, "getGamepads", { value: () => [pad] });
  });
  await page.goto(flight);
  const help = page.getByRole("dialog", { name: "操作说明" });
  await expect(help).toContainText("按住 RT");
  await help.getByRole("tab", { name: "键鼠" }).click();
  await help.getByRole("tab", { name: "手柄" }).click();
  await expect(help).toContainText("按住 RT");
  await expect(help).toContainText("松开 RT");
  await expect(help).toContainText("Menu");
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test("pixel flight loads on demand and shares scores at " + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/flight-leaderboard", route => route.fulfill({
      json: { scores: [{ id: "test-sortie", pilot: "试飞员", kills: 3, achievedAt: 1795920000000 }] },
    }));
    await page.goto("/?open=games#fleet-games");
    const frame = page.locator("[data-member-brawl-frame]");
    await expect(frame).not.toHaveAttribute("src", /.+/);
    await page.locator('[data-game-select="flight"]').click();
    const game = page.frameLocator("[data-member-brawl-frame]");
    await expect(game.locator('canvas[role="img"]')).toBeVisible();
    await expect(page.locator("[data-member-brawl-minimize]")).toBeHidden();
    await game.getByRole("button", { name: "排行榜", exact: true }).click();
    const leaderboard = game.getByRole("dialog", { name: "飞行排行榜" });
    await leaderboard.getByRole("button", { name: "总排行榜", exact: true }).click();
    await expect(leaderboard.getByRole("row", { name: "1 试飞员 3" })).toBeVisible();
    await page.locator("[data-game-back]").click();
    await expect(frame).not.toHaveAttribute("src", /.+/);
    await expect(page.locator("[data-game-hub]")).toBeVisible();
  });
}
