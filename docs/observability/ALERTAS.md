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

## Rede do VPS (entrada e saída)

O collector roda em contêiner e não enxerga a rede do host. O cron `quiver-tap-host-net` roda `deploy/tap-quiver/host-net.sh`
a cada minuto e grava `/var/log/quiver-host-net.log`; o collector lê esse arquivo (`filelog/host_net`).
Para ativar em PRD (com autorização): deploy do collector com a configuração nova, depois

```
install -m 644 /opt/quiver-tap/deploy/tap-quiver/cron.d/quiver-tap-host-net /etc/cron.d/quiver-tap-host-net
```

e, em seguida, rodar o `kibana-alerts-apply.ts prd` de novo para criar `rede-alta`.
