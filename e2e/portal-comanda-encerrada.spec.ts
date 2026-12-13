import { test, expect, type Page, type Route } from '@playwright/test';

// A tela consulta a comanda a cada 5 s. Esta janela cobre três ciclos.
const TRES_CICLOS_MS = 16_000;
const URL_PORTAL = '/c/synthetic/p/synthetic';

type Resposta = 'aberta' | 'encerrada' | 'sem-sessao' | 'erro-500' | 'sem-rede';

const comanda = (id: string, numero: number, total = 0) => ({
  id, numero, cliente: { nome: 'Cliente Sintético', telefone: '11999999999' },
  subtotal: total, total, desconto: 0, valorEmAberto: total, pedidos: [],
});

async function mock(page: Page, inicial: Resposta) {
  const state = {
    resposta: inicial,
    comanda: comanda('comanda-1', 17),
    proximaComanda: comanda('comanda-2', 18),
    consultas: 0,
    cardapios: 0,
    pedidos: 0,
    erros: [] as string[],
    inesperadas: [] as string[],
  };
  const responder = (route: Route, corpo: () => unknown) => {
    if (state.resposta === 'aberta') return route.fulfill({ json: corpo() });
    if (state.resposta === 'sem-rede') return route.abort('connectionfailed');
    if (state.resposta === 'erro-500') return route.fulfill({ status: 500, json: { error: 'Erro interno' } });
    return route.fulfill({ status: 401, json: { error: state.resposta === 'encerrada'
      ? 'Comanda encerrada. Identifique-se novamente.'
      : 'Sessão expirada. Identifique-se novamente.' } });
  };
  await page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p.endsWith('/info')) return route.fulfill({ json: {
      cervejaria: { nome: 'Cervejaria Sintética' }, pontoVenda: { nome: 'Caixa' }, disponivel: true,
    } });
    if (p.endsWith('/cliente-por-telefone')) return route.fulfill({ json: { encontrado: true } });
    if (p.endsWith('/comandas')) {
      state.comanda = state.proximaComanda;
      state.resposta = 'aberta';
      return route.fulfill({ status: 201, json: { comanda: state.comanda, reused: false, pontoVenda: { nome: 'Caixa' } } });
    }
    if (p.endsWith('/comanda/pedidos')) { state.pedidos++; return responder(route, () => state.comanda); }
    if (p.endsWith('/comanda')) { state.consultas++; return responder(route, () => state.comanda); }
    if (p.endsWith('/cardapio/categorias')) return responder(route, () => ({ ordemCategorias: ['Outros'] }));
    if (p.endsWith('/cardapio')) {
      state.cardapios++;
      return responder(route, () => ({
        produtos: [{ id: 'produto-1', nome: 'Pastel', tipo: 'COMIDA', categoria: 'Outros', precoEfetivo: 12 }],
        ordemCategorias: ['Outros'],
      }));
    }
    if (p.startsWith('/api/audit/') || p.startsWith('/api/auth/')) return route.fulfill({ status: 204, body: '' });
    state.inesperadas.push(`${route.request().method()} ${p}`);
    return route.abort();
  });
  await page.routeWebSocket('**/socket.io/**', (socket) => socket.close());
  page.on('pageerror', (error) => state.erros.push(error.message));
  return state;
}

const aviso = (page: Page) => page.getByRole('heading', { name: 'Sua comanda foi encerrada', exact: true });
const campoTelefone = (page: Page) => page.locator('#portal-pdv-telefone');
const abas = (page: Page) => page.getByRole('button', { name: 'Resumo da conta', exact: true });
const botaoPastel = (page: Page) => page.locator('.portal-pdv-product', { hasText: 'Pastel' });
const botaoAdicionar = (page: Page) => page.getByRole('button', { name: /Adicionar item/ });

async function colocarPastelNoCarrinho(page: Page) {
  await botaoPastel(page).click();
  await botaoAdicionar(page).click();
  await expect(page.getByRole('button', { name: 'Enviar pedido', exact: true })).toBeVisible();
}

test('operador fecha a comanda: para de consultar, avisa e não deixa pedir nela', async ({ page }, testInfo) => {
  const state = await mock(page, 'aberta');
  await page.goto(URL_PORTAL);
  await colocarPastelNoCarrinho(page);
  // O cliente está no meio da escolha de outro item quando a comanda fecha.
  await botaoPastel(page).click();
  await expect(botaoAdicionar(page)).toBeVisible();

  const antes = state.consultas;
  state.resposta = 'encerrada';
  await page.waitForTimeout(TRES_CICLOS_MS);

  expect(state.consultas - antes, 'uma recusa basta para parar').toBe(1);
  await expect(aviso(page)).toBeVisible();
  await expect(page.getByText('Os itens que você ainda não tinha enviado não foram pedidos.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar pedido', exact: true })).toHaveCount(0);
  await expect(botaoAdicionar(page)).toHaveCount(0);
  await expect(abas(page)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('aviso.png') });

  // Identificar-se de novo leva ao formulário e não ressuscita a comanda encerrada.
  await page.getByRole('button', { name: 'Identificar-se novamente', exact: true }).click();
  await expect(campoTelefone(page)).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(campoTelefone(page)).toBeVisible();

  await page.locator('button.portal-login-submit').click();
  await expect(page.getByText('Comanda aberta · senha 18.')).toBeVisible();
  // O carrinho e o erro da comanda antiga não passam para a nova.
  await expect(page.getByRole('button', { name: 'Pedidos (0)', exact: true })).toBeVisible();
  const depois = state.consultas;
  await expect.poll(() => state.consultas, { timeout: 12_000 }).toBeGreaterThan(depois + 1);
  expect(state.pedidos).toBe(0);
  expect(state.erros).toEqual([]); expect(state.inesperadas).toEqual([]);
});

test('voltar para a aba depois do fechamento não consulta a comanda nem o cardápio de novo', async ({ page }) => {
  const state = await mock(page, 'aberta');
  await page.goto(URL_PORTAL);
  await expect(abas(page)).toBeVisible();
  state.resposta = 'encerrada';
  await expect(aviso(page)).toBeVisible({ timeout: 12_000 });
  const consultas = state.consultas, cardapios = state.cardapios;
  await page.waitForTimeout(6_000); // passa do staleTime de 5 s
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(5_000);
  expect(state.consultas).toBe(consultas);
  expect(state.cardapios).toBe(cardapios);
});

test('pedido recusado porque a comanda fechou mostra o aviso na hora', async ({ page }) => {
  const state = await mock(page, 'aberta');
  await page.goto(URL_PORTAL);
  await colocarPastelNoCarrinho(page);
  state.resposta = 'encerrada';
  await page.getByRole('button', { name: 'Enviar pedido', exact: true }).click();
  await expect(aviso(page)).toBeVisible({ timeout: 2_500 });
  await page.getByRole('button', { name: 'Identificar-se novamente', exact: true }).click();
  await page.locator('button.portal-login-submit').click();
  await colocarPastelNoCarrinho(page);
  await expect(page.getByText('Comanda encerrada. Identifique-se novamente.')).toHaveCount(0);
});

test('comanda reaberta pelo operador volta a funcionar com o mesmo id', async ({ page }) => {
  const state = await mock(page, 'aberta');
  state.proximaComanda = comanda('comanda-1', 17, 24);
  await page.goto(URL_PORTAL);
  await expect(abas(page)).toBeVisible();
  state.resposta = 'encerrada';
  await expect(aviso(page)).toBeVisible({ timeout: 12_000 });
  await page.getByRole('button', { name: 'Identificar-se novamente', exact: true }).click();
  await page.locator('button.portal-login-submit').click();
  await expect(abas(page)).toBeVisible();
  await expect(aviso(page)).toHaveCount(0);
  const depois = state.consultas;
  await expect.poll(() => state.consultas, { timeout: 12_000 }).toBeGreaterThan(depois + 1);
});

for (const falha of ['sem-rede', 'erro-500'] as const) {
  test(`${falha}: continua tentando e se recupera sem dizer que a comanda foi encerrada`, async ({ page }) => {
    const state = await mock(page, 'aberta');
    await page.goto(URL_PORTAL);
    await expect(abas(page)).toBeVisible();
    const antes = state.consultas;
    state.resposta = falha;
    await page.waitForTimeout(TRES_CICLOS_MS);
    expect(state.consultas - antes).toBeGreaterThan(3); // mais que uma rodada de 3 tentativas
    await expect(aviso(page)).toHaveCount(0);
    await expect(abas(page)).toBeVisible();
    state.comanda = comanda('comanda-1', 17, 36);
    state.resposta = 'aberta';
    await expect(page.locator('.portal-pdv-account').getByText('R$ 36,00')).toBeVisible({ timeout: 15_000 });
  });
}

test('abrir o portal sem cookie segue indo direto para a identificação, sem aviso', async ({ page }) => {
  const state = await mock(page, 'sem-sessao');
  await page.goto(URL_PORTAL);
  await expect(campoTelefone(page)).toBeVisible();
  await page.waitForTimeout(7_000);
  expect(state.consultas).toBe(1);
  await expect(aviso(page)).toHaveCount(0);
});

test('sessão que expira no meio do uso pede identificação sem dizer que a comanda foi encerrada', async ({ page }) => {
  const state = await mock(page, 'aberta');
  await page.goto(URL_PORTAL);
  await expect(abas(page)).toBeVisible();
  state.resposta = 'sem-sessao';
  await expect(page.getByRole('heading', { name: 'Sua sessão expirou', exact: true })).toBeVisible({ timeout: 12_000 });
  await expect(aviso(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Identificar-se novamente', exact: true }).click();
  await expect(campoTelefone(page)).toBeVisible();
});
