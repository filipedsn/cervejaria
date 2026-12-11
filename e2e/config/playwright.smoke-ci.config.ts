import { defineConfig, devices } from '@playwright/test';
import { assertTestProdWriteGuard } from '../../scripts/test-prod-write-guard.mjs';

/**
 * TAP-229 — smoke dos fluxos de dinheiro na CI (job `e2e-smoke` em .github/workflows/e2e-smoke.yml).
 * Roda contra uma API descartável que já serve o frontend buildado (FRONTEND_DIST), num Postgres
 * descartável criado pelas migrations. Reaproveita o harness de e2e/release/support.
 */
const baseURL = process.env.RELEASE_QA_BASE_URL;
const releaseSha = process.env.RELEASE_SHA;
if (!baseURL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL)) throw new Error('RELEASE_QA_BASE_URL must point at the disposable API on 127.0.0.1.');
if (!releaseSha || !/^[a-f0-9]{7,40}$/i.test(releaseSha)) throw new Error('RELEASE_SHA must identify the tested commit.');
if (!process.env.RELEASE_QA_CONTEXT) throw new Error('RELEASE_QA_CONTEXT must point at the context written by backend/qa/release/seed-release.ts.');
if (process.env.PDV_ISOLATED_QA !== '1') throw new Error('Smoke E2E requires PDV_ISOLATED_QA=1.');
assertTestProdWriteGuard({ apiBase: baseURL, context: 'smoke E2E runner' });

export default defineConfig({
  testDir: '../smoke-ci',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 120_000,
  reporter: [['list'], ['html', { outputFolder: `../../artifacts/e2e-smoke/${releaseSha}/report`, open: 'never' }]],
  outputDir: `../../artifacts/e2e-smoke/${releaseSha}/test-results`,
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    baseURL,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.E2E_EXECUTABLE_PATH ? { executablePath: process.env.E2E_EXECUTABLE_PATH } : undefined,
  },
});
