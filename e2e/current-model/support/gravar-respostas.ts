import type { Evidence } from '../../release/support/fixtures';
import { ALL_PERMISSIONS, Ops, randomUUID, todayIso, uniquePhone, type Api } from '../../release/support/ops';
import { FormatosReais } from './formato-real';

/**
 * Passa um dia de operação no servidor descartável e guarda cada resposta.
 * Quanto mais variado o dia, mais exato o formato: campo que só aparece às vezes
 * (cliente, cancelamento, pagamento parcial) precisa aparecer aqui pelo menos uma vez.
 */
export async function gravarRespostasReais(): Promise<FormatosReais> {
  const formatos = new FormatosReais();
  const gravador = {
    recordApi: (item: Record<string, unknown>) => {
      if (item.responseBody === undefined) return;
      formatos.aprender({ metodo: String(item.method), caminho: String(item.url), status: Number(item.status), corpo: item.responseBody });
    },
    track: () => undefined,
  } as unknown as Evidence;
  const ops = new Ops(gravador);
  try {
    const tenant = await ops.tenant();
    const o = tenant.owner;
    const ok = <T = any>(chamada: ReturnType<Api['call']>, status: number, nome: string) => o.expect<T>(chamada as never, status, nome);
    const caixaUrl = `/api/operacao/caixa?pontoVendaId=${tenant.pointId}`;

    const consultasDaTela = async (api: Api) => {
      await api.get('/api/auth/me');
      await api.get('/api/operacao/contexto');
      await api.get('/api/onboarding/readiness');
    };
    // Empresa recém-criada: sem caixa, sem venda.
    await consultasDaTela(o);
    await ok(o.get(caixaUrl), 200, 'caixa fechado');

    const catalogo = await tenant.seedCatalog();
    await tenant.configure({ barEnabled: true, quantidadeMesas: 20 });
    const drink = await ok(o.post('/api/operacao/produtos', { nome: 'Caipirinha QA', categoriaPdvId: catalogo.categoriaId, tipo: 'BEBIDA', formato: 'OUTRO', precoUnit: 25, exigePreparo: true, estacaoPreparo: 'BAR', controlaEstoque: false }), 201, 'produto do bar');
    await ok(o.put(`/api/operacao/cardapios/${catalogo.cardapioId}`, { nome: 'Cardápio QA', produtoIds: [catalogo.chope.id, catalogo.porcao.id, catalogo.lata.id, catalogo.agua.id, drink.id] }), 200, 'cardápio com bar');

    const agenda = await ok(o.post('/api/operacao/agenda/agendas', { nome: 'Agenda QA', diaSemana: new Date().getDay(), horaInicio: '18:00', horaFim: '23:00', local: 'Salão', primeiraData: todayIso() }), 201, 'agenda');
    await ok(o.post(`/api/operacao/agenda/agendas/${agenda.id}/retomar`, { requestId: randomUUID(), aPartirDe: todayIso() }), 200, 'ativar agenda');
    await ok(o.post('/api/operacao/agenda/ocorrencias', { nome: 'Evento avulso QA', data: todayIso(2), horaInicio: '19:00', horaFim: '22:00' }), 201, 'ocorrência avulsa');

    await tenant.openCash();
    for (const [tipo, valor] of [['SUPRIMENTO', 50], ['SANGRIA', 30]] as const) {
      await ok(o.post('/api/operacao/caixa/movimentos', { pontoVendaId: tenant.pointId, tipo, valor, observacao: `${tipo} QA` }), 201, tipo);
    }

    const cliente = await ok(o.post('/api/clientes', { nome: 'Cliente Formato Qa', telefone: uniquePhone(), email: 'cliente-formato@example.invalid' }), 201, 'cliente');
    const pago = (valor: number) => [{ forma: 'PIX', valor }];
    const doProduto = (comanda: any, produtoId: string) => {
      const pedido = comanda.pedidos.find((p: any) => p.itens.some((i: any) => i.produtoId === produtoId));
      return { pedido, item: pedido.itens.find((i: any) => i.produtoId === produtoId) };
    };

    // Mesa completa: cliente, opcional, observação, para viagem, bar e balcão.
    const mesa = await tenant.openComanda(o, [
      tenant.porcaoItem(2, { paraViagem: true, observacao: 'Sem cebola', opcionais: [{ opcionalId: catalogo.opcional.id, quantidade: 1 }] }),
      tenant.porcaoItem(1), tenant.item('agua', 2), tenant.chopeItem(500), { produtoId: drink.id, quantidade: 2 },
    ], { tipo: 'MESA', identificador: '4', clienteNome: 'Cliente Formato Qa', clienteTelefone: cliente.telefone });
    const agua = doProduto(mesa, catalogo.agua.id);
    const porcao = doProduto(mesa, catalogo.porcao.id);
    await ok(o.patch(`/api/operacao/comandas/${mesa.id}/itens/${agua.item.id}`, { quantidade: 3 }), 200, 'mudar quantidade');
    await ok(o.post(`/api/operacao/comandas/${mesa.id}/pagar-itens`, { itens: [{ itemId: agua.item.id, quantidade: 1 }], pagamentos: pago(5), idempotencyKey: randomUUID() }), 200, 'pagar parte');

    // Cancelamento aguardando a cozinha e depois confirmado.
    const cancelar = (comandaId: string, itemId: string, quantidade: number) => o.delete(`/api/operacao/comandas/${comandaId}/itens/${itemId}`, { quantidade, quantidadeEsperada: quantidade, motivo: 'Cliente desistiu', tratamentoEstoque: 'ERRO_LANCAMENTO', idempotencyKey: randomUUID() });
    const outra = await tenant.openComanda(o, [tenant.porcaoItem(1), tenant.porcaoItem(1, { observacao: 'Bem passada' })]);
    const emPreparo = doProduto(outra, catalogo.porcao.id);
    await tenant.advanceKitchen(o, emPreparo.pedido.id, ['EM_PREPARO']);
    await ok(cancelar(outra.id, emPreparo.item.id, 1), 200, 'pedir cancelamento de item em preparo');
    await ok(o.get('/api/operacao/cozinha'), 200, 'fila com cancelamento pendente');
    await ok(tenant.comanda(o, outra.id).then((body) => ({ status: 200, body, headers: {} })) as never, 200, 'comanda com cancelamento');
    await o.patch(`/api/operacao/cozinha/${emPreparo.pedido.id}/itens/${emPreparo.item.id}/confirmar-cancelamento`);

    await tenant.advanceKitchen(o, porcao.pedido.id, ['EM_PREPARO', 'PRONTO', 'ENTREGUE']);
    const { pedido: pedidoBar } = doProduto(mesa, drink.id);
    await ok(o.patch(`/api/operacao/bar/${pedidoBar.id}/status`, { status: 'EM_PREPARO', expectedStatus: 'RECEBIDO' }), 200, 'bar em preparo');
    for (const estacao of ['cozinha', 'bar']) {
      await ok(o.get(`/api/operacao/${estacao}`), 200, estacao);
      await ok(o.get(`/api/operacao/${estacao}?incluirEntregues=true`), 200, `${estacao} com entregues`);
    }

    // Uma paga, uma pendente, uma venda avulsa: alimentam listas, contas e painel.
    const paga = await tenant.openComanda(o, [tenant.item('lata', 2)], { clienteNome: 'Cliente Formato Qa', clienteTelefone: cliente.telefone });
    await ok(tenant.pay(o, paga.id, pago(16)), 200, 'pagar comanda');
    const devendo = await tenant.openComanda(o, [tenant.item('agua')], { clienteNome: 'Cliente Formato Qa', clienteTelefone: cliente.telefone });
    await ok(tenant.pay(o, devendo.id, [], true), 200, 'deixar pendente');
    await ok(o.post('/api/operacao/vendas', { pontoVendaId: tenant.pointId, itens: [tenant.porcaoItem(1), tenant.item('agua')], pagamentos: [{ forma: 'DINHEIRO', valor: 35, valorRecebido: 50 }], idempotencyKey: randomUUID() }), 201, 'venda avulsa');

    await ok(o.patch(`/api/operacao/caixa/cardapio/preco?pontoVendaId=${tenant.pointId}`, { produtoId: catalogo.agua.id, volumeMl: 0, precoUnit: 6, escopo: 'TURNO' }), 200, 'preço do turno');
    await ok(o.put(`/api/operacao/produtos/${catalogo.agua.id}`, { precoUnit: 7 }), 200, 'editar produto');

    const staff = await tenant.staff('Formato', ALL_PERMISSIONS);
    await consultasDaTela(staff);
    await consultasDaTela(o);

    const semResposta: string[] = [];
    const turno = await ok(o.get(caixaUrl), 200, 'caixa aberto');
    for (const url of [
      '/api/cervejaria/configuracao-operacional',
      '/api/cervejaria/configuracao-portal-alerta-balcao', '/api/cervejaria/configuracao-portal-categorias',
      `/api/operacao/caixa/cardapio?pontoVendaId=${tenant.pointId}`,
      `/api/operacao/caixa/taps?pontoVendaId=${tenant.pointId}`,
      '/api/operacao/cardapios', '/api/operacao/cardapios/catalogo',
      '/api/operacao/contas-pendentes', '/api/operacao/contas-pendentes/resumo',
      `/api/operacao/agenda/ocorrencias?inicio=${todayIso(-1)}&fim=${todayIso(30)}`,
      `/api/operacao/estoque?pontoVendaId=${tenant.pointId}`,
      '/api/produtos', '/api/operacao/produtos', `/api/operacao/produtos?pontoVendaId=${tenant.pointId}`, '/api/operacao/produtos?incluirInativos=true', '/api/operacao/produtos/categorias', '/api/operacao/produtos/opcionais',
      `/api/operacao/comandas?pontoVendaId=${tenant.pointId}&status=ABERTA&sessaoCaixaId=${turno.sessao.id}`,
      `/api/operacao/comandas?pontoVendaId=${tenant.pointId}&status=FECHADA&sessaoCaixaId=${turno.sessao.id}`,
      `/api/operacao/comandas/${mesa.id}`, `/api/operacao/comandas/${paga.id}`,
      '/api/produtos/categorias-comanda/ordem',
      '/api/usuarios', '/api/trailers', '/api/taps', '/api/public/dev/app-origin',
      '/api/clientes?page=1&limit=20&ordenar=ultimaVisita',
    ]) {
      const { status } = await o.get(url);
      if (status !== 200) semResposta.push(`${url}: ${status}`);
    }
    if (semResposta.length) throw new Error(`O servidor não respondeu a:\n${semResposta.join('\n')}`);
    return formatos;
  } finally {
    await ops.dispose();
  }
}
