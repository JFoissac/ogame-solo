---
titre: CONTEXT — OgameSolo
projet: OgameSolo
statut: actif
last_reviewed: 2026-12-02
context_for_commit: f73c5c837bb8e2e762613cd9f61094e76bb54807
genere_le: 2026-12-02T21:29:39+01:00
genere: scripts/devbrain/memory.py
---

# CONTEXT — OgameSolo

> À lire **avant** de modifier ce projet. Généré depuis la fiche, git,
> les décisions et les statuts ; ne pas éditer à la main.

## Reprise

Jeu de gestion spatiale solo inspiré d'OGame — économie, flotte, galaxie 3D et empires IA sur un serveur autoritaire qui vit 24/7.

- État : **actif** · fiche revue le 2026-12-02
- Validation : non renseigné (aucun `status.json`)
- Bloquants / pièges : Ne jamais toucher /opt/apps/ogame-solo/data à chaud : SQLite WAL, passer par backup/restore.; /api/world expose tout l'état (seq, started, saveVersion, empires) : une baisse de seq = partie remplacée.; Le clone du PC est en retard (2605171, 01/12 12:47) : ne pas déployer depuis le PC.

## Stack

"Node 22 + TypeScript strict, monorepo pnpm", "React 19 + Vite + Three.js (client)", "SQLite WAL via node:sqlite (serveur)", "Docker Compose + Caddy (TLS, en-têtes)", "Vitest + Playwright", "LLM DeepSeek / Gemini Flash hors boucle de tick"

## Commandes

```bash
pnpm verify (typecheck + lint + tests), pnpm test:server, pnpm test:e2e ; dernier build prod : 502 tests OK (02/12 15:55)
curl -s -o /dev/null -w '%{http_code}' https://ogame.169-58-117-253.sslip.io/api/health ; docker ps --filter name=ogame-solo-game-1
```

## Décisions à respecter

- non renseigné (aucune ADR)

## Problèmes connus

- Ne jamais toucher /opt/apps/ogame-solo/data à chaud : SQLite WAL, passer par backup/restore.
- /api/world expose tout l'état (seq, started, saveVersion, empires) : une baisse de seq = partie remplacée.
- Le clone du PC est en retard (2605171, 01/12 12:47) : ne pas déployer depuis le PC.

## En cours / à venir

- non renseigné

## Derniers changements

- f73c5c8 2026-12-02 docs(ogamesolo): ecriture FICHE.md
- 7df99ff 2026-12-02 docs(context): contexte synthetique v2 (commit 5ae92e6)
- aa3488b 2026-12-02 Docs Flotte: popup récapitulatif à l'envoi et flotte dans le panneau droit
- 9283433 2026-12-02 Correctif: engrenage centré et horloge de Paris en 24 h
- 5ae92e6 2026-12-02 feat(galaxy): refonte Table de Guerre 3D, 4 secteurs debloquables, sonde 1-clic et docs

## Références

- `FICHE.md` — présentation, démarrage, diagnostic
- `RUNBOOK.md` — absent
- `decisions/` — ADR (lecture seule via MCP)
- `bugs/`, `features/`, `architecture/` — détail
