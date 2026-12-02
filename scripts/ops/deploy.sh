#!/usr/bin/env bash
# Déploiement idempotent d'« Héritage Stellaire » sur le VPS.
#
#   scripts/ops/deploy.sh
#
# Étapes : rsync hors données, sauvegarde froide datée, build, up -d,
# vérifications réelles (conteneur sain, HTTP, favicon, asset du commit, monde
# inchangé) et retour arrière automatique si une vérification échoue.
#
# Ne remet jamais le monde à zéro, n'appelle aucune route de jeu et ne touche
# pas directement à data/world.sqlite hors de la copie à froid documentée.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE="${SOURCE:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
TARGET="${TARGET:-/opt/apps/ogame-solo}"
BASE_URL="${BASE_URL:-http://127.0.0.1:8787}"
IMAGE="${IMAGE:-ogame-solo-game:latest}"
STAMP="$(date +%Y%m%d-%H%M%S)"
LOG_DIR="$TARGET/logs"
LOG="$LOG_DIR/deploy.log"
mkdir -p "$LOG_DIR"

rotate_log() {
  local file="$1"
  if [ -f "$file" ] && [ "$(stat -c%s "$file")" -gt 5242880 ]; then
    mv -f "$file" "$file.1"
  fi
}

log() {
  local level="$1"
  shift
  local line
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) $level deploy $*"
  rotate_log "$LOG"
  printf '%s\n' "$line" | tee -a "$LOG"
}

fail() {
  log error "$*"
  exit 1
}

if [ ! -f "$TARGET/docker-compose.yml" ]; then
  fail "cible invalide : $TARGET (docker-compose.yml absent)"
fi

COMPOSE=(docker compose --project-directory "$TARGET" -f "$TARGET/docker-compose.yml")

log info "début stamp=$STAMP source=$SOURCE cible=$TARGET"

# ── 0. État du monde avant tout arrêt ──────────────────────────────────────
PRE_JSON="$LOG_DIR/.deploy-pre.json"
WAS_RUNNING=0
if [ -n "$("${COMPOSE[@]}" ps -q game 2>/dev/null || true)" ]; then
  WAS_RUNNING=1
fi
if curl -fsS --max-time 5 "$BASE_URL/api/world" -o "$PRE_JSON" 2>/dev/null; then
  read -r PRE_STARTED PRE_SEQ PRE_SEED PRE_HUMAN PRE_EMPIRES PRE_PLANETS PRE_SAVE PRE_LLM < <(
    node -e '
      const d = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
      const w = d.world ?? {};
      console.log([
        d.started === true,
        d.seq,
        w.seed,
        w.humanEmpireId,
        Array.isArray(w.empires) ? w.empires.length : 0,
        Array.isArray(w.planets) ? w.planets.length : 0,
        d.saveVersion ?? w.saveVersion,
        "llm" in d,
      ].join(" "));
    ' "$PRE_JSON"
  )
  log info "monde avant : started=$PRE_STARTED seq=$PRE_SEQ seed=$PRE_SEED human=$PRE_HUMAN empires=$PRE_EMPIRES planètes=$PRE_PLANETS saveVersion=$PRE_SAVE llm=$PRE_LLM"
elif [ "$WAS_RUNNING" = "1" ]; then
  # Sans référence, aucune comparaison fiable : ne pas arrêter la production.
  fail "monde avant illisible alors que le conteneur tourne ; déploiement annulé sans arrêt"
else
  PRE_STARTED=""
  PRE_SEQ=""
  PRE_SEED=""
  PRE_HUMAN=""
  PRE_EMPIRES=""
  PRE_PLANETS=""
  PRE_SAVE=""
  PRE_LLM=""
  log warn "monde avant illisible (premier déploiement ou serveur arrêté)"
fi

# ── 1. Code hors données ────────────────────────────────────────────────────
if [ "$SOURCE" != "$TARGET" ]; then
  command -v rsync >/dev/null 2>&1 || fail "rsync absent"
  # Les exclusions de données sont ancrées à la racine. Sans le « / », `data/`
  # excluait aussi `packages/data/` : le build gardait un catalogue périmé
  # (ruleset-1) et échouait sur les types du nouveau moteur.
  rsync -a --delete \
    --exclude='.git/' \
    --exclude='node_modules/' \
    --exclude='/data/' \
    --exclude='/data-staging/' \
    --exclude='/backups/' \
    --exclude='/logs/' \
    --exclude='/.ops/' \
    --exclude='/out/' \
    --exclude='dist/' \
    --exclude='test-results/' \
    --exclude='playwright-report/' \
    --include='.env.example' \
    --exclude='.env*' \
    "$SOURCE"/ "$TARGET"/
  log info "rsync terminé (data racine, .env, logs, builds locaux exclus)"
fi
if [ -f "$TARGET/.env" ]; then
  chmod 600 "$TARGET/.env"
fi

# ── 2. Image précédente pour le retour arrière ──────────────────────────────
if docker image inspect "$IMAGE" >/dev/null 2>&1; then
  docker tag "$IMAGE" "${IMAGE%%:*}:previous"
  docker tag "$IMAGE" "${IMAGE%%:*}:rollback-$STAMP"
  log info "image précédente conservée : ${IMAGE%%:*}:previous"
else
  log warn "aucune image précédente ; le retour arrière automatique sera indisponible"
fi

# ── 3. Sauvegarde à froid ──────────────────────────────────────────────────
STOPPED=0
restart_after_failure() {
  if [ "$STOPPED" = "1" ]; then
    log warn "échec pendant l'arrêt : redémarrage de l'ancien conteneur"
    "${COMPOSE[@]}" start game >/dev/null 2>&1 || true
    STOPPED=0
  fi
}
trap restart_after_failure EXIT
if [ "$WAS_RUNNING" = "1" ]; then
  "${COMPOSE[@]}" stop -t 30 game >/dev/null
  STOPPED=1
  log info "conteneur arrêté proprement pour sauvegarde à froid"
fi
if [ -f "$TARGET/data/world.sqlite" ]; then
  COLD_BACKUP="$TARGET/data/world.sqlite.bak-$STAMP"
  # VACUUM INTO inclut le WAL déjà checkpointé par l'arrêt propre, contrairement
  # à une copie brute du seul fichier principal. Le script tourne avec
  # l'utilisateur du conteneur (node) pour que les sidecars SQLite restent
  # accessibles au serveur après le redémarrage.
  if docker image inspect "$IMAGE" >/dev/null 2>&1; then
    "${COMPOSE[@]}" run --rm --no-deps -T game node -e '
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(process.argv[1]);
      db.exec("PRAGMA busy_timeout = 5000");
      db.prepare("VACUUM INTO ?").run(process.argv[2]);
      db.close();
    ' /data/world.sqlite "/data/$(basename "$COLD_BACKUP")" >>"$LOG" 2>&1 || {
      rm -f "$COLD_BACKUP"
      fail "sauvegarde à froid impossible ; déploiement annulé, ancien conteneur relancé"
    }
  else
    node -e '
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(process.argv[1]);
      db.exec("PRAGMA busy_timeout = 5000");
      db.prepare("VACUUM INTO ?").run(process.argv[2]);
      db.close();
    ' "$TARGET/data/world.sqlite" "$COLD_BACKUP" >>"$LOG" 2>&1 || {
      rm -f "$COLD_BACKUP"
      fail "sauvegarde à froid impossible ; déploiement annulé, ancien conteneur relancé"
    }
  fi
  if ! node "$TARGET/scripts/ops/check-db.mjs" "$COLD_BACKUP" >>"$LOG" 2>&1; then
    rm -f "$COLD_BACKUP"
    fail "sauvegarde à froid illisible ; déploiement annulé, ancien conteneur relancé"
  fi
  if ! node -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1], { readOnly: true });
    const w = db.prepare("SELECT seq FROM world WHERE id = 1").get();
    const meta = db.prepare("SELECT value FROM meta WHERE key = ?").get("started");
    db.close();
    const seq = process.argv[2];
    const started = process.argv[3];
    if (started !== "" && String(w?.seq) !== seq) throw new Error(`seq sauvegarde ${w?.seq} != ${seq}`);
    if (started !== "" && String(meta?.value === "1") !== started) throw new Error("started différent");
  ' "$COLD_BACKUP" "$PRE_SEQ" "$PRE_STARTED" >>"$LOG" 2>&1; then
    fail "sauvegarde à froid incohérente avec le monde avant ; déploiement annulé"
  fi
  log info "sauvegarde à froid vérifiée : $COLD_BACKUP"
else
  log warn "aucune base à sauvegarder (premier déploiement)"
fi

# ── 4. Build puis démarrage ────────────────────────────────────────────────
if ! "${COMPOSE[@]}" build game; then
  log error "build échoué ; redémarrage de l'image précédente"
  if docker image inspect "${IMAGE%%:*}:previous" >/dev/null 2>&1; then
    docker tag "${IMAGE%%:*}:previous" "$IMAGE"
  fi
  "${COMPOSE[@]}" up -d --no-build game >/dev/null 2>&1 || true
  fail "build échoué"
fi
"${COMPOSE[@]}" up -d game >/dev/null
STOPPED=0
log info "conteneur redémarré"

wait_healthy() {
  local deadline=$((SECONDS + 120))
  local container
  container="$("${COMPOSE[@]}" ps -q game 2>/dev/null || true)"
  while [ "$SECONDS" -lt "$deadline" ]; do
    local status
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || echo missing)"
    if [ "$status" = "healthy" ]; then return 0; fi
    sleep 2
  done
  return 1
}

http_status() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$1" || echo 000
}

verify() {
  wait_healthy || return 1
  local health world index favicon
  health="$(http_status "$BASE_URL/api/health")"
  world="$(http_status "$BASE_URL/api/world")"
  index="$(http_status "$BASE_URL/")"
  favicon="$(http_status "$BASE_URL/favicon.ico")"
  [ "$health" = "200" ] || { log error "/api/health = $health"; return 1; }
  [ "$world" = "200" ] || { log error "/api/world = $world"; return 1; }
  [ "$index" = "200" ] || { log error "/ = $index"; return 1; }
  [ "$favicon" = "200" ] || { log error "/favicon.ico = $favicon"; return 1; }

  local favicon_type
  favicon_type="$(curl -s -o /dev/null -w '%{content_type}' --max-time 10 "$BASE_URL/favicon.ico" || true)"
  case "$favicon_type" in
    image/x-icon*) ;;
    *) log error "favicon content-type = $favicon_type"; return 1 ;;
  esac

  # L'asset servi doit être exactement celui du build dans le conteneur.
  curl -fsS --max-time 10 "$BASE_URL/" -o "$LOG_DIR/.deploy-index-served.html" || return 1
  "${COMPOSE[@]}" exec -T game cat /app/apps/web/dist/index.html >"$LOG_DIR/.deploy-index-image.html" || return 1
  if ! cmp -s "$LOG_DIR/.deploy-index-served.html" "$LOG_DIR/.deploy-index-image.html"; then
    log error "index.html servi différent du build du conteneur"
    return 1
  fi
  local asset
  asset="$(grep -oE '/assets/[^"]+\.js' "$LOG_DIR/.deploy-index-served.html" | head -n 1 || true)"
  if [ -z "$asset" ]; then log error "asset JS introuvable dans index.html"; return 1; fi
  "${COMPOSE[@]}" exec -T game test -f "/app/apps/web/dist$asset" || {
    log error "asset $asset absent du conteneur"
    return 1
  }
  local asset_status asset_type
  asset_status="$(http_status "$BASE_URL$asset")"
  asset_type="$(curl -s -o /dev/null -w '%{content_type}' --max-time 10 "$BASE_URL$asset" || true)"
  [ "$asset_status" = "200" ] || { log error "asset $asset = $asset_status"; return 1; }
  case "$asset_type" in
    text/javascript*|application/javascript*) ;;
    *) log error "asset $asset content-type = $asset_type"; return 1 ;;
  esac

  # Le monde doit rester intact : même graine, même empire humain, séquence et
  # compteurs non décroissants (une action joueur avant l'arrêt reste permise).
  curl -fsS --max-time 10 "$BASE_URL/api/world" -o "$LOG_DIR/.deploy-post.json" || return 1
  if ! node -e '
    const fs = require("node:fs");
    const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const w = d.world ?? {};
    const pre = process.argv.slice(2);
    if (pre[0] !== "") {
      const [started, seq, seed, human, empires, planets, save, llm] = pre;
      const counts = [w.empires?.length, w.planets?.length];
      if (String(d.started) !== started) throw new Error("started a changé");
      if (Number(d.seq) < Number(seq)) throw new Error(`seq ${d.seq} < ${seq}`);
      if (String(w.seed) !== seed) throw new Error(`seed ${w.seed} != ${seed}`);
      if (String(w.humanEmpireId) !== human) throw new Error(`humanEmpireId ${w.humanEmpireId} != ${human}`);
      if (Number(counts[0]) < Number(empires)) throw new Error(`empires ${counts[0]} < ${empires}`);
      if (Number(counts[1]) < Number(planets)) throw new Error(`planètes ${counts[1]} < ${planets}`);
      if (Number(d.saveVersion ?? w.saveVersion) < Number(save)) throw new Error("saveVersion a reculé");
      if (String("llm" in d) !== llm) throw new Error("présence du champ llm inattendue");
    }
    console.log(JSON.stringify({ seq: d.seq, started: d.started, seed: w.seed, empires: w.empires?.length, planets: w.planets?.length }));
  ' "$LOG_DIR/.deploy-post.json" "$PRE_STARTED" "$PRE_SEQ" "$PRE_SEED" "$PRE_HUMAN" "$PRE_EMPIRES" "$PRE_PLANETS" "$PRE_SAVE" "$PRE_LLM" >>"$LOG" 2>&1; then
    log error "invariants du monde non respectés"
    return 1
  fi
  log info "vérifications HTTP, asset, favicon et monde : OK"
}

if ! verify; then
  log error "vérification échouée ; retour arrière automatique"
  if docker image inspect "${IMAGE%%:*}:previous" >/dev/null 2>&1; then
    docker tag "${IMAGE%%:*}:previous" "$IMAGE"
    "${COMPOSE[@]}" up -d --no-build game >/dev/null
    if wait_healthy && [ "$(http_status "$BASE_URL/api/health")" = "200" ]; then
      log warn "retour arrière terminé : image précédente saine"
    else
      log error "retour arrière incomplet ; intervention manuelle requise"
    fi
  else
    log error "aucune image précédente pour revenir en arrière"
  fi
  exit 1
fi

docker tag "$IMAGE" "${IMAGE%%:*}:deployed-$STAMP" >/dev/null 2>&1 || true
if [ -d "$SOURCE/.git" ]; then
  git -C "$SOURCE" rev-parse HEAD >"$TARGET/.deploy-commit" 2>/dev/null || true
fi
log info "déploiement réussi stamp=$STAMP"
