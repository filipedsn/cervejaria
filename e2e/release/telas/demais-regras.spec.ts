import { randomUUID } from 'node:crypto';
import { prismaClient } from '../support/fixtures';
import { expect, loginPage, test } from '../support/ops';
import { cartao, donoNaOperacao, escritas, pagarPelaTela, reais } from './apoio';

const cliente = (nome: string, telefone: string) => ({ clienteNome: nome, clienteTelefone: telefone });

test('TDR-S01 cliente pede a conta no portal: selo na lista, aviso na comanda e resolver', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const portal = `/api/public/cervejarias/${tenant.slug}/pontos-venda/${tenant.pointId}`;
  const pessoa = await ops.anonymous('cliente');
  await pessoa.expect(pessoa.post(`${portal}/comandas`, { nome: 'Nina Portal', telefone: '11987650081' }), 201, 'abrir no portal');
  await pessoa.expect(pessoa.post(`${portal}/comanda/pedidos`, { itens: [tenant.item('agua')] }), 201, 'pedir no portal');
  await pessoa.expect(pessoa.post(`${portal}/comanda/solicitar-pagamento`), 200, 'pedir a conta');
  await page.goto('/operacao/comandas');
  await expect(cartao(page, /Nina Portal/)).toContainText('Solicitou pagamento');
  await page.getByRole('heading', { level: 3, name: /Nina Portal/ }).click();
  await expect(page.getByText('Cliente solicitou atendimento para pagamento')).toBeVisible();
  await page.getByRole('button', { name: 'Resolver solicitação' }).click();
  await expect(page.getByText('Cliente solicitou atendimento para pagamento')).toHaveCount(0);
  await page.goto('/operacao/comandas');
  await expect(cartao(page, /Nina Portal/)).not.toContainText('Solicitou pagamento');
});

test('TDR-S02 conta pendente do cliente aparece na comanda e pode ser cobrada junto', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const antiga = await t.openComanda(t.owner, [t.item('agua')], cliente('Otto Lins', '11987650082'));
    await t.owner.expect(t.pay(t.owner, antiga.id, [], true), 200, 'deixar pendente');
    id = (await t.openComanda(t.owner, [t.item('lata')], cliente('Otto Lins', '11987650082'))).id;
  } });
  const envios = escritas(page, `/comandas/${id}/pagamentos`);
  await page.goto(`/operacao/comandas/${id}`);
  await expect(page.getByRole('alert')).toContainText(reais(5));
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  const revisar = page.getByRole('button', { name: /^Revisar pagamento/ });
  await expect(revisar, 'sem marcar, cobra só a comanda').toContainText(reais(8));
  await page.getByRole('checkbox', { name: /Cobrar também a conta pendente/ }).check();
  await expect(revisar, 'marcado, soma a dívida').toContainText(reais(13));
  await expect(page.getByRole('button', { name: 'Deixar pendente' })).toBeDisabled();
  await pagarPelaTela(page);
  await expect(page.getByRole('heading', { name: 'Comanda Fechada' })).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo.cobrarPendencias.contaIds).toHaveLength(1);
  expect(await tenant.owner.expect(tenant.owner.get('/api/operacao/contas-pendentes'), 200, 'pendentes')).toHaveLength(0);
  expect((await tenant.comanda(tenant.owner, id)).status).toBe('FECHADA');
});

test('TDR-S03 combo com escolha: só lança completo, respeita o limite e envia as opções certas', async ({ ops, page }) => {
  let id = '';
  let combo = { id: '' };
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    combo = await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome: 'Combo Dupla QA', categoriaPdvId: t.catalog!.categoriaId, combo: true }), 201, 'combo');
    await t.owner.expect(t.owner.put(`/api/operacao/produtos/${combo.id}/combo`, { grupos: [
      { nome: 'Bebida', minimo: 1, maximo: 1, opcoes: [{ produtoId: t.catalog!.lata.id, precoNoCombo: 6 }, { produtoId: t.catalog!.agua.id, precoNoCombo: 4 }] },
      { nome: 'Comida', minimo: 1, maximo: 1, opcoes: [{ produtoId: t.catalog!.porcao.id, precoNoCombo: 20 }, { produtoId: t.catalog!.agua.id, precoNoCombo: 3 }] },
    ] }), 200, 'composição');
    const { chope, porcao, lata, agua } = t.catalog!;
    await t.owner.expect(t.owner.post('/api/operacao/caixa/abrir', { pontoVendaId: t.pointId, trocoInicial: 0, produtoIds: [chope.id, porcao.id, lata.id, agua.id, combo.id] }), 201, 'abrir caixa');
    id = (await t.openComanda(t.owner, [], { identificador: 'Duda' })).id;
  } });
  const envios = escritas(page, `/comandas/${id}/pedidos`);
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: '+ Itens' }).click();
  const itens = page.getByRole('dialog', { name: 'Adicionar item' });
  await itens.getByRole('button', { name: /^Cardápio/ }).click();
  await itens.getByRole('button', { name: /^Combo Dupla QA/ }).click();
  const detalhe = page.getByRole('dialog').last();
  const adicionar = detalhe.getByRole('button', { name: /^Adicionar/ });
  await expect(detalhe.getByRole('heading', { name: 'Escolha: Bebida' })).toBeVisible();
  await expect(adicionar, 'falta escolher').toBeDisabled();
  await detalhe.getByRole('button', { name: /^Água QA/ }).first().click();
  await detalhe.getByRole('button', { name: /^Lata QA/ }).click();
  await expect(detalhe.getByRole('button', { name: /^Água QA/ }).first(), 'escolha única troca a anterior').toHaveAttribute('aria-pressed', 'false');
  await expect(adicionar).toBeDisabled();
  await detalhe.getByRole('button', { name: /^Porção QA/ }).click();
  await expect(adicionar).toBeEnabled();
  await adicionar.click();
  await itens.getByRole('button', { name: 'Lançar na comanda' }).click();
  await expect(itens.getByText('Itens lançados. Selecione os próximos itens.')).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo.itens).toHaveLength(1);
  expect(envios[0]!.corpo.itens[0]).toMatchObject({ produtoId: combo.id, quantidade: 1 });
  const comanda = await tenant.comanda(tenant.owner, id);
  expect(JSON.stringify(comanda.pedidos)).toContain('Lata QA');
  expect(JSON.stringify(comanda.pedidos)).toContain('Porção QA');
  await itens.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('main')).toContainText(/Combo Dupla QA/);
  expect(comanda.total, 'lata 6 + porção 20, os preços do combo').toBe(26);
  await expect(page.getByRole('main')).toContainText(reais(26));
});

test('TDR-S04 pagamento que falha mantém o desconto e repete com a mesma chave', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua', 4)], { identificador: 'Zico' })).id; } });
  const chaves: string[] = [];
  await page.route(`**/api/operacao/comandas/${id}/pagamentos`, (rota) => {
    chaves.push(rota.request().postDataJSON().idempotencyKey);
    return chaves.length === 1 ? rota.abort('failed') : rota.fallback();
  });
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await page.getByLabel(/desconto/i).first().fill('5,00');
  await pagarPelaTela(page);
  await expect.poll(() => chaves.length).toBe(1);
  await expect(page.getByRole('dialog').getByRole('button', { name: /^(Efetuar|Revisar) pagamento/ })).toBeEnabled();
  expect(await tenant.comanda(tenant.owner, id)).toMatchObject({ status: 'ABERTA', desconto: 5 });
  const revisar = page.getByRole('button', { name: /^Revisar pagamento/ });
  if (await revisar.isVisible()) await revisar.click();
  await page.getByRole('button', { name: /^Efetuar pagamento/ }).click();
  await expect(page.getByRole('heading', { name: 'Comanda Fechada' })).toBeVisible();
  expect(chaves).toHaveLength(2);
  expect(chaves[1], 'o servidor reconhece a repetição').toBe(chaves[0]);
  expect(await tenant.comanda(tenant.owner, id)).toMatchObject({ status: 'FECHADA', desconto: 5, total: 15 });
});

test('TDR-S05 mesa ou cliente com comanda aberta leva à comanda que já existe', async ({ ops, page }) => {
  let mesa = '', bia = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    await t.configure({ quantidadeMesas: 2 });
    bia = (await t.openComanda(t.owner, [], { identificador: 'Bia Melo', ...cliente('Bia Melo', '11987650083') })).id;
  } });
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  // Outro aparelho abre a mesa 1 no mesmo instante em que esta tela tenta abrir.
  await page.route('**/api/operacao/comandas', async (rota) => {
    if (rota.request().method() === 'POST' && !mesa) mesa = (await tenant.openComanda(tenant.owner, [], { tipo: 'MESA', identificador: '1' })).id;
    await rota.fallback();
  });
  await cartao(page, 'Mesa 1').getByRole('button').first().click();
  await expect(page).toHaveURL(/\/operacao\/comandas\/(?!nova)[a-z0-9]+$/);
  expect(page.url()).toContain(mesa);
  await page.goto('/operacao/comandas/nova');
  await page.locator('input[type="tel"]').fill('11987650083');
  await expect(page.getByText('Cliente cadastrado')).toBeVisible();
  await page.getByRole('button', { name: 'Abrir comanda' }).click();
  await expect(page).toHaveURL(new RegExp(`/operacao/comandas/${bia}$`));
});

test('TDR-S06 pagar juntas: preparo pendente barra e comanda vazia é encerrada', async ({ ops, page }) => {
  let cheia = '', vazia = '', naCozinha = '';
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    cheia = (await t.openComanda(t.owner, [t.item('lata')], { identificador: 'Cheia' })).id;
    vazia = (await t.openComanda(t.owner, [], { identificador: 'Vazia' })).id;
    naCozinha = (await t.openComanda(t.owner, [t.item('porcao')], { identificador: 'Fogo' })).id;
  } });
  const envios = escritas(page, 'fechar-grupo');
  const marcarEPagar = async (nome: RegExp) => {
    await page.goto(`/operacao/comandas/${cheia}`);
    await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
    await page.getByRole('button', { name: 'Selecionar comandas' }).click();
    await cartao(page, nome).getByRole('button').first().click();
    await page.getByRole('button', { name: /^Pagar juntas \(2\)/ }).click();
    await pagarPelaTela(page);
  };
  const recusa = page.waitForResponse((resposta) => resposta.url().includes('fechar-grupo'));
  await marcarEPagar(/Fogo/);
  expect((await recusa).ok()).toBe(false);
  await expect.poll(() => envios.length).toBe(1);
  await expect(page.getByRole('button', { name: /^Efetuar pagamento/ }), 'resposta chegou').toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/preparo|cozinha/i).filter({ hasText: /comanda/i }).first()).toBeVisible();
  expect((await tenant.comanda(tenant.owner, cheia)).status).toBe('ABERTA');
  expect((await tenant.comanda(tenant.owner, naCozinha)).status).toBe('ABERTA');
  await marcarEPagar(/Vazia/);
  await expect(page.getByRole('button', { name: 'Abertas (1)' })).toBeVisible();
  expect((await tenant.comanda(tenant.owner, cheia)).status).toBe('FECHADA');
  expect((await tenant.comanda(tenant.owner, vazia)).status).toBe('CANCELADA');
});

test('TDR-S07 formulário do produto: chope, destino do preparo, estoque, opcionais e virar combo', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => { await t.configure({ barEnabled: true }); } });
  const envios = escritas(page, '/api/operacao/produtos');
  const abrirProduto = async (nome: string) => {
    await page.goto('/operacao/catalogo');
    await page.getByRole('main').getByRole('button', { name: new RegExp(`^${nome}`) }).click();
    return page.getByRole('dialog', { name: `Editar — ${nome}` });
  };
  const chope = await abrirProduto('Pilsen QA');
  for (const texto of ['Descrição (opcional)', 'Estilo', 'Preços por volume', '300ml', '500ml', '700ml']) await expect(chope.getByText(texto, { exact: true })).toBeVisible();
  await expect(chope.getByText('Destino do preparo'), 'chope é sempre balcão').toHaveCount(0);
  await expect(chope.getByRole('button', { name: 'Transformar em combo' })).toHaveCount(0);
  const agua = await abrirProduto('Água QA');
  await expect(agua.getByRole('radio', { name: /^Balcão/ })).toBeChecked();
  await expect(agua.getByText('Preparar em pedido separado'), 'só quando há preparo').toHaveCount(0);
  await agua.getByRole('radio', { name: /^Bar/ }).click();
  await agua.getByRole('checkbox', { name: /Preparar em pedido separado/ }).check();
  await agua.getByRole('button', { name: 'Salvar' }).click();
  await expect(agua).toHaveCount(0);
  expect(envios[0]!.corpo).toMatchObject({ exigePreparo: true, estacaoPreparo: 'BAR', prepararEmPedidoSeparado: true, controlaEstoque: false });
  await page.getByRole('button', { name: 'Opcionais', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toContainText(/Bacon QA/);
  const combo = await abrirProduto('Água QA');
  await combo.getByRole('button', { name: 'Transformar em combo' }).click();
  await expect(combo.getByText('Transformar “Água QA” em combo?')).toBeVisible();
  expect(envios, 'o primeiro toque só pergunta').toHaveLength(1);
  await combo.getByRole('button', { name: 'Transformar', exact: true }).click();
  await expect.poll(() => envios.length).toBe(2);
  await expect(page.getByRole('dialog', { name: 'Combo Água QA' }), 'a composição abre em seguida').toBeVisible();
  const lista = await tenant.owner.expect(tenant.owner.get('/api/operacao/produtos'), 200, 'produtos');
  expect((lista.items ?? lista).find((item: { id: string }) => item.id === tenant.catalog!.agua.id)).toMatchObject({ combo: true });
});

test('TDR-S08 cliente: resumo na lista e na ficha; atendente edita só nome e telefone', async ({ ops, page }) => {
  let lia = { id: '' };
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    lia = await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Lia Ramos', telefone: '11987650084' }), 201, 'cliente');
    const visita = await t.openComanda(t.owner, [t.item('lata')], { clienteId: lia.id });
    await t.owner.expect(t.pay(t.owner, visita.id, [{ forma: 'PIX', valor: 8 }]), 200, 'visita');
    const fiado = await t.openComanda(t.owner, [t.item('agua')], { clienteId: lia.id });
    await t.owner.expect(t.pay(t.owner, fiado.id, [], true), 200, 'fiado');
  } });
  await page.goto('/clientes');
  const linha = page.getByRole('link', { name: /Lia Ramos/ });
  await expect(linha).toContainText('2 visitas');
  await expect(linha).toContainText(/Última: \d{1,2} de .+ de \d{4}/);
  await expect(linha).toContainText(/Saldo pendente: R\$\s5,00/);
  await linha.click();
  await expect(page.getByRole('heading', { name: 'Histórico de consumo' })).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Lata QA' })).toContainText(/Recebido: R\$\s8,00/);
  await expect(page.getByRole('article').filter({ hasText: 'Água QA' })).toContainText(/Pendente: R\$\s5,00/);

  const pessoa = await tenant.staff('clientes', ['clients.manage']);
  await loginPage(page, pessoa.email, pessoa.senha);
  const envios = escritas(page, '/api/clientes');
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Editar Lia Ramos' }).click();
  for (const campo of ['E-mail', 'Observações']) await expect(page.locator('form').getByText(campo, { exact: true })).toHaveCount(0);
  for (const acao of [/Unir/, /Anonimizar/, /Excluir/]) await expect(page.getByRole('main').getByRole('button', { name: acao })).toHaveCount(0);
  await page.locator('form input').first().fill('Lia Ramos Neta');
  await page.getByRole('button', { name: /^Salvar/ }).click();
  await expect(page.getByRole('heading', { name: 'Lia Ramos Neta' })).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(Object.keys(envios[0]!.corpo).sort()).toEqual(['nome', 'telefone']);
});

test('TDR-S09 conta pendente mostra original, recebido, saldo e os itens do turno', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const conta = await t.openComanda(t.owner, [t.item('lata', 2)], cliente('Gil Porto', '11987650085'));
    await t.owner.expect(t.pay(t.owner, conta.id, [], true), 200, 'fiado');
    const [pendente] = await t.owner.expect(t.owner.get('/api/operacao/contas-pendentes'), 200, 'pendentes');
    await t.owner.expect(t.owner.post(`/api/operacao/contas-pendentes/${pendente.id}/pagamentos`, { pontoVendaId: t.pointId, pagamentos: [{ forma: 'PIX', valor: 6 }], idempotencyKey: randomUUID() }), 200, 'receber parte');
  } });
  await page.goto('/operacao/contas-pendentes');
  const gil = page.getByRole('article').filter({ hasText: 'Gil Porto' });
  if (await gil.getByRole('button', { name: /^Ver detalhes/ }).isVisible()) await gil.getByRole('button', { name: /^Ver detalhes/ }).click();
  await expect(gil).toContainText(/Original: R\$\s16,00/);
  await expect(gil).toContainText(/Recebido: R\$\s6,00/);
  await expect(gil).toContainText(reais(10));
  await expect(gil).toContainText('2× Lata QA');
  await gil.getByRole('button', { name: 'Itens' }).click();
  await expect(page.getByRole('dialog')).toContainText('Lata QA');
  expect((await tenant.cashState()).sessao).toBeTruthy();
});

test('TDR-S10 cozinha: cartão completo e cancelamento em dois passos, com aviso de devolução', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const porcao = { ...t.item('porcao'), observacao: 'sem cebola', paraViagem: true, opcionais: [{ opcionalId: t.catalog!.opcional.id, quantidade: 1 }] };
    await t.openComanda(t.owner, [porcao], { identificador: 'Téo' });
    await t.owner.expect(t.owner.post('/api/operacao/vendas', { pontoVendaId: t.pointId, nomeCliente: 'Avulso', itens: [t.item('porcao')], pagamentos: [{ forma: 'PIX', valor: 30 }], idempotencyKey: randomUUID() }), 201, 'avulsa');
  } });
  await page.goto('/operacao/cozinha');
  const teo = page.getByRole('article').filter({ hasText: 'Téo' });
  for (const texto of [/Senha 1/i, /Na fila/, /Porção QA/, /Bacon QA/, /sem cebola/]) await expect(teo).toContainText(texto);
  await expect(teo.getByLabel('Para viagem').first()).toBeVisible();
  const cancelar = page.getByRole('dialog', { name: 'Solicitar cancelamento do pedido' });
  await teo.getByRole('button', { name: 'Cancelar pedido' }).click();
  await expect(cancelar).toContainText('1× Porção QA');
  await expect(cancelar).toContainText('O pedido será retirado do total e o estoque será ajustado.');
  await expect(cancelar.getByText(/já foi paga/), 'comanda ainda não foi paga').toHaveCount(0);
  await cancelar.getByRole('button', { name: 'Voltar' }).click();
  expect((await tenant.kitchenOrders(tenant.owner)).every((pedido: { status: string }) => pedido.status === 'RECEBIDO'), 'voltar não cancela').toBe(true);
  await page.getByRole('article').filter({ hasText: 'Avulso' }).getByRole('button', { name: 'Cancelar pedido' }).click();
  await expect(cancelar).toContainText('A venda avulsa já foi paga: o valor cancelado será estornado no caixa.');
  await cancelar.getByRole('button', { name: 'Voltar' }).click();
  await teo.getByRole('button', { name: 'Cancelar pedido' }).click();
  await cancelar.getByRole('button', { name: 'Solicitar cancelamento' }).click();
  await expect(cancelar).toHaveCount(0);
  await expect(teo, 'continua na fila até a cozinha confirmar').toContainText('Cancelamento solicitado');
  await teo.getByRole('button', { name: 'Confirmar cancelamento' }).last().click();
  await expect(teo).toHaveCount(0);
});

test('TDR-S11 cliente antigo sem telefone recebe o número digitado, e o telefone pode ser apagado', async ({ ops, page }) => {
  let antigo = { id: '' };
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => { antigo = await prismaClient().cliente.create({ data: { nome: 'Odete Antiga', cervejariaId: t.id } }); } });
  await page.goto('/operacao/comandas/nova');
  await page.getByPlaceholder('Digite o nome...').fill('Odete');
  await page.getByRole('button', { name: /Odete Antiga/ }).click();
  await page.locator('input[type="tel"]').fill('11987650086');
  await page.getByRole('button', { name: 'Abrir comanda' }).click();
  await expect(page).toHaveURL(/\/operacao\/comandas\/(?!nova)[a-z0-9]+$/);
  const telefone = async () => (await prismaClient().cliente.findUniqueOrThrow({ where: { id: antigo.id } })).telefone as string | null;
  expect((await telefone())?.replace(/\D/g, '')).toContain('11987650086');
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Editar Odete Antiga' }).click();
  await page.locator('form input').nth(1).fill('');
  await page.getByRole('button', { name: /^Salvar/ }).click();
  await expect.poll(telefone).toBeNull();
  expect(tenant.id).toBeTruthy();
});

test('TDR-S12 alarme entre 5 e 120 segundos; categoria própria pergunta o tipo do produto', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => { await t.owner.expect(t.owner.post('/api/operacao/produtos/categorias', { nome: 'Próprios QA' }), 201, 'categoria'); } });
  const envios = escritas(page, '/api/cervejaria/operacao');
  await page.goto('/operacao/configuracoes/pdv', { waitUntil: 'networkidle' });
  const intervalo = page.getByLabel('Intervalo entre alertas (segundos)');
  const grupo = page.locator('details').filter({ has: intervalo });
  if (!(await intervalo.isVisible())) await grupo.locator('summary').first().click();
  for (const [digitado, vale] of [['2', 5], ['500', 120]] as const) {
    await intervalo.fill(digitado);
    await intervalo.blur();
    await expect.poll(() => envios.at(-1)?.corpo).toEqual({ comandasAlarmeIntervaloSegundos: vale });
    await expect(intervalo).toHaveValue(String(vale));
    await expect(intervalo).toBeEnabled();
  }
  await page.goto('/operacao/catalogo');
  await page.getByRole('button', { name: '+ Produto', exact: true }).click();
  await page.getByRole('group', { name: 'Categoria do produto' }).getByRole('button', { name: 'Próprios QA' }).click();
  await page.getByLabel('Tipo do produto').selectOption('COMIDA');
  await expect(page.getByLabel('Tipo do produto')).toHaveValue('COMIDA');
});

test('TDR-S13 versão nova: aplica sozinha em tela livre e nunca no meio de uma venda', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua')], { identificador: 'Rita' })).id; } });
  const marcar = () => page.evaluate(() => { (window as unknown as { __mesma: boolean }).__mesma = true; });
  const mesmaPagina = () => page.evaluate(() => (window as unknown as { __mesma?: boolean }).__mesma === true);
  // O primeiro aviso é a instalação; o segundo é a versão nova assumindo.
  const publicar = () => page.evaluate(() => { for (let i = 0; i < 2; i += 1) navigator.serviceWorker.dispatchEvent(new Event('controllerchange')); });
  const aviso = page.getByTestId('pwa-update-banner');
  const ficou = async (motivo: string) => {
    await marcar();
    await publicar();
    await expect(aviso, motivo).toBeVisible();
    await page.waitForTimeout(800);
    expect(await mesmaPagina(), motivo).toBe(true);
  };

  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await marcar();
  await publicar();
  await expect.poll(() => mesmaPagina().catch(() => true), { message: 'tela livre atualiza sozinha' }).toBe(false);

  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await page.getByPlaceholder(/Buscar/).first().fill('rita');
  await ficou('campo digitado segura');

  await page.goto(`/operacao/comandas/${id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await ficou('cobrança aberta segura');

  await page.goto('/operacao/estoque', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Repor' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await ficou('qualquer janela aberta segura');

  await page.goto('/operacao/comandas/venda-avulsa', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '+ Item' }).click();
  await page.getByRole('button', { name: /Água QA/ }).first().click();
  await page.getByRole('button', { name: /Adicionar item/ }).last().click();
  await page.getByRole('button', { name: /Adicionar à venda/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await ficou('carrinho com item segura, mesmo sem janela aberta');
  const pergunta = page.getByRole('alertdialog', { name: 'Atualizar agora?' });
  await aviso.getByRole('button', { name: 'Atualizar agora' }).click();
  await expect(pergunta).toContainText('descarta o que não foi salvo');
  await page.keyboard.press('Escape');
  await expect(pergunta).toHaveCount(0);
  expect(await mesmaPagina(), 'Esc desiste: nada se perde').toBe(true);
  await aviso.getByRole('button', { name: 'Atualizar agora' }).click();
  await pergunta.getByRole('button', { name: 'Terminar antes' }).click();
  expect(await mesmaPagina(), 'recusou: nada se perde').toBe(true);
  await aviso.getByRole('button', { name: 'Atualizar agora' }).click();
  await pergunta.getByRole('button', { name: 'Atualizar mesmo assim' }).click();
  await expect.poll(() => mesmaPagina().catch(() => true), { message: 'aceitou: atualiza' }).toBe(false);
});

test('TDR-S14 comanda: valores pagos e pendentes, pedidos por senha, situação de cada item e resumo', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.configure({ barEnabled: true, kitchenItemsChargeAtLaunch: false, barItemsChargeAtLaunch: false });
    const { porcao, lata, agua, categoriaId } = t.catalog!;
    const caipirinha = await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome: 'Caipirinha QA', categoriaPdvId: categoriaId, precoUnit: 18, exigePreparo: true, estacaoPreparo: 'BAR', controlaEstoque: false }), 201, 'drinque');
    await t.owner.expect(t.owner.post('/api/operacao/caixa/abrir', { pontoVendaId: t.pointId, trocoInicial: 0, produtoIds: [porcao.id, lata.id, agua.id, caipirinha.id] }), 201, 'abrir caixa');
    const comanda = await t.openComanda(t.owner, [t.item('agua', 2)], { identificador: 'Vera' });
    id = comanda.id;
    const pedir = (itens: unknown[]) => t.owner.expect(t.owner.post(`/api/operacao/comandas/${id}/pedidos`, { itens, idempotencyKey: randomUUID() }), 201, 'pedido');
    await pedir([t.item('lata')]);
    await pedir([t.porcaoItem(1), t.item('agua')]);
    await pedir([{ produtoId: caipirinha.id, quantidade: 1 }]);
    const atual = await t.comanda(t.owner, id);
    const itens = atual.pedidos.flatMap((pedido: { itens: Array<{ id: string; produtoId: string }> }) => pedido.itens);
    await t.owner.expect(t.owner.delete(`/api/operacao/comandas/${id}/itens/${itens.find((item: { produtoId: string }) => item.produtoId === lata.id).id}`, { motivo: 'Lançado por engano' }), 200, 'cancelar lata');
    // Porção entregue e depois cancelada: a linha continua na comanda, mas não conta no resumo.
    await pedir([t.porcaoItem(2)]);
    const entregue = (await t.comanda(t.owner, id)).pedidos.reduce((a: { numero: number }, b: { numero: number }) => (a.numero > b.numero ? a : b));
    await t.advanceKitchen(t.owner, entregue.id, ['EM_PREPARO', 'PRONTO', 'ENTREGUE']);
    await t.owner.expect(t.owner.delete(`/api/operacao/comandas/${id}/itens/${entregue.itens[0].id}`, { quantidade: 2, quantidadeEsperada: 2, motivo: 'Cliente devolveu', tratamentoEstoque: 'PREPARADO_ENTREGUE_OU_PERDIDO', idempotencyKey: randomUUID() }), 200, 'cancelar entregue');
    await t.owner.expect(t.owner.post(`/api/operacao/comandas/${id}/pagar-itens`, { itens: [{ itemId: comanda.pedidos[0].itens[0].id, quantidade: 1 }], pagamentos: [{ forma: 'PIX', valor: 5 }], idempotencyKey: randomUUID() }), 200, 'pagar uma água');
  } });
  await page.goto(`/operacao/comandas/${id}`);
  const pago = page.getByTestId('comanda-pago-falta');
  await expect(pago).toContainText(reais(5));
  await expect(pago, '3 águas, uma paga; cozinha e bar ainda não contam').toContainText(reais(10));
  await expect(page.getByText(/^Pendente na cozinha/)).toContainText(reais(30));
  await expect(page.getByText(/^Pendente no bar/)).toContainText(reais(18));
  const senhas = (await page.getByText(/^Senha \d+$/).allTextContents()).map((texto) => Number(texto.replace(/\D/g, '')));
  expect(senhas.length).toBeGreaterThanOrEqual(3);
  expect(senhas, 'a senha mais nova primeiro').toEqual([...senhas].sort((a, b) => b - a));
  await expect(page.getByText('1 de 2 pago')).toBeVisible();
  // Porção e água lançadas juntas viram duas senhas: a da cozinha espera, a do balcão já nasce entregue.
  const pedido = (senha: number) => page.getByText(`Senha ${senha}`, { exact: true }).locator('xpath=ancestor::section[1]');
  const daPorcao = senhas.find((senha) => senha === senhas.at(-1)! + 3)!;
  await expect(pedido(daPorcao)).toContainText('Na fila');
  await expect(pedido(daPorcao)).toContainText(/Porção QA.*Pendente/);
  await expect(pedido(daPorcao - 1)).toContainText('Entregue');
  await expect(pedido(daPorcao - 1)).toContainText('Água QA');
  await page.getByRole('button', { name: /^Resumo/ }).click();
  const linhas = page.getByRole('main').getByRole('listitem');
  await expect(linhas, 'só a água: o cancelado sai e o preparo ainda não é cobrado').toHaveCount(1);
  await expect(linhas.first()).toContainText('3x');
  await expect(linhas.first()).toContainText(reais(15));
});

test('TDR-S15 ordem da lista: a servir primeiro, depois a mais recente; com mesas, a ordem do salão', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const alerta = await tenant.owner.expect(tenant.owner.get('/api/cervejaria/configuracao-portal-alerta-balcao'), 200, 'categorias');
  await tenant.owner.expect(tenant.owner.put('/api/cervejaria/configuracao-portal-alerta-balcao', { categoriasAlertaBalcao: alerta.categorias }), 200, 'ligar aviso');
  const portal = `/api/public/cervejarias/${tenant.slug}/pontos-venda/${tenant.pointId}`;
  const visitante = await ops.anonymous('cliente');
  await visitante.expect(visitante.post(`${portal}/comandas`, { nome: 'Portal Pede', telefone: '11987650099' }), 201, 'abrir');
  await visitante.expect(visitante.post(`${portal}/comanda/pedidos`, { itens: [tenant.item('agua')] }), 201, 'pedir');
  await tenant.openComanda(tenant.owner, [tenant.item('agua')], { identificador: 'Primeira' });
  await page.waitForTimeout(50);
  await tenant.openComanda(tenant.owner, [tenant.item('agua')], { identificador: 'Segunda' });
  await page.goto('/operacao/comandas');
  const nomes = page.getByRole('heading', { level: 3 });
  await expect(nomes).toHaveText([/Portal Pede/, /Segunda/, /Primeira/]);
  await tenant.openComanda(tenant.owner, [tenant.item('agua')], { tipo: 'MESA', identificador: '5' });
  await tenant.openComanda(tenant.owner, [tenant.item('agua')], { tipo: 'MESA', identificador: '2' });
  await tenant.configure({ quantidadeMesas: 3 });
  await page.reload();
  await expect(nomes, 'a mesa 5 está acima do limite, mas continua ocupada').toHaveText([/Mesa 1$/, /Mesa 2$/, /Mesa 3$/, /Mesa 5$/]);
});

test('TDR-S16 a linha única acompanha o desconto; a dividida não muda sozinha', async ({ ops, page }) => {
  let id = '';
  await donoNaOperacao(ops, page, { antes: async (t) => { id = (await t.openComanda(t.owner, [t.item('agua', 20)], { identificador: 'Igor' })).id; } });
  await page.goto(`/operacao/comandas/${id}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  const cobrar = page.getByRole('dialog');
  const valores = cobrar.locator('input[placeholder="R$ 0,00"]:not([id])');
  const desconto = cobrar.locator('input[placeholder="R$ 0,00"][id]');
  await expect(valores.first()).toHaveValue(/100,00/);
  await desconto.fill('10,00');
  await expect(valores.first(), 'acompanha o total').toHaveValue(/90,00/);
  await valores.first().fill('40,00');
  await cobrar.getByRole('button', { name: '+ Dividir pagamento' }).click();
  await valores.nth(1).fill('50,00');
  await desconto.fill('20,00');
  await expect(cobrar.getByText(/^Excedeu/)).toContainText(reais(10));
  await expect(valores.first()).toHaveValue(/40,00/);
  await expect(valores.nth(1)).toHaveValue(/50,00/);
});

test('TDR-S17 as abas de itens seguem a ordem que a empresa salvou', async ({ ops, page }) => {
  let id = '';
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    const doces = await t.owner.expect(t.owner.post('/api/operacao/produtos/categorias', { nome: 'Doces QA' }), 201, 'categoria');
    const pudim = await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome: 'Pudim QA', categoriaPdvId: doces.id, precoUnit: 9, controlaEstoque: false }), 201, 'pudim');
    await t.owner.expect(t.owner.post('/api/operacao/caixa/abrir', { pontoVendaId: t.pointId, trocoInicial: 0, produtoIds: [t.catalog!.agua.id, pudim.id] }), 201, 'abrir caixa');
    id = (await t.openComanda(t.owner, [], { identificador: 'Lara' })).id;
  } });
  const { ordem } = await tenant.owner.expect(tenant.owner.get('/api/operacao/produtos/categorias'), 200, 'ordem') as { ordem: string[] };
  const outras = ordem.filter((nome) => nome !== 'Doces QA');
  const cardapio = outras.find((nome) => nome.startsWith('Cardápio'))!;
  for (const salva of [['Doces QA', ...outras], [...outras, 'Doces QA']]) {
    await tenant.owner.expect(tenant.owner.put('/api/operacao/produtos/categorias/ordem', { ordem: salva }), 200, 'salvar ordem');
    await page.goto(`/operacao/comandas/${id}`);
    await page.getByRole('button', { name: '+ Itens' }).click();
    const abas = page.getByRole('dialog', { name: 'Adicionar item' }).getByRole('button', { name: /^(Doces QA|Cardápio .*)$/ });
    await expect(abas).toHaveText(salva.filter((nome) => nome === 'Doces QA' || nome === cardapio));
  }
});

test('TDR-X01 pagar juntas recusado explica o motivo na própria janela', async ({ ops, page, evidence }) => {
  let primeira = '';
  await donoNaOperacao(ops, page, { antes: async (t) => {
    primeira = (await t.openComanda(t.owner, [t.item('lata')], { identificador: 'Cheia' })).id;
    await t.openComanda(t.owner, [t.item('porcao')], { identificador: 'Fogo' });
  } });
  await evidence.checkpoint();
  const envios = escritas(page, 'fechar-grupo');
  await page.goto(`/operacao/comandas/${primeira}`);
  await page.getByRole('button', { name: /^Fechar Comanda/ }).click();
  await page.getByRole('button', { name: 'Selecionar comandas' }).click();
  await cartao(page, /Fogo/).getByRole('button').first().click();
  await page.getByRole('button', { name: /^Pagar juntas \(2\)/ }).click();
  await pagarPelaTela(page);
  await expect.poll(() => envios.length).toBe(1);
  await expect(page.getByRole('dialog')).toContainText(/preparo|cozinha/i, { timeout: 3_000 });
});
