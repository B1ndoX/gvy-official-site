import { expect, test } from "@playwright/test";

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
