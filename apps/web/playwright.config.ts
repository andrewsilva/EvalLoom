import { defineConfig, devices } from '@playwright/test';

const E2E_API_PORT = '3109';
const E2E_WEB_PORT = '4209';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 30_000,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${E2E_WEB_PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'corepack pnpm --filter @evalloom/api dev:demo',
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: E2E_API_PORT,
      },
      url: `http://127.0.0.1:${E2E_API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `corepack pnpm --filter @evalloom/web exec ng serve --host 127.0.0.1 --port ${E2E_WEB_PORT} --proxy-config proxy.e2e.conf.json`,
      url: `http://127.0.0.1:${E2E_WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
