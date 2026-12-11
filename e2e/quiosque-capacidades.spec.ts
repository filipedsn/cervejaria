import { expect, test } from '@playwright/test';
import { API_BASE, apiLogin, apiRequest } from './helpers/api';
import { CREDENTIALS, login } from './helpers/auth';

const stamp = Date.now();
const companyName = `TAP-42 E2E ${stamp}`;
const owner = {
  name: 'Dono TAP-42',
  email: `tap-42-${stamp}@qa.test`,
  password: 'qa123456',
};

let adminCookie = '';
let ownerCookie = '';
let companyId = '';

async function createKioskCompany() {
  const data = new FormData();
  data.append('cervejariaNome', companyName);
  data.append('donoNome', owner.name);
  data.append('donoEmail', owner.email);
  data.append('donoSenha', owner.password);
  data.append('moduloCervejaria', 'false');
  data.append('moduloOperacao', 'true');
  data.append('operacaoControlaEstoque', 'false');
  data.append('operacaoTemCozinha', 'false');

  const response = await fetch(`${API_BASE}/api/admin/cervejarias`, {
    method: 'POST',
    headers: { Cookie: adminCookie, Accept: 'application/json' },
    body: data,
  });
  const body = (await response.json()) as { cervejaria?: { id: string }; error?: string };
  expect(response.status, body.error).toBe(201);
  companyId = body.cervejaria?.id ?? '';
  expect(companyId).not.toBe('');
}

test.describe('TAP-42 — capacidades do Quiosque', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(90_000);

  test.beforeAll(async () => {
    adminCookie = await apiLogin(CREDENTIALS.admin.email, CREDENTIALS.admin.password);
    await createKioskCompany();
    ownerCookie = await apiLogin(owner.email, owner.password);
  });

  test.afterAll(async () => {
    if (!companyId || !adminCookie) return;
    await apiRequest('PATCH', `/api/admin/cervejarias/${companyId}/ativo`, {
      cookie: adminCookie,
      body: { ativo: false },
    });
  });

  test('deriva o tenant da sessão e exige confirmação explícita de estoque', async () => {
    const arbitraryTenant = await apiRequest('PATCH', '/api/operacao/capacidades', {
      cookie: ownerCookie,
      body: { cervejariaId: 'outro-tenant', temCozinha: true },
    });
    expect(arbitraryTenant.status).toBe(400);

    const withoutConfirmation = await apiRequest('PATCH', '/api/operacao/capacidades', {
      cookie: ownerCookie,
      body: { controlaEstoque: true },
    });
    expect(withoutConfirmation.status).toBe(400);
  });

  // TAP-219: os testes da tela LEGACY de operação (/operacao/configuracoes/operacao, escolha
  // Por caixa / Por operações) saíram junto com a tela. A configuração canônica fica em pdv-settings*.spec.ts.

  test('ADMIN edita capacidades operacionais sem modo principal legado', async ({ page }) => {
    await login(page, CREDENTIALS.admin.email, CREDENTIALS.admin.password);
    await page.goto('/admin/cervejarias');

    const row = page.getByRole('row').filter({ hasText: companyName });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Editar' }).click();

    const dialog = page.getByRole('dialog', { name: new RegExp(companyName) });
    await expect(dialog.getByRole('checkbox')).toHaveCount(3);
    await expect(dialog.getByRole('checkbox', { name: /Cervejaria/ })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Por caixa' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Por operações / eventos' })).toBeVisible();
    await dialog.getByRole('checkbox', { name: /Cozinha \/ preparo/ }).check();
    await dialog.getByRole('button', { name: 'Salvar alterações' }).click();

    await expect(dialog).toBeHidden();
    const savedConfiguration = await apiRequest<{ kitchenEnabled: boolean }>(
      'GET', `/api/admin/cervejarias/${companyId}/configuracao-operacional`, { cookie: adminCookie },
    );
    expect(savedConfiguration.data.kitchenEnabled).toBe(true);
    await row.getByRole('button', { name: 'Editar' }).click();
    await expect(dialog.getByRole('checkbox', { name: /Cozinha \/ preparo/ })).toBeChecked();
  });
});
