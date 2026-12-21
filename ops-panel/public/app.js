const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR') : '');
const when = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
/** "feat(deploy): migrations na esteira (#127)" → "migrations na esteira" */
const plain = (subject) =>
  String(subject ?? '')
    .replace(/^\w+(\([^)]*\))?!?:\s*/, '')
    .replace(/\s*\(#\d+\)$/, '');

const SIMPLE_CONFIRM = {
  'dev.stop': {
    title: 'Desligar o ambiente de testes?',
    body: 'O ambiente de testes deste PC será desligado. O site dos clientes não é afetado.',
  },
  'dev.restart': {
    title: 'Reiniciar o ambiente de testes?',
    body: 'O ambiente de testes deste PC será desligado e ligado de novo (cerca de 30 segundos). O site dos clientes não é afetado.',
  },
  'dev.sync': {
    title: 'Trazer a versão oficial para o ambiente de testes?',
    body: 'A pasta do projeto volta para a versão oficial mais recente (main), as mudanças no banco de testes são aplicadas e o ambiente de testes reinicia (1 a 3 minutos). O site dos clientes não é afetado.',
  },
  'pr.update': {
    title: 'Atualizar o PR?',
    body: 'O PR recebe as últimas mudanças da versão oficial e os testes automáticos rodam de novo (1 a 3 minutos). Quando passarem, aparece o botão para aceitar. Nada muda para os clientes.',
  },
  'deploy.reject': {
    title: 'Não publicar agora?',
    body: 'A nova versão não será publicada. O site dos clientes continua exatamente como está. Se mudar de ideia, o painel mostra o botão "Publicar a versão mais recente".',
  },
  'agent.enable': {
    title: 'Ligar o agente local?',
    body: 'Ele volta a rodar a cada 15 minutos: busca os alertas do servidor e escreve os casos neste PC. O site dos clientes não muda.',
  },
  'agent.installTask': {
    title: 'Instalar a tarefa do agente local?',
    body: 'Cria no Windows deste PC a tarefa QuiverTap-SupportAnalyst-Agent-Pilot, que roda a cada 15 minutos e ao entrar no Windows. O Windows pode pedir sua permissão.',
  },
  'agent.runOnce': {
    title: 'Rodar o agente agora?',
    body: 'Busca os alertas do servidor e escreve os casos neste PC. Pode levar alguns minutos se a IA deste PC estiver ligada. O site dos clientes não muda.',
  },
};

const AGENT_DISABLE_WORD = 'DESLIGAR';

const COPY_WORD = 'COPIAR';
const CI_TEXT = { success: 'testes ok', failure: 'testes falharam', pending: 'testando…', none: 'sem testes' };

let state = null;
let uiBuild = null;
let loading = false;
let auditPage = 1;
/** Última leitura de /api/access; fica fora do estado geral porque vai ao servidor por outra chave. */
let access = null;
/** Caso do agente aberto: o refresh automático não pode apagar a leitura. */
let openAgentCaseId = null;
const registry = new Map();
const actionIds = new Map();

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-ops-panel': '1' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function control(action, className = action?.primary ? 'primary' : '') {
  if (!action || action.info) return '';
  if (action.href) {
    return `<a class="btn ${className}" href="${esc(action.href)}" target="_blank" rel="noopener">${esc(action.label)}</a>`;
  }
  return actionButton(action, action.label, className);
}

/** Mesma ação, mesmo id: o botão continua valendo quando só outra parte da tela é redesenhada. */
function actionButton(action, label, className = '', blocked = '') {
  if (blocked) return `<button type="button" class="${className}" disabled title="${esc(blocked)}">${esc(label)}</button>`;
  const key = JSON.stringify(action);
  if (!actionIds.has(key)) {
    actionIds.set(key, `a${actionIds.size + 1}`);
    registry.set(actionIds.get(key), action);
  }
  return `<button type="button" class="${className}" data-action="${actionIds.get(key)}">${esc(label)}</button>`;
}

/** Só mexe na tela quando o conteúdo mudou: não perde foco, seleção nem o que foi marcado e não salvo. */
const written = new Map();
function put(id, html) {
  if (written.get(id) === html) return;
  written.set(id, html);
  $(id).innerHTML = html;
}

/** Bloco que abre e fecha; a escolha da pessoa vale mesmo depois de a tela se atualizar. */
const opened = new Map();
const isOpen = (id, byDefault) => (opened.get(id) ?? byDefault ? ' open' : '');
const more = (id, summary, body, byDefault = false) =>
  `<details class="more" data-keep="${esc(id)}"${isOpen(id, byDefault)}><summary>${esc(summary)}</summary>${body}</details>`;

/** "hoje, 11:42", "ontem, 08:10", "30/11, 20:11" */
function friendly(iso) {
  const date = new Date(iso ?? '');
  if (Number.isNaN(date.getTime())) return '';
  return `${dayName(date).toLowerCase()}, ${clock(date)}`;
}
const clock = (date) => date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function dayName(date) {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Hoje';
  if (date.toDateString() === yesterday.toDateString()) return 'Ontem';
  return date.toLocaleDateString('pt-BR', date.getFullYear() === today.getFullYear() ? { day: '2-digit', month: '2-digit' } : {});
}

/** "V855 (89e7d42)" → V855 com o código técnico pequeno ao lado. */
const withHash = (text) => esc(text).replace(/ \(([0-9a-f]{7})\)/g, ' <small class="hash">$1</small>');
const versionTag = (version, short) =>
  version && version !== short
    ? `<strong class="ver">${esc(version)}</strong> <small class="hash">${esc(short)}</small>`
    : `<code>${esc(short)}</code>`;
const versionName = (version, short) => (version && version !== short ? esc(version) : `<code>${esc(short)}</code>`);

const chip = (level, text, title = '') =>
  `<span class="chip" data-level="${esc(level)}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;
const head = (id, title, side = '', small = '') =>
  `<header><h2${id ? ` id="${id}"` : ''}>${esc(title)}${small ? ` <small>${esc(small)}</small>` : ''}</h2>${side}</header>`;
const facts = (list) =>
  list?.length ? `<dl class="facts">${list.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${withHash(v)}</dd>`).join('')}</dl>` : '';
const actionsRow = (html) => (html.trim() ? `<div class="actions">${html}</div>` : '');

/** Parte sem leitura: mostra o motivo em vez de sumir. */
const unread = (id, title, card) =>
  `${head(id, title, chip(card.level, card.state === 'indisponivel' ? 'sem informação' : 'sem leitura'))}<p class="hint">${esc(card.subtitle)}</p>${facts(card.facts)}`;

/* ---------- aba Agora ---------- */

const PILL = { ok: 'Tudo certo', run: 'Trabalhando', warn: 'Precisa de você', bad: 'Problema', off: 'Aviso' };

function renderVerdict({ verdict, next, second }) {
  $('verdict').dataset.level = verdict.level;
  $('verdict-pill').dataset.level = verdict.level;
  put('verdict-pill', esc(PILL[verdict.level] ?? ''));
  put('verdict-text', esc(verdict.text));
  put('verdict-help', esc(verdict.help));
  put('verdict-extra', verdict.extra.map((t) => `<li>Também: ${esc(t)}</li>`).join(''));
  $('next').hidden = !next;
  put(
    'next',
    next
      ? `${control(next, next.primary || next.href ? 'primary' : '')}
         ${second ? control(second, second.name === 'deploy.reject' ? 'cancel' : '') : ''}
         ${next.info || next.explain ? `<p>${esc(next.info ? next.label : next.explain)}</p>` : ''}`
      : '',
  );
}

const FLOW_ICON = { done: '✓', waiting: '!', failed: '✕', rejected: '–', cancelled: '–', skipped: '–' };

function jobBox(job) {
  const pct = job.progress ? Math.round((100 * job.progress.done) / job.progress.total) : 0;
  return `<li><a class="job" data-status="${esc(job.status)}" href="${esc(job.url)}" target="_blank" rel="noopener" title="${esc(job.reason ? `${job.reason} (clique para abrir no GitHub)` : 'Abrir esta etapa no GitHub')}">
    <strong>${esc(job.label)}</strong>
    <small>${esc(job.desc)}</small>
    <span class="chip" data-level="${esc(job.level)}">${FLOW_ICON[job.status] ? `<span aria-hidden="true">${FLOW_ICON[job.status]}</span> ` : ''}${esc(job.statusText)}${job.time ? ` · ${esc(job.time)}` : ''}</span>
    ${job.progress ? `<span class="track" role="progressbar" aria-label="Andamento" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></span>` : ''}
  </a></li>`;
}

/** Etapas da esteira: abertas enquanto ela anda ou espera; uma linha só quando está parada. */
function renderFlow({ flow, cards, next, second }) {
  const pipeline = cards.pipeline;
  // Os botões da esteira ficam no topo; quando o topo mostra algo mais grave, eles aparecem aqui.
  const shown = next?.name === 'deploy.approve' && second;
  const buttons = shown ? '' : actionsRow((pipeline.actions ?? []).map((a) => control(a, a.name === 'deploy.reject' ? 'cancel' : 'primary')).join(''));
  if (!flow) {
    put('flow', pipeline.state === 'indisponivel' ? `<div class="passage"><p class="hint">Esteira sem informação. ${esc(pipeline.subtitle)}</p>${facts(pipeline.facts)}</div>` : '');
    return;
  }
  const published = flow.columns.flat().some((job) => job.label === 'Publicar no site' && job.status === 'done');
  const took = flow.total && !flow.live ? `, levou ${flow.total}${published ? ' contando a espera pela sua autorização' : ''}` : flow.total ? `, rodando há ${flow.total}` : '';
  const id = `flow-${flow.url}`;
  put(
    'flow',
    `<details class="passage" data-keep="${esc(id)}"${isOpen(id, flow.live || flow.level === 'bad')}>
      <summary>${chip(flow.level, flow.label, flow.reason)}
        <span>${flow.live ? 'Esteira da' : 'Última passagem pela esteira:'} ${versionTag(flow.version, flow.sha)}, ${esc(plain(flow.title))}</span>
        <span class="toggle"></span></summary>
      <ol class="jobs">${flow.columns.flat().map(jobBox).join('')}</ol>
      <p class="hint">Começou ${esc(friendly(flow.startedAt))}, ${esc(flow.trigger)}${esc(took)}. <a href="${esc(flow.url)}" target="_blank" rel="noopener">Ver no GitHub</a></p>
    </details>${buttons}`,
  );
}

const STEP_ICON = { done: '✓', error: '!' };
function renderLine(steps) {
  put(
    'line',
    steps
      .map(
        (s, i) => `<li data-status="${esc(s.status)}" title="${esc(s.hint)}"${['active', 'warn', 'error'].includes(s.status) ? ' aria-current="step"' : ''}>
          <span class="station" aria-hidden="true">${STEP_ICON[s.status] ?? i + 1}</span>
          <strong>${esc(s.label)}</strong>
          <small>${esc(s.detail)}</small>
        </li>`,
      )
      .join(''),
  );
}

const CI_LEVEL = { success: 'ok', failure: 'bad', pending: 'run' };

function prRow(pr) {
  const chips = [
    chip(CI_LEVEL[pr.ci] ?? 'off', pr.ciLabel),
    pr.isDraft ? chip('off', 'rascunho') : '',
    pr.behind ? chip('warn', 'desatualizado', 'Feito sobre uma versão oficial antiga') : '',
    pr.mergeable === 'CONFLICTING' ? chip('bad', 'com conflito') : '',
    pr.inDev ? chip('ok', 'no ambiente de testes', 'É o que roda agora em http://localhost:5202') : '',
  ];
  return `<li>
    <strong>#${pr.number}</strong>
    <div><a class="cut" href="${esc(pr.url)}" target="_blank" rel="noopener" title="Abrir no GitHub: ${esc(plain(pr.title))}">${esc(plain(pr.title))}</a>
      <span class="chips">${chips.join(' ')}</span></div>
    <span class="row-actions">${control(pr.testAction, 'small')}${control(pr.action, 'small soft')}</span>
  </li>`;
}

function renderPrs(card, github) {
  if (card.state === 'indisponivel') {
    put('card-prs', unread('h-prs', 'Pedidos de mudança (PRs)', card));
    return;
  }
  put(
    'card-prs',
    `${head('h-prs', 'Pedidos de mudança (PRs)')}
     ${card.prs.length ? `<ul class="rows">${card.prs.map(prRow).join('')}</ul>` : `<p class="hint">${github ? 'Nenhum PR aberto.' : 'Sem leitura do GitHub agora: pode haver PR aberto.'}</p>`}
     ${more('repo', 'Pasta do projeto neste PC', facts([['Situação', card.title], ...card.facts]))}`,
  );
}

function renderVersions({ versions = [], cards }) {
  const rows = versions
    .map((v) => {
      const title = esc(plain(v.title));
      return `<li>
        <strong title="${esc(v.short)}">${versionName(v.version, v.short)}</strong>
        <div>${v.url ? `<a class="cut" href="${esc(v.url)}" target="_blank" rel="noopener" title="Abrir no GitHub: ${title}">${title || 'Ver no GitHub'}</a>` : `<span class="cut" title="${title}">${title}</span>`}
          <small>${esc(friendly(v.at))}</small></div>
        ${chip(v.level, v.label, v.reason)}
      </li>`;
    })
    .join('');
  put(
    'card-versions',
    `${head('h-versions', 'Versões')}
     ${rows ? `<ul class="rows">${rows}</ul>` : '<p class="hint">Sem informação das versões agora.</p>'}
     ${(cards.prd.actions ?? []).map((a) => control(a, 'foot')).join('')}`,
  );
}

const pctText = (n) => (n == null ? '—' : `${n < 1 && n > 0 ? n.toLocaleString('pt-BR') : Math.round(n)}%`);
const track = (pct, level = 'ok') =>
  `<span class="track" data-level="${esc(level)}"><i style="width:${Math.min(100, Math.max(pct ? 1.5 : 0, pct ?? 0))}%"></i></span>`;

function renderSite(card) {
  if (card.state === 'indisponivel') {
    put('card-site', unread('h-site', 'Site dos clientes', card));
    return;
  }
  const tiles = (card.tiles ?? [])
    .map(
      (t) => `<div data-level="${esc(t.level)}"><dt>${esc(t.label)}</dt><dd>${esc(t.value)}</dd><small>${esc(t.since ? `desde ${friendly(t.since)}` : t.note)}</small></div>`,
    )
    .join('');
  const bars = (card.infra?.gauges ?? [])
    .map((g) => `<div><span>${esc(g.label)}</span>${track(g.pct, g.level)}<strong>${pctText(g.pct)}</strong></div>`)
    .join('');
  put(
    'card-site',
    `${head('h-site', 'Site dos clientes', chip(card.level, card.title))}
     ${tiles ? `<dl class="tiles">${tiles}</dl>` : ''}
     ${facts(card.facts)}
     ${bars ? `<div class="bars">${bars}</div>` : ''}
     <button type="button" class="foot" data-go="servidor">Ver o servidor</button>`,
  );
}

function compareLists(lists) {
  if (!lists) return '';
  const block = (title, items) =>
    items.length
      ? `<h3>${esc(title)}</h3><ul class="plain">${items
          .map((c) => `<li>${versionTag(c.version, c.sha.slice(0, 7))} ${esc(plain(c.subject))}</li>`)
          .join('')}</ul>`
      : '';
  return more(
    'compare',
    'Diferenças para o site',
    block('Só no site (o ambiente de testes ainda não tem)', lists.prdOnly) + block('Só no ambiente de testes (ainda não está no site)', lists.devOnly),
  );
}

function renderDev(card) {
  if (card.state === 'indisponivel') {
    put('card-dev', unread('h-dev', 'Ambiente de testes', card));
    return;
  }
  const pieces = card.pieces ?? [];
  const on = pieces.filter((p) => p.ok).length;
  put(
    'card-dev',
    `${head('h-dev', 'Ambiente de testes', chip(card.level, card.title))}
     ${facts(card.facts)}
     ${actionsRow(card.actions.map((a) => control(a, a.primary ? 'small primary' : 'small')).join(''))}
     ${compareLists(card.compare)}
     ${pieces.length ? more('pieces', `Peças ligadas (${on} de ${pieces.length})`, facts(pieces.map((p) => [p.label, p.ok ? 'funcionando' : 'desligado'])), card.level === 'bad') : ''}`,
  );
}

/* ---------- aba Servidor ---------- */

/** Mini-gráfico da última hora; a escala acompanha o pico para variações pequenas aparecerem. */
function spark(values) {
  if (values.length < 2) return '<p class="hint spark">gráfico após alguns minutos</p>';
  const top = Math.max(5, ...values) * 1.15;
  const step = 100 / (values.length - 1);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(30 - (v / top) * 28).toFixed(1)}`).join(' ');
  const title = `Última hora: mínimo ${pctText(Math.min(...values))}, máximo ${pctText(Math.max(...values))}`;
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>
    <polygon points="0,30 ${points} 100,30"/><polyline points="${points}"/></svg>`;
}

const gauge = (g) => `<div data-level="${esc(g.level)}">
    <h3>${esc(g.label)}${g.id === 'disk' ? '' : ' na última hora'}</h3>
    <strong>${pctText(g.pct)}</strong>
    ${g.id === 'disk' ? `<div class="spark">${track(g.pct, g.level)}</div>` : spark(g.series)}
    <small>${esc(g.detail)}</small>
  </div>`;

const containerRow = (c) => `<tr>
    <td><strong>${esc(c.label)}</strong><small>${esc(c.role)}</small></td>
    <td>${chip(c.level, c.statusText)}${c.restarts ? `<small>reiniciou ${c.restarts}×</small>` : ''}</td>
    <td class="num">${pctText(c.cpuPct)}</td>
    <td class="num">${esc(c.memText)}</td>
    <td class="num">${esc(c.upText.replace(/^no ar há /, ''))}</td>
  </tr>`;

const containerTech = (c) => `<tr>
    <td>${esc(c.label)}</td>
    <td><code>${esc(c.name)}</code></td>
    <td><code>${esc(c.image)}</code></td>
    <td class="num">${c.net ? `↓ ${esc(c.net.rx)} ↑ ${esc(c.net.tx)}` : '—'}</td>
    <td class="num">${c.restarts}</td>
  </tr>`;

const table = (heads, rows) => `<div class="scroll"><table>
    <thead><tr>${heads.map(([text, num]) => `<th${num ? ' class="num"' : ''}>${esc(text)}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;

function backupRow(b, manage) {
  const buttons = manage
    ? `<td><span class="row-actions">${actionButton({ name: 'backup.download', confirm: 'backup-download', backup: b }, 'Baixar', 'small', b.canDownload ? '' : 'nome fora do padrão')}${actionButton({ name: 'backup.delete', confirm: 'backup-delete', backup: b }, 'Apagar', 'small danger', b.canDelete ? '' : b.deleteBlock)}</span></td>`
    : '';
  return `<tr>
    <td><strong>${esc(friendly(b.at))}</strong><small><code>${esc(b.name)}</code></small></td>
    <td>${esc(b.kindText)}${b.newest ? ` ${chip('', 'mais recente')}` : ''}</td>
    <td class="num">${esc(b.sizeText)}</td>
    <td>${b.checked ? chip('ok', 'íntegro', `sha256 ${b.sha256}`) : chip('warn', 'sem conferência', 'Sem o arquivo .sha256: o backup pode estar incompleto')}</td>
    ${buttons}
  </tr>`;
}

function renderBackups(backups) {
  if (!backups) {
    put('srv-backups', `${head('', 'Backups do banco', chip('warn', 'sem leitura'))}<p class="hint">O servidor não está enviando esta lista. Quem desenvolve precisa conferir o relatório instalado nele.</p>`);
    return;
  }
  const heads = [['Feito em'], ['Motivo'], ['Tamanho', true], ['Conferência'], ...(backups.manage ? [['']] : [])];
  const rows = backups.items.length
    ? backups.items.map((b) => backupRow(b, backups.manage)).join('')
    : `<tr><td colspan="${heads.length}" class="hint">Nenhum backup na pasta do servidor.</td></tr>`;
  put(
    'srv-backups',
    `${head('', 'Backups do banco', '', backups.summary)}
     <p class="hint">Feitos todo dia e antes de cada publicação; o servidor apaga sozinho os mais antigos e manda uma cópia para o OneDrive.${backups.manage ? '' : ' Para baixar ou apagar por aqui, quem desenvolve precisa configurar a chave de backups neste PC.'}</p>
     ${table(heads, rows)}`,
  );
}

function scheduleRow(s, manage) {
  let buttons = '';
  if (manage) {
    const list = [];
    if (s.canDisable) list.push(actionButton({ name: 'schedule.disable', confirm: 'schedule-disable', schedule: s }, 'Desligar', 'small'));
    else if (s.canEnable) list.push(actionButton({ name: 'schedule.enable', confirm: 'schedule-enable', schedule: s }, 'Ligar', 'small'));
    if (s.canSetTime) list.push(actionButton({ name: 'schedule.setTime', confirm: 'schedule-set-time', schedule: s }, 'Horário', 'small'));
    buttons = `<td><span class="row-actions">${list.join('') || '—'}</span></td>`;
  }
  return `<tr>
    <td><strong>${esc(s.label)}</strong><small>${esc(s.description)}</small><small><code>${esc(s.id)}</code></small></td>
    <td>${!s.present ? chip('warn', 'ausente') : s.enabled ? chip('ok', 'ligado') : chip('warn', 'desligado')}</td>
    <td>${esc(s.timeText)}</td>
    ${buttons}
  </tr>`;
}

function renderSchedules(schedules) {
  if (!schedules) {
    put('srv-schedules', `${head('', 'Agendamentos do servidor', chip('warn', 'sem leitura'))}<p class="hint">O servidor não está enviando esta lista. Quem desenvolve precisa conferir o relatório instalado nele.</p>`);
    return;
  }
  put(
    'srv-schedules',
    `${head('', 'Agendamentos do servidor', '', schedules.summary)}
     <p class="hint">Tarefas automáticas, no horário de Brasília. Ao desligar, o horário fica guardado para ligar de novo.${schedules.manage ? '' : ' Para ligar, desligar ou mudar o horário por aqui, quem desenvolve precisa configurar a chave de agendamentos neste PC.'}</p>
     ${table([['Agendamento'], ['Estado'], ['Quando'], ...(schedules.manage ? [['']] : [])], schedules.items.map((s) => scheduleRow(s, schedules.manage)).join(''))}`,
  );
}

function renderServer(card) {
  const { infra } = card;
  if (!infra) {
    put('srv-usage', card.state === 'indisponivel' ? unread('', 'Servidor', card) : `${head('', 'Servidor', chip('warn', 'sem leitura'))}${facts(card.facts)}`);
    for (const id of ['srv-containers', 'srv-backups', 'srv-schedules']) put(id, '');
    return;
  }
  put('srv-usage', `${head('', 'Uso do servidor', '', `Hostinger · ${infra.spec} · ligado há ${infra.uptime}`)}<div class="gauges">${infra.gauges.map(gauge).join('')}</div>`);
  const troubled = infra.containers.filter((c) => c.level !== 'ok');
  const level = !infra.containers.length ? 'off' : troubled.some((c) => c.level === 'bad') ? 'bad' : troubled.length ? 'warn' : 'ok';
  put(
    'srv-containers',
    `${head('', 'Contêineres', chip(level, infra.summary))}
     ${
       infra.containers.length
         ? `${table([['Peça'], ['Situação'], ['CPU', true], ['Memória', true], ['No ar há', true]], infra.containers.map(containerRow).join(''))}
            ${more('tech', 'Nomes técnicos, imagens, rede e reinícios', table([['Peça'], ['Contêiner'], ['Imagem'], ['Rede', true], ['Reinícios', true]], infra.containers.map(containerTech).join('')))}`
         : ''
     }`,
  );
  renderBackups(infra.backups);
  renderSchedules(infra.schedules);
}

/** Atualiza só servidor e contêineres; o resto da tela segue no ritmo do painel. */
const INFRA_REFRESH_MS = 30_000;
let infraLoading = false;
async function refreshInfra() {
  if (infraLoading || document.hidden || !state?.cards.prd.infra) return;
  infraLoading = true;
  try {
    const { infra } = await api('/api/infra');
    if (infra && state.cards.prd.infra) {
      state.cards.prd.infra = infra;
      renderServer(state.cards.prd);
      renderSite(state.cards.prd);
    }
  } catch {
    // silencioso: a atualização geral do painel mostra se o servidor parou de responder
  } finally {
    infraLoading = false;
  }
}
setInterval(refreshInfra, INFRA_REFRESH_MS);

/* ---------- abas e tema ---------- */

const TABS = ['agora', 'servidor', 'acessos', 'agente', 'historico'];
const currentTab = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : TABS[0]);

function showTab() {
  const current = currentTab();
  for (const id of TABS) {
    const tab = $(`tab-${id}`);
    tab.setAttribute('aria-selected', String(id === current));
    tab.tabIndex = id === current ? 0 : -1;
    $(`t-${id}`).hidden = id !== current;
  }
  $(`tab-${current}`).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  renderTabBadges();
}
function goTo(tab) {
  if (tab !== currentTab()) location.hash = tab;
  scrollTo(0, 0);
}
window.addEventListener('hashchange', showTab);
$('tabs').addEventListener('keydown', (event) => {
  const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!move) return;
  event.preventDefault();
  const next = TABS[(TABS.indexOf(currentTab()) + move + TABS.length) % TABS.length];
  goTo(next);
  $(`tab-${next}`).focus();
});

const TAB_LABEL = Object.fromEntries(TABS.map((id) => [id, $(`tab-${id}`).textContent]));

/** O que precisa de atenção aparece no nome da aba, para nada ficar escondido atrás dela. */
function renderTabBadges() {
  const pending = access?.items?.filter((i) => i.status.startsWith('no-')).length ?? 0;
  const badges = {
    ...state?.tabs,
    acessos: access?.configured !== false && access?.ok === false ? { count: 1, level: 'bad' } : pending ? { count: pending, level: 'warn' } : null,
    agente: state?.agent?.level === 'warn' || state?.agent?.level === 'bad' ? { count: 1, level: state.agent.level } : null,
  };
  // Na própria aba Agora o aviso já está em destaque.
  if (currentTab() === 'agora') badges.agora = null;
  for (const id of TABS) {
    const b = badges[id];
    put(`tab-${id}`, `${esc(TAB_LABEL[id])}${b ? ` <span class="count" data-level="${esc(b.level)}">${b.count}<span class="sr"> para olhar</span></span>` : ''}`);
  }
}

const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>';
const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></svg>';
const isDark = () => document.documentElement.dataset.theme === 'dark';
function renderTheme() {
  $('theme').innerHTML = isDark() ? `${SUN}Claro` : `${MOON}Escuro`;
  $('theme').title = isDark() ? 'Usar o tema claro' : 'Usar o tema escuro';
}
$('theme').addEventListener('click', () => {
  const dark = !isDark();
  document.documentElement.dataset.theme = dark ? 'dark' : '';
  try {
    localStorage.setItem('ops-theme', dark ? 'dark' : 'light');
  } catch {
    // sem armazenamento, o tema vale só até fechar a página
  }
  renderTheme();
});
renderTheme();

function render(data) {
  const previous = state;
  state = data;
  $('updated').textContent = `${data.moving ? 'ao vivo · ' : ''}atualizado às ${time(data.at)}`;
  $('live').dataset.mode = data.moving ? 'fast' : 'idle';
  document.title = data.verdict.level === 'warn' || data.verdict.level === 'bad' ? '(!) Tap Quiver Ops' : 'Tap Quiver Ops';
  if (previous && previous.verdict.text !== data.verdict.text) {
    const box = $('verdict');
    box.classList.remove('changed');
    void box.offsetWidth;
    box.classList.add('changed');
  }

  renderVerdict(data);
  renderLine(data.delivery.steps);
  renderFlow(data);
  renderPrs(data.cards.git, data.cards.pipeline.state !== 'indisponivel');
  renderVersions(data);
  renderSite(data.cards.prd);
  renderDev(data.cards.dev);
  renderServer(data.cards.prd);
  renderAccess();
  renderAgent(data.agent);
  renderTabBadges();

  if (data.audit) renderAudit(data.audit);
}

/* ---------- acessos ao Kibana ---------- */

const ACCESS_STATUS = {
  active: { level: 'ok', text: 'ativo', title: 'Liberado na Cloudflare e com usuário no Kibana' },
  'no-kibana': { level: 'warn', text: 'falta no Kibana', title: 'Passa na Cloudflare, mas não tem usuário próprio ativo no Kibana' },
  'no-cloudflare': { level: 'warn', text: 'falta na Cloudflare', title: 'Tem usuário ativo no Kibana, mas o e-mail não está liberado na Cloudflare' },
  removed: { level: '', text: 'removido', title: 'Sem acesso nos dois lados; o usuário ficou desativado no Kibana' },
};

function accessRow(row) {
  const status = ACCESS_STATUS[row.status];
  const buttons = [];
  const add = (name, confirm, label, className = 'small') => buttons.push(actionButton({ name, confirm, row }, label, className));
  if (row.status === 'active') {
    add('access.role', 'access-role', 'Mudar papel');
    if (row.role) add('access.resetPassword', 'access-reset', 'Trocar senha');
  } else {
    add('access.grant', 'access-grant', row.status === 'removed' ? 'Liberar de novo' : 'Completar');
  }
  if (row.status !== 'removed') add('access.revoke', 'access-revoke', 'Remover', 'small danger');
  return `<tr>
    <td><strong>${esc(row.email)}</strong></td>
    <td>${chip(status.level, status.text, status.title)}</td>
    <td>${esc(row.roleText)}</td>
    <td><span class="row-actions">${buttons.join('')}</span></td>
  </tr>`;
}

function renderAccess() {
  const message = (level, badge, text, extra = '') =>
    put('card-access', `${head('h-access', 'Acessos ao Kibana', chip(level, badge))}<p class="hint">${esc(text)}</p>${extra}`);
  if (!access) return message('off', 'lendo…', 'Buscando quem pode ver os logs e painéis do site.');
  if (access.configured === false) {
    return message('off', 'não configurado', 'Para gerir os acessos por aqui, quem desenvolve precisa instalar o comando no servidor e a chave neste PC (docs/ops/kibana-access-ops.md).');
  }
  if (!access.ok) {
    return message('bad', 'sem leitura', `Não foi possível ler os acessos agora. ${access.error}`, '<div class="actions"><button type="button" data-access-reload>Tentar de novo</button></div>');
  }
  const active = access.items.filter((i) => i.status === 'active').length;
  const pending = access.items.filter((i) => i.status.startsWith('no-')).length;
  const rows = access.items.length
    ? access.items.map(accessRow).join('')
    : '<tr><td colspan="4" class="hint">Ninguém cadastrado ainda.</td></tr>';
  put(
    'card-access',
    `${head('h-access', 'Quem entra no Kibana do site', actionButton({ name: 'access.grant', confirm: 'access-grant' }, 'Liberar acesso para alguém', 'primary'), `${active} ${active === 1 ? 'pessoa' : 'pessoas'}${pending ? `, ${pending} pela metade` : ''}`)}
     <p class="hint">O mesmo e-mail vale na Cloudflare (código por e-mail) e no login do Kibana.</p>
     ${access.otherRules ? `<p class="note warn">O grupo da Cloudflare tem ${access.otherRules === 1 ? 'outra regra' : `outras ${access.otherRules} regras`} além de e-mails: mais gente pode passar por ela do que aparece aqui. Confira no painel da Cloudflare.</p>` : ''}
     ${table([['E-mail'], ['Situação'], ['Papel no Kibana'], ['']], rows)}
     <p class="note warn">Quem tem acesso vê o nome e o telefone dos clientes de todos os bares.</p>
     ${
       access.system.length
         ? more(
             'access-system',
             `Outras contas do Kibana (${access.system.length})`,
             `<p class="hint">Criadas fora do painel, que só mostra e não altera: ${access.system
               .map((u) => `<code>${esc(u.username)}</code> (${esc(u.roles.join(', ') || 'sem papel')}${u.enabled ? '' : ', desativada'})`)
               .join(' · ')}</p>`,
           )
         : ''
     }`,
  );
}

async function loadAccess(force = false) {
  try {
    access = await api(`/api/access${force ? '?force=1' : ''}`);
  } catch (error) {
    access = { configured: true, ok: false, error: error.message };
  }
  renderAccess();
  renderTabBadges();
}

/** Executa e relê a lista mesmo se falhar: um dos dois lados pode ter mudado. */
async function runAccess(name, params) {
  try {
    const { message, secret } = await api(`/api/actions/${name}`, { method: 'POST', body: { params } });
    toast(message);
    return secret ? () => showSecret(secret) : undefined;
  } finally {
    await loadAccess();
    refresh();
  }
}

const secretBox = $('secret');
function showSecret({ email, password }) {
  $('secret-email').textContent = email;
  $('secret-value').textContent = password;
  $('secret-copy').textContent = 'Copiar';
  secretBox.showModal();
}
secretBox.addEventListener('close', () => {
  $('secret-value').textContent = '';
  $('secret-email').textContent = '';
});
$('secret-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('secret-value').textContent);
    $('secret-copy').textContent = 'Copiada';
  } catch {
    $('secret-copy').textContent = 'Selecione e copie';
  }
});

const rolePicks = (checked) =>
  `<div class="picks">${access.roles
    .map((r) => `<label class="pick"><input type="radio" name="access-role" value="${esc(r.id)}" ${r.id === checked ? 'checked' : ''} /> <span><strong>${esc(r.label)}</strong>: ${esc(r.help)}.</span></label>`)
    .join('')}</div>`;
const pickedRole = () => document.querySelector('input[name="access-role"]:checked')?.value;

function accessModal(action) {
  const { row } = action;
  if (action.confirm === 'access-grant') {
    openModal(
      row ? `Completar o acesso de ${row.email}?` : 'Liberar acesso ao Kibana',
      `${row ? '' : '<label class="typed access-email">E-mail da pessoa <input id="access-email" type="email" autocomplete="off" spellcheck="false" /></label>'}
       ${rolePicks(row?.role ?? 'viewer')}
       <p class="note warn">Nos dois papéis a pessoa vê o nome e o telefone dos clientes de todos os bares. Libere só quem pode ver esses dados.</p>
       <h3>O que acontece ao confirmar</h3>
       <ol class="plain">
         <li>O e-mail é liberado na Cloudflare.</li>
         <li>O usuário é criado (ou reativado) no Kibana com uma senha provisória, que aparece uma única vez.</li>
       </ol>`,
      'Liberar acesso',
      row ? () => runAccess('access.grant', { email: row.email, role: pickedRole() }) : null,
    );
    const input = $('access-email');
    input?.addEventListener('input', () => {
      const email = input.value.trim();
      const ok = email !== '' && input.checkValidity();
      onConfirm = ok ? () => runAccess('access.grant', { email, role: pickedRole() }) : null;
      $('modal-confirm').disabled = !ok;
    });
    input?.focus();
    return;
  }
  if (action.confirm === 'access-role') {
    openModal(`Mudar o papel de ${row.email}`, rolePicks(row.role), 'Mudar papel', () => runAccess('access.role', { email: row.email, role: pickedRole() }));
    return;
  }
  if (action.confirm === 'access-reset') {
    openModal(
      `Trocar a senha de ${row.email}?`,
      '<p>A senha atual deixa de valer na hora e aparece uma provisória nova, uma única vez. A Cloudflare não muda.</p>',
      'Trocar senha',
      () => runAccess('access.resetPassword', { email: row.email }),
    );
    return;
  }
  openModal(
    'Remover o acesso ao Kibana?',
    `<p class="lead warn-text">${esc(row.email)}</p>
     <ol class="plain">
       <li>O e-mail sai da lista da Cloudflare e a sessão aberta é encerrada.</li>
       <li>O usuário é desativado no Kibana. Dá para liberar de novo depois, com outra senha.</li>
     </ol>
     <label class="typed access-email">Para confirmar, digite o e-mail <input id="access-word" autocomplete="off" spellcheck="false" /></label>`,
    'Remover acesso',
    null,
    'danger',
  );
  const input = $('access-word');
  input.addEventListener('input', () => {
    const ok = input.value.trim().toLowerCase() === row.email;
    onConfirm = ok ? () => runAccess('access.revoke', { email: row.email, confirm: row.email }) : null;
    $('modal-confirm').disabled = !ok;
  });
  input.focus();
}

/* ---------- agente local ---------- */

const CASE_VERDICT = { REAL: 'Problema real', FALSO_POSITIVO: 'Alarme falso', REDE_CLIENTE: 'Rede do cliente', INCONCLUSIVO: 'Inconclusivo' };
const CASE_ALERT = {
  'alert-path-unhealthy': 'Caminho dos alertas com problema',
  'api-telemetry-stale': 'Sistema sem enviar dados',
  'collector-telemetry-stale': 'Coletor sem enviar dados',
  'elastic-auth-failed': 'Acesso ao Elasticsearch recusado',
  'elastic-unreachable': 'Elasticsearch sem resposta',
  'error-log-surge': 'Surto de erros na API',
  'local-network-down': 'Rede deste PC fora',
  'public-site-down': 'Site fora do ar, visto de fora',
};
const CONFIDENCE = { low: 'baixa', medium: 'média', high: 'alta' };
const PLANE_STATUS = { skipped: 'não criada', created: 'criada', failed: 'falhou' };
const word = (map, value) => map[value] ?? value ?? '—';

function renderAgent(agent) {
  if (!agent) {
    put('agent-status', `${head('h-agent', 'Agente local', chip('off', 'sem dados'))}<p class="hint">Aguardando leitura…</p>`);
    return;
  }
  const flags = agent.flags ?? {};
  const task = agent.task ?? {};
  const cases = agent.cases?.items ?? [];

  put(
    'agent-status',
    `${head('h-agent', 'Agente local', chip(agent.level, agent.title))}
     <p class="hint">Estuda os alertas do servidor neste PC e escreve um caso para cada um. O site não depende dele.</p>
     <p class="hint">${esc(agent.subtitle)}</p>
     ${actionsRow((agent.actions ?? []).filter((a) => a.name !== 'agent.setFlags').map((a) => control(a)).join(''))}
     ${more(
       'agent-task',
       'Detalhes da tarefa',
       facts([
         ['Última execução', task.lastRun ? friendly(task.lastRun) : 'ainda não rodou'],
         ['Resultado', task.lastResult == null ? '—' : task.lastResult === 0 ? 'sem erro (0)' : `código ${task.lastResult}`],
         ['Agente', flags.enabled === false ? 'pausado' : 'ativo'],
         ['Tarefa do Windows', agent.taskName ?? '—'],
         ['Estado da tarefa', task.state ?? (task.present === false ? 'ausente' : '—')],
         ['Arquivo de configuração', flags.present === false ? 'ausente' : 'configurado'],
       ]),
     )}`,
  );

  const option = (id, on, title, help) => `<label class="switch"><span><strong>${title}</strong><small>${help}</small></span>
    <input type="checkbox" role="switch" id="${id}" ${on ? 'checked' : ''} /></label>`;
  put(
    'agent-flags',
    `${head('', 'O que ele pode fazer')}
     ${option('flag-plane', flags.planeCreate, 'Criar tarefa no Plane', 'Mantenha desligado durante o piloto')}
     ${option('flag-telegram', flags.telegram, 'Avisar no Telegram', 'Mantenha desligado durante o piloto')}
     ${option('flag-llm', flags.llm, 'Usar a IA deste PC', 'Roda só aqui (Ollama)')}
     ${actionsRow(control({ name: 'agent.setFlags', label: 'Salvar', confirm: 'agent-flags' }))}`,
  );

  const total = agent.cases?.total ?? cases.length;
  put(
    'agent-cases',
    `${head('', 'Casos recentes', '', `${total} ao todo`)}
     ${
       cases.length
         ? `<ul class="rows cases">${cases
             .map(
               (c) => `<li>
                 <div><strong>${esc(word(CASE_VERDICT, c.verdict))}</strong><small>${esc(word(CASE_ALERT, c.detectorId ?? c.id))} · ${esc(friendly(c.at))}${c.planeStatus ? ` · tarefa no Plane: ${esc(word(PLANE_STATUS, c.planeStatus))}` : ''}</small></div>
                 ${c.confidence ? chip('', `confiança ${word(CONFIDENCE, c.confidence)}`) : ''}
                 <button type="button" class="small" data-case="${esc(c.id)}" aria-label="Abrir o caso ${esc(word(CASE_ALERT, c.detectorId ?? c.id))} de ${esc(friendly(c.at))}">Abrir</button>
               </li>`,
             )
             .join('')}</ul>
            <p class="hint">Com o caso aberto, responda se a análise ajudou.</p>`
         : '<p class="hint">Nenhum caso ainda. Quando o servidor mandar um alerta, a análise aparece aqui.</p>'
     }`,
  );
}

function closeAgentCase() {
  openAgentCaseId = null;
  $('agent-case-detail').hidden = true;
  $('agent-case-detail').innerHTML = '';
}

async function openAgentCase(id) {
  const box = $('agent-case-detail');
  openAgentCaseId = id;
  box.hidden = false;
  box.innerHTML = '<p class="hint">Carregando caso…</p>';
  try {
    const data = await api(`/api/agent/cases/${encodeURIComponent(id)}`);
    // Outro caso foi aberto enquanto este carregava.
    if (openAgentCaseId !== id) return;
    const j = data.json ?? {};
    const handoffId = j.handoffId ?? j.handoff?.handoffId ?? '';
    box.innerHTML = `
      ${head('', word(CASE_VERDICT, j.verdict ?? 'Caso'), '<button type="button" class="small" data-case-close>Fechar</button>', word(CASE_ALERT, j.handoff?.detectorId ?? id))}
      <p>${esc(j.handoff?.title ?? '')}</p>
      ${facts([
        ['Confiança', word(CONFIDENCE, j.confidence)],
        ['IA deste PC', j.llmStatus === 'skipped' ? 'não usada' : (j.llmStatus ?? '—')],
        ['Tarefa no Plane', word(PLANE_STATUS, j.plane?.status)],
        ['Alerta', handoffId || '—'],
        ['Gerado em', when(j.generatedAt)],
      ])}
      <pre class="case-text" tabindex="0" aria-label="Texto do caso">${esc(data.markdown ?? JSON.stringify(j, null, 2))}</pre>
      ${
        handoffId
          ? `<h3>Esta análise ajudou?</h3><div class="actions">
              <button type="button" class="small" data-fb="USEFUL" data-handoff="${esc(handoffId)}">Ajudou</button>
              <button type="button" class="small" data-fb="PARTIAL" data-handoff="${esc(handoffId)}">Ajudou em parte</button>
              <button type="button" class="small" data-fb="WRONG" data-handoff="${esc(handoffId)}">Errou</button>
            </div>`
          : ''
      }`;
  } catch (error) {
    if (openAgentCaseId !== id) return;
    box.innerHTML = `<p class="error">Não foi possível abrir o caso: ${esc(error.message)}</p>`;
  }
}

async function sendFeedback(button) {
  button.disabled = true;
  try {
    await runAction({ name: 'agent.feedback', params: { handoffId: button.dataset.handoff, rating: button.dataset.fb } });
  } catch (error) {
    toast(`Não deu certo: ${error.message}`, false);
  } finally {
    button.disabled = false;
  }
}

/* ---------- histórico ---------- */

function renderAudit(audit) {
  auditPage = audit.page;
  let day = null;
  const rows = audit.items.map((e) => {
    const date = new Date(e.at);
    const name = dayName(date);
    const title = name === day ? '' : `<h3>${esc(name)}</h3>`;
    day = name;
    return `${title}<p data-ok="${e.ok}"><time datetime="${esc(e.at)}">${esc(clock(date))}</time> <span>${e.ok ? esc(e.message) : `<strong>${esc(e.label)}</strong>: não deu certo. ${esc(e.message)}`}</span></p>`;
  });
  put('audit', rows.join('') || '<p class="hint">Nenhuma ação ainda.</p>');
  put('audit-total', audit.total ? `${audit.total} ${audit.total === 1 ? 'ação' : 'ações'}` : '');
  $('audit-pager').hidden = audit.pages <= 1;
  $('audit-newer').disabled = audit.page <= 1;
  $('audit-older').disabled = audit.page >= audit.pages;
  $('audit-page').textContent = `Página ${audit.page} de ${audit.pages}`;
}

async function goToAuditPage(page) {
  try {
    renderAudit(await api(`/api/audit?page=${page}`));
  } catch (error) {
    toast(`Não foi possível abrir o histórico: ${error.message}`, false);
  }
}

$('audit-newer').addEventListener('click', () => goToAuditPage(auditPage - 1));
$('audit-older').addEventListener('click', () => goToAuditPage(auditPage + 1));

async function refresh(force = false) {
  if (loading) return;
  loading = true;
  $('refresh').disabled = true;
  try {
    const askedPage = auditPage;
    const data = await api(`/api/state?auditPage=${askedPage}${force ? '&force=1' : ''}`);
    if (askedPage !== auditPage) data.audit = null;
    // A tela foi atualizada no PC: recarrega para não mostrar dados novos com código velho.
    // Não força reload se um modal ou um caso do agente está aberto (senão a leitura some).
    if (uiBuild && data.ui && data.ui !== uiBuild && !modal.open && !secretBox.open && !openAgentCaseId) {
      location.reload();
      return;
    }
    if (data.ui) uiBuild = data.ui;
    uiBuild ??= data.ui;
    render(data);
  } catch (error) {
    $('updated').textContent = `sem resposta do painel: ${error.message}`;
    $('live').dataset.mode = 'off';
  } finally {
    loading = false;
    $('refresh').disabled = false;
  }
}

function toast(message, ok = true) {
  const el = $('toast');
  el.textContent = message;
  el.dataset.ok = ok;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 9000);
}

/* ---------- confirmações ---------- */

const modal = $('modal');
let onConfirm = null;

/** `tone`: 'danger' (vermelho) só para o que apaga ou tira o acesso de alguém. */
function openModal(title, body, confirmLabel, handler, tone = 'primary') {
  $('modal-body').onchange = null;
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = body;
  $('modal-error').hidden = true;
  const confirm = $('modal-confirm');
  confirm.textContent = confirmLabel;
  confirm.className = tone === 'danger' ? 'danger solid' : 'primary';
  confirm.disabled = !handler;
  onConfirm = handler;
  if (!modal.open) modal.showModal();
}

function setModalBody(html, handler) {
  $('modal-body').innerHTML = html;
  onConfirm = handler;
  $('modal-confirm').disabled = !handler;
}

$('modal-confirm').addEventListener('click', async () => {
  if (!onConfirm) return;
  const button = $('modal-confirm');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Executando…';
  try {
    const after = await onConfirm();
    modal.close();
    if (typeof after === 'function') after();
  } catch (error) {
    $('modal-error').textContent = `Não deu certo: ${error.message}`;
    $('modal-error').hidden = false;
  } finally {
    button.textContent = label;
    button.disabled = false;
  }
});

const list = (items, render, empty = 'Nenhuma.') =>
  items.length ? `<ul class="plain">${items.map((i) => `<li>${render(i)}</li>`).join('')}</ul>` : `<p class="empty">${empty}</p>`;
const commitList = (commits) => list(commits, (c) => esc(plain(c.subject)), 'Nenhuma mudança de código.');

function migrationsHtml(migrations, direction) {
  if (!migrations.length) return '<p class="note ok">Sem mudanças no banco de dados.</p>';
  const note =
    direction === 'rollback'
      ? 'Voltar a versão não desfaz mudanças já feitas no banco de dados. Se tiver dúvida, pergunte a quem desenvolve antes de confirmar.'
      : 'A esteira faz backup e ensaia essas mudanças numa cópia do banco antes de aplicar. Se tiver dúvida, pergunte a quem desenvolve antes de confirmar.';
  return `<h3>Mudanças no banco de dados (${migrations.length})</h3>
    ${list(migrations, (m) => `<code>${esc(m)}</code>`)}
    <p class="note warn">${note}</p>`;
}

function previewHtml(p, actionName) {
  const from = versionTag(p.fromVersion, p.from.slice(0, 7));
  const to = versionTag(p.toVersion, p.to.slice(0, 7));
  const change = `<div class="change"><span><small>No ar hoje</small>${from}</span><span aria-hidden="true">→</span><span><small>Vai ficar</small>${to}</span></div>`;
  if (p.direction === 'rollback') {
    return `${change}<p class="lead warn-text">O site dos clientes vai voltar para uma versão mais antiga.</p>
      <h3>Estas mudanças saem do ar</h3>${commitList(p.commits)}
      ${migrationsHtml(p.migrations, 'rollback')}
      <p class="note">Ao confirmar, a esteira testa essa versão e, no fim, pede sua autorização aqui.</p>`;
  }
  const steps =
    actionName === 'deploy.approve'
      ? `<ol class="plain">
          <li>É feito um backup do banco de dados.</li>
          <li>A nova versão é instalada no servidor (1 a 3 minutos). Na troca, o site pode ficar alguns segundos sem responder.</li>
          <li>Se algo der errado, a esteira volta sozinha para a versão atual.</li>
        </ol>`
      : '<p class="note">Ao confirmar, a esteira testa de novo e, no fim, pede sua autorização aqui. Nada vai ao ar sem esse segundo clique.</p>';
  return `${change}
    <h3>O que muda</h3>${commitList(p.commits)}
    ${migrationsHtml(p.migrations, 'forward')}
    <h3>O que acontece ao confirmar</h3>${steps}`;
}

async function runAction(action, params = action.params) {
  const result = await api(`/api/actions/${action.name}`, { method: 'POST', body: { params } });
  toast(result.message);
  refresh(true);
}

async function handle(action, button) {
  if (!action) return;
  if (!action.confirm) {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Executando…';
    try {
      await runAction(action);
    } catch (error) {
      toast(`Não deu certo: ${error.message}`, false);
      refresh(true);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
    return;
  }

  if (action.confirm.startsWith('access-')) {
    accessModal(action);
    return;
  }

  if (action.confirm === 'simple') {
    const text = SIMPLE_CONFIRM[action.name] ?? { title: `${action.label}?`, body: '' };
    openModal(text.title, `<p>${esc(text.body)}</p>`, action.label, () => runAction(action));
    return;
  }

  if (action.confirm === 'agent-disable') {
    openModal(
      'Desligar o agente local?',
      `<p class="lead">Ele para de rodar sozinho. Os casos já gravados continuam neste PC.</p>
       <p class="note">O analista de plantão do servidor, que avisa no Telegram, continua funcionando.</p>
       <label class="typed">Para confirmar, digite <strong>${AGENT_DISABLE_WORD}</strong> <input id="agent-off-word" autocomplete="off" spellcheck="false" /></label>`,
      'Desligar o agente',
      null,
    );
    const input = $('agent-off-word');
    input.addEventListener('input', () => {
      const ok = input.value.trim().toUpperCase() === AGENT_DISABLE_WORD;
      onConfirm = ok ? () => runAction(action, { confirm: AGENT_DISABLE_WORD }) : null;
      $('modal-confirm').disabled = !ok;
    });
    input.focus();
    return;
  }

  if (action.confirm === 'agent-flags') {
    const plane = $('flag-plane')?.checked === true;
    const telegram = $('flag-telegram')?.checked === true;
    const llm = $('flag-llm')?.checked === true;
    openModal(
      'Salvar o que o agente pode fazer?',
      `${facts([
        ['Criar tarefa no Plane', plane ? 'ligado' : 'desligado'],
        ['Avisar no Telegram', telegram ? 'ligado' : 'desligado'],
        ['Usar a IA deste PC', llm ? 'ligado' : 'desligado'],
      ])}
       <p class="note warn">Durante o piloto, mantenha o Plane e o Telegram desligados até revisar os casos.</p>`,
      'Salvar',
      () => runAction(action, { planeCreate: plane, telegram, llm }),
    );
    return;
  }

  if (action.confirm === 'copy') {
    openModal(
      'Copiar o banco do site para o ambiente de testes?',
      `<p class="lead">O banco do ambiente de testes deste PC será <strong>substituído</strong> por uma cópia, feita agora, do banco do site.</p>
       <ol class="plain">
         <li>O servidor gera a cópia na hora, em segundos. O site dos clientes continua funcionando normalmente.</li>
         <li>O banco de testes atual é guardado antes; se algo falhar, ele volta sozinho.</li>
         <li>Na cópia, e-mail e notificações para celulares ficam desligados: ninguém de fora recebe nada.</li>
         <li>O ambiente de testes reinicia (cerca de 1 minuto).</li>
       </ol>
       <p class="note warn">A cópia tem dados reais de clientes. Use só para investigar e corrigir problemas, e não compartilhe.</p>
       <label class="typed">Para confirmar, digite <strong>${COPY_WORD}</strong> <input id="copy-word" autocomplete="off" spellcheck="false" /></label>`,
      'Copiar o banco',
      null,
    );
    const input = $('copy-word');
    input.addEventListener('input', () => {
      const ok = input.value.trim().toUpperCase() === COPY_WORD;
      onConfirm = ok ? () => runAction(action, { confirm: COPY_WORD }) : null;
      $('modal-confirm').disabled = !ok;
    });
    input.focus();
    return;
  }

  if (action.confirm === 'match-prd') {
    openModal(
      `Igualar o ambiente de testes ao site (${action.version})?`,
      `<p class="lead">O ambiente de testes deste PC passa a rodar exatamente a versão que está no site agora.</p>
       <div class="picks">
         <label class="pick"><input type="radio" name="match-db" value="code" checked /> <span><strong>Só a versão</strong>: mantém os dados de teste e aplica as mudanças de banco dessa versão.</span></label>
         <label class="pick"><input type="radio" name="match-db" value="db" /> <span><strong>Versão e banco do site</strong>: o banco de testes é substituído por uma cópia, feita agora, do banco do site.</span></label>
       </div>
       <div id="match-db-extra" hidden>
         <p class="note warn">A cópia tem dados reais de clientes; e-mail e notificações ficam desligados nela. O banco de testes atual é guardado antes.</p>
         <label class="typed">Para copiar o banco, digite <strong>${COPY_WORD}</strong> <input id="match-word" autocomplete="off" spellcheck="false" /></label>
       </div>
       <p class="note">A pasta do projeto passa para essa versão e o ambiente de testes fica fora do ar de 1 a 3 minutos. Só funciona sem alterações não salvas na pasta. O site dos clientes não muda.</p>`,
      'Igualar ao site',
      () => runAction(action, { withDb: false }),
    );
    const extra = $('match-db-extra');
    const input = $('match-word');
    const update = () => {
      const withDb = document.querySelector('input[name="match-db"]:checked')?.value === 'db';
      extra.hidden = !withDb;
      const ok = !withDb || input.value.trim().toUpperCase() === COPY_WORD;
      onConfirm = ok ? () => runAction(action, withDb ? { withDb: true, confirm: COPY_WORD } : { withDb: false }) : null;
      $('modal-confirm').disabled = !ok;
    };
    $('modal-body').onchange = update;
    input.addEventListener('input', update);
    return;
  }

  if (action.confirm === 'test-pr') {
    const n = action.params.number;
    openModal(`Testar o PR #${n} no ambiente de testes?`, '<p class="hint">Carregando o pedido de mudança…</p>', 'Testar', null);
    try {
      const pr = await api(`/api/preview/pr/${n}`);
      const db = pr.migrations.length
        ? `<h3>Mudanças no banco de testes (${pr.migrations.length})</h3>${list(pr.migrations, (m) => `<code>${esc(m)}</code>`)}
           <p class="note warn">Elas são aplicadas no banco de testes. Se o PR não for aceito, use "Igualar ao site" com a cópia do banco para voltar.</p>`
        : '<p class="note ok">Sem mudanças no banco de dados.</p>';
      setModalBody(
        `<p class="lead"><a href="${esc(pr.url)}" target="_blank" rel="noopener">#${pr.number} ${esc(plain(pr.title))}</a></p>
         <h3>Mudanças incluídas</h3>${commitList(pr.commits)}
         ${db}
         <h3>O que acontece ao confirmar</h3>
         <ol class="plain">
           <li>A pasta do projeto passa exatamente para esta mudança e o ambiente de testes reinicia (1 a 3 minutos fora do ar).</li>
           <li>Você confere em <strong>http://localhost:5202</strong>.</li>
           <li>Se estiver tudo certo, aceite o PR. <strong>Testar não aceita o PR nem muda nada para os clientes.</strong></li>
         </ol>`,
        () => runAction(action),
      );
    } catch (error) {
      setModalBody(`<p class="error">${esc(error.message)}</p>`, null);
    }
    return;
  }

  if (action.confirm === 'backup-download') {
    const b = action.backup;
    openModal(
      'Baixar o backup para este PC?',
      `<p class="lead"><code>${esc(b.name)}</code> · ${esc(b.sizeText)} · ${esc(when(b.at))} · ${esc(b.kindText)}</p>
       <ol class="plain">
         <li>O arquivo vem do servidor e é gravado na pasta <strong>Downloads</strong> deste PC.</li>
         <li>${b.checked ? 'Antes de liberar o arquivo, o painel confere se ele chegou idêntico ao do servidor (sha256).' : 'Esse backup não tem o arquivo de conferência no servidor: ele pode estar incompleto.'}</li>
         <li>Nada muda no servidor nem no site dos clientes.</li>
       </ol>
       <p class="note warn">O backup tem dados reais de clientes. Guarde com cuidado, não compartilhe e apague quando não precisar mais.</p>`,
      'Baixar',
      () => runAction(action, { name: b.name }),
    );
    return;
  }

  if (action.confirm === 'backup-delete') {
    const b = action.backup;
    openModal(
      'Apagar este backup do servidor?',
      `<p class="lead warn-text"><code>${esc(b.name)}</code> · ${esc(b.sizeText)} · ${esc(when(b.at))} · ${esc(b.kindText)}</p>
       <ol class="plain">
         <li>O arquivo é apagado da pasta de backups do servidor. <strong>Não dá para desfazer.</strong></li>
         <li>A cópia externa no OneDrive não é apagada.</li>
         <li>O servidor recusa apagar o backup mais recente, ficar com menos de 3 ou apagar durante uma publicação.</li>
       </ol>
       <label class="typed">Para confirmar, digite o nome do arquivo <input id="backup-word" autocomplete="off" spellcheck="false" /></label>`,
      'Apagar o backup',
      null,
      'danger',
    );
    const input = $('backup-word');
    input.addEventListener('input', () => {
      const ok = input.value.trim() === b.name;
      onConfirm = ok ? () => runAction(action, { name: b.name, confirm: b.name }) : null;
      $('modal-confirm').disabled = !ok;
    });
    input.focus();
    return;
  }

  if (action.confirm === 'schedule-enable') {
    const s = action.schedule;
    openModal(
      `Ligar “${s.label}”?`,
      `<p class="lead"><code>${esc(s.id)}</code> · ${esc(s.timeText)}</p>
       <p>O arquivo volta a valer em <code>/etc/cron.d/</code> no servidor. O horário guardado é o mesmo de antes.</p>`,
      'Ligar',
      () => runAction(action, { id: s.id }),
    );
    return;
  }

  if (action.confirm === 'schedule-disable') {
    const s = action.schedule;
    openModal(
      `Desligar “${s.label}”?`,
      `<p class="lead warn-text"><code>${esc(s.id)}</code> · ${esc(s.timeText)}</p>
       <ol class="plain">
         <li>O agendamento deixa de rodar até você ligar de novo.</li>
         <li>O horário fica guardado no servidor (arquivo <code>.disabled</code>).</li>
         ${s.warnDisable ? `<li class="warn-text">${esc(s.warnDisable)}</li>` : ''}
       </ol>
       <label class="typed">Para confirmar, digite <code>${esc(s.id)}</code> <input id="schedule-word" autocomplete="off" spellcheck="false" /></label>`,
      'Desligar',
      null,
    );
    const input = $('schedule-word');
    input.addEventListener('input', () => {
      const ok = input.value.trim() === s.id;
      onConfirm = ok ? () => runAction(action, { id: s.id, confirm: s.id }) : null;
      $('modal-confirm').disabled = !ok;
    });
    input.focus();
    return;
  }

  if (action.confirm === 'schedule-set-time') {
    const s = action.schedule;
    openModal(
      `Alterar horário de “${s.label}”?`,
      `<p class="lead"><code>${esc(s.id)}</code> · hoje: ${esc(s.timeText)}</p>
       <p>Informe o novo horário em <strong>Brasília</strong>. O servidor grava em UTC.</p>
       <label class="typed">Novo horário <input id="schedule-time" type="time" value="${esc(s.brtTime || '01:00')}" /></label>
       <label class="typed">Para confirmar, digite o mesmo horário (HH:MM) <input id="schedule-time-word" autocomplete="off" spellcheck="false" placeholder="HH:MM" /></label>`,
      'Salvar horário',
      null,
    );
    const timeInput = $('schedule-time');
    const word = $('schedule-time-word');
    const sync = () => {
      const time = timeInput.value;
      const ok = /^\d{2}:\d{2}$/.test(time) && word.value.trim() === time;
      onConfirm = ok ? () => runAction(action, { id: s.id, time, confirm: time }) : null;
      $('modal-confirm').disabled = !ok;
    };
    timeInput.addEventListener('input', sync);
    word.addEventListener('input', sync);
    word.focus();
    return;
  }

  if (action.confirm === 'merge') {
    const n = action.params.number;
    openModal(`Aceitar o PR #${n}?`, '<p class="hint">Carregando o pedido de mudança…</p>', 'Aceitar o PR', null);
    try {
      const pr = await api(`/api/preview/pr/${n}`);
      setModalBody(
        `<p class="lead"><a href="${esc(pr.url)}" target="_blank" rel="noopener">#${pr.number} ${esc(plain(pr.title))}</a></p>
         <p class="note ok">Testes automáticos: ${esc(CI_TEXT[pr.ci] ?? pr.ci)}.</p>
         <h3>Mudanças incluídas</h3>${commitList(pr.commits)}
         ${migrationsHtml(pr.migrations, 'forward')}
         <h3>O que acontece ao confirmar</h3>
         <ol class="plain">
           <li>A mudança entra na versão oficial do código.</li>
           <li>A esteira testa de novo e monta a nova versão (cerca de 2 minutos).</li>
           <li>Depois ela para e pede sua autorização aqui. <strong>Nada vai para os clientes agora.</strong></li>
         </ol>`,
        () => runAction(action),
      );
    } catch (error) {
      setModalBody(`<p class="error">${esc(error.message)}</p>`, null);
    }
    return;
  }

  if (action.confirm === 'deploy') {
    const sha = action.params?.sha;
    openModal(`${action.label}?`, '<p class="hint">Calculando o que muda para os clientes…</p>', action.label, null);
    try {
      setModalBody(previewHtml(await api(`/api/preview/deploy?to=${sha}`), action.name), () => runAction(action));
    } catch (error) {
      setModalBody(`<p class="error">${esc(error.message)}</p>`, null);
    }
    return;
  }

  if (action.confirm === 'rollback') {
    const options = state.recentMain
      .map(
        (c) => `<label class="pick">
          <input type="radio" name="sha" value="${esc(c.sha)}" ${c.isPrd ? 'disabled' : ''} />
          <span>${versionTag(c.version, c.short)} ${esc(when(c.date))} ${esc(plain(c.subject))} ${c.isPrd ? '<em>(no ar agora)</em>' : ''}</span>
        </label>`,
      )
      .join('');
    openModal(
      'Voltar para uma versão anterior',
      `<p class="note warn">Use só se o site ficou com problema logo depois de uma publicação.</p>
       <p>Escolha a versão para a qual quer voltar (a primeira da lista é a mais recente). Depois de confirmar, a esteira testa essa versão e pede sua autorização antes de publicar.</p>
       <div class="picks">${options}</div><div id="pick-preview"></div>`,
      'Iniciar a esteira',
      null,
    );
    $('modal-body').onchange = async (event) => {
      if (event.target.name !== 'sha') return;
      const sha = event.target.value;
      $('pick-preview').innerHTML = '<p class="hint">Calculando…</p>';
      $('modal-confirm').disabled = true;
      try {
        $('pick-preview').innerHTML = previewHtml(await api(`/api/preview/deploy?to=${sha}`), 'deploy.dispatch');
        onConfirm = () => runAction({ name: 'deploy.dispatch' }, { sha });
        $('modal-confirm').disabled = false;
      } catch (error) {
        $('pick-preview').innerHTML = `<p class="error">${esc(error.message)}</p>`;
      }
    };
  }
}

/* ---------- guia ---------- */

const guide = $('guide');
$('help').addEventListener('click', () => guide.showModal());
guide.addEventListener('close', () => localStorage.setItem('ops-guide-seen', '1'));
if (!localStorage.getItem('ops-guide-seen')) guide.showModal();

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (button) handle(registry.get(button.dataset.action), button);
  const summary = event.target.closest('details[data-keep] > summary');
  if (summary) opened.set(summary.parentElement.dataset.keep, !summary.parentElement.open);
  const tab = event.target.closest('[data-tab], [data-go]');
  if (tab) goTo(tab.dataset.tab ?? tab.dataset.go);
  const openCase = event.target.closest('[data-case]');
  if (openCase) openAgentCase(openCase.dataset.case);
  if (event.target.closest('[data-case-close]')) closeAgentCase();
  const feedback = event.target.closest('[data-fb]');
  if (feedback) sendFeedback(feedback);
  if (event.target.closest('[data-access-reload]')) {
    access = null;
    renderAccess();
    loadAccess(true);
  }
});
$('refresh').addEventListener('click', () => {
  refresh(true);
  loadAccess(true);
});

// Atualização sozinha: rápida enquanto algo anda (testes, esteira), lenta quando está parado.
let timer = null;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!document.hidden && !modal.open) await refresh(false);
    schedule();
  }, state?.moving ? 5_000 : 15_000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh(false);
});
showTab();
refresh(false).then(schedule);
loadAccess();
