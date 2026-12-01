# Audit — boucle de jeu et autorité du temps

Document d'audit du 1er décembre 2026. Référence : branche `patch-pre-playtest`, commit `dd39030`. Toutes les valeurs et tous les ordres décrits ici ont été relus dans le code et, pour les chiffres, recalculés en exécutant le moteur (`tsx`), pas recopiés d'un rapport de sprint.

## 1. Où est la vérité

| Sujet | Fichier |
|---|---|
| Moteur, file d'événements | `packages/sim/src/engine.ts`, `events.ts` |
| Accrual des ressources | `packages/sim/src/economy.ts` |
| Formules (coûts, temps, mines) | `packages/sim/src/formulas.ts`, `math.ts` |
| Commandes joueur | `packages/sim/src/commands.ts`, `rules.ts`, `flight.ts` |
| Service autoritaire et horloge murale | `apps/server/src/game.ts`, `server.ts` |
| État et valeurs de départ | `packages/sim/src/state.ts` |
| Rétention et boucle quotidienne | `packages/sim/src/retention.ts` |
| Aléas, RNG | `packages/sim/src/rng.ts` (détail dans `AUDIT-ALEAS-COMBAT.md`) |
| Hash et sérialisation | `packages/sim/src/hash.ts`, `canonical.ts` |

Le moteur ne lit jamais l'horloge système. `Date.now()` et `performance.now()` n'existent que dans le service serveur, le CLI et l'UI. Toute date de jeu vient de l'appelant (`advanceTo`).

## 2. Topologie d'exécution

```mermaid
flowchart LR
  B[Navigateur] -->|HTTP /api| S[GameService]
  B <-->|WebSocket /ws| S
  S -->|advanceTo| E[Simulation]
  E --> Q[File d'événements]
  S -->|commit transactionnel| D[(SQLite WAL)]
  E --> H[hashWorld]
```

- **Une seule autorité** : `GameService` (`apps/server/src/game.ts`). Le client ne calcule pas l'état ; il envoie des commandes et affiche un instantané.
- **Un tick par seconde** : `setInterval(..., 1000)` dans `server.ts`. Chaque lecture `/api/world` appelle aussi `tick()`, donc l'état est rattrapé même entre deux ticks.
- **Sauvegarde toutes les 15 s** de temps mural (`SAVE_INTERVAL_MS`), et avant toute commande.
- **Rattrapage au démarrage** : `min((now − updatedAtWallMs) × timeScale, 3 650 jours)` (10 ans). Au-delà de 10 ans d'absence, le temps de jeu s'arrête à 10 ans ; ce n'est pas une perte, c'est le plafond `MAX_CATCHUP_MS`.
- **`GAME_TIME_SCALE`** multiplie le temps mural. En production il vaut `1` ; toute autre valeur est un outil de debug et change l'économie réelle.

## 3. Comment le temps avance

`Simulation.advanceTo(targetMs)` :

1. Refuse un recul du temps.
2. Dépile tous les événements dont `at <= targetMs`, par ordre `(at, seq)`.
3. Pour chacun : fixe `world.nowMs = at`, puis exécute l'effet.
4. Fixe `world.nowMs = targetMs`, puis « settle ».

Le « settle » fait, dans cet ordre :

1. Accrual de **toutes** les planètes jusqu'à `targetMs` (avec bonus de rétention pour les planètes du joueur).
2. `settleRetention` : génère les événements quotidiens manquants, les ordres du jour, les succès.
3. Met à jour la puissance du joueur (`lastPower`, `peakPower`).

Il n'y a **pas de tick global** qui parcourt les planètes chaque seconde : le monde avance d'événement en événement. Un saut de 30 jours et 30 appels quotidiens doivent produire le même état ; c'est testé (`verify-catchup`, `game.test.ts`, `economy`).

## 4. Types d'événements

| Événement | Déclencheur | Cadence |
|---|---|---|
| `buildingDone` | fin de file de bâtiment | à la fin |
| `researchDone` | fin de recherche | à la fin |
| `researchRetry` | tête de file de recherche non finançable | toutes les 60 s |
| `shipyardDone` | fin de chantier | à la fin |
| `fleetArrive` | arrivée d'une flotte | à l'arrivée |
| `fleetReturn` | retour d'une flotte | au retour |
| `aiOps` | décision opérationnelle IA | 2–3 h + jitter |
| `aiStrategy` | posture et puissance perçue | 6–12 h |
| `aiDiplomacy` | guerres, paix, alliances | 6–12 h |
| `director` | relance narrative si stagnation | 7 jours |

L'IA ne décide jamais pour l'empire joueur (`empire.id !== world.humanEmpireId`). Les événements IA se replanifient eux-mêmes après exécution.

## 5. Commandes joueur

`GameService.command(commandId, command, wallNow, baseSeq)` :

1. `tick()` pour rattraper le temps.
2. Si le `commandId` existe déjà, renvoie le résultat mémorisé : la commande est **idempotente**.
3. Refuse `selectPlanet` (local au client) et un `baseSeq` périmé (`STALE_SEQ`).
4. Sauvegarde l'état courant (tick inclus) **avant** de muter.
5. Applique la commande. En cas de refus, recharge l'état depuis SQLite : aucune mutation partielle ne survit.
6. En cas de succès, écrit monde + commande + résultat dans **une transaction**, puis `seq + 1`.

Conséquence : `seq` est strictement croissant, une commande n'est jamais appliquée deux fois, et un client qui rejoue après une coupure réseau ne double pas une construction.

Les commandes couvrent : bâtiment, recherche (dont file de 5), unités, accélération, flotte (7 missions), rappel, phalange, porte spatiale, diplomatie, rétention (cadeau, ordres, décret, pack, événement, nid pirate).

## 6. Boucle quotidienne (rétention)

Frontière du jour métier : **04:00** heure de jeu (`DAY_START_OFFSET_MS`). Une « journée » va de 04:00 à 04:00.

À chaque settle, pour chaque jour traversé, `settleRetention` :

1. Avance `state.day` d'un jour et génère l'événement du jour (déterministe).
2. Si les ordres du jour ne sont pas générés : 3 ordres parmi 8, chacun récompensé par 30 min de production de la capitale (plancher 1 500 / 750 / 250 unités), et bonus 3/3 une fois par jour.
3. Ajoute les entrées de chronique et rafraîchit les succès.

Actions du joueur, toutes idempotentes par jour :

- Cadeau quotidien : production de 30 min + 1 fragment, 10 % de chance d'objet, série et jalons.
- Ordres : progression mesurée depuis la génération, réclamation une fois.
- Décret : un seul actif, 24 h, `production` +10 %, `research` −20 % de durée, `fuel` −20 % de carburant.
- Événement : convoi, réfugiés, tempête de débris, percée, nid pirate, ou journée calme.
- Pack de retour : palier figé au retour, protection et bonus.

Détail des probabilités : `AUDIT-ALEAS-COMBAT.md` §6.

## 7. Boucle de partie (hors rétention)

- **Bâtiment** : une file par planète, un seul ordre actif, coût payé à la mise en file, remboursement à l'annulation.
- **Recherche** : un ordre actif par empire + file de 5, relayée par le serveur (ajout, déplacement, annulation) ; le laboratoire effectif est la somme des laboratoires dont le niveau atteint le minimum requis, limitée à `1 + niveau du Réseau de recherche intergalactique`, sinon le meilleur laboratoire ; la file démarre immédiatement si aucune recherche n’est active, reprend après une annulation dès que la tête est finançable, sinon un seul réessai toutes les 60 s.
- **Chantier** : une file par planète ; vaisseaux et défenses partagent la file, et plusieurs lots du même type peuvent s'empiler.
- **Flotte** : 7 missions (`attack`, `transport`, `colonize`, `espionage`, `station`, `recycle`, `expedition`). Slots = `1 + Ordinateur`. Une flotte stationnée sur une planète du même empire ne consomme pas de slot.
- **Colonisation** : astrophysique requise selon la position (1/4/6/8), limite `floor((astro+1)/2)` colonies, champs et température tirés à l'arrivée.
- **Protection** : un empire IA ignore les cibles protégées ; le joueur est protégé par son pack de retour (`protectionUntil`). Les IA ont une protection de départ de 7 jours.

## 8. Ordre des opérations aux changements de taux

Point critique pour l'audit : quand un bâtiment ou une recherche se termine, le code **accrédite d'abord** chaque planète avec l'ancien taux, **puis** applique le nouveau niveau. Sans cela, le passé serait recalculé avec le nouveau taux et un saut de 30 jours divergerait de 30 appels quotidiens.

Même logique pour les bonus de rétention : `accruePlanetWithRetention` découpe l'intervalle aux bornes exactes du décret et de la balise, et applique le bonus par segment. Un seul saut = des appels répétés.

## 9. Déterminisme et hash

- Arithmétique entière et `BigInt` pour les puissances/racines ; aucune exponentielle flottante dans l'état.
- RNG `mulberry32`, flux dérivés de `(seed, streamId, counter)` : aucun aléa système.
- `hashWorld` sérialise l'état canonique (clés triées). Il **exclut** : le journal narratif, `overflowLost`, la chronique, les titres et les succès (cosmétiques, sans effet futur). Il **inclut** : seed, `nowMs`, compteurs d'ids, RNG, stats, empires, planètes, flottes, file d'événements triée, rétention utile.
- Conséquence : deux runs même graine + mêmes commandes = même hash. Un rejeu de combat utilise `record.seed`, pas le RNG du monde.

## 10. Persistance et pannes

- SQLite en WAL (`apps/server/src/storage.ts`), une transaction par commande.
- Un tick non persisté est sauvegardé avant toute commande ; une commande refusée recharge la base pour ne pas laisser de mutation partielle.
- Au redémarrage, migration de sauvegarde puis rattrapage. La migration v8 normalise les flottes stationnées à domicile (fusion vaisseaux + soute) ; la v9 initialise `ordersBonusDay` à `null` (bonus d'ordres crédité une seule fois par jour, jamais rattrapé rétroactivement). Les deux sont idempotentes.
- Un schéma inconnu ou un catalogue incompatible fait échouer le démarrage explicitement, plutôt que de jouer un état faux.

## 11. Ce qui n'est pas dans la boucle

- Le **LLM** ne bloque jamais le tick : le worker tourne hors tick, ses décisions terminées sont injectées avant le tick, et un échec retombe sur le plan déterministe.
- L'**UI** ne fait aucun calcul autoritaire : la barre de ressources interpole l'affichage à partir du dernier instantané, mais le serveur reste la référence.
- La **3D** ne lit que des journaux de combat ; elle ne modifie pas la simulation.

## 12. Contrôles rapides

```bash
pnpm test            # moteur + UI
pnpm verify          # typecheck + lint + tests
pnpm verify:long     # rattrapage découpé, 18/18
pnpm verify:decade   # 10 ans, graines 7 et 42
pnpm bench           # médiane du moteur, hash stable
```

Voir `AUDIT-CONTROLES.md` pour la liste des invariants et des scénarios à rejouer.
