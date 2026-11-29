# Revue indépendante — Sprint 3 (serveur autoritaire)

Date : 29/11/2026. Base : `032d5b1`, branche `master`.

> Note après Sprint 4 : le cache d'économie D66 a depuis ramené `pnpm bench` à
> 4 492 ms et `pnpm verify:decade` à PASS. F7 reste l'état mesuré de la revue ; voir
> `RAPPORT-SPRINT-4.md` pour les mesures finales. Revue faite sur la copie de
travail `/opt/dev/ogame-solo`, sans toucher à `/opt/apps/ogame-solo` ni au conteneur
`ogame-solo-game-1`.

Périmètre relu : `apps/server/src`, `apps/web/src/session/remoteSession.ts`,
`packages/sim/src/migrate.ts`, `Dockerfile`, tests serveur/web/E2E.

## Verdict

Le cœur du Sprint 3 est solide : SQLite WAL mono-écrivain, commit avant réponse,
idempotence par `commandId`, sessions hachées, origine WebSocket vérifiée, migration
v2 → v3 pure, arrêt propre par `SIGTERM`. Quatre défauts réels ont été corrigés :
remplacement implicite d'une partie fondée, recul d'horloge sur commande refusée,
WebSocket définitivement coupée après logout/login, et porte E2E serveur impossible à
lancer sur ce VPS (port 8787 occupé par la production). Un défaut de fallback statique
a aussi été corrigé.

Deux portes de performance échouent sur ce VPS chargé (bench et décennie). Ce ne sont
pas des régressions de déterminisme : hashes identiques, mêmes résultats. Détail F7.

## Portes relancées (état final)

| Commande | Résultat |
|---|---|
| `pnpm verify` | **vert**, 248 tests / 28 fichiers |
| `pnpm build` | **vert**, JS 119,24 Ko gzip (< 130 Ko) |
| `pnpm test:e2e` | **5/5** |
| `pnpm test:e2e:server` | **1/1** (après F4) |
| `pnpm verify:long` | **18/18** rattrapages identiques |
| `pnpm bench` | **échec environnement** : médiane 7 083 ms > 6 000 ms (hash `858e6eedfc40d4e1`) |
| `pnpm verify:decade` | **échec environnement** : graine 7 113 533 ms > 90 s (hashes `3e4e9c14dc73eb18` / `66f7c9224afb6106`) |

Charge de la machine au moment des mesures : 4 cœurs, `load average` 3,51 / 2,75 /
2,04, RAM 7,8 Go. Les hashes de `bench` et `verify:decade` sont ceux des rapports
Sprint 3 : aucune divergence de comportement.

## Findings

### F1 — Majeur — `POST /api/newgame` remplaçait une partie fondée sans opt-in

**Preuve avant.** `GameService.newGame` ne regardait jamais `this.started`. Un second
appel authentifié écrasait le monde et purgeait la table `command`.

Test rouge ajouté (`apps/server/test/game.test.ts`) :

```text
FAIL GameService > refuse de remplacer une partie fondée sans opt-in explicite
AssertionError: expected [Function] to throw an error
```

**Correctif.** `newGame` exige `replace: true` quand `started` est vrai ; la route HTTP
répond `409 GAME_EXISTS` sans toucher au monde. Le remplacement depuis les réglages
reste un item de backlog (D57), donc aucun client ne passe cet opt-in aujourd'hui.

**Preuves après.** `pnpm vitest run apps/server/test/game.test.ts
apps/server/test/http.test.ts` : 13/13. Le test HTTP vérifie que la graine et la
séquence restent celles de la partie initiale.

### F2 — Majeur — une commande refusée faisait reculer l'horloge de jeu

**Preuve avant.** `command()` appelle `tick()` (qui avance en mémoire), puis sur refus
recharge SQLite. Si le tick n'avait pas encore atteint la fenêtre de sauvegarde de
15 s, le monde rechargeait un `nowMs` antérieur.

Test rouge (`apps/server/test/game.test.ts`) :

```text
FAIL une commande refusée ne fait pas reculer le temps déjà avancé
expected +0 to be 5000
```

**Correctif.** Le tick est persisté (`saveNow`) avant toute mutation de commande. Un
refus recharge donc un état qui inclut le temps déjà avancé. Coût : une écriture SQLite
supplémentaire par commande acceptée ou refusée ; le commit transactionnel reste
inchangé.

**Preuve après.** Le même test passe et vérifie `nowMs === 5000`.

### F3 — Majeur — la WebSocket restait morte après logout puis login

**Preuve avant.** `RemoteGameSession.disconnect()` pose `stopped = true` ; `load()` ne
le remettait jamais à faux. Après reconnexion, `connect()` sortait immédiatement : le
client fonctionnait en HTTP mais sans push temps réel.

Test rouge (`apps/web/test/remoteSession.test.ts`) :

```text
expected [ FakeSocket { ... } ] to have a length of 2 but got 1
```

**Correctif.** `load()` réarme `stopped = false` avant de contacter `/api/world`.
**Preuve après.** `pnpm vitest run apps/web/test/remoteSession.test.ts` : 7/7 ; le test
vérifie deux sockets et `isConnected() === true` après logout/login.

### F4 — Majeur (porte) — `pnpm test:e2e:server` impossible sur le VPS

**Preuve avant.**

```text
Error: http://127.0.0.1:8787/api/health is already used, make sure that nothing is
running on the port/url ...
```

Le port 8787 est occupé par le conteneur de production `ogame-solo-game-1`, qu'il est
interdit de toucher. La configuration E2E et le proxy Vite codaient 8787 en dur.

**Correctif.** `playwright.server.config.ts` accepte `E2E_SERVER_PORT` (défaut 8790) et
`E2E_WEB_PORT` (défaut 5174) ; `VITE_PROXY_TARGET` est transmis à Vite ; `PUBLIC_ORIGIN`
autorise l'origine WebSocket du test. Aucun changement du serveur de production.

**Preuve après.**

```text
pnpm test:e2e:server
Running 1 test using 1 worker
✓ serveur : connexion, commande, rechargement et reconnexion sans divergence (4.8s)
1 passed
```

### F5 — Mineur — une ressource statique absente renvoyait `index.html` en 200

**Preuve avant.** Le handler statique remplaçait tout fichier introuvable par
`index.html`. `/favicon-absent.svg` répondait donc 200 `text/html`, ce qui casse les
icônes et masque les erreurs d'asset.

**Correctif.** Toute route avec extension absente répond `404 application/json` ; seules
les routes applicatives sans extension retombent sur la SPA. Test ajouté dans
`apps/server/test/http.test.ts` (`/assets/absent-*.js`, `/favicon-absent-*.svg`).
Le favicon réel est livré avec la refonte UX (phase B0).

### F6 — Mineur (test) — le test E2E serveur comparait des hashes à des instants différents

Le monde avance en temps réel : entre deux `GET /api/world`, `nowMs`, les restes
d'accumulation et donc le hash changent légitimement. L'assertion `second.hash ===
first.hash` était flaky (échec observé à 3 s d'écart). Le test vérifie désormais la
séquence croissante, l'horloge croissante, la file de construction toujours présente
après rechargement et l'absence d'erreurs page. **Preuve** : `pnpm test:e2e:server` 1/1.

### F7 — Majeur (environnement) — bench et décennie échouent sous charge

`pnpm bench` : médiane **7 083 ms** pour 365 j / 10 empires, plafond 6 000 ms.
`pnpm verify:decade` : graine 7 à **113 533 ms**, plafond 90 s par graine ;
graine 42 à 80 379 ms. Hashes identiques aux rapports Sprint 3
(`858e6eedfc40d4e1`, `3e4e9c14dc73eb18`, `66f7c9224afb6106`).

Cause mesurée : VPS 4 cœurs avec `load average` 3,5 d'autres services. Un rattrapage
serveur de 30 jours après warm-up mesure ~540 ms, et 1,4 s était la valeur du rapport
Sprint 3. Ces portes ne sont pas masquées : elles restent rouges et chiffrées ici.
La cible Sprint 4 (< 5 s) devra être re-mesurée sur une machine moins chargée ou faire
l'objet d'une optimisation mesurée, pas d'un relèvement silencieux de seuil.

### F8 — Mineur — cartes de rate limit et sessions non purgées

`Auth.sessions` et `Auth.attempts` ne sont nettoyés qu'à l'authentification de la clé
concernée ; `commandAttempts` dans `server.ts` ne purge jamais les IP inactives. Sur un
serveur single-user à faible trafic, l'impact est négligeable, mais une fuite lente
existe. Non corrigé (hors besoin immédiat) ; à borner si le serveur devient public.

### F9 — Mineur — push WebSocket complet à 1 Hz

Chaque `broadcast` sérialise et envoie le monde entier. À quelques mois de jeu, cela
peut représenter plusieurs Mo par seconde et par client. Acceptable en single-user
local ; à remplacer par des deltas ou un throttling par taille avant exposition
publique.

### F10 — Mineur — `node:sqlite` expérimental

Node 22.23.5 affiche `ExperimentalWarning: SQLite is an experimental feature`. C'est
assumé par D51 (zéro dépendance native, même binaire Docker). À réévaluer au prochain
changement de version Node.

### Points vérifiés sans défaut

- Auth : `scrypt` salé, comparaison `timingSafeEqual`, token 32 octets haché en mémoire,
  cookie `HttpOnly`/`SameSite=Strict`/`Secure` conditionnel, 401 sans cookie.
- Idempotence : doublon `commandId` renvoie le résultat mémorisé sans rejouer ; séquence
  non consommée par `selectPlanet` ni par un refus.
- Nouvelle partie : drapeau `started` persistant, purge des commandes dans la même
  transaction, séquence strictement croissante (D57).
- Sauvegarde/restauration : `VACUUM INTO` + restauration conserve la séquence
  (`verify:server:backup`).
- SIGTERM : Node en PID 1, `game.close()` sauvegarde puis sort en code 0 (preuve
  Docker du Sprint 3, non rejouée ici pour ne pas toucher la production).
- Origine WebSocket et CSP : origine allowlistée, CSP `default-src 'self'`, pas de
  secret dans le bundle.
- Taille des corps : 32 Ko, 413 stable. Erreurs JSON sans stack trace.
- Migration : v2 → v3 conserve planètes/files/flottes/recherches/relations ; v1 et 99
  refusées ; re-sérialisation stable.

## Commandes de reproduction

```bash
cd /opt/dev/ogame-solo
pnpm verify
pnpm verify:long
pnpm build
pnpm test:e2e
pnpm test:e2e:server          # ports 8790/5174, ne touche pas la production
pnpm bench                    # échoue sous charge : voir F7
pnpm verify:decade            # échoue sous charge : voir F7
```

## Ce qui n'a pas été fait

- Aucun déploiement, aucun redémarrage du conteneur de production, aucune modification
  de `/opt/apps/ogame-solo`.
- Le build Docker n'a pas été relancé pour ne pas solliciter le démon en production ;
  la preuve du Sprint 3 reste valable et le `Dockerfile` n'a pas changé.
- F8, F9, F10 restent documentés, non corrigés.
