# Architecture — Héritage Stellaire

État au **5 décembre 2026**, arbre de travail `mcp-live` (`157f05d`, phase 7 en cours).
La production tourne encore sur `acbdd6a` (`saveVersion` 15) ; le staging est la cible
des phases admin/MCP et monde vivant (`saveVersion` 18). En cas de doute, **le code fait foi** : ce
document décrit les fichiers réels, pas l'intention.

Sommaire : [vue d'ensemble](#1-vue-densemble) · [monorepo](#2-monorepo) ·
[catalogue](#3-packagesdata--le-catalogue) · [moteur](#4-packagessim--le-moteur) ·
[serveur](#5-appsserver--le-serveur-autoritaire) · [admin](#6-panneau-admin) ·
[mcp](#7-serveur-mcp) · [client web](#8-appsweb--le-client) ·
[flux](#9-flux-typiques) · [déploiement](#10-déploiement-et-exploitation) ·
[tests](#11-tests-et-portes) · [limites](#12-invariants-et-limites-connues) ·
[carte des fichiers](#13-carte-des-fichiers)

## 1. Vue d'ensemble

```text
 Navigateur (jeu)                    Navigateur (admin)          Claude Desktop / Cursor
 React 19 + Vite + Three.js          /admin (MPA séparée)                 |
      |  HTTPS / WSS                       |  HTTPS                       | stdio (MCP)
      v                                    v                              v
 ┌──────────────────────────── Caddy (TLS, HSTS, proxy) ───────────────────────────┐
 │                           127.0.0.1:8787                                        │
 └───────────────────────────────────┬─────────────────────────────────────────────┘
                                     v
                    Node 22 — @ogame/server (autoritaire)
        HTTP /api/*   ·   WebSocket /ws   ·   /admin + assets   ·   worker LLM
             |                    |                    |                 |
             |                    |                    |                 +--> DeepSeek / Gemini
             v                    v                    v                    (hors tick, optionnel)
      @ogame/sim            @ogame/sim            admin.sqlite
      (monde en RAM)        (monde en RAM)        sessions + audit
             |                    |
             +---------+----------+
                       v
        data/world.sqlite (pseudo par défaut)
        data/worlds/<slug>.sqlite (autres pseudos)
        SQLite WAL — source de vérité
```

Trois idées portent toute l'architecture :

1. **Le serveur est seul maître du temps.** Le moteur ne lit jamais l'horloge : le
   serveur lui pousse `advanceTo(gameMs)`. Fermer l'onglet n'arrête pas le monde.
2. **Un monde = un fichier SQLite.** Chaque pseudo a son monde ; la base historique
   `world.sqlite` reste rattachée au pseudo par défaut (`jeff`). Le panneau admin et le
   MCP live sont des **clients** de l'API admin, pas des accès directs au moteur.
3. **Tout ce qui est décisif est exact et déterministe** : millisecondes entières,
   ressources en milli-unités, arithmétique rationnelle `BigInt`, hash de monde. Même
   graine + mêmes commandes = même hash.

Aucune base externe, aucune file de messages, aucun CDN : un conteneur, un volume,
Caddy devant.

## 2. Monorepo

pnpm workspaces (`pnpm-workspace.yaml`), TypeScript strict, Node ≥ 22.18.

| Paquet | Rôle | Point d'entrée |
|---|---|---|
| `packages/data` | Catalogue statique : bâtiments, recherches, vaisseaux, défenses, objets, capacités + validation | `src/index.ts` |
| `packages/sim` | Moteur pur : état, commandes, économie, vols, combats, IA, rétention, migrations | `src/index.ts` |
| `apps/server` | Service autoritaire : HTTP, WS, SQLite, auth, admin, worker LLM | `src/main.ts` |
| `apps/web` | Interface React/Vite : jeu + page admin séparée | `src/main.tsx`, `src/admin/main.tsx` |
| `apps/cli` | Harnais de simulation (seule couche qui lit l'horloge réelle) | `src/main.ts` |
| `apps/mcp` | Serveur MCP stdio : sandbox en RAM, mode live via l'API admin | `src/main.ts` |
| `scripts` | Portes de vérification et outillage ops | `scripts/ops/*`, `scripts/verify-*.ts` |
| `deploy` | Caddyfile et unités systemd de sauvegarde | `deploy/*` |

Dépendances autorisées : `web` → `sim`, `data` ; `server` → `sim`, `data` ; `sim` →
`data` uniquement. `sim` n'importe ni Node, ni DOM, ni `three`.

## 3. `packages/data` — le catalogue

Version de règles `ruleset-5`. Contenu vérifié dans le code :

| Table | Nombre | Fichier |
|---|---|---|
| Bâtiments | 19 (dont `llmCore`, `diplomaticOutpost`) | `src/buildings.ts` |
| Recherches | 20 (dont `aiInference`, `orbitalBallistics`, `artificialDiplomacy`) | `src/research.ts` |
| Vaisseaux | 17 | `src/ships.ts` |
| Défenses | 10 (dont `orbitalSentinel`, `radar`) | `src/defenses.ts` |
| Objets | 14 | `src/items.ts` |
| Capacités de stockage | 41 niveaux (0–40) | `src/capacity.ts` |

Le catalogue est **donnée pure** : coûts, facteurs de croissance, prérequis, structure,
bouclier, attaque, soute, vitesse, carburant, tirs rapides, variantes de moteur, champs.
`src/validate.ts` vérifie au chargement l'unicité des ids, la cohérence des prérequis et
l'absence de cycles. Les valeurs de `docs/DATA-ITEMS.md` priment sur les commentaires
historiques (D14).

## 4. `packages/sim` — le moteur

### 4.1 Pureté

- aucun import Node/DOM/réseau, aucune lecture d'horloge ;
- temps en **millisecondes entières**, époque 0 ;
- ressources en **milli-unités** (`60 métal = 60_000`) ;
- puissances et racines en `BigInt` (`math.ts`), jamais `Math.pow`/`sqrt` décisifs ;
- aucune allocation dépendante du temps mural.

### 4.2 Modules

| Fichier | Responsabilité |
|---|---|
| `state.ts` | `World`, empires, planètes, `DEFAULT_CONFIG`, `createWorld`, hash d'état |
| `commands.ts` | type `PlayerCommand` (33 variantes) et application validée |
| `rules.ts` | prérequis, files de construction/recherche, annulations, colonisation, exemplaires multiples |
| `economy.ts` | production, énergie, crawlers, fusion, plafonds, accumulation analytique |
| `formulas.ts` | coûts, temps, débits, énergie, Tokens, capacités |
| `math.ts` | rationnels `BigInt`, racine entière, distance, temps de vol, carburant |
| `events.ts` | file de priorité (temps, séquence) |
| `engine.ts` | `Simulation.advanceTo` : saut d'événement + accrual |
| `flight.ts`, `flight/` | lancement, navigation, arrivées, attaques, rappels, recyclage, expéditions |
| `combat.ts`, `combat-log.ts`, `combatReplay.ts` | combat 6 rounds, journal, rejeu exact |
| `retention.ts`, `retention/` | cadeau quotidien, série, ordres, décret, pack de retour, événements, objets |
| `tokens.ts` | Tokens du joueur : accumulation, plafond, crédits |
| `preorders.ts` | file de pré-commande bâtiment payée en Tokens |
| `ai/` | personnalités, économie, militaire, diplomatie, directeur, ops |
| `worldEvents.ts` | événements de monde : tirage par graine, site, effets physiques localisés, options, expiration |
| `migrate.ts` | migrations `saveVersion` 2 → 18 |
| `invariants.ts` | vérifications structurelles (planètes, files, flottes, ressources) |
| `sim.ts` | harnais de simulation, séries journalières, hash |

### 4.3 Boucle événementielle

`World.queue` est une file de priorité ordonnée par `(atMs, seq)`. `advanceTo(t)` :

1. dépile chaque événement dû, en avançant d'abord l'économie jusqu'à sa date ;
2. applique l'événement (fin de chantier, arrivée de flotte, retour, combat, etc.) ;
3. répète jusqu'à `t`, puis accumule les ressources jusqu'à `t`.

Conséquence : un rattrapage de 30 jours coûte le **nombre d'événements**, pas 30 jours de
boucle. Un intervalle découpé en 2, 3 ou 90 morceaux donne le même état (accrual additif
avec reste entier). Le hash est recalculé après chaque tick ; s'il change, le serveur
diffuse.

### 4.4 Déterminisme et migrations

- RNG dérivé par usage (`deriveRng(seed, flux, id)`), jamais un générateur global ;
- combat rejouable : le journal (`CombatReplayLog`) suffit à rejouer sans recalculer ;
- `migrateWorld` accepte les versions 2 à 18 et refuse tout le reste ;
- une baisse de `seq` ou de `saveVersion` dans `/api/world` signale un remplacement de
  partie, pas une migration.

## 5. `apps/server` — le serveur autoritaire

### 5.1 Configuration (`src/config.ts`)

| Variable | Défaut | Rôle |
|---|---|---|
| `GAME_PASSWORD` | obligatoire | mot de passe du jeu (scrypt, sessions 30 j) |
| `GAME_OPEN_ACCESS=1` | — | accès public sans mot de passe (prod actuelle) |
| `PORT`, `HOST` | 8787, `0.0.0.0` | écoute |
| `DATA_DIR` | `data` | volume des bases |
| `DB_PATH` | `DATA_DIR/world.sqlite` | base historique |
| `DEFAULT_PLAYER_PSEUDO` | `jeff` | pseudo rattaché à la base historique |
| `MAX_OPEN_WORLDS` | 12 | bases ouvertes simultanément (LRU) |
| `MAX_WORLDS` | 300 | plafond de bases stockées |
| `GAME_TIME_SCALE` | 1 | multiplicateur temps réel |
| `PUBLIC_ORIGIN` | — | origine autorisée (CSRF/WebSocket) |
| `ADMIN_ENABLED=1` | — | active le panneau admin |
| `ADMIN_PASSWORD` | — | obligatoire si admin, doit différer du jeu |
| `ADMIN_API_TOKEN` | — | jeton `X-Admin-Token` du MCP live |
| `APP_ENV` | déduit de `NODE_ENV` | étiquette `staging|production|development` |
| `ALLOW_WORLD_DELETE`, `ALLOW_TIME_WARP`, `ALLOW_DEV_GRANT`, `ALLOW_ADMIN_COMMANDS` | — | lèvent les gardes prod, route par route |
| `OPS_TOKEN` | — | jeton de `/api/metrics` (endpoint muet sans lui) |
| clés LLM (`DEEPSEEK_*`, `GEMINI_*`) | — | worker optionnel |

`APP_ENV` n'influence **aucune** garde : les refus prod se basent sur
`NODE_ENV=production`. C'est volontaire — un staging tourne en `NODE_ENV=production`
pour tester les mêmes chemins, mais affiche `STAGING`. L'étiquette est exposée par
`GET /api/admin/me`, pas par `/api/health`.

### 5.2 Mondes (`src/worlds.ts`)

- `data/world.sqlite` : base historique du pseudo par défaut ;
- `data/worlds/<slug>.sqlite` : un fichier par autre pseudo (`[a-z0-9_-]{2,24}`) ;
- `WorldManager` garde un cache LRU (`MAX_OPEN_WORLDS`), ouvre à la demande, ferme le
  moins récent, refuse un pseudo inconnu **sans créer de fichier** ;
- `has(slug)` vérifie le disque avant toute ouverture (utilisé par l'admin) ;
- `listStoredWorlds()` liste sans ouvrir ; `backupFiles(slug)` expose les sauvegardes ;
- `reset` passe par `resetToWaiting` (VACUUM INTO puis monde neuf) ; `delete` refuse le
  monde par défaut.

### 5.3 `GameService` (`src/game.ts`)

Une instance par monde ouvert.

- `tick(wallNow)` : `delta × timeScale`, plafonné à 10 ans ; `llm.beforeTick`, puis
  `sim.advanceTo`, puis `llm.afterTick` ; hash ; `notify()` si changement ; sauvegarde
  toutes les 15 s (`SAVE_INTERVAL_MS`).
- `setTimeScale(1..1000)` : échelle globale, appliquée aux mondes ouverts et futurs.
- `command(commandId, cmd, wallNow, baseSeq)` : tick d'abord, **idempotence** par
  `commandId` (le résultat est rejoué), `baseSeq` périmé → `409 STALE_SEQ`, application,
  sauvegarde, réponse.
- `snapshot()` : état complet pour `/api/world` (séquences, hash, monde).
- `newGame`, `replaceGame` (sauvegarde puis monde neuf), `exportSave`, `backup`.

### 5.4 Stockage (`src/storage.ts`)

SQLite via `node:sqlite`, **WAL**. Tables :

| Table | Contenu |
|---|---|
| `world` | état sérialisé, `seq`, `hash`, `game_ms`, `updated_at` |
| `command` | journal des commandes + résultat JSON (idempotence) |
| `meta` | métadonnées (`saveVersion`, drapeaux) |
| `session` | sessions de jeu (hash de jeton) |
| `llm_job`, `llm_message`, `llm_cache`, `llm_usage` | worker LLM (rétention 30/90 jours) |

Sauvegarde à chaud : `VACUUM INTO` (fichier unique restaurable), jamais une copie du
fichier WAL à chaud. Le serveur refuse de démarrer sur une base dont l'`integrity_check`
échoue.

### 5.5 HTTP et WebSocket (`src/server.ts`)

| Route | Rôle |
|---|---|
| `GET /api/health` | santé, `seq`, `hash`, `gameMs`, `worlds`, `timeScale` (pas `appEnv` : il est sur `/api/admin/me`) |
| `POST /api/login`, `/api/logout` | mot de passe du jeu |
| `POST /api/player/enter`, `GET /api/player/me` | choix du pseudo (cookie `ogame_player`) |
| `GET /api/world` | snapshot complet du monde du joueur |
| `POST /api/command` | commande validée (`validatePlayerCommand`) |
| `POST /api/newgame`, `/api/replace`, `GET /api/export` | cycle de vie de la partie |
| `POST /api/changelog/seen` | état de lecture du changelog |
| `GET /api/metrics` | métriques ops, protégées par `OPS_TOKEN` |
| `/ws` | abonnement au monde ; diffusion sur changement |
| `/admin`, `/api/admin/*` | panneau admin (voir §6) |

Le WebSocket vérifie l'origine ; la diffusion est **par monde** (`socketWorlds`). Un
ticker `setInterval(..., 1_000)` appelle `manager.tickAll()` : c'est la seule horloge du
système. Le client reçoit l'état complet, pas des deltas — simple et sûr, la taille reste
raisonnable pour un monde solo.

Authentification jeu : mot de passe scrypt, rate limit 5 essais/60 s par IP, session
30 jours (`ogame_session`, HttpOnly, SameSite=Strict, Secure si HTTPS). `GAME_OPEN_ACCESS=1`
saute le mot de passe mais garde le cookie pseudo.

### 5.6 Worker LLM (`src/llm/`)

- Hors boucle de tick : `beforeTick` injecte les décisions déjà prêtes, `afterTick`
  enfile les nouveaux besoins ; le réseau vit dans son propre timer.
- `config.ts` (clés, budget mensuel), `providers.ts` (DeepSeek, Gemini), `worker.ts`
  (jobs, retry, cache), `service.ts` (façade vers `GameService`), `validation.ts`
  (sorties structurées), `prompt.ts`.
- `world_event_text` : rédige un événement de monde à partir des seuls faits du moteur
  (site, pertes, débris estimés, options) ; schéma JSON strict et repli gabarit.
- Sans clé ou budget épuisé : plan déterministe, zéro appel. Le jeu ne dépend jamais du
  LLM.

## 6. Panneau admin

Fichiers : `apps/server/src/admin/{auth,store,routes,audit}.ts`, `apps/web/src/admin/`,
`apps/web/admin.html`.

- **Base séparée** `admin.sqlite` (600) : `admin_session`, `admin_audit`, `admin_flags`.
  Aucune écriture directe dans les mondes : tout passe par `GameService`.
- **Auth** : mot de passe admin (scrypt, distinct du jeu), cookie `ogame_admin` 24 h
  renouvelé à l'usage, ou `X-Admin-Token` pour le MCP. Rate limit 5/15 min.
- **Audit** : chaque écriture est journalisée avant réponse (acteur `cookie`/`token`,
  action, résultat, slug, payload sans secret, IP hachée).
- **Routes** : lecture (`me`, `worlds`, `summary`, `inspect`, `invariants`, `tuning`,
  `commands`, `backups`, `llm`, `ai/empires`), écriture (`tuning`, `events`,
  `events/:id` DELETE, `gifts`, `grant`, `ai/trigger`, `llm`, `llm/drain`, `reset`,
  `delete`, `backup`), outillage (`command`, `command/batch`, `dev/time-scale`,
  `dev/advance`).
- **Gardes** : en `NODE_ENV=production`, reset/delete exigent `ALLOW_WORLD_DELETE=1`,
  l'avance de temps et les déclencheurs IA `ALLOW_TIME_WARP=1`, `grant`
  `ALLOW_DEV_GRANT=1`, les commandes joueur `ALLOW_ADMIN_COMMANDS=1`.
- **UI** : MPA Vite (`admin.html`, entrée `admin`), servie sous `/admin*` avec
  `no-store` et `X-Robots-Tag: noindex`, sélecteur de monde, onglets Ops / Mondes / LLM /
  IA / LiveOps, responsive 1440/375, code admin absent du bundle joueur.

## 7. Serveur MCP

`apps/mcp` parle **stdio** (stdout = protocole, logs sur stderr).

- **Sandbox** (`MCP_MODE=sandbox`, défaut) : monde en RAM (`createWorld` + `Simulation`),
  aucun fichier, aucun port, aucun réseau. 10 checkpoints, avance max 168 h par appel.
- **Live** (`MCP_MODE=live`) : relaie les outils vers `/api/admin/*` avec
  `X-Admin-Token`. Garde de démarrage : variables obligatoires, `MCP_LIVE_CONFIRM=1`,
  refus si `appEnv=production`, monde obligatoire et vérifié. Intégré dans l'arbre de
  travail au 5 décembre, pas encore en production.
- Outils : `sim_advance`, `sim_set_time_scale`, `sim_checkpoint`, `game_get_summary`,
  `game_inspect`, `game_command`, `game_batch_commands`, `admin_update_tuning`,
  `admin_liveops`, `admin_grant`, `sim_check_invariants`, `sim_auto_play`.
- Détail et configuration client : `docs/MCP.md`.

## 8. `apps/web` — le client

- **Port `GameSession`** (`src/session/types.ts`) : `getView`, `subscribe`, `command`,
  `refresh`, previews, `combatReplay`. Deux implémentations : `LocalGameSession`
  (IndexedDB, mode hors serveur) et `RemoteGameSession` (HTTP + WebSocket).
- **Aucune bibliothèque d'état** : le store maison notifie via `subscribe` ;
  `gameContext.ts` expose la session aux écrans.
- **Routeur par hash** maison (`App.tsx`), 12 écrans : Aujourd'hui, Empire, Bâtiments,
  Recherche, Chantier, Flotte, Galaxie, Lune, Rapports, Diplomatie, Réglages, Aide.
  Plus `#/demo3d` (banc d'essai 3D, non lié).
- **Rendu** : ressources vivantes (`liveResources.ts`), previews de coûts/vols,
  illustrations SVG originales, audio (`audio/`), tutoriel (`tutorial.ts`), glossaire.
- **Admin** : entrée Vite séparée (`admin.html`), lazy-loadée, aucun composant partagé
  avec le jeu au-delà des styles de base.
- **Build** : `vite.config.ts` avec deux entrées (`main`, `admin`) ; `VITE_GAME_MODE=server`
  en production ; assets hashés, servis par le serveur Node derrière Caddy.

## 9. Flux typiques

### 9.1 Une commande joueur

```text
UI (écran) → session.command(cmd)
  → POST /api/command { commandId, baseSeq, command }
    → auth + validation (protocol.ts)
    → GameService.command : tick, idempotence, baseSeq
    → applyCommand (sim) : validation métier, débit, file/événement
    → store.saveWorld (transaction) + journal command
    → réponse { ok, seq, hash } ; broadcast WS si hash changé
```

Une commande refusée est **journalisée avec son résultat** : la rejouer avec le même
`commandId` renvoie le même refus, sans double débit.

### 9.2 Un tick

```text
setInterval 1 s → WorldManager.tickAll()
  → GameService.tick(now)
    → gameDelta = min(delta × timeScale, 10 ans)
    → llm.beforeTick → sim.advanceTo → llm.afterTick
    → hash ; si changement : notify → WS broadcast
    → toutes les 15 s : saveWorld
```

### 9.3 Nouveau joueur / nouveau monde

`POST /api/player/enter { pseudo }` → cookie `ogame_player` → à la première commande,
`WorldManager` crée `data/worlds/<slug>.sqlite` avec `createWorld` (10 empires, graine
fournie) → `started=false` jusqu'à la fondation. Le pseudo par défaut utilise la base
historique. `replace` sauvegarde l'ancien monde avant d'en créer un neuf.

### 9.4 Écriture admin

`POST /api/admin/worlds/<slug>/tuning` → auth admin → `has(slug)` → `service.tick()`
(rattrapage) → `applyAdminAction` → `saveNow` → audit → réponse. En prod, la garde
répond `403` avant toute ouverture si le drapeau manque.

### 9.5 MCP live

Claude Desktop → stdio → `apps/mcp` → HTTPS `/api/admin/*` → mêmes routes, même audit,
acteur `token`. Le jeton n'apparaît jamais dans les logs ni dans une sortie d'outil.

## 10. Déploiement et exploitation

- **Image** : `Dockerfile` multi-étapes (build web + typecheck, dépendances prod, runtime
  `node:22-bookworm-slim`, utilisateur `node`, volume `/data`, healthcheck HTTP).
- **Compose prod** : `docker-compose.yml`, `127.0.0.1:8787`, `mem_limit: 512m`,
  `no-new-privileges`, `cap_drop: ALL`, logs rotés.
- **Staging** : `docker-compose.staging.yml`, port 8891, `APP_ENV=staging`, mêmes gardes
  prod que la prod (sauf drapeaux explicites).
- **Caddy** : `deploy/Caddyfile`, TLS, HSTS, `/api` et `/ws` proxifiés, assets immuables,
  API `no-store`.
- **Sauvegardes** : `ogame-backup.timer` (04:16), `scripts/ops/backup.mjs` (VACUUM INTO
  + gzip), `verify-restore.ts` / `verify-restore-wal.mjs` pour prouver la restauration.
- **Ops** : `scripts/ops/deploy.sh`, `rollback.sh`, `staging.sh`, `check-db.mjs`,
  `watchdog.sh` ; images de rollback conservées par déploiement.
- **Règle d'or** : ne jamais copier `world.sqlite` à chaud (WAL) ; passer par
  `VACUUM INTO` ou une sauvegarde applicative.

## 11. Tests et portes

| Commande | Couverture |
|---|---|
| `pnpm verify` | typecheck + lint + tests moteur/web (Vitest) |
| `pnpm test:server` | SQLite, protocole, auth, crash, admin, migrations |
| `pnpm test:e2e` / `test:e2e:server` | Playwright (UI locale / serveur) |
| `pnpm verify:long` | rattrapage 18/18 (3 graines × 6/10 empires × 3 découpages) |
| `pnpm verify:decade` | 10 ans, graines 7 et 42 |
| `pnpm verify:combat`, `verify:moons` | cohérence combat, lunes |
| `pnpm bench` | performance moteur, hash stable |
| `pnpm verify:perf`, `verify:memory`, `verify:soak` | profiling, mémoire, soak |
| `pnpm verify:restore`, `verify:prod-save` | sauvegarde/restauration réelle |

Le staging se valide par un parcours navigateur réel (1440 et 375) avec captures, pas
seulement par les tests.

## 12. Invariants et limites connues

- **Temps** : jamais de recul ; `advanceTo(t)` avec `t < nowMs` lève.
- **Ressources** : jamais négatives, plafonnées au stockage, surplus perdu compté dans
  `overflowLost` (diagnostic non hashé).
- **Énergie** : pas de batterie ; rationnement proportionnel ; fusion coupée à deutérium
  zéro.
- **Annulation** : rembourse 100 % du coût payé (pas les Tokens d'une pré-commande déjà
  facturée, sauf niveau déjà atteint).
- **Déterminisme** : mêmes entrées = même hash ; les migrations ne changent pas le hash
  à elles seules.
- **Limites** : fps 60/30 non mesurés sur GPU réel (mesures logicielles ≈ 9 fps carte,
  ≈ 5,3 combat) ; playtest externe jamais fait ; IA « estimée » (pas de lecture exacte
  des défenses) ; pas d'élimination/défaite ; LLM sans appel payant réel en prod.
- **Prod actuelle** : `acbdd6a`, `saveVersion` 15, admin et MCP absents ; le staging
  `157f05d` est en v17.

## 13. Carte des fichiers

```text
packages/data/src/        catalog.ts, buildings.ts, research.ts, ships.ts,
                          defenses.ts, items.ts, capacity.ts, validate.ts
packages/sim/src/         state.ts, commands.ts, rules.ts, economy.ts, formulas.ts,
                          math.ts, engine.ts, events.ts, flight.ts, flight/,
                          combat.ts, combat-log.ts, combatReplay.ts, retention.ts,
                          retention/, tokens.ts, preorders.ts, ai/, migrate.ts,
                          invariants.ts, sim.ts, hash.ts
apps/server/src/          main.ts, server.ts, game.ts, worlds.ts, storage.ts,
                          protocol.ts, auth.ts, players.ts, config.ts, log.ts,
                          admin/{auth,store,routes,audit}.ts, llm/{config,providers,
                          worker,service,prompt,validation,types}.ts
apps/web/src/             App.tsx, gameContext.ts, actions.ts, session/{types,
                          localSession,remoteSession,save}.ts, screens/, components/,
                          render/ (3D), galaxy/, styles/, audio/, admin/
apps/mcp/src/             main.ts, backend.ts, live.ts, sandbox.ts, tools.ts,
                          validation.ts, summary.ts
apps/cli/src/             main.ts (harnais de simulation)
scripts/ops/              backup.mjs, deploy.sh, rollback.sh, staging.sh,
                          verify-restore.ts, verify-prod-save.ts, watchdog.sh
deploy/                   Caddyfile, ogame-backup.service, ogame-backup.timer
docs/                      ARCHITECTURE.md (ce fichier), ECONOMIE.md, 3D.md, ...
```

Documents liés : `docs/ECONOMIE.md` (économie complète), `docs/3D.md` (rendu 3D et
fichiers), `docs/MCP.md` (serveur MCP), `docs/EXPLOITATION.md` (runbook),
`docs/DECISIONS.md` (journal des choix).
