# Phase 1 — sauvegardes multi-bases et garde-fou de déploiement

Bases concernées : `data/world.sqlite`, `data/admin.sqlite`, `data/worlds/*.sqlite`.
Le contrôle d'intégrité n'existe qu'à un endroit : `checkDatabase` dans
`scripts/ops/backup.mjs` (`check-db.mjs` et `verify-restore.ts` l'importent).

## 1. Garde-fou de version

`deploy.sh` compare, avant rsync, build et arrêt, chaque base à `saveVersion`
(`packages/sim/src/state.ts`) et `CATALOG_VERSION` (`packages/data/src/catalog.ts`)
du source. `admin.sqlite` n'a pas de version : seule sa lisibilité compte.

| Lancement | `world.sqlite` divergent, ou une base illisible | Monde secondaire divergent |
| --- | --- | --- |
| `AUTO_DEPLOY=1` | refus, code 1, conteneur intact | avertissement, on continue |
| manuel | avertissement, on continue | avertissement, on continue |
| `--check-versions` | code 1, rien d'autre | avertissement, code 0 |

Deux conséquences à connaître :

- un commit qui change `saveVersion` ou le catalogue se déploie à la main : le
  monde par défaut, toujours ouvert au démarrage, serait migré aussitôt ;
- un monde secondaire n'est migré qu'à son ouverture. Dormant, il garde l'ancienne
  version sans rien bloquer : `--check-versions` liste les mondes qui migreront.

## 2. Patch à appliquer (à la main, root)

`AUTO_DEPLOY=1` dans `ogame-autodeploy.sh` ne suffit pas : `deploy-ogame-prod.sh`
relance `deploy.sh` par `sudo -u deploy`, qui efface l'environnement. Il faut les
**deux** modifications. Appliquer après la mise en ligne de ce lot (avant, la
variable est simplement ignorée).

Sauvegarde :

```bash
cd /opt/dev/ogame-solo-admin/bin
cp -p ogame-autodeploy.sh ogame-autodeploy.sh.bak-phase1
cp -p deploy-ogame-prod.sh deploy-ogame-prod.sh.bak-phase1
```

`ogame-autodeploy.sh` (appel prod seulement, le staging ne change pas) :

```diff
--- a/ogame-autodeploy.sh
+++ b/ogame-autodeploy.sh
@@ -83,3 +83,3 @@
   if [ "$env" = prod ]; then
-    /opt/dev/ogame-solo-admin/bin/deploy-ogame-prod.sh "$src" >>"$LOG" 2>&1 || rc=$?
+    AUTO_DEPLOY=1 /opt/dev/ogame-solo-admin/bin/deploy-ogame-prod.sh "$src" >>"$LOG" 2>&1 || rc=$?
   else
```

`deploy-ogame-prod.sh` :

```diff
--- a/deploy-ogame-prod.sh
+++ b/deploy-ogame-prod.sh
@@ -11,5 +11,5 @@
 exec sudo -u deploy bash -c '
   cd "$1"
-  export SOURCE="$2" TARGET="$1"
+  export SOURCE="$2" TARGET="$1" AUTO_DEPLOY="$3"
   exec bash "$2/scripts/ops/deploy.sh"
-' _ "$TARGET" "$SOURCE"
+' _ "$TARGET" "$SOURCE" "${AUTO_DEPLOY:-0}"
```

Contrôle : `bash -n ogame-autodeploy.sh && bash -n deploy-ogame-prod.sh`.

Retour arrière :

```bash
cd /opt/dev/ogame-solo-admin/bin
cp -p ogame-autodeploy.sh.bak-phase1 ogame-autodeploy.sh
cp -p deploy-ogame-prod.sh.bak-phase1 deploy-ogame-prod.sh
```

## 3. Sauvegarder

```bash
scripts/backup-sqlite.sh                                   # timer : <base>-STAMP.sqlite.gz dans backups/
node scripts/ops/backup.mjs --all --data data --dir DOSSIER # même liste, non compressé
pnpm verify:restore --all backups                          # vérifie chaque fichier
```

- Noms : `world-`, `admin-`, `<slug>-` (`worlds.admin-` pour un pseudo « admin »).
- Une base en échec n'est pas purgée, les autres sont traitées, code non nul.
- `scripts/ops/backup.sh` (ancien timer) délègue à `backup-sqlite.sh`.
- `verify:restore --all` démarre le vrai serveur (port éphémère, séquentiel) sur
  chaque monde : principal et secondaires. Il compare `/api/health` et
  `/api/world` (seq, hash, gameMs, saveVersion, started) à la sauvegarde. Admin :
  intégrité et tables `admin_session`, `admin_audit`, `admin_flags`. Une seule
  incohérence fait échouer tout le lot (code non nul, bilan `restore.summary`).
- `backup-sqlite.sh` : un fichier par base dans le même passage. Si une base
  échoue, aucune ancienne sauvegarde n'est purgée, ni pour elle ni pour les autres.
- Copies froides d'un déploiement : `<base>.sqlite.bak-STAMP` à côté de chaque
  base. Aucune purge automatique : surveiller l'espace disque.

## 4. Restaurer une base

Après un échec, `deploy.sh` restaure seul les bases illisibles ou au schéma avancé,
chacune depuis sa propre copie froide. Il vérifie ensuite que le fichier restauré
est identique octet pour octet à cette copie (`cmp`), puis lance `check-db.mjs`.
Il écrit `ROLLBACK-prod-STAMP.md` avec la commande de chaque base. À la main :

```bash
cd /opt/apps/ogame-solo
DB=data/worlds/SLUG.sqlite        # ou data/world.sqlite, data/admin.sqlite
KIND=world                        # admin pour data/admin.sqlite
docker compose stop -t 30 game
cp -p "$DB" "$DB.avant-restauration"
rm -f "$DB-wal" "$DB-shm"
cp -f "$DB.bak-STAMP" "$DB"       # ou : gunzip -c backups/SLUG-STAMP.sqlite.gz > "$DB"
chown --reference="$(dirname "$DB")" "$DB"
node scripts/ops/check-db.mjs "$DB" "$KIND"
docker compose start game
```

## 5. Vérifié sur copies (`/tmp/phase1-test`, faux `docker` et `curl`)

Bases créées par le code du dépôt (pas de données de prod).

- `--check-versions` : 0 si conforme, 1 si divergent, docker jamais appelé.
- `AUTO_DEPLOY=1` divergent : refus avant rsync, build et arrêt ; manuel : continue.
- `AUTO_DEPLOY=1` conforme : 4 copies froides, contrôle de chaque base.
- Base corrompue pendant la copie froide : annulation, ancien conteneur relancé.
- Base secondaire migrée puis échec HTTP : base restaurée, document des 4 bases.
- `backup-sqlite.sh` sain et avec une base corrompue (rétention de celle-ci intacte).
- `verify-restore --all` : archives gzip, copies à chaud, copies froides, fichier corrompu.

- `verify:restore -- --all` sur 5 mondes (principal + 4 secondaires) et admin,
  copies temporaires, mondes à des états distincts : 6/6 ok ; une seule altération
  de hash : 5 ok, 1 échec, code 1. Sortie et couples seq/hash : `/tmp/phase1-test/restore/`.
  Limite : tous les mondes sont à seq 0 (le temps avance sans événement sémantique),
  donc seq ne distingue pas encore les mondes ; hash, gameMs et saveVersion le font.
- Harnais de déploiement et de sauvegarde (`/tmp/phase1-test/run.ts`) : TOUT OK.

## 6. Contrôle hebdomadaire proposé (à installer à la main, root)

Chaque dimanche 04:30, relit la dernière sauvegarde de chaque base et la démarre.
Aucune écriture sur la prod. Log dans le dossier des sauvegardes (pas pris en
compte par la rétention).

```bash
cat > /etc/cron.d/ogame-verify-restore <<'EOF'
PATH=/usr/local/bin:/usr/bin:/bin
# Phase 1 : contrôle hebdomadaire des dernières sauvegardes (ogame-solo)
30 4 * * 0 deploy cd /opt/dev/ogame-solo-master && pnpm verify:restore -- --all /opt/apps/ogame-solo/backups --latest >> /opt/apps/ogame-solo/backups/verify-restore-weekly.log 2>&1
EOF
chmod 644 /etc/cron.d/ogame-verify-restore
```

Contrôle : `pnpm verify:restore -- --all /opt/apps/ogame-solo/backups --latest`
(code 0, dernière ligne `restore.summary` avec `failed: 0`).

Retour arrière : `rm /etc/cron.d/ogame-verify-restore`.

Prérequis non vérifié sur l'hôte : Node 22 avec `node:sqlite`, `pnpm` et les
dépendances installées dans `/opt/dev/ogame-solo-master`.

Non vérifié : vrai docker, vraies bases de prod, droits `deploy`/`node` réels,
cron sur l'hôte, `backup-sqlite.sh` avec un vrai conteneur (nouvel ordre de purge
seulement testé avec un faux docker).
