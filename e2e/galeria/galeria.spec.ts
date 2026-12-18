/**
 * Fotografa as telas nos dois temas e mede o contraste de todo texto visível.
 * Serve para comparar antes e depois de uma mudança visual; não faz parte da bateria.
 *
 *   npm run qa:galeria                      grava em artifacts/galeria/atual
 *   GALERIA_PASTA=antes npm run qa:galeria  grava em artifacts/galeria/antes
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { donoNaOperacao, irPeloMenu, janela } from '../release/telas/apoio';
import { loginPage, test } from '../release/support/ops';
import { cores, textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');
const TEMAS = ['claro', 'escuro'] as const;

test('galeria das telas nos dois temas', async ({ ops, page, evidence }, info) => {
  test.setTimeout(600_000);
  evidence.allowConsole(/.*/);
  const pasta = path.join(RAIZ, info.project.name);
  const fracos: Record<string, TextoFraco[]> = {};
  const isoladas: Record<string, string[]> = {};
  const faltou: string[] = [];
  for (const tema of TEMAS) await mkdir(path.join(pasta, tema), { recursive: true });

  const usarTema = (alvo: Page, tema: (typeof TEMAS)[number]) => alvo.evaluate((escuro) => {
    if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme');
    if (escuro) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = escuro ? 'dark' : 'light';
  }, tema === 'escuro');
  const fotografar = async (nome: string, { alvo = page, propria = false } = {}) => {
    for (const tema of TEMAS) {
      await usarTema(alvo, tema);
      await alvo.waitForTimeout(250);
      await alvo.screenshot({ path: path.join(pasta, tema, `${nome}.png`), animations: 'disabled' });
      if (propria) isoladas[`${nome} · ${tema}`] = await alvo.evaluate(cores);
      else { const achados = await alvo.evaluate(textosFracos); if (achados.length) fracos[`${nome} · ${tema}`] = achados; }
    }
  };
  /** Um passo que não existe nesta largura ou muda de nome não derruba a galeria: fica anotado. */
  const passo = async (nome: string, abrir: () => Promise<unknown>, opcoes = {}) => {
    try { await abrir(); await page.waitForTimeout(300); await fotografar(nome, opcoes); } catch (erro) { faltou.push(`${nome}: ${String(erro).split('\n')[0]}`); }
  };
  const ir = (rota: string) => page.goto(rota, { waitUntil: 'networkidle' });
  const botao = (nome: string | RegExp) => page.getByRole('button', { name: nome }).first().click({ timeout: 5_000 });

  // Login e portal têm paleta própria.
  await passo('00 login', () => ir('/login'), { propria: true });
  await passo('00 recuperar senha', () => ir('/forgot-password'), { propria: true });
  await passo('00 login recusado', async () => {
    await ir('/login');
    await page.getByLabel('E-mail').fill('ninguem@example.invalid');
    await page.locator('#password').fill('senha-errada');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByRole('alert').waitFor({ timeout: 5_000 });
  }, { propria: true });
  await passo('00 empresa desativada', async () => {
    await ir('/login');
    await page.evaluate(() => sessionStorage.setItem('authLoginNotice', 'Cervejaria desativada. Entre em contato com o administrador do sistema.'));
    await ir('/login');
  }, { propria: true });
  await passo('00 link de recuperação enviado', async () => {
    await ir('/forgot-password');
    await page.getByLabel('E-mail').fill('ninguem@example.invalid');
    await botao('Enviar link');
    await page.getByRole('status').waitFor({ timeout: 5_000 });
  }, { propria: true });
  await passo('00 nova senha com link vencido', async () => {
    await ir('/reset-password?token=vencido');
    await page.getByLabel('Nova senha').fill('nova-senha-1');
    await page.getByLabel('Confirmar senha').fill('nova-senha-1');
    await botao('Redefinir senha');
    await page.getByRole('alert').waitFor({ timeout: 5_000 });
  }, { propria: true });

  let mesa = ''; let entregue = ''; let vazia = ''; let cobravel = ''; let turno = ''; let avulso = ''; let clienteId = '';
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.configure({ barEnabled: true });
    const drinque = await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome: 'Caipirinha QA', categoriaPdvId: t.catalog!.categoriaId, precoUnit: 18, exigePreparo: true, estacaoPreparo: 'BAR', controlaEstoque: false }), 201, 'drinque');
    await t.owner.expect(t.owner.put(`/api/operacao/cardapios/${t.catalog!.cardapioId}`, { nome: 'Cardápio QA', produtoIds: [t.catalog!.chope.id, t.catalog!.porcao.id, t.catalog!.lata.id, t.catalog!.agua.id, drinque.id] }), 200, 'cardápio com drinque');
    const antigo = await t.openCash();
    turno = antigo.id;
    const divida = await t.openComanda(t.owner, [t.item('lata', 2)], { clienteNome: 'Paula Reis', clienteTelefone: '11987650012' });
    await t.pay(t.owner, divida.id, [], true);
    const paga = await t.openComanda(t.owner, [t.item('agua', 2), t.item('lata')], { identificador: 'Balcão' });
    await t.pay(t.owner, paga.id, [{ forma: 'PIX', valor: 10 }, { forma: 'DINHEIRO', valor: 8 }]);
    await t.closeCash();
    await t.openCash();
    mesa = (await t.openComanda(t.owner, [t.chopeItem(500), t.porcaoItem(2), t.item('agua', 2), { produtoId: drinque.id, quantidade: 1 }], { clienteNome: 'Rui Prado', clienteTelefone: '11987650013' })).id;
    const pronta = await t.openComanda(t.owner, [t.porcaoItem(1), t.item('lata')], { identificador: 'Varanda' });
    entregue = pronta.id;
    const [pedido] = (await t.kitchenOrders(t.owner)).filter((item: any) => item.comandaId === pronta.id || item.comanda?.id === pronta.id);
    if (pedido) await t.advanceKitchen(t.owner, pedido.id, ['EM_PREPARO', 'PRONTO']);
    vazia = (await t.openComanda(t.owner, [], { identificador: 'Vazia' })).id;
    cobravel = (await t.openComanda(t.owner, [t.item('lata', 3), t.item('agua')], { clienteNome: 'Ana Souza', clienteTelefone: '11987650014' })).id;
    avulso = (await t.owner.expect(t.owner.post('/api/clientes', { nome: 'Cliente sem conta', telefone: '11987650015' }), 201, 'cliente')).id;
    const clientes = await t.owner.get('/api/clientes');
    clienteId = (Array.isArray(clientes.body) ? clientes.body : clientes.body?.clientes ?? clientes.body?.items ?? [])[0]?.id ?? '';
  } });

  for (const [nome, rota] of [
    ['01 comandas', '/operacao/comandas'], ['02 nova comanda', '/operacao/comandas/nova'], ['03 comanda aberta', `/operacao/comandas/${mesa}`],
    ['04 comanda pronta', `/operacao/comandas/${entregue}`], ['05 comanda vazia', `/operacao/comandas/${vazia}`], ['06 venda avulsa', '/operacao/comandas/venda-avulsa'],
    ['07 caixa', '/operacao/caixa'], ['08 contas pendentes', '/operacao/contas-pendentes'], ['09 cozinha', '/operacao/cozinha'], ['10 bar', '/operacao/bar'],
    ['11 estoque', '/operacao/estoque'], ['12 cardápio', '/operacao/catalogo'], ['13 agenda', '/operacao/agenda'], ['14 quadro', '/operacao/dashboard'],
    ['15 turno', `/operacao/turnos/${turno}`], ['16 clientes', '/clientes'], ['17 cliente', `/clientes/${clienteId}`], ['18 cliente novo', '/clientes/novo'],
    ['19 equipe', '/operacao/configuracoes/equipe'], ['20 ponto de venda', '/operacao/configuracoes/operacao'], ['21 aparência', '/operacao/configuracoes/aparencia'],
    ['22 ranking', '/operacao/ranking'],
  ] as const) await passo(nome, () => ir(rota));

  await passo('30 adicionar itens', async () => { await ir(`/operacao/comandas/${mesa}`); await botao('+ Itens'); });
  await passo('31 escolher categoria', () => janela(page, 'Adicionar item').getByRole('button', { name: /^Cardápio/ }).click());
  await passo('32 produto', () => janela(page, 'Adicionar item').getByRole('button', { name: /^Porção QA/ }).click());
  await passo('33 cobrar', async () => { await ir(`/operacao/comandas/${cobravel}`); await botao(/^Fechar Comanda/); });
  await passo('34 revisar pagamento', () => botao(/^Revisar pagamento/));
  await passo('35 pagar itens', async () => { await ir(`/operacao/comandas/${cobravel}`); await botao('Pagar itens'); });
  await passo('39 sangria', async () => { await ir('/operacao/caixa'); await botao(/Sangria/i); });
  await passo('67 sangria sem valor', () => page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click({ timeout: 5_000 }));
  await tenant.owner.post('/api/operacao/caixa/movimentos', { pontoVendaId: tenant.pointId, tipo: 'SANGRIA', valor: 20, observacao: 'Depósito no cofre' });
  await tenant.owner.post('/api/operacao/caixa/movimentos', { pontoVendaId: tenant.pointId, tipo: 'SUPRIMENTO', valor: 10 });
  await passo('67 caixa com movimentos', () => ir('/operacao/caixa'));
  await passo('67 caixa ações', () => page.locator('[data-audit="operacao-caixa-fechar"]').scrollIntoViewIfNeeded({ timeout: 5_000 }));
  await passo('40 novo produto', async () => { await ir('/operacao/catalogo'); await botao('+ Produto'); });
  await passo('68 produto sem preço', async () => {
    const novo = page.getByRole('dialog').last();
    await novo.getByLabel('Nome', { exact: true }).fill('Suco QA', { timeout: 5_000 });
    await novo.getByRole('group', { name: 'Categoria do produto' }).getByRole('button', { name: /^Cardápio/ }).click({ timeout: 5_000 });
    await novo.getByRole('button', { name: 'Salvar', exact: true }).click({ timeout: 5_000 });
    await novo.getByRole('alert').waitFor({ timeout: 5_000 });
  });
  await passo('41 categorias', async () => { await ir('/operacao/catalogo'); await botao(/categorias/i); });
  await passo('42 novo agendamento', async () => { await ir('/operacao/agenda'); await botao('+ Novo agendamento'); });
  await passo('43 conta', async () => { await ir('/operacao/comandas'); await botao('Abrir conta'); });
  if (page.viewportSize()!.width < 768) {
    await passo('53 mais telas', async () => { await ir('/operacao/comandas'); await botao('Mais telas'); });
    await passo('54 mais telas no estoque', async () => { await ir('/operacao/estoque'); await botao('Mais telas'); });
  }
  await passo('44 repor estoque', async () => { await ir('/operacao/estoque'); await botao(/entrada|repor/i); });
  await passo('68 repor com quantidade', () => page.getByRole('dialog').last().getByRole('textbox').first().fill('12', { timeout: 5_000 }));
  await passo('68 saída de estoque', async () => { await ir('/operacao/estoque'); await page.getByRole('button', { name: 'Saída', exact: true }).first().click({ timeout: 5_000 }); });
  await passo('68 ajustar estoque', async () => { await ir('/operacao/estoque'); await page.getByRole('button', { name: 'Ajustar', exact: true }).first().click({ timeout: 5_000 }); });
  await passo('45 excluir cliente', async () => { await ir(`/clientes/${avulso}`); await botao('Excluir'); });
  await passo('69 ficha com ações', async () => { await ir(`/clientes/${avulso}`); await page.getByRole('button', { name: 'Excluir', exact: true }).evaluate((e) => e.scrollIntoView({ block: 'center' })); });
  await passo('69 unir clientes', async () => { await ir(`/clientes/${avulso}`); await botao('Unir'); });
  await passo('69 anonimizar cliente', async () => { await ir(`/clientes/${avulso}`); await botao('Anonimizar'); });
  await passo('69 contas pendentes ações', async () => { await ir('/operacao/contas-pendentes'); await page.getByRole('button', { name: 'Enviar cobrança' }).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); });
  await passo('46 QR Code', async () => { await ir('/operacao/comandas'); await botao(/QR/i); });
  await passo('47 espelho', async () => { await ir(`/operacao/turnos/${turno}`); await botao('Ver detalhes'); });
  await passo('48 produtos do quadro', async () => { await ir('/operacao/dashboard'); await page.getByRole('tab', { name: 'Produtos' }).click({ timeout: 5_000 }); });
  await passo('50 novo atendente', async () => { await ir('/operacao/configuracoes/equipe'); await botao('+ Novo Atendente'); });
  await passo('51 descartar cadastro', async () => {
    await janela(page, 'Novo Atendente').getByLabel('Nome', { exact: true }).fill('Bia');
    await page.keyboard.press('Escape');
    await page.getByRole('alertdialog').waitFor({ timeout: 5_000 });
  });
  await passo('52 versão nova', async () => {
    await ir(`/operacao/comandas/${cobravel}`);
    await botao(/^Fechar Comanda/);
    await page.evaluate(() => { for (let i = 0; i < 2; i += 1) navigator.serviceWorker.dispatchEvent(new Event('controllerchange')); });
    await page.getByTestId('pwa-update-banner').waitFor({ timeout: 5_000 });
    await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).click({ timeout: 5_000 });
  });
  await passo('49 sem internet', async () => { await ir('/operacao/comandas'); await page.context().setOffline(true); });
  await page.context().setOffline(false);
  await passo('70 sem acesso', () => ir('/operacao/sem-acesso'));
  await passo('70 operação não carregou', async () => {
    await page.route('**/api/operacao/contexto', (rota) => rota.abort('failed'));
    await ir('/operacao/comandas');
    await page.getByTestId('contexto-indisponivel').waitFor({ timeout: 15_000 });
  });
  await page.unroute('**/api/operacao/contexto');
  await passo('70 tela com erro', async () => {
    await ir('/operacao/comandas');
    await page.context().route(/\/assets\/OperacaoAgendaPage-[^/]+\.js/, (rota) => rota.abort('failed'));
    await irPeloMenu(page, 'Agenda');
    await page.getByText('Algo deu errado nesta tela.').waitFor({ timeout: 15_000 });
  });
  await page.context().unroute(/\/assets\/OperacaoAgendaPage-[^/]+\.js/);

  // TV e portal ficam com as cores deles: aqui só se confere que nada mudou.
  await passo('60 TV da cozinha', () => ir('/operacao/cozinha/tv'), { propria: true });
  await passo('61 TV do bar', () => ir('/operacao/bar/tv'), { propria: true });
  await passo('62 TV do ranking', () => ir('/operacao/ranking/tv'), { propria: true });
  await passo('63 resumo na TV', async () => { await ir('/operacao/cozinha/tv'); await botao(/resumo/i); }, { propria: true });
  await passo('64 portal', () => ir(`/c/${tenant.slug}/p/${tenant.pointId}`), { propria: true });

  // O caixa só fecha sem comanda aberta nem pedido na cozinha.
  const etapas = ['RECEBIDO', 'EM_PREPARO', 'PRONTO', 'ENTREGUE'];
  for (const fila of ['cozinha', 'bar']) {
    const pedidos: Array<{ id: string; status: string }> = await tenant.owner.expect(tenant.owner.get(`/api/operacao/${fila}`), 200, fila);
    for (const pedido of pedidos) {
      for (let i = etapas.indexOf(pedido.status); i >= 0 && i < 3; i++) await tenant.owner.patch(`/api/operacao/${fila}/${pedido.id}/status`, { status: etapas[i + 1], expectedStatus: etapas[i] });
    }
  }
  for (const id of [mesa, entregue, cobravel]) await tenant.pay(tenant.owner, id, [{ forma: 'PIX', valor: (await tenant.comanda(tenant.owner, id)).total }]);
  await tenant.owner.post(`/api/operacao/comandas/${vazia}/cancelar`, {});
  await passo('37 fechar caixa', async () => { await ir('/operacao/caixa'); await botao('Fechar caixa'); });
  await passo('38 fechar caixa sem contar', () => botao('Confirmar fechamento'));
  await page.keyboard.press('Escape');
  await tenant.closeCash();
  await passo('67 caixa fechado', () => ir('/operacao/caixa'));
  await passo('67 confirmar abertura', async () => {
    await ir('/operacao/caixa');
    await botao('Cardápio salvo');
    await page.getByRole('radiogroup', { name: 'Cardápio salvo' }).getByRole('radio').first().click({ timeout: 5_000 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Abrir caixa', exact: true }).click({ timeout: 5_000 });
    await page.getByTestId('confirmar-abertura-caixa').waitFor({ timeout: 5_000 });
  });
  await passo('67 comandas com caixa fechado', () => ir('/operacao/comandas'));
  await tenant.openCash();

  // Comandas em situações que o começo da galeria não tem; ficam por último porque deixam comandas abertas.
  const alerta = await tenant.owner.expect(tenant.owner.get('/api/cervejaria/configuracao-portal-alerta-balcao'), 200, 'categorias do aviso');
  await tenant.owner.put('/api/cervejaria/configuracao-portal-alerta-balcao', { categoriasAlertaBalcao: alerta.categorias });
  const visitante = await ops.anonymous('cliente');
  const portal = `/api/public/cervejarias/${tenant.slug}/pontos-venda/${tenant.pointId}`;
  await visitante.expect(visitante.post(`${portal}/comandas`, { nome: 'Carla do Portal', telefone: '11987650016' }), 201, 'abrir no portal');
  await visitante.expect(visitante.post(`${portal}/comanda/pedidos`, { itens: [tenant.item('agua', 2)] }), 201, 'pedir no portal');
  await visitante.expect(visitante.post(`${portal}/comanda/solicitar-pagamento`), 200, 'pedir a conta');
  const parcial = await tenant.openComanda(tenant.owner, [tenant.item('agua', 3), tenant.porcaoItem(1)], { tipo: 'MESA', identificador: '2', clienteNome: 'Grupo da Ana Beatriz Cavalcanti', clienteTelefone: '11987650017' });
  const [agua] = parcial.pedidos.flatMap((pedido: any) => pedido.itens).filter((item: any) => item.quantidade === 3);
  await tenant.owner.post(`/api/operacao/comandas/${parcial.id}/pagar-itens`, { itens: [{ itemId: agua.id, quantidade: 1 }], pagamentos: [{ forma: 'PIX', valor: 5 }], idempotencyKey: crypto.randomUUID() });
  const longa = await tenant.openComanda(tenant.owner, [tenant.item('agua', 250)], { identificador: 'Aniversário da turma do escritório' });
  await passo('55 comandas a servir', () => ir('/operacao/comandas'));
  await passo('56 fim da lista', () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)));
  await passo('57 comanda do portal', async () => { await ir('/operacao/comandas'); await page.getByRole('heading', { level: 3, name: /Carla/ }).click({ timeout: 5_000 }); });
  await passo('58 comanda paga em parte', () => ir(`/operacao/comandas/${parcial.id}`));
  await passo('59 comanda pronta para fechar', () => ir(`/operacao/comandas/${longa.id}`));
  await passo('59 resumo da conta', () => botao('Resumo da conta'));
  await passo('59 comanda fechada', () => ir(`/operacao/comandas/${mesa}`));
  await passo('59 comandas fechadas', async () => { await ir('/operacao/comandas'); await botao(/^Fechadas/); });
  await passo('59 busca sem resultado', async () => { await ir('/operacao/comandas'); await page.getByPlaceholder(/Buscar nº/).fill('Mesa 19'); });
  await passo('59 nova comanda com cliente', async () => { await ir('/operacao/comandas/nova'); await page.getByPlaceholder('(11) 9 9999-9999').fill('11987650014'); await page.getByText('Cliente cadastrado').waitFor({ timeout: 5_000 }); });
  await passo('59 produtos escolhidos', async () => {
    await ir('/operacao/comandas/venda-avulsa');
    await botao('+ Item');
    for (const nome of [/^Água QA/, /^Lata QA/]) { await janela(page, 'Adicionar item').getByRole('button', { name: nome }).click({ timeout: 5_000 }); await botao('Adicionar item'); }
  });
  await passo('59 venda avulsa com itens', () => botao('Adicionar à venda'));
  // Cobrança: dividir, valor errado, pendência, recibo, pagar itens e pagar juntas.
  const conta = await tenant.openComanda(tenant.owner, [tenant.item('agua', 2), tenant.item('lata')], { clienteNome: 'Bia Lima', clienteTelefone: '11987650018' });
  const outra = await tenant.openComanda(tenant.owner, [tenant.item('agua', 3)], { identificador: 'Deck' });
  const valorRecebido = () => page.getByRole('dialog').getByLabel('Valor recebido');
  await passo('65 cobrar', async () => { await ir(`/operacao/comandas/${conta.id}`); await botao(/^Fechar Comanda/); });
  await passo('65 falta valor', () => valorRecebido().first().fill('1000'));
  await passo('65 cobrar dividido', () => botao('+ Dividir pagamento'));
  await passo('65 valor a mais', () => valorRecebido().first().fill('9000'));
  await passo('65 deixar pendente', async () => { await ir(`/operacao/comandas/${conta.id}`); await botao(/^Fechar Comanda/); await botao('Deixar pendente'); });
  await passo('65 recibo', async () => { await page.getByRole('button', { name: 'Voltar', exact: true }).click({ timeout: 5_000 }); await botao(/^Revisar pagamento/); await botao(/^Efetuar pagamento/); await page.getByRole('dialog', { name: 'Comanda Fechada' }).waitFor({ timeout: 5_000 }); });
  await passo('65 pagar itens escolhidos', async () => { await ir(`/operacao/comandas/${outra.id}`); await botao('Pagar itens'); await botao('Pagar mais uma unidade de Água QA'); });
  await passo('65 pagar juntas', async () => {
    await ir(`/operacao/comandas/${outra.id}`); await botao(/^Fechar Comanda/); await botao('Selecionar comandas');
    await page.getByRole('heading', { level: 3, name: /Aniversário/ }).click({ timeout: 5_000 });
  });
  await passo('65 pagar juntas cobrar', () => botao(/^Pagar juntas/));
  // Cozinha e bar: pedido completo, cada etapa, cancelamento pedido, fila vazia e a fila só para consulta.
  await tenant.configure({ whatsappPedidoProntoEnabled: true, whatsappPedidoProntoNaCozinha: true });
  const daPorcao = (comanda: any) => comanda.pedidos.find((pedido: any) => pedido.itens.some((item: any) => item.produtoId === tenant.catalog!.porcao.id));
  await tenant.openComanda(tenant.owner, [{ ...tenant.porcaoItem(2), observacao: 'sem cebola', paraViagem: true, opcionais: [{ opcionalId: tenant.catalog!.opcional.id, quantidade: 1 }] }], { identificador: 'Mesa 4' });
  const emPreparo = await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Balcão' });
  await tenant.advanceKitchen(tenant.owner, daPorcao(emPreparo).id, ['EM_PREPARO']);
  const pronto = await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { clienteNome: 'Lia Costa', clienteTelefone: '11987650019' });
  await tenant.advanceKitchen(tenant.owner, daPorcao(pronto).id, ['EM_PREPARO', 'PRONTO']);
  const desistiu = await tenant.openComanda(tenant.owner, [tenant.porcaoItem(1)], { identificador: 'Deck 2' });
  await tenant.owner.patch(`/api/operacao/cozinha/${daPorcao(desistiu).id}/status`, { status: 'CANCELAMENTO_PENDENTE', expectedStatus: 'RECEBIDO' });
  await passo('66 cozinha', () => ir('/operacao/cozinha'));
  await passo('66 pedir cancelamento', async () => {
    await ir('/operacao/cozinha');
    await page.getByRole('article').filter({ hasText: 'Mesa 4', visible: true }).first().getByRole('button', { name: 'Cancelar pedido' }).click({ timeout: 5_000 });
    await page.getByRole('dialog').waitFor({ timeout: 5_000 });
  });
  await passo('66 entregues hoje', async () => { await ir('/operacao/cozinha'); await botao('Entregues hoje'); });
  await passo('66 bar sem pedidos', () => ir('/operacao/bar'));
  const produtos: Array<{ id: string; nome: string }> = await tenant.owner.expect(tenant.owner.get('/api/operacao/produtos'), 200, 'produtos');
  const caipirinha = produtos.find((produto) => produto.nome === 'Caipirinha QA');
  if (caipirinha) await tenant.openComanda(tenant.owner, [{ produtoId: caipirinha.id, quantidade: 3 }], { identificador: 'Mesa 7' });
  await passo('66 bar', () => ir('/operacao/bar'));
  await tenant.configure({ quantidadeMesas: 5 });
  await passo('59 mesas', () => ir('/operacao/comandas'));
  await tenant.owner.patch('/api/cervejaria/operacao', { comandasColunaUnica: false });
  await passo('59 mesas em duas colunas', () => ir('/operacao/comandas'));
  await tenant.configure({ quantidadeMesas: 0 });
  await passo('59 duas colunas', () => ir('/operacao/comandas'));
  await tenant.owner.patch('/api/cervejaria/operacao', { comandasColunaUnica: true });

  // Por último, porque troca quem está logado: a fila só para consulta.
  const consulta = await tenant.staff('Consulta', ['bar.read']);
  await tenant.owner.put('/api/operacao/estoque/minimo', { pontoVendaId: tenant.pointId, produtoId: tenant.catalog!.porcao.id, estoqueMinimo: 25 });
  await tenant.owner.post('/api/operacao/estoque/ajuste', { pontoVendaId: tenant.pointId, produtoId: tenant.catalog!.lata.id, quantidadeNova: 0 });
  await passo('68 estoque baixo e esgotado', () => ir('/operacao/estoque'));
  await passo('66 fila só para consulta', async () => { await loginPage(page, consulta.email, consulta.senha); await ir('/operacao/bar'); });

  await writeFile(path.join(pasta, 'contraste.json'), JSON.stringify(fracos, null, 1));
  await writeFile(path.join(pasta, 'isoladas.json'), JSON.stringify(isoladas, null, 1));
  const total = Object.values(fracos).flat().length;
  console.log(`GALERIA ${info.project.name}: ${total} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
