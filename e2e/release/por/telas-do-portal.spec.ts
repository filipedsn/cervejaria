import type { Locator, Page } from '@playwright/test';
import { expect, test, uniquePhone, type Ops } from '../support/ops';

/** O portal é usado no celular do cliente: tudo aqui é medido no menor aparelho atendido. */
const LARGURA_DO_CELULAR = 360;
const NOME_LONGO = 'Hambúrguer artesanal da casa com queijo QA';
const nadaSaiParaOLado = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function facilDeTocar(alvo: Locator, nome: string) {
  const caixa = (await alvo.boundingBox())!;
  expect(caixa.height, `${nome}: 44 px ou mais`).toBeGreaterThanOrEqual(44);
  expect(caixa.x, `${nome}: dentro da tela`).toBeGreaterThanOrEqual(0);
  expect(caixa.x + caixa.width, `${nome}: dentro da tela`).toBeLessThanOrEqual(LARGURA_DO_CELULAR);
}

async function portalNoCelular(ops: Ops, page: Page) {
  const tenant = await ops.tenant();
  const itens = await tenant.seedCatalog();
  const longo = await tenant.owner.expect(tenant.owner.post('/api/operacao/produtos', { nome: NOME_LONGO, categoriaPdvId: itens.categoriaId, tipo: 'COMIDA', precoUnit: 38, exigePreparo: true, controlaEstoque: false }), 201, 'nome longo');
  await tenant.owner.expect(tenant.owner.put(`/api/operacao/cardapios/${itens.cardapioId}`, { nome: 'Cardápio do portal', produtoIds: [itens.chope.id, itens.porcao.id, itens.lata.id, itens.agua.id, longo.id] }), 200, 'cardápio');
  await page.setViewportSize({ width: LARGURA_DO_CELULAR, height: 740 });
  return tenant;
}

test('POR-S10 portal no celular: escolher, conferir o carrinho e ver a conta, tudo ao alcance do dedo', async ({ ops, page, evidence }) => {
  const tenant = await portalNoCelular(ops, page);
  await tenant.openCash(tenant.owner, 0);
  await page.goto(`/c/${tenant.slug}/p/${tenant.pointId}`, { waitUntil: 'networkidle' });
  const botao = (nome: string | RegExp) => page.getByRole('button', { name: nome });

  const telefone = page.getByLabel('Telefone');
  const nome = page.getByLabel('Nome');
  for (const campo of [telefone, nome]) {
    expect(await campo.evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft)), 'o texto começa depois do ícone').toBeGreaterThanOrEqual(40);
  }
  await facilDeTocar(botao('Abrir comanda'), 'Abrir comanda');
  expect(await nadaSaiParaOLado(page), 'abrir: nada sai para o lado').toBe(true);
  const busca = page.waitForResponse((resposta) => resposta.url().includes('/cliente-por-telefone'));
  await telefone.fill(uniquePhone());
  await busca;
  await nome.fill('Cliente Celular Qa');
  await botao('Abrir comanda').click();
  await expect(page.getByText(/Comanda aberta · senha \d+\./)).toBeVisible();

  // O volume abre dentro da tap escolhida, não no fim da lista.
  const tap = botao('Selecionar Tap 01, Pilsen QA');
  await expect(tap, 'o menor preço aparece antes de escolher').toContainText(/a partir de\s*R\$\s12,00/);
  await expect(botao(/500 ml/)).toHaveCount(0);
  await facilDeTocar(tap, 'Tap 01');
  await tap.click();
  await expect(tap).toHaveAttribute('aria-pressed', 'true');
  await expect(tap.locator('xpath=..').getByRole('button', { name: /500 ml/ })).toBeVisible();
  await expect(botao('Adicionar ao pedido'), 'sem volume não dá para adicionar').toBeDisabled();
  await botao(/500 ml/).click();
  await botao('Aumentar quantidade').click();
  await expect(page.getByText(/R\$\s36,00/), 'duas vezes 18').toBeVisible();
  for (const alvo of ['Diminuir quantidade', 'Aumentar quantidade', 'Adicionar ao pedido']) await facilDeTocar(botao(alvo), alvo);
  expect(await nadaSaiParaOLado(page), 'chope: nada sai para o lado').toBe(true);
  await botao('Adicionar ao pedido').click();

  const categoria = botao(/^Cardápio /);
  await facilDeTocar(categoria, 'categoria');
  await categoria.click();
  await expect(categoria, 'a categoria aberta é anunciada').toHaveAttribute('aria-pressed', 'true');
  for (const produto of [NOME_LONGO, 'Porção QA', 'Lata QA', 'Água QA']) {
    await page.locator('.portal-pdv-product').filter({ hasText: produto }).click();
    const item = page.getByRole('dialog');
    await facilDeTocar(item.getByRole('button', { name: 'Adicionar item' }), 'Adicionar item');
    await facilDeTocar(item.getByRole('button', { name: 'Voltar' }), 'Voltar');
    await item.getByRole('button', { name: 'Adicionar item' }).click();
    await expect(item).toHaveCount(0);
  }

  // Carrinho com cinco itens: a lista rola, os botões ficam, e o cardápio continua visível.
  await expect(botao('Pedidos (5)')).toBeVisible();
  for (const alvo of ['Cancelar', 'Enviar pedido', `Aumentar ${NOME_LONGO}`]) {
    await botao(alvo).scrollIntoViewIfNeeded();
    await facilDeTocar(botao(alvo), alvo);
  }
  await expect(botao('Enviar pedido')).toBeInViewport({ ratio: 1 });
  const carrinho = (await page.locator('.portal-pdv-cart').boundingBox())!;
  expect(carrinho.height, 'o carrinho não toma a tela').toBeLessThanOrEqual(740 / 2);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const ultimo = (await page.locator('.portal-pdv-product').last().boundingBox())!;
  expect(ultimo.y + ultimo.height, 'o último produto não fica atrás do carrinho').toBeLessThanOrEqual(carrinho.y);
  expect(await nadaSaiParaOLado(page), 'carrinho: nada sai para o lado').toBe(true);
  await evidence.screenshot('carrinho-no-celular');

  await botao('Enviar pedido').click();
  await expect(botao('Pedidos (0)')).toBeVisible();
  await botao('Resumo da conta').click();
  await expect(page.getByText(`1x ${NOME_LONGO}`)).toBeVisible();
  const consumido = page.getByText('Consumido', { exact: true }).locator('xpath=..');
  await expect(consumido, '36 + 38 + 30 + 8 + 5').toContainText('R$ 117,00');
  await expect(page.getByText('Valor em aberto', { exact: true }).locator('xpath=..'), 'nada foi pago ainda').toContainText('R$ 117,00');
  await expect(page.getByText(/^2x Pilsen QA \d{3} ml/), 'o chope diz o volume').toBeVisible();
  await facilDeTocar(botao('Solicitar pagamento'), 'Solicitar pagamento');
  expect(await nadaSaiParaOLado(page), 'resumo: nada sai para o lado').toBe(true);
  await botao('Solicitar pagamento').click();
  await expect(botao(/Pagamento solicitado · aguarde a equipe/), 'não pede duas vezes').toBeDisabled();
  await evidence.screenshot('resumo-no-celular');
});

test('POR-S11 portal fechado ou com QR inválido: o cliente vê a casa, o motivo e o que fazer', async ({ ops, page, evidence }) => {
  const tenant = await portalNoCelular(ops, page);
  await page.goto(`/c/${tenant.slug}/p/${tenant.pointId}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'No momento não estamos aberto' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Volte mais tarde ou fale com a equipe de');
  const { cervejaria: casa } = await tenant.owner.expect(tenant.owner.get(`/api/public/cervejarias/${tenant.slug}/pontos-venda/${tenant.pointId}/info`), 200, 'empresa');
  await expect(page.getByRole('main').getByText(casa.nome, { exact: true }), 'o nome da casa aparece no topo').toBeVisible();
  await expect(page.getByLabel('Telefone')).toHaveCount(0);
  expect(await nadaSaiParaOLado(page), 'fechado: nada sai para o lado').toBe(true);
  await evidence.screenshot('fechado-no-celular');

  evidence.allowConsole(/404/);
  await page.goto(`/c/endereco-inexistente-qa/p/${tenant.pointId}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Este QR Code não é válido.' })).toBeVisible();
  await expect(page.getByText('Peça à equipe o QR atualizado.')).toBeVisible();
  expect(await nadaSaiParaOLado(page), 'QR inválido: nada sai para o lado').toBe(true);
});
