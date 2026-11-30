# Statut Sprint 9 — LLM API (phase 9)

État au 30/11/2026. Base de départ : `c8d52d9`. Commit livré : `f8a1968`
(`862ab33` pour les docs). Correctif de la revue indépendante : **`74df4a4`**.
Livraison déployée : conteneur `ogame-solo-game-1`,
`https://ogame.169-58-117-253.sslip.io`. Rapport détaillé :
`docs/RAPPORT-SPRINT-9.md`. Revue : `docs/REVIEW-SPRINT-9.md`.

**Le LLM est livré et optionnel.** Sans clé en production, le jeu tourne
exactement comme au Sprint 8 : aucun worker actif, aucun champ `llm` dans
`/api/world`, aucune requête réseau, aucune différence d'interface.

## Livré

1. Worker asynchrone hors tick, file SQLite persistante, retries bornés,
   timeout par appel, backoff, arrêt propre.
2. DeepSeek principal, Gemini Flash en secours, interface unique, `fetch`
   natif, clés uniquement en variables d'environnement.
3. Prompt compact (457 / 185 / 194 tokens estimés mesurés, plafond 800),
   schéma JSON strict, rejet de toute réponse hors schéma.
4. Repli déterministe invisible (fournisseur, quota, timeout, JSON, budget).
5. Budget et plafond quotidien optionnels, compteurs de tokens, logs JSON
   sans secret, cache persistant.
6. Messages diplomatiques, actualités quotidiennes, directive stratégique
   parmi 5 options déjà chiffrées ; aucun appel par tick ni par combat.
7. Idempotence par clé de décision, reprise après redémarrage, sauvegarde v6
   inchangée, hash LLM éteint inchangé. Rétention bornée des tables LLM.
8. UI minimale : messages et actualités masqués si le LLM est éteint.

## Correctifs de la revue indépendante (`74df4a4`)

Trois majeurs corrigés avec test rouge avant / vert après :

1. **Bascule secours après timeout** : chaque fournisseur a désormais son
   propre timeout (`AbortController`), donc Gemini n'est plus privé de sa
   chance quand DeepSeek expire.
2. **Bornes Unicode** : messages ≤ 200 et titres ≤ 160 comptés en points de
   code (émojis = 1), troncature du repli sans casser une paire de substituts.
3. **Rétention** : jobs terminés 30 j, usage 90 j, cache 30 j, 1 000 messages
   max, purge toutes les 6 h hors tick.

Mineurs corrigés : les hits de cache ne consomment plus le plafond quotidien ;
les événements diplomatiques au-delà de 4 par tick ne sont plus perdus ; le
client efface l'état LLM quand le serveur l'omet. Mineurs documentés : fenêtre
durabilité job/message (F7) et directive datée au redémarrage (F8). Voir
`docs/REVIEW-SPRINT-9.md`.

## Portes mesurées

| Commande | Résultat |
|---|---|
| `pnpm verify` | **378 tests / 49 fichiers**, vert |
| `pnpm test:server` | **51 tests / 9 fichiers**, vert |
| `pnpm build` | vert, base locale **130,27 Ko gzip** (Vite ; `gzip -9` 128 506 octets) |
| `pnpm test:e2e` | **21 passés, 2 ignorés** |
| `pnpm test:e2e:server` | **3/3** |
| JSON invalide test | **30,00 % brut → 0,00 % après validation/repli** |
| Fournisseur lent 2 s | tick **< 250 ms**, monde avancé |
| `pnpm verify:long` / `decade` / `combat` / `moons` | 18/18, PASS, 10 000 OK, PASS |

## Déploiement et partie de Donwar

Sauvegarde à froid : `data/world.sqlite.bak-20261130-093900` (471 040 octets,
sha256 identique à la base). Après déploiement du correctif : conteneur
**healthy** ; `/api/world` `started=true`, `seq=36`, `seed=42`,
`humanEmpireId=0`, **10 empires**, **10 planètes**, `nextEntityId=11`,
`nextCombatId=1` ; aucun champ `llm` (pas de clé) ; accueil **200**, favicon
**200**, JS servi `index-BLZnxQzj.js` (355 048 octets, gzip 106 488), CSS
`index-C3M2jH7E.css` ; chunks `CombatScene-CQTEaTY4.js` et
`three.module-rG8aavqY.js` séparés. La partie n'a pas été remise à zéro.

## Non vérifié

- Aucun appel LLM réel/payant, aucune clé de production.
- Aucun prix ni quota officiel : plafond désactivé par défaut (Q49).
- Qualité longue durée, personas et coût mensuel réels non mesurés.
- Endpoints/modèles réels non testés (faux serveur HTTP local seulement).

## Prochaine étape

Phase 10 — contenu et rétention. **Non commencée.**
