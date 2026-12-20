/**
 * Galeria só do resumo do turno e do espelho da comanda, nos dois temas.
 *
 *   GALERIA_PASTA=turno npm run qa:galeria -- --grep "galeria do turno"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, test } from '../release/support/ops';
import { donoNaOperacao } from '../release/telas/apoio';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');

test('galeria do turno', async ({ ops, page, evidence }, info) => {
  test.setTimeout(300_000);
  evidence.allowConsole(/.*/);
  const fracos: Record<string, TextoFraco[]> = {};
  const faltou: string[] = [];
  let cheio = ''; let vazio = ''; let administrativo = ''; let aberto = '';
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    const o = t.owner;
    const mover = (tipo: string, valor: number, observacao: string) => o.expect(o.post('/api/operacao/caixa/movimentos', { pontoVendaId: t.pointId, tipo, valor, observacao }), 201, tipo);
    const pendurar = async (clienteNome: string, clienteTelefone: string, itens: unknown[]) => {
      const comanda = await t.openComanda(o, itens, { clienteNome, clienteTelefone, identificador: clienteNome });
      await t.pay(o, comanda.id, [], true);
      return comanda;
    };
    const receber = async (comandaId: string, forma: string, valor: number) => {
      const contas = await o.expect(o.get('/api/operacao/contas-pendentes'), 200, 'contas');
      const conta = contas.find((item: { comanda: { id: string } }) => item.comanda.id === comandaId);
      await o.expect(o.post(`/api/operacao/contas-pendentes/${conta.id}/pagamentos`, { pontoVendaId: t.pointId, pagamentos: [{ forma, valor }] }), 200, 'receber');
    };
    vazio = (await t.openCash()).id;
    const antiga = await pendurar('Paula Reis', '11987650012', [t.item('lata', 2)]);
    await t.closeCash();

    cheio = (await t.openCash()).id;
    await mover('SUPRIMENTO', 50, 'Troco para a noite');
    const rui = await t.openComanda(o, [t.chopeItem(500, 2), t.porcaoItem(2, { opcionais: [{ opcionalId: t.catalog!.opcional.id, quantidade: 1 }] }), t.item('agua')], { clienteNome: 'Rui Prado', clienteTelefone: '11987650013', identificador: 'Rui Prado' });
    const pedido = rui.pedidos.find((item: { itens: Array<{ produtoId: string }> }) => item.itens.some((linha) => linha.produtoId === t.catalog!.porcao.id));
    const porcao = pedido.itens.find((linha: { produtoId: string }) => linha.produtoId === t.catalog!.porcao.id);
    await t.advanceKitchen(o, pedido.id, ['EM_PREPARO', 'PRONTO', 'ENTREGUE']);
    await o.expect(o.delete(`/api/operacao/comandas/${rui.id}/itens/${porcao.id}`, { quantidade: 1, quantidadeEsperada: 2, motivo: 'Veio fria', tratamentoEstoque: 'PREPARADO_ENTREGUE_OU_PERDIDO', idempotencyKey: randomUUID() }), 200, 'cancelar uma');
    await o.expect(o.patch(`/api/operacao/comandas/${rui.id}/desconto`, { desconto: 6 }), 200, 'desconto');
    await o.expect(t.pay(o, rui.id, [{ forma: 'PIX', valor: 40 }, { forma: 'DINHEIRO', valor: 30 }]), 200, 'pagar');
    const balcao = await t.openComanda(o, [t.item('agua', 2), t.item('lata')], { identificador: 'Balcão' });
    await o.expect(t.pay(o, balcao.id, [{ forma: 'CARTAO_DEBITO', valor: 18 }]), 200, 'pagar');
    await o.expect(o.post('/api/operacao/vendas', { pontoVendaId: t.pointId, itens: [t.chopeItem(300, 2)], pagamentos: [{ forma: 'CARTAO_CREDITO', valor: 24 }] }), 201, 'avulsa');
    const desistiu = await t.openComanda(o, [], { identificador: 'Desistiu' });
    await o.expect(o.post(`/api/operacao/comandas/${desistiu.id}/cancelar`), 200, 'cancelar');
    const ana = await pendurar('Ana Souza', '11987650014', [t.item('lata', 3), t.chopeItem(700)]);
    const beto = await pendurar('Beto Lima', '11987650015', [t.chopeItem(500, 2)]);
    await receber(ana.id, 'PIX', 20);
    await receber(antiga.id, 'DINHEIRO', 16);
    await mover('SANGRIA', 60, 'Retirada para o cofre');
    const estado = (await t.cashState()).sessao;
    await t.closeCash(o, { contadoDinheiro: estado.gaveta.esperadoDinheiro - 5, contadoPix: estado.esperado.pix + 2 });

    administrativo = (await t.openCash()).id;
    await receber(beto.id, 'PIX', 10);
    const esquecida = await t.openComanda(o, [t.item('lata')], { identificador: 'Varanda' });
    await o.expect(t.pay(o, esquecida.id, [{ forma: 'PIX', valor: 8 }]), 200, 'pagar');
    await o.expect(o.post(`/api/operacao/caixa/sessoes/${administrativo}/encerramento-administrativo`, { motivo: 'Turno esquecido aberto' }), 200, 'encerrar');
    vazio = (await t.openCash()).id;
    await t.closeCash();
    aberto = (await t.openCash()).id;
  } });
  for (const tema of ['claro', 'escuro'] as const) {
    const pasta = path.join(RAIZ, info.project.name, tema);
    await mkdir(pasta, { recursive: true });
    const passo = async (nome: string, sessao: string, abrir: () => Promise<unknown> = async () => {}) => {
      try {
        await page.evaluate((escuro) => { if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme'); }, tema === 'escuro');
        await page.goto(`/operacao/turnos/${sessao}`, { waitUntil: 'networkidle' });
        await abrir();
        await page.waitForTimeout(300);
        const aberta = await page.getByRole('dialog').count();
        await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled', fullPage: !aberta });
        const achados = await page.evaluate(textosFracos);
        if (achados.length) fracos[`${tema} ${nome}`] = achados;
      } catch (erro) { faltou.push(`${tema} ${nome}: ${String(erro).split('\n')[0]}`); }
    };
    const filtro = (nome: RegExp) => page.getByRole('group', { name: 'Filtrar registros do turno' }).getByRole('button', { name: nome }).click();
    const detalhes = (area: string, texto: string) => page.getByTestId(area).locator('[data-command-id]').filter({ hasText: texto }).getByRole('button', { name: 'Ver detalhes' }).click();
    const fim = async () => { await page.getByRole('dialog').getByText('Pagamentos', { exact: true }).waitFor(); await rolar(); };
    const rolar = () => page.getByRole('dialog').locator('.overflow-y-auto').first().evaluate((corpo) => { corpo.scrollTop = corpo.scrollHeight; });
    await passo('01 resumo', cheio);
    await passo('02 canceladas', cheio, () => filtro(/^Canceladas/));
    await passo('03 espelho', cheio, () => detalhes('turno-comandas-lista', 'Rui Prado'));
    await passo('04 espelho fim', cheio, async () => { await detalhes('turno-comandas-lista', 'Rui Prado'); await fim(); });
    await passo('05 espelho cancelada', cheio, async () => { await filtro(/^Canceladas/); await detalhes('turno-comandas-lista', 'Desistiu'); });
    await passo('06 espelho de dívida', cheio, () => detalhes('turno-recebimentos-anteriores', 'Paula Reis'));
    await passo('07 administrativo', administrativo);
    await passo('08 sem movimento', vazio);
    await passo('09 turno aberto', aberto);
  }
  await writeFile(path.join(RAIZ, info.project.name, 'contraste.json'), JSON.stringify(fracos, null, 1));
  console.log(`GALERIA turno ${info.project.name}: ${Object.values(fracos).flat().length} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
