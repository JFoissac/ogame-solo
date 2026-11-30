#!/usr/bin/env bash
# Retour arrière vers l'image précédente, sans reconstruire.
#
#   scripts/ops/rollback.sh                 # image :previous
#   scripts/ops/rollback.sh ogame-solo-game:rollback-20260101-120000
#
# Ne restaure jamais la base automatiquement : le monde SQLite n'est pas
# modifié par un changement d'image. Une restauration de données reste une
# décision explicite et documentée (docs/EXPLOITATION.md).
set -euo pipefail

TARGET="${TARGET:-/opt/apps/ogame-solo}"
BASE_URL="${BASE_URL:-http://127.0.0.1:8787}"
IMAGE="${IMAGE:-ogame-solo-game:latest}"
TAG="${1:-${IMAGE%%:*}:previous}"
STAMP="$(date +%Y%m%d-%H%M%S)"
LOG_DIR="$TARGET/logs"
LOG="$LOG_DIR/rollback.log"
mkdir -p "$LOG_DIR"

log() {
  local line
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) $1 rollback $2"
  if [ -f "$LOG" ] && [ "$(stat -c%s "$LOG")" -gt 5242880 ]; then mv -f "$LOG" "$LOG.1"; fi
  printf '%s\n' "$line" | tee -a "$LOG"
}

if ! docker image inspect "$TAG" >/dev/null 2>&1; then
  log error "image absente : $TAG"
  exit 1
fi
COMPOSE=(docker compose --project-directory "$TARGET" -f "$TARGET/docker-compose.yml")
docker tag "$TAG" "$IMAGE"
"${COMPOSE[@]}" up -d --no-build game >/dev/null

deadline=$((SECONDS + 120))
while [ "$SECONDS" -lt "$deadline" ]; do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' ogame-solo-game-1 2>/dev/null || echo missing)"
  [ "$status" = "healthy" ] && break
  sleep 2
done
if [ "${status:-missing}" != "healthy" ]; then
  log error "conteneur non sain après retour arrière ($status)"
  exit 1
fi
health="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE_URL/api/health" || echo 000)"
if [ "$health" != "200" ]; then
  log error "/api/health = $health après retour arrière"
  exit 1
fi
log info "retour arrière réussi stamp=$STAMP tag=$TAG santé=200"
