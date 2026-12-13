import { test, expect, type Page } from '@playwright/test';

const PORTAL = '/c/synthetic/p/ponto-1';

async function mock(page: Page) {
  await page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p.endsWith('/pontos-venda/ponto-1/info')) return route.fulfill({ json: {
      cervejaria: { nome: 'Cervejaria Sintética' }, pontoVenda: { nome: 'Caixa' }, disponivel: true,
    } });
    if (p.endsWith('/ponto-1/comanda')) return route.fulfill({ json: {
      id: 'comanda-1', numero: 17, cliente: { nome: 'Cliente Sintético', telefone: '11999999999' },
      subtotal: 0, total: 0, desconto: 0, valorEmAberto: 0, pedidos: [],
    } });
    if (p.endsWith('/cardapio/categorias')) return route.fulfill({ json: { ordemCategorias: [] } });
    if (p.endsWith('/cardapio')) return route.fulfill({ json: { produtos: [] } });
    return route.fulfill({ status: 401, json: { error: 'Não autenticado' } });
  });
  await page.routeWebSocket('**/socket.io/**', (socket) => socket.close());
}

/** O que o próprio Chrome usaria se o cliente instalasse esta página agora. */
async function appInstalavel(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { manifest, errors } = await cdp.send('Page.getAppManifest') as unknown as {
    manifest: { startUrl: string; id: string; scope: string; name: string };
    errors: unknown[];
  };
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  await cdp.detach();
  return {
    abre: new URL(manifest.startUrl).pathname,
    id: new URL(manifest.id).pathname,
    escopo: new URL(manifest.scope).pathname,
    nome: manifest.name,
    erros: [...errors, ...installabilityErrors],
  };
}

test.beforeEach(({ page }) => mock(page));

test('app instalado pelo portal abre o portal do mesmo ponto de venda, na comanda do cliente', async ({ page }) => {
  await page.goto(PORTAL);
  await expect(page.getByText('Escolha seus itens')).toBeVisible();

  const app = await appInstalavel(page);
  expect(app).toEqual({ abre: PORTAL, id: PORTAL, escopo: '/c/synthetic/p/', nome: 'Minha comanda', erros: [] });

  await page.goto(app.abre);
  await expect(page.getByText('Escolha seus itens')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${PORTAL}$`));
});

test('no iPhone, o nome sugerido para o ícone é o do bar', async ({ page }) => {
  await page.goto(PORTAL);
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Cervejaria Sintética');
});

test('instalação da equipe continua abrindo a área da equipe', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  expect(await appInstalavel(page)).toEqual({ abre: '/', id: '/', escopo: '/', nome: 'Quiver Tap', erros: [] });
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Quiver Tap');
});

test('sair do portal sem recarregar devolve o app da equipe', async ({ page }) => {
  await page.goto(PORTAL);
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Cervejaria Sintética');
  await page.evaluate(() => {
    history.pushState({}, '', '/login');
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  });
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  expect((await appInstalavel(page)).abre).toBe('/');
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Quiver Tap');
});
