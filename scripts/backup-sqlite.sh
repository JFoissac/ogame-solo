#!/usr/bin/env bash
# Sauvegarde à chaud de toutes les bases SQLite (monde, admin, mondes des
# joueurs) via VACUUM INTO + integrity_check dans le conteneur. Une base en
# échec ne bloque pas les autres, mais si un monde échoue, rien n'est purgé
# (ni pour lui, ni pour les autres) et la sortie est non nulle.
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR=${BACKUP_DIR:-./backups}
RETENTION_DAYS=${RETENTION_DAYS:-30}
STAMP=$(date +%Y%m%d-%H%M%S)
TMP="/data/.backup-${STAMP}"
STAGING="${BACKUP_DIR}/.staging-${STAMP}"
RC=0
LABELS=()
mkdir -p "$BACKUP_DIR"

cleanup() {
  docker compose exec -T game rm -rf "$TMP" </dev/null || true
  rm -rf "$STAGING"
}
trap cleanup EXIT

# Script envoyé sur stdin : fonctionne même si l'image en marche est antérieure.
docker compose exec -T game node --input-type=module - \
  --data /data --dir "$TMP" --stamp "$STAMP" <scripts/ops/backup.mjs || RC=1
docker compose cp "game:${TMP}" "$STAGING"

for file in "$STAGING"/*-"$STAMP".sqlite; do
  if [ ! -f "$file" ]; then
    echo "aucune base sauvegardée" >&2
    exit 1
  fi
  label=$(basename "$file" "-${STAMP}.sqlite")
  out="${BACKUP_DIR}/${label}-${STAMP}.sqlite.gz"
  if ! gzip -9 -c "$file" >"$out"; then
    rm -f "$out"
    echo "compression échouée : $label" >&2
    RC=1
    continue
  fi
  chown --reference="$BACKUP_DIR" "$out" 2>/dev/null || true
  chmod 640 "$out"
  if [ -n "${BACKUP_REMOTE_DEST:-}" ]; then
    rsync -az "$out" "${BACKUP_REMOTE_DEST}/" || { echo "copie distante échouée : $out" >&2; RC=1; }
  fi
  LABELS+=("$label")
  echo "sauvegarde: $out"
done

# Rétention seulement si le passage entier a réussi : un monde en échec ne
# doit jamais conduire à supprimer les anciennes sauvegardes, de quelque monde que ce soit.
if [ "$RC" -ne 0 ]; then
  echo "passage incomplet : aucune sauvegarde ancienne supprimée" >&2
  exit "$RC"
fi
for label in "${LABELS[@]}"; do
  # Motif exact : « bob » ne doit pas purger « bob-2 ».
  find "$BACKUP_DIR" -maxdepth 1 -regextype posix-extended \
    -regex ".*/${label//./\\.}-[0-9]{8}-[0-9]{6}\.sqlite\.gz" -mtime +"$RETENTION_DAYS" -delete
done

exit "$RC"
