#!/usr/bin/env bash
# Staging local isolé : port 8891, volume ./data-staging, base distincte.
#   scripts/ops/staging.sh up|smoke|down|logs
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROJECT="ogame-solo-staging"
COMPOSE=(docker compose --project-directory "$ROOT" -f "$ROOT/docker-compose.staging.yml" -p "$PROJECT")
BASE_URL="${STAGING_URL:-http://127.0.0.1:8891}"

if [ ! -f "$ROOT/.env.staging" ]; then
  cp "$ROOT/.env.staging.example" "$ROOT/.env.staging"
  chmod 600 "$ROOT/.env.staging"
  echo "créé $ROOT/.env.staging depuis .env.staging.example"
fi

smoke() {
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/api/health" || echo 000)"
  echo "/api/health = $code"
  [ "$code" = "200" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/api/world" || echo 000)"
  echo "/api/world = $code"
  [ "$code" = "200" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/" || echo 000)"
  echo "/ = $code"
  [ "$code" = "200" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/favicon.ico" || echo 000)"
  echo "/favicon.ico = $code"
  [ "$code" = "200" ] || exit 1
  echo "staging OK ($BASE_URL), aucun monde de production touché"
}

case "${1:-up}" in
  up|deploy)
    "${COMPOSE[@]}" up -d --build
    for _ in $(seq 1 60); do
      code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$BASE_URL/api/health" || echo 000)"
      [ "$code" = "200" ] && break
      sleep 2
    done
    smoke
    ;;
  smoke) smoke ;;
  down) "${COMPOSE[@]}" down ;;
  logs) "${COMPOSE[@]}" logs -f game ;;
  *)
    echo "Usage : $0 up|smoke|down|logs" >&2
    exit 1
    ;;
esac
