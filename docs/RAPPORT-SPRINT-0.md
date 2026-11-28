# Rapport de Sprint 0 — simulation headless

Date : 28/11/2026. Commit de référence : voir `git log` (Sprint 0 + correctifs de revue).

## Verdict

**Porte Sprint 0 franchie après correction des bloquants de revue.** Le monde headless tourne 365 jours, 10 empires, en ~4,0 s (simulation seule) et produit des histoires mesurables. 149 tests verts, typecheck et lint verts, déterminisme prouvé par hash et rattrapage additif prouvé sur 18 combinaisons graine/empires/découpage.

## Preuves chiffrées

| Preuve | Commande | Résultat |
|---|---|---|
| Tests | `pnpm test` | 12 fichiers, **149 tests** passés |
| Types | `pnpm typecheck` | 0 erreur, zéro `any` implicite |
| Lint | `pnpm lint` | 0 erreur |
| 365 j / 10 empires | `pnpm sim --seed 42 --days 365 --empires 10 --out out/run-42.json` | **4,0 s** de simulation, 1 575 combats, 14 101 vaisseaux détruits, **22 colonies**, 56 guerres, 123,6 M ressources créditées, 0 erreur IA |
| Même graine | deux CLI + `cmp` | JSON **identiques au byte**, hash `6767a2edc04d8061` |
| Graine différente | `--seed 7` | hash et histoires différents |
| Rattrapage | `out/verify-catchup-multi.ts` | **18/18** : 3 graines × 6/10 empires × 365 j × {journalier, un saut, morceaux irréguliers} |
| Fusion | test `rules-extra` | 10 jours fusion : saut = journalier |
| Hash doré | test `report` + `determinism` | 30 j `3cb2f5a40a3b2e48`, 90 j `5905876b84d9c69f`, 365 j `6767a2edc04d8061` |
| 10 ans | `pnpm sim --seed 7 --days 3650 --empires 10` | 43 s, 810 guerres, 22 colonies, 0 erreur IA — saturation économique visible |

Lecture du journal 365 j : raiders en tête (Consortium de Véga 7,2 M de puissance, 40,9 M razziés), empires mineurs/bâtisseurs riches mais sans flotte, 22 colonies fondées, défenses détruites, déficits énergétiques critiques finaux = 0. Le monde n'est plus plat.

## Écarts et décisions

- Aucune conquête de planète (OGame ne le permet pas) : le rapport expose les colonies fondées, `planetsChangedHands: []` et une note explicite. `docs/QUESTIONS.md` Q9, `DECISIONS.md` D13/D21.
- IA du Sprint 0 **omnisciente**, sans directeur ni logistique : assumé et documenté (D25, Q22/Q24). La phase 4 du DEV-PLAN les prévoit.
- `overflowLost` (production jetée au plafond) est un compteur de diagnostic hors hash : son découpage dépend des instants d'appel (D22).
- Les paramètres d'IA (seuils de raid, cadences, cibles de recherche) sont des hypothèses de simulation, pas des règles OGame (D19).

## Findings de revue

Revue core : 1 bloquant, 10 majeurs, 11 mineurs. Revue IA/combat : 5 bloquants, 13 majeurs, 12 mineurs.

Corrigés :

- **B1 fusion** : découpage analytique à l'épuisement du deutérium, test de rattrapage fusion.
- **B1 IA économie bloquée** : priorité solaire en déficit, réserve de métal pour le prochain bâtiment, arrêt de la famine de recherche ; 22 colonies et 0 déficit critique en 365 j.
- **B2 butin détruit** : butin compté au retour après clamp, `lootCredited` par combat, `overflowLost` exposé.
- **B3 porte faussement verte** : critères durs (colonies, guerres, combats, pertes, tensions, 0 déficit critique) et hash doré.
- **B4 combat non rejouable** : `CombatRecord` complet + `replayCombatRecord`, test de rejeu.
- **B5 diplomatie métronome** : paix à durée variable avec condition mutuelle, raids limités par cible (3 jours) et par empire (6 h), score qui décroît.
- Core M1–M10 : cargaison négative, astrophysique par position, limite de colonies, slots de flotte, annulation de file, vitesse de retour figée, hash trié et versionné, dômes uniques, tests dorés et de sensibilité.
- IA M1–M12 : croissance du rapport (snapshot J0), compteurs entiers, vaisseaux en vol inclus, débris/défenses visibles, butin crédité, notes de capture, composition de flotte (plus de croiseurs quand abordables), posture utilisée, tirs/défenses, tests IA/rapport.

Restent ouverts, documentés :

- IA sans brouillard ni mémoire (Q22), pas d'élimination (Q23), pas de directeur/logistique/expéditions (Q24) — hors périmètre Sprint 0.
- Équilibrage long terme : à 10 ans, les stockages saturent (pertes au plafond exponentielles) et les guerres restent nombreuses. À traiter en phase E, pas un défaut du moteur.
- Journal de combat : agrégat par round/types et graine, pas encore le détail tir par tir attendu par la 3D (phase 8).

## Suivant

Phase UI du DEV-PLAN : brancher les menus sur `createSimulation` / `advanceTo` / `snapshotDay` / `buildReport`, sans réécrire le moteur. Ensuite serveur, carte 3D, combat 3D, LLM, rétention.
