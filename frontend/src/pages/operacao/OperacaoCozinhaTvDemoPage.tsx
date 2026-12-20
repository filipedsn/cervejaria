import { useMemo } from 'react';
import { CozinhaPedidoCard } from '../../components/operacao/CozinhaPedidoCard';
import { CozinhaTvGrid } from '../../components/operacao/CozinhaTvGrid';
import { CozinhaTvTopo } from '../../components/operacao/CozinhaTvTopo';
import type { PedidoCozinha, StatusPedido, TipoComanda } from '../../lib/operacao';

const DEMO_COUNT = 30;
const fixedNow = new Date().toISOString();

const PRODUTOS = [
  'Burger artesanal',
  'Porção de fritas',
  'Coxinha de frango',
  'Pastel de queijo',
  'Escondidinho de carne seca',
  'Isca de peixe',
  'Batata rústica',
  'Costela BBQ',
  'Onion rings',
  'Hot dog da casa',
  'Nachos com cheddar',
  'Picanha na chapa',
];

const PRODUTOS_BAR = [
  'Caipirinha de limão',
  'Gin tônica',
  'Moscow mule',
  'Aperol spritz',
  'Mojito',
  'Negroni',
  'Taça de vinho tinto',
  'Dose de cachaça',
  'Soda italiana',
  'Margarita',
];

const OBSERVACOES = [
  'Sem cebola, por favor.',
  'Molho à parte.',
  'Bem passado.',
  'Sem pimenta.',
  null,
  null,
  'Entregar na bancada azul.',
  null,
];

const STATUS_CICLO: StatusPedido[] = ['RECEBIDO', 'EM_PREPARO', 'PRONTO', 'EM_PREPARO', 'RECEBIDO'];
const TIPOS: TipoComanda[] = ['MESA', 'FICHA', 'APELIDO', 'MESA'];

const TABLET_ITEM_COUNTS = [1, 2, 4, 3] as const;

function buildDemoPedidos(count: number, tabletFixture = false, produtos: string[] = PRODUTOS): PedidoCozinha[] {
  return Array.from({ length: count }, (_, index) => {
    const numero = 100 + index;
    const status = tabletFixture ? (index === 1 ? 'EM_PREPARO' : 'RECEBIDO') : STATUS_CICLO[index % STATUS_CICLO.length]!;
    const tipo = TIPOS[index % TIPOS.length]!;
    const itemCount = tabletFixture ? TABLET_ITEM_COUNTS[index % TABLET_ITEM_COUNTS.length]! : (index % 4) + 1;
    const minutosAtras = count - index;
    const createdAt = new Date(Date.parse(fixedNow) - minutosAtras * 60_000).toISOString();
    const statusDesde = new Date(Date.parse(createdAt) + 90_000).toISOString();
    const identificador =
      tipo === 'MESA' ? String((index % 20) + 1)
        : tipo === 'FICHA' ? String(200 + index)
          : ['Marina', 'João', 'Ana', 'Pedro', 'Lucia'][index % 5]!;

    return {
      id: `demo-${index + 1}`,
      numero,
      status,
      observacao: tabletFixture && index === 2 ? 'Sem cebola. Molho à parte. Preparar os acompanhamentos juntos.' : OBSERVACOES[index % OBSERVACOES.length] ?? null,
      createdAt,
      statusDesde,
      entregueEm: null,
      comanda: {
        id: `comanda-demo-${index + 1}`,
        tipo,
        identificador,
        numero: tipo === 'FICHA' ? 200 + index : undefined,
      },
      itens: Array.from({ length: itemCount }, (_, itemIndex) => ({
        id: `item-demo-${index + 1}-${itemIndex + 1}`,
        nome: produtos[(index + itemIndex) % produtos.length]!,
        quantidade: (itemIndex % 3) + 1,
        precoUnit: 12 + ((index + itemIndex) % 8) * 3,
        observacao: itemIndex === 0 && index % 5 === 0 ? 'Observação do item: sem molho.' : null,
        opcionais: itemIndex === 0 && (tabletFixture || index % 3 === 0)
          ? [{ id: `opt-${index + 1}`, nome: 'Queijo extra', precoAdicional: 4, quantidade: 1 }]
          : undefined,
        paraViagem: index % 7 === 0 && itemIndex === 0,
      })),
    };
  });
}

export function OperacaoCozinhaTvDemoPage({
  tabletFixture = false,
  pedidoCount,
  maxColunas,
  estacao = 'cozinha',
}: {
  estacao?: 'cozinha' | 'bar';
  tabletFixture?: boolean;
  /** Override da quantidade de pedidos fictícios (ex.: ?pedidos=1 para validar slot no PC). */
  pedidoCount?: number;
  /** Teto de colunas via URL (?maxColunas=2); se omitido, usa o default do grid (6). */
  maxColunas?: number;
}) {
  const count = Math.max(1, Math.min(DEMO_COUNT, pedidoCount ?? (tabletFixture ? 4 : DEMO_COUNT)));
  const pedidos = useMemo(
    () => buildDemoPedidos(count, tabletFixture, estacao === 'bar' ? PRODUTOS_BAR : PRODUTOS),
    [count, tabletFixture, estacao],
  );
  const titulo = estacao === 'bar' ? 'Bar' : 'Cozinha';
  const contar = (status: StatusPedido) => {
    const daEtapa = pedidos.filter((pedido) => pedido.status === status);
    return {
      pedidos: daEtapa.length,
      itens: daEtapa.reduce((total, pedido) => total + pedido.itens.reduce((soma, item) => soma + item.quantidade, 0), 0),
    };
  };
  const badgeExtras = [
    tabletFixture ? 'tablet' : null,
    maxColunas != null ? `máx ${maxColunas}/linha` : null,
  ].filter(Boolean);

  return (
    <div className="cozinha-tv-shell" aria-label={`Simulação da tela ${estacao === 'bar' ? 'do bar' : 'de cozinha'}`}>
      <CozinhaTvTopo
        estacao={estacao}
        titulo={`${titulo} · Simulação`}
        empresa="Tap Quiver Eventos"
        fila={contar('RECEBIDO')}
        preparo={contar('EM_PREPARO')}
        prontos={contar('PRONTO')}
      >
        <span className="cozinha-tv-demo-badge">
          {pedidos.length} pedidos fictícios{badgeExtras.length ? ` · ${badgeExtras.join(' · ')}` : ''}
        </span>
      </CozinhaTvTopo>
      <CozinhaTvGrid
        countLabel="na simulação"
        forceTabletLayout={tabletFixture}
        maxColumns={maxColunas}
      >
        {pedidos.map((pedido, indice) => (
          <CozinhaPedidoCard
            key={pedido.id}
            pedido={pedido}
            indice={indice}
            variant="tv"
            disabled
            onAvancar={() => undefined}
            onVoltar={() => undefined}
          />
        ))}
      </CozinhaTvGrid>
    </div>
  );
}
