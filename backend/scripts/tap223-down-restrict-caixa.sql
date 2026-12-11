-- TAP-223: DOWN da migration 20261206130000_tap223_restrict_venda_caixa_unico.
-- Volta as FKs à ação anterior e remove o índice de caixa único.
-- Runbook: docs/ops/tap-223-restrict-caixa-unico.md. Em PRD, só com autorização
-- e depois do backup. Não apaga nem altera dado.

BEGIN;

DROP INDEX IF EXISTS "quiosque"."SessaoCaixaQuiosque_pontoVendaId_aberto_key";

ALTER TABLE "public"."Comanda" DROP CONSTRAINT "Comanda_eventoId_fkey";
ALTER TABLE "public"."Comanda" ADD CONSTRAINT "Comanda_eventoId_fkey"
  FOREIGN KEY ("eventoId") REFERENCES "public"."Evento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."Comanda" DROP CONSTRAINT "Comanda_clienteId_fkey";
ALTER TABLE "public"."Comanda" ADD CONSTRAINT "Comanda_clienteId_fkey"
  FOREIGN KEY ("clienteId") REFERENCES "public"."Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."ItemComanda" DROP CONSTRAINT "ItemComanda_comandaId_fkey";
ALTER TABLE "public"."ItemComanda" ADD CONSTRAINT "ItemComanda_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."Pagamento" DROP CONSTRAINT "Pagamento_comandaId_fkey";
ALTER TABLE "public"."Pagamento" ADD CONSTRAINT "Pagamento_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Antes do TAP-223 esta FK era ON UPDATE NO ACTION (diferença conhecida do known-drift.sql).
ALTER TABLE "public"."Pagamento" DROP CONSTRAINT "Pagamento_contaReceberId_fkey";
ALTER TABLE "public"."Pagamento" ADD CONSTRAINT "Pagamento_contaReceberId_fkey"
  FOREIGN KEY ("contaReceberId") REFERENCES "public"."ContaReceber"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "public"."Pagamento" DROP CONSTRAINT "Pagamento_sessaoCaixaEventoId_fkey";
ALTER TABLE "public"."Pagamento" ADD CONSTRAINT "Pagamento_sessaoCaixaEventoId_fkey"
  FOREIGN KEY ("sessaoCaixaEventoId") REFERENCES "public"."SessaoCaixaEvento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."PedidoCliente" DROP CONSTRAINT "PedidoCliente_eventoId_fkey";
ALTER TABLE "public"."PedidoCliente" ADD CONSTRAINT "PedidoCliente_eventoId_fkey"
  FOREIGN KEY ("eventoId") REFERENCES "public"."Evento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."PedidoCliente" DROP CONSTRAINT "PedidoCliente_comandaId_fkey";
ALTER TABLE "public"."PedidoCliente" ADD CONSTRAINT "PedidoCliente_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."PedidoCliente" DROP CONSTRAINT "PedidoCliente_clienteId_fkey";
ALTER TABLE "public"."PedidoCliente" ADD CONSTRAINT "PedidoCliente_clienteId_fkey"
  FOREIGN KEY ("clienteId") REFERENCES "public"."Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "quiosque"."PedidoQuiosque" DROP CONSTRAINT "PedidoQuiosque_comandaId_fkey";
ALTER TABLE "quiosque"."PedidoQuiosque" ADD CONSTRAINT "PedidoQuiosque_comandaId_fkey"
  FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Só se o código também voltar para antes do TAP-223 (senão o próximo
-- migrate deploy reaplica a migration):
-- DELETE FROM "public"."_prisma_migrations"
--   WHERE migration_name = '20261206130000_tap223_restrict_venda_caixa_unico';

COMMIT;
