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
import { donoNaOperacao, janela } from '../release/telas/apoio';
import { test } from '../release/support/ops';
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
  await passo('40 novo produto', async () => { await ir('/operacao/catalogo'); await botao('+ Produto'); });
  await passo('41 categorias', async () => { await ir('/operacao/catalogo'); await botao(/categorias/i); });
  await passo('42 novo agendamento', async () => { await ir('/operacao/agenda'); await botao('+ Novo agendamento'); });
  await passo('43 conta', async () => { await ir('/operacao/comandas'); await botao('Abrir conta'); });
  if (page.viewportSize()!.width < 768) {
    await passo('53 mais telas', async () => { await ir('/operacao/comandas'); await botao('Mais telas'); });
    await passo('54 mais telas no estoque', async () => { await ir('/operacao/estoque'); await botao('Mais telas'); });
  }
  await passo('44 repor estoque', async () => { await ir('/operacao/estoque'); await botao(/entrada|repor/i); });
  await passo('45 excluir cliente', async () => { await ir(`/clientes/${avulso}`); await botao('Excluir'); });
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

  await writeFile(path.join(pasta, 'contraste.json'), JSON.stringify(fracos, null, 1));
  await writeFile(path.join(pasta, 'isoladas.json'), JSON.stringify(isoladas, null, 1));
  const total = Object.values(fracos).flat().length;
  console.log(`GALERIA ${info.project.name}: ${total} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
