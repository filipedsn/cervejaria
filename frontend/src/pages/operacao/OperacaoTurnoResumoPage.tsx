import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, formatCurrency } from '../../lib/api';
import {
  FORMAS_PAGAMENTO,
  formatDuracaoTurnoMinutos,
  formatTurnoTitulo,
  pluralComandasOperacao,
  rotuloComanda,
  type ComandasTurnoPage,
  type RecebimentoDividaAnteriorTurno,
  type RelatorioTurnoCaixa,
} from '../../lib/operacao';
import { Loading } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { ComandaEspelhoTurnoModal } from '../../components/operacao/ComandaEspelhoTurnoModal';

type ChaveForma = 'dinheiro' | 'pix' | 'cartaoDebito' | 'cartaoCredito';

const CHAVE_DA_FORMA: Record<string, ChaveForma> = {
  DINHEIRO: 'dinheiro',
  PIX: 'pix',
  CARTAO_DEBITO: 'cartaoDebito',
  CARTAO_CREDITO: 'cartaoCredito',
};

const rotuloForma = (forma: string) => FORMAS_PAGAMENTO.find((item) => item.valor === forma)?.label ?? forma;
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const contarItens = (qtd: number) => (qtd === 0 ? 'sem itens' : qtd === 1 ? '1 item' : `${qtd} itens`);

function Voltar({ href }: { href: string }) {
  return (
    <Link to={href} aria-label="Voltar ao dashboard" className="turno-voltar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="m15 6-6 6 6 6" />
      </svg>
      Quadro
    </Link>
  );
}

function Secao({ titulo, nota, lado, testId, children }: { titulo: string; nota?: string; lado?: ReactNode; testId?: string; children: ReactNode }) {
  return (
    <section className="space-y-2" data-testid={testId}>
      <div className="turno-cabecalho">
        <h2 className="turno-titulo">{titulo}</h2>
        {lado}
      </div>
      {nota && <p className="turno-nota">{nota}</p>}
      {children}
    </section>
  );
}

function Linha({ rotulo, valor, destaque = false }: { rotulo: string; valor: number; destaque?: boolean }) {
  return (
    <div className={`turno-linha ${destaque ? 'font-bold' : ''}`}>
      <span>{rotulo}</span>
      <span className="turno-valor">{formatCurrency(valor)}</span>
    </div>
  );
}

function Diferenca({ valor }: { valor: number }) {
  if (valor === 0) return <span className="turno-selo turno-selo-ok">Confere</span>;
  return valor < 0
    ? <span className="turno-selo turno-selo-erro">Faltou {formatCurrency(-valor)}</span>
    : <span className="turno-selo turno-selo-atencao">Sobrou {formatCurrency(valor)}</span>;
}

export function OperacaoTurnoResumoPage() {
  const [comandaEspelho, setComandaEspelho] = useState<{ id: string; contexto: 'VENDA' | 'CANCELAMENTO_TURNO' | 'RECEBIMENTO_DIVIDA_ANTERIOR' } | null>(null);
  const [paginaComandas, setPaginaComandas] = useState(1);
  const [filtroComandas, setFiltroComandas] = useState<'TODOS' | 'COMANDAS' | 'AVULSAS' | 'CANCELADAS'>('TODOS');
  const { sessaoId } = useParams<{ sessaoId: string }>();
  const [searchParams] = useSearchParams();
  const dashboardHref = searchParams.toString()
    ? `/operacao/dashboard?${searchParams.toString()}`
    : '/operacao/dashboard';

  const { data, isLoading, isError } = useQuery({
    queryKey: ['operacao-turno-resumo', sessaoId],
    queryFn: () => api.get<RelatorioTurnoCaixa>(`/api/operacao/caixa/sessoes/${sessaoId}`),
    enabled: Boolean(sessaoId),
    retry: false,
  });

  useEffect(() => {
    setPaginaComandas(1);
    setFiltroComandas('TODOS');
    setComandaEspelho(null);
  }, [sessaoId]);

  const comandasTurnoQuery = useQuery({
    queryKey: ['operacao-turno-comandas', sessaoId, paginaComandas, filtroComandas],
    queryFn: () => api.get<ComandasTurnoPage>(`/api/operacao/caixa/sessoes/${encodeURIComponent(sessaoId!)}/comandas?${new URLSearchParams({ page: String(paginaComandas), pageSize: '25', tipo: filtroComandas })}`),
    enabled: Boolean(sessaoId),
    retry: false,
  });

  const recebimentosAnterioresQuery = useQuery({
    queryKey: ['operacao-turno-recebimentos-anteriores', sessaoId],
    queryFn: () => api.get<RecebimentoDividaAnteriorTurno[]>(`/api/operacao/caixa/sessoes/${encodeURIComponent(sessaoId!)}/recebimentos-anteriores`),
    enabled: Boolean(sessaoId),
    retry: false,
  });

  if (isLoading) return <Loading />;

  if (isError || !data) {
    return (
      <EmptyState
        title="Relatório disponível apenas para turnos encerrados"
        action={
          <Link to={dashboardHref} className="touch-btn-orange touch-btn-sm inline-block">
            Voltar ao dashboard
          </Link>
        }
      />
    );
  }

  const { caixa, pontoNome, abertoPorNome, fechadoPorNome } = data;
  const titulo = formatTurnoTitulo(caixa.abertoEm, caixa.fechadoEm!);
  const conferenciaFisicaPendente = data.conferenciaFisicaPendente ?? caixa.tipoEncerramento === 'ADMINISTRATIVO';
  const quem = `${pontoNome} · Aberto por ${abertoPorNome}${fechadoPorNome ? ` · Fechado por ${fechadoPorNome}` : ''}`;
  if (!data.dadosFinanceirosDisponiveis) {
    return (
      <div className="space-y-5 pb-6">
        <div>
          <Voltar href={dashboardHref} />
          <h1 className="page-title">{titulo}</h1>
          <p className="mt-1 text-sm text-ink-muted">{quem}</p>
        </div>
        <section className="turno-aviso turno-aviso-atencao" role="status">
          <h2 className="font-bold">Encerramento administrativo</h2>
          <p>Conferência financeira pendente. As contagens permanecem desconhecidas; nenhum total ou venda foi associado por horário.</p>
          {caixa.observacaoFechamento && <p>Motivo: {caixa.observacaoFechamento}</p>}
        </section>
      </div>
    );
  }
  const produtosPorCategoria = data.porProduto.reduce((categorias, produto) => {
    const produtos = categorias.get(produto.categoria) ?? [];
    produtos.push(produto);
    categorias.set(produto.categoria, produtos);
    return categorias;
  }, new Map<string, typeof data.porProduto>());
  const porOpcional = data.porOpcional ?? [];
  const totalRecebido = data.totalRecebido ?? 0;
  const numeros = [
    { rotulo: 'Vendas do turno', valor: formatCurrency(data.vendasTotal ?? 0) },
    { rotulo: 'Fiado pendente', valor: formatCurrency(data.totalPendente ?? 0) },
    { rotulo: 'Comandas', valor: pluralComandasOperacao(data.comandasAtendidas ?? 0) },
    ...((data.vendasAvulsas ?? 0) > 0 ? [{ rotulo: 'Vendas avulsas', valor: String(data.vendasAvulsas) }] : []),
    ...((data.itensVendidos ?? 0) > 0 ? [{ rotulo: 'Itens vendidos', valor: String(data.itensVendidos) }] : []),
    { rotulo: 'Ticket médio por venda', valor: formatCurrency(data.ticketMedio ?? 0) },
    { rotulo: 'Receita/hora', valor: `${formatCurrency(data.receitaPorHora ?? 0)}/h` },
    { rotulo: 'Duração', valor: formatDuracaoTurnoMinutos(data.duracaoMinutos ?? 0) },
  ];
  const comandasTurno = comandasTurnoQuery.data;

  return (
    <div className="space-y-5 pb-6">
      <div>
        <Voltar href={dashboardHref} />
        <h1 className="page-title">{titulo}</h1>
        <p className="mt-1 text-sm text-ink-muted">{quem}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <span className="turno-selo">Encerrado</span>
          {conferenciaFisicaPendente ? (
            <span className="turno-selo turno-selo-atencao">Contagem física do caixa pendente</span>
          ) : caixa.tipoEncerramento === 'FINANCEIRO' ? (
            <span className="turno-selo turno-selo-ok">Fechamento financeiro conferido</span>
          ) : (
            <span className="turno-selo">Encerramento histórico sem classificação</span>
          )}
        </div>
        {conferenciaFisicaPendente && (
          <div className="turno-aviso turno-aviso-atencao mt-3" role="status">
            <p className="font-bold">Encerramento administrativo</p>
            {caixa.observacaoFechamento && <p>Motivo: {caixa.observacaoFechamento}</p>}
          </div>
        )}
      </div>

      <div className="turno-topo">
        <section className="turno-cartao p-4" data-testid="turno-recebido">
          <p className="text-sm text-ink-muted">Recebido no turno</p>
          <p className="turno-total">{formatCurrency(totalRecebido)}</p>
          {FORMAS_PAGAMENTO.map((forma) => {
            const valor = caixa.esperado[CHAVE_DA_FORMA[forma.valor]];
            const parte = totalRecebido > 0 ? Math.round((valor / totalRecebido) * 100) : 0;
            return (
              <div key={forma.valor} className="turno-forma">
                <div className="flex justify-between gap-3">
                  <span>{forma.label}</span>
                  <span className="turno-valor font-bold">{formatCurrency(valor)}</span>
                </div>
                <span className="caixa-barra" aria-hidden><span style={{ width: `${parte}%` }} /></span>
              </div>
            );
          })}
        </section>
        <dl className="turno-cartao turno-numeros">
          {numeros.map(({ rotulo, valor }) => (
            <div key={rotulo}>
              <dt>{rotulo}</dt>
              <dd>{valor}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="turno-colunas">
        <div className="turno-coluna">
          {conferenciaFisicaPendente ? (
            <p className="turno-aviso turno-aviso-atencao">
              Sem contagem física: vendas são as comandas vinculadas a este turno e recebimentos são os pagamentos registrados neste caixa.
            </p>
          ) : (
            <Secao titulo="Conferência de fechamento" nota="Só os pagamentos registrados neste caixa." testId="turno-conferencia">
              <div className="turno-cartao turno-lista">
                {FORMAS_PAGAMENTO.map((forma) => {
                  const chave = CHAVE_DA_FORMA[forma.valor];
                  const esperado = chave === 'dinheiro' ? caixa.gaveta.esperadoDinheiro : caixa.esperado[chave];
                  return (
                    <div key={forma.valor} className="turno-linha">
                      <div className="min-w-0">
                        <p>{forma.label}</p>
                        <p className="turno-detalhe">Contado {formatCurrency(caixa.contado?.[chave] ?? 0)} · Esperado {formatCurrency(esperado)}</p>
                      </div>
                      <Diferenca valor={caixa.diferencas?.[chave] ?? 0} />
                    </div>
                  );
                })}
              </div>
              {caixa.observacaoFechamento && <p className="turno-nota">Obs.: {caixa.observacaoFechamento}</p>}
            </Secao>
          )}

          <Secao titulo="Gaveta">
            <div className="turno-cartao turno-lista">
              <Linha rotulo="Troco inicial" valor={caixa.gaveta.trocoInicial} />
              <Linha rotulo="Recebimentos em dinheiro" valor={caixa.gaveta.entradasDinheiro} />
              <Linha rotulo="Suprimentos" valor={caixa.gaveta.suprimentos} />
              <Linha rotulo="Sangrias" valor={0 - caixa.gaveta.sangrias} />
              <Linha rotulo="Dinheiro esperado na gaveta" valor={caixa.gaveta.esperadoDinheiro} destaque />
            </div>
          </Secao>

          {caixa.movimentos.length > 0 && (
            <Secao titulo="Movimentos">
              <div className="turno-cartao turno-lista">
                {caixa.movimentos.map((mov) => (
                  <div key={mov.id} className="turno-linha">
                    <span className="min-w-0 break-words">
                      {mov.tipo === 'SANGRIA' ? 'Sangria' : 'Suprimento'}
                      {mov.observacao ? ` — ${mov.observacao}` : ''}
                    </span>
                    <span className={`turno-valor ${mov.tipo === 'SANGRIA' ? 'text-danger' : 'text-success'}`}>
                      {mov.tipo === 'SANGRIA' ? '-' : '+'}
                      {formatCurrency(mov.valor)}
                    </span>
                  </div>
                ))}
              </div>
            </Secao>
          )}

          <Secao titulo="Fiado deste turno" testId="turno-fiado">
            <div className="turno-cartao turno-lista">
              <Linha rotulo="Vendido fiado" valor={data.fiadoVendido ?? 0} />
              <Linha rotulo="Quitado neste caixa" valor={data.fiadoQuitadoNoTurno ?? 0} />
              <Linha rotulo="Quitado depois do turno" valor={data.fiadoQuitadoDepois ?? 0} />
              <Linha rotulo="Pendente" valor={data.totalPendente ?? 0} destaque />
            </div>
            <p className="turno-nota">O que foi quitado depois não muda a conferência deste caixa.</p>
            {data.contasReceber.length === 0 ? (
              <p className="turno-vazio">Nenhuma venda fiado neste turno.</p>
            ) : (
              <div className="turno-cartao turno-lista">
                {data.contasReceber.map((conta) => (
                  <div key={conta.contaReceberId} className="turno-linha">
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{conta.clienteNome}</p>
                      <p className="turno-detalhe">
                        {conta.comandaNumero !== null ? `Comanda ${conta.comandaNumero}` : conta.identificador || 'Comanda sem identificação'}
                        {` · ${formatCurrency(conta.valorOriginal)} · Recebido ${formatCurrency(conta.recebido)}`}
                      </p>
                      {conta.recebimentos.map((pagamento, index) => (
                        <p key={`${conta.contaReceberId}:${index}`} className="turno-detalhe">
                          {rotuloForma(pagamento.forma)} {formatCurrency(pagamento.valor)} · {dataHora(pagamento.pagoEm)} · {pagamento.nesteTurno ? 'neste caixa' : 'depois do turno'}
                        </p>
                      ))}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="turno-detalhe">{conta.saldo > 0 ? 'Falta' : 'Quitado'}</p>
                      <p className="turno-valor font-bold">{formatCurrency(conta.saldo)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Secao>
        </div>

        <div className="turno-coluna">
          <Secao titulo="Comandas e vendas avulsas" testId="turno-comandas-encerradas" lado={<span className="turno-selo">Somente leitura</span>}>
            {comandasTurnoQuery.isLoading && <p className="turno-nota">Carregando comandas…</p>}
            {comandasTurnoQuery.isError && (
              <p className="text-sm text-danger" role="alert">
                Não foi possível carregar as comandas deste turno. Verifique a permissão de leitura.
              </p>
            )}
            {comandasTurnoQuery.isSuccess && (comandasTurno?.escopo.totalRegistros ?? 0) === 0 && (
              <p className="turno-vazio">Nenhuma comanda ou venda avulsa registrada no escopo deste turno.</p>
            )}
            {comandasTurnoQuery.isSuccess && comandasTurno && comandasTurno.escopo.totalRegistros > 0 && (
              <>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar registros do turno">
                  {([
                    ['TODOS', `Todos (${comandasTurno.escopo.totalRegistros})`],
                    ['COMANDAS', `Comandas (${comandasTurno.escopo.comandas})`],
                    ['AVULSAS', `Vendas avulsas (${comandasTurno.escopo.vendasAvulsas})`],
                    ['CANCELADAS', `Canceladas (${comandasTurno.escopo.comandasCanceladas})`],
                  ] as const).map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={filtroComandas === value} className="turno-filtro" onClick={() => { setFiltroComandas(value); setPaginaComandas(1); }}>
                      {label}
                    </button>
                  ))}
                </div>
                <p className="turno-nota" data-testid="turno-comandas-paginacao">
                  Filtro ativo: {filtroComandas === 'TODOS' ? 'todos os tipos e status' : filtroComandas === 'COMANDAS' ? 'comandas fechadas' : filtroComandas === 'AVULSAS' ? 'vendas avulsas fechadas' : 'comandas canceladas'} · Exibindo {comandasTurno.paginacao.de}–{comandasTurno.paginacao.ate} de {comandasTurno.paginacao.totalFiltrado}. Pagamentos registrados no sistema; confira a maquininha à parte.
                </p>
                {comandasTurno.dados.length > 0 && (
                  <div className="turno-cartao turno-lista" data-testid="turno-comandas-lista">
                    {comandasTurno.dados.map((comanda) => {
                      const formas = comanda.pagamentos.map((pagamento) => rotuloForma(pagamento.forma)).join(', ');
                      const itens = comanda.pedidos.flatMap((pedido) => pedido.itens);
                      const ativos = itens.filter((item) => !item.canceladoEm && !item.cancelamentoPendenteEm).length;
                      const cancelados = itens.filter((item) => Boolean(item.canceladoEm)).length;
                      const cancelada = comanda.status === 'CANCELADA';
                      const numero = comanda.numero != null ? `Comanda nº ${comanda.numero}` : comanda.tipo === 'AVULSA' ? '' : 'Comanda';
                      const resumo = [numero, contarItens(ativos), cancelados > 0 ? `${cancelados} ${cancelados === 1 ? 'cancelado' : 'cancelados'}` : ''];
                      return (
                        <div key={comanda.id} data-command-id={comanda.id} className="turno-comanda">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                            <p className="min-w-0 break-words font-bold">{rotuloComanda(comanda)}</p>
                            {cancelada ? <span className="turno-selo turno-selo-erro">Cancelada</span> : comanda.tipo === 'AVULSA' && <span className="turno-selo">Avulsa</span>}
                          </div>
                          <p className="turno-valor text-right font-bold">{formatCurrency(comanda.total)}</p>
                          <div className="turno-detalhe min-w-0">
                            <p>{resumo.filter(Boolean).join(' · ')}</p>
                            <p>{formas || 'Sem pagamento registrado'}</p>
                          </div>
                          <button
                            type="button"
                            className="turno-acao"
                            onClick={() => setComandaEspelho({ id: comanda.id, contexto: cancelada ? 'CANCELAMENTO_TURNO' : 'VENDA' })}
                          >
                            Ver detalhes
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {comandasTurno.paginacao.paginas > 1 && (
                  <div className="flex items-center justify-between gap-3">
                    <button type="button" className="touch-btn-secondary touch-btn-sm" disabled={comandasTurno.paginacao.pagina <= 1} onClick={() => setPaginaComandas((page) => Math.max(1, page - 1))}>Anterior</button>
                    <span className="text-sm tabular-nums">Página {comandasTurno.paginacao.pagina} de {comandasTurno.paginacao.paginas}</span>
                    <button type="button" className="touch-btn-secondary touch-btn-sm" disabled={comandasTurno.paginacao.pagina >= comandasTurno.paginacao.paginas} onClick={() => setPaginaComandas((page) => page + 1)}>Próxima</button>
                  </div>
                )}
              </>
            )}
          </Secao>

          <Secao titulo="Dívidas anteriores recebidas neste turno" nota="Entram no recebido do caixa, mas não contam como vendas deste turno." testId="turno-recebimentos-anteriores">
            {recebimentosAnterioresQuery.isLoading && <p className="turno-nota">Carregando recebimentos…</p>}
            {recebimentosAnterioresQuery.isError && <p className="text-sm text-danger" role="alert">Não foi possível carregar as dívidas anteriores recebidas neste turno.</p>}
            {recebimentosAnterioresQuery.isSuccess && recebimentosAnterioresQuery.data.length === 0 && <p className="turno-vazio">Nenhuma dívida anterior recebida neste turno.</p>}
            {recebimentosAnterioresQuery.data && recebimentosAnterioresQuery.data.length > 0 && (
              <div className="turno-cartao turno-lista">
                {recebimentosAnterioresQuery.data.map((row) => (
                  <div key={row.comanda.id} data-command-id={row.comanda.id} className="turno-comanda">
                    <p className="min-w-0 break-words font-bold">{row.comanda.identificador || row.comanda.cliente?.nome || 'Comanda anterior'}{row.comanda.numero != null ? ` · Nº ${row.comanda.numero}` : ''}</p>
                    <p className="turno-valor text-right font-bold">{formatCurrency(row.recebidoNesteTurno)}</p>
                    <div className="turno-detalhe min-w-0">
                      <p>Venda fechada em {row.comanda.fechadaEm ? dataHora(row.comanda.fechadaEm) : 'data não registrada'}</p>
                      {row.pagamentos.map((pagamento) => <p key={pagamento.id}>{rotuloForma(pagamento.forma)} {formatCurrency(pagamento.valor)} · {dataHora(pagamento.pagoEm)}</p>)}
                    </div>
                    <button type="button" className="turno-acao" onClick={() => setComandaEspelho({ id: row.comanda.id, contexto: 'RECEBIMENTO_DIVIDA_ANTERIOR' })}>Ver detalhes</button>
                  </div>
                ))}
              </div>
            )}
          </Secao>

          {data.porProduto.length > 0 && (
            <Secao titulo="Produtos vendidos por categoria">
              <div className="turno-cartao turno-lista overflow-hidden">
                {[...produtosPorCategoria.entries()].map(([categoria, produtos]) => (
                  <div key={categoria} className="turno-lista">
                    <div className="turno-linha turno-grupo">
                      <h3 className="min-w-0 break-words">{categoria}</h3>
                      <span className="turno-valor">{formatCurrency(produtos.reduce((soma, produto) => soma + produto.receita, 0))}</span>
                    </div>
                    {produtos.map((produto) => (
                      <div key={`${produto.produtoId}:${produto.volumeMl}`} className="turno-linha">
                        <span className="min-w-0 flex-1 break-words">{produto.nome}</span>
                        <span className="turno-detalhe shrink-0">{produto.quantidade} un</span>
                        <span className="turno-valor turno-valor-fixo">{formatCurrency(produto.receita)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </Secao>
          )}

          {porOpcional.length > 0 && (
            <Secao titulo="Opcionais vendidos" nota="Só o valor do adicional, nas comandas fechadas." testId="turno-opcionais-vendidos">
              <div className="turno-cartao turno-lista">
                {porOpcional.map((opcional) => (
                  <div key={opcional.opcionalId} className="turno-linha">
                    <div className="min-w-0">
                      <p className="break-words">{opcional.nome}</p>
                      <p className="turno-detalhe">{opcional.quantidade} un · {opcional.percentual}% do faturamento</p>
                    </div>
                    <span className="turno-valor">{formatCurrency(opcional.receita)}</span>
                  </div>
                ))}
              </div>
            </Secao>
          )}

          <Secao titulo="Top 5 clientes por consumo">
            {data.topClientes.length === 0 ? (
              <p className="turno-vazio">Nenhuma comanda deste turno está vinculada a um cliente.</p>
            ) : (
              <div className="turno-cartao turno-lista">
                {data.topClientes.map((cliente, i) => (
                  <div key={cliente.clienteId} className="turno-linha">
                    <span className="w-5 shrink-0 font-bold tabular-nums text-ink-muted">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words">{cliente.nome}</p>
                      <p className="turno-detalhe">{pluralComandasOperacao(cliente.comandas)}</p>
                    </div>
                    <span className="turno-valor">{formatCurrency(cliente.consumo)}</span>
                  </div>
                ))}
              </div>
            )}
          </Secao>
        </div>
      </div>

      {comandaEspelho && (
        <ComandaEspelhoTurnoModal
          key={`${comandaEspelho.contexto}:${comandaEspelho.id}`}
          comandaId={comandaEspelho.id}
          pontoVendaId={caixa.pontoVendaId}
          sessaoCaixaId={sessaoId!}
          contexto={comandaEspelho.contexto}
          onClose={() => setComandaEspelho(null)}
        />
      )}
    </div>
  );
}
