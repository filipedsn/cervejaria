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
  summary: 'O monitoramento detectou uma condicao fora do normal.',
  impact: 'Pode afetar o uso do Quiver Tap ate a causa ser verificada.',
  actions: [
    'Abra o ops-panel (npm run ops:open) e confira o status de producao.',
    'No Kibana (Discover), filtre service.name e log.level=error na janela do alerta.',
  ],
};

const RULE_COPY: Record<string, AlertCopy> = {
  'quiver-tap-5xx-rate-prd': {
    title: 'Erros no servidor (producao)',
    severity: 'critical',
    category: 'app',
    summary:
      'A API de producao respondeu com erro 5xx (falha interna) mais vezes do que o limite em 15 minutos.',
    impact:
      'Operacoes podem falhar para a equipe e clientes: comandas, pagamentos, ranking e operacao.',
    actions: [
      'Abra o ops-panel (npm run ops:open) e confira se a API de producao esta no ar.',
      'No Kibana, filtre service.name=quiver-tap-api e log.level=error e veja o erro mais recente.',
      'Se comecou apos um deploy, avalie rollback no ops-panel.',
    ],
  },
  'quiver-tap-ui-error-prd': {
    title: 'Erro de tela no app (producao)',
    severity: 'high',
    category: 'app',
    summary:
      'O frontend registrou erro de interface (ui.error) — algo quebrou na experiencia do usuario.',
    impact:
      'Usuarios podem ver tela em branco, acao que nao responde ou mensagem de erro no navegador.',
    actions: [
      'Leia o cenario do alerta (quem, comanda, o que tentou).',
      'No Kibana, filtre por ui.error e veja a rota e a mensagem.',
      'Se for apos deploy, confira o console do navegador e o manifest do frontend.',
    ],
  },
  'quiver-tap-ui-error-dev': {
    title: 'Erro de tela no app (DEV)',
    severity: 'high',
    category: 'app',
    summary: 'O frontend DEV registrou erro de interface (ui.error).',
    impact: 'Fluxo de teste no DEV pode estar quebrado na tela indicada.',
    actions: [
      'Leia o cenario do alerta.',
      'No Kibana DEV, filtre por ui.error.',
    ],
  },
  'quiver-tap-ui-negocio-prd': {
    title: 'Aviso de operacao (producao)',
    severity: 'medium',
    category: 'app',
    summary:
      'Erro de negocio tratado na UI (estoque, comanda fechada, validacao, etc.) — o usuario viu a mensagem.',
    impact:
      'A operacao nao concluiu o que tentava; em geral nao e queda do sistema.',
    actions: [
      'Leia o cenario (atendente, comanda, cliente, o que tentou e a mensagem).',
      'Se for recorrente no mesmo produto/estoque, ajuste cadastro ou estoque no app.',
    ],
  },
  'quiver-tap-ui-negocio-dev': {
    title: 'Aviso de operacao (DEV)',
    severity: 'medium',
    category: 'app',
    summary: 'Erro de negocio tratado na UI no DEV (validation/api_client).',
    impact: 'Fluxo de teste encontrou regra de negocio; normalmente esperado.',
    actions: ['Leia o cenario do alerta no Telegram/Kibana DEV.'],
  },
  'quiver-tap-transacao-failure-prd': {
    title: 'Falha em operacao de negocio',
    severity: 'critical',
    category: 'app',
    summary:
      'Uma acao importante (fechar comanda, pagamento, estoque, etc.) falhou de forma registrada como transacao.',
    impact:
      'Dados podem ficar inconsistentes ou a operacao nao concluir para o cliente.',
    actions: [
      'Identifique qual operacao falhou no motivo tecnico abaixo.',
      'Verifique no app se a comanda/pedido ficou em estado estranho.',
      'Consulte os logs de auditoria no Kibana pela acao (event.action).',
    ],
  },
  'quiver-tap-401-surge-prd': {
    title: 'Pico de acesso nao autorizado',
    severity: 'medium',
    category: 'app',
    summary: 'Pico de respostas HTTP 401 — veja empresa, usuario e cenario no enriquecimento.',
    impact:
      'Quem tentava a operacao pode precisar se identificar de novo; nao indica necessariamente ataque.',
    actions: [
      'Leia o cenario do alerta (empresa, funcionalidade e motivo da API).',
      'Se persistir sem explicacao de sessao/comanda, verifique IPs e rotas no Kibana.',
    ],
  },
  'quiver-tap-401-surge-dev': {
    title: 'Pico de acesso nao autorizado (DEV)',
    severity: 'medium',
    category: 'app',
    summary: 'Pico de respostas HTTP 401 no DEV — veja empresa, usuario e cenario no enriquecimento.',
    impact:
      'Quem tentava a operacao pode precisar se identificar de novo; nao indica necessariamente ataque.',
    actions: [
      'Leia o cenario do alerta (empresa, funcionalidade e motivo da API).',
      'Se persistir sem explicacao de sessao/comanda, verifique IPs e rotas no Kibana.',
    ],
  },
  'quiver-tap-api-ready-down-prd': {
    title: 'API de producao fora do ar',
    severity: 'critical',
    category: 'infra',
    summary:
      'O health check /api/ready na porta 3001 falhou em 3 checagens seguidas (cerca de 2 minutos). Uma falha isolada no restart do deploy nao dispara.',
    impact:
      'O Quiver Tap em producao fica indisponivel — ninguem consegue usar o sistema.',
    actions: [
      'Abra o ops-panel (npm run ops:open) e confira o estado de producao.',
      'No VPS (via Tailscale): docker ps e docker logs --tail 200 cervejaria-api.',
      'Se nao voltar sozinha, docker restart cervejaria-api; se comecou apos deploy, rollback pelo ops-panel.',
    ],
  },
  'quiver-tap-public-ready-down-prd': {
    title: 'Site publico inacessivel',
    severity: 'critical',
    category: 'infra',
    summary:
      'O endereco publico (tap.quivercloud.com.br/api/ready) falhou em 3 checagens seguidas (cerca de 2 minutos).',
    impact:
      'Clientes e equipe nao conseguem abrir o app pela internet.',
    actions: [
      'Se o alerta de API (porta 3001) tambem disparou, o problema e a aplicacao; senao, e nginx ou Cloudflare.',
      'No VPS (via Tailscale): systemctl status nginx e curl http://127.0.0.1:3001/api/ready.',
      'Confira o status da Cloudflare e se a faixa de IP da borda continua liberada no firewall da Hostinger.',
    ],
  },
  'quiver-tap-public-ready-down-dev': {
    title: 'Ambiente de desenvolvimento inacessivel',
    severity: 'medium',
    category: 'infra',
    summary: 'O monitoramento nao conseguiu validar o ambiente de desenvolvimento.',
    impact: 'Afeta testes locais e tapdev — nao impacta clientes em producao.',
    actions: ['Rode npm run dev:status e reinicie com npm run dev:start se necessario.'],
  },
  'quiver-tap-postgres-tcp-down-prd': {
    title: 'Banco de dados de producao inacessivel',
    severity: 'critical',
    category: 'infra',
    summary: 'O PostgreSQL de producao nao aceitou conexao TCP no monitoramento.',
    impact: 'A API nao consegue ler nem gravar dados — o sistema para de funcionar.',
    actions: [
      'Verifique se o container cervejaria-db esta rodando (docker ps).',
      'No VPS: docker logs --tail 200 cervejaria-db; no Kibana, erros de conexao Prisma da API.',
      'Nao faca deploy ate o banco voltar.',
    ],
  },
  'quiver-tap-postgres-tcp-down-dev': {
    title: 'Banco de desenvolvimento inacessivel',
    severity: 'high',
    category: 'infra',
    summary: 'O PostgreSQL de desenvolvimento nao respondeu no monitoramento.',
    impact: 'Desenvolvimento e testes locais ficam bloqueados.',
    actions: ['Suba o Docker do banco dev e rode npm run dev:status.'],
  },
  'quiver-tap-es-cluster-not-green': {
    title: 'Elasticsearch com problema',
    severity: 'high',
    category: 'infra',
    summary:
      'O cluster Elasticsearch nao esta verde — indices podem estar amarelos ou vermelhos.',
    impact:
      'Logs, metricas e alertas podem atrasar ou falhar; o app pode continuar rodando.',
    actions: [
      'Rode npm run obs:kibana e confira saude do cluster.',
      'Em single-node, npm run obs:fix-es-replicas pode resolver replicas.',
    ],
  },
  'quiver-tap-telemetry-gap-prd': {
    title: 'Lacuna de telemetria (producao)',
    severity: 'medium',
    category: 'infra',
    summary:
      'Parou de chegar telemetria da API de producao no Elasticsearch por um periodo.',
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
    impact: 'Afeta apenas observabilidade de dev, nao clientes.',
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
      'Veja metricas de CPU e event loop no dashboard de infra no Kibana.',
      'Se nao houver deploy recente, considere docker restart cervejaria-api no VPS.',
    ],
  },
  'quiver-tap-eventloop-high-dev': {
    title: 'API dev lenta (event loop)',
    severity: 'medium',
    category: 'infra',
    summary: 'Event loop alto no ambiente de desenvolvimento.',
    impact: 'Desenvolvimento fica lento; nao afeta producao.',
    actions: ['Reinicie o dev e investigue queries ou loops no codigo em teste.'],
  },
  'quiver-tap-disk-high-prd': {
    title: 'Disco do servidor quase cheio',
    severity: 'high',
    category: 'infra',
    summary: 'O uso de disco do VPS de producao passou do limite configurado.',
    impact: 'Banco, backups e logs podem parar de gravar; a API pode falhar.',
    actions: [
      'No VPS: df -h e docker system df para ver o que cresceu.',
      'Confira backups locais antigos e a retencao dos indices no Elasticsearch.',
    ],
  },
  'quiver-tap-container-restart-prd': {
    title: 'Container reiniciou ou ficou doente',
    severity: 'high',
    category: 'infra',
    summary: 'Um container do VPS reiniciou, foi morto por falta de memoria, ficou unhealthy ou parou.',
    impact: 'O servico afetado pode ter ficado fora do ar por alguns segundos ou continuar fora.',
    actions: [
      'No VPS: docker ps -a e docker logs --tail 200 do container citado no motivo.',
      'Se foi OOM, confira memoria do host (free -h) e limites do container.',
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
    impact: 'Indica varredura ou ataque; o SSH publico deveria estar fechado no firewall.',
    actions: [
      'Confirme no painel da Hostinger que a porta 22 segue fechada para a internet.',
      'No Kibana, veja source.address nos logs ssh_auth.',
    ],
  },
  'quiver-tap-ssh-login-prd': {
    title: 'Login SSH no servidor de producao',
    severity: 'medium',
    category: 'infra',
    summary: 'Alguem entrou no VPS por SSH.',
    impact: 'Esperado se foi voce (via Tailscale); inesperado indica acesso indevido.',
    actions: ['Se nao foi voce, troque as chaves SSH e revise o Tailscale imediatamente.'],
  },
  'quiver-tap-backup-failed-prd': {
    title: 'Backup do banco falhou',
    severity: 'critical',
    category: 'infra',
    summary: 'O backup diario do PostgreSQL de producao terminou com erro.',
    impact: 'Sem backup recente, uma perda de dados nao teria como ser recuperada ate o ultimo dump bom.',
    actions: [
      'No VPS: tail -n 50 /opt/quiver-tap/backups/logs/backup-postgres.log.',
      'Rode o backup manualmente (deploy/tap-quiver/backup-postgres.sh) depois de corrigir a causa.',
    ],
  },
  'quiver-tap-backup-missing-prd': {
    title: 'Backup do banco nao rodou',
    severity: 'critical',
    category: 'infra',
    summary: 'Nenhum backup do PostgreSQL de producao terminou com sucesso nas ultimas 26 horas.',
    impact: 'O cron pode ter parado; a protecao contra perda de dados esta vencendo.',
    actions: [
      'No VPS: confira /etc/cron.d e o log do backup em /opt/quiver-tap/backups/logs.',
      'Rode o backup manualmente e confirme a copia off-site.',
    ],
  },
  'quiver-tap-api-latency-p95-prd': {
    title: 'API lenta (producao)',
    severity: 'high',
    category: 'app',
    summary:
      'O p95 das requisicoes da API passou de 1 segundo nos ultimos 15 minutos (normal: abaixo de 60 ms).',
    impact: 'Caixa, comandas e cozinha respondem devagar; a equipe sente travamento no atendimento.',
    actions: [
      'Abra o ops-panel (npm run ops:open) e confira CPU, memoria e disco do VPS.',
      'No Kibana, abra traces-*.otel-prd ordenado por duration e veja quais url.path estao lentos.',
      'Se comecou apos um deploy, avalie rollback no ops-panel.',
    ],
  },
  'quiver-tap-analyst-heartbeat-missing-prd': {
    title: 'Analista sem sinal',
    severity: 'medium',
    category: 'infra',
    summary: 'O Support Analyst (conteiner no VPS) nao manda batimento ha mais de 15 minutos.',
    impact:
      'A vigilancia complementar do analista esta fora (conteiner parado, travado ou sem acesso ao Elastic); Kibana e o monitor externo seguem ativos.',
    actions: [
      'No VPS: docker ps --filter name=quiver-tap-support-analyst e docker logs --tail 50 quiver-tap-support-analyst.',
      'Se o conteiner sumiu, publique de novo pela esteira ou rode docker compose up -d support-analyst em /opt/quiver-tap/deploy/tap-quiver.',
    ],
  },
  'quiver-tap-slo-availability-burn-prd': {
    title: 'Meta de disponibilidade em risco (SLO)',
    severity: 'high',
    category: 'slo',
    summary:
      'A taxa de erro esta consumindo o orcamento de disponibilidade mais rapido que o normal.',
    impact:
      'Indicador de saude geral — pode preceder indisponibilidade se nao for tratado.',
    actions: [
      'Abra o dashboard SLO no Kibana e veja qual servico puxou o burn rate.',
      'Priorize alertas especificos (5xx, API down) que dispararam na mesma janela.',
    ],
  },
  'quiver-tap-slo-transacao-failure-rate-prd': {
    title: 'Meta de transacoes em risco (SLO)',
    severity: 'high',
    category: 'slo',
    summary: 'Falhas de transacao de negocio estao acima do aceitavel na janela do SLO.',
    impact: 'Operacoes criticas (pagamento, fechamento) podem estar falhando com frequencia.',
    actions: [
      'Confira o alerta quiver-tap-transacao-failure-prd para detalhes acionaveis.',
      'Revise comandas recentes com erro no app.',
    ],
  },
  'quiver-tap-slo-cozinha-slow-prd': {
    title: 'Cozinha lenta (SLO)',
    severity: 'medium',
    category: 'slo',
    summary: 'Pedidos estao demorando mais que o esperado para sair da fila da cozinha.',
    impact: 'Clientes esperam mais; operacao do operacao fica prejudicada.',
    actions: [
      'Confira a tela de cozinha e fila de pedidos no operacao.',
      'Verifique se ha pico de pedidos ou problema de rede no local.',
    ],
  },

  // ---- TAP-209: alertas da operação (regras em backend/scripts/obs/kibana-alerts.ts) ----
  // Uma entrada -prd vale também para a regra -dev de mesmo nome (resolveAlertCopy).
  'quiver-tap-ui-error-surge-prd': {
    title: 'Erros de tela para varias pessoas',
    severity: 'high',
    category: 'app',
    summary: 'Pelo menos 3 pessoas diferentes viram erro de rede, de servidor ou falha da tela em 10 minutos.',
    impact: 'Pode ser queda de rede no bar, API instavel ou bug numa versao nova do app.',
    actions: [
      'Veja abaixo a empresa e a tela do erro mais recente.',
      'Se varios bares aparecem juntos, confira a saude da API e o ultimo deploy.',
      'Se e um bar so, provavelmente e a internet do local.',
    ],
  },
  'quiver-tap-login-recusado-prd': {
    title: 'Tentativas de login recusadas',
    severity: 'high',
    category: 'app',
    summary: '10 ou mais acessos recusados (401) no login ou nas telas internas em 10 minutos. O portal do cliente (QR code) fica de fora.',
    impact: 'Pode ser alguem da equipe sem conseguir entrar ou tentativa de adivinhar senha.',
    actions: [
      'Veja abaixo a empresa e o motivo dominante.',
      'Se forem muitos IPs ou e-mails diferentes, trate como tentativa de invasao e confira o fail2ban.',
    ],
  },
  'quiver-tap-backup-uploads-failed-prd': {
    title: 'Backup das imagens (uploads) falhou',
    severity: 'critical',
    category: 'infra',
    summary: 'O backup diario do volume de uploads (fotos de produtos e logos) terminou com erro nas ultimas 26 horas.',
    impact: 'Sem backup recente, uma perda do disco apaga as imagens enviadas pelos bares.',
    actions: [
      'No VPS: tail -50 do log backup-uploads.log na pasta de logs do backup.',
      'Rode o backup de uploads de novo pelo painel Ops (schedules) ou manualmente.',
    ],
  },
  'quiver-tap-backup-uploads-missing-prd': {
    title: 'Backup das imagens (uploads) nao rodou',
    severity: 'critical',
    category: 'infra',
    summary: 'Nenhum backup do volume de uploads terminou com sucesso nas ultimas 26 horas.',
    impact: 'Sem backup recente, uma perda do disco apaga as imagens enviadas pelos bares.',
    actions: [
      'No painel Ops, confira se o agendamento quiver-tap-backup-uploads esta ligado.',
      'Se esta ligado, veja o log backup-uploads.log no VPS.',
    ],
  },
  'quiver-tap-acao-5xx-prd': {
    title: 'Acao falhou no servidor',
    severity: 'critical',
    category: 'app',
    kind: 'event',
    summary: 'Uma acao do sistema deu erro interno (5xx) para quem estava usando.',
    impact: 'A pessoa nao conseguiu concluir o que tentava fazer.',
    actions: [
      'No Kibana, abra a trilha funcional filtrando a acao e a empresa abaixo e veja o erro no log tecnico pelo correlationId.',
      'Se repetir com varias pessoas, avalie rollback do ultimo deploy.',
    ],
  },
  'quiver-tap-recusa-em-serie-prd': {
    title: 'Bug suspeito: mesma acao recusada varias vezes',
    severity: 'high',
    category: 'app',
    kind: 'event',
    summary: 'A mesma acao foi recusada 5 vezes ou mais, por 2 pessoas ou mais, em 15 minutos.',
    impact: 'Quando varias pessoas esbarram na mesma recusa, costuma ser regra errada ou bug, nao erro de uso.',
    actions: [
      'Leia o motivo e o exemplo abaixo e reproduza no DEV.',
      'Fale com o bar se a recusa for de configuracao (modulo desligado, permissao).',
    ],
  },
  'quiver-tap-bar-parado-prd': {
    title: 'Bar parado no horario de pico',
    severity: 'high',
    category: 'business',
    kind: 'event',
    summary: 'Um bar que costuma operar neste dia nao registrou nenhuma acao nos ultimos 45 minutos (entre 18h45 e 22h).',
    impact: 'Pode ser internet do bar, app travado ou o bar fechado hoje.',
    actions: [
      'Ligue ou mande mensagem para o bar e pergunte se o sistema esta funcionando.',
      'Se outros bares tambem pararam, o problema e da plataforma: confira a saude da API.',
    ],
  },
  'quiver-tap-cozinha-atrasada-prd': {
    title: 'Cozinha ou bar atrasado',
    severity: 'high',
    category: 'business',
    summary: '3 ou mais pedidos levaram mais de 25 minutos para ficar prontos na ultima meia hora.',
    impact: 'Clientes esperando demais; pode ser pico de pedidos ou a tela da cozinha sem atualizar.',
    actions: [
      'Confira com o bar se a tela da cozinha/bar esta atualizando.',
      'Se for pico, avise o dono para reforcar a equipe.',
    ],
  },
  'quiver-tap-caixa-movimento-prd': {
    title: 'Caixa aberto ou fechado',
    severity: 'info',
    category: 'business',
    kind: 'event',
    summary: 'Um bar abriu ou fechou o caixa.',
    impact: 'Informativo: mostra quem esta operando agora.',
    actions: [],
  },
  'quiver-tap-caixa-esquecido-prd': {
    title: 'Caixa esquecido aberto',
    severity: 'medium',
    category: 'business',
    summary: 'Um caixa esta aberto ha mais de 16 horas.',
    impact: 'As vendas do dia seguinte entram no turno anterior e o fechamento fica errado.',
    actions: ['Avise o bar para fechar o caixa (ou faca o encerramento administrativo).'],
  },
  'quiver-tap-caixa-divergencia-prd': {
    title: 'Caixa fechado com diferenca',
    severity: 'medium',
    category: 'business',
    kind: 'event',
    summary: 'Um caixa foi fechado com diferenca acima de R$ 50 entre o contado e o esperado.',
    impact: 'Pode ser erro de contagem, pagamento lancado na forma errada ou falta de dinheiro.',
    actions: ['Confira com o bar o fechamento e os movimentos do caixa.'],
  },
  'quiver-tap-trilha-parou-prd': {
    title: 'Trilha funcional parou',
    severity: 'high',
    category: 'infra',
    summary: 'A API recebeu chamadas nos ultimos 30 minutos, mas nenhuma acao foi registrada na trilha funcional.',
    impact: 'Os dashboards e os alertas da operacao ficam cegos ate a trilha voltar.',
    actions: [
      'Confira se o collector (quiver-edot-collector-prd) esta de pe e sem erro.',
      'Confira se FUNCTIONAL_TRAIL=1 continua no ambiente da API.',
    ],
  },
  'quiver-tap-cpu-alta-prd': {
    title: 'CPU do servidor alta',
    severity: 'high',
    category: 'infra',
    summary: 'O processador do VPS ficou acima de 85% em media por 10 minutos.',
    impact: 'O sistema fica lento para todos os bares.',
    actions: [
      'No VPS: docker stats --no-stream e top para ver quem esta consumindo.',
      'Se for o Elasticsearch ou um build, espere terminar; se for a API, veja os logs.',
    ],
  },
  'quiver-tap-memoria-alta-prd': {
    title: 'Memoria do servidor alta',
    severity: 'high',
    category: 'infra',
    summary: 'A memoria em uso no VPS (sem contar cache) ficou acima de 90% em media por 10 minutos.',
    impact: 'Risco de o sistema matar containers por falta de memoria (OOM).',
    actions: ['No VPS: docker stats --no-stream e free -m para ver quem esta consumindo.'],
  },
  'quiver-tap-rede-alta-prd': {
    title: 'Trafego de rede alto no servidor',
    severity: 'high',
    category: 'infra',
    summary: 'A entrada ou a saida de rede do VPS ficou acima de 50 Mbit/s em media por 10 minutos.',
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
    summary: 'Batimento do monitoramento: o Kibana esta avaliando as regras.',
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
  if (key.includes('-prd') || key.includes('prod')) return 'Producao';
  if (key.includes('-dev')) return 'Desenvolvimento';
  return 'Ambiente nao identificado';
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
  return date.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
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
      ? 'O endpoint voltou a responder OK. Se a queda durou cerca de 1 minuto e houve deploy recente, e provavel blip de publicacao (recreate do container) — confira o Actions/ops-panel se quiser fechar a causa.'
      : 'O monitoramento indica que a condicao normalizou. Vale conferir se tudo voltou ao esperado.'
    : copy.summary;

  const recoveredActions = state.isRecovered
    ? isAvailability
      ? [
          'Nenhuma acao urgente se ja recuperou.',
          'Se repetir fora de janela de deploy, investigue logs da API no VPS.',
        ]
      : ['Nenhuma acao urgente. Opcional: confira o dashboard no Kibana para confirmar estabilidade.']
    : copy.actions;

  return {
    headline,
    stateLabel: state.label,
    environment: env,
    summary: recoveredSummary,
    impact: state.isRecovered
      ? isAvailability
        ? 'Impacto deve ter cessado. Quedas curtas apos deploy sao esperadas sem zero-downtime.'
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
