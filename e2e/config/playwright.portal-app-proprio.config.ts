import { defineConfig, devices } from '@playwright/test';

// Frontend compilado: o manifest da equipe só existe no build. Toda chamada de API é interceptada; não há backend nem banco.
export default defineConfig({
  testDir: '..',
  testMatch: /portal-app-proprio\.spec\.ts/,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: 'list',
  outputDir: 'test-results/portal-app-proprio',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    baseURL: 'http://127.0.0.1:5198',
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npm run build:deploy --prefix frontend && npm run preview --prefix frontend -- --host 127.0.0.1 --port 5198 --strictPort',
    cwd: process.cwd(),
    url: 'http://127.0.0.1:5198',
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
