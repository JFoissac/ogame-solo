# Revue indépendante — Sprint 7 (carte 3D, phase 7, GN-09)

Date : 2026-11-30. Base auditée : `3d9d25a` (diff `907c18d..3d9d25a`).
Correctifs : commit local `58c5093`. Dépôt de travail : `/opt/dev/ogame-solo`
sur VPS partagé (Node 22.23.5, 4 cœurs AMD EPYC, pas de GPU).
Production : `https://ogame.169-58-117-253.sslip.io`, conteneur
`ogame-solo-game-1`.

Chaque porte a été relancée. Les chiffres du `RAPPORT-SPRINT-7.md` ont été
confrontés aux sorties réelles, puis mesurés à nouveau après correctifs.

## 1. Portes relancées

### Sur la base `3d9d25a`

| Porte | Annoncé Sprint 7 | Mesuré ici | Verdict |
|---|---|---|---|
| `pnpm verify` | 326 tests / 38 fichiers | **326 / 38** | conforme |
| `pnpm build` local | 129,77 Ko gzip | **129,76 Ko** (Vite) | conforme, arrondi |
| `pnpm bench` | 5 609 ms, hash `9070083d1486b1a1` | **5 066 ms** (`5283, 4152, 5066`), même hash | conforme, variance VPS |
| `pnpm verify:long` | 18/18 | **18/18**, six hashes identiques | conforme |
| `pnpm verify:decade` | PASS, 2 570 / 2 414 | **PASS**, mêmes hashes et combats | conforme |
| `pnpm verify:combat` | 10 000 OK, 0 tronqué | **10 000 OK, 0 tronqué** | conforme |
| `pnpm verify:moons` | PASS, `7a66bb523a19e436` | **PASS**, même hash | conforme |
| `pnpm test:e2e` | 14 passés, 2 ignorés | **14 passés, 2 ignorés** | conforme |
| `pnpm test:e2e:server` | 3/3 | **3/3** | conforme |
| Soak 30 min | 54 échantillons, géom. 8 → 7, tex. 1 → 2 | **55 échantillons**, géom. 8 → 7, tex. 1 → 1, heap 9,54 → 10,11 Mo | conforme à la marge |

### Après correctifs (`58c5093`)

| Porte | Résultat final |
|---|---|
| `pnpm verify` | **329 tests / 39 fichiers**, vert |
| `pnpm build` local | base **129,76 Ko gzip** (< 130 Ko), CSS 5,77 Ko |
| build serveur | base **107,59 Ko gzip** |
| chunk `GalaxyMap3D` | **148,76 Ko gzip**, séparé, importé en `lazy` |
| `pnpm bench` | médiane **3 564 ms** (`4066, 3564, 3278`), hash `9070083d1486b1a1` |
| `pnpm verify:long` | **18/18**, six hashes identiques |
| `pnpm verify:decade` | **PASS**, seed 7 `c82c7d91d160fda5` 2 570, seed 42 `ed738fca3febb10e` 2 414 |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué, 2 136 ms |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **17 passés, 2 ignorés** (19 tests) |
| `pnpm test:e2e:server` | **3/3** |
| Soak 30 min final | voir section 5 |

Le bench après correctifs est plus rapide que sur la base (`3 564` contre
`5 066` ms) : même hash, même machine, charge de l'hôte différente. Aucune
régression algorithmique.

## 2. Vérification des contrats

### 2.1 Lecture seule

- `apps/web/src/map3d/model.ts` ne contient aucune mutation ; le test
  `la projection 3D ne modifie pas l’état ni le hash de simulation` compare
  `hashWorld` avant/après projections de systèmes, planètes, flottes, heatmap
  et relations.
- Le seul bouton d'action du panneau est « Cibler dans Flotte »
  (`GalaxyMap3D.tsx`) : il change le hash de route et ouvre le composeur, sans
  lancer de commande.
- La carte appelle `session.refresh()` au retour d'onglet : c'est une lecture
  d'horloge, pas une commande de jeu. Aucun `applyCommand` n'est importé par le
  module 3D.

### 2.2 Brouillard

- `planetKnowledge` passe par `playerObservationForPlanet` (D73) ; le test
  couvre « jamais observée » avant sonde, vision directe, observation datée,
  et l'absence de lecture de l'intel IA. `grep -rn "\.intel" apps/web/src`
  ne montre aucun accès dans la carte.
- Défaut réel trouvé et corrigé : les marqueurs de défense 3D lisaient
  `planet.defenses` vivantes pour une planète étrangère déjà observée au lieu
  de la capture de sonde (F2).
- Les listes et le picking n'exposent ni flotte, ni défense, ni ressource d'une
  planète jamais observée. La heatmap n'utilise que les `lastPower` publiques ;
  les liens de relation ne lisent que `player.relations`.

### 2.3 Flottes

- `fleetView` interpole `departAt`/`arriveAt`/`returnAt` et borne la
  progression à `[0,1]`. Les tests couvrent aller, retour, stationnement,
  absence de dérive à temps égal et retour d'onglet très en retard.
- Seules les flottes du joueur et celles qui ciblent ou quittent une de ses
  planètes sont dessinées (`fleetIsVisibleToPlayer`), conformément à Q46/D81.
- Défaut réel trouvé et corrigé : en mode local, l'horloge 3D ne se rebasait
  que sur la référence de `world` ; le monde étant avancé en place, elle
  gelait après 2 s (F1). En mode serveur, chaque snapshot remplace la
  référence, ce qui masquait le défaut.

### 2.4 Chunk séparé et dépendances

- `three` 0.187.0 (MIT) est la seule dépendance runtime ajoutée ; `@types/three`
  reste en développement. Le chunk `GalaxyMap3D` ne contient pas la base :
  les hashes de production le confirment (`index-Eed0Zfvz.js`,
  `Galaxy-9Fe6dzUa.js`, `GalaxyMap3D-Cpk9xDlz.js`).
- La base serveur reste à **107,59 Ko gzip** ; le build local à **129,76 Ko**,
  sous la cible de 130 Ko. La marge est faible, pas inexistante.

### 2.5 Mobile, mouvement réduit, clavier

- À 390 px, la liste 2D est le défaut ; la 3D basse qualité s'active sans
  débordement. E2E mobile : `scrollWidth === innerWidth`.
- Le repli 2D est proposé à la construction du renderer et sur perte de
  contexte WebGL.
- `prefers-reduced-motion` (ou le réglage local) force la basse qualité et
  coupe l'auto-rotation. Limite mineure : la préférence est lue au montage,
  pas réévaluée en direct (F9).
- Les listes systèmes/planètes/flottes sont des boutons natifs ; `Échap` et
  `Espace` sont traités sur la zone `role="application"`.

### 2.6 Cycle de vie WebGL

- Défaut réel trouvé et corrigé : `disposeObject` libérait géométries et
  matériaux mais pas les buffers `instanceMatrix`/`instanceColor` des
  `InstancedMesh` (F4).
- Défaut réel trouvé et corrigé : aucune écoute de `webglcontextlost` (F3).
- Défaut réel trouvé et corrigé : le passage haute → basse qualité ne
  changeait pas le pixel ratio (F5).
- `ResizeObserver`, le redimensionnement fenêtre et la taille du render target
  sont gérés ; le renderer, les textures, la cible de rendu et le quad de
  post-processing sont libérés au démontage, avec `forceContextLoss()`.

### 2.7 Chiffres et honnêteté

- Draw calls mesurés : 5 à 10 (max observé), donc sous 150. Triangles : 708 à
  4 922 en galaxie/système, 2 562 en vue système publique locale.
- **Le 60 fps n'est pas prouvé** sur ce VPS sans GPU. Mesure finale
  SwiftShader 1440×900 : médianes 15 à 28 fps. La méthode pour un desktop avec
  GPU reste `pnpm exec tsx scripts/verify-map3d.ts` (et
  `--soak-minutes 30` pour la mémoire).
- Q46 (visibilité des flottes IA) et Q47 (formule de contrôle) restent des
  hypothèses nommées de D81, jamais des règles officielles.

## 3. Findings

### F1 — Majeur : horloge 3D figée en mode local après 2 s

**Preuve rouge.** En mode local, `LocalGameSession.refresh()` avance le monde
en place : `world` garde la même référence, seul `world.nowMs` change.
L'effet de rebasage avait pour dépendance `[world, timeScale]` et
`currentGameMs` plafonne l'extrapolation à 2 000 ms. Le nouveau test E2E,
exécuté avec l'ancienne dépendance, échoue :

```text
$ pnpm exec playwright test apps/web/e2e/map3d.spec.ts -g "horloge de jeu continue"
Error: expect(received).toBeGreaterThan(expected)
Expected: > 1500
Received:   0
```

**Correctif.** Rebasage sur `world.nowMs` (`[worldNowMs, timeScale]`) et
suppression du réglage de `pausedAtRef` sur les ticks : une pause gèle
réellement la carte, une reprise saute à l'heure courante. Le test E2E
`l’horloge de jeu continue d’avancer sans nouvelle référence de monde` passe.
Le mode serveur n'était pas touché (snapshots = nouvelles références).

### F2 — Majeur : les marqueurs de défense lisaient les défenses vivantes d'une planète étrangère

**Preuve rouge.** Dans `buildSystem`, le compte des marqueurs utilisait
`planet.defenses` après avoir seulement vérifié que la planète n'était pas
« jamais observée ». Une planète scannée avec 2 défenses, puis renforcée à 60
sans nouvelle sonde, affichait 60. Test unitaire exécuté avec l'ancienne
logique :

```text
$ pnpm exec vitest run apps/web/test/map3d-model.test.ts
AssertionError: expected 60 to be 2 // Object.is equality
```

**Correctif.** `knownDefenseCount(world, playerId, planet)` lit la vision
directe pour ses planètes et la capture `EspionageDetail` pour les autres,
zéro si jamais observée. Les marqueurs et le signal de reconstruction
(`defenseSig`) l'utilisent. Un test vérifie qu'une défense construite après la
sonde n'apparaît pas et qu'une planète jamais observée reste à zéro.

### F3 — Majeur : aucune gestion de la perte de contexte WebGL

**Preuve rouge.** Aucun écouteur `webglcontextlost` n'existait. Le test E2E
qui dispatche l'événement sur le canvas ne trouvait aucune alerte :

```text
$ pnpm exec playwright test apps/web/e2e/map3d.spec.ts -g "perte de contexte WebGL"
Error: expect(locator).toContainText(expected) failed
Locator: getByRole('alert')
Error: element(s) not found
```

**Correctif.** Écoute de `webglcontextlost` : `preventDefault`, arrêt de la
boucle `requestAnimationFrame`, message d'erreur et bouton « Revenir à la vue
2D » (repli complet). L'écouteur est retiré au démontage. Le test passe et
vérifie que la 2D est bien affichée après le repli.

### F4 — Majeur : fuite des buffers d'instances au redémarrage de scène

**Preuve rouge.** `disposeObject` libérait `geometry` et `material`, mais
`InstancedMesh.instanceMatrix`/`instanceColor` ne sont pas des attributs de
géométrie : three.js exige `InstancedMesh.dispose()`. Test avec un espion :

```text
$ pnpm exec vitest run apps/web/test/map3d-dispose.test.ts
AssertionError: expected "dispose" to be called 1 times, but got 0 times
```

**Correctif.** `disposeObject` appelle `dispose()` sur chaque `InstancedMesh`
avant géométrie/matériau. Le soak 30 min ne mesurait que `geometries` et
`textures`, pas ces buffers : c'est pour cela que la fuite n'était pas visible
dans le rapport initial. Le test `map3d-dispose.test.ts` la couvre.

### F5 — Majeur : la basse qualité ne changeait pas le pixel ratio à la volée

**Preuve rouge.** Le pixel ratio n'était appliqué que dans `onResize`, au
montage et au redimensionnement. Le passage haute → basse qualité ne le
mettait pas à 0,5 ; il ne coupait que le post-processing et allégeait les
géométries. E2E avant correctif :

```text
$ pnpm exec playwright test apps/web/e2e/map3d.spec.ts -g "sous-échantillonnage"
TimeoutError: page.waitForFunction: Timeout 5000ms exceeded.
```

**Correctif.** Un effet rebascule `resizeRef.current()` à chaque changement de
`effectiveQuality` ; le ratio 0,5 est appliqué, la cible de rendu est
redimensionnée. Test E2E vert ; le soak final enregistre
`pixelRatio: 0.5` en basse qualité.

### F6 — Mineur : la puissance de heatmap était multipliée par le nombre de planètes

**Preuve rouge.** `galaxySystems` faisait `lastPower × nombre de planètes` du
propriétaire, alors que D81/Q47 définissent la puissance comme la somme des
`lastPower` des propriétaires du système, une fois par propriétaire. Test :

```text
$ pnpm exec vitest run apps/web/test/map3d-model.test.ts
AssertionError: expected 2468 to be 1234 // Object.is equality
```

**Correctif.** Somme des `lastPower` par propriétaire, sans pondération par le
nombre de planètes. Le contrôle continue d'afficher le nombre de planètes.

### F7 — Mineur : ETA et flottes du panneau utilisaient l'horloge du snapshot

`systemFleets` calculait `fleetView(..., world.nowMs)` au lieu de l'horloge
interpolée. Corrigé avec `currentGameMs()` : l'ETA suit la même horloge que
les positions 3D. Pas de test dédié, effet visuel borné.

### F8 — Mineur : dérive documentaire et preuves

- Le rapport annonçait 129,77 Ko gzip (mesure Vite : 129,76 Ko).
- Les chiffres des captures publiques (draw calls/triangles) provenaient de
  vues différentes (galaxie vs système) et n'étaient pas directement
  reproductibles depuis `out/public-3d.json`.
- La production ne contenait pas `RAPPORT-SPRINT-7.md` et avait une version
  intermédiaire de `STATUS-SPRINT-7.md`.

Corrigé : chiffres harmonisés, captures régénérées sur copie locale et sur le
build public avec un snapshot en mémoire, docs synchronisées lors du
redéploiement.

### F9 — Mineur : `prefers-reduced-motion` lu une seule fois

`reducedMotion` est calculé une seule fois au montage. Un changement de préférence
nécessite de quitter/rouvrir l'écran. Documenté, non corrigé : le contrat
« coupe l'auto-rotation » est tenu au chargement.

### F10 — Mineur : le soak compare des vues différentes

`scripts/verify-map3d.ts` lit `startInfo` en vue système puis `endInfo` dans
la vue courante après la boucle. Les deltas restent un bon détecteur de fuite
(test négatif sous 20 géométries / 5 textures), mais ne sont pas une
comparaison à vue identique. Documenté, non corrigé.

## 4. Déploiement et vérification publique

**Protection de la partie de Donwar.** Au moment de la revue, `/api/world`
renvoyait `started=true, seq=36, saveVersion=6, seed=42, humanEmpireId=0,
10 planètes, 10 empires`, contrairement au `started=false` du rapport initial.
Aucune remise à zéro et aucune création de partie n'ont été faites.

Sauvegarde à froid après `docker compose stop game` :

```text
data/world.sqlite.bak-20261130-051620  471 040 octets
```

La partie a été préservée : après redémarrage, `started=true`, même `seq=36`,
même `seed`, même `humanEmpireId`, même `nextEntityId`, mêmes 10 planètes et
10 empires, même capitale `1:1:9`. L'horloge de jeu a continué d'avancer.

Build déployé (`docker compose build && up -d`) :

```text
/api/health -> {"ok":true,"seq":36,...} (conteneur healthy)
bundle      -> /assets/index-Eed0Zfvz.js (107,59 Ko gzip)
chunks      -> Galaxy-9Fe6dzUa.js (2,34 Ko), GalaxyMap3D-Cpk9xDlz.js (148,76 Ko)
```

Le bundle de base ne contient ni « Carte 3D interactive » ni « Jamais
observée » ; les deux chaînes sont dans `GalaxyMap3D`, et « contexte WebGL
perdu » y figure. Le build servi correspond au commit `58c5093` (hashes
identiques au build local serveur).

**Lecture seule sur l'URL publique.** L'accueil public a été chargé à 1440 et
390 px :

```text
startedBefore=true, seqBefore=36
1440 : scrollWidth 1440 = innerWidth 1440, axe serious/critical = 0
390  : scrollWidth 390 = innerWidth 390, axe serious/critical = 0
aucune requête non-GET vers /api (0 écriture)
startedAfter=true, seqAfter=36
```

La partie publique est en cours de tutoriel et atteindre la galaxie
exigerait de jouer une commande, donc d'écrire dans la partie. Pour respecter
la protection, la carte 3D, la vue système et la liste 2D ont été vérifiées sur
une **copie locale** (serveur temporaire,
`GAME_OPEN_ACCESS=1`, `DATA_DIR` neuf, `started=false` avant/après) avec le
même build :

```text
out/review-public-local.json
startedBefore=false, startedAfter=false
1440 : overflow 0, axe serious/critical 0, système 0, qualité high,
       pixelRatio 1, 9 sceneCalls / 10 calls, 2 562 triangles
390  : overflow 0, axe serious/critical 0, système 0, qualité low,
       pixelRatio 0,5, 9 sceneCalls / 9 calls, 796 triangles
```

Captures : `out/review-public-home-1440.png`, `out/review-public-home-390.png`,
`out/review-public-galaxy3d-1440.png`, `out/review-public-galaxy3d-390.png`,
`out/review-public-system-1440.png`, `out/review-public-system-390.png`,
`out/review-public-galaxy2d-390.png`. Script de capture locale :
`out/review-public-local.mjs` (dérivé de `out/public-3d.mjs`, aucun
commandement envoyé).

**Build public avec snapshot en mémoire.** Pour vérifier le bundle réellement
déployé sans écrire, un second script Playwright a chargé l'URL publique en
servant au client un snapshot en mémoire (copie du monde + prérequis de
démonstration), sans WebSocket serveur et sans commande. Le serveur n'a reçu
aucune écriture :

```text
out/review-public-build.json
startedBefore=true, startedAfter=true
1440 : overflow 0, axe serious/critical 0, système 0, qualité high,
       pixelRatio 1, 9 sceneCalls / 10 calls, 2 562 triangles
390  : overflow 0, axe serious/critical 0, système 0, qualité low,
       pixelRatio 0,5, 9 sceneCalls / 9 calls, 796 triangles
```

Captures : `out/review-public-build-home-*.png`,
`out/review-public-build-galaxy3d-*.png`,
`out/review-public-build-system-*.png`,
`out/review-public-build-galaxy2d-390.png`. Script :
`out/review-public-build.mjs` (dérivé de `out/public-3d.mjs`, snapshot en
mémoire, aucune écriture serveur).

## 5. Performance finale (après correctifs)

Commande : `MAP3D_FPS_SECONDS=12 pnpm exec tsx scripts/verify-map3d.ts --soak-minutes 30`
(Chromium headless SwiftShader, 1440×900, VPS partagé sans GPU).

| Vue / qualité | Draw calls (max) | Triangles | FPS médian | FPS p95 |
|---|---:|---:|---:|---:|
| Galaxie haute | 6 | 4 922 | **18** | 34 |
| Galaxie basse | 5 | 1 280 | **28** | 46 |
| Système haute | 7 | 2 386 | **15** | 23 |
| Système basse | 6 | 708 | **27** | 44 |

La basse qualité est bien rendue à `pixelRatio = 0,5` (le `sample` du JSON le
prouve), ce qui n'était pas le cas du rapport initial lors d'un basculement à
la volée. Les draws calls et triangles sont identiques à ceux annoncés.

`out/map3d-soak.json` : **55 échantillons sur 30,0 min**, géométries 8 → 7
(max 7), textures 1 → 2 (max 2), heap JS après GC 9,54 → 10,11 Mo (max
10,11), draw calls 6. Aucune croissance nette ; les +1 texture et +0,57 Mo
sont le render target recréé en haute qualité et le bruit du heap.

**Conclusion honnête** : le budget de draw calls (< 150), les triangles et la
mémoire sont tenus ; **le 60 fps n'est pas prouvé** sur ce VPS sans GPU. La
variance de l'hôte est forte. La méthode pour trancher reste la même commande
sur un desktop avec GPU.

## 6. Conclusion

Aucun défaut bloquant. Cinq défauts majeurs réels ont été corrigés avec un test
rouge → vert et un déploiement : horloge locale (F1), fuite de brouillard par
les marqueurs de défense (F2), perte de contexte WebGL (F3), buffers
d'instances non libérés (F4), pixel ratio de basse qualité (F5). Trois
défauts mineurs ont été corrigés (F6, F7, F8) et deux documentés (F9, F10).

Les contrats de lecture seule, de brouillard, de visibilité des flottes, de
chunk séparé, de repli 2D, de mobile 390, de clavier et de budget de draw calls
sont conformes. Le critère 60 fps reste **non atteint ici et présenté comme
tel** ; Q46/Q47 restent des hypothèses nommées (D81). Aucun travail de la
phase 8 n'a été commencé.
