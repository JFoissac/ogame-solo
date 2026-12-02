---
titre: CONTEXT — OgameSolo
projet: OgameSolo
statut: actif
last_reviewed: 2026-12-02
context_for_commit: 219c300891bac35a858563e7f14e3cb98e58f60e
genere_le: 2026-12-02T21:44:16+01:00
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

Node 22 + TypeScript strict (monorepo pnpm) ; React 19 + Vite + Three.js ; SQLite WAL via node:sqlite ; Docker Compose + Caddy ; Vitest + Playwright ; LLM DeepSeek/Gemini hors boucle de tick

## Commandes

```bash
pnpm verify ; pnpm test:server ; pnpm test:e2e
curl -s -o /dev/null -w '%{http_code}' https://ogame.169-58-117-253.sslip.io/api/health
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

- 219c300 2026-12-02 memory(ogamesolo): memoire projet
- 6795d55 2026-12-02 docs(ogamesolo): ecriture FICHE.md
- 432c8d5 2026-12-02 memory(ogamesolo): memoire projet
- f73c5c8 2026-12-02 docs(ogamesolo): ecriture FICHE.md
- 7df99ff 2026-12-02 docs(context): contexte synthetique v2 (commit 5ae92e6)

## Références

- `FICHE.md` — présentation, démarrage, diagnostic
- `RUNBOOK.md` — absent
- `decisions/` — ADR (lecture seule via MCP)
- `bugs/`, `features/`, `architecture/` — détail
