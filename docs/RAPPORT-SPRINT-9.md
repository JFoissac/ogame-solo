# Rapport Sprint 9 — LLM API (phase 9)

Base : `c8d52d9` (master, arbre propre). Commit livré : `f8a1968`. Date : 30/11/2026.
Périmètre : infrastructure LLM, messages, actualités, diplomatie et choix
stratégique parmi des options chiffrées. **La phase 10 n'est pas commencée.**

## 1. Ce qui est livré

1. **Worker hors tick.** File d'attente asynchrone persistée dans SQLite,
   timer séparé de 1 s, retries bornés, timeout par appel, backoff
   exponentiel, arrêt propre qui remet les jobs `inflight` en `pending`.
   Aucun `fetch` n'est appelé depuis `Simulation.advanceTo` ni depuis le tick.
2. **Fournisseurs derrière une interface unique.** DeepSeek principal, Gemini
   Flash en secours, `fetch` natif. Clés lues uniquement dans
   `DEEPSEEK_API_KEY` / `GEMINI_API_KEY`. Sans clé, `enabled=false`, aucun
   worker, aucune requête, aucun panneau UI supplémentaire.
3. **Prompt compact et schéma JSON.** Contexte estimé (4 caractères ≈ 1 token) :
   stratégie **457 tokens**, diplomatie **185**, actualités **194** sur les
   exemples mesurés ; plafond dur **800**, troncature des faits au-delà.
   Validation stricte : clés exactes, `optionId` appartenant aux options
   fournies, `confidence` dans [0,1], message ≤ 200 caractères, 1 à 3 titres
   ≤ 160 caractères. Toute réponse hors schéma est rejetée.
4. **Repli déterministe.** Fournisseur indisponible, timeout, JSON invalide,
   budget ou plafond atteint : l'IA déterministe existante décide et le joueur
   ne voit aucune erreur. Pour la diplomatie et les actualités, le texte de
   repli est le texte déterministe déjà journalisé.
5. **Budget, tokens, logs, cache.** Compteurs de tokens et coût USD persistés ;
   plafond mensuel **désactivé par défaut** tant que `LLM_MONTHLY_BUDGET_USD`
   et les deux prix ne sont pas fournis (Q49, `TODO(source)`). Cache persistant
   par `(kind, promptHash)` ; un même prompt n'est pas rappelé. Logs JSON
   structurés sans clé ni message complet.
6. **Usage borné.** Messages diplomatiques sur guerre/paix/alliance réelles,
   actualités groupées une fois par jour de jeu, et directive stratégique
   choisie parmi 5 options chiffrées (`economy`, `military`, `expand`,
   `energy`, `fields`). Le LLM ne renvoie jamais d'action libre et ne touche
   jamais l'état.
7. **Déclenchement réel.** Un créneau stratégique par empire toutes les 8 h
   (décalé par graine), uniquement sur un point de décision : guerre, paix
   récente, colonie récente, menace entrante, déficit énergétique, stockage
   ≥ 90 %, colonisation possible. Pas d'appel par tick, pas d'appel par combat.
8. **Persistance et idempotence.** Clés uniques `strategy:<empire>:<slot>`,
   `news:<jour>`, `diplo:<instant>:<empire>:<type>:<hash>`. Un job terminé
   n'est pas rejoué après redémarrage ; les messages ne sont insérés qu'une
   fois (`decision_key` primaire). Aucune migration de sauvegarde : `World`
   reste en v6, les champs LLM (`world.ai.llm`, `Empire.llmDirective`) sont
   optionnels et absents par défaut.
9. **UI minimale.** Panneau « Messages générés » dans Diplomatie et
   « Actualités du monde » dans le tableau de bord, uniquement si le serveur
   expose un état LLM actif. En local ou LLM éteint, l'interface est identique
   au Sprint 8.

## 2. Fichiers principaux

```text
apps/server/src/llm/config.ts       clés, modèles, timeout, budget, plafonds
apps/server/src/llm/prompt.ts       prompt compact, mesure de tokens, hash
apps/server/src/llm/validation.ts   schéma strict et repli
apps/server/src/llm/providers.ts    DeepSeek, Gemini, routage principal/secours
apps/server/src/llm/worker.ts       file, retries, timeout, cache, logs
apps/server/src/llm/service.ts      collecte des décisions, idempotence, snapshot
apps/server/src/storage.ts          tables llm_job/llm_message/llm_cache/llm_usage
apps/server/src/game.ts             tick hors réseau, directive appliquée avant advanceTo
apps/server/src/server.ts           snapshot LLM poussé sans récursion
packages/sim/src/ai/llm.ts          options chiffrées, directive, expiration
packages/sim/src/ai/index.ts        consommation de la directive dans choosePlan
packages/sim/src/types.ts           champs optionnels, hash inchangé si éteint
apps/web/src/components/LlmFeed.tsx messages et actualités, masqués si éteint
```

## 3. Preuves exécutées

### Tests unitaires et portes

| Commande | Résultat |
|---|---|
| `pnpm verify` (`typecheck` + `lint` + `test`) | **370 tests / 48 fichiers, vert** |
| `pnpm test:server` | **43 tests / 8 fichiers, vert** |
| `pnpm build` | vert ; base locale **130,27 Ko gzip**, CSS 6,20 Ko |
| `pnpm test:e2e` | **21 passés, 2 ignorés** (23) |
| `pnpm test:e2e:server` | **3/3** |

Nouveaux tests : **27**.
- `apps/server/test/llm-worker.test.ts` (13) : file, doublon de clé, reprise
  après redémarrage, retries bornés + backoff, timeout, JSON hors schéma,
  fournisseur lent vs tick, cache, budget, plafond quotidien, LLM sans clé,
  corpus JSON, schémas.
- `apps/server/test/llm-http.test.ts` (4) : faux serveur HTTP local, DeepSeek,
  bascule Gemini sur 503, absence de requête sans clé, directive appliquée au
  tick suivant.
- `apps/server/test/llm-prompt.test.ts` (3) : bornes de tokens, troncature.
- `apps/server/test/llm-collection.test.ts` (2) : guerre/stratégie/actualité
  enfilées une seule fois, mode éteint sans job.
- `packages/sim/test/llm.test.ts` (5) : options chiffrées, option non
  réalisable ignorée, directive active puis expirée, inertie sans
  `world.ai.llm`, même hash pour deux mondes identiques.

### JSON invalide

Corpus de **200** réponses synthétiques : **60 invalides brutes (30,00 %)**.
Après validation stricte et repli :
**0 invalide après repli (0,00 % < 1 %)**, critère du DEV-PLAN respecté.
Les 60 cas couvrent texte non JSON, JSON tronqué et message de 300 caractères.

### Tick non bloqué par un fournisseur lent

Test `un fournisseur lent ne bloque jamais le tick et le monde avance` :
fournisseur artificiel **2 000 ms**, `GameService.tick()` mesuré
**< 250 ms** (assertion), monde avancé, puis le message arrive après le drain.
Le worker et le tick partagent le processus mais aucun `await` ne relie le
tick au `fetch`.

### Déterminisme LLM éteint

La porte existante `9070083d1486b1a1` reste identique : `world.ai.llm` absent,
aucun champ `llmDirective`, aucun changement de `saveVersion` (v6). Le serveur
de production exposé sans clé ne renvoie **aucun champ `llm`** dans
`/api/world`.

## 4. Déploiement réel

Protection de la partie de Donwar : `/api/world` contrôlé avant toute action,
`started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, 10 empires,
10 planètes. **Aucune remise à zéro, aucune création de partie.**

Sauvegarde à froid (conteneur arrêté) :

```text
data/world.sqlite.bak-20261130-084038  471 040 octets
```

rsync du dépôt hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`,
`out/`, `test-results/`, `playwright-report/`, puis
`docker compose build && docker compose up -d`.

Après démarrage :

| Contrôle | Résultat |
|---|---|
| Conteneur `ogame-solo-game-1` | **healthy**, running |
| `/api/health` | `ok=true`, `seq=36` |
| `/api/world` | `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, **10 empires**, **10 planètes**, `nextEntityId=11`, `nextCombatId=1` |
| Champ `llm` public | **absent** (aucune clé en production) |
| Accueil `/` | **200**, favicon SVG **200** |
| Build servi | `assets/index-B5IzyHKC.js`, **106 731 octets gzip** ; CSS `index-C3M2jH7E.css`, 6 185 octets gzip |
| Variables LLM dans le conteneur | **aucune** (`DEEPSEEK`/`GEMINI`/`LLM_` absents) |
| Logs serveur | aucun nom de clé, aucun secret |

## 5. Ce qui n'est pas vérifié

- **Aucun appel payant réel** : pas de clé de production, donc pas de preuve de
  qualité des réponses DeepSeek/Gemini ni de latence réelle.
- **Coût mensuel** : non mesurable sans prix officiel ; le plafond est
  volontairement désactivé (Q49). Les tokens sont comptés dès qu'un vrai
  fournisseur les renvoie.
- **Qualité long terme** : pas de comparaison 6 mois avec/sans LLM, pas de
  calibration des personas (Q51).
- **Endpoints réels** : les tests utilisent un faux serveur HTTP local ; les
  URLs et modèles par défaut restent configurables (Q50).
- **Comportement sur plusieurs jours avec clé** : la collecte est testée
  unitairement, pas sur une longue partie publique avec dépense réelle.
- La visionneuse 3D et les autres acquis des Sprints 0–8 ne sont pas rejoués
  ici au-delà des portes ci-dessus.

## 6. Prochaine étape

Phase 10 — contenu et rétention (cadeau quotidien, série, ordres, décret,
secteur, packs d'absence, objets/reliques, succès, directeur, événements).
**Non commencée dans ce run.**
