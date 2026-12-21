import assert from 'node:assert/strict';
import test from 'node:test';
import {
  agruparPedidosCozinhaPorStatus,
  estacaoBloqueiaFechamentoComanda,
  estacaoDoPedido,
  itemConfirmadoNaComanda,
  classificarGrupoProdutoOperacao,
  ordenarPedidosPorSenhaDecrescente,
  podeAlterarQuantidadeItemComanda,
  itensPagaveisDaComanda,
  resumirItensComanda,
  temPedidoCozinhaPendente,
  totalPendenteComanda,
  totalItensComanda,
  pedidoVisivelNaComanda,
  rotuloComanda,
  rotuloStatusItemPedido,
  rotuloStatusPedidoResumo,
  type PedidoCozinha,
  type PedidoOperacao,
} from '../src/lib/operacao.ts';

test('cozinha identifica venda avulsa pelo nome informado sem criar cliente cadastrado', () => {
  assert.equal(rotuloComanda({ tipo: 'AVULSA', identificador: 'Filipe', numero: null }), 'Filipe');
  assert.equal(rotuloComanda({ tipo: 'AVULSA', identificador: null, numero: null }), 'Venda avulsa');
});

test('classifica produtos por categoria, sem confundir formato e chope por tap em qualquer modo', () => {
  assert.equal(classificarGrupoProdutoOperacao({ tipo: 'BEBIDA', categoria: 'Drinks', formato: 'OUTRO', precos: [{ volumeMl: 1, preco: 13 }] }), 'bebidas');
  assert.equal(classificarGrupoProdutoOperacao({ tipo: 'BEBIDA', categoria: 'Cervejas', formato: 'LATA', precos: [{ volumeMl: 1, preco: 10 }] }), 'bebidas');
  assert.equal(classificarGrupoProdutoOperacao({ tipo: 'BEBIDA', categoria: 'Chope', formato: 'CHOPE', precos: [{ volumeMl: 300, preco: 12 }] }), 'chope');
  assert.equal(classificarGrupoProdutoOperacao({ tipo: 'BEBIDA', categoria: 'Outro', formato: 'OUTRO', precos: [{ volumeMl: 1, preco: 8 }] }), 'outros');
});

const pedido: PedidoOperacao = {
  id: 'pedido-1',
  numero: 9,
  status: 'RECEBIDO',
  observacao: null,
  createdAt: '2026-09-28T12:00:00.000Z',
  itens: [
    {
      id: 'agua', produtoId: 'agua', nome: 'Água', quantidade: 4,
      precoUnit: 4, subtotal: 16, volumeMl: 0, exigePreparo: false,
    },
    {
      id: 'medalhao', produtoId: 'medalhao', nome: 'Medalhão', quantidade: 3,
      precoUnit: 17, subtotal: 51, volumeMl: 0, exigePreparo: true,
    },
  ],
};

test('pedido misto mostra status por item e cabeçalho Parcial quando latões já foram atendidos', () => {
  const misto: PedidoOperacao = {
    ...pedido,
    itens: [
      { ...pedido.itens[0]!, id: 'heineken', nome: 'Latão Heineken', balcaoAtendidoEm: '2026-11-01T12:00:00.000Z' },
      { ...pedido.itens[0]!, id: 'amstel', nome: 'Latão Amstel', balcaoAtendidoEm: '2026-11-01T12:00:00.000Z' },
      { ...pedido.itens[1]!, id: 'c-boi', nome: 'C. BOI' },
    ],
  };

  assert.equal(rotuloStatusItemPedido(misto, misto.itens[0]!), 'Entregue');
  assert.equal(rotuloStatusItemPedido(misto, misto.itens[1]!), 'Entregue');
  assert.equal(rotuloStatusItemPedido(misto, misto.itens[2]!), 'Na fila');
  assert.equal(rotuloStatusPedidoResumo(misto), 'Parcial');
});

test('pedido misto concluído unifica latões e porção como Entregue', () => {
  const concluido: PedidoOperacao = {
    ...pedido,
    status: 'ENTREGUE',
    itens: [
      { ...pedido.itens[0]!, id: 'heineken', nome: 'Latão Heineken', balcaoAtendidoEm: '2026-11-01T12:00:00.000Z' },
      { ...pedido.itens[1]!, id: 'c-boi', nome: 'C. BOI' },
      { ...pedido.itens[0]!, id: 'amstel', nome: 'Latão Amstel', balcaoAtendidoEm: '2026-11-01T12:00:00.000Z' },
    ],
  };

  assert.equal(rotuloStatusItemPedido(concluido, concluido.itens[0]!), 'Entregue');
  assert.equal(rotuloStatusItemPedido(concluido, concluido.itens[1]!), 'Entregue');
  assert.equal(rotuloStatusItemPedido(concluido, concluido.itens[2]!), 'Entregue');
  assert.equal(rotuloStatusPedidoResumo(concluido), 'Entregue');
});

test('item sem preparo compõe o resumo imediatamente, mesmo com o pedido ainda na cozinha', () => {
  const comanda = { pedidos: [pedido] } as Parameters<typeof resumirItensComanda>[0];

  assert.equal(itemConfirmadoNaComanda(pedido, pedido.itens[0]!), true);
  assert.equal(itemConfirmadoNaComanda(pedido, pedido.itens[1]!), false);
  assert.deepEqual(resumirItensComanda(comanda).map(({ nome, total }) => ({ nome, total })), [
    { nome: 'Água', total: 16 },
  ]);
  assert.equal(totalPendenteComanda(comanda), 51);
});

test('chope de volumes diferentes tem uma linha para cada, com o volume no nome', () => {
  const chope = (id: string, volumeMl: number, quantidade: number, precoUnit: number) => ({ id, produtoId: 'pilsen', nome: 'Pilsen', quantidade, precoUnit, subtotal: precoUnit * quantidade, volumeMl, exigePreparo: false });
  const comanda = { pedidos: [{ ...pedido, status: 'ENTREGUE', itens: [chope('a', 300, 2, 12), chope('b', 500, 1, 17), chope('c', 300, 1, 12)] }] } as Parameters<typeof resumirItensComanda>[0];

  assert.deepEqual(resumirItensComanda(comanda).map(({ nome, quantidade, total, precoMedio }) => ({ nome, quantidade, total, precoMedio })), [
    { nome: 'Pilsen 300 ml', quantidade: 3, total: 36, precoMedio: 12 },
    { nome: 'Pilsen 500 ml', quantidade: 1, total: 17, precoMedio: 17 },
  ]);
  assert.deepEqual(itensPagaveisDaComanda(comanda).map(({ nome }) => nome), ['Pilsen 300 ml', 'Pilsen 500 ml', 'Pilsen 300 ml']);
});

test('Bar e Cozinha têm pendência, cobrança ao lançar e bloqueio de fechamento independentes', () => {
  const pedidoBar: PedidoOperacao = {
    ...pedido,
    id: 'pedido-bar',
    numero: 10,
    itens: [{ id: 'gin', produtoId: 'gin', nome: 'Gin tônica', quantidade: 2, precoUnit: 30, subtotal: 60, volumeMl: 0, exigePreparo: true, estacaoPreparo: 'BAR' }],
  };
  const comanda = { pedidos: [pedido, pedidoBar] } as Parameters<typeof resumirItensComanda>[0];

  assert.equal(estacaoDoPedido(pedidoBar), 'BAR');
  assert.equal(estacaoDoPedido(pedido), 'COZINHA');
  assert.equal(totalPendenteComanda(comanda, false, 'COZINHA'), 51);
  assert.equal(totalPendenteComanda(comanda, false, 'BAR'), 60);
  assert.equal(totalPendenteComanda(comanda, { cozinha: false, bar: true }), 51);
  assert.deepEqual(
    resumirItensComanda(comanda, { cozinha: false, bar: true }).map(({ nome, total }) => ({ nome, total })),
    [{ nome: 'Água', total: 16 }, { nome: 'Gin tônica', total: 60 }],
  );

  const regras = {
    kitchenItemsChargeAtLaunch: true,
    allowCloseComandaWithPendingKitchenOrders: true,
    barItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingBarOrders: false,
  };
  assert.equal(estacaoBloqueiaFechamentoComanda(comanda, regras), 'BAR');
  assert.equal(estacaoBloqueiaFechamentoComanda(comanda, { ...regras, barItemsChargeAtLaunch: true, allowCloseComandaWithPendingBarOrders: true }), null);
  assert.equal(temPedidoCozinhaPendente(comanda, 'BAR'), true);
});

test('quantidade de item entregue fica somente para leitura', () => {
  const comanda = { status: 'ABERTA' } as Parameters<typeof podeAlterarQuantidadeItemComanda>[0];
  const pedidoEntregue = { ...pedido, status: 'ENTREGUE' as const };
  const pedidoSemPreparo = { ...pedido, itens: [pedido.itens[0]!] };

  assert.equal(podeAlterarQuantidadeItemComanda(comanda, pedidoSemPreparo), true);
  assert.equal(podeAlterarQuantidadeItemComanda(comanda, pedidoEntregue), false);
});

test('cancelar o item de cozinha nao cancela a bebida no mesmo ticket', () => {
  const comida = {
    ...pedido.itens[1]!,
    id: 'churrasquinho',
    nome: 'Churrasquinho Boi',
    quantidade: 1,
    precoUnit: 14,
    subtotal: 14,
    cancelamentoPendenteEm: '2026-09-29T09:59:00.000Z',
    canceladoEm: '2026-09-29T10:00:00.000Z',
  };
  const cerveja = {
    ...pedido.itens[0]!,
    id: 'cerveja',
    nome: 'Long Neck Heineken Zero',
    quantidade: 1,
    precoUnit: 13,
    subtotal: 13,
  };
  const pedidoComCancelamentoIndividual: PedidoOperacao = {
    ...pedido,
    status: 'CANCELADO',
    itens: [comida, cerveja],
  };
  const comanda = { status: 'ABERTA', pedidos: [pedidoComCancelamentoIndividual] } as Parameters<typeof resumirItensComanda>[0];

  assert.equal(itemConfirmadoNaComanda(pedidoComCancelamentoIndividual, comida), false);
  assert.equal(itemConfirmadoNaComanda(pedidoComCancelamentoIndividual, cerveja), true);
  assert.equal(totalItensComanda(comanda), 1);
  assert.deepEqual(resumirItensComanda(comanda).map(({ nome, total }) => ({ nome, total })), [
    { nome: 'Long Neck Heineken Zero', total: 13 },
  ]);
  assert.equal(podeAlterarQuantidadeItemComanda(comanda, pedidoComCancelamentoIndividual, cerveja), true);
  assert.equal(pedidoVisivelNaComanda(pedidoComCancelamentoIndividual), true);
});

test('oculta rodada sem itens ou com todos os itens cancelados, mas preserva cancelamento pendente', () => {
  const todosCancelados: PedidoOperacao = {
    ...pedido,
    itens: pedido.itens.map((item) => ({ ...item, canceladoEm: '2026-09-29T10:00:00.000Z' })),
  };
  const cancelamentoPendente: PedidoOperacao = {
    ...pedido,
    status: 'CANCELAMENTO_PENDENTE',
    itens: pedido.itens.map((item) => ({ ...item, cancelamentoPendenteEm: '2026-09-29T10:00:00.000Z' })),
  };

  assert.equal(pedidoVisivelNaComanda(todosCancelados), false);
  assert.equal(pedidoVisivelNaComanda({ ...pedido, itens: [] }), false);
  assert.equal(pedidoVisivelNaComanda(cancelamentoPendente), true);
});

test('senhas da comanda aparecem em ordem numérica decrescente sem mutar a lista', () => {
  const maisAntigo = { ...pedido, id: 'pedido-antigo', numero: 7, createdAt: '2026-09-28T11:00:00.000Z' };
  const maisRecente = { ...pedido, id: 'pedido-recente', numero: 10, createdAt: '2026-09-28T13:00:00.000Z' };
  const mesmaDataMaiorNumero = { ...pedido, id: 'pedido-empate', numero: 11, createdAt: maisRecente.createdAt };
  const maiorNumeroMaisAntigo = { ...pedido, id: 'pedido-numero-maior', numero: 16, createdAt: '2026-09-28T09:00:00.000Z' };
  const pedidos = [maisAntigo, maisRecente, mesmaDataMaiorNumero, maiorNumeroMaisAntigo];

  assert.deepEqual(ordenarPedidosPorSenhaDecrescente(pedidos).map(({ id }) => id), [
    'pedido-numero-maior', 'pedido-empate', 'pedido-recente', 'pedido-antigo',
  ]);
  assert.deepEqual(pedidos.map(({ id }) => id), ['pedido-antigo', 'pedido-recente', 'pedido-empate', 'pedido-numero-maior']);
});

test('resumo da cozinha TV agrupa só status e produtos consolidados', () => {
  const base: PedidoCozinha = {
    id: 'p1',
    numero: 1,
    status: 'RECEBIDO',
    observacao: null,
    createdAt: '2026-11-22T12:00:00.000Z',
    statusDesde: '2026-11-22T12:00:00.000Z',
    entregueEm: null,
    comanda: { id: 'c1', tipo: 'MESA', identificador: '7', numero: 10, cliente: null },
    itens: [{ id: 'i1', nome: 'Burger', quantidade: 2, precoUnit: 30 }],
  };
  const fila: PedidoCozinha[] = [
    { ...base, id: 'pronto', numero: 3, status: 'PRONTO', itens: [{ id: 'i3', nome: 'Fritas', quantidade: 1, precoUnit: 18 }] },
    { ...base, id: 'fila-a', numero: 1, status: 'RECEBIDO', itens: [{ id: 'i1a', nome: 'C. BOI', quantidade: 1, precoUnit: 30 }] },
    { ...base, id: 'fila-b', numero: 4, status: 'RECEBIDO', itens: [{ id: 'i1b', nome: 'C. BOI', quantidade: 2, precoUnit: 30 }] },
    {
      ...base,
      id: 'preparo',
      numero: 2,
      status: 'EM_PREPARO',
      itens: [
        { id: 'i2a', nome: 'Pastel', quantidade: 1, precoUnit: 12 },
        { id: 'i2b', nome: 'Coxinha', quantidade: 3, precoUnit: 8 },
      ],
    },
  ];

  const secoes = agruparPedidosCozinhaPorStatus(fila);
  assert.deepEqual(secoes.map((secao) => secao.status), ['RECEBIDO', 'EM_PREPARO', 'PRONTO']);
  assert.deepEqual(secoes.map((secao) => secao.label), ['Na fila', 'Preparando', 'Pronto']);
  assert.deepEqual(secoes[0]!.produtos, [{ nome: 'C. BOI', quantidade: 3 }]);
  assert.equal(secoes[0]!.totalItens, 3);
  assert.deepEqual(secoes[1]!.produtos, [
    { nome: 'Coxinha', quantidade: 3 },
    { nome: 'Pastel', quantidade: 1 },
  ]);
  assert.equal(secoes[1]!.totalItens, 4);
  assert.deepEqual(secoes[2]!.produtos, [{ nome: 'Fritas', quantidade: 1 }]);
  assert.equal(agruparPedidosCozinhaPorStatus([]).length, 0);
});

test('pedido do portal sem preparo e ainda não servido aparece para servir, mesmo sem aviso em tempo real', async () => {
  const { atendimentoBalcaoDaComanda } = await import('../src/lib/atendimento-balcao');
  const item = (extra: Record<string, unknown> = {}) => ({
    nome: 'Chope Pilsen', quantidade: 2, volumeMl: 400, exigePreparo: false,
    balcaoAtendidoEm: null, canceladoEm: null, cancelamentoPendenteEm: null, ...extra,
  });
  const comanda = {
    id: 'c1',
    status: 'ABERTA',
    pedidos: [
      { id: 'p-portal', status: 'RECEBIDO', origem: 'PORTAL' as const, itens: [item(), item({ nome: 'Porção', exigePreparo: true })] },
      { id: 'p-servido', status: 'RECEBIDO', origem: 'PORTAL' as const, itens: [item({ balcaoAtendidoEm: '2026-12-06T22:00:00.000Z' })] },
      { id: 'p-cancelado', status: 'RECEBIDO', origem: 'PORTAL' as const, itens: [item({ canceladoEm: '2026-12-06T22:00:00.000Z' })] },
      { id: 'p-equipe', status: 'RECEBIDO', origem: 'EQUIPE' as const, itens: [item()] },
      { id: 'p-entregue', status: 'ENTREGUE', origem: 'PORTAL' as const, itens: [item()] },
    ],
  };
  assert.deepEqual(atendimentoBalcaoDaComanda(comanda), {
    pedidoIds: ['p-portal'],
    itens: [{ nome: 'Chope Pilsen', quantidade: 2, volumeMl: 400 }],
  });
  assert.equal(atendimentoBalcaoDaComanda({ ...comanda, status: 'FECHADA' }), null);
  assert.equal(atendimentoBalcaoDaComanda({ ...comanda, pedidos: comanda.pedidos.slice(1) }), null);
});

test('para viagem diz quem embala; sem estação que prepare o item, não fala em cozinha', async () => {
  const { avisoEmbalagem, estacaoQueEmbala } = await import('../src/lib/estacao');
  const semCozinha = { cozinha: false, bar: false };
  const comCozinhaEBar = { cozinha: true, bar: true };
  assert.equal(avisoEmbalagem(estacaoQueEmbala({ exigePreparo: true, estacaoPreparo: 'COZINHA' }, comCozinhaEBar)), 'A cozinha deve embalar este item');
  assert.equal(avisoEmbalagem(estacaoQueEmbala({ exigePreparo: true, estacaoPreparo: 'BAR' }, comCozinhaEBar)), 'O bar deve embalar este item');
  assert.equal(avisoEmbalagem(estacaoQueEmbala({ exigePreparo: true, estacaoPreparo: 'COZINHA' }, semCozinha)), 'O cliente vai levar este item');
  assert.equal(avisoEmbalagem(estacaoQueEmbala({ exigePreparo: false }, comCozinhaEBar)), 'O cliente vai levar este item');
  assert.equal(estacaoQueEmbala({ combo: {} }, { cozinha: false, bar: true }), 'bar');
});

test('TAP-232: só itens já na conta e ainda não pagos aparecem para pagar; falta vem do servidor', async () => {
  const { itensPagaveisDaComanda, valorSelecaoPagamento, faltaPagarComanda } = await import('../src/lib/operacao');
  const item = (id: string, extra: Record<string, unknown> = {}) => ({
    id, produtoId: id, nome: id, precoUnit: 9.5, quantidade: 3, volumeMl: 0, subtotal: 28.5, exigePreparo: true, estacaoPreparo: 'COZINHA', ...extra,
  });
  const comanda = {
    pedidos: [
      { id: 'p1', numero: 1, status: 'ENTREGUE', itens: [item('boi', { quantidadePaga: 1 }), item('cancelado', { canceladoEm: '2026-12-10' }), item('pago', { quantidade: 1, quantidadePaga: 1 })] },
      { id: 'p2', numero: 2, status: 'EM_PREPARO', itens: [item('na-chapa'), item('refri', { exigePreparo: false, precoUnit: 6 })] },
    ],
  } as never;
  const pagaveis = itensPagaveisDaComanda(comanda, false);
  assert.deepEqual(pagaveis.map((i) => [i.id, i.disponivel, i.quantidadePaga]), [['boi', 2, 1], ['refri', 3, 0]]);
  assert.deepEqual(itensPagaveisDaComanda(comanda, true).map((i) => i.id), ['boi', 'na-chapa', 'refri']);
  assert.equal(valorSelecaoPagamento({ boi: 2, refri: 1 }, pagaveis), 25);
  assert.equal(faltaPagarComanda({ total: 50, falta: 22 }), 22);
  assert.equal(faltaPagarComanda({ total: 50 }), 50);
});

test('TAP-233: aviso de conta pendente do cliente só aparece com saldo', async () => {
  const { avisoPendenciasCliente } = await import('../src/lib/operacao');
  const brl = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;
  const conta = { id: 'a', comandaNumero: 3, diaOperacional: '2026-12-03', saldo: 25.5 };
  assert.equal(avisoPendenciasCliente({ quantidade: 2, saldo: 45, contas: [conta, { ...conta, id: 'b', saldo: 19.5 }] }, brl), 'Este cliente deve R$ 45,00 de 2 contas anteriores');
  assert.equal(avisoPendenciasCliente({ quantidade: 1, saldo: 25.5, contas: [conta] }, brl), 'Este cliente deve R$ 25,50 de 1 conta anterior');
  assert.equal(avisoPendenciasCliente(undefined, brl), null);
  assert.equal(avisoPendenciasCliente({ quantidade: 0, saldo: 0, contas: [] }, brl), null);
});

test('redesenho: segunda linha do cartão mostra cliente, itens válidos e tempo', async () => {
  const { detalheComanda, tempoDecorrido } = await import('../src/lib/operacao');
  const agora = new Date('2026-12-14T22:00:00').getTime();
  const ha = (minutos: number) => new Date(agora - minutos * 60_000).toISOString();
  assert.deepEqual([0, 59, 65, 60 * 24, -3].map((m) => tempoDecorrido(ha(m), agora)), ['1 min', '59 min', '1h05', '1 d', '1 min']);
  const item = (quantidade: number, extra = {}) => ({ quantidade, exigePreparo: false, ...extra });
  const base = {
    tipo: 'MESA', identificador: '4', numero: 7, createdAt: ha(72), fechadaEm: null,
    cliente: { id: 'c', nome: 'Ana', telefone: null },
    pedidos: [{ id: 'p', numero: 1, status: 'ENTREGUE', itens: [item(2), item(3, { canceladoEm: ha(1) }), item(1, { cancelamentoPendenteEm: ha(1) })] }],
  } as never as Parameters<typeof detalheComanda>[0];
  assert.deepEqual(detalheComanda(base, agora), { cliente: 'Ana', situacao: '2 itens · 1h12' });
  assert.equal(detalheComanda({ ...base, tipo: 'APELIDO', identificador: 'ANA' } as never, agora).cliente, null, 'não repete o nome que já é o título');
  assert.equal(detalheComanda({ ...base, cliente: null, pedidos: [], fechadaEm: '2026-12-14T21:05:00' } as never, agora).situacao, '0 itens · fechada às 21:05');
});
