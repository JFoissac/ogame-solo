# Rapport Sprint 1 — interface locale

Date : 28/11/2026. Dépôt : `C:\Bureau\Dev\ogame-solo`, branche `master`. Aucun remote, aucun push.

## Verdict

Sprint 1 livré : l'interface locale est jouable sans CLI, l'empire joueur n'est jamais piloté par l'IA, la sauvegarde IndexedDB et le rattrapage hors ligne sont testés, et les trois corrections moteur (C1, C2, C3 partiel) sont séparées et prouvées.

- `pnpm test` : **186 tests, 19 fichiers, 0 échec** (moteur node + interface jsdom), dont 30 tests web.
- `pnpm typecheck` : **0 erreur** ; `pnpm lint` : **0 erreur**.
- `pnpm bench` : mesures **4 151 / 4 540 / 4 359 ms**, médiane **4 359 ms**, hash unique `9d94eb5c441c73f0` (< plafond 6 s ; cible 5 s).
- `pnpm sim --seed 42 --days 365 --empires 10` : hash **`9d94eb5c441c73f0`**, **1 575 combats**, **14 101 vaisseaux détruits**, **22 colonies**, **56 guerres / 52 paix**, 0 erreur IA, **4 232 ms**.
- `pnpm verify:long` : **18/18** rattrapages identiques (3 graines × 6/10 empires × 3 découpages), 1 min 01.
- `pnpm build` : `apps/web/dist` produit, JS initial **113,70 Ko gzip** (limite 400 Ko). `window.__game` absent du bundle de production.
- `pnpm test:e2e` : **3/3** specs Playwright vertes (nouvelle partie + reload, flotte + rapport, axe 5 écrans).
- Audit axe complémentaire (script local, 11 écrans) : **0 violation critical/serious** sur Aujourd'hui, Empire, Ressources, Bâtiments, Recherche, Chantier, Flotte, Galaxie, Rapports, Diplomatie, Réglages.
- Captures : 11 écrans 1440×900 + 2 écrans 390×844 dans `out/preuves-sprint-1/` (gitignoré).
- Rattrapage interface : 30/90/365 jours, un saut = jour par jour, hash identique (test `session.test.ts`).
- Scénario 7 jours : hash final épinglé **`8aec328832b0b46c`**, identique avec et sans sauvegarde/rechargement au jour 3.

## Corrections moteur

### C1 — empire joueur

`World.humanEmpireId` (hashé, sérialisé), `saveVersion = 2`, `--player`, aucun événement IA pour l'empire joueur. Tests : autonomie 30 j (stats à 0, files vides, recherches à 0, au moins un IA a changé), hash différent vs `null`, id invalide refusé, puissance du joueur recalculée. Non-régression : `signals`, `totals` et `empires` identiques à la baseline AI-only ; seuls `humanEmpireId`, `saveVersion` et le hash changent. Goldens 30/90/365 mis à jour pour le schéma v2, avec cette preuve.

### C2 — perf isolée

L'assertion temporelle a été retirée de `determinism.test.ts` ; le test garde hash, signaux, `aiDecisionErrors = 0`, ressources non négatives. `pnpm bench` warm-up + 3 mesures, médiane, hash, CPU/RAM/Node, échec si médiane > 6 s ou hash instable. `pnpm verify` = typecheck + lint + test ; `pnpm verify:long` = 18 rattrapages reproductibles. Le test 365 j reste dans `pnpm test` sans chronomètre (5,4 s mesuré sous charge, sans échec).

### C3 — deadlock énergétique (partiel)

Le terraformeur est autorisé dans la branche déficit quand `availableFields < 1`, avec test synthétique. Le run 10 ans graine 7 (42,9 s) donne **1 814 combats, dernier combat J855, 27/32 planètes en déficit, 9 capitales à 163/163 champs, 0 déficit critique**. Le blocage restant est la boucle prérequis nanite ↔ champ libre ↔ terraformeur, documenté en **B2** ; C3 ne prétend pas avoir rendu le monde vivant sur 10 ans.

## Interface

Écrans présents et fonctionnels : Aujourd'hui, Empire, Ressources, Bâtiments, Recherche, Chantier, Flotte, Galaxie, Rapports, Diplomatie, Réglages, plus Shell (barre ressources, navigation, contexte, ticker, aide clavier `?`, Échap). Routes dans le hash, sans librairie.

Parcours vérifiés : création (graine + empire) → construction → recherche → production de 10 chasseurs → attaque → arrivée/retour → rapport détaillé ; sauvegarde → reload → file intacte ; export/import au hash ; refus lisibles ; aucun `Date.now()` dans le moteur.

### Audit « 3 clics »

| Action | Depuis | Interactions |
|---|---|---|
| Construire un bâtiment | Ressources / Bâtiments | carte + « Améliorer » = **2 clics** (saisie exclue) |
| Lancer une recherche | Recherche | carte + « Rechercher » = **2** |
| Produire un lot | Chantier | quantité (saisie) + « Construire » = **1 clic** + saisie |
| Envoyer une flotte | Flotte | cible + effectifs (saisie) + « Envoyer » = **2 clics** + saisie |
| Lire un rapport | Rapports | « Détail » = **1 clic** |
| Coloniser | Flotte | mission + coordonnées (saisie) + vaisseau + « Envoyer » = **2 clics** + saisies |

Toutes les actions critiques tiennent dans la règle si l'on compte les clics et non les saisies. La navigation depuis une autre page ajoute un clic.

## Écarts et décisions

- **UI (phase 6) avant serveur (phase 5)** : D26. Le port `GameSession` est la couture ; aucun serveur n'est commencé.
- **Empire joueur / schéma v2** : D27. Goldens mis à jour avec diff des métriques, pas « corrigés » pour faire passer.
- **Fixture du scénario 7 jours** : D32. Les ressources initiales sont créditées dans le test, pas dans le jeu : l'économie réelle du Sprint 0 ne permet pas 10 chasseurs en 7 jours. Le test prouve le parcours et le déterminisme, pas l'équilibrage économique.
- **Galaxie** : 250 systèmes listés, positions habitées et libres proches détaillées ; vision complète, brouillard phase 4. L'UI ne prétend pas à un espionnage (B3).
- **E2E** : le serveur Playwright utilise le port 5173 (Vite 8 refuse deux serveurs pour le même projet) ; `test:e2e` réutilise le serveur de dev existant.
- **Lint des tests web** : `no-unsafe-call` est désactivé uniquement pour `apps/web/test/**` car le service de projet ESLint ne résout pas `vitest` depuis ce paquet ; `tsc -p apps/web` couvre ces fichiers et passe. À corriger par une dépendance de dev locale si le lint des tests doit être strict.
- **Multi-onglets** : `navigator.locks` + repli localStorage, non testé sur Safari (B14).

## Findings

Aucun bloquant. Majeurs documentés :

1. **B2 — stagnation à 10 ans** : combats arrêtés vers J855, 27/32 planètes en déficit, 9 capitales pleines. C3 n'a pas résolu la boucle nanite/champs. Impact : une partie de plusieurs mois peut devenir statique. Cible : IA v1 + long game.
2. **Scénario 7 jours non économique** (D32) : la fixture crédite les ressources ; l'acceptation porte sur le parcours, pas sur la faisabilité en 7 jours avec l'économie de départ.
3. **B14 — repli multi-onglets non testé** : Web Locks est le chemin normal ; le repli localStorage n'a pas de test deux onglets.

Mineurs :

- 13 déficits énergétiques finaux légers (arrondi), 0 critique ; `healthy` les tolère.
- `saveStatus` affiche « à sauvegarder » entre deux autosaves (le monde avance chaque seconde) ; la sauvegarde réelle est prouvée par test et reload.
- Le modal n'a pas de piège de focus complet (Échap et bouton Fermer fonctionnent ; axe ne signale rien de critical/serious).
- Les cartes n'ont pas toutes la même hauteur quand un coût passe sur deux lignes ; sans impact fonctionnel.
- La revue visuelle par modèle a été intermittente (service de vision en erreur) ; les captures 1440×900 et 390×844 existent dans `out/preuves-sprint-1/`, axe passe sur 5 écrans, le layout a été contrôlé sans débordement à 1440/1024/390.

## Suivant

Traiter B2 (IA v1 + long game : nanites/énergie avant saturation des champs, cibles de raid, métriques par année) avant la phase 5 (serveur), puis remplacer `LocalGameSession` par l'adaptateur serveur sans toucher aux écrans.
