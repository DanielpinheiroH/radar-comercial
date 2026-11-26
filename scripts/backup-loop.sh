#!/bin/sh
set -eu
if [ "${1:-}" = once ]; then exec /opt/radar/backup.sh; fi
case "${BACKUP_HOUR:-03}" in 0[0-9]|1[0-9]|2[0-3]) ;; *) echo 'BACKUP_HOUR inválido' >&2; exit 1;; esac
last=''
while :; do
  day=$(date +%F)
  if [ "$(date +%H)" = "${BACKUP_HOUR:-03}" ] && [ "$last" != "$day" ]; then
    if /opt/radar/backup.sh; then last=$day; else echo '{"event":"backup_failed"}' >&2; fi
  fi
  sleep 60 & wait $!
done
