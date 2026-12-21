import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  StatusPedidoCozinhaDesatualizadoError,
  TRANSICOES,
  aplicarStatusPedidoCozinha,
  comandaAceitaCancelamentoNaEstacao,
  estacaoBloqueiaFechamento,
  filtrarItensAtendimentoBalcao,
  filtroListaPedidosCozinha,
  inicioDaEtapaAoVoltar,
  mensagemFechamentoBloqueado,
  pedidoTemPreparo,
  pedidoVaiParaCozinha,
  pedidoVaiParaEstacao,
  resumoPedidoCozinha,
  temPedidoCozinhaPendente,
} from './cozinha.js';

type Status = 'RECEBIDO' | 'EM_PREPARO' | 'PRONTO' | 'ENTREGUE' | 'CANCELAMENTO_PENDENTE' | 'CANCELADO';

function txComPedido(statusInicial: Status) {
  let status = statusInicial;
  const historico: Status[] = [];
  const tx = {
    pedidoOperacao: {
      updateMany: async ({ where, data }: { where: { status: Status }; data: { status: Status } }) => {
        if (status !== where.status) return { count: 0 };
        status = data.status;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({
        id: 'pedido-1',
        status,
        itensComanda: [],
        comanda: { id: 'comanda-1', tipo: 'MESA', identificador: null, numero: 1 },
      }),
    },
    pedidoOperacaoStatusHistorico: {
      create: async ({ data }: { data: { status: Status } }) => {
        historico.push(data.status);
      },
    },
  };
  return { tx, status: () => status, historico };
}

describe('aplicarStatusPedidoCozinha', () => {
  it('persiste uma transição normal e cria um único histórico', async () => {
    const db = txComPedido('RECEBIDO');
    const pedido = await aplicarStatusPedidoCozinha(
      db.tx as never,
      { id: 'pedido-1', status: 'RECEBIDO' },
      'EM_PREPARO',
    );

    assert.equal(pedido.status, 'EM_PREPARO');
    assert.equal(db.status(), 'EM_PREPARO');
    assert.deepEqual(db.historico, ['EM_PREPARO']);
  });

  it('aceita somente uma transição concorrente originada no mesmo status', async () => {
    const db = txComPedido('RECEBIDO');
    const origem = { id: 'pedido-1', status: 'RECEBIDO' as const };
    const resultados = await Promise.allSettled([
      aplicarStatusPedidoCozinha(db.tx as never, origem, 'EM_PREPARO'),
      aplicarStatusPedidoCozinha(db.tx as never, origem, 'CANCELAMENTO_PENDENTE'),
    ]);

    assert.equal(resultados.filter((resultado) => resultado.status === 'fulfilled').length, 1);
    assert.equal(resultados.filter((resultado) => resultado.status === 'rejected').length, 1);
    assert.equal(db.historico.length, 1);
    assert.ok(['EM_PREPARO', 'CANCELAMENTO_PENDENTE'].includes(db.status()));
  });

  it('rejeita transição baseada em status stale sem criar histórico', async () => {
    const db = txComPedido('EM_PREPARO');

    await assert.rejects(
      aplicarStatusPedidoCozinha(
        db.tx as never,
        { id: 'pedido-1', status: 'RECEBIDO' },
        'EM_PREPARO',
      ),
      StatusPedidoCozinhaDesatualizadoError,
    );
    assert.equal(db.status(), 'EM_PREPARO');
    assert.deepEqual(db.historico, []);
  });

  it('mantém bloqueado o salto RECEBIDO para ENTREGUE pela regra da rota', () => {
    assert.equal(TRANSICOES.RECEBIDO.includes('ENTREGUE'), false);
  });
});

describe('cronômetro ao voltar uma etapa', () => {
  const t = (minuto: number) => new Date(Date.UTC(2026, 11, 6, 20, minuto));

  it('voltar de Em preparo para Recebido retoma a hora em que o pedido chegou', async () => {
    const db = txComPedido('EM_PREPARO');
    let gravado: Date | undefined;
    const tx = {
      ...db.tx,
      pedidoOperacao: {
        ...db.tx.pedidoOperacao,
        updateMany: async (args: { where: { status: Status }; data: { status: Status; statusDesde: Date } }) => {
          gravado = args.data.statusDesde;
          return db.tx.pedidoOperacao.updateMany(args);
        },
      },
      pedidoOperacaoStatusHistorico: {
        ...db.tx.pedidoOperacaoStatusHistorico,
        findMany: async () => [
          { status: 'RECEBIDO' as const, registradoEm: t(0) },
          { status: 'EM_PREPARO' as const, registradoEm: t(5) },
        ],
      },
    };
    await aplicarStatusPedidoCozinha(tx as never, { id: 'pedido-1', status: 'EM_PREPARO' }, 'RECEBIDO', t(7));
    assert.deepEqual(gravado, t(0));
    assert.deepEqual(db.historico, ['RECEBIDO']);
  });

  it('avançar continua zerando o cronômetro da etapa', async () => {
    const db = txComPedido('RECEBIDO');
    let gravado: Date | undefined;
    const tx = {
      ...db.tx,
      pedidoOperacao: {
        ...db.tx.pedidoOperacao,
        updateMany: async (args: { where: { status: Status }; data: { status: Status; statusDesde: Date } }) => {
          gravado = args.data.statusDesde;
          return db.tx.pedidoOperacao.updateMany(args);
        },
      },
    };
    await aplicarStatusPedidoCozinha(tx as never, { id: 'pedido-1', status: 'RECEBIDO' }, 'EM_PREPARO', t(9));
    assert.deepEqual(gravado, t(9));
  });

  it('voltas anteriores não contam como nova entrada na etapa', () => {
    const historico = [
      { status: 'RECEBIDO' as const, registradoEm: t(0) },
      { status: 'EM_PREPARO' as const, registradoEm: t(2) },
      { status: 'RECEBIDO' as const, registradoEm: t(3) },
      { status: 'EM_PREPARO' as const, registradoEm: t(4) },
      { status: 'PRONTO' as const, registradoEm: t(8) },
    ];
    assert.deepEqual(inicioDaEtapaAoVoltar(historico, 'RECEBIDO'), t(0));
    assert.deepEqual(inicioDaEtapaAoVoltar(historico, 'EM_PREPARO'), t(4));
    assert.equal(inicioDaEtapaAoVoltar([], 'PRONTO'), null);
  });
});

describe('filtroListaPedidosCozinha', () => {
  const hoje = new Date('2026-08-27T03:00:00.000Z');

  it('mantém pedidos pendentes de dias anteriores visíveis na fila', () => {
    assert.deepEqual(filtroListaPedidosCozinha(false, hoje), {
      OR: [
        {
          status: { in: ['RECEBIDO', 'EM_PREPARO', 'PRONTO'] },
        },
        { status: 'CANCELAMENTO_PENDENTE' },
      ],
    });
  });

  it('inclui apenas entregues do dia atual ao carregar fila e entregues juntos', () => {
    assert.deepEqual(filtroListaPedidosCozinha(true, hoje), {
      OR: [
        {
          status: { in: ['RECEBIDO', 'EM_PREPARO', 'PRONTO'] },
        },
        { status: 'CANCELAMENTO_PENDENTE' },
        { status: 'ENTREGUE', diaOperacional: hoje },
      ],
    });
  });
});

describe('pedidoVaiParaCozinha / balcão portal', () => {
  it('pedido só de bebida sem preparo não vai à cozinha', () => {
    assert.equal(pedidoVaiParaCozinha([{ exigePreparo: false }, { exigePreparo: false }]), false);
  });

  it('qualquer item com preparo manda o pedido à cozinha', () => {
    assert.equal(pedidoVaiParaCozinha([{ exigePreparo: false }, { exigePreparo: true }]), true);
  });
});

describe('estações de preparo (TAP-181)', () => {
  const pedido = (status: Status, estacaoPreparo: 'COZINHA' | 'BAR') => ({
    status,
    itensComanda: [{ exigePreparo: true, estacaoPreparo, cancelamentoPendenteEm: null, canceladoEm: null }],
  });
  const regras = {
    kitchenItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingKitchenOrders: false,
    barItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingBarOrders: false,
  };

  it('pedido do bar não pertence à fila da cozinha e vice-versa', () => {
    const itensBar = [{ exigePreparo: true, estacaoPreparo: 'BAR' as const }];
    assert.equal(pedidoVaiParaCozinha(itensBar), false);
    assert.equal(pedidoVaiParaEstacao(itensBar, 'BAR'), true);
    assert.equal(pedidoVaiParaEstacao([{ exigePreparo: true }], 'BAR'), false);
    assert.equal(pedidoTemPreparo(itensBar), true);
  });

  it('pendência é filtrada por estação; sem estação considera qualquer fila', () => {
    const pedidos = [pedido('EM_PREPARO', 'BAR')];
    assert.equal(temPedidoCozinhaPendente(pedidos, 'BAR'), true);
    assert.equal(temPedidoCozinhaPendente(pedidos, 'COZINHA'), false);
    assert.equal(temPedidoCozinhaPendente(pedidos), true);
  });

  it('cada estação aplica a própria regra de fechamento com pedidos pendentes', () => {
    const pedidos = [pedido('RECEBIDO', 'COZINHA'), pedido('PRONTO', 'BAR')];
    assert.equal(estacaoBloqueiaFechamento(pedidos, regras), 'COZINHA');
    assert.equal(estacaoBloqueiaFechamento(pedidos, { ...regras, kitchenItemsChargeAtLaunch: true, allowCloseComandaWithPendingKitchenOrders: true }), 'BAR');
    assert.equal(estacaoBloqueiaFechamento(pedidos, {
      kitchenItemsChargeAtLaunch: true,
      allowCloseComandaWithPendingKitchenOrders: true,
      barItemsChargeAtLaunch: true,
      allowCloseComandaWithPendingBarOrders: true,
    }), null);
    // A liberação sem cobrança ao lançar não vale.
    assert.equal(estacaoBloqueiaFechamento([pedido('RECEBIDO', 'BAR')], { ...regras, allowCloseComandaWithPendingBarOrders: true }), 'BAR');
    assert.equal(mensagemFechamentoBloqueado('BAR'), 'Aguarde a entrega dos itens do bar antes de fechar a comanda');
    assert.equal(mensagemFechamentoBloqueado('COZINHA', true), 'Aguarde a entrega dos itens da cozinha antes de fechar as comandas');
  });

  it('a estação só pede cancelamento com a comanda aberta ou na venda avulsa paga', () => {
    assert.equal(comandaAceitaCancelamentoNaEstacao({ status: 'ABERTA', tipo: 'APELIDO' }), true);
    assert.equal(comandaAceitaCancelamentoNaEstacao({ status: 'FECHADA', tipo: 'AVULSA' }), true);
    assert.equal(comandaAceitaCancelamentoNaEstacao({ status: 'FECHADA', tipo: 'APELIDO' }), false);
    assert.equal(comandaAceitaCancelamentoNaEstacao({ status: 'FECHADA', tipo: 'MESA' }), false);
    assert.equal(comandaAceitaCancelamentoNaEstacao({ status: 'CANCELADA', tipo: 'APELIDO' }), false);
    assert.equal(comandaAceitaCancelamentoNaEstacao({ status: 'CANCELADA', tipo: 'AVULSA' }), false);
  });

  it('resumo da fila diz se a estação ainda pode pedir o cancelamento', () => {
    const base = {
      id: 'p', numero: 9, status: 'RECEBIDO', paraViagem: false, observacao: null,
      createdAt: new Date(), statusDesde: new Date(), entregueEm: null,
      itensComanda: [{ id: 'i', nome: 'Porção', quantidade: 1, exigePreparo: true, estacaoPreparo: 'COZINHA', canceladoEm: null, cancelamentoPendenteEm: null, precoUnit: 30, paraViagem: false, observacao: null, opcionais: [] }],
    };
    const resumo = (status: string) => resumoPedidoCozinha({
      ...base, comanda: { id: 'c', tipo: 'APELIDO', identificador: 'Mesa', numero: 1, status },
    } as unknown as Parameters<typeof resumoPedidoCozinha>[0]);
    assert.equal(resumo('ABERTA').cancelavelNaEstacao, true);
    assert.equal(resumo('FECHADA').cancelavelNaEstacao, false);
  });

  it('resumo da fila informa a estação do pedido', () => {
    const resumo = resumoPedidoCozinha({
      id: 'p-bar', numero: 7, status: 'RECEBIDO', paraViagem: false, observacao: null,
      createdAt: new Date(), statusDesde: new Date(), entregueEm: null,
      comanda: { id: 'c', tipo: 'MESA', identificador: '1', numero: 1 },
      itensComanda: [{ id: 'i', nome: 'Gin', quantidade: 1, exigePreparo: true, estacaoPreparo: 'BAR', canceladoEm: null, cancelamentoPendenteEm: null, precoUnit: 30, paraViagem: false, observacao: null, opcionais: [] }],
    } as unknown as Parameters<typeof resumoPedidoCozinha>[0]);
    assert.equal(resumo.estacao, 'BAR');
  });
});

describe('filtrarItensAtendimentoBalcao', () => {
  const linhas = [
    { nome: 'IPA', quantidade: 1, volumeMl: 500, exigePreparo: false, canceladoEm: null, categoria: 'Chope' },
    { nome: 'Porção', quantidade: 1, volumeMl: 1, exigePreparo: true, canceladoEm: null, categoria: 'Porções' },
    { nome: 'Pilsen', quantidade: 2, volumeMl: 300, exigePreparo: false, canceladoEm: new Date(), categoria: 'Chope' },
    { nome: 'Água', quantidade: 1, volumeMl: 1, exigePreparo: false, canceladoEm: null, categoria: 'Bebidas' },
  ];

  it('não alerta quando a lista de categorias está desligada', () => {
    assert.deepEqual(filtrarItensAtendimentoBalcao(linhas, null), []);
    assert.deepEqual(filtrarItensAtendimentoBalcao(linhas, []), []);
  });

  it('mantém só itens sem preparo das categorias configuradas', () => {
    assert.deepEqual(filtrarItensAtendimentoBalcao(linhas, ['Chope']), [
      { nome: 'IPA', quantidade: 1, volumeMl: 500 },
    ]);
  });

  it('casa categoria legada com alerta canônico Cervejas', () => {
    assert.deepEqual(
      filtrarItensAtendimentoBalcao(
        [
          {
            nome: 'Latão Heineken',
            quantidade: 1,
            volumeMl: 1,
            exigePreparo: false,
            canceladoEm: null,
            categoria: 'cerveja',
            tipo: 'BEBIDA',
            formato: 'LATA',
          },
          {
            nome: 'IPA torneira',
            quantidade: 1,
            volumeMl: 500,
            exigePreparo: false,
            canceladoEm: null,
            categoria: null,
            categoriaPdvNome: 'Cervejas',
            tipo: 'BEBIDA',
            formato: 'GARRAFA',
          },
        ],
        ['Cervejas'],
      ),
      [
        { nome: 'Latão Heineken', quantidade: 1, volumeMl: 1 },
        { nome: 'IPA torneira', quantidade: 1, volumeMl: 500 },
      ],
    );
  });

  it('trata chope sem categoria cadastrada como Chope pelo formato', () => {
    assert.deepEqual(
      filtrarItensAtendimentoBalcao(
        [
          {
            nome: 'Pilsen',
            quantidade: 1,
            volumeMl: 300,
            exigePreparo: false,
            canceladoEm: null,
            categoria: null,
            tipo: 'BEBIDA',
            formato: 'CHOPE',
          },
          {
            nome: 'Espeto',
            quantidade: 1,
            volumeMl: 1,
            exigePreparo: false,
            canceladoEm: null,
            categoria: null,
            tipo: 'COMIDA',
            formato: null,
          },
        ],
        ['Chope'],
      ),
      [{ nome: 'Pilsen', quantidade: 1, volumeMl: 300 }],
    );
  });
});

describe('resumoPedidoCozinha', () => {
  it('preserva para viagem quando a flag está no item da comanda', () => {
    const resumo = resumoPedidoCozinha({
      id: 'pedido-1',
      numero: 2,
      status: 'RECEBIDO',
      paraViagem: false,
      observacao: null,
      createdAt: new Date(),
      statusDesde: new Date(),
      entregueEm: null,
      itensComanda: [{
        id: 'item-1',
        nome: 'Churrasquinho',
        quantidade: 1,
        precoUnit: 14,
        exigePreparo: true,
        paraViagem: true,
      }],
      comanda: { id: 'comanda-1', tipo: 'COMANDA', identificador: null, numero: 1 },
    } as never);

    assert.equal(resumo.paraViagem, true);
  });

  it('destaca item com cancelamento solicitado e omite item já confirmado', () => {
    const resumo = resumoPedidoCozinha({
      id: 'pedido-1', numero: 2, status: 'EM_PREPARO', paraViagem: false,
      observacao: null, createdAt: new Date(), statusDesde: new Date(), entregueEm: null,
      itensComanda: [
        { id: 'pendente', nome: 'Boi', quantidade: 1, precoUnit: 14, exigePreparo: true, cancelamentoPendenteEm: new Date(), canceladoEm: null },
        { id: 'confirmado', nome: 'Costela', quantidade: 1, precoUnit: 14, exigePreparo: true, cancelamentoPendenteEm: null, canceladoEm: new Date() },
      ],
      comanda: { id: 'comanda-1', tipo: 'COMANDA', identificador: null, numero: 1 },
    } as never);

    assert.equal(resumo.itens.length, 1);
    assert.equal(resumo.itens[0].id, 'pendente');
    assert.equal(resumo.itens[0].cancelamentoPendente, true);
  });

  it('mantém a escolha para viagem independente em cada item e preserva dados agrupados', () => {
    const itens = [false, true, false].map((paraViagem, index) => ({
      id: `item-${index + 1}`,
      nome: index === 1 ? 'C. BOI' : index === 0 ? 'C. COSTELA' : 'C. LINGUIÇA',
      quantidade: index === 0 ? 2 : 1,
      precoUnit: 14,
      exigePreparo: true,
      paraViagem,
      opcionais: [{ id: `op-${index + 1}`, nome: ['Farinha', 'Molho'][index % 2], precoAdicional: 1, quantidade: 1 }],
    }));
    const pedido = {
      id: 'pedido-1', numero: 2, status: 'RECEBIDO', paraViagem: true,
      observacao: null, createdAt: new Date(), statusDesde: new Date(), entregueEm: null,
      itensComanda: itens,
      comanda: { id: 'comanda-1', tipo: 'COMANDA', identificador: null, numero: 1 },
    };

    const esperado = [false, true, false];
    const resumo = resumoPedidoCozinha(pedido as never);
    assert.equal(resumo.paraViagem, true, 'o agregado do pedido continua disponível para o cartão');
    assert.deepEqual(resumo.itens.map((item) => item.paraViagem), esperado);
    assert.deepEqual(resumo.itens.map((item) => item.quantidade), [2, 1, 1]);
    assert.deepEqual(resumo.itens.map((item) => item.opcionais[0]?.nome), ['Farinha', 'Molho', 'Farinha']);

    // Cobre os quatro padrões de escolha no payload usado por listagem e realtime.
    for (const escolhas of [[], [1], [0, 2], [0, 1, 2]]) {
      const linhas = itens.map((item, index) => ({ ...item, paraViagem: escolhas.includes(index) }));
      const resultado = resumoPedidoCozinha({ ...pedido, paraViagem: escolhas.length > 0, itensComanda: linhas } as never);
      assert.deepEqual(resultado.itens.map((item) => item.paraViagem), linhas.map((item) => item.paraViagem));
    }

    const mesmoProduto = resumoPedidoCozinha({ ...pedido, itensComanda: [
      { ...itens[1], id: 'igual-1', paraViagem: false },
      { ...itens[1], id: 'igual-2', paraViagem: true },
    ] } as never);
    assert.deepEqual(mesmoProduto.itens.map((item) => [item.nome, item.paraViagem]), [['C. BOI', false], ['C. BOI', true]]);
  });
});
