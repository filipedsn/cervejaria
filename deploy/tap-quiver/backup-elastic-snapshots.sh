#!/usr/bin/env bash
# Cópia diária do repositório de snapshots do Elastic (SLM quiver-daily-prd, repositório quiver-fs) para
# fora do VPS, com o mesmo rclone/OneDrive do backup do Postgres. Sem ela, os snapshots ficam no mesmo
# disco do Elastic: perder o disco é perder a telemetria e o snapshot juntos.
# Configuração: mesmo backup-postgres.env do VPS (fora do Git). Opcionais: ES_SNAPSHOT_DIR e ES_SNAPSHOT_REMOTE.
#
# Cada execução grava uma linha JSON (job=elastic_snapshot_offsite) em BACKUP_STATUS_LOG. O collector lê
# essa linha (filelog/backup) e as regras backup-elastic-failed/missing avisam no Telegram.
#
# Restore (ensaio ou recuperação), num Elastic com path.repo=/usr/share/elasticsearch/snapshots:
#   rclone copy "$ES_SNAPSHOT_REMOTE" /docker/elasticsearch-kibana/snapshots --retries 5
#   chown -R 1000:0 /docker/elasticsearch-kibana/snapshots
#   PUT  _snapshot/quiver-fs {"type":"fs","settings":{"location":"/usr/share/elasticsearch/snapshots","compress":true}}
#   GET  _snapshot/quiver-fs/_all                   # escolher o snapshot
#   POST _snapshot/quiver-fs/<snapshot>/_restore {"indices":"*","include_global_state":false}
#
# Instalar cron: cron.d/quiver-tap-backup-elastic (o deploy instala se faltar).
set -euo pipefail

ENV_FILE="${BACKUP_ENV_FILE:-/opt/quiver-tap/deploy/tap-quiver/backup-postgres.env}"
# shellcheck disable=SC1090
source "$ENV_FILE"

: "${LOG_DIR:?}"
: "${OFFSITE_ENABLED:=0}"
: "${RCLONE_REMOTE:=}"
: "${ES_SNAPSHOT_DIR:=/docker/elasticsearch-kibana/snapshots}"
: "${ES_SNAPSHOT_REMOTE:=${RCLONE_REMOTE%/}/elastic-snapshots}"
: "${TZ_NAME:=America/Sao_Paulo}"
: "${BACKUP_STATUS_LOG:=/var/log/quiver-backup-status.log}"
: "${BACKUP_TRIGGER:=cron}"
# Snapshot do SLM ainda gravando: espera o repositório ficar quieto por QUIET_SECONDS antes de copiar.
: "${QUIET_SECONDS:=120}"
: "${QUIET_MAX_WAITS:=10}"
: "${LOCK_FILE:=/var/lock/quiver-tap-backup-elastic.lock}"

export TZ="$TZ_NAME"
mkdir -p "$LOG_DIR"

LOG_FILE="$LOG_DIR/backup-elastic-snapshots.log"
STARTED_AT="$(date +%s)"
BYTES=0
OFFSITE_STATE="disabled"

log() {
  printf '%s %s\n' "$(date -Iseconds)" "$*" | tee -a "$LOG_FILE"
}

write_status() {
  local exit_code="$1" status="ok"
  (( exit_code == 0 )) || status="failed"
  [[ "$OFFSITE_STATE" == "running" ]] && OFFSITE_STATE="failed"
  printf '{"ts":"%s","job":"elastic_snapshot_offsite","status":"%s","exit_code":%d,"bytes":%d,"offsite":"%s","duration_s":%d,"trigger":"%s"}\n' \
    "$(date -u +%FT%TZ)" "$status" "$exit_code" "$BYTES" "$OFFSITE_STATE" "$(( $(date +%s) - STARTED_AT ))" "$BACKUP_TRIGGER" \
    >>"$BACKUP_STATUS_LOG" 2>/dev/null || true
  chmod 644 "$BACKUP_STATUS_LOG" 2>/dev/null || true
}

cleanup() {
  local exit_code=$?
  write_status "$exit_code"
}
trap cleanup EXIT

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "ERROR outra cópia dos snapshots em andamento"
  exit 1
fi

log "START copia dos snapshots $ES_SNAPSHOT_DIR -> remoto"

# O job só existe para tirar o snapshot do VPS: sem cópia externa configurada, é falha, não sucesso.
if [[ "$OFFSITE_ENABLED" != "1" || -z "$RCLONE_REMOTE" ]]; then
  log "ERROR copia externa desligada (OFFSITE_ENABLED/RCLONE_REMOTE no backup-postgres.env)"
  exit 1
fi
if ! command -v rclone >/dev/null 2>&1; then
  log "ERROR rclone nao instalado"
  exit 1
fi
if [[ ! -f "$ES_SNAPSHOT_DIR/index.latest" ]]; then
  log "ERROR $ES_SNAPSHOT_DIR nao parece um repositorio de snapshots (sem index.latest)"
  exit 1
fi

waits=0
while [[ -n "$(find "$ES_SNAPSHOT_DIR" -type f -newermt "${QUIET_SECONDS} seconds ago" -print -quit)" ]]; do
  if (( waits >= QUIET_MAX_WAITS )); then
    log "ERROR repositorio ainda sendo gravado apos ${QUIET_MAX_WAITS} esperas (snapshot em andamento?)"
    exit 1
  fi
  waits=$((waits + 1))
  log "WAIT repositorio gravado nos ultimos ${QUIET_SECONDS}s; espera $waits/$QUIET_MAX_WAITS"
  sleep 60
done

BYTES="$(du -sb "$ES_SNAPSHOT_DIR" | awk '{print $1}')"
LOCAL_FILES="$(find "$ES_SNAPSHOT_DIR" -type f | wc -l)"

OFFSITE_STATE="running"
# O sync espelha (apaga no remoto o que o SLM podou). Trava contra espelhar um repositório perdido ou
# recriado: com bem menos arquivos que o remoto, recusa e deixa a cópia externa intacta.
REMOTE_FILES="$( (rclone lsf -R --files-only "$ES_SNAPSHOT_REMOTE" 2>/dev/null || true) | wc -l)"
if (( REMOTE_FILES > 0 && LOCAL_FILES * 2 < REMOTE_FILES )); then
  log "ERROR local tem $LOCAL_FILES arquivos e o remoto $REMOTE_FILES: repositorio local encolheu demais, copia externa preservada"
  exit 1
fi

log "OFFSITE sync bytes=$BYTES arquivos=$LOCAL_FILES remoto_antes=$REMOTE_FILES"
rclone sync "$ES_SNAPSHOT_DIR" "$ES_SNAPSHOT_REMOTE" --retries 5 --low-level-retries 10 --transfers 4
OFFSITE_STATE="ok"
log "END ok"
