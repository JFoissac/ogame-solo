---
titre: CONTEXT — OgameSolo
projet: OgameSolo
statut: actif
last_reviewed: 2026-12-02
context_for_commit: 5ae92e68c941098986a94304b9c4ee5477c10404
genere_le: 2026-12-02T17:39:14+01:00
genere: scripts/devbrain/memory.py
---

# CONTEXT — OgameSolo

> À lire **avant** de modifier ce projet. Généré depuis la fiche, git,
> les décisions et les statuts ; ne pas éditer à la main.

## Reprise

Jeu de gestion spatiale solo inspiré d'OGame — simulation persistante 24/7, IA hors ligne, carte et combats 3D, rétention quotidienne.

- État : **actif** · fiche revue le 2026-12-02
- Validation : non renseigné (aucun `status.json`)
- Bloquants / pièges : Ne jamais construire l'image de production depuis un arbre sale : le déploiement; GAMEPASSWORD est obligatoire ; le port 8787 ne doit jamais être exposé publiquement.; Le mode local (IndexedDB) et le mode serveur (SQLite) ont des sources de vérité

## Stack

TypeScript strict, React 19, Vite, Three.js, Node 22, SQLite (node:sqlite), WebSocket, Vitest, Playwright, Docker, Caddy

## Commandes

```bash
pnpm verify && pnpm bench && pnpm test:e2e
curl -s https://ogame.169-58-117-253.sslip.io/api/health
```

## Décisions à respecter

- non renseigné (aucune ADR)

## Problèmes connus

- Ne jamais construire l'image de production depuis un arbre sale : le déploiement
- GAMEPASSWORD est obligatoire ; le port 8787 ne doit jamais être exposé publiquement.
- Le mode local (IndexedDB) et le mode serveur (SQLite) ont des sources de vérité

## En cours / à venir

- non renseigné

## Derniers changements

- 5ae92e6 2026-12-02 feat(galaxy): refonte Table de Guerre 3D, 4 secteurs debloquables, sonde 1-clic et docs
- 73ba0b7 2026-12-02 Tutoriel : popup Cadeau différée et étape 9 débloquée (#6)
- a40d1b0 2026-12-02 Tutoriel: popup Cadeau différée et étape 9 débloquée
- f7f51af 2026-12-02 Merge equilibrage #5 : interpolation construction, heatmap et libelle solaire
- 29247a6 2026-12-02 Équilibrage: interpolation construction, heatmap et libellé solaire

## Références

- `FICHE.md` — présentation, démarrage, diagnostic
- `RUNBOOK.md` — absent
- `decisions/` — ADR (lecture seule via MCP)
- `bugs/`, `features/`, `architecture/` — détail
