// Browser tests (desktop + phone) against a fresh test server with demo data.
// Uses the installed Google Chrome when CHROME_PATH is set, otherwise Playwright's Chromium (`npx playwright install chromium`).
import { defineConfig, devices } from '@playwright/test';

const launchOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {};
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 45_000,
  use: { baseURL: 'http://localhost:8090', trace: 'retain-on-failure', screenshot: 'only-on-failure', acceptDownloads: true, launchOptions },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 }, launchOptions }, testIgnore: /mobile/ },
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions }, testMatch: /mobile|a11y/ },
  ],
  webServer: { command: 'node server/scripts/test-server.js', url: 'http://localhost:8090/api/health', reuseExistingServer: false, timeout: 120_000, env: { PORT: '8090' } },
});
