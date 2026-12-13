import type { Page } from '@playwright/test';
import { expect, loginPage, test, todayIso } from '../support/ops';
import { contarToques, donoNaOperacao, escritas } from './apoio';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });

/** O item ativo é o único com aparência diferente dos outros, seja qual for a paleta. */
async function itemAtivo(page: Page) {
  const itens = await menu(page).getByRole('link').evaluateAll((links) => links.map((link) => ({ nome: link.textContent!.trim(), cor: getComputedStyle(link).color })));
  const diferentes = itens.filter((item) => itens.filter((outro) => outro.cor === item.cor).length === 1);
  return diferentes.map((item) => item.nome);
}

test('TEA-S01 o menu marca a tela certa, inclusive nas telas de dentro', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const sessaoId = (await tenant.cashState()).sessao.id;
  const comanda = await tenant.openComanda(tenant.owner, [], { identificador: 'Menu' });
  for (const [endereco, nome] of [
    ['/operacao/comandas', 'Comandas'], [`/operacao/comandas/${comanda.id}`, 'Comandas'], ['/operacao/turnos/' + sessaoId, 'Quadro'],
    ['/operacao/dashboard', 'Quadro'], ['/operacao/configuracoes/equipe', 'Config.'], ['/clientes', 'Clientes'],
  ] as const) {
    await page.goto(endereco);
    await expect.poll(() => itemAtivo(page), { message: endereco }).toEqual([nome]);
  }
});

test('TEA-S02 atalhos do topo de Comandas: cada um com a sua regra', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const topo = page.getByRole('banner');
  const qr = topo.getByRole('button', { name: 'Abrir QR Code para comandas' });
  const taps = topo.getByRole('button', { name: 'Montagem de chope nas Taps' });
  const ranking = topo.getByRole('link', { name: 'Ranking de chope' });
  await page.goto('/operacao/comandas');
  for (const atalho of [qr, taps, ranking]) await expect(atalho).toBeVisible();
  await menu(page).getByRole('link', { name: 'Estoque' }).click();
  await expect(page).toHaveURL(/estoque/);
  for (const atalho of [qr, taps, ranking]) await expect(atalho, 'só em Comandas').toHaveCount(0);
  // A montagem também depende da permissão de operar as Taps.
  const semTaps = await tenant.staff('semtaps', ['command.read', 'cash.open']);
  const comTaps = await tenant.staff('comtaps', ['command.read', 'cash.open', 'taps.operate']);
  for (const [pessoa, quantos] of [[comTaps, 1], [semTaps, 0]] as const) {
    await loginPage(page, pessoa.email, pessoa.senha);
    await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
    await expect(qr).toBeVisible();
    await expect(taps).toHaveCount(quantos);
  }
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await tenant.closeCash();
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await expect(qr).toBeVisible();
  await expect(ranking, 'o ranking não depende do caixa').toBeVisible();
  await expect(taps, 'montar chope precisa do caixa aberto').toHaveCount(0);
  await tenant.configure({ tapsEnabled: false });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(qr).toBeVisible();
  await expect(ranking).toHaveCount(0);
});

test('TEA-S03 o aviso "Servir" chega mesmo com outra tela aberta', async ({ ops, page }) => {
  const toques = await contarToques(page);
  const tenant = await donoNaOperacao(ops, page);
  const alerta = await tenant.owner.expect(tenant.owner.get('/api/cervejaria/configuracao-portal-alerta-balcao'), 200, 'categorias');
  await tenant.owner.expect(tenant.owner.put('/api/cervejaria/configuracao-portal-alerta-balcao', { categoriasAlertaBalcao: alerta.categorias }), 200, 'ligar aviso');
  const portal = `/api/public/cervejarias/${tenant.slug}/pontos-venda/${tenant.pointId}`;
  const cliente = await ops.anonymous('cliente');
  await cliente.expect(cliente.post(`${portal}/comandas`, { nome: 'Cliente Portal', telefone: '11987650081' }), 201, 'abrir');
  await page.goto('/operacao/estoque', { waitUntil: 'networkidle' });
  // O navegador só deixa tocar som depois de um toque na tela.
  await page.getByRole('searchbox').or(page.getByRole('combobox')).first().click();
  expect(await toques()).toBe(0);
  await cliente.expect(cliente.post(`${portal}/comanda/pedidos`, { itens: [tenant.item('agua')] }), 201, 'pedir');
  await expect.poll(toques, { message: 'toca na tela de Estoque' }).toBeGreaterThan(0);
  await menu(page).getByRole('link', { name: 'Comandas' }).click();
  await expect(page.getByText('Servir', { exact: true }).first()).toBeVisible();
});

test('TEA-S04 convite de instalação: só no iPhone e uma vez por sessão', async ({ ops, page }) => {
  await donoNaOperacao(ops, page);
  const convite = page.getByText('Você está no Safari');
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await expect(convite, 'fora do iPhone não aparece').toHaveCount(0);
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' }));
  await page.reload();
  await expect(convite).toBeVisible();
  await page.getByRole('button', { name: 'Ocultar nesta sessão' }).click();
  await expect(convite).toHaveCount(0);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(convite).toHaveCount(0);
});

test('TEA-S05 lista de seleção pelo teclado: abre, anda, busca por letra, escolhe e cancela', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    for (const [nome, inicio, fim] of [['Alfa', '10:00', '11:00'], ['Beta', '12:00', '13:00']]) await t.owner.expect(t.owner.post('/api/operacao/agenda/ocorrencias', { nome, data: todayIso(), horaInicio: inicio, horaFim: fim }), 201, nome!);
  } });
  await page.goto('/operacao/comandas');
  const campo = page.locator('#operacao-ocorrencia');
  const opcoes = page.getByRole('listbox').getByRole('option');
  await campo.focus();
  const inicial = (await campo.innerText()).trim();
  await page.keyboard.press('ArrowDown');
  await expect(opcoes).toHaveCount(3);
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await expect(opcoes).toHaveCount(0);
  expect((await campo.innerText()).trim(), 'Esc não escolhe').toBe(inicial);
  await page.keyboard.type('be');
  await page.keyboard.press('Enter');
  await expect(campo).toContainText('Beta');
  await expect(campo).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(campo).toContainText('Alfa');
});

test('TEA-S06 tela que não carrega mostra o aviso com Recarregar, que recupera', async ({ ops, page, evidence }) => {
  await donoNaOperacao(ops, page);
  evidence.allowConsole(/dynamically imported module|error boundary|Importing a module script failed/i);
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await page.context().route(/\/assets\/OperacaoAgendaPage-[^/]+\.js/, (rota) => rota.abort('failed'));
  await menu(page).getByRole('link', { name: 'Agenda' }).click();
  await expect(page.getByText('Algo deu errado nesta tela.')).toBeVisible({ timeout: 15_000 });
  await page.context().unroute(/\/assets\/OperacaoAgendaPage-[^/]+\.js/);
  await page.getByRole('button', { name: 'Recarregar' }).click();
  await expect(page.getByRole('button', { name: '+ Novo agendamento' })).toBeVisible();
});

test('TEA-S07 tema claro ou escuro fica no aparelho e não grava no servidor', async ({ ops, page, browser }) => {
  await donoNaOperacao(ops, page);
  const envios = escritas(page, '/api/');
  await page.goto('/operacao/comandas');
  await page.getByRole('button', { name: 'Abrir conta' }).click();
  const tema = page.getByRole('dialog', { name: 'Conta' }).getByRole('group', { name: 'Aparência' });
  const atual = () => page.evaluate(() => document.documentElement.dataset.theme);
  await tema.getByRole('button', { name: /Escuro/ }).click();
  expect(await atual()).toBe('dark');
  await page.reload();
  await expect.poll(atual, { message: 'continua depois de recarregar' }).toBe('dark');
  const outro = await (await browser.newContext()).newPage();
  await outro.goto(new URL('/login', page.url()).toString());
  expect(await outro.evaluate(() => localStorage.length >= 0 && document.documentElement.dataset.theme), 'outro aparelho não muda').not.toBe('dark');
  await outro.context().close();
  expect(envios.filter((envio) => !/observab|audit|telemetr/.test(envio.caminho))).toHaveLength(0);
});
