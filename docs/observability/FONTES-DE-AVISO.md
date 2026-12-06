# Fontes de aviso no Telegram — uma fonte por fato (TAP-209)

Três sistemas escrevem no mesmo chat do Telegram. Até 2026-12 o mesmo fato chegava duas vezes
(caixa, site fora, telemetria parada, surto de erros e dois resumos por dia). A regra agora é:
**cada fato tem um único dono**. Os outros podem continuar *observando* o fato, mas não avisam.

| Sistema | Onde roda | Prefixo | Papel |
|---|---|---|---|
| Kibana (regras) + poller | VPS (`quiver-tap-alert-poller`, `backend/src/lib/kibana-alert-poller.ts`) | `[KIBANA]`, `[OPERAÇÃO]`, `[NEGÓCIO]` | Dono do negócio, da disponibilidade, da telemetria, dos erros e do resumo diário |
| Support Analyst (plantão) | VPS (`quiver-tap-support-analyst`, `support-analyst/`) | `[VIGIA]` (antes `[ANALISTA]`) | Vigia o próprio caminho de alertas: o que o Kibana não consegue avisar sozinho |
| GitHub Actions | Fora do VPS (`.github/workflows/`) | `[MONITOR EXTERNO]` | Rede de segurança quando o VPS inteiro está fora; faixas da Cloudflare |

## Fato → quem avisa

| Fato | Quem avisa | Quem só observa (sem mensagem) | Variáveis que controlam |
|---|---|---|---|
| Caixa aberto / fechado / encerrado administrativamente | Kibana `caixa-movimento` (`[OPERAÇÃO]`) | Analyst (`watch/cash.ts`, desligado) | Analyst: `SUPPORT_ANALYST_CASH_NOTICES` (padrão `false`; fixado `"false"` no `docker-compose.analyst.yml`), `SUPPORT_ANALYST_CASH_MAX_PER_HOUR` |
| Caixa esquecido, divergência, cozinha atrasada, bar parado, recusas em série | Kibana (`caixa-esquecido`, `caixa-divergencia`, `cozinha-atrasada`, `bar-parado`, `recusa-em-serie`) | — | Catálogo `backend/scripts/obs/kibana-alerts.ts` |
| Site público / API fora do ar | Kibana `public-ready-down`, `api-ready-down` | Analyst `public-site-down` (estado, batimento e dossiê) | Analyst: `SUPPORT_ANALYST_NOTIFY_DETECTORS` |
| Site fora com o VPS inteiro fora (Kibana e poller juntos) | GitHub Actions `uptime-external.yml` (`[MONITOR EXTERNO]`, só na mudança de estado) | — | Secrets `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` do repositório |
| Telemetria da API parada / collector parado / trilha parada | Kibana `telemetry-gap`, `trilha-parou` | Analyst `api-telemetry-stale`, `collector-telemetry-stale` | Analyst: `SUPPORT_ANALYST_NOTIFY_DETECTORS`, `SUPPORT_ANALYST_FRESHNESS_MAX_MINUTES` |
| Surto de 5xx / erros de tela / ação com erro no servidor | Kibana `acao-5xx`, `5xx-rate`, `nginx-5xx-surge`, `ui-error-surge` | Analyst `error-log-surge` | Analyst: `SUPPORT_ANALYST_NOTIFY_DETECTORS`, `SUPPORT_ANALYST_ERROR_LOG_THRESHOLD` |
| VPS (CPU, memória, disco, rede), Postgres, backup, segurança | Kibana (ver `ALERTAS.md`) | — | Catálogo do Kibana |
| Resumo diário | Poller do Kibana às 9h (Brasília), "Monitoramento ativo — últimas 24h" | Analyst (resumo das 8h desligado) | Analyst: `SUPPORT_ANALYST_DIGEST_ENABLED` (padrão `false`; fixado `"false"` no compose), `SUPPORT_ANALYST_DIGEST_HOUR` |
| Regras do Kibana pararam de rodar (batimento do Kibana sumiu > 3 h) | Poller do Kibana | — | — |
| **Elastic PRD inacessível** | **Analyst `elastic-unreachable` (`[VIGIA]`)** | — | `SUPPORT_ANALYST_NOTIFY_DETECTORS` |
| **Chave do analista recusada pelo Elastic** | **Analyst `elastic-auth-failed` (`[VIGIA]`)** | — | `SUPPORT_ANALYST_NOTIFY_DETECTORS` |
| **Poller do Telegram parado/doente (alertas do Kibana não chegam)** | **Analyst `alert-path-unhealthy` (`[VIGIA]`)** | — | `SUPPORT_ANALYST_NOTIFY_DETECTORS` |
| Analista sem sinal | Kibana `analyst-heartbeat-missing` (lê `logs-support_analyst.heartbeat-prd`) | — | Analyst: `SUPPORT_ANALYST_REMOTE_HEARTBEAT_API_KEY` |
| Nova versão no ar | Analyst (`[VIGIA] ℹ️ Nova versão no ar`) — único emissor | — | `SUPPORT_ANALYST_GITHUB_REPO`, `SUPPORT_ANALYST_PLANE_*` (enriquecimento) |
| Faixas da Cloudflare divergentes do firewall | GitHub Actions `cloudflare-ips.yml` (`[MONITOR EXTERNO]`) | — | Secrets do repositório |
| Rede do próprio analista fora | Ninguém (o analista só pula o ciclo) | Analyst `local-network-down` | — (nunca notifica) |

Em negrito: o que só o Analyst sabe avisar. Se o Elastic cai, a chave expira ou o poller para,
o Kibana fica mudo justamente sobre isso; por isso essas três ficam com o Analyst.

## Support Analyst: o que mudou

- **Detectores silenciados continuam rodando.** `public-site-down`, `api-telemetry-stale`,
  `collector-telemetry-stale` e `error-log-surge` seguem avaliados a cada ciclo: o estado em
  `watch/state.json`, a contagem `firing` do batimento (`logs-support_analyst.heartbeat-prd`) e o
  handoff/dossiê de FIRING e RESOLVED para o agente do PC. Só não chamam o Telegram e não têm lembrete.
  No log do ciclo aparecem em `silenced` (os enviados ficam em `notified`).
- **As regras de retenção entre detectores continuam:** com o collector parado, `alert-path-unhealthy`
  segura o aviso (falta de estado do poller é consequência), mesmo com o collector silenciado.
- **Prefixo `[VIGIA]`** em todas as mensagens do plantão (montado em um lugar só,
  `support-analyst/src/notify/format.ts`). A triagem (`triage/parse-telegram.ts`) lê `[VIGIA]` e o antigo
  `[ANALISTA]` como o mesmo canal.

### Variáveis do Analyst

| Variável | Padrão no código | Em PRD (`docker-compose.analyst.yml`) | Efeito |
|---|---|---|---|
| `SUPPORT_ANALYST_NOTIFY_DETECTORS` | `elastic-unreachable,elastic-auth-failed,alert-path-unhealthy` | igual, fixado | Lista separada por vírgula, `all` (todos os que podem notificar) ou vazio (nenhum). `local-network-down` e ids desconhecidos são recusados na partida. |
| `SUPPORT_ANALYST_DIGEST_ENABLED` | `false` | `"false"`, fixado | Resumo diário `[VIGIA]` às `SUPPORT_ANALYST_DIGEST_HOUR`. Desligado, os contadores diários continuam virando o dia. |
| `SUPPORT_ANALYST_CASH_NOTICES` | `false` | `"false"`, fixado | Avisos `[CAIXA]`. Se religar, o primeiro ciclo pode anunciar eventos de caixa de até 24 h atrás (marca d'água antiga). |

Os valores do `environment:` do compose vencem o `env_file` (`.env.support-analyst` do VPS).
Para mudar a divisão em PRD, edite o compose (versionado) e faça o deploy; mudar só o `.env` do VPS não tem efeito.

## Kibana e poller

Catálogo de regras e textos: `ALERTAS.md`. Variáveis do poller (`deploy/tap-quiver/.env.alert-poller.example`,
`docker-compose.alerts.yml`): `KIBANA_ALERT_POLL_ENABLED`, `KIBANA_ALERT_POLL_INTERVAL_MS`,
`OBS_ALERT_TELEGRAM_BOT_TOKEN`, `OBS_ALERT_TELEGRAM_CHAT_ID`, `OBS_ALERT_TELEGRAM_DRY_RUN`
(fixado `false` em PRD pelo compose). O resumo diário das 9h é fixo no código (`DIGEST_HOUR_BRT` em `backend/src/lib/alert-digest.ts`).

## Cuidados

- O agente do PC (`SUPPORT_ANALYST_AGENT_TELEGRAM=true`) fala `[AGENTE]` a partir dos handoffs; como os
  detectores silenciados também geram handoff, ligar essa chave traria de volta um segundo aviso para
  site, telemetria e erros. Mantê-la `false` enquanto o Kibana for o dono desses fatos.
- `[MONITOR EXTERNO]` de site fora repete o `public-ready-down` do Kibana quando os dois funcionam.
  É proposital: só ele avisa com o VPS inteiro fora, e só manda na mudança de estado.
