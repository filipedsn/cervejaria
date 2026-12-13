import { cartoes, contagem, EMPRESA, senhas, senhasNaOrdemDeLeitura, simularCozinha, USUARIO } from './support/cozinha';
import { expect, test } from './support/telas';

test.use({ viewport: { width: 1180, height: 820 } });

for (const tela of [
  { nome: 'tablet deitado', width: 1180, height: 820, colunas: true },
  { nome: 'tablet em pé', width: 820, height: 1180, colunas: false },
  { nome: 'TV', width: 1920, height: 1080, colunas: false },
]) {
  test(`a fila completa cabe na rolagem da grade: ${tela.nome}`, async ({ page, respostas, tempoReal }) => {
    void tempoReal;
    await page.setViewportSize({ width: tela.width, height: tela.height });
    await simularCozinha(page, respostas, 72);
    await page.goto('/operacao/cozinha/tv');
    await contagem(page, 72);
    await expect(cartoes(page)).toHaveCount(72);
    expect(await page.locator('.cozinha-tv-grid-column').count() > 0, 'colunas independentes só no tablet deitado').toBe(tela.colunas);
    expect(await senhasNaOrdemDeLeitura(page)).toEqual(senhas(72));
    const grade = await page.locator('.cozinha-tv-grid').evaluate((node) => ({ alturaTotal: node.scrollHeight, alturaVisivel: node.clientHeight, rolagem: getComputedStyle(node).overflowY }));
    expect(grade.rolagem).toMatch(/auto|scroll/);
    expect(grade.alturaTotal).toBeGreaterThan(grade.alturaVisivel);
    const pagina = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, innerWidth, innerHeight }));
    expect(pagina.width).toBeLessThanOrEqual(pagina.innerWidth);
    expect(pagina.height).toBeLessThanOrEqual(pagina.innerHeight);
    // O último pedido é alcançável rolando a grade.
    await page.locator('[data-kitchen-order-id="pedido-072"]').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-kitchen-order-id="pedido-072"]')).toBeInViewport();
  });
}

test('a fila não troca de página sozinha, mesmo com intervalo antigo salvo no aparelho', async ({ page, respostas, tempoReal }) => {
  void tempoReal;
  await simularCozinha(page, respostas, 36);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 36);
  const chave = await page.evaluate(([empresa, usuario]) => `qt:cozinha:visual:${empresa}:${usuario}:${localStorage.getItem('qt:cozinha:device-id')}`, [EMPRESA, USUARIO]);
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ profile: 'automatico', intervalMs: 5_000 })), chave);
  await page.reload();
  await contagem(page, 36);
  expect(JSON.parse(await page.evaluate((key) => localStorage.getItem(key) ?? '{}', chave)), 'o intervalo antigo é descartado').toEqual({ profile: 'automatico', maxColunasPorLinha: 6 });
  const grade = page.locator('.cozinha-tv-grid');
  await grade.evaluate((node) => { node.scrollTop = 240; });
  expect(await grade.evaluate((node) => node.scrollTop)).toBe(240);
  await page.waitForTimeout(5_500);
  expect(await grade.evaluate((node) => node.scrollTop)).toBe(240);
  await expect(page.getByRole('button', { name: 'Próxima' })).toHaveCount(0);
});

test('ao entregar um pedido, a contagem cai e o cartão some da fila', async ({ page, respostas, tempoReal }) => {
  void tempoReal;
  const cozinha = await simularCozinha(page, respostas, 12);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 12);
  const primeiro = page.locator('[data-kitchen-order-id="pedido-001"]');
  for (const acao of ['Iniciar', 'Pronto', 'Entregue']) await primeiro.getByRole('button', { name: acao }).click();
  await contagem(page, 11);
  await expect(primeiro).toHaveCount(0);
  expect(await senhasNaOrdemDeLeitura(page)).toEqual(senhas(11, 2));
  expect(cozinha.mudancas).toEqual([
    { id: 'pedido-001', status: 'EM_PREPARO', expectedStatus: 'RECEBIDO' },
    { id: 'pedido-001', status: 'PRONTO', expectedStatus: 'EM_PREPARO' },
    { id: 'pedido-001', status: 'ENTREGUE', expectedStatus: 'PRONTO' },
  ]);
});

test('pedido que chega durante uma ação entra no fim e não desloca a fila', async ({ page, respostas, tempoReal }) => {
  void tempoReal;
  const cozinha = await simularCozinha(page, respostas, 12);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 12);
  cozinha.acrescentarNaProximaAcao();
  await page.locator('[data-kitchen-order-id="pedido-001"]').getByRole('button', { name: 'Iniciar' }).click();
  await contagem(page, 13);
  expect(await senhasNaOrdemDeLeitura(page)).toEqual(senhas(13));
  expect(await page.locator('.cozinha-tv-grid').evaluate((node) => node.scrollTop)).toBe(0);
});

test('o painel salva o perfil visual por empresa, usuário e aparelho', async ({ page, respostas, tempoReal }) => {
  void tempoReal;
  await simularCozinha(page, respostas, 1);
  await page.goto('/operacao/configuracoes/pdv');
  const painel = page.locator('section[aria-labelledby="cozinha-visual-title"]');
  await page.locator('details').filter({ has: painel }).locator('summary').click();
  await painel.getByLabel('Perfil padrão neste dispositivo').selectOption('ampliada');
  const gravado = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([chave]) => chave.startsWith('qt:cozinha:visual:')).map(([chave, valor]) => [chave.split(':').slice(0, 5).join(':'), JSON.parse(valor)])));
  expect(gravado).toEqual({ [`qt:cozinha:visual:${EMPRESA}:${USUARIO}`]: { profile: 'ampliada', maxColunasPorLinha: 6 } });
});
