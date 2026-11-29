# TQ-SA-TRIAGE-01 — Triagem local de alertas

**Status:** fatia 1 (TAP-193)  
**Escopo:** classificar alertas Telegram/Kibana com histórico Elastic, em modo shadow.

## Objetivo

Dado um aviso do Telegram (ou os últimos N eventos do índice), produzir um veredito:

`REAL` | `FALSO_POSITIVO` | `REDE_CLIENTE` | `INCONCLUSIVO`

sem responder no Telegram, sem escrever no Elastic e sem remediação.

## Pré-requisitos

- Node `>=24 <25`
- Arquivo `deploy/runtime/support-analyst-dev.env` ou `support-analyst-prd.env` com
  `SUPPORT_ANALYST_ENV`, `SUPPORT_ANALYST_ES_URL`, `SUPPORT_ANALYST_ES_API_KEY`
  (API key read-only do Analyst; ver TQ-SA-PILOT-01 / TQ-SA-PRD-access-spec)
- Para `--fixture`, nenhuma credencial é necessária

## Comandos

```powershell
npm run analyst:triage -- --help

npm run analyst:triage -- --from-telegram "<texto colado do Telegram>" --env prd

npm run analyst:triage -- --last 20 --env prd

npm run analyst:triage -- --fixture support-analyst\test\fixtures\triage-rede-cliente.json
```

Saída: resumo no stdout + arquivos em `deploy/runtime/support-analyst/triage/`
(`.md` e `.json`, pasta gitignored).

## Heurística (determinística)

1. Público / monitor externo **sem** 5xx, api-ready-down, Postgres ou ES correlatos → `REDE_CLIENTE`
2. Recover rápido (≤10 min), poucos disparos, sem falha forte → `FALSO_POSITIVO`
3. Infra forte / 5xx / API down com evidência correlata → `REAL`
4. Negócio ativo → `REAL` (médio)
5. Caso contrário → `INCONCLUSIVO`

O LLM **não** é autoridade do veredito nesta fatia.

## Testes

```powershell
npm run test --prefix support-analyst
```

Cobertura offline em `support-analyst/test/triage.test.ts`.

## Fora de escopo

- Bot respondendo no Telegram
- SA-09 shadow contínuo 24/7
- Escrita Elastic / Issues / deploy / remediação
- UI no Ops Panel

## Skill Cursor

`.cursor/skills/quiver-tap-alert-triage/SKILL.md`
