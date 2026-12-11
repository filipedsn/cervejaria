#!/usr/bin/env bash
# TAP-221 — exporta, antes do DROP, as tabelas da ferramenta de migração PDV e
# as tabelas vazias do modelo antigo (pg_dump -Fc, com dados, comprimido).
#
# Uso (DEV, Git Bash no PC):
#   bash backend/scripts/exportar-tabelas-migracao-pdv.sh \
#     --container cervejaria-db-dev --destino "C:\Users\...\backups-dev\tap-221"
# Uso (PRD, só com autorização do usuário; runbook em
# docs/ops/tap-221-limpeza-banco-modelo-antigo.md):
#   bash backend/scripts/exportar-tabelas-migracao-pdv.sh \
#     --container cervejaria-db --destino /caminho/fora/do/repo
#
# --usuario e --banco são opcionais: o padrão é POSTGRES_USER/POSTGRES_DB do
# próprio contêiner. O destino é obrigatório e precisa ficar fora do
# repositório (o mapa da migração guarda nome e telefone de clientes).
# Só imprime caminho, tamanho e sha256. Recusa terminar sem um arquivo não
# vazio que o pg_restore consiga ler com as 10 tabelas.
set -euo pipefail

TABELAS=(
  '"quiosque"."PdvMigrationRun"'
  '"quiosque"."PdvMigrationBatch"'
  '"quiosque"."PdvMigrationMap"'
  '"public"."PdvCategoriaTransformacaoProduto"'
  '"public"."PdvCategoriaTransformacaoCategoria"'
  '"public"."ProdutoMigracaoMapa"'
  '"public"."ProdutoOpcionalGrupo"'
  '"public"."ProdutoOpcional"'
  '"public"."EventoSerieExclusao"'
  '"public"."MovimentoCaixaEvento"'
)

falha() { echo "ERRO: $*" >&2; exit 1; }

CONTAINER=""
DESTINO=""
USUARIO=""
BANCO=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --container) CONTAINER="${2:-}"; shift 2 ;;
    --destino) DESTINO="${2:-}"; shift 2 ;;
    --usuario) USUARIO="${2:-}"; shift 2 ;;
    --banco) BANCO="${2:-}"; shift 2 ;;
    *) falha "argumento desconhecido: $1" ;;
  esac
done
[[ -n "$CONTAINER" ]] || falha "--container é obrigatório"
[[ -n "$DESTINO" ]] || falha "--destino é obrigatório (pasta fora do repositório)"

if command -v cygpath >/dev/null 2>&1; then DESTINO="$(cygpath -u "$DESTINO")"; fi
[[ "$DESTINO" == /* ]] || DESTINO="$PWD/$DESTINO"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
fora_do_repo() {
  case "$1/" in
    "$REPO"/*) falha "o destino fica dentro do repositório; use uma pasta fora dele" ;;
  esac
}
fora_do_repo "$DESTINO"
mkdir -p "$DESTINO"
DESTINO="$(cd "$DESTINO" && pwd -P)"
fora_do_repo "$DESTINO"
if git -C "$DESTINO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  falha "o destino fica dentro de um repositório git; use uma pasta fora dele"
fi

docker ps --format '{{.Names}}' | grep -qx "$CONTAINER" || falha "contêiner $CONTAINER não está rodando"
[[ -n "$USUARIO" ]] || USUARIO="$(docker exec "$CONTAINER" sh -c 'printf %s "$POSTGRES_USER"')"
[[ -n "$BANCO" ]] || BANCO="$(docker exec "$CONTAINER" sh -c 'printf %s "$POSTGRES_DB"')"
[[ -n "$USUARIO" && -n "$BANCO" ]] || falha "não deu para descobrir usuário/banco; passe --usuario e --banco"

ARGS=(-U "$USUARIO" -d "$BANCO" -Fc -Z 6 --no-owner --no-acl --strict-names)
for tabela in "${TABELAS[@]}"; do ARGS+=(-t "$tabela"); done

ARQUIVO="$DESTINO/tap221-tabelas-migracao-pdv-$(date -u +%Y%m%dT%H%M%SZ).dump"
PARCIAL="$ARQUIVO.parcial"
trap 'rm -f "$PARCIAL"' EXIT

docker exec "$CONTAINER" pg_dump "${ARGS[@]}" >"$PARCIAL" || falha "pg_dump falhou (nada foi exportado)"
[[ -s "$PARCIAL" ]] || falha "o arquivo exportado ficou vazio"

# Confere que o arquivo é legível e traz os dados das 10 tabelas.
DADOS="$(docker exec -i "$CONTAINER" pg_restore --list <"$PARCIAL" | grep -c ' TABLE DATA ' || true)"
[[ "$DADOS" == "${#TABELAS[@]}" ]] || falha "o arquivo tem $DADOS de ${#TABELAS[@]} tabelas com dados"

mv "$PARCIAL" "$ARQUIVO"
trap - EXIT
[[ -s "$ARQUIVO" ]] || falha "o arquivo final não existe ou está vazio"

TAMANHO="$(wc -c <"$ARQUIVO" | tr -d ' ')"
SHA256="$(sha256sum "$ARQUIVO" | cut -d' ' -f1)"
printf '%s  %s\n' "$SHA256" "$(basename "$ARQUIVO")" >"$ARQUIVO.sha256"
echo "arquivo: $ARQUIVO"
echo "tamanho: $TAMANHO bytes"
echo "sha256: $SHA256"
