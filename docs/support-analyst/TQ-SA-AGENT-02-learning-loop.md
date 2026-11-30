# TQ-SA-AGENT-02 — Ciclo de aprendizado do LLM (fase A)

**Status:** TAP-195  
**Objetivo:** tornar a narrativa do agente mais assertiva **sem** fine-tune, via feedback humano → prompt/few-shot → política seletiva → heurísticas.

## Rotina semanal

1. Revisar casos em `deploy/runtime/support-analyst/agent-cases/`
2. Registrar feedback:

```powershell
npm run analyst:agent-feedback -- <handoffId> USEFUL
npm run analyst:agent-feedback -- <handoffId> PARTIAL --flags NARRATIVE_WEAK --comment "faltou o próximo check"
npm run analyst:agent-feedback -- <handoffId> WRONG --flags VERDICT_WRONG,NARRATIVE_OVERCLAIM --comment "inventou outage"
```

3. Gerar summary + atualizar policy:

```powershell
npm run analyst:agent-feedback-summary
```

4. Reprocessar com LLM (PC, Ollama ligado):

```powershell
$env:SUPPORT_ANALYST_LLM_ENABLED='true'
npm run analyst:agent-once -- --fixture support-analyst\test\fixtures\handoff-site-down.json
```

## O que o summary faz

- Taxas USEFUL / PARTIAL / WRONG por detector e veredito
- Sugere `skipDetectors` quando WRONG ≥ 3 e > USEFUL
- Grava `deploy/runtime/support-analyst/agent/selective-llm-policy.json`
- O próximo `agent:once` usa few-shot dos USEFUL e respeita o skip

## Gate para fase B (LoRA)

Só abrir WI de fine-tune se, após ≥30 reviews e ≥2 semanas:

- USEFUL não sobe (≥5 pp) em 2 iterações de prompt/policy
- WRONG + OVERCLAIM ainda material onde o LLM é chamado
- Determinístico já está correto e o gap é de linguagem
- OK explícito seu para risco GPU/regressão

## Comandos

| Comando | Função |
|---|---|
| `analyst:agent-feedback` | Append USEFUL/PARTIAL/WRONG |
| `analyst:agent-feedback-summary` | Relatório + policy |
| `analyst:agent-once` | Processa handoffs com prompt v2 |

## Skill

`.cursor/skills/quiver-tap-support-agent/SKILL.md` (seção aprendizado)
