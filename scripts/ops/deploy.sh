#!/usr/bin/env bash
# Déploiement idempotent d'« Héritage Stellaire » sur le VPS.
#
#   scripts/ops/deploy.sh
#   scripts/ops/deploy.sh --check-versions   # contrôle seul : 0 conforme, 1 divergent
#
# AUTO_DEPLOY=1 (déclencheur push) : refuse, avant rsync, build et arrêt, si
# world.sqlite n'a pas la saveVersion et le catalogue du source, ou si une base est
# illisible. En manuel, avertit et continue.
# --check-versions sur une cible sans docker-compose.yml (copie de test) lit les
# bases avec le node hôte et n'appelle jamais docker.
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
AUTO_DEPLOY="${AUTO_DEPLOY:-0}"
CHECK_ONLY=0
case "${1:-}" in
  "") ;;
  --check-versions) CHECK_ONLY=1 ;;
  *) echo "option inconnue : $1" >&2; exit 2 ;;
esac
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

if [ ! -f "$TARGET/docker-compose.yml" ] && [ "$CHECK_ONLY" = "0" ]; then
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

# Une ligne « base saveVersion catalogue seq » par base (backup.mjs --inspect).
# $1 : suffixe éventuel, pour lire les copies froides. Le conteneur passe en
# premier : lue par l'hôte, une base fermée recevrait des sidecars -wal/-shm
# d'un autre propriétaire, que le serveur ne pourrait plus écrire.
inspect_dbs() {
  local out="" script="$SOURCE/scripts/ops/backup.mjs"
  local args=(--inspect "--suffix=${1:-}")
  if [ -f "$TARGET/docker-compose.yml" ]; then
    if [ -n "$("${COMPOSE[@]}" ps -q game 2>/dev/null || true)" ]; then
      out="$(timeout 60 "${COMPOSE[@]}" exec -T game node --input-type=module - --data /data "${args[@]}" <"$script" 2>>"$LOG" || true)"
    fi
    if [ -z "$out" ] && docker image inspect "$IMAGE" >/dev/null 2>&1; then
      out="$(timeout 60 "${COMPOSE[@]}" run --rm --no-deps -T game node --input-type=module - --data /data "${args[@]}" <"$script" 2>>"$LOG" || true)"
    fi
  fi
  if [ -z "$out" ]; then
    out="$(timeout 60 node "$script" --data "$TARGET/data" "${args[@]}" 2>>"$LOG" || true)"
  fi
  printf '%s' "$out"
}

# Versions attendues, lues dans le source avant tout build.
EXPECTED_SAVE="$(sed -nE 's/^[[:space:]]*saveVersion: ([0-9]+),.*/\1/p' "$SOURCE/packages/sim/src/state.ts" | head -n 1 || true)"
EXPECTED_CATALOG="$(sed -nE "s/^export const CATALOG_VERSION = '([^']+)'.*/\1/p" "$SOURCE/packages/data/src/catalog.ts" | head -n 1 || true)"

# Compare chaque base aux versions du source. Bloquent : le monde par défaut
# divergent (migré dès le démarrage) et toute base illisible.
check_versions() {
  local states rel save catalog seq rc=0
  if [ -z "$EXPECTED_SAVE" ] || [ -z "$EXPECTED_CATALOG" ]; then
    log error "versions attendues illisibles dans $SOURCE"
    return 1
  fi
  states="$(inspect_dbs)"
  if [ -z "$states" ]; then
    if [ "$CHECK_ONLY" = "0" ] && [ ! -e "$TARGET/data/world.sqlite" ] && [ ! -e "$TARGET/data/worlds" ]; then
      return 0 # premier déploiement
    fi
    log error "aucune base lisible dans $TARGET/data"
    return 1
  fi
  while read -r rel save catalog seq; do
    log info "base $rel : saveVersion=$save catalogue=$catalog seq=$seq"
    if [ "$save" = "-" ]; then continue; fi
    if [ "$save" != "$EXPECTED_SAVE" ] || [ "$catalog" != "$EXPECTED_CATALOG" ]; then
      if [[ "$rel" == worlds/* ]] && [ "$save" != "ERR" ]; then
        log warn "avertissement : monde $(basename "$rel" .sqlite) migrera à son ouverture (saveVersion=$save catalogue=$catalog)"
        continue
      fi
      log error "version divergente : $rel a saveVersion=$save catalogue=$catalog, le source attend saveVersion=$EXPECTED_SAVE catalogue=$EXPECTED_CATALOG"
      rc=1
    fi
  done <<<"$states"
  return "$rc"
}

if check_versions; then
  log info "monde par défaut conforme au source (saveVersion=$EXPECTED_SAVE catalogue=$EXPECTED_CATALOG)"
  if [ "$CHECK_ONLY" = "1" ]; then exit 0; fi
elif [ "$CHECK_ONLY" = "1" ]; then
  exit 1
elif [ "$AUTO_DEPLOY" = "1" ]; then
  fail "déploiement automatique refusé : versions divergentes ; aucun build, aucun arrêt, conteneur intact. Déployer à la main après vérification."
else
  log warn "versions divergentes : déploiement manuel, on continue"
fi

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
NEW_IMAGE_ID="$(docker image inspect --format '{{.Id}}' "$IMAGE" 2>/dev/null || true)"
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
  STOPPED=1
  "${COMPOSE[@]}" stop -t 30 game >/dev/null
  log info "conteneur arrêté proprement pour sauvegarde à froid"
fi
COLD_SUFFIX=".bak-$STAMP"
COLD_STATES=""
# Base -> sa copie froide, à côté d'elle.
cold_path() { printf '%s' "$TARGET/data/$1$COLD_SUFFIX"; }
if [ -f "$TARGET/data/world.sqlite" ] || [ -f "$TARGET/data/admin.sqlite" ] || [ -d "$TARGET/data/worlds" ]; then
  # VACUUM INTO inclut le WAL, contrairement à une copie brute du seul fichier
  # principal ; backup.mjs contrôle ensuite l'intégrité de chaque copie. Lancé
  # avec l'utilisateur du conteneur (node) pour que les sidecars SQLite restent
  # accessibles au serveur après le redémarrage.
  if docker image inspect "$IMAGE" >/dev/null 2>&1; then
    COLD_CMD=("${COMPOSE[@]}" run --rm --no-deps -T game node --input-type=module - --data /data)
  else
    COLD_CMD=(node --input-type=module - --data "$TARGET/data")
  fi
  "${COLD_CMD[@]}" --suffix "$COLD_SUFFIX" <"$SOURCE/scripts/ops/backup.mjs" >>"$LOG" 2>&1 \
    || fail "sauvegarde à froid impossible pour au moins une base ; déploiement annulé, ancien conteneur relancé"
  # Référence du contrôle final : le contenu réel des copies, pas l'état d'avant build.
  COLD_STATES="$(inspect_dbs "$COLD_SUFFIX")"
  if [ -z "$COLD_STATES" ] || grep -q ' ERR ' <<<"$COLD_STATES"; then
    fail "sauvegarde à froid illisible ; déploiement annulé, ancien conteneur relancé"
  fi
  while read -r rel save catalog seq; do
    # Une action joueur pendant le build peut avoir fait avancer seq, jamais reculer.
    if [ "$rel" = "world.sqlite" ] && [ -n "$PRE_SEQ" ] && [ "$seq" -lt "$PRE_SEQ" ]; then
      fail "sauvegarde à froid incohérente (seq $seq < $PRE_SEQ) ; déploiement annulé, ancien conteneur relancé"
    fi
    log info "sauvegarde à froid vérifiée : $(cold_path "$rel") (saveVersion=$save catalogue=$catalog seq=$seq)"
  done <<<"$COLD_STATES"
else
  log warn "aucune base à sauvegarder (premier déploiement)"
fi

# Compare l'état courant de chaque base à sa copie froide.
# RESTORE_DBS : bases devenues illisibles ou de schéma avancé, à restaurer en
# cas de retour arrière. Code non nul si une base ne passe pas le contrôle.
RESTORE_DBS=()
compare_dbs() {
  local states rel save catalog seq now_save now_catalog now_seq rc=0
  RESTORE_DBS=()
  if [ -z "$COLD_STATES" ]; then return 0; fi
  states="$(inspect_dbs)"
  while read -r rel save catalog seq; do
    read -r now_save now_catalog now_seq < <(awk -v rel="$rel" '$1 == rel { print $2, $3, $4 }' <<<"$states") || true
    log info "base $rel après : saveVersion=${now_save:-absente} catalogue=${now_catalog:-absent} seq=${now_seq:-absent}"
    if [ -z "$now_save" ] || [ "$now_save" = "ERR" ]; then
      log error "base $rel illisible après déploiement"
      RESTORE_DBS+=("$rel")
      rc=1
      continue
    fi
    if [ "$save" = "-" ]; then continue; fi
    if [ "$now_save" -gt "$save" ]; then RESTORE_DBS+=("$rel"); fi
    # Un monde secondaire n'est migré qu'à son ouverture : ancienne ou nouvelle version.
    if [ "$now_save" != "$save" ] && [ "$now_save" != "$EXPECTED_SAVE" ]; then
      log error "base $rel : saveVersion $now_save inattendue (avant $save, source $EXPECTED_SAVE)"
      rc=1
    elif [ "$now_seq" -lt "$seq" ]; then
      log error "base $rel : seq $now_seq < $seq"
      rc=1
    fi
  done <<<"$COLD_STATES"
  return "$rc"
}

db_kind() { if [ "$1" = "admin.sqlite" ]; then echo admin; else echo world; fi; }

print_restore() {
  local db="$TARGET/data/$1"
  printf 'rm -f %s-wal %s-shm\n' "$db" "$db"
  printf 'cp -f %s %s\n' "$(cold_path "$1")" "$db"
  printf 'chown --reference=%s %s\n' "$(dirname "$db")" "$db"
  printf 'node %s/scripts/ops/check-db.mjs %s %s\n' "$TARGET" "$db" "$(db_kind "$1")"
}

# ── 5. Démarrage et vérification ───────────────────────────────────────────
# --force-recreate : même tag, image reconstruite. Sans lui, compose peut
# relancer l'ancien conteneur et le déploiement ne servirait pas le nouveau code.
"${COMPOSE[@]}" up -d --no-build --force-recreate game >/dev/null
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
  # Le conteneur doit tourner sur l'image construite, pas sur l'ancienne.
  local cid running_image
  cid="$("${COMPOSE[@]}" ps -q game 2>/dev/null || true)"
  running_image="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null || true)"
  if [ -n "$NEW_IMAGE_ID" ] && [ "$running_image" != "$NEW_IMAGE_ID" ]; then
    log error "conteneur sur l'image ${running_image:-inconnue}, attendu $NEW_IMAGE_ID"
    return 1
  fi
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
  compare_dbs || return 1
  log info "vérifications HTTP, asset, favicon et bases : OK"
}

# Documente ce qui a réellement été exécuté par le retour arrière.
write_rollback_doc() {
  local doc="$TARGET/ROLLBACK-prod-$STAMP.md"
  local db_line="bases inchangées" rel rest
  if [ "${RESTORED_DB:-0}" = "1" ]; then
    db_line="bases restaurées (WAL/SHM supprimés, check-db OK) : ${RESTORE_DBS[*]}"
  fi
  {
    printf '# Rollback — prod ogame-solo, déploiement %s\n\n' "$STAMP"
    printf -- '- commit cible : %s\n' "$(git -C "$SOURCE" rev-parse HEAD 2>/dev/null || echo inconnu)"
    printf -- '- schéma avant/après : %s -> %s\n' "${PRE_SAVE:-?}" "${POST_SAVE:-illisible}"
    printf -- '- image précédente : %s (%s)\n' "${IMAGE%%:*}:previous" "$(docker image inspect --format '{{.Id}}' "${IMAGE%%:*}:previous" 2>/dev/null || echo inconnu)"
    printf -- '- %s\n' "$db_line"
    printf '\n## Sauvegardes à froid et restauration par base (conteneur arrêté)\n\n'
    if [ -z "$COLD_STATES" ]; then printf 'Aucune sauvegarde à froid.\n\n'; fi
    while read -r rel rest; do
      if [ -z "$rel" ]; then continue; fi
      printf '%s <- %s\n\n```\n' "$rel" "$(cold_path "$rel")"
      print_restore "$rel"
      printf '```\n\n'
    done <<<"$COLD_STATES"
    printf '## Procédure exécutée automatiquement\n\n```\n'
    printf 'docker tag %s %s\n' "${IMAGE%%:*}:previous" "$IMAGE"
    if [ "${RESTORED_DB:-0}" = "1" ]; then
      printf 'docker compose --project-directory %s stop -t 30 game\n' "$TARGET"
      for rel in "${RESTORE_DBS[@]}"; do print_restore "$rel"; done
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
  # Restaurer chaque base dont le schéma a avancé, ou devenue illisible alors
  # qu'on en a une copie froide.
  compare_dbs || true
  if [ "${#RESTORE_DBS[@]}" -gt 0 ]; then
    for rel in "${RESTORE_DBS[@]}"; do
      if [ ! -f "$(cold_path "$rel")" ]; then
        log error "sauvegarde à froid de $rel absente ; aucun retour arrière tenté, service en marche sur l'image déployée, bases et image laissées en l'état"
        ROLLBACK_SUMMARY="échec : sauvegarde à froid de $rel absente ; service en marche sur l'image déployée, bases et image laissées en l'état"
        write_rollback_doc
        exit 1
      fi
    done
    log warn "restauration de : ${RESTORE_DBS[*]}"
    if ! "${COMPOSE[@]}" stop -t 30 game >/dev/null 2>&1; then
      log error "arrêt du conteneur impossible ; état du service incertain, base et image laissées en l'état"
      ROLLBACK_SUMMARY="échec : arrêt impossible, état du service incertain, base et image laissées en l'état"
      write_rollback_doc
      exit 1
    fi
    for rel in "${RESTORE_DBS[@]}"; do
      DB="$TARGET/data/$rel"
      rm -f "$DB-wal" "$DB-shm"
      if ! cp -f "$(cold_path "$rel")" "$DB"; then
        log error "restauration de $rel impossible ; service arrêté, image laissée en l'état"
        ROLLBACK_SUMMARY="échec : copie de la sauvegarde de $rel impossible, service arrêté, image laissée en l'état"
        write_rollback_doc
        exit 1
      fi
      # Le serveur tourne en utilisateur non privilégié : la base restaurée doit
      # garder le propriétaire du répertoire de données pour rester inscriptible.
      chown --reference="$(dirname "$DB")" "$DB" 2>/dev/null || true
      # Chaque base revient de son propre fichier : contenu identique octet pour octet.
      if ! cmp -s "$(cold_path "$rel")" "$DB"; then
        log error "base $rel restaurée différente de sa sauvegarde à froid ; service arrêté, image laissée en l'état"
        ROLLBACK_SUMMARY="échec : base $rel différente de sa sauvegarde, service arrêté, image laissée en l'état"
        write_rollback_doc
        exit 1
      fi
      if ! node "$SOURCE/scripts/ops/check-db.mjs" "$DB" "$(db_kind "$rel")" >>"$LOG" 2>&1; then
        log error "base $rel restaurée illisible ; service arrêté, image laissée en l'état"
        ROLLBACK_SUMMARY="échec : base $rel restaurée illisible, service arrêté, image laissée en l'état"
        write_rollback_doc
        exit 1
      fi
      log warn "base $rel restaurée depuis $(cold_path "$rel") (WAL/SHM supprimés, identique octet pour octet)"
    done
    RESTORED_DB=1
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
