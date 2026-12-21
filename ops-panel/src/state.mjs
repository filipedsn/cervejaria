/**
 * Máquina de estados do painel. Função pura: snapshot dos coletores → o que a tela mostra.
 *
 * Entrega (HEAD da main):
 *   local → pr → main (CI + build) → aguardando (aprovação) → publicando → em_dia
 *   desvios: falhou (CI do PR ou deploy), atrasada (PRD atrás da main sem run ativo).
 *   Se a main está à frente só com documentos, o site conta como em dia (não há o que publicar).
 * Ambientes: git, dev, pipeline (esteira), prd — cada um com { state, level, title, subtitle, facts, actions }.
 * level: ok | run | warn | bad | off.
 *
 * Os textos são para quem não é da área: nada de jargão sem explicação.
 */

import { infraView } from './infra.mjs';

export const STEPS = [
  {
    id: 'local',
    label: 'No computador',
    hint: 'Alguém está mexendo no código neste PC. Nada disso aparece para os clientes ainda.',
  },
  {
    id: 'pr',
    label: 'Em revisão (PR)',
    hint: 'A mudança foi enviada ao GitHub como um pedido de mudança (PR) e os testes automáticos conferem se nada quebrou. Se a mudança não mexe no sistema (só o painel ou documentos), com os testes ok você já pode aceitar.',
  },
  {
    id: 'dev',
    label: 'Ambiente de testes',
    hint: 'Os testes automáticos passaram. Confira a mudança no ambiente de testes deste PC (http://localhost:5202) antes de aceitar: o botão Testar coloca o PR lá. O site dos clientes não muda.',
  },
  {
    id: 'main',
    label: 'Testes e montagem',
    hint: 'A mudança entrou na versão oficial. A esteira testa tudo de novo e monta a nova versão (cerca de 2 minutos).',
  },
  {
    id: 'aguardando',
    label: 'Sua autorização',
    hint: 'A esteira parou e espera você autorizar a publicação. Nada chega aos clientes sem esse clique.',
  },
  {
    id: 'prd',
    label: 'No ar para clientes',
    hint: 'Os clientes usam esta versão em tap.quivercloud.com.br.',
  },
];

const MAIN_JUST_MERGED_MS = 3 * 60_000;
const BACKUP_MAX_AGE_H = 26;
const DISK_WARN_PCT = 85;

export const short = (sha) => (sha ? String(sha).slice(0, 7) : '—');

// Números de versão do snapshot atual ({ sha: 855 }); definido no início de deriveState.
let versionNumbers = {};
let baseVersions = {};
const num = (sha) => (sha ? (versionNumbers[sha] ?? null) : null);
/** "V855"; fora da main, "V855+2" (a V855 mais 2 mudanças ainda não aceitas); sem informação, o hash curto. */
export const ver = (sha) => {
  if (num(sha)) return `V${num(sha)}`;
  const b = sha ? baseVersions[sha] : null;
  return b ? `V${b.base}+${b.ahead}` : short(sha);
};
/** "V855 (89e7d42)" — o hash entre parênteses aparece pequeno na tela. */
const verFull = (sha) => (ver(sha) !== short(sha) ? `${ver(sha)} (${short(sha)})` : short(sha));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const prOpenOk = (pr) =>
  Boolean(pr && !pr.isDraft && pr.baseBranch === 'main' && pr.mergeable === 'MERGEABLE' && (pr.state === undefined || pr.state === 'OPEN'));

/** A main exige PR atualizado (strict): BEHIND não pode ser aceito. */
export function isMergeReady(pr) {
  return prOpenOk(pr) && pr.ci === 'success' && pr.mergeState !== 'BEHIND';
}

/** Feito sobre uma main antiga: precisa trazer as últimas mudanças (os testes rodam de novo). */
export function needsUpdate(pr) {
  return prOpenOk(pr) && pr.mergeState === 'BEHIND' && pr.ci !== 'failure';
}

/** Recém-criado/atualizado: o GitHub ainda não registrou o CI ou não calculou o merge. */
export function prWarmingUp(pr) {
  return Boolean(pr && !pr.isDraft && pr.baseBranch === 'main' && (pr.ci === 'none' || pr.mergeable === 'UNKNOWN'));
}

function prAction(pr) {
  if (isMergeReady(pr)) return { name: 'pr.merge', label: 'Aceitar', params: { number: pr.number }, confirm: 'merge' };
  if (needsUpdate(pr)) return { name: 'pr.update', label: 'Atualizar', params: { number: pr.number }, confirm: 'simple' };
  return null;
}

/** PR pronto que mexe no sistema (API ou telas) e ainda não está no ambiente de testes. Sem a lista de arquivos, assume que mexe. */
export function prNeedsDevTest(pr, devSha) {
  return isMergeReady(pr) && pr.touchesApp !== false && Boolean(pr.headSha) && pr.headSha !== devSha;
}

const unavailable = (title, error) => ({
  state: 'indisponivel',
  level: 'off',
  title: `${title}: sem informação`,
  subtitle: 'Não foi possível ler esta parte agora. Clique em Recarregar no topo; se continuar, chame quem desenvolve.',
  facts: [['Erro', error || 'sem resposta']],
  actions: [],
});

/**
 * Publicação autorizada e em curso: o job deploy-prd já saiu da espera (na fila, rodando
 * ou recém-concluído) e os jobs de teste e montagem terminaram.
 */
function deployJobStarted(run) {
  const jobs = run?.jobs ?? [];
  const deploy = jobs.find((j) => j.name === 'deploy-prd');
  if (!deploy || deploy.status === 'waiting') return false;
  return deploy.status === 'in_progress' || jobs.every((j) => j === deploy || j.status === 'completed');
}

const ciLabel = (ci) =>
  ({ success: 'testes ok', failure: 'testes falharam', pending: 'testando…', none: 'sem testes' })[ci] ?? ci;

function runLabel(run) {
  if (run.status !== 'completed') return run.status === 'waiting' ? 'esperando sua autorização' : 'em andamento';
  if (run.rejected) return 'publicação recusada';
  return { success: 'concluída', failure: 'falhou', cancelled: 'cancelada', skipped: 'pulada' }[run.conclusion] ?? run.conclusion;
}

const runFailed = (run) => run?.status === 'completed' && run.conclusion === 'failure' && !run.rejected;

const CONTAINER_TEXT = {
  running: 'rodando',
  healthy: 'saudável',
  unhealthy: 'com problema',
  starting: 'iniciando',
  exited: 'parado',
  restarting: 'reiniciando',
};
const containerText = (...values) => values.filter(Boolean).map((v) => CONTAINER_TEXT[v] ?? v).join(', ') || '—';

const DEV_CONTAINER_NAMES = { 'cervejaria-db-dev': 'Banco de dados', elasticsearch: 'Logs (Elasticsearch)' };

export function deriveDelivery(snapshot, now = Date.now()) {
  const git = snapshot.git?.ok ? snapshot.git.data : null;
  const gh = snapshot.github?.ok ? snapshot.github.data : null;
  const prd = snapshot.prd?.ok ? snapshot.prd.data : null;
  const mainSha = git?.mainSha ?? null;
  const prdSha = prd?.releaseSha ?? null;
  const runs = gh?.runs ?? [];
  const prs = gh?.prs ?? [];
  const devSha = snapshot.dev?.ok ? snapshot.dev.data.releaseSha : null;
  // Pasta fixada numa versão (Testar o PR): o PR é o que tem essa versão como a mais recente.
  const branchPr =
    git && git.branch !== 'main'
      ? prs.find((p) => (git.branch === 'HEAD' ? p.headSha === git.headSha : p.branch === git.branch)) ?? null
      : null;

  const docsOnly = Boolean(snapshot.pending?.docsOnly);
  let state = null;
  let run = null;
  if (!mainSha || !prdSha) {
    state = 'desconhecido';
  } else if (prdSha !== mainSha) {
    run = runs.find((r) => r.sha === mainSha) ?? null;
    if (!run) {
      const age = git.mainDate ? now - Date.parse(git.mainDate) : Infinity;
      state = age < MAIN_JUST_MERGED_MS && !docsOnly ? 'main' : 'atrasada';
    } else if (run.status === 'waiting') {
      state = 'aguardando';
    } else if (run.status !== 'completed') {
      state = deployJobStarted(run) ? 'publicando' : 'main';
    } else if (runFailed(run)) {
      state = 'falhou';
    } else {
      state = 'atrasada';
    }
  }
  /** Os clientes já têm tudo o que muda o sistema. */
  const current = Boolean(mainSha && prdSha) && (prdSha === mainSha || (state === 'atrasada' && docsOnly));
  if (current) {
    if (branchPr && branchPr.ci === 'failure') state = 'falhou';
    else if (branchPr) state = isMergeReady(branchPr) && branchPr.touchesApp !== false ? 'teste' : 'pr';
    else if (git.branch !== 'main' || git.dirtyCount > 0 || git.ahead > 0) state = 'local';
    else state = 'em_dia';
  }
  const docsPending = current && prdSha !== mainSha;

  const failedAt = state === 'falhou' ? (branchPr && current ? 'pr' : 'prd') : null;
  const activeId = {
    local: 'local',
    pr: 'pr',
    teste: 'dev',
    main: 'main',
    aguardando: 'aguardando',
    atrasada: 'aguardando',
    publicando: 'prd',
    falhou: failedAt,
    em_dia: null,
    desconhecido: null,
  }[state];
  const activeIndex = activeId ? STEPS.findIndex((s) => s.id === activeId) : STEPS.length;

  const detail = {
    local: git
      ? git.dirtyCount
        ? plural(git.dirtyCount, 'arquivo alterado', 'arquivos alterados')
        : git.branch === 'main'
          ? 'nada em andamento'
          : git.branch === 'HEAD'
            ? `pasta na versão fixa ${ver(git.headSha)}`
            : `pasta ${git.branch}`
      : '—',
    pr: branchPr ? `PR #${branchPr.number}, ${ciLabel(branchPr.ci)}` : prs.length ? `${prs.length} PR(s) aberto(s)` : gh ? 'nenhum PR' : 'sem leitura',
    dev:
      state === 'teste'
        ? devSha === branchPr.headSha
          ? `PR #${branchPr.number} em teste`
          : 'falta testar'
        : state === 'pr' && branchPr?.touchesApp === false && isMergeReady(branchPr)
          ? 'não precisa: não mexe no sistema'
          : devSha
            ? `versão ${ver(devSha)}`
            : '—',
    main: docsPending ? 'só documentos' : mainSha ? `versão ${ver(mainSha)}` : '—',
    aguardando:
      state === 'aguardando'
        ? 'esperando você'
        : state === 'atrasada'
          ? 'não publicada'
          : state === 'publicando'
            ? 'autorizada'
            : docsPending
              ? 'só documentos'
              : run
                ? runLabel(run)
                : '—',
    prd:
      state === 'publicando'
        ? `publicando ${ver(mainSha)}`
        : prdSha
          ? `versão ${ver(prdSha)}${prdSha === mainSha ? ', a mais recente' : ''}`
          : 'sem resposta',
  };

  const steps = STEPS.map((step, i) => {
    let status = i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'todo';
    if (i === activeIndex && state === 'atrasada') status = 'warn';
    if (i === activeIndex && state === 'falhou') status = 'error';
    if (state === 'desconhecido') status = 'todo';
    return { ...step, status, detail: detail[step.id] };
  });

  return { state, mainSha, prdSha, run, branchPr, steps, current, docsPending };
}

function gitCard(snapshot, delivery) {
  if (!snapshot.git?.ok) return unavailable('Código', snapshot.git?.error);
  const g = snapshot.git.data;
  const prs = snapshot.github?.ok ? snapshot.github.data.prs : [];
  const devSha = snapshot.dev?.ok ? snapshot.dev.data.releaseSha : null;
  let state = 'limpo';
  let level = 'ok';
  let title = 'Sem pendências';
  // Nada aqui é tarefa do usuário: trabalho de quem desenvolve é azul; cópia atrasada é só informação.
  if (g.dirtyCount > 0) {
    [state, level, title] = ['alteracoes', 'run', `Trabalho em andamento neste PC (${plural(g.dirtyCount, 'arquivo', 'arquivos')})`];
  } else if (g.branch !== 'main' && g.branch !== 'HEAD' && g.ahead > 0 && !delivery.branchPr) {
    [state, level, title] = ['sem_pr', 'run', 'Mudanças ainda sem pedido de revisão (PR)'];
  } else if (g.branch === 'main' && g.behind > 0) {
    [state, level, title] = ['atras', 'off', `Cópia deste PC ${plural(g.behind, 'versão', 'versões')} atrás`];
  }
  return {
    state,
    level,
    title,
    subtitle: 'Onde o código fica guardado (GitHub) e os pedidos de mudança (PRs) esperando para entrar na versão oficial.',
    facts: [
      ['Pasta de trabalho (branch)', g.branch === 'HEAD' ? `versão fixa ${verFull(g.headSha)}, para o ambiente de testes` : g.branch],
      ['Diferença para a oficial', `${g.ahead} à frente, ${g.behind} atrás`],
      ['Versão oficial (main)', verFull(g.mainSha)],
    ],
    prs: prs.map((pr) => ({
      ...pr,
      ciLabel: ciLabel(pr.ci),
      behind: pr.mergeState === 'BEHIND',
      action: prAction(pr),
      inDev: Boolean(devSha && pr.headSha === devSha),
      testAction: g.trackedDirty === 0 && prNeedsDevTest(pr, devSha)
        ? { name: 'dev.testPr', label: 'Testar', params: { number: pr.number }, confirm: 'test-pr' }
        : null,
    })),
    actions: [],
  };
}

function devCard(snapshot, delivery) {
  if (!snapshot.dev?.ok) return unavailable('Ambiente de testes', snapshot.dev?.error);
  const d = snapshot.dev.data;
  const containersOk = d.containers.every((c) => c.ok);
  let state;
  if (!d.dockerOk) state = 'degradado';
  else if (d.apiReady && d.webOk && containersOk) state = 'ok';
  else if (!d.apiReady && !d.webOk && !d.supervisorAlive) state = 'parado';
  else if (d.supervisorAlive && !(d.apiReady && d.webOk)) state = 'subindo';
  else state = 'degradado';

  const vsSite = compareWithSite(d.releaseSha, delivery.prdSha, snapshot.compare);
  const sameAsSite = delivery.docsPending && d.releaseSha === delivery.prdSha;
  const behindMain = Boolean(state === 'ok' && d.releaseSha && delivery.mainSha && d.releaseSha !== delivery.mainSha && !sameAsSite);
  const testingPr = d.releaseSha && d.code?.kind === 'pr' && d.code.sha === d.releaseSha ? d.code.pr : null;
  const title = {
    ok: testingPr ? `Ligado · PR #${testingPr}` : d.releaseSha ? `Ligado · ${ver(d.releaseSha)}` : 'Ligado',
    parado: 'Desligado',
    subindo: 'Ligando…',
    degradado: d.dockerOk ? 'Com problema' : 'Docker desligado',
  }[state];
  const level = { ok: 'ok', parado: 'off', subindo: 'run', degradado: 'bad' }[state];

  const pieces = [
    { label: 'Sistema (API :3002)', ok: Boolean(d.apiReady) },
    { label: 'Telas (web :5202)', ok: Boolean(d.webOk) },
    ...d.containers.map((c) => ({ label: DEV_CONTAINER_NAMES[c.name] ?? c.name, ok: Boolean(c.ok) })),
  ];
  const facts = [
    ['Versão', d.releaseSha ? verFull(d.releaseSha) : '—'],
    ['Comparado ao site', vsSite.text],
    ['Dados do banco', d.prdCopy ? `cópia do site, ${ageText(Date.parse(snapshot.at) - Date.parse(d.prdCopy.at))}` : 'dados próprios de teste'],
  ];
  if (!d.dockerOk) facts.unshift(['Docker', d.dockerError || 'desligado']);

  // O DEV roda da pasta do projeto: trocar a versão troca a pasta, que precisa estar sem alterações não salvas.
  const git = snapshot.git?.ok ? snapshot.git.data : null;
  const canSwitch = Boolean(git && git.trackedDirty === 0);
  const wantsPrd = Boolean(delivery.prdSha && d.releaseSha !== delivery.prdSha);
  const canMatchPrd = canSwitch && wantsPrd;
  const canSync = Boolean(canSwitch && delivery.mainSha && d.releaseSha !== delivery.mainSha);
  if (testingPr) facts.push(['Código em teste', `PR #${testingPr}, ainda não aceito`]);
  else if (git && git.branch === 'HEAD') facts.push(['Código em teste', 'pasta do projeto numa versão fixa']);
  else if (git && git.branch !== 'main') facts.push(['Código em teste', `pasta de trabalho ${git.branch}`]);
  if (wantsPrd && !canSwitch) facts.push(['Igualar ao site', 'salve (commit) as alterações da pasta do projeto antes']);

  const actions =
    state === 'parado'
      ? [{ name: 'dev.start', label: 'Ligar' }]
      : [
          { name: 'dev.restart', label: 'Reiniciar', confirm: 'simple' },
          { name: 'dev.stop', label: 'Desligar', confirm: 'simple' },
        ];
  const dbUp = d.containers.some((c) => c.name === 'cervejaria-db-dev' && c.ok);
  if (dbUp && state !== 'degradado') {
    actions.splice(state === 'parado' ? 1 : 0, 0, { name: 'dev.copyPrd', label: 'Copiar o banco do site', confirm: 'copy' });
  }
  if (state !== 'degradado') {
    // Com o site já na versão oficial, "Igualar ao site" basta (e ainda oferece copiar o banco).
    if (canSync && delivery.mainSha !== delivery.prdSha) {
      actions.unshift({ name: 'dev.sync', label: `Trazer a versão oficial (${ver(delivery.mainSha)})`, confirm: 'simple' });
    }
    if (canMatchPrd) {
      actions.unshift({ name: 'dev.matchPrd', label: `Igualar ao site (${ver(delivery.prdSha)})`, confirm: 'match-prd', version: ver(delivery.prdSha) });
    }
  }
  return {
    state,
    level,
    title,
    subtitle: 'Cópia do sistema que roda neste PC para testar mudanças antes dos clientes. Ligar ou desligar não afeta o site.',
    sha: d.releaseSha,
    behindMain,
    testingPr,
    workBranch: git && git.branch !== 'main' && git.branch !== 'HEAD' ? git.branch : null,
    canSwitch,
    canSync,
    canMatchPrd,
    facts,
    pieces,
    compare: vsSite.lists,
    actions,
  };
}

/** Diferença entre o que roda no ambiente de testes e o que está no site. */
export function compareWithSite(devSha, prdSha, compare) {
  if (!devSha || !prdSha) return { text: '—', lists: null };
  if (devSha === prdSha) return { text: 'igual ao site', lists: null };
  const lists = {
    devOnly: (compare?.devOnly ?? []).map((c) => ({ ...c, version: ver(c.sha) })),
    prdOnly: (compare?.prdOnly ?? []).map((c) => ({ ...c, version: ver(c.sha) })),
  };
  const [devN, prdN] = [num(devSha), num(prdSha)];
  let text;
  if (devN && prdN) {
    const diff = devN - prdN;
    text = diff < 0 ? `${plural(-diff, 'versão', 'versões')} atrás do site` : `${plural(diff, 'versão', 'versões')} à frente do site`;
  } else {
    text = lists.devOnly.length
      ? `${plural(lists.devOnly.length, 'mudança', 'mudanças')} em teste que ${lists.devOnly.length === 1 ? 'não está' : 'não estão'} no site`
      : 'diferente do site';
  }
  return { text, lists: lists.devOnly.length || lists.prdOnly.length ? lists : null };
}

function pipelineCard(snapshot) {
  if (!snapshot.github?.ok) return unavailable('Esteira', snapshot.github?.error);
  const runs = snapshot.github.data.runs;
  const waiting = runs.find((r) => r.status === 'waiting');
  const active = runs.find((r) => r.status !== 'completed');
  const last = runs[0];
  let state = 'ociosa';
  let level = 'ok';
  let title = 'Parada, nada pendente';
  const actions = [];
  if (waiting) {
    [state, level, title] = ['aguardando', 'warn', `Versão ${ver(waiting.sha)} esperando sua autorização`];
    actions.push(
      {
        name: 'deploy.approve',
        label: 'Publicar no site',
        params: { runId: waiting.id, sha: waiting.sha },
        confirm: 'deploy',
        primary: true,
        explain: 'Antes de confirmar, você vê o que muda para os clientes.',
      },
      { name: 'deploy.reject', label: 'Não publicar agora', params: { runId: waiting.id }, confirm: 'simple' },
    );
  } else if (active) {
    [state, level, title] = ['rodando', 'run', deployJobStarted(active) ? `Publicando ${ver(active.sha)}` : `Testando ${ver(active.sha)}`];
  } else if (runFailed(last)) {
    [state, level, title] = ['falhou', 'bad', `A última passagem falhou (${ver(last.sha)})`];
  }
  return {
    state,
    level,
    title,
    subtitle: 'Linha automática que testa, monta e publica cada nova versão oficial. Sempre para e pede sua autorização antes de publicar.',
    facts: [],
    runs: runs.slice(0, 4).map((r) => ({ ...r, short: short(r.sha), version: ver(r.sha), label: runLabel(r), reason: r.rejected ? rejectionHint(r) : '' })),
    actions,
  };
}

/** Desenho da esteira (deploy-vps.yml): colunas na ordem das dependências entre jobs. */
export const FLOW_LAYOUT = [
  [{ job: 'resolve-sha', label: 'Preparar', desc: 'Confere a versão e se há mudanças no banco de dados.' }],
  [
    { job: 'ci / build-and-unit', label: 'Testes automáticos', desc: 'Verifica se nada quebrou.' },
    { job: 'docker-build-sha', label: 'Montar a versão', desc: 'Empacota o sistema para o servidor.' },
  ],
  [{ job: 'deploy-prd', label: 'Publicar no site', desc: 'Espera sua autorização, faz backup e instala.' }],
];

const JOB_TEXT = {
  done: 'concluído',
  running: 'em andamento',
  waiting: 'esperando sua autorização',
  failed: 'falhou',
  rejected: 'publicação recusada',
  cancelled: 'cancelado',
  skipped: 'não executado',
  todo: 'na fila',
};
const JOB_LEVEL = { done: 'ok', running: 'run', waiting: 'warn', failed: 'bad' };

function jobStatus(job, spec, run) {
  if (!job) {
    if (run.status === 'waiting' && spec.job === 'deploy-prd') return 'waiting';
    return run.status === 'completed' ? 'skipped' : 'todo';
  }
  if (job.status === 'waiting') return 'waiting';
  if (job.status === 'in_progress') return 'running';
  if (job.status !== 'completed') return 'todo';
  if (job.conclusion === 'success') return 'done';
  if (job.conclusion === 'skipped') return 'skipped';
  if (job.conclusion === 'cancelled') return 'cancelled';
  if (run.rejected && spec.job === 'deploy-prd') return 'rejected';
  return 'failed';
}

export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

function flowJob(job, spec, run, now) {
  const status = jobStatus(job, spec, run);
  const started = job?.startedAt ? Date.parse(job.startedAt) : null;
  const ended = job?.completedAt ? Date.parse(job.completedAt) : status === 'running' ? now : null;
  const steps = job?.steps ?? [];
  return {
    label: spec.label,
    desc: spec.desc,
    status,
    level: JOB_LEVEL[status] ?? 'off',
    statusText: JOB_TEXT[status],
    time: started && ended ? duration(ended - started) : '',
    progress: status === 'running' && steps.length ? { done: steps.filter((s) => s.status === 'completed').length, total: steps.length } : null,
    url: job?.url ?? run.url,
    reason: status === 'rejected' ? rejectionHint(run) : '',
  };
}

const rejectionHint = (run) => (run.rejectedReason ? `Motivo da recusa: ${run.rejectedReason}` : 'Recusada no portão de aprovação; nada foi publicado.');

/** Run em foco (o ativo ou o mais recente) desenhado como no GitHub Actions. */
export function flowView(runs, now = Date.now(), subjects = new Map()) {
  const run = runs.find((r) => r.status !== 'completed') ?? runs[0];
  if (!run) return null;
  const jobs = run.jobs ?? [];
  const used = new Set();
  const columns = FLOW_LAYOUT.map((column) =>
    column.map((spec) => {
      const job = jobs.find((j) => j.name === spec.job);
      if (job) used.add(job);
      return flowJob(job, spec, run, now);
    }),
  );
  for (const job of jobs.filter((j) => !used.has(j))) {
    columns[1].push(flowJob(job, { job: job.name, label: job.name, desc: '' }, run, now));
  }
  const started = Date.parse(run.createdAt);
  const ended = run.status === 'completed' && run.updatedAt ? Date.parse(run.updatedAt) : now;
  return {
    live: run.status !== 'completed',
    sha: short(run.sha),
    version: ver(run.sha),
    // displayTitle do GitHub vem truncado; o assunto do commit local vem inteiro.
    title: subjects.get(run.sha) ?? run.title,
    url: run.url,
    label: runLabel(run),
    reason: run.rejected ? rejectionHint(run) : '',
    level: run.status === 'waiting' ? 'warn' : run.status !== 'completed' ? 'run' : runFailed(run) ? 'bad' : run.conclusion === 'success' ? 'ok' : 'off',
    trigger: run.event === 'workflow_dispatch' ? 'iniciada pelo painel' : 'automática, depois de aceitar um PR',
    startedAt: run.createdAt,
    total: duration(ended - started),
    columns,
  };
}

function prdCard(snapshot, delivery, now) {
  if (!snapshot.prd?.ok) return unavailable('Site dos clientes', snapshot.prd?.error);
  const p = snapshot.prd.data;
  const vps = p.vps?.configured && p.vps.ok ? p.vps.data : null;
  const infra = vps
    ? infraView(vps, p.vpsHistory ?? [], now, {
        version: ver,
        manage: Boolean(p.backupFiles),
        scheduleManage: Boolean(p.scheduleManage),
      })
    : null;
  const issues = [];
  if (vps) {
    if (infra?.containers.length) {
      issues.push(...infra.issues);
    } else {
      if (vps.api?.health && vps.api.health !== 'healthy') issues.push(`sistema ${CONTAINER_TEXT[vps.api.health] ?? vps.api.health}`);
      if (vps.db?.status && vps.db.status !== 'running') issues.push('banco de dados parado');
    }
    if (vps.disk_pct >= DISK_WARN_PCT) issues.push(`disco ${vps.disk_pct}% cheio`);
    if (vps.backup?.mtime && (vps.now - vps.backup.mtime) / 3600 > BACKUP_MAX_AGE_H) issues.push('backup atrasado');
  }

  let state = 'ok';
  let level = 'ok';
  let title = 'No ar';
  if (!p.healthOk) [state, level, title] = ['fora', 'bad', 'Fora do ar'];
  else if (!p.readyOk) [state, level, title] = ['degradado', 'bad', `Com problema (o site respondeu erro ${p.readyStatus})`];
  else if (issues.length) [state, level, title] = ['degradado', 'warn', `Atenção: ${issues.join(', ')}`];

  const behind = delivery.mainSha && p.releaseSha && p.releaseSha !== delivery.mainSha && !delivery.docsPending;
  const backupLate = vps?.backup?.mtime && (vps.now - vps.backup.mtime) / 3600 > BACKUP_MAX_AGE_H;
  const tiles = infra
    ? [
        {
          label: 'Versão no ar',
          value: ver(p.releaseSha),
          note: behind ? `há uma mais nova: ${ver(delivery.mainSha)}` : 'a mais recente',
          since: behind ? null : ((vps.deploys ?? []).filter((x) => x.sha === p.releaseSha && x.result === 'ok').at(-1)?.at ?? null),
          level: behind ? 'warn' : 'ok',
        },
        {
          label: 'Resposta do site',
          value: p.healthOk ? `${p.latencyMs} ms` : 'sem resposta',
          note: p.healthOk ? 'agora' : 'o site não respondeu',
          level: p.healthOk ? (p.latencyMs >= 2000 ? 'warn' : 'ok') : 'bad',
        },
        {
          label: 'Último backup',
          value: vps.backup?.mtime ? hoursAgo(vps.now - vps.backup.mtime) : '—',
          note: backupLate ? 'atrasado' : 'feito todo dia',
          level: !vps.backup?.mtime || backupLate ? 'warn' : 'ok',
        },
        containersTile(infra.containers),
      ]
    : null;
  const facts = infra
    ? []
    : [
        ['Versão no ar', p.releaseSha ? `${verFull(p.releaseSha)}${behind ? `, há uma mais nova (${ver(delivery.mainSha)})` : ', a mais recente'}` : '—'],
        ['Tempo de resposta', p.healthOk ? `${p.latencyMs} ms` : 'sem resposta'],
      ];
  if (vps && !infra) {
    facts.push(
      ['Sistema no servidor', containerText(vps.api?.status, vps.api?.health)],
      ['Banco de dados', containerText(vps.db?.status, vps.db?.health)],
      ['Disco usado', `${vps.disk_pct}%`],
      ['Último backup', vps.backup?.mtime ? hoursAgo(vps.now - vps.backup.mtime) : '—'],
    );
  } else if (!vps) {
    facts.push(['Detalhes do servidor', p.vps?.configured ? `sem leitura (${p.vps.error})` : 'indisponíveis (leitura do servidor não configurada)']);
  }

  return {
    state,
    level,
    title,
    issues,
    unread: Boolean(p.vps?.configured && !vps),
    subtitle: 'O site que os clientes usam (tap.quivercloud.com.br), no servidor da Hostinger.',
    facts,
    tiles,
    infra,
    deploys: (vps?.deploys ?? []).slice(-3).reverse().map((dep) => ({ ...dep, version: ver(dep.sha), short: short(dep.sha) })),
    actions: [{ name: 'deploy.dispatch', label: 'Voltar para uma versão anterior…', confirm: 'rollback' }],
    url: p.url,
    now,
  };
}

function containersTile(containers) {
  const troubled = containers.filter((c) => c.level !== 'ok');
  return {
    label: 'Contêineres',
    value: containers.length ? `${containers.length - troubled.length} de ${containers.length}` : '—',
    note: !containers.length ? 'nenhum encontrado' : troubled.length ? troubled.map((c) => `${c.label} ${c.statusText}`).join(', ') : 'todos funcionando',
    level: !containers.length ? 'off' : troubled.some((c) => c.level === 'bad') ? 'bad' : troubled.length ? 'warn' : 'ok',
  };
}

const VERSIONS_SHOWN = 4;

/** O que aconteceu com uma versão, juntando a esteira, as publicações do servidor e a lista de arquivos. */
function versionStatus({ sha, run, deploy, docsOnly }, delivery) {
  if (run && run.status !== 'completed') return run.status === 'waiting' ? ['warn', 'esperando você'] : ['run', 'em andamento'];
  if (sha === delivery.prdSha) return ['ok', 'no ar agora'];
  if (deploy) return deploy.result === 'ok' ? ['off', 'publicada'] : ['bad', deploy.result === 'rolled-back' ? 'falhou e voltou à anterior' : deploy.result];
  if (runFailed(run)) return ['bad', 'falhou'];
  if (run?.conclusion === 'success') return ['off', 'publicada'];
  if (docsOnly) return ['off', 'só documentos'];
  if (run) return ['off', runLabel(run)];
  if (delivery.state === 'main' && sha === delivery.mainSha) return ['run', 'na esteira'];
  return null;
}

/** Lista única de versões, da mais recente para a mais antiga; a que está no ar sempre aparece. */
function versionsView(snapshot, delivery) {
  const commits = snapshot.git?.ok ? (snapshot.git.data.recentMain ?? []) : [];
  const runs = snapshot.github?.ok ? snapshot.github.data.runs : [];
  const vps = snapshot.prd?.ok && snapshot.prd.data.vps?.ok ? snapshot.prd.data.vps.data : null;
  const bySha = new Map();
  const entry = (sha) => {
    if (!bySha.has(sha)) bySha.set(sha, { sha });
    return bySha.get(sha);
  };
  for (const c of commits) Object.assign(entry(c.sha), { title: c.subject, at: c.date, docsOnly: Boolean(c.docsOnly) });
  if (delivery.prdSha) entry(delivery.prdSha);
  // Runs vêm do mais novo para o mais antigo; publicações, do mais antigo para o mais novo. Vale o mais novo.
  for (const r of [...runs].reverse()) {
    const e = entry(r.sha);
    Object.assign(e, { run: r, title: e.title ?? r.title, at: r.createdAt ?? e.at });
  }
  for (const dep of vps?.deploys ?? []) Object.assign(entry(dep.sha), { deploy: dep, at: dep.at });

  const items = [];
  for (const e of bySha.values()) {
    const status = versionStatus(e, delivery);
    if (!status) continue;
    items.push({
      sha: e.sha,
      short: short(e.sha),
      version: ver(e.sha),
      title: e.title ?? '',
      at: e.at ?? null,
      level: status[0],
      label: status[1],
      reason: e.run?.rejected ? rejectionHint(e.run) : '',
      url: e.run?.url ?? null,
    });
  }
  items.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  const shown = items.slice(0, VERSIONS_SHOWN);
  const live = items.find((v) => v.sha === delivery.prdSha);
  if (live && !shown.includes(live)) shown[VERSIONS_SHOWN - 1] = live;
  return shown;
}

/** Aviso em cada aba, para nada ficar escondido atrás dela. */
function tabsView(verdicts, prd) {
  const urgent = verdicts.filter((v) => v.level === 'bad' || v.level === 'warn');
  const servidor =
    prd.level === 'bad' || prd.level === 'warn'
      ? { count: Math.max(1, prd.issues.length), level: prd.level }
      : prd.unread
        ? { count: 1, level: 'warn' }
        : null;
  return {
    agora: urgent.length ? { count: urgent.length, level: urgent.some((v) => v.level === 'bad') ? 'bad' : 'warn' } : null,
    servidor,
  };
}

function ageText(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `há ${plural(hours, 'hora', 'horas')}`;
  return `há ${plural(Math.round(hours / 24), 'dia', 'dias')}`;
}

function hoursAgo(seconds) {
  const h = seconds / 3600;
  return h < 1 ? `há ${Math.max(1, Math.round(seconds / 60))} min` : `há ${h.toFixed(1).replace('.', ',')} h`;
}

function prAdvice(pr, devSha, canSwitch) {
  if (canSwitch && prNeedsDevTest(pr, devSha)) {
    return {
      level: 'warn',
      text: `O PR #${pr.number} passou nos testes: confira no ambiente de testes antes de aceitar`,
      help: 'Testar coloca a pasta do projeto exatamente nesta mudança e reinicia o ambiente de testes deste PC (1 a 3 minutos fora do ar). O site dos clientes não muda. Se não precisar testar, o botão Aceitar continua em Pedidos de mudança.',
      next: {
        name: 'dev.testPr',
        label: `Testar o PR #${pr.number} no ambiente de testes`,
        params: { number: pr.number },
        confirm: 'test-pr',
        primary: true,
        explain: 'Não muda nada para os clientes nem aceita o PR.',
      },
    };
  }
  if (needsUpdate(pr)) {
    return {
      level: 'warn',
      text: `O PR #${pr.number} precisa ser atualizado antes de ser aceito`,
      help: 'Ele foi feito sobre uma versão oficial antiga. Atualizar traz as últimas mudanças para dentro dele e os testes rodam de novo (1 a 3 minutos). Depois aparece o botão para aceitar.',
      next: {
        name: 'pr.update',
        label: `Atualizar o PR #${pr.number}`,
        params: { number: pr.number },
        confirm: 'simple',
        primary: true,
        explain: 'Não muda nada para os clientes.',
      },
    };
  }
  const inDev = Boolean(devSha && pr.headSha === devSha);
  return {
    level: 'warn',
    text: inDev
      ? `O PR #${pr.number} está no ambiente de testes; se estiver tudo certo, aceite`
      : `O PR #${pr.number} passou nos testes e pode ser aceito`,
    help: `${inDev ? 'Confira em http://localhost:5202. ' : ''}Aceitar junta a mudança à versão oficial. Isso ainda não publica nada: depois a esteira testa de novo e pede sua autorização.`,
    next: {
      name: 'pr.merge',
      label: `Aceitar o PR #${pr.number}`,
      params: { number: pr.number },
      confirm: 'merge',
      primary: true,
      explain: 'Antes de confirmar, você vê as mudanças. Nada vai ao ar ainda.',
    },
  };
}

function decide(delivery, cards) {
  const d = delivery;
  const run = d.run;
  const prdDown = cards.prd.state === 'fora' || cards.prd.level === 'bad';
  const verdicts = [];
  let next = null;
  const say = (level, text, help) => verdicts.push({ level, text, help });

  if (prdDown) {
    say(
      'bad',
      cards.prd.state === 'fora' ? 'O site dos clientes está fora do ar' : 'O site dos clientes está com problema',
      'Abra o site para confirmar. Se continuar assim, chame quem cuida do servidor. Se começou logo depois de uma publicação, volte para a versão anterior.',
    );
    next = { label: 'Abrir o site', href: cards.prd.url };
  }
  switch (d.state) {
    case 'falhou': {
      const failedRun = d.branchPr && d.current ? null : run;
      if (failedRun) {
        say(
          'bad',
          `A publicação da versão ${ver(d.mainSha)} falhou`,
          'Quando algo dá errado, a esteira volta sozinha para a versão anterior, então os clientes não devem ter sido afetados. Abra o detalhe para ver o erro e chame quem desenvolve.',
        );
        next ??= { label: 'Ver o que deu errado', href: failedRun.url };
      } else {
        say(
          'bad',
          `Os testes automáticos do PR #${d.branchPr?.number} falharam`,
          'A mudança tem algum erro e não pode ser aceita. Peça para quem fez a mudança corrigir; o painel avisa quando os testes passarem.',
        );
        next ??= { label: 'Ver o PR no GitHub', href: d.branchPr?.url };
      }
      break;
    }
    case 'aguardando':
      say(
        'warn',
        `A ${ver(d.mainSha)} está pronta e esperando sua autorização`,
        'Ela já passou nos testes. Se não quiser publicar agora, os clientes continuam na versão atual.',
      );
      next ??= cards.pipeline.actions.find((a) => a.name === 'deploy.approve') ?? null;
      break;
    case 'publicando':
      say('run', `Publicando a ${ver(d.mainSha)} para os clientes`, 'Leva de 1 a 3 minutos. Não precisa fazer nada: o painel atualiza sozinho.');
      next ??= run ? { label: 'Acompanhar no GitHub', href: run.url } : null;
      break;
    case 'main':
      say('run', `A esteira está testando a ${ver(d.mainSha)}`, 'Leva cerca de 2 minutos. Quando terminar, ela para e pede sua autorização aqui no painel.');
      next ??= run ? { label: 'Acompanhar no GitHub', href: run.url } : null;
      break;
    case 'atrasada':
      say(
        'warn',
        'Há uma versão mais nova que ainda não foi publicada',
        `Os clientes estão na versão ${ver(d.prdSha)} e a mais nova é ${ver(d.mainSha)}. Isso acontece quando uma publicação foi recusada ou cancelada. Para publicar, clique no botão: a esteira testa de novo e pede sua autorização.`,
      );
      next ??= {
        name: 'deploy.dispatch',
        label: 'Publicar a versão mais recente',
        params: { sha: d.mainSha },
        confirm: 'deploy',
        primary: true,
        explain: 'A esteira testa de novo e, no fim, pede sua autorização.',
      };
      break;
    case 'pr':
    case 'teste': {
      const pr = d.branchPr;
      if (isMergeReady(pr) || needsUpdate(pr)) {
        const advice = prAdvice(pr, cards.dev.sha, cards.dev.canSwitch);
        say(advice.level, advice.text, advice.help);
        next ??= advice.next;
      } else if (prWarmingUp(pr)) {
        say('run', `O GitHub está preparando os testes do PR #${pr.number}`, 'Acontece logo depois de um PR ser criado ou atualizado. Em alguns segundos os testes começam; o painel acompanha sozinho.');
      } else if (pr.ci === 'pending') {
        say('run', `Os testes do PR #${pr.number} estão rodando`, 'Leva de 1 a 3 minutos. O painel atualiza sozinho e mostra o botão para aceitar quando os testes passarem.');
      } else {
        say(
          'ok',
          `O PR #${pr.number} ainda não pode ser aceito`,
          'Ele está como rascunho, tem conflito com a versão oficial ou ainda não tem testes. Quem desenvolve precisa ajustar.',
        );
      }
      break;
    }
    case 'desconhecido':
      say('off', 'Não consegui ler o estado do código ou do site', 'Clique em Recarregar no topo. Se continuar, verifique a internet e se o GitHub está conectado neste PC.');
      break;
    default:
      break;
  }

  // PR pronto que não é o deste PC (ex.: só documentação): também é a vez do usuário.
  const otherPr = (cards.git.prs ?? []).find((p) => p.action && p.number !== d.branchPr?.number);
  if (!next && otherPr && (d.state === 'em_dia' || d.state === 'local')) {
    const advice = prAdvice(otherPr, cards.dev.sha, cards.dev.canSwitch);
    say(advice.level, advice.text, advice.help);
    next = advice.next;
  }

  if (cards.dev.state === 'parado') {
    say('off', 'O ambiente de testes deste PC está desligado', 'Ele só é necessário para testar mudanças antes de publicar. Ligue se for testar algo; o site dos clientes não depende dele.');
    next ??= { name: 'dev.start', label: 'Ligar ambiente de testes', primary: true, explain: 'Fica pronto em cerca de 30 segundos.' };
  } else if (cards.dev.level === 'bad') {
    say('bad', `Ambiente de testes: ${cards.dev.title.toLowerCase()}`, 'Não afeta os clientes. Tente Reiniciar no cartão Ambiente de testes; se o Docker estiver desligado, abra o Docker Desktop.');
  } else if (cards.dev.testingPr) {
    next ??= {
      label: `O ambiente de testes está com o PR #${cards.dev.testingPr}, que ainda não foi aceito. Para voltar ao que está no site, use "Igualar ao site" no cartão Ambiente de testes.`,
      info: true,
    };
  } else if (cards.dev.behindMain) {
    const button = d.current ? 'Igualar ao site' : 'Trazer a versão oficial';
    next ??= {
      label: cards.dev.workBranch
        ? `O ambiente de testes está com a pasta de trabalho ${cards.dev.workBranch}, diferente da oficial. É normal enquanto alguém desenvolve.`
        : `O ambiente de testes está na ${ver(cards.dev.sha)} e a versão oficial é a ${ver(d.mainSha)}. Para testar com a oficial, use "${button}" no cartão Ambiente de testes.`,
      info: true,
    };
  }

  if (!verdicts.length) {
    say(
      'ok',
      'Os clientes estão com a versão mais recente do sistema',
      [
        d.docsPending ? `A ${ver(d.mainSha)} só mudou documentos, então não precisa publicar.` : null,
        d.state === 'local' ? `Há trabalho em andamento neste PC (${d.steps[0].detail}). Quando virar um PR, ele aparece aqui.` : null,
      ]
        .filter(Boolean)
        .join(' ') || 'Nada para fazer agora.',
    );
    if (d.docsPending) {
      next ??= {
        name: 'deploy.dispatch',
        label: 'Publicar mesmo assim',
        params: { sha: d.mainSha },
        confirm: 'deploy',
        explain: 'Nada muda para os clientes.',
      };
    }
  }

  const second =
    next?.name === 'deploy.approve'
      ? (cards.pipeline.actions.find((a) => a.name === 'deploy.reject') ?? null)
      : prdDown
        ? (cards.prd.actions[0] ?? null)
        : null;

  const order = ['bad', 'warn', 'run', 'off', 'ok'];
  const level = order.find((l) => verdicts.some((v) => v.level === l)) ?? 'ok';
  const main = verdicts.find((v) => v.level === level);
  return {
    verdict: { level, text: main.text, help: main.help, extra: verdicts.filter((v) => v !== main).map((v) => v.text) },
    next,
    second,
    tabs: tabsView(verdicts, cards.prd),
  };
}

export function deriveState(snapshot, now = Date.now()) {
  versionNumbers = snapshot.versions ?? {};
  baseVersions = snapshot.bases ?? {};
  const delivery = deriveDelivery(snapshot, now);
  const cards = {
    git: gitCard(snapshot, delivery),
    dev: devCard(snapshot, delivery),
    pipeline: pipelineCard(snapshot),
    prd: prdCard(snapshot, delivery, now),
  };
  const { verdict, next, second, tabs } = decide(delivery, cards);
  const recentMain = snapshot.git?.ok ? snapshot.git.data.recentMain : [];
  return {
    at: snapshot.at,
    moving: Boolean(snapshot.moving),
    verdict,
    next,
    second,
    tabs,
    versions: versionsView(snapshot, delivery),
    flow: snapshot.github?.ok
      ? flowView(snapshot.github.data.runs, now, new Map(recentMain.map((c) => [c.sha, c.subject])))
      : null,
    delivery: {
      state: delivery.state,
      mainSha: delivery.mainSha,
      prdSha: delivery.prdSha,
      mainVersion: ver(delivery.mainSha),
      prdVersion: ver(delivery.prdSha),
      steps: delivery.steps,
      runUrl: delivery.run?.url ?? null,
    },
    cards,
    recentMain: recentMain.map((c) => ({ ...c, short: short(c.sha), version: ver(c.sha), isPrd: c.sha === delivery.prdSha })),
  };
}
