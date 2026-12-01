# Instrumentation Map — Quiver Tap (Cervejaria)

> Discovery only (TAP-206). Não aplica instrumentação de código — baseline para `otel-journey-instrument` / Gate 0.
> Gerado com skills `user-journey-observability` + `journey-instrumentation-map`.

## Mode

- **Mode:** brownfield (parcial)
- **Evidence:**
  - Backend Node carrega EDOT: `backend/package.json` scripts `dev`/`start` com `--import ./scripts/otel-resource-policy.mjs` + `@elastic/opentelemetry-node`
  - Política de resource: `backend/scripts/otel-resource-policy.mjs`
  - Collector + pipelines OTLP→ES: `docker-compose.observability.yml`, `deploy/observability/otel-collector-config.yml`
  - Enriquecimento de span: `backend/src/lib/telemetry-context.ts` (`enduser.id`, `actor.*`, `cervejaria.*`, `correlation.id`)
  - Audit/jornada UI já existe (logs OTel + `event.action` / `metadata.intent`): `backend/src/lib/audit/emit-audit-event.ts`, `frontend/src/lib/audit-tracker.ts`, `docs/observability/jornada-usuario.md`
  - Frontend **sem** agente OTel/RUM; workers auxiliares (`ops-panel`, `support-analyst`, alert-poller dedicado) sem preload EDOT completo
  - Sem `elastic-apm-node`, Witix, Micrometer, Sentry
- **service.name (existing):**
  - DEV: `quiver-tap-api-dev`
  - PRD: `quiver-tap-api`
  - QA: `quiver-tap-api-qa`
  - Infra collector: `quiver-tap-infra`
  - Support analyst heartbeat: `quiver-tap-support-analyst`
- **Domain attr prefix:** convenção **já adotada** no Tap — `event.action`, `entity.type` / `entity.id`, `metadata.intent.*`, `metadata.operation`, `enduser.id` / `actor.*`, `ui.route` (não introduzir `app.*` em paralelo sem decisão de produto)

## Candidate journeys

| ID | Journey (business language) | Entry (route/job) | Criticality | P0/P1 |
|---|---|---|---|---|
| J1 | Funcionário faz login e chega na home operacional | `/login` → `/` → redirect CAIXA ou EVENTO | high | P0 |
| J2 | Abrir / fechar caixa do turno (PDV) | `/operacao/caixa` · `POST /api/operacao/caixa/abrir\|fechar` | high | P0 |
| J3 | Atendimento de comanda no balcão (itens + chope) | `/operacao/comandas/:id` · `POST .../pedidos` | high | P0 |
| J4 | Cliente pede pelo celular (portal QR PDV) | `/c/:slug/p/:pontoVendaId` · `/api/public/...` | high | P0 |
| J5 | Cozinha / bar prepara e muda status | `/operacao/cozinha\|bar` (+ TV) | high | P0 |
| J6 | Receber pagamento e fechar comanda | `/operacao/comandas/:id` · `POST .../pagamentos` | high | P0 |
| J7 | Montar chope no tap do turno | `/operacao/caixa` · `PUT .../taps/:tapId/chope` | high | P0 |
| J8 | Venda avulsa (sem comanda aberta) | `/operacao/comandas/venda-avulsa` | high | P0 |
| J9 | Modo EVENTO: trailer + evento + comandas | `/trailer` → `/eventos` → `/comandas/:id` | high | P0 |
| J10 | Contas pendentes / fiado | `/operacao/contas-pendentes` | medium | P1 |
| J11 | Estoque (entrada/saída/ajuste) | `/operacao/estoque` | medium | P1 |
| J12 | Catálogo / cardápio | `/operacao/catalogo` | medium | P1 |
| J13 | Dashboard / resumo de turno | `/operacao/dashboard`, `/operacao/turnos/:sessaoId` | medium | P1 |
| J14 | Admin multi-tenant | `/admin/*` | medium | P1 |
| J15 | Job: poller de alertas Kibana → Telegram | `setInterval` em API / worker | medium | P1 |
| J16 | Job: renovação de janelas da agenda (6h) | `backend/src/index.ts` | low | P1 |

## Points by dimension

### Entry / screen

| File:line | Current behavior | OTel action |
|---|---|---|
| `frontend/src/App.tsx:388-561` | `createBrowserRouter` — rotas staff, PDV, portal, TVs, catch-all `*` | Manter `ui.route` templated (já em audit); no root HTTP span: `http.route` estável; opcional `ui.page` / screen name alinhado ao path canônico |
| `frontend/src/App.tsx:406-408` | `/login`, forgot/reset | Txn name estável `POST /api/auth/login` (não incluir e-mail) |
| `frontend/src/App.tsx:399` | Portal PDV `/c/:slug/p/:pontoVendaId` | Screen `portal.pdv`; slug/pontoVenda só em attrs de baixa cardinalidade controlada (`cervejaria.slug`, id de PDV) |
| `frontend/src/App.tsx:451-502` | Shell `/operacao/*` (modo CAIXA) | Prefixo de jornada `operacao.*`; não colapsar tudo em `/operacao/*` nos dashboards |
| `frontend/src/App.tsx:507-549` | Rotas modo EVENTO (`/comandas`, `/eventos`, …) | Distinguir modo EVENTO vs CAIXA no contexto (`operationMode` / audit context) |
| `frontend/src/App.tsx:558` | Catch-all → login ou home | Evitar tratar `*` como txn de negócio |
| `frontend/src/lib/audit-tracker.ts:236` | `trackPageView` → `ui.page_view` | Já responde pergunta 1 em **logs**; gap: não vira rename do span HTTP raiz |
| `backend/src/app.ts:353-396` | Registro de prefixos Fastify `/api/*` | Auto-instr. HTTP EDOT; garantir rotas parametrizadas (`:id`) não explodam cardinalidade no nome |

### User

| File:line | Current behavior | OTel action |
|---|---|---|
| `backend/src/routes/auth.ts:130-173` | Login staff → JWT `sub` = `usuario.id`; `emitAuthEvent` | Já emite `auth.login.*`; span deve ter `enduser.id` após sucesso |
| `backend/src/lib/session.ts:44-60` | `verifySession` / `jwtVerify` | Ponto canônico pós-auth staff |
| `backend/src/lib/telemetry-context.ts:231-358` | `actorFromJwtUser` + `applyTelemetryContext` seta `enduser.id`, `enduser.role`, `actor.*` | **Manter**; gap: e-mail/nome em span (`user.email`/`user.name`) — risco PII em traces (já decisão de produto em audit; revisar se traces devem espelhar) |
| `backend/src/routes/public.ts:98-121` | `getPdvClienteSession` — JWT `cliente-pdv` | `enduser.id` = `clienteId`; `actor.type=cliente-pdv` (já previsto em telemetry-context ~309) |
| `backend/src/routes/public.ts:580-624` | Abrir comanda portal + emitir cookie JWT | Momento em que ANON → CLIENTE_PDV |
| `frontend/src/lib/AuthContext.tsx` (~106) | Bootstrap `GET /api/auth/me` | UI conhece user; sem OTel browser |

### SQL

| File:line | Current behavior | OTel action |
|---|---|---|
| `backend/src/lib/prisma.ts:5-45` | `PrismaClient` + pool URL | EDOT auto-instr. Prisma/Postgres spans filhos |
| `backend/src/lib/observed-prisma.ts:10-69` | Cliente observado + audit `db.write.completed` | Manter; avaliar agregados no root (`app.db.*` ou métricas já em `quiver.db.transaction.*`) |
| `backend/src/lib/prisma-observability.ts:11-18` | Counter/histogram transações DB | Já há métricas; gap: attrs `app.db.statement_count` / `time_ms` **no span raiz** da request |
| `backend/src/lib/prisma-audit.ts:48-90` | `AUDIT_SQL` opcional (não ligado por padrão) | Não ligar em massa sem sampling; risco payload SQL |
| `backend/src/lib/comanda-service.ts:128,427` | `$executeRaw` locks comanda | Aparecem como SQL spans; correlacionar ao use-case |
| `backend/src/lib/operacao/estoque.ts:48` | Lock estoque | idem |
| `backend/src/lib/operacao/caixa-lock.ts:18` | Lock caixa | idem |
| `backend/src/lib/portal-cliente.ts:27-29,144` | Lock portal | idem |

### Integrations

| File:line | Peer / protocol | OTel action |
|---|---|---|
| `backend/src/lib/kibana-alert-poller.ts:84,182,291-293` | Elasticsearch `_search`/`_update` via `fetch` | CLIENT span nomeado `elasticsearch` / `peer.service=elasticsearch` |
| `backend/src/lib/observability-alert-enrich.ts:897` | Elasticsearch enrich | idem |
| `backend/src/lib/telegram-alert.ts:34-45` | Telegram Bot API HTTPS | CLIENT `telegram.sendMessage`; sem token em attrs |
| `backend/src/lib/email.ts:1,18` | SMTP (nodemailer) | CLIENT `smtp`; sem corpo/PII |
| `backend/src/lib/push-notifications.ts:1,76` | Web Push VAPID | CLIENT `webpush` |
| `backend/src/app.ts:474-489` | Socket.IO realtime | Spans/eventos de conexão; correlacionar `correlationId` (`socket-auth.ts:106-118`) |
| `support-analyst/src/sources/elastic.ts:15-36` | ES read-only (processo separado) | Sem EDOT preload — gap brownfield |
| — | Gateway pagamento externo (Stripe/MP) | **Ausente** — pagamentos internos `DINHEIRO\|PIX\|CARTAO*` |

### Intent + manipulated data (question 5)

| Journey | File:line (use-case) | Action (`event.action` / operation) | Entities / scopes | Cardinality notes |
|---|---|---|---|---|
| J1 | `auth.ts:173` · `auth-observability.ts:35` | `auth.login.succeeded` | `usuario` via actor; **não** no txn name | e-mail só em audit attrs conforme política TAP-160 |
| J2 | `operacao/caixa.ts:532,639` · `lib/operacao/caixa.ts` | `transacao.cash_register_opened` / `_closed` | `SessaoCaixaOperacao`, `pontoVendaId` | ids em attrs, não no nome |
| J3 | `operacao/comandas.ts:801` · `lib/operacao/venda.ts` · UI `OperacaoComandaDetailPage` + `audit-intents-comanda.ts` | `transacao.kitchen_order_created` + UI `comanda.itens.incluir` | `comanda`, itens em `metadata.intent` | intent summary OK; evitar lista enorme no span |
| J4 | `public.ts:447-529,580-624` | `transacao.portal_pedido_criado` / `COMANDA_CRIADA` | `comanda`, `clienteId`, `pontoVendaId` | gap: intent UI portal incompleto vs staff |
| J5 | `operacao/cozinha.ts:103` · `lib/operacao/cozinha.ts:164` | `transacao.kitchen_order_status_changed` | `PedidoOperacao` | gap: pouca `metadata.operation` na UI cozinha |
| J6 | `operacao/comandas.ts:1048` · `lib/fechar-comanda.ts:134` · `comanda-adapter.ts:105` | `transacao.sale_payment_recorded` / fechamento | `comanda`, pagamentos em metadata | formas de pgto low-card; valores OK em audit |
| J6b | `public.ts:557-568` · `payment-request-observability.ts:11-34` | `payment.requested` / `payment.request_resolved` | `comanda` | bom padrão semântico já existente |
| J7 | `operacao/caixa.ts:462` · `lib/tap-montagem.ts:105` | montagem tap (evento: `TAP_CHOPE_POSICIONADO`) | `Tap`, chope/produto | PDV: reforçar `event.action` dedicado se faltar |
| J8 | `operacao/vendas.ts:65` | `transacao.sale_completed` | `comanda` avulsa | |
| J9 | `routes/comandas.ts`, `pagamentos.ts`, `eventos.ts:263+` | espelho legado do PDV | `comanda`, `evento`, `trailer` | dual-path: instrumentar ambos ou marcar legado |
| J11 | `operacao/estoque.ts:66-131` · `lib/operacao/estoque.ts` | `transacao.inventory_movement` | `produto` | |

**Regra:** enriquecer **no use-case** (após IDs conhecidos), não no filter HTTP genérico. Preferir attrs já usados (`event.action`, `entity.*`, `metadata.intent.*`) em vez de duplicar `app.action`.

### Jobs

| File:line | Job name | OTel action |
|---|---|---|
| `backend/src/index.ts:24-27` | Kibana alert poller (in-API) + agenda renew 6h | Root span `JOB kibana-alert-poller` / `JOB agenda-renew`; hoje rodam sem root dedicado |
| `backend/src/lib/kibana-alert-poller.ts:275-293` | `setInterval` poller | Envolver tick em span raiz + attrs de lote |
| `backend/src/alert-poller-worker.ts:1-15` | Worker processo separado | Preload EDOT + `service.name` distinto se permanente |
| `backend/src/lib/operacao/agenda.ts:203` | `renewAgendaWindows` | Contagem de regras renovadas / falhas no span |
| `support-analyst/src/watch/runner.ts:52+` | Watch cycle ES | Root `JOB support-analyst-watch` |

### Correlation / logs

| File:line | Current | OTel action |
|---|---|---|
| `backend/src/lib/logger.ts:71-82` | Pino mixin: `requestId`, `correlationId` (sem `trace.id` no mixin) | Garantir `trace.id` nos logs exportados (EDOT Pino) ou mixin explícito |
| `backend/src/lib/audit/emit-audit-event.ts:124-125` | Audit injeta `trace_id`/`span_id` se há span ativo | Manter |
| `backend/src/lib/correlation-context.ts:4-35` | Headers `x-correlation-id`, `x-interaction-id` | Bridge UI↔API; documentar que batch UI audit pode ter `trace_id` diferente do HTTP da mutação |
| `frontend/src/lib/api.ts:119-155` | Propaga correlation no client | Sem W3C `traceparent` browser→API (gap RUM) |
| `docs/observability/jornada-usuario.md` | Modelo de campos audit / intent | Fonte de verdade de produto; mapa alinha gaps OTel a esse modelo |

## Telemetry inventory (brownfield)

| Signal | Present? | Notes |
|---|---|---|
| Agent / EDOT / legacy APM | Sim (API) | `@elastic/opentelemetry-node`; sem APM legado |
| Transaction names | Parcial | Rotas HTTP auto; UI usa `ui.route` em **logs**, não rename de txn APM |
| User on root span | Sim (API autenticada) | `enduser.id` via `applyTelemetryContext`; anônimo/portal após sessão |
| SQL aggregates on txn | Parcial | Spans Prisma + métricas `quiver.db.transaction.*`; sem agregados explícitos no root span |
| Business action/entity attrs | Parcial (logs/audit) | Forte em `emitAuditEvent` / `registrarTransacao` / UI intent; **fraco no span raiz** da request |
| Job root spans | Não | `setInterval` sem `JOB …` root |
| Browser RUM / OTel FE | Não | Só audit batch → `/api/audit/events` |
| Log ↔ trace | Parcial | Audit tem `trace_id`; mixin Pino foca correlation/request id |

## Gaps vs five questions

| Question | Status | Gap | Remediation |
|---|---|---|---|
| 1 Screen | Parcial | Tela clara em audit (`ui.route`/`ui.page_view`); txn OTel = rota HTTP API, não screen React; catch-all / dual CAIXA×EVENTO pode confundir | Mapear P0 screens → `http.route` + attrs de modo; evitar collapse `/api/operacao/*` |
| 2 User | Quase OK (API) | Staff/cliente-pdv no span quando autenticados; pré-login e jobs sem user; PII (`user.email`) em traces | Manter `enduser.id`; restringir PII a audit se desejado; jobs = `actor.type=system` |
| 3 SQL | Parcial | Spans DB existem; falta agregação statement_count/time no root; `AUDIT_SQL` off | Agregar no wrapper Prisma/observability; sampling se SQL audit |
| 4 Integration | Fraco | ES/Telegram/SMTP/Push/Socket sem CLIENT spans nomeados consistentes; analyst sem EDOT | Instrumentar `fetch` peers + nodemailer/push; EDOT no worker analyst se for P0 ops |
| 5 Intent + data | Parcial (audit-first) | Intent rico em logs UI/backend para comanda; **não** espelhado de forma sistemática no root span; gaps cozinha/caixa/portal/tap | No use-case P0: setar `event.action` + `entity.*` (ou espelho) no span ativo **depois** do contexto conhecido |

## Risks

- **Route collapse:** agrupar latência de `/api/operacao/*` ou `/operacao/*` esconde comanda vs caixa vs cozinha.
- **Cardinality:** `comandaId`, `eventoId`, telefone, slug livre no **transaction name**; manter só em attributes / audit.
- **PII:** nome/e-mail/IP completo já vão ao audit (decisão TAP-160); revisar se traces OTel devem carregar `user.email`/`user.name`.
- **Dual-run UI audit vs HTTP span:** batch `/api/audit/events` pode não compartilhar o mesmo `trace_id` da mutação — correlacionar via `correlationId`/`interactionId`.
- **Dual product mode:** CAIXA (`/operacao/*`) vs EVENTO (`/comandas`) — mesmas jornadas de negócio, handlers diferentes.
- **Other:** ligar `AUDIT_SQL` sem sample → volume/PII de statements.

## Priority

### P0

1. Publicar este mapa (TAP-206) e usá-lo como gate antes de bulk OTel.
2. J3 + J6 + J6b — comanda balcão e pagamento/fechamento: garantir intent + entity no **span raiz** além do audit.
3. J4 — portal QR: intent/entity no use-case `public.ts` + user `cliente-pdv`.
4. J2 + J7 — caixa e montagem de tap: actions semânticas estáveis no span.
5. J1 — login: user no span; sem PII no txn name.
6. J5 — cozinha/bar: fechar gap de `metadata.operation` / action no span.

### P1

1. J8/J9 — venda avulsa e caminho EVENTO legado (paridade ou marcação deprecated).
2. CLIENT spans nomeados (ES, Telegram, SMTP, Push).
3. Root spans `JOB …` para poller e agenda renew.
4. Agregados DB no root span; política PII em traces vs audit.
5. Avaliar RUM/OTel browser só se correlation UI→API continuar insuficiente com `correlationId`.
6. J10–J14 e support-analyst EDOT conforme dor operacional.

---

**Próximo passo (fora deste item):** skill `otel-journey-instrument` só nos gaps P0; depois `journey-observability-gate` (Gate 0). Sem instrumentação de código neste discovery.
