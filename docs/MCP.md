# Serveur MCP — Héritage stellaire (sandbox)

`apps/mcp` expose le moteur de jeu (`@ogame/sim`) à un client MCP (Claude Desktop, Cursor…) via **stdio**.
En mode **sandbox**, il crée un monde en mémoire (`createWorld` + `Simulation`) : aucun fichier, aucun port,
aucun appel réseau. Un agent peut y avancer le temps, jouer des commandes, régler le tuning, déclencher des
événements LiveOps et vérifier les invariants, puis revenir en arrière avec des checkpoints.

## Lancement

```sh
pnpm --filter @ogame/mcp start
```

| Variable      | Défaut    | Rôle                                                         |
| ------------- | --------- | ------------------------------------------------------------ |
| `MCP_MODE`    | `sandbox` | `sandbox` ; `live` refusé (code 1) dans cette version         |
| `SIM_SEED`    | `42`      | graine du monde                                              |
| `SIM_EMPIRES` | `6`       | nombre d'empires                                             |
| `SIM_HUMAN`   | `0`       | empire joueur ; `-1` = aucun (100 % IA)                      |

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

## Outils

| Outil                  | Entrées                                                                   | Sandbox | Live            |
| ---------------------- | ------------------------------------------------------------------------- | ------- | --------------- |
| `sim_advance`          | `hours` \| `minutes` \| `untilNextEvent` (un seul, 168 h max)            | oui     | phase suivante  |
| `sim_set_time_scale`   | `scale`                                                                   | erreur  | phase suivante  |
| `sim_checkpoint`       | `action: save\|restore\|list\|delete`, `id?`, `label?`                    | oui     | phase suivante  |
| `game_get_summary`     | —                                                                         | oui     | phase suivante  |
| `game_inspect`         | `scope: planet\|galaxy\|ai_empires\|reports\|llm_usage\|tuning`, `planetId?` | oui  | phase suivante  |
| `game_command`         | `command` (`PlayerCommand`)                                               | oui     | phase suivante  |
| `game_batch_commands`  | `commands[]` (100 max), `stopOnError?`                                    | oui     | phase suivante  |
| `admin_update_tuning`  | `patch?` \| `preset?` (bornés par `TUNING_SPECS`)                         | oui     | phase suivante  |
| `admin_liveops`        | `action: createEvent\|cancelEvent\|sendGift\|aiTrigger`, `event?`, `eventId?`, `gift?`, `empireId?`, `cycle?` | oui | phase suivante |
| `admin_grant`          | `planetId?`, `resources?`, `tokens?`, `items?`, `relics?`, `fragments?`   | oui     | phase suivante  |
| `sim_check_invariants` | —                                                                         | oui     | phase suivante  |
| `sim_auto_play`        | `days` (1..30), `commandsPerDay?` (ignoré en V1)                          | oui     | phase suivante  |

Chaque sortie est un JSON court. Une erreur renvoie `{ "ok": false, "error": "<une phrase>" }`, sans pile.

## Limites

- Le monde sandbox vit en RAM : il disparaît à l'arrêt du processus.
- Checkpoints en mémoire uniquement, 10 au plus (le plus ancien est supprimé).
- Aucun accès disque ni réseau ; aucune variable LLM lue, `llm_usage` vaut toujours zéro.
- `sim_auto_play` V1 avance le temps sans jouer de coups pour l'empire joueur.

## Démonstration

```sh
pnpm --filter @ogame/mcp exec tsx scripts/demo.ts
```

Le **mode live** (pilotage du serveur de jeu réel) arrive à la phase suivante, dans un autre module du même paquet.
