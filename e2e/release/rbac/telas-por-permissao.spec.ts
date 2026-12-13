import type { Page } from '@playwright/test';
import { expect, loginPage, test, todayIso, type Ops, type Tenant } from '../support/ops';

/** Cada pessoa entra pela tela, com o servidor de verdade decidindo o que ela pode. */
async function entrarCom(ops: Ops, page: Page, permissoes: string[], preparar?: (tenant: Tenant) => Promise<unknown>) {
  const tenant = await ops.tenant();
  await tenant.openCash();
  await preparar?.(tenant);
  const pessoa = await tenant.staff('Pessoa', permissoes);
  await loginPage(page, pessoa.email, pessoa.senha);
  return { tenant, pessoa };
}

const abas = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link');
/** Campo de preço na linha do produto, sem depender de classe de estilo. */
const precoDe = (page: Page, produto: string) => page.getByText(produto, { exact: true }).locator('xpath=ancestor::*[.//input][1]').getByRole('textbox');

const CARDAPIO = (tenant: Tenant) => `/api/operacao/caixa/cardapio?pontoVendaId=${tenant.pointId}`;
const precoDoTurno = async (tenant: Tenant) => {
  const cardapio = await tenant.owner.expect(tenant.owner.get(CARDAPIO(tenant)), 200, 'cardápio do turno');
  const agua = cardapio.produtos.find((produto: { id: string }) => produto.id === tenant.catalog!.agua.id);
  return { preco: Number(agua.precoEfetivo), soDoTurno: agua.precoOverrideTurno };
};

async function mudarPrecoDaAgua(page: Page, tenant: Tenant) {
  await page.goto(`/operacao/caixa?pontoVendaId=${tenant.pointId}`);
  const campo = precoDe(page, 'Água QA');
  await campo.fill('1500');
  await campo.blur();
  await expect(page.getByRole('heading', { name: 'Onde aplicar o novo preço?' })).toBeVisible();
}

const tentarPreco = (tenant: Tenant, pessoa: { patch: Tenant['owner']['patch'] }, escopo: 'TURNO' | 'TEMPLATE') =>
  pessoa.patch(`/api/operacao/caixa/cardapio/preco?pontoVendaId=${tenant.pointId}`, { produtoId: tenant.catalog!.agua.id, volumeMl: 0, precoUnit: 99, escopo });

test('RBAC-S04 quem cuida do turno muda o preço só no turno', async ({ ops, page }) => {
  const { tenant, pessoa } = await entrarCom(ops, page, ['command.read', 'cash.values.read', 'catalog.shift.manage']);
  await mudarPrecoDaAgua(page, tenant);
  await expect(page.getByRole('button', { name: /Salvar no cardápio/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Só neste turno' }).click();
  await expect(page.getByText('preço só deste turno')).toBeVisible();
  expect(await precoDoTurno(tenant)).toEqual({ preco: 15, soDoTurno: true });
  await pessoa.expect(tentarPreco(tenant, pessoa, 'TEMPLATE'), 403, 'cardápio salvo exige catalog.manage');
});

test('RBAC-S05 quem cuida do catálogo muda o preço no cardápio salvo', async ({ ops, page }) => {
  const { tenant, pessoa } = await entrarCom(ops, page, ['command.read', 'cash.values.read', 'catalog.manage']);
  await mudarPrecoDaAgua(page, tenant);
  await expect(page.getByRole('button', { name: 'Só neste turno' })).toHaveCount(0);
  await page.getByRole('button', { name: /Salvar no cardápio/ }).click();
  await expect(page.getByRole('heading', { name: 'Onde aplicar o novo preço?' })).toHaveCount(0);
  await expect.poll(() => precoDoTurno(tenant)).toEqual({ preco: 15, soDoTurno: false });
  await pessoa.expect(tentarPreco(tenant, pessoa, 'TURNO'), 403, 'preço do turno exige catalog.shift.manage');
});

test('RBAC-X08 quem só consulta o caixa não muda cardápio nem preço', async ({ ops, page, evidence }) => {
  const { tenant, pessoa } = await entrarCom(ops, page, ['command.read', 'cash.values.read']);
  await page.goto(`/operacao/caixa?pontoVendaId=${tenant.pointId}`);
  await expect(page.getByRole('heading', { name: 'Recebimentos por forma' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Editar cardápio do turno' })).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await evidence.checkpoint();
  for (const escopo of ['TURNO', 'TEMPLATE'] as const) await pessoa.expect(tentarPreco(tenant, pessoa, escopo), 403, escopo);
  await evidence.assertNoDbChange();
});

test('RBAC-S06 quem cuida da agenda agenda pela tela e não entra na equipe', async ({ ops, page }) => {
  const { tenant } = await entrarCom(ops, page, ['agenda.manage']);
  await page.goto('/operacao/agenda');
  await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '+ Novo agendamento' }).click();
  const formulario = page.getByRole('dialog', { name: 'Novo agendamento' });
  await formulario.getByLabel('Nome').fill('Agenda delegada');
  await formulario.getByLabel(/fim|término/i).first().fill('23:00');
  await formulario.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(formulario).toHaveCount(0);
  await expect(page.getByText('Agenda delegada').first()).toBeVisible();
  const agenda = await tenant.owner.expect(tenant.owner.get(`/api/operacao/agenda/ocorrencias?inicio=${todayIso()}&fim=${todayIso()}`), 200, 'agenda');
  expect(agenda.ocorrencias).toEqual([expect.objectContaining({ nome: 'Agenda delegada', horaInicio: '18:00', horaFim: '23:00' })]);
  await page.goto('/operacao/configuracoes/equipe');
  await expect(page).not.toHaveURL(/configuracoes\/equipe/);
  await expect(page.getByTestId('employee-list')).toHaveCount(0);
});

test('RBAC-X09 quem só consulta a cozinha vê a fila sem preparar nem cancelar', async ({ ops, page, evidence }) => {
  const { tenant, pessoa } = await entrarCom(ops, page, ['kitchen.read'], (t) => t.openComanda(t.owner, [t.porcaoItem(1)]));
  await page.goto('/operacao/cozinha');
  await expect(page.getByText('Porção QA')).toBeVisible();
  await expect(page.getByText(/precisa da permiss[aã]o/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /iniciar|pronto|entregar|cancel/i })).toHaveCount(0);
  const [pedido] = await tenant.kitchenOrders(tenant.owner);
  await evidence.checkpoint();
  await pessoa.expect(pessoa.patch(`/api/operacao/cozinha/${pedido.id}/status`, { status: 'EM_PREPARO', expectedStatus: 'RECEBIDO' }), 403, 'preparo');
  await evidence.assertNoDbChange();
});

test('RBAC-X10 quem só consulta o estoque vê os saldos sem ajustar', async ({ ops, page, evidence }) => {
  const { tenant, pessoa } = await entrarCom(ops, page, ['inventory.read']);
  await evidence.checkpoint();
  await page.goto('/operacao/estoque');
  await expect(page.getByText('Porção QA').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /repor|saída|ajustar/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /aviso de estoque baixo/i })).toHaveCount(0);
  await pessoa.expect(pessoa.post('/api/operacao/estoque/entrada', { pontoVendaId: tenant.pointId, produtoId: tenant.catalog!.lata.id, quantidade: 1 }), 403, 'ajuste');
  await evidence.assertNoDbChange();
});

test('RBAC-S07 vendedor sem acesso ao catálogo conclui a venda avulsa sem editar preço', async ({ ops, page }) => {
  const { tenant } = await entrarCom(ops, page, ['command.read', 'command.operate', 'payment.receive', 'inventory.read']);
  await page.goto('/operacao/comandas/venda-avulsa');
  await page.getByRole('button', { name: '+ Item' }).click();
  await page.getByRole('button', { name: /Água QA/ }).first().click();
  await expect(page.getByRole('button', { name: /Adicionar item/ }).last()).toBeVisible();
  await expect(page.getByPlaceholder('R$ 0,00')).toHaveCount(0);
  await page.getByRole('button', { name: /Adicionar item/ }).last().click();
  await page.getByRole('button', { name: /Adicionar à venda/ }).click();
  await page.getByRole('button', { name: /Pagar/ }).click();
  await page.getByRole('button', { name: /Revisar pagamento/ }).click();
  await page.getByRole('button', { name: /Efetuar pagamento/ }).click();
  await expect(page.getByRole('heading', { name: 'Venda concluída' })).toBeVisible();
  const caixa = await tenant.cashState();
  expect(caixa.sessao.esperado.totalVendas).toBe(tenant.catalog!.agua.preco);
});

test('RBAC-S08 quem cuida do catálogo muda o preço do produto pela tela', async ({ ops, page }) => {
  const { tenant } = await entrarCom(ops, page, ['catalog.manage']);
  await page.goto('/operacao/catalogo');
  const linha = page.getByText('Água QA', { exact: true }).locator('xpath=ancestor::*[.//button[normalize-space()="Editar"]][1]');
  await linha.getByRole('button', { name: 'Editar' }).click();
  const formulario = page.getByRole('dialog');
  await formulario.getByPlaceholder('R$ 0,00').fill('1500');
  await formulario.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(formulario).toHaveCount(0);
  const produtos = await tenant.owner.expect(tenant.owner.get('/api/operacao/produtos'), 200, 'produtos');
  const agua = produtos.find((produto: { id: string }) => produto.id === tenant.catalog!.agua.id);
  expect(Number(agua.precoUnit)).toBe(15);
  expect(agua.categoriaPdvId, 'mudar o preço não troca a categoria').toBe(tenant.catalog!.categoriaId);
});

test('RBAC-S09 o menu só mostra as telas que a pessoa pode abrir', async ({ ops, page }) => {
  const { tenant, pessoa } = await entrarCom(ops, page, ['kitchen.read']);
  const conceder = (permissoesOperacao: string[]) => tenant.owner.expect(tenant.owner.patch(`/api/usuarios/${pessoa.userId}/permissoes-operacao`, { permissoesOperacao }), 200, permissoesOperacao.join());
  await page.goto('/operacao/cozinha');
  await expect(abas(page)).toHaveText(['Cozinha']);

  await conceder(['command.read', 'clients.manage']);
  await page.goto('/operacao/comandas');
  await expect(abas(page)).toHaveText(['Comandas', 'Clientes']);

  // TAP-234: quem só opera o caixa volta de Clientes pela aba Caixa.
  // Sai da tela antes: a consulta em andamento de Comandas seria recusada com razão.
  await page.goto('about:blank');
  await conceder(['cash.open', 'clients.manage']);
  await page.goto('/operacao/caixa');
  await expect(abas(page)).toHaveText(['Caixa', 'Clientes']);
  await abas(page).filter({ hasText: 'Clientes' }).click();
  await expect(page).toHaveURL(/\/clientes$/);
  await abas(page).filter({ hasText: 'Caixa' }).click();
  await expect(page).toHaveURL(/\/operacao\/caixa$/);
});

test('RBAC-X11 vender sem acesso ao estoque: só o que acabou aparece esgotado, sem pedido recusado', async ({ ops, page, evidence }) => {
  const recusados: string[] = [];
  page.on('response', (resposta) => { if (resposta.status() === 403) recusados.push(new URL(resposta.url()).pathname); });
  const { tenant } = await entrarCom(ops, page, ['command.read', 'command.operate', 'payment.receive'], async (t) => {
    await t.owner.expect(t.owner.post('/api/operacao/estoque/ajuste', { pontoVendaId: t.pointId, produtoId: t.catalog!.porcao.id, quantidadeNova: 0 }), 201, 'zerar porção');
  });
  const comanda = await tenant.openComanda(tenant.owner, [tenant.item('agua')]);
  await evidence.checkpoint();
  for (const [tela, abrir] of [['/operacao/comandas/venda-avulsa', '+ Item'], [`/operacao/comandas/${comanda.id}`, '+ Itens']] as const) {
    await page.goto(tela, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: abrir, exact: true }).click();
    const itens = page.getByRole('dialog').first();
    await itens.getByRole('button', { name: /^Cardápio/ }).click();
    const porcao = itens.getByRole('button', { name: /^Porção QA/ });
    await expect(porcao).toContainText('Esgotado');
    await expect(porcao).toBeDisabled();
    await itens.getByRole('button', { name: /^Lata QA/ }).click();
    const detalhe = page.getByRole('dialog').last();
    await expect(detalhe, 'a quantidade em estoque continua restrita').not.toContainText('Disponível para esta comanda');
    await detalhe.getByRole('button', { name: /^Adicionar/ }).click();
    await expect(itens.getByRole('button', { name: 'Remover um Lata QA' })).toBeVisible();
  }
  expect(recusados).toEqual([]);
});
