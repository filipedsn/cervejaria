import { expect, type Page } from '@playwright/test';

/** A newly activated PWA worker can abort one navigation while taking control. */
export async function gotoAfterLogin(page: Page, path: string) {
  const baseUrl = page.url().startsWith('http') ? page.url() : process.env.E2E_BASE_URL ?? 'http://localhost';
  const targetPath = new URL(path, baseUrl).pathname;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
    } catch (error) {
      if (!String(error).includes('ERR_ABORTED')) throw error;
      await page.waitForURL((url) => url.pathname === targetPath, { timeout: 5_000 }).catch(() => undefined);
      if (new URL(page.url()).pathname === targetPath) return;
    }
    if (new URL(page.url()).pathname === targetPath) return;
  }
  await expect(page).toHaveURL(new RegExp(`${targetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
}
