# Déploiement du serveur — procédure locale et cible

## 1. Architecture

```
navigateur
   │  HTTPS / WSS
   ▼
Caddy (TLS, statique, reverse proxy /api et /ws)
   │  127.0.0.1:8787
   ▼
Node @ogame/server
   ├── SQLite WAL  /data/world.sqlite
   └── @ogame/sim (moteur autoritaire)
```

Le serveur écoute sur `127.0.0.1` par défaut. Seul Caddy doit être exposé sur Internet. Le client et l'API sont servis par la même origine ; aucun CORS ouvert.

## 2. Variables

Copier `.env.example` en `.env` et remplacer **toutes** les valeurs de démonstration :

| Variable | Obligatoire | Défaut | Rôle |
|---|---|---|---|
| `GAME_PASSWORD` | oui | — | mot de passe unique, jamais commité |
| `PORT` | non | `8787` | port HTTP interne |
| `DATA_DIR` | non | `data` | répertoire de la base |
| `GAME_TIME_SCALE` | non | `1` | échelle de debug ; `1` en production |
| `PUBLIC_ORIGIN` | recommandé | — | origine HTTPS publique pour l'origne WebSocket |
| `NODE_ENV=production` | oui en prod | — | cookie `Secure` |
| `DEEPSEEK_API_KEY` | non | — | clé LLM principale ; absente = worker désactivé |
| `GEMINI_API_KEY` | non | — | clé LLM de secours ; absente = pas de secours |
| `LLM_ENABLED` | non | auto si clé | `0` force l'arrêt, `1` active si clé |
| `LLM_MONTHLY_BUDGET_USD` | non | désactivé | plafond seulement avec les deux prix ci-dessous (`TODO(source)` Q49) |
| `LLM_INPUT_USD_PER_MTOK` / `LLM_OUTPUT_USD_PER_MTOK` | non | — | prix fournis par l'exploitant, jamais inventés |

Sans `GAME_PASSWORD`, le serveur refuse de démarrer avec un message explicite.

### 2.1 LLM optionnel (Sprint 9)

Le worker LLM est **désactivé par défaut** : sans `DEEPSEEK_API_KEY` ni
`GEMINI_API_KEY`, aucune requête réseau n'est émise et l'interface est identique
au Sprint 8. Les clés ne sont jamais commitées, journalisées ni renvoyées au
client. Le worker tourne hors tick ; un timeout ou une panne déclenche le repli
déterministe existant, sans erreur visible pour le joueur.

Variables utiles : `LLM_PROVIDER` (`deepseek` par défaut, ou `gemini`),
`DEEPSEEK_MODEL`, `GEMINI_MODEL`, `DEEPSEEK_BASE_URL`, `GEMINI_BASE_URL`,
`LLM_TIMEOUT_MS`, `LLM_MAX_ATTEMPTS`, `LLM_BASE_BACKOFF_MS`,
`LLM_MAX_CONTEXT_TOKENS`, `LLM_MAX_CALLS_PER_DAY`. Le plafond mensuel reste
désactivé tant que les prix ne sont pas fournis (Q49). La file, les messages,
le cache et les compteurs de tokens sont dans SQLite, à côté du monde. Une
purge hors tick borne ces tables (jobs terminés 30 j, usage 90 j, cache 30 j,
1 000 messages) ; chaque fournisseur a son propre timeout, donc le secours est
essayé même après un timeout du principal.

Vérification : sans clé, `GET /api/world` ne contient pas de champ `llm` ; avec
une clé, il expose seulement les messages et les compteurs, jamais les clés ni
les prompts.

## 3. Lancement local

```bash
cp .env.example .env
# éditer .env, puis :
pnpm install
pnpm dev:server          # API + WebSocket sur 127.0.0.1:8787
# autre terminal, mode client serveur :
VITE_GAME_MODE=server pnpm dev
```

Le proxy Vite envoie `/api` et `/ws` vers `127.0.0.1:8787`. Le mode local reste le défaut : `pnpm dev` sans variable garde IndexedDB.

## 4. Docker local

```bash
cp .env.example .env
# mettre un vrai GAME_PASSWORD local dans .env
docker compose up --build -d
curl http://127.0.0.1:8787/api/health
docker compose logs -f game
docker compose down
```

L'image est multi-étapes, s'exécute en utilisateur `node`, monte `./data` sur `/data`, publie uniquement `127.0.0.1:8787` et possède un healthcheck. Le client est construit avec `VITE_GAME_MODE=server`.

## 5. Sauvegarde

La base est en WAL. Pour une sauvegarde cohérente à chaud :

```bash
docker compose exec game node -e "
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync('/data/world.sqlite');
  db.exec(\"VACUUM INTO '/data/backup-'\''+Date.now()+'\''.sqlite'\");
  db.close();
"
```

Ou, à froid :

```bash
docker compose stop game
cp data/world.sqlite "backups/world-$(date +%Y%m%d-%H%M%S).sqlite"
docker compose start game
```

La sauvegarde doit être copiée hors de l'hôte. Le fichier `world.sqlite-wal` seul n'est pas une sauvegarde complète.

## 6. Restauration testée

```bash
docker compose stop game
cp backups/world-AAAAMMJJ-HHMMSS.sqlite data/world.sqlite
docker compose start game
curl http://127.0.0.1:8787/api/health
```

Vérifier que `/api/health` renvoie un `seq` et un `hash` non vides, puis se connecter et comparer le jour de jeu. Une restauration ne doit jamais être faite sur une base en cours d'écriture.

Test local effectué : `VACUUM INTO` puis remplacement du fichier, redémarrage, `/api/health` vert et monde chargé. Les commandes de test exactes sont dans le rapport Sprint 3.

## 7. Cible VPS (hors sprint)

Les valeurs ci-dessous sont des **placeholders** ; aucune connexion au VPS n'a été faite dans ce sprint.

- Caddy : `game.example.tld` → `reverse_proxy 127.0.0.1:8787`, `/ws` inclus, HTTPS automatique.
- Node : service systemd ou compose avec `restart: unless-stopped`.
- Volume : `/srv/ogame-solo/data`, permissions utilisateur non-root.
- Sauvegarde : timer systemd quotidien + copie hors site ; test de restauration mensuel.
- Supervision : `/api/health`, logs sans cookie ni mot de passe, alerte sur `seq` qui stagne ou healthcheck rouge.
- Ports : seulement 80/443 publics ; 8787 sur loopback.

## 8. Rollback

1. `docker compose down`.
2. Restaurer la sauvegarde précédente dans `data/world.sqlite`.
3. Remettre l'image/tag précédent et `docker compose up -d`.
4. Vérifier `/api/health`, le hash et le jour ; ne pas réappliquer de commandes tant que la session cliente n'a pas été resynchronisée.

## 9. Limites de ce sprint

Pas de TLS géré par Node, pas de Caddy, pas de DNS, pas de déploiement réel, pas de multi-utilisateur. Le serveur est prévu pour un seul monde et un seul mot de passe.

## 10. Phase 12 — exploitation réelle

Le runbook complet est `docs/EXPLOITATION.md`. Points qui ont changé depuis le
Sprint 3 :

- **Sauvegarde quotidienne à chaud** : timer systemd `ogame-backup.timer` à
  04:15, `VACUUM INTO` + `PRAGMA integrity_check`, fichiers dans
  `data/backups/world-<horodatage>.sqlite`, rétention 14.
- **Restauration testée sans prod** : `pnpm verify:restore -- <sauvegarde>`
  démarre le vrai serveur sur une copie temporaire, compare `seq`/`hash`/`gameMs`
  via `/api/world` et `/api/health`, puis détruit la copie.
- **Déploiement unique** : `scripts/ops/deploy.sh` (rsync, sauvegarde froide,
  tag `:previous`, build, `up -d`, vérifications, rollback automatique).
- **Retour arrière** : `scripts/ops/rollback.sh [image]`, sans reconstruction
  ni modification de la base.
- **Staging** : `scripts/ops/staging.sh up|smoke|down`, projet
  `ogame-solo-staging`, port 8891, volume `data-staging/`, jamais `data/`.
- **Supervision** : `ogame-watchdog.timer` toutes les 2 min, journal
  `logs/watchdog.log`, webhook optionnel déjà présent dans `.env`.
- **Métriques** : `GET /api/metrics` avec `x-ops-token`, désactivé sans
  `OPS_TOKEN`. Logs JSON, rotation Docker 10 Mo × 5.
- **Sécurité** : 300 requêtes `/api`/min/IP, en-têtes CSP/HSTS, cookie
  `HttpOnly; SameSite=Strict; Secure`, `.env` en 0600.
- **Accès libre** : `GAME_OPEN_ACCESS=1` maintenu ; réactivation par
  `GAME_OPEN_ACCESS=0`.

La cible VPS du §7 n'est plus un placeholder : elle est décrite et exploitée
par les scripts ci-dessus. La partie de Donwar continue d'être protégée : aucun
script de phase 12 n'appelle de route de jeu ni ne remet le monde à zéro.
