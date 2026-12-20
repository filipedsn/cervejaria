import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loading } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { CozinhaPedidoCard } from '../../components/operacao/CozinhaPedidoCard';
import { CozinhaTvGrid } from '../../components/operacao/CozinhaTvGrid';
import { CozinhaTvTopo } from '../../components/operacao/CozinhaTvTopo';
import { CozinhaTvResumoModal } from '../../components/operacao/CozinhaTvResumoModal';
import { CancelarQuantidadeModal } from '../../components/operacao/CancelarQuantidadeModal';
import { Modal } from '../../components/Modal';
import { IconBell, IconSair, IconTelaCheia } from '../../components/NavIcons';
import { useAuth } from '../../contexts/AuthContext';
import { useOperacaoCozinha } from '../../hooks/useOperacaoCozinha';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { useCozinhaDisplaySettings } from '../../hooks/useCozinhaDisplaySettings';
import { linkWhatsAppPedidoPronto, navegarParaWhatsApp } from '../../lib/whatsapp';
import type { PedidoCozinha } from '../../lib/operacao';
import { ApiError } from '../../lib/api';
import { ESTACOES, avisoClienteNaEstacao, type EstacaoUi } from '../../lib/estacao';

type ConfirmacaoCancelamento =
  | { tipo: 'solicitar-pedido'; pedido: PedidoCozinha }
  | { tipo: 'confirmar-pedido'; pedido: PedidoCozinha }
  | { tipo: 'cancelar-item'; pedido: PedidoCozinha; itemId: string; nome: string };

export function OperacaoCozinhaTvPage({ forceTabletLayout = false, estacao = 'cozinha' }: { forceTabletLayout?: boolean; estacao?: EstacaoUi }) {
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [erroCancelamentoAcao, setErroCancelamentoAcao] = useState('');
  const [erroStatus, setErroStatus] = useState<{ pedidoId: string; numero: number; mensagem: string } | null>(null);
  const [erroItemCancelamento, setErroItemCancelamento] = useState<{ itemId: string; mensagem: string } | null>(null);
  const [avisoSincronizacao, setAvisoSincronizacao] = useState('');
  const confirmingItems = useRef(new Set<string>());
  const [confirmacaoCancelamento, setConfirmacaoCancelamento] = useState<ConfirmacaoCancelamento | null>(null);
  const [resumoAberto, setResumoAberto] = useState(false);
  const [itemParaCancelar, setItemParaCancelar] = useState<{
    comandaId: string;
    itemId: string;
    nome: string;
    quantidade: number;
  } | null>(null);
  const { cervejaria, canPermission } = useAuth();
  const config = ESTACOES[estacao];
  const podeAvancarPreparo = canPermission(config.permissoes.operate);
  const podeCancelarPedido = canPermission(config.permissoes.cancel) && canPermission('sale.refund');
  const podeConfirmarCancelamento = canPermission(config.permissoes.cancel) && canPermission('sale.refund');
  const podeCancelarItem = canPermission('command.item.cancel');
  const { contexto } = useOperacaoContexto();
  const { settings: displaySettings } = useCozinhaDisplaySettings(estacao);
  const avisoNaCozinha = avisoClienteNaEstacao(contexto, estacao);
  const {
    naFila,
    pedidosNaFila,
    itensNaFila,
    pedidosEmPreparo,
    emPreparo,
    pedidosProntos,
    prontos,
    alerta,
    mudarStatusDoPedido,
    pedidosComStatusPendente,
    pedidoComStatusPendente,
    removerItem,
    confirmarCancelamentoItem,
    isLoading,
    erroItemMutation,
    refetch,
  } = useOperacaoCozinha(estacao);

  const itemComErro = naFila.flatMap((pedido) => pedido.itens).find((item) => item.id === erroItemCancelamento?.itemId);

  const solicitarMudancaStatus = async (pedido: PedidoCozinha, status: PedidoCozinha['status'], onSuccess?: () => void) => {
    if (pedidoComStatusPendente(pedido.id)) return false;
    setErroStatus(null);
    try {
      const aplicada = await mudarStatusDoPedido({ id: pedido.id, status, expectedStatus: pedido.status });
      if (!aplicada) return false;
      onSuccess?.();
      return true;
    } catch (error) {
      await refetch();
      setErroStatus({ pedidoId: pedido.id, numero: pedido.numero, mensagem: error instanceof Error ? error.message : 'Falha ao atualizar este pedido.' });
      return false;
    }
  };

  const confirmarCancelamentoDoItem = async (pedidoId: string, itemId: string) => {
    if (confirmingItems.current.has(itemId)) return;
    confirmingItems.current.add(itemId);
    setErroItemCancelamento(null);
    setAvisoSincronizacao('');
    try {
      await confirmarCancelamentoItem.mutateAsync({ pedidoId, itemId });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && error.message === 'Este item não possui cancelamento pendente') {
        const atualizado = await refetch();
        const item = atualizado.data?.find((pedido) => pedido.id === pedidoId)?.itens.find((linha) => linha.id === itemId);
        if (!item?.cancelamentoPendente) {
          setAvisoSincronizacao('O cancelamento já foi confirmado em outra sessão. A fila foi sincronizada.');
          return;
        }
      }
      setErroItemCancelamento({ itemId, mensagem: error instanceof Error ? error.message : 'Não foi possível confirmar o cancelamento.' });
    } finally {
      confirmingItems.current.delete(itemId);
    }
  };

  const syncFullscreen = useCallback(() => {
    setIsNativeFullscreen(Boolean(document.fullscreenElement));
  }, []);

  const confirmarCancelamento = () => {
    if (!confirmacaoCancelamento) return;
    setErroCancelamentoAcao('');
    const confirmacao = confirmacaoCancelamento;
    if (confirmacao.tipo === 'cancelar-item') {
      if (pedidoComStatusPendente(confirmacao.pedido.id)) return;
      removerItem.mutate(
        { comandaId: confirmacao.pedido.comanda.id, itemId: confirmacao.itemId },
        {
          onSuccess: () => setConfirmacaoCancelamento(null),
          onError: (error) => setErroCancelamentoAcao(error instanceof Error ? error.message : 'Não foi possível cancelar o item.'),
        },
      );
      return;
    }
    const status = confirmacao.tipo === 'solicitar-pedido' ? 'CANCELAMENTO_PENDENTE' : 'CANCELADO';
    void solicitarMudancaStatus(confirmacao.pedido, status, () => setConfirmacaoCancelamento(null));
  };

  const pedidoDaConfirmacao = confirmacaoCancelamento?.tipo === 'cancelar-item' ? null : confirmacaoCancelamento?.pedido;
  const cancelamentoPendente = Boolean(pedidoDaConfirmacao && pedidosComStatusPendente.has(pedidoDaConfirmacao.id)) || removerItem.isPending;
  const interacaoPendente = pedidosComStatusPendente.size > 0 || removerItem.isPending || confirmarCancelamentoItem.isPending || Boolean(confirmacaoCancelamento) || Boolean(itemParaCancelar);

  useEffect(() => {
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, [syncFullscreen]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      // A página inteira: as janelas ficam fora do quadro da TV e sumiriam se só ele fosse ampliado.
      void document.documentElement.requestFullscreen?.();
    }
  }, []);

  if (isLoading) return <Loading fullScreen />;

  return (
    <div className="cozinha-tv-shell">
      <CozinhaTvTopo
        estacao={estacao}
        titulo={config.titulo}
        empresa={cervejaria?.nome ?? 'Pedidos'}
        fila={{ pedidos: pedidosNaFila, itens: itensNaFila }}
        preparo={{ pedidos: pedidosEmPreparo, itens: emPreparo }}
        prontos={{ pedidos: pedidosProntos, itens: prontos }}
      >
        <button
          type="button"
          onClick={() => setResumoAberto(true)}
          aria-label="Abrir resumo da fila por status"
          title="Resumo da fila"
          className="tv-botao"
        >
          Resumo
        </button>
        <button
          type="button"
          onClick={() => void alerta.alternar()}
          aria-pressed={alerta.ativo}
          aria-label={
            !alerta.ativo
              ? 'Ativar som de novos pedidos'
              : alerta.precisaLiberar
                ? 'Liberar som de novos pedidos'
                : 'Desativar som de novos pedidos'
          }
          className={`tv-botao tv-botao--icone ${
            !alerta.ativo
              ? 'text-ink-muted'
              : alerta.precisaLiberar
                ? 'tv-botao--aviso'
                : 'tv-botao--ligado'
          }`}
        >
          <IconBell className="h-6 w-6" strokeWidth={alerta.ativo ? 2.25 : 1.75} />
        </button>
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isNativeFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          title={isNativeFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          className="tv-botao tv-botao--icone"
        >
          <IconTelaCheia ativa={isNativeFullscreen} />
        </button>
        <Link to={config.path} aria-label="Modo operacional" title="Modo operacional" className="tv-botao tv-botao--sair">
          <IconSair />
          <span>Modo operacional</span>
        </Link>
      </CozinhaTvTopo>

      {alerta.precisaLiberar && (
        <p className="cozinha-tv-hint">Toque na campainha para liberar o som.</p>
      )}

      {erroStatus && <div role="alert" aria-live="assertive" className="fixed right-4 top-4 z-[100] max-w-sm rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger shadow-xl">Falha no pedido {erroStatus.numero}: {erroStatus.mensagem}</div>}
      {erroItemCancelamento && <div role="alert" aria-live="assertive" className="fixed right-4 top-4 z-[100] max-w-sm rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger shadow-xl">Falha ao confirmar cancelamento de {itemComErro?.nome ?? 'item'}: {erroItemCancelamento.mensagem}</div>}
      {avisoSincronizacao && <div role="status" aria-live="polite" className="fixed right-4 top-4 z-[100] max-w-sm rounded-xl border border-success/40 bg-success-soft px-4 py-3 text-sm font-semibold text-success shadow-xl">{avisoSincronizacao}</div>}

      {naFila.length === 0 ? (
        <div className="cozinha-tv-empty">
          <EmptyState icon={config.icone} title={`Nenhum pedido ${config.naEstacao}`} />
        </div>
      ) : (
        <CozinhaTvGrid
          paused={interacaoPendente}
          profile={displaySettings.profile}
          forceTabletLayout={forceTabletLayout}
          maxColumns={displaySettings.maxColunasPorLinha}
        >
          {naFila.map((pedido, indice) => (
            <CozinhaPedidoCard
              key={pedido.id}
              pedido={pedido}
              indice={indice}
              variant="tv"
              disabled={pedidosComStatusPendente.has(pedido.id) || removerItem.isPending || confirmarCancelamentoItem.isPending}
              onAvancar={podeAvancarPreparo ? (status) => void solicitarMudancaStatus(pedido, status) : undefined}
              onVoltar={podeAvancarPreparo ? (status) => void solicitarMudancaStatus(pedido, status) : undefined}
              podeCancelar={podeCancelarPedido}
              onCancelar={() => {
                if (pedidoComStatusPendente(pedido.id)) return;
                setConfirmacaoCancelamento({ tipo: 'solicitar-pedido', pedido });
              }}
              onConfirmarCancelamento={podeConfirmarCancelamento ? () => {
                if (pedidoComStatusPendente(pedido.id)) return;
                setConfirmacaoCancelamento({ tipo: 'confirmar-pedido', pedido });
              } : undefined}
              onCancelarItem={pedido.comanda.tipo === 'AVULSA' || !podeCancelarItem ? undefined : (itemId) => {
                if (pedidoComStatusPendente(pedido.id)) return;
                const item = pedido.itens.find((linha) => linha.id === itemId);
                if (!item) return;
                if (item.quantidade > 1) {
                  removerItem.reset();
                  setItemParaCancelar({ comandaId: pedido.comanda.id, itemId, nome: item.nome, quantidade: item.quantidade });
                } else {
                  setConfirmacaoCancelamento({ tipo: 'cancelar-item', pedido, itemId, nome: item.nome });
                }
              }}
              onConfirmarCancelamentoItem={podeConfirmarCancelamento ? (itemId) => {
                if (pedidoComStatusPendente(pedido.id)) return;
                void confirmarCancelamentoDoItem(pedido.id, itemId);
              } : undefined}
              onAvisarCliente={avisoNaCozinha ? () => {
                if (pedidoComStatusPendente(pedido.id)) return;
                const cliente = pedido.comanda.cliente;
                if (!cliente?.telefone) return;
                const url = linkWhatsAppPedidoPronto({
                  telefone: cliente.telefone,
                  clienteNome: cliente.nome,
                  numeroPedido: pedido.numero,
                  nomeEmpresa: cervejaria?.nome ?? 'nossa empresa',
                });
                if (url) navegarParaWhatsApp(url);
              } : undefined}
            />
          ))}
        </CozinhaTvGrid>
      )}
      <CozinhaTvResumoModal
        open={resumoAberto}
        onClose={() => setResumoAberto(false)}
        pedidos={naFila}
      />
      <CancelarQuantidadeModal
        open={itemParaCancelar !== null}
        nomeItem={itemParaCancelar?.nome ?? ''}
        quantidadeDisponivel={itemParaCancelar?.quantidade ?? 0}
        disabled={removerItem.isPending}
        erro={erroItemMutation}
        onClose={() => setItemParaCancelar(null)}
        onConfirmar={(quantidade) => {
          if (!itemParaCancelar) return;
          removerItem.mutate({ ...itemParaCancelar, quantidade }, {
            onSuccess: () => setItemParaCancelar(null),
          });
        }}
      />
      <Modal
        open={confirmacaoCancelamento !== null}
        title={confirmacaoCancelamento?.tipo === 'solicitar-pedido'
          ? 'Solicitar cancelamento'
          : confirmacaoCancelamento?.tipo === 'confirmar-pedido'
            ? 'Confirmar cancelamento'
            : 'Cancelar item'}
        onClose={() => {
          if (!cancelamentoPendente) setConfirmacaoCancelamento(null);
        }}
        closeOnBackdrop={!cancelamentoPendente}
        footer={(
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              className="touch-btn-orange w-full min-h-12"
              disabled={cancelamentoPendente}
              onClick={() => setConfirmacaoCancelamento(null)}
            >
              Voltar
            </button>
            <button
              type="button"
              className="touch-btn-danger w-full min-h-12"
              disabled={cancelamentoPendente}
              onClick={confirmarCancelamento}
            >
              {cancelamentoPendente ? 'Processando...' : 'Confirmar'}
            </button>
          </div>
        )}
      >
        {confirmacaoCancelamento?.tipo === 'solicitar-pedido' && (
          <div className="space-y-3 text-sm text-ink">
            <p>Solicitar o cancelamento do pedido {confirmacaoCancelamento.pedido.numero}?</p>
            <ul className="rounded-xl bg-surface-lighter p-3 space-y-1">
              {confirmacaoCancelamento.pedido.itens.map((item) => (
                <li key={item.id}>{item.quantidade}× {item.nome}</li>
              ))}
            </ul>
            <p className="text-ink-muted">O pedido ficará destacado {config.naEstacao} até a confirmação do cancelamento.</p>
            {confirmacaoCancelamento.pedido.comanda.tipo === 'AVULSA' && (
              <p className="rounded-xl bg-orange-soft p-3 font-semibold text-orange-dark">
                O valor dos itens será estornado no caixa. Se o pagamento foi por PIX ou cartão, devolva o valor ao cliente no meio de pagamento.
              </p>
            )}
          </div>
        )}
        {confirmacaoCancelamento?.tipo === 'confirmar-pedido' && (
          <p className="text-sm text-ink">Confirmar o cancelamento do pedido {confirmacaoCancelamento.pedido.numero} e removê-lo da fila {config.daEstacao}?</p>
        )}
        {confirmacaoCancelamento?.tipo === 'cancelar-item' && (
          <p className="text-sm text-ink">Cancelar 1× {confirmacaoCancelamento.nome}?</p>
        )}
        {erroCancelamentoAcao && <p role="alert" className="mt-3 rounded-xl bg-danger-soft p-3 text-sm font-semibold text-danger">{erroCancelamentoAcao}</p>}
      </Modal>
    </div>
  );
}
