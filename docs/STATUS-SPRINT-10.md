# Statut Sprint 10 — Contenu et rétention

État au 30/11/2026. Base : `d71ffd6`. Code livré : `1249759`…`52e7f18`
(HEAD `2bca8bf`, docs seules). Correctif de revue indépendante : `40f5493`
(`docs/REVIEW-SPRINT-10.md`). Production : conteneur `ogame-solo-game-1`,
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
| `pnpm verify` | 404 tests / 50 fichiers |
| `pnpm test:server` | 53 tests / 9 fichiers |
| `pnpm build` | vert, base 140,08 Ko gzip |
| `pnpm test:e2e` | 21 passés, 2 ignorés |
| `pnpm test:e2e:server` | 3/3 |
| `pnpm verify:long` / `decade` / `combat` / `moons` | 18/18, PASS, 10 000 OK, PASS |

Les 404 tests incluent 7 tests de régression ajoutés par la revue S10
(déterminisme du bonus de production, sceau mensuel, packs, fragments, tempête
de débris recyclable, fuseau horaire, chronique).

## État de production

- Conteneur healthy, `/` 200, `/api/world` 200, favicon 200 `image/x-icon`.
- `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, 10 empires,
  10 planètes, `nextEntityId=11`, `nextCombatId=1`, `saveVersion=7`.
- Aucun champ `llm` (pas de clé de production).
- Rétention prod sans rétroactif : `lastClaimedDay=null`, `totalClaims=0`.
- Sauvegardes froides : `data/world.sqlite.bak-20261130-114624` (correctif),
  plus `.bak-20261130-104711` (v6) et `.bak-20261130-110016` (v7).
- JS servi : `assets/index-C-0X5IUP.js` (375 152 octets, gzip -9 ~111,7 Ko),
  sha256 identique au fichier du conteneur ; CSS `assets/index-CB4GKnEO.css`
  (30 073 octets).

## Reste / non vérifié

- Phase 11 (audio, accessibilité complète, soak test) non commencée.
- Effets des objets hors sceau/fragment/balise non implémentés.
- Sources d'objets expédition/épave de DATA-ITEMS §6.1 non branchées (F7).
- `totalResourcesClaimed` compte avant plafonnement (F8) ; libellés d'ordres
  « Lancer » progressant à la fin/arrivée (F9) — documentés, non corrigés.
- Aucun appel LLM réel, aucun paiement, aucun multi-utilisateur.
- Le temps humain du rituel (< 90 s) est un objectif d'interface, pas une
  mesure automatisée.
