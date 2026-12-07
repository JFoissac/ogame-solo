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

# docker compose résout « . » au lancement : se placer dans la cible évite un permission denied.
cd "$TARGET"

COMPOSE=(docker compose --project-directory "$TARGET" -f "$TARGET/docker-compose.yml")

log info "début stamp=$STAMP source=$SOURCE cible=$TARGET"

# Lit l'état du monde directement dans SQLite, sans session HTTP : depuis les
# multi-pseudos, `/api/world` répond 401 sans cookie, ce qui annulait le
# déploiement avant l'arrêt et déclenchait un faux retour arrière après.
# Sortie : started seq seed humanEmpireId empires planètes saveVersion.
WORLD_STATE_SQL='
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[1], { readOnly: true });
db.exec("PRAGMA busy_timeout = 5000");
const row = db.prepare("SELECT seq, save_version, state_json FROM world WHERE id = 1").get();
const started = db.prepare("SELECT value FROM meta WHERE key = ?").get("started");
db.close();
if (!row) throw new Error("monde absent");
const w = JSON.parse(row.state_json);
console.log([
  started?.value === "1",
  row.seq,
  w.seed,
  w.humanEmpireId,
  Array.isArray(w.empires) ? w.empires.length : 0,
  Array.isArray(w.planets) ? w.planets.length : 0,
  row.save_version,
].join(" "));
'

# Une lecture partielle ou non numérique n'est pas une référence : on la jette
# (sinon les comparaisons arithmétiques de verify échouent salement).
valid_world_state() {
  printf '%s' "$1" | grep -Eq '^(true|false) [0-9]+ [0-9]+ [0-9]+ [0-9]+ [0-9]+ [0-9]+$'
}

# Lit l'état du monde sans jamais pouvoir bloquer : chaque tentative est bornée
# par `timeout`, et un échec passe à la suivante puis rend un état vide.
#   1. node hôte sur le fichier (aucun conteneur à lancer) ;
#   2. `compose exec` dans le conteneur en marche (aucun conteneur créé) ;
#   3. `compose run` éphémère en dernier recours (conteneur arrêté).
read_world_state() {
  local db="$1"
  local out=""
  if [ -f "$db" ]; then
    out="$(timeout 10 node -e "$WORLD_STATE_SQL" "$db" 2>>"$LOG" | tail -n 1 || true)"
  fi
  if ! valid_world_state "$out" && [ -n "$("${COMPOSE[@]}" ps -q game 2>/dev/null || true)" ]; then
    out="$(timeout 10 "${COMPOSE[@]}" exec -T game node -e "$WORLD_STATE_SQL" /data/world.sqlite 2>>"$LOG" | tail -n 1 || true)"
  fi
  if ! valid_world_state "$out" && docker image inspect "$IMAGE" >/dev/null 2>&1; then
    out="$(timeout 20 "${COMPOSE[@]}" run --rm --no-deps -T game node -e "$WORLD_STATE_SQL" /data/world.sqlite 2>>"$LOG" | tail -n 1 || true)"
  fi
  if ! valid_world_state "$out"; then out=""; fi
  printf '%s' "$out"
}

# ── 0. État du monde avant tout arrêt ──────────────────────────────────────
WAS_RUNNING=0
if [ -n "$("${COMPOSE[@]}" ps -q game 2>/dev/null || true)" ]; then
  WAS_RUNNING=1
fi
PRE_STARTED=""
PRE_SEQ=""
PRE_SEED=""
PRE_HUMAN=""
PRE_EMPIRES=""
PRE_PLANETS=""
PRE_SAVE=""
PRE_STATE=""
# POST_* sont renseignés par verify() et lus par le retour arrière : les déclarer
# ici évite un « unbound variable » sous `set -u` quand verify n'y arrive pas.
POST_STARTED=""
POST_SEQ=""
POST_SEED=""
POST_HUMAN=""
POST_EMPIRES=""
POST_PLANETS=""
POST_SAVE=""
if [ -f "$TARGET/data/world.sqlite" ]; then
  PRE_STATE="$(read_world_state "$TARGET/data/world.sqlite")"
fi
if [ -n "$PRE_STATE" ]; then
  read -r PRE_STARTED PRE_SEQ PRE_SEED PRE_HUMAN PRE_EMPIRES PRE_PLANETS PRE_SAVE <<<"$PRE_STATE"
  log info "monde avant (sqlite) : started=$PRE_STARTED seq=$PRE_SEQ seed=$PRE_SEED human=$PRE_HUMAN empires=$PRE_EMPIRES planètes=$PRE_PLANETS saveVersion=$PRE_SAVE"
elif [ "$WAS_RUNNING" = "1" ]; then
  # Sans référence, aucune comparaison fiable : ne pas arrêter la production.
  fail "monde avant illisible alors que le conteneur tourne ; déploiement annulé sans arrêt"
else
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
    --exclude='/DEPLOYED.txt' \
    --exclude='/ROLLBACK-*.md' \
    --exclude='/.deploy-commit' \
    --include='.env.example' \
    --exclude='.env*' \
    "$SOURCE"/ "$TARGET"/
  log info "rsync terminé (data racine, .env, logs, builds locaux, notes d'exploitation exclus)"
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

# ── 3. Build de la nouvelle image, conteneur en marche ─────────────────────
# Le conteneur sert depuis l'image, pas depuis les fichiers hôte : rsync et
# build peuvent tourner pendant que le jeu répond. Un build raté laisse donc
# l'ancien conteneur en place, sans aucune coupure.
if ! "${COMPOSE[@]}" build game; then
  log error "build échoué ; conteneur laissé en marche sur l'image précédente"
  fail "build échoué"
fi
log info "nouvelle image construite, conteneur toujours en marche"

# ── 4. Sauvegarde à froid ──────────────────────────────────────────────────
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

# ── 5. Démarrage et vérification ───────────────────────────────────────────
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
  local health index favicon
  health="$(http_status "$BASE_URL/api/health")"
  index="$(http_status "$BASE_URL/")"
  favicon="$(http_status "$BASE_URL/favicon.ico")"
  [ "$health" = "200" ] || { log error "/api/health = $health"; return 1; }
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
  # Lu dans SQLite, donc comparable sans session HTTP.
  local post_state
  post_state="$(read_world_state "$TARGET/data/world.sqlite")"
  if [ -z "$post_state" ]; then
    log error "monde après illisible"
    return 1
  fi
  # POST_* restent globaux : le retour arrière en a besoin pour décider d'une
  # restauration de base.
  read -r POST_STARTED POST_SEQ POST_SEED POST_HUMAN POST_EMPIRES POST_PLANETS POST_SAVE <<<"$post_state"
  log info "monde après (sqlite) : started=$POST_STARTED seq=$POST_SEQ seed=$POST_SEED human=$POST_HUMAN empires=$POST_EMPIRES planètes=$POST_PLANETS saveVersion=$POST_SAVE"
  if [ -n "$PRE_STARTED" ]; then
    [ "$POST_STARTED" = "$PRE_STARTED" ] || { log error "started a changé ($PRE_STARTED -> $POST_STARTED)"; return 1; }
    [ "$POST_SEQ" -ge "$PRE_SEQ" ] || { log error "seq $POST_SEQ < $PRE_SEQ"; return 1; }
    [ "$POST_SEED" = "$PRE_SEED" ] || { log error "seed $POST_SEED != $PRE_SEED"; return 1; }
    [ "$POST_HUMAN" = "$PRE_HUMAN" ] || { log error "humanEmpireId $POST_HUMAN != $PRE_HUMAN"; return 1; }
    [ "$POST_EMPIRES" -ge "$PRE_EMPIRES" ] || { log error "empires $POST_EMPIRES < $PRE_EMPIRES"; return 1; }
    [ "$POST_PLANETS" -ge "$PRE_PLANETS" ] || { log error "planètes $POST_PLANETS < $PRE_PLANETS"; return 1; }
    [ "$POST_SAVE" -ge "$PRE_SAVE" ] || { log error "saveVersion a reculé ($POST_SAVE < $PRE_SAVE)"; return 1; }
  fi
  log info "vérifications HTTP, asset, favicon et monde : OK"
}

# Documente ce qui a réellement été exécuté par le retour arrière.
write_rollback_doc() {
  local doc="$TARGET/ROLLBACK-prod-$STAMP.md"
  local db_line="base inchangée"
  if [ "${RESTORED_DB:-0}" = "1" ]; then
    db_line="base restaurée depuis $COLD_BACKUP (WAL/SHM supprimés, check-db OK)"
  fi
  {
    printf '# Rollback — prod ogame-solo, déploiement %s\n\n' "$STAMP"
    printf -- '- commit cible : %s\n' "$(git -C "$SOURCE" rev-parse HEAD 2>/dev/null || echo inconnu)"
    printf -- '- schéma avant/après : %s -> %s\n' "${PRE_SAVE:-?}" "${POST_SAVE:-illisible}"
    printf -- '- image précédente : %s (%s)\n' "${IMAGE%%:*}:previous" "$(docker image inspect --format '{{.Id}}' "${IMAGE%%:*}:previous" 2>/dev/null || echo inconnu)"
    printf -- '- %s\n' "$db_line"
    printf -- '- sauvegarde à froid : %s\n\n' "${COLD_BACKUP:-aucune}"
    printf '## Procédure exécutée automatiquement\n\n```\n'
    printf 'docker tag %s %s\n' "${IMAGE%%:*}:previous" "$IMAGE"
    if [ "${RESTORED_DB:-0}" = "1" ]; then
      printf 'docker compose --project-directory %s stop -t 30 game\n' "$TARGET"
      printf 'rm -f %s/data/world.sqlite-wal %s/data/world.sqlite-shm\n' "$TARGET" "$TARGET"
      printf 'cp -f %s %s/data/world.sqlite\n' "$COLD_BACKUP" "$TARGET"
      printf 'node %s/scripts/ops/check-db.mjs %s/data/world.sqlite\n' "$TARGET" "$TARGET"
    fi
    printf 'docker compose --project-directory %s up -d --no-build game\n' "$TARGET"
    printf '```\n\n'
    printf 'État final : %s\n' "${ROLLBACK_SUMMARY:-inconnu}"
  } >"$doc" 2>>"$LOG" || log warn "écriture du document de retour arrière impossible : $doc"
  log warn "document de retour arrière : $doc"
}

if ! verify; then
  log error "vérification échouée ; retour arrière automatique"
  RESTORED_DB=0
  # POST_* n'est renseigné que si verify a pu atteindre la lecture du monde.
  # Si le nouveau conteneur n'est jamais devenu sain, POST_SAVE est vide : relire
  # la base ici, sinon on rebasculerait l'image seule sur un schéma déjà migré.
  if [ -z "$POST_SAVE" ]; then
    POST_STATE="$(read_world_state "$TARGET/data/world.sqlite")"
    if [ -n "$POST_STATE" ]; then
      read -r POST_STARTED POST_SEQ POST_SEED POST_HUMAN POST_EMPIRES POST_PLANETS POST_SAVE <<<"$POST_STATE"
      log warn "monde après relu pour le retour arrière : saveVersion=$POST_SAVE seq=$POST_SEQ"
    else
      log error "monde après illisible : schéma de la base inconnu"
    fi
  fi
  # Restaurer la base si le schéma a avancé, ou si on ne peut plus le lire alors
  # qu'on avait une référence avant le déploiement.
  NEED_DB_RESTORE=0
  if [ -n "$PRE_SAVE" ]; then
    if [ -z "$POST_SAVE" ] || [ "$POST_SAVE" -gt "$PRE_SAVE" ]; then
      NEED_DB_RESTORE=1
    fi
  fi
  if [ "$NEED_DB_RESTORE" = "1" ]; then
    if [ -z "${COLD_BACKUP:-}" ] || [ ! -f "$COLD_BACKUP" ]; then
      log error "schéma ${PRE_SAVE:-?} -> ${POST_SAVE:-illisible} sans sauvegarde à froid ; aucun retour arrière tenté, service en marche sur l'image déployée, base et image laissées en l'état"
      ROLLBACK_SUMMARY="échec : sauvegarde à froid absente ; service en marche sur l'image déployée, base et image laissées en l'état"
      write_rollback_doc
      exit 1
    fi
    log warn "schéma ${PRE_SAVE:-?} -> ${POST_SAVE:-illisible} : restauration de $COLD_BACKUP"
    if ! "${COMPOSE[@]}" stop -t 30 game >/dev/null 2>&1; then
      log error "arrêt du conteneur impossible ; état du service incertain, base et image laissées en l'état"
      ROLLBACK_SUMMARY="échec : arrêt impossible, état du service incertain, base et image laissées en l'état"
      write_rollback_doc
      exit 1
    fi
    rm -f "$TARGET/data/world.sqlite-wal" "$TARGET/data/world.sqlite-shm"
    if ! cp -f "$COLD_BACKUP" "$TARGET/data/world.sqlite"; then
      log error "restauration de la base impossible ; service arrêté, base et image laissées en l'état"
      ROLLBACK_SUMMARY="échec : copie de la sauvegarde impossible, service arrêté, base et image laissées en l'état"
      write_rollback_doc
      exit 1
    fi
    # Le serveur tourne en utilisateur non privilégié : la base restaurée doit
    # garder le propriétaire du répertoire de données pour rester inscriptible.
    chown --reference="$TARGET/data" "$TARGET/data/world.sqlite" 2>/dev/null || true
    if ! node "$TARGET/scripts/ops/check-db.mjs" "$TARGET/data/world.sqlite" >>"$LOG" 2>&1; then
      log error "base restaurée illisible ; service arrêté, base et image laissées en l'état"
      ROLLBACK_SUMMARY="échec : base restaurée illisible, service arrêté, base et image laissées en l'état"
      write_rollback_doc
      exit 1
    fi
    RESTORED_DB=1
    log warn "base restaurée depuis $COLD_BACKUP (WAL/SHM supprimés)"
  fi
  if docker image inspect "${IMAGE%%:*}:previous" >/dev/null 2>&1; then
    docker tag "${IMAGE%%:*}:previous" "$IMAGE"
    "${COMPOSE[@]}" up -d --no-build game >/dev/null
    if wait_healthy && [ "$(http_status "$BASE_URL/api/health")" = "200" ]; then
      log warn "retour arrière terminé : image précédente saine"
      ROLLBACK_SUMMARY="image précédente saine, base restaurée=$RESTORED_DB"
    else
      log error "retour arrière incomplet ; intervention manuelle requise"
      ROLLBACK_SUMMARY="incomplet : image précédente non saine, intervention manuelle requise"
    fi
  else
    log error "aucune image précédente pour revenir en arrière"
    ROLLBACK_SUMMARY="échec : aucune image précédente disponible"
  fi
  write_rollback_doc
  exit 1
fi

docker tag "$IMAGE" "${IMAGE%%:*}:deployed-$STAMP" >/dev/null 2>&1 || true
if [ -d "$SOURCE/.git" ]; then
  # `git` refuse un dépôt appartenant à un autre utilisateur (dubious ownership)
  # quand le script tourne en root sur un clone d'un autre compte : sans
  # safe.directory la commande échouait et, la redirection ayant déjà tronqué
  # le fichier, la cible gardait un .deploy-commit vide. On lit le SHA dans une
  # variable et on ne remplace le fichier qu'en cas de succès.
  DEPLOYED_SHA="$(git -c safe.directory="$SOURCE" -C "$SOURCE" rev-parse HEAD 2>/dev/null || true)"
  if [ -n "$DEPLOYED_SHA" ] && printf '%s\n' "$DEPLOYED_SHA" >"$TARGET/.deploy-commit.tmp"; then
    mv -f "$TARGET/.deploy-commit.tmp" "$TARGET/.deploy-commit"
  else
    rm -f "$TARGET/.deploy-commit.tmp"
    log warn "SHA de $SOURCE illisible ; .deploy-commit laissé inchangé"
  fi
fi
log info "déploiement réussi stamp=$STAMP"
