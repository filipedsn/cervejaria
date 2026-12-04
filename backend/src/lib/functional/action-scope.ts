import { getTelemetryContext, type TelemetryActor } from '../telemetry-context.js';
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

export type ActionLabelValue = string | number | boolean | string[];

export type ActionScope = {
  id: string;
  name?: string;
  nameSource?: 'explicit' | 'catalog' | 'route';
  /** Frase curta derivada dos objetos (catálogo), usada quando não há frase de transação. */
  description?: string;
  startedAt: number;
  executions: CapturedExecution[];
  totalExecutions: number;
  droppedExecutions: number;
  txSeq: number;
  objects: { input?: ObjectSnapshot; output?: ObjectSnapshot; filters?: ObjectSnapshot };
  /** Frases de negócio já confirmadas (eventos transacao.*). */
  facts: string[];
  /** Entidades de negócio tocadas pela ação (comanda, caixa_sessao, pedido…), para ligar ações do mesmo fluxo. */
  entities: Record<string, string[]>;
  /** Rótulos legíveis resolvidos depois da resposta (empresa.name, app.cliente.nome…), viram atributos. */
  labels: Record<string, ActionLabelValue>;
  /** Quem fez, quando a sessão nasce na própria ação (login): o pedido chegou anônimo. */
  identity?: { actor: TelemetryActor; cervejariaId?: string; slug?: string };
  /** Trabalho da ação que termina depois da resposta (ex.: `void registrarTransacao(...)`). */
  pending: Set<Promise<unknown>>;
  /** Comandos SQL em andamento atribuídos à ação. */
  inflight: number;
  lastActivityAt: number;
};

export const MAX_EXECUTIONS_PER_ACTION = 300;

export function createActionScope(id: string): ActionScope {
  const now = Date.now();
  return { id, startedAt: now, executions: [], totalExecutions: 0, droppedExecutions: 0, txSeq: 0, objects: {}, facts: [], entities: {}, labels: {}, pending: new Set(), inflight: 0, lastActivityAt: now };
}

let unattributed = 0;

/** Comandos executados fora de qualquer ação (boot, jobs sem escopo). Contados, nunca atribuídos. */
export function unattributedStatementCount(): number {
  return unattributed;
}

/** Chamado quando um comando começa (antes do resultado), para a ação saber que ainda há trabalho. */
export function noteExecutionStart(scope: ActionScope | undefined): void {
  if (!scope) return;
  scope.inflight += 1;
  scope.lastActivityAt = Date.now();
}

export function recordExecution(scope: ActionScope | undefined, execution: CapturedExecution): void {
  if (!scope) { unattributed += 1; return; }
  scope.inflight = Math.max(0, scope.inflight - 1);
  scope.lastActivityAt = Date.now();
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

/** Liga a ação a uma entidade de negócio (`comanda`, `caixa_sessao`, `pedido`, `produto`…). */
export function addActionEntity(type: string, id: string | null | undefined, scope: ActionScope | undefined = currentActionScope()): void {
  if (!scope || !id) return;
  const list = scope.entities[type] ?? (scope.entities[type] = []);
  if (!list.includes(id) && list.length < 50) list.push(id);
}

/** Frase de negócio da ação (vai para a mensagem do documento). Só depois que a mudança foi confirmada. */
export function addActionFact(text: string | undefined, scope: ActionScope | undefined = currentActionScope()): void {
  if (!scope || !text) return;
  if (!scope.facts.includes(text) && scope.facts.length < 20) scope.facts.push(text);
}

/** Campo de negócio filtrável (ex.: `app.cancelamento.motivo`). Precisa estar no dicionário de dados. */
export function setActionLabel(key: string, value: ActionLabelValue | null | undefined, scope: ActionScope | undefined = currentActionScope()): void {
  if (!scope || value === undefined || value === null || value === '') return;
  scope.labels[key] = value;
}

/** Registra trabalho da ação que pode terminar depois da resposta; o documento espera por ele. */
export function trackActionWork<T>(work: Promise<T>, scope: ActionScope | undefined = currentActionScope()): Promise<T> {
  if (!scope) return work;
  scope.pending.add(work);
  scope.lastActivityAt = Date.now();
  const done = () => { scope.pending.delete(work); scope.lastActivityAt = Date.now(); };
  work.then(done, done);
  return work;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Espera a ação ficar quieta: sem trabalho pendente, sem SQL em andamento e
 * sem atividade por `quietMs`. Limitado a `maxMs` (fail-open: emite com o que tiver).
 */
export async function settleAction(scope: ActionScope, { quietMs = 40, maxMs = 3000 } = {}): Promise<void> {
  const deadline = Date.now() + maxMs;
  for (;;) {
    const now = Date.now();
    if (now >= deadline) return;
    if (scope.pending.size > 0) {
      await Promise.race([Promise.allSettled([...scope.pending]), sleep(deadline - now)]);
      continue;
    }
    const idle = now - scope.lastActivityAt;
    if (scope.inflight === 0 && idle >= quietMs) return;
    await sleep(Math.min(quietMs, deadline - now));
  }
}

/** Login: a ação passa a mostrar quem entrou e em qual empresa (o contexto da requisição era anônimo). */
export function setActionIdentity(
  identity: { actor: TelemetryActor; cervejariaId?: string | null; slug?: string | null },
  scope: ActionScope | undefined = currentActionScope(),
): void {
  if (!scope) return;
  scope.identity = {
    actor: identity.actor,
    ...(identity.cervejariaId ? { cervejariaId: identity.cervejariaId } : {}),
    ...(identity.slug ? { slug: identity.slug } : {}),
  };
}
