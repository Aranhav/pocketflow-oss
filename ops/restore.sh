#!/usr/bin/env bash
#
# Restores a PocketFlow backup, replacing whatever is currently in the database.
# Takes a safety dump of the present state first, because a restore is itself
# destructive and "I restored the wrong file" should be recoverable.
set -euo pipefail

FILE="${1:?usage: restore.sh <backup.sql.gz>}"
CONTAINER="${PG_CONTAINER:-pocketflow-postgres}"

[ -f "$FILE" ] || { echo "no such file: $FILE" >&2; exit 1; }

echo "Taking a safety dump of the CURRENT database first..."
BACKUP_DIR="${BACKUP_DIR:-$HOME/pocketflow/backups}" "$(dirname "$0")/backup.sh"

echo "Restoring $FILE ..."
gzip -dc "$FILE" | docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U pocketflow -d pocketflow

echo "Restored. Restart the API so it reconnects cleanly:"
echo "  cd ~/pocketflow/ops && docker compose restart api"
