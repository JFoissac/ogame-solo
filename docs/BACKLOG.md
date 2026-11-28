# Backlog

État au 28/11/2026, après vérification indépendante du Sprint 0. Chaque ligne a une preuve ou un document, un impact et un sprint cible. Ce fichier est la source des besoins hors périmètre ; un besoin croisé en cours de sprint s'ajoute ici, il ne se code pas au passage.

## 1. Préparé pour le Sprint 1

| Id | Sujet | Preuve | Contrat | État |
|---|---|---|---|---|
| S1-C1 | Empire joueur | Aucun `humanEmpireId` ; l'IA pilote les 10 empires | Sprint 1, correction C1 | **Fait** : `humanEmpireId` v2, test d'autonomie 30 j, non-régression IA, puissance recalculée. Commit C1. |
| S1-C2 | Test de perf isolé | 4,02 s, 4,993 s (7 ms sous le seuil), 5,234 s sous charge ; un run intermédiaire échoue | Sprint 1, correction C2 | **Fait** : assertion temporelle retirée de `pnpm test`, `pnpm bench` (médiane 4 446 ms, hash stable), `pnpm verify`, `verify:long` 18/18 reproductible. Commit C2. |
| S1-C3 | Deadlock IA énergie/champs | `ai/ops.ts` ligne 206 ; 1 814 combats sur 10 ans, arrêt vers J1095 | Sprint 1, correction C3 | **Partiel** : terraformeur autorisé en déficit + test synthétique. Run 10 ans (graine 7) : 1 814 combats, arrêt J855, 27/32 planètes en déficit, 9 capitales à 163/163 champs. Cause restante (prérequis nanite ↔ champs) en B2. |
| S1-C4 | Backlog, décisions, CI locale | Fichier absent, `pnpm build` = `tsc --noEmit` | Sprint 1, correction C4 | **Fait** : BACKLOG/DECISIONS/QUESTIONS/README, build Vite, bench, verify, test:e2e. Commits C2/C4. |

## 2. Reporté

### B1 — IA v1 : perception, mémoire, brouillard, directeur, logistique

- **État** : le Sprint 0 a une IA omnisciente, sans mémoire bornée, sans brouillard, sans directeur ni logistique (DECISIONS D25, QUESTIONS Q22-Q24). Les 5 personnalités et les guerres existent. La diplomatie attend 2 jours avant une déclaration de guerre, mais les raids n'ont pas de grâce (`maybeRaid`) ; la design prévoit une protection de début, à trancher en IA v1.
- **Impact** : le joueur est espionné parfaitement, les IA connaissent sa flotte et ses ressources ; les retournements diplomatiques reposent sur des seuils, pas sur une mémoire longue. La phase 4 du DEV-PLAN n'est pas complète.
- **Cible** : sprint « IA v1 », après le sprint UI, avant la 3D et le LLM. Contrats : perception filtrée, mémoire bornée (5 événements, rancunes, traités), directeur anti-stagnation, logistique inter-planétaire, élimination.
- **Preuve à produire** : 10 empires, 1 an, aucun empire ne voit l'état complet ; un empire éliminé ne reçoit plus d'ordres ; la simulation reste sous le budget de perf.

### B2 — Équilibrage long terme et stagnation

- **État (après C3, 10 ans graine 7)** : 1 814 combats, dernier combat au jour 855, 22 colonies, 27/32 planètes en déficit énergétique final, 9 capitales à 163/163 champs, `overflowLost` ~18,9 milliards d'unités, 810 guerres. C3 autorise le terraformeur en déficit, mais **les prérequis manquent** : les capitales bloquées ont Nanites 0 et Énergie 4 à 8 (< 12) ; la recherche est en pause dans la branche déficit et la Nanite exige un champ libre, donc le terraformeur reste inconstructible. Le 10e empire (Cercle de Taygeta, 169 k vaisseaux, 0 déficit) ne lance toujours aucune flotte : passivité distincte.
- **Cause connue** : C3 lève le blocage de scoring mais pas la boucle prérequis (nanite ↔ champ libre ↔ terraformeur) ; la passivité du dominant est une seconde cause. Aucun seuil d'équilibrage n'a été touché en C3.
- **Impact** : une campagne de plusieurs mois peut devenir statique après 2 à 3 ans de jeu.
- **Cible** : sprint « IA v1 + long game », avant la 3D. Contrats : construire nanite/énergie avant saturation des champs (planification), terraformeur dans la stratégie, plafonds de stockage, cibles de raid quand les ressources saturent, courbes de guerre sur 10 ans, métriques par année, traitement de la passivité du dominant.
- **Preuve** : 10 ans simulés, combats après l'année 3, colonies après l'année 1, aucun empire figé.

### B3 — Rapport d'espionnage

- **État** : `handleFleetArrival` journalise seulement « Sonde en orbite » (flight.ts lignes 376-386). Aucune donnée de défense, flotte ou ressource n'est exposée.
- **Impact** : l'écran Flotte ne peut pas proposer l'espionnage ; la décision d'attaque du joueur se fait à l'aveugle.
- **Cible** : sprint Flotte/espionnage. Contrat : rapport structuré borné, stocké dans l'état, daté, filtré par brouillard ; UI de détail.
- **Preuve** : une sonde révèle les défenses et la flotte au moment du scan, pas les mouvements futurs.

### B4 — Diplomatie joueur

- **État** : les relations existent, mais les actions sont réservées à l'IA (`runDiplomacy`). Le joueur ne peut ni déclarer la guerre, ni proposer la paix, ni envoyer un message.
- **Impact** : une guerre subie ne peut pas être négociée ; l'écran Diplomatie est lecture seule.
- **Cible** : sprint diplomatie, avec le LLM (phase 9) pour les messages, ou avant en déterministe.
- **Preuve** : le joueur peut proposer la paix, l'IA accepte/refuse selon ses relations et sa mémoire ; aucune action ne casse le déterminisme.

### B5 — Flottes : rappel, stationnement, recyclage, expédition, lune

- **État** : missions `attack`, `transport`, `colonize`, `espionage` seulement. Pas de rappel, pas de stationnement, pas de recyclage, pas d'expédition, pas de lune.
- **Impact** : l'écran Flotte doit masquer ces boutons (pas de bouton mort) ; la boucle de jeu reste incomplète.
- **Cible** : sprint Flotte avancée, après l'UI. Contrats : rappel avec remboursement de carburant, stationnement, recyclage des débris, expédition position 16, lunes et phalange.
- **Preuve** : chaque mission a son rapport, son slot libéré, son déterminisme.

### B6 — Journal de combat détaillé

- **État** : `CombatRecord` agrège les pertes par type et le nombre de rounds ; pas de tir par tir.
- **Impact** : le viewer 3D de la phase 8 ne peut pas rejouer les lasers et les cibles.
- **Cible** : sprint pré-3D. Contrat : événements de combat sérialisés (round, tireur, cible, dégâts, explosion), taille bornée, replay identique.
- **Preuve** : le journal rejoue le combat à l'identique, 500 unités, sans dépasser le budget mémoire.

### B7 — Serveur et persistance 24/7

- **État** : tout est local ; aucun serveur, aucune base, aucun WebSocket, aucune auth.
- **Impact** : le monde ne tourne pas quand l'onglet est fermé, sauf rattrapage au chargement ; la sauvegarde vit dans IndexedDB.
- **Cible** : phase 5 du DEV-PLAN, après le sprint UI local. Le port `GameSession` du sprint 1 est la couture.
- **Preuve** : redémarrage sans perte, 30 jours de rattrapage < 2 s, reconnexion client, aucun secret côté client.

### B8 — Rétention

- **État** : aucun cadeau, série, ordre, décret, secteur, objet, relique, blueprint, titre.
- **Impact** : pas de raison quotidienne de revenir au-delà du rapport de retour.
- **Cible** : phase 10, après le serveur. Contrats : cadeau quotidien, série avec gel, 3 ordres, décret, secteur, packs de retour, drops bornés.
- **Preuve** : 30 jours de rétention simulée, rituel < 90 s, aucune récompense ne casse l'économie, pas de punition double.

### B9 — Élimination et condition de défaite

- **État** : `alive` n'est jamais mis à faux ; aucune capture de planète (D13) ; aucun écran de fin.
- **Impact** : un empire à zéro flotte continue ; le joueur ne peut pas perdre, ce qui affaiblit la tension.
- **Cible** : sprint IA v1. Contrat : condition de défaite explicite (plus de planète, ou reddition), écran de fin, relance.
- **Preuve** : un empire éliminé ne reçoit plus d'ordres et disparaît des rapports actifs.

### B10 — CI hébergée

- **État** : dépôt local sans remote ; aucun workflow.
- **Impact** : aucune vérification automatique hors machine.
- **Cible** : quand un remote existe. D'ici là, `pnpm verify` est la porte locale ; ne pas créer un faux workflow qui ne tournera jamais.

### B11 — Migration de sauvegarde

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
