# @ogame/server

Serveur autoritaire local pour un monde **Héritage Stellaire**.

```bash
# depuis la racine
cp .env.example .env
# éditer GAME_PASSWORD
pnpm dev:server
```

- HTTP : `GET /api/health` public ; `POST /api/login` ; `GET /api/world` ; `POST /api/command` ; `POST /api/logout`.
- WebSocket : `ws://127.0.0.1:8787/ws`, cookie de session obligatoire.
- SQLite : `DATA_DIR/world.sqlite`, WAL.
- Client serveur : `VITE_GAME_MODE=server pnpm dev` (proxy Vite vers 8787).

Le serveur crée le monde au premier démarrage (graine 42, empire 0) ; il n'ouvre pas d'écran de nouvelle partie. Le mode local reste `pnpm dev` sans variable.

Tests : `pnpm test:server`, `pnpm verify:server:crash`, `pnpm verify:server:backup`, `pnpm test:e2e:server`.
