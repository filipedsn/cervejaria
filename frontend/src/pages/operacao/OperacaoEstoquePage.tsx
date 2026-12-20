import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { Loading } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { usePollInterval } from '../../hooks/usePollInterval';
import { useAuth } from '../../contexts/AuthContext';
import { invalidateOnboardingReadiness } from '../../lib/onboarding';
import { IconSearch } from '../../components/NavIcons';
import {
  TIPOS_SAIDA_ESTOQUE,
  type SaldoEstoque,
  type TipoSaidaEstoque,
  normalizeCategoriaProduto,
} from '../../lib/operacao';

type Dialogo = 'nenhum' | 'entrada' | 'saida' | 'ajuste';

function parseQuantidadeEstoque(value: string) {
  return Number(value.trim().replace(',', '.'));
}

function formatarQuantidade(valor: number) {
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

/** Saldo atual e o que fica depois do movimento, para a pessoa conferir antes de confirmar. */
function SaldoDoMovimento({ produto, depois, rotuloDepois = 'Saldo depois' }: { produto: SaldoEstoque | null; depois: number | null; rotuloDepois?: string }) {
  if (!produto) return null;
  return (
    <dl className="estoque-saldo">
      <div><dt>Saldo atual</dt><dd className={produto.quantidade <= 0 ? 'text-danger' : undefined}>{formatarQuantidade(produto.quantidade)} {produto.unidadeEstoque}</dd></div>
      <div><dt>{rotuloDepois}</dt><dd>{depois === null ? '—' : `${formatarQuantidade(depois)} ${produto.unidadeEstoque}`}</dd></div>
    </dl>
  );
}

function normalizarBuscaEstoque(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
}

export function OperacaoEstoquePage() {
  const queryClient = useQueryClient();
  const { contexto, isLoading: isContextoLoading } = useOperacaoContexto();
  const { isDono, canPermission } = useAuth();
  const podeMovimentar = canPermission('inventory.adjust');
  const pontosVenda = contexto.ativo ? contexto.pontosVenda : [];

  const [pontoVendaId, setPontoVendaId] = useState('');
  const [buscaProduto, setBuscaProduto] = useState('');
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [sugestaoAtiva, setSugestaoAtiva] = useState(0);
  const [dialogo, setDialogo] = useState<Dialogo | 'minimo'>('nenhum');
  const [produtoSelecionado, setProdutoSelecionado] = useState<SaldoEstoque | null>(null);
  const [quantidade, setQuantidade] = useState('1');
  const [quantidadeNova, setQuantidadeNova] = useState('');
  const [estoqueMinimo, setEstoqueMinimo] = useState('');
  const [tipoSaida, setTipoSaida] = useState<TipoSaidaEstoque>('PERDA');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState('');

  const pontoAtivo = pontoVendaId || pontosVenda[0]?.id || '';
  const pollMs = usePollInterval(30_000);

  const { data: saldos, isLoading } = useQuery({
    queryKey: ['operacao-estoque', pontoAtivo],
    queryFn: () => api.get<SaldoEstoque[]>(`/api/operacao/estoque?pontoVendaId=${pontoAtivo}`),
    enabled: Boolean(pontoAtivo),
    refetchInterval: pollMs,
  });

  const saldosOrdenados = [...(saldos ?? [])].sort((a, b) => {
    const prioridade = { OUT_OF_STOCK: 0, LOW: 1, NORMAL: 2 };
    return prioridade[a.statusEstoque] - prioridade[b.statusEstoque];
  });
  const termoBusca = normalizarBuscaEstoque(buscaProduto);
  const produtosFiltrados = termoBusca
    ? saldosOrdenados.filter((item) => normalizarBuscaEstoque(item.nome).includes(termoBusca))
    : saldosOrdenados;
  const sugestoesProduto = termoBusca
    ? [...produtosFiltrados]
      .sort((a, b) => {
        const aComecaComTermo = normalizarBuscaEstoque(a.nome).startsWith(termoBusca);
        const bComecaComTermo = normalizarBuscaEstoque(b.nome).startsWith(termoBusca);
        return Number(bComecaComTermo) - Number(aComecaComTermo) || a.nome.localeCompare(b.nome, 'pt-BR');
      })
      .slice(0, 6)
    : [];
  const mostrarSugestoes = buscaAberta && sugestoesProduto.length > 0;

  const selecionarSugestao = (produto: SaldoEstoque) => {
    setBuscaProduto(produto.nome);
    setBuscaAberta(false);
    setSugestaoAtiva(0);
  };

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: ['operacao-estoque', pontoAtivo] });
  };

  const fecharDialogo = () => {
    setDialogo('nenhum');
    setProdutoSelecionado(null);
    setQuantidade('1');
    setQuantidadeNova('');
    setEstoqueMinimo('');
    setObservacao('');
    setErro('');
  };

  const abrirEntrada = (produto: SaldoEstoque) => {
    setProdutoSelecionado(produto);
    setQuantidade('1');
    setObservacao('');
    setErro('');
    setDialogo('entrada');
  };

  const abrirSaida = (produto: SaldoEstoque) => {
    setProdutoSelecionado(produto);
    setQuantidade('1');
    setTipoSaida('PERDA');
    setObservacao('');
    setErro('');
    setDialogo('saida');
  };

  const abrirAjuste = (produto: SaldoEstoque) => {
    setProdutoSelecionado(produto);
    setQuantidadeNova(String(produto.quantidade));
    setObservacao('');
    setErro('');
    setDialogo('ajuste');
  };

  const abrirMinimo = (produto: SaldoEstoque) => {
    setProdutoSelecionado(produto);
    setEstoqueMinimo(produto.estoqueMinimo === null ? '' : String(produto.estoqueMinimo));
    setErro('');
    setDialogo('minimo');
  };

  const entrada = useMutation({
    mutationFn: () =>
      api.post<SaldoEstoque[]>('/api/operacao/estoque/entrada', {
        pontoVendaId: pontoAtivo,
        produtoId: produtoSelecionado!.produtoId,
        quantidade: parseQuantidadeEstoque(quantidade),
        observacao: observacao.trim() || undefined,
      }),
    onSuccess: () => {
      invalidar();
      invalidateOnboardingReadiness(queryClient);
      fecharDialogo();
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível repor'),
  });

  const saida = useMutation({
    mutationFn: () =>
      api.post<SaldoEstoque[]>('/api/operacao/estoque/saida', {
        pontoVendaId: pontoAtivo,
        produtoId: produtoSelecionado!.produtoId,
        tipo: tipoSaida,
        quantidade: parseQuantidadeEstoque(quantidade),
        observacao: observacao.trim() || undefined,
      }),
    onSuccess: () => {
      invalidar();
      invalidateOnboardingReadiness(queryClient);
      fecharDialogo();
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível registrar a saída'),
  });

  const ajuste = useMutation({
    mutationFn: () =>
      api.post<SaldoEstoque[]>('/api/operacao/estoque/ajuste', {
        pontoVendaId: pontoAtivo,
        produtoId: produtoSelecionado!.produtoId,
        quantidadeNova: parseQuantidadeEstoque(quantidadeNova),
        observacao: observacao.trim() || undefined,
      }),
    onSuccess: () => {
      invalidar();
      invalidateOnboardingReadiness(queryClient);
      fecharDialogo();
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível ajustar'),
  });

  const minimo = useMutation({
    mutationFn: () =>
      api.put<SaldoEstoque[]>('/api/operacao/estoque/minimo', {
        pontoVendaId: pontoAtivo,
        produtoId: produtoSelecionado!.produtoId,
        estoqueMinimo: estoqueMinimo === '' ? null : parseQuantidadeEstoque(estoqueMinimo),
      }),
    onSuccess: () => {
      invalidar();
      fecharDialogo();
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível salvar o aviso'),
  });

  const criarLocalEstoque = useMutation({
    mutationFn: () => api.post<{ id: string }>('/api/operacao/pontos-venda', { nome: 'Estoque principal' }),
    onSuccess: async (pontoVenda) => {
      setPontoVendaId(pontoVenda.id);
      await queryClient.invalidateQueries({ queryKey: ['operacao-contexto'] });
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível criar o local de estoque'),
  });

  if (isContextoLoading) return <Loading />;
  if (isLoading) return <Loading />;

  if (pontosVenda.length === 0) {
    return (
      <div className="space-y-3">
        <EmptyState
          title="Estoque sem local vinculado"
          description="Os saldos são organizados por local. Crie um local principal para começar a lançar e ajustar o estoque; isso não abre um caixa."
        />
        {isDono && (
          <div className="space-y-2">
            {erro && <div className="alert-error">{erro}</div>}
            <button
              type="button"
              className="touch-btn-primary w-full"
              onClick={() => { setErro(''); criarLocalEstoque.mutate(); }}
              disabled={criarLocalEstoque.isPending}
            >
              {criarLocalEstoque.isPending ? 'Criando local...' : 'Criar estoque principal'}
            </button>
          </div>
        )}
      </div>
    );
  }

  const qtd = parseQuantidadeEstoque(quantidade);
  const qtdValida = quantidade.trim() !== '' && Number.isFinite(qtd) && qtd > 0;
  const contada = parseQuantidadeEstoque(quantidadeNova);
  const contadaValida = quantidadeNova.trim() !== '' && Number.isFinite(contada) && contada >= 0;

  return (
    <div className="space-y-4 pb-2">
      <h1 className="page-title">Estoque</h1>
      {pontosVenda.length > 1 && (
        <div>
          <label className="label">Ponto de venda</label>
          <select
            className="input"
            value={pontoAtivo}
            onChange={(e) => setPontoVendaId(e.target.value)}
          >
            {pontosVenda.map((ponto) => (
              <option key={ponto.id} value={ponto.id}>
                {ponto.nome}
              </option>
            ))}
          </select>
        </div>
      )}

      {!saldos || saldos.length === 0 ? (
        <EmptyState
          icon="📦"
          title="Nenhum produto com estoque"
          description="Marque produtos no catálogo para controlar saldo."
        />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="relative sm:col-span-2">
            <label className="sr-only" htmlFor="busca-produto-estoque">Buscar produto pelo nome</label>
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint" />
              <input
                id="busca-produto-estoque"
                className="input estoque-busca"
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={mostrarSugestoes}
                aria-controls={mostrarSugestoes ? 'sugestoes-produto-estoque' : undefined}
                aria-activedescendant={mostrarSugestoes ? `sugestao-produto-estoque-${sugestaoAtiva}` : undefined}
                autoComplete="off"
                placeholder="Buscar produto pelo nome"
                data-audit-search=""
                value={buscaProduto}
                onFocus={() => { if (termoBusca) setBuscaAberta(true); }}
                onBlur={() => setBuscaAberta(false)}
                onChange={(event) => {
                  setBuscaProduto(event.target.value);
                  setBuscaAberta(true);
                  setSugestaoAtiva(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setBuscaAberta(false);
                    return;
                  }
                  if (!mostrarSugestoes) return;
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setSugestaoAtiva((atual) => (atual + 1) % sugestoesProduto.length);
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setSugestaoAtiva((atual) => (atual - 1 + sugestoesProduto.length) % sugestoesProduto.length);
                  } else if (event.key === 'Enter') {
                    event.preventDefault();
                    selecionarSugestao(sugestoesProduto[sugestaoAtiva]);
                  }
                }}
                data-audit="operacao-estoque-busca"
              />
              {buscaProduto && (
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 px-3 text-ink-faint"
                  aria-label="Limpar busca de produto"
                  onClick={() => { setBuscaProduto(''); setBuscaAberta(false); setSugestaoAtiva(0); }}
                >
                  ×
                </button>
              )}
            </div>
            {mostrarSugestoes && (
              <ul
                id="sugestoes-produto-estoque"
                role="listbox"
                aria-label="Produtos encontrados"
                className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-line bg-surface shadow-lg"
              >
                {sugestoesProduto.map((produto, index) => (
                  <li key={produto.produtoId}>
                    <button
                      id={`sugestao-produto-estoque-${index}`}
                      type="button"
                      role="option"
                      aria-selected={index === sugestaoAtiva}
                      className={`w-full px-4 py-3 text-left text-sm ${index === sugestaoAtiva ? 'bg-brand-50 text-brand-700' : 'hover:bg-surface-lighter'}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setSugestaoAtiva(index)}
                      onClick={() => selecionarSugestao(produto)}
                    >
                      <span className="block truncate font-semibold">{produto.nome}</span>
                      {produto.categoria && <span className="block text-xs text-ink-faint">{normalizeCategoriaProduto(produto.categoria)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {termoBusca && (
              <p className="mt-1 text-xs text-ink-faint" aria-live="polite">
                {produtosFiltrados.length === 1 ? '1 produto encontrado' : `${produtosFiltrados.length} produtos encontrados`}
              </p>
            )}
          </div>
          {produtosFiltrados.length === 0 ? (
            <div className="sm:col-span-2">
              <EmptyState title="Nenhum produto encontrado" description="Tente outro nome ou limpe a busca para ver todo o estoque." />
            </div>
          ) : produtosFiltrados.map((item) => (
            <div key={item.produtoId} className="estoque-item">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="truncate font-semibold text-ink">{item.nome}</p>
                    {item.statusEstoque === 'OUT_OF_STOCK' && <span className="estoque-selo estoque-selo-esgotado">Esgotado</span>}
                  </div>
                  <p className="text-sm text-ink-muted">
                    {[item.categoria ? normalizeCategoriaProduto(item.categoria) : '', item.estoqueMinimo !== null ? `avisa com ${formatarQuantidade(item.estoqueMinimo)}` : ''].filter(Boolean).join(' · ')}
                  </p>
                  {item.statusEstoque === 'LOW' && (
                    <p className="estoque-selo estoque-selo-baixo">Estoque baixo · restam {formatarQuantidade(item.quantidade)} {item.unidadeEstoque}</p>
                  )}
                </div>
                <span className={`shrink-0 text-xl font-bold tabular-nums ${item.statusEstoque === 'OUT_OF_STOCK' ? 'text-danger' : 'text-ink'}`}>
                  {formatarQuantidade(item.quantidade)} {item.unidadeEstoque}
                </span>
              </div>

              {podeMovimentar && <div className="grid grid-cols-3 gap-2">
                <button type="button" className="touch-btn-primary touch-btn-sm" onClick={() => abrirEntrada(item)} data-audit="operacao-estoque-repor">
                  Repor
                </button>
                <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => abrirSaida(item)} data-audit="operacao-estoque-saida">
                  Saída
                </button>
                <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => abrirAjuste(item)} data-audit="operacao-estoque-ajustar" data-onboarding-target="operacao-adjust-stock">
                  Ajustar
                </button>
              </div>}
              {isDono && (
                <button type="button" className="estoque-aviso" onClick={() => abrirMinimo(item)} data-audit="operacao-estoque-minimo">
                  {item.estoqueMinimo === null ? 'Definir aviso de estoque baixo' : `Avisar quando chegar a ${item.estoqueMinimo} ${item.unidadeEstoque}`}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal open={dialogo === 'entrada'} onClose={fecharDialogo} title={`Repor — ${produtoSelecionado?.nome ?? ''}`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!quantidade || parseQuantidadeEstoque(quantidade) <= 0) return setErro('Informe a quantidade');
            entrada.mutate();
          }}
        >
          {erro && <div className="alert-error">{erro}</div>}
          <SaldoDoMovimento produto={produtoSelecionado} depois={produtoSelecionado && qtdValida ? produtoSelecionado.quantidade + qtd : null} />
          <div>
            <label className="label" htmlFor="estoque-quantidade-entrada">Quantidade que chegou ({produtoSelecionado?.unidadeEstoque ?? 'un'})</label>
            <input
              id="estoque-quantidade-entrada"
              className="input text-base font-semibold"
              autoFocus
              inputMode={produtoSelecionado?.unidadeEstoque === 'L' ? 'decimal' : 'numeric'}
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor={`estoque-observacao-${dialogo}`}>Observação (opcional)</label>
            <input id={`estoque-observacao-${dialogo}`} className="input" placeholder={dialogo === 'entrada' ? 'Ex.: nota do fornecedor' : undefined} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" className="touch-btn-orange" onClick={fecharDialogo} data-audit="operacao-estoque-repor-cancelar">
              Cancelar
            </button>
            <button type="submit" className="touch-btn-primary" disabled={entrada.isPending} data-audit="operacao-estoque-repor-confirmar">
              {entrada.isPending ? 'Salvando...' : 'Confirmar reposição'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={dialogo === 'saida'} onClose={fecharDialogo} title={`Saída — ${produtoSelecionado?.nome ?? ''}`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!quantidade || parseQuantidadeEstoque(quantidade) <= 0) return setErro('Informe a quantidade');
            saida.mutate();
          }}
        >
          {erro && <div className="alert-error">{erro}</div>}
          <div>
            <label className="label">Motivo</label>
            <div className="segmented-control">
              {TIPOS_SAIDA_ESTOQUE.map((opcao) => (
                <button
                  key={opcao.valor}
                  type="button"
                  onClick={() => setTipoSaida(opcao.valor)}
                  className={`segmented-control-btn ${
                    tipoSaida === opcao.valor
                      ? 'segmented-control-btn-active'
                      : 'segmented-control-btn-inactive'
                  }`}
                >
                  {opcao.label}
                </button>
              ))}
            </div>
          </div>
          <SaldoDoMovimento produto={produtoSelecionado} depois={produtoSelecionado && qtdValida ? produtoSelecionado.quantidade - qtd : null} />
          <div>
            <label className="label" htmlFor="estoque-quantidade-saida">Quantidade que saiu ({produtoSelecionado?.unidadeEstoque ?? 'un'})</label>
            <input
              id="estoque-quantidade-saida"
              className="input text-base font-semibold"
              inputMode={produtoSelecionado?.unidadeEstoque === 'L' ? 'decimal' : 'numeric'}
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor={`estoque-observacao-${dialogo}`}>Observação (opcional)</label>
            <input id={`estoque-observacao-${dialogo}`} className="input" placeholder={dialogo === 'entrada' ? 'Ex.: nota do fornecedor' : undefined} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" className="touch-btn-orange" onClick={fecharDialogo} data-audit="operacao-estoque-saida-cancelar">
              Cancelar
            </button>
            <button type="submit" className="touch-btn-primary" disabled={saida.isPending} data-audit="operacao-estoque-saida-confirmar">
              {saida.isPending ? 'Salvando...' : 'Registrar saída'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={dialogo === 'ajuste'} onClose={fecharDialogo} title={`Ajustar — ${produtoSelecionado?.nome ?? ''}`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (quantidadeNova === '' || parseQuantidadeEstoque(quantidadeNova) < 0) {
              return setErro('Informe a quantidade contada');
            }
            ajuste.mutate();
          }}
        >
          {erro && <div className="alert-error">{erro}</div>}
          <SaldoDoMovimento produto={produtoSelecionado} rotuloDepois="Diferença" depois={produtoSelecionado && contadaValida ? contada - produtoSelecionado.quantidade : null} />
          <p className="text-sm text-ink-muted">
            {produtoSelecionado?.unidadeEstoque === 'L' ? 'Informe quantos litros existem fisicamente agora.' : 'Informe quantas unidades existem fisicamente agora.'} O sistema calcula a diferença.
          </p>
          <div>
            <label className="label" htmlFor="estoque-quantidade-contada">Quantidade contada ({produtoSelecionado?.unidadeEstoque ?? 'un'})</label>
            <input
              id="estoque-quantidade-contada"
              className="input text-base font-semibold"
              autoFocus
              inputMode={produtoSelecionado?.unidadeEstoque === 'L' ? 'decimal' : 'numeric'}
              value={quantidadeNova}
              onChange={(e) => setQuantidadeNova(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor={`estoque-observacao-${dialogo}`}>Observação (opcional)</label>
            <input id={`estoque-observacao-${dialogo}`} className="input" placeholder={dialogo === 'entrada' ? 'Ex.: nota do fornecedor' : undefined} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" className="touch-btn-orange" onClick={fecharDialogo} data-audit="operacao-estoque-ajuste-cancelar">
              Cancelar
            </button>
            <button type="submit" className="touch-btn-primary" disabled={ajuste.isPending} data-audit="operacao-estoque-ajuste-confirmar">
              {ajuste.isPending ? 'Salvando...' : 'Confirmar ajuste'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={dialogo === 'minimo'} onClose={fecharDialogo} title={`Aviso de estoque — ${produtoSelecionado?.nome ?? ''}`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const valorMinimo = parseQuantidadeEstoque(estoqueMinimo);
            if (estoqueMinimo !== '' && (valorMinimo < 0 || (produtoSelecionado?.unidadeEstoque === 'L' ? Math.abs(Math.round(valorMinimo * 1000) / 1000 - valorMinimo) > 1e-9 : !Number.isInteger(valorMinimo)))) {
              return setErro('Informe um número inteiro igual ou maior que zero');
            }
            minimo.mutate();
          }}
        >
          {erro && <div className="alert-error">{erro}</div>}
          <p className="text-sm text-ink-faint">Saldo atual: {produtoSelecionado?.quantidade.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) ?? 0} {produtoSelecionado?.unidadeEstoque}. Deixe vazio para não avisar quando estiver baixo.</p>
          <div>
            <label className="label">Avisar quando chegar a ({produtoSelecionado?.unidadeEstoque ?? 'un'})</label>
            <input className="input" autoFocus inputMode={produtoSelecionado?.unidadeEstoque === 'L' ? 'decimal' : 'numeric'} value={estoqueMinimo} onChange={(e) => setEstoqueMinimo(e.target.value)} placeholder={produtoSelecionado?.unidadeEstoque === 'L' ? 'Ex.: 5,5' : 'Ex.: 3'} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" className="touch-btn-orange" onClick={fecharDialogo} data-audit="operacao-estoque-minimo-cancelar">
              Cancelar
            </button>
            <button type="submit" className="touch-btn-primary" disabled={minimo.isPending} data-audit="operacao-estoque-minimo-confirmar">
              {minimo.isPending ? 'Salvando...' : 'Salvar aviso'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
