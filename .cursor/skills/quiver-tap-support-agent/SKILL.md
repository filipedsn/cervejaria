---
name: quiver-tap-support-agent
description: Opera o agente de TI híbrido do Quiver Tap (watch VPS + análise no PC/GPU). Use quando o usuário pedir para processar handoffs, rodar o agente local, abrir WI a partir de alerta, ou explicar o fluxo VPS→PC com LLM seletivo.
---

# Quiver Tap — agente de TI híbrido

Arquitetura: **VPS** só observa e grava handoff sanitizado; **PC/GPU** analisa (triagem + Ollama opcional), pode criar WI no Plane e gera draft de PR local. Sem remediação em produção.

## Quando usar

- “Processa os handoffs / roda o agente”
- “Isso merece WI no Plane?”
- Dúvidas sobre VPS vs PC vs LLM

## Procedimento

1. Puxar handoffs (Tailscale):

   ```powershell
   npm run analyst:pull-handoffs
   ```

2. Processar inbox no PC:

   ```powershell
   npm run analyst:agent-once
   # ou offline:
   npm run analyst:agent-once -- --fixture support-analyst\test\fixtures\handoff-site-down.json
   ```

3. Ler casos em `deploy/runtime/support-analyst/agent-cases/`.
4. Se Plane create estiver ligado e o veredito for REAL (high, ou medium+LLM ok), um WI Backlog pode ter sido criado — cite o identificador.
5. PR: só arquivo `pr-draft-*.md` — **não** rodar `gh pr create` salvo pedido explícito do usuário.

## Regras

- Não deploy/restart/merge/escrita Elastic.
- LLM loopback; se falhar, o veredito determinístico vale.
- Credenciais só em `deploy/runtime/support-analyst-*.env` (gitignored).
- Deploy do Analyst no VPS só com OK explícito de produção.

## Relacionado

- Runbook: `docs/support-analyst/TQ-SA-AGENT-01-hybrid.md`
- Triagem pontual (colar Telegram): skill `quiver-tap-alert-triage`
- TAP-194
