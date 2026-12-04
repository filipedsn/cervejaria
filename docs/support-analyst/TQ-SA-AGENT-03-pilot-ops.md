# TQ-SA-AGENT-03 — Piloto operacional do agente local (Churrasquinho do Vitor)

**Status:** TAP-204  
**Modo:** shadow — aconselha e grava casos locais; **não** cria WI automático; **não** manda `[AGENTE]` no Telegram.

## Por que agora

Há tenant real operando (Churrasquinho do Vitor). O watch PRD no VPS já está saudável; o agente no PC precisa do ciclo pull → triagem → LLM seletivo → review humano para aprender com sinais reais.

## Pré-requisitos

| Peça | Estado esperado |
|---|---|
| Watch VPS `quiver-tap-support-analyst` | healthy; handoff wired em `runtime/handoffs/` (volume Docker) |
| PC Tailscale + alias `ssh quiver-vps` | OK |
| Ollama loopback + modelo (`gemma4:12b`) | OK |
| `deploy/runtime/support-analyst-prd.env` | gitignored; shadow flags abaixo |

### Flags shadow (obrigatórias no piloto)

```text
SUPPORT_ANALYST_AGENT_PLANE_CREATE=false
SUPPORT_ANALYST_AGENT_TELEGRAM=false
SUPPORT_ANALYST_LLM_ENABLED=true
SUPPORT_ANALYST_VPS_HOST=quiver-vps
SUPPORT_ANALYST_VPS_HANDOFF_DIR=/var/lib/docker/volumes/tap-quiver_support_analyst_runtime/_data/handoffs
```

## Ciclo diário (PC)

```powershell
.\scripts\support-analyst\run-agent-pilot-cycle.ps1 -EnvName prd
```

Opcional — tarefa a cada 15 min (pode pedir elevação no Windows):

```powershell
.\scripts\support-analyst\install-agent-pilot-task.ps1 -Install
.\scripts\support-analyst\install-agent-pilot-task.ps1 -Status
```

Ou em duas etapas:

```powershell
npm run analyst:pull-handoffs
npm run analyst:agent-once
```

Smoke offline (sem VPS):

```powershell
.\scripts\support-analyst\run-agent-pilot-cycle.ps1 -EnvName prd -SkipPull -Fixture test\fixtures\handoff-site-down.json
```


Casos em `deploy/runtime/support-analyst/agent-cases/`.

## Review semanal

1. Abrir casos novos.
2. `npm run analyst:agent-feedback -- <handoffId> USEFUL|PARTIAL|WRONG`
3. `npm run analyst:agent-feedback-summary`
4. Só após ≥1–2 semanas com reviews úteis: considerar `AGENT_PLANE_CREATE=true` com rate-limit baixo.

## Nota sobre handoffs vazios

Se o plantão está OK (todos os detectores `OK`, `firingsSinceDigest` zero), a pasta `handoffs/` no VPS pode não existir ainda. Isso é esperado: o outbox só grava em FIRING / REMINDER / RESOLVED. O pull deve sair 0 sem erro; o smoke com fixture valida o PC.

## Nota sobre LLM no piloto

O worker do PC tria o handoff **sem** enriquecimento Elastic (só o JSON sanitizado do VPS). Por isso muitos detectores `[ANALISTA]` caem em `REDE_CLIENTE` / `INCONCLUSIVO (low)` e o LLM fica `skipped` — política deliberada. O ciclo shadow ainda gera caso + review humano. Enriquecer o agente com histórico Elastic é fatia seguinte (Suggested Plane Item), não bloqueia o piloto.

## Gestão no Ops Panel (TAP-205)

Em `http://127.0.0.1:3099`, seção **Agente local**:

- Status da tarefa Windows e última execução
- Ligar / desligar / instalar tarefa / rodar ciclo agora
- Flags shadow (Plane create, Telegram [AGENTE], LLM)
- Lista e leitura de `deploy/runtime/support-analyst/agent-cases/`
- Feedback USEFUL / PARTIAL / WRONG no detalhe do caso

Todas as ações passam pela auditoria do painel.

## Segurança

- Sem deploy/restart/merge/escrita Elastic.
- LLM só `127.0.0.1`.
- PC não roda watch PRD (TAP-171).
- Liberar Plane/Telegram do agente só com OK explícito após o período shadow.
