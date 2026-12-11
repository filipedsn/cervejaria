import { prisma } from './prisma.js';

export type CanonicalPdvOperationalSettings = {
  source: 'CANONICAL_PDV';
  pointId: string;
  tapsEnabled: boolean;
  inventoryEnabled: boolean;
  kitchenEnabled: boolean;
  kitchenItemsChargeAtLaunch: boolean;
  allowCloseComandaWithPendingKitchenOrders: boolean;
  barEnabled: boolean;
  barItemsChargeAtLaunch: boolean;
  allowCloseComandaWithPendingBarOrders: boolean;
  agendaEnabled: boolean;
  whatsappPedidoProntoEnabled: boolean;
  whatsappPedidoProntoNaCozinha: boolean;
  whatsappPedidoProntoNoBar: boolean;
  quantidadeMesas: number | null;
};

type PdvConfigCandidate = {
  id: string;
  cervejariaId: string;
  ativo: boolean;
  configuracaoPdv: (Omit<CanonicalPdvOperationalSettings, 'source' | 'pointId'> & { cervejariaId: string; pontoVendaId: string }) | null;
};

type CanonicalPdvClient = Pick<typeof prisma, 'pontoVenda'>;

export class CanonicalPdvConfigurationError extends Error {
  readonly statusCode = 409;

  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'CanonicalPdvConfigurationError';
  }
}

export function resolveCanonicalPdvOperationalSettings(
  tenantId: string,
  points: readonly PdvConfigCandidate[],
): CanonicalPdvOperationalSettings {
  if (points.length === 0) {
    throw new CanonicalPdvConfigurationError('CANONICAL_PDV_MISSING', 'O tenant não possui PDV canônico.');
  }
  if (points.length !== 1) {
    throw new CanonicalPdvConfigurationError('CANONICAL_PDV_AMBIGUOUS', 'O tenant deve possuir exatamente um PDV para ativar a configuração canônica.');
  }
  const point = points[0]!;
  if (point.cervejariaId !== tenantId) {
    throw new CanonicalPdvConfigurationError('CANONICAL_PDV_TENANT_MISMATCH', 'O PDV selecionado pertence a outro tenant.');
  }
  if (!point.ativo) {
    throw new CanonicalPdvConfigurationError('CANONICAL_PDV_INACTIVE', 'O PDV canônico está inativo.');
  }
  const config = point.configuracaoPdv;
  if (!config) {
    throw new CanonicalPdvConfigurationError('CANONICAL_PDV_CONFIGURATION_MISSING', 'O PDV canônico não possui configuração operacional.');
  }
  if (config.cervejariaId !== tenantId || config.pontoVendaId !== point.id) {
    throw new CanonicalPdvConfigurationError('CANONICAL_PDV_CONFIGURATION_MISMATCH', 'A configuração operacional não pertence ao PDV e tenant selecionados.');
  }
  const { cervejariaId: _tenantId, pontoVendaId: _pointId, ...settings } = config;
  return { ...settings, source: 'CANONICAL_PDV', pointId: point.id };
}

/**
 * Configuração operacional do PDV único da empresa. Desde o TAP-220 é o único
 * modelo: não há flag de ativação nem caminho antigo. Falha fechado (409) se a
 * empresa não tiver exatamente um PDV ativo e configurado.
 */
export async function readCanonicalPdvOperationalSettings(
  tenantId: string,
  db: CanonicalPdvClient = prisma,
): Promise<CanonicalPdvOperationalSettings> {
  const points = await db.pontoVenda.findMany({
    where: { cervejariaId: tenantId },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      cervejariaId: true,
      ativo: true,
      configuracaoPdv: {
        select: {
          cervejariaId: true,
          pontoVendaId: true,
          tapsEnabled: true,
          inventoryEnabled: true,
          kitchenEnabled: true,
          kitchenItemsChargeAtLaunch: true,
          allowCloseComandaWithPendingKitchenOrders: true,
          barEnabled: true,
          barItemsChargeAtLaunch: true,
          allowCloseComandaWithPendingBarOrders: true,
          agendaEnabled: true,
          whatsappPedidoProntoEnabled: true,
          whatsappPedidoProntoNaCozinha: true,
          whatsappPedidoProntoNoBar: true,
          quantidadeMesas: true,
        },
      },
    },
  });
  return resolveCanonicalPdvOperationalSettings(tenantId, points as PdvConfigCandidate[]);
}
