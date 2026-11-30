# Statut Sprint 10 — Contenu et rétention

État au 30/11/2026. Base : `d71ffd6`. Commit livré : `1249759`.
Production : conteneur `ogame-solo-game-1`,
`https://ogame.169-58-117-253.sslip.io`.

## Livré et déployé

1. Rétention persistante v7 : jour métier 04:00, série, calendrier, sceaux,
   ordres, décret, secteur, packs, objets, reliques, blueprints, titres,
   succès, chronique.
2. Cadeau quotidien, série avec gel, 3 ordres, décret, secteur, rapport de
   retour et packs d'absence, dans le Tableau de bord.
3. 13 objets, piles, drops bornés, doublons en reliques, 55 succès, titres et
   chronique.
4. Événements déterministes et nids pirates réutilisant `resolveCombat`.
5. Migration v6 → v7 testée sur une copie de la base de production, sans
   rétroactif. Partie de Donwar intacte : `seq=36`, 10 empires, 10 planètes.
6. Aucun nouveau menu de gauche ; les quatre menus d'une partie neuve restent
   la règle.

## Portes

| Commande | Résultat |
|---|---|
| `pnpm verify` | 395 tests / 50 fichiers |
| `pnpm test:server` | 53 tests / 9 fichiers |
| `pnpm build` | vert, base 139,58 Ko gzip |
| `pnpm test:e2e` | 21 passés, 2 ignorés |
| `pnpm test:e2e:server` | 3/3 |
| `pnpm verify:long` / `decade` / `combat` / `moons` | 18/18, PASS, 10 000 OK, PASS |

## État de production

- Conteneur healthy, `/` 200, `/api/world` 200, favicon 200 `image/x-icon`.
- `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, 10 empires,
  10 planètes, `nextEntityId=11`, `nextCombatId=1`, `saveVersion=7`.
- Aucun champ `llm` (pas de clé de production).
- Sauvegarde froide : `data/world.sqlite.bak-20261130-104711`.
- JS servi : `assets/index-uqpR2jkq.js` (374 300 octets, gzip -9 111 527),
  CSS `assets/index-Orf6_ZFM.css` (29 967 octets, gzip 6 280).

## Reste / non vérifié

- Phase 11 (audio, accessibilité complète, soak test) non commencée.
- Effets des objets hors sceau/fragment/balise non implémentés.
- Aucun appel LLM réel, aucun paiement, aucun multi-utilisateur.
- Le temps humain du rituel (< 90 s) est un objectif d'interface, pas une
  mesure automatisée.
