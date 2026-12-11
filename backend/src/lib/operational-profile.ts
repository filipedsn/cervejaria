import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { readCanonicalPdvOperationalSettings, type CanonicalPdvOperationalSettings } from './canonical-pdv-operational-config.js';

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

/**
 * Fatos lidos do banco para montar o perfil. TAP-220: a configuração do PDV
 * único é a única fonte; ConfiguracaoOperacao/ConfiguracaoOperacional não
 * decidem mais capacidades.
 */
export interface OperationalProfileFacts {
  tenantId: string;
  canonicalPdvSettings: CanonicalPdvOperationalSettings;
  activeTrailers: number;
  activePointsOfSale: number;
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

/** Mapeamento puro da configuração do PDV único para o perfil operacional. */
export function deriveOperationalProfile(facts: OperationalProfileFacts): OperationalProfile {
  const canonical = facts.canonicalPdvSettings;
  return {
    tenantId: facts.tenantId,
    // O PDV único opera sempre Por Caixa; Agenda/ocorrência é contexto, não motor.
    operationMode: 'CAIXA',
    capabilities: {
      cashRegister: true,
      inventory: canonical.inventoryEnabled,
      kitchen: canonical.kitchenEnabled,
      bar: canonical.barEnabled,
      agenda: canonical.agendaEnabled,
      taps: canonical.tapsEnabled,
      cashMode: true,
      plannedOperations: false,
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
      operacaoEnabled: false,
      exclusivo: null,
    },
    effectiveSettings: {
      source: 'CANONICAL_PDV',
      pointId: canonical.pointId,
      tapsEnabled: canonical.tapsEnabled,
      inventoryEnabled: canonical.inventoryEnabled,
      kitchenEnabled: canonical.kitchenEnabled,
      kitchenItemsChargeAtLaunch: canonical.kitchenItemsChargeAtLaunch,
      allowCloseComandaWithPendingKitchenOrders: canonical.allowCloseComandaWithPendingKitchenOrders,
      barEnabled: canonical.barEnabled,
      barItemsChargeAtLaunch: canonical.barItemsChargeAtLaunch,
      allowCloseComandaWithPendingBarOrders: canonical.allowCloseComandaWithPendingBarOrders,
      agendaEnabled: canonical.agendaEnabled,
      whatsappPedidoProntoEnabled: canonical.whatsappPedidoProntoEnabled,
      whatsappPedidoProntoNaCozinha: canonical.whatsappPedidoProntoNaCozinha,
      whatsappPedidoProntoNoBar: canonical.whatsappPedidoProntoNoBar,
      quantidadeMesas: canonical.quantidadeMesas ?? 0,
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
 * Lê a configuração do PDV único e as contagens do tenant. Só leitura: sem
 * escrita, transação, SQL cru, cache ou efeito colateral.
 */
export const readOperationalProfileFacts: OperationalProfileFactsReader = async (tenantId) => {
  const [tenant, openPlannedOperationCount] = await Promise.all([
    prisma.cervejaria.findUnique({
      where: { id: tenantId },
      select: { id: true, ...TENANT_COUNTS_SELECT },
    }),
    countOpenPlannedOperations(tenantId),
  ]);
  if (!tenant) return null;
  const canonicalPdvSettings = await readCanonicalPdvOperationalSettings(tenantId);
  return {
    tenantId: tenant.id,
    canonicalPdvSettings,
    activeTrailers: tenant._count.trailers,
    activePointsOfSale: tenant._count.pontosVenda,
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
