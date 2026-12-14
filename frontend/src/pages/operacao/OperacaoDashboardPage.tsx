import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, formatCurrency } from '../../lib/api';
import { PAYMENT_LABELS } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { getSocket } from '../../lib/socket';
import { Loading } from '../../components/Loading';
import { OperacaoDashboardProdutosTab } from '../../components/operacao/OperacaoDashboardProdutosTab';
import type { OperacaoDashboard } from '../../lib/operacao';
import {
  formatDuracaoTurnoMinutos,
  formatTurnoTitulo,
  pluralComandasOperacao,
} from '../../lib/operacao';

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function isoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function parseAba(searchParams: URLSearchParams): 'visao' | 'produtos' {
  return searchParams.get('aba') === 'produtos' ? 'produtos' : 'visao';
}

function parsePeriod(searchParams: URLSearchParams) {
  const now = new Date();
  const modo = searchParams.get('modo') === 'periodo' ? 'periodo' as const : 'mes' as const;
  const ano = Number.parseInt(searchParams.get('ano') ?? String(now.getFullYear()), 10);
  const mes = Number.parseInt(searchParams.get('mes') ?? String(now.getMonth() + 1), 10);
  const de = searchParams.get('de') ?? '';
  const ate = searchParams.get('ate') ?? '';
  if (modo === 'periodo') {
    return {
      modo,
      ano: Number.isFinite(ano) ? ano : now.getFullYear(),
      mes: Number.isFinite(mes) && mes >= 1 && mes <= 12 ? mes : now.getMonth() + 1,
      de: /^\d{4}-\d{2}-\d{2}$/.test(de) ? de : isoToday(),
      ate: /^\d{4}-\d{2}-\d{2}$/.test(ate) ? ate : isoToday(),
    };
  }
  if (!Number.isFinite(ano) || !Number.isFinite(mes) || mes < 1 || mes > 12) {
    return { modo: 'mes' as const, ano: now.getFullYear(), mes: now.getMonth() + 1, de: '', ate: '' };
  }
  return { modo: 'mes' as const, ano, mes, de: '', ate: '' };
}

function KpiCard({
  label,
  value,
  trend,
  hint,
}: {
  label: string;
  value: string;
  trend?: number | null;
  hint?: string;
}) {
  return (
    <div className="dashboard-kpi-card">
      <p className="section-label leading-snug">{label}</p>
      <p className="dashboard-kpi-value">{value}</p>
      <div className="dashboard-kpi-trend-slot">
        {trend != null ? (
          <p className={trend >= 0 ? 'text-success' : 'text-danger'}>
            {trend >= 0 ? '▲' : '▼'} {Math.abs(trend)}% vs mês anterior
          </p>
        ) : hint ? (
          <p className="text-ink-faint">{hint}</p>
        ) : (
          <span aria-hidden="true" className="invisible">
            —
          </span>
        )}
      </div>
    </div>
  );
}

function TurnoMetric({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-semibold tabular-nums text-ink leading-none">{value}</p>
      <p className="text-[11px] text-ink-faint mt-1 leading-none">{label}</p>
    </div>
  );
}

export function OperacaoDashboardPage() {
  const queryClient = useQueryClient();
  const { cervejaria } = useAuth();
  const { contexto } = useOperacaoContexto();
  const [searchParams, setSearchParams] = useSearchParams();
  const aba = useMemo(() => parseAba(searchParams), [searchParams]);
  const { modo, ano, mes, de, ate } = useMemo(() => parsePeriod(searchParams), [searchParams]);
  const [pontoVendaId, setPontoVendaId] = useState<string>('all');
  const [deDraft, setDeDraft] = useState(de);
  const [ateDraft, setAteDraft] = useState(ate);

  useEffect(() => {
    setDeDraft(de);
    setAteDraft(ate);
  }, [de, ate]);

  const pontos = contexto.ativo ? contexto.pontosVenda : [];
  const showPontoFilter = pontos.length > 1;
  const pontoParam = showPontoFilter && pontoVendaId !== 'all' ? pontoVendaId : undefined;

  const now = new Date();
  const isCurrentMonth = modo === 'mes' && ano === now.getFullYear() && mes === now.getMonth() + 1;
  const canGoNext =
    modo === 'mes'
    && (ano < now.getFullYear() || (ano === now.getFullYear() && mes < now.getMonth() + 1));

  const dashboardQuery = modo === 'periodo'
    ? `modo=periodo&de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`
    : `modo=mes&ano=${ano}&mes=${mes}`;

  const withAba = (params: Record<string, string>) =>
    (aba === 'produtos' ? { ...params, aba: 'produtos' } : params);

  const { data, isLoading } = useQuery({
    queryKey: ['operacao-dashboard', modo, ano, mes, de, ate, pontoParam],
    queryFn: () =>
      api.get<OperacaoDashboard>(
        `/api/operacao/dashboard?${dashboardQuery}${
          pontoParam ? `&pontoVendaId=${encodeURIComponent(pontoParam)}` : ''
        }`,
      ),
    staleTime: 30_000,
    enabled: aba === 'visao',
  });

  useEffect(() => {
    const socket = getSocket();
    const invalidate = () => queryClient.invalidateQueries({ queryKey: ['operacao-dashboard'] });
    socket.on('operacao:comanda-atualizada', invalidate);
    return () => {
      socket.off('operacao:comanda-atualizada', invalidate);
    };
  }, [queryClient]);

  const goMonth = (delta: number) => {
    let newMes = mes + delta;
    let newAno = ano;
    if (newMes < 1) {
      newMes = 12;
      newAno -= 1;
    } else if (newMes > 12) {
      newMes = 1;
      newAno += 1;
    }
    if (newAno > now.getFullYear() || (newAno === now.getFullYear() && newMes > now.getMonth() + 1)) {
      return;
    }
    setSearchParams(withAba({ modo: 'mes', ano: String(newAno), mes: String(newMes) }));
  };

  const setModoMes = () => setSearchParams(withAba({ modo: 'mes', ano: String(ano), mes: String(mes) }));
  const setModoPeriodo = () => {
    const hoje = isoToday();
    setSearchParams(withAba({ modo: 'periodo', de: de || hoje, ate: ate || hoje }));
  };
  const aplicarPeriodo = () => {
    if (!deDraft || !ateDraft) return;
    setSearchParams(withAba({ modo: 'periodo', de: deDraft, ate: ateDraft }));
  };
  const setAba = (next: 'visao' | 'produtos') => {
    if (modo === 'periodo') {
      setSearchParams(
        next === 'produtos'
          ? { modo: 'periodo', de, ate, aba: 'produtos' }
          : { modo: 'periodo', de, ate },
      );
      return;
    }
    setSearchParams(
      next === 'produtos'
        ? { modo: 'mes', ano: String(ano), mes: String(mes), aba: 'produtos' }
        : { modo: 'mes', ano: String(ano), mes: String(mes) },
    );
  };

  const weeklyChart = useMemo(() => {
    const rows =
      data?.evolucaoSemanal.map((w) => ({
        name: w.label,
        receita: w.receita,
        comandas: w.comandas,
        ticket: w.comandas > 0 ? w.receita / w.comandas : 0,
      })) ?? [];
    const isEmpty = (r: { receita: number; comandas: number }) => r.receita === 0 && r.comandas === 0;
    let start = 0;
    let end = rows.length - 1;
    while (start <= end && isEmpty(rows[start])) start += 1;
    while (end >= start && isEmpty(rows[end])) end -= 1;
    return start > end ? rows : rows.slice(start, end + 1);
  }, [data?.evolucaoSemanal]);

  const annualChart = useMemo(
    () => data?.receitaAnual.map((m) => ({ name: m.label, receita: m.receita, comandas: m.comandas })) ?? [],
    [data?.receitaAnual],
  );

  const turnosChart = useMemo(
    () =>
      (data?.turnosRecentes ?? []).map((turno) => ({
        nome: formatTurnoTitulo(turno.abertoEm, turno.fechadoEm),
        dataLabel: new Date(turno.fechadoEm).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }),
        pontoNome: turno.pontoNome,
        receita: turno.receitaTotal,
        comandas: turno.comandasAtendidas,
        sessaoId: turno.sessaoId,
      })),
    [data?.turnosRecentes],
  );

  const turnosOrdenados = useMemo(
    () =>
      [...(data?.turnosRecentes ?? [])].sort(
        (a, b) => new Date(a.abertoEm).getTime() - new Date(b.abertoEm).getTime(),
      ),
    [data?.turnosRecentes],
  );

  const mesSelecionadoIdx = mes - 1;
  if (aba === 'visao' && (isLoading || !data)) return <Loading />;

  const resumo = data?.resumo;
  const porPagamento = data?.porPagamento ?? [];
  const porProduto = data?.porProduto ?? [];
  const porCombo = data?.porCombo ?? [];
  const porOpcional = data?.porOpcional ?? [];
  const porFuncionario = data?.porFuncionario ?? [];
  const turnosRecentes = data?.turnosRecentes ?? [];
  const comparativoPontos = data?.comparativoPontos ?? [];

  return (
    <div className="space-y-6 pb-6">
      <div>
        <p className="page-eyebrow">Visão geral</p>
        <h1 className="page-title">{cervejaria?.nome ?? 'Quadro'}</h1>
        <p className="page-subtitle">{modo === 'periodo' ? 'Performance no período selecionado' : 'Performance mensal do operacao'}</p>
      </div>

      <div
        className="grid w-full max-w-sm grid-cols-2 gap-1 rounded-xl border border-line bg-surface-lighter p-1"
        role="tablist"
        aria-label="Seção do quadro"
      >
        <button
          type="button"
          role="tab"
          aria-selected={aba === 'visao'}
          onClick={() => setAba('visao')}
          className={`min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors ${
            aba === 'visao' ? 'bg-brand-600 text-on-brand shadow-sm' : 'text-ink-muted hover:text-ink'
          }`}
        >
          Visão
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={aba === 'produtos'}
          onClick={() => setAba('produtos')}
          className={`min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors ${
            aba === 'produtos' ? 'bg-brand-600 text-on-brand shadow-sm' : 'text-ink-muted hover:text-ink'
          }`}
        >
          Produtos
        </button>
      </div>

      <div className="space-y-3">
        <div className="min-w-0 space-y-2">
          <span className="section-label block">Per&#237;odo</span>
          <div className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface p-1.5 sm:flex-row sm:items-stretch">
            <div
              className="grid w-full shrink-0 grid-cols-2 gap-1 rounded-xl bg-surface-lighter p-1 sm:w-44"
              role="tablist"
              aria-label="Tipo de período"
            >
              <button
                type="button"
                role="tab"
                aria-selected={modo === 'mes'}
                onClick={setModoMes}
                className={`min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors ${
                  modo === 'mes' ? 'bg-brand-600 text-on-brand shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Mês
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modo === 'periodo'}
                onClick={setModoPeriodo}
                className={`min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors ${
                  modo === 'periodo' ? 'bg-brand-600 text-on-brand shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Intervalo
              </button>
            </div>

            {modo === 'mes' ? (
              <div className="flex min-w-0 flex-1 items-center gap-2 px-0.5">
                <button
                  type="button"
                  onClick={() => goMonth(-1)}
                  className="touch-btn-secondary min-h-9 min-w-9 shrink-0 px-0 text-base"
                  aria-label="Mês anterior"
                >
                  ◀
                </button>
                <p className="min-w-0 flex-1 text-center text-sm font-bold tabular-nums whitespace-nowrap sm:text-base">
                  {MESES[mesSelecionadoIdx]}/{ano}
                </p>
                <button
                  type="button"
                  onClick={() => goMonth(1)}
                  disabled={!canGoNext}
                  className="touch-btn-secondary min-h-9 min-w-9 shrink-0 px-0 text-base disabled:opacity-30"
                  aria-label="Próximo mês"
                >
                  ▶
                </button>
                {!isCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => setSearchParams(withAba({ modo: 'mes' }))}
                    className="touch-btn-secondary touch-btn-sm ml-1 shrink-0 px-3"
                  >
                    Mês atual
                  </button>
                )}
              </div>
            ) : (
              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-end">
                <label className="min-w-0 flex-1 text-xs text-ink-muted">
                  De
                  <input
                    type="date"
                    className="input mt-1 min-h-10"
                    value={deDraft}
                    max={isoToday()}
                    onChange={(e) => setDeDraft(e.target.value)}
                  />
                </label>
                <label className="min-w-0 flex-1 text-xs text-ink-muted">
                  Até
                  <input
                    type="date"
                    className="input mt-1 min-h-10"
                    value={ateDraft}
                    max={isoToday()}
                    onChange={(e) => setAteDraft(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="touch-btn-primary min-h-10 shrink-0 px-4 text-sm sm:self-end"
                  onClick={aplicarPeriodo}
                >
                  Aplicar
                </button>
              </div>
            )}
          </div>
        </div>

        {showPontoFilter && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="section-label shrink-0">Ponto</span>
            <button
              type="button"
              onClick={() => setPontoVendaId('all')}
              className={`min-h-9 rounded-xl px-3 text-sm font-semibold transition-colors ${
                pontoVendaId === 'all'
                  ? 'bg-brand-600 text-on-brand'
                  : 'bg-surface border border-line text-ink-muted'
              }`}
            >
              Todos
            </button>
            {pontos.map((ponto) => (
              <button
                key={ponto.id}
                type="button"
                onClick={() => setPontoVendaId(ponto.id)}
                className={`min-h-9 max-w-full truncate rounded-xl px-3 text-sm font-semibold transition-colors ${
                  pontoVendaId === ponto.id
                    ? 'bg-brand-600 text-on-brand'
                    : 'bg-surface border border-line text-ink-muted'
                }`}
              >
                {ponto.nome}
              </button>
            ))}
          </div>
        )}
      </div>

      {aba === 'produtos' ? (
        <OperacaoDashboardProdutosTab dashboardQuery={dashboardQuery} pontoParam={pontoParam} />
      ) : !resumo ? (
        <Loading />
      ) : (
      <>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
        <KpiCard
          label="Vendas no período"
          value={formatCurrency(resumo.receitaTotal)}
          trend={resumo.variacaoReceitaMesAnterior}
        />
        <KpiCard label="Recebido no período" value={formatCurrency(resumo.totalRecebido)} />
        <KpiCard
          label="Pendente do período"
          value={formatCurrency(resumo.pendentePeriodo ?? 0)}
          hint={`Em aberto hoje (todos os meses): ${formatCurrency(Number.isFinite(resumo.totalPendente) ? resumo.totalPendente : 0)}`}
        />
        <KpiCard label="Comandas atendidas" value={String(resumo.comandasAtendidas)} />
        <KpiCard label="Vendas avulsas" value={String(resumo.vendasAvulsas)} hint="Comandas tipo venda avulsa (sem mesa/ficha)" />
        <KpiCard
          label="Combos vendidos"
          value={String(resumo.combosVendidos ?? 0)}
          hint={`${formatCurrency(resumo.receitaCombo ?? 0)} · ${resumo.percentualReceitaCombo ?? 0}% do faturamento`}
        />
        <KpiCard label="Ticket médio" value={formatCurrency(resumo.ticketMedio)} />
        <KpiCard label="Itens vendidos" value={String(resumo.itensVendidos)} />
        <KpiCard
          label="Opcionais"
          value={formatCurrency(resumo.receitaOpcionais ?? 0)}
          hint={`${resumo.unidadesOpcionais ?? 0} un · ${resumo.percentualReceitaOpcionais ?? 0}% do faturamento`}
        />
        <KpiCard label="Turnos de caixa" value={String(resumo.turnosCaixa)} />
      </div>

      {resumo.historicoSemAtribuicao.count > 0 && (
        <div className="rounded-xl border border-line bg-surface-lighter/60 px-4 py-3 text-sm text-ink-soft">
          <strong className="text-ink">Histórico sem atribuição de caixa:</strong>{' '}
          {formatCurrency(resumo.historicoSemAtribuicao.total)} em {resumo.historicoSemAtribuicao.count} pagamentos.
          {' '}Esse valor já está incluído uma vez em “Recebido no período” e não compõe os totais dos turnos.
        </div>
      )}

      {resumo.receitaTotal === 0 && resumo.totalRecebido === 0 && turnosRecentes.length === 0 ? (
        <div className="card text-center py-16">
          <p className="text-4xl mb-3">📊</p>
          <p className="text-ink-muted">
            Nenhuma venda fechada {modo === 'periodo' ? `em ${data?.periodo.label ?? ''}` : `em ${MESES[mesSelecionadoIdx]} ${ano}`}
          </p>
        </div>
      ) : (
        <>
          {turnosRecentes.length > 0 && (
            <section className="space-y-4">
              <div className="card p-4 sm:p-5">
                <h2 className="section-label mb-4">{modo === 'periodo' ? 'Turnos encerrados no período' : 'Turnos encerrados no mês'}</h2>
                <div className="h-52 sm:h-60 -mx-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={turnosChart} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line-soft)" vertical={false} />
                      <XAxis hide />
                      <YAxis
                        tick={{ fill: 'var(--color-ink-faint)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => (v >= 1000 ? `R$${(v / 1000).toFixed(0)}k` : `R$${v}`)}
                        width={48}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0]?.payload as (typeof turnosChart)[number];
                          return (
                            <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg max-w-[14rem]">
                              <p className="font-semibold">{row.nome}</p>
                              <p className="text-xs text-ink-muted mt-0.5">
                                {row.dataLabel} · {row.pontoNome}
                              </p>
                              <p className="text-brand-600 font-bold tabular-nums mt-1">{formatCurrency(row.receita)}</p>
                              <p className="text-ink-muted text-xs mt-0.5">{pluralComandasOperacao(row.comandas)}</p>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="receita" fill="var(--color-chart-primary)" radius={[6, 6, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="card divide-y divide-line p-0 overflow-hidden">
                {turnosOrdenados.map((turno) => {
                  const turnoHref = searchParams.toString()
                    ? `/operacao/turnos/${turno.sessaoId}?${searchParams.toString()}`
                    : `/operacao/turnos/${turno.sessaoId}`;

                  return (
                    <Link
                      key={turno.sessaoId}
                      to={turnoHref}
                      className="block px-4 py-3.5 hover:bg-surface-lighter transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{formatTurnoTitulo(turno.abertoEm, turno.fechadoEm)}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold text-brand-600 text-lg tabular-nums leading-none">
                            {formatCurrency(turno.receitaTotal)}
                          </p>
                          <p className="text-[11px] text-ink-faint mt-1 leading-none">vendas do turno</p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                        <TurnoMetric value={pluralComandasOperacao(turno.comandasAtendidas)} label="atendidas" />
                        <TurnoMetric value={formatCurrency(turno.totalRecebido)} label="recebido" />
                        {(turno.fiadoQuitadoDepois ?? 0) > 0 && (
                          <TurnoMetric value={formatCurrency(turno.fiadoQuitadoDepois ?? 0)} label="fiado quitado depois" />
                        )}
                        <TurnoMetric value={formatCurrency(turno.ticketMedio)} label="ticket médio" />
                        <TurnoMetric value={`${formatCurrency(turno.receitaPorHora)}/h`} label="receita/h" />
                        <TurnoMetric
                          value={formatDuracaoTurnoMinutos(
                            Math.max(
                              1,
                              Math.round(
                                (new Date(turno.fechadoEm).getTime() - new Date(turno.abertoEm).getTime()) / 60_000,
                              ),
                            ),
                          )}
                          label="duração"
                        />
                        {turno.vendasAvulsas > 0 && (
                          <TurnoMetric value={String(turno.vendasAvulsas)} label="vendas avulsas" />
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {comparativoPontos.length > 1 && (
            <section className="space-y-3">
              <h2 className="section-label">Comparativo por ponto de venda</h2>
              <div className="card divide-y divide-line p-0 overflow-hidden">
                {comparativoPontos.map((ponto, i) => (
                  <div key={ponto.pontoVendaId} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="text-xs font-bold text-brand-600">{i + 1}</span>
                      <div>
                        <p className="font-semibold truncate">{ponto.nome}</p>
                        <p className="text-xs text-ink-faint">
                          {ponto.turnos} turno(s) · {ponto.comandasAtendidas} comandas
                        </p>
                      </div>
                    </div>
                    <p className="font-bold text-brand-600 tabular-nums shrink-0">
                      {formatCurrency(ponto.receitaTotal)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card p-4 sm:p-5">
            <h2 className="section-label mb-4">{modo === 'periodo' ? 'Evolução diária' : 'Evolução semanal'}</h2>
            <div className="h-60 sm:h-72 -mx-1">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={weeklyChart} margin={{ top: 20, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line-soft)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: 'var(--color-ink-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis
                    yAxisId="receita"
                    tick={{ fill: 'var(--color-ink-faint)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (v >= 1000 ? `R$${(v / 1000).toFixed(0)}k` : `R$${v}`)}
                    width={48}
                  />
                  <YAxis
                    yAxisId="comandas"
                    orientation="right"
                    allowDecimals={false}
                    tick={{ fill: 'var(--color-purple)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={28}
                  />
                  <Legend verticalAlign="top" align="right" height={28} iconType="circle" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                  <Bar yAxisId="receita" dataKey="receita" name="Receita" fill="var(--color-chart-primary)" radius={[6, 6, 0, 0]} maxBarSize={52}>
                    <LabelList
                      dataKey="receita"
                      position="top"
                      fill="var(--color-ink-faint)"
                      fontSize={10}
                      formatter={(v) => {
                        const n = typeof v === 'number' ? v : Number(v);
                        return n > 0 ? (n >= 1000 ? `R$${(n / 1000).toFixed(1)}k` : `R$${n.toFixed(0)}`) : '';
                      }}
                    />
                  </Bar>
                  <Line
                    yAxisId="comandas"
                    type="monotone"
                    dataKey="comandas"
                    name="Comandas"
                    stroke="var(--color-purple)"
                    strokeWidth={2.5}
                    dot={{ fill: 'var(--color-purple)', strokeWidth: 0, r: 3.5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="grid lg:grid-cols-2 gap-5">
            <section className="card p-4 sm:p-5 space-y-4">
              <h2 className="section-label">Recebimentos por forma</h2>
              {porPagamento.map((p) => (
                <div key={p.forma} className="space-y-1.5">
                  <div className="flex justify-between text-sm gap-2">
                    <span className="font-medium">{PAYMENT_LABELS[p.forma as keyof typeof PAYMENT_LABELS] ?? p.forma}</span>
                    <span className="tabular-nums text-ink-soft shrink-0">
                      {formatCurrency(p.valor)} · {p.percentual}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface-lighter overflow-hidden">
                    <div className="chart-bar-fill" style={{ width: `${Math.max(p.percentual, 4)}%` }} />
                  </div>
                </div>
              ))}
            </section>

            <section className="card p-4 sm:p-5">
              <h2 className="section-label mb-2">Produtos mais vendidos</h2>
              <p className="mb-2 text-xs text-ink-faint">Solto = fora de combo · Em combo = componente de um combo</p>
              <div className="divide-y divide-line">
                {porProduto.map((p, i) => (
                  <div key={p.produtoId} className="flex items-center gap-4 py-3">
                    <span className="w-6 shrink-0 text-sm font-bold text-ink-faint tabular-nums">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{p.nome}</p>
                      <p className="text-xs text-ink-faint">
                        {p.quantidade} un · {p.percentual}% do faturamento
                      </p>
                      <p className="text-xs text-ink-faint">
                        {p.quantidadeSolta ?? 0} soltas ({formatCurrency(p.receitaSolta ?? 0)})
                        {' · '}
                        {p.quantidadeEmCombo ?? 0} em combo ({formatCurrency(p.receitaEmCombo ?? 0)})
                      </p>
                    </div>
                    <p className="font-bold text-brand-600 tabular-nums shrink-0">{formatCurrency(p.receita)}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {porCombo.length > 0 && (
            <section className="card p-4 sm:p-5">
              <h2 className="section-label mb-2">Combos mais vendidos</h2>
              <p className="mb-2 text-xs text-ink-faint">Quantidade = lançamentos de combo no período (comandas fechadas)</p>
              <div className="divide-y divide-line">
                {porCombo.map((c, i) => (
                  <div key={c.comboProdutoId} className="flex items-center gap-4 py-3">
                    <span className="w-6 shrink-0 text-sm font-bold text-ink-faint tabular-nums">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{c.nome}</p>
                      <p className="text-xs text-ink-faint">
                        {c.quantidade} combo{c.quantidade === 1 ? '' : 's'} · {c.percentual}% do faturamento
                      </p>
                    </div>
                    <p className="font-bold text-brand-600 tabular-nums shrink-0">{formatCurrency(c.receita)}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {porOpcional.length > 0 && (
            <section className="card p-4 sm:p-5">
              <h2 className="section-label mb-2">Opcionais mais vendidos</h2>
              <p className="mb-2 text-xs text-ink-faint">Receita só do adicional do opcional (comandas fechadas)</p>
              <div className="divide-y divide-line">
                {porOpcional.map((o, i) => (
                  <div key={o.opcionalId} className="flex items-center gap-4 py-3">
                    <span className="w-6 shrink-0 text-sm font-bold text-ink-faint tabular-nums">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{o.nome}</p>
                      <p className="text-xs text-ink-faint">
                        {o.quantidade} un · {o.percentual}% do faturamento
                      </p>
                    </div>
                    <p className="font-bold text-brand-600 tabular-nums shrink-0">{formatCurrency(o.receita)}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {porFuncionario.length > 0 && (
            <section className="space-y-3">
              <h2 className="section-label">Receita × funcionário</h2>
              <div className="card divide-y divide-line p-0 overflow-hidden">
                {porFuncionario.map((f) => (
                  <div key={f.usuarioId ?? f.nome} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{f.nome}</p>
                      <p className="text-xs text-ink-faint">{f.comandas} comandas fechadas</p>
                    </div>
                    <p className="font-bold text-brand-600 tabular-nums shrink-0">{formatCurrency(f.receita)}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {modo === 'mes' && (
      <section className="card p-4 sm:p-5">
        <h2 className="section-label mb-4">Receita mês a mês · {data?.anoVigente}</h2>
        <div className="h-64 sm:h-72 -mx-1">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={annualChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line-soft)" vertical={false} />
              <XAxis dataKey="name" tick={{ fill: 'var(--color-ink-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis
                tick={{ fill: 'var(--color-ink-faint)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => (v >= 1000 ? `R$${(v / 1000).toFixed(0)}k` : `R$${v}`)}
                width={48}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">
                      <p className="font-semibold">{label}</p>
                      <p className="text-brand-600 font-bold tabular-nums">{formatCurrency(payload[0]?.value as number)}</p>
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="receita"
                stroke="var(--color-chart-primary)"
                strokeWidth={2.5}
                dot={{ fill: 'var(--color-chart-primary)', strokeWidth: 0, r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
      )}
      </>
      )}
    </div>
  );
}
