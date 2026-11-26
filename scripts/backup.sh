#!/bin/sh
set -eu
umask 077
: "${PGHOST:?}" "${PGUSER:?}" "${PGDATABASE:?}" "${BACKUP_RECIPIENT:?Configure chave pública age aprovada}"
destination=${BACKUP_DIR:-/backups}
case "$destination" in /*) ;; *) echo 'BACKUP_DIR deve ser absoluto' >&2; exit 1;; esac
[ -d "$destination" ] && [ ! -L "$destination" ] || { echo 'Diretório de backup inválido' >&2; exit 1; }
if [ -n "${PGPASSWORD_FILE:-}" ]; then PGPASSWORD=$(cat "$PGPASSWORD_FILE"); export PGPASSWORD; fi
stamp=$(date -u +%Y%m%dT%H%M%SZ)
temporary=$(mktemp -d /tmp/radar-backup.XXXXXX)
trap 'rm -f "$temporary/database.dump" "$temporary/database.age"; rmdir "$temporary"' EXIT HUP INT TERM
pg_dump --format=custom --compress=6 --no-owner --no-privileges --file="$temporary/database.dump"
pg_restore --list "$temporary/database.dump" >/dev/null
age --recipient "$BACKUP_RECIPIENT" --output "$temporary/database.age" "$temporary/database.dump"
filename="radar-$stamp.dump.age"
[ ! -e "$destination/$filename" ] || { echo 'Backup com mesmo horário já existe' >&2; exit 1; }
cp "$temporary/database.age" "$destination/$filename"
(cd "$destination" && sha256sum "$filename" >"$filename.sha256" && sha256sum -c "$filename.sha256" >/dev/null)
printf '%s\n' "$stamp" >"$destination/last-success"
if [ "${BACKUP_RETENTION_APPROVED:-false}" = true ]; then python3 /opt/radar/retention.py "$destination"; fi
if [ "${BACKUP_REMOTE_APPROVED:-false}" = true ]; then
  : "${BACKUP_REMOTE:?Defina destino SSH aprovado}"
  case "$BACKUP_REMOTE" in -*|'') echo 'Destino externo inválido' >&2; exit 1;; esac
  rsync -a -e 'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes' -- "$destination/$filename" "$destination/$filename.sha256" "$BACKUP_REMOTE"
  printf '%s\n' "$stamp" >"$destination/last-external-success"
fi
printf '{"event":"backup_completed","file":"%s"}\n' "$filename"
