# Rapport Sprint 7 — carte 3D (phase 7, GN-09)

30/11/2026. Base de départ après revue : `907c18d` (revue Sprint 6 dans
`REVIEW-SPRINT-6.md`). Production : `https://ogame.169-58-117-253.sslip.io`,
conteneur `ogame-solo-game-1`. Monde de Donwar `started=false` avant et après
chaque action.

## 1. Résultat

La carte 3D est livrée et déployée : galaxie des 250 systèmes du modèle, vue
système, planètes/lunes, ceinture, défenses connues, flottes interpolées,
picking, panneaux, filtres, heatmap, basse qualité, repli 2D, clavier et
`prefers-reduced-motion`. La 3D est une projection en lecture seule : aucun test
ne détecte d'écriture et `hashWorld` reste identique.

Le budget de draw calls (5 à 9), les triangles (708 à 5 090), la mémoire et le
poids de la base (< 130 Ko gzip) sont mesurés et tenus. **Le 60 fps n'a pas pu
être prouvé sur ce VPS sans GPU** ; la mesure réelle plafonne à 10–24 fps en
rendu logiciel sous charge partagée. Ce point est détaillé en section 5 et reste
ouvert.

## 2. Architecture et dépendance

```text
apps/web/src/map3d/model.ts        projection pure : positions, brouillard,
                                   flottes, heatmap, liens (aucune mutation)
apps/web/src/map3d/GalaxyMap3D.tsx renderer three.js, scènes, picking, panneaux
apps/web/src/screens/Galaxy.tsx    bascule « Carte 3D » / « Liste 2D »
```

- `three` 0.187.0 (MIT) + `OrbitControls`, **chunk séparé** `GalaxyMap3D`
  (593,84 Ko min / **148,62 Ko gzip**), importé en `lazy` par l'écran Galaxie.
- Post-processing maison (vignette + aberration chromatique) dans un render
  target, sans `EffectComposer` ni `UnrealBloomPass`.
- La base JS déployée (build `VITE_GAME_MODE=server`) est à **107,59 Ko gzip** ;
  le build local complet est à **129,77 Ko gzip**, toujours < 130 Ko.
- Décision et justification : D80. Règles de présentation : D81.

## 3. Contrats livrés

### 3.1 Galaxie

- `galaxySystems(world)` parcourt les 250 emplacements de
  `DEFAULT_CONFIG.galaxySystems` et les planètes réelles ; aucun système hors
  modèle n'est ajouté. Positions déterministes (spirale + hash de système).
- Couleurs par empire, planètes, liens de relation du joueur, taille des
  systèmes modulée par la puissance quand la heatmap ou le filtre économique
  est actif.
- La heatmap est disponible dès qu'il existe une planète habitée :
  puissance = somme des `lastPower` publiques, contrôle = nombre de planètes
  par propriétaire (affiché comme présence, Q47).

### 3.2 Système solaire

Soleil, orbites, ceinture de points, planètes/lunes instanciées, marqueurs de
défense **seulement si le joueur connaît la planète**, flottes entrantes et
sortantes, trajectoires courbes, traînée et ETA. Le clic sur une planète ouvre
un panneau latéral avec coordonnée, propriétaire, température, vision, flottes
et ressources observées. Une planète étrangère jamais sondée affiche
« Jamais observée » sans flotte, défense ni ressource.

### 3.3 Flottes

`fleetView` interpole depuis `departAt`/`arriveAt`/`returnAt` et l'horloge de
jeu. Les progressions sont bornées à [0,1] : un retour d'onglet force
`session.refresh()` et ne dépasse jamais la destination. Les tests unitaires
couvrent l'aller, le retour, le stationnement, l'absence de dérive (même temps
⇒ même position) et le bornage.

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
  (pixel ratio 0,5, pas de post, géométries allégées).
- Repli automatique sur la 2D si WebGL échoue.
- `prefers-reduced-motion` (ou le réglage local) coupe l'auto-rotation.
- `Échap` retourne à la galaxie, `Espace` met en pause.

## 4. Tests et preuves rouges → vertes

- **Modèle (11 tests)** : systèmes réels, déterminisme des positions, brouillard
  avant/après sonde, vision directe, interpolation aller/retour/stationnement,
  bornage, heatmap disponible/absente, liens de relation, filtres, **hash
  inchangé**.
  - Rouge observé pendant l'écriture du retour :
    `expected 0.5 to be +0` sur la progression du retour ; corrigé par une
    estimation bornée du début de retour.
- **E2E `map3d.spec.ts` (2 tests)** : ouverture de la carte, canvas, draw calls
  < 150, axe 0 critical/serious, ouverture d'un système, sélection d'une planète,
  « Jamais observée » avant sonde, flotte entrante avec ETA, sonde réelle,
  panneau observé, filtres, `Échap`, `Espace`, retour 2D ; mobile 390 px en 2D
  par défaut puis 3D basse qualité sans débordement.
  - Rouges observés : panneau resté « Jamais observée » après sonde (monde muté
    en place et `useMemo` figé sur la référence), puis pause clavier non reçue
    (focus). Corrections : projections recalculées à chaque rendu et zone canvas
    focusable `role="application"`.
- **A11y** : une violation `label-content-name-mismatch` (2.5.3) a été détectée
  en E2E parallèle sur les boutons de système dont l'`aria-label` ne contenait
  pas exactement le texte visible. Correction : suppression de l'`aria-label`
  redondant, le texte visible fait foi. `map3d.spec.ts` analyse désormais la
  carte 3D avec axe, en plus des 10 écrans de `a11y.spec.ts`.

## 5. Performance mesurée

Commande reproductible :

```bash
MAP3D_FPS_SECONDS=12 pnpm exec tsx scripts/verify-map3d.ts          # fps + draw calls
pnpm exec tsx scripts/verify-map3d.ts --soak-minutes 30             # fuite mémoire
```

Le script construit un bundle de mesure avec `VITE_EXPOSE_GAME=1` (le hook
`window.__game` sert seulement à débloquer le scénario ; il n'est pas exposé par
le build déployé), sert `vite preview` et pilote Chromium headless.

| Vue / qualité | Draw calls (max) | Triangles | FPS médian |
|---|---:|---:|---:|
| Galaxie haute | 6 | 4 922 | **10** |
| Galaxie basse | 5 | 1 280 | **24** |
| Système haute | 7 | 2 386 | **9** |
| Système basse | 6 | 708 | **13** |

Mesure finale dans `out/map3d-perf.json` (VPS partagé, load average 5 à 8,
Chromium headless **SwiftShader**, 1440×900). Des runs moins chargés ont mesuré
jusqu'à ~31 fps en haute et ~45 fps en basse ; la variance de l'hôte est forte.

**Conclusion honnête** : le budget draw calls (< 150) est largement tenu et la
complexité géométrique est faible, mais **le 60 fps n'est pas prouvé ici**. Ce
VPS n'a pas de GPU : SwiftShader rasterise en logiciel et la charge des autres
services plombe la mesure. Le critère doit être re-mesuré sur un desktop avec
GPU avant d'être déclaré atteint.

### Soak mémoire 30 minutes

`out/map3d-soak.json` : 54 échantillons sur 30,0 min, en alternant galaxie,
système, haute/basse qualité et bascule 2D/3D toutes les 4 itérations.

| Indicateur | Début | Fin | Max observé |
|---|---:|---:|---:|
| Géométries (`renderer.info.memory`) | 8 | 7 | 7 |
| Textures | 1 | 2 | 2 |
| Heap JS après GC (`performance.memory`) | 9,54 Mo | 10,11 Mo | 10,11 Mo |
| Draw calls | 6 | 6 | 6 |

Aucune croissance : +0 géométrie nette après 30 min, +1 texture (render target
recréé en haute qualité), heap stable à ±0,6 Mo.

## 6. Portes de non-régression

| Commande | Résultat final |
|---|---|
| `pnpm verify` | **326 tests / 38 fichiers**, vert |
| `pnpm build` local | base **129,77 Ko gzip**, CSS 5,77 Ko |
| build serveur | base **107,59 Ko gzip** |
| `pnpm bench` | médiane **5 609 ms** (`7620, 5609, 4825`), hash `9070083d1486b1a1` |
| `pnpm verify:long` | **18/18**, six hashes identiques |
| `pnpm verify:decade` | **PASS**, seed 7 `c82c7d91d160fda5` 2 570, seed 42 `ed738fca3febb10e` 2 414 |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **14 passés, 2 ignorés** |
| `pnpm test:e2e:server` | **3/3** |

Le hash du bench, du long game, de la décennie, du combat et des lunes est
inchangé : la carte 3D ne touche pas à la simulation. Deux écarts
d'environnement sont documentés, pas masqués :

- `pnpm bench` dépasse 5 s (5 609 ms) sous charge partagée alors qu'il mesurait
  3 332 ms avant le sprint sur le même VPS ; hash identique, aucune régression
  algorithmique.
- un run de `pnpm verify` a échoué une fois sous charge, puis deux runs
  consécutifs sont verts (326/326). Aucun échec reproductible.

## 7. Déploiement et preuves publiques

Contrôle avant action : `GET /api/world` → `started=false, seq=34,
saveVersion=6, 10 planètes`. Sauvegarde à froid après
`docker compose stop game` :

```text
data/world.sqlite.bak-20261130-035419  471 040 octets
```

Puis `rsync` du dépôt hors `data/`, `.env*`, `node_modules/`, `.git`, `out/`,
builds locaux ; `docker compose build && docker compose up -d`.

Après démarrage :

```text
/api/health -> {"ok":true,"seq":34,...}
/api/world  -> started=false, seq=34, saveVersion=6, 10 planètes
bundle      -> /assets/index-DSzLkevg.js (107,59 Ko gzip)
chunks      -> Galaxy-Ba2oPipg.js (2,34 Ko), GalaxyMap3D-CmlRlfQj.js (148,62 Ko)
```

Les chunks servis par l'URL publique contiennent « Carte 3D », « Liste 2D »,
« Carte 3D interactive » et « Jamais observée ».

### Captures déployées

Pour voir la carte sans créer de partie, un script Playwright intercepte
`/api/world` en lecture seule et sert un snapshot du monde `started=false` avec
les prérequis de démonstration (usine robotique 2, chantier 2, une sonde, une
flotte en vol, un rapport d'espionnage). Le WebSocket n'est pas relié au
serveur. **Aucune commande n'est envoyée, aucune partie n'est fondée** :
`started=false` avant et après.

| Capture | Taille | Débordement | Axe critical/serious |
|---|---|---:|---|
| `out/public-home-1440.png` | 1440 | aucun | 0 |
| `out/public-home-390.png` | 390 | aucun | 0 |
| `out/public-galaxy2d-390.png` | 390 | aucun | 0 |
| `out/public-galaxy3d-1440.png` | 1440 | aucun | 0 |
| `out/public-galaxy3d-390.png` | 390 | aucun | 0 |
| `out/public-system-1440.png` | 1440 | aucun | 0 |
| `out/public-system-390.png` | 390 | aucun | 0 |

Mesures du snapshot public : 1440 en haute qualité, 8 draw calls, 5 090
triangles ; 390 en basse qualité, 7 draw calls, 1 360 triangles. Le compteur fps
affiche 10–45 selon la charge, ce qui confirme la limite de la section 5.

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

## 9. Fichiers

```text
apps/web/src/map3d/model.ts             projection pure
apps/web/src/map3d/GalaxyMap3D.tsx      renderer, scènes, picking, panneaux
apps/web/src/screens/Galaxy.tsx         bascule 3D / 2D
apps/web/src/styles.css                 styles de la carte
apps/web/test/map3d-model.test.ts       11 tests
apps/web/e2e/map3d.spec.ts              2 E2E (axe, brouillard, flottes, mobile)
apps/web/e2e/espionage.spec.ts          bascule 2D explicite depuis le Sprint 7
apps/web/e2e/a11y.spec.ts               Galaxie 3D incluse
scripts/verify-map3d.ts                 fps, draw calls, soak mémoire
docs/DECISIONS.md                       D80, D81
docs/QUESTIONS.md                       Q46, Q47
docs/REVIEW-SPRINT-6.md                 revue et correctifs F1/F2
docs/STATUS-SPRINT-7.md                 point d'étape honnête
```
