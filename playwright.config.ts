import { defineConfig } from '@playwright/test';

// Runs against a live stack: API on :4000 and the Vite dev server on :5173 (see README "Run the tests").
// Set CHROMIUM_PATH to reuse a preinstalled Chromium.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: /.*\.spec\.ts/,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'docs/e2e-results.json' }]],
  use: {
    baseURL: process.env.BASE ?? 'http://localhost:5173',
    trace: 'off',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: process.env.NO_WEBSERVER
    ? undefined
    : [
        { command: 'npm run dev -w @cricflux/api', url: 'http://localhost:4000/api/health', reuseExistingServer: true, timeout: 90_000 },
        { command: 'npm run dev -w @cricflux/web', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 90_000 },
      ],
});
