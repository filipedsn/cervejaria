import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loading } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { CozinhaPedidoCard } from '../../components/operacao/CozinhaPedidoCard';
import { CozinhaTvGrid } from '../../components/operacao/CozinhaTvGrid';
import { IconBell, IconCadeado, IconChefHat, IconCocktail, IconTv } from '../../components/NavIcons';
import { useAuth } from '../../contexts/AuthContext';
import { useOperacaoCozinha } from '../../hooks/useOperacaoCozinha';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { linkWhatsAppPedidoPronto, navegarParaWhatsApp } from '../../lib/whatsapp';
import { rotuloComanda, type PedidoCozinha } from '../../lib/operacao';
import { ApiError } from '../../lib/api';
import { ESTACOES, avisoClienteNaEstacao, type EstacaoUi } from '../../lib/estacao';

export function OperacaoCozinhaPage({ estacao = 'cozinha' }: { estacao?: EstacaoUi }) {
  const [verEntregues, setVerEntregues] = useState(false);
  const [erroStatus, setErroStatus] = useState<{ pedidoId: string; numero: number; mensagem: string } | null>(null);
  const [erroPedidoCancelamento, setErroPedidoCancelamento] = useState<{ pedidoId: string; mensagem: string } | null>(null);
  const [erroItemCancelamento, setErroItemCancelamento] = useState<{ itemId: string; mensagem: string } | null>(null);
  const [avisoSincronizacao, setAvisoSincronizacao] = useState('');
  const [pedidoParaCancelar, setPedidoParaCancelar] = useState<PedidoCozinha | null>(null);
  const confirmingItems = useRef(new Set<string>());
  const { cervejaria, canPermission } = useAuth();
  const config = ESTACOES[estacao];
  const podeAvancarPreparo = canPermission(config.permissoes.operate);
  const podeCancelarPedido = canPermission(config.permissoes.cancel) && canPermission('sale.refund');
  const podeConfirmarCancelamento = canPermission(config.permissoes.cancel) && canPermission('sale.refund');
  const { contexto } = useOperacaoContexto();
  const avisoNaCozinha = avisoClienteNaEstacao(contexto, estacao);
  const IconeDaEstacao = estacao === 'bar' ? IconCocktail : IconChefHat;

  const { naFila, entregues, alerta, mudarStatusDoPedido, pedidosComStatusPendente, pedidoComStatusPendente, confirmarCancelamentoItem, isLoading, refetch } = useOperacaoCozinha(estacao);

  if (isLoading) return <Loading />;

  const lista = verEntregues ? entregues : naFila;
  const cancelamentoPedidoEmAndamento = Boolean(pedidoParaCancelar && pedidosComStatusPendente.has(pedidoParaCancelar.id));
  const itemComErro = naFila.flatMap((pedido) => pedido.itens).find((item) => item.id === erroItemCancelamento?.itemId);
  const pedidoComErro = naFila.find((pedido) => pedido.id === erroPedidoCancelamento?.pedidoId);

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

  const confirmarCancelamento = () => {
    if (!pedidoParaCancelar || pedidoComStatusPendente(pedidoParaCancelar.id)) return;
    setErroPedidoCancelamento(null);
    void solicitarMudancaStatus(pedidoParaCancelar, 'CANCELAMENTO_PENDENTE', () => setPedidoParaCancelar(null));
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

  return (
    <div className="space-y-3 pb-2">
      <header className="flex items-center justify-between gap-3">
        <h1 className="page-title">{config.titulo}</h1>
        <div className="flex shrink-0 items-center gap-2">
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
            className={`icon-btn estacao-botao ${
              !alerta.ativo
                ? 'estacao-botao-neutro'
                : alerta.precisaLiberar
                  ? 'alert-warn-btn'
                  : 'alert-active-btn'
            }`}
          >
            <IconBell className="w-6 h-6" strokeWidth={alerta.ativo ? 2.25 : 1.75} />
          </button>
          <Link
            to={config.tvPath}
            className="icon-btn estacao-botao estacao-botao-neutro"
            aria-label="Abrir modo TV (telão)"
            title="Abrir modo TV (telão)"
          >
            <IconTv className="w-6 h-6" />
          </Link>
        </div>
      </header>

      <nav className="segmented-control" aria-label={`Filtro ${config.daEstacao}`}>
        <button
          type="button"
          onClick={() => setVerEntregues(false)}
          className={`segmented-control-btn ${!verEntregues ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'}`}
        >
          Na fila{naFila.length > 0 ? ` (${naFila.length})` : ''}
        </button>
        <button
          type="button"
          onClick={() => setVerEntregues(true)}
          className={`segmented-control-btn ${verEntregues ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'}`}
        >
          Entregues hoje
        </button>
      </nav>

      {alerta.precisaLiberar && (
        <p className="text-xs text-ink-muted">
          Toque na campainha para liberar o som depois que a tela dormiu.
        </p>
      )}

      {erroStatus && <div role="alert" aria-live="assertive" className="aviso-rapido aviso-rapido-erro">Falha no pedido {erroStatus.numero}: {erroStatus.mensagem}</div>}
      {erroPedidoCancelamento && pedidoParaCancelar?.id !== erroPedidoCancelamento.pedidoId && <div role="alert" aria-live="assertive" className="aviso-rapido aviso-rapido-erro">Falha ao cancelar o pedido {pedidoComErro?.numero ?? ''}: {erroPedidoCancelamento.mensagem}</div>}
      {erroItemCancelamento && <div role="alert" aria-live="assertive" className="aviso-rapido aviso-rapido-erro">Falha ao confirmar cancelamento de {itemComErro?.nome ?? 'item'}: {erroItemCancelamento.mensagem}</div>}
      {avisoSincronizacao && <div role="status" aria-live="polite" className="aviso-rapido">{avisoSincronizacao}</div>}
      {!podeAvancarPreparo && (
        <p className="flex items-start gap-2.5 rounded-2xl bg-brand-50 px-4 py-3 text-sm font-medium text-brand-700">
          <IconCadeado className="mt-0.5 h-5 w-5 shrink-0" />
          <span>Você pode consultar a fila, mas precisa da permissão “Avançar preparo e entrega” para alterar pedidos.</span>
        </p>
      )}

      {lista.length === 0 && (
        <div className="estacao-vazia">
          <EmptyState
            icon={<IconeDaEstacao className="h-8 w-8" />}
            title={verEntregues ? 'Nada entregue hoje ainda' : `Nenhum pedido ${config.naEstacao}`}
            description={verEntregues ? undefined : 'Os pedidos novos aparecem aqui assim que forem lançados.'}
          />
        </div>
      )}

      {lista.length > 0 && <CozinhaTvGrid operational countLabel={verEntregues ? 'no filtro: entregues hoje' : 'no filtro: na fila'} paused={pedidosComStatusPendente.size > 0 || confirmarCancelamentoItem.isPending || Boolean(pedidoParaCancelar)}>
      {lista.map((pedido, indice) => (
        <CozinhaPedidoCard
          key={pedido.id}
          pedido={pedido}
          indice={indice}
          mostrarFila={!verEntregues}
          disabled={pedidosComStatusPendente.has(pedido.id) || confirmarCancelamentoItem.isPending}
          onAvancar={podeAvancarPreparo ? (status) => {
            setErroPedidoCancelamento(null);
            void solicitarMudancaStatus(pedido, status);
          } : undefined}
          onVoltar={podeAvancarPreparo ? (status) => {
            setErroPedidoCancelamento(null);
            void solicitarMudancaStatus(pedido, status);
          } : undefined}
          podeCancelar={podeCancelarPedido}
          onCancelar={() => {
            if (pedidoComStatusPendente(pedido.id)) return;
            setErroPedidoCancelamento(null);
            setPedidoParaCancelar(pedido);
          }}
          onConfirmarCancelamento={podeCancelarPedido ? () => {
            if (pedidoComStatusPendente(pedido.id)) return;
            setErroPedidoCancelamento(null);
            void solicitarMudancaStatus(pedido, 'CANCELADO', () => setErroPedidoCancelamento(null));
          } : undefined}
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
      </CozinhaTvGrid>}

      <Modal
        open={pedidoParaCancelar !== null}
        onClose={() => {
          if (!cancelamentoPedidoEmAndamento) setPedidoParaCancelar(null);
        }}
        closeOnBackdrop={!cancelamentoPedidoEmAndamento}
        title="Solicitar cancelamento do pedido"
        aviso="perigo"
        hideHeaderClose
        footer={
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              className="touch-btn-orange w-full min-h-14"
              disabled={cancelamentoPedidoEmAndamento}
              onClick={() => setPedidoParaCancelar(null)}
            >
              Voltar
            </button>
            <button
              type="button"
              className="touch-btn-danger w-full min-h-14"
              disabled={cancelamentoPedidoEmAndamento}
              data-audit={`operacao-${estacao}-confirmar-cancelamento`}
              onClick={confirmarCancelamento}
            >
              {cancelamentoPedidoEmAndamento ? 'Solicitando...' : 'Solicitar cancelamento'}
            </button>
          </div>
        }
      >
        {pedidoParaCancelar && (
          <div className="space-y-3">
            {erroPedidoCancelamento?.pedidoId === pedidoParaCancelar.id && <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft p-3 text-sm font-semibold text-danger">{erroPedidoCancelamento.mensagem}</p>}
            <p className="text-ink-soft">
              Você está cancelando o pedido da <strong className="text-ink">{rotuloComanda(pedidoParaCancelar.comanda)}</strong> (senha{' '}
              {pedidoParaCancelar.numero}), atualmente em{' '}
              {pedidoParaCancelar.status === 'RECEBIDO' ? 'fila' : 'preparo'}.
            </p>
            <ul className="rounded-2xl bg-surface-lighter px-4 py-3 text-sm font-semibold space-y-1">
              {pedidoParaCancelar.itens.map((item) => (
                <li key={item.id}>
                  {item.quantidade}× {item.nome}
                </li>
              ))}
            </ul>
            <p className="text-sm text-ink-muted">
              O pedido será retirado do total e o estoque será ajustado. Ele continuará destacado {config.naEstacao} até alguém confirmar o cancelamento.
            </p>
            {pedidoParaCancelar.comanda.tipo === 'AVULSA' && (
              <p className="text-sm text-orange-dark">
                A venda avulsa já foi paga: o valor cancelado será estornado no caixa. Se o pagamento foi por PIX ou cartão, devolva o valor ao cliente também no meio de pagamento.
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
