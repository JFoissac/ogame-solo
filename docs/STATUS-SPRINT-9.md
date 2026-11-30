# Statut Sprint 9 — LLM API (phase 9)

État au 30/11/2026. Base de départ : `c8d52d9`. Commit livré : `f8a1968`. Livraison déployée :
conteneur `ogame-solo-game-1`, `https://ogame.169-58-117-253.sslip.io`.
Rapport détaillé : `docs/RAPPORT-SPRINT-9.md`.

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
   inchangée, hash LLM éteint inchangé.
8. UI minimale : messages et actualités masqués si le LLM est éteint.

## Portes mesurées

| Commande | Résultat |
|---|---|
| `pnpm verify` | **370 tests / 48 fichiers**, vert |
| `pnpm test:server` | **43 tests / 8 fichiers**, vert |
| `pnpm build` | vert, base locale **130,27 Ko gzip** |
| `pnpm test:e2e` | **21 passés, 2 ignorés** |
| `pnpm test:e2e:server` | **3/3** |
| JSON invalide test | **30,00 % brut → 0,00 % après validation/repli** |
| Fournisseur lent 2 s | tick **< 250 ms**, monde avancé |

## Déploiement et partie de Donwar

Sauvegarde : `data/world.sqlite.bak-20261130-084038` (471 040 octets).
Après déploiement : conteneur **healthy** ; `/api/world` `started=true`,
`seq=36`, `seed=42`, `humanEmpireId=0`, **10 empires**, **10 planètes**,
`nextEntityId=11`, `nextCombatId=1` ; aucun champ `llm` (pas de clé) ;
accueil **200**, favicon **200**, JS servi `index-B5IzyHKC.js`
(**106 731 octets gzip**). La partie n'a pas été remise à zéro.

## Non vérifié

- Aucun appel LLM réel/payant, aucune clé de production.
- Aucun prix ni quota officiel : plafond désactivé par défaut (Q49).
- Qualité longue durée, personas et coût mensuel réels non mesurés.
- Endpoints/modèles réels non testés (faux serveur HTTP local seulement).

## Prochaine étape

Phase 10 — contenu et rétention. **Non commencée.**
