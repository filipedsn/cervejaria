import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, formatCurrency } from '../../lib/api';
import { collapseText } from '../../lib/audit-journey';
import { Loading } from '../Loading';
import { IconChevronRight } from '../NavIcons';
import type { OperacaoDashboardProdutoDetalhe, OperacaoDashboardProdutosLista } from '../../lib/operacao';
import { compareProdutosLista, type OrdenacaoProdutos } from './produtosListaSort';

const TIPO_MOVIMENTO_LABEL: Record<string, string> = {
  ENTRADA: 'Entrada',
  SAIDA_VENDA: 'Baixa',
  ESTORNO_VENDA: 'Estorno',
  PERDA: 'Perda',
  CORTESIA: 'Cortesia',
  CONSUMO_INTERNO: 'Consumo interno',
  AJUSTE: 'Ajuste',
};

function formatQty(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

/** Signed qty for the day ledger: + entrada/estorno, − baixa/perda/…, plain for ajuste. */
function formatMovimentoQty(tipo: string, quantidade: number): string {
  const q = formatQty(Math.abs(quantidade));
  if (tipo === 'ENTRADA' || tipo === 'ESTORNO_VENDA') return `+${q}`;
  if (tipo === 'AJUSTE') return q;
  return `−${q}`;
}

type Props = {
  dashboardQuery: string;
  pontoParam?: string;
};

export function OperacaoDashboardProdutosTab({ dashboardQuery, pontoParam }: Props) {
  const [busca, setBusca] = useState('');
  const [ordenar, setOrdenar] = useState<OrdenacaoProdutos>('receita');
  const [incluirZerados, setIncluirZerados] = useState(false);
  const [produtoId, setProdutoId] = useState<string | null>(null);
  const [diaAberto, setDiaAberto] = useState<string | null>(null);

  const qs = `${dashboardQuery}${pontoParam ? `&pontoVendaId=${encodeURIComponent(pontoParam)}` : ''}${
    incluirZerados ? '&incluirZerados=1' : ''
  }`;

  const listaQuery = useQuery({
    queryKey: ['operacao-dashboard-produtos', qs],
    queryFn: () => api.get<OperacaoDashboardProdutosLista>(`/api/operacao/dashboard/produtos?${qs}`),
    staleTime: 30_000,
  });

  const detalheQuery = useQuery({
    queryKey: ['operacao-dashboard-produto', produtoId, qs],
    queryFn: () =>
      api.get<OperacaoDashboardProdutoDetalhe>(
        `/api/operacao/dashboard/produtos/${encodeURIComponent(produtoId!)}?${qs}`,
      ),
    enabled: Boolean(produtoId),
    staleTime: 30_000,
  });

  const term = busca.trim().toLowerCase();
  const produtos = (listaQuery.data?.produtos ?? [])
    .filter((row) => (term ? row.nome.toLowerCase().includes(term) : true))
    .slice()
    .sort((a, b) => compareProdutosLista(a, b, ordenar));

  if (listaQuery.isLoading || !listaQuery.data) return <Loading />;

  const { controlaEstoque, escopoEstoque } = listaQuery.data;

  if (produtoId) {
    if (detalheQuery.isLoading || !detalheQuery.data) return <Loading />;
    const detalhe = detalheQuery.data;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-start gap-3">
          <button
            type="button"
            className="touch-btn-orange touch-btn-sm"
            onClick={() => {
              setProdutoId(null);
              setDiaAberto(null);
            }}
          >
            ← Voltar
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-ink leading-tight">{detalhe.produto.nome}</h2>
            <p className="text-sm text-ink-muted mt-0.5">{detalhe.periodo.label}</p>
            {detalhe.vendaViaOpcional ? (
              <p className="text-xs text-ink-faint mt-1">Inclui vendas via opcional vinculado a este estoque.</p>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <MiniKpi label="Vendidas" value={formatQty(detalhe.totais.quantidadeVendida)} />
          <MiniKpi label="Receita" value={formatCurrency(detalhe.totais.receita)} />
          {controlaEstoque && (
            <>
              <MiniKpi label="Entradas" value={formatQty(detalhe.totais.entradas)} />
              <MiniKpi
                label="Saldo atual"
                value={detalhe.totais.saldoAtual == null ? '—' : formatQty(detalhe.totais.saldoAtual)}
              />
            </>
          )}
        </div>

        {controlaEstoque && escopoEstoque === 'todas_unidades' && (
          <p className="text-xs text-ink-faint">Movimentos somados de todas as unidades.</p>
        )}

        {detalhe.dias.length === 0 ? (
          <p className="text-sm text-ink-muted py-8 text-center">Sem vendas nem movimentos neste período.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-faint">
                  <th className="px-3 py-2 font-semibold">Dia</th>
                  <th className="px-3 py-2 font-semibold text-right">Vend.</th>
                  <th className="px-3 py-2 font-semibold text-right">Receita</th>
                  {controlaEstoque && (
                    <>
                      <th className="px-3 py-2 font-semibold text-right">Entr.</th>
                      <th className="px-3 py-2 font-semibold text-right">Baixa</th>
                      <th className="px-3 py-2 font-semibold text-right">Estorno</th>
                      <th className="px-3 py-2 font-semibold text-right">Outros</th>
                      <th className="px-3 py-2 font-semibold text-right">Ajuste</th>
                      <th className="px-3 py-2 font-semibold text-right">Δ est.</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {detalhe.dias.map((dia) => {
                  const aberto = diaAberto === dia.dia;
                  return (
                    <FragmentDia
                      key={dia.dia}
                      dia={dia}
                      aberto={aberto}
                      controlaEstoque={controlaEstoque}
                      onToggle={() => setDiaAberto(aberto ? null : dia.dia)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="search"
          className="input min-w-0 sm:flex-1"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          aria-label="Buscar produto"
          placeholder="Buscar produto"
        />
        <div className="quadro-abas" role="group" aria-label="Ordenar lista">
          <button
            type="button"
            aria-pressed={ordenar === 'receita'}
            onClick={() => setOrdenar('receita')}
            className={ordenar === 'receita' ? 'aba-aberta' : ''}
          >
            Receita
          </button>
          <button
            type="button"
            aria-pressed={ordenar === 'quantidade'}
            onClick={() => setOrdenar('quantidade')}
            className={ordenar === 'quantidade' ? 'aba-aberta' : ''}
          >
            Unidades
          </button>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink-muted">
          <input type="checkbox" className="h-5 w-5" checked={incluirZerados} onChange={(e) => setIncluirZerados(e.target.checked)} />
          Mostrar zerados
        </label>
      </div>

      {controlaEstoque && escopoEstoque === 'todas_unidades' && (
        <p className="quadro-nota">Estoque somado de todas as unidades.</p>
      )}

      {produtos.length === 0 ? (
        <p className="turno-vazio">Nenhum produto com movimento no período.</p>
      ) : (
        <div className="quadro-cartao quadro-produtos" data-estoque={controlaEstoque || undefined}>
          <div className="quadro-produto quadro-produto-titulos" aria-hidden>
            <span>Produto</span>
            <span>Vendidas</span>
            <span>Receita</span>
            {controlaEstoque && (
              <>
                <span>Entradas</span>
                <span>Baixas</span>
                <span>Outros</span>
                <span>Saldo atual</span>
              </>
            )}
            <span />
          </div>
          <ul>
            {produtos.map((row) => (
              <li key={row.produtoId}>
                <button
                  type="button"
                  onClick={() => setProdutoId(row.produtoId)}
                  className="quadro-produto"
                  // Nome que o registro de ações grava ao tocar: é o mesmo de antes do novo desenho.
                  data-audit={collapseText(nomeNoRegistro(row, controlaEstoque), 80)}
                >
                  <strong className="min-w-0 truncate">{row.nome}</strong>
                  <span className="quadro-p-vendidas">{formatQty(row.quantidadeVendida)}<span className="lg:hidden"> un vendidas</span></span>
                  <b className="quadro-p-receita">{formatCurrency(row.receita)}</b>
                  {controlaEstoque && (
                    <>
                      <span className="quadro-p-estoque lg:hidden">
                        Entradas {formatQty(row.entradas)} · Baixas {formatQty(row.saidasVenda)} · Outros {formatQty(row.outros)}
                      </span>
                      <span className="max-lg:hidden">{formatQty(row.entradas)}</span>
                      <span className="max-lg:hidden">{formatQty(row.saidasVenda)}</span>
                      <span className="max-lg:hidden">{formatQty(row.outros)}</span>
                      <span className="quadro-p-saldo">
                        {row.saldoAtual != null
                          ? <><span className="lg:hidden">Saldo </span>{formatQty(row.saldoAtual)}</>
                          : <span className="max-lg:hidden">—</span>}
                      </span>
                    </>
                  )}
                  <IconChevronRight className="quadro-seta" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function nomeNoRegistro(row: OperacaoDashboardProdutosLista['produtos'][number], controlaEstoque: boolean): string {
  const venda = `${row.nome} ${formatQty(row.quantidadeVendida)} un · ${formatCurrency(row.receita)}`;
  if (!controlaEstoque) return venda;
  const estoque = `entr. ${formatQty(row.entradas)} · baixa ${formatQty(row.saidasVenda)} · outros ${formatQty(row.outros)}`;
  return `${venda} · ${estoque}${row.saldoAtual != null ? ` sal. ${formatQty(row.saldoAtual)}` : ''}`;
}

function MiniKpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2">
      <p className="text-[11px] text-ink-faint">{label}</p>
      <p className="text-sm font-bold tabular-nums text-ink mt-0.5">{value}</p>
    </div>
  );
}

function FragmentDia({
  dia,
  aberto,
  controlaEstoque,
  onToggle,
}: {
  dia: OperacaoDashboardProdutoDetalhe['dias'][number];
  aberto: boolean;
  controlaEstoque: boolean;
  onToggle: () => void;
}) {
  const colSpan = controlaEstoque ? 9 : 3;
  return (
    <>
      <tr
        className="border-b border-line/70 cursor-pointer hover:bg-surface-lighter/60"
        onClick={onToggle}
      >
        <td className="px-3 py-2 font-medium tabular-nums whitespace-nowrap">
          {aberto ? '▾ ' : '▸ '}
          {dia.label}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{formatQty(dia.quantidadeVendida)}</td>
        <td className="px-3 py-2 text-right tabular-nums font-semibold text-brand-600">
          {formatCurrency(dia.receita)}
        </td>
        {controlaEstoque && (
          <>
            <td className="px-3 py-2 text-right tabular-nums">{formatQty(dia.entradas)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatQty(dia.saidasVenda)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatQty(dia.estornos)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatQty(dia.outros)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatQty(dia.ajustes)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatQty(dia.deltaEstoque)}</td>
          </>
        )}
      </tr>
      {aberto && dia.movimentos.length > 0 && (
        <tr className="border-b border-line bg-surface-lighter/40">
          <td colSpan={colSpan} className="px-2 py-2 sm:px-3">
            <div className="overflow-x-auto rounded-lg border border-line/80 bg-surface">
              <table className="min-w-full text-xs">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] text-ink-faint">
                    <th className="px-2 py-1.5 font-semibold whitespace-nowrap">Hora</th>
                    <th className="px-2 py-1.5 font-semibold">Tipo</th>
                    <th className="px-2 py-1.5 font-semibold">Quem</th>
                    <th className="px-2 py-1.5 font-semibold">Obs.</th>
                    <th className="px-2 py-1.5 font-semibold text-right whitespace-nowrap">Qtd</th>
                  </tr>
                </thead>
                <tbody>
                  {dia.movimentos.map((mov) => {
                    const hora = new Date(mov.createdAt).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    return (
                      <tr key={mov.id} className="border-b border-line/60 last:border-b-0">
                        <td className="px-2 py-1.5 tabular-nums text-ink-muted whitespace-nowrap">{hora}</td>
                        <td className="px-2 py-1.5 font-medium text-ink whitespace-nowrap">
                          {TIPO_MOVIMENTO_LABEL[mov.tipo] ?? mov.tipo}
                        </td>
                        <td className="px-2 py-1.5 text-ink-muted whitespace-nowrap">
                          {mov.registradoPorNome?.trim() || '—'}
                        </td>
                        <td className="px-2 py-1.5 text-ink-faint max-w-[10rem] truncate" title={mov.observacao ?? undefined}>
                          {mov.observacao?.trim() || '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-ink whitespace-nowrap">
                          {formatMovimentoQty(mov.tipo, mov.quantidade)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
      {aberto && controlaEstoque && dia.movimentos.length === 0 && (
        <tr className="border-b border-line bg-surface-lighter/40">
          <td colSpan={colSpan} className="px-3 py-2 text-xs text-ink-faint">
            Sem lançamentos de estoque neste dia (só venda registrada).
          </td>
        </tr>
      )}
    </>
  );
}
