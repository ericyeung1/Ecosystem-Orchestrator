import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8088',
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'PORT=8088 ECOSYSTEM_SHELL_URL=http://127.0.0.1:8088 ECOSYSTEM_OWNER_PASSWORD=PlaywrightPass!2026 SHELL_DB_PATH=:memory: npm run dev',
    url: 'http://127.0.0.1:8088/healthz',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
