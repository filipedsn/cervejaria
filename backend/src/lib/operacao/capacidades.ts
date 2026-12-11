import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { updateOperationalConfig } from '../operational-config.js';

type TxClient = Prisma.TransactionClient;

export type OrigemAlteracaoCapacidade = 'ADMIN' | 'DONO';

export type AtualizarCapacidadesOperacaoInput = {
  cervejariaId: string;
  usuarioId: string;
  papel: 'ADMIN' | 'DONO';
  origem: OrigemAlteracaoCapacidade;
  temCozinha?: boolean;
  controlaEstoque?: boolean;
  confirmacaoEstoque?: boolean;
};

export const updateCapacidadesOperacaoSchema = z
  .object({
    temCozinha: z.boolean().optional(),
    controlaEstoque: z.boolean().optional(),
    confirmacaoEstoque: z.literal(true).optional(),
  })
  .strict()
  .refine(
    (value) => value.temCozinha !== undefined || value.controlaEstoque !== undefined,
    'Informe ao menos uma capacidade para alterar',
  );

export class CozinhaComPedidosAtivosError extends Error {
  statusCode = 409;

  constructor() {
    super('A cozinha não pode ser desativada enquanto houver pedidos em andamento');
    this.name = 'CozinhaComPedidosAtivosError';
  }
}

export class BarComPedidosAtivosError extends Error {
  statusCode = 409;

  constructor() {
    super('O bar não pode ser desativado enquanto houver pedidos em andamento');
    this.name = 'BarComPedidosAtivosError';
  }
}

export class ConfirmacaoEstoqueObrigatoriaError extends Error {
  statusCode = 400;

  constructor() {
    super('Confirme que está ciente do impacto da alteração no controle de estoque');
    this.name = 'ConfirmacaoEstoqueObrigatoriaError';
  }
}

/**
 * Atualiza somente capacidades do Operacao, na configuração do PDV único
 * (TAP-220: não há mais o caminho antigo de ConfiguracaoOperacao). O modo
 * principal nunca faz parte desta operação.
 */
export async function atualizarCapacidadesOperacao(
  tx: TxClient,
  input: AtualizarCapacidadesOperacaoInput,
) {
  const updated = await updateOperationalConfig(tx, input.cervejariaId, {
    ...(input.temCozinha !== undefined ? { kitchenEnabled: input.temCozinha } : {}),
    ...(input.controlaEstoque !== undefined ? { inventoryEnabled: input.controlaEstoque } : {}),
    ...(input.confirmacaoEstoque === true ? { confirmacaoEstoque: true as const } : {}),
  }, { userId: input.usuarioId, role: input.papel });
  return {
    cervejariaId: input.cervejariaId,
    ativo: true,
    exclusivo: false,
    controlaEstoque: updated.inventoryEnabled,
    temCozinha: updated.kitchenEnabled,
    quantidadeMesas: updated.quantidadeMesas,
    configurationSource: 'CANONICAL_PDV' as const,
    pontoVendaId: updated.pontoVendaId,
  };
}
