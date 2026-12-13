import { expect, loginPage, test } from '../support/ops';

test('ONB-S01 readiness reflete o progresso real @api', async ({ ops }) => {
  const tenant = await ops.tenant();
  const before = await tenant.owner.expect(tenant.owner.get('/api/onboarding/readiness'), 200, 'antes');
  expect(before.mode).toBe('CAIXA');
  expect(before.modules.operacao.enabled).toBe(true);
  await tenant.openCash();
  await tenant.openComanda(tenant.owner, [tenant.item('agua')]);
  const after = await tenant.owner.expect(tenant.owner.get('/api/onboarding/readiness'), 200, 'depois');
  const missing = (after.modules.operacao.missingSteps ?? []).map((s: { code: string }) => s.code);
  expect(missing).not.toContain('CAIXA_PRODUCT');
  expect(missing).not.toContain('CAIXA_CASH_REGISTER');
});

test('ONB-S02 wizard não mostra escolha de modo', async ({ ops, page, evidence }) => {
  const tenant = await ops.tenant();
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await page.goto('/operacao/configuracoes/pdv', { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: /Por operações ou eventos/i })).toHaveCount(0);
  await expect(page.getByTestId('canonical-pdv-settings')).toBeVisible();
  await evidence.screenshot('onboarding-sem-modo');
});

test('ONB-X01 cada passo do "Como começar" aponta para um botão que existe na tela', async ({ ops, page, evidence }) => {
  const tenant = await ops.tenant();
  await tenant.seedCatalog();
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await evidence.checkpoint();
  const passo = async (path: string, target: string) => {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page).toHaveURL((url) => url.pathname === path);
    await expect(page.locator(`[data-onboarding-target="${target}"]`).first(), `${target} em ${path}`).toBeVisible();
  };
  await passo('/operacao/catalogo', 'operacao-add-product');
  await passo('/operacao/estoque', 'operacao-adjust-stock');
  await passo('/operacao/comandas', 'operacao-open-cash');
  await evidence.assertNoDbChange();
  await tenant.openCash();
  await passo('/operacao/comandas', 'operacao-start-sale');
  await page.goto('/operacao/comandas/venda-avulsa', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL((url) => url.pathname === '/operacao/comandas/venda-avulsa');
  await evidence.screenshot('onboarding-links');
});
