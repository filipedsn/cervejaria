# TAP-223 — o banco protege venda fechada (Restrict e caixa único)

Migration: `backend/prisma/migrations/20261206130000_tap223_restrict_venda_caixa_unico/`.
Fase **expand**: não apaga tabela, coluna nem dado. O `migration-guard.sh` não a marca como destrutiva.

## O que muda

| Relação (filho → pai) | Antes | Depois | Por quê |
|---|---|---|---|
| `Comanda.eventoId → Evento` | CASCADE | RESTRICT | excluir evento apagava as vendas dele |
| `Comanda.clienteId → Cliente` | CASCADE | RESTRICT | excluir cliente apagava as comandas dele |
| `ItemComanda.comandaId → Comanda` | CASCADE | RESTRICT | o que foi vendido não some com a comanda |
| `Pagamento.comandaId → Comanda` | CASCADE | RESTRICT | o que foi recebido não some com a comanda |
| `Pagamento.contaReceberId → ContaReceber` | SET NULL | RESTRICT | o recebimento não perde a conta que quitou |
| `Pagamento.sessaoCaixaEventoId → SessaoCaixaEvento` | SET NULL | RESTRICT | o pagamento não perde o caixa do evento que o recebeu |
| `PedidoCliente.eventoId / comandaId / clienteId` | CASCADE | RESTRICT | o pedido do portal fica com a comanda |
| `PedidoQuiosque.comandaId → Comanda` | CASCADE | RESTRICT | o pedido da fila fica com a comanda |

Índice novo: `quiosque."SessaoCaixaQuiosque_pontoVendaId_aberto_key"`, único em `("pontoVendaId") WHERE status = 'ABERTO'` — um caixa aberto por ponto, de qualquer dia, a mesma regra de `lib/operacao/caixa.ts`. O Prisma 6 não expressa índice parcial; ele existe só no SQL da migration (o `prisma migrate diff` não o lista, então o `known-drift.sql` não muda por causa dele).

Ficam em CASCADE, de propósito, os detalhes que só existem com o pai (o pai já está protegido): `ItemComandaOpcional → ItemComanda`, `PedidoClienteItem → PedidoCliente`, `PedidoQuiosqueStatusHistorico → PedidoQuiosque`, `ClienteEstatisticas → Cliente`, `EventoProduto → Evento`, `SessaoCaixaProdutoQuiosque → SessaoCaixaQuiosque` e as ligações com `Cervejaria` (excluir empresa com venda passa a falhar porque comanda, cliente e evento ficam presos pelos RESTRICT acima).

## Fluxos de exclusão ajustados no código

- **Excluir cliente** (`DELETE /api/clientes/:id`): a regra continua (só sem comanda aberta ou fechada). As comandas **canceladas** ficam e só perdem o vínculo com o cliente (antes eram apagadas). Outro histórico ligado (pedido do portal) → 409.
- **Excluir evento** e **reverter evento para agendado**: as comandas canceladas são apagadas de forma explícita (`lib/comanda-exclusao.ts`), como a cascata fazia. Se alguma tiver pagamento ou conta a receber → 409, sem apagar nada.
- **Unir clientes**: as contas a receber da ficha de origem passam para a de destino (sem isso o delete da origem falhava pelo RESTRICT que já existia).
- **Abrir caixa**: se o índice recusar (corrida que escapou da trava), responde 400 "O caixa deste ponto já está aberto".

## Aplicar (DEV agora; PRD só com autorização)

1. Conferência só de leitura:
   `docker exec -i <contêiner do banco> sh -c 'psql -U "$POSTGRES_USER" -d <banco> -At -F " | "' < backend/scripts/tap223-conferencia-restrict-caixa.sql`
   Se a seção `1.caixa_aberto_duplicado` listar linhas, **pare**: feche o caixa duplicado pelo fluxo normal e rode de novo.
2. Backup das tabelas alteradas (`pg_dump -Fc` de `Comanda`, `ItemComanda`, `Pagamento`, `PedidoCliente`, `quiosque.PedidoQuiosque`, `quiosque.SessaoCaixaQuiosque`); anote tamanho e sha256. Em PRD vale o backup diário + o off-site já existentes, mais este recorte.
3. Aplicar: a esteira roda `prisma migrate deploy`; no DEV, `node scripts/run-with-env.mjs development npx prisma migrate deploy` em `backend/`.
4. Conferir: a seção 7 da conferência mostra `r` nas 10 FKs; `pg_indexes` mostra o índice parcial.

## Down

`backend/scripts/tap223-down-restrict-caixa.sql` (transação única): remove o índice e recria cada FK com a ação anterior (inclusive `Pagamento_contaReceberId_fkey` com `ON UPDATE NO ACTION`, como era). Não toca em dado. Só apague a linha da migration em `_prisma_migrations` (comentada no fim do script) se o código também voltar para antes do TAP-223.

Rollback só de código (sem o down) é seguro: o código anterior funciona com o schema novo; a diferença é que excluir evento/cliente que dependia da cascata vira 500 em vez de 409.

Testado no DEV em banco descartável criado do zero pelas migrations: `up → down` deixa o `prisma migrate diff` idêntico ao da `main` (mesmo `known-drift.sql`), e `down → up` volta ao `known-drift.sql` novo.
