# Serveur MCP — Héritage stellaire (sandbox et live)

`apps/mcp` expose le moteur de jeu (`@ogame/sim`) à un client MCP (Claude Desktop, Cursor…) via **stdio**.
En mode **sandbox**, il crée un monde en mémoire (`createWorld` + `Simulation`) : aucun fichier, aucun port,
aucun appel réseau. Un agent peut y avancer le temps, jouer des commandes, régler le tuning, déclencher des
événements LiveOps et vérifier les invariants, puis revenir en arrière avec des checkpoints.
En mode **live**, les mêmes outils pilotent un monde réel via l'API admin HTTP du serveur de jeu.

## Lancement

```sh
pnpm --filter @ogame/mcp start
```

| Variable      | Défaut    | Rôle                                                         |
| ------------- | --------- | ------------------------------------------------------------ |
| `MCP_MODE`    | `sandbox` | `sandbox` ou `live`                                          |
| `SIM_SEED`    | `42`      | graine du monde (sandbox)                                    |
| `SIM_EMPIRES` | `6`       | nombre d'empires (sandbox)                                   |
| `SIM_HUMAN`   | `0`       | empire joueur ; `-1` = aucun (100 % IA) (sandbox)            |

stdout est réservé au protocole ; les journaux vont sur stderr.

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "heritage-stellaire": {
      "command": "pnpm",
      "args": ["--dir", "/chemin/vers/le/depot", "--filter", "@ogame/mcp", "start"],
      "env": { "MCP_MODE": "sandbox", "SIM_SEED": "42" }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "heritage-stellaire": {
      "command": "pnpm",
      "args": ["--filter", "@ogame/mcp", "start"],
      "env": { "MCP_MODE": "sandbox", "SIM_SEED": "42" }
    }
  }
}
```

## Mode live

> **Le mode live écrit dans un vrai monde : sauvegarde d'abord (`POST /api/admin/worlds/<slug>/backup`
> ou onglet Ops de l'admin), audit systématique.** Chaque écriture passe par l'API admin et est inscrite
> dans le journal d'audit du serveur (acteur `token`).

| Variable           | Obligatoire | Rôle                                                              |
| ------------------ | ----------- | ----------------------------------------------------------------- |
| `MCP_SERVER_URL`   | oui         | URL du serveur, ex. `https://staging.exemple`                     |
| `MCP_ADMIN_TOKEN`  | oui         | jeton API admin, envoyé en en-tête `X-Admin-Token` ; jamais journalisé |
| `MCP_WORLD`        | oui         | slug du monde ciblé (`[a-z0-9_-]{2,24}`)                          |
| `MCP_LIVE_CONFIRM` | oui, `1`    | confirmation explicite ; sans elle le processus refuse de démarrer |

Garde de démarrage (code de sortie 1, raison sur stderr) :

1. variable manquante ou `MCP_LIVE_CONFIRM` différent de `1` → refus, sans appel réseau ;
2. `GET /api/admin/health` : `appEnv === 'production'` → « refus : cible en production (appEnv=production) ».
   La garde lit `appEnv`, **pas** `env` : un staging tourne avec `NODE_ENV=production` mais `appEnv=staging`.
   Un serveur qui ne renvoie pas `appEnv` (version ancienne) est refusé aussi, par prudence ;
3. `GET /api/admin/worlds` : `MCP_WORLD` absent → refus, avec les slugs disponibles (10 au plus).

Même hors de cette garde, le serveur refuse lui-même quand `NODE_ENV=production` — donc aussi sur un staging
Docker — (403 `FORBIDDEN_IN_PRODUCTION` relayé tel quel) l'avance du temps, l'échelle de temps et le
déclenchement IA (sauf `ALLOW_TIME_WARP=1`), les crédits (sauf `ALLOW_DEV_GRANT=1`), les commandes joueur
admin (sauf `ALLOW_ADMIN_COMMANDS=1`). Côté serveur, `ADMIN_API_TOKEN` doit valoir le `MCP_ADMIN_TOKEN` du
client. Matrice complète : `docs/EXPLOITATION.md` §12.

Erreurs HTTP converties en `{ "ok": false, "error": "<message court>" }` : 401 → « jeton admin refusé »,
403 → message du serveur, 429 → délai `Retry-After`, 404 → monde inconnu. Ni pile ni jeton.

### Claude Desktop en live (staging)

```json
{
  "mcpServers": {
    "heritage-stellaire-staging": {
      "command": "pnpm",
      "args": ["--dir", "/chemin/vers/le/depot", "--filter", "@ogame/mcp", "start"],
      "env": {
        "MCP_MODE": "live",
        "MCP_SERVER_URL": "https://staging.exemple",
        "MCP_ADMIN_TOKEN": "<jeton lu depuis votre gestionnaire de secrets>",
        "MCP_WORLD": "jeff",
        "MCP_LIVE_CONFIRM": "1"
      }
    }
  }
}
```

## Outils

| Outil                  | Entrées                                                                   | Sandbox | Live (route admin, préfixe `/api/admin`) |
| ---------------------- | ------------------------------------------------------------------------- | ------- | ---------------------------------------- |
| `sim_advance`          | `hours` \| `minutes` \| `untilNextEvent` (un seul, 168 h max)            | oui     | `POST /dev/advance { minutes, slug }` ; `untilNextEvent` refusé |
| `sim_set_time_scale`   | `scale`                                                                   | erreur  | `POST /dev/time-scale { scale }` (global, entier 1..1000) |
| `sim_checkpoint`       | `action: save\|restore\|list\|delete`, `id?`, `label?`                    | oui     | erreur (sandbox uniquement)              |
| `game_get_summary`     | —                                                                         | oui     | `GET /worlds/<slug>/summary` + `hash`/`seq`, ≤ 600 tokens |
| `game_inspect`         | `scope: planet\|galaxy\|ai_empires\|reports\|llm_usage\|tuning`, `planetId?` | oui  | `GET /worlds/<slug>/inspect?what=…`      |
| `game_command`         | `command` (`PlayerCommand`)                                               | oui     | `POST /worlds/<slug>/command`            |
| `game_batch_commands`  | `commands[]` (100 max ; 50 max en live), `stopOnError?`                   | oui     | `POST /worlds/<slug>/command/batch` (le serveur refuse au-delà de 50) |
| `admin_update_tuning`  | `patch?` \| `preset?` (bornés par `TUNING_SPECS`)                         | oui     | `POST /worlds/<slug>/tuning`             |
| `admin_liveops`        | `action: createEvent\|cancelEvent\|sendGift\|aiTrigger`, `event?`, `eventId?`, `gift?`, `empireId?`, `cycle?` | oui | `POST …/events`, `DELETE …/events/<id>`, `POST …/gifts`, `POST …/ai/trigger` |
| `admin_grant`          | `planetId?`, `resources?`, `tokens?`, `items?`, `relics?`, `fragments?`   | oui     | `POST /worlds/<slug>/grant` (403 en prod) |
| `sim_check_invariants` | —                                                                         | oui     | `GET /worlds/<slug>/invariants`          |
| `sim_auto_play`        | `days` (1..30), `commandsPerDay?` (ignoré en V1)                          | oui     | erreur (sandbox uniquement)              |

Chaque sortie est un JSON court. Une erreur renvoie `{ "ok": false, "error": "<une phrase>" }`, sans pile.

## Limites

- Le monde sandbox vit en RAM : il disparaît à l'arrêt du processus.
- Checkpoints en mémoire uniquement, 10 au plus (le plus ancien est supprimé).
- Sandbox : aucun accès disque ni réseau ; aucune variable LLM lue, `llm_usage` vaut toujours zéro.
- `sim_auto_play` V1 avance le temps sans jouer de coups pour l'empire joueur.
- Live : `sim_set_time_scale` agit sur tout le serveur, pas seulement sur `MCP_WORLD`.

## Démonstration

```sh
pnpm --filter @ogame/mcp exec tsx scripts/demo.ts
```
