#!/usr/bin/env bash
# Watchdog local : conteneur, santé Docker, /api/health. Alerte après deux
# échecs consécutifs de santé, immédiatement si le conteneur est arrêté.
# Journal dédié ; webhook optionnel déjà présent dans .env (ALERT_WEBHOOK_URL).
set -euo pipefail

TARGET="${TARGET:-/opt/apps/ogame-solo}"
CONTAINER="${CONTAINER:-ogame-solo-game-1}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8787/api/health}"
LOG_DIR="$TARGET/logs"
LOG="$LOG_DIR/watchdog.log"
STATE="$LOG_DIR/watchdog.state"
mkdir -p "$LOG_DIR"

rotate_log() {
  if [ -f "$LOG" ] && [ "$(stat -c%s "$LOG")" -gt 5242880 ]; then mv -f "$LOG" "$LOG.1"; fi
}
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
rotate_log

failures=0
last_reason=""
last_alert_epoch=0
if [ -f "$STATE" ]; then
  IFS='|' read -r failures last_reason last_alert_epoch < "$STATE" || true
fi
failures="${failures:-0}"
last_reason="${last_reason:-}"
last_alert_epoch="${last_alert_epoch:-0}"

webhook=""
if [ -f "$TARGET/.env" ]; then
  webhook="$(sed -n -e 's/^ALERT_WEBHOOK_URL=//p' -e 's/^WEBHOOK_URL=//p' "$TARGET/.env" | head -n 1 | tr -d '\r' || true)"
  webhook="${webhook%\'}"; webhook="${webhook#\'}"
  webhook="${webhook%\"}"; webhook="${webhook#\"}"
fi

send_webhook() {
  local reason="$1" text="$2"
  [ -n "$webhook" ] || return 0
  local payload
  payload="$(node -e '
    console.log(JSON.stringify({
      event: "ogame.alert",
      reason: process.argv[1],
      text: process.argv[2],
      at: new Date().toISOString(),
    }));
  ' "$reason" "$text")"
  curl -fsS --max-time 5 -H 'Content-Type: application/json' -d "$payload" "$webhook" >/dev/null 2>&1 || true
}

alert() {
  local reason="$1" text="$2"
  local epoch
  epoch="$(date +%s)"
  if [ "$reason" = "$last_reason" ] && [ $((epoch - last_alert_epoch)) -lt 900 ]; then
    printf '%s warn watchdog %s (répétition sous 15 min, alerte groupée)\n' "$now" "$reason" >>"$LOG"
    return 0
  fi
  last_reason="$reason"
  last_alert_epoch="$epoch"
  printf '%s error watchdog %s %s\n' "$now" "$reason" "$text" | tee -a "$LOG"
  send_webhook "$reason" "$text"
}

status="missing"
docker inspect "$CONTAINER" >/dev/null 2>&1 && \
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTAINER" 2>/dev/null || echo missing)"

reason=""
text=""
if [ "$status" = "missing" ] || [ "$status" = "exited" ] || [ "$status" = "dead" ]; then
  failures=$((failures + 1))
  reason="container_${status}"
  text="conteneur $CONTAINER état $status"
elif [ "$status" = "unhealthy" ]; then
  failures=$((failures + 1))
  reason="unhealthy"
  text="conteneur $CONTAINER unhealthy"
elif [ "$status" != "healthy" ] && [ "$status" != "running" ]; then
  failures=$((failures + 1))
  reason="container_${status}"
  text="conteneur $CONTAINER état $status"
else
  body="$(curl -fsS --max-time 5 "$HEALTH_URL" 2>/dev/null || true)"
  if ! printf '%s' "$body" | grep -q '"ok":true'; then
    failures=$((failures + 1))
    if [ "$failures" -ge 2 ]; then
      reason="health_failed"
      text="/api/health a échoué $failures fois de suite"
    else
      printf '%s warn watchdog health première échec (pas encore alerte)\n' "$now" >>"$LOG"
    fi
  else
    if [ -n "$last_reason" ] && [ "$last_reason" != "ok" ]; then
      printf '%s info watchdog recovered après %s\n' "$now" "$last_reason" >>"$LOG"
    fi
    failures=0
    last_reason="ok"
  fi
fi

if [ -n "$reason" ]; then
  alert "$reason" "$text"
fi

printf '%s|%s|%s\n' "$failures" "$last_reason" "$last_alert_epoch" >"$STATE"
