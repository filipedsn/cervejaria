import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { recordLegacyFallback, type LegacyFallbackRecorder } from './legacy-fallback.js';
import { readCanonicalPdvOperationalSettingsIfEnabled, type CanonicalPdvOperationalSettings } from './canonical-pdv-operational-config.js';

export interface OperationalCapabilities {
  cashRegister: boolean;
  inventory: boolean;
  kitchen: boolean;
  bar: boolean;
  agenda: boolean;
  taps: boolean;
  cashMode: boolean;
  plannedOperations: boolean;
}

export type OperationMode = 'CAIXA' | 'EVENTO';

export interface OperationalProfileFacts {
  tenantId: string;
  legacyOperacao: {
    enabled: boolean;
    exclusivo: boolean;
    controlaEstoque: boolean;
    temCozinha: boolean;
    quantidadeMesas?: number;
  } | null;
  activeTrailers: number;
  activePointsOfSale: number;
  activePointOfSaleCashRegisterSettings: Array<boolean | null>;
  operationalEnablement?: {
    plannedOperationsEnabled: boolean | null;
    tapsEnabled: boolean | null;
    inventoryEnabled: boolean | null;
    kitchenEnabled: boolean | null;
    kitchenItemsChargeAtLaunch?: boolean | null;
    allowCloseComandaWithPendingKitchenOrders?: boolean | null;
    barEnabled?: boolean | null;
    barItemsChargeAtLaunch?: boolean | null;
    allowCloseComandaWithPendingBarOrders?: boolean | null;
    agendaEnabled?: boolean | null;
    whatsappPedidoProntoEnabled?: boolean | null;
    whatsappPedidoProntoNaCozinha?: boolean | null;
    whatsappPedidoProntoNoBar?: boolean | null;
  } | null;
  canonicalPdvSettings?: CanonicalPdvOperationalSettings | null;
  activeTaps: number;
  plannedOperationCount: number;
  openPlannedOperationCount: number;
  openCashRegisterCount: number;
}

/**
 * Read-only description of how the current tenant can operate. The legacy
 * block is diagnostic compatibility data; consumers must use capabilities,
 * operationalUnits and operations rather than recreate a company mode.
 */
export interface OperationalProfile {
  tenantId: string;
  operationMode: OperationMode;
  capabilities: OperationalCapabilities;
  operationalUnits: {
    trailers: number;
    pointsOfSale: number;
  };
  operations: {
    planned: number;
    openPlanned: number;
    openCashRegisters: number;
  };
  legacy: {
    compatibilityOnly: true;
    operacaoEnabled: boolean;
    exclusivo: boolean | null;
  };
  effectiveSettings: {
    source: 'LEGACY' | 'CANONICAL_PDV';
    pointId: string | null;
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
    quantidadeMesas: number;
  };
}

/**
 * The establishment surface is exposed only by current operational
 * capabilities. Legacy ConfiguracaoOperacao presence is not a capability.
 */
export function shouldExposeEstablishmentSurface(
  capabilities: Pick<OperationalCapabilities, 'cashMode' | 'cashRegister' | 'inventory' | 'kitchen'> & { bar?: boolean },
): boolean {
  return capabilities.cashMode || capabilities.cashRegister || capabilities.inventory || capabilities.kitchen || capabilities.bar === true;
}

export type OperationalProfileFactsReader = (
  tenantId: string,
) => Promise<OperationalProfileFacts | null>;

/** Pure mapping so legacy configurations can be validated without database I/O. */
export function deriveOperationalProfile(
  facts: OperationalProfileFacts,
  onLegacyFallback: LegacyFallbackRecorder = recordLegacyFallback,
): OperationalProfile {
  const operacaoEnabled = facts.legacyOperacao?.enabled === true;
  const canonical = facts.canonicalPdvSettings;
  // The legacy mode flag is only a compatibility selector while the temporary
  // QA activation is off. Canonical configuration always uses Por Caixa.
  const plannedOperationsEnabled = facts.operationalEnablement?.plannedOperationsEnabled;
  if (!canonical && (plannedOperationsEnabled === null || plannedOperationsEnabled === undefined)) onLegacyFallback('operational_config');
  const operationMode: OperationMode = canonical ? 'CAIXA' : plannedOperationsEnabled === true ? 'EVENTO' : 'CAIXA';
  const tapsEnabled = canonical?.tapsEnabled ?? facts.operationalEnablement?.tapsEnabled ?? facts.activeTaps > 0;
  const inventoryEnabled = canonical?.inventoryEnabled ?? facts.operationalEnablement?.inventoryEnabled
    ?? (operacaoEnabled && facts.legacyOperacao!.controlaEstoque);
  const kitchenEnabled = canonical?.kitchenEnabled ?? facts.operationalEnablement?.kitchenEnabled
    ?? (operacaoEnabled && facts.legacyOperacao!.temCozinha);
  // O Bar nasceu depois do modelo legado: sem escolha persistida, fica desligado.
  const barEnabled = canonical?.barEnabled ?? facts.operationalEnablement?.barEnabled ?? false;
  // Agenda already existed for canonical PDVs; unset/null means enabled.
  const agendaEnabled = canonical?.agendaEnabled ?? facts.operationalEnablement?.agendaEnabled ?? true;
  // Every active point of sale is cash-capable in CAIXA. Per-unit legacy
  // toggles are intentionally excluded from this decision.
  const hasCashRegisterUnit = canonical ? true : operationMode === 'CAIXA' && facts.activePointsOfSale > 0;

  return {
    tenantId: facts.tenantId,
    operationMode,
    capabilities: {
      // The current direct-sale route requires an open SessaoCaixaOperacao.
      // A POS-capable tenant can therefore operate the cash-register workflow,
      // while an event-only tenant remains valid without it.
      cashRegister: hasCashRegisterUnit,
      inventory: inventoryEnabled,
      kitchen: kitchenEnabled,
      bar: barEnabled,
      agenda: agendaEnabled,
      // Taps are evidenced by active physical resources, never tenant naming.
      taps: tapsEnabled,
      // Today, direct sales are the POS flow and require an active POS unit.
      cashMode: operationMode === 'CAIXA',
      // Today, an active Trailer is the prerequisite unit for Evento creation.
      // Agenda/occurrence remains context; it does not select a second engine.
      plannedOperations: canonical ? false : operationMode === 'EVENTO',
    },
    operationalUnits: {
      trailers: facts.activeTrailers,
      pointsOfSale: facts.activePointsOfSale,
    },
    operations: {
      planned: facts.plannedOperationCount,
      openPlanned: facts.openPlannedOperationCount,
      openCashRegisters: facts.openCashRegisterCount,
    },
    legacy: {
      compatibilityOnly: true,
      operacaoEnabled,
      exclusivo: operacaoEnabled ? facts.legacyOperacao!.exclusivo : null,
    },
    effectiveSettings: {
      source: canonical ? 'CANONICAL_PDV' : 'LEGACY',
      pointId: canonical?.pointId ?? null,
      tapsEnabled,
      inventoryEnabled,
      kitchenEnabled,
      kitchenItemsChargeAtLaunch: canonical?.kitchenItemsChargeAtLaunch ?? facts.operationalEnablement?.kitchenItemsChargeAtLaunch ?? false,
      allowCloseComandaWithPendingKitchenOrders: canonical?.allowCloseComandaWithPendingKitchenOrders ?? facts.operationalEnablement?.allowCloseComandaWithPendingKitchenOrders ?? false,
      barEnabled,
      barItemsChargeAtLaunch: canonical?.barItemsChargeAtLaunch ?? facts.operationalEnablement?.barItemsChargeAtLaunch ?? false,
      allowCloseComandaWithPendingBarOrders: canonical?.allowCloseComandaWithPendingBarOrders ?? facts.operationalEnablement?.allowCloseComandaWithPendingBarOrders ?? false,
      agendaEnabled,
      whatsappPedidoProntoEnabled: canonical?.whatsappPedidoProntoEnabled ?? facts.operationalEnablement?.whatsappPedidoProntoEnabled ?? false,
      whatsappPedidoProntoNaCozinha: canonical?.whatsappPedidoProntoNaCozinha ?? facts.operationalEnablement?.whatsappPedidoProntoNaCozinha ?? false,
      whatsappPedidoProntoNoBar: canonical?.whatsappPedidoProntoNoBar ?? facts.operationalEnablement?.whatsappPedidoProntoNoBar ?? false,
      quantidadeMesas: canonical
        ? canonical.quantidadeMesas ?? 0
        : facts.legacyOperacao?.enabled
          ? facts.legacyOperacao.quantidadeMesas ?? 0
          : 0,
    },
  };
}

/**
 * Só contagens, feitas pelo banco (TAP-222): o perfil roda em toda requisição
 * da operação e não pode carregar as linhas de eventos, pontos, torneiras ou
 * caixas, senão o custo cresce com o histórico da empresa.
 */
const TENANT_COUNTS_SELECT = {
  _count: {
    select: {
      trailers: { where: { ativo: true } },
      pontosVenda: { where: { ativo: true } },
      taps: { where: { ativo: true } },
      eventos: true,
      sessoesCaixaOperacao: { where: { status: 'ABERTO' } },
    },
  },
} satisfies Prisma.CervejariaSelect;

/** Eventos abertos: contagem pelo índice (cervejariaId, status). */
function countOpenPlannedOperations(tenantId: string): Promise<number> {
  return prisma.evento.count({ where: { cervejariaId: tenantId, status: 'ABERTO' } });
}

/**
 * Tenant-scoped reads only (counts, never row lists). It intentionally has no
 * mutation delegate, transaction, raw SQL, cache or side effect.
 */
export const readOperationalProfileFacts: OperationalProfileFactsReader = async (tenantId) => {
  const canonicalPdvSettings = await readCanonicalPdvOperationalSettingsIfEnabled(tenantId);
  if (canonicalPdvSettings) {
    const [tenant, openPlannedOperationCount] = await Promise.all([
      prisma.cervejaria.findUnique({
        where: { id: tenantId },
        select: { id: true, ...TENANT_COUNTS_SELECT },
      }),
      countOpenPlannedOperations(tenantId),
    ]);
    if (!tenant) return null;
    return {
      tenantId: tenant.id,
      legacyOperacao: null,
      activeTrailers: tenant._count.trailers,
      activePointsOfSale: tenant._count.pontosVenda,
      activePointOfSaleCashRegisterSettings: [null],
      canonicalPdvSettings,
      operationalEnablement: null,
      activeTaps: tenant._count.taps,
      plannedOperationCount: tenant._count.eventos,
      openPlannedOperationCount,
      openCashRegisterCount: tenant._count.sessoesCaixaOperacao,
    };
  }

  const [tenant, openPlannedOperationCount] = await Promise.all([prisma.cervejaria.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      configuracaoOperacao: {
        select: {
          ativo: true,
          exclusivo: true,
          controlaEstoque: true,
          temCozinha: true,
          quantidadeMesas: true,
        },
      },
      configuracaoOperacional: {
        select: {
          plannedOperationsEnabled: true,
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
        },
      },
      ...TENANT_COUNTS_SELECT,
    },
  }), countOpenPlannedOperations(tenantId)]);

  if (!tenant) return null;

  const legacyOperacao = tenant.configuracaoOperacao?.ativo
    ? {
        enabled: true,
        exclusivo: tenant.configuracaoOperacao.exclusivo,
        controlaEstoque: tenant.configuracaoOperacao.controlaEstoque,
        temCozinha: tenant.configuracaoOperacao.temCozinha,
        quantidadeMesas: tenant.configuracaoOperacao.quantidadeMesas,
      }
    : null;
  return {
    tenantId: tenant.id,
    legacyOperacao,
    activeTrailers: tenant._count.trailers,
    activePointsOfSale: tenant._count.pontosVenda,
    activePointOfSaleCashRegisterSettings: Array.from({ length: tenant._count.pontosVenda }, () => null),
    operationalEnablement: tenant.configuracaoOperacional,
    activeTaps: tenant._count.taps,
    plannedOperationCount: tenant._count.eventos,
    openPlannedOperationCount,
    openCashRegisterCount: tenant._count.sessoesCaixaOperacao,
  };
};

export async function getOperationalProfile(
  tenantId: string,
  readFacts: OperationalProfileFactsReader = readOperationalProfileFacts,
): Promise<OperationalProfile | null> {
  const facts = await readFacts(tenantId);
  return facts ? deriveOperationalProfile(facts) : null;
}
