# Backlog

État au 29/11/2026, après les Sprints 0 à 4. Chaque ligne a une preuve ou un document, un impact et un sprint cible. Ce fichier est la source des besoins hors périmètre ; un besoin croisé en cours de sprint s'ajoute ici, il ne se code pas au passage.

## 1. Préparé pour le Sprint 1

| Id | Sujet | Preuve | Contrat | État |
|---|---|---|---|---|
| S1-C1 | Empire joueur | Aucun `humanEmpireId` ; l'IA pilote les 10 empires | Sprint 1, correction C1 | **Fait** : `humanEmpireId` v2, test d'autonomie 30 j, non-régression IA, puissance recalculée. Commit C1. |
| S1-C2 | Test de perf isolé | 4,02 s, 4,993 s (7 ms sous le seuil), 5,234 s sous charge ; un run intermédiaire échoue | Sprint 1, correction C2 | **Fait** : assertion temporelle retirée de `pnpm test`, `pnpm bench` (médiane 4 446 ms, hash stable), `pnpm verify`, `verify:long` 18/18 reproductible. Commit C2. |
| S1-C3 | Deadlock IA énergie/champs | `ai/ops.ts` ligne 206 ; 1 814 combats sur 10 ans, arrêt vers J1095 | Sprint 1, correction C3 | **Partiel** : terraformeur autorisé en déficit + test synthétique. Run 10 ans (graine 7) : 1 814 combats, arrêt J855, 27/32 planètes en déficit, 9 capitales à 163/163 champs. Cause restante (prérequis nanite ↔ champs) en B2. |
| S1-C4 | Backlog, décisions, CI locale | Fichier absent, `pnpm build` = `tsc --noEmit` | Sprint 1, correction C4 | **Fait** : BACKLOG/DECISIONS/QUESTIONS/README, build Vite, bench, verify, test:e2e. Commits C2/C4. |

## 2. Reporté

### B1 — IA v1 : perception, mémoire, brouillard, directeur, logistique

- **État** : **fait pour l'IA** au Sprint 2. Perception estimée (intel bornée à 12 planètes, mémoire à 5), raids non omniscients, protection de début 7 jours, directeur déterministe, alliances, logistique inter-planétaire. Le mode `--ai-perception full` reste un debug A/B.
- **Reste ouvert** : brouillard **joueur** (B15), espionnage joueur (B3), paix/alliance joueur (B4), élimination (B9).
- **Preuve** : 213 tests, `verify:long` 18/18, `verify:decade` PASS graines 7/42, A/B `estimated` 176 combats vs `full` 270 sur 365 j. Détail `docs/RAPPORT-SPRINT-2.md`.

### B2 — Équilibrage long terme et stagnation

- **État** : **fait pour la stagnation structurelle** au Sprint 2. Cause racine trouvée : `runOps` gelait tout l'empire dès une planète en déficit ; les plans n'atteignaient jamais Ordinateur 10 / Énergie 12. Correction : traitement par planète, plan `fields`, réserve de 3 champs, chaîne Robotique 10 → Ordinateur 10 → Énergie 12 → Nanite → Terraformeur, fusion, fallback de recherche.
- **Preuve** : 10 ans graines 7/42 : 2 034 / 1 056 combats, combats après l'année 3, 0 déficit final, 0 capitale bloquée sans Nanite, `overflowLost` −78,9 % / −82,8 %. Le dominant passif reste un point d'équilibrage à surveiller, non bloquant.
- **Cible restante** : équilibrage fin (rythme des guerres, valeur des personnalités) après le serveur.

### B3 — Rapport d'espionnage détaillé

- **État** : **partiel** au Sprint 4. Une mission `espionage` exige une sonde, observe la planète et produit un `MissionReport` daté avec le nombre de vaisseaux et de défenses. L'écran Missions l'affiche.
- **Reste ouvert** : détail par type d'unité, ressources exactes filtrées par brouillard, UI dédiée. Le joueur voit encore la galaxie complète (B15).
- **Cible** : sprint brouillard/diplomatie. Contrat : rapport structuré borné, stocké dans l'état, daté, filtré par brouillard ; UI de détail.
- **Preuve** : une sonde révèle les défenses et la flotte au moment du scan, pas les mouvements futurs.

### B4 — Diplomatie joueur

- **État** : les relations existent, mais les actions sont réservées à l'IA (`runDiplomacy`). Le joueur ne peut ni déclarer la guerre, ni proposer la paix, ni envoyer un message.
- **Impact** : une guerre subie ne peut pas être négociée ; l'écran Diplomatie est lecture seule.
- **Cible** : sprint diplomatie, avec le LLM (phase 9) pour les messages, ou avant en déterministe.
- **Preuve** : le joueur peut proposer la paix, l'IA accepte/refuse selon ses relations et sa mémoire ; aucune action ne casse le déterminisme.

### B5 — Flottes : rappel, stationnement, recyclage, expédition, lune

- **État** : **fait au Sprint 5**, y compris les lunes. `attack`, `transport`, `colonize`, `espionage`, `station`, `recycle`, `expedition`, `phalanxScan`, `jumpGate` ; rappel, stationnement, recyclage, expédition, lunes, phalange, porte spatiale et destruction de lune.
- **Preuve** : `missions.test.ts` (10 tests), `moon.test.ts` (7 tests : chance, taille, base lunaire, phalange, porte, destruction, missions depuis une lune), E2E `missions.spec.ts`, `pnpm verify:moons` (30 j, 2 runs, hash stable, 0 slot perdu, 0 événement orphelin), `verify:long` 18/18, `verify:decade` PASS. D60–D66, D69–D71, `RAPPORT-SPRINT-5.md`.

### B6 — Journal de combat détaillé

- **État** : **fait au Sprint 5**. `CombatEvent` par tir (round, camp, tireur, cible, attaque, bouclier absorbé, coque, destruction, explosion, tir rapide), `CombatJournal` borné à 6 000 événements, 20 derniers journaux de combats du joueur. `replayCombatJournal` et `combatOutcomeHash` vérifient le rejeu.
- **Preuve** : `combat-journal.test.ts` (10 000 batailles rejouées à l'identique, table de tirs rapides exhaustive), `pnpm verify:combat` (10 000 OK, 0 tronqué), visionneuse UI en chunk séparé (1,23 Ko gzip), D68.

### B7 — Serveur et persistance 24/7

- **État** : **fait et déployé**. Serveur Node autoritaire, SQLite WAL, auth single-user, HTTP + WebSocket, `RemoteGameSession`, Docker et procédure. Écran de nouvelle partie serveur livré (D57). « Remplacer la partie » livré (D67) : export proposé, sauvegarde `VACUUM INTO`, remise à zéro serveur et retour à l'accueil.
- **Preuves** : tests serveur (protocole, idempotence, auth, migration, nouvelle partie, export/replace), `verify:server:crash` (kill -9 sans commande perdue), rattrapage 30 j < 2 s, E2E serveur (login, création, commande, reload, remplacement). Détail `docs/RAPPORT-SPRINT-3.md` et `docs/RAPPORT-REVIEW-UX-3.md`.
- **Reste** : supervision fine, multi-utilisateur (hors périmètre). Déploiement réel effectué sur `ogame.169-58-117-253.sslip.io`.

### B8 — Rétention

- **État** : aucun cadeau, série, ordre, décret, secteur, objet, relique, blueprint, titre.
- **Impact** : pas de raison quotidienne de revenir au-delà du rapport de retour.
- **Cible** : phase 10, après le serveur. Contrats : cadeau quotidien, série avec gel, 3 ordres, décret, secteur, packs de retour, drops bornés.
- **Preuve** : 30 jours de rétention simulée, rituel < 90 s, aucune récompense ne casse l'économie, pas de punition double.

### B9 — Élimination et condition de défaite

- **Sprint 2** : toujours ouvert, volontairement. Aucune capture (D13), aucune fausse élimination. Décision D44 ; il faut une règle de propriété/reddition avant tout écran de fin.

- **État** : `alive` n'est jamais mis à faux ; aucune capture de planète (D13) ; aucun écran de fin.
- **Impact** : un empire à zéro flotte continue ; le joueur ne peut pas perdre, ce qui affaiblit la tension.
- **Cible** : sprint IA v1. Contrat : condition de défaite explicite (plus de planète, ou reddition), écran de fin, relance.
- **Preuve** : un empire éliminé ne reçoit plus d'ordres et disparaît des rapports actifs.

### B10 — CI hébergée

- **État** : dépôt local sans remote ; aucun workflow.
- **Impact** : aucune vérification automatique hors machine.
- **Cible** : quand un remote existe. D'ici là, `pnpm verify` est la porte locale ; ne pas créer un faux workflow qui ne tournera jamais.

### B11 — Migration de sauvegarde

- **Sprint 5** : sauvegarde v5 ; `migrateWorld` accepte v2, v3, v4 et v5 sans perte (D72). L'enveloppe UI accepte 2..5. Les versions 1 et 99 restent refusées.

- **État** : `saveVersion = 1` (le sprint 1 passe à 2), `catalogVersion = ruleset-1` ; aucun migrateur.
- **Impact** : une sauvegarde de plusieurs mois cassera à la première évolution incompatible.
- **Cible** : avant la première mise à jour publique. Contrat : version de sauvegarde, migrateur par version, test de sauvegarde ancienne, export de secours.
- **Preuve** : une sauvegarde v1 se charge et se migre sans perte.

### B12 — Valeurs `TODO(source)`

- **État** : conditions de départ (D15), seuils d'IA (D19), interpolation des champs/températures (D16), raretés d'objets (Q19), certaines stats de vaisseaux (Pathfinder, Reaper, Bombardier).
- **Impact** : ce sont des hypothèses de simulation, pas des règles OGame validées.
- **Cible** : passe d'équilibrage avec le jeu live ou des sources datées. Ne pas les présenter comme officielles.

### B13 — 3D, LLM, contenu

- **État** : aucune 3D, aucun LLM, aucun asset raster, aucun nid pirate.
- **Cible** : phases 7 à 10 du DEV-PLAN, après l'UI, le serveur et l'IA v1. Ne pas les mélanger au sprint UI.

### B14 — Support navigateur et multi-onglets

- **État** : `navigator.locks` est utilisé quand disponible ; repli localStorage avec heartbeat 5 s et péremption 15 s ; second onglet en lecture seule (D34). Non testé sur Safari/ancien Firefox ; pas de test automatisé deux onglets.
- **Impact** : sur un navigateur sans Web Locks, le repli protège l'écriture mais n'a pas été validé en conditions réelles.
- **Cible** : sprint serveur (verrou d'écriture) ou sprint UI suivante (test deux onglets).
- **Preuve** : deux onglets, une seule sauvegarde, aucun écrasement silencieux. Test manuel/automatisé à produire.


## 3. Règle de tenue

- Un item fermé passe en « fait » avec la preuve (test, commande, hash) et la date.
- Un item qui change de périmètre est réécrit, pas supprimé.
- Aucun item ne se règle « au passage » dans un sprint qui ne le cite pas dans son prompt.

### B15 — Brouillard joueur

- **État** : le joueur voit encore toute la galaxie. Le Sprint 2 n'a filtré que la perception des IA ; c'est explicite dans `LONG-GAME.md` et `QUESTIONS.md`.
- **Cible** : sprint UI/diplomatie, après le serveur. Contrat : rapports d'observation datés, vision partielle, espionnage joueur (B3), pas de révélation des défenses sans sonde. Ne pas réutiliser l'intel des IA comme brouillard joueur sans test.
- **Preuve à produire** : une planète non observée n'affiche ni flotte ni défenses ; une sonde met à jour un rapport daté.

## 4. Correction ciblée du Sprint 2

- **F1 — portées/carte** : fait. Capitales en systèmes 1..64 espacées de 7, 0 paire > 12 000, 4 rivaux atteignables à Ordinateur 0, 9 à Ordinateur 10. `galaxy.test.ts`, D46.
- **F2 — appel aux armes** : infirmé, code déjà présent ; tests ajoutés (guerre, rupture, transport).
- **F3 — directeur** : incident porté à `grudge = 60` et test d’escalade ; A/B non positif stable (graine 7 −276, graine 42 +160), documenté D47/Q34.
- **F4 — logistique** : origine suivante essayée si la plus pleine n’a pas de cargo ; test rouge avant/vert après.
- **F5-F10 — UI** : ticker clippé, noms accessibles, compteurs libellés, base de production, temps conditionnel, explication énergie, raccourcis discrets. D48, `RAPPORT-CORRECTION-2.md`.
