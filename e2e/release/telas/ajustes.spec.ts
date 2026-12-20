import type { Page } from '@playwright/test';
import { expect, test } from '../support/ops';
import { donoNaOperacao, escritas, janela } from './apoio';

const CONFIG = '/api/cervejaria/configuracao-operacional';
const grupo = (page: Page, titulo: string) => page.locator('details').filter({ has: page.locator('summary', { hasText: titulo }) });
async function abrirGrupo(page: Page, titulo: string) {
  const alvo = grupo(page, titulo);
  if (!(await alvo.evaluate((el) => (el as HTMLDetailsElement).open))) await alvo.locator('summary').first().click();
  return alvo;
}

test('TAJ-S01 rascunho dos ajustes resiste a fechar o grupo, e o erro ao salvar aparece', async ({ ops, page, evidence }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  evidence.allowConsole(/Failed to load resource/);
  await page.goto('/operacao/configuracoes/pdv', { waitUntil: 'networkidle' });
  const pagamentos = await abrirGrupo(page, 'Pagamentos e notificações');
  const chave = pagamentos.getByLabel('Chave PIX da empresa');
  await chave.fill('pix@qa.test');
  await pagamentos.locator('summary').first().click();
  await expect(chave).toBeHidden();
  await abrirGrupo(page, 'Pagamentos e notificações');
  await expect(chave).toHaveValue('pix@qa.test');
  await page.route('**/api/cervejaria/chave-pix', (rota) => rota.abort('failed'));
  await pagamentos.getByRole('button', { name: 'Salvar chave PIX' }).click();
  await expect(pagamentos.getByRole('alert').first()).toBeVisible();
  await expect(chave, 'o que foi digitado continua').toHaveValue('pix@qa.test');
  await page.unroute('**/api/cervejaria/chave-pix');
  await pagamentos.getByRole('button', { name: 'Salvar chave PIX' }).click();
  await expect.poll(async () => (await tenant.owner.expect(tenant.owner.get('/api/auth/me'), 200, 'eu')).cervejaria?.chavePix).toBe('pix@qa.test');
});

test('TAJ-S02 cada recurso grava só a própria chave, e desligar Taps esconde as torneiras', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  const envios = escritas(page, CONFIG);
  const consultasTaps: string[] = [];
  await page.goto('/operacao/configuracoes/pdv', { waitUntil: 'networkidle' });
  await expect(grupo(page, 'Torneiras')).toHaveCount(1);
  const recursos = await abrirGrupo(page, 'Recursos do PDV');
  const interruptores = recursos.getByRole('button', { name: /^Desativar/ });
  const nomes = await interruptores.evaluateAll((botoes) => botoes.map((botao) => botao.getAttribute('aria-label')!));
  const taps = nomes.find((nome) => /tap|torneira|chope/i.test(nome))!;
  page.on('request', (pedido) => { if (new URL(pedido.url()).pathname === '/api/taps') consultasTaps.push(pedido.url()); });
  await recursos.getByRole('button', { name: taps }).click();
  await expect(grupo(page, 'Torneiras')).toHaveCount(0);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(grupo(page, 'Torneiras')).toHaveCount(0);
  expect(consultasTaps, 'sem torneiras não consulta torneiras').toEqual([]);
  expect(envios.map((envio) => [envio.metodo, envio.corpo])).toEqual([['PATCH', { tapsEnabled: false }]]);
  const salvo = await tenant.owner.expect(tenant.owner.get(CONFIG), 200, 'config');
  expect(salvo.enablements.kitchen).toBe(true);
  expect(salvo.enablements.inventory).toBe(true);
});

test('TAJ-S03 cobrança ao lançar e fechamento com pendência: regras separadas por estação', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => { await t.configure({ barEnabled: true, kitchenItemsChargeAtLaunch: false, barItemsChargeAtLaunch: false }); } });
  const envios = escritas(page, CONFIG);
  await page.goto('/operacao/configuracoes/pdv', { waitUntil: 'networkidle' });
  const atendimento = await abrirGrupo(page, 'Atendimento e comandas');
  await expect(atendimento.getByText('Permitir fechar comanda com pedido pendente', { exact: false }), 'só aparece com a cobrança ao lançar').toHaveCount(0);
  await atendimento.getByRole('button', { name: 'Ativar cobrança ao lançar itens da cozinha' }).click();
  await atendimento.getByRole('button', { name: 'Ativar fechamento com pedido pendente na cozinha' }).click();
  await expect(atendimento.getByRole('button', { name: 'Desativar fechamento com pedido pendente na cozinha' })).toBeVisible();
  await expect(atendimento.getByRole('button', { name: 'Ativar cobrança ao lançar itens do bar' })).toBeVisible();
  expect(envios.map((envio) => envio.corpo)).toEqual([{ kitchenItemsChargeAtLaunch: true }, { allowCloseComandaWithPendingKitchenOrders: true }]);
  const salvo = await tenant.owner.expect(tenant.owner.get(CONFIG), 200, 'config');
  expect(salvo.configuration).toMatchObject({ kitchenItemsChargeAtLaunch: true, allowCloseComandaWithPendingKitchenOrders: true, barItemsChargeAtLaunch: false });
});

const PNG = (largura: number, altura: number) => ({ largura, altura });
async function imagem(page: Page, { largura, altura }: { largura: number; altura: number }) {
  const base64 = await page.evaluate(([l, a]) => {
    const tela = document.createElement('canvas'); tela.width = l!; tela.height = a!;
    const ctx = tela.getContext('2d')!; ctx.fillStyle = '#336699'; ctx.fillRect(0, 0, l!, a!);
    return tela.toDataURL('image/png').split(',')[1]!;
  }, [largura, altura]);
  return { name: 'fundo.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

test('TAJ-S04 fundo do portal: envia, aparece inteiro para o cliente e pode ser removido', async ({ ops, page, browser }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  await page.goto('/operacao/configuracoes/aparencia');
  const previa = page.getByLabel('Prévia do portal em celular');
  await expect(previa.getByText('Fundo padrão do portal')).toBeVisible();
  await page.getByLabel('Enviar imagem').setInputFiles(await imagem(page, PNG(300, 600)));
  await expect(page.getByRole('button', { name: 'Remover fundo' })).toBeVisible();
  await expect(previa.getByText('Fundo padrão do portal')).toHaveCount(0);

  const cliente = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  const portal = new URL(`/c/${tenant.slug}/p/${tenant.pointId}`, page.url()).toString();
  await cliente.goto(portal);
  const fundo = cliente.locator('img[src*="portal-background"], .portal-background img').first();
  await expect.poll(() => fundo.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(300);
  const medida = await fundo.evaluate((el) => { const caixa = el.getBoundingClientRect(); return caixa.width / caixa.height; });
  expect(medida, 'a imagem não é cortada nem esticada').toBeCloseTo(0.5, 1);

  await page.getByRole('button', { name: 'Remover fundo' }).click();
  await expect(previa.getByText('Fundo padrão do portal')).toBeVisible();
  await cliente.reload({ waitUntil: 'networkidle' });
  await expect(fundo).toHaveCount(0);
  await cliente.context().close();
});

test('TAJ-S05 prévia do portal: celular ou tablet, em pé ou deitado', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  await page.goto('/operacao/configuracoes/aparencia');
  const proporcao = (aparelho: string) => page.getByLabel(`Prévia do portal em ${aparelho}`).evaluate((el) => { const caixa = el.getBoundingClientRect(); return caixa.width / caixa.height; });
  const celular = await proporcao('celular');
  expect(celular).toBeLessThan(1);
  await page.getByRole('button', { name: 'Tablet', exact: true }).click();
  const tablet = await proporcao('tablet');
  expect(tablet).toBeGreaterThan(celular);
  expect(tablet).toBeLessThan(1);
  await page.getByRole('button', { name: 'Orientação vertical' }).click();
  await expect(page.getByRole('button', { name: 'Orientação horizontal' })).toHaveAttribute('aria-pressed', 'true');
  expect(await proporcao('tablet')).toBeGreaterThan(1);
});

test('TAJ-S06 link do portal pelo WhatsApp abre uma conversa por toque', async ({ ops, page }) => {
  await page.addInitScript(() => {
    const alvo = window as unknown as { __conversas: string[] };
    alvo.__conversas = [];
    window.open = ((url: string) => { alvo.__conversas.push(String(url)); return { opener: null } as Window; }) as typeof window.open;
  });
  const conversas = () => page.evaluate(() => (window as unknown as { __conversas: string[] }).__conversas);
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    for (const [nome, telefone] of [['Ana Um', '11987650091'], ['Bia Dois', '11987650092'], ['Caio Sem', '']]) {
      if (telefone) await t.owner.expect(t.owner.post('/api/clientes', { nome, telefone }), 201, nome!);
    }
  } });
  await page.goto('/operacao/comandas');
  await page.getByRole('button', { name: 'Abrir QR Code para comandas' }).click();
  await page.getByRole('button', { name: 'Enviar link por WhatsApp' }).click();
  const envio = janela(page, 'Enviar link por WhatsApp');
  await envio.getByRole('button', { name: 'Selecionar carregados' }).click();
  await expect(envio.getByText('2 selecionado(s)')).toBeVisible();
  await envio.getByRole('button', { name: 'Abrir WhatsApp (2)' }).click();
  expect(await conversas(), 'uma conversa por vez').toHaveLength(1);
  await expect(envio.getByText('1 de 2 conversas abertas.')).toBeVisible();
  await envio.getByRole('button', { name: 'Próximo: Bia Dois' }).click();
  await expect(envio.getByText('2 de 2 conversas abertas.')).toBeVisible();
  const links = (await conversas()).map((link) => decodeURIComponent(link));
  expect(links[0]).toContain('wa.me/5511987650091');
  expect(links[1]).toContain('wa.me/5511987650092');
  for (const link of links) expect(link).toContain(`/c/${tenant.slug}/p/${tenant.pointId}`);
});

test('TAJ-S07 no celular, a equipe aparece em lista e "+ Novo Atendente" fica embaixo, na largura toda', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  await tenant.staff('equipe', ['clients.manage']);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/configuracoes/equipe', { waitUntil: 'networkidle' });
  const lista = page.getByTestId('employee-list');
  await expect(lista.locator('> div')).toHaveCount(2);
  const novo = page.getByRole('button', { name: '+ Novo Atendente' });
  const caixaNovo = (await novo.boundingBox())!;
  const caixaLista = (await lista.boundingBox())!;
  expect(caixaNovo.y, 'o botão fica depois da lista').toBeGreaterThan(caixaLista.y + caixaLista.height - 1);
  expect(caixaNovo.width, 'na largura toda').toBeGreaterThan(300);
  expect(caixaNovo.height, '44 px ou mais').toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
});

test('TAJ-S08 ajustes do PDV no celular: uma lista só, seta que vira, interruptor fácil de acertar e nada fora da tela', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => { await t.configure({ barEnabled: true }); } });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/configuracoes/pdv', { waitUntil: 'networkidle' });
  const linhas = page.getByTestId('canonical-pdv-settings').locator('details > summary');
  await expect(linhas).toHaveCount(8);
  const caixas = await linhas.evaluateAll((itens) => itens.map((item) => { const caixa = item.getBoundingClientRect(); return { topo: caixa.top, fim: caixa.bottom, altura: caixa.height }; }));
  for (const [indice, caixa] of caixas.entries()) {
    expect(caixa.altura, '44 px ou mais').toBeGreaterThanOrEqual(44);
    if (indice) expect(caixa.topo - caixas[indice - 1]!.fim, 'uma linha encosta na outra').toBeLessThanOrEqual(2);
  }

  const recursos = await abrirGrupo(page, 'Recursos do PDV');
  const seta = recursos.locator('summary [aria-hidden="true"]');
  await expect.poll(() => seta.evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).a)), 'aberta: a seta vira').toBe(-1);
  expect((await seta.boundingBox())!.width, 'a seta é um desenho, não uma letra').toBeGreaterThanOrEqual(18);

  // Ligado: botão à direita. Desligado: à esquerda. E o toque um pouco fora do desenho também vale.
  const lado = () => recursos.locator('[aria-label$="Controle de estoque"]').evaluate((el) => {
    const trilho = el.getBoundingClientRect(); const botao = el.firstElementChild!.getBoundingClientRect();
    return botao.width && botao.left + botao.width / 2 > trilho.left + trilho.width / 2 ? 'direita' : botao.width ? 'esquerda' : 'sem botão';
  });
  await expect.poll(lado).toBe('direita');
  const ligado = recursos.getByRole('button', { name: 'Desativar Controle de estoque' });
  await ligado.scrollIntoViewIfNeeded();
  const caixa = (await ligado.boundingBox())!;
  await page.mouse.click(caixa.x + caixa.width / 2, caixa.y - 4);
  await expect(recursos.getByRole('button', { name: 'Ativar Controle de estoque' })).toBeEnabled();
  await expect.poll(lado).toBe('esquerda');
  const salvo = await tenant.owner.expect(tenant.owner.get(CONFIG), 200, 'config');
  expect(salvo.enablements.inventory).toBe(false);

  for (let indice = 0; indice < 8; indice += 1) {
    if (!(await linhas.nth(indice).evaluate((el) => (el.parentElement as HTMLDetailsElement).open))) await linhas.nth(indice).click();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'tudo aberto, nada sai para o lado').toBe(true);
});

test('TAJ-S09 aparência no celular: enviar ao alcance do dedo, aparelho escolhido marcado e erro anunciado', async ({ ops, page, evidence }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  evidence.allowConsole(/Failed to load resource/);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/configuracoes/aparencia', { waitUntil: 'networkidle' });
  for (const titulo of ['Logomarca', 'Pré-visualização', 'Fundo do portal do cliente']) await expect(page.getByRole('heading', { name: titulo })).toBeVisible();
  for (const texto of ['Trocar logo', 'Enviar imagem']) {
    expect((await page.locator('label').filter({ hasText: texto }).boundingBox())!.height, texto).toBeGreaterThanOrEqual(44);
  }
  const fundo = (nome: string) => page.getByRole('button', { name: nome, exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor);
  const marcado = await fundo('Celular');
  const solto = await fundo('Tablet');
  expect(marcado, 'o aparelho escolhido se destaca').not.toBe(solto);
  await page.getByRole('button', { name: 'Tablet', exact: true }).click();
  await expect.poll(() => fundo('Tablet')).toBe(marcado);
  await expect.poll(() => fundo('Celular')).toBe(solto);

  await page.route('**/api/cervejaria/branding/logo', (rota) => rota.abort('failed'));
  await page.getByLabel('Trocar logo').setInputFiles(await imagem(page, PNG(64, 64)));
  await expect(page.getByRole('alert')).toHaveText('Não foi possível falar com o servidor. Tente de novo.');
  expect((await tenant.owner.expect(tenant.owner.get('/api/auth/me'), 200, 'eu')).cervejaria?.logoUrl ?? null).toBeNull();
  await page.unroute('**/api/cervejaria/branding/logo');
  await page.getByLabel('Trocar logo').setInputFiles(await imagem(page, PNG(64, 64)));
  await expect(page.getByRole('status').filter({ hasText: 'Logo atualizada com sucesso.' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
});

test('TAJ-S10 ajuda: lista de assuntos no celular e no tablet, índice ao lado no computador', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const indice = page.getByRole('navigation', { name: 'Índice do manual' });
  const texto = page.getByRole('article');
  const voltar = page.getByRole('button', { name: 'Todos os assuntos' });
  for (const [largura, altura] of [[360, 740], [820, 1180]] as const) {
    await page.setViewportSize({ width: largura, height: altura });
    await page.goto('/operacao/configuracoes/ajuda', { waitUntil: 'networkidle' });
    await expect(indice.getByRole('button')).toHaveCount(21);
    await expect(texto).toBeHidden();
    const caixa = indice.getByRole('button', { name: /^Caixa e turno/ });
    expect((await caixa.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await indice.getByRole('button', { name: /^Problemas comuns/ }).click();
    await expect(page).toHaveURL(/pagina=problemas/);
    await expect(texto.getByRole('heading', { level: 2, name: 'Problemas comuns' }), 'abre do começo do texto').toBeInViewport();
    await expect(indice).toBeHidden();
    await voltar.click();
    await expect(indice).toBeVisible();
    await caixa.click();
    await expect(texto.getByRole('heading', { level: 2, name: 'Caixa e turno' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
    await page.goBack();
    await expect(indice, 'o voltar do aparelho volta para a lista').toBeVisible();
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/operacao/configuracoes/ajuda', { waitUntil: 'networkidle' });
  await expect(texto.getByRole('heading', { level: 2, name: 'O que é o Quiver Tap' })).toBeVisible();
  await indice.getByRole('button', { name: 'Estoque' }).click();
  await expect(texto.getByRole('heading', { level: 2, name: 'Estoque' })).toBeVisible();
  await expect(indice.getByRole('button', { name: 'Estoque' })).toHaveAttribute('aria-current', 'page');
  await expect(voltar).toBeHidden();
  await page.goto('/operacao/configuracoes/ajuda?pagina=comandas', { waitUntil: 'networkidle' });
  await expect(texto.getByRole('heading', { level: 2, name: 'Comandas e vendas' }), 'link direto continua valendo').toBeVisible();
});

test('TAJ-S11 ajuda: todo assunto abre com as fotos e os atalhos entre assuntos funcionam', async ({ ops, page }) => {
  test.setTimeout(180_000);
  await donoNaOperacao(ops, page, { caixa: false });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/configuracoes/ajuda', { waitUntil: 'networkidle' });
  const indice = page.getByRole('navigation', { name: 'Índice do manual' });
  const texto = page.getByRole('article');
  const total = await indice.getByRole('button').count();
  const atalhos = new Set<string>();
  for (let i = 0; i < total; i++) {
    await indice.getByRole('button').nth(i).click();
    const titulo = (await texto.getByRole('heading', { level: 2 }).innerText()).trim();
    expect(titulo, 'o texto do assunto existe').not.toContain('não encontrado');
    expect((await texto.innerText()).length, `${titulo} ensina de verdade`).toBeGreaterThan(900);
    const quebradas = await texto.locator('img').evaluateAll((fotos) => Promise.all(fotos.map(async (foto) => {
      const resposta = await fetch((foto as HTMLImageElement).src);
      return resposta.ok && resposta.headers.get('content-type')?.startsWith('image/') ? null : (foto as HTMLImageElement).src;
    })).then((lista) => lista.filter(Boolean)));
    expect(quebradas, `fotos de ${titulo}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${titulo}: nada sai para o lado`).toBe(true);
    for (const link of await texto.getByRole('link').all()) atalhos.add((await link.getAttribute('href')) ?? '');
    await page.getByRole('button', { name: 'Todos os assuntos' }).click();
  }
  expect(atalhos.size).toBeGreaterThan(5);
  for (const atalho of [...atalhos].filter((href) => href.includes('pagina='))) {
    await page.goto(atalho, { waitUntil: 'domcontentloaded' });
    await expect(texto, `${atalho} leva a um assunto que existe`).toBeVisible();
  }

  await page.goto('/operacao/configuracoes/ajuda?pagina=comandas', { waitUntil: 'networkidle' });
  await page.evaluate(() => { (window as unknown as { mesmaPagina: boolean }).mesmaPagina = true; });
  await texto.getByRole('link', { name: 'Portal do cliente' }).first().click();
  await expect(texto.getByRole('heading', { level: 2, name: 'Portal do cliente' })).toBeInViewport();
  expect(await page.evaluate(() => (window as unknown as { mesmaPagina?: boolean }).mesmaPagina), 'o atalho não recarrega o app').toBe(true);
});
