# Gate 0 DEV — bateria Kibana / Elasticsearch local

Validação repetível das **5 perguntas** de jornada (brownfield) no cluster DEV do PC.

| Item | Valor |
|------|-------|
| Work item | TAP-208 |
| Serviço | `quiver-tap-api-dev` |
| Kibana | http://localhost:5601 |
| Elasticsearch | http://localhost:9200 |
| Traces | Data view `quiver-traces-dev` → `traces-*.otel-dev` |
| Audit | Data view `quiver-tap-audit-dev` → `logs-audit*.otel-dev` |
| Runner | `npm run obs:gate0` |

Depende de: mapa TAP-206, instrumentação P0 TAP-207 (attrs `event.action` / `entity.*` / `app.db.*` no span).

---

## 1. Preparar ambiente

```powershell
npm run obs:up
# API DEV com EDOT (start-dev / painel Ops) em :3002 + frontend :5202
npm run obs:configure   # se data views ainda não existirem
```

Credenciais: `deploy/observability/.env.observability` (a partir do `.example`).

---

## 2. Gerar tráfego P0 (checklist)

Execute no DEV (`http://localhost:5202`) na ordem. Anote horário de início.

| # | Jornada | O que fazer | `event.action` esperado (audit e/ou span) |
|---|---------|-------------|------------------------------------------|
| J1 | Login | Entrar com usuário staff | `auth.login.succeeded` |
| J2 | Caixa | Abrir caixa do turno | `transacao.cash_register_opened` |
| J7 | Tap | Posicionar chope em um tap | `tap.chope_posicionado` |
| J3 | Comanda | Abrir comanda e lançar itens | `transacao.kitchen_order_created` |
| J5 | Cozinha | Mudar status de um pedido | `transacao.kitchen_order_status_changed` |
| J6 | Pagamento | Fechar comanda com pagamento | `transacao.sale_payment_recorded` |
| J4 | Portal QR | Abrir comanda + pedir item + solicitar pagamento | `transacao.comanda_criada` / `portal_pedido_criado` / `payment.requested` |
| J6b | Resolver solicitação | Na comanda staff, resolver pagamento solicitado | `payment.request_resolved` |
| J2b | Fechar caixa | Fechar turno | `transacao.cash_register_closed` |

Aguarde ~30–60 s para o collector indexar.

---

## 3. Rodar a bateria automática

```powershell
npm run obs:gate0
npm run obs:gate0 -- --window 4h
npm run obs:gate0 -- --json
npm run obs:gate0 -- --probe-fields
```

Exit codes: `0` PASS · `2` FAIL · `3` BLOCKED (sem dados / campo / ES).

### Checks

| Check | Pergunta | Meta DEV (1ª passagem) |
|-------|----------|-------------------------|
| `connectivity.traces` | — | ≥ 1 server span |
| `user.enduser` | 2 | ≥ 90% spans `/api/*` com `attributes.enduser.id` |
| `db.aggregates` | 3 | ≥ 40% com `attributes.app.db.statement_count` |
| `intent.traces` | 5 | ≥ 30% mutations com `event.action` de negócio |
| `intent.audit_p0` | 5 | ≥ 1 evento P0 em audit |
| `cardinality.pii_names` | 1 | 0 txn names com `@` (e-mail) |

Metas iniciais são **frouxas de propósito** (janela curta + brownfield). Após rotina estável, subir rumo aos defaults da skill (≥ 95–99%).

---

## 4. Bateria manual no Kibana (Discover / ES\|QL)

### 4.1 Links

- [Discover Traces DEV](http://localhost:5601/app/discover#/?_a=(index:quiver-traces-dev)&_g=(time:(from:now-2h,to:now)))
- [Discover Audit DEV](http://localhost:5601/app/discover#/?_a=(index:quiver-tap-audit-dev)&_g=(time:(from:now-2h,to:now)))
- [ES\|QL](http://localhost:5601/app/dev_tools#/console) ou *Discover → ES\|QL*

### 4.2 KQL — Audit (data view Audit DEV)

```kql
service.name: quiver-tap-api-dev OR resource.attributes.service.name: quiver-tap-api-dev
```

Intent P0:

```kql
attributes.event.action: (auth.login.succeeded or transacao.kitchen_order_created or transacao.sale_payment_recorded or payment.requested or payment.request_resolved or tap.chope_posicionado or transacao.cash_register_opened)
```

Usuário:

```kql
attributes.enduser.id: * or attributes.user.id: *
```

Tela (UI):

```kql
attributes.event.action: ui.page_view and attributes.ui.route: *
```

### 4.3 KQL — Traces

```kql
service.name: "quiver-tap-api-dev" and kind: Server
```

Intent no span:

```kql
service.name: "quiver-tap-api-dev" and kind: Server and attributes.event.action: *
```

DB agg:

```kql
service.name: "quiver-tap-api-dev" and attributes.app.db.statement_count: *
```

### 4.4 ES\|QL (copiar no Kibana)

Volume:

```esql
FROM traces-*.otel-dev*
| WHERE @timestamp > NOW() - 2 hours
  AND service.name == "quiver-tap-api-dev"
  AND kind == "Server"
| STATS samples = COUNT(*)
```

User coverage:

```esql
FROM traces-*.otel-dev*
| WHERE @timestamp > NOW() - 2 hours
  AND service.name == "quiver-tap-api-dev"
  AND kind == "Server"
  AND url.path LIKE "/api/*"
| EVAL has_user = CASE(attributes.`enduser.id` IS NOT NULL, 1, 0)
| STATS samples = COUNT(*), pct = 100.0 * AVG(has_user)
```

P0 no audit:

```esql
FROM logs-audit*.otel-dev*
| WHERE @timestamp > NOW() - 2 hours
  AND attributes.`event.action` IN (
    "auth.login.succeeded",
    "transacao.kitchen_order_created",
    "transacao.sale_payment_recorded",
    "payment.requested",
    "payment.request_resolved",
    "tap.chope_posicionado",
    "transacao.cash_register_opened",
    "transacao.cash_register_closed"
  )
| STATS samples = COUNT(*) BY attributes.`event.action`
| SORT samples DESC
```

---

## 5. Relatório (template)

```markdown
# Gate 0 — quiver-tap-api-dev
- Mode: brownfield
- Window: …
- Result: PASS | FAIL | BLOCKED

| Check | Target | Observed | Status |
|---|---|---|---|
| connectivity.traces | ≥1 | | |
| user.enduser | ≥90% | | |
| db.aggregates | ≥40% | | |
| intent.traces | ≥30% | | |
| intent.audit_p0 | ≥1 | | |
| cardinality.pii_names | 0 | | |

## Failures / next actions
- …
```

Cole o relatório no comentário do **TAP-208**.

---

## 6. Troubleshooting

| Sintoma | Ação |
|---------|------|
| BLOCKED sem spans | API sem EDOT? Collector up? `OTEL_TRACES_EXPORTER` ativo no DEV? |
| Campo `attributes.enduser.id` unknown | `npm run obs:gate0 -- --probe-fields` e alinhar mapping |
| Audit P0 vazio | Cenários não rodados; data view errado (prd vs dev) |
| FAIL em intent.traces | Confirmar branch TAP-207 na API local |
| Queries OK no Kibana, script FAIL | Conferir `.env.observability` aponta `localhost:9200` |

Não rode este pack contra PRD (`assertSafeEndpoint` bloqueia URL não-local).
