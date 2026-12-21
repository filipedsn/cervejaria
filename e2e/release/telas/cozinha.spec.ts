import { expect, test, uniquePhone } from '../support/ops';
import { contarToques, donoNaOperacao, escritas, irPeloMenu } from './apoio';

test('TCZ-S01 pedido anda pelas etapas na tela e some da fila ao ser entregue', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Mesa Um' });
  const envios = escritas(page, '/operacao/cozinha/');
  await page.goto('/operacao/cozinha');
  const cartao = page.getByRole('article').filter({ hasText: 'Mesa Um', visible: true }).first();
  await expect(page.getByRole('button', { name: 'Na fila (1)' })).toBeVisible();
  await cartao.getByRole('button', { name: 'Iniciar preparo', exact: true }).click();
  await cartao.getByRole('button', { name: 'Voltar', exact: true }).click();
  await cartao.getByRole('button', { name: 'Iniciar preparo', exact: true }).click();
  await cartao.getByRole('button', { name: 'Pronto', exact: true }).click();
  await cartao.getByRole('button', { name: 'Entregue', exact: true }).click();
  await expect(page.getByText('Nenhum pedido na cozinha')).toBeVisible();
  expect(envios.map((envio) => [envio.corpo.expectedStatus, envio.corpo.status])).toEqual([
    ['RECEBIDO', 'EM_PREPARO'], ['EM_PREPARO', 'RECEBIDO'], ['RECEBIDO', 'EM_PREPARO'], ['EM_PREPARO', 'PRONTO'], ['PRONTO', 'ENTREGUE'],
  ]);
  await page.getByRole('button', { name: 'Entregues hoje' }).click();
  await expect(page.getByRole('article').filter({ hasText: 'Mesa Um', visible: true }).first()).toBeVisible();
});

test('TCZ-S02 som por aparelho e estação: um aviso por pedido novo, nenhum para os que já estavam', async ({ ops, page }) => {
  const toques = await contarToques(page);
  await page.addInitScript(() => {
    const alvo = window as unknown as { __tela: string[] };
    alvo.__tela = [];
    const trava = { released: false, addEventListener() {}, removeEventListener() {}, async release() { alvo.__tela.push('solta'); } };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { async request(tipo: string) { alvo.__tela.push(tipo); return trava; } } });
  });
  const tela = () => page.evaluate(() => (window as unknown as { __tela: string[] }).__tela);
  const tenant = await donoNaOperacao(ops, page);
  await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Antiga' });
  await page.goto('/operacao/cozinha', { waitUntil: 'networkidle' });
  const ligar = page.getByRole('button', { name: 'Ativar som de novos pedidos' });
  await expect(ligar, 'nasce desligado').toHaveAttribute('aria-pressed', 'false');
  expect(await tela()).toEqual([]);
  await ligar.click();
  const desligar = page.getByRole('button', { name: 'Desativar som de novos pedidos' });
  await expect(desligar).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(tela, { message: 'a tela fica acesa' }).toContain('screen');
  const inicial = await toques();
  await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Nova' });
  await expect(page.getByText('Nova', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect.poll(toques).toBeGreaterThan(inicial);
  await page.waitForTimeout(1_500);
  const umAviso = (await toques()) - inicial;
  await page.waitForTimeout(3_000);
  expect((await toques()) - inicial, 'não repete para o mesmo pedido').toBe(umAviso);
  expect(await page.evaluate(() => [localStorage.getItem('quiver:cozinha-alerta'), localStorage.getItem('quiver:bar-alerta')]), 'o bar é outra escolha').toEqual(['1', null]);
  // Reabrir não apita para quem já estava na fila.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1_500);
  expect(await toques()).toBe(0);
  const sino = page.getByRole('button', { name: /(Desativar|Liberar) som de novos pedidos/ });
  if ((await sino.getAttribute('aria-label'))!.startsWith('Liberar')) await sino.click();
  await desligar.click();
  await expect(ligar).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('quiver:cozinha-alerta'))).toBeNull();
});

test('TCZ-S03 som travado pelo navegador mostra "Liberar som"', async ({ ops, page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('quiver:cozinha-alerta', '1');
    Object.defineProperty(AudioContext.prototype, 'state', { configurable: true, get: () => 'suspended' });
    AudioContext.prototype.resume = async () => undefined;
  });
  await donoNaOperacao(ops, page);
  await page.goto('/operacao/cozinha');
  await expect(page.getByRole('button', { name: 'Liberar som de novos pedidos' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Toque na campainha para liberar o som depois que a tela dormiu.')).toBeVisible();
});

test('TCZ-S04 na TV, pedido novo e cancelamento pedido se distinguem dos demais', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const novo = await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Novo' });
  const preparo = await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Preparo' });
  const cancelar = await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Cancelar' });
  await tenant.owner.expect(tenant.owner.patch(`/api/operacao/cozinha/${preparo.pedidos[0].id}/status`, { status: 'EM_PREPARO', expectedStatus: 'RECEBIDO' }), 200, 'preparo');
  await tenant.owner.expect(tenant.owner.patch(`/api/operacao/cozinha/${cancelar.pedidos[0].id}/status`, { status: 'CANCELAMENTO_PENDENTE', expectedStatus: 'RECEBIDO' }), 200, 'pedir cancelamento');
  await page.goto('/operacao/cozinha/tv');
  const estilo = (nome: string) => page.locator('article').filter({ hasText: nome, visible: true }).first()
    .evaluate((el) => { const css = getComputedStyle(el); return { animado: css.animationName !== 'none' && Number.parseFloat(css.animationDuration) > 0, borda: css.borderTopColor }; });
  await expect(page.locator('article').filter({ hasText: 'Cancelamento solicitado', visible: true }).first()).toBeVisible();
  expect((await estilo('Novo')).animado, 'o novo pulsa').toBe(true);
  expect((await estilo('Preparo')).animado).toBe(false);
  expect((await estilo('Cancelar')).borda).not.toBe((await estilo('Preparo')).borda);
  expect(novo.id).toBeTruthy();
});

test('TCZ-S05 mudança na cozinha chega ao estoque e à comanda sem recarregar', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const comanda = await tenant.openComanda(tenant.owner, [tenant.porcaoItem(2)], { identificador: 'Devolver' });
  await page.goto('/operacao/comandas');
  await expect(page.getByText('Devolver').first()).toBeVisible();
  await irPeloMenu(page, 'Cozinha');
  const cartao = page.getByRole('article').filter({ hasText: 'Devolver', visible: true }).first();
  await cartao.getByRole('button', { name: 'Cancelar pedido' }).click();
  await page.getByRole('button', { name: 'Solicitar cancelamento', exact: true }).click();
  await cartao.getByRole('button', { name: 'Confirmar cancelamento' }).click();
  await expect(cartao).toHaveCount(0);
  await irPeloMenu(page, 'Comandas');
  await page.getByText('Devolver').first().click();
  await expect(page).toHaveURL(new RegExp(comanda.id));
  await expect(page.getByText(/R\$\s0,00/).first()).toBeVisible();
});

test('TCZ-S06 no tablet deitado, o máximo de colunas escolhido no aparelho vale na TV da cozinha', async ({ ops, page }) => {
  // Regra atual: o teto só entra no layout de tablet (até 1366 px ou toque); em tela maior o app o ignora.
  await page.setViewportSize({ width: 1360, height: 800 });
  const tenant = await donoNaOperacao(ops, page);
  for (let i = 1; i <= 4; i += 1) await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: `Pedido ${i}` });
  await page.goto('/operacao/configuracoes/pdv');
  const cozinha = page.locator('section[aria-labelledby="cozinha-visual-title"]');
  const colunas = cozinha.getByLabel(/^Máximo de pedidos por linha/);
  await page.waitForLoadState('networkidle');
  if (!(await colunas.isVisible())) await page.locator('summary').filter({ hasText: /^\s*Cozinha/ }).first().click();
  await colunas.selectOption('2');
  await page.goto('/operacao/cozinha/tv');
  const pedidos = page.locator('article').filter({ hasText: /Pedido \d/, visible: true });
  await expect(pedidos).toHaveCount(4);
  const colunasNaTela = () => pedidos.evaluateAll((cartoes) => new Set(cartoes.map((cartao) => Math.round(cartao.getBoundingClientRect().left))).size);
  await expect.poll(colunasNaTela, { message: 'no máximo duas colunas, mesmo com espaço para mais' }).toBe(2);
});

test('TCZ-S07 no celular, nome longo não esconde a senha nem o tempo, e Voltar e Cancelar pedido ficam separados', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: async (t) => {
    const comanda = await t.openComanda(t.owner, [t.porcaoItem(1)], { identificador: 'Aniversário da turma inteira do escritório central' });
    await t.advanceKitchen(t.owner, comanda.pedidos[0].id, ['EM_PREPARO']);
  } });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/cozinha', { waitUntil: 'networkidle' });
  const cartao = page.getByRole('article').filter({ hasText: 'Aniversário', visible: true }).first();
  const senha = cartao.getByText(/^Senha \d+$/);
  await expect(senha).toBeVisible();
  expect(await senha.evaluate((texto) => texto.scrollWidth <= texto.clientWidth), 'a senha aparece inteira').toBe(true);
  const tempo = cartao.locator('[aria-label="Tempo em preparando"]');
  await expect(tempo).toBeVisible();
  const [caixaCartao, caixaTempo] = [(await cartao.boundingBox())!, (await tempo.boundingBox())!];
  expect(caixaTempo.x + caixaTempo.width, 'o tempo fica dentro do cartão').toBeLessThanOrEqual(caixaCartao.x + caixaCartao.width);
  const voltar = cartao.getByRole('button', { name: 'Voltar', exact: true });
  const cancelar = cartao.getByRole('button', { name: 'Cancelar pedido' });
  const [caixaVoltar, caixaCancelar] = [(await voltar.boundingBox())!, (await cancelar.boundingBox())!];
  for (const caixa of [caixaVoltar, caixaCancelar]) expect(caixa.height, 'fácil de tocar: 44 px ou mais').toBeGreaterThanOrEqual(44);
  expect(caixaVoltar.x + caixaVoltar.width + 24, 'um não encosta no outro').toBeLessThanOrEqual(caixaCancelar.x);
  await expect(cartao.getByRole('button', { name: 'Pronto', exact: true })).toBeVisible();
});

test('TCZ-S09 pedido de comanda já paga não oferece Cancelar pedido, nem na TV; o de comanda aberta continua oferecendo', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: async (t) => {
    await t.configure({ kitchenItemsChargeAtLaunch: true, allowCloseComandaWithPendingKitchenOrders: true });
    const paga = await t.openComanda(t.owner, [t.porcaoItem(1)], { identificador: 'Mesa Paga' });
    await t.owner.expect(t.pay(t.owner, paga.id, [{ forma: 'PIX', valor: 30 }]), 200, 'fechar com o pedido ainda na cozinha');
    await t.openComanda(t.owner, [t.porcaoItem(1)], { identificador: 'Mesa Aberta' });
  } });
  const envios = escritas(page, '/operacao/cozinha/');
  const aviso = 'Comanda já paga: este pedido não pode ser cancelado.';
  await page.goto('/operacao/cozinha', { waitUntil: 'networkidle' });
  const cartao = (nome: string) => page.getByRole('article').filter({ hasText: nome, visible: true }).first();
  await expect(cartao('Mesa Paga').getByText(aviso), 'diz por que não dá para cancelar').toBeVisible();
  await expect(cartao('Mesa Paga').getByRole('button', { name: 'Cancelar pedido' }), 'não oferece o que o servidor recusa').toHaveCount(0);
  await expect(cartao('Mesa Aberta').getByRole('button', { name: 'Cancelar pedido' }), 'comanda aberta continua podendo').toBeVisible();
  await expect(cartao('Mesa Aberta').getByText(aviso)).toHaveCount(0);
  await cartao('Mesa Paga').getByRole('button', { name: 'Iniciar preparo', exact: true }).click();
  await expect.poll(() => envios.map((envio) => envio.corpo.status), 'o pedido pago continua andando').toEqual(['EM_PREPARO']);
  await page.goto('/operacao/cozinha/tv', { waitUntil: 'networkidle' });
  const naTv = page.locator('article').filter({ hasText: 'Mesa Paga', visible: true }).first();
  await expect(naTv.getByText(aviso)).toBeVisible();
  await expect(naTv.getByRole('button', { name: 'Cancelar pedido' })).toHaveCount(0);
  await expect(naTv.getByRole('button', { name: /^Cancelar / }), 'nem item a item').toHaveCount(0);
  await expect(page.locator('article').filter({ hasText: 'Mesa Aberta', visible: true }).first().getByRole('button', { name: 'Cancelar pedido' })).toBeVisible();
  expect(envios, 'olhar não grava mais nada').toHaveLength(1);
});

test('TCZ-S08 TV da cozinha: cor por etapa, recado escrito no item, janela na tela cheia e saída pelo celular', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: async (t) => {
    await t.configure({ whatsappPedidoProntoEnabled: true, whatsappPedidoProntoNaCozinha: true });
    const pedir = async (identificador: string, etapas: string[], extras = {}, cliente = {}) => {
      const comanda = await t.openComanda(t.owner, [t.porcaoItem(2, extras)], { identificador, ...cliente });
      await t.advanceKitchen(t.owner, comanda.pedidos[0].id, etapas);
    };
    await pedir('Mesa Fila', [], { paraViagem: true, observacao: 'sem cebola', opcionais: [{ opcionalId: t.catalog!.opcional.id, quantidade: 1 }] });
    await pedir('Mesa Fogo', ['EM_PREPARO']);
    await pedir('Mesa Pronta', ['EM_PREPARO', 'PRONTO'], {}, { clienteNome: 'Mesa Pronta', clienteTelefone: uniquePhone() });
    await pedir('Mesa Desistiu', ['CANCELAMENTO_PENDENTE']);
  } });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/operacao/cozinha/tv', { waitUntil: 'networkidle' });
  const cartao = (nome: string) => page.getByRole('article').filter({ hasText: nome });
  const corDaFaixa = (nome: string) => cartao(nome).locator('header').evaluate((faixa) => getComputedStyle(faixa).backgroundColor);
  const faixas = await Promise.all(['Mesa Fila', 'Mesa Fogo', 'Mesa Pronta', 'Mesa Desistiu'].map(corDaFaixa));
  expect(new Set(faixas).size, 'uma cor por etapa').toBe(4);
  const fundoDoBotao = (nome: string, botao: string) => cartao(nome).getByRole('button', { name: botao, exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor);
  const avancos = await Promise.all([fundoDoBotao('Mesa Fila', 'Iniciar'), fundoDoBotao('Mesa Fogo', 'Pronto'), fundoDoBotao('Mesa Pronta', 'Entregue')]);
  expect(avancos, 'o botão tem a cor da faixa do pedido').toEqual(faixas.slice(0, 3));
  expect(faixas, '"Voltar" não usa cor de etapa').not.toContain(await fundoDoBotao('Mesa Fogo', 'Voltar'));
  const topo = page.getByRole('banner');
  for (const etapa of [/1\s*Na fila\s*2 itens/, /1\s*Em preparo/, /1\s*Prontos\s*2 itens/]) await expect(topo).toContainText(etapa);
  await expect(topo.getByText(/novos/i), '"Novos" repetia o número da fila').toHaveCount(0);
  for (const texto of ['Para viagem', /^\+ Bacon QA/, 'Obs: sem cebola']) await expect(cartao('Mesa Fila').getByText(texto, typeof texto === 'string' ? { exact: true } : {})).toBeVisible();
  for (const botao of await page.getByRole('article').getByRole('button').all()) {
    const caixa = (await botao.boundingBox())!;
    expect(Math.min(caixa.width, caixa.height), 'fácil de tocar: 44 px ou mais').toBeGreaterThanOrEqual(44);
  }
  await expect(cartao('Mesa Pronta').getByRole('button', { name: 'Avisar' })).toBeVisible();

  // Com a TV em tela cheia, a janela precisa aparecer por cima dela.
  await page.getByRole('button', { name: 'Tela cheia', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sair da tela cheia' })).toBeVisible();
  await page.getByRole('button', { name: 'Abrir resumo da fila por status' }).click();
  const resumo = page.getByRole('dialog', { name: 'Resumo da fila' });
  await expect(resumo).toContainText('2× Porção QA');
  expect(await resumo.evaluate((janela) => {
    const { left, top, width, height } = janela.getBoundingClientRect();
    return janela.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  }), 'a janela está na frente').toBe(true);
  await resumo.getByRole('button', { name: 'Fechar' }).last().click();
  await expect(resumo).toHaveCount(0);
  await page.getByRole('button', { name: 'Sair da tela cheia' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);

  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => [...document.querySelectorAll('.qt-tv *')].filter((parte) => parte.getBoundingClientRect().right > window.innerWidth + 1).length), 'nada sai para o lado').toBe(0);
  const sair = page.getByRole('link', { name: 'Modo operacional' });
  expect((await sair.boundingBox())!.width, 'no celular é só o ícone').toBeLessThanOrEqual(48);
  await sair.click();
  await expect(page).toHaveURL(/\/operacao\/cozinha$/);
});
