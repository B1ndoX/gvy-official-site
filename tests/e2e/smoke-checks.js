import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { decodeRoster } from "../../scripts/lib/rsi-members.mjs";

export function collectRuntimeFailures(page) {
  const failures = [];
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) failures.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
  return failures;
}

export async function checkOperationSources(page) {
  const media = JSON.parse(readFileSync(new URL("../../config/production-media.json", import.meta.url), "utf8"));
  const operationSource = (name) => {
    const asset = media.operationAssets.find((file) => file.startsWith(`${name}-2560-v`));
    if (!asset) throw new Error(`Missing wide operation encode: ${name}`);
    return `./assets/operations-motion/v2/${asset}`;
  };
  const operationSection = page.locator("[data-operations-section]");
  const operationVideos = operationSection.locator("[data-operation-video]");
  const operationCases = [
    ["切换到战斗与护航", "0", operationSource("combat")],
    ["切换到工业与资源", "1", operationSource("industry")],
    ["切换到运输与后勤", "2", operationSource("logistics")],
    ["切换到探索与勘测", "3", operationSource("exploration")],
  ];
  for (const [name, index, source] of operationCases) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(operationSection).toHaveAttribute("data-operation-active", index);
    await expect(operationVideos.nth(Number(index))).toHaveAttribute("src", source);
    await expect.poll(async () => operationVideos.evaluateAll((videos) =>
      videos.filter((video) => video.src && !video.paused).length)).toBe(1);
  }
}

export function readFleetRoster() {
  return decodeRoster(readFileSync(new URL("../../assets/js/fleet-members.js", import.meta.url), "utf8"));
}

export async function checkRosterImages(arena) {
  const fleetRoster = readFleetRoster();
  await expect(arena.locator(".member-fighter")).toHaveCount(fleetRoster.members.length);
  await expect.poll(() => arena.locator(".fighter-avatar-wrap > img").evaluateAll((images) =>
    images.filter((image) => !image.complete || image.naturalWidth === 0).length)).toBe(0);
}
