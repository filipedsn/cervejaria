import type { Page } from '@playwright/test';
import { expect, loginPage, test } from '../support/ops';

// Cada permissão é dada e retirada com a pessoa já dentro do app: sem ela o botão não serve,
// com ela a ação funciona pela tela, e ao retirar a tela volta a bloquear.
type Tenant = Awaited<ReturnType<import('../support/ops').Ops['tenant']>>;
type Contexto = { tenant: Tenant; page: Page; dados: Record<string, string> };
type Caso = {
  id: string; titulo: string; base: string[]; permissao: string[];
  preparar: (c: Contexto) => Promise<void>;
  abrir: (c: Contexto) => Promise<unknown>;
  botao: (page: Page) => ReturnType<Page['getByRole']>;
  usar: (c: Contexto) => Promise<void>;
};

const abrirComanda = async ({ tenant, dados }: Contexto, itens: unknown[], nome: string) => {
  dados.comanda = (await tenant.openComanda(tenant.owner, itens as never, { identificador: nome })).id;
};
const naComanda = ({ page, dados }: Contexto) => page.goto(`/operacao/comandas/${dados.comanda}`);

const CASOS: Caso[] = [
  { id: 'RBAC-S10', titulo: 'lançar itens', base: ['command.read', 'inventory.read'], permissao: ['command.operate'],
    preparar: (c) => abrirComanda(c, [], 'Ciclo'), abrir: naComanda,
    botao: (page) => page.getByRole('button', { name: '+ Itens' }),
    usar: async ({ page }) => { await page.getByRole('button', { name: '+ Itens' }).click(); await expect(page.getByRole('dialog')).toBeVisible(); } },
  { id: 'RBAC-S11', titulo: 'receber só alguns itens', base: ['command.read', 'command.operate', 'inventory.read'], permissao: ['payment.receive'],
    preparar: (c) => abrirComanda(c, [c.tenant.item('lata', 2)], 'Ciclo'), abrir: naComanda,
    botao: (page) => page.getByRole('button', { name: 'Pagar itens' }),
    usar: async ({ page }) => { await page.getByRole('button', { name: 'Pagar itens' }).click(); await expect(page.getByRole('dialog')).toBeVisible(); } },
  { id: 'RBAC-S12', titulo: 'fechar a comanda', base: ['command.read', 'payment.receive', 'inventory.read'], permissao: ['command.close'],
    preparar: (c) => abrirComanda(c, [c.tenant.item('lata')], 'Ciclo'), abrir: naComanda,
    botao: (page) => page.getByRole('button', { name: /^Fechar Comanda/ }),
    usar: async ({ page }) => { await page.getByRole('button', { name: /^Fechar Comanda/ }).click(); await expect(page.getByRole('dialog')).toBeVisible(); } },
  { id: 'RBAC-S13', titulo: 'retirar item lançado', base: ['command.read', 'command.operate', 'inventory.read'], permissao: ['command.item.cancel'],
    preparar: (c) => abrirComanda(c, [c.tenant.item('lata', 2)], 'Ciclo'), abrir: naComanda,
    botao: (page) => page.getByRole('button', { name: 'Remover um Lata QA' }),
    usar: async ({ tenant, page, dados }) => {
      await page.getByRole('button', { name: 'Remover um Lata QA' }).click();
      await expect.poll(async () => Number((await tenant.owner.expect(tenant.owner.get(`/api/operacao/comandas/${dados.comanda}`), 200, 'comanda')).total)).toBe(8);
    } },
  { id: 'RBAC-S14', titulo: 'encerrar comanda vazia', base: ['command.read', 'command.operate', 'inventory.read'], permissao: ['command.cancel'],
    preparar: (c) => abrirComanda(c, [], 'Ciclo'), abrir: naComanda,
    botao: (page) => page.getByRole('button', { name: 'Encerrar comanda' }),
    usar: async (c) => {
      await c.page.getByRole('button', { name: 'Encerrar comanda' }).click();
      await expect.poll(async () => (await c.tenant.owner.expect(c.tenant.owner.get(`/api/operacao/comandas/${c.dados.comanda}`), 200, 'comanda')).status).toBe('CANCELADA');
      await abrirComanda(c, [], 'Ciclo Dois');
    } },
  { id: 'RBAC-S15', titulo: 'preparar pedidos na cozinha', base: ['kitchen.read'], permissao: ['kitchen.operate'],
    preparar: (c) => abrirComanda(c, [c.tenant.porcaoItem(1)], 'Ciclo'), abrir: ({ page }) => page.goto('/operacao/cozinha'),
    botao: (page) => page.getByRole('button', { name: /^(Iniciar preparo|Pronto)$/ }),
    usar: async ({ page }) => { await page.getByRole('button', { name: 'Iniciar preparo' }).click(); await expect(page.getByRole('button', { name: 'Pronto', exact: true })).toBeVisible(); } },
  { id: 'RBAC-S16', titulo: 'cancelar pedido na cozinha', base: ['kitchen.read', 'kitchen.operate'], permissao: ['kitchen.cancel', 'sale.refund'],
    preparar: (c) => abrirComanda(c, [c.tenant.porcaoItem(1)], 'Ciclo'), abrir: ({ page }) => page.goto('/operacao/cozinha'),
    botao: (page) => page.getByRole('button', { name: 'Cancelar pedido' }),
    usar: async ({ page }) => {
      await page.getByRole('button', { name: 'Cancelar pedido' }).click();
      await expect(page.getByRole('button', { name: 'Solicitar cancelamento', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
    } },
  { id: 'RBAC-S17', titulo: 'registrar entrada e saída do caixa', base: ['cash.open', 'cash.values.read'], permissao: ['cash.movement.write'],
    preparar: async () => {}, abrir: ({ page }) => page.goto('/operacao/caixa'),
    botao: (page) => page.getByRole('button', { name: /Sangria/ }),
    usar: async ({ page }) => { await page.getByRole('button', { name: /Sangria/ }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); } },
  { id: 'RBAC-S18', titulo: 'encerrar o turno do caixa', base: ['cash.open', 'cash.values.read'], permissao: ['cash.close'],
    preparar: async () => {}, abrir: ({ page }) => page.goto('/operacao/caixa'),
    botao: (page) => page.getByRole('button', { name: /^(Encerrar|Fechar) (turno|caixa)/i }),
    usar: async ({ page }) => { await page.getByRole('button', { name: /^(Encerrar|Fechar) (turno|caixa)/i }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); } },
  { id: 'RBAC-S19', titulo: 'mudar a quantidade do estoque', base: ['inventory.read'], permissao: ['inventory.adjust'],
    preparar: async () => {}, abrir: ({ page }) => page.goto('/operacao/estoque'),
    botao: (page) => page.getByRole('main').getByRole('button', { name: /Entrada|Ajust|Perda|Moviment/ }),
    usar: async ({ page }) => { await page.getByRole('main').getByRole('button', { name: /Entrada|Ajust|Perda|Moviment/ }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); } },
];

for (const caso of CASOS) {
  test(`${caso.id} ${caso.titulo}: só com a permissão, dada e retirada com o app aberto`, async ({ ops, page }) => {
    const tenant = await ops.tenant();
    await tenant.openCash();
    const contexto: Contexto = { tenant, page, dados: {} };
    await caso.preparar(contexto);
    const pessoa = await tenant.staff('Ciclo', caso.base);
    const definir = (permissoesOperacao: string[]) => tenant.owner.expect(tenant.owner.patch(`/api/usuarios/${pessoa.userId}/permissoes-operacao`, { permissoesOperacao }), 200, permissoesOperacao.join());
    const utilizaveis = async () => {
      const botoes = caso.botao(page);
      let total = 0;
      for (let i = 0; i < await botoes.count(); i += 1) if (await botoes.nth(i).isVisible() && await botoes.nth(i).isEnabled()) total += 1;
      return total;
    };
    await loginPage(page, pessoa.email, pessoa.senha);
    await caso.abrir(contexto);
    await page.waitForLoadState('networkidle');
    expect(await utilizaveis(), 'sem a permissão').toBe(0);

    await definir([...caso.base, ...caso.permissao]);
    await caso.abrir(contexto);
    await expect.poll(utilizaveis, { message: 'com a permissão' }).toBeGreaterThan(0);
    await caso.usar(contexto);

    await definir(caso.base);
    await caso.abrir(contexto);
    await page.waitForLoadState('networkidle');
    await expect.poll(utilizaveis, { message: 'permissão retirada' }).toBe(0);
  });
}

test('RBAC-S20 desconto só aparece para quem pode dar desconto', async ({ ops, page }) => {
  const tenant = await ops.tenant();
  await tenant.openCash();
  const comanda = await tenant.openComanda(tenant.owner, [tenant.item('lata')], { identificador: 'Desconto' });
  const base = ['command.read', 'payment.receive', 'command.close', 'inventory.read'];
  const pessoa = await tenant.staff('Ciclo', base);
  await loginPage(page, pessoa.email, pessoa.senha);
  const abrirPagamento = async () => {
    await page.goto(`/operacao/comandas/${comanda.id}`);
    await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    return page.getByRole('dialog').getByText(/desconto/i);
  };
  await expect(await abrirPagamento()).toHaveCount(0);
  await tenant.owner.expect(tenant.owner.patch(`/api/usuarios/${pessoa.userId}/permissoes-operacao`, { permissoesOperacao: [...base, 'discount.apply'] }), 200, 'desconto');
  await expect((await abrirPagamento()).first()).toBeVisible();
});

test('RBAC-S21 a Equipe mostra e grava a permissão de cancelar item entregue', async ({ ops, page }) => {
  const tenant = await ops.tenant();
  const pessoa = await tenant.staff('Garcom', ['command.read', 'command.item.cancel']);
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await page.goto('/operacao/configuracoes/equipe', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Gerenciar acessos de Garcom/ }).click();
  const editor = page.getByRole('dialog');
  await editor.locator('summary').filter({ hasText: 'Atendimento' }).click();
  const entregue = editor.getByRole('checkbox', { name: 'Cancelar item já entregue' });
  await expect(entregue).not.toBeChecked();
  await entregue.check();
  await editor.getByRole('button', { name: /^Salvar/ }).click();
  await expect.poll(async () => {
    const equipe = await tenant.owner.expect(tenant.owner.get('/api/usuarios'), 200, 'equipe');
    return (equipe.items ?? equipe).find((item: { id: string }) => item.id === pessoa.userId).permissoesOperacao.includes('command.item.cancel.delivered');
  }).toBe(true);
});
