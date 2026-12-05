# Documentation — Héritage Stellaire

Index au 5 décembre 2026. Le code est la référence ; les documents de conception expliquent
l'intention, les documents d'audit décrivent le comportement réel.

## Référence courante

- [Architecture](ARCHITECTURE.md) — monorepo, moteur, serveur autoritaire, mondes SQLite,
  admin, MCP, client web, flux, déploiement, carte des fichiers.
- [Économie complète](ECONOMIE.md) — unités, production, énergie, stockage, coûts, temps,
  flottes, Tokens, pré-commandes, combat, expéditions, rétention, objets, sources et puits.
- [Rendu 3D](3D.md) — pipeline, `Engine3D`, scènes galaxie/système/combat, shaders,
  intégration React, performance, fichiers concernés.

## Audit (comportement vérifié, daté)

- [Boucle de jeu et autorité du temps](AUDIT-BOUCLE-DE-JEU.md) — tick, file d'événements, commandes, rétention, déterminisme.
- [Économie et production](AUDIT-ECONOMIE.md) — audit du 1er décembre ; les exemples de mines restent valides, la production de base a changé depuis D113 (voir `ECONOMIE.md`).
- [Aléas et combat](AUDIT-ALEAS-COMBAT.md) — RNG, flux, combat, lunes, expéditions, événements, IA.
- [Contrôles et limites](AUDIT-CONTROLES.md) — portes automatisées, invariants, scénarios, limites connues.

## Conception de référence

- [Game design](GAME-DESIGN.md) — boucle, progression, ton, rétention.
- [Mécaniques OGame et formules](MECANIQUES-OGAME.md) — dossier de conception initial (valeurs historiques signalées dans `ECONOMIE.md` §18).
- [Données : bâtiments, recherches, vaisseaux, défenses, objets](DATA-ITEMS.md).
- [Interface et schémas](UI.md).
- [IA et simulation persistante](IA-ET-SIMULATION-PERSISTANTE.md).
- [Long game](LONG-GAME.md).
- [Décisions d'architecture](DECISIONS.md) — journal daté des choix.
- [Questions et contradictions](QUESTIONS.md) — valeurs manquantes et arbitrages.

## Plans et lots

- [Plan de développement](DEV-PLAN.md) — 12 phases, livrées en v2.
- [Protocole de playtest](PLAYTEST-PHASE-11.md) — jamais exécuté.

## Exploitation

- [Déploiement du serveur](DEPLOIEMENT-SERVEUR.md).
- [Runbook de production](EXPLOITATION.md).
- [Serveur MCP](MCP.md) — sandbox et mode live, outils, gardes.
- [Assets](ASSETS.md) et [références visuelles](REFERENCES.md).

## Notes

`CONTEXT.md` et `FICHE.md` sont des instantanés générés (devbrain) : ils peuvent retarder
sur l'état réel. Pour l'architecture et l'économie, `ARCHITECTURE.md` et `ECONOMIE.md`
font foi au 5 décembre 2026.

## Historique

Les rapports de sprint, revues, statuts, prompts et preuves de sprint ont été supprimés le
1er décembre 2026 : ils décrivaient un état daté et donnaient une fausse impression de
l'état courant. L'historique complet reste dans git. Ne pas les recréer.
