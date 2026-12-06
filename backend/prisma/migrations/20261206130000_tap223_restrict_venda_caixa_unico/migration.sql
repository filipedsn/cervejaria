-- TAP-223: o banco protege venda fechada e garante um caixa aberto por ponto.
--
-- Fase expand: nenhuma coluna, tabela ou dado sai. Só troca a ação ON DELETE
-- de FKs (CASCADE/SET NULL -> RESTRICT) e cria um índice único parcial.
--
-- ANTES de aplicar (DEV ou PRD), rode a conferência só de leitura
-- backend/scripts/tap223-conferencia-restrict-caixa.sql. Se a seção 1 listar
-- algum ponto com mais de um caixa ABERTO, o CREATE UNIQUE INDEX falha: não
-- aplique; feche o caixa duplicado pelo fluxo normal e rode de novo.
--
-- Código anterior com o schema novo: lê e escreve igual. O que muda é que
-- excluir evento/cliente que só tenha comanda cancelada passa a ser recusado
-- pelo banco (500 no código anterior, 409 no código deste PR). Rollback só de
-- código é seguro; para voltar o schema, use o down abaixo.
--
-- DOWN (manual, documentado em docs/ops/tap-223-restrict-caixa-unico.md):
--   DROP INDEX IF EXISTS "quiosque"."SessaoCaixaQuiosque_pontoVendaId_aberto_key";
--   e recriar cada FK abaixo com a ação anterior (CASCADE ou SET NULL).

-- Comanda: excluir evento ou cliente não apaga mais a venda.
ALTER TABLE "public"."Comanda" DROP CONSTRAINT "Comanda_eventoId_fkey";
ALTER TABLE "public"."Comanda" ADD CONSTRAINT "Comanda_eventoId_fkey"
  FOREIGN KEY ("eventoId") REFERENCES "public"."Evento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."Comanda" DROP CONSTRAINT "Comanda_clienteId_fkey";
ALTER TABLE "public"."Comanda" ADD CONSTRAINT "Comanda_clienteId_fkey"
  FOREIGN KEY ("clienteId") REFERENCES "public"."Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- O que foi vendido e recebido não some com a comanda.
ALTER TABLE "public"."ItemComanda" DROP CONSTRAINT "ItemComanda_comandaId_fkey";
ALTER TABLE "public"."ItemComanda" ADD CONSTRAINT "ItemComanda_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."Pagamento" DROP CONSTRAINT "Pagamento_comandaId_fkey";
ALTER TABLE "public"."Pagamento" ADD CONSTRAINT "Pagamento_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Pagamento não perde a conta a receber nem o caixa do evento que o recebeu.
-- (ON UPDATE CASCADE alinha a FK da conta ao schema.prisma: sai do known-drift.)
ALTER TABLE "public"."Pagamento" DROP CONSTRAINT "Pagamento_contaReceberId_fkey";
ALTER TABLE "public"."Pagamento" ADD CONSTRAINT "Pagamento_contaReceberId_fkey"
  FOREIGN KEY ("contaReceberId") REFERENCES "public"."ContaReceber"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."Pagamento" DROP CONSTRAINT "Pagamento_sessaoCaixaEventoId_fkey";
ALTER TABLE "public"."Pagamento" ADD CONSTRAINT "Pagamento_sessaoCaixaEventoId_fkey"
  FOREIGN KEY ("sessaoCaixaEventoId") REFERENCES "public"."SessaoCaixaEvento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Pedidos (portal e fila da cozinha) ficam com a comanda.
ALTER TABLE "public"."PedidoCliente" DROP CONSTRAINT "PedidoCliente_eventoId_fkey";
ALTER TABLE "public"."PedidoCliente" ADD CONSTRAINT "PedidoCliente_eventoId_fkey"
  FOREIGN KEY ("eventoId") REFERENCES "public"."Evento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."PedidoCliente" DROP CONSTRAINT "PedidoCliente_comandaId_fkey";
ALTER TABLE "public"."PedidoCliente" ADD CONSTRAINT "PedidoCliente_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."PedidoCliente" DROP CONSTRAINT "PedidoCliente_clienteId_fkey";
ALTER TABLE "public"."PedidoCliente" ADD CONSTRAINT "PedidoCliente_clienteId_fkey"
  FOREIGN KEY ("clienteId") REFERENCES "public"."Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "quiosque"."PedidoQuiosque" DROP CONSTRAINT "PedidoQuiosque_comandaId_fkey";
ALTER TABLE "quiosque"."PedidoQuiosque" ADD CONSTRAINT "PedidoQuiosque_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Um caixa ABERTO por ponto (de qualquer dia), a mesma regra de
-- lib/operacao/caixa.ts. Índice parcial: o Prisma 6 não o expressa, por isso
-- fica só aqui e aparece no known-drift.sql.
CREATE UNIQUE INDEX "SessaoCaixaQuiosque_pontoVendaId_aberto_key"
  ON "quiosque"."SessaoCaixaQuiosque" ("pontoVendaId")
  WHERE "status" = 'ABERTO';
