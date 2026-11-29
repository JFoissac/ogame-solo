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

Sans `GAME_PASSWORD`, le serveur refuse de démarrer avec un message explicite.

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
