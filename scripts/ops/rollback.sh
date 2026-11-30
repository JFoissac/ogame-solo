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
STAMP_PRE="$(date +%Y%m%d-%H%M%S)"
PRE_WORLD="$LOG_DIR/.rollback-pre-$STAMP_PRE.json"
PRE_SUMMARY=""
if curl -fsS --max-time 5 "$BASE_URL/api/world" -o "$PRE_WORLD" 2>/dev/null; then
  PRE_SUMMARY="$(node -e '
    const d = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    const w = d.world ?? {};
    console.log([d.started === true, d.seq, w.seed, (w.empires ?? []).length, (w.planets ?? []).length].join(" "));
  ' "$PRE_WORLD" 2>/dev/null || true)"
fi
docker tag "$TAG" "$IMAGE"
"${COMPOSE[@]}" up -d --no-build game >/dev/null

deadline=$((SECONDS + 120))
while [ "$SECONDS" -lt "$deadline" ]; do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$("${COMPOSE[@]}" ps -q game)" 2>/dev/null || echo missing)"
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
# Le monde ne doit pas avoir été remplacé par un changement d'image.
if [ -n "$PRE_SUMMARY" ]; then
  POST_WORLD="$LOG_DIR/.rollback-post-$STAMP_PRE.json"
  if curl -fsS --max-time 10 "$BASE_URL/api/world" -o "$POST_WORLD" 2>/dev/null; then
    if ! node -e '
      const fs = require("node:fs");
      const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const w = d.world ?? {};
      const [started, seq, seed, empires, planets] = process.argv.slice(2);
      if (String(d.started) !== started) throw new Error("started a changé");
      if (Number(d.seq) < Number(seq)) throw new Error(`seq ${d.seq} < ${seq}`);
      if (String(w.seed) !== seed) throw new Error("seed a changé");
      if ((w.empires ?? []).length < Number(empires)) throw new Error("empires perdus");
      if ((w.planets ?? []).length < Number(planets)) throw new Error("planètes perdues");
    ' "$POST_WORLD" $PRE_SUMMARY >>"$LOG" 2>&1; then
      log error "monde modifié après retour arrière"
      exit 1
    fi
    log info "monde intact après retour arrière (seq non décroissant, compteurs conservés)"
  fi
fi
log info "retour arrière réussi stamp=$STAMP tag=$TAG santé=200 monde=$PRE_SUMMARY"
