import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import type { ComandaOperacao } from '../lib/operacao';
import { manterAudioLiberado, playAlertaAgora } from '../lib/pedido-alert';
import {
  anotarPedidosJaExistentes,
  pedidosDeContaPendentes,
  registrarNovosPedidosDeConta,
  type PedidoDeConta,
} from '../lib/pedido-de-conta';
import { connectSocket, getSocket } from '../lib/socket';

/**
 * Lista de comandas: enquanto houver conta pedida o alarme chama, mesmo a que já estava ali ao abrir o app.
 * `chegadas` separa o pedido que chegou agora, para tocar na hora com o alarme já repetindo.
 * `lista` identifica o que está na tela (ponto de venda e turno); trocar de lista não é pedido novo.
 */
export function usePedidosDeContaDaLista(lista: string, comandas: readonly ComandaOperacao[] | undefined) {
  const listaAberta = useRef<string | null>(null);
  const [estado, setEstado] = useState({ chamando: false, chegadas: 0 });

  useEffect(() => {
    if (!comandas) return;
    const pendentes = pedidosDeContaPendentes(comandas);
    const abrindo = listaAberta.current !== lista;
    listaAberta.current = lista;
    if (abrindo) anotarPedidosJaExistentes(pendentes);
    const chegou = registrarNovosPedidosDeConta(pendentes);
    const chamando = pendentes.length > 0;
    setEstado((atual) =>
      !chegou && atual.chamando === chamando ? atual : { chamando, chegadas: atual.chegadas + (chegou ? 1 : 0) },
    );
  }, [lista, comandas]);

  return { chamando: Boolean(comandas) && estado.chamando, chegadas: estado.chegadas };
}

/**
 * Dentro de uma comanda: avisa uma vez quando esta ou outra comanda do mesmo ponto pede a conta.
 * O lembrete repetido continua sendo só da lista. Segue o mesmo liga/desliga dos Ajustes.
 */
export function useAvisoDePedidoDeConta(comanda: ComandaOperacao | undefined) {
  const { cervejaria } = useAuth();
  const ativo = cervejaria?.comandasAlarmeAtivo ?? true;
  const comandaAberta = useRef<string | null>(null);
  const pontoVendaId = comanda?.pontoVendaId;

  useEffect(() => (ativo ? manterAudioLiberado() : undefined), [ativo]);

  const avisar = useCallback((pedidos: PedidoDeConta[]) => {
    if (registrarNovosPedidosDeConta(pedidos) && ativo) void playAlertaAgora();
  }, [ativo]);

  useEffect(() => {
    if (!comanda) return;
    const pendentes = pedidosDeContaPendentes([comanda]);
    if (comandaAberta.current !== comanda.id) anotarPedidosJaExistentes(pendentes);
    comandaAberta.current = comanda.id;
    avisar(pendentes);
  }, [comanda, avisar]);

  useEffect(() => {
    if (!cervejaria?.id) return;
    connectSocket(cervejaria.id);
    const socket = getSocket();
    const aoPedirConta = (pedido: PedidoDeConta & { pontoVendaId: string }) => {
      if (pontoVendaId && pedido.pontoVendaId !== pontoVendaId) return;
      avisar([{ comandaId: pedido.comandaId, solicitadoEm: pedido.solicitadoEm }]);
    };
    socket.on('operacao:conta-solicitada', aoPedirConta);
    return () => {
      socket.off('operacao:conta-solicitada', aoPedirConta);
    };
  }, [cervejaria?.id, pontoVendaId, avisar]);
}
