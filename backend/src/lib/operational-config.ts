import { z } from 'zod';
import { prisma } from './prisma.js';
import { STATUS_CANCELAMENTO_PENDENTE, STATUS_NA_FILA } from './operacao/cozinha.js';
import {
  BarComPedidosAtivosError,
  CozinhaComPedidosAtivosError,
  ConfirmacaoEstoqueObrigatoriaError,
} from './operacao/capacidades.js';
import type { Prisma } from '@prisma/client';
import {
  CanonicalPdvConfigurationError,
  readCanonicalPdvOperationalSettings,
  type CanonicalPdvOperationalSettings,
} from './canonical-pdv-operational-config.js';
import { recalcComandaTotalOperacao } from './operacao/comanda-adapter.js';

export const updateOperationalConfigSchema = z
  .object({
    /** CAIXA is false and EVENTO is true in the persisted compatibility field. */
    operationMode: z.enum(['CAIXA', 'EVENTO']).optional(),
    plannedOperationsEnabled: z.boolean().optional(),
    tapsEnabled: z.boolean().optional(),
    inventoryEnabled: z.boolean().optional(),
    kitchenEnabled: z.boolean().optional(),
    kitchenItemsChargeAtLaunch: z.boolean().optional(),
    allowCloseComandaWithPendingKitchenOrders: z.boolean().optional(),
    barEnabled: z.boolean().optional(),
    barItemsChargeAtLaunch: z.boolean().optional(),
    allowCloseComandaWithPendingBarOrders: z.boolean().optional(),
    agendaEnabled: z.boolean().optional(),
    whatsappPedidoProntoEnabled: z.boolean().optional(),
    whatsappPedidoProntoNaCozinha: z.boolean().optional(),
    whatsappPedidoProntoNoBar: z.boolean().optional(),
    quantidadeMesas: z.number().int().min(0).max(500).optional(),
    completeInitialSetup: z.boolean().optional(),
    confirmacaoEstoque: z.literal(true).optional(),
  })
  .strict()
  .refine(
    (body) =>
      body.operationMode !== undefined ||
      body.plannedOperationsEnabled !== undefined ||
      body.tapsEnabled !== undefined ||
      body.inventoryEnabled !== undefined ||
      body.kitchenEnabled !== undefined ||
      body.kitchenItemsChargeAtLaunch !== undefined ||
      body.allowCloseComandaWithPendingKitchenOrders !== undefined ||
      body.barEnabled !== undefined ||
      body.barItemsChargeAtLaunch !== undefined ||
      body.allowCloseComandaWithPendingBarOrders !== undefined ||
      body.agendaEnabled !== undefined ||
      body.whatsappPedidoProntoEnabled !== undefined ||
      body.whatsappPedidoProntoNaCozinha !== undefined ||
      body.whatsappPedidoProntoNoBar !== undefined ||
      body.quantidadeMesas !== undefined ||
      body.completeInitialSetup === true,
    'Informe ao menos uma capacidade para alterar',
  )
  .refine(
    (body) => body.completeInitialSetup !== true || (
      body.tapsEnabled !== undefined &&
      body.inventoryEnabled !== undefined &&
      body.kitchenEnabled !== undefined
    ),
    'A configuração inicial precisa informar modo e recursos',
  )
  .refine(
    (body) => body.operationMode === undefined || body.plannedOperationsEnabled === undefined ||
      (body.operationMode === 'EVENTO') === body.plannedOperationsEnabled,
    'Informe um único modo operacional coerente',
  );

type OperationalConfigClient = Pick<Prisma.TransactionClient,
  | 'configuracaoOperacional'
  | 'configuracaoPontoVenda'
  | 'pontoVenda'
  | 'pedidoOperacao'
  | 'transacaoLog'
  | 'comanda'
>;
export type UpdateOperationalConfigInput = z.infer<typeof updateOperationalConfigSchema>;
export type OperationalConfigActor = { userId: string; role: 'DONO' | 'ADMIN' };

export class CanonicalPdvModeChangeUnsupportedError extends CanonicalPdvConfigurationError {
  constructor() {
    super('CANONICAL_PDV_MODE_CHANGE_UNSUPPORTED', 'A operação canônica usa sempre o fluxo Por Caixa; EVENTO permanece como contexto de agenda.');
    this.name = 'CanonicalPdvModeChangeUnsupportedError';
  }
}

export class PendingKitchenCloseDependencyError extends Error {
  statusCode = 400;

  constructor() {
    super('Ative "Pedidos pendentes na cozinha compõem o valor da comanda" antes de permitir fechar comandas com pedidos pendentes.');
    this.name = 'PendingKitchenCloseDependencyError';
  }
}

export class PendingBarCloseDependencyError extends Error {
  statusCode = 400;

  constructor() {
    super('Ative "Pedidos pendentes no bar compõem o valor da comanda" antes de permitir fechar comandas com pedidos pendentes no bar.');
    this.name = 'PendingBarCloseDependencyError';
  }
}

type ActiveStationOrderClient = Pick<Prisma.TransactionClient, 'pedidoOperacao'>;

async function assertStationCanTurnOff(db: ActiveStationOrderClient, cervejariaId: string, estacao: 'COZINHA' | 'BAR') {
  const activeOrder = await db.pedidoOperacao.findFirst({
    where: {
      cervejariaId,
      status: { in: [...STATUS_NA_FILA, STATUS_CANCELAMENTO_PENDENTE] },
      itensComanda: { some: { exigePreparo: true, estacaoPreparo: estacao } },
    },
    select: { id: true },
  });
  if (activeOrder) throw estacao === 'BAR' ? new BarComPedidosAtivosError() : new CozinhaComPedidosAtivosError();
}

/** Same rule as the kitchen: closing with pending bar orders requires charging them at launch. */
function barCloseSettings(
  input: UpdateOperationalConfigInput,
  current: { barItemsChargeAtLaunch?: boolean | null; allowCloseComandaWithPendingBarOrders?: boolean | null } | null | undefined,
) {
  const chargeAtLaunch = input.barItemsChargeAtLaunch ?? current?.barItemsChargeAtLaunch ?? false;
  const clearPendingClose = input.barItemsChargeAtLaunch === false || (
    input.barItemsChargeAtLaunch === true &&
    current?.barItemsChargeAtLaunch !== true &&
    current?.allowCloseComandaWithPendingBarOrders === true
  );
  if (input.allowCloseComandaWithPendingBarOrders === true && !chargeAtLaunch) {
    throw new PendingBarCloseDependencyError();
  }
  return {
    ...(input.barEnabled !== undefined ? { barEnabled: input.barEnabled } : {}),
    ...(input.barItemsChargeAtLaunch !== undefined ? { barItemsChargeAtLaunch: input.barItemsChargeAtLaunch } : {}),
    ...(input.allowCloseComandaWithPendingBarOrders !== undefined
      ? { allowCloseComandaWithPendingBarOrders: input.allowCloseComandaWithPendingBarOrders }
      : {}),
    ...(clearPendingClose ? { allowCloseComandaWithPendingBarOrders: false } : {}),
    ...(input.whatsappPedidoProntoNoBar !== undefined ? { whatsappPedidoProntoNoBar: input.whatsappPedidoProntoNoBar } : {}),
  };
}

function chargeAtLaunchChanged(
  input: UpdateOperationalConfigInput,
  current: { kitchenItemsChargeAtLaunch?: boolean | null; barItemsChargeAtLaunch?: boolean | null } | null | undefined,
) {
  return (input.kitchenItemsChargeAtLaunch !== undefined && input.kitchenItemsChargeAtLaunch !== (current?.kitchenItemsChargeAtLaunch ?? false))
    || (input.barItemsChargeAtLaunch !== undefined && input.barItemsChargeAtLaunch !== (current?.barItemsChargeAtLaunch ?? false));
}

/** Lê a configuração efetiva do PDV único da empresa (TAP-220: não há mais modo antigo). */
export async function readOperationalConfig(cervejariaId: string, db: OperationalConfigClient = prisma) {
  const canonical = await readCanonicalPdvOperationalSettings(cervejariaId, db);

  // Setup completion is company onboarding metadata, not an operational parameter.
  const setup = await db.configuracaoOperacional.findUnique({
    where: { cervejariaId },
    select: { setupCompletedAt: true },
  });
  return canonicalConfigurationView(canonical, cervejariaId, setup?.setupCompletedAt ?? null);
}

function canonicalConfigurationView(canonical: CanonicalPdvOperationalSettings, cervejariaId: string, setupCompletedAt: Date | null) {
  return {
    cervejariaId,
    setupCompletedAt,
    directSalesEnabled: true,
    plannedOperationsEnabled: false,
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
    configurationSource: canonical.source,
    pontoVendaId: canonical.pointId,
  };
}

async function recalculateOpenComandasAfterKitchenPricingChange(db: OperationalConfigClient, cervejariaId: string) {
  const openComandas = await db.comanda.findMany({
    where: { status: 'ABERTA', origem: 'CAIXA', pontoVenda: { cervejariaId } },
    select: { id: true },
  });
  for (const comanda of openComandas) {
    await recalcComandaTotalOperacao(db as Prisma.TransactionClient, comanda.id);
  }
}

/** Persists requested enablements only; it never provisions or deletes resources. */
export async function updateOperationalConfig(
  db: OperationalConfigClient,
  cervejariaId: string,
  input: UpdateOperationalConfigInput,
  actor?: OperationalConfigActor,
) {
  const canonical = await readCanonicalPdvOperationalSettings(cervejariaId, db);
  return updateCanonicalOperationalConfig(db, cervejariaId, input, canonical, actor);
}

async function updateCanonicalOperationalConfig(
  db: OperationalConfigClient,
  cervejariaId: string,
  input: UpdateOperationalConfigInput,
  current: CanonicalPdvOperationalSettings,
  actor?: OperationalConfigActor,
) {
  const requestedMode = input.operationMode ?? (
    input.plannedOperationsEnabled === undefined
      ? undefined
      : input.plannedOperationsEnabled ? 'EVENTO' : 'CAIXA'
  );
  if (requestedMode === 'EVENTO') throw new CanonicalPdvModeChangeUnsupportedError();

  const effectiveKitchenCharge = input.kitchenItemsChargeAtLaunch ?? current.kitchenItemsChargeAtLaunch;
  const clearPendingClosePermission = input.kitchenItemsChargeAtLaunch === false || (
    input.kitchenItemsChargeAtLaunch === true &&
    current.kitchenItemsChargeAtLaunch !== true &&
    current.allowCloseComandaWithPendingKitchenOrders === true
  );
  if (input.allowCloseComandaWithPendingKitchenOrders === true && !effectiveKitchenCharge) {
    throw new PendingKitchenCloseDependencyError();
  }

  const inventoryChanges = input.inventoryEnabled !== undefined && input.inventoryEnabled !== current.inventoryEnabled;
  if (inventoryChanges && input.confirmacaoEstoque !== true) throw new ConfirmacaoEstoqueObrigatoriaError();

  const kitchenTurnsOff = input.kitchenEnabled === false && current.kitchenEnabled !== false;
  if (kitchenTurnsOff) await assertStationCanTurnOff(db, cervejariaId, 'COZINHA');
  const barTurnsOff = input.barEnabled === false && current.barEnabled === true;
  if (barTurnsOff) await assertStationCanTurnOff(db, cervejariaId, 'BAR');
  const barData = barCloseSettings(input, current);

  const patch: Prisma.ConfiguracaoPontoVendaUpdateInput = {
    ...(input.tapsEnabled !== undefined ? { tapsEnabled: input.tapsEnabled } : {}),
    ...(input.inventoryEnabled !== undefined ? { inventoryEnabled: input.inventoryEnabled } : {}),
    ...(input.kitchenEnabled !== undefined ? { kitchenEnabled: input.kitchenEnabled } : {}),
    ...(input.kitchenItemsChargeAtLaunch !== undefined ? { kitchenItemsChargeAtLaunch: input.kitchenItemsChargeAtLaunch } : {}),
    ...(input.allowCloseComandaWithPendingKitchenOrders !== undefined
      ? { allowCloseComandaWithPendingKitchenOrders: input.allowCloseComandaWithPendingKitchenOrders }
      : {}),
    ...(clearPendingClosePermission ? { allowCloseComandaWithPendingKitchenOrders: false } : {}),
    ...(input.agendaEnabled !== undefined ? { agendaEnabled: input.agendaEnabled } : {}),
    ...(input.whatsappPedidoProntoEnabled !== undefined
      ? { whatsappPedidoProntoEnabled: input.whatsappPedidoProntoEnabled }
      : {}),
    ...(input.whatsappPedidoProntoNaCozinha !== undefined
      ? { whatsappPedidoProntoNaCozinha: input.whatsappPedidoProntoNaCozinha }
      : {}),
    ...barData,
    ...(input.quantidadeMesas !== undefined ? { quantidadeMesas: input.quantidadeMesas } : {}),
  };
  const fieldNames = Object.keys(patch) as Array<keyof typeof patch>;
  const changes = fieldNames.flatMap((field) => {
    const next = patch[field];
    const previous = current[field as keyof CanonicalPdvOperationalSettings];
    return next !== previous ? [{ field: String(field), previous, next }] : [];
  });

  const updated = changes.length > 0
    ? await db.configuracaoPontoVenda.update({ where: { pontoVendaId: current.pointId }, data: patch })
    : null;

  // Keep onboarding metadata on its existing company setup record. No legacy
  // operational parameter is read or written in this branch.
  let setupCompletedAt: Date | null = null;
  if (input.completeInitialSetup === true) {
    const setup = await db.configuracaoOperacional.update({
      where: { cervejariaId },
      data: { setupCompletedAt: new Date() },
      select: { setupCompletedAt: true },
    });
    setupCompletedAt = setup.setupCompletedAt;
  } else {
    const setup = await db.configuracaoOperacional.findUnique({
      where: { cervejariaId },
      select: { setupCompletedAt: true },
    });
    setupCompletedAt = setup?.setupCompletedAt ?? null;
  }

  if (changes.length > 0) {
    await db.transacaoLog.create({
      data: {
        cervejariaId,
        tipo: 'CAPABILITY_CHANGED',
        usuarioId: actor?.userId ?? null,
        entidadeTipo: 'ConfiguracaoPontoVenda',
        entidadeId: current.pointId,
        metadata: {
          operacao: 'CANONICAL_PDV_SETTINGS_CHANGED',
          tenantId: cervejariaId,
          pontoVendaId: current.pointId,
          origem: actor?.role ?? 'SYSTEM',
          alteracoes: changes.map(({ field, previous, next }) => ({ campo: field, anterior: previous ?? null, novo: next ?? null })),
        } as Prisma.InputJsonValue,
      },
    });
  }

  if (chargeAtLaunchChanged(input, current)) {
    await recalculateOpenComandasAfterKitchenPricingChange(db, cervejariaId);
  }

  const effective = {
    ...current,
    ...(updated ?? {}),
    source: 'CANONICAL_PDV' as const,
    pointId: current.pointId,
  };
  return canonicalConfigurationView(effective, cervejariaId, setupCompletedAt);
}
