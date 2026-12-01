#!/usr/bin/env bash
# Restauration SQLite à chaud : vérifie le backup AVANT d'arrêter le service,
# met de côté la base courante, supprime WAL/SHM, restaure, puis attend /api/health.
set -euo pipefail
cd "$(dirname "$0")/.."
HEALTH_URL=${HEALTH_URL:-http://127.0.0.1:8787/api/health}
SERVICE=${SERVICE:-game}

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
# Le script peut être lancé en root : la base doit appartenir au même
# propriétaire que le dossier data (uid node dans le conteneur), sinon le
# serveur ne peut plus écrire malgré un healthcheck vert.
chown --reference="$DATA_DIR" "$DATA_DIR/world.sqlite" 2>/dev/null || true
chmod 644 "$DATA_DIR/world.sqlite"

docker compose start "$SERVICE"

for _ in $(seq 1 15); do
  if curl -fsS -m 2 "$HEALTH_URL" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
if ! curl -fsS -m 2 "$HEALTH_URL" >/dev/null 2>&1; then
  echo "échec: health ne répond pas après restauration" >&2
  exit 1
fi

# Health vert ne prouve pas l'écriture : on ouvre la base restaurée dans le
# conteneur et on écrit réellement dans une transaction annulée.
if ! docker compose exec -T "$SERVICE" node --input-type=module -e "
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('/data/world.sqlite');
db.exec('BEGIN IMMEDIATE');
db.exec('CREATE TABLE IF NOT EXISTS _restore_probe (id INTEGER PRIMARY KEY, at TEXT)');
db.prepare('INSERT INTO _restore_probe (at) VALUES (?)').run(new Date().toISOString());
db.exec('ROLLBACK');
db.close();
console.log('WRITE_OK');
" | grep -q WRITE_OK; then
  echo "échec: la base restaurée n'est pas accessible en écriture" >&2
  exit 1
fi

echo "restauration OK (health vert, écriture vérifiée)"
exit 0
