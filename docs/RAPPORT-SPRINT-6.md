# Rapport Sprint 6 — brouillard joueur, espionnage détaillé et diplomatie

30/11/2026. Base de départ : HEAD `186d6dc`. Contrats B15, B3, B4 et sauvegarde
v6. Production : `https://ogame.169-58-117-253.sslip.io`, conteneur
`ogame-solo-game-1`, monde de Donwar `started=false` avant et après les tests.

## 1. Revue indépendante du Sprint 5

Le détail et les preuves sont dans `docs/REVIEW-SPRINT-5.md`. Résumé :

- **E2E rouge** : l'assertion de progression du tutoriel comparait deux
  `aria-valuenow` arrondis et échouait de façon reproductible. Le test sonde
  maintenant la largeur décimale de la barre (`expect.poll`) ; `pnpm test:e2e`
  est vert.
- **Bench hors cible** : médiane 5 831 ms puis 5 599 ms sur le VPS, malgré le
  4 626 ms annoncé. Cause : clés de chaîne reconstruites dans `buildingCost`,
  `researchCost` et `economyKey`. Correctif : mémoïsation par `WeakMap` et
  comparaison champ par champ. Hash inchangé (`a34a4df4dfdd3b38` avant v6),
  médiane descendue à **3 046 ms** après le sprint.
- **`humanEmpireId` non hashé** malgré D27 : ajouté au hash lorsqu'il n'est pas
  `null`, pour ne pas modifier les runs 100 % IA. Test ajouté ; hash épinglé du
  scénario 7 jours mis à jour avec preuve.
- **Pertes de lune** : une flotte stationnée détruite avec la lune n'était pas
  comptée dans `shipsLost`. Corrigé et testé.

## 2. Brouillard joueur (B15)

`packages/sim/src/espionage.ts` expose :

- `captureEspionage(planet, fleetId, at)` : capture statique au moment du scan ;
- `playerObservationForPlanet(world, joueur, planetId)` et
  `playerObservationForCoord` : dernier rapport d'espionnage du joueur, avec
  `ageMs` ;
- `sumShips`, `sumDefenses`, `espionageSourceLabel`.

Garanties testées dans `packages/sim/test/espionage.test.ts` :

1. une planète jamais observée renvoie `null` : ni flotte, ni défenses, ni
   ressources ;
2. l'intel d'une IA (`empire.intel`) remplie à la main n'alimente jamais le
   brouillard joueur ;
3. appeler la projection ne change pas `hashWorld` ;
4. une sonde crée un rapport daté, structuré, rejoué à l'identique (même graine,
   même JSON), sans champ de flotte future ;
5. une seconde sonde met à jour l'observation et son âge vieillit.

L'écran Galaxie affiche « Jamais observée » pour une planète étrangère non
scannée, puis le nombre de vaisseaux/défenses, les ressources et l'âge observés.
Les planètes du joueur, ses flottes en vol et les rapports de phalange restent
visibles. Le brouillard est une couche de présentation : il ne modifie ni l'état
ni le hash et n'entre dans aucune décision de simulation.

## 3. Espionnage détaillé (B3)

`EspionageDetail` (v6) contient `planetId`, `ownerId`, coordonnée, `observedAt`,
`source: 'espionage'`, `fleetId`, les vaisseaux et défenses non nuls par type, et
les ressources en milli-unités. `recordMission` accepte ce champ optionnel ; les
anciens rapports restent lisibles.

Le rapport est figé : aucun mouvement futur, aucune flotte en vol, aucune
estimation. L'UI de l'onglet Missions affiche une carte dédiée avec :

- source, date de jeu et âge ;
- listes « Vaisseaux observés » et « Défenses observées » par type ;
- ressources observées ;
- mention explicite qu'aucun mouvement futur n'est révélé.

Aucun bouton mort : la carte est informative et les actions restent dans Flotte.
E2E `espionage.spec.ts` : avant le scan, la galaxie affiche « Jamais observée » ;
après la sonde, elle affiche les vaisseaux observés, puis le rapport détaillé
liste Chasseur léger et Lance-missiles.

## 4. Diplomatie joueur (B4)

`packages/sim/src/playerDiplomacy.ts` :

- `declareWar` : guerre immédiate, score −50, statistiques, journal, jalon,
  trahison si un pacte existait ;
- `proposePeace` / `proposeAlliance` : évaluation immédiate par l'IA, puis
  `accepted` ou `refused` avec une raison ;
- `respondProposal` : acceptation ou refus d'une proposition d'IA `pending` ;
- `offerProposal` : une IA propose la paix ou l'alliance au joueur au lieu de
  signer automatiquement ;
- `pendingProposalsFor` : liste des propositions reçues, pour l'écran.

`evaluateProposal` est pure : score, rancune, état, mémoire `betrayal`,
puissance publique et distance. Aucun LLM, aucun aléatoire. Seuils en D75/Q44,
hypothèses nommées, pas des règles OGame.

`packages/sim/src/ai/diplomacy.ts` change uniquement le cas où l'autre empire est
le joueur : une paix ou une alliance qui le concerne devient une proposition.
Le monde 100 % IA (décennie, bench) n'est pas modifié : 2 570 / 2 414 combats et
deltas directeur identiques.

L'écran Diplomatie n'est plus en lecture seule. Il affiche :

- les propositions reçues avec « Accepter » et « Refuser » ;
- pour chaque empire, la relation, la proposition (en attente / pacte / refusée
  avec raison), le score, la rancune, la puissance, la distance ;
- les actions applicables seulement : déclarer la guerre, proposer la paix,
  proposer une alliance.

`diplomacy.test.ts` couvre : guerre, paix acceptée, paix refusée, alliance
acceptée, alliance refusée, proposition d'IA acceptée/refusée, et déterminisme
(même graine + mêmes commandes = même hash). E2E `diplomacy.spec.ts` couvre les
quatre actions et les trois états lisibles.

## 5. Sauvegarde v6 et migration

`World.saveVersion = 6`.

- Chaque `Relation` gagne `proposal: DiplomaticProposal | null`.
- `MissionReport.espionage?` est optionnel ; les anciens rapports ne sont pas
  réécrits.
- `migrateWorld` accepte 2, 3, 4, 5 et 6 ; v5 → v6 initialise les propositions
  nulles et conserve planètes, flottes, files, recherches, relations, combats et
  rapports.
- `validateWorldV6` refuse un monde incohérent : ids uniques, propriétaires et
  coordonnées existants, relations complètes, propositions valides, rapports
  datés, champs de lune valides.
- L'enveloppe cliente accepte 2..6.

Preuve sur un **monde v5 réel** : `GET /api/world` avant déploiement renvoyait
`saveVersion=5, seq=30, started=false, 10 planètes`. `migrateWorld` a produit
`saveVersion=6` avec les mêmes 10 planètes, le même `nextEntityId`, 0 perte.
Un test unitaire v5 contient un rapport de mission et vérifie qu'il survit.
Un test refuse une v6 avec planète dupliquée.

## 6. UI, accessibilité et budget

La refonte UX-3 est conservée : tutoriel 10 étapes, déblocage progressif,
glossaire, favicon, quatre menus au départ. Nouvelles entrées de glossaire :
brouillard, observation, rapport d'espionnage, proposition diplomatique, guerre ;
l'alliance est mise à jour pour le joueur.

Pour tenir le budget après l'ajout du code, `Empire`, `Buildings`, `Research` et
`Shipyard` sont chargés à la navigation, comme `Fleet`, `Galaxy`, `Moon`,
`Reports`, `Diplomacy`, `Settings` et `CombatViewer`.

Build final :

```text
dist/assets/index-CbtOPV-g.js       436,27 kB │ gzip: 129,63 kB
dist/assets/Galaxy-BSDffzU2.js        4,73 kB │ gzip:   1,88 kB
dist/assets/Diplomacy-DlTleRMA.js     4,60 kB │ gzip:   1,55 kB
dist/assets/Reports-C4Lp3Cea.js      10,85 kB │ gzip:   3,06 kB
dist/assets/CombatViewer-CIPoL3GC.js  2,83 kB │ gzip:   1,23 kB
```

`pnpm test:e2e` vérifie en plus que les **11 écrans** débloqués ne débordent pas
en 390 px (`mobile.spec.ts`). `a11y.spec.ts` passe les 10 écrans à 1440 px et
l'accueil/tutoriel sans violation critical/serious.

## 7. Portes finales mesurees

| Commande | Résultat réel |
|---|---|
| `pnpm verify` | 314 tests / 37 fichiers, vert |
| `pnpm build` | base 129,63 Ko gzip (< 130 Ko), CSS 5,23 Ko |
| `pnpm bench` | médiane **3 046 ms** (`4403, 3046, 3042`), hash `9070083d1486b1a1` |
| `pnpm verify:long` | 18/18 identiques (`b462fc24f716e830`, `9070083d1486b1a1`, `14c0f681bcc31da5`, `26f0463d89d01c99`, `64f6e2d62a26e2c2`, `decc677bd3cbb5cf`) |
| `pnpm verify:decade` | PASS, graine 7 `c82c7d91d160fda5` 44 564 ms, graine 42 `ed738fca3febb10e` 36 533 ms, 2 570 / 2 414 combats, A/B −276 / +160 |
| `pnpm verify:combat` | réf. attaquant 3 rounds 11 tirs, 10 000 OK, 0 tronqué, 2 009 ms |
| `pnpm verify:moons` | PASS, hash `7a66bb523a19e436`, 3 combats, 5 lunes, 0 slot perdu |
| `pnpm test:e2e` | **12 passés, 2 ignorés** (captures hors `SCREENSHOTS`) |
| `pnpm test:e2e:server` | **3/3** |

Les hashes de décennie et de moons changent par rapport au Sprint 5 uniquement
à cause du schéma (`saveVersion=6`, `proposal` null) et du hash de
`humanEmpireId` ; les compteurs de combats, deltas directeur et invariants de
lune sont identiques.

## 8. Déploiement et preuves publiques

Monde de Donwar vérifié avant toute action : `started=false`, `seq=30`,
`saveVersion=5`. Sauvegarde à froid `data/world.sqlite.bak-20261130-005845`
(471 040 octets) après `docker compose stop game` et checkpoint WAL. Puis
`rsync` du dépôt hors `data/`, `.env*`, `out/`, `node_modules/`, `.git`, builds
locaux ; `docker compose build && docker compose up -d`.

Après démarrage :

```text
/api/health -> {"ok":true,"seq":30,"version":"0.1.0"}
/api/world  -> saveVersion=6, seq=30, started=false, 10 planètes,
               relation["1"].proposal = null
bundle      -> /assets/index-BKE1QJop.js, chunks Galaxy-Cgvc-ZHg.js,
               Diplomacy-Wjidshlw.js, Reports-C-UEpRy2.js
```

Les chunks servis par l'URL publique contiennent bien « Jamais observée »,
« Déclarer la guerre » et « Rapport figé au moment du scan ». Le conteneur est
`healthy`.

### Captures et tests sur l'URL publique

Un navigateur Playwright s'est connecté à l'URL publique, a créé une partie
temporaire **uniquement parce que `started=false`**, puis a capturé :

- accueil 1440 et 390 ;
- Tableau de bord, Empire, Bâtiments, Recherche en 1440 et 390.

Résultats : **10 captures**, `scrollWidth === innerWidth` partout, **axe 0
violation critical/serious**, tutoriel visible, navigation limitée aux quatre
menus de départ (`Tableau de bord`, `Empire`, `Bâtiments`, `Recherche`, + Aide).
Les écrans avancés (Galaxie, Rapports, Diplomatie, Lune) ne sont pas
atteignables sans jouer la partie ; ils sont capturés en 1440 et 390 sur le
**même build**, en local avec `grantFullUnlocks` (`out/preuves-ux/sprint6`,
24 captures), et couverts par l'E2E mobile/axe.

Après les captures, `POST /api/replace` a remis le monde à zéro avec sa propre
sauvegarde `world.sqlite.bak-20261130-000639-384`. Vérification finale :
`started=false`, `seq=32`, `saveVersion=6`, 10 planètes, `seed=42`. Aucune partie
jouée n'a été écrasée ; le contrôle `started=false` a été refait avant la remise
à zéro.

## 9. Limites assumées

- Le brouillard est une **couche de présentation** : le snapshot serveur reste
  complet et autoritaire. L'UI n'affiche que les observations du joueur, mais un
  client modifié pourrait lire des champs présents dans le snapshot. Une
  réduction côté serveur serait un chantier séparé.
- Seules les sondes créent une observation joueur ; une attaque ou une phalange
  ne lève pas le brouillard (Q45).
- Les seuils diplomatiques, l'expiration des observations et le délai de 7 jours
  après un refus sont des hypothèses nommées (D73/D75, Q44/Q45), pas des règles
  OGame.
- Aucun message généré par LLM : la phase 9 reste hors périmètre.
- Aucune 3D : la visionneuse de combat reste textuelle et les écrans avancés
  sont des menus.
- Les hashes décennaux et de lunes ont changé de valeur à cause du schéma v6 ;
  leur stabilité interne (deux runs identiques) et les compteurs restent prouvés.

## 10. Fichiers principaux

```text
packages/sim/src/espionage.ts          capture, projection de brouillard
packages/sim/src/playerDiplomacy.ts    guerre, paix, alliance, propositions
packages/sim/src/ai/diplomacy.ts       propositions IA → joueur
packages/sim/src/migrate.ts            migration v6 + validateWorldV6
packages/sim/src/hash.ts               humanEmpireId hashé si non nul
packages/sim/src/formulas.ts           mémoïsation des coûts
packages/sim/src/economy.ts            comparaison d'entrées sans clé de chaîne
packages/sim/src/moon.ts               pertes des flottes stationnées
apps/web/src/screens/Galaxy.tsx        brouillard et âge d'observation
apps/web/src/screens/Reports.tsx       rapport d'espionnage détaillé
apps/web/src/screens/Diplomacy.tsx     actions et états diplomatiques
apps/web/e2e/espionage.spec.ts         E2E espionnage
apps/web/e2e/diplomacy.spec.ts         E2E diplomatie
apps/web/e2e/mobile.spec.ts            11 écrans en 390 px sans débordement
docs/REVIEW-SPRINT-5.md                revue et correctifs
```
