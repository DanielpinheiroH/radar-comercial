#!/bin/sh
set -eu
case "${PUBLIC_HOST:-}" in ''|*[!a-zA-Z0-9.-]*) echo 'PUBLIC_HOST inválido' >&2; exit 1;; esac
HSTS_VALUE=''
if [ "${HSTS_ENABLED:-false}" = true ]; then HSTS_VALUE='max-age=31536000'; fi
export HSTS_VALUE
envsubst '${PUBLIC_HOST} ${HSTS_VALUE}' </etc/nginx/radar.conf.template >/tmp/nginx.conf
nginx -t -c /tmp/nginx.conf
exec nginx -c /tmp/nginx.conf -g 'daemon off;'
