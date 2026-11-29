# Rapport — Sprint 4 : univers et flottes

Date : 29/11/2026. Base : UX B0 (`3fef920`) sur la revue Sprint 3 (`62be649`).
Périmètre : rappel, stationnement, recyclage, expédition, rapports structurés, UI
Flotte, slots. Hors périmètre respecté : lunes, phalange, carte 3D, LLM, nouveau serveur,
déploiement, refonte UI.

## Verdict

Les sept contrats du Sprint 4 sont livrés et prouvés. La boucle de flotte est complète
hors lune : composer, transporter, attaquer, espionner, stationner, recycler, explorer,
rappeler, lire un rapport. Aucune fuite de slot ni événement orphelin sur 30 jours de
missions. Le carburant est débité au départ et remboursé une seule fois au rappel, pour la
portion non parcourue.

`pnpm bench` repasse sous la cible : **4 492 ms** (365 j / 10 empires) après le cache
d'économie D66, sans changer aucun hash. `pnpm verify:decade` passe aussi.

## Règles livrées (détail DECISIONS)

### Rappel (D60)

- `progression = (t − departAt) / (arriveAt − departAt)`.
- Remboursement `floor(fuelMilli × (arriveAt − t) / (arriveAt − departAt))`, crédité à
  l'origine, clampé au stockage.
- Retour `returnAt = t + (t − departAt)`.
- `fuelRefunded` empêche un second remboursement ; un rappel d'une flotte déjà en retour
  est refusé ; un rappel à l'arrivée est refusé.
- Flotte stationnée : retour sans remboursement.
- Le slot n'est libéré qu'à l'arrivée du retour.

**Contradiction documentée** : `MECANIQUES-OGAME.md` §8.3–8.4 dit que le carburant est
perdu au rappel. Le contrat de sprint impose le remboursement de la portion non
parcourue ; il fait foi (Q35).

### Stationnement (D61)

- Cible : planète du joueur ou d'un allié (`Relation.state = alliance`).
- `status = 'stationed'`, aucun événement de retour, slot occupé.
- Rappel : retour à l'origine, sans nouveau carburant.
- Refus au départ et revérification à l'arrivée ; rapport `failure` si l'alliance a
  disparu.

### Recyclage (D62)

- Champ de débris par coordonnée dans `World.debrisFields`, alimenté par les combats.
- Mission `recycle` : recycleur requis, champ non vide requis au départ.
- Prélèvement métal puis cristal dans la limite de la soute ; champ réduit ou supprimé.
- Cargaison ramenée, rapport `success`/`nothing`.

### Expédition (D63)

- Position 16 uniquement, `targetPlanetId = null`.
- Flux RNG `deriveRng(seed, 600 + empireId, fleetId)`.
- 40 % ressources (20–80 % de la soute, 50/30/20), 30 % vaisseaux (1–3), 30 % rien.
- Hypothèse de simulation `TODO(source)` (Q36), pas une règle OGame.

### Rapports (D64)

- `MissionReport` : id, instant, empire, flotte, mission (`recall` inclus), origine,
  coordonnée, issue, titre, texte, ressources, vaisseaux perdus/gagnés.
- 500 derniers, sérialisés et hashés.
- Onglet **Missions** dans Rapports : icône de mission, date, coordonnée, issue,
  ressources, détail des vaisseaux.

### Slots

- `1 + Ordinateur` (D23), une flotte en vol, en retour ou stationnée compte jusqu'à sa
  suppression à l'arrivée du retour.
- Test : `activeFleetCount <= fleetSlots` à chaque jour de 30 jours de missions, puis
  `activeFleetCount = 0` et aucun événement `fleetArrive`/`fleetReturn` orphelin.

## Preuves

| Commande / test | Résultat |
|---|---|
| `pnpm verify` | 260 tests / 29 fichiers, 0 échec |
| `pnpm build` | JS 128,98 Ko gzip, CSS 4,95 Ko gzip |
| `pnpm bench` | médiane 4 492 ms, hash `4ae144d72e5514fb` |
| `pnpm verify:long` | 18/18 identiques |
| `pnpm verify:decade` | PASS, `a0883d6a681412ae` / `189fef807ede4e4c`, 57 646 / 57 961 ms |
| `pnpm test:e2e` | 11/11 + 2 captures ignorées |
| `pnpm test:e2e:server` | 1/1 |
| `missions.test.ts` | 10 tests : rappel aux bornes, remboursement une fois, stationnement + slot, recyclage borné, expédition, simulation 30 j |
| `http.test.ts` | protocole accepte `recallFleet` et `expedition` ; `recallFleet` inconnu → `FLEET` |
| `missions.spec.ts` | boutons des 7 missions, expédition, rappel, recyclage, stationnement, rapports |
| Migration | v2/v3 → v4, flottes sans `fuelRefunded`/`stationedAt` complétées |

Captures après refonte : `out/preuves-ux/apres/` (1440 px et 390 px) pour Accueil,
Tableau de bord, Empire, Bâtiments, Recherche, Chantier, Flotte, Rapports. Les captures
« avant » sont dans `out/preuves-ux/avant/`.

## Détails d'implémentation

- `packages/sim/src/flight.ts` : validation des missions, `recallFleet`, helpers
  `findDebrisField`/`addDebris`/`recordMission`, branches d'arrivée et rapports.
- `packages/sim/src/types.ts` : `Mission`, `FleetStatus`, `Fleet.fuelRefunded`,
  `Fleet.stationedAt`, `DebrisField`, `MissionReport`, `World.nextReportId`,
  `World.debrisFields`, `World.missionReports`.
- `packages/sim/src/migrate.ts` : v2/v3 → v4, champs flotte, listes vides.
- `packages/sim/src/economy.ts` : cache d'économie par planète, clé complète, hors hash.
- `packages/sim/src/commands.ts` et `apps/server/src/protocol.ts` : commande
  `recallFleet`, missions étendues.
- `apps/web/src/screens/Fleet.tsx` : sept missions illustrées, cibles par type, rappel.
- `apps/web/src/screens/Reports.tsx` : onglet Missions.
- `apps/web/src/session/previews.ts` : aperçus des nouvelles missions.

## Hashes et schéma

Le passage à `saveVersion: 4` change les hashes par le schéma, pas par le comportement :

| Run | Avant Sprint 4 | Après Sprint 4 |
|---|---|---|
| 30 j / 10 empires | `c3a8e0036cfe44ff` | `606e430e80c3adfa` |
| 90 j / 10 empires | `baaa1b3ba1555b1f` | `f25914ca625963ae` |
| 365 j / 10 empires | `858e6eedfc40d4e1` | `4ae144d72e5514fb` |
| 10 ans graine 7 | `3e4e9c14dc73eb18` | `a0883d6a681412ae` |
| 10 ans graine 42 | `66f7c9224afb6106` | `189fef807ede4e4c` |

Les métriques de monde sont identiques : 166 combats, 5 627 vaisseaux détruits,
22 colonies, 55 guerres sur 365 jours (graine 42). Les hashes 30/90/365 et le scénario
7 jours ont été réépinglés après vérification de ce diff de schéma uniquement.

## Limites et dette

- Aucune lune, phalange, porte spatiale ni destruction de lune : phase 3.
- Les probabilités d'expédition et la durée de vie des débris sont des hypothèses
  (`TODO(source)`, Q36/Q38).
- Le stationnement allié dépend des alliances IA ; le joueur ne peut pas encore former
  d'alliance (B4), donc en pratique il stationne surtout chez lui.
- Le rapport d'espionnage donne des compteurs, pas le détail par type d'unité ni les
  ressources filtrées par brouillard (B3/B15).
- La marge du build sous 130 Ko gzip est faible (1 Ko) : toute nouvelle UI doit être
  mesurée.
- Pas de déploiement, pas de TLS, pas de test Docker relancé pour ne pas toucher la
  production.

## Prochain sprint

Phase 3 (lunes, phalange) ou poursuite du backlog UI/brouillard, après accord explicite.
Rien n'est commencé ici.
