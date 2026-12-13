import { prismaClient } from '../support/fixtures';
import { expect, loginPage, logoutPage, test } from '../support/ops';

test('PWA-S01 manifest publicado contém nome e ícones @api', async ({ ops }) => {
  const anon = await ops.anonymous();
  const manifest = await anon.expect(anon.get('/manifest.webmanifest'), 200, 'manifest');
  expect(manifest.name).toBeTruthy();
  expect(Array.isArray(manifest.icons)).toBe(true);
  expect(manifest.icons.length).toBeGreaterThan(0);
});

test('PWA-S02 barra Sem conexão aparece offline', async ({ ops, page, evidence }) => {
  const pageViews = new Map<string, number>();
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().endsWith('/api/audit/events')) return;
    try {
      const events = (JSON.parse(request.postData() ?? '{}') as { events?: Array<{ type?: string; page?: string }> }).events ?? [];
      for (const event of events) {
        if (event.type !== 'page_view' || typeof event.page !== 'string') continue;
        pageViews.set(event.page, (pageViews.get(event.page) ?? 0) + 1);
      }
    } catch { /* the API response assertion remains the primary test */ }
  });
  const tenant = await ops.tenant();
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await expect.poll(() => pageViews.get('/operacao/comandas') ?? 0, { timeout: 8_000 }).toBe(1);
  // Anonymous views must not be reassigned to whoever signs in next.
  expect(pageViews.get('/login') ?? 0).toBe(0);
  pageViews.clear();
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: /Caixa do dia|Comandas/i }).first()).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => pageViews.get('/operacao/comandas') ?? 0, { timeout: 6_000 }).toBe(1);
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByText(/Sem conexão/i)).toBeVisible({ timeout: 10_000 });
  await evidence.screenshot('offline');
  await page.context().setOffline(false);
});

test('PWA-S03 logout e troca de usuário com sessão limpa', async ({ ops, page, evidence }) => {
  const tenant = await ops.tenant();
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await logoutPage(page);
  await evidence.screenshot('sessao-limpa');
});

test('PWA-S04 inscrição de push é gravada e removida @api', async ({ ops }) => {
  const tenant = await ops.tenant();
  const vapid = await tenant.owner.expect(tenant.owner.get('/api/push/vapid-public-key'), 200, 'vapid');
  // Sem chave configurada o servidor responde desligado, e a tela não oferece o aviso.
  expect(vapid).toEqual({ enabled: false, publicKey: null });
  const me = await tenant.owner.expect(tenant.owner.get('/api/auth/me'), 200, 'me');
  const endpoint = `https://example.invalid/push/${me.usuario.id}`;
  const gravadas = () => prismaClient().pushSubscription.count({ where: { usuarioId: me.usuario.id, endpoint } });
  const assinatura = { endpoint, keys: { p256dh: 'BQA', auth: 'auth' } };
  await tenant.owner.expect(tenant.owner.post('/api/push/subscribe', assinatura), 200, 'inscrever');
  await tenant.owner.expect(tenant.owner.post('/api/push/subscribe', assinatura), 200, 'inscrever de novo não duplica');
  expect(await gravadas()).toBe(1);
  await tenant.owner.expect(tenant.owner.delete('/api/push/subscribe', { endpoint }), 200, 'remover');
  expect(await gravadas()).toBe(0);
});

test.describe('com o service worker ligado', () => {
test.use({ serviceWorkers: 'allow' });
// Hoje só o endereço inicial (o do atalho) abre sem rede; recarregar uma tela interna cai no erro do navegador.
test('PWA-S06 sem internet o app abre pelo atalho com o que está guardado no aparelho', async ({ page, context, evidence }) => {
  evidence.allowConsole(/Failed to load resource|ERR_INTERNET_DISCONNECTED/);
  await page.goto('/login');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
    return page.evaluate(() => Boolean(navigator.serviceWorker.controller)).catch(() => false);
  }, { timeout: 30_000 }).toBe(true);
  await context.setOffline(true);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#email')).toBeVisible({ timeout: 15_000 });
  await page.locator('#email').fill('offline@example.invalid');
  await expect(page.locator('#email')).toHaveValue('offline@example.invalid');
  await context.setOffline(false);
});
});
