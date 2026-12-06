-- TAP-221: limpeza do banco do modelo antigo (lixo, não histórico).
--
-- MIGRATION DESTRUTIVA (fase contract). O migration-guard do deploy a marca
-- como DESTRUCTIVE: a publicação em PRD só passa com allow_destructive=true.
-- Justificativa:
--   * PdvMigrationRun/Batch/Map, PdvCategoriaTransformacao* e ProdutoMigracaoMapa
--     são o registro da ferramenta de migração PDV (todas as execuções
--     COMPLETED desde 2026-10-18). Nenhum código vivo lê essas tabelas e o mapa
--     guarda nome e telefone de clientes em sourcePayload.
--   * ProdutoOpcionalGrupo, ProdutoOpcional, EventoSerieExclusao e
--     MovimentoCaixaEvento estão vazias e sem uso desde o TAP-220.
-- Ficam: Evento, SessaoCaixaEvento, comandas, pagamentos, EventoProduto,
-- TapMontagem, PedidoCliente (histórico financeiro). A coluna
-- ItemComandaOpcional.opcionalId fica (sempre nula); só perde a FK.
--
-- ANTES do deploy em PRD, com autorização do usuário, exporte as tabelas com
-- backend/scripts/exportar-tabelas-migracao-pdv.sh e confira tamanho e sha256.
-- Volta dos dados: pg_restore do arquivo exportado (runbook em
-- docs/ops/tap-221-limpeza-banco-modelo-antigo.md).
-- O código anterior ao TAP-220 lê EventoSerieExclusao, MovimentoCaixaEvento e
-- ProdutoOpcionalGrupo: não volte o código para antes do TAP-220 sem restaurar.

-- A única FK de tabela que fica apontando para uma tabela que sai.
ALTER TABLE "public"."ItemComandaOpcional" DROP CONSTRAINT IF EXISTS "ItemComandaOpcional_opcionalId_fkey";

-- Ferramenta da migração PDV (mapa primeiro: ele aponta para lote e execução).
DROP TABLE IF EXISTS "quiosque"."PdvMigrationMap";
DROP TABLE IF EXISTS "quiosque"."PdvMigrationBatch";
DROP TABLE IF EXISTS "quiosque"."PdvMigrationRun";
DROP TYPE IF EXISTS "quiosque"."PdvMigrationRunStatus";
DROP TYPE IF EXISTS "quiosque"."PdvMigrationBatchStatus";
DROP TABLE IF EXISTS "public"."PdvCategoriaTransformacaoProduto";
DROP TABLE IF EXISTS "public"."PdvCategoriaTransformacaoCategoria";
DROP TABLE IF EXISTS "public"."ProdutoMigracaoMapa";

-- Vazias e sem uso.
DROP TABLE IF EXISTS "public"."ProdutoOpcional";
DROP TABLE IF EXISTS "public"."ProdutoOpcionalGrupo";
DROP TABLE IF EXISTS "public"."EventoSerieExclusao";
DROP TABLE IF EXISTS "public"."MovimentoCaixaEvento";
DROP TYPE IF EXISTS "public"."TipoMovimentoCaixaEvento";
