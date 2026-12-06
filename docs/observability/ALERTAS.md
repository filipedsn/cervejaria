# Alertas do Kibana → Telegram (TAP-209)

Catálogo único: `backend/scripts/obs/kibana-alerts.ts`. Textos do Telegram: `backend/src/lib/observability-alert-copy.ts`.
O teste `backend/scripts/obs/kibana-alerts.test.ts` falha se alguma regra não tiver texto próprio ou a ação que leva ao Telegram.

Caminho: regra `.es-query` → conector `.index` `quiver-tap-alert-index` → índice de eventos
(`quiver-tap-alert-events` em PRD, `quiver-tap-alert-events-dev` no DEV) → `quiver-tap-alert-poller` → Telegram.

## O que é vigiado

| Tema | Regra | Dispara quando |
|---|---|---|
| Aplicação no ar | `api-ready-down`, `public-ready-down` | 3 checagens seguidas de `/api/ready` falhando (~2 min; o restart do deploy não dispara) |
| VPS | `cpu-alta`, `memoria-alta`, `disk-high`, `rede-alta` | CPU > 85% ou memória > 90% por 10 min; disco cheio; rede > 50 Mbit/s (entrada ou saída) por 10 min |
| Banco | `postgres-tcp-down` | Postgres não responde |
| Erro técnico | `acao-5xx`, `5xx-rate`, `nginx-5xx-surge`, `api-latency-p95`, `eventloop-high`, `container-restart` | Ação de negócio com erro no servidor (com empresa e ação), taxa de 5xx, lentidão, reinício |
| Erro funcional | `recusa-em-serie`, `transacao-failure`, `ui-error-surge` | ≥5 recusas da mesma ação em 15 min, por ≥2 pessoas; erros de tela de ≥3 pessoas |
| Operação | `caixa-movimento`, `caixa-esquecido`, `caixa-divergencia`, `cozinha-atrasada`, `bar-parado` | Abertura/fechamento de caixa (aviso informativo); caixa aberto > 16 h; diferença > R$ 50; ≥3 pedidos > 25 min; bar sem movimento há 45 min entre 18h45 e 22h |
| Segurança | `login-recusado`, `ssh-bruteforce`, `ssh-login` | ≥10 logins recusados em 10 min (fora do portal público); SSH |
| Backup | `backup-failed/missing`, `backup-uploads-failed/missing` | Falha ou ausência em 26 h, por job |
| Monitoramento | `telemetry-gap`, `trilha-parou`, `analyst-heartbeat-missing`, `monitoramento-ativo` | Telemetria ou trilha parada; batimento de hora em hora |

Recusas isoladas não viram alerta: entram no resumo diário.
"Recuperado" só é enviado para alertas crítico/alto que não sejam eventos pontuais.

**Resumo diário:** às 9h (Brasília) o poller manda "Monitoramento ativo — últimas 24h", com os alertas disparados e as ações por empresa.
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

Como conferir, sem SSH: no Discover do Kibana, índice `quiver-tap-alert-events`, filtre `delivery : "dry-run"` ou `not delivery : ("sent" or "heartbeat" or "deduped")`.
No VPS (com autorização), o health do poller (`127.0.0.1:3098/health`) traz `telegramMode` (`live`, `dry-run` ou `off`). Em produção, o modo de teste deixa o status `degraded`.

**Prova de entrega:** quando o Telegram passa a entregar (primeiro início ao vivo ou saída do modo de teste), o poller manda uma vez
"Alertas no ar — Telegram ligado". O alerta só conta como no ar depois que alguém confirma que essa mensagem chegou.

## Crons do VPS

Os modelos ficam em `deploy/tap-quiver/cron.d/` e o catálogo do painel Ops em `cron-schedules.lib.sh` (o teste `ops-deploy-contract.test.ts` exige os dois iguais).
Cada deploy de PRD **instala os que faltam** em `/etc/cron.d/` e **nunca sobrescreve** um existente: horário trocado no Ops e cron desligado (`<id>.disabled`) continuam como estão.
O script chamado pelo cron precisa estar executável no git (`git update-index --chmod=+x`). Sem isso o cron falha calado, e foi esse o motivo de o backup de uploads nunca ter rodado.

## Backup de uploads

`deploy/tap-quiver/backup-uploads.sh` (cron `quiver-tap-backup-uploads`, 01:15 BRT) compacta o volume `vps_uploads_data`.
Ele usa o mesmo `backup-postgres.env`: mesma pasta local, mesma pasta off-site e rotação separada pelo prefixo `uploads-prod-`, sem tocar nos dumps do Postgres.
O status vai para `/var/log/quiver-backup-status.log` com `job=uploads_backup` e é vigiado por `backup-uploads-failed/missing`.

## Rede do VPS (entrada e saída)

O collector roda em contêiner e não enxerga a rede do host. O cron `quiver-tap-host-net` roda `deploy/tap-quiver/host-net.sh`
a cada minuto e grava `/var/log/quiver-host-net.log`; o collector lê esse arquivo (`filelog/host_net`).
O deploy instala o cron. Depois que `logs-host_net.otel-infra*` existir (cerca de 1 minuto), rode o `kibana-alerts-apply.ts prd --confirm-prd` de novo, com autorização, para criar `rede-alta`.

## Campos numéricos da trilha nas regras

Índices antigos podem ter um campo com outro tipo numérico. Em PRD, `app.caixa.divergencia` está como `float` em 2026-12-04 e como `long` em 2026-12-05, porque o template ainda não tinha o campo.
O ES|QL recusa campo ambíguo e a regra para de avaliar. Por isso as regras leem esses campos com `TO_DOUBLE(...)`, e o teste do catálogo exige isso.
Campo numérico novo da trilha entra em `FUNCTIONAL_DASHBOARD_FIELDS` (`scripts/observability/rebuild-platform.mjs`) e nos templates de PRD via `apply-retention.mjs`.

## Buscas do Discover

"Operação ao vivo" (6 abas) e "Trilha funcional — ações" ficam em `backend/scripts/obs/kibana-discover.ts`.
O `kibana-dashboards-apply.ts` grava as duas antes dos dashboards, que usam a segunda.
