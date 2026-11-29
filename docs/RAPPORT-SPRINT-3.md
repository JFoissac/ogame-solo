# Rapport — Sprint 3 : serveur et persistance

> **Sprint 3 clos le 29/11/2026.** Portes finales relancées sur l'état commité, build Docker et healthcheck prouvés, travail commité. Reste hors périmètre : déploiement VPS, multi-utilisateur, TLS. Les limites assumées sont listées en fin de rapport.

## Verdict

Le serveur local autoritaire est livré avec SQLite, authentification single-user, HTTP, WebSocket, client `RemoteGameSession`, empaquetage Docker et procédure de sauvegarde/restauration. Le mode local reste le défaut et n'a pas été remplacé. Rien n'a été déployé sur le VPS.

**Non-goals respectés** : aucun déploiement, aucun Caddy/DNS/systemd distant, aucun multi-utilisateur, aucune 3D, aucun LLM, aucune fonctionnalité de rétention ou de diplomatie joueur.

## Architecture

```
apps/web (React, mode local ou VITE_GAME_MODE=server)
   │  HTTP /api + WebSocket /ws, cookie HttpOnly
   ▼
apps/server (@ogame/server)
   ├── GameService : Simulation.advanceTo, applyCommand
   ├── WorldStore : SQLite WAL, transaction commande + monde
   ├── Auth : scrypt + sessions hachées + rate limit
   └── HTTP statique + API + WS (même origine)
        │
        └── packages/sim / packages/data (aucune duplication)
```

Le port `GameSession` n'a pas bougé. `ClientSession` ajoute les méthodes d'écran ; `RemoteGameSession` les implémente, `LocalGameSession` reste fonctionnel. `applyCommand` a été extrait dans `packages/sim/src/commands.ts` pour que le serveur et le local partagent exactement la même validation.

## Preuves

| Commande | Résultat |
|---|---|
| `pnpm test` | 244 tests, 28 fichiers, 0 échec (dont 6 tests « nouvelle partie ») |
| `pnpm typecheck` / `lint` | 0 erreur |
| `pnpm bench` | 2 440 ms (médiane), hash `858e6eedfc40d4e1` |
| `pnpm verify:long` | 18/18 rattrapages identiques |
| `pnpm verify:decade` | PASS graines 7 et 42 (`3e4e9c14dc73eb18` / `66f7c9224afb6106`) |
| `pnpm test:server` | 10 tests : protocole, auth, idempotence, migration, rattrapage 30 j |
| `pnpm verify:server:crash` | `kill -9`, redémarrage, commande conservée, doublon non rejoué |
| `pnpm verify:server:backup` | `VACUUM INTO`, restauration, séquence conservée |
| `pnpm test:e2e` | 5/5 local |
| `pnpm test:e2e:server` | 1/1 : login, écran nouvelle partie, création, commande, reload, hash/seq stables |
| `pnpm build` | 119,07 Ko gzip local |
| Build `VITE_GAME_MODE=server` | 100,50 Ko gzip |
| Scan `dist/` | aucun `GAME_PASSWORD`, token ou mot de passe de test |
| `docker build -t ogame-solo:sprint3 .` | image construite (190 Mo de contenu), build client serveur inclus |
| Conteneur `ogame-solo:sprint3` | healthcheck Docker `healthy`, `/api/health` 200, `/` 200 |
| Auth dans le conteneur | `/api/world` 401 sans cookie, 200 après `POST /api/login` |
| Persistance conteneur | `docker stop` puis `start` : `gameMs` repart de la valeur sauvegardée, `world.sqlite` dans le volume |
| Arrêt conteneur | `docker stop` : `[serveur] arrêt propre, monde sauvegardé.`, code de sortie 0 (Node en PID 1) |
| Nouvelle partie conteneur | volume neuf : `started: false`, puis `started: true` après `POST /api/newgame` (graine 7, empire 2), conservé au redémarrage |

Le test 30 jours du serveur (`GameService.tick`, aucun tick par seconde) s'exécute en **1,4 s** (< 2 s demandé). La mémoire du processus n'a pas été mesurée avec un profileur ; c'est une limite signalée.

## Contrats livrés

### S1 — Package serveur

`apps/server` (`@ogame/server`), TypeScript strict, ESM, dépend de `@ogame/data` et `@ogame/sim`, de `ws` et du `node:sqlite` intégré. Il n'importe ni React, ni DOM, ni `apps/web`. Le moteur n'est pas dupliqué : `applyCommand` et `Simulation` sont partagés.

### S2 — Persistance SQLite

Driver `node:sqlite` (D51), fichier `data/world.sqlite`, WAL, `busy_timeout=5000`, mono-écrivain. Tables `world` et `command` minimales. La commande et le monde sont commités dans la même transaction, avant la réponse. Sauvegarde à chaque commande et toutes les 15 s pour les ticks ; `SIGTERM`/`SIGINT` font une sauvegarde finale. `migrateWorld` est appelé au chargement ; une version inconnue refuse le démarrage.

### S3 — Protocole

- `GET /api/health` public.
- `POST /api/login` cookie `HttpOnly`, `SameSite=Strict`, `Secure` en production.
- `POST /api/logout`.
- `GET /api/world` protégé.
- `POST /api/newgame` protégé : `{seed, empireId}`, crée une partie explicite (D57).
- `POST /api/command` protégé, corps limité à 32 Ko, `commandId` idempotent, `baseSeq` périmé → `409 STALE_SEQ`.
- `WS /ws` authentifié par cookie et origine, `hello` puis `state` au plus 1 Hz, `resync`.
- `selectPlanet` reste local et est refusé côté serveur.
- Erreurs JSON stables, pas de stack trace.

### S4 — Auth

`GAME_PASSWORD` obligatoire, hash `scrypt` salé, comparaison à temps constant, sessions 32 octets stockées hachées, expiration 30 jours. Login limité à 5/min/IP ; commandes à 120/min/IP. Aucun token dans le stockage navigateur.

### S5 — Temps

Boucle serveur de 1 s, horloge injectable, `GAME_TIME_SCALE` (défaut 1), rattrapage borné et journalisé. Le client ne peut pas avancer le temps : `advanceBy` rejette et l'échelle debug est masquée en mode serveur.

### S6 — Client

`VITE_GAME_MODE=local|server`, défaut local. `RemoteGameSession` charge `/api/world`, envoie les commandes avec UUID stable et retry du même id sur erreur réseau, se reconnecte en backoff 1/2/4/8/16/30 s, affiche « Reconnexion au serveur… » et bloque les actions. Écran de login minimal sur 401. Aucune bascule automatique vers IndexedDB.

### S7 — Sécurité

CSP, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`; WS vérifie origine et cookie ; aucun secret dans `dist/` ; pas d'`eval` ni de `child_process` dans le serveur ; logs sans cookie/mot de passe ; écoute `127.0.0.1` par défaut.

### S8 — Paquet

`Dockerfile` multi-étapes (build client serveur, runtime non-root, volume `/data`, healthcheck), `docker-compose.yml` avec port loopback, `.env.example`, `docs/DEPLOIEMENT-SERVEUR.md` (Caddy, backup `VACUUM INTO`, restauration, rollback, supervision). Aucune valeur VPS réelle.

## Limites et dette

- Multijoueur absent : un seul mot de passe, un seul monde, pas de comptes.
- Sessions en mémoire : un redémarrage serveur déconnecte les clients (le monde, lui, est persistant).
- `node:sqlite` est expérimental dans Node ; la cible est Node 22.18+ et le même runtime en conteneur.
- La mémoire du serveur n'a pas été mesurée à 200 Mo ; le test de performance couvre le rattrapage, pas le profil mémoire.
- Le build Docker et le healthcheck sont prouvés sur cette machine (voir tableau). L'image garde `tsx` au runtime pour exécuter le TypeScript du serveur : c'est plus simple, mais l'image embarque les sources et `node_modules` de développement (190 Mo de contenu).
- Le client crée désormais la partie en mode serveur (D57) : `POST /api/newgame`, écran de nouvelle partie, drapeau `started` en base. Remplacer une partie déjà fondée depuis les réglages reste à faire.
- Pas de TLS géré par Node ; Caddy est la cible, hors sprint.
- B3, B4, B5, B6, B9, B14, B15 restent ouverts.

## Prochain sprint

Phase 6/3D selon le DEV-PLAN, ou déploiement VPS après accord explicite de Donwar et de l'agent Sentinelle. Rien n'est commencé ici.
