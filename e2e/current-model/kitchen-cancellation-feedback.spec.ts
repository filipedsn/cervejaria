import { cartoes } from './support/cozinha';
import { entrarComo, expect, test, type Page, type Respostas } from './support/telas';

test.use({ viewport: { width: 1180, height: 820 } });

type Cenario = 'ja-confirmado' | 'falha' | 'nao-encontrado' | 'sucesso';

/** Recusas com a mensagem e o código que o servidor usa em confirmar-cancelamento. */
async function simularConfirmacao(page: Page, respostas: Respostas, cenario: Cenario) {
  let fila = [respostas.pedidoCozinha({
    id: 'pedido-cancelamento', numero: 41, status: 'EM_PREPARO', observacao: null, entregueEm: null,
    comanda: { id: 'comanda-cancelamento', tipo: 'MESA', identificador: '4', numero: 4, cliente: null },
    itens: [{ id: 'item-cancelamento', nome: 'Hambúrguer sem cebola', quantidade: 1, observacao: 'Molho à parte', opcionais: [], cancelamentoPendente: true, paraViagem: false }],
  })];
  let chamadas = 0;
  await entrarComo(page, respostas, 'DONO');
  await page.route(/\/api\/operacao\/cozinha(\?|$)/, (route) => route.fulfill({ json: fila }));
  await page.route('**/api/operacao/cozinha/*/itens/*/confirmar-cancelamento', (route) => {
    chamadas += 1;
    if (cenario === 'falha') return route.fulfill({ status: 500, json: { error: 'Falha temporária ao confirmar cancelamento' } });
    if (cenario === 'nao-encontrado') return route.fulfill({ status: 404, json: { error: 'Item não encontrado' } });
    const primeira = fila.length > 0;
    fila = [];
    if (cenario === 'ja-confirmado' || !primeira) return route.fulfill({ status: 409, json: { error: 'Este item não possui cancelamento pendente' } });
    return route.fulfill({ json: respostas.de('PATCH', '/api/operacao/cozinha/pedido/itens/item/confirmar-cancelamento') });
  });
  await page.goto('/operacao/cozinha/tv');
  const cartao = cartoes(page).filter({ hasText: 'Hambúrguer sem cebola' });
  await expect(cartao).toBeVisible();
  return { cartao, confirmar: cartao.getByRole('button', { name: 'Confirmar cancelamento' }), chamadas: () => chamadas };
}

const AVISO_OUTRA_SESSAO = 'O cancelamento já foi confirmado em outra sessão. A fila foi sincronizada.';

test('confirmação feita em outro aparelho sincroniza a fila sem erro e sem segunda chamada', async ({ page, respostas }) => {
  const { confirmar, chamadas } = await simularConfirmacao(page, respostas, 'ja-confirmado');
  await confirmar.dblclick();
  await expect(page.getByText(AVISO_OUTRA_SESSAO)).toBeVisible();
  await expect(cartoes(page)).toHaveCount(0);
  await expect(page.locator('.cozinha-tv-erro')).toHaveCount(0);
  expect(chamadas()).toBe(1);
});

for (const [cenario, mensagem] of [['falha', 'Falha temporária ao confirmar cancelamento'], ['nao-encontrado', 'Item não encontrado']] as const) {
  test(`recusa do servidor (${cenario}) avisa o motivo e o pedido continua pendente`, async ({ page, respostas }) => {
    const { cartao, confirmar } = await simularConfirmacao(page, respostas, cenario);
    const antes = (await cartao.boundingBox())!;
    await confirmar.click();
    await expect(page.getByRole('alert')).toContainText(mensagem);
    await expect(page.locator('.cozinha-tv-erro')).toHaveCount(0);
    await expect(page.getByText(AVISO_OUTRA_SESSAO)).toHaveCount(0);
    await expect(cartao).toContainText('Cancelamento solicitado');
    await expect(confirmar).toBeEnabled();
    const depois = (await cartao.boundingBox())!;
    expect({ x: depois.x, y: depois.y }, 'o cartão não muda de lugar').toEqual({ x: antes.x, y: antes.y });
  });
}

test('duplo toque confirma uma vez só', async ({ page, respostas }) => {
  const { confirmar, chamadas } = await simularConfirmacao(page, respostas, 'sucesso');
  await confirmar.dblclick();
  await expect(cartoes(page)).toHaveCount(0);
  expect(chamadas()).toBe(1);
});

test('remover item que está na fila da cozinha marca o selo na comanda e ignora o segundo toque', async ({ page, respostas }) => {
  const comanda = (cancelamentoPendenteEm: string | null) => respostas.comanda({
    id: 'comanda-detalhe', tipo: 'MESA', identificador: '4', numero: 4, status: 'ABERTA', cliente: null,
    subtotal: 25, total: 25, valorEmAberto: 25, pagamentos: [],
    pedidos: [{ id: 'pedido-detalhe', numero: 1, status: 'RECEBIDO', observacao: null, itens: [
      { id: 'item-detalhe', nome: 'Hambúrguer teste', quantidade: 1, precoUnit: 25, subtotal: 25, exigePreparo: true, cancelamentoPendenteEm, canceladoEm: null },
    ] }],
  });
  let atual = comanda(null);
  let remocoes = 0;
  await entrarComo(page, respostas, 'DONO');
  await page.route('**/api/operacao/comandas/comanda-detalhe', (route) => route.fulfill({ json: atual }));
  await page.route('**/api/operacao/comandas/comanda-detalhe/itens/item-detalhe', async (route) => {
    expect(route.request().method()).toBe('DELETE');
    remocoes += 1;
    atual = comanda(new Date().toISOString());
    // A resposta da remoção não traz as pendências do cliente; só a consulta da comanda traz.
    const { pendenciasCliente: _, ...resposta } = atual;
    await route.fulfill({ json: resposta });
  });
  await page.goto('/operacao/comandas/comanda-detalhe');
  await page.getByRole('button', { name: 'Remover Hambúrguer teste' }).dblclick();
  await expect(page.locator('small', { hasText: 'Cancelamento solicitado' })).toBeVisible();
  const item = page.locator('[data-comanda-item-id="item-detalhe"]');
  await expect(item.getByText('Cancelamento pendente', { exact: true })).toBeVisible();
  await expect(item.getByText(/^R\$\s25,00$/)).toBeVisible();
  await expect(page.locator('.alert-success')).toHaveCount(0);
  expect(remocoes).toBe(1);
});
