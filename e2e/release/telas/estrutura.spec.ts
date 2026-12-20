import { createHash, randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { prismaClient } from '../support/fixtures';
import { expect, loginPage, strongPassword, test, todayIso } from '../support/ops';
import { contarToques, donoNaOperacao, escritas, irPeloMenu, menu } from './apoio';

/** O item ativo é o único com aparência diferente dos outros, seja qual for a paleta. Escondidos não contam. */
async function itemAtivo(page: Page) {
  const itens = await menu(page).getByRole('link').or(menu(page).getByRole('button')).evaluateAll((links) => links.map((link) => ({ nome: link.textContent!.trim(), cor: getComputedStyle(link).color })));
  const diferentes = itens.filter((item) => itens.filter((outro) => outro.cor === item.cor).length === 1);
  return diferentes.map((item) => item.nome);
}

const NA_BARRA = ['Comandas', 'Cozinha', 'Cardápio', 'Clientes'];
const noCelular = (page: Page) => page.viewportSize()!.width < 768;

test('TEA-S01 o menu marca a tela certa, inclusive nas telas de dentro', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const sessaoId = (await tenant.cashState()).sessao.id;
  const comanda = await tenant.openComanda(tenant.owner, [], { identificador: 'Menu' });
  for (const [endereco, nome] of [
    ['/operacao/comandas', 'Comandas'], [`/operacao/comandas/${comanda.id}`, 'Comandas'], ['/operacao/turnos/' + sessaoId, 'Quadro'],
    ['/operacao/dashboard', 'Quadro'], ['/operacao/configuracoes/equipe', 'Config.'], ['/clientes', 'Clientes'],
  ] as const) {
    await page.goto(endereco);
    const esperado = noCelular(page) && !NA_BARRA.includes(nome) ? 'Mais' : nome;
    await expect.poll(() => itemAtivo(page), { message: endereco }).toEqual([esperado]);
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
  await irPeloMenu(page, 'Estoque');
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
  await irPeloMenu(page, 'Comandas');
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
  await irPeloMenu(page, 'Agenda');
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

test('TEA-S08 menu do celular: quatro telas na barra e o resto em "Mais", sem perder nenhuma', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: (t) => t.configure({ barEnabled: true }) });
  const barra = menu(page).getByRole('link');
  const mais = menu(page).getByRole('button', { name: 'Mais telas' });
  const painel = page.getByRole('dialog', { name: 'Mais' });
  const resto = ['Bar', 'Estoque', 'Quadro', 'Agenda', 'Configurações'];
  await page.goto('/operacao/comandas');
  if (!noCelular(page)) {
    await expect(barra).toHaveText([...NA_BARRA, 'Bar', 'Estoque', 'Quadro', 'Agenda', 'Config.']);
    await expect(mais, 'em tela larga tudo cabe').toHaveCount(0);
    return;
  }
  await expect(barra).toHaveText(NA_BARRA);
  await mais.click();
  await expect(painel.getByRole('link')).toHaveText(resto);
  await page.keyboard.press('Escape');
  await expect(painel).toHaveCount(0);
  await expect(page, 'fechar não muda de tela').toHaveURL(/\/operacao\/comandas$/);
  for (const [nome, endereco] of [['Bar', /\/operacao\/bar$/], ['Estoque', /\/estoque$/], ['Quadro', /\/dashboard/], ['Agenda', /\/agenda$/], ['Configurações', /\/configuracoes\/equipe$/]] as const) {
    await irPeloMenu(page, nome);
    await expect(page).toHaveURL(endereco);
    await expect(painel, 'fecha ao escolher').toHaveCount(0);
  }
  // Com até cinco telas liberadas, todas ficam na barra.
  const pessoa = await tenant.staff('cinco', ['command.read', 'kitchen.read', 'clients.manage', 'bar.read', 'agenda.manage']);
  await loginPage(page, pessoa.email, pessoa.senha);
  await page.goto('/operacao/comandas');
  await expect(barra).toHaveText(['Comandas', 'Cozinha', 'Clientes', 'Bar', 'Agenda']);
  await expect(mais).toHaveCount(0);
});

const LARGURA_DO_CELULAR = 360;
const nadaSaiParaOLado = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function facilDeTocar(alvo: Locator, nome: string) {
  const caixa = (await alvo.boundingBox())!;
  expect(caixa.height, `${nome}: 44 px ou mais`).toBeGreaterThanOrEqual(44);
  expect(caixa.x + caixa.width, `${nome}: dentro da tela`).toBeLessThanOrEqual(LARGURA_DO_CELULAR);
}

test('TEA-S09 telas de entrar no celular: avisos separados, texto depois do ícone e tudo fácil de tocar', async ({ page, evidence }) => {
  evidence.allowConsole(/Failed to load resource|40[01]/i);
  await page.setViewportSize({ width: LARGURA_DO_CELULAR, height: 740 });
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.evaluate(() => sessionStorage.setItem('authLoginNotice', 'Cervejaria desativada. Entre em contato com o administrador do sistema.'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Entrar no Quiver Tap' })).toBeVisible();
  await expect(page.getByRole('alert'), 'o aviso da empresa aparece antes de tentar').toHaveText('Cervejaria desativada. Entre em contato com o administrador do sistema.');
  for (const campo of [page.getByLabel('E-mail'), page.locator('#password')]) {
    expect(await campo.evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft)), 'o texto começa depois do ícone').toBeGreaterThanOrEqual(40);
  }
  await facilDeTocar(page.getByRole('button', { name: 'Entrar' }), 'Entrar');
  await facilDeTocar(page.getByRole('button', { name: 'Mostrar senha' }), 'Mostrar senha');
  await facilDeTocar(page.getByRole('link', { name: 'Esqueci minha senha?' }), 'Esqueci minha senha?');
  expect(await nadaSaiParaOLado(page), 'login: nada sai para o lado').toBe(true);

  await page.getByLabel('E-mail').fill('ninguem@example.invalid');
  await page.locator('#password').fill('senha-errada');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert'), 'ao tentar de novo, só a recusa fica').toHaveCount(1);
  await expect(page.getByRole('alert')).not.toContainText('desativada');
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole('link', { name: 'Esqueci minha senha?' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Recuperar senha' })).toBeVisible();
  await page.getByLabel('E-mail').fill('ninguem@example.invalid');
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await expect(page.getByRole('status')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar link' }), 'não envia duas vezes').toBeDisabled();
  expect(await nadaSaiParaOLado(page), 'recuperar: nada sai para o lado').toBe(true);
  await facilDeTocar(page.getByRole('link', { name: 'Voltar ao login' }), 'Voltar ao login');
  await page.getByRole('link', { name: 'Voltar ao login' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/reset-password?token=vencido', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Nova senha' })).toBeVisible();
  await page.getByLabel('Nova senha').fill('nova-senha-1');
  await page.getByLabel('Confirmar senha').fill('nova-senha-2');
  await page.getByRole('button', { name: 'Redefinir senha' }).click();
  await expect(page.getByRole('alert')).toHaveText('As senhas não coincidem');
  await page.getByLabel('Confirmar senha').fill('nova-senha-1');
  await page.getByRole('button', { name: 'Redefinir senha' }).click();
  await expect(page.getByRole('alert'), 'o link vencido é recusado pelo servidor').not.toHaveText('As senhas não coincidem');
  await expect(page).toHaveURL(/\/reset-password/);
  await facilDeTocar(page.getByRole('button', { name: 'Redefinir senha' }), 'Redefinir senha');
  expect(await nadaSaiParaOLado(page), 'nova senha: nada sai para o lado').toBe(true);
});

test('TEA-S10 telas de aviso no celular: ícone, explicação e a ação ao alcance do dedo', async ({ ops, page, evidence }) => {
  evidence.allowConsole(/Failed to load resource|net::ERR_FAILED/i);
  await donoNaOperacao(ops, page);
  await page.setViewportSize({ width: LARGURA_DO_CELULAR, height: 740 });
  await page.goto('/operacao/sem-acesso', { waitUntil: 'networkidle' });
  const semAcesso = page.getByTestId('operacao-sem-acesso');
  await expect(semAcesso.getByRole('heading', { level: 1 })).toHaveText('Seu usuário ainda não tem acesso à operação');
  await expect(semAcesso.locator('svg')).toBeVisible();
  expect(await nadaSaiParaOLado(page), 'sem acesso: nada sai para o lado').toBe(true);

  await page.route('**/api/operacao/contexto', (rota) => rota.abort('failed'));
  await page.goto('/operacao/comandas');
  const aviso = page.getByTestId('contexto-indisponivel');
  await expect(aviso).toBeVisible({ timeout: 15_000 });
  await expect(aviso.getByRole('heading', { level: 1 })).toHaveText('Não foi possível carregar a operação');
  const tentar = aviso.getByRole('button', { name: 'Tentar de novo' });
  await facilDeTocar(tentar, 'Tentar de novo');
  expect((await tentar.boundingBox())!.width, 'Tentar de novo é largo').toBeGreaterThanOrEqual(200);
  expect(await nadaSaiParaOLado(page), 'não carregou: nada sai para o lado').toBe(true);
  await page.unroute('**/api/operacao/contexto');
  await tentar.click();
  await expect(aviso, 'tentar de novo recupera').toHaveCount(0, { timeout: 15_000 });
});

test('TEA-S11 senha nova criada: o login confirma a troca uma vez só e a senha nova entra', async ({ ops, page, evidence }) => {
  evidence.allowConsole(/Failed to load resource|401/i);
  const tenant = await ops.tenant();
  const token = randomBytes(32).toString('hex');
  const prisma = prismaClient();
  const dono = await prisma.usuario.findFirstOrThrow({ where: { email: tenant.ownerEmail } });
  await prisma.passwordResetToken.create({
    data: { usuarioId: dono.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const nova = strongPassword();
  const confirmacao = page.getByRole('status').filter({ hasText: 'Senha redefinida! Faça login.' });

  await page.goto(`/reset-password?token=${token}`, { waitUntil: 'networkidle' });
  await page.getByLabel('Nova senha').fill(nova);
  await page.getByLabel('Confirmar senha').fill(nova);
  await page.getByRole('button', { name: 'Redefinir senha' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(confirmacao, 'o login confirma a troca').toBeVisible();
  await expect(page.getByRole('alert'), 'confirmação não é alerta').toHaveCount(0);

  await page.getByLabel('E-mail').fill(tenant.ownerEmail);
  await page.locator('#password').fill('senha-errada');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert'), 'a recusa aparece').toHaveCount(1);
  await expect(confirmacao, 'ao tentar entrar, a confirmação some').toHaveCount(0);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Entrar no Quiver Tap' })).toBeVisible();
  await expect(confirmacao, 'recarregar não repete a confirmação').toHaveCount(0);

  await loginPage(page, tenant.ownerEmail, nova);
  await expect(page).not.toHaveURL(/\/login/);
});

/** Cor do texto e contraste com o próprio fundo, lidos do que está na tela. */
const tinta = (alvo: Locator) => alvo.evaluate((elemento) => {
  const tela = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const ler = (cor: string) => { tela.clearRect(0, 0, 1, 1); tela.fillStyle = cor; tela.fillRect(0, 0, 1, 1); return [...tela.getImageData(0, 0, 1, 1).data]; };
  const luz = (cor: number[]) => cor.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((soma, v, i) => soma + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  const estilo = getComputedStyle(elemento);
  const [texto, fundo] = [ler(estilo.color), ler(estilo.backgroundColor)];
  const [claro, escuro] = [luz(texto), luz(fundo)].sort((a, b) => b - a);
  return { texto, comFundo: fundo[3] === 255, contraste: (claro! + 0.05) / (escuro! + 0.05) };
});

async function ehLaranja(alvo: Locator, nome: string) {
  await expect(alvo, nome).toBeVisible();
  const { texto: [r, g, b], comFundo, contraste } = await tinta(alvo);
  expect(r! > g! + 40 && g! > b! + 30, `${nome}: laranja, e não azul, cinza ou vermelho (${r}, ${g}, ${b})`).toBe(true);
  if (comFundo) expect(contraste, `${nome}: dá para ler`).toBeGreaterThanOrEqual(4.5);
}

test('TEA-S12 Voltar e Cancelar são laranja no app e no portal, nos dois temas; a ação que apaga continua vermelha', async ({ ops, page }) => {
  test.setTimeout(180_000);
  const tenant = await donoNaOperacao(ops, page);
  const sessao = (await tenant.cashState()).sessao.id;
  const comanda = await tenant.openComanda(tenant.owner, [], { clienteNome: 'Cliente Laranja', clienteTelefone: '11987650044' });
  const botao = (nome: string | RegExp) => page.getByRole('button', { name: nome, exact: typeof nome === 'string' }).filter({ visible: true });
  for (const tema of ['light', 'dark']) {
    await page.evaluate((valor) => localStorage.setItem('quiver:theme', valor), tema);
    await page.goto('/clientes/novo');
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme === 'dark'), `tema ${tema}`).toBe(tema === 'dark');
    await ehLaranja(botao('Cancelar'), `${tema}, novo cliente`);
    await page.goto('/operacao/comandas/nova');
    await ehLaranja(botao('Cancelar'), `${tema}, nova comanda`);
    await page.goto('/operacao/comandas/venda-avulsa');
    await ehLaranja(botao('Cancelar'), `${tema}, venda avulsa`);
    await page.goto(`/operacao/comandas/${comanda.id}`);
    await ehLaranja(botao('Voltar às comandas'), `${tema}, voltar da comanda`);
    await page.goto('/operacao/caixa');
    await ehLaranja(page.getByRole('main').getByRole('link', { name: 'Comandas' }), `${tema}, voltar do caixa`);
    await page.goto(`/operacao/turnos/${sessao}`);
    await ehLaranja(page.getByRole('link', { name: 'Voltar ao dashboard' }), `${tema}, voltar do turno`);
    await page.goto('/operacao/configuracoes/equipe');
    await botao('+ Novo Atendente').click();
    const cadastro = page.getByRole('dialog').filter({ visible: true });
    const voltar = cadastro.getByRole('button', { name: 'Cancelar', exact: true });
    await ehLaranja(voltar, `${tema}, janela`);
    await cadastro.locator('input').first().fill('Pessoa pela metade');
    await cadastro.getByRole('button', { name: 'Fechar', exact: true }).click();
    const pergunta = page.getByRole('alertdialog');
    await ehLaranja(pergunta.getByRole('button', { name: 'Continuar editando' }), `${tema}, pergunta`);
    const descartar = pergunta.getByRole('button', { name: 'Descartar' });
    const [vermelho, verde] = await descartar.evaluate((e) => getComputedStyle(e).backgroundColor.match(/[\d.]+/g)!.map(Number));
    expect(vermelho! > verde! + 100, `${tema}: a ação que apaga continua vermelha`).toBe(true);
    await descartar.click();
    await expect(pergunta).toHaveCount(0);
  }
  await page.goto(`/c/${tenant.slug}/p/${tenant.pointId}`, { waitUntil: 'networkidle' });
  await page.getByLabel('Telefone').fill('11987650044');
  await expect(page.getByText('Telefone já cadastrado')).toBeVisible();
  await botao(/Abrir comanda/).click();
  await botao(/^Cardápio /).click();
  await page.locator('.portal-pdv-product').filter({ hasText: 'Água QA' }).click();
  await ehLaranja(page.getByRole('dialog').getByRole('button', { name: 'Voltar' }), 'portal, janela do item');
  const corDe = (alvo: Locator) => alvo.evaluate((e) => getComputedStyle(e).backgroundColor);
  const adicionar = await corDe(page.getByRole('dialog').getByRole('button', { name: 'Adicionar item' }));
  await page.getByRole('dialog').getByRole('button', { name: 'Adicionar item' }).click();
  await ehLaranja(botao('Cancelar'), 'portal, carrinho');
  expect(await corDe(botao('Enviar pedido')), 'o botão principal usa a cor do portal, e não a do app').toBe(adicionar);
});
