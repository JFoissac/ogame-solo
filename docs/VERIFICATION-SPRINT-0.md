# Vérification indépendante du Sprint 0

Date : 28/11/2026. Commit : `dd0e7af` (`master`, arbre propre). Machine : Windows, Node 25.5.0, pnpm 10.34.5.
Aucun fichier de code modifié. Les JSON de mesure sont dans le scratch Hermès, hors dépôt.

## Verdict

La porte Sprint 0 tient sur le fond : 149 tests, déterminisme au byte, rattrapage additif 18/18, 365 jours en 4,0 à 5,0 s selon le run, aucune ressource négative. Trois réserves : le test de perf est instable et sa marge est nulle, il n'existe aucun empire joueur, et l'IA se bloque en déficit énergétique quand les champs sont pleins, ce qui explique la stagnation à 10 ans.

## Mesures

| Preuve | Commande | Résultat |
|---|---|---|
| Tests seuls | `pnpm test` | **4,02 s** sur un run, **4,993 s** sur un autre (7 ms sous le seuil) ; un run intermédiaire a échoué sur 1 test, le seul test à seuil temporel étant le 365 j |
| Tests sous charge | `pnpm test` en parallèle de `typecheck` + `lint` | **1 échec confirmé** : 5,234 s > 5 s (test 365 j) |
| Types | `pnpm typecheck` | 0 erreur |
| Lint | `pnpm lint` | 0 erreur |
| 365 j, 10 empires | `pnpm sim --seed 42 --days 365 --empires 10` | hash `6767a2edc04d8061`, 4,1 à 4,5 s, 1 575 combats, 14 101 vaisseaux détruits, 22 colonies, 56 guerres, 123 599 538 ressources pillées, 0 erreur IA, 0 déficit critique final |
| Même graine | deux CLI + SHA-256 | **identiques au byte** (`7768DA68…C1A34D8`) |
| Graine 7 | `--seed 7` | hash `0264bf1af931246e` |
| Rattrapage | `out/verify-catchup-multi.ts` | **18/18** : 3 graines × 6/10 empires × journalier / un saut / morceaux irréguliers |
| 30 j, 10 empires | `simulate` sans snapshots | **270 ms** |
| 90 j, 10 empires | `simulate` sans snapshots | **669 ms** |
| 10 ans, graine 7 | `pnpm sim --seed 7 --days 3650 --empires 10` | **42,3 s**, hash `959aacf9de3cc15d`, 1 814 combats, 810 guerres, 22 colonies |
| Ressources négatives | scan du JSON final | **0** |
| Taille du monde | `JSON.stringify(finalState)` | **3,94 MB** à 365 j (combats 3,88 MB) ; journal séparé ~1 MB, sauvegarde complète ~4,9 MB |

## Findings

1. **Bloquant pour une UI : aucun empire joueur.** `createWorld` planifie `aiOps`, `aiStrategy` et `aiDiplomacy` pour les 10 empires (`state.ts` lignes 243-253). Une interface qui laisserait le joueur choisir un empire verrait l'IA construire, rechercher et attaquer à sa place toutes les 30 à 60 minutes. Même avec un champ `humanEmpireId`, le `lastPower` du joueur resterait à 0 (mis à jour seulement par `runStrategy`), donc la diplomatie de l'IA le jugerait faible : à corriger avec C1.
2. **Majeur : test de perf instable.** Le même code donne **4,02 s**, **4,993 s** (7 ms sous le seuil) et **5,234 s** sous charge ; un run intermédiaire a échoué sur 1 test, le seul test à seuil temporel étant celui-ci. La marge est nulle : `pnpm test` peut être rouge sur une machine rapide sans régression.
3. **Majeur : deadlock IA en déficit énergétique avec champs pleins.** `runOps` ne fait que construire tant qu'une planète de l'empire est en déficit (`ai/ops.ts` lignes 675-685). `maybeBuild` interdit alors tout sauf centrale solaire et stockage (ligne 206), mais la centrale ne peut pas être construite quand `availableFields = 0`, et le terraformeur est interdit par la même ligne. L'empire gèle : plus de recherche, plus de colonie, plus de raid. Sur 10 ans, 27/32 planètes finissent en déficit, la plupart des capitales sont à 163/163 champs, et les combats s'arrêtent vers le jour 1 095 (1 800 au jour 730, 1 814 au jour 1 095, puis zéro). Sur l'état final, 9 des 10 empires sont dans ce cas : un appel `runOps` sur chacun ne produit aucune nouvelle file, aucun raid. Le 10e (Cercle de Taygeta, 145 548 vaisseaux, 0 déficit) ne lance pas non plus de flotte : passivité distincte, à traiter en B1/B2.
4. **Mineur : outillage incomplet.** Pas de `docs/BACKLOG.md` avant ce sprint, pas de CI (dépôt local sans remote), `pnpm build` ne fait que `tsc --noEmit` et ne construit aucune application web. Le script de preuve 18/18 (`out/verify-catchup-multi.ts`) est dans `out/`, gitignoré : la preuve n'est pas reproductible depuis un clone.
5. **Mineur : fonctions absentes.** L'espionnage ne produit qu'une ligne de journal, pas de rapport d'intel ; pas de rappel de flotte ; pas d'action de paix pour le joueur ; pas d'élimination ni de condition de défaite.
6. **Mineur : journal de combat agrégé.** `CombatRecord` donne les pertes par type et le nombre de rounds, pas le détail tir par tir attendu par la future 3D.
7. **Équilibrage long terme.** À 10 ans, les stockages saturent (`overflowLost` métal = 12 671 398 698 775 unités) et les colonies plafonnent à 22. À traiter après le deadlock, dans un sprint d'IA/équilibrage, pas dans le sprint UI.

## Non testé

Interface (aucune), 3D, serveur, LLM, navigateur, mémoire longue, restauration de sauvegarde (aucune sauvegarde n'existe encore), comportement multi-onglets.

## Fichiers écrits

Aucun fichier de code du dépôt modifié. JSON de vérification dans `C:\Users\Donwar\AppData\Local\hermes\cache\scratch\ogame-verify` (`a.json`, `b.json`, `c7.json`, `d30.json`, `d3650.json`, `d3650b.json`). Documents ajoutés : ce fichier, `docs/BACKLOG.md`, `docs/PROMPT-SPRINT-1.md` ; `docs/PROMPT-PHASES.md` pointe maintenant vers le prompt du sprint 1.
