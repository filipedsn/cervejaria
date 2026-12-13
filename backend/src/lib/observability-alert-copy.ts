import type { KibanaAlertPayload } from './kibana-alert-email.js';

export type AlertSeverity = 'critical' | 'high' | 'medium' | 'info';

export type AlertCopy = {
  title: string;
  severity: AlertSeverity;
  category: 'app' | 'infra' | 'slo' | 'business';
  summary: string;
  impact: string;
  actions: string[];
  /**
   * event: fato pontual (caixa aberto, erro numa ação) — sem mensagem de "recuperado".
   * heartbeat: batimento do monitoramento; o poller não repassa, só registra (resumo diário).
   */
  kind?: 'event' | 'heartbeat';
};

const DEFAULT_COPY: AlertCopy = {
  title: 'Alerta de observabilidade',
  severity: 'medium',
  category: 'app',
  summary: 'O monitoramento detectou uma condição fora do normal.',
  impact: 'Pode afetar o uso do Quiver Tap até a causa ser verificada.',
  actions: [
    'Abra o ops-panel (npm run ops:open) e confira o status de produção.',
    'No Kibana (Discover), filtre service.name e log.level=error na janela do alerta.',
  ],
};

const RULE_COPY: Record<string, AlertCopy> = {
  'quiver-tap-5xx-rate-prd': {
    title: 'Erros no servidor (produção)',
    severity: 'critical',
    category: 'app',
    summary:
      'A API de produção respondeu com erro 5xx (falha interna) mais vezes do que o limite em 15 minutos.',
    impact:
      'Operacoes podem falhar para a equipe e clientes: comandas, pagamentos, ranking e operação.',
    actions: [
      'Abra o ops-panel (npm run ops:open) e confira se a API de produção está no ar.',
      'No Kibana, filtre service.name=quiver-tap-api e log.level=error e veja o erro mais recente.',
      'Se começou após um deploy, avalie rollback no ops-panel.',
    ],
  },
  'quiver-tap-ui-error-prd': {
    title: 'Erro de tela no app (produção)',
    severity: 'high',
    category: 'app',
    summary:
      'O frontend registrou erro de interface (ui.error) — algo quebrou na experiencia do usuário.',
    impact:
      'Usuarios podem ver tela em branco, ação que não responde ou mensagem de erro no navegador.',
    actions: [
      'Leia o cenário do alerta (quem, comanda, o que tentou).',
      'No Kibana, filtre por ui.error e veja a rota e a mensagem.',
      'Se for após deploy, confira o console do navegador e o manifest do frontend.',
    ],
  },
  'quiver-tap-ui-error-dev': {
    title: 'Erro de tela no app (DEV)',
    severity: 'high',
    category: 'app',
    summary: 'O frontend DEV registrou erro de interface (ui.error).',
    impact: 'Fluxo de teste no DEV pode estar quebrado na tela indicada.',
    actions: [
      'Leia o cenário do alerta.',
      'No Kibana DEV, filtre por ui.error.',
    ],
  },
  'quiver-tap-ui-negocio-prd': {
    title: 'Aviso de operação (produção)',
    severity: 'medium',
    category: 'app',
    summary:
      'Erro de negocio tratado na UI (estoque, comanda fechada, validação, etc.) — o usuário viu a mensagem.',
    impact:
      'A operação não concluiu o que tentava; em geral não e queda do sistema.',
    actions: [
      'Leia o cenário (atendente, comanda, cliente, o que tentou e a mensagem).',
      'Se for recorrente no mesmo produto/estoque, ajuste cadastro ou estoque no app.',
    ],
  },
  'quiver-tap-ui-negocio-dev': {
    title: 'Aviso de operação (DEV)',
    severity: 'medium',
    category: 'app',
    summary: 'Erro de negocio tratado na UI no DEV (validation/api_client).',
    impact: 'Fluxo de teste encontrou regra de negocio; normalmente esperado.',
    actions: ['Leia o cenário do alerta no Telegram/Kibana DEV.'],
  },
  'quiver-tap-transacao-failure-prd': {
    title: 'Falha em operação de negocio',
    severity: 'critical',
    category: 'app',
    summary:
      'Uma ação importante (fechar comanda, pagamento, estoque, etc.) falhou de forma registrada como transação.',
    impact:
      'Dados podem ficar inconsistentes ou a operação não concluir para o cliente.',
    actions: [
      'Identifique qual operação falhou no motivo técnico abaixo.',
      'Verifique no app se a comanda/pedido ficou em estado estranho.',
      'Consulte os logs de auditoria no Kibana pela ação (event.action).',
    ],
  },
  'quiver-tap-401-surge-prd': {
    title: 'Pico de acesso não autorizado',
    severity: 'medium',
    category: 'app',
    summary: 'Pico de respostas HTTP 401 — veja empresa, usuário e cenário no enriquecimento.',
    impact:
      'Quem tentava a operação pode precisar se identificar de novo; não indica necessariamente ataque.',
    actions: [
      'Leia o cenário do alerta (empresa, funcionalidade e motivo da API).',
      'Se persistir sem explicacao de sessão/comanda, verifique IPs e rotas no Kibana.',
    ],
  },
  'quiver-tap-401-surge-dev': {
    title: 'Pico de acesso não autorizado (DEV)',
    severity: 'medium',
    category: 'app',
    summary: 'Pico de respostas HTTP 401 no DEV — veja empresa, usuário e cenário no enriquecimento.',
    impact:
      'Quem tentava a operação pode precisar se identificar de novo; não indica necessariamente ataque.',
    actions: [
      'Leia o cenário do alerta (empresa, funcionalidade e motivo da API).',
      'Se persistir sem explicacao de sessão/comanda, verifique IPs e rotas no Kibana.',
    ],
  },
  'quiver-tap-api-ready-down-prd': {
    title: 'API de produção fora do ar',
    severity: 'critical',
    category: 'infra',
    summary:
      'O health check /api/ready na porta 3001 falhou em 3 checagens seguidas (cerca de 2 minutos). Uma falha isolada no restart do deploy não dispara.',
    impact:
      'O Quiver Tap em produção fica indisponível — ninguém consegue usar o sistema.',
    actions: [
      'Abra o ops-panel (npm run ops:open) e confira o estado de produção.',
      'No VPS (via Tailscale): docker ps e docker logs --tail 200 cervejaria-api.',
      'Se não voltar sozinha, docker restart cervejaria-api; se começou após deploy, rollback pelo ops-panel.',
    ],
  },
  'quiver-tap-public-ready-down-prd': {
    title: 'Site público inacessível',
    severity: 'critical',
    category: 'infra',
    summary:
      'O endereco público (tap.quivercloud.com.br/api/ready) falhou em 3 checagens seguidas (cerca de 2 minutos).',
    impact:
      'Clientes e equipe não conseguem abrir o app pela internet.',
    actions: [
      'Se o alerta de API (porta 3001) também disparou, o problema é a aplicação; senão, é nginx ou Cloudflare.',
      'No VPS (via Tailscale): systemctl status nginx e curl http://127.0.0.1:3001/api/ready.',
      'Confira o status da Cloudflare e se a faixa de IP da borda continua liberada no firewall da Hostinger.',
    ],
  },
  'quiver-tap-public-ready-down-dev': {
    title: 'Ambiente de desenvolvimento inacessível',
    severity: 'medium',
    category: 'infra',
    summary: 'O monitoramento não conseguiu validar o ambiente de desenvolvimento.',
    impact: 'Afeta testes locais e tapdev — não impacta clientes em produção.',
    actions: ['Rode npm run dev:status e reinicie com npm run dev:start se necessário.'],
  },
  'quiver-tap-postgres-tcp-down-prd': {
    title: 'Banco de dados de produção inacessível',
    severity: 'critical',
    category: 'infra',
    summary: 'O PostgreSQL de produção não aceitou conexão TCP no monitoramento.',
    impact: 'A API não consegue ler nem gravar dados — o sistema para de funcionar.',
    actions: [
      'Verifique se o container cervejaria-db está rodando (docker ps).',
      'No VPS: docker logs --tail 200 cervejaria-db; no Kibana, erros de conexão Prisma da API.',
      'Não faca deploy até o banco voltar.',
    ],
  },
  'quiver-tap-postgres-tcp-down-dev': {
    title: 'Banco de desenvolvimento inacessível',
    severity: 'high',
    category: 'infra',
    summary: 'O PostgreSQL de desenvolvimento não respondeu no monitoramento.',
    impact: 'Desenvolvimento e testes locais ficam bloqueados.',
    actions: ['Suba o Docker do banco dev e rode npm run dev:status.'],
  },
  'quiver-tap-es-cluster-not-green': {
    title: 'Elasticsearch com problema',
    severity: 'high',
    category: 'infra',
    summary:
      'O cluster Elasticsearch não está verde — índices podem estar amarelos ou vermelhos.',
    impact:
      'Logs, métricas e alertas podem atrasar ou falhar; o app pode continuar rodando.',
    actions: [
      'Rode npm run obs:kibana e confira saúde do cluster.',
      'Em single-node, npm run obs:fix-es-replicas pode resolver replicas.',
    ],
  },
  'quiver-tap-telemetry-gap-prd': {
    title: 'Lacuna de telemetria (produção)',
    severity: 'medium',
    category: 'infra',
    summary:
      'Parou de chegar telemetria da API de produção no Elasticsearch por um período.',
    impact:
      'Alertas e dashboards podem ficar cegos; o app pode estar no ar sem monitoramento.',
    actions: [
      'No VPS: docker ps (cervejaria-api e quiver-edot-collector-prd devem estar Up).',
      'docker logs --tail 200 quiver-edot-collector-prd para falhas de exportacao ao Elasticsearch.',
    ],
  },
  'quiver-tap-telemetry-gap-dev': {
    title: 'Lacuna de telemetria (desenvolvimento)',
    severity: 'medium',
    category: 'infra',
    summary: 'Telemetria do ambiente dev parou de chegar ao Elasticsearch.',
    impact: 'Afeta apenas observabilidade de dev, não clientes.',
    actions: ['Reinicie dev e o collector com npm run dev:start e npm run obs:up.'],
  },
  'quiver-tap-eventloop-high-prd': {
    title: 'API lenta (event loop saturado)',
    severity: 'high',
    category: 'infra',
    summary:
      'O Node.js ficou com o event loop ocupado demais — a API pode travar ou responder devagar.',
    impact: 'Telas demoram, timeouts e erros 5xx podem aparecer em cascata.',
    actions: [
      'Veja métricas de CPU e event loop no dashboard de infra no Kibana.',
      'Se não houver deploy recente, considere docker restart cervejaria-api no VPS.',
    ],
  },
  'quiver-tap-eventloop-high-dev': {
    title: 'API dev lenta (event loop)',
    severity: 'medium',
    category: 'infra',
    summary: 'Event loop alto no ambiente de desenvolvimento.',
    impact: 'Desenvolvimento fica lento; não afeta produção.',
    actions: ['Reinicie o dev e investigue queries ou loops no código em teste.'],
  },
  'quiver-tap-disk-high-prd': {
    title: 'Disco do servidor quase cheio',
    severity: 'high',
    category: 'infra',
    summary: 'O uso de disco do VPS de produção passou do limite configurado.',
    impact: 'Banco, backups e logs podem parar de gravar; a API pode falhar.',
    actions: [
      'No VPS: df -h e docker system df para ver o que cresceu.',
      'Confira backups locais antigos e a retenção dos índices no Elasticsearch.',
    ],
  },
  'quiver-tap-container-restart-prd': {
    title: 'Container reiniciou ou ficou doente',
    severity: 'high',
    category: 'infra',
    summary: 'Um container do VPS reiniciou, foi morto por falta de memória, ficou unhealthy ou parou.',
    impact: 'O serviço afetado pode ter ficado fora do ar por alguns segundos ou continuar fora.',
    actions: [
      'No VPS: docker ps -a e docker logs --tail 200 do container citado no motivo.',
      'Se foi OOM, confira memória do host (free -h) e limites do container.',
    ],
  },
  'quiver-tap-nginx-5xx-surge-prd': {
    title: 'Pico de erros 5xx no nginx',
    severity: 'high',
    category: 'infra',
    summary: 'O nginx do VPS devolveu muitas respostas 5xx em pouco tempo.',
    impact: 'Usuarios podem ver erro 502/504 ao abrir o app.',
    actions: [
      'Veja se a API respondeu (alerta de API na porta 3001) e docker logs cervejaria-api.',
      'No Kibana, filtre logs-nginx_access por http.response.status_code >= 500.',
    ],
  },
  'quiver-tap-ssh-bruteforce-prd': {
    title: 'Tentativas de invasao por SSH',
    severity: 'high',
    category: 'infra',
    summary: 'Muitas tentativas de login SSH falharam no VPS.',
    impact: 'Indica varredura ou ataque; o SSH público deveria estar fechado no firewall.',
    actions: [
      'Confirme no painel da Hostinger que a porta 22 segue fechada para a internet.',
      'No Kibana, veja source.address nos logs ssh_auth.',
    ],
  },
  'quiver-tap-ssh-login-prd': {
    title: 'Login SSH no servidor de produção',
    severity: 'medium',
    category: 'infra',
    summary: 'Alguém entrou no VPS por SSH.',
    impact: 'Esperado se foi você (via Tailscale); inesperado indica acesso indevido.',
    actions: ['Se não foi você, troque as chaves SSH e revise o Tailscale imediatamente.'],
  },
  'quiver-tap-backup-failed-prd': {
    title: 'Backup do banco falhou',
    severity: 'critical',
    category: 'infra',
    summary: 'O backup diario do PostgreSQL de produção terminou com erro.',
    impact: 'Sem backup recente, uma perda de dados não teria como ser recuperada até o último dump bom.',
    actions: [
      'No VPS: tail -n 50 /opt/quiver-tap/backups/logs/backup-postgres.log.',
      'Rode o backup manualmente (deploy/tap-quiver/backup-postgres.sh) depois de corrigir a causa.',
    ],
  },
  'quiver-tap-backup-missing-prd': {
    title: 'Backup do banco não rodou',
    severity: 'critical',
    category: 'infra',
    summary: 'Nenhum backup do PostgreSQL de produção terminou com sucesso nas últimas 26 horas.',
    impact: 'O cron pode ter parado; a proteção contra perda de dados está vencendo.',
    actions: [
      'No VPS: confira /etc/cron.d e o log do backup em /opt/quiver-tap/backups/logs.',
      'Rode o backup manualmente e confirme a copia off-site.',
    ],
  },
  'quiver-tap-api-latency-p95-prd': {
    title: 'API lenta (produção)',
    severity: 'high',
    category: 'app',
    summary:
      'O p95 das requisições da API passou de 1 segundo nos últimos 15 minutos (normal: abaixo de 60 ms).',
    impact: 'Caixa, comandas e cozinha respondem devagar; a equipe sente travamento no atendimento.',
    actions: [
      'Abra o ops-panel (npm run ops:open) e confira CPU, memória e disco do VPS.',
      'No Kibana, abra traces-*.otel-prd ordenado por duration e veja quais url.path estão lentos.',
      'Se começou após um deploy, avalie rollback no ops-panel.',
    ],
  },
  'quiver-tap-analyst-heartbeat-missing-prd': {
    title: 'Analista sem sinal',
    severity: 'medium',
    category: 'infra',
    summary: 'O Support Analyst (contêiner no VPS) não manda batimento há mais de 15 minutos.',
    impact:
      'A vigilância complementar do analista está fora (contêiner parado, travado ou sem acesso ao Elastic); Kibana e o monitor externo seguem ativos.',
    actions: [
      'No VPS: docker ps --filter name=quiver-tap-support-analyst e docker logs --tail 50 quiver-tap-support-analyst.',
      'Se o contêiner sumiu, publique de novo pela esteira ou rode docker compose up -d support-analyst em /opt/quiver-tap/deploy/tap-quiver.',
    ],
  },
  'quiver-tap-slo-availability-burn-prd': {
    title: 'Meta de disponibilidade em risco (SLO)',
    severity: 'high',
    category: 'slo',
    summary:
      'A taxa de erro está consumindo o orçamento de disponibilidade mais rápido que o normal.',
    impact:
      'Indicador de saúde geral — pode preceder indisponibilidade se não for tratado.',
    actions: [
      'Abra o dashboard SLO no Kibana e veja qual serviço puxou o burn rate.',
      'Priorize alertas especificos (5xx, API down) que dispararam na mesma janela.',
    ],
  },
  'quiver-tap-slo-transacao-failure-rate-prd': {
    title: 'Meta de transações em risco (SLO)',
    severity: 'high',
    category: 'slo',
    summary: 'Falhas de transação de negocio estão acima do aceitavel na janela do SLO.',
    impact: 'Operacoes criticas (pagamento, fechamento) podem estar falhando com frequência.',
    actions: [
      'Confira o alerta quiver-tap-transacao-failure-prd para detalhes acionaveis.',
      'Revise comandas recentes com erro no app.',
    ],
  },
  'quiver-tap-slo-cozinha-slow-prd': {
    title: 'Cozinha lenta (SLO)',
    severity: 'medium',
    category: 'slo',
    summary: 'Pedidos estão demorando mais que o esperado para sair da fila da cozinha.',
    impact: 'Clientes esperam mais; operação do operação fica prejudicada.',
    actions: [
      'Confira a tela de cozinha e fila de pedidos no operação.',
      'Verifique se há pico de pedidos ou problema de rede no local.',
    ],
  },

  // ---- TAP-209: alertas da operação (regras em backend/scripts/obs/kibana-alerts.ts) ----
  // Uma entrada -prd vale também para a regra -dev de mesmo nome (resolveAlertCopy).
  'quiver-tap-ui-error-surge-prd': {
    title: 'Erros de tela para várias pessoas',
    severity: 'high',
    category: 'app',
    summary: 'Pelo menos 3 pessoas diferentes viram erro de rede, de servidor ou falha da tela em 10 minutos.',
    impact: 'Pode ser queda de rede no bar, API instável ou bug numa versão nova do app.',
    actions: [
      'Veja abaixo a empresa e a tela do erro mais recente.',
      'Se vários bares aparecem juntos, confira a saúde da API e o último deploy.',
      'Se é um bar só, provavelmente é a internet do local.',
    ],
  },
  'quiver-tap-login-recusado-prd': {
    title: 'Tentativas de login recusadas',
    severity: 'high',
    category: 'app',
    summary: '10 ou mais acessos recusados (401) no login ou nas telas internas em 10 minutos. O portal do cliente (QR code) fica de fora.',
    impact: 'Pode ser alguém da equipe sem conseguir entrar ou tentativa de adivinhar senha.',
    actions: [
      'Veja abaixo a empresa e o motivo dominante.',
      'Se forem muitos IPs ou e-mails diferentes, trate como tentativa de invasao e confira o fail2ban.',
    ],
  },
  'quiver-tap-backup-uploads-failed-prd': {
    title: 'Backup das imagens (uploads) falhou',
    severity: 'critical',
    category: 'infra',
    summary: 'O backup diario do volume de uploads (fotos de produtos e logos) terminou com erro nas últimas 26 horas.',
    impact: 'Sem backup recente, uma perda do disco apaga as imagens enviadas pelos bares.',
    actions: [
      'No VPS: tail -50 do log backup-uploads.log na pasta de logs do backup.',
      'Rode o backup de uploads de novo pelo painel Ops (schedules) ou manualmente.',
    ],
  },
  'quiver-tap-backup-uploads-missing-prd': {
    title: 'Backup das imagens (uploads) não rodou',
    severity: 'critical',
    category: 'infra',
    summary: 'Nenhum backup do volume de uploads terminou com sucesso nas últimas 26 horas.',
    impact: 'Sem backup recente, uma perda do disco apaga as imagens enviadas pelos bares.',
    actions: [
      'No painel Ops, confira se o agendamento quiver-tap-backup-uploads está ligado.',
      'Se está ligado, veja o log backup-uploads.log no VPS.',
    ],
  },
  'quiver-tap-backup-elastic-failed-prd': {
    title: 'Cópia dos snapshots do Elastic falhou',
    severity: 'high',
    category: 'infra',
    summary: 'A cópia diária dos snapshots do Elastic para o OneDrive terminou com erro nas últimas 26 horas.',
    impact: 'Os snapshots ficam só no disco do VPS: se ele se perder, a telemetria e o histórico de alertas vão junto.',
    actions: [
      'No VPS: tail -50 do log backup-elastic-snapshots.log na pasta de logs do backup.',
      'Se diz "encolheu demais", o repositório local perdeu arquivos: não force a cópia, investigue o Elastic antes.',
      'Rode de novo pelo painel Ops (schedules) depois de corrigir.',
    ],
  },
  'quiver-tap-backup-elastic-missing-prd': {
    title: 'Cópia dos snapshots do Elastic não rodou',
    severity: 'high',
    category: 'infra',
    summary: 'Nenhuma cópia dos snapshots do Elastic para o OneDrive terminou com sucesso nas últimas 26 horas.',
    impact: 'Os snapshots ficam só no disco do VPS: se ele se perder, a telemetria e o histórico de alertas vão junto.',
    actions: [
      'No painel Ops, confira se o agendamento quiver-tap-backup-elastic está ligado.',
      'Se está ligado, veja o log backup-elastic-snapshots.log no VPS.',
    ],
  },
  'quiver-tap-acao-5xx-prd': {
    title: 'Ação falhou no servidor',
    severity: 'critical',
    category: 'app',
    kind: 'event',
    summary: 'Uma ação do sistema deu erro interno (5xx) para quem estava usando.',
    impact: 'A pessoa não conseguiu concluir o que tentava fazer.',
    actions: [
      'No Kibana, abra a trilha funcional filtrando a ação e a empresa abaixo e veja o erro no log técnico pelo correlationId.',
      'Se repetir com várias pessoas, avalie rollback do último deploy.',
    ],
  },
  'quiver-tap-recusa-em-serie-prd': {
    title: 'Bug suspeito: mesma ação recusada várias vezes',
    severity: 'high',
    category: 'app',
    kind: 'event',
    summary: 'A mesma ação foi recusada 5 vezes ou mais, por 2 pessoas ou mais, em 15 minutos.',
    impact: 'Quando várias pessoas esbarram na mesma recusa, costuma ser regra errada ou bug, não erro de uso.',
    actions: [
      'Leia o motivo e o exemplo abaixo e reproduza no DEV.',
      'Fale com o bar se a recusa for de configuração (modulo desligado, permissao).',
    ],
  },
  'quiver-tap-bar-parado-prd': {
    title: 'Bar parado no horário de pico',
    severity: 'high',
    category: 'business',
    kind: 'event',
    summary: 'Um bar que trabalhou nesta mesma noite da semana passada está sem nenhuma ação da equipe há 45 minutos (entre 18h45 e 22h), e o caixa não foi fechado hoje.',
    impact: 'Pode ser internet do bar, app travado ou o bar fechado hoje.',
    actions: [
      'Ligue ou mande mensagem para o bar e pergunte se o sistema está funcionando.',
      'Se outros bares também pararam, o problema e da plataforma: confira a saúde da API.',
    ],
  },
  'quiver-tap-cozinha-atrasada-prd': {
    title: 'Cozinha ou bar atrasado',
    severity: 'high',
    category: 'business',
    summary: '3 ou mais pedidos levaram mais de 25 minutos para ficar prontos na última meia hora.',
    impact: 'Clientes esperando demais; pode ser pico de pedidos ou a tela da cozinha sem atualizar.',
    actions: [
      'Confira com o bar se a tela da cozinha/bar está atualizando.',
      'Se for pico, avise o dono para reforcar a equipe.',
    ],
  },
  'quiver-tap-caixa-movimento-prd': {
    title: 'Caixa aberto ou fechado',
    severity: 'info',
    category: 'business',
    kind: 'event',
    summary: 'Um bar abriu ou fechou o caixa.',
    impact: 'Informativo: mostra quem está operando agora.',
    actions: [],
  },
  'quiver-tap-caixa-esquecido-prd': {
    title: 'Caixa esquecido aberto',
    severity: 'medium',
    category: 'business',
    summary: 'Um caixa está aberto há mais de 16 horas.',
    impact: 'As vendas do dia seguinte entram no turno anterior e o fechamento fica errado.',
    actions: ['Avise o bar para fechar o caixa (ou faça o encerramento administrativo).'],
  },
  'quiver-tap-caixa-divergencia-prd': {
    title: 'Caixa fechado com diferença ou sem contagem',
    severity: 'medium',
    category: 'business',
    kind: 'event',
    summary: 'Um caixa foi fechado com diferença acima de R$ 50 entre o contado e o esperado, ou sem nenhum valor contado.',
    impact: 'Sem contagem, o fechamento não confere nada: a diferença mostrada é o valor esperado inteiro. Com diferença real, pode ser erro de contagem, pagamento lançado na forma errada ou falta de dinheiro.',
    actions: ['Confira com o bar o fechamento e os movimentos do caixa; se foi fechado sem contar, peça a contagem e o ajuste.'],
  },
  'quiver-tap-trilha-parou-prd': {
    title: 'Trilha funcional parou',
    severity: 'high',
    category: 'infra',
    summary: 'A API recebeu escritas (comandas, vendas, caixa) nos últimos 30 minutos, mas nenhuma virou registro na trilha funcional.',
    impact: 'Os dashboards e os alertas da operação ficam cegos até a trilha voltar.',
    actions: [
      'Confira se o collector (quiver-edot-collector-prd) está de pé e sem erro.',
      'Confira se FUNCTIONAL_TRAIL=1 continua no ambiente da API.',
    ],
  },
  'quiver-tap-cpu-alta-prd': {
    title: 'CPU do servidor alta',
    severity: 'high',
    category: 'infra',
    summary: 'O processador do VPS ficou acima de 85% em média por 10 minutos.',
    impact: 'O sistema fica lento para todos os bares.',
    actions: [
      'No VPS: docker stats --no-stream e top para ver quem está consumindo.',
      'Se for o Elasticsearch ou um build, espere terminar; se for a API, veja os logs.',
    ],
  },
  'quiver-tap-memoria-alta-prd': {
    title: 'Memória do servidor alta',
    severity: 'high',
    category: 'infra',
    summary: 'A memória em uso no VPS (sem contar cache) ficou acima de 90% em média por 10 minutos.',
    impact: 'Risco de o sistema matar containers por falta de memória (OOM).',
    actions: ['No VPS: docker stats --no-stream e free -m para ver quem está consumindo.'],
  },
  'quiver-tap-rede-alta-prd': {
    title: 'Trafego de rede alto no servidor',
    severity: 'high',
    category: 'infra',
    summary: 'A entrada ou a saida de rede do VPS ficou acima de 50 Mbit/s em média por 10 minutos.',
    impact: 'Pode ser ataque, robo baixando dados ou backup grande. O normal do sistema e muito menor.',
    actions: [
      'Veja no nginx (access.log) quais IPs e rotas concentram o trafego.',
      'Se for ataque, ative o modo de ataque da Cloudflare.',
    ],
  },
  'quiver-tap-monitoramento-ativo-prd': {
    title: 'Monitoramento ativo',
    severity: 'info',
    category: 'infra',
    kind: 'heartbeat',
    summary: 'Batimento do monitoramento: o Kibana está avaliando as regras.',
    impact: 'Informativo.',
    actions: [],
  },
};

function normalizeRuleName(ruleName?: string): string | undefined {
  if (!ruleName?.trim()) return undefined;
  return ruleName.trim().toLowerCase();
}

const OPERATIONAL_RULE_KEYS = new Set([
  'quiver-tap-transacao-failure-prd',
  'quiver-tap-transacao-failure-dev',
  'quiver-tap-ui-error-prd',
  'quiver-tap-ui-error-dev',
  'quiver-tap-ui-negocio-prd',
  'quiver-tap-ui-negocio-dev',
  'quiver-tap-5xx-rate-prd',
  'quiver-tap-5xx-rate-dev',
  'quiver-tap-401-surge-prd',
  'quiver-tap-401-surge-dev',
]);

/** Alertas de negocio (empresa, usuario, operacao) vs infra/SLO comuns a todas as empresas. */
export function isOperationalAlertRule(ruleName?: string): boolean {
  const key = normalizeRuleName(ruleName);
  if (!key) return false;
  if (OPERATIONAL_RULE_KEYS.has(key)) return true;
  return (
    key.includes('transacao-failure') ||
    key.includes('ui-error') ||
    key.includes('ui-negocio') ||
    key.includes('5xx-rate') ||
    key.includes('401-surge') ||
    key.includes('login-recusado')
  );
}

/** Kibana es-query boilerplate — hide from Telegram body (TAP-188). */
export function isDocumentCountReason(text?: string): boolean {
  if (!text?.trim()) return false;
  return /document count is \d+/i.test(text);
}

export function isInfraAlertRule(ruleName?: string): boolean {
  const copy = resolveAlertCopy(ruleName);
  return copy.category === 'infra' || copy.category === 'slo';
}

/** Entrada própria da regra ou, para uma regra -dev sem entrada, a da -prd de mesmo nome. */
function findRuleCopy(key: string): AlertCopy | undefined {
  return RULE_COPY[key] ?? (key.endsWith('-dev') ? RULE_COPY[key.replace(/-dev$/, '-prd')] : undefined);
}

/** true quando a regra tem texto próprio no catálogo (o guard test exige isso de toda regra). */
export function hasExplicitAlertCopy(ruleName?: string): boolean {
  const key = normalizeRuleName(ruleName);
  return Boolean(key && findRuleCopy(key));
}

export function resolveAlertCopy(ruleName?: string): AlertCopy {
  const key = normalizeRuleName(ruleName);
  if (!key) return DEFAULT_COPY;
  return findRuleCopy(key) ?? {
    ...DEFAULT_COPY,
    title: humanizeRuleId(key),
  };
}

function humanizeRuleId(ruleId: string): string {
  const withoutPrefix = ruleId.replace(/^quiver-tap-/, '').replace(/-/g, ' ');
  return withoutPrefix.charAt(0).toUpperCase() + withoutPrefix.slice(1);
}

export function resolveEnvironmentLabel(ruleName?: string): string {
  const key = normalizeRuleName(ruleName) ?? '';
  if (key.includes('-prd') || key.includes('prod')) return 'Produção';
  if (key.includes('-dev')) return 'Desenvolvimento';
  return 'Ambiente não identificado';
}

export function formatAlertStateLabel(alertState?: string): {
  label: string;
  isRecovered: boolean;
  headlinePrefix: string;
} {
  const raw = (alertState ?? 'active').trim().toLowerCase();
  if (raw === 'recovered' || raw === 'ok' || raw === 'resolved') {
    return {
      label: 'Recuperado — voltou ao normal',
      isRecovered: true,
      headlinePrefix: 'OK',
    };
  }
  if (raw === 'active' || raw === 'alert' || raw === 'firing') {
    return {
      label: 'Ativo — problema em andamento',
      isRecovered: false,
      headlinePrefix: 'ALERTA',
    };
  }
  return {
    label: raw,
    isRecovered: false,
    headlinePrefix: 'ALERTA',
  };
}

function severityEmoji(severity: AlertSeverity, isRecovered: boolean): string {
  if (isRecovered) return '✅';
  if (severity === 'critical') return '🚨';
  if (severity === 'high') return '⚠️';
  return 'ℹ️';
}

function pickTimestamp(payload: KibanaAlertPayload): string | undefined {
  const raw = payload.raw;
  if (!raw || typeof raw !== 'object') return undefined;
  const ts = (raw as Record<string, unknown>)['@timestamp'];
  return typeof ts === 'string' && ts.trim() ? ts.trim() : undefined;
}

function formatTimestampBr(iso?: string): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date
    .toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    .replace(',', '');
}

export function buildObservabilityAlertSections(payload: KibanaAlertPayload): {
  headline: string;
  stateLabel: string;
  environment: string;
  summary: string;
  impact: string;
  actions: string[];
  technicalReason?: string;
  ruleId?: string;
  timestampBr?: string;
  viewInAppUrl?: string;
  isRecovered: boolean;
} {
  const copy = resolveAlertCopy(payload.ruleName);
  const state = formatAlertStateLabel(payload.alertState);
  const emoji = severityEmoji(copy.severity, state.isRecovered);
  const env = resolveEnvironmentLabel(payload.ruleName);

  const headline = state.isRecovered
    ? `${emoji} ${state.headlinePrefix} — ${copy.title}`
    : `${emoji} ${state.headlinePrefix} — ${copy.title}`;

  const rawReason = payload.reason?.trim() || undefined;
  const technicalReason =
    rawReason && !isDocumentCountReason(rawReason) ? rawReason : undefined;

  const isAvailability =
    (normalizeRuleName(payload.ruleName) ?? '').includes('api-ready-down') ||
    (normalizeRuleName(payload.ruleName) ?? '').includes('public-ready-down');

  const recoveredSummary = state.isRecovered
    ? isAvailability
      ? 'O endpoint voltou a responder OK. Se a queda durou cerca de 1 minuto e houve deploy recente, e provavel blip de publicação (recreate do container) — confira o Actions/ops-panel se quiser fechar a causa.'
      : 'O monitoramento indica que a condição normalizou. Vale conferir se tudo voltou ao esperado.'
    : copy.summary;

  const recoveredActions = state.isRecovered
    ? isAvailability
      ? [
          'Nenhuma ação urgente se já recuperou.',
          'Se repetir fora de janela de deploy, investigue logs da API no VPS.',
        ]
      : ['Nenhuma ação urgente. Opcional: confira o dashboard no Kibana para confirmar estabilidade.']
    : copy.actions;

  return {
    headline,
    stateLabel: state.label,
    environment: env,
    summary: recoveredSummary,
    impact: state.isRecovered
      ? isAvailability
        ? 'Impacto deve ter cessado. Quedas curtas após deploy são esperadas sem zero-downtime.'
        : 'O impacto deve ter cessado. Monitore por alguns minutos.'
      : copy.impact,
    actions: recoveredActions,
    technicalReason,
    ruleId: payload.ruleName,
    timestampBr: formatTimestampBr(pickTimestamp(payload)),
    viewInAppUrl: payload.viewInAppUrl?.trim() || undefined,
    isRecovered: state.isRecovered,
  };
}
