import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'npx tsx tests/start-api.ts', url: 'http://127.0.0.1:4000/v1/health/live', timeout: 30_000, reuseExistingServer: true },
    { command: 'npm run dev -w @upasthiq/web', url: 'http://127.0.0.1:5173', timeout: 30_000, reuseExistingServer: true },
  ],
});
