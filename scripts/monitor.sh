#!/bin/sh
set -eu
: "${MONITOR_URL:?Defina URL HTTPS autorizada}"
case "$MONITOR_URL" in https://*) ;; *) echo 'HTTPS obrigatório' >&2; exit 1;; esac
curl --fail --silent --show-error --max-time 10 "$MONITOR_URL/api/health/ready" >/dev/null
used=$(df -P "${BACKUP_DIR:-/backups}" | awk 'NR==2 {gsub(/%/,"",$5);print $5}')
[ "$used" -lt "${DISK_MAX_PERCENT:-85}" ] || { echo 'Alerta: disco acima do limite' >&2; exit 1; }
marker="${BACKUP_DIR:-/backups}/last-success"
[ -f "$marker" ] || { echo 'Alerta: backup nunca confirmado' >&2; exit 1; }
age=$(($(date +%s)-$(stat -c %Y "$marker")))
[ "$age" -lt 90000 ] || { echo 'Alerta: backup atrasado' >&2; exit 1; }
if [ "${REQUIRE_EXTERNAL_BACKUP:-true}" = true ]; then
  marker="${BACKUP_DIR:-/backups}/last-external-success"
  [ -f "$marker" ] && [ "$(($(date +%s)-$(stat -c %Y "$marker")))" -lt 90000 ] || { echo 'Alerta: cópia externa ausente ou atrasada' >&2; exit 1; }
fi
echo 'Prontidão, disco e backups verificados. Consulte /automacao para fila e agendador.'
