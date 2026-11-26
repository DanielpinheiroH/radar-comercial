#!/bin/sh
set -eu
umask 077
: "${PGHOST:?}" "${PGUSER:?}" "${RESTORE_TARGET_DB:?}" "${RESTORE_ACK:?}" "${AGE_IDENTITY_FILE:?}"
[ "$RESTORE_ACK" = "$RESTORE_TARGET_DB" ] || { echo 'Confirmação não corresponde ao destino' >&2; exit 1; }
case "$RESTORE_TARGET_DB" in *[!a-z0-9_]*|'') echo 'Nome de destino inválido' >&2; exit 1;; esac
case "$RESTORE_TARGET_DB" in *_restore_test) ;; *) echo 'Restauração somente em banco novo terminado em _restore_test' >&2; exit 1;; esac
[ "${EMAIL_MODE:-disabled}" = disabled ] && [ "${SMTP_ENABLED:-false}" = false ] && [ "${AUTOMATION_ENABLED:-false}" = false ] || { echo 'Desative envios antes de restaurar' >&2; exit 1; }
archive=${1:?Informe arquivo criptografado}
[ -f "$archive" ] && [ ! -L "$archive" ] && [ -f "$archive.sha256" ] || { echo 'Arquivo ou checksum inválido' >&2; exit 1; }
directory=$(dirname "$archive"); filename=$(basename "$archive")
case "$filename" in radar-*.dump.age) ;; *) echo 'Nome do backup inválido' >&2; exit 1;; esac
expected=$(awk 'NR==1 {print $1}' "$archive.sha256")
actual=$(sha256sum "$archive" | awk '{print $1}')
[ "$actual" = "$expected" ] || { echo 'Checksum divergente' >&2; exit 1; }
if [ -n "${PGPASSWORD_FILE:-}" ]; then PGPASSWORD=$(cat "$PGPASSWORD_FILE"); export PGPASSWORD; fi
temporary=$(mktemp -d /tmp/radar-restore.XXXXXX)
trap 'rm -f "$temporary/database.dump"; rmdir "$temporary"' EXIT HUP INT TERM
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$temporary/database.dump" "$directory/$filename"
pg_restore --list "$temporary/database.dump" >/dev/null
# createdb fails if the destination exists. Never --clean, DROP DATABASE, or overwrite.
createdb "$RESTORE_TARGET_DB"
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$RESTORE_TARGET_DB" "$temporary/database.dump"
PGDATABASE=$RESTORE_TARGET_DB psql -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE automacao_config SET habilitada=false,bloqueio_smtp=true;
UPDATE sessoes SET revoked_at=now() WHERE revoked_at IS NULL;
UPDATE autorizacoes_formulario SET revogado_em=now(),motivo_revogacao='RESTAURACAO' WHERE revogado_em IS NULL AND utilizado_em IS NULL;
UPDATE emails_fila SET segredo_temporario=NULL,
  status=CASE WHEN status='PROCESSANDO' AND envio_iniciado_em IS NOT NULL THEN 'ENVIO_INDETERMINADO' WHEN status='PROCESSANDO' THEN 'PENDENTE' ELSE status END,
  bloqueado_por=NULL,bloqueado_em=NULL;
COMMIT;
SQL
printf '{"event":"restore_completed","automation":"blocked"}\n'
