import { cartoes, contagem, senhas, senhasNaOrdemDeLeitura, simularCozinha } from './support/cozinha';
import { expect, test } from './support/telas';

test.use({ viewport: { width: 1024, height: 720 } });

test('um cartão alto e cinco curtos não se sobrepõem nem saem da grade', async ({ page, respostas, tempoReal }) => {
  void tempoReal;
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await simularCozinha(page, respostas, 6, [3, 1, 1, 1, 1, 1]);
    await page.goto('/operacao/cozinha/tv');
    await contagem(page, 6);
    const { largura, topo, caixas } = await page.locator('.cozinha-tv-grid').evaluate((grade) => {
      const base = grade.getBoundingClientRect();
      return {
        largura: grade.clientWidth,
        topo: base.top,
        caixas: [...grade.querySelectorAll('article')].map((cartao) => {
          const caixa = cartao.getBoundingClientRect();
          return { left: caixa.left - base.left, right: caixa.right - base.left, top: caixa.top, bottom: caixa.bottom };
        }),
      };
    });
    expect(caixas).toHaveLength(6);
    expect(await senhasNaOrdemDeLeitura(page)).toEqual(senhas(6));
    expect(Math.min(...caixas.map((caixa) => caixa.top))).toBeGreaterThanOrEqual(Math.floor(topo));
    expect(Math.max(...caixas.map((caixa) => caixa.right))).toBeLessThanOrEqual(largura + 1);
    for (const [indice, a] of caixas.entries()) {
      for (const b of caixas.slice(indice + 1)) {
        const cruza = a.top < b.bottom - 1 && b.top < a.bottom - 1 && a.left < b.right - 1 && b.left < a.right - 1;
        expect(cruza, `cartões sobrepostos em ${width}px`).toBe(false);
      }
    }
  }
});

test('o cartão mostra itens, observações e complementos sem cortar', async ({ page, respostas, tempoReal }) => {
  void tempoReal;
  await simularCozinha(page, respostas, 12);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 12);
  const primeiro = page.locator('[data-kitchen-order-id="pedido-001"]');
  for (const texto of ['Produto do pedido 1, item 1', 'Produto do pedido 1, item 2', 'Produto do pedido 1, item 3', 'Observação do item 1: sem pimenta, molho à parte.', 'Complemento 1', 'Observação do pedido: entregar na bancada azul.']) {
    await expect(primeiro.getByText(texto)).toBeVisible();
  }
  await expect(primeiro.getByTitle('Para viagem')).toHaveCount(1);
  expect(await primeiro.evaluate((cartao) => cartao.scrollHeight - cartao.clientHeight), 'nada escondido dentro do cartão').toBeLessThanOrEqual(1);
});

test('pedido com 30 itens fica em um cartão só e o botão continua no pedido', async ({ page, respostas, tempoReal }) => {
  void tempoReal;
  const cozinha = await simularCozinha(page, respostas, 1, [30]);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 1);
  await expect(cartoes(page)).toHaveCount(1);
  await expect(cartoes(page).locator('[data-kitchen-item-id]')).toHaveCount(30);
  const grade = await page.locator('.cozinha-tv-grid').evaluate((node) => ({ total: node.scrollHeight, visivel: node.clientHeight }));
  expect(grade.total).toBeGreaterThan(grade.visivel);
  // Quem trabalha na cozinha rola e depois toca: a tela registra a rolagem antes do toque.
  const iniciar = cartoes(page).getByRole('button', { name: 'Iniciar' });
  await iniciar.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise<void>((pronto) => requestAnimationFrame(() => requestAnimationFrame(() => pronto()))));
  const rolagem = await page.locator('.cozinha-tv-grid').evaluate((node) => node.scrollTop);
  expect(rolagem).toBeGreaterThan(0);
  await iniciar.click();
  await expect.poll(() => cozinha.fila()[0]?.status).toBe('EM_PREPARO');
});

test('aviso de pedido novo e reconexão atualizam a fila sem mexer na rolagem nem duplicar', async ({ page, respostas, tempoReal }) => {
  const cozinha = await simularCozinha(page, respostas, 12);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 12);
  const grade = page.locator('.cozinha-tv-grid');
  await grade.evaluate((node) => { node.scrollTop = 200; });
  await expect.poll(() => tempoReal.entradas, { message: 'a tela entra na sala da empresa' }).toBeGreaterThan(0);

  cozinha.acrescentar();
  tempoReal.avisar('operacao:pedido-novo');
  await contagem(page, 13);
  expect(await grade.evaluate((node) => node.scrollTop)).toBe(200);

  const entradas = tempoReal.entradas;
  // Pedido que chega com a conexão caída: só aparece porque a tela consulta de novo ao voltar.
  cozinha.acrescentar();
  await tempoReal.derrubar();
  await expect.poll(() => tempoReal.entradas, { timeout: 15_000 }).toBeGreaterThan(entradas);
  await contagem(page, 14);
  expect(await senhasNaOrdemDeLeitura(page)).toEqual(senhas(14));
  expect(cozinha.mudancas, 'atualizar a fila não muda nenhum pedido').toEqual([]);
});

test('a fila volta a atualizar quando a aba reaparece no meio de um toque', async ({ page, respostas, tempoReal }) => {
  const cozinha = await simularCozinha(page, respostas, 2);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 2);
  await expect.poll(() => tempoReal.entradas).toBeGreaterThan(0);
  const aba = (escondida: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, escondida);
  await page.locator('.cozinha-tv-pager').dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch' });
  cozinha.acrescentar();
  tempoReal.avisar('operacao:pedido-novo');
  await aba(true);
  await page.waitForTimeout(250);
  await aba(false);
  await contagem(page, 3);
  expect(await senhasNaOrdemDeLeitura(page)).toEqual(senhas(3));
});

test('duplo toque envia um comando só, preso ao pedido tocado', async ({ page, respostas, tempoReal }) => {
  const cozinha = await simularCozinha(page, respostas, 4);
  await page.goto('/operacao/cozinha/tv');
  await contagem(page, 4);
  await expect.poll(() => tempoReal.entradas).toBeGreaterThan(0);
  const soltar = cozinha.segurarMudanca();
  const alvo = page.locator('[data-kitchen-order-id="pedido-001"]');
  const iniciar = alvo.getByRole('button', { name: 'Iniciar' });
  await iniciar.dispatchEvent('click');
  await iniciar.dispatchEvent('click');
  await expect.poll(() => cozinha.mudancas.length).toBe(1);
  await expect(iniciar).toBeDisabled();
  cozinha.acrescentar();
  tempoReal.avisar('operacao:pedido-novo');
  await page.waitForTimeout(500);
  expect(cozinha.mudancas).toEqual([{ id: 'pedido-001', status: 'EM_PREPARO', expectedStatus: 'RECEBIDO' }]);
  soltar();
  await expect(alvo.locator('.cozinha-tv-card-badge')).toHaveText('Preparando');
  await contagem(page, 5);
  expect(cozinha.mudancas).toHaveLength(1);
});
