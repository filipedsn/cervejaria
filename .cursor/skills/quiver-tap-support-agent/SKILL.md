---
name: quiver-tap-support-agent
description: Opera o agente de TI híbrido do Quiver Tap (watch VPS + análise no PC/GPU) e o ciclo de feedback do LLM. Use quando o usuário pedir para processar handoffs, rodar o agente, marcar casos USEFUL/PARTIAL/WRONG, ver summary de aprendizado, ou abrir WI a partir de alerta.
---

# Quiver Tap — agente de TI híbrido

Arquitetura: **VPS** só observa e grava handoff sanitizado; **PC/GPU** analisa (triagem + Ollama opcional), pode criar WI no Plane e gera draft de PR local. Sem remediação em produção.

## Quando usar

- “Processa os handoffs / roda o agente”
- “Isso merece WI no Plane?”
- Dúvidas sobre VPS vs PC vs LLM

## Procedimento

1. Ciclo piloto shadow (recomendado, TAP-204):

   ```powershell
   .\scripts\support-analyst\run-agent-pilot-cycle.ps1 -EnvName prd
   ```

2. Ou em etapas — puxar handoffs (Tailscale + volume Docker) e processar:

   ```powershell
   npm run analyst:pull-handoffs
   npm run analyst:agent-once
   # ou offline:
   npm run analyst:agent-once -- --fixture support-analyst\test\fixtures\handoff-site-down.json
   ```

3. Ler casos em `deploy/runtime/support-analyst/agent-cases/`.
4. Se Plane create estiver ligado e o veredito for REAL (high, ou medium+LLM ok), um WI Backlog pode ter sido criado — cite o identificador.
5. PR: só arquivo `pr-draft-*.md` — **não** rodar `gh pr create` salvo pedido explícito do usuário.

## Aprendizado (fase A — sem fine-tune)

1. Revisar um caso em `agent-cases/`.
2. Registrar feedback:

   ```powershell
   npm run analyst:agent-feedback -- <handoffId> USEFUL
   npm run analyst:agent-feedback -- <handoffId> WRONG --flags VERDICT_WRONG,NARRATIVE_OVERCLAIM --comment "..."
   ```

3. Atualizar summary/policy:

   ```powershell
   npm run analyst:agent-feedback-summary
   ```

4. Não propor LoRA/fine-tune até o gate de saturação do runbook TQ-SA-AGENT-02 (≥30 reviews, USEFUL estagnado).

## Regras

- Não deploy/restart/merge/escrita Elastic.
- LLM loopback; se falhar, o veredito determinístico vale.
- Credenciais só em `deploy/runtime/support-analyst-*.env` (gitignored).
- Deploy do Analyst no VPS só com OK explícito de produção.

## Relacionado

- Runbook híbrido: `docs/support-analyst/TQ-SA-AGENT-01-hybrid.md`
- Runbook aprendizado: `docs/support-analyst/TQ-SA-AGENT-02-learning-loop.md`
- Piloto ops shadow: `docs/support-analyst/TQ-SA-AGENT-03-pilot-ops.md`
- Triagem pontual: skill `quiver-tap-alert-triage`
- TAP-194 / TAP-195 / TAP-204
