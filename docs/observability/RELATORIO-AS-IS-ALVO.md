# Relatório as-is × alvo — observabilidade de jornada (TAP-209)

Espelho do relato GPV Ferrovias (“Do Witix ao OpenTelemetry”) para o Tap Quiver.
Método: as quatro skills do ciclo (`user-journey-observability`, `journey-instrumentation-map`,
`otel-journey-instrument`, `journey-observability-gate`). Sem quinto método.

Work item: TAP-209. Inventário de telas: [CINCO-PERGUNTAS.md](./CINCO-PERGUNTAS.md).
Gate 0 (TAP-208): FAIL em `intent.traces` e `db.aggregates`. Instrumentação de código
fica fora deste documento; este texto fecha o mapa as-is × alvo.

Ambiente da evidência: DEV local (API `:3002`, Kibana `:5601`, Audit `logs-audit*.otel-dev`),
empresa Churrasquinho do Thiago.

**Prova P0 (2026-12-02):** após a instrumentação deste item, o Audit DEV indexou
`Adicionado BATATA  FRITA 250g à comanda de Cliente Exemplo / 27900000000` com
tela `Adicionar itens`, e-mail do funcionário, `cliente.nome`/`cliente.telefone`,
rota `POST /api/operacao/comandas/:id/pedidos` e SQL `INSERT INTO "public"."ItemComanda"…`
no mesmo fluxo (`trace.id` `75a9f5ce1be836930cc540c5cf01b1d2`). Resumo em
`artifacts/obs-tap209-semantic/summary.json`.

---

## 1. Veredito

A plataforma está no ar. A informação de domínio está pior do que o contrato.

| Camada | Estado |
|---|---|
| EDOT na API, collector OTLP, Elasticsearch e Kibana DEV | Operacionais |
| Correlação por `trace.id` no audit | Presente |
| Frase de negócio com produto, pessoa e resultado | Ausente |
| Tela com nome de negócio | Ausente (span = `POST`/`GET`; 0 `ui.page_view` no teste) |
| SQL do Postgres com parâmetros | Ausente no índice |
| Leitura semântica no Discover | Ausente — colunas técnicas (`event.action`, `ui.route`) |

Mesmo padrão do GPV: a stack moderna sobe; o que o investigador precisa para a ação
de negócio some ou vira ruído técnico.

---

## 2. Witix → Tap

| Witix (GPV) | Tap (alvo) |
|---|---|
| `requestId` | Número da transação = `trace.id` do OpenTelemetry |
| `RequestTrace` (URI, usuário, `dbCount`/`dbTime`) | Span raiz da requisição + agregados de DB no mesmo id |
| `database-*` (P6Spy) | Comando SQL do Postgres + parâmetros no mesmo trace |
| `logtrans-*` (início / regra / fim) | Marcos de frase no audit (e no span raiz), no mesmo trace |
| Filtro por usuário ou tela | Busca pela frase, pela tela ou por quem agiu — sem nome de campo |

Uma ação de negócio = um processo = um trace. Não é um log por helper interno.
Ficam de fora: health/`ready`, span HTTP genérico sem frase, `db.write.completed`
sem contexto de domínio, métrica de host.

```text
Ação na tela
    └─ trace (número da transação)
         ├─ Início: ator + objeto
         ├─ Meio: só se uma regra decidir (estoque, permissão, preço, cozinha)
         ├─ Fim: resultado ou exceção
         └─ SQL: cada comando Postgres da requisição
```

---

## 3. Camada semântica (única leitura)

Quem abre o Kibana lê estas colunas. Campo técnico não aparece na grade.

| Coluna | Conteúdo |
|---|---|
| Frase | Marco em português, com o dado |
| Tela | Nome de negócio: Comanda, Adicionar itens, Estoque, Pagamento |
| Quem | Já na frase: e-mail do funcionário, ou nome e telefone do cliente |
| SQL | Comando do Postgres e parâmetros; sucesso e erro |
| Integração | Rota por extenso, ex.: `POST /api/operacao/comandas/:id/pedidos` |
| Resultado | Aceito, recusado ou exceção |
| Transação | Número que agrupa a ação (`trace.id` por baixo) |

As-is da grade: [`scripts/observability/jornada-kibana.mjs`](../../scripts/observability/jornada-kibana.mjs)
lista `attributes.event.action`, `attributes.ui.route`, `attributes.http.route`.
Isso é o estado a substituir.

---

## 4. As cinco perguntas — as-is × alvo

| # | Pergunta | As-is (Gate 0 / Audit DEV) | Alvo (camada semântica) |
|---|---|---|---|
| 1 | Tela | Span `POST`/`GET`. 0 `ui.page_view` | Coluna Tela: “Adicionar itens” |
| 2 | Quem | E-mail do funcionário no audit. Portal: só `actor.cliente_id` | Na frase: e-mail, ou nome + telefone |
| 3 | SQL | Nenhum comando Postgres no índice. Código guarda “SQL create em …” + args Prisma (e a extensão `prisma-audit` nem está ligada) | Coluna SQL: `INSERT INTO … VALUES ($1,…)` + parâmetros |
| 4 | Integração | Rota no documento técnico; fora da leitura | Coluna Integração com a rota por extenso |
| 5 | Fato | `Pedido operacao #? — 1 item(ns)` | `Adicionado Churrasquinho de boi à comanda de Cliente Exemplo / 27900000000` ou `Erro ao editar o estoque de Água com gás` |

---

## 5. Jornada exemplo: lançar item na comanda

Evidência as-is: pedido de cozinha P0, Audit DEV, ação `transacao.kitchen_order_created`.
Mensagem real: `Pedido operacao #? — 1 item(ns)`. Ator: o dono da empresa /
`dono@exemplo.invalid`. Sem produto, sem cliente, sem SQL na linha.

### 5.1 As-is (o que o Kibana mostra hoje)

| Coluna | Valor |
|---|---|
| Frase | Pedido operacao #? — 1 item(ns) |
| Tela | (vazia / POST) |
| Quem | dono@exemplo.invalid (campo técnico; cliente ausente) |
| SQL | (vazio) |
| Integração | (fora da grade) |
| Resultado | sucesso implícito |
| Transação | presente no documento, pouco útil sem a frase |

Origem do buraco: em
[`backend/src/routes/operacao/comandas.ts`](../../backend/src/routes/operacao/comandas.ts)
o log de `KITCHEN_ORDER_CREATED` grava `pedidoNumero`, `qtdItens` e ids.
[`formatTransacaoDescricao`](../../backend/src/lib/transacao-log.ts) monta a frase fraca.
No mesmo fluxo, [`resumoComanda`](../../backend/src/lib/operacao/venda.ts) já devolve
`cliente.nome`, `cliente.telefone` e o `nome` de cada item — o dado existe e não entra
na frase.

### 5.2 Alvo (o que a mesma ação deve mostrar)

| Marco | Frase | Tela | Quem | SQL | Integração | Resultado |
|---|---|---|---|---|---|---|
| Início | Dono (dono@exemplo.invalid) iniciou o lançamento de Churrasquinho de boi na comanda de Cliente Exemplo / 27900000000 | Adicionar itens | dono@exemplo.invalid; Cliente Exemplo / 27900000000 | — | POST /api/operacao/comandas/:id/pedidos | em andamento |
| Meio (só se houver regra) | Estoque de Churrasquinho de boi aceitou a baixa de 1 un. | Adicionar itens | (mesmo) | UPDATE … / INSERT … | (mesma) | aceito |
| Fim | Adicionado Churrasquinho de boi à comanda de Cliente Exemplo / 27900000000 | Adicionar itens | (mesmo) | INSERT INTO "ItemComanda" (…) VALUES ($1, …) + parâmetros | POST /api/operacao/comandas/:id/pedidos | aceito |
| Erro (alternativa) | Erro ao adicionar Churrasquinho de boi à comanda de Cliente Exemplo / 27900000000: {motivo} | Adicionar itens | (mesmo) | o comando que falhou + parâmetros | (mesma) | exceção |

Tudo no mesmo número de transação. Meio só quando a regra decide (estoque, cozinha,
permissão, preço). Sem log por helper.

---

## 6. Onde cada peça entra (mapa, sem código neste passo)

| Peça | Onde | Situação |
|---|---|---|
| Frase de fim | `formatTransacaoDescricao` + metadata das rotas do inventário | Dado já no `resumoComanda`; frase não montada |
| E-mail do funcionário | Já no audit via contexto | Presente |
| Nome e telefone do cliente | Metadata / frase; portal hoje só id | Gap no portal |
| Tela | Inventário a partir da rota da requisição | Gap |
| SQL do Postgres | Cliente real: [`observed-prisma.ts`](../../backend/src/lib/observed-prisma.ts) via evento `query` | Gap deliberado (“Never capture SQL”); `createPrismaAuditExtension` não está ligado |
| Mirror no span | [`journey-span.ts`](../../backend/src/lib/journey-span.ts) + [`emit-audit-event.ts`](../../backend/src/lib/audit/emit-audit-event.ts) | Tentativa TAP-207; Gate 0 sem `event.action` no span |
| Grade Kibana | `JOURNEY_COLUMNS` em `jornada-kibana.mjs` | Colunas técnicas |

Primeira prova na instrumentação seguinte: o evento `query` do Prisma cai no mesmo
trace da frase de negócio.

Demais telas: [CINCO-PERGUNTAS.md](./CINCO-PERGUNTAS.md). Todas em **gap** no formato
deste relatório.

---

## 7. Fora de escopo deste mapa

- Métrica de host / container
- Health e ready
- Duplicar o log HTTP genérico já emitido
- Deploy PRD
- Abrir `app.*` paralelo ao prefixo de domínio já usado no armazenamento

---

## 8. Nota de implementação (não é a leitura)

Armazenamento continua com `event.action`, `entity.*`, `user.email`, `http.route`,
`trace.id` para o Gate 0 filtrar. Esses nomes não são coluna do investigador.

| Leitura | Armazenamento (Gate 0 / índice) |
|---|---|
| Frase | `message` |
| Tela | atributo de tela / inventário → rota |
| Quem | `user.email` ou `cliente.nome` + `cliente.telefone` |
| SQL | statement Postgres + params no documento de DB do trace |
| Integração | `http.route` |
| Transação | `trace.id` |
| Filtro interno | `event.action`, `entity.type`, `entity.id` |

SQL alvo: texto do Postgres (ex. `INSERT INTO "ItemComanda" …`), não o resumo
`create Comanda DATA {…}` do Prisma. Senha e token fora; valor de negócio do comando
permanece.
