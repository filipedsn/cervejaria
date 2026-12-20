import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { getSocket } from '../../lib/socket';
import { Loading } from '../../components/Loading';
import { IconChevronLeft, IconChevronRight } from '../../components/NavIcons';
import { OperacaoDashboardProdutosTab } from '../../components/operacao/OperacaoDashboardProdutosTab';
import { QuadroVisao } from '../../components/operacao/QuadroVisao';
import type { OperacaoDashboard } from '../../lib/operacao';
import { MESES } from '../../lib/quadro';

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

const dataCurta = (iso: string) => iso.split('-').reverse().join('/');

export function OperacaoDashboardPage() {
  const queryClient = useQueryClient();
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

  const { data, isLoading, isError, refetch } = useQuery({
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

  if (aba === 'visao' && isError && !data) {
    return (
      <div role="alert" className="alert-error flex flex-wrap items-center justify-between gap-3">
        Não foi possível carregar o quadro.
        <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => void refetch()}>Tentar novamente</button>
      </div>
    );
  }
  if (aba === 'visao' && (isLoading || !data)) return <Loading />;

  return (
    <div className="quadro">
      <div className="quadro-topo">
        <h1 className="page-title">Quadro</h1>
        <div className="quadro-abas" role="tablist" aria-label="Seção do quadro">
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'visao'}
            onClick={() => setAba('visao')}
            className={aba === 'visao' ? 'aba-aberta' : ''}
          >
            Visão
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'produtos'}
            onClick={() => setAba('produtos')}
            className={aba === 'produtos' ? 'aba-aberta' : ''}
          >
            Produtos
          </button>
        </div>
        <div className="quadro-periodo">
          {modo === 'mes' ? (
            <div className="quadro-mes">
              <button type="button" onClick={() => goMonth(-1)} aria-label="Mês anterior">
                <IconChevronLeft />
              </button>
              <p>
                <span className="lg:hidden">{MESES[mes - 1].slice(0, 3)}/{ano}</span>
                <span className="max-lg:hidden">{MESES[mes - 1]}/{ano}</span>
              </p>
              <button type="button" onClick={() => goMonth(1)} disabled={!canGoNext} aria-label="Próximo mês">
                <IconChevronRight />
              </button>
            </div>
          ) : (
            <p className="quadro-intervalo">
              <span>{dataCurta(de)}</span> <span>a {dataCurta(ate)}</span>
            </p>
          )}
          <div className="quadro-abas" role="tablist" aria-label="Tipo de período">
            <button
              type="button"
              role="tab"
              aria-selected={modo === 'mes'}
              onClick={setModoMes}
              className={modo === 'mes' ? 'aba-aberta' : ''}
            >
              Mês
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modo === 'periodo'}
              onClick={setModoPeriodo}
              className={modo === 'periodo' ? 'aba-aberta' : ''}
            >
              Intervalo
            </button>
          </div>
        </div>
      </div>

      {modo === 'periodo' && (
        <div className="quadro-datas">
          <label>
            De
            <input type="date" className="input mt-1" value={deDraft} max={isoToday()} onChange={(e) => setDeDraft(e.target.value)} />
          </label>
          <label>
            Até
            <input type="date" className="input mt-1" value={ateDraft} max={isoToday()} onChange={(e) => setAteDraft(e.target.value)} />
          </label>
          <button type="button" className="touch-btn-primary" onClick={aplicarPeriodo}>
            Aplicar
          </button>
        </div>
      )}

      {(showPontoFilter || (modo === 'mes' && !isCurrentMonth)) && (
        <div className="flex flex-wrap items-center gap-2">
          {modo === 'mes' && !isCurrentMonth && (
            <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => setSearchParams(withAba({ modo: 'mes' }))}>
              Mês atual
            </button>
          )}
          {showPontoFilter && [{ id: 'all', nome: 'Todos' }, ...pontos].map((ponto) => (
            <button
              key={ponto.id}
              type="button"
              aria-pressed={pontoVendaId === ponto.id}
              onClick={() => setPontoVendaId(ponto.id)}
              className="turno-filtro max-w-full truncate"
            >
              {ponto.nome}
            </button>
          ))}
        </div>
      )}

      {aba === 'produtos' || !data ? (
        <OperacaoDashboardProdutosTab dashboardQuery={dashboardQuery} pontoParam={pontoParam} />
      ) : (
        <QuadroVisao
          data={data}
          modo={modo}
          ano={ano}
          mes={mes}
          emAndamento={isCurrentMonth}
          comPonto={showPontoFilter}
          filtro={searchParams.toString()}
        />
      )}
    </div>
  );
}
