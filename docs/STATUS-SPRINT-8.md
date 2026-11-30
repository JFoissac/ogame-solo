# Statut Sprint 8 — combat 3D (phase 8, GN-10)

État au 30/11/2026. Base de départ : `c06bf84`. Incréments livrés et déployés :
`8981231` (rejeu pur), puis le commit « visionneuse 3D, rounds, analyse, repli
2D et mesure de perf ». Production :
`https://ogame.169-58-117-253.sslip.io`, conteneur `ogame-solo-game-1`.

Le combat 3D est livré, testé et visible depuis l'URL publique (snapshot de
test en mémoire, aucune écriture serveur). La visionneuse 2D du journal reste
le repli. **Les objectifs 60 fps à 500 unités et 30 fps à 1 000 ne sont pas
prouvés sur ce VPS sans GPU** : le rendu logiciel mesure 23 fps et 17 fps
médians. Ce n'est pas présenté comme atteint.

## Livré

1. **Rejeu synchronisé sur le journal** : chaque `CombatEvent` est rejoué dans
   l'ordre (round, camp, tireur, cible, attaque, bouclier absorbé, coque,
   destruction, explosion, tir rapide). Un test compare l'état après chaque
   événement au rejeu de référence `replayCombatJournal` (effectifs vivants et
   pertes par type/camp) et vérifie que les pertes finales sont celles du
   rapport. Un journal tronqué s'arrête au dernier événement, affiche « journal
   tronqué » et ne fabrique rien ; les totaux finaux viennent du rapport.
2. **Scène 3D** : escadrons instanciés par type et par camp, silhouettes
   choisies depuis le catalogue existant (`kind` et `role`), lasers, bulles de
   bouclier, explosions en particules et tirs rapides visibles. Aucune
   catégorie ni règle de combat inventée.
3. **Barres de force, timeline et rounds** : force relative des deux camps,
   timeline cliquable, round précédent/suivant, curseur de position dans le
   journal et pertes cumulées affichées depuis le rapport.
4. **Modes cinématique et analyse** : cinématique = lecture automatique à
   caméra stable ; analyse = pause, pas-à-pas, sélection d'une unité (liste
   accessible ou picking canvas) avec fiche camp/type/coque/bouclier/tirs/cible.
5. **Lecture** : lecture, pause, vitesses 0,5×, 1×, 2×, 4×, reprise sans
   dérive. Quitter puis rouvrir conserve l'index d'événement et le round
   (`sessionStorage` par combat).
6. **Performance mesurée** : `scripts/verify-combat3d.ts` génère de vrais
   combats de 500 et 1 000 unités, les injecte dans une partie locale de
   mesure, ouvre la visionneuse et échantillonne fps, draw calls, triangles et
   mémoire. Chiffres réels ci-dessous, sans arrondi vers le haut.
7. **Mobile, clavier, accessibilité, mouvement réduit** : 390 px sans
   débordement, axe 0 critical/serious, commandes clavier (Espace, flèches,
   Échap), repli 2D si WebGL échoue ou si le contexte est perdu,
   `prefers-reduced-motion` démarre en pause.
8. **Cycle de vie WebGL** : géométries, matériaux, textures et buffers
   d'instances libérés ; `ResizeObserver`, resize fenêtre et perte de contexte
   gérés ; plusieurs montages successifs sans croissance de ressources.
9. **Chunk séparé** : `CombatScene` (9,70 Ko gzip) et le chunk partagé
   `three.module` (136,47 Ko gzip) sont chargés à la demande. La base reste à
   **129,83 Ko gzip** en build local et **107,64 Ko gzip** en build serveur.

## Portes finales mesurées

| Commande | Résultat |
|---|---|
| `pnpm verify` | **341 tests / 42 fichiers**, vert |
| `pnpm build` (local) | base **129,83 Ko gzip** (< 130 Ko), CSS 6,20 Ko |
| build serveur déployé | base **107,64 Ko gzip** |
| chunk combat | **CombatScene 9,70 Ko gzip**, `three.module` 136,47 Ko gzip, séparés |
| `pnpm bench` | médiane **3 157 ms**, hash `9070083d1486b1a1` |
| `pnpm verify:long` | **18/18** |
| `pnpm verify:decade` | **PASS**, 2 570 / 2 414 combats, hashes inchangés |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **21 passés, 2 ignorés** (23 tests) |
| `pnpm test:e2e:server` | **3/3** |
| Draw calls combat | **17 max** à 500 et 1 000 unités, < 150 |
| FPS SwiftShader 1440×900 | **23 fps** médian à 500 unités, **17 fps** à 1 000 |
| Montages successifs | géométries **15 → 15**, textures **1 → 1**, heap **11,35 Mo stable** |

## Performance — méthode et honnêteté

Commande :

```bash
COMBAT3D_FPS_SECONDS=8 pnpm exec tsx scripts/verify-combat3d.ts --mounts 3
```

Résultat de `out/combat3d-perf.json` (Chromium headless, **SwiftShader**, VPS
partagé sans GPU, 1440×900) :

| Combat | Unités vivantes | Événements | Draw calls | Triangles | FPS médian | FPS p95 |
|---|---:|---:|---:|---:|---:|---:|
| 500 | 500 | 1 374 | 17 | 7 880 | **23** | 38 |
| 1 000 | 1 000 | 2 725 | 17 | 13 014 | **17** | 28 |

Ces chiffres sont la **borne basse** d'un rendu logiciel sous charge. Ils ne
prouvent pas 60/30 fps. Pour trancher sur un desktop avec GPU, relancer la même
commande (le script mesure les mêmes deux combats) ; le mode, la résolution, la
médiane, le p95, les draw calls et les triangles sont écrits dans le JSON.

## Déploiement

Protection de la partie de Donwar : `/api/world` contrôlé avant action
(`started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, 10 planètes, 10
empires, `nextCombatId=1`). **Aucune remise à zéro et aucune création de
partie.** Sauvegarde à froid après `docker compose stop game` :

```text
data/world.sqlite.bak-20261130-065247  471 040 octets
```

Puis rsync du dépôt hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`,
`out/`, `test-results/` et builds locaux, `docker compose build && up -d`.

Après démarrage : conteneur `healthy` ; `/api/world` toujours `started=true`,
`seq=36`, `seed=42`, `humanEmpireId=0`, `nextEntityId=11`, `nextCombatId=1`,
10 planètes, 10 empires. Base servie `index-BLwRzWfJ.js` (**107,64 Ko gzip**),
chunks `Reports-CTK8SMMw.js`, `CombatScene-C_icessL.js` (9,63 Ko gzip mesuré
sur le fichier servi) et `three.module-rG8aavqY.js` (134,97 Ko gzip sur le
fichier servi).

## Vérification publique en lecture seule

Un snapshot en mémoire a été servi à l'URL publique (mêmes routes `/api/world`
et WebSocket neutralisé) avec un combat de test injecté. **Aucune écriture
serveur** :

```text
startedBefore=true, seqBefore=36
startedAfter=true,  seqAfter=36
worldPreserved=true (même seed, même humanEmpireId, mêmes 10 planètes)
1440 : overflow 0, axe critical/serious 0, 3D rendue (82 unités, 16 draw calls)
390  : overflow 0, axe critical/serious 0, mouvement réduit → pause
requêtes non-GET vers /api : 0
```

Captures : `out/review-public-combat3d-1440.png` et
`out/review-public-combat3d-390.png`. Détail : `out/review-public-combat3d.json`.

## Ce qui n'est pas prouvé

- **60 fps à 500 unités et 30 fps à 1 000** : non prouvé ici. Le VPS n'a pas
  de GPU ; SwiftShader mesure 23 et 17 fps médians. La méthode pour trancher est
  fournie.
- **Coques/boucliers par exemplaire** : le journal ne dit pas quel exemplaire
  est touché. La visionneuse répartit les dégâts de façon déterministe pour
  l'affichage ; les effectifs vivants et les pertes, eux, sont exacts et
  comparés à `replayCombatJournal`. Voir D82/Q48.
- **Assets 3D** : aucun GLB ni texture ; escadrons, lasers, boucliers et
  explosions sont procéduraux. Les modèles low-poly restent pour une passe
  graphique ultérieure.
- **Sélection canvas** : implémentée et utilisée ; l'E2E privilégie la liste
  accessible, plus stable que des coordonnées pixel.

## Ce qui reste ouvert (hors sprint)

- Mesure 60/30 fps sur GPU réel.
- Modèles/animations 3D, LLM (phase 9), rétention (phase 10).
- Q46/Q47 restent des hypothèses D81, pas des règles officielles.

## Fichiers principaux

```text
apps/web/src/combat3d/reel.ts          rejeu pur du journal (aucune mutation)
apps/web/src/combat3d/layout.ts        silhouettes depuis le catalogue
apps/web/src/combat3d/CombatScene.tsx  renderer three.js, effets, contrôles, analyse
apps/web/src/screens/Reports.tsx       bouton « Rejouer en 3D », repli 2D
apps/web/src/components/CombatViewer.tsx visionneuse 2D conservée et focusable
apps/web/test/combat3d-reel.test.ts    8 tests de synchronisation et troncature
apps/web/test/combat3d-dispose.test.ts 2 tests de libération WebGL
apps/web/test/combat3d-layout.test.ts  2 tests de catégories/formation
apps/web/e2e/combat3d.spec.ts          4 E2E (lecture, analyse, mobilité, axe)
scripts/verify-combat3d.ts             fps, draw calls, montages, JSON
docs/RAPPORT-SPRINT-8.md               rapport complet
docs/DECISIONS.md                      D82 (présentation du combat 3D)
docs/QUESTIONS.md                      Q48 (exemplaire exact non journalisé)
```
