import { defineConfig } from "@playwright/test";
import { readFileSync } from "node:fs";
import { HANGAR_CACHE_KEY, HANGAR_SOURCE, validateHangarConfig } from "./assets/js/executive-hangar-rules.js";

const playback = /[\\/]video-playback\.spec\.js$/;
const baseURL = "http://127.0.0.1:8001";
// Unrelated tests start with a fresh community clock cache. Routing requests
// would disable Chromium's HTTP cache and invalidate the warm playback checks.
const config = validateHangarConfig(JSON.parse(readFileSync(
  new URL("./tests/fixtures/executive-hangar-config.json", import.meta.url), "utf8",
)));
const clock = { version: 1, source: HANGAR_SOURCE, validatedAt: Date.now(), config };

export default defineConfig({
  testDir: "./tests/e2e",
  // Start the timed playback measurements in a fresh browser. Keep the same
  // browser channel, assertions and worker budget for both groups.
  projects: [
    // Keep timing diagnostics and the failure screenshot without recording
    // a competing screencast or serializing the DOM during video decode.
    { name: "playback", testMatch: playback,
      use: {
        trace: { mode: "retain-on-failure", screenshots: false, snapshots: false },
        // The hosted Linux VM has shared memory. Keep decoded frames there
        // instead of using the temporary filesystem workaround for containers.
        ...(process.platform === "linux" && process.env.GITHUB_ACTIONS === "true"
          ? { launchOptions: { ignoreDefaultArgs: ["--disable-dev-shm-usage"] } } : {}),
      } },
    { name: "site", testIgnore: playback },
  ],
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // First-frame/rebuffer measurements must not compete with another test's
  // browser, video decoder or local media downloads on the same machine.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    storageState: {
      cookies: [],
      origins: [{ origin: baseURL, localStorage: [{ name: HANGAR_CACHE_KEY, value: JSON.stringify(clock) }] }],
    },
    browserName: process.env.GVY_BROWSER_NAME || "chromium",
    ...(process.env.GVY_BROWSER_CHANNEL ? { channel: process.env.GVY_BROWSER_CHANNEL } : {}),
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/preview-server.mjs --port 8001",
    url: baseURL + "/",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
