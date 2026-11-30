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

- **État** : **fait au Sprint 6**. `EspionageDetail` (v6) donne vaisseaux et défenses par type, ressources exactes du scan, date, source et flotte. L'UI de l'écran Rapports (chunk séparé) affiche le détail et l'âge ; le brouillard joueur filtre les planètes non observées.
- **Preuve** : `espionage.test.ts` (5 tests), E2E `espionage.spec.ts`, D73-D74. Aucun mouvement futur n'est stocké ni révélé.

### B4 — Diplomatie joueur

- **État** : **fait au Sprint 6**, sans LLM. Le joueur déclare la guerre, propose la paix ou une alliance, accepte ou refuse une proposition d'IA. L'IA évalue de façon déterministe (`evaluateProposal`) à partir du score, de la rancune, de la mémoire, de la puissance et de la distance.
- **Preuve** : `diplomacy.test.ts` (6 tests, acceptation et refus), E2E `diplomacy.spec.ts`, protocole réseau validé, D75. Les états en attente, refus et pacte sont affichés.
- **LLM (phase 9)** : les messages générés et le choix stratégique parmi options chiffrées sont livrés au Sprint 9, hors tick, avec repli déterministe. Voir `docs/RAPPORT-SPRINT-9.md` et D83.

### B5 — Flottes : rappel, stationnement, recyclage, expédition, lune

- **État** : **fait au Sprint 5**, y compris les lunes. `attack`, `transport`, `colonize`, `espionage`, `station`, `recycle`, `expedition`, `phalanxScan`, `jumpGate` ; rappel, stationnement, recyclage, expédition, lunes, phalange, porte spatiale et destruction de lune.
- **Preuve** : `missions.test.ts` (10 tests), `moon.test.ts` (7 tests : chance, taille, base lunaire, phalange, porte, destruction, missions depuis une lune), E2E `missions.spec.ts`, `pnpm verify:moons` (30 j, 2 runs, hash stable, 0 slot perdu, 0 événement orphelin), `verify:long` 18/18, `verify:decade` PASS. D60–D66, D69–D71, `RAPPORT-SPRINT-5.md`.

### B6 — Journal de combat détaillé

- **État** : **fait au Sprint 5 ; visionneuse 3D au Sprint 8**. `CombatEvent` par tir (round, camp, tireur, cible, attaque, bouclier absorbé, coque, destruction, explosion, tir rapide), `CombatJournal` borné à 6 000 événements, 20 derniers journaux de combats du joueur. `replayCombatJournal` et `combatOutcomeHash` vérifient le rejeu. La visionneuse 3D rejoue le journal dans l'ordre, affiche barres de force/timeline/rounds, modes cinématique et analyse, lecture/pause/vitesses, et conserve la visionneuse 2D en repli.
- **Preuve** : `combat-journal.test.ts` (10 000 batailles rejouées à l'identique), `pnpm verify:combat` (10 000 OK, 0 tronqué), `combat3d-reel.test.ts` (synchronisation événement par événement contre `replayCombatJournal`, troncature), `combat3d.spec.ts` (4 E2E), `verify-combat3d.ts` (mesures réelles), `RAPPORT-SPRINT-8.md`, D68/D82.

### B7 — Serveur et persistance 24/7

- **État** : **fait et déployé**. Serveur Node autoritaire, SQLite WAL, auth single-user, HTTP + WebSocket, `RemoteGameSession`, Docker et procédure. Écran de nouvelle partie serveur livré (D57). « Remplacer la partie » livré (D67) : export proposé, sauvegarde `VACUUM INTO`, remise à zéro serveur et retour à l'accueil.
- **Preuves** : tests serveur (protocole, idempotence, auth, migration, nouvelle partie, export/replace), `verify:server:crash` (kill -9 sans commande perdue), rattrapage 30 j < 2 s, E2E serveur (login, création, commande, reload, remplacement). Détail `docs/RAPPORT-SPRINT-3.md` et `docs/RAPPORT-REVIEW-UX-3.md`.
- **Reste** : multi-utilisateur (hors périmètre). Déploiement réel effectué sur `ogame.169-58-117-253.sslip.io`. La supervision fine de la phase 12 (timer de sauvegarde à chaud, watchdog deux échecs, métriques protégées, runbook) est livrée et installée ; voir `docs/STATUS-PHASE-12.md`.

### B8 — Rétention

- **État** : **fait et déployé** (Sprint 10, commits `1249759`…`52e7f18` ; correctif de revue `40f5493`). Cadeau, série, calendrier, sceaux, 3 ordres, décret, secteur, packs de retour, 13 objets, reliques, blueprints, titres, 55 succès, chronique, événements et nids pirates.
- **Impact** : raison quotidienne de revenir ; l'absence ne détruit ni bâtiment ni recherche.
- **Cible** : phase 10, après le serveur.
- **Preuve** : `pnpm verify` 404 tests / 50 fichiers, 24 tests de rétention, simulation de 30 jours avec récompenses < 10 % de la production, migration v6 → v7 testée sur copie de prod, partie de Donwar intacte (`seq=36`). Détail `docs/RAPPORT-SPRINT-10.md` et `docs/REVIEW-SPRINT-10.md`.
- **Reste** : objets hors sceau/fragment/balise sans effet de combat, sources expédition/épave non branchées (F7), mesure humaine du rituel en phase 11.

### B9 — Élimination et condition de défaite

- **Sprint 2** : toujours ouvert, volontairement. Aucune capture (D13), aucune fausse élimination. Décision D44 ; il faut une règle de propriété/reddition avant tout écran de fin.

- **État** : `alive` n'est jamais mis à faux ; aucune capture de planète (D13) ; aucun écran de fin.
- **Impact** : un empire à zéro flotte continue ; le joueur ne peut pas perdre, ce qui affaiblit la tension.
- **Cible** : sprint IA v1. Contrat : condition de défaite explicite (plus de planète, ou reddition), écran de fin, relance.
- **Preuve** : un empire éliminé ne reçoit plus d'ordres et disparaît des rapports actifs.

### B10 — CI hébergée

- **État** : dépôt local sans remote ; aucun workflow. La phase 12 fournit à la
  place un script unique `scripts/ops/deploy.sh`, un staging isolé et des portes
  locales (`pnpm verify`, `test:e2e`, `verify:long`, `verify:decade`,
  `verify:combat`, `verify:moons`, `verify:perf`).
- **Impact** : aucune vérification automatique hors machine.
- **Cible** : quand un remote existe. D'ici là, ces portes locales sont la CI ;
  ne pas créer un faux workflow qui ne tournera jamais. Décision D106.

### B11 — Migration de sauvegarde

- **Sprint 5** : sauvegarde v5 ; `migrateWorld` accepte v2, v3, v4 et v5 sans perte (D72). L'enveloppe UI accepte 2..5. Les versions 1 et 99 restent refusées.

- **État** : **fait au Sprint 6**. `saveVersion = 6` ; `migrateWorld` accepte 2 à 6, valide strictement les v5/v6, et un monde v5 réel de production se charge sans perte. Les versions 1 et 99 restent refusées.
- **Preuve** : `migrate.test.ts` (8 tests, dont v5 → v6 et v6 incohérente refusée), D76.

### B12 — Valeurs `TODO(source)`

- **État** : conditions de départ (D15), seuils d'IA (D19), interpolation des champs/températures (D16), raretés d'objets (Q19), certaines stats de vaisseaux (Pathfinder, Reaper, Bombardier).
- **Impact** : ce sont des hypothèses de simulation, pas des règles OGame validées.
- **Cible** : passe d'équilibrage avec le jeu live ou des sources datées. Ne pas les présenter comme officielles.

### B13 — 3D, LLM, contenu

- **État** : carte 3D (phase 7) livrée au Sprint 7 ; combat 3D (phase 8) livré au Sprint 8 : replay du journal, escadrons, lasers, boucliers, explosions, barres de force, timeline, modes cinématique/analyse, repli 2D. `three` est dans un chunk partagé à la demande. **LLM (phase 9)** livré au Sprint 9 : worker asynchrone, DeepSeek/Gemini derrière une interface, prompt ≤ 800 tokens, JSON strict, fallback déterministe, cache, budget optionnel, messages et actualités. Aucun asset raster, aucun nid pirate.
- **Preuve** : `map3d-model.test.ts` (13 tests), `map3d-dispose.test.ts`, E2E `map3d.spec.ts` (5 tests), `combat3d-reel.test.ts` (9 tests), `combat3d-mount.test.tsx`, `combat3d-dispose.test.ts`, `combat3d-layout.test.ts`, E2E `combat3d.spec.ts` (4 tests), `scripts/verify-map3d.ts`, `scripts/verify-combat3d.ts`, `RAPPORT-SPRINT-7.md`, `REVIEW-SPRINT-7.md`, `RAPPORT-SPRINT-8.md`, `REVIEW-SPRINT-8.md`.
- **Cible restante** : phases 9 et 10 du DEV-PLAN. Les objectifs 60/30 fps du combat restent à mesurer sur un desktop avec GPU.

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

- **État** : **fait au Sprint 6**. La galaxie affiche « Jamais observée » tant qu'aucune sonde n'a scanné la planète ; après scan, seuls la composition, les ressources et l'âge observés sont affichés. La projection est dérivée des rapports du joueur, jamais de l'intel IA, et ne change pas le hash.
- **Preuve** : `espionage.test.ts` (planète non observée, intel IA ignorée, hash stable, mise à jour et vieillissement), E2E `espionage.spec.ts`, D73.

## 4. Correction ciblée du Sprint 2

- **F1 — portées/carte** : fait. Capitales en systèmes 1..64 espacées de 7, 0 paire > 12 000, 4 rivaux atteignables à Ordinateur 0, 9 à Ordinateur 10. `galaxy.test.ts`, D46.
- **F2 — appel aux armes** : infirmé, code déjà présent ; tests ajoutés (guerre, rupture, transport).
- **F3 — directeur** : incident porté à `grudge = 60` et test d’escalade ; A/B non positif stable (graine 7 −276, graine 42 +160), documenté D47/Q34.
- **F4 — logistique** : origine suivante essayée si la plus pleine n’a pas de cargo ; test rouge avant/vert après.
- **F5-F10 — UI** : ticker clippé, noms accessibles, compteurs libellés, base de production, temps conditionnel, explication énergie, raccourcis discrets. D48, `RAPPORT-CORRECTION-2.md`.

### B16 — LLM API (phase 9)

- **État** : **fait au Sprint 9**, sans clé réelle dans le dépôt ni dans les tests. Worker hors tick, file SQLite idempotente, retries/timeout/backoff, fournisseurs DeepSeek puis Gemini Flash, prompt compact, validation stricte, repli déterministe, cache, budget optionnel, messages diplomatiques et actualités quotidiennes, directive stratégique parmi options chiffrées. Le jeu tourne LLM éteint sans différence visible.
- **Preuves** : tests `llm-worker`, `llm-http` (faux serveur HTTP local), `llm-prompt`, `llm-collection`, `packages/sim/test/llm.test.ts` ; `pnpm verify` ; E2E ; déploiement public. Voir `docs/RAPPORT-SPRINT-9.md`, `docs/STATUS-SPRINT-9.md`, D83, Q49–Q51.
- **Non vérifié** : aucun appel payant réel, aucune clé de production, aucun prix/quota officiel. `TODO(source)` Q49–Q51.
- **Cible restante** : phase 10 (contenu et rétention), hors de ce sprint.

## 5. Phase 11 — finition et QA

- **F7 — sources d'objets expédition/épave** : reste hors périmètre (documenté).
  DATA-ITEMS §6.1 n'est pas branché ; aucune règle de combat ajoutée.
- **F8 — `totalResourcesClaimed` avant plafonnement** : **corrigé**. Il compte
  désormais le delta réellement crédité ; test
  `retention.test.ts > F8 — totalResourcesClaimed après plafonnement`.
- **F9 — libellés d'ordres** : **corrigé**. Les ordres qui progressent à la fin
  ou à l'arrivée sont renommés ; test `retention.test.ts > F9 — libellés`.
- **B14 — support navigateur et multi-onglets** : non rouvert par la phase 11.
- **B17 — audio, contrastes, perf et soak** : ajoutés et testés.
  `pnpm verify:contrast`, `verify:perf`, `verify:memory`, `verify:soak` et
  `verify:soak:realtime`. Aucun playtest externe n'a été réalisé.
