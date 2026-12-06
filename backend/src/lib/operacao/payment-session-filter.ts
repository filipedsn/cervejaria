import type { Prisma } from '@prisma/client';

type OperationalSessionWindow = {
  id: string;
  pontoVendaId: string;
  diaOperacional: Date;
  abertoEm: Date;
  fechadoEm: Date | null;
  status: string;
  tipoEncerramento?: 'FINANCEIRO' | 'ADMINISTRATIVO' | null;
};

/**
 * Pagamentos de um turno: só os vinculados explicitamente à sessão de caixa.
 * A janela de horário do modelo antigo saiu com a flag do PDV canônico (TAP-220).
 */
export function paymentFilterForOperationalSession(
  session: OperationalSessionWindow,
  tenantId: string,
): Prisma.PagamentoWhereInput {
  return {
    sessaoCaixaId: session.id,
    comanda: {
      pontoVendaId: session.pontoVendaId,
      pontoVenda: { cervejariaId: tenantId },
      OR: [
        { origem: 'CAIXA', eventoId: null },
        { origem: 'EVENTO', evento: { cervejariaId: tenantId } },
      ],
    },
  };
}
