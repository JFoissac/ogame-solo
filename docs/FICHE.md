---
titre: FICHE — Héritage Stellaire (ogame-solo)
projet: OgameSolo
role: Jeu de gestion spatiale solo inspiré d'OGame — économie, flotte, galaxie 3D et empires IA sur un serveur autoritaire qui vit 24/7.
stack: ["Node 22 + TypeScript strict, monorepo pnpm", "React 19 + Vite + Three.js (client)", "SQLite WAL via node:sqlite (serveur)", "Docker Compose + Caddy (TLS, en-têtes)", "Vitest + Playwright", "LLM DeepSeek / Gemini Flash hors boucle de tick"]
ports: { prod: 8787, staging: 8891 }
urls: ["https://ogame.169-58-117-253.sslip.io", "https://ogame-staging.169-58-117-253.sslip.io"]
depots: ["/opt/dev/ogame-solo (VPS, dev)", "/opt/apps/ogame-solo (VPS, prod)", "https://github.com/JFoissac/ogame-solo.git", "C:/Bureau/Dev/ogame-solo (PC, en retard)"]
services: ["ogame-solo-game-1 (Docker prod, 127.0.0.1:8787)", "ogame-solo-staging-game-1 (Docker staging, 127.0.0.1:8891)", "Caddy (TLS, proxy /api et /ws)", "ogame-backup.timer (sauvegarde 04:16, gzip)", "ogame-watchdog.timer (contrôle chaque minute)"]
donnees: "SQLite WAL /data/world.sqlite (volume ./data), saveVersion 10 ; sauvegardes gzip dans backups/ ; images Docker de rollback par déploiement"
depend_de: ["Caddy", "GitHub origin", "API LLM DeepSeek / Gemini Flash (optionnelle)"]
sante: "curl -s -o /dev/null -w '%{http_code}' https://ogame.169-58-117-253.sslip.io/api/health ; docker ps --filter name=ogame-solo-game-1"
tests: "pnpm verify (typecheck + lint + tests), pnpm test:server, pnpm test:e2e ; dernier build prod : 502 tests OK (02/12 15:55)"
branche_courante: master
owner: JF
statut: actif
last_reviewed: 2026-12-02
---

# FICHE — Héritage Stellaire (ogame-solo)

## 1. À quoi ça sert

Recréer OGame en solo : un empire spatial qui produit, construit, recherche, colonise et se bat contre 9 empires IA, avec carte et combats en 3D. Le monde vit en continu sur le VPS même onglet fermé ; le joueur y passe quelques minutes par jour. Aucun autre joueur, aucune copie de Gameforge : illustrations SVG originales.

## 2. État actuel

- **Marche** (prod `9283433`, déployée le 02/12 à 16:56) : monde persistant (seq 37), 10 empires / 10 planètes, économie et files, flotte et rapports, galaxie 3D (Table de Guerre, 4 secteurs), 91 illustrations SVG, tutoriel, cadeau quotidien, audio, staging.
- **En chantier** : ordre du tutoriel (branche `fix/gift-tutorial-order`, commit `a40d1b0`), équilibrage début de partie.
- **À venir** : le reste de `docs/BACKLOG.md` ; le multi-utilisateur n'est pas prévu.

## 3. Démarrage / arrêt

```bash
# prod (VPS)
cd /opt/apps/ogame-solo && docker compose up -d --build
docker compose logs -f game
docker compose stop
curl -s http://127.0.0.1:8787/api/health

# sauvegarde / restauration
systemctl list-timers | grep ogame
/opt/apps/ogame-solo/scripts/backup-sqlite.sh
/opt/apps/ogame-solo/scripts/restore-sqlite.sh <fichier.sqlite.gz>

# dev local (PC)
pnpm install && pnpm dev           # UI locale 5173
GAME_PASSWORD=... pnpm dev:server  # API + WS 8787
```

## 4. Architecture

```
navigateur (React 19 + Vite + Three.js)
   | HTTPS / WSS
   v
Caddy (TLS, HSTS, assets immuables, API no-store)
   | 127.0.0.1:8787
   v
Node 22 @ogame/server (autoritaire : HTTP + WS, auth, worker LLM)
   +-- @ogame/sim   moteur pur, sans I/O ni horloge
   +-- @ogame/data  catalogue + validation
   +-- SQLite WAL   /data/world.sqlite
apps/cli : harnais de simulation (seule couche qui lit l'horloge réelle)
```

- **Serveur autoritaire** : une commande valide est appliquée puis `world` + `command` sont commités dans la même transaction avant la réponse ; `commandId` idempotent ; `baseSeq` périmé → `409 STALE_SEQ`.
- **Moteur sans horloge** : temps en ms entières (époque 0), avance par saut d'événement ; le rattrapage coûte le nombre d'événements, pas la durée. Ressources en milli-unités, arithmétique exacte (BigInt).
- **Déterminisme** : même graine = même hash au bit près (30/90/365 j et 10 ans vérifiés).
- **Client** : port `GameSession` — `LocalGameSession` (IndexedDB) ou `RemoteGameSession` (WebSocket) ; 13 écrans, routeur hash maison, aucun kit UI.
- **IA** : perception estimée, personnalités, directeur, ops ; LLM (DeepSeek / Gemini) hors boucle de tick avec fallback déterministe.

## 5. Données & dépendances externes

- `world.sqlite` (volume `./data`) : source de vérité, `saveVersion` 10 ; sauvegarde `VACUUM INTO` puis gzip dans `backups/`.
- `POST /api/replace {confirm:"replace"}` est la seule voie de remplacement d'un monde : archive l'ancien et crée un monde neuf `started=false`.
- `.env` : `GAME_PASSWORD`, `GAME_OPEN_ACCESS=1`, `GAME_TIME_SCALE`, `DATA_DIR`, clés LLM optionnelles.
- Rien d'autre : pas de base externe, pas de queue, pas de CDN.

## 6. Points sensibles / pièges connus

- **Ne jamais toucher `/opt/apps/ogame-solo/data` à chaud** : SQLite WAL, passer par backup/restore.
- **`/api/world` expose tout l'état** (`seq`, `started`, `saveVersion`, empires) : une baisse de `seq` = partie remplacée.
- **Le clone du PC est en retard** (`2605171`, 01/12 12:47) : ne pas déployer depuis le PC.
- **README du dépôt encore au sprint 3** (pas de remote, pas de 3D) alors que la prod est en phase 11/12.
- **Conteneur limité à 512 Mo** : un rattrapage massif peut être tué, vérifier `docker stats`.
- **Auth mono-utilisateur** avec rate limit sur le login ; `GAME_OPEN_ACCESS=1` en prod, donc pas de mot de passe demandé.

## 7. Tests & non-régression

```bash
pnpm verify        # typecheck + lint + tests
pnpm test:server   # SQLite, protocole, auth, crash
pnpm test:e2e      # Playwright
pnpm verify:decade # 10 ans, graines 7 et 42 (~55 s/graine)
```

Dernier build prod : 502 tests OK (02/12 15:55). Portes locales : `pnpm verify` et `pnpm bench`.

## 8. Diagnostic express

| Symptôme | Commande | Cause probable |
|---|---|---|
| 502 / 504 | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/api/health` | conteneur arrêté ou en redémarrage |
| `409 STALE_SEQ` en boucle | `curl -s https://ogame.169-58-117-253.sslip.io/api/world | head -c 200` | client en retard sur la séquence |
| Monde qui n'avance plus | `docker logs --tail 50 ogame-solo-game-1` | tick bloqué ou sauvegarde lente |

## 9. Liens

- Mécaniques et formules : `docs/MECANIQUES-OGAME.md`
- Décisions : `docs/DECISIONS.md`
- Déploiement : `docs/DEPLOIEMENT-SERVEUR.md`
- Plan : `docs/DEV-PLAN.md`
- Backlog : `docs/BACKLOG.md`
- Dépôt : https://github.com/JFoissac/ogame-solo
