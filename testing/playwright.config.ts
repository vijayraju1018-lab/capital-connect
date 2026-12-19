import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.LBI_E2E_FRONTEND_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    headless: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'npm.cmd run e2e:server',
      cwd: '..',
      url: 'http://127.0.0.1:5000/api/v1/health',
      reuseExistingServer: false,
      timeout: 90_000,
      env: {
        ...process.env,
        MONGOMS_VERSION: process.env.MONGOMS_VERSION ?? '7.0.14',
        LBI_E2E_ADMIN_EMAIL: process.env.LBI_E2E_ADMIN_EMAIL ?? 'e2e-admin@lbi.test',
        LBI_E2E_ADMIN_PASSWORD: process.env.LBI_E2E_ADMIN_PASSWORD ?? 'E2eAdminPass#2026!',
      },
    },
    {
      command: 'npm.cmd run dev',
      cwd: '../frontend',
      url: 'http://localhost:3000',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
