-- TAP-223: conferência SÓ DE LEITURA antes da migration
-- 20261206130000_tap223_restrict_venda_caixa_unico.
--
-- Rodar (DEV):
--   docker exec -i cervejaria-db-dev sh -c 'psql -U "$POSTGRES_USER" -d cervejaria_dev -At -F " | "' \
--     < backend/scripts/tap223-conferencia-restrict-caixa.sql
-- Em PRD, só com autorização, pelo mesmo psql do contêiner do banco.
--
-- Saída: só ids e contagens (nenhum nome, telefone ou valor de cliente).
-- Regra de bloqueio: se a seção 1 listar qualquer linha, NÃO aplique a
-- migration (o índice único falharia). Resolva o caixa duplicado pelo fluxo
-- normal (fechamento administrativo) e rode de novo.
-- As seções 2 a 5 não bloqueiam a migration: mostram o que passa a ser
-- recusado ou apagado de forma explícita depois dela.

BEGIN TRANSACTION READ ONLY;

-- 1. BLOQUEIA: mais de um caixa ABERTO no mesmo ponto (a regra da aplicação
--    é um caixa aberto por ponto, de qualquer dia; lib/operacao/caixa.ts).
SELECT '1.caixa_aberto_duplicado' AS verificacao,
       "pontoVendaId",
       count(*) AS abertos,
       string_agg(id, ',' ORDER BY "abertoEm") AS sessoes
FROM quiosque."SessaoCaixaQuiosque"
WHERE status = 'ABERTO'
GROUP BY "pontoVendaId"
HAVING count(*) > 1;

SELECT '1.resumo_caixas_abertos' AS verificacao,
       count(*) AS abertos,
       count(DISTINCT "pontoVendaId") AS pontos
FROM quiosque."SessaoCaixaQuiosque"
WHERE status = 'ABERTO';

-- 2. Comandas CANCELADAS que hoje sumiriam em cascata ao excluir evento ou
--    cliente. Depois da migration os fluxos apagam essas comandas de forma
--    explícita; se alguma tiver pagamento ou conta a receber, o fluxo recusa.
SELECT '2.canceladas_com_financeiro' AS verificacao,
       count(*) AS comandas
FROM "Comanda" c
WHERE c.status = 'CANCELADA'
  AND (EXISTS (SELECT 1 FROM "Pagamento" p WHERE p."comandaId" = c.id)
       OR EXISTS (SELECT 1 FROM "ContaReceber" cr WHERE cr."comandaId" = c.id));

SELECT '2.canceladas_total' AS verificacao, count(*) AS comandas
FROM "Comanda" WHERE status = 'CANCELADA';

-- 3. Clientes que a regra da aplicação deixa excluir (sem comanda ABERTA ou
--    FECHADA, não-sistema) e que dependiam da cascata (têm comanda cancelada ou
--    pedido do portal).
SELECT '3.clientes_excluiveis_com_cancelada_ou_pedido' AS verificacao,
       count(*) AS clientes
FROM "Cliente" cl
WHERE cl."isSistema" = false
  AND NOT EXISTS (SELECT 1 FROM "Comanda" c WHERE c."clienteId" = cl.id AND c.status IN ('ABERTA', 'FECHADA'))
  AND (EXISTS (SELECT 1 FROM "Comanda" c WHERE c."clienteId" = cl.id)
       OR EXISTS (SELECT 1 FROM "PedidoCliente" pc WHERE pc."clienteId" = cl.id));

-- 4. Eventos que a regra da aplicação deixa excluir (sem sessão de caixa e só
--    com comandas canceladas) e que dependiam da cascata.
SELECT '4.eventos_excluiveis_com_cancelada' AS verificacao,
       count(*) AS eventos
FROM "Evento" e
WHERE NOT EXISTS (SELECT 1 FROM "SessaoCaixaEvento" s WHERE s."eventoId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "Comanda" c WHERE c."eventoId" = e.id AND c.status <> 'CANCELADA')
  AND EXISTS (SELECT 1 FROM "Comanda" c WHERE c."eventoId" = e.id);

-- 5. Pedidos do portal cujo cliente ou evento difere do da comanda. Com
--    Restrict, eles impedem excluir aquele cliente/evento (o fluxo responde 409).
SELECT '5.pedido_cliente_diferente_da_comanda' AS verificacao, count(*) AS pedidos
FROM "PedidoCliente" pc JOIN "Comanda" c ON c.id = pc."comandaId"
WHERE c."clienteId" IS DISTINCT FROM pc."clienteId";

SELECT '5.pedido_evento_diferente_da_comanda' AS verificacao, count(*) AS pedidos
FROM "PedidoCliente" pc JOIN "Comanda" c ON c.id = pc."comandaId"
WHERE c."eventoId" IS DISTINCT FROM pc."eventoId";

-- 6. Informativo: caixas de evento (modelo antigo) abertos em duplicidade.
--    Não entra no índice desta migration.
SELECT '6.caixa_evento_aberto_duplicado' AS verificacao, "eventoId", count(*) AS abertos
FROM "SessaoCaixaEvento"
WHERE status = 'ABERTO'
GROUP BY "eventoId"
HAVING count(*) > 1;

-- 7. Estado atual das FKs que a migration troca (r=RESTRICT, c=CASCADE, n=SET NULL).
SELECT '7.fk' AS verificacao, conrelid::regclass AS tabela, conname, confdeltype
FROM pg_constraint
WHERE contype = 'f'
  AND conname IN (
    'Comanda_eventoId_fkey', 'Comanda_clienteId_fkey', 'ItemComanda_comandaId_fkey',
    'Pagamento_comandaId_fkey', 'Pagamento_contaReceberId_fkey', 'Pagamento_sessaoCaixaEventoId_fkey',
    'PedidoCliente_comandaId_fkey', 'PedidoCliente_eventoId_fkey', 'PedidoCliente_clienteId_fkey',
    'PedidoQuiosque_comandaId_fkey')
ORDER BY conname;

ROLLBACK;
