# Héritage Stellaire

Jeu de gestion spatiale solo inspiré d'OGame : simulation persistante lente, IA qui vivent hors ligne, rétention quotidienne, carte et combats en 3D.

Dépôt de production : `/opt/dev/ogame-solo`. Les versions en cours se développent dans des worktrees séparés, par exemple `/opt/dev/ogame-solo-v3`. Le code déployé est construit depuis un commit propre, jamais depuis un arbre de travail.

## État

**v3 déployée en production** (commit `6be0f9b`, schéma 8) : migration v8 appliquée après sauvegarde froide, `seq` 48 conservé, 10 empires / 10 planètes, `gameMs` en avance normale, 0 combat et 0 rapport avant comme après, intégrité SQLite `ok`, health et assets 200 en local et public. L'image précédente reste disponible pour le retour arrière.

- Économie, IA, serveur autoritaire 24/7, UI, carte 3D, combat 3D, LLM optionnel, rétention.
- Lot UX : barre de ressources vivante et adaptative, parcours Flotte 1-2-3, badges de production, bouton unique « Rejouer en 3D », tutoriel qui ne masque plus la 3D, emplacements de flotte corrigés.
- Migration v8 : fusion au chargement des flottes stationnées sur une planète du même empire.
- Audio et Docker/ops : livrés sur `solo100-v3` (commits `ded9352`, `c7881f8`), validation staging en cours avant la production.
- Documentation d'audit : `docs/AUDIT-BOUCLE-DE-JEU.md`, `AUDIT-ECONOMIE.md`, `AUDIT-ALEAS-COMBAT.md`, `AUDIT-CONTROLES.md`.

## Démarrage

Prérequis : Node ≥ 22.18, pnpm 10.

```bash
pnpm install
pnpm dev             # interface locale sur http://127.0.0.1:5173
pnpm typecheck       # TypeScript strict, zéro any implicite
pnpm test            # moteur + interface (node + jsdom)
pnpm lint
pnpm verify          # porte locale : typecheck + lint + tests
pnpm bench           # 3 mesures 365 j + médiane, hash stable, moteur < 6 s
pnpm verify:long     # rattrapage 18/18 (3 graines × 6/10 empires × 3 découpages)
pnpm verify:decade   # graines 7 et 42 sur 10 ans, ~55 s par graine
pnpm verify:combat   # cohérence et rejeu des combats
pnpm verify:moons    # chances et destruction de lune
pnpm dev:server      # API + WebSocket sur 127.0.0.1:8787
pnpm test:server     # tests serveur (SQLite, protocole, auth, crash)
pnpm test:e2e        # Playwright : nouvelle partie, flotte/rapport, axe
pnpm build           # typecheck + build Vite dans apps/web/dist
pnpm sim --seed 42 --days 365 --empires 10 --out out/run-42.json
pnpm sim --player 0 --seed 42 --days 30 --empires 10   # empire joueur sans IA
```

Le CLI affiche un rapport lisible et écrit un JSON complet (état final, séries journalières, guerres, colonies, journal, métriques). `pnpm verify` est la porte locale ; `pnpm bench` la porte de performance, à lancer seule. Le rattrapage long se prouve avec `pnpm verify:long`. Le serveur utilise SQLite (`node:sqlite`) et le mode serveur se choisit avec `VITE_GAME_MODE=server`.

## Interface

`apps/web` : Vite + React 19, routeur par hash maison, aucun kit UI ni librairie d'état. Le port `GameSession` isole les écrans du moteur ; `LocalGameSession` (IndexedDB) est remplacé par l'adaptateur serveur en mode serveur. Sauvegarde locale : base `heritage-stellaire`, magasin `saves`, autosave débouncé, single-flight, `pagehide`, verrou multi-onglets.

Écrans : Aujourd'hui, Empire, Ressources, Bâtiments, Recherche, Chantier, Flotte, Galaxie, Rapports, Diplomatie, Réglages. L'empire joueur n'est jamais piloté par l'IA.

## Mode serveur

`pnpm dev:server` démarre le serveur autoritaire sur `127.0.0.1:8787` (mot de passe obligatoire dans `GAME_PASSWORD`). Le monde vit dans `DATA_DIR/world.sqlite` et continue quand l'onglet est fermé. En production, Caddy termine le TLS et proxifie `/api` et `/ws`.

```bash
GAME_PASSWORD=local-only pnpm dev:server
VITE_GAME_MODE=server pnpm dev
pnpm test:e2e:server
docker build -t ogame-solo . && docker run --rm -p 127.0.0.1:8787:8787 -e GAME_PASSWORD=... -v ogame:/data ogame-solo
```

Détail des variables et du déploiement : `docs/DEPLOIEMENT-SERVEUR.md` et `docs/EXPLOITATION.md`.

## Structure

```
packages/data       catalogue : bâtiments, recherches, vaisseaux, défenses, objets
                    + validation (ids, prérequis, cycles) + tables de capacité
packages/sim        moteur pur, sans DOM, sans I/O, sans dépendance runtime
  src/math.ts       arithmétique exacte (rationnels BigInt, racine entière, temps de vol)
  src/formulas.ts   coûts, production, énergie, temps de construction/recherche
  src/economy.ts    production par heure, énergie, stockage, accumulation analytique
  src/rules.ts      prérequis, files, annulations, colonisation
  src/flight.ts     distances, carburant, missions, arrivées, retours
  src/combat.ts     combat 6 rounds, boucliers, explosion, tirs rapides, débris
  src/events.ts     file de priorité (temps, séquence)
  src/engine.ts     avance par saut d'événement + règle d'accumulation
  src/retention.ts  cadeau, série, ordres, décret, événements, pack de retour
  src/ai/           personnalités, économie, militaire, diplomatie, directeur
  src/sim.ts        harnais : séries journalières, hash
apps/cli            harnais de simulation (seule couche qui lit l'horloge réelle)
apps/server         service autoritaire : SQLite WAL, HTTP/WS, auth, LLM hors tick
apps/web            interface React/Vite, port GameSession, 3D, IndexedDB
```

## Garanties du moteur

- Horloge en **millisecondes entières**, époque 0. Aucune lecture d'horloge système dans `packages/sim`.
- Ressources en **milli-unités entières** ; accumulation analytique avec reste, additive : découper un intervalle ne change pas l'état.
- Coûts, production, énergie, temps de vol en **arithmétique exacte** (`BigInt`, racine entière). Pas de `Math.pow`/`Math.sqrt`/`Math.exp` décisifs dans le moteur.
- Monde **événementiel** : un rattrapage coûte le nombre d'événements, pas la durée.
- Même graine = même hash, au bit près ; 30 jours jour par jour = 30 jours en un saut = hash identique (vérifié aussi sur 90 et 365 jours).
- Combat déterministe, graine dérivée par combat, rejouable.

## Vérifier le déterminisme

```bash
pnpm sim --seed 42 --days 365 --empires 10 --out out/a.json --quiet
pnpm sim --seed 42 --days 365 --empires 10 --out out/b.json --quiet
cmp out/a.json out/b.json && echo identique
pnpm verify:long
```

Référence au commit `6be0f9b` : graine 42, 10 empires, 365 jours → hash `e01281ff8fa5032b`.

## Limites connues

- **60/30 fps** non mesurés sur GPU réel ; les mesures logicielles (SwiftShader) donnent ≈9 fps sur la carte et ≈5,3 en combat, un plancher, pas une validation.
- **Playtest externe** jamais réalisé.
- Sauvegarde locale (IndexedDB) en mode local ; en mode serveur, SQLite côté serveur fait foi.
- IA **estimée** : les rivales lisent le public et leurs observations, pas les défenses/ressources exactes ; `full` est un mode debug.
- Pas d'élimination/défaite (B9), pas de toutes les sources d'objets expédition/épave (F7), pas de test Safari (B14).
- LLM sans appel payant réel en production ; sans clé, le jeu tourne avec le plan déterministe.
- Audio et Docker/ops en cours au moment de ce README.

## Documentation

- [Index de la documentation](docs/README.md)
- [Audit de la boucle de jeu](docs/AUDIT-BOUCLE-DE-JEU.md)
- [Audit de l'économie](docs/AUDIT-ECONOMIE.md)
- [Audit des aléas et du combat](docs/AUDIT-ALEAS-COMBAT.md)
- [Audit : contrôles et limites](docs/AUDIT-CONTROLES.md)
- [Mécaniques OGame et formules](docs/MECANIQUES-OGAME.md)
- [Game design](docs/GAME-DESIGN.md)
- [Données](docs/DATA-ITEMS.md)
- [Décisions d'architecture](docs/DECISIONS.md)

## Stack

Vite, TypeScript strict, React 19, Three.js, Node, SQLite, WebSocket, Vitest, Playwright.
