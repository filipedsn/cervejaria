/**
 * TAP-209 — Guia "Como investigar" (dashboard só de texto no Kibana e página docs/observability/GUIA-INVESTIGAR.md).
 *
 * Ensina, em português simples, o que tem em cada fonte de dados, quais ids ligam uma fonte à outra e o
 * passo a passo das investigações mais comuns. Os campos da trilha vêm do dicionário (field-dictionary.ts),
 * a mesma fonte dos rótulos do Kibana, para o guia nunca ficar diferente das dicas dos campos.
 *
 * As ligações foram conferidas nos dados de PRD em 15/12/2026: o correlationId de uma ação aparece na trilha,
 * na auditoria e nos logs técnicos, e o trace_id da trilha abre a mesma requisição no APM.
 *
 * Os links abrem o Discover em ES|QL direto nos índices (os data views mudam entre DEV e PRD; os índices não).
 * As consultas com "COLE-AQUI" são validadas pelo kibana-dashboards-apply.ts junto com os painéis.
 */
import { FIELD_DICTIONARY, type FieldGroup } from '../../src/lib/functional/field-dictionary.js';

export type Ns = 'dev' | 'prd';
export const COLE = 'COLE-AQUI';
/** Sem LIMIT o Discover avisa "No limit defined"; 1000 cobre com folga um turno de caixa. */
const LIMITE = 1000;

const idx = (ns: Ns) => ({
  trilha: `logs-functional.otel-${ns}`,
  tela: `logs-audit*.otel-${ns}`,
  tecnico: `logs-technical.otel-${ns}`,
  traces: `traces-*.otel-${ns}`,
});

/** Consultas ES|QL das receitas. Uma linha por consulta: o Discover mostra assim. */
export function guiaConsultas(ns: Ns) {
  const i = idx(ns);
  return {
    requisicao: `FROM ${i.trilha}, ${i.tela}, ${i.tecnico} METADATA _index | WHERE attributes.correlationId == "${COLE}" | EVAL fonte = CASE(_index LIKE "*functional*", "Trilha", _index LIKE "*audit*", "Auditoria e tela", "Log técnico"), o_que_aconteceu = COALESCE(attributes.app.summary, body.text) | KEEP @timestamp, fonte, o_que_aconteceu, attributes.event.action, attributes.http.response.status_code, attributes.app.erro.tipo, trace_id | SORT @timestamp | LIMIT ${LIMITE}`,
    trace: `FROM ${i.traces} | WHERE trace_id == "${COLE}" | EVAL ms = ROUND(duration / 1000000.0, 1) | KEEP @timestamp, name, ms, attributes.db.query.text, status.code | SORT @timestamp | LIMIT ${LIMITE}`,
    sessao: `FROM ${i.tela} | WHERE attributes.session.id == "${COLE}" | KEEP @timestamp, attributes.event.action, attributes.ui.screen, body.text, attributes.http.route, attributes.http.response.status_code, attributes.interactionId, attributes.correlationId | SORT @timestamp | LIMIT ${LIMITE}`,
    clique: `FROM ${i.tela}, ${i.tecnico} | WHERE attributes.interactionId == "${COLE}" | KEEP @timestamp, attributes.event.action, attributes.ui.screen, body.text, attributes.http.route, attributes.correlationId | SORT @timestamp | LIMIT ${LIMITE}`,
    caixa: `FROM ${i.trilha} | WHERE attributes.app.entity.caixa_sessao == "${COLE}" | KEEP @timestamp, attributes.user.name, attributes.app.summary, attributes.app.action.result | SORT @timestamp | LIMIT ${LIMITE}`,
    comanda: `FROM ${i.trilha} | WHERE attributes.app.entity.comanda == "${COLE}" | KEEP @timestamp, attributes.user.name, attributes.app.summary, attributes.app.action.result, attributes.correlationId | SORT @timestamp | LIMIT ${LIMITE}`,
  };
}

/** Rison (formato da URL do Kibana): texto entre aspas simples, com ! e ' escapados. */
const rison = (s: string) => `'${s.replace(/!/g, '!!').replace(/'/g, "!'")}'`;
/** Codifica também ( e ), que fechariam o link no Markdown. */
const enc = (s: string) => encodeURIComponent(s).replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/'/g, '%27').replace(/!/g, '%21');
const tempo = (from: string) => `_g=${enc(`(time:(from:${from},to:now))`)}`;
export const esqlLink = (esql: string, from = 'now-7d') => `/app/discover#/?${tempo(from)}&_a=${enc(`(dataSource:(type:esql),query:(esql:${rison(esql)}))`)}`;
const busca = (id: string) => `/app/discover#/view/${id}`;
const painel = (id: string) => `/app/dashboards#/view/${id}`;
/** Waterfall do APM de um trace (rota de link do Kibana 9.x; o trace_id vai no endereço). */
export const apmTraceLink = (traceId: string, from = 'now-7d') => `/app/apm/link-to/trace/${traceId}?rangeFrom=${from}&rangeTo=now`;

type Alvo = 'kibana' | 'doc';
/** No Kibana vira link clicável; na página do repositório, o nome com a consulta para copiar. */
function abrir(alvo: Alvo, texto: string, url: string, esql?: string): string {
  if (alvo === 'kibana') return `[${texto}](${url})`;
  return esql ? `**${texto}** (Discover, modo ES|QL):\n\n\`\`\`esql\n${esql}\n\`\`\`\n` : `**${texto}**`;
}

const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function secaoIntro(ns: Ns): string {
  return [
    `## Como investigar no Kibana (${ns.toUpperCase()})`,
    '',
    'Este guia ensina a achar **o que uma pessoa fez**, **por que algo deu errado** e a **ligar as fontes de dados** entre si.',
    'Leia de cima para baixo na primeira vez; depois use as **receitas**, que já abrem a busca pronta.',
    '',
    '**Três regras que resolvem quase tudo:**',
    '1. Comece pela **Trilha funcional**: cada linha é uma ação de negócio, escrita em português.',
    '2. Para ver *tudo* de uma ação (tela, banco, log técnico), copie a **Correlação** (`attributes.correlationId`) e use a receita 2.',
    '3. Confira sempre o **período** no canto superior direito: fora dele, nada aparece.',
  ].join('\n');
}

export function secaoFontes(ns: Ns): string {
  const i = idx(ns);
  return [
    '### As fontes de dados',
    '',
    '| Fonte | Onde está | Uma linha é… | Use para |',
    '|---|---|---|---|',
    `| **Trilha funcional** | data view *Quiver Tap Trilha Funcional ${ns.toUpperCase()}* · \`${i.trilha}\` | uma ação de negócio (uma requisição à API) | saber quem fez o quê, com quais dados e se deu certo |`,
    `| **Auditoria e tela** | \`${i.tela}\` (data view \`logs-*\`) | um clique, uma página aberta ou uma requisição vista pelo navegador | seguir o que a pessoa fez na tela, aba por aba |`,
    `| **Logs técnicos** | \`${i.tecnico}\` (data view \`logs-*\`) | uma mensagem do servidor (início e fim de requisição, aviso, erro) | ver o detalhe técnico de um erro |`,
    `| **Traces** | \`${i.traces}\` (receita 2, passo 3) | uma parte de uma requisição: a rota, cada consulta ao banco, com o tempo de cada uma | descobrir onde ficou lento (em gráfico, no APM: receita 2, passo 4) |`,
    `| **Alertas enviados** | busca *Alertas enviados — ${ns.toUpperCase()}* | um alerta que o Kibana gerou e se ele chegou ao Telegram | conferir avisos |`,
  ].join('\n');
}

export function secaoIds(): string {
  return [
    '### Os ids que ligam tudo',
    '',
    '```',
    'Aba do navegador ── session.id ─┐',
    '                                ├─ Clique ── interactionId ─┐',
    '                                │                           ├─ Requisição ── correlationId ─┬─ Trilha (ação)',
    '                                │                           │                               ├─ Auditoria e tela',
    '                                │                           │                               └─ Log técnico',
    '                                │                           └─ Trilha ── trace_id ── Traces (a requisição por dentro)',
    '```',
    '',
    '| Id | Campo | O que identifica | Está em |',
    '|---|---|---|---|',
    '| **Sessão do navegador** | `attributes.session.id` | uma aba do navegador, do momento em que abre até fechar | Auditoria e tela |',
    '| **Interação** | `attributes.interactionId` | um clique ou envio, e as requisições que ele disparou | Auditoria e tela; Logs técnicos |',
    '| **Correlação** | `attributes.correlationId` | uma requisição à API. **É a chave principal** | Trilha; Auditoria e tela; Logs técnicos |',
    '| **Trace** | `trace_id` | a requisição por dentro: cada SQL e o tempo de cada parte | Trilha; Auditoria; Logs técnicos; Traces |',
    '| **Id da ação** | `attributes.app.action.id` | uma ação da trilha (único, gerado no servidor) | Trilha |',
    '| **Id do evento** | `attributes.event.id` | um documento (uso técnico) | todas |',
    '| **Usuário** | `attributes.user.id` | quem fez (pessoa da equipe ou cliente do portal) | Trilha; Auditoria |',
    '| **Sessão de caixa** | `attributes.app.entity.caixa_sessao` | um caixa, da abertura ao fechamento | Trilha |',
    '| **Comanda, pedido, cliente…** | `attributes.app.entity.<tipo>` | o objeto de negócio que a ação tocou | Trilha |',
    '',
    'A Trilha **não** tem a sessão do navegador nem a interação: para chegar nela a partir de um clique, passe pela **Correlação**.',
  ].join('\n');
}

export function secaoReceitas(ns: Ns, alvo: Alvo): string {
  const q = guiaConsultas(ns);
  const NS = ns.toUpperCase();
  const troque = `Troque \`${COLE}\` pelo valor (entre as aspas) e aperte **Enter**.`;
  return [
    '### Receitas',
    '',
    '**1. "O cliente (ou o operador) diz que algo deu errado"**',
    `1. Abra ${abrir(alvo, `Trilha funcional ${NS} — ações`, busca(`quiver-tap-functional-${ns}-acoes`))}.`,
    '2. Na barra de busca, filtre pela empresa e pela pessoa: `attributes.empresa.name : "Nome do bar*"` e `attributes.user.name : "Maria*"`.',
    '3. Leia a coluna **O que aconteceu**. Se começar com *Recusado* ou *Falhou*, o motivo está na própria frase e em **Tipo do erro**.',
    '4. Precisa de mais detalhe? Abra a linha (seta à esquerda), copie a **Correlação** e siga a receita 2.',
    '',
    '**2. "Quero ver tudo o que aconteceu numa requisição"**',
    `1. Abra ${abrir(alvo, 'Tudo de uma requisição', esqlLink(q.requisicao), q.requisicao)} ${troque}`,
    '2. As linhas vêm em ordem de horário. A coluna **fonte** diz de onde veio cada uma: **Trilha** (a ação de negócio, em português), **Auditoria e tela** (o que o navegador e o banco registraram) ou **Log técnico** (o servidor). **o_que_aconteceu** traz a frase de cada linha.',
    `3. Para ver a requisição por dentro, copie o \`trace_id\` da linha da Trilha e abra ${abrir(alvo, 'A requisição por dentro', esqlLink(q.trace), q.trace)} ${troque} Cada linha é uma parte: a rota, cada SQL (**attributes.db.query.text**) e quanto tempo levou (**ms**).`,
    `4. Prefere ver em gráfico? Abra ${alvo === 'kibana' ? `[A requisição no APM](${apmTraceLink(COLE)})` : `**A requisição no APM** (endereço \`${apmTraceLink(COLE)}\`)`} e, na barra de endereço do navegador, troque \`${COLE}\` pelo \`trace_id\`. Cada barra é uma parte da requisição, na ordem em que aconteceu, e a mais comprida é a que mais demorou. Só aparecem requisições a partir da ligação do APM (${ns === 'prd' ? '20/12/2026' : '16/12/2026'}); as anteriores, só pelo passo 3.`,
    '',
    '**3. "O que essa pessoa fez nesta aba?"**',
    '1. Ache a **Sessão do navegador** (`attributes.session.id`) num evento de tela da pessoa (por exemplo, filtrando `attributes.user.name` no data view `logs-*`).',
    `2. Abra ${abrir(alvo, 'Linha do tempo da aba', esqlLink(q.sessao), q.sessao)} ${troque}`,
    '3. Cada `ui.click` tem uma **Interação**; as requisições que ela disparou têm a mesma Interação e uma **Correlação**: use a receita 2 com ela.',
    `4. Para ver só um clique e o que ele causou: ${abrir(alvo, 'O que um clique causou', esqlLink(q.clique), q.clique)}`,
    '',
    '**4. "Quero o turno inteiro de um caixa"**',
    '1. Na Trilha, abra uma ação do caixa (abrir, fechar, lançar) e copie **Sessão de caixa (id)**.',
    `2. Abra ${abrir(alvo, 'Turno do caixa', esqlLink(q.caixa, 'now-30d'), q.caixa)} ${troque}`,
    '',
    '**5. "Quero a história de uma comanda"**',
    '1. Copie **Comanda (id)** de qualquer ação dela.',
    `2. Abra ${abrir(alvo, 'História da comanda', esqlLink(q.comanda, 'now-30d'), q.comanda)} ${troque}`,
    '',
    '**6. "Chegou um alerta no Telegram"**',
    `1. Abra ${abrir(alvo, `Alertas enviados — ${NS}`, busca(`quiver-tap-alertas-enviados-${ns}`))}: **ruleName** diz qual regra disparou e **delivery** se a mensagem chegou (\`sent\`).`,
    `2. Para o contexto, use os painéis ${abrir(alvo, 'Operação', painel(`quiver-tap-operacao-${ns}`))} e ${abrir(alvo, 'Saúde da plataforma', painel(`quiver-tap-saude-${ns}`))}.`,
    '',
    '**Dicas:** passe o mouse sobre um valor e clique na **lupa com +** para filtrar por ele · `campo : *` acha onde o campo existe · `not` exclui · `*` no fim do texto acha o começo de um nome.',
  ].join('\n');
}

const GRUPOS: FieldGroup[] = ['Ação', 'Quem', 'Onde', 'Objetos do negócio', 'Cliente', 'Cancelamento', 'Operação', 'Login e senha', 'Conteúdo', 'Banco de dados', 'Técnico'];

/** Campos da trilha, por grupo, gerados do dicionário. */
export function secaoCamposTrilha(): string {
  const out = [
    '### Campos da Trilha funcional',
    '',
    'O **Rótulo** é o nome que aparece na coluna do Discover; o **Campo** é o que se digita na busca. *(dado pessoal)* marca nome, telefone, e-mail e textos digitados.',
  ];
  for (const g of GRUPOS) {
    const rows = FIELD_DICTIONARY.filter((f) => f.group === g);
    if (!rows.length) continue;
    out.push('', `**${g}**`, '', '| Rótulo | Campo | Para que serve |', '|---|---|---|');
    for (const f of rows) out.push(`| ${cell(f.label)} | \`${f.field}\` | ${cell(f.description)}${f.pii ? ' *(dado pessoal)*' : ''} |`);
  }
  return out.join('\n');
}

/** Campos mais úteis das outras fontes (conferidos no mapeamento de PRD em 15/12/2026). */
export const CAMPOS_OUTRAS = {
  tela: [
    ['attributes.event.action', 'O que aconteceu: `ui.click` (clique), `ui.page_view` (abriu uma tela), `ui.submit` (enviou formulário), `ui.error` (erro na tela), `http.request.completed` (requisição respondida).'],
    ['attributes.ui.screen', 'Tela onde aconteceu.'],
    ['attributes.session.id', 'Sessão do navegador (uma aba).'],
    ['attributes.interactionId', 'Um clique ou envio e as requisições que ele disparou.'],
    ['attributes.correlationId', 'A requisição: liga à Trilha e aos Logs técnicos.'],
    ['attributes.user.id', 'Quem fez.'],
    ['attributes.actor.type', 'Tipo de autor: usuario, anonymous (sem login) ou system.'],
    ['attributes.http.route', 'Rota da API chamada.'],
    ['attributes.http.response.status_code', 'Código da resposta (200 deu certo; 4xx recusado; 5xx falha).'],
    ['body.text', 'Mensagem do evento.'],
  ],
  tecnico: [
    ['severity_text', 'Gravidade: info, warn, error.'],
    ['body.text', 'A mensagem do servidor (ex.: request completed).'],
    ['attributes.correlationId', 'A requisição: liga à Trilha e à Auditoria.'],
    ['attributes.interactionId', 'O clique que originou a requisição, quando veio da tela.'],
    ['attributes.route', 'Rota da API.'],
    ['attributes.statusCode', 'Código da resposta.'],
    ['attributes.responseTime', 'Tempo de resposta em milissegundos.'],
    ['attributes.exception.message', 'Mensagem do erro, quando houve.'],
    ['trace_id', 'A requisição no APM.'],
  ],
} as const;

export function secaoCamposOutras(ns: Ns): string {
  const i = idx(ns);
  const tabela = (rows: ReadonlyArray<readonly [string, string]>) => ['| Campo | Para que serve |', '|---|---|', ...rows.map(([c, d]) => `| \`${c}\` | ${cell(d)} |`)];
  return [
    `### Campos da Auditoria e tela (\`${i.tela}\`)`, '', ...tabela(CAMPOS_OUTRAS.tela), '',
    `### Campos dos Logs técnicos (\`${i.tecnico}\`)`, '', ...tabela(CAMPOS_OUTRAS.tecnico),
  ].join('\n');
}

/** Todos os campos que o guia cita fora da Trilha, por índice (o apply confere que existem). */
export function camposCitados(ns: Ns): Array<{ index: string; field: string }> {
  const i = idx(ns);
  return [
    ...CAMPOS_OUTRAS.tela.map(([field]) => ({ index: i.tela, field })),
    ...CAMPOS_OUTRAS.tecnico.map(([field]) => ({ index: i.tecnico, field })),
  ];
}

/** Página do repositório (docs/observability/GUIA-INVESTIGAR.md), com PRD como referência. */
export function renderGuiaDoc(): string {
  const ns: Ns = 'prd';
  return [
    '# Guia: como investigar no Kibana',
    '',
    'Work item: TAP-209. Gerado por `backend/scripts/obs/functional-dictionary.ts md` a partir de `backend/scripts/obs/kibana-guia.ts`',
    'e do dicionário da trilha. Não edite à mão. No Kibana, o mesmo conteúdo está no painel **Quiver Tap · Guia: como investigar**,',
    'com links que abrem cada busca pronta. Aqui os exemplos usam os índices de PRD; em DEV troque `-prd` por `-dev`.',
    '',
    secaoIntro(ns).replace(/^## .*\n/, ''),
    '',
    secaoFontes(ns),
    '',
    secaoIds(),
    '',
    secaoReceitas(ns, 'doc'),
    '',
    secaoCamposTrilha(),
    '',
    secaoCamposOutras(ns),
    '',
  ].join('\n');
}
