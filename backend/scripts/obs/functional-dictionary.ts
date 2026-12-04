/**
 * TAP-209 — dicionário de dados da trilha funcional.
 *
 *   md                    → escreve docs/observability/DICIONARIO-TRILHA-FUNCIONAL.md
 *   kibana [dataViewId]   → aplica rótulo e descrição de cada campo no data view do Kibana
 *                           (só Kibana local/DEV; padrão quiver-tap-functional-dev)
 *
 * Fonte: src/lib/functional/field-dictionary.ts.
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-dictionary.ts md
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACTION_LABELS, CANCEL_REJECTIONS, CANCEL_SCENARIOS, FIELD_DICTIONARY, KIBANA_DESCRIPTION_MAX, kibanaDescription, type FieldGroup } from '../../src/lib/functional/field-dictionary.js';

const root = join(import.meta.dirname, '..', '..', '..');
const DOC = join(root, 'docs', 'observability', 'DICIONARIO-TRILHA-FUNCIONAL.md');

const cell = (v: string) => v.replace(/\|/g, '\\|');
const GROUPS: FieldGroup[] = ['Ação', 'Quem', 'Onde', 'Objetos do negócio', 'Cliente', 'Cancelamento', 'Login e senha', 'Conteúdo', 'Banco de dados', 'Técnico'];

export function renderMarkdown(): string {
  const out: string[] = [
    '# Dicionário de dados — trilha funcional',
    '',
    'Work item: TAP-209. Gerado por `backend/scripts/obs/functional-dictionary.ts md` a partir de',
    '`backend/src/lib/functional/field-dictionary.ts`. Não edite à mão: altere o dicionário no código e gere de novo.',
    '',
    'Índice: `logs-functional.otel-<ambiente>`. Data view no Kibana (DEV): **Quiver Tap Trilha Funcional DEV**. Cada documento é uma ação de negócio',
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
    'Retenção do índice e acesso ao Kibana de produção: pendentes (P2-10).',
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

async function applyKibana(dataViewId: string): Promise<void> {
  const env = readEnv(join(root, 'deploy', 'observability', '.env.observability'));
  const kb = (env.KIBANA_URL || 'http://localhost:5601').replace(/\/$/, '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(kb).hostname)) throw new Error('DEV_ONLY: Kibana precisa ser local');
  const user = env.ELASTIC_ADMIN_USER || env.ELASTIC_USER;
  const pass = env.ELASTIC_ADMIN_PASSWORD || env.ELASTIC_PASSWORD;
  const headers = { 'content-type': 'application/json', 'kbn-xsrf': 'true', authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}` };
  const fields = Object.fromEntries(FIELD_DICTIONARY.map((f) => [f.field, {
    customLabel: f.label,
    customDescription: kibanaDescription(f).slice(0, KIBANA_DESCRIPTION_MAX),
  }]));
  const res = await fetch(`${kb}/api/data_views/data_view/${encodeURIComponent(dataViewId)}/fields`, { method: 'POST', headers, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`Kibana ${res.status}: ${(await res.text()).slice(0, 300)}`);
  console.log(`rótulos aplicados: ${FIELD_DICTIONARY.length} campos no data view ${dataViewId}`);
}

const [mode, arg] = process.argv.slice(2);
if (mode === 'md') {
  writeFileSync(DOC, renderMarkdown(), 'utf8');
  console.log(`escrito ${DOC}`);
} else if (mode === 'kibana') {
  await applyKibana(arg || 'quiver-tap-functional-dev');
} else if (mode) {
  console.error('uso: functional-dictionary.ts md | kibana [dataViewId]');
  process.exitCode = 2;
}
