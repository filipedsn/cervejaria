# TAP-221 — limpeza do banco do modelo antigo (runbook)

> **Situação em 2026-12-11: expand/contract em dois deploys (opção 2 abaixo).** A migration
> destrutiva saiu da `main` para o código do TAP-221 publicar primeiro, sem DROP. As tabelas
> continuam no banco e no `schema.prisma`, sem uso no código. A migration volta numa PR
> própria (commit `2ed2bf0d` da branch `chore/tap-221-limpeza-banco`), publicada só depois do
> passo 1 (exportação) e com `allow_destructive=true`.

> **Em PRD, rode a exportação com autorização do usuário antes do deploy.** A migration
> `20261206120000_tap221_remover_tabelas_migracao_pdv` apaga tabelas (é destrutiva). Sem o
> arquivo exportado e conferido, não publique.

## O que sai e o que fica

| Sai (DROP) | Por quê |
|---|---|
| `quiosque.PdvMigrationRun`, `quiosque.PdvMigrationBatch`, `quiosque.PdvMigrationMap` | Registro da ferramenta de migração PDV. Todas as execuções estão `COMPLETED` desde 2026-10-18. O mapa guarda nome e telefone de clientes em `sourcePayload`. Nenhum código vivo lê. |
| `PdvCategoriaTransformacaoProduto`, `PdvCategoriaTransformacaoCategoria`, `ProdutoMigracaoMapa` | Evidência da transformação de categorias e do backfill do catálogo, já aplicados. |
| `ProdutoOpcionalGrupo`, `ProdutoOpcional`, `EventoSerieExclusao`, `MovimentoCaixaEvento` | Vazias e sem uso desde o TAP-220. |
| Tipos `quiosque.PdvMigrationRunStatus`, `quiosque.PdvMigrationBatchStatus`, `TipoMovimentoCaixaEvento` | Só serviam a essas tabelas. |
| FK `ItemComandaOpcional_opcionalId_fkey` | Apontava para `ProdutoOpcional`. A coluna `ItemComandaOpcional.opcionalId` **fica** (sempre nula). |

Ficam, por serem histórico financeiro: `Evento`, `SessaoCaixaEvento`, comandas, pagamentos, `EventoProduto`, `TapMontagem`, `PedidoCliente`. `TransacaoLog` também fica (a retenção é decisão do TAP-227).

No código saíram os scripts e runners da migração PDV e os comandos npm `qa:pdv-isolated`, `qa:pdv-disposable`, `qa:pdv-representative`, `qa:pdv-sequenced-disposable`, `plan:pdv-dev-cutover`, `qa:pdv-finance-disposable`, `qa:pdv-commerce-disposable`, `qa:pdv-catalog-disposable`, `qa:pdv-gamified-category`, `qa:pdv-sessions-disposable`, `inventory:pdv-dev:readonly` e `test:pdv-inventory-summary`. A transformação `prisma/transformations/pdv-gamified-categories-v1.sql` (e o rollback dela) também saiu: ela grava em tabelas que deixam de existir. Os documentos antigos que citam esses itens ganharam a nota "Removido em TAP-221".

## Ordem em PRD

1. **O TAP-220 precisa estar em PRD antes.** O código anterior ao TAP-220 lê `EventoSerieExclusao`, `MovimentoCaixaEvento` e `ProdutoOpcionalGrupo`. O código anterior ao TAP-221 ainda carrega a relação `ItemComandaOpcional.opcional` (cozinha, cancelamento de item, estorno de estoque e dashboard de produtos). Depois do DROP, esse código quebra nessas telas.
2. **Opção mais segura (expand/contract em dois deploys):** publicar primeiro o código deste item sem a migration e, num segundo deploy, a migration. A PR traz a migration num commit separado, para facilitar essa divisão.
3. **Opção em um deploy:** o `deploy-prd.sh` aplica a migration com a API antiga ainda no ar e só então troca o contêiner. Há uma janela de segundos em que a API antiga pode falhar nas telas acima. Se o deploy falhar depois da migration, o rollback automático volta só o código. Nesse caso, restaure as tabelas (seção "Volta") antes de deixar a versão antiga servindo.

## Passo 1 — exportar (PRD, só com autorização)

Pelo SSH de administração (Tailscale), na pasta da aplicação no VPS, com o código deste item já sincronizado ou com o script copiado:

```bash
bash backend/scripts/exportar-tabelas-migracao-pdv.sh \
  --container cervejaria-db \
  --destino <pasta fora da pasta da aplicação>
```

- O destino é obrigatório e precisa ficar fora do repositório. O script recusa uma pasta dentro dele.
- Usuário e banco vêm do próprio contêiner (`POSTGRES_USER`/`POSTGRES_DB`). Se não houver, passe `--usuario` e `--banco` com os valores do `backup-postgres.env` (sem imprimir o arquivo).
- O script falha se faltar alguma das 10 tabelas, se o arquivo ficar vazio ou se o `pg_restore --list` não achar os dados das 10 tabelas.
- A saída é só o caminho, o tamanho e o sha256. Ao lado do arquivo fica um `.sha256`.
- O arquivo tem dado pessoal (nome e telefone no mapa da migração). Trate como backup: não copie para o repositório nem para chat.

Confira antes de seguir: `sha256sum -c <arquivo>.sha256` e tamanho diferente de zero. No DEV, o arquivo ficou com cerca de 5,9 MB.

## Passo 2 — publicar

A esteira "Deploy PRD (VPS)" vai marcar a migration como `DESTRUCTIVE` (migration-guard). Ela só passa rodando o workflow manualmente com `allow_destructive=true`, com aprovação humana no environment `production`. O `deploy-prd.sh` faz o backup completo pré-deploy e ensaia a migration numa cópia antes de aplicar.

## Passo 3 — conferir

Contagens no banco de PRD (só números):

```sql
SELECT to_regclass('quiosque."PdvMigrationMap"') IS NULL AS map_saiu,
       to_regclass('public."ProdutoOpcional"') IS NULL AS opcional_saiu,
       to_regclass('public."EventoSerieExclusao"') IS NULL AS exclusao_saiu;
SELECT count(*) FROM "Comanda";
SELECT count(*) FROM "Pagamento";
SELECT count(*) FROM "Evento";
SELECT count(*) FROM "Cliente";
```

Compare comandas, pagamentos, eventos e clientes com as contagens de antes do deploy. Depois, `prisma migrate status` deve dizer que o schema está em dia, e o smoke público da esteira deve passar.

## Volta

- **Código:** reverter a PR. Não volte o código para antes do TAP-221 sem restaurar as tabelas (ver "Ordem em PRD").
- **Dados:** restaurar a partir do arquivo exportado. Os tipos enum não vão no dump (o `pg_dump -t` só leva tabelas); crie-os antes:

```bash
docker exec -i cervejaria-db psql -U "$PGUSER" -d "$PGDATABASE" -v ON_ERROR_STOP=1 <<'SQL'
CREATE TYPE "quiosque"."PdvMigrationRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'BLOCKED', 'FAILED');
CREATE TYPE "quiosque"."PdvMigrationBatchStatus" AS ENUM ('PROCESSING', 'CONFIRMED', 'BLOCKED');
CREATE TYPE "public"."TipoMovimentoCaixaEvento" AS ENUM ('SUPRIMENTO', 'SANGRIA');
SQL
docker exec -i cervejaria-db pg_restore -U "$PGUSER" -d "$PGDATABASE" --no-owner --no-acl --exit-on-error \
  < <arquivo>.dump
docker exec -i cervejaria-db psql -U "$PGUSER" -d "$PGDATABASE" -v ON_ERROR_STOP=1 -c \
  'ALTER TABLE "public"."ItemComandaOpcional" ADD CONSTRAINT "ItemComandaOpcional_opcionalId_fkey" FOREIGN KEY ("opcionalId") REFERENCES "public"."ProdutoOpcional"("id") ON DELETE SET NULL ON UPDATE CASCADE;'
```

O ledger `_prisma_migrations` continua com a migration do TAP-221 marcada como aplicada. Isso é esperado no rollback só de código (o migration-guard reporta `ROLLBACK_OVER`). No DEV, o arquivo foi restaurado num banco descartável (tipos + `pg_restore` das seções pre-data e data) e as contagens bateram com as de antes do DROP.

## Empresas de teste (etapa C)

Não há fluxo seguro de exclusão de empresa: o admin só ativa e desativa (`PATCH /api/admin/cervejarias/:id/ativo`). Várias relações com a empresa são `onDelete: Restrict`, e apagar em cascata mexeria em comandas e pagamentos. Por isso nada foi apagado. Empresas de teste encontradas no DEV (cópia do PRD de 2026-12-04):

| id | slug | ativa | vendas |
|---|---|---|---|
| `cmr9yfsdd0001hvtku98n4cjd` | `demo-chopp` | não | 2 comandas fechadas, R$ 20,00 em PIX (as 2 comandas de evento sem mapeamento para o PDV, ver TAP-218) |
| `cmu78vehi009hhv80bfwo5d6v` | `lanchonete` | não | nenhuma |
| `cmwqwnq8m12cel6013r5h2sok` | `empresa-teste` | **sim** | nenhuma |

Passo proposto (precisa de decisão e autorização):

1. Curto prazo, sem código novo: manter `demo-chopp` e `lanchonete` inativas e desativar `empresa-teste` pelo próprio admin. Empresa inativa não entra nas telas canônicas.
2. Se quiserem apagar de fato: criar um fluxo de "excluir empresa de teste" no admin, que só aceita empresa inativa e sem pagamento (ou com confirmação explícita para a `demo-chopp`). Ele apaga numa transação, na ordem das FKs, e registra a ação na trilha. Primeiro no DEV, depois em PRD com autorização.

## Chaves de idempotência antigas (etapa D)

A API apaga uma vez por dia as linhas de `quiosque.PortalPedidoOperacaoRequest` com mais de 30 dias. Ela roda na subida e depois a cada 24 h, em lotes de 500 (no máximo 40 lotes por rodada), e pula a rodada quando as escritas estão bloqueadas para manutenção. O código fica em `backend/src/lib/operacao/limpeza-idempotencia.ts`. A rotina não tem requisição, então não entra na trilha funcional: ela só gera log técnico. A tabela também guarda as chaves da venda avulsa e da cobrança (TAP-213), e o corte de 30 dias vale para elas. Nenhuma coluna mudou.
