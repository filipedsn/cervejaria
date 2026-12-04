# Prova no DEV: simulação, cenários, validação e limpeza

Tudo aqui roda **só no DEV**: API `127.0.0.1:3002`, Postgres `localhost:5434` e Elastic/Kibana locais. Os scripts recusam qualquer outro host. Comandos a partir de `backend/`.

## 1. Antes de começar

- A API precisa estar no ar com a versão atual: `curl -s http://127.0.0.1:3002/api/health` deve responder 200. O `tsx watch` deste projeto **não** recarrega de forma confiável: confira a data de criação do processo `src/index.ts` e, se for anterior às suas edições, reinicie o ambiente da raiz do repositório com `npm run dev:stop` e `npm run dev:start` (cerca de 15 s até a API responder).
- A trilha precisa estar ligada no `.env.development`: `FUNCTIONAL_TRAIL=1` e `PRISMA_SQL_CAPTURE=driver`.
- A empresa de referência é o **Churrasquinho do Thiago** (`churrasquinho-do-thiago`). A configuração dela no DEV:
  - não tem bar: pedido sem preparo é confirmado em `POST /api/operacao/comandas/:id/atendimento-balcao`;
  - permite fechar a comanda com pedido ainda na cozinha;
  - o cardápio do turno filtra os produtos vendáveis.

  Confira a configuração atual em `GET /api/operacao/contexto` antes de supor o fluxo.
- Perfil de dia típico (uma quarta-feira real):
  - caixa das 16h30 às 23h40, com cerca de 100 comandas e pico entre 18h e 20h;
  - cerca de 80% dos pedidos pelo portal, quase tudo passa pela cozinha;
  - formas de pagamento por ordem de uso: crédito, PIX, débito, dinheiro;
  - poucas contas pendentes, cancelamentos e descontos.

  Recalcule esse perfil com consultas agregadas quando quiser outro dia, sem copiar dado pessoal para relatório ou commit.

## 2. Scripts

| Script | Para quê |
|---|---|
| `scripts/obs/functional-simulacao-dia-dev.ts <slug> [--usar-caixa-aberto \| --encerrar-caixa-esquecido]` | O dia completo: cerca de 180 ações de dono, atendente, clientes do portal e anônimos, com sucesso e exceção. Dados fictícios: clientes "Sim …", telefones `2790002xxxx` e atendentes `sim-atendente-*@example.invalid` |
| `scripts/obs/functional-scenario-caixa-dev.ts [pontoVendaId]` | Ciclo do caixa |
| `scripts/obs/functional-scenario-cancelamentos-dev.ts <pontoVendaId>` | Todos os tipos de cancelamento |
| `scripts/obs/functional-scenario-areas-dev.ts <pontoVendaId>` | Áreas fora do balcão |
| `scripts/obs/functional-trail-dev-validate.ts` | Dono sintético (senha aleatória, apagado no fim), ações reais e conferência no Elastic |

Telefones fictícios: prefixo `2790002xxxx` (simulação do dia) e `2790000xxxx` (rodada de 2026-12-04). O Brasil não tem faixa reservada para teste; o prefixo e o nome "Sim …" é que marcam o fictício.

**No DEV a autonomia é total** (decisão do usuário em 2026-12-04): altere valores e configurações das empresas para provar o caminho de sucesso de verdade, em vez de regravar o mesmo valor. Registre na prova o que mudou. Em produção, nada muda sem autorização explícita.

Como a empresa de referência está montada (desde a rodada 4):

- **PDV único** (modo canônico): torneira pertence ao ponto de venda, não a trailer. `POST /api/trailers` devolve 409 e `POST /api/taps` leva `pontoVendaId`.
- **Torneiras ligadas**, com as taps 1–3 e os chopes "Sim Chope Pilsen" e "Sim Chope IPA".
- Chope novo se cadastra em `POST /api/operacao/produtos` com o `categoriaPdvId` da categoria Chope. A rota antiga `POST /api/produtos` cria o produto **sem** ponto de venda, e a torneira o recusa ("Chope inválido").
- O PDV não tinha ranking de chope na rodada 3 (`GET /api/ranking/pdv/:id` devolvia 404).

Para provar o excedente de SQL (mais de 300 comandos numa ação), lance um pedido de 60 linhas de produtos sem preparo: deu 549 comandos, dos quais 249 sem detalhe (`app.database.sem_detalhe`). Antes, dê entrada no estoque desses produtos.

Cada script roda com `node --import ../scripts/node24-tsx-host.mjs --import tsx <script> …`.

A simulação lê o dono das variáveis `SIM_EMAIL` e `SIM_SENHA`. O usuário fornece esses valores. Nunca os grave em arquivo e nunca os repita.

Se já houver caixa aberto, escolha entre operar dentro dele (`--usar-caixa-aberto`) e encerrar o caixa esquecido de forma administrativa (`--encerrar-caixa-esquecido`). Neste último caso, registre na prova as comandas reais que foram canceladas.

Notas sobre o comportamento do roteiro:

- O portal tem limite de 10 aberturas por minuto por IP. O roteiro espera e repete quando recebe 429.
- O roteiro registra cada passo com `correlationId` e grava o resultado em JSON.

## 3. Conferir no Elastic DEV

- O índice é `logs-functional.otel-dev`. Os documentos chegam em lote, de 30 a 60 segundos depois. Consulte em laço.
- Busque com `terms` em `attributes.correlationId`, passando os ids do roteiro (funcionou na rodada 4). Outra opção é buscar por janela de tempo (`@timestamp >= now-20m`) e cruzar os ids localmente. Se faltar documento, espere o lote seguinte e repita a busca.
- A credencial do Elastic DEV está em `deploy/observability/.env.observability`. Leia-a no script, sem imprimir.
- Valide com o script da skill `functional-observability`:
  ```bash
  python ~/.claude/skills/functional-observability/scripts/validar_trilha.py --run <roteiro.json> --hits <busca.json> \
    --perfil .claude/skills/trilha-funcional-cervejaria/references/perfil-campos.json --segredos "$SIM_SENHA"
  ```
  O perfil traduz os nomes do contrato para os deste projeto (`attributes.correlationId`, `app.action.name`, `app.summary`, `actor.type`, `empresa.name`/`cervejaria.id`, `app.erro.tipo`). Sem ele, o script procura os nomes do contrato e não acha nada.
  O esperado é:
  - um documento por passo;
  - autores certos (`usuario`, `cliente-pdv` e `anonymous` só em senha errada, info pública, telefone inválido e pedido sem sessão);
  - toda recusa com frase e `app.erro.tipo`;
  - nenhum segredo.

## 4. Limpeza (pela API, para ficar na trilha)

1. Cancele as comandas "Sim …" abertas com `POST /api/operacao/comandas/:id/cancelar`. Comanda com pagamento não pode ser cancelada.
2. Os pedidos da cozinha dessas comandas ficam em `CANCELAMENTO_PENDENTE`. Confirme-os pelo **pedido inteiro**: `PATCH /api/operacao/cozinha/:pedidoId/status` com `{ status: 'CANCELADO', expectedStatus: 'CANCELAMENTO_PENDENTE' }`. A confirmação por item (`…/itens/:itemId/confirmar-cancelamento`) devolve 409 nesse caso.
3. Pedidos parados em comandas já fechadas: leve-os até ENTREGUE (`EM_PREPARO` → `PRONTO` → `ENTREGUE`, sempre com `expectedStatus`). Pedido sem preparo devolve 404 ("não é da cozinha") e não bloqueia nada.
4. O fechamento do caixa exige zero comandas abertas e zero pedidos de cozinha pendentes:
   - fechamento normal: `POST /api/operacao/caixa/fechar`, com os valores contados;
   - caixa esquecido de outro dia: `POST /api/operacao/caixa/sessoes/:id/encerramento-administrativo`, com `motivo`. Não pede contagem e deixa a conferência financeira pendente.
5. No DEV não é preciso perguntar antes de alterar comanda ou caixa que não seja da simulação, mas registre na prova o que foi alterado.
6. Confira no Elastic que as ações de limpeza também viraram um documento cada.

## 5. Registrar a prova

Acrescente uma seção em `docs/observability/PROVA-DEV-TRILHA-FUNCIONAL.md` com: data, commit base, escopo, número de chamadas e de documentos esperados, problemas do validador (0), contagem por ator, recusas por tipo de erro, segredos (0), estado final (caixas e comandas abertos) e o que não foi exercitado (e por quê). Sem dado pessoal: nem nome de conta real, nem telefone fora do prefixo fictício.
