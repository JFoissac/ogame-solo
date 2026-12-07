# Phase 1 — sauvegardes multi-bases et garde-fou de déploiement

Bases concernées : `data/world.sqlite`, `data/admin.sqlite`, `data/worlds/*.sqlite`.
Le contrôle d'intégrité n'existe qu'à un endroit : `checkDatabase` dans
`scripts/ops/backup.mjs` (`check-db.mjs` et `verify-restore.ts` l'importent).

## 1. Garde-fou de version

`deploy.sh` compare, avant rsync, build et arrêt, chaque base à `saveVersion`
(`packages/sim/src/state.ts`) et `CATALOG_VERSION` (`packages/data/src/catalog.ts`)
du source. Une base illisible compte comme divergente.

| Lancement | Divergence |
| --- | --- |
| `AUTO_DEPLOY=1` | refus, code 1, conteneur intact |
| manuel | avertissement, on continue |
| `--check-versions` | code 1, rien d'autre (0 si conforme) |

Deux conséquences à connaître :

- un commit qui change `saveVersion` ou le catalogue se déploie à la main ;
- un monde secondaire n'est migré qu'à son ouverture. Après ce déploiement
  manuel, un monde dormant garde l'ancienne version et **bloque l'automatique**
  jusqu'à ce que son joueur revienne. `--check-versions` nomme les bases en cause.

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
- `scripts/ops/backup.sh` (ancien timer) reste mono-base : `world.sqlite` seul.
- `verify:restore --all` démarre un vrai serveur (port éphémère) pour chaque
  sauvegarde du monde par défaut ; admin et mondes secondaires : intégrité et schéma.
- Copies froides d'un déploiement : `<base>.sqlite.bak-STAMP` à côté de chaque
  base. Aucune purge automatique : surveiller l'espace disque.

## 4. Restaurer une base

Après un échec, `deploy.sh` restaure seul les bases illisibles ou au schéma avancé
et écrit `ROLLBACK-prod-STAMP.md` avec la commande de chaque base. À la main :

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

Non vérifié : vrai docker, vraies bases de prod, droits `deploy`/`node` réels.
