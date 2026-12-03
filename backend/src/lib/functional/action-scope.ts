import { getTelemetryContext } from '../telemetry-context.js';
import { snapshotObject, type ObjectSnapshot } from './object-snapshot.js';

/**
 * Acumulador da ação de negócio (TAP-209). Um objeto mutável por requisição,
 * pendurado no contexto de telemetria; recebe os comandos SQL capturados no
 * driver e as fotografias dos objetos. No fim da requisição vira UM documento
 * funcional (functional-document.ts).
 */

export type CapturedExecution = {
  text: string;
  values: unknown[];
  startedAt: number;
  durationMs: number;
  rowCount?: number | null;
  outcome: 'success' | 'failure';
  error?: { code?: string; message: string };
  connection: 'pool' | 'transaction';
  /** Sequencial da conexão de transação dentro da ação (1, 2…). */
  tx?: number;
};

export type ActionScope = {
  id: string;
  name?: string;
  nameSource?: 'explicit' | 'route';
  startedAt: number;
  executions: CapturedExecution[];
  totalExecutions: number;
  droppedExecutions: number;
  txSeq: number;
  objects: { input?: ObjectSnapshot; output?: ObjectSnapshot; filters?: ObjectSnapshot };
  /** Frases de negócio já confirmadas (eventos transacao.*). */
  facts: string[];
};

export const MAX_EXECUTIONS_PER_ACTION = 300;

export function createActionScope(id: string): ActionScope {
  return { id, startedAt: Date.now(), executions: [], totalExecutions: 0, droppedExecutions: 0, txSeq: 0, objects: {}, facts: [] };
}

let unattributed = 0;

/** Comandos executados fora de qualquer ação (boot, jobs sem escopo). Contados, nunca atribuídos. */
export function unattributedStatementCount(): number {
  return unattributed;
}

export function recordExecution(scope: ActionScope | undefined, execution: CapturedExecution): void {
  if (!scope) { unattributed += 1; return; }
  scope.totalExecutions += 1;
  if (scope.executions.length >= MAX_EXECUTIONS_PER_ACTION) { scope.droppedExecutions += 1; return; }
  scope.executions.push(execution);
}

export function currentActionScope(): ActionScope | undefined {
  return getTelemetryContext()?.action;
}

/** Nome funcional explícito (verbo.objeto), ex.: `comanda.filtrar`. Vence o nome derivado da rota. */
export function setActionName(name: string): void {
  const scope = currentActionScope();
  if (!scope) return;
  scope.name = name;
  scope.nameSource = 'explicit';
}

/** Objeto de entrada já validado (ex.: retorno do zod.parse), com o tipo de negócio. */
export function setActionInput(value: unknown, type?: string): void {
  const scope = currentActionScope();
  if (scope) scope.objects.input = snapshotObject(value, type);
}

/** Filtros efetivos de uma consulta (após defaults e validação). */
export function setActionFilters(value: unknown, type?: string): void {
  const scope = currentActionScope();
  if (scope) scope.objects.filters = snapshotObject(value, type);
}

export function setActionOutput(value: unknown, type?: string): void {
  const scope = currentActionScope();
  if (scope) scope.objects.output = snapshotObject(value, type);
}
