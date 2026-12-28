import { defineConfig } from "@playwright/test";

const playback = /[\\/]video-playback\.spec\.js$/;

export default defineConfig({
  testDir: "./tests/e2e",
  // Start the timed playback measurements in a fresh browser. Keep the same
  // browser channel, assertions and worker budget for both groups.
  projects: [
    // Keep timing diagnostics and the failure screenshot without recording
    // a competing screencast or serializing the DOM during video decode.
    { name: "playback", testMatch: playback,
      use: { trace: { mode: "retain-on-failure", screenshots: false, snapshots: false } } },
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
    baseURL: "http://127.0.0.1:8001",
    browserName: process.env.GVY_BROWSER_NAME || "chromium",
    ...(process.env.GVY_BROWSER_CHANNEL ? { channel: process.env.GVY_BROWSER_CHANNEL } : {}),
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/preview-server.mjs --port 8001",
    url: "http://127.0.0.1:8001/",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
