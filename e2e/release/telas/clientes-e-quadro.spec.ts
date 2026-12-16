import { expect, test } from '../support/ops';
import { prismaClient } from '../support/fixtures';
import { donoNaOperacao, escritas, janela, reais } from './apoio';

test('TCL-S01 tocar no cliente abre a ficha; o lápis abre já em edição', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => { await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Lia Rocha', telefone: '11987650071' }), 201, 'cliente'); } });
  await page.goto('/clientes');
  await page.getByRole('link', { name: /Lia Rocha/ }).click();
  await expect(page.getByRole('heading', { name: 'Dados' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Salvar/ })).toHaveCount(0);
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Editar Lia Rocha' }).click();
  await expect(page.getByRole('button', { name: /^Salvar/ })).toBeVisible();
  await expect(page.locator('main input').first()).toHaveValue('Lia Rocha');
});

test('TCL-S03 telefone incompleto é recusado com explicação e o número salvo continua', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => { await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Rosa Lima', telefone: '11987650073' }), 201, 'cliente'); } });
  const salvo = async () => (await prismaClient().cliente.findFirstOrThrow({ where: { cervejariaId: tenant.id, nome: 'Rosa Lima' } })).telefone as string | null;
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Editar Rosa Lima' }).click();
  const telefone = page.locator('form input').nth(1);
  await telefone.fill('1198765');
  await page.getByRole('button', { name: /^Salvar/ }).click();
  await expect(page.getByText(/Telefone inválido\. Informe DDD \+ número/)).toBeVisible();
  await expect(telefone, 'o que foi digitado fica para corrigir').toHaveValue('(11) 9876-5');
  expect(await salvo()).toBe('11987650073');
  await telefone.fill('11987650074');
  await page.getByRole('button', { name: /^Salvar/ }).click();
  await expect.poll(salvo).toBe('11987650074');
});

test('TCL-S02 unir clientes: telefone diferente barra; depois informa quantas comandas mudaram', async ({ ops, page }) => {
  let manter = { id: '' };
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    manter = await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Rui Sena', telefone: '11987650072' }), 201, 'manter');
    const semTelefone = await prismaClient().cliente.create({ data: { nome: 'Rui Sena Antigo', cervejariaId: t.id } });
    await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Rui Outro', telefone: '11987650073' }), 201, 'outro');
    for (let i = 0; i < 2; i += 1) {
      const comanda = await t.openComanda(t.owner, [t.item('lata')], { clienteId: semTelefone.id });
      await t.owner.expect(t.pay(t.owner, comanda.id, [{ forma: 'PIX', valor: 8 }]), 200, 'visita');
    }
  } });
  const envios = escritas(page, '/api/clientes');
  await page.goto(`/clientes/${manter.id}`);
  await page.getByRole('button', { name: /Unir/ }).first().click();
  const unir = janela(page, 'Unir clientes');
  await unir.getByLabel('Cliente a absorver').fill('Rui Outro');
  await unir.getByRole('button', { name: /Rui Outro/ }).click();
  await expect(unir.getByText(/Telefones diferentes/)).toBeVisible();
  await expect(unir.getByRole('button', { name: 'Unir clientes' })).toBeDisabled();
  await unir.getByLabel('Cliente a absorver').fill('Rui Sena Antigo');
  await unir.getByRole('button', { name: /Rui Sena Antigo/ }).click();
  await unir.getByRole('button', { name: 'Unir clientes' }).click();
  await expect(page.getByText(/2 comanda/).first()).toBeVisible();
  expect(envios).toHaveLength(1);
  const historico = await tenant.owner.expect(tenant.owner.get(`/api/clientes/${manter.id}`), 200, 'cliente');
  expect((historico.cliente ?? historico).estatisticas?.totalComandasFechadas ?? historico.estatisticas?.totalComandasFechadas).toBe(2);
});

const cartaoKpi = (page: import('@playwright/test').Page, rotulo: string) => page.getByRole('main').getByText(rotulo, { exact: true }).locator('xpath=..');

test('TQD-S01 o quadro atualiza na hora quando uma comanda é paga', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const comanda = await tenant.openComanda(tenant.owner, [tenant.item('lata', 2)], { identificador: 'Ao vivo' });
  await page.goto('/operacao/dashboard', { waitUntil: 'networkidle' });
  await expect(cartaoKpi(page, 'Recebido no período')).toContainText(reais(0));
  await tenant.owner.expect(tenant.pay(tenant.owner, comanda.id, [{ forma: 'PIX', valor: 16 }]), 200, 'pagar');
  await expect(cartaoKpi(page, 'Recebido no período'), 'sem recarregar').toContainText(reais(16), { timeout: 10_000 });
});

test('TQD-S02 "mês a mês" só no modo mês; período só vale depois de aplicar', async ({ ops, page }) => {
  await donoNaOperacao(ops, page);
  await page.goto('/operacao/dashboard');
  await expect(page.getByRole('heading', { name: /Receita mês a mês/ })).toBeVisible();
  await page.getByRole('tablist', { name: 'Tipo de período' }).getByRole('tab').last().click();
  await expect(page).toHaveURL(/modo=periodo/);
  await expect(cartaoKpi(page, 'Recebido no período'), 'o quadro do período já carregou').toContainText(reais(0));
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: /Receita mês a mês/ })).toHaveCount(0);
  const antes = page.url();
  await page.getByRole('main').locator('input[type="date"]').first().fill('2026-01-05');
  expect(page.url(), 'digitar a data ainda não muda o quadro').toBe(antes);
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page).toHaveURL(/de=2026-01-05/);
  await page.getByRole('tab', { name: 'Produtos' }).click();
  await expect(page).toHaveURL(/de=2026-01-05.*aba=produtos|aba=produtos.*de=2026-01-05/);
});

test('TQD-S03 turno aberto e fechado sem movimento não conta no quadro', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  await tenant.closeCash();
  await tenant.openCash();
  const comanda = await tenant.openComanda(tenant.owner, [tenant.item('lata')], { identificador: 'Única' });
  await tenant.owner.expect(tenant.pay(tenant.owner, comanda.id, [{ forma: 'PIX', valor: 8 }]), 200, 'pagar');
  await tenant.closeCash(tenant.owner, { contadoPix: 8 });
  await page.goto('/operacao/dashboard');
  await expect(cartaoKpi(page, 'Turnos de caixa')).toHaveText(/^Turnos de caixa1(?!\d)/);
  await expect(page.getByRole('main').locator('a[href^="/operacao/turnos/"]')).toHaveCount(1);
});

test('TQD-S04 espelho da comanda: só leitura e cancelado fora do total', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const sessaoId = (await tenant.cashState()).sessao.id;
  const comanda = await tenant.openComanda(tenant.owner, [tenant.item('lata', 1), tenant.porcaoItem(1)], { identificador: 'Espelho' });
  const pedido = comanda.pedidos.find((item: { itens: Array<{ produtoId: string }> }) => item.itens.some((linha) => linha.produtoId === tenant.catalog!.porcao.id));
  for (const [expectedStatus, status] of [['RECEBIDO', 'CANCELAMENTO_PENDENTE'], ['CANCELAMENTO_PENDENTE', 'CANCELADO']]) {
    await tenant.owner.expect(tenant.owner.patch(`/api/operacao/cozinha/${pedido.id}/status`, { status, expectedStatus }), 200, status!);
  }
  await tenant.owner.expect(tenant.pay(tenant.owner, comanda.id, [{ forma: 'PIX', valor: 8 }]), 200, 'pagar');
  await tenant.closeCash(tenant.owner, { contadoPix: 8 });
  await page.goto(`/operacao/turnos/${sessaoId}`);
  await page.getByTestId('turno-comandas-lista').getByRole('button').first().click();
  const espelho = janela(page, 'Espelho da comanda');
  await expect(espelho.getByText('Itens cancelados (fora do total líquido)')).toBeVisible();
  await expect(espelho.getByText('Total líquido', { exact: true }).locator('xpath=..')).toContainText(reais(8));
  await expect(espelho.getByRole('button')).toHaveCount(1);
  await expect(espelho.locator('input, select, textarea')).toHaveCount(0);
});

test('TCL-S04 no celular, a lista e a ficha cabem na tela e as ações do dono são fáceis de tocar', async ({ ops, page }) => {
  let rosa = { id: '' };
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    rosa = await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Rosa Mendes', telefone: '11987650073' }), 201, 'cliente');
  } });
  const envios = escritas(page, '/api/clientes');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/clientes', { waitUntil: 'networkidle' });
  const lapis = (await page.getByRole('button', { name: 'Editar Rosa Mendes' }).boundingBox())!;
  expect(lapis.x + lapis.width, 'o lápis fica dentro da tela').toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'a lista não sai para o lado').toBe(true);
  await page.goto(`/clientes/${rosa.id}`, { waitUntil: 'networkidle' });
  for (const nome of ['Unir', 'Editar', 'Anonimizar', 'Excluir']) {
    const caixa = (await page.getByRole('button', { name: nome, exact: true }).boundingBox())!;
    expect(caixa.x + caixa.width, `${nome}: dentro da tela`).toBeLessThanOrEqual(360);
    expect(caixa.height, `${nome}: 44 px ou mais`).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'a ficha não sai para o lado').toBe(true);
  expect(envios, 'só olhar não grava nada').toHaveLength(0);
});

test('TQD-S05 no celular, as abas e as setas do mês são fáceis de tocar e nada sai para o lado', async ({ ops, page }) => {
  await donoNaOperacao(ops, page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/dashboard', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Quadro' })).toBeVisible();
  await expect(cartaoKpi(page, 'Recebido no período')).toContainText(reais(0));
  const alvos = [
    page.getByRole('tab', { name: 'Visão' }), page.getByRole('tab', { name: 'Produtos' }),
    page.getByRole('tab', { name: 'Mês' }), page.getByRole('tab', { name: 'Intervalo' }),
    page.getByRole('button', { name: 'Mês anterior' }), page.getByRole('button', { name: 'Próximo mês' }),
  ];
  for (const alvo of alvos) {
    const caixa = (await alvo.boundingBox())!;
    expect(caixa.height, `${await alvo.textContent() || await alvo.getAttribute('aria-label')}: 44 px ou mais`).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
});
