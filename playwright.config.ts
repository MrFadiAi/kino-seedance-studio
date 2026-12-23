import { defineConfig } from "@playwright/test";

/**
 * F9 E2E config (spec §I) — 100% dry-run, zero billed generations.
 *
 * Reuses the already-running dev server on :3000 (never starts/stops one);
 * `reuseExistingServer` makes both CI and local reuse explicit. Serial
 * workers: the suite shares that server with other agents' HMR traffic.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  // One soft retry absorbs dev-server recompiles from concurrently landing
  // agents (F2b owns the chat route while this suite runs).
  retries: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
