#!/usr/bin/env bash
# Restauration SQLite à chaud : vérifie le backup AVANT d'arrêter le service,
# met de côté la base courante, supprime WAL/SHM, restaure, puis attend /api/health.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -ne 1 ]; then
  echo "usage: $0 <backup.sqlite[.gz]>" >&2
  exit 2
fi
BACKUP=$1
[ -f "$BACKUP" ] || { echo "backup introuvable: $BACKUP" >&2; exit 1; }

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
case "$BACKUP" in
  *.gz) gzip -dc "$BACKUP" > "$TMP" ;;
  *) cp "$BACKUP" "$TMP" ;;
esac

node --input-type=module -e "
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[1], { readOnly: true });
const row = db.prepare('PRAGMA integrity_check').get();
db.close();
if (!row || row.integrity_check !== 'ok') { console.error('integrity_check', row); process.exit(1); }
" "$TMP"

docker compose stop game

DATA_DIR=${DATA_DIR:-./data}
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir -p "$DATA_DIR"
if [ -f "$DATA_DIR/world.sqlite" ]; then
  cp -a "$DATA_DIR/world.sqlite" "$DATA_DIR/world.sqlite.pre-restore-${STAMP}"
fi
rm -f "$DATA_DIR/world.sqlite-wal" "$DATA_DIR/world.sqlite-shm"
cp "$TMP" "$DATA_DIR/world.sqlite"

docker compose start game

for _ in $(seq 1 15); do
  if curl -fsS -m 2 http://127.0.0.1:8787/api/health >/dev/null 2>&1; then
    echo "restauration OK (health vert)"
    exit 0
  fi
  sleep 1
done
echo "échec: /api/health ne répond pas après restauration" >&2
exit 1
