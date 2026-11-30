#!/usr/bin/env bash
# Sauvegarde quotidienne à chaud, sans arrêter le jeu (timer systemd).
set -euo pipefail

TARGET="${TARGET:-/opt/apps/ogame-solo}"
LOG_DIR="$TARGET/logs"
LOG="$LOG_DIR/backup.log"
mkdir -p "$LOG_DIR"

rotate_log() {
  if [ -f "$LOG" ] && [ "$(stat -c%s "$LOG")" -gt 5242880 ]; then mv -f "$LOG" "$LOG.1"; fi
}

if [ -f "$LOG" ]; then rotate_log; fi
COMPOSE=(docker compose --project-directory "$TARGET" -f "$TARGET/docker-compose.yml")
if [ -z "$("${COMPOSE[@]}" ps -q game 2>/dev/null || true)" ]; then
  printf '%s error backup conteneur absent\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
  exit 1
fi
if ! "${COMPOSE[@]}" exec -T game node /app/scripts/ops/backup.mjs \
  --db /data/world.sqlite --dir /data/backups --keep "${BACKUP_KEEP:-14}" \
  | tee -a "$LOG"; then
  printf '%s error backup échec\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
  exit 1
fi
