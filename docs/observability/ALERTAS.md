# Alertas do Kibana → Telegram (TAP-209)

Catálogo único: `backend/scripts/obs/kibana-alerts.ts`. Textos do Telegram: `backend/src/lib/observability-alert-copy.ts`.
O teste `backend/scripts/obs/kibana-alerts.test.ts` falha se alguma regra não tiver texto próprio ou a ação que leva ao Telegram.

**Uma fonte por fato.** Cada fato chega ao Telegram por um único caminho. O Kibana avisa o que está nos dados (aplicação, VPS, caixa, segurança).
O Support Analyst (`[VIGIA]`) só avisa quando o próprio caminho dos alertas falha (Elastic fora, credencial recusada, poller parado).
A tabela completa, com as variáveis que garantem isso, está em [FONTES-DE-AVISO.md](FONTES-DE-AVISO.md).

Caminho: regra `.es-query` → conector `.index` `quiver-tap-alert-index` → índice de eventos
(`quiver-tap-alert-events` em PRD, `quiver-tap-alert-events-dev` no DEV) → `quiver-tap-alert-poller` → Telegram.

## O que é vigiado

| Tema | Regra | Dispara quando |
|---|---|---|
| Aplicação no ar | `api-ready-down`, `public-ready-down` | 5 checagens seguidas de `/api/ready` falhando (~5 min; o restart do deploy não dispara). `public-ready-down` só dispara com a API respondendo: se a API caiu, quem avisa é `api-ready-down` |
| VPS | `cpu-alta`, `memoria-alta`, `disk-high`, `rede-alta` | CPU > 85% ou memória > 90% por 10 min; disco cheio; rede > 50 Mbit/s (entrada ou saída) por 10 min |
| Banco | `postgres-tcp-down` | Postgres não responde |
| Erro técnico | `acao-5xx`, `5xx-rate`, `nginx-5xx-surge`, `api-latency-p95`, `eventloop-high`, `container-restart` | Ação de negócio com erro no servidor (com empresa e ação), taxa de 5xx, lentidão, reinício |
| Erro funcional | `recusa-em-serie`, `transacao-failure`, `ui-error-surge` | ≥5 recusas da mesma ação em 15 min, por ≥2 pessoas; erros de tela de ≥3 pessoas |
| Operação | `caixa-movimento`, `caixa-esquecido`, `caixa-divergencia`, `cozinha-atrasada`, `bar-parado` | Abertura/fechamento de caixa sem problema (aviso informativo); caixa aberto > 16 h; caixa fechado com diferença > R$ 50 **ou sem contagem** (nada contado); ≥3 pedidos > 25 min; bar sem ação da equipe há 45 min entre 18h45 e 22h, se trabalhou na mesma noite da semana passada (≥20 ações) e não fechou o caixa hoje (o portal do cliente não conta). Um fechamento gera uma mensagem só: ou o aviso informativo, ou o de diferença |
| Segurança | `login-recusado`, `ssh-bruteforce`, `ssh-login` | ≥10 logins recusados em 10 min (fora do portal público); SSH |
| Backup | `backup-failed/missing`, `backup-uploads-failed/missing`, `backup-elastic-failed/missing` | Falha ou ausência em 26 h, por job (Postgres, uploads, cópia dos snapshots do Elastic) |
| Monitoramento | `telemetry-gap`, `trilha-parou`, `analyst-heartbeat-missing`, `monitoramento-ativo` | Telemetria parada; ≥5 escritas na API em 30 min sem documento na trilha (leituras e `/api/audit` não contam); batimento de hora em hora |

Recusas isoladas não viram alerta: entram no resumo diário.
"Recuperado" só é enviado para alertas crítico/alto que não sejam eventos pontuais.

**Resumo diário:** às 9h (Brasília) o poller manda "Resumo das últimas 24h": problemas (alertas) separados dos avisos (caixa, informativos),
e por empresa só as ações que mudam algo (comandas, vendas, caixa). As consultas automáticas das telas aparecem numa linha à parte.
Se o batimento do Kibana sumir por mais de 3 h, o poller avisa que as regras pararam de rodar.

## Aplicar

Em `backend/`:

```
node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/kibana-alerts-apply.ts dev
node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/kibana-alerts-apply.ts prd --check
node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/kibana-alerts-apply.ts prd --confirm-prd   # só com autorização
```

Ele garante o índice de eventos e o conector, mapeia os campos que as consultas leem, valida cada consulta ES|QL nos dados reais,
grava as regras com as ações, apaga as aposentadas e confere tudo lendo de volta.
`rede-alta` só é criada depois que existir `logs-host_net.otel-infra*`.

## Formato da mensagem

O prefixo diz o tipo: `[CAIXA]`, `[SEGURANÇA]`, `[NEGÓCIO]` (erros de tela), `[OPERAÇÃO]`, `[APLICAÇÃO]`, `[SAÚDE]` (infraestrutura e o próprio monitoramento)
e `[VIGIA]` (Support Analyst). Depois vêm o título, a hora em Brasília com o ambiente, "O que aconteceu" (com os números da regra),
"Impacto", "O que fazer" e o motivo técnico. Regra, estado e horário saem uma vez só. Valores em reais usam separador de milhar (R$ 2.367,00).
O "Normalizado" é uma linha com quanto tempo o problema durou; o poller guarda o início de cada alerta para calcular isso.

## Entrega no Telegram ("processado" não é "entregue")

O poller marca cada evento como `processed` e grava também **`delivery`**, que diz o que aconteceu com ele:

| `delivery` | Significado |
|---|---|
| `sent` | Entregue (Telegram ao vivo ou e-mail) |
| `dry-run` | Telegram em modo de teste (`OBS_ALERT_TELEGRAM_DRY_RUN=true`): o texto foi só para o log, **ninguém recebeu** |
| `deduped` | Repetição do mesmo alerta dentro da janela de deduplicação |
| `not-sent` | Nenhum canal aceitou (ver `lastDeliveryError` no health) |
| `abandoned` | Descartado depois de 10 falhas de envio |
| `heartbeat` | Batimento do Kibana (vai para o resumo diário, não para o Telegram) |

Em PRD o `docker-compose.alerts.yml` força `OBS_ALERT_TELEGRAM_DRY_RUN=false`, por cima do `.env.alert-poller` do VPS.
Até 2026-12-06 o env de PRD tinha nascido do exemplo antigo, em modo de teste: os alertas eram processados sem chegar a ninguém.

Como conferir, sem SSH: no Discover do Kibana, busca **"Alertas enviados — PRD"** (sem o batimento, últimas 24 h, quebrada por `delivery`), ou filtre `delivery : "dry-run"` ou `not delivery : ("sent" or "heartbeat" or "deduped")`.
No VPS (com autorização), o health do poller (`127.0.0.1:3098/health`) traz `telegramMode` (`live`, `dry-run` ou `off`). Em produção, o modo de teste deixa o status `degraded`.

**Prova de entrega:** quando o Telegram passa a entregar (primeiro início ao vivo ou saída do modo de teste), o poller manda uma vez
"Alertas no ar — Telegram ligado". O alerta só conta como no ar depois que alguém confirma que essa mensagem chegou.

Só existe um poller: o contêiner `quiver-tap-alert-poller`. O compose da API fixa `KIBANA_ALERT_POLL_IN_API=false`, e o poller só marca
um alerta como processado depois que o Elastic confirma a gravação, para que um segundo leitor não o envie de novo.

## Monitor externo (GitHub Actions)

O `[MONITOR EXTERNO]` roda no cron do GitHub Actions, que não garante horário: pode atrasar vários minutos ou pular execuções em horário de pico.
Ele avisa quando o site cai visto de fora. Fica ligado, mas não serve para medir disponibilidade.

## Batimento externo (dead-man switch)

Existe um único ambiente: Elastic, Kibana, poller e API rodam no mesmo VPS. Se o VPS cai inteiro, nada lá dentro consegue avisar.
Por isso o poller bate numa URL de um serviço de fora (ex.: healthchecks.io, plano gratuito) a cada 5 min (`OBS_DEADMAN_PING_URL`
no `.env.alert-poller` do VPS). Quem avisa quando o batimento para é o serviço externo, pelo canal dele (e-mail ou Telegram).

O batimento só sai quando a cadeia de alertas está inteira:
- o Elasticsearch respondeu no ciclo;
- não há alerta com entrega pendente;
- o Kibana segue avaliando regras (batimento de hora em hora);
- o Telegram não está em modo de teste em PRD.

Ou seja, também cobre "o Telegram parou de entregar", que de dentro ninguém consegue avisar.
O health do poller (`/health`, campo `deadman`) mostra se está configurado, o último batimento, o último erro e o que o suspende.
A URL é segredo e não aparece em log nem no health.

Configurar (uma vez):
1. No serviço externo, crie um check com período de 5 min e tolerância de 10 min, e ligue o aviso no canal desejado.
2. No VPS, acrescente `OBS_DEADMAN_PING_URL=<url do check>` ao `.env.alert-poller`.
3. O próximo deploy recria o poller. Confira no serviço externo que os batimentos chegam.

## Crons do VPS

Os modelos ficam em `deploy/tap-quiver/cron.d/` e o catálogo do painel Ops em `cron-schedules.lib.sh` (o teste `ops-deploy-contract.test.ts` exige os dois iguais).
Cada deploy de PRD **instala os que faltam** em `/etc/cron.d/` e **nunca sobrescreve** um existente: horário trocado no Ops e cron desligado (`<id>.disabled`) continuam como estão.
O script chamado pelo cron precisa estar executável no git (`git update-index --chmod=+x`). Sem isso o cron falha calado, e foi esse o motivo de o backup de uploads nunca ter rodado.

## Backup de uploads

`deploy/tap-quiver/backup-uploads.sh` (cron `quiver-tap-backup-uploads`, 01:15 BRT) compacta o volume `vps_uploads_data`.
Ele usa o mesmo `backup-postgres.env`: mesma pasta local, mesma pasta off-site e rotação separada pelo prefixo `uploads-prod-`, sem tocar nos dumps do Postgres.
O status vai para `/var/log/quiver-backup-status.log` com `job=uploads_backup` e é vigiado por `backup-uploads-failed/missing`.

## Cópia dos snapshots do Elastic

O SLM `quiver-daily-prd` (03:30 BRT, 14 dias) grava os snapshots no repositório `quiver-fs`, que fica no disco do próprio VPS
(`/docker/elasticsearch-kibana/snapshots`). O cron `quiver-tap-backup-elastic` (04:15 BRT) roda `deploy/tap-quiver/backup-elastic-snapshots.sh`,
que espelha esse diretório no OneDrive com o mesmo rclone e o mesmo `backup-postgres.env` do backup do Postgres (subpasta `elastic-snapshots`).
- Espera o repositório ficar 2 min sem gravação, para não copiar um snapshot pela metade.
- Recusa espelhar se o diretório local tiver menos da metade dos arquivos do remoto (repositório perdido ou recriado): a cópia externa fica intacta.
- Status em `/var/log/quiver-backup-status.log` com `job=elastic_snapshot_offsite`, vigiado por `backup-elastic-failed/missing`.
O restore está no cabeçalho do script.

## Rede do VPS (entrada e saída)

O collector roda em contêiner e não enxerga a rede do host. O cron `quiver-tap-host-net` roda `deploy/tap-quiver/host-net.sh`
a cada minuto e grava `/var/log/quiver-host-net.log`; o collector lê esse arquivo (`filelog/host_net`).
O deploy instala o cron. Depois que `logs-host_net.otel-infra*` existir (cerca de 1 minuto), rode o `kibana-alerts-apply.ts prd --confirm-prd` de novo, com autorização, para criar `rede-alta`.

## Campos numéricos da trilha nas regras

Índices antigos podem ter um campo com outro tipo numérico. Em PRD, `app.caixa.divergencia` está como `float` em 2026-12-04 e como `long` em 2026-12-05, porque o template ainda não tinha o campo.
O ES|QL recusa campo ambíguo e a regra para de avaliar. Por isso as regras leem esses campos com `TO_DOUBLE(...)`, e o teste do catálogo exige isso.
Campo numérico novo da trilha entra em `FUNCTIONAL_DASHBOARD_FIELDS` (`scripts/observability/rebuild-platform.mjs`) e nos templates de PRD via `apply-retention.mjs`.

## Buscas do Discover

"Operação ao vivo" (6 abas), "Trilha funcional — ações" e "Alertas enviados" ficam em `backend/scripts/obs/kibana-discover.ts`.
O `kibana-dashboards-apply.ts` grava as três antes dos dashboards, que usam a segunda. "Alertas enviados" usa uma data view própria
sobre o índice de eventos de alerta, que o apply cria se faltar.
