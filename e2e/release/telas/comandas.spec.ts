import { randomUUID } from 'node:crypto';
import { expect, test } from '../support/ops';
import { prismaClient } from '../support/fixtures';
import { cartao, clienteNoPortal, contarToques, donoNaOperacao, encostar, escritas, exigirGestoParaTocar, indicador, interceptarWhatsApp, irPeloMenu, reais } from './apoio';

const contar = (nome: string) => ({ identificador: nome });

test('TCM-S01 a lista mostra indicadores, abas e contagens iguais ao movimento do turno', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const parcial = await t.openComanda(t.owner, [t.item('agua', 3)], contar('Mesa do Sol'));
    const item = parcial.pedidos[0].itens[0];
    await t.owner.expect(t.owner.post(`/api/operacao/comandas/${parcial.id}/pagar-itens`, { itens: [{ itemId: item.id, quantidade: 1 }], pagamentos: [{ forma: 'PIX', valor: 5 }], idempotencyKey: randomUUID() }), 200, 'pagar item');
    await t.openComanda(t.owner, [t.item('lata')], contar('Balcão'));
    const paga = await t.openComanda(t.owner, [t.item('lata', 2)], contar('Paga antes'));
    await t.owner.expect(t.pay(t.owner, paga.id, [{ forma: 'PIX', valor: 16 }]), 200, 'pagar');
    await t.owner.expect(t.owner.post('/api/operacao/vendas', { pontoVendaId: t.pointId, itens: [t.item('agua')], pagamentos: [{ forma: 'DINHEIRO', valor: 5 }], idempotencyKey: randomUUID() }), 201, 'venda avulsa');
  } });
  await page.goto('/operacao/comandas');
  await expect(page.getByRole('button', { name: 'Abertas (2)' })).toBeVisible();
  await expect(indicador(page, 'Comandas abertas')).toContainText('2');
  await expect(indicador(page, 'Comandas fechadas')).toContainText('1');
  await expect(indicador(page, 'Vendas avulsas')).toContainText('1');
  await expect(indicador(page, 'Receita avulsa')).toContainText(reais(5));
  await expect(indicador(page, 'Valor em aberto'), 'só o que falta pagar: 10 + 8').toContainText(reais(18));
  await expect(indicador(page, 'Vendas encerradas')).toContainText(reais(16));
  await expect(cartao(page, 'Mesa do Sol'), 'o cartão mostra o total da comanda').toContainText(reais(15));
  await page.getByRole('button', { name: 'Fechadas (1)' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(1);
  await expect(cartao(page, 'Paga antes')).toContainText(reais(16));
  await tenant.owner.expect(tenant.owner.patch('/api/cervejaria/operacao', { exibirKpisComanda: false }), 200, 'desligar indicadores');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Abertas (2)' })).toBeVisible();
  await expect(page.getByText('Valor em aberto')).toHaveCount(0);
});

test('TCM-S02 a busca ignora acento e maiúscula e acha por nome ou número', async ({ ops, page }) => {
  let numero = 0;
  await donoNaOperacao(ops, page, { antes: async (t) => {
    numero = (await t.openComanda(t.owner, [t.item('agua')], contar('José Antônio'))).numero;
    await t.openComanda(t.owner, [t.item('agua')], contar('Beatriz'));
  } });
  await page.goto('/operacao/comandas');
  const busca = page.getByPlaceholder(/Buscar nº, mesa, ficha ou apelido/);
  for (const termo of ['jose antonio', 'ANTÔNIO', String(numero)]) {
    await busca.fill(termo);
    await expect(page.getByRole('heading', { level: 3, name: /José Antônio/ }), termo).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: /Beatriz/ }), termo).toHaveCount(0);
  }
  await busca.fill('ninguém com esse nome');
  await expect(page.getByText('Nenhuma comanda encontrada')).toBeVisible();
  await expect(page.getByText('Tente outro nome ou número.')).toBeVisible();
});

test('TCM-S03 textos de lista vazia mudam conforme a aba e o caixa', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  await page.goto('/operacao/comandas');
  await expect(page.getByText('Nenhuma comanda aberta neste turno')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Nova comanda' }).last()).toHaveAttribute('href', '/operacao/comandas/nova');
  await expect(page.locator('[data-onboarding-target="operacao-start-sale"]'), 'marca usada pelo guia').toHaveAttribute('href', '/operacao/comandas/venda-avulsa');
  await page.getByRole('button', { name: 'Fechadas (0)' }).click();
  await expect(page.getByText('Nenhuma comanda fechada neste turno')).toBeVisible();
  await tenant.closeCash();
  await page.reload();
  await expect(page.getByText('Abra o caixa para iniciar um novo turno.')).toBeVisible();
  for (const nome of [/Nova comanda/, /Venda avulsa/]) await expect(page.getByRole('link', { name: nome }).first()).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Valor em aberto'), 'sem indicadores com o caixa fechado').toHaveCount(0);
  await page.getByRole('button', { name: 'Fechadas (0)' }).click();
  await expect(page.getByText('Turno encerrado')).toBeVisible();
});

test('TCM-S04 o cartão inteiro abre a comanda, e o botão de avisar não', async ({ ops, page }) => {
  let comandaId = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    await t.configure({ whatsappPedidoProntoEnabled: true });
    const comanda = await t.openComanda(t.owner, [t.porcaoItem(1)], { identificador: 'Carla', clienteNome: 'Carla Souza', clienteTelefone: '11987650001' });
    comandaId = comanda.id;
    await t.advanceKitchen(t.owner, comanda.pedidos[0].id, ['EM_PREPARO', 'PRONTO']);
  } });
  const enviados = await interceptarWhatsApp(page);
  await page.goto('/operacao/comandas');
  await page.getByRole('button', { name: /^Avisar cliente pelo WhatsApp, senha/ }).click();
  await expect.poll(() => enviados.length).toBe(1);
  expect(enviados[0]).toContain('5511987650001');
  const avisadoEm = async () => (await tenant.comanda(tenant.owner, comandaId)).pedidos[0].clienteAvisadoEm;
  expect(await avisadoEm(), 'abrir o WhatsApp ainda não marca como avisado').toBeNull();
  await page.getByRole('button', { name: /^Confirmar envio da mensagem da senha/ }).click();
  await expect(page.getByRole('button', { name: /Confirmar envio|Avisar cliente/ })).toHaveCount(0);
  expect(await avisadoEm()).not.toBeNull();
  await expect(page, 'tocar no botão não abre a comanda').toHaveURL(/\/operacao\/comandas$/);
  const caixa = (await cartao(page, /Carla/).boundingBox())!;
  await page.mouse.click(caixa.x + caixa.width / 2, caixa.y + 3);
  await expect(page).toHaveURL(new RegExp(`/operacao/comandas/${comandaId}$`));
});

test('TCM-S05 uma ou duas colunas conforme a configuração', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { for (const nome of ['Primeira', 'Segunda']) await t.openComanda(t.owner, [t.item('agua')], contar(nome)); } });
  const alturas = () => Promise.all(['Primeira', 'Segunda'].map(async (nome) => (await page.getByRole('heading', { level: 3, name: new RegExp(nome) }).boundingBox())!.y));
  await page.goto('/operacao/comandas');
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(2);
  let [a, b] = await alturas();
  expect(Math.abs(a! - b!), 'coluna única: uma embaixo da outra').toBeGreaterThan(30);
  await tenant.owner.expect(tenant.owner.patch('/api/cervejaria/operacao', { comandasColunaUnica: false }), 200, 'duas colunas');
  await page.reload();
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(2);
  [a, b] = await alturas();
  expect(Math.abs(a! - b!), 'duas colunas: lado a lado').toBeLessThan(5);
});

test('TCM-S06 pagar juntas começa pela comanda, soma o que falta e envia uma vez só', async ({ ops, page }) => {
  let ids: string[] = [];
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const ana = await t.openComanda(t.owner, [t.item('agua', 2)], contar('Ana'));
    await t.owner.expect(t.owner.post(`/api/operacao/comandas/${ana.id}/pagar-itens`, { itens: [{ itemId: ana.pedidos[0].itens[0].id, quantidade: 1 }], pagamentos: [{ forma: 'PIX', valor: 5 }], idempotencyKey: randomUUID() }), 200, 'pagar item');
    ids = [ana.id, (await t.openComanda(t.owner, [t.item('lata')], contar('Bruno'))).id];
  } });
  const envios = escritas(page, 'fechar-grupo');
  await page.goto(`/operacao/comandas/${ids[0]}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await page.getByRole('button', { name: 'Selecionar comandas' }).click();
  await expect(page).toHaveURL(/\/operacao\/comandas\?/);
  await expect(page.getByRole('heading', { level: 3, name: /Ana/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Pagar juntas/ }), 'com uma só não oferece').toHaveCount(0);
  await cartao(page, /Bruno/).getByRole('button').first().click();
  const pagar = page.getByRole('button', { name: /^Pagar juntas \(2\)/ });
  await expect(pagar, 'a primeira já veio marcada; 5 que falta + 8').toContainText(reais(13));
  await pagar.click();
  await page.getByRole('button', { name: /^Revisar pagamento/ }).click();
  // Dois toques no mesmo instante: só um envio pode sair.
  await page.getByRole('button', { name: /^Efetuar pagamento/ }).evaluate((botao) => { (botao as HTMLButtonElement).click(); (botao as HTMLButtonElement).click(); });
  await expect(page.getByRole('button', { name: 'Abertas (0)' })).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(new Set(envios[0]!.corpo.comandaIds)).toEqual(new Set(ids));
  expect((await tenant.cashState()).sessao.esperado.totalVendas).toBe(18);
});

test('TCM-S07 comanda com apelido é contada mas não aparece na lista quando há mesas (comportamento de hoje)', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: async (t) => {
    await t.configure({ quantidadeMesas: 3 });
    await t.openComanda(t.owner, [t.item('agua')], { tipo: 'MESA', identificador: '2' });
    await t.openComanda(t.owner, [t.item('agua')], contar('Fulano'));
  } });
  await page.goto('/operacao/comandas');
  await expect(page.getByRole('button', { name: 'Abertas (2)' })).toBeVisible();
  for (const mesa of [1, 2, 3]) await expect(page.getByRole('heading', { level: 3, name: new RegExp(`Mesa ${mesa}$`) })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: /Fulano/ })).toHaveCount(0);
  await cartao(page, 'Mesa 1').getByRole('button').first().click();
  await expect(page, 'mesa livre abre na hora').toHaveURL(/\/operacao\/comandas\/(?!nova)[a-z0-9]+$/);
  await expect(page.getByRole('heading', { name: 'Mesa 1' })).toBeVisible();
});

test('TCM-S08 o som de atendimento repete no intervalo e pode ser desligado', async ({ ops, page }) => {
  await page.addInitScript(() => {
    const janela = window as unknown as { __toques: number };
    janela.__toques = 0;
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function criar(this: AudioContext) { janela.__toques += 1; return original.call(this); };
  });
  const toques = () => page.evaluate(() => (window as unknown as { __toques: number }).__toques);
  const tenant = await donoNaOperacao(ops, page, { preferencias: { comandasAlarmeAtivo: true, comandasAlarmeIntervaloSegundos: 5 } });
  // O aviso sonoro só vale para as categorias que o dono escolheu para o balcão.
  const alerta = await tenant.owner.expect(tenant.owner.get('/api/cervejaria/configuracao-portal-alerta-balcao'), 200, 'categorias do aviso');
  expect(alerta.categorias.length, 'precisa haver categoria visível no portal').toBeGreaterThan(0);
  await tenant.owner.expect(tenant.owner.put('/api/cervejaria/configuracao-portal-alerta-balcao', { categoriasAlertaBalcao: alerta.categorias }), 200, 'ligar aviso');
  const portal = `/api/public/cervejarias/${tenant.slug}/pontos-venda/${tenant.pointId}`;
  const cliente = await ops.anonymous('cliente');
  const pedirNoPortal = () => cliente.expect(cliente.post(`${portal}/comanda/pedidos`, { itens: [tenant.item('agua')] }), 201, 'pedir no portal');
  await cliente.expect(cliente.post(`${portal}/comandas`, { nome: 'Cliente Portal', telefone: '11987650002' }), 201, 'abrir no portal');
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Comandas', level: 1 }).click();
  expect(await toques(), 'nada a atender, nada de som').toBe(0);
  await pedirNoPortal();
  await expect(page.getByText('Servir', { exact: true }).first()).toBeVisible();
  await expect.poll(toques, { timeout: 10_000 }).toBeGreaterThan(0);
  const primeiro = await toques();
  await expect.poll(toques, { timeout: 10_000, message: 'toca de novo sem ninguém mexer' }).toBeGreaterThan(primeiro);
  await tenant.owner.expect(tenant.owner.patch('/api/cervejaria/operacao', { comandasAlarmeAtivo: false }), 200, 'desligar som');
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Comandas', level: 1 }).click();
  await pedirNoPortal();
  await expect(page.getByText('Servir', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(6_000);
  expect(await toques(), 'desligado: o pedido novo avisa uma vez (3 bipes) e não repete').toBe(3);
});

test('TCM-S09 nova comanda pela tela reconhece o cliente e não apaga o nome digitado', async ({ ops, page }) => {
  let cliente: { id: string };
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    cliente = await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Marina Prado', telefone: '11987650003' }), 201, 'cliente');
    const visita = await t.openComanda(t.owner, [t.item('lata')], { clienteId: cliente.id });
    await t.owner.expect(t.pay(t.owner, visita.id, [{ forma: 'PIX', valor: 8 }]), 200, 'visita anterior');
    for (let i = 0; i < 9; i += 1) await t.owner.expect(t.owner.post('/api/clientes', { nome: `Zeca Teste ${i}`, telefone: `1198765100${i}` }), 201, 'clientes parecidos');
  } });
  const envios = escritas(page, '/operacao/comandas');
  await page.goto('/operacao/comandas/nova');
  const telefone = page.getByPlaceholder('(11) 9 9999-9999');
  const nome = page.getByPlaceholder('Digite o nome...');
  const abrir = page.getByRole('button', { name: 'Abrir comanda' });
  await nome.fill('z');
  await page.waitForTimeout(800);
  await expect(page.getByRole('button', { name: /Zeca Teste/ })).toHaveCount(0);
  await nome.fill('zeca');
  await expect(nome, 'ganha maiúscula enquanto digita').toHaveValue('Zeca');
  await expect(page.getByRole('button', { name: /Zeca Teste/ }), 'no máximo 8 sugestões').toHaveCount(8);
  await expect(abrir).toBeDisabled();
  await nome.fill('');
  await telefone.fill('11987650003');
  await expect(nome).toHaveValue('Marina Prado');
  await expect(page.getByText('Cliente cadastrado')).toBeVisible();
  await expect(indicador(page, 'Visitas')).toContainText('1');
  await expect(indicador(page, 'Total gasto')).toContainText(reais(8));
  await expect(page.getByRole('link', { name: 'Ver perfil' })).toHaveAttribute('href', `/clientes/${cliente!.id}`);
  await nome.fill('mari da silva');
  await page.waitForTimeout(500);
  await expect(nome, 'o que foi digitado fica').toHaveValue('Mari Da Silva');
  await abrir.click();
  await expect(page).toHaveURL(/\/operacao\/comandas\/(?!nova)[a-z0-9]+$/);
  expect(envios[0]!.corpo).toMatchObject({ pontoVendaId: tenant.pointId, tipo: 'APELIDO', itens: [] });
  expect(envios[0]!.corpo.identificador).toBe(envios[0]!.corpo.clienteNome);
});

test('TCM-S10 mudança feita em outro aparelho aparece na lista sem recarregar', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: 'Abertas (0)' })).toBeVisible();
  const comanda = await tenant.openComanda(tenant.owner, [tenant.item('agua')], contar('Veio de fora'));
  // Bem antes dos 30 s da atualização automática: quem trouxe foi o tempo real.
  await expect(page.getByRole('heading', { level: 3, name: /Veio De Fora|Veio de fora/i })).toBeVisible({ timeout: 10_000 });
  await tenant.owner.expect(tenant.owner.post(`/api/operacao/comandas/${comanda.id}/pedidos`, { itens: [tenant.item('lata')], idempotencyKey: randomUUID() }), 201, 'novo pedido');
  await expect(cartao(page, /Veio de fora/i)).toContainText(reais(13), { timeout: 10_000 });
});

test('TCM-S11 no celular o botão Nova comanda não cobre o último cartão, e tocar no detalhe vale como tocar no nome', async ({ ops, page }) => {
  let primeira = '';
  await donoNaOperacao(ops, page, { antes: async (t) => {
    primeira = (await t.openComanda(t.owner, [t.item('agua')], { identificador: 'Varanda', clienteNome: 'Carla Souza', clienteTelefone: '11987650021' })).id;
    for (let i = 0; i < 6; i += 1) await t.openComanda(t.owner, [t.item('agua', 2)], contar(`Grupo ${i}`));
  } });
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  const nova = page.getByRole('link', { name: 'Nova comanda' });
  await expect(nova, 'fica à vista sem rolar').toBeInViewport({ ratio: 1 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const ultimo = cartao(page, 'Varanda');
  const livre = await ultimo.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [0.1, 0.5, 0.9].every((parte) => el.contains(document.elementFromPoint(x + width * parte, y + height - 6)));
  });
  expect(livre, 'no fim da lista nada cobre o último cartão').toBe(true);
  const detalhe = page.getByText('Carla Souza', { exact: true });
  const alvo = await detalhe.evaluate((texto) => {
    const { x, y, width, height } = texto.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('button')?.innerText.replace(/\s+/g, ' ');
  });
  expect(alvo, 'o clique continua registrado com o nome da comanda').toMatch(/^\d+ — Varanda$/);
  const { x, y } = (await detalhe.boundingBox())!;
  await page.mouse.click(x + 5, y + 5);
  await expect(page).toHaveURL(new RegExp(`/operacao/comandas/${primeira}$`));
});

test('TCM-S12 pagar juntas: Cancelar sai da escolha sem cobrar nada', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => {
    id = (await t.openComanda(t.owner, [t.item('agua')], contar('Ana'))).id;
    await t.openComanda(t.owner, [t.item('lata')], contar('Bruno'));
  } });
  const envios = escritas(page, 'fechar-grupo');
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await expect(page.getByRole('dialog').getByLabel('Valor recebido'), 'o campo do valor tem nome').toHaveValue(reais(5));
  await page.getByRole('button', { name: 'Selecionar comandas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pagar juntas' })).toBeVisible();
  await expect(page.getByText('1 selecionada', { exact: true })).toBeVisible();
  await cartao(page, /Bruno/).getByRole('button').first().click();
  await expect(page.getByText('2 selecionadas', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar seleção' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Comandas' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abertas (2)' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Pagar juntas/ })).toHaveCount(0);
  await cartao(page, /Ana/).getByRole('button').first().click();
  await expect(page, 'fora da escolha, tocar abre a comanda').toHaveURL(new RegExp(`/operacao/comandas/${id}$`));
  expect(envios).toHaveLength(0);
});

test('TCM-S13 o caixa aparece numa frase só, com Nova comanda e Venda avulsa logo abaixo', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { await t.openComanda(t.owner, [t.item('agua')], contar('Varanda')); } });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('caixa-situacao')).toHaveText(/^Caixa aberto desde \d{2}:\d{2}$/);
  await expect(page.getByText(/ocorrência/i), 'sem evento, nada sobre ocorrência').toHaveCount(0);

  const { sessao } = await tenant.cashState();
  const dia = 24 * 60 * 60 * 1000;
  await prismaClient().sessaoCaixaOperacao.update({ where: { id: sessao.id }, data: {
    diaOperacional: new Date(Date.parse(`${sessao.diaOperacional.slice(0, 10)}T00:00:00Z`) - 5 * dia), abertoEm: new Date(Date.parse(sessao.abertoEm) - 5 * dia),
  } });
  await page.reload({ waitUntil: 'networkidle' });
  const situacao = page.getByTestId('caixa-turno-anterior');
  await expect(situacao).toHaveText(/^Caixa aberto em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2} · turno ainda em andamento$/);
  await expect(page.getByText(/Caixa aberto/), 'dito uma vez só').toHaveCount(1);

  const nova = page.getByRole('main').getByRole('link', { name: 'Nova comanda' });
  const avulsa = page.getByRole('main').getByRole('link', { name: 'Venda avulsa' });
  for (const largura of [360, 1440]) {
    await page.setViewportSize({ width: largura, height: 740 });
    const [frase, n, v, abas] = await Promise.all([situacao, nova, avulsa, page.getByTestId('comandas-abertas-tab')].map(async (alvo) => (await alvo.boundingBox())!));
    expect(n!.y, `${largura}: abaixo do caixa`).toBeGreaterThanOrEqual(frase!.y + frase!.height);
    expect(v!.y, `${largura}: na mesma altura`).toBe(n!.y);
    expect(n!.x + n!.width, `${largura}: Nova comanda primeiro`).toBeLessThanOrEqual(v!.x);
    expect(Math.abs(n!.width - v!.width), `${largura}: do mesmo tamanho`).toBeLessThanOrEqual(1);
    expect(n!.height, `${largura}: fácil de tocar, em uma linha`).toBe(56);
    expect(abas!.y, `${largura}: antes da lista`).toBeGreaterThanOrEqual(n!.y + n!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${largura}: nada sai para o lado`).toBe(true);
  }
  await page.getByRole('button', { name: 'Mostrar painel do caixa' }).click();
  await expect(page.getByText('Gaveta', { exact: true })).toBeVisible();
  await expect(page.getByText(/turno ainda em andamento/), 'com o painel aberto também é uma vez só').toHaveCount(1);
});

test('TCM-S14 na comanda, total, "+ Itens" em destaque e Fechar Comanda cabem numa barra baixa', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua', 3)], contar('Destaque'))).id; } });
  for (const [largura, altura] of [[320, 640], [390, 844], [1280, 800]] as const) {
    await page.setViewportSize({ width: largura, height: altura });
    await page.goto(`/operacao/comandas/${id}`, { waitUntil: 'networkidle' });
    const itens = page.getByRole('button', { name: '+ Itens', exact: true });
    const fechar = page.getByRole('button', { name: 'Fechar Comanda', exact: true });
    const barra = page.locator('.mobile-action-bar');
    const total = barra.getByText(reais(15));
    await expect(total, `${largura}: o valor aparece uma vez só`).toHaveCount(1);
    const [t, a, b, c] = await Promise.all([total, itens, fechar, barra].map(async (alvo) => (await alvo.boundingBox())!));
    expect(c!.height, `${largura}: barra baixa`).toBeLessThanOrEqual(76);
    expect(t!.x + t!.width, `${largura}: total não encosta no botão`).toBeLessThanOrEqual(a!.x - 8);
    expect(a!.x + a!.width, `${largura}: itens vem antes de fechar`).toBeLessThan(b!.x);
    expect(a!.width, `${largura}: itens é o maior`).toBeGreaterThan(b!.width);
    for (const [botao, caixa] of [[itens, a!], [fechar, b!]] as const) {
      expect(caixa.height, `${largura}: fácil de tocar`).toBeGreaterThanOrEqual(48);
      expect(await botao.evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight)), `${largura}: texto inteiro`).toBeLessThanOrEqual(0);
    }
    await expect(itens, 'é ele que recebe a cor cheia').toHaveClass(/touch-btn-primary/);
    await expect(fechar).toHaveClass(/touch-btn-soft/);
  }
  await page.getByRole('button', { name: '+ Itens', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

const BIPES_POR_AVISO = 3;

test('TCM-S15 cliente pede a conta: a lista toca pelo que já estava lá ao abrir e na hora do pedido novo, sem repetir ao atualizar', async ({ ops, page }) => {
  await exigirGestoParaTocar(page);
  const toques = await contarToques(page);
  // Intervalo longo: qualquer bipe a mais dentro do teste seria repetição indevida, não o lembrete.
  const tenant = await donoNaOperacao(ops, page, { preferencias: { comandasAlarmeAtivo: true, comandasAlarmeIntervaloSegundos: 120 } });
  const antiga = await clienteNoPortal(ops, tenant, 'Ana Antiga', '11987650151');
  const nova = await clienteNoPortal(ops, tenant, 'Bia Nova', '11987650152');
  const outra = await clienteNoPortal(ops, tenant, 'Caio Outro', '11987650153');
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await encostar(page, page.getByRole('heading', { name: 'Comandas', level: 1 }));
  await antiga.pedirConta();
  await expect.poll(toques, { message: 'o toque dado antes de haver pedido já liberou o som' }).toBe(BIPES_POR_AVISO);

  // Recarregar zera a contagem e trava o som de novo, como no celular.
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await expect(cartao(page, /Ana Antiga/)).toContainText('Solicitou pagamento');
  expect(await toques(), 'antes do primeiro toque o celular não deixa tocar').toBe(0);
  await encostar(page, page.getByRole('heading', { name: 'Comandas', level: 1 }));
  await expect.poll(toques, { message: 'o pedido que já estava ali toca ao abrir o app' }).toBe(BIPES_POR_AVISO);

  await nova.pedirConta();
  await expect(cartao(page, /Bia Nova/)).toContainText('Solicitou pagamento');
  await expect.poll(toques, { message: 'pedido novo toca na hora, com o alarme já chamando pelo antigo' }).toBe(2 * BIPES_POR_AVISO);

  await tenant.openComanda(tenant.owner, [tenant.item('agua')], { identificador: 'Mexeu na lista' });
  await tenant.owner.expect(tenant.owner.delete(`/api/operacao/comandas/${antiga.id}/solicitacao-pagamento`), 200, 'resolver a antiga');
  await expect(cartao(page, /Ana Antiga/)).not.toContainText('Solicitou pagamento');
  await page.waitForTimeout(1_500);
  expect(await toques(), 'a lista atualizou e não apitou de novo').toBe(2 * BIPES_POR_AVISO);

  await outra.pedirConta();
  await expect.poll(toques, { message: 'outro pedido avisa na hora, sem esperar o intervalo' }).toBe(3 * BIPES_POR_AVISO);

  await tenant.owner.expect(tenant.owner.patch('/api/cervejaria/operacao', { comandasAlarmeAtivo: false }), 200, 'desligar som');
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await encostar(page, page.getByRole('heading', { name: 'Comandas', level: 1 }));
  await antiga.pedirConta();
  await expect(cartao(page, /Ana Antiga/)).toContainText('Solicitou pagamento');
  await page.waitForTimeout(1_500);
  expect(await toques(), 'alarme desligado nos Ajustes: só o selo').toBe(0);
});

test('TCM-S16 cliente pede a conta com o atendente dentro de uma comanda: avisa uma vez, na mesma ou em outra', async ({ ops, page }) => {
  await exigirGestoParaTocar(page);
  const toques = await contarToques(page);
  const tenant = await donoNaOperacao(ops, page, { preferencias: { comandasAlarmeAtivo: true, comandasAlarmeIntervaloSegundos: 120 } });
  const aberta = await clienteNoPortal(ops, tenant, 'Davi Aberto', '11987650161');
  const vizinha = await clienteNoPortal(ops, tenant, 'Eva Vizinha', '11987650162');
  await page.goto(`/operacao/comandas/${aberta.id}`, { waitUntil: 'networkidle' });
  await encostar(page, page.getByRole('heading', { name: /Davi Aberto/ }).first());

  await aberta.pedirConta();
  const aviso = page.getByText('Cliente solicitou atendimento para pagamento');
  await expect(aviso).toBeVisible();
  await expect.poll(toques, { message: 'pedido da própria comanda' }).toBe(BIPES_POR_AVISO);
  await vizinha.pedirConta();
  await expect.poll(toques, { message: 'pedido de outra comanda' }).toBe(2 * BIPES_POR_AVISO);
  await tenant.owner.expect(tenant.owner.post(`/api/operacao/comandas/${aberta.id}/pedidos`, { itens: [tenant.item('agua')], idempotencyKey: randomUUID() }), 201, 'mexer na comanda');
  await page.waitForTimeout(1_500);
  expect(await toques(), 'atualizar a comanda não repete').toBe(2 * BIPES_POR_AVISO);
  await irPeloMenu(page, 'Comandas');
  await expect(cartao(page, /Eva Vizinha/)).toContainText('Solicitou pagamento');
  await expect.poll(toques, { message: 'de volta à lista, o lembrete insiste no que ninguém resolveu' }).toBe(3 * BIPES_POR_AVISO);

  await page.goto(`/operacao/comandas/${aberta.id}`, { waitUntil: 'networkidle' });
  await expect(aviso).toBeVisible();
  await encostar(page, page.getByRole('heading', { name: /Davi Aberto/ }).first());
  await page.waitForTimeout(1_500);
  expect(await toques(), 'abrir a comanda com pedido antigo não apita: o aviso já está na tela').toBe(0);
  await irPeloMenu(page, 'Comandas');
  await expect.poll(toques, { message: 'na lista, o pedido antigo volta a chamar' }).toBe(BIPES_POR_AVISO);
});
