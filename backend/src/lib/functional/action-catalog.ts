import { addActionEntity, setActionLabel, type ActionScope } from './action-scope.js';
import { ACTION_LABELS } from './field-dictionary.js';
import { AREA_CATALOG, nomeDoObjeto } from './action-catalog-areas.js';
import { reais } from './frases-operacao.js';

/**
 * Catálogo das ações de negócio por rota (TAP-209): nome funcional (objeto.verbo),
 * de onde tirar as entidades que ligam ações do mesmo fluxo e, quando a ação
 * não gera frase de transação, uma frase curta a partir dos objetos.
 *
 * Precedência do nome: setActionName no handler > este catálogo > rota.
 * Só ids e números entram na frase: nada de nome de cliente ou texto livre.
 */

type Source = 'input' | 'output' | 'filters';
type EntityRule = { type: string; from: Source; path: string };
type Objects = { input?: unknown; output?: unknown; filters?: unknown };
type Describe = (objects: Objects) => string | undefined;
type LabelRule = { key: string; value: string } | { key: string; from: Source; path: string };
export type ActionSpec = {
  name: string;
  /** Nome conforme o conteúdo (ex.: status pedido = cancelamento); cai no `name` quando não decide. */
  nameFor?: (objects: Objects) => string | undefined;
  entities?: EntityRule[];
  labels?: LabelRule[] | ((objects: Objects) => LabelRule[]);
  describe?: Describe;
  /**
   * Escrita cuja frase vem de fato registrado no handler ou na regra (addActionFact,
   * registrarTransacao, cancelamento.ts, auth-trail.ts), e não do `describe`.
   * O portão de cobertura exige `describe` ou `frase: 'fato'` em toda escrita.
   */
  frase?: 'fato';
};

const out = (type: string, path: string): EntityRule => ({ type, from: 'output', path });
const inp = (type: string, path: string): EntityRule => ({ type, from: 'input', path });

const get = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>)[key] : undefined;

/** `pedidos[].id`, `[].produtoId`, `comanda.id` → lista de strings. */
export function pickPath(value: unknown, path: string): string[] {
  let current: unknown[] = [value];
  for (const raw of path.split('.')) {
    const many = raw.endsWith('[]');
    const key = many ? raw.slice(0, -2) : raw;
    const next: unknown[] = [];
    for (const item of current) {
      const v = key ? get(item, key) : item;
      if (many) { if (Array.isArray(v)) next.push(...v); } else if (v !== undefined && v !== null) next.push(v);
    }
    current = next;
  }
  return current.filter((v): v is string | number => typeof v === 'string' || typeof v === 'number').map(String).filter(Boolean);
}

const STATUS_PEDIDO: Record<string, string> = {
  RECEBIDO: 'recebido', EM_PREPARO: 'em preparo', PRONTO: 'pronto', ENTREGUE: 'entregue',
  CANCELAMENTO_PENDENTE: 'com cancelamento pendente', CANCELADO: 'cancelado',
};

function estacaoSpecs(estacao: 'cozinha' | 'bar'): Record<string, ActionSpec> {
  const local = estacao === 'bar' ? 'no bar' : 'na cozinha';
  const statusPedido = (input: unknown) => String(get(input, 'status') ?? '');
  return {
    [`GET /api/operacao/${estacao}`]: { name: `${estacao}.consultar_fila` },
    [`PATCH /api/operacao/${estacao}/:id/status`]: {
      name: `${estacao}.avancar_pedido`,
      // Mesma rota cancela o pedido inteiro: solicitar (dono) e confirmar (estação).
      nameFor: ({ input }) => ({
        CANCELAMENTO_PENDENTE: `${estacao}.solicitar_cancelamento_pedido`,
        CANCELADO: `${estacao}.confirmar_cancelamento_pedido`,
      } as Record<string, string>)[statusPedido(input)],
      labels: ({ input }) => {
        const tipo = ({ CANCELAMENTO_PENDENTE: 'pedido_solicitado', CANCELADO: 'pedido_confirmado' } as Record<string, string>)[statusPedido(input)];
        return tipo ? [{ key: 'app.cancelamento.tipo', value: tipo }, { key: 'app.cancelamento.estacao', value: estacao }] : [];
      },
      entities: [out('comanda', 'comanda.id')],
      describe: ({ output }) => {
        const numero = get(output, 'numero');
        const status = String(get(output, 'status') ?? '');
        const comanda = get(get(output, 'comanda'), 'numero');
        if (numero === undefined || !status) return undefined;
        return `Pedido nº ${numero}${comanda !== undefined ? ` da comanda nº ${comanda}` : ''} ${STATUS_PEDIDO[status] ?? status} ${local}`;
      },
    },
    [`PATCH /api/operacao/${estacao}/:pedidoId/itens/:itemId/confirmar-cancelamento`]: { frase: 'fato', name: `${estacao}.confirmar_cancelamento` },
  };
}

/** Valor em reais (com separador de milhar); valor não numérico sai como veio. */
function emReais(v: unknown): string {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? reais(n) : `R$ ${String(v)}`;
}

const CATALOG: Record<string, ActionSpec> = {
  ...AREA_CATALOG,
  'POST /api/auth/login': { frase: 'fato', name: 'sessao.login' },
  'POST /api/auth/logout': { name: 'sessao.logout', describe: () => 'Saiu do sistema (sessão encerrada neste aparelho)' },

  'GET /api/cervejaria/configuracao-operacional': { name: 'configuracao.consultar_operacao' },
  'PATCH /api/cervejaria/configuracao-operacional': { frase: 'fato', name: 'configuracao.alterar_operacao' },

  'GET /api/operacao/caixa': { name: 'caixa.consultar' },
  'POST /api/operacao/caixa/abrir': {
    name: 'caixa.abrir',
    entities: [out('caixa_sessao', 'id'), inp('ponto_venda', 'pontoVendaId')],
    describe: ({ input }) => `Caixa aberto com troco inicial de ${emReais(get(input, 'trocoInicial'))}`,
  },
  'POST /api/operacao/caixa/fechar': { frase: 'fato',
    name: 'caixa.fechar',
    entities: [out('caixa_sessao', 'id'), inp('ponto_venda', 'pontoVendaId')],
  },
  'POST /api/operacao/caixa/movimentos': { frase: 'fato', name: 'caixa.registrar_movimento', entities: [out('caixa_sessao', 'id')] },
  'POST /api/operacao/caixa/movimentos/:movimentoId/corrigir': { frase: 'fato', name: 'caixa.corrigir_movimento', entities: [out('caixa_sessao', 'id')] },
  'POST /api/operacao/caixa/sessoes/:sessaoId/encerramento-administrativo': { frase: 'fato', name: 'caixa.encerrar_administrativo' },
  'GET /api/operacao/caixa/sessoes/:sessaoId': { name: 'caixa.consultar_sessao' },
  'GET /api/operacao/caixa/sessoes/:sessaoId/comandas': { name: 'caixa.listar_comandas' },
  'GET /api/operacao/caixa/cardapio': { name: 'caixa.consultar_cardapio' },
  'PUT /api/operacao/caixa/cardapio': { frase: 'fato', name: 'caixa.alterar_cardapio' },
  'PATCH /api/operacao/caixa/cardapio/preco': { frase: 'fato', name: 'caixa.alterar_preco' },
  'PUT /api/operacao/caixa/taps/:tapId/chope': { frase: 'fato', name: 'caixa.trocar_chope' },
  'DELETE /api/operacao/caixa/taps/:tapId/chope': { frase: 'fato', name: 'caixa.remover_chope' },

  'GET /api/operacao/estoque': { name: 'estoque.consultar' },
  'POST /api/operacao/estoque/entrada': { frase: 'fato', name: 'estoque.entrada', entities: [inp('produto', 'produtoId'), inp('ponto_venda', 'pontoVendaId')] },
  'POST /api/operacao/estoque/saida': { frase: 'fato', name: 'estoque.saida', entities: [inp('produto', 'produtoId'), inp('ponto_venda', 'pontoVendaId')] },
  'POST /api/operacao/estoque/ajuste': { frase: 'fato', name: 'estoque.ajuste', entities: [inp('produto', 'produtoId'), inp('ponto_venda', 'pontoVendaId')] },
  'PUT /api/operacao/estoque/minimo': { frase: 'fato', name: 'estoque.definir_minimo', entities: [inp('produto', 'produtoId')] },

  ...estacaoSpecs('cozinha'),
  ...estacaoSpecs('bar'),

  // O handler também declara o nome (setActionName); no catálogo vale para a recusa antes do handler (ex.: 401).
  'GET /api/operacao/comandas': { name: 'comanda.filtrar' },
  'GET /api/operacao/comandas/:id': { name: 'comanda.consultar' },
  'POST /api/operacao/comandas': { frase: 'fato', name: 'comanda.abrir', entities: [out('comanda', 'id'), inp('ponto_venda', 'pontoVendaId')] },
  'POST /api/operacao/comandas/:id/pedidos': { frase: 'fato', name: 'comanda.lancar_itens', entities: [out('pedido', 'pedidos[].id')] },
  'POST /api/operacao/comandas/:id/pagamentos': { frase: 'fato', name: 'comanda.fechar', entities: [out('pedido', 'pedidos[].id')] },
  'POST /api/operacao/comandas/:id/cancelar': { frase: 'fato', name: 'comanda.cancelar' },
  'PATCH /api/operacao/comandas/:id/desconto': { frase: 'fato', name: 'comanda.aplicar_desconto' },
  'PATCH /api/operacao/comandas/:id/cliente': { frase: 'fato', name: 'comanda.vincular_cliente' },
  'DELETE /api/operacao/comandas/:comandaId/itens/:itemId': { frase: 'fato', name: 'comanda.cancelar_item' },
  'PATCH /api/operacao/comandas/:comandaId/itens/:itemId': { frase: 'fato', name: 'comanda.alterar_item' },
  'POST /api/operacao/comandas/fechar-grupo': { frase: 'fato', name: 'comanda.fechar_grupo' },
  'POST /api/operacao/comandas/:id/atendimento-balcao': {
    name: 'comanda.atender_balcao',
    entities: [out('pedido', 'atendidos[]')],
    describe: ({ input, output }) => {
      const atendidos = get(output, 'atendidos');
      const n = Array.isArray(atendidos) ? atendidos.length : 0;
      if (n === 0) return pickPath(input, 'pedidoIds[]').length ? 'Nenhum pedido a confirmar no balcão (já servido ou cancelado)' : undefined;
      return `Balcão confirmou ${n} pedido(s) servido(s) sem preparo`;
    },
  },
  'PATCH /api/operacao/comandas/:id/pedidos/:pedidoId/cliente-avisado': { frase: 'fato', name: 'comanda.avisar_cliente' },
  'DELETE /api/operacao/comandas/:id/solicitacao-pagamento': { frase: 'fato', name: 'comanda.cancelar_solicitacao_pagamento' },
  'GET /api/operacao/comandas/:id/espelho-turno': { name: 'comanda.espelho_turno' },

  // Modo evento (legado; escrita bloqueada quando o PDV novo está ativo).
  'DELETE /api/comandas/:id/itens/:itemId': { frase: 'fato', name: 'comanda_evento.cancelar_item' },
  'POST /api/comandas/:id/cancelar': { frase: 'fato', name: 'comanda_evento.cancelar', labels: [{ key: 'app.cancelamento.tipo', value: 'comanda' }] },
  'POST /api/pedidos/:id/recusar': {
    name: 'pedido_portal.recusar',
    labels: [{ key: 'app.cancelamento.tipo', value: 'recusa_portal' }, { key: 'app.cancelamento.motivo', from: 'input', path: 'motivo' }],
    describe: ({ input }) => (get(input, 'motivo') ? `Pedido do portal recusado · motivo: ${String(get(input, 'motivo'))}` : 'Pedido do portal recusado'),
  },

  'GET /api/operacao/produtos': { name: 'produto.listar' },
  'POST /api/operacao/produtos': {
    name: 'produto.criar',
    entities: [out('produto', 'id')],
    describe: ({ output }) => (get(output, 'nome') ? `Produto cadastrado: ${String(get(output, 'nome'))}` : undefined),
  },
  'PUT /api/operacao/produtos/:id': { name: 'produto.alterar', describe: (o) => `Produto alterado${nomeDoObjeto(o) ? `: ${nomeDoObjeto(o)}` : ''}` },
  'DELETE /api/operacao/produtos/:id': { name: 'produto.excluir', describe: () => 'Produto excluído' },
  'GET /api/operacao/produtos/categorias': { name: 'produto.listar_categorias' },
  'POST /api/operacao/produtos/categorias': {
    name: 'produto.criar_categoria',
    entities: [out('categoria', 'id')],
    describe: (o) => `Categoria criada${nomeDoObjeto(o) ? `: ${nomeDoObjeto(o)}` : ''}`,
  },
};

/** Todos os nomes de ação do catálogo (para o dicionário de dados). */
export function catalogActionNames(): string[] {
  return [...new Set(Object.values(CATALOG).map((spec) => spec.name))];
}

/** Todas as entradas `MÉTODO rota` do catálogo (para o portão e os testes). */
export function catalogEntries(): Array<[string, ActionSpec]> {
  return Object.entries(CATALOG);
}

export function actionSpecFor(method: string, route: string): ActionSpec | undefined {
  const normalized = route.length > 1 ? route.replace(/\/+$/, '') : route;
  return CATALOG[`${method.toUpperCase()} ${normalized}`];
}

/** Mensagens técnicas em inglês que chegam à tela → frase de suporte em português. */
const ERRO_TRADUZIDO: Record<string, string> = {
  'Too Many Requests': 'muitas tentativas seguidas (limite de segurança)',
  'Not Found': 'rota inexistente',
  'Unauthorized': 'sessão ausente ou expirada',
  'Forbidden': 'sem permissão',
};

const SESSAO_AUSENTE = 'sessão ausente ou expirada — faça login de novo';

/**
 * Recusas do @fastify/jwt (antes do handler), pelo código do erro. A mensagem original
 * é em inglês ("No Authorization was found in request.cookies").
 */
export const ERRO_JWT_TRADUZIDO: Record<string, string> = {
  FST_JWT_NO_AUTHORIZATION_IN_COOKIE: SESSAO_AUSENTE,
  FST_JWT_NO_AUTHORIZATION_IN_HEADER: SESSAO_AUSENTE,
  FST_JWT_AUTHORIZATION_TOKEN_EXPIRED: 'sessão expirada — faça login de novo',
  FST_JWT_AUTHORIZATION_TOKEN_INVALID: 'sessão inválida (credencial adulterada ou de outro ambiente) — faça login de novo',
  FST_JWT_AUTHORIZATION_TOKEN_UNTRUSTED: 'sessão não confiável (credencial revogada) — faça login de novo',
  FAST_JWT_MISSING_SIGNATURE: 'sessão sem assinatura — recusada; faça login de novo',
  FST_JWT_BAD_REQUEST: 'cabeçalho de autorização mal formado — faça login de novo',
  FST_JWT_BAD_COOKIE_REQUEST: 'cookie de sessão ilegível — faça login de novo',
};

/** Mesmas recusas pela mensagem padrão do @fastify/jwt (quando o código do erro não chegou à ação). */
const MENSAGEM_JWT: Array<[RegExp, string]> = [
  [/^No Authorization was found in request\.(cookies|headers)$/, 'FST_JWT_NO_AUTHORIZATION_IN_COOKIE'],
  [/^Authorization token expired$/, 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED'],
  [/^Authorization token is invalid/, 'FST_JWT_AUTHORIZATION_TOKEN_INVALID'],
  [/^Untrusted authorization token$/, 'FST_JWT_AUTHORIZATION_TOKEN_UNTRUSTED'],
  [/^Unsigned authorization token$/, 'FAST_JWT_MISSING_SIGNATURE'],
  [/^Format is Authorization: Bearer \[token\]$/, 'FST_JWT_BAD_REQUEST'],
  [/^Cookie could not be parsed in request$/, 'FST_JWT_BAD_COOKIE_REQUEST'],
];

/** Motivo em português: código FST_JWT_* da ação, mensagem conhecida ou a própria mensagem. */
export function motivoDoErro(erro: string, codigo?: unknown): string {
  if (typeof codigo === 'string' && ERRO_JWT_TRADUZIDO[codigo]) return ERRO_JWT_TRADUZIDO[codigo];
  const jwt = MENSAGEM_JWT.find(([re]) => re.test(erro));
  if (jwt) return ERRO_JWT_TRADUZIDO[jwt[1]]!;
  return ERRO_TRADUZIDO[erro] ?? erro;
}

/** Ação que não deu certo: o que foi tentado e o porquê (o erro que a tela mostrou). Vale também fora do catálogo. */
function fraseDeErro(scope: ActionScope, erro: string, statusCode?: number): string {
  const acao = scope.name ? ACTION_LABELS[scope.name] ?? scope.name : undefined;
  const motivo = motivoDoErro(erro, scope.labels['app.erro.tipo']);
  const prefixo = statusCode !== undefined && statusCode >= 500 ? 'Falhou' : 'Recusado';
  return acao ? `${prefixo}: ${acao} · ${motivo}` : `${prefixo} · ${motivo}`;
}

/** Aplica nome, entidades e frase do catálogo à ação (sem sobrescrever o que o handler declarou). */
export function applyActionCatalog(scope: ActionScope, method: string, route: string, statusCode?: number): void {
  const spec = actionSpecFor(method, route);
  const objects = {
    input: scope.objects.input?.data,
    output: scope.objects.output?.data,
    filters: scope.objects.filters?.data,
  };
  if (spec) applySpec(scope, spec, objects);
  const erro = get(objects.output, 'error') ?? get(objects.output, 'message');
  const falhou = statusCode === undefined ? typeof get(objects.output, 'error') === 'string' : statusCode >= 400;
  if (!scope.description && falhou && typeof erro === 'string' && erro) {
    scope.description = fraseDeErro(scope, erro, statusCode);
  } else if (!scope.description && statusCode !== undefined && statusCode >= 400) {
    scope.description = fraseDeErro(scope, `HTTP ${statusCode}`, statusCode);
  }
  if (!scope.description && spec?.describe && !(statusCode !== undefined && statusCode >= 400)) {
    try {
      scope.description = spec.describe(objects);
    } catch {
      // frase é opcional
    }
  }
}

function applySpec(scope: ActionScope, spec: ActionSpec, objects: Objects): void {
  if (!scope.name) {
    let name = spec.name;
    try { name = spec.nameFor?.(objects) ?? spec.name; } catch { /* nome padrão */ }
    scope.name = name;
    scope.nameSource = 'catalog';
  }
  for (const rule of spec.entities ?? []) {
    for (const id of pickPath(objects[rule.from], rule.path)) addActionEntity(rule.type, id, scope);
  }
  let labels: LabelRule[] = [];
  try { labels = typeof spec.labels === 'function' ? spec.labels(objects) : spec.labels ?? []; } catch { /* rótulos opcionais */ }
  for (const rule of labels) {
    if (scope.labels[rule.key] !== undefined) continue; // o handler já declarou
    setActionLabel(rule.key, 'value' in rule ? rule.value : pickPath(objects[rule.from], rule.path)[0], scope);
  }
}
