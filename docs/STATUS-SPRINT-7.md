# Statut Sprint 7 — carte 3D (phase 7, GN-09)

État au 30/11/2026. Base livrée : `3d9d25a`. Revue indépendante et correctifs :
`58c5093` (détail dans `REVIEW-SPRINT-7.md`).
La carte 3D est livrée, testée et déployée. **Un critère de performance reste
non prouvé sur ce VPS** : le 60 fps. Les autres budgets sont mesurés et tenus.

## Livré

1. **Renderer, caméra, post-processing** : three.js 0.187.0 (MIT) dans un chunk
   `GalaxyMap3D` séparé et chargé à la demande (148,76 Ko gzip). Rendu WebGL,
   `OrbitControls`, post-processing maison (vignette + aberration chromatique)
   en haute qualité, désactivé en basse qualité.
2. **Galaxie** : les 250 systèmes du modèle (`DEFAULT_CONFIG.galaxySystems`) et
   les planètes réelles de `world.planets` ; aucun système hors modèle. Couleurs
   par empire, planètes, liens de relation du joueur, heatmap de puissance et
   de présence par système quand les données existent.
3. **Système solaire** : soleil, orbites, ceinture, planètes, lunes, marqueurs
   de défense (uniquement si le joueur connaît la planète et selon la dernière
   sonde), flottes entrantes et sortantes, trajectoires courbes, traînée et ETA.
4. **Flottes** : position interpolée depuis `departAt`/`arriveAt`/`returnAt` et
   l'horloge de jeu, bornée à [0,1]. Aucune dérive entre deux rafraîchissements ;
   un retour d'onglet force un `refresh()` et ne projette pas la flotte au-delà
   de sa destination. Seules les flottes du joueur et les menaces qui le ciblent
   sont visibles (Q46).
5. **Brouillard** : le panneau latéral et les marqueurs passent par
   `playerObservationForPlanet` (D73). Une planète étrangère jamais sondée
   affiche « Jamais observée » sans flotte, défense ni ressource, et une
   planète renforcée après la sonde ne montre pas ses défenses vivantes. Un
   test E2E et un test unitaire le prouvent.
6. **Picking, panneaux, filtres** : clic sur système/planète (raycaster), listes
   de secours accessibles au clavier, panneau de planète et de flottes. Filtres
   militaire, économique, relations, activité et heatmap. Le panneau ne propose
   que « Cibler dans Flotte », aucune action de jeu n'est lancée depuis la carte.
7. **Basse qualité et repli** : mobile 390 px en liste 2D par défaut, 3D basse
   qualité activable (pixel ratio 0,5 appliqué aussi lors d'un basculement, pas
   de post, géométries allégées), repli 2D si WebGL échoue ou si le contexte GPU
   est perdu, `prefers-reduced-motion` coupe l'auto-rotation. Clavier : `Échap`
   retour galaxie, `Espace` pause, listes navigables au clavier.
8. **Lecture seule** : aucun commandement, aucune écriture dans `world`. Un test
   vérifie que projeter la carte ne change pas `hashWorld`.
9. **Cycle de vie WebGL** : géométries, matériaux, cibles de rendu et buffers
   d'instances (`InstancedMesh.dispose`) libérés au démontage et à chaque
   reconstruction de scène ; perte de contexte gérée avec repli 2D.

## Portes finales mesurées (après revue)

| Commande | Résultat |
|---|---|
| `pnpm verify` | **329 tests / 39 fichiers**, vert |
| `pnpm build` (local) | base **129,76 Ko gzip** (< 130 Ko), CSS 5,77 Ko |
| build serveur déployé | base **107,59 Ko gzip** |
| chunk 3D | **148,76 Ko gzip**, séparé, chargé à la demande |
| `pnpm bench` | médiane **3 564 ms** (hash `9070083d1486b1a1`, inchangé) |
| `pnpm verify:long` | **18/18** |
| `pnpm verify:decade` | **PASS**, 2 570 / 2 414 combats, hashes inchangés |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **17 passés, 2 ignorés** (19 tests) |
| `pnpm test:e2e:server` | **3/3** |
| Draw calls | **5 à 10** par vue (`renderer.info`), < 150 |
| Soak mémoire 30 min | **55 échantillons**, géom. 8 → 7 (max 7), tex. 1 → 2 (max 2), heap 9,54 → 10,11 Mo |
| FPS mesuré | **15 à 28** médian (SwiftShader, 1440×900, VPS sans GPU, charge partagée) |

## Déploiement

La revue a trouvé `/api/world` avec `started=true` (seq 36), contrairement au
rapport initial. Aucune remise à zéro et aucune création de partie n'ont été
faites. Sauvegarde à froid :
`data/world.sqlite.bak-20261130-051620` (471 040 octets), puis rsync hors
`data/`, `.env*`, `node_modules/`, `.git/`, `out/` et builds locaux, puis
`docker compose build && up -d`.

Après démarrage : conteneur `healthy`, `/api/world` toujours `started=true`,
`seq=36`, `seed=42`, `humanEmpireId=0`, `nextEntityId=11`, mêmes 10 planètes et
10 empires, même capitale `1:1:9` ; seule l'horloge a avancé. Base servie
`index-Eed0Zfvz.js` (107,59 Ko gzip), chunks `Galaxy-9Fe6dzUa.js` (2,34 Ko) et
`GalaxyMap3D-Cpk9xDlz.js` (148,76 Ko).

Accueil public 1440/390 : 0 débordement, axe 0 critical/serious, `started=true`
avant et après, aucune écriture. Le build public a aussi été chargé avec un
snapshot en mémoire (copie du monde + prérequis de démonstration) pour voir la
carte sans jouer : `started=true` avant/après, 0 débordement, axe 0, basse
qualité à `pixelRatio 0,5` (1440 et 390). La partie publique étant en cours de tutoriel, la carte 3D, la vue système et la liste 2D ont été
revérifiées sur copie locale (`out/review-public-local.json`) : `started=false`
avant/après, 0 débordement, axe 0, basse qualité à `pixelRatio 0,5`. Détail dans
`REVIEW-SPRINT-7.md`.

## Revue indépendante — correctifs

| Finding | Gravité | État |
|---|---|---|
| F1 horloge 3D gelée en mode local | majeur | corrigé, test E2E rouge → vert |
| F2 marqueurs de défense lisant les défenses vivantes | majeur | corrigé, test unitaire rouge → vert |
| F3 perte de contexte WebGL non gérée | majeur | corrigé, test E2E rouge → vert |
| F4 buffers `InstancedMesh` non libérés | majeur | corrigé, test unitaire rouge → vert |
| F5 pixel ratio de basse qualité non appliqué à la volée | majeur | corrigé, test E2E rouge → vert |
| F6 puissance de heatmap pondérée par le nombre de planètes | mineur | corrigé, test unitaire rouge → vert |
| F7 ETA sur l'horloge du snapshot | mineur | corrigé |
| F8 dérive documentaire et preuves | mineur | corrigé |
| F9 `prefers-reduced-motion` lu au montage seulement | mineur | documenté |
| F10 soak comparant des vues différentes | mineur | documenté |

## Ce qui n'est pas prouvé

- **60 fps sur desktop moyen** : impossible à mesurer sur ce VPS sans GPU. Le
  rendu headless passe par SwiftShader (rasterisation logicielle) et la charge
  de l'hôte est forte. Les draw calls (5–10), les triangles (708 à 4 922) et la
  mémoire sont très en dessous des budgets ; la mesure 60 fps doit être refaite
  sur une machine avec GPU, avec la même commande
  `pnpm exec tsx scripts/verify-map3d.ts`. Le critère est **non atteint ici**,
  pas « déclaré ».
- **Assets 3D finaux** : soleils, planètes et flottes sont procéduraux, sans GLB
  ni texture. Les modèles low-poly CC0 restent pour la phase 8 et une passe
  graphique ultérieure.
- **Combat 3D et visionneuse** : hors périmètre (phase 8), non commencés.
- **Brouillard réseau** : le snapshot serveur reste complet ; le filtrage est
  une couche de présentation, comme aux Sprints 5 et 6.
- **Picking canvas** : implémenté et utilisé manuellement ; l'E2E privilégie les
  listes accessibles, plus stables que des coordonnées pixel.

## Ce qui reste ouvert (hors sprint)

- Mesure 60 fps sur GPU réel et éventuel réglage du post-processing.
- Modèles/animations 3D, combat 3D (phase 8), LLM (phase 9), rétention (phase 10).
- F9/F10 documentés ci-dessus.
- Q46 (visibilité des flottes IA) et Q47 (formule de contrôle) à valider par
  Donwar ; ce sont des hypothèses D81, pas des règles officielles.

## Fichiers principaux

```text
apps/web/src/map3d/model.ts             projection pure (positions, brouillard, heatmap)
apps/web/src/map3d/GalaxyMap3D.tsx      renderer three.js, scènes, picking, panneaux
apps/web/src/screens/Galaxy.tsx         bascule 3D / liste 2D
apps/web/test/map3d-model.test.ts       13 tests dont brouillard, heatmap et hash
apps/web/test/map3d-dispose.test.ts     libération des buffers d'instances
apps/web/e2e/map3d.spec.ts              5 E2E (brouillard, horloge, contexte, qualité, mobile)
scripts/verify-map3d.ts                 mesures fps, draw calls, soak mémoire
docs/DECISIONS.md                       D80 (three.js), D81 (présentation)
docs/QUESTIONS.md                       Q46, Q47
docs/REVIEW-SPRINT-7.md                 revue indépendante et findings
```
