import { entrarComo, expect, test, type Page, type Respostas } from './support/telas';

const pedido = (respostas: Respostas, estacao: 'cozinha' | 'bar', id: string, numero: number, nome: string) => respostas.pedidoCozinha({
  id, numero, status: 'RECEBIDO', entregueEm: null, observacao: null,
  comanda: { id: `comanda-${id}`, tipo: 'MESA', identificador: '4', numero: 4, cliente: null },
  itens: [{ id: `item-${id}`, nome, quantidade: 2, observacao: null, opcionais: [], cancelamentoPendente: false, paraViagem: false }],
}, estacao);

async function simularEstacoes(page: Page, respostas: Respostas, pessoa: 'DONO' | string[] = 'DONO') {
  const filas = {
    cozinha: [pedido(respostas, 'cozinha', 'k1', 41, 'Batata frita')],
    bar: [pedido(respostas, 'bar', 'b1', 42, 'Caipirinha')],
  };
  const mudancas: string[] = [];
  await entrarComo(page, respostas, pessoa);
  for (const estacao of ['cozinha', 'bar'] as const) {
    await page.route(new RegExp(`/api/operacao/${estacao}(\\?|$)`), (route) => route.fulfill({ json: filas[estacao] }));
    await page.route(new RegExp(`/api/operacao/${estacao}/[^/]+/status$`), (route) => {
      const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
      const { status } = route.request().postDataJSON() as { status: string };
      mudancas.push(`${estacao}/${id}/${status}`);
      filas[estacao] = filas[estacao].map((atual) => (atual.id === id ? { ...atual, status } : atual));
      return route.fulfill({ json: respostas.de('PATCH', `/api/operacao/${estacao}/pedido/status`, { id, status }) });
    });
  }
  return { mudancas };
}

const tituloDaTv = (page: Page) => page.locator('.cozinha-tv-eyebrow');

test('TV do bar mostra só a fila do bar e avança o pedido pela rota do bar', async ({ page, respostas }) => {
  const { mudancas } = await simularEstacoes(page, respostas);
  await page.goto('/operacao/bar/tv');
  await expect(tituloDaTv(page)).toHaveText('Bar');
  await expect(page.getByText('Caipirinha')).toBeVisible();
  await expect(page.getByText('Batata frita')).toHaveCount(0);
  await page.getByRole('button', { name: 'Iniciar' }).click();
  await expect.poll(() => mudancas).toEqual(['bar/b1/EM_PREPARO']);
});

test('TV da cozinha continua só com a cozinha quando o bar está ligado', async ({ page, respostas }) => {
  await simularEstacoes(page, respostas);
  await page.goto('/operacao/cozinha/tv');
  await expect(tituloDaTv(page)).toHaveText('Cozinha');
  await expect(page.getByText('Batata frita')).toBeVisible();
  await expect(page.getByText('Caipirinha')).toHaveCount(0);
});

test('tela do bar está no menu e leva à TV do bar', async ({ page, respostas }) => {
  await simularEstacoes(page, respostas);
  await page.goto('/operacao/bar');
  await expect(page.getByText('Caipirinha')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Bar' })).toBeVisible();
  await expect(page.locator('a[href="/operacao/bar/tv"]')).toBeVisible();
});

test('quem só trabalha na cozinha não entra na tela do bar', async ({ page, respostas }) => {
  await simularEstacoes(page, respostas, ['kitchen.read', 'kitchen.operate']);
  await page.goto('/operacao/bar');
  await expect(page).toHaveURL(/\/operacao\/cozinha$/);
  await expect(page.getByText('Batata frita')).toBeVisible();
  await expect(page.getByText('Caipirinha')).toHaveCount(0);
});

test('simulação da TV do bar é identificada como simulação', async ({ page, respostas }) => {
  await simularEstacoes(page, respostas);
  await page.goto('/operacao/bar/tv?demo=1&maxColunas=4&pedidos=3');
  await expect(tituloDaTv(page)).toHaveText('Bar · Simulação');
});

test('cadastro do produto aceita uma estação só: Balcão, Cozinha ou Bar', async ({ page, respostas }) => {
  await simularEstacoes(page, respostas);
  // Categoria sem chope: numa categoria com chope a tela cadastra chope, que não tem estação de preparo.
  const reais = respostas.de('GET', '/api/operacao/produtos/categorias');
  const categoria = { ...reais.categoriasPdv[0], id: 'categoria-drinks', nome: 'Drinks da casa' };
  await page.route('**/api/operacao/produtos/categorias', (route) => route.fulfill({ json: { ...reais, categorias: [...reais.categorias, categoria.nome], categoriasPdv: [...reais.categoriasPdv, categoria] } }));
  const gravacoes: unknown[] = [];
  await page.route('**/api/operacao/produtos', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    gravacoes.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: respostas.de('POST', '/api/operacao/produtos') });
  });
  await page.goto('/operacao/catalogo');
  await page.getByRole('button', { name: '+ Produto' }).click();
  await page.getByRole('dialog').getByRole('button', { name: categoria.nome, exact: true }).click();
  await page.getByLabel('Nome').fill('Gin tônica');
  await page.getByLabel('Preço').fill('3000');

  const balcao = page.getByTestId('destino-preparo-balcao');
  const cozinha = page.getByTestId('destino-preparo-cozinha');
  const bar = page.getByTestId('destino-preparo-bar');
  await expect(balcao).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Preparar em pedido separado')).toHaveCount(0);
  await cozinha.click();
  await expect(cozinha).toHaveAttribute('aria-checked', 'true');
  await bar.click();
  await expect(bar).toHaveAttribute('aria-checked', 'true');
  await expect(cozinha).toHaveAttribute('aria-checked', 'false');
  await expect(balcao).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Gera pedido de preparo na fila do Bar')).toBeVisible();
  await expect(page.getByText('Preparar em pedido separado')).toBeVisible();

  await page.getByRole('button', { name: /Salvar/ }).click();
  await expect.poll(() => gravacoes.length).toBe(1);
  expect(gravacoes[0]).toMatchObject({ nome: 'Gin tônica', precoUnit: 30, categoriaPdvId: categoria.id, exigePreparo: true, estacaoPreparo: 'BAR' });
});
