#!/usr/bin/env bash
# Backup diario do volume de uploads PRD (vps_uploads_data).
# Configuracao: mesmo backup-postgres.env do VPS (fora do Git), com opcionais abaixo.
#
# Restore (ensaio ou recuperacao):
#   tar -tzf "$BACKUP_DIR/${UPLOADS_PREFIX}-STAMP.tar.gz"   # listar
#   docker volume create vps_uploads_data                   # se o volume nao existir
#   docker run --rm -v vps_uploads_data:/data -v "$BACKUP_DIR":/backup alpine \
#     tar -xzf "/backup/${UPLOADS_PREFIX}-STAMP.tar.gz" -C /data
#
# Instalar cron: ver cron.d/quiver-tap-backup-uploads (fora deste script; autorizacao humana no VPS).
set -euo pipefail

ENV_FILE="${BACKUP_ENV_FILE:-/opt/quiver-tap/deploy/tap-quiver/backup-postgres.env}"
# shellcheck disable=SC1090
source "$ENV_FILE"

: "${BACKUP_DIR:?}"
: "${LOG_DIR:?}"
: "${UPLOADS_VOLUME:=vps_uploads_data}"
: "${UPLOADS_PREFIX:=uploads-prod}"
: "${RETENTION_COUNT:=30}"
: "${OFFSITE_ENABLED:=0}"
: "${RCLONE_REMOTE:=}"
: "${OFFSITE_RETENTION_COUNT:=30}"
: "${TZ_NAME:=America/Sao_Paulo}"
: "${BACKUP_STATUS_LOG:=/var/log/quiver-backup-status.log}"
: "${BACKUP_TRIGGER:=cron}"

export TZ="$TZ_NAME"
mkdir -p "$BACKUP_DIR" "$LOG_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
LOG_FILE="$LOG_DIR/backup-uploads.log"
OUT="$BACKUP_DIR/${UPLOADS_PREFIX}-${STAMP}.tar.gz"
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
  printf '{"ts":"%s","job":"uploads_backup","status":"%s","exit_code":%d,"bytes":%d,"offsite":"%s","duration_s":%d,"trigger":"%s"}\n' \
    "$(date -u +%FT%TZ)" "$status" "$exit_code" "$BYTES" "$OFFSITE_STATE" "$(( $(date +%s) - STARTED_AT ))" "$BACKUP_TRIGGER" \
    >>"$BACKUP_STATUS_LOG" 2>/dev/null || true
  chmod 644 "$BACKUP_STATUS_LOG" 2>/dev/null || true
}

cleanup() {
  local exit_code=$?
  write_status "$exit_code"
}
trap cleanup EXIT

log "START backup volume=$UPLOADS_VOLUME -> $OUT"

if ! docker volume inspect "$UPLOADS_VOLUME" >/dev/null 2>&1; then
  log "ERROR volume $UPLOADS_VOLUME nao encontrado"
  exit 1
fi

docker run --rm \
  -v "${UPLOADS_VOLUME}:/data:ro" \
  -v "${BACKUP_DIR}:/backup" \
  alpine \
  tar -czf "/backup/$(basename "$OUT")" -C /data .

if [[ ! -s "$OUT" ]]; then
  log "ERROR arquivo vazio: $OUT"
  rm -f "$OUT"
  exit 1
fi

sha256sum "$OUT" | awk '{print $1}' > "${OUT}.sha256"
BYTES="$(stat -c%s "$OUT")"
log "OK bytes=$BYTES file=$OUT sha256=$(cat "${OUT}.sha256")"

mapfile -t ARCHIVES < <(find "$BACKUP_DIR" -type f -name "${UPLOADS_PREFIX}-*.tar.gz" -printf '%T@ %p\n' | sort -nr | awk '{print $2}')
if ((${#ARCHIVES[@]} > RETENTION_COUNT)); then
  for ((i=RETENTION_COUNT; i<${#ARCHIVES[@]}; i++)); do
    f="${ARCHIVES[$i]}"
    log "PRUNE $f"
    rm -f "$f" "${f}.sha256"
  done
fi

if [[ "${OFFSITE_ENABLED}" == "1" ]]; then
  OFFSITE_STATE="running"
  if [[ -z "${RCLONE_REMOTE}" ]]; then
    log "ERROR OFFSITE_ENABLED=1 mas RCLONE_REMOTE vazio"
    exit 1
  fi
  if ! command -v rclone >/dev/null 2>&1; then
    log "ERROR rclone nao instalado"
    exit 1
  fi
  log "OFFSITE copy -> ${RCLONE_REMOTE}"
  rclone copy "$OUT" "$RCLONE_REMOTE" --checksum --retries 5 --low-level-retries 10
  rclone copy "${OUT}.sha256" "$RCLONE_REMOTE" --retries 5
  log "OFFSITE ok"
  OFFSITE_STATE="ok"

  mapfile -t REMOTE_ARCHIVES < <(rclone lsf "$RCLONE_REMOTE" --files-only | grep -E "^${UPLOADS_PREFIX}-.*\.tar\.gz$" | sort -r)
  if ((${#REMOTE_ARCHIVES[@]} > OFFSITE_RETENTION_COUNT)); then
    for ((i=OFFSITE_RETENTION_COUNT; i<${#REMOTE_ARCHIVES[@]}; i++)); do
      rf="${REMOTE_ARCHIVES[$i]}"
      log "OFFSITE PRUNE $rf"
      rclone deletefile "$RCLONE_REMOTE/$rf" || true
      rclone deletefile "$RCLONE_REMOTE/${rf}.sha256" || true
    done
  fi
fi

log "END ok"
