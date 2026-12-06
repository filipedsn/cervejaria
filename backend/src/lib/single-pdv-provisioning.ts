export type SinglePdvOperationalSettings = {
  tapsEnabled: boolean;
  inventoryEnabled: boolean;
  kitchenEnabled: boolean;
  kitchenItemsChargeAtLaunch: boolean;
  allowCloseComandaWithPendingKitchenOrders: boolean;
  /** Bar fields default to disabled in the database when omitted. */
  barEnabled?: boolean;
  barItemsChargeAtLaunch?: boolean;
  allowCloseComandaWithPendingBarOrders?: boolean;
  /** Agenda defaults to enabled in the database when omitted. */
  agendaEnabled?: boolean;
  whatsappPedidoProntoEnabled: boolean;
  whatsappPedidoProntoNaCozinha: boolean;
  whatsappPedidoProntoNoBar?: boolean;
  quantidadeMesas: number | null;
};

/** TAP-220: o PDV nasce sempre com a configuração canônica (não há mais modo antigo). */
type SinglePdvProvisioningRequest = {
  cervejariaId: string;
  nome: string;
  operationalSettings: SinglePdvOperationalSettings;
};

export class SinglePdvProvisioningConflictError extends Error {
  readonly statusCode = 409;
  readonly code = 'PDV_ALREADY_EXISTS';

  constructor(readonly existingCount: number) {
    super(existingCount > 1
      ? 'A empresa possui mais de um PDV legado; nenhum foi escolhido ou alterado.'
      : 'A empresa já possui um PDV; um segundo PDV não pode ser criado.');
    this.name = 'SinglePdvProvisioningConflictError';
  }
}

/**
 * Create the tenant's first point of sale while serializing every API writer
 * on a tenant-scoped transaction lock. Existing ambiguous legacy rows are
 * never selected, consolidated, or changed.
 */
export async function createSinglePdv(
  tx: any,
  params: SinglePdvProvisioningRequest,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${params.cervejariaId}, 0))`;

  const existing = await tx.pontoVenda.findMany({
    where: { cervejariaId: params.cervejariaId },
    select: { id: true },
    take: 2,
  });
  if (existing.length > 0) throw new SinglePdvProvisioningConflictError(existing.length);

  const pontoVenda = await tx.pontoVenda.create({
    data: { cervejariaId: params.cervejariaId, nome: params.nome.trim() || 'Principal' },
  });
  const configuracaoPdv = await tx.configuracaoPontoVenda.create({
    data: {
      cervejariaId: params.cervejariaId,
      pontoVendaId: pontoVenda.id,
      ...params.operationalSettings,
    },
  });

  return { pontoVenda, configuracaoPdv };
}
