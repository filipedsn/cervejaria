/**
 * Fotos do manual do usuário (Configurações > Ajuda), com uma empresa de exemplo.
 * Grava em artifacts/galeria/<pasta>; `node scripts/qa/fotos-do-manual.mjs` converte e copia para o app as que o texto usa.
 *
 *   GALERIA_PASTA=manual npm run qa:galeria -- --project=galeria-celular --grep "fotos do manual"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, todayIso } from '../release/support/ops';
import { donoNaOperacao, janela } from '../release/telas/apoio';

const PASTA = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'manual');

test('fotos do manual', async ({ ops, page, evidence }, info) => {
  test.skip(info.project.name !== 'galeria-celular', 'O manual usa fotos do celular.');
  test.setTimeout(1_200_000);
  evidence.allowConsole(/.*/);
  await mkdir(PASTA, { recursive: true });
  const textos: string[] = [];
  const faltou: string[] = [];
  const tirar = async (nome: string, abrir: () => Promise<unknown>, tela = page) => {
    try {
      await abrir();
      await tela.waitForTimeout(400);
      // Os e-mails do teste são longos e aleatórios: na foto entram os da empresa de exemplo.
      await tela.evaluate(() => {
        const textos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (textos.nextNode()) {
          const no = textos.currentNode;
          if (no.nodeValue?.includes('Rafael QA')) no.nodeValue = no.nodeValue.replace('Rafael QA', 'Rafael Costa');
          if (no.nodeValue === 'RQ') no.nodeValue = 'RC';
          if (no.nodeValue?.includes('@example.invalid')) no.nodeValue = no.nodeValue.replace(/\S+@example\.invalid/g, (email) => (email.startsWith('owner') ? 'marta@exemplo.com' : 'rafael@exemplo.com'));
        }
      });
      await tela.screenshot({ path: path.join(PASTA, `${nome}.png`), animations: 'disabled' });
      textos.push(`##### ${nome}\n${await tela.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role=dialog],[role=alertdialog],dialog[open]')].at(-1)?.innerText ?? document.body.innerText)}`);
    } catch (erro) { faltou.push(`${nome}: ${String(erro).split('\n')[0]}`); }
  };
  const ir = (rota: string) => page.goto(rota, { waitUntil: 'networkidle' });
  const botao = (nome: string | RegExp) => page.getByRole('button', { name: nome }).filter({ visible: true }).first().click({ timeout: 5_000 });

  await tirar('entrar', () => ir('/login'));
  await tirar('recuperar-senha', () => ir('/forgot-password'));

  const admin = await ops.admin();
  let turno = ''; let mesa = ''; let conta = ''; let combo = ''; let endereco = '';
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    const dono = t.owner;
    const empresa = await admin.ctx.fetch(`/api/admin/cervejarias/${t.id}`, { method: 'PATCH', multipart: { cervejariaNome: 'Bar do Porto', donoNome: 'Marta Reis', donoEmail: t.ownerEmail } });
    if (!empresa.ok()) throw new Error(`nome da empresa: ${empresa.status()} ${await empresa.text()}`);
    endereco = (await empresa.json()).slug;
    await t.configure({ barEnabled: true, whatsappPedidoProntoEnabled: true, whatsappPedidoProntoNaCozinha: true });
    const c = t.catalog!;
    const nomear = (id: string, nome: string) => dono.expect(dono.put(`/api/operacao/produtos/${id}`, { nome }), 200, nome);
    await nomear(c.chope.id, 'Chope Pilsen'); await nomear(c.porcao.id, 'Batata frita'); await nomear(c.lata.id, 'Refrigerante lata'); await nomear(c.agua.id, 'Água mineral'); await nomear(c.inativo.id, 'Suco de uva');
    await dono.expect(dono.post('/api/operacao/estoque/entrada', { pontoVendaId: t.pointId, produtoId: c.lata.id, quantidade: 38 }), 201, 'mais refrigerante');
    await dono.expect(dono.put(`/api/operacao/produtos/categorias/${c.categoriaId}`, { nome: 'Bebidas' }), 200, 'categoria');
    const porcoes = await dono.expect(dono.post('/api/operacao/produtos/categorias', { nome: 'Porções' }), 201, 'porções');
    await dono.put(`/api/operacao/produtos/${c.porcao.id}`, { categoriaPdvId: porcoes.id });
    await dono.put(`/api/operacao/produtos/opcionais/${c.opcional.id}`, { nome: 'Bacon', preco: 5 });
    const hamburguer = await dono.expect(dono.post('/api/operacao/produtos', { nome: 'Hambúrguer da casa', categoriaPdvId: porcoes.id, precoUnit: 32, tipo: 'COMIDA', exigePreparo: true, controlaEstoque: false }), 201, 'hambúrguer');
    const caipirinha = await dono.expect(dono.post('/api/operacao/produtos', { nome: 'Caipirinha', categoriaPdvId: c.categoriaId, precoUnit: 18, tipo: 'BEBIDA', exigePreparo: true, estacaoPreparo: 'BAR', controlaEstoque: false }), 201, 'caipirinha');
    const doCombo = await dono.expect(dono.post('/api/operacao/produtos', { nome: 'Combo da casa', categoriaPdvId: porcoes.id, combo: true }), 201, 'combo');
    combo = doCombo.id;
    await dono.expect(dono.put(`/api/operacao/produtos/${combo}/combo`, { grupos: [
      { nome: 'Lanche', minimo: 1, maximo: 1, opcoes: [{ produtoId: hamburguer.id, precoNoCombo: 28 }, { produtoId: c.porcao.id, precoNoCombo: 24 }] },
      { nome: 'Bebida', minimo: 1, maximo: 1, opcoes: [{ produtoId: c.lata.id, precoNoCombo: 6 }, { produtoId: c.agua.id, precoNoCombo: 4 }] },
    ] }), 200, 'composição');
    await dono.expect(dono.put(`/api/operacao/cardapios/${c.cardapioId}`, { nome: 'Cardápio de fim de semana', produtoIds: [c.chope.id, c.porcao.id, c.lata.id, c.agua.id, hamburguer.id, caipirinha.id, combo] }), 200, 'cardápio');
    const anterior = await t.openCash(); turno = anterior.id;
    for (const [nome, telefone, itens] of [
      ['Ana Souza', '11987650031', [t.chopeItem(500, 3), t.item('lata', 2)]], ['Bruno Lima', '11987650032', [t.chopeItem(300, 4), t.item('agua', 2)]], ['Carla Dias', '11987650033', [t.item('lata', 4)]],
    ] as const) {
      const comanda = await t.openComanda(dono, [...itens], { identificador: nome, clienteNome: nome, clienteTelefone: telefone });
      const { total } = await t.comanda(dono, comanda.id);
      await t.pay(dono, comanda.id, [{ forma: nome.startsWith('Bruno') ? 'DINHEIRO' : 'PIX', valor: total }]);
    }
    const divida = await t.openComanda(dono, [t.chopeItem(500, 2), t.item('lata')], { identificador: 'Paula Reis', clienteNome: 'Paula Reis', clienteTelefone: '11987650034' });
    await t.pay(dono, divida.id, [], true);
    await t.closeCash();
    const equipe = await t.staff('Rafael', ['command.read', 'command.operate', 'kitchen.read']);
    await dono.patch(`/api/usuarios/${equipe.userId}`, { nome: 'Rafael Costa' });
    for (const [nome, data, inicio, fim] of [['Noite do samba', todayIso(), '18:00', '23:00'], ['Feira da praça', todayIso(6), '16:00', '22:00']] as const) {
      await dono.post('/api/operacao/agenda/ocorrencias', { nome, data, horaInicio: inicio, horaFim: fim, local: 'Praça Central' });
    }
  } });

  await tirar('caixa-fechado', () => ir('/operacao/caixa'));
  await tirar('caixa-cardapio', async () => {
    await botao('Cardápio salvo');
    await page.getByRole('radiogroup', { name: 'Cardápio salvo' }).getByRole('radio').first().click({ timeout: 5_000 });
  });
  await page.keyboard.press('Escape');
  await tirar('comandas-caixa-fechado', () => ir('/operacao/comandas'));
  await tenant.openCash();
  const aviso = await tenant.owner.expect(tenant.owner.get('/api/cervejaria/configuracao-portal-alerta-balcao'), 200, 'categorias do aviso');
  await tenant.owner.put('/api/cervejaria/configuracao-portal-alerta-balcao', { categoriasAlertaBalcao: aviso.categorias });
  mesa = (await tenant.openComanda(tenant.owner, [tenant.chopeItem(500, 2), tenant.porcaoItem(1), tenant.item('agua', 2)], { identificador: 'Rui Prado', clienteNome: 'Rui Prado', clienteTelefone: '11987650035' })).id;
  conta = (await tenant.openComanda(tenant.owner, [tenant.item('lata', 3), tenant.item('agua')], { identificador: 'Bia Lima', clienteNome: 'Bia Lima', clienteTelefone: '11987650036' })).id;
  const varanda = (await tenant.openComanda(tenant.owner, [tenant.porcaoItem(2, { observacao: 'sem sal', paraViagem: true })], { identificador: 'Varanda' }));
  await tenant.advanceKitchen(tenant.owner, varanda.pedidos[0].id, ['EM_PREPARO']);
  const entregue = (await tenant.openComanda(tenant.owner, [tenant.chopeItem(300, 2)], { identificador: 'Balcão' })).id;

  const cliente = await page.context().browser()!.newContext({ ...info.project.use, baseURL: new URL(page.url()).origin });
  const celular = await cliente.newPage();
  celular.on('response', (r) => { if (r.status() >= 400) console.log(`portal ${r.status()} ${new URL(r.url()).pathname}`); });
  const tocar = (nome: string | RegExp) => celular.getByRole('button', { name: nome }).filter({ visible: true }).first().click({ timeout: 8_000 });
  await tirar('portal-abrir', async () => {
    await celular.goto(`/c/${endereco}/p/${tenant.pointId}`, { waitUntil: 'networkidle' });
    await celular.locator('#portal-pdv-telefone').fill('11987650031', { timeout: 15_000 });
    await celular.getByText('Telefone já cadastrado').waitFor({ timeout: 8_000 });
  }, celular);
  await tirar('portal-cardapio', async () => { await tocar('Abrir comanda'); await celular.getByText('Escolha seus itens').waitFor({ timeout: 8_000 }); }, celular);
  const daCategoria = async (categoria: string, produto: string) => {
    await celular.locator('.portal-pdv-categorias').getByRole('button', { name: categoria }).click({ timeout: 8_000 });
    await celular.locator('.portal-pdv-product').filter({ hasText: produto }).click({ timeout: 8_000 });
  };
  await tirar('portal-item', () => daCategoria('Porções', 'Batata frita'), celular);
  await tirar('portal-pedido', async () => { await tocar('Adicionar item'); await daCategoria('Bebidas', 'Água mineral'); await tocar('Adicionar item'); }, celular);
  await tirar('portal-conta', async () => { await tocar('Enviar pedido'); await celular.getByRole('button', { name: /^Pedidos \([01]\)$/ }).waitFor({ timeout: 8_000 }); await tocar('Resumo da conta'); }, celular);
  await cliente.close();

  await tirar('comandas', () => ir('/operacao/comandas'));
  await tirar('servir-portal', async () => { await ir('/operacao/comandas'); await page.getByRole('heading', { level: 3, name: /Ana Souza/ }).click({ timeout: 5_000 }); await page.getByText('Servir pedido do portal').waitFor({ timeout: 5_000 }); });
  await tirar('mais-telas', () => botao('Mais telas'));
  await tirar('conta', async () => { await ir('/operacao/comandas'); await botao('Abrir conta'); });
  await tirar('nova-comanda', async () => { await ir('/operacao/comandas/nova'); await page.getByPlaceholder('(11) 9 9999-9999').fill('11987650031'); await page.getByText('Cliente cadastrado').waitFor({ timeout: 5_000 }); });
  await tirar('comanda', () => ir(`/operacao/comandas/${mesa}`));
  await tirar('adicionar-itens', () => botao('+ Itens'));
  await tirar('adicionar-categoria', () => janela(page, 'Adicionar item').getByRole('button', { name: /^Porções/ }).click({ timeout: 5_000 }));
  await tirar('adicionar-produto', () => janela(page, 'Adicionar item').getByRole('button', { name: /^Batata frita/ }).click({ timeout: 5_000 }));
  await tirar('adicionar-combo', async () => { await ir(`/operacao/comandas/${mesa}`); await botao('+ Itens'); await janela(page, 'Adicionar item').getByRole('button', { name: /^Porções/ }).click({ timeout: 5_000 }); await janela(page, 'Adicionar item').getByRole('button', { name: /^Combo da casa/ }).click({ timeout: 5_000 }); });
  await tirar('resumo-conta', async () => { await ir(`/operacao/comandas/${conta}`); await botao('Resumo da conta'); });
  await tirar('cobrar', async () => { await ir(`/operacao/comandas/${conta}`); await botao(/^Fechar Comanda/); });
  await tirar('cobrar-dividir', async () => { await page.getByLabel('Valor recebido').first().fill('15,00'); await botao('+ Dividir pagamento'); });
  await tirar('cobrar-revisar', async () => { await ir(`/operacao/comandas/${conta}`); await botao(/^Fechar Comanda/); await botao(/^Revisar pagamento/); });
  await tirar('deixar-pendente', async () => { await ir(`/operacao/comandas/${conta}`); await botao(/^Fechar Comanda/); await botao('Deixar pendente'); });
  await tirar('pagar-itens', async () => { await ir(`/operacao/comandas/${conta}`); await botao('Pagar itens'); await botao('Pagar mais uma unidade de Refrigerante lata'); });
  await tirar('pagar-juntas', async () => { await ir(`/operacao/comandas/${conta}`); await botao(/^Fechar Comanda/); await botao('Selecionar comandas'); await page.getByRole('heading', { level: 3, name: /Balcão/ }).click({ timeout: 5_000 }); });
  await tirar('cancelar-item', async () => { await ir(`/operacao/comandas/${entregue}`); await page.getByRole('button', { name: 'Remover Chope Pilsen' }).filter({ visible: true }).first().click({ timeout: 5_000 }); });
  await tirar('venda-avulsa', async () => {
    await ir('/operacao/comandas/venda-avulsa'); await botao('+ Item');
    await janela(page, 'Adicionar item').getByRole('button', { name: /^Bebidas/ }).click({ timeout: 5_000 });
    await janela(page, 'Adicionar item').getByRole('button', { name: /^Refrigerante lata/ }).click({ timeout: 5_000 });
    await botao('Adicionar item'); await botao('Adicionar à venda');
  });
  await tirar('montagem-chope', async () => { await ir('/operacao/comandas'); await botao('Montagem de chope nas Taps'); });
  await tirar('qr-code', async () => { await ir('/operacao/comandas'); await botao(/QR/i); });

  await tirar('cozinha', () => ir('/operacao/cozinha'));
  await tirar('cozinha-cancelar', async () => { await page.getByRole('button', { name: 'Cancelar pedido' }).filter({ visible: true }).first().click({ timeout: 5_000 }); await page.getByRole('dialog').waitFor({ timeout: 5_000 }); });
  await tirar('caixa-painel', async () => { await ir('/operacao/comandas'); await botao('Mostrar painel do caixa'); });
  await tirar('caixa-aberto', () => ir('/operacao/caixa'));
  await tirar('caixa-acoes', () => page.locator('[data-audit="operacao-caixa-fechar"]').evaluate((e) => e.scrollIntoView({ block: 'center' })));
  await tirar('sangria', async () => { await ir('/operacao/caixa'); await botao(/Sangria/i); });
  await tirar('contas-pendentes', () => ir('/operacao/contas-pendentes'));
  await tirar('receber-pendente', () => botao(/^Receber/));
  await tirar('estoque', () => ir('/operacao/estoque'));
  await tirar('estoque-repor', () => botao(/repor|entrada/i));
  await tirar('estoque-ajustar', async () => { await ir('/operacao/estoque'); await botao('Ajustar'); });
  await tirar('catalogo', () => ir('/operacao/catalogo'));
  await tirar('produto-novo', () => botao('+ Produto'));
  await tirar('produto-preparo', () => page.getByRole('dialog').last().getByText(/preparo/i).first().evaluate((e) => e.scrollIntoView({ block: 'start' })));
  await tirar('opcionais', async () => { await ir('/operacao/catalogo'); await botao('Opcionais'); });
  await tirar('combo', async () => { await ir('/operacao/catalogo'); await botao('Composição'); });
  await tirar('cardapios', async () => { await ir('/operacao/catalogo'); await botao(/^Cardápios/); });
  await tirar('cardapio-editar', () => botao(/^Editar/));
  await tirar('categorias', async () => { await ir('/operacao/catalogo'); await botao('Categorias'); });
  await tirar('clientes', () => ir('/clientes'));
  await tirar('cliente', () => page.getByRole('link', { name: /Ana Souza/ }).first().click({ timeout: 5_000 }));
  await tirar('agenda', () => ir('/operacao/agenda'));
  await tirar('agendamento-novo', () => botao('+ Novo agendamento'));
  await tirar('quadro', () => ir('/operacao/dashboard'));
  await tirar('quadro-produtos', () => page.getByRole('tab', { name: 'Produtos' }).click({ timeout: 5_000 }));
  await tirar('turno', () => ir(`/operacao/turnos/${turno}`));
  await tirar('turno-comanda', () => botao('Ver detalhes'));

  await tirar('equipe', () => ir('/operacao/configuracoes/equipe'));
  await tirar('equipe-acessos', async () => { await botao(/^Gerenciar acessos de/); await page.getByText('Atendimento', { exact: false }).last().click({ timeout: 5_000 }); });
  await tirar('equipe-novo', async () => { await ir('/operacao/configuracoes/equipe'); await botao('+ Novo Atendente'); });
  await tirar('ajustes', () => ir('/operacao/configuracoes/pdv'));
  for (const [nome, grupo] of [['ajustes-recursos', 'Recursos do PDV'], ['ajustes-atendimento', 'Atendimento e comandas'], ['ajustes-tela-comandas', 'Tela de comandas'], ['ajustes-cozinha', 'Cozinha'], ['ajustes-avisos', 'Pagamentos e notificações'], ['ajustes-portal', 'Portal do cliente'], ['ajustes-torneiras', 'Torneiras']] as const) {
    await tirar(nome, async () => { await ir('/operacao/configuracoes/pdv'); const alvo = page.locator('summary').filter({ hasText: grupo }).first(); await alvo.click({ timeout: 5_000 }); await page.waitForTimeout(500); await alvo.evaluate((e) => { e.scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); }); });
  }
  await tirar('aparencia', () => ir('/operacao/configuracoes/aparencia'));

  const etapas = ['RECEBIDO', 'EM_PREPARO', 'PRONTO', 'ENTREGUE'];
  for (const fila of ['cozinha', 'bar']) {
    for (const pedido of await tenant.owner.expect(tenant.owner.get(`/api/operacao/${fila}`), 200, fila) as Array<{ id: string; status: string }>) {
      for (let i = etapas.indexOf(pedido.status); i >= 0 && i < 3; i++) await tenant.owner.patch(`/api/operacao/${fila}/${pedido.id}/status`, { status: etapas[i + 1], expectedStatus: etapas[i] });
    }
  }
  const abertas = (await tenant.owner.expect(tenant.owner.get(`/api/operacao/comandas?pontoVendaId=${tenant.pointId}`), 200, 'comandas')) as Array<{ id: string }>;
  await tirar('recibo', async () => { await ir(`/operacao/comandas/${conta}`); await botao(/^Fechar Comanda/); await botao(/^Revisar pagamento/); await botao(/^Efetuar pagamento/); await page.getByRole('dialog', { name: 'Comanda Fechada' }).waitFor({ timeout: 5_000 }); });
  for (const { id } of abertas) { const atual = await tenant.comanda(tenant.owner, id); if (atual.status === 'ABERTA') await tenant.pay(tenant.owner, id, [{ forma: 'PIX', valor: atual.total }]); }
  await tirar('fechar-caixa', async () => { await ir('/operacao/caixa'); await botao('Fechar caixa'); });

  await writeFile(path.join(PASTA, 'textos.txt'), textos.join('\n\n'));
  console.log(`MANUAL ${textos.length} fotos; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
