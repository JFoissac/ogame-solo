# Rapport — Sprint 2 : IA v1 et long game

## Verdict

La porte B est franchie : `pnpm verify:decade` passe sur les graines 7 et 42, et les deux décennies restent vivantes (2 034 et 1 056 combats, combats après l'année 3, 0 déficit final, 0 capital bloqué sans Nanite). La porte A est franchie : 213 tests, typecheck et lint à zéro, catch-up 18/18, migration v2 → v3. La porte C est franchie : build 118,27 Ko gzip, 3/3 E2E, axe sans critical/serious sur les 6 écrans testés, aucun nouvel écran.

Le point à dire clairement : **le directeur n'a pas d'effet mesurable sur les combats** dans cette configuration (delta 0 sur les années 4–10 de la graine 7). Il est livré et testé pour les incidents, la coalition et la rupture d'alliance, pas comme accélérateur d'action. Je ne prétends pas le contraire.

## Preuves

### Moteur

| Mesure | Résultat |
|---|---|
| `pnpm test` | 213 tests, 23 fichiers, 0 échec |
| `pnpm typecheck` | 0 erreur |
| `pnpm lint` | 0 erreur |
| `pnpm bench` | 2 791 / 3 282 / 3 002 ms, médiane **3 002 ms**, hash `7ccf0b8ae7060a56` |
| 365 j | 176 combats, 21 225 vaisseaux détruits, 22 colonies, 37 guerres, 0 erreur IA, 0 ressource négative |
| 30 j | hash `2738af0e532e3682` |
| 90 j | hash `897ec9eae36e21c6` |
| 365 j | hash `7ccf0b8ae7060a56` |
| Catch-up 30/90/365 | 18/18 identique, y compris les morceaux irréguliers |
| A/B perception | `estimated` 176 combats / 37 guerres ; `full` 270 / 56, même 22 colonies |

### Long game

| Mesure | Graine 7 | Graine 42 |
|---|---:|---:|
| Durée | 40 228 ms | 39 578 ms |
| Hash | `96452686c2ab6daa` | `e253cd10b5cc381c` |
| Combats | 2 034 | 1 056 |
| Années 4–10 | 203 / 201 / 201 / 197 / 204 / 194 / 193 | 113 / 112 / 94 / 56 / 56 / 58 / 56 |
| Planètes | 32 | 32 |
| Déficits finaux / critiques | 0 / 0 | 0 / 0 |
| Erreurs IA | 0 | 0 |
| Alliances durables | oui (J10 → J3650) | oui (J10 → J3650) |
| `overflowLost` (unités) | 3 999 893 173 | 3 937 863 227 |
| Baseline (unités) | 18 943 996 271 | 22 846 180 417 |
| Réduction | −78,9 % | −82,8 % |

Aucune capitale avec `availableFields < 1 && naniteFactory === 0` aux snapshots annuels. Les critères 5/10 à l'année 5 et 7/10 à l'année 10 passent (le script les vérifie ; il échoue sinon). Aucune fenêtre de 180 jours sans combat après J365. Deux runs de la graine 7 donnent le même hash.

### Interface et compatibilité

- `pnpm build` : 118,27 Ko gzip, `window.__game` absent.
- `pnpm test:e2e` : 3/3 specs, dont l'axe sur Today, Ressources, Flotte, Rapports, Réglages et Galaxie.
- Migration v2 → v3 testée : une enveloppe v2 est acceptée, migrée, rechargée ; une v1 et une 99 sont refusées.
- Filtres `Incident` et `Alliance` dans Rapports, avertissement de soft-lock des champs dans Ressources, note de la Galaxie mise à jour : testés par composant.
- Aucun nouvel écran, aucun serveur, aucune 3D, aucun LLM, aucune dépendance runtime.

## Écarts et findings

### Bloquant (corrigé pendant le sprint)

1. **Le rattrapage divergeait après l'ajout de l'intel.** Une sonde d'espionnage observait une planète étrangère sans l'accroître d'abord ; selon le découpage (90 accruals quotidiens vs un saut), les ressources lues différaient et le hash divergeait. Correction : `accruePlanet` avant `observePlanet` sur l'arrivée d'espionnage, plus arrondi des ressources observées à 1 000 unités. Preuve : catch-up 18/18, `session` 30/90/365 identique. C'est consigné en D37.
2. **Inversion du gel global sur déficit.** `runOps` retournait dès qu'une planète était en déficit, ce qui gelait tout l'empire. Corrigé par un traitement par planète (D39) ; c'était la cause racine de la stagnation décennale.

### Majeur (documenté)

1. **Directeur sans effet mesurable sur les combats.** Delta 0 sur les années 4–10 de la graine 7. Les incidents et coalitions sont testés ; l'effet sur le rythme des guerres ne l'est pas. À ne pas présenter comme un levier d'équilibrage.
2. **Pas de brouillard joueur.** Les IA estiment ; le joueur voit encore toute la galaxie. C'est B15, hors périmètre de ce sprint.
3. **Pas d'élimination.** Un empire à zéro flotte survit, faute de règle de propriété (B9/D13/D44).

### Mineur

1. La recherche de répétition peut encore s'arrêter si toutes les technologies répétables sont à 20 ; le fallback monte jusqu'à 20, pas au-delà. Non observé sur 10 ans.
2. Les alliances sont plafonnées à une par empire, ce qui évite les blocs mais limite la diplomatie à des paires. C'est volontaire (D41).
3. La carte Galaxie reste longue (12 052 px en 1440) : défaut visuel connu du Sprint 1, non corrigé pour ne pas ajouter de redesign.

## Ce qui n'est pas fait

- Phase 5 : serveur, WebSocket, SQLite/PostgreSQL, auth, 24/7, déploiement.
- Phase 7-8 : Three.js, carte 3D, viewer de combat.
- Phase 9 : LLM, DeepSeek/Gemini.
- B3 espionnage joueur, B4 paix/alliance joueur, B5 rappel/stationnement/recyclage/expédition/lune, B6 journal tir par tir, B9 élimination, B14 multi-onglets.
- Aucune capture de planète, aucun écran de fin, aucune fausse élimination.

## Commits

Le schéma v3 et la migration sont dans le commit `C1: schéma v3, migration v2→v3, IA inchangée`. Les incréments C2 à C5 (perception, économie, directeur/alliances, logistique) ont été intégrés dans un même commit de branche parce que leurs changements se croisent dans `ai/ops.ts` et `flight.ts` ; ce n'est pas l'idéal du prompt (un commit par incrément), c'est assumé et signalé ici. C6 (métriques et `verify:decade`) et C7 (UI, docs, portes) suivent dans des commits séparés.

## Suivant

Phase 5 : serveur 24/7, persistance, WebSocket, remplacement de `LocalGameSession` sans réécrire les écrans. Le prompt sera rédigé depuis ce rapport, pas à l'avance.
