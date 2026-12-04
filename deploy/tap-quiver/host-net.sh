#!/usr/bin/env bash
# Tráfego de rede do VPS (entrada e saída) em JSON Lines, lido pelo collector (filelog/host_net).
# O collector roda em contêiner e só enxerga a própria rede; por isso a leitura vem do host.
# Roda pelo cron /etc/cron.d/quiver-tap-host-net a cada minuto (TAP-209, alerta rede-alta).
# Taxas em bytes/s pela diferença dos contadores de /proc/net/dev desde a execução anterior.
set -euo pipefail
OUT="${HOST_NET_LOG:-/var/log/quiver-host-net.log}"
STATE="${HOST_NET_STATE:-/var/lib/quiver-host-net.state}"
MAX_BYTES="${HOST_NET_MAX_BYTES:-5242880}"
PROC_NET_DEV="${HOST_NET_PROC:-/proc/net/dev}"
IFACE="${HOST_NET_IFACE:-$(ip route show default 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit }}')}"
[[ -n "$IFACE" ]] || exit 0

read -r rx tx < <(awk -v ifc="$IFACE" '{ sub(/:/, " ") } $1 == ifc { print $2, $10 }' "$PROC_NET_DEV")
[[ -n "${rx:-}" && -n "${tx:-}" ]] || exit 0
now="$(date +%s)"
ts="$(date -u +%FT%TZ)"

if [[ -f "$OUT" ]] && (( $(stat -c %s "$OUT") > MAX_BYTES )); then
  mv -f "$OUT" "$OUT.1"
fi

if [[ -f "$STATE" ]]; then
  read -r p_iface p_now p_rx p_tx <"$STATE" || true
  elapsed=$(( now - ${p_now:-0} ))
  # Interface trocada, contador zerado (reboot) ou intervalo estranho: só guarda o ponto novo.
  if [[ "${p_iface:-}" == "$IFACE" ]] && (( elapsed > 0 && elapsed <= 600 && rx >= p_rx && tx >= p_tx )); then
    printf '{"ts":"%s","iface":"%s","rx_bps":%d,"tx_bps":%d,"interval_s":%d}\n' \
      "$ts" "$IFACE" $(( (rx - p_rx) / elapsed )) $(( (tx - p_tx) / elapsed )) "$elapsed" >>"$OUT"
    chmod 644 "$OUT"
  fi
fi
printf '%s %s %s %s\n' "$IFACE" "$now" "$rx" "$tx" >"$STATE"
