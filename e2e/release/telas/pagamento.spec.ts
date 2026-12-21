import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/ops';
import { donoNaOperacao, escritas, indicador, pagarPelaTela, perderResposta, reais } from './apoio';

const janela = (page: Page, nome: string | RegExp) => page.getByRole('dialog', { name: nome });

test('TPG-S01 lança itens em sequência pela tela, com opcional, observação e aviso que some', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [], { identificador: 'Rui' })).id; } });
  const envios = escritas(page, `/comandas/${id}/pedidos`);
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: '+ Itens' }).click();
  const itens = janela(page, 'Adicionar item');
  const categoria = itens.getByRole('button', { name: /^Cardápio/ });
  await categoria.click();
  await itens.getByRole('button', { name: /^Porção QA/ }).click();
  const detalhe = page.getByRole('dialog').last();
  await detalhe.getByLabel(/Bacon QA/).check();
  await detalhe.getByRole('textbox').fill('sem cebola');
  await detalhe.getByRole('button', { name: /^Adicionar/ }).click();
  // Duas escolhas iguais viram uma linha só, com quantidade 2.
  for (let vez = 0; vez < 2; vez += 1) {
    await itens.getByRole('button', { name: /^Lata QA/ }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: /^Adicionar/ }).click();
  }
  await itens.getByRole('button', { name: 'Lançar na comanda' }).click();
  await expect(itens.getByText('Itens lançados. Selecione os próximos itens.')).toBeVisible();
  await expect(itens, 'a janela continua aberta para o próximo').toBeVisible();
  await expect(itens.getByRole('button', { name: 'Lançar na comanda' }), 'o carrinho esvaziou').toBeDisabled();
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo.itens).toHaveLength(2);
  expect(envios[0]!.corpo.itens[0]).toMatchObject({ quantidade: 1, observacao: 'sem cebola', opcionais: [{ opcionalId: tenant.catalog!.opcional.id, quantidade: 1 }] });
  expect(envios[0]!.corpo.itens[1]).toMatchObject({ quantidade: 2, opcionais: [] });
  expect(envios[0]!.corpo.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  await expect(itens.getByText('Itens lançados. Selecione os próximos itens.')).toHaveCount(0, { timeout: 8_000 });
  // Sair sem lançar descarta a escolha, depois de perguntar.
  await itens.getByRole('button', { name: /^Lata QA/ }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: /^Adicionar/ }).click();
  await itens.getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sair sem lançar' }).click();
  await page.getByRole('button', { name: '+ Itens' }).click();
  await expect(itens.getByRole('button', { name: 'Lançar na comanda' })).toBeDisabled();
  expect(envios).toHaveLength(1);
  expect((await tenant.comanda(tenant.owner, id)).total).toBe(51);
});

test('TPG-S02 na comanda o chope é lançado na hora, com novo total e litros disponíveis', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua')], { identificador: 'Lia' })).id; } });
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: '+ Itens' }).click();
  const itens = janela(page, 'Adicionar item');
  await itens.getByRole('button', { name: 'Chopes' }).click();
  await itens.getByRole('button', { name: 'Selecionar Tap 01, Pilsen QA' }).click();
  const lancar = itens.getByRole('button', { name: 'Adicionar à comanda' });
  await expect(lancar, 'sem volume não lança').toBeDisabled();
  await itens.getByRole('button', { name: /^500 ml/ }).click();
  await itens.getByRole('button', { name: 'Aumentar quantidade' }).click();
  await expect(itens.getByText(/^Novo total da comanda/)).toContainText(reais(41));
  await expect(itens.getByText('Disponível: 50 L')).toBeVisible();
  await lancar.click();
  await expect(itens.getByText('Disponível: 49 L')).toBeVisible();
  const comanda = await tenant.comanda(tenant.owner, id);
  expect(comanda.total).toBe(41);
  expect(comanda.pedidos.flatMap((pedido: any) => pedido.itens).find((item: any) => item.volumeMl === 500)).toMatchObject({ quantidade: 2 });
});

test('TPG-S03 dividir em até três formas, revisar, voltar e receber', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua', 20)], { identificador: 'Téo' })).id; } });
  const envios = escritas(page, `/comandas/${id}/`);
  await page.goto(`/operacao/comandas/${id}`);
  const fechar = page.getByRole('button', { name: /^Fechar Comanda/ });
  await expect(fechar).toHaveAttribute('data-audit', 'operacao-comanda-fechar');
  await fechar.click();
  const cobrar = page.getByRole('dialog');
  const revisar = cobrar.getByRole('button', { name: /^Revisar pagamento/ });
  const dividir = cobrar.getByRole('button', { name: '+ Dividir pagamento' });
  // Só os campos do valor recebido; o desconto tem outro rótulo.
  const valores = cobrar.getByLabel('Valor recebido');
  await expect(revisar, 'já vem completo no PIX').toBeEnabled();
  await expect(dividir, 'só aparece quando falta dinheiro').toHaveCount(0);
  await valores.first().fill('50,00');
  await expect(cobrar.getByText(/^Faltam/)).toContainText(reais(50));
  await expect(revisar).toBeDisabled();
  await dividir.click();
  await valores.nth(1).fill('20,00');
  await dividir.click();
  await expect(valores).toHaveCount(3);
  await valores.nth(2).fill('10,00');
  await expect(dividir, 'no máximo três').toHaveCount(0);
  await cobrar.getByRole('button', { name: 'Remover' }).nth(1).click();
  await expect(valores).toHaveCount(2);
  await cobrar.getByRole('button', { name: /Usar\s*restante/ }).nth(1).click();
  await expect(cobrar.getByText('Pagamento completo')).toBeVisible();
  await valores.nth(1).fill('60,00');
  await expect(cobrar.getByText(/^Excedeu/)).toContainText(reais(10));
  await expect(revisar).toBeDisabled();
  await valores.nth(1).fill('50,00');
  await cobrar.getByRole('button', { name: 'Cartão' }).nth(1).click();
  await cobrar.getByRole('button', { name: 'Crédito' }).click();
  await revisar.click();
  await expect(page.getByRole('heading', { name: 'Confirmar pagamento?' })).toBeVisible();
  expect(envios, 'revisar ainda não cobra').toHaveLength(0);
  await cobrar.getByRole('button', { name: 'Voltar' }).click();
  await expect(valores.first(), 'voltar mantém o que foi digitado').toHaveValue(/50,00/);
  await pagarPelaTela(page);
  const recibo = janela(page, 'Comanda Fechada');
  await expect(recibo).toContainText(reais(100));
  await expect(recibo.getByText(/^Pix/)).toContainText(reais(50));
  await expect(recibo.getByText(/^Cartão crédito/)).toContainText(reais(50));
  expect(envios.map((envio) => envio.caminho)).toEqual([`/api/operacao/comandas/${id}/pagamentos`]);
  expect(envios[0]!.corpo).toMatchObject({ deixarPendente: false, pagamentos: [{ forma: 'PIX', valor: 50 }, { forma: 'CARTAO_CREDITO', valor: 50 }] });
  await recibo.getByRole('button', { name: 'OK' }).click();
  await expect(page).toHaveURL(/\/operacao\/comandas$/);
  expect((await tenant.comanda(tenant.owner, id)).status).toBe('FECHADA');
});

test('TPG-S04 a janela de pagamento não fecha ao tocar fora nem durante o envio', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua')], { identificador: 'Noa' })).id; } });
  const envios = escritas(page, `/comandas/${id}/pagamentos`);
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toBeVisible();
  let liberar = () => {};
  const segurar = new Promise<void>((resolve) => { liberar = resolve; });
  await page.route(`**/comandas/${id}/pagamentos`, async (rota) => { await segurar; await rota.continue(); });
  await page.getByRole('button', { name: /^Revisar pagamento/ }).click();
  await page.getByRole('button', { name: /^Efetuar pagamento/ }).evaluate((botao) => { (botao as HTMLButtonElement).click(); (botao as HTMLButtonElement).click(); });
  await expect(page.getByRole('button', { name: 'Processando...' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toBeVisible();
  liberar();
  await expect(janela(page, 'Comanda Fechada')).toBeVisible();
  expect(new Set(envios.map((envio) => envio.corpo.idempotencyKey)).size, 'mesmo com dois toques, a mesma chave').toBe(1);
});

test('TPG-S05 cortesia: desconto total dispensa forma de pagamento', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua', 2)], { identificador: 'Mel' })).id; } });
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await page.getByLabel('Desconto', { exact: true }).fill('10,00');
  await expect(page.getByText('Cortesia integral — não será necessário informar pagamento.')).toBeVisible();
  await page.getByRole('button', { name: 'Revisar cortesia' }).click();
  await expect(page.getByRole('heading', { name: 'Confirmar cortesia?' })).toBeVisible();
  await page.getByRole('button', { name: 'Concluir cortesia' }).click();
  await expect(janela(page, 'Comanda Fechada').getByText('Cortesia — sem pagamento')).toBeVisible();
  expect(await tenant.comanda(tenant.owner, id)).toMatchObject({ status: 'FECHADA', desconto: 10, total: 0, pagamentos: [] });
});

test('TPG-S06 deixar pendente confirma cliente, telefone e valor', async ({ ops, page }) => {
  let id = '';
  let semTelefone = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    id = (await t.openComanda(t.owner, [t.item('lata')], { clienteNome: 'Paula Reis', clienteTelefone: '11987650011' })).id;
    semTelefone = (await t.openComanda(t.owner, [t.item('lata')], { identificador: 'Sem telefone' })).id;
  } });
  await page.goto(`/operacao/comandas/${semTelefone}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await expect(page.getByRole('button', { name: 'Deixar pendente' })).toBeDisabled();
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await page.getByRole('button', { name: 'Deixar pendente' }).click();
  const confirmar = janela(page, 'Confirmar conta pendente');
  await expect(confirmar).toContainText('Paula Reis');
  await expect(confirmar).toContainText(/8765-0011/);
  await expect(confirmar).toContainText(reais(8));
  expect((await tenant.comanda(tenant.owner, id)).status, 'primeiro toque só pergunta').toBe('ABERTA');
  await confirmar.getByRole('button', { name: 'Confirmar pendência' }).click();
  await expect(janela(page, 'Comanda Fechada').getByText('Conta pendente registrada')).toBeVisible();
  const comanda = await tenant.comanda(tenant.owner, id);
  expect(comanda.contaPendente).toMatchObject({ saldo: 8 });
  expect((await tenant.cashState()).sessao.esperado.totalVendas, 'não entra no recebido').toBe(0);
});

test('TPG-S07 pagar itens cobra só o escolhido e a comanda segue aberta', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua', 2), t.item('lata')], { identificador: 'Turma' })).id; } });
  const envios = escritas(page, `/comandas/${id}/pagar-itens`);
  await page.goto(`/operacao/comandas/${id}`);
  const abrir = page.getByRole('button', { name: 'Pagar itens', exact: true });
  await expect(abrir).toHaveAttribute('data-audit', 'operacao-comanda-pagar-itens');
  await abrir.click();
  const cobrar = page.getByRole('dialog');
  await expect(cobrar.getByText('Marque acima os itens que a pessoa vai pagar.')).toBeVisible();
  await expect(cobrar.getByRole('button', { name: /^Revisar pagamento/ })).toBeDisabled();
  await expect(cobrar.getByRole('list', { name: 'Itens para pagar' }).getByRole('listitem')).toHaveCount(2);
  const mais = cobrar.getByRole('button', { name: 'Pagar mais uma unidade de Água QA' });
  await mais.click();
  await mais.click();
  await expect(mais, 'não passa do que existe').toBeDisabled();
  await cobrar.getByRole('button', { name: 'Tirar uma unidade de Água QA' }).click();
  await pagarPelaTela(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('comanda-pago-falta')).toContainText(/falta R\$\s13,00/);
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo).toMatchObject({ itens: [{ quantidade: 1 }], pagamentos: [{ forma: 'PIX', valor: 5 }] });
  expect(await tenant.comanda(tenant.owner, id)).toMatchObject({ status: 'ABERTA', pago: 5, falta: 13, total: 18 });
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await pagarPelaTela(page);
  await expect(janela(page, 'Comanda Fechada')).toBeVisible();
  expect((await tenant.cashState()).sessao.esperado.totalVendas).toBe(18);
});

test('TPG-S08 comanda: pedidos, resumo, quantidade, encerrar vazia e abrir outra', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [], { identificador: 'Ivo' })).id; } });
  await page.goto(`/operacao/comandas/${id}`);
  await expect(page.getByText('Nenhum item ainda. Adicione itens para registrar consumo.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Encerrar comanda' })).toHaveAttribute('data-audit', 'operacao-comanda-cancelar');
  await tenant.owner.expect(tenant.owner.post(`/api/operacao/comandas/${id}/pedidos`, { itens: [tenant.item('lata')], idempotencyKey: randomUUID() }), 201, 'pedido');
  await page.reload();
  const visao = page.getByRole('navigation', { name: 'Visualização dos itens da comanda' });
  await expect(visao.getByRole('button', { name: 'Pedidos (1)' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Adicionar um Lata QA' }).click();
  await expect(page.locator('.comanda-total')).toContainText(reais(16));
  await visao.getByRole('button', { name: 'Resumo da conta', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Lata QA' })).toContainText('2x');
  await expect(page.getByText('Total da conta')).toBeVisible();
  await visao.getByRole('button', { name: /^Pedidos/ }).click();
  await page.getByRole('button', { name: 'Remover um Lata QA' }).click();
  await expect(page.locator('.comanda-total')).toContainText(reais(8));
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Remover um Lata QA' }).click();
  await page.getByRole('button', { name: 'Encerrar comanda' }).click();
  await expect(page).toHaveURL(/\/operacao\/comandas$/);
  expect((await tenant.comanda(tenant.owner, id)).status).toBe('CANCELADA');
  await page.goto(`/operacao/comandas/${id}`);
  await expect(page.getByText('Comanda cancelada — encerrada sem consumação.')).toBeVisible();
  await page.getByRole('button', { name: /^Nova comanda · / }).click();
  await expect(page).not.toHaveURL(new RegExp(id));
  await expect(page.getByText('Nenhum item ainda. Adicione itens para registrar consumo.')).toBeVisible();
});

test('TPG-S09 item já entregue só sai com motivo e tratamento de estoque', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const comanda = await t.openComanda(t.owner, [t.porcaoItem(2)], { identificador: 'Gil' });
    id = comanda.id;
    await t.advanceKitchen(t.owner, comanda.pedidos[0].id, ['EM_PREPARO', 'PRONTO', 'ENTREGUE']);
  } });
  const envios = escritas(page, `/comandas/${id}/itens/`);
  await page.goto(`/operacao/comandas/${id}`);
  await page.locator('[data-comanda-item-id]').getByRole('button').last().click();
  const cancelar = janela(page, 'Cancelar item já entregue');
  await cancelar.getByLabel('Quantidade a cancelar').fill('1');
  await expect(cancelar).toContainText(reais(30));
  const confirmar = cancelar.getByRole('button', { name: 'Confirmar cancelamento' });
  await expect(confirmar, 'motivo é obrigatório').toBeDisabled();
  await expect(cancelar.getByRole('radio', { name: /Preparado, entregue ou perdido/ }), 'padrão não devolve estoque').toBeChecked();
  await cancelar.getByRole('radio', { name: /Erro de lançamento/ }).check();
  await cancelar.getByLabel('Motivo obrigatório').fill('Lançado em dobro');
  await confirmar.click();
  await expect(cancelar).toHaveCount(0);
  expect(envios).toHaveLength(1);
  expect(envios[0]).toMatchObject({ metodo: 'DELETE', corpo: { quantidade: 1, quantidadeEsperada: 2, motivo: 'Lançado em dobro', tratamentoEstoque: 'ERRO_LANCAMENTO' } });
  expect((await tenant.comanda(tenant.owner, id)).total).toBe(30);
});

test('TPG-S10 venda avulsa: lista, desconto, recibo com senha e estoque que limita', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const envios = escritas(page, '/operacao/vendas');
  await page.goto('/operacao/comandas/venda-avulsa');
  await page.getByLabel('Nome do cliente (cozinha)').fill('ana');
  const pagar = page.getByRole('button', { name: /^Pagar · / });
  await expect(pagar, 'carrinho vazio não cobra').toHaveCount(0);
  await page.getByRole('button', { name: '+ Item' }).click();
  const itens = janela(page, 'Adicionar item');
  await itens.getByRole('button', { name: /^Cardápio/ }).click();
  await itens.getByRole('button', { name: /^Porção QA/ }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: /^Adicionar/ }).click();
  await itens.getByRole('button', { name: 'Adicionar à venda' }).click();
  await expect(pagar).toContainText(reais(30));
  await expect(pagar).toHaveAttribute('data-audit', 'venda-avulsa-pagar');
  await pagar.click();
  await page.getByLabel('Desconto', { exact: true }).fill('5,00');
  await page.getByRole('button', { name: 'Dinheiro' }).click();
  await pagarPelaTela(page);
  const recibo = janela(page, 'Venda concluída');
  await expect(recibo).toContainText(reais(25));
  await expect(recibo.getByText(/^Dinheiro/)).toContainText(reais(25));
  await expect(recibo.getByText(/^Senha \d+ enviada para a cozinha/)).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo).toMatchObject({ nomeCliente: 'Ana', desconto: 5, pagamentos: [{ forma: 'DINHEIRO', valor: 25 }] });
  await recibo.getByRole('button', { name: 'OK' }).click();
  await expect(page).toHaveURL(/\/operacao\/comandas$/);
  await expect(indicador(page, 'Receita avulsa')).toContainText(reais(25));
  expect((await tenant.kitchenOrders(tenant.owner)).length).toBe(1);
});

test('TPG-S11 sem produtos a venda avulsa leva ao catálogo', async ({ ops, page }) => {
  const tenant = await ops.tenant();
  const { loginPage } = await import('../support/ops');
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await page.goto('/operacao/comandas/venda-avulsa');
  await expect(page.getByText('Nenhum produto no catálogo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir ao catálogo' })).toHaveAttribute('href', '/operacao/catalogo');
});

test('TPG-S12 janela prende o foco, fecha com Esc e devolve o foco', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua')], { identificador: 'Foco' })).id; } });
  await page.goto(`/operacao/comandas/${id}`);
  const abrir = page.getByRole('button', { name: '+ Itens' });
  await abrir.focus();
  await page.keyboard.press('Enter');
  const itens = janela(page, 'Adicionar item');
  await expect(itens).toBeVisible();
  const focoDentro = () => itens.evaluate((caixa) => caixa.contains(document.activeElement));
  await expect.poll(focoDentro, { message: 'a janela recebe o foco ao abrir' }).toBe(true);
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab');
    expect(await focoDentro(), `foco dentro após ${i + 1} toques`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(itens).toHaveCount(0);
  await expect(abrir).toBeFocused();
});

test('TPG-X01 mudar a quantidade de uma linha não mexe na outra do mesmo produto', async ({ ops, page, evidence }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [], { identificador: 'Duas' })).id; } });
  await evidence.checkpoint();
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: '+ Itens' }).click();
  const itens = janela(page, 'Adicionar item');
  await itens.getByRole('button', { name: /^Cardápio/ }).click();
  for (const comBacon of [true, false]) {
    await itens.getByRole('button', { name: /^Porção QA/ }).click();
    const detalhe = page.getByRole('dialog').last();
    if (comBacon) await detalhe.getByLabel(/Bacon QA/).check();
    await detalhe.getByRole('button', { name: /^Adicionar/ }).click();
  }
  const menos = itens.getByRole('button', { name: 'Remover um Porção QA' });
  await expect(menos).toHaveCount(2);
  await menos.first().click();
  await expect(menos, 'tirou uma porção, a outra fica').toHaveCount(1, { timeout: 3_000 });
  await expect(itens.getByText('Bacon QA'), 'sobrou a porção sem bacon').toHaveCount(0);
});

test('TPG-X02 venda avulsa: remover uma linha não tira a outra do mesmo produto', async ({ ops, page, evidence }) => {
  await donoNaOperacao(ops, page);
  await evidence.checkpoint();
  await page.goto('/operacao/comandas/venda-avulsa');
  await page.getByRole('button', { name: '+ Item' }).click();
  const itens = janela(page, 'Adicionar item');
  await itens.getByRole('button', { name: /^Cardápio/ }).click();
  for (const comBacon of [true, false]) {
    await itens.getByRole('button', { name: /^Porção QA/ }).click();
    const detalhe = page.getByRole('dialog').last();
    if (comBacon) await detalhe.getByLabel(/Bacon QA/).check();
    await detalhe.getByRole('button', { name: /^Adicionar/ }).click();
  }
  await itens.getByRole('button', { name: 'Adicionar à venda' }).click();
  const remover = page.getByRole('button', { name: 'Remover item' });
  await expect(remover).toHaveCount(2);
  await remover.first().click();
  await expect(remover, 'a outra porção fica na venda').toHaveCount(1);
});

test('TPG-S13 resposta perdida ao lançar: tentar de novo não lança em dobro, e a rodada seguinte igual é lançada', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [], { identificador: 'Nilo' })).id; } });
  const latas = async () => (await tenant.comanda(tenant.owner, id)).total / 8;
  await page.goto(`/operacao/comandas/${id}`);
  const itens = janela(page, 'Adicionar item');
  const escolher = async () => {
    await page.getByRole('button', { name: '+ Itens' }).click();
    await itens.getByRole('button', { name: /^Cardápio/ }).click();
    await itens.getByRole('button', { name: /^Lata QA/ }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: /^Adicionar/ }).click();
  };
  const lancar = itens.getByRole('button', { name: 'Lançar na comanda' });
  const rede = await perderResposta(page, /\/pedidos$/);
  await escolher();
  await lancar.click();
  await expect(itens.getByText(/Não foi possível falar com o servidor/)).toBeVisible();
  expect(rede.perdidas()).toBe(1);
  expect(await latas(), 'o servidor gravou').toBe(1);
  await rede.religar();
  await lancar.click();
  await expect(itens.getByText('Itens lançados. Selecione os próximos itens.')).toBeVisible();
  expect(await latas(), 'a repetição não lança de novo').toBe(1);

  // Outra perda, mas agora a pessoa fecha a janela, vê o item na comanda e pede outra rodada igual.
  const outra = await perderResposta(page, /\/pedidos$/);
  await itens.getByRole('button', { name: 'Fechar' }).click();
  await escolher();
  await lancar.click();
  await expect(itens.getByText(/Não foi possível falar com o servidor/)).toBeVisible();
  await outra.religar();
  await itens.getByRole('button', { name: 'Fechar' }).click();
  const pergunta = page.getByRole('alertdialog', { name: 'Sair sem confirmar o lançamento?' });
  await expect(pergunta, 'o servidor pode ter gravado: não afirma que faltou lançar').toContainText('Confira na comanda');
  await pergunta.getByRole('button', { name: 'Sair', exact: true }).click();
  await expect(page.locator('.comanda-total'), 'a comanda se atualiza depois da falha').toContainText(reais(16));
  await escolher();
  await lancar.click();
  await expect(itens.getByText('Itens lançados. Selecione os próximos itens.')).toBeVisible();
  expect(await latas(), 'a rodada nova não é confundida com repetição').toBe(3);
});

test('TPG-S14 resposta perdida ao pagar itens: outra escolha é registrada e a mesma não cobra de novo', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua', 2), t.item('lata')], { identificador: 'Grupo' })).id; } });
  const pago = async () => (await tenant.comanda(tenant.owner, id)).pago;
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: 'Pagar itens', exact: true }).click();
  const cobrar = page.getByRole('dialog');
  const mais = (nome: string) => cobrar.getByRole('button', { name: `Pagar mais uma unidade de ${nome}` });
  const rede = await perderResposta(page, /\/pagar-itens$/);
  await mais('Água QA').click();
  await pagarPelaTela(page);
  await expect(cobrar.getByText(/Não foi possível falar com o servidor/)).toBeVisible();
  expect(await pago(), 'o servidor gravou a primeira água').toBe(5);
  await rede.religar();
  await expect(cobrar.getByText(/1 já pago/), 'a janela mostra o que já foi pago').toBeVisible();

  // A mesma escolha é repetição: não cobra a segunda água.
  const efetuar = page.getByRole('button', { name: /^Efetuar pagamento/ });
  if (await efetuar.isVisible()) await efetuar.click(); else await pagarPelaTela(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await pago()).toBe(5);

  // Agora a resposta se perde e a pessoa muda a escolha: as duas precisam ficar registradas.
  const outra = await perderResposta(page, /\/pagar-itens$/);
  await page.getByRole('button', { name: 'Pagar itens', exact: true }).click();
  await mais('Água QA').click();
  await pagarPelaTela(page);
  await expect(cobrar.getByText(/Não foi possível falar com o servidor/)).toBeVisible();
  await outra.religar();
  await expect(mais('Água QA'), 'a água paga sai da lista').toHaveCount(0);
  const voltar = cobrar.getByRole('button', { name: 'Voltar' });
  if (await voltar.isVisible()) await voltar.click();
  await mais('Lata QA').click();
  await pagarPelaTela(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await pago(), 'a lata também foi registrada').toBe(18);
  expect((await tenant.cashState()).sessao.esperado.totalVendas).toBe(18);
});

test('TPG-S15 resposta perdida ao deixar pendente: pagar em seguida não finge que recebeu', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('lata')], { clienteNome: 'Paula Reis', clienteTelefone: '11987650012' })).id; } });
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  const rede = await perderResposta(page, /\/pagamentos$/);
  await page.getByRole('button', { name: 'Deixar pendente' }).click();
  await janela(page, 'Confirmar conta pendente').getByRole('button', { name: 'Confirmar pendência' }).click();
  await expect.poll(rede.perdidas).toBe(1);
  await rede.religar();
  const corpo = page.waitForResponse((resposta) => resposta.url().endsWith('/pagamentos') && resposta.request().method() === 'POST');
  const voltar = page.getByRole('dialog').getByRole('button', { name: 'Voltar' });
  if (await voltar.isVisible()) await voltar.click();
  await pagarPelaTela(page);
  expect((await corpo).status(), 'a conta já está pendente: o servidor recusa em vez de dizer que recebeu').toBe(409);
  await expect(page.getByText('Esta comanda já foi fechada').first()).toBeVisible();
  expect((await tenant.comanda(tenant.owner, id)).contaPendente).toMatchObject({ saldo: 8 });
});

test('TPG-S16 toque duplo em "Revisar pagamento" não paga sem conferir', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('lata')], { identificador: 'Nina' })).id; } });
  const envios = escritas(page, '/pagamentos');
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  const revisar = page.getByRole('button', { name: /^Revisar pagamento/ });
  const pagar = janela(page, 'Confirmar pagamento?').getByRole('button', { name: /^Efetuar pagamento/ });
  await revisar.click();
  await page.waitForTimeout(600);
  const area = (await pagar.boundingBox())!;
  await page.getByRole('dialog').getByRole('button', { name: 'Voltar' }).click();
  // O que o dedo encontra no lugar de "Efetuar pagamento" logo depois da janela mudar, e depois da espera.
  const encontrado = await revisar.evaluate(async (botao, { x, y }) => {
    const noPonto = () => document.elementFromPoint(x, y)?.closest('button')?.textContent?.trim() ?? '';
    (botao as HTMLButtonElement).click();
    await new Promise((pronto) => requestAnimationFrame(() => requestAnimationFrame(pronto)));
    const logo = noPonto();
    await new Promise((pronto) => setTimeout(pronto, 600));
    return { logo, depois: noPonto() };
  }, { x: area.x + area.width / 2, y: area.y + area.height / 2 });
  expect(encontrado.logo, 'o segundo toque não acerta o botão').toBe('');
  expect(encontrado.depois, 'passada a espera, o botão funciona').toContain('Efetuar pagamento');
  expect(envios).toHaveLength(0);
});

test('TPG-S17 comanda: sair com item escolhido e não lançado pergunta antes', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [], { identificador: 'Bia' })).id; } });
  const envios = escritas(page, `/comandas/${id}/pedidos`);
  await page.goto(`/operacao/comandas/${id}`);
  const itens = janela(page, 'Adicionar item');
  const pergunta = page.getByRole('alertdialog', { name: 'Sair sem lançar os itens?' });
  const abrir = () => page.getByRole('button', { name: '+ Itens' }).click();
  const fechar = itens.getByRole('button', { name: 'Fechar' });
  const lancar = itens.getByRole('button', { name: 'Lançar na comanda' });

  await abrir();
  await fechar.click();
  await expect(itens, 'sem nada escolhido fecha direto').toHaveCount(0);

  await abrir();
  await itens.getByRole('button', { name: /^Cardápio/ }).click();
  await itens.getByRole('button', { name: /^Lata QA/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog'), 'Esc no detalhe volta só um passo').toHaveCount(1);
  for (let vez = 0; vez < 2; vez += 1) {
    await itens.getByRole('button', { name: /^Lata QA/ }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: /^Adicionar/ }).click();
  }
  const sair = { Fechar: () => fechar.click(), Esc: () => page.keyboard.press('Escape'), 'toque fora': () => page.mouse.click(4, 4) };
  for (const [jeito, tentar] of Object.entries(sair)) {
    await tentar();
    await expect(pergunta, jeito).toContainText('2 itens escolhidos ainda não foram lançados na comanda.');
    await pergunta.getByRole('button', { name: 'Continuar lançando' }).click();
    await expect(pergunta).toHaveCount(0);
    await expect(lancar, `${jeito}: a escolha continua`).toBeEnabled();
  }

  // Na aba de chope a lista continua à vista, com botão próprio.
  await itens.getByRole('button', { name: 'Chopes' }).click();
  await expect(itens.getByText(/^2 itens ainda não lançados/)).toBeVisible();
  await itens.getByRole('button', { name: 'Selecionar Tap 01, Pilsen QA' }).click();
  await itens.getByRole('button', { name: /^500 ml/ }).click();
  await expect(itens.getByRole('button', { name: 'Aumentar quantidade' }), 'a lista não esconde a quantidade').toBeInViewport({ ratio: 1 });
  await itens.getByRole('button', { name: 'Adicionar à comanda' }).click();
  await expect(itens.getByText('Itens lançados. Selecione os próximos itens.')).toBeVisible();
  await expect(itens.getByText(/^2 itens ainda não lançados/), 'lançar o chope não leva a lista').toBeVisible();
  await itens.getByRole('button', { name: 'Lançar estes itens' }).click();
  await expect(itens.getByText(/^2 itens ainda não lançados/)).toHaveCount(0);
  expect(envios.map((envio) => envio.corpo.itens.map((item: any) => [item.quantidade, item.volumeMl ?? null]))).toEqual([[[1, 500]], [[2, null]]]);

  // Chope escolhido e não lançado também pergunta; sair de verdade não grava nada.
  await itens.getByRole('button', { name: /^500 ml/ }).click();
  await fechar.click();
  await expect(pergunta).toContainText('1 item escolhido ainda não foi lançado na comanda.');
  await pergunta.getByRole('button', { name: 'Sair sem lançar' }).click();
  await expect(itens).toHaveCount(0);
  expect(envios).toHaveLength(2);
  await abrir();
  await fechar.click();
  await expect(itens, 'a escolha abandonada não volta').toHaveCount(0);
  expect((await tenant.comanda(tenant.owner, id)).pedidos).toHaveLength(2);
});

test('TPG-S18 venda avulsa: sair com item escolhido e não adicionado pergunta antes', async ({ ops, page }) => {
  await donoNaOperacao(ops, page);
  await page.goto('/operacao/comandas/venda-avulsa');
  await page.getByRole('button', { name: '+ Item' }).click();
  const itens = janela(page, 'Adicionar item');
  await itens.getByRole('button', { name: /^Cardápio/ }).click();
  await itens.getByRole('button', { name: /^Lata QA/ }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: /^Adicionar/ }).click();
  await itens.getByRole('button', { name: 'Fechar' }).click();
  const pergunta = page.getByRole('alertdialog', { name: 'Sair sem adicionar os itens?' });
  await expect(pergunta).toContainText('1 item escolhido ainda não foi adicionado à venda.');
  await pergunta.getByRole('button', { name: 'Continuar escolhendo' }).click();
  await itens.getByRole('button', { name: 'Chopes' }).click();
  await expect(itens.getByText(/^1 item ainda não adicionado/), 'a lista aparece na aba de chope').toBeVisible();
  await itens.getByRole('button', { name: 'Adicionar à venda' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Pagar · / })).toContainText(reais(8));
});
