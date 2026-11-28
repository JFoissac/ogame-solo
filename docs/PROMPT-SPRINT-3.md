Tu reprends **Héritage Stellaire** après la correction du Sprint 2. Le moteur headless, l'IA v1, le long game et l'interface locale React sont livrés et prouvés ; le prompt de correction `docs/PROMPT-CORRECTION-2.md` a fermé les findings de la revue (portées/galaxie, directeur, appel aux armes, logistique, ticker, accessibilité). Le jeu tourne aujourd'hui **dans le navigateur** : `LocalGameSession`, sauvegarde IndexedDB, aucun serveur.

Ta mission : livrer la **phase 5 du `DEV-PLAN.md` — serveur et persistance** — en local, avec le client branché dessus par le port `GameSession`, sans réécrire les écrans. Le monde doit tourner sans onglet ouvert, survivre à un redémarrage et à un `kill -9`, et le client doit se reconnecter sans divergence. Tu ne déploies **pas** sur le VPS dans ce sprint.

Ordre de grandeur : 1 à 2 semaines à temps plein, 2 à 3 semaines à temps partiel. Le code peut être écrit par des subagents ; la revue, les mesures et les décisions restent au lead.

## 0. État vérifié au départ

Dépôt : `C:\Bureau\Dev\ogame-solo`, branche `master`, dépôt propre, aucun remote. Node ≥ 22.18, pnpm 10.34.5. Le point de code exact est le dernier commit de la correction ; lis `docs/RAPPORT-CORRECTION-2.md` avant de commencer.

Preuves à reproduire :

```bash
pnpm install
pnpm verify
pnpm bench
pnpm sim --seed 42 --days 365 --empires 10
pnpm sim --seed 7 --days 3650 --empires 10
pnpm verify:long
pnpm verify:decade
pnpm build
pnpm test:e2e
```

Attendus après correction : typecheck, lint et tests verts (≥ 213 tests), `verify:decade` PASS sur les graines 7 et 42, 365 jours en moins de 5 s, décennie sous 90 s par graine, build sous 130 Ko gzip, E2E 3/3.

Lis dans cet ordre : `docs/RAPPORT-CORRECTION-2.md`, `docs/RAPPORT-SPRINT-2.md`, `docs/DECISIONS.md` (D36-D50), `docs/BACKLOG.md` (B7, B11, B14), `docs/DEV-PLAN.md` §Phase 5 et §7 (déploiement), `docs/IA-ET-SIMULATION-PERSISTANTE.md` §7.11, `docs/MECANIQUES-OGAME.md` §serveur, puis `apps/web/src/session/types.ts` et `apps/web/src/session/localSession.ts`.

### 0.1 La couture existante

Le port est déjà écrit, ne le casse pas :

```ts
export interface GameSession {
  getView(): GameView;
  subscribe(listener: () => void): () => void;
  command(command: PlayerCommand): Promise<CommandResult>;
  refresh(): Promise<void>;
  getPreviews(): Previews;
  previewUnit(planetId: number, unitId: UnitId, count: number): UnitPreview;
  previewFlight(input: FlightInput): FlightPreviewView | { error: string };
}
```

`LocalGameSession` reste le mode hors ligne. `RemoteGameSession` implémentera le même port. Les écrans, `gameContext`, `previews` et les composants ne changent pas, sauf la porte de connexion et l'indicateur d'état décrits plus bas.

### 0.2 Ce qui n'existe pas encore

Aucun serveur, aucune base, aucun WebSocket, aucune authentification, aucun déploiement, aucun Docker. Aucun multi-utilisateur, aucune 3D, aucun LLM, aucune rétention, aucune diplomatie joueur.

## 1. Mission

À la fin du sprint :

- Un serveur Node autoritaire détient le monde, avance le temps en continu et le persiste dans SQLite.
- Le client React peut jouer contre ce serveur via `RemoteGameSession`, sans changer les écrans ni les commandes.
- Le mode local `LocalGameSession` reste fonctionnel et sauvegardé dans IndexedDB.
- Un redémarrage ou un crash du serveur ne perd aucune commande validée, et le monde rattrape le temps écoulé.
- Un client qui se reconnecte reçoit l'état courant sans divergence ; une commande rejouée n'est jamais appliquée deux fois.
- Aucun secret n'est présent dans le bundle client.
- Le serveur est empaqueté (Docker + compose) et une procédure de déploiement/backup/restauration est écrite, mais **rien n'est déployé sur le VPS**.

### Non-goals explicites

- Déploiement réel sur le Contabo, Caddy, HTTPS, systemd, DNS : sprint séparé, après accord explicite. Interdiction de se connecter au VPS dans ce sprint.
- Multi-utilisateur, comptes, invitations, partage de monde.
- 3D, carte 3D, viewer de combat, canvas.
- LLM, DeepSeek/Gemini, worker, messages générés.
- Rétention, cadeaux, série, ordres, décret, secteur, objets.
- B3 espionnage joueur, B4 diplomatie joueur, B5 flottes avancées, B6 journal tir par tir, B9 élimination, B14 multi-onglets, B15 brouillard joueur.
- Refonte visuelle, nouvel écran de jeu, changement de la boucle quotidienne.

## 2. Contrats à livrer

### S1 — Package serveur

- Nouveau package `apps/server` (`@ogame/server`), TypeScript strict, Node ≥ 22.18, ESM.
- Il importe `@ogame/sim` et `@ogame/data`. Il n'importe **ni React, ni DOM, ni code de `apps/web`**.
- Structure libre mais lisible : configuration, base, stockage du monde, boucle de jeu, auth, HTTP, WebSocket, protocole.
- Aucune duplication du moteur : le serveur appelle `Simulation`, `applyCommand` et `migrateWorld` existants. Si une fonction manque, elle est extraite dans `packages/sim`, pas recopiée.
- Le serveur refuse de démarrer si la configuration obligatoire manque (mot de passe, port, chemin de base). Échec explicite, pas de valeur par défaut silencieuse.

### S2 — Persistance SQLite

- SQLite, un seul fichier (`data/world.sqlite` par défaut), mode WAL, `busy_timeout`, accès mono-écrivain.
- Choix du driver justifié en une ligne dans `DECISIONS.md` (`better-sqlite3` ou `node:sqlite`), avec la version de Node cible et la preuve de build sur Windows et en conteneur. Une seule dépendance runtime ajoutée si nécessaire.
- Tables minimales :
  - `world` : une ligne, `id`, `seed`, `save_version`, `seq`, `state_json`, `hash`, `updated_at`, `game_ms`.
  - `command` : `id` (identifiant client, clé primaire), `seq`, `applied_at`, `game_ms`, `payload_json`, `result_json`.
- Une commande est **commitée avant** que la réponse HTTP soit envoyée. Si le commit échoue, la réponse est une erreur et l'état mémoire est rechargé depuis la base.
- Le monde est écrit à chaque commande appliquée et au plus toutes les 15 s pour les ticks ; `SIGTERM`/`SIGINT` déclenchent une sauvegarde finale et un arrêt propre.
- `migrateWorld` est appelé au chargement ; une sauvegarde v2/v3 doit se charger et se migrer. Une version inconnue refuse le démarrage avec un message clair.
- Aucun secret, token ou mot de passe dans la base en clair.

### S3 — Protocole client/serveur

Même origine, pas de CORS ouvert :

- `GET /api/health` → `{ ok, version, seq, hash, gameMs, uptimeMs }`, sans auth.
- `POST /api/login` → `{ password }` → cookie de session `HttpOnly`, `SameSite=Strict`, `Secure` derrière HTTPS ; réponse générique en cas d'échec.
- `POST /api/logout`.
- `GET /api/world` → `{ saveVersion, seq, hash, world }` (auth requise).
- `POST /api/command` → `{ commandId, command }` → `{ ok, seq, code?, message? }` (auth requise).
  - `commandId` est un UUID généré par le client. Un doublon renvoie le résultat déjà stocké, sans réappliquer la commande.
  - Une commande invalide renvoie `400` avec un code stable ; une commande trop ancienne (`seq` dépassé) renvoie `409` et le client doit se resynchroniser.
  - `selectPlanet` est un état d'interface : il reste **local au client**, il n'est jamais envoyé au serveur.
- `WS /ws` → auth par cookie, vérification d'origine. Le serveur envoie `{ type: 'hello', seq, saveVersion }` puis `{ type: 'state', seq, hash, world }` quand l'état change, au plus 1 fois par seconde. Le client peut envoyer `{ type: 'resync' }`.
- Taille maximale d'un corps de requête : 32 Ko. Toute réponse d'erreur est un JSON stable, sans stack trace.
- Le client applique les snapshots dans l'ordre des `seq` ; un trou déclenche un `GET /api/world`, pas une application partielle.

### S4 — Authentification single-user

- Mot de passe fourni par l'environnement (`GAME_PASSWORD`), jamais dans le dépôt. Hachage `scrypt` avec sel au démarrage, comparaison à temps constant.
- Session : token aléatoire 32 octets, stocké haché côté serveur (mémoire ou table), expiration 30 jours, cookie `HttpOnly`, `SameSite=Strict`, `Secure` si `NODE_ENV=production` derrière TLS.
- Rate limit : 5 tentatives de login par minute et par IP ; verrouillage temporaire au-delà. Limite globale sur `/api/command` (par exemple 120 requêtes/minute).
- Aucun token dans `localStorage`, `sessionStorage`, l'URL ou le bundle. Aucun mot de passe loggé.
- Sans `GAME_PASSWORD`, le serveur refuse de démarrer. En développement, `.env.example` contient une valeur factice, jamais un secret réel.

### S5 — Temps serveur

- Le serveur possède l'horloge. Une boucle (`setInterval` 1 s ou équivalent) appelle `Simulation.advanceTo(now)` avec une horloge injectée.
- Le client ne peut pas avancer le temps en mode serveur. L'échelle de temps debug de l'écran Réglages est masquée ou désactivée en mode serveur ; elle reste disponible en mode local.
- Au démarrage, le serveur recharge le dernier snapshot et rattrape du `game_ms` sauvegardé jusqu'à maintenant. Le rattrapage est borné et journalisé (début, fin, durée, hash).
- Aucune horloge système dans `packages/sim` : le temps est toujours passé en paramètre.
- `GAME_TIME_SCALE` (défaut 1) est une variable d'environnement de debug, documentée, ignorée si absente.

### S6 — Client : `RemoteGameSession`

- `RemoteGameSession` implémente `GameSession` à l'identique. `getView()` renvoie un `GameView` de même forme que le local ; `subscribe` notifie sur chaque snapshot ; `command` envoie `POST /api/command` avec un `commandId` stable par tentative ; `refresh` refait `GET /api/world`.
- `selectPlanet` reste local : il met à jour la vue sans appel réseau.
- `getPreviews`, `previewUnit`, `previewFlight` restent des calculs purs côté client, identiques au mode local. Aucun calcul de coût, de durée ou de combat n'est dupliqué sur le serveur pour l'UI.
- Reconnexion WebSocket automatique avec backoff (1 s, 2 s, 4 s, 8 s, plafond 30 s) ; pendant la coupure, un bandeau « Reconnexion au serveur… » et les actions sont désactivées, pas de bascule silencieuse en local.
- Le mode est choisi explicitement : build `VITE_GAME_MODE=local|server` (défaut `local`), ou détection au démarrage si un serveur est configuré. Jamais de bascule automatique d'un monde serveur vers IndexedDB.
- En mode serveur, un écran de connexion minimal (mot de passe) s'affiche sur `401`. C'est la seule nouvelle vue autorisée ; elle ne contient aucun élément de jeu.
- En mode local, `LocalGameSession` reste le défaut et l'expérience actuelle ne change pas.

### S7 — Sécurité

- Aucun secret dans le bundle : `grep` du mot de passe, du token et des variables d'environnement dans `dist/` doit être vide.
- En-têtes : `Content-Security-Policy` raisonnable pour l'app (scripts same-origin), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` ou `frame-ancestors 'none'`.
- WebSocket : vérification de l'origine et du cookie, fermeture des connexions non authentifiées.
- Pas d'`eval`, pas de `child_process` exposé, pas de stack trace dans les réponses, logs sans cookie ni mot de passe.
- Le serveur écoute sur `127.0.0.1` par défaut ; le conteneur publie le port sur la boucle locale seulement.

### S8 — Empaquetage et procédure

- `Dockerfile` multi-étapes : installation, build web, build serveur, image d'exécution non-root, volume `/data`, healthcheck `/api/health`.
- `docker-compose.yml` : un service, volume nommé ou bind mount, `restart: unless-stopped`, port publié sur `127.0.0.1:8787:8787`, variables par `.env` (non versionné).
- `.env.example` documenté : `GAME_PASSWORD`, `PORT`, `DATA_DIR`, `GAME_TIME_SCALE`.
- `docs/DEPLOIEMENT-SERVEUR.md` : architecture cible (Caddy → statique + `/api` + `/ws` → Node), procédure d'installation, sauvegarde (`VACUUM INTO` ou `.backup`, arrêt/redémarrage), restauration testée, rollback, supervision, ports. Les valeurs spécifiques au VPS restent des placeholders : **aucune connexion au VPS dans ce sprint**.
- `README.md` : commandes locales (`pnpm dev`, `pnpm dev:server`, `pnpm build`, `pnpm test:server`).

### S9 — Tests et preuves

Tests unitaires et d'intégration serveur :

- Protocole : validation des commandes, codes d'erreur, taille limite, JSON invalide.
- Auth : mauvais mot de passe, rate limit, cookie absent, cookie expiré, origine WS refusée.
- Idempotence : la même `commandId` deux fois → une seule dépense, même réponse.
- Redémarrage : commande commitée, arrêt, redémarrage → monde identique au hash près, temps rattrapé.
- Crash : `kill -9` du processus enfant entre deux commandes, redémarrage → aucune commande validée perdue, aucune double application.
- Reconnexion : coupure WebSocket, reconnexion, `seq` cohérent, état identique.
- Déterminisme : même graine + mêmes commandes horodatées dans un harnais à horloge fixe → même hash en local et côté serveur.
- Performance : rattrapage de 30 jours < 2 s ; mémoire du serveur < 200 Mo ; snapshot < 50 ms ; push ≤ 1 Hz.
- E2E serveur : nouvelle partie via serveur, construction, rechargement, reconnexion, une commande après reconnexion ; écrans inchangés ; axe sans critical/serious sur les écrans touchés.
- Migration : une base avec une sauvegarde v3 se charge et se migre.

## 3. Pièges connus

- Ne pas faire avancer le temps deux fois : le tick serveur et le `refresh` client ne doivent pas se cumuler.
- Ne pas répondre avant le commit : une réponse `ok` suivie d'un crash sans écriture est une perte de commande.
- Ne pas rejouer une commande après un timeout client sans `commandId` : double dépense.
- Ne pas sauvegarder tout le monde à chaque seconde : coût inutile ; les ticks se recalculent au redémarrage.
- Ne pas mettre le token dans un cookie non `HttpOnly` pour « simplifier » le WebSocket.
- Ne pas ouvrir le CORS : même origine, proxy Vite en développement.
- Ne pas casser le mode local ni la migration IndexedDB existante.
- Ne pas importer `apps/web` depuis le serveur, ni dupliquer les types de commandes : une seule source.
- Ne pas toucher au VPS, à MediaHub, à Caddy ou au DNS.
- Ne pas ajouter Redis/PostgreSQL : un seul utilisateur, SQLite suffit. Toute dépendance supplémentaire se justifie et se documente.

## 4. Portes de sortie

**Porte A — serveur.** Tous les tests serveur, `pnpm typecheck`, `pnpm lint`, `pnpm build` verts. Protocole, auth, idempotence et migration testés.

**Porte B — persistance.** Redémarrage propre et `kill -9` prouvés ; aucune commande perdue ou dupliquée ; rattrapage 30 jours < 2 s ; hash identique entre reprise et exécution continue dans le harnais à horloge fixe.

**Porte C — client.** `RemoteGameSession` branché, `LocalGameSession` intact, aucune régression des écrans, E2E serveur verte, reconnexion sans divergence, bandeau de coupure, mode local toujours jouable, build sans secret.

**Porte D — sécurité et paquet.** CSP et en-têtes, origine WS, rate limit, aucun secret dans `dist/`, image Docker construite et démarrée en local, healthcheck vert, sauvegarde/restauration testées, procédure écrite.

**Porte E — rapport.** `docs/RAPPORT-SPRINT-3.md` : architecture, choix, preuves chiffrées, limites, dette. `DECISIONS.md` D51 et suivantes (driver, protocole, auth, temps, paquet), `BACKLOG.md` B7 mis à jour, `README.md` à jour. Un commit par incrément validé, aucun push.

À la fin : arrêt net. Pas de déploiement VPS, pas de phase 6, pas de 3D, pas de LLM. Le prompt du déploiement sera écrit depuis ce rapport, avec l'accord explicite de Donwar et l'agent Sentinelle pour le VPS.

## 5. Posture et orchestration

Reprends les règles de `docs/PROMPT-LANCEMENT.md` : subagents pour les modules indépendants, 3 maximum en parallèle, fichiers disjoints, critique externe, boucle « mesure → correction → remesure ». Une étape n'est finie que prouvée. Un critique ne relit jamais son propre code. Les désaccords avec ce prompt vont dans `DECISIONS.md` avec la preuve.

Commence par la porte A : un serveur qui démarre, sert `/api/health`, applique une commande et la persiste. Ensuite l'auth, puis le client, puis le crash test. Ne commence pas par le Docker.
