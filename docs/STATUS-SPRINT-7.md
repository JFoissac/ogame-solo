# Statut Sprint 7 — carte 3D (phase 7, GN-09)

État au 30/11/2026. Base relue et corrigée : `907c18d` (revue Sprint 6).
La carte 3D est livrée, testée et déployée. **Un critère de performance reste
non prouvé sur ce VPS** : le 60 fps. Les autres budgets sont mesurés et tenus.

## Livré

1. **Renderer, caméra, post-processing** : three.js 0.187.0 (MIT) dans un chunk
   `GalaxyMap3D` séparé et chargé à la demande (148,62 Ko gzip). Rendu WebGL,
   `OrbitControls`, post-processing maison (vignette + aberration chromatique)
   en haute qualité, désactivé en basse qualité.
2. **Galaxie** : les 250 systèmes du modèle (`DEFAULT_CONFIG.galaxySystems`) et
   les planètes réelles de `world.planets`; aucun système hors modèle. Couleurs
   par empire, planètes, liens de relation du joueur, heatmap de puissance et
   de présence par système quand les données existent.
3. **Système solaire** : soleil, orbites, ceinture, planètes, lunes, marqueurs
   de défense (uniquement si le joueur connaît la planète), flottes entrantes et
   sortantes, trajectoires courbes, traînée et ETA.
4. **Flottes** : position interpolée depuis `departAt`/`arriveAt`/`returnAt` et
   l'horloge de jeu, bornée à [0,1]. Aucune dérive entre deux rafraîchissements ;
   un retour d'onglet force un `refresh()` et ne projette pas la flotte au-delà
   de sa destination. Seules les flottes du joueur et les menaces qui le ciblent
   sont visibles (Q46).
5. **Brouillard** : le panneau latéral passe par `playerObservationForPlanet`
   (D73). Une planète étrangère jamais sondée affiche « Jamais observée » sans
   flotte, défense ni ressource. Un test E2E le prouve avant et après sonde.
6. **Picking, panneaux, filtres** : clic sur système/planète (raycaster), listes
   de secours accessibles au clavier, panneau de planète et de flottes. Filtres
   militaire, économique, relations, activité et heatmap. Le panneau ne propose
   que « Cibler dans Flotte », aucune action de jeu n'est lancée depuis la carte.
7. **Basse qualité et repli** : mobile 390 px en liste 2D par défaut, 3D basse
   qualité activable (pixel ratio 0,5, pas de post, géométries allégées),
   repli 2D si WebGL échoue, `prefers-reduced-motion` coupe l'auto-rotation.
   Clavier : `Échap` retour galaxie, `Espace` pause, listes navigables au clavier.
8. **Lecture seule** : aucun commandement, aucune écriture dans `world`. Un test
   vérifie que projeter la carte ne change pas `hashWorld`.

## Portes finales mesurées

| Commande | Résultat |
|---|---|
| `pnpm verify` | **326 tests / 38 fichiers**, vert |
| `pnpm build` (local) | base **129,77 Ko gzip** (< 130 Ko) |
| build serveur déployé | base **107,59 Ko gzip**, CSS 5,77 Ko |
| chunk 3D | **148,62 Ko gzip**, séparé, chargé à la demande |
| `pnpm bench` | médiane **5 609 ms** sous charge partagée (hash `9070083d1486b1a1`, inchangé) |
| `pnpm verify:long` | **18/18** |
| `pnpm verify:decade` | **PASS**, 2 570 / 2 414 combats, hashes inchangés |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **14 passés, 2 ignorés** |
| `pnpm test:e2e:server` | **3/3** |
| Draw calls | **5 à 7** par vue (`renderer.info`), < 150 |
| Soak mémoire 30 min | géométries 8 → 7, textures 1 → 2, heap 9,54 → 10,11 Mo |
| FPS mesuré | **10 à 24** (SwiftShader, 1440×900, VPS sans GPU, charge partagée) |

## Déploiement

Contrôle `started=false` (seq 34), sauvegarde à froid
`data/world.sqlite.bak-20261130-035419` (471 040 octets), puis rsync hors
`data/` et `docker compose build && up -d`. Après démarrage : conteneur
`healthy`, `/api/world` toujours `started=false`, base servie
`index-DSzLkevg.js` (107,59 Ko gzip), chunks `Galaxy-Ba2oPipg.js` et
`GalaxyMap3D-CmlRlfQj.js`. Captures déployées 1440/390 (accueil, galaxie 3D,
système, liste 2D) : 0 débordement, axe 0 critical/serious, `started=false`
avant et après. Détail dans `RAPPORT-SPRINT-7.md`.

## Ce qui n'est pas prouvé

- **60 fps sur desktop moyen** : impossible à mesurer sur ce VPS sans GPU. Le
  rendu headless passe par SwiftShader (rasterisation logicielle) et la charge
  de l'hôte était de 5 à 8 pendant les mesures. Les draw calls (5–7), les
  triangles (708 à 4 922) et la mémoire sont très en dessous des budgets ; la
  mesure 60 fps doit être refaite sur une machine avec GPU, avec la même commande
  `pnpm exec tsx scripts/verify-map3d.ts`. Le critère est **non atteint ici**,
  pas « déclaré ».
- **Assets 3D finaux** : soleils, planètes et flottes sont procéduraux, sans GLB
  ni texture. Les modèles low-poly CC0 restent pour la phase 8 et une passe
  graphique ultérieure.
- **Combat 3D et visionneuse** : hors périmètre (phase 8), non commencés.
- **Brouillard réseau** : comme au Sprint 6, le snapshot serveur reste complet ;
  le filtrage est une couche de présentation.
- **Escarmouche de picking au clic** : le clic canvas est testé manuellement via
  la scène, mais l'E2E privilégie les listes accessibles ; un test de coordonnées
  canvas stables serait utile avec des captures pixel.

## Ce qui reste ouvert (hors sprint)

- Mesure 60 fps sur GPU réel et éventuel réglage du post-processing.
- Modèles/animations 3D, combat 3D (phase 8), LLM (phase 9), rétention (phase 10).
- Q46 (visibilité des flottes IA) et Q47 (formule de contrôle) à valider par
  Donwar ; ce sont des hypothèses D81, pas des règles officielles.

## Fichiers principaux

```text
apps/web/src/map3d/model.ts             projection pure (positions, brouillard, heatmap)
apps/web/src/map3d/GalaxyMap3D.tsx      renderer three.js, scènes, picking, panneaux
apps/web/src/screens/Galaxy.tsx         bascule 3D / liste 2D
apps/web/test/map3d-model.test.ts       11 tests dont hash inchangé
apps/web/e2e/map3d.spec.ts              E2E brouillard, flottes, axe, mobile 390
scripts/verify-map3d.ts                 mesures fps, draw calls, soak mémoire
docs/DECISIONS.md                       D80 (three.js), D81 (présentation)
docs/QUESTIONS.md                       Q46, Q47
```
