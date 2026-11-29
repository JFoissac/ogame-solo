# Rapport Sprint 5 — combat et lunes

29/11/2026. Phase 3 du DEV-PLAN, contrats B5 et B6. Base : HEAD `5c806d7`,
monde de Donwar `started=false`, `seq=28`, sauvegarde
`world.sqlite.bak-20261129-215804-323`.

## 1. Moteur de combat

`packages/sim/src/combat.ts` conservait déjà le modèle de MECANIQUES §7
(6 rounds, ciblage pondéré déterministe, boucliers remis à fond par round,
coque persistante, explosion sous 70 %, tirs rapides). Le Sprint 5 le complète
et le verrouille :

- table de tirs rapides **exhaustive** comparée à MECANIQUES §7.3, y compris
  toutes les cibles de l'Étoile de la mort, du Bombardier, du Destructeur, du
  Reaper et du Pathfinder ;
- borne de chaîne `MAX_CHAIN_SHOTS = 1 000` par volée et borne globale
  `MAX_TOTAL_SHOTS = 1 000 000` : la terminaison est prouvée par construction,
  pas seulement observée ;
- combat de référence : 1 croiseur vs 2 lance-missiles + 1 laser lourd →
  attaquant, 3 rounds, 11 tirs, 1 lance-missiles perdu après reconstruction.

Aucune valeur d'équilibrage n'a été modifiée : les hashes décennaux et les
compteurs de combats (2 570 / 2 414 sur 10 ans) sont identiques à l'avant-sprint.

## 2. Journal de combat (B6)

Chaque tir produit un `CombatEvent` :

```text
round, side, shooter, target, attack,
shieldAbsorbed, hullDamage, killed, exploded, rapid
```

Le journal contient aussi les effectifs initiaux, les défenses reconstruites,
le nombre total de tirs, le vainqueur et les rounds. Il est collecté sans
consommer de RNG : le résultat du combat est bit pour bit identique avec ou sans
journal.

Bornes : `MAX_JOURNAL_EVENTS = 6 000` événements par combat ; au-delà,
`truncated = true` et le rejeu est refusé explicitement. Le monde conserve les
20 derniers journaux de combats **du joueur** seulement ; un combat IA n'écrit
pas de journal. Ce choix garde le snapshot serveur petit et réserve la
visionneuse aux combats observables par Donwar.

Rejeu : `replayCombatJournal` reconstruit les survivants depuis les événements
« killed » et les effectifs initiaux ; `combatOutcomeHash` compare le rejeu au
résultat. Preuves :

- `combat-journal.test.ts` : 10 000 combats aléatoires, journal complet, rejeu
  au même hash ; journal tronqué refusé ;
- `pnpm verify:combat` : référence OK, 10 000 batailles OK, 0 divergence,
  0 tronqué, 2,2 s ;
- `pnpm sim --battle` : même harnais depuis le CLI.

## 3. Lunes

`packages/sim/src/moon.ts` implémente :

- **apparition** : `min(débris / 100 000, 20) %`, une seule lune par coordonnée,
  flux RNG dédié `deriveRng(seed, 700 + planetId, combatId)` ;
- **taille** : 2 000–8 944 km, plancher 8 366 km si la chance vaut 20 % ;
- **champs** : `max(1, floor(diamètre / 100))`, base lunaire +3/niveau (en occupe
  1), vérifié par `totalFields` ;
- **phalange** : niveau ≥ 1, portée `L² − 1` systèmes, 5 000 deutérium par scan,
  rapport borné à 50, flottes en vol dont l'origine ou la cible est à portée ;
- **porte spatiale** : niveau ≥ 1 sur les deux lunes, même propriétaire, saut
  instantané, recharge d'une heure sur les deux ;
- **destruction** : `min(100, round((100 − √diamètre) × √étoiles))`, après une
  attaque gagnante avec au moins une étoile de la mort survivante. Les flottes
  en vol sont redirigées vers la planète parente, les flottes stationnées sont
  détruites avec la lune, aucun événement de file ne pointe une lune disparue.

Les lunes ne comptent pas comme colonies et restent invisible à l'IA
(`empirePlanets` filtre `isMoon`), pour ne pas casser l'équilibrage ni les
critères décennaux. Le joueur les voit via `world.planets` et l'écran Lune.

Hypothèses non officielles : D69–D71, Q41–Q42.

## 4. Butin, débris, défenses

Le butin suit MECANIQUES §7.4 (1/3 métal, moitié du reste en cristal, puis
deutérium, compléments métal/cristal), plafonné à 50 % de chaque ressource et à
la soute réelle des survivants. Les débris valent 30 % métal et 30 % cristal du
coût des vaisseaux détruits, jamais pour les défenses ni le deutérium. Les
défenses détruites sont reconstruites à 70 % par unité, tirage après le combat.
Le journal ne modifie aucun de ces calculs ; ses destructions sont la source du
rejeu.

## 5. Sauvegarde v5

`World.saveVersion = 5`. Nouveaux champs : `combatJournals`, `phalanxReports`,
`moonDiameter`, `jumpGateReadyAt`, `moonsCreated`, `moonsDestroyed`.
`migrateWorld` accepte v2, v3, v4 et v5 sans perte ; l'enveloppe cliente accepte
2..5. `hashWorld` inclut les champs qui influencent le futur (lunes, portes,
scans) et exclut `combatJournals` comme le journal narratif. Preuves :
`migrate.test.ts` (v2, v3, v4 → v5, stabilité après re-sérialisation, versions
inconnues refusées) et `store.test.ts` (enveloppe v4 acceptée et migrée).

## 6. UI

- **Écran Lune** (route `moon`, chargée en chunk) : sélection de lune, base
  lunaire, phalange avec coût et rapport, porte spatiale avec destination,
  vaisseaux, recharge. Boutons désactivés avec raison, aucun bouton mort.
- **Missions vers/depuis une lune** : le sélecteur de planète inclut les lunes,
  marquées « (lune) » ; `launchFleet` accepte une origine ou une cible lunaire.
- **Visionneuse** : `CombatViewer` en chunk séparé (1,23 Ko gzip), résumé par
  round (tirs, destructions, explosions, bouclier, coque) et liste tir par tir
  bornée à 250 événements par round, avec statut « rejeu identique ».
- **Glossaire** : lune, base lunaire, phalange, porte spatiale, destruction de
  lune, journal de combat.
- **Déblocage** : Lune apparaît après la première lune, sans toucher aux seuils
  UX-3 (Q39).
- **Base JS** : 127,99 Ko gzip. Reports, Fleet, Galaxy, Diplomacy, Settings,
  Moon et CombatViewer sont chargés à la navigation ; l'accueil reste léger.

## 7. Harnais et preuves

| Preuve | Résultat |
|---|---|
| 10 000 batailles seedées | 0 crash, 0 boucle, 0 divergence de rejeu |
| Combat de référence | attaquant, 3 rounds, 11 tirs |
| 30 jours avec lunes | 2 runs, hash `f4b426cac031d776`, 0 slot perdu, 0 événement orphelin |
| Migration v2/v3/v4 → v5 | aucune planète, file, flotte ou recherche perdue |
| `pnpm verify` | 296 tests / 34 fichiers |
| `pnpm verify:long` | 18/18 |
| `pnpm verify:decade` | PASS, 2 570 / 2 414 combats, deltas directeur inchangés |
| `pnpm bench` | 4 697 ms pour 365 j / 10 empires |
| `pnpm test:e2e` | 9 passés, 2 captures ignorées |
| `pnpm test:e2e:server` | 3/3 |

## 8. Déploiement

Déploiement dans `/opt/apps/ogame-solo` le 29/11/2026 à 23:47 UTC :

1. `started=false`, `seq=28`, `saveVersion=4` vérifié sur `/api/world`.
2. Conteneur arrêté proprement, WAL checkpointé, sauvegarde
   `data/world.sqlite.bak-20261129-234731` (471 040 octets) avant toute écriture.
3. `rsync` du dépôt hors `data/`, `.env*`, `out/`, `node_modules/`, `.git`
   (sans `--delete`, pour ne pas toucher aux fichiers d'exploitation voisins).
4. `docker compose build && docker compose up -d`.
5. Migration v4 → v5 au démarrage : `/api/world` répond 200 en `saveVersion=5`,
   `started=false`, `seq=28`, hash `905df6277f1b6b1b`.
6. Bundle servi = dernier build (`assets/index-DyFItVvl.js` dans le HTML,
   identique à la sortie Docker), conteneur `healthy`.

Captures sur la version déployée (`out/preuves-sprint5`) : accueil, tableau de
bord, bâtiments, recherche et empire en 1440 px et 390 px. Aucun débordement
(`scrollWidth === innerWidth` partout) ; axe sans violation
critical/serious sur les dix captures.

La capture a créé une partie temporaire (`started=true`, `seq=29`) pour voir les
écrans de jeu. Le monde a ensuite été remis à zéro **une seule fois** via
`POST /api/replace`, qui a écrit sa propre sauvegarde
`world.sqlite.bak-20261129-225146-880` : retour à `started=false`, `seq=30`,
`saveVersion=5`. Donwar retrouve l'accueil, les quatre menus et le tutoriel.
Aucune partie jouée n'a été écrasée : le contrôle `started=false` a été fait
avant la capture et avant la remise à zéro.

## 9. Limites assumées

- Les formules de taille, champs, destruction de lune ne sont pas officielles
  (Q41/Q42). Elles sont déterministes et testées, pas présentées comme OGame.
- La visionneuse est textuelle, pas 3D (phase 8 hors périmètre).
- Le journal est réservé aux combats du joueur ; un combat IA ne peut pas être
  ouvert dans la visionneuse.
- Un combat de plus de 6 000 tirs n'est pas rejouable (marqué tronqué), mais son
  résultat agrégé reste exact.
