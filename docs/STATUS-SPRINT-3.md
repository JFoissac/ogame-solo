# Statut Sprint 3 — clos le 29/11/2026

Ce document remplace l'état d'interruption du 28/11. Le Sprint 3 (serveur autoritaire) est
vérifié, commité et empaqueté. Ce qui reste ouvert est listé en fin de page et n'appartient plus
au périmètre du sprint.

## Point de départ de la reprise

- Dépôt : `C:\Bureau\Dev\ogame-solo`
- Base : dernier commit Sprint 2 `44cbf01`
- Le worktree Sprint 3 contenait du travail non commité et des fins de ligne mélangées
  (CRLF/LF) ; elles ont été réalignées sur l'index Git avant commit pour garder un diff lisible.

## Portes relancées le 29/11 sur l'état courant

| Commande | Résultat |
|---|---|
| `pnpm verify` (typecheck + lint + test) | 0 erreur, 238 tests / 28 fichiers |
| `pnpm bench` | 2 440 ms de médiane, hash `858e6eedfc40d4e1` |
| `pnpm verify:long` | 18/18 rattrapages identiques |
| `pnpm verify:decade` | PASS, `3e4e9c14dc73eb18` / `66f7c9224afb6106` |
| `pnpm build` | 119,07 Ko gzip (mode local) |
| Build `VITE_GAME_MODE=server` | 100,50 Ko gzip |
| `pnpm test:e2e` | 5/5 |
| `pnpm test:e2e:server` | 1/1 |
| `pnpm verify:server:crash` | commande validée conservée après `kill -9`, doublon non rejoué |
| `pnpm verify:server:backup` | `VACUUM INTO` + restauration, séquence conservée |
| `pnpm test:server` | 10 tests (protocole, auth, idempotence, migration, rattrapage 30 j) |

## Docker (prouvé, plus « incertain »)

- `docker build -t ogame-solo:sprint3 .` aboutit ; l'étape finale construit le client en mode
  serveur (100,50 Ko gzip).
- Conteneur lancé avec `GAME_PASSWORD`, volume `ogame-solo-test-data` monté sur `/data` :
  healthcheck Docker `healthy`, `/api/health` 200, `/` 200.
- Auth réelle dans le conteneur : `/api/world` 401 sans cookie, 200 après `POST /api/login`,
  en-têtes CSP et compagnie présents.
- Persistance : `docker stop` (SIGTERM, sauvegarde finale) puis `docker start` ; `gameMs` repart
  de la valeur sauvegardée et `world.sqlite` est présent dans le volume.

## Reste ouvert (hors sprint)

1. Écran « nouvelle partie » côté serveur : le monde reste créé au premier démarrage avec la
   graine 42 et l'empire 0. C'est le prochain chantier, pas une régression du sprint.
2. Sessions en mémoire : un redémarrage serveur déconnecte les clients (le monde persiste).
3. Aucun déploiement VPS, aucun TLS/Caddy/DNS.
4. Mémoire du serveur toujours non mesurée au profileur ; seul le temps de rattrapage est mesuré.
5. `tsx` reste utilisé au runtime du conteneur : image plus grosse que nécessaire.

## État des processus

- Conteneur de test `ogame-solo-test` créé pour la preuve Docker, image `ogame-solo:sprint3`.
- Aucun serveur de développement ni build Docker laissé en cours.
