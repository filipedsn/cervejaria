---
name: trilha-funcional-cervejaria
description: Mantém a telemetria funcional (trilha funcional, TAP-209) do Quiver Tap/Cervejaria enquanto o sistema evolui. Toda rota, job, regra ou campo novo precisa ter ação no catálogo, tradução, frase de sucesso e de recusa, tipo do erro, entidades, linha no dicionário de dados e prova no DEV. Use SEMPRE que for criar ou alterar rota da API (backend/src/routes), regra de negócio, status ou mensagem de erro, fluxo de comanda, caixa, cozinha, bar, portal, estoque, cardápio, agenda, evento, equipe ou login; ao mexer em backend/src/lib/functional, audit-hooks, transacao-log ou field-dictionary; ao revisar um PR; ou quando pedirem para conferir a trilha, o dicionário, o Kibana ou rodar a simulação do dia — mesmo que o pedido não fale em telemetria.
---

# Trilha funcional do Cervejaria (Quiver Tap)

A metodologia geral (inventário, catálogo, dicionário, prova) está na skill `functional-observability`. Esta skill diz **como ela foi aplicada neste repositório** e o que fazer a cada mudança para a trilha não regredir. A regra de ouro: **nenhuma rota entra sem nome, tradução, tela, frase e teste**, e o portão de cobertura falha se faltar (localmente e no CI).

Estado em 2026-12-04: 278 rotas registradas, 245 na trilha, 4 fora de propósito (técnicas), **0** sem nome, tradução, tela, emissão ou fonte de frase. Inventário gerado em `docs/observability/INVENTARIO-ROTAS.md`; prova em `docs/observability/PROVA-DEV-TRILHA-FUNCIONAL.md`.

## O contrato aqui

- **Uma requisição = um documento** no índice `logs-functional.otel-<dev|prd>`, emitido via OTLP pelo logger `quiver-tap-functional`. Data view DEV: **Quiver Tap Trilha Funcional DEV**.
- A trilha só liga com `FUNCTIONAL_TRAIL=1`. A captura de SQL no driver só com `PRISMA_SQL_CAPTURE=driver`. Os dois estão ligados no DEV e **não são ligados em produção sem autorização explícita**.
- **Mensagem** (`app.summary`), nesta precedência:
  1. fatos (`addActionFact`, inclusive frases de transação);
  2. `scope.description` (o `describe` do catálogo ou a frase de erro);
  3. genérica `<tradução> · <tela> · <status> · <n> comando(s) SQL`.
  Frase genérica em ação de escrita é lacuna: toda escrita do catálogo declara `describe` **ou** `frase: 'fato'` (frase vem de `addActionFact`/transação no handler ou na regra), e o portão e um teste conferem.
- **Tela** (`ui.screen`): toda rota resolve uma tela de negócio em `semantic-screen.ts`; "unresolved" reprova no portão.
- **Atualização automática (polling):** GET com prefixo em `POLLING_GET_PREFIXES` (`lib/functional/polling-gate.ts`: fila da cozinha, ranking, pedidos do portal do evento, portal do cliente) gera **1 documento por pessoa + empresa + rota a cada 10 min**, com `app.consulta.automatica` e `app.consulta.omitidas`. Falha (≥ 400) sempre gera documento. Sem audit HTTP técnico.
- **SQL:** as 300 primeiras execuções têm detalhe (parâmetros, horário); as demais continuam contadas por texto em `statements`, `max_repeats` e falhas, e o total sai em `app.database.sem_detalhe`.
- **Resultado:** `accepted` (<400), `rejected` (4xx) ou `error` (5xx). Toda recusa sai como `Recusado: <tradução> · <motivo>` (`fraseDeErro`).
- **`app.erro.tipo`:** vem do hook `onError` (`errorKind`: `validacao`, `P####`, `FST_*`, `http_<status>` para `DomainError`, classe do erro) ou, para a recusa que a rota devolve com `reply.status(4xx)`, de `http_<status>`, definido em `prepareFunctionalScope`.
- **Atores** (`actor.type`):
  - `usuario`: funcionário, com nome e e-mail;
  - `cliente-pdv`: portal do PDV;
  - `cliente`: portal do evento;
  - `system`: rotina automática;
  - `anonymous`: só quando não há sessão nenhuma.
  Login e abertura de comanda no portal chamam `setActionIdentity` dentro da própria ação.
- **Dado pessoal:** nome e telefone do cliente e o motivo do cancelamento ficam visíveis, por decisão de produto. Retenção e acesso estão pendentes para PRD. Senha, token e hash nunca aparecem: `object-snapshot.ts` mascara e os testes conferem.

## Onde fica cada peça

| Peça | Arquivo |
|---|---|
| Acumulador da ação (fatos, entidades, rótulos, trabalho pendente) | `backend/src/lib/functional/action-scope.ts` |
| Montagem do documento (atributos, SQL legível, mensagem) | `backend/src/lib/functional/functional-document.ts` |
| Hooks da requisição (`onRequest`, `onError`, `onSend`, `onResponse`), `ROUTE_ENTITY`, `errorKind`, `http_<status>` | `backend/src/lib/audit-hooks.ts` |
| Catálogo do balcão (caixa, comanda, cozinha, bar, portal, auth) e `fraseDeErro` | `backend/src/lib/functional/action-catalog.ts` |
| Catálogo das demais áreas (contas pendentes, venda avulsa, agenda, clientes, equipe, eventos, cardápio, dashboard, configurações, admin) | `backend/src/lib/functional/action-catalog-areas.ts` |
| Dicionário: campos, `ACTION_LABELS`, cenários e recusas de cancelamento | `backend/src/lib/functional/field-dictionary.ts` |
| Frases de transação (`formatTransacaoDescricao`) | `backend/src/lib/transacao-log.ts` |
| Frases de domínio: cancelamento, login e senha | `backend/src/lib/functional/cancelamento.ts`, `auth-trail.ts` |
| Frases de escritas sem transação (tap, cardápio e preço do turno, cliente da comanda, aviso, pedido de conta, estoque mínimo, quantidade, configuração) | `backend/src/lib/functional/frases-operacao.ts` |
| Polling: prefixos, janela e decisão de emitir | `backend/src/lib/functional/polling-gate.ts` |
| Rotas fora da trilha (`SKIP_ALWAYS_PREFIXES`), `shouldSkipFunctional` | `backend/src/lib/audit-hooks.ts` (exportados para o portão) |
| Enriquecimento depois da resposta (empresa, sessão de caixa, cliente) | `backend/src/lib/functional/action-enrichment.ts` |
| Tela de negócio por rota | `backend/src/lib/audit/semantic-screen.ts` |
| Testes da trilha | `backend/src/lib/functional/functional-trail.test.ts` (e testes vizinhos) |
| Inventário por área, relato as-is × alvo, dicionário gerado | `docs/observability/CINCO-PERGUNTAS.md`, `RELATORIO-AS-IS-ALVO.md`, `DICIONARIO-TRILHA-FUNCIONAL.md` |
| Inventário rota a rota (gerado pelo portão, não editar) | `docs/observability/INVENTARIO-ROTAS.md` |
| Registro das provas no DEV | `docs/observability/PROVA-DEV-TRILHA-FUNCIONAL.md` |
| Portões e prova no DEV | `backend/scripts/obs/functional-*.ts`; passo no CI em `.github/workflows/ci.yml` |
| Perfil de campos para o `validar_trilha.py` | [references/perfil-campos.json](references/perfil-campos.json) |

## O que fazer a cada mudança

Os passos detalhados, com exemplos de código, estão em [references/receitas.md](references/receitas.md). Resumo:

| Mudança | Obrigatório |
|---|---|
| Rota nova | Entrada no catálogo (`name`, `entities` e, se grava, `describe` ou `frase: 'fato'` + `addActionFact`); tradução em `ACTION_LABELS`; tela em `semantic-screen.ts`; segmento em `ROUTE_ENTITY` se for objeto novo; teste; portão de cobertura (regrava `INVENTARIO-ROTAS.md`); dicionário regenerado; `CINCO-PERGUNTAS.md` só se a área ou o fluxo mudar |
| Tela que consulta sozinha a cada poucos segundos | Prefixo em `POLLING_GET_PREFIXES`; nunca tirar a rota da trilha |
| Regra ou recusa nova | Mensagem de erro em português e legível; teste da frase "Recusado:" e do `app.erro.tipo`; cenário no roteiro de simulação |
| Gravação de negócio nova (`registrarTransacao`) | Frase em `formatTransacaoDescricao` com o número visível; teste |
| Campo filtrável novo (`setActionLabel`) | Linha no `FIELD_DICTIONARY` (descrição + "Quando" ≤ 300 caracteres, `pii` marcado); regenerar `md` e `kibana` |
| Fluxo de várias etapas | Entidade comum em todas as etapas; tabela de cenário no dicionário |
| Job ou rotina nova | Contexto de ação próprio (`system`), nome e frase. Hoje os jobs ainda não emitem documento: veja a lacuna em receitas §5 |
| Rota removida ou renomeada | Remover ou ajustar o catálogo, a tradução e o teste; rodar a cobertura |

## Comandos (de `backend/`)

```bash
# testes da trilha (parte do test:unit)
node --import ../scripts/node24-tsx-host.mjs --import tsx --test src/lib/functional/functional-trail.test.ts
npm run test:unit

# portão: nome, tradução, tela, emissão e fonte da frase de toda rota; regrava docs/observability/INVENTARIO-ROTAS.md (sai 1 se faltar)
node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-route-coverage.ts
# o mesmo sem gravar, falhando se o inventário estiver desatualizado (é o que o CI roda)
npm run obs:route-coverage

# dicionário: página + rótulos no Kibana (só grava os campos que diferem; --dry-run só mostra)
node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-dictionary.ts md
node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-dictionary.ts kibana
# PRD: depois do merge, quando field-dictionary.ts mudar. Mutação em produção: só com autorização do usuário.
# Só altera a data view quiver-tap-functional-prd (título logs-functional.otel-prd); recusa host local.
node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-dictionary.ts kibana prd --dry-run
```

A prova no DEV (simulação do dia, cenários por área, validação no Elastic e limpeza) está em [references/validacao-dev.md](references/validacao-dev.md).

## Limites

- **Ambientes:** DEV é API `127.0.0.1:3002`, frontend `:5202` (que repassa `/api` para a 3002), Postgres `localhost:5434` e Elastic/Kibana locais. As portas 3001/5201 são de produção servida localmente: não use. Elastic DEV ≠ PRD: nunca cruze endpoint nem credencial.
- **Produção não muda sem autorização explícita:** nem flag, nem índice, nem data view, nem simulação.
- **Credenciais** só por variável de ambiente (`SIM_EMAIL`, `SIM_SENHA`). Nunca em arquivo, commit, URL ou resposta. Não digite senha no Kibana.
- **Nunca faça commit** de `.env*`, `.omc/` ou `.archify/`. Os commits citam o work item (`Refs: TAP-209`, ou o TAP da tarefa).
- **Arquivos em UTF-8.** Mensagens com acentuação corrompida ("SolicitaÃ§Ã£o") aparecem na tela e na frase de recusa do Kibana; o e2e `adm.spec.ts` reprova esse padrão. Corrigidas 19 linhas em 2026-12-04.
- **Dados do DEV que não foram criados pela simulação** (mesas e comandas reais copiadas) só são alterados depois de perguntar ao usuário.
