#!/usr/bin/env bash
# Installe les timers systemd de sauvegarde et de supervision sur le VPS.
#   sudo scripts/ops/install-units.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [ "$(id -u)" -ne 0 ]; then
  echo "Exécuter avec sudo : sudo $0" >&2
  exit 1
fi
install -m 0644 "$ROOT/scripts/ops/systemd/ogame-backup.service" /etc/systemd/system/
install -m 0644 "$ROOT/scripts/ops/systemd/ogame-backup.timer" /etc/systemd/system/
install -m 0644 "$ROOT/scripts/ops/systemd/ogame-watchdog.service" /etc/systemd/system/
install -m 0644 "$ROOT/scripts/ops/systemd/ogame-watchdog.timer" /etc/systemd/system/
chmod 0755 "$ROOT/scripts/backup-sqlite.sh" "$ROOT/scripts/ops/watchdog.sh" \
  "$ROOT/scripts/ops/deploy.sh" "$ROOT/scripts/ops/rollback.sh"
systemctl daemon-reload
systemctl enable --now ogame-backup.timer ogame-watchdog.timer
systemctl list-timers --all | grep ogame || true
