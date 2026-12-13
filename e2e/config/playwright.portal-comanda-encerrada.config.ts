import { defineConfig, devices } from '@playwright/test';

// Frontend only. Every API request is intercepted; no backend or database.
export default defineConfig({
  testDir: '..',
  testMatch: /portal-comanda-encerrada\.spec\.ts/,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: 'list',
  outputDir: 'test-results/portal-comanda-encerrada',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    baseURL: 'http://127.0.0.1:5199',
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npm run dev --prefix frontend -- --host 127.0.0.1 --port 5199 --strictPort',
    cwd: process.cwd(),
    url: 'http://127.0.0.1:5199',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
