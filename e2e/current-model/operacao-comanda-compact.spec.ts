import { entrarComo, expect, test, type Respostas } from './support/telas';

const PERMISSOES = ['command.read', 'command.operate', 'command.close', 'payment.receive'];
const CAMINHO = '/api/operacao/comandas/comanda-layout';
const NOME_LONGO = 'Hambúrguer artesanal da casa com queijo maturado, cebola caramelizada e molho especial';

/** Mesa com três situações: item já contado, item na cozinha com tudo preenchido e pedido pronto. */
function comandaLonga(respostas: Respostas, aguas = 2) {
  const total = aguas * 5 + 22.5 + 51;
  return respostas.comanda({
    id: 'comanda-layout', tipo: 'MESA', identificador: '12', numero: 12, status: 'ABERTA', cliente: null,
    subtotal: total, desconto: 0, total, valorEmAberto: 0, pagamentos: [],
    pedidos: [
      { id: 'pedido-101', numero: 101, status: 'RECEBIDO', observacao: 'Separar na bancada azul; entregar junto com a bebida.', itens: [
        { id: 'agua', nome: 'Água', quantidade: aguas, precoUnit: 5, subtotal: aguas * 5, exigePreparo: false, observacao: null, paraViagem: false },
        { id: 'lanche', nome: NOME_LONGO, quantidade: 1, precoUnit: 18.5, subtotal: 22.5, exigePreparo: true, paraViagem: true, observacao: 'Sem pimenta, molho à parte.',
          opcionais: [{ id: 'opcional-1', nome: 'Bacon crocante extra', quantidade: 1, precoAdicional: 4 }] },
      ] },
      { id: 'pedido-102', numero: 102, status: 'PRONTO', observacao: null, itens: [
        { id: 'batata', nome: 'Porção grande de batata com alecrim e páprica', quantidade: 1, precoUnit: 51, subtotal: 51, exigePreparo: true, observacao: null, paraViagem: false },
      ] },
    ],
  });
}

const FECHAMENTO_LIBERADO = { kitchenItemsChargeAtLaunch: true, allowCloseComandaWithPendingKitchenOrders: true };

for (const width of [390, 768]) {
  test(`comanda cheia cabe em ${width}px e o rodapé não cobre os itens`, async ({ page, respostas }) => {
    let aguas = 2;
    const semPermissao: string[] = [];
    await entrarComo(page, respostas, PERMISSOES, { contexto: FECHAMENTO_LIBERADO });
    await page.route(`**${CAMINHO}`, (route) => route.fulfill({ json: comandaLonga(respostas, aguas) }));
    await page.route(`**${CAMINHO}/itens/agua`, (route) => {
      expect(route.request().method()).toBe('PATCH');
      aguas = (route.request().postDataJSON() as { quantidade: number }).quantidade;
      const { pendenciasCliente: _, ...resposta } = comandaLonga(respostas, aguas);
      return route.fulfill({ json: resposta });
    });
    // Só o dono lê a configuração: para o atendente o servidor recusa, e a tela não deve nem pedir.
    await page.route('**/api/cervejaria/configuracao-operacional', (route) => { semPermissao.push(route.request().method()); return route.fulfill({ status: 403, json: { error: 'Acesso restrito ao dono' } }); });
    // Sem inventory.read o servidor recusa o estoque, e a tela também não deve pedir.
    await page.route('**/api/operacao/estoque?*', (route) => { semPermissao.push(route.request().method()); return route.fulfill({ status: 403, json: { error: 'Você não tem permissão para esta ação' } }); });
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/operacao/comandas/comanda-layout');

    for (const texto of ['Senha 101', 'Senha 102', 'Opcionais: Bacon crocante extra', 'Obs: Sem pimenta, molho à parte.']) await expect(page.getByText(texto)).toBeVisible();
    await expect(page.getByText(NOME_LONGO)).toBeVisible();
    const lanche = page.locator('[data-comanda-item-id="lanche"]');
    await expect(lanche.getByText('Na fila')).toBeVisible();
    await expect(lanche.getByText(/R\$\s22,50/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Voltar às comandas' })).toBeVisible();
    await page.getByRole('button', { name: 'Adicionar um Água' }).click();
    await expect(page.getByRole('button', { name: /Fechar Comanda.*R\$\s88,50/ })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'sem rolagem lateral').toBeLessThanOrEqual(0);
    const ultimo = page.getByText('Porção grande de batata com alecrim e páprica');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const fechar = page.getByRole('button', { name: /Fechar Comanda/ });
    const rodape = page.locator('.mobile-action-bar');
    const [caixaItem, caixaFechar, caixaRodape] = await Promise.all([ultimo.boundingBox(), fechar.boundingBox(), rodape.boundingBox()]);
    expect(caixaItem!.y + caixaItem!.height, 'o rodapé não cobre o último item').toBeLessThanOrEqual(caixaRodape!.y + 1);
    expect(caixaFechar!.x + caixaFechar!.width, 'fechar cabe na largura').toBeLessThanOrEqual(width);
    await expect(fechar.evaluate((botao) => botao.scrollWidth - botao.clientWidth), 'texto do botão não é cortado').resolves.toBeLessThanOrEqual(0);
    expect(await page.getByRole('button', { name: 'Voltar às comandas' }).count()).toBe(1);
    expect(semPermissao).toEqual([]);
  });
}

test('sem a configuração da operação a comanda não pode ser fechada', async ({ page, respostas }) => {
  await entrarComo(page, respostas, PERMISSOES);
  await page.route('**/api/operacao/contexto', (route) => route.fulfill({ status: 503, json: { error: 'Serviço indisponível' } }));
  await page.route(`**${CAMINHO}`, (route) => route.fulfill({ json: comandaLonga(respostas) }));
  await page.goto('/operacao/comandas/comanda-layout');
  await expect(page.getByTestId('contexto-indisponivel')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Fechar Comanda/ })).toHaveCount(0);
});
