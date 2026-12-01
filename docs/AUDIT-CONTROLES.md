# Audit — contrôles, invariants et limites connues

Document d'audit du 1er décembre 2026. Référence : `solo100-v3`, commit `6be0f9b`. À relire dès qu'une valeur du catalogue change (`CATALOG_VERSION`) ou qu'un test doré est modifié.

## 1. Portes automatisées

| Commande | Ce qu'elle prouve |
|---|---|
| `pnpm verify` | typecheck strict, lint, tous les tests moteur + UI + serveur |
| `pnpm bench` | moteur 365 j sous 6 s, rattrapage 30 j sous 2 s, hash stable entre passes |
| `pnpm verify:long` | 18/18 : 3 graines × 6/10 empires × 3 découpages donnent le même hash |
| `pnpm verify:decade` | 10 ans simulés, graines 7 et 42, monde encore vivant |
| `pnpm verify:combat` | cohérence des pertes, du butin et du rejeu |
| `pnpm verify:moons` | chance de lune, diamètre, destruction |
| `pnpm verify:contrast` | contrastes WCAG des composants |
| `pnpm verify:perf` / `verify:memory` / `verify:soak` | budget temps, mémoire, soak accéléré |
| `pnpm verify:server` / `verify:server:crash` / `verify:server:backup` | SQLite, redémarrage, sauvegarde |
| `pnpm verify:restore` | restauration à chaud WAL sur une copie |

Une porte rouge est un arrêt, pas un avertissement. Le seuil mural du rattrapage a été sorti de `pnpm test` (il dépend de la charge machine) et vit dans `pnpm bench`.

## 2. Référence dorée

Simulation 100 % IA, graine 42, 10 empires, 365 jours, commit `6be0f9b` :

```text
pnpm sim --seed 42 --days 365 --empires 10
Hash final : e01281ff8fa5032b
Durée mesurée : 6 636 ms (machine de build, charge normale)
```

Ce hash est un point de comparaison, pas une constante de test. S'il change sans changement de code de simulation, vérifier d'abord `CATALOG_VERSION`, les valeurs de `packages/data`, puis l'ordre des appels. Un hash qui change après une modification cosmétique de l'UI est un signal fort : une valeur de simulation a bougé.

## 3. Invariants à vérifier

| Invariant | Attendu | Où le vérifier |
|---|---|---|
| Temps | `nowMs` ne recule jamais | `advanceTo` lève sur un recul |
| Séquence | `seq` strictement croissant, jamais réutilisé | `GameService.command`, `newGame` |
| Commandes | même `commandId` = même réponse, aucune double application | test serveur d'idempotence |
| Ressources | jamais négatives, jamais au-dessus du plafond | `accruePlanet`, tests d'économie |
| Conservation | hors dépense, `final = initial + taux × durée` à l'unité | `accrue`, tests de découpage |
| Additivité | 1 saut = N appels quotidiens | `verify:long` |
| File d'événements | ordre `(at, seq)` stable après rechargement | `hashWorld` trie le tas |
| Bâtiment | un seul ordre actif, tête de file seulement | `engine.finishBuilding` |
| Recherche | une active + file de 5, labo = max des planètes | `rules.startNextResearch` |
| Flotte | slots = 1 + Ordinateur ; stationnement à domicile gratuit | `rules.activeFleetCount` |
| Migration | v8 idempotente, stationnement à domicile fusionné | `migrate.ts`, test dédié |
| Persistance | une commande = une transaction ; refus = recharge | `GameService.command` |
| Rejeu combat | même graine + mêmes entrées = même résultat | `resolveCombat`, `verify:combat` |
| Protection | attaque annulée, espionnage toujours possible | `isProtected` |
| Hash | stable entre découpages et après rechargement | `hashWorld`, `verify:long` |

## 4. Scénarios d'audit à rejouer

### 4.1 Découpage du temps

```bash
pnpm verify:long
```

Attendu : 18/18. Si un cas échoue, le problème est presque toujours un accrual fait après un changement de taux, ou une fenêtre de bonus non découpée.

### 4.2 Combat reproductible

1. Prendre un `CombatRecord` (il contient `seed`, flottes avant, recherches, défenses).
2. Rejouer `resolveCombat` avec ces entrées et `record.seed`.
3. Comparer survivants, pertes, débris, butin.

Attendu : identique. Un écart indique un paramètre d'entrée modifié ou un jet ajouté hors journal.

### 4.3 Serveur

```bash
pnpm test:server
pnpm verify:server:crash
pnpm verify:server:backup
```

Attendu : après un `kill -9` puis redémarrage, `seq` ne recule pas, le monde rechargé est identique au dernier commit, le rattrapage ne dépasse pas 365 jours.

### 4.4 Sauvegarde à chaud

```bash
pnpm backup:hot
pnpm verify:restore
```

Attendu : la copie WAL est lisible, cohérente, et une restauration ne perd aucune transaction validée. C'est le point le plus risqué des ops ; il doit être répété sur une copie, jamais sur la prod en cours.

### 4.5 Économie

Comparer, pour une planète donnée :

- taux affiché par `computePlanetEconomy` ;
- taux recalculé à la main avec les formules de `AUDIT-ECONOMIE.md` ;
- ressources après 1 h simulée (`runFor(3 600 000)`).

Attendu : mêmes chiffres à l'unité, reste compris.

## 5. Limites connues

1. **60/30 fps** : non mesuré sur un GPU réel. Les seules mesures sont en rendu logiciel (SwiftShader/Xvfb) : carte ≈ 9 fps, combat ≈ 5,3 fps. C'est un plancher, pas une validation. À faire sur un poste avec WebGL.
2. **Playtest externe** : jamais réalisé. Les probabilités et l'équilibrage sont cohérents avec le code, pas validés par des joueurs.
3. **LLM** : aucun appel payant réel en production ; le jeu tourne sans clé et retombe sur le plan déterministe.
4. **Élimination/défaite (B9)** : absente ; un empire à 0 planète n'a pas de règle de fin explicite.
5. **Sources d'objets expédition/épave (F7)** : les objets de `DATA-ITEMS` §6.1 ne sont pas tous branchés ; l'expédition rend ressources ou vaisseaux.
6. **Multi-onglets/Safari (B14)** : non rouvert ; le verrou multi-onglets existe côté client, pas de test Safari.
7. **Équilibrage 10 ans** : simulé, pas jugé. Le dominant passif reste à surveiller.
8. **Audio et Docker/ops** : livrés sur `solo100-v3` (`ded9352`, `c7881f8`), en validation staging au moment de ce document. Contrôles à intégrer après validation : latence de déverrouillage audio (68,9 ms annoncés), saturation à 50 tirs, persistance de la coupure, taille d'image (485 Mo annoncés), restauration WAL (1000/1000 lignes, intégrité ok), mémoire sous 512 Mo, écriture effective en uid 1000.

## 6. Écarts documentaires relevés

Détail dans `AUDIT-ECONOMIE.md` §10 :

- commentaire de `catalog.ts` sur la production de base (30/15 au lieu de 60/30) ;
- commentaire de `research.ts` sur Graviton (300 000 au lieu de 100 000 énergie nette) ;
- annexe de `MECANIQUES-OGAME.md` et Q12 sur le satellite (`/6` au lieu de `/5`) ;
- formulation du plafond crawler dans Q11.

Le README racine annonçait encore « Sprint 4 » ; il est remis à jour avec ce lot. Les rapports de sprint, revues, statuts et preuves de sprint ont été supprimés : l'historique reste dans git, et les documents de conception utiles sont conservés (voir `docs/README.md`).

## 7. Règle de tenue

- Le code est la référence ; un document qui le contredit est corrigé ou daté.
- Toute modification de `packages/data` incrémente `CATALOG_VERSION` et met à jour les exemples chiffrés de `AUDIT-ECONOMIE.md`.
- Toute modification de l'ordre des opérations, des flux RNG ou des formules met à jour `AUDIT-BOUCLE-DE-JEU.md` ou `AUDIT-ALEAS-COMBAT.md` dans le même commit.
- Aucun rapport de sprint, revue ou statut ne revient dans `docs/` : ces documents sont datés, périment et donnent une fausse impression d'état courant.
