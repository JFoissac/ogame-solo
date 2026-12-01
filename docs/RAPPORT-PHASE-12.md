# Rapport phase 12 — déploiement, exploitation et refonte visuelle

État au 30/11/2026 (soir). Dépôt `/opt/dev/ogame-solo`, production
`https://ogame.169-58-117-253.sslip.io` (`/opt/apps/ogame-solo`, conteneur
`ogame-solo-game-1`). Aucun push, aucun reset de la partie de Donwar.

Commits de ce run :

| Commit | Contenu |
|---|---|
| `15d7635` | Tutoriel : reprise au rechargement, cible envoi flotte, nouveau monde sans relecture |
| `d3c6aed` | Tutoriel : relecture pas à pas, textes à 6 s, étape rapport sur Missions |
| `d2e64d1` | Contraste accessible des cartes verrouillées (retour a11y) |
| `fb181af` | Test : la carte du bâtiment en cours affiche sa progression |
| `64bd651` | UI : barres de progression des cartes en file et cibles tutoriel recherche |
| `4e2d420` | Tests E2E adaptés aux constructions gratuites et instantanées du tutoriel |
| `678460a` | Tutoriel : constructions et recherches gratuites, plafonnées à 6 s |
| `1f9bda9` | Tests : plafond de durée des commandes pendant le tutoriel |
| `47145c0` | Déploiement : exclure `.ops/` de rsync |
| `e5a27d2` | Refonte visuelle : illustrations uniques par bâtiment, recherche, vaisseau, défense, mission et objet |
| `0461bfb` | Durcissement CSRF, rate limit derrière proxy, sauvegardes vérifiables, déploiement sans perte |
| `b987048` | WIP phase 12 repris : sauvegardes, supervision, déploiement, sécurité |

## 1. Priorité 1 — refonte visuelle

### Couverture

92 sources SVG et 92 rendus WebP 304×228 dans
`apps/web/public/assets/illustrations/` (424 Ko de SVG + 651 Ko de WebP,
1,07 Mo au total, < 20 Ko par fichier, aucun raster lourd, aucune requête
réseau). Les SVG sont la source génératrice et restent versionnés ; les WebP
(rendus IA intégrés par le commit `476b1fd`) sont ce que l'interface sert,
pour la richesse space-opera demandée. Un contrôle de test impose un WebP
local pour chaque SVG.

- 18 bâtiments, dont `lunarBase`, `sensorPhalanx`, `jumpGate` distincts ;
- 16 recherches, une par `ResearchId` (`research-*.webp`) ;
- 17 vaisseaux ;
- 8 défenses, dont `defense-heavy-laser.webp` et `defense-large-dome.webp`
  (le grand dôme n'est plus confondu avec le petit ; son WebP a été rendu
  depuis le SVG source) ;
- 8 missions ;
- 4 ressources ;
- 7 écrans/états vides ;
- 13 objets d'inventaire (`fuelCell`, `repairKit`, `stealthProbe`,
  `terraformSeed`, `researchCatalyst`, `mercenaryContract`, `expeditionRelic`,
  `jumpCell`, `colonialPack`, `decryptionKey`, `continuitySeal`,
  `blueprintFragment`, `returnBeacon`).

### Intégration

- `apps/web/src/illustration.ts` : mapping par identifiant, `researchIllustration`
  et `itemIllustration`, version de cache `?v=20261130b`.
- `apps/web/src/components/ui.tsx` : `TechCard` utilise
  `researchIllustration(option.id)` au lieu du laboratoire commun.
- `apps/web/src/components/Ritual.tsx` : la collection affiche les objets
  possédés avec leur illustration (aucun nouvel écran).
- `scripts/generate-illustrations.mjs` : générateur unique et reproductible,
  palette de `docs/UI.md`, vues 3/4, gradients, halos, ombres.
- L'Étoile de la mort a un rendu dédié (sphère massive, superlaser, halo) et
  reste l'illustration la plus imposante du jeu.

### Vérifications visuelles

- Aucun corps de SVG identique et aucun WebP identique : contrôles par hash,
  **0 doublon** sur 92 fichiers de chaque type.
- Test `apps/web/test/illustrations.test.ts` : sources SVG (`role="img"`,
  titre, viewBox 320×200, pas d'URL réseau, pas de `<script`, < 12 Ko) et un
  WebP local de 0,5 à 20 Ko pour chaque SVG.
- Planches de contact 300×86 et 300×187 générées et inspectées
  (`/home/deploy/illu-test/contact.png` et `cat-*.png`), aucune illustration
  confondable ; cartes à 1440 px et 390 px couvertes par les E2E existants
  (aucun débordement).
- Poids total inférieur au budget de 1,5 Mo ; temps de chargement inchangé
  (`pnpm verify:perf` : écran jouable 3,24 s, budget 5 s).

## 2. Priorité 2 — phase 12

### LOT A — sauvegardes et restauration

- Sauvegarde à chaud quotidienne `VACUUM INTO` + `PRAGMA integrity_check`,
  rétention 14, fichier corrompu supprimé, ligne `world` obligatoire
  (`scripts/ops/backup.mjs`).
- Timer systemd installé et actif : `ogame-backup.timer` (04:15, décalage 5 min).
  Première sauvegarde réelle produite le 30/11 à 16:48 UTC, `seq=36`,
  `saveVersion=7`, contrôle OK, `data/backups/world-20261130-164833-497.sqlite`.
- Sauvegarde à froid avant chaque déploiement :
  `data/world.sqlite.bak-<horodatage>` par `VACUUM INTO` exécuté avec
  l'utilisateur du conteneur, `seq`/`started` comparés à l'avant, `cp` remplacé
  pour inclure le WAL et éviter les sidecars appartenant au mauvais utilisateur.
- Restauration testée sur copie isolée : `pnpm verify:restore -- <backup>`
  compare `started`, `seq`, `hash`, `gameMs`, `saveVersion` via le vrai serveur,
  puis détruit la copie. Preuve du run :
  `{"started":true,"seq":36,"hash":"74500f7e36631fa2","gameMs":46392282,"saveVersion":7,"matches":true}`.
- `check-db.mjs` et `verify-restore.ts` ne laissent plus de sidecars SQLite
  parasites dans le répertoire des sauvegardes.

### LOT B — supervision et métriques

- Logs JSON existants (`ts`, `level`, `event`, champs bornés), empreinte d'IP
  courte, aucun cookie/secret, rotation Docker 10 Mo × 5.
- `/api/metrics` protégé par `x-ops-token`. `OPS_TOKEN` généré localement dans
  `.env` (0600) ; sans jeton → 401, avec jeton → 200. La taille exposée inclut
  désormais le WAL (528 752 octets mesurés).
- Watchdog systemd installé : `ogame-watchdog.timer` toutes les 2 min, alerte
  après deux échecs de santé, anti-spam 15 min, journal
  `logs/watchdog.log`, webhook optionnel déjà configuré seulement.
- Test hors production : alerte `container_missing`, répétition groupée,
  puis `recovered` ; état remis à `0|ok`.
- `.env` de production : `GAME_OPEN_ACCESS=1`, `OPS_TOKEN` et `BACKUP_KEEP=14`
  ajoutés, permissions 0600, aucune valeur affichée.

### LOT C — déploiement, rollback, staging

- `scripts/ops/deploy.sh` idempotent : lecture du monde, rsync hors
  `data/`/`.env`/logs/builds, tag `:previous`, sauvegarde froide vérifiée,
  build, `up -d`, vérifications (conteneur, HTTP, favicon `image/x-icon`,
  `index.html` identique au conteneur, asset JS, invariants du monde).
- Invariants assouplis sans perte de sécurité : `started`/`seed`/
  `humanEmpireId` identiques, `seq` et compteurs non décroissants,
  `saveVersion` non décroissant, présence de `llm` identique à l'avant.
  Si `/api/world` est illisible alors que le conteneur tourne, le déploiement
  s'arrête **sans arrêter** la production.
- Piège de relance ajouté : toute erreur entre l'arrêt et le nouveau démarrage
  relance l'ancien conteneur.
- `scripts/ops/rollback.sh` : bascule d'image sans reconstruction, vérifie
  aussi `started`, `seq`, `seed`, empires et planètes.
- `scripts/ops/staging.sh` : volume `data-staging` séparé, port 8891, projet
  distinct, `chmod 0777` du volume isolé, smoke de parité (favicon,
  content-type, asset JS, monde, pas de `llm`). Testé de bout en bout :
  `/api/health=200`, `/api/world=200`, `/=200`, `/favicon.ico=200`, monde
  `started=false seq=0`, puis `down` sans toucher la prod.
- `deploy.sh` a été exécuté avec succès après les correctifs :
  `2026-11-30T17:45:10Z info deploy déploiement réussi stamp=20261130-184057`
  (passe finale sur `14d60f8`).

### LOT D — sécurité et exploitation

- **CSRF** : routes mutantes sous `/api` refusant `Origin`/`Referer` inconnue
  et `Sec-Fetch-Site` cross-site ; corps JSON obligatoire sur login, commande,
  nouvelle partie et remplacement. Test sur staging :
  `text/plain` + origine inconnue → **403 ORIGIN**, `text/plain` sans origine
  → **415 CONTENT_TYPE**.
- **IP réelle** : `X-Forwarded-For` lu depuis les proxys privés (loopback et
  ponts Docker), plus seulement la loopback, avec purge des compteurs de
  limitation. Sans cela, tous les joueurs partageaient un seul quota derrière
  Caddy.
- En-têtes, corps 32 Ko, cookies `HttpOnly; SameSite=Strict; Secure`,
  `.env` 0600, `.env.example` sans valeur, `GAME_OPEN_ACCESS=1` conservé.
- Documents : `docs/EXPLOITATION.md`, `docs/DEPLOIEMENT-SERVEUR.md`,
  `docs/DECISIONS.md` (D103, D106, D107, D109), `docs/BACKLOG.md` (B7, B10)
  mis à jour. Ce rapport et `docs/STATUS-PHASE-12.md` referment la phase.

## 3. Incident de déploiement et correctif

Un premier déploiement du lot sécurité a échoué : la sauvegarde à froid lancée
côté hôte créait `world.sqlite-wal`/`-shm` appartenant à `deploy`, alors que le
conteneur tourne en `node` (uid 1000) et ne pouvait plus écrire la base
(`attempt to write a readonly database`). Le retour arrière automatique a été
tenté mais le même verrou subsistait. Correctif immédiat : arrêt propre,
suppression des sidecars vides, redémarrage ; la partie est restée
`started=true seq=36`. Correctif durable : la sauvegarde froide tourne
désormais dans l'image avec l'utilisateur du conteneur. Le déploiement suivant
a réussi, et les sidecars appartiennent à nouveau à l'utilisateur du serveur.

## 3 bis — Passe finale : tutoriel gratuit et instantané

Les quatre fichiers restés non commités après la passe précédente terminaient
l'assistance du tutoriel : pendant que le tutoriel guide le joueur, les
constructions, recherches et vaisseaux sont **gratuits** et leur durée est
plafonnée à 6 s (`TUTORIAL_ASSIST_MS`). Le coût payé enregistré dans l'ordre
est nul, l'accrual de ressources reste inchangé, et les aperçus
(`buildOptions`, `techOptions`, `unitPreview`) ne bloquent plus sur
« ressources insuffisantes » tant que l'assistance est active. Le texte des
étapes dit désormais « gratuit et immédiat ».

Ce comportement est une décision d'interface, pas une règle de simulation
(D110) : l'IA et le jeu hors tutoriel ne le voient jamais. Les tests unitaires
couvrent les trois files (gratuit, plafond, `costPaid` nul). Deux E2E
supposaient l'ancien comportement (durée ≥ 60 s dans le tutoriel, file encore
présente après 3,5 s côté serveur) : ils ont été corrigés pour vérifier le
nouveau contrat, et les E2E serveur passent le tutoriel avant de mesurer des
durées réelles. Aucune assertion n'a été supprimée sans remplacement.

## 3 ter — Finding a11y corrigé

La passe UI `64bd651` (« cartes verrouillées plus discrètes ») appliquait
`opacity: 0.5` à toute la carte verrouillée. Le libellé « Verrouillé » tombait
à un contraste de **3,51:1** sur fond sombre, sous le seuil AA de 4,5:1 ;
l'audit `a11y.spec.ts` (10 écrans) échouait donc en `serious`. Correctif
`d2e64d1` : l'opacité de la carte est supprimée, seule l'illustration reçoit
`grayscale(0.7) brightness(0.75)`, et la bordure est atténuée. Le texte garde
ses couleurs pleines. L'audit repasse sur les 10 écrans et sur l'accueil +
tutoriel, sans violation critical/serious.

## 3 quater — Finding tutoriel corrigé

`d3c6aed` a introduit un mode « relecture » pour « Revoir le tutoriel » et a
marqué **tout** appel à `resetTutorial` comme relecture, y compris la création
d'un nouveau monde. Conséquence : dès la première partie, l'assistance
gratuite/6 s était désactivée et la mine repartait à 362 880 ms. L'E2E
`onboarding.spec.ts` l'a détecté (durée réelle au lieu de 6 000 ms). Correctif
`15d7635` : `resetTutorial(seed, empireId, replay)` avec `replay = false` pour
`NewGame` et `true` pour la relecture ; un test unitaire couvre les deux cas.
Les E2E onboarding, mobile et la suite complète repassent.

## 4. Portes exécutées

| Porte | Résultat |
|---|---|
| `pnpm verify` (typecheck + lint + tests) | **428 tests / 53 fichiers**, PASS |
| `pnpm test:server` | **57 tests / 9 fichiers**, PASS |
| `pnpm build` | PASS |
| `pnpm test:e2e` | **27 passés + 2 ignorés** (un premier passage a eu un flake de 30 s sur `keyboard.spec.ts`, rejoué seul puis en série complète : PASS) |
| `pnpm test:e2e:server` | **3/3** |
| `pnpm verify:long` | **18/18** identiques ; hash doré IA `7717831ebda8a062` inchangé |
| `pnpm verify:decade` | **PASS** (3 650 jours, 2 graines) |
| `pnpm verify:combat` | **10 000 batailles OK**, 0 journal tronqué |
| `pnpm verify:moons` | **PASS** (aucun slot perdu) |
| `pnpm verify:perf` | **PASS** (écran jouable 3,24 s, budget 5 s ; entrée 140 961 octets gzip, budget 165 000) |
| `pnpm verify:restore` | **matches=true** sur sauvegarde réelle |
| `pnpm verify:server:crash` / `backup` | PASS (audit + run) |

## 5. Production finale

- `/` 200, `/api/world` 200, `/favicon.ico` 200 `image/x-icon`.
- `/api/world` : `started=true`, `seq=43`, `seed=42`, `humanEmpireId=0`,
  **10 empires, 10 planètes**, `saveVersion=7`, **aucun champ `llm`**.
  Le `seq` est passé de 36 à 43 par des actions de Donwar pendant la soirée ;
  les déploiements ne l'ont jamais fait reculer et aucune action de jeu n'a été
  déclenchée par les scripts. Passes successives :
  `stamp=20261130-200109`, `stamp=20261130-200910`, puis passe finale du
  correctif de contraste et de ce document, chacune avec sauvegarde à froid et
  vérifications `deploy.sh` (conteneur healthy, `/` et `/api/world` 200).
- Aucune action de jeu déclenchée sur la production ; les tests E2E et les
  essais CSRF/staging ont tourné sur staging ou sur des copies locales.
- Timers `ogame-backup.timer` et `ogame-watchdog.timer` actifs ; une
  sauvegarde à chaud réelle est présente et contrôlée.
- Assets visuels servis publiquement (recherche, grand dôme, Étoile de la mort)
  en `image/svg+xml`.

## 6. Reste et limites honnêtes

- **Copie hors site** des sauvegardes : non automatisée, à brancher par
  l'exploitant (aucun compte externe créé).
- **CI hébergée** : pas de remote, donc pas de workflow ; les portes locales
  listées ci-dessus tiennent lieu de CI (B10, D106).
- **Webhook d'alerte** : non configuré ; le journal local suffit et aucun
  service externe n'a été créé.
- **Multi-utilisateur** et élimination (B9) restent hors périmètre.
- **Restauration réelle** : testée sur copie isolée, jamais appliquée à la
  production. C'est volontaire.
- Le test `verify:restore` n'est pas encore agrégé à `pnpm verify` (il exige
  une sauvegarde réelle) ; commande documentée.

## 7. Commandes utiles

```bash
# Portes locales
pnpm verify && pnpm test:server && pnpm build
pnpm test:e2e && pnpm test:e2e:server
pnpm verify:long && pnpm verify:decade && pnpm verify:combat
pnpm verify:moons && pnpm verify:perf

# Exploitation
sudo systemctl list-timers 'ogame*'
sudo systemctl start ogame-backup.service
pnpm verify:restore -- /opt/apps/ogame-solo/data/backups/world-<horodatage>.sqlite
scripts/ops/deploy.sh
scripts/ops/rollback.sh
scripts/ops/staging.sh up && scripts/ops/staging.sh smoke && scripts/ops/staging.sh down
```

---

## Mise à jour 01/12/2026 — branche `solo100-v3`

Cette section remplace les états antérieurs pour les points qu'elle couvre.

- **File de recherche** : `Empire.researchQueue` (max 5), enchaînement automatique
  en fin de recherche, annulation/réordonnancement, sauvegarde `saveVersion 8`
  (migration : file vide, recherche en cours conservée).
- **Cellule d'accélération** (`boostCell`) : −30 min sur la recherche, la tête de
  file de construction ou de chantier, borné à 0, une cellule par action,
  double clic refusé. Obtenable via les récompenses de rétention.
- **Catalogue** : `CATALOG_VERSION = ruleset-2` (équilibrage déjà en place) ;
  les sauvegardes antérieures sont réétiquetées à la migration.
- **Fond spatial three.js** : nébuleuse en couche CSS, étoiles en parallaxe,
  planète discrète, dpr plafonné, pause onglet caché, rendu statique en
  « Réduire les animations », repli CSS sans WebGL.
- **En-têtes de section** : Empire, Flotte, Chantier et Recherche (images
  1600×900, voile dégradé, titre à gauche) + balises `og:`/`twitter:`.
- **Bandeau « Prochaine étape »** : exécute directement la construction
  conseillée (même commande que la carte), bouton désactivé avec motif quand
  la file est occupée ou les ressources manquent.
- **Badge « Décret actif »** permanent dans le HUD.

État des contrôles : `pnpm typecheck`, `pnpm lint`, `pnpm test` (444 tests) et
`pnpm build` verts sur cette branche.

Reste hors de ce lot : intégration du package 3D Phases 7/8 (carte et combat),
finitions de contraste Chantier, bouton « Réclamer » des Ordres, et les rapports
`STATUS-PHASE-12.md` / `RAPPORT-UX.md` (absents du dépôt à cette date).
