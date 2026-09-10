#!/usr/bin/env bash
#
# Nightly PocketFlow database backup.
#
# Exists because on 2026-09-09 the live database was wiped while it already had
# a real account in it, and there was nothing to restore from. Compressed dumps
# are small (a personal ledger is kilobytes), so retention is generous.
set -euo pipefail

CONTAINER="${PG_CONTAINER:-pocketflow-postgres}"
DEST="${BACKUP_DIR:-$HOME/pocketflow/backups}"
KEEP_DAYS="${KEEP_DAYS:-60}"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$DEST/pocketflow-$STAMP.sql.gz"

mkdir -p "$DEST"

# Write to a temp name first so an interrupted dump never looks like a good one.
docker exec "$CONTAINER" pg_dump -U pocketflow --clean --if-exists pocketflow \
  | gzip -9 > "$OUT.partial"

# A dump with no CREATE TABLE means something went wrong upstream of gzip.
#
# `grep -c` rather than `grep -q` on purpose: -q exits on the first match and
# closes the pipe, which hands gzip a SIGPIPE. Under `set -o pipefail` that
# makes the whole pipeline "fail" and a perfectly good backup gets deleted.
# The bug only appears once the dump is big enough for gzip to still be
# writing when grep bails -- which is to say, only on real data.
TABLES="$(gzip -dc "$OUT.partial" | grep -c '^CREATE TABLE' || true)"
if [ "${TABLES:-0}" -lt 1 ]; then
  rm -f "$OUT.partial"
  echo "backup FAILED: dump contains no tables" >&2
  exit 1
fi

mv "$OUT.partial" "$OUT"
find "$DEST" -name 'pocketflow-*.sql.gz' -mtime "+$KEEP_DAYS" -delete

echo "$(date -Is) ok $OUT ($(du -h "$OUT" | cut -f1), $TABLES tables)"
