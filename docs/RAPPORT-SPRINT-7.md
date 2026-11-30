# Rapport Sprint 7 — carte 3D (phase 7, GN-09)

30/11/2026. Base de départ : `907c18d` (revue Sprint 6). Commit livré :
`3d9d25a`, puis **revue indépendante et correctifs** `58c5093` (détail dans
`REVIEW-SPRINT-7.md`). Production : `https://ogame.169-58-117-253.sslip.io`,
conteneur `ogame-solo-game-1`.

> **Note de revue.** Au moment de la revue, le monde de Donwar était
> `started=true` (seq 36), contrairement au `started=false` du rapport initial.
> Aucune remise à zéro n'a été faite : sauvegarde à froid, redéploiement du
> code seul, partie préservée. Les chiffres de ce rapport sont ceux mesurés
> après correctifs, sauf mention contraire.

## 1. Résultat

La carte 3D est livrée et déployée : galaxie des 250 systèmes du modèle, vue
système, planètes/lunes, ceinture, défenses connues, flottes interpolées,
picking, panneaux, filtres, heatmap, basse qualité, repli 2D, clavier et
`prefers-reduced-motion`. La 3D est une projection en lecture seule : aucun test
ne détecte d'écriture et `hashWorld` reste identique.

La revue a corrigé cinq défauts majeurs réels (horloge locale, fuite de
défenses, perte de contexte WebGL, buffers d'instances non libérés, pixel ratio
de basse qualité) et trois mineurs, tous avec test rouge → vert quand le défaut
est couvert. Le budget de draw calls (5 à 10), les triangles (708 à 4 922), la
mémoire et le poids de la base (< 130 Ko gzip) sont mesurés et tenus.
**Le 60 fps n'a pas pu être prouvé sur ce VPS sans GPU** ; la mesure réelle
plafonne à 15–28 fps médian en rendu logiciel sous charge partagée. Ce point est
détaillé en section 5 et reste ouvert.

## 2. Architecture et dépendance

```text
apps/web/src/map3d/model.ts        projection pure : positions, brouillard,
                                   flottes, heatmap, liens (aucune mutation)
apps/web/src/map3d/GalaxyMap3D.tsx renderer three.js, scènes, picking, panneaux
apps/web/src/screens/Galaxy.tsx    bascule « Carte 3D » / « Liste 2D »
```

- `three` 0.187.0 (MIT) + `OrbitControls`, **chunk séparé** `GalaxyMap3D`
  (594,22 Ko min / **148,76 Ko gzip**), importé en `lazy` par l'écran Galaxie.
- Post-processing maison (vignette + aberration chromatique) dans un render
  target, sans `EffectComposer` ni `UnrealBloomPass`.
- La base JS déployée (build `VITE_GAME_MODE=server`) est à **107,59 Ko gzip** ;
  le build local complet est à **129,76 Ko gzip**, toujours < 130 Ko.
- Décisions et justification : D80. Règles de présentation : D81.

## 3. Contrats livrés

### 3.1 Galaxie

- `galaxySystems(world)` parcourt les 250 emplacements de
  `DEFAULT_CONFIG.galaxySystems` et les planètes réelles ; aucun système hors
  modèle n'est ajouté. Positions déterministes (spirale + hash de système).
- Couleurs par empire, planètes, liens de relation du joueur, taille des
  systèmes modulée par la puissance quand la heatmap ou le filtre économique
  est actif.
- La heatmap est disponible dès qu'il existe une planète habitée :
  puissance = somme des `lastPower` publiques **par propriétaire** (une fois),
  contrôle = nombre de planètes par propriétaire (affiché comme présence, Q47).

### 3.2 Système solaire

Soleil, orbites, ceinture de points, planètes/lunes instanciées, marqueurs de
défense **seulement si le joueur connaît la planète**, flottes entrantes et
sortantes, trajectoires courbes, traînée et ETA. Le clic sur une planète ouvre
un panneau latéral avec coordonnée, propriétaire, température, vision, flottes
et ressources observées. Une planète étrangère jamais sondée affiche
« Jamais observée » sans flotte, défense ni ressource ; une planète observée
montre la capture de la dernière sonde, jamais ses défenses vivantes.

### 3.3 Flottes

`fleetView` interpole depuis `departAt`/`arriveAt`/`returnAt` et l'horloge de
jeu. Les progressions sont bornées à [0,1] : un retour d'onglet force
`session.refresh()` et ne dépasse jamais la destination. En mode local, le
monde est avancé en place ; l'horloge est donc rebasée sur `world.nowMs` et non
sur la référence de l'objet (correctif F1). Les tests unitaires couvrent
l'aller, le retour, le stationnement, l'absence de dérive (même temps ⇒ même
position) et le bornage.

### 3.4 Picking, panneaux, filtres

- Raycaster sur les instances de systèmes (galaxie) et de planètes (système).
- Panneau latéral avec listes de systèmes, planètes et flottes ; toutes les
  entrées sont des boutons clavier.
- Filtres militaire, économique, relations, activité ; heatmap activable.
- Aucune action de jeu n'est déclenchée depuis la carte : seule l'action
  « Cibler dans Flotte » ouvre le composeur.

### 3.5 Qualité et repli

- Desktop : haute qualité par défaut (post-processing, étoiles denses,
  pixel ratio ≤ 2).
- Mobile 390 px : liste 2D par défaut, 3D basse qualité à la demande
  (pixel ratio 0,5, pas de post, géométries allégées). Le pixel ratio 0,5 est
  aussi appliqué lors d'un basculement à la volée (correctif F5).
- Repli automatique sur la 2D si WebGL échoue à la construction ou si le
  contexte est perdu (correctif F3).
- `prefers-reduced-motion` (ou le réglage local) coupe l'auto-rotation.
- `Échap` retourne à la galaxie, `Espace` met en pause.

## 4. Tests et preuves rouges → vertes

- **Modèle (13 tests)** : systèmes réels, déterminisme des positions, brouillard
  avant/après sonde, défenses figées à la dernière observation, vision directe,
  interpolation aller/retour/stationnement, bornage, heatmap disponible/absente,
  puissance par propriétaire, liens de relation, filtres, **hash inchangé**.
- **Cycle de vie WebGL (1 test)** : `disposeObject` libère les buffers
  `instanceMatrix`/`instanceColor` des `InstancedMesh`.
- **E2E `map3d.spec.ts` (5 tests)** : ouverture de la carte, canvas, draw calls
  < 150, axe 0 critical/serious, ouverture d'un système, sélection d'une
  planète, « Jamais observée » avant sonde, flotte entrante avec ETA, sonde
  réelle, panneau observé, filtres, `Échap`, `Espace`, retour 2D ; horloge qui
  continue d'avancer sans nouvelle référence de monde ; perte de contexte
  WebGL avec repli 2D ; sous-échantillonnage 0,5 en basse qualité ; mobile
  390 px en 2D par défaut puis 3D basse qualité sans débordement.
- **A11y** : `map3d.spec.ts` analyse la carte 3D avec axe, en plus des 10
  écrans de `a11y.spec.ts`. Les captures locales 1440/390 confirment 0
  violation critical/serious.

Rouges observés pendant la revue (détail dans `REVIEW-SPRINT-7.md`) :

- horloge locale : `Expected: > 1500, Received: 0` ;
- marqueurs de défense : `expected 60 to be 2` ;
- contexte WebGL : aucune alerte `getByRole('alert')` ;
- buffers d'instances : `dispose` appelé 0 fois ;
- pixel ratio : timeout à 5 s en attendant `pixelRatio === 0,5` ;
- heatmap : `expected 2468 to be 1234`.

## 5. Performance mesurée

Commande reproductible :

```bash
MAP3D_FPS_SECONDS=12 pnpm exec tsx scripts/verify-map3d.ts          # fps + draw calls
pnpm exec tsx scripts/verify-map3d.ts --soak-minutes 30             # fuite mémoire
```

Le script construit un bundle de mesure avec `VITE_EXPOSE_GAME=1` (le hook
`window.__game` sert seulement à débloquer le scénario ; il n'est pas exposé par
le build déployé), sert `vite preview` et pilote Chromium headless.

| Vue / qualité | Draw calls (max) | Triangles | FPS médian | FPS p95 |
|---|---:|---:|---:|---:|
| Galaxie haute | 6 | 4 922 | **18** | 34 |
| Galaxie basse | 5 | 1 280 | **28** | 46 |
| Système haute | 7 | 2 386 | **15** | 23 |
| Système basse | 6 | 708 | **27** | 44 |

Mesure finale dans `out/map3d-perf.json` (VPS partagé, Chromium headless
**SwiftShader**, 1440×900). La basse qualité est bien rendue à
`pixelRatio = 0,5` (champ `sample.pixelRatio` du JSON) ; le rapport initial
mesurait 8/20/14/25 fps sans appliquer ce sous-échantillonnage lors du
basculement. La variance de l'hôte reste forte.

**Conclusion honnête** : le budget draw calls (< 150) est largement tenu et la
complexité géométrique est faible, mais **le 60 fps n'est pas prouvé ici**. Ce
VPS n'a pas de GPU : SwiftShader rasterise en logiciel et la charge des autres
services plombe la mesure. Le critère doit être re-mesuré sur un desktop avec
GPU avant d'être déclaré atteint.

### Soak mémoire 30 minutes

`out/map3d-soak.json` : **55 échantillons sur 30,0 min**, en alternant
galaxie, système, haute/basse qualité et bascule 2D/3D toutes les 4 itérations.

| Indicateur | Début | Fin | Max observé |
|---|---:|---:|---:|
| Géométries (`renderer.info.memory`) | 8 | 7 | 7 |
| Textures | 1 | 2 | 2 |
| Heap JS après GC (`performance.memory`) | 9,54 Mo | 10,11 Mo | 10,11 Mo |
| Draw calls | 6 | 6 | 6 |

Aucune croissance nette : −1 géométrie, +1 texture (render target recréé en
haute qualité), heap stable à ±0,6 Mo.

Le soak final alterne galaxie, système, haute/basse qualité et bascule 2D/3D
toutes les 4 itérations. Il mesure `renderer.info.memory` et le heap JS après
GC. Il ne mesurait pas les buffers d'instances avant le correctif F4 ; un test
unitaire dédié couvre désormais leur libération.

## 6. Portes de non-régression

| Commande | Résultat final |
|---|---|
| `pnpm verify` | **329 tests / 39 fichiers**, vert |
| `pnpm build` local | base **129,76 Ko gzip**, CSS 5,77 Ko |
| build serveur | base **107,59 Ko gzip** |
| `pnpm bench` | médiane **3 564 ms** (`4066, 3564, 3278`), hash `9070083d1486b1a1` |
| `pnpm verify:long` | **18/18**, six hashes identiques |
| `pnpm verify:decade` | **PASS**, seed 7 `c82c7d91d160fda5` 2 570, seed 42 `ed738fca3febb10e` 2 414 |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **17 passés, 2 ignorés** (19 tests) |
| `pnpm test:e2e:server` | **3/3** |

Le hash du bench, du long game, de la décennie, du combat et des lunes est
inchangé : la carte 3D et ses correctifs ne touchent pas à la simulation. Un
écart d'environnement est documenté, pas masqué : `pnpm bench` mesurait
5 066 ms sur la base et 3 564 ms après correctifs sur le même VPS, sous charge
variable ; hash identique, aucune régression algorithmique. Le rapport initial
mentionnait un échec ponctuel de `pnpm verify` sous charge ; il n'a pas été
reproduit ici (runs verts sur la base et après correctifs).

## 7. Déploiement et preuves publiques

**Protection de la partie de Donwar.** Contrôle avant action :
`GET /api/world` → `started=true, seq=36, saveVersion=6, seed=42,
humanEmpireId=0, 10 planètes, 10 empires`. Aucune remise à zéro et aucune
création de partie n'ont été faites. Sauvegarde à froid après
`docker compose stop game` :

```text
data/world.sqlite.bak-20261130-051620  471 040 octets
```

Puis `rsync` du dépôt hors `data/`, `.env*`, `node_modules/`, `.git/`, `out/`,
builds locaux ; `docker compose build && docker compose up -d`.

Après démarrage :

```text
/api/health -> {"ok":true,"seq":36,...} (conteneur healthy)
/api/world  -> started=true, seq=36, seed=42, humanEmpireId=0,
               nextEntityId=11, 10 planètes, 10 empires, capitale 1:1:9
bundle      -> /assets/index-Eed0Zfvz.js (107,59 Ko gzip)
chunks      -> Galaxy-9Fe6dzUa.js (2,34 Ko), GalaxyMap3D-Cpk9xDlz.js (148,76 Ko)
```

La partie est préservée : mêmes seed, humanEmpireId, nextEntityId, planètes,
empires et capitale ; seule l'horloge a avancé. Les chunks servis contiennent
« Carte 3D », « Liste 2D », « Carte 3D interactive », « Jamais observée » et
« contexte WebGL perdu » ; le bundle de base ne contient aucune de ces chaînes.

### Vérification publique en lecture seule

L'accueil public a été chargé à 1440 et 390 px :

```text
startedBefore=true, seqBefore=36
1440 : scrollWidth 1440 = innerWidth 1440, axe serious/critical = 0
390  : scrollWidth 390 = innerWidth 390, axe serious/critical = 0
requêtes non-GET vers /api : 0
startedAfter=true, seqAfter=36
```

La partie publique est en cours de tutoriel : atteindre la galaxie exigerait
de jouer une commande, donc d'écrire dans la partie. Pour respecter la protection, la carte 3D, la vue système et la liste
2D ont été vérifiées sur une **copie locale** (serveur temporaire,
`GAME_OPEN_ACCESS=1`, `DATA_DIR` neuf, `started=false` avant/après) avec le
même build :

```text
out/review-public-local.json
startedBefore=false, startedAfter=false
1440 : overflow 0, axe serious/critical 0 (galaxie et système),
       qualité high, pixelRatio 1, 9 sceneCalls / 10 calls, 2 562 triangles
390  : overflow 0, axe serious/critical 0 (galaxie et système),
       qualité low, pixelRatio 0,5, 9 sceneCalls / 9 calls, 796 triangles
```

Captures : `out/review-public-home-1440.png`, `out/review-public-home-390.png`,
`out/review-public-galaxy2d-390.png`, `out/review-public-galaxy3d-1440.png`,
`out/review-public-galaxy3d-390.png`, `out/review-public-system-1440.png`,
`out/review-public-system-390.png`.

Pour vérifier le bundle réellement déployé sans écrire, un second script
Playwright a chargé l'URL publique en servant au client un snapshot en mémoire
(copie du monde + prérequis de démonstration), sans WebSocket serveur et sans
commande. Le serveur n'a reçu aucune écriture :

```text
out/review-public-build.json
startedBefore=true, startedAfter=true
1440 : overflow 0, axe serious/critical 0 (galaxie et système),
       qualité high, pixelRatio 1, 9 sceneCalls / 10 calls, 2 562 triangles
390  : overflow 0, axe serious/critical 0 (galaxie et système),
       qualité low, pixelRatio 0,5, 9 sceneCalls / 9 calls, 796 triangles
```

Captures : `out/review-public-build-home-*.png`,
`out/review-public-build-galaxy3d-*.png`,
`out/review-public-build-system-*.png`,
`out/review-public-build-galaxy2d-390.png`.

## 8. Limites assumées

- **60 fps non prouvé** sur ce VPS (pas de GPU, rendu logiciel, charge
  partagée). C'est le seul critère d'acceptation non atteint ; la méthode est
  fournie pour le mesurer sur un desktop avec GPU.
- **Pas de combat 3D** ni de visionneuse de combat : hors périmètre (phase 8).
- **Assets procéduraux** : aucun GLB/texture ; la phase 8 et une passe graphique
  pourront ajouter des modèles low-poly CC0.
- **Flottes visibles** : seulement celles du joueur et les menaces qui le
  ciblent (hypothèse Q46/D81), pas une vision totale des flottes IA.
- **Contrôle de heatmap** : nombre de planètes par système (hypothèse Q47/D81),
  pas une formule officielle.
- **Picking canvas** : implémenté et utilisé manuellement ; l'E2E privilégie les
  listes accessibles, plus stables que des coordonnées pixel.
- **Brouillard réseau** : le snapshot serveur reste complet ; le filtrage est
  une couche de présentation, comme aux Sprints 5 et 6.
- **Vérification publique interactive** : impossible sur la partie de Donwar
  sans écrire (tutoriel, galaxie verrouillée). La carte a été vérifiée sur une
  copie locale ; l'accueil public et les assets ont été vérifiés en lecture
  seule.

## 9. Fichiers

```text
apps/web/src/map3d/model.ts             projection pure, défenses connues
apps/web/src/map3d/GalaxyMap3D.tsx      renderer, scènes, picking, panneaux, cycle de vie
apps/web/src/screens/Galaxy.tsx         bascule 3D / 2D
apps/web/src/styles.css                 styles de la carte
apps/web/test/map3d-model.test.ts       13 tests (brouillard, heatmap, hash)
apps/web/test/map3d-dispose.test.ts     1 test de libération des buffers d'instances
apps/web/e2e/map3d.spec.ts              5 E2E (axe, brouillard, horloge, contexte, qualité, mobile)
apps/web/e2e/espionage.spec.ts          bascule 2D explicite depuis le Sprint 7
apps/web/e2e/a11y.spec.ts               Galaxie 3D incluse
scripts/verify-map3d.ts                 fps, draw calls, soak mémoire
docs/DECISIONS.md                       D80, D81
docs/QUESTIONS.md                       Q46, Q47
docs/REVIEW-SPRINT-7.md                 revue indépendante, findings et correctifs
docs/STATUS-SPRINT-7.md                 point d'étape honnête
```
