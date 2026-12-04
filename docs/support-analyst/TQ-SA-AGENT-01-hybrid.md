# TQ-SA-AGENT-01 — Agente de TI híbrido (VPS watch + PC/GPU)

**Status:** fatia 2 (TAP-194)  
**Autonomia:** aconselha + abre WI Plane (REAL high / REAL medium+LLM) + sugere PR local; **sem** remediação em produção.

## Papéis

| Onde | Função |
|---|---|
| VPS | Watch leve (`--watch-run`): Telegram `[ANALISTA]` + outbox `handoffs/*.json` sanitizado |
| PC + GPU | Pull Tailscale + `agent:once`: triagem determinística + LLM seletivo (Ollama loopback) + caso local + Plane/PR draft |

## Fluxo

1. Detector FIRING/RESOLVED/REMINDER no VPS → JSON em `/app/runtime/handoffs/` (volume Docker)
2. No PC: `npm run analyst:pull-handoffs` (scp do volume + fallback `docker cp` via Tailscale)
3. `npm run analyst:agent-once` processa `handoffs/inbox` → `agent-cases/`
4. Opcional: cria WI no Plane; sempre pode gerar `pr-draft-*.md` e `[AGENTE]` no Telegram

Piloto operacional shadow (TAP-204): [TQ-SA-AGENT-03-pilot-ops.md](TQ-SA-AGENT-03-pilot-ops.md).

## Comandos (PC)

```powershell
.\scripts\support-analyst\run-agent-pilot-cycle.ps1 -EnvName prd
npm run analyst:pull-handoffs
npm run analyst:agent-once
npm run analyst:agent-once -- --fixture support-analyst\test\fixtures\handoff-site-down.json
```

## Política LLM (corte inicial)

- Usa LLM só para `REAL` / `INCONCLUSIVO` com confiança medium+
- Não usa para `FALSO_POSITIVO`, `REDE_CLIENTE`, caixa
- LLM **não** altera o veredito determinístico

## Plane

- `SUPPORT_ANALYST_AGENT_PLANE_CREATE=true`
- Rate-limit: `SUPPORT_ANALYST_AGENT_PLANE_MAX_PER_HOUR` (default 5)
- Dedupe por fingerprint detector+veredito+ambiente
- `INCONCLUSIVO` → arquivo `suggested-*.md` (não cria WI)

## Segurança

- Sem deploy/restart/merge/escrita Elastic de alerta
- LLM só `127.0.0.1`
- PC não roda watch PRD (TAP-171)
- Deploy do compose Analyst no VPS exige autorização explícita de produção

## Skill Cursor

`.cursor/skills/quiver-tap-support-agent/SKILL.md`
