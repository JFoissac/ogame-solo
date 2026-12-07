#!/usr/bin/env bash
# Enveloppe de scripts/backup-sqlite.sh (toutes les bases), journal dans logs/backup.log.
set -euo pipefail

TARGET="${TARGET:-/opt/apps/ogame-solo}"
LOG="$TARGET/logs/backup.log"
mkdir -p "$TARGET/logs"
if [ -f "$LOG" ] && [ "$(stat -c%s "$LOG")" -gt 5242880 ]; then mv -f "$LOG" "$LOG.1"; fi

export BACKUP_DIR="${BACKUP_DIR:-$TARGET/backups}"
exec "$(dirname "$0")/../backup-sqlite.sh" >>"$LOG" 2>&1
