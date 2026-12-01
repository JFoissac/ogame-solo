#!/usr/bin/env bash
# Sauvegarde SQLite à chaud (WAL) via VACUUM INTO dans le conteneur.
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR=${BACKUP_DIR:-./backups}
RETENTION_DAYS=${RETENTION_DAYS:-30}
STAMP=$(date +%Y%m%d-%H%M%S)
TMP=".backup-${STAMP}.sqlite"
mkdir -p "$BACKUP_DIR"

docker compose exec -T game node --input-type=module -e "
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('/data/world.sqlite');
db.exec(\"VACUUM INTO '/data/${TMP}'\");
db.close();
const snap = new DatabaseSync('/data/${TMP}');
const row = snap.prepare('PRAGMA integrity_check').get();
snap.close();
if (!row || row.integrity_check !== 'ok') { console.error('integrity_check', row); process.exit(1); }
"

docker compose cp "game:/data/${TMP}" "${BACKUP_DIR}/world-${STAMP}.sqlite"
docker compose exec -T game rm -f "/data/${TMP}"
chown --reference="$BACKUP_DIR" "${BACKUP_DIR}/world-${STAMP}.sqlite" 2>/dev/null || true
chmod 640 "${BACKUP_DIR}/world-${STAMP}.sqlite"
gzip -9 -f "${BACKUP_DIR}/world-${STAMP}.sqlite"
chown --reference="$BACKUP_DIR" "${BACKUP_DIR}/world-${STAMP}.sqlite.gz" 2>/dev/null || true
chmod 640 "${BACKUP_DIR}/world-${STAMP}.sqlite.gz"

find "$BACKUP_DIR" -name 'world-*.sqlite.gz' -mtime +"$RETENTION_DAYS" -delete

if [ -n "${BACKUP_REMOTE_DEST:-}" ]; then
  rsync -az "${BACKUP_DIR}/world-${STAMP}.sqlite.gz" "${BACKUP_REMOTE_DEST}/"
fi

echo "sauvegarde: ${BACKUP_DIR}/world-${STAMP}.sqlite.gz"
