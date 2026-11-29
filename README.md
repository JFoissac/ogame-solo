# Héritage Stellaire

Jeu de gestion spatiale solo inspiré d'OGame : simulation persistante lente, menuing, IA qui vivent hors ligne, carte et combats en 3D.

Nom de travail. Projet local dans `C:\Bureau\Dev\ogame-solo`.

État : **Sprint 4 livré** — accueil et tutoriel refondus, 58 illustrations SVG, serveur Node autoritaire + SQLite, flottes avancées (rappel, stationnement, recyclage, expédition, rapports de mission). Pas encore de lunes, de 3D ni de LLM (phases suivantes du DEV-PLAN).

## Démarrage

Prérequis : Node ≥ 22.18, pnpm 10.

```bash
pnpm install
pnpm dev            # interface locale sur http://127.0.0.1:5173
pnpm typecheck      # TypeScript strict, zéro any implicite
pnpm test           # moteur + interface (node + jsdom)
pnpm lint
pnpm verify         # porte locale : typecheck + lint + tests
pnpm bench          # 3 mesures 365 j + médiane, échec si > 6 s ou hash instable (cible 5 s)
pnpm verify:long    # rattrapage 18/18 (3 graines × 6/10 empires × 3 découpages)
pnpm verify:decade  # graines 7 et 42 sur 10 ans, porte B, ~55 s par graine
pnpm dev:server     # API + WebSocket sur 127.0.0.1:8787
pnpm test:server    # tests serveur (SQLite, protocole, auth, crash)
pnpm test:e2e:server # E2E client branché sur le serveur
pnpm test:e2e       # Playwright : nouvelle partie, flotte/rapport, axe
pnpm build          # typecheck + build Vite dans apps/web/dist
pnpm sim --seed 42 --days 365 --empires 10 --out out/run-42.json
pnpm sim --player 0 --seed 42 --days 30 --empires 10   # empire joueur sans IA
pnpm sim --ai-perception full --seed 42 --days 365 --empires 10  # A/B debug, jamais UI
pnpm sim --no-director --seed 7 --days 365 --empires 10           # A/B directeur
```

Le CLI affiche un rapport lisible et écrit un JSON complet (état final, séries journalières, guerres, colonies, journal, métriques). L'interface se crée une partie (graine + empire), construit, recherche, produit des vaisseaux/défenses, envoie des flottes, lit les rapports et rattrape le temps hors ligne. Elle ne dépend d'aucun serveur.

La CI hébergée n'existe pas : le dépôt est local, sans remote. `pnpm verify` est la porte locale, `pnpm bench` la porte de performance (à lancer seul, jamais en parallèle de typecheck/lint). Le rattrapage long se prouve avec `pnpm verify:long`, reproductible depuis un clone (`scripts/verify-catchup.ts`). Le serveur utilise SQLite intégré (`node:sqlite`) et le mode serveur se choisit avec `VITE_GAME_MODE=server`.

## Interface locale

`apps/web` : Vite + React 19, routeur par hash maison, aucun kit UI ni librairie d'état. Le port `GameSession` isole les écrans du moteur ; `LocalGameSession` persistée dans IndexedDB est remplaçable par un adaptateur serveur. Sauvegarde : base `heritage-stellaire`, magasin `saves`, clés `autosave` et `manual` ; autosave débouncé, single-flight, `pagehide`, verrou multi-onglets.

Écrans : Aujourd'hui, Empire, Ressources, Bâtiments, Recherche, Chantier, Flotte, Galaxie, Rapports, Diplomatie, Réglages. L'empire joueur n'est jamais piloté par l'IA. Voir `apps/web/README.md` pour l'architecture et les tests.

## Mode serveur

`pnpm dev:server` démarre le serveur autoritaire sur `127.0.0.1:8787` (mot de passe obligatoire dans `GAME_PASSWORD`). Le client se branche dessus avec `VITE_GAME_MODE=server` ; il demande le mot de passe, puis affiche l'écran de nouvelle partie tant qu'aucun monde n'a été fondé sur ce serveur. Le monde vit dans `DATA_DIR/world.sqlite` et continue quand l'onglet est fermé. Détail des variables, de la sauvegarde et du déploiement : `docs/DEPLOIEMENT-SERVEUR.md`.

```bash
GAME_PASSWORD=local-only pnpm dev:server          # API + WebSocket + statique
VITE_GAME_MODE=server pnpm dev                    # client branché sur le serveur
pnpm test:e2e:server                              # login, nouvelle partie, commande, reload
docker build -t ogame-solo . && docker run --rm -p 127.0.0.1:8787:8787 -e GAME_PASSWORD=... -v ogame:/data ogame-solo
```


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
  src/ai/           personnalités, économie, militaire, diplomatie
  src/sim.ts        harnais : séries journalières, hash
  src/report.ts     rapport lisible et métriques
apps/cli            harnais de simulation (seule couche qui lit l'horloge réelle)
apps/web            interface React/Vite locale, port GameSession, IndexedDB
```

## Garanties du moteur

- Horloge en **millisecondes entières**, époque 0. Aucune lecture d'horloge système dans `packages/sim` (test dédié).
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
npx tsx scripts/verify-catchup.ts   # 18/18 depuis le dépôt
```

## Limites connues

- Sauvegarde **locale** (IndexedDB) en mode local ; vider les données du site la supprime. Export/import JSON disponible. En mode serveur, c'est SQLite côté serveur qui fait foi (voir `docs/DEPLOIEMENT-SERVEUR.md`).
- Le serveur local est mono-utilisateur, mono-monde ; pas de TLS, pas de Caddy, pas de déploiement VPS dans ce sprint. La procédure est dans `docs/DEPLOIEMENT-SERVEUR.md`.
- Pas de 3D, pas de LLM, pas de rétention (cadeau, série, ordres). Le backlog détaille les sprints cibles.
- IA **estimée** : les rivales lisent le public et leurs observations, pas les défenses/ressources exactes ; `full` est un mode debug. Rapport d'espionnage joueur partiel (B3 : compteurs, pas de détail par type), combat **agrégé** (B6).
- Sauvegarde **v4** : les v2 et v3 sont migrées ; mémoire, intel, débris et rapports de mission commencent vides si absents.
- Joueur : rappel, stationnement, recyclage, expédition et rapports de mission livrés (B5) ; restent hors périmètre les lunes/phalange, la paix joueur et la capture (B4/B9).
- La galaxie est en **vision joueur complète** ; les IA estiment leurs rivaux, le brouillard joueur reste B15. Les 250 systèmes sont listés, seules les positions habitées et libres proches sont détaillées.
- Long game : combats après l'année 3, 0 déficit final, 0 capitale bloquée sans Nanite sur les graines 7 et 42 (`docs/LONG-GAME.md`). Le directeur n'a pas d'effet mesurable sur le rythme des combats (delta 0).

## Conception

- [Mécaniques OGame et formules](docs/MECANIQUES-OGAME.md)
- [Game design](docs/GAME-DESIGN.md)
- [Données : bâtiments, recherches, vaisseaux, défenses, objets](docs/DATA-ITEMS.md)
- [Interface et schémas](docs/UI.md)
- [IA et simulation persistante](docs/IA-ET-SIMULATION-PERSISTANTE.md)
- [Plan de développement long](docs/DEV-PLAN.md)
- [Assets : SVG, images générées, 3D, spritesheets](docs/ASSETS.md)
- [Références visuelles et fonds](docs/REFERENCES.md)

## Direction

- Temps réel ×1, partie de plusieurs mois, quelques minutes par jour.
- 10 empires IA, guerres IA-IA, raids hors ligne, rapport de retour.
- Menus au centre, 3D pour la carte, les flottes et les combats.
- 1 galaxie de 250 systèmes, 3 à 5 nids pirates.
- LLM via API (DeepSeek / Gemini Flash) pour la personnalité et la diplomatie, jamais pour les ticks.
- Rétention façon Dokkan : cadeau quotidien, série, ordres, gel de série, bonus de retour.

## État

- Sprint 0 : moteur, catalogue, IA, combat, CLI, tests, déterminisme et rattrapage vérifiés.
- Conception écrite et sourcée ; wireframes ASCII dans [docs/UI.md](docs/UI.md).
- Deux SVG de base : fond étoilé et silhouettes de vaisseaux.
- Génération raster reportée : les prompts sont prêts dans `docs/ASSETS.md`.

## Prochaine étape

Phase UI du DEV-PLAN : les menus par-dessus ce moteur. Le moteur expose `createSimulation`, `advanceTo`, `snapshotDay` et `buildReport` pour brancher un client ou un serveur sans réécrire la simulation.

## Stack prévue

Vite, TypeScript strict, React, Three.js, Node, SQLite/PostgreSQL, WebSocket, Vitest, Playwright.
