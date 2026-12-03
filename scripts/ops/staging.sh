#!/usr/bin/env bash
# Staging local isolé : port 8891, volume ./data-staging, base distincte.
#   scripts/ops/staging.sh up|smoke|down|logs
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROJECT="ogame-solo-staging"
COMPOSE=(docker compose --project-directory "$ROOT" -f "$ROOT/docker-compose.staging.yml" -p "$PROJECT")
BASE_URL="${STAGING_URL:-http://127.0.0.1:8891}"
STAGING_PLAYER="${STAGING_PLAYER:-jeff}"

if [ ! -f "$ROOT/.env.staging" ]; then
  cp "$ROOT/.env.staging.example" "$ROOT/.env.staging"
  chmod 600 "$ROOT/.env.staging"
  echo "créé $ROOT/.env.staging depuis .env.staging.example"
fi
mkdir -p "$ROOT/data-staging"
# Volume isolé du staging : accessible à l'utilisateur du conteneur (node).
chmod 0777 "$ROOT/data-staging" 2>/dev/null || true

smoke() {
  local code type asset jar
  jar="$(mktemp /tmp/ogame-staging-cookies.XXXXXX)"
  rm -f "$jar"
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/api/health" || true)"
  echo "/api/health = $code"
  [ "$code" = "200" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/api/world" || true)"
  echo "/api/world sans cookie = $code"
  [ "$code" = "401" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST -H 'Content-Type: application/json' -d "{\"pseudo\":\"$STAGING_PLAYER\"}" -c "$jar" "$BASE_URL/api/player/enter" || true)"
  echo "/api/player/enter ($STAGING_PLAYER) = $code"
  [ "$code" = "200" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -b "$jar" "$BASE_URL/api/world" || true)"
  echo "/api/world = $code"
  [ "$code" = "200" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/" || true)"
  echo "/ = $code"
  [ "$code" = "200" ] || exit 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/favicon.ico" || true)"
  echo "/favicon.ico = $code"
  [ "$code" = "200" ] || exit 1
  type="$(curl -s -o /dev/null -w '%{content_type}' --max-time 5 "$BASE_URL/favicon.ico" || true)"
  case "$type" in
    image/x-icon*) ;;
    *) echo "favicon content-type = $type" >&2; exit 1 ;;
  esac
  curl -fsS --max-time 5 "$BASE_URL/" -o "$ROOT/.staging-index.html"
  asset="$(grep -oE '/assets/[^"]+\.js' "$ROOT/.staging-index.html" | head -n 1 || true)"
  [ -n "$asset" ] || { echo "asset JS introuvable" >&2; exit 1; }
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL$asset" || true)"
  [ "$code" = "200" ] || { echo "asset $asset = $code" >&2; exit 1; }
  curl -fsS --max-time 5 -b "$jar" "$BASE_URL/api/world" -o "$ROOT/.staging-world.json"
  node -e '
    const d = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    const w = d.world ?? {};
    if (!Array.isArray(w.empires) || !Array.isArray(w.planets)) throw new Error("monde incomplet");
    if (typeof d.seq !== "number") throw new Error("seq absent");
    if (process.env.STAGING_EXPECT_LLM !== "1" && "llm" in d) throw new Error("champ llm inattendu");
    console.log(JSON.stringify({ started: d.started, seq: d.seq, seed: w.seed, empires: w.empires.length, planets: w.planets.length }));
  ' "$ROOT/.staging-world.json"
  rm -f "$ROOT/.staging-index.html" "$ROOT/.staging-world.json" "$jar"
  echo "staging OK ($BASE_URL), aucun monde de production touché"
}

case "${1:-up}" in
  up|deploy)
    "${COMPOSE[@]}" up -d --build
    for _ in $(seq 1 60); do
      code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$BASE_URL/api/health" || true)"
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
