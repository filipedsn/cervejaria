# Receitas: manter a trilha a cada mudança

Caminhos relativos a `backend/src/`. Confira o código atual antes de seguir o exemplo: os nomes aqui eram os vigentes em 2026-12.

## 1. Rota nova

1. **Catálogo.** Rotas do balcão (caixa, comanda, cozinha, bar, portal, auth) vão em `lib/functional/action-catalog.ts`. As demais áreas vão em `lib/functional/action-catalog-areas.ts`. A chave é `"MÉTODO /rota/com/:params"`, igual ao `routeOptions.url` do Fastify.

   ```ts
   'POST /api/operacao/comandas/:id/atendimento-balcao': {
     name: 'comanda.atender_balcao',
     entities: [out('pedido', 'atendidos[]')],
     describe: ({ output }) => {
       const n = pickPath(output, 'atendidos[]').length;
       return n ? `Balcão confirmou ${n} pedido(s) servido(s) sem preparo`
                : 'Nenhum pedido a confirmar no balcão (já servido ou cancelado)';
     },
   },
   ```

   - Use `name` no formato `objeto.verbo`, em português e com `_`.
   - Use `nameFor` quando a mesma rota muda de intenção pelo corpo (veja `estacaoSpecs`).
   - `entities` usa `out(tipo, caminho)` e `inp(tipo, caminho)`, com `pickPath` (`x[].y`).
   - `labels` só pode usar campos que já estejam no dicionário.
   - `describe` usa o número que a pessoa vê (comanda nº, pedido nº), produto e valor. Id interno não entra na frase.
   - Em `action-catalog-areas.ts`, a frase padrão é `<o que foi feito>: <nome do objeto>`, com `nomeDoObjeto`.
   - **Escrita sem `describe`** precisa de `frase: 'fato'` e de um fato de verdade no handler ou na regra. Para escrita sem transação, crie a frase em `lib/functional/frases-operacao.ts` (função pura, testada) e chame `addActionFact(fraseX(...))` **depois** que a mudança foi gravada. Prefira fato a `describe` quando a saída é grande (o snapshot da saída pode vir truncado) ou quando o número visível só existe no handler.
2. **Tradução** em `ACTION_LABELS` (`lib/functional/field-dictionary.ts`), por exemplo `'comanda.atender_balcao': 'Atendeu pedidos no balcão'`. É ela que aparece em "Recusado: <tradução> · …".
3. **Tela:** acrescente uma regra em `lib/audit/semantic-screen.ts`, com o nome de negócio da tela que chama a rota (use o rótulo do menu do app, em `frontend/src/components/NavIcons.tsx`). Regra mais específica vem antes da genérica; a primeira que casa vence. Rota sem tela reprova no portão.
4. **Entidade da rota:** se a rota traz um objeto novo em `/:id` ou `/:xId`, mapeie o segmento em `ROUTE_ENTITY` (`lib/audit-hooks.ts`) e documente `attributes.app.entity.<tipo>` no `FIELD_DICTIONARY`.
5. **Fatos de negócio:** se a regra grava `registrarTransacao`, a frase sai de `formatTransacaoDescricao` (`lib/transacao-log.ts`). Inclua no `metadata` os números visíveis (`numero`, `pedidoNumero`), não só ids. Frases de domínio com várias variantes ficam num módulo próprio, como `cancelamento.ts` e `auth-trail.ts`, usando `addActionFact` e `setActionLabel`.
6. **Identidade:** se a sessão nasce na rota (login, portal), chame `setActionIdentity` com o ator certo (`cliente-pdv`, `cliente` ou `usuario`).
7. **Teste** em `lib/functional/functional-trail.test.ts`: o nome, a frase de sucesso, a frase de recusa e as entidades. Os testes existentes seguem dois estilos; use um deles:
   - monte o escopo à mão (`createActionScope`, `applyActionCatalog`) e chame `buildFunctionalDocument`;
   - suba um Fastify mínimo com `registerAuditHooks` e uma rota de teste, para cobrir o caminho do hook, como nos testes de `http_409` e `validacao`.
8. **Portões:** rode `scripts/obs/functional-route-coverage.ts`. Todas as listas devem sair vazias: `semNome`, `semTraducao`, `semTela`, `semEmissao`, `escritaSemFrase`. O script regrava `docs/observability/INVENTARIO-ROTAS.md`: inclua o arquivo no commit, porque o CI (`npm run obs:route-coverage`) falha se ele estiver desatualizado. Depois rode `npm run test:unit` e o gerador do dicionário (`md` e `kibana`).
9. **Inventário por área:** atualize `docs/observability/CINCO-PERGUNTAS.md` só se surgir área, tela ou fluxo de exceção novo; a lista rota a rota é a gerada.

Rota fora da trilha de propósito (health, prontidão, lote de eventos de UI, webhook técnico): acrescente o prefixo em `SKIP_ALWAYS_PREFIXES` (`lib/audit-hooks.ts`) **e** o motivo em `MOTIVO_FORA` no script de cobertura. Leitura que a tela repete sozinha não sai da trilha: vai para `POLLING_GET_PREFIXES` (§6).

## 2. Regra de negócio ou recusa nova

- Prefira `return reply.status(409).send({ error: '<mensagem em português que a tela mostra>' })`, ou lance `new DomainError('<CODIGO>', 409, '<mensagem>')` (`lib/domain-error.ts`, TAP-230) em vez de `Object.assign(new Error(...), { statusCode })`. O tratador central responde só `{ error }` (o código não sai na resposta) e o tipo do erro fica `http_<status>`; o código serve para o código decidir sem olhar o texto (ex.: portal com caixa fechado).
  - A mensagem vira o motivo em "Recusado: <tradução> · <mensagem>".
  - Mensagens técnicas em inglês ganham tradução em `ERRO_TRADUZIDO` (`action-catalog.ts`).
- Confira o tipo do erro:
  - recusa devolvida → `http_<status>`;
  - Zod → `validacao`;
  - Prisma → `P####`.
  Teste os dois caminhos quando a rota tiver os dois.
- Acrescente a recusa ao roteiro da simulação, se ela acontece no dia a dia.
- Recusas comuns de cancelamento ficam documentadas em `CANCEL_REJECTIONS`.

## 3. Campo novo na trilha

1. Chame `setActionLabel('app.<dominio>.<campo>', valor)` no ponto da regra, ou use `labels` no catálogo.
2. Acrescente uma linha ao `FIELD_DICTIONARY`:
   ```ts
   { field: 'attributes.app.<dominio>.<campo>', label: 'Rótulo curto', group: '<Grupo>',
     description: 'O que o valor significa, em linguagem do negócio.', when: 'Quando vem preenchido.',
     example: '<valor fictício>', pii: true /* se pode ter dado pessoal */ }
   ```
   Descrição e "Quando" somam no máximo 300 caracteres: há um teste para isso.
3. Se o campo servir para achar uma história, acrescente uma linha na tabela "Como achar uma história" do gerador (`scripts/obs/functional-dictionary.ts`).
4. Regenere `md` e `kibana` e confira a coluna no Discover do Kibana DEV.

## 4. Fluxo de várias etapas

Exemplos: cancelamento com confirmação da estação, pedido do portal, encerramento do caixa.

- Todas as etapas gravam a mesma entidade (`item_comanda`, `pedido`, `comanda`, `caixa_sessao`).
- Use um campo de tipo que diga a etapa (como `app.cancelamento.tipo`: `pendente` → `confirmado`).
- Documente o cenário em `CANCEL_SCENARIOS`, ou numa estrutura irmã, para sair na página do dicionário.

## 5. Job ou rotina sem requisição

**Lacuna conhecida (2026-12):** hoje só as requisições HTTP abrem escopo (`audit-hooks.ts`, `onRequest`). O job de renovação da agenda e o poller de alertas do Kibana (`lib/kibana-alert-poller.ts`) ainda não geram documento funcional, e o SQL deles conta em `unattributedStatementCount()`. Ao criar ou mexer num job, avise o usuário dessa lacuna e proponha fechá-la assim:

- abra um escopo (`createActionScope`) no início de cada execução, dentro do contexto de telemetria, com o ator `system`;
- chame `setActionName('<job>.<verbo>')` e registre uma frase com o resultado ("Job gerou 4 ocorrências da agenda X");
- no fim, monte e emita o documento com `buildFunctionalDocument` e `emitFunctionalRecord`, como o `onResponse` faz;
- acrescente o nome ao `ACTION_LABELS` e um teste.

## 6. Consulta de atualização automática (polling)

- Se uma tela nova consulta uma rota GET a cada poucos segundos, acrescente o prefixo em `POLLING_GET_PREFIXES` (`lib/functional/polling-gate.ts`). O hook passa a emitir 1 documento por pessoa + empresa + rota a cada `POLLING_WINDOW_MS` (10 min), com `app.consulta.automatica` e `app.consulta.omitidas`, e falha sempre gera documento.
- Não use o skip de audit para "silenciar" uma rota: o portão reprova rota de negócio sem emissão.
- Na prova no DEV, chamadas repetidas dentro da janela **não** geram documento: tire-as do roteiro antes de rodar o validador.

## 7. Ação com muito SQL

- O detalhe por execução vai até `MAX_EXECUTIONS_PER_ACTION` (300). Além disso, `recordExecution` agrega por texto (até `MAX_OVERFLOW_STATEMENTS` textos distintos) e o documento soma tudo em `statements`, `max_repeats`, `failed_count` e `app.database.sem_detalhe`. Não aumente o limite para "ver tudo": o tamanho do documento importa; a contagem já é completa.

## 8. Revisão de PR (checklist)

- [ ] Toda rota nova ou alterada tem entrada no catálogo, tradução e tela, e a cobertura passou (`INVENTARIO-ROTAS.md` regenerado no mesmo commit).
- [ ] As escritas têm frase de negócio (`describe` ou `frase: 'fato'` com `addActionFact`), não a genérica.
- [ ] Leitura repetida pela tela está em `POLLING_GET_PREFIXES`, não fora da trilha.
- [ ] Mensagens novas em UTF-8 correto (sem "Ã§", "Ã£").
- [ ] As recusas têm mensagem em português, e os testes cobrem a frase "Recusado:" e o `app.erro.tipo`.
- [ ] As frases usam número visível, sem id interno, senha, token ou e-mail de terceiros.
- [ ] Os campos novos estão no dicionário, e a página foi regenerada no mesmo commit.
- [ ] O fluxo de várias etapas liga as etapas pela mesma entidade.
- [ ] Nada liga a trilha nem muda índice em produção.
