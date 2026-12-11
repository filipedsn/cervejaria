/**
 * TAP-226: ao reconectar o socket, os eventos emitidos durante a queda não
 * voltam (o servidor não usa connection state recovery). As telas da operação
 * refazem as consultas para não ficarem com comanda, fila ou caixa velhos.
 *
 * Prefixos de queryKey reais (grep em frontend/src). `invalidateQueries` com o
 * prefixo pega todas as variações (por ponto de venda, por comanda) e só
 * refaz na hora as consultas ativas na tela; as outras ficam marcadas como
 * velhas e são refeitas quando a tela abrir.
 */
export const OPERACAO_QUERY_KEYS_RESSINCRONIZAR = [
  ['operacao-contexto'],
  ['operacao-caixa'],
  ['operacao-comandas'],
  ['operacao-comanda'],
  ['operacao-contas-pendentes'],
  ['operacao-contas-pendentes-resumo'],
  ['operacao-cozinha'],
  ['operacao-bar'],
  ['operacao-estoque'],
  ['portal-pdv-comanda'],
] as const;

export type InvalidadorDeConsultas = {
  invalidateQueries: (filtros: { queryKey: readonly unknown[] }) => unknown;
};

/** Invalida as consultas operacionais; devolve quantos prefixos foram invalidados. */
export function ressincronizarOperacao(queryClient: InvalidadorDeConsultas): number {
  for (const queryKey of OPERACAO_QUERY_KEYS_RESSINCRONIZAR) {
    void queryClient.invalidateQueries({ queryKey });
  }
  return OPERACAO_QUERY_KEYS_RESSINCRONIZAR.length;
}

/**
 * Distingue a 1ª conexão (a tela acabou de buscar os dados) de uma reconexão
 * (automática ou depois de um disconnect do servidor). `reiniciar` volta ao
 * estado inicial no logout.
 */
export function criarDetectorDeReconexao() {
  let jaConectou = false;
  return {
    /** Chame em todo `connect`; devolve true quando é reconexão. */
    aoConectar(): boolean {
      const reconexao = jaConectou;
      jaConectou = true;
      return reconexao;
    },
    reiniciar(): void {
      jaConectou = false;
    },
  };
}
