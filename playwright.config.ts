import { defineConfig, devices } from '@playwright/test';
// @ts-expect-error — plain ESM helper shared with scripts/screenshot.mjs
import { chromiumExecutable } from './scripts/chromium.mjs';

/**
 * E2E against the local dev stack (control plane :4000, web :3000).
 * Reuses running servers; otherwise starts them. Missions created here are
 * SIMULATED and land in the local demo database like any other demo run.
 */
const executablePath: string | undefined = chromiumExecutable();

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1024 }, launchOptions: executablePath ? { executablePath } : {} } }],
  webServer: [
    { command: 'npm run dev:api', url: 'http://127.0.0.1:4000/healthz', reuseExistingServer: true, timeout: 60_000 },
    { command: 'npm run dev:web', url: 'http://127.0.0.1:3000/overview', reuseExistingServer: true, timeout: 120_000 },
  ],
});
