---
name: quiver-tap-alert-triage
description: Triagem local de alertas Telegram/Kibana do Quiver Tap — classifica REAL, FALSO_POSITIVO, REDE_CLIENTE ou INCONCLUSIVO com histórico no Elasticsearch. Use quando o usuário colar um alerta do Telegram, pedir para analisar os últimos alertas, ou perguntar se um aviso é falso positivo ou internet do cliente.
---

# Quiver Tap — triagem local de alertas

O Telegram é só o aviso. O histórico canônico está no Elasticsearch
(`quiver-tap-alert-events` / `-dev` + audit/technical). Esta skill opera a CLI
do Support Analyst; não lê o chat via Bot API e **não** responde no Telegram.

## Quando usar

- Usuário cola mensagem `[KIBANA]`, `[NEGÓCIO]`, `[ANALISTA]`, `[MONITOR EXTERNO]`
- “Analisa os últimos alertas”
- “Isso é falso positivo / internet do cliente?”

## Procedimento

1. **Não inventar causa** sem evidência da CLI ou do Elastic.
2. Rodar a CLI (preferir fixture offline só em testes):

   ```powershell
   # Texto colado do Telegram
   npm run analyst:triage -- --from-telegram @"
   <cole o texto aqui>
   "@ --env prd

   # Últimos N alertas do índice
   npm run analyst:triage -- --last 20 --env prd

   # Offline (fixture JSON)
   npm run analyst:triage -- --fixture caminho\caso.json
   ```

3. Credenciais: `deploy/runtime/support-analyst-<env>.env` (`SUPPORT_ANALYST_*`).
   PRD exige os marcadores read-only do Analyst; nunca usar chaves privilegiadas.
4. Ler o veredito impresso e os arquivos em
   `deploy/runtime/support-analyst/triage/` (`.md` + `.json`).
5. Responder ao usuário em português com:
   - veredito + confiança
   - 1–3 razões
   - próximos checks
   - se `INCONCLUSIVO`, o que falta (correlationId, janela, Kibana)

## Vereditos

| Veredito | Significado |
|---|---|
| `REAL` | Problema de app/infra/negócio com evidência ou regra forte |
| `FALSO_POSITIVO` | Recover rápido / ruído sem falha correlata |
| `REDE_CLIENTE` | Público/monitor externo sem API/5xx/Postgres/ES correlatos |
| `INCONCLUSIVO` | Evidência fraca ou conflitante — não afirmar causa |

## Regras que valem mais

- Somente leitura no Elastic; sem `processed`, sem Issues, sem deploy.
- Sem resposta automática no Telegram nesta fatia.
- LLM nunca sobrescreve o veredito determinístico.
- DEV ≠ PRD: clusters diferentes; default operacional é PRD sob pedido explícito do usuário.
- Se a CLI falhar por credencial/rede, diga o bloqueio; não chute o veredito.

## Relacionado

- Runbook: `docs/support-analyst/TQ-SA-TRIAGE-01-alert-triage.md`
- Agente híbrido contínuo (VPS→PC): skill `quiver-tap-support-agent` (TAP-194)
- Bugfix a partir de dossiê: skill `quiver-tap-bugfix`
- Scrum/WI: skill `quiver-tap-scrum-master`
