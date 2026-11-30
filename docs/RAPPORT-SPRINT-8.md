# Rapport Sprint 8 — combat 3D (phase 8, GN-10)

30/11/2026. Base de départ : `c06bf84` (revue Sprint 7). Revue indépendante :
`docs/REVIEW-SPRINT-8.md`, correctif `90124cf` (stabilité face aux snapshots
serveur, test `hashWorld`). Production :
`https://ogame.169-58-117-253.sslip.io`, conteneur `ogame-solo-game-1`.
Le Sprint 8 livre le replay de combat 3D, synchronisé sur le journal, avec un
repli 2D, des mesures de performance réelles et une vérification publique sans
écriture dans `world.sqlite`.

## 1. Résultat

Un rapport de combat se rejoue en 3D : escadrons instanciés, lasers, bulles de
bouclier, explosions, tirs rapides, barres de force, timeline de rounds, modes
cinématique et analyse, lecture/pause/vitesses. La visionneuse lit le
`CombatJournal` et le rapport ; elle ne modifie jamais la simulation et ne
change pas `hashWorld`. Le journal tronqué est signalé et n'est jamais complété
par des événements inventés.

La visionneuse 2D existante (`CombatViewer.tsx`) reste disponible et sert de
repli si WebGL échoue ou si le contexte GPU est perdu. Le mode analyse permet
de sélectionner une unité, exigence du DEV-PLAN.

**Performance** : sur ce VPS sans GPU, la mesure SwiftShader donne des
médianes de **20 à 28 fps** à 500 unités et de **12 à 17 fps** à 1 000 selon
la charge de l'hôte (le rapport initial annonçait 23 et 17). Les objectifs
60/30 fps ne sont donc **pas prouvés ici** ; la méthode pour trancher sur un
desktop avec GPU est documentée et reproductible. Les budgets de draw calls
(17 < 150), de chunk et de mémoire sont tenus.

## 2. Architecture

```text
apps/web/src/combat3d/reel.ts          rejeu pur : effectifs, coques, boucliers,
                                       rounds, sélection (aucune mutation)
apps/web/src/combat3d/layout.ts        silhouettes depuis le catalogue existant
apps/web/src/combat3d/CombatScene.tsx  scène three.js, effets, contrôles, analyse
apps/web/src/screens/Reports.tsx       bouton « Rejouer en 3D », repli 2D
apps/web/src/components/CombatViewer.tsx journal 2D conservé (focusable)
```

- `reel.ts` ne lit que le journal, le rapport et le catalogue. Il ne dépend
  d'aucun état du monde et n'émet aucune commande.
- `CombatScene.tsx` est chargé en `lazy` par l'écran Rapports. `three` est
  factorisé par Vite dans un chunk partagé chargé à la demande.
- La scène ne contient aucune règle de jeu : les silhouettes viennent de
  `kind` (civil/combat) et `role` du catalogue ; les types affichés viennent des
  événements et des effectifs initiaux du journal.
- Les événements sont rejoués dans l'ordre. Un événement de round supérieur
  déclenche la recharge des boucliers, comme le moteur.

## 3. Contrats livrés

### 3.1 Synchronisation sur le journal

`buildCombatReel(catalog, journal, record)` expose :

- `seek(index)` / `stepForward()` / `stepBackward()` ;
- `frame(selection)` : effectifs, pertes, coques et boucliers agrégés par type,
  force des camps, dernier événement, round courant ;
- `rounds` : début/fin de chaque round ;
- `report` : pertes finales lues dans le rapport, jamais recalculées depuis la
  présentation.

Les effectifs vivants et les pertes suivent exactement les événements
`killed`. Le test `combat3d-reel.test.ts` compare, **événement par événement**,
les survivants du visionneur à un journal préfixe passé à
`replayCombatJournal`, puis compare l'état final aux survivants du rejeu et aux
pertes du rapport. Il couvre trois scénarios (croiseur vs défenses, flotte
mixte, destroyers/reapers contre étoiles de la mort) et un journal réellement
tronqué. Un test dédié vérifie que parcourir le reel (seek, frames, sélection)
ne change pas `hashWorld`.

Les boucliers repartent au maximum à chaque round ; un test vérifie qu'ils
restent dans les bornes physiques et que les types non touchés repartent au
maximum. Un tir létal peut emporter le bouclier restant d'un exemplaire que le
journal ne détaille pas : c'est une limite du journal, pas une divergence
d'effectifs. Les coques ne remontent jamais.

### 3.2 Escadrons, lasers, boucliers, explosions

- Un `InstancedMesh` par type et par camp, capacité égale à l'effectif initial,
  `count` réduit aux vivants à chaque image. À 1 000 unités : 17 draw calls.
- Silhouettes procédurales : cône (chasseur/écran), cylindre (capitale/siège),
  boîte (civil), octaèdre (défense). Aucun type hors catalogue.
- Lasers : pool borné de 160 segments avec couleur par camp et vert pour les
  tirs rapides.
- Boucliers : bulle additive par camp, opacité liée à la force de bouclier
  restante.
- Explosions : pool borné de 900 particules, plus dense pour une explosion que
  pour une destruction simple.
- En `prefers-reduced-motion`, les effets de particules sont coupés et la
  lecture démarre en pause.

### 3.3 Barres de force, timeline et rounds

- Barres de force par camp (coque + bouclier restants / maximum initial),
  effectifs vivants, coque et bouclier.
- Timeline « Début » + rounds R1…R6, round précédent/suivant, curseur de
  position dans le journal.
- Pertes cumulées affichées depuis le rapport : vaisseaux attaquant, vaisseaux
  et défenses défenseur, défenses reconstruites, débris.

### 3.4 Modes cinématique et analyse

- Cinématique : lecture automatique, caméra fixe calculée à partir de
  l'emprise de la formation, pas d'auto-rotation.
- Analyse : met en pause, affiche la liste accessible des types vivants des
  deux camps, permet le picking canvas et le pas-à-pas « Tir précédent/suivant ».
- Fiche d'unité : camp, type, rôle, coque, bouclier, tirs émis par le type,
  dernière cible. Si l'exemplaire n'existe plus à l'index courant, la fiche
  l'indique au lieu d'inventer une valeur.

### 3.5 Lecture, pause, vitesse, reprise

- Boutons Lecture/Pause, vitesses 0,5×, 1×, 2×, 4×.
- La vitesse et l'index d'événement sont conservés dans `sessionStorage` par
  `combatId`. Fermer puis rouvrir reprend au même round ; un E2E le vérifie.
- La reprise repart de l'horloge courante, sans rattraper le temps passé en
  pause.

### 3.6 Journal tronqué

Le reel s'arrête au dernier événement conservé. L'interface affiche un message
explicite, le compteur `eventCount / totalShots` et rappelle que les totaux
finaux viennent du rapport. Aucun événement n'est fabriqué ; un E2E injecte un
journal tronqué et pousse l'index au-delà de la fin pour vérifier que rien ne
se produit.

## 4. Tests et preuves

### 4.1 Tests unitaires

| Fichier | Contenu |
|---|---|
| `apps/web/test/combat3d-reel.test.ts` | 9 tests : synchronisation événement par événement contre `replayCombatJournal`, boucliers/coques physiques, retour arrière, sélection d'unité, non-mutation du journal/rapport, `hashWorld` inchangé, journal tronqué sans événement inventé, totaux du rapport |
| `apps/web/test/combat3d-layout.test.ts` | 2 tests : chaque unité du catalogue a une silhouette issue de sa catégorie, formations déterministes |
| `apps/web/test/combat3d-dispose.test.ts` | 2 tests : géométrie, matériau, texture et buffers d'instances libérés ; cinq montages successifs |
| `apps/web/test/combat3d-mount.test.tsx` | 1 test : un snapshot serveur au contenu identique ne reconstruit ni le reel ni la scène (correctif de revue F1) |

Exemple de rouge initial réel pendant la mise au point : le test de
synchronisation a d'abord échoué sur les boucliers après une explosion
(`expected 100000 to be close to 280000`), parce que le moteur peut détruire
une unité dont le bouclier n'était pas vide. Le test a été corrigé pour tester
les bornes physiques et la recharge par round, sans prétendre reconstruire un
exemplaire que le journal ne nomme pas. Les effectifs, eux, restent comparés
strictement au rejeu.

### 4.2 E2E

`apps/web/e2e/combat3d.spec.ts` (4 tests) :

1. ouverture depuis Rapports, draw calls < 150, axe 0 critical/serious, pause,
   vitesses 0,5/1/2/4, round suivant, fermeture/réouverture au même round,
   analyse avec sélection d'unité et fiche, Espace, flèches, Échap ;
2. journal tronqué : message, arrêt à la fin, aucun événement supplémentaire ;
3. mobile 390 : aucun débordement, axe 0, perte de contexte WebGL avec alerte
   et repli 2D ;
4. `prefers-reduced-motion` : démarre en pause.

Les tests injectent un combat généré par `resolveCombat` dans une partie
locale ; ils ne touchent pas à la production.

## 5. Performance mesurée

Commande reproductible :

```bash
COMBAT3D_FPS_SECONDS=8 pnpm exec tsx scripts/verify-combat3d.ts --mounts 3
```

Le script construit un bundle de mesure avec `VITE_EXPOSE_GAME=1` (le hook
`window.__game` sert à injecter les combats ; il n'est pas exposé par le build
déployé), génère **de vrais combats** de 500 et 1 000 unités avec
`resolveCombat`, les injecte, ouvre la visionneuse, remet l'index à 0 (toutes
les unités vivantes) et échantillonne toutes les 400 ms.

`out/combat3d-perf.json` (Chromium headless **SwiftShader**, 1440×900, VPS
partagé sans GPU) :

| Combat | Unités vivantes | Événements | Draw calls | Triangles | FPS médian | FPS p95 | FPS min/max |
|---|---:|---:|---:|---:|---:|---:|---:|
| 500 | 500 | 1 374 | 17 | 7 880 | **28** | 40 | 13 / 40 |
| 1 000 | 1 000 | 2 725 | 17 | 13 014 | **12** | 21 | 3 / 21 |

Sur les deux exécutions de la revue, les médianes vont de **20 à 28 fps** à
500 unités et de **12 à 17 fps** à 1 000. **Conclusion honnête** : le budget
de draw calls (< 150) est largement tenu, la complexité géométrique est faible
(7 880 et 13 014 triangles), mais **le 60 fps à 500 unités et le 30 fps à
1 000 ne sont pas atteints ici**. Le VPS n'a pas de GPU : SwiftShader rasterise
en logiciel et la charge de l'hôte est partagée. Le critère est **non prouvé**,
pas déclaré atteint. La méthode pour trancher est la même commande lancée sur
un desktop avec GPU ; le JSON contient le mode, le viewport, les médianes et
les maxima.

### 5.1 Mémoire et montages successifs

Le même script ferme et rouvre la visionneuse 3 fois :

| Indicateur | Début | Fin | Échantillons |
|---|---:|---:|---|
| Géométries (`renderer.info.memory`) | 15 | 15 | 15 / 15 / 15 |
| Textures | 1 | 1 | 1 / 1 / 1 |
| Heap JS après GC | 12,11 Mo | 12,11 Mo | 12,11 / 12,11 / 12,11 Mo |
| Draw calls | 17 | 17 | — |

Aucune croissance. Le test unitaire `combat3d-dispose.test.ts` couvre la
libération des buffers d'instances, des géométries, matériaux et textures.

### 5.2 Budget JS

Build local : base **129,83 Ko gzip** (< 130 Ko), CSS 6,20 Ko.
Build serveur : base **107,63 Ko gzip**.
Chunks à la demande : `CombatScene` **9,85 Ko gzip**, `three.module`
**136,47 Ko gzip**, `GalaxyMap3D` **13,99 Ko gzip**. Aucune nouvelle
dépendance : `three` 0.187.0 (MIT) était déjà présente pour la carte 3D.

## 6. Mobile, clavier, accessibilité, mouvement réduit

- 390 px : layout en une colonne, scène de 260–420 px, aucun débordement
  (`scrollWidth === innerWidth` dans l'E2E).
- Axe : 0 violation critical/serious sur la visionneuse 3D en 1440 et 390.
- Clavier : `Espace` lecture/pause, `←`/`→` round précédent/suivant,
  `Maj+←`/`Maj+→` pas-à-pas en analyse, `Échap` ferme la visionneuse.
- `prefers-reduced-motion` ou le réglage local : lecture en pause au montage,
  particules coupées, caméra fixe.
- Repli 2D automatique si le renderer WebGL ne se construit pas ou si
  `webglcontextlost` est reçu ; une alerte explique le repli.

## 7. Cycle de vie WebGL

- `disposeCombatObject` libère `InstancedMesh.dispose()` (buffers d'instances),
  géométries, matériaux et textures.
- `ResizeObserver` et redimensionnement fenêtre mettent à jour rendu, caméra et
  aspect.
- `webglcontextlost` arrête la boucle, prévient le parent et déclenche le repli
  2D ; l'écouteur est retiré au démontage.
- Le renderer est détruit avec `forceContextLoss()` au démontage ; `__combat3d`
  est supprimé.

## 8. Portes de non-régression

| Commande | Résultat final |
|---|---|
| `pnpm verify` | **343 tests / 43 fichiers**, vert |
| `pnpm build` local | base **129,83 Ko gzip**, CSS 6,20 Ko |
| build serveur | base **107,63 Ko gzip** |
| `pnpm bench` | médiane **4 391 ms** (`4391, 3173, 5577`), hash `9070083d1486b1a1` |
| `pnpm verify:long` | **18/18**, hashes identiques |
| `pnpm verify:decade` | **PASS**, seed 7 `c82c7d91d160fda5` 2 570, seed 42 `ed738fca3febb10e` 2 414 |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué, 2 215 ms |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **21 passés, 2 ignorés** (23 tests) |
| `pnpm test:e2e:server` | **3/3** |
| `pnpm exec vitest run apps/web/test/combat3d-*` | **14 tests**, dont le test de stabilité serveur |

Le hash du bench, du long game, de la décennie, du combat et des lunes est
inchangé : la visionneuse ne touche pas à la simulation. Les cinq points UX-3
restent couverts par les E2E existants (minuteur réel via ticker, compteurs
sans rechargement côté serveur, boutons/animations, quatre menus au départ et
déblocage progressif via onboarding) ; aucun de ces écrans n'a été modifié.

## 9. Déploiement et preuve publique

**Protection de la partie de Donwar.** Contrôle avant action :
`/api/world` → `started=true, seq=36, saveVersion=6, seed=42,
humanEmpireId=0, 10 planètes, 10 empires, nextCombatId=1, nextEntityId=11`.
Aucune remise à zéro et aucune création de partie n'ont été faites. Sauvegarde
à froid après `docker compose stop game` (déploiement du correctif de revue) :

```text
data/world.sqlite.bak-20261130-074134  471 040 octets
```

Puis rsync hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`, `out/`,
`test-results/`, `playwright-report/` ; `docker compose build && docker compose
up -d`.

Après démarrage :

```text
/api/health -> {"ok":true,"seq":36,...} (conteneur healthy)
/api/world  -> started=true, seq=36, seed=42, humanEmpireId=0,
               nextEntityId=11, nextCombatId=1, 10 planètes, 10 empires
bundle      -> /assets/index-Co5CVV-g.js (107,63 Ko gzip)
chunks      -> Reports-CjmBrOT1.js, CombatScene-Wva2CtHa.js (9,85 Ko gzip),
               three.module-rG8aavqY.js (136,47 Ko gzip), CSS index-C3M2jH7E.css
```

Avant le correctif, la production servait exactement le build de `b22dddf` :
`index-BLwRzWfJ.js`, `Reports-CTK8SMMw.js`, `CombatScene-C_icessL.js`,
`three.module-rG8aavqY.js` ; aucun chunk intermédiaire orphelin.

La partie est préservée : mêmes seed, humanEmpireId, nextEntityId, planètes et
empires ; `nextCombatId` reste à 1, donc aucun combat n'a été écrit par la
vérification.

### Vérification publique sans écriture

Un snapshot en mémoire (copie du monde de production + un combat de test) a été
servi au bundle public via interception de `/api/world`, WebSocket neutralisé,
aucune commande envoyée :

L'accueil réel a aussi été chargé à 1440 et 390 px sans snapshot
(`out/review-public-home-final.json`) : favicon 200, overflow 0, axe 0,
aucune requête non-GET.

```text
out/review-public-combat3d.json
startedBefore=true, seqBefore=36
startedAfter=true,  seqAfter=36
worldPreserved=true
favicon : 200 image/svg+xml
accueil 1440/390 : overflow 0, axe critical/serious 0, non-GET 0
1440 : overflow 0, axe critical/serious 0, 3D rendue (82 unités, 16 draw calls,
       224 événements, lecture en cours)
390  : overflow 0, axe critical/serious 0, mouvement réduit → pause
requêtes non-GET vers /api : 0
```

Captures : `out/review-public-combat3d-1440.png`,
`out/review-public-combat3d-390.png`. Le combat n'existe que dans le snapshot de
test : `world.sqlite` de production n'a pas été modifié.

## 10. Limites assumées

- **60/30 fps non prouvés** sur ce VPS sans GPU (SwiftShader, charge partagée).
  La méthode desktop est fournie ; le critère n'est pas déclaré atteint.
- **Coques/boucliers par exemplaire** : le journal ne nomme pas l'exemplaire
  touché. La répartition est une convention d'affichage déterministe (D82) ;
  seuls les effectifs et les pertes sont garantis par le journal et comparés au
  rejeu. Q48 documente cette limite.
- **Assets procéduraux** : aucun GLB ni texture raster ; la passe graphique
  reste ouverte.
- **Sélection canvas** : implémentée ; l'E2E utilise les listes accessibles.
- **Pas de combat 3D dans la carte** : le replay part de Rapports, comme prévu
  par `UI.md` §9.
- **Findings mineurs de la revue** : clé `sessionStorage` par `combatId` seul,
  bouclier d'exemplaire affiché en moyenne de type, `prefers-reduced-motion` lu
  au montage. Voir `docs/REVIEW-SPRINT-8.md`.
- **Phase 9 non commencée** : aucun LLM, aucune rétention.

## 11. Fichiers

```text
apps/web/src/combat3d/reel.ts            rejeu pur du journal
apps/web/src/combat3d/layout.ts          silhouettes et formation
apps/web/src/combat3d/CombatScene.tsx    scène, effets, contrôles, analyse, cycle de vie
apps/web/src/screens/Reports.tsx         intégration et repli 2D
apps/web/src/components/CombatViewer.tsx journal 2D focusable
apps/web/src/styles.css                  styles combat 3D et mobile
apps/web/test/combat3d-reel.test.ts      9 tests de synchronisation, troncature, hashWorld
apps/web/test/combat3d-mount.test.tsx    1 test de stabilité face aux snapshots serveur
apps/web/test/combat3d-dispose.test.ts   2 tests de cycle de vie
apps/web/test/combat3d-layout.test.ts    2 tests de catégories
apps/web/e2e/combat3d.spec.ts            4 E2E
apps/web/e2e/combatFixture.ts            génération de combats de test
scripts/verify-combat3d.ts               mesure fps, draw calls, montages
docs/REVIEW-SPRINT-8.md                  revue indépendante et findings
docs/DECISIONS.md                        D82
docs/QUESTIONS.md                        Q48
```
