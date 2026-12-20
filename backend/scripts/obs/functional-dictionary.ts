/**
 * TAP-209 — dicionário de dados da trilha funcional.
 *
 *   md                    → escreve docs/observability/DICIONARIO-TRILHA-FUNCIONAL.md e GUIA-INVESTIGAR.md
 *   kibana [dataViewId]   → aplica rótulo e descrição de cada campo no data view do Kibana local
 *                           (DEV; padrão quiver-tap-functional-dev)
 *   kibana prd            → o mesmo no Kibana de PRODUÇÃO (.env.observability.prd), só na data view
 *                           quiver-tap-functional-prd, que precisa apontar para logs-functional.otel-prd
 *   --dry-run             → mostra quantos campos mudariam e não grava
 *
 * Só envia os campos que diferem do dicionário. Rode de novo sempre que field-dictionary.ts mudar,
 * nos dois ambientes (em PRD, depois do merge).
 *
 * Fonte: src/lib/functional/field-dictionary.ts.
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-dictionary.ts md
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderGuiaDoc } from './kibana-guia.js';
import { ACTION_LABELS, CANCEL_REJECTIONS, CANCEL_SCENARIOS, FIELD_DICTIONARY, KIBANA_DESCRIPTION_MAX, kibanaDescription, type FieldGroup } from '../../src/lib/functional/field-dictionary.js';

const root = join(import.meta.dirname, '..', '..', '..');
const DOC = join(root, 'docs', 'observability', 'DICIONARIO-TRILHA-FUNCIONAL.md');
export const GUIA_DOC = join(root, 'docs', 'observability', 'GUIA-INVESTIGAR.md');

const cell = (v: string) => v.replace(/\|/g, '\\|');
const GROUPS: FieldGroup[] = ['Ação', 'Quem', 'Onde', 'Objetos do negócio', 'Cliente', 'Cancelamento', 'Operação', 'Login e senha', 'Conteúdo', 'Banco de dados', 'Técnico'];

export function renderMarkdown(): string {
  const out: string[] = [
    '# Dicionário de dados — trilha funcional',
    '',
    'Work item: TAP-209. Gerado por `backend/scripts/obs/functional-dictionary.ts md` a partir de',
    '`backend/src/lib/functional/field-dictionary.ts`. Não edite à mão: altere o dicionário no código e gere de novo.',
    '',
    'Índice: `logs-functional.otel-<ambiente>`. Data view no Kibana: **Quiver Tap Trilha Funcional DEV** e **Quiver Tap Trilha Funcional PRD** (rótulos e descrições aplicados por `functional-dictionary.ts kibana [prd]`). Cada documento é uma ação de negócio',
    '(uma requisição à API): quem fez, onde, o que aconteceu, com quais dados e qual SQL rodou.',
    '',
    'No Kibana as colunas aparecem com o **Rótulo**; o **Campo** é o nome técnico, usado em filtros KQL.',
    'A coluna **Pessoal** marca campos que podem conter dado pessoal (nome, telefone, e-mail, dados digitados).',
    '',
    '## Como achar uma história',
    '',
    '| Quero ver | Filtre por |',
    '|---|---|',
    '| Tudo de um caixa (turno) | **Sessão de caixa (id)** — `attributes.app.entity.caixa_sessao : "<id>"` |',
    '| A história de uma comanda | **Comanda (id)** — `attributes.app.entity.comanda : "<id>"` |',
    '| Tudo de um cliente | **Cliente** ou **Telefone do cliente** — `attributes.app.cliente.telefone : "27999990000"` |',
    '| O que um funcionário fez | **Usuário** — `attributes.user.name : "Nome"` |',
    '| Só o que deu errado | **Resultado** — `not attributes.app.action.result : "accepted"` |',
    '| Tentativas de login recusadas | **Resultado do login** — `attributes.app.login.resultado : "recusado"` |',
    '| Tudo de um membro da equipe (inclusive senha) | **Membro da equipe (id)** — `attributes.app.entity.usuario : "<id>"` |',
    '| Recebimentos de fiado | **Ação** — `attributes.app.action.name : "conta_pendente.receber"` |',
    '| Todos os cancelamentos | **Tipo de cancelamento** existe — `attributes.app.cancelamento.tipo : *` |',
    '| Cancelamentos que a cozinha/bar ainda não confirmou | `attributes.app.cancelamento.tipo : "pendente"` e depois procure o `confirmado` do mesmo **Item da comanda (id)** |',
    '| Ações lentas ou com muito SQL | **Duração (ms)** > 1000, **Qtd. de SQL** > 50, **Maior repetição de SQL** > 10 |',
    '',
    'Dica: passe o mouse sobre um valor na tabela e clique na lupa com + para filtrar por ele.',
    '',
    '## Campos',
  ];
  for (const group of GROUPS) {
    const rows = FIELD_DICTIONARY.filter((f) => f.group === group);
    if (!rows.length) continue;
    out.push('', `### ${group}`, '', '| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |', '|---|---|---|---|---|---|');
    for (const f of rows) {
      out.push(`| **${cell(f.label)}** | \`${f.field}\` | ${cell(f.description)} | ${cell(f.when)} | ${f.example ? `\`${cell(f.example)}\`` : ''} | ${f.pii ? 'sim' : ''} |`);
    }
  }
  out.push(
    '',
    'Outros tipos de objeto podem aparecer como `attributes.app.entity.<tipo>` (id do objeto). Quando a ação toca vários objetos do',
    'mesmo tipo, o campo vira uma lista e o filtro casa com qualquer item.',
    '',
    '## Cenários de cancelamento',
    '',
    'Cada linha é um caso; a coluna **Tipo** é o valor de **Tipo de cancelamento** (`attributes.app.cancelamento.tipo`),',
    'exceto `recusado`, que não preenche esse campo: a tentativa recusada se acha por **Resultado** `rejected`.',
    'Cancelamentos com preparo têm duas etapas (pedido e confirmação da estação): filtre pelo **Item da comanda (id)** ou',
    'pelo **Pedido (id)** para ver as duas. Cancelamento parcial (menos unidades que o lançado) vale para imediato, pendente e entregue:',
    'a **Qtd. cancelada** mostra quantas saíram. Nenhum caso pede passo a mais ao operador: a trilha só registra o que a tela já envia.',
    '',
    '| Tipo | Cenário | Quem faz | Ação | Frase no Kibana (exemplo) | Campos preenchidos | Depois |',
    '|---|---|---|---|---|---|---|',
    ...CANCEL_SCENARIOS.map((c) => `| \`${c.tipo}\` | ${cell(c.cenario)} | ${cell(c.quem)} | ${c.acoes.map((a) => `\`${a}\``).join('<br>')} | ${cell(c.exemplo)} | ${cell(c.campos)} | ${cell(c.proximo)} |`),
    '',
    '### Recusas comuns',
    '',
    'Aparecem como **Resultado** `rejected` e na frase "Recusado: <ação> · <mensagem>".',
    '',
    '| Mensagem | O que significa |',
    '|---|---|',
    ...CANCEL_REJECTIONS.map((r) => `| ${cell(r.mensagem)} | ${cell(r.significado)} |`),
    '',
    '## Ações',
    '',
    'Tradução de **Ação** (`attributes.app.action.name`). Ação fora desta lista recebe um código derivado da rota',
    '(`<último trecho>.<método>`, por exemplo `status.patch`) e deve ganhar nome e tradução no catálogo.',
    '',
    '| Código | Significado |',
    '|---|---|',
  );
  for (const [code, label] of Object.entries(ACTION_LABELS).sort(([a], [b]) => a.localeCompare(b))) out.push(`| \`${code}\` | ${cell(label)} |`);
  out.push(
    '',
    '## Dados pessoais',
    '',
    'Nome e telefone do cliente, nome e e-mail do usuário, o e-mail digitado no login/esqueci a senha e o motivo do cancelamento ficam visíveis por decisão de produto (2026-12-03). Senha, token (inclusive o link de redefinição), CPF/CNPJ,',
    'cartão, endereço e observação são mascarados como `[REDACTED]` em **Dados enviados**, **Resposta** e **SQL executado**.',
    'Retenção do índice: 7 dias em DEV e 30 em PRD (template `quiver-tap-functional-<ambiente>`). Acesso ao Kibana de produção: pendente (P2-10).',
    '',
  );
  return out.join('\n');
}

function readEnv(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (!existsSync(path)) return env;
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    let v = line.slice(eq + 1).trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === '\'') && v.endsWith(v[0])) v = v.slice(1, -1);
    env[line.slice(0, eq).trim()] = v;
  }
  return env;
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Destinos do `kibana`. DEV e PRD nunca se cruzam: cada um lê o próprio .env e exige o
 * tipo de host certo (DEV local; PRD remoto). Em PRD só a data view da trilha pode ser
 * alterada, e o título dela precisa ser o índice da trilha (`logs-functional.otel-prd`).
 */
const TARGETS = {
  dev: { envFile: '.env.observability', dataView: 'quiver-tap-functional-dev', title: null, local: true },
  prd: { envFile: '.env.observability.prd', dataView: 'quiver-tap-functional-prd', title: 'logs-functional.otel-prd', local: false },
} as const;
type Target = keyof typeof TARGETS;

type FieldAttr = { customLabel?: string; customDescription?: string };

export function dictionaryFieldAttrs(): Record<string, FieldAttr> {
  return Object.fromEntries(FIELD_DICTIONARY.map((f) => [f.field, {
    customLabel: f.label,
    customDescription: kibanaDescription(f).slice(0, KIBANA_DESCRIPTION_MAX),
  }]));
}

/** Campos cujo rótulo ou descrição no Kibana difere do dicionário. */
export function fieldAttrsDiff(atual: Record<string, FieldAttr | undefined>, desejado: Record<string, FieldAttr>): string[] {
  return Object.entries(desejado)
    .filter(([campo, d]) => atual[campo]?.customLabel !== d.customLabel || atual[campo]?.customDescription !== d.customDescription)
    .map(([campo]) => campo);
}

async function applyKibana(target: Target, dataViewOverride: string | undefined, dryRun: boolean): Promise<void> {
  const t = TARGETS[target];
  if (target === 'prd' && dataViewOverride && dataViewOverride !== t.dataView) {
    throw new Error(`PRD: só a data view ${t.dataView} pode ser alterada`);
  }
  const dataViewId = dataViewOverride || t.dataView;
  const env = readEnv(join(root, 'deploy', 'observability', t.envFile));
  if (!t.local && !env.KIBANA_URL) throw new Error(`KIBANA_URL ausente em deploy/observability/${t.envFile}`);
  const kb = (env.KIBANA_URL || 'http://localhost:5601').replace(/\/$/, '');
  const isLocal = LOCAL_HOSTS.includes(new URL(kb).hostname);
  if (t.local && !isLocal) throw new Error('DEV_ONLY: Kibana precisa ser local');
  if (!t.local && isLocal) throw new Error('PRD: KIBANA_URL aponta para host local; recusado para não cruzar DEV e PRD');
  const user = env.ELASTIC_ADMIN_USER || env.ELASTIC_USER;
  const pass = env.ELASTIC_ADMIN_PASSWORD || env.ELASTIC_PASSWORD;
  if (!user || !pass) throw new Error(`usuário admin ausente em deploy/observability/${t.envFile}`);
  const headers = { 'content-type': 'application/json', 'kbn-xsrf': 'true', authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}` };
  const url = `${kb}/api/data_views/data_view/${encodeURIComponent(dataViewId)}`;
  // Mensagens de erro do Kibana podem trazer a URL; nunca mostrar o host de PRD.
  const scrub = (s: string) => s.split(kb).join(`<kibana-${target}>`);

  const atualRes = await fetch(url, { headers });
  if (!atualRes.ok) throw new Error(`Kibana ${atualRes.status} ao ler a data view ${dataViewId}: ${scrub((await atualRes.text()).slice(0, 300))}`);
  const atual = (await atualRes.json()) as { data_view: { title: string; fieldAttrs?: Record<string, FieldAttr> } };
  if (t.title && atual.data_view.title !== t.title) {
    throw new Error(`data view ${dataViewId} aponta para "${atual.data_view.title}", esperado "${t.title}"; nada alterado`);
  }
  const desejado = dictionaryFieldAttrs();
  const mudam = fieldAttrsDiff(atual.data_view.fieldAttrs ?? {}, desejado);
  console.log(`${target}: ${FIELD_DICTIONARY.length} campos no dicionário · ${mudam.length} a atualizar no data view ${dataViewId}`);
  if (mudam.length) console.log(`  ${mudam.slice(0, 20).join(', ')}${mudam.length > 20 ? ` … e mais ${mudam.length - 20}` : ''}`);
  if (dryRun || !mudam.length) {
    console.log(dryRun ? 'simulação (--dry-run): nada gravado' : 'nada a mudar');
    return;
  }
  const fields = Object.fromEntries(mudam.map((campo) => [campo, desejado[campo]]));
  const res = await fetch(`${url}/fields`, { method: 'POST', headers, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`Kibana ${res.status}: ${scrub((await res.text()).slice(0, 300))}`);
  console.log(`rótulos aplicados: ${mudam.length} campo(s) no data view ${dataViewId}`);
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const [mode, ...rest] = args.filter((a) => a !== '--dry-run');
if (mode === 'md') {
  writeFileSync(DOC, renderMarkdown(), 'utf8');
  writeFileSync(GUIA_DOC, renderGuiaDoc(), 'utf8');
  console.log(`escrito ${DOC} e ${GUIA_DOC}`);
} else if (mode === 'kibana') {
  // `kibana` | `kibana prd` | `kibana <dataViewId>` (compatível: id avulso = DEV)
  const target: Target = rest[0] === 'prd' || rest[0] === 'dev' ? rest[0] : 'dev';
  const dataView = rest[0] === 'prd' || rest[0] === 'dev' ? rest[1] : rest[0];
  await applyKibana(target, dataView, dryRun);
} else if (mode) {
  console.error('uso: functional-dictionary.ts md | kibana [dev|prd] [dataViewId] [--dry-run]');
  process.exitCode = 2;
}
